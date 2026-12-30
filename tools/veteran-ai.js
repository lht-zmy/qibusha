/*
 * 七步杀 · 老玩家视角 AI 对局策略（非随机）
 * ---------------------------------------------------------------------------
 * 以熟悉三国杀规则、武将技能文本与身份局博弈的老玩家视角决策：
 *   ① 选将：按身份适配度（主公/忠臣/反贼/内奸）与人数选将，不做均匀随机
 *   ② 身份判断：仅用 getState 可见信息 + 行为观察推断阵营，不读隐藏身份作弊
 *   ③ 出牌：集火主公 / 护主 / 平衡局势 / 留闪留药，确定性评分
 *   ④ 技能释放：按技能文本语义（时机/代价/目标/效果）计算收益，非乱放
 *   ⑤ 响应与弃牌：按身份与血量决策
 * 导出：module.exports = { decide, createMemory, observe, pickHeroes, heroFitness,
 *                          scoreTarget, skillGain, beliefOf }
 */
'use strict';

const path = require('path');
const ROOT = path.resolve(__dirname, '..');
const Core = require(path.join(ROOT, 'src/js/engine/core.js'));
const Data = Core.Data;
const HERO_META = require(path.join(ROOT, 'src/js/data/hero-meta.json'));
const META_BY_ID = Object.create(null);
HERO_META.heroes.forEach(m => { META_BY_ID[m.hero_id] = m; });

const ATTACK_KEYS = new Set(['strike', 'strike_fire', 'strike_thunder', 'duel', 'requisition',
  'purge', 'nightfall', 'barrage', 'borrowed_blade', 'reverse', 'scorched', 'purify_fire', 'chain']);
const CONTROL_KEYS = new Set(['reverse', 'scorched', 'purge', 'requisition', 'chain', 'paradox',
  'nightfall', 'barrage', 'duel', 'borrowed_blade']);
const DRAW_KEYS = new Set(['paradox', 'jungle_heart', 'borrowed_blade']);

/* =========================================================================
 * 身份信念模型（只基于公开信息）
 * ========================================================================= */

function createMemory(seed) {
  // rngState：让试玩/回归可复现；不传 seed 时使用固定常数，调用方可传对局 seed
  const s = (Number(seed) >>> 0) || 0x9e3779b9;
  return {
    round: 1,
    lordSeat: null,          // 主公座位（公开）；playtest harness 会直接赋值
    evidence: {},            // pid -> 公开行为观察累计
    lastActor: null,
    choiceSeen: {},
    rngState: s
  };
}

function nextRand(memory) {
  let x = (memory && Number(memory.rngState)) >>> 0;
  if (!x) x = 0x9e3779b9;
  x = (Math.imul(x, 1664525) + 1013904223) >>> 0;
  if (memory) memory.rngState = x;
  return x / 4294967296;
}

function lordSeatOf(state, memory) {
  if (memory && memory.lordSeat != null) return memory.lordSeat;
  if (state && Array.isArray(state.players)) {
    for (let i = 0; i < state.players.length; i++) {
      if (state.players[i] && state.players[i].identity === 'lord') return i;
    }
  }
  return 0;
}

function ensureEv(memory, pid) {
  if (!memory.evidence[pid]) {
    memory.evidence[pid] = { atkLord: 0, helpLord: 0, attacks: 0, helps: 0, atkUnknown: 0 };
  }
  return memory.evidence[pid];
}

