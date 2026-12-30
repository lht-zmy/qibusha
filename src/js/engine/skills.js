/*
 * Qibusha v2 - Timing-Driven Skills Engine
 * ---------------------------------------------------------------------------
 * Architecture invariants:
 *   1. Zero Chinese literals in logic. Skill IDs / timings / effects are ASCII.
 *   2. Zero polling: core broadcasts timing events; only registered handlers run.
 *   3. Resolution state is stored on the character object (limits / flags /
 *      markers) with scoped keys, and serialized verbatim (spec 5.2 / 5.4).
 *
 * DSL from tools/skills-spec.json (95 skills, 78 EFF_* primitives).
 * Control primitives EFF_REGISTER_HOOK / EFF_WHEN / EFF_DELAY split only the
 * first N colon-separated fields; the remainder is an embedded expression.
 */
(function (root, factory) {
  var ns = (typeof globalThis !== 'undefined' ? globalThis.QBS : null) || (root && root.QBS) || {};
  if (typeof globalThis !== 'undefined') globalThis.QBS = ns;
  if (root) root.QBS = ns;
  var out = ns.Skills = ns.Skills || {};
  if (typeof module === 'object' && module.exports) module.exports = out;
  factory(out, ns);
})(typeof globalThis !== 'undefined' ? globalThis : this, function (Skills, QBS) {
  'use strict';

  var Core = null, TIMING = null, LIMIT = null;
  function bindCore(core) { Core = core; TIMING = core.TIMING; LIMIT = core.LIMIT; }
  Skills.bindCore = bindCore;

  var MAX_DEPTH = 6;

  function num(v, dflt) {
    if (v == null || v === 'ANY' || v === 'ALL' || v === 'N' || v === 'MAX_N') return dflt;
    var n = Number(v);
    return isFinite(n) ? n : dflt;
  }
  function resolveWho(token, g, api, owner, ctx) {
    if (token == null || token === 'SELF' || token === 'self') return owner;
    switch (token) {
      case 'TGT': case 'tgt': case 'target': return ctx.target != null ? ctx.target : owner;
      case 'OTHER': return api.nextAlive(owner);
      case 'ACTOR': case 'actor': return ctx.actor != null ? ctx.actor : (ctx.source != null ? ctx.source : owner);
      case 'SRC': case 'src': return ctx.source != null ? ctx.source : owner;
      case 'PARTNER': return g.players[owner].flags.PARTNER != null ? g.players[owner].flags.PARTNER : owner;
      case 'BOSS': return g.players[owner].flags.BOSS_PID != null ? g.players[owner].flags.BOSS_PID : owner;
      case 'ALL': return 'ALL';
      case 'ALL_OTHER': return 'ALL_OTHER';
      case 'dmg.target': return ctx.target != null ? ctx.target : owner;
      case 'thief': return owner;
      case 'heal_target': return ctx.target != null ? ctx.target : owner;
      default:
        if (/^\d+$/.test(String(token))) return Number(token);
        return owner;
    }
  }
  function forEachTarget(token, g, api, owner, ctx, fn) {
    var who = resolveWho(token, g, api, owner, ctx);
    if (who === 'ALL') {
      g.players.forEach(function (p) { if (!p.dead) fn(p.id); });
    } else if (who === 'ALL_OTHER') {
      g.players.forEach(function (p) { if (!p.dead && p.id !== owner) fn(p.id); });
    } else if (typeof who === 'number' && g.players[who] && !g.players[who].dead) {
      fn(who);
    }
  }
  function markerCount(owner, key) {
    var v = owner.markers && owner.markers[key];
    if (typeof v === 'number') return v;
    if (Array.isArray(v)) return v.length;
    return v ? 1 : 0;
  }
  function addMarkerValue(owner, key, n) {
    var old = markerCount(owner, key);
    if (typeof owner.markers[key] === 'number') owner.markers[key] = old + n;
    else owner.markers[key] = old + n;
    return owner.markers[key];
  }

  // -------------------------------------------------------------------------
  // Condition DSL evaluator (conservative: unknown atom -> false)
  // -------------------------------------------------------------------------
function stripOuterParens(s) {
    s = String(s).trim();
    while (s.charAt(0) === '(' && s.charAt(s.length - 1) === ')') {
      var d = 0, wraps = true;
      for (var i = 0; i < s.length - 1; i++) {
        if (s.charAt(i) === '(') d++;
        else if (s.charAt(i) === ')') { d--; if (d === 0) { wraps = false; break; } }
      }
      if (!wraps) break;
      s = s.slice(1, -1).trim();
    }
    return s;
  }
  function condWho(token, g, api, owner, ctx) {
    if (token == null) return null;
    var t = String(token).trim();
    if (t === 'self' || t === 'owner') return owner;
    if (t === 'nil' || t === 'null' || t === 'none') return null;
    if (t === 'tgt' || t === 'target' || t === 'dmg.target') return ctx.target != null ? ctx.target : owner;
    if (t === 'actor') return ctx.actor != null ? ctx.actor : owner;
    if (t === 'src' || t === 'source' || t === 'dmg.src' || t === 'dmg.source') return ctx.source != null ? ctx.source : null;
    if (/^\d+$/.test(t)) return Number(t);
    return resolveWho(t, g, api, owner, ctx);
  }
  function condCmp(a, op, b) {
    var an = (a !== null && a !== undefined && a !== '' && isFinite(Number(a)));
    var bn = (b !== null && b !== undefined && b !== '' && isFinite(Number(b)));
    if (op === '==') {
      return an && bn ? Number(a) === Number(b)
        : String(a == null ? '' : a).toLowerCase() === String(b == null ? '' : b).toLowerCase();
    }
    if (op === '!=') {
      return an && bn ? Number(a) !== Number(b)
        : String(a == null ? '' : a).toLowerCase() !== String(b == null ? '' : b).toLowerCase();
    }
    if (!an || !bn) return false;
    var x = Number(a), y = Number(b);
    if (op === '>=') return x >= y;
    if (op === '<=') return x <= y;
    if (op === '>') return x > y;
    if (op === '<') return x < y;
    return false;
  }
  function playerValue(name, who, g) {
    var wp = g.players[who];
    if (!wp) return NaN;
    if (name === 'hp') return wp.hp;
    if (name === 'hand') return wp.hand.length;
    if (name === 'lost_hp') return Math.max(0, wp.maxHp - wp.hp);
    if (name === 'cum_hp_lost') return Number((wp.flags && wp.flags.cumHpLost) || 0);
    if (name === 'equipped_count') {
      var n = 0, k;
      for (k in wp.equip) if (wp.equip[k]) n++;
      return n;
    }
    return NaN;
  }
  function skillOptionKeys(spec) {
    // v1.0.20：只取技能的第一个主选项组（悖论的七种悖论），分支里的次级选择（如 交给手牌/受伤害）不算在内
    var keys = [];
    var effs = (spec && spec.effects) || [];
    for (var i = 0; i < effs.length; i++) {
      var mm = /^EFF_CHOICE:([^:|]+(?:\|[^:]+)*)$/.exec(effs[i]);
      if (mm && mm[1] !== 'TARGET') {
        mm[1].split('|').forEach(function (o) { if (keys.indexOf(o) < 0) keys.push(o); });
        break;
      }
    }
    return keys;
  }
  function allOptionsUsed(g, sid) {
    var spec = (Core && Core.Data && Core.Data.skillById && Core.Data.skillById[sid]) || null;
    var keys = skillOptionKeys(spec);
    var set = (g.flags.optionSets && g.flags.optionSets[sid]) || {};
    return keys.length > 0 && keys.every(function (k) { return !!set[String(k).toLowerCase()]; });
  }
  // 条件 DSL：未知原子一律为 false（保守）；支持否定前缀 !、标识符解析（self/tgt/actor/src）
  function evalCond(expr, g, api, owner, ctx) {
    if (!expr || expr === 'always') return true;
    expr = String(expr).trim();
    if (!expr) return true;
    ctx = ctx || {};
    if (expr === 'outside_turn') {
      // “回合外”指这张牌的使用者不在自己的回合（响应牌/他人回合出牌），不是“当前不是技能拥有者回合”
      var outActor = ctx.actor != null ? ctx.actor : (ctx.pid != null ? ctx.pid : (ctx.src != null ? ctx.src : owner));
      return g.current !== Number(outActor);
    }
    var ors = splitTop(expr, '||');
    if (ors.length > 1) return ors.some(function (s) { return evalCond(s, g, api, owner, ctx); });
    var ands = splitTop(expr, '&&');
    if (ands.length > 1) return ands.every(function (s) { return evalCond(s, g, api, owner, ctx); });
    var s = stripOuterParens(expr);
    if (s === 'always') return true;
    if (s === 'outside_turn') {
      var outActor2 = ctx.actor != null ? ctx.actor : (ctx.pid != null ? ctx.pid : (ctx.src != null ? ctx.src : owner));
      return g.current !== Number(outActor2);
    }
    if (s.charAt(0) === '!' && s.charAt(1) !== '=') return !evalCond(s.slice(1), g, api, owner, ctx);
    var p = g.players[owner];
    var m, who, actual, rhs;
    if ((m = /^phase==(\w+)$/.exec(s))) return g.phase === m[1];
    if (s === 'turn_owner==self') return g.current === owner;
    if (s === 'turn_owner==other' || s === 'turn_owner!=self') return g.current !== owner;
    if (s === 'turn_owner==actor') return ctx.actor != null && g.current === ctx.actor;
    if (s === 'turn_owner==partner') return p && p.flags && p.flags.PARTNER != null && g.current === Number(p.flags.PARTNER);
    // Dying / death event subject seat check (pid is the event ctx.pid)
    if (s === 'pid==self') return ctx.pid != null && Number(ctx.pid) === Number(owner);
    if (s === 'pid!=self') return ctx.pid == null || Number(ctx.pid) !== Number(owner);
    if (s === 'pid==partner') return p && p.flags && p.flags.PARTNER != null && ctx.pid != null && Number(ctx.pid) === Number(p.flags.PARTNER);
    if (s === 'pid==actor') return ctx.pid != null && ctx.actor != null && Number(ctx.pid) === Number(ctx.actor);
    if (s.indexOf('space==') === 0) return g.flags.space === s.split('==')[1];
    if (s.indexOf('env==') === 0) return g.flags.env === s.split('==')[1];

    // ---------- 牌面属性（card / played / used / judge / dmg_card） ----------
    if ((m = /^(card|played|used|judge|dmg_card)\.(sub_type|category)==(\w+)$/.exec(s))) {
      var cdef = m[1] === 'judge' ? (api.defOf(ctx.judge_effective) || api.defOf(ctx.card))
        : (api.defOf(ctx.card) || ctx.card_def || ctx.def || (m[1] === 'dmg_card' ? api.defOf(ctx.dmg_card) : null));
      return !!cdef && cdef[m[2]] === m[3];
    }
    if ((m = /^(card|played|used|judge|dmg_card)\.rank==(\d+)$/.exec(s))) {
      var rdef = m[1] === 'judge' ? api.defOf(ctx.judge_effective) : (api.defOf(ctx.card) || ctx.card_def || ctx.def || api.defOf(ctx.dmg_card));
      return !!rdef && Number(rdef.rank) === Number(m[2]);
    }
    if ((m = /^(card|played|used|judge|dmg_card)\.rank\s+in\s+\(([^)]+)\)$/.exec(s))) {
      var rdef2 = m[1] === 'judge' ? api.defOf(ctx.judge_effective) : (api.defOf(ctx.card) || ctx.card_def || ctx.def || api.defOf(ctx.dmg_card));
      if (!rdef2) return false;
      return m[2].split(',').some(function (x) { return Number(String(x).trim()) === Number(rdef2.rank); });
    }
    if ((m = /^(card|played|used|judge|target_card)\.suit==(\w+)$/.exec(s))) {
      var sdef = m[1] === 'judge' ? (api.defOf(ctx.judge_effective) || api.defOf(ctx.judge_revealed)) : api.defOf(ctx.card);
      return !!sdef && sdef.suit === m[2];
    }
    if ((m = /^(card|played|used|judge|adventure|target_card)\.suit\s+in\s+\(([^)]+)\)$/.exec(s))) {
      var jdef = m[1] === 'judge' ? (api.defOf(ctx.judge_effective) || api.defOf(ctx.judge_revealed)) : api.defOf(ctx.card);
      if (!jdef) return false;
      var suitOpts = m[2].split(',').map(function (x) { return x.trim(); });
      return suitOpts.indexOf(jdef.suit) >= 0;
    }
    if (s === 'judge.suits_equal' || s === 'judge.suits_differ') {
      var suits = ctx.judge_suits || [];
      if (suits.length < 2) return false;
      var same = suits[suits.length - 1] === suits[suits.length - 2];
      return s === 'judge.suits_equal' ? same : !same;
    }

    // ---------- 伤害上下文 ----------
    if ((m = /^dmg\.(src|target|value|type)\s*(==|!=|>=|<=|>|<)\s*(\w+|-?\d+)$/.exec(s))) {
      var field = m[1], op = m[2], val = m[3];
      if (field === 'src' || field === 'target') {
        actual = field === 'src' ? ctx.source : ctx.target;
        rhs = condWho(val, g, api, owner, ctx);
        if (op === '==') return actual != null && rhs != null && Number(actual) === Number(rhs);
        if (op === '!=') return !(actual != null && rhs != null && Number(actual) === Number(rhs));
        return condCmp(actual, op, rhs);
      }
      actual = field === 'value' ? ctx.amount : ctx.damage_type;
      return condCmp(actual, op, val);
    }

    // ---------- 标记 / 角色数值 ----------
    if ((m = /^(?:marker|marker_count)\((\w+),(\w+)\)\s*(==|!=|>=|<=|>|<)\s*(\d+)$/.exec(s))) {
      who = condWho(m[1], g, api, owner, ctx);
      var mcnt = g.players[who] ? markerCount(g.players[who], m[2]) : 0;
      return condCmp(mcnt, m[3], Number(m[4]));
    }
    if ((m = /^(hp|hand|lost_hp|cum_hp_lost|equipped_count)\((\w+)\)\s*(==|!=|>=|<=|>|<)\s*([\w()]+)$/.exec(s))) {
      who = condWho(m[2], g, api, owner, ctx);
      actual = playerValue(m[1], who, g);
      var rhsToken = m[4];
      var rfn = /^(hp|hand|lost_hp)\((\w+)\)$/.exec(rhsToken);
      if (rfn) rhs = playerValue(rfn[1], condWho(rfn[2], g, api, owner, ctx), g);
      else rhs = isFinite(Number(rhsToken)) ? Number(rhsToken) : condWho(rhsToken, g, api, owner, ctx);
      return condCmp(actual, m[3], rhs);
    }
    if ((m = /^distance\((\w+),(\w+)\)\s*(==|!=|>=|<=|>|<)\s*(\d+)$/.exec(s))) {
      var a1 = condWho(m[1], g, api, owner, ctx), b1 = condWho(m[2], g, api, owner, ctx);
      if (a1 == null || b1 == null || !api.distance) return false;
      return condCmp(api.distance(a1, b1), m[3], Number(m[4]));
    }
    if ((m = /^hp_change\s*(==|!=|>=|<=|>|<)\s*(-?\d+)$/.exec(s))) {
      actual = ctx.delta != null ? ctx.delta : (ctx.amount != null ? ctx.amount : 0);
      return condCmp(actual, m[1], Number(m[2]));
    }
    if ((m = /^dead_count\s*(==|!=|>=|<=|>|<)\s*(\d+)$/.exec(s))) {
      var deadN = g.players.filter(function (pl) { return pl.dead; }).length;
      return condCmp(deadN, m[1], Number(m[2]));
    }
    if ((m = /^strike_count\((\w+),this_turn\)\s*(==|!=|>=|<=|>|<)\s*(\d+)$/.exec(s))) {
      who = condWho(m[1], g, api, owner, ctx);
      return condCmp(Number((g.flags.strikeUsed && g.flags.strikeUsed[who]) || 0), m[2], Number(m[3]));
    }
    if ((m = /^card_use_count\((\w+)\)\s*(==|!=|>=|<=|>|<)\s*(\d+)$/.exec(s))) {
      who = condWho(m[1], g, api, owner, ctx);
      return condCmp(Number((g.flags.playedTurn && g.flags.playedTurn[who]) || 0), m[2], Number(m[3]));
    }

    // ---------- 技能/选项/历史 ----------
    if ((m = /^used\(([\w_]+)\)$/.exec(s))) {
      return !!(g.flags.everUsedSkills && g.flags.everUsedSkills[owner] && g.flags.everUsedSkills[owner][m[1]]);
    }
    if (s === 'used_last_turn') {
      // Record the owner's own turn on which the skill actually fired; avoids the
      // old playedTurn heuristic (stays 0 when the play phase is skipped, allowing reuse).
      var lsid = ctx.skill_id || '';
      var lastRec = g.flags.lastSkillTurn && g.flags.lastSkillTurn[owner] ? g.flags.lastSkillTurn[owner][lsid] : null;
      var tc = Number((g.flags.turnCount && g.flags.turnCount[owner]) || 0);
      return lastRec != null && (tc - Number(lastRec)) <= 1;
    }
    if ((m = /^used_all_options\(([\w_]+)\)$/.exec(s))) return allOptionsUsed(g, m[1]);
    if (s === 'all_7_paradoxes_used') return allOptionsUsed(g, 'skill_aiersi_beilun');
    if ((m = /^chosen_sequence\s*==\s*(.+)$/.exec(s))) {
      var seq = (g.flags.choiceSeq && g.flags.choiceSeq[ctx.skill_id]) || [];
      var want = String(m[1]).replace(/[()\s]/g, '').toLowerCase().split(',').filter(Boolean);
      if (!want.length || seq.length < want.length) return false;
      var tail = seq.slice(seq.length - want.length);
      return want.every(function (w, i) { return tail[i] === w; });
    }
    if ((m = /^(choice|chosen)\s*(==|!=)\s*(\w+)$/.exec(s))) {
      var cv = ctx.choice != null ? String(ctx.choice).toLowerCase() : '';
      return m[2] === '==' ? cv === m[3].toLowerCase() : cv !== m[3].toLowerCase();
    }
    if ((m = /^declaration\s*(==|!=)\s*actual$/.exec(s))) {
      var dv = ctx.declaration != null && ctx.actual != null && String(ctx.declaration) === String(ctx.actual);
      return m[1] === '==' ? dv : !dv;
    }
    if (s === 'pile_duel.initiator_wins') return ctx.pile_duel_winner != null && ctx.pile_duel_winner === owner;
    if (s === 'pile_duel.loser_wins') return ctx.pile_duel_winner != null && ctx.pile_duel_winner !== owner;
    if ((m = /^loss\.source_skill\s+in\s+\(([^)]+)\)$/.exec(s))) {
      var srcSkill = ctx.source_skill != null ? String(ctx.source_skill) : String(ctx.by || '');
      srcSkill = srcSkill.replace(/^skill:/, '');
      return m[1].split(',').some(function (x) { return x.trim() === srcSkill; });
    }
    if (s === 'own_gu_in_play') {
      return g.players.some(function (pl) { return !pl.dead && markerCount(pl, 'GU') > 0; });
    }
    if (s === 'cross_card_exists') {
      return !!(p && p.markers && p.markers.CROSS_CARD);
    }
    if ((m = /^form\((\w+)\)==(\w+)$/.exec(s))) {
      who = condWho(m[1], g, api, owner, ctx);
      var fp = g.players[who];
      return !!fp && String((fp.flags && fp.flags.FORM) || 'justice').toLowerCase() === m[2].toLowerCase();
    }
    if ((m = /^declared_for\((\w+)\)$/.exec(s))) {
      who = condWho(m[1], g, api, owner, ctx);
      return !!(g.flags.declaredFor && g.flags.declaredFor[owner] && g.flags.declaredFor[owner][who]);
    }
    if ((m = /^healed_this_turn\((\w+)\)$/.exec(s))) {
      who = condWho(m[1], g, api, owner, ctx);
      return !!(g.flags.healedTurn && g.flags.healedTurn[who]);
    }
    if ((m = /^used_card\((\w+),this_turn\)$/.exec(s))) {
      who = condWho(m[1], g, api, owner, ctx);
      return Number((g.flags.playedTurn && g.flags.playedTurn[who]) || 0) > 0;
    }
    // 本回合内是否受过伤害 / 本回合是否已防止过一次伤害（v1.0.20：柯毕以身犯险、真相）
    if ((m = /^damaged_this_turn\((\w+)\)$/.exec(s))) {
      who = condWho(m[1], g, api, owner, ctx);
      return !!(g.flags.damagedTurn && g.flags.damagedTurn[who] === (g.flags.turnSerial || 0));
    }
    if (s === 'first_dmg_this_turn') {
      return g.flags.dmgPreventTurn !== (g.flags.turnSerial || 0);
    }

    // ---------- 目标 / 判定归属 ----------
    if ((m = /^target(\s*==\s*|\s*!=\s*)(\w+)$/.exec(s))) {
      return (ctx.target === owner) === (m[2] === 'self');
    }
    if ((m = /^judge\.owner\s*(==|!=)\s*(\w+)$/.exec(s))) {
      var jo = ctx.pid != null && ctx.pid === condWho(m[2], g, api, owner, ctx);
      return m[1] === '==' ? jo : !jo;
    }
    // Generic seat comparison (actor!=self / src==self / target==tgt / dmg.src==self ...)
    if ((m = /^(?:dmg\.)?(actor|src|source|target|owner)\s*(==|!=)\s*(\w+)$/.exec(s))) {
      var left = condWho(m[1], g, api, owner, ctx);
      var right = condWho(m[3], g, api, owner, ctx);
      var eq = left != null && right != null && Number(left) === Number(right);
      return m[2] === '==' ? eq : !eq;
    }

    // ---------- 上下文/实体标志兜底 ----------
    if (s === 'shown' + '.has_equip') return !!ctx.shownHasEquip;
    if (s === 'shown' + '.no_equip') return ctx.shownChecked === true && !ctx.shownHasEquip;
    if (ctx && Object.prototype.hasOwnProperty.call(ctx, s)) return !!ctx[s];
    if (p && p.flags && p.flags[s]) return !!p.flags[s];
    if (g.flags && g.flags[s]) return !!g.flags[s];
    return false;
  }
  function cmp(a, op, b) {
    return condCmp(a, op, b);
  }
  function splitTop(s, sep) {
    var out = [], depth = 0, cur = '';
    for (var i = 0; i < s.length; i++) {
      if (s[i] === '(') depth++;
      else if (s[i] === ')') depth--;
      if (depth === 0 && s.slice(i, i + sep.length) === sep) {
        out.push(cur); cur = ''; i += sep.length - 1;
      } else cur += s[i];
    }
    out.push(cur);
    return out;
  }
  Skills.evalCond = evalCond;
  Skills.markSkillUsed = markSkillUsed;

  // -------------------------------------------------------------------------
  // Registry construction
  // -------------------------------------------------------------------------
  function createRegistry(g, api) {
    var reg = {
      byTiming: Object.create(null),
      hooks: Object.create(null),
      hookMap: Object.create(null),
      delays: [],
      stats: { dispatched: 0, executed: 0, degraded: 0, hooks: 0, degraded_ids: {} }
    };
    var specs = (Core && Core.Data.skillsSpec) || [];
    var heroList = (Core && Core.Data && (Core.Data.heroList || Core.Data.heroes)) || [];
    specs.forEach(function (spec) {
      var owner = -1;
      var targetHeroId = null;
      if (spec.hero_index != null) {
        // hero_index (1..42) is the hero catalogue ordinal, NOT a seat index.
        var hero = heroList[Number(spec.hero_index) - 1];
        targetHeroId = hero && hero.id;
      } else if (spec.hero_id) {
        targetHeroId = spec.hero_id;
      }
      if (!targetHeroId) return;
      for (var pi = 0; pi < g.players.length; pi++) {
        if (g.players[pi].heroId === targetHeroId) { owner = pi; break; }
      }
      if (owner < 0 || !g.players[owner]) return;
      if (g.players[owner].heroId === targetHeroId) {
        g.players[owner].skillId = spec.skill_id;
      }
      registerPrimary(reg, owner, spec, spec.trigger);
      (spec.extra_triggers || []).forEach(function (t) {
        registerExtra(reg, owner, spec, t);
      });
      // Register hook expressions once for all timings (primary + extra).
      (spec.effects || []).forEach(function (expr) {
        if (String(expr).indexOf('EFF_REGISTER_HOOK:') === 0) {
          installHook(reg, owner, spec, expr);
        }
      });
    });
    g._skills = reg;
    return reg;
  }
  function registerPrimary(reg, owner, spec, trigger) {
    if (!trigger || !TIMING[trigger]) return;
    if (!reg.byTiming[trigger]) reg.byTiming[trigger] = [];
    reg.byTiming[trigger].push({ owner: owner, spec: spec, timing: trigger, primary: true });
  }
  function registerExtra(reg, owner, spec, trigger) {
    if (!trigger || !TIMING[trigger]) return;
    if (!reg.byTiming[trigger]) reg.byTiming[trigger] = [];
    reg.byTiming[trigger].push({ owner: owner, spec: spec, timing: trigger, primary: false });
  }
  function installHook(reg, owner, spec, expr) {
    var parts = expr.split(':');
    // EFF_REGISTER_HOOK:<HOOK_ID>:<TRIGGER>=><EFFECT_EXPR>
    // Spec uses '=>' between TRIGGER and embedded EFFECT_EXPR (no extra colon).
    var hookId = parts[1];
    var arrow = parts[2] ? parts[2].indexOf('=>') : -1;
    var trigger = arrow >= 0 ? parts[2].slice(0, arrow) : parts[2];
    var head = arrow >= 0 ? parts[2].slice(arrow + 2) : '';
    var body = (head ? head + ':' : '') + parts.slice(3).join(':');
    if (!hookId || !TIMING[trigger] || !body) return;
    var key = owner + ':' + hookId;
    if (reg.hookMap[key]) return;
    var entry = { owner: owner, spec: spec, hook_id: hookId, timing: trigger, expr: body };
    reg.hookMap[key] = entry;
    if (!reg.hooks[trigger]) reg.hooks[trigger] = [];
    reg.hooks[trigger].push(entry);
    reg.stats.hooks++;
  }
  function unregisterHook(reg, owner, hookId) {
    var key = owner + ':' + hookId;
    var entry = reg.hookMap[key];
    if (!entry) return;
    delete reg.hookMap[key];
    var arr = reg.hooks[entry.timing] || [];
    var idx = arr.indexOf(entry);
    if (idx >= 0) arr.splice(idx, 1);
  }
  function checkRegistry(g, api) { return g._skills || createRegistry(g, api); }
  Skills.createRegistry = createRegistry;
  Skills.init = createRegistry;

  // -------------------------------------------------------------------------
  // Dispatch (timing-driven, no polling)
  // -------------------------------------------------------------------------
  function dispatch(g, api, timing, ctx) {
    if (g.flags.disableSkills) return;
    var reg = checkRegistry(g, api);
    ctx = ctx || {};
    reg.stats.dispatched++;
    // 手动发动主动技时，按 skill_id 定位其 primary 效果，不受 spec.trigger 注册时机限制
    var primaries;
    if (ctx.manual && ctx.skill_id) {
      primaries = [];
      Object.keys(reg.byTiming).forEach(function (t) {
        reg.byTiming[t].forEach(function (h) {
          if (h.primary && h.spec && h.spec.skill_id === ctx.skill_id) primaries.push(h);
        });
      });
    } else {
      primaries = (reg.byTiming[timing] || []).slice();
    }
    var hooks = (ctx.manual && ctx.skill_id) ? [] : (reg.hooks[timing] || []).slice();
    for (var i = 0; i < primaries.length; i++) {
      var h = primaries[i];
      runHandler(g, api, reg, h, ctx, true);
    }
    for (var j = 0; j < hooks.length; j++) {
      var hk = hooks[j];
      runHandler(g, api, reg, hk, ctx, false);
    }
    processDelays(g, api, reg, timing, ctx);
    runSG40Natives(g, api, timing, ctx);
  }

  // -------------------------------------------------------------------------
  // SG40 native effect handlers (used until structured sg40-spec effects land)
  // All keys are English skill IDs; no Chinese in logic.
  // -------------------------------------------------------------------------
  var SG40_HANDLERS = {
    'sg_lubu_1': { timing: 'BECOME_TARGET', fn: function (g, api, o, c) {
      if (c.card_def && c.card_def.sub_type === 'strike' && c.source === o) g.flags.dodgeRequired[c.target] = 2;
    }},
    'sg_zhugeliang_2': { timing: 'BECOME_TARGET', fn: function (g, api, o, c) {
      if (c.card_def && c.card_def.sub_type === 'strike' && c.target === o && g.players[o].hand.length === 0) c.intercept = true;
    }},
    'sg_zhangfei_1': { timing: 'GAME_START', fn: function (g, api, o) { g.flags.permIgnoreStrikeLimit[o] = true; }},
    'sg_xiahoudun_1': { timing: 'AFTER_DAMAGE', fn: function (g, api, o, c) {
      if (c.target === o && c.source != null && c.source !== o) api.damage(c.source, 1, o, null, { damage_type: 'normal' });
    }},
    'sg_guojia_1': { timing: 'AFTER_JUDGE', fn: function (g, api, o, c) { if (c.pid === o) api.draw(o, 1); }},
    'sg_guojia_2': { timing: 'ON_DYING', fn: function (g, api, o, c) { if (c.pid === o) api.draw(o, 2); }},
    'sg_caopi_1': { timing: 'ON_DEATH', fn: function (g, api, o, c) { if (c.pid !== o) api.draw(o, 1); }},
    'sg_caopi_2': { timing: 'BEFORE_DAMAGE', fn: function (g, api, o, c) { if (c.source === o) api.flip(c.target); }},
    'sg_caoren_1': { timing: 'TURN_END', fn: function (g, api, o, c) { if (c.pid === o) api.flip(o); }},
    'sg_xiahouyuan_1': { timing: 'GAME_START', fn: function (g, api, o) { api.addRange(o, 1); }},
    'sg_machao_1': { timing: 'GAME_START', fn: function (g, api, o) { api.addDistance(o, -1); }},
    'sg_pangde_1': { timing: 'GAME_START', fn: function (g, api, o) { api.addDistance(o, -1); }},
    'sg_huangyueying_1': { timing: 'AFTER_USE_CARD', fn: function (g, api, o, c) {
      if (c.actor === o && c.def && c.def.category === 'trick') api.draw(o, 1);
    }},
    'sg_huangzhong_1': { timing: 'GAME_START', fn: function (g, api, o) { api.addRange(o, 1); }},
    'sg_liushan_1': { timing: 'BECOME_TARGET', fn: function (g, api, o, c) {
      if (c.card_def && c.card_def.sub_type === 'strike' && c.target === o) g.flags.dodgeRequired[o] = 2;
    }},
    'sg_ganning_1': { timing: 'AFTER_USE_CARD', fn: function (g, api, o, c) {
      if (c.actor === o && c.def && c.def.category === 'trick') api.draw(o, 1);
    }},
    'sg_zhouyu_1': { timing: 'TURN_START', fn: function (g, api, o, c) { if (c.pid === o) api.draw(o, 1); }},
    'sg_luxun_1': { timing: 'BECOME_TARGET', fn: function (g, api, o, c) {
      if (c.card_def && c.card_def.category === 'trick' && c.card_def.effect_id !== 'EFF_NEGATE_TRICK' && c.target === o) c.intercept = true;
    }},
    'sg_sunjian_1': { timing: 'AFTER_DAMAGE', fn: function (g, api, o, c) { if (c.target === o) api.draw(o, 1); }},
    'sg_zhoutai_1': { timing: 'ON_DYING', fn: function (g, api, o, c) {
      if (c.pid !== o) return;
      var cur = Number(g.players[o].markers.CHUANG || 0);
      if (cur < 3) { api.addMarker(g.players[o], 'CHUANG', cur + 1); c.prevent = true; }
    }},
    'sg_huatuo_2': { timing: 'TURN_START', fn: function (g, api, o, c) { if (c.pid === o) api.heal(o, 1); }},
    'sg_jiaxu_3': { timing: 'BECOME_TARGET', fn: function (g, api, o, c) {
      if (c.card_def && c.card_def.category === 'trick' && c.card_def.effect_id !== 'EFF_NEGATE_TRICK' && c.target === o) c.intercept = true;
    }},
    'sg_diaochan_2': { timing: 'TURN_END', fn: function (g, api, o, c) { if (c.pid === o) api.draw(o, 1); }},
    'sg_sunquan_1': { timing: 'PHASE_START', fn: function (g, api, o, c) { if (c.pid === o && g.phase === 'play') api.draw(o, 1); }},
    'sg_zhugeliang_1': { timing: 'TURN_START', fn: function (g, api, o, c) { if (c.pid === o) api.judge(o, 'sg_guanxing'); }},
    'sg_caocao_1': { timing: 'AFTER_DAMAGE', fn: function (g, api, o, c) { if (c.target === o) api.draw(o, 1); }},
    'sg_simayi_1': { timing: 'AFTER_DAMAGE', fn: function (g, api, o, c) {
      if (c.target === o && c.source != null && c.source !== o && g.players[c.source].hand.length) {
        api.discardFromHand(c.source, g.players[c.source].hand[0].card_id);
      }
    }},
    // ===== v1.0.19 补全：40 条空壳三国杀技能中可直接在现有时机表达的部分 =====
    'sg_zhangliao_1': { timing: 'PHASE_START', fn: function (g, api, o, c) {
      if (c.pid !== o || g.phase !== 'draw') return;
      g.flags.skippedDraw[o] = true;
      var others = g.players.filter(function (p) { return !p.dead && p.id !== o && p.hand.length; }).slice(0, 2);
      others.forEach(function (p) {
        var card = p.hand.pop();
        if (card) { g.players[o].hand.push(card); api.ruleLog('TAKE_CARD', { src: o, dst: p.id, by: 'skill:sg_zhangliao_1' }); }
      });
    }},
    'sg_xuchu_1': { timing: 'PHASE_START', fn: function (g, api, o, c) {
      if (c.pid !== o || g.phase !== 'draw') return;
      g.flags.skippedDraw[o] = true;
      g.flags.xuchuTurn[o] = true;
    }},
    'sg_zhenji_2': { timing: 'TURN_START', fn: function (g, api, o, c) {
      if (c.pid !== o) return;
      for (var i = 0; i < 3; i++) {
        var jc = api.judge(o, 'sg_zhenji_2');
        var d = defOf(jc && jc.effective);
        if (d && (d.color === 'black' || d.suit === 'spade' || d.suit === 'club')) {
          if (jc.effective) g.players[o].hand.push(jc.effective);
        } else break;
      }
    }},
    'sg_caopi_3': { timing: 'AFTER_JUDGE', fn: function (g, api, o, c) {
      if (c.pid != null && c.pid !== o && g.players[c.pid] && g.players[c.pid].faction === '魏') {
        var d = defOf(c.effective);
        if (d && (d.color === 'black' || d.suit === 'spade' || d.suit === 'club')) api.draw(c.pid, 1);
      }
    }},
    'sg_liubei_1': { timing: 'PHASE_START', fn: function (g, api, o, c) {
      if (c.pid !== o || g.phase !== 'play' || g.players[o].hand.length < 2) return;
      var t = g.players.filter(function (p) { return !p.dead && p.id !== o; })
        .sort(function (a, b) { return a.hp - b.hp; })[0];
      if (!t) return;
      var card = g.players[o].hand.pop();
      if (card) { t.hand.push(card); api.ruleLog('GIVE_CARD', { src: o, dst: t.id, by: 'skill:sg_liubei_1' }); }
      if (g.players[o].hp < g.players[o].maxHp) api.heal(o, 1);
    }},
    'sg_weiyan_1': { timing: 'AFTER_DAMAGE', fn: function (g, api, o, c) {
      if (c.source === o && c.target !== o && c.amount === 1 &&
          api.distance(o, c.target) <= 1 && g.players[o].hp < g.players[o].maxHp) api.heal(o, 1);
    }},
    'sg_liushan_2': { timing: 'PHASE_START', fn: function (g, api, o, c) {
      if (c.pid !== o || g.phase !== 'play') return;
      g.flags.skippedPlay[o] = true;
    }},
    'sg_sunquan_2': { timing: 'AFTER_USE_CARD', fn: function (g, api, o, c) {
      if (c.actor === o || !c.card_def || c.card_def.sub_type !== 'heal') return;
      var src = g.players[c.actor];
      if (src && src.faction === '吴' && g.players[o].faction === '吴') api.heal(o, 1);
    }},
    'sg_huanggai_1': { timing: 'PHASE_START', fn: function (g, api, o, c) {
      if (c.pid !== o || g.phase !== 'play' || g.players[o].hp <= 1) return;
      api.hpChange(o, -1);
      api.draw(o, 2);
    }},
    'sg_zhouyu_2': { timing: 'PHASE_START', fn: function (g, api, o, c) {
      if (c.pid !== o || g.phase !== 'play' || !g.players[o].hand.length) return;
      var t = g.players.filter(function (p) { return !p.dead && p.id !== o; })[0];
      if (!t) return;
      var card = g.players[o].hand.pop();
      if (card) t.hand.push(card);
      var jc = api.judge(o, 'sg_zhouyu_2');
      var d = defOf(jc && jc.effective);
      if (d && (d.color === 'black' || d.suit === 'spade' || d.suit === 'club')) api.damage(t.id, 1, o, null, { damage_type: 'normal', by: 'skill:sg_zhouyu_2' });
    }},
    'sg_luxun_2': { timing: 'ON_CARD_LOST', fn: function (g, api, o, c) {
      if ((c.pid === o || c.from === o) && g.players[o].hand.length === 0) api.draw(o, 1);
    }},
    'sg_taishici_1': { timing: 'PHASE_START', fn: function (g, api, o, c) {
      if (c.pid !== o || g.phase !== 'play' || !g.players[o].hand.length) return;
      var t = g.players.filter(function (p) { return !p.dead && p.id !== o && p.hand.length; })
        .sort(function (a, b) { return b.hand.length - a.hand.length; })[0];
      if (!t) return;
      var mine = g.players[o].hand.pop(), theirs = t.hand.pop();
      g.discard.push(mine, theirs);
      if ((mine.rank || 0) >= (theirs.rank || 0)) { g.flags.ignoreStrikeLimit[o] = true; api.addRange(o, 1); }
      else g.flags.canUseStrike[o] = false;
    }},
    'sg_diaoshan_1': { timing: 'PHASE_START', fn: function (g, api, o, c) {
      if (c.pid !== o || g.phase !== 'play' || g.players[o].hand.length < 2) return;
      var victim = g.players.filter(function (p) { return !p.dead && p.id !== o; })
        .sort(function (a, b) { return a.hp - b.hp; })[0];
      if (!victim) return;
      api.discardFromHand(o, g.players[o].hand[0].card_id);
      api.damage(victim.id, 1, o, null, { damage_type: 'normal', by: 'skill:sg_diaoshan_1' });
    }},
    'sg_diaoshan_2': { timing: 'TURN_END', fn: function (g, api, o, c) { if (c.pid === o) api.draw(o, 1); }},
    'sg_dongzhuo_3': { timing: 'PHASE_END', fn: function (g, api, o, c) {
      if (c.pid !== o) return;
      var alive = g.players.filter(function (p) { return !p.dead; });
      var minHp = Math.min.apply(null, alive.map(function (p) { return p.hp; }));
      if (g.players[o].hp > minHp && g.players[o].maxHp > 1) {
        g.players[o].maxHp -= 1;
        if (g.players[o].hp > g.players[o].maxHp) g.players[o].hp = g.players[o].maxHp;
        api.ruleLog('MAX_HP_DOWN', { dst: o, by: 'skill:sg_dongzhuo_3' });
      }
    }},
    'sg_jiaxu_2': { timing: 'PHASE_START', fn: function (g, api, o, c) {
      if (c.pid !== o || g.phase !== 'play') return;
      g.players.filter(function (p) { return !p.dead && p.id !== o; }).forEach(function (p) {
        if (!p.hand.some(function (h) { return h.sub_type === 'strike'; })) {
          api.hpChange(p.id, -1, { by: 'skill:sg_jiaxu_2' });
        }
      });
    }},
    'sg_yanliangwenchou_1': { timing: 'PHASE_START', fn: function (g, api, o, c) {
      if (c.pid !== o || g.phase !== 'draw') return;
      g.flags.skippedDraw[o] = true;
      var jc = api.judge(o, 'sg_yanliangwenchou_1');
      if (jc && jc.effective) g.players[o].hand.push(jc.effective);
    }},
    'sg_menghuo_1': { timing: 'BECOME_TARGET', fn: function (g, api, o, c) {
      if (c.target === o && c.card_def && c.card_def.effect_id === 'EFF_NIGHTFALL') {
        c.intercept = true;
        api.draw(o, 1);
      }
    }},
    'sg_zhurong_1': { timing: 'BECOME_TARGET', fn: function (g, api, o, c) {
      if (c.target === o && c.card_def && c.card_def.effect_id === 'EFF_NIGHTFALL') {
        c.intercept = true;
        api.draw(o, 1);
      }
    }},
    'sg_menghuo_2': { timing: 'PHASE_START', fn: function (g, api, o, c) {
      if (c.pid !== o || g.phase !== 'draw' || g.players[o].hp >= g.players[o].maxHp) return;
      g.flags.skippedDraw[o] = true;
      var lost = g.players[o].maxHp - g.players[o].hp;
      var hearts = 0;
      for (var i = 0; i < lost && g.deck.length; i++) {
        var top = g.deck.shift();
        if (top && top.suit === 'heart') { g.players[o].hand.push(top); hearts++; }
        else if (top) g.discard.push(top);
      }
      if (hearts >= 2 && g.players[o].hp < g.players[o].maxHp) api.heal(o, 1);
    }},
    'sg_zhurong_2': { timing: 'AFTER_DAMAGE', fn: function (g, api, o, c) {
      if (c.source !== o || c.target === o || !c.card_def || c.card_def.sub_type !== 'strike') return;
      var t = g.players[c.target];
      if (t && t.hand.length && g.players[o].hand.length) {
        var a = g.players[o].hand.pop(), b = t.hand.pop();
        g.discard.push(a, b);
        if ((a.rank || 0) > (b.rank || 0)) t.hand.push(a); // 胜则获得对方一张手牌
      }
    }},
    'sg_zhangjiao_1': { timing: 'ON_RESPONSE', fn: function (g, api, o, c) {
      if (c.pid !== o || !c.card || defOf(c.card).sub_type !== 'dodge') return;
      if (g.deck.length < 2) return;
      var t = g.players.filter(function (p) { return !p.dead; })[0];
      if (!t) return;
      var jc = api.judge(t.id, 'sg_zhangjiao_1');
      var d = defOf(jc && jc.effective);
      if (d && d.suit === 'spade') api.damage(t.id, 2, o, null, { damage_type: 'thunder', by: 'skill:sg_zhangjiao_1' });
    }},
    'sg_pangde_2': { timing: 'ON_RESPONSE', fn: function (g, api, o, c) {
      if (c.pid !== o || !c.card || defOf(c.card).sub_type !== 'dodge' || c.target == null) return;
      var t = g.players[c.target];
      if (t && t.hand.length) api.discardFromHand(t.id, t.hand[0].card_id);
    }},
    // ===== v1.0.20 补全：未触发三国杀技能的现有条件内实现 =====
    'sg_dongzhuo_2': { timing: 'BECOME_TARGET', fn: function (g, api, o, c) {
      // 肉林：女性角色对董卓使用【开火】、或董卓对女性角色使用【开火】时，目标需连续使用两张【闪避】
      var FEMALE = { sg_diaochan: 1, sg_daqiao: 1, sg_xiaoqiao: 1, sg_sunshangxiang: 1, sg_huangyueying: 1, sg_zhenji: 1, sg_zhurong: 1 };
      if (!c.card_def || c.card_def.sub_type !== 'strike') return;
      var src = g.players[c.source], tgt = g.players[c.target];
      if (!src || !tgt) return;
      if (c.target === o && FEMALE[src.heroId]) g.flags.dodgeRequired[c.target] = 2;
      if (c.source === o && FEMALE[tgt.heroId]) g.flags.dodgeRequired[c.target] = 2;
    }},
    'sg_machao_2': { timing: 'BECOME_TARGET', fn: function (g, api, o, c) {
      // 铁骑：马超使用【开火】指定目标后判定，若为红色（红桃/方块）目标不能使用【闪避】
      if (!c.card_def || c.card_def.sub_type !== 'strike' || c.source !== o) return;
      var jc = api.judge(o, 'sg_machao_2');
      var d = defOf(jc && jc.effective);
      if (d && (d.color === 'red' || d.suit === 'heart' || d.suit === 'diamond')) g.flags.noDodge[c.target] = true;
    }},
    'sg_jiaxu_1': { timing: 'ON_DYING', fn: function (g, api, o, c) {
      // 完杀：你的回合内，只有你和濒死角色可以使用【药剂】自救
      if (g.current !== o || c.pid == null || c.pid === o) return;
      g.flags.wanshaTurn = g.flags.turnSerial || 0;
      g.flags.wanshaDying = c.pid;
    }}
  };
  Skills.SG40_HANDLERS = SG40_HANDLERS;

  function runSG40Natives(g, api, timing, ctx) {
    for (var i = 0; i < g.players.length; i++) {
      var p = g.players[i];
      if (p.dead) continue;
      var h = Core && Core.Data && Core.Data.heroById ? Core.Data.heroById[p.heroId] : null;
      if (!h || !h.skills) continue;
      for (var j = 0; j < h.skills.length; j++) {
        var sid = h.skills[j];
        var handler = SG40_HANDLERS[sid];
        if (!handler || handler.timing !== timing) continue;
        if (Core && Core.Data && Core.Data.isLordSkill && Core.Data.isLordSkill(sid)) {
          if (g.mode === 'duel' || p.role !== 'lord') continue;
        }
        var spec = Core && Core.Data.skillById[sid];
        if (spec && spec.effects && spec.effects.length) continue; // structured spec takes precedence
        try {
          api.ruleLog('SKILL_TRIGGER', { src: i, extra: sid, by: timing });
          if (!g.stats.sg40Fired) g.stats.sg40Fired = {};
          g.stats.sg40Fired[sid] = (g.stats.sg40Fired[sid] || 0) + 1; // GAME_START 早于订阅，计数器保底
          handler.fn(g, api, i, ctx);
        } catch (e) { /* never break game */ }
      }
    }
  }
  function runHandler(g, api, reg, entry, ctx, isPrimary) {
    if (g.gameOver || !g.players[entry.owner] || g.players[entry.owner].dead) return;
    var spec = entry.spec;
    // 主动技只能由玩家/AI 点选发动，禁止 PHASE_START 等时机自动消费其次数
    if (isPrimary && !ctx.manual && Core && Core.isManualSkill && Core.isManualSkill(spec)) return;
    var owner = entry.owner;
    // 回合开始 / 阶段开始属于当前回合角色的事件：非本人回合直接跳过（避免他人准备阶段误触发皮皮阶段入口技能）
    if ((entry.timing === 'TURN_START' || entry.timing === 'PHASE_START') &&
        ctx.pid != null && ctx.pid !== owner) return;
    // Lord skills require current identity = lord (never kingdom inference; mode_spec 4.4).
    if (Core && Core.Data && Core.Data.isLordSkill && Core.Data.isLordSkill(spec.skill_id)) {
      if (g.mode === 'duel' || g.players[owner].role !== 'lord') return;
    }
    // Transmitted elemental damage must not re-trigger attacker's dealing-damage skills (bug #15).
    if (ctx.is_transmitted && ctx.source === owner &&
        (entry.timing === 'BEFORE_DAMAGE' || entry.timing === 'ON_DAMAGE' || entry.timing === 'AFTER_DAMAGE')) return;
    if (g._skillDepth > MAX_DEPTH) return;
    if (ctx.manual && ctx.skill_id && spec.skill_id !== ctx.skill_id) return;
    if (g.flags.disabledSkills && g.flags.disabledSkills[owner] &&
        g.flags.disabledSkills[owner][spec.skill_id]) return;
    var domain = spec.limit_domain || LIMIT.LIMIT_NONE;
    var maxUses = spec.limit_count != null ? Number(spec.limit_count) : 1;
    if (!isPrimary && domain === LIMIT.PER_GAME && g.players[owner].flags['ultimate.' + spec.skill_id]) return;
    // 手动发动时次数已由 core.step 的 consumeLimit 消费，此处不再重复拦截
    if (!(ctx.manual && ctx.skill_id === spec.skill_id) && !api.canUseLimited(owner, spec.skill_id, domain)) return;

    var ctxTargets = Array.isArray(ctx.targets) ? ctx.targets.slice() : null;
    // Stage-entry skills whose effects act on another role (TGT / ALL_OTHER) fall back
    // to the first alive other, not the owner, so the body does not default to self.
    var effText = JSON.stringify(spec.effects || []);
    var needsOtherTarget = /\bTGT\b/.test(effText) || /ALL_OTHER/.test(effText);
    var fallbackTarget = owner;
    if (needsOtherTarget) {
      for (var fi = 0; fi < g.players.length; fi++) {
        if (fi !== owner && g.players[fi] && !g.players[fi].dead) { fallbackTarget = fi; break; }
      }
    }
    var defaultTarget = ctx.target != null ? ctx.target :
      (ctxTargets && ctxTargets.length ? ctxTargets[0] : fallbackTarget);
    // 体力变化事件的「发动者」是体力发生变化的角色本身，而不是来源
    var hpEvent = entry.timing === 'BEFORE_HP_CHANGE' || entry.timing === 'ON_HP_CHANGE';
    // v1.0.20：回合/阶段类事件（TURN_START/TURN_END/PHASE_START/DRAW_PHASE/PLAY_PHASE）的「行动者」是当前回合角色，
    // 不再回退为技能拥有者（否则「其回合开始时受到伤害」类钩子只能打到技能拥有者自己）
    var turnEvent = entry.timing === 'TURN_START' || entry.timing === 'TURN_END' || entry.timing === 'PHASE_START' ||
      entry.timing === 'DRAW_PHASE' || entry.timing === 'PLAY_PHASE';
    var actorId = ctx.actor != null ? ctx.actor :
      (hpEvent && ctx.pid != null ? ctx.pid :
        (turnEvent && ctx.pid != null ? ctx.pid : (ctx.source != null ? ctx.source : owner)));
    var localCtx = Object.assign({}, ctx, {
      self: owner, skill_id: spec.skill_id, timing: entry.timing,
      actor: actorId,
      target: defaultTarget,
      targets: ctxTargets,
      source: ctx.source != null ? ctx.source : owner,
      amount: ctx.amount != null ? ctx.amount : 0,
      damage_type: ctx.damage_type || 'normal',
      card: ctx.card || null,
      branch_active: false,
      choice: null
    });
    // 条件统一用规范化后的 localCtx 求值（hp 事件的 actor/pid 等字段只有规范化后才有）
    if (isPrimary && !evalCond(spec.condition, g, api, owner, localCtx)) return;
    // 效果在 localCtx 上改写的瞬时字段（防止伤害/防止回复/伤害数值/取消牌）必须回写到引擎事件 ctx，
    // 否则 EFF_PREVENT_DAMAGE、EFF_STEAL_HEAL 等只会改到副本，原事件照常生效。
    function syncCtxBack() {
      if (localCtx.prevent === true && ctx.prevent !== true) ctx.prevent = true;
      if (localCtx.delta !== ctx.delta && ctx.delta !== undefined) ctx.delta = localCtx.delta;
      if (ctx.amount !== undefined && localCtx.amount !== ctx.amount) ctx.amount = localCtx.amount;
      if (ctx.damage_type !== undefined && localCtx.damage_type !== ctx.damage_type) ctx.damage_type = localCtx.damage_type;
      if (localCtx.cancelled === true && ctx.cancelled !== true) ctx.cancelled = true;
      if (localCtx.intercept === true && ctx.intercept !== true) ctx.intercept = true;
      if (localCtx.force_damage === true && ctx.force_damage !== true) ctx.force_damage = true;
    }
    // 管线 E（固定阶段入口）：进入阶段时自动开启流程，先询问是否发动（可选技）
    function execPrimaryBody(skipEffects) {
      if (!payCost(g, api, owner, spec, localCtx)) return;
      api.consumeLimit(owner, spec.skill_id, domain);
      markSkillUsed(g, owner, spec.skill_id);
      if (entry.timing !== 'GAME_START' && api.emit) {
        api.emit('skillTrigger', {
          pid: owner, skill_id: spec.skill_id, name: api.skillText(spec.skill_id),
          type: (spec.type === 'locked' || spec.type === 'awakening' || spec.type === 'ultimate') ? spec.type : 'normal',
          timing: entry.timing
        });
      }
      reg.inBranch = false;
      g._skillDepth = (g._skillDepth || 0) + 1;
      try {
        if (!skipEffects) {
          (spec.effects || []).forEach(function (expr) {
            if (String(expr).indexOf('EFF_REGISTER_HOOK:') === 0) return; // installed once
            execExpr(expr, g, api, owner, localCtx, reg);
          });
        }
        syncCtxBack();
        reg.stats.executed++;
        if (spec.type === 'awakening') {
          g.players[owner].flags['awakened.' + spec.skill_id] = true;
          g.players[owner].flags['ultimate.' + spec.skill_id] = true;
        }
        api.emit('skill', { pid: owner, skill_id: spec.skill_id, trigger: entry.timing,
                            name: api.skillText(spec.skill_id) });
        api.ruleLog('SKILL_TRIGGER', { src: owner, extra: spec.skill_id, by: entry.timing });
        // GAME_START 早于对局外的 ruleLog 订阅（试玩统计），用内部计数器保底
        if (entry.timing === 'GAME_START') {
          g.stats.origFired = g.stats.origFired || {};
          g.stats.origFired[spec.skill_id] = (g.stats.origFired[spec.skill_id] || 0) + 1;
        }
      } catch (e) {
        degrade(reg, spec.skill_id, e.message);
      } finally {
        g._skillDepth--;
      }
    }
    if (isPrimary && !ctx.manual && Core && Core.isStageEntrySkill && Core.isStageEntrySkill(spec)) {
      var eName = api.skillText ? api.skillText(spec.skill_id) : spec.skill_id;
      api.promptChoice(owner, [
        { key: 'stage_yes', textKey: 'stage.yes', params: { skill: eName } },
        { key: 'stage_no', textKey: 'stage.no' }
      ], { key: 'stage.ask', params: { skill: eName } }, function (choice) {
        if (isDeclineChoice(choice)) return;
        if (spec.flow && spec.flow.type === 'judge_loop') {
          // 循环判定流程（如「赌运」）：效果由 runJudgeLoopFlow 逐次驱动，跳过线性 effects
          execPrimaryBody(true);
          runJudgeLoopFlow(g, api, spec, owner);
        } else {
          execPrimaryBody();
        }
      });
      return;
    }
    if (isPrimary && !ctx.manual && Core && Core.isManualSkill && Core.isManualSkill(spec)) return;
    if (!isPrimary) {
      var parts = String(entry.expr || '').split(':');
      if (parts[0] === 'EFF_WHEN') {
        var cond = parts[1];
        var body = parts.slice(2).join(':');
        if (!evalCond(cond, g, api, owner, localCtx)) return;
        g._skillDepth = (g._skillDepth || 0) + 1;
        try { execExpr(body, g, api, owner, localCtx, reg); }
        catch (e) { degrade(reg, spec.skill_id, e.message); }
        finally { g._skillDepth--; }
        return;
      }
      // v1.0.20：hook 体不一定是 EFF_WHEN（如 EFF_TOGGLE_FORM、EFF_REMOVE_MARKER、EFF_ENV_ROLL），
      // 此前非 EFF_WHEN 的 hook 体被跳过 → 黑暗与正义形态切换、吟唱清空等 hook 从未生效
      g._skillDepth = (g._skillDepth || 0) + 1;
      try {
        reg.inBranch = false;
        execExpr(entry.expr, g, api, owner, localCtx, reg);
        syncCtxBack();
      } catch (e) { degrade(reg, spec.skill_id, e.message); }
      finally { g._skillDepth--; }
      return;
    }
    if (!payCost(g, api, owner, spec, localCtx)) return;
    if (isPrimary) {
      // 手动发动时次数已由 core.step 的 consumeLimit 消费，不能二次计数（否则每回合限一次会被当成用两次）
      if (!(ctx.manual && ctx.skill_id === spec.skill_id)) api.consumeLimit(owner, spec.skill_id, domain);
      markSkillUsed(g, owner, spec.skill_id);
      if (entry.timing !== 'GAME_START' && api.emit) {
        api.emit('skillTrigger', {
          pid: owner, skill_id: spec.skill_id, name: api.skillText(spec.skill_id),
          type: (spec.type === 'locked' || spec.type === 'awakening' || spec.type === 'ultimate') ? spec.type : 'normal',
          timing: entry.timing
        });
      }
    }
    reg.inBranch = false;
    g._skillDepth = (g._skillDepth || 0) + 1;
    try {
      (spec.effects || []).forEach(function (expr) {
        if (isPrimary && String(expr).indexOf('EFF_REGISTER_HOOK:') === 0) return; // installed once
        if (!isPrimary && String(expr).indexOf('EFF_REGISTER_HOOK:') === 0) return;
        // Only hook-bearing / guarded lines are valid on extra triggers.
        if (!isPrimary && String(expr).indexOf('EFF_WHEN:') !== 0) return;
        execExpr(expr, g, api, owner, localCtx, reg);
      });
      syncCtxBack();
      reg.stats.executed++;
      if (spec.type === 'awakening') {
        g.players[owner].flags['awakened.' + spec.skill_id] = true;
        g.players[owner].flags['ultimate.' + spec.skill_id] = true;
      }
      api.emit('skill', { pid: owner, skill_id: spec.skill_id, trigger: entry.timing,
                          name: api.skillText(spec.skill_id) });
      api.ruleLog('SKILL_TRIGGER', { src: owner, extra: spec.skill_id, by: entry.timing });
      if (entry.timing === 'GAME_START') {
        g.stats.origFired = g.stats.origFired || {};
        g.stats.origFired[spec.skill_id] = (g.stats.origFired[spec.skill_id] || 0) + 1;
      }
    } catch (e) {
      degrade(reg, spec.skill_id, e.message);
    } finally {
      g._skillDepth--;
    }
  }
  // 记录技能已发动：everUsedSkills 供条件 used(skill_id) 判定（跨回合持久），usedSkills 为本回合视图
  function markSkillUsed(g, owner, sid) {
    if (!sid) return;
    g.flags.everUsedSkills = g.flags.everUsedSkills || {};
    g.flags.everUsedSkills[owner] = g.flags.everUsedSkills[owner] || {};
    g.flags.everUsedSkills[owner][sid] = true;
    g.flags.usedSkills = g.flags.usedSkills || {};
    g.flags.usedSkills[owner] = g.flags.usedSkills[owner] || {};
    g.flags.usedSkills[owner][sid] = true;
    g.flags.lastSkillTurn = g.flags.lastSkillTurn || {};
    g.flags.lastSkillTurn[owner] = g.flags.lastSkillTurn[owner] || {};
    var tc = g.flags.turnCount && g.flags.turnCount[owner] != null ? g.flags.turnCount[owner] : (g.flags.turnSerial || 0);
    g.flags.lastSkillTurn[owner][sid] = tc;
  }
  function payCost(g, api, owner, spec, ctx) {
    var cost = String(spec.cost || 'none');
    if (cost === 'none') return true;
    var optional = cost.indexOf('opt:') === 0;
    if (optional) cost = cost.slice(4); // headless mode: optional costs are skipped
    var parts = cost.split(':');
    var p = g.players[owner];
    switch (parts[0]) {
      case 'discard_hand': {
        var n = num(parts[1], 1);
        if (p.hand.length < n) return false;
        // 玩家在 UI 里勾选过要弃的牌则按选择弃置，否则弃手牌最左 N 张
        var picked = ctx && ctx.choose && ctx.choose.cards && ctx.choose.cards.length ? ctx.choose.cards : null;
        var done = 0;
        if (picked) {
          for (var w = 0; w < picked.length && done < n; w++) {
            var wantCard = p.hand.filter(function (c) { return c.card_id === picked[w]; })[0];
            if (wantCard) { api.discardFromHand(owner, wantCard.card_id); done++; }
          }
        }
        for (var i = done; i < n && p.hand.length; i++) api.discardFromHand(owner, p.hand[0].card_id);
        return true;
      }
      case 'discard_any': {
        var n2 = num(parts[1], 1);
        if (p.hand.length < n2) return false;
        for (var j = 0; j < n2; j++) api.discardFromHand(owner, p.hand[0].card_id);
        return true;
      }
      case 'discard_all_hand':
      case 'lose_all_hand':
        p.hand.slice().forEach(function (c) { api.discardFromHand(owner, c.card_id); });
        return true;
      case 'max_hp':
        p.maxHp = Math.max(1, p.maxHp + num(parts[1], -1));
        p.hp = Math.min(p.hp, p.maxHp);
        return true;
      case 'remove_marker': {
        var mk = parts[1], want = parts[2];
        // 复合标记代价（如 建造 的 WOOD_OR_STONE）：任选其一移去
        if (mk.indexOf('_OR_') > 0) {
          var cands = mk.split('_OR_');
          for (var ci = 0; ci < cands.length; ci++) {
            if (markerCount(p, cands[ci]) > 0) {
              addMarkerValue(p, cands[ci], -1);
              if (markerCount(p, cands[ci]) <= 0) delete p.markers[cands[ci]];
              return true;
            }
          }
          return false;
        }
        if (want === 'ANY') {
          var keys = Object.keys(p.markers).filter(function (k) { return k.indexOf(mk) >= 0; });
          if (!keys.length) return false;
          delete p.markers[keys[0]];
          return true;
        }
        var cnt = num(want, 1);
        if (markerCount(p, mk) < cnt) return false;
        addMarkerValue(p, mk, -cnt);
        return true;
      }
      case 'remove_marker_actor': {
        // v1.0.20：代价标记在被触发的「行动者」身上而非技能拥有者（如蛰咬：移去出【开火】者身上的“蛊”）
        var mkA = parts[1];
        var holder = (ctx && ctx.actor != null) ? ctx.actor : owner;
        var hp = g.players[holder];
        var cntA = num(parts[2], 1);
        if (!hp || markerCount(hp, mkA) < cntA) return false;
        addMarkerValue(hp, mkA, -cntA);
        if (markerCount(hp, mkA) <= 0) delete hp.markers[mkA];
        return true;
      }
      case 'skip_play_phase':
        g.flags.skippedPlay[owner] = true;
        return true;
      case 'judge':
        api.judge(owner, spec.skill_id);
        return true;
      case 'give_equip': {
        // 交出装备的「代价校验」：只校验装备区有牌，实际交给谁由效果 EFF_GIVE_CARD 决定
        // （此前在此直接转给 nextAlive 再被效果转给目标，等于白送一件装备且目标错位）
        for (var k in p.equip) { if (p.equip[k]) return true; }
        return false;
      }
      case 'play_card_from_hand':
      case 'use_card_as':
      case 'pile_duel':
      case 'declare_identity':
      case 'declare_x':
        return true; // interactive costs degrade to no-cost in headless mode
      default:
        return true;
    }
  }
  function degrade(reg, sid, reason) {
    reg.stats.degraded++;
    reg.stats.degraded_ids[sid] = reason;
  }

  // 管线 E 询问选项判定：玩家点「跳过/见好就收」或 AI 选 stage_no/gamble_stop 都算放弃
  function choiceKeyOf(choice) {
    if (choice == null) return '';
    if (typeof choice === 'object') return String(choice.key || choice.textKey || choice.template || '');
    return String(choice);
  }
  function isDeclineChoice(choice) {
    var k = choiceKeyOf(choice);
    return k === 'stage_no' || k === 'gamble_stop' || k.indexOf('跳过') >= 0 || k.indexOf('收') >= 0;
  }

  // 管线 E 的循环判定流程（数据驱动：spec.flow = { type:'judge_loop', ... }）
  // 循环体：判定 → 红色：获得判定牌并摸牌 → 询问是否继续 → 继续则回到判定；
  //         黑色：失去体力（不是伤害）→ 本次流程结束。
  function runJudgeLoopFlow(g, api, spec, owner) {
    var flow = spec.flow || {};
    var maxIter = Math.max(1, num(flow.max, 12));
    var onRed = flow.onRed || {};
    var onBlack = flow.onBlack || {};
    var iter = 0;
    function aliveOwner() {
      return !g.gameOver && g.players[owner] && !g.players[owner].dead;
    }
    function stepOnce() {
      if (iter >= maxIter || !aliveOwner()) return;
      iter++;
      var jc = api.judge(owner, spec.skill_id);
      if (!jc || !jc.effective) return;
      var suit = jc.effective.suit;
      var red = suit === 'heart' || suit === 'diamond';
      if (red) {
        if (onRed.gainJudgeCard && jc.revealed && api.takeJudgeCard) api.takeJudgeCard(owner, jc.revealed);
        if (onRed.draw) api.draw(owner, num(onRed.draw, 1));
        if (onRed.askContinue && iter < maxIter && aliveOwner()) {
          var sname = api.skillText ? api.skillText(spec.skill_id) : spec.skill_id;
          api.promptChoice(owner, [
            { key: 'gamble_continue', textKey: 'gamble.continue' },
            { key: 'gamble_stop', textKey: 'gamble.stop' }
          ], { key: 'gamble.ask', params: { skill: sname } }, function (choice) {
            if (isDeclineChoice(choice)) return;
            stepOnce();
          });
          return;
        }
        stepOnce();
        return;
      }
      var lose = num(onBlack.loseHp, 1);
      if (lose > 0) {
        api.hpChange(owner, -lose, { reason: 'lose_hp', by: 'skill:' + spec.skill_id });
        if (g.players[owner].hp <= 0 && !g.players[owner].dead) api.kill(owner, owner);
      }
    }
    stepOnce();
  }
  Skills.runJudgeLoopFlow = runJudgeLoopFlow;

  // -------------------------------------------------------------------------
  // Control primitives (colon split only first N fields)
  // -------------------------------------------------------------------------
  function processDelays(g, api, reg, timing, ctx) {
    if (!reg.delays.length) return;
    var remain = [];
    for (var i = 0; i < reg.delays.length; i++) {
      var d = reg.delays[i];
      var fire = (d.when === timing) ||
                 (d.when === 'THIS_TURN_END' && timing === 'TURN_END') ||
                 (d.when === 'UNTIL_NEXT_TURN_END' && timing === 'TURN_END') ||
                 (/^\d+$/.test(String(d.when)) && timing === 'TURN_START' && g.round >= d.dueRound);
      if (fire) {
        g._skillDepth = (g._skillDepth || 0) + 1;
        try { execExpr(d.expr, g, api, d.owner, { self: d.owner, target: d.owner, source: d.owner }, reg); }
        catch (e) { degrade(reg, d.skill_id, e.message); }
        finally { g._skillDepth--; }
      } else remain.push(d);
    }
    reg.delays = remain;
  }
  function execExpr(expr, g, api, owner, ctx, reg) {
    if (!expr || g.gameOver) return;
    expr = String(expr).trim();
    var parts = expr.split(':');
    var op = parts[0];
    if (op === 'EFF_WHEN') {
      var cond = parts[1];
      var body = parts.slice(2).join(':');
      return evalCond(cond, g, api, owner, ctx) ? execExpr(body, g, api, owner, ctx, reg) : false;
    }
    if (op === 'EFF_REGISTER_HOOK') {
      installHook(reg, owner, { skill_id: ctx.skill_id }, expr);
      return true;
    }
    if (op === 'EFF_UNREGISTER_HOOK') {
      unregisterHook(reg, owner, parts[1]);
      return true;
    }
    if (op === 'EFF_DELAY') {
      var when = parts[1], body2 = parts.slice(2).join(':');
      reg.delays.push({ owner: owner, when: when, expr: body2,
                        dueRound: g.round + num(when, 1), skill_id: ctx.skill_id });
      return true;
    }
    if (op === 'EFF_SEQ') {
      // Atomic sequence: run sub-effects in order within the same trigger; sub-effects may
      // still contain colons, separated by '|'.
  parts.slice(1).join(':').split('|').forEach(function (sub) {
        if (sub && String(sub).trim()) execExpr(String(sub).trim(), g, api, owner, ctx, reg);
      });
      return true;
    }
    if (op === 'EFF_BRANCH') {
      ctx.branch_active = evalCond(parts.slice(2).join(':'), g, api, owner, ctx);
      ctx.branch_tag = parts[1];
      reg.inBranch = true;
      return true;
    }
    if (op === 'EFF_BRANCH_END') { ctx.branch_active = false; reg.inBranch = false; return true; }
    if (reg && reg.inBranch && !ctx.branch_active) return true;
    var fn = EFFECTS[op];
    if (!fn) { degrade(reg, ctx.skill_id, 'unmapped:' + op); return false; }
    return fn(parts, g, api, owner, ctx, reg);
  }
  Skills.execExpr = execExpr;

  // 区域间移动牌（获得/交出/窃取）：支持 HAND / EQUIP / ANY
  function moveZoneCards(nTok, zoneTok, g, api, owner, ctx, from, to) {
    var n = num(nTok, 1);
    var fp = g.players[from], tp = g.players[to];
    if (!fp || !tp || from === to) return false;
    var zone = String(zoneTok || 'HAND');
    var moved = 0, k;
    function lost(c, z) {
      // 被拿走牌的角色会失去牌：发出 ON_CARD_LOST（带来源技能），供「反抗」等技能响应
      if (api.trigger) {
        try {
          api.trigger(TIMING.ON_CARD_LOST, {
            pid: from, card: c, zone: z, from: from, source: from,
            actor: from, by: 'skill:' + (ctx && ctx.skill_id || ''), source_skill: ctx && ctx.skill_id
          });
        } catch (e) {}
      }
    }
    if (zone === 'EQUIP' || zone === 'ANY') {
      for (k in fp.equip) {
        if (moved >= n) break;
        if (fp.equip[k]) {
          var eq = fp.equip[k];
          fp.equip[k] = null;
          tp.hand.push(eq);
          if (api.invalidateDistance) api.invalidateDistance();
          if (api.ruleLog) api.ruleLog('TAKE_CARD', { src: to, dst: from, by: 'card:' + eq.card_id });
          moved++;
          lost(eq, 'equip:' + k);
        }
      }
    }
    if (moved < n && (zone === 'HAND' || zone === 'ANY')) {
      while (moved < n && fp.hand.length) {
        var c = fp.hand.pop();
        tp.hand.push(c);
        if (api.ruleLog) api.ruleLog('TAKE_CARD', { src: to, dst: from, by: 'card:' + c.card_id });
        moved++;
        lost(c, 'hand');
      }
    }
    return true;
  }

  // -------------------------------------------------------------------------
  // Primitive interpreters (78 EFF_* from primitive_glossary)
  // -------------------------------------------------------------------------
  var EFFECTS = {
    EFF_CHOICE: function (p, g, api, owner, ctx) {
      // 玩家在 UI 里选过选项（ctx.choose.option）则用玩家选择；AI/缺省时取第一个选项
      var opts = (p[1] || '').split('|').filter(Boolean);
      var chosen = null;
      var ch = ctx && ctx.choose;
      if (ch && typeof ch === 'object' && ch.option != null) chosen = String(ch.option);
      else if (typeof ch === 'string' && ch) chosen = ch;
      if (chosen != null) {
        var hit = opts.filter(function (o) { return o.toLowerCase() === chosen.toLowerCase(); })[0];
        chosen = hit || opts[0] || chosen;
      } else {
        // 未指定（AI/托管）：优先选本技能尚未用过的选项（如驯兽的鹰/蛇/象、悖论的七种悖论）
        var sid0 = ctx.skill_id || 'global';
        var usedSet0 = (g.flags.optionSets && g.flags.optionSets[sid0]) || {};
        chosen = opts.filter(function (o) { return !usedSet0[String(o).toLowerCase()]; })[0] || opts[0] || '';
      }
      ctx.choice = chosen;
      ctx.chosen = chosen;
      if (chosen) {
        var sid = ctx.skill_id || 'global';
        g.flags.optionSets = g.flags.optionSets || {};
        g.flags.optionSets[sid] = g.flags.optionSets[sid] || {};
        g.flags.optionSets[sid][String(chosen).toLowerCase()] = true;
        g.flags.choiceSeq = g.flags.choiceSeq || {};
        g.flags.choiceSeq[sid] = g.flags.choiceSeq[sid] || [];
        g.flags.choiceSeq[sid].push(String(chosen).toLowerCase());
        if (g.flags.choiceSeq[sid].length > 8) g.flags.choiceSeq[sid].shift();
      }
      return true;
    },
    EFF_DRAW: function (p, g, api, owner, ctx) {
      var n = num(p[1], 1);
      forEachTarget(p[2] || 'SELF', g, api, owner, ctx, function (id) { api.draw(id, n); });
      return true;
    },
    EFF_DRAW_MOD: function (p, g, api, owner, ctx) {
      // 摸牌阶段额外摸牌（戏法）：登记给拥有者，下次摸牌阶段一次性消费
      g.flags.drawBonus = g.flags.drawBonus || {};
      g.flags.drawBonus[owner] = (g.flags.drawBonus[owner] || 0) + num(p[1], 0);
      return true;
    },
    EFF_DRAW_TO: function (p, g, api, owner, ctx) {
      var target = num(p[1], 1), cap = num(p[3], 10);
      forEachTarget(p[2] || 'SELF', g, api, owner, ctx, function (id) {
        var n = Math.min(cap, Math.max(0, target - g.players[id].hand.length));
        if (n > 0) api.draw(id, n);
      });
      return true;
    },
    EFF_DISCARD: function (p, g, api, owner, ctx) {
      var n = num(p[1], 1);
      forEachTarget(p[2] || 'SELF', g, api, owner, ctx, function (id) {
        var pl = g.players[id];
        var zone = p[3] || 'HAND';
        for (var i = 0; i < n && pl.hand.length; i++) api.discardFromHand(id, pl.hand[0].card_id);
      });
      return true;
    },
    EFF_DISCARD_ALL: function (p, g, api, owner, ctx) {
      forEachTarget(p[1] || 'SELF', g, api, owner, ctx, function (id) {
        g.players[id].hand.slice().forEach(function (c) { api.discardFromHand(id, c.card_id); });
      });
      return true;
    },
    EFF_RETRIB_DISCARD: function (p, g, api, owner, ctx) {
      // Navy justice: the last player who damaged the owner discards one hand card at turn end
      var src = g.flags.lastSrcByTarget && g.flags.lastSrcByTarget[owner];
      if (src == null || Number(src) === Number(owner)) return true;
      var sp = g.players[src];
      if (!sp || sp.dead) return true;
      if (sp.hand.length) api.discardFromHand(src, sp.hand[0].card_id);
      delete g.flags.lastSrcByTarget[owner];
      return true;
    },
    EFF_SHOW_HAND: function (p, g, api, owner, ctx) {
      var shownAll = [];
      forEachTarget(p[2] || 'SELF', g, api, owner, ctx, function (id) {
        var cards = api.showHand(owner, id) || [];
        cards.forEach(function (c) { shownAll.push(c); });
        api.emit('showHand', { pid: owner, target: id, cards: cards });
      });
      var hasEquip = shownAll.some(function (c) { var d = api.defOf(c); return !!d && d.category === 'equip'; });
      ctx.shownHasEquip = hasEquip;
      ctx.shownChecked = true;
      return true;
    },
    EFF_VIEW_HAND: function (p, g, api, owner, ctx) {
      var id = resolveWho(p[1], g, api, owner, ctx);
      if (!g.players[id].flags.IMMUNE_VIEW_HAND) api.showHand(owner, id);
      return true;
    },
    EFF_IMMUNE_VIEW_HAND: function (p, g, api, owner, ctx) {
      forEachTarget(p[1] || 'SELF', g, api, owner, ctx, function (id) {
        api.addMarker(g.players[id], 'IMMUNE_VIEW_HAND', true);
      });
      return true;
    },
    EFF_TAKE_CARD: function (p, g, api, owner, ctx) {
      // 格式：EFF_TAKE_CARD:<张数>:<获得者>:<失去者>:<区域>（如 EFF_TAKE_CARD:1:SELF:TGT:HAND = 自己获得目标一张手牌）
      var to = resolveWho(p[2], g, api, owner, ctx);
      var from = resolveWho(p[3], g, api, owner, ctx);
      return moveZoneCards(p[1], p[4], g, api, owner, ctx, from, to);
    },
    EFF_GIVE_CARD: function (p, g, api, owner, ctx) {
      // 格式：EFF_GIVE_CARD:<张数>:<交给者>:<接收者>:<区域>（如 EFF_GIVE_CARD:1:SELF:TGT:EQUIP = 自己把装备交给目标）
      var from = resolveWho(p[2], g, api, owner, ctx);
      var to = resolveWho(p[3], g, api, owner, ctx);
      return moveZoneCards(p[1], p[4], g, api, owner, ctx, from, to);
    },
    EFF_PLACE_CARD: function (p, g, api, owner, ctx) {
      // 格式：EFF_PLACE_CARD:<fromZone>:<toZone>:<who>:<marker>[:MAX_n]（如 HAND:HERO:SELF:CLUE -> 自己获得1枚 CLUE 标记）
      var dst = resolveWho(p[3] || 'SELF', g, api, owner, ctx);
      var mk = p[4] || p[3];
      var maxTok = p[5];
      var max = 99;
      if (maxTok) {
        var mmx = /^MAX_(\d+)$/.exec(maxTok);
        max = mmx ? Number(mmx[1]) : num(maxTok, 99);
      }
      if (g.players[dst] && mk) {
        var cur = markerCount(g.players[dst], mk);
        if (cur < max) {
          api.addMarker(g.players[dst], mk, cur + 1);
          ctx.placed_marker = mk;
          if (api.ruleLog) api.ruleLog('PLACE_MARKER', { src: owner, dst: dst, value: 1, extra: mk });
        }
      }
      return true;
    },
    EFF_REVEAL_TOP: function (p, g, api, owner, ctx) {
      var n = num(p[1], 1), dst = resolveWho(p[3], g, api, owner, ctx);
      for (var i = 0; i < n; i++) { var c = api.drawOne(null, true); if (c) g.discard.push(c); }
      if (g.players[dst]) api.addMarker(g.players[dst], p[4] || 'REVEALED', n);
      return true;
    },
    EFF_DECK_REORDER: function (p, g, api, owner, ctx) {
      // EFF_DECK_REORDER:<n 张顶牌>:<取走张数>：查看牌堆顶 n 张，取走 m 张，其余置底
      // v1.0.20：此前是空实现（地卜整天丢光手牌却零收益）
      var n = num(p[1], 7), take = num(p[2], 2);
      var pl = g.players[owner];
      if (!pl || pl.dead || !g.deck.length) return true;
      var top = g.deck.splice(0, Math.min(n, g.deck.length));
      var got = 0;
      while (got < take && top.length) {
        var c = top.shift();
        pl.hand.push(c);
        if (api.ruleLog) api.ruleLog('GAIN_CARD', { src: owner, dst: owner, by: 'deck:' + c.card_id });
        got++;
      }
      while (top.length) g.deck.push(top.shift());
      return true;
    },
    EFF_USE_AS: function (p, g, api, owner, ctx) {
      var key = p[1];
      // 兼容两种写法：EFF_USE_AS:<key>:<n>:<who> 与 EFF_USE_AS:<key>:<who>（省略 n，默认 1）
      var nTok = p[2], whoTok = p[3];
      var WHO_RE = /^SELF|TGT|ACTOR|PARTNER|ALL_OTHER|SRC|OTHER$/;
      if (whoTok == null && nTok && WHO_RE.test(nTok)) { whoTok = nTok; nTok = '1'; }
      var pHand = g.players[owner].hand;
      if (!pHand || !pHand.length) return true;

      // 目标列表：ALL_OTHER → 全体存活他人；SELF 表示“自己转化”，开火/决斗目标取技能选定目标；其余解析单人
      function listTargets() {
        if (whoTok === 'ALL_OTHER') {
          var out = [];
          for (var i = 0; i < g.players.length; i++) if (i !== owner && g.players[i] && !g.players[i].dead) out.push(i);
          return out;
        }
        var t;
        if (whoTok === 'SELF') {
          t = (ctx.targets && ctx.targets[0] != null) ? ctx.targets[0] :
            (g.players.some(function (x, i) { return i !== owner && !x.dead; }) ? null : owner);
          if (t == null) { for (var k = 0; k < g.players.length; k++) if (k !== owner && !g.players[k].dead) { t = k; break; } }
        } else {
          t = whoTok ? resolveWho(whoTok, g, api, owner, ctx) : owner;
        }
        return (t != null && g.players[t] && !g.players[t].dead) ? [t] : [];
      }
      var targets = listTargets();

      // 素材手牌：优先 UI 勾选的牌，否则取最左一张；消耗进弃牌堆
      var picked = ctx && ctx.choose && ctx.choose.cards && ctx.choose.cards[0];
      var mat = picked ? pHand.filter(function (c) { return c.card_id === picked; })[0] : pHand[0];
      if (!mat) return true;
      var baseDef = Core.Data.cardByKey[key] || Core.Data.cardByKey['strike'];
      var matDef = api.defOf(mat) || {};
      var synth = {
        card_id: '__useas_' + ((g._useasSeq = (g._useasSeq || 0) + 1)),
        key: baseDef && baseDef.key, name_key: baseDef && baseDef.name_key,
        suit: matDef.suit, color: matDef.color, rank: matDef.rank, rank_label: matDef.rank_label,
        virtual: true, converted: true
      };
      // 后续 RANK_A / RANK_FACE / suit 分支从 ctx.card 读取素材牌属性
      ctx.card = synth; ctx.card_def = baseDef; ctx.def = baseDef;

      if (key === 'heal') {
        var n = num(nTok, 1);
        targets.forEach(function (t) { api.heal(t, n); });
        api.removeHandCard(owner, mat.card_id); g.discard.push(mat);
        api.ruleLog('USE_AS', { src: owner, dst: targets[0], by: 'key:' + key });
        return true;
      }

      if (key === 'equip') {
        // 素材本身就是装备牌：在自己手牌里找一张装备直接装备
        var eqCard = pHand.filter(function (c) { var d = api.defOf(c); return d && d.category === 'equip'; })[0];
        if (eqCard) {
          g.players[owner].hand.splice(pHand.indexOf(eqCard), 1);
          api.equip(owner, eqCard);
          api.ruleLog('USE_AS', { src: owner, by: 'key:' + key });
        }
        return true;
      }

      // strike / duel：消耗素材，合成对应牌后走 Cards.use 真实结算
      api.removeHandCard(owner, mat.card_id); g.discard.push(mat);
      if (key === 'strike') {
        // 本次合成开火豁免次数/距离：仅作用于这一次，结算前后快照恢复，不计入普通开火计数
        var snapLimit = g.flags.ignoreStrikeLimit[owner];
        var snapDist = g.flags.ignoreDistance[owner];
        var snapUsed = g.flags.strikeUsed[owner] || 0;
        g.flags.ignoreStrikeLimit[owner] = true;
        g.flags.ignoreDistance[owner] = true;
        targets.forEach(function (t) {
          if (g.players[t] && !g.players[t].dead && QBS.Cards) QBS.Cards.use(g, api, synth, owner, [t], { useAs: true });
        });
        g.flags.strikeUsed[owner] = snapUsed; // 合成开火不占用普通开火次数
        g.flags.ignoreStrikeLimit[owner] = snapLimit;
        g.flags.ignoreDistance[owner] = snapDist;
      } else {
        targets.forEach(function (t) {
          if (g.players[t] && !g.players[t].dead && QBS.Cards) QBS.Cards.use(g, api, synth, owner, [t], { useAs: true });
        });
      }
      api.ruleLog('USE_AS', { src: owner, dst: targets[0], by: 'key:' + key });
      return true;
    },
    EFF_FORCE_USE: function (p, g, api, owner, ctx) {
      var key = p[1], tgt = resolveWho(p[2], g, api, owner, ctx);
      if (key === 'strike' && g.players[tgt] && QBS.Cards) {
        var sc = null;
        var h = g.players[tgt].hand;
        for (var i = 0; i < h.length; i++) {
          if (QBS.Cards.isStrike(api.defOf(h[i]))) { sc = h[i]; break; }
        }
        if (!sc && p[3] === 'SELF_IF_NO_TARGET') tgt = owner;
        if (sc) {
          api.removeHandCard(tgt, sc.card_id);
          g.discard.push(sc);
          QBS.Cards.use(g, api, sc, tgt, [tgt], { forced: true });
        }
      }
      return true;
    },
    EFF_FORCE_PLAY: function (p, g, api, owner, ctx) {
      var key = p[1], n = num(p[2], 1), tgt = resolveWho(p[3], g, api, owner, ctx);
      if (g.players[tgt]) g.flags.dodgeRequired[tgt] = n;
      return true;
    },
    EFF_NEGATE_CARD: function (p, g, api, owner, ctx) {
      // 取消牌：既可用于 BEFORE_USE_CARD（cancelled），也可用于 BECOME_TARGET 的拦截（intercept）
      if (ctx.card) ctx.cancelled = true;
      ctx.intercept = true;
      return true;
    },
    EFF_TAKE_JUDGE_CARD: function (p, g, api, owner, ctx) {
      var id = resolveWho(p[1] || 'SELF', g, api, owner, ctx);
      var c = ctx.judge_revealed;
      if (c && g.players[id] && !g.players[id].dead) {
        if (api.takeJudgeCard) api.takeJudgeCard(id, c);
        else g.players[id].hand.push(c);
      }
      return true;
    },
    EFF_TAG_DECK_CARD: function (p, g, api, owner, ctx) {
      g.flags.deckTags = g.flags.deckTags || {};
      g.flags.deckTags[p[1]] = p[2];
      return true;
    },
    EFF_MOVE_ZONE: function () { return true; },
    EFF_SHUFFLE_IDENTITY: function () { return true; },
    EFF_VIEW_IDENTITY: function () { return true; },
    EFF_DECLARE_IDENTITY: function (p, g, api, owner, ctx) {
      var tgt = resolveWho(p[1] || 'TGT', g, api, owner, ctx);
      var decl = ctx.choose && typeof ctx.choose === 'object' ? ctx.choose.option : null;
      var roleMap = { '主公': 'lord', '忠臣': 'loyalist', '反贼': 'rebel', '内奸': 'renegade' };
      ctx.declaration = decl != null ? (roleMap[String(decl)] || String(decl)) : null;
      ctx.actual = g.players[tgt] ? g.players[tgt].role : null;
      g.flags.declaredFor = g.flags.declaredFor || {};
      g.flags.declaredFor[owner] = g.flags.declaredFor[owner] || {};
      g.flags.declaredFor[owner][tgt] = true;
      return true;
    },
    EFF_PILE_DUEL: function (p, g, api, owner, ctx) {
      var a = resolveWho(p[1], g, api, owner, ctx), b = resolveWho(p[2], g, api, owner, ctx);
      if (!g.players[a] || !g.players[b]) return false;
      var ca = g.players[a].hand.length ? g.players[a].hand.pop() : null;
      var cb = g.players[b].hand.length ? g.players[b].hand.pop() : null;
      if (ca) g.discard.push(ca);
      if (cb) g.discard.push(cb);
      ctx.pile_duel_winner = (ca && cb && ca.rank > cb.rank) ? a : null; // tie: initiator did not win
      api.ruleLog('PILE_DUEL', { src: a, dst: b, value: ca ? ca.rank : 0, extra: cb ? String(cb.rank) : '0' });
      return true;
    },
    EFF_DAMAGE: function (p, g, api, owner, ctx) {
      var n = num(p[1], 1), type = p[2] || 'normal';
      var tgt = resolveWho(p[3], g, api, owner, ctx);
      var src = p[4] ? resolveWho(p[4], g, api, owner, ctx) : owner;
      // 技能追加伤害不是「使用牌」造成伤害：不携带原牌，避免 AFTER_DAMAGE 里 card.sub_type==strike 反复重入
      api.damage(tgt, n, src, null, { damage_type: type, by: 'skill:' + ctx.skill_id, is_secondary: true });
      return true;
    },
    EFF_DAMAGE_ALL: function (p, g, api, owner, ctx) {
      var n = num(p[1], 1), type = p[2] || 'normal', excl = p[3] === 'EXCL_SELF';
      g.players.forEach(function (pl) {
        if (!pl.dead && (!excl || pl.id !== owner)) api.damage(pl.id, n, owner, null, { damage_type: type, by: 'skill:' + ctx.skill_id });
      });
      return true;
    },
    EFF_DAMAGE_AREA: function (p, g, api, owner, ctx) {
      var n = num(p[1], 1), type = p[2] || 'normal', center = resolveWho(p[3], g, api, owner, ctx);
      var radius = num(p[4], 1), maxN = p[5] === 'ANY' ? 99 : num(p[5], 99);
      var hit = 0;
      g.players.forEach(function (pl) {
        if (pl.dead || pl.id === center || hit >= maxN) return;
        if (api.distance(center, pl.id) <= radius) {
          hit++;
          api.damage(pl.id, n, owner, null, { damage_type: type, by: 'skill:' + ctx.skill_id });
        }
      });
      return true;
    },
    EFF_DAMAGE_MOD: function (p, g, api, owner, ctx) {
      var delta = num(p[1], 0);
      // NEXT_STRIKE：改为登记「下一张开火伤害加成」，真正在出杀结算时消费（此前只改瞬时 ctx.amount，等于没加）
      if (p[2] === 'NEXT_STRIKE') {
        if (api.addDamageBonus) api.addDamageBonus(owner, delta);
        return true;
      }
      if (ctx.amount != null) ctx.amount = Math.max(0, ctx.amount + delta);
      return true;
    },
    EFF_DAMAGE_TYPE_SET: function (p, g, api, owner, ctx) {
      if (ctx.damage_type && p[1]) ctx.damage_type = p[1];
      return true;
    },
    EFF_PREVENT_DAMAGE: function (p, g, api, owner, ctx) {
      ctx.prevent = true;
      g.flags.dmgPreventTurn = (g.flags.turnSerial || 0);
      // v1.0.20：EFF_PREVENT_DAMAGE:<MARKER>:<n> 防止伤害的同时消耗拥有者 n 枚标记（装甲等「消耗标记免伤」）
      if (p[1] && /^[A-Z][A-Z0-9_]*$/.test(p[1])) {
        var pl = g.players[owner];
        var cnt = pl && pl.markers ? markerCount(pl, p[1]) : 0;
        if (cnt > 0) {
          var left = cnt - num(p[2], 1);
          if (left <= 0) delete pl.markers[p[1]]; else pl.markers[p[1]] = left;
        }
      }
      return true;
    },
    EFF_STEAL_HEAL: function (p, g, api, owner, ctx) {
      // 防止本次回复，并将等量回复转移给自己（p: EFF_STEAL_HEAL:SELF:ACTOR）
      var amt = Number(ctx.delta != null ? ctx.delta : ctx.amount);
      if (!(amt > 0)) return true;
      var who = p[1] ? resolveWho(p[1], g, api, owner, ctx) : owner;
      if (ctx.delta != null) ctx.delta = 0;
      if (api.ruleLog) api.ruleLog('STEAL_HEAL', { src: owner, dst: ctx.pid, value: amt });
      api.heal(who, amt);
      return true;
    },
    EFF_HEAL: function (p, g, api, owner, ctx) {
      var n = p[1] === 'AMOUNT' ? Math.max(1, Number(ctx.amount || 1)) : num(p[1], 1);
      forEachTarget(p[2] || 'SELF', g, api, owner, ctx, function (id) {
        var got = api.heal(id, n);
        if (got > 0) ctx.heal_effective = true;
      });
      return true;
    },
    EFF_HEAL_TO: function (p, g, api, owner, ctx) {
      forEachTarget(p[2] || 'SELF', g, api, owner, ctx, function (id) {
        var pl = g.players[id], need = num(p[1], 1) - pl.hp;
        if (need > 0) api.heal(id, need);
      });
      return true;
    },
    EFF_HEAL_FULL: function (p, g, api, owner, ctx) {
      forEachTarget(p[1] || 'SELF', g, api, owner, ctx, function (id) {
        api.heal(id, g.players[id].maxHp - g.players[id].hp);
      });
      return true;
    },
    EFF_HEAL_DISTRIBUTE: function (p, g, api, owner, ctx) {
      // EFF_HEAL_DISTRIBUTE:<TOTAL|ALIVE_COUNT>:<MAX_PER_TARGET>
      // 总回复点数 = 存活角色数（ALIVE_COUNT）或指定点数；每人至多 MAX_PER_TARGET，不超体力上限。
      // headless/AI 确定性分配：优先最受伤的角色，避免交互卡死。
      var totalTok = p[1] || 'ALIVE_COUNT';
      var maxPer = num(p[2], 2);
      var alive = g.players.map(function (pl, idx) { return { id: idx, pl: pl }; })
        .filter(function (x) { return !x.pl.dead; });
      var total = totalTok === 'ALIVE_COUNT' ? alive.length : num(totalTok, alive.length);
      var order = alive.sort(function (a, b) { return a.pl.hp - b.pl.hp; });
      var remaining = total;
      order.forEach(function (x) {
        if (remaining <= 0) return;
        var need = x.pl.maxHp - x.pl.hp;
        if (need <= 0) return;
        var give = Math.min(maxPer, need, remaining);
        if (give > 0) { api.heal(x.id, give); remaining -= give; }
      });
      return true;
    },
    EFF_LOSE_HP: function (p, g, api, owner, ctx) {
      var n = num(p[1], 1);
      forEachTarget(p[2] || 'SELF', g, api, owner, ctx, function (id) {
        api.hpChange(id, -n, { reason: 'lose_hp' });
        if (g.players[id].hp <= 0 && !g.players[id].dead) api.kill(id, owner);
      });
      return true;
    },
    EFF_SET_HP: function (p, g, api, owner, ctx) {
      forEachTarget(p[2] || 'SELF', g, api, owner, ctx, function (id) {
        var pl = g.players[id], want = num(p[1], pl.hp);
        api.hpChange(id, want - pl.hp, { reason: 'set_hp' });
      });
      return true;
    },
    EFF_MAX_HP_MOD: function (p, g, api, owner, ctx) {
      var delta = num(p[1], 0);
      forEachTarget(p[2] || 'SELF', g, api, owner, ctx, function (id) {
        var pl = g.players[id];
        pl.maxHp = Math.max(1, pl.maxHp + delta);
        pl.hp = Math.min(pl.hp, pl.maxHp);
      });
      return true;
    },
    EFF_SWAP_HP: function (p, g, api, owner, ctx) {
      api.swapHp(resolveWho(p[1], g, api, owner, ctx), resolveWho(p[2], g, api, owner, ctx));
      return true;
    },
    EFF_ENTER_DYING: function (p, g, api, owner, ctx) {
      var id = resolveWho(p[1], g, api, owner, ctx);
      if (g.players[id] && !g.players[id].dead) api.hpChange(id, -g.players[id].hp, { reason: 'enter_dying' });
      return true;
    },
    EFF_DEATH: function (p, g, api, owner, ctx) {
      var victim = resolveWho(p[1], g, api, owner, ctx);
      // 满血暴毙类效果（如【无法论证】）先播报触发原因，避免玩家误以为"满血被莫名斩杀"
      try {
        if (ctx && ctx.skill_id) {
          api.emit('skill', { pid: owner, skill_id: ctx.skill_id, name: api.skillText(ctx.skill_id), targets: [victim] });
        }
      } catch (e) {}
      api.kill(victim, owner);
      return true;
    },
    EFF_ADD_MARKER: function (p, g, api, owner, ctx) {
      var n = p[3] === 'ALL' ? 1 : num(p[3], 1);
      forEachTarget(p[1] || 'SELF', g, api, owner, ctx, function (id) {
        var pl = g.players[id];
        var cap = p[4] && /^MAX_(\d+)$/.test(p[4]) ? Number(/^MAX_(\d+)$/.exec(p[4])[1]) : 99;
        var cur = markerCount(pl, p[2]);
        if (cur < cap) api.addMarker(pl, p[2], cur + n);
        if (p[4] && /^\d+$/.test(p[4])) pl.flags['expire.' + p[2]] = g.round + Number(p[4]);
      });
      return true;
    },
    EFF_REMOVE_MARKER: function (p, g, api, owner, ctx) {
      var n = p[3], all = n === 'ALL';
      forEachTarget(p[1] || 'SELF', g, api, owner, ctx, function (id) {
        var pl = g.players[id];
        var before = markerCount(pl, p[2]);
        if (all) delete pl.markers[p[2]];
        else {
          var left = before - num(n, 1);
          if (left <= 0) delete pl.markers[p[2]];
          else pl.markers[p[2]] = left;
        }
        ctx.removed_marker_count = before;
        ctx['removed_' + String(p[2]).toLowerCase()] = before;
        if (p[2] === 'SNAKE_VENOM' && before === 3) ctx.venom_third_removed = true;
      });
      return true;
    },
    EFF_TRANSFER_MARKER: function (p, g, api, owner, ctx) {
      var a = g.players[resolveWho(p[1], g, api, owner, ctx)];
      var b = g.players[resolveWho(p[2], g, api, owner, ctx)];
      if (a && b) {
        var n = Math.min(markerCount(a, p[3]), num(p[4], 1));
        api.addMarker(b, p[3], markerCount(b, p[3]) + n);
        EFFECTS.EFF_REMOVE_MARKER(['EFF_REMOVE_MARKER', p[1], p[3], String(n)], g, api, owner, ctx);
      }
      return true;
    },
    EFF_SET_FLAG: function (p, g, api, owner, ctx) {
      forEachTarget(p[1] || 'SELF', g, api, owner, ctx, function (id) {
        var val;
        if (p[3] === undefined) val = true;
        else if (p[3] === 'TRUE') val = true;
        else if (p[3] === 'FALSE') val = false;
        // PER_GAME 形态：EFF_SET_FLAG:SELF:PARTNER:PER_GAME:TGT → 值取第 4 段解析出的角色座位（舞伴羁绊需要记住是谁）
        else if (p[3] === 'PER_GAME' && p[4]) val = resolveWho(p[4], g, api, owner, ctx);
        else val = p[3];
        api.addMarker(g.players[id], p[2], val);
      });
      return true;
    },
    EFF_CLEAR_FLAG: function (p, g, api, owner, ctx) {
      forEachTarget(p[1] || 'SELF', g, api, owner, ctx, function (id) {
        api.removeMarker(g.players[id], p[2]);
      });
      return true;
    },
    EFF_SKIP_PHASE: function (p, g, api, owner, ctx) {
      forEachTarget(p[1] || 'SELF', g, api, owner, ctx, function (id) {
        if (p[2] === 'DRAW') g.flags.skippedDraw[id] = true;
        if (p[2] === 'PLAY') g.flags.skippedPlay[id] = true;
      });
      return true;
    },
    EFF_SKIP_TURN: function (p, g, api, owner, ctx) {
      forEachTarget(p[1] || 'SELF', g, api, owner, ctx, function (id) { g.players[id].flipped = true; });
      return true;
    },
    EFF_CHAIN: function (p, g, api, owner, ctx) {
      forEachTarget(p[1] || 'SELF', g, api, owner, ctx, function (id) { api.setChained(id, true); });
      return true;
    },
    EFF_UNCHAIN: function (p, g, api, owner, ctx) {
      forEachTarget(p[1] || 'SELF', g, api, owner, ctx, function (id) { api.setChained(id, false); });
      return true;
    },
    EFF_FLIP: function (p, g, api, owner, ctx) {
      forEachTarget(p[1] || 'SELF', g, api, owner, ctx, function (id) { api.flip(id); });
      return true;
    },
    EFF_TOGGLE_FORM: function (p, g, api, owner, ctx) {
      var id = resolveWho(p[1], g, api, owner, ctx);
      var cur = g.players[id].flags.FORM || 'justice';
      g.players[id].flags.FORM = (p[2] === 'NEXT') ? (cur === 'justice' ? 'dark' : 'justice') : String(p[2]).toLowerCase();
      // 形态切换：清除该角色回合级的无视开火次数/距离（正义形态专属豁免不再残留到黑暗形态）
      g.flags.ignoreStrikeLimit[id] = false;
      g.flags.ignoreDistance[id] = false;
      return true;
    },
    EFF_GRANT_SKILL: function (p, g, api, owner, ctx) {
      var id = resolveWho(p[1], g, api, owner, ctx);
      var sid = p[2];
      if (sid && sid.indexOf('ONE_OF:') === 0) sid = sid.slice(7).split('|')[0];
      if (sid && Core.Data.skillById[sid]) {
        g.flags.grantedSkills = g.flags.grantedSkills || {};
        g.flags.grantedSkills[id] = g.flags.grantedSkills[id] || [];
        if (g.flags.grantedSkills[id].indexOf(sid) < 0) g.flags.grantedSkills[id].push(sid);
      }
      return true;
    },
    EFF_LOSE_SKILL: function (p, g, api, owner, ctx) {
      var id = resolveWho(p[1], g, api, owner, ctx);
      if (g.flags.grantedSkills && g.flags.grantedSkills[id]) g.flags.grantedSkills[id] = [];
      return true;
    },
    EFF_LOCK_SKILL: function (p, g, api, owner, ctx) {
      var id = resolveWho(p[1], g, api, owner, ctx);
      g.flags.disabledSkills = g.flags.disabledSkills || {};
      g.flags.disabledSkills[id] = g.flags.disabledSkills[id] || {};
      String(p[2] || '').split('|').forEach(function (sid) { g.flags.disabledSkills[id][sid] = true; });
      return true;
    },
    EFF_BAN_USE: function (p, g, api, owner, ctx) {
      var key = p[1];
      var dur = p[3] || 'THIS_TURN';
      g.flags.banUseMeta = g.flags.banUseMeta || {};
      forEachTarget(p[2] || 'SELF', g, api, owner, ctx, function (id) {
        g.flags.banUse[id] = g.flags.banUse[id] || {};
        g.flags.banUse[id][key] = dur;
        g.flags.banUseMeta[id] = g.flags.banUseMeta[id] || {};
        g.flags.banUseMeta[id][key] = {
          dur: dur, serial: g.flags.turnSerial || 0,
          targetTurn: (g.flags.turnCount && g.flags.turnCount[id]) || 0
        };
      });
      return true;
    },
    EFF_BAN_CATEGORY: function (p, g, api, owner, ctx) {
      var dur = p[3] || 'THIS_TURN';
      g.flags.banUseMeta = g.flags.banUseMeta || {};
      forEachTarget(p[2] || 'SELF', g, api, owner, ctx, function (id) {
        g.flags.banUse[id] = g.flags.banUse[id] || {};
        g.flags.banUse[id][p[1]] = dur;
        g.flags.banUseMeta[id] = g.flags.banUseMeta[id] || {};
        g.flags.banUseMeta[id][p[1]] = {
          dur: dur, serial: g.flags.turnSerial || 0,
          targetTurn: (g.flags.turnCount && g.flags.turnCount[id]) || 0
        };
      });
      return true;
    },
    EFF_IMMUNE: function (p, g, api, owner, ctx) {
      var flag = p[1];
      var dur = p[3];
      forEachTarget(p[2] || 'SELF', g, api, owner, ctx, function (id) {
        api.addMarker(g.players[id], 'IMMUNE_' + flag, true);
        if (flag === 'ALL_DAMAGE') g.flags.immuneDamage[id] = true;
        if (flag === 'CHAIN') g.flags.immuneChain[id] = true;
        if (flag === 'FLIP') g.flags.immuneFlip[id] = true;
        // Transient immunity (until own next turn start) is registered for expiry cleanup;
        // permanent immunity granted by locked skills carries no duration and is untouched.
        if (dur === 'UNTIL_NEXT_TURN_START') {
          g.flags.transientImmune = g.flags.transientImmune || {};
          g.flags.transientImmune[id] = g.flags.transientImmune[id] || {};
          g.flags.transientImmune[id][flag] = true;
        }
      });
      return true;
    },
    EFF_IGNORE_STRIKE_LIMIT: function (p, g, api, owner, ctx) {
      var id = p[1] && /^SELF|TGT|ACTOR|PARTNER|ALL_OTHER|SRC$/.test(p[1]) ? resolveWho(p[1], g, api, owner, ctx) : owner;
      var dur = p[1] && !/^SELF|TGT|ACTOR|PARTNER|ALL_OTHER|SRC$/.test(p[1]) ? p[1] : p[2];
      if (dur === 'PERM') { g.flags.permIgnoreStrikeLimit[id] = true; }
      else { g.flags.ignoreStrikeLimit[id] = true; } // PER_TURN / UNTIL_NEXT_TURN_START / 缺省：回合级
      return true;
    },
    EFF_STRIKE_LIMIT_MOD: function (p, g, api, owner, ctx) {
      forEachTarget(p[2] || 'SELF', g, api, owner, ctx, function (id) {
        g.flags.strikeLimit[id] = (g.flags.strikeLimit[id] || 1) + num(p[1], 1);
      });
      return true;
    },
    EFF_RANGE_MOD: function (p, g, api, owner, ctx) {
      var d = num(p[1], 0);
      forEachTarget(p[2] || 'SELF', g, api, owner, ctx, function (id) { api.addRange(id, d); });
      return true;
    },
    EFF_DIST_MOD: function (p, g, api, owner, ctx) {
      var d = num(p[1], 0);
      forEachTarget(p[2] || 'SELF', g, api, owner, ctx, function (id) { api.addDistance(id, d); });
      return true;
    },
    EFF_HAND_LIMIT_MOD: function (p, g, api, owner, ctx) {
      var d = num(p[1], 0);
      forEachTarget(p[2] || 'SELF', g, api, owner, ctx, function (id) {
        g.flags.handLimitMod = g.flags.handLimitMod || {};
        g.flags.handLimitMod[id] = (g.flags.handLimitMod[id] || 0) + d;
      });
      return true;
    },
    EFF_IGNORE_DISTANCE: function (p, g, api, owner, ctx) {
      var whoTok = p[1] && /^SELF|TGT|ACTOR|PARTNER|ALL_OTHER|SRC$/.test(p[1]) ? p[1] : null;
      var id = whoTok ? resolveWho(whoTok, g, api, owner, ctx) : owner;
      var dur = whoTok ? p[2] : p[1];
      if (dur === 'PERM') { g.flags.permIgnoreDistance[id] = true; }
      else { g.flags.ignoreDistance[id] = true; } // PER_TURN / UNTIL_NEXT_TURN_START / 缺省：回合级
      return true;
    },
    EFF_EXTRA_TARGET: function () { return true; },
    EFF_ADD_TARGET: function () { return true; },
    EFF_SET_ENV: function (p, g, api, owner, ctx) {
      if (p[1] === 'SPACE' || p[1] === 'MOON' || p[1] === 'MARS') g.flags.env = p[1];
      else g.flags.space = p[1]; // 空间开发（FROST/BLISS/VOID）与星际改造的环境互不覆盖
      return true;
    },
    EFF_REDIRECT_TARGET: function () { return true; },
    EFF_RECORD_MAIL: function (p, g, api, owner, ctx) {
      // 送信：受伤时记录伤害来源与当前选择；若再次受伤，取消旧邮件并用新来源/新选择覆盖
      var choice = String(ctx.choice || ctx.chosen || '').toLowerCase();
      g.flags.mail = g.flags.mail || {};
      g.flags.mail[owner] = {
        source: ctx.source != null ? ctx.source : null,
        choice: choice
      };
      return true;
    },
    EFF_RESOLVE_MAIL: function (p, g, api, owner, ctx) {
      // 送信：到自己回合结束时结算待办邮件。钩子外层已守卫 turn_owner==self；此处再校验存在待办邮件。
      g.flags.mail = g.flags.mail || {};
      var m = g.flags.mail[owner];
      if (!m) return true;
      var src = m.source;
      var srcAlive = src != null && g.players[src] && !g.players[src].dead;
      var me = g.players[owner];
      if (m.choice === 'bounty') {
        // 悬赏：从来源处拿 1 张任意牌；来源已阵亡则该分支无效（降级）
        if (srcAlive) moveZoneCards('1', 'ANY', g, api, owner, ctx, src, owner);
      } else if (m.choice === 'intel') {
        // 情报：摸 2 张，与来源是否存活无关
        api.draw(owner, 2);
      } else if (m.choice === 'blood_debt') {
        // 血债：自身受伤则回复 1；满血则对来源造成 1 点伤害（来源已阵亡则该分支无效）
        if (me.hp < me.maxHp) api.heal(owner, 1);
        else if (srcAlive) api.damage(src, 1, owner, null, { damage_type: 'normal', by: 'skill:' + (ctx.skill_id || '') });
      }
      delete g.flags.mail[owner];
      return true;
    },
    EFF_JUDGE: function (p, g, api, owner, ctx) {
      var n = num(p[1], 1);
      forEachTarget(p[2] || 'SELF', g, api, owner, ctx, function (id) {
        for (var i = 0; i < n; i++) {
          var jctx = api.judge(id, ctx.skill_id);
          // 回写判定结果，供后续 BRANCH / TAKE_JUDGE_CARD 使用（赌运、共舞等）
          if (jctx) {
            ctx.judge_revealed = jctx.revealed;
            ctx.judge_effective = jctx.effective;
            ctx.judge_suits = ctx.judge_suits || [];
            var jd = jctx.effective && api.defOf(jctx.effective);
            if (jd) ctx.judge_suits.push(jd.suit);
          }
        }
      });
      return true;
    },
    EFF_JUDGE_MODIFY: function (p, g, api, owner, ctx) {
      if (ctx.effective && ctx.card && p[1] === 'REPLACE_WITH_PLAYED_CARD') {
        ctx.effective = ctx.card;
      }
      if (p[1] === 'REDRAW') {
        // 重新进行判定：以新一轮判定牌替换本次生效结果（被替换的原判定牌仍留在弃牌堆）
        var nc = api.drawOne(null, true);
        if (nc && ctx.revealed) g.discard.push(nc);
        if (nc) {
          var nd = api.defOf(nc) || {};
          ctx.effective = Object.assign({}, nd, nc, { markers: {} });
          if (api.ruleLog) api.ruleLog('JUDGE_REDRAW', { src: owner, dst: ctx.pid, by: 'card:' + nc.card_id, extra: ctx.reason });
        }
      }
      return true;
    },
    EFF_ENV_ROLL: function (p, g, api, owner, ctx) {
      // 星际改造：判定并开启对应环境（红桃/方块 太空，黑桃 月球，梅花 火星），并记住环境归属者
      var jc = api.judge(owner, ctx && ctx.skill_id || 'env');
      var jd = jc && jc.effective && api.defOf(jc.effective);
      var suit = jd ? jd.suit : (jc && jc.effective && jc.effective.suit);
      var env = (suit === 'spade') ? 'MOON' : (suit === 'club' ? 'MARS' : 'SPACE');
      g.flags.env = env;
      g.flags.envOwner = owner;
      if (api.invalidateDistance) api.invalidateDistance();
      if (api.ruleLog) api.ruleLog('ENV_SET', { src: owner, dst: owner, by: 'env:' + env });
      return true;
    }
  };
  Skills.EFFECTS = EFFECTS;
  Skills.dispatch = dispatch;
  Skills.runHandler = runHandler;
  return Skills;
});
