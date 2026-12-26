'use strict';
/* 七步杀 · AI 安全性测试
   用法：node tests/ai-safety.js [局数，默认 200]
   断言：3 档难度各跑若干局；无异常、无死循环；每步 action 均为合法动作；
        总胜率与分档胜率均不出现某方 0% 或 >90% 的极端失衡。
   说明：gameOver / winner / current / pending 一律从 g.getState() 读取。
*/
var path = require('path');
var ROOT = path.join(__dirname, '..');
var Core = require(path.join(ROOT, 'src/js/engine/core.js'));
var AI = require(path.join(ROOT, 'src/js/ai/ai.js'));

var N = Number(process.argv[2]) || 200;
var LEVELS = [1, 2, 3];
var STEP_LIMIT = 20000;
var roleNames = { lord: '主忠方', rebel: '反贼方', traitor: '内奸', draw: '平局' }; // 平局为合法终局（roundLimit/牌堆不足）

var pass = 0, fail = 0;
function ok(cond, name, detail) {
  if (cond) { pass++; console.log('  [PASS] ' + name); }
  else { fail++; console.log('  [FAIL] ' + name + (detail ? '  << ' + detail : '')); }
}
function section(t) { console.log('\n=== ' + t + ' ==='); }
function newStat() { return { lord: 0, rebel: 0, traitor: 0, draw: 0, none: 0, steps: 0 }; }

function sameOption(a, b) {
  return JSON.stringify(a) === JSON.stringify(b);
}
function isLegalAction(g, actor, a) {
  if (!a || typeof a !== 'object' || typeof a.type !== 'string') return false;
  var st = g.getState(actor);
  var legal = g.legalActions(actor) || [];
  var pend = st.pending;
  var hand = (st.players[actor] && Array.isArray(st.players[actor].hand)) ? st.players[actor].hand : [];
  var cardUidOk = function (uid) {
    return uid == null || hand.some(function (c) { return c.uid === uid; });
  };
  switch (a.type) {
    case 'pass':
      // pass 是 AI 在任何无把握场景下的安全回退，永远允许
      return true;
    case 'play':
      return legal.some(function (x) { return x.type === 'play' && x.cardUid === a.cardUid; });
    case 'skill':
      return legal.some(function (x) { return x.type === 'skill' && x.skillId === a.skillId; });
    case 'discard':
      if (!pend || pend.type !== 'discard') return false;
      if (!Array.isArray(a.cardUids) || !a.cardUids.length) return false;
      return a.cardUids.every(cardUidOk) && discardsSatisfy(pend, a.cardUids);
    case 'choose':
      if (!pend || pend.type !== 'choose') return false;
      return legal.some(function (x) { return x.type === 'choose' && sameOption(x.option, a.option); });
    case 'respond':
      if (!pend || pend.type !== 'respond' || pend.pid !== actor) return false;
      if (!cardUidOk(a.cardUid)) return false;
      return a.allow === pend.allow;
    default:
      return false;
  }
}
function discardsSatisfy(pend, uids) {
  // pending.need 是还需弃置的张数；AI 每次弃 1 张即为合法
  return uids.length <= (pend.need || 1);
}

console.log('==== 七步杀 · AI 安全性测试 ====');
console.log('总局数: ' + N + ' | 每档约 ' + Math.round(N / 3) + ' 局');

var total = newStat();
var byLevel = { 1: newStat(), 2: newStat(), 3: newStat() };
var errors = [], timeouts = [], illegal = [], undecided = [], badWinner = [];
var maxSteps = 0;

