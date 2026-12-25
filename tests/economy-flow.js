/*
 * 七步杀 v1.0.7 · 金币商城 / 卡面 / 成就 / 自选包 / 工坊 真实浏览器全链路验收
 * 运行：node tests/economy-flow.js  （前置：python tools/serve-mime.py --directory src --port 4173）
 */
'use strict';

const fs = require('fs');
const path = require('path');
const { chromium } = require('C:/Users/Administrator/.workbuddy/binaries/node/versions/24.14.0/node_modules/playwright-core');

const OUT = path.join(__dirname, 'results');
const BASE = process.env.QBS_URL || 'http://127.0.0.1:4173/';
const EDGE = process.env.QBS_EDGE || 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe';
const checks = [];
let pass = 0, fail = 0;

function check(name, cond, detail) {
  const ok = !!cond;
  checks.push({ name, ok, detail: detail == null ? '' : String(detail) });
  if (ok) pass++; else fail++;
  console.log((ok ? '  [PASS] ' : '  [FAIL] ') + name + (detail ? ' :: ' + detail : ''));
}

async function main() {
  fs.mkdirSync(OUT, { recursive: true });
  const browser = await chromium.launch({ executablePath: EDGE, headless: true });
  const pageErrors = [], resourceErrors = [];
  try {
    const page = await browser.newPage({ viewport: { width: 1600, height: 900 } });
    page.on('pageerror', e => pageErrors.push('PAGEERROR ' + e.message));
    page.on('console', m => { if (m.type() === 'error') resourceErrors.push('CONSOLE ' + m.text()); });
    page.on('requestfailed', r => resourceErrors.push('REQFAIL ' + r.url()));
    page.on('response', r => { if (r.status() >= 400) resourceErrors.push('HTTP ' + r.status() + ' ' + r.url()); });

    // 1. 冷启动与账本初始化
    await page.goto(BASE, { waitUntil: 'networkidle' });
    await page.evaluate(() => { localStorage.clear(); QBS.Ledger.reset(); QBS.Ledger.load(); });
    await page.reload({ waitUntil: 'networkidle' });
    const boot = await page.evaluate(() => ({
      ledger: !!QBS.Ledger, shopUI: !!QBS.ShopUI,
      state: QBS.Ledger.getState(),
      menuCoins: document.querySelector('.menu-stat.coins b')?.textContent,
      menuGems: document.querySelector('.menu-stat.gems b')?.textContent,
      menuText: document.querySelector('.screen-menu')?.textContent || ''
    }));
    check('账本与商城 UI 已装载', boot.ledger && boot.shopUI);
    check('新号金币/积分均为 0 且与菜单同步', boot.state.coins === 0 && boot.state.points === 0 &&
      boot.menuCoins === '0' && boot.menuGems === '0', `${boot.menuCoins}/${boot.menuGems}`);
    check('菜单无充值/内购/付费入口', !/充值|内购|礼包|支付/.test(boot.menuText));
    check('主界面显示金币商城与卡背卡面入口', /英雄商城/.test(boot.menuText) && /卡背卡面/.test(boot.menuText));

    // 2. 英雄商城：五态与动态折算局数
    await page.click('[data-entry-id="hero_shop"]');
    const shop = await page.evaluate(() => {
      const cards = [...document.querySelectorAll('.qbs-ec-hero-card')];
      return {
        total: cards.length,
        estimates: [...document.querySelectorAll('.qbs-ec-estimate,.qbs-ec-shortage')].map(n => n.textContent.trim()),
        daily: document.querySelector('.qbs-ec-daily-text')?.textContent || document.querySelector('.screen')?.textContent.slice(0, 160),
        freeBadge: !!document.querySelector('[data-act="shop-free-select"]')
      };
    });
    check('商城 82 位英雄全部列出', shop.total === 82, shop.total);
    check('每张未拥有英雄显示动态「约 N 局可解锁」', shop.estimates.length >= 76 &&
      shop.estimates.every(t => /约\s*\d+\s*局可解锁/.test(t)), shop.estimates.length + ' 条, 首条=' + shop.estimates[0]);
    check('商城无锁定英雄（SG40 全部可购）', await page.evaluate(() =>
      QBS.Ledger.getShopView().every(h => h.status !== 'locked')));
    check('限时选贤入口存在', shop.freeBadge);
    await page.screenshot({ path: path.join(OUT, 'economy-shop-1600.png') });

    // 3. 选贤：6 季各 1，提交后不可改
    await page.click('[data-act="shop-free-select"]');
    const freeResult = await page.evaluate(() => {
      const groups = [...document.querySelectorAll('.qbs-ec-free-group,.qbs-ec-free-season')];
      return { groups: groups.length, acts: [...document.querySelectorAll('[data-act^="free-"]')].map(n => n.getAttribute('data-act')) };
    });
    check('选贤六赛季分组就绪', freeResult.groups >= 6 || freeResult.acts.filter(a => a === 'free-pick').length >= 6,
      JSON.stringify(freeResult.acts.slice(0, 8)));
    const freeOk = await page.evaluate(() => {
      const seasons = ['S1', 'S2', 'S3', 'S5', 'S6', 'S7'];
      const picks = [];
      for (const s of seasons) {
        const b = [...document.querySelectorAll('[data-act^="free-pick"]')]
          .find(n => (n.getAttribute('data-season') || '').toUpperCase() === s ||
            (n.closest('[data-season]')?.getAttribute('data-season') || '').toUpperCase() === s);
        if (b) { b.click(); picks.push(s); }
      }
      const confirm = document.querySelector('[data-act="free-confirm"]');
      if (confirm) confirm.click();
      const finalCfm = document.querySelector('[data-act="free-confirm-yes"]');
      if (finalCfm) finalCfm.click();
      const st = QBS.Ledger.getState();
      return { picks: picks.length, freeSlots: st.freeSlots.length, owned: st.ownedHeroes.length, coins: st.coins,
        again: QBS.Ledger.selectFreeSlots(st.freeSlots).ok };
    });
    check('选贤提交 6 名永久免费英雄且金币不变', freeOk.freeSlots === 6 && freeOk.owned === 6 &&
      freeOk.coins === 0 && freeOk.again === false, JSON.stringify(freeOk));

    // 4. 首局结算：逐项明细 + 成就 + 自选包触发
    const settle = await page.evaluate(() => {
      const before = QBS.Ledger.getState().coins;
      const r = QBS.Ledger.settleMatch({
        opponent: 'ai', difficulty: 3, won: true, identity: 'renegade',
        durationMs: 780000, actions: 12, surrendered: false,
        heroId: 's1_bartender', season: 'S1', maxDamageInTurn: 3,
        cardsPlayedInGame: 9, tookDamage: false,
        cardUsedCounts: { strike: 4, dodge: 2 }, seasonHeroWins: { S1: ['s1_bartender'] }
      });
      const sumB = r.breakdown.reduce((a, b) => a + b.value, 0);
      const sumP = r.pointsBreakdown.reduce((a, b) => a + b.value, 0);
      const st = QBS.Ledger.getState();
      return { before, coins: r.coins, points: r.points, sumB, sumP, breakdown: r.breakdown.length,
        achievements: r.achievements.length, packTriggered: r.packTriggered,
        nowCoins: st.coins, nowPoints: st.points, pending: st.pendingPack };
    });
    check('逐项明细之和等于实际发放金币与积分', settle.sumB === settle.coins && settle.sumP === settle.points,
      `金币 ${settle.sumB}=${settle.coins} 积分 ${settle.sumP}=${settle.points}`);
    check('结算产生金币、积分与成就奖励', settle.coins > 0 && settle.points > 0 && settle.achievements >= 1,
      `coins=${settle.coins}, points=${settle.points}, ach=${settle.achievements}`);
    check('首局结束触发卡面自选包', settle.packTriggered === 'first' && !!settle.pending &&
      settle.pending.cosmeticIds.length === 14, `pack=${settle.packTriggered}, pool=${settle.pending?.cosmeticIds?.length}`);
    check('自选包池不含成就/活动限定', await page.evaluate(() =>
      QBS.Ledger.getPendingPack().cosmeticIds.every(id => {
        const c = QBS.COSMETICS.cosmetics.find(x => x.cosmetic_id === id);
        return c && c.type === 'cardface' && (c.tier === 'common' || c.tier === 'fine') && c.source === 'shop';
      })));

    // 5. 结算面板明细抽屉
    const settleHtml = await page.evaluate(() => QBS.ShopUI.renderSettlement(
      { won: true }, QBS.Ledger.settleMatch({
        opponent: 'ai', difficulty: 2, won: false, identity: 'rebel', durationMs: 300000,
        actions: 8, heroId: 's1_bartender', season: 'S1'
      })));
    check('结算面板含可展开明细抽屉', /settle-detail/.test(settleHtml) && /qbs-ec-settle-drawer/.test(settleHtml) &&
      /积分明细/.test(settleHtml));

    // 6. 首局自选包三段演出 + 确认装备
    await page.goto(BASE + '?screen=pack', { waitUntil: 'networkidle' });
    await page.waitForTimeout(1300);
    const packStage2 = await page.evaluate(() => ({
      phase: QBS.ShopUI.getState().pack.phase,
      hasSkip: !!document.querySelector('[data-act="pack-skip"]')
    }));
    check('自选包三段演出进入开包阶段并可跳过', packStage2.phase >= 2 && packStage2.hasSkip, JSON.stringify(packStage2));
    await page.screenshot({ path: path.join(OUT, 'economy-pack-1600.png') });
    const packPick = await page.evaluate(() => {
      const skip = document.querySelector('[data-act="pack-skip"]');
      if (skip) skip.click();
      const expand = document.querySelector('[data-act="pack-expand"]');
      if (expand) expand.click();
      const items = document.querySelectorAll('[data-act="pack-pick"]');
      const target = [...items].find(n => n.getAttribute('data-cosmetic-id') === 'CF_SUWEN_RED') || items[0];
      if (target) target.click();
      const preview = !!document.querySelector('.qbs-cf-preview');
      const cfm = document.querySelector('[data-act="pack-confirm"]');
      if (cfm) cfm.click();
      const yes = document.querySelector('[data-act="pack-confirm-yes"]');
      if (yes) yes.click();
      const app = QBS.Ledger.getAppearance('default');
      const owned = QBS.Ledger.getState().ownedHeroes[0] || 'default';
      return { items: items.length, equipped: (app.cardface && app.cardface.cosmetic_id) ||
        (QBS.Ledger.getAppearance(owned).cardface || {}).cosmetic_id,
        pending: QBS.Ledger.getPendingPack(), preview };
    });
    check('自选包 14 套网格 + 真实 3+1 牌面预览', packPick.items === 14 && packPick.preview, JSON.stringify(packPick));
    check('选中卡面后立即装备并清除待领取', !!packPick.equipped && !packPick.pending, JSON.stringify(packPick));

    // 7. 卡面装载到真实对局手牌（插画区裁切 + 文本层在上）
    await page.evaluate(() => {
      QBS.Main.start({ heroId: QBS.Ledger.getState().ownedHeroes[0], seed: 1 });
    });
    const battleCf = await page.evaluate(() => {
      const layer = document.querySelector('.hand-card .qbs-cf-layer');
      const art = layer && layer.querySelector('.qbs-cf-art');
      const name = document.querySelector('.hand-card .card-name');
      return {
        layer: !!layer, cfid: layer && layer.getAttribute('data-cf'),
        artOverflow: art && getComputedStyle(art).overflow,
        artRect: art && [art.style.left, art.style.top, art.style.width, art.style.height],
        nameZ: name && getComputedStyle(name).zIndex,
        layerZ: layer && getComputedStyle(layer).zIndex
      };
    });
    const artRectNums = (battleCf.artRect || []).map(v => parseFloat(v));
    const artRectOk = artRectNums.length === 4 &&
      ['6', '12', '88', '62'].every((n, i) => Math.abs(artRectNums[i] - Number(n)) < 0.01);
    check('手牌已应用已装备卡面且插画区严格裁切', battleCf.layer && battleCf.artOverflow === 'hidden' &&
      artRectOk && Number(battleCf.nameZ) > Number(battleCf.layerZ),
      JSON.stringify(battleCf));

    // 8. 商城购买事务 / 不足提示 / 先试用一次
    await page.goto(BASE + '?screen=shop', { waitUntil: 'networkidle' });
    const shopTx = await page.evaluate(() => {
      const L = QBS.Ledger, st = L.getState();
      st.coins = 4000; L.save();
      const expensive = L.getShopView().find(h => h.price === 6800 &&
        st.ownedHeroes.indexOf(h.heroId) < 0);
      const poor = L.buyHero(expensive.heroId);
      const coinsAfterPoor = L.getState().coins;
      const buyTarget = L.getShopView().find(h => h.price === 1800 &&
        st.ownedHeroes.indexOf(h.heroId) < 0).heroId;
      const ok = L.buyHero(buyTarget); // 1800
      const st2 = L.getState();
      const trialTarget = L.getShopView().find(h => st.ownedHeroes.indexOf(h.heroId) < 0).heroId;
      const t1 = L.useTrial(trialTarget);
      const t2 = L.useTrial(trialTarget);
      return { poorOk: poor.ok, shortage: poor.shortage, coinsAfterPoor,
        buyOk: ok.ok, price: ok.price, remaining: st2.coins,
        owned: st2.ownedHeroes.indexOf(buyTarget) >= 0,
        trial1: t1.ok, trial2: t2.ok };
    });
    check('金币不足不扣币并给出差额', !shopTx.poorOk && shopTx.shortage > 0 && shopTx.coinsAfterPoor === 4000,
      JSON.stringify(shopTx));
    check('购买扣币与解锁同一事务', shopTx.buyOk && shopTx.price === 1800 && shopTx.remaining === 2200 && shopTx.owned);
    check('先试用每英雄仅一次', shopTx.trial1 && !shopTx.trial2);

    // 9. 成就与卡面/卡背目录
    await page.goto(BASE + '?screen=cosmetics', { waitUntil: 'networkidle' });
    const cat = await page.evaluate(() => {
      const L = QBS.Ledger;
      const face = L.getCatalog('cardface'), back = L.getCatalog('cardback'), ach = L.getAchievementView();
      const lone = ach.find(a => a.name === '独行者');
      return { face: face.length, back: back.length, ach: ach.length,
        loneTarget: lone && lone.target, loneGroup: lone && lone.group,
        beforeCoins: L.getState().coins };
    });
    check('目录 33 卡面 / 16 卡背 / 20 成就', cat.face === 33 && cat.back === 16 && cat.ach === 20, JSON.stringify(cat));
    check('独行者成就目标 10 且单独分组', cat.loneTarget === 10 && cat.loneGroup === 'renegade');
    const loneDone = await page.evaluate(() => {
      const L = QBS.Ledger;
      const need = L.getAchievementView().find(a => a.name === '独行者').remaining;
      let got = false, coins = 0, face = null;
      for (let i = 0; i < need; i++) {
        const r = L.settleMatch({ opponent: 'ai', difficulty: 3, won: true, identity: 'renegade',
          durationMs: 300000, actions: 6, heroId: 's1_bartender', season: 'S1' });
        const a = r.achievements.find(x => x.name === '独行者');
        if (a) { got = true; coins = a.reward_coins; face = a.reward_cosmetic_id; }
      }
      return { got, coins, face, owned: L.getState().unlockedCosmetics.includes(face) };
    });
    check('独行者达成同时发放 400 金币与「独行」卡面', loneDone.got && loneDone.coins === 400 &&
      !!loneDone.face && loneDone.owned, JSON.stringify(loneDone));

    // 10. 工坊：积分在线生图未部署/违禁词均不扣积分
    await page.evaluate(() => {
      const b = document.querySelector('[data-act="cos-tab"][data-tab="studio"]');
      if (b) b.click();
    });
    const studio = await page.evaluate(async () => {
      const L = QBS.Ledger, before = L.getState().points;
      const r1 = await L.generateCardback({ prompt: '七色宝石纹样', theme: 'tpl_gem' });
      const r2 = await L.generateCardback({ prompt: '充值返利', theme: 'tpl_gem' });
      return { before, after: L.getState().points, r1, r2,
        hasRecharge: /充值/.test(document.querySelector('.screen')?.textContent || '') };
    });
    check('在线生图未部署时明确失败且未扣积分', studio.r1.ok === false && studio.r1.refunded === true &&
      studio.after === studio.before, JSON.stringify(studio.r1));
    check('违禁词拦截且未扣积分', studio.r2.ok === false && studio.r2.refunded === true &&
      studio.after === studio.before, JSON.stringify(studio.r2));

    // 11. 稍后领取 7 天过期
    const expiry = await page.evaluate(() => {
      const L = QBS.Ledger;
      const s = L.getState();
      s.pendingPack = { kind: 'first', issuedAt: Date.now() - 8 * 86400000,
        expiresAt: Date.now() - 86400000, cosmeticIds: ['CF_SUWEN_RED'] };
      L.save();
      return { pending: L.getPendingPack(),
        expiredLog: L.getState().telemetry.some(t => t.event === 'pack_expired') };
    });
    check('稍后领取超过 7 天作废并记录埋点', !expiry.pending && expiry.expiredLog, JSON.stringify(expiry));

    // 12. 手机视口无溢出与资源/脚本错误
    await page.setViewportSize({ width: 844, height: 390 });
    await page.goto(BASE + '?screen=cosmetics', { waitUntil: 'networkidle' });
    const phone = await page.evaluate(() => ({
      overflowX: document.documentElement.scrollWidth > document.documentElement.clientWidth + 2,
      overflowY: document.documentElement.scrollHeight > document.documentElement.clientHeight + 2,
      font: getComputedStyle(document.querySelector('.qbs-ec-cos-group h3')).fontFamily
    }));
    check('844×390 手机视口无页面级溢出', !phone.overflowX && !phone.overflowY, JSON.stringify(phone));
    check('卡面界面仍使用 QBS 自定义字体', /QBS Serif|QBS Sans/.test(phone.font), phone.font);
    check('全流程零页面异常与资源 404', pageErrors.length === 0 && resourceErrors.length === 0,
      JSON.stringify({ pageErrors, resourceErrors }));

    const report = { checks, pass, fail, pageErrors, resourceErrors };
    fs.writeFileSync(path.join(OUT, 'economy-flow-report.json'), JSON.stringify(report, null, 2));
    console.log('\nSUMMARY: PASS=' + pass + ' FAIL=' + fail);
    console.log('RESULT: ' + (fail === 0 ? 'PASS' : 'FAIL'));
    return fail === 0 ? 0 : 1;
  } finally {
    await browser.close();
  }
}

main().catch(e => { console.error(e); process.exit(1); });
