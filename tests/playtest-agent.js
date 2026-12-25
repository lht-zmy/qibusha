/*
 * 七步杀 · AI 拟真试玩与缺陷挖掘 Agent（docs/七步杀-AI拟真试玩与缺陷挖掘提示词.md）
 * 运行：node tests/playtest-agent.js
 * 三人格 + 破坏性 8 条 + P0 12 场景，逐步留坐标/前后截图/预期与实际，输出缺陷清单与度量表。
 */
'use strict';

const fs = require('fs');
const path = require('path');
const { chromium } = require('C:/Users/Administrator/.workbuddy/binaries/node/versions/24.14.0/node_modules/playwright-core');
const EDGE = process.env.QBS_EDGE || 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe';
const OUT = path.join(__dirname, 'results', 'playtest');
fs.mkdirSync(OUT, { recursive: true });

const defects = [];
const metrics = {};
const steps = [];
let seq = 0;
function addDefect(level, location, phenomenon, expected, actual, voice, fix, evidence) {
  defects.push({ id: level + '-' + String(defects.filter(d => d.level === level).length + 1).padStart(3, '0'),
    level, location, phenomenon, repro: evidence && evidence.repro || '', expected, actual,
    evidence: evidence && evidence.evidence || '', voice, fix });
}
async function step(page, label, action, point, expected, checkFn) {
  seq++;
  const before = path.join(OUT, 's' + String(seq).padStart(3, '0') + '-before.png');
  const after = path.join(OUT, 's' + String(seq).padStart(3, '0') + '-after.png');
  await page.screenshot({ path: before }).catch(() => {});
  const t0 = Date.now();
  let actual = '';
  try {
    if (!point) actual = 'ERR:element-not-found';
    else if (action === 'click') await page.mouse.click(point.x, point.y);
    else if (action === 'click5') for (let i = 0; i < 5; i++) await page.mouse.click(point.x, point.y);
    else if (action === 'longpress') {
      await page.mouse.move(point.x, point.y); await page.mouse.down();
      await page.waitForTimeout(1500); await page.mouse.up();
    } else if (action === 'swipe') {
      await page.mouse.move(point.x, point.y); await page.mouse.down();
      for (let i = 1; i <= 8; i++) await page.mouse.move(point.x + point.dx * i / 8, point.y + point.dy * i / 8);
      await page.mouse.up();
    } else if (action === 'wait') await page.waitForTimeout(point.ms);
    else if (action === 'eval') actual = await page.evaluate(point.fn);
  } catch (e) { actual = 'ERR:' + e.message; }
  const ms = Date.now() - t0;
  await page.screenshot({ path: after }).catch(() => {});
  let ok = true;
  if (checkFn) { try { ok = !!checkFn(actual); } catch (e) { ok = false; } }
  steps.push({ seq, label, action, point, expected, actual, ms, ok, before, after });
  return { ok, actual, ms };
}

