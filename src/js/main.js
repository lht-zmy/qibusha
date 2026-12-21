/*
 * 七步杀 · 入口 main.js
 * 初始化对局、事件→音效、渲染/输入接线、AI 驱动、开始/重开/设置。
 * SFX 由 audio 成员提供；缺失或未解锁时全部静默降级。
 */
(function (root, factory) {
  var ns = (typeof globalThis !== 'undefined' ? globalThis.QBS : null) || (root && root.QBS) || {};
  if (typeof globalThis !== 'undefined') globalThis.QBS = ns;
  if (root) root.QBS = ns;
  var out = ns.Main = ns.Main || {};
  if (typeof module === 'object' && module.exports) module.exports = out;
  factory(out, ns);
})(typeof globalThis !== 'undefined' ? globalThis : this, function (Main, QBS) {
  'use strict';

  var root = (typeof globalThis !== 'undefined' ? globalThis : null);
  var game = null;
  var selfSlot = 0;
  var level = 2;
  var speed = 420;
  var timer = null;
  var steps = 0;
  var armed = false;
  var mounted = false;
  var unbindEvents = [];
  var RING_MS = 30000;
  var ringTurnKey = '';
  var ringStartAt = Date.now();

  function FX() { return QBS.FX || (root && root.QBS && root.QBS.FX) || null; }
  function fx(kind, payload) {
    try {
      var f = FX();
      if (f && typeof f.play === 'function') f.play(kind, payload);
    } catch (e) { /* 动效永远不能阻断对局 */ }
  }
  function SFX() { return root.SFX || QBS.SFX || null; }
  function sfx(kind, payload) {
    try {
      var s = SFX();
      if (s && typeof s.sfx === 'function') s.sfx(kind, payload);
    } catch (e) { /* 音效永远不能阻断对局 */ }
  }
  function bgm(kind) {
    try {
      var s = SFX();
      if (s && typeof s.bgm === 'function') s.bgm(kind);
    } catch (e) { /* noop */ }
  }
  function unlockAudio() {
    if (armed) return true;
    try {
      var s = SFX();
      armed = !!(s && typeof s.arm === 'function' && s.arm());
    } catch (e) { armed = false; }
    return armed;
  }

  function el(id) { return document.getElementById(id); }
  /** 固定 1600×900 舞台等比缩放居中，非 16:9 视口留边不拉伸。 */
  function fitStage() {
    var stage = el('stage');
    if (!stage || !root || !root.innerWidth) return;
    var s = Math.min(root.innerWidth / 1600, root.innerHeight / 900);
    stage.style.transform = 'translate(-50%, -50%) scale(' + s + ')';
  }
  /** 右下圆钮环形倒计时：纯视觉，不改引擎回合推进；每回合重置。 */
  function updateRing() {
    if (!docQuery()) return;
    var c = docQuery()('[data-role="turn-ring"]');
    if (!c || !c.setAttribute) return;
    var p = Math.max(0, Math.min(1, (Date.now() - ringStartAt) / RING_MS));
    c.setAttribute('stroke-dashoffset', (283 * p).toFixed(1));
  }
  function docQuery() {
    return (typeof document !== 'undefined' && document && typeof document.querySelector === 'function') ? document.querySelector : null;
  }
  function syncRing(state) {
    var key = state.round + '|' + state.current;
    if (key !== ringTurnKey) { ringTurnKey = key; ringStartAt = Date.now(); }
    updateRing();
  }
  function renderNow() {
    if (!game) return;
    var state = game.getState(selfSlot);
    QBS.Render.render(state);
    syncRing(state);
  }
  function schedule(fn, ms) {
    clearTimeout(timer);
    timer = setTimeout(fn, ms);
  }
  function bindEngineEvents(g) {
    unbindEvents.forEach(function (off) { try { if (typeof off === 'function') off(); } catch (e) {} });
    unbindEvents = [];
    var map = {
      draw: 'draw', playCard: 'playCard', kill: 'death', dodge: 'dodge', damage: 'damage',
      peach: 'peach', trick: 'trick', equip: 'equip', judge: 'judge', turnStart: 'turnStart', skill: 'skill'
    };
    Object.keys(map).forEach(function (ev) {
      // 音效走别名（kill→death），FX 必须走原始事件名，否则 kill 高光永不触发。
      var off = g.on(ev, function (payload) {
        sfx(map[ev], payload);
        fx(ev, payload);
      });
      unbindEvents.push(off);
    });
    unbindEvents.push(g.on('win', function (p) {
      if (p && p.pid === selfSlot) bgm('win');
      sfx('win', p);
      fx('win', p);
    }));
    unbindEvents.push(g.on('lose', function (p) {
      if (p && p.pid === selfSlot) bgm('lose');
      sfx('lose', p);
      fx('lose', p);
    }));
  }

  function loop() {
    if (!game) return;
    var probe = game.getState(selfSlot);
    if (probe.gameOver) {
      renderNow();
      return;
    }
    if (++steps > 12000) {
      game.raw.log.push({ t: probe.round, text: '[engine] 全局步数保护，对局已停止' });
      renderNow();
      return;
    }
    var pid = probe.pending ? probe.pending.pid : probe.current;
    if (pid === selfSlot) {
      renderNow();
      return;
    }
    var state = game.getState(pid);
    var action = QBS.AI.aiDecide(state, pid, level);
    game.step(action);
    schedule(loop, speed);
  }

  function dispatch(action) {
    if (!game) return;
    try { game.step(action); } catch (e) { sfx('error'); }
    renderNow();
    schedule(loop, 90);
  }

  function start(opts) {
    opts = opts || {};
    clearTimeout(timer);
    unbindEvents.forEach(function (off) { try { if (typeof off === 'function') off(); } catch (e) {} });
    unbindEvents = [];
    try {
      var f0 = FX();
      if (f0) {
        if (typeof f0.unbind === 'function') f0.unbind();
        if (typeof f0.clear === 'function') f0.clear();
      }
    } catch (e) { /* 动效清理失败不影响新局 */ }
    steps = 0;
    selfSlot = opts.selfSlot == null ? selfSlot : Number(opts.selfSlot);
    if (opts.level) level = Math.max(1, Math.min(3, Number(opts.level)));
    game = QBS.Core.newGame({
      seed: opts.seed,
      selfSlot: selfSlot,
      humanHeroId: opts.heroId,
      heroIds: opts.heroIds
    });
    QBS.UIState = { selectedUid: null, targetPid: null, singleTarget: false, selectedDiscard: [], detail: null, pendingSelectUid: null };
    if (!mounted) {
      QBS.Render.mount(el('app'));
      QBS.Input.init(el('app'), dispatch, sfx);
      mounted = true;
    }
    try {
      var f1 = FX();
      if (f1 && typeof f1.init === 'function') f1.init(el('app'));
    } catch (e) { /* noop */ }
    bindEngineEvents(game);
    bgm('play');
    renderNow();
    schedule(loop, 500);
  }

  function restart() {
    var panel = el('settings-panel');
    var heroSel = panel && panel.querySelector('[data-field="hero"]');
    var idSel = panel && panel.querySelector('[data-field="identity"]');
    var lvSel = panel && panel.querySelector('[data-field="level"]');
    start({
      heroId: heroSel && heroSel.value,
      selfSlot: idSel ? Number(idSel.value) : selfSlot,
      level: lvSel ? Number(lvSel.value) : level,
      seed: Date.now() % 2147483647
    });
  }

  function heroOptions() {
    var list = QBS.HEROES || [];
    if (!list.length) return '<option value="">随机武将</option>';
    return '<option value="">随机武将</option>' + list.map(function (h) {
      return '<option value="' + QBS.Render.esc(h.id) + '">' + QBS.Render.esc(h.name || h.title || h.id) + '</option>';
    }).join('');
  }
  function openSettings() {
    var panel = el('settings-panel');
    if (!panel) return;
    if (!panel.innerHTML) {
      panel.innerHTML =
        '<div class="settings-card">' +
          '<h2>设置</h2>' +
          '<label>身份<select data-field="identity">' +
            '<option value="0">主公</option><option value="1">忠臣</option>' +
            '<option value="2">反贼</option><option value="3">反贼</option><option value="4">内奸</option>' +
          '</select></label>' +
          '<label>武将<select data-field="hero">' + heroOptions() + '</select></label>' +
          '<label>难度<select data-field="level">' +
            '<option value="1">简单</option><option value="2" selected>普通</option><option value="3">困难</option>' +
          '</select></label>' +
          '<label>AI 速度<select data-field="speed">' +
            '<option value="650">慢</option><option value="420" selected>标准</option><option value="180">快</option>' +
          '</select></label>' +
          '<label>动效<select data-field="fxlevel">' +
            '<option value="0">关</option><option value="1">精简</option><option value="2" selected>标准</option><option value="3">强</option>' +
          '</select></label>' +
          '<div class="settings-actions">' +
            '<button class="btn primary" data-set="apply">开始新局</button>' +
            '<button class="btn" data-set="close">关闭</button>' +
          '</div>' +
        '</div>';
      panel.addEventListener('click', function (e) {
        var b = e.target.closest && e.target.closest('[data-set]');
        if (!b) return;
        var what = b.getAttribute('data-set');
        sfx('button');
        if (what === 'close') { panel.classList.remove('show'); return; }
        var sp = panel.querySelector('[data-field="speed"]');
        speed = sp ? Number(sp.value) : 420;
        var fxSel = panel.querySelector('[data-field="fxlevel"]');
        try {
          var f2 = FX();
          if (f2 && typeof f2.setLevel === 'function') f2.setLevel(fxSel ? fxSel.value : 2);
        } catch (e) { /* noop */ }
        panel.classList.remove('show');
        restart();
      });
    }
    var idSel = panel.querySelector('[data-field="identity"]');
    if (idSel) idSel.value = String(selfSlot);
    panel.classList.add('show');
  }

  function boot() {
    root.addEventListener('touchstart', armAudio, { passive: true, once: true });
    root.addEventListener('pointerdown', armAudio, { passive: true, once: true });
    root.addEventListener('resize', function () {
      fitStage();
      try { var f = FX(); if (f && typeof f.clear === 'function') f.clear(); } catch (e) {}
    }, { passive: true });
    fitStage();
    document.addEventListener('visibilitychange', function () {
      if (!document.hidden) unlockAudio();
      try { var f = FX(); if (f && typeof f.clear === 'function') f.clear(); } catch (e) {}
    });
    setInterval(updateRing, 200);
    start({ selfSlot: 0, level: 2, seed: Date.now() % 2147483647 });
  }
  function armAudio() {
    var wasArmed = armed;
    if (unlockAudio() && !wasArmed) sfx('ready');
  }

  Main.start = start;
  Main.restart = restart;
  Main.openSettings = openSettings;
  Main.armAudio = armAudio;
  Main.dispatch = dispatch;
  Main.boot = boot;
  QBS.start = start;
  return Main;
});
