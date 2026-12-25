#!/usr/bin/env node
'use strict';
// 校验《七步杀》金币/成就/卡面/英雄定价四份配置的全部硬约束。
// 用法：node tests/data-economy-check.js

const fs = require('fs');
const path = require('path');

const ROOT = path.resolve(__dirname, '..');
const SRC = path.join(ROOT, 'src');
const DATA = path.join(SRC, 'js', 'data');

let PASS = 0;
let FAIL = 0;
let upgradedFaces = 0;

function ok(cond, label) {
  if (cond) { PASS++; }
  else { FAIL++; console.log('FAIL: ' + label); }
}
function eq(actual, expected, label) {
  ok(JSON.stringify(actual) === JSON.stringify(expected),
    label + ' (actual=' + JSON.stringify(actual) + ', expected=' + JSON.stringify(expected) + ')');
}
function readJson(rel) {
  return JSON.parse(fs.readFileSync(path.join(ROOT, rel), 'utf8'));
}
function deepEqual(a, b) {
  if (a === b) return true;
  if (typeof a !== typeof b || a === null || b === null) return false;
  if (Array.isArray(a) !== Array.isArray(b)) return false;
  if (Array.isArray(a)) return a.length === b.length && a.every((v, i) => deepEqual(v, b[i]));
  if (typeof a === 'object') {
    const ka = Object.keys(a), kb = Object.keys(b);
    return ka.length === kb.length && ka.every(k => Object.prototype.hasOwnProperty.call(b, k) && deepEqual(a[k], b[k]));
  }
  return false;
}

const ART_RECT = { x: 0.06, y: 0.12, w: 0.88, h: 0.62 };
const CATEGORIES = ['strike', 'dodge', 'potion', 'trick_normal', 'trick_delay', 'weapon', 'armor', 'mount'];
const CATEGORY_ART = {
  strike: 'assets/cards/art/cardbase-strike.jpg',
  dodge: 'assets/cards/art/cardbase-dodge.jpg',
  potion: 'assets/cards/art/cardbase-heal.jpg',
  trick_normal: 'assets/cards/art/cardbase-duel.jpg',
  trick_delay: 'assets/cards/art/cardbase-starfall.jpg',
  weapon: 'assets/cards/art/cardbase-revolver.jpg',
  armor: 'assets/cards/art/cardbase-iron_armor.jpg',
  mount: 'assets/cards/art/cardbase-iron_horse.jpg',
};
const FREE_SEASONS = ['S1', 'S2', 'S3', 'S5', 'S6', 'S7'];
const ACH_COINS = { bronze: 100, silver: 200, gold: 400, legend: 800 };
const PRICE_BY_TIER = { normal: 1800, elite: 3200, legend: 6800 };
const PRICE_TIER_BY_VALUE = { 1800: 'normal', 3200: 'elite', 6800: 'legend' };
const VALID_CONDITIONS = new Set([
  'TOTAL_GAMES', 'TOTAL_WINS', 'WINS_BY_IDENTITY', 'WIN_STREAK',
  'DAMAGE_IN_TURN', 'CARDS_PLAYED_IN_GAME', 'GAMES_WITHOUT_DAMAGE',
  'HEROES_OWNED', 'SEASON_FULL_WIN', 'CARD_USED_COUNT',
]);
const PROGRESS_KEY = {
  TOTAL_GAMES: 'total_games', TOTAL_WINS: 'total_wins', WINS_BY_IDENTITY: 'wins_by_identity',
  WIN_STREAK: 'max_win_streak', DAMAGE_IN_TURN: 'max_damage_in_turn',
  CARDS_PLAYED_IN_GAME: 'max_cards_played_in_game', GAMES_WITHOUT_DAMAGE: 'games_without_damage',
  HEROES_OWNED: 'heroes_owned', SEASON_FULL_WIN: 'season_full_win',
  CARD_USED_COUNT: 'card_used_count',
};
const ACH_NAMES = [
  '初战', '首胜', '百战', '五连', '余烬', '百胜', '忠誓', '逆火', '王座', '缄默', '倾覆',
  '独行者', '千战', '不落', '未触', '藏家', '赛季专精', '独行之王', '万战', '全知',
];
const FACE_NAMES = [
  '初火', '首开', '百战纹', '连锋', '余烬', '百胜印', '守誓', '逆火', '王座', '缄默', '倾覆',
  '独行', '千战碑', '不落', '未触', '藏家', '独行之王', '万战', '全知',
];
const FORBIDDEN_KEYS = [
  'recharge', 'topup', 'top_up', 'iap', 'in_app', 'payment', 'paid',
  'signin', 'sign_in', 'check_in', 'advert', 'ad_reward',
  'share_reward', 'tutorial', 'daily_task', 'weekly_task', 'mission',
  'season_settlement', 'season_reward', 'gift_pack', 'bundle', 'coins_from_',
];
const ALLOWED_CHECKIN_KEYS = new Set(['checkin', 'checkin_eligible']);
const VALID_CHANNELS = new Set(['starter', 'shop', 'checkin', 'achievement', 'mastery', 'event']);

