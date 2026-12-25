/*
 * QBS.Ledger - Node unit tests
 * Runs directly against real src/js/data/*.json when available, with a
 * minimal same-schema fixture fallback. Uses an in-memory localStorage shim
 * and an injectable clock.
 */
'use strict';

var fs = require('fs');
var path = require('path');
var assert = require('assert');

var DATA_DIR = path.join(__dirname, '..', 'src', 'js', 'data');
function readJson(name) {
  try {
    return JSON.parse(fs.readFileSync(path.join(DATA_DIR, name), 'utf8'));
  } catch (e) { return null; }
}
function clone(o) { return JSON.parse(JSON.stringify(o)); }

/* ----------------------------- fallback fixtures ------------------------- */
function fixtureEconomy() {
  return {
    currency: { points: { per_match: { win: 12, lose: 6, first_win_bonus: 10 }, daily_cap: 120 } },
    match: {
      base: { pvp_win: 60, pvp_win_after_daily5: 20, pvp_loss: 25, ai_normal: 20, ai_hard: 45, ai_daily_counted_games: 3 },
      identity_bonus: { renegade_win: 30, lord_win: 20, loyalist_win: 15, rebel_win: 15 },
      duration_bonus: { min_ms: 720000, coins: 10 },
      lose_streak: { start_at: 2, step: 10, cap: 30 },
      first_win_daily: 80, soft_cap: 180, daily_cap: 1200,
      afk_min_actions: 3, surrender_half_after: 3
    },
    shop: { avg_win_coins: 85, tiers: { normal: 1800, elite: 3200, legend: 6800 }, free_seasons: ['S1', 'S2', 'S3', 'S5', 'S6', 'S7'] },
    cosmetics: { common_price: 600, fine_price: 1500, art_rect: { x: 0.06, y: 0.12, w: 0.88, h: 0.62 } },
    pack: { first_match: true, second_at_games: 50, pending_days: 7, remind_before_days: 3, first_pool_tiers: ['common', 'fine'], second_pool_max_tier: 'epic' },
    achievement_coins: { bronze: 100, silver: 200, gold: 400, legend: 800 },
    studio: { endpoint: '', timeout_ms: 20000, cost_points: { cardback_static: 60 }, blocked_keywords: ['充值', '色情'], templates: [] }
  };
}
function fixtureAchievements() {
  return {
    version: '2.0',
    achievements: [
      { achievement_id: 'ACH_FIRST_BATTLE', name: '初战', tier: 'bronze', desc: '', condition: { type: 'TOTAL_GAMES', threshold: 1 }, progress_key: 'total_games', reward_coins: 100, reward_cosmetic_id: 'CF_CHUHUO', hidden: false, group: 'general' },
      { achievement_id: 'ACH_LONE_WALKER', name: '独行者', tier: 'gold', desc: '', condition: { type: 'WINS_BY_IDENTITY', threshold: 10, identity: 'traitor' }, progress_key: 'wins_by_identity', reward_coins: 400, reward_cosmetic_id: 'CF_DUXING', hidden: false, group: 'renegade' }
    ]
  };
}
function fixtureCosmetics() {
  var list = [];
  for (var i = 0; i < 14; i++) {
    list.push({
      cosmetic_id: 'CF_COMMON_' + i, type: 'cardface', name: '素纹' + i, tier: 'common', source: 'shop',
      price_coins: 600, motion_level: 'L0', unlock_rule: { type: 'shop' }
    });
  }
  list.push({ cosmetic_id: 'CF_DUXING', type: 'cardface', name: '独行', tier: 'gold', source: 'achievement', price_coins: null, motion_level: 'L4', unlock_rule: { type: 'achievement', achievement_id: 'ACH_LONE_WALKER' } });
  list.push({ cosmetic_id: 'CB_MASTERY_GOLD', type: 'cardback', name: '熟炼·鎏金', tier: 'rare', source: 'mastery', price_coins: null, motion_level: 'L2', unlock_rule: { type: 'mastery', level: 10 } });
  return { version: '2.0', cosmetics: list, art_rect: { x: 0.06, y: 0.12, w: 0.88, h: 0.62 }, categories: [], category_art: {}, achievement_templates: {} };
}
function fixtureHeroPricing() {
  var heroes = [];
  var seasons = ['S1', 'S2', 'S3', 'S5', 'S6', 'S7'];
  for (var i = 0; i < 6; i++) {
    for (var j = 0; j < 3; j++) {
      heroes.push({
        hero_id: seasons[i].toLowerCase() + '_h' + j,
        season: seasons[i], price: j === 2 ? 3200 : 1800,
        price_tier: j === 2 ? 'elite' : 'normal', is_free_slot: false
      });
    }
  }
  heroes.push({ hero_id: 's5_boss', season: 'S5', price: 6800, price_tier: 'legend', is_free_slot: false });
  return { version: '2.0', heroes: heroes };
}

