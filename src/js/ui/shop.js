/*
 * Qibusha v2 - Economy UI (Shop / Free Select / Cosmetics / First Pack / Settlement)
 * ---------------------------------------------------------------------------
 * UMD ES5 module exposing QBS.ShopUI. Consumes QBS.Ledger as the single source
 * of truth; no economy numbers or cosmetic / achievement names are hardcoded.
 */
(function (root, factory) {
  var ns = (typeof globalThis !== 'undefined' ? globalThis.QBS : null) || (root && root.QBS) || {};
  if (typeof globalThis !== 'undefined') globalThis.QBS = ns;
  if (root) root.QBS = ns;
  var out = ns.ShopUI = ns.ShopUI || {};
  if (typeof module === 'object' && module.exports) module.exports = out;
  factory(out, ns);
})(typeof globalThis !== 'undefined' ? globalThis : this, function (ShopUI, QBS) {
  'use strict';

  var G = (typeof globalThis !== 'undefined' ? globalThis : root);
  var RADAR_AXES = [
    { key: 'draw', label: '过牌' }, { key: 'burst', label: '爆发' },
    { key: 'heal', label: '回复' }, { key: 'damage', label: '伤害' },
    { key: 'control', label: '控制' }, { key: 'defense', label: '防御' }
  ];
  var TIER_CN = { common: '普通', fine: '精制', rare: '稀有', epic: '史诗', legend: '传说',
                  bronze: '铜档', silver: '银档', gold: '金档' };
  var TIER_ORDER = { common: 0, fine: 1, rare: 2, epic: 3, legend: 4 };
  var SOURCE_CN = { shop: '金币购买', achievement: '成就解锁', event: '活动限定',
                    mastery: '熟练度解锁', rank: '排行限定', studio: '积分工坊' };
  var STATUS_CN = { owned: '已拥有', free_slot: '选贤', buyable: '可购买',
                    insufficient: '金币不足', locked: '赛季未开放' };
  var MOTION_CN = { L0: '无动效', L1: 'L1 静态烫金', L2: 'L2 扫光',
                    L3: 'L3 插画内流动', L4: 'L4 框体呼吸', L5: 'L5 出牌释放' };
  var ACT_PREFIX = /^(shop|free|cos|pack|settle|stats)-/;

  var opts = { rootEl: null, sfx: null, broadcast: null,
               onStartMatch: null, onShowMenu: null, onBackToCodex: null };
  var ui = {
    current: null,
    shop: { detailHeroId: null, season: 'all', sort: 'default', confirm: null, unlockedId: null, sweepId: null },
    free: { picks: {}, confirm: false },
    cosmetics: { tab: 'cardface', selectedId: null, selectedHeroId: 'default',
                 confirm: null, studio: { prompt: '', theme: '', result: null, error: null, busy: false } },
    pack: { phase: 1, step: 'cardface', flip: false, selectedId: null, selectedBackId: null,
            confirm: false, claimedId: null, deferred: false, timers: [] },
    settle: { open: false },
    stats: { tab: 'player', sub: 'list', replay: null, replayStep: 0, replayPlaying: false, replayTimer: null },
    lastCoins: null,
    lastPoints: null
  };

  /* ------------------------------ basic utils ---------------------------- */
  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c];
    });
  }
  function num(v, d) { return (typeof v === 'number' && isFinite(v)) ? v : (d || 0); }
  function arr(v) { return Array.isArray(v) ? v : []; }
  function isObj(v) { return !!v && typeof v === 'object' && !Array.isArray(v); }
  function q() { return (G && G.QBS) || QBS || {}; }
  function cfg() { return q().ECONOMY || {}; }
  function lang() {
    var c = q().Core && q().Core.Data && q().Core.Data.lang;
    return c || q().LANG_ZH || {};
  }
  function led() { return q().Ledger || null; }
  /* i18n 接入点：由主程线统一实现 QBS.DisplayResolver，本线不拼英文 key。 */
  function tr(text) {
    var R = q().DisplayResolver;
    if (R) {
      var fn = typeof R.resolve === 'function' ? R.resolve
        : (typeof R.text === 'function' ? R.text
          : (typeof R.t === 'function' ? R.t : null));
      if (fn) {
        var v = safeCall(fn, text);
        if (typeof v === 'string' && v) return v;
      }
    }
    return text;
  }
  function safeCall(fn, a, b, c) {
    try { if (typeof fn === 'function') return fn(a, b, c); } catch (e) {}
    return null;
  }
  function sfx(kind) {
    var s = opts.sfx;
    try {
      if (s && typeof s.sfx === 'function') s.sfx(kind);
      else if (s && typeof s === 'function') s(kind);
      else if (q().SFX && typeof q().SFX.sfx === 'function') q().SFX.sfx(kind);
      else if (G && G.SFX && typeof G.SFX.sfx === 'function') G.SFX.sfx(kind);
    } catch (e) {}
  }
  function notify(text, ms) {
    if (!text) return;
    if (typeof opts.broadcast === 'function') { opts.broadcast(text, ms); return; }
    try {
      var node = document.getElementById('qbs-broadcast');
      if (node) {
        node.textContent = String(text);
        node.classList.add('show');
        clearTimeout(notify._t);
        notify._t = setTimeout(function () { node.classList.remove('show'); }, ms || 2200);
      }
    } catch (e) {}
  }
  function rootEl() {
    if (opts.rootEl) return opts.rootEl;
    try { return document.getElementById('app'); } catch (e) { return null; }
  }
  function icon(name, cls) {
    var P = {
      coin: '<circle cx="12" cy="12" r="9"/><circle cx="12" cy="12" r="5"/><path d="M9 12h6M12 9v6"/>',
      gem: '<path d="M12 2 21 9l-9 13L3 9l9-7zM3 9h18M8 9l4 11 4-11"/>',
      back: '<path d="M15 5 8 12l7 7M8 12h12"/>',
      lock: '<rect x="5" y="10" width="14" height="11" rx="2"/><path d="M8 10V7a4 4 0 0 1 8 0v3"/>',
      check: '<path d="m5 12 5 5L20 7"/>',
      card: '<rect x="5" y="3" width="14" height="18" rx="2"/><path d="M9 7h6M9 11h6"/>'
    };
    return '<svg class="qbs-ec-icon ' + esc(cls || '') + '" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' + (P[name] || P.card) + '</svg>';
  }
  function safeColor(v, fallback) {
    var s = String(v == null ? '' : v).trim();
    if (/^#[0-9a-fA-F]{3,8}$/.test(s) || /^(rgba?|hsla?)\([\d.,%\s]+\)$/.test(s)) return s;
    return fallback;
  }
  function safeFilter(v) {
    var s = String(v == null ? '' : v).trim();
    if (!s || s === 'none') return 'none';
    if (/^((brightness|saturate|contrast|hue-rotate|sepia|grayscale)\([0-9.%\sdeg-]+\)\s*)+$/.test(s)) return s;
    return 'none';
  }
  function safeUrl(v) {
    var s = String(v == null ? '' : v).trim();
    if (/^(assets\/|js\/|https?:\/\/)[A-Za-z0-9_./:-]+$/.test(s)) return s;
    return '';
  }

  /* ----------------------------- data helpers ---------------------------- */
  function heroList() { return arr(q().HEROES); }
  function heroById(id) {
    var list = heroList();
    for (var i = 0; i < list.length; i++) {
      if ((list[i].id || list[i].hero_id) === id) return list[i];
    }
    return null;
  }
  function heroName(id) {
    var l = lang();
    if (l.heroes && l.heroes[id] && l.heroes[id].name) return l.heroes[id].name;
    var h = heroById(id);
    return (h && (h.name || h.title)) || id || '';
  }
  function heroTitle(id) {
    var l = lang();
    return (l.heroes && l.heroes[id] && l.heroes[id].title) || '';
  }
  function heroArt(id) {
    var h = heroById(id);
    if (h && h.art) return h.art;
    return String(id || '').indexOf('sg_') === 0
      ? 'assets/heroes/sg/' + id + '.jpg'
      : 'assets/heroes/' + id + '.jpg';
  }
  function heroArtImg(id, cls) {
    return '<img class="' + esc(cls || 'qbs-ec-hero-art') + '" src="' + esc(heroArt(id)) +
      '" alt="" loading="lazy" onerror="this.style.display=\'none\';var w=this.parentNode;if(w)w.classList.add(\'no-art\')">';
  }
  function heroSeasonKey(id) {
    var h = heroById(id);
    return ((h && h.season) || String(id || '').slice(0, 2).toUpperCase()).toLowerCase();
  }
  function seasonColor(season) {
    var k = String(season || '').toLowerCase().replace(/^s/, 's');
    if (/^s[1-7]$/.test(k)) return 'var(--faction-' + k + ')';
    return 'var(--copper)';
  }
  function heroStats(id) {
    var hm = q().HERO_META;
    var list = (hm && hm.heroes) || [];
    for (var i = 0; i < list.length; i++) {
      if ((list[i].hero_id || list[i].id) === id && isObj(list[i].stats)) return list[i].stats;
    }
    var hp = q().HERO_PRICING;
    var plist = (hp && hp.heroes) || [];
    for (var j = 0; j < plist.length; j++) {
      if ((plist[j].hero_id || plist[j].id) === id && isObj(plist[j].stats)) return plist[j].stats;
    }
    var spec = q().SG40_SPEC;
    if (String(id || '').indexOf('sg_') === 0 && spec && isObj(spec.stats) && isObj(spec.stats[id])) {
      return spec.stats[id];
    }
    return null;
  }
  function heroRating(id) {
    var hp = q().HERO_PRICING;
    var plist = (hp && hp.heroes) || [];
    for (var i = 0; i < plist.length; i++) {
      if ((plist[i].hero_id || plist[i].id) === id && plist[i].rating) return plist[i].rating;
    }
    var h = heroById(id);
    return (h && h.rating) || '';
  }
  function heroSkillRows(id) {
    var l = lang();
    var out = [];
    var h = heroById(id);
    var ids = (h && Array.isArray(h.skills)) ? h.skills : [];
    for (var i = 0; i < ids.length; i++) {
      var sid = typeof ids[i] === 'string' ? ids[i] : (ids[i] && ids[i].id);
      var entry = (l.skills && l.skills[sid]) || null;
      if (entry && (entry.name || entry.text)) {
        out.push({ name: entry.name || sid, text: entry.text || '' });
      } else {
        var spec = q().SG40_SPEC;
        var slist = (spec && spec.skills) || [];
        for (var j = 0; j < slist.length; j++) {
          if (slist[j].skill_id === sid || slist[j].hero_id === id) {
            out.push({ name: slist[j].skill_name || sid, text: slist[j].text || '' });
          }
        }
      }
    }
    return out;
  }
  function radarSvg(stats) {
    var cx = 90, cy = 90, r = 64, n = RADAR_AXES.length;
    var rings = '';
    for (var k = 1; k <= 4; k++) {
      var pts = [];
      for (var a = 0; a < n; a++) {
        var ang = -Math.PI / 2 + a * 2 * Math.PI / n;
        pts.push((cx + r * k / 4 * Math.cos(ang)).toFixed(1) + ',' + (cy + r * k / 4 * Math.sin(ang)).toFixed(1));
      }
      rings += '<polygon points="' + pts.join(' ') + '" fill="none" stroke="var(--radar-grid)" stroke-width="1"/>';
    }
    var spokes = '', poly = [], labels = '';
    for (var i = 0; i < n; i++) {
      var ang2 = -Math.PI / 2 + i * 2 * Math.PI / n;
      var x2 = cx + r * Math.cos(ang2), y2 = cy + r * Math.sin(ang2);
      spokes += '<line x1="' + cx + '" y1="' + cy + '" x2="' + x2.toFixed(1) + '" y2="' + y2.toFixed(1) + '" stroke="var(--radar-grid)" stroke-width="1"/>';
      var v = Math.max(0, Math.min(10, num(stats[RADAR_AXES[i].key], 0))) / 10;
      poly.push((cx + r * v * Math.cos(ang2)).toFixed(1) + ',' + (cy + r * v * Math.sin(ang2)).toFixed(1));
      var lx = cx + (r + 18) * Math.cos(ang2), ly = cy + (r + 14) * Math.sin(ang2);
      labels += '<text x="' + lx.toFixed(1) + '" y="' + ly.toFixed(1) + '" text-anchor="middle" dominant-baseline="middle" font-size="11" fill="var(--master-brown)" font-family="QBS Sans">' + RADAR_AXES[i].label + '</text>';
    }
    return '<svg class="qbs-ec-radar" viewBox="0 0 180 180" aria-hidden="true">' + rings + spokes +
      '<polygon points="' + poly.join(' ') + '" fill="var(--radar-fill)" stroke="var(--copper)" stroke-width="2"/>' + labels + '</svg>';
  }
  function cosmeticById(id) {
    var list = arr(q().COSMETICS && q().COSMETICS.cosmetics);
    for (var i = 0; i < list.length; i++) if (list[i].cosmetic_id === id) return list[i];
    return null;
  }
  function cosmeticName(id) {
    var c = cosmeticById(id);
    return (c && c.name) || id || '';
  }
  function tierCn(t) { return TIER_CN[t] || t || ''; }
  function sourceCn(s) { return SOURCE_CN[s] || s || ''; }
  function motionCn(m) { return MOTION_CN[m] || m || '无动效'; }
  function motionLevel(c) { return (c && (c.motion_level || (c.motion && c.motion.level))) || 'L0'; }
  function dayCap() {
    return num(cfg().match && cfg().match.daily_cap, 1200);
  }
  function pointsBalance() {
    var L = led();
    var s = L && typeof L.getState === 'function' ? L.getState() : {};
    return num(s.points, 0);
  }
  function coinBalance() {
    var L = led();
    var s = L && typeof L.getState === 'function' ? L.getState() : {};
    return num(s.coins, 0);
  }
  function freeSeasons() {
    var fs = (cfg().shop && cfg().shop.free_seasons) || ['S1', 'S2', 'S3', 'S5', 'S6', 'S7'];
    var out = [];
    for (var i = 0; i < fs.length; i++) out.push(typeof fs[i] === 'string' ? fs[i] : (fs[i].season || fs[i].id));
    return out;
  }
  function unlockText(c) {
    if (!c) return '';
    if (c.primary_channel === 'checkin') return tr('签到获得');
    if (c.primary_channel === 'starter') return tr('首发外观礼');
    if (c.primary_channel === 'achievement' || c.source === 'achievement') {
      var a = c.achievement_id && q().ACHIEVEMENTS
        ? arr(q().ACHIEVEMENTS.achievements).filter(function (x) { return x.achievement_id === c.achievement_id; })[0]
        : null;
      return tr('成就解锁' + (a ? '·' + a.name : ''));
    }
    if (c.source === 'shop' || c.secondary_channel === 'shop') {
      return tr('金币 ' + num(c.price_coins != null ? c.price_coins : c.secondary_price_coins, 0));
    }
    var r = c.unlock_rule || {};
    if (c.source === 'mastery' || c.primary_channel === 'mastery') {
      var lvl = num(r.level, 10);
      return tr('熟练度 ' + lvl + ' 解锁' + (r.hero_id ? '（' + heroName(r.hero_id) + '）' : ''));
    }
    return tr(sourceCn(c.source));
  }

  /* --------------------------- cardface styling -------------------------- */
  function frameGradient(style, frameColor) {
    var base = safeColor(frameColor, 'var(--copper)');
    if (style === 'matte_flat') return 'linear-gradient(145deg,' + base + ',var(--copper-deep))';
    if (style === 'gilded_gradient' || style === 'embossed_sweep') {
      return 'linear-gradient(135deg,var(--copper-light) 0%,' + base + ' 38%,var(--copper-deep) 68%,var(--copper-light) 100%)';
    }
    if (style === 'gilded_relief_flow' || style === 'mastery_relief') {
      return 'linear-gradient(145deg,#F2D68E 0%,' + base + ' 32%,#5E4320 62%,#E8C86A 100%)';
    }
    return 'linear-gradient(145deg,#F5DC9A 0%,' + base + ' 45%,#7C5B2C 75%,#E8C86A 100%)';
  }
  function cardfaceVars(cosmetic) {
    var c = cosmetic || {};
    var p = isObj(c.palette) ? c.palette : {};
    var primary = safeColor(p.primary, 'var(--copper)');
    var secondary = safeColor(p.secondary, 'var(--master-brown-deep)');
    var accent = safeColor(p.accent, 'var(--copper-light)');
    var frame = frameGradient(c.frame_style, p.frame);
    var filter = safeFilter(p.filter);
    return '--cf-primary:' + primary + ';--cf-secondary:' + secondary +
      ';--cf-accent:' + accent + ';--cf-gem:' + primary + ';--cf-frame:' + frame + ';--cf-filter:' + filter + ';';
  }
  function cardbackStyle(cosmetic) {
    var c = cosmetic || {};
    var p = isObj(c.palette) ? c.palette : {};
    var a = isObj(c.art_manifest) ? c.art_manifest : {};
    var primary = safeColor(p.primary, 'var(--copper)');
    var secondary = safeColor(p.secondary, 'var(--master-brown-deep)');
    var accent = safeColor(p.accent, 'var(--copper-light)');
    var back = a.back;
    var img = (typeof back === 'string' && /^https?:\/\//i.test(back)) ? safeUrl(back) : '';
    if (!img && typeof c.art === 'string' && /^assets\/cardbacks\/[a-z0-9_]+\.jpg$/i.test(c.art)) img = safeUrl(c.art);
    var vector = 'radial-gradient(circle at 50% 42%,' + accent + '55 0%,transparent 46%),' +
      'repeating-linear-gradient(45deg,transparent 0 9px,' + accent + '22 9px 10px),' +
      'repeating-linear-gradient(-45deg,transparent 0 9px,' + accent + '22 9px 10px),' +
      'linear-gradient(155deg,' + primary + ' 0%,' + secondary + ' 72%)';
    var bg = img ? 'url(\'' + img + '\') center / cover no-repeat,' + vector : vector;
    return 'background:' + bg + ';border-color:' + frameGradient(c.frame_style, p.frame) + ';--cf-accent:' + accent + ';';
  }
  function previewCardData() {
    var list = arr(q().CARDS_JSON);
    if (!list.length && q().Core && q().Core.Data && q().Core.Data.cards) {
      var m = q().Core.Data.cards;
      list = Array.isArray(m) ? m : Object.keys(m).map(function (k) { return m[k]; });
    }
    var want = ['card.strike', 'card.dodge', 'card.potion', 'card.duel'];
    var out = [];
    for (var i = 0; i < want.length; i++) {
      var found = null;
      for (var j = 0; j < list.length; j++) {
        if (list[j] && list[j].name_key === want[i]) { found = list[j]; break; }
      }
      if (!found) found = list[i] || {};
      var l = lang();
      out.push({
        name: (l.cards && l.cards[found.name_key]) || found.name || '牌',
        effect: (l.card_effects && l.card_effects[found.name_key]) || found.effect || '',
        suit: found.suit || 'spade',
        rank: found.rank_label || found.rank || 'A',
        key: (found.key || String(found.name_key || '').replace(/^card\./, ''))
      });
    }
    return out;
  }
  var CAT_BY_KEY = {
    strike: 'strike', strike_fire: 'strike', strike_thunder: 'strike',
    dodge: 'dodge', heal: 'potion', wine: 'potion',
    duel: 'trick_normal', nanman: 'trick_normal', wanjian: 'trick_normal',
    taoyuan: 'trick_normal', wuzhong: 'trick_normal', shunshou: 'trick_normal',
    guohe: 'trick_normal', jiedao: 'trick_normal', wugu: 'trick_normal',
    starfall: 'trick_delay', reverse: 'trick_delay', paradox: 'trick_delay',
    nightfall: 'trick_delay', scorched: 'trick_delay', le: 'trick_delay', bing: 'trick_delay',
    crossbow: 'weapon', shotgun: 'weapon', revolver: 'weapon', gatling: 'weapon',
    iron_armor: 'armor', vine_armor: 'armor', holy_armor: 'armor', dragon_armor: 'armor',
    iron_horse: 'mount', wild_moto: 'mount', flame_moto: 'mount', wind_boat: 'mount'
  };
  function cfCategoryOf(key) {
    return CAT_BY_KEY[key] || null;
  }
  function cfArtUrl(cosmetic, key, variant) {
    var a = isObj(cosmetic && cosmetic.art_manifest) ? cosmetic.art_manifest : {};
    var cat = cfCategoryOf(key) || (a[key] ? key : (variant === 'hand' ? 'strike' : 'trick_normal'));
    return safeUrl(a[cat] || a.strike || a.trick_normal);
  }
  function cfCardHtml(cosmetic, card, variant, idx) {
    var c = cosmetic || {};
    var a = isObj(c.art_manifest) ? c.art_manifest : {};
    var artUrl = cfArtUrl(c, card.key, variant);
    var bg = artUrl
      ? 'background-image:linear-gradient(180deg,rgba(0,0,0,.12),rgba(0,0,0,.45)),url(\'' + artUrl + '\');'
      : '';
    var red = card.suit === 'heart' || card.suit === 'diamond' ? ' red' : '';
    var suitIcon = ({ spade: '♠', heart: '♥', club: '♣', diamond: '♦' })[card.suit] || '◆';
    var cls = variant === 'hand'
      ? 'card qbs-cf-card qbs-cf-anim qbs-cf-motion-' + esc(motionLevel(c))
      : 'tall-card game-card qbs-cf-card qbs-cf-anim qbs-cf-motion-' + esc(motionLevel(c));
    var eff = String(card.effect || '')
      .replace(/原【[^】]+】/g, '')
      .replace(/[◆♠♥♣♦]\s*[A-Z0-9]+\s*·?/g, '')
      .split(/[。；;]/)[0].trim().slice(0, 14);
    return '<div class="' + cls + '" data-cf-index="' + idx + '" data-motion-level="' + esc(motionLevel(c)) + '">' +
      '<div class="qbs-cf-frame"></div>' +
      '<div class="qbs-cf-art"><div class="qbs-cf-art-bg" style="' + bg + '"></div><div class="qbs-cf-fx"></div></div>' +
      '<span class="game-name">' + esc(card.name) + '</span>' +
      '<span class="game-suit' + red + '">' + suitIcon + '</span>' +
      '<span class="game-rank' + red + '">' + esc(card.rank) + '</span>' +
      '<div class="game-effect">' + esc(eff) + '</div>' +
    '</div>';
  }
  function cardfacePreviewHtml(cosmetic) {
    var c = cosmetic || {};
    var cards = previewCardData();
    var hand = '';
    for (var i = 0; i < 3; i++) hand += cfCardHtml(c, cards[i], 'hand', i);
    var center = cfCardHtml(c, cards[3], 'center', 3);
    return '<div class="qbs-cf-preview" style="' + esc(cardfaceVars(c)) + '">' +
      '<div class="qbs-cf-preview-hand">' + hand + '</div>' +
      '<div class="qbs-cf-preview-center">' + center + '</div>' +
      '<div class="qbs-cf-preview-caption">' + esc(c.name || '默认卡面') + ' · ' + esc(motionCn(motionLevel(c))) + '</div>' +
    '</div>';
  }

  /* ------------------------------ chrome -------------------------------- */
  function animateValue(node, from, to) {
    if (!node || !node.textContent) return;
    var a = num(from, to), b = num(to, 0);
    if (a === b) { node.textContent = String(b); return; }
    var dur = 400;
    var start = (G.performance && G.performance.now) ? G.performance.now() : Date.now();
    function step(now) {
      var t = Math.min(1, ((now - start) / dur));
      var ease = 1 - Math.pow(1 - t, 3);
      node.textContent = String(Math.round(a + (b - a) * ease));
      if (t < 1 && typeof requestAnimationFrame === 'function') requestAnimationFrame(step);
      else node.textContent = String(b);
    }
    if (typeof requestAnimationFrame === 'function') requestAnimationFrame(step);
    else node.textContent = String(b);
  }
  function syncTopCounters() {
    var coins = coinBalance(), points = pointsBalance();
    var cn = document.querySelector('[data-role="qbs-coin-value"]');
    var pn = document.querySelector('[data-role="qbs-point-value"]');
    if (ui.lastCoins == null) ui.lastCoins = coins;
    if (ui.lastPoints == null) ui.lastPoints = points;
    animateValue(cn, ui.lastCoins, coins);
    animateValue(pn, ui.lastPoints, points);
    ui.lastCoins = coins;
    ui.lastPoints = points;
    var icon = document.querySelector('[data-role="qbs-coin-icon"]');
    if (icon && coins !== 0) {
      icon.classList.remove('qbs-coin-bounce');
      void icon.offsetWidth;
      icon.classList.add('qbs-coin-bounce');
    }
  }
  function topBar(title, backAct, extra) {
    var coins = coinBalance(), points = pointsBalance();
    return '<div class="qbs-ec-topbar">' +
      '<button type="button" class="qbs-ec-btn qbs-ec-back" data-act="' + esc(backAct) + '">' + icon('back') + '<span>返回</span></button>' +
      '<h1 class="qbs-ec-title">' + esc(title) + '</h1>' +
      '<div class="qbs-ec-bar-right">' +
        (extra || '') +
        '<div class="qbs-ec-stat qbs-ec-coin"><span class="qbs-ec-stat-icon" data-role="qbs-coin-icon">' + icon('coin') + '</span>' +
          '<span class="qbs-ec-num" data-role="qbs-coin-value">' + coins + '</span></div>' +
        '<div class="qbs-ec-stat qbs-ec-point"><span class="qbs-ec-stat-icon">' + icon('gem') + '</span>' +
          '<span class="qbs-ec-num" data-role="qbs-point-value">' + points + '</span></div>' +
      '</div>' +
    '</div>';
  }
  function modalHtml(opts2) {
    var o = opts2 || {};
    return '<div class="qbs-ec-modal" data-role="qbs-ec-modal">' +
      '<div class="qbs-ec-modal-mask" data-act="' + esc(o.maskAct || 'shop-modal-close') + '"></div>' +
      '<div class="qbs-ec-modal-card">' +
        '<h2>' + esc(o.title || '确认') + '</h2>' +
        '<p class="qbs-ec-modal-body">' + (o.html || esc(o.text || '')) + '</p>' +
        '<div class="qbs-ec-modal-actions">' +
          '<button type="button" class="qbs-ec-btn qbs-ec-btn-ghost" data-act="' + esc(o.cancelAct || 'shop-modal-close') + '">' + esc(o.cancelText || '取消') + '</button>' +
          '<button type="button" class="qbs-ec-btn qbs-ec-btn-primary" data-act="' + esc(o.okAct || 'shop-modal-close') + '">' + esc(o.okText || '确认') + '</button>' +
        '</div>' +
      '</div>' +
    '</div>';
  }
  function screenShell(name, title, backAct, body, extra) {
    return '<div class="screen qbs-ec-screen qbs-ec-' + esc(name) + '">' +
      '<div class="qbs-ec-layer">' + topBar(title, backAct, extra) + body + '</div>' +
    '</div>';
  }
  function paint(html) {
    var el = rootEl();
    if (!el) return;
    el.innerHTML = html;
    try { syncTopCounters(); } catch (e) {}
    try { syncCheckinEntry(); } catch (e) {}
  }
  function clearPackTimers() {
    for (var i = 0; i < ui.pack.timers.length; i++) clearTimeout(ui.pack.timers[i]);
    ui.pack.timers = [];
  }
  function packStageTimer(fn, ms) {
    ui.pack.timers.push(setTimeout(function () {
      if (ui.current === 'pack') fn();
    }, ms));
  }

  /* ------------------------------- shop --------------------------------- */
  function shopDailyBar() {
    var L = led();
    var s = L && typeof L.getState === 'function' ? L.getState() : {};
    var d = isObj(s.daily) ? s.daily : {};
    var earned = num(d.coinsEarned, 0), cap = dayCap();
    var pct = Math.max(0, Math.min(100, Math.round(earned / Math.max(1, cap) * 100)));
    var seasons = ['all'].concat(freeSeasons());
    var optsSeason = seasons.map(function (sn) {
      return '<option value="' + esc(sn) + '"' + (ui.shop.season === sn ? ' selected' : '') + '>' +
        (sn === 'all' ? '全部赛季' : esc(sn)) + '</option>';
    }).join('');
    return '<div class="qbs-ec-daily">' +
      '<div class="qbs-ec-daily-label">今日可得金币 <b class="qbs-ec-num">' + earned + '</b>/<span class="qbs-ec-num">' + cap + '</span></div>' +
      '<div class="qbs-ec-daily-track"><div class="qbs-ec-daily-fill" style="width:' + pct + '%"></div></div>' +
      '<div class="qbs-ec-daily-filters">' +
        '<select class="qbs-ec-select" data-act="shop-filter" data-field="season">' + optsSeason + '</select>' +
        '<select class="qbs-ec-select" data-act="shop-filter" data-field="sort">' +
          '<option value="default"' + (ui.shop.sort === 'default' ? ' selected' : '') + '>默认排序</option>' +
          '<option value="price"' + (ui.shop.sort === 'price' ? ' selected' : '') + '>价格升序</option>' +
          '<option value="rating"' + (ui.shop.sort === 'rating' ? ' selected' : '') + '>评级优先</option>' +
        '</select>' +
      '</div>' +
    '</div>';
  }
  function shopViewSorted() {
    var L = led();
    var list = L && typeof L.getShopView === 'function' ? arr(L.getShopView()) : [];
    list = list.filter(function (h) { return h.shopEligible !== false; });
    if (ui.shop.season !== 'all') {
      list = list.filter(function (h) { return String(h.season || '').toLowerCase() === String(ui.shop.season).toLowerCase(); });
    }
    var rank = { 'S+': 0, S: 1, A: 2, B: 3 };
    var ord = { buyable: 0, insufficient: 1, free_slot: 2, owned: 3, locked: 4 };
    list.sort(function (a, b) {
      if (ui.shop.sort === 'price') return num(a.price, 0) - num(b.price, 0);
      if (ui.shop.sort === 'rating') return (rank[heroRating(a.heroId)] == null ? 9 : rank[heroRating(a.heroId)]) -
                                           (rank[heroRating(b.heroId)] == null ? 9 : rank[heroRating(b.heroId)]);
      var d = (ord[a.status] == null ? 9 : ord[a.status]) - (ord[b.status] == null ? 9 : ord[b.status]);
      return d !== 0 ? d : num(a.price, 0) - num(b.price, 0);
    });
    return list;
  }
  function shopCardHtml(h) {
    var st = h.status || 'buyable';
    var nm = heroName(h.heroId);
    var season = String(h.season || heroSeasonKey(h.heroId)).toUpperCase();
    var rating = heroRating(h.heroId);
    var badge = '';
    if (st === 'owned') badge = '<span class="qbs-ec-capsule qbs-ec-capsule-jade">已拥有</span>';
    else if (st === 'free_slot') badge = '<span class="qbs-ec-capsule qbs-ec-capsule-gold">选贤</span>';
    else if (st === 'locked') badge = '<span class="qbs-ec-capsule qbs-ec-capsule-gray">' + esc(season) + ' 开启</span>';
    else if (st === 'insufficient') {
      badge = '<span class="qbs-ec-price qbs-ec-price-short">' + icon('coin') + '<span class="qbs-ec-num">' + num(h.price, 0) + '</span></span>' +
        '<span class="qbs-ec-shortage">' + tr('差') + ' <b class="qbs-ec-num">' + num(h.shortage, 0) + '</b> · ' + tr('约') + ' <b class="qbs-ec-num">' +
          num(h.gamesEstimate, 0) + '</b> ' + tr('局可解锁') + '</span>' +
        '<button type="button" class="qbs-ec-go-match" data-act="shop-go-match">' + tr('去打一局') + '</button>';
    } else {
      badge = '<span class="qbs-ec-price">' + icon('coin') + '<span class="qbs-ec-num">' + num(h.price, 0) + '</span></span>' +
        '<span class="qbs-ec-estimate">约 <b class="qbs-ec-num">' + num(h.gamesEstimate, 0) + '</b> 局可解锁</span>';
    }
    var act = st === 'locked' ? '' : ' data-act="shop-detail" data-hero-id="' + esc(h.heroId) + '"';
    var sweep = ui.shop.sweepId === h.heroId ? '<div class="qbs-ec-gold-sweep"></div>' : '';
    return '<div class="qbs-ec-hero-card is-' + esc(st) + (ui.shop.unlockedId === h.heroId ? ' is-unlocked' : '') + '"' + act + '>' +
      '<div class="qbs-ec-hero-art-wrap" style="--season-color:' + seasonColor(season) + '">' + heroArtImg(h.heroId) +
        '<div class="qbs-ec-art-fallback"><span>' + esc(nm) + '</span></div>' +
      '</div>' +
      (st === 'locked' ? '<div class="qbs-ec-lock-veil">' + icon('lock') + '<span>' + esc(season) + ' 未开放</span></div>' : '') +
      '<div class="qbs-ec-hero-meta"><span class="qbs-ec-season-tag">' + esc(season) + '</span>' +
        (rating ? '<span class="qbs-ec-rating">' + esc(rating) + '</span>' : '') + '</div>' +
      '<div class="qbs-ec-hero-name">' + esc(nm) + '</div>' +
      '<div class="qbs-ec-hero-badge">' + badge + '</div>' + sweep +
    '</div>';
  }
  function shopDetailHtml() {
    var id = ui.shop.detailHeroId;
    if (!id) return '';
    var L = led();
    var item = null, view = L && typeof L.getShopView === 'function' ? arr(L.getShopView()) : [];
    for (var i = 0; i < view.length; i++) if (view[i].heroId === id) { item = view[i]; break; }
    if (!item) item = { heroId: id, price: 0, status: 'owned', gamesEstimate: 0, trialUsed: false };
    var l = lang();
    var hl = (l.heroes && l.heroes[id]) || {};
    var rating = heroRating(id);
    var skills = heroSkillRows(id);
    var skillsHtml = skills.length
      ? skills.map(function (s) {
          return '<div class="qbs-ec-skill-row"><div class="qbs-ec-skill-name">' + esc(s.name) + '</div>' +
            '<div class="qbs-ec-skill-text">' + esc(s.text) + '</div></div>';
        }).join('')
      : '<div class="qbs-ec-skill-text">暂无技能描述</div>';
    var stats = heroStats(id);
    var spec = q().SG40_SPEC;
    var radar = stats ? radarSvg(stats)
      : '<div class="qbs-ec-radar-empty">' + (String(id).indexOf('sg_') === 0 && spec && spec.stats
          ? 'SG40 六维暂缺 · 技能 ' + num(spec.stats.skill_total, 0) + ' / 英雄 ' + num(spec.stats.hero_total, 0)
          : '六维数据暂缺') + '</div>';
    var price = num(item.price, 0);
    var coins = coinBalance();
    var canBuy = item.status === 'buyable' || item.status === 'insufficient';
    var trialUsed = !!item.trialUsed;
    var btns = '<button type="button" class="qbs-ec-btn qbs-ec-btn-ghost" data-act="shop-detail-close">关闭</button>';
    if (canBuy) {
      btns += '<button type="button" class="qbs-ec-btn qbs-ec-btn-ghost" data-act="shop-try" data-hero-id="' + esc(id) + '"' +
        (trialUsed ? ' disabled' : '') + '>' + (trialUsed ? '已试用' : '先试用') + '</button>' +
        '<button type="button" class="qbs-ec-btn qbs-ec-btn-primary" data-act="shop-buy-confirm" data-hero-id="' + esc(id) + '">购买并解锁</button>';
    } else if (item.status === 'owned') {
      btns += '<button type="button" class="qbs-ec-btn qbs-ec-btn-primary" data-act="shop-go-codex">前往图鉴查看</button>';
    } else if (item.status === 'free_slot') {
      btns += '<button type="button" class="qbs-ec-btn qbs-ec-btn-primary" data-act="shop-free-select">前往选贤</button>';
    }
    var unlocked = ui.shop.unlockedId === id
      ? '<div class="qbs-ec-unlock-actions"><button type="button" class="qbs-ec-btn qbs-ec-btn-primary" data-act="shop-go-codex">前往图鉴查看</button>' +
        '<button type="button" class="qbs-ec-btn qbs-ec-btn-ghost" data-act="shop-go-match">立即对局</button></div>'
      : '';
    return '<div class="qbs-ec-detail" data-role="qbs-ec-detail">' +
      '<div class="qbs-ec-detail-art" style="--season-color:' + seasonColor(item.season) + '">' + heroArtImg(id, 'qbs-ec-detail-img') +
        '<div class="qbs-ec-art-fallback"><span>' + esc(heroName(id)) + '</span></div></div>' +
      '<div class="qbs-ec-detail-body">' +
        '<div class="qbs-ec-detail-head"><h2>' + esc(heroName(id)) + '</h2>' +
          '<span class="qbs-ec-detail-sub">' + esc(hl.title || heroTitle(id)) + ' · ' + esc(item.season) +
          (rating ? ' · ' + esc(rating) + ' 级' : '') + '</span></div>' +
        (hl.quote ? '<div class="qbs-ec-detail-quote">' + esc(hl.quote) + '</div>' : '') +
        '<div class="qbs-ec-detail-main">' +
          '<div class="qbs-ec-detail-skills"><h3>技能全文</h3>' + skillsHtml + '</div>' +
          '<div class="qbs-ec-detail-radar"><h3>六维评级</h3>' + radar + '</div>' +
        '</div>' +
        '<div class="qbs-ec-detail-foot">' +
          '<div class="qbs-ec-detail-price">' + (canBuy
            ? icon('coin') + ' <span class="qbs-ec-num">' + price + '</span> ' + tr('金币') +
              (price > coins ? ' <span class="qbs-ec-shortage">' + tr('差') + ' <b class="qbs-ec-num">' + (price - coins) + '</b></span>' +
                '<button type="button" class="qbs-ec-go-match" data-act="shop-go-match">' + tr('去打一局') + '</button>' :
               ' · ' + tr('约') + ' <b class="qbs-ec-num">' + num(item.gamesEstimate, 0) + '</b> ' + tr('局可解锁'))
            : '<span class="qbs-ec-capsule qbs-ec-capsule-jade">' + esc(tr(STATUS_CN[item.status] || '已拥有')) + '</span>') + '</div>' +
          '<div class="qbs-ec-detail-btns">' + btns + '</div>' + unlocked +
        '</div>' +
      '</div>' +
    '</div>';
  }
  function renderShop() {
    var L = led();
    var s = L && typeof L.getState === 'function' ? L.getState() : {};
    var freeDone = arr(s.freeSlots).length >= freeSeasons().length;
    var pending = ShopUI.packPending();
    var starter = L && typeof L.getStarterPackView === 'function' ? L.getStarterPackView() : null;
    var remind = starter && starter.remainingCount === 1 ? tr('还差 1 件') : '';
    var list = shopViewSorted();
    var cards = list.map(shopCardHtml).join('');
    var bottom = '<div class="qbs-ec-shop-bottom">' +
      '<button type="button" class="qbs-ec-btn qbs-ec-btn-limit' + (freeDone ? '' : ' has-dot') + '" data-act="shop-free-select">' +
        tr('限时：选贤') + (freeDone ? '（已完成 6/6）' : '（未完成 ' + arr(s.freeSlots).length + '/6）') + '</button>' +
      (pending ? '<button type="button" class="qbs-ec-btn qbs-ec-btn-gold has-dot" data-act="shop-claim-pack">' +
        tr('领取首发外观礼') + (remind ? ' · <span class="qbs-ec-pack-remind">' + remind + '</span>' : '') + '</button>' : '') +
      '<button type="button" class="qbs-ec-btn qbs-ec-btn-ghost" data-act="shop-checkin">' + tr('每日签到') + '</button>' +
      '<div class="qbs-ec-shop-links">' +
        '<button type="button" class="qbs-ec-btn qbs-ec-btn-ghost" data-act="shop-cosmetics">卡面 · 卡背 · 成就 · 签到</button>' +
        '<button type="button" class="qbs-ec-btn qbs-ec-btn-ghost" data-act="shop-go-codex">英雄图鉴</button>' +
      '</div>' +
    '</div>';
    var body = shopDailyBar() +
      '<div class="qbs-ec-shop-stage">' +
        '<div class="qbs-ec-shop-track" data-role="qbs-ec-shop-track">' + cards + '</div>' +
        '<div class="qbs-ec-vignette left"></div><div class="qbs-ec-vignette right"></div>' +
        '<button type="button" class="qbs-ec-arrow left" data-act="shop-scroll" data-dir="-1">‹</button>' +
        '<button type="button" class="qbs-ec-arrow right" data-act="shop-scroll" data-dir="1">›</button>' +
      '</div>' + bottom + shopDetailHtml() + (ui.shop.confirm ? renderShopConfirm() : '');
    paint(screenShell('shop', '英雄商城', 'shop-back', body));
  }
  function renderShopConfirm() {
    var c = ui.shop.confirm;
    var nm = heroName(c.heroId);
    return modalHtml({
      title: '购买确认',
      html: '花费 <b class="qbs-ec-num">' + num(c.price, 0) + '</b> 金币解锁【' + esc(nm) + '】？<br>当前 <b class="qbs-ec-num">' +
        num(c.current, 0) + '</b>，解锁后剩 <b class="qbs-ec-num">' + num(c.remaining, 0) + '</b>',
      okAct: 'shop-buy-yes', okText: '确认购买'
    });
  }

  /* ---------------------------- free-select ----------------------------- */
  function renderFreeSelect() {
    var L = led();
    var s = L && typeof L.getState === 'function' ? L.getState() : {};
    var seasons = freeSeasons();
    var submitted = arr(s.freeSlots).length >= seasons.length;
    var heroes = heroList();
    var body = '';
    if (submitted) {
      var cols = seasons.map(function (sn) {
        var hid = arr(s.freeSlots)[seasons.indexOf(sn)] || '';
        return '<div class="qbs-ec-free-owner">' +
          '<div class="qbs-ec-free-owner-art" style="--season-color:' + seasonColor(sn) + '">' + heroArtImg(hid) +
            '<div class="qbs-ec-art-fallback"><span>' + esc(heroName(hid)) + '</span></div></div>' +
          '<div class="qbs-ec-free-owner-name">' + esc(heroName(hid)) + '</div>' +
          '<div class="qbs-ec-free-owner-season">' + esc(sn) + ' · 已拥有</div>' +
        '</div>';
      }).join('');
      body = '<div class="qbs-ec-free-done"><h2>选贤已完成 · 6 席永久免费</h2>' +
        '<p>已提交不可更改、不可折金币。</p><div class="qbs-ec-free-owners">' + cols + '</div>' +
        '<button type="button" class="qbs-ec-btn qbs-ec-btn-primary" data-act="free-back">返回英雄商城</button></div>';
    } else {
      var allPicked = true;
      var columns = seasons.map(function (sn) {
        var pool = heroes.filter(function (h) { return String(h.season || '').toUpperCase() === String(sn).toUpperCase(); });
        var picked = ui.free.picks[sn] || null;
        if (!picked) allPicked = false;
        var cells = pool.map(function (h) {
          var hid = h.id || h.hero_id;
          var on = picked === hid;
          return '<button type="button" class="qbs-ec-free-pick' + (on ? ' is-selected' : '') + '" data-act="free-pick" data-season="' +
            esc(sn) + '" data-hero-id="' + esc(hid) + '">' +
            '<div class="qbs-ec-free-thumb" style="--season-color:' + seasonColor(sn) + '">' + heroArtImg(hid) +
              '<div class="qbs-ec-art-fallback"><span>' + esc(heroName(hid)) + '</span></div></div>' +
            '<span class="qbs-ec-free-pick-name">' + esc(heroName(hid)) + '</span>' +
            (on ? '<span class="qbs-ec-free-check">' + icon('check') + '</span>' : '') +
          '</button>';
        }).join('');
        return '<div class="qbs-ec-free-col"><div class="qbs-ec-free-col-head" style="--season-color:' + seasonColor(sn) + '">' +
          esc(sn) + ' · 选 1 名' + (picked ? '<em>已选 ' + esc(heroName(picked)) + '</em>' : '') + '</div>' +
          '<div class="qbs-ec-free-list">' + cells + '</div></div>';
      }).join('');
      body = '<div class="qbs-ec-free-intro">六个赛季每栏各选 1 名，共 6 名永久免费；确认前可无限重选，<b>确认后不可更改</b>。</div>' +
        '<div class="qbs-ec-free-grid">' + columns + '</div>' +
        '<div class="qbs-ec-free-foot"><span class="qbs-ec-free-count">已选 <b class="qbs-ec-num">' +
          Object.keys(ui.free.picks).filter(function (k) { return !!ui.free.picks[k]; }).length + '</b>/6</span>' +
          '<button type="button" class="qbs-ec-btn qbs-ec-btn-primary" data-act="free-confirm"' +
            (allPicked ? '' : ' disabled') + '>确认选贤</button></div>' +
        (ui.free.confirm ? modalHtml({
          title: '确认选贤', text: '确认后不可更改，且不可更换、不可折算金币。',
          okAct: 'free-confirm-yes', okText: '确认提交', maskAct: 'free-confirm-no', cancelAct: 'free-confirm-no'
        }) : '');
    }
    paint(screenShell('free-select', '限时 · 选贤', 'free-back', body));
  }

  /* ------------------------------ pack ---------------------------------- */
  function packPool() {
    var L = led();
    var ids = [];
    if (ui.pack.secondMode) {
      var pending = ShopUI.packPending();
      ids = pending && Array.isArray(pending.cosmeticIds) ? pending.cosmeticIds : [];
    } else {
      var step = ui.pack.step === 'cardback' ? 'cardback' : 'cardface';
      var view = L && typeof L.getStarterPackView === 'function' ? L.getStarterPackView() : null;
      var info = view && view[step];
      ids = info && Array.isArray(info.cosmeticIds) ? info.cosmeticIds : [];
    }
    var out = [];
    for (var i = 0; i < ids.length; i++) {
      var c = cosmeticById(ids[i]);
      if (c) out.push(c);
    }
    return out;
  }
  function packDust() {
    var out = '';
    for (var i = 1; i <= 12; i++) out += '<i class="qbs-pack-dust d' + i + '"></i>';
    return out;
  }
  function packStepBar() {
    if (ui.pack.secondMode) return '';
    var step = ui.pack.step;
    return '<div class="qbs-ec-pack-step">' +
      '<span class="' + (step === 'cardface' ? 'is-active' : 'is-done') + '">' + tr('① 选择卡面') + '</span>' +
      '<i class="qbs-ec-pack-step-line"></i>' +
      '<span class="' + (step === 'cardback' ? 'is-active' : '') + '">' + tr('② 选择卡背') + '</span>' +
    '</div>';
  }
  function packPreviewHtml(chosen) {
    if (ui.pack.step === 'cardback') {
      return chosen
        ? '<div class="qbs-cf-back-preview" style="' + esc(cardbackStyle(chosen)) + '"><div class="qbs-cf-back-inner"></div></div>'
        : '';
    }
    return chosen ? cardfacePreviewHtml(chosen) : '';
  }
  function packChooseHtml(pool) {
    if (ui.pack.claimedId) {
      return '<div class="qbs-ec-pack-choose">' + packStepBar() +
        '<div class="qbs-ec-pack-done"><span class="qbs-ec-seal">' + tr('已装备') + '</span>' +
        '<p>' + esc(ui.pack.doneMessage || (tr('已装备【') + cosmeticName(ui.pack.claimedId) + tr('】，下一局生效'))) + '</p>' +
        '<button type="button" class="qbs-ec-btn qbs-ec-btn-primary" data-act="pack-back">' + tr('返回主界面') + '</button></div></div>';
    }
    var key = ui.pack.step === 'cardback' ? 'selectedBackId' : 'selectedId';
    var selected = ui.pack[key] || (pool[0] && pool[0].cosmetic_id) || null;
    var chosen = null;
    for (var i = 0; i < pool.length; i++) if (pool[i].cosmetic_id === selected) { chosen = pool[i]; break; }
    if (!chosen) chosen = pool[0] || null;
    ui.pack[key] = chosen && chosen.cosmetic_id;
    var SP = cfg().starter_pack || {};
    var P = cfg().pack || {};
    var days = num(SP.pending_days, num(P.pending_days, 7));
    var remind = num(SP.remind_before_days, num(P.remind_before_days, 3));
    var isBack = ui.pack.step === 'cardback';
    var items = pool.map(function (c) {
      var on = c.cosmetic_id === ui.pack[key];
      var thumb = isBack
        ? '<div class="qbs-ec-pack-thumb qbs-ec-cb-thumb" style="' + esc(cardbackStyle(c)) + '"><div class="qbs-cf-back-inner"></div>' +
          (on ? '<span class="qbs-ec-pack-seal">已选中</span>' : '') + '</div>'
        : '<div class="qbs-ec-pack-thumb"><div class="qbs-cf-frame"></div>' +
          '<div class="qbs-cf-art"><div class="qbs-cf-art-bg" style="background-image:linear-gradient(180deg,rgba(0,0,0,.08),rgba(0,0,0,.4)),url(\'' +
          esc(cfArtUrl(c, 'strike', 'hand')) + '\')"></div></div>' +
          (on ? '<span class="qbs-ec-pack-seal">已选中</span>' : '') + '</div>';
      return '<button type="button" class="qbs-ec-pack-item' + (on ? ' is-selected is-picked' : '') +
        '" data-act="pack-pick" data-cosmetic-id="' + esc(c.cosmetic_id) + '"' +
        (isBack ? '' : ' style="' + esc(cardfaceVars(c)) + '"') + '>' + thumb +
        '<div class="qbs-ec-pack-item-name">' + esc(c.name) + '</div>' +
        '<div class="qbs-ec-pack-item-tier">' + esc(tierCn(c.tier)) + '</div>' +
      '</button>';
    }).join('');
    var title = ui.pack.secondMode ? tr('领取 50 局全体自选包 · 选择一套卡面')
      : (isBack ? tr('第二步：选择一张卡背 · 可先预览') : tr('第一步：选择一套卡面 · 可先预览真实牌面'));
    var L = led();
    var starter = L && typeof L.getStarterPackView === 'function' ? L.getStarterPackView() : null;
    return '<div class="qbs-ec-pack-choose">' + packStepBar() +
      '<div class="qbs-ec-pack-flip' + (ui.pack.flip ? ' is-flipping' : '') + '">' +
      '<div class="qbs-ec-pack-preview-side">' +
        '<div class="qbs-ec-pack-preview"><div class="qbs-ec-pack-title">' + title + '</div>' +
          (chosen ? packPreviewHtml(chosen) : '') +
          '<div class="qbs-ec-pack-note">' + tr('选中即得，不可退换、不可折算金币；两步完成后同时装备到当前主用英雄。') + '</div>' +
        '</div>' +
      '</div>' +
      '<div class="qbs-ec-pack-right">' +
        '<div class="qbs-ec-pack-count">' + tr('共') + ' <b class="qbs-ec-num">' + pool.length + '</b> ' + tr('套可选 · 有效期') + ' ' + days +
          ' ' + tr('天（到期前') + ' ' + remind + ' ' + tr('天提醒）') + '</div>' +
        '<div class="qbs-ec-pack-grid">' + items + '</div>' +
        '<div class="qbs-ec-pack-actions">' +
          '<button type="button" class="qbs-ec-btn qbs-ec-btn-primary" data-act="pack-confirm"' + (chosen ? '' : ' disabled') + '>' +
            tr(isBack ? '确认卡背并完成' : '确认卡面，翻面选卡背') + '</button>' +
          '<button type="button" class="qbs-ec-btn qbs-ec-btn-ghost" data-act="pack-defer">' + tr('稍后') + '</button>' +
        '</div>' +
      '</div></div>' +
      (ui.pack.confirm ? modalHtml({
        title: tr('确认选择'),
        html: tr('确认选择【' + esc(cosmeticName(ui.pack[key])) + '】？') + '<br>' +
          tr(isBack ? '确认后不可更换，两步完成后同时装备；下一局生效。' : '确认后不可更换，下一步翻面选择卡背；下一局生效。'),
        okAct: 'pack-confirm-yes', okText: tr('确认装备'), cancelAct: 'pack-confirm-no', maskAct: 'pack-confirm-no'
      }) : '') +
      (ui.pack.deferred ? '<div class="qbs-ec-pack-done"><p>' +
        (starter && starter.remainingCount === 1 ? '<span class="qbs-ec-pack-remind">' + tr('还差 1 件') + '</span> · ' : '') +
        tr('已存入「待领取」，主界面右上红点提示，有效期') + ' ' + days + ' ' + tr('天，到期前') + ' ' + remind + ' ' + tr('天提醒一次。') +
        '</p><button type="button" class="qbs-ec-btn qbs-ec-btn-primary" data-act="pack-back">' + tr('返回主界面') + '</button></div>' : '') +
    '</div>';
  }
  function renderPack() {
    var pool = packPool();
    var phase = ui.pack.phase;
    var body = '';
    if (phase === 1) {
      body = '<div class="qbs-ec-pack-stage p1" data-role="qbs-pack-stage-1">' +
        '<div class="qbs-pack-shake"><div class="qbs-pack-envelope"><div class="qbs-pack-crest">七步杀</div></div>' +
        '<div class="qbs-pack-dust-field">' + packDust() + '</div></div>' +
        '<div class="qbs-pack-caption">' + tr('首发外观礼 · 一次开包（卡面 1 + 卡背 1） · 落地') + '</div></div>';
    } else if (phase === 2) {
      var preview = pool.slice(0, 6).map(function (c, i) {
        var x = Math.round((i - 2.5) * 128);
        var y = Math.round(Math.abs(i - 2.5) * 24 - 130);
        return '<div class="qbs-pack-float" style="--x:' + x + 'px;--y:' + y + 'px;' + esc(cardfaceVars(c)) + '">' +
          '<div class="qbs-cf-frame"></div><div class="qbs-cf-art"><div class="qbs-cf-art-bg"></div></div>' +
          '<span class="qbs-pack-float-name">' + esc(c.name) + '</span></div>';
      }).join('');
      body = '<div class="qbs-ec-pack-stage p2" data-role="qbs-pack-stage-2">' +
        '<div class="qbs-pack-beam"></div><div class="qbs-pack-crack"></div>' +
        '<div class="qbs-pack-arc">' + preview + '</div>' +
        '<button type="button" class="qbs-ec-btn qbs-ec-btn-primary qbs-pack-expand" data-act="pack-expand">' + tr('全部展开') + '</button></div>';
    } else {
      body = packChooseHtml(pool);
    }
    body += '<button type="button" class="qbs-ec-pack-skip" data-act="pack-skip">' + tr('跳过演出') + '</button>';
    paint(screenShell('pack', tr('首发外观礼 · 卡面 + 卡背'), 'pack-back', body));
  }

  /* ----------------------------- cosmetics ------------------------------ */
  function cosTabBar() {
    var T = [
      { id: 'cardface', label: tr('卡面') }, { id: 'cardback', label: tr('卡背') },
      { id: 'checkin', label: tr('签到') }, { id: 'achievement', label: tr('成就') },
      { id: 'appearance', label: tr('外观') }, { id: 'studio', label: tr('工坊') }
    ];
    return '<div class="qbs-ec-tabs">' + T.map(function (t) {
      return '<button type="button" class="qbs-ec-tab' + (ui.cosmetics.tab === t.id ? ' is-active' : '') +
        '" data-act="cos-tab" data-tab="' + t.id + '">' + t.label + '</button>';
    }).join('') + '</div>';
  }
  function cosPickById(list, id) {
    for (var i = 0; i < list.length; i++) if (list[i].cosmetic_id === id) return list[i];
    return list[0] || null;
  }
  function cosPreviewBlock(c, type) {
    var inner = type === 'cardback'
      ? '<div class="qbs-cf-back-preview" style="' + esc(cardbackStyle(c)) + '"><div class="qbs-cf-back-inner"></div></div>'
      : (c ? cardfacePreviewHtml(c) : '<div class="qbs-ec-preview-empty">选择一套卡面查看真实牌面预览</div>');
    return '<div class="qbs-ec-cos-preview"><div class="qbs-ec-cos-preview-name">' +
      esc(c ? c.name : '默认外观') + '</div>' + inner +
      (c ? '<div class="qbs-ec-cos-preview-meta">' + esc(tierCn(c.tier)) + ' · ' + esc(motionCn(motionLevel(c))) +
        ' · ' + esc(unlockText(c)) + '</div>' : '') +
      '<div class="qbs-ec-cos-preview-hint">' +
        (type === 'cardback' ? '卡背对对手可见 · 卡面仅自己可见' : '卡面仅自己可见 · 牌名/花色/点数/效果始终在最上层可读') +
      '</div></div>';
  }
  function cosCardfaceTab() {
    var L = led();
    var catalog = L && typeof L.getCatalog === 'function' ? arr(L.getCatalog('cardface')) : [];
    var chosen = cosPickById(catalog, ui.cosmetics.selectedId);
    ui.cosmetics.selectedId = chosen && chosen.cosmetic_id;
    var groups = {};
    catalog.forEach(function (c) { (groups[c.tier] = groups[c.tier] || []).push(c); });
    var tiers = Object.keys(groups).sort(function (a, b) {
      return num(TIER_ORDER[a], 9) - num(TIER_ORDER[b], 9);
    });
    var grid = tiers.map(function (t) {
      var cardsHtml = groups[t].map(function (c) {
        var canBuy = (c.primary_channel === 'shop' || c.secondary_channel === 'shop') &&
          (c.tier === 'common' || c.tier === 'fine') && c.price_coins != null;
        var on = c.cosmetic_id === ui.cosmetics.selectedId;
        /* 唯一主渠道：每件藏品只渲染一个获取入口按钮，其余渠道不并列。 */
        var btn = c.equippedDefault
          ? '<button type="button" class="qbs-ec-mini-btn" data-act="cos-unequip" data-cosmetic-id="' + esc(c.cosmetic_id) + '">卸下</button>'
          : (c.owned
            ? '<button type="button" class="qbs-ec-mini-btn primary" data-act="cos-equip" data-cosmetic-id="' + esc(c.cosmetic_id) + '">装备</button>'
            : (canBuy
              ? '<button type="button" class="qbs-ec-mini-btn primary" data-act="cos-buy" data-cosmetic-id="' + esc(c.cosmetic_id) + '">购买 ' + num(c.price_coins, 0) + '</button>'
              : '<span class="qbs-ec-locked-tag">' + esc(unlockText(c)) + '</span>'));
        return '<div class="qbs-ec-cos-card qbs-cf-anim' + (on ? ' is-selected' : '') + '" data-act="cos-pick" data-cosmetic-id="' +
          esc(c.cosmetic_id) + '" style="' + esc(cardfaceVars(c)) + '">' +
          '<div class="qbs-ec-cos-thumb"><div class="qbs-cf-frame"></div>' +
            '<div class="qbs-cf-art"><div class="qbs-cf-art-bg" style="background-image:linear-gradient(180deg,rgba(0,0,0,.08),rgba(0,0,0,.4)),url(\'' +
            esc(cfArtUrl(c, 'strike', 'hand')) + '\')"></div><div class="qbs-cf-fx"></div></div>' +
            (c.equippedDefault ? '<span class="qbs-ec-equipped-tag">已装备</span>' : '') +
          '</div>' +
          '<div class="qbs-ec-cos-name">' + esc(c.name) + '</div>' +
          '<div class="qbs-ec-cos-meta">' + esc(motionCn(motionLevel(c))) + ' · ' + esc(unlockText(c)) + '</div>' +
          '<div class="qbs-ec-cos-foot">' + btn + '</div>' +
        '</div>';
      }).join('');
      return '<div class="qbs-ec-cos-group"><h3>' + esc(tierCn(t)) + ' <small>' + groups[t].length + ' 套</small></h3>' +
        '<div class="qbs-ec-cos-grid">' + cardsHtml + '</div></div>';
    }).join('');
    return '<div class="qbs-ec-cos-split">' + cosPreviewBlock(chosen, 'cardface') +
      '<div class="qbs-ec-cos-list">' + grid + '</div></div>';
  }
  function cosCardbackTab() {
    var L = led();
    var catalog = L && typeof L.getCatalog === 'function' ? arr(L.getCatalog('cardback')) : [];
    var chosen = cosPickById(catalog, ui.cosmetics.selectedId);
    ui.cosmetics.selectedId = chosen && chosen.cosmetic_id;
    var items = catalog.map(function (c) {
      var canBuy = (c.primary_channel === 'shop' || c.secondary_channel === 'shop') &&
        (c.tier === 'common' || c.tier === 'fine') && c.price_coins != null;
      var on = c.cosmetic_id === ui.cosmetics.selectedId;
      var btn = c.equippedDefault
        ? '<button type="button" class="qbs-ec-mini-btn" data-act="cos-unequip" data-cosmetic-id="' + esc(c.cosmetic_id) + '">卸下</button>'
        : (c.owned
          ? '<button type="button" class="qbs-ec-mini-btn primary" data-act="cos-equip" data-cosmetic-id="' + esc(c.cosmetic_id) + '">装备</button>'
          : (canBuy
            ? '<button type="button" class="qbs-ec-mini-btn primary" data-act="cos-buy" data-cosmetic-id="' + esc(c.cosmetic_id) + '">购买 ' + num(c.price_coins, 0) + '</button>'
            : '<span class="qbs-ec-locked-tag">' + esc(unlockText(c)) + '</span>'));
      return '<div class="qbs-ec-cos-card' + (on ? ' is-selected' : '') + '" data-act="cos-pick" data-cosmetic-id="' + esc(c.cosmetic_id) + '">' +
        '<div class="qbs-ec-cb-thumb" style="' + esc(cardbackStyle(c)) + '"><div class="qbs-cf-back-inner"></div>' +
          (c.equippedDefault ? '<span class="qbs-ec-equipped-tag">已装备</span>' : '') + '</div>' +
        '<div class="qbs-ec-cos-name">' + esc(c.name) + '</div>' +
        '<div class="qbs-ec-cos-meta">' + esc(tierCn(c.tier)) + ' · ' + esc(unlockText(c)) + '</div>' +
        '<div class="qbs-ec-cos-foot">' + btn + '</div>' +
      '</div>';
    }).join('');
    return '<div class="qbs-ec-cos-split">' + cosPreviewBlock(chosen, 'cardback') +
      '<div class="qbs-ec-cos-list"><div class="qbs-ec-cos-note">卡背对对手可见 · 熟练度 10 级解锁专属稀有卡背</div>' +
      '<div class="qbs-ec-cos-grid">' + items + '</div></div></div>';
  }
  function checkinDayIcon(d) {
    if (d.reward_type === 'random_hero') return '<span class="qbs-ck-ico qbs-ck-ico-hero">将</span>';
    if (d.reward_type === 'points') return '<span class="qbs-ck-ico qbs-ck-ico-point">' + icon('gem') + '</span>';
    if (d.reward_type === 'cosmetic') return '<span class="qbs-ck-ico qbs-ck-ico-skin">' + icon('gem') + '</span>';
    return '<span class="qbs-ck-ico qbs-ck-ico-coin">' + icon('coin') + '</span>';
  }
  function checkinDayAmount(d) {
    if (d.amount) return '×' + num(d.amount, 0);
    if (d.reward_type === 'random_hero') return tr('必得');
    return tr(d.label || '');
  }
  function checkinDayName(d) {
    if (d.reward_type === 'random_hero') return tr('随机英雄');
    if (d.reward_type === 'points') return tr('积分');
    if (d.reward_type === 'coins') return tr('金币');
    if (d.reward_type === 'cosmetic') return tr('外观');
    return tr(d.label || '奖励');
  }
  function checkinRevealHtml(r) {
    if (!r) return '';
    var isHero = r.reward_type === 'random_hero' && r.heroId;
    var isCoins = r.reward_type === 'coins' || num(r.coinsAdded, 0) > 0;
    var isPoints = r.reward_type === 'points' || num(r.pointsAdded, 0) > 0;
    var ico = isHero ? '<span class="qbs-ck-ico qbs-ck-ico-hero qbs-ck-reveal-hero">将</span>'
      : (isPoints && !isCoins ? '<span class="qbs-ck-ico qbs-ck-ico-point">' + icon('gem') + '</span>'
        : '<span class="qbs-ck-ico qbs-ck-ico-coin">' + icon('coin') + '</span>');
    var title = isHero ? tr('第 7 日大奖 · 随机英雄') : (r.reward_type === 'points' ? tr('签到成功 · 积分到账') : tr('签到成功'));
    var main = isHero ? ('「' + esc(r.heroName || r.heroId) + '」') : esc(checkinDayAmount({ reward_type: r.reward_type, amount: r.coinsAdded || r.pointsAdded || 0, label: r.message || '' }));
    var sub = isHero ? tr('已加入你的英雄池，可在选将时出战') : esc(r.message || '');
    return '<div class="qbs-ck-reveal-mask" data-act="cos-checkin-reveal-ok">' +
      '<div class="qbs-ck-reveal' + (isHero ? ' is-hero' : '') + '">' +
        '<div class="qbs-ck-reveal-glow"></div>' +
        '<div class="qbs-ck-reveal-title">' + esc(title) + '</div>' +
        '<div class="qbs-ck-reveal-ico">' + ico + '</div>' +
        '<div class="qbs-ck-reveal-main">' + main + '</div>' +
        '<div class="qbs-ck-reveal-sub">' + sub + '</div>' +
        '<button type="button" class="qbs-ec-btn qbs-ec-btn-primary qbs-ck-reveal-btn" data-act="cos-checkin-reveal-ok">' + tr('收下奖励') + '</button>' +
      '</div></div>';
  }
  function cosCheckinTab() {
    var L = led();
    var v = L && typeof L.getCheckinView === 'function' ? L.getCheckinView() : {};
    var C = cfg().checkin || {};
    var cycleDays = num(C.cycle_days, 7);
    // 七日签到：参考三国杀手游的"横排 7 格 + 今日高亮脉动 + 已领描金盖章 + 第 7 日大奖"
    var days = arr(v.daily).map(function (d, idx) {
      var done = d.status === 'done';
      var today = d.status === 'is-today';
      var isGrand = d.reward_type === 'random_hero';
      var cls = (done ? 'is-done ' : '') + (today ? 'is-today ' : '') + (isGrand ? 'is-grand ' : '');
      return '<div class="qbs-ec-checkin-day qbs-ck-day ' + cls + (idx === 6 ? 'is-last' : '') + '" data-day="' + num(d.day, 0) + '">' +
        '<div class="qbs-ck-day-top">' +
          '<span class="qbs-ck-day-num">' + tr('第') + num(d.day, 0) + tr('天') + '</span>' +
          (today ? '<span class="qbs-ck-today-tag">' + tr('今日') + '</span>' : '') +
          (done ? '<span class="qbs-ck-done-stamp">' + icon('check') + '</span>' : '') +
        '</div>' +
        '<div class="qbs-ck-day-body">' +
          '<div class="qbs-ck-ico-wrap">' + checkinDayIcon(d) + '</div>' +
          '<div class="qbs-ck-reward-name">' + esc(checkinDayName(d)) + '</div>' +
          '<div class="qbs-ck-reward-amt">' + esc(checkinDayAmount(d)) + '</div>' +
        '</div>' +
        '<div class="qbs-ck-day-foot">' + (done ? tr('已领取') : (today ? tr('可领取') : tr('待解锁'))) + '</div>' +
      '</div>';
    }).join('');
    var months = arr(v.monthly).map(function (m) {
      return '<div class="qbs-ec-checkin-month-item' + (m.claimed ? ' is-done' : '') + '">' +
        '<b>' + esc(tr('累计 ' + num(m.days, 0) + ' 天')) + '</b><span>' + esc(tr(m.label || '')) + '</span>' +
        (m.claimed ? '<em>' + tr('已领') + '</em>' : '') + '</div>';
    }).join('');
    var pct = Math.max(0, Math.min(100, Math.round(num(v.cycleDay, 0) / Math.max(1, cycleDays) * 100)));
    var choiceHtml = v.pendingChoice ? '<div class="qbs-ec-checkin-choice">' +
      '<p>' + tr('月度精制自选 · 请选择 1 件（有效期 7 天）') + '</p>' +
      '<div class="qbs-ec-checkin-choice-grid">' + arr(v.pendingChoice.cosmeticIds).map(function (id) {
        var c = cosmeticById(id);
        return c ? '<button type="button" class="qbs-ec-btn qbs-ec-btn-ghost" data-act="cos-checkin-choose" data-cosmetic-id="' +
          esc(id) + '">' + esc(c.name) + '</button>' : '';
      }).join('') + '</div></div>' : '';
    var thv = L && typeof L.getCheckinThemes === 'function' ? L.getCheckinThemes() : { current: 'classic', points: 0, themes: [] };
    var themeHtml = '<div class="qbs-ck-theme-bar">' +
      '<div class="qbs-ck-theme-title"><span>' + tr('签到主题') + '</span><em>' + tr('积分解锁 · 永久生效') + '</em></div>' +
      '<div class="qbs-ck-theme-list">' + arr(thv.themes).map(function (t) {
        var on = t.current, owned = t.owned;
        return '<button type="button" class="qbs-ck-theme' + (on ? ' is-current' : '') + (owned ? ' is-owned' : '') +
          '" data-act="cos-checkin-theme" data-theme-id="' + esc(t.id) + '">' +
          '<span class="qbs-ck-theme-dot qbs-ck-theme-dot--' + esc(t.id) + '"></span>' +
          '<span class="qbs-ck-theme-info"><b>' + esc(t.name) + '</b><em>' + esc(t.desc) + '</em></span>' +
          '<span class="qbs-ck-theme-price">' + (on ? tr('使用中') : (owned ? tr('点击使用') : (icon('gem') + '<b>' + num(t.price, 0) + '</b>'))) + '</span>' +
        '</button>';
      }).join('') + '</div></div>';
    return '<div class="qbs-ec-checkin-page qbs-ck-page qbs-ck-theme-' + esc(thv.current || 'classic') + '">' +
      '<div class="qbs-ck-head">' +
        '<div class="qbs-ck-head-left">' +
          '<div class="qbs-ck-title">' + tr('七日签到') + '</div>' +
          '<div class="qbs-ck-sub">' + tr('每日签到领金币、积分，连续签满 7 天必得随机英雄') + '</div>' +
        '</div>' +
        '<div class="qbs-ck-wallet">' +
          '<span class="qbs-ck-wallet-item">' + icon('coin') + '<b class="qbs-ec-num">' + num(v.coins, 0) + '</b></span>' +
          '<span class="qbs-ck-wallet-item">' + icon('gem') + '<b class="qbs-ec-num">' + num(v.points, 0) + '</b></span>' +
        '</div>' +
      '</div>' +
      '<div class="qbs-ec-checkin-progress qbs-ck-progress"><div class="qbs-ec-checkin-bar qbs-ck-bar"><div class="qbs-ec-checkin-fill qbs-ck-fill" style="width:' + pct + '%"></div></div>' +
        '<div class="qbs-ec-checkin-stat qbs-ck-stat">' + tr('本周期已签') + ' <b>' + num(v.cycleDay, 0) + '</b>/' + cycleDays +
          ' · ' + tr('累计签到') + ' <b>' + num(v.totalDays, 0) + '</b> ' + tr('天') + '</div></div>' +
      '<div class="qbs-ec-checkin-days qbs-ck-days">' + days + '</div>' +
      '<div class="qbs-ec-checkin-actions qbs-ck-actions">' +
        (v.canCheckin
          ? '<button type="button" class="qbs-ec-btn qbs-ec-btn-primary qbs-ck-sign-btn" data-act="cos-checkin"><span>' + tr('立即签到') + '</span></button>'
          : '<span class="qbs-ec-capsule qbs-ec-capsule-jade qbs-ck-signed">' + tr('今日已签到 · 明日再来') + '</span>') +
        (v.makeupAvailable ? '<button type="button" class="qbs-ec-btn qbs-ec-btn-ghost qbs-ck-makeup-btn" data-act="cos-checkin-makeup">' +
          tr('补签（本周剩余 ' + (num(v.makeupMax, 2) - num(v.makeupUsed, 0)) + ' 次）') + '</button>' : '') +
      '</div>' +
      '<div class="qbs-ck-month-wrap"><div class="qbs-ck-month-title">' + tr('月度累计奖励') + '</div><div class="qbs-ec-checkin-month qbs-ck-month">' + months + '</div></div>' +
      choiceHtml +
      themeHtml +
      '<div class="qbs-ec-checkin-note qbs-ck-note">' + tr('金币可购买英雄与卡面卡背，积分可用于工坊与签到主题；补签仅补累计天数，不消耗任何货币。') + '</div>' +
      checkinRevealHtml(ui.cosmetics.checkinReveal) +
    '</div>';
  }
  function isSpyAchievement(a) {
    var txt = String(a.group || '') + ' ' + JSON.stringify(a.condition || {}) + ' ' + String(a.name || '') + ' ' + String(a.desc || '');
    return /renegade|spy|traitor|内奸/i.test(txt);
  }
  function cosAchievementTab() {
    var L = led();
    var view = L && typeof L.getAchievementView === 'function' ? arr(L.getAchievementView()) : arr(q().ACHIEVEMENTS && q().ACHIEVEMENTS.achievements);
    var spies = view.filter(isSpyAchievement);
    var others = view.filter(function (a) { return !isSpyAchievement(a); });
    function row(a) {
      var pct = a.target > 0 ? Math.max(0, Math.min(100, Math.round(num(a.progress, 0) / num(a.target, 1) * 100))) : (a.unlocked ? 100 : 0);
      var reward = '<span class="qbs-ec-ach-reward">' + icon('coin') + '<b class="qbs-ec-num">' + num(a.reward_coins, 0) + '</b>' +
        (a.reward_cosmetic_id ? ' + 卡面「' + esc(cosmeticName(a.reward_cosmetic_id)) + '」' : '') + '</span>';
      return '<div class="qbs-ec-ach-row' + (a.unlocked ? ' is-done' : '') + '">' +
        '<div class="qbs-ec-ach-badge qbs-cf-motion-L1"><div class="qbs-ec-ach-badge-art"></div></div>' +
        '<div class="qbs-ec-ach-info"><div class="qbs-ec-ach-head"><b>' + esc(a.name) + '</b>' +
          '<span class="qbs-ec-ach-tier">' + esc(tierCn(a.tier)) + '</span>' +
          '<span class="qbs-ec-ach-desc">' + esc(a.desc || '') + '</span></div>' +
          '<div class="qbs-ec-ach-track"><div class="qbs-ec-ach-fill" style="width:' + pct + '%"></div></div>' +
          '<div class="qbs-ec-ach-foot"><span>进度 <b class="qbs-ec-num">' + num(a.progress, 0) + '</b>/<b class="qbs-ec-num">' + num(a.target, 0) + '</b>' +
            (a.remaining > 0 ? ' · 还差 <b class="qbs-ec-num">' + num(a.remaining, 0) + '</b>' : ' · 已达成') + '</span>' +
            (a.unlocked ? reward : '<span class="qbs-ec-ach-locked">达成后发放金币与卡面</span>') + '</div>' +
        '</div>' +
      '</div>';
    }
    return '<div class="qbs-ec-ach-wrap">' +
      (spies.length ? '<div class="qbs-ec-ach-section spy"><h3>内奸组 · 置顶</h3>' + spies.map(row).join('') + '</div>' : '') +
      '<div class="qbs-ec-ach-section"><h3>全部成就（' + view.length + ' 条）</h3>' + others.map(row).join('') + '</div>' +
    '</div>';
  }
  function cosAppearanceTab() {
    var L = led();
    var s = L && typeof L.getState === 'function' ? L.getState() : {};
    var heroIds = arr(s.ownedHeroes).concat(arr(s.freeSlots));
    if (ui.cosmetics.selectedHeroId && ui.cosmetics.selectedHeroId !== 'default') heroIds.push(ui.cosmetics.selectedHeroId);
    var uniq = [];
    heroIds.forEach(function (id) { if (id && uniq.indexOf(id) < 0) uniq.push(id); });
    var heroId = ui.cosmetics.selectedHeroId;
    if (heroId !== 'default' && uniq.indexOf(heroId) < 0) heroId = uniq[0] || 'default';
    ui.cosmetics.selectedHeroId = heroId;
    var app = L && typeof L.getAppearance === 'function' ? L.getAppearance(heroId === 'default' ? null : heroId) : { cardface: null, cardback: null };
    var options = '<option value="default"' + (heroId === 'default' ? ' selected' : '') + '>全部英雄（默认外观）</option>' +
      uniq.map(function (id) {
        return '<option value="' + esc(id) + '"' + (heroId === id ? ' selected' : '') + '>' + esc(heroName(id)) + '</option>';
      }).join('');
    function slotHtml(slot) {
      var c = app[slot] || null;
      var label = slot === 'cardface' ? '卡面槽' : '卡背槽';
      var vis = slot === 'cardface' ? '仅自己可见' : '对手可见';
      var preview = c ? (slot === 'cardface' ? cardfacePreviewHtml(c) :
        '<div class="qbs-cf-back-preview" style="' + esc(cardbackStyle(c)) + '"><div class="qbs-cf-back-inner"></div></div>')
        : '<div class="qbs-ec-preview-empty">默认外观（未装备）</div>';
      return '<div class="qbs-ec-app-slot"><div class="qbs-ec-app-slot-head"><b>' + label + '</b><span>' + vis + '</span></div>' +
        '<div class="qbs-ec-app-slot-body">' + preview + '</div>' +
        '<div class="qbs-ec-app-slot-foot"><span>' + esc(c ? c.name : '默认') + '</span>' +
          (c ? '<button type="button" class="qbs-ec-btn qbs-ec-btn-ghost" data-act="cos-unequip" data-slot="' + slot + '">卸下</button>' : '') +
          '<button type="button" class="qbs-ec-btn qbs-ec-btn-primary" data-act="cos-equip-all" data-slot="' + slot + '">一键装备到全部英雄</button>' +
        '</div></div>';
    }
    return '<div class="qbs-ec-app-wrap">' +
      '<div class="qbs-ec-app-bar"><label>选择英雄 <select class="qbs-ec-select" data-act="cos-hero">' + options + '</select></label>' +
        '<span class="qbs-ec-app-note">立即生效于展示，下一局生效于对局，局中禁止换皮；卡面仅自己可见、卡背对手可见。</span></div>' +
      '<div class="qbs-ec-app-slots">' + slotHtml('cardface') + slotHtml('cardback') + '</div>' +
    '</div>';
  }
  function cosStudioTab() {
    var E = cfg();
    var studio = E.studio || {};
    var cp = studio.cost_points || {};
    var templates = arr(studio.templates);
    var st = ui.cosmetics.studio;
    var costRows = [
      { k: 'cardback_static', label: '生成卡背静态', v: cp.cardback_static },
      { k: 'cardface_static', label: '生成卡面静态', v: cp.cardface_static },
      { k: 'motion_rare', label: '加动效（稀有级）', v: cp.motion_rare },
      { k: 'motion_epic', label: '加动效（史诗级）', v: cp.motion_epic }
    ].map(function (r) {
      return '<div><span>' + r.label + '</span><b class="qbs-ec-num">' + num(r.v, 0) + '</b> 积分</div>';
    }).join('');
    var tpls = templates.map(function (t, i) {
      return '<button type="button" class="qbs-ec-tpl" data-act="cos-studio-template" data-index="' + i + '">' +
        '<b>' + esc(t.name || ('模板 ' + (i + 1))) + '</b><span>' + esc(t.prompt || '') + '</span></button>';
    }).join('');
    var result = st.result && st.result.ok
      ? '<div class="qbs-ec-studio-result"><b>生成成功</b> · ' + esc(cosmeticName(st.result.cosmeticId)) +
        '<button type="button" class="qbs-ec-btn qbs-ec-btn-primary" data-act="cos-studio-equip">装备卡背</button></div>'
      : (st.error ? '<div class="qbs-ec-studio-error">' + esc(st.error) + ' · <b>未扣积分</b></div>' : '');
    return '<div class="qbs-ec-studio-wrap">' +
      '<div class="qbs-ec-studio-side"><h3>积分余额</h3><div class="qbs-ec-studio-points">' + icon('gem') +
        '<span class="qbs-ec-num">' + pointsBalance() + '</span> 积分</div>' +
        '<p>全部积分，无充值入口；仅由对局产出。</p><h3>消耗表</h3><div class="qbs-ec-studio-costs">' + costRows + '</div></div>' +
      '<div class="qbs-ec-studio-main"><h3>官方风格模板</h3><div class="qbs-ec-studio-tpls">' + tpls + '</div>' +
        '<label class="qbs-ec-field">主题<input type="text" data-act="cos-studio-theme" value="' + esc(st.theme) + '" placeholder="如：S2 丛林秘宝"></label>' +
        '<label class="qbs-ec-field">自定提示词<textarea data-act="cos-studio-prompt" rows="3" placeholder="输入卡背意象，禁止文字/水印/他人肖像">' + esc(st.prompt) + '</textarea></label>' +
        '<div class="qbs-ec-studio-actions"><button type="button" class="qbs-ec-btn qbs-ec-btn-primary" data-act="cos-studio-generate"' +
          (st.busy ? ' disabled' : '') + '>' + (st.busy ? '生成中…' : '生成卡背（' + num(cp.cardback_static, 60) + ' 积分）') + '</button>' +
          '<span>服务未部署或含违禁词时不扣积分并明确提示</span></div>' + result +
      '</div>' +
    '</div>';
  }
  function renderCosmetics() {
    var tab = ui.cosmetics.tab;
    var body = '';
    if (tab === 'cardface') body = cosCardfaceTab();
    else if (tab === 'cardback') body = cosCardbackTab();
    else if (tab === 'checkin') body = cosCheckinTab();
    else if (tab === 'achievement') body = cosAchievementTab();
    else if (tab === 'appearance') body = cosAppearanceTab();
    else body = cosStudioTab();
    if (ui.cosmetics.confirm) {
      body += modalHtml({
        title: ui.cosmetics.confirm.title || '确认卸下',
        text: ui.cosmetics.confirm.text || '确认卸下后回到默认外观？',
        okAct: 'cos-confirm-yes', okText: '确认', cancelAct: 'cos-confirm-no', maskAct: 'cos-confirm-no'
      });
    }
    paint(screenShell('cosmetics', '卡面 · 卡背 · 成就 · 外观 · 工坊', 'cos-back', body + cosTabBar()));
  }

  /* ---------------------------- settlement ------------------------------ */
  function breakdownRows(list) {
    return arr(list).map(function (item) {
      if (typeof item === 'string') return '<div class="qbs-ec-detail-line"><span>' + esc(item) + '</span></div>';
      var val = num(item.value != null ? item.value : (item.amount != null ? item.amount : item.coins), 0);
      return '<div class="qbs-ec-detail-line"><span>' + esc(item.label || item.name || item.key || '') + '</span>' +
        '<b class="qbs-ec-num' + (val < 0 ? ' neg' : '') + '">' + (val > 0 ? '+' : '') + val + '</b></div>';
    }).join('');
  }
  function renderSettlement(report, result) {
    report = report || {};
    result = result || {};
    var coins = num(result.coins, 0), points = num(result.points, 0);
    var achs = arr(result.achievements);
    var achHtml = achs.length ? '<div class="qbs-ec-settle-ach"><h4>达成成就（' + achs.length + '）</h4>' +
      achs.map(function (a) {
        return '<div class="qbs-ec-settle-ach-card qbs-cf-motion-L1">' +
          '<b>' + esc(a.name || a.achievement_id) + '</b>' +
          '<span>' + icon('coin') + '<b class="qbs-ec-num">' + num(a.reward_coins, 0) + '</b>' +
          (a.reward_cosmetic_id ? ' · 卡面「' + esc(cosmeticName(a.reward_cosmetic_id)) + '」' : '') + '</span></div>';
      }).join('') + '</div>' : '';
    var cap = result.capReason
      ? '<div class="qbs-ec-settle-cap">' + esc(result.capReason) + '</div>'
      : (result.dayCapReached ? '<div class="qbs-ec-settle-cap">今日已达上限，明日 0 点重置</div>' : '');
    var packBtn = result.packTriggered
      ? '<button type="button" class="qbs-ec-btn qbs-ec-btn-gold" data-act="settle-pack">' +
        tr(result.packTriggered === 'second' ? '领取 50 局全体自选包' : '领取首发外观礼（卡面 + 卡背）') + '</button>'
      : '';
    return '<div class="qbs-ec-settle" data-role="qbs-settle">' +
      '<div class="qbs-ec-settle-head"><h2>本局结算</h2>' +
        '<div class="qbs-ec-settle-total">' + icon('coin') + '<b class="qbs-ec-num">' + coins + '</b> 金币</div>' +
        '<div class="qbs-ec-settle-points">' + icon('gem') + ' 积分获得 <b class="qbs-ec-num">' + points + '</b></div>' +
      '</div>' +
      cap +
      '<button type="button" class="qbs-ec-settle-toggle" data-act="settle-detail">收益明细 ▾</button>' +
      '<div class="qbs-ec-settle-drawer" data-role="qbs-settle-drawer">' +
        '<h4>金币明细</h4>' + breakdownRows(result.breakdown) +
        '<h4>积分明细</h4>' + breakdownRows(result.pointsBreakdown) +
      '</div>' +
      achHtml +
      '<div class="qbs-ec-settle-actions">' + packBtn +
        '<button type="button" class="qbs-ec-btn qbs-ec-btn-ghost" data-act="settle-menu">返回主界面</button>' +
        '<button type="button" class="qbs-ec-btn qbs-ec-btn-primary" data-act="settle-close">完成</button>' +
      '</div>' +
    '</div>';
  }

  /* ---------------------------- public API ------------------------------ */
  function checkinEntryHtml() {
    var L = led();
    var cv = L && typeof L.getCheckinView === 'function' ? L.getCheckinView() : {};
    var sp = L && typeof L.getStarterPackView === 'function' ? L.getStarterPackView() : null;
    var remind = sp && sp.remainingCount === 1 ? tr('还差 1 件') : '';
    var dot = cv.canCheckin !== false;
    return '<button type="button" class="qbs-ec-checkin-entry' + (dot ? '' : ' is-done') + '" data-act="cos-checkin-entry">' +
      tr('签到') +
      '<i class="qbs-ec-checkin-dot' + (dot ? '' : ' is-hidden') + '"' + (dot ? '' : ' hidden') + '></i>' +
      (sp && sp.needRemind ? '<i class="qbs-ec-pack-dot' + (remind ? '' : ' is-hidden') + '"' + (remind ? '' : ' hidden') + '></i>' : '') +
      (remind ? '<span class="qbs-ec-pack-remind">' + remind + '</span>' : '') +
    '</button>';
  }
  function openCheckin() {
    sfx('button');
    if (q().Main && typeof q().Main.showEconomy === 'function') {
      q().Main.showEconomy('cosmetics', { tab: 'checkin' });
    } else {
      ShopUI.renderScreen('cosmetics', { tab: 'checkin' });
    }
  }
  function syncCheckinEntry() {
    try {
      if (!document || !document.body) return;
      var node = document.getElementById('qbs-ec-checkin-entry');
      var menuVisible = !ui.current || ui.current === 'menu' || ui.current === 'settlement';
      if (!node) {
        if (!menuVisible) return;
        node = document.createElement('div');
        node.id = 'qbs-ec-checkin-entry';
        document.body.appendChild(node);
      }
      node.innerHTML = checkinEntryHtml();
      node.style.display = menuVisible ? '' : 'none';
      if (!node._qbsBound) {
        node._qbsBound = true;
        node.addEventListener('click', function (e) {
          var t = e && e.target;
          if (t && t.closest && t.closest('[data-act="cos-checkin-entry"]')) openCheckin();
        });
      }
    } catch (e) {}
  }
  function goMenu() {
    ui.current = null;
    ui.pack.phase = 1;
    syncCheckinEntry();
    if (typeof opts.onShowMenu === 'function') { safeCall(opts.onShowMenu); return; }
    try {
      if (q().Main && typeof q().Main.showMenu === 'function') q().Main.showMenu();
    } catch (e) {}
  }
  ShopUI.renderCheckinEntry = checkinEntryHtml;
  ShopUI.syncCheckinEntry = syncCheckinEntry;
  ShopUI.install = function (o) {
    o = o || {};
    opts.rootEl = o.rootEl || document.getElementById('app');
    opts.sfx = o.sfx || null;
    opts.broadcast = o.broadcast || null;
    opts.onStartMatch = o.onStartMatch || null;
    opts.onShowMenu = o.onShowMenu || null;
    opts.onBackToCodex = o.onBackToCodex || null;
    ui.lastCoins = null;
    ui.lastPoints = null;
    syncCheckinEntry();
    return ShopUI;
  };
  /* ============================ 战绩回放中心 (V6) ============================ */
  function stModeName(m) {
    return m === 'duel' ? '双人对战' : (m === 'identity5' ? '五人身份局' : (m === 'identity8' ? '八人身份局' : String(m || '对局')));
  }
  function stIdentityName(id) {
    return id === 'lord' ? '主公' : (id === 'loyalist' ? '忠臣' : (id === 'rebel' ? '反贼' : (id === 'traitor' || id === 'renegade' ? '内奸' : '单挑')));
  }
  function stPct(a, b) { return b > 0 ? Math.round(a / b * 100) : 0; }
  function stOne(v) { return v > 0 ? (Math.round(v * 10) / 10) : 0; }
  function stDate(ts) {
    try {
      var d = new Date(ts);
      var p = function (n) { return (n < 10 ? '0' : '') + n; };
      return (d.getMonth() + 1) + '/' + d.getDate() + ' ' + p(d.getHours()) + ':' + p(d.getMinutes());
    } catch (e) { return ''; }
  }
  function statsData() {
    var L = led();
    var s = (L && typeof L.getState === 'function') ? (L.getState() || {}) : {};
    var hist = [];
    try { var h = L && L.getMatchHistory ? L.getMatchHistory() : null; hist = (h && h.list) || []; } catch (e) {}
    var ai = q().AI_STATS || {};
    return { s: s, player: hist, ai: ai };
  }
  function stAgg(list, keyFn) {
    var map = {};
    list.forEach(function (r) {
      var k = keyFn(r);
      if (!map[k]) map[k] = { key: k, games: 0, wins: 0, damage: 0, kills: 0, score: 0, mvp: 0, rounds: 0, rescues: 0, dodges: 0 };
      var m = map[k];
      m.games++; if (r.won) m.wins++;
      m.damage += num(r.damage, 0); m.kills += num(r.kills, 0); m.score += num(r.score, 0);
      m.mvp += r.mvp ? 1 : 0; m.rounds += num(r.rounds, 0);
      m.rescues += num(r.rescues, 0); m.dodges += num(r.dodges, 0);
    });
    return Object.keys(map).map(function (k) { return map[k]; }).sort(function (a, b) { return b.games - a.games; });
  }
  function stCard(label, value, cls) {
    return '<div class="qbs-st-metric' + (cls ? ' ' + cls : '') + '"><b>' + esc(String(value)) + '</b><span>' + esc(label) + '</span></div>';
  }
  function stPlayerOverview(d) {
    var c = d.s.career || {};
    var n = num(c.games, 0);
    var avg = function (v) { return n > 0 ? stOne(num(v, 0) / n) : 0; };
    var heroList = stAgg(d.player, function (r) { return r.heroId || 'unknown'; });
    return '<div class="qbs-st-grid6">' +
      stCard('场均伤害', avg(c.damage), 'c-orange') +
      stCard('场均评分', avg(c.score), 'c-gold') +
      stCard('场均击杀', avg(c.kills), 'c-cyan') +
      stCard('场均回合', avg(c.rounds), 'c-blue') +
      stCard('场均救援', avg(c.rescues), 'c-green') +
      stCard('场均闪避', avg(c.dodges), 'c-purple') +
      '</div>' +
      '<div class="qbs-st-note">基于你的 ' + n + ' 场真实对局 · MVP 率 ' + stPct(num(c.mvp, 0), n) + '% · 存活率 ' + stPct(num(c.survived, 0), n) + '%' +
      (heroList.length ? ' · 常用英雄 ' + esc(heroName(heroList[0].key)) : '') + '</div>';
  }
  function stPlayerList(d) {
    if (!d.player.length) return '<div class="qbs-st-empty">还没有真实对局记录，完成一局对战即可在这里查看战绩与回放。</div>';
    return '<div class="qbs-st-list">' + d.player.map(function (r, i) {
      return '<button class="qbs-st-row' + (r.won ? ' is-win' : ' is-lose') + '" data-act="stats-open-replay" data-src="player" data-idx="' + i + '">' +
        '<span class="qbs-st-row-hero">' + esc(r.heroName || heroName(r.heroId)) + '</span>' +
        '<span class="qbs-st-row-mode">' + esc(stModeName(r.mode)) + ' · ' + esc(stIdentityName(r.identity)) + '</span>' +
        '<span class="qbs-st-row-res">' + (r.won ? '胜' : '负') + '</span>' +
        '<span class="qbs-st-row-kda">伤害 ' + num(r.damage, 0) + ' · 击杀 ' + num(r.kills, 0) + '</span>' +
        '<span class="qbs-st-row-score">评分 ' + num(r.score, 0) + (r.mvp ? ' · MVP' : '') + '</span>' +
        '<span class="qbs-st-row-time">' + esc(stDate(r.ts)) + ' · ' + num(r.rounds, 1) + ' 回合</span>' +
        '</button>';
    }).join('') + '</div>';
  }
  function stPlayerHeroes(d) {
    var list = stAgg(d.player, function (r) { return r.heroId || 'unknown'; });
    if (!list.length) return '<div class="qbs-st-empty">暂无英雄数据，完成对战后自动统计。</div>';
    return '<div class="qbs-st-hero-list">' + list.map(function (m) {
      var wr = stPct(m.wins, m.games);
      return '<div class="qbs-st-hero">' +
        '<div class="qbs-st-hero-name">' + esc(heroName(m.key)) + '<em>' + m.games + ' 局</em></div>' +
        '<div class="qbs-st-bar"><i style="width:' + wr + '%"></i></div>' +
        '<div class="qbs-st-hero-meta"><span>胜率 <b>' + wr + '%</b></span><span>击杀 ' + stOne(m.kills) + '</span><span>评分 ' + stOne(m.score / m.games) + '</span><span>MVP ' + m.mvp + '</span></div>' +
        '</div>';
    }).join('') + '</div>';
  }
  function stBreakdown(list, title) {
    if (!list.length) return '<div class="qbs-st-empty">暂无数据。</div>';
    return '<div class="qbs-st-hero-list">' + list.map(function (m) {
      var wr = stPct(m.wins, m.games);
      return '<div class="qbs-st-hero">' +
        '<div class="qbs-st-hero-name">' + esc(m.label || m.key) + '<em>' + m.games + ' 局</em></div>' +
        '<div class="qbs-st-bar"><i style="width:' + wr + '%"></i></div>' +
        '<div class="qbs-st-hero-meta"><span>胜率 <b>' + wr + '%</b></span><span>场均评分 ' + stOne(m.score / m.games) + '</span><span>场均击杀 ' + stOne(m.kills / m.games) + '</span></div>' +
        '</div>';
    }).join('') + '</div>';
  }
  function stAiPanel(d) {
    var ai = d.ai || {};
    var sum = ai.summary || {};
    var recs = Array.isArray(ai.recent) ? ai.recent : [];
    var heroList = Array.isArray(ai.heroes) ? ai.heroes : [];
    var total = num(sum.total, 0);
    if (!total) return '<div class="qbs-st-empty">AI 每日试玩数据尚未生成：首次定时任务运行后，这里会展示每日 1000 局（双人/五人/八人）的胜率、英雄与对局回放。</div>';
    var byMode = sum.byMode || {};
    var modeRow = ['duel', 'identity5', 'identity8'].map(function (m) {
      var x = byMode[m] || {};
      return '<div class="qbs-st-mode-cell"><b>' + esc(stModeName(m)) + '</b><span>' + num(x.games, 0) + ' 局</span><em>均回合 ' + stOne(x.avgRounds) + ' · 均评分 ' + stOne(x.avgScore) + ' · 均击杀 ' + stOne(x.avgKills) + '</em></div>';
    }).join('');
    var updated = ai.updatedAt ? stDate(ai.updatedAt) : '';
    return '<div class="qbs-st-grid6">' +
      stCard('日均试玩局数', total, 'c-gold') +
      stCard('双人局', num((byMode.duel || {}).games, 0), 'c-orange') +
      stCard('五人局', num((byMode.identity5 || {}).games, 0), 'c-cyan') +
      stCard('八人局', num((byMode.identity8 || {}).games, 0), 'c-blue') +
      stCard('平均回合', stOne(sum.avgRounds), 'c-green') +
      stCard('平均评分', stOne(sum.avgScore), 'c-purple') +
      '</div>' +
      '<div class="qbs-st-note">AI 全量试玩（含 AI）× 每日 1000 局 · 累计 ' + num(ai.allTimeTotal, total) + ' 局 · 最近更新 ' + esc(updated || '—') + ' · 仅计入全量列，不影响个人对战记录</div>' +
      '<div class="qbs-st-modes">' + modeRow + '</div>' +
      '<div class="qbs-st-sec-title">英雄胜率 / 出场排行（AI）</div>' +
      (heroList.length ? '<div class="qbs-st-hero-list">' + heroList.slice(0, 20).map(function (h) {
        var wr = stPct(num(h.wins, 0), num(h.games, 0));
        return '<div class="qbs-st-hero">' +
          '<div class="qbs-st-hero-name">' + esc(h.heroName || heroName(h.heroId)) + '<em>' + num(h.games, 0) + ' 局</em></div>' +
          '<div class="qbs-st-bar"><i style="width:' + wr + '%"></i></div>' +
          '<div class="qbs-st-hero-meta"><span>胜率 <b>' + wr + '%</b></span><span>场均击杀 ' + stOne(h.avgKills) + '</span><span>场均评分 ' + stOne(h.avgScore) + '</span></div>' +
          '</div>';
      }).join('') + '</div>' : '<div class="qbs-st-empty">暂无英雄统计。</div>') +
      '<div class="qbs-st-sec-title">AI 试玩对局回放（最近 ' + recs.length + ' 局）</div>' +
      (recs.length ? '<div class="qbs-st-list">' + recs.map(function (r, i) {
        return '<button class="qbs-st-row is-ai" data-act="stats-open-replay" data-src="ai" data-idx="' + i + '">' +
          '<span class="qbs-st-row-hero">' + esc(r.heroName || heroName(r.heroId)) + '</span>' +
          '<span class="qbs-st-row-mode">' + esc(stModeName(r.mode)) + ' · ' + esc(stIdentityName(r.identity)) + '</span>' +
          '<span class="qbs-st-row-res ' + (r.won ? 'w' : 'l') + '">' + (r.won ? '胜' : '负') + '</span>' +
          '<span class="qbs-st-row-kda">伤害 ' + num(r.damage, 0) + ' · 击杀 ' + num(r.kills, 0) + '</span>' +
          '<span class="qbs-st-row-score">评分 ' + num(r.score, 0) + '</span>' +
          '<span class="qbs-st-row-time">' + esc(stDate(r.ts)) + ' · ' + num(r.rounds, 1) + ' 回合</span>' +
          '</button>';
      }).join('') + '</div>' : '<div class="qbs-st-empty">暂无 AI 回放样本。</div>');
  }
  function stopReplayTimer() {
    if (ui.stats && ui.stats.replayTimer) { clearTimeout(ui.stats.replayTimer); ui.stats.replayTimer = null; }
  }
  function replayRecord(src, idx) {
    var d = statsData();
    if (src === 'ai') {
      var arr = Array.isArray((d.ai || {}).recent) ? d.ai.recent : [];
      return arr[idx] || null;
    }
    return d.player[idx] || null;
  }
  function replayModalHtml(replayPage) {
    var st = ui.stats;
    if (!st.replay) return '';
    var r = replayRecord(st.replay.src, st.replay.idx);
    if (!r) return '';
    var tl = Array.isArray(r.timeline) ? r.timeline : [];
    var step = Math.max(0, Math.min(tl.length, st.replayStep || 0));
    var cur = step > 0 ? tl[step - 1] : null;
    var showText = cur ? cur.text : '准备开始回放：点击「下一步」逐手复现对局过程。';
    var roster = Array.isArray(r.roster) ? r.roster : [];
    var stepsHtml = tl.map(function (e, i) {
      var cls = 'qbs-st-step';
      if (i === step - 1) cls += ' is-cur';
      else if (i < step - 1) cls += ' is-done';
      return '<div class="' + cls + '" data-act="stats-replay-jump" data-step="' + (i + 1) + '">' +
        '<span class="qbs-st-step-no">' + (i + 1) + '</span>' + esc(e && e.text ? e.text : '') + '</div>';
    }).join('');
    return '<div class="qbs-st-replay-mask' + (replayPage ? ' is-standalone' : '') + '" data-role="qbs-st-replay">' +
      '<div class="qbs-st-replay">' +
        '<div class="qbs-st-replay-head">' +
          '<div><b>' + esc(r.heroName || heroName(r.heroId)) + ' · ' + (r.won ? '胜利' : '失败') + '</b>' +
          '<span>' + esc(stModeName(r.mode)) + ' · ' + esc(stIdentityName(r.identity)) + ' · ' + num(r.rounds, 1) + ' 回合 · ' + esc(stDate(r.ts)) + (r.source === 'ai' || st.replay.src === 'ai' ? ' · AI 试玩' : '') + '</span></div>' +
          '<button class="qbs-st-x" data-act="stats-replay-close">×</button>' +
        '</div>' +
        '<div class="qbs-st-replay-stats">' +
          '<span>伤害 <b>' + num(r.damage, 0) + '</b></span><span>击杀 <b>' + num(r.kills, 0) + '</b></span>' +
          '<span>救援 <b>' + num(r.rescues, 0) + '</b></span><span>闪避 <b>' + num(r.dodges, 0) + '</b></span>' +
          '<span>评分 <b>' + num(r.score, 0) + '</b></span>' + (r.mvp ? '<span class="qbs-st-mvp">MVP</span>' : '') +
        '</div>' +
        (roster.length ? '<div class="qbs-st-roster">' + roster.map(function (p) {
          return '<span class="' + (p.won ? 'w' : 'l') + '">' + esc(p.heroName || heroName(p.heroId)) + (p.dead ? '（阵亡）' : '') + '</span>';
        }).join('') + '</div>' : '') +
        '<div class="qbs-st-stage">' +
          '<div class="qbs-st-stage-no">第 ' + step + ' / ' + tl.length + ' 步</div>' +
          '<div class="qbs-st-stage-text">' + esc(showText) + '</div>' +
          '<div class="qbs-st-progress"><i style="width:' + (tl.length ? Math.round(step / tl.length * 100) : 0) + '%"></i></div>' +
        '</div>' +
        '<div class="qbs-st-controls">' +
          '<button class="qbs-st-btn" data-act="stats-replay-prev"' + (step <= 0 ? ' disabled' : '') + '>上一步</button>' +
          '<button class="qbs-st-btn primary" data-act="stats-replay-toggle">' + (st.replayPlaying ? '暂停' : '播放') + '</button>' +
          '<button class="qbs-st-btn" data-act="stats-replay-next"' + (step >= tl.length ? ' disabled' : '') + '>下一步</button>' +
        '</div>' +
        '<div class="qbs-st-timeline">' + (tl.length ? stepsHtml : '<div class="qbs-st-empty">本局未记录到详细时间线。</div>') + '</div>' +
      '</div>' +
    '</div>';
  }
  function renderStats() {
    var d = statsData();
    var st = ui.stats;
    var s = d.s || {};
    var stats = s.stats || {};
    var total = num(stats.total_games, 0);
    var wins = num(stats.total_wins, 0);
    var wr = stPct(wins, total);
    var main = '';
    if (st.tab === 'ai') {
      main = stAiPanel(d);
    } else {
      main = '<div class="qbs-st-summary">' +
        '<div class="qbs-st-sum-card"><b>' + total + '</b><span>总局数</span></div>' +
        '<div class="qbs-st-sum-card c-green"><b>' + wins + '</b><span>胜场</span></div>' +
        '<div class="qbs-st-sum-card c-gold"><b>' + wr + '%</b><span>总胜率</span></div>' +
        '<div class="qbs-st-sum-card"><b>' + num(stats.max_win_streak, 0) + '</b><span>最高连胜</span></div>' +
        '</div>' +
        '<div class="qbs-st-career">累计伤害 <b>' + num((s.career || {}).damage, 0) + '</b> · 累计击杀 <b>' + num((s.career || {}).kills, 0) + '</b> · MVP <b>' + num((s.career || {}).mvp, 0) + '</b> 次</div>';
      var subTabs = [['list', '对局 (' + d.player.length + ')'], ['overview', '总览'], ['hero', '英雄'], ['camp', '阵营'], ['identity', '身份'], ['mode', '模式']];
      main += '<div class="qbs-st-subtabs">' + subTabs.map(function (t) {
        return '<button class="qbs-st-subtab' + (st.sub === t[0] ? ' is-on' : '') + '" data-act="stats-sub" data-sub="' + t[0] + '">' + esc(t[1]) + '</button>';
      }).join('') + '</div>';
      if (st.sub === 'list') main += '<div class="qbs-st-note">战绩基于你的个人胜负判定，随对局累积更新；点击任意一局可进入回放。</div>' + stPlayerList(d);
      else if (st.sub === 'overview') main += '<div class="qbs-st-sec-title">场均数据统计</div>' + stPlayerOverview(d);
      else if (st.sub === 'hero') main += '<div class="qbs-st-sec-title">英雄维度数据</div>' + stPlayerHeroes(d);
      else if (st.sub === 'camp') main += '<div class="qbs-st-sec-title">阵营维度数据</div>' + stBreakdown(stAgg(d.player, function (r) {
        var id = r.identity || 'duelist';
        return (id === 'lord' || id === 'loyalist') ? '主公方' : (id === 'traitor' || id === 'renegade' ? '内奸' : (id === 'rebel' ? '反贼方' : '单挑'));
      }).map(function (m) { m.label = m.key; return m; }), '阵营');
      else if (st.sub === 'identity') main += '<div class="qbs-st-sec-title">身份维度数据</div>' + stBreakdown(stAgg(d.player, function (r) { return r.identity || 'duelist'; }).map(function (m) { m.label = stIdentityName(m.key); return m; }), '身份');
      else main += '<div class="qbs-st-sec-title">模式维度数据</div>' + stBreakdown(stAgg(d.player, function (r) { return r.mode || 'duel'; }).map(function (m) { m.label = stModeName(m.key); return m; }), '模式');
    }
    var body;
    if (st.replay) {
      body = '<div class="qbs-st-page qbs-st-replay-page">' + replayModalHtml(true) + '</div>';
    } else {
      body = '<div class="qbs-st-page">' +
        '<div class="qbs-st-tabs">' +
          '<button class="qbs-st-tab' + (st.tab === 'player' ? ' is-on' : '') + '" data-act="stats-tab" data-tab="player">玩家胜率</button>' +
          '<button class="qbs-st-tab' + (st.tab === 'ai' ? ' is-on' : '') + '" data-act="stats-tab" data-tab="ai">全量胜率（含AI）</button>' +
        '</div>' +
        main +
        '</div>';
    }
    paint(screenShell('stats', '战绩回放', 'stats-back', body));
  }
  function replayTick() {
    stopReplayTimer();
    var st = ui.stats;
    if (!st.replay || !st.replayPlaying) return;
    var r = replayRecord(st.replay.src, st.replay.idx);
    var len = r && Array.isArray(r.timeline) ? r.timeline.length : 0;
    if (st.replayStep >= len) { st.replayPlaying = false; renderStats(); return; }
    st.replayStep++;
    renderStats();
    if (st.replayPlaying) {
      ui.stats.replayTimer = setTimeout(function () {
        if (ui.current === 'stats' && ui.stats.replay && ui.stats.replayPlaying) replayTick();
      }, 900);
    }
  }
  function handleStats(act, node) {
    var st = ui.stats;
    if (act === 'stats-back') {
      stopReplayTimer();
      if (st.replay) { st.replay = null; st.replayPlaying = false; renderStats(); return true; }
      goMenu(); return true;
    }
    if (act === 'stats-tab') {
      st.tab = node.getAttribute('data-tab') || 'player';
      st.replay = null; st.replayPlaying = false; stopReplayTimer();
      renderStats(); sfx('button'); return true;
    }
    if (act === 'stats-sub') {
      st.sub = node.getAttribute('data-sub') || 'overview';
      renderStats(); sfx('button'); return true;
    }
    if (act === 'stats-open-replay') {
      st.replay = { src: node.getAttribute('data-src') || 'player', idx: num(node.getAttribute('data-idx'), 0) };
      st.replayStep = 0; st.replayPlaying = false; stopReplayTimer();
      renderStats(); sfx('button'); return true;
    }
    if (act === 'stats-replay-close') {
      st.replay = null; st.replayPlaying = false; stopReplayTimer();
      renderStats(); sfx('button'); return true;
    }
    if (act === 'stats-replay-prev') {
      st.replayStep = Math.max(0, st.replayStep - 1); st.replayPlaying = false; stopReplayTimer();
      renderStats(); return true;
    }
    if (act === 'stats-replay-next') {
      var r = replayRecord(st.replay && st.replay.src, st.replay && st.replay.idx);
      var len = r && Array.isArray(r.timeline) ? r.timeline.length : 0;
      st.replayStep = Math.min(len, st.replayStep + 1); st.replayPlaying = false; stopReplayTimer();
      renderStats(); return true;
    }
    if (act === 'stats-replay-jump') {
      st.replayStep = Math.max(0, num(node.getAttribute('data-step'), 0)); st.replayPlaying = false; stopReplayTimer();
      renderStats(); return true;
    }
    if (act === 'stats-replay-toggle') {
      if (st.replayPlaying) { st.replayPlaying = false; stopReplayTimer(); renderStats(); }
      else {
        var rec = replayRecord(st.replay && st.replay.src, st.replay && st.replay.idx);
        var n = rec && Array.isArray(rec.timeline) ? rec.timeline.length : 0;
        if (st.replayStep >= n) st.replayStep = 0;
        st.replayPlaying = true; replayTick();
      }
      return true;
    }
    return false;
  }
  ShopUI.renderScreen = function (name, params) {
    params = params || {};
    clearPackTimers();
    if (name !== 'pack') ui.pack.timers = [];
    if (name !== 'stats') stopReplayTimer();
    ui.current = name;
    if (name === 'shop') {
      if (params.detailHeroId !== undefined) ui.shop.detailHeroId = params.detailHeroId;
      renderShop();
    } else if (name === 'free-select') {
      ui.free.confirm = false;
      renderFreeSelect();
    } else if (name === 'pack') {
      var Ld = led();
      var st = Ld && typeof Ld.getState === 'function' ? Ld.getState() : {};
      ui.pack.secondMode = !!(st.pendingPack && st.pendingPack.kind === 'second');
      var starterView = Ld && typeof Ld.getStarterPackView === 'function' ? Ld.getStarterPackView() : null;
      ui.pack.step = !ui.pack.secondMode && starterView && starterView.remainingSteps && starterView.remainingSteps.length
        ? starterView.remainingSteps[0] : 'cardface';
      ui.pack.flip = false;
      ui.pack.confirm = false;
      ui.pack.claimedId = null;
      ui.pack.deferred = false;
      ui.pack.doneMessage = '';
      ui.pack.phase = 1;
      ui.pack.selectedId = null;
      ui.pack.selectedBackId = null;
      renderPack();
      packStageTimer(function () { ui.pack.phase = 2; renderPack(); }, 1200);
      packStageTimer(function () { if (ui.pack.phase === 2) { /* stage 2 holds until 全部展开 */ } }, 2000);
    } else if (name === 'cosmetics') {
      if (params.tab && params.tab !== ui.cosmetics.tab) ui.cosmetics.checkinReveal = null;
      if (params.tab) ui.cosmetics.tab = params.tab;
      if (params.heroId) ui.cosmetics.selectedHeroId = params.heroId;
      setActiveHero(ui.cosmetics.selectedHeroId || 'default');
      renderCosmetics();
    } else if (name === 'stats') {
      if (params.tab) { ui.stats.tab = params.tab; ui.stats.replay = null; ui.stats.replayPlaying = false; }
      renderStats();
    }
    syncCheckinEntry();
    return ui.current;
  };
  ShopUI.packPending = function () {
    var L = led();
    if (L && typeof L.getPendingPack === 'function') return L.getPendingPack();
    var s = L && typeof L.getState === 'function' ? L.getState() : {};
    var p = s && s.pendingPack;
    if (!p) return null;
    var exp = num(p.expiresAt != null ? p.expiresAt : p.expires_at, 0);
    if (exp && Date.now() > exp) return null;
    return p;
  };
  ShopUI.cardfaceVars = cardfaceVars;
  ShopUI.cardfacePreviewHtml = cardfacePreviewHtml;
  ShopUI.cardbackStyle = cardbackStyle;
  ShopUI.renderSettlement = renderSettlement;
  ShopUI.getState = function () { return ui; };

  /* ------------------------- action dispatcher -------------------------- */
  function closeModal() {
    ui.shop.confirm = null;
    ui.free.confirm = false;
    ui.cosmetics.confirm = null;
    ui.pack.confirm = false;
    var m = document.querySelector('[data-role="qbs-ec-modal"]');
    if (m && m.parentNode) m.parentNode.removeChild(m);
  }
  function refresh() {
    if (ui.current === 'shop') renderShop();
    else if (ui.current === 'free-select') renderFreeSelect();
    else if (ui.current === 'cosmetics') renderCosmetics();
    else if (ui.current === 'pack') renderPack();
  }
  function failResult(res, fallback) {
    notify((res && res.error) || fallback || '操作失败');
    sfx('error');
    return true;
  }
  function attr(node, key) { return node && node.getAttribute ? node.getAttribute(key) : null; }
  function setActiveHero(heroId) {
    try {
      if (!q().UIState) q().UIState = {};
      q().UIState.activeHeroId = heroId || 'default';
    } catch (e) {}
  }
  function syncRender() {
    try { if (q().Render && typeof q().Render.refresh === 'function') q().Render.refresh(); } catch (e) {}
  }

  function handleShop(act, node) {
    var L = led();
    if (act === 'shop-back') { if (QBS.UIRouter) QBS.UIRouter.handleBack(); else goMenu(); return true; }
    if (act === 'shop-go-codex') { safeCall(opts.onBackToCodex); return true; }
    if (act === 'shop-go-match') { safeCall(opts.onStartMatch); return true; }
    if (act === 'shop-cosmetics') { sfx('button'); ShopUI.renderScreen('cosmetics'); return true; }
    if (act === 'shop-checkin') { sfx('button'); ShopUI.renderScreen('cosmetics', { tab: 'checkin' }); return true; }
    if (act === 'shop-free-select') { sfx('button'); ShopUI.renderScreen('free-select'); return true; }
    if (act === 'shop-claim-pack') { sfx('button'); ShopUI.renderScreen('pack'); return true; }
    if (act === 'shop-modal-close' || act === 'shop-buy-no') { closeModal(); return true; }
    if (act === 'shop-scroll') {
      var track = document.querySelector('[data-role="qbs-ec-shop-track"]');
      if (track && track.scrollBy) track.scrollBy({ left: Number(attr(node, 'data-dir') || 1) * 568, behavior: 'smooth' });
      else if (track) track.scrollLeft += Number(attr(node, 'data-dir') || 1) * 568;
      return true;
    }
    if (act === 'shop-filter') {
      var field = attr(node, 'data-field');
      if (field === 'season' || field === 'sort') ui.shop[field] = node.value;
      renderShop(); return true;
    }
    if (act === 'shop-detail') {
      ui.shop.detailHeroId = attr(node, 'data-hero-id');
      ui.shop.unlockedId = null;
      sfx('button'); renderShop(); return true;
    }
    if (act === 'shop-detail-close') { ui.shop.detailHeroId = null; renderShop(); return true; }
    if (act === 'shop-buy-confirm') {
      var hid = attr(node, 'data-hero-id') || ui.shop.detailHeroId;
      var view = L && typeof L.getShopView === 'function' ? arr(L.getShopView()) : [];
      var item = null;
      for (var i = 0; i < view.length; i++) if (view[i].heroId === hid) { item = view[i]; break; }
      var price = num(item && item.price, 0), cur = coinBalance();
      if (item && item.status === 'insufficient') {
        notify('金币不足，还差 ' + num(item.shortage, 0) + ' 金币；可通过完成对局获得金币');
        return true;
      }
      ui.shop.confirm = { heroId: hid, price: price, current: cur, remaining: Math.max(0, cur - price) };
      sfx('button'); renderShop(); return true;
    }
    if (act === 'shop-buy-yes') {
      var c = ui.shop.confirm;
      closeModal();
      if (!c) return true;
      var res = L && typeof L.buyHero === 'function' ? L.buyHero(c.heroId) : { ok: false, error: '账本未就绪' };
      if (!res || !res.ok) return failResult(res, '购买失败，金币与解锁状态未改变');
      ui.shop.unlockedId = c.heroId;
      ui.shop.sweepId = c.heroId;
      sfx('coin');
      notify('已解锁【' + heroName(c.heroId) + '】');
      renderShop();
      return true;
    }
    if (act === 'shop-try') {
      var tid = attr(node, 'data-hero-id') || ui.shop.detailHeroId;
      var r = L && typeof L.useTrial === 'function' ? L.useTrial(tid) : { ok: false, error: '账本未就绪' };
      if (!r || !r.ok) return failResult(r, '试用失败');
      notify('已获得【' + heroName(tid) + '】试用资格，可在 AI 对局使用 1 局（不计收益与成就）');
      sfx('button'); renderShop(); return true;
    }
    return false;
  }
  function handleFree(act, node) {
    var L = led();
    if (act === 'free-back') { sfx('button'); if (QBS.UIRouter) QBS.UIRouter.handleBack(); else ShopUI.renderScreen('shop'); return true; }
    if (act === 'free-pick') {
      ui.free.picks[attr(node, 'data-season')] = attr(node, 'data-hero-id');
      sfx('button'); renderFreeSelect(); return true;
    }
    if (act === 'free-confirm') {
      if (ui.free.picks && Object.keys(ui.free.picks).length >= freeSeasons().length) {
        ui.free.confirm = true; sfx('button'); renderFreeSelect();
      } else notify('请先为 6 个赛季各选择 1 名英雄');
      return true;
    }
    if (act === 'free-confirm-no') { ui.free.confirm = false; renderFreeSelect(); return true; }
    if (act === 'free-confirm-yes') {
      var ids = freeSeasons().map(function (s) { return ui.free.picks[s]; });
      var res = L && typeof L.selectFreeSlots === 'function' ? L.selectFreeSlots(ids) : { ok: false, error: '账本未就绪' };
      ui.free.confirm = false;
      if (!res || !res.ok) return failResult(res, '选贤提交失败');
      notify('选贤完成，6 名英雄已永久免费拥有');
      sfx('coin');
      ShopUI.renderScreen('shop');
      return true;
    }
    return false;
  }
  function handlePack(act, node) {
    var L = led();
    if (act === 'pack-back') { clearPackTimers(); if (QBS.UIRouter) QBS.UIRouter.handleBack(); else goMenu(); return true; }
    if (act === 'pack-skip' || act === 'pack-expand') {
      clearPackTimers(); ui.pack.phase = 3; sfx('pack_open'); renderPack(); return true;
    }
    var step = ui.pack.step === 'cardback' ? 'cardback' : 'cardface';
    var pickKey = step === 'cardback' ? 'selectedBackId' : 'selectedId';
    if (act === 'pack-pick') { ui.pack[pickKey] = attr(node, 'data-cosmetic-id'); sfx('button'); renderPack(); return true; }
    if (act === 'pack-confirm') { ui.pack.confirm = true; sfx('button'); renderPack(); return true; }
    if (act === 'pack-confirm-no') { ui.pack.confirm = false; renderPack(); return true; }
    if (act === 'pack-confirm-yes') {
      var id = ui.pack[pickKey];
      ui.pack.confirm = false;
      var s = L && typeof L.getState === 'function' ? L.getState() : {};
      var sv = !ui.pack.secondMode && L && typeof L.getStarterPackView === 'function' ? L.getStarterPackView() : null;
      var heroId = (sv && sv.heroId && sv.heroId !== 'default') ? sv.heroId
        : (arr(s.freeSlots)[0] || arr(s.ownedHeroes)[0] || 'default');
      if (!ui.pack.secondMode && L && typeof L.claimStarterStep === 'function') {
        var r = L.claimStarterStep(step, id, heroId);
        if (!r || !r.ok) { renderPack(); return failResult(r, '领取失败'); }
        setActiveHero(r.heroId || heroId);
        if (step === 'cardface') {
          ui.pack.step = 'cardback';
          ui.pack.selectedBackId = null;
          ui.pack.flip = true;
          sfx('pack_open');
          renderPack();
          packStageTimer(function () { ui.pack.flip = false; if (ui.pack.phase === 3) renderPack(); }, 600);
          return true;
        }
        ui.pack.flip = false;
        ui.pack.claimedId = r.cosmeticId || id;
        ui.pack.doneMessage = r.message || (tr('已装备【') + cosmeticName(r.cosmeticId || id) + tr('】，下一局生效'));
        sfx('equip');
        notify(ui.pack.doneMessage);
        renderPack();
        syncRender();
        return true;
      }
      var res = L && typeof L.claimPack === 'function' ? L.claimPack(id, heroId) : { ok: false, error: '账本未就绪' };
      if (!res || !res.ok) { renderPack(); return failResult(res, '领取失败'); }
      ui.pack.claimedId = id;
      ui.pack.doneMessage = tr('已装备【') + cosmeticName(id) + tr('】，下一局生效');
      setActiveHero(heroId);
      sfx('equip');
      notify(ui.pack.doneMessage);
      renderPack();
      syncRender();
      return true;
    }
    if (act === 'pack-defer') {
      var days = num((cfg().starter_pack || {}).pending_days, num((cfg().pack || {}).pending_days, 7));
      var d;
      if (!ui.pack.secondMode && L && typeof L.deferStarterStep === 'function') {
        d = L.deferStarterStep(step);
      } else {
        d = L && typeof L.deferPack === 'function' ? L.deferPack() : { ok: false, error: '账本未就绪' };
      }
      if (!d || !d.ok) return failResult(d, '稍后领取失败');
      ui.pack.deferred = true;
      var sv2 = !ui.pack.secondMode && L && typeof L.getStarterPackView === 'function' ? L.getStarterPackView() : null;
      notify((sv2 && sv2.remainingCount === 1 ? tr('还差 1 件') + ' · ' : '') +
        tr('已存入待领取，有效期') + ' ' + days + ' ' + tr('天，到期前 3 天提醒'));
      renderPack();
      return true;
    }
    return false;
  }
  function handleCos(act, node) {
    var L = led();
    if (act === 'cos-back') { if (QBS.UIRouter) QBS.UIRouter.handleBack(); else goMenu(); return true; }
    if (act === 'cos-checkin-entry') { openCheckin(); return true; }
    if (act === 'cos-checkin-reveal-ok') {
      ui.cosmetics.checkinReveal = null;
      renderCosmetics();
      return true;
    }
    if (act === 'cos-checkin-theme') {
      var tid = attr(node, 'data-theme-id');
      var th = L && typeof L.buyCheckinTheme === 'function' ? L.buyCheckinTheme(tid) : { ok: false, error: '账本未就绪' };
      if (!th || !th.ok) return failResult(th, '主题解锁失败');
      sfx('equip');
      notify(th.charged > 0 ? ('已解锁并启用签到主题（积分 -' + th.charged + '）') : '已切换签到主题');
      renderCosmetics();
      return true;
    }
    if (act === 'cos-checkin') {
      var r = L && typeof L.claimCheckin === 'function' ? L.claimCheckin() : { ok: false, error: '账本未就绪' };
      if (!r || !r.ok) return failResult(r, '签到失败');
      ui.cosmetics.checkinReveal = r;
      sfx(r.reward_type === 'random_hero' ? 'equip' : 'coin');
      notify(r.message || '签到成功');
      renderCosmetics();
      syncCheckinEntry();
      return true;
    }
    if (act === 'cos-checkin-makeup') {
      var mr = L && typeof L.claimCheckin === 'function' ? L.claimCheckin({ makeup: true }) : { ok: false, error: '账本未就绪' };
      if (!mr || !mr.ok) return failResult(mr, '补签失败');
      sfx('button');
      notify(mr.message || '补签成功：累计天数 +1');
      renderCosmetics();
      syncCheckinEntry();
      return true;
    }
    if (act === 'cos-checkin-choose') {
      var cid = attr(node, 'data-cosmetic-id');
      var cr = L && typeof L.claimCheckinChoice === 'function' ? L.claimCheckinChoice(cid) : { ok: false, error: '账本未就绪' };
      if (!cr || !cr.ok) return failResult(cr, '领取失败');
      sfx('equip');
      notify(cr.message || ('已获得「' + cosmeticName(cid) + '」'));
      renderCosmetics();
      syncRender();
      return true;
    }
    if (act === 'cos-tab') { ui.cosmetics.tab = attr(node, 'data-tab'); ui.cosmetics.selectedId = null; ui.cosmetics.checkinReveal = null; sfx('button'); renderCosmetics(); return true; }
    if (act === 'cos-pick') { ui.cosmetics.selectedId = attr(node, 'data-cosmetic-id'); sfx('button'); renderCosmetics(); return true; }
    if (act === 'cos-hero') { ui.cosmetics.selectedHeroId = node.value; setActiveHero(node.value); renderCosmetics(); return true; }
    if (act === 'cos-confirm-no') { ui.cosmetics.confirm = null; renderCosmetics(); return true; }
    if (act === 'cos-confirm-yes') {
      var c = ui.cosmetics.confirm;
      ui.cosmetics.confirm = null;
      if (!c) { renderCosmetics(); return true; }
      var r = L && typeof L.equip === 'function' ? L.equip(c.heroId, c.slot, null) : { ok: false, error: '账本未就绪' };
      if (!r || !r.ok) { renderCosmetics(); return failResult(r, '卸下失败'); }
      notify('已卸下，恢复默认外观'); sfx('button'); renderCosmetics(); syncRender(); return true;
    }
    if (act === 'cos-buy') {
      var bid = attr(node, 'data-cosmetic-id');
      var b = L && typeof L.buyCosmetic === 'function' ? L.buyCosmetic(bid) : { ok: false, error: '账本未就绪' };
      if (!b || !b.ok) return failResult(b, '购买失败');
      ui.cosmetics.selectedId = bid;
      sfx('coin'); notify('已解锁【' + cosmeticName(bid) + '】'); renderCosmetics(); syncRender(); return true;
    }
    if (act === 'cos-equip') {
      var eid = attr(node, 'data-cosmetic-id');
      var cos = cosmeticById(eid);
      var slot = (cos && cos.type) || ui.cosmetics.tab;
      var hid = ui.cosmetics.selectedHeroId || 'default';
      setActiveHero(hid);
      var e = L && typeof L.equip === 'function' ? L.equip(hid, slot, eid) : { ok: false, error: '账本未就绪' };
      if (!e || !e.ok) return failResult(e, '装备失败');
      sfx('equip');
      notify((hid === 'default' ? '' : '【' + heroName(hid) + '】') + '已装备 ' + (slot === 'cardface' ? '卡面' : '卡背') + '「' + cosmeticName(eid) + '」');
      renderCosmetics(); syncRender(); return true;
    }
    if (act === 'cos-unequip') {
      var uid = attr(node, 'data-cosmetic-id');
      var uc = uid ? cosmeticById(uid) : null;
      var uslot = attr(node, 'data-slot') || (uc && uc.type) || ui.cosmetics.tab;
      ui.cosmetics.confirm = {
        title: '确认卸下', heroId: ui.cosmetics.selectedHeroId || 'default', slot: uslot,
        text: '确认卸下' + (uslot === 'cardface' ? '卡面' : '卡背') + '「' + (uc ? uc.name : '当前外观') + '」并恢复默认外观？'
      };
      sfx('button'); renderCosmetics(); return true;
    }
    if (act === 'cos-equip-all') {
      var aslot = attr(node, 'data-slot');
      var app = L && typeof L.getAppearance === 'function' ? L.getAppearance(ui.cosmetics.selectedHeroId === 'default' ? null : ui.cosmetics.selectedHeroId) : {};
      var ac = app && app[aslot];
      if (!ac) { notify('当前没有可批量装备的' + (aslot === 'cardface' ? '卡面' : '卡背')); return true; }
      var a = L && typeof L.equipAll === 'function' ? L.equipAll(aslot, ac.cosmetic_id) : { ok: false, error: '账本未就绪' };
      if (!a || !a.ok) return failResult(a, '一键装备失败');
      sfx('equip'); notify('已一键装备「' + ac.name + '」到全部英雄（下一局生效）'); renderCosmetics(); syncRender(); return true;
    }
    if (act === 'cos-studio-template') {
      var tpls = arr(cfg().studio && cfg().studio.templates);
      var tpl = tpls[Number(attr(node, 'data-index'))] || {};
      ui.cosmetics.studio.prompt = tpl.prompt || '';
      ui.cosmetics.studio.theme = String(tpl.name || '');
      ui.cosmetics.studio.error = null;
      renderCosmetics(); return true;
    }
    if (act === 'cos-studio-prompt' || act === 'cos-studio-theme') {
      ui.cosmetics.studio[act === 'cos-studio-prompt' ? 'prompt' : 'theme'] = node.value;
      return true;
    }
    if (act === 'cos-studio-generate') {
      var st = ui.cosmetics.studio;
      if (!String(st.prompt || '').trim()) { notify('请输入提示词或选择官方模板'); return true; }
      st.busy = true; st.error = null; st.result = null;
      renderCosmetics();
      var p = L && typeof L.generateCardback === 'function'
        ? L.generateCardback({ prompt: st.prompt, theme: st.theme })
        : Promise.resolve({ ok: false, error: '在线生图服务未部署', refunded: true });
      Promise.resolve(p).then(function (res) {
        st.busy = false;
        if (!res || !res.ok) {
          st.error = (res && res.error) || '生成失败';
          if (st.error !== '积分不足') st.error += '，未扣积分';
        } else {
          st.result = res;
          st.error = null;
          notify('卡背生成成功');
        }
        if (ui.current === 'cosmetics' && ui.cosmetics.tab === 'studio') renderCosmetics();
      });
      return true;
    }
    if (act === 'cos-studio-equip') {
      var cid = ui.cosmetics.studio.result && ui.cosmetics.studio.result.cosmeticId;
      if (!cid) return true;
      var er = L && typeof L.equip === 'function' ? L.equip(ui.cosmetics.selectedHeroId || 'default', 'cardback', cid) : { ok: false, error: '账本未就绪' };
      if (!er || !er.ok) return failResult(er, '装备失败');
      notify('已装备卡背「' + cosmeticName(cid) + '」，下一局生效'); sfx('equip'); renderCosmetics(); syncRender(); return true;
    }
    return false;
  }
  function handleSettle(act) {
    if (act === 'settle-detail' || act === 'settle-toggle-detail') {
      var drawer = document.querySelector('[data-role="qbs-settle-drawer"]');
      if (drawer) drawer.classList.toggle('is-open');
      return true;
    }
    if (act === 'settle-claim-pack' || act === 'settle-pack') {
      sfx('button'); ShopUI.renderScreen('pack'); return true;
    }
    if (act === 'settle-menu' || act === 'settle-close') {
      var panel = document.querySelector('[data-role="qbs-settle"]');
      if (panel && panel.parentNode) panel.parentNode.removeChild(panel);
      goMenu();
      return true;
    }
    return false;
  }
  ShopUI.screenAction = function (act, node, ev) {
    if (!act || !ACT_PREFIX.test(act)) return false;
    if (act.indexOf('shop-') === 0) return handleShop(act, node, ev);
    if (act.indexOf('free-') === 0) return handleFree(act, node, ev);
    if (act.indexOf('pack-') === 0) return handlePack(act, node, ev);
    if (act.indexOf('cos-') === 0) return handleCos(act, node, ev);
    if (act.indexOf('settle-') === 0) return handleSettle(act, node, ev);
    if (act.indexOf('stats-') === 0) return handleStats(act, node, ev);
    return false;
  };
  ShopUI.esc = esc;
});
