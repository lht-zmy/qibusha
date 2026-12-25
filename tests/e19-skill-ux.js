/*
 * E19-FIX-SKILL-UX · 技能交互层专项实测
 * 只写测试证据，不修改 src/，不 git commit。
 * 内置静态服务自动启停，跑完即关
 * 运行：node tests/e19-skill-ux.js
 */
'use strict';

const fs = require('fs');
const path = require('path');
const { chromium } = require('C:/Users/Administrator/.workbuddy/binaries/node/versions/24.14.0/node_modules/playwright-core');

const OUT = path.join(__dirname, 'results', 'font-audit-after');
let BASE = process.env.QBS_URL || 'http://127.0.0.1:4173/';
const EDGE = process.env.QBS_EDGE || 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe';
const report = { task: 'E19-FIX-SKILL-UX', capturedAt: new Date().toISOString(), assertions: [], screenshots: [], errors: [] };
let browser;

function assert(cond, label, detail) {
  report.assertions.push({ ok: !!cond, label, detail: detail == null ? null : detail });
  console.log((cond ? '  [PASS] ' : '  [FAIL] ') + label + (detail ? ' :: ' + detail : ''));
}
async function shot(page, name) {
  const file = path.join(OUT, name + '.png');
  await page.screenshot({ path: file, fullPage: false });
  report.screenshots.push({ name, path: file, bytes: fs.statSync(file).size });
  console.log('[shot]', file);
}
async function makePage(viewport) {
  const page = await browser.newPage({ viewport });
  page.on('pageerror', e => report.errors.push('PAGEERROR ' + e.message));
  page.on('console', m => { if (m.type() === 'error') report.errors.push('CONSOLE ' + m.text()); });
  return page;
}
async function openGame(page, opts) {
  await page.goto(BASE, { waitUntil: 'networkidle' });
  await page.evaluate(o => QBS.Main.start(o), opts);
  await page.waitForTimeout(240);
}

