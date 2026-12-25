/*
 * 七步杀 · 统一导航栈 UIRouter（对应学堂重构提示词 V1.1 附章 A）
 * ------------------------------------------------------------------
 * 铁律：
 *  - 一个栈 + 一个返回入口 HandleBack；UI 返回按钮 / 安卓物理返回 / Esc 全部收口于此
 *  - 三类层：Page（进栈）/ Modal（进栈，遮罩拦截）/ Overlay（不进栈）
 *  - Close 顺序固定：Cleanup → OnClose → 出栈；Cleanup 停本层定时器/退订事件/清临时状态
 *  - 空栈只提示「再按一次退出」，2 秒内第二次才真退；绝不从任意页面直接 Quit
 */
(function (root, factory) {
  var ns = (typeof globalThis !== 'undefined' ? globalThis.QBS : null) || (root && root.QBS) || {};
  if (typeof globalThis !== 'undefined') globalThis.QBS = ns;
  if (root) root.QBS = ns;
  var out = ns.UIRouter = ns.UIRouter || {};
  if (typeof module === 'object' && module.exports) module.exports = out;
  factory(out, ns, root);
})(typeof globalThis !== 'undefined' ? globalThis : this, function (R, QBS, root) {
  'use strict';

  var stack = [];
  var history = [];
  var quitArmedAt = 0;
  var QUIT_WINDOW = 2000;
  var onConfirmQuit = null;
  var onToast = null;

  function log(action, detail) {
    history.push({ action: action, detail: detail || '', at: Date.now() });
    if (history.length > 10) history.shift();
  }
  function top() { return stack.length ? stack[stack.length - 1] : null; }
  function find(id) {
    for (var i = stack.length - 1; i >= 0; i--) if (stack[i].id === id) return i;
    return -1;
  }
  function makeLayer(id, opts) {
    var o = opts || {};
    return {
      id: id,
      type: o.type || 'page',
      render: o.render || null,
      onOpen: o.onOpen || null,
      onClose: o.onClose || null,
      closableByBack: o.closableByBack !== false,
      closableByMask: o.closableByMask !== false,
      state: 'active',
      openedAt: Date.now(),
      timers: [],
      subs: [],
      temp: Object.create(null)
    };
  }
  function cleanup(layer) {
    for (var i = 0; i < layer.timers.length; i++) {
      try { clearTimeout(layer.timers[i]); } catch (e) {}
      try { clearInterval(layer.timers[i]); } catch (e) {}
    }
    layer.timers = [];
    for (var j = 0; j < layer.subs.length; j++) {
      try { layer.subs[j](); } catch (e) {}
    }
    layer.subs = [];
    layer.temp = Object.create(null);
  }
  function restore(layer) {
    if (!layer) return;
    if (layer.render) layer.render();
    if (layer.onOpen) layer.onOpen();
  }

  // 记录当前界面为栈顶：同 id 已存在时先 PopTo 它下方再入栈（单例语义）
  var restoring = false;
  function record(id, opts) {
    var o = opts || {};
    if (o.type === 'overlay') return null;
    if (restoring && o.type !== 'modal') return top(); // restore 重入保护，避免重复压栈
    var idx = find(id);
    if (idx >= 0) {
      if (idx === stack.length - 1) return stack[idx]; // 已在栈顶，复用不重复入栈
      while (stack.length > idx) pop();
    }
    var layer = makeLayer(id, o);
    stack.push(layer);
    log('Push(' + id + ')', o.detail);
    if (layer.onOpen) layer.onOpen();
    return layer;
  }
  function pop() {
    var layer = stack.pop();
    if (!layer) return null;
    cleanup(layer);
    if (layer.onClose) layer.onClose();
    log('Pop(' + layer.id + ')', 'life=' + (Date.now() - layer.openedAt) + 'ms');
    restoring = true;
    try { restore(top()); } finally { restoring = false; }
    return layer;
  }
  function popTo(id) {
    var idx = find(id);
    if (idx < 0) return null;
    var last = null;
    while (stack.length > idx + 1) last = pop();
    return last;
  }
  function replace(id, opts) {
    if (stack.length) pop();
    return record(id, opts);
  }
  function handleBack() {
    for (var i = stack.length - 1; i >= 0; i--) {
      var layer = stack[i];
      if (layer.type === 'overlay') continue;
      if (!layer.closableByBack) { log('Back(blocked)', layer.id); return true; }
      while (stack.length > i) pop();
      return true;
    }
    var now = Date.now();
    if (quitArmedAt && now - quitArmedAt <= QUIT_WINDOW) {
      quitArmedAt = 0;
      log('ConfirmQuit', 'double-back');
      if (onConfirmQuit) onConfirmQuit();
      return true;
    }
    quitArmedAt = now;
    log('Back', 'empty-stack toast');
    if (onToast) onToast('再按一次退出');
    return true;
  }
  function setTimer(layerId, fn, ms, interval) {
    var layer = find(layerId) >= 0 ? stack[find(layerId)] : top();
    var id = interval ? setInterval(fn, ms) : setTimeout(fn, ms);
    if (layer) layer.timers.push(id);
    return id;
  }
  function subscribe(layerId, target, ev, fn, options) {
    var layer = find(layerId) >= 0 ? stack[find(layerId)] : top();
    target.addEventListener(ev, fn, options);
    var off = function () { target.removeEventListener(ev, fn, options); };
    if (layer) layer.subs.push(off);
    return off;
  }
  function bindSystemBack(opts) {
    var o = opts || {};
    onConfirmQuit = o.onConfirmQuit || null;
    onToast = o.onToast || null;
    if (root && root.document) {
      root.document.addEventListener('keydown', function (e) {
        if (e.key !== 'Escape' && e.keyCode !== 27) return;
        if (o.onEscape && o.onEscape()) return; // 优先关闭当前 Modal / 技能流程
        handleBack();
      });
      root.document.addEventListener('contextmenu', function (e) {
        if (e.button === 2) { e.preventDefault(); handleBack(); }
      });
    }
    // 不用 popstate 驱动游戏返回：Capacitor WebView 会在非返回操作时发出 popstate，
    // 导致「进入学堂/商城后立刻闪回主界面」。返回只认显式意图（Esc / 右键 / 物理返回键）。
    // Capacitor Android 物理返回键（250ms 节流，防插件与 WebView 双重上报）
    var lastBackAt = 0;
    if (root && root.Capacitor && root.Capacitor.Plugins && root.Capacitor.Plugins.App) {
      root.Capacitor.Plugins.App.addListener('backButton', function () {
        var now = Date.now();
        if (now - lastBackAt < 250) return;
        lastBackAt = now;
        handleBack();
      });
    }
  }
  function dump() {
    return {
      stack: stack.map(function (l) {
        return { id: l.id, type: l.type, state: l.state, lifeMs: Date.now() - l.openedAt,
                 timers: l.timers.length, subs: l.subs.length };
      }),
      history: history.slice()
    };
  }
  function reset() { while (stack.length) { var l = stack.pop(); cleanup(l); } history = []; quitArmedAt = 0; }

  R.record = record;
  R.push = record;
  R.pop = pop;
  R.popTo = popTo;
  R.replace = replace;
  R.handleBack = handleBack;
  R.top = top;
  R.depth = function () { return stack.length; };
  R.setTimer = setTimer;
  R.subscribe = subscribe;
  R.bindSystemBack = bindSystemBack;
  R.dump = dump;
  R.reset = reset;
  R.setQuitHandler = function (quitFn, toastFn) { onConfirmQuit = quitFn; onToast = toastFn; };
});
