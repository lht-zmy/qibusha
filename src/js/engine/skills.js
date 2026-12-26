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
  function evalCond(expr, g, api, owner, ctx) {
    if (!expr || expr === 'always') return true;
    expr = String(expr).trim();
    if (expr === 'outside_turn') return g.current !== owner;
    // Split on top-level || then && (parentheses stripped conservatively)
    var ors = splitTop(expr, '||');
    if (ors.length > 1) return ors.some(function (s) { return evalCond(s, g, api, owner, ctx); });
    var ands = splitTop(expr, '&&');
    if (ands.length > 1) return ands.every(function (s) { return evalCond(s, g, api, owner, ctx); });
    var s = expr.replace(/^\(|\)$/g, '').trim();
    if (s === 'always') return true;
    if (s === 'outside_turn') return g.current !== owner;
    var p = g.players[owner];
    var m;
    if ((m = /^phase==(\w+)$/.exec(s))) return g.phase === m[1];
    if (s === 'turn_owner==self') return g.current === owner;
    if (s === 'turn_owner==other' || s === 'turn_owner!=self') return g.current !== owner;
    if (s === 'turn_owner==actor') return ctx.actor != null && g.current === ctx.actor;
    if ((m = /^(\w+)\.sub_type==(\w+)$/.exec(s))) {
      var cd = api.defOf(ctx.card);
      return !!cd && cd.sub_type === m[2];
    }
    if ((m = /^(\w+)\.category==(\w+)$/.exec(s))) {
      var cd2 = api.defOf(ctx.card);
      return !!cd2 && cd2.category === m[2];
    }
    if ((m = /^(\w+)\.rank==(\d+)$/.exec(s))) {
      var cc = api.defOf(ctx.card);
      return !!cc && Number(cc.rank) === Number(m[2]);
    }
    if ((m = /^(\w+)\.suit==(\w+)$/.exec(s))) {
      var cs = api.defOf(ctx.card);
      var js = api.defOf(ctx.judge_effective);
      return (cs && cs.suit === m[2]) || (js && js.suit === m[2]);
    }
    // 「判定结果为红色/黑色」：judge.suit in (heart,diamond) / (spade,club)
    if ((m = /^(\w+)\.suit\s+in\s+\(([^)]+)\)$/.exec(s))) {
      var csIn = api.defOf(ctx.card);
      var jsIn = api.defOf(ctx.judge_effective);
      var suitOpts = m[2].split(',').map(function (x) { return x.trim(); });
      return suitOpts.some(function (o) {
        return (csIn && csIn.suit === o) || (jsIn && jsIn.suit === o);
      });
    }
    if ((m = /^dmg\.(src|target|value|type)\s*(==|!=|>=|<=|>|<)\s*(\w+|-?\d+)$/.exec(s))) {
      var field = m[1], op = m[2], val = m[3];
      var actual = field === 'src' ? ctx.source : (field === 'target' ? ctx.target :
                   (field === 'value' ? ctx.amount : ctx.damage_type));
      return cmp(actual, op, val, g, api, owner, ctx);
    }
    if ((m = /^marker\((\w+),(\w+)\)\s*(==|!=|>=|<=|>|<)\s*(\d+)$/.exec(s))) {
      var who = resolveWho(m[1], g, api, owner, ctx);
      var cnt = markerCount(g.players[who] || p, m[2]);
      return cmp(cnt, m[3], m[4]);
    }
    if ((m = /^(hp|hand|lost_hp)\((\w+)\)\s*(==|!=|>=|<=|>|<)\s*(\d+)$/.exec(s))) {
      var wid = resolveWho(m[2], g, api, owner, ctx);
      var wp = g.players[wid];
      if (!wp) return false;
      var av = m[1] === 'hp' ? wp.hp : (m[1] === 'hand' ? wp.hand.length : Math.max(0, wp.maxHp - wp.hp));
      return cmp(av, m[3], m[4]);
    }
    if ((m = /^used\(([\w_]+)\)$/.exec(s))) {
      return !!g.flags.usedSkills[owner] && !!g.flags.usedSkills[owner][m[1]];
    }
    if ((m = /^target(\s*==\s*|\s*!=\s*)(\w+)$/.exec(s))) {
      return (ctx.target === owner) === (m[2] === 'self');
    }
    if ((m = /^(\w+)\s*==\s*(\w+)$/.exec(s)) && m[1] === 'judge.owner') {
      return ctx.pid === resolveWho(m[2], g, api, owner, ctx);
    }
    // Derived predicates documented in skills-spec notes
    if (p.flags && p.flags[s]) return !!p.flags[s];
    if (g.flags && g.flags[s]) return !!g.flags[s];
    return false;
  }
  function cmp(a, op, b) {
    var x = Number(a), y = Number(b);
    var an = isFinite(x), bn = isFinite(y);
    if (op === '==') return an && bn ? x === y : String(a) === String(b);
    if (op === '!=') return an && bn ? x !== y : String(a) !== String(b);
    if (!an || !bn) return false;
    if (op === '>=') return x >= y;
    if (op === '<=') return x <= y;
    if (op === '>') return x > y;
    if (op === '<') return x < y;
    return false;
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
    'sg_zhangfei_1': { timing: 'GAME_START', fn: function (g, api, o) { g.flags.ignoreStrikeLimit[o] = true; }},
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
        try { handler.fn(g, api, i, ctx); } catch (e) { /* never break game */ }
      }
    }
  }
  function runHandler(g, api, reg, entry, ctx, isPrimary) {
    if (g.gameOver || !g.players[entry.owner] || g.players[entry.owner].dead) return;
    var spec = entry.spec;
    // 主动技只能由玩家/AI 点选发动，禁止 PHASE_START 等时机自动消费其次数
    if (isPrimary && !ctx.manual && Core && Core.isManualSkill && Core.isManualSkill(spec)) return;
    var owner = entry.owner;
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
    if (isPrimary && !evalCond(spec.condition, g, api, owner, ctx)) return;

    var localCtx = Object.assign({}, ctx, {
      self: owner, skill_id: spec.skill_id, timing: entry.timing,
      actor: ctx.actor != null ? ctx.actor : (ctx.source != null ? ctx.source : owner),
      target: ctx.target != null ? ctx.target : owner,
      source: ctx.source != null ? ctx.source : owner,
      amount: ctx.amount != null ? ctx.amount : 0,
      damage_type: ctx.damage_type || 'normal',
      card: ctx.card || null,
      branch_active: false,
      choice: null
    });
    // 管线 E（固定阶段入口）：进入阶段时自动开启流程，先询问是否发动（可选技）
    function execPrimaryBody(skipEffects) {
      if (!payCost(g, api, owner, spec, localCtx)) return;
      api.consumeLimit(owner, spec.skill_id, domain);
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
        reg.stats.executed++;
        if (spec.type === 'awakening') {
          g.players[owner].flags['awakened.' + spec.skill_id] = true;
          g.players[owner].flags['ultimate.' + spec.skill_id] = true;
        }
        api.emit('skill', { pid: owner, skill_id: spec.skill_id, trigger: entry.timing,
                            name: api.skillText(spec.skill_id) });
        api.ruleLog('SKILL_TRIGGER', { src: owner, extra: spec.skill_id, by: entry.timing });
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
    }
    if (!payCost(g, api, owner, spec, localCtx)) return;
    if (isPrimary) {
      api.consumeLimit(owner, spec.skill_id, domain);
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
      reg.stats.executed++;
      if (spec.type === 'awakening') {
        g.players[owner].flags['awakened.' + spec.skill_id] = true;
        g.players[owner].flags['ultimate.' + spec.skill_id] = true;
      }
      api.emit('skill', { pid: owner, skill_id: spec.skill_id, trigger: entry.timing,
                          name: api.skillText(spec.skill_id) });
      api.ruleLog('SKILL_TRIGGER', { src: owner, extra: spec.skill_id, by: entry.timing });
    } catch (e) {
      degrade(reg, spec.skill_id, e.message);
    } finally {
      g._skillDepth--;
    }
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
        for (var i = 0; i < n; i++) api.discardFromHand(owner, p.hand[0].card_id);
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
      case 'skip_play_phase':
        g.flags.skippedPlay[owner] = true;
        return true;
      case 'judge':
        api.judge(owner, spec.skill_id);
        return true;
      case 'give_equip': {
        for (var k in p.equip) {
          if (p.equip[k]) { var eq = p.equip[k]; p.equip[k] = null; api.invalidateDistance(); g.players[api.nextAlive(owner)].hand.push(eq); return true; }
        }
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

  // -------------------------------------------------------------------------
  // Primitive interpreters (78 EFF_* from primitive_glossary)
  // -------------------------------------------------------------------------
  var EFFECTS = {
    EFF_CHOICE: function (p, g, api, owner, ctx) {
      ctx.choice = (p[1] || '').split('|')[0];
      return true;
    },
    EFF_DRAW: function (p, g, api, owner, ctx) {
      var n = num(p[1], 1);
      forEachTarget(p[2] || 'SELF', g, api, owner, ctx, function (id) { api.draw(id, n); });
      return true;
    },
    EFF_DRAW_MOD: function (p, g, api, owner, ctx) {
      g.flags.drawMod = (g.flags.drawMod || 0) + num(p[1], 0);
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
    EFF_SHOW_HAND: function (p, g, api, owner, ctx) {
      forEachTarget(p[2] || 'SELF', g, api, owner, ctx, function (id) {
        api.emit('showHand', { pid: owner, target: id, cards: api.showHand(owner, id) });
      });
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
      var from = resolveWho(p[2], g, api, owner, ctx);
      var to = resolveWho(p[3], g, api, owner, ctx);
      var n = num(p[1], 1);
      if (!g.players[from] || !g.players[to]) return false;
      for (var i = 0; i < n && g.players[from].hand.length; i++) {
        var c = g.players[from].hand.pop();
        g.players[to].hand.push(c);
        api.ruleLog('TAKE_CARD', { src: to, dst: from, by: 'card:' + c.card_id });
      }
      return true;
    },
    EFF_GIVE_CARD: function (p, g, api, owner, ctx) {
      return EFFECTS.EFF_TAKE_CARD(p, g, api, owner, ctx);
    },
    EFF_PLACE_CARD: function (p, g, api, owner, ctx) {
      var dst = resolveWho(p[2], g, api, owner, ctx);
      var mk = p[3], max = num(p[4], 99);
      if (g.players[dst] && markerCount(g.players[dst], mk) < max) {
        api.addMarker(g.players[dst], mk, markerCount(g.players[dst], mk) + 1);
      }
      return true;
    },
    EFF_REVEAL_TOP: function (p, g, api, owner, ctx) {
      var n = num(p[1], 1), dst = resolveWho(p[3], g, api, owner, ctx);
      for (var i = 0; i < n; i++) { var c = api.drawOne(null, true); if (c) g.discard.push(c); }
      if (g.players[dst]) api.addMarker(g.players[dst], p[4] || 'REVEALED', n);
      return true;
    },
    EFF_DECK_REORDER: function () { return true; },
    EFF_USE_AS: function (p, g, api, owner, ctx) {
      var key = p[1], tgt = resolveWho(p[3], g, api, owner, ctx);
      var d = Core.Data.cardByKey[key];
      if (d) api.ruleLog('USE_AS', { src: owner, dst: tgt, by: 'key:' + key });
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
      if (ctx.card) ctx.cancelled = true;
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
    EFF_DECLARE_IDENTITY: function () { return true; },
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
      api.damage(tgt, n, src, ctx.card || null, { damage_type: type, by: 'skill:' + ctx.skill_id });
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
      if (ctx.amount != null) ctx.amount = Math.max(0, ctx.amount + delta);
      return true;
    },
    EFF_DAMAGE_TYPE_SET: function (p, g, api, owner, ctx) {
      if (ctx.damage_type && p[1]) ctx.damage_type = p[1];
      return true;
    },
    EFF_PREVENT_DAMAGE: function (p, g, api, owner, ctx) {
      ctx.prevent = true;
      return true;
    },
    EFF_STEAL_HEAL: function () { return true; },
    EFF_HEAL: function (p, g, api, owner, ctx) {
      var n = p[1] === 'AMOUNT' ? Math.max(1, Number(ctx.amount || 1)) : num(p[1], 1);
      forEachTarget(p[2] || 'SELF', g, api, owner, ctx, function (id) { api.heal(id, n); });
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
    EFF_HEAL_DISTRIBUTE: function () { return true; },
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
      api.kill(resolveWho(p[1], g, api, owner, ctx), owner);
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
        if (all) delete pl.markers[p[2]];
        else {
          var left = markerCount(pl, p[2]) - num(n, 1);
          if (left <= 0) delete pl.markers[p[2]];
          else pl.markers[p[2]] = left;
        }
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
        var val = p[3] === undefined ? true : (p[3] === 'TRUE' ? true : (p[3] === 'FALSE' ? false : p[3]));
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
      forEachTarget(p[2] || 'SELF', g, api, owner, ctx, function (id) {
        g.flags.banUse[id] = g.flags.banUse[id] || {};
        g.flags.banUse[id][key] = true;
      });
      return true;
    },
    EFF_BAN_CATEGORY: function (p, g, api, owner, ctx) {
      forEachTarget(p[2] || 'SELF', g, api, owner, ctx, function (id) {
        g.flags.banUse[id] = g.flags.banUse[id] || {};
        g.flags.banUse[id][p[1]] = true;
      });
      return true;
    },
    EFF_IMMUNE: function (p, g, api, owner, ctx) {
      var flag = p[1];
      forEachTarget(p[2] || 'SELF', g, api, owner, ctx, function (id) {
        api.addMarker(g.players[id], 'IMMUNE_' + flag, true);
        if (flag === 'ALL_DAMAGE') g.flags.immuneDamage[id] = true;
        if (flag === 'CHAIN') g.flags.immuneChain[id] = true;
        if (flag === 'FLIP') g.flags.immuneFlip[id] = true;
      });
      return true;
    },
    EFF_IGNORE_STRIKE_LIMIT: function (p, g, api, owner, ctx) {
      var id = p[1] ? resolveWho(p[1], g, api, owner, ctx) : owner;
      g.flags.ignoreStrikeLimit[id] = true;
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
      var id = p[1] ? resolveWho(p[1], g, api, owner, ctx) : owner;
      g.flags.ignoreDistance[id] = true;
      return true;
    },
    EFF_EXTRA_TARGET: function () { return true; },
    EFF_ADD_TARGET: function () { return true; },
    EFF_SET_ENV: function (p, g, api, owner, ctx) { g.flags.env = p[1]; return true; },
    EFF_REDIRECT_TARGET: function () { return true; },
    EFF_RESOLVE_MAIL: function () { return true; },
    EFF_JUDGE: function (p, g, api, owner, ctx) {
      var n = num(p[1], 1);
      forEachTarget(p[2] || 'SELF', g, api, owner, ctx, function (id) {
        for (var i = 0; i < n; i++) {
          var jctx = api.judge(id, ctx.skill_id);
          // 回写判定结果，供后续 BRANCH / TAKE_JUDGE_CARD 使用（赌运等循环判定）
          if (jctx) { ctx.judge_revealed = jctx.revealed; ctx.judge_effective = jctx.effective; }
        }
      });
      return true;
    },
    EFF_JUDGE_MODIFY: function (p, g, api, owner, ctx) {
      if (ctx.effective && ctx.card && p[1] === 'REPLACE_WITH_PLAYED_CARD') {
        ctx.effective = ctx.card;
      }
      return true;
    }
  };
  Skills.EFFECTS = EFFECTS;
  Skills.dispatch = dispatch;
  Skills.runHandler = runHandler;
  return Skills;
});
