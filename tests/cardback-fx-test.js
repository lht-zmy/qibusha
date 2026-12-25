#!/usr/bin/env node
'use strict';
// 卡背动效实例控制器单测：node tests/cardback-fx-test.js

const assert = require('assert');
const path = require('path');
const SRC = path.resolve(__dirname, '../src');
const FX = require(path.join(SRC, 'js/ui/cardback-fx.js'));

let pass = 0, fail = 0;
function ok(cond, name, detail) {
  if (cond) { pass++; console.log('  [PASS] ' + name + (detail ? ' :: ' + detail : '')); }
  else { fail++; console.log('  [FAIL] ' + name + (detail ? ' :: ' + detail : '')); }
}

const common = { tier: 'common', motion_level: 'L0' };
const fine = { tier: 'fine', motion_level: 'L1' };
const rare = { tier: 'rare', motion_level: 'L2' };
const legend = { tier: 'legend', motion_level: 'L5' };

ok(FX.motionClass(common) === 'B0' && FX.motionClass(fine) === 'B1' &&
   FX.motionClass(rare) === 'B2' && FX.motionClass(legend) === 'B3', 'B0–B3 分级映射');
ok(FX.shouldPlay('deck_top', fine) === true, '我方牌堆顶首张允许播动效');
ok(FX.shouldPlay('opening_reveal', rare) === true, '开场揭示允许播动效');
ok(FX.shouldPlay('flip_or_play_once', legend) === true, '翻牌/打出瞬间允许播动效');
ok(FX.shouldPlay('opponent_hand', fine) === false, '对手手牌恒静态');
ok(FX.shouldPlay('discard_pile', rare) === false, '弃牌堆恒静态');
ok(FX.shouldPlay('deck_lower', legend) === false, '牌堆下层恒静态');
ok(FX.shouldPlay('deck_top', common) === false, '普通卡背 B0 静态');
ok(Object.keys(FX.POSITIONS).length === 3 && FX.MAX_CONCURRENT === 2, '仅三处白名单且同屏上限 2');

console.log('\nSUMMARY: PASS=' + pass + ' FAIL=' + fail);
console.log('RESULT: ' + (fail === 0 ? 'PASS' : 'FAIL'));
process.exit(fail === 0 ? 0 : 1);
