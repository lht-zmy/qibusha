/*
 * 七步杀 · 身份随机与选将体系验收（提示词 §I）
 * 运行：node tests/identity-draft-check.js（内置静态服务自动启停，跑完即关）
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
    await page.waitForFunction(() => !!(window.QBS && QBS.RNG && QBS.Main), { timeout: 15000 });

    const ten = await page.evaluate(() => {
      const owned = QBS.Ledger.getState().ownedHeroes;
      const rounds = [];
      let lastOffers = '';
      let diffCount = 0;
      for (let i = 0; i < 10; i++) {
        const seed = QBS.RNG.newSeed();
        const pool = QBS.Core.getSelectionPool({ mode: 'identity5', seed, owned });
        const offers = pool.offers.join('|');
        if (lastOffers && offers !== lastOffers) diffCount++;
        lastOffers = offers;
        QBS.Main.start({ mode: 'identity5', seed });
        const g = QBS.Main.game();
        rounds.push({
          seed, lordSeat: g.raw.lordSeat, myRole: g.raw.identities[0],
          firstPlayer: g.raw.current,
          lordMaxHp: g.raw.players[g.raw.lordSeat].maxHp,
          aiHeroes: g.raw.players.filter((p, idx) => idx !== 0).map(p => p.heroId),
          offers: pool.offers,
          allOwned: pool.offers.every(id => owned.indexOf(id) >= 0)
        });
      }
      return { rounds, diffCount, ownedLen: owned.length };
    });
    const lordSeats = new Set(ten.rounds.map(r => r.lordSeat));
    const myRoles = new Set(ten.rounds.map(r => r.myRole));
    check('连续 10 局主公不总是自己且座位分布在不同位置', lordSeats.size >= 3 && myRoles.size >= 2,
      JSON.stringify({ lordSeats: Array.from(lordSeats), myRoles: Array.from(myRoles) }));
    check('连续 10 局候选至少 8 局与前次不同且全为已拥有',
      ten.diffCount >= 8 && ten.rounds.every(r => r.allOwned && r.offers.length >= 3),
      JSON.stringify({ diffCount: ten.diffCount, ownedLen: ten.ownedLen }));
    const aiSet = new Set(ten.rounds.flatMap(r => r.aiHeroes));
    check('对手英雄 10 局内明显变化（非固定 3 个）', aiSet.size >= 15, 'distinct=' + aiSet.size);

    const rules = await page.evaluate(() => {
      const g = QBS.Main.game();
      const lord = g.raw.players[g.raw.lordSeat];
      const otherMax = Math.max.apply(null, g.raw.players.filter((p, i) => i !== g.raw.lordSeat).map(p => p.maxHp));
      return {
        lordFirst: g.raw.current === g.raw.lordSeat,
        lordHpPlusOne: lord.maxHp >= otherMax,
        lordRevealed: lord.revealed === true,
        othersHidden: g.raw.players.filter((p, i) => i !== g.raw.lordSeat).every(p => !p.revealed)
      };
    });
    check('主公先手 / 体力上限 +1 / 仅主公公开',
      rules.lordFirst && rules.lordHpPlusOne && rules.lordRevealed && rules.othersHidden, JSON.stringify(rules));

    const replay = await page.evaluate(() => {
      const owned = QBS.Ledger.getState().ownedHeroes;
      return [12345, 987654321, 42424242].every(seed => {
        QBS.Main.start({ mode: 'identity8', seed });
        const a = QBS.Main.game().raw;
        const pa = QBS.Core.getSelectionPool({ mode: 'identity8', seed, owned }).offers.join('|');
        const decka = a.deck.map(c => c.card_id).join('|');
        QBS.Main.start({ mode: 'identity8', seed });
        const b = QBS.Main.game().raw;
        const pb = QBS.Core.getSelectionPool({ mode: 'identity8', seed, owned }).offers.join('|');
        const deckb = b.deck.map(c => c.card_id).join('|');
        return a.identities.join('|') === b.identities.join('|') && pa === pb && decka === deckb;
      });
    });
    check('同 matchSeed 复现身份 / 候选 / 牌序（3 个种子）', replay);

    const ui = await page.evaluate(() => {
      QBS.Main.showSelection('identity5', false);
      return {
        identity: (document.querySelector('.select-identity-tag') || {}).textContent || '',
        timer: !!document.querySelector('.select-timer-bar'),
        rec: document.querySelectorAll('.select-rec-tag').length,
        foot: (document.querySelector('.select-foot') || {}).textContent || ''
      };
    });
    check('选将界面显示身份 / 倒计时细红条 / 推荐标签 / 主公信息',
      !!ui.identity && ui.timer && ui.rec >= 1 && ui.foot.indexOf('主公') >= 0, JSON.stringify(ui));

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
