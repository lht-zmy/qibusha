/*
 * 七步杀 · DOM 渲染 render.js（增量更新版）
 * 只消费 getState(pid) 返回的快照，不直接访问引擎内部对象。
 * 英雄立绘：<img src="assets/heroes/<id>.jpg">，断图时显示文字占位。
 *
 * 结构：首次建骨架并保留稳定节点引用（座位 data-pid / 手牌 data-uid），
 * 后续按 diff 更新变化的节点；异常时整树 innerHTML 回退，保证不白屏。
 * 对外 API 不变：mount / render / refresh / lastState / esc。
 */
(function (root, factory) {
  var ns = (typeof globalThis !== 'undefined' ? globalThis.QBS : null) || (root && root.QBS) || {};
  if (typeof globalThis !== 'undefined') globalThis.QBS = ns;
  if (root) root.QBS = ns;
  var out = ns.Render = ns.Render || {};
  if (typeof module === 'object' && module.exports) module.exports = out;
  factory(out, ns);
})(typeof globalThis !== 'undefined' ? globalThis : this, function (Render, QBS) {
  'use strict';

  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c];
    });
  }
  function suitIcon(s) {
    return ({ spade: '♠', heart: '♥', club: '♣', diamond: '♦' })[s] || '◆';
  }
  function suitClass(s) { return s === 'heart' || s === 'diamond' ? ' red' : ''; }
  function phaseName(phase) {
    return ({ prepare: '准备', judge: '判定', draw: '摸牌', play: '出牌', discard: '弃牌', end: '结束' })[phase] || phase;
  }
  function turnText(state) {
    var p = state.players && state.players[state.current];
    return '第' + state.round + '轮 · ' + phaseName(state.phase) + ' · ' + ((p && p.name) || '');
  }
  function hpHtml(p) {
    var full = Math.max(0, Math.min(p.maxHp, p.hp));
    var out = '<span class="hp-hearts" aria-label="体力 ' + p.hp + '/' + p.maxHp + '">';
    for (var i = 0; i < p.maxHp; i++) out += '<i class="' + (i < full ? 'on' : 'off') + '">♥</i>';
    out += '</span><span class="hp-num">' + p.hp + '/' + p.maxHp + '</span>';
    return out;
  }
  function heroArtHtml(p, cls) {
    var id = esc(p.heroId || '');
    var name = esc(p.heroName || p.name || '?');
    return '<div class="' + cls + '">' +
      '<img class="hero-img" src="assets/heroes/' + id + '.jpg" alt="' + name +
      '" onerror="this.style.display=\'none\';this.nextElementSibling.style.display=\'flex\'">' +
      '<div class="hero-placeholder" style="display:none">' + name.slice(0, 2) + '</div>' +
      '</div>';
  }
  function tinyCardHtml(c, label) {
    if (!c) return '<span class="equip-slot">' + label + '—</span>';
    return '<span class="equip-slot" title="' + esc(c.name) + '">' + label + esc(c.name) + '</span>';
  }
  function equipHtml(p) {
    var e = p.equip || {};
    return tinyCardHtml(e.weapon, '武') + tinyCardHtml(e.armor, '防');
  }
  function markHtml(p) {
    return (p.chained ? '<span class="mark">横置</span>' : '') +
      (p.flipped ? '<span class="mark">翻面</span>' : '') +
      (p.judge || []).map(function (c) { return '<span class="mark judge">' + esc(c.name) + '</span>'; }).join('');
  }
  function equipKey(p) {
    var e = p.equip || {};
    function k(c) { return !c ? '-' : (typeof c === 'object' ? (c.name || c.uid || 'o') : 'y'); }
    return k(e.weapon) + '|' + k(e.armor);
  }
  function markKey(p) {
    return (p.chained ? 'c' : '') + (p.flipped ? 'f' : '') + '|' +
      (p.judge || []).map(function (c) { return c.name; }).join(',');
  }
  function handCountText(p) {
    return '手牌 ' + (Array.isArray(p.hand) ? p.hand.length + '张' : p.hand + '张');
  }
  function legalTargetSet(state, ui) {
    var set = {};
    if (!ui || !ui.selectedUid || !state || !state.legal) return set;
    state.legal.forEach(function (a) {
      if (a.type === 'play' && a.cardUid === ui.selectedUid) {
        (a.targets || []).forEach(function (pid) { if (pid != null) set[String(pid)] = 1; });
      }
    });
    return set;
  }
  function disabledSet(state, ui, hand) {
    var set = {};
    var pend = state.pending;
    if (!pend || pend.pid !== state.self) return set;
    if (pend.type !== 'play' && pend.type !== 'respond') return set;
    var ok = {};
    (state.legal || []).forEach(function (a) {
      if (a.type === pend.type && a.cardUid) ok[a.cardUid] = 1;
    });
    hand.forEach(function (c) { if (!ok[c.uid]) set[c.uid] = 1; });
    return set;
  }
  function seatClasses(p, state, idx, legalT) {
    var ui = QBS.UIState || {};
    return ['seat', 'seat-' + idx, p.id === state.self ? 'is-self' : '', p.dead ? 'is-dead' : '',
      state.current === p.id && !state.gameOver ? 'is-current' : '',
      ui.targetPid === p.id ? 'is-target' : '',
      legalT && legalT[String(p.id)] ? 'is-legal-target' : ''].join(' ');
  }
  function playerSeatHtml(p, state, idx, legalT) {
    return '<div class="' + seatClasses(p, state, idx, legalT) + '" data-pid="' + p.id + '">' +
      heroArtHtml(p, 'hero-frame') +
      '<div class="seat-meta">' +
        '<div class="seat-title">' + esc(p.heroName) + '</div>' +
        '<div class="seat-row">' + (p.identity
          ? '<span class="identity ident-' + esc(p.identity) + '">' + esc(p.identityName) + '</span>'
          : '<span class="identity ident-unknown">未明</span>') +
          '<span class="hand-count">' + handCountText(p) + '</span></div>' +
        '<div class="seat-row hp">' + hpHtml(p) + '</div>' +
        '<div class="equip-row">' + equipHtml(p) + '</div>' +
        '<div class="mark-row">' + markHtml(p) + '</div>' +
      '</div>' +
    '</div>';
  }
  function cardInnerHtml(c) {
    return '<span class="card-suit' + suitClass(c.suit) + '">' + suitIcon(c.suit) + '</span>' +
      '<span class="card-name">' + esc(c.displayName || c.name) + '</span>' +
      '<span class="card-rank' + suitClass(c.suit) + '">' + esc(c.rank || '') + '</span>' +
      (c.type === 'equip' ? '<span class="card-range">范围' + esc(c.range || 1) + '</span>' : '');
  }
  function cardKey(c) {
    return [c.type, c.name, c.displayName, c.suit, c.rank, c.range].join('|');
  }
  function cardClasses(c, ui, disabled) {
    var selected = ui.selectedUid === c.uid || (ui.selectedDiscard || []).indexOf(c.uid) >= 0;
    return ['card', 'hand-card', 'type-' + esc(c.type), selected ? 'selected' : '', disabled ? 'disabled' : ''].join(' ');
  }
  function handCardHtml(c, ui, disabled) {
    return '<button class="' + cardClasses(c, ui, disabled) + '" data-uid="' + esc(c.uid) + '" type="button">' +
      cardInnerHtml(c) + '</button>';
  }
  function actionBarHtml(state, ui) {
    var pend = state.pending;
    if (state.gameOver) {
      return '<div class="action-bar result-bar"><button class="btn primary" data-act="restart">再来一局</button></div>';
    }
    if (!pend || pend.pid !== state.self) {
      return '<div class="action-bar"><span class="hint">等待其他角色行动…</span></div>';
    }
    if (pend.type === 'respond') {
      return '<div class="action-bar"><span class="hint">' + esc(pend.prompt || '') + '</span>' +
        '<button class="btn primary" data-act="respond-yes">打出</button>' +
        '<button class="btn" data-act="respond-no">不出</button></div>';
    }
    if (pend.type === 'discard') {
      var n = (ui.selectedDiscard || []).length;
      return '<div class="action-bar"><span class="hint">请弃牌 ' + (pend.need || 0) + ' 张（已选 ' + n + '）</span>' +
        '<button class="btn primary" data-act="discard-confirm">确认弃牌</button></div>';
    }
    if (pend.type === 'choose') {
      var opts = pend.options || [];
      return '<div class="action-bar choose-bar"><span class="hint">' + esc(pend.prompt || '请选择') + '</span>' +
        opts.map(function (o, i) {
          return '<button class="btn choose-opt" data-act="choose" data-index="' + i + '">' + esc(o.label || o.name || ('选项' + (i + 1))) + '</button>';
        }).join('') + '</div>';
    }
    var canConfirm = !!ui.selectedUid && (ui.targetPid != null || ui.singleTarget);
    return '<div class="action-bar"><button class="btn" data-act="pass">结束出牌</button>' +
      '<button class="btn primary' + (canConfirm ? '' : ' disabled') + '" data-act="confirm">确认出牌</button>' +
      '<button class="btn" data-act="cancel">取消</button></div>';
  }
  function detailCardInnerHtml(c, state) {
    var s = state || lastState;
    var inRespond = s && s.pending && s.pending.type === 'respond' && s.pending.pid === (s && s.self);
    return '<div class="detail-art">' + esc(c.displayName || c.name) + '</div>' +
      '<h3>' + esc(c.displayName || c.name) + '</h3>' +
      '<div class="detail-meta">' + esc(({ basic: '基本牌', trick: '锦囊牌', equip: '装备牌' })[c.type] || '卡牌') +
        (c.range ? ' · 攻击范围 ' + esc(c.range) : '') + '</div>' +
      '<p class="detail-text">' + esc(c.effect || c.desc || '暂无规则描述') + '</p>' +
      '<div class="detail-actions">' +
        '<button class="btn primary" data-act="use-card">' + (inRespond ? '打出此牌' : '选用此牌') + '</button>' +
        '<button class="btn" data-act="close-detail">关闭</button>' +
      '</div>';
  }
  function detailKey(ui, state) {
    if (!ui.detail) return '';
    var p = state.pending;
    return [ui.detail.uid, ui.detail.name, p && p.type, p && p.pid, state.self].join('|');
  }
  function logHtml(state) {
    return (state.log || []).slice(-8).map(function (l) {
      return '<div class="log-line">[' + l.t + '] ' + esc(l.text) + '</div>';
    }).join('');
  }

  function buildFullHtml(state) {
    var ui = QBS.UIState || {};
    var offsets = [1, 2, 3, 4].map(function (k) { return (state.self + k) % 5; });
    var seatOf = {};
    offsets.forEach(function (pid, i) { seatOf[pid] = i + 1; });
    var others = offsets.map(function (pid) { return state.players[pid]; });
    var me = state.players[state.self];
    var hand = Array.isArray(me.hand) ? me.hand : [];
    var legalT = legalTargetSet(state, ui);
    var dis = disabledSet(state, ui, hand);
    return '<div class="qbs-app">' +
      '<header class="topbar">' +
        '<span class="logo">七步杀</span>' +
        '<span class="turn-info" data-role="turn-info">' + esc(turnText(state)) + '</span>' +
        '<button class="icon-btn" data-act="settings" aria-label="设置">⚙</button>' +
      '</header>' +
      '<section class="table" data-role="table">' +
        '<div class="seat-row-top" data-role="seats-top">' +
          others.map(function (p) { return playerSeatHtml(p, state, seatOf[p.id], legalT); }).join('') +
        '</div>' +
        '<div class="table-center">' +
          '<div class="pile" data-role="deck"><span>牌堆</span><b>' + state.deckCount + '</b></div>' +
          '<div class="pile discard" data-role="discard"><span>弃牌</span><b>' + state.discardCount + '</b></div>' +
        '</div>' +
        playerSeatHtml(me, state, 0, legalT) +
      '</section>' +
      '<section class="hand-zone" data-role="hand">' +
        '<div class="hand-label" data-role="hand-label">手牌 ' + hand.length + '</div>' +
        '<div class="hand-scroll" data-role="hand-scroll">' +
          hand.map(function (c) { return handCardHtml(c, ui, dis[c.uid]); }).join('') +
        '</div>' +
      '</section>' +
      '<div data-role="action-slot">' + actionBarHtml(state, ui) + '</div>' +
      '<section class="log-zone"><div class="log-title">战报</div><div class="log-list" data-role="log-list">' +
        logHtml(state) + '</div></section>' +
      '<div class="detail-overlay" data-role="detail" data-act="close-detail">' +
        '<div class="detail-card" data-role="detail-card"></div>' +
      '</div>' +
    '</div>';
  }

  var rootEl = null;
  var lastState = null;
  var refs = null;
  var degraded = false;
  var firstPaint = true;
  var seatCache = {};
  var handCache = {};
  var leaving = {};
  var timers = [];

  function clearTimers() {
    timers.forEach(function (t) { try { clearTimeout(t); } catch (e) {} });
    timers = [];
  }
  function later(fn, ms) {
    var id = setTimeout(function () {
      timers = timers.filter(function (t) { return t !== id; });
      fn();
    }, ms);
    timers.push(id);
    return id;
  }
  function q(sel) { return rootEl ? rootEl.querySelector(sel) : null; }
  function captureRefs() {
    var app = rootEl && rootEl.firstElementChild;
    refs = app ? {
      app: app,
      topInfo: q('[data-role="turn-info"]'),
      table: q('[data-role="table"]'),
      seatsTop: q('[data-role="seats-top"]'),
      selfSeat: q('.table > .seat.is-self'),
      deck: q('[data-role="deck"]'),
      deckNum: q('[data-role="deck"] b'),
      discard: q('[data-role="discard"]'),
      discardNum: q('[data-role="discard"] b'),
      handLabel: q('[data-role="hand-label"]'),
      handScroll: q('[data-role="hand-scroll"]'),
      actionSlot: q('[data-role="action-slot"]'),
      logList: q('[data-role="log-list"]'),
      detailOverlay: q('[data-role="detail"]'),
      detailCard: q('[data-role="detail-card"]')
    } : null;
  }
  function seedCaches() {
    seatCache = {};
    handCache = {};
    leaving = {};
    if (!refs) return;
    Array.prototype.forEach.call(refs.table.querySelectorAll('.seat[data-pid]'), function (node) {
      seatCache[node.getAttribute('data-pid')] = { node: node };
    });
    Array.prototype.forEach.call(refs.handScroll.querySelectorAll('.hand-card'), function (node) {
      handCache[node.getAttribute('data-uid')] = { node: node, key: null };
    });
  }
  function setText(node, value) {
    if (!node) return;
    var v = String(value == null ? '' : value);
    if (node.textContent !== v) node.textContent = v;
  }
  function setHtml(node, html) {
    if (!node) return;
    if (node.__qbsHtml !== html) { node.innerHTML = html; node.__qbsHtml = html; }
  }

  function updateSeat(node, p, state, idx, legalT) {
    if (!node) return;
    var cls = seatClasses(p, state, idx, legalT);
    if (node.className !== cls) node.className = cls;

    var frame = node.querySelector('.hero-frame');
    if (frame) {
      var img = frame.querySelector('.hero-img');
      var ph = frame.querySelector('.hero-placeholder');
      var src = 'assets/heroes/' + (p.heroId || '') + '.jpg';
      if (img && img.getAttribute('src') !== src) {
        img.setAttribute('src', src);
        img.alt = p.heroName || p.name || '?';
        img.style.display = '';
        if (ph) ph.style.display = 'none';
      }
      if (ph) setText(ph, (p.heroName || p.name || '?').slice(0, 2));
    }
    setText(node.querySelector('.seat-title'), p.heroName);
    setText(node.querySelector('.hand-count'), handCountText(p));
    var idEl = node.querySelector('.identity');
    if (idEl) {
      var idCls = p.identity ? 'identity ident-' + p.identity : 'identity ident-unknown';
      if (idEl.className !== idCls) idEl.className = idCls;
      setText(idEl, p.identity ? p.identityName : '未明');
    }
    var hpEl = node.querySelector('.seat-row.hp');
    if (hpEl) {
      var hk = p.hp + '/' + p.maxHp;
      if (hpEl.__qbsKey !== hk) { hpEl.innerHTML = hpHtml(p); hpEl.__qbsKey = hk; }
    }
    var eqEl = node.querySelector('.equip-row');
    if (eqEl) {
      var ek = equipKey(p);
      if (eqEl.__qbsKey !== ek) { eqEl.innerHTML = equipHtml(p); eqEl.__qbsKey = ek; }
    }
    var mkEl = node.querySelector('.mark-row');
    if (mkEl) {
      var mk = markKey(p);
      if (mkEl.__qbsKey !== mk) { mkEl.innerHTML = markHtml(p); mkEl.__qbsKey = mk; }
    }
    seatCache[String(p.id)] = { node: node };
  }

  function syncSeats(others, seatOf, state, legalT) {
    var host = refs.seatsTop;
    if (!host) return;
    var want = others.map(function (p) { return String(p.id); });
    var have = Array.prototype.map.call(host.children, function (n) { return n.getAttribute('data-pid'); });
    if (want.length !== have.length || want.join(',') !== have.join(',')) {
      host.innerHTML = others.map(function (p) { return playerSeatHtml(p, state, seatOf[p.id], legalT); }).join('');
      others.forEach(function (p, i) { seatCache[String(p.id)] = { node: host.children[i] }; });
      return;
    }
    others.forEach(function (p, i) { updateSeat(host.children[i], p, state, seatOf[p.id], legalT); });
  }

  function syncSelf(me, state, legalT) {
    var pid = String(me.id);
    var node = refs.selfSeat;
    if (!node || !node.isConnected || node.parentNode !== refs.table || node.getAttribute('data-pid') !== pid) {
      var tmp = document.createElement('div');
      tmp.innerHTML = playerSeatHtml(me, state, 0, legalT);
      var fresh = tmp.firstElementChild;
      if (node && node.parentNode === refs.table) refs.table.replaceChild(fresh, node);
      else refs.table.appendChild(fresh);
      node = fresh;
      refs.selfSeat = fresh;
      seatCache[pid] = { node: fresh };
    }
    updateSeat(node, me, state, 0, legalT);
  }

  function runEnter(node) {
    if (firstPaint || !node || !node.animate) return;
    try {
      node.animate([
        { opacity: 0, transform: 'translateY(14px) scale(.92)' },
        { opacity: 1, transform: 'translateY(0) scale(1)' }
      ], { duration: 220, easing: 'cubic-bezier(.2,.8,.2,1)' });
    } catch (e) { /* 动效失败不影响渲染 */ }
  }
  function runLeave(node, done) {
    var finished = false;
    function finish() {
      if (finished) return;
      finished = true;
      done();
    }
    if (node && node.animate) {
      try {
        var a = node.animate([
          { opacity: 1, transform: 'translateY(0) scale(1)' },
          { opacity: 0, transform: 'translateY(-18px) scale(.86)' }
        ], { duration: 200, easing: 'ease-in', fill: 'forwards' });
        if (a) a.onfinish = finish;
      } catch (e) { /* fall through */ }
    }
    later(finish, 240);
  }

  function syncHand(hand, ui, dis) {
    var scroll = refs.handScroll;
    if (!scroll) return;
    Object.keys(leaving).forEach(function (uid) {
      var n = leaving[uid];
      if (n && n.parentNode === scroll) scroll.appendChild(n);
    });

    var keep = {};
    var ordered = [];
    hand.forEach(function (c) {
      var uid = String(c.uid);
      keep[uid] = 1;
      var entry = handCache[uid];
      var node = entry && entry.node;
      var isNew = !node || !node.isConnected || node.parentNode !== scroll;
      if (isNew) {
        if (leaving[uid]) {
          if (leaving[uid].parentNode === scroll) scroll.removeChild(leaving[uid]);
          delete leaving[uid];
        }
        node = document.createElement('button');
        node.setAttribute('type', 'button');
        node.setAttribute('data-uid', String(c.uid));
        node.innerHTML = cardInnerHtml(c);
        handCache[uid] = { node: node, key: cardKey(c) };
        entry = handCache[uid];
      }
      var cls = cardClasses(c, ui, dis[uid]);
      if (node.className !== cls) node.className = cls;
      var key = cardKey(c);
      if (entry.key !== key) { node.innerHTML = cardInnerHtml(c); entry.key = key; }
      ordered.push(node);
      if (isNew) runEnter(node);
    });

    Object.keys(handCache).forEach(function (uid) {
      if (keep[uid]) return;
      var entry = handCache[uid];
      delete handCache[uid];
      var node = entry && entry.node;
      if (!node || node.parentNode !== scroll) return;
      leaving[uid] = node;
      node.classList.add('is-leaving');
      runLeave(node, function () {
        if (leaving[uid] === node) delete leaving[uid];
        if (node.parentNode === scroll) scroll.removeChild(node);
      });
    });

    var cursor = null;
    for (var i = ordered.length - 1; i >= 0; i--) {
      var node2 = ordered[i];
      if (cursor) {
        if (node2.nextSibling !== cursor) scroll.insertBefore(node2, cursor);
      } else if (scroll.firstChild !== node2) {
        scroll.insertBefore(node2, scroll.firstChild);
      }
      cursor = node2;
    }
  }

  function syncLog(state) {
    var host = refs.logList;
    if (!host) return;
    var lines = (state.log || []).slice(-8);
    var want = lines.map(function (l) { return '[' + l.t + '] ' + l.text; });
    var have = Array.prototype.map.call(host.children, function (n) { return n.textContent; });
    if (want.join('\n') === have.join('\n')) return;
    var i = 0;
    while (i < want.length && i < have.length && want[i] === have[i]) i++;
    if (i === have.length && i < want.length) {
      want.slice(i).forEach(function (text) {
        var line = document.createElement('div');
        line.className = 'log-line';
        line.textContent = text;
        host.appendChild(line);
      });
      while (host.children.length > 8) host.removeChild(host.firstChild);
    } else {
      setHtml(host, logHtml(state));
    }
  }

  function syncDetail(state, ui) {
    var overlay = refs.detailOverlay;
    var card = refs.detailCard;
    if (!overlay || !card) return;
    var key = detailKey(ui, state);
    if (overlay.__qbsKey !== key) {
      if (ui.detail) {
        var cls = 'detail-card type-' + esc(ui.detail.type);
        if (card.className !== cls) card.className = cls;
        card.innerHTML = detailCardInnerHtml(ui.detail, state);
      }
      overlay.__qbsKey = key;
    }
    var show = !!ui.detail;
    if (overlay.classList.contains('show') !== show) overlay.classList.toggle('show', show);
  }

  function renderIncremental(state, ui) {
    var offsets = [1, 2, 3, 4].map(function (k) { return (state.self + k) % 5; });
    var seatOf = {};
    offsets.forEach(function (pid, i) { seatOf[pid] = i + 1; });
    var others = offsets.map(function (pid) { return state.players[pid]; });
    var me = state.players[state.self];
    var hand = Array.isArray(me.hand) ? me.hand : [];
    var legalT = legalTargetSet(state, ui);
    var dis = disabledSet(state, ui, hand);

    setText(refs.topInfo, turnText(state));
    setText(refs.deckNum, state.deckCount);
    setText(refs.discardNum, state.discardCount);
    setText(refs.handLabel, '手牌 ' + hand.length);

    syncSeats(others, seatOf, state, legalT);
    syncSelf(me, state, legalT);
    syncHand(hand, ui, dis);
    setHtml(refs.actionSlot, actionBarHtml(state, ui));
    syncLog(state);
    syncDetail(state, ui);
  }

  Render.mount = function (el) {
    if (rootEl !== el) {
      rootEl = el;
      refs = null;
      degraded = false;
      firstPaint = true;
      clearTimers();
      seatCache = {}; handCache = {}; leaving = {};
    }
    QBS.UIState = QBS.UIState || { selectedUid: null, targetPid: null, singleTarget: false, selectedDiscard: [], detail: null, pendingSelectUid: null };
  };
  Render.render = function (state) {
    if (!rootEl || !state) return;
    lastState = state;
    var ui = QBS.UIState || (QBS.UIState = { selectedUid: null, targetPid: null, singleTarget: false, selectedDiscard: [], detail: null, pendingSelectUid: null });
    try {
      if (degraded) {
        rootEl.innerHTML = buildFullHtml(state);
        captureRefs();
        return;
      }
      if (!refs || !refs.app || !refs.app.isConnected || refs.app.parentNode !== rootEl ||
          !refs.handScroll || !refs.seatsTop || !refs.table) {
        clearTimers();
        rootEl.innerHTML = buildFullHtml(state);
        captureRefs();
        seedCaches();
        firstPaint = true;
      }
      renderIncremental(state, ui);
      firstPaint = false;
    } catch (e) {
      degraded = true;
      try {
        clearTimers();
        rootEl.innerHTML = buildFullHtml(state);
        captureRefs();
      } catch (e2) { /* 保底：不抛错 */ }
      if (typeof console !== 'undefined' && console.warn) {
        console.warn('[QBS Render] 增量更新异常，已回退整树重建：', e && e.message);
      }
    }
  };
  Render.refresh = function () { if (lastState) Render.render(lastState); };
  Render.lastState = function () { return lastState; };
  Render.esc = esc;
  return Render;
});