var ECONOMY = readJson('economy.json') || fixtureEconomy();
var ACHIEVEMENTS = readJson('achievement.json') || fixtureAchievements();
var COSMETICS = readJson('cosmetic.json') || fixtureCosmetics();
var HERO_PRICING = readJson('hero-pricing.json') || fixtureHeroPricing();
var USING_REAL_DATA = !!(readJson('economy.json') && readJson('achievement.json') &&
  readJson('cosmetic.json') && readJson('hero-pricing.json'));

/* --------------------------- environment shims --------------------------- */
function memStorage() {
  var data = {};
  return {
    getItem: function (k) { return Object.prototype.hasOwnProperty.call(data, k) ? data[k] : null; },
    setItem: function (k, v) { data[k] = String(v); },
    removeItem: function (k) { delete data[k]; },
    clear: function () { data = {}; },
    _data: data
  };
}
global.localStorage = memStorage();
global.QBS = {
  ECONOMY: ECONOMY,
  ACHIEVEMENTS: ACHIEVEMENTS,
  COSMETICS: COSMETICS,
  HERO_PRICING: HERO_PRICING
};
var Ledger = require('../src/js/economy/ledger.js');

var DAY0 = new Date(2026, 0, 1, 10, 0, 0).getTime();
var clockMs = DAY0;
Ledger.setClock(function () { return clockMs; });

function resetAll() {
  clockMs = DAY0;
  global.QBS.ECONOMY = ECONOMY;
  global.QBS.ACHIEVEMENTS = ACHIEVEMENTS;
  global.QBS.COSMETICS = COSMETICS;
  global.QBS.HERO_PRICING = HERO_PRICING;
  global.localStorage.clear();
  Ledger.load();
  Ledger.reset();
}
function report(overrides) {
  var r = {
    opponent: 'pvp', difficulty: 1, won: true, identity: 'lord',
    durationMs: 0, actions: 10, surrendered: false,
    heroId: 's1_bartender', season: 'S1',
    maxDamageInTurn: 0, cardsPlayedInGame: 0, tookDamage: true,
    cardUsedCounts: {}, seasonHeroWins: {}
  };
  for (var k in overrides) {
    if (Object.prototype.hasOwnProperty.call(overrides, k)) r[k] = overrides[k];
  }
  return r;
}
function sum(list) {
  var t = 0;
  for (var i = 0; i < list.length; i++) t += list[i].value;
  return t;
}
function firstOfSeason(season, skip) {
  var hs = HERO_PRICING.heroes;
  for (var i = 0; i < hs.length; i++) {
    if (hs[i].season === season && skip.indexOf(hs[i].hero_id) < 0) return hs[i].hero_id;
  }
  return null;
}
function freeSix() {
  var fs = ECONOMY.shop.free_seasons;
  var out = [];
  for (var i = 0; i < fs.length; i++) out.push(firstOfSeason(fs[i], out));
  return out;
}
function findAchievement(id) {
  var list = ACHIEVEMENTS.achievements;
  for (var i = 0; i < list.length; i++) if (list[i].achievement_id === id) return list[i];
  return null;
}

/* ------------------------------- test runner ----------------------------- */
var pass = 0, fail = 0;
var failures = [];
function test(name, fn) {
  resetAll();
  try {
    fn();
    pass++;
    console.log('PASS  ' + name);
  } catch (e) {
    fail++;
    failures.push(name + ': ' + (e && e.message ? e.message : String(e)));
    console.log('FAIL  ' + name + ' -> ' + (e && e.message ? e.message : String(e)));
  }
}
function asyncTest(name, fn) {
  resetAll();
  return Promise.resolve().then(function () { return fn(); }).then(function () {
    pass++;
    console.log('PASS  ' + name);
  }, function (e) {
    fail++;
    failures.push(name + ': ' + (e && e.message ? e.message : String(e)));
    console.log('FAIL  ' + name + ' -> ' + (e && e.message ? e.message : String(e)));
  });
}

