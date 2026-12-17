'use strict';
/* 七步杀 · 规则边界测试
   用法：node tests/rules-edge.js
   覆盖：杀限次 / 距离与攻击范围 / 闪 / 桃 / 无懈奇偶链 / 乐不思蜀与兵粮寸断 /
        濒死求桃 / 胜负优先级 / 30 轮硬上限 / 42 英雄 94 技能加载与 trigger 枚举。

   约定：
   - 引擎内部 game.raw 仅用于「构造确定性测试局面」（清空技能/手牌/牌堆、注入判定牌等）。
   - 任何 gameOver / winner / current / phase / pending 均从 g.getState() 读取，绝不读 raw 上的同名字段。
   - 失败断言即真实引擎行为与 design/规则-5人身份局.md 不符，详见 docs/测试报告.md。
*/
var path = require('path');
var ROOT = path.join(__dirname, '..');
var Core = require(path.join(ROOT, 'src/js/engine/core.js'));
var Skills = require(path.join(ROOT, 'src/js/engine/skills.js'));
var AI = require(path.join(ROOT, 'src/js/ai/ai.js'));
var HEROES = require(path.join(ROOT, 'src/js/data/heroes.js')).HEROES;

var pass = 0, fail = 0, notes = [];
function ok(cond, name, detail) {
  if (cond) { pass++; console.log('  [PASS] ' + name); }
  else { fail++; console.log('  [FAIL] ' + name + (detail ? '  << ' + detail : '')); }
}
function section(t) { console.log('\n=== ' + t + ' ==='); }
function note(t) { notes.push(t); console.log('  [NOTE] ' + t); }

function mk(name, uid, type, suit, range) {
  var c = { uid: uid, name: name, type: type || 'basic', suit: suit || 'spade', rank: 'X' };
  if (range) c.range = range;
  return c;
}
// 构造确定性局面：移除英雄技能干扰、清空手牌与判定区。
function cleanGame(seed) {
  var g = Core.newGame({ seed: seed });
  var r = g.raw;
  r.players.forEach(function (p) {
    p.heroData = { id: p.heroId, name: p.heroName, hp: Math.max(0, p.maxHp - (p.role === 'lord' ? 1 : 0)), skills: [] };
    p.hand = [];
    p.judge = [];
  });
  return g;
}
function slashActions(g, pid) {
  return g.getState(pid).legal.filter(function (a) { return a.type === 'play' && a.cardName === '杀'; });
}
// 用 pass/弃牌/放弃响应推进，直到日志出现 needle。读的是 getState().log。
function driveUntilLog(g, needle, maxSteps) {
  for (var i = 0; i < (maxSteps || 80); i++) {
    var st = g.getState();
    if (st.log.some(function (e) { return e.text.indexOf(needle) >= 0; })) return true;
    if (st.gameOver) return false;
    var pid = (st.pending && st.pending.pid != null) ? st.pending.pid : st.current;
    var la = g.legalActions(pid);
    if (st.pending && st.pending.type === 'respond') {
      g.step({ type: 'respond', pid: pid, cardUid: null, allow: st.pending.allow });
    } else if (st.pending && (st.pending.type === 'discard' || st.pending.type === 'choose')) {
      g.step(la[0] || { type: 'pass', pid: pid });
    } else {
      g.step({ type: 'pass', pid: pid });
    }
  }
  return false;
}

console.log('==== 七步杀 · 规则边界测试 ====');

// -------------------------------------------------------------------------
section('1. 杀：每回合限 1 次、技能可免除、无合法目标则不可打出');
{
  var g = cleanGame(201), r = g.raw;
  r.players[0].hand = [mk('杀', 'k1'), mk('杀', 'k2')];
  r.players[2].hp = 5; r.players[2].maxHp = 5;
  ok(slashActions(g, 0).length === 2, '手牌两张杀 → 初始 2 个合法杀动作');
  g.step({ type: 'play', pid: 0, cardUid: 'k1', targets: [2] });
  g.step({ type: 'respond', pid: 2, cardUid: null, allow: 'dodge' });
  ok(slashActions(g, 0).length === 0, '已用杀 → 本回合不再有合法杀', 'slashUsed=' + r.flags.slashUsed[0]);
  g.api.addSlashLimit(0, 1); // 模拟「额外使用一张杀」类技能
  ok(slashActions(g, 0).length === 1, '技能增加杀上限 → 可再出一张杀');
}
{
  var g1 = cleanGame(202), r1 = g1.raw;
  r1.players[0].hand = [mk('杀', 'k1')];
  r1.players.forEach(function (p, i) { if (i !== 0) p.dead = true; });
  var s1 = g1.getState(0);
  // 当前回合玩家存活但其余全死时引擎通常已结束；这里只校验 legalActions 不产出无目标杀
  ok(!s1.gameOver || slashActions(g1, 0).length === 0, '无合法目标时不产生可打出的杀');
}

