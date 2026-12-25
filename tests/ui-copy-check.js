#!/usr/bin/env node
/*
 * 七步杀 · 上线前文案体检（CI 关卡）
 * 用法：node tests/ui-copy-check.js [--dir <扫描目录>] [--fixture <隔离夹具目录>]
 * 命中任一即 fail：
 *   ① ^[a-z][a-z0-9_]*(\.[a-z0-9_]+)+$（形如 trick.borrowed_blade）
 *   ② 含 ":" 且后接 P\d（形如 strike:P1）
 *   ③ 含未替换 {xxx} 占位符
 * 同时输出缺失 key 清单作为发版必查项。
 */
'use strict';

const fs = require('fs');
const path = require('path');
const ROOT = path.resolve(__dirname, '..');

const RE_KEY = /^[a-z][a-z0-9_]*(\.[a-z0-9_]+)+$/;
const RE_COLON_P = /:\s*P\d/;
const RE_COLON_P_CONCAT = /['"][a-z_]+:P['"]\s*\+/i;
const RE_PLACEHOLDER = /\{[A-Za-z_][A-Za-z0-9_]*\}/;
const STR_RE = /'((?:\\.|[^'\\])*)'|"((?:\\.|[^"\\])*)"/g;

function filesIn(dir, out) {
  out = out || [];
  if (!fs.existsSync(dir)) return out;
  for (const name of fs.readdirSync(dir)) {
    const p = path.join(dir, name);
    const st = fs.statSync(p);
    if (st.isDirectory()) filesIn(p, out);
    else if (/\.(js|html)$/.test(p)) out.push(p);
  }
  return out;
}

// 精确白名单：仅限非上屏上下文（i18n 查找键、存储键、模板定义、DOM 选择器、规则日志、调试告警）
function isAllowed(rel, line) {
  if (rel === 'src/js/ui/display-resolver.js') return true; // 解析器自身的 key/模板/[i18n-miss] 定义
  if (/localStorage|storageSet|storageGet|\b(store|save)\(|qbs\.(ledger|settings|learned|mastery|skill_lessons|school\.chapters)|uiLabel\(|tCard\(|tEffect\(|heroLang|lang\.|UI_LABELS|CAT_BY_KEY|CATEGORY_ART|ruleLog\(|console\.|querySelector|getElementById|classList|setAttribute|data-act|__qbsKey|__qbsLoadJSON|\.css|RELEASE|warnMiss|QBS\.|missingWarned|setContext|case ['"][a-z_.]+['"]|\b(action|prompt|option|text|termLink)\(['"][a-z_.]+['"]/.test(line)) return true;
  if (/\b(key|textKey|action|prompt|template|selector|storageKey)\s*:/.test(line)) return true;
  if (/^\s*['"][a-z][a-z0-9_.]*['"]\s*:/.test(line)) return true; // 对象字面量键名定义
  if (/name_key\s*===|=== ['"][a-z_]+\.[a-z_]+['"]|var want = \[|Object\.keys\(/.test(line)) return true; // 数据键比较/查表键列表
  if (rel === 'src/index.html' && /__qbsLoadJSON|src=|href=/.test(line)) return true;
  return false;
}

function scan(file) {
  const rel = path.relative(ROOT, file).replace(/\\/g, '/');
  const src = fs.readFileSync(file, 'utf8');
  const lines = src.split(/\r?\n/);
  const hits = [];
  lines.forEach(function (text, idx) {
    if (RE_COLON_P_CONCAT.test(text) && !isAllowed(rel, text)) {
      hits.push({ file: rel, line: idx + 1, rule: '② colon-Pn concat', content: text.trim() });
    }
    STR_RE.lastIndex = 0;
    let m;
    while ((m = STR_RE.exec(text))) {
      const content = (m[1] !== undefined ? m[1] : m[2]).replace(/\\(['"\\])/g, '$1');
      if (!content) continue;
      let rule = '';
      if (RE_KEY.test(content)) rule = '① i18n-key-as-text';
      else if (RE_COLON_P.test(content)) rule = '② colon-Pn';
      else if (RE_PLACEHOLDER.test(content)) rule = '③ unreplaced-placeholder';
      if (!rule) continue;
      if (isAllowed(rel, text)) continue;
      hits.push({ file: rel, line: idx + 1, rule, content });
    }
  });
  return hits;
}

function missingKeys() {
  const lang = JSON.parse(fs.readFileSync(path.join(ROOT, 'src/js/data/lang-zh.json'), 'utf8'));
  const glossary = JSON.parse(fs.readFileSync(path.join(ROOT, 'src/js/data/glossary.json'), 'utf8'));
  const missing = [];
  (glossary.entries || []).forEach(function (e) {
    if (!e.name_key) return;
    if (!lang.cards || !lang.cards[e.name_key]) missing.push(e.name_key);
  });
  return missing;
}

const fixtureIdx = process.argv.indexOf('--fixture');
const dirIdx = process.argv.indexOf('--dir');
let targetDir = dirIdx >= 0 ? path.resolve(process.argv[dirIdx + 1]) : path.join(ROOT, 'src');
let fixtureMode = false;
if (fixtureIdx >= 0) {
  targetDir = path.resolve(process.argv[fixtureIdx + 1]);
  fixtureMode = true;
}

const files = filesIn(targetDir);
let hits = [];
for (const f of files) hits = hits.concat(scan(f));

console.log('[ui-copy-check] scanned=' + files.length + ' files, dir=' + path.relative(ROOT, targetDir));
for (const h of hits) {
  console.log('  [FAIL] ' + h.file + ':' + h.line + ' ' + h.rule + ' -> ' + h.content);
}
const miss = missingKeys();
console.log('[ui-copy-check] 缺失 key 清单 (' + miss.length + '): ' + (miss.length ? miss.join(', ') : '无'));
console.log('[ui-copy-check] hits=' + hits.length);

if (fixtureMode) {
  const ok = hits.length >= 2;
  console.log('[fixture] ' + (ok ? 'PASS 复现拦截' : 'FAIL 未拦下夹具'));
  process.exit(ok ? 0 : 1);
}
console.log('RESULT: ' + (hits.length === 0 ? 'PASS' : 'FAIL'));
process.exit(hits.length === 0 ? 0 : 1);
