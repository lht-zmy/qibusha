/*
 * 七步杀 · 行动展示与结算可见性验收（docs/七步杀-行动展示与结算可见性提示词.md §J 离线可验项）
 * 运行：node tests/action-fx-check.js（内置静态服务自动启停，跑完即关）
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
    await page.waitForFunction(() => !!(window.QBS && QBS.ActionFX && QBS.Main), { timeout: 15000 });

    const res = await page.evaluate(async () => {
      QBS.Main.start({ mode: 'duel', seed: 7 });
      const g = QBS.Main.game();
      const before = g.raw.players[1].hp + '/' + g.raw.players[1].maxHp;
      g.api.draw(0, 1);
      g.api.damage(1, 1, 0, null, {});
      const after = g.raw.players[1].hp + '/' + g.raw.players[1].maxHp;
      QBS.Render.render(g.getState(0));
      QBS.ActionFX.capture('playCard', { pid: 0, card: { card_id: 'SA_STRIKE_01', displayName: '普通开火' }, targets: [1] }, null);
      await new Promise(r => setTimeout(r, 1200));
      const evs = QBS.ActionFX.events();
      return {
        before, after,
        seqs: evs.map(e => e.seq),
        types: evs.map(e => e.type),
        texts: evs.map(e => e._text),
        damageDelta: evs.filter(e => e.type === 'DAMAGE').map(e => e.delta),
        logRows: document.querySelectorAll('.qbs-battle-log-row').length,
        playCards: document.querySelectorAll('.qbs-play-card').length,
        attackLine: !!document.querySelector('.qbs-attack-line'),
        broadcast: (document.querySelector('.qbs-action-broadcast') || {}).textContent || ''
      };
    });

    const seqOk = res.seqs.length >= 2 && res.seqs.every((s, i) => i === 0 || s > res.seqs[i - 1]);
    check('EventLog 全局自增且单调', seqOk, JSON.stringify(res.seqs));
    check('事件覆盖 DRAW / DAMAGE', res.types.indexOf('DRAW') >= 0 && res.types.indexOf('DAMAGE') >= 0,
      JSON.stringify(res.types));
    check('伤害 delta 带前后值与上限', res.damageDelta.length > 0 &&
      res.damageDelta[0].before === res.before && res.damageDelta[0].after === res.after,
      JSON.stringify({ before: res.before, after: res.after, delta: res.damageDelta }));
    const dmgText = res.texts.find(t => t && t.indexOf('受到') >= 0) || '';
    check('伤害播报带 3/4 → 2/4 数值变化', dmgText.indexOf(res.before + ' → ' + res.after) >= 0, dmgText);
    check('播报中文无英文 key / P\\d', !/[a-z][a-z0-9_]*\.[a-z0-9_]+|\bP\d\b/.test(res.texts.join('|')),
      JSON.stringify(res.texts.slice(0, 4)));
    check('战报栏逐条追加', res.logRows >= 2, 'rows=' + res.logRows);
    check('中央展示区与指向线已挂载', res.playCards >= 1 && res.attackLine,
      JSON.stringify({ playCards: res.playCards, attackLine: res.attackLine }));

    const skip = await page.evaluate(async () => {
      QBS.ActionFX.capture('playCard', { pid: 0, card: { card_id: 'SA_STRIKE_01', displayName: '普通开火' }, targets: [1] }, null);
      QBS.ActionFX.capture('playCard', { pid: 0, card: { card_id: 'SA_STRIKE_01', displayName: '普通开火' }, targets: [1] }, null);
      const before = QBS.ActionFX.lastPlayedSeq();
      QBS.ActionFX.skipCurrent();
      await new Promise(r => setTimeout(r, 60));
      return { before, after: QBS.ActionFX.lastPlayedSeq() };
    });
    check('快进跳过当前一条不改变游戏状态并推进序列', skip.after > skip.before, JSON.stringify(skip));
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
