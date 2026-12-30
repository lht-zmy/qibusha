/*
 * v1.0.23 视觉打磨回归检查（Playwright-core + Edge headless）
 * 覆盖：
 *  1. 关键新动效 class / 样式存在（扫光、按压、焦点、签到格、商品卡状态）
 *  2. 商城 / 签到 / 对局 / 图鉴无横向溢出与遮挡
 *  3. 点击页签 / 按钮能触发反馈且无 JS 报错
 *  4. 1600×900 与 844×390 两视口截图落盘到 tests/results/v1023-*.png
 * 写法对齐 tests/v1022-codex-ui-check.js；不依赖引擎内部状态，只走公开 UI。
 */
'use strict';
const path = require('path');
const fs = require('fs');
const { chromium } = require('C:/Users/Administrator/.workbuddy/binaries/node/versions/24.14.0/node_modules/playwright-core');
const ROOT = path.join(__dirname, '..');
const RESULTS = path.join(ROOT, 'tests', 'results');
fs.mkdirSync(RESULTS, { recursive: true });
const SERVER = require('./lib/qbs-server.js');

const EDGE = process.env.QBS_EDGE || 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe';
const VIEW_DESKTOP = { width: 1600, height: 900 };
const VIEW_MOBILE = { width: 844, height: 390 };

