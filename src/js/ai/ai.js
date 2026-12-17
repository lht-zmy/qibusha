/*
 * 七步杀 · AI 决策 ai.js
 * aiDecide(state, pid, level) -> action
 * level: 1 简单 / 2 普通 / 3 困难。只读取 getState 的可见信息，绝不访问引擎内部状态。
 * 保证任何时刻都返回一个合法 action（最差为 pass / 不出）。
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

  function nn(s) { return String(s == null ? '' : s).replace(/[\s「」【】《》：:·]/g, '').trim(); }
  function rnd() { return Math.random(); }
  function pick(arr) { return arr[Math.floor(rnd() * arr.length)]; }
  function handOf(state, pid) {
    var h = state.players[pid].hand;
    return Array.isArray(h) ? h : [];
  }
  function hasCard(state, pid, name) {
    return handOf(state, pid).filter(function (c) { return nn(c.name) === name; });
  }
  function selfRole(state, pid) { return state.players[pid].identity; }

  // 目标优先级：不同身份的 AI 有不同倾向；只使用公开信息（体力、座次、已亮身份）
  function scoreTarget(state, pid, target, level) {
    if (target < 0 || target === pid) return -999;
    var role = selfRole(state, pid);
    var t = state.players[target];
    var s = (t.maxHp - t.hp) * 2 + (12 - t.hp);
    if (role === 'rebel' && target === 0) s += level >= 2 ? 14 : 8;   // 反贼集火主公
    if (role === 'loyalist' && target === 0) s -= 100;                // 忠臣不打主公
    if (role === 'lord' && target === 0) s -= 100;
    if (role === 'traitor') {
      var alive = state.players.filter(function (p) { return !p.dead && p.id !== 0 && p.id !== pid; });
      if (alive.length === 0 && target === 0) s += 20;                // 单挑主公
      else if (target === 0) s -= 40;
      else s += (t.hp >= 3 ? 6 : 0);
    }
    if (t.identity === 'lord' && role !== 'loyalist' && role !== 'lord') s += 6;
    if (t.equip && (t.equip.weapon || t.equip.armor)) s += level >= 3 ? 3 : 1;
    return s;
  }
  function bestTarget(state, pid, level, candidates) {
    var arr = (candidates || []).filter(function (x) { return x >= 0 && x !== pid; });
    if (!arr.length) return -1;
    arr.sort(function (a, b) { return scoreTarget(state, pid, b, level) - scoreTarget(state, pid, a, level); });
    return arr[0];
  }

  function valueOfCard(c) {
    var n = nn(c.name);
    if (n === '闪') return 1;
    if (n === '杀') return 3;
    if (n === '桃') return 6;
    if (n === '酒') return 4;
    if (n === '无懈可击') return 5;
    if (n === '无中生有') return 7;
    if (c.type === 'equip') return 6;
    if (['南蛮入侵', '万箭齐发'].indexOf(n) >= 0) return 8;
    return 5;
  }

  function decideRespond(state, pid, level) {
    var allow = state.pending.allow;
    var h = handOf(state, pid);
    var map = { dodge: '闪', peach: '桃', wuxie: '无懈可击', slash: '杀' };
    var want = map[allow];
    var cards = h.filter(function (c) { return nn(c.name) === want; });
    if (!cards.length) return { type: 'respond', pid: pid, cardUid: null, allow: allow };

    if (allow === 'slash') {
      var p = state.players[pid];
      // 简单 AI 有概率留杀；困难 AI 血少时一定出杀
      if (level === 1 && rnd() < 0.35) return { type: 'respond', pid: pid, cardUid: null, allow: allow };
      if (level >= 2 && p.hp >= 4 && rnd() < 0.5) return { type: 'respond', pid: pid, cardUid: null, allow: allow };
    }
    if (allow === 'wuxie' && level >= 2 && state.players[pid].hp >= 3 && rnd() < 0.3) {
      return { type: 'respond', pid: pid, cardUid: null, allow: allow };
    }
    return { type: 'respond', pid: pid, cardUid: cards[0].uid, allow: allow };
  }

  function decideDiscard(state, pid, level) {
    var h = handOf(state, pid).slice();
    h.sort(function (a, b) { return valueOfCard(a) - valueOfCard(b); });
    var c = h[0] || (state.legal[0] && state.legal[0].cardUid);
    if (!c) return { type: 'pass', pid: pid };
    return { type: 'discard', pid: pid, cardUids: [c.uid] };
  }

  function decideChoose(state, pid, level) {
    var opts = state.pending.options || [];
    if (!opts.length) return { type: 'choose', pid: pid, option: null };
    var best = opts[0];
    var bestScore = -999;
    for (var i = 0; i < opts.length; i++) {
      var o = opts[i];
      var s = (o.name === '桃' ? 10 : 0) + (o.name === '无中生有' ? 8 : 0) +
              (o.type === 'equip' ? 5 : 0) + Math.random();
      if (o.label && /桃/.test(o.label)) s += 8;
      if (s > bestScore) { bestScore = s; best = o; }
    }
    return { type: 'choose', pid: pid, option: best };
  }

  function decidePlay(state, pid, level) {
    var legal = (state.legal || []).filter(function (a) { return a.type === 'play'; });
    if (!legal.length) return { type: 'pass', pid: pid };
    var me = state.players[pid];

    if (level === 1 && rnd() < 0.3) return { type: 'pass', pid: pid };

    // 优先回复体力
    if (me.hp <= me.maxHp - 2) {
      var peach = legal.filter(function (a) { return nn(a.cardName || a.name) === '桃'; });
      if (peach.length) return peach[0];
    }
    // 过牌 / 装备
    var valuable = legal.filter(function (a) {
      var n = nn(a.cardName || a.name || '');
      return n === '无中生有' || (state.players[pid].hand || []).some(function (c) {
        return c.uid === a.cardUid && c.type === 'equip';
      });
    });
    if (valuable.length && rnd() < (level >= 2 ? 0.9 : 0.5)) return valuable[0];

    var attacks = legal.filter(function (a) {
      var n = nn(a.cardName || a.name || '');
      return ['杀', '决斗', '顺手牵羊', '过河拆桥', '南蛮入侵', '万箭齐发', '借刀杀人', '乐不思蜀', '兵粮寸断'].indexOf(n) >= 0;
    });
    if (!attacks.length) return legal[0];

    // 按目标评分选最优动作
    var best = null;
    var bestScore = -999;
    for (var i = 0; i < attacks.length; i++) {
      var a = attacks[i];
      var ts = (a.targets && a.targets.length) ? a.targets : [-1];
      var sc = -999;
      for (var j = 0; j < ts.length; j++) sc = Math.max(sc, scoreTarget(state, pid, ts[j], level));
      sc += Math.random() * (level >= 3 ? 1 : 4);
      if (sc > bestScore) { bestScore = sc; best = a; }
    }
    if (!best) return legal[0];
    var chosen = best.targets && best.targets.length ? bestTargetFrom(state, pid, best.targets, level) : -1;
    return { type: 'play', pid: pid, cardUid: best.cardUid, targets: chosen >= 0 ? [chosen] : best.targets };
  }
  function bestTargetFrom(state, pid, targets, level) {
    var copy = targets.slice();
    copy.sort(function (a, b) { return scoreTarget(state, pid, b, level) - scoreTarget(state, pid, a, level); });
    return copy[0];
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
      // 最后防线：任何异常都必须给出可推进的动作
      return { type: 'pass', pid: pid };
    }
  }

  AI.aiDecide = aiDecide;
  AI.levelName = function (n) { return ({ 1: '简单', 2: '普通', 3: '困难' })[n] || '普通'; };
  return AI;
});
