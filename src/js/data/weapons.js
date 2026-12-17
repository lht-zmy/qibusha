// 七步杀 · 武器牌数据（23 把：12 有立绘 + 11 生成立绘）
// 来源：tools/raw-weapons.json。name/range/season/desc(quote) 原文照搬；
// effect 为战棋描述改写后的可执行三国杀式装备效果

const WEAPONS = [
  {
    "id": "revolver",
    "name": "左轮手枪",
    "range": 3,
    "effect": "无额外效果",
    "desc": "西部人的第一课",
    "art": "assets/weapons/gen_revolver.jpg",
    "season": "s1"
  },
  {
    "id": "winchester",
    "name": "温彻斯特步枪",
    "range": 4,
    "effect": "无额外效果",
    "desc": "杠杆一拉，下一发就上膛",
    "art": "assets/weapons/gen_winchester.jpg",
    "season": "s1"
  },
  {
    "id": "sniper",
    "name": "猎鹿狙击枪",
    "range": 6,
    "effect": "你使用杀无距离限制（每回合限一次）",
    "desc": "全德尔塔镇最远的眼睛",
    "art": "assets/weapons/gen_sniper.jpg",
    "season": "s1"
  },
  {
    "id": "gatling",
    "name": "加特林机枪",
    "range": 3,
    "effect": "你的杀可额外指定一名目标",
    "desc": "扣住扳机就别想停下",
    "art": "assets/weapons/gen_gatling.jpg",
    "season": "s1"
  },
  {
    "id": "blowdart",
    "name": "淬毒吹箭",
    "range": 4,
    "effect": "你使用杀造成伤害后，摸一张牌（每回合限一次）",
    "desc": "一口气的事",
    "art": "assets/weapons/gen_blowdart.jpg",
    "season": "s2"
  },
  {
    "id": "holybell",
    "name": "忏悔圣铃",
    "range": 3,
    "effect": "你的回合结束时，可回复1点体力（每局限三次）",
    "desc": "铃声起，罪得赦",
    "art": "assets/weapons/gen_holybell.jpg",
    "season": "s3"
  },
  {
    "id": "flaregun",
    "name": "信号烟火枪",
    "range": 3,
    "effect": "你使用杀造成伤害后，摸一张牌（每回合限一次）",
    "desc": "让所有人都看见这一枪",
    "art": "assets/weapons/gen_flaregun.jpg",
    "season": "s5"
  },
  {
    "id": "laserbore",
    "name": "相位激光铳",
    "range": 5,
    "effect": "你使用杀无距离限制",
    "desc": "光不会被岛挡住",
    "art": "assets/weapons/gen_laserbore.jpg",
    "season": "s6"
  },
  {
    "id": "railgun",
    "name": "电磁轨道炮",
    "range": 3,
    "effect": "你使用杀伤害+1（每回合限一次）",
    "desc": "两发，够用了",
    "art": "assets/weapons/gen_railgun.jpg",
    "season": "s6"
  },
  {
    "id": "plasmacutter",
    "name": "等离子切割锯",
    "range": 2,
    "effect": "你使用杀造成伤害后，弃置目标一张手牌（每回合限一次）",
    "desc": "近距离才是我的主场",
    "art": "assets/weapons/gen_plasmacutter.jpg",
    "season": "s6"
  },
  {
    "id": "harpoon",
    "name": "捕鲸锚镖",
    "range": 4,
    "effect": "你使用杀时，目标不能用闪响应（每局限一次）",
    "desc": "鲸在哪里，镖就在哪里",
    "art": "assets/weapons/gen_harpoon.jpg",
    "season": "s7"
  },
  {
    "id": "crossbow",
    "name": "十字连弩",
    "range": 3,
    "effect": "你的杀可额外指定一名目标",
    "desc": "感受下三连杀的快感",
    "art": "assets/weapons/crossbow.jpg",
    "season": "s2"
  },
  {
    "id": "shotgun",
    "name": "双管猎枪",
    "range": 3,
    "effect": "你使用杀伤害+1（每回合限一次）",
    "desc": "装弹，瞄准，等等我打偏了",
    "art": "assets/weapons/shotgun.jpg",
    "season": "s2"
  },
  {
    "id": "weirdgun",
    "name": "古灵精怪枪",
    "range": 3,
    "effect": "你使用杀无距离限制（每回合限一次）",
    "desc": "向后射完向前射",
    "art": "assets/weapons/weirdgun.jpg",
    "season": "s2"
  },
  {
    "id": "holycross",
    "name": "圣十字架",
    "range": 3,
    "effect": "你的回合结束时，可回复1点体力（每局限三次）",
    "desc": "信仰，不灭",
    "art": "assets/weapons/holycross.jpg",
    "season": "s3"
  },
  {
    "id": "staff6",
    "name": "六环禅杖",
    "range": 2,
    "effect": "你的攻击范围+1，先手时杀伤害+1",
    "desc": "过桥禅杖落，坐石袈裟袒",
    "art": "assets/weapons/staff6.jpg",
    "season": "s3"
  },
  {
    "id": "wand",
    "name": "魔法权杖",
    "range": 3,
    "effect": "你使用杀时判定：红色此杀伤害+1",
    "desc": "火焰熊熊 Incendio",
    "art": "assets/weapons/wand.jpg",
    "season": "s3"
  },
  {
    "id": "timedbomb",
    "name": "定时炸弹",
    "range": 2,
    "effect": "你造成伤害后，可横置目标（每回合限一次）",
    "desc": "嗒嗒嗒，砰！",
    "art": "assets/weapons/timedbomb.jpg",
    "season": "s5"
  },
  {
    "id": "bloodeagle",
    "name": "嗜血之鹰",
    "range": 4,
    "effect": "你的体力值越低，杀伤害越高（最多+2）",
    "desc": "血液的力量让我强大",
    "art": "assets/weapons/bloodeagle.jpg",
    "season": "s5"
  },
  {
    "id": "wander",
    "name": "漫游左轮",
    "range": 4,
    "effect": "你每回合首次杀造成伤害后，摸一张牌",
    "desc": "在死亡中绽放华彩",
    "art": "assets/weapons/wander.jpg",
    "season": "s5"
  },
  {
    "id": "trident",
    "name": "海神三叉戟",
    "range": 3,
    "effect": "你的杀可多指一名目标或伤害+1（二选一）",
    "desc": "定海之力",
    "art": "assets/weapons/trident.jpg",
    "season": "s7"
  },
  {
    "id": "musket",
    "name": "制式火铳",
    "range": 3,
    "effect": "你造成伤害后，摸一张牌（每回合限一次）",
    "desc": "其声如雷，纸裂而石灰散为烟雾",
    "art": "assets/weapons/musket.jpg",
    "season": "s7"
  },
  {
    "id": "torpedo",
    "name": "鱼雷",
    "range": 3,
    "effect": "你使用杀时，目标横置且伤害+1（每局限两次）",
    "desc": "在隐秘中爆破",
    "art": "assets/weapons/torpedo.jpg",
    "season": "s7"
  }
];

module.exports = { WEAPONS };