console.log('=== QBS.Ledger tests (real data: ' + USING_REAL_DATA + ') ===');

/* 1 */
test('01 startupValidate / load / save / reset / getState baseline', function () {
  assert.strictEqual(Ledger.startupValidate(), true);
  var s = Ledger.getState();
  assert.strictEqual(s.version, 1);
  assert.strictEqual(s.coins, 0);
  assert.strictEqual(s.points, 0);
  assert.strictEqual(s.daily.date, '2026-01-01');
  assert.strictEqual(Ledger.save(), true);
  s.coins = 123;
  assert.strictEqual(Ledger.save(), true);
  assert.strictEqual(JSON.parse(global.localStorage.getItem('qbs.ledger.v1')).coins, 123);
  assert.strictEqual(Ledger.reset(), true);
  assert.strictEqual(Ledger.load().coins, 0);
});

/* 2 */
test('02 每日上限 1200 与 capReason', function () {
  var dailyCap = ECONOMY.match.daily_cap;
  assert.strictEqual(dailyCap, 1200);
  var last = null;
  for (var i = 0; i < 25; i++) {
    last = Ledger.settleMatch(report({ won: true, identity: 'renegade', durationMs: ECONOMY.match.duration_bonus.min_ms }));
  }
  assert.strictEqual(last.dayCoins, dailyCap);
  assert.strictEqual(Ledger.getState().daily.coinsEarned, dailyCap);
  assert.ok(last.dayCapReached);
  assert.ok(/上限/.test(last.capReason));
  assert.strictEqual(sum(last.breakdown), last.coins);
});

/* 3 */
test('03 单局软上限 180（配置可覆盖，明细之和等于发放）', function () {
  assert.strictEqual(ECONOMY.match.soft_cap, 180);
  var res = Ledger.settleMatch(report({
    won: true, identity: 'renegade', durationMs: ECONOMY.match.duration_bonus.min_ms
  }));
  assert.strictEqual(res.coins, 180);
  assert.strictEqual(sum(res.breakdown), res.coins);
  assert.ok(res.breakdown.some(function (x) { return x.key === 'first_win'; }));

  /* 覆盖软上限以验证负调整项机制 */
  ResetEconomySoftCap(100);
  Ledger.reset();
  var capped = Ledger.settleMatch(report({
    won: true, identity: 'renegade', durationMs: ECONOMY.match.duration_bonus.min_ms
  }));
  assert.strictEqual(capped.coins, 100);
  assert.strictEqual(sum(capped.breakdown), 100);
  assert.ok(capped.breakdown.some(function (x) { return x.key === 'soft_cap' && x.value < 0; }));
  assert.ok(/软上限/.test(capped.capReason));
});
function ResetEconomySoftCap(v) {
  var e = clone(ECONOMY);
  e.match.soft_cap = v;
  global.QBS.ECONOMY = e;
}

/* 4 */
test('04 明细逐项之和等于实际金币与积分发放', function () {
  var cases = [
    report({ won: true, identity: 'renegade', durationMs: 800000 }),
    report({ won: false, identity: 'rebel', durationMs: 0 }),
    report({ opponent: 'ai', difficulty: 3, won: true, identity: 'lord' }),
    report({ opponent: 'ai', difficulty: 1, won: false, identity: 'loyalist' })
  ];
  for (var i = 0; i < cases.length; i++) {
    var r = Ledger.settleMatch(cases[i]);
    assert.strictEqual(sum(r.breakdown), r.coins, 'coins breakdown #' + i);
    assert.strictEqual(sum(r.pointsBreakdown), r.points, 'points breakdown #' + i);
    assert.ok(r.coins >= 0 && r.points >= 0);
  }
});

