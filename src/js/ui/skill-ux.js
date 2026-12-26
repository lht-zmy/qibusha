/*
 * Qibusha v2 - Skill UX layer (E19)
 * ---------------------------------------------------------------------------
 * "技能 = 可交互对象": circular icon bar, long-press detail tip, three-step
 * activation flow (precheck -> broadcast -> parameter collection -> settle),
 * locked/awaken feedback, marker dots and off-screen skill audit log.
 *
 * Engine remains the single authority: this module only consumes
 * state.legalSkills / Core.getLegalSkills and never invents skill effects.
 */
(function (root, factory) {
  var ns = (typeof globalThis !== 'undefined' ? globalThis.QBS : null) || (root && root.QBS) || {};
  if (typeof globalThis !== 'undefined') globalThis.QBS = ns;
  if (root) root.QBS = ns;
  var out = ns.SkillUX = ns.SkillUX || {};
  if (typeof module === 'object' && module.exports) module.exports = out;
  factory(out, ns);
})(typeof globalThis !== 'undefined' ? globalThis : this, function (UX, QBS) {
  'use strict';

  var deps = null;
  var flow = null;
  var tipAnchor = null;
  var tipTimer = null;
  var pressTimer = null;
  var pressStart = null;
  var reasonTimer = null;
  var awakenTimer = null;
  var inquiryQueue = [];
  var activeInquiry = null;
  var inquiryTimer = null;
  var prevMarkers = null;
  var markerRects = {};

  function el(id) { return document.getElementById(id); }
  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }
  function state() { return QBS.Render && QBS.Render.lastState ? QBS.Render.lastState() : null; }
  function game() { return deps && deps.game ? deps.game() : null; }
  function meName(s) {
    if (!s || !s.players || !s.players[s.self]) return '你';
    var p = s.players[s.self];
    return p.heroName || p.name || '你';
  }
  function broadcast(text) { if (deps && deps.broadcast) deps.broadcast(text); }
  function sfx(kind) { if (deps && deps.sfx) deps.sfx(kind); }
  function dispatch(action) { if (deps && deps.dispatch) deps.dispatch(action); }
  function refresh() { if (QBS.Render && QBS.Render.refresh) QBS.Render.refresh(); }

  function logUx(obj) {
    var g = game();
    if (!g || !g.raw) return;
    var rec = Object.assign({ ts: Date.now(), t: g.raw.round || 0 }, obj);
    if (!Array.isArray(g.raw.skillUxLog)) g.raw.skillUxLog = [];
    g.raw.skillUxLog.push(rec);
    if (g.raw.skillUxLog.length > 200) g.raw.skillUxLog.shift();
    // '@ux ' prefix keeps audit entries out of the on-screen battle log (logHtml filters it).
    g.raw.log.push({ t: g.raw.round || 0, text: '@ux ' + JSON.stringify(rec) });
    if (g.raw.log.length > 200) g.raw.log.splice(0, g.raw.log.length - 200);
  }

  UX.install = function (d) {
    deps = d || {};
    if (!el('skill-tip')) {
      var tip = document.createElement('div');
      tip.id = 'skill-tip';
      tip.className = 'skill-tip';
      tip.setAttribute('aria-hidden', 'true');
      document.body.appendChild(tip);
    }
    if (!el('skill-param')) {
      var param = document.createElement('div');
      param.id = 'skill-param';
      param.className = 'skill-param';
      document.body.appendChild(param);
    }
    if (!el('skill-reason')) {
      var reason = document.createElement('div');
      reason.id = 'skill-reason';
      reason.className = 'skill-reason';
      document.body.appendChild(reason);
    }
    if (!el('skill-awaken')) {
      var awaken = document.createElement('div');
      awaken.id = 'skill-awaken';
      awaken.className = 'skill-awaken';
      document.body.appendChild(awaken);
    }
    if (!el('skill-inquiry')) {
      var inquiry = document.createElement('div');
      inquiry.id = 'skill-inquiry';
      inquiry.className = 'skill-inquiry';
      document.body.appendChild(inquiry);
    }
    document.addEventListener('click', function (e) {
      var t = e.target && e.target.closest ? e.target.closest('[data-ux-act]') : null;
      if (!t) return;
      var act = t.getAttribute('data-ux-act');
      if (act === 'param-pick') onParamPick(t);
      else if (act === 'param-confirm') onParamConfirm();
      else if (act === 'param-cancel') cancelFlow('cancel');
      else if (act === 'inquiry-yes') answerInquiry(true);
      else if (act === 'inquiry-no') answerInquiry(false);
    });
  };

  /* ---------- Long-press / hover detail tip (D) ---------- */
  function tipHtml(info) {
    var statusCls = info.available ? 'ok' : 'bad';
    var statusText = info.available ? '可发动' : (info.reason || '不可用');
    var cond = info.condition_text || (info.usable_phase ? '发动阶段：' + info.usable_phase : '');
    return '<div class="skill-tip-head">' + esc(info.name) + '</div>' +
      '<span class="skill-tip-type">' + esc(info.type_label || '') + '</span>' +
      '<div class="skill-tip-body">' + esc(info.description || '') + '</div>' +
      '<div class="skill-tip-cond">' + esc(cond) + '</div>' +
      '<div class="skill-tip-status ' + statusCls + '">' + esc(statusText) + '</div>';
  }
  function findInfo(skillId) {
    var s = state();
    if (!s) return null;
    var list = s.legalSkills || (QBS.Core && QBS.Core.getLegalSkills ? QBS.Core.getLegalSkills(s.self) : []);
    return list.filter(function (x) { return x.skill_id === skillId; })[0] || null;
  }
  UX.openTip = function (anchor, skillId) {
    var info = findInfo(skillId);
    if (!info) return;
    var node = el('skill-tip');
    if (!node) return;
    node.innerHTML = tipHtml(info);
    node.classList.add('show');
    node.setAttribute('aria-hidden', 'false');
    var bar = document.querySelector('.skill-bar');
    if (bar) bar.classList.add('tip-open');
    if (bar && anchor) {
      bar.querySelectorAll('.skill-btn').forEach(function (b) {
        b.classList.toggle('is-tip-target', b === anchor);
      });
    }
    // Default left of icon, flip near edge; clamp vertically above hand zone.
    var r = anchor && anchor.getBoundingClientRect ? anchor.getBoundingClientRect() : null;
    var tipW = node.offsetWidth || 420;
    var tipH = node.offsetHeight || 220;
    var hand = document.querySelector('[data-role="hand"]');
    var handTop = hand ? hand.getBoundingClientRect().top : (innerHeight - 280);
    node.style.maxHeight = Math.max(120, handTop - 8) + 'px';
    node.style.overflowY = 'auto';
    var tipH = node.offsetHeight || 220;
    var left = r ? r.left - tipW - 10 : 16;
    if (left < 8) left = r ? r.right + 10 : 16;
    if (left + tipW > innerWidth - 8) left = Math.max(8, innerWidth - tipW - 8);
    var top = r ? (r.top + r.height / 2 - tipH / 2) : 16;
    var maxTop = Math.max(8, handTop - tipH - 8);
    top = Math.max(8, Math.min(top, maxTop));
    node.style.left = Math.round(left) + 'px';
    node.style.top = Math.round(top) + 'px';
    tipAnchor = anchor;
  };
  UX.closeTip = function () {
    var node = el('skill-tip');
    if (node) { node.classList.remove('show'); node.setAttribute('aria-hidden', 'true'); }
    var bar = document.querySelector('.skill-bar');
    if (bar) {
      bar.classList.remove('tip-open');
      bar.querySelectorAll('.skill-btn').forEach(function (b) { b.classList.remove('is-tip-target'); });
    }
    tipAnchor = null;
  };
  UX.onPointerDown = function (anchor, skillId, e) {
    clearTimeout(pressTimer);
    pressStart = { x: e && e.clientX != null ? e.clientX : 0, y: e && e.clientY != null ? e.clientY : 0 };
    pressTimer = setTimeout(function () { UX.openTip(anchor, skillId); }, 400);
  };
  UX.onPointerMove = function (e) {
    if (!pressStart || !pressTimer) return;
    if (Math.abs(e.clientX - pressStart.x) > 8 || Math.abs(e.clientY - pressStart.y) > 8) {
      clearTimeout(pressTimer); pressTimer = null;
    }
  };
  UX.onPointerUp = function () {
    clearTimeout(pressTimer); pressTimer = null; pressStart = null;
    if (tipAnchor && !flow) setTimeout(UX.closeTip, 60);
  };
  UX.onMouseEnter = function (anchor, skillId) {
    if (window.matchMedia && window.matchMedia('(pointer: coarse)').matches) return;
    clearTimeout(tipTimer);
    tipTimer = setTimeout(function () { UX.openTip(anchor, skillId); }, 300);
  };
  UX.onMouseLeave = function () {
    clearTimeout(tipTimer);
    if (!flow) UX.closeTip();
  };
  UX.showReason = function (text, anchor) {
    var node = el('skill-reason');
    if (!node) return;
    clearTimeout(reasonTimer);
    node.textContent = text || '';
    node.classList.add('show');
    var r = anchor && anchor.getBoundingClientRect ? anchor.getBoundingClientRect() : null;
    var w = node.offsetWidth || 260;
    var left = r ? r.left - w - 10 : 16;
    if (left < 8) left = r ? r.right + 10 : 16;
    if (left + w > innerWidth - 8) left = Math.max(8, innerWidth - w - 8);
    var top = r ? r.top : innerHeight / 2 - 20;
    node.style.left = Math.round(left) + 'px';
    node.style.top = Math.round(Math.max(8, Math.min(top, innerHeight - 48))) + 'px';
    reasonTimer = setTimeout(function () { node.classList.remove('show'); }, 1600);
  };

  /* ---------- Parameter derivation (only from existing spec definitions) ---------- */
  // 选项枚举键 → 中文按钮文案（仅影响展示，回传引擎的仍是规范枚举键）
  var OPTION_LABEL = {
    RESPOND: '响应', DECLINE: '放弃', DRAW2: '摸两张牌', EACH_DRAW1: '各摸一张牌',
    TAKE_HAND: '获得其一张手牌', DISCARD_LOSE_HP: '弃一张手牌，令其失去1点体力',
    PLACE_CLUE: '放置线索', TAKE_AND_PLACE: '取一张牌并放置线索',
    DISCARD2: '弃两张牌', DAMAGE1: '造成1点伤害', DRAW3: '摸三张牌',
    GIVE_2_HAND: '交给你两张手牌', GIVE_1_EQUIP: '交给你一张装备牌',
    CONTEST: '对抗', PASS: '放弃', WOOD: '木材', STONE: '石料',
    HEAL_WOOD2: '回复1点体力（移去2木材）', DRAW_STONE2: '摸两张牌（移去2石料）', FORT_WOOD3_STONE3: '建造要塞',
    SCAN: '扫描', ATTACK: '攻击', HEAL: '治疗', EAGLE: '老鹰', SNAKE: '毒蛇', ELEPHANT: '大象',
    MISSILE: '飞弹', BLAST: '爆裂', TORRENT: '洪流', EXPLOSION: '爆炸',
    DAMAGE2: '造成2点伤害', HEAL2: '回复2点体力', SWEET_DREAM: '美梦', NIGHTMARE: '噩梦',
    TIME: '时间悖论', TECH: '科技悖论', LIFE: '生命悖论', SPACE: '空间悖论', GRAVITY: '重力悖论',
    TRUTH: '真理悖论', MIND: '心灵悖论', GIVE_HAND: '交给你一张手牌', TAKE_DAMAGE: '你对其造成1点伤害',
    HEAVY: '重型', LIGHT: '轻型', WHIRLPOOL: '漩涡', THUNDERSTORM: '雷暴', CONVECTION: '对流',
    BOUNTY: '悬赏', INTEL: '情报', BLOOD_DEBT: '血债', HEAL1: '回复1点体力', DAMAGE_SRC1: '令伤害来源受到1点伤害',
    CONQUEST: '征服', TREASURE: '掠夺', DIST_PLUS: '距离+1', DIST_MINUS: '距离-1'
  };
  function optLabel(o) { return OPTION_LABEL[o] || o; }
  function deriveSteps(info) {
    var spec = (QBS.Core && QBS.Core.Data && QBS.Core.Data.skillById[info.skill_id]) || {};
    var s = state();
    var steps = [];
    var cost = String(spec.cost || '');
    var m = /^(?:discard_hand|play_card_from_hand):(\d+)$/.exec(cost);
    if (m && s) {
      var n = Number(m[1]);
      steps.push({ kind: 'cards', count: n, prompt: '请选择 ' + n + ' 张手牌',
        legal: s.players[s.self].hand.map(function (c) { return c.uid; }) });
    }
    var effs = Array.isArray(spec.effects) ? spec.effects : [];
    // 需要指定目标：效果串里出现 TGT / ALL_OTHER 之类的目标占位，或有显式 TARGET 选项
    var effStr = effs.join(',');
    var needsTarget = effs.some(function (e) { return /^EFF_CHOICE:TARGET/.test(e) || /^EFF_USE_AS:/.test(e); }) ||
      /(^|[:,])TGT([:,]|$)/.test(effStr);
    if (needsTarget) {
      var targets = (info.action && info.action.targets) || [];
      if (targets.length) {
        var tCount = (spec.targets && spec.targets.count) ? Math.max(1, Number(spec.targets.count)) : 1;
        steps.push({ kind: 'target', count: tCount, prompt: '请选择 ' + tCount + ' 名角色', legal: targets });
      }
    }
    var opts = [];
    effs.forEach(function (e) {
      var mm = /^EFF_CHOICE:([^:|]+(?:\|[^:]+)*)$/.exec(e);
      if (mm && mm[1] !== 'TARGET') {
        mm[1].split('|').forEach(function (o) { if (opts.indexOf(o) < 0) opts.push(o); });
      }
    });
    if (cost === 'declare_identity') {
      // 探查真凶：声明目标身份（引擎用中文标签映射到身份键）
      steps.push({ kind: 'options', count: 1, prompt: '声明目标身份', options: ['主公', '忠臣', '反贼', '内奸'] });
    } else if (opts.length) {
      steps.push({ kind: 'options', count: 1, prompt: '选择选项', options: opts });
    }
    return steps;
  }
  function stepSelection(flow) {
    var step = flow.steps[flow.stepIdx];
    if (!step) return { done: true, reason: '' };
    if (step.kind === 'target') return {
      done: flow.selected.targets.length >= step.count,
      reason: '请选择 ' + step.count + ' 名角色'
    };
    if (step.kind === 'cards') return {
      done: flow.selected.cards.length >= step.count,
      reason: '请选择 ' + step.count + ' 张手牌'
    };
    if (step.kind === 'options') return {
      done: flow.selected.option != null,
      reason: '请选择一个选项'
    };
    return { done: true, reason: '' };
  }
  UX.isCollecting = function () { return !!(flow && flow.collecting); };

  function clearMarksOnly() {
    document.querySelectorAll('.param-legal,.param-dim,.param-selected').forEach(function (n) {
      n.classList.remove('param-legal', 'param-dim', 'param-selected');
    });
  }
  function clearHighlights() {
    clearMarksOnly();
    var p = el('skill-param');
    if (p) { p.classList.remove('show'); p.innerHTML = ''; }
    var bar = document.querySelector('.skill-bar');
    if (bar) bar.classList.remove('is-collecting');
  }
  function highlightStep(f) {
    clearMarksOnly();
    var step = f.steps[f.stepIdx];
    if (!step) return;
    var s = state();
    if (!s) return;
    if (step.kind === 'target' || step.kind === 'options') {
      var legal = {};
      (step.legal || []).forEach(function (pid) { legal[String(pid)] = 1; });
      document.querySelectorAll('.seat').forEach(function (n) {
        var pid = n.getAttribute('data-pid');
        if (legal[pid]) n.classList.add('param-legal');
        else if (pid !== String(s.self)) n.classList.add('param-dim');
      });
    }
    if (step.kind === 'cards') {
      var legalUid = {};
      (step.legal || []).forEach(function (u) { legalUid[String(u)] = 1; });
      document.querySelectorAll('.hand-card').forEach(function (n) {
        n.classList.toggle('param-legal', !!legalUid[n.getAttribute('data-uid')]);
      });
    }
    f.selected.targets.forEach(function (pid) {
      var n = document.querySelector('.seat[data-pid="' + pid + '"]');
      if (n) n.classList.add('param-selected');
    });
    f.selected.cards.forEach(function (uid) {
      var n = document.querySelector('.hand-card[data-uid="' + uid + '"]');
      if (n) n.classList.add('param-selected');
    });
  }
  function renderParamBar(f) {
    var node = el('skill-param');
    if (!node) return;
    var step = f.steps[f.stepIdx];
    var check = stepSelection(f);
    var isConfirm = !!f.confirm;
    var prompt = isConfirm
      ? ('确认发动【' + f.info.name + '】' +
         (f.selected.targets.length ? ' · 目标 ' + f.selected.targets.length + ' 名' : '') +
         (f.selected.cards.length ? ' · 弃牌 ' + f.selected.cards.length + ' 张' : '') +
         (f.selected.option ? ' · ' + optLabel(f.selected.option) : ''))
      : (step ? step.prompt : '');
    var optsHtml = '';
    if (!isConfirm && step && step.kind === 'options') {
      optsHtml = '<div class="skill-param-opts">' + (step.options || []).map(function (o) {
        return '<button type="button" class="skill-param-opt' + (f.selected.option === o ? ' selected' : '') +
          '" data-ux-act="param-pick" data-opt="' + esc(o) + '">' + esc(optLabel(o)) + '</button>';
      }).join('') + '</div>';
    }
    var stepTag = isConfirm ? ('确认 · ' + f.steps.length + '/' + f.steps.length) :
      ((f.stepIdx + 1) + '/' + f.steps.length);
    node.innerHTML =
      '<div class="skill-param-copy">【' + esc(f.info && f.info.name || '') + '】' + esc(prompt) + '</div>' +
      '<span class="skill-param-step">' + esc(stepTag) + '</span>' +
      optsHtml +
      '<div class="skill-param-actions">' +
        '<button type="button" class="skill-param-btn yes' + (isConfirm || check.done ? '' : ' disabled') +
          '" data-ux-act="param-confirm"' +
          (check.done || isConfirm ? '' : ' data-reason="' + esc(check.reason) + '"') + '>' +
          (isConfirm ? '发动' : '下一步') + '</button>' +
        '<button type="button" class="skill-param-btn no" data-ux-act="param-cancel">取消</button>' +
      '</div>';
    node.classList.add('show');
    highlightStep(f);
  }
  function onParamPick(btn) {
    if (!flow || !flow.collecting) return;
    var opt = btn.getAttribute('data-opt');
    flow.selected.option = opt;
    renderParamBar(flow);
    advanceIfReady();
  }
  function onParamConfirm() {
    if (!flow || !flow.collecting) return;
    var check = stepSelection(flow);
    if (flow.confirm) { settleFlow(flow); return; }
    if (!check.done) { UX.showReason(check.reason, el('skill-param')); return; }
    advanceIfReady();
  }
  function advanceIfReady() {
    if (!flow || !flow.collecting) return;
    if (flow.confirm) return;
    var check = stepSelection(flow);
    if (!check.done) return;
    if (flow.stepIdx + 1 < flow.steps.length) {
      flow.stepIdx++;
      renderParamBar(flow);
      return;
    }
    if (flow.steps.length > 1 && !flow.confirm) {
      flow.confirm = true;
      renderParamBar(flow);
    } else settleFlow(flow);
  }
  function cancelFlow(reason) {
    if (!flow) return;
    var f = flow;
    var elapsed = Date.now() - f.startAt;
    clearHighlights();
    if (f.btn) f.btn.classList.remove('is-resolving', 'is-rebound');
    UX.closeTip();
    flow = null;
    broadcast('已取消【' + f.info.name + '】');
    logUx({ action: 'cancel', skill_id: f.info.skill_id, actor: f.info.pid,
      targets: f.selected.targets, cards: f.selected.cards, option: f.selected.option,
      completed: false, reason: reason || 'cancel', elapsed_ms: elapsed });
  }
  function animIcon(btn) {
    if (!btn) return;
    btn.classList.remove('is-resolving');
    btn.classList.add('is-rebound');
    var halo = document.createElement('i');
    halo.className = 'skill-halo';
    btn.appendChild(halo);
    setTimeout(function () { btn.classList.remove('is-rebound'); }, 160);
    setTimeout(function () { if (halo.parentNode) halo.parentNode.removeChild(halo); }, 420);
  }
  function flashSeat(pid) {
    var n = document.querySelector('.seat[data-pid="' + pid + '"] .seat-avatar');
    if (!n) return;
    n.classList.remove('skill-affected');
    void n.offsetWidth;
    n.classList.add('skill-affected');
    setTimeout(function () { n.classList.remove('skill-affected'); }, 220);
  }
  UX.flashSeat = flashSeat;
  function settleFlow(f) {
    var elapsed = Date.now() - f.startAt;
    clearHighlights();
    flow = null;
    UX.closeTip();
    animIcon(f.btn);
    var action = {
      type: 'skill', pid: f.info.pid, skillId: f.info.skill_id,
      cardUid: f.info.action ? f.info.action.cardUid : null,
      targets: f.selected.targets.length ? f.selected.targets.slice() : (f.info.action ? f.info.action.targets : []),
      choose: { targets: f.selected.targets.slice(), cards: f.selected.cards.slice(), option: f.selected.option }
    };
    logUx({ action: 'settle', skill_id: f.info.skill_id, actor: f.info.pid,
      targets: action.targets, cards: f.selected.cards, option: f.selected.option,
      completed: true, elapsed_ms: elapsed });
    action.targets.forEach(flashSeat);
    dispatch(action);
  }
  UX.onSkillClick = function (btn, s) {
    if (!btn) return false;
    var sid = btn.getAttribute('data-skill-id');
    if (!sid) return false;
    var g = game();
    var list = (g && g.getLegalSkills) ? g.getLegalSkills(s ? s.self : (deps.selfSlot || 0)) :
      ((s && s.legalSkills) || []);
    var info = list.filter(function (x) { return x.skill_id === sid; })[0];
    if (!info) { UX.showReason('技能不可用', btn); return true; }
    UX.closeTip();
    if (flow && flow.collecting) cancelFlow('interrupted');
    if (!info.available) {
      UX.showReason(info.reason || '当前不可发动', btn);
      logUx({ action: 'deny', skill_id: sid, actor: info.pid == null ? (s && s.self) : info.pid,
        reason: info.reason || '当前不可发动', completed: false, elapsed_ms: 0 });
      return true;
    }
    if (info.type === 'LIMITED' && info.remaining_times === 0) {
      UX.showReason('【' + info.name + '】本局已使用', btn);
      return true;
    }
    flow = {
      info: Object.assign({ pid: s ? s.self : (deps.selfSlot || 0) }, info),
      steps: deriveSteps(info), stepIdx: 0,
      selected: { targets: [], cards: [], option: null },
      startAt: Date.now(), collecting: false, confirm: false, btn: btn
    };
    var firstHint = flow.steps.length ? (' · ' + flow.steps[0].prompt) : '';
    broadcast(meName(s) + ' 发动了技能【' + info.name + '】' + firstHint, 2600);
    sfx('skill');
    btn.classList.add('is-resolving');
    var bar = document.querySelector('.skill-bar');
    if (bar) bar.classList.add('is-collecting');
    logUx({ action: 'start', skill_id: sid, actor: s ? s.self : (deps.selfSlot || 0),
      params: flow.steps.map(function (x) { return x.kind + ':' + x.count; }), completed: false, elapsed_ms: 0 });
    if (!flow.steps.length) {
      setTimeout(function () { if (flow) settleFlow(flow); }, 120);
    } else {
      flow.collecting = true;
      renderParamBar(flow);
    }
    return true;
  };
  UX.onParamPickCard = function (uid) {
    if (!flow || !flow.collecting) return false;
    var step = flow.steps[flow.stepIdx];
    if (!step || step.kind !== 'cards') return false;
    if ((step.legal || []).indexOf(uid) < 0) return false;
    var idx = flow.selected.cards.indexOf(uid);
    if (idx >= 0) flow.selected.cards.splice(idx, 1);
    else if (flow.selected.cards.length < step.count) flow.selected.cards.push(uid);
    renderParamBar(flow);
    advanceIfReady();
    return true;
  };
  UX.onParamPickSeat = function (pid) {
    if (!flow || !flow.collecting) return false;
    var step = flow.steps[flow.stepIdx];
    if (!step) return false;
    if (step.kind === 'target') {
      if ((step.legal || []).indexOf(pid) < 0) return false;
      var idx = flow.selected.targets.indexOf(pid);
      if (idx >= 0) flow.selected.targets.splice(idx, 1);
      else if (flow.selected.targets.length < step.count) flow.selected.targets.push(pid);
      renderParamBar(flow);
      advanceIfReady();
      return true;
    }
    if (step.kind === 'options') {
      flow.selected.option = step.options && step.options[0] || null;
      renderParamBar(flow);
      return true;
    }
    return false;
  };

  /* ---------- Shared single inquiry queue (jade skill variant) ---------- */
  UX.awakenTip = function (text) {
    var node = el('skill-awaken');
    if (!node) return;
    clearTimeout(awakenTimer);
    node.textContent = text;
    node.classList.add('show');
    awakenTimer = setTimeout(function () { node.classList.remove('show'); }, 1500);
  };
  UX.cancelFlow = cancelFlow;
  UX.hasFlow = function () { return !!flow; };
  UX.enqueueInquiry = function (item) {
    inquiryQueue.push(item);
    pumpInquiry();
  };
  function pumpInquiry() {
    var node = el('skill-inquiry');
    if (!node) return;
    // Global mutual exclusion: card response bar always has priority.
    // Exclude our own .qbs-skill-inquiry bar (it reuses .qbs-resp-bar styling).
    var cardBar = document.querySelector('.qbs-resp-bar:not(.qbs-skill-inquiry)');
    if (flow || cardBar) {
      node.classList.remove('show');
      return;
    }
    if (activeInquiry) {
      node.classList.add('show');
      return;
    }
    activeInquiry = inquiryQueue.shift() || null;
    clearTimeout(inquiryTimer);
    if (!activeInquiry) { node.classList.remove('show'); return; }
    var item = activeInquiry;
    node.innerHTML = '<div class="qbs-resp-bar qbs-skill-inquiry" style="--qbs-resp-ms:' +
      (item.timeoutMs || 12000) + 'ms">' +
      '<div class="qbs-resp-copy">是否发动【' + esc(item.name) + '】？' +
      (item.effect_hint ? '（' + esc(item.effect_hint) + '）' : '') + '</div>' +
      '<div class="qbs-resp-actions">' +
      '<button type="button" class="qbs-resp-btn yes" data-ux-act="inquiry-yes">确定</button>' +
      '<button type="button" class="qbs-resp-btn no" data-ux-act="inquiry-no">取消</button>' +
      '</div><div class="qbs-resp-progress"><i></i></div></div>';
    node.classList.add('show');
    inquiryTimer = setTimeout(function () { answerInquiry(false, true); }, item.timeoutMs || 12000);
  }
  function answerInquiry(yes, timeout) {
    if (!activeInquiry) return;
    var item = activeInquiry;
    activeInquiry = null;
    var node = el('skill-inquiry');
    if (node) node.classList.remove('show');
    logUx({ action: timeout ? 'inquiry-timeout' : (yes ? 'inquiry-yes' : 'inquiry-no'),
      skill_id: item.skill_id, actor: item.pid, completed: !!yes });
    if (item.onDone) item.onDone(yes);
    pumpInquiry();
  }

  /* ---------- Sync (marker expiry, tip status, inquiry pump) ---------- */
  function fadeMarkerDot(key) {
    var rect = markerRects[key];
    if (!rect) return;
    var ghost = document.createElement('span');
    ghost.className = 'skill-marker-dot is-expiring';
    ghost.style.position = 'fixed';
    ghost.style.left = rect.left + 'px';
    ghost.style.top = rect.top + 'px';
    ghost.style.width = rect.width + 'px';
    ghost.style.height = rect.height + 'px';
    ghost.style.pointerEvents = 'none';
    ghost.style.zIndex = '999';
    document.body.appendChild(ghost);
    setTimeout(function () { if (ghost.parentNode) ghost.parentNode.removeChild(ghost); }, 320);
  }
  UX.sync = function (s, selfSlot) {
    if (!s) return;
    if (deps) deps.selfSlot = selfSlot;
    var me = s.players && s.players[s.self];
    var marks = me ? (me.markers || {}) : {};
    var dots = document.querySelectorAll('.skill-marker-dot');
    var nextRects = {};
    Object.keys(marks).forEach(function (k) {
      for (var i = 0; i < dots.length; i++) {
        if (dots[i].getAttribute('data-marker') === k) {
          nextRects[k] = dots[i].getBoundingClientRect();
          break;
        }
      }
    });
    if (prevMarkers) {
      Object.keys(prevMarkers).forEach(function (k) {
        if (marks[k] === undefined) {
          fadeMarkerDot(k);
          broadcast('【' + k + '】已消失');
          logUx({ action: 'marker-expire', marker: k, actor: selfSlot });
        }
      });
    }
    prevMarkers = Object.assign({}, marks);
    markerRects = nextRects;
    pumpInquiry();
    if (tipAnchor) {
      var sid = tipAnchor.getAttribute('data-skill-id');
      if (sid) {
        var info = findInfo(sid);
        if (info) {
          var node = el('skill-tip');
          if (node) node.innerHTML = tipHtml(info);
        }
      }
    }
    if (flow && (s.gameOver || (s.pending && s.pending.pid === selfSlot && s.pending.type !== 'play'))) {
      cancelFlow('phase-changed');
    }
  };
  UX.reset = function () {
    clearHighlights();
    UX.closeTip();
    flow = null;
    activeInquiry = null;
    inquiryQueue = [];
    prevMarkers = null;
    markerRects = {};
    clearTimeout(inquiryTimer); clearTimeout(reasonTimer); clearTimeout(awakenTimer);
    var node = el('skill-inquiry'); if (node) node.classList.remove('show');
    var aw = el('skill-awaken'); if (aw) aw.classList.remove('show');
    var rs = el('skill-reason'); if (rs) rs.classList.remove('show');
  };
  return UX;
});