async function main() {
  const srv = await require('./lib/qbs-server').start({ port: 4173 });
  BASE = srv.base;
  browser = await chromium.launch({ executablePath: EDGE, headless: true });
  const page = await makePage({ width: 844, height: 390 });

  /* ---------- 1. J1/J2: 引擎权威 + 圆形物理图标 ---------- */
  await openGame(page, { mode: 'identity5', humanHeroId: 's1_cowboy', seed: 12345 });
  const bar = await page.evaluate(() => {
    const s = QBS.Render.lastState();
    const seat = document.querySelector('.seat.is-self').getBoundingClientRect();
    const btns = [...document.querySelectorAll('.skill-btn')].map(b => {
      const r = b.getBoundingClientRect();
      return { id: b.getAttribute('data-skill-id'), avail: b.getAttribute('data-available') === '1',
        reason: b.getAttribute('data-reason'), w: r.width, h: r.height, bottom: r.bottom,
        svg: !!b.querySelector('svg'), text: b.textContent.trim(), title: b.getAttribute('title') };
    });
    return { legalSkills: s.legalSkills, btns, seatBottom: seat.bottom,
      dots: document.querySelectorAll('.skill-dots .skill-passive-dot').length };
  });
  const uiMap = {};
  bar.btns.forEach(b => { uiMap[b.id] = b; });
  const engineActive = bar.legalSkills.filter(s => s.type === 'ACTIVE' || s.type === 'LIMITED' || s.type === 'AWAKEN');
  assert(engineActive.length > 0 && bar.btns.length === engineActive.length &&
    engineActive.every(s => uiMap[s.skill_id] && uiMap[s.skill_id].avail === s.available &&
      uiMap[s.skill_id].reason === s.reason),
    'J1 getLegalSkills 与 UI available/reason 一致',
    JSON.stringify(engineActive.map(s => ({ id: s.skill_id, available: s.available, reason: s.reason }))));
  assert(bar.btns.length && bar.btns.every(b => b.w >= 43.9 && b.h >= 43.9 && Math.abs(b.bottom - bar.seatBottom) <= 8),
    'J2 圆形图标物理直径≥44 且底对齐座位卡',
    JSON.stringify({ sizes: bar.btns.map(b => [b.w, b.h]), iconBottom: bar.btns[0] && bar.btns[0].bottom, seatBottom: bar.seatBottom }));
  assert(bar.btns.every(b => b.svg && !b.text && b.title && b.title.indexOf('·') > 0),
    'J2 图标为内联 SVG 无文字且 title 保留全文');
  assert(bar.legalSkills.filter(s => s.type === 'TRIGGERED' || s.type === 'LOCKED').length === bar.dots,
    'J2 被动/锁定技不占图标，改挂座位下沿宝石点', JSON.stringify(bar.dots));
  await shot(page, '08-skill-icon-844');

  /* ---------- 1b. J1/J6: 非出牌阶段压暗 + 本阶段已用角标 0 与原因 ---------- */
  const phaseRes = await page.evaluate(() => {
    const g = QBS.Main.game();
    g.raw.pending = { type: 'discard', pid: 0, need: 1 };
    QBS.Render.render(g.getState(0));
    const off = g.getState(0).legalSkills.find(s => s.skill_id === 'skill_jielun_kuaisu');
    g.raw.pending = { type: 'play', pid: 0 };
    g.raw.flags.manualSkillUsed[0]['skill_jielun_kuaisu'] = true;
    QBS.Render.render(g.getState(0));
    const btn = document.querySelector('.skill-btn[data-skill-id="skill_jielun_kuaisu"]');
    const count = btn.querySelector('.skill-count');
    const used = g.getState(0).legalSkills.find(s => s.skill_id === 'skill_jielun_kuaisu');
    btn.click();
    const res = { offReason: off.reason, offAvail: off.available, usedReason: used.reason,
      usedAvail: used.available, badge: count && count.textContent,
      shown: document.getElementById('skill-reason').textContent,
      reasonShow: document.getElementById('skill-reason').classList.contains('show') };
    delete g.raw.flags.manualSkillUsed[0]['skill_jielun_kuaisu'];
    document.getElementById('skill-reason').classList.remove('show');
    QBS.Render.render(g.getState(0));
    return res;
  });
  assert(phaseRes.offReason === '不在出牌阶段' && !phaseRes.offAvail &&
    phaseRes.usedReason === '本阶段已使用' && !phaseRes.usedAvail &&
    phaseRes.badge === '0' && phaseRes.shown === '本阶段已使用' && phaseRes.reasonShow,
    'J1/J6 非出牌阶段压暗、本阶段已用角标 0 且点击浮出原因',
    JSON.stringify(phaseRes));

  /* ---------- 2. J7/J8: 长按详情五段 + 物理宽 420 + 自动翻转 ---------- */
  const icon = page.locator('.skill-btn[data-skill-id="skill_jielun_kuaisu"]');
  const iconBox = await icon.boundingBox();
  await page.mouse.move(iconBox.x + iconBox.width / 2, iconBox.y + iconBox.height / 2);
  await page.mouse.down();
  await page.waitForTimeout(470);
  const tip = await page.evaluate(() => {
    const n = document.getElementById('skill-tip');
    const r = n.getBoundingClientRect();
    const hand = document.querySelector('[data-role="hand"]').getBoundingClientRect();
    const order = [...n.children].map(c => c.className);
    return { show: n.classList.contains('show'), w: r.width, left: r.left, right: r.right,
      top: r.top, bottom: r.bottom, handTop: hand.top, order,
      head: n.querySelector('.skill-tip-head') && n.querySelector('.skill-tip-head').textContent,
      type: n.querySelector('.skill-tip-type') && n.querySelector('.skill-tip-type').textContent,
      body: n.querySelector('.skill-tip-body') && n.querySelector('.skill-tip-body').textContent.length,
      cond: n.querySelector('.skill-tip-cond') && n.querySelector('.skill-tip-cond').textContent,
      status: n.querySelector('.skill-tip-status') && n.querySelector('.skill-tip-status').textContent,
      statusBottom: n.querySelector('.skill-tip-status') && n.querySelector('.skill-tip-status').getBoundingClientRect().bottom,
      clientH: n.clientHeight, scrollH: n.scrollHeight,
      dimmed: [...document.querySelectorAll('.skill-btn')].filter(b => getComputedStyle(b).opacity === '0.6').length };
  });
  assert(tip.show && tip.order.length === 5 && tip.head && tip.type && tip.body > 20 && tip.cond &&
    tip.status && tip.statusBottom <= tip.bottom + 1,
    'J7 长按详情卡含固定五段（技能名/类型/正文/条件/状态）且状态段可见',
    JSON.stringify({ order: tip.order, cond: tip.cond, status: tip.status, statusBottom: tip.statusBottom, bottom: tip.bottom }));
  assert(tip.w >= 419 && tip.left >= 8 && tip.right <= 836 && tip.bottom <= tip.handTop + 1 && tip.left > iconBox.x + iconBox.width,
    'J8 详情卡物理宽 420、贴边自动翻转、不遮手牌',
    JSON.stringify({ w: tip.w, left: tip.left, right: tip.right, handTop: tip.handTop, iconRight: iconBox.x + iconBox.width }));
  await shot(page, '09-skill-tip');
  await page.mouse.up();
  await page.waitForTimeout(120);
  assert(!(await page.locator('#skill-tip').evaluate(n => n.classList.contains('show'))), 'J7 松手即关详情卡');

  /* ---------- 3. J10: 锁定技无图标但有播报 ---------- */
  const locked = await page.evaluate(() => {
    const heroes = QBS.Core.Data.heroes || QBS.Core.Data.heroList || [];
    const h = heroes.find(x => (QBS.Core.Data.heroById[x.id].skills || []).some(sid =>
      QBS.Core.Data.skillById[sid] && QBS.Core.Data.skillById[sid].type === 'locked'));
    return h ? { heroId: h.id, skills: QBS.Core.Data.heroById[h.id].skills } : null;
  });
  assert(!!locked, '存在锁定技英雄用于验收', JSON.stringify(locked));
  if (locked) {
    await page.evaluate(h => QBS.Main.start({ mode: 'identity5', humanHeroId: h.heroId, seed: 4321 }), locked);
    await page.waitForTimeout(200);
    const lockRes = await page.evaluate(h => {
      const sid = h.skills.find(s => QBS.Core.Data.skillById[s] && QBS.Core.Data.skillById[s].type === 'locked');
      const name = QBS.Core.Data.lang.skills[sid].name;
      const hasIcon = !!document.querySelector('.skill-btn[data-skill-id="' + sid + '"]');
      const hasDot = !!document.querySelector('.skill-passive-dot.is-locked[data-skill-id="' + sid + '"]');
      const g = QBS.Main.game();
      g.emit('skillTrigger', { pid: 0, skill_id: sid, name: name, type: 'locked', timing: 'BEFORE_DAMAGE' });
      return { sid, name, hasIcon, hasDot, broadcast: document.getElementById('qbs-broadcast').textContent };
    }, locked);
    assert(!lockRes.hasIcon && lockRes.hasDot && lockRes.broadcast.indexOf('触发锁定技【' + lockRes.name + '】') >= 0,
      'J10 锁定技全程无图标、常驻宝石点且触发有播报', JSON.stringify(lockRes));
  }

  /* ---------- 4. J5: 无合法目标直接浮出原因 ---------- */
  await openGame(page, { mode: 'identity5', humanHeroId: 's1_cowboy', seed: 12345 });
  const noTarget = await page.evaluate(() => {
    const g = QBS.Main.game();
    g.raw.players[0].hand = [];
    QBS.Render.render(g.getState(0));
    const s = QBS.Render.lastState();
    const info = s.legalSkills.find(x => x.skill_id === 'skill_jielun_kuaisu');
    const btn = document.querySelector('.skill-btn[data-skill-id="skill_jielun_kuaisu"]');
    if (btn) btn.click();
    return { expected: info.reason, shown: document.getElementById('skill-reason').textContent,
      show: document.getElementById('skill-reason').classList.contains('show'),
      paramShow: document.getElementById('skill-param').classList.contains('show'),
      logs: g.raw.skillUxLog.slice(-2) };
  });
  assert(noTarget.expected && noTarget.expected === noTarget.shown && noTarget.show && !noTarget.paramShow &&
    noTarget.logs.some(x => x.action === 'deny'),
    'J5 无合法目标直接浮出引擎原因、不进参数流程', JSON.stringify(noTarget));

  /* ---------- 5. J2/J3/J4/J6: 三步流程、播报先于参数、取消回退 ---------- */
  await openGame(page, { mode: 'identity5', humanHeroId: 's1_cowboy', seed: 12345 });
  const flowRes = await page.evaluate(() => {
    const Data = QBS.Core.Data;
    Data.skillById['e19_test_multi'] = {
      skill_id: 'e19_test_multi', trigger: 'BEFORE_USE_CARD', type: 'normal',
      condition: 'always', cost: 'discard_hand:1', limit_domain: 'PER_TURN',
      effects: ['EFF_CHOICE:TARGET', 'EFF_CHOICE:RESPOND|DECLINE']
    };
    Data.lang.skills['e19_test_multi'] = { name: '测试·三步', text: '测试用多参数技能描述' };
    Data.heroById['s1_cowboy'].skills.push('e19_test_multi');
    QBS.Main.start({ mode: 'identity5', humanHeroId: 's1_cowboy', seed: 12345 });
    const g0 = QBS.Main.game();
    g0.raw.current = 0; g0.raw.phase = 'play'; g0.raw.pending = { type: 'play', pid: 0 };
    QBS.Render.render(g0.getState(0));
    const btn = document.querySelector('.skill-btn[data-skill-id="e19_test_multi"]');
    btn.click();
    const g = QBS.Main.game();
    const bc = document.getElementById('qbs-broadcast').textContent;
    const param = document.getElementById('skill-param');
    const startIdx = (g.raw.skillUxLog || []).findIndex(x => x.action === 'start');
    const paramShow = param.classList.contains('show');
    const step = param.querySelector('.skill-param-step') && param.querySelector('.skill-param-step').textContent;
    const prompt = param.querySelector('.skill-param-copy') && param.querySelector('.skill-param-copy').textContent;
    const legalCards = document.querySelectorAll('.hand-card.param-legal').length;
    const resolving = btn.classList.contains('is-resolving');
    return { bc, paramShow, step, prompt, legalCards, resolving, startIdx,
      collecting: QBS.SkillUX.isCollecting() };
  });
  assert(flowRes.bc.indexOf('发动了技能【测试·三步】') >= 0 && flowRes.paramShow &&
    flowRes.step === '1/3' && flowRes.legalCards > 0 && flowRes.resolving && flowRes.collecting,
    'J2 点击先播报再进入参数选择（1/3 手牌步）', JSON.stringify(flowRes));
  await shot(page, '10-skill-param');
  const cancelRes = await page.evaluate(() => {
    document.querySelector('[data-ux-act="param-cancel"]').click();
    const g = QBS.Main.game();
    return {
      paramShow: document.getElementById('skill-param').classList.contains('show'),
      collecting: QBS.SkillUX.isCollecting(),
      residual: document.querySelectorAll('.param-legal,.param-selected,.param-dim').length,
      resolving: document.querySelectorAll('.skill-btn.is-resolving').length,
      lastLog: (g.raw.skillUxLog || []).slice(-1)[0]
    };
  });
  assert(!cancelRes.paramShow && !cancelRes.collecting && cancelRes.residual === 0 &&
    cancelRes.resolving === 0 && cancelRes.lastLog && cancelRes.lastLog.action === 'cancel',
    'J4/J6 任意步取消整条回退、无残留高亮与图标恢复', JSON.stringify(cancelRes));

  /* ---------- 6. J3: 选 2 名角色少选一个时确认禁用 + 原因 ---------- */
  await page.evaluate(() => {
    const Data = QBS.Core.Data;
    Data.skillById['e19_test_two'] = {
      skill_id: 'e19_test_two', trigger: 'BEFORE_USE_CARD', type: 'normal',
      condition: 'always', cost: 'none', limit_domain: 'PER_TURN',
      targets: { count: 2 }, effects: ['EFF_CHOICE:TARGET']
    };
    Data.lang.skills['e19_test_two'] = { name: '测试·双目标', text: '测试用双目标技能描述' };
    Data.heroById['s1_cowboy'].skills.push('e19_test_two');
    QBS.Main.start({ mode: 'identity5', humanHeroId: 's1_cowboy', seed: 12345 });
    const g1 = QBS.Main.game();
    g1.raw.current = 0; g1.raw.phase = 'play'; g1.raw.pending = { type: 'play', pid: 0 };
    QBS.Render.render(g1.getState(0));
    document.querySelector('.skill-btn[data-skill-id="e19_test_two"]').click();
  });
  await page.waitForTimeout(80);
  const two = await page.evaluate(() => {
    const p = document.getElementById('skill-param');
    const btn = p.querySelector('[data-ux-act="param-confirm"]');
    return { prompt: p.querySelector('.skill-param-copy').textContent,
      disabled: btn.classList.contains('disabled'), reason: btn.getAttribute('data-reason'),
      legalSeats: document.querySelectorAll('.seat.param-legal').length };
  });
  assert(two.prompt.indexOf('请选择 2 名角色') >= 0 && two.disabled && two.reason && two.legalSeats >= 2,
    'J3 需选 2 名角色时少选一个确认禁用且有原因', JSON.stringify(two));

  /* ---------- 7. J9: 共用询问队列互斥 + 玉青技能询问 ---------- */
  const inquiry = await page.evaluate(() => {
    QBS.Main.start({ mode: 'duel', seed: 17 });
    const g = QBS.Main.game();
    const mk = key => Object.assign({}, QBS.Core.Data.cardByKey[key],
      { card_id: 'e19_' + key + '_' + Math.random().toString(36).slice(2, 8), markers: {} });
    g.raw.players[0].hand = [mk('dodge'), mk('dodge'), mk('strike')];
    g.raw.players[1].hand = [mk('strike')];
    g.raw.current = 1; g.raw.phase = 'play'; g.raw.pending = { type: 'play', pid: 1 };
    g.step({ type: 'play', pid: 1, cardUid: g.raw.players[1].hand[0].card_id, targets: [0] });
    QBS.Render.render(g.getState(0));
    QBS.SkillUX.enqueueInquiry({ skill_id: 'e19_inq', name: '测试触发', effect_hint: '摸两张', pid: 0, timeoutMs: 9000 });
    const duringResp = { resp: !!document.querySelector('.qbs-resp-bar:not(.qbs-skill-inquiry)'),
      inquiry: document.getElementById('skill-inquiry').classList.contains('show') };
    document.querySelector('[data-act="respond-yes"]') && document.querySelector('[data-act="respond-yes"]').click();
    QBS.SkillUX.sync(g.getState(0), 0);
    const afterResp = { resp: !!document.querySelector('.qbs-resp-bar:not(.qbs-skill-inquiry)'),
      inquiry: document.getElementById('skill-inquiry').classList.contains('show'),
      jade: !!document.querySelector('.qbs-skill-inquiry'),
      copy: document.querySelector('.qbs-skill-inquiry .qbs-resp-copy') &&
        document.querySelector('.qbs-skill-inquiry .qbs-resp-copy').textContent };
    document.querySelector('[data-ux-act="inquiry-no"]') && document.querySelector('[data-ux-act="inquiry-no"]').click();
    return { duringResp, afterResp };
  });
  assert(inquiry.duringResp.resp && !inquiry.duringResp.inquiry &&
    !inquiry.afterResp.resp && inquiry.afterResp.inquiry && inquiry.afterResp.jade &&
    inquiry.afterResp.copy.indexOf('是否发动【测试触发】？') >= 0,
    'J9 出牌响应与技能询问共用单一队列、玉青描边不并发', JSON.stringify(inquiry));

  /* ---------- 8. J11: 标记到期淡出播报 + 日志不上屏 ---------- */
  const marks = await page.evaluate(() => {
    QBS.Main.start({ mode: 'identity5', humanHeroId: 's1_cowboy', seed: 12345 });
    const g = QBS.Main.game();
    g.raw.players[0].markers['破译中'] = 1;
    QBS.Render.render(g.getState(0));
    QBS.SkillUX.sync(g.getState(0), 0);
    const dotsBefore = document.querySelectorAll('.skill-marker-dot[data-marker="破译中"]').length;
    delete g.raw.players[0].markers['破译中'];
    QBS.Render.render(g.getState(0));
    QBS.SkillUX.sync(g.getState(0), 0);
    return { dotsBefore, dotsAfter: document.querySelectorAll('.skill-marker-dot[data-marker="破译中"]').length,
      fading: document.querySelectorAll('.skill-marker-dot.is-expiring').length,
      broadcast: document.getElementById('qbs-broadcast').textContent,
      uxLogs: (g.raw.skillUxLog || []).length,
      screenHasRaw: [...document.querySelectorAll('.log-line')].some(n => n.textContent.indexOf('@ux ') >= 0) };
  });
  assert(marks.dotsBefore === 1 && marks.dotsAfter === 0 && marks.fading >= 1 &&
    marks.broadcast.indexOf('【破译中】已消失') >= 0 && marks.uxLogs > 0 && !marks.screenHasRaw,
    'J11/J12 标记圆点到期自动消失并播报，技能日志可查不上屏', JSON.stringify(marks));

  /* ---------- 9. 全程无 [skill: 异常 ---------- */
  const allLogs = await page.evaluate(() => {
    const g = QBS.Main.game();
    return { bad: (g.raw.log || []).filter(l => /\[skill:/.test(l.text || '')).map(l => l.text) };
  }).catch(() => null);
  assert(report.errors.length === 0, 'J12 无控制台错误与页面异常', JSON.stringify(report.errors.slice(0, 5)));
  assert(!allLogs || allLogs.bad.length === 0, 'J12 全程无 [skill: 异常', JSON.stringify(allLogs && allLogs.bad));

  await browser.close();
  browser = null;
  srv.stop();
  const lines = [];
  lines.push('');
  lines.push('## E19-FIX-SKILL-UX 技能交互层专项实测');
  lines.push('');
  lines.push('- 断言: ' + report.assertions.filter(a => a.ok).length + '/' + report.assertions.length + ' PASS');
  lines.push('- 截图: ' + report.screenshots.map(s => s.path + ' (' + s.bytes + ' B)').join(' | '));
  lines.push('');
  lines.push('| 断言 | 结果 | 说明 |');
  lines.push('|---|---|---|');
  for (const a of report.assertions) lines.push(`| ${a.ok ? 'PASS' : 'FAIL'} ${a.label} | ${a.ok ? 'PASS' : 'FAIL'} | ${String(a.detail || '').replace(/\|/g, '/')} |`);
  fs.writeFileSync(path.join(OUT, 'e19-report.json'), JSON.stringify(report, null, 2), 'utf8');
  const mdPath = path.join(OUT, 'report.md');
  const md = fs.existsSync(mdPath) ? fs.readFileSync(mdPath, 'utf8') : '';
  const cut = md.indexOf('## E19-FIX-SKILL-UX 技能交互层专项实测');
  fs.writeFileSync(mdPath, (cut >= 0 ? md.slice(0, cut) : md) + lines.join('\n') + '\n', 'utf8');
  const failed = report.assertions.filter(a => !a.ok);
  console.log('[done]', report.assertions.length - failed.length + '/' + report.assertions.length, 'PASS');
  if (failed.length) process.exitCode = 1;
}

main().catch(async e => {
  console.error(e);
  if (browser) { try { await browser.close(); } catch (_) {} }
  process.exitCode = 1;
});
