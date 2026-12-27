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
test('11 选贤 6 席不可更改 + getShopView 82 条（SG40 开局拥有 / 商城可买 36）', function () {
  var picks = freeSix();
  assert.strictEqual(picks.length, 6);
  var r = Ledger.selectFreeSlots(picks);
  assert.strictEqual(r.ok, true);
  assert.strictEqual(Ledger.selectFreeSlots(picks).ok, false);
  assert.strictEqual(Ledger.getState().freeSlots.length, 6);
  assert.strictEqual(Ledger.getState().ownedHeroes.length, 46);
  picks.forEach(function (id) { assert.strictEqual(Ledger.getState().ownedHeroes.indexOf(id) >= 0, true); });
  assert.strictEqual(Ledger.getState().ownedHeroes.filter(function (id) {
    return HERO_PRICING.heroes.filter(function (h) { return h.hero_id === id; })[0].owned_at_start === true;
  }).length, 40);
  var view = Ledger.getShopView();
  assert.strictEqual(view.length, 82);
  assert.strictEqual(view.filter(function (x) { return x.status === 'free_slot'; }).length, 6);
  assert.strictEqual(view.filter(function (x) { return x.status === 'owned'; }).length, 40);
  assert.strictEqual(view.filter(function (x) { return x.shopEligible; }).length, 36);
  assert.strictEqual(view.filter(function (x) { return x.ownedAtStart; }).length, 40);
  var h = HERO_PRICING.heroes.filter(function (x) { return x.primary_channel === 'shop'; })[0];
  var row = view.filter(function (x) { return x.heroId === h.hero_id; })[0];
  assert.strictEqual(row.gamesEstimate, Math.round(h.price / ECONOMY.shop.avg_win_coins));
});

/* 12 */
test('12 金币不足不扣币且给出差额', function () {
  var h = HERO_PRICING.heroes.filter(function (x) { return x.primary_channel === 'shop' && x.price > 0; })[0];
  var r = Ledger.buyHero(h.hero_id);
  assert.strictEqual(r.ok, false);
  assert.strictEqual(r.error, '金币不足');
  assert.strictEqual(r.shortage, h.price);
  assert.strictEqual(r.coins, 0);
  assert.strictEqual(Ledger.getState().coins, 0);
  assert.strictEqual(Ledger.getState().ownedHeroes.length, 40);
});