/* 5 */
test('05 挂机 0 收益且原因明示', function () {
  var r = Ledger.settleMatch(report({ actions: 2, won: true, identity: 'renegade' }));
  assert.strictEqual(r.coins, 0);
  assert.strictEqual(r.points, 0);
  assert.strictEqual(sum(r.breakdown), 0);
  assert.strictEqual(sum(r.pointsBreakdown), 0);
  assert.ok(r.capReason.indexOf('主动操作不足 3 次，不计收益') >= 0);
  assert.strictEqual(Ledger.getState().stats.total_games, 1);
});

/* 6 */
test('06 连续投降 3 局当日收益减半', function () {
  var results = [];
  for (var i = 0; i < 3; i++) {
    results.push(Ledger.settleMatch(report({ surrendered: true, won: false, identity: 'lord' })));
  }
  assert.strictEqual(results[0].coins, ECONOMY.match.base.pvp_loss);
  assert.strictEqual(results[1].coins, ECONOMY.match.base.pvp_loss + ECONOMY.match.lose_streak.step);
  assert.strictEqual(results[2].coins, Math.floor((ECONOMY.match.base.pvp_loss + 2 * ECONOMY.match.lose_streak.step) / 2));
  assert.ok(results[2].breakdown.some(function (x) { return x.key === 'surrender_half'; }));
  assert.ok(/减半/.test(results[2].capReason));
  assert.strictEqual(sum(results[2].breakdown), results[2].coins);
});

/* 7 */
test('07 AI 每日计收益 3 局，PVP 负场不受限', function () {
  var counted = ECONOMY.match.base.ai_daily_counted_games;
  var results = [];
  for (var i = 0; i < counted + 1; i++) {
    results.push(Ledger.settleMatch(report({ opponent: 'ai', difficulty: 3, won: false, actions: 5 })));
  }
  assert.strictEqual(results[counted - 1].breakdown.filter(function (x) { return x.key === 'base'; })[0].value,
    ECONOMY.match.base.ai_hard);
  assert.strictEqual(results[counted].breakdown.filter(function (x) { return x.key === 'base'; })[0].value, 0);
  assert.strictEqual(results[counted].coins, ECONOMY.match.lose_streak.cap);
  assert.ok(/AI 每日计收益/.test(results[counted].capReason));
  var pvp = Ledger.settleMatch(report({ opponent: 'pvp', won: false, actions: 5 }));
  assert.strictEqual(pvp.breakdown.filter(function (x) { return x.key === 'base'; })[0].value,
    ECONOMY.match.base.pvp_loss);
});

/* 8 */
test('08 每日首胜一次，跨日重置', function () {
  var a = Ledger.settleMatch(report({ won: true }));
  var b = Ledger.settleMatch(report({ won: true }));
  assert.ok(a.breakdown.some(function (x) { return x.key === 'first_win'; }));
  assert.ok(!b.breakdown.some(function (x) { return x.key === 'first_win'; }));
  clockMs = new Date(2026, 0, 2, 10, 0, 0).getTime();
  var c = Ledger.settleMatch(report({ won: true }));
  assert.ok(c.breakdown.some(function (x) { return x.key === 'first_win'; }));
});

/* 9 */
test('09 成就金币与卡面同时发放', function () {
  var before = Ledger.getState().coins;
  var r = Ledger.settleMatch(report({}));
  var ach = findAchievement('ACH_FIRST_BATTLE');
  var reward = 0;
  r.achievements.forEach(function (a) { reward += a.reward_coins; });
  var cosmeticId = ach ? ach.reward_cosmetic_id : 'CF_CHUHUO';
  assert.ok(reward >= (ach ? ach.reward_coins : ECONOMY.achievement_coins.bronze));
  assert.strictEqual(Ledger.getState().coins, before + r.coins + reward);
  assert.ok(Ledger.getState().unlockedCosmetics.indexOf(cosmeticId) >= 0);
  assert.ok(r.achievements.some(function (x) { return x.reward_cosmetic_id === cosmeticId; }));
});