// -------------------------------------------------------------------------
section('2. 距离 / 攻击范围（规则 §0）');
{
  var g = cleanGame(211), api = g.api;
  ok(api.distance(0, 1) === 1 && api.distance(0, 4) === 1, '相邻座距 = 1');
  ok(api.distance(0, 2) === 2 && api.distance(0, 3) === 2, '隔一座距 = 2');
  g.api.equip(0, { uid: 'h+', name: '的卢', type: 'equip', slot: 'horsePlus' });
  ok(api.distance(0, 1) === 2, '装备 +1 马后相邻距离 +1');
  g.api.equip(0, { uid: 'h-', name: '赤兔', type: 'equip', slot: 'horseMinus' });
  ok(api.distance(0, 1) >= 1, '距离下限为 1（-1 马不会让距离变 0）');
  var g2 = cleanGame(212), r2 = g2.raw;
  g2.api.equip(0, mk('测试武器', 'w1', 'equip', 'spade', 4));
  ok(g2.api.attackRange(0) === 4, '装备 range=4 武器 → 攻击范围 4');
  var g3 = cleanGame(213);
  ok(g3.api.attackRange(0) === 1, '未装备武器时攻击范围应为 1（规则 §0）',
     'B01 引擎实际=' + g3.api.attackRange(0) + '（core.js attackRange 用 2 兜底）');
}

// -------------------------------------------------------------------------
section('3. 闪响应 / 桃救人（规则 §3、§5.2）');
{
  var g = cleanGame(221), r = g.raw;
  r.players[0].hand = [mk('杀', 'k1')];
  r.players[2].hand = [mk('闪', 'd1', 'basic', 'heart')];
  r.players[2].hp = 5; r.players[2].maxHp = 5;
  g.step({ type: 'play', pid: 0, cardUid: 'k1', targets: [2] });
  g.step({ type: 'respond', pid: 2, cardUid: 'd1', allow: 'dodge' });
  ok(r.players[2].hp === 5, '目标打出闪 → 杀无效、体力不变');
}
{
  var g = cleanGame(222), r = g.raw;
  r.players[0].hand = [mk('杀', 'k1')];
  r.players[2].hp = 5; r.players[2].maxHp = 5;
  g.step({ type: 'play', pid: 0, cardUid: 'k1', targets: [2] });
  g.step({ type: 'respond', pid: 2, cardUid: null, allow: 'dodge' });
  ok(r.players[2].hp === 4, '目标不出闪 → 受到 1 点伤害');
}
{
  var g = cleanGame(223), r = g.raw;
  r.players[1].hand = [mk('桃', 't1', 'basic', 'heart')];
  r.players[1].hp = 1; r.players[1].maxHp = 4;
  g.api.damage(1, 1, 0, null);
  ok(!!r.dying && g.getState().gameOver === false, '体力归零进入濒死而非立即死亡');
  var st = g.getState(1), pid = st.pending.pid;
  var t = st.players[pid].hand.filter(function (c) { return c.name === '桃'; })[0];
  g.step({ type: 'respond', pid: pid, cardUid: t ? t.uid : null, allow: 'peach' });
  ok(r.players[1].hp === 1 && !r.players[1].dead && !r.dying, '濒死角色自己出桃 → 回到 1 体并退出濒死（边缘#7）');
}
{
  // 规则 §5.2.3：未被救起可再轮一圈；同一人下一圈仍可再出 1 张桃
  var g = cleanGame(224), r = g.raw;
  r.players[1].hp = 1; r.players[1].maxHp = 4;
  r.players[1].hand = [mk('桃', 't1', 'basic', 'heart'), mk('桃', 't2', 'basic', 'heart')];
  g.api.damage(1, 2, 0, null); // need = 2，须两张桃
  var rounds = 0, asked = 0;
  while (r.dying && r.resp.length && rounds++ < 12) {
    var pid = r.resp[r.resp.length - 1].pid;
    var h = g.getState(pid).players[pid].hand;
    var c = h.filter(function (x) { return x.name === '桃'; })[0];
    asked++;
    g.step({ type: 'respond', pid: pid, cardUid: c ? c.uid : null, allow: 'peach' });
  }
  ok(!r.players[1].dead, '濒死 need=2 时可跨两轮各出一张桃救回（§5.2.3）',
     'B06 引擎只问一圈即判死；实际询问次数=' + asked + '，need 未清零');
}

