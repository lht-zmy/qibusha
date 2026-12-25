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
  var suppressNextClick = false;
  var lastNavAt = 0;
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
    var wanted = s.pending && s.pending.type === 'respond' ? 'respond' : 'play';
    return (s.legal || []).filter(function (a) { return a.type === wanted && a.cardUid === uid; })[0] || null;
  }
  function autoTargets(uid) {
    var c = findCard(uid);
    return !!(c && (c.targeting === 'all' || c.targeting === 'all_other'));
  }
  function selectCard(uid) {
    var u = ui();
    var s = state();
    if (!s || !s.pending || s.pending.pid !== s.self || (s.pending.type !== 'play' && s.pending.type !== 'respond')) return;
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
    var s = state();
    var act = findAction(u.selectedUid);
    if (!act || !s || !s.pending) { sfx('error'); return; }
    lockHand(220);
    if (s.pending.type === 'respond') {
      dispatch({ type: 'respond', pid: s.self, cardUid: u.selectedUid, allow: s.pending.allow });
    } else {
      var targets = autoTargets(u.selectedUid) ? (act.targets || []) :
        (u.targetPid != null ? [u.targetPid] : (act.targets || []));
      dispatch({ type: 'play', pid: s.self, cardUid: u.selectedUid, targets: targets });
    }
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
  function toggleDiscard(uid) {
    var u = ui(), s = state();
    if (!s || !s.pending || s.pending.type !== 'discard') return;
    var arr = u.selectedDiscard, pos = arr.indexOf(uid);
    if (pos >= 0) arr.splice(pos, 1);
    else {
      var need = Math.max(1, Number(s.pending.need) || 1);
      if (arr.length >= need) { toast('只需弃置 ' + need + ' 张'); sfx('error'); return; }
      arr.push(uid);
    }
    sfx('select'); refresh();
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
      var need = Math.max(1, Number(s.pending.need) || 1);
      if (u.selectedDiscard.length !== need) { toast('请选择 ' + need + ' 张弃牌'); sfx('error'); return; }
      dispatch({ type: 'discard', pid: s.self, cardUids: u.selectedDiscard.slice() });
      reset(); return;
    }
  }
  function uDetailClose() {
    var u = ui(); u.detail = null; u.pendingSelectUid = null; refresh();
  }

  function onClick(e) {
    // 只吞掉本次 pointerup 自动生成的那一个 click；不能形成全局时间锁，
    // 否则玩家选完牌后立刻点“确认/目标”会被误判成重复点击。
    if (suppressNextClick) { suppressNextClick = false; return; }
    var t = e.target;
    var actEl = t.closest && t.closest('[data-act]');
    var act = actEl && actEl.getAttribute('data-act');
    // 导航类动作 250ms 防抖：连点入口不得穿透到下一页按钮造成跨页重复入栈
    var NAV_ACTS = { 'menu-start': 1, 'menu-entry': 1, 'mode-pick': 1, 'select-hero': 1,
      'school-tab': 1, 'school-back': 1, 'codex-back': 1, 'modes-back': 1, 'select-back': 1,
      'shop-back': 1, 'cos-back': 1, 'pack-back': 1, 'free-back': 1, 'settings': 1 };
    if (act && NAV_ACTS[act]) {
      var nowNav = Date.now();
      if (nowNav - lastNavAt < 180) return;
      lastNavAt = nowNav;
    }
    if (QBS.Main && QBS.Main.armAudio) QBS.Main.armAudio();

    // Screen actions (menu / codex / guide) delegated to Main.
    if (act && QBS.Main && QBS.Main.screenAction && QBS.Main.screenAction(act, actEl, e) === true) return;

    if (act === 'skill-modal-open') {
      var hid = actEl.getAttribute('data-hero-id') || (state() && state().players[state().self].heroId) || '';
      var skRaw = actEl.getAttribute('data-skill-index');
      var skKey = skRaw != null && skRaw !== '' ? Number(skRaw) : (actEl.getAttribute('data-skill-id') || null);
      if (QBS.Render && QBS.Render.openSkillModal) QBS.Render.openSkillModal(hid, skKey);
      return;
    }
    if (act === 'skill-modal-close') { if (QBS.Render && QBS.Render.closeSkillModal) QBS.Render.closeSkillModal(); return; }
    if (QBS.SkillUX && QBS.SkillUX.isCollecting()) {
      var pickCard = t.closest && t.closest('.hand-card');
      if (pickCard && QBS.SkillUX.onParamPickCard(pickCard.getAttribute('data-uid'))) return;
      var pickSeat = t.closest && t.closest('.seat');
      if (pickSeat && QBS.SkillUX.onParamPickSeat(Number(pickSeat.getAttribute('data-pid')))) return;
      var allowed = act === 'skill-modal-open' || act === 'settings' || act === 'close-detail' ||
        act === 'equip-detail' || act === 'codex-back' || act === 'deck-view';
      if (!allowed) { toast('请先完成或取消技能发动'); return; }
    }
    if (act === 'settings') { if (QBS.Main) QBS.Main.openSettings(); return; }
    if (act === 'restart') { if (QBS.Main) QBS.Main.restart(); return; }
    if (act === 'close-detail') { uDetailClose(); return; }
    if (act === 'equip-detail') {
      var es = state();
      var ep = es && es.players && es.players[Number(actEl.getAttribute('data-pid'))];
      var ec = ep && ep.equip && ep.equip[actEl.getAttribute('data-slot')];
      if (ec) {
        var eu = ui();
        eu.detail = Object.assign({ __equipped: true }, ec);
        eu.pendingSelectUid = null;
        sfx('tap'); refresh();
      }
      return;
    }
    if (act === 'use-card') {
      var uid = ui().pendingSelectUid;
      var cur = state();
      var isRespond = cur && cur.pending && cur.pending.type === 'respond' && cur.pending.pid === cur.self;
      var isDiscard = cur && cur.pending && cur.pending.type === 'discard' && cur.pending.pid === cur.self;
      uDetailClose();
      if (isDiscard && uid) {
        var arr = ui().selectedDiscard;
        var need = Math.max(1, Number(cur.pending.need) || 1);
        if (arr.indexOf(uid) < 0) {
          if (arr.length >= need) { toast('只需弃置 ' + need + ' 张'); sfx('error'); return; }
          arr.push(uid);
        }
        sfx('select'); refresh();
      } else if (uid && isRespond) { ui().selectedUid = uid; sfx('select'); refresh(); }
      else if (uid) selectCard(uid);
      return;
    }
    if (act === 'skill') {
      if (QBS.SkillUX && QBS.SkillUX.onSkillClick) {
        QBS.SkillUX.onSkillClick(actEl, state());
        return;
      }
      if (actEl.classList.contains('disabled')) {
        toast('【' + (actEl.getAttribute('aria-label') || actEl.textContent || '技能').trim() + '】' +
          (actEl.getAttribute('data-reason') || '当前不可发动'));
        sfx('error');
        return;
      }
      var s0 = state();
      var skId = actEl.getAttribute('data-skill-id');
      var cardUid = actEl.getAttribute('data-card-uid') || null;
      if (s0 && skId) {
        dispatch({ type: 'skill', pid: s0.self, skillId: skId, cardUid: cardUid });
        reset();
      }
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
      var u2 = ui(), ds = state();
      var need = Math.max(1, Number(ds.pending.need) || 1);
      if (u2.selectedDiscard.length !== need) { toast('请选择 ' + need + ' 张弃牌'); sfx('error'); return; }
      dispatch({ type: 'discard', pid: ds.self, cardUids: u2.selectedDiscard.slice() });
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
        toggleDiscard(cuid);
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
        if (autoTargets(u4.selectedUid)) { toast('此牌自动作用于全部合法目标'); }
        else if (a && (a.targets || []).indexOf(pid) >= 0) { u4.targetPid = pid; sfx('select'); refresh(); }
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
  function findDropTarget(x, y, uid) {
    var act = findAction(uid);
    if (!act || autoTargets(uid) || !(act.targets || []).length || !rootEl) return null;
    var seats = rootEl.querySelectorAll('.seat[data-pid]');
    for (var i = 0; i < seats.length; i++) {
      var pid = Number(seats[i].getAttribute('data-pid'));
      if (act.targets.indexOf(pid) < 0) continue;
      var r = seats[i].getBoundingClientRect();
      var pad = 18;
      if (x >= r.left - pad && x <= r.right + pad && y >= r.top - pad && y <= r.bottom + pad) return pid;
    }
    return null;
  }
  function paintDropTarget(pid) {
    if (!rootEl) return;
    Array.prototype.forEach.call(rootEl.querySelectorAll('.seat.is-drop-target'), function (n) {
      if (Number(n.getAttribute('data-pid')) !== pid) n.classList.remove('is-drop-target');
    });
    if (pid == null) return;
    var node = rootEl.querySelector('.seat[data-pid="' + pid + '"]');
    if (node) node.classList.add('is-drop-target');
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
    paintDropTarget(null);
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
    G.mode = 'IDLE'; G.pointerId = null; G.el = null; G.uid = null; G.card = null; G.hit = false; G.targetPid = null;
  }
  Input.abort = abortGesture;
  Input.clearZoom = clearZoom;
  Input.mode = function () { return G.mode; };

  function onPointerDown(e) {
    if (QBS.Main && QBS.Main.armAudio) QBS.Main.armAudio();
    if (e.isPrimary === false || G.mode !== 'IDLE' || (e.button != null && e.button !== 0)) return;
    if (QBS.SkillUX && QBS.SkillUX.isCollecting()) return;
    var skillEl = e.target.closest && e.target.closest('.skill-btn,.skill-passive-dot');
    if (skillEl && QBS.SkillUX && QBS.SkillUX.onPointerDown) {
      QBS.SkillUX.onPointerDown(skillEl, skillEl.getAttribute('data-skill-id'), e);
      return;
    }
    var markerEl = e.target.closest && e.target.closest('.skill-marker-dot');
    if (markerEl && QBS.SkillUX) {
      var key = markerEl.getAttribute('data-marker');
      var sM = state();
      var val = sM && sM.players[sM.self] && sM.players[sM.self].markers ? sM.players[sM.self].markers[key] : '';
      QBS.SkillUX.showReason('【' + key + '】' + (val === true ? '标记中' : (val != null ? '×' + val : '')) +
        '（剩余回合/来源技能未在标记数据中记录）', markerEl);
      return;
    }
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
      slot.style.left = 'calc(50% + ' + G.el.style.getPropertyValue('--cx') + ' - 68px)';
      slot.style.top = (12 + (parseFloat(G.el.style.getPropertyValue('--cy')) || 0)) + 'px';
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
      G.targetPid = findDropTarget(e.clientX, e.clientY, G.uid);
      paintDropTarget(G.targetPid);
      var dt = rootEl && rootEl.querySelector('[data-role="drop-target"]');
      if (dt) dt.classList.toggle('active', G.hit || G.targetPid != null);
    }
  }
  function onPointerUp(e) {
    if (G.pointerId != null && e.pointerId !== G.pointerId) return;
    var prevMode = G.mode;
    var el = G.el, uid = G.uid, card = G.card, hit = G.hit;
    var dropPid = G.targetPid;
    var draggedUp = e.clientY < G.startY - 56 * G.scale;
    if (prevMode === 'IDLE') return;
    suppressNextClick = true;
    // 浏览器自动 click 会在本轮事件末尾紧随 pointerup 到达；零延时后恢复，
    // 即使 DOM 更新导致自动 click 未生成，也不会吞掉玩家的下一次真实点击。
    setTimeout(function () { suppressNextClick = false; }, 0);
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
        toggleDiscard(uid);
      } else {
        ui().detail = card;
        ui().pendingSelectUid = uid;
        sfx('tap'); refresh();
      }
    } else if (prevMode === 'DRAG') {
      var act = findAction(uid);
      if (!reason && act && (hit || draggedUp || dropPid != null)) {
        clearDragVisual();
        lockHand(260);
        selectCard(uid);
        var u5 = ui();
        var ts = act.targets || [];
        if (dropPid != null && ts.indexOf(dropPid) >= 0) u5.targetPid = dropPid;
        else if (ts.length === 1) u5.targetPid = ts[0];
        // 直接拖到合法目标、单目标牌、群体牌和无目标牌均立即结算；
        // 需要手动指定单目标的牌落到中央时保留选择，再点高亮目标确认。
        if (dropPid != null || !ts.length || u5.targetPid != null || autoTargets(uid)) submitPlay();
        else toast('请选择金色高亮的目标');
      } else {
        if ((hit || draggedUp) && reason) { toast('不可出牌：' + reason); sfx('error'); }
        // 200ms rebound to empty slot
        if (el) micro(el, [
          { transform: getComputedStyle(el).transform },
          { transform: '' }
        ], REBOUND_MS);
        setTimeout(clearDragVisual, REBOUND_MS);
      }
    }
    G.mode = 'IDLE'; G.pointerId = null; G.el = null; G.uid = null; G.card = null; G.hit = false; G.targetPid = null;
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
    rootEl.addEventListener('pointermove', function (e) {
      if (QBS.SkillUX && QBS.SkillUX.onPointerMove) QBS.SkillUX.onPointerMove(e);
      onPointerMove(e);
    }, { passive: true });
    rootEl.addEventListener('pointerup', function (e) {
      if (QBS.SkillUX && QBS.SkillUX.onPointerUp) QBS.SkillUX.onPointerUp(e);
      onPointerUp(e);
    }, { passive: true });
    if (QBS.SkillUX && QBS.SkillUX.onMouseEnter) {
      rootEl.addEventListener('mouseover', function (e) {
        var n = e.target.closest && e.target.closest('.skill-btn,.skill-passive-dot,.skill-marker-dot');
        if (n) QBS.SkillUX.onMouseEnter(n, n.getAttribute('data-skill-id'));
      });
      rootEl.addEventListener('mouseout', function (e) {
        var n = e.target.closest && e.target.closest('.skill-btn,.skill-passive-dot,.skill-marker-dot');
        if (n) QBS.SkillUX.onMouseLeave();
      });
    }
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