// 1) 四份 JSON 可解析
let economy, achievements, cosmetics, heroPricing;
try {
  economy = readJson('src/js/data/economy.json'); ok(true, 'economy.json 可解析');
} catch (e) { ok(false, 'economy.json 可解析: ' + e.message); }
try {
  achievements = readJson('src/js/data/achievement.json'); ok(true, 'achievement.json 可解析');
} catch (e) { ok(false, 'achievement.json 可解析: ' + e.message); }
try {
  cosmetics = readJson('src/js/data/cosmetic.json'); ok(true, 'cosmetic.json 可解析');
} catch (e) { ok(false, 'cosmetic.json 可解析: ' + e.message); }
try {
  heroPricing = readJson('src/js/data/hero-pricing.json'); ok(true, 'hero-pricing.json 可解析');
} catch (e) { ok(false, 'hero-pricing.json 可解析: ' + e.message); }

if ([economy, achievements, cosmetics, heroPricing].some(v => !v)) {
  console.log('SUMMARY: PASS=' + PASS + ' FAIL=' + FAIL);
  console.log('RESULT: FAIL');
  process.exit(1);
}

// 2) economy.json 数值逐项匹配规格
ok(economy.version === '2.0', 'economy.version');
eq(economy.source, 'docs/七步杀-金币商城与卡面体系提示词.md', 'economy.source');
eq(economy.currency.coins, { only_from_matches: true, recharge: false }, 'currency.coins');
eq(economy.currency.points, {
  only_from_matches: true, recharge: false,
  per_match: { win: 12, lose: 6, first_win_bonus: 10 },
  daily_cap: 120,
}, 'currency.points');
eq(economy.match.base, {
  pvp_win: 60, pvp_win_after_daily5: 20, pvp_loss: 25, ai_normal: 20,
  ai_hard: 45, ai_daily_counted_games: 3,
}, 'match.base');
eq(economy.match.identity_bonus, {
  renegade_win: 30, lord_win: 20, loyalist_win: 15, rebel_win: 15,
}, 'match.identity_bonus');
eq(economy.match.duration_bonus, { min_ms: 720000, coins: 10 }, 'match.duration_bonus');
eq(economy.match.lose_streak, { start_at: 2, step: 10, cap: 30 }, 'match.lose_streak');
eq(economy.match.first_win_daily, 80, 'match.first_win_daily');
eq(economy.match.soft_cap, 180, 'match.soft_cap');
eq(economy.match.daily_cap, 1200, 'match.daily_cap');
eq(economy.match.afk_min_actions, 3, 'match.afk_min_actions');
eq(economy.match.surrender_half_after, 3, 'match.surrender_half_after');
eq(economy.shop, {
  avg_win_coins: 85,
  tiers: { normal: 1800, elite: 3200, legend: 6800 },
  free_seasons: FREE_SEASONS,
}, 'shop');
eq(economy.cosmetics, {
  common_price: 600, fine_price: 1500, art_rect: ART_RECT,
}, 'cosmetics');
eq(economy.pack, {
  first_match: true, second_at_games: 50, pending_days: 7, remind_before_days: 3,
  first_pool_tiers: ['common', 'fine'], second_pool_max_tier: 'epic',
}, 'pack');
eq(economy.achievement_coins, ACH_COINS, 'achievement_coins');
eq(economy.studio.endpoint, '', 'studio.endpoint');
eq(economy.studio.timeout_ms, 20000, 'studio.timeout_ms');
eq(economy.studio.cost_points, {
  cardback_static: 60, cardface_static: 80, motion_rare: 150, motion_epic: 300,
}, 'studio.cost_points');
eq(economy.studio.blocked_keywords, ['充值', '色情', '暴力血腥', '他人肖像', '政治敏感'], 'studio.blocked_keywords');
eq(economy.studio.templates.map(t => t.id), ['tpl_gem', 'tpl_season', 'tpl_bronze'], 'studio.templates');
ok(economy.studio.mode === 'online_ai' && economy.studio.cost_currency === 'points',
  '卡背立绘走积分在线 AI 生图');

