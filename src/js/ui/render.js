/*
 * 七步杀 · 横屏牌桌 DOM 渲染 render.js（增量更新版）
 * ------------------------------------------------------------------
 * 只消费 getState(pid) 快照，不直接访问引擎内部对象。
 * 首次建骨架并保留稳定节点引用（座位 data-pid / 手牌 data-uid），
 * 后续按 diff 更新变化节点；异常时整树 innerHTML 回退，保证不白屏。
 * 对外 API 不变：mount / render / refresh / lastState / esc。
 *
 * 英雄卡：竖版 2:3，CSS 画框 + 真立绘 <img> + DOM 文字，
 * 复用于详情大卡 / 中部出牌展示(3) / 顶部判定区(2)。
 * 座位头像：圆形 object-fit:cover，右上 2 枚勾玉，与竖版卡互不冲突。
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

  var TRICK_NAMES = {
    '顺手牵羊': 1, '过河拆桥': 1, '无中生有': 1, '决斗': 1, '南蛮入侵': 1,
    '万箭齐发': 1, '桃园结义': 1, '五谷丰登': 1, '借刀杀人': 1, '无懈可击': 1,
    '乐不思蜀': 1, '兵粮寸断': 1,
    // 锦囊新显示名也归入 trick，避免详情/出牌区用新名反推类型时误判为装备
    '信仰虹吸': 1, '变量清除': 1, '悖论窃影': 1, '真理交锋': 1, '血色夜幕': 1,
    '焦土弹雨': 1, '心辉初绽': 1, '丛林之心': 1, '他手之刃': 1, '深蓝吊坠': 1,
    '终极逆转': 1, '焦土纪元': 1
  };
  var BASIC_NAMES = { '杀': 1, '闪': 1, '桃': 1, '酒': 1 };
  // 显示名映射：引擎 cardView 无 id 且 displayName 会被 core.js 覆写为原名，
  // 因此英文 id 与中文 name 双键兜底，UI 只换显示，不改引擎结算字段。
  var DISPLAY_NAMES = {
    sha: '开火', shan: '闪避', tao: '药剂', jiu: '酒',
    '杀': '开火', '闪': '闪避', '桃': '药剂', '酒': '酒',
    // 锦囊 12 张：英文 id + 中文原名双键；引擎 AI/结算仍按中文原名匹配，此表仅改 UI 显示。
    wuzhong: '悖论窃影', guohe: '变量清除', shunshou: '信仰虹吸', juedou: '真理交锋',
    nanman: '血色夜幕', wanjian: '焦土弹雨', taoyuan: '心辉初绽', wugu: '丛林之心',
    jiedao: '他手之刃', wuxie: '深蓝吊坠', le: '终极逆转', bing: '焦土纪元',
    '无中生有': '悖论窃影', '过河拆桥': '变量清除', '顺手牵羊': '信仰虹吸', '决斗': '真理交锋',
    '南蛮入侵': '血色夜幕', '万箭齐发': '焦土弹雨', '桃园结义': '心辉初绽', '五谷丰登': '丛林之心',
    '借刀杀人': '他手之刃', '无懈可击': '深蓝吊坠', '乐不思蜀': '终极逆转', '兵粮寸断': '焦土纪元'
  };
  var BASIC_ART = {
    sha: 'fire', shan: 'dodge', tao: 'potion', jiu: 'wine',
    '杀': 'fire', '闪': 'dodge', '桃': 'potion', '酒': 'wine'
  };
  // 锦囊插画：值即 src/assets/cards/trick-<值>.jpg 的文件名主体，双键同 DISPLAY_NAMES。
  var TRICK_ART = {
    wuzhong: 'wuzhong', guohe: 'guohe', shunshou: 'shunshou', juedou: 'juedou',
    nanman: 'nanman', wanjian: 'wanjian', taoyuan: 'taoyuan', wugu: 'wugu',
    jiedao: 'jiedao', wuxie: 'wuxie', le: 'le', bing: 'bing',
    '无中生有': 'wuzhong', '过河拆桥': 'guohe', '顺手牵羊': 'shunshou', '决斗': 'juedou',
    '南蛮入侵': 'nanman', '万箭齐发': 'wanjian', '桃园结义': 'taoyuan', '五谷丰登': 'wugu',
    '借刀杀人': 'jiedao', '无懈可击': 'wuxie', '乐不思蜀': 'le', '兵粮寸断': 'bing'
  };

  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c];
    });
  }
  function suitIcon(s) {
    return ({ spade: '♠', heart: '♥', club: '♣', diamond: '♦' })[s] || '◆';
  }
  function suitClass(s) { return s === 'heart' || s === 'diamond' ? ' red' : ''; }
  function phaseName(phase) {
    return ({ prepare: '准备', judge: '判定', draw: '摸牌', play: '出牌', discard: '弃牌', end: '结束' })[phase] || phase;
  }
  function turnText(state) {
    var p = state.players && state.players[state.current];
    return '第' + state.round + '轮 · ' + phaseName(state.phase) + ' · ' + ((p && p.heroName) || '');
  }
  function seasonOf(id) {
    var m = /^s(\d)_/.exec(String(id || ''));
    return m && Number(m[1]) >= 1 && Number(m[1]) <= 7 ? 's' + m[1] : 's1';
  }
  function inferTypeByName(name) {
    var n = String(name || '').replace(/[\s「」【】]/g, '');
    if (BASIC_NAMES[n]) return 'basic';
    if (TRICK_NAMES[n]) return 'trick';
    return 'equip';
  }
  function typeName(type) {
    return ({ basic: '基本牌', trick: '锦囊牌', equip: '装备牌' })[type] || '卡牌';
  }
  function cardLabel(c) {
    if (!c) return '';
    return DISPLAY_NAMES[c.id] || DISPLAY_NAMES[c.name] || c.displayName || c.name || '';
  }
  function cardArtKey(c) {
    if (!c) return '';
    return BASIC_ART[c.id] || BASIC_ART[c.name] || TRICK_ART[c.id] || TRICK_ART[c.name] || '';
  }
  function cardArt(c) {
    if (!c) return '';
    var basicKey = BASIC_ART[c.id] || BASIC_ART[c.name];
    if (basicKey) return 'assets/cards/basic-' + basicKey + '.jpg';
    var trickKey = TRICK_ART[c.id] || TRICK_ART[c.name];
    return trickKey ? 'assets/cards/trick-' + trickKey + '.jpg' : '';
  }
  function hpHtml(p) {
    var full = Math.max(0, Math.min(p.maxHp, p.hp));
    var out = '<span class="hp-hearts" aria-label="体力 ' + p.hp + '/' + p.maxHp + '">';
    for (var i = 0; i < p.maxHp; i++) out += '<i class="hp-jade' + (i < full ? ' on' : '') + '"></i>';
    out += '</span><span class="hp-num">' + p.hp + '/' + p.maxHp + '</span>';
    return out;
  }
  function jadeRowHtml() {
    // 右上 2 枚勾玉是参考图的装饰挂件，与体力无关（T15 §4）。
    return '<span class="jade-row"><i></i><i></i></span>';
  }
  function heroArtHtml(p, cls) {
    var id = esc(p.heroId || '');
    var name = esc(p.heroName || p.name || '?');
    return '<div class="' + cls + '">' +
      '<img class="hero-img" src="assets/heroes/' + id + '.jpg" alt="' + name +
      '" onerror="this.style.display=\'none\';this.nextElementSibling.style.display=\'flex\'">' +
      '<div class="hero-placeholder" style="display:none">' + name.slice(0, 2) + '</div>' +
      '</div>';
  }
  function tinyCardHtml(c, label) {
    var name = (c && typeof c === 'object') ? (c.name || c.displayName || '有') : (c ? '有' : '');
    if (!name) return '<span class="equip-slot">' + label + '—</span>';
    return '<span class="equip-slot" title="' + esc(name) + '">' + label + esc(name) + '</span>';
  }
  function equipHtml(p) {
    var e = p.equip || {};
    return tinyCardHtml(e.weapon, '武') + tinyCardHtml(e.armor, '防') +
      (e.horsePlus ? '<span class="equip-slot">+马</span>' : '') +
      (e.horseMinus ? '<span class="equip-slot">-马</span>' : '');
  }
  function markHtml(p) {
    return (p.chained ? '<span class="mark">横置</span>' : '') +
      (p.flipped ? '<span class="mark">翻面</span>' : '') +
      (p.judge || []).map(function (c) { return '<span class="mark judge">' + esc(c.name) + '</span>'; }).join('');
  }
  function equipKey(p) {
    var e = p.equip || {};
    function k(c) { return !c ? '-' : (typeof c === 'object' ? (c.name || c.uid || 'o') : 'y'); }
    return k(e.weapon) + '|' + k(e.armor) + '|' + (e.horsePlus ? 1 : 0) + '|' + (e.horseMinus ? 1 : 0);
  }
  function markKey(p) {
    return (p.chained ? 'c' : '') + (p.flipped ? 'f' : '') + '|' +
      (p.judge || []).map(function (c) { return c.name; }).join(',');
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
    (state.legal || []).forEach(function (a) {
      if (a.cardUid) ok[a.cardUid] = 1;
    });
    hand.forEach(function (c) { if (!ok[c.uid]) set[c.uid] = 1; });
    return set;
  }
  function seatClasses(p, state, idx, legalT) {
    var ui = QBS.UIState || {};
    return ['seat', 'seat-' + idx, p.id === state.self ? 'is-self' : '', p.dead ? 'is-dead' : '',
      state.current === p.id && !state.gameOver ? 'is-current' : '',
      ui.targetPid === p.id ? 'is-target' : '',
      legalT && legalT[String(p.id)] ? 'is-legal-target' : ''].join(' ');
  }
  function playerSeatHtml(p, state, idx, legalT) {
    var identCls = p.identity ? 'ident-' + esc(p.identity) : 'ident-unknown';
    return '<div class="' + seatClasses(p, state, idx, legalT) + '" data-pid="' + p.id + '">' +
      '<div class="seat-avatar">' +
        '<img class="hero-img" src="assets/heroes/' + esc(p.heroId || '') + '.jpg" alt="' + esc(p.heroName || p.name || '?') +
          '" onerror="this.style.display=\'none\';this.nextElementSibling.style.display=\'flex\'">' +
        '<div class="hero-placeholder" style="display:none">' + esc((p.heroName || p.name || '?').slice(0, 2)) + '</div>' +
        '<div class="identity-ring ' + identCls + '"></div>' +
        jadeRowHtml() +
      '</div>' +
      '<div class="seat-info">' +
        '<div class="seat-title">' + esc(p.heroName) + '</div>' +
        '<div class="seat-row">' + (p.identity
          ? '<span class="identity ident-' + esc(p.identity) + '">' + esc(p.identityName) + '</span>'
          : '<span class="identity ident-unknown">？</span>') +
          '<span class="hand-count">' + handCountText(p) + '</span></div>' +
        '<div class="seat-row hp">' + hpHtml(p) + '</div>' +
        '<div class="equip-row">' + equipHtml(p) + '</div>' +
        '<div class="mark-row">' + markHtml(p) + '</div>' +
      '</div>' +
    '</div>';
  }

  /* ---------- 竖版 2:3 卡：英雄 / 游戏卡 ---------- */
  function jadeTopHtml(count) {
    var n = Math.max(1, Math.min(6, Number(count) || 1));
    var s = '';
    for (var i = 0; i < n; i++) s += '<i></i>';
    return '<div class="jade-top">' + s + '</div>';
  }
  function tallHeroHtml(p, variant) {
    var skills = Array.isArray(p.skills) ? p.skills : [];
    var s0 = skills[0] || { name: '武将技能', text: '暂无技能描述' };
    var s1 = skills[1] || null;
    var hp = p.hp == null ? 1 : p.hp;
    return '<div class="tall-card hero-card hero-card--' + variant + '" data-season="' + seasonOf(p.heroId) + '">' +
      '<span class="hero-faction">' + esc(String(seasonOf(p.heroId)).slice(1)) + '</span>' +
      jadeTopHtml(hp) +
      '<div class="title-ribbon">' + esc(p.title || p.heroName || p.name || '武将') + '</div>' +
      heroArtHtml(p, 'hero-art') +
      '<div class="skill-panel">' +
        '<div class="skill-name">' + esc(s0.name) + '</div>' +
        '<div class="skill-text">' + esc(s0.text || '暂无技能描述') + '</div>' +
        (s1 ? '<div class="skill-text">' + esc(s1.name) + ' · ' + esc(s1.text || '') + '</div>' : '') +
      '</div>' +
    '</div>';
  }
  function tallGameHtml(c, variant) {
    var name = c ? cardLabel(c) : '判定';
    var type = c ? (c.type || inferTypeByName(name)) : 'basic';
    var meta = c ? (c.suit ? suitIcon(c.suit) + ' ' : '') + (c.rank || '') : '';
    var desc = c ? (c.effect || c.desc || '暂无规则描述') : '等待判定牌';
    return '<div class="tall-card game-card hero-card--' + variant + ' type-' + esc(type) + '">' +
      '<span class="hero-faction">' + esc(typeName(type).slice(0, 1)) + '</span>' +
      jadeTopHtml(2) +
      '<div class="title-ribbon">' + esc(typeName(type)) + '</div>' +
      '<div class="hero-art"><div class="card-glyph">' + esc(name) + '</div></div>' +
      '<div class="skill-panel">' +
        '<div class="card-meta-line">' + esc(meta) + '</div>' +
        '<div class="skill-text">' + esc(desc) + '</div>' +
      '</div>' +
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
    var names = [];
    (state.log || []).forEach(function (l) {
      var m = /打出「([^」]+)」/.exec(String(l.text || ''));
      if (m) names.push(m[1]);
    });
    names = names.slice(-3);
    var top = state.discardTop;
    if (top && names.length && top.displayName) names[names.length - 1] = top.displayName;
    var out = '';
    for (var i = 0; i < 3; i++) {
      if (names[i]) {
        var rawName = names[i];
        out += tallGameHtml({
          name: rawName, displayName: DISPLAY_NAMES[rawName] || rawName, type: inferTypeByName(rawName),
          suit: 'spade', rank: 'A', effect: '本回合出牌'
        }, 'play');
      } else {
        out += '<div class="card-slot play-slot"><div class="slot-art"></div></div>';
      }
    }
    return out;
  }

  /* ---------- 手牌卡面 ---------- */
  function cardInnerHtml(c) {
    var art = cardArt(c);
    var artKey = cardArtKey(c);
    var img = art
      ? '<div class="card-art"><img class="art-' + artKey + '" src="' + art + '" alt="" onerror="this.style.display=\'none\'"></div>'
      : '<div class="card-art card-art-fallback"></div>';
    return img +
      '<span class="card-badge" aria-hidden="true"></span>' +
      '<span class="card-suit' + suitClass(c.suit) + '">' + suitIcon(c.suit) + '</span>' +
      '<span class="card-name">' + esc(cardLabel(c)) + '</span>' +
      '<span class="card-rank' + suitClass(c.suit) + '">' + esc(c.rank || '') + '</span>' +
      (c.type === 'equip' ? '<span class="card-range">范围' + esc(c.range || 1) + '</span>' : '');
  }
  function cardKey(c) {
    return [c.type, c.name, c.displayName, c.suit, c.rank, c.range].join('|');
  }
  function cardClasses(c, ui, disabled) {
    var selected = ui.selectedUid === c.uid || (ui.selectedDiscard || []).indexOf(c.uid) >= 0;
    return ['card', 'hand-card', 'type-' + esc(c.type), selected ? 'selected' : '', disabled ? 'disabled' : ''].join(' ');
  }
  function handCardHtml(c, ui, disabled) {
    return '<button class="' + cardClasses(c, ui, disabled) + '" data-uid="' + esc(c.uid) + '" type="button">' +
      cardInnerHtml(c) + '</button>';
  }

  function skillBarHtml(state, ui) {
    var me = state.players && state.players[state.self];
    var skills = (me && me.skills) || [];
    var allowed = {};
    var canUse = !!(state.pending && state.pending.pid === state.self && state.pending.type === 'play');
    (state.legal || []).forEach(function (a) { if (a.type === 'skill') allowed[a.skillId] = 1; });
    var out = '';
    for (var i = 0; i < 4; i++) {
      var sk = skills[i];
      if (!sk) {
        out += '<button class="skill-btn disabled" type="button" tabindex="-1">—</button>';
      } else {
        var usable = canUse && !!allowed[sk.id];
        out += '<button class="skill-btn' + (usable ? ' available' : ' disabled') + '" data-act="skill" data-skill-id="' + esc(sk.id) +
          '" title="' + esc(sk.name + ' · ' + (sk.text || '')) + '" type="button"><span>' + esc(sk.name.slice(0, 3)) + '</span></button>';
      }
    }
    return out;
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
  function actionBarHtml(state, ui) {
    var pend = state.pending;
    if (state.gameOver) return '<div class="action-bar"><span class="hint">对局结束</span></div>';
    if (!pend || pend.pid !== state.self) return '<div class="action-bar"><span class="hint">等待其他角色行动…</span></div>';
    if (pend.type === 'respond') {
      return '<div class="action-bar"><span class="hint">' + esc(pend.prompt || '') + '</span>' +
        '<button class="btn primary" data-act="respond-yes">打出</button></div>';
    }
    if (pend.type === 'discard') {
      var n = (ui.selectedDiscard || []).length;
      return '<div class="action-bar"><span class="hint">请弃牌 ' + (pend.need || 0) + ' 张（已选 ' + n + '）</span></div>';
    }
    if (pend.type === 'choose') {
      var opts = pend.options || [];
      return '<div class="action-bar choose-bar"><span class="hint">' + esc(pend.prompt || '请选择') + '</span>' +
        opts.map(function (o, i) {
          return '<button class="btn choose-opt" data-act="choose" data-index="' + i + '">' + esc(o.label || o.name || ('选项' + (i + 1))) + '</button>';
        }).join('') + '</div>';
    }
    var canConfirm = !!ui.selectedUid && (ui.targetPid != null || ui.singleTarget);
    return '<div class="action-bar"><button class="btn primary' + (canConfirm ? '' : ' disabled') +
      '" data-act="confirm">确认出牌</button><button class="btn" data-act="cancel">取消</button></div>';
  }
  function detailHtml(detail, state) {
    if (detail && detail.__hero) {
      return '<div class="detail-stack">' + tallHeroHtml(detail, 'detail') +
        '<div class="detail-actions"><button class="btn" data-act="close-detail">关闭</button></div></div>';
    }
    return '<div class="detail-stack">' + tallGameHtml(detail, 'detail') +
      '<div class="detail-actions"><button class="btn primary" data-act="use-card">选用此牌</button>' +
      '<button class="btn" data-act="close-detail">关闭</button></div></div>';
  }
  function detailKey(ui, state) {
    if (!ui.detail) return '';
    var p = state.pending;
    return [ui.detail.uid, ui.detail.heroId, ui.detail.name, p && p.type, p && p.pid, state.self].join('|');
  }
  function logHtml(state) {
    return (state.log || []).slice(-8).map(function (l) {
      return '<div class="log-line">[' + l.t + '] ' + esc(l.text) + '</div>';
    }).join('');
  }

  function buildFullHtml(state) {
    var ui = QBS.UIState || {};
    var offsets = [1, 2, 3, 4].map(function (k) { return (state.self + k) % 5; });
    var seatOf = {};
    offsets.forEach(function (pid, i) { seatOf[pid] = i + 1; });
    var others = offsets.map(function (pid) { return state.players[pid]; });
    var me = state.players[state.self];
    var hand = Array.isArray(me.hand) ? me.hand : [];
    var legalT = legalTargetSet(state, ui);
    var dis = disabledSet(state, ui, hand);
    return '<div class="qbs-app">' +
      '<div class="table" data-role="table">' +
        '<header class="topbar">' +
          '<span class="logo">七步杀</span>' +
          '<span class="turn-info" data-role="turn-info">' + esc(turnText(state)) + '</span>' +
          '<button class="icon-btn" data-act="settings" aria-label="设置">⚙</button>' +
        '</header>' +
        '<section class="judge-zone" data-role="judge-zone">' +
          '<div class="judge-slots" data-role="judge-slots">' + judgeHtml(state) + '</div>' +
          '<span class="zone-label">判定区</span>' +
        '</section>' +
        '<div class="table-center" data-role="table-center">' +
          '<div class="pile-stack deck" data-role="deck"><i class="pile-diamond"></i><b>' + state.deckCount + '</b></div>' +
          '<div class="pile-stack discard" data-role="discard"><i class="pile-diamond"></i><b>' + state.discardCount + '</b></div>' +
        '</div>' +
        '<section class="play-zone" data-role="play-zone">' +
          '<div class="play-slots" data-role="play-slots">' + playHtml(state) + '</div>' +
          '<span class="zone-label">出牌区</span>' +
        '</section>' +
        '<div class="battle-log" data-role="log-list">' + logHtml(state) + '</div>' +
        '<div class="seat-row-top" data-role="seats-top">' +
          others.map(function (p) { return playerSeatHtml(p, state, seatOf[p.id], legalT); }).join('') +
        '</div>' +
        playerSeatHtml(me, state, 0, legalT) +
        '<section class="hand-zone" data-role="hand">' +
          '<div class="hand-label" data-role="hand-label">手牌 ' + hand.length + '</div>' +
          '<div class="hand-fan" data-role="hand-scroll">' +
            hand.map(function (c) { return handCardHtml(c, ui, dis[c.uid]); }).join('') +
            '<div class="fan-extra" data-role="fan-extra" style="display:none"></div>' +
          '</div>' +
        '</section>' +
        '<div class="skill-bar" data-role="skill-bar">' + skillBarHtml(state, ui) + '</div>' +
        '<div class="action-stage" data-role="action-slot">' + actionBarHtml(state, ui) + '</div>' +
        turnControlHtml(state) +
      '</div>' +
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
      detailCard: q('[data-role="detail-card"]')
    } : null;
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
      var img = frame.querySelector('.hero-img');
      var ph = frame.querySelector('.hero-placeholder');
      var src = 'assets/heroes/' + (p.heroId || '') + '.jpg';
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
      var idCls = p.identity ? 'identity ident-' + p.identity : 'identity ident-unknown';
      if (idEl.className !== idCls) idEl.className = idCls;
      setText(idEl, p.identity ? p.identityName : '未明');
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
    seatCache[String(p.id)] = { node: node };
  }

  function syncSeats(others, seatOf, state, legalT) {
    var host = refs.seatsTop;
    if (!host) return;
    var want = others.map(function (p) { return String(p.id); });
    var have = Array.prototype.map.call(host.children, function (n) { return n.getAttribute('data-pid'); });
    if (want.length !== have.length || want.join(',') !== have.join(',')) {
      host.innerHTML = others.map(function (p) { return playerSeatHtml(p, state, seatOf[p.id], legalT); }).join('');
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
      tmp.innerHTML = playerSeatHtml(me, state, 0, legalT);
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
    try {
      node.animate([
        { opacity: 0, filter: 'brightness(1.25)' },
        { opacity: 1, filter: 'brightness(1)' }
      ], { duration: 220, easing: 'cubic-bezier(.2,.8,.2,1)' });
    } catch (e) { /* 动效失败不影响渲染 */ }
  }
  function runLeave(node, done) {
    var finished = false;
    function finish() {
      if (finished) return;
      finished = true;
      done();
    }
    if (node && node.animate) {
      try {
        var a = node.animate([
          { opacity: 1, filter: 'brightness(1)' },
          { opacity: 0, filter: 'brightness(1.25)' }
        ], { duration: 200, easing: 'ease-in', fill: 'forwards' });
        if (a) a.onfinish = finish;
      } catch (e) { /* fall through */ }
    }
    later(finish, 240);
  }

  function syncHand(hand, ui, dis) {
    var scroll = refs.handScroll;
    if (!scroll) return;
    Object.keys(leaving).forEach(function (uid) {
      var n = leaving[uid];
      if (n && n.parentNode === scroll) scroll.appendChild(n);
    });

    var ANGLE = { 1: 0, 2: 10, 3: 16, 4: 22, 5: 28, 6: 32, 7: 36, 8: 40, 9: 42, 10: 44 };
    var DROP = { 1: 0, 2: 8, 3: 12, 4: 16, 5: 20, 6: 24, 7: 28, 8: 32, 9: 38, 10: 44 };
    var keep = {};
    var ordered = [];
    var nTotal = hand.length;
    var n = Math.min(nTotal, 10);
    var dx = n <= 1 ? 0 : Math.min(104, 608 / (n - 1));
    var dTheta = n <= 1 ? 0 : ANGLE[n] / (n - 1);
    var uMax = (n - 1) / 2;
    var K = uMax ? DROP[n] / (uMax * uMax) : 0;
    var fanScale = nTotal > 10 ? 10 / nTotal : 1;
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
        if (leaving[uid]) {
          if (leaving[uid].parentNode === scroll) scroll.removeChild(leaving[uid]);
          delete leaving[uid];
        }
        node = document.createElement('button');
        node.setAttribute('type', 'button');
        node.setAttribute('data-uid', String(c.uid));
        node.innerHTML = cardInnerHtml(c);
        handCache[uid] = { node: node, key: cardKey(c) };
        entry = handCache[uid];
      }
      var cls = cardClasses(c, ui, dis[uid]);
      if (node.className !== cls) node.className = cls;
      var key = cardKey(c);
      if (entry.key !== key) { node.innerHTML = cardInnerHtml(c); entry.key = key; }

      // T15 §3：cx=800+u*dx, cy=724+K*u², rot=u*dθ；选中由 CSS --lift 抬起 20px
      if (i < n) {
        var u = i - uMax;
        var cx = 800 + u * dx;
        var cy = 724 + K * u * u;
        var rot = u * dTheta;
        node.style.setProperty('--cx', cx.toFixed(2) + 'px');
        node.style.setProperty('--cy', cy.toFixed(2) + 'px');
        node.style.setProperty('--rot', rot.toFixed(2) + 'deg');
        node.style.setProperty('--fan-scale', String(fanScale));
        node.style.zIndex = cls.indexOf('selected') >= 0 ? '60' : String(10 + i);
        node.style.display = '';
      } else {
        node.style.display = 'none';
      }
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
      if (cursor) {
        if (node2.nextSibling !== cursor) scroll.insertBefore(node2, cursor);
      } else if (scroll.firstChild !== node2) {
        scroll.insertBefore(node2, scroll.firstChild);
      }
      cursor = node2;
    }
  }

  function syncLog(state) {
    var host = refs.logList;
    if (!host) return;
    var lines = (state.log || []).slice(-8);
    var want = lines.map(function (l) { return '[' + l.t + '] ' + l.text; });
    var have = Array.prototype.map.call(host.children, function (n) { return n.textContent; });
    if (want.join('\n') === have.join('\n')) return;
    var i = 0;
    while (i < want.length && i < have.length && want[i] === have[i]) i++;
    if (i === have.length && i < want.length) {
      want.slice(i).forEach(function (text) {
        var line = document.createElement('div');
        line.className = 'log-line';
        line.textContent = text;
        host.appendChild(line);
      });
      while (host.children.length > 8) host.removeChild(host.firstChild);
    } else {
      setHtml(host, logHtml(state));
    }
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
    var offsets = [1, 2, 3, 4].map(function (k) { return (state.self + k) % 5; });
    var seatOf = {};
    offsets.forEach(function (pid, i) { seatOf[pid] = i + 1; });
    var others = offsets.map(function (pid) { return state.players[pid]; });
    var me = state.players[state.self];
    var hand = Array.isArray(me.hand) ? me.hand : [];
    var legalT = legalTargetSet(state, ui);
    var dis = disabledSet(state, ui, hand);

    setText(refs.topInfo, turnText(state));
    setText(refs.deckNum, state.deckCount);
    setText(refs.discardNum, state.discardCount);
    setText(refs.handLabel, '手牌 ' + hand.length);

    var jk = (state.current + '|' + (state.players[state.current].judge || []).map(function (c) { return c.name; }).join(','));
    if (refs.judgeSlots.__qbsKey !== jk) { setHtml(refs.judgeSlots, judgeHtml(state)); refs.judgeSlots.__qbsKey = jk; }
    var pk = (state.log || []).slice(-6).map(function (l) { return l.text; }).join('|') + '|' + (state.discardTop && state.discardTop.name);
    if (refs.playSlots.__qbsKey !== pk) { setHtml(refs.playSlots, playHtml(state)); refs.playSlots.__qbsKey = pk; }
    var sk = (state.self + '|' + (state.pending && state.pending.type + state.pending.pid) + '|' +
      (state.legal || []).filter(function (a) { return a.type === 'skill'; }).map(function (a) { return a.skillId; }).join(','));
    if (refs.skillBar.__qbsKey !== sk) { setHtml(refs.skillBar, skillBarHtml(state, ui)); refs.skillBar.__qbsKey = sk; }
    var ak = state.round + '|' + state.current + '|' + (state.gameOver ? 'over' : (state.pending && state.pending.type + state.pending.pid)) + '|' + ui.selectedUid;
    if (refs.actionSlot.__qbsKey !== ak) { setHtml(refs.actionSlot, actionBarHtml(state, ui)); refs.actionSlot.__qbsKey = ak; }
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
    syncHand(hand, ui, dis);
    syncLog(state);
    syncDetail(state, ui);
  }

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
  Render.render = function (state) {
    if (!rootEl || !state) return;
    lastState = state;
    var ui = QBS.UIState || (QBS.UIState = { selectedUid: null, targetPid: null, singleTarget: false, selectedDiscard: [], detail: null, pendingSelectUid: null });
    try {
      if (degraded) {
        rootEl.innerHTML = buildFullHtml(state);
        captureRefs();
        return;
      }
      if (!refs || !refs.app || !refs.app.isConnected || refs.app.parentNode !== rootEl ||
          !refs.handScroll || !refs.seatsTop || !refs.table) {
        clearTimers();
        rootEl.innerHTML = buildFullHtml(state);
        captureRefs();
        seedCaches();
        firstPaint = true;
      }
      renderIncremental(state, ui);
      firstPaint = false;
    } catch (e) {
      degraded = true;
      try {
        clearTimers();
        rootEl.innerHTML = buildFullHtml(state);
        captureRefs();
      } catch (e2) { /* 保底：不抛错 */ }
      if (typeof console !== 'undefined' && console.warn) {
        console.warn('[QBS Render] 增量更新异常，已回退整树重建：', e && e.message);
      }
    }
  };
  Render.refresh = function () { if (lastState) Render.render(lastState); };
  Render.lastState = function () { return lastState; };
  Render.esc = esc;
  return Render;
});
