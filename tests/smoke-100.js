'use strict';
/* 100 局全 AI 自动对战冒烟测试：验证终止性、无异常、胜负分明。
   用法：node tests/smoke-100.js [局数] */
var path = require('path');
var ROOT = path.join(__dirname, '..');
var Core = require(path.join(ROOT, 'src/js/engine/core.js'));
var AI = require(path.join(ROOT, 'src/js/ai/ai.js'));

var N = Number(process.argv[2]) || 100;
var stats = { lord: 0, rebel: 0, traitor: 0, none: 0 };
var errors = 0, timeouts = 0, maxSteps = 0, totalSteps = 0;
var roleNames = { lord: '主公方(主+忠)', rebel: '反贼方', traitor: '内奸' };

for (var gameNo = 0; gameNo < N; gameNo++) {
  var g;
  try {
    g = Core.newGame({ seed: 1000 + gameNo });
  } catch (e) {
    errors++; console.error('newGame failed #' + gameNo + ': ' + e.message); continue;
  }
  var steps = 0;
  var LIMIT = 20000;
  var snap0 = g.getState();
  while (!snap0.gameOver && steps < LIMIT) {
    try {
      var snap = snap0;
      var pid = (snap.pending && snap.pending.pid != null) ? snap.pending.pid : snap.current;
      var st = g.getState(pid);
      var actor = (st.pending && st.pending.pid != null) ? st.pending.pid : pid;
      var action = AI.aiDecide(g.getState(actor), actor, 2);
      if (!action) action = { type: 'pass', pid: actor };
      if (action.pid == null) action.pid = actor;
      g.step(action);
      steps++;
      snap0 = g.getState();
    } catch (e) {
      errors++;
      if (errors <= 5) console.error('step error game#' + gameNo + ' step' + steps + ': ' + e.stack);
      break;
    }
  }
  var fin = g.getState();
  if (steps >= LIMIT && !fin.gameOver) timeouts++;
  maxSteps = Math.max(maxSteps, steps);
  totalSteps += steps;
  if (fin.gameOver) {
    if (stats[fin.winner] !== undefined) stats[fin.winner]++; else stats.none++;
  } else {
    stats.none++;
  }
}

console.log('==== 七步杀 引擎冒烟测试 ====');
console.log('局数:', N);
console.log('异常局:', errors, '| 超时局:', timeouts);
console.log('平均步数:', (totalSteps / N).toFixed(1), '| 最大步数:', maxSteps);
console.log('胜者分布:');
Object.keys(stats).forEach(function (k) {
  console.log('  ' + (roleNames[k] || k || '未决') + ': ' + stats[k] + ' (' + (stats[k] * 100 / N).toFixed(1) + '%)');
});
var decided = N - stats.none;
console.log('分出胜负:', decided + '/' + N);
var pass = errors === 0 && timeouts === 0 && decided === N;
console.log(pass ? 'RESULT: PASS' : 'RESULT: FAIL');
process.exit(pass ? 0 : 1);
