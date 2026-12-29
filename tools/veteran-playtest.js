/*
 * 七步杀 · 老玩家视角 AI 大规模试玩（5000 局五人 + 5000 局八人）
 * 用法：node tools/veteran-playtest.js [gamesPerMode] [tag]
 * 输出：tests/results/veteran-playtest-<tag>.json
 *      可复现对局 + 技能异常清单 + 全英雄胜率原始数据
 */
'use strict';

const fs = require('fs');
const path = require('path');
const ROOT = path.resolve(__dirname, '..');
const Core = require(path.join(ROOT, 'src/js/engine/core.js'));
const Rng = require(path.join(ROOT, 'src/js/engine/rng.js'));
const Veteran = require(path.join(ROOT, 'tools/veteran-ai.js'));
const HERO_META = require(path.join(ROOT, 'src/js/data/hero-meta.json'));
const META_BY_ID = Object.create(null);
HERO_META.heroes.forEach(m => { META_BY_ID[m.hero_id] = m; });

const GAMES = Number(process.argv[2] || 5000);
const TAG = process.argv[3] || 'r1';
const MODES = ['identity5', 'identity8'];
const QUOTA = {
  5: { lord: 1, loyalist: 1, rebel: 2, traitor: 1 },
  8: { lord: 1, loyalist: 2, rebel: 4, traitor: 1 }
};
const ANOMALY_TYPES = ['SKILL_NO_EFFECT', 'ILLEGAL_ACTION', 'LIMIT_EXCEEDED',
  'UNMAPPED_EFFECT', 'TARGET_OUT_OF_RANGE', 'UNEXPECTED_SELF_DAMAGE', 'SKILL_INTERACTION',
  'EFFECT_NOT_APPLIED'];

const stats = {
  generatedAt: new Date().toISOString(), tag: TAG, gamesPerMode: GAMES,
  modes: {}, anomalies: {}, samples: [], heroStats: {}, seedBase: 910000,
  skillTriggers: {}, skillAnomalies: {}
};
MODES.forEach(m => { stats.modes[m] = { games: 0, steps: 0, unfinished: 0, factions: {}, anomalies: {} }; });
Core.Data.heroes.forEach(h => {
  stats.heroStats[h.id] = {
    heroId: h.id, name: h.name, season: h.season,
    configRating: (META_BY_ID[h.id] || {}).rating || '—',
    configStats: (META_BY_ID[h.id] || {}).stats || {},
    configBasis: (META_BY_ID[h.id] || {}).rating_basis || '',
    byMode: { identity5: { games: 0, wins: 0, byRole: {} },
              identity8: { games: 0, wins: 0, byRole: {} },
              total: { games: 0, wins: 0, byRole: {} } }
  };
});

function snapshot(g, pid) {
  const p = g.raw.players[pid];
  return {
    hp: p.hp, hand: p.hand.length, markers: Object.assign({}, p.markers),
    equip: ['weapon', 'armor', 'horsePlus', 'horseMinus'].map(k => p.equip[k] ? p.equip[k].card_id : '-').join('|'),
    deck: g.raw.deck.length, discard: g.raw.discard.length,
    limits: Object.assign({}, p.limits),
    manualUsed: Object.assign({}, g.raw.flags.manualSkillUsed[pid] || {}),
    flags: JSON.stringify(g.raw.flags.optionSets || {}) + '|' + JSON.stringify(g.raw.flags.deckTags || {}) +
      '|' + JSON.stringify(g.raw.flags.damageBonus || {}) + '|' + JSON.stringify(g.raw.flags.rangeMod || {}) +
      '|' + JSON.stringify(g.raw.flags.distMod || {}) + '|' + JSON.stringify(g.raw.flags.usedSkills || {}),
    hooks: g.raw._skills ? (g.raw._skills.hooks.OUTGOING || []).length + (g.raw._skills.hooks.AFTER_DAMAGE || []).length +
      (g.raw._skills.hooks.TURN_START || []).length + (g.raw._skills.hooks.BEFORE_DAMAGE || []).length : 0
  };
}
function diffSnap(a, b) {
  const d = [];
  if (a.hp !== b.hp) d.push('hp:' + a.hp + '->' + b.hp);
  if (a.hand !== b.hand) d.push('hand:' + a.hand + '->' + b.hand);
  if (JSON.stringify(a.markers) !== JSON.stringify(b.markers)) d.push('markers');
  if (a.equip !== b.equip) d.push('equip');
  if (a.deck !== b.deck) d.push('deck:' + a.deck + '->' + b.deck);
  if (a.discard !== b.discard) d.push('discard:' + a.discard + '->' + b.discard);
  if (a.flags !== b.flags) d.push('flags');
  if (a.hooks !== b.hooks) d.push('hooks');
  return d;
}
function recordAnomaly(g, type, detail, action, before, after, logs) {
  const entry = { type, mode: g.raw.mode, seed: g.raw.seed, round: g.raw.round,
    pid: detail.pid, heroId: detail.heroId, skillId: detail.skillId || null,
    action, diff: diffSnap(before, after), detail: detail.note || '',
    recentLogs: logs.slice(-6), reproducible: 'node tools/veteran-playtest.js 1 ' + TAG + ' # seed=' + g.raw.seed + ' mode=' + g.raw.mode };
  stats.anomalies[type] = (stats.anomalies[type] || 0) + 1;
  stats.modes[g.raw.mode].anomalies[type] = (stats.modes[g.raw.mode].anomalies[type] || 0) + 1;
  if (detail.skillId) stats.skillAnomalies[detail.skillId] = (stats.skillAnomalies[detail.skillId] || 0) + 1;
  if (stats.samples.length < 200) stats.samples.push(entry);
}

