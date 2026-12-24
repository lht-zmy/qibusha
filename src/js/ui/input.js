/*
 * Qibusha v2 - Touch / Pointer Interaction
 * ---------------------------------------------------------------------------
 * Strict hand gesture state machine (spec section 4.1):
 *   IDLE -> PRESSED (250ms timer) -> DRAG (>8dp, cancels timer)
 *                                 -> ZOOM (250ms, no movement; blocks drag)
 *                                 -> CLICK (<250ms release)
 *   DRAG + center in table rect -> PLAY ; else 200ms rebound
 *   ZOOM + release -> 150ms restore ; system interrupt -> IDLE
 * ZOOM and DRAG are mutually exclusive for a single press.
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
  var suppressClickUntil = 0;
  var G = {
    mode: 'IDLE', pointerId: null, startX: 0, startY: 0, uid: null,
    el: null, card: null, timer: null, scale: 1, hit: false, lastToast: 0
  };
  var LONG_MS = 250;
  var DRAG_TP_DP = 8;
  var REBOUND_MS = 200;
  var RESTORE_MS = 150;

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
  function refresh() { if (QBS.Render && QBS.Render.lastState) QBS.Render.refresh(); }
  function reset() {
    var u = ui();
    u.selectedUid = null; u.targetPid = null; u.singleTarget = false;
    u.selectedDiscard = []; u.detail = null; u.pendingSelectUid = null;
    refresh();
  }
  function findAction(uid) {
    var s = state();
    if (!s) return null;
    return (s.legal || []).filter(function (a) { return a.type === 'play' && a.cardUid === uid; })[0] || null;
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
    micro(cardEl(uid), [{ filter: 'brightness(1)' }, { filter: 'brightness(1.28)' }, { filter: 'brightness(1)' }], 160);
  }
  function submitPlay() {
    var u = ui();
    var act = findAction(u.selectedUid);
    if (!act) { sfx('error'); return; }
    var targets = u.targetPid != null ? [u.targetPid] : (act.targets || []);
    lockHand(220);
    dispatch({ type: 'play', pid: state().self, cardUid: u.selectedUid, targets: targets });
    reset();
  }
  function lockHand(ms) {
    var fan = rootEl && rootEl.querySelector('[data-role="hand-scroll"]');
    if (fan) {
      fan.classList.add('locked');
      setTimeout(function () { fan.classList.remove('locked'); }, ms || 220);
    }
  }
  function toast(msg) {
    var node = rootEl && rootEl.querySelector('[data-role="gesture-toast"]');
    var now = Date.now();
    if (!node || now - G.lastToast < 600) return;
    G.lastToast = now;
    node.textContent = msg;
    node.classList.add('show');
    setTimeout(function () { node.classList.remove('show'); }, 1600);
  }
  function openHeroDetail(pid) {
    var s = state();
    var p = s && s.players && s.players[pid];
    if (!p) return;
    var u = ui();
    u.detail = { __hero: true, heroId: p.heroId, heroName: p.heroName, name: p.name,
                 title: p.heroTitle || p.heroName, hp: p.hp, maxHp: p.maxHp,
                 skills: p.skills || [], identityName: p.identityName };
    u.pendingSelectUid = null;
    sfx('tap'); refresh();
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
  function uDetailClose() {
    var u = ui(); u.detail = null; u.pendingSelectUid = null; refresh();
  }

  function onClick(e) {
    if (Date.now() < suppressClickUntil) return;
    var t = e.target;
    var actEl = t.closest && t.closest('[data-act]');
    var act = actEl && actEl.getAttribute('data-act');
    if (QBS.Main && QBS.Main.armAudio) QBS.Main.armAudio();

    // Screen actions (menu / codex / guide) delegated to Main.
    if (act && QBS.Main && QBS.Main.screenAction && QBS.Main.screenAction(act, actEl, e) === true) return;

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
      if (cardUid && QBS.Render) QBS.Render.markLearned(cardUid);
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
      } else openHeroDetail(pid);
      return;
    }
  }

  /* ---------------- Gesture state machine ---------------- */
  function stageScale() {
    var stage = typeof document !== 'undefined' && document.getElementById('stage');
    if (!stage || !stage.getBoundingClientRect) return 1;
    var r = stage.getBoundingClientRect();
    return r.width ? r.width / 1600 : 1;
  }
  function dropRect() {
    var node = rootEl && rootEl.querySelector('[data-role="drop-target"]');
    if (!node || !node.getBoundingClientRect) return null;
    return node.getBoundingClientRect();
  }
  function centerInDrop(el) {
    var r = el && el.getBoundingClientRect ? el.getBoundingClientRect() : null;
    var d = dropRect();
    if (!r || !d) return false;
    var cx = r.left + r.width / 2, cy = r.top + r.height / 2;
    return cx >= d.left && cx <= d.right && cy >= d.top && cy <= d.bottom;
  }
  function findCard(uid) {
    var s = state();
    if (!s || !s.players[s.self] || !Array.isArray(s.players[s.self].hand)) return null;
    return s.players[s.self].hand.filter(function (c) { return c.uid === uid; })[0] || null;
  }
  function clearZoom() {
    var bd = rootEl && rootEl.querySelector('[data-role="zoom-backdrop"]');
    var zp = rootEl && rootEl.querySelector('[data-role="zoom-panel"]');
    if (bd) bd.classList.remove('show');
    if (zp) zp.classList.remove('show');
    if (G.el) G.el.classList.remove('is-zoomed');
  }
  function clearDragVisual() {
    if (G.el) {
      G.el.classList.remove('is-dragging', 'is-shaking', 'is-pressing');
      G.el.style.removeProperty('--drag-x');
      G.el.style.removeProperty('--drag-y');
      G.el.style.removeProperty('--lift');
      G.el.style.removeProperty('--rot');
    }
    var fan = rootEl && rootEl.querySelector('[data-role="hand-scroll"]');
    if (fan) fan.classList.remove('is-dragging');
    var dt = rootEl && rootEl.querySelector('[data-role="drop-target"]');
    if (dt) dt.classList.remove('active');
    var ghost = rootEl && rootEl.querySelector('[data-role="card-ghost"]');
    if (ghost && ghost.parentNode) ghost.parentNode.removeChild(ghost);
  }
  function abortGesture() {
    if (G.timer) { clearTimeout(G.timer); G.timer = null; }
    clearZoom();
    clearDragVisual();
    if (G.pointerId != null && G.el && G.el.releasePointerCapture) {
      try { G.el.releasePointerCapture(G.pointerId); } catch (e) {}
    }
    G.mode = 'IDLE'; G.pointerId = null; G.el = null; G.uid = null; G.card = null; G.hit = false;
  }
  Input.abort = abortGesture;
  Input.mode = function () { return G.mode; };

  function onPointerDown(e) {
    if (QBS.Main && QBS.Main.armAudio) QBS.Main.armAudio();
    if (e.isPrimary === false || G.mode !== 'IDLE' || (e.button != null && e.button !== 0)) return;
    var el = e.target.closest && e.target.closest('.hand-card');
    if (!el) return;
    var s = state();
    if (!s || !s.pending || s.pending.pid !== s.self) return;
    var uid = el.getAttribute('data-uid');
    var card = findCard(uid);
    if (!card) return;
    e.preventDefault();
    G.mode = 'PRESSED';
    G.pointerId = e.pointerId;
    G.startX = e.clientX; G.startY = e.clientY;
    G.uid = uid; G.el = el; G.card = card; G.scale = stageScale(); G.hit = false;
    if (el.setPointerCapture) { try { el.setPointerCapture(e.pointerId); } catch (err) {} }
    el.classList.add('is-pressing');
    G.timer = setTimeout(function () {
      G.timer = null;
      if (G.mode !== 'PRESSED' || !G.el) return;
      G.mode = 'ZOOM'; // Once ZOOM, drag is disabled for this press.
      G.el.classList.remove('is-pressing');
      G.el.classList.add('is-zoomed');
      G.el.style.setProperty('--lift', '-120px');
      G.el.style.setProperty('--rot', '0deg');
      var bd = rootEl && rootEl.querySelector('[data-role="zoom-backdrop"]');
      var zp = rootEl && rootEl.querySelector('[data-role="zoom-panel"]');
      if (bd) bd.classList.add('show');
      if (zp) {
        zp.innerHTML = QBS.Render.zoomHtml(G.card, state());
        zp.style.setProperty('--zoom-accent', 'var(--gem-basic)');
        zp.classList.add('show');
      }
      if (typeof navigator !== 'undefined' && navigator.vibrate) { try { navigator.vibrate(10); } catch (err) {} }
      sfx('tap');
    }, LONG_MS);
  }
  function onPointerMove(e) {
    if (G.mode === 'ZOOM') return; // strict mutual exclusion
    if (G.pointerId != null && e.pointerId !== G.pointerId) return;
    if (G.mode === 'PRESSED') {
      var dx0 = e.clientX - G.startX, dy0 = e.clientY - G.startY;
      if (Math.hypot(dx0, dy0) <= DRAG_TP_DP * G.scale) return;
      if (G.timer) { clearTimeout(G.timer); G.timer = null; }
      G.mode = 'DRAG';
      G.el.classList.remove('is-pressing');
      G.el.classList.add('is-dragging');
      var fan = rootEl && rootEl.querySelector('[data-role="hand-scroll"]');
      if (fan) fan.classList.add('is-dragging');
      // Dashed empty slot at original fan position
      var slot = document.createElement('div');
      slot.className = 'card-slot card-slot-ghost';
      slot.setAttribute('data-role', 'card-ghost');
      slot.style.left = G.el.style.getPropertyValue('--cx');
      slot.style.top = G.el.style.getPropertyValue('--cy');
      var sc = fan || rootEl;
      if (sc) { slot.style.position = 'absolute'; sc.appendChild(slot); }
      var reason = QBS.Render.unavailableReason(G.card, state());
      if (reason) { G.el.classList.add('is-shaking'); toast('不可出牌：' + reason); }
      sfx('select');
    }
    if (G.mode === 'DRAG' && G.el) {
      var dx = (e.clientX - G.startX) / G.scale;
      var dy = (e.clientY - G.startY) / G.scale;
      G.el.style.setProperty('--drag-x', dx.toFixed(1) + 'px');
      G.el.style.setProperty('--drag-y', dy.toFixed(1) + 'px');
      G.hit = centerInDrop(G.el);
      var dt = rootEl && rootEl.querySelector('[data-role="drop-target"]');
      if (dt) dt.classList.toggle('active', G.hit);
    }
  }
  function onPointerUp(e) {
    if (G.pointerId != null && e.pointerId !== G.pointerId) return;
    var prevMode = G.mode;
    var el = G.el, uid = G.uid, card = G.card, hit = G.hit;
    if (prevMode === 'IDLE') return;
    suppressClickUntil = Date.now() + 120;
    if (G.timer) { clearTimeout(G.timer); G.timer = null; }
    if (G.pointerId != null && el && el.releasePointerCapture) {
      try { el.releasePointerCapture(G.pointerId); } catch (err) {}
    }
    clearZoom();
    var reason = card ? QBS.Render.unavailableReason(card, state()) : '';
    if (prevMode === 'ZOOM') {
      if (el) micro(el, [{ filter: 'brightness(1.12)' }, { filter: 'brightness(1)' }], RESTORE_MS);
      clearDragVisual();
    } else if (prevMode === 'PRESSED') {
      clearDragVisual();
      // CLICK (<250ms, no drag): original tap behavior
      var s = state();
      if (s && s.pending && s.pending.type === 'discard' && s.pending.pid === s.self) {
        var arr = ui().selectedDiscard;
        var pos = arr.indexOf(uid);
        if (pos >= 0) arr.splice(pos, 1); else arr.push(uid);
        sfx('select'); refresh();
      } else {
        ui().detail = card;
        ui().pendingSelectUid = uid;
        sfx('tap'); refresh();
      }
    } else if (prevMode === 'DRAG') {
      if (hit && !reason) {
        clearDragVisual();
        lockHand(220);
        suppressClickUntil = Date.now() + 260;
        var act = findAction(uid);
        if (act) {
          selectCard(uid);
          var ts = act.targets || [];
          if (!ts.length) submitPlay();
          else toast('已命中牌桌，请选择目标');
        }
      } else {
        if (hit && reason) { toast('不可出牌：' + reason); sfx('error'); }
        // 200ms rebound to empty slot
        if (el) micro(el, [
          { transform: getComputedStyle(el).transform },
          { transform: '' }
        ], REBOUND_MS);
        setTimeout(clearDragVisual, REBOUND_MS);
      }
    }
    G.mode = 'IDLE'; G.pointerId = null; G.el = null; G.uid = null; G.card = null; G.hit = false;
  }
  function onPointerCancel() { abortGesture(); }
  function onContextMenu(e) {
    if (e.target && e.target.closest && e.target.closest('.hand-card')) e.preventDefault();
  }

  Input.init = function (el, dispatcher, sound) {
    rootEl = el;
    dispatch = dispatcher || dispatch;
    sfx = sound || sfx;
    rootEl.addEventListener('click', onClick);
    rootEl.addEventListener('pointerdown', onPointerDown, { passive: false });
    rootEl.addEventListener('pointermove', onPointerMove, { passive: true });
    rootEl.addEventListener('pointerup', onPointerUp, { passive: true });
    rootEl.addEventListener('pointercancel', onPointerCancel, { passive: true });
    rootEl.addEventListener('contextmenu', onContextMenu);
    rootEl.addEventListener('selectstart', function (e) {
      if (e.target && e.target.closest && e.target.closest('.hand-card')) e.preventDefault();
    });
    if (typeof window !== 'undefined') {
      window.addEventListener('blur', onPointerCancel);
      window.addEventListener('pointercancel', onPointerCancel);
      document.addEventListener('visibilitychange', function () { if (document.hidden) onPointerCancel(); });
    }
  };
  Input.reset = reset;
  return Input;
});
