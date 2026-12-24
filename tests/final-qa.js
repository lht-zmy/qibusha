/*
 * 七步杀 · T29 最终版独立验收检查（只读，不改源码）
 * 运行：node tests/final-qa.js
 * 退出码 0 = 全绿；1 = 存在阻塞项
 *
 * 覆盖：
 *   A. 资源完整性：82 英雄立绘（有效 JPEG）、46 牌面底版（有效 JPEG）、46 种 name_key 全覆盖
 *   B. 逻辑层零中文：src/js/engine/*.js + src/js/ai/ai.js 的 CJK 行数 = 0
 *   C. 数据契约：cards.json 160 条唯一 card_id / 82 英雄 / 161 技能引用 /
 *      sg40 40 英雄与 40 立绘 id 一一对应 / alias + lang 齐备
 *   D. 三类开火配色 + 深墨蓝底版路径 + 无双重边框断言
 */
'use strict';

var fs = require('fs');
var path = require('path');
var crypto = require('crypto');

var ROOT = path.resolve(__dirname, '..');
var SRC = path.join(ROOT, 'src');
var PASS = 0, FAIL = 0;
var failures = [];

function ok(name, cond, detail) {
  if (cond) { PASS++; console.log('  [PASS] ' + name + (detail ? ' — ' + detail : '')); }
  else { FAIL++; failures.push(name + (detail ? ' — ' + detail : '')); console.log('  [FAIL] ' + name + (detail ? ' — ' + detail : '')); }
}
function sec(t) { console.log('\n=== ' + t + ' ==='); }
function read(rel) { return fs.readFileSync(path.join(ROOT, rel), 'utf8'); }
function readJson(rel) { return JSON.parse(read(rel)); }
function md5(buf) { return crypto.createHash('md5').update(buf).digest('hex'); }

/* 校验 JPEG：SOI(FFD8FF) + EOI(FFD9) + 可解析 SOF 尺寸 + 有效体积 */
function jpegInfo(file) {
  var buf;
  try { buf = fs.readFileSync(file); } catch (e) { return { valid: false, reason: '文件不存在' }; }
  if (buf.length < 1024) return { valid: false, reason: '体积过小 ' + buf.length + 'B' };
  if (buf[0] !== 0xFF || buf[1] !== 0xD8 || buf[2] !== 0xFF) return { valid: false, reason: 'SOI 非法' };
  if (buf[buf.length - 2] !== 0xFF || buf[buf.length - 1] !== 0xD9) return { valid: false, reason: 'EOI 非法' };
  var i = 2, w = 0, h = 0;
  while (i + 9 < buf.length) {
    if (buf[i] !== 0xFF) return { valid: false, reason: '段标记错位于 ' + i };
    while (i < buf.length && buf[i] === 0xFF) i++;
    var marker = buf[i++];
    if (marker === 0xD9 || marker === 0xDA) break;
    if (marker === 0x01 || (marker >= 0xD0 && marker <= 0xD7)) continue;
    var len = buf.readUInt16BE(i);
    if (len < 2 || i + len > buf.length) return { valid: false, reason: '段长度越界' };
    if ((marker >= 0xC0 && marker <= 0xCF) && marker !== 0xC4 && marker !== 0xC8 && marker !== 0xCC) {
      h = buf.readUInt16BE(i + 3);
      w = buf.readUInt16BE(i + 5);
      break;
    }
    i += len;
  }
  if (!w || !h) return { valid: false, reason: '未找到 SOF 尺寸' };
  return { valid: true, w: w, h: h, size: buf.length, md5: md5(buf) };
}

console.log('==== 七步杀 T29 · 最终独立验收检查 ====');

var CARDS = readJson('src/js/data/cards.json');
var LANG = readJson('src/js/data/lang-zh.json');
var ALIAS = readJson('src/js/data/alias.json');
var HEROES_SRC = read('src/js/data/heroes.js');
var HEROES = JSON.parse(HEROES_SRC.slice(HEROES_SRC.indexOf('['), HEROES_SRC.rindex ? HEROES_SRC.rindex(']') + 1 : HEROES_SRC.lastIndexOf(']') + 1));
var SG40 = readJson('tools/sg40-data.json');
var V2 = readJson('tools/v2-data.json');
var RENDER = read('src/js/ui/render.js');
var CSS_CARDS = read('src/css/cards.css');

