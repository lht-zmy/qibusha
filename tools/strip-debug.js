#!/usr/bin/env node
/*
 * 七步杀 · release 构建编译期剥离调试层
 * 用法：node tools/strip-debug.js [--check]
 *  - 删除 /*__DEBUG_START__* / ... /*__DEBUG_END__* / 包裹的代码块
 *  - 在 index.html 注入 window.QBS.RELEASE = true
 *  - --check 只报告将剥离的块数，不写文件
 */
'use strict';

const fs = require('fs');
const path = require('path');

const ROOT = path.resolve(__dirname, '..');
const TARGETS = ['src/js/ui/display-resolver.js', 'src/js/ui/render.js'];
const BLOCK = /[ \t]*\/\*__DEBUG_START__\*\/[\s\S]*?\/\*__DEBUG_END__\*\/[ \t]*\n?/g;

let stripped = 0;
const checkOnly = process.argv.indexOf('--check') >= 0;

for (const rel of TARGETS) {
  const file = path.join(ROOT, rel);
  if (!fs.existsSync(file)) continue;
  const src = fs.readFileSync(file, 'utf8');
  const matches = src.match(BLOCK) || [];
  stripped += matches.length;
  if (!checkOnly && matches.length) {
    fs.writeFileSync(file, src.replace(BLOCK, ''), 'utf8');
    console.log('[strip] ' + rel + ' removed ' + matches.length + ' debug block(s)');
  }
}
const index = path.join(ROOT, 'src/index.html');
if (!checkOnly) {
  const html = fs.readFileSync(index, 'utf8');
  if (html.indexOf('window.QBS.RELEASE = true;') < 0) {
    fs.writeFileSync(index, html.replace(
      'window.QBS = window.QBS || {};',
      'window.QBS = window.QBS || {};\n    window.QBS.RELEASE = true;'
    ), 'utf8');
    console.log('[strip] src/index.html RELEASE=true');
  }
}
console.log((checkOnly ? '[check] ' : '[done] ') + 'debug blocks=' + stripped);
