/*
 * 渠道唯一性 + 签到幂等 + 首发礼两步硬校验（纯 Node）
 * Run: node tests/channel-uniqueness-check.js
 */
'use strict';
var fs = require('fs');
var path = require('path');
var assert = require('assert');
var crypto = require('crypto');
var spawnSync = require('child_process').spawnSync;

var ROOT = path.resolve(__dirname, '..');
var DATA = path.join(ROOT, 'src', 'js', 'data');
var FILES = ['economy.json', 'achievement.json', 'cosmetic.json', 'hero-pricing.json'];
function readJson(name) { return JSON.parse(fs.readFileSync(path.join(DATA, name), 'utf8')); }
function sha256(buf) { return crypto.createHash('sha256').update(buf).digest('hex'); }

var PASS = 0;
function check(name, fn) {
  fn();
  PASS++;
  console.log('PASS ' + name);
}

var ECONOMY = readJson('economy.json');
var COSMETICS = readJson('cosmetic.json');
var HERO_PRICING = readJson('hero-pricing.json');
var SHOP_JS = fs.readFileSync(path.join(ROOT, 'src', 'js', 'ui', 'shop.js'), 'utf8');
var GEN_PY = fs.readFileSync(path.join(ROOT, 'tools', 'gen-economy-data.py'), 'utf8');

/* ---------------------------- 1. 数据层唯一渠道 --------------------------- */
check('cosmetic.json 每件藏品恰好一个主渠道且无违规补充渠道', function () {
  var list = COSMETICS.cosmetics;
  assert.strictEqual(list.length, 52);
  list.forEach(function (c) {
    assert.ok(['starter', 'shop', 'checkin', 'achievement', 'mastery', 'event'].indexOf(c.primary_channel) >= 0, c.cosmetic_id);
    assert.ok(c.secondary_channel === null || ['starter', 'shop', 'checkin', 'achievement', 'mastery', 'event'].indexOf(c.secondary_channel) >= 0, c.cosmetic_id);
    assert.ok(c.secondary_channel !== c.primary_channel, '主/补充渠道不得重复: ' + c.cosmetic_id);
    assert.ok('secondary_price_coins' in c && 'starter_eligible' in c && 'checkin_eligible' in c && 'achievement_id' in c);
    if (c.primary_channel === 'achievement' || c.primary_channel === 'mastery') {
      assert.strictEqual(c.starter_eligible, false, c.cosmetic_id);
      assert.strictEqual(c.checkin_eligible, false, c.cosmetic_id);
      assert.strictEqual(c.secondary_channel, null, c.cosmetic_id);
    }
    if (['rare', 'epic', 'legend'].indexOf(c.tier) >= 0) {
      assert.strictEqual(c.price_coins, null, '高稀有不可金币购买: ' + c.cosmetic_id);
      assert.strictEqual(c.secondary_price_coins, null, '高稀有不可补充金币购买: ' + c.cosmetic_id);
    }
    if (c.secondary_channel === 'shop') {
      assert.ok(['common', 'fine'].indexOf(c.tier) >= 0, c.cosmetic_id);
    }
  });
  assert.strictEqual(list.filter(function (c) { return c.starter_eligible && c.type === 'cardface'; }).length, 14);
  assert.strictEqual(list.filter(function (c) { return c.starter_eligible && c.type === 'cardback'; }).length, 14);
});

check('hero-pricing.json 82 / 6 选贤 / 36 可购 / SG40 40 开局拥有', function () {
  var hs = HERO_PRICING.heroes;
  assert.strictEqual(hs.length, 82);
  assert.strictEqual(hs.filter(function (h) { return h.is_free_slot; }).length, 6);
  assert.strictEqual(hs.filter(function (h) { return h.primary_channel === 'shop'; }).length, 36);
  assert.strictEqual(hs.filter(function (h) { return h.season === 'SG40'; }).length, 40);
  hs.forEach(function (h) {
    assert.ok(['starter', 'shop', 'checkin', 'achievement', 'mastery', 'event'].indexOf(h.primary_channel) >= 0, h.hero_id);
    if (h.season === 'SG40') {
      assert.strictEqual(h.price, 0, h.hero_id);
      assert.strictEqual(h.owned_at_start, true, h.hero_id);
      assert.strictEqual(h.is_free_slot, false, h.hero_id);
      assert.strictEqual(h.primary_channel, 'starter', h.hero_id);
    }
  });
});

