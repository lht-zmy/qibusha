/*
 * 七步杀 v1.0.5 · 五轮真实浏览器试玩
 * 运行：node tests/rebuild-playtest.js
 * 依赖：playwright-core + 本机 Microsoft Edge；内置静态服务自动启停，跑完即关
 */
'use strict';

const fs = require('fs');
const path = require('path');
const { chromium } = require('C:/Users/Administrator/.workbuddy/binaries/node/versions/24.14.0/node_modules/playwright-core');

const ROOT = path.resolve(__dirname, '..');
const OUT = path.join(__dirname, 'results');
let BASE = process.env.QBS_URL || 'http://127.0.0.1:4173/';
const EDGE = process.env.QBS_EDGE || 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe';
const report = { version: '1.0.5', base: BASE, rounds: [], failures: [], resourceErrors: [], pageErrors: [] };
fs.mkdirSync(OUT, { recursive: true });

let browser;
let currentRound = null;

function round(id, title) {
  currentRound = { id, title, pass: 0, fail: 0, checks: [] };
  report.rounds.push(currentRound);
  console.log('\n===== ' + id + ' · ' + title + ' =====');
}
function check(name, condition, detail) {
  const item = { name, pass: !!condition, detail: detail == null ? '' : String(detail) };
  currentRound.checks.push(item);
  if (condition) currentRound.pass++;
  else {
    currentRound.fail++;
    report.failures.push(currentRound.id + ': ' + name + (detail ? ' — ' + detail : ''));
  }
  console.log('  [' + (condition ? 'PASS' : 'FAIL') + '] ' + name + (detail ? ' — ' + detail : ''));
  if (!condition) throw new Error(name + (detail ? ' — ' + detail : ''));
}
async function makePage(viewport) {
  const page = await browser.newPage({ viewport: viewport || { width: 844, height: 390 } });
  page.on('pageerror', e => report.pageErrors.push(e.message));
  page.on('console', msg => { if (msg.type() === 'error') report.pageErrors.push(msg.text()); });
  page.on('response', response => {
    if (response.status() >= 400) report.resourceErrors.push(response.status() + ' ' + response.url());
  });
  return page;
}
async function open(page, screen) {
  await page.goto(BASE + (screen ? '?screen=' + screen : ''), { waitUntil: 'networkidle' });
  await page.evaluate(() => document.fonts && document.fonts.ready);
  await page.waitForTimeout(120);
}
async function demo(page) {
  await open(page, 'demo');
  await page.waitForSelector('.hand-card', { timeout: 15000 });
  const ok = await page.evaluate(() => {
    const s = QBS.Render.lastState();
    return s.pending && s.pending.type === 'play' && s.pending.pid === s.self;
  });
  if (!ok) throw new Error('demo is not in self play phase');
}
async function shot(page, name) {
  await page.screenshot({ path: path.join(OUT, name + '.png'), fullPage: true });
}
async function state(page) {
  return page.evaluate(() => QBS.Render.lastState());
}
async function legal(page, cardName) {
  return page.evaluate(name => {
    const s = QBS.Render.lastState();
    const a = (s.legal || []).find(x => x.type === 'play' && x.cardName === name);
    if (!a) return null;
    const c = s.players[s.self].hand.find(x => x.uid === a.cardUid);
    return { action: a, card: c, handBefore: s.players[s.self].hand.length };
  }, cardName);
}
async function drag(page, uid, target) {
  const card = await page.locator('.hand-card[data-uid="' + uid + '"]').boundingBox();
  if (!card) throw new Error('card has no bounding box: ' + uid);
  const from = { x: card.x + card.width / 2, y: card.y + card.height / 2 };
  await page.mouse.move(from.x, from.y);
  await page.mouse.down();
  await page.mouse.move(target.x, target.y, { steps: 16 });
  await page.mouse.up();
  await page.waitForTimeout(450);
}
async function dragToSeat(page, uid, pid) {
  const seat = await page.locator('.seat[data-pid="' + pid + '"]').first().boundingBox();
  if (!seat) throw new Error('seat has no bounding box: ' + pid);
  await drag(page, uid, { x: seat.x + seat.width / 2, y: seat.y + seat.height / 2 });
}
async function dragToCenter(page, uid) {
  const zone = await page.locator('[data-role="play-zone"]').boundingBox();
  if (!zone) throw new Error('play zone has no bounding box');
  await drag(page, uid, { x: zone.x + zone.width / 2, y: zone.y + zone.height / 2 });
}
async function removed(page, uid) {
  return page.evaluate(id => {
    const s = QBS.Render.lastState();
    return !s.players[s.self].hand.some(c => c.uid === id);
  }, uid);
}
async function appLayout(page) {
  return page.evaluate(() => {
    const app = document.querySelector('#app').getBoundingClientRect();
    const seats = [...document.querySelectorAll('.seat')].map(n => {
      const r = n.getBoundingClientRect();
      return { left: r.left, top: r.top, right: r.right, bottom: r.bottom };
    });
    const cards = [...document.querySelectorAll('.hand-card')]
      .filter(n => getComputedStyle(n).display !== 'none')
      .map(n => n.getBoundingClientRect());
    return {
      viewport: [innerWidth, innerHeight],
      cover: Math.abs(app.left) < 2 && Math.abs(app.top) < 2 &&
        Math.abs(app.right - innerWidth) < 2 && Math.abs(app.bottom - innerHeight) < 2,
      seats: seats.length,
      seatsOutside: seats.filter(r => r.left < app.left - 2 || r.top < app.top - 2 ||
        r.right > app.right + 2 || r.bottom > app.bottom + 2).length,
      handInside: cards.every(r => r.bottom <= app.bottom + 2),
      handBottom: cards.length ? Math.max(...cards.map(r => r.bottom)) : 0,
      labels: [...document.querySelectorAll('.zone-label,.pile-label')].map(n => n.textContent.trim())
    };
  });
}
async function selectDiscardDirect(page, extra, preserveUid) {
  const info = await page.evaluate(() => {
    const s = QBS.Render.lastState();
    return { need: s.pending.need, uids: s.players[s.self].hand.map(c => c.uid) };
  });
  if (preserveUid) info.uids = info.uids.filter(uid => uid !== preserveUid);
  const count = Math.min(info.uids.length, info.need + (extra ? 1 : 0));
  for (let i = 0; i < count; i++) {
    await page.locator('.hand-card[data-uid="' + info.uids[i] + '"]').click();
    await page.waitForTimeout(45);
  }
  return info;
}
async function enterDiscard(page) {
  await demo(page);
  await page.locator('[data-act="turn-end"]').click();
  await page.waitForTimeout(180);
  const s = await state(page);
  check('结束出牌进入弃牌阶段', s.pending && s.pending.type === 'discard' && s.pending.need > 1,
    s.pending && ('need=' + s.pending.need));
  return s.pending.need;
}

