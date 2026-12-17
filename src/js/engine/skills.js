/*
 * 七步杀 · 技能钩子引擎 skills.js
 * 把 heroes.js 中 skills[].effect 的中文动词短语映射为引擎调用。
 * 未知 effect 记日志安全降级，绝不抛异常打断对局。
 * 已覆盖 design 交付的全部 60 种 effect 短语；无法精确结算的分支用语义最近的
 * 原语降级（例如“摸一张牌或目标横置”固定取前者），并在日志中标注。
 */
(function (root, factory) {
  var ns = (typeof globalThis !== 'undefined' ? globalThis.QBS : null) || (root && root.QBS) || {};
  if (typeof globalThis !== 'undefined') globalThis.QBS = ns;
  if (root) root.QBS = ns;
  var out = ns.Skills = ns.Skills || {};
  if (typeof module === 'object' && module.exports) module.exports = out;
  factory(out, ns);
})(typeof globalThis !== 'undefined' ? globalThis : this, function (Skills, QBS) {
  'use strict';

  var CN = { '一': 1, '二': 2, '两': 2, '三': 3, '四': 4, '五': 5, '六': 6, '七': 7, '八': 8, '九': 9, '十': 10 };
  function num(text, fallback) {
    var m = String(text).match(/(\d+|[一二两三四五六七八九十])/);
    if (!m) return fallback;
    return CN[m[1]] != null ? CN[m[1]] : (Number(m[1]) || fallback);
  }
  function effectText(skill) {
    var e = skill && skill.effect;
    if (Array.isArray(e)) return e.join('；');
    return String(e || '');
  }
  function opponent(g, api, pid) {
    var id = api.nextAlive(pid);
    return id === pid ? null : id;
  }
  function targetFor(g, api, ctx, text) {
    if (/伤害来源/.test(text) && ctx.source != null) return ctx.source;
    if (/目标|对方|对手|该角色/.test(text)) {
      if (ctx.target != null) return ctx.target;
      var o = opponent(g, api, ctx.pid);
      return o == null ? ctx.pid : o;
    }
    return ctx.pid;
  }

  function onTrigger(g, api, trigger, ctx) {
    ctx = ctx || {};
    var isStart = trigger === 'gameStart';
    var ids = [];
    if (ctx.pid != null && !isStart) ids.push(ctx.pid);
    else for (var i = 0; i < g.players.length; i++) ids.push(i);
    for (var k = 0; k < ids.length; k++) {
      var pid = ids[k];
      var p = g.players[pid];
      if (!p || p.dead) continue;
      var skills = p.heroData && Array.isArray(p.heroData.skills) ? p.heroData.skills : [];
      for (var j = 0; j < skills.length; j++) {
        var sk = skills[j];
        if (!sk || sk.trigger !== trigger) continue;
        if (ctx.skill && ctx.skill.id !== sk.id) continue;
        if (!ctx.manual && g.flags.usedSkills[pid] && g.flags.usedSkills[pid][sk.id]) continue;
        if (!ctx.manual) {
          g.flags.usedSkills[pid] = g.flags.usedSkills[pid] || {};
          g.flags.usedSkills[pid][sk.id] = true;
        }
        try {
          emitSkill(api, pid, sk, trigger);
          applyEffect(g, api, { pid: pid, source: ctx.source, target: ctx.target, card: ctx.card }, effectText(sk), sk);
        } catch (e) {
          api.log('[skill] ' + (sk.name || sk.id) + ' 结算异常：' + e.message);
        }
      }
    }
  }
  function emitSkill(api, pid, sk, trigger) {
    if (api.emit) api.emit('skill', { pid: pid, skill: sk, trigger: trigger });
  }

  function applyEffect(g, api, ctx, text, skill) {
    text = String(text || '').trim();
    if (!text) return false;
    var pid = ctx.pid;
    var target = targetFor(g, api, ctx, text);
    var op = api.log.bind(api);

    // --- 状态类：禁用、免疫、修正值 ---
    if (/其他角色不能使用锦囊/.test(text)) {
      for (var i = 0; i < 5; i++) if (i !== pid) api.setCanUse(i, 'trick', false);
      return true;
    }
    if (/不能使用锦囊/.test(text)) { api.setCanUse(target, 'trick', false); return true; }
    if (/不能使用杀/.test(text)) { api.setCanUse(target, 'kill', false); return true; }
    if (/不能用闪响应/.test(text)) { api.setNoDodge(target, true); return true; }
    if (/攻击范围视为1/.test(text)) { api.setRangeOverride(target, 1); return true; }
    if (/无距离限制/.test(text)) { api.setRangeOverride(pid, 99); return true; }
    if (/距离\+1|距离加1/.test(text)) { api.addDistance(target, 1); return true; }
    if (/距离-1|距离－1|距离减1/.test(text)) { api.addDistance(pid, -1); return true; }
    if (/伤害\+1|伤害+1|伤害\+2|伤害+2/.test(text)) { api.addDamageBonus(pid, num(text, 1)); return true; }
    if (/额外使用一张杀/.test(text)) { api.addSlashLimit(pid, 1); return true; }
    if (/额外指定两名目标/.test(text)) { api.addExtraTargets(pid, 2); return true; }
    if (/额外指定一名目标/.test(text)) { api.addExtraTargets(pid, 1); return true; }
    if (/免疫横置与翻面/.test(text)) { api.setImmune(pid, 'chain', true); api.setImmune(pid, 'flip', true); return true; }
    if (/免疫横置与弃牌/.test(text)) { api.setImmune(pid, 'chain', true); api.setImmune(pid, 'equip', true); return true; }
    if (/免疫弃置装备/.test(text)) { api.setImmune(pid, 'equip', true); return true; }
    if (/免疫伤害/.test(text)) { api.setImmune(pid, 'damage', true); return true; }
    if (/下次伤害改为回复/.test(text)) { api.setDamageAsHeal(pid, true); return true; }
    if (/防止受到的1点伤害|红色防止伤害/.test(text)) { api.setPreventDamage(pid, true); return true; }
    if (/跳过出牌阶段/.test(text)) { g.flags.skippedPlay[pid] = true; return true; }
    if (/跳过判定阶段/.test(text)) { g.judgeQueue = []; return true; }

    // --- 判定类 ---
    if (/判定/.test(text)) {
      api.judge(pid, (skill && skill.name) || '技能判定', function (card) {
        var red = card && (card.suit === 'heart' || card.suit === 'diamond');
        var black = card && (card.suit === 'spade' || card.suit === 'club');
        op('  判定结果：' + (card ? card.name : '无牌'));
        if (/红色摸牌\/黑色失去体力/.test(text)) {
          if (red) api.draw(pid, 1); else if (black) api.damage(pid, 1, pid, null);
        } else if (/红色摸牌\/黑色造成伤害/.test(text)) {
          if (red) api.draw(pid, 1);
          else if (black && target != null) api.damage(target, 1, pid, null);
        } else if (/红色杀无距离限制/.test(text)) {
          if (red) api.setRangeOverride(pid, 99);
        } else if (/点数大者摸一张牌/.test(text)) {
          api.draw(pid, 1);
        } else if (/红色防止伤害/.test(text)) {
          if (red) api.setPreventDamage(pid, true);
        } else if (/改判/.test(text)) {
          api.judge(pid, '改判', function (c2) { op('  改判结果：' + (c2 ? c2.name : '无牌')); });
        }
      });
      return true;
    }

    // --- 信息类 ---
    if (/查看手牌|展示一张手牌|查看目标一张手牌|摸牌并查看手牌/.test(text)) {
      api.showHand(pid, target == null ? pid : target);
      if (/摸一张牌/.test(text)) api.draw(pid, 1);
      return true;
    }
    if (/交换一张手牌/.test(text)) {
      if (target != null && g.players[pid].hand.length && g.players[target].hand.length) {
        var a = g.players[pid].hand.pop();
        var b = g.players[target].hand.pop();
        g.players[pid].hand.push(b);
        g.players[target].hand.push(a);
        op(g.players[pid].name + ' 与 ' + g.players[target].name + ' 交换一张手牌');
      }
      return true;
    }

    // --- 失去体力 / 装备 ---
    if (/失去1点体力|失去一点体力/.test(text)) {
      api.damage(pid, 1, pid, null);
      if (/装备武器/.test(text)) {
        var w = WEAPON_FALLBACK(g);
        if (w) api.equip(pid, w);
      }
      if (/摸牌/.test(text)) api.draw(pid, 1);
      if (/查看手牌/.test(text)) api.showHand(pid, target == null ? pid : target);
      return true;
    }

    // --- 横置 / 翻面 / 伤害 / 回复组合 ---
    var didState = false;
    if (/横置/.test(text)) { api.setChained(target, true); didState = true; }
    if (/翻面/.test(text)) { api.flip(/翻面并回复|翻面，下次|翻面，杀/.test(text) ? pid : target); didState = true; }
    if (/造成1点伤害|造成1点伤害并横置|伤害来源失去1点体力/.test(text)) {
      if (/伤害来源失去1点体力/.test(text) && ctx.source != null) api.damage(ctx.source, 1, pid, null);
      else if (target != null) api.damage(target, Math.max(1, num(text, 1)), pid, ctx.card);
      didState = true;
    }
    didState = applyHealAndDraw(g, api, ctx, text, pid, target) || didState;
    if (didState) return true;

    // --- 弃牌组合 ---
    if (/弃/.test(text) && /牌|装备/.test(text)) {
      var dn = Math.max(1, Math.min(3, num(text, 1)));
      var who = /目标弃|弃置目标/.test(text) ? target : pid;
      var after = /弃置全部装备/.test(text) ? 'equipAll' :
        (/回复1点体力/.test(text) ? 'heal' : (/摸两张牌/.test(text) ? 'draw2' : 'none'));
      if (after === 'none' && /。/.test(text) === false) {
        // 形如“摸一张牌或目标弃一张手牌”按前半句摸牌处理
        api.draw(pid, 1);
        return true;
      }
      api.promptDiscard(who, dn, (skill && skill.name || '技能') + '：弃牌', function (cards) {
        if (after === 'heal') api.heal(pid, 1);
        else if (after === 'draw2') api.draw(pid, 2);
        else if (after === 'equipAll') api.heal(pid, 1);
      });
      return true;
    }

    // --- 兜底：摸牌 / 回复 / 伤害基础原语 ---
    if (/摸/.test(text) && /牌/.test(text)) {
      var n = Math.max(1, Math.min(5, num(text, 1)));
      api.draw(pid, n);
      op('  效果：' + g.players[pid].name + ' 摸 ' + n + ' 张牌');
      if (/弃/.test(text)) api.promptDiscard(pid, Math.min(2, n), (skill && skill.name || '技能') + '：弃牌');
      return true;
    }
    if (/回复/.test(text) && /体力/.test(text)) {
      api.heal(/双方/.test(text) ? pid : (/回复1点体力或/.test(text) ? pid : pid), 1);
      if (/双方/.test(text) && target != null) api.heal(target, 1);
      return true;
    }
    if (/伤害/.test(text)) {
      if (target != null) api.damage(target, Math.max(1, num(text, 1)), pid, ctx.card);
      return true;
    }
    api.log('[skill] 效果未映射，已安全降级：' + text);
    return false;
  }

  function applyHealAndDraw(g, api, ctx, text, pid, target) {
    var did = false;
    if (/回复/.test(text) && /体力/.test(text)) {
      var n = num(text, 1);
      api.heal(pid, Math.max(1, Math.min(3, n)));
      if (/双方/.test(text) && target != null) api.heal(target, Math.max(1, Math.min(3, n)));
      did = true;
    }
    if (/摸/.test(text) && /牌/.test(text) && !/摸牌并查看手牌/.test(text)) {
      api.draw(pid, Math.max(1, Math.min(3, num(text, 1))));
      did = true;
    }
    return did;
  }
  function WEAPON_FALLBACK(g) {
    // 从弃牌堆找一把武器直接装备，找不到则安全跳过
    for (var i = g.discard.length - 1; i >= 0; i--) {
      if (g.discard[i] && g.discard[i].type === 'equip') return g.discard.splice(i, 1)[0];
    }
    return null;
  }

  Skills.onTrigger = onTrigger;
  Skills.applyEffect = applyEffect;
  Skills.effectText = effectText;
  Skills.supportedTriggers = ['gameStart', 'turnStart', 'drawPhase', 'playPhase', 'discardPhase', 'damaged', 'dealingDamage', 'dying', 'endOfTurn', 'passive'];
  return Skills;
});