// 2b) 首发外观礼一次开包两步 + 签到无货币配置
eq(economy.starter_pack, {
  one_pack_two_steps: true, cardface_count: 1, cardback_count: 1,
  pending_days: 7, remind_before_days: 3, eligible_tiers: ['common', 'fine'],
}, 'starter_pack 一次开包两步');
ok(economy.checkin && economy.checkin.cycle_days === 7, '签到七日循环');
eq(economy.checkin.daily.map(d => d.day), [1, 2, 3, 4, 5, 6, 7], '签到 D1..D7');
eq(economy.checkin.daily[2].reward_type, 'cosmetic', 'D3 外观奖励');
eq(economy.checkin.daily[2].cosmetic_type, 'cardback', 'D3 素面卡背');
eq(economy.checkin.daily[4].reward_type, 'cosmetic', 'D5 外观奖励');
eq(economy.checkin.daily[4].cosmetic_type, 'cardface', 'D5 素面卡面');
eq(economy.checkin.monthly.map(m => m.days), [10, 20, 28], '月度累计 10/20/28 天');
eq(economy.checkin.monthly[1].reward_type, 'cosmetic_choice', '月度 20 天精制自选');
eq(economy.checkin.monthly[2].avatar_frame_id, 'AF_DILIGENT', '28 天头像框勤勉');
eq(economy.checkin.makeup_max_per_week, 2, '每周补签上限 2 次');
eq(economy.checkin.makeup_free, true, '补签不消耗货币');
function scanNoCurrency(obj, label) {
  if (Array.isArray(obj)) { obj.forEach((v, i) => scanNoCurrency(v, label + '[' + i + ']')); return; }
  if (!obj || typeof obj !== 'object') return;
  for (const k of Object.keys(obj)) {
    ok(k !== 'coins' && k !== 'points', '签到奖励表无 coins/points 字段: ' + label + '.' + k);
    scanNoCurrency(obj[k], label + '.' + k);
  }
}
scanNoCurrency(economy.checkin, 'economy.checkin');

// 3) 任何充值/任务/教学/广告/分享/赛季结算产币字段均禁止（签到为非货币外观渠道，例外放行）
function scanForbidden(obj, label) {
  if (Array.isArray(obj)) { obj.forEach((v, i) => scanForbidden(v, label + '[' + i + ']')); return; }
  if (!obj || typeof obj !== 'object') return;
  for (const k of Object.keys(obj)) {
    const kl = k.toLowerCase();
    const path = label + '.' + k;
    if (kl === 'recharge') {
      ok(obj[k] === false, 'recharge 必须为 false: ' + path);
    } else if (!ALLOWED_CHECKIN_KEYS.has(kl)) {
      ok(!FORBIDDEN_KEYS.some(bad => kl.includes(bad)), '无禁止的产币/付费字段: ' + path);
    }
    scanForbidden(obj[k], path);
  }
}
scanForbidden(economy, 'economy');
scanForbidden(achievements, 'achievement');
scanForbidden(cosmetics, 'cosmetic');
scanForbidden(heroPricing, 'hero-pricing');

