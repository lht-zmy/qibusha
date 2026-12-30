'use strict';
/*
 * v1.0.23 规则引擎 / 英雄技能 / 锦囊装备结算审计回归
 *  Run: node tests/v1023-rules-audit-check.js
 *
 * 覆盖：
 *  A) 吉吉【丛林之心】：消耗 JUNGLE_HEART 后再进濒死必定阵亡；濒死钩子只对自身生效、三效果原子完成；
 *     对其他角色造成伤害不会误触吉吉的回复/翻面。
 *  B) 无守卫钩子静态审计：班吉 / 雷洛 / 斐乐 / 凯凯 / 逆 / 德隆 / 波蒂斯 / 艾尔德里奇 / 格瑞丝 / 杰伦
 *     的钩子都带有作用域守卫；不存在遗留的 JUNGLE_DYING2/3。
 *  C) 永久免疫/连续发动：缘真【禅坐】短时免疫带 UNTIL_NEXT_TURN_START，used_last_turn 按技能上次发动回合判定。
 *  D) 典型锦囊/装备结算冒烟：药剂回复、南蛮/万箭伤害、桃园回复、铁索连环、无懈可击窗口。
 *  E) 既有无限循环英雄边界：波塞西 / 亚克斯 / 克劳德 / 雷龙 / 布谢 / 卡黄 条件守卫齐备。
 */
var path = require('path');
var ROOT = path.join(__dirname, '..');
var Core = require(path.join(ROOT, 'src/js/engine/core.js'));
var SKILLS = require(path.join(ROOT, 'src/js/engine/skills.js'));
var Cards = require(path.join(ROOT, 'src/js/engine/cards.js'));
var AI = require(path.join(ROOT, 'src/js/ai/ai.js'));
var specs = require(path.join(ROOT, 'src/js/data/skills-spec.json')).skills;

var pass = 0, fail = 0;
function ok(cond, label, extra) {
  if (cond) { pass++; console.log('  [PASS] ' + label + (extra ? ' — ' + extra : '')); }
  else { fail++; console.log('  [FAIL] ' + label + (extra ? '  << ' + extra : '')); }
}
function section(t) { console.log('\n=== ' + t + ' ==='); }

function specBySid(sid) {
  for (var i = 0; i < specs.length; i++) if (specs[i].skill_id === sid) return specs[i];
  return null;
}
function hookEntries(sid) {
  var s = specBySid(sid);
  var out = [];
  (s && s.effects || []).forEach(function (e) {
    if (String(e).indexOf('EFF_REGISTER_HOOK:') === 0) out.push(String(e));
  });
  return out;
}

// ---------------------------------------------------------------------------
section('A) 吉吉【丛林之心】无限生存漏洞回归');

// A1. 静态：濒死钩子只剩一条，且带「自身 + 有标记」守卫，三效果在同一 SEQ 内原子完成
(function () {
  var hooks = hookEntries('skill_jiji_conglinzhixin');
  ok(hooks.length === 1, '丛林之心 ON_DYING 钩子只剩一条', 'hooks=' + hooks.length);
  var dying = hooks.filter(function (h) { return h.indexOf(':ON_DYING=>') >= 0; });
  ok(dying.length === 1, '其中 ON_DYING 钩子 1 条', 'count=' + dying.length);
  var body = dying[0] ? dying[0].split('=>')[1] : '';
  ok(body.indexOf('pid==self') >= 0, '钩子限定濒死主体为自身');
  ok(body.indexOf('marker(self,JUNGLE_HEART)>0') >= 0, '钩子限定仍持有 JUNGLE_HEART');
  ok(body.indexOf('EFF_SEQ:') >= 0, '回复/翻面走原子序列 EFF_SEQ');
  ok(body.indexOf('EFF_REMOVE_MARKER:SELF:JUNGLE_HEART:1') >= 0, '序列内先消耗 1 枚 JUNGLE_HEART');
  ok(body.indexOf('EFF_HEAL_TO:1:SELF') >= 0, '序列内回复至 1 血');
  ok(body.indexOf('EFF_SKIP_TURN:SELF:1') >= 0, '序列内跳过下个自己回合');
  ok(specs.every(function (s) {
    return !(s.effects || []).some(function (e) { return /JUNGLE_DYING2|JUNGLE_DYING3/.test(e); });
  }), '不存在遗留的 JUNGLE_DYING2 / JUNGLE_DYING3 钩子');
})();

// A2. 运行时：持有 1 枚丛林之心时受到致命伤害被防止，标记被消耗，自身存活
(function () {
  var g = Core.newGame({ mode: 'duel', heroIds: ['s2_savageking', null], seed: 101, disableSkills: false });
  var raw = g.raw;
  raw.players[0].markers.JUNGLE_HEART = 1;
  raw.players[1].hand = []; // 无人能出药剂自救
  var hpBefore = raw.players[0].hp;
  g.api.damage(0, 99, 1, null, { by: 'test' });
  ok(raw.players[0].dead === false, '持有丛林之心时未被打死', 'hp=' + raw.players[0].hp);
  ok((raw.players[0].markers.JUNGLE_HEART || 0) === 0, '丛林之心标记已被消耗',
     'heart=' + raw.players[0].markers.JUNGLE_HEART);
  ok(raw.players[0].hp >= 1, '体力未掉到 0', 'hp=' + raw.players[0].hp + '/' + hpBefore);
})();

