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
// v1.0.20：批次种子偏移（第 4 个参数），让 5 批 10000 局使用互相独立、可复现的种子
const SEED_OFFSET = Number(process.argv[4] || 0) * 100000;
// 记录最后 N 局的完整事件时间线（写入 ai-stats.json 的 AI 战绩回放用）
const RECENT_N = Number(process.env.QBS_RECENT || 0);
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
  modes: {}, anomalies: {}, samples: [], heroStats: {}, seedBase: 910000 + SEED_OFFSET,
  skillTriggers: {}, skillAnomalies: {}, recent: [], unfinishedSamples: []
};
MODES.forEach(m => { stats.modes[m] = { games: 0, steps: 0, unfinished: 0, factions: {}, anomalies: {} }; });
Core.Data.heroes.forEach(h => {
  stats.heroStats[h.id] = {
    heroId: h.id, name: h.name, season: h.season,
    configRating: (META_BY_ID[h.id] || {}).rating || '—',
    configStats: (META_BY_ID[h.id] || {}).stats || {},
    configBasis: (META_BY_ID[h.id] || {}).rating_basis || '',
    byMode: { identity5: { games: 0, wins: 0, deaths: 0, byRole: {} },
              identity8: { games: 0, wins: 0, deaths: 0, byRole: {} },
              total: { games: 0, wins: 0, deaths: 0, byRole: {} } }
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
  const memory = Veteran.createMemory(seed);
  memory.lordSeat = roles.indexOf('lord');
  const logs = [];
  // v1.0.20：最后 N 局录时间线（回放用）；QBS_FULLSTATS=1 时全部对局累计座位级数据（AI 战绩统计用）
  const FULLSTATS = process.env.QBS_FULLSTATS === '1';
  if (FULLSTATS && !stats.aiAgg) stats.aiAgg = { heroMap: {}, byMode: {}, rounds: 0, games: 0 };
  const wantTL = RECENT_N > 0 && gameIndex >= GAMES - RECENT_N;
  const rec = (wantTL || FULLSTATS) ? { tl: [], acc: g.raw.players.map(() => ({ damage: 0, kills: 0, rescues: 0, dodges: 0 })) } : null;
  const tlPush = (t) => { if (rec && wantTL && rec.tl.length < 400) rec.tl.push(t); };
  function pn(pid) { const p = g.raw.players[pid]; return (p && (p.displayName || p.heroName)) || ('玩家' + pid); }
  if (rec) {
    try {
      g.on('damage', function (p) {
        if (!p) return;
        if (p.source != null && rec.acc[p.source] && p.source !== p.pid) rec.acc[p.source].damage += Math.max(0, Number(p.amount) || 0);
        tlPush(pn(p.pid) + ' 受到 ' + (p.amount || 0) + ' 点伤害' + (p.source != null ? '（来源：' + pn(p.source) + '）' : ''));
      });
      g.on('kill', function (p) { if (p && p.source != null && rec.acc[p.source]) rec.acc[p.source].kills++; if (p) tlPush(pn(p.pid) + ' 阵亡' + (p.source != null ? '（击杀：' + pn(p.source) + '）' : '')); });
      g.on('peach', function (p) { if (p && rec.acc[p.pid]) rec.acc[p.pid].rescues++; if (p) tlPush(pn(p.pid) + ' 回复 ' + (p.amount || 0) + ' 点体力'); });
      g.on('dodge', function (p) { if (p && rec.acc[p.pid]) rec.acc[p.pid].dodges++; if (p) tlPush(pn(p.pid) + ' 打出【闪避】'); });
      const onUse = function (p) {
        if (!p || !p.card) return;
        const cn = p.card.displayName || p.card.name || p.card.name_key || '卡牌';
        const ts = Array.isArray(p.targets) ? p.targets.filter(function (t) { return t !== p.pid; }) : [];
        tlPush(pn(p.pid) + ' 使用【' + cn + '】' + (ts.length ? ' → ' + ts.map(pn).join('、') : ''));
      };
      g.on('useCard', onUse); g.on('playCard', onUse);
      g.on('turnStart', function (p) { if (p && !p.skipped) tlPush('—— 第 ' + (p.round || 1) + ' 轮 · ' + pn(p.pid) + ' 的回合 ——'); });
    } catch (e) { rec.tl = []; }
  }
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
  // 合并 GAME_START 等早于订阅时机的触发计数（SG40 原生技能 + 原创 GAME_START 技能）
  const fired = Object.assign({}, (g.raw.stats && g.raw.stats.origFired) || {}, (g.raw.stats && g.raw.stats.sg40Fired) || {});
  for (const sid of Object.keys(fired)) {
    if (!stats.skillTriggers[sid]) stats.skillTriggers[sid] = { count: 0, phases: {} };
    stats.skillTriggers[sid].count += fired[sid];
    stats.skillTriggers[sid].phases.GAME_START = (stats.skillTriggers[sid].phases.GAME_START || 0) + fired[sid];
  }
  const fin = g.getState();
  if (!fin.gameOver) {
    const upid = g.raw.pending ? g.raw.pending.pid : g.raw.current;
    const ustate = g.getState(upid);
    const sample = {
      mode: mode, seed: seed, steps: steps, round: g.raw.round,
      current: g.raw.current, phase: g.raw.phase,
      pending: g.raw.pending ? { type: g.raw.pending.type, pid: g.raw.pending.pid, need: g.raw.pending.need } : null,
      heroIds: g.raw.players.map(p => p.heroId + ':' + p.role + ':' + p.hp + ':' + (p.dead ? 'dead' : 'alive')),
      legal: (ustate && ustate.legal ? ustate.legal : []).slice(0, 6).map(a => a.type + ':' + (a.cardUid || a.skillId || '')),
      logs: logs.slice(-8)
    };
    if (!stats.unfinishedSamples) stats.unfinishedSamples = [];
    if (stats.unfinishedSamples.length < 30) stats.unfinishedSamples.push(sample);
    if (process.env.QBS_STOP_UNFINISHED && stats.unfinishedSamples.length >= Number(process.env.QBS_STOP_UNFINISHED)) {
      console.log('[unfinished-sample] ' + JSON.stringify(sample));
      process.exit(0);
    }
  }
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
      if (p.dead) scope.deaths++;
      if (!scope.byRole[role]) scope.byRole[role] = { games: 0, wins: 0 };
      scope.byRole[role].games++;
      if (won) scope.byRole[role].wins++;
    }
  }
  if (rec) {
    const roundN = Math.max(1, Number(g.raw.round) || 1);
    const seats = g.raw.players.map((p, i) => {
      const a = rec.acc[i] || {};
      const won = p.result === 'WIN';
      const dead = !!p.dead;
      const dmg = Math.max(0, Number(a.damage) || 0);
      const kills = Math.max(0, Number(a.kills) || 0);
      const rescues = Math.max(0, Number(a.rescues) || 0);
      const dodges = Math.max(0, Number(a.dodges) || 0);
      const score = Math.max(0, Math.min(100, Math.round(20 + dmg * 2 + kills * 10 + rescues * 5 + dodges * 2 + (won ? 35 : 0) + (dead ? 0 : 8) + Math.min(15, (roundN - 1) * 1.5))));
      const heroName = (Core.Data.heroById[p.heroId] || {}).name || p.heroId;
      return { pid: i, heroId: p.heroId || '', heroName: heroName, role: p.role || 'duelist', won: won, dead: dead, damage: dmg, kills: kills, rescues: rescues, dodges: dodges, score: score, mvp: !!(won && score >= 70) };
    });
    if (FULLSTATS) {
      const A = stats.aiAgg;
      A.games++; A.rounds += roundN;
      const bm = A.byMode[mode] || (A.byMode[mode] = { games: 0, rounds: 0, score: 0, kills: 0, damage: 0, seats: 0 });
      bm.games++; bm.rounds += roundN;
      seats.forEach(function (s) {
        let h = A.heroMap[s.heroId];
        if (!h) h = A.heroMap[s.heroId] = { heroId: s.heroId, heroName: s.heroName, games: 0, wins: 0, deaths: 0, damage: 0, kills: 0, score: 0, mvp: 0 };
        h.games++; if (s.won) h.wins++; if (s.dead) h.deaths++;
        h.damage += s.damage; h.kills += s.kills; h.score += s.score; if (s.mvp) h.mvp++;
      });
      seats.forEach(function (s) { bm.score += s.score; bm.kills += s.kills; bm.damage += s.damage; bm.seats++; });
    }
    if (wantTL) {
      const pick = seats[Math.abs(seed) % Math.max(1, seats.length)] || seats[0];
      stats.recent.push({
        mode: mode, heroId: pick.heroId, heroName: pick.heroName, identity: pick.role, won: pick.won, dead: pick.dead, rounds: roundN,
        damage: pick.damage, kills: pick.kills, rescues: pick.rescues, dodges: pick.dodges, score: pick.score, mvp: pick.mvp,
        ts: Date.now(), source: 'ai', seed: String(seed),
        roster: seats.map(s => ({ heroId: s.heroId, heroName: s.heroName, role: s.role, won: s.won, dead: s.dead })),
        timeline: rec.tl.slice(-160).map(t => ({ type: 'log', text: t }))
      });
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