// -------------------------------------------------------------------------
section('4. 无懈可击响应链：奇偶规则（规则 §4.4）');
function wuxieCase(responders, label, expectApplied) {
  var g = cleanGame(230 + responders.length);
  var r = g.raw;
  responders.forEach(function (pid) {
    r.players[pid].hand.push(mk('无懈可击', 'wx' + pid, 'trick', 'spade'));
  });
  var applied = 0;
  g.api.askWuxie(mk('无中生有', 'trick1', 'trick'), 0, function () { applied++; });
  var n = 0;
  while (r.resp.length && n++ < 20) {
    var pid = r.resp[r.resp.length - 1].pid;
    var h = g.getState(pid).players[pid].hand;
    var c = h.filter(function (x) { return x.name === '无懈可击'; })[0];
    g.step({ type: 'respond', pid: pid, cardUid: c ? c.uid : null, allow: 'wuxie' });
  }
  ok((applied > 0) === expectApplied, label + ' → 锦囊' + (expectApplied ? '生效' : '被抵消'));
  return n;
}
wuxieCase([], 'N=0（无人无懈）', true);
wuxieCase([2], 'N=1（奇数，被抵消）', false);
wuxieCase([2, 3], 'N=2（偶数，生效）', true);
{
  var g = cleanGame(239), r = g.raw;
  r.players[2].hand = [mk('无懈可击', 'wxa', 'trick'), mk('无懈可击', 'wxb', 'trick', 'heart')];
  var applied = 0;
  g.api.askWuxie(mk('无中生有', 't', 'trick'), 0, function () { applied++; });
  var asks = 0;
  while (r.resp.length && asks++ < 20) {
    var pid = r.resp[r.resp.length - 1].pid;
    var h = g.getState(pid).players[pid].hand;
    var c = h.filter(function (x) { return x.name === '无懈可击'; })[0];
    g.step({ type: 'respond', pid: pid, cardUid: c ? c.uid : null, allow: 'wuxie' });
  }
  ok(asks === 1, '同一角色在一次锦囊结算中最多打出 1 张无懈（§4.4-2）',
     'B05 引擎 chain.asked 在每次无懈后重置，同一人持两张被连问 ' + asks + ' 次');
}

// -------------------------------------------------------------------------
section('5. 延迟锦囊判定：乐不思蜀（♥）/ 兵粮寸断（♣）');
function judgeCase(suit, delayed, flag, needle) {
  var g = cleanGame(240 + suit.length);
  var r = g.raw;
  r.players[1].judge = [mk(delayed, 'delay1', 'trick', 'spade')];
  r.deck = [mk('杀', 'judgeCard', 'basic', suit)];
  r.discard = [];
  var done = driveUntilLog(g, needle, 80);
  return { done: done, skipped: !!r.flags[flag][1] };
}
ok(judgeCase('heart', '乐不思蜀', 'skippedPlay', '判定「乐不思蜀」').skipped === true,
   '乐不思蜀：♥ 判定 → 跳过出牌阶段');
ok(judgeCase('diamond', '乐不思蜀', 'skippedPlay', '判定「乐不思蜀」').skipped === false,
   '乐不思蜀：方块判定 → 不应跳过出牌阶段',
   'B02 引擎把 heart||diamond 都判为成功，实际跳过了出牌阶段');
ok(judgeCase('spade', '乐不思蜀', 'skippedPlay', '判定「乐不思蜀」').skipped === false,
   '乐不思蜀：黑桃判定 → 正常出牌');
ok(judgeCase('club', '兵粮寸断', 'skippedDraw', '判定「兵粮寸断」').skipped === true,
   '兵粮寸断：♣ 判定 → 跳过摸牌阶段');

// -------------------------------------------------------------------------
section('6. 胜负判定优先级（规则 §7.2）');
function winCase(aliveIds) {
  var g = Core.newGame({ seed: 901 });
  var r = g.raw;
  r.players.forEach(function (p) { p.dead = aliveIds.indexOf(p.id) < 0; });
  g.api.checkWin();
  return g.getState();
}
{
  var s = winCase([1, 2, 4]); // 主公死、反贼存活、内奸存活 → 反贼胜
  ok(s.gameOver && s.winner === 'rebel', '主公死亡且非内奸独活 → 反贼方胜');
}
{
  var s = winCase([4]); // 主/忠/反全灭，仅内奸
  ok(s.gameOver && s.winner === 'traitor', '内奸杀主后仅内奸存活 → 内奸胜');
}
{
  var s = winCase([0, 1, 4]); // 反贼全灭、主+忠+内奸存活
  ok(s.gameOver && s.winner === 'lord', '反贼全灭且主公存活 → 主忠方胜（内奸存活也判负，§7.2-1）',
     'B03 引擎要求 internal traitor 也死亡才判主忠胜，实际 gameOver=' + s.gameOver);
}
{
  var s = winCase([0, 4]); // 主公+内奸对决中，无人死亡
  ok(!s.gameOver, '主公与内奸单挑中（均存活）→ 对局继续，不提前判负');
}
note('规则 §7.2-1「反贼全灭内奸存活即主忠胜」与 §7.3 / 边缘#10「进入单挑」存在文档内部矛盾；' +
     'B03 断言采用 §7.2-1 字面口径，请主理人裁夺权威口径。');
