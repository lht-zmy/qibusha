/*
 * 七步杀 · 对局引擎 core.js
 * ---------------------------------------------------------------------------
 * 依赖加载约定（重要）：
 *   浏览器 / Capacitor 的 <script> 顺序为：
 *     data/heroes.js → data/weapons.js → data/cards.js
 *     → engine/cards.js → engine/skills.js → engine/core.js
 *     → ai/ai.js → ui/render.js → ui/input.js → main.js
 *   data 文件由 design-strategist 产出，采用 module.exports 或 window.QBS 聚合均可；
 *   index.html 内的轻量适配脚本会把 module.exports 转存到 QBS，因此 core 只从
 *   QBS / require 读取，绝不直接写 data 文件。
 *   engine 层不引用 DOM、不引用 audio，只通过 on(event, cb) 广播事件。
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

  function dep(key, rel) {
    if (QBS[key]) return QBS[key];
    if (typeof require === 'function') {
      try { return require(rel); } catch (e) { /* 数据尚未产出时按契约字段降级 */ }
    }
    return null;
  }
  var Cards = dep('Cards', './cards.js') || {};
  var Skills = dep('Skills', './skills.js') || {};

  // -------------------------------------------------------------------------
  // 基础工具
  // -------------------------------------------------------------------------
  function asArray(v) {
    if (!v) return [];
    if (Array.isArray(v)) return v;
    if (v.cards) return asArray(v.cards);
    if (typeof v === 'object') return Object.keys(v).map(function (k) { return v[k]; });
    return [];
  }
  function getData(key, rel) {
    if (QBS[key]) return QBS[key];
    if (typeof require === 'function') {
      try {
        var m = require(rel);
        if (key === 'CARD_DATA') return m; // 一份 module 导出多张表
        if (m && typeof m === 'object' && m[key] !== undefined) return m[key];
        return m;
      } catch (e) { /* 数据文件尚未到位 */ }
    }
    return null;
  }
  var HEROES = asArray(getData('HEROES', '../data/heroes.js'));
  var WEAPONS = asArray(getData('WEAPONS', '../data/weapons.js'));
  var CARD_DATA = getData('CARD_DATA', '../data/cards.js') || {};
  var BASIC_DATA = asArray(QBS.BASIC_CARDS || CARD_DATA.BASIC_CARDS);
  var TRICK_DATA = asArray(QBS.TRICK_CARDS || CARD_DATA.TRICK_CARDS);
  var DECK_RECIPE = QBS.DECK_RECIPE || CARD_DATA.DECK_RECIPE || null;
  var IDENTITY_DATA = asArray(QBS.IDENTITY_CARDS || CARD_DATA.IDENTITY_CARDS);

  function normalizeName(s) {
    return String(s == null ? '' : s).replace(/[\s「」【】《》：:·]/g, '').trim();
  }
  function aliasName(n) {
    var map = {
      '顺手牵羊': '顺手牵羊', '顺手': '顺手牵羊',
      '过河拆桥': '过河拆桥', '过拆': '过河拆桥',
      '无中生有': '无中生有', '无中': '无中生有',
      '南蛮入侵': '南蛮入侵', '南蛮': '南蛮入侵',
      '万箭齐发': '万箭齐发', '万箭': '万箭齐发',
      '桃园结义': '桃园结义', '桃园': '桃园结义',
      '五谷丰登': '五谷丰登', '五谷': '五谷丰登',
      '借刀杀人': '借刀杀人', '借刀': '借刀杀人',
      '无懈可击': '无懈可击', '无懈': '无懈可击',
      '乐不思蜀': '乐不思蜀', '兵粮寸断': '兵粮寸断', '兵粮': '兵粮寸断'
    };
    var k = normalizeName(n);
    return map[k] || k;
  }
  function findMeta(list, name) {
    var key = normalizeName(name);
    for (var i = 0; i < list.length; i++) {
      var it = list[i];
      if (typeof it === 'string') {
        if (normalizeName(it) === key) return { name: aliasName(it) };
      } else if (it && typeof it === 'object') {
        if (normalizeName(it.name) === key || normalizeName(it.id) === key || normalizeName(it.key) === key) return it;
      }
    }
    return null;
  }
  function inferEquipSlot(name) {
    var n = aliasName(name);
    if (/马|的卢|赤兔|绝影|爪黄飞电/.test(n)) return /-1|-马| minus /.test(n) ? 'horseMinus' : 'horsePlus';
    if (/甲|盾|仁王|八卦/.test(n)) return 'armor';
    return 'weapon';
  }
  function inferType(name) {
    var n = aliasName(name);
    if (['杀', '闪', '桃', '酒', '杀', 'dodge', 'peach', 'slash'].indexOf(n) >= 0) return 'basic';
    if (['顺手牵羊', '过河拆桥', '无中生有', '决斗', '南蛮入侵', '万箭齐发', '桃园结义', '五谷丰登', '借刀杀人', '无懈可击', '乐不思蜀', '兵粮寸断'].indexOf(n) >= 0) return 'trick';
    return 'equip';
  }
  function cardMeta(nameOrCard) {
    var src = nameOrCard && typeof nameOrCard === 'object' && !Array.isArray(nameOrCard) ? nameOrCard : null;
    var name = typeof nameOrCard === 'string' ? nameOrCard : (src && (src.name || src.id));
    var basic = findMeta(BASIC_DATA, name) || findMeta(BASIC_DATA, src && src.id);
    var trick = findMeta(TRICK_DATA, name) || findMeta(TRICK_DATA, src && src.id);
    var weapon = findMeta(WEAPONS, name) || findMeta(WEAPONS, src && src.id);
    var meta = basic || trick || weapon || src || { name: name };
    var type = inferType(name);
    if (src && src.type) type = src.type;
    if (basic) type = 'basic';
    if (trick) type = 'trick';
    if (weapon) type = 'equip';
    return {
      id: meta.id,
      name: aliasName(meta.name || name),
      displayName: meta.name || name,
      type: type,
      range: meta.range || (src && src.range) || 1,
      effect: meta.effect || meta.text || '',
      desc: meta.desc || '',
      art: meta.art || '',
      suit: src && src.suit,
      rank: src && src.rank,
      raw: meta
    };
  }
  function makeRng(seed) {
    var s = (typeof seed === 'number' && isFinite(seed)) ? (seed >>> 0) : (Date.now() >>> 0);
    return function () {
      s |= 0; s = (s + 0x6D2B79F5) | 0;
      var t = Math.imul(s ^ (s >>> 15), 1 | s);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }
  function shuffle(arr, rng) {
    for (var i = arr.length - 1; i > 0; i--) {
      var j = Math.floor(rng() * (i + 1));
      var t = arr[i]; arr[i] = arr[j]; arr[j] = t;
    }
    return arr;
  }

  // -------------------------------------------------------------------------
  // 牌堆
  // -------------------------------------------------------------------------
  var DEFAULT_RECIPE = [
    ['杀', 30], ['闪', 15], ['桃', 8], ['酒', 5],
    ['顺手牵羊', 3], ['过河拆桥', 3], ['无中生有', 3], ['决斗', 3],
    ['南蛮入侵', 3], ['万箭齐发', 2], ['桃园结义', 1], ['五谷丰登', 2],
    ['借刀杀人', 2], ['无懈可击', 7], ['乐不思蜀', 3], ['兵粮寸断', 3]
  ];
  var SUITS = ['spade', 'heart', 'club', 'diamond'];
  function metaByKey(key) {
    var groups = [BASIC_DATA, TRICK_DATA, WEAPONS];
    for (var i = 0; i < groups.length; i++) {
      for (var j = 0; j < groups[i].length; j++) {
        var it = groups[i][j];
        if (it && typeof it === 'object' && (it.id === key || normalizeName(it.name) === normalizeName(key))) return it;
      }
    }
    return null;
  }
  function recipeEntries(recipe) {
    var out = [];
    if (!recipe) return DEFAULT_RECIPE.map(function (e) { return [cardMeta(e[0]), e[1]]; });
    if (Array.isArray(recipe)) {
      recipe.forEach(function (e) {
        if (typeof e === 'string') out.push([cardMeta(e), 1]);
        else if (Array.isArray(e)) out.push([cardMeta(e[0]), Number(e[1]) || 1]);
        else if (e && e.name) out.push([cardMeta(e), Number(e.count || 1) || 1]);
      });
    } else if (typeof recipe === 'object') {
      var skip = { total: 1, note: 1, suitCycle: 1, rankCycle: 1, identity: 1 };
      Object.keys(recipe).forEach(function (group) {
        if (skip[group]) return;
        var v = recipe[group];
        if (group === 'weapons') {
          WEAPONS.forEach(function (w) { out.push([cardMeta(w), 1]); });
          return;
        }
        if (typeof v === 'number') {
          var m0 = cardMeta(metaByKey(group) || group);
          out.push([m0, v]);
        } else if (v && typeof v === 'object') {
          Object.keys(v).forEach(function (k) {
            // B07: metaByKey 返回的是原始数据对象，缺 displayName/effect/desc/art/range，
            // 必须经 cardMeta 补全后再入牌堆，否则大量牌字段为 undefined。
            var meta = cardMeta(metaByKey(k) || k);
            out.push([meta, Number(v[k]) || 0]);
          });
        }
      });
    }
    return out.length ? out : DEFAULT_RECIPE.map(function (e) { return [cardMeta(e[0]), e[1]]; });
  }
  Core.buildDeck = function (opts) {
    opts = opts || {};
    var rng = opts.rng || makeRng(opts.seed);
    var recipe = opts.recipe || DECK_RECIPE;
    var suits = (recipe && recipe.suitCycle) || SUITS;
    var ranks = (recipe && recipe.rankCycle) || ['A', '2', '3', '4', '5', '6', '7', '8', '9', '10', 'J', 'Q', 'K'];
    var cards = [];
    var entries = recipeEntries(recipe);
    var ci = 0;
    entries.forEach(function (entry) {
      var meta = entry[0];
      var count = Math.max(0, Math.min(60, Number(entry[1]) || 0));
      for (var i = 0; i < count; i++) {
        ci++;
        cards.push({
          uid: 'c' + ci,
          id: meta.id,
          name: meta.name,
          displayName: meta.displayName,
          type: meta.type,
          suit: suits[ci % suits.length],
          rank: ranks[ci % ranks.length],
          range: meta.range,
          effect: meta.effect,
          desc: meta.desc,
          art: meta.art
        });
      }
    });
    if (!cards.length) {
      DEFAULT_RECIPE.forEach(function (e) {
        ci++;
        var meta = cardMeta(e[0]);
        cards.push({ uid: 'c' + ci, name: meta.name, displayName: meta.displayName, type: meta.type, suit: SUITS[ci % 4], rank: (ci % 13) + 1, range: meta.range });
      });
    }
    return shuffle(cards, rng);
  };

  // -------------------------------------------------------------------------
  // 游戏实例
  // -------------------------------------------------------------------------
  var ROLES = ['lord', 'loyalist', 'rebel', 'rebel', 'traitor'];
  function heroById(id) {
    for (var i = 0; i < HEROES.length; i++) if (HEROES[i] && HEROES[i].id === id) return HEROES[i];
    return null;
  }
  function pickHero(rng, used) {
    if (!HEROES.length) return null;
    var pool = HEROES.filter(function (h) { return h && used.indexOf(h.id) < 0; });
    if (!pool.length) pool = HEROES;
    return pool[Math.floor(rng() * pool.length)];
  }
  function nextAlive(g, from) {
    for (var i = 1; i <= g.players.length; i++) {
      var p = g.players[(from + i) % g.players.length];
      if (!p.dead) return p.id;
    }
    return from;
  }
  function alivePlayers(g) { return g.players.filter(function (p) { return !p.dead; }); }
  function seatDistance(g, a, b) {
    var n = g.players.length;
    var d = Math.abs(a - b) % n;
    return Math.min(d, n - d);
  }
  function cardInHand(p, uid) {
    for (var i = 0; i < p.hand.length; i++) if (p.hand[i].uid === uid) return p.hand[i];
    return null;
  }
  function removeCardFromHand(p, uid) {
    for (var i = 0; i < p.hand.length; i++) {
      if (p.hand[i].uid === uid) return p.hand.splice(i, 1)[0];
    }
    return null;
  }
  function cardView(c) {
    if (!c) return null;
    return { uid: c.uid, name: c.name, displayName: c.displayName || c.name, type: c.type, suit: c.suit, rank: c.rank, range: c.range, effect: c.effect || c.desc || '' };
  }

  var MAX_ROUNDS = 30; // 规则文档第9节：30 轮硬上限，保证 AI 对局必然终止

  function createGame(opts) {
    opts = opts || {};
    var rngSeed = opts.seed == null ? (Date.now() % 2147483647) : (Number(opts.seed) || 1);
    var s = rngSeed >>> 0;
    function rng() {
      s = (s + 0x6D2B79F5) >>> 0;
      var t = s;
      t = Math.imul(t ^ (t >>> 15), t | 1);
      t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    }

    var g = {
      seed: rngSeed,
      players: [],
      deck: Core.buildDeck({ seed: rngSeed }),
      discard: [],
      current: 0,
      phase: 'prepare',
      round: 1,
      pending: null,
      resp: [],
      dying: null,
      gameOver: false,
      winner: null,
      duel: false,
      log: [],
      flags: {
        slashUsed: {}, slashLimit: {}, wine: {}, damageBonus: {}, extraTargets: {},
        noDodge: {}, immuneDamage: {}, immuneChain: {}, immuneFlip: {}, immuneDiscardEquip: {},
        damageAsHeal: {}, preventDamage: {},
        rangeMod: {}, rangeOverride: {}, distMod: {},
        canUseKill: {}, canUseTrick: {}, skippedDraw: {}, skippedPlay: {}, usedSkills: {},
        revealedHands: {}
      },
      judgeQueue: [],
      _cb: {},
      _cbId: 0,
      _seenGameStart: false
    };

    var usedHero = [];
    var given = opts.heroIds || [];
    for (var i = 0; i < 5; i++) {
      var humanSlot = opts.selfSlot == null ? 0 : Number(opts.selfSlot);
      var h = (i === humanSlot && opts.humanHeroId) ? heroById(opts.humanHeroId) : null;
      if (!h && given[i]) h = heroById(given[i]);
      if (!h) h = pickHero(rng, usedHero);
      if (h) usedHero.push(h.id);
      var baseHp = (h && Number(h.hp)) || 3;
      var role = ROLES[i];
      var maxHp = baseHp + (role === 'lord' ? 1 : 0);
      g.players.push({
        id: i,
        name: (opts.names && opts.names[i]) || (h && h.name) || ('玩家' + (i + 1)),
        heroId: h ? h.id : ('fallback_' + i),
        heroName: h ? (h.name || h.title) : ('武将' + (i + 1)),
        heroData: h || { id: 'fallback_' + i, name: '武将' + (i + 1), hp: 3, skills: [] },
        role: role,
        hp: maxHp,
        maxHp: maxHp,
        hand: [],
        equip: { weapon: null, armor: null, horsePlus: null, horseMinus: null },
        judge: [],
        chained: false,
        flipped: false,
        dead: false,
        revealed: role === 'lord'
      });
    }

    var listeners = {};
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
        try { arr[i](payload, g); } catch (e) { /* UI 异常不打断引擎 */ }
      }
    }
    function log(text) {
      g.log.push({ t: g.round, text: String(text) });
      if (g.log.length > 120) g.log.splice(0, g.log.length - 120);
    }

    var virtualSeq = 0;
    var VIRTUAL_TEMPLATES = (BASIC_DATA.concat(TRICK_DATA, WEAPONS).map(function (it) {
      return it && typeof it === 'object' ? (it.name || it.id) : it;
    }).filter(Boolean));
    if (!VIRTUAL_TEMPLATES.length) VIRTUAL_TEMPLATES = ['杀', '闪', '桃', '酒', '无中生有'];
    function virtualCard() {
      var tpl = VIRTUAL_TEMPLATES[virtualSeq % VIRTUAL_TEMPLATES.length];
      var meta = cardMeta(tpl);
      var c = {
        uid: 'v' + (++virtualSeq), id: meta.id, name: meta.name, displayName: meta.displayName,
        type: meta.type, suit: SUITS[virtualSeq % SUITS.length], rank: String((virtualSeq % 13) + 1),
        range: meta.range, effect: meta.effect, desc: meta.desc, art: meta.art, virtual: true
      };
      return c;
    }
    function drawOne(pid, silent) {
      if (!g.deck.length && g.discard.length) {
        g.deck = g.discard.slice();
        g.discard = [];
        shuffleInPlace(g.deck, rng);
        log('弃牌堆洗回牌堆');
      }
      // 规则文档第9节：两堆皆空时启用虚拟循环牌堆，保证摸牌阶段永不空转
      var c = g.deck.length ? g.deck.pop() : virtualCard();
      if (pid != null && g.players[pid]) {
        g.players[pid].hand.push(c);
        if (!silent) emit('draw', { pid: pid, card: cardView(c) });
      }
      return c;
    }
    function shuffleInPlace(arr, r) {
      for (var i = arr.length - 1; i > 0; i--) {
        var j = Math.floor(r() * (i + 1));
        var tmp = arr[i]; arr[i] = arr[j]; arr[j] = tmp;
      }
    }
    function judge(pid, reason, cb) {
      // 判定牌只进弃牌堆，不进手牌；pid 仅用于归属事件
      var c = drawOne(null, true);
      if (!c) { cb && cb(null); return null; }
      g.discard.push(c);
      emit('judge', { pid: pid, card: cardView(c), reason: reason });
      log(g.players[pid].name + ' 判定「' + (reason || '') + '」：' + c.name);
      if (cb) cb(c);
      return c;
    }

    // B03：进入主公 vs 内奸单挑（规则 §7.3）——身份明置、体力上限恢复基础值、
    // 超出血量弃掉。g.duel 供 getState 暴露给 UI。
    function enterDuel() {
      if (g.duel) return;
      g.duel = true;
      var survivors = alivePlayers(g).filter(function (p) {
        return p.role === 'lord' || p.role === 'traitor';
      });
      survivors.forEach(function (p) {
        p.revealed = true;
        var base = (p.heroData && Number(p.heroData.hp)) || 3;
        p.maxHp = base;
        if (p.hp > p.maxHp) p.hp = p.maxHp;
      });
      log('进入单挑：主公与内奸身份明置，体力上限恢复基础值，超出血量已弃置');
      emit('duel', { pids: survivors.map(function (p) { return p.id; }) });
    }
    function checkWin() {
      if (g.gameOver) return true;
      var alive = alivePlayers(g);
      var lord = alive.filter(function (p) { return p.role === 'lord'; })[0];
      var rebels = alive.filter(function (p) { return p.role === 'rebel'; });
      var loyalists = alive.filter(function (p) { return p.role === 'loyalist'; });
      var traitor = alive.filter(function (p) { return p.role === 'traitor'; })[0];
      var winner = null;
      if (!lord) {
        // 主公死亡：仅内奸独活 → 内奸胜，否则反贼方胜
        winner = (alive.length === 1 && traitor) ? 'traitor' : 'rebel';
      } else if (!rebels.length) {
        // 反贼全灭且主公存活（主理人裁定权威口径）
        // 仅剩主公 + 内奸（忠臣已死、内奸存活）→ 进入单挑，不判胜
        if (!loyalists.length && traitor) {
          enterDuel();
          return false;
        }
        // 其余情况（还有忠臣存活，或内奸已死）→ 主忠方胜
        winner = 'lord';
      }
      if (!winner) return false;
      g.gameOver = true;
      g.winner = winner;
      g.pending = null;
      g.resp = [];
      for (var i = 0; i < g.players.length; i++) {
        emit(winner === g.players[i].role ? 'win' : 'lose', { pid: i, winner: winner });
      }
      log('游戏结束：' + roleName(winner) + '获胜');
      return true;
    }
    function roleName(role) {
      return ({ lord: '主公', loyalist: '忠臣', rebel: '反贼', traitor: '内奸' })[role] || role;
    }
    function kill(pid, source) {
      var p = g.players[pid];
      if (p.dead) return;
      p.dead = true;
      p.hp = 0;
      p.revealed = true;
      var all = p.hand.slice();
      p.hand = [];
      for (var k in p.equip) if (p.equip[k]) { all.push(p.equip[k]); p.equip[k] = null; }
      for (var j = 0; j < p.judge.length; j++) all.push(p.judge[j]);
      p.judge = [];
      g.discard = g.discard.concat(all);
      emit('kill', { pid: pid, source: source });
      log(p.name + ' 死亡，身份是「' + roleName(p.role) + '」');
      checkWin();
    }

    function askNextPeach() {
      if (!g.dying || g.gameOver) return;
      var d = g.dying;
      if (d.need <= 0) { g.dying = null; advance(); return; }
      var order = [];
      for (var i = 0; i < 5; i++) order.push((d.pid + i) % 5);
      for (var k = 0; k < order.length; k++) {
        var id = order[k];
        if (d.asked[id] || g.players[id].dead) continue;
        d.asked[id] = true;
        // 无桃者自动跳过，减少无意义交互
        if (!g.players[id].hand.some(function (c) { return aliasName(c.name) === '桃'; })) continue;
        pushResp({
          pid: id,
          allow: 'peach',
          prompt: '濒死求桃：' + g.players[d.pid].name + ' 还需要 ' + d.need + ' 张桃',
          onDone: function (card) {
            if (card) {
              d.roundPeach = true; // 本圈已有人成功打出桃（§5.2-3）
              api.heal(d.pid, 1);
              d.need--;
              if (d.need <= 0) { g.dying = null; advance(); }
              else askNextPeach();
            } else {
              askNextPeach();
            }
          }
        });
        return;
      }
      // B06：一整圈问完。若本圈有人成功出桃但 need 仍未满足 → 重置 asked 再问一圈
      // （每人每圈仍限 1 张，§5.2-3）；若整圈无人出桃 → 判死。
      if (d.roundPeach && d.need > 0) {
        d.asked = {};
        d.roundPeach = false;
        log(g.players[d.pid].name + ' 未被救起，求桃再轮一圈');
        askNextPeach();
        return;
      }
      var victim = d.pid;
      g.dying = null;
      kill(victim, d.source);
      advance();
    }
    function beginDying(pid, source) {
      if (g.dying || g.gameOver) return;
      g.dying = { pid: pid, source: source, need: 1 - g.players[pid].hp, asked: {}, roundPeach: false };
      log(g.players[pid].name + ' 进入濒死');
      trigger('dying', { pid: pid, source: source });
      askNextPeach();
    }

    var api = {
      g: g,
      rng: rng,
      log: log,
      emit: emit,
      on: on,
      aliasName: aliasName,
      normalizeName: normalizeName,
      roles: ROLES,
      roleName: roleName,
      alivePlayers: function () { return alivePlayers(g); },
      nextAlive: function (id) { return nextAlive(g, id); },
      distance: function (a, b) {
        var d = seatDistance(g, a, b);
        if (g.players[a] && g.players[a].equip.horsePlus) d += 1;
        if (g.players[a] && g.players[a].equip.horseMinus) d -= 1;
        d += (g.flags.distMod[a] || 0);
        return Math.max(1, d);
      },
      attackRange: function (pid) {
        // B01：规则 §0 基础攻击范围为 1。5 人环座相邻恒为目标（座距 1），不会僵局；
        // 武器按自身 range 生效，技能修正继续叠加。
        var w = g.players[pid].equip.weapon;
        var r = (w && Number(w.range)) ? Number(w.range) : 1;
        if (g.flags.rangeOverride[pid] != null) r = Number(g.flags.rangeOverride[pid]);
        return Math.max(0, r + (g.flags.rangeMod[pid] || 0));
      },
      draw: function (pid, n) {
        var got = [];
        for (var i = 0; i < (n || 1); i++) {
          var c = drawOne(pid);
          if (c) got.push(c);
        }
        return got;
      },
      drawOne: drawOne,
      discard: function (pid, uid) {
        var c = removeCardFromHand(g.players[pid], uid);
        if (c) { g.discard.push(c); return c; }
        for (var k in g.players[pid].equip) {
          if (g.players[pid].equip[k] && g.players[pid].equip[k].uid === uid) {
            if (g.flags.immuneDiscardEquip[pid]) { api.log(g.players[pid].name + ' 免疫弃置装备'); return null; }
            c = g.players[pid].equip[k]; g.players[pid].equip[k] = null; g.discard.push(c); return c;
          }
        }
        return null;
      },
      damage: function (target, amount, source, card, opts) {
        if (g.gameOver || g.players[target].dead) return;
        if (g.flags.immuneDamage[target] || g.flags.preventDamage[target]) {
          g.flags.preventDamage[target] = false;
          api.log(g.players[target].name + ' 防止了本次伤害');
          return;
        }
        if (g.flags.damageAsHeal[target]) {
          g.flags.damageAsHeal[target] = false;
          api.heal(target, amount);
          return;
        }
        var ctx = { pid: source, source: source, target: target, amount: amount, card: card };
        var targetCtx = { pid: target, source: source, target: target, amount: amount, card: card };
        try { Skills.onTrigger && Skills.onTrigger(g, api, 'dealingDamage', ctx); } catch (e) { api.log('[skill] dealingDamage 异常：' + e.message); }
        try { Skills.onTrigger && Skills.onTrigger(g, api, 'damaged', targetCtx); } catch (e) { api.log('[skill] damaged 异常：' + e.message); }
        var dmg = Math.max(0, Number(ctx.amount || 0) + ((opts && opts.bonus) || 0));
        if (!dmg) return;
        g.players[target].hp -= dmg;
        emit('damage', { pid: target, source: source, amount: dmg, card: cardView(card) });
        log(g.players[target].name + ' 受到 ' + dmg + ' 点伤害');
        if (g.players[target].hp <= 0) beginDying(target, source);
      },
      heal: function (pid, n) {
        var p = g.players[pid];
        if (!p || p.dead) return;
        var before = p.hp;
        p.hp = Math.min(p.maxHp, p.hp + (n || 1));
        if (p.hp > before) {
          emit('peach', { pid: pid, amount: p.hp - before });
          log(p.name + ' 回复 ' + (p.hp - before) + ' 点体力');
        }
      },
      equip: function (pid, card) {
        var p = g.players[pid];
        var slot = card && card.type === 'equip' ? (card.slot || inferEquipSlot(card.name)) : null;
        if (!slot) return;
        if (p.equip[slot]) g.discard.push(p.equip[slot]);
        p.equip[slot] = card;
        emit('equip', { pid: pid, card: cardView(card) });
        log(p.name + ' 装备「' + card.name + '」');
      },
      mountDelayed: function (pid, card) {
        g.players[pid].judge.push(card);
        log(g.players[pid].name + ' 被横置判定牌「' + card.name + '」');
      },
      judge: judge,
      setChained: function (pid, v) {
        if (g.flags.immuneChain[pid]) { api.log(g.players[pid].name + ' 免疫横置'); return; }
        g.players[pid].chained = v === undefined ? !g.players[pid].chained : !!v;
      },
      flip: function (pid) {
        if (g.flags.immuneFlip[pid]) { api.log(g.players[pid].name + ' 免疫翻面'); return; }
        g.players[pid].flipped = !g.players[pid].flipped;
      },
      addRange: function (pid, n) { g.flags.rangeMod[pid] = (g.flags.rangeMod[pid] || 0) + (n || 0); },
      setRangeOverride: function (pid, n) { g.flags.rangeOverride[pid] = Number(n); },
      addDistance: function (pid, n) { g.flags.distMod[pid] = (g.flags.distMod[pid] || 0) + (n || 0); },
      setCanUse: function (pid, kind, allowed) {
        if (kind === 'kill') g.flags.canUseKill[pid] = !!allowed;
        else if (kind === 'trick') g.flags.canUseTrick[pid] = !!allowed;
      },
      addDamageBonus: function (pid, n) { g.flags.damageBonus[pid] = (g.flags.damageBonus[pid] || 0) + (n || 0); },
      takeDamageBonus: function (pid) { var v = g.flags.damageBonus[pid] || 0; g.flags.damageBonus[pid] = 0; return v; },
      addSlashLimit: function (pid, n) { g.flags.slashLimit[pid] = (g.flags.slashLimit[pid] || 1) + (n || 0); },
      addExtraTargets: function (pid, n) { g.flags.extraTargets[pid] = (g.flags.extraTargets[pid] || 0) + (n || 0); },
      setNoDodge: function (pid, v) { g.flags.noDodge[pid] = v === undefined ? true : !!v; },
      setImmune: function (pid, kind, v) {
        var key = { chain: 'immuneChain', flip: 'immuneFlip', equip: 'immuneDiscardEquip', damage: 'immuneDamage' }[kind];
        if (key) g.flags[key][pid] = v === undefined ? true : !!v;
      },
      setDamageAsHeal: function (pid, v) { g.flags.damageAsHeal[pid] = v === undefined ? true : !!v; },
      setPreventDamage: function (pid, v) { g.flags.preventDamage[pid] = v === undefined ? true : !!v; },
      showHand: function (observer, target) {
        // 技能原语：查看目标手牌。只向观察者公开，其余玩家仍只见数量。
        if (!g.players[observer] || !g.players[target]) return [];
        g.flags.revealedHands[observer] = g.flags.revealedHands[observer] || {};
        var cards = g.players[target].hand.map(cardView);
        g.flags.revealedHands[observer][target] = cards;
        emit('skill', { pid: observer, target: target, kind: 'showHand', cards: cards });
        log(g.players[observer].name + ' 查看了 ' + g.players[target].name + ' 的手牌');
        return cards;
      },
      promptChoice: function (pid, options, prompt, cb) {
        var id = ++g._cbId;
        g._cb[id] = cb;
        g.pending = { type: 'choose', pid: pid, options: options, prompt: prompt, cbId: id };
      },
      promptDiscard: function (pid, count, prompt, cb) {
        var id = ++g._cbId;
        g._cb[id] = cb;
        g.pending = { type: 'discard', pid: pid, need: count, prompt: prompt || '请弃牌', cbId: id };
      },
      pushResp: pushResp,
      askDodge: function (target, source, card, cb) {
        if (g.flags.noDodge[target]) {
          api.log(g.players[target].name + ' 本回合不能用闪响应');
          cb && cb(false);
          return;
        }
        pushResp({
          pid: target,
          allow: 'dodge',
          prompt: '是否使用「闪」躲避来自 ' + g.players[source].name + ' 的「' + card.name + '」？',
          onDone: function (c) {
            if (c) emit('dodge', { pid: target, card: cardView(card) });
            cb && cb(!!c);
          }
        });
      },
      askWuxie: function (card, actor, applyFn) {
        var chain = { card: card, actor: actor, nullified: false, asked: {} };
        function next() {
          if (g.gameOver) return;
          var seq = [];
          for (var i = 1; i < 5; i++) seq.push((actor + i) % 5);
          for (var j = 0; j < seq.length; j++) {
            var id = seq[j];
            if (chain.asked[id] || g.players[id].dead) continue;
            chain.asked[id] = true;
            if (!g.players[id].hand.some(function (c) { return aliasName(c.name) === '无懈可击'; })) continue;
            pushResp({
              pid: id,
              allow: 'wuxie',
              prompt: '是否使用「无懈可击」抵消 ' + g.players[actor].name + ' 的「' + card.name + '」？',
              onDone: function (c) {
                if (c) {
                  // B05：chain.asked 不在结算期间清空——每人在此锦囊结算中最多打出 1 张无懈（§4.4-2）。
                  // 奇偶链统计由 nullified 逐张翻转维持：打出的无懈张数为奇数则抵消锦囊。
                  chain.nullified = !chain.nullified;
                  log(g.players[id].name + ' 使用无懈可击');
                }
                next();
              }
            });
            return;
          }
          if (chain.nullified) {
            log('「' + card.name + '」被无懈可击抵消');
            advance();
          } else {
            try { applyFn(); } catch (e) { log('[card] 结算异常：' + e.message); }
            advance();
          }
        }
        next();
      },
      checkWin: checkWin,
      emit: emit,
      skills: function () { return Skills; },
      cards: function () { return Cards; }
    };

    function pushResp(frame) {
      g.resp.push(frame);
      syncPending();
    }
    function syncPending() {
      if (g.gameOver) { g.pending = null; return; }
      if (g.players[g.current] && g.players[g.current].dead) { g.pending = null; return; }
      if (g.resp.length) {
        var f = g.resp[g.resp.length - 1];
        g.pending = { type: 'respond', pid: f.pid, allow: f.allow, prompt: f.prompt };
        return;
      }
      if (g.pending && (g.pending.type === 'choose' || g.pending.type === 'discard')) return;
      if (g.phase === 'play') {
        g.pending = { type: 'play', pid: g.current };
      } else if (g.phase === 'discard') {
        var need = discardNeed();
        g.pending = need > 0 ? { type: 'discard', pid: g.current, need: need, prompt: '请弃掉 ' + need + ' 张牌' } : null;
      } else {
        g.pending = null;
      }
    }
    function discardNeed() {
      var p = g.players[g.current];
      return p.dead ? 0 : Math.max(0, p.hand.length - Math.max(0, p.hp));
    }

    function trigger(triggerName, ctx) {
      try { Skills.onTrigger && Skills.onTrigger(g, api, triggerName, ctx || {}); }
      catch (e) { log('[skill] ' + triggerName + ' 异常：' + e.message); }
    }
    function prepareTurn() {
      var p = g.players[g.current];
      g.flags.slashUsed[g.current] = 0;
      g.flags.slashLimit[g.current] = 1;
      g.flags.damageBonus[g.current] = 0;
      g.flags.extraTargets[g.current] = 0;
      g.flags.noDodge[g.current] = false;
      g.flags.damageAsHeal[g.current] = false;
      g.flags.preventDamage[g.current] = false;
      g.flags.wine[g.current] = false;
      g.flags.rangeMod[g.current] = 0;
      g.flags.rangeOverride[g.current] = null;
      g.flags.distMod[g.current] = 0;
      g.flags.canUseKill[g.current] = true;
      g.flags.canUseTrick[g.current] = true;
      g.flags.skippedDraw[g.current] = false;
      g.flags.skippedPlay[g.current] = false;
      g.flags.usedSkills[g.current] = {};
      emit('turnStart', { pid: g.current, round: g.round });
      log('--- 第 ' + g.round + ' 回合 · ' + p.name + ' ---');
      trigger('turnStart', { pid: g.current });
      g.phase = 'judge';
    }
    function judgePhase() {
      if (!g.judgeQueue.length) {
        for (var i = g.players[g.current].judge.length - 1; i >= 0; i--) g.judgeQueue.push(g.players[g.current].judge[i]);
        g.players[g.current].judge = [];
      }
      if (!g.judgeQueue.length) { g.phase = 'draw'; return; }
      var card = g.judgeQueue.shift();
      g.discard.push(card);
      judge(g.current, card.name, function (j) {
        // B02：乐不思蜀仅红桃(♥)跳过出牌阶段，方块不跳过；兵粮寸断仅梅花(♣)跳过摸牌阶段。
        var isHeart = j && j.suit === 'heart';
        var isClub = j && j.suit === 'club';
        if (aliasName(card.name) === '乐不思蜀' && isHeart) {
          g.flags.skippedPlay[g.current] = true;
          log(g.players[g.current].name + ' 被乐不思蜀跳过出牌阶段');
        }
        if (aliasName(card.name) === '兵粮寸断' && isClub) {
          g.flags.skippedDraw[g.current] = true;
          log(g.players[g.current].name + ' 被兵粮寸断跳过摸牌阶段');
        }
      });
    }
    function drawPhase() {
      if (!g.flags.skippedDraw[g.current] && !g.players[g.current].flipped) {
        api.draw(g.current, 2);
      } else {
        log(g.players[g.current].name + ' 跳过摸牌');
        if (g.players[g.current].flipped) g.players[g.current].flipped = false;
      }
      trigger('drawPhase', { pid: g.current });
      g.phase = 'play';
      trigger('playPhase', { pid: g.current });
    }
    function endPhase() {
      trigger('endOfTurn', { pid: g.current });
      // 所有“本回合”修正与禁用在回合末统一清除
      for (var i = 0; i < g.players.length; i++) {
        g.flags.canUseKill[i] = true;
        g.flags.canUseTrick[i] = true;
        g.flags.rangeOverride[i] = null;
        g.flags.distMod[i] = 0;
        g.flags.damageBonus[i] = 0;
        g.flags.extraTargets[i] = 0;
        g.flags.noDodge[i] = false;
        g.flags.damageAsHeal[i] = false;
        g.flags.preventDamage[i] = false;
      }
      var next = nextAlive(g, g.current);
      if (next <= g.current) g.round++;
      g.current = next;
      g.phase = 'prepare';
    }
    function forcedEndByRoundLimit() {
      if (g.gameOver) return;
      var alive = alivePlayers(g);
      // B04：按主忠方(主+忠) / 反贼方 / 内奸三方存活体力总和取最高；
      // 并列优先级 反贼 > 主忠 > 内奸，保证必然有结果（规则 §9）。
      var sums = { lord: 0, rebel: 0, traitor: 0 };
      alive.forEach(function (p) {
        var hp = Math.max(0, Number(p.hp) || 0);
        if (p.role === 'lord' || p.role === 'loyalist') sums.lord += hp;
        else if (p.role === 'rebel') sums.rebel += hp;
        else if (p.role === 'traitor') sums.traitor += hp;
      });
      var best = sums.lord;
      var winner = 'lord';
      if (sums.rebel >= best) { winner = 'rebel'; best = sums.rebel; }
      if (sums.traitor > best) { winner = 'traitor'; best = sums.traitor; }
      g.winner = winner;
      g.gameOver = true;
      g.pending = null;
      g.resp = [];
      log('达到 ' + MAX_ROUNDS + ' 轮硬上限，按存活体力总和判定（主忠 ' + sums.lord +
          ' / 反贼 ' + sums.rebel + ' / 内奸 ' + sums.traitor + '）：' + roleName(g.winner) + '获胜');
      for (var i = 0; i < g.players.length; i++) {
        emit(g.winner === g.players[i].role ? 'win' : 'lose', { pid: i, winner: g.winner, byRoundLimit: true });
      }
    }
    function advance() {
      if (!g.gameOver && g.round > MAX_ROUNDS) { forcedEndByRoundLimit(); return; }
      // 当前回合角色可能在自己的出牌阶段阵亡（决斗、南蛮等），先交给下家
      if (!g.gameOver && g.players[g.current] && g.players[g.current].dead && !g.resp.length && !g.dying) {
        g.pending = null;
        g.current = nextAlive(g, g.current);
        g.phase = 'prepare';
      }
      for (var guard = 0; guard < 240; guard++) {
        if (g.gameOver) { g.pending = null; return; }
        if (g.round > MAX_ROUNDS) { forcedEndByRoundLimit(); return; }
        if (g.players[g.current] && g.players[g.current].dead && !g.resp.length && !g.dying) {
          g.pending = null;
          g.current = nextAlive(g, g.current);
          g.phase = 'prepare';
        }
        if (g.resp.length) { syncPending(); return; }
        if (g.pending && (g.pending.type === 'choose' || g.pending.type === 'discard')) return;
        if (g.dying) { askNextPeach(); return; }
        switch (g.phase) {
          case 'prepare': prepareTurn(); break;
          case 'judge': judgePhase(); break;
          case 'draw': drawPhase(); break;
          case 'play':
            if (g.flags.skippedPlay[g.current]) { g.phase = 'discard'; break; }
            syncPending(); return;
          case 'discard':
            if (discardNeed() > 0) { syncPending(); return; }
            trigger('discardPhase', { pid: g.current });
            g.phase = 'end'; break;
          case 'end': endPhase(); break;
          default: g.phase = 'prepare'; break;
        }
      }
      // 兜底：任何异常循环都强制推进回合，杜绝卡死
      log('[engine] 阶段推进保护触发，强制进入弃牌阶段');
      g.phase = 'discard';
      syncPending();
    }

    function heroSkills(pid) {
      var h = g.players[pid].heroData;
      return (h && Array.isArray(h.skills)) ? h.skills : [];
    }
    function legalActions(pid) {
      if (g.gameOver || !g.players[pid] || g.players[pid].dead) return [];
      var out = [];
      if (!g.pending || g.pending.pid !== pid) return out;
      var p = g.players[pid];
      if (g.pending.type === 'play') {
        for (var i = 0; i < p.hand.length; i++) {
          var c = p.hand[i];
          if (Cards.canPlay && Cards.canPlay(g, api, pid, c)) {
            out.push({ type: 'play', pid: pid, cardUid: c.uid, cardName: c.name, targets: (Cards.targetsFor && Cards.targetsFor(g, api, pid, c)) || [pid] });
          }
        }
        heroSkills(pid).forEach(function (sk) {
          if (sk.trigger === 'playPhase' && !g.flags.usedSkills[pid][sk.id]) {
            out.push({ type: 'skill', pid: pid, skillId: sk.id, name: sk.name });
          }
        });
        out.push({ type: 'pass', pid: pid });
      } else if (g.pending.type === 'respond') {
        var allow = g.pending.allow;
        for (var j = 0; j < p.hand.length; j++) {
          var hc = p.hand[j];
          var n = aliasName(hc.name);
          if ((allow === 'dodge' && n === '闪') || (allow === 'peach' && n === '桃') ||
              (allow === 'wuxie' && n === '无懈可击') || (allow === 'slash' && n === '杀')) {
            out.push({ type: 'respond', pid: pid, cardUid: hc.uid, allow: allow });
          }
        }
        out.push({ type: 'respond', pid: pid, cardUid: null, allow: allow });
      } else if (g.pending.type === 'discard') {
        for (var k = 0; k < p.hand.length; k++) {
          out.push({ type: 'discard', pid: pid, cardUids: [p.hand[k].uid] });
        }
      } else if (g.pending.type === 'choose') {
        g.pending.options.forEach(function (opt) {
          out.push({ type: 'choose', pid: pid, option: opt });
        });
      }
      return out;
    }

    function getState(pid) {
      var self = (pid == null ? g.current : pid);
      var ps = g.players.map(function (p) {
        var visible = p.id === self || p.revealed || p.dead || p.role === 'lord';
        return {
          id: p.id,
          name: p.name,
          heroId: p.heroId,
          heroName: p.heroName,
          identity: visible ? p.role : null,
          identityName: visible ? roleName(p.role) : '未知',
          hp: p.hp,
          maxHp: p.maxHp,
          hand: p.id === self ? p.hand.map(cardView) : p.hand.length,
          equip: p.id === self
            ? { weapon: cardView(p.equip.weapon), armor: cardView(p.equip.armor), horsePlus: cardView(p.equip.horsePlus), horseMinus: cardView(p.equip.horseMinus) }
            : { weapon: !!p.equip.weapon, armor: !!p.equip.armor, horsePlus: !!p.equip.horsePlus, horseMinus: !!p.equip.horseMinus },
          judge: p.judge.map(cardView),
          chained: p.chained,
          flipped: p.flipped,
          dead: p.dead,
          skills: heroSkills(p.id).map(function (sk) { return { id: sk.id, name: sk.name, text: sk.text, trigger: sk.trigger }; })
        };
      });
      var pending = g.pending ? {
        type: g.pending.type,
        pid: g.pending.pid,
        allow: g.pending.allow,
        prompt: g.pending.prompt,
        need: g.pending.need,
        options: g.pending.options
      } : null;
      return {
        self: self,
        players: ps,
        current: g.current,
        phase: g.phase,
        round: g.round,
        pending: pending,
        deckCount: g.deck.length,
        discardCount: g.discard.length,
        discardTop: cardView(g.discard[g.discard.length - 1]),
        gameOver: g.gameOver,
        winner: g.winner,
        duel: !!g.duel,
        log: g.log.slice(-30),
        legal: legalActions(self),
        knownHands: g.flags.revealedHands[self] || {}, // 技能 showHand 的可见结果
        roundLimit: MAX_ROUNDS,
        seed: g.seed
      };
    }

    function step(action) {
      if (g.gameOver) return getState(action && action.pid);
      if (!action) action = g.pending ? { type: g.pending.type === 'respond' ? 'respond' : 'pass', pid: g.pending.pid } : { type: 'pass', pid: g.current };
      var pid = action.pid == null ? (g.pending ? g.pending.pid : g.current) : action.pid;
      var p = g.players[pid];
      if (!p || p.dead) { advance(); return getState(pid); }

      if (action.type === 'respond') {
        var f = g.resp[g.resp.length - 1];
        if (!f || f.pid !== pid) return getState(pid);
        var card = action.cardUid ? cardInHand(p, action.cardUid) : null;
        if (card && aliasName(card.name) !== ({ dodge: '闪', peach: '桃', wuxie: '无懈可击', slash: '杀' })[f.allow]) {
          log('[engine] 非法响应牌：' + card.name);
          return getState(pid);
        }
        g.resp.pop();
        if (card) {
          removeCardFromHand(p, card.uid);
          g.discard.push(card);
          emit(card.type === 'trick' ? 'trick' : 'playCard', { pid: pid, card: cardView(card) });
          trigger('passive', { pid: pid, card: card });
        }
        if (f.onDone) f.onDone(card || null);
        advance();
        return getState(pid);
      }

      if (!g.pending || g.pending.pid !== pid) return getState(pid);

      if (action.type === 'pass') {
        if (g.pending.type === 'play') { g.pending = null; g.phase = 'discard'; }
        else if (g.pending.type === 'respond') return step({ type: 'respond', pid: pid, cardUid: null });
        advance();
        return getState(pid);
      }

      if (action.type === 'play') {
        if (g.pending.type !== 'play') return getState(pid);
        var c = cardInHand(p, action.cardUid);
        if (!c || !Cards.canPlay || !Cards.canPlay(g, api, pid, c)) { log('[engine] 非法出牌：' + (c && c.name)); return getState(pid); }
        removeCardFromHand(p, c.uid);
        if (c.type !== 'equip') g.discard.push(c);
        emit(c.type === 'trick' ? 'trick' : (c.type === 'equip' ? 'equip' : 'playCard'), { pid: pid, card: cardView(c) });
        log(p.name + ' 打出「' + c.name + '」');
        if (Cards.resolve) {
          try { Cards.resolve(g, api, c, pid, action.targets || [], action); }
          catch (e) { log('[card] 结算异常：' + e.message); }
        }
        g.pending = null;
        advance();
        return getState(pid);
      }

      if (action.type === 'discard') {
        if (g.pending.type !== 'discard') return getState(pid);
        var cbId = g.pending.cbId;
        var uids = action.cardUids || (action.cardUid ? [action.cardUid] : []);
        var discarded = [];
        for (var i = 0; i < uids.length; i++) {
          var dc = api.discard(pid, uids[i]);
          if (dc) discarded.push(dc);
        }
        if (!discarded.length) return getState(pid);
        log(p.name + ' 弃掉 ' + discarded.length + ' 张牌');
        g.pending = null;
        var cb = g._cb[cbId];
        delete g._cb[cbId];
        if (cb) cb(discarded);
        advance();
        return getState(pid);
      }

      if (action.type === 'choose') {
        if (g.pending.type !== 'choose') return getState(pid);
        var cid = g.pending.cbId;
        var opt = action.option;
        g.pending = null;
        var ccb = g._cb[cid];
        delete g._cb[cid];
        if (ccb) ccb(opt);
        advance();
        return getState(pid);
      }

      if (action.type === 'skill') {
        if (g.pending.type !== 'play') return getState(pid);
        var sk = null;
        heroSkills(pid).forEach(function (x) { if (x.id === action.skillId) sk = x; });
        if (sk && !g.flags.usedSkills[pid][sk.id]) {
          g.flags.usedSkills[pid][sk.id] = true;
          emit('skill', { pid: pid, skill: sk });
          trigger('playPhase', { pid: pid, skill: sk, manual: true });
          log(p.name + ' 发动技能「' + sk.name + '」');
        }
        advance();
        return getState(pid);
      }
      log('[engine] 未识别 action：' + action.type);
      advance();
      return getState(pid);
    }

    // 起手与开局技能
    for (var pi = 0; pi < 5; pi++) api.draw(pi, pi === 0 ? 5 : 4, true);
    if (!g._seenGameStart) {
      g._seenGameStart = true;
      for (var gs = 0; gs < 5; gs++) trigger('gameStart', { pid: gs });
    }
    advance();

    var game = {
      id: 'game-' + g.seed,
      raw: g,
      api: api,
      step: step,
      legalActions: legalActions,
      getState: getState,
      on: on,
      emit: emit,
      heroOf: function (pid) { return g.players[pid].heroData; },
      roleName: roleName
    };
    Core.current = game;
    return game;
  }

  Core.newGame = createGame;
  Core.step = function (action) { return Core.current ? Core.current.step(action) : null; };
  Core.legalActions = function (pid) { return Core.current ? Core.current.legalActions(pid) : []; };
  Core.getState = function (pid) { return Core.current ? Core.current.getState(pid) : null; };
  Core.on = function (e, cb) { return Core.current ? Core.current.on(e, cb) : function () {}; };
  Core.version = '1.0.0';
  return Core;
});
