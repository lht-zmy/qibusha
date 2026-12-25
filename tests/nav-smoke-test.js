/*
 * 七步杀 · 导航栈冒烟测试（对应学堂提示词 V1.1 A.7 NavSmokeTest）
 * 运行：node tests/nav-smoke-test.js（内置静态服务自动启停，跑完即关）
 */
'use strict';

const path = require('path');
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
  const errors = [];
  page.on('pageerror', e => errors.push(String(e)));
  try {
    await page.goto(srv.base + 'index.html', { waitUntil: 'networkidle' });
    await page.waitForFunction(() => !!(window.QBS && QBS.UIRouter && QBS.Main), { timeout: 15000 });

    const routes = [
      { act: 'menu-entry', entry: 'hero_codex', back: 'codex-back', id: 'school-home' },
      { act: 'menu-start', entry: null, back: 'modes-back', id: 'modes' },
      { act: 'menu-entry', entry: 'hero_shop', back: 'shop-back', id: 'economy-shop' },
      { act: 'menu-entry', entry: 'card_cosmetics', back: 'cos-back', id: 'economy-cosmetics' }
    ];
    for (const r of routes) {
      for (let i = 0; i < 3; i++) {
        const opened = await page.evaluate(({ act, entry, id }) => {
          QBS.UIRouter.reset();
          QBS.Main.showMenu();
          if (act === 'menu-start') QBS.Main.screenAction('menu-start', null, null);
          else QBS.Main.screenAction('menu-entry', { getAttribute: () => entry }, null);
          const d = QBS.UIRouter.dump();
          return { top: d.stack[d.stack.length - 1], depth: d.stack.length, expect: id };
        }, r);
        check('Open ' + r.id + ' 第' + (i + 1) + '次：栈深度与实例唯一',
          opened.depth === 2 && opened.top && opened.top.id === opened.expect, JSON.stringify(opened));
        const back = await page.evaluate((backAct) => {
          QBS.Main.screenAction(backAct, null, null);
          const d = QBS.UIRouter.dump();
          const top = d.stack[d.stack.length - 1];
          const residue = d.stack.reduce((n, l) => n + l.timers + l.subs, 0);
          return { depth: d.stack.length, topId: top && top.id, residue, alive: !!document.getElementById('app') && !document.getElementById('app').innerHTML.includes('[QBS]') };
        }, r.back);
        check('HandleBack ' + r.id + ' 第' + (i + 1) + '次：回到菜单且清理归零',
          back.depth === 1 && back.topId === 'menu' && back.residue === 0 && back.alive,
          JSON.stringify(back));
      }
    }

    // 静置 5s 不自动关闭
    await page.evaluate(() => { QBS.UIRouter.reset(); QBS.Main.showMenu(); QBS.Main.showCodex(); });
    await page.waitForTimeout(5000);
    const still = await page.evaluate(() => QBS.UIRouter.dump().stack.slice(-1)[0]);
    check('Open 静置 5s 界面仍 Active（不自动关闭）', still && still.id === 'codex', JSON.stringify(still));

    // Esc 回到上一层，不退出游戏
    await page.keyboard.press('Escape');
    const esc = await page.evaluate(() => QBS.UIRouter.dump().stack.slice(-1)[0]);
    check('Esc 走 HandleBack 回到上一层，不退出', esc && esc.id === 'menu', JSON.stringify(esc));

    // 空栈双按：只提示，不触发退出回调
    const emptyBack = await page.evaluate(() => {
      QBS.UIRouter.reset();
      let quitCalls = 0, toastCalls = 0;
      QBS.UIRouter.setQuitHandler(() => { quitCalls++; }, () => { toastCalls++; });
      QBS.UIRouter.handleBack();
      const first = { quitCalls, toastCalls };
      QBS.UIRouter.handleBack();
      return { first, second: { quitCalls, toastCalls } };
    });
    check('空栈第一次返回只提示，2 秒内第二次才退出',
      emptyBack.first.toastCalls === 1 && emptyBack.first.quitCalls === 0 &&
      emptyBack.second.toastCalls === 1 && emptyBack.second.quitCalls === 1,
      JSON.stringify(emptyBack));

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
