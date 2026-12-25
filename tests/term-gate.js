#!/usr/bin/env node
/*
 * 七步杀 · 术语一致性守门（学堂重构提示词 V1.1 §H）
 * 运行：node tests/term-gate.js
 * 规则：技能文本、牌面文本、教程文本中出现的【牌名/技能名】必须能在 glossary.json 找到 key；
 *       命中 glossary 外孤词（如「猛攻」）即构建期报错并列出位置。
 */
'use strict';

const fs = require('fs');
const path = require('path');
const ROOT = path.resolve(__dirname, '..');
const SRC = path.join(ROOT, 'src');

const glossary = JSON.parse(fs.readFileSync(path.join(SRC, 'js/data/glossary.json'), 'utf8'));
const lang = JSON.parse(fs.readFileSync(path.join(SRC, 'js/data/lang-zh.json'), 'utf8'));

const known = new Set();
function norm(s) { return String(s || '').replace(/[\s「」【】《》：:·]/g, '').trim(); }
(glossary.entries || []).forEach(function (e) {
  [e['本作名'], e['原名'], e.name_key, e.key].forEach(function (v) { if (v) known.add(norm(v)); });
});
Object.keys(lang.cards || {}).forEach(k => known.add(norm(lang.cards[k])));
Object.keys(lang.skills || {}).forEach(k => {
  const v = lang.skills[k];
  if (v && v.name) known.add(norm(v.name));
});
// 非牌名/技能名的通用【】标注与牌类统称（逐条显式列出，来源 cards.js displayName）
const UI_BRACKETS = new Set(['已掌握', '未获得', '选项', '提示', '注意', '觉醒', '锁定', '限定', '开火']);

const targets = [
  'src/js/data/lang-zh.json',
  'src/js/data/tutorial.json',
  'src/js/data/cards.json',
  'src/js/data/skills-spec.json',
  'src/js/ui/render.js',
  'src/js/ui/shop.js',
  'src/js/engine/cards.js',
  'src/js/engine/skills.js'
];
const hits = [];
let scanned = 0;

for (const rel of targets) {
  const file = path.join(ROOT, rel);
  if (!fs.existsSync(file)) continue;
  const lines = fs.readFileSync(file, 'utf8').split(/\r?\n/);
  lines.forEach(function (text, idx) {
    scanned++;
    const re = /【([\u4e00-\u9fa5A-Za-z0-9·]{1,24})】/g;
    let m;
    while ((m = re.exec(text))) {
      const term = m[1].trim();
      const n = norm(term);
      if (UI_BRACKETS.has(n) || known.has(n)) continue;
      if (/^(技能名|牌名|角色|目标|属性|花色|点数|回合|阶段|数字|占位|示例|测试)/.test(term)) continue;
      hits.push({ file: rel, line: idx + 1, term });
    }
  });
}
// 旧称孤词直查
const legacy = [];
for (const rel of targets) {
  const file = path.join(ROOT, rel);
  if (!fs.existsSync(file)) continue;
  fs.readFileSync(file, 'utf8').split(/\r?\n/).forEach(function (text, idx) {
    if (text.indexOf('猛攻') >= 0) legacy.push({ file: rel, line: idx + 1, term: '猛攻' });
  });
}
const all = hits.concat(legacy);
console.log('[term-gate] glossary=' + known.size + ' aliases, scanned=' + scanned + ' lines');
for (const h of all) console.log('  [FAIL] ' + h.file + ':' + h.line + ' 孤词=' + h.term);
console.log('[term-gate] 缺失/孤词清单 (' + all.length + '): ' + (all.length ? Array.from(new Set(all.map(h => h.term))).join(', ') : '无'));
console.log('RESULT: ' + (all.length === 0 ? 'PASS' : 'FAIL'));
process.exit(all.length === 0 ? 0 : 1);
