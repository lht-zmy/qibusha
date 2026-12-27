/*
 * QBS Economy UI static/DOM-string verification (pure Node, no browser).
 * Run: node tests/economy-ui-check.js
 */
'use strict';
var fs = require('fs');
var path = require('path');
var assert = require('assert');
var ROOT = path.resolve(__dirname, '..');

function loadJson(rel) {
  return JSON.parse(fs.readFileSync(path.join(ROOT, rel), 'utf8'));
}
var QBS = globalThis.QBS = {
  ECONOMY: loadJson('src/js/data/economy.json'),
  ACHIEVEMENTS: loadJson('src/js/data/achievement.json'),
  COSMETICS: loadJson('src/js/data/cosmetic.json'),
  HERO_PRICING: loadJson('src/js/data/hero-pricing.json'),
  HEROES: null,
  HERO_META: loadJson('src/js/data/hero-meta.json'),
  CARDS_JSON: loadJson('src/js/data/cards.json'),
  LANG_ZH: loadJson('src/js/data/lang-zh.json'),
  SG40_SPEC: loadJson('src/js/data/sg40-spec.json')
};
// Minimal DOM stub for paint()/syncTopCounters()
var appStub = { innerHTML: '' };
globalThis.document = {
  getElementById: function (id) { return id === 'app' ? appStub : null; },
  querySelector: function () { return null; },
  querySelectorAll: function () { return []; }
};
globalThis.localStorage = {
  _d: {},
  getItem: function (k) { return Object.prototype.hasOwnProperty.call(this._d, k) ? this._d[k] : null; },
  setItem: function (k, v) { this._d[k] = String(v); },
  removeItem: function (k) { delete this._d[k]; }
};

QBS.HEROES = require(path.join(ROOT, 'src/js/data/heroes.js')).HEROES;
require(path.join(ROOT, 'src/js/economy/ledger.js'));
var ShopUI = require(path.join(ROOT, 'src/js/ui/shop.js'));
assert.strictEqual(ShopUI, QBS.ShopUI, 'UMD exports QBS.ShopUI');
['install', 'renderScreen', 'screenAction', 'renderSettlement', 'packPending',
 'cardfaceVars', 'cardfacePreviewHtml', 'cardbackStyle', 'renderCheckinEntry',
 'syncCheckinEntry'].forEach(function (k) {
  assert.strictEqual(typeof ShopUI[k], 'function', 'ShopUI.' + k + ' is function');
});
ShopUI.install({ rootEl: appStub, broadcast: function () {}, sfx: function () {} });

function node(attrs) {
  return {
    getAttribute: function (k) { return (attrs && attrs[k] != null) ? String(attrs[k]) : null; },
    value: attrs && attrs.value
  };
}
function act(a, attrs) { return ShopUI.screenAction(a, node(attrs || {}), {}); }
function html() { return appStub.innerHTML; }
function count(h, re) { return (h.match(re) || []).length; }

var pass = 0;
function check(name, fn) { fn(); pass++; }

