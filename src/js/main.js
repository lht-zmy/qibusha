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
  var aiMemory = null; // v1.0.23：本局 AI 的公开行为观察记忆（每局重置，不读隐藏身份）
  var selfSlot = 0;
  var level = 2;
  var speed = 600;
  var speedMode = 'fixed'; // 'fixed' | 'fx'
  var keyFxDeadline = 0;
  var timer = null;
  var steps = 0;
  var armed = false;
  var mounted = false;
  var unbindEvents = [];
  var RING_MS = 30000;
  var ringTurnKey = '';
  var ringStartAt = Date.now();
  var broadcastTimer = null;
  var respKey = '';
  var respTimeoutTimer = null;
  var autoPilot = false;
  var timeoutStreak = 0;
  var currentMatch = null;
  var settledMatch = false;
  var KEY_FX_FALLBACK = { playCard: 380, useCard: 420, trick: 420, damage: 800, skill: 380, turnStart: 380 };
  var AI_SETTLE_MS = 420; // 每个电脑动作的动画播完后，额外停顿让玩家看清结果
  var aiFxSettled = true, aiReadyAt = 0;
  function aiSettleMs() {
    // 玩家选择"最快（跟随动效）"时，动效本身已经承担了节奏，额外停顿缩短；固定慢速档保留完整停顿
    return speedMode === 'fx' ? 140 : AI_SETTLE_MS;
  }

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
    document.documentElement.style.setProperty('--qbs-stage-scale', s.toFixed(6));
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
  function broadcast(text, ms) {
    var node = el('qbs-broadcast');
    if (!node || !text) return;
    node.textContent = String(text);
    node.classList.add('show');
    clearTimeout(broadcastTimer);
    broadcastTimer = setTimeout(function () { node.classList.remove('show'); }, ms || 2000);
  }
  function playerName(pid) {
    if (!game || pid == null) return '';
    var p = game.raw.players[pid];
    return p ? (p.heroName || p.name || ('座位' + pid)) : '';
  }
  function cardDisplayName(card) {
    if (!card) return '';
    return card.displayName || card.name || '';
  }
  function syncResponseAssist(state) {
    var pend = state.pending;
    var badge = el('qbs-autopilot');
    if (badge) badge.hidden = !autoPilot;
    var key = pend && pend.type === 'respond' && pend.pid === selfSlot
      ? (pend.allow + '|' + (pend.chainDepth || 0) + '|' + (pend.prompt || '') + '|' +
         (state.legal || []).filter(function (a) { return a.type === 'respond' && a.cardUid; })
           .map(function (a) { return a.cardUid; }).join(','))
      : '';
    if (key === respKey) return;
    respKey = key;
    clearTimeout(respTimeoutTimer);
    if (!key) return;
    var legalCards = (state.legal || []).filter(function (a) { return a.type === 'respond' && a.cardUid; });
    var allow = pend.allow;
    if (!legalCards.length) {
      // 无合法牌且无可用技能：不弹询问条、不读条，只播报「未响应」并立即默认 PASS。
      respTimeoutTimer = setTimeout(function () {
        if (respKey !== key || !game) return;
        broadcast('未响应');
        applyAction({ type: 'respond', pid: selfSlot, cardUid: null, allow: allow }, false);
      }, 140);
      return;
    }
    if (autoPilot) {
      respTimeoutTimer = setTimeout(function () {
        if (respKey !== key || !game) return;
        broadcast('托管 · 未响应');
        applyAction({ type: 'respond', pid: selfSlot, cardUid: null, allow: allow }, false);
      }, 180);
      return;
    }
    var ms = Number(pend.timeoutMs) || 15000;
    respTimeoutTimer = setTimeout(function () {
      if (respKey !== key || !game) return;
      timeoutStreak++;
      try { game.raw.log.push({ t: state.round || 0, text: '[timeout] 响应超时，执行默认 PASS' }); } catch (e) {}
      if (timeoutStreak >= 2) { autoPilot = true; broadcast('连续 2 次超时，本回合托管'); }
      else broadcast('未响应（超时）');
      applyAction({ type: 'respond', pid: selfSlot, cardUid: null, allow: allow }, false);
    }, ms);
  }
  function ledger() { return QBS.Ledger || null; }
  function refreshMenuStats() {
    var L = ledger();
    if (!L) return;
    var st = L.getState();
    QBS.UIState = QBS.UIState || {};
    QBS.UIState.coins = st.coins;
    QBS.UIState.gems = st.points;
    QBS.UIState.pendingPack = L.getPendingPack ? L.getPendingPack() : st.pendingPack;
  }
  function renderNow() {
    if (!game) return;
    var state = game.getState(selfSlot);
    QBS.Render.render(state);
    syncRing(state);
    syncResponseAssist(state);
    if (QBS.SkillUX && QBS.SkillUX.sync) QBS.SkillUX.sync(state, selfSlot);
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
    clearTimeout(respTimeoutTimer);
    respKey = '';
    keyFxDeadline = 0;
    timeoutStreak = 0;
    autoPilot = false;
    aiFxSettled = true;
    aiReadyAt = 0;
    var badge = el('qbs-autopilot'); if (badge) badge.hidden = true;
    var bc = el('qbs-broadcast'); if (bc) bc.classList.remove('show');
    unbindEvents.forEach(function (off) { try { if (typeof off === 'function') off(); } catch (e) {} });
    unbindEvents = [];
    game = null;
    if (QBS.Render && QBS.Render.ui) QBS.Render.ui.guideMode = false;
    if (QBS.Input && QBS.Input.abort) QBS.Input.abort();
    if (QBS.SkillUX && QBS.SkillUX.reset) QBS.SkillUX.reset();
    clearFx();
  }
  function bindEngineEvents(g) {
    unbindEvents.forEach(function (off) { try { if (typeof off === 'function') off(); } catch (e) {} });
    unbindEvents = [];
    var map = {
      draw: 'draw', playCard: 'playCard', useCard: 'playCard', kill: 'death', dodge: 'dodge', damage: 'damage',
      peach: 'peach', trick: 'trick', equip: 'equip', judge: 'judge', turnStart: 'turnStart', skill: 'skill',
      gainCard: 'trick'
    };
    Object.keys(map).forEach(function (ev) {
      var off = g.on(ev, function (payload) {
        sfx(map[ev], payload);
        fx(ev, payload);
        if (QBS.ActionFX) {
          try { QBS.ActionFX.capture(ev, payload, null); }
          catch (e) { console.warn('[ActionFX] capture', ev, e && e.message); }
        }
        if (KEY_FX_FALLBACK[ev]) {
          var fh = FX();
          var rem = fh && typeof fh.remainingMs === 'function' ? fh.remainingMs() : 0;
          var base = speedMode === 'fx' ? Math.max(180, rem) : Math.max(speed, rem || KEY_FX_FALLBACK[ev]);
          keyFxDeadline = Date.now() + Math.min(950, Math.max(380, base));
        }
        if ((ev === 'useCard' || ev === 'playCard') && payload && payload.card) {
          QBS.Render.markLearned(payload.card.uid || payload.card.card_id);
          var tgts = Array.isArray(payload.targets) ? payload.targets.filter(function (t) { return t !== payload.pid; }) : [];
          var tgtText = tgts.length ? ' → ' + tgts.map(playerName).join('、') : '';
          var useLine = playerName(payload.pid) + ' 使用【' + cardDisplayName(payload.card) + '】' + tgtText;
          broadcast(useLine, 2400);
          trackPlayedCard(payload.card);
          pushTimeline('useCard', useLine, { actor: payload.pid, targets: tgts, card: cardDisplayName(payload.card) });
        } else if (ev === 'damage' && payload) {
          trackDamage(payload);
          pushTimeline('damage', playerName(payload.pid) + ' 受到 ' + (payload.amount || 0) + ' 点伤害' + (payload.source != null ? '（来源：' + playerName(payload.source) + '）' : ''), { actor: payload.source, target: payload.pid });
        } else if (ev === 'dodge' && payload) {
          var dgLine = playerName(payload.pid) + ' 打出【' + (payload.card ? cardDisplayName(payload.card) : '闪避') + '】';
          broadcast(dgLine);
          if (payload.pid === selfSlot && currentMatch) currentMatch.dodges++;
          pushTimeline('dodge', dgLine, { actor: payload.pid, target: payload.source });
        } else if (ev === 'gainCard' && payload) {
          var gLine = playerName(payload.pid) + ' 从 ' + playerName(payload.target) + ' 随机获得【' + (payload.card ? cardDisplayName(payload.card) : '一张牌') + '】';
          broadcast(gLine, 2200);
          pushTimeline('gainCard', gLine, { actor: payload.pid, target: payload.target });
        } else if (ev === 'peach' && payload) {
          if (payload.pid === selfSlot && currentMatch) currentMatch.rescues++;
          pushTimeline('peach', playerName(payload.pid) + ' 回复 ' + (payload.amount || 0) + ' 点体力', { actor: payload.pid });
        } else if (ev === 'kill' && payload) {
          var deadRole = payload.roleName || '';
          if (payload.source === selfSlot && currentMatch) currentMatch.kills++;
          var killLine = playerName(payload.pid) + ' 阵亡' + (deadRole ? '（身份：' + deadRole + '）' : '') +
            (payload.source != null ? '（击杀：' + playerName(payload.source) + '）' : '');
          if (deadRole) broadcast(killLine + ' · 身份已公开', 3000);
          pushTimeline('kill', killLine, { actor: payload.source, target: payload.pid, role: payload.role || null });
        } else if (ev === 'turnStart' && payload && !payload.skipped) {
          pushTimeline('turnStart', '—— 第 ' + (payload.round || 1) + ' 轮 · ' + playerName(payload.pid) + ' 的回合 ——', { actor: payload.pid });
        } else if (ev === 'skill' && payload && payload.name && payload.trigger === 'manual') {
          pushTimeline('skill', playerName(payload.pid) + ' 发动技能【' + payload.name + '】', { actor: payload.pid });
        }
      });
      unbindEvents.push(off);
    });
    // v1.0.21：变量清除等「弃置他人牌」的播报（不在 FX 映射表内，单独监听）
    unbindEvents.push(g.on('discardCard', function (payload) {
      if (!payload) return;
      var dcName = payload.card ? cardDisplayName(payload.card) : '一张牌';
      var dcLine = playerName(payload.pid) + ' 的【' + dcName + '】被弃置' +
        (payload.source != null ? '（' + playerName(payload.source) + ' 使用【变量清除】）' : '');
      broadcast(dcLine, 2200);
      pushTimeline('discardCard', dcLine, { actor: payload.source, target: payload.pid });
    }));
    unbindEvents.push(g.on('ruleLog', function (p) {
      // v1.0.23：AI 只从公开规则事件里做行为观察（攻击/治疗/给牌主公），不读取隐藏身份
      if (aiMemory && QBS.AI && typeof QBS.AI.observe === 'function') {
        try { QBS.AI.observe(aiMemory, (p && p.event) || '', (p && p.data) || {}, g.getState ? g.getState() : null); }
        catch (e) { console.warn('[AI] observe', e && e.message); }
      }
      if (!p || !p.data) return;
      if (QBS.ActionFX) {
        try { QBS.ActionFX.captureLog(p.event, p, null); }
        catch (e) { console.warn('[ActionFX] captureLog', p.event, e && e.message); }
      }
      if (p.event === 'USE_CARD' && p.data.dst != null) {
        var node = el('qbs-broadcast');
        if (node && node.classList.contains('show')) node.textContent += ' → ' + playerName(p.data.dst);
      } else if (p.event === 'PASS_RESPONSE') {
        broadcast('未响应');
      } else if (p.event === 'ARMOR_INTERCEPT' || /抵挡/.test(p.line || '')) {
        broadcast(String(p.line || '').replace(/^\[[^\]]+\]\s*/, ''));
      }
    }));
    unbindEvents.push(g.on('skillTrigger', function (p) {
      if (!p || !p.name) return;
      var pn = playerName(p.pid);
      if (p.type === 'awakening') {
        QBS.SkillUX.awakenTip('【' + p.name + '】觉醒条件达成');
        broadcast(pn + ' 触发觉醒技【' + p.name + '】');
      } else if (p.type === 'locked') {
        broadcast(pn + ' 触发锁定技【' + p.name + '】');
        if (p.pid != null) QBS.SkillUX.flashSeat(p.pid);
      } else if (p.type === 'ultimate') {
        broadcast(pn + ' 触发限定技【' + p.name + '】');
      }
    }));
    unbindEvents.push(g.on('win', function (p) {
      if (p && p.pid === selfSlot) bgm('win');
      sfx('win', p); fx('win', p);
    }));
    unbindEvents.push(g.on('lose', function (p) {
      if (p && p.pid === selfSlot) bgm('lose');
      sfx('lose', p); fx('lose', p);
    }));
  }
  function pushTimeline(type, text, extra) {
    if (!currentMatch || currentMatch.trial) return;
    if (!Array.isArray(currentMatch.timeline)) currentMatch.timeline = [];
    if (currentMatch.timeline.length >= 220) return;
    var item = { type: type, text: String(text || '') };
    if (extra && extra.actor != null) item.actor = extra.actor;
    if (extra && extra.target != null) item.target = extra.target;
    if (extra && extra.targets) item.targets = extra.targets.slice(0, 6);
    if (extra && extra.card) item.card = extra.card;
    currentMatch.timeline.push(item);
  }
  function trackPlayedCard(card) {
    if (!currentMatch) return;
    currentMatch.cardsPlayedInGame++;
    var k = card.name_key || card.displayName || card.card_id || 'unknown';
    currentMatch.cardUsedCounts[k] = (currentMatch.cardUsedCounts[k] || 0) + 1;
  }
  function trackDamage(p) {
    if (!currentMatch) return;
    var amt = Math.max(0, Number(p.amount) || 0);
    var victim = p.to != null ? p.to : (p.target != null ? p.target : p.pid);
    if (p.source === selfSlot) currentMatch.damageDealt += amt;
    if (victim === selfSlot) {
      currentMatch.maxDamageInTurn = Math.max(currentMatch.maxDamageInTurn, amt);
      currentMatch.tookDamage = true;
    }
  }
  function showResultModal(won, report, result) {
    if (QBS.Input && QBS.Input.clearZoom) QBS.Input.clearZoom(); // 结算前关闭卡牌放大层
    var node = document.getElementById('qbs-result-modal');
    if (!node) {
      node = document.createElement('div');
      node.id = 'qbs-result-modal';
      node.className = 'qbs-result-modal';
      (document.getElementById('stage') || document.body).appendChild(node);
    }
    var faction = (report && report.winnerFaction) || '';
    var isDraw = faction === 'draw';
    var title = isDraw ? '本局平局' : (won ? '恭喜获胜' : '很遗憾你失败了');
    var isDuel = report && report.mode === 'duel';
    var factionLabel = { lord_side: '主公方', spy: '内奸', rebel: '反贼方', duelist: '单挑', draw: '平局' };
    var factionName = factionLabel[faction] || '对方';
    var myFactionName = (report && report.identity === 'lord') ? '主公' :
      (report && report.identity === 'loyalist') ? '忠臣' :
      (report && report.identity === 'rebel') ? '反贼' :
      (report && report.identity === 'traitor') ? '内奸' : '你的阵营';
    // 结算文案必须自洽：胜负只来自 result = f(身份, winnerFaction)，与个人阵亡时刻无关
    var sub = isDuel ? (won ? '你击败了对手' : '对手获胜')
      : (isDraw ? '达到轮数上限，双方均未达成胜利条件'
      : (won ? '你所在的' + myFactionName + '阵营获胜' : (faction === 'spy' ? '内奸独胜' : factionName + '获胜')));
    if (report && report.dead && won && !isDuel) {
      sub += report.identity === 'loyalist' ? ' · 你已阵亡，但主公存活至终局' : ' · 你已阵亡，但所在阵营获胜';
    }
    sub += ' · 金币 +' + (result && result.coins ? result.coins : 0) +
      ' · 积分 +' + (result && result.points ? result.points : 0);
    var escText = (QBS.Render && QBS.Render.esc) ? QBS.Render.esc : function (x) { return String(x); };
    var allEvents = (QBS.ActionFX && QBS.ActionFX.events) ? QBS.ActionFX.events() : [];
    var highlights = allEvents.filter(function (e) {
      return /伤害|阵亡|濒死|主公|使用【/.test(e._text || '');
    }).slice(-3).map(function (e) { return e._text; });
    if (highlights.length < 3) {
      allEvents.slice(-3).reverse().forEach(function (e) {
        if (highlights.length < 3 && e._text && highlights.indexOf(e._text) < 0) highlights.unshift(e._text);
      });
    }
    // 胜方行只来自 winnerFaction，不再出现「你失败 + 本局胜者：主公」这类自相矛盾的组合
    var reasonLine = factionLabel[faction]
      ? ('本局胜方：' + (isDuel ? '单挑胜者' : (isDraw ? '平局（达到轮数上限）' : (faction === 'spy' ? '内奸独胜' : factionName))))
      : '';
    // 逐人结算：终局后全部身份公开，逐个列出 身份 / 存活 / 胜负
    var rosterHtml = '';
    try {
      var rawGame = game && game.raw;
      if (rawGame && rawGame.players) {
        var roleCn = (QBS.Core && QBS.Core.Data && QBS.Core.Data.lang && QBS.Core.Data.lang.identities) || {};
        var RESULT_CN = { WIN: '胜', LOSE: '负', DRAW: '平' };
        rosterHtml = '<div class="qbs-result-roster">' + rawGame.players.map(function (rp) {
          var rn = isDuel ? '单挑' : (roleCn[rp.role] || '');
          var res = RESULT_CN[rp.result] || '—';
          return '<div class="qbs-result-row' + (rp.id === selfSlot ? ' is-self' : '') + '">' +
            '<span>' + escText(rp.heroName || '') + (rp.id === selfSlot ? '（你）' : '') + '</span>' +
            '<span>' + escText(rn) + '</span>' +
            '<span>' + (rp.dead ? '阵亡' : '存活') + '</span>' +
            '<span class="res-' + escText(String(rp.result || '').toLowerCase()) + '">' + escText(res) + '</span></div>';
        }).join('') + '</div>';
      }
    } catch (e) { rosterHtml = ''; }
    var logHtml = '<div class="qbs-result-log">' + (reasonLine ? '<div><b>' + escText(reasonLine) + '</b></div>' : '') +
      highlights.map(function (t) { return '<div>' + escText(t) + '</div>'; }).join('') + '</div>' + rosterHtml;
    node.innerHTML = '<div class="qbs-result-card">' +
      '<h2 class="' + (won && !isDraw ? 'is-win' : 'is-lose') + '">' + title + '</h2>' +
      '<p>' + sub + '</p>' + logHtml +
      '<div class="qbs-result-actions">' +
        '<button class="btn primary" data-act="result-menu">返回主界面</button>' +
        '<button class="btn" data-act="result-again">再来一局</button>' +
      '</div></div>';
    node.onclick = function (e) {
      var b = e.target && e.target.closest && e.target.closest('[data-act]');
      if (!b) return;
      var act = b.getAttribute('data-act');
      var R = QBS.UIRouter;
      if (R && R.top() && R.top().id === 'result-modal') R.pop();
      if (node.parentNode) node.parentNode.removeChild(node);
      sfx('button');
      if (act === 'result-menu') showMenu();
      else if (act === 'result-again') {
        start({
          mode: (currentMatch && currentMatch.mode) || 'identity5',
          duelBalance: currentMatch && currentMatch.duelBalance,
          heroId: (currentMatch && currentMatch.heroId) || undefined,
          level: (currentMatch && currentMatch.difficulty) || undefined,
          seed: (QBS.RNG ? QBS.RNG.newSeed() : (Date.now() % 2147483647))
        });
      }
    };
    if (QBS.UIRouter) QBS.UIRouter.record('result-modal', {
      type: 'modal', closableByBack: true, closableByMask: false,
      onClose: function () { if (node.parentNode) node.parentNode.removeChild(node); }
    });
  }
  function settleOnce() {
    if (!game || settledMatch || !currentMatch || !game.raw.gameOver) return;
    // 学堂技能试玩：只走真实引擎结算，不计入个人战绩/收益，也不弹正式结算窗。
    if (currentMatch.trial) { settledMatch = true; return; }
    var L = ledger();
    if (!L) return;
    settledMatch = true;
    var st = game.getState(selfSlot);
    var me = st.players[selfSlot] || {};
    // 胜负是阵营属性：result = f(identity, winnerFaction)，与是否阵亡无关
    function factionOf(role) {
      return (role === 'lord' || role === 'loyalist') ? 'lord_side' : (role === 'traitor' ? 'spy' : 'rebel');
    }
    var winnerFaction = st.winnerFaction ? String(st.winnerFaction).toLowerCase()
      : (st.winner === 'lord' || st.winner === 'loyalist' ? 'lord_side'
        : (st.winner === 'traitor' ? 'spy' : (st.winner === 'duelist' ? 'duelist' : 'rebel')));
    var won = st.mode === 'duel'
      ? (st.winnerPid != null ? st.winnerPid === selfSlot : me.identity === st.winner)
      : (winnerFaction === 'draw' ? false : factionOf(me.identity) === winnerFaction);
    var identity = me.identity === 'traitor' ? 'renegade' : (me.identity || 'duelist');
    var report = Object.assign({}, currentMatch, {
      won: !!won, identity: identity, dead: !!me.dead, winnerFaction: winnerFaction,
      durationMs: Date.now() - currentMatch.startedAt,
      heroId: currentMatch.heroId || me.heroId,
      season: String(currentMatch.heroId || me.heroId || '').split('_')[0].toUpperCase()
    });
    if (won && report.heroId && !report.trial) {
      var sw = storageGet('qbs.seasonHeroWins', {});
      var list = sw[report.season] || [];
      if (list.indexOf(report.heroId) < 0) {
        list.push(report.heroId);
        sw[report.season] = list;
        storageSet('qbs.seasonHeroWins', sw);
      }
      report.seasonHeroWins = sw;
    }
    var result;
    try { result = L.settleMatch(report); }
    catch (e) { console.warn('[QBS][ledger]', e); return; }
    // 战绩回放中心：记录真实个人对局（英雄/胜负/击杀/评分/时间线）
    try {
      var rawG = game.raw || {};
      var roundN = Math.max(1, Number(rawG.round) || 1);
      var dmg = Math.max(0, Number(currentMatch.damageDealt) || 0);
      var kills = Math.max(0, Number(currentMatch.kills) || 0);
      var rescues = Math.max(0, Number(currentMatch.rescues) || 0);
      var dodges = Math.max(0, Number(currentMatch.dodges) || 0);
      var score = Math.max(0, Math.min(100, Math.round(
        20 + dmg * 2 + kills * 10 + rescues * 5 + dodges * 2 + (won ? 35 : 0) + (report.dead ? 0 : 8) + Math.min(15, (roundN - 1) * 1.5)
      )));
      var selfP = (rawG.players || [])[selfSlot] || {};
      var roster = (rawG.players || []).map(function (rp) {
        return { heroId: rp.heroId || '', heroName: rp.displayName || rp.heroName || '', role: rp.role || '', won: rp.result === 'WIN', dead: !!rp.dead };
      });
      var tl = Array.isArray(currentMatch.timeline) ? currentMatch.timeline.slice(-180) : [];
      if (L.recordMatchHistory) L.recordMatchHistory({
        id: 'm' + Date.now() + '_' + Math.floor(Math.random() * 1000),
        ts: Date.now(), mode: report.mode || 'duel',
        heroId: report.heroId || selfP.heroId || '', heroName: selfP.heroName || selfP.displayName || report.heroId || '',
        won: !!won, dead: !!report.dead, identity: identity, rounds: roundN,
        damage: dmg, kills: kills, rescues: rescues, dodges: dodges,
        score: score, mvp: !!(won && score >= 70),
        actions: currentMatch.actions || 0, durationMs: report.durationMs || 0,
        seed: rawG.seed != null ? rawG.seed : null, roster: roster, timeline: tl,
        source: 'player'
      });
      report.rounds = roundN; report.damage = dmg; report.kills = kills;
      report.rescues = rescues; report.dodges = dodges; report.score = score; report.mvp = !!(won && score >= 70);
    } catch (e) { console.warn('[QBS][history]', e); }
    refreshMenuStats();
    if (result.coins) sfx('coin');
    if (result.achievements && result.achievements.length) sfx('achievement');
    if (result.packTriggered) sfx('packTear');
    if (QBS.ShopUI && QBS.ShopUI.renderSettlement) {
      QBS.UIState = QBS.UIState || {};
      QBS.UIState.settlement = { report: report, result: result };
      ensureMounted();
      el('app').innerHTML = '<div class="screen screen-settlement">' +
        QBS.ShopUI.renderSettlement(report, result) + '</div>';
      if (QBS.ShopUI.getState) QBS.ShopUI.getState().current = 'settlement';
    } else if (result.coins) {
      broadcast('对局结束 · 金币 +' + result.coins + ' 积分 +' + result.points, 2600);
    }
    showResultModal(won, report, result);
  }
  function nextWait(minMs) {
    var wait = speed;
    if (keyFxDeadline > Date.now()) {
      var remain = keyFxDeadline - Date.now();
      wait = speedMode === 'fx'
        ? Math.max(180, Math.min(950, remain + 40))
        : Math.max(speed, Math.min(950, remain));
    }
    return Math.max(minMs || 0, wait);
  }
  function loop() {
    if (!game) return;
    var afx = QBS.ActionFX;
    var busy = !!(afx && typeof afx.isBusy === 'function' && afx.isBusy());
    // ① 电脑的每一步都要等行动展示播完，绝不在动画还没播完时偷偷推进下一步
    if (busy) { aiFxSettled = false; schedule(loop, 90); return; }
    // ② 动画刚播完：先把棋盘刷新到最新状态（血量/手牌数/装备/阵亡），再停顿片刻让玩家消化
    if (!aiFxSettled) {
      aiFxSettled = true;
      renderNow();
      if (game.getState(selfSlot).gameOver) { settleOnce(); return; }
      aiReadyAt = Date.now() + aiSettleMs();
      schedule(loop, aiSettleMs());
      return;
    }
    if (Date.now() < aiReadyAt) { schedule(loop, Math.max(30, aiReadyAt - Date.now())); return; }
    var probe = game.getState(selfSlot);
    if (probe.gameOver) { renderNow(); settleOnce(); return; }
    var pid = probe.pending ? probe.pending.pid : probe.current;
    if (pid === selfSlot) { renderNow(); return; }
    if (++steps > 12000) {
      game.raw.log.push({ t: probe.round, text: '[engine] 全局步数保护，对局已停止' });
      renderNow(); return;
    }
    var state = game.getState(pid);
    if (aiMemory) aiMemory.round = state.round || (game.raw && game.raw.round) || 1;
    var action = QBS.AI.aiDecide(state, pid, level, aiMemory);
    if (!action) { schedule(loop, 400); return; }
    game.step(action);
    aiFxSettled = false;
    if (afx && typeof afx.isBusy === 'function' && afx.isBusy()) schedule(loop, 70);
    else { renderNow(); aiFxSettled = true; aiReadyAt = Date.now() + aiSettleMs(); schedule(loop, aiSettleMs()); }
  }
  function applyAction(action, isManual) {
    if (!game) return;
    if (isManual) {
      autoPilot = false; timeoutStreak = 0;
      if (currentMatch && action && action.type !== 'pass') currentMatch.actions++;
    }
    try {
      if (action && action.cardUid) QBS.Render.markLearned(action.cardUid);
      game.step(action);
    } catch (e) {
      console.warn('[QBS][dispatch]', e);
      broadcast('操作未能执行：' + ((e && e.message) || '未知错误'));
      sfx('error');
    }
    renderNow();
    settleOnce();
    schedule(loop, nextWait(240));
  }
  function dispatch(action) { applyAction(action, true); }

  function start(opts) {
    opts = opts || {};
    stopLoop();
    if (QBS.School && QBS.School.clearCoach) QBS.School.clearCoach();
    var rmodal = document.getElementById('qbs-result-modal');
    if (rmodal && rmodal.parentNode) rmodal.parentNode.removeChild(rmodal);
    routerRecord('battle', null, { closableByBack: false });
    steps = 0;
    settledMatch = false;
    aiFxSettled = true;
    aiReadyAt = 0;
    selfSlot = opts.selfSlot == null ? selfSlot : Number(opts.selfSlot);
    if (QBS.ActionFX) { QBS.ActionFX.reset(); QBS.ActionFX.setSelf(selfSlot); }
    if (opts.level) level = Math.max(1, Math.min(3, Number(opts.level)));
    currentMatch = {
      opponent: opts.opponent || 'ai', difficulty: opts.level || level,
      mode: opts.mode || 'identity5', heroId: opts.heroId || opts.humanHeroId || '',
      trial: !!opts.trial, startedAt: Date.now(), actions: 0, surrendered: false,
      maxDamageInTurn: 0, cardsPlayedInGame: 0, tookDamage: false, cardUsedCounts: {},
      damageDealt: 0, kills: 0, rescues: 0, dodges: 0, timeline: []
    };
    game = QBS.Core.newGame({
      mode: opts.mode || 'identity5',
      duelBalance: !!opts.duelBalance,
      seed: opts.seed, selfSlot: selfSlot,
      humanHeroId: opts.heroId || opts.humanHeroId, heroIds: opts.heroIds
    });
    aiMemory = (QBS.AI && typeof QBS.AI.createMemory === 'function') ? QBS.AI.createMemory() : null;
    if (aiMemory) {
      aiMemory.lordSeat = game.raw.lordSeat >= 0 ? game.raw.lordSeat : null;
      aiMemory.round = 1;
    }
    QBS.UIState = { selectedUid: null, targetPid: null, singleTarget: false, selectedDiscard: [], detail: null, pendingSelectUid: null };
    var selfHero = game.raw.players[selfSlot] && game.raw.players[selfSlot].heroId;
    if (selfHero) QBS.UIState.activeHeroId = selfHero;
    if (!mounted) {
      QBS.Render.mount(el('app'));
      QBS.Input.init(el('app'), dispatch, sfx);
      mounted = true;
    }
    try { var f1 = FX(); if (f1 && typeof f1.init === 'function') f1.init(el('app')); } catch (e) {}
    bindEngineEvents(game);
    bgm('play');
    renderNow();
    if (game.raw.lordSeat >= 0 && game.raw.players[game.raw.lordSeat]) {
      broadcast(game.raw.players[game.raw.lordSeat].displayName + ' 是主公', 2200);
    } else if (game.raw.mode !== 'duel') {
      broadcast('身份已分配', 1800);
    }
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
      seed: (QBS.RNG ? QBS.RNG.newSeed() : (Date.now() % 2147483647))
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
  function routerRecord(id, renderFn, opts) {
    var R = QBS.UIRouter;
    if (!R) return;
    var o = Object.assign({ type: 'page', render: renderFn, closableByBack: id !== 'menu' }, opts || {});
    R.record(id, o);
  }
  function showMenu() {
    stopLoop();
    ensureMounted();
    if (QBS.ActionFX) QBS.ActionFX.reset(); // 离开战斗时清除战报/播报/展示区，绝不残留到主界面
    var pill = document.getElementById('qbs-status-pill');
    if (pill && pill.parentNode) pill.parentNode.removeChild(pill);
    var rmodal = document.getElementById('qbs-result-modal');
    if (rmodal && rmodal.parentNode) rmodal.parentNode.removeChild(rmodal);
    if (QBS.School && QBS.School.clearCoach) QBS.School.clearCoach();
    routerRecord('menu', showMenu, { closableByBack: false });
    QBS.UIState = QBS.UIState || {};
    refreshMenuStats();
    QBS.Render.renderMenu();
    setCheckinEntryVisible(true);
    sfx('button');
  }
  function showEconomy(name, params) {
    stopLoop();
    ensureMounted();
    routerRecord('economy-' + name, function () { showEconomy(name, params); });
    refreshMenuStats();
    if (QBS.ShopUI && QBS.ShopUI.renderScreen) {
      QBS.ShopUI.renderScreen(name, params || {});
      sfx('button');
    } else toastModal('敬请期待');
  }
  function showCodex() {
    stopLoop();
    ensureMounted();
    routerRecord('codex', showCodex);
    var cui = QBS.Render.ui;
    cui.codexAppearance = false;
    cui.codexSkinMsg = '';
    setCheckinEntryVisible(false);
    QBS.Render.renderCodex();
    sfx('button');
  }
  function showSchool(section, params) {
    stopLoop();
    ensureMounted();
    var sec = section || 'home';
    routerRecord('school-' + sec, function () { showSchool(sec, params); });
    setCheckinEntryVisible(false);
    if (QBS.School && QBS.School.render) QBS.School.render(el('app'), sec, params);
    else showCodex();
    sfx('button');
  }
  function showStages() {
    stopLoop();
    ensureMounted();
    routerRecord('stages', showStages);
    QBS.Render.renderGuideStages();
    sfx('button');
  }
  function showSkillBrief(heroId) {
    stopLoop();
    ensureMounted();
    routerRecord('skill-brief', function () { showSkillBrief(heroId); });
    QBS.Render.renderSkillBrief(heroId);
    sfx('button');
  }
  function showModes() {
    stopLoop();
    ensureMounted();
    routerRecord('modes', showModes);
    QBS.Render.renderModes();
    sfx('button');
  }
  function showSelection(mode, duelBalance) {
    stopLoop();
    ensureMounted();
    routerRecord('selection', function () { showSelection(mode, duelBalance); });
    var ui = QBS.Render.ui;
    ui.mode = mode || 'identity5';
    ui.duelBalance = !!duelBalance;
    var matchSeed = QBS.RNG ? QBS.RNG.newSeed() : (Date.now() >>> 0);
    ui.matchSeed = matchSeed;
    var owned = (QBS.Ledger && QBS.Ledger.getState) ? QBS.Ledger.getState().ownedHeroes : null;
    ui.selectionPool = QBS.Core.getSelectionPool({
      mode: ui.mode, duelBalance: ui.duelBalance,
      seed: matchSeed, owned: owned, seat: ui.selectionSeat || 0
    });
    var seats = (QBS.MODES && QBS.MODES[ui.mode] && QBS.MODES[ui.mode].seats) || 5;
    var quota = (QBS.IDENTITY_QUOTA && QBS.IDENTITY_QUOTA[String(seats)]) || {};
    var labels = [];
    ['lord', 'loyalist', 'rebel', 'traitor'].forEach(function (r) {
      for (var k = 0; k < (quota[r] || 0); k++) labels.push(r);
    });
    while (labels.length < seats) labels.push('rebel');
    var roles = QBS.RNG ? QBS.RNG.assignIdentities(labels, matchSeed, seats) : labels;
    ui.selectionIdentity = roles[0] || '';
    ui.selectionLordSeat = roles.indexOf('lord');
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
  /* 图鉴筛选类控件：点击只负责展开/聚焦，不能被 click 触发整页重绘；值变更统一走 change 事件 */
  var CODEX_FORM_ACTS = { 'codex-season': 1, 'codex-sort': 1, 'codex-compare': 1, 'codex-search': 1 };
  function onCodexFormEvent(e) {
    var t = e && e.target;
    if (!t || !t.getAttribute) return;
    var act = t.getAttribute('data-act');
    if (!CODEX_FORM_ACTS[act]) return;
    screenAction(act, t, e);
  }
  function setCheckinEntryVisible(v) {
    var n = document.getElementById('qbs-ec-checkin-entry');
    if (n) n.style.display = v ? '' : 'none';
  }
  function screenAction(act, node, ev) {
    var ui = QBS.Render.ui;
    if (CODEX_FORM_ACTS[act] && node && ev && ev.type === 'click' && /^(SELECT|INPUT|TEXTAREA)$/.test(node.tagName || '')) return false;
    if (act === 'menu-start') { showModes(); return true; }
    if (act === 'modes-back') { QBS.UIRouter.handleBack(); return true; }
    if (act === 'mode-balance-stop') {
      setTimeout(function () {
        var chk = document.querySelector('[data-field="duel-balance"]');
        ui.duelBalance = !!(chk && chk.checked);
        QBS.Render.renderModes();
      }, 0);
      return true;
    }
    if (act === 'mode-pick') { showSelection(node.getAttribute('data-mode'), ui.duelBalance); return true; }
    if (act === 'select-back') { QBS.UIRouter.handleBack(); return true; }
    if (act === 'select-reroll') { showSelection(ui.mode, ui.duelBalance); return true; }
    if (act === 'select-hero') {
      start({ mode: ui.mode, duelBalance: ui.duelBalance,
              humanHeroId: node.getAttribute('data-hero-id'),
              seed: ui.matchSeed || (QBS.RNG ? QBS.RNG.newSeed() : (Date.now() % 2147483647)) });
      return true;
    }
    if (act === 'menu-entry') {
      var id = node.getAttribute('data-entry-id');
      if (id === 'hero_codex') showSchool();
      else if (id === 'hero_shop') showEconomy('shop');
      else if (id === 'card_cosmetics') showEconomy('cosmetics', { tab: 'cardface' });
      else if (id === 'replay') showEconomy('stats');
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
      else if (cur && cur.action === 'open_hero_codex') showSchool();
      else if (cur && cur.action === 'open_achievements') showEconomy('cosmetics', { tab: 'achievement' });
      else if (cur && cur.action === 'open_hero_shop') showEconomy('shop');
      else if (cur && cur.action === 'open_settings') openSettings();
      return true;
    }
    if (act === 'school-back') { QBS.UIRouter.handleBack(); return true; }
    if (act === 'school-tab') { showSchool(node.getAttribute('data-tab')); return true; }
    if (act === 'school-chapter') { showSchool('play', { index: Number(node.getAttribute('data-index')) }); return true; }
    if (act === 'school-card-tab') { showSchool('cards', { tab: node.getAttribute('data-tab') }); return true; }
    if (act === 'school-card-jump') {
      var nk = node.getAttribute('data-name-key');
      var hit = (QBS.CARDS_JSON || []).filter(function (x) { return x.name_key === nk; })[0];
      var cat = hit && hit.category === 'basic' ? 'basic' : (hit && hit.category === 'trick' ? 'trick' : 'equip');
      showSchool('cards', { tab: cat, focusKey: nk });
      setTimeout(function () {
        var target = document.getElementById('school-card-' + nk);
        if (target && target.scrollIntoView) target.scrollIntoView({ block: 'center' });
      }, 0);
      return true;
    }
    if (act === 'codex-sandbox') {
      showSchool('sandbox', { heroId: node.getAttribute('data-hero-id'),
                              skillIndex: Number(node.getAttribute('data-skill-index')) });
      return true;
    }
    if (act === 'school-sandbox-start') {
      var sb = QBS.School && QBS.School.sandbox;
      if (QBS.School && QBS.School.launchLesson) {
        QBS.School.launchLesson({ heroId: sb.heroId, skillIndex: sb.skillIndex,
                                  startMatch: start, onExit: showMenu });
      }
      return true;
    }
    if (act === 'codex-compare') { ui.codexCompareId = node.value || ''; QBS.Render.renderCodex(); return true; }
    if (act === 'codex-rating-info') { ui.codexRatingInfo = !ui.codexRatingInfo; QBS.Render.renderCodex(); return true; }
    if (act === 'codex-back') { QBS.UIRouter.handleBack(); return true; }
    if (act === 'codex-prev') { ui.codexIndex--; QBS.Render.renderCodex(); sfx('button'); return true; }
    if (act === 'codex-next') { ui.codexIndex++; QBS.Render.renderCodex(); sfx('button'); return true; }
    if (act === 'codex-season') { ui.codexSeason = node.value; ui.codexIndex = 0; QBS.Render.renderCodex(); return true; }
    if (act === 'codex-search') { ui.codexQuery = node.value; ui.codexIndex = 0; QBS.Render.renderCodex(); return true; }
    if (act === 'codex-sort') { ui.codexSort = node.value; ui.codexIndex = 0; QBS.Render.renderCodex(); return true; }
    if (act === 'codex-art') { ui.codexLightbox = true; QBS.Render.renderCodex(); sfx('button'); return true; }
    if (act === 'codex-lightbox-close') { if (ui.codexLightbox) { ui.codexLightbox = false; QBS.Render.renderCodex(); return true; } return false; }
    if (act === 'codex-brief') { showSkillBrief(node.getAttribute('data-hero-id')); return true; }
    if (act === 'codex-shop') { showEconomy('shop'); return true; }
    if (act === 'codex-appearance') { ui.codexAppearance = true; ui.codexSkinMsg = ''; QBS.Render.renderCodex(); sfx('button'); return true; }
    if (act === 'codex-skin-panel') return true;
    if (act === 'codex-appearance-close') {
      if (ui.codexAppearance) { ui.codexAppearance = false; ui.codexSkinMsg = ''; QBS.Render.renderCodex(); }
      return true;
    }
    if (act === 'codex-appearance-manage') {
      ui.codexAppearance = false; ui.codexSkinMsg = '';
      showEconomy('cosmetics', { tab: 'appearance', heroId: node.getAttribute('data-hero-id') });
      return true;
    }
    if (act === 'codex-skin-buy' || act === 'codex-skin-equip') {
      var skinHero = node.getAttribute('data-hero-id');
      var skinId = node.getAttribute('data-skin-id');
      var led = QBS.Ledger;
      var sr = null;
      if (led && typeof led.buyHeroSkin === 'function') {
        sr = act === 'codex-skin-buy' ? led.buyHeroSkin(skinHero, skinId) : led.equipHeroSkin(skinHero, skinId);
      } else sr = { ok: false, error: '外观系统未就绪' };
      if (sr && sr.ok) {
        ui.codexSkinMsg = '';
        try { refreshMenuStats(); } catch (e) {}
        sfx && sfx('button');
      } else {
        ui.codexSkinMsg = (sr && sr.error) || '操作失败';
        sfx && sfx('error');
      }
      QBS.Render.renderCodex();
      return true;
    }
    if (act === 'shop-coin' || act === 'shop-points' || act === 'cos-coin' || act === 'cos-points') {
      showEconomy('cosmetics', { tab: act.indexOf('coin') > 0 ? 'achievement' : 'studio' });
      return true;
    }
    if (act === 'settle-close' || act === 'settle-menu') { showMenu(); return true; }
    if (act === 'settle-pack') {
      var s = QBS.UIState && QBS.UIState.settlement;
      var kind = (s && s.result && s.result.packTriggered) || 'first';
      showEconomy('pack', { kind: kind });
      return true;
    }
    if (act && /^(shop-|free-|cos-|pack-|settle-|stats-)/.test(act) &&
        QBS.ShopUI && QBS.ShopUI.screenAction &&
        QBS.ShopUI.screenAction(act, node, ev) === true) return true;
    if (act === 'guide-brief-skip') {
      var l3b = (QBS.TUTORIAL && QBS.TUTORIAL.layer3) || {};
      storageSet((l3b.skip_persist && l3b.skip_persist.key) || 'tutorial.layer3.skipped', true);
      showMenu(); return true;
    }
    if (act === 'guide-brief-done') { start({ seed: (QBS.RNG ? QBS.RNG.newSeed() : (Date.now() % 2147483647)) }); return true; }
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
  function closeSettingsPanel() {
    var node = el('settings-panel');
    if (node) node.classList.remove('show');
    var R = QBS.UIRouter;
    if (R && R.top() && R.top().id === 'settings-modal') R.pop();
  }
  function toastModal(text) {
    var node = el('settings-panel');
    if (!node) return;
    node.setAttribute('data-mode', 'modal');
    node.innerHTML = '<div class="settings-card"><h2>' + text + '</h2><p>本版只开放主界面 / 英雄图鉴 / 新手引导，其余入口下一版上线。</p>' +
      '<div class="settings-actions"><button class="btn primary" data-set="close">关闭</button></div></div>';
    node.classList.add('show');
    node.onclick = function (e) {
      if (e.target === node || (e.target && e.target.getAttribute && e.target.getAttribute('data-set') === 'close')) {
        closeSettingsPanel();
      }
    };
    if (QBS.UIRouter) QBS.UIRouter.record('settings-modal', {
      type: 'modal', closableByBack: true, closableByMask: true,
      onClose: function () { node.classList.remove('show'); }
    });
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
            '<option value="900">慢</option><option value="600" selected>标准</option><option value="300">快</option><option value="180">跟随动效</option>' +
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
      panel.onchange = function (e) {
        var sp = e.target && e.target.closest && e.target.closest('[data-field="speed"]');
        if (sp) applySpeed(sp.value);
      };
      panel.onclick = function (e) {
        if (e.target === panel) { closeSettingsPanel(); return; }
        var b = e.target.closest && e.target.closest('[data-set]');
        if (!b) return;
        var what = b.getAttribute('data-set');
        sfx('button');
        if (what === 'close') { closeSettingsPanel(); return; }
        var sp = panel.querySelector('[data-field="speed"]');
        applySpeed(sp ? sp.value : '600');
        var fxSel = panel.querySelector('[data-field="fxlevel"]');
        try { var f2 = FX(); if (f2 && typeof f2.setLevel === 'function') f2.setLevel(fxSel ? fxSel.value : 2); } catch (e) {}
        try {
          var afxSet = QBS.ActionFX;
          if (afxSet && typeof afxSet.setEnabled === 'function') afxSet.setEnabled(!fxSel || fxSel.value !== '0');
        } catch (e) {}
        var aliasChk = panel.querySelector('[data-field="always-alias"]');
        if (aliasChk) {
          var st = QBS.Render.settings();
          st[aliasKey] = !!aliasChk.checked;
          QBS.Render.saveSettings(st);
        }
        closeSettingsPanel();
        restart();
      };
    }
    var idSel = panel.querySelector('[data-field="identity"]');
    if (idSel) idSel.value = String(selfSlot);
    panel.classList.add('show');
    if (QBS.UIRouter) QBS.UIRouter.record('settings-modal', {
      type: 'modal', closableByBack: true, closableByMask: true,
      onClose: function () { panel.classList.remove('show'); }
    });
  }
  function applySpeed(v) {
    if (v === '180') { speedMode = 'fx'; speed = 180; }
    else {
      var n = Number(v);
      speedMode = 'fixed';
      speed = isFinite(n) && n > 0 ? n : 600;
    }
    if (game && timer) schedule(loop, Math.max(60, speed));
  }
  function fontReadyRefresh() {
    if (root.__qbsFontRaf) return;
    root.__qbsFontRaf = root.requestAnimationFrame(function () {
      root.__qbsFontRaf = 0;
      fitStage();
      if (QBS.Render && typeof QBS.Render.refresh === 'function') QBS.Render.refresh();
    });
  }
  function fontLoadError(msg) {
    console.error('[QBS][font] ' + msg);
    var panel = el('settings-panel');
    if (!panel || !panel.classList || panel.classList.contains('show')) return;
    panel.setAttribute('data-mode', 'modal');
    var safe = String(msg).replace(/[<>&"]/g, '');
    panel.innerHTML = '<div class="settings-card"><h2>字体资源加载失败</h2><p>' + safe +
      '。请确认 assets/fonts/ 下 6 个静态 WOFF2 文件完整。</p>' +
      '<div class="settings-actions"><button class="btn primary" data-set="close">关闭</button></div></div>';
    panel.classList.add('show');
    panel.onclick = function (e) {
      var b = e.target && e.target.closest && e.target.closest('[data-set]');
      if (b && b.getAttribute('data-set') === 'close') panel.classList.remove('show');
    };
  }
  function watchFonts() {
    var df = document.fonts;
    if (!df || typeof df.load !== 'function' || typeof df.check !== 'function') {
      fontLoadError('浏览器不支持 FontFaceSet，无法确认自定义字体加载');
      return;
    }
    var targets = [
      { spec: '900 74px "QBS Serif"', text: '开始对局 七步杀' },
      { spec: '700 24px "QBS Serif"', text: '英雄图鉴 七步杀' },
      { spec: '400 16px "QBS Serif"', text: '七步杀 开始对局' },
      { spec: '700 24px "QBS Sans"', text: '金币 闪避 药剂' },
      { spec: '400 16px "QBS Sans"', text: '开火 闪避 药剂 金币' },
      { spec: '700 24px "QBS Num"', text: '12860 320' }
    ];
    Promise.all(targets.map(function (t) {
      return df.load(t.spec, t.text).then(function (faces) {
        if (!faces || !faces.length || !df.check(t.spec, t.text)) {
          throw new Error('缺失字体：' + t.spec);
        }
        return t.spec;
      });
    })).then(function () {
      fontReadyRefresh();
    }).catch(function (e) {
      fontLoadError((e && e.message) || '字体加载失败');
      fontReadyRefresh();
    });
    if (typeof df.addEventListener === 'function') df.addEventListener('loadingdone', fontReadyRefresh);
  }
  function boot() {
    watchFonts();
    if (QBS.Ledger) {
      try { QBS.Ledger.load(); }
      catch (e) { console.error('[QBS][ledger]', e); }
    }
    if (QBS.ShopUI && QBS.ShopUI.install) {
      QBS.ShopUI.install({
        rootEl: el('app'), sfx: sfx, broadcast: broadcast,
        onStartMatch: function (o) { start(o); }, onShowMenu: showMenu,
        onBackToCodex: showCodex
      });
    }
    if (QBS.SkillUX && QBS.SkillUX.install) {
      QBS.SkillUX.install({
        game: Main.game, broadcast: broadcast, sfx: sfx, dispatch: dispatch,
        selfSlot: function () { return selfSlot; }
      });
    }
    document.addEventListener('click', function (e) {
      var modal = el('skill-modal');
      if (!modal || !modal.classList.contains('show')) return;
      var t = e.target;
      if ((t && t.closest && t.closest('[data-act="skill-modal-close"]')) || t === modal) {
        if (QBS.Render && QBS.Render.closeSkillModal) QBS.Render.closeSkillModal();
      }
    });
    // 图鉴筛选：赛季/排序/对比 用 change；搜索框在回车/失焦（change）或点清除（search）时生效，避免输入过程中整页重绘丢焦点
    document.addEventListener('change', onCodexFormEvent);
    document.addEventListener('search', onCodexFormEvent);
    if (QBS.UIRouter && QBS.UIRouter.bindSystemBack) {
      QBS.UIRouter.bindSystemBack({
        onEscape: function () {
          var handled = false;
          var modal = el('skill-modal');
          if (modal && modal.classList.contains('show') && QBS.Render && QBS.Render.closeSkillModal) {
            QBS.Render.closeSkillModal(); handled = true;
          }
          if (QBS.SkillUX && QBS.SkillUX.hasFlow && QBS.SkillUX.hasFlow()) {
            QBS.SkillUX.cancelFlow('escape'); handled = true;
          }
          return handled;
        },
        onToast: function (text) { broadcast(text, 1800); },
        onConfirmQuit: function () { toastModal('确认退出游戏'); }
      });
    }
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
    if (q === 'school') showSchool();
    else if (q === 'school-play') showSchool('play', { index: 0 });
    else if (q === 'school-cards') showSchool('cards', { tab: 'basic' });
    else if (q === 'codex') { QBS.Render.ui.codexSeason = 'ALL'; showCodex(); }
    else if (q === 'sg') { QBS.Render.ui.codexSeason = 'SG'; showCodex(); }
    else if (q === 'modes') showModes();
    else if (q === 'select') showSelection('duel', false);
    else if (q === 'duel') start({ mode: 'duel', seed: 7 });
    else if (q === 'identity8') start({ mode: 'identity8', seed: 9 });
    else if (q === 'shop') showEconomy('shop');
    else if (q === 'cosmetics') showEconomy('cosmetics');
    else if (q === 'pack') showEconomy('pack');
    else if (q === 'stats') showEconomy('stats');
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
      // demo 为演示/试玩专用入口，固定人类先手以便验证出牌交互；正常对局仍走身份随机
      game.raw.current = 0; game.raw.phase = 'play'; game.raw.pending = { type: 'play', pid: 0 };
      renderNow();
    } else showMenu();
  }
  function armAudio() {
    var wasArmed = armed;
    if (unlockAudio() && !wasArmed) sfx('ready');
  }

  Main.boot = boot;
  Main.game = function () { return game; };
  Main.start = start;
  Main.restart = restart;
  Main.openSettings = openSettings;
  Main.showMenu = showMenu;
  Main.showModes = showModes;
  Main.showSelection = showSelection;
  Main.showCodex = showCodex;
  Main.showSchool = showSchool;
  Main.showStages = showStages;
  Main.showSkillBrief = showSkillBrief;
  Main.showEconomy = showEconomy;
  Main.settleOnce = settleOnce;
  Main.startTutorialStage = startTutorialStage;
  Main.armAudio = armAudio;
  Main.dispatch = dispatch;
  Main.broadcast = broadcast;
  Main.sfx = sfx;
  QBS.start = start;
  return Main;
});
