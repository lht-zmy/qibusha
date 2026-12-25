/*
 * 七步杀 · 技能操作提示弹窗可见性验收（不裁切、不溢出、可滚动）
 * 运行：node tests/skill-param-visible-check.js（内置静态服务自动启停，跑完即关）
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
    await page.waitForFunction(() => !!(window.QBS && QBS.Main && QBS.SkillUX), { timeout: 15000 });

    for (const vp of [{ width: 844, height: 390 }, { width: 1078, height: 500 },
                      { width: 1280, height: 720 }, { width: 1920, height: 1080 }]) {
      await page.setViewportSize(vp);
      const r = await page.evaluate(() => {
        QBS.Main.start({ mode: 'duel', humanHeroId: 's2_chieftain', seed: 7 });
        const g = QBS.Main.game();
        g.raw.current = 0; g.raw.phase = 'play'; g.raw.pending = { type: 'play', pid: 0 };
        QBS.Render.render(g.getState(0));
        // 注入一个带长文案 + 20 个选项的主动技，压测弹窗高度
        const Data = QBS.Core.Data;
        var opts = ['探测', '攻击', '治疗', '过牌', '控场', '恢复', '弃牌', '换牌',
                    '拼点', '强攻', '护甲', '响应', '反制', '火攻', '雷击', '藤蔓',
                    '圣光', '深蓝', '士兵', '装甲'];
        Data.skillById['qbs_long_param'] = {
          skill_id: 'qbs_long_param', trigger: 'BEFORE_USE_CARD', type: 'normal',
          condition: 'always', cost: 'none', limit_domain: 'PER_TURN',
          effects: ['EFF_CHOICE:' + opts.join('|')]
        };
        Data.lang.skills['qbs_long_param'] = { name: '长提示测试', text: '长提示测试技能' };
        Data.heroById['s2_chieftain'].skills.push('qbs_long_param');
        QBS.Render.render(g.getState(0));
        const btn = document.querySelector('.skill-btn[data-skill-id="qbs_long_param"]');
        if (btn) btn.click();
        const n = document.getElementById('skill-param');
        const box = n.getBoundingClientRect();
        const copy = n.querySelector('.skill-param-copy');
        const copyBox = copy && copy.getBoundingClientRect();
        return {
          show: n.classList.contains('show'),
          x: box.x, y: box.y, w: box.width, h: box.height, bottom: box.bottom, right: box.right,
          scrollH: n.scrollHeight, clientH: n.clientHeight,
          copyText: copy && copy.textContent,
          copyVisible: copyBox && copyBox.top >= box.top - 1 && copyBox.bottom <= box.bottom + 1,
          btnCount: n.querySelectorAll('.skill-param-opt').length,
          vw: innerWidth, vh: innerHeight
        };
      });
      check(vp.width + '×' + vp.height + ' 长提示+多选项弹窗完整在视口内',
        r.show && r.y >= 0 && r.x >= 0 && r.bottom <= r.vh + 1 && r.right <= r.vw + 1 &&
        r.copyVisible && r.btnCount >= 10,
        JSON.stringify(r));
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
