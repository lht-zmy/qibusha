/*
 * 七步杀 · 导航回归三问题验收（v1.0.8 线上反馈）
 * 1) 进入学堂/商城不闪回主界面（popstate 不再误触发返回）
 * 2) 结束战斗回主界面，战报栏零残留
 * 3) 设置面板可经 Esc/关闭/遮罩退出回主界面
 * 运行：node tests/nav-regression-check.js（内置静态服务自动启停，跑完即关）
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
  await page.addInitScript(() => {
    window.Capacitor = { Plugins: { App: { addListener: function (ev, cb) {
      if (ev === 'backButton') window.__capBack = cb;
    } } } };
  });
  const errors = [];
  page.on('pageerror', e => errors.push(String(e)));
  try {
    await page.goto(srv.base + 'index.html', { waitUntil: 'networkidle' });
    await page.waitForFunction(() => !!(window.QBS && QBS.UIRouter && QBS.Main), { timeout: 15000 });

    // ① 进入学堂/商城/卡背卡面后，WebView 误发 popstate 不得闪回
    for (const entry of ['hero_codex', 'hero_shop', 'card_cosmetics']) {
      const r = await page.evaluate((id) => {
        QBS.UIRouter.reset(); QBS.Main.showMenu();
        QBS.Main.screenAction('menu-entry', { getAttribute: () => id }, null);
        const before = QBS.UIRouter.top() && QBS.UIRouter.top().id;
        window.dispatchEvent(new PopStateEvent('popstate', { state: null }));
        const after = QBS.UIRouter.top() && QBS.UIRouter.top().id;
        return { before, after };
      }, entry);
      check('进入 ' + entry + ' 后 popstate 不闪回主界面', r.before === r.after && r.after !== 'menu', JSON.stringify(r));
    }
    // 显式物理返回键仍应回到主界面
    const capBack = await page.evaluate(() => {
      QBS.UIRouter.reset(); QBS.Main.showMenu();
      QBS.Main.screenAction('menu-entry', { getAttribute: () => 'hero_shop' }, null);
      const before = QBS.UIRouter.top() && QBS.UIRouter.top().id;
      window.__capBack && window.__capBack();
      return { before, after: QBS.UIRouter.top() && QBS.UIRouter.top().id };
    });
    check('安卓物理返回键显式触发可回主界面', capBack.before === 'economy-shop' && capBack.after === 'menu',
      JSON.stringify(capBack));

    // ② 战斗回主界面，战报栏零残留
    const clean = await page.evaluate(() => {
      QBS.Main.start({ mode: 'duel', seed: 7 });
      const g = QBS.Main.game();
      g.api.draw(0, 1);
      g.api.damage(1, 1, 0, null, {});
      const inBattle = !!document.getElementById('qbs-action-fx');
      QBS.Main.showMenu();
      return { inBattle, afterFx: !!document.getElementById('qbs-action-fx'),
               afterLog: document.querySelectorAll('.qbs-battle-log').length,
               top: QBS.UIRouter.top() && QBS.UIRouter.top().id };
    });
    check('战斗结束回主界面战报/播报/展示区零残留',
      clean.inBattle && !clean.afterFx && clean.afterLog === 0 && clean.top === 'menu', JSON.stringify(clean));

    // ③ 设置面板可通过 Esc / 关闭按钮 / 点击遮罩退回主界面
    const byEsc = await page.evaluate(() => {
      QBS.UIRouter.reset(); QBS.Main.showMenu();
      QBS.Main.openSettings();
      return { opened: document.getElementById('settings-panel').classList.contains('show'),
               top: QBS.UIRouter.top() && QBS.UIRouter.top().id, depth: QBS.UIRouter.depth() };
    });
    await page.keyboard.press('Escape');
    const afterEsc = await page.evaluate(() => ({
      shown: document.getElementById('settings-panel').classList.contains('show'),
      top: QBS.UIRouter.top() && QBS.UIRouter.top().id, depth: QBS.UIRouter.depth()
    }));
    check('设置打开后 Esc 可关闭并回主界面',
      byEsc.opened && byEsc.top === 'settings-modal' && !afterEsc.shown && afterEsc.top === 'menu' && afterEsc.depth === 1,
      JSON.stringify({ byEsc, afterEsc }));

    const byBtn = await page.evaluate(() => {
      QBS.Main.openSettings();
      const before = QBS.UIRouter.top() && QBS.UIRouter.top().id;
      document.querySelector('#settings-panel [data-set="close"]').click();
      return { before, shown: document.getElementById('settings-panel').classList.contains('show'),
               top: QBS.UIRouter.top() && QBS.UIRouter.top().id };
    });
    check('设置「关闭」按钮可退回主界面',
      byBtn.before === 'settings-modal' && !byBtn.shown && byBtn.top === 'menu', JSON.stringify(byBtn));

    const byMask = await page.evaluate(() => {
      QBS.Main.openSettings();
      document.getElementById('settings-panel').click();
      return { shown: document.getElementById('settings-panel').classList.contains('show'),
               top: QBS.UIRouter.top() && QBS.UIRouter.top().id };
    });
    check('设置点遮罩可退回主界面', !byMask.shown && byMask.top === 'menu', JSON.stringify(byMask));

    const menuBanner = await page.evaluate(() => {
      QBS.UIRouter.reset(); QBS.Main.showMenu();
      return { banner: document.querySelectorAll('.menu-banner').length,
               dots: document.querySelectorAll('.menu-banner-dots').length };
    });
    check('主界面底部新手引导轮播横幅已移除', menuBanner.banner === 0 && menuBanner.dots === 0,
      JSON.stringify(menuBanner));

    check('无页面异常', errors.length === 0, JSON.stringify(errors));
  } finally {
    await browser.close();
    srv.stop();
  }
  console.log('\nSUMMARY: PASS=' + pass + ' FAIL=' + fail);
  console.log('RESULT: ' + (fail === 0 ? 'PASS' : 'FAIL'));
  process.exit(fail === 0 ? 0 : 1);
}

main().catch(e => { console.error(e); process.exit(1); });
