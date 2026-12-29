/*
 * 七步杀 · 视觉动效层 visual.js（横屏牌桌适配）
 * ------------------------------------------------------------------
 * 契约：
 *  - 由 main.js 在 g.on(ev, ...) 回调内与 sfx() 同帧调用 FX.play(ev, payload)；
 *    本模块在回调内同步采样 getBoundingClientRect()，两次 rAF 后才落动画。
 *  - fire-and-forget：不 await、不 setTimeout 播音效、绝不阻断 game.step()。
 *  - 只动 transform / opacity / filter / box-shadow / background；全屏层 #fx-layer fixed / pointer-events:none / z-index:40。
 *  - 任何 payload 缺失 / 节点不存在都静默降级，不抛错。
 *
 * 横屏改动：飞牌起点=底部扇形手牌 → 终点=中部出牌区；判定=顶部判定区；
 * 回合横幅沿牌桌扫过；命中震屏改为「镜头固定 + 头像抖动 + 伤害数字」。
 * 关键命中节点（造成伤害 / 锦囊命中）走 800ms 重演：抬牌→前推放大1.6→落桌翻面→朱红光晕+粒子。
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
  var MAX_CONCURRENT = 10;
  var EASE_OUT = 'cubic-bezier(.22,.8,.30,1)';
  var EASE_MOVE = 'cubic-bezier(.2,.7,.3,1)';
  var EASE_IN = 'cubic-bezier(.50,0,.90,.4)';
  // 关键命中：0–100ms 抬起，100–500ms 加速前推，500ms 硬停，500–800ms 零位移翻面
  var EASE_HIT = 'cubic-bezier(.45,0,.85,.35)';
  var HIT_MS = 800;
  var FLIP_MS = 180;

  function safePid(pid) { return String(pid == null ? '' : pid).replace(/[^0-9a-zA-Z_-]/g, ''); }
  function dur(ms) { return Math.max(40, Math.round(ms / speed)); }
  function cardName(card) {
    if (!card) return '';
    if (typeof card === 'string') return card;
    return String(card.displayName || card.name || '');
  }
  function playerName(pid) {
    try {
      var st = QBS.Render && QBS.Render.lastState && QBS.Render.lastState();
      var p = st && st.players && st.players[pid];
      return p ? (p.heroName || p.name || '') : '';
    } catch (e) { return ''; }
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
  function judgeEl() { return query('[data-role="judge-zone"]'); }
  function playEl() { return query('[data-role="play-zone"]'); }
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
    if (!root || !root.innerWidth) return { x: 0, y: 0, w: 1600, h: 900, cx: 800, cy: 450 };
    return { x: 0, y: 0, w: root.innerWidth, h: root.innerHeight, cx: root.innerWidth / 2, cy: root.innerHeight / 2 };
  }
  /** 把 1600×900 设计坐标换算到已缩放舞台的视口 rect（FX 层是 fixed 视口坐标）。 */
  function designRect(stageRect, x, y, w, h) {
    var base = stageRect || rectOf(tableEl());
    if (!base) return { x: x, y: y, w: w, h: h, cx: x + w / 2, cy: y + h / 2 };
    var sx = base.w / 1600, sy = base.h / 900;
    return { x: base.x + x * sx, y: base.y + y * sy, w: w * sx, h: h * sy,
      cx: base.x + (x + w / 2) * sx, cy: base.y + (y + h / 2) * sy };
  }

  /** 事件回调内同步采样：只存 rect 与纯文本，不存 DOM 引用（DOM 随后会被 patch）。 */
  function sample(kind, payload) {
    var p = payload || {};
    var s = { kind: kind, pid: p.pid, source: p.source, amount: p.amount, name: cardName(p.card), type: p.card && p.card.type };
    var cardUid = p.card && p.card.uid;
    var discard = rectOf(discardEl());
    var deck = rectOf(deckEl());
    var judgeZone = rectOf(judgeEl());
    var playZone = rectOf(playEl());
    var actor = rectOf(seatEl(p.pid));
    var st = state();
    var me = st && st.players && st.players[st.self];
    var handRect = (cardUid && me && String(p.pid) === String(st.self))
      ? rectOf(query('.hand-card[data-uid="' + safePid(cardUid) + '"]')) : null;

    if (kind === 'playCard' || kind === 'trick' || kind === 'equip') {
      // 横屏：手牌扇形 → 中部出牌区
      s.from = handRect || actor || deck;
      s.to = playZone || discard || deck || viewport();
      if (kind === 'equip') s.to = rectOf(seatEl(p.pid)) || s.to;
    } else if (kind === 'damage') {
      // 重演落点仍是出牌区；伤害数字/头像抖动作用在受击座位
      s.from = handRect || lastFlightEnd || discard || rectOf(seatEl(p.source)) || deck;
      s.landing = playZone || lastFlightEnd || discard || deck || viewport();
      s.to = actor || discard || viewport();
      s.amount = Number(p.amount) || 1;
    } else if (kind === 'draw') {
      s.from = deck; s.to = actor;
    } else if (kind === 'judge') {
      // 横屏：判定牌落在顶部判定区
      s.from = judgeZone || deck; s.to = s.from;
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
      // v1.0.21：阵亡浮字带出身份（阵亡 · 反贼）
      var kp = st && st.players && st.players[p.pid];
      s.roleName = p.roleName || (kp && kp.dead ? (kp.deadRoleName || kp.identityName || '') : '');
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
  /** 延迟触发一段 fx，可被 FX.clear / cancelKind('damage') 取消，防节点泄漏。 */
  function laterFx(ms, fn, key) {
    var handle = { timer: null, cancelled: false };
    handle.cancel = function () {
      if (handle.cancelled) return;
      handle.cancelled = true;
      if (handle.timer) clearTimeout(handle.timer);
      unregister(handle);
    };
    register(key, handle);
    handle.expiresAt = Date.now() + dur(ms);
    handle.timer = setTimeout(function () {
      if (handle.cancelled) return;
      unregister(handle);
      fn();
    }, dur(ms));
    return handle;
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
    handle.expiresAt = Date.now() + ms + 80;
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
    register(key, handle);
    handle.expiresAt = Date.now() + ms + 80;
    handle.timer = setTimeout(cleanup, ms + 80);
    try {
      if (el.animate) {
        handle.anim = el.animate(frames, { duration: ms, easing: opts.easing || EASE_OUT, fill: 'none' });
        if (handle.anim) handle.anim.onfinish = cleanup;
      } else {
        el.classList.add(handle.cls);
      }
    } catch (e) { /* 定时器已保证清理 */ }
  }

  // 横屏座位用 left/top 定位，无基础 transform；FX 不再叠加 translateX(-50%)。
  function baseTransform() { return ''; }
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
      x: from.cx - 26, y: from.cy - 36, w: 52, h: 72
    });
    if (!node) return;
    var dx = to.cx - from.cx;
    var dy = to.cy - from.cy;
    if (opts.holdMs) {
      var flyMs = opts.duration || 380, totalMs = flyMs + opts.holdMs;
      var endScale = opts.endScale || 1.6;
      var fOff = flyMs / totalMs, hOff = Math.max(fOff, (totalMs - 120) / totalMs);
      var land = 'translate3d(' + dx.toFixed(1) + 'px,' + dy.toFixed(1) + 'px,0) rotate(0deg) scale(' + endScale + ')';
      animNode(node, [
        { transform: 'translate3d(0,0,0) rotate(-6deg) scale(1)', opacity: 1, offset: 0 },
        { transform: land, opacity: 1, offset: fOff },
        { transform: land, opacity: 1, offset: hOff },
        { transform: land, opacity: 0, offset: 1 }
      ], { duration: totalMs, easing: EASE_MOVE, fill: 'forwards' }, opts.key);
    } else {
      animNode(node, [
        { transform: 'translate3d(0,0,0) rotate(-6deg)', opacity: 1, offset: 0 },
        { transform: 'translate3d(' + (dx * .5).toFixed(1) + 'px,' + (dy * .5 - 18).toFixed(1) + 'px,0) rotate(0deg)', opacity: 1, offset: .5 },
        { transform: 'translate3d(' + dx.toFixed(1) + 'px,' + dy.toFixed(1) + 'px,0) rotate(0deg) scale(.9)', opacity: .92, offset: 1 }
      ], { duration: opts.duration || 380, easing: EASE_MOVE, fill: 'forwards' }, opts.key);
    }
    lastFlightEnd = { cx: to.cx, cy: to.cy, x: to.x, y: to.y, w: to.w, h: to.h };
  }

  /* ---------------- 关键命中 800ms 重演（镜头固定 / 零震屏） ---------------- */
  function hitGlow(rect, sx) {
    if (!rect) return;
    var r = 40 * (sx || 1);
    var node = makeNode('fx-hit-glow', '', { x: rect.cx - r, y: rect.cy - r, w: r * 2, h: r * 2 });
    if (!node) return;
    animNode(node, [
      { transform: 'scale(.45)', opacity: .65, filter: 'brightness(1.2)' },
      { transform: 'scale(2.0)', opacity: 0, filter: 'brightness(1)' }
    ], { duration: 280, easing: EASE_OUT }, 'damage');
  }
  function hitParticles(rect, sx) {
    if (!rect) return;
    var unit = sx || 1;
    // 14 枚：铜金 8 + 朱红 6；90–140px 扩散 + 重力下沉 12px
    for (var i = 0; i < 14; i++) {
      (function (idx) {
        var angle = (Math.PI * 2 * idx / 14) + (idx % 2 ? .12 : 0);
        var dist = (90 + (idx % 5) * 12) * unit;
        var dx = Math.cos(angle) * dist;
        var dy = Math.sin(angle) * dist + 12 * unit;
        var size = (3 + (idx % 4)) * Math.max(.75, unit);
        var node = makeNode('fx-particle' + (idx < 8 ? ' is-gold' : ''), '', {
          x: rect.cx - size / 2, y: rect.cy - size / 2, w: size, h: size
        });
        if (!node) return;
        animNode(node, [
          { transform: 'translate3d(0,0,0) scale(1)', opacity: 1 },
          { transform: 'translate3d(' + dx.toFixed(1) + 'px,' + dy.toFixed(1) + 'px,0) scale(.35)', opacity: 0 }
        ], { duration: 280, easing: EASE_OUT }, 'damage');
      })(i);
    }
  }
  function landingTrace(rect, sx) {
    if (!rect) return;
    var w = 104 * (sx || 1), h = 146 * (sx || 1);
    var node = makeNode('fx-landing-trace', '', { x: rect.cx - w / 2, y: rect.cy - h / 2, w: w, h: h });
    if (!node) return;
    animNode(node, [
      { transform: 'scale(1)', opacity: 1 },
      { transform: 'scale(1.04)', opacity: 0 }
    ], { duration: 300, easing: EASE_OUT }, 'damage');
  }
  function damageNumber(rect, amount, sx) {
    if (!rect) return;
    var n = Math.max(1, Number(amount) || 1);
    var unit = sx || 1;
    var node = makeNode('fx-float fx-damage-num', '-' + n, {
      x: rect.cx - 24 * unit, y: rect.cy - 18 * unit, w: 72 * unit, h: 44 * unit
    });
    if (!node) return;
    animNode(node, [
      { transform: 'translate3d(0,0,0) scale(.86)', opacity: 0 },
      { transform: 'translate3d(0,-8px,0) scale(1)', opacity: 1, offset: .25 },
      { transform: 'translate3d(0,-36px,0) scale(1)', opacity: 0 }
    ], { duration: 260, easing: EASE_OUT }, 'damage');
  }
  function avatarPulse(seat) {
    var avatar = seat && seat.querySelector ? seat.querySelector('.seat-avatar') : null;
    if (!avatar) return;
    // 局部缩放 + 亮度脉冲，无位移、无震屏
    animExisting(avatar, [
      { transform: 'scale(1)', filter: 'brightness(1)' },
      { transform: 'scale(1.06)', filter: 'brightness(1.25)', offset: .5 },
      { transform: 'scale(1)', filter: 'brightness(1)' }
    ], { duration: 240, easing: EASE_OUT }, 'damage');
  }
  function criticalHit(s) {
    var from = s.from || viewport();
    var land = s.landing || s.to || viewport();
    var dx = land.cx - from.cx;
    var dy = land.cy - from.cy;
    var stage = rectOf(tableEl());
    var sx = stage ? stage.w / 1600 : 1;
    var liftEnd = 100 / HIT_MS;   // 0–100ms 抬起
    var moveEnd = 500 / HIT_MS;   // 100–500ms 加速前推，500ms 硬停
    var flipEnd = 680 / HIT_MS;   // 500–680ms 翻面，末段位移恒为 0
    var card = makeNode('fx-fly-card fx-hit-card ' + (s.type ? 'type-' + s.type : ''), s.name || '', {
      x: from.cx - 52, y: from.cy - 73, w: 104, h: 146
    });
    if (card) {
      animNode(card, [
        { transform: 'translate3d(0,12px,0) scale(1) perspective(600px) rotateY(0deg)', opacity: 1, offset: 0, easing: EASE_OUT },
        { transform: 'translate3d(0,-20px,0) scale(1) perspective(600px) rotateY(0deg)', opacity: 1, offset: liftEnd, easing: EASE_HIT },
        { transform: 'translate3d(' + dx.toFixed(1) + 'px,' + dy.toFixed(1) + 'px,0) scale(1.6) perspective(600px) rotateY(0deg)', opacity: 1, offset: moveEnd, easing: 'linear' },
        { transform: 'translate3d(' + dx.toFixed(1) + 'px,' + dy.toFixed(1) + 'px,0) scale(1.6) rotateY(180deg) perspective(600px)', opacity: 1, offset: flipEnd, easing: 'linear' },
        { transform: 'translate3d(' + dx.toFixed(1) + 'px,' + dy.toFixed(1) + 'px,0) scale(1.55) perspective(600px) rotateY(180deg)', opacity: .92, offset: 1 }
      ], { duration: HIT_MS, easing: EASE_HIT, fill: 'forwards' }, 'damage');
    }
    lastFlightEnd = { cx: land.cx, cy: land.cy, x: land.x, y: land.y, w: land.w, h: land.h };
    // 500ms 落桌急停：朱红光晕 + 残影；520ms 粒子；540ms 头像脉冲 + 伤害数字。
    laterFx(500, function () { landingTrace(land, sx); hitGlow(land, sx); }, 'damage');
    laterFx(520, function () { hitParticles(land, sx); }, 'damage');
    var seat = seatEl(s.pid);
    laterFx(540, function () {
      avatarPulse(seat);
      damageNumber(s.to || (seat && rectOf(seat)) || land, s.amount, sx);
    }, 'damage');
  }

  // ------------------------- 14 个事件处理器 -------------------------

  function onSkill(s) {
    var seat = seatEl(s.pid);
    if (seat) {
      var b = baseTransform(seat);
      animExisting(seat, [
        { transform: b + 'scale(1)', filter: 'brightness(1)' },
        { transform: b + 'scale(1.08)', filter: 'brightness(1.22)', offset: .45 },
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
    if (s.name && s.from) floatText(s.from, s.name, 'fx-skill-name', 'var(--copper-light)', 'skill');
    // 镜头固定：不再移动 .table，技能只做座位局部缩放。
  }

  function onPlayCard(s) {
    flyCard(s.from, s.to, { name: s.name, duration: 380, key: 'playCard', cls: 'type-' + (s.type || 'basic') });
    ripple(s.to, 'fx-land-gold', 'playCard');
  }

  function onTrick(s) {
    flyCard(s.from, s.to, { name: s.name, duration: 380, key: 'trick', cls: 'is-trick' });
    ripple(s.to, 'fx-land-cyan', 'trick');
    if (s.name && s.to) floatText(s.to, s.name, 'fx-trick-name', 'var(--type-trick)', 'trick');
  }

  function onEquip(s) {
    flyCard(s.from, s.to, { name: s.name, duration: 300, key: 'equip', cls: 'is-equip' });
    var seat = seatEl(s.pid);
    var slot = seat && seat.querySelector('.equip-row');
    if (slot) animExisting(slot, [
      { transform: 'scale(1)', filter: 'brightness(1)' },
      { transform: 'scale(1.08)', filter: 'brightness(1.25)', offset: .5 },
      { transform: 'scale(1)', filter: 'brightness(1)' }
    ], { duration: 240, easing: EASE_OUT }, 'equip');
  }

  function onDamage(s) {
    var to = s.to;
    var from = s.from;
    // 关键命中节点：取消这张牌的普通飞牌，改为 800ms 分层重演。
    cancelKind('playCard');
    cancelKind('trick');
    if (s.landing && s.amount) { criticalHit(s); return; }

    if (from && to && (Math.abs(from.cx - to.cx) > 4 || Math.abs(from.cy - to.cy) > 4)) {
      var dx = to.cx - from.cx;
      var dy = to.cy - from.cy;
      var len = Math.min(240, Math.max(8, Math.sqrt(dx * dx + dy * dy)));
      var ang = Math.atan2(dy, dx) * 180 / Math.PI;
      var line = makeNode('fx-impact', '', { x: from.cx, y: from.cy - 2, w: len, h: 4 });
      if (line) animNode(line, [
        { transform: 'rotate(' + ang + 'deg) scaleX(0)', opacity: 1 },
        { transform: 'rotate(' + ang + 'deg) scaleX(1)', opacity: 0 }
      ], { duration: 260, easing: EASE_IN }, 'damage');
    }
    var seat = seatEl(s.pid);
    avatarPulse(seat);
    if (to) ripple(to, 'fx-land-red', 'damage');
    if (to && s.amount) floatText(to, '-' + s.amount, 'fx-damage-num', 'var(--vermilion)', 'damage');
  }

  function onDodge(s) {
    if (!s.from) return;
    var dodgeLabel = s.name || (QBS.Core && QBS.Core.Data && QBS.Core.Data.t('card.dodge')) || 'DODGE';
    var center = rectOf(host && host.querySelector('[data-role="play-zone"]')) || viewport();
    flyCard(s.from, center, { name: dodgeLabel, duration: 380, holdMs: 900, endScale: 1.6, key: 'dodge', cls: 'is-response' });
    if (s.pid != null) {
      floatText({ cx: center.cx, cy: center.cy + 46 }, playerName(s.pid) + ' 打出【' + dodgeLabel + '】', 'fx-skill-name', 'var(--copper-light)', 'dodge');
    }
    var seat = seatEl(s.pid);
    if (seat) animExisting(seat, [
      { filter: 'brightness(1)', opacity: 1 },
      { filter: 'brightness(1.25)', opacity: .6, offset: .4 },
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
    if (s.from) floatText(s.from, '阵亡' + (s.roleName ? ' · ' + s.roleName : ''), 'fx-death-label', 'var(--vermilion)', 'kill');
    var vp = viewport();
    var glow = makeNode('fx-death-vignette', '', vp);
    if (glow) animNode(glow, [
      { transform: 'scale(1.06)', opacity: 0 },
      { transform: 'scale(1)', opacity: .38, offset: .45 },
      { transform: 'scale(.98)', opacity: 0 }
    ], { duration: 480, easing: EASE_IN }, 'kill');
  }

  function onTurnStart(s) {
    var label = (s.name || '') + (s.identity ? ' · ' + s.identity : '');
    // T15 §8.1：回合横幅固定设计位 (0,64,1600,72)，随舞台等比缩放。
    var banner = makeNode('fx-turn-banner', label, designRect(rectOf(tableEl()), 0, 64, 1600, 72));
    if (banner) animNode(banner, [
      { transform: 'translate3d(-100%,0,0)', opacity: 0 },
      { transform: 'translate3d(0,0,0)', opacity: 1, offset: .45 },
      { transform: 'translate3d(0,-12px,0)', opacity: 0 }
    ], { duration: 420, easing: EASE_OUT }, 'turnStart');
    var seat = seatEl(s.pid);
    if (seat) animExisting(seat, [
      { filter: 'brightness(1)', transform: baseTransform(seat) + 'scale(1)' },
      { filter: 'brightness(1.24)', transform: baseTransform(seat) + 'scale(1.04)', offset: .5 },
      { filter: 'brightness(1)', transform: baseTransform(seat) + 'scale(1)' }
    ], { duration: 380, easing: EASE_OUT }, 'turnStart');
  }

  function onDraw(s) {
    var el = deckEl();
    if (el) animExisting(el, [
      { transform: 'scale(1) translateY(0)', filter: 'brightness(1)' },
      { transform: 'scale(1.12) translateY(-4px)', filter: 'brightness(1.22)', offset: .45 },
      { transform: 'scale(1) translateY(0)', filter: 'brightness(1)' }
    ], { duration: 220, easing: EASE_OUT }, 'draw');
    if (s.from) {
      var card = makeNode('fx-draw-card', '', { x: s.from.cx - 20, y: s.from.cy - 28, w: 40, h: 56 });
      if (card) animNode(card, [
        { transform: 'translate3d(0,0,0)', opacity: .9 },
        { transform: 'translate3d(0,-20px,0)', opacity: 0 }
      ], { duration: 220, easing: EASE_OUT }, 'draw');
    }
  }

  function onJudge(s) {
    if (!s.from) return;
    var node = makeNode('fx-judge-card', s.name || '', { x: s.from.cx - 34, y: s.from.cy - 48, w: 68, h: 96 });
    if (node) animNode(node, [
      { transform: 'perspective(300px) rotateY(0deg) scale(.9)', opacity: 0 },
      { transform: 'perspective(300px) rotateY(90deg) scale(1)', opacity: 1, offset: .5 },
      { transform: 'perspective(300px) rotateY(0deg) scale(1)', opacity: 0 }
    ], { duration: 320, easing: EASE_OUT }, 'judge');
    ripple(s.from, 'fx-land-purple', 'judge');
  }

  function onPeach(s) {
    if (s.from && s.amount) floatText(s.from, '+' + s.amount, 'fx-heal-num', 'var(--identity-loyal)', 'peach');
    var seat = seatEl(s.pid);
    if (seat) animExisting(seat, [
      { filter: 'brightness(1)' }, { filter: 'brightness(1.28) saturate(1.2)', offset: .5 }, { filter: 'brightness(1)' }
    ], { duration: 280, easing: EASE_OUT }, 'peach');
  }

  function onWinLose(kind, s) {
    var vp = viewport();
    var glow = makeNode('fx-result-glow ' + (kind === 'lose' ? 'is-lose' : 'is-win'), '', vp);
    if (glow) animNode(glow, [
      { transform: 'scale(.86)', opacity: 0 },
      { transform: 'scale(1.04)', opacity: kind === 'lose' ? .50 : .34, offset: .45 },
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
      { transform: b + 'translateX(-3px)', filter: 'brightness(1.25)', offset: .25 },
      { transform: b + 'translateX(3px)', filter: 'brightness(1.25)', offset: .55 },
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
        if (snap.kind === 'damage' && snap.to && snap.amount) floatText(snap.to, '-' + snap.amount, 'fx-damage-num', 'var(--vermilion)', 'damage');
        if (snap.kind === 'peach' && snap.from && snap.amount) floatText(snap.from, '+' + snap.amount, 'fx-heal-num', 'var(--identity-loyal)', 'peach');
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
      FX.setSpeed(level === 1 ? .8 : 1); // 强 = 更华丽，不加速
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
  /** 当前活跃关键动效剩余毫秒，供 AI 步进门控使用。 */
  FX.remainingMs = function () {
    var now = Date.now(), max = 0;
    for (var i = 0; i < handles.length; i++) {
      var h = handles[i];
      if (h && !h.cancelled && h.expiresAt && h.expiresAt > now) {
        var r = h.expiresAt - now;
        if (r > max) max = r;
      }
    }
    return Math.round(max);
  };
  FX.stats = function () { return { nodes: nodes.length, pending: pending.length, running: handles.length, enabled: enabled, speed: speed, level: level }; };

  return FX;
});