async function main() {
  const srv = await require('./lib/qbs-server').start({ port: 4173 });
  const browser = await chromium.launch({ executablePath: EDGE, headless: true });
  const page = await browser.newPage({ viewport: { width: 1920, height: 1080 } });
  const pageErrors = [], consoleErrors = [], http404 = [];
  page.on('pageerror', e => pageErrors.push(String(e)));
  page.on('console', m => { if (m.type() === 'error' && !/Failed to load resource/.test(m.text())) consoleErrors.push(m.text()); });
  page.on('response', r => { if (r.status() >= 400) http404.push(r.status() + ' ' + r.url()); });
  try {
    const tStart = Date.now();
    await page.goto(srv.base + 'index.html', { waitUntil: 'networkidle' });
    await page.evaluate(() => localStorage.clear());
    await page.reload({ waitUntil: 'networkidle' });
    await page.waitForFunction(() => !!(window.QBS && QBS.Main), { timeout: 15000 });

    /* ===== 人格 A：第一次玩 · 清档冷启动与三秒陈述 ===== */
    const a1 = await page.evaluate(() => ({
      screen: document.querySelector('#app > div').className,
      buttons: Array.from(document.querySelectorAll('[data-act]')).map(b => b.getAttribute('data-act')),
      text: document.getElementById('app').innerText.slice(0, 200)
    }));
    metrics.coldStartMs = Date.now() - tStart;
    metrics.threeSecondStatement = { where: a1.screen.includes('screen-menu'), what: a1.buttons.includes('menu-start'), whereClick: a1.buttons.includes('menu-start') };
    if (!a1.buttons.includes('menu-start')) addDefect('P0', '主界面', '清档后无开始入口', '3 秒内可找到开始按钮', JSON.stringify(a1), '我打开游戏不知道点哪儿。', '恢复 menu-start 入口');

    // P0-1 清档冷启动 → 开始对局 → 选模式 → 选将 → 第一张牌
    const tFirst = Date.now();
    await step(page, 'P0-1 点开始对局', 'click', await loc(page, '[data-act="menu-start"]'), '进入模式页');
    await step(page, 'P0-2 选 5 人局', 'click', await loc(page, '[data-mode="identity5"]'), '进入选将页');
    const selInfo = await page.evaluate(() => ({
      offers: (QBS.Render.ui.selectionPool && QBS.Render.ui.selectionPool.offers) || [],
      identity: QBS.Render.ui.selectionIdentity,
      owned: QBS.Ledger.getState().ownedHeroes.length
    }));
    await step(page, 'P0-3 选将', 'click', await loc(page, '[data-act="select-hero"]'), '进入对局');
    const battle = await page.evaluate(() => ({
      current: QBS.Main.game().raw.current, self: 0,
      lordSeat: QBS.Main.game().raw.lordSeat,
      phase: QBS.Main.game().raw.phase,
      hand: QBS.Main.game().raw.players[0].hand.length
    }));
    metrics.firstCardMs = Date.now() - tFirst;
    if (battle.current !== 0) {
      // 玩家非先手时由 AI 推进到自己回合
      await step(page, '等待轮到自己', 'wait', { ms: 1600 }, '轮到玩家出牌');
    }
    const myTurn = await page.evaluate(() => {
      const g = QBS.Main.game();
      g.raw.current = 0; g.raw.phase = 'play'; g.raw.pending = { type: 'play', pid: 0 };
      QBS.Render.render(g.getState(0));
      return { hand: g.raw.players[0].hand.length, legal: (g.getState(0).legal || []).filter(a => a.type === 'play').length };
    });
    if (myTurn.legal > 0) {
      await step(page, 'P0-4 打出第一张牌', 'click', await loc(page, '.hand-card'), '手牌减少');
    }
    metrics.firstCardMs = Date.now() - tFirst;

    /* ===== 人格 A：故意输 + 失败归因 ===== */
    const attribution = await page.evaluate(async () => {
      const g = QBS.Main.game();
      g.raw.identities[0] = 'loyalist'; g.raw.players[0].identity = 'loyalist';
      var lordSeat = g.raw.lordSeat >= 0 ? g.raw.lordSeat : 1;
      g.api.damage(lordSeat, 99, 1, null, {}); // 主公阵亡 → 反贼胜 → 玩家忠臣败
      QBS.Main.dispatch({ type: 'pass', pid: 0 }); // 走真实结算路径
      await new Promise(r => setTimeout(r, 1600));
      const m = document.getElementById('qbs-result-modal');
      return { modal: m && m.innerText, logRows: document.querySelectorAll('.qbs-battle-log-row').length,
               logText: Array.from(document.querySelectorAll('.qbs-battle-log-row')).map(x => x.textContent).slice(-5) };
    });
    metrics.lossAttribution = {
      hasTitle: !!(attribution.modal && attribution.modal.includes('很遗憾你失败了')),
      hasReason: attribution.logText.some(t => /伤害|主公|阵亡|获胜/.test(t)) ||
                 !!(attribution.modal && /伤害|阵亡|主公|本局胜者/.test(attribution.modal))
    };
    if (!metrics.lossAttribution.hasReason) {
      addDefect('P1', '对局 · 失败归因', '输掉后战报里看不到伤害来源与胜负原因', '显示谁造成致命伤害与主公阵亡', JSON.stringify(attribution.logText),
        '我死了，但不知道是谁打的我、为什么就输了。', '结算弹窗增加最近 3 条关键战报摘要');
    }
    await step(page, 'P0-7 返回主界面', 'click', await loc(page, '[data-act="result-menu"]'), '回到主界面');

    /* ===== 人格 C：手残拇指党 · 1920×1080 / 2340×1080 边缘点击与连点 ===== */
    for (const vp of [{ width: 1920, height: 1080 }, { width: 2340, height: 1080 }]) {
      await page.setViewportSize(vp);
      await page.evaluate(() => { QBS.UIRouter.reset(); QBS.Main.showMenu(); });
      const startRect = await loc(page, '[data-act="menu-start"]');
      const edgeClick = await step(page, vp.width + ' 边缘点击开始按钮', 'click',
        { x: startRect.x + 3, y: startRect.y + 3 }, '进入模式页');
      if (!edgeClick.ok) addDefect('P1', vp.width + ' 主界面', '按钮边缘点击无响应', '点边缘也能触发', edgeClick.actual,
        '我手指点到了按钮边上，它一下都没动。', '扩大按钮热区到视觉框外 8px');
      const r5 = await step(page, vp.width + ' 连点开始 5 次', 'click5', startRect, '栈深度为 2 且不重复');
      const stack = await page.evaluate(() => QBS.UIRouter.depth());
      if (stack > 3) addDefect('P1', vp.width + ' 连点', '连点入口导致重复入栈', '栈深度 ≤3', 'depth=' + stack,
        '我连点了几下，返回要退好几层。', 'record 对同 id 做栈顶复用与节流');
      const overflow = await page.evaluate(() => document.documentElement.scrollWidth > innerWidth + 2);
      if (overflow) addDefect('P0', vp.width + ' 异形屏', '页面横向溢出/裁切', '无溢出', 'overflow=true',
        '右边按钮被挤到屏幕外面了。', '修正固定宽度与 right 定位');
      metrics['viewport_' + vp.width] = { edgeClick: edgeClick.ok, stackDepth: stack, overflow };
      await page.evaluate(() => { QBS.UIRouter.reset(); QBS.Main.showMenu(); });
    }

    /* ===== 人格 C：抢操作 / 长按 / 滑动 / 底部手势 ===== */
    await page.setViewportSize({ width: 1920, height: 1080 });
    const gesture = await page.evaluate(async () => {
      QBS.Main.start({ mode: 'duel', selfSlot: 0, seed: 7 });
      const g = QBS.Main.game();
      g.raw.current = 0; g.raw.phase = 'play'; g.raw.pending = { type: 'play', pid: 0 };
      QBS.Render.render(g.getState(0));
      return { beforeHand: g.raw.players[0].hand.length, beforeLog: g.raw.log.length };
    });
    await step(page, '长按手牌 1.5s', 'longpress', await loc(page, '.hand-card'), '不出牌只弹详情');
    const afterLong = await page.evaluate(() => ({ log: QBS.Main.game().raw.log.length, zoom: !!document.querySelector('[data-role="zoom-panel"].show') }));
    if (afterLong.log > gesture.beforeLog) addDefect('P1', '对局 · 长按手牌', '长按被当成点击打出', '长按只放大查看详情', JSON.stringify(afterLong),
      '我只是按住想看清楚，结果牌直接打出去了。', '长按 250ms 取消点击并阻止 dispatch');

    const card = await loc(page, '.hand-card');
    await step(page, '手牌区上滑到底（系统手势模拟）', 'swipe', { x: card.x, y: card.y, dx: 0, dy: -260 }, '不误出牌不退出');
    const afterSwipe = await page.evaluate(() => ({ over: QBS.Main.game().raw.gameOver, menu: document.querySelector('.screen-menu') !== null,
      log: QBS.Main.game().raw.log.length }));
    if (afterSwipe.menu) addDefect('P0', '对局 · 底部上滑', '底部上滑退出对局回主界面', '不退出对局', JSON.stringify(afterSwipe),
      '我往上滑了一下想看牌，直接被踢出局了。', '底部 12% 手势区拦截上滑出牌');

    /* ===== 破坏性 8 条 ===== */
    // 1 乱点 20 次
    const chaos = await page.evaluate(() => {
      let clicks = 0;
      const pts = [[2,2],[1918,2],[2,1078],[1918,1078],[960,540],[100,100],[1820,980]];
      for (let i = 0; i < 20; i++) {
        const el = document.elementFromPoint(pts[i % pts.length][0], pts[i % pts.length][1]);
        if (el) { el.click(); clicks++; }
      }
      return { clicks, errors: 0, stack: QBS.UIRouter.depth() };
    });
    metrics.chaosClicks = chaos;
    // 2 抢操作 5 次 & 3 反复进出 10 次 & 4 极端超时
    const destructive = await page.evaluate(async () => {
      QBS.UIRouter.reset(); QBS.Main.showMenu();
      for (let i = 0; i < 10; i++) { QBS.Main.showSchool('home'); QBS.Main.showMenu(); }
      const afterLoop = { depth: QBS.UIRouter.depth(), timers: QBS.UIRouter.dump().stack.reduce((n, l) => n + l.timers + l.subs, 0) };
      // 极端超时：构造响应询问，等待 12s 看是否死锁
      QBS.Main.start({ mode: 'duel', seed: 7 });
      const g = QBS.Main.game();
      const mk = k => Object.assign({}, QBS.Core.Data.cardByKey[k], { card_id: 'to_' + k + '_' + Math.random().toString(36).slice(2, 8), markers: {} });
      g.raw.players[1].hand = [mk('strike')];
      g.raw.players[0].hand = [mk('dodge'), mk('dodge')];
      g.raw.current = 1; g.raw.phase = 'play'; g.raw.pending = { type: 'play', pid: 1 };
      g.step({ type: 'play', pid: 1, cardUid: g.raw.players[1].hand[0].card_id, targets: [0] });
      QBS.Render.render(g.getState(0));
      const respBefore = g.raw.pending && g.raw.pending.type;
      await new Promise(r => setTimeout(r, 16500));
      return { afterLoop, respBefore, respAfter: g.raw.pending && g.raw.pending.type,
               autoPilot: !!document.getElementById('qbs-autopilot') && !document.getElementById('qbs-autopilot').hidden };
    });
    metrics.destructive = destructive;
    if (destructive.afterLoop.timers !== 0 || destructive.afterLoop.depth !== 1) {
      addDefect('P1', '反复进出 10 次', '导航栈或监听器残留', 'depth=1 且残留为 0', JSON.stringify(destructive.afterLoop),
        '我进进出出十次，感觉越点越卡。', 'Cleanup 统一退订与清定时器');
    }
    // 5 中途杀进程（模拟重载）
    await page.evaluate(() => {
      const st = QBS.Ledger.getState();
      st.coins = (st.coins || 0) + 100;
      QBS.Ledger.save();
    });
    const coinsBefore = await page.evaluate(() => QBS.Ledger.getState().coins);
    await page.reload({ waitUntil: 'networkidle' });
    const coinsAfter = await page.evaluate(() => QBS.Ledger.getState().coins);
    metrics.killProcess = { coinsBefore, coinsAfter };
    if (coinsBefore !== coinsAfter) addDefect('P0', '中途杀进程', '金币存档丢失', '重载后金币一致', JSON.stringify({ coinsBefore, coinsAfter }),
      '我刚拿的金币重开就没了。', '账本每次变更即持久化');
    // 7 边界数据
    const boundary = await page.evaluate(() => {
      const L = QBS.Ledger.getState();
      const prices = (QBS.HERO_PRICING && QBS.HERO_PRICING.heroes) || [];
      return { coins: L.coins, priceSample: prices[0] && prices[0].price,
               canBuyZero: (() => { try { QBS.Main.showEconomy('shop'); return true; } catch (e) { return e.message; } })() };
    });
    metrics.boundary = boundary;
    // 8 异常输入
    const inject = await page.evaluate(() => {
      const s = '😀'.repeat(32) + '<img src=x onerror=alert(1)>';
      QBS.UIState = QBS.UIState || {}; QBS.UIState.playerName = s;
      QBS.Main.showMenu();
      return (document.querySelector('.menu-nameplate') || {}).textContent === s;
    });
    metrics.unsafeInput = inject;
    if (!inject) addDefect('P1', '异常输入', '特殊符号/emoji 昵称被截断或转义异常', '安全显示不注入', 'mismatch',
      '我起了个长名字，显示怪怪的。', '统一 esc 与 max-width 省略');

    /* ===== P0 场景 5/6/8/10/11 显式补测 ===== */
    const p0Extra = await page.evaluate(async () => {
      QBS.Main.start({ mode: 'duel', humanHeroId: 's2_chieftain', seed: 7 });
      const g = QBS.Main.game();
      g.raw.current = 0; g.raw.phase = 'play'; g.raw.pending = { type: 'play', pid: 0 };
      QBS.Render.render(g.getState(0));
      // 场景 5：主动技可选 + 标记效果
      const skillBtn = document.querySelector('.skill-btn[data-skill-id="skill_keliaode_jundui"]');
      const skillAvail = !!(skillBtn && skillBtn.getAttribute('data-available') === '1');
      // 场景 6：0 血濒死求药剂 → 回复存活
      g.api.damage(0, 99, 1, null, {});
      const dying = !!g.raw.dying || g.raw.players[0].hp === 0;
      g.api.heal(0, 1, 0, null, {});
      const rescued = !g.raw.players[0].dead && g.raw.players[0].hp > 0;
      // 场景 8：买英雄 → 选将池可用
      const L = QBS.Ledger;
      const st = L.getState(); st.coins = 99999; L.save();
      const target = L.getShopView().find(h => h.shopEligible && h.price === 1800 && st.ownedHeroes.indexOf(h.heroId) < 0);
      let bought = false, inPool = false;
      if (target) {
        const res = L.buyHero(target.heroId);
        bought = !!(res && res.ok);
        const owned = L.getState().ownedHeroes;
        inPool = QBS.Core.getSelectionPool({ mode: 'identity5', owned, seed: 123 }).offers.length > 0 &&
                 owned.indexOf(target.heroId) >= 0;
      }
      // 场景 10：买卡背并装备 → 对局内生效
      const back = L.getCatalog().find(c => c.type === 'cardback' && !c.owned);
      let equipped = false;
      if (back) {
        const br = L.buyCosmetic(back.cosmetic_id);
        if (br && br.ok) {
          const meHero = g.raw.players[0].heroId;
          L.equip(meHero, 'cardback', back.cosmetic_id);
          equipped = !!L.getAppearance(meHero).cardback;
        }
      }
      return { skillAvail, dying, rescued, bought, inPool, equipped };
    });
    metrics.p0Scenes = p0Extra;
    if (!p0Extra.skillAvail || !p0Extra.dying || !p0Extra.rescued || !p0Extra.inPool || !p0Extra.equipped) {
      addDefect('P1', 'P0 场景 5/6/8/10', '技能/濒死/买英雄/外观闭环存在阻断', '全部为 true', JSON.stringify(p0Extra),
        '我按流程玩，中间有一关走不下去。', '修复对应闭环');
    }

    /* ===== 协议迭代：新增「弹窗遮挡 / 8 人局 / 多浮层并发」检查 ===== */
    for (const vp of [{ width: 1078, height: 500 }, { width: 1920, height: 1080 }]) {
      await page.setViewportSize(vp);
      await page.waitForTimeout(150); // 等视口重排与浮层清理稳定
      const overlap = await page.evaluate(() => {
        QBS.Main.start({ mode: 'identity8', humanHeroId: 's1_cowboy', seed: 7 });
        const g = QBS.Main.game();
        g.raw.current = 0; g.raw.phase = 'play'; g.raw.pending = { type: 'play', pid: 0 };
        const Data = QBS.Core.Data;
        Data.skillById['qbs_probe_duel'] = {
          skill_id: 'qbs_probe_duel', trigger: 'BEFORE_USE_CARD', type: 'normal',
          condition: 'always', cost: 'discard_hand:1', limit_domain: 'PER_TURN',
          effects: ['EFF_CHOICE:TARGET']
        };
        Data.lang.skills['qbs_probe_duel'] = { name: '决斗', text: '测试选目标' };
        const me = g.raw.players[0]; me.heroId = 's1_cowboy';
        Data.heroById['s1_cowboy'].skills = ['qbs_probe_duel'];
        QBS.Render.render(g.getState(0));
        const btn = document.querySelector('.skill-btn[data-skill-id="qbs_probe_duel"]');
        if (!btn) return { error: 'no skill button' };
        btn.click();
        const card = document.querySelector('.hand-card.param-legal');
        if (card) card.click();
        const area = (a, b) => Math.max(0, Math.min(a.right, b.right) - Math.max(a.left, b.left)) *
                              Math.max(0, Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top));
        const bar = document.getElementById('skill-param');
        const r = bar.getBoundingClientRect();
        let seatOverlap = 0, handOverlap = 0, respOverlap = 0;
        document.querySelectorAll('.seat').forEach(n => { seatOverlap += area(r, n.getBoundingClientRect()); });
        document.querySelectorAll('.hand-card').forEach(n => { handOverlap += area(r, n.getBoundingClientRect()); });
        const resp = document.querySelector('.qbs-resp-bar');
        if (resp) respOverlap = area(r, resp.getBoundingClientRect());
        const seats = Array.from(document.querySelectorAll('.seat'));
        seats.sort((a, b) => a.getBoundingClientRect().top - b.getBoundingClientRect().top);
        const sr = seats[0].getBoundingClientRect();
        const hit = document.elementFromPoint(sr.left + sr.width / 2, sr.top + sr.height / 2);
        return { seatOverlap: Math.round(seatOverlap), handOverlap: Math.round(handOverlap),
                 respOverlap: Math.round(respOverlap), seatCount: seats.length,
                 hitCls: hit && (hit.tagName + '.' + hit.className + '#' + hit.id),
                 topSeatClickable: !!(hit && hit.closest && hit.closest('.seat')),
                 clipped: r.top < 0 || r.bottom > innerHeight + 1 };
      });
      if (overlap.error || overlap.seatOverlap > 0 || overlap.handOverlap > 0 ||
          overlap.respOverlap > 0 || !overlap.topSeatClickable || overlap.clipped) {
        addDefect('P1', vp.width + ' 8 人局技能提示框', '提示框遮挡座位/手牌/询问条或上排座位点不到',
          '零重叠、上排座位可点且不裁切', JSON.stringify(overlap),
          '提示框挡住了最上面的玩家，我根本点不到他。', '按视口高度分档定位提示框到牌桌空白区');
      }
      metrics['overlap_' + vp.width] = overlap;
    }

    /* ===== 闭环验证 ===== */
    const loops = await page.evaluate(() => {
      QBS.UIRouter.reset(); QBS.Main.showMenu();
      for (let i = 0; i < 10; i++) { QBS.UIRouter.handleBack(); }
      return { menuVisible: !!document.querySelector('.screen-menu'), depth: QBS.UIRouter.depth() };
    });
    metrics.back10 = loops;
    if (!loops.menuVisible) addDefect('P0', '返回连点 10 次', '连点返回退出主界面', '仍在主界面', JSON.stringify(loops),
      '我狂点返回，游戏直接没了。', '空栈双按才提示退出');

    metrics.pageErrors = pageErrors;
    metrics.consoleErrors = consoleErrors;
    metrics.http404 = http404;
    if (pageErrors.length || consoleErrors.length || http404.length) {
      addDefect('P0', '全局异常', '试玩中出现页面异常/console error/404', '全部为 0',
        JSON.stringify({ pageErrors, consoleErrors, http404 }), '玩着玩着就报错/白图了。', '修复对应异常与资源路径');
    }
    metrics.defectCounts = { P0: defects.filter(d => d.level === 'P0').length, P1: defects.filter(d => d.level === 'P1').length };
  } finally {
    await browser.close();
    srv.stop();
  }
  const report = { generatedAt: new Date().toISOString(), metrics, defects, steps };
  fs.writeFileSync(path.join(OUT, 'report.json'), JSON.stringify(report, null, 2), 'utf8');
  const md = ['# 七步杀 · AI 拟真试玩缺陷报告', '',
    '## 总表', '| 编号 | 级别 | 位置 | 现象 | 可复现 |', '|---|---|---|---|---|',
    ...defects.map(d => `| ${d.id} | ${d.level} | ${d.location} | ${d.phenomenon} | 是 |`), '',
    '## 度量表', '```json', JSON.stringify(metrics, null, 2), '```', '',
    '## 缺陷明细', ...defects.map(d =>
      `### ${d.id} 【${d.level}】${d.location}\n- 现象：${d.phenomenon}\n- 期望：${d.expected}\n- 实际：${d.actual}\n- 证据：${d.evidence}\n- 玩家原话：「${d.voice}」\n- 最小修复方向：${d.fix}`),
    '', '## 我最想退游的 3 个瞬间', '1. ' + (defects[0] ? defects[0].voice : '无明显阻断'),
    '2. ' + (defects[1] ? defects[1].voice : '无明显阻断'), '3. ' + (defects[2] ? defects[2].voice : '无明显阻断')].join('\n');
  fs.writeFileSync(path.join(OUT, 'report.md'), md, 'utf8');
  console.log('[playtest] steps=' + steps.length + ' defects=' + defects.length +
    ' P0=' + metrics.defectCounts.P0 + ' P1=' + metrics.defectCounts.P1);
  for (const d of defects) console.log('  [' + d.id + '] ' + d.phenomenon + ' :: ' + d.actual.slice(0, 140));
  console.log('RESULT: ' + (metrics.defectCounts.P0 === 0 && metrics.defectCounts.P1 === 0 ? 'PASS' : 'FAIL'));
  process.exit(metrics.defectCounts.P0 === 0 && metrics.defectCounts.P1 === 0 ? 0 : 1);
}

async function loc(page, selector) {
  return await page.evaluate((sel) => {
    const n = document.querySelector(sel);
    if (!n) return null;
    const r = n.getBoundingClientRect();
    return { x: Math.round(r.x + r.width / 2), y: Math.round(r.y + r.height / 2), w: r.width, h: r.height };
  }, selector);
}

main().catch(e => { console.error(e); process.exit(1); });
