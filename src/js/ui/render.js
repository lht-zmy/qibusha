/*
 * 七步杀 · DOM 渲染 render.js
 * 只消费 getState(pid) 返回的快照，不直接访问引擎内部对象。
 * 英雄立绘：<img src="assets/heroes/<id>.jpg">，断图时显示文字占位。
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
  function hpBar(p) {
    var full = Math.max(0, Math.min(p.maxHp, p.hp));
    var out = '<span class="hp-hearts" aria-label="体力 ' + p.hp + '/' + p.maxHp + '">';
    for (var i = 0; i < p.maxHp; i++) out += '<i class="' + (i < full ? 'on' : 'off') + '">♥</i>';
    out += '</span><span class="hp-num">' + p.hp + '/' + p.maxHp + '</span>';
    return out;
  }
  function heroArt(p, cls) {
    var id = esc(p.heroId || '');
    var name = esc(p.heroName || p.name || '?');
    return '<div class="' + cls + '">' +
      '<img class="hero-img" src="assets/heroes/' + id + '.jpg" alt="' + name +
      '" onerror="this.style.display=\'none\';this.nextElementSibling.style.display=\'flex\'">' +
      '<div class="hero-placeholder" style="display:none">' + name.slice(0, 2) + '</div>' +
      '</div>';
  }
  function tinyCard(c, label) {
    if (!c) return '<span class="equip-slot">' + label + '—</span>';
    return '<span class="equip-slot" title="' + esc(c.name) + '">' + label + esc(c.name) + '</span>';
  }
  function playerSeat(p, state, idx) {
    var isSelf = p.id === state.self;
    var classes = ['seat', 'seat-' + idx, isSelf ? 'is-self' : '', p.dead ? 'is-dead' : '',
      state.current === p.id && !state.gameOver ? 'is-current' : '',
      QBS.UIState && QBS.UIState.targetPid === p.id ? 'is-target' : ''].join(' ');
    var identity = p.identity ? '<span class="identity ident-' + esc(p.identity) + '">' + esc(p.identityName) + '</span>' : '<span class="identity ident-unknown">未明</span>';
    var handCount = Array.isArray(p.hand) ? p.hand.length + '张' : p.hand + '张';
    return '<div class="' + classes + '" data-pid="' + p.id + '">' +
      heroArt(p, 'hero-frame') +
      '<div class="seat-meta">' +
        '<div class="seat-title">' + esc(p.heroName) + '</div>' +
        '<div class="seat-row">' + identity + '<span class="hand-count">手牌 ' + handCount + '</span></div>' +
        '<div class="seat-row hp">' + hpBar(p) + '</div>' +
        '<div class="equip-row">' + tinyCard(p.equip && p.equip.weapon, '武') +
          tinyCard(p.equip && p.equip.armor, '防') + '</div>' +
        '<div class="mark-row">' + (p.chained ? '<span class="mark">横置</span>' : '') +
          (p.flipped ? '<span class="mark">翻面</span>' : '') +
          (p.judge || []).map(function (c) { return '<span class="mark judge">' + esc(c.name) + '</span>'; }).join('') +
        '</div>' +
      '</div>' +
    '</div>';
  }
  function handCardView(c, state, ui) {
    var selected = ui.selectedUid === c.uid || (ui.selectedDiscard || []).indexOf(c.uid) >= 0;
    var cls = ['card', 'hand-card', 'type-' + esc(c.type), selected ? 'selected' : ''].join(' ');
    var label = esc(c.displayName || c.name);
    return '<button class="' + cls + '" data-uid="' + esc(c.uid) + '" type="button">' +
      '<span class="card-suit' + suitClass(c.suit) + '">' + suitIcon(c.suit) + '</span>' +
      '<span class="card-name">' + label + '</span>' +
      '<span class="card-rank' + suitClass(c.suit) + '">' + esc(c.rank || '') + '</span>' +
      (c.type === 'equip' ? '<span class="card-range">范围' + esc(c.range || 1) + '</span>' : '') +
      '</button>';
  }
  function actionBar(state, ui) {
    var pend = state.pending;
    var buttons = '';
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
  function detailOverlay(ui) {
    if (!ui.detail) return '';
    var c = ui.detail;
    var s = lastState;
    var inRespond = s && s.pending && s.pending.type === 'respond' && s.pending.pid === (s && s.self);
    return '<div class="detail-overlay" data-act="close-detail">' +
      '<div class="detail-card type-' + esc(c.type) + '">' +
        '<div class="detail-art">' + esc(c.displayName || c.name) + '</div>' +
        '<h3>' + esc(c.displayName || c.name) + '</h3>' +
        '<div class="detail-meta">' + esc(({ basic: '基本牌', trick: '锦囊牌', equip: '装备牌' })[c.type] || '卡牌') +
          (c.range ? ' · 攻击范围 ' + esc(c.range) : '') + '</div>' +
        '<p class="detail-text">' + esc(c.effect || c.desc || '暂无规则描述') + '</p>' +
        '<div class="detail-actions">' +
          '<button class="btn primary" data-act="use-card">' + (inRespond ? '打出此牌' : '选用此牌') + '</button>' +
          '<button class="btn" data-act="close-detail">关闭</button>' +
        '</div>' +
      '</div></div>';
  }

  var rootEl = null;
  var lastState = null;
  Render.mount = function (el) {
    rootEl = el;
    QBS.UIState = QBS.UIState || { selectedUid: null, targetPid: null, singleTarget: false, selectedDiscard: [], detail: null };
  };
  Render.render = function (state) {
    if (!rootEl || !state) return;
    lastState = state;
    var ui = QBS.UIState;
    var offsets = [1, 2, 3, 4].map(function (k) { return (state.self + k) % 5; });
    var seatOf = {};
    offsets.forEach(function (pid, i) { seatOf[pid] = i + 1; });
    var others = offsets.map(function (pid) { return state.players[pid]; });
    var me = state.players[state.self];
    var hand = Array.isArray(me.hand) ? me.hand : [];
    var phaseName = ({ prepare: '准备', judge: '判定', draw: '摸牌', play: '出牌', discard: '弃牌', end: '结束' })[state.phase] || state.phase;

    rootEl.innerHTML =
      '<div class="qbs-app">' +
        '<header class="topbar">' +
          '<span class="logo">七步杀</span>' +
          '<span class="turn-info">第' + state.round + '轮 · ' + phaseName + ' · ' + esc(state.players[state.current].name) + '</span>' +
          '<button class="icon-btn" data-act="settings" aria-label="设置">⚙</button>' +
        '</header>' +
        '<section class="table" data-role="table">' +
          '<div class="seat-row-top">' + others.map(function (p) { return playerSeat(p, state, seatOf[p.id]); }).join('') + '</div>' +
          '<div class="table-center">' +
            '<div class="pile" data-role="deck"><span>牌堆</span><b>' + state.deckCount + '</b></div>' +
            '<div class="pile discard" data-role="discard"><span>弃牌</span><b>' + state.discardCount + '</b></div>' +
          '</div>' +
          playerSeat(me, state, 0) +
        '</section>' +
        '<section class="hand-zone" data-role="hand">' +
          '<div class="hand-label">手牌 ' + hand.length + '</div>' +
          '<div class="hand-scroll">' + hand.map(function (c) { return handCardView(c, state, ui); }).join('') + '</div>' +
        '</section>' +
        actionBar(state, ui) +
        '<section class="log-zone"><div class="log-title">战报</div><div class="log-list">' +
          state.log.slice(-8).map(function (l) { return '<div class="log-line">[' + l.t + '] ' + esc(l.text) + '</div>'; }).join('') +
        '</div></section>' +
        detailOverlay(ui) +
      '</div>';
  };
  Render.refresh = function () { if (lastState) Render.render(lastState); };
  Render.lastState = function () { return lastState; };
  Render.esc = esc;
  return Render;
});