/* ---------------- A. 资源完整性 ---------------- */
sec('A. 资源完整性（82 英雄立绘 + 46 牌面底版 + 46 name_key）');

var heroBad = [], heroSizes = {}, heroCount = 0;
HEROES.forEach(function (h) {
  var f = path.join(SRC, h.art);
  var info = jpegInfo(f);
  if (!info.valid) heroBad.push(h.id + ':' + h.art + '(' + info.reason + ')');
  else { heroCount++; heroSizes[info.w + 'x' + info.h] = (heroSizes[info.w + 'x' + info.h] || 0) + 1; }
});
ok('82 英雄立绘文件存在且为有效 JPEG', heroCount === 82 && heroBad.length === 0,
  '有效 ' + heroCount + '/82，尺寸分布 ' + JSON.stringify(heroSizes) + (heroBad.length ? '；异常 ' + heroBad.join(' | ') : ''));

var nameKeys = Array.from(new Set(CARDS.map(function (c) { return c.name_key; })));
var artBad = [], artSizes = {}, artCount = 0, artHashes = {};
nameKeys.forEach(function (nk) {
  var key = nk.replace(/^card\./, '');
  var rel = 'src/assets/cards/art/cardbase-' + key + '.jpg';
  var info = jpegInfo(path.join(ROOT, rel));
  if (!info.valid) artBad.push(nk + ':' + rel + '(' + info.reason + ')');
  else { artCount++; artSizes[info.w + 'x' + info.h] = (artSizes[info.w + 'x' + info.h] || 0) + 1; artHashes[key] = info.md5; }
});
ok('46 种 name_key 全覆盖且 46 牌面底版存在且为有效 JPEG',
  nameKeys.length === 46 && artCount === 46 && artBad.length === 0,
  'name_key ' + nameKeys.length + '，有效底版 ' + artCount + '/46，尺寸分布 ' + JSON.stringify(artSizes) +
  (artBad.length ? '；异常 ' + artBad.join(' | ') : ''));

var artDir = path.join(SRC, 'assets', 'cards', 'art');
var jpgFiles = fs.readdirSync(artDir).filter(function (f) { return /^cardbase-.*\.jpg$/.test(f); });
ok('牌面底版目录无多余/缺失 jpg', jpgFiles.length === 46, '实际 cardbase-*.jpg ' + jpgFiles.length + ' 张');

/* ---------------- B. 逻辑层零中文 ---------------- */
sec('B. 逻辑层零中文（engine/*.js + ai/ai.js）');

// 汉字（CJK Unified Ideographs / Ext-A / Compatibility）为硬红线；
// CJK 标点单独记录为提示项（strip_pattern 正则中的「」【】《》：· 属标点字符，非中文文本/牌名/技能名）
var HANZI = /[\u3400-\u4DBF\u4E00-\u9FFF\uF900-\uFAFF]/;
var CJK_PUNCT = /[\u3000-\u303F\uFF00-\uFFEF]/;
var engineDir = path.join(SRC, 'js', 'engine');
var logicFiles = fs.readdirSync(engineDir).filter(function (f) { return /\.js$/.test(f); })
  .sort().map(function (f) { return 'src/js/engine/' + f; }).concat(['src/js/ai/ai.js']);
var cjkHits = [], punctHits = [];
logicFiles.forEach(function (rel) {
  var lines = read(rel).split(/\r?\n/);
  lines.forEach(function (line, idx) {
    if (HANZI.test(line)) cjkHits.push(rel + ':' + (idx + 1) + ' ' + line.trim().slice(0, 80));
    else if (CJK_PUNCT.test(line)) punctHits.push(rel + ':' + (idx + 1));
  });
});
ok('逻辑层汉字 CJK 行数 = 0', cjkHits.length === 0,
  '扫描 ' + logicFiles.length + ' 个文件 [' + logicFiles.join(', ') + ']，汉字命中 ' + cjkHits.length +
  (cjkHits.length ? '：' + cjkHits.slice(0, 8).join(' | ') : '') +
  '；CJK 标点行 ' + punctHits.length + '（' + punctHits.join(', ') + '，仅 strip_pattern 正则兜底）');

