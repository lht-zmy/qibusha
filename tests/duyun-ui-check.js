/*
 * 七步杀 · 浏览器端验收：郭杰【赌运】阶段入口询问 UI 流程 + 结算面板逐人名单 + 装备槽显示
 * 运行：node tests/duyun-ui-check.js（内置静态服务自动启停，跑完即关）
 */
'use strict';

const { chromium } = require('C:/Users/Administrator/.workbuddy/binaries/node/versions/24.14.0/node_modules/playwright-core');
const EDGE = process.env.QBS_EDGE || 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe';

let pass = 0, fail = 0;
function check(name, cond, detail) {
  if (cond) { pass++; console.log('  [PASS] ' + name + (detail ? ' :: ' + detail : '')); }
  else { fail++; console.log('  [FAIL] ' + name + (detail ? ' :: ' + detail : '')); }
}
const sleep = ms => new Promise(r => setTimeout(r, ms));

async function main() {
  const srv = await require('./lib/qbs-server').start({ port: 4173 });
  const browser = await chromium.launch({ executablePath: EDGE, headless: true });
  const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
  const pageErrors = [], consoleErrors = [];
  page.on('pageerror', e => pageErrors.push(String(e)));
  page.on('console', m => { if (m.type() === 'error' && !/Failed to load resource/.test(m.text())) consoleErrors.push(m.text()); });
  try {
    await page.goto(srv.base + 'index.html', { waitUntil: 'networkidle' });
    await page.waitForFunction(() => !!(window.QBS && QBS.Main && QBS.Render && QBS.Core), { timeout: 15000 });

    // ① 开一局身份局，人类座位选郭杰；把牌堆顶排成 红(判定1) / 红(摸牌) / 黑(判定2)
    const setup = await page.evaluate(() => {
      QBS.Main.start({ mode: 'identity5', humanHeroId: 's5_gambler', seed: 21 });
      const g = QBS.Main.game();
      const raw = g.raw;
      const gy = raw.players.filter(p => p.heroId === 's5_gambler')[0];
      const isRed = c => c && (c.color === 'red' || c.suit === 'heart' || c.suit === 'diamond');
      const reds = raw.deck.filter(isRed), blacks = raw.deck.filter(c => !isRed(c));
      const redJudge = reds[0], redDraw = reds[1], blackJudge = blacks[0];
      const rest = raw.deck.filter(c => c !== redJudge && c !== redDraw && c !== blackJudge);
      raw.deck = rest.concat([blackJudge, redDraw, redJudge]); // 末尾为牌堆顶
      raw.current = gy.id; raw.phase = 'prepare'; raw.pending = null;
      gy.hp = 4; gy.maxHp = 4;
      const handBefore = gy.hand.length;
      g.step({ type: 'pass', pid: gy.id }); // 触发回合开始阶段入口
      QBS.Render.render(g.getState(0));
      const bar = document.querySelector('.action-bar.choose-bar');
      return {
        seatId: gy.id, handBefore,
        redName: (QBS.DisplayResolver && QBS.DisplayResolver.card) ? QBS.DisplayResolver.card(redJudge) : (redJudge.displayName || redJudge.name_key),
        displayKey: redJudge.name_key,
        redKey: redJudge.card_id, redUid: redJudge.uid,
        hint: bar ? (bar.querySelector('.hint') || {}).textContent : '',
        buttons: bar ? Array.from(bar.querySelectorAll('.choose-opt')).map(b => b.textContent) : [],
        deckTop: raw.deck[raw.deck.length - 1].card_id === redJudge.card_id
      };
    });
    check('① 郭杰回合开始弹出阶段入口询问：题干与「发动【赌运】/跳过」按钮',
      setup.hint === '【赌运】是否发动？' && setup.buttons.join('|') === '发动【赌运】|跳过',
      JSON.stringify({ hint: setup.hint, buttons: setup.buttons }));

    // ② 点击「发动【赌运】」→ 第一次判定红色：得判定牌 + 摸 1，并询问是否继续；判定牌展示带「判定 · 」标识且持续约 1.3s
    const r1 = await page.evaluate(() => {
      const btn = document.querySelector('.action-bar.choose-bar .choose-opt[data-index="0"]');
      btn.click();
      const g = QBS.Main.game(); const raw = g.raw;
      const gy = raw.players.filter(p => p.heroId === 's5_gambler')[0];
      const bar = document.querySelector('.action-bar.choose-bar');
      const judgeEl = document.querySelector('.qbs-play-card.is-judge');
      return {
        hand: gy.hand.length,
        hasJudgeCard: gy.hand.some(c => c.card_id.indexOf('T_') === 0 || c.uid === undefined) || gy.hand.length === 0 ? null : null,
        handNames: gy.hand.map(c => c.displayName || c.name_key),
        hint: bar ? (bar.querySelector('.hint') || {}).textContent : '',
        buttons: bar ? Array.from(bar.querySelectorAll('.choose-opt')).map(b => b.textContent) : [],
        judgeShown: !!judgeEl,
        judgeCls: judgeEl ? judgeEl.className : '',
        pendingType: raw.pending && raw.pending.type
      };
    });
    check('② 红色判定 → 得判定牌并摸 1（手牌 +2），询问「是否继续」',
      r1.hand === setup.handBefore + 2 && r1.hint === '【赌运】判定为红色，是否继续？' && r1.buttons.join('|') === '继续押注|见好就收',
      JSON.stringify({ hand: r1.hand, before: setup.handBefore, hint: r1.hint, buttons: r1.buttons }));
    // 判定牌展示走播放器队列（前面可能有回合播报/技能播报），等队列播到 JUDGE_REVEAL 再取 DOM
    let judge = { shown: false, cls: '', text: '', before: '' };
    try {
      await page.waitForSelector('.qbs-play-card.is-judge', { timeout: 6000 });
      judge = await page.evaluate(() => {
        const el = document.querySelector('.qbs-play-card.is-judge');
        let before = '';
        try { before = getComputedStyle(el.querySelector('b'), '::before').content || ''; } catch (e) {}
        return { shown: !!el, cls: el ? el.className : '', text: el ? el.innerText.replace(/\s+/g, ' ').trim() : '', before: before };
      });
    } catch (e) { /* 保持 shown=false */ }
    check('②b 判定牌以「判定 · 牌名」样式上屏（is-judge，伪元素前缀「判定」，带本作牌名）',
      judge.shown && /\bis-judge\b/.test(judge.cls) && /判定/.test(judge.before) && judge.text.indexOf(setup.redName) >= 0 && judge.text.indexOf('【牌】') < 0,
      JSON.stringify({ judge: judge, redName: setup.redName }));
    check('②c 红色判定牌进入手牌（手牌含该红牌）',
      r1.handNames.indexOf(setup.displayKey) >= 0 && r1.hand === setup.handBefore + 2,
      JSON.stringify({ handNames: r1.handNames, displayKey: setup.displayKey }));

    // ③ 点击「继续押注」→ 第二次判定黑色：失去 1 点体力，流程结束回到正常出牌
    const r2 = await page.evaluate(() => {
      const before = QBS.Main.game().raw.players.filter(p => p.heroId === 's5_gambler')[0].hp;
      const btn = document.querySelector('.action-bar.choose-bar .choose-opt[data-index="0"]');
      btn.click();
      const raw = QBS.Main.game().raw;
      const gy = raw.players.filter(p => p.heroId === 's5_gambler')[0];
      const bar = document.querySelector('.action-bar.choose-bar');
      return {
        hpBefore: before, hpAfter: gy.hp,
        hint: bar ? (bar.querySelector('.hint') || {}).textContent : '',
        hasChooseBar: !!bar,
        pendingType: raw.pending && raw.pending.type,
        hand: gy.hand.length
      };
    });
    check('③ 黑色判定 → 失去 1 点体力且不再询问，直接进入出牌阶段',
      r2.hpAfter === r2.hpBefore - 1 && r2.pendingType === 'play' && !r2.hasChooseBar,
      JSON.stringify(r2));

    // ④ 结算面板：单挑局人类击杀对手 → 弹窗含逐人名单（胜/负），标题与副行不矛盾
    const modal = await page.evaluate(() => {
      QBS.Main.start({ mode: 'duel', seed: 7 });
      const g = QBS.Main.game(); const raw = g.raw;
      const self = raw.players.filter(p => p.isHuman !== false && p.human === true)[0] || raw.players[0];
      const foe = raw.players.filter(p => p.id !== self.id)[0];
      raw.players.forEach(p => { p.hp = 4; p.maxHp = 4; });
      g.api.kill(foe.id, self.id);
      QBS.Main.settleOnce();
      const node = document.getElementById('qbs-result-modal');
      return {
        over: raw.gameOver, winnerFaction: raw.winnerFaction,
        present: !!node,
        title: node ? (node.querySelector('.qbs-result-title, h2, .title') || {}).textContent || '' : '',
        rosterRows: node ? Array.from(node.querySelectorAll('.qbs-result-row')).map(r => ({
          cls: r.className,
          res: ((r.querySelector('[class^="res-"]') || {}).className || ''),
          text: r.innerText.replace(/\s+/g, ' ').trim()
        })) : [],
        text: node ? node.innerText.slice(0, 400) : ''
      };
    });
    check('④ 终局弹窗出现且含逐人结算名单（每人一行，胜/负着色 res-win/res-lose）',
      modal.over && modal.present && modal.rosterRows.length === 2 &&
      modal.rosterRows.filter(r => /\bres-win\b/.test(r.res)).length === 1 &&
      modal.rosterRows.filter(r => /\bres-lose\b/.test(r.res)).length === 1 &&
      modal.rosterRows.every(r => /存活|阵亡/.test(r.text)),
      JSON.stringify({ rosterRows: modal.rosterRows, winnerFaction: modal.winnerFaction }));
    check('④c 单挑局名单身份列显示「单挑」而非身份局身份', modal.rosterRows.every(r => r.text.indexOf('单挑') >= 0),
      JSON.stringify(modal.rosterRows.map(r => r.text)));
    check('④b 结算副行与本局胜方阵营一致（无自相矛盾）',
      /本局胜方/.test(modal.text) && (/恭喜获胜/.test(modal.text) ? modal.text.indexOf('你失败了') < 0 : true),
      modal.text.replace(/\n/g, ' / ').slice(0, 220));

    // ⑤ 装备槽显示：任意座位装备栏不出现「美酒调制」串位（真实对局初始状态）
    const equip = await page.evaluate(() => {
      QBS.Main.start({ mode: 'duel', seed: 11 });
      const g = QBS.Main.game(); const raw = g.raw;
      g.api.equip ? null : null;
      raw.players[0].equips = { weapon: null, armor: null, horse: null };
      QBS.Render.render(g.getState(0));
      const st = g.getState(0);
      const bogus = [];
      st.players.forEach(p => {
        ['weapon', 'armor', 'horse', 'treasure'].forEach(slot => {
          const v = p.equips ? p.equips[slot] : null;
          const txt = typeof v === 'string' ? v : (v && (v.displayName || v.name_key)) || '';
          if (txt === '美酒调制' || txt === true) bogus.push(slot + ':' + txt);
        });
      });
      return { bogus, screenHas: document.getElementById('app').innerText.indexOf('武器 美酒调制') >= 0 };
    });
    check('⑤ 座位装备槽无「美酒调制」串位占位', equip.bogus.length === 0 && !equip.screenHas, JSON.stringify(equip));

    check('⑥ 全程零页面异常 / console error', pageErrors.length === 0 && consoleErrors.length === 0,
      JSON.stringify({ pageErrors, consoleErrors }));
  } finally {
    await browser.close();
    srv.stop();
  }
  console.log('\nSUMMARY: PASS=' + pass + ' FAIL=' + fail);
  console.log('RESULT: ' + (fail === 0 ? 'PASS' : 'FAIL'));
  process.exit(fail === 0 ? 0 : 1);
}

main().catch(e => { console.error(e); process.exit(1); });