check('V5 签到表使用金币/积分/随机英雄，签到页展示货币与七日大奖', function () {
  var rows = ECONOMY.checkin.daily.concat(ECONOMY.checkin.monthly);
  rows.forEach(function (r) {
    assert.ok(!('coins' in r) && !('points' in r), '禁止裸 coins/points 键: ' + JSON.stringify(r));
  });
  assert.deepStrictEqual(ECONOMY.checkin.daily.map(function (r) { return r.reward_type; }),
    ['coins', 'points', 'coins', 'points', 'coins', 'points', 'random_hero']);
  var start = SHOP_JS.indexOf('function cosCheckinTab');
  var end = SHOP_JS.indexOf('function isSpyAchievement');
  var tab = SHOP_JS.slice(start, end);
  assert(tab.indexOf('icon(\'coin\')') >= 0 && tab.indexOf('icon(\'gem\')') >= 0, '签到页展示金币与积分图标');
  assert(tab.indexOf('qbs-ec-checkin-day') >= 0 && tab.indexOf('qbs-ec-checkin-progress') >= 0);
  assert(SHOP_JS.indexOf('qbs-ck-reveal') >= 0, '签到奖励揭晓弹层');
});

check('UI 每件藏品仅渲染一个获取入口按钮', function () {
  var fStart = SHOP_JS.indexOf('function cosCardfaceTab');
  var bEnd = SHOP_JS.indexOf('function cosCheckinTab');
  var src = SHOP_JS.slice(fStart, bEnd);
  assert.strictEqual((src.match(/data-act="cos-buy"/g) || []).length, 2, '卡面/卡背各一处购买按钮');
  assert(src.indexOf('data-act="cos-equip"') >= 0);
  assert(SHOP_JS.indexOf('data-act="shop-go-match"') >= 0, '金币不足跳转');
  assert(SHOP_JS.indexOf('QBS.DisplayResolver') >= 0, 'i18n DisplayResolver 接入点');
});

/* ---------------------------- 2. 生成器幂等 ------------------------------- */
check('gen-economy-data.py 两次运行四份 JSON SHA256 一致且保留插画路径', function () {
  var r1 = spawnSync('python', [path.join(ROOT, 'tools', 'gen-economy-data.py')], { cwd: ROOT, encoding: 'utf8' });
  assert.strictEqual(r1.status, 0, '第一次生成失败: ' + (r1.stderr || r1.stdout));
  var h1 = FILES.map(function (f) { return sha256(fs.readFileSync(path.join(DATA, f))); });
  var r2 = spawnSync('python', [path.join(ROOT, 'tools', 'gen-economy-data.py')], { cwd: ROOT, encoding: 'utf8' });
  assert.strictEqual(r2.status, 0, '第二次生成失败: ' + (r2.stderr || r2.stdout));
  var h2 = FILES.map(function (f) { return sha256(fs.readFileSync(path.join(DATA, f))); });
  assert.deepStrictEqual(h1, h2, '生成器幂等');
  assert(GEN_PY.indexOf('assets/cardfaces/') >= 0, '生成器保留新插画路径逻辑');
  var jpg = COSMETICS.cosmetics.filter(function (c) { return c.type === 'cardface'; })
    .reduce(function (n, c) {
      return n + Object.keys(c.art_manifest).filter(function (k) {
        return /^assets\/cardfaces\/.*\.jpg$/.test(c.art_manifest[k]);
      }).length;
    }, 0);
  assert.strictEqual(jpg, 112, '112 处新插画路径完整保留');
});

/* ---------------------------- 3. 账本签到幂等 ----------------------------- */
var mem = {};
global.localStorage = {
  getItem: function (k) { return Object.prototype.hasOwnProperty.call(mem, k) ? mem[k] : null; },
  setItem: function (k, v) { mem[k] = String(v); },
  removeItem: function (k) { delete mem[k]; },
  clear: function () { mem = {}; }
};
global.QBS = {
  ECONOMY: ECONOMY,
  ACHIEVEMENTS: readJson('achievement.json'),
  COSMETICS: COSMETICS,
  HERO_PRICING: HERO_PRICING
};
var Ledger = require(path.join(ROOT, 'src', 'js', 'economy', 'ledger.js'));
var clock = new Date(2026, 0, 1, 10, 0, 0).getTime();
Ledger.setClock(function () { return clock; });
Ledger.reset();

