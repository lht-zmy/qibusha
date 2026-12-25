/*
 * 七步杀 · AI 试运行探查（浏览器内自动对局 + 界面切换 + 残留状态巡检）
 * 运行：node tests/ai-explore-check.js（内置静态服务自动启停，跑完即关）
 * 目的：主动暴露线上可见异常（页面异常、404、死锁、战报/教练条/状态胶囊残留、术语泄漏）
 */
'use strict';

const { chromium } = require('C:/Users/Administrator/.workbuddy/binaries/node/versions/24.14.0/node_modules/playwright-core');
const EDGE = process.env.QBS_EDGE || 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe';

let pass = 0, fail = 0;
function check(name, cond, detail) {
  if (cond) { pass++; console.log('  [PASS] ' + name + (detail ? ' :: ' + detail : '')); }
  else { fail++; console.log('  [FAIL] ' + name + (detail ? ' :: ' + detail : '')); }
}

async function main() {
  const srv = await require('./lib/qbs-server').start({ port: 4173 });
  const browser = await chromium.launch({ executablePath: EDGE, headless: true });
  const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
  const pageErrors = [], consoleErrors = [], http404 = [], skillBad = [];
  page.on('pageerror', e => pageErrors.push(String(e)));
  page.on('console', m => {
    const t = m.text();
    if (m.type() === 'error' && !/Failed to load resource/.test(t)) consoleErrors.push(t);
  });
  page.on('response', r => { if (r.status() >= 400) http404.push(r.status() + ' ' + r.url()); });
  try {
    await page.goto(srv.base + 'index.html', { waitUntil: 'networkidle' });
    await page.waitForFunction(() => !!(window.QBS && QBS.Main && QBS.AI && QBS.UIRouter), { timeout: 15000 });

    // ① 浏览器内真实 AI 决策跑完 5 人 / 8 人 / 单挑各 3 局
    const sim = await page.evaluate(() => {
      const out = [];
      const modes = ['duel', 'identity5', 'identity8'];
      for (const mode of modes) {
        for (let r = 0; r < 3; r++) {
          const seed = QBS.RNG.newSeed();
          QBS.Main.start({ mode, seed });
          const g = QBS.Main.game();
          let steps = 0, badLogs = 0;
          while (!g.raw.gameOver && steps < 3000) {
            const pid = g.raw.pending ? g.raw.pending.pid : g.raw.current;
            const st = g.getState(pid);
            const action = QBS.AI.aiDecide(st, pid, 2);
            g.step(action);
            steps++;
          }
          badLogs += (g.raw.log || []).filter(l => /\[skill:/.test(l.text || '')).length;
          out.push({ mode, seed: String(seed).slice(0, 10), steps, over: !!g.raw.gameOver,
                     winner: g.raw.winner, badLogs });
        }
      }
      return out;
    });
    check('浏览器内 AI 试运行 9 局均正常终局', sim.every(x => x.over && x.steps < 3000 && x.winner),
      JSON.stringify(sim.map(x => x.mode + ':' + x.steps + '/' + x.winner)));
    check('AI 试运行零 [skill: 异常', sim.every(x => x.badLogs === 0));

    // ② 真实主循环自动跑 8 秒（8 人局，观察 UI 渲染与战报堆积）
    const live = await page.evaluate(async () => {
      QBS.UIRouter.reset(); QBS.Main.showMenu();
      QBS.Main.start({ mode: 'identity8', seed: QBS.RNG.newSeed() });
      await new Promise(r => setTimeout(r, 8000));
      const g = QBS.Main.game();
      return { events: QBS.ActionFX.events().length, logRows: document.querySelectorAll('.qbs-battle-log-row').length,
               stepCount: g.raw.round, overflowX: document.documentElement.scrollWidth > innerWidth + 2,
               fxAlive: !!document.getElementById('qbs-action-fx') };
    });
    check('8 人局实时主循环 8 秒无异常且战报受控',
      live.events > 0 && live.logRows <= 160 && !live.overflowX && live.fxAlive, JSON.stringify(live));

    // ③ 回主菜单后残留巡检（问题二回归）
    const afterMenu = await page.evaluate(() => {
      QBS.Main.showMenu();
      return {
        fx: !!document.getElementById('qbs-action-fx'),
        pill: !!document.getElementById('qbs-status-pill'),
        coach: !!document.getElementById('qbs-sandbox-coach'),
        navTop: QBS.UIRouter.top() && QBS.UIRouter.top().id,
        stackDepth: QBS.UIRouter.depth()
      };
    });
    check('回主菜单后零残留节点且栈干净',
      !afterMenu.fx && !afterMenu.pill && !afterMenu.coach && afterMenu.navTop === 'menu' && afterMenu.stackDepth === 1,
      JSON.stringify(afterMenu));

    // ④ 随机抽 20 课进入沙盒并退出，探查异常
    const lessons = await page.evaluate(() => {
      const all = QBS.SCHOOL_LESSONS.lessons;
      const picked = [];
      for (let i = 0; i < 20; i++) picked.push(all[(i * 7 + 3) % all.length]);
      let errors = 0;
      for (const l of picked) {
        try {
          QBS.Main.showSchool('sandbox', { heroId: l.hero_id, skillIndex: 0 });
          QBS.Main.screenAction('school-sandbox-start', null, null);
          const bar = document.getElementById('qbs-sandbox-coach');
          if (!bar || !bar.querySelector('[data-act="school-sandbox-exit"]')) errors++;
          QBS.Main.showMenu();
          if (document.getElementById('qbs-sandbox-coach')) errors++;
        } catch (e) { errors++; }
      }
      return { count: picked.length, errors };
    });
    check('随机 20 课沙盒进出无异常无残留', lessons.errors === 0, JSON.stringify(lessons));

    // ⑤ 巡检各主界面可见文本无英文 key / P\d 编号
    const textScan = await page.evaluate(() => {
      const screens = [];
      QBS.Main.showMenu(); screens.push(['menu', document.getElementById('app').innerText]);
      QBS.Main.showSchool('home'); screens.push(['school', document.getElementById('app').innerText]);
      QBS.Main.showCodex(); screens.push(['codex', document.getElementById('app').innerText]);
      QBS.Main.showEconomy('shop'); screens.push(['shop', document.getElementById('app').innerText]);
      QBS.Main.showEconomy('cosmetics', { tab: 'checkin' }); screens.push(['checkin', document.getElementById('app').innerText]);
      QBS.Main.showMenu();
      const bad = [];
      screens.forEach(([name, t]) => {
        if (/[a-z][a-z0-9_]*\.[a-z0-9_]+|\bP\d\b/.test(t.replace(/v\d+\.\d+(?:\.\d+)?/g, ''))) bad.push(name);
      });
      return bad;
    });
    check('AI 试运行后各主界面无英文 key / P\\d 泄漏', textScan.length === 0, JSON.stringify(textScan));

    check('全程零页面异常 / console error / 404',
      pageErrors.length === 0 && consoleErrors.length === 0 && http404.length === 0,
      JSON.stringify({ pageErrors, consoleErrors, http404 }));
  } finally {
    await browser.close();
    srv.stop();
  }
  console.log('\nSUMMARY: PASS=' + pass + ' FAIL=' + fail);
  console.log('RESULT: ' + (fail === 0 ? 'PASS' : 'FAIL'));
  process.exit(fail === 0 ? 0 : 1);
}

main().catch(e => { console.error(e); process.exit(1); });