/* 13 */
test('13 购买事务：扣币与解锁同一 save', function () {
  var h = HERO_PRICING.heroes.filter(function (x) { return x.primary_channel === 'shop' && x.price > 0; })[0];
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
test('15 首局一次开包两步只触发一次 + 第 50 局二次发放', function () {
  var r1 = Ledger.settleMatch(report({}));
  assert.strictEqual(r1.packTriggered, 'first');
  assert.strictEqual(Ledger.getState().packState.firstClaimed, true);
  var view = Ledger.getStarterPackView();
  assert.strictEqual(view.remainingCount, 2);
  assert.strictEqual(view.cardface.status, 'pending');
  assert.strictEqual(view.cardback.status, 'pending');
  var pending = Ledger.getPendingPack();
  assert.strictEqual(pending.kind, 'starter');
  assert.strictEqual(pending.step, 'cardface');
  assert.strictEqual(pending.expiresAt - pending.issuedAt, ECONOMY.pack.pending_days * 86400000);
  assert.strictEqual(pending.cosmeticIds.length, 14);
  var r2 = Ledger.settleMatch(report({}));
  assert.strictEqual(r2.packTriggered, null);
  var cf = Ledger.claimStarterStep('cardface', pending.cosmeticIds[0], 's1_bartender');
  assert.strictEqual(cf.ok, true);
  assert.strictEqual(cf.bothDone, false);
  assert.strictEqual(Ledger.getStarterPackView().remainingCount, 1);
  assert.strictEqual(Ledger.getStarterPackView().remindText, '还差 1 件');
  var cb = Ledger.claimStarterStep('cardback', view.cardback.cosmeticIds[0], 's1_bartender');
  assert.strictEqual(cb.ok, true);
  assert.strictEqual(cb.bothDone, true);
  assert.ok(/已装备【.+】与【.+】，下一局生效/.test(cb.message));
  for (var i = 3; i < ECONOMY.pack.second_at_games; i++) {
    Ledger.settleMatch(report({}));
  }
  var r50 = Ledger.settleMatch(report({}));
  assert.strictEqual(r50.packTriggered, 'second');
  var r51 = Ledger.settleMatch(report({}));
  assert.strictEqual(r51.packTriggered, null);
});

/* 16 */
test('16 首发礼稍后 7 天过期，领取返回已过期并埋点', function () {
  Ledger.settleMatch(report({}));
  var deferred = Ledger.deferStarterStep('cardface');
  assert.strictEqual(deferred.ok, true);
  assert.ok(deferred.remindAt < deferred.expiresAt);
  var pending = Ledger.getPendingPack();
  assert.ok(pending);
  assert.strictEqual(pending.status, 'deferred');
  clockMs += ECONOMY.pack.pending_days * 86400000 + 1;
  var claim = Ledger.claimStarterStep('cardface', pending.cosmeticIds[0], 's1_bartender');
  assert.strictEqual(claim.ok, false);
  assert.strictEqual(claim.error, '已过期');
  assert.strictEqual(Ledger.getPendingPack(), null);
  assert.strictEqual(Ledger.getStarterPackView().cardface.status, 'expired');
  assert.ok(Ledger.getState().telemetry.some(function (t) { return t.event === 'pack_expired'; }));
});

/* 17 */
test('17 首发礼两步池不含成就限定且类型对应', function () {
  Ledger.settleMatch(report({}));
  var view = Ledger.getStarterPackView();
  var byId = {};
  COSMETICS.cosmetics.forEach(function (c) { byId[c.cosmetic_id] = c; });
  [['cardface', view.cardface.cosmeticIds], ['cardback', view.cardback.cosmeticIds]].forEach(function (pair) {
    assert.strictEqual(pair[1].length, 14);
    pair[1].forEach(function (id) {
      var c = byId[id];
      assert.ok(c, 'unknown cosmetic ' + id);
      assert.strictEqual(c.type, pair[0]);
      assert.notStrictEqual(c.source, 'achievement');
      assert.notStrictEqual(c.unlock_rule && c.unlock_rule.type, 'achievement');
      assert.ok(c.tier === 'common' || c.tier === 'fine');
    });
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
  var h = HERO_PRICING.heroes.filter(function (x) { return x.primary_channel === 'shop' && x.price > 0; })[0];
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
test('29 首发礼两步自动装备到主用英雄 + 池外拒绝', function () {
  Ledger.settleMatch(report({}));
  var pending = Ledger.getPendingPack();
  var chosen = pending.cosmeticIds[0];
  var achCosmetic = COSMETICS.cosmetics.filter(function (x) { return x.source === 'achievement'; })[0];
  if (achCosmetic) assert.strictEqual(Ledger.claimStarterStep('cardface', achCosmetic.cosmetic_id, 's1_bartender').ok, false);
  var r = Ledger.claimStarterStep('cardface', chosen, 's1_bartender');
  assert.strictEqual(r.ok, true);
  assert.strictEqual(Ledger.getState().equipped.s1_bartender.cardface, chosen);
  assert.strictEqual(Ledger.getAppearance('s1_bartender').cardface.cosmetic_id, chosen);
  assert.strictEqual(Ledger.claimStarterStep('cardface', chosen, 's1_bartender').ok, false);
  var backId = Ledger.getStarterPackView().cardback.cosmeticIds[0];
  var r2 = Ledger.claimStarterStep('cardback', backId, 's1_bartender');
  assert.strictEqual(r2.ok, true);
  assert.strictEqual(Ledger.getAppearance('s1_bartender').cardback.cosmetic_id, backId);
  assert.strictEqual(Ledger.getStarterPackView().completed, true);
  assert.ok(/已装备【.+】与【.+】，下一局生效/.test(r2.message));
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

/* 31 */
test('31 SG40 开局拥有 40 位、0 价、不参与选贤、不可购买', function () {
  var s = Ledger.getState();
  assert.strictEqual(s.ownedHeroes.length, 40);
  var sg = HERO_PRICING.heroes.filter(function (h) { return h.season === 'SG40'; });
  assert.strictEqual(sg.length, 40);
  sg.forEach(function (h) {
    assert.strictEqual(h.price, 0);
    assert.strictEqual(h.owned_at_start, true);
    assert.strictEqual(h.is_free_slot, false);
    assert.ok(s.ownedHeroes.indexOf(h.hero_id) >= 0);
    assert.strictEqual(Ledger.owns('hero', h.hero_id), true);
    assert.strictEqual(Ledger.buyHero(h.hero_id).ok, false);
  });
  var free = HERO_PRICING.heroes.filter(function (h) { return h.is_free_slot; });
  assert.strictEqual(free.length, 6);
  free.forEach(function (h) {
    assert.strictEqual(s.ownedHeroes.indexOf(h.hero_id), -1);
    assert.strictEqual(Ledger.buyHero(h.hero_id).ok, false);
  });
  assert.strictEqual(Ledger.getShopView().filter(function (x) { return x.shopEligible; }).length, 36);
});

/* 32 */
test('32 V5 七日签到：D1-D6 金币/积分、D7 随机英雄、同日重复幂等', function () {
  var st0 = Ledger.getState();
  var coins0 = st0.coins, points0 = st0.points, heroes0 = st0.ownedHeroes.length;
  var seen = [];
  for (var d = 1; d <= 7; d++) {
    var r = Ledger.claimCheckin();
    assert.strictEqual(r.ok, true);
    assert.strictEqual(r.duplicate, false);
    seen.push({ day: r.cycleDay, reward_type: r.reward_type, amount: r.coinsAdded || r.pointsAdded || 0, heroId: r.heroId || null, message: r.message });
    var dup = Ledger.claimCheckin();
    assert.strictEqual(dup.ok, false);
    assert.strictEqual(dup.duplicate, true);
    assert.strictEqual(dup.totalDays, r.totalDays);
    clockMs += 86400000;
  }
  assert.deepStrictEqual(seen.map(function (x) { return x.reward_type; }),
    ['coins', 'points', 'coins', 'points', 'coins', 'points', 'random_hero']);
  assert.deepStrictEqual(seen.slice(0, 6).map(function (x) { return x.amount; }), [100, 60, 200, 100, 300, 150]);
  assert.ok(seen[6].heroId, '第 7 日发放随机英雄');
  var s = Ledger.getState();
  assert.strictEqual(s.coins, coins0 + 600);
  assert.strictEqual(s.points, points0 + 310);
  assert.strictEqual(s.ownedHeroes.length, heroes0 + 1);
  assert.ok(s.ownedHeroes.indexOf(seen[6].heroId) >= 0);
  assert.strictEqual(s.checkin.totalDays, 7);
  assert.strictEqual(s.checkin.cycleDay, 7);
  assert.ok(s.ledgerLog.filter(function (e) { return e.channel === 'checkin'; }).length >= 7);
});

/* 33 */
test('33 补签每周最多 2 次、不消耗货币、仅补累计天数', function () {
  var s0 = Ledger.getState();
  var c0 = s0.coins, p0 = s0.points;
  assert.strictEqual(Ledger.claimCheckin({ makeup: true }).ok, false);
  var first = Ledger.claimCheckin();
  assert.strictEqual(first.ok, true);
  var c1 = Ledger.getState().coins, p1 = Ledger.getState().points;
  assert.strictEqual(c1, c0 + 100);
  clockMs += 86400000;
  var r1 = Ledger.claimCheckin({ makeup: true });
  assert.strictEqual(r1.ok, true);
  assert.strictEqual(r1.makeup, true);
  assert.strictEqual(r1.totalDays, 2);
  assert.strictEqual(r1.cycleDay, 1);
  assert.strictEqual(Ledger.claimCheckin({ makeup: true }).duplicate, true);
  clockMs += 86400000;
  var r2 = Ledger.claimCheckin({ makeup: true });
  assert.strictEqual(r2.ok, true);
  assert.strictEqual(r2.totalDays, 3);
  clockMs += 86400000;
  assert.strictEqual(Ledger.claimCheckin({ makeup: true }).error, '本周补签次数已用完');
  var s = Ledger.getState();
  assert.strictEqual(s.coins, c1);
  assert.strictEqual(s.points, p1);
  assert.strictEqual(s.checkin.makeupUsed, 2);
});

/* 34 */
test('34 月度 20 天精制自选 + 28 天头像框勤勉', function () {
  for (var d = 1; d <= 20; d++) {
    Ledger.claimCheckin();
    clockMs += 86400000;
  }
  var v = Ledger.getCheckinView();
  assert.ok(v.pendingChoice);
  assert.strictEqual(v.pendingChoice.cosmeticIds.length, 12);
  var pick = v.pendingChoice.cosmeticIds[0];
  var r = Ledger.claimCheckinChoice(pick);
  assert.strictEqual(r.ok, true);
  assert.strictEqual(Ledger.isOwned(pick), true);
  assert.strictEqual(Ledger.getCheckinView().pendingChoice, null);
  for (var d2 = 21; d2 <= 28; d2++) {
    Ledger.claimCheckin();
    clockMs += 86400000;
  }
  assert.strictEqual(Ledger.owns('avatar_frame', 'AF_DILIGENT'), true);
  var s = Ledger.getState();
  // 28 天累计签到获得金币/积分与随机英雄，不再是 0
  assert.ok(s.coins > 0);
  assert.ok(s.points > 0);
});

/* 35 */
test('35 统一 ownership store 四处同源与单键流水字段', function () {
  Ledger.settleMatch(report({}));
  var cf = Ledger.getStarterPackView().cardface.cosmeticIds[0];
  var cb = Ledger.getStarterPackView().cardback.cosmeticIds[0];
  Ledger.claimStarterStep('cardface', cf, 'default');
  Ledger.claimStarterStep('cardback', cb, 'default');
  Ledger.claimCheckin();
  var snap = Ledger.getOwnershipSnapshot();
  assert.strictEqual(Ledger.isOwned(cf), true);
  assert.ok(snap.ownedCosmetics.indexOf(cf) >= 0);
  assert.ok(snap.ownedCosmetics.indexOf(cb) >= 0);
  assert.strictEqual(snap.starterPack.cardface.status, 'done');
  assert.strictEqual(snap.starterPack.cardback.status, 'done');
  assert.strictEqual(snap.checkin.lastDate, '2026-01-01');
  var logs = Ledger.getState().ledgerLog;
  assert.ok(logs.length >= 3);
  logs.forEach(function (e) {
    assert.ok(e.at > 0);
    assert.ok(e.channel);
    assert.ok('coinsBefore' in e && 'coinsAfter' in e && 'pointsBefore' in e && 'pointsAfter' in e);
  });
  assert.ok(logs.some(function (e) { return e.channel === 'starter' && e.cosmeticId === cf; }));
  assert.ok(logs.some(function (e) { return e.channel === 'checkin'; }));
});

/* 36 */
test('36 startupValidate 渠道唯一性硬校验', function () {
  var bad = clone(COSMETICS);
  bad.cosmetics.push({
    cosmetic_id: 'CF_BAD_ACH_STARTER', type: 'cardface', name: '非法',
    tier: 'rare', source: 'achievement', price_coins: null, motion_level: 'L2',
    unlock_rule: { type: 'achievement', achievement_id: 'ACH_FIRST_BATTLE' },
    primary_channel: 'achievement', secondary_channel: 'shop', secondary_price_coins: 600,
    starter_eligible: true, checkin_eligible: true, achievement_id: 'ACH_FIRST_BATTLE'
  });
  global.QBS.COSMETICS = bad;
  assert.throws(function () { Ledger.startupValidate(); }, /成就\/熟练度专属/);
  global.QBS.COSMETICS = COSMETICS;
  var e = clone(ECONOMY);
  e.checkin.daily[0].amount = 0;
  global.QBS.ECONOMY = e;
  assert.throws(function () { Ledger.startupValidate(); }, /签到奖励数额必须为正/);
  global.QBS.ECONOMY = ECONOMY;
  var h = clone(HERO_PRICING);
  h.heroes.filter(function (x) { return x.season === 'SG40'; })[0].price = 1800;
  global.QBS.HERO_PRICING = h;
  assert.throws(function () { Ledger.startupValidate(); }, /SG40 英雄必须开局 0 价/);
  global.QBS.HERO_PRICING = HERO_PRICING;
  assert.strictEqual(Ledger.startupValidate(), true);
});

/* 37 */
test('37 50 局二次包 deferPack / claimPack 仍可用', function () {
  Ledger.settleMatch(report({}));
  var sv = Ledger.getStarterPackView();
  Ledger.claimStarterStep('cardface', sv.cardface.cosmeticIds[0], 'default');
  Ledger.claimStarterStep('cardback', sv.cardback.cosmeticIds[0], 'default');
  for (var i = 1; i < ECONOMY.pack.second_at_games; i++) {
    Ledger.settleMatch(report({}));
  }
  var pending = Ledger.getPendingPack();
  assert.strictEqual(pending.kind, 'second');
  var deferred = Ledger.deferPack();
  assert.strictEqual(deferred.ok, true);
  var r = Ledger.claimPack(pending.cosmeticIds[0], 's1_bartender');
  assert.strictEqual(r.ok, true);
  assert.strictEqual(Ledger.getState().pendingPack, null);
  assert.strictEqual(Ledger.getPendingPack(), null);
  assert.strictEqual(Ledger.owns('cosmetic', pending.cosmeticIds[0]), true);
});

/* 38 */
test('38 随机英雄奖池集齐后第 7 日折算金币', function () {
  var s = Ledger.getState();
  HERO_PRICING.heroes.forEach(function (h) {
    if (h.owned_at_start === true || Number(h.price) <= 0) return;
    if (h.is_free_slot === true) return;
    if (s.ownedHeroes.indexOf(h.hero_id) < 0) s.ownedHeroes.push(h.hero_id);
  });
  s.stats.heroes_owned = s.ownedHeroes.length;
  Ledger.save();
  var r = null;
  for (var d = 0; d < 7; d++) {
    var before = Ledger.getState().coins;
    r = Ledger.claimCheckin();
    assert.strictEqual(r.ok, true);
    if (d === 6) {
      assert.strictEqual(r.reward_type, 'coins');
      assert.ok(/英雄已全部拥有/.test(r.message));
      assert.strictEqual(Ledger.getState().coins, before + 1800);
    }
    clockMs += 86400000;
  }
});

/* 39 */
test('39 签到写入失败时事务回滚且内存状态不变', function () {
  var orig = global.localStorage.setItem;
  var snapshot = JSON.stringify(Ledger.getState());
  global.localStorage.setItem = function () { throw new Error('quota exceeded'); };
  try {
    assert.strictEqual(Ledger.claimCheckin().ok, false);
  } finally {
    global.localStorage.setItem = orig;
  }
  assert.strictEqual(JSON.stringify(Ledger.getState()), snapshot);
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
