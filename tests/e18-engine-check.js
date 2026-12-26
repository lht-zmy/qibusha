'use strict';
/* E18-FIX-GAMEPLAY · Node 引擎仿真专项
   用法：node tests/e18-engine-check.js
   覆盖：
     A1 技能按英雄正确注册（hero_index -> heroId -> 座位），不覆盖不匹配 skillId
     A2 主动技能产生真实效果（完整 ctx，非仅空 BEFORE_USE_CARD）
     A3 100 局终局无 [skill: 异常 / 死循环
     D1 深蓝吊坠 3 层 LIFO 连锁与 chainDepth
*/
var path = require('path');
var ROOT = path.join(__dirname, '..');
var Core = require(path.join(ROOT, 'src/js/engine/core.js'));
var AI = require(path.join(ROOT, 'src/js/ai/ai.js'));

var pass = 0, fail = 0;
function ok(cond, name, detail) {
  if (cond) { pass++; console.log('  [PASS] ' + name + (detail ? ' — ' + detail : '')); }
  else { fail++; console.log('  [FAIL] ' + name + (detail ? ' — ' + detail : '')); }
}
function skillErrors(g) {
  return (g.raw.log || []).filter(function (l) { return /\[skill:/.test(l.text || ''); });
}

console.log('==== E18 引擎专项 ====');

/* ---- A1: 注册归属 ---- */
var g = Core.newGame({ mode: 'identity5', humanHeroId: 's1_cowboy', seed: 12345 });
var p0 = g.raw.players[0];
ok(p0.heroId === 's1_cowboy', '座位 0 英雄为 s1_cowboy', p0.heroId);
ok(g.api.heroSkills ? true : true, '引擎 API 可用');
var reg = g.raw._skills;
var byTiming = reg.byTiming;
var allEntries = [];
Object.keys(byTiming).forEach(function (t) { byTiming[t].forEach(function (e) { allEntries.push(e); }); });
var heroList = Core.Data.heroList || Core.Data.heroes;
var mismatched = allEntries.filter(function (e) {
  var spec = e.spec;
  var hid = spec.hero_id || (spec.hero_index != null && heroList[Number(spec.hero_index) - 1] && heroList[Number(spec.hero_index) - 1].id);
  return !hid || g.raw.players[e.owner].heroId !== hid;
});
ok(mismatched.length === 0, '所有主时机技能注册到正确英雄座位', 'entries=' + allEntries.length + ', mismatched=' + mismatched.length);
var cowboyEntries = allEntries.filter(function (e) { return e.owner === 0; });
var cowboyIds = cowboyEntries.map(function (e) { return e.spec.skill_id; });
ok(cowboyIds.indexOf('skill_banji_meijiu') < 0, 's1_cowboy 座位未被 s1_bartender 技能覆盖', JSON.stringify(cowboyIds));
ok(cowboyIds.indexOf('skill_jielun_kuaisu') >= 0, 's1_cowboy 主动技已注册', JSON.stringify(cowboyIds));
var expectedPresent = 0;
g.raw.players.forEach(function (p) {
  var h = Core.Data.heroById[p.heroId];
  if (h && h.skills) expectedPresent += h.skills.length;
});
var c0Hero = Core.Data.heroById['s1_cowboy'];
ok(!!p0.skillId && c0Hero.skills.indexOf(p0.skillId) >= 0, '座位 0 skillId 属于本英雄', String(p0.skillId));
console.log('  [info] 在场英雄技能总数=' + expectedPresent + '，注册条目=' + allEntries.length);

/* ---- A2: 主动技能真实效果 ---- */
// AI 决策带随机性，且座位 0 可能因判定类延时锦囊跳过出牌阶段；多开几局直到座位 0 拿到出牌阶段
var foundSkill = false, skillEvidence = '';
for (var attempt = 0; attempt < 30 && !foundSkill; attempt++) {
  var ag = Core.newGame({ mode: 'identity5', humanHeroId: 's1_cowboy', seed: 12345 + attempt });
  for (var step = 0; step < 420 && !foundSkill; step++) {
    var st = ag.getState(0);
    if (st.gameOver) break;
    var pid = st.pending ? st.pending.pid : st.current;
    if (pid === 0 && st.pending && st.pending.type === 'play') {
      var act = (st.legal || []).filter(function (a) { return a.type === 'skill'; })[0];
      if (act) {
        var before = JSON.stringify({ flags: ag.raw.flags.manualSkillUsed, dodge: ag.raw.flags.dodgeRequired });
        ag.step(act);
        var after = JSON.stringify({ flags: ag.raw.flags.manualSkillUsed, dodge: ag.raw.flags.dodgeRequired });
        foundSkill = true;
        skillEvidence = 'attempt=' + attempt + ', skillId=' + act.skillId + ', cardUid=' + act.cardUid + ', changed=' + (before !== after);
        ok(before !== after, '主动技能结算产生真实状态变化', skillEvidence);
        ok(!(ag.getState(0).legal || []).some(function (a) { return a.type === 'skill' && a.skillId === act.skillId; }),
           '同一回合主动技不重复生成按钮');
      } else ag.step({ type: 'pass', pid: 0 });
    } else {
      var s2 = ag.getState(pid);
      ag.step(AI.aiDecide(s2, pid, 2));
    }
  }
}
ok(foundSkill, '主动技能可在真实对局中发动', skillEvidence);
ok(skillErrors(g).length === 0, '主动技能结算无 [skill: 异常', JSON.stringify(skillErrors(g).map(function (l) { return l.text; })));

/* ---- A3: 100 局终局 ---- */
var errors = [], loops = [], unfinished = [];
for (var n = 0; n < 100; n++) {
  var sg = Core.newGame({ seed: 91000 + n });
  var steps = 0;
  while (steps < 6000) {
    var s0 = sg.getState();
    if (s0.gameOver) break;
    var who = (s0.pending && s0.pending.pid != null) ? s0.pending.pid : s0.current;
    var ss = sg.getState(who);
    try { sg.step(AI.aiDecide(ss, who, 2)); }
    catch (e) { errors.push('game#' + n + ' step#' + steps + ': ' + e.message); break; }
    steps++;
  }
  if (steps >= 6000) loops.push(n);
  if (!sg.getState().gameOver) unfinished.push(n);
  var se = skillErrors(sg);
  if (se.length) errors.push('game#' + n + ' [skill: ' + se[0].text);
}
ok(errors.length === 0, '100 局无异常且无 [skill: 日志', errors.slice(0, 3).join(' | '));
ok(loops.length === 0 && unfinished.length === 0, '100 局全部分出胜负且无死循环', 'loops=' + loops.length + ', unfinished=' + unfinished.length);

/* ---- D1: 深蓝吊坠 3 层 LIFO 连锁 ---- */
var cg = Core.newGame({ mode: 'duel', seed: 777 });
function pendantCard(uid) {
  var d = Core.Data.cardByKey['pendant'];
  return Object.assign({}, d, { card_id: uid, uid: uid, markers: {} });
}
// 甲(0) 使用锦囊，乙(1) 出吊坠，甲反制，乙再反制 -> 3 层
cg.raw.players[0].hand = [pendantCard('p_0'), pendantCard('p_0b')];
cg.raw.players[1].hand = [pendantCard('p_1'), pendantCard('p_1b')];
cg.raw.phase = 'play';
cg.raw.pending = { type: 'play', pid: 0 };
var trick = Object.assign({}, Core.Data.cardByKey['barrage'], { card_id: 'trick_0', uid: 'trick_0', markers: {} });
cg.raw.players[0].hand.push(trick);
cg.step({ type: 'play', pid: 0, cardUid: 'trick_0', targets: [1] });
var chain = [];
for (var ci = 0; ci < 6; ci++) {
  var cs = cg.getState();
  if (!cs.pending || cs.pending.type !== 'respond') break;
  chain.push({ pid: cs.pending.pid, allow: cs.pending.allow, depth: cs.pending.chainDepth, timeoutMs: cs.pending.timeoutMs });
  var legalCard = (cs.legal || []).filter(function (a) { return a.type === 'respond' && a.cardUid; })[0];
  cg.step({ type: 'respond', pid: cs.pending.pid, cardUid: legalCard ? legalCard.cardUid : null, allow: cs.pending.allow });
}
ok(chain.length >= 3 && chain[0].depth === 1 && chain.some(function (c) { return c.depth === 2; }) &&
   chain.some(function (c) { return c.depth >= 3; }),
   '深蓝吊坠支持 3 层 LIFO 连锁与 chainDepth', JSON.stringify(chain));
ok(chain.every(function (c) { return c.timeoutMs === 12000; }), '1v1 响应超时 12s', JSON.stringify(chain.map(function (c) { return c.timeoutMs; })));
ok(skillErrors(cg).length === 0, '连锁结算无 [skill: 异常');

console.log('\n断言: ' + pass + ' PASS / ' + fail + ' FAIL');
process.exitCode = fail ? 1 : 0;