// 4) achievement.json
const achs = achievements.achievements;
eq(achievements.version, '2.0', 'achievement.version');
eq(achs.length, 20, '成就条目数');
eq(achs.map(a => a.name), ACH_NAMES, '成就名称严格对齐 V2 §5.1');
const allCosmetics = cosmetics.cosmetics;
const cosmeticById = new Map(allCosmetics.map(c => [c.cosmetic_id, c]));
const templates = cosmetics.achievement_templates || {};
const renegadeIds = [];
const rewardIds = new Set();
for (const a of achs) {
  const id = a.achievement_id;
  ok(VALID_CONDITIONS.has(a.condition && a.condition.type), '合法 condition.type: ' + id);
  eq(a.progress_key, PROGRESS_KEY[a.condition.type], 'progress_key 匹配: ' + id);
  ok(!String(a.progress_key).includes('.'), 'progress_key 不含点号: ' + id);
  ok(a.condition.threshold > 0, 'condition.threshold > 0: ' + id);
  eq(a.reward_coins, ACH_COINS[a.tier], 'reward_coins 与档位一致: ' + id);
  ok(a.group === 'general' || a.group === 'renegade', 'group 合法: ' + id);
  if (a.group === 'renegade') renegadeIds.push(id);
  const rid = a.reward_cosmetic_id;
  rewardIds.add(rid);
  if (templates[rid]) {
    const tpl = templates[rid];
    ok(tpl.achievement_id === id, '成就模板指向本成就: ' + rid);
    eq((tpl.variants || []).map(v => v.season), FREE_SEASONS, '专精模板落地 6 个赛季条目');
    ok(tpl.variants.every(v => v.name === '专精·' + v.season), '专精模板动态命名');
  } else {
    const c = cosmeticById.get(rid);
    ok(!!c, 'reward_cosmetic_id 存在于 cosmetic.json: ' + rid);
    if (c) {
      ok(c.type === 'cardface' && c.source === 'achievement' && c.price_coins === null,
        '成就奖励为成就限定卡面: ' + rid);
      ok(c.unlock_rule && c.unlock_rule.type === 'achievement' && c.unlock_rule.achievement_id === id,
        '成就与卡面 unlock_rule 一一对应: ' + rid);
    }
  }
}
eq(renegadeIds, ['ACH_LONE_WALKER', 'ACH_LONE_KING'], '内奸组恰好两条');
eq(rewardIds.size, 20, '20 条成就 ↔ 20 个唯一奖励卡面/模板');
ok(templates['CF_ZHUANJING_{season}'] !== undefined, '专精使用 CF_ZHUANJING_{season} 模板');

// 5) cosmetic.json
eq(cosmetics.version, '2.0', 'cosmetic.version');
eq(cosmetics.art_rect, ART_RECT, 'cosmetic.art_rect');
eq(cosmetics.categories, CATEGORIES, 'cosmetic.categories');
eq(Object.keys(cosmetics.category_art), CATEGORIES, 'category_art 8 品类');
for (const cat of CATEGORIES) {
  const rel = cosmetics.category_art[cat];
  eq(rel, CATEGORY_ART[cat], 'category_art.' + cat);
  ok(fs.existsSync(path.join(SRC, rel)), 'category_art 文件真实存在: ' + rel);
}
const cardfaces = allCosmetics.filter(c => c.type === 'cardface');
const cardbacks = allCosmetics.filter(c => c.type === 'cardback');
eq(allCosmetics.length, 52, 'cosmetics 总条目数（33 卡面 + 19 卡背）');
eq(cardfaces.length, 33, 'cardface 总数');
eq(cardbacks.length, 19, 'cardback 总数');
const tierCount = t => cardfaces.filter(c => c.tier === t).length;
eq([tierCount('common'), tierCount('fine'), tierCount('rare'), tierCount('epic'), tierCount('legend')],
  [8, 6, 10, 6, 3], 'cardface 分级 8/6/10/6/3');
