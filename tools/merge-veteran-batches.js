/*
 * 七步杀 · 多批试玩结果合并器
 * 用法：node tools/merge-veteran-batches.js <outTag> <tag1> <tag2> ...
 * 输入：tests/results/veteran-playtest-<tag>.json
 * 输出：tests/results/veteran-playtest-<outTag>.json（结构与单批一致，heroStats/modes/skillTriggers/anomalies 全部累加）
 */
'use strict';
const fs = require('fs');
const path = require('path');
const ROOT = path.resolve(__dirname, '..');
const OUT_TAG = process.argv[2];
const IN_TAGS = process.argv.slice(3);

function addInto(dst, src, key) {
  if (typeof src === 'number') { dst[key] = (dst[key] || 0) + src; return; }
  if (!src || typeof src !== 'object') return;
  if (Array.isArray(src)) { dst[key] = src.map(x => x); return; }
  if (!dst[key] || typeof dst[key] !== 'object') dst[key] = {};
  for (const k of Object.keys(src)) addInto(dst[key], src[k], k);
}

const merged = {
  generatedAt: new Date().toISOString(), tag: OUT_TAG, gamesPerMode: 0, batches: IN_TAGS,
  modes: {}, anomalies: {}, samples: [], heroStats: {}, seedBase: null,
  skillTriggers: {}, skillAnomalies: {}, recent: [], skillCoverage: null
};
const files = IN_TAGS.map(t => path.join(ROOT, 'tests/results', 'veteran-playtest-' + t + '.json'));
for (const f of files) {
  const d = JSON.parse(fs.readFileSync(f, 'utf8'));
  merged.gamesPerMode += d.gamesPerMode;
  addInto(merged, d.modes, 'modes');
  addInto(merged, d.anomalies, 'anomalies');
  addInto(merged, d.skillTriggers, 'skillTriggers');
  addInto(merged, d.skillAnomalies, 'skillAnomalies');
  // heroStats：games/wins/byRole 累加；configRating/configStats 沿用最后一批
  for (const hid of Object.keys(d.heroStats)) {
    const s = d.heroStats[hid];
    if (!merged.heroStats[hid]) {
      merged.heroStats[hid] = Object.assign({}, s, {
        byMode: { identity5: { games: 0, wins: 0, byRole: {} }, identity8: { games: 0, wins: 0, byRole: {} }, total: { games: 0, wins: 0, byRole: {} } }
      });
    }
    const h = merged.heroStats[hid];
    h.configRating = s.configRating; h.configStats = s.configStats; h.configBasis = s.configBasis;
    for (const m of ['identity5', 'identity8', 'total']) {
      const t = s.byMode[m] || { games: 0, wins: 0, byRole: {} };
      h.byMode[m].games += t.games || 0;
      h.byMode[m].wins += t.wins || 0;
      for (const r of Object.keys(t.byRole || {})) {
        if (!h.byMode[m].byRole[r]) h.byMode[m].byRole[r] = { games: 0, wins: 0 };
        h.byMode[m].byRole[r].games += t.byRole[r].games;
        h.byMode[m].byRole[r].wins += t.byRole[r].wins;
      }
    }
  }
  if (merged.samples.length < 200) merged.samples = merged.samples.concat((d.samples || []).slice(0, 200 - merged.samples.length));
  if (d.recent && d.recent.length) merged.recent = merged.recent.concat(d.recent);
}
// 覆盖统计：有多少技能触发过（取并集）
const allSids = new Set();
files.forEach(f => {
  const d = JSON.parse(fs.readFileSync(f, 'utf8'));
  (d.skillCoverage ? [] : []).forEach(() => {});
  Object.keys(d.skillTriggers || {}).forEach(k => allSids.add(k));
});
const first = JSON.parse(fs.readFileSync(files[0], 'utf8'));
const totalSkills = first.skillCoverage ? first.skillCoverage.total : allSids.size;
merged.skillCoverage = { total: totalSkills, triggered: allSids.size, neverTriggered: [] };

const out = path.join(ROOT, 'tests/results', 'veteran-playtest-' + OUT_TAG + '.json');
fs.writeFileSync(out, JSON.stringify(merged, null, 1), 'utf8');
console.log('[merge]', out, 'gamesPerMode=' + merged.gamesPerMode,
  'modes=' + JSON.stringify(Object.keys(merged.modes).map(m => m + ':' + merged.modes[m].games + '/unfinished=' + merged.modes[m].unfinished)),
  'anomalies=' + JSON.stringify(merged.anomalies));