async function r1() {
  round('R1', '启动、真实选将、横屏视口与资源加载');
  const page = await makePage();
  await open(page);
  check('主界面加载', await page.locator('.menu-primary').count() === 1);
  check('主界面覆盖完整手机横屏', (await appLayout(page)).cover);
  check('本地字体已加载', await page.evaluate(() => document.fonts.check('16px "QBS Sans"') && document.fonts.check('16px "QBS Serif"')));
  check('横屏时不显示旋转提示', await page.locator('.rotate-hint').evaluate(n => getComputedStyle(n).display === 'none'));
  await shot(page, 'r1-menu-phone');
  await page.locator('[data-act="menu-start"]').click();
  await page.waitForSelector('.mode-card');
  check('三种模式入口完整', await page.locator('.mode-card').count() === 3);
  await shot(page, 'r1-modes-phone');
  await page.locator('.mode-go[data-mode="duel"]').click();
  await page.waitForSelector('.select-card');
  check('单挑提供五名候选英雄', await page.locator('.select-card').count() === 5);
  await shot(page, 'r1-select-phone');
  await page.locator('.select-card [data-act="select-hero"]').first().click();
  await page.waitForSelector('.hand-card');
  check('真实选将后进入双人对局', await page.locator('.seat').count() === 2);
  check('对局全屏且座位无出屏', (await appLayout(page)).cover && (await appLayout(page)).seatsOutside === 0);
  await shot(page, 'r1-duel-phone');
  await page.close();
}