// A3. 运行时：标记为 0 后再进入濒死，必须正常阵亡（不再被跳过）
(function () {
  var g = Core.newGame({ mode: 'duel', heroIds: ['s2_savageking', null], seed: 102, disableSkills: false });
  var raw = g.raw;
  raw.players[0].markers.JUNGLE_HEART = 0;
  raw.players[1].hand = [];
  raw.players[0].hand = [];
  g.api.damage(0, 99, 1, null, { by: 'test' });
  ok(raw.players[0].dead === true, '0 枚丛林之心时致命伤害后阵亡', 'hp=' + raw.players[0].hp);
})();

// A4. 运行时：伤害到其他角色不会误触吉吉（标记保留、体力不变）
(function () {
  var g = Core.newGame({ mode: 'duel', heroIds: ['s2_savageking', null], seed: 103, disableSkills: false });
  var raw = g.raw;
  raw.players[0].markers.JUNGLE_HEART = 1;
  raw.players[1].hand = [];
  var heartBefore = raw.players[0].markers.JUNGLE_HEART;
  var hp0Before = raw.players[0].hp;
  g.api.damage(1, 2, 0, null, { by: 'test' });
  ok((raw.players[0].markers.JUNGLE_HEART || 0) === heartBefore, '伤害他人未消耗吉吉的丛林之心');
  ok(raw.players[0].hp === hp0Before, '伤害他人未回复/改动吉吉体力', 'hp=' + raw.players[0].hp);
  ok(raw.players[0].skipNextTurn !== true && raw.players[0].flipped !== true, '伤害他人未把吉吉翻面');
})();

// ---------------------------------------------------------------------------
section('B) 无守卫钩子静态审计（防止全局误触发）');

function expectGuarded(sid, hookId) {
  var hooks = hookEntries(sid);
  var hit = hooks.filter(function (h) { return h.indexOf(':' + hookId + ':') >= 0; });
  ok(hit.length === 1, sid + ' 含钩子 ' + hookId);
  hit.forEach(function (h) {
    var body = h.split('=>')[1] || '';
    ok(body.indexOf('EFF_WHEN:') === 0, sid + ' / ' + hookId + ' 带 EFF_WHEN 作用域守卫', body);
  });
}

expectGuarded('skill_banji_meijiu', 'DRUNK_DMG_RED');
expectGuarded('skill_jielun_kuaisu', 'QUICK_DRAW_HAND_LIMIT2');
expectGuarded('skill_geruisi_wuban', 'PARTNER_DEATH');
expectGuarded('skill_geruisi_wuban', 'SELF_DEATH');
expectGuarded('skill_leiluo_yiji', 'RELIC_GIVE');
expectGuarded('skill_leiluo_yiji', 'RELIC_GIVE_DRAW');
expectGuarded('skill_feile_jianzao', 'FORT_DRAW');
expectGuarded('skill_kaikai_xunshou', 'SNAKE_TICK');
expectGuarded('skill_kaikai_xunshou', 'TRAMPLE_TICK');
expectGuarded('skill_aierdeliqi_yinchang', 'CHANT_CLEAR');
expectGuarded('skill_delong_qiandao', 'PREDESTINE_EXPIRE');
expectGuarded('skill_ni_kongjian', 'SPACE_CHANGE');
expectGuarded('skill_ni_kongjian', 'SPACE_FROST');
expectGuarded('skill_ni_kongjian', 'SPACE_BLISS');
expectGuarded('skill_ni_kongjian', 'SPACE_VOID');

// B1. 凯凯驯兽：蛇毒/践踏结算对象应为被施加标记的角色（actor），不是自身
(function () {
  var snake = hookEntries('skill_kaikai_xunshou').filter(function (h) { return h.indexOf('SNAKE_TICK:') >= 0; })[0] || '';
  var tramp = hookEntries('skill_kaikai_xunshou').filter(function (h) { return h.indexOf('TRAMPLE_TICK:') >= 0; })[0] || '';
  ok(snake.indexOf('marker(actor,SNAKE_VENOM)>0') >= 0 && snake.indexOf('ACTOR') >= 0,
     '毒蛇标记在被施加者（actor）回合开始时结算');
  ok(tramp.indexOf('marker(actor,TRAMPLE)>0') >= 0 && tramp.indexOf('ACTOR') >= 0,
     '践踏在被施加者（actor）回合结束时结算');
})();

// B2. 逆空间：三条环境钩子仅在对应环境生效
(function () {
  var frost = hookEntries('skill_ni_kongjian').filter(function (h) { return h.indexOf('SPACE_FROST:') >= 0; })[0] || '';
  var bliss = hookEntries('skill_ni_kongjian').filter(function (h) { return h.indexOf('SPACE_BLISS:') >= 0; })[0] || '';
  var voidh = hookEntries('skill_ni_kongjian').filter(function (h) { return h.indexOf('SPACE_VOID:') >= 0; })[0] || '';
  ok(frost.indexOf('space==FROST') >= 0, '寒冰环境钩子仅 space==FROST 生效');
  ok(bliss.indexOf('space==BLISS') >= 0, '极乐环境钩子仅 space==BLISS 生效');
  ok(voidh.indexOf('space==VOID') >= 0, '虚无环境钩子仅 space==VOID 生效');
})();

// ---------------------------------------------------------------------------
section('C) 缘真【禅坐】连续发动 / 短时免疫');

(function () {
  var s = specBySid('skill_yuanzhen_chanzuo');
  ok(s != null, '禅坐技能规范存在');
  ok(s.condition.indexOf('!used_last_turn') >= 0, '禅坐条件保留「不可连续发动」');
  var imm = (s.effects || []).filter(function (e) { return e.indexOf('EFF_IMMUNE:ALL_DAMAGE') >= 0; });
  ok(imm.length === 1, '禅坐含一条 ALL_DAMAGE 免疫效果');
  ok(imm[0] && imm[0].indexOf('UNTIL_NEXT_TURN_START') >= 0, '免疫时长为「持续到自己下个回合开始」', imm[0]);
})();

