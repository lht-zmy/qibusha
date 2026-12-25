/*
 * 七步杀 · 学堂与图鉴重构验收（docs/七步杀-学堂与图鉴重构提示词 (1).md §J）
 * 运行：node tests/school-check.js（内置静态服务自动启停，跑完即关）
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
    await page.waitForFunction(() => !!(window.QBS && QBS.School && QBS.Main), { timeout: 15000 });

    const menu = await page.evaluate(() => ({
      hasSchool: document.getElementById('app').innerHTML.indexOf('>学堂<') >= 0,
      counts: QBS.School.cardCounts(),
      chapters: QBS.School.CHAPTERS.length,
      mistakes: QBS.School.MISTAKES.length
    }));
    check('主界面入口显示「学堂」', menu.hasSchool);
    check('玩法说明 9 章 + 第 9 章 10 条错误对照', menu.chapters === 9 && menu.mistakes === 10,
      JSON.stringify({ chapters: menu.chapters, mistakes: menu.mistakes }));
    const counts = await page.evaluate(() => {
      QBS.Main.showSchool('home');
      return Array.from(document.querySelectorAll('.school-card')).map(n => n.querySelector('b').textContent);
    });
    check('学堂首页四板块齐全', counts.length === 4, JSON.stringify(counts));

    const ch9 = await page.evaluate(() => {
      QBS.Main.showSchool('play', { index: 8 });
      return document.querySelectorAll('.school-mistake-row').length;
    });
    check('第 9 章含 10 条错误 vs 正确对照', ch9 === 10, 'rows=' + ch9);

    const tabCounts = await page.evaluate(() => {
      return ['basic', 'trick', 'equip'].map(t => {
        QBS.Main.showSchool('cards', { tab: t });
        return { tab: t, rows: document.querySelectorAll('.school-card-row').length };
      });
    });
    check('卡牌说明三 tab 张数由配置表统计', tabCounts.every(x => x.rows > 0) &&
      tabCounts[0].rows === menu.counts.basic && tabCounts[1].rows === menu.counts.trick &&
      tabCounts[2].rows === menu.counts.equip, JSON.stringify(tabCounts));

    const codex = await page.evaluate(() => {
      QBS.Main.showCodex();
      return {
        tags: document.querySelectorAll('.codex-skill-tags span').length,
        axes: document.querySelectorAll('.codex-radar-svg text').length,
        sandboxBtns: document.querySelectorAll('.codex-sandbox-btn').length,
        compareOpts: document.querySelectorAll('[data-act="codex-compare"] option').length,
        infoBtn: !!document.querySelector('[data-act="codex-rating-info"]'),
        title: (document.querySelector('.codex-title') || {}).textContent || ''
      };
    });
    check('图鉴详情四类技能标签 + 六维数值标注', codex.tags >= 4 && codex.axes >= 6, JSON.stringify(codex));
    check('技能演示入口 + 对比 + 评级 ⓘ 齐备', codex.sandboxBtns > 0 && codex.compareOpts > 1 && codex.infoBtn,
      JSON.stringify(codex));
    check('面包屑「学堂 › 英雄图鉴 › {英雄}」', codex.title.indexOf('学堂 › 英雄图鉴 ›') === 0, codex.title);

    const formula = await page.evaluate(() => {
      QBS.Main.screenAction('codex-rating-info', null, null);
      return (document.querySelector('.codex-rating-info') || {}).textContent || '';
    });
    check('评级 ⓘ 展开加权公式与各维贡献', formula.indexOf('伤害×0.25') >= 0 && formula.indexOf('各维贡献') >= 0,
      formula.slice(0, 60));

    const sandbox = await page.evaluate(() => {
      QBS.Main.screenAction('codex-sandbox', { getAttribute: k => k === 'data-hero-id' ? 's1_bartender' : '0' }, null);
      return { hasIntro: document.getElementById('app').innerHTML.indexOf('这一课约 40 秒') >= 0,
               noVertical: document.querySelector('.screen-school') !== null };
    });
    check('技能演示入口卡可用且为横屏学堂页', sandbox.hasIntro && sandbox.noVertical, JSON.stringify(sandbox));

    // 两分辨率无溢出
    for (const vp of [{ width: 1920, height: 1080 }, { width: 2340, height: 1080 }]) {
      await page.setViewportSize(vp);
      const ov = await page.evaluate(() => {
        const b = document.querySelector('.school-body');
        return { x: b.scrollWidth > b.clientWidth + 2, y: b.scrollHeight > b.clientHeight + 2 };
      });
      check(vp.width + '×' + vp.height + ' 学堂页面无横向溢出', !ov.x, JSON.stringify(ov));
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
