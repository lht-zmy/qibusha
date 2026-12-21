/*
 * 七步杀 · 横屏牌桌触控交互 input.js
 * 点选手牌 → 详情大卡读规则 → 选用 → 高亮合法目标 → 确认出牌。
 * 扇形手牌：点击/长按看卡、上滑出牌；左下六边形技能钮；右下结束回合圆钮。
 * 所有点击区由 CSS 保证 ≥44px；上滑跟手只写 CSS 变量，绝不 refresh / 重渲染。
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
  var longStageTimer = null;
  var touchStart = null;

  function safeUid(uid) { return String(uid == null ? '' : uid).replace(/[^0-9a-zA-Z_-]/g, ''); }
  function cardEl(uid) {
    return rootEl && rootEl.querySelector ? rootEl.querySelector('.hand-card[data-uid="' + safeUid(uid) + '"]') : null;
  }
  function micro(el, frames, ms) {
    if (!el || !el.animate) return;
    try { el.animate(frames, { duration: ms, easing: 'cubic-bezier(.22,.8,.30,1)' }); } catch (e) {}
  }
  function markError(el) {
    if (!el) return;
    el.classList.add('is-error');
    setTimeout(function () { el.classList.remove('is-error'); }, 260);
  }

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
    micro(cardEl(uid), [
      { filter: 'brightness(1)' }, { filter: 'brightness(1.28)' }, { filter: 'brightness(1)' }
    ], 160);
  }
  function submitPlay() {
    var u = ui();
    var act = findAction(u.selectedUid);
    if (!act) { sfx('error'); return; }
    var targets = u.targetPid != null ? [u.targetPid] : (act.targets || []);
    dispatch({ type: 'play', pid: state().self, cardUid: u.selectedUid, targets: targets });
    reset();
  }
  function openHeroDetail(pid) {
    var s = state();
    var p = s && s.players && s.players[pid];
    if (!p) return;
    var u = ui();
    u.detail = {
      __hero: true,
      heroId: p.heroId,
      heroName: p.heroName,
      name: p.name,
      title: p.heroName,
      hp: p.hp,
      maxHp: p.maxHp,
      skills: p.skills || [],
      identityName: p.identityName
    };
    u.pendingSelectUid = null;
    sfx('tap');
    refresh();
  }
  function primaryAction() {
    var s = state();
    if (!s || !s.pending || s.pending.pid !== s.self) return;
    if (s.pending.type === 'play') { dispatch({ type: 'pass', pid: s.self }); reset(); sfx('button'); return; }
    if (s.pending.type === 'respond') {
      dispatch({ type: 'respond', pid: s.self, cardUid: null, allow: s.pending.allow });
      reset(); return;
    }
    if (s.pending.type === 'discard') {
      var u = ui();
      if (!u.selectedDiscard.length) { sfx('error'); return; }
      dispatch({ type: 'discard', pid: s.self, cardUids: u.selectedDiscard.slice() });
      reset(); return;
    }
  }

  function onClick(e) {
    var t = e.target;
    var actEl = t.closest && t.closest('[data-act]');
    var act = actEl && actEl.getAttribute('data-act');
    if (QBS.Main && QBS.Main.armAudio) QBS.Main.armAudio();

    if (act === 'settings') { if (QBS.Main) QBS.Main.openSettings(); return; }
    if (act === 'restart') { if (QBS.Main) QBS.Main.restart(); return; }
    if (act === 'close-detail') { uDetailClose(); return; }
    if (act === 'use-card') {
      var uid = ui().pendingSelectUid;
      var cur = state();
      var isRespond = cur && cur.pending && cur.pending.type === 'respond' && cur.pending.pid === cur.self;
      var isDiscard = cur && cur.pending && cur.pending.type === 'discard' && cur.pending.pid === cur.self;
      uDetailClose();
      if (isDiscard && uid) {
        var arr = ui().selectedDiscard;
        if (arr.indexOf(uid) < 0) arr.push(uid);
        sfx('select'); refresh();
      } else if (uid && isRespond) { ui().selectedUid = uid; sfx('select'); refresh(); }
      else if (uid) selectCard(uid);
      return;
    }
    if (act === 'skill') {
      var s0 = state();
      var skId = actEl.getAttribute('data-skill-id');
      if (s0 && skId) { dispatch({ type: 'skill', pid: s0.self, skillId: skId }); reset(); }
      return;
    }
    if (act === 'turn-end') { primaryAction(); return; }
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

    var cardNode = t.closest && t.closest('.hand-card');
    if (cardNode) {
      var cuid = cardNode.getAttribute('data-uid');
      var s4 = state();
      if (s4 && s4.pending && s4.pending.type === 'discard' && s4.pending.pid === s4.self) {
        var arr2 = ui().selectedDiscard;
        var pos = arr2.indexOf(cuid);
        if (pos >= 0) arr2.splice(pos, 1); else arr2.push(cuid);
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
        else { sfx('error'); markError(seatEl); }
      } else {
        openHeroDetail(pid);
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
  function clearTouchVisual(el) {
    if (!el) return;
    el.classList.remove('is-pressing', 'is-longpress', 'is-swiping');
    el.style.removeProperty('--drag-y');
  }
  function onTouchStart(e) {
    if (QBS.Main && QBS.Main.armAudio) QBS.Main.armAudio();
    var t = e.target.closest && e.target.closest('.hand-card');
    if (!t || !e.touches || !e.touches.length) { touchStart = null; return; }
    touchStart = { x: e.touches[0].clientX, y: e.touches[0].clientY, uid: t.getAttribute('data-uid'), el: t, swiping: false };
    clearTimeout(longTimer);
    clearTimeout(longStageTimer);
    t.classList.add('is-pressing');
    longStageTimer = setTimeout(function () {
      if (touchStart && touchStart.el === t && !touchStart.swiping) t.classList.add('is-longpress');
    }, 180);
    longTimer = setTimeout(function () {
      var s = state();
      if (!s || !t || (touchStart && touchStart.swiping)) return;
      var me = s.players[s.self];
      var found = null;
      if (Array.isArray(me.hand)) me.hand.forEach(function (c) { if (c.uid === touchStart.uid) found = c; });
      if (found) {
        ui().detail = found;
        ui().pendingSelectUid = touchStart.uid;
        if (typeof navigator !== 'undefined' && navigator && typeof navigator.vibrate === 'function') {
          try { navigator.vibrate(10); } catch (e) {}
        }
        refresh();
      }
      t.classList.remove('is-longpress');
    }, 520);
  }
  // 上滑跟手：只写 CSS 变量，绝不 refresh / 重渲染。
  function onTouchMove(e) {
    if (!touchStart || !touchStart.el || !e.touches || !e.touches.length) return;
    var dy = e.touches[0].clientY - touchStart.y;
    if (dy > -8) return;
    touchStart.swiping = true;
    clearTimeout(longTimer);
    clearTimeout(longStageTimer);
    touchStart.el.classList.remove('is-longpress');
    touchStart.el.classList.add('is-swiping');
    if (ui().selectedUid === touchStart.uid) {
      touchStart.el.style.setProperty('--drag-y', Math.max(-90, dy) + 'px');
    }
  }
  function onTouchEnd(e) {
    clearTimeout(longTimer);
    clearTimeout(longStageTimer);
    if (!touchStart || !e.changedTouches || !e.changedTouches.length) return;
    var el = touchStart.el;
    var dy = e.changedTouches[0].clientY - touchStart.y;
    var shouldPlay = dy < -60 && touchStart.uid && ui().selectedUid === touchStart.uid;
    if (el) {
      clearTouchVisual(el);
      if (!shouldPlay) {
        micro(el, [
          { filter: 'brightness(1.18)' }, { filter: 'brightness(1)' }
        ], 180);
      }
    }
    // 样本由 FX.play 在引擎回调内同步采样（此刻 DOM 尚未重绘），起点与手指位置一致。
    if (shouldPlay) submitPlay();
    touchStart = null;
  }
  function onTouchCancel() {
    clearTimeout(longTimer);
    clearTimeout(longStageTimer);
    if (touchStart) clearTouchVisual(touchStart.el);
    touchStart = null;
  }

  Input.init = function (el, dispatcher, sound) {
    rootEl = el;
    dispatch = dispatcher || dispatch;
    sfx = sound || sfx;
    rootEl.addEventListener('click', onClick);
    rootEl.addEventListener('touchstart', onTouchStart, { passive: true });
    rootEl.addEventListener('touchmove', onTouchMove, { passive: true });
    rootEl.addEventListener('touchend', onTouchEnd, { passive: true });
    rootEl.addEventListener('touchcancel', onTouchCancel, { passive: true });
    rootEl.addEventListener('pointerdown', function () { if (QBS.Main && QBS.Main.armAudio) QBS.Main.armAudio(); }, { passive: true });
  };
  Input.reset = reset;
  return Input;
});