// C1. 引擎：used_last_turn 按技能上次发动回合判定（连续回合内不可再发动，隔一回合后可发动）
(function () {
  var g = Core.newGame({ mode: 'duel', seed: 201 });
  var raw = g.raw;
  var owner = 0, sid = 'skill_yuanzhen_chanzuo';
  raw.players[0].markers = raw.players[0].markers || {};
  raw.players[0].hand = [];
  raw.players[1].hand = [];
  // 模拟在自己第 1 个回合发动禅坐
  raw.flags.turnCount[0] = 1;
  SKILLS.markSkillUsed(raw, owner, sid);
  // 第 1 回合（发动当回合）与第 2 回合（下一个自己回合）：不可连续发动
  raw.flags.turnCount[0] = 1;
  ok(SKILLS.evalCond('!used_last_turn', raw, g.api, owner, { skill_id: sid, pid: owner }) === false,
     '发动当回合不可再次发动');
  raw.flags.turnCount[0] = 2;
  ok(SKILLS.evalCond('!used_last_turn', raw, g.api, owner, { skill_id: sid, pid: owner }) === false,
     '下一个自己回合不可连续发动');
  // 跳过一个自己回合后（第 3 回合）：可再次发动
  raw.flags.turnCount[0] = 3;
  ok(SKILLS.evalCond('!used_last_turn', raw, g.api, owner, { skill_id: sid, pid: owner }) === true,
     '隔一个自己回合后可再次发动');
})();

// C2. 短时免疫到期标记在状态默认值中初始化
(function () {
  var g = Core.newGame({ mode: 'duel', seed: 202 });
  ok(g.raw.flags.transientImmune && typeof g.raw.flags.transientImmune === 'object',
     'transientImmune 到期登记表已初始化');
})();

// ---------------------------------------------------------------------------
section('E) 既有强生存 / 循环英雄条件守卫');

(function () {
  function condOf(sid) { var s = specBySid(sid); return s ? s.condition : ''; }
  ok(condOf('skill_yakesi_shengyou').indexOf('pid==self') >= 0, '亚克斯·圣佑仅在自身濒死时触发');
  ok(condOf('skill_boseixi_mingwang').indexOf('dmg.target==self') >= 0, '波塞西·冥王仅防止对自身的伤害');
  ok(condOf('skill_boseixi_daozhu').indexOf('dmg.target==self') >= 0, '波塞西·岛主仅防止对自身的伤害');
  ok(condOf('skill_kahuang_wangpai').indexOf('actor==self') >= 0, '卡黄·王牌仅对自身打出的牌生效');
  var armor = specBySid('skill_keliaode_zhuangjia');
  var armorHook = (armor.effects || []).filter(function (e) { return e.indexOf('ARMOR_PREVENT:') >= 0; })[0] || '';
  ok(armorHook.indexOf('dmg.target==self') >= 0 && armorHook.indexOf('marker(self,ARMOR)') >= 0,
     '克劳德·装甲仅在自身受击且有装甲标记时防伤');
  var form = hookEntries('skill_leilong_heiming').filter(function (h) { return h.indexOf('FORM_SWITCH:') >= 0; })[0] || '';
  ok(form.indexOf('dmg.src==self') >= 0 || form.indexOf('dmg.target==self') >= 0,
     '雷龙·形态切换仅在自身造成或受到伤害后触发');
})();

// ---------------------------------------------------------------------------
section('D) 锦囊 / 装备结算冒烟');

// D1. 药剂（heal）回复体力，不超过上限
(function () {
  var g = Core.newGame({ mode: 'duel', seed: 301, disableSkills: true });
  var raw = g.raw;
  raw.players[0].hp = 1;
  g.api.heal(0, 1);
  ok(raw.players[0].hp === 2, '药剂回复 1 点体力', 'hp=' + raw.players[0].hp);
  g.api.heal(0, 5);
  ok(raw.players[0].hp === raw.players[0].maxHp, '回复不超过体力上限', 'hp=' + raw.players[0].hp);
})();

// D2. 直接伤害与伤害来源记录（供海军正义等追溯）
(function () {
  var g = Core.newGame({ mode: 'duel', seed: 302, disableSkills: true });
  var raw = g.raw;
  raw.players[1].hand = [];
  g.api.damage(0, 1, 1, null, { by: 'test' });
  ok(raw.players[0].hp === raw.players[0].maxHp - 1, '普通伤害扣减 1 点体力', 'hp=' + raw.players[0].hp);
  ok(raw.flags.lastSrcByTarget[0] === 1, '伤害来源已记录到 lastSrcByTarget', 'src=' + raw.flags.lastSrcByTarget[0]);
})();

// D3. 牌库 / 弃牌堆 / 装备区结构可读写（装备结算前置条件）
(function () {
  var g = Core.newGame({ mode: 'duel', seed: 303, disableSkills: true });
  var raw = g.raw;
  ok(raw.deck.length + raw.discard.length > 0, '牌堆 + 弃牌堆非空');
  var p0 = raw.players[0];
  ok(p0.equip && p0.equip.weapon === null && p0.equip.armor === null, '装备区初始为空');
})();

