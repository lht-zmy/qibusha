/* engineering-lead 自测文件，仅此文件由工程侧写入 tests/ */
const path = require('path');
const Core = require(path.join(__dirname, '..', 'src', 'js', 'engine', 'core.js'));
const AI = require(path.join(__dirname, '..', 'src', 'js', 'ai', 'ai.js'));

let failures = 0;
const GAMES = Number(process.argv[2] || 100);
for (let seed = 1; seed <= GAMES; seed++) {
  const g = Core.newGame({ seed: seed * 7919 });
  let steps = 0;
  let previous = '';
  let repeat = 0;
  let over = false;
  try {
    while (steps < 6000) {
      const probe = g.getState(0);
      if (probe.gameOver) { over = true; break; }
      const pid = probe.pending ? probe.pending.pid : probe.current;
      const state = g.getState(pid);
      const action = AI.aiDecide(state, pid, (seed % 3) + 1);
      g.step(action);
      steps++;
      const s = g.getState(0);
      const key = [s.phase, s.current, s.pending && s.pending.type, s.pending && s.pending.pid,
        s.players.map(p => p.hp + ':' + (Array.isArray(p.hand) ? p.hand.length : p.hand)).join(',')].join('|');
      repeat = key === previous ? repeat + 1 : 0;
      previous = key;
      if (repeat > 80) throw new Error('疑似死循环：' + key);
    }
    if (!over) throw new Error('6000 步内未分出胜负');
  } catch (e) {
    failures++;
    console.error('FAIL seed=' + seed + ' step=' + steps + ' ' + e.message);
  }
  if (seed <= 3) console.log('seed=' + seed + ' steps=' + steps + ' winner=' + g.getState(0).winner);
}
console.log('smoke done: ' + (GAMES - failures) + '/' + GAMES + ' games ok');
process.exit(failures ? 1 : 0);
