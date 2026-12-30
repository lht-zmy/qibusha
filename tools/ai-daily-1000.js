/*
 * 七步杀 · 每日 AI 试玩 1000 局（双人 / 五人 / 八人）
 * 运行：node tools/ai-daily-1000.js [--games 1000] [--duel 400] [--five 300] [--eight 300] [--out src/js/data/ai-stats.json]
 * 说明：用无头 Edge 加载真实引擎与 AI，逐局对打到终局；结果只写入 AI 统计（ai-stats.json），
 *       不触碰玩家个人战绩（Ledger.matchHistory / stats）。
 */
'use strict';

const fs = require('fs');
const path = require('path');
const { chromium } = require('C:/Users/Administrator/.workbuddy/binaries/node/versions/24.14.0/node_modules/playwright-core');
const EDGE = process.env.QBS_EDGE || 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe';

function arg(name, def) {
  const i = process.argv.indexOf('--' + name);
  return i >= 0 && process.argv[i + 1] != null ? process.argv[i + 1] : def;
}
const ROOT = path.resolve(__dirname, '..');
const GAMES = Math.max(3, parseInt(arg('games', '1000'), 10) || 1000);
let DUEL = parseInt(arg('duel', ''), 10);
let FIVE = parseInt(arg('five', '300'), 10);
let EIGHT = parseInt(arg('eight', '300'), 10);
if (!isFinite(DUEL)) DUEL = Math.max(1, GAMES - FIVE - EIGHT);
if (!isFinite(FIVE)) FIVE = 300;
if (!isFinite(EIGHT)) EIGHT = 300;
const OUT = path.resolve(ROOT, arg('out', 'src/js/data/ai-stats.json'));
const BATCH = Math.max(1, parseInt(arg('batch', '25'), 10) || 25);
const LEVEL = parseInt(arg('level', '2'), 10) || 2;

function dateKey(ts) {
  const d = new Date(ts + 8 * 3600 * 1000);
  const p = n => (n < 10 ? '0' : '') + n;
  return d.getUTCFullYear() + '-' + p(d.getUTCMonth() + 1) + '-' + p(d.getUTCDate());
}
function num(v) { return typeof v === 'number' && isFinite(v) ? v : 0; }
function round1(v) { return Math.round(num(v) * 10) / 10; }