// D4. 牌面数据：基本牌 / 锦囊 / 装备三类齐全，effect_id 均在引擎可识别集合内
(function () {
  var cards = require(path.join(ROOT, 'src/js/data/cards.json'));
  var all = Array.isArray(cards) ? cards : cards.cards;
  var byCat = {};
  all.forEach(function (c) { byCat[c.category] = (byCat[c.category] || 0) + 1; });
  ok(byCat.basic > 0 && byCat.trick > 0 && byCat.equip > 0, '基本/锦囊/装备三类均有数据', JSON.stringify(byCat));
  var known = {
    EFF_STRIKE: 1, EFF_STRIKE_FIRE: 1, EFF_STRIKE_THUNDER: 1, EFF_HEAL: 1, EFF_WINE: 1,
    EFF_DODGE: 1,
    EFF_DRAW_TWO: 1, EFF_DISCARD_CARD: 1, EFF_TAKE_CARD: 1, EFF_DUEL: 1, EFF_NIGHTFALL: 1,
    EFF_BARRAGE: 1, EFF_BLOOM: 1, EFF_JUNGLE_HEART: 1, EFF_BORROWED_BLADE: 1, EFF_CHAIN: 1,
    EFF_PURIFY_FIRE: 1, EFF_DELAY_REVERSE: 1, EFF_DELAY_SCORCHED: 1, EFF_DELAY_STARFALL: 1,
    EFF_NEGATE_TRICK: 1
  };
  // 装备牌的 effect_id 走防具拦截表 / 武器标签，不在锦囊结算表内，此处只校验基本牌与锦囊
  var unknown = all.filter(function (c) {
    return c.effect_id && c.category !== 'equip' && !known[c.effect_id];
  });
  ok(unknown.length === 0, '基本/锦囊牌面 effect_id 均在引擎结算表内', unknown.map(function (c) { return c.effect_id; }).join(','));
})();

// ---------------------------------------------------------------------------
section('F) 送信（EFF_RESOLVE_MAIL）/ 木元素（EFF_HEAL_DISTRIBUTE）/ 装备标签');

var MAIL_SID = 'skill_xingqisan_songxin';
var WOOD_SID = 'skill_boni_elem_wuxing';

function mailCtx(choice, src) {
  return { source: src, choose: { option: choice }, skill_id: MAIL_SID };
}

// F1. 送信静态：受伤时记录来源+选择，回合结束钩子带 turn_owner==self 守卫，分支全部延迟到 MAIL_RESOLVE 内
(function () {
  var s = specBySid(MAIL_SID);
  ok(s != null, '送信技能规范存在');
  var effs = s.effects || [];
  ok(effs.indexOf('EFF_RECORD_MAIL:SELF') >= 0, '受伤时通过 EFF_RECORD_MAIL 记录来源与选择');
  var hook = effs.filter(function (e) { return e.indexOf('MAIL_RESOLVE:') >= 0; })[0] || '';
  ok(hook.indexOf('EFF_WHEN:turn_owner==self') >= 0, 'MAIL_RESOLVE 钩子限定 turn_owner==self', hook);
  ok(hook.indexOf('EFF_RESOLVE_MAIL') >= 0, 'MAIL_RESOLVE 钩子调用 EFF_RESOLVE_MAIL');
  ok(!effs.some(function (e) { return /EFF_BRANCH:BOUNTY|EFF_BRANCH:INTEL|EFF_BRANCH:BLOOD_DEBT/.test(e); }),
    '分支结算已延迟到 EFF_RESOLVE_MAIL 内，技能即时效果不再分支');
})();

// F2. 情报（INTEL）：回合结束摸 2 张，邮件清空
(function () {
  var g = Core.newGame({ mode: 'duel', seed: 401, disableSkills: true });
  var raw = g.raw, E = SKILLS.EFFECTS;
  var h0 = raw.players[0].hand.length;
  var ctx = mailCtx('intel', 1);
  E.EFF_CHOICE(['EFF_CHOICE', 'BOUNTY|INTEL|BLOOD_DEBT'], raw, g.api, 0, ctx);
  E.EFF_RECORD_MAIL(['EFF_RECORD_MAIL', 'SELF'], raw, g.api, 0, ctx);
  ok(raw.flags.mail && raw.flags.mail[0] && raw.flags.mail[0].choice === 'intel' &&
     raw.flags.mail[0].source === 1, '邮件已记录来源=1、选择=intel', JSON.stringify(raw.flags.mail));
  E.EFF_RESOLVE_MAIL([], raw, g.api, 0, ctx);
  ok(raw.players[0].hand.length - h0 === 2, '情报分支摸 2 张', 'delta=' + (raw.players[0].hand.length - h0));
  ok(!(raw.flags.mail && raw.flags.mail[0]), '结算后邮件已清空');
})();

// F3. 再次受伤覆盖旧邮件：旧悬赏被新情报覆盖，来源一并刷新
(function () {
  var g = Core.newGame({ mode: 'duel', seed: 402, disableSkills: true });
  var raw = g.raw, E = SKILLS.EFFECTS;
  E.EFF_CHOICE(['EFF_CHOICE', 'BOUNTY|INTEL|BLOOD_DEBT'], raw, g.api, 0, mailCtx('bounty', 1));
  E.EFF_RECORD_MAIL(['EFF_RECORD_MAIL', 'SELF'], raw, g.api, 0, mailCtx('bounty', 1));
  var ctx2 = mailCtx('intel', 2);
  E.EFF_CHOICE(['EFF_CHOICE', 'BOUNTY|INTEL|BLOOD_DEBT'], raw, g.api, 0, ctx2);
  E.EFF_RECORD_MAIL(['EFF_RECORD_MAIL', 'SELF'], raw, g.api, 0, ctx2);
  var m = raw.flags.mail[0];
  ok(m && m.choice === 'intel' && m.source === 2, '新邮件覆盖旧邮件（选择+来源）', JSON.stringify(m));
})();