const backTierCount = t => cardbacks.filter(c => c.tier === t).length;
eq(['common', 'fine', 'rare', 'epic', 'legend'].map(backTierCount),
  [8, 6, 4, 0, 1], 'cardback 分级 8/6/4/0/1');
eq(cardfaces.filter(c => c.starter_eligible).length, 14, '首发礼卡面池 14 套');
eq(cardbacks.filter(c => c.starter_eligible).length, 14, '首发礼卡背池 14 套');
eq(cardbacks.filter(c => c.source === 'shop' && ['common', 'fine'].includes(c.tier)).length,
  14, '首发礼卡背 common+fine = 14');
eq(cardfaces.filter(c => c.source === 'shop' && ['common', 'fine'].includes(c.tier)).length,
  14, '首局自选卡面 common+fine = 14');
for (const id of ['CB_PLAIN_GREEN', 'CB_PLAIN_INK', 'CB_LEGEND_SEVEN']) {
  ok(cosmeticById.has(id), '新增卡背 ID 已落地: ' + id);
}
eq(cosmetics.avatar_frames.map(f => f.avatar_frame_id), ['AF_DILIGENT'], '头像框勤勉');
eq(cardfaces.map(c => c.name).filter(n => FACE_NAMES.includes(n)).length,
  19, '19 条固定成就卡面名称严格对齐 V2 §5.1');
for (const n of FACE_NAMES) {
  ok(cardfaces.some(c => c.name === n), '成就卡面名称存在: ' + n);
}

