/*
 * 七步杀 · 行动展示与结算可见性（docs/七步杀-行动展示与结算可见性提示词.md P0→P3）
 * 引擎同步算完 → EventLog(seq/delta) → 播放器异步消费 → 中央展示/指向线/播报/战报/阶段
 * 硬规则：结算函数中禁止 await 动画；播放器只表现，不写回逻辑状态。
 */
(function (root, factory) {
  var ns = (typeof globalThis !== 'undefined' ? globalThis.QBS : null) || (root && root.QBS) || {};
  if (typeof globalThis !== 'undefined') globalThis.QBS = ns;
  if (root) root.QBS = ns;
  var out = ns.ActionFX = ns.ActionFX || {};
  if (typeof module === 'object' && module.exports) module.exports = out;
  factory(out, ns, root);
})(typeof globalThis !== 'undefined' ? globalThis : this, function (A, QBS, root) {
  'use strict';

  var DUR = {
    TURN_START: 600, CARD_PLAYED: 900, CARD_RESPONDED: 700, NO_RESPONSE: 500,
    SKILL_ACTIVATED: 800, DAMAGE: 500, HEAL: 500, JUDGE_REVEAL: 1300,
    DYING: 1200, DEATH: 1000, EQUIP: 600, PHASE_CHANGE: 180
  };
  var TYPE_BY_EV = {
    turnStart: 'TURN_START', playCard: 'CARD_PLAYED', dodge: 'CARD_RESPONDED',
    damage: 'DAMAGE', peach: 'HEAL', skill: 'SKILL_ACTIVATED', equip: 'EQUIP',
    judge: null, kill: 'DEATH', draw: 'DRAW'
  };
  var events = [], seq = 0, lastPlayedSeq = 0;
  var queue = [], playing = false, speed = 1.0, chainStart = 0, chainMs = 0;
  var timer = null, selfPid = 0, stageRoot = null, collapsed = false, enabled = true;

  function doc() { return root && root.document ? root.document : null; }
  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c];
    });
  }
  function resolver() { return QBS.DisplayResolver; }
  function playerName(pid, state) {
    var D = resolver();
    return D ? D.player(pid, state) : ('角色' + (Number(pid) + 1));
  }
  function cardName(card) {
    var D = resolver();
    return D ? D.card(card) : (card && (card.displayName || card.name) || '');
  }
  function stateRef() { return QBS.Main && QBS.Main.game && QBS.Main.game() ? QBS.Main.game().getState(selfPid) : null; }

  function push(type, data) {
    var ev = Object.assign({ seq: ++seq, type: type, actor_id: null, target_ids: [], ts: Date.now() }, data || {});
    events.push(ev);
    if (events.length > 400) events.shift();
    return ev;
  }
  function capture(evName, payload, state) {
    if (!enabled || !payload) return null;
    var type = TYPE_BY_EV[evName];
    if (!type) return null;
    var st = state || stateRef();
    var actor = payload.pid != null ? payload.pid : payload.source;
    var targets = payload.pid != null ? [payload.pid] : [];
    var data = { actor_id: actor == null ? null : actor, target_ids: targets,
                 card_id: payload.card && (payload.card.card_id || payload.card.name_key) || null,
                 skill_id: payload.skill_id || null, value: payload.amount || null, delta: payload.delta || null };
    if (type === 'DAMAGE' && payload.delta) {
      data.delta = { before: payload.delta.before + '/' + payload.delta.maxHp,
                     after: payload.delta.after + '/' + payload.delta.maxHp,
                     maxHp: payload.delta.maxHp };
    }
    if (type === 'CARD_PLAYED' && payload.card) data.cardName = cardName(payload.card);
    if (type === 'CARD_RESPONDED' && payload.card) data.cardName = cardName(payload.card);
    var e = push(type, data);
    if (type === 'CARD_PLAYED' && payload.card && payload.card.targets) {
      e.target_ids = payload.card.targets.slice();
    }
    enqueue(e, st);
    return e;
  }
  function captureLog(eventName, p, state) {
    if (!enabled || !p || !p.data) return null;
    // HP_CHANGE 由 emit('damage') / emit('peach') 统一产生（带引擎记录的 delta），此处不重复入队
    var map = { PASS_RESPONSE: 'NO_RESPONSE',
                EQUIP: 'EQUIP', JUDGE_REVEAL: 'JUDGE_REVEAL', MARK_ADD: 'MARK_ADD', MARK_EXPIRE: 'MARK_EXPIRE' };
    var type = map[eventName];
    if (!type) return null;
    var e = push(type, { actor_id: p.data.src != null ? p.data.src : null,
                         target_ids: p.data.dst != null ? [p.data.dst] : [],
                         value: p.data.value, detail: p.line });
    if (p.data.card) e.cardName = cardName(p.data.card); // 判定牌等需显示本作牌名，禁止「【牌】」占位
    enqueue(e, state || stateRef());
    return e;
  }
  function copy(event, state) {
    var D = resolver();
    var t = event.target_ids || [];
    var actor = event.actor_id != null ? playerName(event.actor_id, state) : '';
    var tgt = t.length ? playerName(t[0], state) : '';
    var card = event.cardName || (event.card_id ? cardName(event.card_id) : '');
    if (D && event.type === 'CARD_PLAYED' && actor && tgt && card) {
      try { return D.action('action.strike', { target: tgt, card: card }, state); } catch (e) {}
    }
    switch (event.type) {
      case 'CARD_PLAYED': return actor ? (actor + ' 使用【' + (card || '牌') + '】' + (tgt ? ' → ' + tgt : '')) : '打出【' + (card || '牌') + '】';
      case 'CARD_RESPONDED': return (actor || '角色') + ' 打出【' + (card || '闪避') + '】抵消';
      case 'NO_RESPONSE': return (tgt || actor || '角色') + ' 未响应';
      case 'DAMAGE': {
        var d = event.delta;
        var hp = d ? ('（' + d.before + ' → ' + d.after + '）') : '';
        return (tgt || actor || '角色') + ' 受到 ' + (event.value || 1) + ' 点伤害' + hp;
      }
      case 'HEAL': {
        var dh = event.delta;
        var hph = dh ? ('（' + dh.before + ' → ' + dh.after + '）') : '';
        return (tgt || actor || '角色') + ' 回复 ' + (event.value || 1) + ' 点体力' + hph;
      }
      case 'SKILL_ACTIVATED': return (actor || '角色') + ' 发动技能';
      case 'EQUIP': return (actor || tgt || '角色') + ' 装备【' + (card || '装备') + '】';
      case 'JUDGE_REVEAL': return '判定牌为【' + (card || '牌') + '】';
      case 'DYING': return (tgt || '角色') + ' 进入濒死';
      case 'DEATH': return (tgt || '角色') + ' 阵亡';
      case 'TURN_START': return '—— 第 ' + (event.round || '') + ' 轮 · ' + (actor || '角色') + ' 的回合 ——';
      default: return (actor ? actor + ' ' : '') + (event.detail || '行动');
    }
  }
  function focusFor(e) {
    return (e.actor_id === selfPid || (e.target_ids || []).indexOf(selfPid) >= 0) ? 1.0 : 0.55;
  }
  function durFor(e) {
    // 判定牌固定停留 1.3 秒（≥1.2s）：不随播放倍速、主次视角或连播压缩缩短
    if (e.type === 'JUDGE_REVEAL') return 1300;
    var base = DUR[e.type] || 500;
    if (e.type === 'CARD_PLAYED' && e.actor_id === selfPid) base = 600;
    var d = base * focusFor(e) / speed;
    if (chainMs > 6000) d *= 0.6;
    return Math.max(80, Math.round(d));
  }
  function enqueue(e, state) {
    e._text = copy(e, state);
    queue.push(e);
    if (queue.length > 12) speed = 2.0;
    if (!playing) next();
  }
  function next() {
    if (!queue.length) { playing = false; timer = null; return; }
    playing = true;
    if (!chainStart || Date.now() - chainStart > 4000) { chainStart = Date.now(); chainMs = 0; }
    var e = queue.shift();
    var ms = durFor(e);
    chainMs += ms;
    lastPlayedSeq = Math.max(lastPlayedSeq, e.seq);
    emitPhase(e, 'start');
    paint(e, ms);
    timer = root.setTimeout(function () {
      emitPhase(e, 'end');
      next();
    }, ms);
  }
  function emitPhase(e, phase) {
    if (!root || typeof root.dispatchEvent !== 'function') return;
    try {
      root.dispatchEvent(new CustomEvent('qbs:event', { detail: { event: e, phase: phase } }));
    } catch (err) {}
  }
  function host() {
    var d = doc();
    if (!d) return null;
    if (!stageRoot) {
      stageRoot = d.getElementById('qbs-action-fx');
      if (!stageRoot) {
        stageRoot = d.createElement('div');
        stageRoot.id = 'qbs-action-fx';
        (d.getElementById('stage') || d.body).appendChild(stageRoot);
      }
    }
    return stageRoot;
  }
  function paint(e, ms) {
    if (e.type === 'TURN_START') banner(e._text);
    if (e.type === 'JUDGE_REVEAL') showCard(e, ms, 'is-judge');
    if (e.type === 'CARD_PLAYED' || e.type === 'CARD_RESPONDED') showCard(e, ms);
    if (e.type === 'DAMAGE' || e.type === 'CARD_PLAYED') attackLine(e, ms);
    broadcast(e._text, Math.max(2000, ms));
    appendLog(e);
  }
  function banner(text) {
    var h = host(); if (!h) return;
    var node = h.querySelector('.qbs-turn-banner');
    if (!node) { node = doc().createElement('div'); node.className = 'qbs-turn-banner'; h.appendChild(node); }
    node.textContent = text;
    node.classList.add('show');
    root.setTimeout(function () { node.classList.remove('show'); }, 600);
  }
  function broadcast(text, ms) {
    var h = host(); if (!h) return;
    var node = h.querySelector('.qbs-action-broadcast');
    if (!node) { node = doc().createElement('div'); node.className = 'qbs-action-broadcast'; h.appendChild(node); }
    node.textContent = text;
    node.classList.add('show');
    root.setTimeout(function () { node.classList.remove('show'); }, Math.min(2000, ms || 2000));
  }
  function showCard(e, ms, extraCls) {
    var h = host(); if (!h) return;
    var zone = h.querySelector('.qbs-play-zone');
    if (!zone) { zone = doc().createElement('div'); zone.className = 'qbs-play-zone'; h.appendChild(zone); }
    var card = doc().createElement('div');
    card.className = 'qbs-play-card' + (extraCls ? ' ' + extraCls : '');
    card.innerHTML = '<b>' + esc(e.cardName || '牌') + '</b>';
    zone.appendChild(card);
    while (zone.children.length > 3) zone.removeChild(zone.firstChild);
    root.setTimeout(function () {
      card.classList.add('is-leaving');
      root.setTimeout(function () { if (card.parentNode) card.parentNode.removeChild(card); }, 240);
    }, ms);
  }
  function seatRect(pid) {
    var d = doc(), n = d && d.querySelector('.seat[data-pid="' + pid + '"]');
    return n ? n.getBoundingClientRect() : null;
  }
  function attackLine(e, ms) {
    if (e.type !== 'CARD_PLAYED' || !e.target_ids || !e.target_ids.length) return;
    var h = host(); if (!h) return;
    var a = seatRect(e.actor_id), b = seatRect(e.target_ids[0]);
    if (!a || !b) return;
    var svg = h.querySelector('.qbs-attack-line');
    if (!svg) { svg = doc().createElementNS('http://www.w3.org/2000/svg', 'svg'); svg.setAttribute('class', 'qbs-attack-line'); h.appendChild(svg); }
    var x1 = a.left + a.width / 2, y1 = a.top + a.height / 2, x2 = b.left + b.width / 2, y2 = b.top + b.height / 2;
    var mx = (x1 + x2) / 2, my = (y1 + y2) / 2 - 36;
    svg.innerHTML = '<defs><linearGradient id="qbsLineGrad" x1="0" y1="0" x2="1" y2="0">' +
      '<stop offset="0" stop-color="#C9A227"/><stop offset="1" stop-color="#E8C86A"/></linearGradient>' +
      '<marker id="qbsArrow" markerWidth="12" markerHeight="12" refX="10" refY="6" orient="auto">' +
      '<path d="M0,0 L12,6 L0,12 Z" fill="#E8C86A"/></marker></defs>' +
      '<path d="M' + x1 + ',' + y1 + ' Q' + mx + ',' + my + ' ' + x2 + ',' + y2 +
      '" fill="none" stroke="url(#qbsLineGrad)" stroke-width="3" marker-end="url(#qbsArrow)"/>';
    svg.classList.add('show');
    root.setTimeout(function () { svg.classList.remove('show'); }, Math.min(920, ms));
  }
  function appendLog(e) {
    var h = host(); if (!h) return;
    var panel = h.querySelector('.qbs-battle-log');
    if (!panel) {
      panel = doc().createElement('div'); panel.className = 'qbs-battle-log';
      panel.innerHTML = '<button class="qbs-battle-log-toggle" data-act="battle-log-toggle">战报</button><div class="qbs-battle-log-list"></div>';
      h.appendChild(panel);
      panel.querySelector('.qbs-battle-log-toggle').addEventListener('click', function () {
        collapsed = !collapsed;
        panel.classList.toggle('is-collapsed', collapsed);
      });
    }
    var list = panel.querySelector('.qbs-battle-log-list');
    var row = doc().createElement('div');
    row.className = 'qbs-battle-log-row';
    row.textContent = e._text;
    list.appendChild(row);
    while (list.children.length > 160) list.removeChild(list.firstChild);
    list.scrollTop = list.scrollHeight;
  }
  function skipCurrent() {
    if (timer) { root.clearTimeout(timer); timer = null; }
    next();
  }
  function setSpeed(s) { speed = Math.max(0.7, Math.min(2.0, Number(s) || 1)); }
  function reset() {
    events = []; seq = 0; lastPlayedSeq = 0; queue = []; playing = false; speed = 1.0;
    chainStart = 0; chainMs = 0;
    if (timer) { root.clearTimeout(timer); timer = null; }
    if (stageRoot && stageRoot.parentNode) stageRoot.parentNode.removeChild(stageRoot);
    stageRoot = null;
  }

  A.capture = capture;
  A.captureLog = captureLog;
  A.copy = copy;
  A.push = push;
  A.skipCurrent = skipCurrent;
  A.setSpeed = setSpeed;
  A.reset = reset;
  A.events = function () { return events.slice(); };
  A.since = function (s) { return events.filter(function (e) { return e.seq > s; }); };
  A.lastPlayedSeq = function () { return lastPlayedSeq; };
  A.queueLength = function () { return queue.length; };
  A.setSelf = function (pid) { selfPid = Number(pid) || 0; };
  A.setEnabled = function (v) { enabled = !!v; };
  A.durFor = durFor;
});
