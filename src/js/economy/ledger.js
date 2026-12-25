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
  function defaultState() {
    return {
      version: STATE_VERSION,
      coins: 0, points: 0,
      ownedHeroes: [], freeSlots: [], trialUsed: {},
      mastery: {}, unlockedCosmetics: [], achievementsUnlocked: [], achievementsClaimed: [],
      equipped: { default: { cardface: null, cardback: null } },
      pendingPack: null,
      packState: { firstClaimed: false, secondClaimed: false },
      daily: defaultDaily(dateKey(now())),
      stats: {
        total_games: 0, total_wins: 0, wins_by_identity: {},
        current_win_streak: 0, max_win_streak: 0,
        lose_streak: 0, max_damage_in_turn: 0, max_cards_played_in_game: 0,
        games_without_damage: 0, heroes_owned: 0,
        season_full_win: {}, card_used_count: {}, actions_per_game: []
      },
      telemetry: []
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
    for (var i = 0; i < list.length; i++) {
      var c = list[i];
      if (!c) continue;
      var paid = (c.source === 'shop') ||
        (c.price_coins !== undefined && c.price_coins !== null);
      if (FORBIDDEN_PAID_TIERS[c.tier] && paid) {
        throw new Error('[Ledger] 禁止金币购买动效/高等级卡面或卡背: ' +
          (c.cosmetic_id || '(unknown)') + ' tier=' + c.tier + ' source=' + c.source);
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
          if (pushUnique(s.unlockedCosmetics, mIds[mi])) pushUnique(newCosmetics, mIds[mi]);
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
      awardedAchievements.push({
        achievement_id: a.achievement_id,
        name: a.name,
        tier: a.tier,
        reward_coins: rewardCoins,
        reward_cosmetic_id: rewardCosmeticId || null
      });
    }

    /* 11. first / second pack */
    var packTriggered = null;
    if (P.first_match !== false && !s.packState.firstClaimed && prevTotalGames === 0) {
      packTriggered = issuePack(s, 'first', now());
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
    for (var j = 0; j < picks.length; j++) pushUnique(s.ownedHeroes, picks[j]);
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
    if (h.is_free_slot || num(h.price, 0) <= 0) {
      return { ok: false, error: '免费席英雄不可购买' };
    }
    var price = num(h.price, 0);
    if (s.coins < price) {
      return { ok: false, error: '金币不足', shortage: price - s.coins, coins: s.coins };
    }
    s.coins -= price;
    pushUnique(s.ownedHeroes, heroId);
    s.stats.heroes_owned = s.ownedHeroes.length;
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
      if (isFreeSlot) status = 'free_slot';
      else if (isOwned) status = 'owned';
      else if (isLocked) status = 'locked';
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
        name: h.name || h.name_key || heroId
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
    s.coins -= price;
    pushUnique(s.unlockedCosmetics, cosmeticId);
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
    return expirePendingIfNeeded();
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
        s.points -= cost;
        pushUnique(s.unlockedCosmetics, cosmeticId);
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
});