async function r2() {
  round('R2', '点击、目标拖牌、中央拖牌与群体牌');
  let page = await makePage();
  await demo(page);
  let pick = await legal(page, 'strike');
  const target = pick.action.targets.find(pid => pid !== 0);
  await page.locator('.hand-card[data-uid="' + pick.action.cardUid + '"]').click();
  await page.locator('[data-act="use-card"]').click();
  await page.locator('.seat[data-pid="' + target + '"]').first().click();
  check('点击目标后确认键立即启用', await page.locator('[data-act="confirm"]').evaluate(n => !n.classList.contains('disabled')));
  await page.locator('[data-act="confirm"]').click();
  await page.waitForTimeout(350);
  check('点击选牌→目标→确认完成出牌', await removed(page, pick.action.cardUid));
  await page.close();

  page = await makePage();
  await demo(page);
  pick = await legal(page, 'strike');
  const dropPid = pick.action.targets.find(pid => pid !== 0);
  await dragToSeat(page, pick.action.cardUid, dropPid);
  check('真实拖到敌方座位立即出牌', await removed(page, pick.action.cardUid));
  await shot(page, 'r2-strike-drag');
  await page.close();

  page = await makePage();
  await demo(page);
  pick = await legal(page, 'barrage');
  check('群体牌引擎给出全部其他角色', pick.card.targeting === 'all_other' && pick.action.targets.length === 4,
    JSON.stringify(pick.action.targets));
  await dragToCenter(page, pick.action.cardUid);
  check('群体牌拖到中央无需单目标即可结算', await removed(page, pick.action.cardUid));
  check('群体牌未残留单目标选择', await page.evaluate(() => QBS.UIState.targetPid == null));
  await shot(page, 'r2-group-card');
  await page.close();
}