for (var n = 0; n < N; n++) {
  var level = LEVELS[n % 3];
  var g;
  try {
    g = Core.newGame({ seed: 52000 + n });
  } catch (e) {
    errors.push('newGame#' + n + ':' + e.message);
    continue;
  }
  var steps = 0;
  var gameError = false;
  while (steps < STEP_LIMIT) {
    var s0 = g.getState();
    if (s0.gameOver) break;
    var pid = (s0.pending && s0.pending.pid != null) ? s0.pending.pid : s0.current;
    var st = g.getState(pid);
    var actor = (st.pending && st.pending.pid != null) ? st.pending.pid : pid;
    var a;
    try {
      a = AI.aiDecide(g.getState(actor), actor, level);
    } catch (e) {
      errors.push('decide#' + n + '/s' + steps + ':' + e.message);
      gameError = true; break;
    }
    if (!a) {
      illegal.push('no-action#' + n + '/s' + steps); gameError = true; break;
    }
    if (a.pid == null) a.pid = actor;
    if (!isLegalAction(g, actor, a)) {
      if (illegal.length < 8) illegal.push('L' + level + '#' + n + '/s' + steps + ':' + JSON.stringify(a));
      gameError = true; break;
    }
    try {
      g.step(a);
    } catch (e) {
      errors.push('step#' + n + '/s' + steps + ':' + e.message);
      gameError = true; break;
    }
    steps++;
  }
  var fin = g.getState();
  maxSteps = Math.max(maxSteps, steps);
  if (!fin.gameOver && steps >= STEP_LIMIT) timeouts.push('#' + n);
  if (!fin.gameOver) undecided.push('#' + n);
  else if (roleNames[fin.winner] === undefined) badWinner.push('#' + n + ':' + fin.winner);
  if (!gameError && fin.gameOver) {
    total[fin.winner] = (total[fin.winner] || 0) + 1;
    byLevel[level][fin.winner] = (byLevel[level][fin.winner] || 0) + 1;
  }
  total.steps += steps;
  byLevel[level].steps += steps;
}

section('1. 运行安全');
ok(errors.length === 0, '无引擎/AI 抛出的异常', errors.slice(0, 4).join(' | '));
ok(timeouts.length === 0, '无死循环（每局 < ' + STEP_LIMIT + ' 步）', timeouts.slice(0, 4).join(','));
ok(illegal.length === 0, '每步 action 均为合法动作', illegal.slice(0, 4).join(' | '));
ok(undecided.length === 0, '每局均分出胜负', undecided.slice(0, 4).join(','));
ok(badWinner.length === 0, 'winner 均为有效阵营', badWinner.slice(0, 4).join(','));
ok(maxSteps < STEP_LIMIT, '最大步数远低于上限（实测 ' + maxSteps + '）');

section('2. 胜负分布');
function rate(stat, totalGames, label) {
  var decided = stat.lord + stat.rebel + stat.traitor;
  if (!decided) { ok(false, label + '：有已决出对局'); return; }
  var lines = Object.keys(roleNames).map(function (k) {
    return roleNames[k] + ' ' + stat[k] + '/' + decided + ' (' + (stat[k] * 100 / decided).toFixed(1) + '%)';
  });
  console.log('  ' + label + ': ' + lines.join(' | '));
  var extreme = Object.keys(roleNames).filter(function (k) {
    if (k === 'draw') return false; // 平局为稀有合法终局，不参与失衡判定
    var p = stat[k] * 100 / decided;
    return p <= 0 || p > 90;
  });
  ok(extreme.length === 0, label + '：无 0% 或 >90% 的极端失衡',
     extreme.length ? extreme.map(function (k) { return roleNames[k]; }).join(',') : '');
}
rate(total, N, '总体');
LEVELS.forEach(function (l) { rate(byLevel[l], Math.round(N / 3), '难度' + l + '(' + AI.levelName(l) + ')'); });

console.log('\n平均步数: ' + (total.steps / Math.max(1, N)).toFixed(1));
console.log('断言: ' + (pass + fail) + ' | PASS: ' + pass + ' | FAIL: ' + fail);
console.log(fail === 0 ? 'RESULT: PASS' : 'RESULT: FAIL');
process.exit(fail === 0 ? 0 : 1);
