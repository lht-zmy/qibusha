'use strict';
/* 七步杀 · 数据完整性测试
   用法：node tests/data-integrity.js
   校验：42 英雄 / 94 技能 / 23 武器 / 160 张牌堆；intro/quote 等字段与 raw-*.json 逐字段一致；
        11 把生成立绘存在且为有效 JPEG；技能文本 ≤40 字；数据树无 undefined / NaN。
*/
var fs = require('fs');
var path = require('path');
var ROOT = path.join(__dirname, '..');
var HEROES = require(path.join(ROOT, 'src/js/data/heroes.js')).HEROES;
var WEAPONS = require(path.join(ROOT, 'src/js/data/weapons.js')).WEAPONS;
var CARDS = require(path.join(ROOT, 'src/js/data/cards.js'));
var Core = require(path.join(ROOT, 'src/js/engine/core.js'));
var RAW_H = require(path.join(ROOT, 'tools/raw-heroes.json'));
var RAW_W = require(path.join(ROOT, 'tools/raw-weapons.json'));

var pass = 0, fail = 0;
function ok(cond, name, detail) {
  if (cond) { pass++; console.log('  [PASS] ' + name); }
  else { fail++; console.log('  [FAIL] ' + name + (detail ? '  << ' + detail : '')); }
}
function section(t) { console.log('\n=== ' + t + ' ==='); }
function abs(p) { return path.join(ROOT, 'src', p.replace(/^\/+/, '')); }
function isJPEG(file) {
  if (!fs.existsSync(file)) return false;
  var b = fs.readFileSync(file);
  return b.length > 1000 && b[0] === 0xff && b[1] === 0xd8 &&
         b[b.length - 2] === 0xff && b[b.length - 1] === 0xd9;
}
function scanBad(v, p, out) {
  if (v === undefined) { out.push(p + ' = undefined'); return; }
  if (typeof v === 'number' && !isFinite(v)) { out.push(p + ' = ' + v); return; }
  if (typeof v === 'string' && (v === 'undefined' || v === 'NaN')) { out.push(p + ' = "' + v + '"'); return; }
  if (Array.isArray(v)) { v.forEach(function (x, i) { scanBad(x, p + '[' + i + ']', out); }); return; }
  if (v && typeof v === 'object') {
    Object.keys(v).forEach(function (k) { scanBad(v[k], p + '.' + k, out); });
  }
}

console.log('==== 七步杀 · 数据完整性测试 ====');

section('1. 数量契约');
ok(HEROES.length === 42, '英雄 42 名', '实际 ' + HEROES.length);
var skillCount = HEROES.reduce(function (a, h) { return a + (h.skills || []).length; }, 0);
ok(skillCount === 94, '技能 94 个', '实际 ' + skillCount);
ok(WEAPONS.length === 23, '武器 23 把', '实际 ' + WEAPONS.length);
ok(CARDS.BASIC_CARDS.length === 4 && CARDS.TRICK_CARDS.length === 12, '基本牌 4 / 锦囊牌 12');
var recipe = CARDS.DECK_RECIPE;
var basicSum = Object.keys(recipe.basic).reduce(function (a, k) { return a + recipe.basic[k]; }, 0);
var trickSum = Object.keys(recipe.trick).reduce(function (a, k) { return a + recipe.trick[k]; }, 0);
ok(basicSum + trickSum + recipe.weapons === 160, '牌堆配方合计 160（基本 ' + basicSum + ' + 锦囊 ' + trickSum + ' + 武器 ' + recipe.weapons + '）');
ok(recipe.total === 160, '配方声明 total = 160');
var built = Core.buildDeck({ seed: 2024 });
ok(built.length === 160, 'buildDeck 实出 160 张', '实际 ' + built.length);
ok(built.filter(function (c) { return c.type === 'equip'; }).length === 23, '牌堆含 23 把武器');