async function runBatch(page, jobs, seedBase, level) {
  return await page.evaluate(({ jobs, seedBase, level }) => {
    const out = [];
    let seed = seedBase;
    function num2(v) { return typeof v === 'number' && isFinite(v) ? v : 0; }
    function nextSeed() { seed = (seed * 1103515245 + 12345) & 0x7fffffff; return seed || 1; }
    for (let j = 0; j < jobs.length; j++) {
      const mode = jobs[j];
      const g = QBS.Core.newGame({ mode: mode, seed: nextSeed(), selfSlot: 0 });
      const raw = g.raw;
      const memory = (QBS.AI && typeof QBS.AI.createMemory === 'function') ? QBS.AI.createMemory() : null;
      if (memory) { memory.lordSeat = raw.lordSeat >= 0 ? raw.lordSeat : null; memory.round = 1; }
      const acc = raw.players.map(() => ({ damage: 0, kills: 0, rescues: 0, dodges: 0 }));
      const tl = [];
      function pn(pid) { const p = raw.players[pid]; return (p && (p.displayName || p.heroName)) || ('玩家' + pid); }
      function pushT(text) { if (tl.length < 180) tl.push({ type: 'log', text: String(text || '') }); }
      try {
        g.on('ruleLog', function (p) {
          if (memory && QBS.AI && typeof QBS.AI.observe === 'function') {
            try { QBS.AI.observe(memory, (p && p.event) || '', (p && p.data) || {}); } catch (e) {}
          }
        });
        g.on('damage', function (p) {
          if (p && p.source != null && acc[p.source] && p.source !== p.pid) acc[p.source].damage += Math.max(0, Number(p.amount) || 0);
          if (p) pushT(pn(p.pid) + ' 受到 ' + (p.amount || 0) + ' 点伤害' + (p.source != null ? '（来源：' + pn(p.source) + '）' : ''));
        });
        g.on('kill', function (p) { if (p && p.source != null && acc[p.source]) acc[p.source].kills++; if (p) pushT(pn(p.pid) + ' 阵亡' + (p.source != null ? '（击杀：' + pn(p.source) + '）' : '')); });
        g.on('peach', function (p) { if (p && acc[p.pid]) acc[p.pid].rescues++; if (p) pushT(pn(p.pid) + ' 回复 ' + (p.amount || 0) + ' 点体力'); });
        g.on('dodge', function (p) { if (p && acc[p.pid]) acc[p.pid].dodges++; if (p) pushT(pn(p.pid) + ' 打出【闪避】'); });
        function onUse(p) {
          if (!p || !p.card) return;
          const cn = p.card.displayName || p.card.name || p.card.name_key || '卡牌';
          const ts = Array.isArray(p.targets) ? p.targets.filter(function (t) { return t !== p.pid; }) : [];
          pushT(pn(p.pid) + ' 使用【' + cn + '】' + (ts.length ? ' → ' + ts.map(pn).join('、') : ''));
        }
        g.on('useCard', onUse); g.on('playCard', onUse);
        g.on('turnStart', function (p) { if (p && !p.skipped) pushT('—— 第 ' + (p.round || 1) + ' 轮 · ' + pn(p.pid) + ' 的回合 ——'); });
      } catch (e) {}
      let steps = 0;
      let ok = false;
      try {
        while (!raw.gameOver && steps < 4000) {
          const pid = raw.pending ? raw.pending.pid : raw.current;
          const st = g.getState(pid);
          if (!st) break;
          if (memory) memory.round = st.round || raw.round || 1;
          const action = QBS.AI.aiDecide(st, pid, level, memory);
          if (!action) break;
          g.step(action);
          steps++;
        }
        ok = !!raw.gameOver;
      } catch (e) {
        out.push({ mode: mode, error: String(e && e.message || e), steps: steps, ok: false });
        continue;
      }
      const roundN = Math.max(1, Number(raw.round) || 1);
      const log = Array.isArray(raw.log) ? raw.log : [];
      const timeline = tl.length ? tl.slice(-160) : log.slice(-120).map(function (l) {
        return { type: 'log', text: String((l && l.text) || '').replace(/^\[[^\]]+\]\s*/, '') };
      }).filter(function (x) { return x.text; });
      const seats = raw.players.map(function (p, i) {
        const a = acc[i] || {};
        const won = p.result === 'WIN';
        const dead = !!p.dead;
        const dmg = Math.max(0, num2(a.damage));
        const kills = Math.max(0, num2(a.kills));
        const rescues = Math.max(0, num2(a.rescues));
        const dodges = Math.max(0, num2(a.dodges));
        const score = Math.max(0, Math.min(100, Math.round(
          20 + dmg * 2 + kills * 10 + rescues * 5 + dodges * 2 + (won ? 35 : 0) + (dead ? 0 : 8) + Math.min(15, (roundN - 1) * 1.5)
        )));
        return {
          pid: i, heroId: p.heroId || '', heroName: p.displayName || p.heroName || p.heroId || '',
          role: p.role || 'duelist', won: !!won, dead: dead, damage: dmg, kills: kills,
          rescues: rescues, dodges: dodges, score: score, mvp: !!(won && score >= 70)
        };
      });
      const pick = seats[(Math.abs(seed) % Math.max(1, seats.length))] || seats[0];
      out.push({
        mode: mode, ok: ok, steps: steps, rounds: roundN, seed: String(seed),
        seats: seats,
        sample: {
          mode: mode, heroId: pick.heroId, heroName: pick.heroName, identity: pick.role,
          won: pick.won, dead: pick.dead, rounds: roundN, damage: pick.damage, kills: pick.kills,
          rescues: pick.rescues, dodges: pick.dodges, score: pick.score, mvp: pick.mvp,
          ts: Date.now(), source: 'ai', roster: seats.map(function (s) {
            return { heroId: s.heroId, heroName: s.heroName, role: s.role, won: s.won, dead: s.dead };
          }),
          timeline: timeline
        }
      });
    }
    return { out: out, seed: seed };
  }, { jobs, seedBase, level });
}

