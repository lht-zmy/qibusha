'use strict';
/*
 * v1.0.21 回归：
 *  A) 【变量清除】= 随机弃置目标一张手牌（进弃牌堆，施放者不获得该牌）或 弃置目标装备区一张装备牌；
 *  B) 身份局英雄阵亡时公开身份，并在本局剩余时间内一直可查（state.identity / identityName / deadRoleName 常驻，
 *     kill 事件带 role/roleName，DEATH 日志带身份）。
 * Run: node tests/v1021-purge-and-death-role-check.js
 */
globalThis.QBS = {};
const path = require('path');
const ROOT = path.join(__dirname, '..');
const Core = require(path.join(ROOT, 'src/js/engine/core.js'));
const AI = require(path.join(ROOT, 'src/js/ai/ai.js'));

let pass = 0, fail = 0;
function ok(cond, label, extra) {
  if (cond) { pass++; console.log('  [PASS] ' + label + (extra ? ' — ' + extra : '')); }
  else { fail++; console.log('  [FAIL] ' + label + (extra ? ' — ' + extra : '')); }
}
function driveToSeatPlay(g, pid, max) {
  for (let i = 0; i < (max || 900); i++) {
    const st0 = g.getState(pid);
    if (st0.gameOver) return st0;
    const p = (st0.pending && st0.pending.pid != null) ? st0.pending.pid : st0.current;
    if (p === pid && st0.pending && st0.pending.type === 'play') return st0;
    const st = g.getState(p);
    let a = AI.aiDecide(st, p, 2);
    if (!a) a = { type: 'pass', pid: p };
    if (a.pid == null) a.pid = p;
    try { g.step(a); } catch (e) { return g.getState(pid); }
  }
  return g.getState(pid);
}
function setupPurge(seed) {
  const g = Core.newGame({ mode: 'identity5', seed: seed, disableSkills: true });
  driveToSeatPlay(g, 0, 900);
  const raw = g.raw;
  const pc = raw.deck.find(c => c.key === 'purge');
  raw.deck.splice(raw.deck.indexOf(pc), 1);
  pc.card_id = 'T_PURGE_' + seed;
  pc.uid = pc.card_id;
  raw.players[0].hand.push(pc);
  const w = raw.deck.find(c => c.category === 'equip' && c.slot === 'weapon');
  raw.deck.splice(raw.deck.indexOf(w), 1);
  raw.players[1].equip.weapon = w;
  // 目标手牌保证非空且不含能自动抵消锦囊的牌（吊坠等由响应步骤放弃即可）
  while (raw.players[1].hand.length < 3) {
    const d = raw.deck.pop();
    if (d) raw.players[1].hand.push(d);
  }
  return { g: g, raw: raw, pc: pc };
}
function declineRespond(g, max) {
  let st = g.getState(0);
  for (let k = 0; k < (max || 8) && st.pending && st.pending.type === 'respond'; k++) {
    // 全体询问顺序受引擎随机源影响，响应人可能是任意座位，统一放弃
    const pid = st.pending.pid != null ? st.pending.pid : 0;
    const stp = g.getState(pid);
    g.step({ type: 'respond', pid: pid, cardUid: null, allow: stp.pending && stp.pending.allow });
    st = g.getState(0);
  }
  return st;
}

console.log('\n[A] 变量清除：随机弃置手牌（施放者不获得）');
(function () {
  const ctx = setupPurge(404);
  const g = ctx.g, raw = ctx.raw, pc = ctx.pc;
  const actorHand0 = raw.players[0].hand.length;
  const targetHand0 = raw.players[1].hand.length;
  const discard0 = raw.discard.length;
  const events = [];
  g.on('discardCard', e => events.push(e));
  g.step({ type: 'play', pid: 0, cardUid: pc.card_id, targets: [1] });
  let st = declineRespond(g, 5);
  ok(st.pending && st.pending.type === 'choose' && (st.pending.options || []).some(o => o.choice === 'hand') && st.pending.options.some(o => o.choice === 'equip'),
    'A1 弹出手牌/装备二选一询问', JSON.stringify((st.pending && st.pending.options || []).map(o => o.choice)));
  const optHand = st.pending.options.find(o => o.choice === 'hand');
  g.step({ type: 'choose', pid: st.pending.pid, option: optHand });
  const actorHand1 = raw.players[0].hand.length;
  const targetHand1 = raw.players[1].hand.length;
  ok(targetHand1 === targetHand0 - 1, 'A2 目标随机失去 1 张手牌', targetHand0 + '→' + targetHand1);
  ok(actorHand1 === actorHand0 - 1, 'A3 施放者只少了打出的【变量清除】，没有获得目标手牌', actorHand0 + '→' + actorHand1);
  ok(raw.discard.length === discard0 + 2, 'A4 变量清除本体 + 被弃置手牌共 2 张进弃牌堆', 'discard ' + discard0 + '→' + raw.discard.length);
  ok(events.length === 1 && events[0].pid === 1 && events[0].source === 0 && events[0].zone === 'hand' && events[0].reason === 'purge',
    'A5 发出 discardCard 播报事件（目标座位 1、来源 0、区域 hand）', JSON.stringify(events.map(e => ({ pid: e.pid, source: e.source, zone: e.zone }))));
  ok(!raw.players[0].hand.some(c => events[0] && c.card_id === events[0].card.card_id), 'A6 被弃置的牌没有进入施放者手牌');
})();