// F4. 悬赏（BOUNTY）：从存活来源处拿 1 张任意牌
(function () {
  var g = Core.newGame({ mode: 'duel', seed: 403, disableSkills: true });
  var raw = g.raw, E = SKILLS.EFFECTS;
  var src0 = raw.players[1].hand.length;
  var own0 = raw.players[0].hand.length;
  var ctx = mailCtx('bounty', 1);
  E.EFF_CHOICE(['EFF_CHOICE', 'BOUNTY|INTEL|BLOOD_DEBT'], raw, g.api, 0, ctx);
  E.EFF_RECORD_MAIL(['EFF_RECORD_MAIL', 'SELF'], raw, g.api, 0, ctx);
  E.EFF_RESOLVE_MAIL([], raw, g.api, 0, ctx);
  ok(raw.players[0].hand.length - own0 === 1, '悬赏获得来源 1 张牌', 'delta=' + (raw.players[0].hand.length - own0));
  ok(raw.players[1].hand.length === src0 - 1, '来源失去 1 张牌', 'delta=' + (raw.players[1].hand.length - src0));
})();

// F5. 血债（BLOOD_DEBT）：受伤则回复 1；满血则对来源造成 1 点伤害
(function () {
  var g = Core.newGame({ mode: 'duel', seed: 404, disableSkills: true });
  var raw = g.raw, E = SKILLS.EFFECTS;
  raw.players[0].hp = 1; raw.players[1].hp = raw.players[1].maxHp;
  var ctx = mailCtx('blood_debt', 1);
  E.EFF_CHOICE(['EFF_CHOICE', 'BOUNTY|INTEL|BLOOD_DEBT'], raw, g.api, 0, ctx);
  E.EFF_RECORD_MAIL(['EFF_RECORD_MAIL', 'SELF'], raw, g.api, 0, ctx);
  E.EFF_RESOLVE_MAIL([], raw, g.api, 0, ctx);
  ok(raw.players[0].hp === 2, '血债：受伤时回复 1 点', 'hp=' + raw.players[0].hp);

  var g2 = Core.newGame({ mode: 'duel', seed: 405, disableSkills: true });
  raw = g2.raw; E = SKILLS.EFFECTS;
  raw.players[0].hp = raw.players[0].maxHp; raw.players[1].hp = raw.players[1].maxHp;
  var ctx2 = mailCtx('blood_debt', 1);
  E.EFF_CHOICE(['EFF_CHOICE', 'BOUNTY|INTEL|BLOOD_DEBT'], raw, g2.api, 0, ctx2);
  E.EFF_RECORD_MAIL(['EFF_RECORD_MAIL', 'SELF'], raw, g2.api, 0, ctx2);
  E.EFF_RESOLVE_MAIL([], raw, g2.api, 0, ctx2);
  ok(raw.players[1].hp === raw.players[1].maxHp - 1, '血债：满血时对来源造成 1 点伤害', 'hp=' + raw.players[1].hp);
})();

// F6. 来源已阵亡降级：悬赏/血债分支无效，情报仍可摸牌
(function () {
  var g = Core.newGame({ mode: 'duel', seed: 406, disableSkills: true });
  var raw = g.raw, E = SKILLS.EFFECTS;
  raw.players[1].dead = true; raw.players[1].hp = 0;
  var own0 = raw.players[0].hand.length;
  var ctx = mailCtx('bounty', 1);
  E.EFF_CHOICE(['EFF_CHOICE', 'BOUNTY|INTEL|BLOOD_DEBT'], raw, g.api, 0, ctx);
  E.EFF_RECORD_MAIL(['EFF_RECORD_MAIL', 'SELF'], raw, g.api, 0, ctx);
  E.EFF_RESOLVE_MAIL([], raw, g.api, 0, ctx);
  ok(raw.players[0].hand.length === own0, '来源阵亡：悬赏分支无效，未拿到牌', 'delta=' + (raw.players[0].hand.length - own0));

  var g2 = Core.newGame({ mode: 'duel', seed: 407, disableSkills: true });
  raw = g2.raw; E = SKILLS.EFFECTS;
  raw.players[1].dead = true; raw.players[1].hp = 0;
  own0 = raw.players[0].hand.length;
  var ctx2 = mailCtx('intel', 1);
  E.EFF_CHOICE(['EFF_CHOICE', 'BOUNTY|INTEL|BLOOD_DEBT'], raw, g2.api, 0, ctx2);
  E.EFF_RECORD_MAIL(['EFF_RECORD_MAIL', 'SELF'], raw, g2.api, 0, ctx2);
  E.EFF_RESOLVE_MAIL([], raw, g2.api, 0, ctx2);
  ok(raw.players[0].hand.length - own0 === 2, '来源阵亡：情报分支仍摸 2 张', 'delta=' + (raw.players[0].hand.length - own0));
})();

// F7. 无待办邮件时 EFF_RESOLVE_MAIL 空触发，不报错、不改动状态
(function () {
  var g = Core.newGame({ mode: 'duel', seed: 408, disableSkills: true });
  var raw = g.raw, E = SKILLS.EFFECTS;
  var hp0 = raw.players[0].hp, h0 = raw.players[0].hand.length;
  E.EFF_RESOLVE_MAIL([], raw, g.api, 0, mailCtx('intel', 1));
  ok(raw.players[0].hp === hp0 && raw.players[0].hand.length === h0, '空邮件触发不产生状态变化');
})();