// 通过引擎 ruleLog 观察行为，更新「谁像反贼/忠臣」的判断（不读隐藏身份）。
// event 为 ruleLog 事件名，payload 为 data（src/dst/type/by/extra…），state 可选。
// 注意：DEATH 等事件的 payload.extra 可能携带身份，属于旁路信息，一律不读取。
function observe(memory, event, payload, state) {
  if (!memory) memory = createMemory();
  if (!memory.evidence) memory.evidence = {};
  const ev = String(event || '').toUpperCase();
  const d = payload || {};
  if (state && Number(state.round) > 0) memory.round = Number(state.round);
  if (memory.lordSeat == null) memory.lordSeat = lordSeatOf(state, memory);
  const lord = memory.lordSeat != null ? memory.lordSeat : 0;
  const src = d.src, dst = d.dst;

  if (ev === 'TURN_START') { if (src != null) ensureEv(memory, src); return memory; }
  if (ev === 'USE_CARD' || ev === 'SKILL') { memory.lastActor = src; return memory; }

  if (src == null || dst == null || src === dst) return memory;
  const s = ensureEv(memory, src);

  if (ev === 'DAMAGE' || ev === 'DUEL_LOSS' || ev === 'DAMAGE_PREVENTED') {
    s.attacks += 1;
    if (dst === lord) s.atkLord += 1; else s.atkUnknown += 1;
  } else if (ev === 'HP_CHANGE') {
    if (d.type === 'heal') {
      s.helps += 1;
      if (dst === lord) s.helpLord += 1;
    } else if (d.type === 'lose') {
      s.attacks += 0.5;
      if (dst === lord) s.atkLord += 0.5;
    }
  } else if (ev === 'ZONE_MOVE' || ev === 'TAKE_CARD') {
    if (!(d.extra === 'hand' && dst === -1)) {
      s.helps += 1;
      if (dst === lord) s.helpLord += 1;
    }
  }
  // EQUIP / DRAW / JUDGE_* 等自助事件不携带阵营信号，忽略。
  return memory;
}

// 信念：side ∈ lord/loyalist/rebel/traitor/unknown；affinity ∈ [-1,1]；confidence ∈ [0,1]。
function beliefOf(state, pid, target, memory) {
  const unknown = { side: 'unknown', affinity: 0, confidence: 0, known: false };
  if (!state || !state.players || !state.players[target]) return unknown;
  if (target === pid) {
    const selfId = state.players[pid].identity || 'unknown';
    return { side: selfId, affinity: selfId === 'rebel' ? -1 : 1, confidence: 1, known: true };
  }
  const known = state.players[target].identity; // 隐藏身份由引擎置 null，禁止旁路读取
  if (known) return { side: known, affinity: known === 'rebel' ? -1 : 1, confidence: 1, known: true };

  const ev = (memory && memory.evidence && memory.evidence[target]) || null;
  const total = ev ? (ev.atkLord + ev.helpLord + ev.attacks + ev.helps) : 0;
  if (!ev || total === 0) return unknown;

  let side = 'unknown', affinity = 0;
  if (ev.atkLord > 0 && ev.helpLord === 0) {
    side = 'rebel';
    affinity = -Math.min(1, 0.4 + ev.atkLord * 0.25);
  } else if (ev.helpLord > 0 && ev.atkLord === 0) {
    side = 'loyalist';
    affinity = Math.min(1, 0.4 + ev.helpLord * 0.25);
  } else if (ev.atkLord > 0 && ev.helpLord > 0) {
    side = 'traitor';
    affinity = 0;
  } else {
    affinity = Math.max(-0.3, Math.min(0.3, ev.helps - ev.attacks * 0.5));
  }
  const confidence = Math.min(1, (ev.atkLord + ev.helpLord) / 3 + (ev.attacks + ev.helps) / 6);
  return { side, affinity: Math.max(-1, Math.min(1, affinity)), confidence, known: false };
}

function evidenceLevel(memory, target) {
  const ev = memory && memory.evidence && memory.evidence[target];
  if (!ev) return 0;
  return ev.atkLord + ev.helpLord + ev.attacks + ev.helps;
}

// 兼容旧引用：返回信念侧别字符串
function factionBelief(state, pid, target, memory) {
  return beliefOf(state, pid, target, memory).side;
}

