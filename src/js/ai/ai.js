/*
 * Qibusha v2 - AI Decision Layer
 * ---------------------------------------------------------------------------
 * aiDecide(state, pid, level) -> action
 * Uses ONLY getState() visible information and English IDs from cards.json.
 * No Chinese literals, no engine internals, always returns a legal action.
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

  function scoreTarget(state, pid, target, level) {
    if (target < 0 || target === pid) return -999;
    var role = selfRole(state, pid);
    var t = state.players[target];
    if (state.mode === 'duel' || role === 'duelist') {
      return (t.maxHp - t.hp) * 3 + (10 - t.hp) + (t.hand === 0 ? 4 : 0);
    }
    var s = (t.maxHp - t.hp) * 2 + (12 - t.hp);
    if (role === 'rebel' && target === 0) s += level >= 2 ? 14 : 8;
    if (role === 'loyalist' && target === 0) s -= 100;
    if (role === 'lord' && target === 0) s -= 100;
    if (role === 'traitor') {
      var alive = state.players.filter(function (p) { return !p.dead && p.id !== 0 && p.id !== pid; });
      if (alive.length === 0 && target === 0) s += 20;
      else if (target === 0) s -= 40;
      else s += (t.hp >= 3 ? 6 : 0);
    }
    if (t.identity === 'lord' && role !== 'loyalist' && role !== 'lord') s += 6;
    if (t.equip && (t.equip.weapon || t.equip.armor)) s += level >= 3 ? 3 : 1;
    return s;
  }
  function bestTargetFrom(state, pid, targets, level) {
    var copy = (targets || []).filter(function (x) { return x >= 0 && x !== pid; }).slice();
    if (!copy.length) return -1;
    copy.sort(function (a, b) { return scoreTarget(state, pid, b, level) - scoreTarget(state, pid, a, level); });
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
  function decideChoose(state, pid) {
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
  function chooseManualSkill(state, pid, level, manual) {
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
  function decidePlay(state, pid, level) {
    // Manual active skills are bounded once per turn by the engine.
    var manual = (state.legal || []).filter(function (a) { return a.type === 'skill'; });
    if (manual.length) {
      var chosenSkill = chooseManualSkill(state, pid, level, manual);
      if (chosenSkill) {
        // 主动技目标：从合法目标里挑一个（优先选敌方/低体力者），不要把所有候选一并传给引擎
        var sTs = chosenSkill.targets || [];
        if (sTs.length > 1) {
          var sBest = sTs[0], sBestScore = -999;
          for (var si = 0; si < sTs.length; si++) {
            var ssc = scoreTarget(state, pid, sTs[si], level) + (level >= 3 ? 0 : rnd() * 2);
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

    var attacks = legal.filter(function (a) {
      return ['strike', 'strike_fire', 'strike_thunder', 'duel', 'requisition', 'purge',
              'nightfall', 'barrage', 'borrowed_blade', 'reverse', 'scorched', 'purify_fire',
              'chain'].indexOf(a.cardName) >= 0;
    });
    if (!attacks.length) return legal[0];
    var best = null, bestScore = -999;
    for (var i = 0; i < attacks.length; i++) {
      var a = attacks[i];
      var ts = (a.targets && a.targets.length) ? a.targets : [-1];
      var sc = -999;
      for (var j = 0; j < ts.length; j++) sc = Math.max(sc, scoreTarget(state, pid, ts[j], level));
      sc += rnd() * (level >= 3 ? 1 : 4);
      if (sc > bestScore) { bestScore = sc; best = a; }
    }
    if (!best) return legal[0];
    var chosen = bestTargetFrom(state, pid, best.targets, level);
    var chosenCard = handOf(state, pid).filter(function (c) {
      return (c.card_id || c.uid) === best.cardUid;
    })[0];
    var allTargets = chosenCard && (chosenCard.targeting === 'all' || chosenCard.targeting === 'all_other');
    return { type: 'play', pid: pid, cardUid: best.cardUid,
             targets: allTargets ? best.targets : (chosen >= 0 ? [chosen] : best.targets) };
  }
  function aiDecide(state, pid, level) {
    level = Math.max(1, Math.min(3, Number(level) || 2));
    try {
      if (!state || !state.players || !state.players[pid]) return { type: 'pass', pid: pid || 0 };
      if (state.gameOver) return { type: 'pass', pid: pid };
      var pend = state.pending;
      if (pend && pend.pid === pid) {
        if (pend.type === 'respond') return decideRespond(state, pid, level);
        if (pend.type === 'discard') return decideDiscard(state, pid, level);
        if (pend.type === 'choose') return decideChoose(state, pid, level);
        if (pend.type === 'play') return decidePlay(state, pid, level);
      }
      return { type: 'pass', pid: pid };
    } catch (e) {
      return { type: 'pass', pid: pid };
    }
  }
  AI.aiDecide = aiDecide;
  AI.levelName = function (n) { return 'level.' + (Number(n) || 2); };
  return AI;
});
