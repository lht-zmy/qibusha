// 七步杀 v1.0.23：区域唯一性 + 长局/无限连打卡死回归
// 1) 延时锦囊使用后只能存在于判定区，不能同时进弃牌堆；星辰坠落判定失败移动时也不能在弃牌堆留副本
// 2) 卡黄 + 古灵精怪枪：牌杀合成开火不增加普通开火计数，普通开火仍受每回合 1 次限制
// 3) 万局试玩中定位到的 seed=910056 长局在合理步数内正常终局（不无限刷 __oddgun_、不空转）
const assert = require('assert');
const Core = require('../src/js/engine/core.js');
const Veteran = require('../tools/veteran-ai.js');

let pass = 0, fail = 0;
function ok(name, cond, extra) {
  if (cond) { pass++; console.log('  [PASS] ' + name + (extra ? ' — ' + extra : '')); }
  else { fail++; console.log('  [FAIL] ' + name + (extra ? ' — ' + extra : '')); }
}

console.log('A. 延时锦囊区域唯一性');
{
  const g = Core.newGame({ mode: 'duel', seed: 7 });
  const raw = g.raw;
  const p = raw.players[0];
  const tmpl = Core.Data.cards.find(c => c.sub_type === 'trick_delayed');
  assert(tmpl, '存在延时锦囊模板');
  const card = Object.assign({}, tmpl, { card_id: 'TEST_DELAY_01', uid: 'TEST_DELAY_01', markers: {} });
  p.hand = [card];
  raw.pending = { type: 'play', pid: 0 };
  raw.phase = 'play';
  raw.current = 0;
  const before = raw.discard.length;
  g.step({ type: 'play', pid: 0, cardUid: 'TEST_DELAY_01', targets: [1] });
  const inJudge = raw.players.some(pl => pl.judge.some(c => c.card_id === 'TEST_DELAY_01'));
  const inDiscard = raw.discard.some(c => c.card_id === 'TEST_DELAY_01');
  ok('延时锦囊进入判定区', inJudge);
  ok('延时锦囊没有同时留在弃牌堆', !inDiscard);
  ok('延时锦囊未额外增加弃牌数量', raw.discard.length === before, 'discard ' + before + '→' + raw.discard.length);
}

console.log('B. 星辰坠落判定失败移动时不复制牌');
{
  const g = Core.newGame({ mode: 'identity5', seed: 21 });
  const raw = g.raw;
  const star = Core.Data.cardById['SA_STARFALL_01'];
  const card = Object.assign({}, star, { card_id: 'TEST_STAR_01', uid: 'TEST_STAR_01', markers: {} });
  raw.players[0].judge = [card];
  raw.current = 0;
  raw.phase = 'judge';
  raw.judgeQueue = [];
  // 把牌堆顶换成非黑桃 2~9（红桃 A），让星辰坠落判定失败并向下一家移动
  const miss = Core.Data.cards.find(c => c.suit === 'heart' && c.rank === 1);
  raw.deck.push(Object.assign({}, miss, { card_id: 'TEST_MISS_01', uid: 'TEST_MISS_01', markers: {} }));
  g.step({ type: 'pass', pid: 0 });
  const judgeCopies = raw.players.reduce((n, pl) => n + pl.judge.filter(c => c.card_id === 'TEST_STAR_01').length, 0);
  const discardCopies = raw.discard.filter(c => c.card_id === 'TEST_STAR_01').length;
  ok('星辰坠落只保留 1 份实例', judgeCopies === 1, 'judge=' + judgeCopies);
  ok('星辰坠落移动后弃牌堆无重复副本', discardCopies === 0, 'discard=' + discardCopies);
}

