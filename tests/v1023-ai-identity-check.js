'use strict';
/*
 * 七步杀 v1.0.23 · AI 身份推理 / 试探策略 / 对局决策 回归测试
 * 运行：node tests/v1023-ai-identity-check.js
 *
 * 覆盖：
 *   ① 信息集一致性：同一可见状态、仅隐藏身份不同的两个 state，AI 决策与信念完全一致
 *   ② 首轮未知角色 belief 为中性，且不会因隐藏身份不同而改变目标
 *   ③ observe 能区分「攻击主公」与「治疗/给牌主公」，并据此更新嫌疑
 *   ④ 5 人 / 8 人 / 单挑各若干局：动作全部合法、无异常、无死循环
 *   ⑤ 第一轮保守试探：证据不足的未知目标不被当成已确认敌人
 *   ⑥ 静态护栏：AI 源码不读取旁路隐藏身份（.role / .raw）
 */
const path = require('path');
const fs = require('fs');
const ROOT = path.join(__dirname, '..');
const Core = require(path.join(ROOT, 'src/js/engine/core.js'));
const AI = require(path.join(ROOT, 'src/js/ai/ai.js'));
const Veteran = require(path.join(ROOT, 'tools/veteran-ai.js'));

let pass = 0, fail = 0;
function ok(cond, name, detail) {
  if (cond) { pass++; console.log('  [PASS] ' + name); }
  else { fail++; console.log('  [FAIL] ' + name + (detail ? '  << ' + detail : '')); }
}
function section(t) { console.log('\n=== ' + t + ' ==='); }

const LEVELS = [1, 2, 3];
const STEP_LIMIT = 2000;

// ---------------------------------------------------------------------------
// 合法性判定（与 tests/ai-safety.js 同一口径）
// ---------------------------------------------------------------------------
function sameOption(a, b) { return JSON.stringify(a) === JSON.stringify(b); }
function legalFor(g, actor) { return g.legalActions(actor) || []; }
function isLegalAction(g, actor, a) {
  if (!a || typeof a !== 'object' || typeof a.type !== 'string') return false;
  const st = g.getState(actor);
  const legal = legalFor(g, actor);
  const pend = st.pending;
  const hand = (st.players[actor] && Array.isArray(st.players[actor].hand)) ? st.players[actor].hand : [];
  const uidOk = (uid) => uid == null || hand.some(c => c.uid === uid || c.card_id === uid);
  switch (a.type) {
    case 'pass': return true;
    case 'play': return legal.some(x => x.type === 'play' && x.cardUid === a.cardUid);
    case 'skill': return legal.some(x => x.type === 'skill' && x.skillId === a.skillId);
    case 'discard':
      if (!pend || pend.type !== 'discard') return false;
      if (!Array.isArray(a.cardUids) || !a.cardUids.length) return false;
      return a.cardUids.every(uidOk) && a.cardUids.length <= (pend.need || 1);
    case 'choose':
      if (!pend || pend.type !== 'choose') return false;
      return legal.some(x => x.type === 'choose' && sameOption(x.option, a.option));
    case 'respond':
      if (!pend || pend.type !== 'respond' || pend.pid !== actor) return false;
      return uidOk(a.cardUid) && a.allow === pend.allow;
    default: return false;
  }
}

// ---------------------------------------------------------------------------
// 构造一个合成可见状态（隐藏身份一律 null，另注入一个 AI 绝不许读的旁路字段）
// ---------------------------------------------------------------------------
function synthState(selfRole, seats) {
  const players = [];
  for (let i = 0; i < seats; i++) {
    players.push({
      id: i, identity: i === 0 ? 'lord' : null, identityName: 'unknown',
      dead: false, alive: true, hp: 3, maxHp: 4,
      hand: [], equip: { weapon: null, armor: null }, markers: {}
    });
  }
  players[0].identity = 'lord';
  players[seats - 1].identity = selfRole; // 自己可见
  return {
    mode: seats === 2 ? 'duel' : 'identity5', duel: seats === 2,
    round: 1, pending: null, gameOver: false, legal: [],
    current: seats - 1, players
  };
}