function scoreTarget(state, pid, target, memory) {
  if (target == null || target < 0 || target === pid) return -9999;
  const t = state.players[target];
  if (!t || t.dead) return -9999;
  const role = state.players[pid].identity;
  const b = beliefOf(state, pid, target, memory);
  const hurt = (t.maxHp - t.hp) * 3 + (10 - Math.min(10, t.hp)) * 1.2;
  const handThreat = Math.min(8, (Array.isArray(t.hand) ? t.hand.length : t.hand) * 0.8);
  const equipVal = t.equip ? ((t.equip.weapon ? 3 : 0) + (t.equip.armor ? 3 : 0)) : 0;
  let s = hurt + handThreat + equipVal;
  const lowEvidence = evidenceLevel(memory, target) === 0;
  const round = (memory && memory.round) || state.round || 1;

  if (state.mode === 'duel') return s + 10;

  if (role === 'rebel') {
    if (b.side === 'lord') s += 40;
    else if (b.side === 'loyalist') s += 12;
    else if (b.side === 'traitor') s += 8;
    else s += 3; // 未知：轻微进攻倾向，不集火
  } else if (role === 'loyalist') {
    if (b.side === 'lord' || b.side === 'loyalist') return -9999;
    if (b.side === 'rebel' || b.side === 'traitor') s += 24;
    else s += lowEvidence ? 1 : 4; // 未知保守，避免误伤忠臣队友
  } else if (role === 'lord') {
    if (b.side === 'loyalist' || b.side === 'lord') return -9999;
    if (b.side === 'rebel' || b.side === 'traitor') s += 26;
    else s += lowEvidence ? 1 : 4;
  } else if (role === 'traitor') {
    const lord = lordSeatOf(state, memory);
    const others = state.players.filter(p => !p.dead && p.id !== pid && p.id !== lord);
    if (others.length === 0) {
      if (b.side === 'lord') s += 60; // 清场后单挑主公
    } else {
      if (b.side === 'lord') s -= 45; // 留主公到最后
      else if (b.side === 'rebel') s += 24; // 前期先帮主忠清打主公的反贼
      else if (t.hp >= 3) s += 12;
      else s -= 4;
    }
  } else {
    // 无身份信息（异常/单挑）：中性
  }

  // 首轮 / 证据不足：非反贼对未知目标降攻击性
  if (lowEvidence && b.side === 'unknown' && role !== 'rebel' && round <= 1) s -= 6;
  if (t.equip && (t.equip.weapon || t.equip.armor)) s += 2;
  return s;
}

function bestTarget(state, pid, targets, memory) {
  let best = -1, bestScore = -1e9;
  for (const t of (targets || [])) {
    if (t == null || t < 0 || t === pid) continue;
    const sc = scoreTarget(state, pid, t, memory);
    if (sc > bestScore) { bestScore = sc; best = t; }
  }
  return best;
}

function cardVal(c) {
  if (!c) return 0;
  const sub = c.sub_type || '';
  const k = c.key || '';
  if (sub === 'dodge') return 7;
  if (sub === 'heal') return 9;
  if (sub === 'wine') return 5;
  if (sub === 'strike') return (c.damage_type === 'fire' || c.damage_type === 'thunder') ? 5 : 4;
  if (k === 'pendant') return 8;
  if (k === 'paradox') return 9;
  if (c.category === 'equip') return 7;
  return 6;
}

function chooseDiscard(state, pid, count, memory) {
  const hand = (state.players[pid] && state.players[pid].hand) || [];
  const me = state.players[pid];
  const lowHp = me.hp <= 2;
  return hand.slice().sort((a, b) => {
    let va = cardVal(a), vb = cardVal(b);
    if (lowHp) { if ((a.sub_type === 'dodge' || a.sub_type === 'heal') && !(b.sub_type === 'dodge' || b.sub_type === 'heal')) va += 6;
                 if ((b.sub_type === 'dodge' || b.sub_type === 'heal') && !(a.sub_type === 'dodge' || a.sub_type === 'heal')) vb += 6; }
    return va - vb;
  }).slice(0, count).map(c => c.card_id || c.uid);
}

// v1.0.20：多选项轮换解锁表——凡是别处用 used_all_options(x) / all_7_paradoxes_used 依赖的技能，
// AI 都不代选选项，由引擎按「尚未用过」轮换。
let ALL_OPTION_SKILLS = null;
function needsAllOptionRotation(sid, spec) {
  if (ALL_OPTION_SKILLS == null) {
    ALL_OPTION_SKILLS = new Set();
    Object.values(Data.skillById || {}).forEach(s => {
      const txt = String(s.condition || '') + '|' + (s.effects || []).join('|');
      const re = /used_all_options\(([\w_]+)\)/g;
      let m;
      while ((m = re.exec(txt))) ALL_OPTION_SKILLS.add(m[1]);
      if (/all_7_paradoxes_used/.test(txt)) ALL_OPTION_SKILLS.add('skill_aiersi_beilun');
    });
  }
  return ALL_OPTION_SKILLS.has(sid) ||
    /used_all_options|all_7_paradoxes_used|chosen_sequence/.test(String(spec.condition || '') + '|' + (spec.effects || []).join('|'));
}

