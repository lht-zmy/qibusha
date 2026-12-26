/*
 * 七步杀 · 学堂图鉴 / 卡牌说明 / 结算胜负弹窗验收
 * 运行：node tests/school-and-result-check.js（内置静态服务自动启停，跑完即关）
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
  const errors = [];
  page.on('pageerror', e => errors.push(String(e)));
  try {
    await page.goto(srv.base + 'index.html', { waitUntil: 'networkidle' });
    await page.waitForFunction(() => !!(window.QBS && QBS.School && QBS.Main), { timeout: 15000 });

    // ① 学堂 -> 英雄图鉴，不回退主界面且可点选英雄
    const heroes = await page.evaluate(() => {
      QBS.UIRouter.reset(); QBS.Main.showMenu();
      QBS.Main.showSchool('home');
      QBS.Main.screenAction('school-tab', { getAttribute: () => 'heroes' }, null);
      const screen = document.querySelector('#app > div').className;
      const listCount = document.querySelectorAll('.codex-name, .codex-skill, .codex-radar-svg text').length;
      const name = (document.querySelector('.codex-name') || {}).textContent || '';
      QBS.Main.screenAction('codex-next', null, null);
      const name2 = (document.querySelector('.codex-name') || {}).textContent || '';
      return { screen, listCount, name, name2, top: QBS.UIRouter.top() && QBS.UIRouter.top().id };
    });
    check('学堂「英雄图鉴」正常进入且可切换英雄、不回退主界面',
      heroes.screen.indexOf('screen-codex') >= 0 && heroes.listCount > 0 &&
      heroes.name && heroes.name2 && heroes.name !== heroes.name2 && heroes.top === 'school-heroes',
      JSON.stringify(heroes));

    // ② 卡牌说明三 tab 6/15/25，全部为本作名与本作解释
    const cards = await page.evaluate(() => {
      const out = {};
      for (const tab of ['basic', 'trick', 'equip']) {
        QBS.Main.showSchool('cards', { tab });
        out[tab] = {
          rows: document.querySelectorAll('.school-card-row').length,
          titles: Array.from(document.querySelectorAll('.school-card-title')).map(x => x.textContent),
          text: document.getElementById('app').innerText
        };
      }
      return out;
    });
    check('卡牌说明三 tab 张数由本作牌池统计 6 / 15 / 25',
      cards.basic.rows === 6 && cards.trick.rows === 15 && cards.equip.rows === 25,
      JSON.stringify({ basic: cards.basic.rows, trick: cards.trick.rows, equip: cards.equip.rows }));
    const trickPlain = await page.evaluate(() => {
      QBS.Main.showSchool('cards', { tab: 'trick' });
      const rows = Array.from(document.querySelectorAll('.school-card-row'));
      var plainOf = function (r) {
        return Array.from(r.querySelectorAll('.school-card-info > div')).filter(function (d) {
          return /^① /.test(d.textContent);
        }).map(function (d) { return d.textContent; }).join('|');
      };
      return { count: rows.length,
               hasOldEffect: rows.some(r => plainOf(r).includes('原【')),
               hasNewPlain: rows.some(r => plainOf(r).includes('抵消一张锦囊牌的效果')) };
    });
    check('锦囊牌解释全部为本作白话（无原锦囊效果原文）',
      trickPlain.count === 15 && !trickPlain.hasOldEffect && trickPlain.hasNewPlain &&
      cards.trick.titles.some(t => t.includes('他手之刃') || t.includes('信仰征用') || t.includes('真理交锋')),
      JSON.stringify({ trickPlain, titles: cards.trick.titles.slice(0, 5) }));
    check('装备牌为真实装备而非身份牌，且含范围示意',
      !cards.equip.text.includes('主公') && !cards.equip.text.includes('忠臣') &&
      !cards.equip.text.includes('反贼') && cards.equip.text.includes('范围示意'),
      JSON.stringify(cards.equip.titles.slice(0, 5)));

    // ③ 术语链接可跳转
    const jump = await page.evaluate(() => {
      QBS.Main.showSchool('cards', { tab: 'basic' });
      const link = document.querySelector('[data-act="school-card-jump"][data-name-key="card.dodge"]');
      if (!link) return { found: false };
      link.click();
      return { found: true, focus: document.querySelectorAll('.school-card-row.is-focus').length,
               tab: (document.querySelector('.school-tab.is-on') || {}).textContent };
    });
    check('牌名术语链接可跳转到对应说明', jump.found && jump.focus === 1, JSON.stringify(jump));

    // ④ 结算胜负弹窗 + 两个按钮
    const lose = await page.evaluate(async () => {
      QBS.UIRouter.reset(); QBS.Main.showMenu();
      QBS.Main.start({ mode: 'identity5', seed: 7 });
      const g = QBS.Main.game();
      // 阵营判定：强制玩家为忠臣、反贼胜 → 必判负（文档 3.7-G1 反向）
      g.raw.identities[0] = 'loyalist'; g.raw.players[0].role = 'loyalist';
      g.raw.gameOver = true; g.raw.winner = 'rebel'; g.raw.winnerPid = 1;
      await new Promise(r => setTimeout(r, 900));
      const m = document.getElementById('qbs-result-modal');
      return {
        text: m ? m.innerText : '',
        buttons: m ? Array.from(m.querySelectorAll('[data-act]')).map(b => b.getAttribute('data-act')) : [],
        top: QBS.UIRouter.top() && QBS.UIRouter.top().id
      };
    });
    check('失败弹出「很遗憾你失败了」及返回主界面/再来一局',
      lose.text.includes('很遗憾你失败了') && lose.buttons.includes('result-menu') &&
      lose.buttons.includes('result-again') && lose.top === 'result-modal', JSON.stringify(lose));

    const backMenu = await page.evaluate(() => {
      document.querySelector('[data-act="result-menu"]').click();
      return { modal: !!document.getElementById('qbs-result-modal'),
               fx: !!document.getElementById('qbs-action-fx'),
               top: QBS.UIRouter.top() && QBS.UIRouter.top().id };
    });
    check('点「返回主界面」弹窗与战报零残留',
      !backMenu.modal && !backMenu.fx && backMenu.top === 'menu', JSON.stringify(backMenu));

    const win = await page.evaluate(async () => {
      QBS.Main.start({ mode: 'duel', seed: 7 });
      const g = QBS.Main.game();
      g.raw.gameOver = true; g.raw.winner = 'duelist'; g.raw.winnerPid = 0;
      await new Promise(r => setTimeout(r, 900));
      return (document.getElementById('qbs-result-modal') || {}).innerText || '';
    });
    check('获胜弹出「恭喜获胜」', win.includes('恭喜获胜'), win.slice(0, 60));

    const again = await page.evaluate(async () => {
      document.querySelector('[data-act="result-again"]').click();
      await new Promise(r => setTimeout(r, 200));
      return { modal: !!document.getElementById('qbs-result-modal'),
               over: QBS.Main.game().raw.gameOver,
               top: QBS.UIRouter.top() && QBS.UIRouter.top().id };
    });
    check('点「再来一局」正常开新局且弹窗关闭',
      !again.modal && !again.over && again.top === 'battle', JSON.stringify(again));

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
