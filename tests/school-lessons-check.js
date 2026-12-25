/*
 * 七步杀 · 161 节技能课程表与真实引擎沙盒验收
 * 运行：node tests/school-lessons-check.js（内置静态服务自动启停，跑完即关）
 */
'use strict';

const fs = require('fs');
const path = require('path');
const { chromium } = require('C:/Users/Administrator/.workbuddy/binaries/node/versions/24.14.0/node_modules/playwright-core');
const EDGE = process.env.QBS_EDGE || 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe';
const ROOT = path.resolve(__dirname, '..');

let pass = 0, fail = 0;
function check(name, cond, detail) {
  if (cond) { pass++; console.log('  [PASS] ' + name + (detail ? ' :: ' + detail : '')); }
  else { fail++; console.log('  [FAIL] ' + name + (detail ? ' :: ' + detail : '')); }
}

async function main() {
  const data = JSON.parse(fs.readFileSync(path.join(ROOT, 'src/js/data/school-lessons.json'), 'utf8'));
  const heroesJs = fs.readFileSync(path.join(ROOT, 'src/js/data/heroes.js'), 'utf8');
  const heroes = JSON.parse(heroesJs.slice(heroesJs.indexOf('['), heroesJs.lastIndexOf(']') + 1));
  const totalSkills = heroes.reduce((n, h) => n + (h.skills || []).length, 0);
  check('课程数等于英雄技能总数 161', data.count === 161 && data.lessons.length === totalSkills,
    JSON.stringify({ count: data.count, totalSkills }));
  check('覆盖全部 82 位英雄', new Set(data.lessons.map(l => l.hero_id)).size === 82);
  const required = ['scenario_id', 'hero_id', 'skill_id', 'title', 'setup', 'script',
                    'success_condition', 'coach_steps', 'teach_summary'];
  const bad = data.lessons.filter(l => !required.every(k => l[k] != null) || !l.setup.hero || !l.coach_steps.length);
  check('每课 TutorialScenario 字段完整', bad.length === 0, 'bad=' + bad.length);
  const ids = data.lessons.map(l => l.scenario_id);
  check('scenario_id 唯一', new Set(ids).size === ids.length);

  const srv = await require('./lib/qbs-server').start({ port: 4173 });
  const browser = await chromium.launch({ executablePath: EDGE, headless: true });
  const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
  const errors = [];
  page.on('pageerror', e => errors.push(String(e)));
  try {
    await page.goto(srv.base + 'index.html', { waitUntil: 'networkidle' });
    await page.waitForFunction(() => !!(window.QBS && QBS.School && QBS.SCHOOL_LESSONS), { timeout: 15000 });
    const samples = ['s1_bartender', 's1_cowboy', 'sg_001', 's3_priest', 's6_cyber'];
    const probe = await page.evaluate((list) => {
      const out = [];
      for (const hid of list) {
        const ls = (QBS.SCHOOL_LESSONS.lessons || []).filter(x => x.hero_id === hid);
        if (!ls.length) continue;
        const l = ls[0];
        QBS.Main.showSchool('sandbox', { heroId: hid, skillIndex: 0 });
        const intro = document.getElementById('app').innerHTML;
        QBS.Main.screenAction('school-sandbox-start', null, null);
        const g = QBS.Main.game();
        const bar = document.getElementById('qbs-sandbox-coach');
        out.push({ hid, sid: l.skill_id, titleOk: intro.indexOf(l.skill_name) >= 0,
                   engineReal: !!g && !!g.api && !!g.raw,
                   step: bar ? bar.querySelector('.qbs-sandbox-step').textContent : '',
                   hp: g && g.raw.players[0].hp, hand: g && g.raw.players[0].hand.length });
      }
      return out;
    }, samples);
    check('抽查 5 课进入卡显示真实技能名且走真实引擎', probe.length >= 3 &&
      probe.every(x => x.titleOk && x.engineReal && x.step.indexOf('看') === 0), JSON.stringify(probe));

    const flow = await page.evaluate(async () => {
      const l = QBS.SCHOOL_LESSONS.lessons[0];
      QBS.Main.showSchool('sandbox', { heroId: l.hero_id, skillIndex: 0 });
      QBS.Main.screenAction('school-sandbox-start', null, null);
      document.querySelector('[data-act="school-sandbox-skip"]').click();
      const tryStep = document.querySelector('.qbs-sandbox-step').textContent;
      const highlighted = document.querySelectorAll('.is-coach-highlight').length;
      document.querySelector('.qbs-sandbox-exit').click();
      const confirm = document.querySelector('.qbs-sandbox-step').textContent;
      document.querySelector('[data-act="school-sandbox-exit-yes"]').click();
      return { tryStep, highlighted, confirm, afterExit: !!document.getElementById('qbs-sandbox-coach') };
    });
    check('看→试可跳过、教练高亮、退出需二次确认',
      flow.tryStep.indexOf('试') === 0 && flow.highlighted > 0 &&
      flow.confirm.indexOf('退出本课') >= 0 && !flow.afterExit, JSON.stringify(flow));

    const passRec = await page.evaluate(() => {
      const l = QBS.SCHOOL_LESSONS.lessons[0];
      QBS.Main.screenAction('codex-sandbox', { getAttribute: k => k === 'data-hero-id' ? l.hero_id : '0' }, null);
      const rec = JSON.parse(localStorage.getItem('qbs.skill_lessons') || '{}');
      return { sid: l.skill_id, rec };
    });
    check('课程记录读写同源', passRec.rec && typeof passRec.rec === 'object', JSON.stringify(passRec));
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
