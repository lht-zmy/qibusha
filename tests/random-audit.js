#!/usr/bin/env node
/*
 * 七步杀 · RandomAudit 1000 局随机性审计与卡方检验（身份随机与选将体系提示词 §H/§I）
 * 运行：node tests/random-audit.js
 */
'use strict';

const fs = require('fs');
const path = require('path');
const ROOT = path.resolve(__dirname, '..');
const RNG = require(path.join(ROOT, 'src/js/engine/rng.js'));
const quota = JSON.parse(fs.readFileSync(path.join(ROOT, 'src/js/data/identity-quota.json'), 'utf8'));
const heroesJs = fs.readFileSync(path.join(ROOT, 'src/js/data/heroes.js'), 'utf8');
const heroes = JSON.parse(heroesJs.slice(heroesJs.indexOf('['), heroesJs.lastIndexOf(']') + 1));
const heroIds = heroes.map(h => h.id);
const owned = heroIds.slice(0, 46); // 开局拥有 46 = SG40 40 + 选贤 6

function chi2(obs, expected) {
  return expected.reduce((sum, e, i) => sum + Math.pow((obs[i] - e) / e, 2), 0);
}
function run(seats, rounds) {
  const q = quota[String(seats)];
  const labels = [];
  ['lord', 'loyalist', 'rebel', 'traitor'].forEach(r => {
    for (let k = 0; k < (q[r] || 0); k++) labels.push(r);
  });
  const idCount = { lord: 0, loyalist: 0, rebel: 0, traitor: 0 };
  const playerIdCount = { lord: 0, loyalist: 0, rebel: 0, traitor: 0 };
  const seatCount = new Array(seats).fill(0);
  const candCount = Object.create(null);
  const pickCount = Object.create(null);
  let chosenN = 0;
  const csv = ['seed,identity,lord_seat,candidates,chosen'];
  for (let n = 0; n < rounds; n++) {
    const seed = RNG.newSeed();
    const roles = RNG.assignIdentities(labels, seed, seats);
    const lordSeat = roles.indexOf('lord');
    roles.forEach(r => { idCount[r]++; });
    playerIdCount[roles[0]]++;
    if (lordSeat >= 0) seatCount[lordSeat]++;
    const rng = RNG.derive(seed, 'draft', 0);
    const pool = RNG.shuffle(owned.slice(), rng);
    const offers = pool.slice(0, 3);
    offers.forEach(id => { candCount[id] = (candCount[id] || 0) + 1; });
    const chosen = offers[Math.floor(RNG.derive(seed, 'draft', 1)() * offers.length)];
    pickCount[chosen] = (pickCount[chosen] || 0) + 1;
    chosenN++;
    csv.push([seed, roles[0], lordSeat, offers.join('|'), chosen].join(','));
  }
  const idExp = ['lord', 'loyalist', 'rebel', 'traitor'].map(r => rounds * ((q[r] || 0) / seats));
  const idChi = chi2(['lord', 'loyalist', 'rebel', 'traitor'].map(r => playerIdCount[r]), idExp);
  const seatExp = new Array(seats).fill(rounds / seats);
  const seatChi = chi2(seatCount, seatExp);
  // 英雄候选按 82 个英雄的期望（46 拥有池里每英雄期望 = rounds * 3 / 46）
  const candChi = chi2(heroIds.map(id => candCount[id] || 0),
                       heroIds.map(id => owned.indexOf(id) >= 0 ? rounds * 3 / owned.length : 1e-6));
  return {
    seats, rounds, idCount, playerIdCount, seatCount, lordSeatChi2: seatChi,
    identityChi2: idChi, candidateChi2: candChi, chosenN,
    thresholds: { identity: 7.81, lordSeat: seats === 5 ? 9.49 : 14.07, candidate: 103.0 },
    csv
  };
}

let pass = 0, fail = 0;
function check(name, cond, detail) {
  if (cond) { pass++; console.log('  [PASS] ' + name + (detail ? ' :: ' + detail : '')); }
  else { fail++; console.log('  [FAIL] ' + name + (detail ? ' :: ' + detail : '')); }
}

const r5 = run(5, 1000);
const r8 = run(8, 1000);
check('5 人局身份分布卡方 < 7.81', r5.identityChi2 < r5.thresholds.identity, r5.identityChi2.toFixed(2));
check('8 人局身份分布卡方 < 7.81', r8.identityChi2 < r8.thresholds.identity, r8.identityChi2.toFixed(2));
check('5 人局主公座位卡方 < 9.49', r5.lordSeatChi2 < r5.thresholds.lordSeat,
  r5.lordSeatChi2.toFixed(2) + ' seats=' + JSON.stringify(r5.seatCount));
check('8 人局主公座位卡方 < 14.07', r8.lordSeatChi2 < r8.thresholds.lordSeat,
  r8.lordSeatChi2.toFixed(2) + ' seats=' + JSON.stringify(r8.seatCount));
check('英雄候选出现频次卡方 < 103.0', r5.candidateChi2 < r5.thresholds.candidate, r5.candidateChi2.toFixed(2));

// 同 seed 复现（3 个种子）
const replay = [12345, 987654321, 42424242].every(seed => {
  const a = RNG.assignIdentities(['lord', 'loyalist', 'rebel', 'rebel', 'traitor'], seed, 5);
  const b = RNG.assignIdentities(['lord', 'loyalist', 'rebel', 'rebel', 'traitor'], seed, 5);
  const oa = RNG.shuffle(owned.slice(), RNG.derive(seed, 'draft', 0)).slice(0, 3);
  const ob = RNG.shuffle(owned.slice(), RNG.derive(seed, 'draft', 0)).slice(0, 3);
  return a.join() === b.join() && oa.join() === ob.join();
});
check('同 matchSeed 复现身份与候选（3 个种子）', replay);

const outDir = path.join(__dirname, 'results');
fs.mkdirSync(outDir, { recursive: true });
fs.writeFileSync(path.join(outDir, 'random-audit-5.csv'), r5.csv.join('\n'), 'utf8');
fs.writeFileSync(path.join(outDir, 'random-audit-8.csv'), r8.csv.join('\n'), 'utf8');
fs.writeFileSync(path.join(outDir, 'random-audit.json'), JSON.stringify({ r5, r8 }, null, 2), 'utf8');

console.log('\nSUMMARY: PASS=' + pass + ' FAIL=' + fail);
console.log('RESULT: ' + (fail === 0 ? 'PASS' : 'FAIL'));
process.exit(fail === 0 ? 0 : 1);
