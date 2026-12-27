'use strict';
/*
 * v1.0.15 引擎回归：
 *  1) 每回合限一次（PER_TURN）的限次计数必须跨回合清空（原 bug：':used' 后缀清不掉 → 变全局限一次）
 *  2) EFF_BAN_USE / EFF_BAN_CATEGORY 的禁牌标记必须按时长过期（原 bug：永久禁杀）
 *  3) 阵亡座位不计入距离（原 bug：打死人后距离反而变远、明明能打到却出不了杀）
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
  for (let i = 0; i < (max || 700); i++) {
    const st0 = g.getState(pid);
    if (st0.gameOver) return st0;
    const p = (st0.pending && st0.pending.pid != null) ? st0.pending.pid : st0.current;
    if (p === pid && st0.pending && (st0.pending.type === 'play' || st0.pending.type === 'response' && false)) return st0;
    const st = g.getState(p);
    let a = AI.aiDecide(st, p, 2);
    if (!a) a = { type: 'pass', pid: p };
    if (a.pid == null) a.pid = p;
    try { g.step(a); } catch (e) { return g.getState(pid); }
  }
  return g.getState(pid);
}

// ---------- 1) clearLimits / 每回合限一次 ----------
console.log('== 1. PER_TURN 限次跨回合清零 ==');
{
  const g = Core.newGame({ mode: 'duel', humanHeroId: 's1_mayor', seed: 7 });
  const LIM = Core.LIMIT || { PER_TURN: 'PER_TURN', PER_GAME: 'PER_GAME', PER_PHASE: 'PER_PHASE' };
  const sid = 'skill_gelun_chengzhen';
  g.api.consumeLimit(0, sid, LIM.PER_TURN || 'PER_TURN');
  const keysAfterUse = Object.keys(g.raw.players[0].limits);
  ok(keysAfterUse.some(k => /PER_TURN$/.test(k)) && keysAfterUse.some(k => /PER_TURN:used$/.test(k)),
    '使用后写入 PER_TURN 与 :used 计数', JSON.stringify(g.raw.players[0].limits));
  g.api.clearLimits(0, [LIM.PER_TURN || 'PER_TURN']);
  ok(Object.keys(g.raw.players[0].limits).filter(k => k.indexOf(sid) >= 0).length === 0,
    'clearLimits(PER_TURN) 同时清除主键与 :used 计数', JSON.stringify(g.raw.players[0].limits));

  // 实战：真实回合流转后，同一技能在下个自己出牌阶段重新可用
  const g2 = Core.newGame({ mode: 'duel', humanHeroId: 's1_mayor', seed: 7 });
  let s = driveToSeatPlay(g2, 0, 500);
  const skills1 = ((s.legal || []).filter(a => a.type === 'skill')).map(a => a.skillId);
  ok(skills1.indexOf(sid) >= 0, '首回合该限次技能可用', skills1.join(','));
  if (skills1.indexOf(sid) >= 0) {
    g2.step({ pid: 0, type: 'skill', skillId: sid, targets: [1] });
    for (let i = 0; i < 14 && g2.getState(0).pending && g2.getState(0).pending.pid === 0; i++) {
      const pp = g2.getState(0).pending;
      if (pp.type === 'choose') g2.step({ pid: 0, type: 'choose', option: (pp.options && pp.options[0]) || 'yes' });
      else if (pp.type === 'target') g2.step({ pid: 0, type: 'chooseTargets', targets: [1] });
      else g2.step({ pid: 0, type: 'pass' });
    }
    ok(Object.keys(g2.raw.players[0].limits).some(k => k.indexOf(sid) >= 0 && /:used$/.test(k)),
      '发动后本回合进入限次', JSON.stringify(g2.raw.players[0].limits));
    // 推进到下一个自己的出牌阶段
    let nextPlay = null;
    for (let i = 0; i < 700; i++) {
      const st0 = g2.getState(0);
      if (st0.gameOver) break;
      const p = (st0.pending && st0.pending.pid != null) ? st0.pending.pid : st0.current;
      if (p === 0 && st0.pending && st0.pending.type === 'play' &&
          (g2.raw.flags.turnCount[0] || 0) >= 2) { nextPlay = st0; break; }
      const st = g2.getState(p);
      let a = AI.aiDecide(st, p, 2);
      if (!a) a = { type: 'pass', pid: p };
      if (a.pid == null) a.pid = p;
      try { g2.step(a); } catch (e) { break; }
    }
    if (nextPlay) {
      const skills2 = ((nextPlay.legal || []).filter(a => a.type === 'skill')).map(a => a.skillId);
      const lim2 = g2.raw.players[0].limits || {};
      ok(Object.keys(lim2).filter(k => k.indexOf(sid) >= 0).length === 0 && skills2.indexOf(sid) >= 0,
        '下个自己回合限次已清零且技能重新可用', 'skills=' + skills2.join(',') + ' limits=' + JSON.stringify(lim2));
    } else {
      ok(false, '下个自己回合限次已清零且技能重新可用', '对局未到达第二个自己回合（可能已终局）');
    }
  }
}

// ---------- 2) 禁牌标记按时长过期 ----------
console.log('== 2. 禁杀标记按时长过期 ==');
{
  const g = Core.newGame({ mode: 'duel', humanHeroId: 's1_mayor', seed: 3 });
  driveToSeatPlay(g, 0, 500);
  const tc0 = g.raw.flags.turnCount[0] || 0;
  g.raw.flags.banUse = g.raw.flags.banUse || {};
  g.raw.flags.banUse[0] = g.raw.flags.banUse[0] || {};
  g.raw.flags.banUse[0].SA_STRIKE_01 = true;
  g.raw.flags.banUseMeta = g.raw.flags.banUseMeta || {};
  g.raw.flags.banUseMeta[0] = g.raw.flags.banUseMeta[0] || {};
  // 模拟“下回合不能出杀”由对手施加：被禁者当前回合计数 tc0，下个自己回合(tc0+1)仍禁，再下一个(tc0+2)解除
  g.raw.flags.banUseMeta[0].SA_STRIKE_01 = { dur: 'NEXT_TURN', targetTurn: tc0 };

  let sawNext = false, stillBannedNext = false, clearedFollowing = false;
  for (let i = 0; i < 1200; i++) {
    const st0 = g.getState(0);
    if (st0.gameOver) break;
    const p = (st0.pending && st0.pending.pid != null) ? st0.pending.pid : st0.current;
    if (p === 0 && st0.pending && st0.pending.type === 'play') {
      const tc = g.raw.flags.turnCount[0] || 0;
      const banned = !!(g.raw.flags.banUse[0] && g.raw.flags.banUse[0].SA_STRIKE_01);
      if (tc === tc0 + 1) { sawNext = true; stillBannedNext = banned; }
      if (tc >= tc0 + 2) { clearedFollowing = !banned; break; }
    }
    const st = g.getState(p);
    let a = AI.aiDecide(st, p, 2);
    if (!a) a = { type: 'pass', pid: p };
    if (a.pid == null) a.pid = p;
    try { g.step(a); } catch (e) { break; }
  }
  ok(sawNext && stillBannedNext, 'NEXT_TURN：下个自己回合内仍禁用', 'sawNext=' + sawNext + ' banned=' + stillBannedNext);
  ok(clearedFollowing, 'NEXT_TURN：再过一回合自动解除禁杀');
}
{
  const g = Core.newGame({ mode: 'duel', humanHeroId: 's1_mayor', seed: 5 });
  driveToSeatPlay(g, 0, 500);
  g.raw.flags.banUse = g.raw.flags.banUse || {};
  g.raw.flags.banUse[0] = g.raw.flags.banUse[0] || {};
  g.raw.flags.banUse[0].SA_STRIKE_01 = true;
  g.raw.flags.banUseMeta = g.raw.flags.banUseMeta || {};
  g.raw.flags.banUseMeta[0] = g.raw.flags.banUseMeta[0] || {};
  g.raw.flags.banUseMeta[0].SA_STRIKE_01 = { dur: 'THIS_TURN', serial: g.raw.flags.turnSerial || 0 };
  const tcStart = g.raw.flags.turnCount[0] || 0;
  let cleared = false;
  for (let i = 0; i < 1200; i++) {
    const st0 = g.getState(0);
    if (st0.gameOver) break;
    const p = (st0.pending && st0.pending.pid != null) ? st0.pending.pid : st0.current;
    if (p === 0 && st0.pending && st0.pending.type === 'play' && (g.raw.flags.turnCount[0] || 0) > tcStart) {
      cleared = !(g.raw.flags.banUse[0] && g.raw.flags.banUse[0].SA_STRIKE_01);
      break;
    }
    const st = g.getState(p);
    let a = AI.aiDecide(st, p, 2);
    if (!a) a = { type: 'pass', pid: p };
    if (a.pid == null) a.pid = p;
    try { g.step(a); } catch (e) { break; }
  }
  ok(cleared, 'THIS_TURN：到下一个回合开始即解除禁杀');
}

// ---------- 3) 阵亡座位不计入距离 ----------
console.log('== 3. 阵亡座位不计入距离 ==');
{
  const g = Core.newGame({ mode: 'identity5', seed: 11 });
  const d0 = g.api.distance(0, 2);
  const d0s = g.api.seatDistance(0, 2);
  ok(d0 === 2 && d0s === 2, '5 人局全存活时 0→2 距离为 2', 'distance=' + d0 + ' seat=' + d0s);
  g.raw.players[1].dead = true;
  g.api.invalidateDistance();
  const d1 = g.api.distance(0, 2);
  ok(d1 === 1, '座位 1 阵亡后 0→2 距离缩短为 1（能正常出杀）', 'distance=' + d1);
  const dBack = g.api.distance(2, 0);
  ok(dBack === 1, '反向 2→0 同样按存活人数计算为 1', 'distance=' + dBack);
}

console.log('\nSUMMARY: PASS=' + pass + ' FAIL=' + fail);
if (fail) process.exit(1);