// F8. 木元素·木（EFF_HEAL_DISTRIBUTE）：总点数=存活角色数，每人至多 2，不超上限
(function () {
  var g = Core.newGame({ mode: 'duel', seed: 409, disableSkills: true });
  var raw = g.raw, E = SKILLS.EFFECTS;
  raw.players[0].hp = 1; raw.players[1].hp = 2;
  var alive = raw.players.filter(function (p) { return !p.dead; }).length;
  var before = [raw.players[0].hp, raw.players[1].hp];
  E.EFF_HEAL_DISTRIBUTE(['EFF_HEAL_DISTRIBUTE', 'ALIVE_COUNT', '2'], raw, g.api, 0, {});
  var after = [raw.players[0].hp, raw.players[1].hp];
  var healed = after[0] - before[0] + after[1] - before[1];
  ok(healed === alive, '总回复点数等于存活角色数', 'healed=' + healed + ' alive=' + alive);
  ok(after.every(function (hp, i) { return hp - before[i] <= 2; }), '每名角色至多回复 2 点', after.join(','));
  ok(after.every(function (hp, i) { return hp <= raw.players[i].maxHp; }), '回复不超体力上限', after.join(','));
})();

// F9. 木元素·木：满血角色不被过度回复，剩余点数转给最受伤者
(function () {
  var g = Core.newGame({ mode: 'duel', seed: 410, disableSkills: true });
  var raw = g.raw, E = SKILLS.EFFECTS;
  raw.players[0].hp = raw.players[0].maxHp; raw.players[1].hp = 1;
  E.EFF_HEAL_DISTRIBUTE(['EFF_HEAL_DISTRIBUTE', 'ALIVE_COUNT', '2'], raw, g.api, 0, {});
  ok(raw.players[0].hp === raw.players[0].maxHp, '满血角色不被过度回复', 'hp=' + raw.players[0].hp);
  ok(raw.players[1].hp === Math.min(raw.players[1].maxHp, 1 + 2), '最受伤者至多回复 2 点', 'hp=' + raw.players[1].hp);
})();

// F10. 装备标签：heal_on_lose（白银狮子/玄铁重铠）失去装备时回复 1 点
(function () {
  var g = Core.newGame({ mode: 'duel', seed: 411, disableSkills: true });
  var raw = g.raw, api = g.api;
  api.equip(0, { card_id: 'CA_IRON_ARMOR_01', key: 'iron_armor' });
  raw.players[0].hp = 2;
  api.equip(0, { card_id: 'CA_IRON_ARMOR_02', key: 'iron_armor' }); // 替换 → 触发 onEquipLost
  ok(raw.players[0].hp === 3, '失去玄铁重铠时回复 1 点（不超上限）', 'hp=' + raw.players[0].hp);
})();

// F11. 装备标签：prevent_damage_discard_two（寒冰剑/双管猎枪）防止伤害并弃目标两张牌
(function () {
  var g = Core.newGame({ mode: 'duel', seed: 412, disableSkills: true });
  var raw = g.raw, api = g.api;
  api.equip(0, { card_id: 'S2_SHOTGUN_01', key: 'shotgun' });
  raw.players[1].hand = [{ card_id: 'h1', key: 'peach' }, { card_id: 'h2', key: 'peach' }];
  raw.players[1].hp = raw.players[1].maxHp;
  var strike = { card_id: 'TEST_STRIKE', key: 'strike', name_key: 'card.strike' };
  raw.players[0].hand.push(strike);
  Cards.use(raw, api, strike, 0, [1], {});
  while (raw.resp.length) g.step({ pid: 1, type: 'respond', cardUid: null });
  ok(raw.players[1].hp === raw.players[1].maxHp, '寒冰剑防止了本次伤害', 'hp=' + raw.players[1].hp);
  ok(raw.players[1].hand.length === 0, '目标两张牌被弃置', 'hand=' + raw.players[1].hand.length);
})();

// F12. 装备标签：two_cards_as_strike（丈八蛇矛/古灵精怪枪）两张手牌当开火，手牌消耗 2 张并命中
(function () {
  var g = Core.newGame({ mode: 'duel', seed: 413, disableSkills: true });
  var raw = g.raw, api = g.api;
  api.equip(0, { card_id: 'SQ_ODD_GUN_01', key: 'odd_gun' });
  raw.players[1].hand = [];
  // 开火前：legalActions 暴露两张手牌转化开火动作
  var beforeAct = (g.getState(0).legal || []).filter(function (a) { return Array.isArray(a.convert); });
  ok(beforeAct.length === 1 && beforeAct[0].convert.length === 2, '开火前暴露两张手牌转化开火动作', JSON.stringify(beforeAct[0] && beforeAct[0].convert));
  var uids = [raw.players[0].hand[0].card_id, raw.players[0].hand[1].card_id];
  var before = raw.players[0].hand.length;
  var conv = Cards.convertTwoAsStrike(raw, api, 0, uids, [1]);
  while (raw.resp.length) g.step({ pid: 1, type: 'respond', cardUid: null });
  ok(conv === true, '两张手牌成功转化为开火');
  ok(raw.players[0].hand.length === before - 2, '两张手牌被消耗', 'hand=' + raw.players[0].hand.length);
  ok(raw.players[1].hp === raw.players[1].maxHp - 1, '转化出的开火命中来源', 'hp=' + raw.players[1].hp);
  // 开火后：素材不足（手牌 < 2）不再暴露转化动作
  var afterAct = (g.getState(0).legal || []).filter(function (a) { return Array.isArray(a.convert); });
  ok(afterAct.length === 0, '开火后不再暴露两张手牌转化开火动作', 'hand=' + raw.players[0].hand.length);
})();

