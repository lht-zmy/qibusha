/*
 * 七步杀 · 卡牌结算器 cards.js
 * 只依赖 core 传入的 api（draw/damage/heal/pushResp/promptChoice/...），
 * 不访问 DOM、不访问 audio。core 通过 Cards.canPlay / targetsFor / resolve 调用。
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

  function nn(s) {
    return String(s == null ? '' : s).replace(/[\s「」【】《》：:·]/g, '').trim();
  }
  function name(c) { return nn(c && (c.name || c.displayName)); }
  function suit(c) { return (c && c.suit) || ''; }
  function color(c) { return suit(c) === 'heart' || suit(c) === 'diamond' ? '红' : '黑'; }
  function alive(g, id) { return g.players[id] && !g.players[id].dead; }
  function isGlobal(n) {
    return ['南蛮入侵', '万箭齐发', '桃园结义', '五谷丰登'].indexOf(n) >= 0;
  }
  function handCard(pid, uid, g) {
    var h = g.players[pid].hand;
    for (var i = 0; i < h.length; i++) if (h[i].uid === uid) return h[i];
    return null;
  }
  function pickOne(arr, api) {
    if (!arr.length) return null;
    return arr[Math.floor(api.rng() * arr.length)];
  }

  function targetsFor(g, api, pid, card) {
    var n = name(card);
    if (card.type === 'equip') return [pid];
    var others = [];
    for (var i = 0; i < g.players.length; i++) if (i !== pid && alive(g, i)) others.push(i);
    switch (n) {
      case '杀':
        return others.filter(function (id) { return api.distance(pid, id) <= api.attackRange(pid); });
      case '桃':
      case '酒':
      case '无中生有':
        return [pid];
      case '闪':
      case '无懈可击':
        return [];
      case '顺手牵羊':
        return others.filter(function (id) { return api.distance(pid, id) <= 1; });
      case '兵粮寸断':
        return others.filter(function (id) { return api.distance(pid, id) <= 1; });
      case '过河拆桥':
      case '决斗':
      case '乐不思蜀':
        return others.slice();
      case '借刀杀人':
        return others.filter(function (id) { return !!g.players[id].equip.weapon && others.some(function (x) { return x !== id; }); });
      default:
        return isGlobal(n) ? [-1] : others.slice();
    }
  }

  function canPlay(g, api, pid, card) {
    if (!g.pending || g.pending.type !== 'play' || !alive(g, pid)) return false;
    var n = name(card);
    var p = g.players[pid];
    if (card.type === 'equip') return true;
    if (g.flags.canUseTrick[pid] === false && card.type === 'trick') return false;
    if (g.flags.canUseKill[pid] === false && n === '杀') return false;
    if (card.type === 'basic') {
      if (n === '杀') {
        return (g.flags.slashUsed[pid] || 0) < (g.flags.slashLimit[pid] || 1) && targetsFor(g, api, pid, card).length > 0;
      }
      if (n === '桃') return p.hp < p.maxHp;
      if (n === '酒') return !g.flags.wine[pid];
      return false; // 闪只在响应时使用
    }
    if (n === '无懈可击') return false; // 只在响应链中使用
    return targetsFor(g, api, pid, card).length > 0;
  }

  function throwCard(g, api, pid, card) {
    api.discard(pid, card.uid);
  }

  function resolve(g, api, card, actor, targets, action) {
    var n = name(card);
    var t = targets && targets.length ? targets[0] : null;
    if (card.type === 'equip') {
      api.equip(actor, card);
      return;
    }
    if (card.type === 'basic') {
      if (n === '杀') {
        if (t == null || !alive(g, t)) return;
        g.flags.slashUsed[actor] = (g.flags.slashUsed[actor] || 0) + 1;
        var bonus = (g.flags.wine[actor] ? 1 : 0) + (api.takeDamageBonus ? api.takeDamageBonus(actor) : 0);
        g.flags.wine[actor] = false;
        var extra = Math.min(2, g.flags.extraTargets[actor] || 0);
        g.flags.extraTargets[actor] = 0;
        api.askDodge(t, actor, card, function (dodged) {
          if (!dodged) api.damage(t, 1 + bonus, actor, card);
          var extraIds = [];
          for (var q = 1; q <= 4 && extraIds.length < extra; q++) {
            var id = (actor + q) % 5;
            if (id !== actor && id !== t && !g.players[id].dead) extraIds.push(id);
          }
          extraIds.forEach(function (id) {
            if (g.gameOver || g.players[id].dead) return;
            api.askDodge(id, actor, card, function (d2) { if (!d2) api.damage(id, 1 + bonus, actor, card); });
          });
        });
        return;
      }
      if (n === '桃') { api.heal(actor, 1); return; }
      if (n === '酒') { g.flags.wine[actor] = true; api.log(g.players[actor].name + ' 饮酒，下一张杀伤害+1'); return; }
      return;
    }
    // 锦囊：先走无懈可击响应链
    api.askWuxie(card, actor, function () { applyTrick(g, api, card, actor, t, targets); });
  }

  function applyTrick(g, api, card, actor, target, targets) {
    var n = name(card);
    switch (n) {
      case '顺手牵羊': {
        if (!alive(g, target)) break;
        var pool = [];
        g.players[target].hand.forEach(function (c) { pool.push({ zone: 'hand', uid: c.uid, label: '手牌 · ' + c.name }); });
        for (var k in g.players[target].equip) {
          var e = g.players[target].equip[k];
          if (e) pool.push({ zone: 'equip:' + k, uid: e.uid, label: '装备 · ' + e.name });
        }
        g.players[target].judge.forEach(function (c) { pool.push({ zone: 'judge', uid: c.uid, label: '判定 · ' + c.name }); });
        if (!pool.length) { api.log('顺手牵羊：目标无牌可拿'); break; }
        var got = pickOne(pool, api);
        var taken = api.discardForTake ? api.discardForTake(target, got.uid) : takeFromZone(g, api, target, got);
        if (taken) {
          g.players[actor].hand.push(taken);
          api.log(g.players[actor].name + ' 顺走 ' + g.players[target].name + ' 的「' + taken.name + '」');
        }
        break;
      }
      case '过河拆桥': {
        if (!alive(g, target)) break;
        var opts = [];
        g.players[target].hand.forEach(function (c) { opts.push({ zone: 'hand', uid: c.uid, label: '手牌 · ' + c.name }); });
        for (var sk in g.players[target].equip) {
          var se = g.players[target].equip[sk];
          if (se) opts.push({ zone: 'equip:' + sk, uid: se.uid, label: '装备 · ' + se.name });
        }
        g.players[target].judge.forEach(function (c) { opts.push({ zone: 'judge', uid: c.uid, label: '判定 · ' + c.name }); });
        if (!opts.length) break;
        api.promptChoice(actor, opts, '过河拆桥：选择要拆掉的牌', function (choice) {
          if (choice) {
            var removed = takeFromZone(g, api, target, choice);
            if (removed) { g.discard.push(removed); api.log('拆掉「' + removed.name + '」'); }
          }
        });
        break;
      }
      case '无中生有':
        api.draw(actor, 2);
        api.log(g.players[actor].name + ' 无中生有，摸两张牌');
        break;
      case '决斗': {
        if (!alive(g, target)) break;
        var challenger = target;
        var defender = actor;
        function duelTurn(cur, other) {
          if (!alive(g, cur) || !alive(g, other)) return;
          api.pushResp({
            pid: cur,
            allow: 'slash',
            prompt: '决斗：是否打出「杀」？（不出则受到 1 点伤害）',
            onDone: function (c) {
              if (c) duelTurn(other, cur);
              else api.damage(cur, 1, other, card);
            }
          });
        }
        duelTurn(challenger, defender);
        break;
      }
      case '南蛮入侵': {
        var seq = [];
        for (var i = 1; i <= 4; i++) seq.push((actor + i) % 5);
        function nanman(idx) {
          if (idx >= seq.length) return;
          var id = seq[idx];
          if (!alive(g, id)) { nanman(idx + 1); return; }
          api.pushResp({
            pid: id,
            allow: 'slash',
            prompt: '南蛮入侵：打出「杀」或受到 1 点伤害',
            onDone: function (c) {
              if (!c) api.damage(id, 1, actor, card);
              nanman(idx + 1);
            }
          });
        }
        nanman(0);
        break;
      }
      case '万箭齐发': {
        var arr = [];
        for (var j = 1; j <= 4; j++) arr.push((actor + j) % 5);
        function wanjian(idx) {
          if (idx >= arr.length) return;
          var id = arr[idx];
          if (!alive(g, id)) { wanjian(idx + 1); return; }
          api.pushResp({
            pid: id,
            allow: 'dodge',
            prompt: '万箭齐发：打出「闪」或受到 1 点伤害',
            onDone: function (c) {
              if (!c) api.damage(id, 1, actor, card);
              wanjian(idx + 1);
            }
          });
        }
        wanjian(0);
        break;
      }
      case '桃园结义':
        alive(g, actor) && api.heal(actor, 1);
        for (var q = 1; q <= 4; q++) if (alive(g, (actor + q) % 5)) api.heal((actor + q) % 5, 1);
        break;
      case '五谷丰登': {
        var pool = [];
        for (var c = 0; c < 5; c++) { var nc = api.drawOne(null, true); if (nc) pool.push(nc); }
        if (!pool.length) break;
        var order = [];
        for (var o = 0; o < 5; o++) order.push((actor + o) % 5);
        function wugu(idx) {
          if (idx >= order.length || !pool.length) {
            while (pool.length) g.discard.push(pool.shift());
            return;
          }
          var id = order[idx];
          if (!alive(g, id)) { wugu(idx + 1); return; }
          var options = pool.map(function (x) { return { uid: x.uid, name: x.name, type: x.type, label: x.name }; });
          api.promptChoice(id, options, '五谷丰登：选择一张牌', function (choice) {
            if (choice) {
              for (var z = 0; z < pool.length; z++) {
                if (pool[z].uid === choice.uid) {
                  var picked = pool.splice(z, 1)[0];
                  g.players[id].hand.push(picked);
                  break;
                }
              }
            } else if (pool.length) {
              g.players[id].hand.push(pool.shift());
            }
            wugu(idx + 1);
          });
        }
        wugu(0);
        break;
      }
      case '借刀杀人': {
        if (!alive(g, target) || !g.players[target].equip.weapon) break;
        var victims = [];
        for (var v = 0; v < 5; v++) if (v !== actor && v !== target && alive(g, v)) victims.push(v);
        if (!victims.length) break;
        var opts2 = victims.map(function (id) { return { kind: 'slash', victim: id, label: '对 ' + g.players[id].name + ' 使用杀' }; });
        opts2.push({ kind: 'give', label: '把武器交给 ' + g.players[actor].name });
        api.promptChoice(target, opts2, '借刀杀人：选择应对', function (choice) {
          if (!choice || choice.kind === 'give') {
            var w = g.players[target].equip.weapon;
            g.players[target].equip.weapon = null;
            if (w) g.players[actor].hand.push(w);
            return;
          }
          var vid = choice.victim;
          if (!alive(g, vid)) return;
          api.askDodge(vid, target, card, function (dodged) {
            if (!dodged) api.damage(vid, 1, target, card);
          });
        });
        break;
      }
      case '乐不思蜀':
      case '兵粮寸断':
        if (alive(g, target)) api.mountDelayed(target, card);
        break;
      default:
        api.log('[card] 未实现的锦囊：' + n);
        break;
    }
  }

  function takeFromZone(g, api, pid, choice) {
    var p = g.players[pid];
    if (!choice) return null;
    if (choice.zone === 'hand') {
      for (var i = 0; i < p.hand.length; i++) if (p.hand[i].uid === choice.uid) return p.hand.splice(i, 1)[0];
    } else if (choice.zone === 'judge') {
      for (var j = 0; j < p.judge.length; j++) if (p.judge[j].uid === choice.uid) return p.judge.splice(j, 1)[0];
    } else if (choice.zone.indexOf('equip:') === 0) {
      var slot = choice.zone.slice(6);
      if (p.equip[slot] && p.equip[slot].uid === choice.uid) {
        var c = p.equip[slot]; p.equip[slot] = null; return c;
      }
    }
    return null;
  }

  Cards.canPlay = canPlay;
  Cards.targetsFor = targetsFor;
  Cards.resolve = resolve;
  Cards.applyTrick = applyTrick;
  Cards.cardName = name;
  Cards.isGlobal = isGlobal;
  return Cards;
});