// 给隐藏座位注入不同的「旁路身份」，用于证明 AI 决策不依赖它
function injectSecret(state, secret) {
  const clone = JSON.parse(JSON.stringify(state));
  clone.players.forEach(p => { if (p.identity == null) p.role = secret; });
  return clone;
}

// ---------------------------------------------------------------------------
// ① 信息集一致性：可见状态相同，隐藏身份旁路不同 → 决策 / 信念一致
// ---------------------------------------------------------------------------
function checkInfoSet(ai, label) {
  section('① 信息集一致性（' + label + '）');
  const memA = ai.createMemory(), memB = ai.createMemory();
  const base = synthState('loyalist', 5);
  // 喂入相同的公开观察
  ai.observe(memA, 'DAMAGE', { src: 1, dst: 0 }, base);
  ai.observe(memB, 'DAMAGE', { src: 1, dst: 0 }, base);

  const secrets = ['rebel', 'loyalist', 'traitor', 'lord'];
  let decisionMatch = true, beliefMatch = true;
  const origRandom = Math.random;
  Math.random = () => 0.5; // 固定随机源，排除随机性干扰决策比对
  try {
    for (const sec of secrets) {
      const A = injectSecret(base, sec);
      const B = injectSecret(base, secrets[(secrets.indexOf(sec) + 1) % secrets.length]);
      const dA = ai.aiDecide ? ai.aiDecide(A, 4, 3, memA) : ai.decide(A, 4, memA);
      const dB = ai.aiDecide ? ai.aiDecide(B, 4, 3, memB) : ai.decide(B, 4, memB);
      if (JSON.stringify(dA) !== JSON.stringify(dB)) decisionMatch = false;
      for (let t = 0; t < 5; t++) {
        const bA = ai.beliefOf(A, 4, t, memA);
        const bB = ai.beliefOf(B, 4, t, memB);
        if (JSON.stringify(bA) !== JSON.stringify(bB)) beliefMatch = false;
      }
    }
  } finally {
    Math.random = origRandom;
  }
  ok(decisionMatch, '不同隐藏身份旁路下 AI 决策完全一致');
  ok(beliefMatch, '不同隐藏身份旁路下信念完全一致');
}

// ---------------------------------------------------------------------------
// ② 首轮未知角色 belief 中性，且不随隐藏身份改变
// ---------------------------------------------------------------------------
function checkNeutralFirstRound(ai, label) {
  section('② 首轮未知信念中性（' + label + '）');
  const mem = ai.createMemory();
  const state = synthState('loyalist', 5);
  const b = ai.beliefOf(state, 4, 1, mem);
  ok(b.side === 'unknown' && b.affinity === 0 && b.confidence === 0,
    '无证据未知目标 side=unknown / affinity=0 / confidence=0', JSON.stringify(b));
  // 旁路身份不同，信念不变
  const A = injectSecret(state, 'rebel'), B = injectSecret(state, 'traitor');
  const bA = ai.beliefOf(A, 4, 1, mem), bB = ai.beliefOf(B, 4, 1, mem);
  ok(JSON.stringify(bA) === JSON.stringify(bB), '未知信念不读取旁路隐藏身份');
}

