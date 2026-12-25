/*
 * 七步杀 · 全链路整体试玩（菜单 → 学堂 → 图鉴 → 沙盒 → 商城 → 签到 → 首发礼 → 对局 → 结算）
 * 运行：node tests/full-playthrough.js（内置静态服务自动启停，跑完即关）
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
  const pageErrors = [], consoleErrors = [], http404 = [], ghost = [];
  page.on('pageerror', e => pageErrors.push(String(e)));
  page.on('console', m => {
    const t = m.text();
    if (m.type() === 'error' && !/Failed to load resource/.test(t)) consoleErrors.push(t);
    if (t.indexOf('[ghost-panel]') >= 0) ghost.push(t);
  });
  page.on('response', r => { if (r.status() >= 400) http404.push(r.status() + ' ' + r.url()); });
  try {
    await page.goto(srv.base + 'index.html', { waitUntil: 'networkidle' });
    await page.waitForFunction(() => !!(window.QBS && QBS.Main && QBS.School && QBS.UIRouter), { timeout: 15000 });

    // ① 主菜单 → 学堂四板块
    const school = await page.evaluate(() => {
      QBS.UIRouter.reset(); QBS.Main.showMenu();
      QBS.Main.screenAction('menu-entry', { getAttribute: () => 'hero_codex' }, null);
      const tabs = document.querySelectorAll('.school-card').length;
      QBS.Main.showSchool('play', { index: 0 });
      QBS.Main.showSchool('play', { index: 8 });
      const mistakes = document.querySelectorAll('.school-mistake-row').length;
      QBS.Main.showSchool('cards', { tab: 'trick' });
      const cards = document.querySelectorAll('.school-card-row').length;
      QBS.Main.showSchool('stats');
      const formula = !!document.querySelector('.school-formula');
      QBS.Main.showCodex();
      const tags = document.querySelectorAll('.codex-skill-tags span').length;
      QBS.Main.screenAction('codex-rating-info', null, null);
      const formulaInfo = !!document.querySelector('.codex-rating-info');
      return { tabs, mistakes, cards, formula, tags, formulaInfo };
    });
    check('学堂四板块 / 9 章 / 卡牌说明 / 能力公式 / 图鉴详情',
      school.tabs === 4 && school.mistakes === 10 && school.cards > 0 &&
      school.formula && school.tags >= 4 && school.formulaInfo, JSON.stringify(school));

    // ② 沙盒三步 + 真实引擎
    const sandbox = await page.evaluate(() => {
      QBS.Main.screenAction('codex-sandbox', { getAttribute: k => k === 'data-hero-id' ? 's1_cowboy' : '0' }, null);
      const intro = document.getElementById('app').innerHTML.indexOf('这一课约 40 秒') >= 0;
      QBS.Main.screenAction('school-sandbox-start', null, null);
      const g = QBS.Main.game();
      document.querySelector('[data-act="school-sandbox-skip"]').click();
      const step = document.querySelector('.qbs-sandbox-step').textContent;
      document.querySelector('.qbs-sandbox-exit').click();
      document.querySelector('[data-act="school-sandbox-exit-yes"]').click();
      return { intro, realEngine: !!g && !!g.raw, step, cleared: !document.getElementById('qbs-sandbox-coach') };
    });
    check('技能沙盒真实引擎 + 三步流程 + 退出确认',
      sandbox.intro && sandbox.realEngine && sandbox.step.indexOf('试') === 0 && sandbox.cleared,
      JSON.stringify(sandbox));

    // ③ 商城 / 签到 / 首发礼
    const shop = await page.evaluate(() => {
      QBS.Main.showMenu();
      QBS.Main.showEconomy('shop');
      const shopCards = document.querySelectorAll('.qbs-ec-hero-card').length;
      QBS.Main.showEconomy('cosmetics', { tab: 'checkin' });
      const checkin = document.querySelectorAll('.qbs-ec-checkin-day').length;
      QBS.Main.showEconomy('pack', { kind: 'first' });
      QBS.Main.screenAction('pack-skip', null, null);
      const packItems = document.querySelectorAll('.qbs-ec-pack-item').length;
      QBS.Main.showMenu();
      return { shopCards, checkin, packItems };
    });
    check('商城 36 可购 / 签到 7 日 / 首发礼 14 套',
      shop.shopCards === 36 && shop.checkin === 7 && shop.packItems === 14, JSON.stringify(shop));

    // ④ 开始对局 → 真实出牌/伤害 → 行动展示 → 返回
    const battle = await page.evaluate(async () => {
      QBS.Main.start({ mode: 'duel', seed: 7 });
      const g = QBS.Main.game();
      g.api.draw(0, 1);
      g.api.damage(1, 1, 0, null, {});
      QBS.ActionFX.capture('playCard', { pid: 0, card: { card_id: 'SA_STRIKE_01', displayName: '普通开火' }, targets: [1] }, null);
      await new Promise(r => setTimeout(r, 1200));
      return {
        events: QBS.ActionFX.events().length,
        logRows: document.querySelectorAll('.qbs-battle-log-row').length,
        playCards: document.querySelectorAll('.qbs-play-card').length,
        statusPill: !!document.getElementById('qbs-status-pill'),
        stack: QBS.UIRouter.dump().stack.slice(-1)[0]
      };
    });
    check('对局真实结算 + 行动展示事件流',
      battle.events >= 3 && battle.logRows >= 2 && battle.playCards >= 1 && battle.stack && battle.stack.id === 'battle',
      JSON.stringify(battle));

    // ⑤ 导航栈返回与清理
    const nav = await page.evaluate(() => {
      QBS.Main.showMenu();
      QBS.Main.showCodex();
      QBS.UIRouter.handleBack();
      const d = QBS.UIRouter.dump();
      const residue = d.stack.reduce((n, l) => n + l.timers + l.subs, 0);
      return { top: d.stack[d.stack.length - 1] && d.stack[d.stack.length - 1].id, residue };
    });
    check('导航返回干净且无残留定时器/订阅', nav.top === 'menu' && nav.residue === 0, JSON.stringify(nav));

    // ⑥ 两视口无溢出
    for (const vp of [{ width: 844, height: 390 }, { width: 1280, height: 720 }]) {
      await page.setViewportSize(vp);
      const ov = await page.evaluate(() => ({
        x: document.documentElement.scrollWidth > window.innerWidth + 2,
        y: document.documentElement.scrollHeight > window.innerHeight + 2
      }));
      check(vp.width + '×' + vp.height + ' 页面级无溢出', !ov.x && !ov.y, JSON.stringify(ov));
    }
    check('全程零页面异常 / console error / 404 / ghost-panel',
      pageErrors.length === 0 && consoleErrors.length === 0 && http404.length === 0 && ghost.length === 0,
      JSON.stringify({ pageErrors, consoleErrors, http404, ghost }));
  } finally {
    await browser.close();
    srv.stop();
  }
  console.log('\nSUMMARY: PASS=' + pass + ' FAIL=' + fail);
  console.log('RESULT: ' + (fail === 0 ? 'PASS' : 'FAIL'));
  process.exit(fail === 0 ? 0 : 1);
}

main().catch(e => { console.error(e); process.exit(1); });
