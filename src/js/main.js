/*
 * Qibusha v2 - Entry / Screen Router
 * ---------------------------------------------------------------------------
 * Boot -> Main Menu -> (Codex / Guide / Battle).
 * Battle keeps the original engine contract: Core.newGame / game.step /
 * game.legalActions / game.getState / game.on.
 */
(function (root, factory) {
  var ns = (typeof globalThis !== 'undefined' ? globalThis.QBS : null) || (root && root.QBS) || {};
  if (typeof globalThis !== 'undefined') globalThis.QBS = ns;
  if (root) root.QBS = ns;
  var out = ns.Main = ns.Main || {};
  if (typeof module === 'object' && module.exports) module.exports = out;
  factory(out, ns);
})(typeof globalThis !== 'undefined' ? globalThis : this, function (Main, QBS) {
  'use strict';

  var root = (typeof globalThis !== 'undefined' ? globalThis : null);
  var game = null;
  var selfSlot = 0;
  var level = 2;
  var speed = 420;
  var timer = null;
  var steps = 0;
  var armed = false;
  var mounted = false;
  var unbindEvents = [];
  var RING_MS = 30000;
  var ringTurnKey = '';
  var ringStartAt = Date.now();

  function FX() { return QBS.FX || (root && root.QBS && root.QBS.FX) || null; }
  function fx(kind, payload) {
    try { var f = FX(); if (f && typeof f.play === 'function') f.play(kind, payload); } catch (e) {}
  }
  function SFX() { return root.SFX || QBS.SFX || null; }
  function sfx(kind, payload) {
    try { var s = SFX(); if (s && typeof s.sfx === 'function') s.sfx(kind, payload); } catch (e) {}
  }
  function bgm(kind) {
    try { var s = SFX(); if (s && typeof s.bgm === 'function') s.bgm(kind); } catch (e) {}
  }
  function unlockAudio() {
    if (armed) return true;
    try { armed = !!(SFX() && typeof SFX().arm === 'function' && SFX().arm()); } catch (e) { armed = false; }
    return armed;
  }
  function el(id) { return document.getElementById(id); }
  function fitStage() {
    var stage = el('stage');
    if (!stage || !root) return;
    var vv = root.visualViewport;
    var w = Math.max(1, Math.round((vv && vv.width) || root.innerWidth || document.documentElement.clientWidth || 1600));
    var h = Math.max(1, Math.round((vv && vv.height) || root.innerHeight || document.documentElement.clientHeight || 900));
    // 保持 16:9 画面不变形；多出的空间由同一场景底图延展，不再出现灰黑底边。
    var s = Math.min(w / 1600, h / 900);
    var bleedX = Math.max(0, (w - 1600 * s) / (2 * s));
    var bleedY = Math.max(0, (h - 900 * s) / (2 * s));
    stage.style.transform = 'translate(-50%, -50%) scale(' + s + ')';
    stage.style.setProperty('--bleed-x', bleedX.toFixed(2) + 'px');
    stage.style.setProperty('--bleed-y', bleedY.toFixed(2) + 'px');
    stage.classList.toggle('is-wide', w / h > 16 / 9 + .02);
    document.documentElement.style.setProperty('--qbs-viewport-w', w + 'px');
    document.documentElement.style.setProperty('--qbs-viewport-h', h + 'px');
  }
  function updateRing() {
    var c = typeof document !== 'undefined' && document.querySelector && document.querySelector('[data-role="turn-ring"]');
    if (!c || !c.setAttribute) return;
    var p = Math.max(0, Math.min(1, (Date.now() - ringStartAt) / RING_MS));
    c.setAttribute('stroke-dashoffset', (283 * p).toFixed(1));
  }
  function syncRing(state) {
    var key = state.round + '|' + state.current;
    if (key !== ringTurnKey) { ringTurnKey = key; ringStartAt = Date.now(); }
    updateRing();
  }
  function renderNow() {
    if (!game) return;
    var state = game.getState(selfSlot);
    QBS.Render.render(state);
    syncRing(state);
  }
  function schedule(fn, ms) {
    clearTimeout(timer);
    timer = setTimeout(fn, ms);
  }
  function clearFx() {
    try {
      var f = FX();
      if (f) { if (typeof f.unbind === 'function') f.unbind(); if (typeof f.clear === 'function') f.clear(); }
    } catch (e) {}
  }
  function stopLoop() {
    clearTimeout(timer);
    unbindEvents.forEach(function (off) { try { if (typeof off === 'function') off(); } catch (e) {} });
    unbindEvents = [];
    game = null;
    if (QBS.Render && QBS.Render.ui) QBS.Render.ui.guideMode = false;
    if (QBS.Input && QBS.Input.abort) QBS.Input.abort();
    clearFx();
  }
  function bindEngineEvents(g) {
    unbindEvents.forEach(function (off) { try { if (typeof off === 'function') off(); } catch (e) {} });
    unbindEvents = [];
    var map = {
      draw: 'draw', playCard: 'playCard', kill: 'death', dodge: 'dodge', damage: 'damage',
      peach: 'peach', trick: 'trick', equip: 'equip', judge: 'judge', turnStart: 'turnStart', skill: 'skill'
    };
    Object.keys(map).forEach(function (ev) {
      var off = g.on(ev, function (payload) {
        sfx(map[ev], payload);
        fx(ev, payload);
        if (ev === 'playCard' && payload && payload.card) {
          QBS.Render.markLearned(payload.card.uid || payload.card.card_id);
        }
      });
      unbindEvents.push(off);
    });
    unbindEvents.push(g.on('win', function (p) {
      if (p && p.pid === selfSlot) bgm('win');
      sfx('win', p); fx('win', p);
    }));
    unbindEvents.push(g.on('lose', function (p) {
      if (p && p.pid === selfSlot) bgm('lose');
      sfx('lose', p); fx('lose', p);
    }));
  }
  function loop() {
    if (!game) return;
    var probe = game.getState(selfSlot);
    if (probe.gameOver) { renderNow(); return; }
    if (++steps > 12000) {
      game.raw.log.push({ t: probe.round, text: '[engine] 全局步数保护，对局已停止' });
      renderNow(); return;
    }
    var pid = probe.pending ? probe.pending.pid : probe.current;
    if (pid === selfSlot) { renderNow(); return; }
    var state = game.getState(pid);
    var action = QBS.AI.aiDecide(state, pid, level);
    game.step(action);
    schedule(loop, speed);
  }
  function dispatch(action) {
    if (!game) return;
    try {
      if (action && action.cardUid) QBS.Render.markLearned(action.cardUid);
      game.step(action);
    } catch (e) { sfx('error'); }
    renderNow();
    schedule(loop, 90);
  }

  function start(opts) {
    opts = opts || {};
    stopLoop();
    steps = 0;
    selfSlot = opts.selfSlot == null ? selfSlot : Number(opts.selfSlot);
    if (opts.level) level = Math.max(1, Math.min(3, Number(opts.level)));
    game = QBS.Core.newGame({
      mode: opts.mode || 'identity5',
      duelBalance: !!opts.duelBalance,
      seed: opts.seed, selfSlot: selfSlot,
      humanHeroId: opts.heroId || opts.humanHeroId, heroIds: opts.heroIds
    });
    QBS.UIState = { selectedUid: null, targetPid: null, singleTarget: false, selectedDiscard: [], detail: null, pendingSelectUid: null };
    if (!mounted) {
      QBS.Render.mount(el('app'));
      QBS.Input.init(el('app'), dispatch, sfx);
      mounted = true;
    }
    try { var f1 = FX(); if (f1 && typeof f1.init === 'function') f1.init(el('app')); } catch (e) {}
    bindEngineEvents(game);
    bgm('play');
    renderNow();
    schedule(loop, 500);
  }
  function restart() {
    var panel = el('settings-panel');
    var heroSel = panel && panel.querySelector('[data-field="hero"]');
    var idSel = panel && panel.querySelector('[data-field="identity"]');
    var lvSel = panel && panel.querySelector('[data-field="level"]');
    start({
      heroId: heroSel && heroSel.value,
      selfSlot: idSel ? Number(idSel.value) : selfSlot,
      level: lvSel ? Number(lvSel.value) : level,
      seed: Date.now() % 2147483647
    });
  }

  /* ---------------- Screens ---------------- */
  function ensureMounted() {
    if (!mounted) {
      QBS.Render.mount(el('app'));
      QBS.Input.init(el('app'), dispatch, sfx);
      mounted = true;
    }
  }
  function showMenu() {
    stopLoop();
    ensureMounted();
    QBS.UIState = QBS.UIState || {};
    QBS.Render.renderMenu();
    sfx('button');
  }
  function showCodex() {
    stopLoop();
    ensureMounted();
    QBS.Render.renderCodex();
    sfx('button');
  }
  function showStages() {
    stopLoop();
    ensureMounted();
    QBS.Render.renderGuideStages();
    sfx('button');
  }
  function showSkillBrief(heroId) {
    stopLoop();
    ensureMounted();
    QBS.Render.renderSkillBrief(heroId);
    sfx('button');
  }
  function showModes() {
    stopLoop();
    ensureMounted();
    QBS.Render.renderModes();
    sfx('button');
  }
  function showSelection(mode, duelBalance) {
    stopLoop();
    ensureMounted();
    var ui = QBS.Render.ui;
    ui.mode = mode || 'identity5';
    ui.duelBalance = !!duelBalance;
    ui.selectionSeed = (ui.selectionSeed || 0) + 1;
    ui.selectionPool = QBS.Core.getSelectionPool({
      mode: ui.mode, duelBalance: ui.duelBalance,
      seed: 500 + ui.selectionSeed * 17 + (ui.duelBalance ? 1 : 0)
    });
    QBS.Render.renderSelection();
    sfx('button');
  }
  function storageGet(key, dflt) {
    try { var raw = localStorage.getItem(key); return raw ? JSON.parse(raw) : dflt; } catch (e) { return dflt; }
  }
  function storageSet(key, val) { try { localStorage.setItem(key, JSON.stringify(val)); } catch (e) {} }
  function cardByName(name) {
    var entries = ((QBS.GLOSSARY && QBS.GLOSSARY.entries) || []);
    var e = entries.filter(function (x) { return x['本作名'] === name; })[0];
    if (e) {
      var d = QBS.Core.Data.cardById[e.key];
      if (d) return Object.assign({}, d, { markers: {} });
    }
    var keys = Object.keys(QBS.Core.Data.cardByKey);
    for (var i = 0; i < keys.length; i++) {
      var d2 = QBS.Core.Data.cardByKey[keys[i]];
      if (QBS.Core.Data.t(d2.name_key) === name) return Object.assign({}, d2, { markers: {} });
    }
    return null;
  }
  function startTutorialStage(n) {
    var cfg = (QBS.TUTORIAL && QBS.TUTORIAL.layer2) || {};
    var stages = cfg.stages || [];
    var s = stages[Number(n) - 1];
    if (!s) { showStages(); return; }
    start({ seed: 1000 + Number(n) });
    QBS.Render.ui.guideMode = true;
    QBS.Render.ui.guideStage = Number(n);
    var raw = game.raw;
    var me = raw.players[0], opp = raw.players[1];
    me.hand = (s.starting_hand || []).map(cardByName).filter(Boolean);
    if (s.opponent_setup) {
      opp.hp = Math.min(opp.maxHp, Number(s.opponent_setup.hp) || opp.maxHp);
      opp.hand = (s.opponent_setup.hand || []).map(cardByName).filter(Boolean);
      opp.equip = { weapon: null, armor: null, horsePlus: null, horseMinus: null };
      (s.opponent_setup.equip || []).forEach(function (eqName) {
        var c = cardByName(eqName);
        if (c) game.api.equip(1, c);
      });
    }
    raw.phase = 'play'; raw.pending = { type: 'play', pid: 0 };
    renderNow();
    sfx('button');
  }
  function screenAction(act, node, ev) {
    var ui = QBS.Render.ui;
    if (act === 'menu-start') { showModes(); return true; }
    if (act === 'modes-back') { showMenu(); return true; }
    if (act === 'mode-balance-stop') {
      setTimeout(function () {
        var chk = document.querySelector('[data-field="duel-balance"]');
        ui.duelBalance = !!(chk && chk.checked);
        QBS.Render.renderModes();
      }, 0);
      return true;
    }
    if (act === 'mode-pick') { showSelection(node.getAttribute('data-mode'), ui.duelBalance); return true; }
    if (act === 'select-back') { showModes(); return true; }
    if (act === 'select-reroll') { showSelection(ui.mode, ui.duelBalance); return true; }
    if (act === 'select-hero') {
      start({ mode: ui.mode, duelBalance: ui.duelBalance,
              humanHeroId: node.getAttribute('data-hero-id'),
              seed: Date.now() % 2147483647 });
      return true;
    }
    if (act === 'menu-entry') {
      var id = node.getAttribute('data-entry-id');
      if (id === 'hero_codex') showCodex();
      else toastModal('敬请期待');
      return true;
    }
    if (act === 'menu-banner-next') {
      ui.bannerIndex = (ui.bannerIndex + 1) % Math.max(1, ((QBS.MAIN_MENU && QBS.MAIN_MENU.bottom_banner && QBS.MAIN_MENU.bottom_banner.items) || []).length);
      QBS.Render.renderMenu(); sfx('button'); return true;
    }
    if (act === 'menu-banner') {
      var items = ((QBS.MAIN_MENU && QBS.MAIN_MENU.bottom_banner && QBS.MAIN_MENU.bottom_banner.items) || []);
      var cur = items[ui.bannerIndex % Math.max(1, items.length)];
      if (cur && cur.action === 'open_tutorial') showStages();
      else if (cur && cur.action === 'open_hero_codex') showCodex();
      else if (cur && cur.action === 'open_settings') openSettings();
      return true;
    }
    if (act === 'codex-back') { showMenu(); return true; }
    if (act === 'codex-prev') { ui.codexIndex--; QBS.Render.renderCodex(); sfx('button'); return true; }
    if (act === 'codex-next') { ui.codexIndex++; QBS.Render.renderCodex(); sfx('button'); return true; }
    if (act === 'codex-season') { ui.codexSeason = node.value; ui.codexIndex = 0; QBS.Render.renderCodex(); return true; }
    if (act === 'codex-search') { ui.codexQuery = node.value; ui.codexIndex = 0; QBS.Render.renderCodex(); return true; }
    if (act === 'codex-sort') { ui.codexSort = node.value; ui.codexIndex = 0; QBS.Render.renderCodex(); return true; }
    if (act === 'codex-art') { ui.codexLightbox = true; QBS.Render.renderCodex(); sfx('button'); return true; }
    if (act === 'codex-lightbox-close') { if (ui.codexLightbox) { ui.codexLightbox = false; QBS.Render.renderCodex(); return true; } return false; }
    if (act === 'codex-brief') { showSkillBrief(node.getAttribute('data-hero-id')); return true; }
    if (act === 'codex-shop') { toastModal('敬请期待'); return true; }
    if (act === 'guide-brief-skip') {
      var l3b = (QBS.TUTORIAL && QBS.TUTORIAL.layer3) || {};
      storageSet((l3b.skip_persist && l3b.skip_persist.key) || 'tutorial.layer3.skipped', true);
      showMenu(); return true;
    }
    if (act === 'guide-brief-done') { start({ seed: Date.now() % 2147483647 }); return true; }
    if (act === 'guide-stage') { startTutorialStage(Number(node.getAttribute('data-stage'))); return true; }
    if (act === 'guide-skip') { ui.guideMode = false; showMenu(); return true; }
    if (act === 'guide-next') {
      var next = Number(ui.guideStage) + 1;
      var total = ((QBS.TUTORIAL && QBS.TUTORIAL.layer2) || {}).total_stages || 8;
      if (next > total) { ui.guideMode = false; showMenu(); }
      else startTutorialStage(next);
      return true;
    }
    return false;
  }
  function toastModal(text) {
    var node = el('settings-panel');
    if (!node) return;
    node.setAttribute('data-mode', 'modal');
    node.innerHTML = '<div class="settings-card"><h2>' + text + '</h2><p>本版只开放主界面 / 英雄图鉴 / 新手引导，其余入口下一版上线。</p>' +
      '<div class="settings-actions"><button class="btn primary" data-set="close">关闭</button></div></div>';
    node.classList.add('show');
    node.onclick = function (e) {
      if (e.target && e.target.getAttribute && e.target.getAttribute('data-set') === 'close') node.classList.remove('show');
    };
  }
  Main.screenAction = screenAction;

  function heroOptions() {
    var list = QBS.HEROES || [];
    if (!list.length) return '<option value="">随机武将</option>';
    return '<option value="">随机武将</option>' + list.map(function (h) {
      return '<option value="' + QBS.Render.esc(h.id) + '">' + QBS.Render.esc(h.name || h.title || h.id) + '</option>';
    }).join('');
  }
  function openSettings() {
    var panel = el('settings-panel');
    if (!panel) return;
    var cfg = ((QBS.TUTORIAL && QBS.TUTORIAL.layer1) || {}).showAlias || {};
    var aliasKey = cfg.setting_key || 'always_show_alias';
    var aliasLabel = cfg.setting_label || '始终显示原名';
    var checked = QBS.Render.settings()[aliasKey] ? ' checked' : '';
    if (!panel.innerHTML || panel.getAttribute('data-mode') !== 'game') {
      panel.setAttribute('data-mode', 'game');
      panel.innerHTML =
        '<div class="settings-card">' +
          '<h2>设置</h2>' +
          '<label>身份<select data-field="identity">' +
            '<option value="0">主公</option><option value="1">忠臣</option>' +
            '<option value="2">反贼</option><option value="3">反贼</option><option value="4">内奸</option>' +
          '</select></label>' +
          '<label>武将<select data-field="hero">' + heroOptions() + '</select></label>' +
          '<label>难度<select data-field="level">' +
            '<option value="1">简单</option><option value="2" selected>普通</option><option value="3">困难</option>' +
          '</select></label>' +
          '<label>AI 速度<select data-field="speed">' +
            '<option value="650">慢</option><option value="420" selected>标准</option><option value="180">快</option>' +
          '</select></label>' +
          '<label>动效<select data-field="fxlevel">' +
            '<option value="0">关</option><option value="1">精简</option><option value="2" selected>标准</option><option value="3">强</option>' +
          '</select></label>' +
          '<label class="settings-check"><input type="checkbox" data-field="always-alias"' + checked + '> ' + QBS.Render.esc(aliasLabel) + '</label>' +
          '<div class="settings-actions">' +
            '<button class="btn primary" data-set="apply">开始新局</button>' +
            '<button class="btn" data-set="close">关闭</button>' +
          '</div>' +
        '</div>';
      panel.onclick = function (e) {
        var b = e.target.closest && e.target.closest('[data-set]');
        if (!b) return;
        var what = b.getAttribute('data-set');
        sfx('button');
        if (what === 'close') { panel.classList.remove('show'); return; }
        var sp = panel.querySelector('[data-field="speed"]');
        speed = sp ? Number(sp.value) : 420;
        var fxSel = panel.querySelector('[data-field="fxlevel"]');
        try { var f2 = FX(); if (f2 && typeof f2.setLevel === 'function') f2.setLevel(fxSel ? fxSel.value : 2); } catch (e) {}
        var aliasChk = panel.querySelector('[data-field="always-alias"]');
        if (aliasChk) {
          var st = QBS.Render.settings();
          st[aliasKey] = !!aliasChk.checked;
          QBS.Render.saveSettings(st);
        }
        panel.classList.remove('show');
        restart();
      };
    }
    var idSel = panel.querySelector('[data-field="identity"]');
    if (idSel) idSel.value = String(selfSlot);
    panel.classList.add('show');
  }
  function boot() {
    root.addEventListener('touchstart', armAudio, { passive: true, once: true });
    root.addEventListener('pointerdown', armAudio, { passive: true, once: true });
    root.addEventListener('resize', function () {
      fitStage();
      try { var f = FX(); if (f && typeof f.clear === 'function') f.clear(); } catch (e) {}
    }, { passive: true });
    if (root.visualViewport) {
      root.visualViewport.addEventListener('resize', fitStage, { passive: true });
      root.visualViewport.addEventListener('scroll', fitStage, { passive: true });
    }
    root.addEventListener('orientationchange', function () {
      fitStage();
      setTimeout(fitStage, 160);
    }, { passive: true });
    fitStage();
    document.addEventListener('visibilitychange', function () {
      if (!document.hidden) unlockAudio();
      try { var f = FX(); if (f && typeof f.clear === 'function') f.clear(); } catch (e) {}
    });
    setInterval(updateRing, 200);
    var q = '';
    try { q = new URLSearchParams((typeof location !== 'undefined' && location.search) || '').get('screen') || ''; } catch (e) {}
    if (q === 'codex') { QBS.Render.ui.codexSeason = 'ALL'; showCodex(); }
    else if (q === 'sg') { QBS.Render.ui.codexSeason = 'SG'; showCodex(); }
    else if (q === 'modes') showModes();
    else if (q === 'select') showSelection('duel', false);
    else if (q === 'duel') start({ mode: 'duel', seed: 7 });
    else if (q === 'identity8') start({ mode: 'identity8', seed: 9 });
    else if (q === 'guide') showStages();
    else if (q === 'brief') showSkillBrief((QBS.HEROES && QBS.HEROES[0] && QBS.HEROES[0].id) || '');
    else if (q === 'battle') {
      start({ seed: 1 });
      if (QBS.Render.ui) QBS.Render.ui.guideMode = false;
    } else if (q === 'demo') {
      start({ seed: 1 });
      var demoKeys = ['strike', 'strike_fire', 'strike_thunder', 'dodge', 'pendant', 'gatling', 'revolver', 'vine_armor', 'barrage', 'flame_moto'];
      game.raw.players[0].hand = demoKeys.map(function (k) {
        var d = QBS.Core.Data.cardByKey[k];
        return d ? Object.assign({}, d, { markers: {} }) : null;
      }).filter(Boolean);
      renderNow();
    } else showMenu();
  }
  function armAudio() {
    var wasArmed = armed;
    if (unlockAudio() && !wasArmed) sfx('ready');
  }

  Main.boot = boot;
  Main.start = start;
  Main.restart = restart;
  Main.openSettings = openSettings;
  Main.showMenu = showMenu;
  Main.showModes = showModes;
  Main.showSelection = showSelection;
  Main.showCodex = showCodex;
  Main.showStages = showStages;
  Main.showSkillBrief = showSkillBrief;
  Main.startTutorialStage = startTutorialStage;
  Main.armAudio = armAudio;
  Main.dispatch = dispatch;
  QBS.start = start;
  return Main;
});
