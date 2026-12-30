/*
 * Qibusha v2 - Engine Core
 * ---------------------------------------------------------------------------
 * Architecture invariants (docs/qibusha-engine-spec.md):
 *   1. Logic layer contains NO Chinese literals. All identifiers are English IDs.
 *      Chinese text is resolved only at the presentation boundary via lang-zh.json.
 *   2. Everything is timing-driven. No polling of skills in turn loops.
 *   3. Resolution stack supports push / pause / resume / nested interrupts
 *      (dying, responses, chained damage conduction).
 *
 * UMD: browser uses globalThis.QBS; Node uses require().
 * Data loading order: alias.json, cards.json, lang-zh.json, heroes.js,
 *                     optional tools/skills-spec.json.
 */
(function (root, factory) {
  var ns = (typeof globalThis !== 'undefined' ? globalThis.QBS : null) || (root && root.QBS) || {};
  if (typeof globalThis !== 'undefined') globalThis.QBS = ns;
  if (root) root.QBS = ns;
  var out = ns.Core = ns.Core || {};
  if (typeof module === 'object' && module.exports) module.exports = out;
  factory(out, ns);
})(typeof globalThis !== 'undefined' ? globalThis : this, function (Core, QBS) {
  'use strict';

  // -------------------------------------------------------------------------
  // Enums (single source of truth for timings and limit domains)
  // -------------------------------------------------------------------------
  var TIMING = {
    GAME_START: 'GAME_START',
    ROUND_START: 'ROUND_START',
    TURN_START: 'TURN_START',
    PHASE_START: 'PHASE_START',
    PHASE_END: 'PHASE_END',
    TURN_END: 'TURN_END',
    ROUND_END: 'ROUND_END',
    BEFORE_USE_CARD: 'BEFORE_USE_CARD',
    AFTER_USE_CARD: 'AFTER_USE_CARD',
    BEFORE_PLAY_CARD: 'BEFORE_PLAY_CARD',
    AFTER_PLAY_CARD: 'AFTER_PLAY_CARD',
    BECOME_TARGET: 'BECOME_TARGET',
    TARGET_CONFIRMED: 'TARGET_CONFIRMED',
    BEFORE_DAMAGE: 'BEFORE_DAMAGE',
    ON_DAMAGE: 'ON_DAMAGE',
    AFTER_DAMAGE: 'AFTER_DAMAGE',
    BEFORE_JUDGE: 'BEFORE_JUDGE',
    ON_JUDGE_REVEAL: 'ON_JUDGE_REVEAL',
    BEFORE_JUDGE_EFFECT: 'BEFORE_JUDGE_EFFECT',
    AFTER_JUDGE: 'AFTER_JUDGE',
    BEFORE_HP_CHANGE: 'BEFORE_HP_CHANGE',
    ON_HP_CHANGE: 'ON_HP_CHANGE',
    ON_DYING: 'ON_DYING',
    ON_DYING_RECOVER: 'ON_DYING_RECOVER',
    ON_DEATH: 'ON_DEATH',
    ON_CARD_GAINED: 'ON_CARD_GAINED',
    ON_CARD_LOST: 'ON_CARD_LOST',
    ON_EQUIP_CHANGE: 'ON_EQUIP_CHANGE',
    ON_GAME_OVER: 'ON_GAME_OVER',
    ON_RESPONSE: 'ON_RESPONSE'
  };
  Core.TIMING = TIMING;
  Core.LIMIT = {
    LIMIT_NONE: 'LIMIT_NONE',
    PER_PHASE: 'PER_PHASE',
    PER_TURN: 'PER_TURN',
    PER_ROUND: 'PER_ROUND',
    PER_GAME: 'PER_GAME'
  };
  Core.CATEGORY = { BASIC: 'basic', TRICK: 'trick', EQUIP: 'equip' };
  Core.MAX_ROUNDS = 30;
  Core.ROLES = ['lord', 'loyalist', 'rebel', 'rebel', 'traitor'];
  Core.MODES = {
    duel: { id: 'duel', seats: 2, roles: ['duelist', 'duelist'], selection: 5,
            lordFirst: false, firstDrawDelta: -1, maxDistance: 1 },
    identity5: { id: 'identity5', seats: 5, roles: ['lord', 'loyalist', 'rebel', 'rebel', 'traitor'],
                 selection: 3, lordFirst: true, firstDrawDelta: 0, maxDistance: 2 },
    identity8: { id: 'identity8', seats: 8,
                 roles: ['lord', 'loyalist', 'loyalist', 'rebel', 'rebel', 'rebel', 'rebel', 'traitor'],
                 selection: 3, lordFirst: true, firstDrawDelta: 0, maxDistance: 4 }
  };
  Core.JUDGE_CAPACITY = 2;

  // -------------------------------------------------------------------------
  // Data layer (JSON only; no embedded card or skill names)
  // -------------------------------------------------------------------------
  function loadJSON(name, rel) {
    if (QBS[name] !== undefined && QBS[name] !== null) return QBS[name];
    if (typeof require === 'function') {
      try { return require(rel); } catch (e) { /* browser path below */ }
    }
    if (typeof XMLHttpRequest !== 'undefined') {
      try {
        var script = typeof document !== 'undefined' && document.currentScript;
        var base = (script && script.src) ? script.src.replace(/[^/]*$/, '') : 'js/engine/';
        var url = rel.indexOf('../') === 0 ? base + rel.replace(/^\.\.\//, '../') : rel;
        var xhr = new XMLHttpRequest();
        xhr.open('GET', url, false);
        xhr.send(null);
        if (xhr.status === 200 || xhr.status === 0) return JSON.parse(xhr.responseText);
      } catch (e) { /* offline/file fallback */ }
    }
    return null;
  }
  function asArray(v) {
    if (!v) return [];
    if (Array.isArray(v)) return v;
    if (Array.isArray(v.HEROES)) return v.HEROES;
    if (Array.isArray(v.skills)) return v.skills;
    if (Array.isArray(v.cards)) return v.cards;
    return [];
  }

  var Data = {
    cards: asArray(loadJSON('CARDS_JSON', '../data/cards.json')),
    lang: loadJSON('LANG_ZH', '../data/lang-zh.json') || { cards: {}, skills: {}, heroes: {}, ui: {}, phases: {}, identities: {} },
    alias: loadJSON('ALIAS', '../data/alias.json') || { strict: true, aliases: {}, strip_pattern: '[\\s「」【】《》：:·]' },
    heroes: asArray(loadJSON('HEROES', '../data/heroes.js')),
    skillsSpec: asArray(loadJSON('SKILLS_SPEC', '../../../tools/skills-spec.json') ||
                        loadJSON('SKILLS_SPEC', '../data/skills-spec.json')),
    // SG40 additions (design-strategist configs preferred; fallback bundled for early integration)
    modes: loadJSON('MODES', '../data/modes.json') || null,
    identityQuota: loadJSON('IDENTITY_QUOTA', '../data/identity-quota.json') || null,
    sg40Spec: asArray(loadJSON('SG40_SPEC', '../data/sg40-spec.json') ||
                      loadJSON('SG40_SPEC', '../../../tools/sg40-spec.json') ||
                      loadJSON('SG40_SPEC', '../data/sg40-spec-fallback.json')),
    sg40Data: loadJSON('SG40_DATA', '../../../tools/sg40-data.json') ||
              loadJSON('SG40_DATA', '../data/sg40-data.json')
  };
  Data.skillsSpec = Data.skillsSpec.concat(Data.sg40Spec);
  Data.cardById = Object.create(null);
  Data.cardByKey = Object.create(null);
  Data.cardByNameKey = Object.create(null);
  Data.cards.forEach(function (d) {
    Data.cardById[d.card_id] = d;
    Data.cardByKey[d.key] = d;
    Data.cardByNameKey[d.name_key] = d;
  });
  Data.heroById = Object.create(null);
  Data.heroes.forEach(function (h) { Data.heroById[h.id] = h; });
  // Training dummy hero (no skills) used only by the codex skill sandbox.
  Data.heroById.qbs_blank = { id: 'qbs_blank', name: '白板', title: '无技能', hp: 4, skills: [], is_free: false, faction: '木人' };
  Data.lang.heroes = Data.lang.heroes || {};
  Data.lang.heroes.qbs_blank = { name: '白板', title: '无技能', quote: '' };
  Data.heroList = Data.heroes; // 1-based hero_index catalogue (skills-spec.json)
  Data.skillById = Object.create(null);
  Data.lordSkillIds = Object.create(null);
  Data.skillsSpec.forEach(function (s) {
    if (s && (s.skill_id || s.id)) {
      var sid = s.skill_id || s.id;
      Data.skillById[sid] = s;
      if (s.type === 'lord' || s.is_lord_skill || s.lord_skill) {
        Data.lordSkillIds[sid] = true;
      }
    }
  });
  (Data.lang.sg40_lord_skill_ids || []).forEach(function (sid) { Data.lordSkillIds[sid] = true; });
  Data.banMustIds = (Data.lang.sg40_must_ban || []).slice();
  Data.banSuggestIds = (Data.lang.sg40_suggest_ban || []).slice();
  Data.banReasons = Data.lang.ban_reasons || {};
  Core.Data = Data;

  function isLordSkill(sid) { return !!Data.lordSkillIds[sid]; }
  Data.isLordSkill = isLordSkill;
  Core.isLordSkill = isLordSkill;

  /** Public hero catalogue (82 = 42 QBS + 40 free SG40). */
  Core.listHeroes = function () { return Data.heroes.slice(); };
  /** Public ban reasons keyed by hero_id. */
  Core.banReasons = function () { return Object.assign({}, Data.banReasons); };
  /**
   * Selection pool for mode entry UI.
   * @param {{mode:string, duelBalance?:boolean, seed?:number, exclude?:string[]}} opts
   */
  Core.getSelectionPool = function (opts) {
    opts = opts || {};
    var mode = Core.MODES[opts.mode] ? opts.mode : 'identity5';
    var cfg = Core.MODES[mode];
    var Rng = QBS.RNG || (typeof require === 'function' ? require('./rng.js') : null);
    var seed = opts.seed == null ? (Rng ? Rng.newSeed() : (Date.now() >>> 0)) : opts.seed;
    var rng = Rng ? Rng.derive(seed, 'draft', opts.seat == null ? 0 : opts.seat)
                  : makeRng(Number(seed) || 1);
    var banned = Data.banMustIds.slice();
    if (mode === 'duel' && opts.duelBalance) banned = banned.concat(Data.banSuggestIds);
    var exclude = (opts.exclude || []).slice().concat(banned);
    var owned = Array.isArray(opts.owned) ? opts.owned : null;
    var pool = Data.heroes.filter(function (h) {
      if (exclude.indexOf(h.id) >= 0 || h.is_free === false) return false;
      if (owned && owned.indexOf(h.id) < 0) return false; // 候选池必须是 owned 子集
      return true;
    });
    var n = opts.selection || Math.max(3, Math.min(5, Math.floor(pool.length / (cfg.seats || 5))));
    if (pool.length < n) n = pool.length; // 禁止未拥有补齐与重复
    var offers = (Rng ? Rng.shuffle(pool.slice(), rng) : shuffle(pool.slice(), rng))
      .slice(0, n).map(function (h) { return h.id; });
    return {
      mode: mode, seats: cfg.seats, selection: n, matchSeed: seed,
      offers: offers, banned: banned, ownedOnly: !!owned,
      mustBan: Data.banMustIds.slice(),
      suggestBan: Data.banSuggestIds.slice(),
      duelBalance: !!opts.duelBalance,
      banReasons: Data.banReasons
    };
  };

  var stripRe = new RegExp(Data.alias.strip_pattern || '[\\s「」【】《》：:·]', 'g');
  function strip(s) { return String(s == null ? '' : s).replace(stripRe, '').trim(); }

  /**
   * Strict alias resolution. Any unmapped non-empty name throws ALIAS_UNMAPPED.
   * Never silently degrade to null / empty card.
   */
  function normalize(input) {
    if (input == null) return null;
    if (typeof input === 'object') {
      if (input.key) return normalize(input.key);
      if (input.name_key) return normalize(input.name_key);
      if (input.card_id) return normalize(input.card_id);
      return null;
    }
    var s = String(input).trim();
    if (!s) return null;
    var map = Data.alias.aliases || {};
    if (map[s] !== undefined) return map[s];
    var k = strip(s);
    if (map[k] !== undefined) return map[k];
    var lower = k.toLowerCase();
    if (map[lower] !== undefined) return map[lower];
    if (Data.cardById[s]) return Data.cardById[s].key;
    if (Data.cardByNameKey[s]) return Data.cardByNameKey[s].key;
    if (Data.cardByKey[s]) return s;
    var err = new Error('ALIAS_UNMAPPED: ' + s);
    err.code = 'ALIAS_UNMAPPED';
    throw err;
  }
  function t(nameKey) {
    return (Data.lang.cards && Data.lang.cards[nameKey]) ||
           (Data.lang.effects && Data.lang.effects[nameKey]) ||
           (Data.lang.ui && Data.lang.ui[nameKey]) ||
           (Data.lang.phases && Data.lang.phases[nameKey]) || nameKey || '';
  }
  function promptText(key, allow) {
    if (!key) return '';
    if (typeof key === 'object') return key; // 结构化 prompt 透传给 DisplayResolver
    var ui = Data.lang.ui || {};
    if (allow && ui['prompt.' + allow]) return ui['prompt.' + allow];
    if (String(key).indexOf('response.') === 0) {
      var k = 'prompt.' + String(key).slice(9);
      if (ui[k]) return ui[k];
    }
    return ui[key] || key;
  }
  function skillText(skillId, field) {
    var s = Data.lang.skills && Data.lang.skills[skillId];
    return s ? (s[field || 'name'] || '') : skillId;
  }
  function heroText(heroId, field) {
    var h = Data.lang.heroes && Data.lang.heroes[heroId];
    return h ? (h[field] || '') : heroId;
  }
  function defOf(card) {
    if (!card) return null;
    if (card.card_id && Data.cardById[card.card_id]) return Data.cardById[card.card_id];
    if (card.key && Data.cardByKey[card.key]) return Data.cardByKey[card.key];
    if (card.name_key && Data.cardByNameKey[card.name_key]) return Data.cardByNameKey[card.name_key];
    return null;
  }
  function cardView(card) {
    if (!card) return null;
    var d = Object.assign({}, defOf(card) || {}, card);
    var langName = t(d.name_key);
    return {
      uid: card.card_id || card.uid,
      id: card.card_id || card.uid,
      card_id: card.card_id || card.uid,
      key: d.key,
      name_key: d.name_key,
      name: d.key,                         // English ID for logic
      displayName: langName,               // Chinese only at UI boundary
      type: d.category,
      category: d.category,
      sub_type: d.sub_type,
      damage_type: d.damage_type,
      effect_id: d.effect_id,
      targeting: d.targeting,
      suit: d.suit,
      color: d.color,
      rank: d.rank,
      rank_label: d.rank_label || String(d.rank),
      range: d.attack_range || 0,
      attack_range: d.attack_range || 0,
      slot: d.slot || null,
      tags: (d.tags || []).slice(),
      effect: (Data.lang.card_effects && Data.lang.card_effects[d.name_key]) || '',
      desc: (Data.lang.card_effects && Data.lang.card_effects[d.name_key]) || '',
      virtual: !!card.virtual
    };
  }
  Data.t = t;
  Data.normalize = normalize;
  Data.defOf = defOf;
  Data.cardView = cardView;
  Data.skillText = skillText;
  Data.heroText = heroText;
  Core.Data = Data;
  Core.normalize = normalize;

  // -------------------------------------------------------------------------
  // Helpers
  // -------------------------------------------------------------------------
  function makeRng(seed) {
    var s = (typeof seed === 'number' && isFinite(seed)) ? (seed >>> 0) : (Date.now() >>> 0);
    return function () {
      s = (s + 0x6D2B79F5) >>> 0;
      var t = s;
      t = Math.imul(t ^ (t >>> 15), t | 1);
      t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }
  function shuffle(arr, rng) {
    for (var i = arr.length - 1; i > 0; i--) {
      var j = Math.floor(rng() * (i + 1));
      var tmp = arr[i]; arr[i] = arr[j]; arr[j] = tmp;
    }
    return arr;
  }
  function cloneCard(d, uid, virtual) {
    var c = Object.assign({}, d, { uid: uid || d.card_id, card_id: uid || d.card_id, markers: {} });
    if (virtual) c.virtual = true;
    return c;
  }
  function ruleLine(g, ev, data) {
    function tag(k, v) { return v == null ? '' : '[' + k + '=' + v + ']'; }
    return '[turn=' + g.round + ']' +
      tag('phase', g.phase) +
      tag('event', ev) +
      tag('src', data.src != null ? 'P' + data.src : null) +
      tag('dst', data.dst != null ? 'P' + data.dst : null) +
      tag('type', data.type) +
      tag('value', data.value) +
      tag('by', data.by) +
      (data.extra ? tag('extra', data.extra) : '');
  }
  Core.ruleLine = ruleLine;

  // -------------------------------------------------------------------------
  // Game instance
  // -------------------------------------------------------------------------
  function createGame(opts) {
    opts = opts || {};
    var Rng = QBS.RNG || (typeof require === 'function' ? require('./rng.js') : null);
    var rngSeed = opts.seed == null ? (Rng ? Rng.newSeed() : (Date.now() % 2147483647))
                                    : opts.seed;
    var rng = Rng ? Rng.derive(rngSeed, 'shuffle') : makeRng(Number(rngSeed) || 1);
    var rngDraft = Rng ? Rng.derive(rngSeed, 'draft') : rng;
    var rngJudge = Rng ? Rng.derive(rngSeed, 'judge') : rng;
    var mode = Core.MODES[opts.mode] ? opts.mode : 'identity5';
    var modeCfg = Core.MODES[mode];
    var seatCount = modeCfg.seats;
    var duelBalance = !!opts.duelBalance;
    var Cards = QBS.Cards || (typeof require === 'function' ? require('./cards.js') : null);
    var Skills = QBS.Skills || (typeof require === 'function' ? require('./skills.js') : null);
    if (Cards && Cards.bindCore) Cards.bindCore(Core);
    if (Skills && Skills.bindCore) Skills.bindCore(Core);

    var g = {
      seed: rngSeed,
      mode: mode,
      seatCount: seatCount,
      duelBalance: duelBalance,
      rngStreams: ['identity', 'draft', 'shuffle', 'judge'],
      firstPlayer: 0,
      winnerPid: null,
      playerCount: seatCount,
      players: [],
      deck: [],
      discard: [],
      current: 0,
      phase: 'prepare',
      round: 1,
      pending: null,
      resp: [],
      dying: null,
      gameOver: false,
      winner: null,
      winnerFaction: null,
      duel: false,
      log: [],
      stack: [],
      distanceCache: Object.create(null),
      flags: {
        wineUsed: {}, strikeUsed: {}, strikeLimit: {}, damageBonus: {},
        extraTargets: {}, noDodge: {}, immuneDamage: {}, immuneChain: {},
        immuneFlip: {}, immuneDiscardEquip: {}, damageAsHeal: {},
        transientImmune: {},
        preventDamage: {}, rangeMod: {}, rangeOverride: {}, distMod: {},
        canUseStrike: {}, canUseTrick: {}, skippedDraw: {}, skippedPlay: {},
        usedSkills: {}, manualSkillUsed: {}, revealedHands: {}, dodgeRequired: {}, ignoreArmor: {},
        ignoreDistance: {}, ignoreStrikeLimit: {},
        permIgnoreDistance: {}, permIgnoreStrikeLimit: {}, banUse: {}, banUseMeta: {},
        turnSerial: 0, turnCount: {},
        playedTurn: {}, healedTurn: {}, usedLastTurn: {}, everUsedSkills: {},
        optionSets: {}, choiceSeq: {}, declaredFor: {}
      },
      judgeQueue: [],
      judgeModifiers: [],
      lastJudge: null,
      _judgeSeq: 0,
      _cb: {},
      _cbId: 0,
      _stackSeq: 0,
      _seenGameStart: false,
      stateVersion: 0, _fingerprint: '',
      stats: { distanceInvalidations: 0, stackPushes: 0, stackPauses: 0, stackResumes: 0 }
    };
    g.current = g.firstPlayer;
    Data.cards.forEach(function (d, i) { g.deck.push(cloneCard(d)); });
    shuffle(g.deck, rng);

    var listeners = Object.create(null);
    function on(event, cb) {
      if (!listeners[event]) listeners[event] = [];
      listeners[event].push(cb);
      return function () {
        var arr = listeners[event] || [];
        var idx = arr.indexOf(cb);
        if (idx >= 0) arr.splice(idx, 1);
      };
    }
    function emit(event, payload) {
      var arr = (listeners[event] || []).slice();
      for (var i = 0; i < arr.length; i++) {
        try { arr[i](payload, g); } catch (e) { /* observers never break engine */ }
      }
    }
    function log(text) {
      g.log.push({ t: g.round, text: String(text) });
      if (g.log.length > 160) g.log.splice(0, g.log.length - 160);
    }
    function ruleLog(ev, data) {
      var line = ruleLine(g, ev, data || {});
      emit('ruleLog', { event: ev, data: data || {}, line: line });
      return line;
    }
    function trigger(timing, ctx) {
      var payload = ctx || {};
      if (Skills && Skills.dispatch) {
        try { Skills.dispatch(g, api, timing, payload); }
        catch (e) { log('[skill:' + timing + '] ' + e.message); }
      }
      emit(timing, payload);
    }

    // -----------------------------------------------------------------------
    // Resolution stack: push / pause / resume / pop
    // -----------------------------------------------------------------------
    function topFrame() { return g.stack.length ? g.stack[g.stack.length - 1] : null; }
    function pushFrame(frame) {
      var cur = topFrame();
      if (cur && cur.state === 'active') { cur.state = 'paused'; g.stats.stackPauses++; }
      frame.id = ++g._stackSeq;
      frame.state = 'active';
      frame.parent = cur ? cur.id : null;
      g.stack.push(frame);
      g.stats.stackPushes++;
      if (frame.onEnter) frame.onEnter(frame);
      return frame;
    }
    function popFrame(frame) {
      var f = frame || topFrame();
      if (!f) return null;
      var idx = g.stack.indexOf(f);
      if (idx < 0) return null;
      g.stack.splice(idx, 1);
      if (f.onExit) f.onExit(f);
      return f;
    }
    function settle() {
      var cur = topFrame();
      if (cur && cur.state === 'active') return;
      for (var i = g.stack.length - 1; i >= 0; i--) {
        if (g.stack[i].state === 'paused') {
          g.stack[i].state = 'active';
          g.stats.stackResumes++;
          if (g.stack[i].onResume) g.stack[i].onResume(g.stack[i]);
          return;
        }
      }
    }
    function pushResp(frame) {
      frame.type = 'respond';
      frame.state = 'active';
      g.resp.push(frame);
      // Response-window metadata for the UI (D-I): LIFO depth, timeout, decline policy.
      if (frame.chainDepth == null) frame.chainDepth = g.resp.length;
      frame.createdAt = Date.now();
      frame.timeoutMs = responseTimeoutMs(frame);
      if (frame.canDecline == null) frame.canDecline = frame.allow !== 'strike';
      return pushFrame(frame);
    }
    function responseTimeoutMs(frame) {
      var n = g.players.length;
      var base = n <= 2 ? 12000 : (n <= 5 ? 15000 : 18000);
      if (frame.allow === 'strike') base = 20000; // forced response
      if (g.flags.novice) base += 5000;
      return base;
    }

    // -----------------------------------------------------------------------
    // Distance cache (bidirectional, invalidated on equip/death/turn start)
    // -----------------------------------------------------------------------
    function invalidateDistance() {
      g.distanceCache = Object.create(null);
      g.stats.distanceInvalidations++;
    }
    function seatDistance(a, b) {
      if (g.mode === 'duel') return 1; // 1v1 distance is always 1; weapon range still applies
      if (a === b) return 0;
      var n = g.players.length;
      // 阵亡角色不计入距离：顺/逆时针各数一遍"途中仍存活的角色数"，取较小值（与三国杀一致）
      var cw = 0, ccw = 0, i = a;
      do { i = (i + 1) % n; if (i === b) break; if (!g.players[i].dead) cw++; } while (i !== a);
      i = a;
      do { i = (i - 1 + n) % n; if (i === b) break; if (!g.players[i].dead) ccw++; } while (i !== a);
      // 相邻存活座位距离恒为 1：途中存活角色数 + 1（目标本身占 1 步）
      return Math.max(1, Math.min(cw, ccw) + 1);
    }
    function distance(a, b) {
      if (a === b) return 0;
      var key = a + '->' + b;
      if (g.distanceCache[key] !== undefined) return g.distanceCache[key];
      var pa = g.players[a], pb = g.players[b];
      var d = seatDistance(a, b);
      // +1 mount on B affects other->B; -1 mount on A affects A->other.
      if (pb && pb.equip.horsePlus) d += 1;
      if (g.mode !== 'duel') {
        if (pa && pa.equip.horseMinus) d -= 1;
        d += (g.flags.distMod[a] || 0);
        // 星际改造·月球：其他角色计算与「爱」的距离 +1
        if (g.flags.env === 'MOON' && g.flags.envOwner != null && b === g.flags.envOwner && a !== g.flags.envOwner) d += 1;
      }
      d = Math.max(1, d);
      g.distanceCache[key] = d;
      return d;
    }
    function attackRange(pid) {
      var p = g.players[pid];
      var w = p && p.equip.weapon;
      var d = defOf(w);
      var r = (d && d.attack_range) ? d.attack_range : 1;
      if (g.flags.rangeOverride[pid] != null) r = Number(g.flags.rangeOverride[pid]);
      return Math.max(0, r + (g.flags.rangeMod[pid] || 0));
    }

    // -----------------------------------------------------------------------
    // Markers (only addMarker / removeMarker may write)
    // -----------------------------------------------------------------------
    function addMarker(owner, key, value, kind) {
      if (!owner) return null;
      var bag = kind === 'card' ? owner.markers : owner.markers;
      if (!bag) { owner.markers = {}; bag = owner.markers; }
      bag[key] = value === undefined ? true : value;
      emit('marker', { kind: kind || 'char', key: key, value: bag[key], owner: owner.id || owner.card_id });
      return bag[key];
    }
    function removeMarker(owner, key, kind) {
      if (!owner || !owner.markers) return undefined;
      var old = owner.markers[key];
      delete owner.markers[key];
      return old;
    }
    function clearMarkersOnDeath(pid) {
      g.players[pid].markers = {};
      var p = g.players[pid];
      p.hand.concat(p.judge).forEach(function (c) { c.markers = {}; });
    }

    // -----------------------------------------------------------------------
    // Limit domains (scoped keys on character object)
    // -----------------------------------------------------------------------
    function limitKey(skillId, domain) { return 'skill.' + skillId + ':' + domain; }
    function canUseLimited(pid, skillId, domain) {
      if (!domain || domain === Core.LIMIT.LIMIT_NONE) return true;
      var p = g.players[pid];
      var key = limitKey(skillId, domain);
      if (domain === Core.LIMIT.PER_GAME && p.flags['ultimate.' + skillId]) return false;
      var max = (p.limits[key] === undefined) ? 1 : p.limits[key];
      return (p.limits[key + ':used'] || 0) < max;
    }
    function consumeLimit(pid, skillId, domain) {
      if (!domain || domain === Core.LIMIT.LIMIT_NONE) return;
      var p = g.players[pid];
      var key = limitKey(skillId, domain);
      if (p.limits[key] === undefined) p.limits[key] = 1;
      p.limits[key + ':used'] = (p.limits[key + ':used'] || 0) + 1;
      if (domain === Core.LIMIT.PER_GAME) p.flags['ultimate.' + skillId] = true;
    }
    function clearLimits(pid, domains) {
      var p = g.players[pid];
      if (!p) return;
      Object.keys(p.limits).forEach(function (k) {
        // 限次计数器形如 skill.<sid>:PER_TURN 与 skill.<sid>:PER_TURN:used —— 两把钥匙必须一起清
        var base = k.replace(/:used$/, '');
        for (var i = 0; i < domains.length; i++) {
          if (base.slice(-(domains[i].length + 1)) === ':' + domains[i]) delete p.limits[k];
        }
      });
    }
    // 禁用牌类（EFF_BAN_USE / EFF_BAN_CATEGORY）按时长过期：THIS_TURN/THIS_PHASE 到下一个回合开始即清；
    // NEXT_TURN 在被禁角色过完一个完整回合后的下一次回合开始时清。
    function expireBans(pid) {
      var meta = g.flags.banUseMeta || (g.flags.banUseMeta = {});
      var store = g.flags.banUse || (g.flags.banUse = {});
      var serial = g.flags.turnSerial || 0;
      Object.keys(meta).forEach(function (id) {
        var bag = meta[id] || {};
        Object.keys(bag).forEach(function (key) {
          var m = bag[key] || {};
          var expire = false;
          if (m.dur === 'THIS_TURN' || m.dur === 'THIS_PHASE') expire = (m.serial || 0) < serial;
          else if (m.dur === 'NEXT_TURN') {
            if (Number(id) === pid) expire = (g.flags.turnCount[pid] || 0) > (Number(m.targetTurn) || 0) + 1;
          } else if (m.dur === '3_TURNS') {
            // 终极梦魇：目标此后 3 个自己的回合内不能使用【开火】
            if (Number(id) === pid) expire = (g.flags.turnCount[pid] || 0) > (Number(m.targetTurn) || 0) + 3;
          }
          if (expire) {
            if (store[id]) delete store[id][key];
            delete bag[key];
          }
        });
        if (!Object.keys(bag).length) delete meta[id];
      });
    }

    // Clear transient immunity that expires at own next turn start (chanzu-style);
    // permanent immunity granted by locked skills is not listed here and is preserved.
    function clearTransientImmune(pid) {
      var tr = g.flags.transientImmune && g.flags.transientImmune[pid];
      if (!tr) return;
      if (tr.ALL_DAMAGE) delete g.flags.immuneDamage[pid];
      if (tr.CHAIN) delete g.flags.immuneChain[pid];
      if (tr.FLIP) delete g.flags.immuneFlip[pid];
      delete g.flags.transientImmune[pid];
    }

    // -----------------------------------------------------------------------
    // Players
    // -----------------------------------------------------------------------
    var usedHero = [];
    var given = opts.heroIds || [];
    var banned = mode === 'duel' ? Data.banMustIds.slice() : [];
    if (mode === 'duel' && duelBalance) banned = banned.concat(Data.banSuggestIds);
    var selfSlot = opts.selfSlot == null ? 0 : Number(opts.selfSlot);
    if (selfSlot < 0 || selfSlot >= seatCount) selfSlot = 0;
    // 身份配额展开 → Fisher-Yates 洗标签 → 按座位发；主公座位由洗牌结果决定，房主≠主公
    var quota = (Data.identityQuota && Data.identityQuota[String(seatCount)]) ||
      { lord: 0, loyalist: 0, rebel: 0, traitor: 0, lordHpBonus: 0 };
    var labels = [];
    ['lord', 'loyalist', 'rebel', 'traitor'].forEach(function (r) {
      for (var k = 0; k < (quota[r] || 0); k++) labels.push(r);
    });
    while (labels.length < seatCount) labels.push('rebel');
    var roles = Rng ? Rng.assignIdentities(labels, rngSeed, seatCount) : labels.slice(0, seatCount);
    g.identities = roles.slice();
    g.lordSeat = roles.indexOf('lord');
    g.firstPlayer = g.lordSeat >= 0 ? g.lordSeat : Math.floor(rng() * seatCount);
    g.current = g.firstPlayer;
    for (var i = 0; i < seatCount; i++) {
      var h = null;
      function allowed(cand) {
        return cand && usedHero.indexOf(cand.id) < 0 && banned.indexOf(cand.id) < 0;
      }
      if (i === selfSlot && opts.humanHeroId) {
        var cand0 = Data.heroById[opts.humanHeroId];
        if (allowed(cand0)) h = cand0;
      }
      if (!h && given[i]) {
        if (given[i] === 'qbs_blank') {
          h = Data.heroById.qbs_blank;
        } else {
          var cand1 = Data.heroById[given[i]];
          if (allowed(cand1)) h = cand1;
        }
      }
      if (!h) {
        var pool = Data.heroes.filter(function (x) {
          return usedHero.indexOf(x.id) < 0 && banned.indexOf(x.id) < 0 && x.is_free !== false;
        });
        if (!pool.length) pool = Data.heroes.filter(function (x) { return usedHero.indexOf(x.id) < 0; });
        if (!pool.length) pool = Data.heroes;
        if (pool.length) h = pool[Math.floor(rngDraft() * pool.length)];
      }
      if (h) usedHero.push(h.id);
      var baseHp = (h && Number(h.hp)) || 3;
      var role = roles[i];
      var maxHp = baseHp + (role === 'lord' ? (quota.lordHpBonus || 0) : 0);
      var displayName = h ? heroText(h.id, 'name') : ('角色' + (i + 1));
      g.players.push({
        id: i,
        name: displayName,
        displayName: displayName,
        heroId: h ? h.id : 'fallback_' + i,
        heroName: displayName,
        heroTitle: h ? heroText(h.id, 'title') : '',
        role: role,
        hp: maxHp,
        maxHp: maxHp,
        hand: [],
        equip: { weapon: null, armor: null, horsePlus: null, horseMinus: null },
        judge: [],
        chained: false,
        flipped: false,
        skipNextTurn: false,
        dead: false,
        // 身份局胜负只由终局 winnerFaction 结算：阵亡只改 dead，result 只在终局写入
        result: null,
        revealed: role === 'lord',
        limits: Object.create(null),
        flags: Object.create(null),
        markers: Object.create(null)
      });
    }

    function alivePlayers() { return g.players.filter(function (p) { return !p.dead; }); }
    function nextAlive(from) {
      for (var i = 1; i <= g.players.length; i++) {
        var p = g.players[(from + i) % g.players.length];
        if (!p.dead) return p.id;
      }
      return from;
    }
    function handCard(pid, uid) {
      var h = g.players[pid].hand;
      for (var i = 0; i < h.length; i++) if (h[i].card_id === uid || h[i].uid === uid) return h[i];
      return null;
    }
    function removeHandCard(pid, uid) {
      var h = g.players[pid].hand;
      for (var i = 0; i < h.length; i++) {
        if (h[i].card_id === uid || h[i].uid === uid) return h.splice(i, 1)[0];
      }
      return null;
    }
    function removeFromZone(pid, zone, uid) {
      var p = g.players[pid];
      if (zone === 'hand') return removeHandCard(pid, uid);
      if (zone === 'judge') {
        for (var j = 0; j < p.judge.length; j++) {
          if (p.judge[j].card_id === uid) return p.judge.splice(j, 1)[0];
        }
      } else if (zone.indexOf('equip:') === 0) {
        var slot = zone.slice(6);
        if (p.equip[slot] && p.equip[slot].card_id === uid) {
          var c = p.equip[slot];
          p.equip[slot] = null;
          onEquipLost(pid, c, slot);
          return c;
        }
      }
      return null;
    }

    var virtualSeq = 0;
    function drawOne(pid, silent) {
      if (!g.deck.length && g.discard.length) {
        g.deck = shuffle(g.discard.slice(), rng);
        g.discard = [];
        log('[deck] reshuffle');
      }
      var c;
      if (g.deck.length) c = g.deck.pop();
      else {
        var defs = Data.cards.length ? Data.cards : [Data.cardByKey.strike];
        var d = defs[virtualSeq % defs.length];
        c = cloneCard(d, 'V_' + d.key.toUpperCase() + '_' + (++virtualSeq), true);
      }
      if (pid != null && g.players[pid]) {
        g.players[pid].hand.push(c);
        ruleLog('DRAW', { dst: pid, by: 'card:' + c.card_id });
        if (!silent) emit('draw', { pid: pid, card: cardView(c) });
        trigger(TIMING.ON_CARD_GAINED, { pid: pid, card: c, zone: 'hand' });
      }
      return c;
    }
    function draw(pid, n) {
      var got = [];
      for (var i = 0; i < (n || 1); i++) got.push(drawOne(pid));
      return got;
    }
    function discardFromHand(pid, uid) {
      var c = removeHandCard(pid, uid);
      if (c) {
        g.discard.push(c);
        ruleLog('CARD_LOST', { src: pid, dst: pid, by: 'card:' + c.card_id });
        trigger(TIMING.ON_CARD_LOST, { pid: pid, card: c, zone: 'hand' });
      }
      return c;
    }
    function discardAny(pid, uid) {
      var p = g.players[pid];
      var c = handCard(pid, uid);
      if (c) {
        removeHandCard(pid, uid);
        g.discard.push(c);
        trigger(TIMING.ON_CARD_LOST, { pid: pid, card: c, zone: 'hand' });
        return c;
      }
      for (var k in p.equip) {
        if (p.equip[k] && (p.equip[k].card_id === uid || p.equip[k].uid === uid)) {
          if (g.flags.immuneDiscardEquip[pid]) return null;
          var ec = p.equip[k];
          p.equip[k] = null;
          onEquipLost(pid, ec, k);
          return ec;
        }
      }
      for (var j = 0; j < p.judge.length; j++) {
        if (p.judge[j].card_id === uid) {
          var jc = p.judge.splice(j, 1)[0];
          g.discard.push(jc);
          return jc;
        }
      }
      return null;
    }
    function onEquipLost(pid, card, slot) {
      g.discard.push(card);
      invalidateDistance();
      emit('equip', { pid: pid, card: null, slot: slot, removed: cardView(card) });
      trigger(TIMING.ON_EQUIP_CHANGE, { pid: pid, card: card, slot: slot, equipped: false });
      trigger(TIMING.ON_CARD_LOST, { pid: pid, card: card, zone: 'equip:' + slot });
      if (card && defOf(card) && !g.players[pid].dead) {
        var lostDef = defOf(card);
        var healOnLose = lostDef.effect_id === 'EFF_ARMOR_IRON' ||
          (lostDef.tags && lostDef.tags.indexOf('heal_on_lose') >= 0);
        if (healOnLose) {
          api.heal(pid, 1); // 白银狮子/玄铁重铠：失去装备时回复 1 点体力
          ruleLog('EQUIP_HEAL_ON_LOSE', { src: pid, by: 'card:' + card.card_id });
        }
      }
    }
    function equip(pid, card) {
      var p = g.players[pid];
      var d = defOf(card);
      var slot = (d && d.slot) || (card && card.slot);
      if (!slot || !p.equip.hasOwnProperty(slot)) return null;
      if (p.equip[slot]) onEquipLost(pid, p.equip[slot], slot);
      p.equip[slot] = card;
      invalidateDistance();
      emit('equip', { pid: pid, card: cardView(card), slot: slot });
      ruleLog('EQUIP', { src: pid, dst: pid, by: 'card:' + card.card_id, extra: slot });
      trigger(TIMING.ON_EQUIP_CHANGE, { pid: pid, card: card, slot: slot, equipped: true });
      return card;
    }

    // -----------------------------------------------------------------------
    // Judge (revealed / effective separation)
    // -----------------------------------------------------------------------
    function addJudgeRewriter(priority, fn) {
      g.judgeModifiers.push({ priority: priority, fn: fn });
      g.judgeModifiers.sort(function (a, b) { return a.priority - b.priority; });
    }
    function judge(pid, reason, opts) {
      opts = opts || {};
      var ctx = {
        pid: pid, reason: reason || 'skill', judge_id: ++g._judgeSeq,
        revealed: null, effective: null, cancel: false, data: opts.data || {}
      };
      trigger(TIMING.BEFORE_JUDGE, ctx);
      if (ctx.cancel) return ctx;
      var revealed = drawOne(null, true);
      g.discard.push(revealed);
      ctx.revealed = revealed;
      ctx.effective = Object.assign({}, defOf(revealed) || {}, revealed, { markers: {} });
      emit('judge', {
        pid: pid, reason: ctx.reason,
        card: cardView(revealed),
        revealed: cardView(revealed),
        effective: cardView(ctx.effective)
      });
      ruleLog('JUDGE_REVEAL', { src: pid, dst: pid, by: 'card:' + revealed.card_id,
                                card: cardView(revealed), extra: ctx.reason });
      trigger(TIMING.ON_JUDGE_REVEAL, ctx); // observe only; no rewriting here
      // Priority-ordered serial rewriters at BEFORE_JUDGE_EFFECT; last wins.
      var mods = g.judgeModifiers.slice();
      for (var i = 0; i < mods.length; i++) {
        var r = mods[i].fn(ctx, g, api);
        if (r && r.card_id) ctx.effective = r;
      }
      trigger(TIMING.BEFORE_JUDGE_EFFECT, ctx);
      if (ctx.effective && ctx.effective.card_id !== ctx.revealed.card_id) {
        ruleLog('JUDGE_EFFECTIVE', { src: pid, dst: pid, by: 'card:' + ctx.effective.card_id, extra: ctx.reason });
      }
      trigger(TIMING.AFTER_JUDGE, ctx);
      g.lastJudge = {
        pid: pid, reason: ctx.reason, judge_id: ctx.judge_id,
        revealed: cardView(revealed), effective: cardView(ctx.effective)
      };
      if (opts.cb) opts.cb(ctx.effective, ctx);
      return ctx;
    }
    // 获得刚翻出的判定牌：判定牌先入弃牌堆，这里取回并置入手牌（「获得判定牌」既不能凭空复制，也不能留在弃牌堆）
    function takeJudgeCard(pid, card) {
      var p = g.players[pid];
      if (!p || p.dead || !card) return null;
      var idx = g.discard.lastIndexOf(card);
      if (idx >= 0) g.discard.splice(idx, 1);
      p.hand.push(card);
      ruleLog('GAIN_JUDGE_CARD', { src: pid, dst: pid, by: 'card:' + card.card_id });
      emit('draw', { pid: pid, card: cardView(card) });
      trigger(TIMING.ON_CARD_GAINED, { pid: pid, card: card, zone: 'hand' });
      return card;
    }

    // -----------------------------------------------------------------------
    // HP change, damage, dying, death
    // -----------------------------------------------------------------------
    function hpChange(pid, delta, meta) {
      var p = g.players[pid];
      if (!p || p.dead || !delta) return 0;
      var ctx = { pid: pid, delta: delta, source: meta && meta.source, reason: meta && meta.reason,
                  maskListeners: !!(meta && meta.maskListeners) };
      trigger(TIMING.BEFORE_HP_CHANGE, ctx);
      var before = p.hp;
      g.hpBefore = g.hpBefore || {};
      g.hpBefore[pid] = before;
      p.hp = Math.max(0, Math.min(p.maxHp, p.hp + ctx.delta));
      var actual = p.hp - before;
      if (actual !== 0) {
        if (actual < 0) p.flags.cumHpLost = Number(p.flags.cumHpLost || 0) + (-actual);
        if (actual > 0) { g.flags.healedTurn = g.flags.healedTurn || {}; g.flags.healedTurn[pid] = true; }
        ruleLog('HP_CHANGE', { dst: pid, value: actual, type: ctx.delta > 0 ? 'heal' : 'lose',
                               src: meta && meta.source, by: meta && meta.by });
        if (!ctx.maskListeners) trigger(TIMING.ON_HP_CHANGE, {
          pid: pid, delta: actual, source: meta && meta.source, reason: meta && meta.reason
        });
      }
      return actual;
    }
    function swapHp(a, b) {
      var pa = g.players[a], pb = g.players[b];
      if (!pa || !pb || pa.dead || pb.dead || a === b) return;
      var tmp = pa.hp; pa.hp = pb.hp; pb.hp = tmp;
      ruleLog('SWAP_HP', { src: a, dst: b, value: pa.hp, extra: pb.hp });
      // Single broadcast, never two heal/lose chains (bug #16).
      trigger(TIMING.ON_HP_CHANGE, { pid: a, delta: 0, swappedWith: b, atomic: true });
      trigger(TIMING.ON_HP_CHANGE, { pid: b, delta: 0, swappedWith: a, atomic: true });
      emit('hpSwap', { a: a, b: b, hpA: pa.hp, hpB: pb.hp });
    }
    function heal(pid, n) {
      var p = g.players[pid];
      if (!p || p.dead) return 0;
      var before = p.hp;
      var got = hpChange(pid, n || 1, { reason: 'heal' });
      if (got > 0) {
        emit('peach', { pid: pid, amount: got });
        if (g.dying && g.dying.pid === pid) {
          g.dying.need = Math.max(0, g.dying.need - got);
          if (g.dying.need <= 0) {
            var d = g.dying;
            g.dying = null;
            trigger(TIMING.ON_DYING_RECOVER, { pid: pid, source: d.source });
            popFrame(d.frame);
            settle();
          }
        }
      }
      return got;
    }

    function damage(target, amount, source, card, opts) {
      opts = opts || {};
      if (g.gameOver || !g.players[target] || g.players[target].dead) return 0;
      // 全局重入保护：防止 AFTER_DAMAGE 钩子互相追加伤害形成无限递归
      g._damageDepth = (g._damageDepth || 0) + 1;
      if (g._damageDepth > 3) {
        g._damageDepth--;
        ruleLog('DAMAGE_REENTRY_BLOCKED', { src: source, dst: target, extra: opts.by || '' });
        return 0;
      }
      try { return damageInner(target, amount, source, card, opts); }
      finally { g._damageDepth--; }
    }
    function damageInner(target, amount, source, card, opts) {
      var d = defOf(card);
      var dmgType = opts.damage_type || (d && d.damage_type !== 'none' ? d.damage_type : 'normal');
      var ctx = {
        source: (source === undefined ? null : source),
        target: target,
        amount: Math.max(0, Number(amount) || 0),
        damage_type: dmgType,
        card: card || null,
        is_transmitted: !!opts.is_transmitted,
        tags: (opts.tags || []).slice(),
        prevent: false,
        by: card && card.card_id ? 'card:' + card.card_id : (opts.by || null)
      };
      trigger(TIMING.BEFORE_DAMAGE, ctx);
      if (ctx.prevent) {
        ruleLog('DAMAGE_PREVENTED', { src: ctx.source, dst: target, type: ctx.damage_type,
                                      value: ctx.amount, by: ctx.by });
        return 0; // must NOT enter ON_DAMAGE (spec 5.5-6)
      }
      // Armor / locked damage modifiers at BEFORE_DAMAGE
      var targetArmor = g.players[target].equip.armor;
      var ad = defOf(targetArmor);
      if (ad && ad.tags.indexOf('fire_vuln') >= 0 && ctx.damage_type === 'fire') ctx.amount += 1;
      // 裸衣（sg_xuchu_1）：本回合少摸一张后，首次造成伤害 +1（设后立即消费）
      if (ctx.source != null && g.flags.xuchuTurn && g.flags.xuchuTurn[ctx.source]) {
        ctx.amount += 1;
        g.flags.xuchuTurn[ctx.source] = false;
      }
      if (ad && ad.tags.indexOf('cap_damage_1') >= 0 && ctx.amount > 1) ctx.amount = 1;
      if (g.flags.immuneDamage[target] || g.flags.preventDamage[target]) {
        if (g.flags.preventDamage[target]) g.flags.preventDamage[target] = false;
        ruleLog('DAMAGE_PREVENTED', { src: ctx.source, dst: target, type: ctx.damage_type,
                                      value: ctx.amount, by: ctx.by });
        return 0;
      }
      if (g.flags.damageAsHeal[target]) {
        g.flags.damageAsHeal[target] = false;
        return heal(target, ctx.amount);
      }
      if (ctx.amount <= 0) return 0;

      var dyingAlreadyActive = !!g.dying;
      var follow = {
        type: 'resolve', label: 'damage_followup', state: 'active',
        data: ctx,
        onResume: function (f) {
          popFrame(f);
          damageFollowup(ctx);
          settle();
        }
      };
      if (!dyingAlreadyActive) pushFrame(follow); // caller paused; follow sits under any dying interrupt
      hpChange(target, -ctx.amount, { source: ctx.source, reason: 'damage', by: ctx.by });
      g.flags.lastSrcByTarget = g.flags.lastSrcByTarget || {};
      g.flags.lastSrcByTarget[target] = source;
      ruleLog('DAMAGE', { src: ctx.source, dst: target, type: ctx.damage_type,
                          value: ctx.amount, by: ctx.by,
                          extra: ctx.is_transmitted ? 'transmitted' : null });
      emit('damage', { pid: target, source: ctx.source, amount: ctx.amount,
                       damage_type: ctx.damage_type, card: cardView(card), is_transmitted: ctx.is_transmitted,
                       delta: { before: (g.hpBefore && g.hpBefore[target] != null ? g.hpBefore[target] : g.players[target].hp),
                                after: g.players[target].hp, maxHp: g.players[target].maxHp } });
      // Source's "dealing damage" skills gate on is_transmitted inside dispatch.
      trigger(TIMING.ON_DAMAGE, ctx);

      if (g.players[target].hp <= 0 && !g.gameOver) beginDying(target, ctx.source);
      // 记录「本回合受过伤」：damaged_this_turn(x) 条件与柯毕/波妮等技能使用
      if (ctx.amount > 0) {
        g.flags.damagedTurn = g.flags.damagedTurn || {};
        g.flags.damagedTurn[target] = (g.flags.turnSerial || 0);
      }
      if (!dyingAlreadyActive && !g.dying && g.stack.indexOf(follow) >= 0) {
        popFrame(follow);
        damageFollowup(ctx);
        settle();
      } else if (dyingAlreadyActive) {
        damageFollowup(ctx);
      }
      return ctx.amount;
    }
    function damageFollowup(ctx) {
      trigger(TIMING.AFTER_DAMAGE, ctx);
      if (ctx.is_transmitted || (ctx.damage_type !== 'fire' && ctx.damage_type !== 'thunder')) return;
      var p = g.players[ctx.target];
      if (!p || p.dead || !p.chained) return;
      var visited = Object.create(null);
      visited[ctx.target] = true;
      var n = g.players.length;
      for (var step = 1; step < n; step++) {
        var id = (ctx.target + step) % n;
        if (visited[id]) continue;
        visited[id] = true;
        var q = g.players[id];
        if (q.dead || !q.chained) continue;
        // One round only, never back to original target; source's "dealing damage"
        // skills are skipped via is_transmitted = true (bug #15).
        damage(id, ctx.amount, ctx.source, ctx.card, {
          damage_type: ctx.damage_type,
          is_transmitted: true,
          tags: ['transmitted'],
          by: ctx.by
        });
        if (g.gameOver) return;
      }
    }

    function kill(pid, source) {
      var p = g.players[pid];
      if (p.dead) return;
      p.dead = true;
      p.hp = 0;
      p.revealed = true;
      // v1.0.21：阵亡即公开身份，并在本局剩余时间内一直展示（身份文本由 lang.identities 解析）
      p.roleRevealedOnDeath = true;
      p.roleRevealedAt = g.round;
      // 阵亡时清理其残留的濒死状态/结算栈帧/响应帧，否则 pending 停在 dead 玩家上导致死锁
      if (g.dying && g.dying.pid === pid) g.dying = null;
      for (var si = g.stack.length - 1; si >= 0; si--) {
        if (g.stack[si] && g.stack[si].pid === pid) popFrame(g.stack[si]);
      }
      for (var ri = g.resp.length - 1; ri >= 0; ri--) {
        if (g.resp[ri] && g.resp[ri].pid === pid) {
          var deadFrame = g.resp.splice(ri, 1)[0];
          popFrame(deadFrame);
        }
      }
      if (g.pending && g.pending.pid === pid) syncPending();
      var all = p.hand.slice();
      p.hand = [];
      for (var k in p.equip) {
        if (p.equip[k]) { all.push(p.equip[k]); p.equip[k] = null; }
      }
      for (var j = 0; j < p.judge.length; j++) all.push(p.judge[j]);
      p.judge = [];
      g.discard = g.discard.concat(all);
      clearMarkersOnDeath(pid);
      invalidateDistance();
      ruleLog('DEATH', { src: source, dst: pid, extra: g.mode === 'duel' ? '' : p.role });
      emit('kill', { pid: pid, source: source, role: g.mode === 'duel' ? null : p.role,
                     roleName: g.mode === 'duel' ? '' : ((Data.lang.identities && Data.lang.identities[p.role]) || p.role) });
      trigger(TIMING.ON_DEATH, { pid: pid, source: source });
      // Identity mode kill rewards (mode_spec 4.2 / 4.3)
      if (g.mode !== 'duel' && source != null && g.players[source] && !g.players[source].dead) {
        if (p.role === 'rebel') {
          draw(source, 3); // rebel death: killer draws 3
          ruleLog('REBEL_REWARD', { src: source, dst: pid, value: 3 });
        } else if (p.role === 'loyalist' && g.players[source].role === 'lord') {
          var lord = g.players[source];
          lord.hand.slice().forEach(function (c) { api.discardFromHand(source, c.card_id); });
          for (var es in lord.equip) {
            if (lord.equip[es]) { var ec = lord.equip[es]; lord.equip[es] = null; onEquipLost(source, ec, es); }
          }
          ruleLog('LORD_PENALTY', { src: source, dst: pid });
        }
      }
      checkWin();
    }
    function beginDying(pid, source) {
      if (g.dying || g.gameOver || !g.players[pid] || g.players[pid].dead) return;
      var d = { pid: pid, source: source, need: Math.max(1, 1 - g.players[pid].hp), asked: {}, roundHeal: false, frame: null };
      g.dying = d;
      d.frame = pushFrame({
        type: 'dying', label: 'dying', pid: pid,
        onEnter: function (f) {
          d.frame = f;
          trigger(TIMING.ON_DYING, { pid: pid, source: source, need: d.need });
          ruleLog('DYING', { src: source, dst: pid, value: d.need });
          askNextHeal();
        }
      });
    }
    function askNextHeal() {
      if (!g.dying || g.gameOver) return;
      var d = g.dying;
      if (d.need <= 0) { g.dying = null; popFrame(d.frame); settle(); return; }
      var n = g.players.length;
      for (var i = 0; i < n; i++) {
        var id = (d.pid + i) % n;
        if (d.asked[id] || g.players[id].dead) continue;
        d.asked[id] = true;
        // 完杀（sg_jiaxu_1）：贾诩回合内的濒死结算，除濒死角色本人外其他人不能使用【药剂】
        if (g.flags.wanshaTurn != null && g.flags.wanshaTurn === (g.flags.turnSerial || 0) && id !== d.pid) continue;
        var hasHeal = g.players[id].hand.some(function (c) {
          var def = defOf(c); return def && (def.sub_type === 'heal' || def.sub_type === 'wine');
        });
        if (!hasHeal) continue;
        pushResp({
          pid: id, allow: 'heal',
          prompt: 'response.heal',
          sourcePid: d.pid, sourceCard: null,
          filter: function (c) { var def = defOf(c); return def && (def.sub_type === 'heal' || def.sub_type === 'wine'); },
          onDone: function (c) {
            if (c) {
              d.roundHeal = true;
              heal(d.pid, 1);
              if (g.dying === d) askNextHeal();
            } else {
              if (g.dying === d) askNextHeal();
            }
          }
        });
        return;
      }
      if (d.roundHeal && d.need > 0) {
        d.asked = {};
        d.roundHeal = false;
        askNextHeal();
        return;
      }
      var victim = d.pid;
      g.dying = null;
      kill(victim, d.source);
      popFrame(d.frame);
      settle();
    }

    // -----------------------------------------------------------------------
    // Win condition & round cap
    // -----------------------------------------------------------------------
    // 身份局胜负只看终局阵营，不看个人阵亡时刻：
    // winnerFaction ∈ { LORD_SIDE, REBEL, SPY, DRAW }（决斗模式为 DUELIST）
    var LEGACY_WINNER_OF_FACTION = { LORD_SIDE: 'lord', REBEL: 'rebel', SPY: 'traitor', DRAW: 'draw', DUELIST: 'duelist' };
    Core.LEGACY_WINNER_OF_FACTION = LEGACY_WINNER_OF_FACTION;
    // result = f(identity, winnerFaction)，与本人是否阵亡无关
    function resultFor(role, faction) {
      if (faction === 'LORD_SIDE') return (role === 'lord' || role === 'loyalist') ? 'WIN' : 'LOSE';
      if (faction === 'REBEL') return role === 'rebel' ? 'WIN' : 'LOSE';
      if (faction === 'SPY') return role === 'traitor' ? 'WIN' : 'LOSE';
      return 'DRAW';
    }
    Core.resultFor = resultFor;
    function finishGame(faction, byRoundLimit, winnerPid) {
      if (g.gameOver) return;
      g.gameOver = true;
      g.winnerFaction = faction;
      g.winner = LEGACY_WINNER_OF_FACTION[faction] || faction;
      g.winnerPid = winnerPid == null ? null : winnerPid;
      g.pending = null;
      g.resp = [];
      g.stack = [];
      // 终局遍历全部玩家（含已阵亡），先写 result，再广播 win/lose
      for (var k = 0; k < g.players.length; k++) {
        var pl = g.players[k];
        if (g.mode === 'duel') pl.result = (winnerPid != null && pl.id === winnerPid) ? 'WIN' : 'LOSE';
        else pl.result = resultFor(pl.role, faction);
      }
      ruleLog('GAME_OVER', { extra: g.winner, value: byRoundLimit ? 1 : 0 });
      for (var i = 0; i < g.players.length; i++) {
        emit(g.players[i].result === 'WIN' ? 'win' : 'lose',
             { pid: i, winner: g.winner, winnerFaction: faction, result: g.players[i].result,
               byRoundLimit: !!byRoundLimit });
      }
      trigger(TIMING.ON_GAME_OVER, { winner: g.winner, winnerFaction: faction, winnerPid: g.winnerPid, byRoundLimit: !!byRoundLimit });
    }
    // 终局条件只有两个：① 主公死亡；② 所有反贼与所有内奸均已阵亡（主公方胜）。
    function checkWin() {
      if (g.gameOver) return true;
      var alive = alivePlayers();
      if (g.mode === 'duel') {
        if (alive.length <= 1) {
          finishGame('DUELIST', false, alive.length ? alive[0].id : null);
          return true;
        }
        return false;
      }
      var lord = alive.filter(function (p) { return p.role === 'lord'; })[0];
      if (!lord) {
        // 主公死亡：除主公外场上仅剩内奸一人存活 → 内奸胜；否则 → 反贼方胜
        var others = alive.filter(function (p) { return p.role !== 'lord'; });
        var spyWin = others.length === 1 && others[0].role === 'traitor';
        finishGame(spyWin ? 'SPY' : 'REBEL', false);
        return true;
      }
      var rebelsAlive = alive.filter(function (p) { return p.role === 'rebel'; }).length;
      var traitorsAlive = alive.filter(function (p) { return p.role === 'traitor'; }).length;
      if (rebelsAlive === 0 && traitorsAlive === 0) {
        finishGame('LORD_SIDE', false);
        return true;
      }
      return false;
    }
    function forcedEndByRoundLimit() {
      if (g.mode === 'duel') {
        var alive2 = alivePlayers();
        var bestP = alive2.slice().sort(function (a, b) { return b.hp - a.hp; })[0];
        finishGame('DUELIST', true, bestP ? bestP.id : null);
        return;
      }
      var sums = { LORD_SIDE: 0, REBEL: 0, SPY: 0 };
      alivePlayers().forEach(function (p) {
        var hp = Math.max(0, Number(p.hp) || 0);
        if (p.role === 'lord' || p.role === 'loyalist') sums.LORD_SIDE += hp;
        else if (p.role === 'rebel') sums.REBEL += hp;
        else sums.SPY += hp;
      });
      var best = Math.max(sums.LORD_SIDE, sums.REBEL, sums.SPY);
      var top = Object.keys(sums).filter(function (k) { return sums[k] === best; });
      finishGame(top.length === 1 ? top[0] : 'DRAW', true);
    }

    // -----------------------------------------------------------------------
    // Public API passed to cards.js / skills.js / ai
    // -----------------------------------------------------------------------
    var api = {
      g: g, rng: rng, log: log, emit: emit, on: on, trigger: trigger, ruleLog: ruleLog,
      Core: Core, Data: Data, TIMING: TIMING, LIMIT: Core.LIMIT,
      normalize: normalize, defOf: defOf, cardView: cardView, t: t,
      skillText: skillText, heroText: heroText,
      pushFrame: pushFrame, popFrame: popFrame, settle: settle, pushResp: pushResp,
      topFrame: topFrame, invalidateDistance: invalidateDistance,
      distance: distance, seatDistance: seatDistance, attackRange: attackRange,
      alivePlayers: alivePlayers, nextAlive: nextAlive, handCard: handCard,
      removeHandCard: removeHandCard, removeFromZone: removeFromZone,
      addMarker: addMarker, removeMarker: removeMarker, clearMarkersOnDeath: clearMarkersOnDeath,
      limitKey: limitKey, canUseLimited: canUseLimited, consumeLimit: consumeLimit, clearLimits: clearLimits,
      draw: draw, drawOne: drawOne, discardFromHand: discardFromHand, discardAny: discardAny,
      equip: equip, judge: judge, addJudgeRewriter: addJudgeRewriter, takeJudgeCard: takeJudgeCard,
      hpChange: hpChange, swapHp: swapHp, heal: heal, damage: damage, kill: kill,
      checkWin: checkWin,
      // compatibility helpers used by skills / cards
      addRange: function (pid, n) { g.flags.rangeMod[pid] = (g.flags.rangeMod[pid] || 0) + (n || 0); },
      setRangeOverride: function (pid, n) { g.flags.rangeOverride[pid] = (n == null ? null : Number(n)); },
      addDistance: function (pid, n) { g.flags.distMod[pid] = (g.flags.distMod[pid] || 0) + (n || 0); invalidateDistance(); },
      setCanUse: function (pid, kind, allowed) {
        var key = kind === 'strike' ? 'canUseStrike' : 'canUseTrick';
        g.flags[key][pid] = !!allowed;
      },
      addDamageBonus: function (pid, n) { g.flags.damageBonus[pid] = (g.flags.damageBonus[pid] || 0) + (n || 0); },
      takeDamageBonus: function (pid) { var v = g.flags.damageBonus[pid] || 0; g.flags.damageBonus[pid] = 0; return v; },
      addSlashLimit: function (pid, n) { g.flags.strikeLimit[pid] = (g.flags.strikeLimit[pid] || 1) + (n || 0); },
      addExtraTargets: function (pid, n) { g.flags.extraTargets[pid] = (g.flags.extraTargets[pid] || 0) + (n || 0); },
      setNoDodge: function (pid, v) { g.flags.noDodge[pid] = v === undefined ? true : !!v; },
      setImmune: function (pid, kind, v) {
        var key = { chain: 'immuneChain', flip: 'immuneFlip', equip: 'immuneDiscardEquip', damage: 'immuneDamage' }[kind];
        if (key) g.flags[key][pid] = v === undefined ? true : !!v;
      },
      setPreventDamage: function (pid, v) { g.flags.preventDamage[pid] = v === undefined ? true : !!v; },
      setDamageAsHeal: function (pid, v) { g.flags.damageAsHeal[pid] = v === undefined ? true : !!v; },
      setChained: function (pid, v) {
        if (g.flags.immuneChain[pid]) return;
        g.players[pid].chained = v === undefined ? !g.players[pid].chained : !!v;
        invalidateDistance();
      },
      flip: function (pid) {
        if (g.flags.immuneFlip[pid]) return;
        // Unified downgrade (mode_spec 4.4): flip = skip the player's next whole turn.
        g.players[pid].skipNextTurn = true;
        g.players[pid].flipped = true;
        ruleLog('FLIP_SKIP_NEXT_TURN', { dst: pid });
      },
      showHand: function (observer, target) {
        var cards = g.players[target].hand.map(cardView);
        g.flags.revealedHands[observer] = g.flags.revealedHands[observer] || {};
        g.flags.revealedHands[observer][target] = cards;
        emit('skill', { pid: observer, target: target, kind: 'showHand', cards: cards });
        return cards;
      },
      promptChoice: function (pid, options, prompt, cb) {
        var id = ++g._cbId;
        g._cb[id] = cb;
        var safePrompt = prompt || { key: 'prompt.choose', params: {} };
        var frame = pushResp({
          pid: pid, allow: 'choose', prompt: safePrompt, options: options,
          onDone: function (choice) { if (cb) cb(choice); }
        });
        g.pending = { type: 'choose', pid: pid, prompt: prompt, options: options, cbId: id };
        return frame;
      },
      promptDiscard: function (pid, count, prompt, cb) {
        var id = ++g._cbId;
        g._cb[id] = cb;
        var frame = pushResp({
          pid: pid, allow: 'discard', prompt: prompt || 'discard', need: count,
          onDone: function (cards) { if (cb) cb(cards); }
        });
        g.pending = { type: 'discard', pid: pid, need: count, prompt: prompt, cbId: id };
        return frame;
      },
      askResponse: pushResp,
      skills: function () { return Skills; },
      cards: function () { return Cards; }
    };

    // -----------------------------------------------------------------------
    // Phase machine
    // -----------------------------------------------------------------------
    function discardNeed() {
      var p = g.players[g.current];
      if (!p || p.dead) return 0;
      // 克己（sg_lumeng_1）：本回合未使用过【开火】则跳过弃牌阶段
      var hero = Data.heroById && Data.heroById[p.heroId];
      if (hero && hero.skills && hero.skills.indexOf('sg_lumeng_1') >= 0 && !(Number(g.flags.strikeUsed[g.current]) > 0)) return 0;
      return Math.max(0, p.hand.length - Math.max(0, p.hp));
    }
    function syncPending() {
      if (g.gameOver) { g.pending = null; return; }
      if (g.resp.length) {
        var f = g.resp[g.resp.length - 1];
        if (f.allow === 'choose') {
          g.pending = { type: 'choose', pid: f.pid, prompt: f.prompt, options: f.options, cbId: f.id };
        } else if (f.allow === 'discard') {
          g.pending = { type: 'discard', pid: f.pid, prompt: f.prompt, need: f.need, cbId: f.id };
        } else {
          g.pending = { type: 'respond', pid: f.pid, allow: f.allow, prompt: f.prompt };
        }
        return;
      }
      if (g.phase === 'play' && g.players[g.current] && !g.players[g.current].dead) {
        g.pending = { type: 'play', pid: g.current };
      } else if (g.phase === 'discard') {
        var need = discardNeed();
        g.pending = need > 0 ? { type: 'discard', pid: g.current, need: need, prompt: 'discard.excess' } : null;
      } else {
        g.pending = null;
      }
    }
    function prepareTurn() {
      var pid = g.current;
      // 准备阶段技能可能弹出选择/响应而中途暂停；恢复推进时不能重复执行整个回合开始流程
      if (g._prepPaused) {
        g._prepPaused = false;
        g.phase = 'judge';
        trigger(TIMING.PHASE_START, { pid: pid, phase: g.phase });
        return;
      }
      g.flags.turnSerial = (g.flags.turnSerial || 0) + 1;
      g.flags.turnCount = g.flags.turnCount || {};
      g.flags.turnCount[pid] = (g.flags.turnCount[pid] || 0) + 1;
      expireBans(pid);
      clearTransientImmune(pid);
      if (g.players[pid].skipNextTurn || g.players[pid].flipped) {
        g.players[pid].skipNextTurn = false;
        g.players[pid].flipped = false;
        ruleLog('TURN_SKIPPED', { src: pid });
        emit('turnStart', { pid: pid, round: g.round, skipped: true });
        g.phase = 'end';
        return;
      }
      clearLimits(pid, [Core.LIMIT.PER_TURN, Core.LIMIT.PER_PHASE]);
      g.flags.manualSkillUsed[pid] = {};
      g.flags.strikeUsed[pid] = 0;
      g.flags.strikeLimit[pid] = 1;
      g.flags.wineUsed[pid] = false;
      g.flags.playedTurn[pid] = 0;
      g.flags.healedTurn[pid] = false;
      g.flags.damageBonus[pid] = 0;
      g.flags.extraTargets[pid] = 0;
      g.flags.noDodge[pid] = false;
      g.flags.skippedDraw[pid] = false;
      g.flags.skippedPlay[pid] = false;
      // 回合级忽略开火次数/距离：每回合开始清零（锁定技的永久豁免存于 perm 层，保留）
      g.flags.ignoreStrikeLimit[pid] = false;
      g.flags.ignoreDistance[pid] = false;
      g.flags.usedSkills[pid] = {};
      g.flags.rangeMod[pid] = 0;
      g.flags.rangeOverride[pid] = null;
      g.flags.distMod[pid] = 0;
      invalidateDistance();
      emit('turnStart', { pid: pid, round: g.round });
      ruleLog('TURN_START', { src: pid });
      g.phase = 'prepare';
      trigger(TIMING.TURN_START, { pid: pid });
      if (g.resp.length || g.pending) { g._prepPaused = true; syncPending(); return; }
      // 准备阶段固定入口（共舞 / 藤蔓 / 堕光 等 phase==prepare 的技能）
      trigger(TIMING.PHASE_START, { pid: pid, phase: 'prepare' });
      if (g.resp.length || g.pending) { g._prepPaused = true; syncPending(); return; }
      g.phase = 'judge';
      trigger(TIMING.PHASE_START, { pid: pid, phase: g.phase });
    }
    function judgePhase() {
      var p = g.players[g.current];
      if (!g.judgeQueue.length) {
        for (var i = p.judge.length - 1; i >= 0; i--) g.judgeQueue.push(p.judge[i]);
        p.judge = [];
      }
      if (!g.judgeQueue.length) { g.phase = 'draw'; trigger(TIMING.PHASE_START, { pid: g.current, phase: g.phase }); return; }
      var card = g.judgeQueue.shift();
      g.discard.push(card);
      if (Cards && Cards.resolveDelayed) {
        Cards.resolveDelayed(g, api, card, g.current);
      }
    }
    function drawPhase() {
      var n = 2;
      if (g.mode === 'duel' && g.round === 1 && g.current === g.firstPlayer) n += Core.MODES.duel.firstDrawDelta;
      // 戏法：摸牌阶段额外摸牌（一次性消费）
      var extra = Number((g.flags.drawBonus && g.flags.drawBonus[g.current]) || 0);
      if (extra) { n += extra; g.flags.drawBonus[g.current] = 0; }
      // 星际改造·太空：爱摸牌阶段多摸一张，其他角色少摸一张
      if (g.flags.env === 'SPACE' && g.flags.envOwner != null) n += (g.current === g.flags.envOwner ? 1 : -1);
      n = Math.max(0, n);
      if (!g.flags.skippedDraw[g.current]) draw(g.current, n);
      g.phase = 'play';
      trigger(TIMING.PHASE_START, { pid: g.current, phase: g.phase });
    }
    function endPhase() {
      trigger(TIMING.PHASE_END, { pid: g.current, phase: 'end' });
      trigger(TIMING.TURN_END, { pid: g.current });
      g.flags.usedLastTurn[g.current] = Number(g.flags.playedTurn[g.current] || 0) > 0;
      var next = nextAlive(g.current);
      if (next <= g.current) {
        g.round++;
        clearLimits(g.current, [Core.LIMIT.PER_ROUND]);
        for (var i = 0; i < g.players.length; i++) clearLimits(i, [Core.LIMIT.PER_ROUND]);
        trigger(TIMING.ROUND_END, { round: g.round - 1 });
        trigger(TIMING.ROUND_START, { round: g.round });
        invalidateDistance();
      }
      g.current = next;
      g.phase = 'prepare';
    }
    function advance() {
      if (g.gameOver) { g.pending = null; return; }
      if (g.round > Core.MAX_ROUNDS) { forcedEndByRoundLimit(); return; }
      for (var guard = 0; guard < 300; guard++) {
        if (g.gameOver) { g.pending = null; return; }
        if (g.round > Core.MAX_ROUNDS) { forcedEndByRoundLimit(); return; }
        if (checkWin()) return;
        if (g.dying) { syncPending(); return; }
        if (g.resp.length) { syncPending(); return; }
        var cur = topFrame();
        if (cur && cur.state === 'active' && cur.type === 'resolve' && cur.onResume) {
          cur.onResume(cur);
          continue;
        }
        if (cur && cur.state === 'active' && cur.type !== 'phase') { return; }
        if (g.players[g.current] && g.players[g.current].dead) {
          var nx = nextAlive(g.current);
          if (nx === g.current) { forcedEndByRoundLimit(); return; }
          g.current = nx; g.phase = 'prepare';
        }
        switch (g.phase) {
          case 'prepare': prepareTurn(); break;
          case 'judge': judgePhase(); break;
          case 'draw': drawPhase(); break;
          case 'play':
            if (g.flags.skippedPlay[g.current]) { g.phase = 'discard'; break; }
            syncPending(); return;
          case 'discard':
            if (discardNeed() > 0) { syncPending(); return; }
            g.phase = 'end'; break;
          case 'end': endPhase(); break;
          default: g.phase = 'prepare'; break;
        }
      }
      forcedEndByRoundLimit();
    }

    // -----------------------------------------------------------------------
    // legalActions / getState / step (UI contract preserved)
    // -----------------------------------------------------------------------
    function heroSkills(pid) {
      var h = Data.heroById[g.players[pid].heroId];
      return h ? (h.skills || []) : [];
    }
    function lordSkillActive(pid, sid) {
      if (!isLordSkill(sid)) return true;
      if (g.mode === 'duel') return false;
      return g.players[pid].role === 'lord'; // by current identity, never by kingdom
    }
    function manualSkillReady(pid, sid) {
      var used = g.flags.manualSkillUsed[pid] || (g.flags.manualSkillUsed[pid] = {});
      return !used[sid];
    }
    function manualSkillCard(pid, spec) {
      var p = g.players[pid];
      if (!p || p.dead) return null;
      var cond = String(spec.condition || '');
      var cost = String(spec.cost || '');
      var allTargets = alivePlayers().filter(function (t) { return t !== pid; })
        .map(function (t) { return t.id; });
      // 代价为交出装备：身上没有装备直接不可发动
      if (/^give_equip/.test(cost)) {
        var hasEq = false;
        for (var ek in p.equip) if (p.equip[ek]) hasEq = true;
        if (!hasEq) return null;
      }
      var need = requiredHandCost(spec.cost);
      if (need > 0 && p.hand.length < need) return null;
      // 「将一张手牌当【开火】使用」类代价：手上必须有一张牌
      if (/^use_card_as:/.test(cost) && p.hand.length < 1) return null;
      // 1) 条件依赖牌面（card./played./used.）：从手牌中找一张可打出且有目标的牌作锚点
      if (/\b(card|played|used)\./.test(cond)) {
        if (!Cards || !Cards.canPlay) return null;
        for (var i = 0; i < p.hand.length; i++) {
          var c = p.hand[i];
          if (!Cards.canPlay(g, api, pid, c)) continue;
          var targets = (Cards.targetsFor && Cards.targetsFor(g, api, pid, c)) || [];
          if (!targets.length) continue;
          var cctx = { card: c, targets: targets, target: targets[0], pid: pid, actor: pid, source: pid };
          if (Skills && Skills.evalCond && !Skills.evalCond(cond, g, api, pid, cctx)) continue;
          return { cardUid: c.card_id, targets: allTargets.length ? allTargets : targets, isCost: false };
        }
        return null;
      }
      // 2) 其余出牌阶段主动技不要求手牌锚点（代价、目标都由技能规范决定）
      var anchorCard = p.hand.length ? p.hand[0] : null;
      var ctx = { card: anchorCard, targets: allTargets.length ? allTargets : [pid],
                  target: allTargets.length ? allTargets[0] : pid, pid: pid, actor: pid, source: pid };
      var condOk = false;
      if (/declared_for\(tgt\)/.test(cond)) {
        // 需逐个候选目标检查（已声明过身份的目标不可再选）
        condOk = allTargets.some(function (t2) {
          ctx.target = t2;
          return Skills.evalCond(cond, g, api, pid, ctx);
        });
      } else {
        condOk = !!Skills && Skills.evalCond(cond, g, api, pid, ctx);
      }
      if (!condOk) return null;
      return { cardUid: null, targets: allTargets.length ? allTargets : [pid], isCost: false };
    }
    var MISSING_SKILL_FIELDS = ['usable_phase', 'frequency', 'max_times', 'targets', 'options',
      'condition_text', 'description', 'effect_hint'];
    var warnedSkillConfig = false;
    function warnMissingSkillConfig() {
      if (warnedSkillConfig || typeof console === 'undefined' || !console.warn) return;
      warnedSkillConfig = true;
      var counts = {}, samples = {};
      MISSING_SKILL_FIELDS.forEach(function (f) { counts[f] = 0; samples[f] = []; });
      Object.keys(Data.skillById || {}).forEach(function (sid) {
        var spec = Data.skillById[sid] || {};
        MISSING_SKILL_FIELDS.forEach(function (f) {
          if (spec[f] == null || spec[f] === '') {
            counts[f]++;
            if (samples[f].length < 3) samples[f].push(sid);
          }
        });
      });
      console.warn('[QBS][skill-config] 技能数据缺少规范字段（已留空，不编造规则）',
        JSON.stringify({ counts: counts, samples: samples }));
    }
    var SKILL_TYPE_LABEL = {
      ACTIVE: '主动技', TRIGGERED: '触发技', LOCKED: '锁定技',
      LIMITED: '限定技', AWAKEN: '觉醒技'
    };
    // 统一主动技判定：与五管线分类保持同一口径 —— 管线 A（出牌阶段主动技）即可手动发动，
    // 不再用「代价/效果关键词」猜测（此前漏判 15 条，导致无法点击或被阶段自动触发）。
    function isManualSkill(spec) {
      if (!spec) return false;
      if (spec.type === 'locked' || spec.type === 'awakening') return false;
      if (spec.trigger === 'GAME_START') return false;
      if (spec.manual === true || spec.trigger === 'BEFORE_USE_CARD') return true;
      return pipelineOf(spec) === 'A';
    }
    Core.isManualSkill = isManualSkill;
    // 管线 E 判据（唯一入口 Core.isStageEntrySkill）：固定阶段入口 = 非锁定/非觉醒，
    // 触发时机是回合开始(TURN_START)或准备/判定/摸牌/弃牌/结束阶段(PHASE_START 且条件不是出牌阶段)。
    // 条件含 phase==play 的「出牌阶段限一次」主动技属于管线 A，绝不在此拦截。
    var STAGE_PHASE_RE = /phase==(prepare|judge|draw|discard|end)\b/;
    function isStageEntrySkill(spec) {
      if (!spec || spec.type === 'locked' || spec.type === 'awakening') return false;
      var cond = String(spec.condition || '');
      if (/phase==play/.test(cond)) return false;
      if (spec.trigger === 'TURN_START') return true;
      if (spec.trigger === 'PHASE_START' && STAGE_PHASE_RE.test(cond)) return true;
      return false;
    }
    Core.isStageEntrySkill = isStageEntrySkill;
    // 技能中文全文来自语言包（skills-spec 只有结构化字段，无 raw_text）
    function skillRawText(spec) {
      if (!spec) return '';
      var ls = Data.lang && Data.lang.skills && Data.lang.skills[spec.skill_id];
      return String((ls && ls.text) || spec.raw_text || spec.text || '');
    }
    // 五管线（A 主动技能 / B 事件询问 / C 锁定自动 / D 常驻修改器 / E 固定阶段入口），每条技能有且仅有一个管线
    function pipelineOf(spec) {
      if (!spec) return 'D';
      if (spec.type === 'locked' || spec.type === 'awakening') return 'C';
      if (isStageEntrySkill(spec)) return 'E';
      if (spec.trigger === 'BEFORE_USE_CARD') return 'A';
      if (/phase==play/.test(String(spec.condition || ''))) return 'A';
      var txt = skillRawText(spec);
      if (spec.trigger === 'GAME_START') return /可以/.test(txt) ? 'B' : 'D';
      if (/^(ON_|AFTER_|BEFORE_)|BECOME_TARGET/.test(String(spec.trigger || ''))) {
        return /可以/.test(txt) ? 'B' : 'C';
      }
      return 'D';
    }
    Core.pipelineOf = pipelineOf;
    Core.skillRawText = skillRawText;
    function skillTypeInfo(spec) {
      if (spec.type === 'locked') return { type: 'LOCKED', label: SKILL_TYPE_LABEL.LOCKED };
      if (spec.type === 'awakening') return { type: 'AWAKEN', label: SKILL_TYPE_LABEL.AWAKEN };
      if (spec.type === 'ultimate' || spec.limit_domain === Core.LIMIT.PER_GAME) {
        return { type: 'LIMITED', label: SKILL_TYPE_LABEL.LIMITED };
      }
      if (isManualSkill(spec)) return { type: 'ACTIVE', label: SKILL_TYPE_LABEL.ACTIVE };
      return { type: 'TRIGGERED', label: SKILL_TYPE_LABEL.TRIGGERED };
    }
    // Lossless 1:1 mapping of condition DSL atoms to Chinese; unmappable expressions stay empty.
    var CONDITION_ATOM_TEXT = {
      'always': '无额外条件',
      'phase==play': '出牌阶段',
      'phase==prepare': '准备阶段',
      'phase==draw': '摸牌阶段',
      'turn_owner==self': '自己的回合',
      'turn_owner==actor': '发动者的回合',
      'outside_turn': '回合外',
      'dmg.target==self': '自己成为伤害目标时',
      'dmg.src==self': '自己造成伤害时',
      'dmg.src!=nil': '存在伤害来源时',
      'dmg.src!=self': '伤害来源不是自己时',
      'dmg.value>=1': '伤害值至少 1 点',
      'card.sub_type==strike': '使用【开火】时',
      'target==self': '目标是自己时',
      'target!=self': '目标不是自己时',
      'actor!=self': '发动者不是自己时',
      'hp_change>0': '体力增加时',
      'dead_count==0': '无人阵亡时',
      'played.rank==1': '打出点数为 1 的牌时',
      'judge.owner==self': '判定牌属于自己时',
      '!used_last_turn': '上回合未使用过',
      'hp(self)==1': '自身体力为 1',
      'hp(self)>=3': '自身体力至少 3 点',
      'equipped_count(self)>=1': '已装备至少 1 件装备',
      'cum_hp_lost(self)>=2': '累计已失去至少 2 点体力',
      'strike_count(actor,this_turn)==2': '发动者本回合已使用 2 张【开火】'
    };
    function splitConditionTopLevel(expr, op) {
      var parts = [], depth = 0, buf = '', i = 0;
      while (i < expr.length) {
        var ch = expr.charAt(i);
        if (ch === '(') depth++;
        else if (ch === ')') depth--;
        if (depth === 0 && expr.slice(i, i + op.length) === op) {
          parts.push(buf.trim()); buf = ''; i += op.length; continue;
        }
        buf += ch; i++;
      }
      parts.push(buf.trim());
      return parts;
    }
    function deriveConditionText(expr) {
      if (typeof expr !== 'string' || !expr.trim()) return '';
      var s = expr.trim();
      if (Object.prototype.hasOwnProperty.call(CONDITION_ATOM_TEXT, s)) return CONDITION_ATOM_TEXT[s];
      var orParts = splitConditionTopLevel(s, '||');
      if (orParts.length > 1) {
        var orTexts = orParts.map(deriveConditionText);
        return orTexts.every(Boolean) ? orTexts.join(' 或 ') : '';
      }
      var andParts = splitConditionTopLevel(s, '&&');
      if (andParts.length > 1) {
        var andTexts = andParts.map(deriveConditionText);
        return andTexts.every(Boolean) ? andTexts.join('，') : '';
      }
      return '';
    }
    function requiredHandCost(cost) {
      var s = String(cost || '');
      var m = /^(?:discard_hand|play_card_from_hand):(\d+)$/.exec(s);
      if (m) return Number(m[1]);
      if (s === 'discard_all_hand' || s === 'lose_all_hand') return 1;
      return 0;
    }
    function getLegalSkills(pid) {
      if (!g.players[pid]) return [];
      var p = g.players[pid];
      var legalMap = {};
      legalActions(pid).forEach(function (a) { if (a.type === 'skill') legalMap[a.skillId] = a; });
      var canPlayPhase = !!(g.pending && g.pending.pid === pid && g.pending.type === 'play');
      return heroSkills(pid).map(function (sid) {
        var spec = Data.skillById[sid] || {};
        var ti = skillTypeInfo(spec);
        var clickable = isManualSkill(spec) && ti.type !== 'LOCKED' && ti.type !== 'TRIGGERED' &&
          spec.trigger !== 'GAME_START';
        var domain = spec.limit_domain || Core.LIMIT.LIMIT_NONE;
        var maxTimes = null, remainingTimes = null;
        if (domain !== Core.LIMIT.LIMIT_NONE) {
          var key = limitKey(sid, domain);
          maxTimes = (p.limits[key] === undefined) ? 1 : p.limits[key];
          remainingTimes = Math.max(0, maxTimes - (p.limits[key + ':used'] || 0));
        }
        if (clickable && !manualSkillReady(pid, sid)) {
          maxTimes = maxTimes == null ? 1 : maxTimes;
          remainingTimes = 0;
        }
        // 四维判定：timing → quota → cost → condition；三态 Ready / NeedTarget / Blocked
        var reason = '', reasonCode = 'OK', state = 'Blocked';
        var timingOk = false, quotaOk = false, costOk = false, conditionOk = false;
        if (!clickable) {
          reason = '锁定技自动生效，无需点击'; reasonCode = 'LOCKED';
        } else {
          var limitOk = api.canUseLimited(pid, sid, domain);
          timingOk = !g.gameOver && canPlayPhase && lordSkillActive(pid, sid);
          quotaOk = manualSkillReady(pid, sid) && limitOk;
          var need = requiredHandCost(spec.cost);
          var needEquip = /^give_equip/.test(String(spec.cost || ''));
          var hasEquip = false;
          for (var q in p.equip) if (p.equip[q]) hasEquip = true;
          costOk = need <= p.hand.length && (!needEquip || hasEquip);
          var act = legalMap[sid];
          conditionOk = !!act;
          if (!lordSkillActive(pid, sid)) { reason = '身份限定技能，当前身份不可发动'; reasonCode = 'NOT_LORD'; }
          else if (g.gameOver) { reason = '对局已结束'; reasonCode = 'GAME_OVER'; }
          else if (!canPlayPhase) { reason = '只能在出牌阶段发动'; reasonCode = 'NOT_MY_TURN'; }
          else if (!quotaOk) {
            reason = domain === Core.LIMIT.PER_GAME ? '本局已使用' : '本阶段已使用';
            reasonCode = 'QUOTA_USED';
          } else if (!costOk) {
            reason = needEquip && !hasEquip ? '装备区没有可交出的装备' :
              (need === 1 ? '手牌不足，需弃 1 张' : ('手牌不足，需弃 ' + need + ' 张'));
            reasonCode = 'COST_UNPAYABLE';
          } else if (!conditionOk) {
            reason = '当前没有可指定的角色'; reasonCode = 'NO_LEGAL_TARGET';
          } else {
            var wantsPick = (spec.effects || []).some(function (e) { return /^EFF_CHOICE:/.test(e); }) ||
                            (act.targets && act.targets.length > 1);
            state = wantsPick ? 'NeedTarget' : 'Ready';
            reasonCode = wantsPick ? 'NEED_TARGET' : 'OK';
          }
        }
        var available = state !== 'Blocked';
        var langEntry = (Data.lang && Data.lang.skills && Data.lang.skills[sid]) || {};
        return {
          skill_id: sid, name: skillText(sid), type: ti.type, type_label: ti.label,
          state: state, timing_ok: timingOk, quota_left: remainingTimes,
          condition_ok: conditionOk, cost_ok: costOk, reason_code: reasonCode,
          available: available, reason: reason,
          remaining_times: remainingTimes, max_times: maxTimes,
          condition_text: spec.condition_text || deriveConditionText(spec.condition),
          usable_phase: spec.usable_phase || '',
          cost: spec.cost && spec.cost !== 'none' ? spec.cost : '',
          targets: spec.targets || null,
          options: spec.options || null,
          description: spec.description || langEntry.text || '',
          effect_hint: spec.effect_hint || '',
          trigger: spec.trigger || null,
          limit_domain: domain,
          action: available ? legalMap[sid] : null
        };
      });
    }
    function legalActions(pid) {
      if (g.gameOver || !g.players[pid] || g.players[pid].dead) return [];
      var out = [];
      if (!g.pending || g.pending.pid !== pid) return out;
      var p = g.players[pid];
      if (g.pending.type === 'play') {
        for (var i = 0; i < p.hand.length; i++) {
          var c = p.hand[i];
          if (Cards && Cards.canPlay && Cards.canPlay(g, api, pid, c)) {
            // 星际改造·火星：非「爱」在没有第二张手牌可弃时不能使用【开火】（用了也会被无效）
            var cd0 = defOf(c);
            if (g.flags.env === 'MARS' && g.flags.envOwner != null && pid !== g.flags.envOwner &&
                cd0 && cd0.sub_type === 'strike' && p.hand.length < 2) continue;
            out.push({
              type: 'play', pid: pid, cardUid: c.card_id, cardName: c.key,
              card_id: c.card_id, name_key: c.name_key, displayName: t(c.name_key),
              targets: (Cards.targetsFor && Cards.targetsFor(g, api, pid, c)) || []
            });
          }
        }
        // 丈八蛇矛（古灵精怪枪）：两张手牌当【开火】使用
        var wdef0 = defOf(p.equip.weapon);
        if (Cards && Cards.synthStrike && wdef0 && (wdef0.tags || []).indexOf('two_cards_as_strike') >= 0 && p.hand.length >= 2) {
          var synth0 = Cards.synthStrike(g);
          // 转化开火同样受每回合【开火】次数、禁开火、目标合法性约束（避免同一出牌阶段无限连打）
          if (!Cards.canPlay || Cards.canPlay(g, api, pid, synth0)) {
            var synthTargets0 = (Cards.targetsFor && Cards.targetsFor(g, api, pid, synth0)) || [];
            if (synthTargets0.length > 0) out.push({
              type: 'play', pid: pid, convert: [p.hand[0].card_id, p.hand[1].card_id],
              cardUid: synth0.card_id, cardName: 'strike', name_key: synth0.name_key,
              displayName: t(synth0.name_key),
              targets: synthTargets0
            });
          }
        }
        heroSkills(pid).forEach(function (sid) {
          if (!lordSkillActive(pid, sid)) return;
          var spec = Data.skillById[sid];
          if (!spec || spec.type === 'locked' || spec.trigger === 'GAME_START') return;
          if (!isManualSkill(spec)) return;
          if (!manualSkillReady(pid, sid) || !api.canUseLimited(pid, sid, spec.limit_domain)) return;
          var anchor = manualSkillCard(pid, spec);
          if (!anchor) return;
          out.push({ type: 'skill', pid: pid, skillId: sid, name: skillText(sid),
                     cardUid: anchor.cardUid, targets: anchor.targets, choose: null });
        });
        out.push({ type: 'pass', pid: pid });
      } else if (g.pending.type === 'respond') {
        var allow = g.pending.allow;
        var f = g.resp[g.resp.length - 1];
        for (var j = 0; j < p.hand.length; j++) {
          var hc = p.hand[j];
          var ok = f && f.filter ? !!f.filter(hc) : (Cards && Cards.matchesAllow && Cards.matchesAllow(hc, allow));
          if (ok) out.push({ type: 'respond', pid: pid, cardUid: hc.card_id, cardName: hc.key, allow: allow });
        }
        out.push({ type: 'respond', pid: pid, cardUid: null, allow: allow });
      } else if (g.pending.type === 'discard') {
        for (var k = 0; k < p.hand.length; k++) {
          out.push({ type: 'discard', pid: pid, cardUids: [p.hand[k].card_id], cardUid: p.hand[k].card_id });
        }
      } else if (g.pending.type === 'choose') {
        (g.pending.options || []).forEach(function (opt) {
          out.push({ type: 'choose', pid: pid, option: opt });
        });
      }
      return out;
    }
    // 版本号驱动重算：覆盖回合/阶段/手牌/体力/装备标记/响应窗口/技能已用，禁止各处手动 Recalculate
    function refreshStateVersion() {
      var fp = [g.round, g.current, g.phase,
        g.pending ? (g.pending.type + ':' + g.pending.pid) : '-',
        g.players.map(function (p) {
          return [p.hp, p.hand.length, p.dead ? 1 : 0,
            Object.keys(p.markers || {}).sort().join('+'),
            ['weapon', 'armor', 'horsePlus', 'horseMinus'].map(function (k) {
              return p.equip[k] ? p.equip[k].card_id : '-';
            }).join('+')].join(',');
        }).join(';'),
        JSON.stringify(g.flags.manualSkillUsed)
      ].join('|');
      if (fp !== g._fingerprint) { g._fingerprint = fp; g.stateVersion++; }
    }
    function getState(pid) {
      refreshStateVersion();
      var self = (pid == null ? g.current : pid);
      var ps = g.players.map(function (p) {
        // 终局公开全部身份，供结算面板逐人展示 身份/存活/胜负
        var visible = g.mode === 'duel' || g.gameOver || p.id === self || p.revealed || p.dead || p.role === 'lord';
        var h = Data.heroById[p.heroId];
        return {
          id: p.id,
          name: p.name,
          heroId: p.heroId,
          heroName: p.heroName,
          heroTitle: p.heroTitle,
          identity: visible ? p.role : null,
          identityName: visible ? (Data.lang.identities ? Data.lang.identities[p.role] : p.role) : (Data.lang.identities ? Data.lang.identities.unknown : 'unknown'),
          // v1.0.21：阵亡英雄身份常驻展示（身份局限定；该标记随 player 存活到最后，直到终局）
          identityRevealed: visible,
          deadRoleName: (p.dead && g.mode !== 'duel') ? ((Data.lang.identities && Data.lang.identities[p.role]) || p.role) : null,
          hp: p.hp,
          maxHp: p.maxHp,
          hand: p.id === self ? p.hand.map(cardView) : p.hand.length,
          // 装备区是公开信息：所有座位统一返回牌面视图，禁止混入布尔占位导致 UI 取错名称
          equip: { weapon: cardView(p.equip.weapon), armor: cardView(p.equip.armor),
                   horsePlus: cardView(p.equip.horsePlus), horseMinus: cardView(p.equip.horseMinus) },
          judge: p.judge.map(cardView),
          chained: p.chained,
          flipped: p.flipped,
          dead: p.dead,
          alive: !p.dead,
          result: p.result || null,
          markers: Object.assign({}, p.markers),
          skipNextTurn: !!p.skipNextTurn,
          skills: heroSkills(p.id).map(function (sid) {
            var spec = Data.skillById[sid] || {};
            var disabled = !lordSkillActive(p.id, sid);
            return { id: sid, skill_id: sid, name: skillText(sid), text: skillText(sid, 'text'),
                     trigger: spec.trigger || null, limit_domain: spec.limit_domain || Core.LIMIT.LIMIT_NONE,
                     type: spec.type || 'normal', manual: !!spec.manual,
                     is_lord_skill: !!isLordSkill(sid), disabled: disabled };
          })
        };
      });
      var respFrame = g.resp.length ? g.resp[g.resp.length - 1] : null;
      var pending = g.pending ? {
        type: g.pending.type, pid: g.pending.pid, allow: g.pending.allow,
        prompt: promptText(g.pending.prompt, g.pending.allow),
        need: g.pending.need, options: g.pending.options,
        chainDepth: respFrame ? respFrame.chainDepth : 0,
        timeoutMs: respFrame ? respFrame.timeoutMs : 0,
        canDecline: respFrame ? !!respFrame.canDecline : true,
        sourcePid: respFrame ? (respFrame.sourcePid != null ? respFrame.sourcePid : null) : null,
        sourceCard: respFrame && respFrame.sourceCard ? respFrame.sourceCard : null,
        damageType: respFrame ? (respFrame.damageType || null) : null
      } : null;
      return {
        self: self, players: ps, current: g.current, phase: g.phase, round: g.round,
        stateVersion: g.stateVersion,
        pending: pending, deckCount: g.deck.length, discardCount: g.discard.length,
        discardTop: cardView(g.discard[g.discard.length - 1]),
        gameOver: g.gameOver, winner: g.winner, winnerFaction: g.winnerFaction,
        winnerPid: g.winnerPid, duel: !!g.duel,
        mode: g.mode, seatCount: g.seatCount, playerCount: g.players.length,
        firstPlayer: g.firstPlayer, duelBalance: g.duelBalance,
        maxDistance: Core.MODES[g.mode].maxDistance,
        banMust: Data.banMustIds.slice(), banSuggest: Data.banSuggestIds.slice(),
        log: g.log.slice(-30), legal: legalActions(self), legalSkills: getLegalSkills(self),
        knownHands: g.flags.revealedHands[self] || {},
        roundLimit: Core.MAX_ROUNDS, seed: g.seed, lastJudge: g.lastJudge
      };
    }
    function step(action) {
      if (g.gameOver) return getState(action && action.pid);
      if (!action) action = g.pending ? { type: g.pending.type === 'respond' ? 'respond' : 'pass', pid: g.pending.pid } : { type: 'pass', pid: g.current };
      var pid = action.pid == null ? (g.pending ? g.pending.pid : g.current) : action.pid;
      var p = g.players[pid];
      if (!p || p.dead) { advance(); return getState(pid); }

      // Response / choose / discard frames are resolved top-of-stack (LIFO).
      if (g.resp.length) {
        var f = g.resp[g.resp.length - 1];
        if (f.pid !== pid) return getState(pid);
        if (f.allow === 'choose') {
          g.resp.pop(); popFrame(f);
          if (f.onDone) f.onDone(action.option);
          settle(); advance(); return getState(pid);
        }
        if (f.allow === 'discard') {
          var uids = action.cardUids || (action.cardUid ? [action.cardUid] : []);
          var cards = [];
          for (var q = 0; q < uids.length; q++) {
            var dc = removeHandCard(pid, uids[q]);
            if (dc) { cards.push(dc); g.discard.push(dc); }
          }
          if (!cards.length) return getState(pid);
          g.resp.pop(); popFrame(f);
          if (f.onDone) f.onDone(cards);
          settle(); advance(); return getState(pid);
        }
        // respond frame
        var card = action.cardUid ? handCard(pid, action.cardUid) : null;
        if (card && f.filter && !f.filter(card)) return getState(pid);
        g.resp.pop();
        popFrame(f); // parent stays paused until settle()
        if (card) {
          removeHandCard(pid, card.card_id);
          g.discard.push(card);
          ruleLog('PLAY_RESPONSE', { src: pid, by: 'card:' + card.card_id, extra: f.allow });
          if (Cards && Cards.play) Cards.play(g, api, card, pid, f.allow);
        } else {
          ruleLog('PASS_RESPONSE', { src: pid, extra: f.allow });
        }
        trigger(TIMING.ON_RESPONSE, { pid: pid, allow: f.allow, card: card, frame: f });
        if (f.onDone) f.onDone(card || null);
        settle();
        advance();
        return getState(pid);
      }

      if (!g.pending || g.pending.pid !== pid) { advance(); return getState(pid); }
      if (action.type === 'pass') {
        if (g.pending.type === 'play') { g.pending = null; g.phase = 'discard'; }
        advance();
        return getState(pid);
      }
      if (action.type === 'play' && g.pending.type === 'play') {
        // 丈八蛇矛：两张手牌转化为一张【开火】
        var cwDef = defOf(p.equip.weapon);
        if (cwDef && (cwDef.tags || []).indexOf('two_cards_as_strike') >= 0) {
          var convertUids = Array.isArray(action.convert) && action.convert.length === 2 ? action.convert : null;
          // AI/上游可能只回传合成牌 cardUid（未带 convert），此时取当前前两张手牌作为转化素材
          if (!convertUids && action.cardUid && String(action.cardUid).indexOf('__oddgun_') === 0) {
            if (p.hand.length >= 2) convertUids = [p.hand[0].card_id, p.hand[1].card_id];
          }
          if (convertUids) {
            var synthC = Cards.synthStrike(g);
            if (Cards.canPlay && !Cards.canPlay(g, api, pid, synthC)) return getState(pid);
            var targetsC = (action.targets && action.targets.length) ? action.targets :
              ((Cards.targetsFor && Cards.targetsFor(g, api, pid, synthC)) || []);
            g.pending = null;
            Cards.convertTwoAsStrike(g, api, pid, convertUids, targetsC);
            if (!g.resp.length && !g.dying && g.phase === 'play') advance(); else syncPending();
            return getState(pid);
          }
        }
        var c = handCard(pid, action.cardUid);
        if (!c || !Cards || !Cards.canPlay || !Cards.canPlay(g, api, pid, c)) return getState(pid);
        var targets = (action.targets && action.targets.length) ? action.targets :
                      ((Cards.targetsFor && Cards.targetsFor(g, api, pid, c)) || []);
        g.pending = null;
        removeHandCard(pid, c.card_id);
        var d = defOf(c);
        // 延时锦囊由 Cards.use 放进目标判定区（或判定区满时弃置），不能预先同时塞进弃牌堆，否则同一张牌会复制成多份
        if (!d || (d.category !== 'equip' && d.sub_type !== 'trick_delayed')) g.discard.push(c);
        // 星际改造·火星：非「爱」使用【开火】须额外弃置一张手牌，否则此【开火】无效
        if (g.flags.env === 'MARS' && g.flags.envOwner != null && pid !== g.flags.envOwner && d && d.sub_type === 'strike') {
          if (p.hand.length >= 1) {
            var marsExtra = p.hand[p.hand.length - 1];
            removeHandCard(pid, marsExtra.card_id); g.discard.push(marsExtra);
            ruleLog('ENV_MARS_DISCARD', { src: pid, by: 'card:' + marsExtra.card_id });
          } else {
            ruleLog('USE_CANCELLED', { src: pid, by: 'card:' + c.card_id, extra: 'env_mars' });
            if (!g.resp.length && !g.dying && g.phase === 'play') advance(); else syncPending();
            return getState(pid);
          }
        }
        if (Cards && Cards.use) Cards.use(g, api, c, pid, targets, action);
        // If use pushed response frames, they stay pending; otherwise continue turn.
        if (!g.resp.length && !g.dying && g.phase === 'play') advance();
        else syncPending();
        return getState(pid);
      }
      if (action.type === 'skill' && g.pending.type === 'play') {
        var sid = action.skillId;
        var spec = Data.skillById[sid];
        var owned = heroSkills(pid).indexOf(sid) >= 0 && lordSkillActive(pid, sid);
        var anchor = owned && spec && isManualSkill(spec) &&
                     spec.type !== 'locked' ? manualSkillCard(pid, spec) : null;
        if (anchor && manualSkillReady(pid, sid) && api.canUseLimited(pid, sid, spec.limit_domain)) {
          var uid = action.cardUid === anchor.cardUid ? action.cardUid : anchor.cardUid;
          var card = uid ? handCard(pid, uid) : null;
          var targets = (action.targets && action.targets.length) ? action.targets : anchor.targets;
          g.flags.manualSkillUsed[pid][sid] = true;
          g.flags.everUsedSkills = g.flags.everUsedSkills || {};
          g.flags.everUsedSkills[pid] = g.flags.everUsedSkills[pid] || {};
          g.flags.everUsedSkills[pid][sid] = true;
          g.flags.usedSkills = g.flags.usedSkills || {};
          g.flags.usedSkills[pid] = g.flags.usedSkills[pid] || {};
          g.flags.usedSkills[pid][sid] = true;
          consumeLimit(pid, sid, spec.limit_domain);
          ruleLog('SKILL', { src: pid, extra: sid });
          emit('skill', { pid: pid, skill_id: sid, name: skillText(sid),
                           targets: (targets && targets.slice) ? targets.slice() : [] });
          trigger(TIMING.BEFORE_USE_CARD, {
            pid: pid, skill_id: sid, manual: true, card: card,
            targets: targets, target: targets[0] != null ? targets[0] : pid,
            choose: action.choose || null, actor: pid, source: pid
          });
        }
        advance();
        return getState(pid);
      }
      if (action.type === 'discard' && g.pending.type === 'discard') {
        var need = g.pending.need || discardNeed();
        var u = action.cardUids || (action.cardUid ? [action.cardUid] : []);
        var removed = [];
        for (var z = 0; z < u.length && removed.length < need; z++) {
          var rc = removeHandCard(pid, u[z]);
          if (rc) { g.discard.push(rc); removed.push(rc); }
        }
        if (!removed.length) return getState(pid);
        ruleLog('DISCARD', { src: pid, value: removed.length });
        g.pending = null;
        advance();
        return getState(pid);
      }
      log('[engine] unhandled action: ' + action.type);
      advance();
      return getState(pid);
    }

    // -----------------------------------------------------------------------
    // Save / load (limits, ultimate flags, awaken flags & markers persist)
    // -----------------------------------------------------------------------
    function serialize() {
      return JSON.parse(JSON.stringify({
        seed: g.seed, players: g.players, deck: g.deck, discard: g.discard,
        current: g.current, phase: g.phase, round: g.round, pending: g.pending,
        resp: g.resp, dying: g.dying, gameOver: g.gameOver, winner: g.winner,
        winnerFaction: g.winnerFaction, winnerPid: g.winnerPid, mode: g.mode, seatCount: g.seatCount,
        duelBalance: g.duelBalance, firstPlayer: g.firstPlayer, playerCount: g.playerCount,
        duel: g.duel, log: g.log, distanceCache: {}, flags: g.flags,
        judgeQueue: g.judgeQueue, judgeModifiers: [], lastJudge: g.lastJudge,
        _judgeSeq: g._judgeSeq, _cb: {}, _cbId: g._cbId, _stackSeq: g._stackSeq,
        _seenGameStart: g._seenGameStart, stats: g.stats, _prepKey: g._prepKey, _prepPaused: g._prepPaused
      }));
    }
    function restoreState(snap) {
      var keys = ['players', 'deck', 'discard', 'current', 'phase', 'round', 'pending',
                  'resp', 'dying', 'gameOver', 'winner', 'winnerFaction', 'winnerPid', 'mode',
                  'seatCount', 'duelBalance', 'firstPlayer', 'playerCount', 'duel', 'log', 'flags',
                  'judgeQueue', 'judgeModifiers', 'lastJudge', '_judgeSeq', '_cb',
                  '_cbId', '_stackSeq', '_seenGameStart', 'stats', '_prepKey', '_prepPaused'];
      keys.forEach(function (k) {
        if (snap[k] !== undefined) g[k] = JSON.parse(JSON.stringify(snap[k]));
      });
      g.distanceCache = Object.create(null);
      g.stack = [];
      // Rebuild stack from response frames so interrupted resolutions remain loadable.
      (g.resp || []).forEach(function (f) { g.stack.push(f); });
      listeners = Object.create(null);
      syncPending();
    }

    // -----------------------------------------------------------------------
    // Bootstrap
    // -----------------------------------------------------------------------
    if (opts.disableSkills) g.flags.disableSkills = true;
    warnMissingSkillConfig();
    if (!opts.disableSkills && Skills && Skills.init) Skills.init(g, api);
    for (var pi = 0; pi < seatCount; pi++) {
      draw(pi, (mode !== 'duel' && pi === 0) ? 5 : 4, true); // duel has no lord HP/draw bonus
    }
    if (!g._seenGameStart) {
      g._seenGameStart = true;
      var startPids = [];
      for (var sp = 0; sp < seatCount; sp++) startPids.push(sp);
      trigger(TIMING.GAME_START, { pids: startPids });
    }
    advance();

    var game = {
      id: 'game-' + g.seed,
      raw: g,
      api: api,
      step: step,
      legalActions: legalActions,
      getLegalSkills: getLegalSkills,
      getState: getState,
      on: on,
      emit: emit,
      serialize: serialize,
      restoreState: restoreState,
      heroOf: function (pid) { return Data.heroById[g.players[pid].heroId] || null; },
      roleName: function (role) { return (Data.lang.identities && Data.lang.identities[role]) || role; }
    };
    Core.current = game;
    return game;
  }

  Core.newGame = createGame;
  Core.deserialize = function (snapshot) {
    var game = createGame({ seed: snapshot.seed || 1 });
    game.restoreState(snapshot);
    return game;
  };
  Core.step = function (action) { return Core.current ? Core.current.step(action) : null; };
  Core.legalActions = function (pid) { return Core.current ? Core.current.legalActions(pid) : []; };
  Core.getLegalSkills = function (pid) { return Core.current ? Core.current.getLegalSkills(pid) : []; };
  Core.getState = function (pid) { return Core.current ? Core.current.getState(pid) : null; };
  Core.on = function (e, cb) { return Core.current ? Core.current.on(e, cb) : function () {}; };
  Core.version = '2.0.0';
  return Core;
});