console.log('C. 卡黄·牌杀 + 古灵精怪枪不会无限连打');
{
  const seq = [];
  for (let n = 0; n < 80; n++) {
    // 直接构造一个进入出牌阶段的卡黄对局：用 5 人局 + 指定英雄，跑若干步统计同一回合内开火次数
    const g = Core.newGame({ mode: 'identity5', seed: 500 + n, heroIds: ['s5_conjurer', 's5_designer', 's6_astronaut', 's6_mechanic', 's6_quantum'] });
    const mem = Veteran.createMemory(500 + n);
    mem.lordSeat = 1;
    g.on('ruleLog', p => Veteran.observe(mem, p.event || '', p.data || {}));
    let steps = 0, maxStrikeSameTurn = 0, turnStrikes = 0;
    g.on('ruleLog', p => {
      if (p.event === 'TURN_START') turnStrikes = 0;
      if (p.event === 'USE_CARD' && p.data && p.data.src === 0 && /STRIKE/.test(String(p.data.card_id || p.data.extra || ''))) {
        turnStrikes++;
        if (turnStrikes > maxStrikeSameTurn) maxStrikeSameTurn = turnStrikes;
      }
    });
    while (!g.raw.gameOver && steps < 1500) {
      const st0 = g.getState();
      const pid = st0.pending ? st0.pending.pid : st0.current;
      const st = g.getState(pid);
      g.step(Veteran.decide(st, pid, mem));
      steps++;
    }
    const maxStrike = Math.max(0, ...Object.values(g.raw.flags.strikeUsed || { 0: 0 }));
    seq.push({ n, steps, over: g.raw.gameOver, maxStrike, maxStrikeSameTurn });
  }
  // 同一回合多次普通开火只能来自武器（如加特林 unlimited_strike），上限按手牌+摸牌合理区间 12；
  // 修复前威客【小发明】在牌手自己回合每出一张牌都摸牌，可把单回合开火推到 9~10 次且长局不终局。
  const bad = seq.filter(x => !x.over || x.maxStrikeSameTurn > 12);
  ok('80 局卡黄样本均在 1500 步内终局且单回合开火次数合理', bad.length === 0, bad.length ? JSON.stringify(bad.slice(0, 3)) : 'all finished, maxSameTurn=' + Math.max(...seq.map(x => x.maxStrikeSameTurn)));
}

console.log('E. outside_turn 条件按牌手而非技能拥有者判定（威客【小发明】）');
{
  const g = Core.newGame({ mode: 'identity5', seed: 515, heroIds: ['s5_conjurer', 's5_designer', 's6_astronaut', 's6_mechanic', 's6_quantum'] });
  const mem = Veteran.createMemory(515);
  mem.lordSeat = 1;
  let dev = 0, badDev = 0, steps = 0;
  g.on('ruleLog', (p, gg) => {
    if (p.event === 'PLACE_MARKER' && p.data && p.data.extra === 'DEVICE') {
      dev++;
      if (gg.current === p.data.dst) badDev++;
    }
    Veteran.observe(mem, p.event || '', p.data || {});
  });
  while (!g.raw.gameOver && steps < 800) {
    const st0 = g.getState();
    const pid = st0.pending ? st0.pending.pid : st0.current;
    const st = g.getState(pid);
    g.step(Veteran.decide(st, pid, mem));
    steps++;
  }
  ok('威客的“装置”只在牌手回合外打出的牌上记录', badDev === 0 && dev > 0, 'device=' + dev + ' bad=' + badDev);
  ok('威客样本在合理步数内终局', g.raw.gameOver && steps < 800, 'steps=' + steps + ' round=' + g.raw.round);
}

console.log('D. 万局定位长局 seed=910056 正常终局');
{
  const g = Core.newGame({ mode: 'identity5', seed: 910056, heroIds: ['s5_conjurer', 's5_designer', 's6_astronaut', 's6_mechanic', 's6_quantum'] });
  const mem = Veteran.createMemory(910056);
  mem.lordSeat = 1;
  g.on('ruleLog', p => Veteran.observe(mem, p.event || '', p.data || {}));
  let steps = 0;
  while (!g.raw.gameOver && steps < 3000) {
    const st0 = g.getState();
    const pid = st0.pending ? st0.pending.pid : st0.current;
    const st = g.getState(pid);
    g.step(Veteran.decide(st, pid, mem));
    steps++;
  }
  ok('seed=910056 在 3000 步内终局', g.raw.gameOver, 'steps=' + steps + ' round=' + g.raw.round);
  const maxStrike = Math.max(0, ...Object.values(g.raw.flags.strikeUsed || { 0: 0 }));
  ok('seed=910056 不存在无限开火计数', maxStrike <= 2, 'maxStrike=' + maxStrike);
}

console.log('F. 手牌存在同 card_id 复制牌时，丈八蛇矛/古灵精怪枪仍可两张转化开火（不卡死）');
{
  const heroIds = ['s1_cowboy', 's1_goldminer', 's1_sheriff', 's2_builder', 's2_shaman', 's3_bishop', 's3_monk', 's5_designer'];
  const g = Core.newGame({ mode: 'identity8', seed: 5912665, heroIds });
  const mem = Veteran.createMemory(5912665);
  mem.lordSeat = 7;
  g.on('ruleLog', p => Veteran.observe(mem, p.event || '', p.data || {}));
  let steps = 0;
  while (!g.raw.gameOver && steps < 1500) {
    const st0 = g.getState();
    const pid = st0.pending ? st0.pending.pid : st0.current;
    g.step(Veteran.decide(g.getState(pid), pid, mem));
    steps++;
  }
  ok('identity8 seed=5912665 复制牌转化样本在 1500 步内终局', g.raw.gameOver, 'steps=' + steps + ' round=' + g.raw.round + ' winner=' + g.raw.winnerFaction);
}

console.log('\nSUMMARY: PASS=' + pass + ' FAIL=' + fail);
process.exit(fail ? 1 : 0);