function runOne(mode, seed, gameIndex) {
  const seatCount = mode === 'identity5' ? 5 : 8;
  const labels = [];
  const q = QUOTA[seatCount];
  ['lord', 'loyalist', 'rebel', 'traitor'].forEach(r => {
    for (let i = 0; i < (q[r] || 0); i++) labels.push(r);
  });
  const roles = Rng.assignIdentities(labels, seed, seatCount);
  const heroIds = Veteran.pickHeroes(roles, seatCount, gameIndex, Core.Data.heroes);
  const g = Core.newGame({ mode, seed, heroIds });
  const memory = Veteran.createMemory();
  memory.lordSeat = roles.indexOf('lord');
  const logs = [];
  g.on('ruleLog', (p, gg) => {
    const text = p.line || Core.ruleLine(gg, p.event || 'EVENT', p.data || {});
    logs.push(text);
    if (logs.length > 12) logs.shift();
    Veteran.observe(memory, p.event || '', p.data || {});
    if (p.event === 'SKILL_TRIGGER' && p.data && p.data.extra && !String(p.data.extra).startsWith('sg_')) {
      const sid = String(p.data.extra);
      if (!stats.skillTriggers[sid]) stats.skillTriggers[sid] = { count: 0, phases: {} };
      stats.skillTriggers[sid].count++;
      const ph = gg.phase || 'unknown';
      stats.skillTriggers[sid].phases[ph] = (stats.skillTriggers[sid].phases[ph] || 0) + 1;
    }
  });
  let steps = 0;
  const STEP_CAP = 4000;
  const anomalyStep = new Set();
  while (!g.raw.gameOver && steps < STEP_CAP) {
    const st0 = g.getState();
    const pid = st0.pending ? st0.pending.pid : st0.current;
    const state = g.getState(pid);
    const before = snapshot(g, pid);
    const action = Veteran.decide(state, pid, memory);
    const legal = state.legal || [];
    const isLegal = legal.some(a => {
      if (a.type !== action.type || a.pid !== pid) return false;
      if (action.type === 'play' || action.type === 'respond') return a.cardUid === action.cardUid;
      if (action.type === 'discard') {
        const legalUids = legal.filter(x => x.type === 'discard').map(x => x.cardUid);
        return (action.cardUids || []).every(u => legalUids.indexOf(u) >= 0);
      }
      if (action.type === 'choose') return JSON.stringify(a.option) === JSON.stringify(action.option);
      return true;
    });
    if (!isLegal && action.type !== 'pass') {
      recordAnomaly(g, 'ILLEGAL_ACTION', { pid, heroId: g.raw.players[pid].heroId,
        note: 'AI action not in legal set' }, action, before, before, logs);
      anomalyStep.add(steps);
    }
    const degradedBefore = g.raw._skills ? Object.assign({}, g.raw._skills.stats.degraded_ids) : {};
    g.step(action);
    steps++;
    const after = snapshot(g, pid);
    const changed = diffSnap(before, after);
    if (action.type === 'skill' && changed.length === 0 && !anomalyStep.has(steps)) {
      recordAnomaly(g, 'SKILL_NO_EFFECT', { pid, heroId: g.raw.players[pid].heroId,
        skillId: action.skillId, note: 'skill action produced zero state diff' }, action, before, after, logs);
    }
    const spSelf = Core.Data.skillById[action.skillId] || {};
    const selfSkillDmg = logs.slice(-4).some(l => l.includes('[event=DAMAGE]') &&
      l.includes('by=skill:' + action.skillId));
    if (action.type === 'skill' && after.hp < before.hp && selfSkillDmg &&
        !/LOSE_HP|max_hp/.test(String(spSelf.cost || '') + '|' + (spSelf.effects || []).join('|'))) {
      recordAnomaly(g, 'UNEXPECTED_SELF_DAMAGE', { pid, heroId: g.raw.players[pid].heroId,
        skillId: action.skillId, note: 'actor lost hp during own skill without hp cost' }, action, before, after, logs);
    }
    if (action.type === 'skill') {
      const sid = action.skillId;
      const spec = Core.Data.skillById[sid] || {};
      const domain = spec.limit_domain;
      const used = (after.limits['skill.' + sid + ':' + domain + ':used'] || 0);
      const max = (after.limits['skill.' + sid + ':' + domain] || 1);
      if (used > max) {
        recordAnomaly(g, 'LIMIT_EXCEEDED', { pid, heroId: g.raw.players[pid].heroId,
          skillId: sid, note: 'used=' + used + ' max=' + max }, action, before, after, logs);
      }
      // 效果应用检查：无条件摸牌效果却未动牌堆/手牌且无 DRAW 日志
      const effs = (spec.effects || []);
      const hasBranch = effs.some(e => /^EFF_(BRANCH|CHOICE|WHEN)/.test(e));
      const drawEff = hasBranch ? null : effs.find(e => /^EFF_DRAW:\d+:SELF$/.test(e));
      if (drawEff && before.deck > 0 && after.deck === before.deck &&
          after.hand === before.hand && !logs.slice(-4).some(l => /\[event=DRAW\]/.test(l))) {
        recordAnomaly(g, 'EFFECT_NOT_APPLIED', { pid, heroId: g.raw.players[pid].heroId,
          skillId: sid, note: 'unconditional ' + drawEff + ' produced no draw' }, action, before, after, logs);
      }
      if (g.raw._skills) {
        const nd = g.raw._skills.stats.degraded_ids;
        for (const k of Object.keys(nd)) {
          if (nd[k] !== degradedBefore[k]) {
            recordAnomaly(g, 'UNMAPPED_EFFECT', { pid, heroId: g.raw.players[pid].heroId,
              skillId: sid, note: 'degraded ' + k + ': ' + nd[k] }, action, before, after, logs);
          }
        }
      }
    }
    if (!anomalyStep.has(steps) && action.targets && action.targets.length) {
      const legalTargets = (legal.find(a => a.type === action.type && a.cardUid === action.cardUid) || {}).targets;
      if (legalTargets && action.targets.some(t => t !== -1 && legalTargets.indexOf(t) < 0)) {
        recordAnomaly(g, 'TARGET_OUT_OF_RANGE', { pid, heroId: g.raw.players[pid].heroId,
          note: 'targets=' + JSON.stringify(action.targets) + ' legal=' + JSON.stringify(legalTargets) },
          action, before, after, logs);
      }
    }
  }
  // 合并 GAME_START 等早于订阅时机的 SG40 触发计数
  const fired = (g.raw.stats && g.raw.stats.sg40Fired) || {};
  for (const sid of Object.keys(fired)) {
    if (!stats.skillTriggers[sid]) stats.skillTriggers[sid] = { count: 0, phases: {} };
    stats.skillTriggers[sid].count += fired[sid];
    stats.skillTriggers[sid].phases.GAME_START = (stats.skillTriggers[sid].phases.GAME_START || 0) + fired[sid];
  }
  const fin = g.getState();
  const faction = fin.winnerFaction ? String(fin.winnerFaction).toLowerCase() : 'draw';
  stats.modes[mode].games++;
  stats.modes[mode].steps += steps;
  if (!fin.gameOver) stats.modes[mode].unfinished++;
  stats.modes[mode].factions[faction] = (stats.modes[mode].factions[faction] || 0) + 1;
  for (const p of g.raw.players) {
    const role = p.role;
    const won = Core.resultFor(role, String(fin.winnerFaction || 'DRAW').toUpperCase()) === 'WIN';
    const hs = stats.heroStats[p.heroId];
    if (!hs) continue;
    for (const scope of [hs.byMode[mode], hs.byMode.total]) {
      scope.games++;
      if (won) scope.wins++;
      if (!scope.byRole[role]) scope.byRole[role] = { games: 0, wins: 0 };
      scope.byRole[role].games++;
      if (won) scope.byRole[role].wins++;
    }
  }
  return { steps, over: fin.gameOver };
}