/* 10 */
test('10 独行者（内奸胜 10 局）进度与金档奖励', function () {
  var ach = findAchievement('ACH_LONE_WALKER');
  assert.ok(ach);
  for (var i = 0; i < 9; i++) Ledger.settleMatch(report({ won: true, identity: 'renegade' }));
  var view = Ledger.getAchievementView().filter(function (x) { return x.achievement_id === 'ACH_LONE_WALKER'; })[0];
  assert.strictEqual(view.progress, 9);
  assert.strictEqual(view.target, 10);
  assert.strictEqual(view.remaining, 1);
  assert.strictEqual(view.unlocked, false);
  var res = Ledger.settleMatch(report({ won: true, identity: 'renegade' }));
  assert.ok(res.achievements.some(function (x) {
    return x.achievement_id === 'ACH_LONE_WALKER' && x.reward_coins === ach.reward_coins &&
      x.reward_cosmetic_id === ach.reward_cosmetic_id;
  }));
  assert.ok(Ledger.getState().unlockedCosmetics.indexOf(ach.reward_cosmetic_id) >= 0);
});

/* 11 */
test('11 选贤 6 席不可更改 + getShopView 82 条', function () {
  var picks = freeSix();
  assert.strictEqual(picks.length, 6);
  var r = Ledger.selectFreeSlots(picks);
  assert.strictEqual(r.ok, true);
  assert.strictEqual(Ledger.selectFreeSlots(picks).ok, false);
  assert.strictEqual(Ledger.getState().freeSlots.length, 6);
  var view = Ledger.getShopView();
  assert.strictEqual(view.length, 82);
  assert.strictEqual(view.filter(function (x) { return x.status === 'free_slot'; }).length, 6);
  assert.strictEqual(view.filter(function (x) { return x.status === 'owned'; }).length, 0);
  var h = HERO_PRICING.heroes[0];
  assert.strictEqual(view[0].gamesEstimate, Math.round(h.price / ECONOMY.shop.avg_win_coins));
});

/* 12 */
test('12 金币不足不扣币且给出差额', function () {
  var h = HERO_PRICING.heroes.filter(function (x) { return !x.is_free_slot && x.price > 0; })[0];
  var r = Ledger.buyHero(h.hero_id);
  assert.strictEqual(r.ok, false);
  assert.strictEqual(r.error, '金币不足');
  assert.strictEqual(r.shortage, h.price);
  assert.strictEqual(r.coins, 0);
  assert.strictEqual(Ledger.getState().coins, 0);
  assert.strictEqual(Ledger.getState().ownedHeroes.length, 0);
});

/* 13 */
test('13 购买事务：扣币与解锁同一 save', function () {
  var h = HERO_PRICING.heroes.filter(function (x) { return !x.is_free_slot && x.price > 0; })[0];
  Ledger.getState().coins = h.price;
  Ledger.save();
  var r = Ledger.buyHero(h.hero_id);
  assert.strictEqual(r.ok, true);
  assert.strictEqual(r.coins, 0);
  assert.strictEqual(r.remaining, 0);
  assert.strictEqual(r.price, h.price);
  assert.ok(Ledger.getState().ownedHeroes.indexOf(h.hero_id) >= 0);
  assert.strictEqual(Ledger.buyHero(h.hero_id).ok, false);
});

/* 14 */
test('14 先试用每英雄一次且试用局零收益零成就', function () {
  var id = HERO_PRICING.heroes[0].hero_id;
  assert.strictEqual(Ledger.useTrial(id).ok, true);
  assert.strictEqual(Ledger.useTrial(id).ok, false);
  var r = Ledger.settleMatch(report({ heroId: id, trial: true, won: true, identity: 'renegade' }));
  assert.strictEqual(r.coins, 0);
  assert.strictEqual(r.points, 0);
  assert.strictEqual(r.achievements.length, 0);
  assert.strictEqual(Ledger.getState().stats.total_games, 0);
  assert.strictEqual(Ledger.getState().coins, 0);
});

/* 15 */
test('15 首局自选包只触发一次 + 第 50 局二次发放', function () {
  var r1 = Ledger.settleMatch(report({}));
  assert.strictEqual(r1.packTriggered, 'first');
  assert.strictEqual(Ledger.getState().packState.firstClaimed, true);
  var pending = Ledger.getPendingPack();
  assert.strictEqual(pending.kind, 'first');
  assert.strictEqual(pending.expiresAt - pending.issuedAt, ECONOMY.pack.pending_days * 86400000);
  assert.strictEqual(pending.cosmeticIds.length, 14);
  var r2 = Ledger.settleMatch(report({}));
  assert.strictEqual(r2.packTriggered, null);
  Ledger.claimPack(pending.cosmeticIds[0]);
  for (var i = 2; i < ECONOMY.pack.second_at_games - 1; i++) {
    Ledger.settleMatch(report({}));
  }
  var r50 = Ledger.settleMatch(report({}));
  assert.strictEqual(r50.packTriggered, 'second');
  var r51 = Ledger.settleMatch(report({}));
  assert.strictEqual(r51.packTriggered, null);
});