(async () => {
  const server = await SERVER.start({ port: 4203 });
  const browser = await chromium.launch({ executablePath: EDGE, headless: true });
  const errors = [];
  const passed = [];
  const failed = [];

  function check(name, cond, detail) {
    if (cond) { passed.push(name); console.log('  PASS', name); }
    else { failed.push(name + (detail ? ' — ' + detail : '')); console.log('  FAIL', name, detail || ''); }
  }

  async function newPage(view) {
    const page = await browser.newPage({ viewport: view, deviceScaleFactor: 1 });
    page.on('pageerror', e => errors.push('pageerror: ' + e.message));
    page.on('console', m => { if (m.type() === 'error') errors.push('console: ' + m.text()); });
    return page;
  }

  // 收集当前文档已加载的全部 CSS 规则文本（同源样式表可读取 cssRules）
  async function cssText(page) {
    return await page.evaluate(() => {
      return [...document.styleSheets].map(s => {
        try { return [...s.cssRules].map(r => r.cssText || '').join(' '); }
        catch (e) { return ''; }
      }).join(' ');
    });
  }

  // 横向溢出检查：文档级 scrollWidth 不应超出视口（允许 2px 四舍五入误差）
  async function noHorizontalOverflow(page, label) {
    const bad = await page.evaluate(() => ({
      sw: document.documentElement.scrollWidth,
      iw: window.innerWidth,
      sh: document.documentElement.scrollHeight,
      ih: window.innerHeight
    }));
    check(label + ' 无横向溢出', bad.sw <= bad.iw + 2, `scrollWidth=${bad.sw} innerWidth=${bad.iw}`);
    return bad;
  }

  /* ---------- 桌面视口 ---------- */
  let page = await newPage(VIEW_DESKTOP);

  // 1. 主界面：版本落款 v1.0.23，菜单条目按压/焦点样式存在
  await page.goto(server.base, { waitUntil: 'networkidle' });
  await page.waitForTimeout(400);
  await page.screenshot({ path: path.join(RESULTS, 'v1023-menu-1600.png') });
  const versionText = (await page.locator('.menu-version').first().textContent()).trim();
  check('主界面版本落款为 v1.0.23', /v1\.0\.23/.test(versionText), versionText);
  const menuCount = await page.locator('.menu-entry').count();
  check('主界面菜单条目渲染', menuCount >= 4, 'count=' + menuCount);
  let css = await cssText(page);
  check('菜单条目按压/箭头动效样式存在', /\.menu-entry[^{]*:active/.test(css) && /menu-entry-arrow/.test(css));
  check('全局焦点描边样式存在', /:focus-visible/.test(css));
  await noHorizontalOverflow(page, '主界面');

  // 2. 对局：手牌状态、ActionFX 层、出牌扫光样式；触发一次伤害/出牌事件无报错
  await page.evaluate(() => QBS.Main.start({ mode: 'duel', seed: 7 }));
  await page.waitForTimeout(500);
  const handCount = await page.locator('.hand-card').count();
  check('对局手牌渲染', handCount > 0, 'count=' + handCount);
  const fxHost = await page.locator('#qbs-action-fx').count();
  check('ActionFX 层级挂载', fxHost > 0);
  css = await cssText(page);
  check('出牌特写扫光样式存在', /qbs-play-sweep/.test(css));
  check('手牌按压态样式存在', /\.hand-card[^{]*:active/.test(css));
  check('回复座位反馈样式存在', /fx-heal/.test(css));
  check('阵亡/濒死阶段氛围样式存在', /qbs-phase-death/.test(css) && /qbs-phase-dying/.test(css));
  // 触发一次公开事件流：伤害 + 出牌，观察 fx 类短暂出现且无异常
  const fxBefore = await page.evaluate(() => {
    const g = QBS.Main.game();
    if (g && g.api && g.api.damage) g.api.damage(1, 1, 0, null, {});
    if (QBS.ActionFX) QBS.ActionFX.capture('playCard', { pid: 0, card: { card_id: 'SA_STRIKE_01', displayName: '普通开火' }, targets: [1] }, null);
    return true;
  });
  check('ActionFX 事件流可调用', fxBefore === true);
  await page.waitForTimeout(300);
  const playCard = await page.locator('.qbs-play-card').count();
  check('出牌中央特写出现', playCard > 0, 'count=' + playCard);
  await page.screenshot({ path: path.join(RESULTS, 'v1023-battle-1600.png') });
  await noHorizontalOverflow(page, '对局');

  // 3. 商城：商品卡状态样式、页签可点击切换、无溢出
  await page.goto(server.base + '?screen=shop', { waitUntil: 'networkidle' });
  await page.waitForTimeout(400);
  const heroCards = await page.locator('.qbs-ec-hero-card').count();
  check('商城商品卡渲染', heroCards > 0, 'count=' + heroCards);
  css = await cssText(page);
  check('商品卡悬停/按压样式存在', /qbs-ec-hero-card[^{]*:active/.test(css) && /qbs-ec-cos-card[^{]*:hover/.test(css));
  check('已拥有/不足状态样式存在', /is-owned/.test(css) && /is-insufficient/.test(css));
  await page.screenshot({ path: path.join(RESULTS, 'v1023-shop-1600.png') });
  await noHorizontalOverflow(page, '商城');

  // 4. 外观 → 签到页签：7 日格渲染、签到按钮、切换无报错
  await page.goto(server.base + '?screen=cosmetics', { waitUntil: 'networkidle' });
  await page.waitForTimeout(400);
  const tabCount = await page.locator('.qbs-ec-tab').count();
  check('外观页签渲染', tabCount >= 4, 'count=' + tabCount);
  await page.click('.qbs-ec-tab[data-tab="checkin"]');
  await page.waitForTimeout(300);
  const dayCount = await page.locator('.qbs-ec-checkin-day').count();
  check('签到七日格渲染', dayCount >= 7, 'count=' + dayCount);
  const signBtn = await page.locator('.qbs-ck-sign-btn, .qbs-ck-signed').count();
  check('签到按钮/已签到状态存在', signBtn > 0);
  css = await cssText(page);
  check('签到格悬停/大奖样式存在', /qbs-ec-checkin-day[^{]*:hover/.test(css) && /is-grand/.test(css));
  await page.screenshot({ path: path.join(RESULTS, 'v1023-checkin-1600.png') });
  await noHorizontalOverflow(page, '签到');

  // 5. 图鉴：可见性与卡片渲染
  await page.goto(server.base + '?screen=codex', { waitUntil: 'networkidle' });
  await page.waitForTimeout(400);
  const codexCards = await page.locator('.codex-hero, .codex-list-item, .hero-row, [class*="codex"]').count();
  check('图鉴内容渲染', codexCards > 0, 'count=' + codexCards);
  await page.screenshot({ path: path.join(RESULTS, 'v1023-codex-1600.png') });
  await noHorizontalOverflow(page, '图鉴');

  await page.close();

  /* ---------- 手机视口 844×390 ---------- */
  page = await newPage(VIEW_MOBILE);
  await page.goto(server.base, { waitUntil: 'networkidle' });
  await page.waitForTimeout(400);
  await page.screenshot({ path: path.join(RESULTS, 'v1023-menu-844.png') });
  await noHorizontalOverflow(page, '手机·主界面');

  await page.evaluate(() => QBS.Main.start({ mode: 'duel', seed: 7 }));
  await page.waitForTimeout(500);
  await page.screenshot({ path: path.join(RESULTS, 'v1023-battle-844.png') });
  await noHorizontalOverflow(page, '手机·对局');

  await page.goto(server.base + '?screen=shop', { waitUntil: 'networkidle' });
  await page.waitForTimeout(400);
  await page.screenshot({ path: path.join(RESULTS, 'v1023-shop-844.png') });
  await noHorizontalOverflow(page, '手机·商城');

  await page.close();
  await browser.close();
  server.stop();

  console.log('\n===== v1.0.23 视觉打磨检查结果 =====');
  console.log('PASS ' + passed.length + ' / FAIL ' + failed.length + ' / JS错误 ' + errors.length);
  if (failed.length || errors.length) {
    if (failed.length) console.log('失败项:\n' + failed.map(f => ' - ' + f).join('\n'));
    if (errors.length) console.log('JS 错误:\n' + errors.slice(0, 12).map(e => ' - ' + e).join('\n'));
    process.exit(1);
  }
  console.log('全部通过 ✔');
})().catch(e => { console.error(e); process.exit(1); });