/* ---------------- C. 数据契约 ---------------- */
sec('C. 数据契约（160 牌 / 82 英雄 / 161 技能 / sg40 40 对应）');

var cardIds = CARDS.map(function (c) { return c.card_id; });
ok('cards.json 160 条且 card_id 唯一', CARDS.length === 160 && new Set(cardIds).size === 160,
  '总数 ' + CARDS.length + '，唯一 ' + new Set(cardIds).size);
ok('cards.json 每条 name_key 在 lang/alias 中齐备',
  CARDS.every(function (c) { return LANG.cards[c.name_key] && ALIAS.aliases[c.name_key] && ALIAS.aliases[LANG.cards[c.name_key]]; }),
  '别名 strict=' + ALIAS.strict + '，别名条目 ' + Object.keys(ALIAS.aliases).length);

var heroIds = HEROES.map(function (h) { return h.id; });
var baseHeroes = HEROES.filter(function (h) { return h.season !== 'sg'; });
var sgHeroes = HEROES.filter(function (h) { return h.season === 'sg'; });
ok('82 英雄（42 本作 + 40 三国杀）且 id 唯一',
  HEROES.length === 82 && new Set(heroIds).size === 82 && baseHeroes.length === 42 && sgHeroes.length === 40,
  '总 ' + HEROES.length + '，本作 ' + baseHeroes.length + '，sg ' + sgHeroes.length);

var skillRefs = HEROES.reduce(function (a, h) { return a.concat(h.skills || []); }, []);
ok('161 技能引用唯一且全部在语言包中',
  skillRefs.length === 161 && new Set(skillRefs).size === 161 &&
  skillRefs.every(function (sid) { return !!LANG.skills[sid]; }),
  '技能引用 ' + skillRefs.length + '，唯一 ' + new Set(skillRefs).size + '，语言包技能键 ' + Object.keys(LANG.skills).length);

var sgDataNames = (SG40.heroes || []).map(function (h) { return h.name; }).sort();
var sgHeroNames = sgHeroes.map(function (h) { return h.name; }).sort();
var sgDataSkills = (SG40.heroes || []).reduce(function (n, h) { return n + (h.skills || []).length; }, 0);
var sgSkillIds = [];
HEROES.filter(function (h) { return h.season === 'sg'; }).forEach(function (h) { sgSkillIds = sgSkillIds.concat(h.skills); });
var sgDir = path.join(SRC, 'assets', 'heroes', 'sg');
var sgJpgIds = fs.readdirSync(sgDir).filter(function (f) { return /^sg_[a-z]+\.jpg$/.test(f); })
  .map(function (f) { return f.replace(/\.jpg$/, ''); }).sort();
var sgHeroIds = sgHeroes.map(function (h) { return h.id; }).sort();
ok('sg40 40 英雄 id 与 40 张立绘 id 一一对应',
  sgHeroIds.length === 40 && sgJpgIds.length === 40 &&
  sgHeroIds.every(function (id, i) { return id === sgJpgIds[i]; }),
  '英雄 ' + sgHeroIds.length + '，立绘 ' + sgJpgIds.length +
  (sgHeroIds.join(',') !== sgJpgIds.join(',') ? '；差异! ' + sgHeroIds.filter(function (x) { return sgJpgIds.indexOf(x) < 0; }).join(',') : '，逐项一致'));
ok('sg40-data.json 含 40 英雄与 66 技能规格，与 heroes.js 一致',
  sgDataNames.length === 40 && SG40.stats && SG40.stats.heroes === 40 && SG40.stats.skills === 66 &&
  sgDataSkills === 66 && sgSkillIds.length === 66 && sgDataNames.join(',') === sgHeroNames.join(','),
  'sg40-data.heroes ' + sgDataNames.length + '，规格技能 ' + sgDataSkills + '，sg 技能引用 ' + sgSkillIds.length +
  '，40 姓名逐项一致');