// ---------------------------------------------------------------------------
// ③ observe 语义：攻击主公 ≠ 治疗/给牌主公
// ---------------------------------------------------------------------------
function checkObserveSemantics(ai, label) {
  section('③ observe 行为语义区分（' + label + '）');

  // 攻击主公 → 反贼嫌疑
  const m1 = ai.createMemory();
  const s1 = synthState('loyalist', 5);
  ai.observe(m1, 'DAMAGE', { src: 1, dst: 0 }, s1);
  ai.observe(m1, 'HP_CHANGE', { src: 1, dst: 0, type: 'lose' }, s1);
  const b1 = ai.beliefOf(s1, 4, 1, m1);
  ok(b1.side === 'rebel', '伤害主公被记为反贼嫌疑', JSON.stringify(b1));

  // 治疗主公 → 忠臣嫌疑（旧 bug：治疗/给牌被误记为攻击）
  const m2 = ai.createMemory();
  const s2 = synthState('loyalist', 5);
  ai.observe(m2, 'HP_CHANGE', { src: 2, dst: 0, type: 'heal' }, s2);
  const b2 = ai.beliefOf(s2, 4, 2, m2);
  ok(b2.side === 'loyalist', '治疗主公被记为忠臣嫌疑', JSON.stringify(b2));
  ok((m2.evidence[2].atkLord || 0) === 0, '治疗主公不累计攻击主公次数');

  // 给牌主公 → 忠臣倾向
  const m3 = ai.createMemory();
  const s3 = synthState('loyalist', 5);
  ai.observe(m3, 'ZONE_MOVE', { src: 3, dst: 0, extra: 'hand' }, s3);
  const b3 = ai.beliefOf(s3, 4, 3, m3);
  ok(b3.side === 'loyalist', '给牌主公被记为忠臣倾向', JSON.stringify(b3));

  // 攻击未知角色：弱证据，保持中性
  const m4 = ai.createMemory();
  const s4 = synthState('loyalist', 5);
  ai.observe(m4, 'DAMAGE', { src: 1, dst: 2 }, s4);
  const b4 = ai.beliefOf(s4, 4, 1, m4);
  ok(b4.side === 'unknown' || Math.abs(b4.affinity) <= 0.3, '攻击未知角色不强行定性', JSON.stringify(b4));

  // 缺失字段安全：null payload / 缺失 src/dst 不抛异常
  let safe = true;
  try {
    const m5 = ai.createMemory();
    ai.observe(m5, null, null, s4);
    ai.observe(m5, 'USE_CARD', { src: 1 }, s4);
    ai.observe(m5, 'HP_CHANGE', { dst: 2, type: 'heal' }, s4);
  } catch (e) { safe = false; }
  ok(safe, '缺失/空字段观察安全不抛异常');
}

// ---------------------------------------------------------------------------
// ⑤ 首轮保守试探：未知目标不被当成已确认敌人
// ---------------------------------------------------------------------------
function checkCaution(ai, label) {
  section('⑤ 首轮保守试探（' + label + '）');
  const mem = ai.createMemory();
  const state = synthState('lord', 5);
  // 已知反贼目标 vs 未知目标
  state.players[1].identity = 'rebel';
  const knownRebel = ai.scoreTarget(state, 0, 1, mem);
  const unknown = ai.scoreTarget(state, 0, 2, mem);
  ok(knownRebel > unknown + 10, '已知反贼目标评分显著高于未知目标',
    'rebel=' + knownRebel + ' unknown=' + unknown);

  // 非反贼身份对未知目标有首轮降权（基础伤害分之上被压低）
  const loyal = ai.createMemory();
  loyal.round = 1;
  const sL = synthState('loyalist', 5);
  const baseHurt = (sL.players[1].maxHp - sL.players[1].hp) * 2 + (12 - Math.min(12, sL.players[1].hp));
  const unknownLoyal = ai.scoreTarget(sL, 4, 1, loyal);
  ok(unknownLoyal <= baseHurt, '忠臣对未知目标首轮评分保守（不集火）',
    'score=' + unknownLoyal + ' base=' + baseHurt);

  // 反贼可以明确打公开主公
  const rebel = ai.createMemory();
  const sR = synthState('rebel', 5);
  const lordScore = ai.scoreTarget(sR, 4, 0, rebel);
  ok(lordScore > 20, '反贼对公开主公保持高集火评分', 'score=' + lordScore);
}

// ---------------------------------------------------------------------------
// ④ 完整对局合法性：5 人 / 8 人 / 单挑各跑若干局
// ---------------------------------------------------------------------------
function runGame(mode, seed, decide, memory) {
  const g = Core.newGame({ mode, seed });
  g.on('ruleLog', (p) => {
    const st = g.getState();
    decide.observe(memory, p.event || '', p.data || {}, st);
  });
  let steps = 0, bad = null;
  while (!g.raw.gameOver && steps < STEP_LIMIT) {
    const s0 = g.getState();
    if (s0.gameOver) break;
    const pid = s0.pending ? s0.pending.pid : s0.current;
    const st = g.getState(pid);
    let a;
    try {
      a = decide.aiDecide ? decide.aiDecide(st, pid, 2, memory) : decide.decide(st, pid, memory);
    } catch (e) { bad = 'throw: ' + e.message; break; }
    if (!a || a.pid == null) a = { type: 'pass', pid };
    if (!isLegalAction(g, pid, a)) { bad = 'illegal: ' + JSON.stringify(a); break; }
    try { g.step(a); } catch (e) { bad = 'step: ' + e.message; break; }
    steps++;
  }
  return { steps, over: g.raw.gameOver, bad, winner: g.raw.winner };
}