console.log('\n[B] 变量清除：拆掉装备区一张装备牌');
(function () {
  const ctx = setupPurge(405);
  const g = ctx.g, raw = ctx.raw, pc = ctx.pc;
  const actorHand0 = raw.players[0].hand.length;
  const events = [];
  g.on('discardCard', e => events.push(e));
  g.step({ type: 'play', pid: 0, cardUid: pc.card_id, targets: [1] });
  let st = declineRespond(g, 5);
  const optEq = st.pending && st.pending.options && st.pending.options.find(o => o.choice === 'equip');
  ok(!!optEq, 'B1 选中拆装备分支', JSON.stringify(optEq && optEq.choice));
  g.step({ type: 'choose', pid: st.pending.pid, option: optEq });
  ok(!raw.players[1].equip.weapon, 'B2 目标武器被弃置');
  ok(raw.players[0].hand.length === actorHand0 - 1, 'B3 施放者未获得装备', actorHand0 + '→' + raw.players[0].hand.length);
  ok(events.some(e => e.pid === 1 && String(e.zone).indexOf('equip:weapon') === 0), 'B4 发出 discardCard(equip:weapon) 播报事件');
})();

console.log('\n[C] 阵亡英雄身份公开并常驻');
(function () {
  const g = Core.newGame({ mode: 'identity5', seed: 406, disableSkills: true });
  const raw = g.raw;
  const victim = 2;
  const role = raw.players[victim].role;
  const roleName = Core.Data.lang.identities[role];
  const kills = [], deathLogs = [];
  g.on('kill', e => kills.push(e));
  g.on('ruleLog', e => { if (e && e.event === 'DEATH') deathLogs.push(e); });
  g.api.kill(victim, 0);
  const pv = g.getState(0).players[victim];
  ok(pv.dead === true, 'C1 目标已阵亡');
  ok(pv.identity === role && pv.identityName === roleName, 'C2 阵亡后其他座位视角可见其身份', 'identity=' + pv.identity + '/' + pv.identityName);
  ok(pv.deadRoleName === roleName && pv.identityRevealed === true, 'C3 deadRoleName / identityRevealed 供 UI 常驻徽章使用', String(pv.deadRoleName));
  ok(kills.length === 1 && kills[0].role === role && kills[0].roleName === roleName, 'C4 kill 事件携带 role/roleName', JSON.stringify(kills[0]));
  ok(deathLogs.length === 1 && String(deathLogs[0].line).indexOf('extra=' + role) >= 0, 'C5 DEATH 日志携带身份 extra', deathLogs[0] && deathLogs[0].line);
  // 继续推进若干回合，阵亡英雄身份一直展示（直到终局）
  for (let i = 0; i < 80; i++) {
    const st = g.getState(raw.current);
    if (st.gameOver) break;
    let a = AI.aiDecide(st, raw.current, 2) || { type: 'pass', pid: raw.current };
    if (a.pid == null) a.pid = raw.current;
    try { g.step(a); } catch (e) { break; }
  }
  const later = g.getState(1).players[victim];
  ok(later.dead === true && later.identity === role && later.identityName === roleName && later.deadRoleName === roleName,
    'C6 后续回合中阵亡英雄身份持续可见（常驻）', JSON.stringify({ identity: later.identity, deadRoleName: later.deadRoleName }));
})();

console.log('\n== SUMMARY: PASS=' + pass + ' FAIL=' + fail + ' ==');
process.exit(fail ? 1 : 0);
