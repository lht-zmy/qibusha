/*
 * Qibusha v2 - Economy Ledger (single authoritative ledger)
 * ---------------------------------------------------------------------------
 * Owns coins / points / shop heroes / cosmetics / achievements / packs / telemetry.
 * All tuning numbers come from QBS.ECONOMY, QBS.ACHIEVEMENTS, QBS.COSMETICS,
 * QBS.HERO_PRICING; no balance constants are hardcoded in this module.
 * Persistence: localStorage['qbs.ledger.v1'] as a single atomic JSON blob.
 */
(function (root, factory) {
  var ns = (typeof globalThis !== 'undefined' ? globalThis.QBS : null) || (root && root.QBS) || {};
  if (typeof globalThis !== 'undefined') globalThis.QBS = ns;
  if (root) root.QBS = ns;
  var out = ns.Ledger = ns.Ledger || {};
  if (typeof module === 'object' && module.exports) module.exports = out;
  factory(out, ns);
})(typeof globalThis !== 'undefined' ? globalThis : this, function (Ledger, QBS) {
  'use strict';

  var STORAGE_KEY = 'qbs.ledger.v1';
  var STATE_VERSION = 1;
  var TELEMETRY_LIMIT = 300;
  var DAY_MS = 86400000;
  var FREE_SLOT_COUNT = 6;
  var TIER_RANK = { common: 0, fine: 1, rare: 2, epic: 3, legend: 4 };
  var FORBIDDEN_PAID_TIERS = { rare: true, epic: true, legend: true };

  var state = null;
  var clockFn = null;

  function Q() {
    var g = (typeof globalThis !== 'undefined' ? globalThis : null);
    return (g && g.QBS) || QBS || {};
  }
  function cfg() { return Q().ECONOMY || {}; }
  function achCfg() { return Q().ACHIEVEMENTS || {}; }
  function cosCfg() { return Q().COSMETICS || {}; }
  function heroCfg() { return Q().HERO_PRICING || {}; }

  function num(v, d) {
    return (typeof v === 'number' && isFinite(v)) ? v : d;
  }
  function isObj(v) {
    return !!v && typeof v === 'object' && !Array.isArray(v);
  }
  function arr(v) {
    return Array.isArray(v) ? v.slice() : [];
  }
  function clone(o) {
    return JSON.parse(JSON.stringify(o));
  }
  function storage() {
    try {
      var g = (typeof globalThis !== 'undefined' ? globalThis : root);
      return (g && g.localStorage) || (typeof localStorage !== 'undefined' ? localStorage : null);
    } catch (e) { return null; }
  }
  function now() {
    try {
      var t = clockFn ? clockFn() : Date.now();
      return num(t, Date.now());
    } catch (e) { return Date.now(); }
  }
  function pad2(n) {
    return n < 10 ? '0' + n : '' + n;
  }
  function dateKey(ms) {
    var d = new Date(ms);
    return d.getFullYear() + '-' + pad2(d.getMonth() + 1) + '-' + pad2(d.getDate());
  }
  function sumItems(list) {
    var total = 0;
    for (var i = 0; i < list.length; i++) total += num(list[i].value, 0);
    return total;
  }
  function pushUnique(list, id) {
    if (id == null || id === '') return false;
    if (list.indexOf(id) >= 0) return false;
    list.push(id);
    return true;
  }

  function defaultDaily(date) {
    return {
      date: date, wins: 0, coinsEarned: 0, pointsEarned: 0,
      aiCounted: 0, surrenders: 0, firstWinGiven: false
    };
  }
  function startOwnedHeroes() {
    var list = allHeroes();
    var out = [];
    for (var i = 0; i < list.length; i++) {
      if (list[i].owned_at_start === true) out.push(list[i].hero_id || list[i].heroId);
    }
    return out;
  }
  function defaultCheckin() {
    return {
      lastDate: null, cycleDay: 0, weekKey: null, makeupUsed: 0,
      totalDays: 0, monthKey: null, monthDays: 0,
      monthlyClaimed: [], avatarFrames: [], pendingChoice: null
    };
  }
  function defaultStarterStep() {
    return { status: 'none', cosmeticId: null, issuedAt: null, expiresAt: null };
  }
  function defaultStarterPack() {
    return {
      triggered: false,
      cardface: defaultStarterStep(),
      cardback: defaultStarterStep(),
      heroId: 'default'
    };
  }
  function defaultState() {
    var owned = startOwnedHeroes();
    return {
      version: STATE_VERSION,
      coins: 0, points: 0,
      ownedHeroes: owned, freeSlots: [], trialUsed: {},
      mastery: {}, unlockedCosmetics: [], achievementsUnlocked: [], achievementsClaimed: [],
      equipped: { default: { cardface: null, cardback: null } },
      pendingPack: null,
      packState: { firstClaimed: false, secondClaimed: false },
      starterPack: defaultStarterPack(),
      checkin: defaultCheckin(),
      checkinTheme: 'classic', checkinThemesOwned: ['classic'],
      heroSkinOwned: [], heroSkinEquipped: {},
      matchHistory: [],
      career: { games: 0, wins: 0, damage: 0, kills: 0, rescues: 0, dodges: 0, rounds: 0, score: 0, mvp: 0, survived: 0 },
      daily: defaultDaily(dateKey(now())),
      stats: {
        total_games: 0, total_wins: 0, wins_by_identity: {},
        current_win_streak: 0, max_win_streak: 0,
        lose_streak: 0, max_damage_in_turn: 0, max_cards_played_in_game: 0,
        games_without_damage: 0, heroes_owned: owned.length,
        season_full_win: {}, card_used_count: {}, actions_per_game: []
      },
      telemetry: [],
      ledgerLog: []
    };
  }

  function normalize(raw) {
    var d = defaultState();
    if (!isObj(raw) || raw.version !== STATE_VERSION) return d;
    d.coins = num(raw.coins, 0);
    d.points = num(raw.points, 0);
    d.ownedHeroes = arr(raw.ownedHeroes);
    d.freeSlots = arr(raw.freeSlots);
    d.trialUsed = isObj(raw.trialUsed) ? clone(raw.trialUsed) : {};
    d.mastery = isObj(raw.mastery) ? clone(raw.mastery) : {};
    d.unlockedCosmetics = arr(raw.unlockedCosmetics);
    d.achievementsUnlocked = arr(raw.achievementsUnlocked);
    d.achievementsClaimed = arr(raw.achievementsClaimed);
    d.equipped = { default: { cardface: null, cardback: null } };
    if (isObj(raw.equipped)) {
      for (var k in raw.equipped) {
        if (Object.prototype.hasOwnProperty.call(raw.equipped, k) && isObj(raw.equipped[k])) {
          d.equipped[k] = {
            cardface: raw.equipped[k].cardface || null,
            cardback: raw.equipped[k].cardback || null
          };
        }
      }
    }
    d.pendingPack = isObj(raw.pendingPack) ? clone(raw.pendingPack) : null;
    d.packState = {
      firstClaimed: !!(isObj(raw.packState) && raw.packState.firstClaimed),
      secondClaimed: !!(isObj(raw.packState) && raw.packState.secondClaimed)
    };
    /* SG40 40 名开局直接拥有；旧存档补并入，不做任何「免费」标签。 */
    var starters = startOwnedHeroes();
    for (var si = 0; si < starters.length; si++) pushUnique(d.ownedHeroes, starters[si]);
    d.stats.heroes_owned = d.ownedHeroes.length;
    d.starterPack = defaultStarterPack();
    if (isObj(raw.starterPack)) {
      d.starterPack.triggered = !!raw.starterPack.triggered;
      d.starterPack.heroId = raw.starterPack.heroId || 'default';
      var steps = ['cardface', 'cardback'];
      for (var sti = 0; sti < steps.length; sti++) {
        var sp = steps[sti];
        if (isObj(raw.starterPack[sp])) {
          d.starterPack[sp] = {
            status: raw.starterPack[sp].status || 'none',
            cosmeticId: raw.starterPack[sp].cosmeticId || null,
            issuedAt: num(raw.starterPack[sp].issuedAt, null),
            expiresAt: num(raw.starterPack[sp].expiresAt, null)
          };
        }
      }
    }
    d.checkin = defaultCheckin();
    if (isObj(raw.checkin)) {
      var rc = raw.checkin;
      d.checkin.lastDate = typeof rc.lastDate === 'string' ? rc.lastDate : null;
      d.checkin.cycleDay = num(rc.cycleDay, 0);
      d.checkin.weekKey = typeof rc.weekKey === 'string' ? rc.weekKey : null;
      d.checkin.makeupUsed = num(rc.makeupUsed, 0);
      d.checkin.totalDays = num(rc.totalDays, 0);
      d.checkin.monthKey = typeof rc.monthKey === 'string' ? rc.monthKey : null;
      d.checkin.monthDays = num(rc.monthDays, 0);
      d.checkin.monthlyClaimed = arr(rc.monthlyClaimed);
      d.checkin.avatarFrames = arr(rc.avatarFrames);
      d.checkin.pendingChoice = isObj(rc.pendingChoice) ? clone(rc.pendingChoice) : null;
    }
    d.checkinTheme = typeof raw.checkinTheme === 'string' && raw.checkinTheme ? raw.checkinTheme : 'classic';
    d.checkinThemesOwned = arr(raw.checkinThemesOwned);
    if (d.checkinThemesOwned.indexOf('classic') < 0) d.checkinThemesOwned.unshift('classic');
    if (d.checkinThemesOwned.indexOf(d.checkinTheme) < 0) d.checkinTheme = 'classic';
    d.heroSkinOwned = arr(raw.heroSkinOwned);
    d.heroSkinEquipped = isObj(raw.heroSkinEquipped) ? clone(raw.heroSkinEquipped) : {};
    d.matchHistory = Array.isArray(raw.matchHistory) ? raw.matchHistory.slice(0, 60) : [];
    d.career = { games: 0, wins: 0, damage: 0, kills: 0, rescues: 0, dodges: 0, rounds: 0, score: 0, mvp: 0, survived: 0 };
    if (isObj(raw.career)) {
      Object.keys(d.career).forEach(function (k) { d.career[k] = num(raw.career[k], 0); });
    }
    if (isObj(raw.daily)) {
      d.daily.date = typeof raw.daily.date === 'string' ? raw.daily.date : d.daily.date;
      d.daily.wins = num(raw.daily.wins, 0);
      d.daily.coinsEarned = num(raw.daily.coinsEarned, 0);
      d.daily.pointsEarned = num(raw.daily.pointsEarned, 0);
      d.daily.aiCounted = num(raw.daily.aiCounted, 0);
      d.daily.surrenders = num(raw.daily.surrenders, 0);
      d.daily.firstWinGiven = !!raw.daily.firstWinGiven;
    }
    if (isObj(raw.stats)) {
      var st = raw.stats;
      d.stats.total_games = num(st.total_games, 0);
      d.stats.total_wins = num(st.total_wins, 0);
      d.stats.wins_by_identity = isObj(st.wins_by_identity) ? clone(st.wins_by_identity) : {};
      d.stats.current_win_streak = num(st.current_win_streak, 0);
      d.stats.max_win_streak = num(st.max_win_streak, 0);
      d.stats.lose_streak = num(st.lose_streak, 0);
      d.stats.max_damage_in_turn = num(st.max_damage_in_turn, 0);
      d.stats.max_cards_played_in_game = num(st.max_cards_played_in_game, 0);
      d.stats.games_without_damage = num(st.games_without_damage, 0);
      d.stats.heroes_owned = num(st.heroes_owned, d.ownedHeroes.length);
      d.stats.season_full_win = isObj(st.season_full_win) ? clone(st.season_full_win) : {};
      d.stats.card_used_count = isObj(st.card_used_count) ? clone(st.card_used_count) : {};
      d.stats.actions_per_game = arr(st.actions_per_game);
    }
    d.telemetry = arr(raw.telemetry).slice(-TELEMETRY_LIMIT);
    d.ledgerLog = arr(raw.ledgerLog).slice(-TELEMETRY_LIMIT);
    return d;
  }

  function ensureDay(s) {
    var today = dateKey(now());
    if (s.daily.date !== today) {
      s.daily = defaultDaily(today);
    }
    return s;
  }

  function readRaw() {
    var st = storage();
    if (!st || typeof st.getItem !== 'function') return null;
    try {
      var text = st.getItem(STORAGE_KEY);
      if (!text) return null;
      return JSON.parse(text);
    } catch (e) { return null; }
  }
  function writeState(s) {
    var st = storage();
    if (!st || typeof st.setItem !== 'function') return false;
    try {
      var text = JSON.stringify(s);
      st.setItem(STORAGE_KEY, text);
      return true;
    } catch (e) { return false; }
  }
  function commit(s) {
    if (!writeState(s)) return false;
    state = s;
    return true;
  }
  function draft() {
    if (!state) load();
    var s = clone(state);
    return ensureDay(s);
  }
  function logTelemetry(s, event, payload) {
    if (!Array.isArray(s.telemetry)) s.telemetry = [];
    s.telemetry.push({ at: now(), event: event, payload: payload == null ? {} : payload });
    while (s.telemetry.length > TELEMETRY_LIMIT) s.telemetry.shift();
  }
  /* 单键事务流水：每次发放/购买都记录渠道、藏品、时间与前后余额。 */
  function recordLedger(s, event, channel, detail) {
    detail = detail || {};
    if (!Array.isArray(s.ledgerLog)) s.ledgerLog = [];
    s.ledgerLog.push({
      at: now(),
      event: event,
      channel: channel || null,
      cosmeticId: detail.cosmeticId || null,
      heroId: detail.heroId || null,
      detail: detail.note || null,
      coinsBefore: num(detail.coinsBefore, num(s.coins, 0)),
      coinsAfter: num(detail.coinsAfter, num(s.coins, 0)),
      pointsBefore: num(detail.pointsBefore, num(s.points, 0)),
      pointsAfter: num(detail.pointsAfter, num(s.points, 0))
    });
    while (s.ledgerLog.length > TELEMETRY_LIMIT) s.ledgerLog.shift();
  }
  function monthKeyOf(ms) {
    var d = new Date(ms);
    return d.getFullYear() + '-' + pad2(d.getMonth() + 1);
  }
  function weekKeyOf(ms) {
    var d = new Date(ms);
    var monday = new Date(d.getFullYear(), d.getMonth(), d.getDate());
    var dow = monday.getDay();
    monday.setDate(monday.getDate() - ((dow + 6) % 7));
    return monday.getFullYear() + '-' + pad2(monday.getMonth() + 1) + '-' + pad2(monday.getDate());
  }
  function starterPool(type) {
    var list = allCosmetics();
    var out = [];
    for (var i = 0; i < list.length; i++) {
      var c = list[i];
      if (c.type !== type || !c.starter_eligible) continue;
      if (c.unlock_rule && c.unlock_rule.type !== 'shop') continue;
      pushUnique(out, c.cosmetic_id);
    }
    return out;
  }
  function checkinPool(tier, type) {
    var list = allCosmetics();
    var out = [];
    for (var i = 0; i < list.length; i++) {
      var c = list[i];
      if (!c.checkin_eligible) continue;
      if (tier && c.tier !== tier) continue;
      if (type && c.type !== type) continue;
      pushUnique(out, c.cosmetic_id);
    }
    return out;
  }
  function normalizeCheckinBuckets(s) {
    var ts = now();
    var wk = weekKeyOf(ts);
    var mk = monthKeyOf(ts);
    if (s.checkin.weekKey !== wk) {
      s.checkin.weekKey = wk;
      s.checkin.makeupUsed = 0;
    }
    if (s.checkin.monthKey !== mk) {
      s.checkin.monthKey = mk;
      s.checkin.monthDays = 0;
      s.checkin.monthlyClaimed = [];
    }
    return s.checkin;
  }
  function firstUnowned(s, ids) {
    for (var i = 0; i < ids.length; i++) {
      if (s.unlockedCosmetics.indexOf(ids[i]) < 0) return ids[i];
    }
    return null;
  }

  /* ------------------------------- catalog ------------------------------- */

  function allCosmetics() {
    return arr(cosCfg().cosmetics);
  }
  function cosmeticById(id) {
    var list = allCosmetics();
    for (var i = 0; i < list.length; i++) {
      if (list[i].cosmetic_id === id) return list[i];
    }
    return null;
  }
  function allHeroes() {
    return arr(heroCfg().heroes);
  }
  function heroById(heroId) {
    var list = allHeroes();
    for (var i = 0; i < list.length; i++) {
      var h = list[i];
      if ((h.hero_id || h.heroId) === heroId) return h;
    }
    return null;
  }
  function heroSeason(heroId) {
    var h = heroById(heroId);
    return h ? h.season : null;
  }
  function freeSeasons() {
    var fs = (cfg().shop && cfg().shop.free_seasons) || [];
    var out = [];
    for (var i = 0; i < fs.length; i++) {
      out.push(isObj(fs[i]) ? (fs[i].season || fs[i].season_key || fs[i].id) : fs[i]);
    }
    return out;
  }
  function tierRank(tier) {
    return Object.prototype.hasOwnProperty.call(TIER_RANK, tier) ? TIER_RANK[tier] : -1;
  }
  function expandTemplate(str, season) {
    if (typeof str !== 'string') return str;
    if (season === null || season === undefined || season === '') return str;
    return str.replace(/\{season\}/g, String(season));
  }
  /* Engine uses 'traitor' while economy report identity uses 'renegade'. */
  function canonicalIdentity(id) {
    if (id === 'traitor') return 'renegade';
    return id;
  }
  function getPath(obj, path) {
    if (!path) return 0;
    var parts = String(path).split('.');
    var cur = obj;
    for (var i = 0; i < parts.length; i++) {
      if (cur == null || typeof cur !== 'object') return 0;
      cur = cur[parts[i]];
    }
    if (typeof cur === 'number' && isFinite(cur)) return cur;
    if (Array.isArray(cur)) return cur.length;
    return 0;
  }
  function hasPath(obj, path) {
    if (!path) return false;
    var parts = String(path).split('.');
    var cur = obj;
    for (var i = 0; i < parts.length; i++) {
      if (cur == null || typeof cur !== 'object' || !(parts[i] in cur)) return false;
      cur = cur[parts[i]];
    }
    return true;
  }

  /* ---------------------------- lifecycle API ---------------------------- */

  function setClock(fn) {
    clockFn = (typeof fn === 'function') ? fn : null;
  }
  function startupValidate() {
    var list = allCosmetics();
    var starterFaces = 0, starterBacks = 0;
    for (var i = 0; i < list.length; i++) {
      var c = list[i];
      if (!c) continue;
      var paid = (c.source === 'shop') ||
        (c.price_coins !== undefined && c.price_coins !== null);
      if (FORBIDDEN_PAID_TIERS[c.tier] && paid) {
        throw new Error('[Ledger] 禁止金币购买动效/高等级卡面或卡背: ' +
          (c.cosmetic_id || '(unknown)') + ' tier=' + c.tier + ' source=' + c.source);
      }
      if (FORBIDDEN_PAID_TIERS[c.tier] && c.price_coins !== undefined && c.price_coins !== null) {
        throw new Error('[Ledger] 高稀有外观 price_coins 必须为空: ' + c.cosmetic_id);
      }
      if (c.primary_channel === 'achievement' || c.primary_channel === 'mastery') {
        if (c.starter_eligible || c.checkin_eligible || c.secondary_channel !== null) {
          throw new Error('[Ledger] 成就/熟练度专属不得进首发礼/签到/补充渠道: ' + c.cosmetic_id);
        }
      }
      if (c.starter_eligible) {
        if (c.type === 'cardface') starterFaces++;
        else if (c.type === 'cardback') starterBacks++;
      }
      if (c.checkin_eligible && FORBIDDEN_PAID_TIERS[c.tier]) {
        throw new Error('[Ledger] 签到池禁止高稀有外观: ' + c.cosmetic_id);
      }
    }
    if (list.length && (starterFaces !== 14 || starterBacks !== 14)) {
      throw new Error('[Ledger] starter_eligible 卡面/卡背必须恰好 14/14: ' +
        starterFaces + '/' + starterBacks);
    }
    var heroes = allHeroes();
    if (heroes.length) {
      var freeSlots = 0, shopHeroes = 0, sg40 = 0;
      for (var h = 0; h < heroes.length; h++) {
        var e = heroes[h];
        if (e.is_free_slot === true) freeSlots++;
        if (e.primary_channel === 'shop') shopHeroes++;
        if (e.season === 'SG40') {
          sg40++;
          if (num(e.price, -1) !== 0) {
            throw new Error('[Ledger] SG40 英雄必须开局 0 价: ' + (e.hero_id || e.heroId));
          }
        }
      }
      if (heroes.length !== 82 || freeSlots !== 6 || shopHeroes !== 36 || sg40 !== 40) {
        throw new Error('[Ledger] 英雄渠道约束不满足: total=' + heroes.length +
          ' is_free_slot=' + freeSlots + ' shop=' + shopHeroes + ' sg40=' + sg40);
      }
    }
    // 签到奖励已改版为金币 / 积分 / 随机英雄（用户需求：参考三国杀手游七日签到）
    var ck = cfg().checkin;
    if (ck && arr(ck.daily).length) {
      var allowedTypes = { coins: true, points: true, random_hero: true, cosmetic: true, progress: true };
      var dailyRows = arr(ck.daily);
      for (var ci2 = 0; ci2 < dailyRows.length; ci2++) {
        var crow = dailyRows[ci2] || {};
        if (!allowedTypes[crow.reward_type]) {
          throw new Error('[Ledger] 签到奖励类型非法: ' + crow.reward_type);
        }
        if ((crow.reward_type === 'coins' || crow.reward_type === 'points') && num(crow.amount, 0) <= 0) {
          throw new Error('[Ledger] 签到奖励数额必须为正: D' + crow.day);
        }
        if (crow.reward_type === 'random_hero' && num(crow.fallback_coins, 0) <= 0) {
          throw new Error('[Ledger] 签到随机英雄折算金币必须为正: D' + crow.day);
        }
      }
      if (num(ck.cycle_days, 7) !== dailyRows.length) {
        throw new Error('[Ledger] 签到周期天数与奖励条目不一致');
      }
    }
    return true;
  }
  function load() {
    startupValidate();
    var raw = readRaw();
    state = ensureDay(normalize(raw));
    return state;
  }
  function save() {
    if (!state) load();
    ensureDay(state);
    return writeState(state);
  }
  function reset() {
    var fresh = defaultState();
    if (!writeState(fresh)) return false;
    state = fresh;
    return true;
  }
  function getState() {
    if (!state) load();
    return ensureDay(state);
  }
  function telemetry(event, payload) {
    var s = draft();
    logTelemetry(s, event, payload);
    if (!commit(s)) return false;
    return true;
  }

  /* --------------------------- achievement math -------------------------- */

  function achievementSeason(ach, reportSeason) {
    if (reportSeason) return reportSeason;
    if (ach && isObj(ach.condition) && ach.condition.season &&
      ach.condition.season.indexOf('{') < 0) return ach.condition.season;
    return null;
  }
  function achievementProgress(s, ach, season) {
    var key = ach && ach.progress_key ? expandTemplate(ach.progress_key, season) : '';
    var cond = (ach && isObj(ach.condition)) ? ach.condition : {};
    var sub = null;
    if (cond.card_key) sub = expandTemplate(cond.card_key, season);
    else if (cond.identity) sub = canonicalIdentity(expandTemplate(cond.identity, season));
    else if (cond.season) sub = expandTemplate(cond.season, season);

    if (sub === '*' && key.indexOf('card_used_count') >= 0) {
      var counts = isObj(s.stats.card_used_count) ? s.stats.card_used_count : {};
      var totalCount = 0;
      for (var ck in counts) {
        if (Object.prototype.hasOwnProperty.call(counts, ck)) totalCount += num(counts[ck], 0);
      }
      return totalCount;
    }
    var fullPath = key;
    if (sub && key && key.indexOf('{') < 0 &&
      /^(stats\.)?(wins_by_identity|card_used_count|season_full_win|mastery)$/.test(key)) {
      if (sub.indexOf('{') >= 0) {
        /* Template season without a report: view shows best progress across seasons. */
        var seasons = freeSeasons();
        var best = 0;
        var baseKey = key.replace(/^stats\./, '');
        for (var si = 0; si < seasons.length; si++) {
          var resolved = expandTemplate(sub, seasons[si]);
          best = Math.max(best, getPath(s.stats, baseKey + '.' + resolved));
        }
        return best;
      }
      fullPath = key + '.' + sub;
    }
    if (!key) {
      var t = String(cond.type || '').toUpperCase();
      var st = s.stats;
      if (t === 'TOTAL_GAMES') return num(st.total_games, 0);
      if (t === 'TOTAL_WINS') return num(st.total_wins, 0);
      if (t === 'WIN_STREAK') return num(st.max_win_streak, 0);
      if (t === 'DAMAGE_IN_TURN') return num(st.max_damage_in_turn, 0);
      if (t === 'CARDS_PLAYED_IN_GAME') return num(st.max_cards_played_in_game, 0);
      if (t === 'GAMES_WITHOUT_DAMAGE') return num(st.games_without_damage, 0);
      if (t === 'HEROES_OWNED') return num(st.heroes_owned, s.ownedHeroes.length);
      if (t === 'WINS_BY_IDENTITY') return num(st.wins_by_identity[canonicalIdentity(cond.identity)], 0);
      if (t === 'SEASON_FULL_WIN') return num(st.season_full_win[expandTemplate(cond.season || season, season)], 0);
      if (t === 'CARD_USED_COUNT') return num(st.card_used_count[cond.card_key], 0);
      return 0;
    }
    if (hasPath(s.stats, fullPath)) return getPath(s.stats, fullPath);
    if (hasPath(s, fullPath)) return getPath(s, fullPath);
    return getPath(s.stats, fullPath);
  }
  function achievementRewardCoins(ach) {
    if (ach && typeof ach.reward_coins === 'number') return ach.reward_coins;
    var ec = cfg().achievement_coins || {};
    return num(ec[ach && ach.tier], 0);
  }

  /* ---------------------------- pack helper ------------------------------ */

  function poolForPack(kind) {
    var p = cfg().pack || {};
    var list = allCosmetics();
    var out = [];
    if (kind === 'first') {
      var tiers = arr(p.first_pool_tiers);
      if (!tiers.length) tiers = ['common', 'fine'];
      for (var i = 0; i < list.length; i++) {
        var c = list[i];
        if (c.type !== 'cardface') continue;
        if (tiers.indexOf(c.tier) < 0) continue;
        if (c.starter_eligible === false) continue;
        if (c.primary_channel === 'achievement' || c.primary_channel === 'mastery') continue;
        if (c.source === 'achievement' || (c.unlock_rule && c.unlock_rule.type === 'achievement')) continue;
        pushUnique(out, c.cosmetic_id);
      }
    } else {
      var maxTier = p.second_pool_max_tier || 'epic';
      var limit = tierRank(maxTier);
      for (var j = 0; j < list.length; j++) {
        var d = list[j];
        if (d.type !== 'cardface') continue;
        if (d.tier === 'legend') continue;
        if (limit >= 0 && tierRank(d.tier) > limit) continue;
        if (d.primary_channel === 'achievement' || d.primary_channel === 'mastery') continue;
        if (d.source === 'achievement' || (d.unlock_rule && d.unlock_rule.type === 'achievement')) continue;
        pushUnique(out, d.cosmetic_id);
      }
    }
    return out;
  }
  function issuePack(s, kind, at) {
    var p = cfg().pack || {};
    var days = num(p.pending_days, 7);
    s.packState[kind === 'first' ? 'firstClaimed' : 'secondClaimed'] = true;
    s.pendingPack = {
      kind: kind,
      issuedAt: at,
      expiresAt: at + days * DAY_MS,
      cosmeticIds: poolForPack(kind)
    };
    return kind;
  }
  function expirePendingIfNeeded() {
    var s = draft();
    if (!s.pendingPack) return null;
    if (now() <= num(s.pendingPack.expiresAt, 0)) return clone(s.pendingPack);
    var kind = s.pendingPack.kind;
    s.pendingPack = null;
    logTelemetry(s, 'pack_expired', { kind: kind });
    if (!commit(s)) return null;
    return null;
  }

  /* ---------------------------- mastery helper --------------------------- */

  function findMasteryCardbacks(heroId, season, count) {
    var list = allCosmetics();
    var matched = [];
    var generic = [];
    for (var i = 0; i < list.length; i++) {
      var c = list[i];
      if (c.type !== 'cardback' || c.tier !== 'rare' || c.source !== 'mastery') continue;
      var r = isObj(c.unlock_rule) ? c.unlock_rule : {};
      var cid = String(c.cosmetic_id || '');
      var byHero = (heroId && (r.hero_id === heroId || r.heroId === heroId || r.hero === heroId ||
        cid.indexOf(heroId) >= 0));
      var bySeason = (season && (r.season === season || cid.indexOf(season) >= 0));
      if (byHero || bySeason) {
        pushUnique(matched, c.cosmetic_id);
      } else {
        var need = num(r.level, num(r.count, num(r.threshold, 10)));
        if (count >= need) pushUnique(generic, c.cosmetic_id);
      }
    }
    if (matched.length) return matched;
    if (!generic.length) return [];
    /* Generic rare mastery cardbacks: deterministic pick per hero/season. */
    var seed = String(heroId || season || '');
    var hash = 0;
    for (var j = 0; j < seed.length; j++) hash = (hash * 31 + seed.charCodeAt(j)) % 100000;
    return [generic[hash % generic.length]];
  }

  /* ----------------------------- settlement ------------------------------ */

  function settleMatch(report) {
    report = report || {};
    var s = draft();
    var E = cfg();
    var M = E.match || {};
    var B = M.base || {};
    var POINTS_CFG = (E.currency && E.currency.points) || {};
    var PC = POINTS_CFG.per_match || POINTS_CFG;
    var P = E.pack || {};
    var dailyCap = num(M.daily_cap, 1200);
    var softCap = num(M.soft_cap, 180);
    var pointsDailyCap = num(POINTS_CFG.daily_cap, 1e9);
    var afkMinActions = num(M.afk_min_actions, 3);
    var surrenderLimit = num(M.surrender_half_after, 3);
    var aiDailyGames = num(B.ai_daily_counted_games, 3);
    var prevTotalGames = num(s.stats.total_games, 0);
    var won = !!report.won;
    var isAI = report.opponent === 'ai';
    var identity = canonicalIdentity(report.identity || '');
    var season = report.season || heroSeason(report.heroId);
    var breakdown = [];
    var pointsBreakdown = [];
    var reasons = [];
    var newCosmetics = [];
    var awardedAchievements = [];

    if (report.trial) {
      return {
        coins: 0, points: 0,
        breakdown: [{ key: 'trial', label: '试用局不计收益', value: 0 }],
        pointsBreakdown: [{ key: 'trial', label: '试用局不计收益', value: 0 }],
        dayCoins: num(s.daily.coinsEarned, 0),
        dayCapReached: num(s.daily.coinsEarned, 0) >= dailyCap,
        capReason: '试用局不计收益',
        achievements: [], packTriggered: null, mastery: null, newCosmetics: []
      };
    }

    /* 1. base */
    var baseVal = 0;
    var baseLabel = '基础';
    var aiExhausted = false;
    if (isAI) {
      var aiHard;
      if (report.aiDifficulty !== undefined && report.aiDifficulty !== null) {
        if (typeof report.aiDifficulty === 'string') {
          aiHard = (report.aiDifficulty === 'ai_hard' || report.aiDifficulty === 'hard' ||
            report.aiDifficulty === '3');
        } else {
          aiHard = Number(report.aiDifficulty) >= 3;
        }
      } else {
        aiHard = num(report.difficulty, 1) >= 3;
      }
      aiExhausted = num(s.daily.aiCounted, 0) >= aiDailyGames;
      baseVal = aiExhausted ? 0 : num(aiHard ? B.ai_hard : B.ai_normal, 0);
      baseLabel = '基础·AI' + (aiHard ? '困难' : '普通');
      if (aiExhausted) reasons.push('AI 每日计收益 ' + aiDailyGames + ' 局已用完');
    } else if (won) {
      var fullWinThreshold = 5; /* encoded in base.pvp_win_after_daily5 */
      var useFull = num(s.daily.wins, 0) < fullWinThreshold;
      baseVal = num(useFull ? B.pvp_win : B.pvp_win_after_daily5, 0);
      baseLabel = useFull ? '基础·PVP胜（每日前5胜）' : '基础·PVP胜（第6胜起）';
    } else {
      baseVal = num(B.pvp_loss, 0);
      baseLabel = '基础·PVP负';
    }
    breakdown.push({ key: 'base', label: baseLabel, value: baseVal });

    /* 2. identity bonus (win only) */
    if (won && identity) {
      var ib = M.identity_bonus || {};
      var iKey = identity + '_win';
      if (typeof ib[iKey] === 'number') {
        breakdown.push({ key: 'identity_bonus', label: '身份加成·' + identity, value: ib[iKey] });
      }
    }

    /* 3. duration bonus */
    var db = M.duration_bonus || {};
    if (num(report.durationMs, 0) >= num(db.min_ms, Infinity)) {
      breakdown.push({ key: 'duration_bonus', label: '时长加成', value: num(db.coins, 0) });
    }

    /* 4. lose streak compensation */
    var ls = M.lose_streak || {};
    var lsStart = num(ls.start_at, 2);
    if (!won) {
      var nextStreak = num(s.stats.lose_streak, 0) + 1;
      if (nextStreak >= lsStart) {
        var lsVal = Math.min((nextStreak - lsStart + 1) * num(ls.step, 10), num(ls.cap, 30));
        breakdown.push({ key: 'lose_streak', label: '连败补偿·第' + nextStreak + '局', value: lsVal });
      }
    }

    /* 5. daily first win */
    var firstWin = won && !s.daily.firstWinGiven;
    if (firstWin) {
      breakdown.push({ key: 'first_win', label: '每日首胜', value: num(M.first_win_daily, 0) });
    }

    /* 6. consecutive surrender half */
    s.daily.surrenders = report.surrendered ? num(s.daily.surrenders, 0) + 1 : 0;
    var surrenderHalf = s.daily.surrenders >= surrenderLimit;

    var raw = sumItems(breakdown);
    if (surrenderHalf) {
      var halved = Math.floor(raw / 2);
      breakdown.push({ key: 'surrender_half', label: '连续投降收益减半', value: halved - raw });
      reasons.push('连续投降 ' + surrenderLimit + ' 局，当日收益减半');
      raw = halved;
    }
    if (raw > softCap) {
      breakdown.push({ key: 'soft_cap', label: '单局软上限', value: softCap - raw });
      reasons.push('单局软上限 ' + softCap);
      raw = softCap;
    }
    var coinRoom = Math.max(0, dailyCap - num(s.daily.coinsEarned, 0));
    if (raw > coinRoom) {
      breakdown.push({ key: 'daily_cap', label: '每日金币上限', value: coinRoom - raw });
      reasons.push('今日已达上限，明日 0 点重置');
      raw = coinRoom;
    }
    if (num(s.daily.coinsEarned, 0) + raw >= dailyCap) {
      reasons.push('今日已达上限，明日 0 点重置');
    }
    var afk = num(report.actions, 0) < afkMinActions;
    if (afk) {
      breakdown.push({
        key: 'afk',
        label: '主动操作不足 ' + afkMinActions + ' 次，不计收益',
        value: -sumItems(breakdown)
      });
      reasons.push('主动操作不足 ' + afkMinActions + ' 次，不计收益');
      firstWin = false;
    }
    var coins = Math.max(0, sumItems(breakdown));

    /* 7. points */
    pointsBreakdown.push({
      key: 'base',
      label: won ? '胜场积分' : '败场积分',
      value: num(won ? PC.win : PC.lose, 0)
    });
    if (firstWin) {
      pointsBreakdown.push({
        key: 'first_win_bonus',
        label: '每日首胜积分',
        value: num(PC.first_win_bonus, 0)
      });
    }
    var pointRoom = Math.max(0, pointsDailyCap - num(s.daily.pointsEarned, 0));
    var pRaw = sumItems(pointsBreakdown);
    if (pRaw > pointRoom) {
      pointsBreakdown.push({ key: 'daily_cap', label: '积分每日上限', value: pointRoom - pRaw });
      pRaw = pointRoom;
    }
    if (afk) {
      pointsBreakdown.push({ key: 'afk', label: '挂机不计收益', value: -sumItems(pointsBreakdown) });
    }
    var points = Math.max(0, sumItems(pointsBreakdown));

    /* 8. commit daily & cumulative stats (even when capped) */
    s.daily.wins = num(s.daily.wins, 0) + (won ? 1 : 0);
    s.daily.aiCounted = num(s.daily.aiCounted, 0) + (isAI ? 1 : 0);
    s.daily.coinsEarned = Math.min(dailyCap, num(s.daily.coinsEarned, 0) + coins);
    s.daily.pointsEarned = num(s.daily.pointsEarned, 0) + points;
    if (firstWin) s.daily.firstWinGiven = true;
    s.coins = num(s.coins, 0) + coins;
    s.points = num(s.points, 0) + points;

    var st = s.stats;
    st.total_games = num(st.total_games, 0) + 1;
    st.total_wins = num(st.total_wins, 0) + (won ? 1 : 0);
    if (identity) {
      if (!isObj(st.wins_by_identity)) st.wins_by_identity = {};
      st.wins_by_identity[identity] = num(st.wins_by_identity[identity], 0) + (won ? 1 : 0);
    }
    st.current_win_streak = won ? num(st.current_win_streak, 0) + 1 : 0;
    st.max_win_streak = Math.max(num(st.max_win_streak, 0), st.current_win_streak);
    st.lose_streak = won ? 0 : num(st.lose_streak, 0) + 1;
    st.max_damage_in_turn = Math.max(num(st.max_damage_in_turn, 0), num(report.maxDamageInTurn, 0));
    st.max_cards_played_in_game = Math.max(num(st.max_cards_played_in_game, 0), num(report.cardsPlayedInGame, 0));
    if (won && !report.tookDamage) st.games_without_damage = num(st.games_without_damage, 0) + 1;
    st.heroes_owned = s.ownedHeroes.length;
    if (!Array.isArray(st.actions_per_game)) st.actions_per_game = [];
    st.actions_per_game.push(num(report.actions, 0));
    if (!isObj(st.card_used_count)) st.card_used_count = {};
    if (isObj(report.cardUsedCounts)) {
      for (var ck in report.cardUsedCounts) {
        if (Object.prototype.hasOwnProperty.call(report.cardUsedCounts, ck)) {
          st.card_used_count[ck] = num(st.card_used_count[ck], 0) + num(report.cardUsedCounts[ck], 0);
        }
      }
    }
    if (!isObj(st.season_full_win)) st.season_full_win = {};
    if (isObj(report.seasonHeroWins)) {
      for (var sk in report.seasonHeroWins) {
        if (!Object.prototype.hasOwnProperty.call(report.seasonHeroWins, sk)) continue;
        var heroesWon = arr(report.seasonHeroWins[sk]);
        st.season_full_win[sk] = Math.max(num(st.season_full_win[sk], 0), heroesWon.length);
      }
    }

    /* 9. mastery (+1 per game, +2 on win, cap 20) */
    var masteryResult = null;
    if (report.heroId) {
      var mCap = num(E.mastery && E.mastery.cap, 20);
      var prevM = num(s.mastery[report.heroId], 0);
      var nextM = Math.min(mCap, prevM + (won ? 2 : 1));
      s.mastery[report.heroId] = nextM;
      masteryResult = { heroId: report.heroId, count: nextM };
      if (nextM >= num(E.mastery && E.mastery.unlock_at, 10)) {
        var mIds = findMasteryCardbacks(report.heroId, season, nextM);
        for (var mi = 0; mi < mIds.length; mi++) {
          if (pushUnique(s.unlockedCosmetics, mIds[mi])) {
            pushUnique(newCosmetics, mIds[mi]);
            recordLedger(s, 'mastery_unlock', 'mastery', {
              cosmeticId: mIds[mi], heroId: report.heroId, note: '熟练度 ' + nextM
            });
          }
        }
      }
    }

    /* 10. achievements: progress + simultaneous coin & cosmetic reward */
    var achList = arr(achCfg().achievements);
    for (var ai = 0; ai < achList.length; ai++) {
      var a = achList[ai];
      if (!a || !a.achievement_id) continue;
      var aSeason = achievementSeason(a, season);
      var prog = achievementProgress(s, a, aSeason);
      var target = num(a.condition && a.condition.threshold, 1);
      if (prog < target) continue;
      if (s.achievementsUnlocked.indexOf(a.achievement_id) >= 0) continue;
      var rewardCoins = achievementRewardCoins(a);
      var rewardCosmeticId = expandTemplate(a.reward_cosmetic_id, aSeason);
      s.achievementsUnlocked.push(a.achievement_id);
      pushUnique(s.achievementsClaimed, a.achievement_id);
      s.coins = num(s.coins, 0) + rewardCoins;
      if (rewardCosmeticId) {
        if (pushUnique(s.unlockedCosmetics, rewardCosmeticId)) pushUnique(newCosmetics, rewardCosmeticId);
      }
      recordLedger(s, 'achievement_reward', 'achievement', {
        cosmeticId: rewardCosmeticId || null,
        coinsBefore: num(s.coins, 0) - rewardCoins,
        coinsAfter: num(s.coins, 0),
        note: a.achievement_id
      });
      awardedAchievements.push({
        achievement_id: a.achievement_id,
        name: a.name,
        tier: a.tier,
        reward_coins: rewardCoins,
        reward_cosmetic_id: rewardCosmeticId || null
      });
    }

    /* 11. 首发外观礼（一次开包两步：卡面 1 + 卡背 1）与 50 局第二次自选包 */
    var packTriggered = null;
    var SP = E.starter_pack || {};
    if (SP.one_pack_two_steps !== false && P.first_match !== false &&
      !s.starterPack.triggered && prevTotalGames === 0) {
      var issuedAt = now();
      var pendingDays = num(SP.pending_days, num(P.pending_days, 7));
      s.starterPack.triggered = true;
      s.starterPack.cardface = {
        status: 'pending', cosmeticId: null, issuedAt: issuedAt,
        expiresAt: issuedAt + pendingDays * DAY_MS
      };
      s.starterPack.cardback = {
        status: 'pending', cosmeticId: null, issuedAt: issuedAt,
        expiresAt: issuedAt + pendingDays * DAY_MS
      };
      s.packState.firstClaimed = true;
      packTriggered = 'first';
      logTelemetry(s, 'starter_pack_triggered', { kind: 'first', steps: ['cardface', 'cardback'] });
      recordLedger(s, 'starter_pack_triggered', 'starter', { note: '首发外观礼：卡面1+卡背1一次开包两步' });
    } else if (!s.packState.secondClaimed &&
      num(s.stats.total_games, 0) >= num(P.second_at_games, 50)) {
      packTriggered = issuePack(s, 'second', now());
    }

    /* 12. telemetry & commit */
    var uniqueReasons = [];
    for (var ri = 0; ri < reasons.length; ri++) {
      if (uniqueReasons.indexOf(reasons[ri]) < 0) uniqueReasons.push(reasons[ri]);
    }
    var capReason = uniqueReasons.join('；');
    var dayCapReached = num(s.daily.coinsEarned, 0) >= dailyCap;
    var result = {
      coins: coins,
      points: points,
      breakdown: breakdown,
      pointsBreakdown: pointsBreakdown,
      dayCoins: num(s.daily.coinsEarned, 0),
      dayCapReached: dayCapReached,
      capReason: capReason,
      achievements: awardedAchievements,
      packTriggered: packTriggered,
      mastery: masteryResult,
      newCosmetics: newCosmetics
    };
    logTelemetry(s, 'settlement', {
      breakdown: breakdown,
      pointsBreakdown: pointsBreakdown,
      coins: coins,
      points: points,
      dayCoins: result.dayCoins,
      dayCapReached: dayCapReached,
      capReason: capReason,
      achievements: awardedAchievements,
      packTriggered: packTriggered,
      newCosmetics: newCosmetics
    });
    if (!commit(s)) {
      result.ok = false;
      result.error = '保存失败';
    }
    return result;
  }

  /* ------------------------------- shop API ------------------------------ */

  function selectFreeSlots(heroIds) {
    var s = draft();
    if (s.freeSlots.length > 0) return { ok: false, error: '选贤已提交，不可更改' };
    if (!Array.isArray(heroIds) || heroIds.length !== FREE_SLOT_COUNT) {
      return { ok: false, error: '选贤需提交 ' + FREE_SLOT_COUNT + ' 名英雄' };
    }
    var fs = freeSeasons();
    var seen = {};
    var picks = [];
    for (var i = 0; i < FREE_SLOT_COUNT; i++) {
      var id = heroIds[i];
      if (!id || seen[id]) return { ok: false, error: '选贤英雄需唯一' };
      seen[id] = true;
      var h = heroById(id);
      if (!h) return { ok: false, error: '英雄不存在: ' + id };
      if (fs.length && h.season !== fs[i]) {
        return { ok: false, error: '第 ' + (i + 1) + ' 席须属于 ' + fs[i] + ' 赛季' };
      }
      picks.push(id);
    }
    s.freeSlots = picks.slice();
    for (var j = 0; j < picks.length; j++) {
      pushUnique(s.ownedHeroes, picks[j]);
      recordLedger(s, 'select_free_slot', 'starter', {
        heroId: picks[j], note: '选贤免费席'
      });
    }
    s.stats.heroes_owned = s.ownedHeroes.length;
    logTelemetry(s, 'select_free_slots', { heroIds: picks });
    if (!commit(s)) return { ok: false, error: '保存失败' };
    return { ok: true, freeSlots: picks, coins: s.coins };
  }

  function buyHero(heroId) {
    var s = draft();
    var h = heroById(heroId);
    if (!h) return { ok: false, error: '英雄不存在' };
    if (s.ownedHeroes.indexOf(heroId) >= 0 || s.freeSlots.indexOf(heroId) >= 0) {
      return { ok: false, error: '已拥有' };
    }
    if (h.is_free_slot === true || (h.primary_channel && h.primary_channel !== 'shop')) {
      return { ok: false, error: '该英雄不可购买' };
    }
    var price = num(h.price, 0);
    if (price <= 0) {
      return { ok: false, error: '该英雄不可购买' };
    }
    if (s.coins < price) {
      return { ok: false, error: '金币不足', shortage: price - s.coins, coins: s.coins };
    }
    var coinsBefore = num(s.coins, 0);
    s.coins -= price;
    pushUnique(s.ownedHeroes, heroId);
    s.stats.heroes_owned = s.ownedHeroes.length;
    recordLedger(s, 'buy_hero', 'shop', {
      heroId: heroId, coinsBefore: coinsBefore, coinsAfter: s.coins, note: '金币解锁英雄'
    });
    logTelemetry(s, 'buy_hero', { heroId: heroId, price: price, coins: s.coins });
    if (!commit(s)) return { ok: false, error: '保存失败' };
    return { ok: true, coins: s.coins, remaining: s.coins, price: price };
  }

  function useTrial(heroId) {
    var s = draft();
    if (!heroById(heroId)) return { ok: false, error: '英雄不存在' };
    if (s.trialUsed[heroId]) return { ok: false, error: '该英雄已试用过' };
    s.trialUsed[heroId] = true;
    logTelemetry(s, 'use_trial', { heroId: heroId });
    if (!commit(s)) return { ok: false, error: '保存失败' };
    return { ok: true, heroId: heroId, trialUsed: true };
  }

  function getShopView() {
    var s = draft();
    var E = cfg();
    var fs = freeSeasons();
    var avg = num(E.shop && E.shop.avg_win_coins, 85);
    var list = allHeroes();
    var out = [];
    for (var i = 0; i < list.length; i++) {
      var h = list[i];
      var heroId = h.hero_id || h.heroId;
      var price = num(h.price, 0);
      var status;
      var isFreeSlot = s.freeSlots.indexOf(heroId) >= 0;
      var isOwned = s.ownedHeroes.indexOf(heroId) >= 0;
      var lockedSeasons = (E.shop && E.shop.locked_seasons) || [];
      var isLocked = (h.locked === true) ||
        (h.locked !== false && lockedSeasons.length > 0 && lockedSeasons.indexOf(h.season) >= 0);
      var shopEligible = (h.primary_channel === 'shop' || h.primary_channel === undefined) &&
        h.is_free_slot !== true;
      if (isFreeSlot) status = 'free_slot';
      else if (isOwned) status = 'owned';
      else if (isLocked || !shopEligible) status = 'locked';
      else if (s.coins >= price) status = 'buyable';
      else status = 'insufficient';
      out.push({
        heroId: heroId,
        season: h.season,
        price: price,
        priceTier: h.price_tier || h.priceTier || null,
        status: status,
        shortage: status === 'insufficient' ? Math.max(0, price - s.coins) : 0,
        gamesEstimate: avg > 0 ? Math.round(price / avg) : 0,
        trialUsed: !!s.trialUsed[heroId],
        name: h.name || h.name_key || heroId,
        primaryChannel: h.primary_channel || null,
        secondaryChannel: h.secondary_channel || null,
        ownedAtStart: h.owned_at_start === true,
        shopEligible: shopEligible
      });
    }
    return out;
  }

  /* --------------------------- cosmetics / pack -------------------------- */

  function buyCosmetic(cosmeticId) {
    var s = draft();
    var c = cosmeticById(cosmeticId);
    if (!c) return { ok: false, error: '卡面或卡背不存在' };
    if (c.source !== 'shop') return { ok: false, error: '非商城出售条目' };
    if (FORBIDDEN_PAID_TIERS[c.tier]) return { ok: false, error: '高等级外观不可金币购买' };
    if (s.unlockedCosmetics.indexOf(cosmeticId) >= 0) return { ok: false, error: '已拥有' };
    var price = num(c.price_coins, 0);
    if (s.coins < price) {
      return { ok: false, error: '金币不足', shortage: price - s.coins, coins: s.coins };
    }
    var coinsBefore = num(s.coins, 0);
    s.coins -= price;
    pushUnique(s.unlockedCosmetics, cosmeticId);
    recordLedger(s, 'buy_cosmetic', 'shop', {
      cosmeticId: cosmeticId, coinsBefore: coinsBefore, coinsAfter: s.coins,
      note: '金币购买静态外观'
    });
    logTelemetry(s, 'buy_cosmetic', { cosmeticId: cosmeticId, price: price, coins: s.coins });
    if (!commit(s)) return { ok: false, error: '保存失败' };
    return { ok: true, coins: s.coins, remaining: s.coins, price: price };
  }

  function claimPack(cosmeticId, heroId) {
    var s = draft();
    var pending = s.pendingPack;
    if (!pending) return { ok: false, error: '暂无待领取自选包' };
    if (now() > num(pending.expiresAt, 0)) {
      var expiredKind = pending.kind;
      s.pendingPack = null;
      logTelemetry(s, 'pack_expired', { kind: expiredKind });
      if (!commit(s)) return { ok: false, error: '保存失败' };
      return { ok: false, error: '已过期' };
    }
    if (!pending.cosmeticIds || pending.cosmeticIds.indexOf(cosmeticId) < 0) {
      return { ok: false, error: '不在自选包池内' };
    }
    var c = cosmeticById(cosmeticId);
    if (!c || c.type !== 'cardface' || c.source === 'achievement' ||
      (c.unlock_rule && c.unlock_rule.type === 'achievement')) {
      return { ok: false, error: '不可选该卡面' };
    }
    var target = heroId || 'default';
    pushUnique(s.unlockedCosmetics, cosmeticId);
    if (!isObj(s.equipped[target])) s.equipped[target] = { cardface: null, cardback: null };
    s.equipped[target].cardface = cosmeticId;
    s.packState[pending.kind === 'first' ? 'firstClaimed' : 'secondClaimed'] = true;
    recordLedger(s, 'claim_pack', 'starter', {
      cosmeticId: cosmeticId, heroId: target, note: pending.kind === 'first' ? '首发外观礼' : '50 局全体自选包'
    });
    logTelemetry(s, 'claim_pack', {
      kind: pending.kind, cosmeticId: cosmeticId, heroId: target
    });
    s.pendingPack = null;
    if (!commit(s)) return { ok: false, error: '保存失败' };
    return { ok: true, cosmeticId: cosmeticId, heroId: target, equipped: true };
  }

  function deferPack() {
    var s = draft();
    if (!s.pendingPack) return { ok: false, error: '暂无待领取自选包' };
    var pending = s.pendingPack;
    if (now() > num(pending.expiresAt, 0)) {
      var expiredKind = pending.kind;
      s.pendingPack = null;
      logTelemetry(s, 'pack_expired', { kind: expiredKind });
      if (!commit(s)) return { ok: false, error: '保存失败' };
      return { ok: false, error: '已过期' };
    }
    var p = cfg().pack || {};
    var remindDays = num(p.remind_before_days, 3);
    var remindAt = num(pending.expiresAt, 0) - remindDays * DAY_MS;
    logTelemetry(s, 'defer_pack', { kind: pending.kind, expiresAt: pending.expiresAt });
    if (!commit(s)) return { ok: false, error: '保存失败' };
    return {
      ok: true,
      pendingPack: clone(pending),
      expiresAt: pending.expiresAt,
      remindAt: remindAt,
      remindBeforeDays: remindDays,
      needRemind: now() >= remindAt
    };
  }

  function getPendingPack() {
    var s = draft();
    var changed = expireStarterSteps(s);
    var pending = s.pendingPack;
    if (pending && now() > num(pending.expiresAt, 0)) {
      var expiredKind = pending.kind;
      s.pendingPack = null;
      logTelemetry(s, 'pack_expired', { kind: expiredKind });
      recordLedger(s, 'pack_expired', 'starter', { note: '待领取自选包过期' });
      changed = true;
    }
    if (changed) commit(s);
    if (s.pendingPack) return clone(s.pendingPack);
    var steps = ['cardface', 'cardback'];
    for (var i = 0; i < steps.length; i++) {
      var st = s.starterPack[steps[i]];
      if (st && (st.status === 'pending' || st.status === 'deferred')) {
        return {
          kind: 'starter', step: steps[i], status: st.status,
          issuedAt: st.issuedAt, expiresAt: st.expiresAt,
          cosmeticIds: starterPool(steps[i])
        };
      }
    }
    return null;
  }

  /* ------------------ starter pack: one pack, two steps ------------------ */

  function expireStarterSteps(s) {
    if (!isObj(s.starterPack)) s.starterPack = defaultStarterPack();
    var changed = false;
    var steps = ['cardface', 'cardback'];
    for (var i = 0; i < steps.length; i++) {
      var st = s.starterPack[steps[i]];
      if (st && (st.status === 'pending' || st.status === 'deferred') &&
        now() > num(st.expiresAt, 0)) {
        st.status = 'expired';
        logTelemetry(s, 'pack_expired', { kind: 'starter', step: steps[i] });
        recordLedger(s, 'pack_expired', 'starter', { note: '首发礼待领取过期：' + steps[i] });
        changed = true;
      }
    }
    return changed;
  }
  function starterStepView(s, step, remindDays) {
    var st = s.starterPack[step] || defaultStarterStep();
    var remindAt = num(st.expiresAt, 0) - remindDays * DAY_MS;
    return {
      status: st.status,
      cosmeticId: st.cosmeticId || null,
      cosmeticObj: st.cosmeticId ? cosmeticById(st.cosmeticId) : null,
      issuedAt: st.issuedAt,
      expiresAt: st.expiresAt,
      remindAt: remindAt,
      needRemind: (st.status === 'pending' || st.status === 'deferred') && now() >= remindAt,
      cosmeticIds: starterPool(step)
    };
  }
  function getStarterPackView() {
    var s = draft();
    var changed = expireStarterSteps(s);
    if (changed) commit(s);
    var SP = cfg().starter_pack || {};
    var P = cfg().pack || {};
    var remindDays = num(SP.remind_before_days, num(P.remind_before_days, 3));
    var cf = starterStepView(s, 'cardface', remindDays);
    var cb = starterStepView(s, 'cardback', remindDays);
    var remaining = [];
    if (cf.status === 'pending' || cf.status === 'deferred') remaining.push('cardface');
    if (cb.status === 'pending' || cb.status === 'deferred') remaining.push('cardback');
    return {
      triggered: !!s.starterPack.triggered,
      completed: !!s.starterPack.triggered && remaining.length === 0 &&
        cf.status === 'done' && cb.status === 'done',
      remainingCount: remaining.length,
      remainingSteps: remaining,
      needRemind: remaining.length > 0,
      remindText: remaining.length === 1 ? '还差 1 件' : (remaining.length === 2 ? '待领取 2 件' : ''),
      heroId: s.starterPack.heroId || 'default',
      cardface: cf,
      cardback: cb
    };
  }
  function claimStarterStep(step, cosmeticId, heroId) {
    var s = draft();
    expireStarterSteps(s);
    if (step !== 'cardface' && step !== 'cardback') {
      return { ok: false, error: '无效首发礼步骤' };
    }
    var st = s.starterPack[step];
    if (!st || st.status === 'done') return { ok: false, error: '该步骤已完成' };
    if (st.status !== 'pending' && st.status !== 'deferred') {
      return { ok: false, error: '已过期' };
    }
    if (now() > num(st.expiresAt, 0)) {
      st.status = 'expired';
      logTelemetry(s, 'pack_expired', { kind: 'starter', step: step });
      recordLedger(s, 'pack_expired', 'starter', { note: '首发礼过期：' + step });
      if (!commit(s)) return { ok: false, error: '保存失败' };
      return { ok: false, error: '已过期' };
    }
    var pool = starterPool(step);
    if (pool.indexOf(cosmeticId) < 0) return { ok: false, error: '不在首发礼池内' };
    var c = cosmeticById(cosmeticId);
    if (!c || c.type !== step || c.primary_channel === 'achievement' ||
      c.primary_channel === 'mastery' || (c.unlock_rule && c.unlock_rule.type === 'achievement')) {
      return { ok: false, error: '不可选该外观' };
    }
    var target = heroId || s.starterPack.heroId || 'default';
    pushUnique(s.unlockedCosmetics, cosmeticId);
    st.status = 'done';
    st.cosmeticId = cosmeticId;
    if (!isObj(s.equipped[target])) s.equipped[target] = { cardface: null, cardback: null };
    s.equipped[target][step] = cosmeticId;
    recordLedger(s, 'claim_starter_step', 'starter', {
      cosmeticId: cosmeticId, heroId: target, note: '首发外观礼' + step + '（选中即得不可退换）'
    });
    logTelemetry(s, 'claim_starter_step', { step: step, cosmeticId: cosmeticId, heroId: target });
    var view = getStarterPackViewFromDraft(s);
    var message = '';
    if (view.completed) {
      var cfName = view.cardface.cosmeticObj ? view.cardface.cosmeticObj.name : '';
      var cbName = view.cardback.cosmeticObj ? view.cardback.cosmeticObj.name : '';
      message = '已装备【' + cfName + '】与【' + cbName + '】，下一局生效';
      logTelemetry(s, 'starter_pack_completed', {
        cardface: view.cardface.cosmeticId, cardback: view.cardback.cosmeticId
      });
      recordLedger(s, 'starter_pack_completed', 'starter', {
        cosmeticId: view.cardface.cosmeticId, note: message
      });
    }
    if (!commit(s)) return { ok: false, error: '保存失败' };
    return {
      ok: true, step: step, cosmeticId: cosmeticId, heroId: target,
      bothDone: view.completed, remainingCount: view.remainingCount,
      remainingStep: view.remainingSteps[0] || null, message: message
    };
  }
  function getStarterPackViewFromDraft(s) {
    var SP = cfg().starter_pack || {};
    var P = cfg().pack || {};
    var remindDays = num(SP.remind_before_days, num(P.remind_before_days, 3));
    var cf = starterStepView(s, 'cardface', remindDays);
    var cb = starterStepView(s, 'cardback', remindDays);
    var remaining = [];
    if (cf.status === 'pending' || cf.status === 'deferred') remaining.push('cardface');
    if (cb.status === 'pending' || cb.status === 'deferred') remaining.push('cardback');
    return {
      completed: remaining.length === 0 && cf.status === 'done' && cb.status === 'done',
      remainingCount: remaining.length,
      remainingSteps: remaining,
      cardface: cf, cardback: cb
    };
  }
  function deferStarterStep(step) {
    var s = draft();
    expireStarterSteps(s);
    if (step !== 'cardface' && step !== 'cardback') {
      return { ok: false, error: '无效首发礼步骤' };
    }
    var st = s.starterPack[step];
    if (!st || (st.status !== 'pending' && st.status !== 'deferred')) {
      return { ok: false, error: st && st.status === 'done' ? '该步骤已完成' : '已过期' };
    }
    st.status = 'deferred';
    var SP = cfg().starter_pack || {};
    var P = cfg().pack || {};
    var remindDays = num(SP.remind_before_days, num(P.remind_before_days, 3));
    var remindAt = num(st.expiresAt, 0) - remindDays * DAY_MS;
    logTelemetry(s, 'defer_starter_step', { step: step, expiresAt: st.expiresAt });
    if (!commit(s)) return { ok: false, error: '保存失败' };
    var view = getStarterPackView();
    return {
      ok: true, step: step, expiresAt: st.expiresAt, remindAt: remindAt,
      remindBeforeDays: remindDays, needRemind: now() >= remindAt,
      remainingCount: view.remainingCount, remainingStep: view.remainingSteps[0] || null
    };
  }

  /* ------------------------- daily checkin (no currency) ----------------- */

  function getCheckinView() {
    var s = draft();
    var ci = normalizeCheckinBuckets(s);
    var C = cfg().checkin || {};
    var today = dateKey(now());
    var checkedToday = ci.lastDate === today;
    var dailyCfg = arr(C.daily);
    var daily = [];
    for (var i = 0; i < dailyCfg.length; i++) {
      var row = dailyCfg[i];
      var day = num(row.day, i + 1);
      var status = 'upcoming';
      if (checkedToday && day === ci.cycleDay) status = 'done';
      else if (!checkedToday && day <= ci.cycleDay) status = 'done';
      else if (!checkedToday && day === ci.cycleDay + 1) status = 'is-today';
      daily.push({
        day: day, reward_type: row.reward_type, label: row.label,
        amount: num(row.amount, 0) || null,
        fallback_coins: num(row.fallback_coins, 0) || null,
        cosmetic_type: row.cosmetic_type || null, tier: row.tier || null,
        status: status
      });
    }
    var monthlyCfg = arr(C.monthly);
    var monthly = [];
    for (var j = 0; j < monthlyCfg.length; j++) {
      var m = monthlyCfg[j];
      var key = String(m.days);
      var claimed = ci.monthlyClaimed.indexOf(key) >= 0;
      monthly.push({
        days: m.days, reward_type: m.reward_type, label: m.label,
        avatar_frame_id: m.avatar_frame_id || null, name: m.name || null,
        claimed: claimed, available: !claimed && ci.monthDays >= num(m.days, 999)
      });
    }
    if (ci.pendingChoice && now() > num(ci.pendingChoice.expiresAt, 0)) {
      ci.pendingChoice = null;
      logTelemetry(s, 'checkin_choice_expired', {});
      commit(s);
    }
    var maxMakeup = num(C.makeup_max_per_week, 2);
    return {
      canCheckin: !checkedToday,
      checkedToday: checkedToday,
      today: today,
      cycleDay: ci.cycleDay,
      totalDays: ci.totalDays,
      monthDays: ci.monthDays,
      makeupUsed: ci.makeupUsed,
      makeupMax: maxMakeup,
      makeupAvailable: !checkedToday && ci.makeupUsed < maxMakeup,
      daily: daily,
      monthly: monthly,
      avatarFrames: ci.avatarFrames.slice(),
      pendingChoice: ci.pendingChoice ? clone(ci.pendingChoice) : null,
      rewardHint: '每日签到领金币、积分，连续 7 天必得随机英雄',
      coins: num(s.coins, 0),
      points: num(s.points, 0)
    };
  }
  function claimCheckin(opts) {
    opts = opts || {};
    var s = draft();
    var C = cfg().checkin || {};
    var ci = normalizeCheckinBuckets(s);
    var today = dateKey(now());
    if (ci.lastDate === today) {
      return { ok: false, error: '今日已签到', duplicate: true,
        totalDays: ci.totalDays, monthDays: ci.monthDays };
    }
    var beforeCoins = num(s.coins, 0);
    var beforePoints = num(s.points, 0);
    var maxMakeup = num(C.makeup_max_per_week, 2);
    if (opts.makeup) {
      if (ci.makeupUsed >= maxMakeup) return { ok: false, error: '本周补签次数已用完' };
      if (ci.cycleDay <= 0) return { ok: false, error: '尚无可补签天数' };
      ci.makeupUsed += 1;
      ci.totalDays += 1;
      ci.monthDays += 1;
      ci.lastDate = today;
      var mkMsg = '补签成功：累计天数 +1（不消耗金币或积分）';
      recordLedger(s, 'checkin_makeup', 'checkin', {
        coinsBefore: beforeCoins, coinsAfter: s.coins,
        pointsBefore: beforePoints, pointsAfter: s.points, note: mkMsg
      });
      logTelemetry(s, 'checkin_makeup', { totalDays: ci.totalDays, monthDays: ci.monthDays });
      if (!commit(s)) return { ok: false, error: '保存失败' };
      return {
        ok: true, duplicate: false, makeup: true, cycleDay: ci.cycleDay,
        totalDays: ci.totalDays, monthDays: ci.monthDays,
        reward_type: 'progress', message: mkMsg, monthlyRewards: []
      };
    }
    ci.cycleDay = (ci.cycleDay % num(C.cycle_days, 7)) + 1;
    ci.totalDays += 1;
    ci.monthDays += 1;
    ci.lastDate = today;
    var row = arr(C.daily)[ci.cycleDay - 1] || {};
    var rewardType = row.reward_type || 'progress';
    var cosmeticId = null;
    var heroId = null;
    var heroName = null;
    var coinsAdded = 0;
    var pointsAdded = 0;
    var message = row.label || '签到奖励';
    if (rewardType === 'coins') {
      var amtCoins = num(row.amount, 0);
      if (amtCoins > 0) {
        s.coins = num(s.coins, 0) + amtCoins;
        coinsAdded = amtCoins;
        message = '签到奖励：金币 +' + amtCoins;
      }
    } else if (rewardType === 'points') {
      var amtPoints = num(row.amount, 0);
      if (amtPoints > 0) {
        s.points = num(s.points, 0) + amtPoints;
        pointsAdded = amtPoints;
        message = '签到奖励：积分 +' + amtPoints;
      }
    } else if (rewardType === 'random_hero') {
      var heroPool = [];
      var hp = allHeroes();
      for (var hi = 0; hi < hp.length; hi++) {
        var hrow = hp[hi];
        if (!hrow) continue;
        if (hrow.owned_at_start === true || num(hrow.price, 0) <= 0) continue;
        if (hrow.is_free_slot === true) continue;
        var hid = hrow.hero_id;
        if (!hid || s.ownedHeroes.indexOf(hid) >= 0 || s.freeSlots.indexOf(hid) >= 0) continue;
        heroPool.push(hid);
      }
      if (heroPool.length) {
        heroId = heroPool[Math.floor(Math.random() * heroPool.length)];
        var coreData = (Q().Core && Q().Core.Data) || {};
        var hc = (coreData.heroById || {})[heroId] || {};
        var hl = ((coreData.lang || {}).heroes || {})[heroId] || {};
        heroName = hc.name || hc.hero_name || hl.name || heroId;
        pushUnique(s.ownedHeroes, heroId);
        if (s.stats) s.stats.heroes_owned = s.ownedHeroes.length;
        message = '签到大奖：随机英雄「' + heroName + '」已入库';
      } else {
        var fbCoins = num(row.fallback_coins, 1800);
        s.coins = num(s.coins, 0) + fbCoins;
        coinsAdded = fbCoins;
        rewardType = 'coins';
        message = '英雄已全部拥有，转化为金币 +' + fbCoins;
      }
    } else if (rewardType === 'cosmetic') {
      var pool = checkinPool(row.tier || 'common', row.cosmetic_type || null);
      cosmeticId = firstUnowned(s, pool);
      if (cosmeticId) {
        pushUnique(s.unlockedCosmetics, cosmeticId);
        message = '已获得「' + ((cosmeticById(cosmeticId) || {}).name || cosmeticId) + '」';
      } else {
        rewardType = 'already_complete';
        message = '已集齐，不折算金币';
      }
    }
    var monthlyRewards = [];
    var monthlyCfg = arr(C.monthly);
    for (var i = 0; i < monthlyCfg.length; i++) {
      var m = monthlyCfg[i];
      var key = String(m.days);
      if (ci.monthDays < num(m.days, 999) || ci.monthlyClaimed.indexOf(key) >= 0) continue;
      ci.monthlyClaimed.push(key);
      var mType = m.reward_type || 'progress';
      if (mType === 'cosmetic_choice') {
        var pendingDays = num(C.pending_days, 7);
        ci.pendingChoice = {
          kind: 'checkin_fine', issuedAt: now(),
          expiresAt: now() + pendingDays * DAY_MS,
          cosmeticIds: checkinPool(m.cosmetic_tier || 'fine')
        };
        monthlyRewards.push({ days: m.days, reward_type: mType, label: m.label, needChoice: true });
      } else if (mType === 'avatar_frame') {
        pushUnique(ci.avatarFrames, m.avatar_frame_id);
        monthlyRewards.push({
          days: m.days, reward_type: mType, label: m.label,
          avatar_frame_id: m.avatar_frame_id || null
        });
      } else {
        monthlyRewards.push({ days: m.days, reward_type: 'progress', label: m.label });
      }
    }
    recordLedger(s, 'checkin', 'checkin', {
      cosmeticId: cosmeticId, coinsBefore: beforeCoins, coinsAfter: s.coins,
      pointsBefore: beforePoints, pointsAfter: s.points, note: message
    });
    logTelemetry(s, 'checkin', {
      cycleDay: ci.cycleDay, totalDays: ci.totalDays, monthDays: ci.monthDays,
      reward_type: rewardType, cosmeticId: cosmeticId, heroId: heroId,
      coinsAdded: coinsAdded, pointsAdded: pointsAdded, monthlyRewards: monthlyRewards
    });
    // 附带当前正反馈数值，供签到界面做金币/积分滚动与随机英雄揭晓
    var afterCoins = num(s.coins, 0), afterPoints = num(s.points, 0);
    if (!commit(s)) return { ok: false, error: '保存失败' };
    return {
      ok: true, duplicate: false, makeup: false, cycleDay: ci.cycleDay,
      totalDays: ci.totalDays, monthDays: ci.monthDays,
      reward_type: rewardType, cosmeticId: cosmeticId, message: message,
      heroId: heroId, heroName: heroName,
      coinsAdded: coinsAdded, pointsAdded: pointsAdded,
      coins: afterCoins, points: afterPoints,
      needChoice: !!ci.pendingChoice, monthlyRewards: monthlyRewards
    };
  }
  function claimCheckinChoice(cosmeticId) {
    var s = draft();
    var ci = normalizeCheckinBuckets(s);
    var pending = ci.pendingChoice;
    if (!pending) return { ok: false, error: '暂无待领取精制自选' };
    if (now() > num(pending.expiresAt, 0)) {
      ci.pendingChoice = null;
      logTelemetry(s, 'checkin_choice_expired', {});
      if (!commit(s)) return { ok: false, error: '保存失败' };
      return { ok: false, error: '已过期' };
    }
    if (!pending.cosmeticIds || pending.cosmeticIds.indexOf(cosmeticId) < 0) {
      return { ok: false, error: '不在签到池内' };
    }
    var c = cosmeticById(cosmeticId);
    if (!c || !c.checkin_eligible || FORBIDDEN_PAID_TIERS[c.tier]) {
      return { ok: false, error: '不可选该外观' };
    }
    var beforeCoins = num(s.coins, 0), beforePoints = num(s.points, 0);
    pushUnique(s.unlockedCosmetics, cosmeticId);
    ci.pendingChoice = null;
    var msg = '月度 20 天精制自选：已获得「' + (c.name || cosmeticId) + '」';
    recordLedger(s, 'checkin_choice', 'checkin', {
      cosmeticId: cosmeticId, coinsBefore: beforeCoins, coinsAfter: s.coins,
      pointsBefore: beforePoints, pointsAfter: s.points, note: msg
    });
    logTelemetry(s, 'checkin_choice', { cosmeticId: cosmeticId });
    if (!commit(s)) return { ok: false, error: '保存失败' };
    return { ok: true, cosmeticId: cosmeticId, message: msg };
  }

  /* ---------------------- unified ownership store ------------------------ */

  function owns(kind, id) {
    var s = draft();
    if (kind === 'hero') {
      return s.ownedHeroes.indexOf(id) >= 0 || s.freeSlots.indexOf(id) >= 0;
    }
    if (kind === 'avatar_frame') {
      return s.checkin.avatarFrames.indexOf(id) >= 0;
    }
    return s.unlockedCosmetics.indexOf(id) >= 0;
  }
  function isOwned(cosmeticId) {
    return owns('cosmetic', cosmeticId);
  }
  function getOwnershipSnapshot() {
    var s = draft();
    return {
      ownedHeroes: s.ownedHeroes.slice(),
      freeSlots: s.freeSlots.slice(),
      ownedCosmetics: s.unlockedCosmetics.slice(),
      ownedAvatarFrames: s.checkin.avatarFrames.slice(),
      equipped: clone(s.equipped),
      pendingPack: s.pendingPack ? clone(s.pendingPack) : null,
      starterPack: clone(s.starterPack),
      checkin: clone(s.checkin),
      coins: s.coins,
      points: s.points
    };
  }

  function equip(heroId, slot, cosmeticId) {
    var s = draft();
    var target = heroId || 'default';
    if (slot !== 'cardface' && slot !== 'cardback') {
      return { ok: false, error: '无效装备槽' };
    }
    if (cosmeticId === null || cosmeticId === undefined || cosmeticId === '') {
      cosmeticId = null;
    } else {
      var c = cosmeticById(cosmeticId);
      if (!c || c.type !== slot) return { ok: false, error: '外观类型与装备槽不匹配' };
      if (s.unlockedCosmetics.indexOf(cosmeticId) < 0) return { ok: false, error: '尚未解锁' };
    }
    if (!isObj(s.equipped[target])) s.equipped[target] = { cardface: null, cardback: null };
    s.equipped[target][slot] = cosmeticId;
    logTelemetry(s, 'equip', { heroId: target, slot: slot, cosmeticId: cosmeticId });
    if (!commit(s)) return { ok: false, error: '保存失败' };
    return { ok: true, heroId: target, slot: slot, cosmeticId: cosmeticId };
  }

  function equipAll(slot, cosmeticId) {
    var s = draft();
    if (slot !== 'cardface' && slot !== 'cardback') {
      return { ok: false, error: '无效装备槽' };
    }
    if (cosmeticId === null || cosmeticId === undefined || cosmeticId === '') {
      cosmeticId = null;
    } else {
      var c = cosmeticById(cosmeticId);
      if (!c || c.type !== slot) return { ok: false, error: '外观类型与装备槽不匹配' };
      if (s.unlockedCosmetics.indexOf(cosmeticId) < 0) return { ok: false, error: '尚未解锁' };
    }
    if (!isObj(s.equipped.default)) s.equipped.default = { cardface: null, cardback: null };
    s.equipped.default[slot] = cosmeticId;
    var count = 0;
    for (var i = 0; i < s.ownedHeroes.length; i++) {
      var id = s.ownedHeroes[i];
      if (!isObj(s.equipped[id])) s.equipped[id] = { cardface: null, cardback: null };
      s.equipped[id][slot] = cosmeticId;
      count++;
    }
    logTelemetry(s, 'equip_all', { slot: slot, cosmeticId: cosmeticId, count: count });
    if (!commit(s)) return { ok: false, error: '保存失败' };
    return { ok: true, slot: slot, cosmeticId: cosmeticId, count: count };
  }

  function getAppearance(heroId) {
    var s = draft();
    var slots = ['cardface', 'cardback'];
    var out = { cardface: null, cardback: null };
    for (var i = 0; i < slots.length; i++) {
      var slot = slots[i];
      var chosen = null;
      if (heroId && isObj(s.equipped[heroId])) chosen = s.equipped[heroId][slot];
      if (!chosen && isObj(s.equipped.default)) chosen = s.equipped.default[slot];
      out[slot] = chosen ? cosmeticById(chosen) : null;
    }
    return out;
  }

  function getCatalog(type) {
    var s = draft();
    var list = allCosmetics();
    var out = [];
    for (var i = 0; i < list.length; i++) {
      var c = list[i];
      if (type && type !== 'all' && c.type !== type) continue;
      var copy = clone(c);
      copy.owned = s.unlockedCosmetics.indexOf(c.cosmetic_id) >= 0;
      copy.equippedDefault = !!(isObj(s.equipped.default) &&
        s.equipped.default[c.type] === c.cosmetic_id);
      out.push(copy);
    }
    return out;
  }

  function getAchievementView() {
    var s = draft();
    var list = arr(achCfg().achievements);
    var out = [];
    for (var i = 0; i < list.length; i++) {
      var a = list[i];
      if (!a) continue;
      var copy = clone(a);
      var aSeason = achievementSeason(a, null);
      var progress = achievementProgress(s, a, aSeason);
      var target = num(a.condition && a.condition.threshold, 0);
      copy.progress = progress;
      copy.target = target;
      copy.remaining = Math.max(0, target - progress);
      copy.unlocked = s.achievementsUnlocked.indexOf(a.achievement_id) >= 0;
      copy.claimed = s.achievementsClaimed.indexOf(a.achievement_id) >= 0;
      copy.group = a.group || a.tier || null;
      if (typeof copy.reward_coins !== 'number') copy.reward_coins = achievementRewardCoins(a);
      out.push(copy);
    }
    return out;
  }

  /* ------------------------------- studio AI ----------------------------- */

  function studioCost() {
    var studio = cfg().studio || {};
    var cp = studio.cost_points;
    if (isObj(cp)) return num(cp.cardback_static, 0);
    return num(cp, 0);
  }
  function blockedPrompt(prompt, theme) {
    var studio = cfg().studio || {};
    var words = arr(studio.blocked_keywords);
    var hay = String((prompt || '') + ' ' + (theme || '')).toLowerCase();
    for (var i = 0; i < words.length; i++) {
      var w = words[i];
      if (typeof w !== 'string' || !w) continue;
      if (hay.indexOf(w.toLowerCase()) >= 0) return w;
    }
    return null;
  }
  function generateCardback(opts) {
    opts = opts || {};
    var studio = cfg().studio || {};
    var blocked = blockedPrompt(opts.prompt, opts.theme);
    if (blocked) {
      var s = draft();
      logTelemetry(s, 'studio_blocked', { keyword: blocked, prompt: opts.prompt || '' });
      commit(s);
      return Promise.resolve({ ok: false, error: '含违禁词', refunded: true });
    }
    var endpoint = typeof studio.endpoint === 'string' ? studio.endpoint.trim() : '';
    if (!endpoint) {
      return Promise.resolve({ ok: false, error: '在线生图服务未部署', refunded: true });
    }
    var timeout = num(studio.timeout_ms, 10000);
    var body = {
      prompt: opts.prompt || '',
      theme: opts.theme || null,
      heroId: opts.heroId || null,
      template: (arr(studio.templates)[0] || null)
    };
    return new Promise(function (resolve) {
      function fail(msg) {
        resolve({ ok: false, error: msg || '生成失败', refunded: true });
      }
      function accept(data) {
        if (!isObj(data)) return fail('生成返回格式错误');
        var cost = studioCost();
        var s = draft();
        if (num(s.points, 0) < cost) return fail('积分不足');
        var cosmeticId = data.cosmetic_id || ('studio_' + Date.now());
        var pointsBefore = num(s.points, 0);
        s.points -= cost;
        pushUnique(s.unlockedCosmetics, cosmeticId);
        recordLedger(s, 'generate_cardback', 'event', {
          cosmeticId: cosmeticId, pointsBefore: pointsBefore, pointsAfter: s.points,
          note: '积分在线生图卡背'
        });
        logTelemetry(s, 'generate_cardback', {
          cosmeticId: cosmeticId, cost: cost, imageUrl: data.image_url || null
        });
        if (!commit(s)) return fail('保存失败');
        resolve({ ok: true, cosmeticId: cosmeticId });
      }
      var payload = JSON.stringify(body);
      if (typeof fetch === 'function') {
        var controller = (typeof AbortController === 'function') ? new AbortController() : null;
        var timer = null;
        if (controller) timer = setTimeout(function () { controller.abort(); }, timeout);
        fetch(endpoint, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: payload,
          signal: controller ? controller.signal : undefined
        }).then(function (res) {
          if (timer) clearTimeout(timer);
          if (!res || res.status !== 200) return fail('HTTP ' + (res ? res.status : 'error'));
          return res.json().then(accept, function () { fail('解析返回失败'); });
        }).catch(function () {
          if (timer) clearTimeout(timer);
          fail('请求失败或超时');
        });
      } else if (typeof XMLHttpRequest === 'function') {
        var xhr = new XMLHttpRequest();
        xhr.open('POST', endpoint, true);
        xhr.setRequestHeader('Content-Type', 'application/json');
        xhr.timeout = timeout;
        xhr.onload = function () {
          if (xhr.status !== 200) return fail('HTTP ' + xhr.status);
          try { accept(JSON.parse(xhr.responseText)); } catch (e) { fail('解析返回失败'); }
        };
        xhr.onerror = function () { fail('请求失败'); };
        xhr.ontimeout = function () { fail('请求超时'); };
        xhr.send(payload);
      } else {
        fail('无网络请求能力');
      }
    });
  }

  /* ---------------------- checkin themes (points) ----------------------- */

  var CHECKIN_THEMES = [
    { id: 'classic', name: '鎏金典藏', price: 0, desc: '默认金框 · 沉稳大气' },
    { id: 'jade', name: '青玉雅集', price: 120, desc: '青玉描边 · 玉色流光' },
    { id: 'crimson', name: '赤焰华章', price: 180, desc: '赤金纹样 · 火焰呼吸' },
    { id: 'starlight', name: '星穹夜宴', price: 260, desc: '星轨背景 · 流光按钮' }
  ];
  function themeById(id) {
    for (var i = 0; i < CHECKIN_THEMES.length; i++) if (CHECKIN_THEMES[i].id === id) return CHECKIN_THEMES[i];
    return CHECKIN_THEMES[0];
  }
  function getCheckinThemes() {
    var s = draft();
    return {
      current: s.checkinTheme || 'classic',
      owned: (s.checkinThemesOwned || ['classic']).slice(),
      points: num(s.points, 0),
      themes: CHECKIN_THEMES.map(function (t) {
        return { id: t.id, name: t.name, price: t.price, desc: t.desc,
                 owned: (s.checkinThemesOwned || []).indexOf(t.id) >= 0, current: s.checkinTheme === t.id };
      })
    };
  }
  function buyCheckinTheme(themeId) {
    var t = themeById(themeId);
    if (!t || t.id !== themeId) return { ok: false, error: '签到主题不存在' };
    var s = draft();
    if ((s.checkinThemesOwned || []).indexOf(themeId) >= 0) {
      s.checkinTheme = themeId;
      if (!commit(s)) return { ok: false, error: '保存失败' };
      return { ok: true, themeId: themeId, points: s.points, charged: 0, owned: true };
    }
    if (s.points < t.price) return { ok: false, error: '积分不足', shortage: t.price - s.points, points: s.points };
    var before = num(s.points, 0);
    s.points -= t.price;
    s.checkinThemesOwned = s.checkinThemesOwned || ['classic'];
    pushUnique(s.checkinThemesOwned, themeId);
    s.checkinTheme = themeId;
    recordLedger(s, 'buy_checkin_theme', 'shop', {
      themeId: themeId, pointsBefore: before, pointsAfter: s.points,
      note: '积分兑换七日签到主题'
    });
    logTelemetry(s, 'buy_checkin_theme', { themeId: themeId, price: t.price, points: s.points });
    if (!commit(s)) return { ok: false, error: '保存失败' };
    return { ok: true, themeId: themeId, points: s.points, charged: t.price, owned: true };
  }
  function useCheckinTheme(themeId) {
    var s = draft();
    if ((s.checkinThemesOwned || []).indexOf(themeId) < 0) return { ok: false, error: '尚未解锁该主题' };
    s.checkinTheme = themeId;
    if (!commit(s)) return { ok: false, error: '保存失败' };
    return { ok: true, themeId: themeId };
  }

  /* ---------------------- hero skins (points) --------------------------- */
  /* 图鉴「外观装备」：用积分兑换英雄立绘装帧（仅换外框光效，不改属性、不影响平衡）。
     解锁一次永久拥有，可按英雄分别装备；默认装帧免费。 */
  var HERO_SKINS = [
    { id: 'default', name: '原画本色', desc: '初始立绘装帧，无额外外框特效。', price: 0 },
    { id: 'gold', name: '鎏金典藏', desc: '典雅金边 + 暖金呼吸光晕，立绘更有典藏感。', price: 80 },
    { id: 'ink', name: '墨夜流光', desc: '玄墨底框 + 青蓝流光沿框游走。', price: 180 },
    { id: 'star', name: '星穹圣辉', desc: '虹彩星环流转 + 星屑闪烁，顶级装帧。', price: 360 }
  ];
  function heroSkinById(skinId) {
    for (var ski = 0; ski < HERO_SKINS.length; ski++) {
      if (HERO_SKINS[ski].id === skinId) return HERO_SKINS[ski];
    }
    return HERO_SKINS[0];
  }
  function getEquippedHeroSkin(heroId) {
    var s = draft();
    var eq = s.heroSkinEquipped || {};
    return (heroId && eq[heroId]) || 'default';
  }
  function getHeroSkins(heroId) {
    var s = draft();
    var owned = arr(s.heroSkinOwned);
    var equipped = (heroId && s.heroSkinEquipped && s.heroSkinEquipped[heroId]) || 'default';
    return {
      heroId: heroId || null,
      points: num(s.points, 0),
      equipped: equipped,
      items: HERO_SKINS.map(function (t) {
        var isOwned = t.price === 0 || owned.indexOf(t.id) >= 0;
        return {
          id: t.id, name: t.name, desc: t.desc, price: t.price,
          owned: isOwned, equipped: equipped === t.id,
          affordable: num(s.points, 0) >= t.price
        };
      })
    };
  }
  function buyHeroSkin(heroId, skinId) {
    var t = heroSkinById(skinId);
    if (!t || t.id !== skinId) return { ok: false, error: '外观装帧不存在' };
    var s = draft();
    if (!isObj(s.heroSkinEquipped)) s.heroSkinEquipped = {};
    if (t.id === 'default') {
      s.heroSkinEquipped[heroId] = 'default';
      if (!commit(s)) return { ok: false, error: '保存失败' };
      return { ok: true, skinId: 'default', points: num(s.points, 0), charged: 0 };
    }
    var owned = arr(s.heroSkinOwned);
    if (owned.indexOf(t.id) >= 0) {
      s.heroSkinEquipped[heroId] = t.id;
      if (!commit(s)) return { ok: false, error: '保存失败' };
      return { ok: true, skinId: t.id, points: num(s.points, 0), charged: 0, owned: true };
    }
    if (num(s.points, 0) < t.price) {
      return { ok: false, error: '积分不足（还差 ' + (t.price - num(s.points, 0)) + ' 积分）', shortage: t.price - num(s.points, 0), points: num(s.points, 0) };
    }
    var before = num(s.points, 0);
    s.points -= t.price;
    pushUnique(owned, t.id);
    s.heroSkinOwned = owned;
    s.heroSkinEquipped[heroId] = t.id;
    recordLedger(s, 'buy_hero_skin', 'shop', {
      heroId: heroId, pointsBefore: before, pointsAfter: s.points,
      note: '积分兑换英雄外观装帧·' + t.name
    });
    logTelemetry(s, 'buy_hero_skin', { heroId: heroId, skinId: t.id, price: t.price, points: s.points });
    if (!commit(s)) return { ok: false, error: '保存失败' };
    return { ok: true, skinId: t.id, points: s.points, charged: t.price, owned: true };
  }
  function equipHeroSkin(heroId, skinId) {
    var t = heroSkinById(skinId);
    if (!t || t.id !== skinId) return { ok: false, error: '外观装帧不存在' };
    var s = draft();
    if (t.id !== 'default' && arr(s.heroSkinOwned).indexOf(t.id) < 0) {
      return { ok: false, error: '尚未解锁该装帧，请先用积分解锁' };
    }
    if (!isObj(s.heroSkinEquipped)) s.heroSkinEquipped = {};
    s.heroSkinEquipped[heroId] = t.id;
    if (!commit(s)) return { ok: false, error: '保存失败' };
    return { ok: true, skinId: t.id, points: num(s.points, 0) };
  }

  /* --------------------------- match history ---------------------------- */

  function getMatchHistory() {
    var s = draft();
    return { list: (s.matchHistory || []).slice(), total: (s.matchHistory || []).length };
  }
  function recordMatchHistory(rec) {
    if (!rec) return { ok: false, error: '空记录' };
    var s = draft();
    s.matchHistory = Array.isArray(s.matchHistory) ? s.matchHistory : [];
    s.matchHistory.unshift(rec);
    if (s.matchHistory.length > 60) s.matchHistory.length = 60;
    if (!isObj(s.career)) s.career = { games: 0, wins: 0, damage: 0, kills: 0, rescues: 0, dodges: 0, rounds: 0, score: 0, mvp: 0, survived: 0 };
    var c = s.career;
    c.games = num(c.games, 0) + 1;
    if (rec.won) c.wins = num(c.wins, 0) + 1;
    c.damage = num(c.damage, 0) + num(rec.damage, 0);
    c.kills = num(c.kills, 0) + num(rec.kills, 0);
    c.rescues = num(c.rescues, 0) + num(rec.rescues, 0);
    c.dodges = num(c.dodges, 0) + num(rec.dodges, 0);
    c.rounds = num(c.rounds, 0) + num(rec.rounds, 0);
    c.score = num(c.score, 0) + num(rec.score, 0);
    c.mvp = num(c.mvp, 0) + (rec.mvp ? 1 : 0);
    c.survived = num(c.survived, 0) + (rec.dead ? 0 : 1);
    if (!commit(s)) return { ok: false, error: '保存失败' };
    return { ok: true, count: s.matchHistory.length };
  }
  function clearMatchHistory() {
    var s = draft();
    s.matchHistory = [];
    if (!commit(s)) return { ok: false, error: '保存失败' };
    return { ok: true };
  }
  Ledger.getCheckinThemes = getCheckinThemes;
  Ledger.buyCheckinTheme = buyCheckinTheme;
  Ledger.useCheckinTheme = useCheckinTheme;
  Ledger.HERO_SKINS = HERO_SKINS;
  Ledger.getHeroSkins = getHeroSkins;
  Ledger.getEquippedHeroSkin = getEquippedHeroSkin;
  Ledger.buyHeroSkin = buyHeroSkin;
  Ledger.equipHeroSkin = equipHeroSkin;
  Ledger.getMatchHistory = getMatchHistory;
  Ledger.recordMatchHistory = recordMatchHistory;
  Ledger.clearMatchHistory = clearMatchHistory;

  /* -------------------------------- export ------------------------------- */

  Ledger.STORAGE_KEY = STORAGE_KEY;
  Ledger.setClock = setClock;
  Ledger.startupValidate = startupValidate;
  Ledger.load = load;
  Ledger.save = save;
  Ledger.reset = reset;
  Ledger.getState = getState;
  Ledger.settleMatch = settleMatch;
  Ledger.selectFreeSlots = selectFreeSlots;
  Ledger.buyHero = buyHero;
  Ledger.useTrial = useTrial;
  Ledger.buyCosmetic = buyCosmetic;
  Ledger.claimPack = claimPack;
  Ledger.deferPack = deferPack;
  Ledger.getPendingPack = getPendingPack;
  Ledger.equip = equip;
  Ledger.equipAll = equipAll;
  Ledger.getAppearance = getAppearance;
  Ledger.getShopView = getShopView;
  Ledger.getAchievementView = getAchievementView;
  Ledger.getCatalog = getCatalog;
  Ledger.generateCardback = generateCardback;
  Ledger.telemetry = telemetry;
  Ledger.getStarterPackView = getStarterPackView;
  Ledger.claimStarterStep = claimStarterStep;
  Ledger.deferStarterStep = deferStarterStep;
  Ledger.getCheckinView = getCheckinView;
  Ledger.checkin = claimCheckin;
  Ledger.claimCheckin = claimCheckin;
  Ledger.claimCheckinChoice = claimCheckinChoice;
  Ledger.owns = owns;
  Ledger.isOwned = isOwned;
  Ledger.getOwnershipSnapshot = getOwnershipSnapshot;
});