async function main() {
  const srv = await require(path.join(ROOT, 'tests/lib/qbs-server')).start({ port: 4189 });
  const browser = await chromium.launch({ executablePath: EDGE, headless: true });
  const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
  const jobs = [];
  for (let i = 0; i < DUEL; i++) jobs.push('duel');
  for (let i = 0; i < FIVE; i++) jobs.push('identity5');
  for (let i = 0; i < EIGHT; i++) jobs.push('identity8');
  const modeOrder = { duel: 0, identity5: 1, identity8: 2 };
  jobs.sort(function (a, b) { return modeOrder[a] - modeOrder[b]; });
  const startedAt = Date.now();
  const agg = {
    total: 0, failed: 0, byMode: {}, heroes: {}, recent: [], avgRounds: 0, avgScore: 0,
    avgKills: 0, avgDamage: 0, avgRescues: 0, avgDodges: 0
  };
  function ensureHero(h) {
    if (!agg.heroes[h.heroId]) agg.heroes[h.heroId] = { heroId: h.heroId, heroName: h.heroName, games: 0, wins: 0, damage: 0, kills: 0, score: 0, mvp: 0 };
    return agg.heroes[h.heroId];
  }
  let seed = (Date.now() % 2000000000) || 987654321;
  try {
    await page.goto(srv.base + 'index.html', { waitUntil: 'networkidle' });
    await page.waitForFunction(() => !!(window.QBS && QBS.Core && QBS.AI && QBS.HEROES), { timeout: 30000 });
    let done = 0;
    for (let i = 0; i < jobs.length; i += BATCH) {
      const slice = jobs.slice(i, i + BATCH);
      const res = await runBatch(page, slice, seed, LEVEL);
      seed = res.seed;
      for (const r of res.out) {
        if (!r.ok) { agg.failed++; continue; }
        agg.total++;
        if (!agg.byMode[r.mode]) agg.byMode[r.mode] = { games: 0, rounds: 0, score: 0, kills: 0, damage: 0 };
        const bm = agg.byMode[r.mode];
        bm.games++; bm.rounds += r.rounds;
        const pick = r.seats.find(function (s) { return s.pid === 0; }) || r.seats[0] || {};
        bm.score += num(pick.score); bm.kills += num(pick.kills); bm.damage += num(pick.damage);
        r.seats.forEach(function (s) {
          const h = ensureHero(s);
          h.games++; if (s.won) h.wins++;
          h.damage += num(s.damage); h.kills += num(s.kills); h.score += num(s.score); if (s.mvp) h.mvp++;
        });
        agg.avgRounds += r.rounds; agg.avgScore += num(pick.score); agg.avgKills += num(pick.kills);
        agg.avgDamage += num(pick.damage); agg.avgRescues += num(pick.rescues); agg.avgDodges += num(pick.dodges);
        agg.recent.push(r.sample);
      }
      done += res.out.length;
      if (done % 100 < BATCH || done === jobs.length) {
        process.stdout.write('[ai-daily] ' + done + '/' + jobs.length + ' (' + Math.round((Date.now() - startedAt) / 1000) + 's)\n');
      }
    }
  } finally {
    try { await browser.close(); } catch (e) {}
    try { srv.close ? srv.close() : (srv.stop && srv.stop()); } catch (e) {}
  }
  if (!agg.total) throw new Error('AI 试玩全部失败：' + agg.failed);
  const now = Date.now();
  let prev = null;
  try { prev = JSON.parse(fs.readFileSync(OUT, 'utf8')); } catch (e) {}
  const n = agg.total;
  const byMode = {};
  Object.keys(agg.byMode).forEach(function (m) {
    const x = agg.byMode[m];
    byMode[m] = { games: x.games, avgRounds: round1(x.rounds / x.games), avgScore: round1(x.score / x.games), avgKills: round1(x.kills / x.games), avgDamage: round1(x.damage / x.games) };
  });
  const heroes = Object.keys(agg.heroes).map(function (k) {
    const h = agg.heroes[k];
    return { heroId: h.heroId, heroName: h.heroName, games: h.games, wins: h.wins, winRate: h.games ? Math.round(h.wins / h.games * 100) : 0,
      avgKills: round1(h.kills / h.games), avgDamage: round1(h.damage / h.games), avgScore: round1(h.score / h.games), mvp: h.mvp };
  }).sort(function (a, b) { return b.games - a.games; });
  const recent = agg.recent.slice(-40).reverse();
  const history = Array.isArray(prev && prev.dailyHistory) ? prev.dailyHistory.slice(-13) : [];
  const today = dateKey(now);
  const entry = { date: today, total: n, failed: agg.failed, avgRounds: round1(agg.avgRounds / n), avgScore: round1(agg.avgScore / n), byMode: byMode, updatedAt: now };
  const idx = history.findIndex(function (x) { return x.date === today; });
  if (idx >= 0) history[idx] = entry; else history.push(entry);
  const data = {
    schema: 'qbs-ai-stats-v1',
    updatedAt: now,
    date: today,
    source: 'daily-ai-1000',
    allTimeTotal: (prev && num(prev.allTimeTotal)) + n,
    summary: {
      total: n, failed: agg.failed, byMode: byMode,
      avgRounds: round1(agg.avgRounds / n), avgScore: round1(agg.avgScore / n),
      avgKills: round1(agg.avgKills / n), avgDamage: round1(agg.avgDamage / n),
      avgRescues: round1(agg.avgRescues / n), avgDodges: round1(agg.avgDodges / n)
    },
    heroes: heroes,
    recent: recent,
    dailyHistory: history
  };
  fs.mkdirSync(path.dirname(OUT), { recursive: true });
  fs.writeFileSync(OUT, JSON.stringify(data, null, 1), 'utf8');
  const logDir = path.join(ROOT, 'tools', 'logs');
  fs.mkdirSync(logDir, { recursive: true });
  fs.appendFileSync(path.join(logDir, 'ai-daily.log'), new Date(now).toISOString() + ' total=' + n + ' failed=' + agg.failed + ' avgRounds=' + data.summary.avgRounds + ' avgScore=' + data.summary.avgScore + ' out=' + OUT + '\n', 'utf8');
  console.log('[ai-daily] done total=' + n + ' failed=' + agg.failed + ' -> ' + OUT);
}

main().catch(function (e) { console.error('[ai-daily] FATAL', e && e.stack || e); process.exit(1); });