async function r3() {
  round('R3', '装备更换与详情、响应、严格弃牌');
  let page = await makePage();
  await demo(page);
  let gatling = await legal(page, 'gatling');
  await dragToCenter(page, gatling.action.cardUid);
  check('武器上滑装备成功', await removed(page, gatling.action.cardUid));
  check('武器槽显示完整名称', (await page.locator('.equip-weapon').innerText()).includes(gatling.action.displayName),
    gatling.action.displayName);
  let revolver = await legal(page, 'revolver');
  await dragToCenter(page, revolver.action.cardUid);
  check('更换武器后槽位名称刷新', (await page.locator('.equip-weapon').innerText()).includes(revolver.action.displayName),
    revolver.action.displayName);
  await page.locator('.equip-weapon').click();
  await page.waitForSelector('.detail-overlay.show');
  await page.waitForTimeout(280);
  const detailText = await page.locator('[data-role="detail-card"]').innerText();
  check('装备详情含名称与效果', detailText.includes(revolver.action.displayName) && detailText.includes(revolver.card.effect));
  const detailBox = await page.locator('.detail-stack .hero-card--detail').boundingBox();
  check('手机横屏详情卡足够大且完整在屏内', detailBox.width >= 150 && detailBox.y >= 0 && detailBox.y + detailBox.height <= 390,
    JSON.stringify(detailBox));
  check('已装备牌不显示“选用此牌”', await page.locator('[data-role="detail-card"] [data-act="use-card"]').count() === 0);
  await shot(page, 'r3-equip-detail');
  await page.locator('[data-role="detail-card"] [data-act="close-detail"]').click();

  const armor = await legal(page, 'vine_armor');
  await dragToCenter(page, armor.action.cardUid);
  check('防具槽显示完整名称', (await page.locator('.equip-armor').innerText()).includes(armor.action.displayName));
  const mount = await legal(page, 'flame_moto');
  await dragToCenter(page, mount.action.cardUid);
  check('坐骑槽显示完整名称', (await page.locator('.equip-horseMinus').innerText()).includes(mount.action.displayName),
    mount.action.displayName);
  await page.locator('.equip-horseMinus').click();
  await page.waitForSelector('.detail-overlay.show');
  await page.waitForTimeout(280);
  const mountDetail = await page.locator('[data-role="detail-card"]').innerText();
  check('坐骑详情含名称与效果', mountDetail.includes(mount.action.displayName) && mountDetail.includes(mount.card.effect));
  await shot(page, 'r3-mount-detail');
  await page.close();

  page = await makePage();
  const need = await enterDiscard(page);
  await page.locator('[data-act="turn-end"]').click();
  await page.waitForTimeout(120);
  check('弃牌不足时不能提交', (await state(page)).pending.type === 'discard');
  const direct = await selectDiscardDirect(page, true);
  check('直接点选不能超过弃牌数量', await page.evaluate(() => QBS.UIState.selectedDiscard.length) === need,
    'need=' + need + ', attempted=' + (need + 1));
  await page.locator('[data-act="turn-end"]').click();
  await page.waitForTimeout(300);
  check('严格选满后完成弃牌', (await state(page)).pending.type !== 'discard');
  check('弃牌后手牌数等于体力上限', (await state(page)).players[0].hand.length === direct.uids.length - need);
  await page.close();

  page = await makePage();
  const quickNeed = await enterDiscard(page);
  const quickState = await state(page);
  const quickUids = quickState.players[0].hand.slice(0, quickNeed).map(c => c.uid);
  for (const uid of quickUids) {
    await page.locator('.hand-card[data-uid="' + uid + '"]').click();
  }
  check('快速连续点选数量准确', await page.evaluate(() => QBS.UIState.selectedDiscard.length) === quickNeed,
    'need=' + quickNeed);
  await page.locator('[data-act="turn-end"]').click();
  await page.waitForTimeout(300);
  check('最后一张选完后立即可确认弃牌', (await state(page)).pending.type !== 'discard');
  check('确认后对局继续运行', !(await state(page)).gameOver && (await state(page)).players.length === 5);
  await page.close();

  page = await makePage();
  await demo(page);
  let responded = false;
  const seenLogs = new Set();
  for (let i = 0; i < 360 && !responded; i++) {
    const s = await state(page);
    const logText = await page.locator('[data-role="log-list"]').textContent().catch(() => '');
    if (logText) seenLogs.add(logText);
    if (s.gameOver) break;
    if (s.pending && s.pending.pid === s.self) {
      if (s.pending.type === 'respond') {
        const pendant = (s.legal || []).find(a => a.type === 'respond' && a.cardUid === 'CK_PENDANT_01');
        if (pendant) {
          await dragToCenter(page, pendant.cardUid);
          responded = await removed(page, pendant.cardUid);
          check('响应牌真实上滑打出', responded);
          break;
        }
        await page.locator('[data-act="turn-end"]').click();
      } else if (s.pending.type === 'play') {
        await page.locator('[data-act="turn-end"]').click();
      } else if (s.pending.type === 'discard') {
        await selectDiscardDirect(page, false, 'CK_PENDANT_01');
        await page.locator('[data-act="turn-end"]').click();
      } else if (s.pending.type === 'choose') {
        await page.locator('[data-act="choose"]').first().click();
      }
    }
    await page.waitForTimeout(100);
  }
  check('在完整行动链中等到吊坠响应窗口', responded, '未在限定步数内出现');
  check('响应过程无技能分发异常', ![...seenLogs].join('\n').includes('[skill:'));
  await shot(page, 'r3-response');
  await page.close();
}

async function r4() {
  round('R4', '2/5/8 人局、多横屏比例与视觉边界');
  const viewports = [
    { width: 844, height: 390 },
    { width: 1280, height: 720 },
    { width: 1920, height: 1080 },
    { width: 2560, height: 1440 }
  ];
  const modes = [['duel', 2], ['battle', 5], ['identity8', 8]];
  for (const viewport of viewports) {
    const page = await makePage(viewport);
    for (const [screen, seats] of modes) {
      await open(page, screen);
      await page.waitForSelector('.hand-card');
      const layout = await appLayout(page);
      const tag = viewport.width + 'x' + viewport.height + ' ' + screen;
      check(tag + ' 覆盖完整视口', layout.cover);
      check(tag + ' 座位数量与边界', layout.seats === seats && layout.seatsOutside === 0,
        'seats=' + layout.seats + ', outside=' + layout.seatsOutside);
      check(tag + ' 手牌不被底边裁切', layout.handInside, 'bottom=' + layout.handBottom.toFixed(1));
      check(tag + ' 中央区域有中文标签', ['牌堆', '弃牌堆', '出牌区', '判定区'].every(x => layout.labels.includes(x)),
        layout.labels.join('/'));
      if (viewport.width === 844 || (viewport.width === 1920 && screen === 'identity8')) {
        await shot(page, 'r4-' + screen + '-' + viewport.width);
      }
    }
    await page.close();
  }
}

