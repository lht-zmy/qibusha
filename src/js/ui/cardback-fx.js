/*
 * 七步杀 · 卡背动效实例控制器（B0–B4）
 * 硬规则：
 *  - 只允许三处播放：我方牌堆顶首张 / 对局开场揭示 / 翻牌或打出瞬间
 *  - 对手手牌、牌堆下层、弃牌堆恒静态（playMotion=false）
 *  - 同屏动效实例数上限 2；低端机（内存<3GB 或降级动效）全静态
 *  - 首帧等于静态图，无闪白
 */
(function (root, factory) {
  var ns = (typeof globalThis !== 'undefined' ? globalThis.QBS : null) || (root && root.QBS) || {};
  if (typeof globalThis !== 'undefined') globalThis.QBS = ns;
  if (root) root.QBS = ns;
  var out = ns.CardbackFX = ns.CardbackFX || {};
  if (typeof module === 'object' && module.exports) module.exports = out;
  factory(out, ns, root);
})(typeof globalThis !== 'undefined' ? globalThis : this, function (FX, QBS, root) {
  'use strict';

  var MAX_CONCURRENT = 2;
  var POSITIONS = { deck_top: 1, opening_reveal: 1, flip_or_play_once: 1 };
  var active = 0;

  function lowEnd() {
    var nav = root && root.navigator;
    if (nav && nav.deviceMemory && Number(nav.deviceMemory) < 3) return true;
    if (root && typeof root.matchMedia === 'function' &&
        root.matchMedia('(prefers-reduced-motion: reduce)').matches) return true;
    return false;
  }
  function motionClass(cb) {
    if (!cb) return 'B0';
    if (cb.tier === 'legend' || /B3|B4/.test(String(cb.motion_level || ''))) return 'B3';
    if (cb.tier === 'rare' || cb.motion_level === 'L2') return 'B2';
    if (cb.tier === 'fine' || cb.motion_level === 'L1') return 'B1';
    return 'B0';
  }
  function shouldPlay(position, cb) {
    if (!POSITIONS[position] || lowEnd() || active >= MAX_CONCURRENT) return false;
    return motionClass(cb) !== 'B0';
  }
  function decorate(el, cb, position) {
    if (!el) return false;
    var cls = shouldPlay(position, cb) ? motionClass(cb) : 'B0';
    el.classList.remove('play-motion', 'cb-mB1', 'cb-mB2', 'cb-mB3', 'cb-mB4');
    if (cls !== 'B0') {
      el.classList.add('play-motion', 'cb-m' + cls);
      active = Math.min(MAX_CONCURRENT, active + 1);
    }
    return cls !== 'B0';
  }
  function release() { active = Math.max(0, active - 1); }

  FX.POSITIONS = POSITIONS;
  FX.MAX_CONCURRENT = MAX_CONCURRENT;
  FX.lowEnd = lowEnd;
  FX.motionClass = motionClass;
  FX.shouldPlay = shouldPlay;
  FX.decorate = decorate;
  FX.release = release;
  FX.activeCount = function () { return active; };
  FX.reset = function () { active = 0; };
});
