#!/usr/bin/env node
/*
 * 七步杀 · 牌面四层结构与构建期文案体检
 * 运行：node tests/cardface-text-check.js
 * 校验：牌面无效果文本 / 无原【 / 无连接符 ·；160 张牌名宽度不超限。
 */
'use strict';

const fs = require('fs');
const path = require('path');
const ROOT = path.resolve(__dirname, '..');
const SRC = path.join(ROOT, 'src');

let pass = 0, fail = 0;
function ok(cond, label) {
  if (cond) { pass++; }
  else { fail++; console.log('  [FAIL] ' + label); }
}

const renderSrc = fs.readFileSync(path.join(SRC, 'js/ui/render.js'), 'utf8');
const start = renderSrc.indexOf('function cardInnerHtml(');
const end = renderSrc.indexOf('function cardKey(', start);
const fn = renderSrc.slice(start, end);
ok(start >= 0 && end > start, 'cardInnerHtml 存在');
ok(fn.indexOf('card-effect-slot') < 0, '牌面不渲染效果文本');
ok(fn.indexOf('aliasText') < 0 && fn.indexOf('showAliasFor') < 0, '牌面不渲染 orig_name / 原名');
ok(fn.indexOf('cardfaceLayerHtml') >= 0 && fn.indexOf('card-name') >= 0 && fn.indexOf('card-suit') >= 0,
  '牌面保留插画 / 牌名 / 花色点数');

const glossary = JSON.parse(fs.readFileSync(path.join(SRC, 'js/data/glossary.json'), 'utf8'));
const lang = JSON.parse(fs.readFileSync(path.join(SRC, 'js/data/lang-zh.json'), 'utf8'));
const cards = glossary.entries.filter(e => e.entry_type === 'card');
ok(cards.length === 160, 'glossary 160 张牌 (' + cards.length + ')');
const overflows = [];
cards.forEach(function (e) {
  const name = (lang.cards && lang.cards[e.name_key]) || e['本作名'] || '';
  if (!name) { overflows.push(e.name_key + ' 空牌名'); return; }
  if (/原【|·|【/.test(name)) overflows.push(e.name_key + ' 含禁止字符: ' + name);
  // 牌宽 160、内边距 12 → 可用宽度 148；按实测档位（26 / 22 / 18 + 字距 -0.5）估算渲染宽度
  var size = name.length > 8 ? 18 : (name.length > 6 ? 20 : 26);
  var w = 0;
  for (var i = 0; i < name.length; i++) w += name.charCodeAt(i) > 255 ? size : size * 0.55;
  w -= (name.length - 1) * 0.5;
  if (w > 148) overflows.push('[text-overflow] card_id=' + e.name_key + ' measured=' + w.toFixed(1) + ' max=148');
});
ok(overflows.length === 0, '160 张牌名宽度体检: ' + overflows.join('; '));

console.log('[cardface-text-check] cards=' + cards.length + ' overflows=' + overflows.length);
console.log('SUMMARY: PASS=' + pass + ' FAIL=' + fail);
console.log('RESULT: ' + (fail === 0 ? 'PASS' : 'FAIL'));
process.exit(fail === 0 ? 0 : 1);
