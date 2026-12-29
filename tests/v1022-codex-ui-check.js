/*
 * v1.0.22 · 英雄图鉴界面重构 + 外观装备（积分）实测
 * 覆盖：
 *  A. 布局：右列模块无重叠；「技能速读」「外观装备」按钮不重叠且可点中；顶栏筛选/搜索/排序与「对比英雄」可点中
 *  B. 可读性：技能标签 / 定位说明 / 熟练度 / 评级说明 等文字均为深色（对比宣纸底可读），不存在黄字浅底
 *  C. 交互：赛季筛选、排序、对比英雄、搜索框（change/回车）都能生效并保持选中值
 *  D. 外观装备：外观弹层说明用途；积分解锁扣分并入账本流水；已解锁可装备/切换；积分不足不扣分并提示；刷新后保持
 *  E. 装备生效：图鉴立绘装帧 class + 角标；进入对局后座位头像同样带装帧 class
 *  F. 签到浮标不在图鉴页残留
 * 运行：node tests/v1022-codex-ui-check.js
 */
'use strict';
const fs = require('fs');
const path = require('path');
const { chromium } = require('C:/Users/Administrator/.workbuddy/binaries/node/versions/24.14.0/node_modules/playwright-core');
const ROOT = path.resolve(__dirname, '..');
const OUT = path.join(__dirname, 'results');
const EDGE = process.env.QBS_EDGE || 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe';
let pass = 0, fail = 0;
function assert(cond, label, detail) {
  if (cond) { pass++; console.log('  [PASS] ' + label + (detail ? ' :: ' + detail : '')); }
  else { fail++; console.log('  [FAIL] ' + label + (detail ? ' :: ' + detail : '')); }
}
function lum(rgb) {
  const m = String(rgb).match(/rgba?\((\d+),\s*(\d+),\s*(\d+)/);
  if (!m) return 0;
  return (0.299 * Number(m[1]) + 0.587 * Number(m[2]) + 0.114 * Number(m[3])) / 255;
}
(async () => {
  const srv = await require('./lib/qbs-server').start({ port: 4188 });
  const browser = await chromium.launch({ executablePath: EDGE, headless: true });
  const page = await browser.newPage({ viewport: { width: 1600, height: 900 } });
  const errors = [];
  page.on('pageerror', e => errors.push('PAGEERROR ' + e.message));
  page.on('console', m => { if (m.type() === 'error') errors.push('CONSOLE ' + m.text()); });
  await page.goto(srv.base + '?screen=codex', { waitUntil: 'networkidle' });
  await page.waitForTimeout(400);

  console.log('—— A. 布局 ——');
  const layout = await page.evaluate(() => {
    const right = document.querySelector('.codex-right');
    const kids = [...right.children].map(el => ({ cls: String(el.className), r: el.getBoundingClientRect() }));
    const overlaps = [];
    for (let i = 0; i < kids.length; i++) for (let j = i + 1; j < kids.length; j++) {
      const a = kids[i].r, b = kids[j].r;
      if (a.width && b.width && a.height && b.height && a.left < b.right - 1 && b.left < a.right - 1 && a.top < b.bottom - 1 && b.top < a.bottom - 1) overlaps.push([kids[i].cls, kids[j].cls]);
    }
    const hit = el => { const b = el.getBoundingClientRect(); const t = document.elementFromPoint(b.x + b.width / 2, b.y + b.height / 2); return !!(t && (t === el || el.contains(t) || (t.closest && t.closest('[data-act]') === el))); };
    const btns = [...document.querySelectorAll('.codex-actions button')].map(el => ({ txt: el.textContent.trim(), hit: hit(el), r: el.getBoundingClientRect().toJSON() }));
    const controls = [...document.querySelectorAll('.codex-bar select, .codex-bar input, .codex-compare-row select')].map(el => ({ act: el.getAttribute('data-act'), hit: hit(el) }));
    const title = document.querySelector('.codex-title');
    const cs = getComputedStyle(title);
    const inView = el => { const b = el.getBoundingClientRect(); return b.left >= 0 && b.right <= 1600 && b.top >= 0 && b.bottom <= 900; };
    const allIn = ['.codex-bar', '.codex-left', '.codex-right', '.codex-actions', '.codex-analytics', '.codex-radar', '.codex-mastery'].every(s => { const el = document.querySelector(s); return el && inView(el); });
    return { overlaps, btns, controls, titleOverflow: title.scrollWidth > title.clientWidth + 1, titleH: title.getBoundingClientRect().height, allIn,
      actionGap: btns.length === 2 ? Math.round(btns[1].r.left - btns[0].r.right) : -1 };
  });
  assert(layout.overlaps.length === 0, '右列各模块互不重叠', JSON.stringify(layout.overlaps));
  assert(layout.btns.length === 2 && layout.btns.every(b => b.hit), '「技能速读」「外观装备」均独立可点中', layout.btns.map(b => b.txt + ':' + b.hit).join(' | '));
  assert(layout.actionGap >= 8, '两按钮之间留有间距不重叠', 'gap=' + layout.actionGap + 'px');
  assert(layout.controls.every(c => c.hit), '顶栏赛季/搜索/排序与「对比英雄」均未被遮挡可点', JSON.stringify(layout.controls));
  assert(!layout.titleOverflow && layout.titleH <= 40, '标题单行不折行', 'h=' + Math.round(layout.titleH));
  assert(layout.allIn, '关键模块都在 1600×900 舞台内');

  console.log('—— B. 可读性（文字对比度） ——');
  const colors = await page.evaluate(() => {
    const pick = s => { const el = document.querySelector(s); if (!el) return null; const c = getComputedStyle(el); return { color: c.color, bg: c.backgroundColor }; };
    return { tag: pick('.codex-skill-tags span'), sandbox: pick('.codex-sandbox-btn'), positioning: pick('.codex-positioning'), mastery: pick('.codex-mastery-label'),
      ratingLabel: pick('.codex-rating-label'), text: pick('.codex-skill-text'), info: pick('.codex-info-btn'), compare: pick('.codex-compare-row') };
  });
  let colorOk = true, colorDetail = [];
  Object.keys(colors).forEach(k => {
    const c = colors[k];
    if (!c) return;
    const l = lum(c.color);
    colorDetail.push(k + '=' + Math.round(l * 100));
    if (l > 0.5) colorOk = false; // 深色底文字（亮度>50% 视为浅色字）
  });
  assert(colorOk, '所有标签/说明文字均为深色字（非黄字浅底）', colorDetail.join(' '));

  console.log('—— C. 筛选 / 排序 / 对比 / 搜索 交互 ——');
  await page.selectOption('[data-act="codex-season"]', 'S1');
  await page.waitForTimeout(200);
  let st = await page.evaluate(() => ({ page: document.querySelector('.codex-page').textContent, sel: document.querySelector('[data-act="codex-season"]').value }));
  assert(/\/ 07 · s1/.test(st.page) && st.sel === 'S1', '赛季筛选 S1 生效并保持选中', st.page + ' sel=' + st.sel);
  await page.selectOption('[data-act="codex-season"]', 'ALL');
  await page.waitForTimeout(200);
  await page.selectOption('[data-act="codex-sort"]', 'rating');
  await page.waitForTimeout(200);
  st = await page.evaluate(() => ({ name: document.querySelector('.codex-name').textContent, sel: document.querySelector('[data-act="codex-sort"]').value, rating: document.querySelector('.codex-rating-val').textContent }));
  assert(st.sel === 'rating' && (st.rating === 'S+'), '排序「评级降序」生效并保持选中（首位应为 S+）', JSON.stringify(st));
  await page.selectOption('[data-act="codex-sort"]', 'default');
  await page.waitForTimeout(200);
  const cmpVal = await page.evaluate(() => { const el = document.querySelector('[data-act="codex-compare"]'); return el.options[1].value; });
  await page.selectOption('[data-act="codex-compare"]', cmpVal);
  await page.waitForTimeout(250);
  st = await page.evaluate(() => ({ val: document.querySelector('[data-act="codex-compare"]').value, polys: document.querySelectorAll('.codex-radar-svg polygon').length, opts: document.querySelector('[data-act="codex-compare"]').options.length }));
  assert(st.val === cmpVal && st.polys === 5, '「对比英雄」选中生效（下拉保持值 + 雷达叠加对比多边形）', JSON.stringify(st));
  await page.screenshot({ path: path.join(OUT, 'codex-v1022-compare.png') });
  await page.selectOption('[data-act="codex-compare"]', '');
  await page.waitForTimeout(200);
  await page.fill('.codex-search', '班吉');
  await page.keyboard.press('Enter');
  await page.waitForTimeout(250);
  st = await page.evaluate(() => ({ page: document.querySelector('.codex-page').textContent, name: document.querySelector('.codex-name').textContent }));
  assert(/\/ 01 ·/.test(st.page) && st.name === '班吉', '搜索「班吉」回车后生效', st.page + ' ' + st.name);
  await page.fill('.codex-search', '');
  await page.keyboard.press('Enter');
  await page.waitForTimeout(200);

  console.log('—— D. 外观装备：积分解锁 / 装备 / 不足提示 ——');
  await page.evaluate(() => { const s = QBS.Ledger.getState(); s.points = 150; QBS.Ledger.save(); QBS.Render.renderCodex(); });
  await page.waitForTimeout(150);
  await page.click('.codex-app-btn');
  await page.waitForTimeout(250);
  let modal = await page.evaluate(() => ({
    open: !!document.querySelector('.codex-skin-mask'),
    pts: Number(document.querySelector('.codex-skin-points b').textContent),
    cards: document.querySelectorAll('.codex-skin-card').length,
    tip: document.querySelector('.codex-skin-tip').textContent,
    hasManage: !!document.querySelector('[data-act="codex-appearance-manage"]')
  }));
  assert(modal.open && modal.cards === 4, '点击「外观装备」打开外观弹层（4 档装帧）', JSON.stringify({ open: modal.open, cards: modal.cards }));
  assert(/积分/.test(modal.tip) && /立绘装帧/.test(modal.tip) && /卡面/.test(modal.tip), '弹层内写清用途（积分解锁立绘装帧 + 卡面/卡背）');
  assert(modal.pts === 150 && modal.hasManage, '显示当前积分余额与「管理卡面·卡背装备」入口', 'pts=' + modal.pts);
  await page.screenshot({ path: path.join(OUT, 'codex-v1022-skin-modal.png') });
  await page.click('[data-act="codex-skin-buy"][data-skin-id="gold"]');
  await page.waitForTimeout(250);
  let after = await page.evaluate(() => ({ pts: Number(document.querySelector('.codex-skin-points b').textContent), frame: document.querySelector('.codex-art-frame').className,
    st: (() => { const s = QBS.Ledger.getState(); return { points: s.points, owned: s.heroSkinOwned, eq: s.heroSkinEquipped, log: s.ledgerLog.slice(-1)[0] }; })() }));
  assert(after.st.points === 70 && after.pts === 70, '解锁「鎏金典藏」扣 80 积分（150→70）', 'points=' + after.st.points);
  assert(after.st.owned.indexOf('gold') >= 0 && after.st.log && after.st.log.event === 'buy_hero_skin' && after.st.log.pointsBefore === 150 && after.st.log.pointsAfter === 70, '解锁写入账本流水（buy_hero_skin，前后余额正确）');
  assert(/skin-gold/.test(after.frame), '解锁即装备：图鉴立绘框带上 skin-gold', after.frame);
  // 积分不足：星穹圣辉 360 > 70
  await page.click('[data-act="codex-skin-buy"][data-skin-id="star"]');
  await page.waitForTimeout(250);
  let poor = await page.evaluate(() => ({ msg: (document.querySelector('.codex-skin-msg') || {}).textContent || '', pts: QBS.Ledger.getState().points, owned: QBS.Ledger.getState().heroSkinOwned }));
  assert(/积分不足/.test(poor.msg) && poor.pts === 70 && poor.owned.indexOf('star') < 0, '积分不足时不扣分并提示', poor.msg + ' pts=' + poor.pts);
  // 切换到默认再切回鎏金（已拥有不重复扣分）
  await page.click('[data-act="codex-skin-equip"][data-skin-id="default"]');
  await page.waitForTimeout(200);
  let eqd = await page.evaluate(() => ({ frame: document.querySelector('.codex-art-frame').className, pts: QBS.Ledger.getState().points }));
  assert(!/skin-gold/.test(eqd.frame) && eqd.pts === 70, '切换回「原画本色」不扣分', eqd.frame);
  await page.click('[data-act="codex-skin-equip"][data-skin-id="gold"]');
  await page.waitForTimeout(200);
  eqd = await page.evaluate(() => ({ frame: document.querySelector('.codex-art-frame').className, pts: QBS.Ledger.getState().points }));
  assert(/skin-gold/.test(eqd.frame) && eqd.pts === 70, '已解锁装帧再次「装备」不重复扣分', eqd.frame + ' pts=' + eqd.pts);
  await page.screenshot({ path: path.join(OUT, 'codex-v1022-after-buy.png') });
  await page.click('.codex-skin-close');
  await page.waitForTimeout(200);
  st = await page.evaluate(() => ({ modal: !!document.querySelector('.codex-skin-mask'), frame: document.querySelector('.codex-art-frame').className, ribbon: (document.querySelector('.skin-ribbon') || {}).textContent || '', chip: document.querySelector('.codex-app-btn small').textContent }));
  assert(!st.modal && /skin-gold/.test(st.frame) && st.ribbon === '鎏金典藏' && /70/.test(st.chip), '关闭弹层后立绘框生效 + 角标 + 按钮积分同步', JSON.stringify(st));
  // 刷新后保持
  await page.reload({ waitUntil: 'networkidle' });
  await page.waitForTimeout(400);
  st = await page.evaluate(() => ({ frame: document.querySelector('.codex-art-frame').className, pts: QBS.Ledger.getState().points, sk: QBS.Ledger.getEquippedHeroSkin('s1_bartender') }));
  assert(/skin-gold/.test(st.frame) && st.pts === 70 && st.sk === 'gold', '刷新后装帧与积分保持（持久化）', JSON.stringify(st));
  await page.screenshot({ path: path.join(OUT, 'codex-v1022-skin-equipped.png') });

  console.log('—— E. 对局内座位头像装备生效 ——');
  await page.evaluate(() => QBS.Main.start({ mode: 'identity5', humanHeroId: 's1_bartender', seed: 20260122 }));
  await page.waitForTimeout(500);
  st = await page.evaluate(() => ({ selfAv: (document.querySelector('.seat.is-self .seat-avatar') || {}).className || '', anyGold: document.querySelectorAll('.seat-avatar.skin-gold').length }));
  assert(/skin-gold/.test(st.selfAv) && st.anyGold >= 1, '对局座位头像带上已装备的装帧 class', JSON.stringify(st));
  await page.screenshot({ path: path.join(OUT, 'codex-v1022-battle-seat-skin.png') });
  // 其他英雄未装备 -> 无 skin-gold
  st = await page.evaluate(() => { const others = [...document.querySelectorAll('.seat:not(.is-self) .seat-avatar')].map(e => e.className); return { others }; });
  assert(st.others.every(c => !/skin-/.test(c)) , '未装备该装帧的其他英雄头像不受影响', JSON.stringify(st.others));

  console.log('—— F. 图鉴页不残留签到浮标 ——');
  await page.goto(srv.base + '?screen=codex', { waitUntil: 'networkidle' });
  await page.waitForTimeout(300);
  st = await page.evaluate(() => { const c = document.getElementById('qbs-ec-checkin-entry'); return { display: c ? getComputedStyle(c).display : 'gone', mask: !!document.querySelector('.codex-skin-mask') }; });
  assert(st.display === 'none' || st.display === 'gone', '图鉴页隐藏主界面签到浮标', st.display);
  assert(!st.mask, '重新进入图鉴默认不弹外观层');

  assert(errors.length === 0, '全程无 JS 报错', errors.join(' || ').slice(0, 300));
  await browser.close(); srv.stop();
  console.log('\n==== v1022-codex-ui-check: ' + pass + ' PASS / ' + fail + ' FAIL ====');
  process.exit(fail ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
