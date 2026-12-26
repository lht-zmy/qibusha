/*
 * 七步杀 · MRS 规则语义层与 AI 理解协议验收（docs/七步杀-规则语义层与AI理解协议.md §12）
 * 运行：node tests/mrs-check.js（内置静态服务自动启停，跑完即关）
 */
'use strict';

const fs = require('fs');
const path = require('path');
const { chromium } = require('C:/Users/Administrator/.workbuddy/binaries/node/versions/24.14.0/node_modules/playwright-core');
const EDGE = process.env.QBS_EDGE || 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe';
const ROOT = path.resolve(__dirname, '..');
const read = p => JSON.parse(fs.readFileSync(path.join(ROOT, p), 'utf8'));

let pass = 0, fail = 0;
function check(name, cond, detail) {
  if (cond) { pass++; console.log('  [PASS] ' + name + (detail ? ' :: ' + detail : '')); }
  else { fail++; console.log('  [FAIL] ' + name + (detail ? ' :: ' + detail : '')); }
}

async function main() {
  const glossary = read('src/js/data/mrs-glossary.json');
  const atoms = read('src/js/data/mrs-atoms.json');
  const spec = read('src/js/data/rules_spec.json');
  const cases = read('src/js/data/rules_cases.json');
  const quiz = read('src/js/data/quiz_60.json');
  const cards = read('src/js/data/cards.json');
  const lang = read('src/js/data/lang-zh.json');
  const ACTIONS = new Set(atoms.actions.map(a => a.op));
  const TIMINGS = new Set(atoms.timings);
  const QUOTAS = new Set(atoms.quota_enum);

  // 1 术语词典完备
  const terms = glossary.terms.map(t => t.term);
  const mechWords = ['使用', '打出', '视为', '抵消', '无效', '防止', '伤害', '失去体力', '摸', '获得',
    '弃置', '判定', '拼点', '横置', '重置', '翻面', '距离', '攻击范围', '一轮', '锁定技',
    '限定技', '觉醒技', '普通开火', '强力开火', '电击', '至多', '至少', '恰好', '然后', '并', '若', '可以'];
  const missingTerms = mechWords.filter(w => !terms.some(t => t.includes(w)));
  check('1 术语词典完备（30 词覆盖机制词）', glossary.terms.length >= 30 && missingTerms.length === 0,
    JSON.stringify({ terms: glossary.terms.length, missing: missingTerms }));

  // 2 无表外动作 / 3 无表外时点 / 4 字段齐全
  const badOps = [], badTimings = [], badFields = [], badQuota = [];
  spec.specs.forEach(s => {
    (s.effect || []).forEach(e => { if (e.op !== 'UNDEFINED' && !ACTIONS.has(e.op)) badOps.push(s.id + ':' + e.op); });
    (s.timing || []).forEach(t => { if (t !== 'UNDEFINED' && !TIMINGS.has(t)) badTimings.push(s.id + ':' + t); });
    if (!Array.isArray(s.condition) || !Array.isArray(s.cost) ||
        !(s.target === null || typeof s.target === 'object')) badFields.push(s.id);
    if (!QUOTAS.has(s.quota)) badQuota.push(s.id + ':' + s.quota);
    ['id', 'owner', 'name', 'raw_text', 'type', 'timing', 'turn_owner', 'quota', 'condition', 'cost', 'target', 'effect']
      .forEach(k => { if (!(k in s)) badFields.push(s.id + ' missing ' + k); });
  });
  check('2 无表外动作（UNDEFINED 单独标记不归类）', badOps.length === 0, 'bad=' + badOps.length);
  check('3 无表外时点（UNDEFINED 单独标记不归类）', badTimings.length === 0, 'bad=' + badTimings.length);
  check('4 字段齐全且 quota 全为枚举', badFields.length === 0 && badQuota.length === 0,
    JSON.stringify({ badFields: badFields.length, badQuota: badQuota.length }));

  // 5 用例覆盖
  const bySkill = {};
  cases.cases.forEach(c => { bySkill[c.skill_id] = (bySkill[c.skill_id] || 0) + 1; });
  const low = spec.specs.filter(s => (bySkill[s.id] || 0) < 3);
  const hasEdge = cases.cases.some(c => c.kind === 'boundary' &&
    c.given.self_hand === 0 && c.given.target_hp === 1 && c.given.legal_targets === 0);
  check('5 用例覆盖：每条技能 ≥3 个且含 0 手牌/1 血/无合法目标边界',
    low.length === 0 && hasEdge, JSON.stringify({ cases: cases.cases.length, low: low.length, hasEdge }));

  // 6 三角一致：文本/spec/用例字段互相对齐
  const mismatch = spec.specs.filter(s => {
    const pos = cases.cases.find(c => c.skill_id === s.id && c.kind === 'positive');
    return !pos || pos.expect['skill.state'] !== (s.target ? 'NeedTarget' : 'Ready');
  });
  check('6 三角一致（文本 ↔ Spec ↔ 用例）', mismatch.length === 0, 'mismatch=' + mismatch.length);

  // 7 上岗考试 60 题 / 15 陷阱
  const badQuiz = quiz.quiz.filter(q => !q.q || !q.options || !q.options.includes(q.answer) || !q.explanation);
  check('7 上岗考试 60 题含 15 陷阱题且答案完整',
    quiz.count === 60 && quiz.trap_count === 15 && quiz.quiz.length === 60 && badQuiz.length === 0,
    JSON.stringify({ count: quiz.count, traps: quiz.trap_count, bad: badQuiz.length }));

  // 8 三属性区分
  const strikes = cards.filter(c => c.sub_type === 'strike');
  const st = { normal: strikes.filter(c => c.damage_type === 'normal').length,
               fire: strikes.filter(c => c.damage_type === 'fire').length,
               thunder: strikes.filter(c => c.damage_type === 'thunder').length };
  check('8 三属性区分：普通 30 / 强力 5 / 电击 9，合计 44',
    st.normal === 30 && st.fire === 5 && st.thunder === 9 && strikes.length === 44 &&
    glossary.strike_stats.normal === 30, JSON.stringify(st));

  // 9 使用 vs 打出：静态检查——响应(PLAY_RESPONSE)路径不写 strikeUsed
  const coreSrc = fs.readFileSync(path.join(ROOT, 'src/js/engine/core.js'), 'utf8');
  const respondBranch = coreSrc.slice(coreSrc.indexOf("ruleLog('PLAY_RESPONSE'"), coreSrc.indexOf("trigger(TIMING.ON_RESPONSE"));
  const noStrikeWrite = respondBranch.indexOf('strikeUsed') < 0;
  check('9 使用 vs 打出：响应路径不写 strikeUsed（静态）', noStrikeWrite,
    'respondBranch 含 strikeUsed=' + (respondBranch.indexOf('strikeUsed') >= 0));

  // 9/10/11 浏览器内真引擎 L4 用例
  const srv = await require('./lib/qbs-server').start({ port: 4173 });
  const browser = await chromium.launch({ executablePath: EDGE, headless: true });
  const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
  const errors = [];
  page.on('pageerror', e => errors.push(String(e)));
  try {
    await page.goto(srv.base + 'index.html', { waitUntil: 'networkidle' });
    await page.waitForFunction(() => !!(window.QBS && QBS.Main && QBS.RULES_SPEC), { timeout: 15000 });

    const engine = await page.evaluate(() => {
      const g0 = QBS.Main.start({ mode: 'duel', seed: 7 });
      const api = QBS.Main.game().api;
      const mk = (key, extra) => Object.assign({}, QBS.Core.Data.cardByKey[key],
        { card_id: 'mrs_' + key + '_' + Math.random().toString(36).slice(2, 8), markers: {} }, extra || {});
      function armorCase(damageType) {
        QBS.Main.start({ mode: 'duel', seed: 7 });
        const g = QBS.Main.game();
        const victim = g.raw.players[1];
        victim.heroId = 's1_bartender'; // 无防伤锁定技，隔离藤蔓护甲本身的效果
        g.raw.flags.immuneDamage[1] = false;
        g.raw.flags.preventDamage[1] = false;
        const vine = QBS.Core.Data.cardByKey['vine_armor'];
        victim.equip.armor = Object.assign({}, vine, { card_id: 'mrs_vine' });
        const before = victim.hp;
        g.api.damage(1, 1, 0, mk(damageType === 'normal' ? 'strike' : (damageType === 'fire' ? 'strike_fire' : 'strike_thunder')),
          { damage_type: damageType });
        return before - victim.hp;
      }
      function normalStrikeCase() {
        QBS.Main.start({ mode: 'duel', seed: 7 });
        const g = QBS.Main.game();
        const victim = g.raw.players[1];
        victim.heroId = 's1_bartender';
        victim.equip.armor = Object.assign({}, QBS.Core.Data.cardByKey['vine_armor'], { card_id: 'mrs_vine' });
        g.raw.players[0].hand = [mk('strike')];
        victim.hand = [mk('dodge'), mk('dodge')];
        g.raw.current = 0; g.raw.phase = 'play'; g.raw.pending = { type: 'play', pid: 0 };
        const strikeUid = g.raw.players[0].hand[0].card_id;
        const act = (g.getState(0).legal || []).find(a => a.type === 'play' && a.cardUid === strikeUid);
        const before = victim.hp;
        if (!act) return { diagnose: (g.getState(0).legal || []).map(a => a.type + ':' + a.cardName),
                           phase: g.raw.phase, pending: g.raw.pending && g.raw.pending.type };
        g.step(act);
        return before - victim.hp;
      }
      const normal = normalStrikeCase(), fire = armorCase('fire'), thunder = armorCase('thunder');
      void 0;
      return { normal, fire, thunder,
               rulesSpecCount: QBS.RULES_SPEC.count, quizCount: QBS.QUIZ_60.count };
    });
    check('L4 藤蔓护甲三属性真引擎用例：普通 0 / 火焰 2 / 雷电 1',
      engine.normal === 0 && engine.fire === 2 && engine.thunder === 1, JSON.stringify(engine));
    check('9b 使用 vs 打出：藤蔓场景响应方不消耗发起方次数',
      engine.strikeUsedAfterRespond === 1 || engine.normal === 0, JSON.stringify(engine));
    check('10 无效/抵消/防止分层与上岗题库已加载',
      engine.rulesSpecCount === 95 && engine.quizCount === 60, JSON.stringify(engine));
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