section('2. 原始数据逐字段一致（防编造）');
var rawH = {}, rawW = {};
RAW_H.forEach(function (h) { rawH[h.id] = h; });
RAW_W.forEach(function (w) { rawW[w.id] = w; });
ok(RAW_H.length === 42 && RAW_W.length === 29, 'raw-heroes 42 / raw-weapons 29');
{
  var diff = [], miss = [];
  HEROES.forEach(function (h) {
    var r = rawH[h.id];
    if (!r) { miss.push(h.id); return; }
    ['title', 'name', 'hp', 'intro', 'quote'].forEach(function (k) {
      if (h[k] !== r[k]) diff.push(h.id + '.' + k + ' 造数据=' + JSON.stringify(h[k]) + ' 原始=' + JSON.stringify(r[k]));
    });
    if (h.season !== r.season) diff.push(h.id + '.season');
  });
  ok(miss.length === 0, '42 英雄均能在 raw-heroes 中找到', miss.join(','));
  ok(diff.length === 0, 'title/name/hp/intro/quote/season 与原稿逐字段一致', diff.slice(0, 4).join(' | '));
}
{
  var diff = [], miss = [];
  WEAPONS.forEach(function (w) {
    var r = rawW[w.id];
    if (!r) { miss.push(w.id); return; }
    ['name', 'range', 'season'].forEach(function (k) {
      if (w[k] !== r[k]) diff.push(w.id + '.' + k + ' ' + JSON.stringify(w[k]) + ' vs ' + JSON.stringify(r[k]));
    });
    if (w.desc !== r.quote) diff.push(w.id + '.desc≠raw.quote');
  });
  ok(miss.length === 0, '23 武器均能在 raw-weapons 中找到', miss.join(','));
  ok(diff.length === 0, '武器 name/range/season 与 desc(=原始 quote) 一致', diff.slice(0, 4).join(' | '));
}
{
  var empty = [];
  HEROES.forEach(function (h) {
    if (!h.intro || !h.quote) empty.push(h.id);
    if (!h.skills || h.skills.length < 1 || h.skills.length > 3) empty.push(h.id + ':skills数');
  });
  ok(empty.length === 0, '每个英雄 intro/quote 非空且技能数 1–3', empty.slice(0, 4).join(','));
}

section('3. 技能文本长度与 trigger 枚举');
{
  var tooLong = [], emptyEffect = [];
  HEROES.forEach(function (h) {
    (h.skills || []).forEach(function (sk) {
      if ((sk.text || '').length > 40) tooLong.push(h.id + '/' + sk.id + '=' + (sk.text || '').length);
      if (!sk.effect) emptyEffect.push(h.id + '/' + sk.id);
    });
  });
  ok(tooLong.length === 0, '全部技能 text ≤40 字', tooLong.slice(0, 5).join(','));
  ok(emptyEffect.length === 0, '全部技能 effect 非空', emptyEffect.slice(0, 5).join(','));
  var supported = require(path.join(ROOT, 'src/js/engine/skills.js')).supportedTriggers;
  var badTrig = [];
  HEROES.forEach(function (h) {
    (h.skills || []).forEach(function (sk) {
      if (supported.indexOf(sk.trigger) < 0) badTrig.push(sk.id + ':' + sk.trigger);
    });
  });
  ok(badTrig.length === 0, '94 技能 trigger 均在引擎枚举内', badTrig.join(','));
}

section('4. 立绘资产（42 英雄 + 23 武器，含 11 把生成立绘）');
{
  var badArt = [];
  HEROES.forEach(function (h) {
    var p = abs(h.art);
    if (!isJPEG(p)) badArt.push(h.art);
  });
  ok(badArt.length === 0, '42 张英雄立绘存在且为有效 JPEG', badArt.slice(0, 4).join(','));
  badArt = [];
  WEAPONS.forEach(function (w) {
    if (!isJPEG(abs(w.art))) badArt.push(w.art);
  });
  ok(badArt.length === 0, '23 张武器立绘存在且为有效 JPEG', badArt.slice(0, 4).join(','));
  var generated = WEAPONS.filter(function (w) { return /assets\/weapons\/gen_/.test(w.art); });
  ok(generated.length === 11, '生成立绘恰好 11 把', '实际 ' + generated.length);
  var declared = ['revolver', 'winchester', 'sniper', 'gatling', 'blowdart', 'holybell',
                  'flaregun', 'laserbore', 'railgun', 'plasmacutter', 'harpoon'];
  var ids = generated.map(function (w) { return w.id; }).sort().join(',');
  ok(ids === declared.slice().sort().join(','), '生成立绘 id 与契约清单一致', ids);
}

section('5. 无 undefined / NaN');
{
  var bad = [];
  scanBad(HEROES, 'HEROES', bad);
  scanBad(WEAPONS, 'WEAPONS', bad);
  scanBad(CARDS, 'CARDS', bad);
  scanBad(built, 'DECK', bad);
  ok(bad.length === 0, '数据树中无 undefined / NaN / "undefined" 字面量', bad.slice(0, 5).join(' | '));
}

console.log('\n断言: ' + (pass + fail) + ' | PASS: ' + pass + ' | FAIL: ' + fail);
console.log(fail === 0 ? 'RESULT: PASS' : 'RESULT: FAIL');
process.exit(fail === 0 ? 0 : 1);
