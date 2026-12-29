/*
 * Qibusha v2 - UI Renderer (Battle + Menu + Codex + Guide)
 * ---------------------------------------------------------------------------
 * Consumes getState(pid) snapshots; never mutates engine internals.
 * Battle screen keeps incremental DOM diff (stable seat / hand-card nodes).
 * All Chinese display text comes from lang-zh.json / glossary.json / configs.
 */
(function (root, factory) {
  var ns = (typeof globalThis !== 'undefined' ? globalThis.QBS : null) || (root && root.QBS) || {};
  if (typeof globalThis !== 'undefined') globalThis.QBS = ns;
  if (root) root.QBS = ns;
  var out = ns.Render = ns.Render || {};
  if (typeof module === 'object' && module.exports) module.exports = out;
  factory(out, ns);
})(typeof globalThis !== 'undefined' ? globalThis : this, function (Render, QBS) {
  'use strict';

  var SUIT_ICON = { spade: '♠', heart: '♥', club: '♣', diamond: '♦' };
  var RANK_LABEL = { 1: 'A', 11: 'J', 12: 'Q', 13: 'K' };
  var PHASE_CN = { prepare: '准备', judge: '判定', draw: '摸牌', play: '出牌', discard: '弃牌', end: '结束' };
  var ATTR_LABEL = { normal: '普通', fire: '火焰', thunder: '雷电' };
  var ATTR_ICON = { normal: '◆', fire: '✦', thunder: '⚡' };
  var TYPE_CN = { basic: '基本牌', trick: '锦囊牌', equip: '装备牌',
                  weapon: '武器', armor: '防具', mount_plus: '坐骑 +1', mount_minus: '坐骑 -1' };
  // Presentation labels (prefer lang-zh.json / main-menu.json; UI-only fallback)
  var UI_LABELS = {
    'mode.title': '选择对局模式', 'mode.duel': '单挑', 'mode.identity5': '5 人身份局',
    'mode.identity8': '8 人身份局',
    'mode.back': '返回主界面', 'mode.start': '选择武将', 'mode.balance': '单挑平衡模式（禁建议禁 7 位）',
    'mode.seats': '人数', 'mode.roles': '身份构成', 'mode.selection': '选将', 'mode.duel_hint': '距离恒为 1，先手首回合少摸 1 张',
    'mode.identity8_hint': '环形最大距离 4，坐骑与武器范围作用放大', 'mode.identity_hint': '主公明置且体力上限 +1',
    'select.title': '选择武将', 'select.reroll': '重新随机', 'select.banned': '禁用英雄', 'select.must': '必禁',
    'select.suggest': '建议禁', 'select.lord': '主公技', 'select.enter': '进入对局', 'select.duel_hint': '单挑 5 选 1',
    'select.identity_hint': '身份局 3 选 1', 'select.confirm': '确认选将',
    'codex.sg': 'SG 三国', 'codex.no_stats': '六维数据暂缺',
    'table.duel_hint': '单挑 · 距离恒为 1', 'table.identity8_hint': '8 人身份局 · 环形最大距离 4',
    'table.identity5_hint': '5 人身份局'
  };
  function uiLabel(key, fallback) {
    var l = lang();
    return (l.ui && l.ui[key]) || UI_LABELS[key] || fallback || key;
  }
  function heroArtById(id) {
    if (!id) return 'assets/heroes/s1_cowboy.jpg';
    // SG 三国杀 40 英雄立绘在 assets/heroes/sg/ 下，其余在 assets/heroes/ 下
    return String(id).indexOf('sg_') === 0
      ? 'assets/heroes/sg/' + id + '.jpg'
      : 'assets/heroes/' + id + '.jpg';
  }
  function heroArt(h) { return h && (h.art || heroArtById(h.id || '')); }
  function heroLangName(hid, fallback) {
    var l = lang();
    return (l.heroes && l.heroes[hid] && l.heroes[hid].name) || fallback || hid;
  }
  function heroLangTitle(hid, fallback) {
    var l = lang();
    return (l.heroes && l.heroes[hid] && l.heroes[hid].title) || fallback || '';
  }
  function heroLangQuote(hid, fallback) {
    var l = lang();
    return (l.heroes && l.heroes[hid] && l.heroes[hid].quote) || fallback || '';
  }
  // 曾用名只在图鉴详情出现（如「曾用名：郭嘉」），列表与对局界面一律用现名
  function heroLangAka(hid) {
    var l = lang();
    return (l.heroes && l.heroes[hid] && l.heroes[hid].aka) || '';
  }
  var RADAR_AXES = [
    { key: 'draw', label: '过牌' }, { key: 'burst', label: '爆发' },
    { key: 'heal', label: '回复' }, { key: 'damage', label: '伤害' },
    { key: 'control', label: '控制' }, { key: 'defense', label: '防御' }
  ];

  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c];
    });
  }
  var UI_ICONS = {
    codex: '<circle cx="12" cy="8" r="3"/><path d="M5 20c.7-4 3-6 7-6s6.3 2 7 6M4 4h16v16H4z"/>',
    shop: '<path d="M7 8V6a5 5 0 0 1 10 0v2M4 9h16l-1 11H5L4 9z"/><path d="M9 13h6"/>',
    cards: '<rect x="7" y="3" width="12" height="17" rx="1"/><path d="M5 6v14M3 8v12M10 7h6M10 11h6"/>',
    history: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l4 2M4 4v5h5"/>',
    coin: '<circle cx="12" cy="12" r="9"/><circle cx="12" cy="12" r="5"/><path d="M9 12h6M12 9v6"/>',
    gem: '<path d="M12 2 21 9l-9 13L3 9l9-7zM3 9h18M8 9l4 11 4-11M8 5l4 4 4-4"/>',
    lock: '<rect x="5" y="10" width="14" height="11" rx="2"/><path d="M8 10V7a4 4 0 0 1 8 0v3M12 14v3"/>',
    weapon: '<path d="m4 20 5-5M14 4l6 6M6 14l4 4L20 8l-4-4L6 14zM3 17l4 4"/>',
    armor: '<path d="M12 3 20 6v6c0 5-3 8-8 10-5-2-8-5-8-10V6l8-3z"/><path d="M12 7v10M8 11h8"/>',
    mount: '<path d="M4 16c2-5 5-8 9-8l3-4 4 3-2 4 2 5-3 4H7l-3-4zM8 20v-4M16 20v-4"/>',
    scroll: '<path d="M6 3h12v18H6zM9 7h6M9 11h6M9 15h4"/>',
    play: '<path d="m8 5 11 7-11 7V5z"/>',
    settings: '<circle cx="12" cy="12" r="3"/><path d="M12 2v3M12 19v3M2 12h3M19 12h3M5 5l2 2M17 17l2 2M19 5l-2 2M7 17l-2 2"/>'
  };
  function iconSvg(name, cls) {
    return '<svg class="ui-icon ' + esc(cls || '') + '" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' + (UI_ICONS[name] || UI_ICONS.cards) + '</svg>';
  }
  function suitIcon(s) { return SUIT_ICON[s] || '◆'; }
  function suitClass(s) { return s === 'heart' || s === 'diamond' ? ' red' : ' black'; }
  function rankLabel(c) { return c && (c.rank_label || RANK_LABEL[c.rank] || String(c.rank || '')); }
  function lang() { return (QBS.Core && QBS.Core.Data && QBS.Core.Data.lang) || {}; }
  function tCard(nameKey) { var l = lang(); return (l.cards && l.cards[nameKey]) || ''; }
  function tEffect(nameKey) { var l = lang(); return (l.card_effects && l.card_effects[nameKey]) || ''; }
  function tSkill(sid, field) { var l = lang(); return (l.skills && l.skills[sid] && l.skills[sid][field || 'name']) || sid; }
  function heroMeta() { return QBS.HERO_META || {}; }
  function glossary() { return QBS.GLOSSARY || { entries: [] }; }
  function tutorialCfg() { return QBS.TUTORIAL || {}; }
  function menuCfg() { return QBS.MAIN_MENU || {}; }
  function storageGet(key, dflt) {
    try { var raw = localStorage.getItem(key); return raw ? JSON.parse(raw) : dflt; } catch (e) { return dflt; }
  }
  function storageSet(key, val) {
    try { localStorage.setItem(key, JSON.stringify(val)); } catch (e) {}
  }
  function settings() { return storageGet('qbs.settings', {}); }
  function learnedMap() { return storageGet('qbs.learned', {}); }
  var artFailed = Object.create(null);
  function baseKey(c) { return String((c && c.name_key) || '').replace(/^card\./, ''); }
  function ledgerState() { return QBS.Ledger && QBS.Ledger.getState ? QBS.Ledger.getState() : null; }
  function equippedAppearance(heroId) {
    if (!QBS.Ledger || !QBS.Ledger.getAppearance) return { cardface: null, cardback: null };
    try { return QBS.Ledger.getAppearance(heroId || 'default') || { cardface: null, cardback: null }; }
    catch (e) { return { cardface: null, cardback: null }; }
  }
  function activeHeroId() {
    return (QBS.UIState && QBS.UIState.activeHeroId) ||
           (QBS.Ledger && QBS.Ledger.getDefaultHero && QBS.Ledger.getDefaultHero()) || 'default';
  }
  function cardCategoryOf(c) {
    if (!c) return 'strike';
    if (c.slot === 'weapon') return 'weapon';
    if (c.sub_type === 'armor') return 'armor';
    if (c.sub_type === 'mount_plus' || c.sub_type === 'mount_minus') return 'mount';
    if (c.sub_type === 'heal' || c.sub_type === 'wine') return 'potion';
    if (c.sub_type === 'dodge') return 'dodge';
    if (c.sub_type === 'strike') return 'strike';
    if (c.category === 'trick_delay' || c.name_key === 'card.starfall' || c.name_key === 'card.reverse' ||
        c.name_key === 'card.paradox' || c.name_key === 'card.nightfall' || c.name_key === 'card.scorched') return 'trick_delay';
    if (c.type === 'trick' || c.category === 'trick') return 'trick_normal';
    return 'strike';
  }
  function cardbackVars(cb) {
    if (!cb || !cb.palette) return '';
    var p = cb.palette;
    // --cb-art 在 rebuild.css 中消费，相对路径按 /css/ 解析，故用 ../assets/
    var art = (typeof cb.art === 'string' && /^assets\/cardbacks\/[a-z0-9_]+\.jpg$/i.test(cb.art))
      ? ';--cb-art:url(\'../' + esc(cb.art) + '\')' : '';
    return '--cb-primary:' + esc(p.primary || '#8A6A3B') + ';--cb-secondary:' + esc(p.secondary || '#2B1D12') +
      ';--cb-frame:' + esc(p.frame || '#C9A45C') + ';--cb-accent:' + esc(p.accent || '#F0C674') + art + ';';
  }
  function activeBack() {
    return equippedAppearance(activeHeroId()).cardback;
  }
  function activeBackVars() {
    var cb = activeBack();
    return cb ? cardbackVars(cb) : '';
  }
  function deckMotionClass() {
    var cb = activeBack();
    var fx = QBS.CardbackFX;
    if (!cb || !fx || !fx.shouldPlay('deck_top', cb)) return '';
    return ' play-motion cb-m' + fx.motionClass(cb);
  }
  function cardfaceLayerHtml(c) {
    var L = QBS.Ledger;
    if (!L || !L.getAppearance) return '';
    var app = equippedAppearance(activeHeroId());
    var face = app.cardface;
    if (!face || !face.art_manifest) return '';
    var cat = cardCategoryOf(c);
    var art = face.art_manifest[cat];
    if (!art) return '';
    var vars = (QBS.ShopUI && QBS.ShopUI.cardfaceVars) ? QBS.ShopUI.cardfaceVars(face) : '';
    var rect = face.art_rect || ((QBS.COSMETICS && QBS.COSMETICS.art_rect) || { x: .06, y: .12, w: .88, h: .62 });
    var geo = 'left:' + (rect.x * 100).toFixed(1) + '%;top:' + (rect.y * 100).toFixed(1) +
      '%;width:' + (rect.w * 100).toFixed(1) + '%;height:' + (rect.h * 100).toFixed(1) + '%;';
    var ml = face.motion_level || 'L0';
    var catLabel = { strike: '基本', dodge: '基本', potion: '基本', trick_normal: '锦囊', trick_delay: '延时', weapon: '武器', armor: '防具', mount: '坐骑' }[cat] || '基本';
    // 卡面皮肤只改"边框 + 流光特效 + 品类标识"：绝不用一张统一插画盖住每张牌各自的牌面
    return '<div class="qbs-cf-layer cf-' + esc(ml) + ' cf-cat-' + esc(cat) + '" style="' + vars + '" data-cf="' + esc(face.cosmetic_id) + '" data-cf-cat="' + esc(cat) + '">' +
      (ml !== 'L0' && ml !== 'L1' ? '<div class="qbs-cf-fx"></div>' : '') +
      '<div class="qbs-cf-frame"></div>' +
      '<i class="qbs-cf-cat">' + esc(catLabel) + '</i></div>';
  }
  function baseArtUrl(key) { return 'assets/cards/art/cardbase-' + key + '.jpg'; }
  function baseArtHtml(key, cls) {
    if (!key || artFailed[key]) return '<div class="card-base-fallback' + (key ? '' : ' no-art') + '"></div>';
    return '<img class="card-base-img ' + (cls || '') + '" src="' + baseArtUrl(key) +
      '" alt="" onerror="QBS.Render.onBaseArtError(this,\'' + key + '\')">';
  }
  Render.onBaseArtError = function (img, key) {
    if (!img || !img.dataset) return;
    if (!img.dataset.triedPng) {
      img.dataset.triedPng = '1';
      img.src = baseArtUrl(key).replace(/\.jpg$/, '.png');
      return;
    }
    img.style.display = 'none';
    artFailed[key] = true;
    var host = img.closest && img.closest('.card,.tall-card');
    if (host) host.classList.add('no-art');
  };
  Render.artFailed = artFailed;
  var glossaryByKey = null;
  function glossaryEntry(c) {
    // 只接受对象：布尔/字符串占位不能走查表，否则会撞进 'undefined' 槽位取到别的条目（装备槽显示成技能名）
    if (!c || typeof c !== 'object') return null;
    if (!glossaryByKey) {
      glossaryByKey = Object.create(null);
      (glossary().entries || []).forEach(function (e) {
        // 术语表同时收录卡牌与技能：技能条目没有 name_key，绝不能写进 'undefined' 槽位
        if (e.key) glossaryByKey[e.key] = e;
        if (e.name_key) glossaryByKey[e.name_key] = e;
      });
    }
    var k1 = c.card_id || c.uid, k2 = c.name_key;
    return (k1 && glossaryByKey[k1]) || (k2 && glossaryByKey[k2]) || null;
  }
  function displayName(c) {
    if (!c) return '';
    var e = glossaryEntry(c);
    return c.displayName || tCard(c.name_key) || (e && e['本作名']) || c.name || '';
  }
  function aliasText(c) {
    var e = glossaryEntry(c);
    var orig = e ? e['原名'] : '';
    var cur = displayName(c);
    if (!orig || orig === cur) return '';
    return cur + '（原：' + orig + '）';
  }
  function showAliasFor(c) {
    var e = glossaryEntry(c);
    if (!e || !e['原名']) return false;
    var cfg = tutorialCfg().layer1 && tutorialCfg().layer1.showAlias;
    var key = (cfg && cfg.setting_key) || 'always_show_alias';
    if (settings()[key]) return true;
    if (!cfg || cfg.enabled === false) return false;
    return !learnedMap()[c.card_id || c.uid];
  }
  Render.markLearned = function (uid) {
    if (!uid) return;
    var map = learnedMap();
    if (map[uid]) return;
    map[uid] = true;
    storageSet('qbs.learned', map);
  };
  Render.settings = settings;
  Render.saveSettings = function (s) { storageSet('qbs.settings', s); };
  Render.glossaryEntry = glossaryEntry;
  Render.displayName = displayName;
  Render.aliasText = aliasText;

  function catClass(c) {
    var st = c && (c.sub_type || c.type);
    if (st === 'weapon') return 'cat-weapon';
    if (st === 'armor') return 'cat-armor';
    if (st === 'mount_plus' || st === 'mount_minus') return 'cat-mount';
    if (c && c.category === 'trick') return 'cat-trick';
    return 'cat-basic';
  }
  function attrClass(c) {
    if (!c || c.sub_type !== 'strike') return '';
    return c.damage_type === 'fire' ? 'attr-strike_fire' :
           (c.damage_type === 'thunder' ? 'attr-strike_thunder' : 'attr-strike');
  }
  function typeLabel(c) {
    return TYPE_CN[c && (c.sub_type || c.type)] || (c && c.category === 'equip' ? '装备牌' : '基本牌');
  }
  function phaseName(phase) { return PHASE_CN[phase] || phase || ''; }
  function turnText(state) {
    var p = state.players && state.players[state.current];
    return '第' + state.round + '轮 · ' + phaseName(state.phase) + ' · ' + ((p && p.heroName) || '');
  }
  function seasonOf(id) {
    var m = /^s(\d)_/.exec(String(id || ''));
    return m && Number(m[1]) >= 1 && Number(m[1]) <= 7 ? 's' + m[1] : 's1';
  }
  function hpHtml(p) {
    var full = Math.max(0, Math.min(p.maxHp, p.hp));
    var out = '<span class="hp-hearts" aria-label="体力 ' + p.hp + '/' + p.maxHp + '">';
    for (var i = 0; i < p.maxHp; i++) out += '<i class="hp-jade' + (i < full ? ' on' : '') + '"></i>';
    out += '</span><span class="hp-num">' + p.hp + '/' + p.maxHp + '</span>';
    return out;
  }
  function jadeRowHtml() { return '<span class="jade-row"><i></i><i></i></span>'; }
  function heroArtHtml(p, cls) {
    var id = esc(p.heroId || '');
    var name = esc(p.heroName || p.name || '?');
    return '<div class="' + cls + '">' +
      '<img class="hero-img" src="' + esc(heroArtById(id)) + '" alt="' + name +
      '" onerror="this.style.display=\'none\';this.nextElementSibling.style.display=\'flex\'">' +
      '<div class="hero-placeholder" style="display:none">' + name.slice(0, 2) + '</div>' +
      '</div>';
  }
  function tinyCardHtml(c, label, icon, pid, slot) {
    if (!c || typeof c !== 'object') return '';
    var name = displayName(c);
    var effect = c.effect || tEffect(c.name_key) || '';
    return '<button class="equip-slot equip-' + esc(slot) + '" data-act="equip-detail" data-pid="' + esc(pid) +
      '" data-slot="' + esc(slot) + '" type="button" title="' + esc(label + ' · ' + name + '：' + effect) + '">' +
      iconSvg(icon) + '<b>' + esc(label) + '</b><em>' + esc(name) + '</em></button>';
  }
  function equipHtml(p) {
    var e = p.equip || {};
    return tinyCardHtml(e.weapon, '武器', 'weapon', p.id, 'weapon') +
      tinyCardHtml(e.armor, '防具', 'armor', p.id, 'armor') +
      tinyCardHtml(e.horsePlus, '+1 马', 'mount', p.id, 'horsePlus') +
      tinyCardHtml(e.horseMinus, '-1 马', 'mount', p.id, 'horseMinus');
  }
  function cardKeyOf(c) { return c && (c.displayName || c.name_key || c.name || ''); }
  function markHtml(p) {
    return (p.chained ? '<span class="mark">横置</span>' : '') +
      (p.flipped ? '<span class="mark">翻面</span>' : '') +
      (p.judge || []).map(function (c) {
        return '<span class="mark judge">' + esc(cardKeyOf(c)) + '</span>';
      }).join('');
  }
  function equipKey(p) {
    var e = p.equip || {};
    function k(c) { return !c ? '-' : (typeof c === 'object' ? cardKeyOf(c) : 'y'); }
    return k(e.weapon) + '|' + k(e.armor) + '|' + k(e.horsePlus) + '|' + k(e.horseMinus);
  }
  function markKey(p) {
    return (p.chained ? 'c' : '') + (p.flipped ? 'f' : '') + '|' +
      (p.judge || []).map(cardKeyOf).join(',');
  }
  function handCountText(p) {
    return '手牌 ' + (Array.isArray(p.hand) ? p.hand.length + '张' : p.hand + '张');
  }
  function legalTargetSet(state, ui) {
    var set = {};
    if (!ui || !ui.selectedUid || !state || !state.legal) return set;
    state.legal.forEach(function (a) {
      if (a.type === 'play' && a.cardUid === ui.selectedUid) {
        (a.targets || []).forEach(function (pid) { if (pid != null) set[String(pid)] = 1; });
      }
    });
    return set;
  }
  function disabledSet(state, ui, hand) {
    var set = {};
    var pend = state.pending;
    if (!pend || pend.pid !== state.self) return set;
    if (pend.type !== 'play' && pend.type !== 'respond' && pend.type !== 'discard') return set;
    var ok = {};
    (state.legal || []).forEach(function (a) { if (a.cardUid) ok[a.cardUid] = 1; });
    hand.forEach(function (c) { if (!ok[c.uid]) set[c.uid] = 1; });
    return set;
  }
  function strikeExhausted(state) {
    if (!state || !state.pending || state.pending.type !== 'play' || state.pending.pid !== state.self) return false;
    var hasStrike = (state.legal || []).some(function (a) {
      return a.type === 'play' && (a.cardName === 'strike' || a.cardName === 'strike_fire' || a.cardName === 'strike_thunder');
    });
    return !hasStrike;
  }
  // 参数化棋盘：seatIndex（规则逆时针）与 slot（屏幕位置）分离，代码只读配置
  function boardTemplate(state) {
    var layouts = QBS.BOARD_LAYOUTS || {};
    var key = (layouts.modeMap && layouts.modeMap[state.mode]) || 'standard';
    return { name: key, cfg: (layouts.templates && layouts.templates[key]) || null };
  }
  function slotStyle(cfg) {
    return cfg ? ' style="left:' + cfg.x + 'px;top:' + cfg.y + 'px;right:auto"' : '';
  }
  function infoStyle(cfg) {
    return cfg ? ' style="left:' + cfg.infoLeft + 'px;top:' + cfg.infoTop + 'px;width:' + cfg.infoW + 'px;min-height:' + cfg.infoH + 'px;height:auto"' : '';
  }
  function seatClasses(p, state, idx, legalT) {
    var ui = QBS.UIState || {};
    return ['seat', 'seat-' + idx, p.id === state.self ? 'is-self' : '', p.dead ? 'is-dead' : '',
      state.current === p.id && !state.gameOver ? 'is-current' : '',
      p.revealed && p.role === 'lord' ? 'is-lord' : '',
      ui.targetPid === p.id ? 'is-target' : '',
      legalT && legalT[String(p.id)] ? 'is-legal-target' : ''].join(' ');
  }
  function playerSeatHtml(p, state, idx, legalT, slotCfg) {
    // 自我面板固定由 CSS 布局在左下角（不读模板坐标，避免内联样式覆盖 V3 视觉布局）
    if (p.id === state.self) slotCfg = null;
    var identCls = p.identity ? 'ident-' + esc(p.identity) : 'ident-unknown';
    return '<div class="' + seatClasses(p, state, idx, legalT) + '" data-pid="' + p.id + '"' +
      slotStyle(slotCfg) + '>' +
      '<div class="seat-avatar' + heroSkinClass(p.heroId || '') + '">' +
        '<img class="hero-img" src="' + esc(heroArtById(p.heroId || '')) + '" alt="' + esc(p.heroName || p.name || '?') +
          '" onerror="this.style.display=\'none\';this.nextElementSibling.style.display=\'flex\'">' +
        '<div class="hero-placeholder" style="display:none">' + esc((p.heroName || p.name || '?').slice(0, 2)) + '</div>' +
        '<div class="identity-ring ' + identCls + '"></div>' + jadeRowHtml() +
      '</div>' +
      '<div class="seat-info"' + infoStyle(slotCfg) + '>' +
        '<div class="seat-title">' + esc(p.heroName) + '</div>' +
        '<div class="seat-row">' + (p.identity
          ? '<span class="identity ident-' + esc(p.identity) + (p.dead ? ' dead-identity' : '') + '">' +
              esc(p.dead ? ('阵亡 · ' + p.identityName) : p.identityName) + '</span>'
          : '<span class="identity ident-unknown">？</span>') +
          '<span class="hand-count' + (p.id !== state.self && activeBackVars() ? ' has-cardback' : '') +
            '"' + (p.id !== state.self ? ' style="' + activeBackVars() + '"' : '') + '>' + handCountText(p) + '</span></div>' +
        '<div class="seat-row hp">' + hpHtml(p) + '</div>' +
        '<div class="equip-row">' + equipHtml(p) + '</div>' +
        '<div class="mark-row">' + markHtml(p) + '</div>' +
      '</div>' +
      (p.id === state.self ? skillSelfDotsHtml(state) : '') +
    '</div>';
  }

  /* ---------- 竖版英雄 / 游戏卡 ---------- */
  function jadeTopHtml(count) {
    var n = Math.max(1, Math.min(6, Number(count) || 1));
    var s = '';
    for (var i = 0; i < n; i++) s += '<i></i>';
    return '<div class="jade-top">' + s + '</div>';
  }
  function tallHeroHtml(p, variant) {
    var skills = Array.isArray(p.skills) ? p.skills : [];
    if (!skills.length) skills = [{ name: '武将技能', text: '暂无技能描述' }];
    var skillRows = skills.map(function (sk, i) {
      return '<div class="skill-entry" data-skill-index="' + i + '">' +
        '<div class="skill-name">' + esc(sk.name || ('技能 ' + (i + 1))) + '</div>' +
        '<div class="skill-text">' + esc(sk.text || '') + '</div>' +
      '</div>';
    }).join('');
    return '<div class="tall-card hero-card hero-card--' + variant + '" data-season="' + seasonOf(p.heroId) + '">' +
      '<span class="hero-faction">' + esc(String(seasonOf(p.heroId)).slice(1)) + '</span>' + jadeTopHtml(p.hp || 1) +
      '<div class="title-ribbon">' + esc(p.title || p.heroName || p.name || '武将') + '</div>' +
      heroArtHtml(p, 'hero-art') +
      '<div class="skill-panel" data-act="skill-modal-open" data-hero-id="' + esc(p.heroId || '') +
        '" title="点击查看技能全文">' + skillRows +
        '<div class="skill-more">点击展开全文</div>' +
      '</div>' +
    '</div>';
  }
  function tallGameHtml(c, variant) {
    var name = c ? displayName(c) : '判定';
    var meta = c ? (c.suit ? suitIcon(c.suit) + ' ' : '') + rankLabel(c) : '';
    var desc = c ? (c.effect || c.desc || tEffect(c.name_key) || '') : '等待判定牌';
    var alias = (variant === 'detail' && c && showAliasFor(c)) ? aliasText(c) : '';
    var key = baseKey(c);
    var cls = 'tall-card game-card hero-card--' + variant + ' ' + catClass(c) + ' ' + attrClass(c) +
              (artFailed[key] ? ' no-art' : '');
    var corner = c ? '<span class="game-corner' + suitClass(c.suit) + '"><i>' + suitIcon(c.suit) + '</i><b>' +
      esc(rankLabel(c)) + '</b></span>' : '';
    var overlay = corner + '<span class="game-name">' + esc(name) + '</span>' +
      '<span class="game-suit' + suitClass(c && c.suit) + '">' + suitIcon(c && c.suit) + '</span>' +
      '<span class="game-rank' + suitClass(c && c.suit) + '">' + esc(rankLabel(c)) + '</span>' +
      '<div class="game-effect">' + esc(meta) + ' · ' + esc(desc) + '</div>' +
      (alias ? '<div class="card-alias">' + esc(alias) + '</div>' : '');
    var fallback = '<span class="hero-faction">' + esc(typeLabel(c).slice(0, 1)) + '</span>' + jadeTopHtml(2) +
      '<div class="title-ribbon">' + esc(typeLabel(c)) + '</div>' +
      '<div class="hero-art"><div class="card-glyph">' + esc(name) + '</div></div>' +
      '<div class="skill-panel"><div class="card-meta-line">' + esc(meta) + '</div>' +
      '<div class="skill-text">' + esc(desc) + '</div></div>';
    return '<div class="' + cls + '" data-name-key="' + esc(c && c.name_key) + '">' +
      baseArtHtml(key, 'base-fill') + cardfaceLayerHtml(c) +
      (artFailed[key] ? fallback : '') + overlay +
    '</div>';
  }
  function judgeHtml(state) {
    var cur = state.players && state.players[state.current];
    var cards = (cur && cur.judge || []).slice(0, 2);
    var out = '';
    for (var i = 0; i < 2; i++) {
      out += cards[i] ? tallGameHtml(cards[i], 'judge') : '<div class="card-slot judge-slot"><div class="slot-art"></div></div>';
    }
    return out;
  }
  function playHtml(state) {
    var top = state.discardTop;
    // 牌桌只保留一个出牌位：有牌亮牌，无牌为低对比虚位，避免三个大空框占满桌面
    return top ? tallGameHtml(top, 'play') : '<div class="card-slot play-slot"><div class="slot-art"></div></div>';
  }

  /* ---------- 深墨蓝宝石手牌 ---------- */
  function cardInnerHtml(c, exhausted) {
    var key = baseKey(c);
    var art = baseArtHtml(key, 'hand-base');
    if (!key || artFailed[key]) {
      art += '<div class="card-art"><div class="card-art-fallback">' + esc(ATTR_ICON[c && c.damage_type] || '◆') + '</div></div>';
    }
    var badge = '';
    if (c && c.slot === 'weapon') badge = '<span class="card-range" title="攻击范围">' + esc(c.range || 1) + '</span>';
    else if (c && c.sub_type === 'armor') badge = '<span class="card-armor-badge" title="防具">盾</span>';
    else if (c && c.sub_type === 'mount_plus') badge = '<span class="card-mount-badge">↑+1</span>';
    else if (c && c.sub_type === 'mount_minus') badge = '<span class="card-mount-badge">↓-1</span>';
    else if (c && c.sub_type === 'strike') badge = '<span class="card-element">' + esc(ATTR_ICON[c.damage_type] || '◆') + '</span>';
    var markKeys = Object.keys((c && c.markers) || {});
    var markHtml = markKeys.length ? '<span class="card-markers">' +
      markKeys.slice(0, 2).map(function (m) { return '<i title="' + esc(m) + '">' + esc(m.slice(0, 2)) + '</i>'; }).join('') +
      (markKeys.length > 2 ? '<em>+' + (markKeys.length - 2) + '</em>' : '') + '</span>' : '';
    // 牌面只保留四层：花色点数 / 状态标记 / 插画 / 牌名；效果文本与原名只在长按放大层显示
    return art + cardfaceLayerHtml(c) + markHtml +
      (artFailed[key] || !key ? '<span class="card-badge" aria-hidden="true"></span>' : '') +
      '<span class="card-suit' + suitClass(c && c.suit) + '">' + suitIcon(c && c.suit) + '</span>' +
      '<span class="card-name' + (displayName(c).length > 6 ? ' is-long-name' : '') +
        (displayName(c).length > 8 ? ' is-extra-long' : '') + '">' + esc(displayName(c)) + '</span>' +
      '<span class="card-rank' + suitClass(c && c.suit) + '">' + esc(rankLabel(c)) + '</span>' +
      badge +
      (exhausted && c && c.sub_type === 'strike' ? '<span class="card-strike-lock">禁</span>' : '');
  }
  function cardKey(c, exhausted) {
    var app = equippedAppearance(activeHeroId());
    return [c.card_id, c.name_key, c.suit, c.rank, showAliasFor(c) ? 'A' : 'N',
      artFailed[baseKey(c)] ? 'F' : '', exhausted ? 'X' : '',
      app.cardface ? app.cardface.cosmetic_id : ''].join('|');
  }
  function respondLegalSet(state) {
    var set = {};
    var pend = state && state.pending;
    if (!pend || pend.type !== 'respond' || pend.pid !== state.self) return set;
    (state.legal || []).forEach(function (a) {
      if (a.type === 'respond' && a.cardUid) set[a.cardUid] = 1;
    });
    return set;
  }
  function orderedHand(state, hand) {
    var src = Array.isArray(hand) ? hand : [];
    var pend = state && state.pending;
    if (!pend || pend.type !== 'respond' || pend.pid !== state.self) return src;
    var legal = respondLegalSet(state);
    var dim = [], lit = [];
    src.forEach(function (c) { (legal[c.uid] ? lit : dim).push(c); });
    return dim.concat(lit); // legal cards slide to the right end, relative order preserved
  }
  function cardClasses(c, ui, disabled, exhausted, respondLegal) {
    var selected = ui.selectedUid === c.uid || (ui.selectedDiscard || []).indexOf(c.uid) >= 0;
    var key = baseKey(c);
    return ['card', 'hand-card', catClass(c), attrClass(c),
      (!key || artFailed[key]) ? 'no-art' : '',
      c.rarity === 'legend' ? 'rarity-legend' : '',
      selected ? 'selected' : '', disabled ? 'disabled' : '',
      respondLegal ? 'respond-legal' : '',
      exhausted && c.sub_type === 'strike' ? 'strike-exhausted' : ''].join(' ');
  }
  function handCardHtml(c, ui, disabled, exhausted, respondLegal) {
    return '<button class="' + cardClasses(c, ui, disabled, exhausted, respondLegal) + '" data-uid="' + esc(c.uid) + '" type="button">' +
      cardInnerHtml(c, exhausted) + '</button>';
  }
  function unavailableReason(c, state) {
    if (!c) return '无可用牌';
    if (!state || !state.pending || state.pending.pid !== state.self) return '不在你的行动时机';
    if (state.pending.type === 'respond') {
      var okR = (state.legal || []).some(function (a) { return a.type === 'respond' && a.cardUid === c.uid; });
      return okR ? '' : '不能用于此次响应';
    }
    if (state.pending.type !== 'play') return '不在出牌阶段';
    var ok = (state.legal || []).some(function (a) { return a.type === 'play' && a.cardUid === c.uid; });
    if (ok) return '';
    if (c.sub_type === 'strike') return '本回合已使用过【开火】或没有合法目标';
    if (c.sub_type === 'heal') return '体力已满';
    if (c.sub_type === 'wine') return '本回合已使用过【酒】';
    if (c.sub_type === 'dodge' || c.effect_id === 'EFF_NEGATE_TRICK') return '此牌只能在响应时打出';
    return '没有合法目标或本回合不可使用';
  }
  function zoomHtml(c, state) {
    if (!c) return '';
    var reason = unavailableReason(c, state);
    var alias = aliasText(c);
    var meta = [typeLabel(c), c.suit ? suitIcon(c.suit) : '', rankLabel(c),
      c.damage_type && c.damage_type !== 'none' ? ATTR_LABEL[c.damage_type] + '属性' : '',
      c.slot === 'weapon' ? '攻击范围 ' + (c.range || 1) : ''].filter(Boolean).join(' · ');
    return '<div class="zoom-title">' + esc(displayName(c)) + '</div>' +
      (alias ? '<div class="zoom-alias">' + esc(alias) + '</div>' : '') +
      '<div class="zoom-meta">' + esc(meta) + '</div>' +
      '<div class="zoom-effect">' + esc(c.effect || tEffect(c.name_key) || '') + '</div>' +
      '<div class="zoom-status' + (reason ? ' bad' : '') + '">' + (reason ? '不可使用：' + esc(reason) : '当前可用') + '</div>' +
      '<div class="zoom-hint">松手收起</div>';
  }
  Render.zoomHtml = zoomHtml;
  Render.unavailableReason = unavailableReason;

  function skillSymbolSvg(type) {
    var paths = {
      ACTIVE: '<path d="M12 3 14.6 9.4 21 12l-6.4 2.6L12 21l-2.6-6.4L3 12l6.4-2.6z"/>',
      LIMITED: '<path d="m12 2 2.9 6.3 6.9.8-5.1 4.7 1.4 6.8L12 17.3 5.9 20.6l1.4-6.8L2.2 9.1l6.9-.8z"/>',
      AWAKEN: '<circle cx="12" cy="12" r="5"/><path d="M12 2v3M12 19v3M2 12h3M19 12h3M4.9 4.9l2.2 2.2M16.9 16.9l2.2 2.2M19.1 4.9l-2.2 2.2M7.1 16.9l-2.2 2.2"/>'
    };
    return '<svg class="skill-symbol" viewBox="0 0 24 24" aria-hidden="true">' +
      (paths[type] || paths.ACTIVE) + '</svg>';
  }
  function skillBarHtml(state, ui) {
    // 主动/触发/限定/觉醒永远显示，只有 Ready / NeedTarget / Blocked 三态；锁定技不显示图标
    var list = (state.legalSkills || []).filter(function (s) { return s.type !== 'LOCKED'; });
    var out = list.map(function (sk) {
      var st = sk.state || (sk.available ? 'NeedTarget' : 'Blocked');
      var act = sk.action || null;
      var usedOut = sk.type === 'LIMITED' && sk.remaining_times === 0;
      var cls = ['skill-btn', 'state-' + st, sk.available ? 'available' : 'disabled',
        st === 'NeedTarget' ? 'need-target' : '', sk.available ? 'qbs-skill-available' : '',
        sk.reason === '本阶段已使用' ? 'used-phase' : '', usedOut ? 'etched' : ''].filter(Boolean).join(' ');
      var count = (sk.remaining_times != null && sk.max_times != null && sk.max_times > 1)
        ? '<span class="skill-count">' + sk.remaining_times + '/' + sk.max_times + '</span>'
        : (sk.remaining_times === 0 ? '<span class="skill-count">0</span>' : '');
      var arrow = st === 'NeedTarget' ? '<span class="skill-arrow">▸</span>' : '';
      return '<button class="' + cls + '" data-act="skill" data-skill-id="' + esc(sk.skill_id) + '"' +
        ' data-type="' + esc(sk.type) + '" data-state="' + esc(st) + '" data-available="' + (sk.available ? '1' : '0') + '"' +
        ' data-reason="' + esc(sk.reason || '') + '"' +
        (act && act.cardUid ? ' data-card-uid="' + esc(act.cardUid) + '"' : '') +
        ' aria-label="' + esc(sk.name) + '" title="' + esc(sk.name + ' · ' + (sk.description || '')) + '"' +
        ' type="button"><span class="skill-name">' + esc(sk.name) + '</span>' + arrow + count + '</button>';
    }).join('');
    return '<div class="skill-bar-inner">' + out + '</div>';
  }
  function skillSelfDotsHtml(state) {
    var me = state.players && state.players[state.self];
    if (!me) return '';
    var passive = (state.legalSkills || []).filter(function (s) {
      return s.type === 'LOCKED';
    });
    var dotHtml = passive.map(function (s) {
      return '<span class="skill-passive-dot' + (s.type === 'LOCKED' ? ' is-locked' : '') + '"' +
        ' data-act="skill-modal-open" data-hero-id="' + esc(me.heroId || '') + '"' +
        ' data-skill-id="' + esc(s.skill_id) + '" data-skill-type="' + esc(s.type) + '"' +
        ' title="' + esc(s.name + ' · ' + (s.description || '')) + '" role="button" tabindex="0"></span>';
    }).join('');
    var marks = Object.keys(me.markers || {});
    var shown = marks.slice(0, 4).map(function (k) {
      return '<span class="skill-marker-dot" data-marker="' + esc(k) + '" title="' + esc(k) + '"></span>';
    }).join('');
    if (marks.length > 4) shown += '<span class="skill-marker-more">+' + (marks.length - 4) + '</span>';
    return '<div class="skill-dots" data-role="skill-dots">' + dotHtml +
      (shown ? '<span class="skill-dots-sep"></span>' + shown : '') + '</div>';
  }
  function turnControlHtml(state) {
    var pend = state.pending;
    var mine = pend && pend.pid === state.self;
    var act = '', label = '等待', off = ' disabled';
    if (state.gameOver) { act = 'restart'; label = '再来<br>一局'; off = ''; }
    else if (mine && pend.type === 'play') { act = 'turn-end'; label = '结束<br>出牌'; off = ''; }
    else if (mine && pend.type === 'respond') { act = 'turn-end'; label = '不出'; off = ''; }
    else if (mine && pend.type === 'discard') { act = 'turn-end'; label = '确认<br>弃牌'; off = ''; }
    return '<div class="turn-control">' +
      '<svg class="turn-ring" viewBox="0 0 100 100" aria-hidden="true">' +
        '<circle class="track" cx="50" cy="50" r="45"></circle>' +
        '<circle class="progress" data-role="turn-ring" cx="50" cy="50" r="45"></circle>' +
      '</svg>' +
      '<button class="end-turn' + off + '" data-act="' + act + '" type="button">' + label + '</button>' +
    '</div>';
  }
  function respondCardName(allow) {
    var byKey = QBS.Core && QBS.Core.Data && QBS.Core.Data.cardByKey;
    var key = allow === 'dodge' ? 'dodge' :
      (allow === 'pendant' ? 'pendant' : (allow === 'heal' ? 'heal' : (allow === 'strike' ? 'strike' : '')));
    var d = key && byKey ? byKey[key] : null;
    return d ? (QBS.Core.Data.t(d.name_key) || key) : '';
  }
  function attrLabel(dt) {
    if (dt === 'fire') return '（火焰）';
    if (dt === 'thunder') return '（雷电）';
    if (dt === 'black') return '（黑色）';
    return '';
  }
  function goldEmphasis(s) {
    return esc(s).replace(/(【[^】]+】|（(?:火焰|雷电|黑色)）)/g, '<em class="qbs-hl">$1</em>');
  }
  function respondBarHtml(state, pend) {
    var allow = pend.allow || '';
    var needName = respondCardName(allow);
    var srcPlayer = pend.sourcePid != null ? state.players[pend.sourcePid] : null;
    var srcName = srcPlayer ? (srcPlayer.heroName || srcPlayer.name || '') : '';
    var srcCard = pend.sourceCard || null;
    var srcCardName = srcCard && (srcCard.displayName || srcCard.name || '');
    var attr = attrLabel(pend.damageType || (srcCard && srcCard.damage_type));
    var chain = Number(pend.chainDepth) || 0;
    var copy = '', lead = '';
    if (chain > 1 && allow === 'pendant') {
      lead = srcName ? (srcName + '使用【深蓝吊坠】抵消了【' + (srcCardName || '锦囊') + '】') : '深蓝吊坠连锁反制';
      copy = '，是否反制？';
    } else if (allow === 'heal') {
      lead = (srcName || '有角色') + '已濒死';
      copy = needName ? '，是否使用【' + needName + '】？' : '，是否使用【药剂】？';
    } else if (srcName && srcCardName) {
      lead = srcName + '对你使用了【' + srcCardName + '】' + attr;
      copy = needName ? '，是否使用【' + needName + '】？' : '，是否不使用？';
    } else if (srcCardName) {
      lead = '【' + srcCardName + '】' + attr + '即将对你生效';
      copy = needName ? '，是否使用【' + needName + '】？' : '，是否不使用？';
    } else {
      lead = QBS.DisplayResolver ? QBS.DisplayResolver.text(pend.prompt, {}, state) : '响应询问';
      copy = needName ? '（可用【' + needName + '】）' : '';
    }
    var full = lead + copy;
    var longCls = full.length > 20 ? ' is-long' : '';
    var canDecline = pend.canDecline !== false;
    var okLabel = canDecline ? '确定' : (allow === 'strike' ? '打出一张开火' : '确定');
    var thumb = '<div class="qbs-resp-thumb">' +
      (srcCard ? '<span class="qbs-resp-thumb-name">' + esc(srcCardName) + '</span>' +
        '<span class="qbs-resp-thumb-meta">' + esc((srcCard.rank_label || srcCard.rank || '') + (srcCard.suit ? ' ' + suitIcon(srcCard.suit) : '')) + '</span>'
        : '<span class="qbs-resp-thumb-glyph">' + esc(ATTR_ICON[attr] || '◆') + '</span>') +
      '</div>';
    var chainTag = chain > 1 ? '<span class="qbs-resp-chain">连锁 ' + chain + ' 层</span>' : '';
    var ms = Number(pend.timeoutMs) || 15000;
    return '<div class="qbs-resp-bar' + longCls + '" style="--qbs-resp-ms:' + ms + 'ms">' +
      thumb +
      '<div class="qbs-resp-copy">' + goldEmphasis(lead) + goldEmphasis(copy) + '</div>' +
      chainTag +
      '<div class="qbs-resp-actions">' +
        '<button class="qbs-resp-btn yes" data-act="respond-yes" type="button">' + esc(okLabel) + '</button>' +
        (canDecline ? '<button class="qbs-resp-btn no" data-act="respond-no" type="button">取消</button>' : '') +
      '</div>' +
      '<div class="qbs-resp-progress"><i></i></div>' +
    '</div>';
  }
  function isResponseStage(state) {
    return !!(state && state.pending && state.pending.type === 'respond' && state.pending.pid === state.self);
  }
  function actionBarHtml(state, ui) {
    var pend = state.pending;
    if (state.gameOver) return '<div class="action-bar"><span class="hint">对局结束</span></div>';
    if (!pend || pend.pid !== state.self) return ''; // 他人回合：操作区整块隐藏，等待信息由 StatusPill 承担
    if (pend.type === 'respond') return respondBarHtml(state, pend);
    if (pend.type === 'discard') {
      var n = (ui.selectedDiscard || []).length;
      return '<div class="action-bar"><span class="hint">请弃牌 ' + (pend.need || 0) + ' 张（已选 ' + n + '）</span></div>';
    }
    if (pend.type === 'choose') {
      var D = QBS.DisplayResolver;
      var opts = pend.options || [];
      var promptCopy;
      try {
        promptCopy = D ? D.prompt(pend.prompt, {}, state) : '请选择';
      } catch (e) {
        console.warn('[DisplayResolver] choose prompt skipped: ' + e.message);
        return '';
      }
      var btns = [];
      for (var i = 0; i < opts.length; i++) {
        var parsed = D ? D.option(opts[i], state) : { ok: false, text: '' };
        if (!parsed.ok) {
          console.warn('[DisplayResolver] choose option skipped index=' + i);
          continue;
        }
        var label = D ? D.annotate(parsed.text, parsed.key) : esc(parsed.text);
        btns.push('<button class="btn choose-opt" data-act="choose" data-index="' + i + '">' + label + '</button>');
      }
      if (!btns.length) {
        console.warn('[DisplayResolver] choose block skipped: no renderable option');
        return '';
      }
      return '<div class="action-bar choose-bar"><span class="hint">' + esc(promptCopy) + '</span>' +
        '<div class="qbs-choose-opts">' + btns.join('') + '</div></div>';
    }
    if (!ui.selectedUid) return '<div class="action-bar"><span class="hint">点选手牌，或拖到目标出牌</span></div>';
    var selectedAction = (state.legal || []).filter(function (a) { return a.type === 'play' && a.cardUid === ui.selectedUid; })[0];
    var selectedCard = null;
    var myHand = state.players[state.self] && state.players[state.self].hand;
    if (Array.isArray(myHand)) myHand.forEach(function (c) { if (c.uid === ui.selectedUid) selectedCard = c; });
    var autoTarget = !!(selectedCard && (selectedCard.targeting === 'all' || selectedCard.targeting === 'all_other'));
    var needsTarget = !!(selectedAction && (selectedAction.targets || []).length && !autoTarget);
    var canConfirm = !!ui.selectedUid && (!needsTarget || ui.targetPid != null || ui.singleTarget);
    return '<div class="action-bar"><button class="btn primary' + (canConfirm ? '' : ' disabled') +
      '" data-act="confirm">确认出牌</button><button class="btn" data-act="cancel">取消</button></div>';
  }
  function detailHtml(detail, state) {
    if (detail && detail.__hero) {
      return '<div class="detail-stack">' + tallHeroHtml(detail, 'detail') +
        '<div class="detail-actions"><button class="btn" data-act="close-detail">关闭</button></div></div>';
    }
    if (detail && detail.__equipped) {
      return '<div class="detail-stack">' + tallGameHtml(detail, 'detail') +
        '<div class="detail-actions"><button class="btn" data-act="close-detail">关闭</button></div></div>';
    }
    return '<div class="detail-stack">' + tallGameHtml(detail, 'detail') +
      '<div class="detail-actions"><button class="btn primary" data-act="use-card">选用此牌</button>' +
      '<button class="btn" data-act="close-detail">关闭</button></div></div>';
  }
  function detailKey(ui, state) {
    if (!ui.detail) return '';
    var p = state.pending;
    return [ui.detail.uid, ui.detail.heroId, ui.detail.name_key, p && p.type, p && p.pid, state.self].join('|');
  }
  function visibleLog(state) {
    return (state.log || []).filter(function (l) { return !/^@ux /.test(l.text || ''); });
  }
  function logHtml(state) {
    return visibleLog(state).slice(-8).map(function (l) {
      return '<div class="log-line">[' + l.t + '] ' + esc(l.text) + '</div>';
    }).join('');
  }

  function modeHintText(state) {
    if (state.mode === 'duel') return uiLabel('table.duel_hint');
    if (state.mode === 'identity8') return uiLabel('table.identity8_hint');
    if (state.mode === 'identity5') return uiLabel('table.identity5_hint');
    return '';
  }
  function buildFullHtml(state) {
    var ui = QBS.UIState || {};
    var seatCount = state.playerCount || state.seatCount || 5;
    var offsets = [];
    for (var k = 1; k < seatCount; k++) offsets.push((state.self + k) % seatCount);
    var seatOf = {};
    offsets.forEach(function (pid, i) { seatOf[pid] = i + 1; });
    var others = offsets.map(function (pid) { return state.players[pid]; }).filter(Boolean);
    var me = state.players[state.self];
    var hand = orderedHand(state, me.hand);
    var legalT = legalTargetSet(state, ui);
    var respLegal = respondLegalSet(state);
    var dis = disabledSet(state, ui, hand);
    var ex = strikeExhausted(state);
    var board = boardTemplate(state);
    var tblCls = 'table mode-' + esc(state.mode || 'identity5') + ' seats-' + seatCount +
      ' layout-' + esc(board.name);
    return '<div class="qbs-app">' +
      '<div class="' + tblCls + '" data-role="table" data-layout="' + esc(board.name) + '">' +
        '<header class="topbar">' +
          '<span class="logo">七步杀</span>' +
          '<span class="turn-info" data-role="turn-info">' + esc(turnText(state)) + '</span>' +
          '<button class="icon-btn" data-act="settings" aria-label="设置">⚙</button>' +
        '</header>' +
        '<div class="mode-hint">' + esc(modeHintText(state)) + '</div>' +
        '<div class="drop-target" data-role="drop-target"></div>' +
        '<section class="judge-zone" data-role="judge-zone">' +
          '<div class="judge-slots" data-role="judge-slots">' + judgeHtml(state) + '</div>' +
          '<span class="zone-label">判定区</span>' +
        '</section>' +
        '<div class="table-center" data-role="table-center">' +
          '<div class="pile-stack deck' + (activeBackVars() ? ' has-cardback' : '') + '"' +
            (activeBackVars() ? ' style="' + activeBackVars() + '"' : '') +
            ' data-role="deck"><div class="pile-cards">' +
              '<i class="pile-card pile-diamond c1' + deckMotionClass() + '"></i>' +
              '<i class="pile-card pile-diamond c2"></i><i class="pile-card pile-diamond c3"></i></div>' +
            '<b class="pile-badge">' + state.deckCount + '</b><span class="pile-label">牌堆</span></div>' +
          '<div class="pile-stack discard' + (activeBackVars() ? ' has-cardback' : '') + '"' +
            (activeBackVars() ? ' style="' + activeBackVars() + '"' : '') +
            ' data-role="discard"><div class="pile-cards">' +
            '<i class="pile-card top-discard pile-cardback"><span></span></i>' +
            '</div>' +
            '<b class="pile-badge">' + state.discardCount + '</b><span class="pile-label">弃牌堆</span></div>' +
        '</div>' +
        '<section class="play-zone" data-role="play-zone">' +
          '<div class="play-slots" data-role="play-slots">' + playHtml(state) + '</div>' +
          '<span class="zone-label">出牌区</span>' +
        '</section>' +
        '<div class="battle-log" data-role="log-list">' + logHtml(state) + '</div>' +
        '<div class="seat-row-top" data-role="seats-top">' +
          others.map(function (p, i) {
            return playerSeatHtml(p, state, seatOf[p.id], legalT,
              board.cfg && board.cfg.seats[i] ? board.cfg.seats[i] : null);
          }).join('') +
        '</div>' +
        playerSeatHtml(me, state, 0, legalT, board.cfg && board.cfg.self) +
        '<section class="hand-zone" data-role="hand">' +
          '<div class="hand-label" data-role="hand-label">手牌 ' + hand.length + '</div>' +
          '<div class="hand-fan' + (Object.keys(respLegal).length ? ' is-responding' : '') + '" data-role="hand-scroll">' +
            hand.map(function (c) { return handCardHtml(c, ui, dis[c.uid], ex, respLegal[c.uid]); }).join('') +
            '<div class="fan-extra" data-role="fan-extra" style="display:none"></div>' +
          '</div>' +
        '</section>' +
        '<div class="skill-bar" data-role="skill-bar">' + skillBarHtml(state, ui) + '</div>' +
        '<div class="action-stage' + (isResponseStage(state) ? ' is-response' : '') + '" data-role="action-slot">' + actionBarHtml(state, ui) + '</div>' +
        turnControlHtml(state) +
      '</div>' +
      '<div class="zoom-backdrop" data-role="zoom-backdrop"></div>' +
      '<div class="zoom-panel" data-role="zoom-panel"></div>' +
      '<div class="gesture-toast" data-role="gesture-toast"></div>' +
      '<div class="detail-overlay" data-role="detail" data-act="close-detail">' +
        '<div class="detail-card" data-role="detail-card"></div>' +
      '</div>' +
    '</div>';
  }

  var rootEl = null;
  var lastState = null;
  var refs = null;
  var degraded = false;
  var firstPaint = true;
  var seatCache = {};
  var handCache = {};
  var leaving = {};
  var timers = [];
  var currentScreen = 'menu';

  function clearTimers() {
    timers.forEach(function (t) { try { clearTimeout(t); } catch (e) {} });
    timers = [];
  }
  function later(fn, ms) {
    var id = setTimeout(function () {
      timers = timers.filter(function (t) { return t !== id; });
      fn();
    }, ms);
    timers.push(id);
    return id;
  }
  function q(sel) { return rootEl ? rootEl.querySelector(sel) : null; }
  function captureRefs() {
    var app = rootEl && rootEl.firstElementChild;
    refs = app ? {
      app: app,
      topInfo: q('[data-role="turn-info"]'),
      table: q('[data-role="table"]'),
      dropTarget: q('[data-role="drop-target"]'),
      judgeZone: q('[data-role="judge-zone"]'),
      judgeSlots: q('[data-role="judge-slots"]'),
      playZone: q('[data-role="play-zone"]'),
      playSlots: q('[data-role="play-slots"]'),
      seatsTop: q('[data-role="seats-top"]'),
      selfSeat: q('.table > .seat.is-self'),
      deck: q('[data-role="deck"]'),
      deckNum: q('[data-role="deck"] b'),
      discard: q('[data-role="discard"]'),
      discardNum: q('[data-role="discard"] b'),
      handLabel: q('[data-role="hand-label"]'),
      handScroll: q('[data-role="hand-scroll"]'),
      fanExtra: q('[data-role="fan-extra"]'),
      skillBar: q('[data-role="skill-bar"]'),
      turnControl: q('.table > .turn-control'),
      turnRing: q('[data-role="turn-ring"]'),
      actionSlot: q('[data-role="action-slot"]'),
      logList: q('[data-role="log-list"]'),
      detailOverlay: q('[data-role="detail"]'),
      detailCard: q('[data-role="detail-card"]'),
      zoomBackdrop: q('[data-role="zoom-backdrop"]'),
      zoomPanel: q('[data-role="zoom-panel"]'),
      gestureToast: q('[data-role="gesture-toast"]')
    } : null;
    if (refs && refs.logList && !refs.logList.__qbsFoldBound) {
      refs.logList.__qbsFoldBound = true;
      refs.logList.addEventListener('click', function () {
        if (document.querySelector('.table.mode-identity8')) refs.logList.classList.toggle('is-expanded');
      });
    }
  }
  function seedCaches() {
    seatCache = {};
    handCache = {};
    leaving = {};
    if (!refs) return;
    Array.prototype.forEach.call(refs.table.querySelectorAll('.seat[data-pid]'), function (node) {
      seatCache[node.getAttribute('data-pid')] = { node: node };
    });
    Array.prototype.forEach.call(refs.handScroll.querySelectorAll('.hand-card'), function (node) {
      handCache[node.getAttribute('data-uid')] = { node: node, key: null };
    });
  }
  function setText(node, value) {
    if (!node) return;
    var v = String(value == null ? '' : value);
    if (node.textContent !== v) node.textContent = v;
  }
  function setHtml(node, html) {
    if (!node) return;
    if (node.__qbsHtml !== html) { node.innerHTML = html; node.__qbsHtml = html; }
  }

  function updateSeat(node, p, state, idx, legalT) {
    if (!node) return;
    var cls = seatClasses(p, state, idx, legalT);
    if (node.className !== cls) node.className = cls;
    var frame = node.querySelector('.seat-avatar');
    if (frame) {
      var wantFrameCls = 'seat-avatar' + heroSkinClass(p.heroId || '');
      if (frame.className !== wantFrameCls) frame.className = wantFrameCls;
      var img = frame.querySelector('.hero-img');
      var ph = frame.querySelector('.hero-placeholder');
      var src = heroArtById(p.heroId || '');
      if (img && img.getAttribute('src') !== src) {
        img.setAttribute('src', src);
        img.alt = p.heroName || p.name || '?';
        img.style.display = '';
        if (ph) ph.style.display = 'none';
      }
      if (ph) setText(ph, (p.heroName || p.name || '?').slice(0, 2));
    }
    var ring = node.querySelector('.identity-ring');
    if (ring) {
      var rk = p.identity ? 'ident-' + p.identity : 'ident-unknown';
      if (ring.className !== 'identity-ring ' + rk) ring.className = 'identity-ring ' + rk;
    }
    setText(node.querySelector('.seat-title'), p.heroName);
    setText(node.querySelector('.hand-count'), handCountText(p));
    var idEl = node.querySelector('.identity');
    if (idEl) {
      var idCls = p.identity ? 'identity ident-' + p.identity + (p.dead ? ' dead-identity' : '') : 'identity ident-unknown';
      if (idEl.className !== idCls) idEl.className = idCls;
      setText(idEl, p.identity ? (p.dead ? ('阵亡 · ' + p.identityName) : p.identityName) : '未明');
    }
    var hpEl = node.querySelector('.seat-row.hp');
    if (hpEl) {
      var hk = p.hp + '/' + p.maxHp;
      if (hpEl.__qbsKey !== hk) { hpEl.innerHTML = hpHtml(p); hpEl.__qbsKey = hk; }
    }
    var eqEl = node.querySelector('.equip-row');
    if (eqEl) {
      var ek = equipKey(p);
      if (eqEl.__qbsKey !== ek) { eqEl.innerHTML = equipHtml(p); eqEl.__qbsKey = ek; }
    }
    var mkEl = node.querySelector('.mark-row');
    if (mkEl) {
      var mk = markKey(p);
      if (mkEl.__qbsKey !== mk) { mkEl.innerHTML = markHtml(p); mkEl.__qbsKey = mk; }
    }
    if (p.id === state.self) {
      var dotsEl = node.querySelector('.skill-dots');
      var dk = (state.legalSkills || []).map(function (s) { return s.skill_id + ':' + s.type; }).join(',') +
        '|' + Object.keys(p.markers || {}).join(',');
      if (dotsEl && dotsEl.__qbsKey !== dk) {
        dotsEl.outerHTML = skillSelfDotsHtml(state);
        var freshDots = node.querySelector('.skill-dots');
        if (freshDots) freshDots.__qbsKey = dk;
      } else if (!dotsEl) {
        node.insertAdjacentHTML('beforeend', skillSelfDotsHtml(state));
        var addedDots = node.querySelector('.skill-dots');
        if (addedDots) addedDots.__qbsKey = dk;
      }
    }
    seatCache[String(p.id)] = { node: node };
  }
  function syncSeats(others, seatOf, state, legalT) {
    var host = refs.seatsTop;
    if (!host) return;
    var tpl = boardTemplate(state).cfg;
    var want = others.map(function (p) { return String(p.id); });
    var have = Array.prototype.map.call(host.children, function (n) { return n.getAttribute('data-pid'); });
    if (want.length !== have.length || want.join(',') !== have.join(',')) {
      host.innerHTML = others.map(function (p, i) {
        return playerSeatHtml(p, state, seatOf[p.id], legalT, tpl && tpl.seats[i] ? tpl.seats[i] : null);
      }).join('');
      others.forEach(function (p, i) { seatCache[String(p.id)] = { node: host.children[i] }; });
      return;
    }
    others.forEach(function (p, i) { updateSeat(host.children[i], p, state, seatOf[p.id], legalT); });
  }
  function syncSelf(me, state, legalT) {
    var pid = String(me.id);
    var node = refs.selfSeat;
    if (!node || !node.isConnected || node.parentNode !== refs.table || node.getAttribute('data-pid') !== pid) {
      var tmp = document.createElement('div');
      var tplSelf = boardTemplate(state).cfg;
      tmp.innerHTML = playerSeatHtml(me, state, 0, legalT, tplSelf && tplSelf.self);
      var fresh = tmp.firstElementChild;
      if (node && node.parentNode === refs.table) refs.table.replaceChild(fresh, node);
      else refs.table.appendChild(fresh);
      node = fresh;
      refs.selfSeat = fresh;
      seatCache[pid] = { node: fresh };
    }
    updateSeat(node, me, state, 0, legalT);
  }
  function runEnter(node) {
    if (firstPaint || !node || !node.animate) return;
    try { node.animate([{ opacity: 0, filter: 'brightness(1.25)' }, { opacity: 1, filter: 'brightness(1)' }], { duration: 220, easing: 'cubic-bezier(.2,.8,.2,1)' }); } catch (e) {}
  }
  function runLeave(node, done) {
    var finished = false;
    function finish() { if (finished) return; finished = true; done(); }
    if (node && node.animate) {
      try {
        var a = node.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 200, easing: 'ease-in', fill: 'forwards' });
        if (a) a.onfinish = finish;
      } catch (e) {}
    }
    later(finish, 240);
  }
  function syncHand(hand, ui, dis, exhausted, respLegal) {
    var scroll = refs.handScroll;
    if (!scroll) return;
    Object.keys(leaving).forEach(function (uid) {
      var n = leaving[uid];
      if (n && n.parentNode === scroll) scroll.appendChild(n);
    });
    var ANGLE = { 1: 0, 2: 8, 3: 13, 4: 18, 5: 22, 6: 26, 7: 29, 8: 32, 9: 34, 10: 36 };
    var DROP = { 1: 0, 2: 6, 3: 9, 4: 12, 5: 15, 6: 18, 7: 21, 8: 24, 9: 27, 10: 30 };
    var keep = {};
    var ordered = [];
    var nTotal = hand.length;
    var n = Math.min(nTotal, 10);
    // 扇形收拢：最大展开宽度 740，避免与左下自我面板、右下结束按钮相撞；牌多时整体略缩
    var dx = n <= 1 ? 0 : Math.min(110, 740 / (n - 1));
    var dTheta = n <= 1 ? 0 : ANGLE[n] / (n - 1);
    var uMax = (n - 1) / 2;
    var K = uMax ? DROP[n] / (uMax * uMax) : 0;
    var fanScale = n >= 9 ? 0.92 : (n >= 7 ? 0.96 : 1);
    if (refs.fanExtra) {
      refs.fanExtra.style.display = nTotal > 10 ? 'flex' : 'none';
      if (nTotal > 10) setText(refs.fanExtra, '+' + (nTotal - 10));
    }
    hand.forEach(function (c, i) {
      var uid = String(c.uid);
      keep[uid] = 1;
      var entry = handCache[uid];
      var node = entry && entry.node;
      var isNew = !node || !node.isConnected || node.parentNode !== scroll;
      if (isNew) {
        if (leaving[uid]) { if (leaving[uid].parentNode === scroll) scroll.removeChild(leaving[uid]); delete leaving[uid]; }
        node = document.createElement('button');
        node.setAttribute('type', 'button');
        node.setAttribute('data-uid', String(c.uid));
        node.innerHTML = cardInnerHtml(c, exhausted);
        handCache[uid] = { node: node, key: cardKey(c, exhausted) };
        entry = handCache[uid];
      }
      var cls = cardClasses(c, ui, dis[uid], exhausted, respLegal && respLegal[uid]);
      if (node.className !== cls) node.className = cls;
      var key = cardKey(c, exhausted);
      if (entry.key !== key) { node.innerHTML = cardInnerHtml(c, exhausted); entry.key = key; }
      if (i < n) {
        var u = i - uMax;
        var cx = u * dx;
        var cy = K * u * u;
        var rot = u * dTheta;
        node.style.setProperty('--cx', cx.toFixed(2) + 'px');
        node.style.setProperty('--cy', cy.toFixed(2) + 'px');
        node.style.setProperty('--rot', rot.toFixed(2) + 'deg');
        node.style.setProperty('--fan-scale', String(fanScale));
        if (!node.classList.contains('is-dragging')) node.style.zIndex = cls.indexOf('selected') >= 0 ? '60' : String(10 + i);
        node.style.display = '';
      } else node.style.display = 'none';
      ordered.push(node);
      if (isNew) runEnter(node);
    });
    Object.keys(handCache).forEach(function (uid) {
      if (keep[uid]) return;
      var entry = handCache[uid];
      delete handCache[uid];
      var node = entry && entry.node;
      if (!node || node.parentNode !== scroll) return;
      leaving[uid] = node;
      node.classList.add('is-leaving');
      runLeave(node, function () {
        if (leaving[uid] === node) delete leaving[uid];
        if (node.parentNode === scroll) scroll.removeChild(node);
      });
    });
    var cursor = null;
    for (var i = ordered.length - 1; i >= 0; i--) {
      var node2 = ordered[i];
      if (cursor) { if (node2.nextSibling !== cursor) scroll.insertBefore(node2, cursor); }
      else if (scroll.firstChild !== node2) scroll.insertBefore(node2, scroll.firstChild);
      cursor = node2;
    }
  }
  function syncLog(state) {
    var host = refs.logList;
    if (!host) return;
    var lines = visibleLog(state).slice(-8);
    var want = lines.map(function (l) { return '[' + l.t + '] ' + l.text; });
    var have = Array.prototype.map.call(host.children, function (n) { return n.textContent; });
    if (want.join('\n') === have.join('\n')) return;
    setHtml(host, logHtml(state));
  }
  function syncDetail(state, ui) {
    var overlay = refs.detailOverlay;
    var card = refs.detailCard;
    if (!overlay || !card) return;
    var key = detailKey(ui, state);
    if (overlay.__qbsKey !== key) {
      if (ui.detail) card.innerHTML = detailHtml(ui.detail, state);
      overlay.__qbsKey = key;
    }
    var show = !!ui.detail;
    if (overlay.classList.contains('show') !== show) overlay.classList.toggle('show', show);
  }
  function renderIncremental(state, ui) {
    var seatCount = state.playerCount || state.seatCount || 5;
    var offsets = [];
    for (var k = 1; k < seatCount; k++) offsets.push((state.self + k) % seatCount);
    var seatOf = {};
    offsets.forEach(function (pid, i) { seatOf[pid] = i + 1; });
    var others = offsets.map(function (pid) { return state.players[pid]; }).filter(Boolean);
    var me = state.players[state.self];
    var hand = orderedHand(state, me.hand);
    var legalT = legalTargetSet(state, ui);
    var respLegal = respondLegalSet(state);
    var dis = disabledSet(state, ui, hand);
    var ex = strikeExhausted(state);
    var wantCls = 'table mode-' + (state.mode || 'identity5') + ' seats-' + seatCount +
      ' layout-' + boardTemplate(state).name;
    if (refs.table.className !== wantCls) refs.table.className = wantCls;
    refs.table.setAttribute('data-layout', boardTemplate(state).name);
    setText(refs.topInfo, turnText(state));
    setText(refs.deckNum, state.deckCount);
    setText(refs.discard && refs.discard.querySelector('.top-discard span'),
      (state.discardTop && state.discardTop.displayName) || '');
    setText(refs.discardNum, state.discardCount);
    setText(refs.handLabel, '手牌 ' + hand.length);
    var jk = (state.current + '|' + (state.players[state.current].judge || []).map(cardKeyOf).join(','));
    if (refs.judgeSlots.__qbsKey !== jk) { setHtml(refs.judgeSlots, judgeHtml(state)); refs.judgeSlots.__qbsKey = jk; }
    var pk = (state.log || []).slice(-4).map(function (l) { return l.text; }).join('|') + '|' + cardKeyOf(state.discardTop);
    if (refs.playSlots.__qbsKey !== pk) { setHtml(refs.playSlots, playHtml(state)); refs.playSlots.__qbsKey = pk; }
    var sk = (state.self + '|' + (state.pending && state.pending.type + state.pending.pid) + '|' +
      (state.legal || []).filter(function (a) { return a.type === 'skill'; }).map(function (a) { return a.skillId + ':' + (a.cardUid || ''); }).join(',') +
      '|' + (state.stateVersion || 0) + '|' + (state.legalSkills || []).map(function (s) {
        return s.skill_id + ':' + (s.state || '') + ':' + (s.available ? 1 : 0) + ':' + s.reason + ':' + s.remaining_times;
      }).join(','));
    if (refs.skillBar.__qbsKey !== sk) { setHtml(refs.skillBar, skillBarHtml(state, ui)); refs.skillBar.__qbsKey = sk; }
    var legalResp = (state.legal || []).filter(function (a) { return a.type === 'respond' && a.cardUid; }).map(function (a) { return a.cardUid; }).join(',');
    var respStage = isResponseStage(state);
    var ak = state.round + '|' + state.current + '|' + (state.gameOver ? 'over' : (state.pending && state.pending.type + state.pending.pid)) + '|' + ui.selectedUid +
      '|' + ui.targetPid + '|' + (ui.selectedDiscard || []).join(',') +
      '|' + (state.pending && (state.pending.allow + ':' + (state.pending.chainDepth || 0) + ':' +
        (typeof state.pending.prompt === 'string' ? state.pending.prompt : JSON.stringify(state.pending.prompt || {})))) + '|' + legalResp +
      '|resp:' + (respStage ? 1 : 0);
    if (refs.actionSlot.__qbsKey !== ak || refs.actionSlot.classList.contains('is-response') !== respStage) {
      setHtml(refs.actionSlot, actionBarHtml(state, ui));
      refs.actionSlot.classList.toggle('is-response', respStage);
      refs.actionSlot.__qbsKey = ak;
      var bar = refs.actionSlot.querySelector('.qbs-resp-bar');
      if (bar) {
        bar.classList.add('is-locked');
        later(function () { bar.classList.remove('is-locked'); }, 300);
      }
    }
    if (refs.turnControl.__qbsKey !== ak) {
      var tmpT = document.createElement('div');
      tmpT.innerHTML = turnControlHtml(state);
      var freshT = tmpT.firstElementChild;
      freshT.__qbsKey = ak;
      refs.turnControl.parentNode.replaceChild(freshT, refs.turnControl);
      refs.turnControl = freshT;
      refs.turnRing = q('[data-role="turn-ring"]');
    }
    syncSeats(others, seatOf, state, legalT);
    syncSelf(me, state, legalT);
    refs.handScroll.classList.toggle('is-responding', Object.keys(respLegal).length > 0);
    syncHand(hand, ui, dis, ex, respLegal);
    syncLog(state);
    syncDetail(state, ui);
  }

  /* =============================================================
     主界面 / 英雄图鉴 / 新手引导三层（全部数据驱动）
     ============================================================= */
  var uiCache = { screen: 'menu', codexIndex: 0, codexSeason: 'ALL', codexQuery: '', codexSort: 'default',
                  codexLightbox: false, codexAppearance: false, codexSkinMsg: '', bannerIndex: 0, guideStage: 1, guideMode: null, filter: {} };
  Render.ui = uiCache;
  /* 图鉴外观装帧：读取当前英雄已装备的装帧 id（default/gold/ink/star） */
  function heroSkinId(heroId) {
    try {
      if (QBS.Ledger && typeof QBS.Ledger.getEquippedHeroSkin === 'function') {
        return QBS.Ledger.getEquippedHeroSkin(heroId) || 'default';
      }
    } catch (e) {}
    return 'default';
  }
  function heroSkinClass(heroId) {
    var id = heroSkinId(heroId);
    return id && id !== 'default' ? (' skin-' + id) : '';
  }

  function heroList() {
    return (QBS.Core && QBS.Core.listHeroes) ? QBS.Core.listHeroes() : (QBS.HEROES || []).slice();
  }
  function heroBase(heroId) {
    return heroList().filter(function (h) { return h.id === heroId; })[0] || {};
  }
  function heroMetaById(heroId) {
    return (heroMeta().heroes || []).filter(function (h) { return h.hero_id === heroId; })[0] || null;
  }
  function seasonAccent(season) {
    return String(season || '').toLowerCase() === 'sg' ? 'var(--copper)' :
           'var(--faction-' + String(season || 'S1').toLowerCase() + ')';
  }
  function seasonLabel(season) {
    return String(season || '').toLowerCase() === 'sg' ? uiLabel('codex.sg') : String(season || '');
  }
  function radarSvg(stats, compareStats) {
    var cx = 110, cy = 94, maxR = 54;
    var out = '<svg width="220" height="190" viewBox="0 0 220 190" class="codex-radar-svg">';
    [18, 36, 54].forEach(function (r) {
      var pts = RADAR_AXES.map(function (_, i) {
        var a = -Math.PI / 2 + i * Math.PI / 3;
        return (cx + r * Math.cos(a)).toFixed(1) + ',' + (cy + r * Math.sin(a)).toFixed(1);
      }).join(' ');
      out += '<polygon points="' + pts + '" fill="none" stroke="var(--radar-grid)" stroke-width="1"/>';
    });
    RADAR_AXES.forEach(function (_, i) {
      var a = -Math.PI / 2 + i * Math.PI / 3;
      out += '<line x1="' + cx + '" y1="' + cy + '" x2="' + (cx + maxR * Math.cos(a)).toFixed(1) +
             '" y2="' + (cy + maxR * Math.sin(a)).toFixed(1) + '" stroke="var(--radar-grid)" stroke-width="1"/>';
    });
    function axisPoly(s) {
      return RADAR_AXES.map(function (ax, i) {
        var a = -Math.PI / 2 + i * Math.PI / 3;
        var v = Math.max(0, Math.min(10, Number((s || {})[ax.key] || 0)));
        return (cx + (v / 10) * maxR * Math.cos(a)).toFixed(1) + ',' + (cy + (v / 10) * maxR * Math.sin(a)).toFixed(1);
      }).join(' ');
    }
    if (compareStats) {
      out += '<polygon points="' + axisPoly(compareStats) + '" fill="rgba(47,107,94,.22)" stroke="#2F6B5E" stroke-width="2"/>';
    }
    out += '<polygon points="' + axisPoly(stats) + '" fill="rgba(169,110,30,.30)" stroke="#9A5B14" stroke-width="2.4"/>';
    RADAR_AXES.forEach(function (ax, i) {
      var a = -Math.PI / 2 + i * Math.PI / 3;
      var v = Number((stats || {})[ax.key] || 0);
      var cv = compareStats ? Number(compareStats[ax.key] || 0) : null;
      out += '<circle cx="' + (cx + (v / 10) * maxR * Math.cos(a)).toFixed(1) + '" cy="' + (cy + (v / 10) * maxR * Math.sin(a)).toFixed(1) +
             '" r="3" fill="#7A3E0C" stroke="#FFF3D6" stroke-width="1"/>';
      var lx = cx + (maxR + 22) * Math.cos(a), ly = cy + (maxR + 22) * Math.sin(a);
      var txt = ax.label + ' ' + v + (cv == null ? '' : '/' + cv);
      var anchor = Math.abs(Math.cos(a)) < 0.2 ? 'middle' : (Math.cos(a) > 0 ? 'start' : 'end');
      out += '<text x="' + lx.toFixed(1) + '" y="' + (ly + 4).toFixed(1) + '" text-anchor="' + anchor +
             '" font-size="12" font-weight="700" fill="#3E2A12" stroke="rgba(255,248,228,.75)" stroke-width="3" paint-order="stroke">' + esc(txt) + '</text>';
    });
    return out + '</svg>';
  }
  var RATING_WEIGHTS = { damage: 0.25, burst: 0.2, draw: 0.15, control: 0.15, defense: 0.15, heal: 0.1 };
  function ratingFormulaHtml(stats, rating) {
    if (!stats) return '';
    var score = 0, parts = [];
    RADAR_AXES.forEach(function (ax) {
      var v = Number(stats[ax.key] || 0), w = RATING_WEIGHTS[ax.key] || 0;
      score += v * w;
      parts.push(ax.label + ' ' + v + '×' + w + '=' + (v * w).toFixed(2));
    });
    return '<div class="codex-rating-info"><b>评级 ' + esc(rating || '—') + '（' + score.toFixed(2) + ' 分）</b>' +
      '<div>公式：伤害×0.25 + 爆发×0.2 + 过牌×0.15 + 控制×0.15 + 防御×0.15 + 回复×0.1</div>' +
      '<div>各维贡献：' + esc(parts.join('，')) + '</div></div>';
  }
  function skillTagsHtml(sid) {
    var spec = (QBS.SKILLS_SPEC && QBS.SKILLS_SPEC.skills &&
      QBS.SKILLS_SPEC.skills.filter(function (x) { return x.skill_id === sid || x.id === sid; })[0]) || {};
    var typeMap = { active: '主动技', passive: '锁定技', locked: '锁定技', limited: '限定技', awakening: '觉醒技', trigger: '触发技' };
    var t = typeMap[spec.type] || (spec.trigger ? '触发技' : '主动技');
    var phase = spec.phase || (spec.trigger ? '任意阶段' : '出牌阶段');
    var freq = spec.limit_domain === 'once_per_game' ? '每局 1 次'
      : (spec.limit_domain === 'once_per_turn' ? '每阶段 1 次' : '常驻');
    var cost = spec.cost && /discard/.test(spec.cost) ? '弃 1 张牌'
      : (spec.cost && /hp|life/.test(spec.cost) ? '失去 1 点体力' : '无');
    return '<div class="codex-skill-tags"><span>' + esc(t) + '</span><span>' + esc(phase) +
      '</span><span>' + esc(freq) + '</span><span>代价：' + esc(cost) + '</span></div>';
  }
  function renderMenu() {
    currentScreen = 'menu';
    if (!rootEl) return;
    var cfg = menuCfg();
    var entries = (cfg.center_right && cfg.center_right.entries) || [];
    var entryIcons = { hero_codex: 'codex', hero_shop: 'shop', card_cosmetics: 'cards', replay: 'history' };
    var top = cfg.top_bar || [];
    function topById(id) { return top.filter(function (x) { return x.id === id; })[0] || {}; }
    var root = QBS.UIState || {};
    var html = '<div class="screen screen-menu">' +
      '<div class="menu-topbar"></div>' +
      '<img class="menu-avatar" src="assets/heroes/s1_cowboy.jpg" alt="">' +
      '<div class="menu-nameplate paper-panel cut8">' + esc(root.playerName || '七步之内') + '</div>' +
      '<div class="menu-stat coins" data-act="shop-coin">' + iconSvg('coin') + '<span>' + esc(topById('coins').label || '金币') + ' <b>' + (root.coins != null ? root.coins : (ledgerState() ? ledgerState().coins : 1200)) + '</b></span></div>' +
      '<div class="menu-stat gems" data-act="shop-points">' + iconSvg('gem') + '<span>' + esc(topById('gem_points').label || '宝石积分') + ' <b>' + (root.gems != null ? root.gems : (ledgerState() ? ledgerState().points : 0)) + '</b></span></div>' +
      '<button class="menu-settings" data-act="settings" aria-label="设置">' + iconSvg('settings') + '</button>' +
      '<div class="menu-brand"><strong>七步杀</strong><span>六赛季群雄 · 三国名将同场</span></div>' +
      '<button class="menu-primary" data-act="menu-start"><span>' + esc((cfg.center_left && cfg.center_left.label) || '开始对局') + '</span><small>选择模式 · 组建你的牌局</small></button>' +
      '<div class="menu-primary-sub">' + esc((cfg.center_left && cfg.center_left.sublabel) || '') + '</div>' +
      '<div class="menu-entries">' + entries.map(function (e) {
        return '<div class="menu-entry' + (e.enabled ? '' : ' disabled') + '" data-act="menu-entry" data-entry-id="' + esc(e.id) + '" data-enabled="' + (e.enabled ? '1' : '0') + '">' +
          '<div class="menu-entry-icon">' + iconSvg(e.enabled ? (entryIcons[e.id] || 'cards') : 'lock') + '</div>' +
          '<div class="menu-entry-text"><span class="menu-entry-title">' + esc(e.label) + '</span>' +
          '<span class="menu-entry-sub">' + esc(e.sublabel || '') + '</span></div>' +
          (e.enabled ? '' : '<span class="menu-entry-tag">敬请期待</span>') +
          (e.id === 'card_cosmetics' && root.pendingPack ? '<span class="menu-entry-dot">待领取</span>' : '') +
          '<span class="menu-entry-arrow">›</span></div>';
      }).join('') + '</div>' +
      '<div class="menu-version">七步杀 · 最终试玩版 v1.0.12</div>' +
    '</div>';
    rootEl.innerHTML = html;
    refs = null; firstPaint = true; clearTimers();
  }
  Render.renderMenu = renderMenu;

  function roleText(role) {
    var l = lang();
    return (l.identities && l.identities[role]) || (l.roles && l.roles[role]) || role;
  }
  function renderModes() {
    currentScreen = 'modes';
    if (!rootEl) return;
    var core = QBS.Core || {};
    var modes = core.MODES || {};
    var order = ['duel', 'identity5', 'identity8'];
    var hints = {
      duel: uiLabel('mode.duel_hint'),
      identity5: uiLabel('mode.identity_hint'),
      identity8: uiLabel('mode.identity8_hint')
    };
    var balance = uiCache.duelBalance ? ' checked' : '';
    var html = '<div class="screen screen-modes">' +
      '<button class="copper-btn mode-back" data-act="modes-back">‹ ' + esc(uiLabel('mode.back')) + '</button>' +
      '<h2 style="position:absolute;left:220px;top:36px;margin:0;color:var(--text-light);font:700 30px/1.2 "QBS Serif",serif;z-index:2">' + esc(uiLabel('mode.title')) + '</h2>' +
      '<div class="mode-cards">' + order.map(function (id) {
        var m = modes[id] || {};
        var roles = (m.roles || []).map(roleText).join(' · ');
        var title = uiLabel('mode.' + id);
        return '<div class="mode-card" data-act="mode-pick" data-mode="' + esc(id) + '">' +
          '<div class="mode-seats">' + esc((m.seats || '') + ' ' + uiLabel('mode.seats')) + '</div>' +
          '<h2>' + esc(title) + '</h2>' +
          '<div class="mode-roles">' + esc(uiLabel('mode.roles')) + '：' + esc(roles) + '</div>' +
          '<div class="mode-roles">' + esc(uiLabel('mode.selection')) + '：' + esc(m.selection || 3) + ' 选 1</div>' +
          (id === 'duel' ? '<label class="mode-balance" data-act="mode-balance-stop"><input type="checkbox" data-field="duel-balance"' + balance + '> ' + esc(uiLabel('mode.balance')) + '</label>' : '') +
          '<div class="mode-note">' + esc(hints[id] || '') + '</div>' +
          '<button class="copper-btn mode-go" data-act="mode-pick" data-mode="' + esc(id) + '">' + esc(uiLabel('mode.start')) + '</button>' +
        '</div>';
      }).join('') + '</div>' +
    '</div>';
    rootEl.innerHTML = html;
    refs = null; firstPaint = true; clearTimers();
  }
  Render.renderModes = renderModes;

  function renderSelection() {
    currentScreen = 'select';
    if (!rootEl) return;
    var core = QBS.Core || {};
    var mode = uiCache.mode || 'identity5';
    var pool = uiCache.selectionPool || core.getSelectionPool({ mode: mode, duelBalance: uiCache.duelBalance });
    var heroes = core.listHeroes ? core.listHeroes() : [];
    var byId = {};
    heroes.forEach(function (h) { byId[h.id] = h; });
    var reasons = core.banReasons ? core.banReasons() : {};
    var offers = pool.offers || [];
    var minW = offers.length >= 5 ? 240 : 300;
    var IDENTITY_CN = { lord: '主公', loyalist: '忠臣', rebel: '反贼', traitor: '内奸' };
    var myIdentity = IDENTITY_CN[uiCache.selectionIdentity] || '';
    var lordSeat = uiCache.selectionLordSeat;
    var recWeights = uiCache.selectionIdentity === 'rebel' ? { damage: 0.3, burst: 0.3, draw: 0.2, control: 0.2 }
      : (uiCache.selectionIdentity === 'lord' || uiCache.selectionIdentity === 'loyalist')
        ? { defense: 0.3, heal: 0.25, control: 0.25, damage: 0.2 }
        : { burst: 0.35, control: 0.3, draw: 0.2, defense: 0.15 };
    var recId = '', recScore = -1;
    offers.forEach(function (hid) {
      var m = heroMetaById(hid);
      var sc = -1;
      if (m && m.stats) {
        sc = 0;
        Object.keys(recWeights).forEach(function (k) { sc += Number(m.stats[k] || 0) * recWeights[k]; });
      } else {
        var h0 = byId[hid] || {};
        sc = ({ 'S+': 5, S: 4, A: 3, B: 2 })[h0.rating] || 1;
      }
      if (sc > recScore) { recScore = sc; recId = hid; }
    });
    if (!recId && offers.length && QBS.RNG) {
      recId = offers[Math.floor(QBS.RNG.derive(uiCache.matchSeed || 1, 'draft', 99)() * offers.length)];
    }
    var candidates = offers.map(function (hid) {
      var h = byId[hid] || {};
      var nm = heroLangName(hid, h.name);
      var skills = (h.skills || []).map(function (sid) {
        var lord = core.isLordSkill && core.isLordSkill(sid);
        return '<div class="' + (lord ? 'lord-off' : '') + '">' + esc(tSkill(sid)) + (lord ? ' [' + esc(uiLabel('select.lord')) + ']' : '') + '</div>';
      }).join('');
      return '<div class="select-card" data-act="select-hero" data-hero-id="' + esc(hid) + '" style="width:' + minW + 'px">' +
        (hid === recId ? '<span class="select-rec-tag">推荐</span>' : '') +
        '<img src="' + esc(heroArt(h)) + '" alt="' + esc(nm) + '" onerror="this.style.display=\'none\'">' +
        '<div class="sel-name">' + esc(nm) + '</div>' +
        '<div class="sel-meta">' + esc(heroLangTitle(hid, h.title) || h.faction || '') + ' · ' + esc(h.faction || '') + ' · 体力 ' + esc(h.hp) + '</div>' +
        '<div class="sel-skills">' + skills + '</div>' +
        '<button class="copper-btn" data-act="select-hero" data-hero-id="' + esc(hid) + '">' + esc(uiLabel('select.confirm')) + '</button>' +
      '</div>';
    }).join('');
    var banned = pool.banned || [];
    var bannedHtml = banned.map(function (hid) {
      var nm = heroLangName(hid, (byId[hid] || {}).name);
      var tag = (pool.mustBan || []).indexOf(hid) >= 0 ? uiLabel('select.must') : uiLabel('select.suggest');
      return '<span class="ban-chip"><b>[' + esc(tag) + ']</b> ' + esc(nm) + '：' + esc(reasons[hid] || '') + '</span>';
    }).join('');
    var html = '<div class="screen screen-select">' +
      '<div class="select-head">' +
        '<button class="copper-btn codex-back" data-act="select-back" style="width:100px">‹</button>' +
        '<h2>' + esc(uiLabel('select.title')) + '</h2>' +
        '<span class="select-sub">' + esc(mode === 'duel' ? uiLabel('select.duel_hint') : uiLabel('select.identity_hint')) +
          (uiCache.duelBalance && mode === 'duel' ? ' · ' + esc(uiLabel('mode.balance')) : '') + '</span>' +
        '<button class="paper-btn" data-act="select-reroll" style="min-height:56px;padding:0 20px">' + esc(uiLabel('select.reroll')) + '</button>' +
      '</div>' +
      '<div class="select-timer-bar"><i></i></div>' +
      (myIdentity ? '<div class="select-identity-bar"><span class="select-identity-tag">' + esc(myIdentity) +
        '</span><span>身份已随机分配 · 仅你可见其余暗置 · 种子 ' + esc(String(uiCache.matchSeed || '').slice(0, 10)) + '</span></div>' : '') +
      '<div class="select-candidates">' + candidates + '</div>' +
      '<div class="select-foot">' + (lordSeat === 0 ? '你是主公（先手 · 体力上限 +1）' :
        (lordSeat > 0 ? '主公已亮身份 · 第 ' + (lordSeat + 1) + ' 位（先手 · 体力上限 +1）' : '单挑 · 先手随机')) +
        ' · 其他玩家：已选/未选（暗置）</div>' +
      '<div class="select-banned"><h3>' + esc(uiLabel('select.banned')) + '（' + banned.length + '）</h3><div class="select-banned-list">' + bannedHtml + '</div></div>' +
    '</div>';
    rootEl.innerHTML = html;
    refs = null; firstPaint = true; clearTimers();
  }
  Render.renderSelection = renderSelection;

  function filteredHeroes() {
    var arr = heroList();
    if (uiCache.codexSeason && uiCache.codexSeason !== 'ALL') {
      arr = arr.filter(function (h) { return String(h.season).toLowerCase() === String(uiCache.codexSeason).toLowerCase(); });
    }
    var q = String(uiCache.codexQuery || '').trim();
    if (q) {
      arr = arr.filter(function (h) {
        return String(heroLangName(h.id, h.name) || '').indexOf(q) >= 0 ||
               String(heroLangTitle(h.id, h.title) || '').indexOf(q) >= 0 ||
               String(h.faction || '').indexOf(q) >= 0;
      });
    }
    if (uiCache.codexSort === 'hp') arr.sort(function (a, b) { return b.hp - a.hp; });
    else if (uiCache.codexSort === 'rating') {
      var ord = { 'S+': 4, S: 3, A: 2, B: 1 };
      // 评级来自 hero-meta（原创 42 英雄），heroes.js 本体不含 rating，需回退查 meta
      var ratingRank = function (h) { var m = heroMetaById(h.id); return ord[h.rating || (m && m.rating)] || 0; };
      arr.sort(function (a, b) { return ratingRank(b) - ratingRank(a); });
    }
    return arr;
  }
  function codexSkinById(id) {
    var list = (QBS.Ledger && QBS.Ledger.HERO_SKINS) || [];
    for (var i = 0; i < list.length; i++) if (list[i].id === id) return list[i];
    return null;
  }
  function codexBarHtml(name, seasons) {
    return '<div class="codex-bar">' +
      '<button class="copper-btn codex-back" data-act="codex-back" aria-label="返回">‹</button>' +
      '<div class="codex-title">英雄图鉴<span class="codex-crumb"> › ' + esc(name) + '</span></div>' +
      '<div class="codex-filters">' +
        '<label class="codex-filter"><span>赛季</span><select class="codex-select" data-act="codex-season" aria-label="按赛季筛选">' + seasons.map(function (s) {
          return '<option value="' + esc(s) + '"' + (s.toLowerCase() === String(uiCache.codexSeason || 'ALL').toLowerCase() ? ' selected' : '') + '>' +
                 (s === 'ALL' ? '全部赛季' : esc(seasonLabel(s))) + '</option>';
        }).join('') + '</select></label>' +
        '<input class="codex-search" data-act="codex-search" type="search" placeholder="搜索英雄 / 势力" value="' + esc(uiCache.codexQuery || '') + '" aria-label="搜索英雄或势力">' +
        '<label class="codex-filter"><span>排序</span><select class="codex-select" data-act="codex-sort" aria-label="排序方式">' +
          [['default', '默认顺序'], ['hp', '体力降序'], ['rating', '评级降序']].map(function (p) {
            return '<option value="' + p[0] + '"' + (p[0] === uiCache.codexSort ? ' selected' : '') + '>' + p[1] + '</option>';
          }).join('') + '</select></label>' +
      '</div>' +
    '</div>';
  }
  function codexSkinModalHtml(h, name, pts) {
    if (!uiCache.codexAppearance) return '';
    var data = null;
    try { data = QBS.Ledger && QBS.Ledger.getHeroSkins ? QBS.Ledger.getHeroSkins(h.id) : null; } catch (e) {}
    if (!data) return '';
    var art = heroArt(h);
    var app = equippedAppearance(h.id);
    var cards = data.items.map(function (it) {
      var cls = 'codex-skin-card' + (it.equipped ? ' is-equipped' : '') + (it.owned ? ' is-owned' : '');
      var frameCls = 'skin-frame skin-thumb' + (it.id !== 'default' ? ' skin-' + it.id : '');
      var btn;
      if (it.equipped) btn = '<button type="button" class="codex-skin-btn is-equipped" disabled>已装备</button>';
      else if (it.owned) btn = '<button type="button" class="codex-skin-btn" data-act="codex-skin-equip" data-hero-id="' + esc(h.id) + '" data-skin-id="' + esc(it.id) + '">装备</button>';
      else btn = '<button type="button" class="codex-skin-btn is-buy' + (it.affordable ? '' : ' is-poor') + '" data-act="codex-skin-buy" data-hero-id="' + esc(h.id) + '" data-skin-id="' + esc(it.id) + '">解锁 · ' + it.price + ' 积分</button>';
      return '<div class="' + cls + '">' +
        '<div class="' + frameCls + '"><img src="' + esc(art) + '" alt="' + esc(it.name) + '" onerror="this.style.display=\'none\'"></div>' +
        '<div class="codex-skin-name">' + esc(it.name) + (it.owned && it.id !== 'default' ? '<span class="codex-skin-owned">已拥有</span>' : '') + '</div>' +
        '<div class="codex-skin-desc">' + esc(it.desc) + '</div>' + btn + '</div>';
    }).join('');
    var cf = app && app.cardface ? app.cardface.name : '默认';
    var cb = app && app.cardback ? app.cardback.name : '默认';
    return '<div class="codex-skin-mask" data-act="codex-appearance-close">' +
      '<div class="codex-skin-panel" data-act="codex-skin-panel">' +
        '<div class="codex-skin-head">' +
          '<div><h3>英雄外观装备</h3><small>' + esc(name) + ' · 仅换展示外观，不改属性</small></div>' +
          '<div class="codex-skin-points"><span>我的积分</span><b>' + pts + '</b></div>' +
          '<button type="button" class="copper-btn codex-skin-close" data-act="codex-appearance-close" aria-label="关闭">×</button>' +
        '</div>' +
        '<p class="codex-skin-tip">「外观装备」给这位英雄换两种外观：<b>立绘装帧</b>（消耗积分解锁，装备后显示在图鉴立绘与对局头像上）；<b>卡面 / 卡背</b>（手牌与牌堆外观，在商城中获取与装备）。</p>' +
        '<div class="codex-skin-grid">' + cards + '</div>' +
        (uiCache.codexSkinMsg ? '<div class="codex-skin-msg">' + esc(uiCache.codexSkinMsg) + '</div>' : '') +
        '<div class="codex-skin-slots">' +
          '<div class="codex-skin-slot"><span>当前卡面</span><b>' + esc(cf) + '</b></div>' +
          '<div class="codex-skin-slot"><span>当前卡背</span><b>' + esc(cb) + '</b></div>' +
          '<button type="button" class="copper-btn codex-skin-manage" data-act="codex-appearance-manage" data-hero-id="' + esc(h.id) + '">管理卡面 · 卡背装备 ›</button>' +
        '</div>' +
      '</div>' +
    '</div>';
  }
  function renderCodex() {
    currentScreen = 'codex';
    if (!rootEl) return;
    var all = heroList(); // 82 heroes
    var arr = filteredHeroes();
    var seasons = ['ALL'];
    all.forEach(function (x) {
      var s = String(x.season || '').toUpperCase();
      if (seasons.indexOf(s) < 0) seasons.push(s);
    });
    if (!arr.length) {
      rootEl.innerHTML = '<div class="screen screen-codex">' + codexBarHtml('未找到', seasons) +
        '<div class="codex-left"></div><div class="codex-right"><div class="codex-empty paper-panel">没有匹配的英雄，试试清除搜索或切换赛季</div></div></div>';
      refs = null; firstPaint = true; clearTimers();
      return;
    }
    if (uiCache.codexIndex >= arr.length) uiCache.codexIndex = 0;
    if (uiCache.codexIndex < 0) uiCache.codexIndex = arr.length - 1;
    var h = arr[uiCache.codexIndex];
    var meta = heroMetaById(h.id);
    var name = heroLangName(h.id, h.name);
    var quote = heroLangQuote(h.id, h.quote);
    var skills = (h.skills || []).map(function (sid) {
      return { sid: sid, name: tSkill(sid), text: tSkill(sid, 'text'),
               lord: !!(QBS.Core && QBS.Core.isLordSkill && QBS.Core.isLordSkill(sid)) };
    });
    var mastery = storageGet('qbs.mastery', {})[h.id] || 0;
    var art = heroArt(h);
    var compareHero = uiCache.codexCompareId && heroList().filter(function (x) { return x.id === uiCache.codexCompareId; })[0];
    var compareStats = compareHero && heroMetaById(compareHero.id) && heroMetaById(compareHero.id).stats;
    var radar = meta && meta.stats ? radarSvg(meta.stats, compareStats) : '<div class="codex-no-stats">' + esc(uiLabel('codex.no_stats')) + '</div>';
    var rating = h.rating || (meta && meta.rating) || '—';
    var basis = (meta && meta.rating_basis) || h.rating_basis || '';
    var mastered = storageGet('qbs.skill_lessons', {}) || {};
    var skinId = heroSkinId(h.id);
    var skinInfo = skinId !== 'default' ? codexSkinById(skinId) : null;
    var ls = null;
    try { ls = ledgerState(); } catch (e) {}
    var pts = ls && ls.points != null ? (Number(ls.points) || 0) : 0;
    var html = '<div class="screen screen-codex">' +
      codexBarHtml(name, seasons) +
      '<div class="codex-left">' +
        '<button type="button" class="codex-arrow prev" data-act="codex-prev" aria-label="上一名英雄">‹</button>' +
        '<div class="codex-art-frame skin-frame' + (skinId !== 'default' ? ' skin-' + skinId : '') + ' switching" data-act="codex-art" title="点击查看高清立绘" style="--season-accent:' + seasonAccent(h.season) + '">' +
          '<img src="' + esc(art) + '" alt="' + esc(name) + '" onerror="this.style.display=\'none\'">' +
          (skinInfo ? '<span class="skin-ribbon">' + esc(skinInfo.name) + '</span>' : '') +
        '</div>' +
        '<button type="button" class="codex-arrow next" data-act="codex-next" aria-label="下一名英雄">›</button>' +
        '<div class="codex-page"><b>' + String(uiCache.codexIndex + 1).padStart(2, '0') + '</b> / ' + String(arr.length).padStart(2, '0') + ' · ' + esc(seasonLabel(h.season)) + '</div>' +
      '</div>' +
      '<div class="codex-right" style="--season-accent:' + seasonAccent(h.season) + '">' +
        '<div class="codex-head">' +
          '<div class="codex-head-main">' +
            '<div class="codex-name-row"><div class="codex-name">' + esc(name) + '</div>' +
              (heroLangAka(h.id) ? '<div class="codex-aka">' + esc(heroLangAka(h.id)) + '</div>' : '') + '</div>' +
            '<div class="codex-meta-line"><span class="codex-faction">' + esc(h.faction || '') + '</span>' +
              '<span class="codex-season-chip">' + esc(seasonLabel(h.season)) + '</span></div>' +
          '</div>' +
          '<div class="codex-hp">' + Array.apply(null, { length: h.hp }).map(function () { return '<i></i>'; }).join('') +
            '<span>' + h.hp + '/' + h.hp + '</span></div>' +
        '</div>' +
        (quote ? '<div class="codex-quote">「' + esc(quote) + '」</div>' : '') +
        '<div class="codex-skills">' + skills.map(function (sk, i) {
          var done = !!(mastered[h.id] && mastered[h.id][sk.sid]);
          return '<div class="codex-skill" data-act="skill-modal-open" data-hero-id="' + esc(h.id) + '" data-skill-index="' + i + '">' +
            '<div class="codex-skill-head"><div class="codex-skill-name">' + esc(sk.name) +
              (sk.lord ? ' <span class="lord-tag">' + esc(uiLabel('select.lord')) + '</span>' : '') +
              (done ? ' <span class="codex-skill-done">✓ 已掌握</span>' : '') + '</div>' +
              '<button type="button" class="codex-sandbox-btn" data-act="codex-sandbox" data-hero-id="' + esc(h.id) + '" data-skill-index="' + i + '">技能试玩 ▶</button></div>' +
            skillTagsHtml(sk.sid) +
            '<div class="codex-skill-text">' + esc(sk.text) + '</div>' +
            '</div>';
        }).join('') + '</div>' +
        '<div class="codex-analytics">' +
          '<div class="codex-radar">' + radar + '</div>' +
          '<div class="codex-analytics-main">' +
            '<div class="codex-rating-row">' +
              '<div class="codex-rating"><div class="codex-rating-label">综合评级</div><div class="codex-rating-val">' + esc(rating) + '</div></div>' +
              '<button type="button" class="codex-info-btn" data-act="codex-rating-info" title="查看评级公式">ⓘ 评级公式</button>' +
              '<div class="codex-compare-row"><label>对比英雄</label><select class="codex-select" data-act="codex-compare" aria-label="选择对比英雄">' +
                '<option value="">不对比</option>' +
                heroList().filter(function (x) {
                  var m = heroMetaById(x.id);
                  return m && m.stats && x.id !== h.id;
                }).map(function (x) {
                  return '<option value="' + esc(x.id) + '"' + (uiCache.codexCompareId === x.id ? ' selected' : '') + '>' +
                    esc(heroLangName(x.id, x.name)) + '</option>';
                }).join('') + '</select></div>' +
            '</div>' +
            (basis ? '<div class="codex-positioning">' + esc(basis) + '</div>' : '') +
            (uiCache.codexRatingInfo ? ratingFormulaHtml(meta && meta.stats, rating) : '') +
            '<div class="codex-mastery"><div class="codex-mastery-label">熟练度 <b>' + mastery + '</b> / 20</div><div class="codex-mastery-bar">' +
              Array.apply(null, { length: 20 }).map(function (_, i) { return '<i class="' + (i < mastery ? 'on' : '') + '"></i>'; }).join('') +
            '</div></div>' +
          '</div>' +
        '</div>' +
        '<div class="codex-actions">' +
          '<button type="button" class="copper-btn codex-action-btn" data-act="codex-brief" data-hero-id="' + esc(h.id) + '">技能速读</button>' +
          '<button type="button" class="copper-btn codex-action-btn codex-app-btn" data-act="codex-appearance" data-hero-id="' + esc(h.id) + '">外观装备<small>积分 ' + pts + '</small></button>' +
        '</div>' +
      '</div>' +
      codexSkinModalHtml(h, name, pts) +
      '<div class="codex-lightbox' + (uiCache.codexLightbox ? ' show' : '') + '" data-act="codex-lightbox-close">' +
        '<img src="' + esc(art) + '" alt="' + esc(name) + '">' +
        '<button type="button" class="copper-btn codex-lightbox-close" data-act="codex-lightbox-close">×</button>' +
        '<div class="codex-lightbox-name">' + esc(name) + '</div>' +
      '</div>' +
    '</div>';
    rootEl.innerHTML = html;
    refs = null; firstPaint = true; clearTimers();
  }
  Render.renderCodex = renderCodex;


  function renderSkillBrief(heroId) {
    currentScreen = 'guide-brief';
    if (!rootEl) return;
    var briefs = (tutorialCfg().layer3 && tutorialCfg().layer3.skill_briefs) || [];
    var b = briefs.filter(function (x) { return x.hero_id === heroId; })[0] || briefs[0];
    if (!b) { renderCodex(); return; }
    var note = (tutorialCfg().layer3 && tutorialCfg().layer3.top_note) || '可跳过 · 可在图鉴回看';
    var html = '<div class="screen screen-guide">' +
      '<div class="paper-panel cut8 guide-panel">' +
        '<div class="guide-top-note">' + esc(note) + '</div>' +
        '<div class="guide-art"><img src="' + esc(b.art || ('assets/heroes/' + b.hero_id + '.jpg')) + '" alt=""></div>' +
        '<div class="guide-hp">' + Array.apply(null, { length: b.hp || 3 }).map(function () { return '<i></i>'; }).join('') +
          '<span>' + (b.hp || 3) + '/' + (b.hp || 3) + '</span></div>' +
        '<div class="guide-faction">' + esc(b.faction || '') + '</div>' +
        '<div class="guide-vline"></div>' +
        (b.lines || []).slice(0, 3).map(function (l, i) {
          return '<div class="guide-skill-row" data-act="skill-modal-open" data-hero-id="' + esc(b.hero_id) + '" data-skill-index="' + i + '" style="top:' + (60 + i * 160) + 'px"><h4>' + esc(l.skill_name) + '</h4><p>' + esc(l.line_text) + '</p></div>';
        }).join('') +
        '<div class="guide-reminder"><b>本局提醒</b><span>' + esc(b.reminder || '') + '</span></div>' +
        '<button class="paper-btn guide-skip-btn" data-act="guide-brief-skip">跳过</button>' +
        '<button class="copper-btn guide-start-btn" data-act="guide-brief-done">开始对局</button>' +
        '<button class="copper-btn guide-close-btn" data-act="guide-brief-done">×</button>' +
      '</div>' +
    '</div>';
    rootEl.innerHTML = html;
    refs = null; firstPaint = true;
  }
  Render.renderSkillBrief = renderSkillBrief;

  function renderGuideStages() {
    currentScreen = 'guide-stages';
    if (!rootEl) return;
    var cfg = tutorialCfg().layer2 || {};
    var stages = cfg.stages || [];
    var html = '<div class="screen screen-guide">' +
      '<div class="paper-panel cut8 guide-stages">' +
        '<h2>阶梯教学 · ' + stages.length + ' 关</h2>' +
        stages.map(function (s, i) {
          return '<div class="guide-stage-item" data-act="guide-stage" data-stage="' + (i + 1) + '">' +
            '<b>' + String(s.stage).padStart(2, '0') + '</b><span>' + esc(s.title) + ' · ' + esc(s.new_concept) + '</span>' +
            '<small>' + esc(s.hint || '') + '</small></div>';
        }).join('') +
        '<button class="paper-btn" data-act="codex-back" style="margin-top:20px;min-height:56px;width:200px">返回主界面</button>' +
      '</div></div>';
    rootEl.innerHTML = html;
    refs = null; firstPaint = true;
  }
  Render.renderGuideStages = renderGuideStages;

  function guideHudHtml(stageNum) {
    var cfg = tutorialCfg().layer2 || {};
    var stages = cfg.stages || [];
    var s = stages[Number(stageNum) - 1] || stages[0];
    if (!s) return '';
    return '<div class="guide-bar">' +
      '<span class="guide-stage">第 ' + s.stage + '/' + (cfg.total_stages || stages.length) + ' 关 · ' + esc(s.title) + '</span>' +
      '<span class="guide-objective">' + esc(s.objective) + '</span>' +
      '<button class="copper-btn guide-skip" data-act="guide-skip">跳过引导</button>' +
      '</div>' +
      '<div class="guide-tip"><h3>' + esc(s.title) + '</h3><p>' + esc(s.hint || '') + '</p>' +
      '<p>' + esc(s.new_concept || '') + '</p>' +
      '<button class="paper-btn" data-act="guide-next">下一关 ›</button></div>';
  }
  Render.hud = function () { return uiCache.guideMode ? guideHudHtml(uiCache.guideStage) : ''; };

  Render.mount = function (el) {
    if (rootEl !== el) {
      rootEl = el;
      refs = null;
      degraded = false;
      firstPaint = true;
      clearTimers();
      seatCache = {}; handCache = {}; leaving = {};
    }
    QBS.UIState = QBS.UIState || { selectedUid: null, targetPid: null, singleTarget: false, selectedDiscard: [], detail: null, pendingSelectUid: null };
  };
  Render.setScreen = function (name) { currentScreen = name; };
  Render.screen = function () { return currentScreen; };
  function renderStatusPill(state) {
    var d = document;
    var host = d.getElementById('qbs-status-pill');
    var waiting = !!(state && state.current != null && state.current !== state.self &&
      !(state.pending && state.pending.pid === state.self));
    if (!waiting) {
      if (host && host.parentNode) host.parentNode.removeChild(host);
      return;
    }
    var name = QBS.DisplayResolver ? QBS.DisplayResolver.player(state.current, state) : ('角色' + (state.current + 1));
    var act = state.phase === 'draw' ? '摸牌' : (state.phase === 'play' ? '出牌' : '行动');
    if (!host) {
      host = d.createElement('div');
      host.id = 'qbs-status-pill';
      host.className = 'qbs-status-pill';
      (d.getElementById('stage') || d.body).appendChild(host);
    }
    host.innerHTML = '<i class="qbs-status-spin"></i><span>等待 ' + esc(name) + ' ' + act + '</span>';
  }
  /*__DEBUG_START__*/
  function renderDebugActions(state) {
    var D = QBS.DisplayResolver;
    var host = document.getElementById('qbs-debug-actions');
    var on = !!(D && !D.RELEASE && D.debug && D.debug.showLegalActions);
    var targets = Object.create(null);
    if (on) {
      var addPid = function (pid) { if (pid != null) targets[pid] = true; };
      (state.legal || []).forEach(function (a) {
        (a.targets || []).forEach(addPid);
      });
      var opts = state.pending && state.pending.options ? state.pending.options : [];
      opts.forEach(function (o) {
        var pid = o.victim != null ? o.victim : (o.params && o.params.target != null ? o.params.target : o.pid);
        if (pid != null) addPid(pid);
      });
    }
    var pids = Object.keys(targets);
    function clearMarks() {
      if (host && host.parentNode) host.parentNode.removeChild(host);
      Array.prototype.forEach.call(document.querySelectorAll('.is-debug-target'), function (n) {
        n.classList.remove('is-debug-target');
      });
    }
    if (!on || !pids.length) { clearMarks(); return; }
    var names = [];
    for (var i = 0; i < pids.length; i++) {
      try { names.push(D.player(Number(pids[i]), state)); }
      catch (e) { console.warn('[DisplayResolver] debug target skipped: ' + e.message); }
    }
    if (!names.length) { clearMarks(); return; }
    if (!host) {
      host = document.createElement('div');
      host.id = 'qbs-debug-actions';
      host.className = 'qbs-debug-actions';
      (document.getElementById('stage') || document.body).appendChild(host);
    }
    host.textContent = '可选目标：' + names.join('、');
    pids.forEach(function (pid) {
      var seat = document.querySelector('.seat[data-pid="' + pid + '"]');
      if (seat) seat.classList.add('is-debug-target');
    });
  }
  function runUiSelfCheck() {
    var D = QBS.DisplayResolver;
    var on = !!(D && !D.RELEASE && D.debug && D.debug.showBounds);
    var marked = document.querySelectorAll('.qbs-bounds-mark');
    Array.prototype.forEach.call(marked, function (n) {
      n.classList.remove('qbs-bounds-mark');
      n.style.outline = ''; n.style.outlineOffset = '';
    });
    if (!on) return;
    var nodes = document.querySelectorAll('#app .seat, #app .action-bar, #app .table-center, #app .hand-card, #app .pile-stack');
    Array.prototype.forEach.call(nodes, function (n) {
      var r = n.getBoundingClientRect();
      n.classList.add('qbs-bounds-mark');
      n.style.outline = '1px solid #E05252';
      n.style.outlineOffset = '-1px';
      n.setAttribute('data-bounds', (n.className || n.tagName) + ' ' + Math.round(r.width) + 'x' + Math.round(r.height));
    });
    Array.prototype.forEach.call(document.querySelectorAll('#app div'), function (n) {
      var st = getComputedStyle(n);
      var m = /rgba?\([^)]*,\s*([\d.]+)\s*\)/.exec(st.backgroundColor || '');
      var alpha = m ? Number(m[1]) : 0;
      var r = n.getBoundingClientRect();
      var visible = Number(st.opacity) > 0.05 && st.visibility !== 'hidden' && st.display !== 'none';
      if (visible && alpha > 0.05 && n.children.length === 0 && !String(n.textContent || '').trim() && r.width > 200 && r.height > 40) {
        console.warn('[ghost-panel] node=' + (n.className || n.id || n.tagName) + ' size=' + Math.round(r.width) + 'x' + Math.round(r.height));
      }
    });
  }
  /*__DEBUG_END__*/

  Render.render = function (state) {
    if (!rootEl || !state) return;
    if (QBS.DisplayResolver && QBS.DisplayResolver.setContext) QBS.DisplayResolver.setContext(state);
    lastState = state;
    currentScreen = 'battle';
    var ui = QBS.UIState || (QBS.UIState = { selectedUid: null, targetPid: null, singleTarget: false, selectedDiscard: [], detail: null, pendingSelectUid: null });
    try {
      if (degraded) {
        rootEl.innerHTML = buildFullHtml(state);
        captureRefs();
        return;
      }
      var boardKey = state.mode + ':' + state.seatCount + ':' + boardTemplate(state).name;
      if (!refs || !refs.app || !refs.app.isConnected || refs.app.parentNode !== rootEl ||
          !refs.handScroll || !refs.seatsTop || !refs.table ||
          (uiCache.boardKey && uiCache.boardKey !== boardKey)) {
        clearTimers();
        rootEl.innerHTML = buildFullHtml(state);
        captureRefs();
        seedCaches();
        firstPaint = true;
      }
      uiCache.boardKey = boardKey;
      renderIncremental(state, ui);
      firstPaint = false;
    } catch (e) {
      degraded = true;
      try { clearTimers(); rootEl.innerHTML = buildFullHtml(state); captureRefs(); } catch (e2) {}
      if (typeof console !== 'undefined' && console.warn) console.warn('[QBS Render] 增量更新异常，已回退整树重建：', e && e.message);
    }
    renderStatusPill(state);
    /*__DEBUG_START__*/
    renderDebugActions(state);
    runUiSelfCheck();
    /*__DEBUG_END__*/
    var hud = Render.hud();
    if (hud) {
      var host = rootEl.querySelector('[data-role="guide-hud"]');
      if (!host) { host = document.createElement('div'); host.setAttribute('data-role', 'guide-hud'); rootEl.appendChild(host); }
      host.innerHTML = hud;
    } else {
      var old = rootEl.querySelector('[data-role="guide-hud"]');
      if (old && old.parentNode) old.parentNode.removeChild(old);
    }
  };
  Render.refresh = function () {
    // 商城/学堂等非对局界面刷新时，禁止把对局 DOM 重绘回来（购卡背跳局根因）
    if (currentScreen !== 'battle') return;
    if (lastState) Render.render(lastState);
  };
  Render.lastState = function () { return lastState; };
  Render.esc = esc;
  Render.openSkillModal = function (heroId, skillKey) {
    var modal = document.getElementById('skill-modal');
    if (!modal) return false;
    var Data = QBS.Core && QBS.Core.Data;
    var hero = Data && Data.heroById[heroId];
    var skills = [];
    if (hero && Array.isArray(hero.skills)) {
      skills = hero.skills.map(function (sid) {
        var entry = (Data && Data.lang && Data.lang.skills && Data.lang.skills[sid]) || {};
        var nm = tSkill(sid);
        var tx = tSkill(sid, 'text');
        return {
          id: sid,
          name: (nm && nm !== sid) ? nm : (entry.name || sid),
          text: (tx && tx !== sid) ? tx : (entry.text || '')
        };
      });
    }
    if (!skills.length && lastState && Array.isArray(lastState.players)) {
      var p = lastState.players.filter(function (x) { return x.heroId === heroId; })[0];
      if (p && Array.isArray(p.skills)) skills = p.skills;
    }
    if (!skills.length) {
      var fallback = (lastState && lastState.players && lastState.players[lastState.self]) || null;
      if (fallback && Array.isArray(fallback.skills)) skills = fallback.skills;
    }
    var heroName = (hero && (hero.name || hero.title)) || (heroId || '武将');
    var body = skills.length ? skills.map(function (sk, i) {
      return '<div class="skill-modal-entry" data-skill-id="' + esc(sk.id || '') + '">' +
        '<h3>' + esc(sk.name || ('技能 ' + (i + 1))) + '</h3>' +
        '<p>' + esc(sk.text || '暂无技能描述') + '</p>' +
      '</div>';
    }).join('') : '<div class="skill-modal-entry"><p>暂无技能描述</p></div>';
    modal.innerHTML = '<div class="skill-modal-card" role="dialog" aria-modal="true">' +
      '<div class="skill-modal-head"><h2>' + esc(heroName) + ' · 技能全文</h2>' +
      '<button class="skill-modal-close" data-act="skill-modal-close" aria-label="关闭" type="button">×</button></div>' +
      '<div class="skill-modal-body">' + body + '</div>' +
      '<div class="skill-modal-foot"><button class="skill-modal-close-btn" data-act="skill-modal-close" type="button">关闭</button></div>' +
    '</div>';
    modal.classList.add('show');
    var target = null;
    if (typeof skillKey === 'number') target = modal.querySelectorAll('.skill-modal-entry')[skillKey];
    else if (typeof skillKey === 'string') {
      Array.prototype.forEach.call(modal.querySelectorAll('.skill-modal-entry'), function (node) {
        if (node.getAttribute('data-skill-id') === skillKey || node.textContent.indexOf(skillKey) >= 0) target = target || node;
      });
    }
    if (target) { target.classList.add('is-focus'); try { target.scrollIntoView({ block: 'nearest' }); } catch (e) {} }
    if (typeof sfx === 'function') sfx('tap');
    return true;
  };
  Render.closeSkillModal = function () {
    var modal = document.getElementById('skill-modal');
    if (!modal) return false;
    modal.classList.remove('show');
    modal.innerHTML = '';
    return true;
  };
  return Render;
});