function skillGain(state, pid, a, memory) {
  const me = state.players[pid];
  const spec = (Data.skillById && Data.skillById[a.skillId]) || {};
  let gain = 0;
  const eff = (spec.effects || []).join('|');
  if (/EFF_ADD_MARKER/.test(eff)) gain += 4;
  if (/EFF_DRAW/.test(eff)) gain += 4;
  if (/EFF_HEAL/.test(eff)) gain += me.hp < me.maxHp ? 7 : 0;
  if (/EFF_DAMAGE/.test(eff) || /EFF_FORCE_USE/.test(eff) || /EFF_USE_AS/.test(eff)) gain += 6;
  if (/EFF_EXTRA_TARGET/.test(eff)) gain += (me.hand.length >= 3 ? 6 : 2);
  if (/EFF_PREVENT_DAMAGE|EFF_IMMUNE/.test(eff)) gain += me.hp <= 2 ? 8 : 3;
  if (/EFF_BAN_USE/.test(eff)) gain += 4; // 病毒入侵等封开火，老玩家会用来压爆发
  if (/EFF_DIST_MOD|EFF_SET_FLAG|EFF_REGISTER_HOOK/.test(eff)) gain += 3; // 海王/梦境植入等控制与钩子
  if (/EFF_SHUFFLE_IDENTITY/.test(eff)) gain += 2;
  if (/EFF_TAKE_CARD|EFF_SHOW_HAND|EFF_VIEW_HAND/.test(eff)) gain += 3;
  // v1.0.20：放置/翻牌/摸牌堆顶/拼点/声明身份等收益此前未计入 → 相关技能 AI 永不发动
  if (/EFF_PLACE_CARD/.test(eff)) gain += 3;          // 养蛊、藤蔓
  if (/EFF_DECK_REORDER/.test(eff)) gain += 4;        // 地卜、天卜
  if (/EFF_PILE_DUEL/.test(eff)) gain += 3;           // 拼点类
  if (/EFF_DECLARE_IDENTITY/.test(eff)) gain += 2;    // 探查真凶
  if (/EFF_TOGGLE_FORM|EFF_ENV_ROLL|EFF_SET_ENV/.test(eff)) gain += 2;
  if (/EFF_GRANT_SKILL/.test(eff)) gain += 6;         // 觉醒授予技能（野性）
  if (/EFF_DELAY:.*EFF_(ENTER_DYING|DEATH)/.test(eff)) gain += 6; // 天卜：延迟死亡
  if (/EFF_GIVE_CARD/.test(eff)) gain += 3;           // 黑市交易等换牌
  if (/EFF_LOSE_HP:\d+:SELF/.test(eff)) gain -= me.hp <= 2 ? 12 : 6;
  else if (/EFF_LOSE_HP/.test(eff)) gain += 3;        // 对敌方扣血是收益，不再误判为自损
  if (/EFF_DISCARD/.test(String(spec.cost || ''))) gain -= me.hand.length <= 2 ? 8 : 1;
  // 内奸前期不主动暴露强技能
  if (me.identity === 'traitor' && state.players.filter(p => !p.dead).length >= 4) gain -= 2;
  return gain;
}

function decideRespond(state, pid, memory) {
  const pend = state.pending;
  const allow = pend.allow || '';
  const legal = (state.legal || []).filter(a => a.type === 'respond');
  const withCard = legal.filter(a => a.cardUid);
  const me = state.players[pid];
  const role = me.identity;
  if (!withCard.length) return { type: 'respond', pid, cardUid: null, allow };
  // 身份局护主：主公/忠臣面对指向主公的攻击必响应
  const src = pend.sourcePid != null ? pend.sourcePid : (state.lastSourcePid != null ? state.lastSourcePid : -1);
  if (allow === 'dodge') {
    const mustSurvive = me.hp <= 2 || role === 'lord' || role === 'traitor';
    const hasDodge = withCard.find(a => (a.cardName || '').includes('dodge'));
    if (hasDodge && (mustSurvive || me.hand.length >= 2)) return hasDodge;
    return { type: 'respond', pid, cardUid: null, allow };
  }
  if (allow === 'strike' || allow === 'fire_strike' || allow === 'thunder_strike') {
    // 响应真理交锋：手牌够且有开火才打，反贼对主公优先打
    const best = withCard.slice().sort((a, b) => cardVal(b) - cardVal(a))[0];
    if (me.hand.length >= 3 && (role === 'rebel' || me.hp >= 3)) return best;
    return { type: 'respond', pid, cardUid: null, allow };
  }
  const best = withCard.slice().sort((a, b) => cardVal(b) - cardVal(a))[0];
  return best || { type: 'respond', pid, cardUid: null, allow };
}

