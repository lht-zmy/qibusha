#!/usr/bin/env node
'use strict';
// DisplayResolver 唯一显示名解析器单测：node tests/display-resolver-test.js

const assert = require('assert');
const path = require('path');
const SRC = path.resolve(__dirname, '../src');

globalThis.QBS = {
  LANG_ZH: require(path.join(SRC, 'js/data/lang-zh.json')),
  GLOSSARY: require(path.join(SRC, 'js/data/glossary.json')),
  CARDS_JSON: require(path.join(SRC, 'js/data/cards.js'))
};
const D = require(path.join(SRC, 'js/ui/display-resolver.js'));

let pass = 0, fail = 0;
function ok(cond, name, detail) {
  if (cond) { pass++; console.log('  [PASS] ' + name + (detail ? ' :: ' + detail : '')); }
  else { fail++; console.log('  [FAIL] ' + name + (detail ? ' :: ' + detail : '')); }
}
const warns = [];
const origWarn = console.warn;
console.warn = function (s) { warns.push(String(s)); };

ok(D.card('trick.borrowed_blade') === '他手之刃', 'trick.borrowed_blade → 他手之刃');
ok(D.card('card.borrowed_blade') === '他手之刃', 'card.borrowed_blade → 他手之刃');
ok(D.card('borrowed_blade') === '他手之刃', 'borrowed_blade → 他手之刃');
ok(D.card({ name_key: 'card.strike', displayName: '普通开火' }) === '普通开火', '牌对象优先中文 displayName');
ok(D.player({ id: 1, displayName: '刘禅' }) === '刘禅', 'player.displayName 优先');
ok(!/P\d/.test(D.player({ id: 1, name: 'P1' })), '禁止 player 返回 P\\d');
D.setContext({ players: [{ id: 0, displayName: '德隆' }, { id: 1, displayName: '刘禅' }] });
ok(D.player(1) === '刘禅', 'pid → 昵称');
ok(D.action('action.strike', { target: 1, card: '开火' }) === '对刘禅使用【开火】', 'action.strike 模板 + 昵称');
let threw = false;
try { D.action('action.strike', { target: 1 }); } catch (e) { threw = /missing param \{card\}/.test(e.message); }
ok(threw, '缺参必须抛错而非显示花括号');
ok(D.text('ui.nonexistent_key_xyz') === '选项' || !/nonexistent_key_xyz|ui\./.test(D.text('ui.nonexistent_key_xyz')), '未知 key 不回显 key');
ok(warns.some(w => w.indexOf('[i18n-miss] key=ui.nonexistent_key_xyz') >= 0), '未知 key 输出 [i18n-miss] 告警');
const opt = D.option({ kind: 'strike', victim: 1, action: 'action.strike', params: { target: 1, card: '开火' } });
ok(opt.ok && opt.text === '对刘禅使用【开火】', '结构化 option 解析');
const badOpt = D.option({ kind: 'strike', victim: 1, action: 'action.strike', params: { target: 1 } });
ok(!badOpt.ok, '解析失败 option 标记 ok=false（UI 整块不渲染）');
ok(D.debug.showLegalActions === false && D.debug.showI18nKey === false, 'debug 开关默认关闭');
ok(D.prompt({ key: 'prompt.borrowed_blade', params: {} }) === '【他手之刃】请选择行动', '结构化 prompt 解析为中文');

console.warn = origWarn;
console.log('\nSUMMARY: PASS=' + pass + ' FAIL=' + fail);
console.log('RESULT: ' + (fail === 0 ? 'PASS' : 'FAIL'));
process.exit(fail === 0 ? 0 : 1);
