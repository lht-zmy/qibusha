/*
 * 七步杀 · 手机触控交互 input.js
 * 点选手牌 → 详情大卡读规则 → 选用 → 高亮合法目标 → 确认出牌。
 * 适配 360~430px 竖屏；所有点击区由 CSS 保证 ≥44px。
 */
(function (root, factory) {
  var ns = (typeof globalThis !== 'undefined' ? globalThis.QBS : null) || (root && root.QBS) || {};
  if (typeof globalThis !== 'undefined') globalThis.QBS = ns;
  if (root) root.QBS = ns;
  var out = ns.Input = ns.Input || {};
  if (typeof module === 'object' && module.exports) module.exports = out;
  factory(out, ns);
})(typeof globalThis !== 'undefined' ? globalThis : this, function (Input, QBS) {
  'use strict';

  var dispatch = function () {};
  var sfx = function () {};
  var rootEl = null;
  var longTimer = null;
  var touchStart = null;

  function ui() {
    QBS.UIState = QBS.UIState || { selectedUid: null, targetPid: null, singleTarget: false, selectedDiscard: [], detail: null, pendingSelectUid: null };
    return QBS.UIState;
  }
  function state() { return QBS.Render && QBS.Render.lastState && QBS.Render.lastState(); }
  function refresh() { if (QBS.Render) QBS.Render.refresh(); }
  function reset() {
    var u = ui();
    u.selectedUid = null;
    u.targetPid = null;
    u.singleTarget = false;
    u.selectedDiscard = [];
    u.detail = null;
    u.pendingSelectUid = null;
    refresh();
  }
  function findAction(uid) {
    var s = state();
    if (!s) return null;
    var list = (s.legal || []).filter(function (a) { return a.type === 'play' && a.cardUid === uid; });
    return list[0] || null;
  }
  function selectCard(uid) {
    var u = ui();
    var s = state();
    if (!s || !s.pending || s.pending.type !== 'play') return;
    var act = findAction(uid);
    if (!act) { sfx('error'); return; }
    u.selectedUid = uid;
    u.targetPid = null;
    u.singleTarget = (act.targets || []).length === 1;
    if (u.singleTarget) u.targetPid = act.targets[0];
    sfx('select');
    refresh();
  }
  function submitPlay() {
    var u = ui();
    var act = findAction(u.selectedUid);
    if (!act) { sfx('error'); return; }
    var targets = u.targetPid != null ? [u.targetPid] : (act.targets || []);
    dispatch({ type: 'play', pid: state().self, cardUid: u.selectedUid, targets: targets });
    reset();
  }

  function onClick(e) {
    var t = e.target;
    var actEl = t.closest && t.closest('[data-act]');
    var act = actEl && actEl.getAttribute('data-act');
    if (QBS.Main && QBS.Main.armAudio) QBS.Main.armAudio();

    if (act === 'settings') { if (QBS.Main) QBS.Main.openSettings(); return; }
    if (act === 'restart') { if (QBS.Main) QBS.Main.restart(); return; }
    if (act === 'close-detail' || (actEl && actEl.classList && actEl.classList.contains('detail-overlay') && !t.classList.contains('detail-card'))) {
      uDetailClose(); return;
    }
    if (act === 'use-card') {
      var uid = ui().pendingSelectUid;
      var cur = state();
      var isRespond = cur && cur.pending && cur.pending.type === 'respond' && cur.pending.pid === cur.self;
      uDetailClose();
      if (uid && isRespond) { ui().selectedUid = uid; sfx('select'); refresh(); }
      else if (uid) selectCard(uid);
      return;
    }
    if (act === 'cancel') { reset(); sfx('button'); return; }
    if (act === 'pass') { dispatch({ type: 'pass', pid: state().self }); reset(); sfx('button'); return; }
    if (act === 'confirm') { submitPlay(); return; }
    if (act === 'respond-yes') {
      var s = state();
      var u = ui();
      var cardUid = u.selectedUid || (function () {
        var list = (s.legal || []).filter(function (a) { return a.type === 'respond' && a.cardUid; });
        return list.length ? list[0].cardUid : null;
      })();
      dispatch({ type: 'respond', pid: s.self, cardUid: cardUid, allow: s.pending.allow });
      reset(); return;
    }
    if (act === 'respond-no') {
      var s2 = state();
      dispatch({ type: 'respond', pid: s2.self, cardUid: null, allow: s2.pending.allow });
      reset(); return;
    }
    if (act === 'discard-confirm') {
      var u2 = ui();
      if (!u2.selectedDiscard.length) { sfx('error'); return; }
      dispatch({ type: 'discard', pid: state().self, cardUids: u2.selectedDiscard.slice() });
      reset(); return;
    }
    if (act === 'choose') {
      var s3 = state();
      var idx = Number(actEl.getAttribute('data-index')) || 0;
      var opt = (s3.pending.options || [])[idx];
      dispatch({ type: 'choose', pid: s3.self, option: opt });
      reset(); return;
    }

    var cardEl = t.closest && t.closest('.hand-card');
    if (cardEl) {
      var cuid = cardEl.getAttribute('data-uid');
      var s4 = state();
      if (s4 && s4.pending && s4.pending.type === 'discard') {
        var arr = ui().selectedDiscard;
        var pos = arr.indexOf(cuid);
        if (pos >= 0) arr.splice(pos, 1); else arr.push(cuid);
        sfx('select'); refresh();
      } else {
        var card = null;
        var me = s4 && s4.players[s4.self];
        if (me && Array.isArray(me.hand)) me.hand.forEach(function (c) { if (c.uid === cuid) card = c; });
        var u3 = ui();
        u3.detail = card;
        u3.pendingSelectUid = cuid;
        sfx('tap'); refresh();
      }
      return;
    }

    var seatEl = t.closest && t.closest('.seat');
    if (seatEl) {
      var pid = Number(seatEl.getAttribute('data-pid'));
      var u4 = ui();
      if (u4.selectedUid) {
        var a = findAction(u4.selectedUid);
        if (a && (a.targets || []).indexOf(pid) >= 0) { u4.targetPid = pid; sfx('select'); refresh(); }
        else sfx('error');
      }
      return;
    }
  }
  function uDetailClose() {
    var u = ui();
    u.detail = null;
    u.pendingSelectUid = null;
    refresh();
  }
  function onTouchStart(e) {
    if (QBS.Main && QBS.Main.armAudio) QBS.Main.armAudio();
    var t = e.target.closest && e.target.closest('.hand-card');
    touchStart = { x: e.touches[0].clientX, y: e.touches[0].clientY, uid: t && t.getAttribute('data-uid') };
    if (t) {
      clearTimeout(longTimer);
      longTimer = setTimeout(function () {
        var s = state();
        if (!s || !t) return;
        var me = s.players[s.self];
        var found = null;
        if (Array.isArray(me.hand)) me.hand.forEach(function (c) { if (c.uid === touchStart.uid) found = c; });
        if (found) {
          ui().detail = found;
          ui().pendingSelectUid = touchStart.uid;
          refresh();
        }
      }, 520);
    }
  }
  function onTouchEnd(e) {
    clearTimeout(longTimer);
    if (!touchStart || !e.changedTouches || !e.changedTouches.length) return;
    var dy = e.changedTouches[0].clientY - touchStart.y;
    if (dy < -60 && touchStart.uid && ui().selectedUid === touchStart.uid) submitPlay();
    touchStart = null;
  }

  Input.init = function (el, dispatcher, sound) {
    rootEl = el;
    dispatch = dispatcher || dispatch;
    sfx = sound || sfx;
    rootEl.addEventListener('click', onClick);
    rootEl.addEventListener('touchstart', onTouchStart, { passive: true });
    rootEl.addEventListener('touchend', onTouchEnd, { passive: true });
    rootEl.addEventListener('pointerdown', function () { if (QBS.Main && QBS.Main.armAudio) QBS.Main.armAudio(); }, { passive: true });
  };
  Input.reset = reset;
  return Input;
});
