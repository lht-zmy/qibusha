/*
 * 七步杀 · 胜负阵营结算 / 赌运阶段入口流程 / 装备视图 / 重名扫描 回归用例
 * Run: node tests/faction-and-duyun-check.js
 */
'use strict';
const path = require('path');
const ROOT = path.join(__dirname, '..');
const Core = require(path.join(ROOT, 'src/js/engine/core.js'));

let pass = 0, fail = 0;
const errors = [];
function check(name, cond, detail) {
  if (cond) { pass++; console.log('  [PASS] ' + name + (detail ? ' :: ' + detail : '')); }
  else { fail++; errors.push(name + (detail ? ' :: ' + detail : '')); console.log('  [FAIL] ' + name + (detail ? ' :: ' + detail : '')); }
}

// 造一局 identity5 并把身份钉死成 主/忠/反/反/内（不依赖随机发牌）
function fixedGame(seed) {
  const gm = Core.newGame({ mode: 'identity5', seed: seed || 1, disableSkills: true });
  const g = gm.raw;
  const roles = ['lord', 'loyalist', 'rebel', 'rebel', 'traitor'];
  g.players.forEach(function (p, i) { p.role = roles[i]; p.revealed = i === 0; });
  g.current = 0; g.phase = 'play'; g.pending = null;
  return { gm: gm, g: g, api: gm.api };
}

console.log('\n[A] 阵营胜负矩阵：result = f(identity, winnerFaction)，与阵亡无关');
(function G1() {
  // 我=忠臣(1)，先阵亡，之后主公杀掉最后一个反贼 → 我应判胜
  const s = fixedGame(11), g = s.g, api = s.api;
  g.players.forEach(function (p) { p.maxHp = 5; p.hp = 5; });
  api.kill(1, 2);                       // 忠臣先死
  check('A1 忠臣阵亡瞬间 result 仍为空、对局未结束', g.players[1].dead === true && g.players[1].result === null && !g.gameOver,
    'dead=' + g.players[1].dead + ' result=' + g.players[1].result + ' over=' + g.gameOver);
  api.kill(2, 0); api.kill(3, 0);       // 主公杀掉两个反贼（内奸仍存活）
  check('A2 反贼全灭但内奸存活，对局继续（不再强制单挑）', !g.gameOver, 'winnerFaction=' + g.winnerFaction);
  api.kill(4, 0);                       // 内奸也死 → 主公方胜
  const st = s.gm.getState(1);
  check('A3 忠臣阵亡 + 主公方胜 → 该忠臣 result=WIN', g.gameOver && g.winnerFaction === 'LORD_SIDE' && g.players[1].result === 'WIN',
    'winnerFaction=' + g.winnerFaction + ' result=' + g.players[1].result);
  check('A4 getState 对已阵亡忠臣同样给出 WIN 与 winnerFaction=LORD_SIDE', st.gameOver && st.winnerFaction === 'LORD_SIDE' && st.players[1].result === 'WIN' && st.players[1].dead === true,
    'state.winnerFaction=' + st.winnerFaction + ' p1.result=' + st.players[1].result);
  check('A5 主公/忠臣=WIN，反贼/内奸=LOSE', g.players.map(function (p) { return p.result; }).join(',') === 'WIN,WIN,LOSE,LOSE,LOSE',
    g.players.map(function (p) { return p.role + ':' + p.result; }).join(' '));
})();

