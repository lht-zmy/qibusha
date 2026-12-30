/*
 * Qibusha v2 - Card Pipeline & Resolution
 * ---------------------------------------------------------------------------
 * Logic layer is strictly English IDs. All Chinese display strings come from
 * lang-zh.json via Core.Data.cardView().
 *
 * Five-stage pipeline (spec 4.1):
 *   DECLARE -> SELECT_TARGET -> BECOME_TARGET (armor interception) ->
 *   TARGET_RESPONSE -> EFFECT/CANCEL
 *
 * Response chain is strictly LIFO via core's resolution stack (spec 4.2).
 * use() and play() are separated: play() never fires BEFORE/AFTER_USE_CARD
 * and never increments skill "on_card_used" listeners (spec 4.3).
 */
(function (root, factory) {
  var ns = (typeof globalThis !== 'undefined' ? globalThis.QBS : null) || (root && root.QBS) || {};
  if (typeof globalThis !== 'undefined') globalThis.QBS = ns;
  if (root) root.QBS = ns;
  var out = ns.Cards = ns.Cards || {};
  if (typeof module === 'object' && module.exports) module.exports = out;
  factory(out, ns);
})(typeof globalThis !== 'undefined' ? globalThis : this, function (Cards, QBS) {
  'use strict';

  var Core = null;
  var TIMING = null;
  function bindCore(core) { Core = core; TIMING = core.TIMING; }
  Cards.bindCore = bindCore;

  function def(card) { return QBS.Core && QBS.Core.Data ? QBS.Core.Data.defOf(card) : (Core && Core.Data.defOf(card)); }
  function alive(g, pid) { return !!g.players[pid] && !g.players[pid].dead; }
  function hasTag(d, tag) { return !!(d && d.tags && d.tags.indexOf(tag) >= 0); }
  function isStrike(d) { return !!(d && (d.sub_type === 'strike' || d.tags.indexOf('strike') >= 0)); }
  function isPendant(d) { return !!(d && d.effect_id === 'EFF_NEGATE_TRICK'); }
  function isRed(card) { return card && card.color === 'red'; }
  function isBlack(card) { return card && card.color === 'black'; }
  function handOf(g, pid) { return g.players[pid] ? g.players[pid].hand : []; }
  function hasKeyInHand(g, pid, key) {
    return handOf(g, pid).some(function (c) { var d = def(c); return d && d.key === key; });
  }
  function findInHand(g, pid, fn) {
    var h = handOf(g, pid);
    for (var i = 0; i < h.length; i++) if (fn(h[i], def(h[i]))) return h[i];
    return null;
  }
  function removeHand(g, api, pid, card) {
    var c = api.removeHandCard(pid, card.card_id);
    if (c) g.discard.push(c);
    return c;
  }
  function pickOne(arr, api) {
    if (!arr.length) return null;
    return arr[Math.floor(api.rng() * arr.length)];
  }
  function weaponTag(g, pid, tag) {
    var w = g.players[pid].equip.weapon;
    var d = def(w);
    return hasTag(d, tag) ? d : null;
  }
  function armorDef(g, pid) { return def(g.players[pid].equip.armor); }

  // -------------------------------------------------------------------------
  // Armor interception priority table (spec 4.4, exact order, no invention)
  // -------------------------------------------------------------------------
  var ARMOR_RULES = [
    {
      priority: 30, effect_id: 'EFF_ARMOR_HOLY',
      match: function (ctx) {
        var d = ctx.card_def;
        return !!(d && d.sub_type === 'strike' && isBlack(ctx.card));
      }
    },
    {
      priority: 20, effect_id: 'EFF_ARMOR_VINE',
      match: function (ctx) {
        var d = ctx.card_def;
        return !!(d && ((d.sub_type === 'strike' && d.damage_type === 'normal') ||
                        d.effect_id === 'EFF_NIGHTFALL' || d.effect_id === 'EFF_BARRAGE'));
      }
    },
    {
      priority: 20, effect_id: 'EFF_ARMOR_DRAGON',
      match: function (ctx) {
        var d = ctx.card_def;
        return !!(d && ((d.sub_type === 'strike' && d.damage_type === 'normal') ||
                        d.effect_id === 'EFF_NIGHTFALL' || d.effect_id === 'EFF_BARRAGE'));
      }
    }
  ];
  Cards.ARMOR_RULES = ARMOR_RULES;

  function checkArmorIntercept(g, api, target, card, source) {
    var d = def(card);
    if (!d || d.category !== 'basic' && d.category !== 'trick') return null;
    // Sniper weapon ignores armor after target selection (spec 4.4 override).
    if (weaponTag(g, source, 'ignore_armor')) return null;
    if (g.flags.ignoreArmor && g.flags.ignoreArmor[source]) return null;
    var ad = armorDef(g, target);
    if (!ad) return null;
    var ctx = { source: source, target: target, card: card, card_def: d, armor: ad,
                intercept: false, reason: null };
    for (var i = 0; i < ARMOR_RULES.length; i++) {
      var rule = ARMOR_RULES[i];
      if (rule.effect_id !== ad.effect_id) continue;
      if (rule.match(ctx)) {
        ctx.intercept = true;
        ctx.reason = rule.effect_id;
        break;
      }
    }
    if (!ctx.intercept) return null;
    api.ruleLog('ARMOR_INTERCEPT', { src: source, dst: target, by: 'card:' + card.card_id, extra: ctx.reason });
    api.emit('armor', { pid: target, source: source, card: api.cardView(card), armor: api.cardView(g.players[target].equip.armor) });
    return ctx;
  }
  Cards.checkArmorIntercept = checkArmorIntercept;

  // -------------------------------------------------------------------------
  // Targeting & legality
  // -------------------------------------------------------------------------
  function targetsFor(g, api, pid, card) {
    var d = def(card);
    if (!d) return [];
    var others = [];
    for (var i = 0; i < g.players.length; i++) if (i !== pid && alive(g, i)) others.push(i);
    switch (d.targeting) {
      case 'self': return [pid];
      case 'none': case 'response': return [];
      case 'all': return g.players.filter(function (p) { return !p.dead; }).map(function (p) { return p.id; });
      case 'all_other': return others.slice();
      case 'single_enemy_in_range':
        return others.filter(function (id) {
          return api.distance(pid, id) <= api.attackRange(pid) ||
            !!((g.flags.permIgnoreDistance && g.flags.permIgnoreDistance[pid]) ||
               (g.flags.ignoreDistance && g.flags.ignoreDistance[pid]));
        });
      case 'single_nearby':
        return others.filter(function (id) { return api.distance(pid, id) <= 1; });
      case 'single_armed_other':
        return others.filter(function (id) { return !!g.players[id].equip.weapon; });
      case 'one_or_two':
        return g.players.filter(function (p) { return !p.dead; }).map(function (p) { return p.id; });
      case 'self_or_next':
        return [pid];
      default: {
        var base = others.slice();
        if (d.effect_id === 'EFF_DISCARD_CARD') {
          // Variable Purge legal targets: hand > 0 or at least one equipment.
          return base.filter(function (id) {
            var tp = g.players[id];
            if (!tp) return false;
            var hasEq = false;
            if (tp.equip) { for (var ek in tp.equip) { if (tp.equip[ek]) { hasEq = true; break; } } }
            return (tp.hand && tp.hand.length > 0) || hasEq;
          });
        }
        return base;
      }
    }
  }
  Cards.targetsFor = targetsFor;

  function strikeLimit(g, api, pid) {
    var w = weaponTag(g, pid, 'unlimited_strike');
    if (w) return Infinity;
    if ((g.flags.permIgnoreStrikeLimit && g.flags.permIgnoreStrikeLimit[pid]) ||
        (g.flags.ignoreStrikeLimit && g.flags.ignoreStrikeLimit[pid])) return Infinity;
    return Math.max(1, Number(g.flags.strikeLimit[pid] || 1));
  }
  function strikeUsed(g, pid) { return Number(g.flags.strikeUsed[pid] || 0); }
  Cards.strikeUsed = strikeUsed;
  Cards.strikeLimit = strikeLimit;

  function canPlay(g, api, pid, card) {
    if (!g.pending || g.pending.type !== 'play' || !alive(g, pid)) return false;
    var d = def(card);
    if (!d) return false;
    var p = g.players[pid];
    if (d.category === 'equip') return true;
    if (g.flags.canUseTrick[pid] === false && d.category === 'trick') return false;
    if (g.flags.canUseStrike[pid] === false && isStrike(d)) return false;
    var banned = g.flags.banUse[pid] || {};
    if (banned[d.key] || banned[d.sub_type] || banned[d.category]) return false;
    if (d.sub_type === 'strike') {
      if (strikeUsed(g, pid) >= strikeLimit(g, api, pid)) return false;
      return targetsFor(g, api, pid, card).length > 0;
    }
    if (d.sub_type === 'heal') return p.hp < p.maxHp;
    if (d.sub_type === 'wine') return !g.flags.wineUsed[pid];
    if (d.sub_type === 'dodge') return false;
    if (isPendant(d)) return false;
    return targetsFor(g, api, pid, card).length > 0;
  }
  Cards.canPlay = canPlay;

  function matchesAllow(card, allow) {
    var d = def(card);
    if (!d) return false;
    if (allow === 'dodge') return d.sub_type === 'dodge';
    if (allow === 'heal') return d.sub_type === 'heal' || d.sub_type === 'wine';
    if (allow === 'pendant') return isPendant(d);
    if (allow === 'strike') return isStrike(d);
    if (allow === 'wine') return d.sub_type === 'wine';
    return false;
  }
  Cards.matchesAllow = matchesAllow;

  // -------------------------------------------------------------------------
  // Response chain: LIFO pendant / negate-trick resolution (spec 4.2)
  // -------------------------------------------------------------------------
  function askPendant(g, api, trick, actor, chain, onComplete) {
    if (g.gameOver) return;
    var n = g.players.length;
    for (var i = 1; i <= n; i++) {
      var id = (actor + i) % n;
      if (chain.asked[id] || !alive(g, id)) continue;
      chain.asked[id] = true;
      if (!hasKeyInHand(g, id, 'pendant')) continue;
      api.pushResp({
        pid: id, allow: 'pendant', prompt: 'response.pendant',
        chainDepth: (chain.depth || 0) + 1,
        sourcePid: actor, sourceCard: api.cardView(trick),
        filter: function (c) { return isPendant(def(c)); },
        onDone: function (c) {
          if (c) {
            // The pendant itself may be negated by a deeper pendant (unlimited nesting).
            var sub = { nullified: false, asked: {}, depth: (chain.depth || 0) + 1 };
            askPendant(g, api, c, id, sub, function () {
              if (!sub.nullified) {
                chain.nullified = !chain.nullified;
                api.ruleLog('PENDANT', { src: id, dst: actor, by: 'card:' + c.card_id,
                                         extra: chain.nullified ? 'nullified' : 'active' });
              } else {
                api.ruleLog('PENDANT_NEGATED', { src: id, dst: actor, by: 'card:' + c.card_id });
              }
              askPendant(g, api, trick, actor, chain, onComplete);
            });
          } else {
            askPendant(g, api, trick, actor, chain, onComplete);
          }
        }
      });
      return;
    }
    onComplete(chain.nullified);
  }

  // -------------------------------------------------------------------------
  // Dodge response (with armor judge_dodge & multi-dodge flags)
  // -------------------------------------------------------------------------
  function effectiveDamageType(g, api, actor, card) {
    var d = def(card);
    var dt = d && d.damage_type !== 'none' ? d.damage_type : 'normal';
    if (dt === 'normal' && weaponTag(g, actor, 'convert_strike_fire')) dt = 'fire';
    return dt;
  }
  function askDodge(g, api, target, source, card, cb) {
    if (!alive(g, target) || g.gameOver) { cb && cb(false); return; }
    if (g.flags.noDodge[target]) {
      api.ruleLog('DODGE_BANNED', { src: source, dst: target, by: 'card:' + card.card_id });
      cb && cb(false);
      return;
    }
    var need = Math.max(1, Number(g.flags.dodgeRequired[target] || 1));
    var ad = armorDef(g, target);
    var canJudgeDodge = !!(ad && ad.tags.indexOf('judge_dodge') >= 0);
    function askOne(left, dodgedSoFar) {
      if (!alive(g, target) || g.gameOver) return;
      if (left <= 0) { cb && cb(true); return; }
      api.pushResp({
        pid: target, allow: 'dodge', prompt: 'response.dodge',
        sourcePid: source, sourceCard: api.cardView(card),
        damageType: effectiveDamageType(g, api, source, card),
        filter: function (c) { return matchesAllow(c, 'dodge'); },
        onDone: function (c) {
          if (c) {
            api.ruleLog('DODGE', { src: target, dst: source, by: 'card:' + c.card_id });
            api.emit('dodge', { pid: target, source: source, card: api.cardView(c) });
            askOne(left - 1, dodgedSoFar + 1);
          } else if (canJudgeDodge) {
            api.judge(target, 'judge_dodge', { cb: function (effective) {
              if (isRed(effective)) {
                api.ruleLog('ARMOR_JUDGE_DODGE', { src: target, dst: source,
                                                   by: 'card:' + (ad ? ad.effect_id : '') });
                api.emit('dodge', { pid: target, source: source, judged: api.cardView(effective) });
                askOne(left - 1, dodgedSoFar + 1);
              } else {
                cb && cb(false);
              }
            }});
          } else {
            cb && cb(false);
          }
        }
      });
    }
    askOne(need, 0);
  }
  Cards.askDodge = askDodge;

  // -------------------------------------------------------------------------
  // Response-time play (spec 4.3): NEVER triggers on_card_used
  // -------------------------------------------------------------------------
  function play(g, api, card, pid, allow) {
    var d = def(card);
    var ctx = { pid: pid, card: card, def: d, allow: allow };
    api.trigger(TIMING.BEFORE_PLAY_CARD, ctx);
    api.ruleLog('PLAY_CARD', { src: pid, by: 'card:' + card.card_id, extra: allow });
    api.emit('playCard', { pid: pid, card: api.cardView(card), allow: allow });
    api.trigger(TIMING.AFTER_PLAY_CARD, ctx);
  }
  Cards.play = play;

  // -------------------------------------------------------------------------
  // Five-stage use pipeline (spec 4.1)
  // -------------------------------------------------------------------------
  function use(g, api, card, actor, targets, action) {
    var d = def(card);
    if (!d) return;
    targets = (targets || []).slice();
    var ctx = { actor: actor, card: card, def: d, targets: targets, cancelled: false,
                extra_targets: [], force_damage: false };

    // Stage 1: DECLARE
    g.flags.playedTurn = g.flags.playedTurn || {};
    g.flags.playedTurn[actor] = Number(g.flags.playedTurn[actor] || 0) + 1;
    api.ruleLog('USE_CARD', { src: actor, by: 'card:' + card.card_id, extra: d.effect_id });
    api.trigger(TIMING.BEFORE_USE_CARD, ctx);
    if (ctx.cancelled) { api.ruleLog('USE_CANCELLED', { src: actor, by: 'card:' + card.card_id }); return; }

    // Stage 2: SELECT_TARGET (validate & dedupe)
    var valid = [];
    for (var i = 0; i < targets.length; i++) {
      var tid = targets[i];
      if (tid == null || tid < 0 || !alive(g, tid)) continue;
      if (valid.indexOf(tid) < 0) valid.push(tid);
    }
    if (!valid.length) {
      var auto = targetsFor(g, api, actor, card);
      if (auto.length && d.targeting !== 'all_other' && d.targeting !== 'all') valid = [auto[0]];
    }
    ctx.targets = valid;

    // Stage 3: BECOME_TARGET (armor interception, before damage)
    var live = [];
    for (var j = 0; j < valid.length; j++) {
      var tid2 = valid[j];
      var tctx = { source: actor, target: tid2, card: card, card_def: d, intercept: false, reason: null };
      api.trigger(TIMING.BECOME_TARGET, tctx);
      if (!tctx.intercept) {
        var inter = checkArmorIntercept(g, api, tid2, card, actor);
        if (inter) tctx.intercept = true;
      }
      if (!tctx.intercept) live.push(tid2);
    }
    ctx.targets = live;
    api.trigger(TIMING.TARGET_CONFIRMED, ctx);
    // 行动展示：主动用牌（含目标列表）单独发事件，供出牌特写与"来源→目标"箭头线使用
    if (api.emit) api.emit('useCard', { pid: actor, card: api.cardView(card), targets: live.slice() });

    // Stage 4 & 5: responses then effect
    if (d.category === 'equip') {
      api.equip(actor, card);
      api.trigger(TIMING.AFTER_USE_CARD, ctx);
      return;
    }
    if (d.category === 'basic') {
      resolveBasic(g, api, card, actor, live, ctx);
      return;
    }
    if (d.sub_type === 'trick_delayed') {
      var dt = live[0];
      if (dt != null && alive(g, dt)) {
        if (g.players[dt].judge.length < Core.JUDGE_CAPACITY) {
          g.players[dt].judge.push(card);
          api.ruleLog('DELAYED_MOUNT', { src: actor, dst: dt, by: 'card:' + card.card_id });
          api.emit('trick', { pid: actor, target: dt, card: api.cardView(card) });
        } else {
          g.discard.push(card);
          api.ruleLog('DELAYED_FULL_DISCARD', { src: actor, dst: dt, by: 'card:' + card.card_id });
        }
      } else {
        g.discard.push(card);
      }
      api.trigger(TIMING.AFTER_USE_CARD, ctx);
      return;
    }
    api.emit('trick', { pid: actor, card: api.cardView(card) });
    askPendant(g, api, card, actor, { nullified: false, asked: {}, depth: 0 }, function (nullified) {
      if (nullified) {
        api.ruleLog('TRICK_NEGATED', { src: actor, by: 'card:' + card.card_id });
        api.emit('trickNegated', { pid: actor, card: api.cardView(card) });
        api.trigger(TIMING.AFTER_USE_CARD, ctx);
        return;
      }
      applyTrick(g, api, card, actor, live, ctx);
      api.trigger(TIMING.AFTER_USE_CARD, ctx);
    });
  }
  Cards.use = use;

  // -------------------------------------------------------------------------
  // 丈八蛇矛（古灵精怪枪）：两张手牌当【开火】使用或打出
  // -------------------------------------------------------------------------
  function synthStrike(g) {
    var base = Core && Core.Data && Core.Data.cardByKey && Core.Data.cardByKey['strike'] || null;
    var d = base || { category: 'basic', sub_type: 'strike', effect_id: 'EFF_STRIKE',
      targeting: 'single_enemy_in_range', damage_type: 'normal', key: 'strike', name_key: 'card.strike' };
    g._synthSeq = g._synthSeq || 0;
    return {
      card_id: '__oddgun_' + g._synthSeq, key: d.key, name_key: d.name_key,
      suit: d.suit, color: d.color, rank: d.rank, rank_label: d.rank_label,
      virtual: true, converted: true
    };
  }
  Cards.synthStrike = synthStrike;

  function handByUid(g, pid, uid, exclude) {
    var h = handOf(g, pid);
    for (var i = 0; i < h.length; i++) if (h[i].card_id === uid && h[i] !== exclude) return h[i];
    return null;
  }

  Cards.convertTwoAsStrike = function (g, api, pid, uids, targets) {
    var p = g.players[pid];
    if (!p || p.dead) return false;
    var wdef = def(p.equip.weapon);
    if (!hasTag(wdef, 'two_cards_as_strike')) return false;
    var u1 = uids && uids[0], u2 = uids && uids[1];
    if (u1 == null || u2 == null) return false;
    // 允许两张物理牌恰好同 card_id（复制牌/同名同点数实例，甚至手牌里是同一对象的两次引用）：
    // 只要手牌里该 card_id 至少出现两次，就能依次弃置两张
    var hNow = handOf(g, pid);
    if (u1 === u2) {
      if (hNow.filter(function (c) { return c.card_id === u1; }).length < 2) return false;
    } else if (!handByUid(g, pid, u1, null) || !handByUid(g, pid, u2, null)) return false;
    var c1 = handByUid(g, pid, u1, null);
    if (!c1) return false;
    removeHand(g, api, pid, c1);
    var c2 = handByUid(g, pid, u2, null);
    if (!c2) return false;
    removeHand(g, api, pid, c2);
    if (api.ruleLog) api.ruleLog('WEAPON_EFFECT', {
      src: pid, by: 'card:' + (p.equip.weapon && p.equip.weapon.card_id), extra: 'two_cards_as_strike'
    });
    var synth = synthStrike(g);
    g._synthSeq = (g._synthSeq || 0) + 1;
    use(g, api, synth, pid, targets || [], {});
    return true;
  };

  // -------------------------------------------------------------------------
  // Basic cards
  // -------------------------------------------------------------------------
  function resolveBasic(g, api, card, actor, targets, ctx) {
    var d = def(card);
    var t = targets[0];
    if (d.sub_type === 'strike') {
      g.flags.strikeUsed[actor] = strikeUsed(g, actor) + 1; // category strike counter (spec 2.3)
      if (t == null || !alive(g, t)) return;
      var dmgType = effectiveDamageType(g, api, actor, card);
      var bonus = (g.flags.wineUsed[actor] ? 1 : 0) + api.takeDamageBonus(actor);
      g.flags.wineUsed[actor] = false;
      if (weaponTag(g, actor, 'empty_hand_bonus') && !g.players[t].hand.length) bonus += 1;
      var applyHit = function (extra) {
        var amount = 1 + bonus + (extra || 0);
        // 寒冰剑（双管猎枪）：造成伤害时可防止之，改为弃置该角色两张牌（先手牌后装备）
        var shotgun = weaponTag(g, actor, 'prevent_damage_discard_two');
        if (shotgun && alive(g, t)) {
          var disc = 0;
          while (disc < 2) {
            var hc = g.players[t].hand[0];
            if (hc) { api.discardFromHand(t, hc.card_id); disc++; continue; }
            var eslot = null;
            for (var ek in g.players[t].equip) { if (g.players[t].equip[ek]) { eslot = ek; break; } }
            if (eslot) {
              var eqc = g.players[t].equip[eslot];
              g.players[t].equip[eslot] = null;
              g.discard.push(eqc);
              if (api.invalidateDistance) api.invalidateDistance();
              disc++; continue;
            }
            break;
          }
          api.ruleLog('WEAPON_EFFECT', { src: actor, dst: t, by: 'card:' + card.card_id, extra: 'prevent_damage_discard_two' });
        } else {
          api.damage(t, amount, actor, card, { damage_type: dmgType });
        }
        // weapon: EFF_STANDARD_MUSKET -> target cannot dodge this turn
        if (weaponTag(g, actor, 'no_dodge') && alive(g, t)) {
          g.flags.noDodge[t] = true;
          api.ruleLog('WEAPON_EFFECT', { src: actor, dst: t, by: 'card:' + card.card_id, extra: 'no_dodge' });
        }
        // weapon: EFF_HOLY_CROSS -> heal 1
        if (weaponTag(g, actor, 'heal_on_damage') && alive(g, actor)) {
          api.heal(actor, 1);
          api.ruleLog('WEAPON_EFFECT', { src: actor, dst: actor, by: 'card:' + card.card_id, extra: 'heal_on_damage' });
        }
        // weapon: EFF_TORPEDO -> discard target mount
        if (weaponTag(g, actor, 'discard_mount') && alive(g, t)) {
          var slot = g.players[t].equip.horseMinus ? 'horseMinus' :
                     (g.players[t].equip.horsePlus ? 'horsePlus' : null);
          if (slot) {
            var mount = g.players[t].equip[slot];
            g.players[t].equip[slot] = null;
            api.invalidateDistance();
            g.discard.push(mount);
            api.ruleLog('WEAPON_EFFECT', { src: actor, dst: t, by: 'card:' + card.card_id, extra: 'discard_mount' });
          }
        }
      };
      askDodge(g, api, t, actor, card, function (dodged) {
        if (!dodged) { applyHit(0); return; }
        // weapon: EFF_TIME_BOMB -> discard 2 cards to force hit
        var tb = weaponTag(g, actor, 'force_hit_on_dodge');
        if (tb && handOf(g, actor).length >= 2) {
          var c1 = handOf(g, actor)[0], c2 = handOf(g, actor)[1];
          removeHand(g, api, actor, c1); removeHand(g, api, actor, c2);
          api.ruleLog('WEAPON_EFFECT', { src: actor, dst: t, by: 'card:' + card.card_id, extra: 'force_hit' });
          applyHit(0);
        } else if (weaponTag(g, actor, 'follow_up_strike') && alive(g, t) && alive(g, actor)) {
          var follow = findInHand(g, actor, function (x, xd) { return isStrike(xd); });
          if (follow) {
            api.ruleLog('WEAPON_EFFECT', { src: actor, dst: t, by: 'card:' + card.card_id, extra: 'follow_up_strike' });
            g.flags.strikeUsed[actor] = Math.max(0, strikeUsed(g, actor) - 1);
            removeHand(g, api, actor, follow);
            use(g, api, follow, actor, [t], {});
          }
        }
      });
      // Crossbow extra targets when strike was last hand card
      if (weaponTag(g, actor, 'extra_targets') && !handOf(g, actor).length) {
        var extra = [];
        for (var q = 1; q <= g.players.length && extra.length < 2; q++) {
          var id = (actor + q) % g.players.length;
          if (id !== actor && id !== t && alive(g, id) && api.distance(actor, id) <= api.attackRange(actor)) extra.push(id);
        }
        extra.forEach(function (eid) { api.trigger(TIMING.BECOME_TARGET, { source: actor, target: eid, card: card, card_def: d }); });
      }
      // v1.0.20：基本牌（开火）此前缺少 AFTER_USE_CARD，导致「使用开火后」类技能（吟唱/蛰咬/游离等）永不触发
      api.trigger(TIMING.AFTER_USE_CARD, ctx);
      return;
    }
    if (d.sub_type === 'heal') { api.heal(actor, 1); api.trigger(TIMING.AFTER_USE_CARD, ctx); return; }
    if (d.sub_type === 'wine') {
      g.flags.wineUsed[actor] = true;
      api.ruleLog('WINE', { src: actor });
      api.trigger(TIMING.AFTER_USE_CARD, ctx);
      return;
    }
  }

  // -------------------------------------------------------------------------
  // Trick effects (15 definitions, all English effect_id dispatch)
  // -------------------------------------------------------------------------
  function zoneOptions(g, target) {
    var p = g.players[target], opts = [];
    // 不生成 label 字符串，交由 DisplayResolver 按模板与命名参数解析
    p.hand.forEach(function (c) {
      opts.push({ zone: 'hand', uid: c.card_id, key: def(c).key,
                  action: 'action.discard', params: { card: c.name_key || def(c).key } });
    });
    for (var slot in p.equip) {
      if (p.equip[slot]) opts.push({ zone: 'equip:' + slot, uid: p.equip[slot].card_id,
                                     key: def(p.equip[slot]).key,
                                     action: 'action.discard', params: { card: p.equip[slot].name_key || def(p.equip[slot]).key } });
    }
    p.judge.forEach(function (c) {
      opts.push({ zone: 'judge', uid: c.card_id, key: def(c).key,
                  action: 'action.discard', params: { card: c.name_key || def(c).key } });
    });
    return opts;
  }
  function takeCard(g, api, target, choice, toPid, actor, reason) {
    var c = api.removeFromZone(target, choice.zone, choice.uid);
    if (!c) return null;
    if (toPid != null) g.players[toPid].hand.push(c);
    else g.discard.push(c);
    api.ruleLog('ZONE_MOVE', { src: target, dst: toPid == null ? -1 : toPid, by: 'card:' + c.card_id, extra: choice.zone });
    // 弃置（非获得）时通知 UI 播报：目标区域的牌被谁弃置
    if (toPid == null && api.emit) {
      api.emit('discardCard', { pid: target, source: actor != null ? actor : null, card: api.cardView(c), zone: choice.zone, reason: reason || 'discard' });
    }
    return c;
  }
  function dealTrickDamage(g, api, target, amount, source, card, dmgType) {
    if (!alive(g, target)) return;
    var inter = checkArmorIntercept(g, api, target, card, source);
    if (inter) return;
    api.damage(target, amount, source, card, { damage_type: dmgType || 'normal', by: 'card:' + card.card_id });
  }
  function applyTrick(g, api, card, actor, targets, ctx) {
    var d = def(card);
    var t = targets[0];
    switch (d.effect_id) {
      case 'EFF_DRAW_TWO':
        api.draw(actor, 2);
        break;
      case 'EFF_DISCARD_CARD': {
        // 变量清除：弃置目标区域里的一张牌——要么弃置其装备区一张装备牌（施放者选哪件），
        // 要么随机弃置其一张手牌（弃入弃牌堆，施放者不获得；不公开/不列出手牌）。
        if (!alive(g, t)) break;
        var tp = g.players[t];
        var equipOpts = [];
        for (var pslot in tp.equip) {
          if (tp.equip[pslot]) {
            var eq = tp.equip[pslot];
            var eqKey = def(eq).name_key || eq.name_key || def(eq).key;
            equipOpts.push({ choice: 'equip', zone: 'equip:' + pslot, uid: eq.card_id, key: def(eq).key,
                            textKey: 'prompt.purge_equip', params: { card: eqKey } });
          }
        }
        var hasHand = tp.hand.length > 0;
        if (!hasHand && !equipOpts.length) break;
        var purgeOpts = [];
        if (equipOpts.length) {
          purgeOpts.push({ choice: 'equip', group: true, textKey: 'prompt.purge_equip',
                           params: { card: equipOpts.length === 1 ? equipOpts[0].params.card : '装备牌' } });
        }
        if (hasHand) purgeOpts.push({ choice: 'hand', textKey: 'prompt.purge_hand', params: {} });
        api.promptChoice(actor, purgeOpts, { key: 'prompt.purge', params: {} }, function (choice) {
          if (!alive(g, t) || !alive(g, actor)) return;
          var cur = g.players[t];
          if (choice && choice.choice === 'equip') {
            if (!equipOpts.length) return;
            if (equipOpts.length === 1) {
              takeCard(g, api, t, equipOpts[0], null, actor, 'purge');
              return;
            }
            // Multiple equipment: let actor pick the exact slot (equipment only, no hand cards).
            var picks = equipOpts.map(function (e) {
              return { choice: 'equip', zone: e.zone, uid: e.uid, key: e.key,
                       textKey: 'prompt.purge_equip', params: e.params };
            });
            api.promptChoice(actor, picks, { key: 'prompt.purge', params: {} }, function (pick) {
              if (!pick || !alive(g, t)) return;
              takeCard(g, api, t, pick, null, actor, 'purge');
            });
            return;
          }
          // 随机弃置目标一张手牌：进弃牌堆（施放者不获得），且不公开牌面
          if (!cur.hand.length) return;
          var idx = Math.floor(api.rng() * cur.hand.length);
          var gone = cur.hand.splice(idx, 1)[0];
          if (!gone) return;
          g.discard.push(gone);
          api.ruleLog('ZONE_MOVE', { src: t, dst: -1, by: 'card:' + gone.card_id, extra: 'hand' });
          if (api.trigger && TIMING && TIMING.ON_CARD_LOST) {
            try {
              api.trigger(TIMING.ON_CARD_LOST, { pid: t, card: gone, zone: 'hand', from: t, source: actor, actor: actor,
                                                  by: 'card:' + card.card_id, card_def: d });
            } catch (e) {}
          }
          if (api.emit) api.emit('discardCard', { pid: t, source: actor, card: api.cardView(gone), zone: 'hand', reason: 'purge' });
        });
        break;
      }
      case 'EFF_TAKE_CARD': {
        if (!alive(g, t)) break;
        // Distance uses distance(me -> target) including -1 mount (bug #9).
        if (api.distance(actor, t) > 1) break;
        var pool = zoneOptions(g, t);
        if (!pool.length) break;
        var got = takeCard(g, api, t, pickOne(pool, api), actor);
        if (got) api.ruleLog('TAKE_CARD', { src: actor, dst: t, by: 'card:' + got.card_id });
        break;
      }
      case 'EFF_DUEL': {
        if (!alive(g, t)) break;
        var challenger = t, defender = actor;
        function duelTurn(cur, other) {
          if (!alive(g, cur) || !alive(g, other) || g.gameOver) return;
          api.pushResp({
            pid: cur, allow: 'strike', prompt: 'response.strike',
            sourcePid: other, sourceCard: api.cardView(card),
            filter: function (c) { return isStrike(def(c)); },
            onDone: function (c) {
              if (c) duelTurn(other, cur);
              else {
                api.ruleLog('DUEL_LOSS', { src: other, dst: cur, by: 'card:' + card.card_id });
                api.damage(cur, 1, other, card, { damage_type: 'normal' });
              }
            }
          });
        }
        duelTurn(challenger, defender);
        break;
      }
      case 'EFF_NIGHTFALL': {
        var seq = [];
        for (var i = 1; i < g.players.length; i++) seq.push((actor + i) % g.players.length);
        function nightfallStep(idx) {
          if (idx >= seq.length || g.gameOver) return;
          var id = seq[idx];
          if (!alive(g, id)) { nightfallStep(idx + 1); return; }
          if (checkArmorIntercept(g, api, id, card, actor)) { nightfallStep(idx + 1); return; }
          api.pushResp({
            pid: id, allow: 'strike', prompt: 'response.strike',
            sourcePid: actor, sourceCard: api.cardView(card),
            filter: function (c) { return isStrike(def(c)); },
            onDone: function (c) {
              if (!c) api.damage(id, 1, actor, card, { damage_type: 'normal' });
              nightfallStep(idx + 1); // recompute alive at each step (bug #12)
            }
          });
        }
        nightfallStep(0);
        break;
      }
      case 'EFF_BARRAGE': {
        var arr = [];
        for (var j = 1; j < g.players.length; j++) arr.push((actor + j) % g.players.length);
        function barrageStep(idx) {
          if (idx >= arr.length || g.gameOver) return;
          var id = arr[idx];
          if (!alive(g, id)) { barrageStep(idx + 1); return; }
          if (checkArmorIntercept(g, api, id, card, actor)) { barrageStep(idx + 1); return; }
          api.pushResp({
            pid: id, allow: 'dodge', prompt: 'response.dodge',
            sourcePid: actor, sourceCard: api.cardView(card),
            damageType: effectiveDamageType(g, api, actor, card),
            filter: function (c) { return matchesAllow(c, 'dodge'); },
            onDone: function (c) {
              if (!c) api.damage(id, 1, actor, card, { damage_type: 'normal' });
              barrageStep(idx + 1);
            }
          });
        }
        barrageStep(0);
        break;
      }
      case 'EFF_BLOOM':
        g.players.forEach(function (p) { if (!p.dead) api.heal(p.id, 1); }); // capped at maxHp (bug #14)
        break;
      case 'EFF_JUNGLE_HEART': {
        var count = g.players.filter(function (p) { return !p.dead; }).length;
        var pool = [];
        for (var c = 0; c < count; c++) { var nc = api.drawOne(null, true); if (nc) pool.push(nc); }
        var order = [];
        for (var o = 0; o < g.players.length; o++) order.push((actor + o) % g.players.length);
        function jungleStep(idx) {
          if (idx >= order.length || !pool.length) {
            while (pool.length) g.discard.push(pool.shift());
            return;
          }
          var id = order[idx];
          if (!alive(g, id)) { jungleStep(idx + 1); return; }
          var options = pool.map(function (x) {
            return { uid: x.card_id, key: def(x).key,
                     template: '【{card}】', params: { card: x.name_key || def(x).key } };
          });
          api.promptChoice(id, options, { key: 'prompt.jungle_heart', params: {} }, function (choice) {
            var picked = null;
            for (var z = 0; z < pool.length; z++) {
              if (pool[z].card_id === (choice && choice.uid)) { picked = pool.splice(z, 1)[0]; break; }
            }
            if (!picked && pool.length) picked = pool.shift();
            if (picked) g.players[id].hand.push(picked);
            jungleStep(idx + 1);
          });
        }
        jungleStep(0);
        break;
      }
      case 'EFF_BORROWED_BLADE': {
        if (!alive(g, t) || !g.players[t].equip.weapon) break;
        var victims = [];
        for (var v = 0; v < g.players.length; v++) {
          if (v !== actor && v !== t && alive(g, v) && api.distance(t, v) <= api.attackRange(t)) victims.push(v);
        }
        var choices = victims.map(function (vid) {
          return { kind: 'strike', victim: vid,
                   action: 'action.strike', params: { target: vid, card: '开火' } };
        });
        choices.push({ kind: 'give', action: 'action.give_weapon', params: { target: actor } });
        api.promptChoice(t, choices, { key: 'prompt.borrowed_blade', params: {} }, function (choice) {
          if (!choice || choice.kind === 'give') {
            var w = g.players[t].equip.weapon;
            g.players[t].equip.weapon = null;
            api.invalidateDistance();
            if (w) g.players[actor].hand.push(w);
            api.ruleLog('BORROWED_BLADE_GIVE', { src: t, dst: actor, by: 'card:' + card.card_id });
            return;
          }
          var vid2 = choice.victim;
          if (!alive(g, vid2)) return;
          var sc = findInHand(g, t, function (x, xd) { return isStrike(xd); });
          if (!sc) {
            var w2 = g.players[t].equip.weapon;
            g.players[t].equip.weapon = null;
            api.invalidateDistance();
            if (w2) g.players[actor].hand.push(w2);
            return;
          }
          // Borrowed blade strike is USED by target -> counted in target's strike counter (bug #10).
          removeHand(g, api, t, sc);
          g.flags.strikeUsed[t] = strikeUsed(g, t) + 1;
          use(g, api, sc, t, [vid2], { borrowed: true });
        });
        break;
      }
      case 'EFF_CHAIN': {
        var all = g.players.filter(function (p) { return !p.dead; }).map(function (p) { return p.id; });
        var opt1 = all.map(function (id) {
          return { mode: 'chain', pid: id, action: 'action.chain', params: { target: id } };
        }).concat(all.map(function (id) {
          return { mode: 'reforge', pid: id, action: 'action.reforge', params: { target: id } };
        }));
        api.promptChoice(actor, opt1, { key: 'prompt.chain', params: {} }, function (choice) {
          if (choice) {
            if (choice.mode === 'chain') api.setChained(choice.pid, true);
            else { api.setChained(choice.pid, false); api.draw(actor, 1); }
          }
        });
        break;
      }
      case 'EFF_PURIFY_FIRE': {
        if (!alive(g, t)) break;
        var hand = handOf(g, actor);
        if (!hand.length) break;
        api.promptChoice(actor, hand.map(function (c) {
          return { uid: c.card_id, suit: c.suit,
                   template: '【{card}】', params: { card: c.name_key || def(c).key } };
        }), { key: 'prompt.purify_fire', params: {} }, function (choice) {
          if (!choice) return;
          var shown = findInHand(g, actor, function (c) { return c.card_id === choice.uid; });
          if (!shown) return;
          var match = findInHand(g, t, function (c) { return c.suit === shown.suit; });
          if (!match) return;
          api.promptChoice(t, [
            { uid: match.card_id, action: 'action.discard', params: { card: match.name_key || def(match).key } },
            { uid: null, action: 'action.take_fire', params: {} }
          ], { key: 'prompt.purify_fire_def', params: {} }, function (ans) {
              if (ans && ans.uid) removeHand(g, api, t, match);
              else dealTrickDamage(g, api, t, 1, actor, card, 'fire');
            });
        });
        break;
      }
      case 'EFF_DELAY_REVERSE':
      case 'EFF_DELAY_SCORCHED':
      case 'EFF_DELAY_STARFALL':
        // Mounting handled in use().
        break;
      default:
        api.log('[card] unmapped effect_id: ' + d.effect_id);
    }
  }
  Cards.applyTrick = applyTrick;

  // -------------------------------------------------------------------------
  // Delayed tricks: judge revealed/effective separation (spec 6 #6, #7, #8)
  // -------------------------------------------------------------------------
  function resolveDelayed(g, api, card, pid) {
    var d = def(card);
    if (!d) return;
    api.judge(pid, d.effect_id, { cb: function (effective, jctx) {
      var suit = effective ? effective.suit : null;
      var rank = effective ? effective.rank : 0;
      if (d.effect_id === 'EFF_DELAY_REVERSE') {
        if (suit !== 'heart') g.flags.skippedPlay[pid] = true;
      } else if (d.effect_id === 'EFF_DELAY_SCORCHED') {
        if (suit !== 'club') g.flags.skippedDraw[pid] = true;
      } else if (d.effect_id === 'EFF_DELAY_STARFALL') {
        // Strict spade 2..9 (bug #6); source is null (T11).
        var hit = (suit === 'spade' && rank >= 2 && rank <= 9);
        if (hit) {
          api.ruleLog('STARFALL_HIT', { dst: pid, type: 'thunder', value: 3, by: 'card:' + card.card_id });
          api.damage(pid, 3, null, null, { damage_type: 'thunder', by: 'judge:' + card.card_id });
        } else {
          api.ruleLog('STARFALL_MOVE', { dst: pid, by: 'card:' + card.card_id });
          var n = g.players.length;
          for (var step = 1; step < n; step++) {
            var nid = (pid + step) % n;
            var q = g.players[nid];
            if (q.dead) continue;
            if (q.judge.length >= Core.JUDGE_CAPACITY) continue; // skip full judge zone (bug #7)
            // 判定阶段已把此牌放进弃牌堆；移动到下一家判定区时必须从弃牌堆取回，否则同一张牌会变成两份
            var dIdx = g.discard.lastIndexOf(card);
            if (dIdx >= 0) g.discard.splice(dIdx, 1);
            q.judge.push(card);
            api.ruleLog('STARFALL_PLACED', { dst: nid, by: 'card:' + card.card_id });
            break;
          }
        }
      }
    }});
  }
  Cards.resolveDelayed = resolveDelayed;

  Cards.ARMOR_RULES = ARMOR_RULES;
  Cards.isStrike = isStrike;
  Cards.isPendant = isPendant;
  Cards.askPendant = askPendant;
  return Cards;
});