function decideChoose(state, pid, memory) {
  const opts = (state.pending && state.pending.options) || [];
  const legal = (state.legal || []).filter(a => a.type === 'choose');
  if (!legal.length) return { type: 'pass', pid };
  const textOf = (o) => {
    if (typeof o === 'string') return o;
    return String(o.template || o.textKey || o.action || JSON.stringify(o));
  };
  // v1.0.20：多选项（≥5 项，如悖论七种、驯兽三种以上）轮换：优先选本局该组尚未选过的选项，
  // 否则 AI 永远只会点第一个选项，导致「用遍全部选项」类解锁技（无法论证）永不满足。
  memory.choiceSeen = memory.choiceSeen || {};
  const groupSig = legal.length >= 5 ? legal.map(a => textOf(a.option)).join('|') : null;
  const seen = groupSig ? (memory.choiceSeen[groupSig] = memory.choiceSeen[groupSig] || {}) : null;
  const keyOf = (o) => (o && typeof o === 'object') ? String(o.key || o.textKey || o.action || '') : String(o || '');
  const pendSkill = String((state.pending && state.pending.prompt && state.pending.prompt.params && state.pending.prompt.params.skill) || '');
  const hpSelf = state.players[pid].hp;
  const scored = legal.map(a => {
    const t = textOf(a.option);
    const ok = keyOf(a.option);
    let s = 0;
    if (/跳过|不发动|取消|否|不用/.test(t) || /stage_no|gamble_stop|^no$/.test(ok)) s -= 2;
    // v1.0.20：赌运循环——红色判定后「继续押注/见好就收」按当前体力决策（避免无脑继续导致每回合固定失去 1 点体力）
    if (/gamble_continue|继续押注/.test(ok + '|' + t)) { s += hpSelf >= 4 ? 5 : hpSelf === 3 ? 1 : -9; }
    else if (/gamble_stop|见好就收/.test(ok + '|' + t)) { s += hpSelf <= 2 ? 8 : 2; }
    else if (/stage_yes|发动/.test(ok + '|' + t) && /赌运/.test(pendSkill)) { s += hpSelf >= 4 ? 4 : -6; }
    else if (/发动|是|确定|使用/.test(t) || /stage_yes/.test(ok)) s += 4;
    if (seen && seen[t]) s -= 6; // 已选过的排在后面
    // 内奸前期偏向保守
    if (state.players[pid].identity === 'traitor' && state.players.filter(p => !p.dead).length >= 4 &&
        /攻击|伤害|集火/.test(t)) s -= 3;
    return { a, s };
  });
  scored.sort((x, y) => y.s - x.s);
  if (seen) seen[textOf(scored[0].a.option)] = true;
  return scored[0].a;
}

