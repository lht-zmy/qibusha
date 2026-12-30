// 七步杀 v1.0.23：把终版复核批（默认 v1023final，10000 局 5人/8人各 5000）的 AI 战绩合并进战绩回放 AI 列
// 个人真实战绩在 Ledger / localStorage，不受本文件影响
// 用法：node tools/update-ai-stats-v1023.js [batchTag=v1023final]
const fs = require('fs');
const path = require('path');
const ROOT = path.resolve(__dirname, '..');
const tag = process.argv[2] || 'v1023final';
const batch = JSON.parse(fs.readFileSync(path.join(ROOT, 'tests/results/veteran-playtest-' + tag + '.json'), 'utf8'));
const p = path.join(ROOT, 'src/js/data/ai-stats.json');
const cur = JSON.parse(fs.readFileSync(p, 'utf8'));
if (!batch.aiAgg || !batch.aiAgg.byMode) { console.error('该批次没有 aiAgg'); process.exit(1); }
const A = batch.aiAgg;
const round1 = (x, d = 1) => { const k = Math.pow(10, d); return Math.round(x * k) / k; };
const byMode = {};
let seatsAll = 0, scoreAll = 0, killsAll = 0, dmgAll = 0;
for (const m of ['identity5', 'identity8']) {
  const bm = A.byMode[m];
  if (!bm || !bm.games) continue;
  byMode[m] = {
    games: bm.games,
    avgRounds: round1(bm.rounds / bm.games),
    avgScore: round1(bm.score / Math.max(1, bm.seats)),
    avgKills: round1(bm.kills / Math.max(1, bm.seats)),
    avgDamage: round1(bm.damage / Math.max(1, bm.seats))
  };
  seatsAll += bm.seats; scoreAll += bm.score; killsAll += bm.kills; dmgAll += bm.damage;
}
const recent = (batch.recent || []).slice().sort((a, b) => (b.score || 0) - (a.score || 0)).slice(0, 40);
const recAvg = k => recent.length ? recent.reduce((s, r) => s + (Number(r[k]) || 0), 0) / recent.length : 0;
const failed = Object.values(batch.anomalies || {}).reduce((a, b) => a + b, 0);
const summary = {
  total: A.games,
  failed,
  byMode,
  avgRounds: round1(A.rounds / Math.max(1, A.games)),
  avgScore: round1(scoreAll / Math.max(1, seatsAll)),
  avgKills: round1(killsAll / Math.max(1, seatsAll)),
  avgDamage: round1(dmgAll / Math.max(1, seatsAll)),
  avgRescues: round1(recAvg('rescues')),
  avgDodges: round1(recAvg('dodges'))
};
const heroes = Object.values(A.heroMap).map(h => ({
  heroId: h.heroId, heroName: h.heroName, games: h.games, wins: h.wins,
  winRate: round1(100 * h.wins / Math.max(1, h.games)),
  avgKills: round1(h.kills / h.games), avgDamage: round1(h.damage / h.games),
  avgScore: round1(h.score / h.games), mvp: h.mvp
})).sort((a, b) => b.winRate - a.winRate || b.games - a.games);
const now = Date.now();
const dateStr = new Date(now + 8 * 3600 * 1000).toISOString().slice(0, 10);
cur.updatedAt = now;
cur.date = dateStr;
cur.source = 'v1.0.23 终版复核 10000 局（5 人 5000 + 8 人 5000）';
cur.allTimeTotal = (Number(cur.allTimeTotal) || 0) + A.games;
cur.summary = summary;
cur.heroes = heroes;
cur.recent = recent;
cur.dailyHistory = (cur.dailyHistory || []).filter(d => !(d && d.source === 'v1.0.23-final'));
cur.dailyHistory.push({ date: dateStr, total: A.games, failed, avgRounds: summary.avgRounds, avgScore: summary.avgScore, byMode, updatedAt: now, source: 'v1.0.23-final', tag });
fs.writeFileSync(p, JSON.stringify(cur, null, 2), 'utf8');
console.log('ai-stats updated: total', summary.total, 'allTimeTotal', cur.allTimeTotal, 'heroes', heroes.length, 'recent', recent.length, 'avgRounds', summary.avgRounds, 'avgScore', summary.avgScore, 'failed', failed);