note('§7.2-3「主公与最后一名反贼同一次结算同时死亡 → 反贼胜」无法用 checkWin(aliveIds) 表达，' +
     '引擎未记录同死事件，列为已知风险 R3。');

// -------------------------------------------------------------------------
section('7. 30 轮硬上限必然终止（规则 §9）');
{
  var g = cleanGame(301), r = g.raw;
  r.round = 31;
  var s0 = g.getState();
  g.step({ type: 'pass', pid: s0.current });
  var s = g.getState();
  ok(s.gameOver === true, '达到 30 轮上限 → 强制结束（不超时）');
  ok(['lord', 'rebel', 'traitor'].indexOf(s.winner) >= 0, '强制结束时 winner 必为有效阵营');
  ok(s.log.some(function (e) { return e.text.indexOf('硬上限') >= 0; }), '日志标注硬上限结算');
}
{
  var g = cleanGame(302), r = g.raw;
  r.round = 31;
  r.players.forEach(function (p) { p.dead = p.role === 'loyalist' || p.role === 'traitor'; });
  r.players[0].hp = 1; r.players[2].hp = 4; r.players[3].hp = 4;
  g.step({ type: 'pass', pid: g.getState().current });
  var s = g.getState();
  ok(s.winner === 'rebel', '硬上限按体力高者阵营胜（§9）',
     'B04 引擎未比较体力，实际 winner=' + s.winner);
}
{
  var okAll = true, maxSeen = 0;
  for (var i = 0; i < 6; i++) {
    var g = Core.newGame({ seed: 310 + i }), steps = 0;
    while (!g.getState().gameOver && steps < 20000) {
      var st0 = g.getState();
      var pid = (st0.pending && st0.pending.pid != null) ? st0.pending.pid : st0.current;
      var a = AI.aiDecide(g.getState(pid), pid, 2) || { type: 'pass', pid: pid };
      if (a.pid == null) a.pid = pid;
      g.step(a); steps++;
    }
    var fin = g.getState();
    if (!fin.gameOver || steps >= 20000) okAll = false;
    maxSeen = Math.max(maxSeen, fin.round);
  }
  ok(okAll, '6 局极端对局均在步数上限内终止');
  ok(maxSeen <= 31, '对局轮次不超过 30 轮硬上限（实测最大 ' + maxSeen + '）');
}

// -------------------------------------------------------------------------
section('8. 数据加载：42 英雄 / 94 技能 / trigger 枚举');
ok(HEROES.length === 42, '英雄数据 42 名');
{
  var skillCount = HEROES.reduce(function (a, h) { return a + (h.skills || []).length; }, 0);
  ok(skillCount === 94, '技能总数 94 个');
  var bad = [];
  HEROES.forEach(function (h) {
    (h.skills || []).forEach(function (sk) {
      if (Skills.supportedTriggers.indexOf(sk.trigger) < 0) bad.push(h.id + '/' + sk.id + ':' + sk.trigger);
    });
  });
  ok(bad.length === 0, '全部 skill.trigger 均在引擎枚举内', bad.join(','));
}
{
  var loadErr = 0, mismatch = 0, loadErrors = 0;
  HEROES.forEach(function (h, i) {
    try {
      var g = Core.newGame({ seed: 400 + i, humanHeroId: h.id, selfSlot: 0 });
      if (g.getState().players[0].heroId !== h.id) mismatch++;
    } catch (e) { loadErr++; if (loadErrors++ < 3) console.log('    ' + h.id + ': ' + e.message); }
  });
  ok(loadErr === 0, '42 名英雄逐一载入 newGame 无异常');
  ok(mismatch === 0, '载入后英雄 id 与请求一致');
}

console.log('\n断言总数: ' + (pass + fail) + ' | PASS: ' + pass + ' | FAIL: ' + fail);
console.log('RESULT: ' + (fail === 0 ? 'PASS' : 'FAIL'));
process.exit(fail === 0 ? 0 : 1);
