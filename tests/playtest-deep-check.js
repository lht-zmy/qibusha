/*
 * 七步杀 · 协议深度挖掘补测（热区/选中态/可撤销/决策信息/边界数据）
 * 运行：node tests/playtest-deep-check.js（内置静态服务自动启停，跑完即关）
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
  const page = await browser.newPage({ viewport: { width: 1920, height: 1080 } });
  const errors = [];
  page.on('pageerror', e => errors.push(String(e)));
  try {
    await page.goto(srv.base + 'index.html', { waitUntil: 'networkidle' });
    await page.waitForFunction(() => !!(window.QBS && QBS.Main), { timeout: 15000 });

    // 1 关键按钮热区（物理 ≥44px，对应 1080p 设计 88px 的缩放下限）
    for (const vp of [{ width: 844, height: 390 }, { width: 1920, height: 1080 }]) {
      await page.setViewportSize(vp);
      await page.evaluate(() => { QBS.UIRouter.reset(); QBS.Main.showMenu(); });
      const hit = await page.evaluate(() => {
        const sels = ['[data-act="menu-start"]', '[data-act="menu-entry"]', '[data-act="settings"]'];
        return sels.map(s => {
          const n = document.querySelector(s); const r = n && n.getBoundingClientRect();
          return { s, w: r && Math.round(r.width), h: r && Math.round(r.height) };
        });
      });
      check(vp.width + '×' + vp.height + ' 主界面关键按钮热区 ≥44px',
        hit.every(x => x.w >= 44 && x.h >= 44), JSON.stringify(hit));
    }

    // 2 决策信息齐备 + 选中态可辨 + 可撤销
    await page.setViewportSize({ width: 1280, height: 720 });
    const info = await page.evaluate(() => {
      QBS.Main.start({ mode: 'identity5', humanHeroId: 's2_chieftain', seed: 7 });
      const g = QBS.Main.game();
      g.raw.current = 0; g.raw.phase = 'play'; g.raw.pending = { type: 'play', pid: 0 };
      QBS.Render.render(g.getState(0));
      return {
        deck: (document.querySelector('.pile-stack.deck b') || {}).textContent || '',
        equipRows: document.querySelectorAll('.equip-row').length,
        skillBtns: Array.from(document.querySelectorAll('.skill-btn')).map(b => b.getAttribute('data-available')),
        hand: g.raw.players[0].hand.length
      };
    });
    check('决策信息齐备（牌堆剩余 / 装备区 / 技能可用态）',
      info.deck !== '' && info.equipRows >= 5 && info.skillBtns.length > 0, JSON.stringify(info));

    const cancel = await page.evaluate(() => {
      const g = QBS.Main.game();
      g.raw.current = 0; g.raw.phase = 'play'; g.raw.pending = { type: 'play', pid: 0 };
      const Data = QBS.Core.Data;
      Data.skillById['qbs_cancel_check'] = {
        skill_id: 'qbs_cancel_check', trigger: 'BEFORE_USE_CARD', type: 'normal',
        condition: 'always', cost: 'discard_hand:1', limit_domain: 'PER_TURN',
        effects: ['EFF_CHOICE:TARGET']
      };
      Data.lang.skills['qbs_cancel_check'] = { name: '取消测试', text: '取消测试技能' };
      Data.heroById['s2_chieftain'].skills = ['qbs_cancel_check'];
      g.raw.players[0].heroId = 's2_chieftain';
      QBS.Render.render(g.getState(0));
      document.querySelector('.skill-btn[data-skill-id="qbs_cancel_check"]').click();
      const legal = document.querySelectorAll('.hand-card.param-legal').length;
      document.querySelector('.hand-card.param-legal').click(); // 选一张，形成 selected 态（仍需选目标）
      const sel = document.querySelector('.hand-card.param-selected');
      const other = document.querySelector('.hand-card:not(.param-selected)');
      const st1 = sel && getComputedStyle(sel);
      const st2 = other && getComputedStyle(other);
      const distinct = !!(st1 && st2 && (st1.boxShadow !== st2.boxShadow || st1.filter !== st2.filter ||
        st1.transform !== st2.transform || st1.outline !== st2.outline));
      const cancelBtn = document.querySelector('[data-ux-act="param-cancel"]');
      if (cancelBtn) cancelBtn.click();
      return { legal, distinct, hadCancel: !!cancelBtn,
               residual: document.querySelectorAll('.param-legal,.param-selected,.param-dim').length,
               used: !!g.raw.flags.manualSkillUsed[0].qbs_cancel_check,
               markers: g.raw.players[0].markers };
    });
    check('选中态可辨且技能取消无残留、无效果生效',
      cancel.legal > 0 && cancel.distinct && cancel.hadCancel && cancel.residual === 0 &&
      !cancel.used && !cancel.markers.SOLDIER, JSON.stringify(cancel));

    // 3 边界数据：手牌 0 / 血量 1 / 牌堆 1 张
    const boundary = await page.evaluate(() => {
      QBS.Main.start({ mode: 'identity5', seed: 7 });
      const g = QBS.Main.game();
      g.raw.players[0].hand = [];
      g.raw.players[0].hp = 1;
      g.raw.deck = [g.raw.deck[0]];
      QBS.Render.render(g.getState(0));
      const st = g.getState(0);
      const act = QBS.AI.aiDecide(st, 0, 2);
      return { legal: (st.legal || []).length, action: act && act.type, noThrow: true };
    });
    check('边界数据（0 手牌 / 1 血 / 1 张牌堆）无异常',
      boundary.noThrow && boundary.action, JSON.stringify(boundary));

    // 4 管线 E 样板：赌运回合开始询问 + 判定颜色分支（验证五管线与改名）
    const ePipeline = await page.evaluate(() => {
      QBS.Main.start({ mode: 'identity5', humanHeroId: 's5_gambler', seed: 7 });
      const g = QBS.Main.game();
      let guard = 0, sawAsk = false;
      while (guard++ < 600) {
        const pid = g.raw.pending ? g.raw.pending.pid : g.raw.current;
        if (g.raw.pending && g.raw.pending.type === 'choose' &&
            String(JSON.stringify(g.raw.pending.prompt || '')).indexOf('赌运') >= 0) {
          sawAsk = true;
          g.step({ type: 'choose', pid: pid, option: g.raw.pending.options[0] });
          continue;
        }
        if (g.raw.current === 0 && g.raw.phase === 'prepare' && !g.raw.pending) break;
        g.step(QBS.AI.aiDecide(g.getState(pid), pid, 2));
      }
      const judgeEv = QBS.ActionFX.events().filter(e => e.type === 'JUDGE_REVEAL' && e.cardName).length;
      const duyun = (QBS.Core.Data.skillsSpec || []).filter(s => s.skill_id === 'skill_guojia_duyun')[0] || {};
      const me = g.raw.players[0];
      return { sawAsk, judgeEv, heroName: me.heroName, pipeline: QBS.Core.pipelineOf(duyun),
               limitUsed: me.limits['skill.skill_guojia_duyun:PER_TURN:used'] || 0 };
    });
    check('管线 E 样板：赌运回合开始询问 + 判定颜色分支生效（含改名郭杰）',
      ePipeline.sawAsk && ePipeline.judgeEv >= 1 && ePipeline.pipeline === 'E' &&
      ePipeline.limitUsed >= 1 && ePipeline.heroName === '郭杰', JSON.stringify(ePipeline));

    // 5 购买卡背不跳对局界面（Render.refresh 守卫）
    const cardbackBuy = await page.evaluate(() => {
      QBS.UIRouter.reset(); QBS.Main.showMenu();
      QBS.Main.showEconomy('cosmetics', { tab: 'cardback' });
      const before = document.querySelector('#app > div').className;
      QBS.Render.refresh(); // 曾把对局 DOM 重绘回来导致跳局
      const after = document.querySelector('#app > div').className;
      return { before: before.includes('qbs-ec-screen'), afterSame: before === after,
               battle: document.querySelector('.screen-battle') !== null };
    });
    check('商城购买/刷新后不跳到对局界面',
      cardbackBuy.before && cardbackBuy.afterSame && !cardbackBuy.battle, JSON.stringify(cardbackBuy));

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