const MOTION_BY_TIER = {
  common: ['L0', 'L1'], fine: ['L0', 'L1'], rare: ['L2'], epic: ['L3'], legend: ['L4', 'L5'],
};
let coinsBuyMotion = 0;
for (const c of allCosmetics) {
  const id = c.cosmetic_id;
  ok(['common', 'fine', 'rare', 'epic', 'legend'].includes(c.tier), '合法 tier: ' + id);
  ok(['shop', 'achievement', 'mastery'].includes(c.source), '合法 source: ' + id);
  if (['rare', 'epic', 'legend'].includes(c.tier)) {
    const violation = c.source === 'shop' || c.price_coins !== null;
    ok(!violation, '金币不得购买高稀有/动效外观: ' + id);
    if (violation) coinsBuyMotion++;
  }
  if (c.source === 'shop') {
    ok(['common', 'fine'].includes(c.tier), '商城仅售静态外观: ' + id);
    eq(c.price_coins, c.tier === 'common' ? 600 : 1500, '商城价格: ' + id);
  } else {
    ok(c.price_coins === null, '非商城外观 price_coins 为 null: ' + id);
    ok(c.unlock_rule && ['achievement', 'mastery'].includes(c.unlock_rule.type),
      '非商城外观有合法 unlock_rule: ' + id);
  }
  const allowed = c.type === 'cardback' && c.tier === 'rare' ? ['L1', 'L2'] : MOTION_BY_TIER[c.tier];
  ok(allowed.includes(c.motion_level), 'tier/motion_level 强校验: ' + id);
  eq(c.art_rect, ART_RECT, 'art_rect 一致: ' + id);
  ok(c.palette && ['primary', 'secondary', 'frame', 'accent'].every(k => c.palette[k]),
    'palette 完整: ' + id);
  ok(typeof c.frame_style === 'string' && c.frame_style.length > 0, 'frame_style 存在: ' + id);
  // §8 渠道唯一性字段
  ok(VALID_CHANNELS.has(c.primary_channel), '合法 primary_channel: ' + id);
  ok(c.secondary_channel === null || VALID_CHANNELS.has(c.secondary_channel), '合法 secondary_channel: ' + id);
  ok(typeof c.starter_eligible === 'boolean', 'starter_eligible 为布尔: ' + id);
  ok(typeof c.checkin_eligible === 'boolean', 'checkin_eligible 为布尔: ' + id);
  ok('achievement_id' in c, 'achievement_id 字段存在: ' + id);
  ok('secondary_price_coins' in c, 'secondary_price_coins 字段存在: ' + id);
  if (c.primary_channel === 'achievement' || c.primary_channel === 'mastery') {
    ok(c.starter_eligible === false && c.checkin_eligible === false && c.secondary_channel === null,
      '成就/熟练度专属不得进首发礼/签到/补充渠道: ' + id);
  }
  if (c.checkin_eligible) {
    ok(!['rare', 'epic', 'legend'].includes(c.tier), '签到池禁止高稀有: ' + id);
  }
  if (c.type === 'cardface') {
    const am = c.art_manifest;
    ok(!!am, 'art_manifest 存在: ' + id);
    eq(Object.keys(am).filter(k => CATEGORIES.includes(k)).sort(), CATEGORIES.slice().sort(),
      'art_manifest 8 品类: ' + id);
    const paths = CATEGORIES.map(cat => am[cat]);
    const allNew = paths.every(rel => rel.indexOf('assets/cardfaces/') === 0);
    const allOld = CATEGORIES.every((cat, i) => paths[i] === CATEGORY_ART[cat]);
    // 新美术三态：①素纹·赤 8 品类各一张独立主体图；②其余 13 套普通/精制 8 品类共用一个独立主体图；
    // ③未铺量卡面回退 8 品类通用底图。禁止混用形态。
    if (allNew) {
      upgradedFaces++;
      const distinct = new Set(paths).size;
      ok(distinct === 1 || distinct === 8, 'art_manifest 新插画形态一致(1 或 8 张): ' + id + ' -> ' + distinct);
      if (distinct === 8) {
        ok(paths.every(rel => /^assets\/cardfaces\/[a-z0-9_]+_([a-z_]+)\.jpg$/.test(rel)),
          'art_manifest 8 品类独立命名: ' + id);
      }
    } else {
      ok(allOld, 'art_manifest 回退通用底图一致: ' + id);
    }
    for (const rel of paths) {
      ok(fs.existsSync(path.join(SRC, rel)), 'art_manifest 路径真实存在: ' + id + '.' + rel);
    }
    eq(am.art_rect, ART_RECT, 'art_manifest.art_rect 一致: ' + id);
    eq(am.palette, c.palette, 'art_manifest.palette 一致: ' + id);
    eq(am.frame_style, c.frame_style, 'art_manifest.frame_style 一致: ' + id);
    eq(am.motion_level, c.motion_level, 'art_manifest.motion_level 一致: ' + id);
  } else {
    eq(c.art_manifest.back, 'vector:' + id, 'cardback 矢量渲染标识: ' + id);
    eq(c.art_manifest.art_rect, ART_RECT, 'cardback art_manifest.art_rect: ' + id);
  }
}
eq(upgradedFaces, 14, '14 套普通/精制卡面已落地独立新插画');
eq(coinsBuyMotion, 0, '金币买动效 0 条');
for (const c of cardbacks.filter(x => x.tier === 'rare')) {
  eq(c.unlock_rule, { type: 'mastery', level: 10 }, '稀有卡背熟练度 10 解锁: ' + c.cosmetic_id);
}
const legendL5 = cardfaces.filter(c => c.tier === 'legend' && c.motion_level === 'L5').map(c => c.name);
eq(legendL5, ['独行之王', '万战', '全知'], '3 条传说卡面 L5');

