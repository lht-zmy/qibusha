/*
 * 七步杀 · 技能提示框不遮挡座位/手牌验收（选目标可点所有座位）
 * 运行：node tests/skill-param-no-overlap-check.js（内置静态服务自动启停，跑完即关）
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
  const page = await browser.newPage({ viewport: { width: 1078, height: 500 } });
  const errors = [];
  page.on('pageerror', e => errors.push(String(e)));
  try {
    await page.goto(srv.base + 'index.html', { waitUntil: 'networkidle' });
    await page.waitForFunction(() => !!(window.QBS && QBS.Main && QBS.SkillUX), { timeout: 15000 });

    for (const vp of [{ width: 844, height: 390 }, { width: 1078, height: 500 },
                      { width: 1280, height: 720 }, { width: 1920, height: 1080 }]) {
      await page.setViewportSize(vp);
      await page.waitForTimeout(120);
      const res = await page.evaluate(() => {
        QBS.Main.start({ mode: 'identity5', humanHeroId: 's1_cowboy', seed: 7 });
        const g = QBS.Main.game();
        g.raw.current = 0; g.raw.phase = 'play'; g.raw.pending = { type: 'play', pid: 0 };
        QBS.Render.render(g.getState(0));
        const Data = QBS.Core.Data;
        Data.skillById['qbs_target_check'] = {
          skill_id: 'qbs_target_check', trigger: 'BEFORE_USE_CARD', type: 'normal',
          condition: 'always', cost: 'discard_hand:1', limit_domain: 'PER_TURN',
          effects: ['EFF_CHOICE:TARGET']
        };
        Data.lang.skills['qbs_target_check'] = { name: '决斗', text: '测试选目标' };
        const me = g.raw.players[0];
        if (me.heroId !== 's1_cowboy') { me.heroId = 's1_cowboy'; }
        me.skills = (Data.heroById['s1_cowboy'] && Data.heroById['s1_cowboy'].skills) || [];
        if (me.skills.indexOf('qbs_target_check') < 0) me.skills.push('qbs_target_check');
        QBS.Render.render(g.getState(0));
        const btn = document.querySelector('.skill-btn[data-skill-id="qbs_target_check"]');
        if (!btn) return { error: 'no button' };
        btn.click();
        const card = document.querySelector('.hand-card.param-legal');
        if (!card) return { error: 'no legal card' };
        card.click();
        const bar = document.getElementById('skill-param');
        const r = bar.getBoundingClientRect();
        const area = (a, b) => Math.max(0, Math.min(a.right, b.right) - Math.max(a.left, b.left)) *
                              Math.max(0, Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top));
        let seatOverlap = 0, handOverlap = 0, seatCount = 0;
        document.querySelectorAll('.seat').forEach(n => { seatCount++; seatOverlap += area(r, n.getBoundingClientRect()); });
        document.querySelectorAll('.hand-card').forEach(n => { handOverlap += area(r, n.getBoundingClientRect()); });
        // 实际点选最靠上的座位（y 最小）
        const seats = Array.from(document.querySelectorAll('.seat'));
        seats.sort((a, b) => a.getBoundingClientRect().top - b.getBoundingClientRect().top);
        const topSeat = seats[0];
        const sr = topSeat.getBoundingClientRect();
        const hit = document.elementFromPoint(sr.left + sr.width / 2, sr.top + sr.height / 2);
        const topSeatClickable = !!(hit && hit.closest && hit.closest('.seat'));
        if (topSeatClickable) topSeat.click();
        return {
          prompt: (bar.querySelector('.skill-param-copy') || {}).textContent || '',
          rect: { x: Math.round(r.x), y: Math.round(r.y), w: Math.round(r.width), h: Math.round(r.height),
                  bottom: Math.round(r.bottom), right: Math.round(r.right) },
          seatOverlap: Math.round(seatOverlap), handOverlap: Math.round(handOverlap),
          seatCount, topSeatClickable,
          selected: document.querySelectorAll('.seat.param-selected').length,
          clipped: r.top < 0 || r.bottom > innerHeight + 1 || r.left < 0 || r.right > innerWidth + 1
        };
      });
      check(vp.width + '×' + vp.height + ' 提示框不遮座位/手牌且不裁切，上排座位可点',
        !res.error && !res.clipped && res.seatOverlap === 0 && res.handOverlap === 0 &&
        res.topSeatClickable && res.selected >= 1, JSON.stringify(res));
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