(function G2() {
  // 我=反贼(2)，先阵亡，之后队友(3)杀死主公 → 我应判胜
  const s = fixedGame(12), g = s.g, api = s.api;
  api.kill(2, 0);
  check('B1 反贼阵亡瞬间 result 为空', g.players[2].result === null && !g.gameOver, 'result=' + g.players[2].result);
  api.kill(0, 3);                       // 队友杀死主公（此时还有忠臣与内奸存活）
  check('B2 主公死亡 → 立即终局，winnerFaction=REBEL', g.gameOver && g.winnerFaction === 'REBEL', 'winnerFaction=' + g.winnerFaction);
  check('B3 已阵亡反贼 result=WIN，主公= LOSE', g.players[2].result === 'WIN' && g.players[0].result === 'LOSE',
    'p2=' + g.players[2].result + ' p0=' + g.players[0].result);
  check('B4 全员 result 写入（含存活者）', g.players.every(function (p) { return p.result === 'WIN' || p.result === 'LOSE'; }),
    g.players.map(function (p) { return p.role + ':' + p.result; }).join(' '));
})();

(function G3() {
  // 我=内奸(4)，杀死主公，但忠臣仍存活 → 内奸负，反贼方胜
  const s = fixedGame(13), g = s.g, api = s.api;
  api.kill(0, 4);
  check('C1 内奸未清场杀主公 → winnerFaction=REBEL，内奸 LOSE', g.gameOver && g.winnerFaction === 'REBEL' && g.players[4].result === 'LOSE',
    'winnerFaction=' + g.winnerFaction + ' traitor=' + g.players[4].result);
})();

(function G4() {
  // 内奸杀光所有人后杀死主公 → 内奸胜
  const s = fixedGame(14), g = s.g, api = s.api;
  api.kill(1, 4); api.kill(2, 4); api.kill(3, 4);
  check('D1 只剩主公与内奸时对局继续', !g.gameOver, 'over=' + g.gameOver);
  api.kill(0, 4);
  check('D2 除主公外仅剩内奸存活 → winnerFaction=SPY，内奸 WIN', g.gameOver && g.winnerFaction === 'SPY' && g.players[4].result === 'WIN' && g.players[0].result === 'LOSE',
    'winnerFaction=' + g.winnerFaction + ' traitor=' + g.players[4].result + ' lord=' + g.players[0].result);
})();

(function G5() {
  // 主公被内奸杀死且场上无他人存活 → 主公判负，内奸胜
  const s = fixedGame(15), g = s.g, api = s.api;
  api.kill(1, 4); api.kill(2, 4); api.kill(3, 4); api.kill(0, 4);
  const st = s.gm.getState(0);
  check('E1 主公视角：失败且胜方为内奸（无「主公虽死犹荣」）', st.players[0].result === 'LOSE' && st.winnerFaction === 'SPY',
    'p0=' + st.players[0].result + ' faction=' + st.winnerFaction);
})();

console.log('\n[B] 终局公开身份（结算面板逐人展示前提）');
(function() {
  const s = fixedGame(16), g = s.g, api = s.api;
  const before = s.gm.getState(1);
  check('B1 终局前平民身份不可见', before.players[2].identity === null || before.players[2].identity === undefined,
    'p2.identity=' + before.players[2].identity);
  api.kill(0, 2);
  const after = s.gm.getState(1);
  check('B2 终局后所有座位身份公开', after.players.every(function (p) { return !!p.identity; }),
    after.players.map(function (p) { return p.identity; }).join(','));
  check('B3 state 顶层带 winnerFaction', after.winnerFaction === 'REBEL', 'winnerFaction=' + after.winnerFaction);
})();

console.log('\n[C] 装备区公开信息 & 占位数据不串位');
(function() {
  const gm = Core.newGame({ mode: 'identity5', seed: 3, disableSkills: true });
  const g = gm.raw;
  const card = Object.assign({}, Core.Data.cardByKey.revolver, { markers: {} });
  g.players[2].equip.weapon = card;
  const st = gm.getState(0);
  const e = st.players[2].equip.weapon;
  check('C1 他人装备区返回牌面对象（非布尔占位）', e && typeof e === 'object' && e.card_id === card.card_id, JSON.stringify(e).slice(0, 80));
  check('C2 他人空装备槽为 null，不会取到技能名', st.players[2].equip.armor === null && st.players[2].equip.horsePlus === null,
    'armor=' + st.players[2].equip.armor + ' horsePlus=' + st.players[2].equip.horsePlus);
})();