const t0 = Date.now();
for (const mode of MODES) {
  for (let i = 0; i < GAMES; i++) {
    runOne(mode, stats.seedBase + (mode === 'identity5' ? 0 : 5000000) + i, i);
    if ((i + 1) % Math.max(1, Math.floor(GAMES / 10)) === 0) {
      console.log('[progress] ' + mode + ' ' + (i + 1) + '/' + GAMES +
        ' elapsed=' + ((Date.now() - t0) / 1000).toFixed(1) + 's anomalies=' +
        Object.values(stats.anomalies).reduce((a, b) => a + b, 0));
    }
  }
}
stats.elapsedSec = +((Date.now() - t0) / 1000).toFixed(1);
const ALL_SKILL_IDS = Object.keys(Core.Data.skillById || {});
stats.skillCoverage = { total: ALL_SKILL_IDS.length,
  triggered: Object.keys(stats.skillTriggers).length,
  neverTriggered: ALL_SKILL_IDS.filter(sid => !stats.skillTriggers[sid]) };
const outDir = path.join(ROOT, 'tests/results');
fs.mkdirSync(outDir, { recursive: true });
const out = path.join(outDir, 'veteran-playtest-' + TAG + '.json');
fs.writeFileSync(out, JSON.stringify(stats, null, 1), 'utf8');
console.log('[done] ' + out + ' elapsed=' + stats.elapsedSec + 's');
console.log('anomalies=' + JSON.stringify(stats.anomalies));
console.log('modes=' + JSON.stringify(stats.modes));