function checkGames(ai, label) {
  section('④ 完整对局合法性（' + label + '）');
  const modes = ['identity5', 'identity8', 'duel'];
  const PER = 4;
  for (const mode of modes) {
    let allOk = true, detail = [];
    for (let i = 0; i < PER; i++) {
      const mem = ai.createMemory();
      const r = runGame(mode, 7000 + i, ai, mem);
      if (r.bad || !r.over) { allOk = false; detail.push(mode + '#' + i + ':' + (r.bad || 'unfinished')); }
    }
    ok(allOk, mode + ' × ' + PER + ' 局：动作合法、无异常、均终局', detail.join(' | '));
  }
}

// ---------------------------------------------------------------------------
// ⑥ 静态护栏：源码不旁路读取隐藏身份
// ---------------------------------------------------------------------------
function checkSourceGuard() {
  section('⑥ 源码旁路读取护栏');
  const files = [
    path.join(ROOT, 'src/js/ai/ai.js'),
    path.join(ROOT, 'tools/veteran-ai.js')
  ];
  let clean = true, notes = [];
  files.forEach(f => {
    const src = fs.readFileSync(f, 'utf8');
    if (/\.role\b/.test(src)) { clean = false; notes.push(path.basename(f) + ' 读取了 .role'); }
    if (/\.raw\b/.test(src)) { clean = false; notes.push(path.basename(f) + ' 读取了 .raw'); }
    // identity 字段只允许读取，不允许赋值（单等号赋值，排除 === 比较）
    if (/\.identity\s*=[^=]/.test(src)) { clean = false; notes.push(path.basename(f) + ' 改写了 identity 字段'); }
  });
  ok(clean, 'AI 源码不读取 .role / .raw 旁路，不改写 identity', notes.join(' | '));
}

// ---------------------------------------------------------------------------
// 向后兼容：无 memory 入参时 aiDecide 仍合法可用
// ---------------------------------------------------------------------------
function checkBackCompat(ai, label) {
  section('⑦ 向后兼容（' + label + '）');
  const g = Core.newGame({ mode: 'identity5', seed: 9001 });
  let steps = 0, okRun = true, bad = null;
  while (!g.raw.gameOver && steps < STEP_LIMIT) {
    const s0 = g.getState();
    if (s0.gameOver) break;
    const pid = s0.pending ? s0.pending.pid : s0.current;
    const st = g.getState(pid);
    let a;
    try { a = ai.aiDecide ? ai.aiDecide(st, pid, 2) : ai.decide(st, pid); }
    catch (e) { okRun = false; bad = e.message; break; }
    if (!isLegalAction(g, pid, a)) { okRun = false; bad = 'illegal ' + JSON.stringify(a); break; }
    g.step(a); steps++;
  }
  ok(okRun && g.raw.gameOver, '无 memory 调用仍合法跑完一局', bad || ('steps=' + steps));
}

// ---------------------------------------------------------------------------
// 运行
// ---------------------------------------------------------------------------
console.log('==== v1.0.23 AI 身份推理 / 试探 / 决策 回归 ====');
checkInfoSet(AI, '主 AI (src/js/ai/ai.js)');
checkInfoSet(Veteran, '老玩家 AI (tools/veteran-ai.js)');
checkNeutralFirstRound(AI, '主 AI');
checkNeutralFirstRound(Veteran, '老玩家 AI');
checkObserveSemantics(AI, '主 AI');
checkObserveSemantics(Veteran, '老玩家 AI');
checkCaution(AI, '主 AI');
checkCaution(Veteran, '老玩家 AI');
checkGames(AI, '主 AI');
checkGames(Veteran, '老玩家 AI');
checkBackCompat(AI, '主 AI');
checkBackCompat(Veteran, '老玩家 AI');
checkSourceGuard();

console.log('\n断言: ' + (pass + fail) + ' | PASS: ' + pass + ' | FAIL: ' + fail);
console.log(fail === 0 ? 'RESULT: PASS' : 'RESULT: FAIL');
process.exit(fail === 0 ? 0 : 1);