async function r5() {
  round('R5', '完整 AI 终局、控制台、404 与技能异常');
  const page = await makePage({ width: 1280, height: 720 });
  await open(page, 'battle');
  await page.waitForSelector('.hand-card');
  await page.locator('[data-act="settings"]').click();
  await page.locator('[data-field="speed"]').selectOption('180');
  await page.locator('[data-field="level"]').selectOption('3');
  await page.locator('[data-field="fxlevel"]').selectOption('0');
  await page.locator('[data-set="apply"]').click();
  await page.waitForSelector('.hand-card');
  let actions = 0;
  let final = null;
  const logs = new Set();
  for (let i = 0; i < 1200; i++) {
    const s = await state(page);
    const logText = await page.locator('[data-role="log-list"]').textContent().catch(() => '');
    if (logText) logs.add(logText);
    if (s.gameOver) { final = s; break; }
    if (s.pending && s.pending.pid === s.self) {
      if (s.pending.type === 'discard') {
        const uids = s.players[s.self].hand.slice(0, s.pending.need).map(c => c.uid);
        await page.evaluate(ids => QBS.Main.dispatch({ type: 'discard', pid: 0, cardUids: ids }), uids);
      } else {
        await page.evaluate(() => {
          const s = QBS.Render.lastState();
          QBS.Main.dispatch(QBS.AI.aiDecide(s, s.self, 3));
        });
      }
      actions++;
    }
    await page.waitForTimeout(55);
  }
  check('浏览器内完整对局正常终局', !!final, 'actions=' + actions);
  check('终局存在有效胜方', !!(final && final.winner), final && final.winner);
  check('完整终局无技能分发异常', ![...logs].join('\n').includes('[skill:'));
  check('全流程无资源 404/加载失败', report.resourceErrors.length === 0, report.resourceErrors.slice(0, 5).join(' | '));
  check('全流程无页面脚本异常', report.pageErrors.length === 0, report.pageErrors.slice(0, 5).join(' | '));
  await shot(page, 'r5-game-over');
  await page.close();
}

(async () => {
  const srv = await require('./lib/qbs-server').start({ port: 4173 });
  BASE = srv.base;
  report.base = BASE;
  const started = Date.now();
  browser = await chromium.launch({ executablePath: EDGE, headless: true });
  const only = (process.env.QBS_ROUNDS || '').split(',').filter(Boolean).map(x => x.trim().toUpperCase());
  for (const fn of [r1, r2, r3, r4, r5]) {
    if (only.length && only.indexOf(fn.name.toUpperCase()) < 0) continue;
    try { await fn(); }
    catch (e) {
      if (!report.failures.some(x => x.startsWith(currentRound.id + ':'))) {
        currentRound.fail++;
        report.failures.push(currentRound.id + ': ' + e.message);
      }
      console.error('  [ABORT] ' + currentRound.id + ' — ' + e.message);
      // Close any remaining pages from the failed round; later rounds use fresh pages.
      for (const context of browser.contexts()) await context.close().catch(() => {});
    }
  }
  await browser.close();
  srv.stop();
  report.elapsedMs = Date.now() - started;
  report.summary = {
    pass: report.rounds.reduce((n, r) => n + r.pass, 0),
    fail: report.rounds.reduce((n, r) => n + r.fail, 0)
  };
  fs.writeFileSync(path.join(OUT, 'rebuild-playtest-report.json'), JSON.stringify(report, null, 2));
  const lines = ['七步杀 v1.0.5 五轮真实浏览器试玩', ''];
  report.rounds.forEach(r => lines.push(r.id + ' ' + r.title + ': PASS ' + r.pass + ' / FAIL ' + r.fail));
  lines.push('', '总断言: PASS ' + report.summary.pass + ' / FAIL ' + report.summary.fail,
    '资源错误: ' + report.resourceErrors.length, '页面异常: ' + report.pageErrors.length,
    'RESULT: ' + (report.summary.fail ? 'FAIL' : 'PASS'));
  fs.writeFileSync(path.join(OUT, 'rebuild-playtest-summary.txt'), lines.join('\n'));
  console.log('\n' + lines.join('\n'));
  process.exit(report.summary.fail ? 1 : 0);
})().catch(async e => {
  console.error(e);
  if (browser) await browser.close().catch(() => {});
  process.exit(1);
});