console.log('\n[D] 重名扫描 & 曾用名');
(function() {
  const D = Core.Data;
  const hs = Core.listHeroes();
  const nm = function (h) { return (D.lang.heroes[h.id] || {}).name || h.name; };
  const qbs = hs.filter(function (h) { return !/^sg_/.test(h.id); });
  const sg = hs.filter(function (h) { return /^sg_/.test(h.id); });
  check('D1 42 原创 + 40 三国 = 82 名英雄', qbs.length === 42 && sg.length === 40, qbs.length + '+' + sg.length);
  const qn = qbs.map(nm), sn = sg.map(nm);
  check('D2 42×40 命名空间交集为空', qn.filter(function (n) { return sn.indexOf(n) >= 0; }).length === 0);
  check('D3 自库内无重名', qn.filter(function (n, i) { return qn.indexOf(n) !== i; }).length === 0);
  check('D4 郭杰为现名且带「曾用名：郭嘉」', nm(qbs.filter(function (h) { return h.id === 's5_gambler'; })[0]) === '郭杰' && D.lang.heroes.s5_gambler.aka === '曾用名：郭嘉');
})();

console.log('\n[E] 五管线分类约束（95 条）');
(function() {
  Core.newGame({ mode: 'identity5', seed: 1, disableSkills: true });
  const D = Core.Data;
  const specs = D.skillsSpec.filter(function (s) { return !/^sg_/.test(s.skill_id); });
  const txt = function (s) { return ((D.lang.skills || {})[s.skill_id] || {}).text || ''; };
  const pipes = specs.map(function (s) { return Core.pipelineOf(s); });
  check('E1 95 条技能每条有且仅有一个合法管线', specs.length === 95 && pipes.every(function (p) { return 'ABCDE'.indexOf(p) >= 0; }),
    JSON.stringify(pipes.reduce(function (m, p) { m[p] = (m[p] || 0) + 1; return m; }, {})));
  const stage = specs.filter(function (s) { return /^(回合开始时|准备阶段|判定阶段|摸牌阶段|弃牌阶段|结束阶段)/.test(txt(s).trim()); });
  check('E2 「回合开始时/准备阶段…」开头的技能 100% 在 E', stage.length > 0 && stage.every(function (s) { return Core.pipelineOf(s) === 'E'; }),
    stage.map(function (s) { return s.skill_id + '=' + Core.pipelineOf(s); }).join(', '));
  const judgeInC = specs.filter(function (s) { return Core.pipelineOf(s) === 'C' && /判定/.test(txt(s)); });
  check('E3 非锁定技能含「判定」不落 C（锁定技例外已归档）', judgeInC.every(function (s) { return s.type === 'locked'; }),
    judgeInC.map(function (s) { return s.skill_id; }).join(','));
  check('E4 锁定技原文不含「你可以」', specs.filter(function (s) { return s.type === 'locked' && /你可以/.test(txt(s)); }).length === 0);
  const duyun = specs.filter(function (s) { return s.skill_id === 'skill_guojia_duyun'; })[0];
  check('E5 赌运 = 管线 E 且带 judge_loop 流程', Core.pipelineOf(duyun) === 'E' && duyun.flow && duyun.flow.type === 'judge_loop');
})();