/* 16 */
test('16 稍后领取 7 天过期，getPendingPack 返回 null 并埋点', function () {
  Ledger.settleMatch(report({}));
  var deferred = Ledger.deferPack();
  assert.strictEqual(deferred.ok, true);
  assert.ok(deferred.remindAt < deferred.expiresAt);
  var pending = Ledger.getPendingPack();
  assert.ok(pending);
  clockMs += ECONOMY.pack.pending_days * 86400000 + 1;
  var claim = Ledger.claimPack(pending.cosmeticIds[0]);
  assert.strictEqual(claim.ok, false);
  assert.strictEqual(claim.error, '已过期');
  assert.strictEqual(Ledger.getPendingPack(), null);
  assert.strictEqual(Ledger.getState().pendingPack, null);
  assert.ok(Ledger.getState().telemetry.some(function (t) { return t.event === 'pack_expired'; }));
});

/* 17 */
test('17 自选包不含成就限定且都是卡面', function () {
  Ledger.settleMatch(report({}));
  var ids = Ledger.getPendingPack().cosmeticIds;
  assert.ok(ids.length > 0);
  var byId = {};
  COSMETICS.cosmetics.forEach(function (c) { byId[c.cosmetic_id] = c; });
  ids.forEach(function (id) {
    var c = byId[id];
    assert.ok(c, 'unknown cosmetic ' + id);
    assert.strictEqual(c.type, 'cardface');
    assert.notStrictEqual(c.source, 'achievement');
    assert.notStrictEqual(c.unlock_rule && c.unlock_rule.type, 'achievement');
    assert.ok(c.tier === 'common' || c.tier === 'fine');
  });
});

/* 18 */
test('18 装备与卸下，回退默认外观', function () {
  var c = COSMETICS.cosmetics.filter(function (x) { return x.type === 'cardface' && x.source === 'shop'; })[0];
  Ledger.getState().unlockedCosmetics.push(c.cosmetic_id);
  Ledger.save();
  assert.strictEqual(Ledger.equip('s1_bartender', 'cardface', c.cosmetic_id).ok, true);
  assert.strictEqual(Ledger.getAppearance('s1_bartender').cardface.cosmetic_id, c.cosmetic_id);
  assert.strictEqual(Ledger.getAppearance('s1_cowboy').cardface, null);
  assert.strictEqual(Ledger.equip('s1_bartender', 'cardface', null).ok, true);
  assert.strictEqual(Ledger.getAppearance('s1_bartender').cardface, null);
  assert.strictEqual(Ledger.equip('s1_bartender', 'cardback', c.cosmetic_id).ok, false);
});

/* 19 */
test('19 一键装备 default 与所有已拥有英雄', function () {
  var picks = freeSix();
  Ledger.selectFreeSlots(picks);
  var c = COSMETICS.cosmetics.filter(function (x) { return x.type === 'cardback' && x.source === 'shop'; })[0];
  if (!c) c = COSMETICS.cosmetics.filter(function (x) { return x.type === 'cardback'; })[0];
  if (!c) return;
  Ledger.getState().unlockedCosmetics.push(c.cosmetic_id);
  Ledger.save();
  var r = Ledger.equipAll('cardback', c.cosmetic_id);
  assert.strictEqual(r.ok, true);
  assert.strictEqual(Ledger.getState().equipped.default.cardback, c.cosmetic_id);
  picks.forEach(function (id) {
    assert.strictEqual(Ledger.getAppearance(id).cardback.cosmetic_id, c.cosmetic_id);
  });
  assert.strictEqual(Ledger.equipAll('cardback', null).ok, true);
  assert.strictEqual(Ledger.getAppearance(picks[0]).cardback, null);
});

