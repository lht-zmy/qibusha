/*
 * 七步杀 · 主动技可选性与 AI 难度分级技能使用验收
 * 运行：node tests/skill-usability-check.js（内置静态服务自动启停，跑完即关）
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
    await page.waitForFunction(() => !!(window.QBS && QBS.Core && QBS.Main && QBS.AI), { timeout: 15000 });

    // ① 主动技判定覆盖（95 条规范不再全被判 TRIGGERED）
    const manualCount = await page.evaluate(() => {
      QBS.Main.start({ mode: 'duel', seed: 1 }); // 初始化引擎以挂载 Core.isManualSkill
      const specs = QBS.SKILLS_SPEC.skills || [];
      return { total: specs.length, manual: specs.filter(s => QBS.Core.isManualSkill(s)).length };
    });
    check('主动技判定能识别规范中的出牌阶段主动技', manualCount.manual >= 15, JSON.stringify(manualCount));

    // ② 克劳德「军队开路」左下角名称按钮 + 操作提示 + 弃牌换标记
    await page.evaluate(() => {
      QBS.Main.start({ mode: 'duel', humanHeroId: 's2_chieftain', seed: 7 });
      const g = QBS.Main.game();
      g.raw.current = 0; g.raw.phase = 'play'; g.raw.pending = { type: 'play', pid: 0 };
      QBS.Render.render(g.getState(0));
    });
    const btn = await page.evaluate(() => {
      const b = document.querySelector('.skill-btn[data-skill-id="skill_keliaode_jundui"]');
      const r = b && b.getBoundingClientRect();
      return { text: b && b.textContent.trim(), state: b && b.getAttribute('data-state'),
               available: b && b.getAttribute('data-available'),
               left: r && r.left, bottom: r && r.bottom, h: r && r.height,
               legal: (QBS.Main.game().getState(0).legal || []).some(a => a.type === 'skill' &&
                 a.skillId === 'skill_keliaode_jundui') };
    });
    check('克劳德主动技在出牌阶段为 NeedTarget，按钮在左下角并显示技能名',
      btn.text.includes('军队开路') && btn.state === 'NeedTarget' && btn.available === '1' && btn.legal &&
      btn.left < 400 && btn.bottom > 240 && btn.h >= 44, JSON.stringify(btn));

    const coach = await page.evaluate(() => {
      const g = QBS.Main.game();
      g.raw.current = 0; g.raw.phase = 'play'; g.raw.pending = { type: 'play', pid: 0 };
      QBS.Render.render(g.getState(0));
      document.querySelector('.skill-btn[data-skill-id="skill_keliaode_jundui"]').click();
      return {
        param: (document.querySelector('.skill-param-copy') || {}).textContent || '',
        broadcast: (document.getElementById('qbs-broadcast') || {}).textContent || '',
        legalCards: document.querySelectorAll('.hand-card.param-legal').length
      };
    });
    check('点击主动技出现操作提示与可选手牌',
      coach.param.includes('军队开路') && coach.param.includes('请选择 1 张手牌') &&
      coach.broadcast.includes('军队开路') && coach.legalCards > 0, JSON.stringify(coach));

    const settled = await page.evaluate(() => {
      document.querySelector('.hand-card.param-legal').click();
      const g = QBS.Main.game();
      return { markers: g.raw.players[0].markers, hand: g.raw.players[0].hand.length,
               used: !!g.raw.flags.manualSkillUsed[0].skill_keliaode_jundui };
    });
    check('按提示弃牌后获得士兵标记并消耗次数',
      settled.markers.SOLDIER === 1 && settled.used && settled.hand === 3, JSON.stringify(settled));

    // ③ AI 三档难度技能使用率
    const aiStats = await page.evaluate(() => {
      const out = {};
      for (const lv of [1, 2, 3]) {
        let uses = 0, games = 40, manualOffers = 0;
        for (let n = 0; n < games; n++) {
          QBS.Main.start({ mode: 'duel', humanHeroId: 's2_chieftain', seed: 1000 + lv * 1000 + n });
          const g = QBS.Main.game();
          // 让 AI(1) 与玩家(0) 都由 AI 决策，统计 AI 主动发动技能次数
          let steps = 0;
          while (!g.raw.gameOver && steps < 600) {
            const pid = g.raw.pending ? g.raw.pending.pid : g.raw.current;
            const st = g.getState(pid);
            const m = (st.legal || []).filter(a => a.type === 'skill');
            if (pid === 1) manualOffers += m.length;
            const act = QBS.AI.aiDecide(st, pid, lv);
            if (pid === 1 && act && act.type === 'skill') uses++;
            g.step(act);
            steps++;
          }
        }
        out[lv] = { uses, manualOffers };
      }
      return out;
    });
    const rate = lv => aiStats[lv].manualOffers ? aiStats[lv].uses / aiStats[lv].manualOffers : 0;
    // v1.0.15：限次清零与距离修复后，AI 合法技能机会（manualOffers）增多，困难档实际使用率稳定在 0.75~0.85；
// 仍保持“简单 < 一般 < 困难、困难 ≥ 0.75 且高于一般”的判定口径
    check('AI 技能使用率随难度递增（简单低、一般稳定、困难灵活）',
      rate(1) < rate(2) && rate(2) >= 0.6 && rate(3) >= 0.75 && rate(3) > rate(2),
      JSON.stringify({ rates: [rate(1), rate(2), rate(3)].map(x => +x.toFixed(2)), aiStats }));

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