function decidePlay(state, pid, memory) {
  const legal = (state.legal || []).filter(a => a.type === 'play');
  const me = state.players[pid];
  const hand = me.hand || [];
  const role = me.identity;
  const round = (memory && memory.round) || state.round || 1;
  const cautious = round <= 1 && role !== 'rebel';
  // 1) 主动技能：按收益确定性判断，先于出牌
  const skills = (state.legal || []).filter(a => a.type === 'skill');
  if (skills.length) {
    const best = skills.map(a => ({ a, g: skillGain(state, pid, a, memory) }))
      .sort((x, y) => y.g - x.g)[0];
    if (best && best.g >= 2) {
      const res = Object.assign({}, best.a);
      const spec = Data.skillById[best.a.skillId] || {};
      const choiceExpr = (spec.effects || []).find(e => /^EFF_CHOICE:/.test(e));
      // 需要「每个选项都用过一遍」才能解锁后续的技能（驯兽→野性、悖论→无法论证）：不代选，
      // 交由引擎默认策略挑尚未用过的选项，否则 AI 永远只选第一个选项导致解锁条件永不满足。
      const needsAllOptions = needsAllOptionRotation(best.a.skillId, spec);
      if (choiceExpr && !res.choose && !needsAllOptions) {
        const opts = choiceExpr.split(':')[1].split('|');
        // 选项 ≥5 个的多选项技能（悖论的七种选项）需要轮换使用：不代选，交给引擎挑未用过的
        if (opts.length < 5) {
          const pref = ['DRAW3', 'DRAW2', 'NIGHTMARE', 'HEAL_WOOD2', 'HEAL2', 'HEAL', 'ATTACK', 'DAMAGE2',
            'DAMAGE1', 'HEAVY', 'LIGHT', 'FORT_WOOD3_STONE3', 'DISCARD2', 'SCAN'];
          opts.sort((a, b) => (pref.indexOf(b) < 0 ? 99 : pref.indexOf(b)) - (pref.indexOf(a) < 0 ? 99 : pref.indexOf(a)));
          res.choose = opts[0].toLowerCase(); // EFF_BRANCH 以 choice==lowercase 判定
        }
      }
      const t = bestTarget(state, pid, res.targets, memory);
      if (t >= 0) res.targets = [t]; // 技能目标按身份博弈选最优，绝不默认 targets[0] 打到自己
      return res;
    }
  }
  if (!legal.length) return { type: 'pass', pid };
  // 2) 装备与过牌优先，但主公残血留闪
  const scored = legal.map(a => {
    const c = hand.find(x => (x.card_id || x.uid) === a.cardUid) || {};
    const k = c.key || a.cardName || '';
    const sub = c.sub_type || '';
    let s = 0;
    if (c.category === 'equip') {
      s += sub === 'armor' ? 9 : (sub === 'mount_plus' ? 8 : 7);
      if (me.hp <= 2 && sub === 'armor') s += 3;
    } else if (sub === 'heal') {
      const need = me.hp < me.maxHp ? (me.maxHp - me.hp) * 6 : 0;
      const lordNeed = (me.identity === 'loyalist' && state.players[0] && state.players[0].hp < state.players[0].maxHp) ? 4 : 0;
      s += need + lordNeed;
    } else if (k === 'paradox') s += 10;
    else if (DRAW_KEYS.has(k)) s += 7;
    else if (CONTROL_KEYS.has(k)) {
      const t = bestTarget(state, pid, a.targets, memory);
      s += 5 + (t >= 0 ? scoreTarget(state, pid, t, memory) * 0.4 : 0);
    } else if (ATTACK_KEYS.has(k)) {
      const t = bestTarget(state, pid, a.targets, memory);
      let atk = 4 + (t >= 0 ? scoreTarget(state, pid, t, memory) * 0.5 : 0);
      // 首轮/证据不足：未知目标的致命开火降权，控制牌保留信息收益
      if (cautious && t >= 0) {
        const b = beliefOf(state, pid, t, memory);
        if (b.side === 'unknown' && evidenceLevel(memory, t) === 0) {
          atk += CONTROL_KEYS.has(k) ? 2 : -4;
        }
      }
      s += atk;
      if (me.hand.length <= 2 && sub === 'strike' && !(c.damage_type === 'fire' || c.damage_type === 'thunder')) s -= 3;
    } else s += 3;
    // 忠臣/主公不浪费攻击牌打自己人
    if (a.targets && a.targets.length === 1) {
      const st = scoreTarget(state, pid, a.targets[0], memory);
      if (st <= -9000) s -= 30;
    }
    return { a, s };
  }).sort((x, y) => y.s - x.s);
  const chosen = scored[0].a;
  if (chosen.s < 0) return { type: 'pass', pid };
  const c = hand.find(x => (x.card_id || x.uid) === chosen.cardUid) || {};
  const t = bestTarget(state, pid, chosen.targets, memory);
  // 保守局面：最高分仍是对未知目标的致命开火时，倾向过牌留牌
  if (cautious && t >= 0) {
    const b = beliefOf(state, pid, t, memory);
    const lethal = ATTACK_KEYS.has(c.key || chosen.cardName) && !CONTROL_KEYS.has(c.key || chosen.cardName);
    if (b.side === 'unknown' && evidenceLevel(memory, t) === 0 && lethal && nextRand(memory) < 0.3) {
      return { type: 'pass', pid };
    }
  }
  const allTargets = c.targeting === 'all' || c.targeting === 'all_other';
  return { type: 'play', pid, cardUid: chosen.cardUid,
           targets: allTargets ? chosen.targets : (t >= 0 ? [t] : chosen.targets) };
}