/* 20 */
test('20 金币买动效被 startupValidate 拒绝', function () {
  var bad = clone(COSMETICS);
  bad.cosmetics.push({
    cosmetic_id: 'CF_ILLEGAL_L3', type: 'cardface', name: '非法动效',
    tier: 'rare', source: 'shop', price_coins: 1500, motion_level: 'L3',
    unlock_rule: { type: 'shop' }
  });
  global.QBS.COSMETICS = bad;
  var threw = false;
  try { Ledger.load(); } catch (e) { threw = /禁止金币购买动效/.test(e.message); }
  assert.strictEqual(threw, true);
  assert.throws(function () { Ledger.startupValidate(); });
  global.QBS.COSMETICS = COSMETICS;
  assert.strictEqual(Ledger.startupValidate(), true);
});

/* 21-22 async studio */
var pStudioUnconfigured = asyncTest('21 在线生图服务未配置不扣分', function () {
  Ledger.getState().points = 300;
  Ledger.save();
  return Ledger.generateCardback({ prompt: '七色宝石', theme: 'S1', heroId: 's1_bartender' }).then(function (r) {
    assert.strictEqual(r.ok, false);
    assert.strictEqual(r.error, '在线生图服务未部署');
    assert.strictEqual(r.refunded, true);
    assert.strictEqual(Ledger.getState().points, 300);
  });
});
var pStudioBlocked = asyncTest('22 违禁词拦截不扣分', function () {
  Ledger.getState().points = 300;
  Ledger.save();
  return Ledger.generateCardback({ prompt: '充值送金币的卡背' }).then(function (r) {
    assert.strictEqual(r.ok, false);
    assert.strictEqual(r.error, '含违禁词');
    assert.strictEqual(r.refunded, true);
    assert.strictEqual(Ledger.getState().points, 300);
  });
});

/* 23 */
test('23 跨日重置 daily 而不重置累计 stats', function () {
  var a = Ledger.settleMatch(report({ won: true }));
  var s1 = clone(Ledger.getState());
  assert.strictEqual(s1.stats.total_games, 1);
  clockMs = new Date(2026, 0, 3, 9, 0, 0).getTime();
  var s2 = Ledger.getState();
  assert.strictEqual(s2.daily.date, '2026-01-03');
  assert.strictEqual(s2.daily.wins, 0);
  assert.strictEqual(s2.daily.coinsEarned, 0);
  assert.strictEqual(s2.daily.pointsEarned, 0);
  assert.strictEqual(s2.daily.firstWinGiven, false);
  assert.strictEqual(s2.stats.total_games, s1.stats.total_games);
  assert.strictEqual(s2.coins, s1.coins);
  assert.strictEqual(a.coins > 0, true);
});

/* 24 */
test('24 telemetry 裁剪到 300 条', function () {
  for (var i = 0; i < 360; i++) Ledger.telemetry('tick', { i: i });
  var t = Ledger.getState().telemetry;
  assert.strictEqual(t.length, 300);
  assert.strictEqual(t[299].payload.i, 359);
});

/* 25 */
test('25 getAchievementView 20 条且含进度/剩余/分组', function () {
  var view = Ledger.getAchievementView();
  assert.strictEqual(view.length, 20);
  view.forEach(function (a) {
    assert.ok(typeof a.progress === 'number');
    assert.strictEqual(a.target, a.condition.threshold);
    assert.strictEqual(a.remaining, Math.max(0, a.target - a.progress));
    assert.strictEqual(a.unlocked, false);
    assert.strictEqual(a.claimed, false);
    assert.ok(a.group);
  });
});

/* 26 */
test('26 金币购买静态卡面：成功与不足', function () {
  var c = COSMETICS.cosmetics.filter(function (x) { return x.source === 'shop' && x.type === 'cardface'; })[0];
  var r1 = Ledger.buyCosmetic(c.cosmetic_id);
  assert.strictEqual(r1.ok, false);
  assert.strictEqual(r1.error, '金币不足');
  Ledger.getState().coins = c.price_coins;
  Ledger.save();
  var r2 = Ledger.buyCosmetic(c.cosmetic_id);
  assert.strictEqual(r2.ok, true);
  assert.strictEqual(r2.coins, 0);
  assert.ok(Ledger.getState().unlockedCosmetics.indexOf(c.cosmetic_id) >= 0);
  assert.strictEqual(Ledger.buyCosmetic(c.cosmetic_id).ok, false);
});

