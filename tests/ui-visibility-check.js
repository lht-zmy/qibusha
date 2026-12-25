/*
 * 七步杀 · 牌面四层 / 层级治理 / StatusPill 验收
 * 运行：node tests/ui-visibility-check.js（内置静态服务自动启停，跑完即关）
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
  const errors = [], warns = [];
  page.on('pageerror', e => errors.push(String(e)));
  page.on('console', m => { if (m.type() === 'warning' || m.type() === 'error') warns.push(m.text()); });
  try {
    await page.goto(srv.base + 'index.html', { waitUntil: 'networkidle' });
    await page.waitForFunction(() => !!(window.QBS && QBS.Main && QBS.Render), { timeout: 15000 });
    await page.evaluate(() => {
      QBS.Main.start({ mode: 'duel', seed: 7 });
      const g = QBS.Main.game();
      g.raw.current = 1;
      g.raw.pending = { type: 'play', pid: 1 };
      QBS.Render.render(g.getState(0));
    });

    const face = await page.evaluate(() => {
      const hand = document.querySelector('.hand-card');
      return {
        hasEffectSlot: !!hand.querySelector('.card-effect-slot'),
        hasAlias: !!hand.querySelector('.card-alias'),
        text: hand.innerText || '',
        hasMarkersLayer: !!document.querySelector('[data-role="hand"]')
      };
    });
    check('牌面无效果文本 / 无 orig_name 原名', !face.hasEffectSlot && !face.hasAlias &&
      face.text.indexOf('原【') < 0 && face.text.indexOf('·') < 0, JSON.stringify(face));

    const pill = await page.evaluate(() => {
      const node = document.getElementById('qbs-status-pill');
      const bar = document.querySelector('.action-stage .action-bar');
      return { pill: node ? node.textContent : '', bar: bar ? bar.innerHTML : '' };
    });
    check('他人回合操作区整块隐藏，StatusPill 显示昵称等待',
      pill.bar === '' && /等待 .+ 出牌|等待 .+ 行动/.test(pill.pill), JSON.stringify(pill));

    const resp = await page.evaluate(() => {
      const g = QBS.Main.game();
      g.raw.current = 0;
      g.raw.pending = { type: 'respond', pid: 0, allow: 'dodge', canDecline: true, timeoutMs: 12000 };
      QBS.Render.render(g.getState(0));
      return { pill: !!document.getElementById('qbs-status-pill'), respBar: !!document.querySelector('.qbs-resp-bar') };
    });
    check('询问条弹出时 StatusPill 自动隐藏，不同时出现两处等待',
      !resp.pill && resp.respBar, JSON.stringify(resp));

    const bounds = await page.evaluate(() => {
      const g = QBS.Main.game();
      QBS.DisplayResolver.debug.showBounds = true;
      QBS.Render.render(g.getState(0));
      const on = document.querySelectorAll('.qbs-bounds-mark').length;
      QBS.DisplayResolver.debug.showBounds = false;
      QBS.Render.render(g.getState(0));
      return { on, off: document.querySelectorAll('.qbs-bounds-mark').length };
    });
    check('ui.showBounds 开启有描边、关闭零残留', bounds.on > 0 && bounds.off === 0, JSON.stringify(bounds));
    check('正常对局 [ghost-panel] 告警 0 条', warns.filter(w => w.indexOf('[ghost-panel]') >= 0).length === 0);

    const zoom = await page.evaluate(() => {
      const g = QBS.Main.game();
      const c = g.getState(0).players[0].hand[0];
      return QBS.Render.zoomHtml(c, g.getState(0));
    });
    check('长按放大层提供完整效果说明', zoom.length > 40 && zoom.indexOf('zoom-title') >= 0, 'len=' + zoom.length);

    for (const vp of [{ width: 1920, height: 1080 }, { width: 2340, height: 1080 }]) {
      await page.setViewportSize(vp);
      const ov = await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth + 2);
      check(vp.width + '×' + vp.height + ' 无页面横向溢出', !ov);
    }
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
