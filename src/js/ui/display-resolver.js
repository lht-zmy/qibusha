/*
 * 七步杀 · 唯一显示名解析器 DisplayResolver
 * ------------------------------------------------------------------
 * 铁律：所有面向用户的文本必须经过本模块，禁止逻辑层 ID / 拼接串直接上屏。
 *  - card(idOrObj)          → 中文牌名（glossary.json + lang-zh.json）
 *  - player(pidOrObj, ctx)  → player.displayName，禁止 P\d
 *  - action(type, params)   → 命名占位符模板，缺参抛错
 *  - skill / equip / marker / prompt / text / option
 *  - 缺失 key：console.warn('[i18n-miss] key=xxx') + 中文默认文案，绝不回显 key
 *  - debug.showLegalActions / debug.showI18nKey 默认 false，release 构建剥离
 */
(function (root, factory) {
  var ns = (typeof globalThis !== 'undefined' ? globalThis.QBS : null) || (root && root.QBS) || {};
  if (typeof globalThis !== 'undefined') globalThis.QBS = ns;
  if (root) root.QBS = ns;
  var out = ns.DisplayResolver = ns.DisplayResolver || {};
  if (typeof module === 'object' && module.exports) module.exports = out;
  factory(out, ns, root, typeof require === 'function' ? require : null);
})(typeof globalThis !== 'undefined' ? globalThis : this, function (D, QBS, root, localRequire) {
  'use strict';

  var RELEASE = !!(QBS && QBS.RELEASE);
  var debug = { showLegalActions: false, showI18nKey: false, showBounds: false };
  D.debug = debug;
  QBS.Debug = debug;
  D.RELEASE = RELEASE;

  var state = null;
  var indexed = false;
  var cardNames = Object.create(null);   // 归一化别名 → 中文牌名
  var skillNames = Object.create(null);
  var equipNames = Object.create(null);
  var markerNames = Object.create(null);
  var uiTexts = Object.create(null);
  var missingWarned = Object.create(null);

  var ACTION_TEMPLATES = {
    'action.strike': '对{target}使用【{card}】',
    'action.give_weapon': '把武器交给{target}',
    'action.chain': '令{target}横置',
    'action.reforge': '令{target}解除横置并摸一张牌',
    'action.discard': '弃置【{card}】',
    'action.take_fire': '受到 1 点火焰伤害',
    'action.choose_zone': '选择{owner}的一张牌',
    'action.reveal_suit': '展示【{card}】并声明花色',
    'action.pick_card': '选择一张牌',
    'action.use_card': '对{target}使用【{card}】'
  };
  var PROMPT_TEMPLATES = {
    'prompt.choose': '请选择',
    'prompt.borrowed_blade': '【他手之刃】请选择行动',
    'prompt.purge': '【变量清除】选择一张牌',
    'prompt.jungle_heart': '【丛林之心】选择一张牌',
    'prompt.chain': '【思维圣殿】选择一名角色',
    'prompt.purify_fire': '【净化之火】选择一张手牌',
    'prompt.purify_fire_def': '【净化之火】是否弃置这张牌'
  };
  var OPTION_TEMPLATES = {
    'option.give_weapon': '把武器交给{actor}',
    'option.discard': '弃置【{card}】',
    'option.take_fire': '受到 1 点火焰伤害',
    'option.pick_card': '选择一张牌'
  };
  var DEFAULT_TEXT = {
    card: '未知牌', skill: '未知技能', equip: '未知装备',
    marker: '未知标记', prompt: '请选择', action: '执行操作', option: '选项', player: '角色'
  };
  var PREFIX_RE = /^(card|trick|basic|equip|weapon|armor|mount|skill|prompt|action|option|ui|response)\./;
  var PLACEHOLDER_RE = /\{([A-Za-z_][A-Za-z0-9_]*)\}/g;

  function loadJSON(key, rel) {
    if (QBS && QBS[key]) return QBS[key];
    if (typeof localRequire === 'function') {
      try { return localRequire(rel); } catch (e) { return null; }
    }
    return null;
  }

  function norm(s) {
    return String(s == null ? '' : s)
      .replace(PREFIX_RE, '')
      .replace(/[\s_\-.]/g, '')
      .toLowerCase();
  }
  function warnMiss(key) {
    var k = String(key);
    if (missingWarned[k]) return;
    missingWarned[k] = true;
    if (typeof console !== 'undefined' && console.warn) console.warn('[i18n-miss] key=' + k);
  }
  function fill(tpl, params, key) {
    var p = params || {};
    return String(tpl).replace(PLACEHOLDER_RE, function (whole, name) {
      if (!Object.prototype.hasOwnProperty.call(p, name) || p[name] == null || p[name] === '') {
        throw new Error('[DisplayResolver] missing param {' + name + '} for ' + key);
      }
      return String(p[name]);
    });
  }
  function hasPlaceholder(s) { return /\{[A-Za-z_][A-Za-z0-9_]*\}/.test(String(s)); }

  function index() {
    if (indexed) return;
    indexed = true;
    var lang = loadJSON('LANG_ZH', '../data/lang-zh.json') || {};
    var glossary = loadJSON('GLOSSARY', '../data/glossary.json') || {};
    var cards = loadJSON('CARDS_JSON', '../data/cards.json') || {};
    uiTexts = lang.ui || {};

    var cardsDict = lang.cards || {};
    Object.keys(cardsDict).forEach(function (k) {
      cardNames[norm(k)] = String(cardsDict[k]);
    });
    (glossary.entries || []).forEach(function (e) {
      var name = e['本作名'] || e.name || '';
      if (!name) return;
      [e.name_key, e.key, e['本作名'], e['原名']].forEach(function (alias) {
        if (alias) cardNames[norm(alias)] = name;
      });
    });
    var skillDict = lang.skills || {};
    Object.keys(skillDict).forEach(function (k) {
      var v = skillDict[k];
      skillNames[norm(k)] = (v && (v.name || v)) || '';
    });
    (glossary.entries || []).forEach(function (e) {
      if (e.entry_type === 'skill' && (e['本作名'] || e.name)) {
        skillNames[norm(e.name_key || e.key)] = e['本作名'] || e.name;
      }
    });
    var equipDict = lang.equips || lang.equipment || {};
    Object.keys(equipDict).forEach(function (k) {
      var v = equipDict[k];
      equipNames[norm(k)] = (v && (v.name || v)) || '';
    });
    var markerDict = lang.markers || {};
    Object.keys(markerDict).forEach(function (k) {
      var v = markerDict[k];
      markerNames[norm(k)] = (v && (v.name || v)) || '';
    });
    // 兜底：部分牌定义里带中文 displayName / name
    var allCardDefs = cards.BASIC_CARDS || cards.TRICK_CARDS || cards.IDENTITY_CARDS || [];
    if (Array.isArray(allCardDefs)) {
      allCardDefs.forEach(function (c) {
        if (!c || !c.key) return;
        var n = c.displayName || c['本作名'] || c.name;
        if (n && /[\u4e00-\u9fa5]/.test(String(n))) cardNames[norm(c.key)] = String(n);
      });
    }
  }

  function isChinese(s) {
    return /[\u4e00-\u9fa5]/.test(String(s || ''));
  }
  function safeName(s, fallback) {
    var v = String(s == null ? '' : s);
    if (/^P\d+$/i.test(v) || !v) return fallback;
    return v;
  }

  // ---- 实体解析器 ----
  D.card = function (v) {
    index();
    if (v && typeof v === 'object') {
      var dn = safeName(v.displayName || v.name, '');
      if (isChinese(dn)) return dn;
      var nk = v.name_key || v.key || v.card_id || v.id;
      if (nk) {
        var hit = cardNames[norm(nk)];
        if (hit) return hit;
      }
      warnMiss('card.' + (v.name_key || v.card_id || v.key));
      return DEFAULT_TEXT.card;
    }
    var key = String(v == null ? '' : v);
    if (isChinese(key)) return key;
    var found = cardNames[norm(key)];
    if (found) return found;
    warnMiss('card.' + key);
    return DEFAULT_TEXT.card;
  };

  D.player = function (v, ctx) {
    index();
    var p = v;
    if (typeof v === 'number') {
      var list = (ctx && ctx.players) || (state && state.players) || (QBS && QBS.GameState && QBS.GameState.players) || [];
      p = list[v];
    }
    if (p && typeof p === 'object') {
      var n = safeName(p.displayName, '');
      if (!n) n = safeName(p.heroName, '');
      if (!n) n = safeName(p.name, '');
      if (n && isChinese(n)) return n;
      warnMiss('player.' + (p.id == null ? '?' : p.id));
      return DEFAULT_TEXT.player + (p.id == null ? '' : (Number(p.id) + 1));
    }
    if (typeof v === 'string' && !/^P\d+$/i.test(v)) return v;
    warnMiss('player.' + v);
    return DEFAULT_TEXT.player + (typeof v === 'number' ? (v + 1) : '');
  };

  D.skill = function (key) {
    index();
    var k = String(key == null ? '' : key);
    if (isChinese(k)) return k;
    var hit = skillNames[norm(k)];
    if (hit) return hit;
    warnMiss('skill.' + k);
    return DEFAULT_TEXT.skill;
  };
  D.equip = function (key) {
    index();
    var k = String(key == null ? '' : key);
    if (isChinese(k)) return k;
    var hit = equipNames[norm(k)] || cardNames[norm(k)];
    if (hit) return hit;
    warnMiss('equip.' + k);
    return DEFAULT_TEXT.equip;
  };
  D.marker = function (key) {
    index();
    var k = String(key == null ? '' : key);
    if (isChinese(k)) return k;
    var hit = markerNames[norm(k)];
    if (hit) return hit;
    warnMiss('marker.' + k);
    return DEFAULT_TEXT.marker;
  };

  function coerceParams(params, ctx) {
    var out = Object.assign({}, params || {});
    if (out.target != null && typeof out.target !== 'string') out.target = D.player(out.target, ctx);
    else if (typeof out.target === 'string' && /^\d+$/.test(out.target)) out.target = D.player(Number(out.target), ctx);
    if (out.actor != null && typeof out.actor !== 'string') out.actor = D.player(out.actor, ctx);
    if (out.owner != null && typeof out.owner !== 'string') out.owner = D.player(out.owner, ctx);
    if (out.card != null && typeof out.card === 'object') out.card = D.card(out.card);
    else if (out.card != null && typeof out.card === 'string' && !isChinese(out.card) && cardNames[norm(out.card)]) {
      out.card = cardNames[norm(out.card)];
    }
    return out;
  }

  D.action = function (type, params, ctx) {
    index();
    var tpl = ACTION_TEMPLATES[type] || uiTexts[type];
    if (!tpl) {
      warnMiss(type);
      return DEFAULT_TEXT.action;
    }
    return fill(tpl, coerceParams(params, ctx), type);
  };
  D.prompt = function (key, params, ctx) {
    index();
    var obj = key && typeof key === 'object' ? key : null;
    var k = obj ? (obj.key || obj.id) : key;
    var p = coerceParams(obj ? (obj.params || obj) : (params || {}), ctx);
    if (!k) return fill(PROMPT_TEMPLATES['prompt.choose'], {}, 'prompt.choose');
    var tpl = PROMPT_TEMPLATES[k] || uiTexts[k] || (uiTexts['prompt.' + k]);
    if (typeof tpl === 'string' && tpl) return fill(tpl, p, k);
    if (isChinese(k) && !hasPlaceholder(k)) return k;
    warnMiss(k);
    return DEFAULT_TEXT.prompt;
  };
  D.text = function (key, params, ctx) {
    index();
    if (key && typeof key === 'object') {
      return D.prompt(key, key.params, ctx);
    }
    var k = String(key == null ? '' : key);
    var tpl = uiTexts[k] || ACTION_TEMPLATES[k] || PROMPT_TEMPLATES[k] || OPTION_TEMPLATES[k];
    if (typeof tpl === 'string' && tpl) {
      return hasPlaceholder(tpl) ? fill(tpl, coerceParams(params, ctx), k) : tpl;
    }
    if (isChinese(k) && !hasPlaceholder(k)) return k;
    warnMiss(k);
    return DEFAULT_TEXT.option;
  };

  // 结构化 option → { ok, text, key }
  D.option = function (opt, ctx) {
    if (!opt || typeof opt !== 'object') return { ok: false, text: '', key: '' };
    try {
      var p = coerceParams(opt.params || opt, ctx);
      if (opt.action) return { ok: true, text: D.action(opt.action, p, ctx), key: opt.action };
      if (opt.template) {
        if (hasPlaceholder(opt.template)) return { ok: true, text: fill(opt.template, p, opt.textKey || opt.template), key: opt.textKey || '' };
        return { ok: true, text: opt.template, key: opt.textKey || '' };
      }
      if (opt.textKey) return { ok: true, text: D.text(opt.textKey, p, ctx), key: opt.textKey };
      if (opt.cardKey || opt.key) {
        var cname = D.card(opt.cardKey || opt.key);
        var tpl = opt.actionType ? (ACTION_TEMPLATES[opt.actionType] || '{card}') : '{card}';
        return { ok: true, text: fill(tpl, Object.assign({ card: cname }, p), opt.actionType || 'option.card'), key: opt.key };
      }
      if (opt.label && isChinese(opt.label) && !hasPlaceholder(opt.label)) {
        return { ok: true, text: opt.label, key: '' };
      }
      warnMiss('option.' + (opt.kind || opt.zone || '?'));
      return { ok: false, text: '', key: '' };
    } catch (e) {
      if (typeof console !== 'undefined' && console.warn) console.warn('[DisplayResolver] option error: ' + e.message);
      return { ok: false, text: '', key: '' };
    }
  };

  D.setContext = function (s) { state = s || null; };
  D.resetWarnings = function () { missingWarned = Object.create(null); };
  D.missingWarnings = function () { return Object.keys(missingWarned); };
  D.templates = { action: ACTION_TEMPLATES, prompt: PROMPT_TEMPLATES, option: OPTION_TEMPLATES };

  /*__DEBUG_START__*/
  // debug build：文本右下角 10px 灰字标注实际 key；release 构建由 tools/strip-debug.js 整段剥离
  D.annotate = function (text, key) {
    if (RELEASE || !debug.showI18nKey || !key) return String(text);
    var esc = function (s) { return String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;'); };
    return '<span class="qbs-i18n-annotated">' + esc(text) +
      '<i class="qbs-i18n-key" style="font-size:10px;color:#888;float:right;margin-left:4px">' + esc(key) + '</i></span>';
  };
  /*__DEBUG_END__*/
  D.annotate = D.annotate || function (text) { return String(text); };
});