/* 27 */
test('27 英雄熟练度达 10 解锁 rare mastery 卡背', function () {
  var id = 's1_bartender';
  for (var i = 0; i < 5; i++) Ledger.settleMatch(report({ heroId: id, won: true }));
  var m = Ledger.getState().mastery[id];
  assert.strictEqual(m, 10);
  var rarities = Ledger.getState().unlockedCosmetics.filter(function (cid) {
    var c = COSMETICS.cosmetics.filter(function (x) { return x.cosmetic_id === cid; })[0];
    return c && c.source === 'mastery' && c.tier === 'rare';
  });
  assert.ok(rarities.length >= 1);
});

/* 28 */
test('28 存档写入失败时事务回滚、内存状态不变', function () {
  var orig = global.localStorage.setItem;
  var h = HERO_PRICING.heroes.filter(function (x) { return !x.is_free_slot && x.price > 0; })[0];
  Ledger.getState().coins = h.price;
  Ledger.save();
  var snapshot = JSON.stringify(Ledger.getState());
  global.localStorage.setItem = function () { throw new Error('quota exceeded'); };
  try {
    assert.strictEqual(Ledger.save(), false);
    var r = Ledger.buyHero(h.hero_id);
    assert.strictEqual(r.ok, false);
  } finally {
    global.localStorage.setItem = orig;
  }
  assert.strictEqual(JSON.stringify(Ledger.getState()), snapshot);
});

/* 29 */
test('29 claimPack 自动装备到主用英雄 + 池外拒绝', function () {
  Ledger.settleMatch(report({}));
  var pending = Ledger.getPendingPack();
  var chosen = pending.cosmeticIds[0];
  var achCosmetic = COSMETICS.cosmetics.filter(function (x) { return x.source === 'achievement'; })[0];
  if (achCosmetic) assert.strictEqual(Ledger.claimPack(achCosmetic.cosmetic_id).ok, false);
  var r = Ledger.claimPack(chosen, 's1_bartender');
  assert.strictEqual(r.ok, true);
  assert.strictEqual(Ledger.getState().pendingPack, null);
  assert.strictEqual(Ledger.getState().equipped.s1_bartender.cardface, chosen);
  assert.strictEqual(Ledger.getAppearance('s1_bartender').cardface.cosmetic_id, chosen);
});

/* 30 */
test('30 赛季专精 {season} 展开与 seasonHeroWins 进度', function () {
  var ach = findAchievement('ACH_SEASON_MASTER');
  if (!ach) return;
  var heroes = [];
  for (var i = 0; i < 7; i++) {
    heroes.push(firstOfSeason('S1', heroes));
  }
  Ledger.settleMatch(report({
    won: true, season: 'S1', heroId: heroes[0],
    seasonHeroWins: { S1: heroes.slice(0, 6) }
  }));
  var s = Ledger.getState();
  assert.strictEqual(s.stats.season_full_win.S1, 6);
  assert.strictEqual(s.achievementsUnlocked.indexOf('ACH_SEASON_MASTER'), -1);
  assert.strictEqual(Ledger.getAchievementView().filter(function (x) {
    return x.achievement_id === 'ACH_SEASON_MASTER';
  })[0].progress, 6);
  Ledger.settleMatch(report({
    won: true, season: 'S1', heroId: heroes[0],
    seasonHeroWins: { S1: heroes }
  }));
  assert.ok(Ledger.getState().achievementsUnlocked.indexOf('ACH_SEASON_MASTER') >= 0);
  assert.ok(Ledger.getState().unlockedCosmetics.indexOf('CF_ZHUANJING_S1') >= 0);
});

Promise.all([pStudioUnconfigured, pStudioBlocked]).then(function () {
  console.log('SUMMARY: PASS=' + pass + ' FAIL=' + fail);
  if (failures.length) {
    console.log('FAILURES:');
    failures.forEach(function (f) { console.log('  - ' + f); });
    console.log('RESULT: FAIL');
    process.exit(1);
  }
  console.log('RESULT: PASS');
});