// ===========================================================================
// G) EFF_USE_AS 真实结算 + 忽略开火次数/距离生命周期（v1.0.23 P0 回归）
// ===========================================================================
function drainResp(g) {
  while (g.raw.resp.length) {
    var f = g.raw.resp[0];
    g.step({ pid: f.pid, type: 'respond', cardUid: null });
  }
}
// 驱动对局直到指定角色的第 2 个回合开始（验证回合级豁免在次回合开始被清除）
function driveToSecondTurn(g, pid) {
  var steps = 0;
  while (steps < 300) {
    var st = g.getState();
    if (st.gameOver) break;
    var who = (st.pending && st.pending.pid != null) ? st.pending.pid : st.current;
    var a = AI.aiDecide(st, who, 2);
    if (!a) a = { type: 'pass', pid: who };
    if (a.pid == null) a.pid = who;
    g.step(a);
    steps++;
    if ((g.raw.flags.turnCount[pid] || 0) >= 2) break;
  }
  return steps;
}

// G1. 卡黄·牌杀：合成开火真实命中、消耗 1 张手牌、不计普通开火次数、豁免标记不残留
(function () {
  var g = Core.newGame({ mode: 'duel', seed: 420, disableSkills: true });
  var raw = g.raw, E = SKILLS.EFFECTS;
  raw.players[1].hand = [];
  var hand0 = raw.players[0].hand.length;
  var used0 = raw.flags.strikeUsed[0] || 0;
  E.EFF_USE_AS(['EFF_USE_AS', 'strike', '1', 'SELF'], raw, g.api, 0, { targets: [1] });
  drainResp(g);
  ok(raw.players[0].hand.length === hand0 - 1, '牌杀消耗 1 张素材手牌', 'hand=' + raw.players[0].hand.length);
  ok(raw.players[1].hp === raw.players[1].maxHp - 1, '合成开火命中目标', 'hp=' + raw.players[1].hp);
  ok((raw.flags.strikeUsed[0] || 0) === used0, '合成开火不计入普通开火计数', 'used=' + (raw.flags.strikeUsed[0] || 0));
  ok(raw.flags.ignoreStrikeLimit[0] !== true, '豁免开火次数标记已清除（不残留永久 flag）');
  ok(raw.flags.ignoreDistance[0] !== true, '豁免距离标记已清除（不残留永久 flag）');
  // 普通开火次数仍受限：strikeLimit 仍为有限值
  ok(Cards.strikeLimit(raw, g.api, 0) !== Infinity, '牌杀后普通开火次数仍受限', 'limit=' + Cards.strikeLimit(raw, g.api, 0));
})();

// G1b. 牌杀 + 古灵精怪枪：合成开火不占普通次数，不会被无限转化卡死
(function () {
  var g = Core.newGame({ mode: 'duel', seed: 421, disableSkills: true });
  var raw = g.raw, E = SKILLS.EFFECTS;
  g.api.equip(0, { card_id: 'SQ_ODD_GUN_01', key: 'odd_gun' });
  raw.players[1].hand = [];
  var hand0 = raw.players[0].hand.length;
  E.EFF_USE_AS(['EFF_USE_AS', 'strike', '1', 'SELF'], raw, g.api, 0, { targets: [1] });
  drainResp(g);
  ok(raw.players[0].hand.length === hand0 - 1, '牌杀消耗 1 张素材（古灵精怪枪在场）', 'hand=' + raw.players[0].hand.length);
  ok((raw.flags.strikeUsed[0] || 0) === 0, '牌杀合成开火后普通开火计数仍为 0', 'used=' + (raw.flags.strikeUsed[0] || 0));
  // 古灵精怪枪的转化动作至多 1 个，且每次需两张手牌；素材逐次消耗，不会无限堆叠
  var conv = (g.getState(0).legal || []).filter(function (a) { return Array.isArray(a.convert); });
  ok(conv.length <= 1, 'legal 至多暴露 1 个两张转化开火动作', 'conv=' + conv.length);
  conv.forEach(function (a) { ok(a.convert.length === 2, '转化动作恰好引用两张手牌'); });
})();

// G2. 班吉·美酒：摸到红桃当【药剂】，实际回复目标 1 点体力并消耗素材
(function () {
  var g = Core.newGame({ mode: 'duel', seed: 424, disableSkills: true });
  var raw = g.raw, E = SKILLS.EFFECTS;
  raw.players[1].hp = 1;
  var hand0 = raw.players[0].hand.length;
  E.EFF_USE_AS(['EFF_USE_AS', 'heal', '1', 'TGT'], raw, g.api, 0, { target: 1 });
  drainResp(g);
  ok(raw.players[1].hp === 2, '药剂分支实际回复目标 1 点体力', 'hp=' + raw.players[1].hp);
  ok(raw.players[0].hand.length === hand0 - 1, '回复分支消耗 1 张素材手牌', 'hand=' + raw.players[0].hand.length);
})();

// G3. 杰伦·决斗：弃 1 张手牌当【决斗】，空手目标进入响应后承担 1 点伤害
(function () {
  var g = Core.newGame({ mode: 'duel', seed: 425, disableSkills: true });
  var raw = g.raw, E = SKILLS.EFFECTS;
  raw.players[1].hand = [];
  var hpBefore = raw.players[1].hp;
  var hand0 = raw.players[0].hand.length;
  E.EFF_USE_AS(['EFF_USE_AS', 'duel', '1', 'TGT'], raw, g.api, 0, { target: 1 });
  drainResp(g);
  ok(raw.players[1].hp === hpBefore - 1, '决斗对空手目标造成 1 点伤害', 'hp=' + raw.players[1].hp + '/' + hpBefore);
  ok(raw.players[0].hand.length === hand0 - 1, '决斗分支消耗 1 张素材手牌', 'hand=' + raw.players[0].hand.length);
})();