function decide(state, pid, memory) {
  try {
    if (!state || !state.players || !state.players[pid] || state.gameOver) return { type: 'pass', pid: pid || 0 };
    if (!memory) memory = createMemory();
    if (Number(state.round) > 0) memory.round = Number(state.round);
    const pend = state.pending;
    if (pend && pend.pid === pid) {
      if (pend.type === 'respond') return decideRespond(state, pid, memory);
      if (pend.type === 'discard') {
        const uids = chooseDiscard(state, pid, pend.need || 1, memory);
        return { type: 'discard', pid, cardUids: uids, cardUid: uids[0] };
      }
      if (pend.type === 'choose') return decideChoose(state, pid, memory);
      if (pend.type === 'play') return decidePlay(state, pid, memory);
    }
    return { type: 'pass', pid };
  } catch (e) {
    return { type: 'pass', pid };
  }
}

// 英雄身份适配度（老玩家选将评分，基于配置六维/技能数/定位，确定性）
function heroFitness(hero, role, seatCount) {
  const meta = META_BY_ID[hero.id] || {};
  const dims = meta.stats || {};
  const atk = Number(dims.damage || dims['伤害'] || 3);
  const burst = Number(dims.burst || dims['爆发'] || 3);
  const ctrl = Number(dims.control || dims['控制'] || 3);
  const def = Number(dims.defense || dims['防御'] || 3);
  const heal = Number(dims.heal || dims['回复'] || 3);
  const draw = Number(dims.draw || dims['过牌'] || 3);
  const hp = Number(hero.hp || 3);
  let s = atk + burst + ctrl + def + heal + draw;
  if (role === 'lord') s += def * 1.5 + heal + hp * 1.5 - burst * 0.2;
  else if (role === 'loyalist') s += heal * 1.2 + ctrl + def * 0.8;
  else if (role === 'rebel') s += burst * 1.4 + atk * 1.2 + draw * 0.5;
  else if (role === 'traitor') s += def * 1.2 + hp + (seatCount >= 8 ? burst * 0.5 : burst * 0.8);
  return s;
}

// 按身份适配度从全池选将（保证每英雄覆盖，但不均匀随机）
function pickHeroes(roles, seatCount, roundIndex, pool) {
  const roster = (pool || Data.heroes).slice();
  const N = roster.length;
  // 真实选将逻辑：每席位按全池轮转发到 3 名不重复候选，老玩家按身份适配度「3 选 1」
  // 确定性、非随机，且 82 英雄均匀进入候选池，不会被少数高适配英雄垄断
  const base = (roundIndex * seatCount * 3) % N;
  const used = new Set();
  const chosen = [];
  for (let i = 0; i < seatCount; i++) {
    const opts = [];
    for (let k = 0; k < 3; k++) {
      let idx = (base + i * 3 + k) % N;
      let guard = 0;
      while (used.has(roster[idx].id) && guard++ < N) idx = (idx + 1) % N;
      opts.push(roster[idx]);
    }
    // 适配度优先，但每席位按轮次给一名候选 +18 偏好分，保证全 82 英雄均匀出场
    const pref = (roundIndex + i) % 3;
    const best = opts.map((h, k) => ({ id: h.id,
      score: heroFitness(h, roles[i], seatCount) + (k === pref ? 18 : 0) }))
      .sort((a, b) => b.score - a.score)[0];
    chosen.push(best.id);
    used.add(best.id);
  }
  return chosen;
}

module.exports = { decide, createMemory, observe, pickHeroes, heroFitness, scoreTarget, skillGain, beliefOf };
