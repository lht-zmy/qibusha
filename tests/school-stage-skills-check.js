/*
 * 学堂技能试玩沙盒 · 阶段入口 / 预置条件主动技 回归测试
 * 覆盖 v1.0.17 修复：阶段入口技能（准备/摸牌/回合开始）必须在沙盒内正确触发询问，
 * 条件主动技必须凭预置标记/装备/已用技能在进入后即可点选。
 * 运行：node tests/school-stage-skills-check.js
 */
'use strict';

const { chromium } = require('C:/Users/Administrator/.workbuddy/binaries/node/versions/24.14.0/node_modules/playwright-core');
const EDGE = process.env.QBS_EDGE || 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe';

let pass = 0, fail = 0;
function check(label, ok, detail) {
  if (ok) pass++; else fail++;
  console.log('  [' + (ok ? 'PASS' : 'FAIL') + '] ' + label + (detail ? ' :: ' + detail : ''));
}

async function main() {
  const srv = await require('./lib/qbs-server').start({ port: 4173 });
  const browser = await chromium.launch({ executablePath: EDGE, headless: true });
  const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
  const errors = [];
  page.on('pageerror', e => errors.push(String(e)));
  page.on('console', m => { if (m.type() === 'error') errors.push('CONSOLE ' + m.text()); });
  try {
    await page.goto(srv.base + 'index.html', { waitUntil: 'networkidle' });
    await page.waitForFunction(() => !!(window.QBS && QBS.School && QBS.SCHOOL_LESSONS && QBS.Main), { timeout: 15000 });

    async function enter(skillId) {
      return page.evaluate((sid) => {
        const D = QBS.Core.Data;
        const l = (QBS.SCHOOL_LESSONS.lessons || []).find(x => x.skill_id === sid);
        if (!l) return { missing: true };
        const h = D.heroById[l.hero_id];
        const idx = (h.skills || []).indexOf(sid);
        QBS.Main.showSchool('sandbox', { heroId: l.hero_id, skillIndex: idx });
        QBS.Main.screenAction('school-sandbox-start', null, null);
        const g = QBS.Main.game();
        const st = g.getState(0);
        const me = g.raw.players[0];
        const legal = (st.legalSkills || []).filter(x => x.skill_id === sid)[0] || null;
        const pend = g.raw.pending;
        return {
          phase: g.raw.phase,
          pending: pend ? { type: pend.type, pid: pend.pid, opts: pend.options ? pend.options.map(o => o.key || o.textKey || String(o)) : null } : null,
          chooseBar: !!document.querySelector('.choose-bar'),
          chooseCopy: document.querySelector('.choose-bar .hint') ? document.querySelector('.choose-bar .hint').textContent : '',
          legal: legal ? { available: legal.available, state: legal.state, reason: legal.reason } : null,
          markers: Object.assign({}, me.markers),
          maxHp: me.maxHp, hp: me.hp,
          skills: (QBS.Core.Data.heroById[l.hero_id].skills || []).slice(),
          awakened: Object.assign({}, g.raw.flags.awakened || {}),
          judge: g.raw.players[0].judge ? g.raw.players[0].judge.length : 0
        };
      }, skillId);
    }

    /* 1. 阶段入口技能：进入即弹出是否发动询问 */
    for (const sid of ['skill_banji_meijiu', 'skill_geruisi_gongwu', 'skill_jiji_tengman', 'skill_feiji_duoguang', 'skill_kahuang_xifa', 'skill_guojia_duyun']) {
      const r = await enter(sid);
      check('阶段入口技能进入后弹出询问：' + sid,
        !r.missing && r.pending && r.pending.type === 'choose' && r.chooseBar && (r.pending.opts || []).length >= 2,
        JSON.stringify({ phase: r.phase, pending: r.pending, chooseBar: r.chooseBar, copy: r.chooseCopy }));
    }

    /* 2. 条件主动技：进入后按钮可点 */
    for (const sid of ['skill_xilisi_zhenxiang', 'skill_haer_heishi', 'skill_aierdeliqi_aoshu', 'skill_kaerna_tianbu', 'skill_yakesi_fuhuoshizi', 'skill_qiqi_poyi']) {
      const r = await enter(sid);
      check('条件主动技进入即 Ready/NeedTarget：' + sid,
        !r.missing && r.legal && r.legal.available === true,
        JSON.stringify({ phase: r.phase, legal: r.legal, markers: r.markers }));
    }

    /* 3. 觉醒技：进入准备阶段自动生效 */
    const famuzhe = await enter('skill_keliaode_famuzhe');
    check('克劳德【伐木者】进入即觉醒（士兵清零、上限-1、获得装甲）',
      famuzhe.markers && !famuzhe.markers.SOLDIER && famuzhe.maxHp === 3 && famuzhe.skills.indexOf('skill_keliaode_zhuangjia') >= 0,
      JSON.stringify({ markers: famuzhe.markers, maxHp: famuzhe.maxHp, skills: famuzhe.skills }));
    const yexing = await enter('skill_kaikai_yexing');
    check('凯凯【野性】进入即觉醒并获得【兽威】',
      yexing.skills.indexOf('skill_kaikai_shouwei') >= 0,
      JSON.stringify({ skills: yexing.skills }));

    /* 4. 班吉确认发动后：效果作用于白板对手（不再默认打自己） */
    const banji = await enter('skill_banji_meijiu');
    let after = null;
    if (banji.chooseBar) {
      await page.click('.choose-opt');
      await page.waitForTimeout(200);
      after = await page.evaluate(() => {
        const g = QBS.Main.game();
        const me = g.raw.players[0], opp = g.raw.players[1];
        const pend = g.raw.pending;
        return {
          myHand: me.hand.length, oppHand: opp.hand.length, myHp: me.hp, oppHp: opp.hp,
          myMarkers: Object.assign({}, me.markers), oppMarkers: Object.assign({}, opp.markers),
          pending: pend ? pend.type + '/' + pend.pid : null
        };
      });
      // 初始：我方手牌3、对手手牌2；班吉按手牌数分支作用于对手，任何分支都不会伤到自己
      check('班吉【美酒调制】确认后效果落到对手/自身增益而非误伤自己',
        after && after.myHp === 3 && after.oppHp === 4 &&
        (after.oppMarkers.WINE_TIPS || after.myHand > 3 || after.oppHand !== 2 || after.pending === 'respond'),
        JSON.stringify({ before: { hand: 3, oppHand: 2 }, after }));
    } else {
      check('班吉【美酒调制】确认后效果落到对手/自身增益而非误伤自己', false, '未出现询问栏');
    }

    /* 5. 藤蔓：确认后获得藤蔓（置牌）而非空过 */
    const tengman = await enter('skill_jiji_tengman');
    let tmAfter = null;
    if (tengman.chooseBar) {
      await page.click('.choose-opt');
      await page.waitForTimeout(150);
      tmAfter = await page.evaluate(() => {
        const me = QBS.Main.game().raw.players[0];
        return { markers: Object.assign({}, me.markers), hand: me.hand.length,
          vines: Object.keys(me.markers || {}).filter(k => /VINE|藤蔓/i.test(k)).length };
      });
      check('吉吉【藤蔓】确认后获得藤蔓标记或移牌',
        tmAfter && (tmAfter.vines > 0 || tmAfter.hand !== 3 || Object.keys(tmAfter.markers).length > 0),
        JSON.stringify(tmAfter));
    } else {
      check('吉吉【藤蔓】确认后获得藤蔓标记或移牌', false, '未出现询问栏');
    }

    check('无页面异常', errors.length === 0, JSON.stringify(errors.slice(0, 5)));
  } finally {
    await browser.close();
    srv.stop();
  }
  console.log('\nSUMMARY: PASS=' + pass + ' FAIL=' + fail);
  console.log('RESULT: ' + (fail === 0 ? 'PASS' : 'FAIL'));
  process.exit(fail === 0 ? 0 : 1);
}
main().catch(e => { console.error(e); process.exit(1); });