// 6) hero-pricing.json
eq(heroPricing.version, '2.0', 'hero-pricing.version');
eq(heroPricing.source, ['src/js/data/hero-meta.json', 'src/js/data/sg40-spec.json'], 'hero-pricing.source');
const heroes = heroPricing.heroes;
eq(heroes.length, 82, '英雄定价 82 条');
const heroMap = new Map(heroes.map(h => [h.hero_id, h]));
eq(heroMap.size, 82, '英雄定价无重复');
const heroMeta = readJson('src/js/data/hero-meta.json');
eq(heroMeta.heroes.length, 42, 'hero-meta 42 位赛季英雄');
for (const h of heroMeta.heroes) {
  const e = heroMap.get(h.hero_id);
  ok(!!e, 'hero-meta 英雄存在: ' + h.hero_id);
  if (!e) continue;
  eq(e.price, h.price, 'hero-meta 价格一致: ' + h.hero_id);
  eq(e.price_tier, PRICE_TIER_BY_VALUE[h.price], 'hero-meta 价格档位一致: ' + h.hero_id);
  eq(e.season, h.season, 'hero-meta season 一致: ' + h.hero_id);
}
const sgSpec = readJson('src/js/data/sg40-spec.json');
const heroesJsText = fs.readFileSync(path.join(DATA, 'heroes.js'), 'utf8');
const heroesAll = JSON.parse(heroesJsText.slice(heroesJsText.indexOf('['), heroesJsText.lastIndexOf(']') + 1));
const sgIds = Array.from(new Set(sgSpec.skills.map(s => s.hero_id))).sort();
eq(sgIds.length, 40, 'sg40-spec 40 位英雄');
const sgFromJs = heroesAll.filter(h => h.id.startsWith('sg_')).map(h => h.id).sort();
eq(sgIds, sgFromJs, 'sg40-spec 与 heroes.js 英雄 id 一致');
const sgInPricing = heroes.filter(h => h.season === 'SG40').map(h => h.hero_id).sort();
eq(sgInPricing, sgIds, 'SG40 40 位英雄全覆盖');
eq(heroes.filter(h => h.is_free_slot === true).length, 6, '选贤免费席恰好 6 位');
eq(heroes.filter(h => h.primary_channel === 'shop').length, 36, '商城可购买英雄恰好 36 名');
eq(heroes.filter(h => h.owned_at_start === true).length, 40, '开局拥有 SG40 40 位');
for (const h of heroes) {
  ok(VALID_CHANNELS.has(h.primary_channel), '英雄合法 primary_channel: ' + h.hero_id);
  ok(h.secondary_channel === null || VALID_CHANNELS.has(h.secondary_channel),
    '英雄合法 secondary_channel: ' + h.hero_id);
  if (h.season === 'SG40') {
    eq(h.price, 0, 'SG40 开局 0 价: ' + h.hero_id);
    eq(h.price_tier, 'starter', 'SG40 price_tier=starter: ' + h.hero_id);
    eq(h.owned_at_start, true, 'SG40 开局直接拥有: ' + h.hero_id);
    eq(h.primary_channel, 'starter', 'SG40 主渠道 starter: ' + h.hero_id);
    eq(h.is_free_slot, false, 'SG40 不参与选贤: ' + h.hero_id);
  } else {
    eq(h.price, PRICE_BY_TIER[h.price_tier], '英雄价格与档位一致: ' + h.hero_id);
    if (h.is_free_slot) {
      eq(h.primary_channel, 'starter', '选贤英雄主渠道 starter: ' + h.hero_id);
      eq(h.secondary_channel, 'shop', '选贤英雄补充渠道 shop: ' + h.hero_id);
      eq(h.secondary_price_coins, h.price, '选贤英雄补充价格与原价一致: ' + h.hero_id);
    } else {
      eq(h.primary_channel, 'shop', '可购英雄主渠道 shop: ' + h.hero_id);
      eq(h.secondary_channel, null, '可购英雄无补充渠道: ' + h.hero_id);
    }
  }
}
for (const h of heroMeta.heroes) {
  const e = heroMap.get(h.hero_id);
  if (e && e.is_free_slot) ok(e.price > 0, '选贤英雄保留原价用于展示: ' + h.hero_id);
}

console.log('SUMMARY: PASS=' + PASS + ' FAIL=' + FAIL);
if (FAIL > 0) {
  console.log('RESULT: FAIL');
  process.exit(1);
}
console.log('RESULT: PASS');
