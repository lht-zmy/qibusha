/*
 * Qibusha v2 - AI Decision Layer
 * ---------------------------------------------------------------------------
 * aiDecide(state, pid, level, memory?) -> action
 * Uses ONLY getState() visible information and English IDs from cards.json.
 * Hidden identities are exposed by the engine as `identity: null`; this layer
 * never reads raw player roles or any side-channel. Per-game memory is built
 * from public ruleLog / events via observe(); two states that look identical
 * to the acting player must produce identical decisions (info-set consistent).
 *
 * Public contract (wired by main.js / playtest tools):
 *   QBS.AI.createMemory()                       -> fresh per-game memory
 *   QBS.AI.observe(memory, event, payload, state?) -> update belief from a public event
 *   QBS.AI.aiDecide(state, pid, level, memory?)  -> action (memory optional)
 *   QBS.AI.beliefOf(state, pid, target, memory?)  -> inspectable faction belief
 */
(function (root, factory) {
  var ns = (typeof globalThis !== 'undefined' ? globalThis.QBS : null) || (root && root.QBS) || {};
  if (typeof globalThis !== 'undefined') globalThis.QBS = ns;
  if (root) root.QBS = ns;
  var out = ns.AI = ns.AI || {};
  if (typeof module === 'object' && module.exports) module.exports = out;
  factory(out, ns);
})(typeof globalThis !== 'undefined' ? globalThis : this, function (AI, QBS) {
  'use strict';

  function rnd() { return Math.random(); }
  function keyOf(c) { return (c && (c.key || c.name_key)) || ''; }
  function handOf(state, pid) {
    var h = state.players[pid].hand;
    return Array.isArray(h) ? h : [];
  }
  function selfRole(state, pid) { return state.players[pid].identity; }
  function cardValue(c) {
    var k = keyOf(c), sub = c && c.sub_type;
    if (sub === 'dodge') return 1;
    if (sub === 'strike') return 3;
    if (sub === 'heal') return 6;
    if (sub === 'wine') return 4;
    if (k === 'pendant') return 5;
    if (k === 'paradox') return 7;
    if (c && c.category === 'equip') return 6;
    if (k === 'nightfall' || k === 'barrage') return 8;
    return 5;
  }

  /* =========================================================================
   * Identity belief model (public information only)
   * ========================================================================= */

  function createMemory() {
    return {
      round: 1,
      lordSeat: null,          // 主公座位（公开）；harness 可直接赋值，也可由 state 校准
      evidence: {},            // pid -> 行为观察累计（全部来自公开事件）
      lastActor: null
    };
  }

  function lordSeatOf(state, memory) {
    if (memory && memory.lordSeat != null) return memory.lordSeat;
    if (state && Array.isArray(state.players)) {
      for (var i = 0; i < state.players.length; i++) {
        if (state.players[i] && state.players[i].identity === 'lord') return i;
      }
    }
    return 0;
  }

  function ensureEv(memory, pid) {
    if (!memory.evidence[pid]) {
      memory.evidence[pid] = { atkLord: 0, helpLord: 0, attacks: 0, helps: 0, atkUnknown: 0 };
    }
    return memory.evidence[pid];
  }

  // 事件语义分类：只依据公开事件（伤害 / 回复 / 移牌 / 装备）推断阵营倾向。
  // 绝不读取 payload.extra 中的阵亡身份等旁路字段。
  function observe(memory, event, payload, state) {
    if (!memory) memory = createMemory();
    if (!memory.evidence) memory.evidence = {};
    var ev = String(event || '').toUpperCase();
    var d = payload || {};
    if (state && Number(state.round) > 0) memory.round = Number(state.round);
    if (memory.lordSeat == null) memory.lordSeat = lordSeatOf(state, memory);
    var lord = memory.lordSeat != null ? memory.lordSeat : 0;
    var src = d.src, dst = d.dst;

    if (ev === 'TURN_START') { if (src != null) ensureEv(memory, src); return memory; }
    if (ev === 'USE_CARD' || ev === 'SKILL') { memory.lastActor = src; return memory; }

    if (src == null || dst == null || src === dst) return memory;
    var s = ensureEv(memory, src);

    if (ev === 'DAMAGE' || ev === 'DUEL_LOSS' || ev === 'DAMAGE_PREVENTED') {
      s.attacks += 1;
      if (dst === lord) s.atkLord += 1; else s.atkUnknown += 1;
    } else if (ev === 'HP_CHANGE') {
      if (d.type === 'heal') {
        s.helps += 1;
        if (dst === lord) s.helpLord += 1;
      } else if (d.type === 'lose') {
        s.attacks += 0.5; // 技能/牌面导致的体力流失，轻量计一次进攻
        if (dst === lord) s.atkLord += 0.5;
      }
    } else if (ev === 'ZONE_MOVE' || ev === 'TAKE_CARD') {
      if (!(d.extra === 'hand' && dst === -1)) {
        s.helps += 1;
        if (dst === lord) s.helpLord += 1;
      }
    }
    // EQUIP / DRAW / JUDGE_* 等自助事件不携带阵营信号，忽略。
    return memory;
  }

  // 信念：side 为 lord / loyalist / rebel / traitor / unknown；
  // affinity ∈ [-1,1]（+ 主忠方，- 反贼方），confidence ∈ [0,1]。
  function beliefOf(state, pid, target, memory) {
    var unknown = { side: 'unknown', affinity: 0, confidence: 0, known: false };
    if (!state || !state.players || !state.players[target]) return unknown;
    if (target === pid) {
      var selfId = state.players[pid].identity || 'unknown';
      return { side: selfId, affinity: selfId === 'rebel' ? -1 : 1, confidence: 1, known: true };
    }
    var known = state.players[target].identity; // 隐藏身份由引擎置 null，禁止旁路读取
    if (known) return { side: known, affinity: known === 'rebel' ? -1 : 1, confidence: 1, known: true };

    var ev = (memory && memory.evidence && memory.evidence[target]) || null;
    var total = ev ? (ev.atkLord + ev.helpLord + ev.attacks + ev.helps) : 0;
    if (!ev || total === 0) return unknown;

    var side = 'unknown', affinity = 0;
    if (ev.atkLord > 0 && ev.helpLord === 0) {
      side = 'rebel';
      affinity = -Math.min(1, 0.4 + ev.atkLord * 0.25);
    } else if (ev.helpLord > 0 && ev.atkLord === 0) {
      side = 'loyalist';
      affinity = Math.min(1, 0.4 + ev.helpLord * 0.25);
    } else if (ev.atkLord > 0 && ev.helpLord > 0) {
      side = 'traitor'; // 既打主公又护主公，内奸嫌疑
      affinity = 0;
    } else {
      affinity = Math.max(-0.3, Math.min(0.3, ev.helps - ev.attacks * 0.5));
    }
    var confidence = Math.min(1, (ev.atkLord + ev.helpLord) / 3 + (ev.attacks + ev.helps) / 6);
    return { side: side, affinity: Math.max(-1, Math.min(1, affinity)), confidence: confidence, known: false };
  }

  function evidenceLevel(memory, target) {
    var ev = memory && memory.evidence && memory.evidence[target];
    if (!ev) return 0;
    return ev.atkLord + ev.helpLord + ev.attacks + ev.helps;
  }

  function scoreTarget(state, pid, target, memory, level) {
    if (target == null || target < 0 || target === pid) return -9999;
    var t = state.players[target];
    if (!t || t.dead) return -9999;
    var role = selfRole(state, pid);
    var duel = state.mode === 'duel' || state.duel || role === 'duelist';
    var b = beliefOf(state, pid, target, memory);
    level = level || 2;
    var hurt = (t.maxHp - t.hp) * 2 + (12 - Math.min(12, t.hp));
    var handThreat = Array.isArray(t.hand) ? t.hand.length : (t.hand || 0);
    var equipVal = t.equip ? ((t.equip.weapon ? 2 : 0) + (t.equip.armor ? 2 : 0)) : 0;
    var s = hurt + handThreat * 0.6 + equipVal;
    var lowEvidence = evidenceLevel(memory, target) === 0;
    var round = (memory && memory.round) || state.round || 1;

    if (duel) return s + 10;

    if (role === 'rebel') {
      if (b.side === 'lord') s += 30;
      else if (b.side === 'loyalist') s += 12;
      else if (b.side === 'traitor') s += 8;
      else s += 3; // 未知：仅保持轻微进攻倾向，不集火
    } else if (role === 'loyalist') {
      if (b.side === 'lord' || b.side === 'loyalist') return -9999;
      if (b.side === 'rebel' || b.side === 'traitor') s += 22;
      else s += lowEvidence ? 1 : 4; // 未知保守，避免误伤忠臣
    } else if (role === 'lord') {
      if (b.side === 'loyalist' || b.side === 'lord') return -9999;
      if (b.side === 'rebel' || b.side === 'traitor') s += 24;
      else s += lowEvidence ? 1 : 4;
    } else if (role === 'traitor') {
      var lord = lordSeatOf(state, memory);
      var others = state.players.filter(function (p) { return !p.dead && p.id !== pid && p.id !== lord; });
      if (others.length === 0) {
        if (b.side === 'lord') s += 40; // 清场后单挑主公
      } else {
        if (b.side === 'lord') s -= 40;         // 前期留主公到最后
        else if (b.side === 'rebel') s += 8;    // 仅轻压露头反贼，不主动暴露
        else if (t.hp >= 3) s += 4;
        else s -= 2;
      }
    } else {
      // 无身份信息（异常/单挑）：中性评分
    }

    // 首轮 / 证据不足：非反贼对未知目标降攻击性，优先试探而非打死
    if (lowEvidence && b.side === 'unknown' && role !== 'rebel' && round <= 1) s -= 6;
    if (t.equip && (t.equip.weapon || t.equip.armor)) s += level >= 3 ? 3 : 1;
    return s;
  }

  function bestTargetFrom(state, pid, targets, level, memory) {
    var copy = (targets || []).filter(function (x) { return x >= 0 && x !== pid; }).slice();
    if (!copy.length) return -1;
    copy.sort(function (a, b2) { return scoreTarget(state, pid, b2, memory, level) - scoreTarget(state, pid, a, memory, level); });
    return copy[0];
  }

  function matchesAllow(c, allow) {
    var d = c || {};
    if (allow === 'dodge') return d.sub_type === 'dodge';
    if (allow === 'heal') return d.sub_type === 'heal' || d.sub_type === 'wine';
    if (allow === 'pendant') return d.effect_id === 'EFF_NEGATE_TRICK';
    if (allow === 'strike') return d.sub_type === 'strike';
    return false;
  }
  function decideRespond(state, pid, level) {
    var allow = state.pending.allow;
    var cards = handOf(state, pid).filter(function (c) { return matchesAllow(c, allow); });
    var pass = { type: 'respond', pid: pid, cardUid: null, allow: allow };
    if (!cards.length) return pass;
    // Dodge / heal / pendant: always respond. Strike (duel / nightfall): conserve.
    if (allow === 'strike') {
      if (level === 1 && rnd() < 0.35) return pass;
      if (level >= 2 && state.players[pid].hp >= 4 && rnd() < 0.5) return pass;
    }
    if (allow === 'pendant' && level >= 2 && rnd() < 0.25) return pass;
    return { type: 'respond', pid: pid, cardUid: cards[0].card_id || cards[0].uid, allow: allow };
  }
  function decideDiscard(state, pid) {
    var h = handOf(state, pid).slice();
    h.sort(function (a, b) { return cardValue(a) - cardValue(b); });
    var c = h[0] || (state.legal[0] && state.legal[0].cardUid);
    if (!c) return { type: 'pass', pid: pid };
    return { type: 'discard', pid: pid, cardUids: [c.card_id || c.uid] };
  }
  function decideChoose(state, pid, level) {
    var opts = state.pending.options || [];
    if (!opts.length) return { type: 'choose', pid: pid, option: null };
    var best = opts[0], bestScore = -999;
    var me = (state.players && state.players[pid]) || {};
    for (var i = 0; i < opts.length; i++) {
      var o = opts[i];
      var s = (o.key === 'heal' ? 10 : 0) + (o.key === 'paradox' ? 8 : 0) +
              (o.zone && o.zone.indexOf('equip:') === 0 ? 3 : 0) + (o.choice === 'hand' ? 1 : 0) + rnd();
      // 五管线阶段入口询问：可选技收益为正时发动；赌运在体力宽裕时继续押注
      if (o.key === 'stage_yes') s += (level === 1 ? 2 : 6);
      if (o.key === 'gamble_continue') s += (Number(me.hp) >= 3 ? 7 : (Number(me.hp) >= 2 ? 2 : -8));
      if (o.key === 'gamble_stop') s += 4;
      if (s > bestScore) { bestScore = s; best = o; }
    }
    return { type: 'choose', pid: pid, option: best };
  }
  function skillScore(state, pid, level, a) {
    var hand = handOf(state, pid);
    var spec = (QBS && QBS.Core && QBS.Core.Data && QBS.Core.Data.skillById &&
                QBS.Core.Data.skillById[a.skillId]) || {};
    var cost = String(spec.cost || '');
    var effs = (spec.effects || []).join('|');
    var sc = 0;
    var m = /discard_hand:(\d+)/.exec(cost);
    if (m) {
      var need = Number(m[1]) || 1;
      if (hand.length <= need) return -100; // 弃完就没手牌可用，不发动
      sc += hand.length >= need + 2 ? 3 : 1;
    }
    if (/EFF_ADD_MARKER/.test(effs)) sc += 2;
    if (/EFF_EXTRA_TARGET/.test(effs) || /EFF_DAMAGE_MOD/.test(effs)) sc += 3;
    if (/EFF_DRAW/.test(effs)) sc += 2;
    if (a.targets && a.targets.length) sc += 1;
    if (level >= 3 && /SOLDIER/.test(effs)) {
      // 困难：有开火在手时优先存士兵标记，便于额外指定目标
      if (hand.some(function (c) { return /strike/.test(c.sub_type || ''); })) sc += 3;
    }
    return sc + rnd() * (level >= 3 ? 0.5 : 2);
  }
  function chooseManualSkill(state, pid, level, manual, memory) {
    if (level === 1) {
      // 简单：偶尔随手发动，且不挑最优
      return rnd() < 0.4 ? manual[Math.floor(rnd() * manual.length)] : null;
    }
    var scored = manual.map(function (a) { return { a: a, s: skillScore(state, pid, level, a) }; });
    scored.sort(function (x, y) { return y.s - x.s; });
    var best = scored[0];
    if (best.s < -50) return null;
    if (level === 2) return rnd() < 0.85 ? best.a : null; // 一般：像正常玩家稳定发动
    return best.a;                                         // 困难：始终按收益灵活发动
  }

  var ATTACK_KEYS = ['strike', 'strike_fire', 'strike_thunder', 'duel', 'requisition', 'purge',
    'nightfall', 'barrage', 'borrowed_blade', 'reverse', 'scorched', 'purify_fire', 'chain'];
  var CONTROL_KEYS = ['reverse', 'scorched', 'purge', 'requisition', 'chain', 'paradox',
    'nightfall', 'barrage', 'duel', 'borrowed_blade'];

  function decidePlay(state, pid, level, memory) {
    // Manual active skills are bounded once per turn by the engine.
    var manual = (state.legal || []).filter(function (a) { return a.type === 'skill'; });
    if (manual.length) {
      var chosenSkill = chooseManualSkill(state, pid, level, manual, memory);
      if (chosenSkill) {
        // 主动技目标：从合法目标里挑一个（按身份信念选最优），不要把所有候选一并传给引擎
        var sTs = chosenSkill.targets || [];
        if (sTs.length > 1) {
          var sBest = sTs[0], sBestScore = -999;
          for (var si = 0; si < sTs.length; si++) {
            var ssc = scoreTarget(state, pid, sTs[si], memory, level) + (level >= 3 ? 0 : rnd() * 2);
            if (ssc > sBestScore) { sBestScore = ssc; sBest = sTs[si]; }
          }
          return Object.assign({}, chosenSkill, { targets: [sBest] });
        }
        return chosenSkill;
      }
    }
    var legal = (state.legal || []).filter(function (a) { return a.type === 'play'; });
    if (!legal.length) return { type: 'pass', pid: pid };
    var me = state.players[pid];
    var role = selfRole(state, pid);
    if (level === 1 && rnd() < 0.3) return { type: 'pass', pid: pid };

    // Heal when wounded
    if (me.hp <= me.maxHp - 2) {
      var heals = legal.filter(function (a) { return a.cardName === 'heal'; });
      if (heals.length) return heals[0];
    }
    // Draw / equip first
    var value = legal.filter(function (a) {
      var hc = handOf(state, pid).filter(function (c) { return (c.card_id || c.uid) === a.cardUid; })[0];
      return a.cardName === 'paradox' || (hc && hc.category === 'equip');
    });
    if (value.length && rnd() < (level >= 2 ? 0.9 : 0.5)) return value[0];

    var attacks = legal.filter(function (a) { return ATTACK_KEYS.indexOf(a.cardName) >= 0; });
    if (!attacks.length) return legal[0];

    // 首轮 / 证据不足：主忠内对未知目标优先使用低承诺的控制牌，保留致命开火
    var round = (memory && memory.round) || state.round || 1;
    var cautious = round <= 1 && role !== 'rebel';

    var best = null, bestScore = -999;
    for (var i = 0; i < attacks.length; i++) {
      var a = attacks[i];
      var ts = (a.targets && a.targets.length) ? a.targets : [-1];
      var sc = -999;
      for (var j = 0; j < ts.length; j++) {
        var tsc = scoreTarget(state, pid, ts[j], memory, level);
        if (cautious) {
          var b = beliefOf(state, pid, ts[j], memory);
          if (b.side === 'unknown' && evidenceLevel(memory, ts[j]) === 0) {
            // 未知目标：控制牌保留信息收益，致命开火降权
            sc = Math.max(sc, CONTROL_KEYS.indexOf(a.cardName) >= 0 ? tsc + 3 : tsc - 5);
          } else {
            sc = Math.max(sc, tsc);
          }
        } else {
          sc = Math.max(sc, tsc);
        }
      }
      sc += rnd() * (level >= 3 ? 1 : 4);
      if (sc > bestScore) { bestScore = sc; best = a; }
    }
    if (!best) return legal[0];

    // 保守局面下若最高分动作仍是对未知目标的致命开火，简单/一般难度倾向过牌留牌
    var chosen = bestTargetFrom(state, pid, best.targets, level, memory);
    if (cautious && chosen >= 0) {
      var cb = beliefOf(state, pid, chosen, memory);
      if (cb.side === 'unknown' && evidenceLevel(memory, chosen) === 0 &&
          ATTACK_KEYS.indexOf(best.cardName) >= 0 && CONTROL_KEYS.indexOf(best.cardName) < 0 &&
          level < 3 && rnd() < (level === 1 ? 0.6 : 0.3)) {
        return { type: 'pass', pid: pid };
      }
    }

    var chosenCard = handOf(state, pid).filter(function (c) {
      return (c.card_id || c.uid) === best.cardUid;
    })[0];
    var allTargets = chosenCard && (chosenCard.targeting === 'all' || chosenCard.targeting === 'all_other');
    return { type: 'play', pid: pid, cardUid: best.cardUid,
             targets: allTargets ? best.targets : (chosen >= 0 ? [chosen] : best.targets) };
  }

  function aiDecide(state, pid, level, memory) {
    level = Math.max(1, Math.min(3, Number(level) || 2));
    if (!memory) memory = createMemory(); // 向后兼容：无 memory 也能合法决策（信念为中性未知）
    try {
      if (!state || !state.players || !state.players[pid]) return { type: 'pass', pid: pid || 0 };
      if (state.gameOver) return { type: 'pass', pid: pid };
      if (Number(state.round) > 0) memory.round = Number(state.round);
      var pend = state.pending;
      if (pend && pend.pid === pid) {
        if (pend.type === 'respond') return decideRespond(state, pid, level);
        if (pend.type === 'discard') return decideDiscard(state, pid, level);
        if (pend.type === 'choose') return decideChoose(state, pid, level);
        if (pend.type === 'play') return decidePlay(state, pid, level, memory);
      }
      return { type: 'pass', pid: pid };
    } catch (e) {
      return { type: 'pass', pid: pid };
    }
  }
  AI.aiDecide = aiDecide;
  AI.createMemory = createMemory;
  AI.observe = observe;
  AI.beliefOf = beliefOf;
  AI.scoreTarget = scoreTarget;
  AI.levelName = function (n) { return 'level.' + (Number(n) || 2); };
  return AI;
});