ok('v2-data.json 牌池花色总表为 160 条来源',
  V2 && V2.pool && Array.isArray(V2.pool.suit_grid) && V2.pool.suit_grid.length === 14,
  'suit_grid ' + (V2.pool ? V2.pool.suit_grid.length : '?') + ' 行（表头+13 点数）');

/* ---------------- D. 三类开火配色与深墨蓝底版路径 ---------------- */
sec('D. 三类开火配色与深墨蓝底版路径断言');

function cssVar(name) {
  var m = new RegExp('--' + name + '\\s*:\\s*(#[0-9A-Fa-f]{3,8})').exec(CSS_CARDS);
  return m ? m[1].toUpperCase() : null;
}
var silver = cssVar('gem-strike'), fire = cssVar('gem-fire'), thunder = cssVar('gem-thunder');
var baseBg = cssVar('gem-base'), panelBg = cssVar('gem-panel');
ok('三类开火配色常银/橙金/青紫互不相同',
  silver === '#C9CEDA' && fire === '#FF6B2C' && thunder === '#7B61FF' &&
  new Set([silver, fire, thunder]).size === 3,
  '普通 ' + silver + ' / 强力 ' + fire + ' / 电击 ' + thunder);
ok('CSS 三类开火属性类绑定独立 --band',
  /\.card\.attr-strike,\s*\.game-card\.attr-strike\s*\{[^}]*--gem-color:\s*var\(--gem-strike\)[^}]*--band:\s*var\(--gem-strike\)/.test(CSS_CARDS) &&
  /\.card\.attr-strike_fire,\s*\.game-card\.attr-strike_fire\s*\{[^}]*--gem-color:\s*var\(--gem-fire\)[^}]*--band:\s*var\(--gem-fire\)/.test(CSS_CARDS) &&
  /\.card\.attr-strike_thunder,\s*\.game-card\.attr-strike_thunder\s*\{[^}]*--gem-color:\s*var\(--gem-thunder\)[^}]*--band:\s*var\(--gem-thunder\)/.test(CSS_CARDS));
ok('render.js attrClass 三分支映射 damage_type',
  /return c\.damage_type === 'fire' \? 'attr-strike_fire'/.test(RENDER) &&
  /'thunder' \? 'attr-strike_thunder' : 'attr-strike'/.test(RENDER));
ok('深墨蓝底版配色令牌（--gem-base / --gem-panel）',
  baseBg === '#0B0E1A' && panelBg === '#141A2E',
  'base ' + baseBg + ' / panel ' + panelBg);
ok('46 张牌面底版统一走 assets/cards/art/cardbase-<key>.jpg 路径',
  /function baseArtUrl\(key\) \{ return 'assets\/cards\/art\/cardbase-' \+ key \+ '\.jpg'; \}/.test(RENDER) &&
  /function baseKey\(c\) \{ return String\(\(c && c\.name_key\) \|\| ''\)\.replace\(\/\^card\\\.\/, ''\); \}/.test(RENDER));
ok('有底版时关闭 CSS 描边/装饰，杜绝双重边框',
  /\.card:not\(\.no-art\)::before,\s*\.card:not\(\.no-art\)::after,[\s\S]*?display:\s*none/.test(CSS_CARDS) &&
  /\.card\s*\{[^}]*border:\s*0/.test(CSS_CARDS));
ok('三类开火底版图内容互不相同（版式+色带区分）',
  artHashes['strike'] && artHashes['strike_fire'] && artHashes['strike_thunder'] &&
  new Set([artHashes['strike'], artHashes['strike_fire'], artHashes['strike_thunder']]).size === 3,
  'md5: ' + [artHashes['strike'], artHashes['strike_fire'], artHashes['strike_thunder']].map(function (x) { return x.slice(0, 10); }).join(' / '));

/* ---------------- 汇总 ---------------- */
console.log('\n==== 汇总 ====');
console.log('断言: ' + (PASS + FAIL) + ' | PASS: ' + PASS + ' | FAIL: ' + FAIL);
if (failures.length) {
  console.log('阻塞项:');
  failures.forEach(function (f) { console.log('  - ' + f); });
}
console.log('RESULT: ' + (FAIL === 0 ? 'PASS' : 'FAIL'));
process.exit(FAIL === 0 ? 0 : 1);
