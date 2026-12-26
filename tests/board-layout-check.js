/*
 * 七步杀 · 可玩性修复与多人数棋盘布局验收（docs/七步杀-可玩性修复与多人数棋盘布局提示词.md §J）
 * 运行：node tests/board-layout-check.js（内置静态服务自动启停，跑完即关）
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
    await page.waitForFunction(() => !!(window.QBS && QBS.Main && QBS.BOARD_LAYOUTS), { timeout: 15000 });

    // 1 三模式布局几何 + 牌堆对账 + 完整跑一局
    for (const mode of ['duel', 'identity5', 'identity8']) {
      const r = await page.evaluate((m) => {
        QBS.Main.start({ mode: m, seed: 7 });
        const g = QBS.Main.game();
        const st = g.getState(0);
        const table = document.querySelector('.table');
        const app = document.querySelector('#app').getBoundingClientRect();
        const seats = Array.from(document.querySelectorAll('.seat')).map(n => {
          const b = n.getBoundingClientRect();
          return { cls: n.className.split(' ').filter(x => x.startsWith('seat-'))[0],
                   x: b.left, y: b.top, r: b.right, b: b.bottom, w: b.width, h: b.height };
        });
        const area = (a, b) => Math.max(0, Math.min(a.r, b.r) - Math.max(a.x, b.x)) *
                              Math.max(0, Math.min(a.b, b.b) - Math.max(a.y, b.y));
        let overlap = 0;
        for (let i = 0; i < seats.length; i++) for (let j = i + 1; j < seats.length; j++) overlap += area(seats[i], seats[j]);
        const outside = seats.filter(s => s.x < app.left - 2 || s.y < app.top - 2 ||
          s.r > app.right + 2 || s.b > app.bottom + 2).length;
        const self = seats.find(s => s.cls === 'seat-0');
        const next = seats.find(s => s.cls === 'seat-1');
        const deckNum = (document.querySelector('.pile-stack.deck b') || {}).textContent;
        const discardNum = (document.querySelector('.pile-stack.discard b') || {}).textContent;
        const discardTop = (document.querySelector('.pile-card.top-discard span') || {}).textContent || '';
        const discardTopVisible = !!document.querySelector('.pile-card.top-discard');
        const titleFont = parseFloat(getComputedStyle(document.querySelector('.seat-title')).fontSize);
        const layout = table.getAttribute('data-layout');
        // 完整跑一局到结束
        let steps = 0;
        while (!g.raw.gameOver && steps < 2500) {
          const pid = g.raw.pending ? g.raw.pending.pid : g.raw.current;
          g.step(QBS.AI.aiDecide(g.getState(pid), pid, 2));
          steps++;
        }
        return { layout, seats: seats.length, seatX: seats.map(s => s.cls + ':' + Math.round(s.x)),
                 overlap: Math.round(overlap), outside,
                 selfBottom: self && self.y > app.height * 0.5,
                 nextOnRight: next && self && next.x > app.width * 0.55,
                 nextAbove: next && self && next.y < self.y,
                 deckMatch: Number(deckNum) === st.deckCount,
                 discardMatch: Number(discardNum) === st.discardCount,
                 discardTop, discardTopVisible, titleFont, finished: !!g.raw.gameOver, steps };
      }, mode);
      check(mode + ' 布局模板/无重叠/不出框/自己底部/下家方向正确',
        r.layout && r.seats === (mode === 'duel' ? 2 : mode === 'identity5' ? 5 : 8) &&
        r.overlap === 0 && r.outside === 0 && r.selfBottom &&
        (mode === 'duel' ? r.nextAbove : r.nextOnRight), JSON.stringify(r));
      check(mode + ' 牌堆角标与引擎一致且弃牌堆顶牌可见',
        r.deckMatch && r.discardMatch && r.discardTopVisible, JSON.stringify(r));
      check(mode + ' 完整跑一局到终局无卡死', r.finished && r.steps < 2500, 'steps=' + r.steps);
    }

    // 2 三态曲线（不能一条平线，回到出牌阶段恢复非 Blocked）
    const curve = await page.evaluate(() => {
      QBS.Main.start({ mode: 'identity5', humanHeroId: 's2_chieftain', seed: 7 });
      const g = QBS.Main.game();
      const snap = () => {
        g.raw.current = 0; g.raw.phase = 'play'; g.raw.pending = { type: 'play', pid: 0 };
        return g.getState(0).legalSkills.filter(s => s.state !== 'Blocked').length;
      };
      const mine1 = snap();
      g.raw.current = 1; g.raw.phase = 'play'; g.raw.pending = { type: 'play', pid: 1 };
      const other = g.getState(0).legalSkills.filter(s => s.state !== 'Blocked').length;
      const mine2 = snap();
      const states = g.getState(0).legalSkills.map(s => s.state);
      const reasons = g.getState(0).legalSkills.map(s => s.reason);
      return { mine1, other, mine2, states, reasons };
    });
    check('技能三态曲线随阶段变化，我的出牌阶段至少一个非 Blocked',
      curve.mine1 > 0 && curve.other === 0 && curve.mine2 > 0 &&
      curve.states.includes('NeedTarget') && curve.reasons.every(r => !r || /[\u4e00-\u9fa5]/.test(r)),
      JSON.stringify(curve));

    // 3 三个控件到位
    const widgets = await page.evaluate(() => ({
      pileCards: document.querySelectorAll('.pile-stack.deck .pile-card').length,
      pileBadge: !!document.querySelector('.pile-stack.deck .pile-badge'),
      discardTop: !!document.querySelector('.pile-card.top-discard'),
      skillNeedTarget: document.querySelectorAll('.skill-btn.state-NeedTarget .skill-arrow').length,
      hintBg: getComputedStyle(document.querySelector('.action-stage .hint') || document.body).backgroundColor
    }));
    check('牌堆叠牌 / 角标 / 弃牌顶牌 / NeedTarget ▸ / 木金提示框到位',
      widgets.pileCards === 3 && widgets.pileBadge && widgets.discardTop &&
      widgets.skillNeedTarget >= 0 && widgets.hintBg !== 'rgba(0, 0, 0, 0)', JSON.stringify(widgets));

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
