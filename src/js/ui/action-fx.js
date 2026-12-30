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

  // 节奏参考三国杀手游：打出牌约 1s、伤害结算 0.7s、技能触发 0.9s、阵亡 1.1s
  var DUR = {
    TURN_START: 900, CARD_PLAYED: 1050, CARD_RESPONDED: 850, NO_RESPONSE: 650,
    SKILL_ACTIVATED: 950, DAMAGE: 700, HEAL: 650, JUDGE_REVEAL: 1300,
    DYING: 1200, DEATH: 1100, EQUIP: 800, PHASE_CHANGE: 200, DRAW: 120, CARD_GAINED: 950
  };
  var TYPE_BY_EV = {
    turnStart: 'TURN_START', playCard: 'CARD_PLAYED', useCard: 'CARD_PLAYED', dodge: 'CARD_RESPONDED',
    damage: 'DAMAGE', peach: 'HEAL', skill: 'SKILL_ACTIVATED', equip: 'EQUIP',
    judge: null, kill: 'DEATH', draw: 'DRAW', gainCard: 'CARD_GAINED'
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
    if (evName === 'skill' && payload.kind === 'showHand') return null;
    var type = TYPE_BY_EV[evName];
    if (!type) return null;
    var st = state || stateRef();
    var actor = payload.pid != null ? payload.pid : payload.source;
    var targets = payload.pid != null ? [payload.pid] : [];
    // useCard（引擎新增的主动用牌事件）与带 targets 的 playCard 必须把目标写进 target_ids，才能画指向箭头
    if (Array.isArray(payload.targets)) targets = payload.targets.slice();
    else if (payload.target != null) targets = [payload.target];
    var data = { actor_id: actor == null ? null : actor, target_ids: targets,
                 card_id: payload.card && (payload.card.card_id || payload.card.name_key) || null,
                 skill_id: payload.skill_id || null, value: payload.amount || null, delta: payload.delta || null };
    if (payload.card) {
      data.suit = payload.card.suit || null;
      data.rankLabel = payload.card.rank_label || (payload.card.rank != null ? String(payload.card.rank) : null);
      data.cardType = payload.card.sub_type || payload.card.category || null;
    }
    if (type === 'DAMAGE' && payload.delta) {
      data.delta = { before: payload.delta.before + '/' + payload.delta.maxHp,
                     after: payload.delta.after + '/' + payload.delta.maxHp,
                     maxHp: payload.delta.maxHp };
    }
    if (type === 'CARD_PLAYED' && payload.card) data.cardName = cardName(payload.card);
    if (type === 'CARD_RESPONDED' && payload.card) data.cardName = cardName(payload.card);
    if (type === 'SKILL_ACTIVATED') data.skillName = payload.name || payload.skillName || null;
    if (type === 'TURN_START') data.round = payload.round != null ? payload.round : (st && st.round != null ? st.round : null);
    // v1.0.21：阵亡事件带上身份，播报「XX 阵亡（身份：反贼）」
    if (type === 'DEATH' && payload.roleName) data.roleName = payload.roleName;
    // 某些事件 actor 不应指向自身目标：伤害事件的 pid 是受击者，来源是 source
    if (type === 'DAMAGE' && payload.source != null) data.actor_id = payload.source;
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
    if (D && event.type === 'CARD_PLAYED' && actor && tgt && card && (event.target_ids || []).indexOf(event.actor_id) < 0) {
      try {
        var line = D.action('action.strike', { target: tgt, card: card }, state);
        if (line) return actor + ' ' + line;
      } catch (e) {}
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
      case 'SKILL_ACTIVATED':
        if (event.skill_id === 'skill_aiersi_wufalunzheng') {
          return (actor || '角色') + ' 触发【无法论证】：七悖论齐备，本回合结束时死亡';
        }
        return (actor || '角色') + ' 发动技能' + (event.skillName ? '【' + event.skillName + '】' : '');
      case 'CARD_GAINED': return (actor || '角色') + ' 从 ' + (tgt || '目标') + ' 随机获得【' + (card || '牌') + '】';
      case 'DRAW': return (actor || '角色') + ' 摸牌';
      case 'EQUIP': return (actor || tgt || '角色') + ' 装备【' + (card || '装备') + '】';
      case 'JUDGE_REVEAL': return '判定牌为【' + (card || '牌') + '】';
      case 'DYING': return (tgt || '角色') + ' 进入濒死';
      case 'DEATH': return (tgt || '角色') + ' 阵亡' + (event.roleName ? '（身份：' + event.roleName + '）' : '');
      case 'TURN_START': return '—— 第 ' + (event.round || '') + ' 轮 · ' + (actor || '角色') + ' 的回合 ——';
      default: return (actor ? actor + ' ' : '') + (event.detail || '行动');
    }
  }
  function focusFor(e) {
    // 其他电脑角色行动不再压到 0.55 倍看不清：给 0.85 倍，涉及自己时满速
    return (e.actor_id === selfPid || (e.target_ids || []).indexOf(selfPid) >= 0) ? 1.0 : 0.85;
  }
  function durFor(e) {
    // 判定牌固定停留 1.3 秒（≥1.2s）：不随播放倍速、主次视角或连播压缩缩短
    if (e.type === 'JUDGE_REVEAL') return 1300;
    var base = DUR[e.type] || 500;
    if (e.type === 'CARD_PLAYED' && e.actor_id === selfPid) base = 680;
    if (e.type === 'CARD_RESPONDED' && e.actor_id === selfPid) base = 620;
    var d = base * focusFor(e) / speed;
    return Math.max(80, Math.round(d));
  }
  function enqueue(e, state) {
    e._text = copy(e, state);
    queue.push(e);
    // 不再因为队列变长而偷偷加速：主循环会等待队列播完再推进下一步，保证每一步都看得清
    if (!playing) next();
  }
  function next() {
    if (!queue.length) { playing = false; timer = null; emitIdle(); return; }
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
      timer = null;
      next();
    }, ms);
  }
  function emitIdle() {
    if (!root || typeof root.dispatchEvent !== 'function') return;
    try { root.dispatchEvent(new CustomEvent('qbs:fx-idle')); } catch (err) {}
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
    if (e.type === 'TURN_START') banner(e._text, ms);
    if (e.type === 'JUDGE_REVEAL') showCard(e, ms, 'is-judge');
    if (e.type === 'CARD_PLAYED' || e.type === 'CARD_RESPONDED' || e.type === 'CARD_GAINED') showCard(e, ms);
    if (e.type === 'SKILL_ACTIVATED') showSkill(e, ms);
    if (e.type === 'DAMAGE') flashSeat(e.target_ids && e.target_ids[0], 'fx-hit');
    if (e.type === 'HEAL') flashSeat(e.target_ids && e.target_ids[0], 'fx-heal');
    if (e.type === 'DYING') phaseFlash('qbs-phase-dying', Math.max(700, Math.min(1200, ms)));
    if (e.type === 'DEATH') phaseFlash('qbs-phase-death', Math.max(900, Math.min(1400, ms)));
    if (e.type === 'CARD_PLAYED' || e.type === 'DAMAGE' || e.type === 'SKILL_ACTIVATED') attackLine(e, ms);
    broadcast(e._text, Math.max(2400, ms));
    appendLog(e);
  }
  function phaseFlash(cls, ms) {
    var h = host(); if (!h) return;
    h.classList.remove('qbs-phase-death', 'qbs-phase-dying', 'qbs-phase-heal');
    h.classList.add(cls);
    root.setTimeout(function () { h.classList.remove(cls); }, ms);
  }
  function banner(text, ms) {
    var h = host(); if (!h) return;
    var node = h.querySelector('.qbs-turn-banner');
    if (!node) { node = doc().createElement('div'); node.className = 'qbs-turn-banner'; h.appendChild(node); }
    node.textContent = text;
    node.classList.remove('show');
    void node.offsetWidth; // 重置动画，让连续回合横幅每次都能完整滑入
    node.classList.add('show');
    root.setTimeout(function () { node.classList.remove('show'); }, Math.max(800, Math.min(1400, ms || 900)));
  }
  function broadcast(text, ms) {
    var h = host(); if (!h) return;
    var node = h.querySelector('.qbs-action-broadcast');
    if (!node) { node = doc().createElement('div'); node.className = 'qbs-action-broadcast'; h.appendChild(node); }
    node.textContent = text;
    node.classList.add('show');
    root.setTimeout(function () { node.classList.remove('show'); }, Math.min(2600, Math.max(1200, ms || 2000)));
  }
  function suitGlyph(s) { return ({ spade: '♠', heart: '♥', club: '♣', diamond: '♦' })[s] || ''; }
  function showCard(e, ms, extraCls) {
    var h = host(); if (!h) return;
    var zone = h.querySelector('.qbs-play-zone');
    if (!zone) { zone = doc().createElement('div'); zone.className = 'qbs-play-zone'; h.appendChild(zone); }
    var card = doc().createElement('div');
    var red = e.suit === 'heart' || e.suit === 'diamond';
    card.className = 'qbs-play-card' + (red ? ' is-red' : '') + (extraCls ? ' ' + extraCls : '');
    var corner = '';
    if (e.suit || e.rankLabel) {
      var rl = e.rankLabel;
      if (rl === '1') rl = 'A'; else if (rl === '11') rl = 'J'; else if (rl === '12') rl = 'Q'; else if (rl === '13') rl = 'K';
      corner = '<span class="qbs-play-corner">' + esc(suitGlyph(e.suit)) + '<b>' + esc(rl || '') + '</b></span>';
    }
    card.innerHTML = corner + '<b>' + esc(e.cardName || '牌') + '</b><i class="qbs-play-caption">' +
      (e.type === 'CARD_RESPONDED' ? '打出' : (extraCls === 'is-judge' ? '判定' : (e.type === 'CARD_GAINED' ? '获得' : '使用'))) + '</i>';
    zone.appendChild(card);
    while (zone.children.length > 3) zone.removeChild(zone.firstChild);
    root.setTimeout(function () {
      card.classList.add('is-leaving');
      root.setTimeout(function () { if (card.parentNode) card.parentNode.removeChild(card); }, 240);
    }, ms);
  }
  function showSkill(e, ms) {
    var h = host(); if (!h) return;
    var node = h.querySelector('.qbs-skill-flash');
    if (!node) { node = doc().createElement('div'); node.className = 'qbs-skill-flash'; h.appendChild(node); }
    var nm = e.skillName || '';
    if (!nm) {
      // 事件里只有 skill_id 时，从当前对局状态里取中文技能名
      var st = stateRef();
      if (st && st.players && e.actor_id != null && st.players[e.actor_id] && QBS.DisplayResolver) {
        try { nm = QBS.DisplayResolver.skill(e.skill_id, st); } catch (err) { nm = ''; }
      }
    }
    node.innerHTML = '<span class="qbs-skill-flash-name">『' + esc(nm || '技能') + '』</span>';
    node.classList.remove('show'); void node.offsetWidth; node.classList.add('show');
    root.setTimeout(function () { node.classList.remove('show'); }, Math.max(700, Math.min(1300, ms || 900)));
  }
  function flashSeat(pid, cls) {
    if (pid == null) return;
    var d = doc(); if (!d) return;
    var seat = d.querySelector('.seat[data-pid="' + pid + '"]');
    if (!seat) return;
    cls = cls || 'fx-hit';
    seat.classList.remove('fx-hit', 'fx-heal'); void seat.offsetWidth; seat.classList.add(cls);
    root.setTimeout(function () { seat.classList.remove(cls); }, 620);
  }
  function seatRect(pid) {
    var d = doc(), n = d && d.querySelector('.seat[data-pid="' + pid + '"]');
    return n ? n.getBoundingClientRect() : null;
  }
  function attackLine(e, ms) {
    if (!e.target_ids || !e.target_ids.length) return;
    // 只有"施加者 → 其他目标"才画箭头；目标与来源相同（给自己上 BUFF / 无来源伤害）时不画
    if (e.actor_id == null) return;
    var h = host(); if (!h) return;
    var a = seatRect(e.actor_id);
    if (!a) return;
    var tgts = (e.target_ids || []).filter(function (t) { return t !== e.actor_id && seatRect(t); });
    if (!tgts.length) return;
    var svg = h.querySelector('.qbs-attack-line');
    if (!svg) { svg = doc().createElementNS('http://www.w3.org/2000/svg', 'svg'); svg.setAttribute('class', 'qbs-attack-line'); h.appendChild(svg); }
    // 把视口坐标换算成 #qbs-action-fx 的本地坐标（舞台整体缩放时箭头才不会画偏）
    function localPoint(rect, hr, scaleX, scaleY) {
      return { x: (rect.left + rect.width / 2 - hr.left) * scaleX,
               y: (rect.top + rect.height / 2 - hr.top) * scaleY };
    }
    var hr = h.getBoundingClientRect();
    var hw = h.offsetWidth || 1600, hh = h.offsetHeight || 900;
    var scaleX = hr.width ? hw / hr.width : 1, scaleY = hr.height ? hh / hr.height : 1;
    var pa = localPoint(a, hr, scaleX, scaleY);
    var x1 = pa.x, y1 = pa.y;
    var defs = '<defs><linearGradient id="qbsLineGrad" x1="0" y1="0" x2="1" y2="0">' +
      '<stop offset="0" stop-color="#FFE9A8"/><stop offset="1" stop-color="#FF8A3C"/></linearGradient>' +
      '<marker id="qbsArrow" markerWidth="14" markerHeight="14" refX="10" refY="7" orient="auto">' +
      '<path d="M0,0 L14,7 L0,14 Z" fill="#FFD678"/></marker></defs>';
    var body = '';
    tgts.forEach(function (t) {
      var b = seatRect(t);
      var pb = localPoint(b, hr, scaleX, scaleY);
      var x2 = pb.x, y2 = pb.y;
      var mx = (x1 + x2) / 2, my = (y1 + y2) / 2 - 44;
      body += '<path class="qbs-arrow-path" d="M' + x1 + ',' + y1 + ' Q' + mx + ',' + my + ' ' + x2 + ',' + y2 +
        '" fill="none" stroke="url(#qbsLineGrad)" stroke-width="4" stroke-linecap="round" marker-end="url(#qbsArrow)"/>' +
        '<circle class="qbs-arrow-dot" cx="' + x1 + '" cy="' + y1 + '" r="6"/>' +
        '<circle class="qbs-arrow-hit" cx="' + x2 + '" cy="' + y2 + '" r="18"/>';
      var seat = doc().querySelector('.seat[data-pid="' + t + '"]');
      if (seat) { seat.classList.add('fx-target'); }
      var actorSeat = doc().querySelector('.seat[data-pid="' + e.actor_id + '"]');
      if (actorSeat) actorSeat.classList.add('fx-actor');
      root.setTimeout(function () { if (seat) seat.classList.remove('fx-target'); if (actorSeat) actorSeat.classList.remove('fx-actor'); }, Math.max(600, Math.min(1100, ms)));
    });
    svg.innerHTML = defs + body;
    svg.classList.remove('show'); void svg.getBoundingClientRect(); svg.classList.add('show');
    root.setTimeout(function () { svg.classList.remove('show'); }, Math.max(650, Math.min(1150, ms)));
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
  // 是否还有动画在播或在排队（主循环靠它等动画播完再推进电脑行动）
  A.isBusy = function () { return !!playing || queue.length > 0 || timer != null; };
  A.setSelf = function (pid) { selfPid = Number(pid) || 0; };
  A.setEnabled = function (v) { enabled = !!v; };
  A.durFor = durFor;
});
