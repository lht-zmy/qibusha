/*
 * 七步杀 · 文案与显示名浏览器 6 条验收
 * 运行：node tests/ui-copy-browser.js（内置静态服务自动启停，跑完即关）
 * 产物：tests/results/ui-copy/
 */
'use strict';

const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');
const { chromium } = require('C:/Users/Administrator/.workbuddy/binaries/node/versions/24.14.0/node_modules/playwright-core');

const OUT = path.join(__dirname, 'results', 'ui-copy');
const EDGE = process.env.QBS_EDGE || 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe';
fs.mkdirSync(OUT, { recursive: true });

let pass = 0, fail = 0;
function check(name, cond, detail) {
  if (cond) { pass++; console.log('  [PASS] ' + name + (detail ? ' :: ' + detail : '')); }
  else { fail++; console.log('  [FAIL] ' + name + (detail ? ' :: ' + detail : '')); }
}

async function main() {
  const srv = await require('./lib/qbs-server').start({ port: 4173 });
  const BASE = srv.base;
  const browser = await chromium.launch({ executablePath: EDGE, headless: true });
  const context = await browser.newContext({ viewport: { width: 1280, height: 720 }, deviceScaleFactor: 1 });
  const page = await context.newPage();
  const pageErrors = [];
  const consoleWarns = [];
  const resourceErrors = [];
  page.on('pageerror', e => pageErrors.push(String(e)));
  page.on('console', m => { if (m.type() === 'warning' || m.type() === 'error') consoleWarns.push(m.text()); });
  page.on('response', r => { if (r.status() >= 400) resourceErrors.push(r.status() + ' ' + r.url()); });

  try {
    await page.goto(BASE + 'index.html', { waitUntil: 'networkidle' });
    await page.waitForFunction(() => !!(window.QBS && QBS.DisplayResolver && QBS.Main && QBS.Render), { timeout: 15000 });

    // 触发等价于「他手之刃」的 choose（与 cards.js EFF_BORROWED_BLADE 结构化选项一致）
    const setup = await page.evaluate(() => {
      QBS.Main.start({ mode: 'identity5', humanHeroId: 's1_cowboy', seed: 12345 });
      const g = QBS.Main.game();
      const names = g.raw.players.map(p => p.displayName);
      const options = [
        { kind: 'strike', victim: 1, action: 'action.strike', params: { target: 1, card: '开火' } },
        { kind: 'strike', victim: 2, action: 'action.strike', params: { target: 2, card: '开火' } },
        { kind: 'give', action: 'action.give_weapon', params: { target: 0 } }
      ];
      g.raw.pending = { type: 'choose', pid: 0, prompt: { key: 'prompt.borrowed_blade', params: {} }, options: options };
      QBS.Render.render(g.getState(0));
      return {
        names,
        barText: (document.querySelector('.action-bar.choose-bar') || {}).innerText || '',
        buttons: Array.from(document.querySelectorAll('.action-bar.choose-bar .choose-opt')).map(b => b.textContent),
        debugNode: !!document.getElementById('qbs-debug-actions')
      };
    });
    await page.screenshot({ path: path.join(OUT, '01-borrowed-blade-1280.png') });

    // 1. 屏幕上不出现英文标识、下划线 key、冒号拼接文本
    const visible = await page.evaluate(() => {
      const nodes = document.querySelectorAll('#app .action-bar, #app .qbs-resp-bar, #app .seat, #app .qbs-broadcast');
      return Array.from(nodes).map(n => n.innerText || '').join('\n');
    });
    const hasKey = /[a-z][a-z0-9_]*\.[a-z0-9_]+/i.test(visible);
    const hasColonP = /:\s*P\d/.test(visible);
    const hasP = /\bP\d\b/.test(visible);
    check('对局界面零英文 key / 冒号拼接 / P\\d', !hasKey && !hasColonP && !hasP,
      JSON.stringify({ hasKey, hasColonP, hasP }));

    // 2. 牌辅助提示显示昵称，禁止 P1/P3/P4
    const targetName = setup.names[1];
    check('选择项显示「对 ' + targetName + ' 使用【开火】」',
      setup.buttons.some(t => t === '对' + targetName + '使用【开火】') && !setup.buttons.join('|').match(/\bP\d\b/),
      JSON.stringify(setup.buttons));

    // 3. debug.showLegalActions 默认关闭，开关切换后调试块 DOM 完全不存在/存在
    check('debug.showLegalActions 默认关闭且调试块不存在', setup.debugNode === false);
    const toggle = await page.evaluate(() => {
      const g = QBS.Main.game();
      QBS.Debug.showLegalActions = true;
      QBS.Render.render(g.getState(0));
      const on = document.getElementById('qbs-debug-actions');
      const onText = on ? on.textContent : '';
      QBS.Debug.showLegalActions = false;
      QBS.Render.render(g.getState(0));
      return { onText, offNode: !!document.getElementById('qbs-debug-actions') };
    });
    check('打开调试层仅小字说明且文案为中文，关闭后 DOM 不存在',
      /可选目标/.test(toggle.onText) && !/P\d|[a-z_]+\.[a-z_]+/.test(toggle.onText) && toggle.offNode === false,
      JSON.stringify(toggle));

    // 4. 故意删掉 i18n key：中文默认文案 + [i18n-miss] 告警，不显示 key
    const miss = await page.evaluate(() => {
      const g = QBS.Main.game();
      QBS.DisplayResolver.resetWarnings();
      delete (QBS.LANG_ZH.ui || {})['prompt.borrowed_blade'];
      g.raw.pending = { type: 'choose', pid: 0,
        prompt: { key: 'prompt.zzz_missing_key', params: {} },
        options: [{ kind: 'x', action: 'action.strike', params: { target: 1, card: '开火' } }] };
      QBS.Render.render(g.getState(0));
      return {
        hint: (document.querySelector('.action-bar.choose-bar .hint') || {}).textContent || '',
        warnings: QBS.DisplayResolver.missingWarnings().slice()
      };
    });
    check('缺失 key 降级中文默认 + [i18n-miss] 告警且不回显 key',
      miss.hint === '请选择' && miss.warnings.indexOf('prompt.zzz_missing_key') >= 0 &&
      consoleWarns.some(w => w.indexOf('[i18n-miss] key=prompt.zzz_missing_key') >= 0),
      JSON.stringify({ hint: miss.hint, warnings: miss.warnings }));

    // 5. 超长按钮文案不溢出、不截断（两视口）
    for (const vp of [{ width: 844, height: 390 }, { width: 1280, height: 720 }]) {
      await page.setViewportSize(vp);
      const overflow = await page.evaluate(() => {
        const g = QBS.Main.game();
        const long = '对' + QBS.DisplayResolver.player(1, g.getState(0)) + '使用【他手之刃】并交出全部手牌与装备且立即结算额外伤害';
        g.raw.pending = { type: 'choose', pid: 0, prompt: { key: 'prompt.choose', params: {} },
          options: [{ kind: 'long', template: long, params: {} }] };
        QBS.Render.render(g.getState(0));
        const btn = document.querySelector('.action-bar.choose-bar .choose-opt');
        const bar = document.querySelector('.action-bar.choose-bar');
        return {
          btnOverflow: btn.scrollWidth > btn.clientWidth + 1,
          barOverflow: bar.scrollWidth > bar.clientWidth + 1,
          text: btn.textContent,
          maxWidth: getComputedStyle(btn).maxWidth
        };
      });
      check('超长按钮 ' + vp.width + '×' + vp.height + ' 不溢出不截断',
        !overflow.btnOverflow && !overflow.barOverflow, JSON.stringify(overflow));
    }
    await page.setViewportSize({ width: 1280, height: 720 });
    await page.screenshot({ path: path.join(OUT, '02-long-button-1280.png') });

    // 6. CI 扫描复现拦截
    const ci = execFileSync(process.execPath, [path.join(__dirname, 'ui-copy-check.js')], { encoding: 'utf8' });
    check('CI 扫描当前代码库 PASS', /RESULT: PASS/.test(ci));
    const fixture = path.join(OUT, 'fixture');
    fs.mkdirSync(fixture, { recursive: true });
    fs.writeFileSync(path.join(fixture, 'hit.js'),
      "var a = 'trick.borrowed_blade';\nvar b = 'strike:P1';\nvar c = '对{target}使用【开火】';\n");
    let fixtureBlocked = false;
    try {
      execFileSync(process.execPath, [path.join(__dirname, 'ui-copy-check.js'), '--fixture', fixture], { encoding: 'utf8' });
      fixtureBlocked = true;
    } catch (e) { fixtureBlocked = false; }
    fs.rmSync(fixture, { recursive: true, force: true });
    check('CI 夹具复现拦下 trick.borrowed_blade', fixtureBlocked);

    check('无页面异常与资源 404', pageErrors.length === 0 && resourceErrors.length === 0,
      JSON.stringify({ pageErrors, resourceErrors }));
  } finally {
    await browser.close();
    srv.stop();
  }
  console.log('\nSUMMARY: PASS=' + pass + ' FAIL=' + fail);
  console.log('RESULT: ' + (fail === 0 ? 'PASS' : 'FAIL'));
  process.exit(fail === 0 ? 0 : 1);
}

main().catch(e => { console.error(e); process.exit(1); });