check('同一自然日重复点击签到幂等，仅一条发放流水', function () {
  var c0 = Ledger.getState().coins, p0 = Ledger.getState().points;
  var first = Ledger.claimCheckin();
  assert.strictEqual(first.ok, true);
  for (var i = 0; i < 5; i++) {
    var dup = Ledger.claimCheckin();
    assert.strictEqual(dup.ok, false);
    assert.strictEqual(dup.duplicate, true);
  }
  var s = Ledger.getState();
  assert.strictEqual(s.checkin.totalDays, 1);
  assert.strictEqual(s.coins, c0 + 100, '首日签到发放金币 +100');
  assert.strictEqual(s.points, p0);
  assert.strictEqual(s.ledgerLog.filter(function (e) { return e.event === 'checkin'; }).length, 1);
});

check('断网重试（写入失败）后重试不重复发奖', function () {
  clock += 86400000;
  var orig = global.localStorage.setItem;
  var before = JSON.stringify(Ledger.getState());
  global.localStorage.setItem = function () { throw new Error('offline'); };
  try {
    assert.strictEqual(Ledger.claimCheckin().ok, false);
  } finally {
    global.localStorage.setItem = orig;
  }
  assert.strictEqual(JSON.stringify(Ledger.getState()), before, '写失败不改内存状态');
  var retry = Ledger.claimCheckin();
  assert.strictEqual(retry.ok, true);
  assert.strictEqual(retry.duplicate, false);
  assert.strictEqual(Ledger.claimCheckin().duplicate, true);
  assert.strictEqual(Ledger.getState().ledgerLog.filter(function (e) { return e.event === 'checkin'; }).length, 2);
});

check('补签不消耗货币且单键流水记录前后余额', function () {
  clock += 86400000;
  var s0 = Ledger.getState();
  var r = Ledger.claimCheckin({ makeup: true });
  assert.strictEqual(r.ok, true);
  assert.strictEqual(r.makeup, true);
  var log = Ledger.getState().ledgerLog.filter(function (e) { return e.event === 'checkin_makeup'; })[0];
  assert.ok(log);
  assert.strictEqual(log.channel, 'checkin');
  assert.strictEqual(log.coinsBefore, s0.coins);
  assert.strictEqual(log.coinsAfter, Ledger.getState().coins);
  assert.strictEqual(log.pointsBefore, s0.points);
  assert.strictEqual(log.pointsAfter, Ledger.getState().points);
});

check('首发礼两步独立进度与「还差 1 件」', function () {
  Ledger.reset();
  Ledger.settleMatch({ won: true, opponent: 'ai', actions: 8 });
  var v = Ledger.getStarterPackView();
  assert.strictEqual(v.remainingCount, 2);
  assert.strictEqual(v.cardface.status, 'pending');
  assert.strictEqual(v.cardback.status, 'pending');
  var d = Ledger.deferStarterStep('cardface');
  assert.strictEqual(d.ok, true);
  assert.strictEqual(Ledger.getStarterPackView().cardface.status, 'deferred');
  var cf = Ledger.claimStarterStep('cardface', v.cardface.cosmeticIds[0], 'default');
  assert.strictEqual(cf.ok, true);
  assert.strictEqual(cf.bothDone, false);
  var v2 = Ledger.getStarterPackView();
  assert.strictEqual(v2.remainingCount, 1);
  assert.strictEqual(v2.remindText, '还差 1 件');
  assert.strictEqual(v2.cardface.status, 'done');
  assert.strictEqual(v2.cardback.status, 'pending');
  var cb = Ledger.claimStarterStep('cardback', v2.cardback.cosmeticIds[0], 'default');
  assert.strictEqual(cb.ok, true);
  assert.strictEqual(cb.bothDone, true);
  assert(/已装备【.+】与【.+】，下一局生效/.test(cb.message));
  assert.strictEqual(Ledger.getStarterPackView().completed, true);
  assert.strictEqual(Ledger.getStarterPackView().remainingCount, 0);
});

console.log('[channel-uniqueness-check] PASS ' + PASS + ' groups');
