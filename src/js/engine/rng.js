/*
 * 七步杀 · 随机底座（身份随机与选将体系提示词 §2）
 *  - 一局一个 matchSeed（64 位，来自 crypto 安全随机）
 *  - 四路独立子流：identity / draft / shuffle / judge，互不干扰
 *  - 洗牌唯一实现 Fisher-Yates；同 seed + 同操作序列完全可复现
 */
(function (root, factory) {
  var ns = (typeof globalThis !== 'undefined' ? globalThis.QBS : null) || (root && root.QBS) || {};
  if (typeof globalThis !== 'undefined') globalThis.QBS = ns;
  if (root) root.QBS = ns;
  var out = ns.RNG = ns.RNG || {};
  if (typeof module === 'object' && module.exports) module.exports = out;
  factory(out, ns, root);
})(typeof globalThis !== 'undefined' ? globalThis : this, function (R, QBS, root) {
  'use strict';

  function newSeed() {
    var c = root && (root.crypto || root.msCrypto);
    if (c && typeof c.getRandomValues === 'function') {
      var a = new Uint32Array(2);
      c.getRandomValues(a);
      return String(a[0] * 4294967296 + a[1]);
    }
    var t = (root && root.performance && root.performance.now) ? root.performance.now() : 0;
    return String(((Date.now() >>> 0) * 2654435761 + Math.floor(t * 1000) + Math.floor(Math.random() * 4294967295)) >>> 0);
  }
  function hash32(str) {
    var h = 2166136261 >>> 0;
    for (var i = 0; i < str.length; i++) {
      h ^= str.charCodeAt(i);
      h = Math.imul(h, 16777619) >>> 0;
    }
    return h >>> 0;
  }
  function derive(seed, stream, seat) {
    var s = hash32(String(seed) + '|' + String(stream || '') + '|' + (seat == null ? '' : String(seat)));
    return function () {
      s = (s + 0x6D2B79F5) >>> 0;
      var t = s;
      t = Math.imul(t ^ (t >>> 15), t | 1);
      t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }
  function shuffle(arr, rng) {
    for (var i = arr.length - 1; i > 0; i--) {
      var j = Math.floor(rng() * (i + 1));
      var tmp = arr[i]; arr[i] = arr[j]; arr[j] = tmp;
    }
    return arr;
  }
  function assignIdentities(labels, seed, seatCount) {
    var arr = labels.slice(0, seatCount);
    shuffle(arr, derive(seed, 'identity'));
    return arr;
  }

  R.newSeed = newSeed;
  R.hash32 = hash32;
  R.derive = derive;
  R.shuffle = shuffle;
  R.assignIdentities = assignIdentities;
  R.STREAMS = ['identity', 'draft', 'shuffle', 'judge'];
});