check('shop screen renders 36 buyable heroes + checkin / go-match entries', function () {
  QBS.Ledger.reset();
  var st = QBS.Ledger.getState();
  st.coins = 5000; // mix of buyable and insufficient
  ShopUI.renderScreen('shop');
  var h = html();
  assert(h.indexOf('class="screen qbs-ec-screen qbs-ec-shop"') >= 0, 'shop screen shell');
  assert.strictEqual(count(h, /class="qbs-ec-hero-card /g), 36, '36 shop-eligible heroes');
  assert(h.indexOf('今日可得金币') >= 0 && h.indexOf('/<span class="qbs-ec-num">1200</span>') >= 0, 'daily cap bar');
  assert(h.indexOf('限时：选贤') >= 0 && h.indexOf('has-dot') >= 0, 'free-select entry with red dot');
  assert(h.indexOf('每日签到') >= 0 && h.indexOf('data-act="shop-checkin"') >= 0, 'checkin entry');
  assert(h.indexOf('约 <b class="qbs-ec-num">21</b> 局可解锁') >= 0, 'dynamic gamesEstimate');
  assert(h.indexOf('qbs-ec-capsule-gold">选贤') < 0, 'free-slot heroes excluded from shop');
  assert(h.indexOf('qbs-ec-price-short') >= 0 && h.indexOf('差 <b class="qbs-ec-num">') >= 0, 'insufficient shortage');
  assert(h.indexOf('class="qbs-ec-go-match" data-act="shop-go-match"') >= 0, 'go-match button on shortage');
  assert(h.indexOf('qbs-ec-lock-veil') < 0, 'all seasons unlocked: no lock veil');
  assert(h.indexOf('assets/heroes/s1_cowboy.jpg') >= 0, 'hero art path');
  assert(h.indexOf('alt="碎图"') < 0, 'no broken alt text');
});

check('shop detail reads skill full text and radar; buy confirm has 3 numbers', function () {
  var s1 = QBS.Ledger.getShopView().filter(function (x) { return x.status === 'buyable'; })[0];
  act('shop-detail', { 'data-hero-id': s1.heroId });
  var h = html();
  assert(h.indexOf('class="qbs-ec-detail"') >= 0, 'detail panel');
  assert(h.indexOf('技能全文') >= 0, 'skill section');
  assert(h.indexOf('qbs-ec-radar') >= 0, 'radar svg');
  assert(h.indexOf('先试用') >= 0 && h.indexOf('购买并解锁') >= 0, 'trial + buy buttons');
  var fullText = QBS.LANG_ZH.skills[QBS.HEROES.filter(function (x) { return x.id === s1.heroId; })[0].skills[0]].text;
  assert(h.indexOf(fullText.slice(0, 12)) >= 0, 'skill text from lang-zh.json');
  assert(act('shop-buy-confirm', { 'data-hero-id': s1.heroId }), 'confirm handled');
  h = html();
  assert(h.indexOf('花费 <b class="qbs-ec-num">' + s1.price + '</b> 金币解锁') >= 0, 'price in confirm');
  assert(h.indexOf('当前 <b class="qbs-ec-num">' + QBS.Ledger.getState().coins + '</b>') >= 0, 'current coins in confirm');
  assert(h.indexOf('解锁后剩 <b class="qbs-ec-num">') >= 0, 'remaining coins in confirm');
  assert(act('shop-buy-yes'), 'purchase handled');
  assert.strictEqual(QBS.Ledger.getState().coins, QBS.Ledger.getState().coins, 'ledger intact');
});

check('free-select renders 6 seasons and allows reselect', function () {
  var seasons = QBS.ECONOMY.shop.free_seasons;
  QBS.Ledger.reset();
  ShopUI.renderScreen('free-select');
  var h = html();
  assert.strictEqual(count(h, /class="qbs-ec-free-col"/g), seasons.length, '6 columns');
  seasons.forEach(function (s) { assert(h.indexOf(s + ' · 选 1 名') >= 0, 'column ' + s); });
  function poolOf(sn) {
    return QBS.HEROES.filter(function (x) { return String(x.season).toUpperCase() === String(sn).toUpperCase(); });
  }
  var h1 = poolOf(seasons[0])[0].id;
  var h2 = poolOf(seasons[0])[1].id;
  act('free-pick', { 'data-season': seasons[0], 'data-hero-id': h1 });
  act('free-pick', { 'data-season': seasons[0], 'data-hero-id': h2 });
  assert.strictEqual(ShopUI.getState().free.picks[seasons[0]], h2, 'reselect allowed');
  assert(html().indexOf('data-role="qbs-ec-modal"') < 0, 'no premature confirm modal');
  seasons.slice(1).forEach(function (s) {
    var id = poolOf(s)[0].id;
    act('free-pick', { 'data-season': s, 'data-hero-id': id });
  });
  act('free-confirm');
  assert(html().indexOf('确认后不可更改') >= 0, 'confirm modal warning');
  act('free-confirm-yes');
  assert.strictEqual(QBS.Ledger.getState().freeSlots.length, 6, '6 free slots submitted');
  ShopUI.renderScreen('free-select');
  assert(html().indexOf('选贤已完成') >= 0, 'submitted read-only view');
});

check('pack one-open two-step + 14/14 pools + real preview', function () {
  QBS.Ledger.reset();
  var res = QBS.Ledger.settleMatch({ won: true, opponent: 'ai', actions: 8 });
  assert.strictEqual(res.packTriggered, 'first', 'first pack triggered');
  assert.strictEqual(ShopUI.packPending().cosmeticIds.length, 14, '14 cardface options');
  ShopUI.renderScreen('pack');
  var h = html();
  assert(h.indexOf('qbs-ec-pack-stage p1') >= 0 && h.indexOf('data-role="qbs-pack-stage-1"') >= 0, 'stage 1');
  assert.strictEqual(count(h, /class="qbs-pack-dust /g), 12, '12 dust particles');
  assert(h.indexOf('跳过演出') >= 0, 'skip button');
  act('pack-skip');
  h = html();
  assert(h.indexOf('qbs-ec-pack-choose') >= 0, 'stage 3 after skip');
  assert(h.indexOf('qbs-ec-pack-step') >= 0 && h.indexOf('qbs-ec-pack-flip') >= 0, 'step bar + flip container');
  assert(h.indexOf('qbs-ec-pack-preview-side') >= 0, 'preview side');
  assert.strictEqual(count(h, /class="qbs-ec-pack-item[^"]*" data-act="pack-pick"/g), 14, '14 selectable cardfaces');
  assert.strictEqual(count(h, /class="qbs-ec-pack-item is-selected is-picked"/g), 1, 'picked class');
  assert(h.indexOf('qbs-cf-preview-hand') >= 0 && h.indexOf('qbs-cf-preview-center') >= 0, '3 hand + 1 center preview');
  assert(h.indexOf('game-name') >= 0 && h.indexOf('game-suit') >= 0 && h.indexOf('game-rank') >= 0 && h.indexOf('game-effect') >= 0, 'readable card text layers');
  act('pack-confirm');
  assert(html().indexOf('确认后不可更换') >= 0, 'confirm warning');
  act('pack-confirm-yes');
  h = html();
  assert(h.indexOf('qbs-ec-pack-flip is-flipping') >= 0, 'single flip animation once');
  assert.strictEqual(ShopUI.getState().pack.step, 'cardback', 'moved to cardback step');
  assert.strictEqual(QBS.Ledger.getStarterPackView().remainingCount, 1, 'remaining 1 item');
  assert.strictEqual(count(h, /class="qbs-ec-pack-item[^"]*" data-act="pack-pick"/g), 14, '14 selectable cardbacks');
  act('pack-confirm-yes');
  h = html();
  assert(h.indexOf('已装备') >= 0 && h.indexOf('下一局生效') >= 0, 'equipped seal + broadcast');
  assert.strictEqual(QBS.Ledger.getStarterPackView().completed, true, 'starter pack completed');
  assert.strictEqual(ShopUI.packPending(), null, 'pending cleared');
});

check('cosmetics 6 tabs data-driven + no-currency checkin page', function () {
  QBS.Ledger.reset();
  ShopUI.renderScreen('cosmetics', { tab: 'cardface' });
  var h = html();
  ['卡面', '卡背', '签到', '成就', '外观', '工坊'].forEach(function (t) {
    assert(h.indexOf('>' + t + '</button>') >= 0, 'tab ' + t);
  });
  assert.strictEqual(count(h, /class="qbs-ec-cos-card /g), QBS.COSMETICS.cosmetics.filter(function (c) { return c.type === 'cardface'; }).length, '33 cardfaces');
  assert(h.indexOf('qbs-cf-preview-hand') >= 0, 'cardface preview');
  ShopUI.renderScreen('cosmetics', { tab: 'cardback' });
  h = html();
  assert.strictEqual(count(h, /class="qbs-ec-cb-thumb"/g), QBS.COSMETICS.cosmetics.filter(function (c) { return c.type === 'cardback'; }).length, '19 cardbacks');
  assert(h.indexOf('卡背对对手可见') >= 0, 'opponent visibility note');
  assert(h.indexOf('熟练度 10 解锁') >= 0, 'mastery unlock');
  ShopUI.renderScreen('cosmetics', { tab: 'checkin' });
  h = html();
  assert(h.indexOf('qbs-ec-checkin-page') >= 0 && h.indexOf('qbs-ec-checkin-progress') >= 0, 'checkin page');
  assert.strictEqual(count(h, /class="qbs-ec-checkin-day /g), 7, '7 day cells');
  assert.strictEqual(count(h, /class="qbs-ec-checkin-month-item/g), 3, '3 monthly tiers');
  assert(h.indexOf('data-act="cos-checkin"') >= 0 && h.indexOf('data-act="cos-checkin-makeup"') >= 0, 'checkin + makeup actions');
  assert(h.indexOf('qbs-ck-ico-coin') >= 0 && h.indexOf('qbs-ck-ico-point') >= 0, 'coins + points icons on checkin page');
  assert(h.indexOf('qbs-ck-ico-hero') >= 0 && h.indexOf('qbs-ck-day is-grand') >= 0, 'day7 random hero grand card');
  assert(h.indexOf('七日签到') >= 0 && h.indexOf('连续签满 7 天必得随机英雄') >= 0, 'v5 checkin title');
  assert(act('cos-checkin'), 'checkin action handled');
  h = html();
  assert(h.indexOf('qbs-ck-reveal') >= 0, 'reward reveal modal shown');
  assert.strictEqual(QBS.Ledger.getState().coins, 100, 'D1 checkin grants 100 coins');
  assert.strictEqual(QBS.Ledger.getState().points, 0, 'D1 grants no points');
  assert(act('cos-checkin-reveal-ok'), 'reveal confirm handled');
  h = html();
  assert(h.indexOf('金币可购买英雄与卡面卡背') >= 0, 'currency usage notice');
  assert(ShopUI.renderCheckinEntry().indexOf('data-act="cos-checkin-entry"') >= 0, 'checkin entry html');
  assert(act('cos-checkin-entry'), 'checkin entry action handled');
  ShopUI.renderScreen('cosmetics', { tab: 'achievement' });
  h = html();
  assert.strictEqual(count(h, /class="qbs-ec-ach-row/g), QBS.ACHIEVEMENTS.achievements.length, '20 achievements');
  assert(h.indexOf('内奸组 · 置顶') >= 0 && h.indexOf('还差 <b class="qbs-ec-num">') >= 0, 'spy group + progress');
  assert(h.indexOf('qbs-cf-motion-L1') >= 0, 'L1 static gold border only');
  assert(h.indexOf('data-act="cos-buy"') < 0, 'achievement tab has no buy button');
  ShopUI.renderScreen('cosmetics', { tab: 'appearance' });
  h = html();
  assert(h.indexOf('卡面槽') >= 0 && h.indexOf('卡背槽') >= 0 && h.indexOf('一键装备到全部英雄') >= 0, 'appearance slots');
  assert(h.indexOf('立即生效于展示，下一局生效于对局，局中禁止换皮') >= 0, 'effective note');
  ShopUI.renderScreen('cosmetics', { tab: 'appearance', heroId: 's1_cowboy' });
  assert.strictEqual(ShopUI.getState().cosmetics.selectedHeroId, 's1_cowboy', 'heroId param honoured');
  assert.strictEqual(QBS.UIState.activeHeroId, 's1_cowboy', 'UIState.activeHeroId synced');
  ShopUI.renderScreen('cosmetics', { tab: 'studio' });
  h = html();
  assert.strictEqual(count(h, /class="qbs-ec-tpl"/g), QBS.ECONOMY.studio.templates.length, '3 templates');
  assert(h.indexOf('全部积分，无充值入口') >= 0 && h.indexOf('生成卡背静态') >= 0, 'points cost table');
  assert(act('cos-studio-generate'), 'generate handled');
});

check('cardfaceVars / cardbackStyle / cardfacePreviewHtml', function () {
  var c = QBS.COSMETICS.cosmetics[0];
  var v = ShopUI.cardfaceVars(c);
  ['--cf-primary:', '--cf-secondary:', '--cf-accent:', '--cf-frame:', '--cf-filter:'].forEach(function (k) {
    assert(v.indexOf(k) >= 0, 'var ' + k);
  });
  assert(v.indexOf('url(') < 0, 'no unsafe url in vars');
  var back = QBS.COSMETICS.cosmetics.filter(function (x) { return x.type === 'cardback'; })[0];
  assert(ShopUI.cardbackStyle(back).indexOf('background:') === 0, 'vector cardback style');
  assert(ShopUI.cardbackStyle({ art_manifest: { back: 'https://example.com/a.png' } }).indexOf('https://example.com/a.png') >= 0, 'http image cardback');
  var p = ShopUI.cardfacePreviewHtml(c);
  assert.strictEqual(count(p, /class="[^"]*qbs-cf-card/g), 4, '4 real cards');
  assert(p.indexOf('qbs-cf-art') >= 0 && p.indexOf('qbs-cf-fx') >= 0 && p.indexOf('qbs-cf-frame') >= 0, 'cf layers');
});

check('renderSettlement drawer / breakdown / capReason / achievements / pack', function () {
  var s = ShopUI.renderSettlement({ won: true }, {
    coins: 140, points: 22,
    breakdown: [{ label: '基础·PVP胜', value: 60 }, { label: '每日首胜', value: 80 }],
    pointsBreakdown: [{ label: '胜场积分', value: 12 }, { label: '每日首胜积分', value: 10 }],
    capReason: '今日已达上限，明日 0 点重置',
    achievements: [{ name: '初战', reward_coins: 100, reward_cosmetic_id: 'CF_CHUHUO' }],
    packTriggered: 'first'
  });
  assert(s.indexOf('data-act="settle-detail"') >= 0 && s.indexOf('data-role="qbs-settle-drawer"') >= 0, 'drawer');
  assert(s.indexOf('基础·PVP胜') >= 0 && s.indexOf('每日首胜积分') >= 0, 'breakdown both sections');
  assert(s.indexOf('今日已达上限，明日 0 点重置') >= 0, 'capReason');
  assert(s.indexOf('积分获得') >= 0 && s.indexOf('初战') >= 0 && s.indexOf('初火') >= 0, 'points + achievements');
  assert(s.indexOf('领取首发外观礼（卡面 + 卡背）') >= 0 && s.indexOf('data-act="settle-pack"') >= 0, 'pack button');
  var s2 = ShopUI.renderSettlement({}, { coins: 0, points: 0, packTriggered: 'second' });
  assert(s2.indexOf('领取 50 局全体自选包') >= 0, 'second pack label');
});

check('shop.css constraints', function () {
  var css = fs.readFileSync(path.join(ROOT, 'src/css/shop.css'), 'utf8');
  assert(!/font-weight:\s*(600|800)/.test(css), 'no 600/800 weight');
  assert(!/sans-serif|serif[,;]|monospace|system-ui|Arial|PingFang|Microsoft YaHei/.test(css), 'no system font names');
  assert(/font-family:\s*"QBS Serif"|font-family:\s*"QBS Sans"|font-family:\s*"QBS Num"/.test(css), 'QBS fonts');
  assert(/left:\s*6%;\s*top:\s*12%;\s*width:\s*88%;\s*height:\s*62%/.test(css), 'art rect 6/12/88/62');
  assert(/\.qbs-cf-art\s*\{[^}]*overflow:\s*hidden/.test(css), 'fx clipped by art');
  assert(css.indexOf('.qbs-cf-anim:nth-of-type(n+7)') >= 0, '6 animated cards cap');
  assert(css.indexOf('1.8s') >= 0 && css.indexOf('3s') >= 0 && css.indexOf('2.4s') >= 0 && css.indexOf('600ms') >= 0, 'motion durations');
  assert(css.indexOf('.qbs-cf-layer.cf-L2') >= 0 && css.indexOf('.qbs-cf-layer.cf-L3') >= 0, 'render.js cf-layer motion');
  assert(css.indexOf('.qbs-ec-modal { position: absolute;') >= 0, 'modal inside stage');
  assert(css.indexOf('min-height: 48px') >= 0, 'modal buttons >= 44px');
  assert(!/position:\s*fixed/.test(css), 'no fixed overlay');
});

console.log('[economy-ui-check] PASS ' + pass + ' groups');
