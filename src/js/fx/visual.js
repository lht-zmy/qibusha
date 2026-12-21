/*
 * 七步杀 · 视觉动效层 visual.js
 * ------------------------------------------------------------------
 * 与 fx/audio.js 同构的 UMD 模块；对外暴露 QBS.FX（node 下 module.exports）。
 *
 * 契约：
 *  - 由 main.js 在 g.on(ev, ...) 回调内与 sfx() 同帧调用 FX.play(ev, payload)；
 *    本模块在回调内同步采样 getBoundingClientRect()，两次 rAF 后才落动画。
 *  - fire-and-forget：不 await、不 setTimeout 播音效、绝不阻断 game.step()。
 *  - 只动 transform / opacity / filter；全屏层 #fx-layer fixed / pointer-events:none / z-index:40。
 *  - 任何 payload 缺失 / 节点不存在都静默降级，不抛错。
 */
(function (root, factory) {
  var ns = (typeof globalThis !== 'undefined' ? globalThis.QBS : null) || (root && root.QBS) || {};
  if (typeof globalThis !== 'undefined') globalThis.QBS = ns;
  if (root) root.QBS = ns;
  var out = ns.FX = ns.FX || {};
  if (typeof module === 'object' && module.exports) module.exports = out;
  factory(out, ns, root);
})(typeof globalThis !== 'undefined' ? globalThis : this, function (FX, QBS, root) {
  'use strict';

  var doc = root && root.document ? root.document : null;
  var raf = root && typeof root.requestAnimationFrame === 'function' ? root.requestAnimationFrame : function (cb) { return setTimeout(cb, 16); };
  var caf = root && typeof root.cancelAnimationFrame === 'function' ? root.cancelAnimationFrame : function (id) { clearTimeout(id); };

  var layer = null;
  var host = null;
  var enabled = true;
  var speed = 1;
  var level = 2;              // 0 关 / 1 精简 / 2 标准 / 3 强
  var pending = [];
  var nodes = [];
  var running = {};
  var handles = [];
  var unbinders = [];
  var lastFlightEnd = null;   // 两段式飞牌：playCard 的落点，供 damage 复用
  var reduced = !!(root && typeof root.matchMedia === 'function' &&
    root.matchMedia('(prefers-reduced-motion: reduce)').matches);

  var MAX_NODES = 12;
  var MAX_CONCURRENT = 6;
  var EASE_OUT = 'cubic-bezier(.22,.8,.30,1)';
  var EASE_MOVE = 'cubic-bezier(.2,.7,.3,1)';
  var EASE_IN = 'cubic-bezier(.50,0,.90,.4)';

  function safePid(pid) { return String(pid == null ? '' : pid).replace(/[^0-9a-zA-Z_-]/g, ''); }
  function dur(ms) { return Math.max(40, Math.round(ms / speed)); }
  function cardName(card) {
    if (!card) return '';
    if (typeof card === 'string') return card;
    return String(card.displayName || card.name || '');
  }
  function skillName(p) {
    if (p && p.skill) return p.skill.name || p.skill.id || '';
    if (p && p.kind === 'showHand') return '展示手牌';
    return '';
  }
  function state() {
    try { return QBS.Render && QBS.Render.lastState && QBS.Render.lastState(); } catch (e) { return null; }
  }
  function query(sel) {
    if (!doc) return null;
    try { return (host || doc).querySelector(sel); } catch (e) { return null; }
  }
  function seatEl(pid) { return query('.seat[data-pid="' + safePid(pid) + '"]'); }
  function deckEl() { return query('[data-role="deck"]'); }
  function discardEl() { return query('[data-role="discard"]'); }
  function centerEl() { return query('.table-center'); }
  function tableEl() { return query('.table'); }

  function rectOf(el) {
    if (!el || typeof el.getBoundingClientRect !== 'function') return null;
    try {
      var r = el.getBoundingClientRect();
      if (!r || (!r.width && !r.height)) return null;
      return { x: r.left, y: r.top, w: r.width, h: r.height, cx: r.left + r.width / 2, cy: r.top + r.height / 2 };
    } catch (e) { return null; }
  }
  function viewport() {
    if (!root || !root.innerWidth) return { x: 0, y: 0, w: 360, h: 640, cx: 180, cy: 320 };
    return { x: 0, y: 0, w: root.innerWidth, h: root.innerHeight, cx: root.innerWidth / 2, cy: root.innerHeight / 2 };
  }

  /** 事件回调内同步采样：只存 rect 与纯文本，不存 DOM 引用（DOM 随后会被 patch）。 */
  function sample(kind, payload) {
    var p = payload || {};
    var s = { kind: kind, pid: p.pid, source: p.source, amount: p.amount, name: cardName(p.card), type: p.card && p.card.type };
    var cardUid = p.card && p.card.uid;
    var discard = rectOf(discardEl());
    var deck = rectOf(deckEl());
    var actor = rectOf(seatEl(p.pid));
    var st = state();
    var me = st && st.players && st.players[st.self];

    if (kind === 'playCard' || kind === 'trick' || kind === 'equip') {
      var from = null;
      if (me && String(p.pid) === String(st.self) && cardUid) {
        from = rectOf(query('.hand-card[data-uid="' + safePid(cardUid) + '"]'));
      }
      s.from = from || actor || deck;
      s.to = discard || deck || viewport();
      if (kind === 'equip') s.to = rectOf(seatEl(p.pid)) || s.to;
    } else if (kind === 'damage') {
      s.from = lastFlightEnd || discard || rectOf(seatEl(p.source)) || deck;
      s.to = actor || discard || viewport();
    } else if (kind === 'draw') {
      s.from = deck; s.to = actor;
    } else if (kind === 'judge') {
      s.from = rectOf(centerEl()) || deck; s.to = s.from;
    } else if (kind === 'skill') {
      s.name = skillName(p) || s.name;
      s.from = actor || deck; s.to = actor;
      if (p.target != null) s.to = rectOf(seatEl(p.target)) || s.to;
    } else if (kind === 'turnStart') {
      var pl = st && st.players && st.players[p.pid];
      s.name = (pl && (pl.heroName || pl.name)) || '';
      s.identity = pl && pl.identity;
      s.from = actor; s.to = actor;
    } else if (kind === 'kill') {
      s.from = actor; s.to = actor;
      s.sourceRect = rectOf(seatEl(p.source));
    } else if (kind === 'dodge' || kind === 'peach' || kind === 'invalidTarget') {
      s.from = actor; s.to = actor;
    } else if (kind === 'win' || kind === 'lose') {
      s.from = viewport(); s.to = viewport();
    } else {
      s.from = actor || discard || deck;
      s.to = discard || deck;
    }
    if (!s.from && !s.to) return null;
    return s;
  }

  function ensureLayer() {
    if (!doc || !doc.body) return null;
    if (layer && layer.parentNode) return layer;
    layer = doc.getElementById('fx-layer');
    if (!layer) {
      layer = doc.createElement('div');
      layer.id = 'fx-layer';
      doc.body.appendChild(layer);
    }
    layer.style.position = 'fixed';
    layer.style.inset = '0';
    layer.style.pointerEvents = 'none';
    layer.style.zIndex = '40';
    layer.style.overflow = 'hidden';
    return layer;
  }

  function dispose(node) {
    var i = nodes.indexOf(node);
    if (i >= 0) nodes.splice(i, 1);
    try { if (node.parentNode) node.parentNode.removeChild(node); } catch (e) {}
  }
  function trimNodes() {
    while (nodes.length > MAX_NODES) dispose(nodes[0]);
  }
  function makeNode(cls, text, rect) {
    var lay = ensureLayer();
    if (!lay || !rect) return null;
    var el = doc.createElement('div');
    el.className = 'fx-node ' + cls;
    if (text) el.textContent = String(text);
    el.style.position = 'fixed';
    el.style.left = rect.x + 'px';
    el.style.top = rect.y + 'px';
    el.style.width = rect.w + 'px';
    el.style.height = rect.h + 'px';
    lay.appendChild(el);
    nodes.push(el);
    trimNodes();
    return el;
  }

  function register(key, handle) {
    if (!key) key = '_misc';
    if (!running[key]) running[key] = [];
    running[key].push(handle);
    handles.push(handle);
    while (handles.length > MAX_CONCURRENT) {
      var old = handles.shift();
      if (old) old.cancel();
    }
  }
  function unregister(handle) {
    var i = handles.indexOf(handle);
    if (i >= 0) handles.splice(i, 1);
    Object.keys(running).forEach(function (k) {
      var arr = running[k];
      var j = arr.indexOf(handle);
      if (j >= 0) arr.splice(j, 1);
      if (!arr.length) delete running[k];
    });
  }
  function cancelKind(kind) {
    (running[kind] || []).slice().forEach(function (h) { h.cancel(); });
  }

  /** 动画化临时 fx 节点：结束即移除。 */
  function animNode(node, frames, opts, key) {
    if (!node) return;
    var ms = dur(opts.duration || 300);
    var handle = { anim: null, timer: null, cancelled: false };
    function cleanup() {
      if (handle.cancelled) return;
      handle.cancelled = true;
      if (handle.timer) clearTimeout(handle.timer);
      unregister(handle);
      dispose(node);
    }
    handle.cancel = function () {
      if (handle.cancelled) return;
      handle.cancelled = true;
      try { if (handle.anim) handle.anim.cancel(); } catch (e) {}
      if (handle.timer) clearTimeout(handle.timer);
      unregister(handle);
      dispose(node);
    };
    register(key, handle);
    // 兜底定时器：WAAPI finish 在后台标签/低端 WebView 可能不触发，节点必须自清理。
    handle.timer = setTimeout(cleanup, ms + 80);
    try {
      if (node.animate) {
        handle.anim = node.animate(frames, {
          duration: ms, easing: opts.easing || EASE_OUT, fill: opts.fill || 'none'
        });
        if (handle.anim) handle.anim.onfinish = cleanup;
      } else {
        node.classList.add('fx-fallback-' + (key || 'pulse'));
      }
    } catch (e) { /* 定时器已保证清理 */ }
  }

  /** 动画化既有节点（座位 / 牌堆 / 表格）：不创建也不移除节点。 */
  function animExisting(el, frames, opts, key) {
    if (!el) return;
    var ms = dur(opts.duration || 300);
    var handle = { anim: null, timer: null, cancelled: false, el: el, cls: 'fx-fb-' + key };
    handle.cancel = function () {
      if (handle.cancelled) return;
      handle.cancelled = true;
      try { if (handle.anim) handle.anim.cancel(); } catch (e) {}
      if (handle.timer) clearTimeout(handle.timer);
      try { el.classList.remove(handle.cls); } catch (e) {}
      unregister(handle);
    };
    function cleanup() {
      if (handle.cancelled) return;
      handle.cancelled = true;
      if (handle.timer) clearTimeout(handle.timer);
      try { el.classList.remove(handle.cls); } catch (e) {}
      unregister(handle);
    }
    handle.cancel = function () {
      if (handle.cancelled) return;
      handle.cancelled = true;
      try { if (handle.anim) handle.anim.cancel(); } catch (e) {}
      if (handle.timer) clearTimeout(handle.timer);
      try { el.classList.remove(handle.cls); } catch (e) {}
      unregister(handle);
    };
    register(key, handle);
    handle.timer = setTimeout(cleanup, ms + 80);
    try {
      if (el.animate) {
        handle.anim = el.animate(frames, {
          duration: ms, easing: opts.easing || EASE_OUT, fill: 'none'
        });
        if (handle.anim) handle.anim.onfinish = cleanup;
      } else {
        el.classList.add(handle.cls);
      }
    } catch (e) { /* 定时器已保证清理 */ }
  }

  function baseTransform(el) {
    return el && el.classList && el.classList.contains('is-self') ? 'translateX(-50%) ' : '';
  }
  function floatText(rect, text, cls, color, key) {
    if (!rect || !text) return;
    var node = makeNode('fx-float ' + cls, text, { x: rect.cx - 28, y: rect.cy - 18, w: 56, h: 36 });
    if (!node) return;
    if (color) node.style.color = color;
    animNode(node, [
      { transform: 'translate3d(0,8px,0) scale(.86)', opacity: 0 },
      { transform: 'translate3d(0,-2px,0) scale(1)', opacity: 1, offset: .25 },
      { transform: 'translate3d(0,-26px,0) scale(1)', opacity: 0 }
    ], { duration: 320, easing: EASE_OUT }, key);
  }
  function ripple(rect, cls, key) {
    if (!rect) return;
    var node = makeNode('fx-ripple ' + (cls || ''), '', { x: rect.cx - 18, y: rect.cy - 18, w: 36, h: 36 });
    if (!node) return;
    animNode(node, [
      { transform: 'scale(.5)', opacity: .9 },
      { transform: 'scale(1.6)', opacity: 0 }
    ], { duration: 320, easing: EASE_OUT }, key);
  }
  function flyCard(from, to, opts) {
    if (!from || !to) return;
    var node = makeNode('fx-fly-card ' + (opts.cls || ''), opts.name || '', {
      x: from.cx - 22, y: from.cy - 30, w: 44, h: 60
    });
    if (!node) return;
    var dx = to.cx - from.cx;
    var dy = to.cy - from.cy;
    animNode(node, [
      { transform: 'translate3d(0,0,0) rotate(-8deg) scale(1)', opacity: 1 },
      { transform: 'translate3d(' + dx + 'px,' + dy + 'px,0) rotate(0deg) scale(.82)', opacity: .92 }
    ], { duration: opts.duration || 340, easing: EASE_MOVE, fill: 'forwards' }, opts.key);
    lastFlightEnd = { cx: to.cx, cy: to.cy, x: to.x, y: to.y, w: to.w, h: to.h };
  }

  // ------------------------- 13 个事件处理器 -------------------------

  function onSkill(s) {
    var seat = seatEl(s.pid);
    if (seat) {
      var b = baseTransform(seat);
      animExisting(seat, [
        { transform: b + 'scale(1)', filter: 'brightness(1)' },
        { transform: b + 'scale(1.1)', filter: 'brightness(1.25)', offset: .45 },
        { transform: b + 'scale(1)', filter: 'brightness(1)' }
      ], { duration: 480, easing: EASE_OUT }, 'skill');
    }
    if (s.from) {
      var ring = makeNode('fx-skill-ring', '', { x: s.from.cx - s.from.w / 2, y: s.from.cy - s.from.h / 2, w: s.from.w, h: s.from.h });
      if (ring) animNode(ring, [
        { transform: 'scale(.86)', opacity: .9 },
        { transform: 'scale(1.16)', opacity: 0 }
      ], { duration: 480, easing: EASE_OUT }, 'skill');
    }
    if (s.name && s.from) floatText(s.from, s.name, 'fx-skill-name', 'var(--gold-light)', 'skill');
    var table = tableEl();
    if (table) animExisting(table, [
      { transform: 'translateX(0)' }, { transform: 'translateX(-5px)', offset: .25 },
      { transform: 'translateX(5px)', offset: .6 }, { transform: 'translateX(0)' }
    ], { duration: 240, easing: EASE_OUT }, 'skill-shake');
  }

  function onPlayCard(s) {
    flyCard(s.from, s.to, { name: s.name, duration: 340, key: 'playCard', cls: 'type-' + (s.type || 'basic') });
    ripple(s.to, 'fx-land-gold', 'playCard');
  }

  function onTrick(s) {
    flyCard(s.from, s.to, { name: s.name, duration: 340, key: 'trick', cls: 'is-trick' });
    ripple(s.to, 'fx-land-cyan', 'trick');
    if (s.name && s.to) floatText(s.to, s.name, 'fx-trick-name', 'var(--type-trick)', 'trick');
  }

  function onEquip(s) {
    flyCard(s.from, s.to, { name: s.name, duration: 300, key: 'equip', cls: 'is-equip' });
    var seat = seatEl(s.pid);
    var slot = seat && seat.querySelector('.equip-row');
    if (slot) animExisting(slot, [
      { transform: 'scale(1)', filter: 'brightness(1)' },
      { transform: 'scale(1.1)', filter: 'brightness(1.4)', offset: .5 },
      { transform: 'scale(1)', filter: 'brightness(1)' }
    ], { duration: 240, easing: EASE_OUT }, 'equip');
  }

  function onDamage(s) {
    var to = s.to;
    var from = s.from;
    if (from && to && (Math.abs(from.cx - to.cx) > 4 || Math.abs(from.cy - to.cy) > 4)) {
      var dx = to.cx - from.cx;
      var dy = to.cy - from.cy;
      var len = Math.max(8, Math.sqrt(dx * dx + dy * dy));
      var ang = Math.atan2(dy, dx) * 180 / Math.PI;
      var line = makeNode('fx-impact', '', { x: from.cx, y: from.cy - 2, w: len, h: 4 });
      if (line) animNode(line, [
        { transform: 'rotate(' + ang + 'deg) scaleX(0)', opacity: 1 },
        { transform: 'rotate(' + ang + 'deg) scaleX(1)', opacity: 0 }
      ], { duration: 260, easing: EASE_IN }, 'damage');
    }
    var seat = seatEl(s.pid);
    if (seat) {
      var b = baseTransform(seat);
      animExisting(seat, [
        { transform: b + 'translateX(0) scale(1)', filter: 'brightness(1)' },
        { transform: b + 'translateX(-3px) scale(1.02)', filter: 'brightness(1.7) saturate(1.4)', offset: .4 },
        { transform: b + 'translateX(3px) scale(1)', filter: 'brightness(1.2)', offset: .7 },
        { transform: b + 'translateX(0) scale(1)', filter: 'brightness(1)' }
      ], { duration: 420, easing: EASE_OUT }, 'damage');
    }
    var table = tableEl();
    if (table) animExisting(table, [
      { transform: 'translateX(0)' }, { transform: 'translateX(-3px)', offset: .5 }, { transform: 'translateX(0)' }
    ], { duration: 160, easing: EASE_IN }, 'damage-shake');
    if (to) ripple(to, 'fx-land-red', 'damage');
    if (to && s.amount) floatText(to, '-' + s.amount, 'fx-damage-num', 'var(--hp-red)', 'damage');
  }

  function onDodge(s) {
    if (!s.from) return;
    var ghost = makeNode('fx-dodge', '闪', { x: s.from.cx - 18, y: s.from.cy - 20, w: 36, h: 40 });
    if (ghost) animNode(ghost, [
      { transform: 'translate3d(0,0,0) scale(.9)', opacity: 0 },
      { transform: 'translate3d(-12px,-6px,0) scale(1.05)', opacity: .9, offset: .4 },
      { transform: 'translate3d(-40px,-14px,0) scale(1)', opacity: 0 }
    ], { duration: 240, easing: EASE_OUT }, 'dodge');
    var seat = seatEl(s.pid);
    if (seat) animExisting(seat, [
      { filter: 'brightness(1)', opacity: 1 },
      { filter: 'brightness(1.4)', opacity: .55, offset: .4 },
      { filter: 'brightness(1)', opacity: 1 }
    ], { duration: 240, easing: EASE_OUT }, 'dodge');
  }

  function onKill(s) {
    var seat = seatEl(s.pid);
    if (seat) {
      var b = baseTransform(seat);
      animExisting(seat, [
        { transform: b + 'translateY(0)', filter: 'grayscale(0)', opacity: 1 },
        { transform: b + 'translateY(6px)', filter: 'grayscale(1)', opacity: .42 }
      ], { duration: 480, easing: EASE_IN }, 'kill');
    }
    if (s.from) floatText(s.from, '阵亡', 'fx-death-label', 'var(--hp-red)', 'kill');
    var vp = viewport();
    var glow = makeNode('fx-death-vignette', '', vp);
    if (glow) animNode(glow, [
      { transform: 'scale(1.06)', opacity: 0 },
      { transform: 'scale(1)', opacity: .45, offset: .45 },
      { transform: 'scale(.98)', opacity: 0 }
    ], { duration: 480, easing: EASE_IN }, 'kill');
  }

  function onTurnStart(s) {
    var label = (s.name || '') + (s.identity ? ' · ' + s.identity : '');
    var vp = viewport();
    var banner = makeNode('fx-turn-banner', label, { x: 0, y: 0, w: vp.w, h: 56 });
    if (banner) animNode(banner, [
      { transform: 'translate3d(-100%,0,0)', opacity: 0 },
      { transform: 'translate3d(0,0,0)', opacity: 1, offset: .45 },
      { transform: 'translate3d(0,-14px,0)', opacity: 0 }
    ], { duration: 380, easing: EASE_OUT }, 'turnStart');
    var seat = seatEl(s.pid);
    if (seat) animExisting(seat, [
      { filter: 'brightness(1)', transform: baseTransform(seat) + 'scale(1)' },
      { filter: 'brightness(1.3)', transform: baseTransform(seat) + 'scale(1.04)', offset: .5 },
      { filter: 'brightness(1)', transform: baseTransform(seat) + 'scale(1)' }
    ], { duration: 380, easing: EASE_OUT }, 'turnStart');
  }

  function onDraw(s) {
    var el = deckEl();
    if (el) animExisting(el, [
      { transform: 'scale(1) translateY(0)', filter: 'brightness(1)' },
      { transform: 'scale(1.15) translateY(-5px)', filter: 'brightness(1.25)', offset: .45 },
      { transform: 'scale(1) translateY(0)', filter: 'brightness(1)' }
    ], { duration: 220, easing: EASE_OUT }, 'draw');
    if (s.from) {
      var card = makeNode('fx-draw-card', '', { x: s.from.cx - 16, y: s.from.cy - 22, w: 32, h: 44 });
      if (card) animNode(card, [
        { transform: 'translate3d(0,0,0)', opacity: .9 },
        { transform: 'translate3d(0,-16px,0)', opacity: 0 }
      ], { duration: 220, easing: EASE_OUT }, 'draw');
    }
  }

  function onJudge(s) {
    if (!s.from) return;
    var node = makeNode('fx-judge-card', s.name || '', { x: s.from.cx - 26, y: s.from.cy - 36, w: 52, h: 72 });
    if (node) animNode(node, [
      { transform: 'perspective(300px) rotateY(0deg) scale(.9)', opacity: 0 },
      { transform: 'perspective(300px) rotateY(90deg) scale(1)', opacity: 1, offset: .5 },
      { transform: 'perspective(300px) rotateY(0deg) scale(1)', opacity: 0 }
    ], { duration: 320, easing: EASE_OUT }, 'judge');
    ripple(s.from, 'fx-land-purple', 'judge');
  }

  function onPeach(s) {
    if (s.from && s.amount) floatText(s.from, '+' + s.amount, 'fx-heal-num', 'var(--qi-green)', 'peach');
    var seat = seatEl(s.pid);
    if (seat) animExisting(seat, [
      { filter: 'brightness(1)' }, { filter: 'brightness(1.35) saturate(1.3)', offset: .5 }, { filter: 'brightness(1)' }
    ], { duration: 280, easing: EASE_OUT }, 'peach');
  }

  function onWinLose(kind, s) {
    var vp = viewport();
    var glow = makeNode('fx-result-glow ' + (kind === 'lose' ? 'is-lose' : 'is-win'), '', vp);
    if (glow) animNode(glow, [
      { transform: 'scale(.86)', opacity: 0 },
      { transform: 'scale(1.04)', opacity: kind === 'lose' ? .55 : .38, offset: .45 },
      { transform: 'scale(1)', opacity: 0 }
    ], { duration: 500, easing: EASE_OUT }, kind);
    var bar = query('.action-bar.result-bar');
    if (bar) animExisting(bar, [
      { transform: 'translateY(' + (kind === 'lose' ? '8px' : '16px') + ')', opacity: 0 },
      { transform: 'translateY(0)', opacity: 1 }
    ], { duration: kind === 'lose' ? 300 : 420, easing: EASE_OUT }, kind);
  }

  function onInvalidTarget(s) {
    var seat = seatEl(s.pid);
    if (!seat) return;
    var b = baseTransform(seat);
    animExisting(seat, [
      { transform: b + 'translateX(0)', filter: 'brightness(1)' },
      { transform: b + 'translateX(-2px)', filter: 'brightness(1.6) saturate(1.6)', offset: .25 },
      { transform: b + 'translateX(2px)', filter: 'brightness(1.6) saturate(1.6)', offset: .55 },
      { transform: b + 'translateX(0)', filter: 'brightness(1)' }
    ], { duration: 240, easing: EASE_IN }, 'invalidTarget');
  }

  var HANDLERS = {
    skill: onSkill,
    playCard: onPlayCard,
    trick: onTrick,
    equip: onEquip,
    damage: onDamage,
    dodge: onDodge,
    kill: onKill,
    turnStart: onTurnStart,
    draw: onDraw,
    judge: onJudge,
    peach: onPeach,
    win: function (s) { onWinLose('win', s); },
    lose: function (s) { onWinLose('lose', s); },
    invalidTarget: onInvalidTarget
  };

  function run(snap) {
    if (!enabled || !snap) return;
    cancelKind(snap.kind);
    // 晕动敏感：关闭位移/旋转/震屏，只保留带符号的信息文本。
    if (reduced) {
      try {
        if (snap.kind === 'damage' && snap.to && snap.amount) floatText(snap.to, '-' + snap.amount, 'fx-damage-num', 'var(--hp-red)', 'damage');
        if (snap.kind === 'peach' && snap.from && snap.amount) floatText(snap.from, '+' + snap.amount, 'fx-heal-num', 'var(--qi-green)', 'peach');
      } catch (e) {}
      return;
    }
    var fn = HANDLERS[snap.kind];
    if (!fn) return;
    try { fn(snap); } catch (e) { /* 动效永不阻断对局 */ }
  }

  FX.init = function (el) {
    host = el || (doc && doc.getElementById('app')) || null;
    ensureLayer();
    return FX;
  };
  FX.play = function (kind, payload) {
    if (!enabled || !kind || !doc) return false;
    try {
      var snap = sample(kind, payload);
      if (!snap) return false;
      var job = { snap: snap, ids: [] };
      pending.push(job);
      if (pending.length > MAX_NODES) pending.shift();
      job.ids.push(raf(function () {
        job.ids.push(raf(function () {
          var i = pending.indexOf(job);
          if (i >= 0) pending.splice(i, 1);
          run(job.snap);
        }));
      }));
      return true;
    } catch (e) { return false; }
  };
  FX.setSpeed = function (multiplier) {
    var n = Number(multiplier);
    speed = isFinite(n) && n > 0 ? Math.max(.25, Math.min(4, n)) : 1;
    return speed;
  };
  FX.setEnabled = function (v) {
    enabled = !!v;
    if (!enabled) FX.clear();
    return enabled;
  };
  /** 0 关 / 1 精简 / 2 标准 / 3 强（对齐设置面板） */
  FX.setLevel = function (v) {
    var n = Number(v);
    level = isFinite(n) ? Math.max(0, Math.min(3, Math.round(n))) : 2;
    if (level === 0) FX.setEnabled(false);
    else {
      FX.setEnabled(true);
      FX.setSpeed(level === 3 ? 1.25 : (level === 1 ? .8 : 1));
    }
    return level;
  };
  FX.level = function () { return level; };

  FX.clear = function () {
    pending.forEach(function (job) {
      (job.ids || []).forEach(function (id) { try { caf(id); } catch (e) {} });
    });
    pending = [];
    handles.slice().forEach(function (h) { if (h) h.cancel(); });
    handles = [];
    running = {};
    nodes.slice().forEach(dispose);
    nodes = [];
    lastFlightEnd = null;
  };
  /** 绑定引擎事件（备用接线方式；main.js 默认在 g.on 内直接调用 play）。 */
  FX.bind = function (g) {
    if (!g || typeof g.on !== 'function') return function () {};
    var kinds = Object.keys(HANDLERS);
    var offs = kinds.map(function (kind) { return g.on(kind, function (payload) { FX.play(kind, payload); }); });
    var off = function () { offs.forEach(function (f) { if (typeof f === 'function') f(); }); };
    unbinders.push(off);
    return off;
  };
  FX.unbind = function () {
    unbinders.slice().forEach(function (f) { try { f(); } catch (e) {} });
    unbinders = [];
  };
  FX.kinds = function () { return Object.keys(HANDLERS); };
  FX.stats = function () { return { nodes: nodes.length, pending: pending.length, running: handles.length, enabled: enabled, speed: speed, level: level }; };

  return FX;
});