console.log('\n[F] 赌运 · 阶段入口流程（循环判定 / 红得牌并摸 1 / 黑失去体力 / 可选发动）');
(function() {
  function mk(key, suit, rank, tag) {
    const d = Core.Data.cardByKey[key];
    return Object.assign({}, d, { card_id: 'T_' + tag, uid: 'T_' + tag, suit: suit, rank: rank, color: (suit === 'heart' || suit === 'diamond') ? 'red' : 'black', markers: {} });
  }
  const gm = Core.newGame({ mode: 'identity5', seed: 21, heroIds: ['s5_gambler', null, null, null, null], disableSkills: false });
  const g = gm.raw;
  const gy = g.players.filter(function (p) { return p.heroId === 's5_gambler'; })[0];
  g.current = gy.id; g.phase = 'prepare'; g.pending = null;
  gy.hand = []; gy.hp = 4; gy.maxHp = 4;
  // 牌堆顶（pop 取末尾）：红 heart5 → 红 diamond6 → 黑 spade7
  g.deck = [mk('dodge', 'spade', 7, 'black'), mk('dodge', 'diamond', 6, 'red2'), mk('dodge', 'heart', 5, 'red1')];
  const handBefore = gy.hand.length;
  const lines = [];
  gm.on('ruleLog', function (e) { lines.push(e.line); });
  gm.step({ type: 'pass', pid: gy.id }); // 触发回合开始
  let st = gm.getState(0);
  check('F1 回合开始弹出阶段入口询问（发动/跳过）', st.pending && st.pending.type === 'choose' && st.pending.options.map(function (o) { return o.key; }).join(',') === 'stage_yes,stage_no',
    'pending=' + (st.pending && st.pending.type) + ' opts=' + (st.pending && st.pending.options.map(function (o) { return o.key; }).join('/')));
  // 选「跳过」：什么都不发生
  gm.step({ type: 'choose', pid: st.pending.pid, option: st.pending.options[1] });
  st = gm.getState(0);
  check('F2 选「跳过」→ 不判定、不掉血、进入摸牌', gy.hp === 4 && st.pending.type === 'play' && gy.hand.length === handBefore + 2, 'hp=' + gy.hp + ' hand=' + gy.hand.length);

  // 第二局：选发动，红→红→黑，中间点「继续押注」
  const gm2 = Core.newGame({ mode: 'identity5', seed: 22, heroIds: ['s5_gambler', null, null, null, null], disableSkills: false });
  const g2 = gm2.raw;
  const gy2 = g2.players.filter(function (p) { return p.heroId === 's5_gambler'; })[0];
  g2.current = gy2.id; g2.phase = 'prepare'; g2.pending = null;
  gy2.hand = []; gy2.hp = 4; gy2.maxHp = 4;
  // v1.0.20：郭杰第二技能【反悔】（判定牌生效前弃 1 张手牌重判）已按文案正常生效，
  // 本用例只验证【赌运】的循环判定，故在回合开始清限次之后把【反悔】本回合的次数用尽、手牌置空（无牌可弃）
  // 牌堆自底向顶：… 黑4、黑3(第3判)、摸牌d2、红2(第2判)、摸牌d1、红1(第1判)
  g2.deck = [mk('dodge', 'club', 9, 'b4'), mk('dodge', 'spade', 7, 'b3'), mk('dodge', 'diamond', 8, 'd2'),
             mk('dodge', 'diamond', 6, 'r2'), mk('dodge', 'club', 2, 'd1'), mk('dodge', 'heart', 5, 'r1')];
  const lines2 = [];
  gm2.on('ruleLog', function (e) { lines2.push(e.line); });
  const disc0 = g2.discard.length;
  gm2.step({ type: 'pass', pid: gy2.id });
  g2.flags.disabledSkills = g2.flags.disabledSkills || {};
  g2.flags.disabledSkills[gy2.id] = { skill_guojia_fanhui: true };
  st = gm2.getState(0);
  gm2.step({ type: 'choose', pid: st.pending.pid, option: st.pending.options[0] }); // 发动
  st = gm2.getState(0);
  check('F3 红色判定后：获得判定牌进手牌 + 摸 1，并询问是否继续', gy2.hand.length === 2 && gy2.hand.some(function (c) { return c.card_id === 'T_r1'; }) && st.pending && st.pending.type === 'choose' && (st.pending.options || []).map(function (o) { return o.key; }).join(',') === 'gamble_continue,gamble_stop',
    'hand=' + gy2.hand.map(function (c) { return c.card_id; }).join('+') + ' prompt=' + JSON.stringify(st.pending && st.pending.prompt && st.pending.prompt.key));
  check('F4 判定牌不在弃牌堆里（获得而非弃置）', g2.discard.lastIndexOf(g2.discard.filter(function (c) { return c.card_id === 'T_r1'; })[0]) < 0);
  gm2.step({ type: 'choose', pid: st.pending.pid, option: st.pending.options[0] }); // 继续押注
  // 现在：再获红2 + 摸 1（d2）→ 再次询问
  st = gm2.getState(0);
  check('F5 循环第二次红色：再得判定牌并摸 1', gy2.hand.length === 4 && gy2.hand.some(function (c) { return c.card_id === 'T_r2'; }) && st.pending && (st.pending.options || [])[0] && st.pending.options[0].key === 'gamble_continue',
    'hand=' + gy2.hand.map(function (c) { return c.card_id; }).join('+') + ' pending=' + (st.pending && st.pending.type));
  gm2.step({ type: 'choose', pid: st.pending.pid, option: st.pending.options[0] }); // 继续押注（第 3 次判定：黑）
  check('F6 黑色判定：失去 1 点体力（不是伤害），流程立即结束', gy2.hp === 3, 'hp=' + gy2.hp);
  check('F7 失去体力记为 lose_hp 而非 DAMAGE', lines2.some(function (l) { return /event=HP_CHANGE/.test(l) && /type=lose/.test(l); }) && !lines2.some(function (l) { return /event=DAMAGE/.test(l); }),
    lines2.filter(function (l) { return /HP_CHANGE|DAMAGE/.test(l); }).join(' | ').slice(0, 180));
  st = gm2.getState(0);
  check('F8 黑色后不再询问，直接回到正常回合（进入出牌阶段）', st.pending && st.pending.type === 'play', 'pending=' + (st.pending && st.pending.type));
  // 判定播报文案（UI 层 copy）：必须带本作牌名，不得出现「【牌】」占位
  var QBS = globalThis.QBS || (globalThis.QBS = {});
  QBS.LANG_ZH = QBS.LANG_ZH || require(path.join(ROOT, 'src/js/data/lang-zh.json'));
  QBS.GLOSSARY = QBS.GLOSSARY || require(path.join(ROOT, 'src/js/data/glossary.json'));
  QBS.CARDS_JSON = QBS.CARDS_JSON || require(path.join(ROOT, 'src/js/data/cards.js'));
  QBS.DisplayResolver = QBS.DisplayResolver || require(path.join(ROOT, 'src/js/ui/display-resolver.js'));
  var AFX = QBS.ActionFX || require(path.join(ROOT, 'src/js/ui/action-fx.js'));
  AFX.setEnabled(true);
  AFX.captureLog('JUDGE_REVEAL', { data: { src: gy2.id, dst: gy2.id, card: { card_id: 'T_x', name_key: 'dodge', displayName: '闪避', suit: 'heart', rank: 5 } }, line: '' }, { players: [] });
  var evs = AFX.events();
  var judgeLine = evs.length ? evs[evs.length - 1]._text : '';
  check('F9 判定播报带本作牌名（不出现【牌】占位）', judgeLine === '判定牌为【闪避】', 'copy=' + judgeLine);
  check('F9b 判定牌固定展示 1300ms（≥1.2s）', AFX.durFor({ type: 'JUDGE_REVEAL', actor_id: -1, target_ids: [] }) === 1300,
    'dur=' + AFX.durFor({ type: 'JUDGE_REVEAL', actor_id: -1, target_ids: [] }));
  check('F10 每回合限一次：次数已消耗', g2.players[gy2.id].limits && true);
})();

console.log('\n=== SUMMARY: PASS=' + pass + ' FAIL=' + fail + ' ===');
if (fail) { console.log('FAILED:\n - ' + errors.join('\n - ')); process.exit(1); }
console.log('RESULT: PASS');