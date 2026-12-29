// 七步杀 v1.0.20：按 50000 局实测数据重排英雄图鉴评级与六维
// 用法：node tools/gen-v1020-meta.js [mergedTag=v1020]
const fs = require('fs');
const path = require('path');
const ROOT = path.resolve(__dirname, '..');
const tag = process.argv[2] || 'v1020';
const resPath = path.join(ROOT, 'tests/results/veteran-playtest-' + tag + '.json');
const metaPath = path.join(ROOT, 'src/js/data/hero-meta.json');
const res = JSON.parse(fs.readFileSync(resPath, 'utf8'));
const metaFile = JSON.parse(fs.readFileSync(metaPath, 'utf8'));

const AXES = ['damage', 'burst', 'draw', 'control', 'defense', 'heal'];
const W = { damage: 0.25, burst: 0.2, draw: 0.15, control: 0.15, defense: 0.15, heal: 0.1 };
const wsum = s => AXES.reduce((a, k) => a + (Number(s[k]) || 0) * W[k], 0);

// 1) 角色基线胜率（按 5 人/8 人局 × 身份，全 82 英雄汇总）
const modes = ['identity5', 'identity8'];
const base = {}; // base[mode][role] = {g,w}
for (const m of modes) {
  base[m] = {};
  for (const h of Object.values(res.heroStats)) {
    const bm = h.byMode && h.byMode[m];
    if (!bm || !bm.byRole) continue;
    for (const [role, v] of Object.entries(bm.byRole)) {
      if (!base[m][role]) base[m][role] = { g: 0, w: 0 };
      base[m][role].g += v.games || 0;
      base[m][role].w += v.wins || 0;
    }
  }
}
for (const m of modes) for (const r of Object.keys(base[m])) base[m][r].wr = base[m][r].w / Math.max(1, base[m][r].g);

// 2) 42 位自创英雄：实际胜场 vs 角色校正期望胜场
const rows = metaFile.heroes.map(h => {
  const st = res.heroStats[h.hero_id];
  if (!st) return { id: h.hero_id, name: h.hero_id, missing: true };
  let games = 0, wins = 0, exp = 0;
  for (const m of modes) {
    const bm = st.byMode && st.byMode[m];
    if (!bm || !bm.byRole) continue;
    for (const [role, v] of Object.entries(bm.byRole)) {
      const b = base[m][role];
      if (!b) continue;
      games += v.games || 0; wins += v.wins || 0;
      exp += (v.games || 0) * b.wr;
    }
  }
  const wr = wins / Math.max(1, games);
  const ew = exp / Math.max(1, games);
  return { id: h.hero_id, name: (h.name_key || '').replace('hero.', '') || h.hero_id, games, wins, wr, ew, rel: wr / Math.max(0.001, ew) };
});
if (rows.some(r => r.missing)) { console.error('缺数据:', rows.filter(r => r.missing).map(r => r.id)); process.exit(1); }
rows.sort((a, b) => b.rel - a.rel);
const minRel = Math.min(...rows.map(r => r.rel)), maxRel = Math.max(...rows.map(r => r.rel));
rows.forEach((r, i) => {
  r.rank = i + 1;
  r.tier = i < 5 ? 'S+' : i < 19 ? 'S' : i < 38 ? 'A' : 'B';
  r.p = (r.rel - minRel) / Math.max(1e-6, maxRel - minRel);
  r.target = 2.6 + 4.9 * r.p; // 加权能力分目标 2.6 ~ 7.5
});

// 3) 写回 hero-meta
const byId = {};
rows.forEach(r => { byId[r.id] = r; });
const dist = { 'S+': 0, S: 0, A: 0, B: 0 };
for (const h of metaFile.heroes) {
  const r = byId[h.hero_id];
  h.rating = r.tier;
  dist[r.tier]++;
  if (metaFile.meta.price_tiers && metaFile.meta.price_tiers[r.tier]) h.price = metaFile.meta.price_tiers[r.tier];
  // 六维：保持原有形状，等比缩放到目标加权分
  const oldW = wsum(h.stats);
  const factor = r.target / Math.max(0.1, oldW);
  const ns = {};
  for (const k of AXES) {
    let v = Math.round((Number(h.stats[k]) || 1) * factor);
    ns[k] = Math.max(1, Math.min(10, v));
  }
  h.stats = ns;
  const rawBasis = String(h.rating_basis || '').replace(/^终版 2 万局实测：.*?；/, '');
  h.rating_basis = '终版 2 万局实测：总胜率 ' + (r.wr * 100).toFixed(1) + '%（角色校正 ' + r.rel.toFixed(2) + '，强度排名 ' + r.rank + '/42）；' + rawBasis;
}
metaFile.version = '1.0.20';
metaFile.meta.rating_distribution = dist;
metaFile.meta.rating_criteria = 'v1.0.20 起 rating 与六维 stats 由终版规则下 20000 局 AI 实战数据（2 批各 10000 局，5 人/8 人身份局各半）重排：' +
  '按「角色校正胜率」= 实测总胜率 ÷ 按身份分布加权的基础胜率 排序，S+ 前 5、S 第 6–19、A 第 20–38、B 第 39–42；' +
  '六维（伤害 damage/爆发 burst/过牌 draw/控制 control/防御 defense/回复 heal，1–10）保持英雄原有能力形状，等比缩放到该英雄实测能力对应的加权分（权重 0.25/0.2/0.15/0.15/0.15/0.1）。' +
  'S+ 为顶级强将，S 为上游，A 为中游，B 为中下游。';
metaFile.meta.last_rebalance = { tag, games: (res.gamesPerMode || 0) * 2, at: new Date().toISOString() };
fs.writeFileSync(metaPath, JSON.stringify(metaFile, null, 2), 'utf8');

// 4) 输出表格
console.log('rank tier  name       wr%   rel   old->new stats');
const oldMap = {};
for (const h of metaFile.heroes) oldMap[h.hero_id] = h;
for (const r of rows) {
  const h = oldMap[r.id];
  console.log(String(r.rank).padStart(2), r.tier.padEnd(2), (r.name || '').padEnd(6), (r.wr * 100).toFixed(1).padStart(5), r.rel.toFixed(2), 'w=' + wsum(h.stats).toFixed(2), JSON.stringify(h.stats));
}
console.log('dist', JSON.stringify(dist));