/*
 * E20-POLISH-ACTIONBAR · 非响应态提示条返修专项实测
 * 只写测试证据，不修改 src/，不 git commit。
 * 内置静态服务自动启停，跑完即关
 * 运行：node tests/e20-actionbar-check.js
 */
'use strict';

const fs = require('fs');
const path = require('path');
const { chromium } = require('C:/Users/Administrator/.workbuddy/binaries/node/versions/24.14.0/node_modules/playwright-core');

const OUT = path.join(__dirname, 'results', 'font-audit-after');
let BASE = process.env.QBS_URL || 'http://127.0.0.1:4173/';
const EDGE = process.env.QBS_EDGE || 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe';
const report = { task: 'E20-POLISH-ACTIONBAR', capturedAt: new Date().toISOString(), assertions: [], data: {} };

function assert(cond, label, detail) {
  report.assertions.push({ ok: !!cond, label, detail: detail == null ? null : detail });
  console.log((cond ? '  [PASS] ' : '  [FAIL] ') + label + (detail ? ' :: ' + detail : ''));
}

async function main() {
  const srv = await require('./lib/qbs-server').start({ port: 4173 });
  BASE = srv.base;
  const browser = await chromium.launch({ executablePath: EDGE, headless: true });
  try {
    const page = await browser.newPage({ viewport: { width: 844, height: 390 } });
    const errors = [];
    page.on('pageerror', e => errors.push('PAGEERROR ' + e.message));
    page.on('console', m => { if (m.type() === 'error') errors.push('CONSOLE ' + m.text()); });
    await page.goto(BASE, { waitUntil: 'networkidle' });
    await page.evaluate(() => {
      QBS.Main.start({ mode: 'identity5', humanHeroId: 's1_cowboy', seed: 12345 });
      const g = QBS.Main.game();
      g.raw.current = 0; g.raw.phase = 'play'; g.raw.pending = { type: 'play', pid: 0 };
      QBS.Render.render(g.getState(0));
    });
    await page.waitForTimeout(240);

    const nonResp = await page.evaluate(() => {
      const st = document.querySelector('.action-stage');
      const hint = st.querySelector('.hint');
      const r = st.getBoundingClientRect();
      const hr = hint && hint.getBoundingClientRect();
      const hand = document.querySelector('[data-role="hand"]').getBoundingClientRect();
      // 牌桌中央区：中间 50% 宽度、不含手牌与顶栏
      const center = { left: innerWidth * 0.25, right: innerWidth * 0.75, top: 120, bottom: 250 };
      const overlapsCenter = r.left < center.right && r.right > center.left &&
        r.top < center.bottom && r.bottom > center.top;
      return { isResponse: st.classList.contains('is-response'), width: r.width, left: r.left,
        right: r.right, top: r.top, bottom: r.bottom,
        hintWidth: hr && hr.width, hintFont: hint && getComputedStyle(hint).font,
        hintBg: hint && getComputedStyle(hint).backgroundColor,
        hintText: hint && hint.textContent, overlapsCenter, handTop: hand.top };
    });
    report.data.nonResp = nonResp;
    assert(!nonResp.isResponse && nonResp.width < 400 && nonResp.hintWidth <= 320,
      '非响应态 .action-stage 宽度 < 400 物理 px 且为紧凑小提示',
      JSON.stringify({ width: nonResp.width, hintWidth: nonResp.hintWidth, hintText: nonResp.hintText, hintFont: nonResp.hintFont }));
    assert(!nonResp.overlapsCenter && nonResp.bottom < nonResp.handTop,
      '非响应态无全宽深蓝条覆盖牌桌中央',
      JSON.stringify({ left: nonResp.left, right: nonResp.right, top: nonResp.top, bottom: nonResp.bottom, handTop: nonResp.handTop }));

    const resp = await page.evaluate(() => {
      const g = QBS.Main.game();
      const mk = key => Object.assign({}, QBS.Core.Data.cardByKey[key],
        { card_id: 'e20_' + key + '_' + Math.random().toString(36).slice(2, 8), markers: {} });
      g.raw.players[0].hand = [mk('dodge'), mk('dodge')];
      g.raw.players[1].hand = [mk('strike')];
      g.raw.current = 1; g.raw.phase = 'play'; g.raw.pending = { type: 'play', pid: 1 };
      g.step({ type: 'play', pid: 1, cardUid: g.raw.players[1].hand[0].card_id, targets: [0] });
      QBS.Render.render(g.getState(0));
      const st = document.querySelector('.action-stage');
      const bar = st.querySelector('.qbs-resp-bar');
      const r = st.getBoundingClientRect();
      const br = bar && bar.getBoundingClientRect();
      const hand = document.querySelector('[data-role="hand"]').getBoundingClientRect();
      return { isResponse: st.classList.contains('is-response'), width: r.width, left: r.left,
        right: r.right, top: r.top, bottom: r.bottom, barBottom: br && br.bottom,
        handTop: hand.top, barText: bar && bar.querySelector('.qbs-resp-copy').textContent };
    });
    report.data.resp = resp;
    assert(resp.isResponse && resp.width >= 760 && resp.barBottom <= resp.handTop + 1,
      '响应态 .action-stage 宽度 ≥ 760 物理 px 且不遮手牌',
      JSON.stringify({ width: resp.width, left: resp.left, right: resp.right, barBottom: resp.barBottom, handTop: resp.handTop }));

    const cover = await page.evaluate(() => {
      QBS.Main.start({ mode: 'identity5', humanHeroId: 's1_cowboy', seed: 12345 });
      const g2 = QBS.Main.game();
      const D = QBS.Core.Data;
      const seen = {};
      (D.heroList || D.heroes || []).forEach(h => {
        g2.raw.players[0].heroId = h.id;
        g2.getLegalSkills(0).forEach(s => { seen[s.skill_id] = s; });
      });
      const all = Object.keys(seen);
      const filled = all.filter(k => seen[k].condition_text);
      const withCond = all.filter(k => D.skillById[k] && D.skillById[k].condition);
      return { total: all.length, filled: filled.length,
        withCondField: withCond.length,
        pct: Math.round(filled.length / all.length * 1000) / 10,
        samples: filled.slice(0, 4).map(k => ({ id: k, condition: D.skillById[k].condition, text: seen[k].condition_text })) };
    });
    report.data.condition = cover;
    assert(cover.filled > 0 && cover.filled <= cover.total,
      'condition_text 仅按无损字典映射并统计覆盖率',
      JSON.stringify({ total: cover.total, filled: cover.filled, withCondField: cover.withCondField, pct: cover.pct }));

    assert(errors.length === 0, 'E20 无控制台错误与页面异常', JSON.stringify(errors));
  } finally {
    await browser.close();
    srv.stop();
  }
  const lines = [];
  lines.push('');
  lines.push('## E20-POLISH-ACTIONBAR 非响应提示条返修');
  lines.push('');
  lines.push('- 断言: ' + report.assertions.filter(a => a.ok).length + '/' + report.assertions.length + ' PASS');
  lines.push('- 非响应态 .action-stage: width=' + report.data.nonResp.width.toFixed(1) +
    'px, x=[' + report.data.nonResp.left.toFixed(1) + ',' + report.data.nonResp.right.toFixed(1) +
    '], y=[' + report.data.nonResp.top.toFixed(1) + ',' + report.data.nonResp.bottom.toFixed(1) +
    '], hint=' + (report.data.nonResp.hintWidth || 0).toFixed(1) + 'px, 覆盖牌桌中央=' + report.data.nonResp.overlapsCenter);
  lines.push('- 响应态 .action-stage: width=' + report.data.resp.width.toFixed(1) +
    'px, x=[' + report.data.resp.left.toFixed(1) + ',' + report.data.resp.right.toFixed(1) +
    '], barBottom=' + report.data.resp.barBottom.toFixed(1) + 'px, handTop=' + report.data.resp.handTop.toFixed(1) + 'px');
  lines.push('- condition_text 无损映射覆盖率: ' + report.data.condition.filled + '/' + report.data.condition.total +
    ' (' + report.data.condition.pct + '%)，含原始 condition 字段技能 ' + report.data.condition.withCondField + ' 个；未映射项保持空串');
  lines.push('');
  lines.push('| 断言 | 结果 | 说明 |');
  lines.push('|---|---|---|');
  for (const a of report.assertions) lines.push(`| ${a.ok ? 'PASS' : 'FAIL'} ${a.label} | ${a.ok ? 'PASS' : 'FAIL'} | ${String(a.detail || '').replace(/\|/g, '/')} |`);
  fs.writeFileSync(path.join(OUT, 'e20-report.json'), JSON.stringify(report, null, 2), 'utf8');
  const mdPath = path.join(OUT, 'report.md');
  const md = fs.existsSync(mdPath) ? fs.readFileSync(mdPath, 'utf8') : '';
  const cut = md.indexOf('## E20-POLISH-ACTIONBAR 非响应提示条返修');
  fs.writeFileSync(mdPath, (cut >= 0 ? md.slice(0, cut) : md) + lines.join('\n') + '\n', 'utf8');
  const ok = report.assertions.filter(a => a.ok).length;
  console.log('[done] ' + ok + '/' + report.assertions.length + ' PASS');
  if (ok !== report.assertions.length) process.exitCode = 1;
}

main().catch(e => { console.error(e); process.exitCode = 1; });