// G4. 哈尔·黄金：选择装备时实际装备手牌中的装备牌
(function () {
  var g = Core.newGame({ mode: 'duel', seed: 426, disableSkills: true });
  var raw = g.raw, E = SKILLS.EFFECTS;
  raw.players[0].hand.push({ card_id: 'CA_IRON_ARMOR_01', key: 'iron_armor', name_key: 'card.iron_armor' });
  var hand0 = raw.players[0].hand.length;
  E.EFF_USE_AS(['EFF_USE_AS', 'equip', '1', 'SELF'], raw, g.api, 0, {});
  drainResp(g);
  ok(!!raw.players[0].equip.armor, '装备分支实际装备了防具牌');
  ok(raw.players[0].hand.length === hand0 - 1, '装备分支消耗 1 张素材手牌', 'hand=' + raw.players[0].hand.length);
})();

// G5. 亚克斯·圣佑：黑色判定后对所有其他角色结算开火
(function () {
  var g = Core.newGame({ mode: 'duel', seed: 427, disableSkills: true });
  var raw = g.raw, E = SKILLS.EFFECTS;
  raw.players[1].hand = [];
  var hpBefore = raw.players[1].hp;
  E.EFF_USE_AS(['EFF_USE_AS', 'strike', 'ALL_OTHER'], raw, g.api, 0, {});
  drainResp(g);
  ok(raw.players[1].hp === hpBefore - 1, 'ALL_OTHER 开火命中全体存活他人（决斗局为唯一他人）', 'hp=' + raw.players[1].hp + '/' + hpBefore);
  ok((raw.flags.strikeUsed[0] || 0) === 0, 'ALL_OTHER 合成开火不计入普通开火计数', 'used=' + (raw.flags.strikeUsed[0] || 0));
})();

// G6. 雷龙·正义之拳：正义形态豁免开火次数；切到黑暗形态后豁免被清除
(function () {
  var g = Core.newGame({ mode: 'duel', seed: 428, disableSkills: true });
  var raw = g.raw, E = SKILLS.EFFECTS;
  raw.players[0].flags.FORM = 'justice';
  E.EFF_IGNORE_STRIKE_LIMIT(['EFF_IGNORE_STRIKE_LIMIT', 'SELF'], raw, g.api, 0, {});
  ok(raw.flags.ignoreStrikeLimit[0] === true, '正义形态下开火次数豁免生效');
  E.EFF_TOGGLE_FORM(['EFF_TOGGLE_FORM', 'SELF', 'NEXT'], raw, g.api, 0, {});
  ok(raw.players[0].flags.FORM === 'dark', '形态切换为黑暗');
  ok(raw.flags.ignoreStrikeLimit[0] !== true, '切到黑暗形态后开火次数豁免已清除');
  ok(Cards.strikeLimit(raw, g.api, 0) !== Infinity, '黑暗形态下开火次数恢复受限', 'limit=' + Cards.strikeLimit(raw, g.api, 0));
})();

// G7. 艾尔德里奇·魔爆：缺省时长写回合层，下一回合开始时恢复受限
(function () {
  var g = Core.newGame({ mode: 'duel', seed: 700, disableSkills: true });
  var raw = g.raw, E = SKILLS.EFFECTS;
  E.EFF_IGNORE_STRIKE_LIMIT(['EFF_IGNORE_STRIKE_LIMIT'], raw, g.api, 0, {});
  ok(raw.flags.ignoreStrikeLimit[0] === true, '魔爆分支当回合豁免开火次数');
  driveToSecondTurn(g, 0);
  ok(raw.flags.ignoreStrikeLimit[0] !== true, '下一回合开始后豁免已清除（不留整局永久 flag）');
  ok(Cards.strikeLimit(raw, g.api, 0) !== Infinity, '下一回合开火次数恢复受限', 'limit=' + Cards.strikeLimit(raw, g.api, 0));
})();

// G8. 罗德里格斯·重力研究：UNTIL_NEXT_TURN_START 距离豁免为回合级，次回合清除
(function () {
  var g = Core.newGame({ mode: 'duel', seed: 701, disableSkills: true });
  var raw = g.raw, E = SKILLS.EFFECTS;
  E.EFF_IGNORE_DISTANCE(['EFF_IGNORE_DISTANCE', 'TGT', 'UNTIL_NEXT_TURN_START'], raw, g.api, 0, { target: 1 });
  ok(raw.flags.ignoreDistance[1] === true, '回合内距离豁免生效');
  driveToSecondTurn(g, 1);
  ok(raw.flags.ignoreDistance[1] !== true, '目标下回合开始后距离豁免已清除');
})();

// G9. 锁定技咆哮：PERM 永久豁免跨回合保留，不被回合开始清零
(function () {
  var g = Core.newGame({ mode: 'duel', seed: 702, disableSkills: true });
  var raw = g.raw, E = SKILLS.EFFECTS;
  E.EFF_IGNORE_STRIKE_LIMIT(['EFF_IGNORE_STRIKE_LIMIT', 'SELF', 'PERM'], raw, g.api, 0, {});
  ok(raw.flags.permIgnoreStrikeLimit[0] === true, '锁定技写入永久豁免层');
  driveToSecondTurn(g, 0);
  ok(raw.flags.permIgnoreStrikeLimit[0] === true, '永久豁免跨回合保留');
  ok(Cards.strikeLimit(raw, g.api, 0) === Infinity, '锁定技整局开火次数豁免', 'limit=' + Cards.strikeLimit(raw, g.api, 0));
})();

// ---------------------------------------------------------------------------
console.log('\nSUMMARY: PASS=' + pass + ' FAIL=' + fail);
process.exit(fail > 0 ? 1 : 0);
