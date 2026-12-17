// 七步杀 · 英雄牌数据（自动生成，请勿手工改动）
// 来源：tools/raw-heroes.json（42 英雄）。title/name/hp/intro/quote 原文照搬；
// skills 为《七步之内》战棋技能到三国杀式结算原语的改写，详见 design/英雄技能改写对照.md

const HEROES = [
  {
    "id": "s2_builder",
    "season": "s2",
    "faction": "丛林秘宝",
    "title": "建造师",
    "name": "斐乐",
    "hp": 4,
    "skills": [
      {
        "id": "s2_builder_1",
        "name": "开拓",
        "text": "摸牌阶段，你摸三张牌，然后弃两张牌。",
        "trigger": "drawPhase",
        "effect": "摸三张牌，弃两张牌"
      },
      {
        "id": "s2_builder_2",
        "name": "建造",
        "text": "出牌阶段限一次，你可翻面，令一名其他角色到你的距离+1（至本回合结束）。",
        "trigger": "playPhase",
        "effect": "目标距离+1"
      }
    ],
    "intro": "坠机困于凯斯勒森林，被「林之子」救下，为野人部落筑起石屋。",
    "quote": "我将用我的心血构筑出最坚固的堡垒",
    "art": "assets/heroes/s2_builder.jpg"
  },
  {
    "id": "s2_adventurer",
    "season": "s2",
    "faction": "丛林秘宝",
    "title": "冒险家",
    "name": "杰斯",
    "hp": 4,
    "skills": [
      {
        "id": "s2_adventurer_1",
        "name": "伟大的冒险",
        "text": "准备阶段，你判定一次：红色摸两张牌，黑色失去1点体力。",
        "trigger": "turnStart",
        "effect": "判定，红色摸牌/黑色失去体力"
      }
    ],
    "intro": "天生热爱冒险，把冒险看作人生最大的乐趣，直到迷失在凯斯勒森林。",
    "quote": "冒险的过程就好像在吃未知的糖果",
    "art": "assets/heroes/s2_adventurer.jpg"
  },
  {
    "id": "s2_archaeologist",
    "season": "s2",
    "faction": "丛林秘宝",
    "title": "考古学家",
    "name": "雷洛",
    "hp": 4,
    "skills": [
      {
        "id": "s2_archaeologist_1",
        "name": "遗迹开掘",
        "text": "你造成1点伤害后，可摸一张牌（每回合限一次）。",
        "trigger": "dealingDamage",
        "effect": "摸一张牌"
      },
      {
        "id": "s2_archaeologist_2",
        "name": "遗迹探索",
        "text": "你计算与其他角色的距离时，距离-1（最小为1）。",
        "trigger": "passive",
        "effect": "你到其他角色距离-1"
      }
    ],
    "intro": "世界上最伟大的考古学家，怒潮神殿的发现者。",
    "quote": "猜猜我发现了什么了不得的遗迹！",
    "art": "assets/heroes/s2_archaeologist.jpg"
  },
  {
    "id": "s2_chieftain",
    "season": "s2",
    "faction": "丛林秘宝",
    "title": "帝首",
    "name": "克劳德",
    "hp": 4,
    "skills": [
      {
        "id": "s2_chieftain_1",
        "name": "军队开路",
        "text": "准备阶段，你可以摸一张牌，本回合你的杀可额外指定一名目标。",
        "trigger": "turnStart",
        "effect": "摸一张牌，杀可额外指定一名目标"
      },
      {
        "id": "s2_chieftain_2",
        "name": "伐木者",
        "text": "你每受到1点伤害后，本回合你的杀伤害+1（每回合限一次）。",
        "trigger": "damaged",
        "effect": "你的杀伤害+1"
      }
    ],
    "intro": "普林顿帝国最优秀的指挥官，率军出征凯斯勒森林，随行的还有「伐木者」机甲。",
    "quote": "破坏一切！",
    "art": "assets/heroes/s2_chieftain.jpg"
  },
  {
    "id": "s2_savage",
    "season": "s2",
    "faction": "丛林秘宝",
    "title": "野人",
    "name": "凯凯",
    "hp": 3,
    "skills": [
      {
        "id": "s2_savage_1",
        "name": "驯兽",
        "text": "准备阶段，你可以选择：摸一张牌，或弃置一名其他角色一张手牌。",
        "trigger": "turnStart",
        "effect": "摸一张牌或目标弃一张手牌"
      }
    ],
    "intro": "与野兽为伴长大的林之子副统领，只听吉吉的命令。",
    "quote": "跟随吉吉作战",
    "art": "assets/heroes/s2_savage.jpg"
  },
  {
    "id": "s2_shaman",
    "season": "s2",
    "faction": "丛林秘宝",
    "title": "萨满",
    "name": "古萨",
    "hp": 3,
    "skills": [
      {
        "id": "s2_shaman_1",
        "name": "养蛊",
        "text": "出牌阶段限一次，你可以横置一名其他角色。",
        "trigger": "playPhase",
        "effect": "目标横置"
      },
      {
        "id": "s2_shaman_2",
        "name": "蛰咬",
        "text": "你造成1点伤害后，可令目标弃置一张手牌（每回合限一次）。",
        "trigger": "dealingDamage",
        "effect": "目标弃一张手牌"
      },
      {
        "id": "s2_shaman_3",
        "name": "蛊药",
        "text": "出牌阶段限一次，你可弃一张手牌，回复1点体力。",
        "trigger": "playPhase",
        "effect": "弃一张手牌并回复1点体力"
      }
    ],
    "intro": "林之子部落的萨满，因丛林之心选择了吉吉而脱离部落。",
    "quote": "万能的丛林先知，吾以吾之血祭养您",
    "art": "assets/heroes/s2_shaman.jpg"
  },
  {
    "id": "s2_savageking",
    "season": "s2",
    "faction": "丛林秘宝",
    "title": "野人王",
    "name": "吉吉",
    "hp": 3,
    "skills": [
      {
        "id": "s2_savageking_1",
        "name": "野性本能",
        "text": "出牌阶段，你可以额外使用一张杀。",
        "trigger": "playPhase",
        "effect": "本回合可额外使用一张杀"
      },
      {
        "id": "s2_savageking_2",
        "name": "藤蔓",
        "text": "你受到1点伤害后，可令伤害来源本回合不能使用杀（每回合限一次）。",
        "trigger": "damaged",
        "effect": "目标本回合不能使用杀"
      },
      {
        "id": "s2_savageking_3",
        "name": "丛林之心",
        "text": "濒死时，你可以翻面并回复1点体力（每局限一次）。",
        "trigger": "dying",
        "effect": "翻面并回复1点体力"
      }
    ],
    "intro": "林之子第一位女首领，唯一被「丛林之心」认可的野人。",
    "quote": "森林…孕育生命，也带来危险",
    "art": "assets/heroes/s2_savageking.jpg"
  },
  {
    "id": "s3_priest",
    "season": "s3",
    "faction": "宗教与魔法",
    "title": "牧师",
    "name": "斐济",
    "hp": 4,
    "skills": [
      {
        "id": "s3_priest_1",
        "name": "圣光",
        "text": "出牌阶段限一次，你可弃一张手牌，令你与一名其他角色各回复1点体力。",
        "trigger": "playPhase",
        "effect": "双方各回复1点体力"
      },
      {
        "id": "s3_priest_2",
        "name": "魔焰",
        "text": "你累计回复3点体力后，本回合你使用杀伤害+1（每回合限一次）。",
        "trigger": "playPhase",
        "effect": "你的杀伤害+1"
      }
    ],
    "intro": "光明教会最年轻的光明牧师，因无法治愈波尼的心而陷入挣扎。",
    "quote": "圣光的力量到底能否治愈人心",
    "art": "assets/heroes/s3_priest.jpg"
  },
  {
    "id": "s3_paladin",
    "season": "s3",
    "faction": "宗教与魔法",
    "title": "圣骑士",
    "name": "亚克斯",
    "hp": 4,
    "skills": [
      {
        "id": "s3_paladin_1",
        "name": "圣盾",
        "text": "你免疫横置、翻面与弃置装备的效果。",
        "trigger": "passive",
        "effect": "免疫横置与翻面"
      },
      {
        "id": "s3_paladin_2",
        "name": "复活十字",
        "text": "濒死时，你可弃置全部装备并回复1点体力（每局限一次）。",
        "trigger": "dying",
        "effect": "弃置全部装备并回复1点体力"
      }
    ],
    "intro": "圣骑士团的中流砥柱，在教会与协会的战争中被「圣光」复活成行尸走肉。",
    "quote": "我的圣光在战争中腐朽",
    "art": "assets/heroes/s3_paladin.jpg"
  },
  {
    "id": "s3_monk",
    "season": "s3",
    "faction": "宗教与魔法",
    "title": "僧侣",
    "name": "缘真",
    "hp": 4,
    "skills": [
      {
        "id": "s3_monk_1",
        "name": "禅坐",
        "text": "准备阶段，你可以跳过本回合出牌阶段，本回合受到的伤害无效。",
        "trigger": "turnStart",
        "effect": "跳过出牌阶段，本回合免疫伤害"
      },
      {
        "id": "s3_monk_2",
        "name": "悟道",
        "text": "你每累计造成、受到或回复3点体力，摸两张牌（每回合限一次）。",
        "trigger": "passive",
        "effect": "摸两张牌"
      }
    ],
    "intro": "来自东方古寺的僧侣，17 岁踏上前往云间圣地的苦行。",
    "quote": "真教难仰，莫能一其旨归",
    "art": "assets/heroes/s3_monk.jpg"
  },
  {
    "id": "s3_bishop",
    "season": "s3",
    "faction": "宗教与魔法",
    "title": "光明主教",
    "name": "奥古斯都",
    "hp": 4,
    "skills": [
      {
        "id": "s3_bishop_1",
        "name": "信仰虹吸",
        "text": "其他角色每使用一张锦囊，你摸一张牌（每回合限一次）。",
        "trigger": "passive",
        "effect": "摸一张牌"
      },
      {
        "id": "s3_bishop_2",
        "name": "灵魂枷锁",
        "text": "出牌阶段限一次，你可以横置一名其他角色。",
        "trigger": "playPhase",
        "effect": "目标横置"
      },
      {
        "id": "s3_bishop_3",
        "name": "痛苦转化",
        "text": "你累计受到3点伤害后，下次受到的伤害改为回复体力（每局限一次）。",
        "trigger": "damaged",
        "effect": "下次伤害改为回复"
      }
    ],
    "intro": "存活两百余年的光明教会大主教，整个帝国的精神信仰。",
    "quote": "信仰是唯一不变的真理",
    "art": "assets/heroes/s3_bishop.jpg"
  },
  {
    "id": "s3_diviner",
    "season": "s3",
    "faction": "宗教与魔法",
    "title": "占卜师",
    "name": "卡尔娜",
    "hp": 4,
    "skills": [
      {
        "id": "s3_diviner_1",
        "name": "人卜",
        "text": "你可以失去1点体力，改判一次判定牌。",
        "trigger": "passive",
        "effect": "改判一次"
      },
      {
        "id": "s3_diviner_2",
        "name": "地卜",
        "text": "准备阶段，你可以失去1点体力，摸一张牌并查看一名其他角色一张手牌。",
        "trigger": "turnStart",
        "effect": "失去1点体力，摸牌并查看手牌"
      },
      {
        "id": "s3_diviner_3",
        "name": "天卜",
        "text": "你可以失去3点体力，令一名其他角色翻面（每局限一次）。",
        "trigger": "playPhase",
        "effect": "目标翻面"
      }
    ],
    "intro": "陨石中出生的「妖女」，无师自通的占卜天才。",
    "quote": "旦夕祸福，都能从占卜中得知",
    "art": "assets/heroes/s3_diviner.jpg"
  },
  {
    "id": "s3_archmage",
    "season": "s3",
    "faction": "宗教与魔法",
    "title": "魔法协会会长",
    "name": "艾尔德里奇",
    "hp": 4,
    "skills": [
      {
        "id": "s3_archmage_1",
        "name": "奥术飞弹",
        "text": "出牌阶段限一次，你可以失去1点体力，本回合你的杀伤害+1。",
        "trigger": "playPhase",
        "effect": "你的杀伤害+1"
      },
      {
        "id": "s3_archmage_2",
        "name": "魔爆术",
        "text": "出牌阶段限一次，你可弃两张牌，本回合杀可额外指定两名目标。",
        "trigger": "playPhase",
        "effect": "杀可额外指定两名目标"
      },
      {
        "id": "s3_archmage_3",
        "name": "奥术洪流",
        "text": "出牌阶段限一次，你可弃三张牌，对一名角色造成1点伤害并横置。",
        "trigger": "playPhase",
        "effect": "造成1点伤害并横置"
      }
    ],
    "intro": "男爵之子，从东方僧人处获得奥术迷言，创建魔法师协会以反抗教廷。",
    "quote": "圣光出自信仰，魔法出自本心",
    "art": "assets/heroes/s3_archmage.jpg"
  },
  {
    "id": "s3_elementalist",
    "season": "s3",
    "faction": "宗教与魔法",
    "title": "元素使",
    "name": "波尼",
    "hp": 4,
    "skills": [
      {
        "id": "s3_elementalist_1",
        "name": "五行元素",
        "text": "出牌阶段限一次，你可弃一张手牌，摸一张牌或横置一名其他角色。",
        "trigger": "playPhase",
        "effect": "摸一张牌或目标横置"
      },
      {
        "id": "s3_elementalist_2",
        "name": "元素区域",
        "text": "每回合限一次，你使用杀无距离限制。",
        "trigger": "passive",
        "effect": "使用杀无距离限制"
      }
    ],
    "intro": "被父亲献给主教的少女，逃出教会后在魔法师协会觉醒元素天赋。",
    "quote": "光明就是最腐朽的黑暗",
    "art": "assets/heroes/s3_elementalist.jpg"
  },
  {
    "id": "s5_prodigy",
    "season": "s5",
    "faction": "终极逆转",
    "title": "纨绔天才",
    "name": "广利",
    "hp": 4,
    "skills": [
      {
        "id": "s5_prodigy_1",
        "name": "纨绔的天才",
        "text": "你每失去1点体力，可以摸一张牌（每回合限一次）。",
        "trigger": "damaged",
        "effect": "摸一张牌"
      },
      {
        "id": "s5_prodigy_2",
        "name": "代码篡改",
        "text": "出牌阶段限一次，你可以横置一名其他角色。",
        "trigger": "playPhase",
        "effect": "目标横置"
      },
      {
        "id": "s5_prodigy_3",
        "name": "病毒入侵",
        "text": "你的体力值≤2时，其他角色不能使用锦囊。",
        "trigger": "passive",
        "effect": "其他角色不能使用锦囊"
      }
    ],
    "intro": "广茂集团太子爷，为救沉迷游戏的父亲而调查「终极逆转」。",
    "quote": "只有濒临灭亡才能领悟人生的真谛",
    "art": "assets/heroes/s5_prodigy.jpg"
  },
  {
    "id": "s5_gambler",
    "season": "s5",
    "faction": "终极逆转",
    "title": "赌徒",
    "name": "郭嘉",
    "hp": 4,
    "skills": [
      {
        "id": "s5_gambler_1",
        "name": "对赌·拼点",
        "text": "出牌阶段限一次，你与一名角色各判定一次，点数大者摸一张牌。",
        "trigger": "playPhase",
        "effect": "判定，点数大者摸一张牌"
      },
      {
        "id": "s5_gambler_2",
        "name": "对赌使用",
        "text": "你判定失败后，可以摸一张牌（每回合限一次）。",
        "trigger": "passive",
        "effect": "摸一张牌"
      },
      {
        "id": "s5_gambler_3",
        "name": "赌命",
        "text": "你的体力值=1时，你使用杀无距离限制且伤害+1。",
        "trigger": "passive",
        "effect": "杀无距离限制且伤害+1"
      }
    ],
    "intro": "以身入局的疯狂赌徒，第一届终极逆转大赛参赛者。",
    "quote": "用命来赌我的赌运就有 50%",
    "art": "assets/heroes/s5_gambler.jpg"
  },
  {
    "id": "s5_boxer",
    "season": "s5",
    "faction": "终极逆转",
    "title": "地下拳手",
    "name": "雷龙",
    "hp": 4,
    "skills": [
      {
        "id": "s5_boxer_1",
        "name": "正义铁拳",
        "text": "你造成伤害后，本回合杀可额外指定一名目标（每回合限一次）。",
        "trigger": "dealingDamage",
        "effect": "杀可额外指定一名目标"
      },
      {
        "id": "s5_boxer_2",
        "name": "黑暗假拳",
        "text": "你受到伤害后，可以摸一张牌（每回合限一次）。",
        "trigger": "damaged",
        "effect": "摸一张牌"
      },
      {
        "id": "s5_boxer_3",
        "name": "蓄力一击",
        "text": "体力值=1时，你可以翻面；翻面后你下次使用杀伤害+2。",
        "trigger": "dying",
        "effect": "翻面，下次杀伤害+2"
      }
    ],
    "intro": "被改造的地下拳手，在正义与黑暗之间切换。",
    "quote": "我的双拳从不是用来获得胜利的",
    "art": "assets/heroes/s5_boxer.jpg"
  },
  {
    "id": "s5_hacker",
    "season": "s5",
    "faction": "终极逆转",
    "title": "黑客",
    "name": "琪琪",
    "hp": 4,
    "skills": [
      {
        "id": "s5_hacker_1",
        "name": "病毒代码",
        "text": "出牌阶段限一次，你可弃两张牌，令一名角色本回合不能使用锦囊。",
        "trigger": "playPhase",
        "effect": "目标本回合不能使用锦囊"
      },
      {
        "id": "s5_hacker_2",
        "name": "机械破解",
        "text": "准备阶段，你可以翻面，本回合你使用杀无距离限制。",
        "trigger": "turnStart",
        "effect": "翻面，杀无距离限制"
      },
      {
        "id": "s5_hacker_3",
        "name": "权限破解",
        "text": "出牌阶段限一次，你可以查看一名其他角色的一张手牌。",
        "trigger": "playPhase",
        "effect": "查看目标一张手牌"
      }
    ],
    "intro": "白天是总裁秘书，夜里是夜店太妹，只有广利知道她的第三重身份。",
    "quote": "mission success",
    "art": "assets/heroes/s5_hacker.jpg"
  },
  {
    "id": "s5_conjurer",
    "season": "s5",
    "faction": "终极逆转",
    "title": "魔术师",
    "name": "卡黄",
    "hp": 4,
    "skills": [
      {
        "id": "s5_conjurer_1",
        "name": "牌杀",
        "text": "出牌阶段限一次，你弃一张手牌并判定：红色摸一张牌，黑色造成1点伤害。",
        "trigger": "playPhase",
        "effect": "判定，红色摸牌/黑色造成伤害"
      }
    ],
    "intro": "最好的扑克牌魔术师，连最高帧率摄像机都捕捉不到他的手。",
    "quote": "扑克牌一共有 365 个点数",
    "art": "assets/heroes/s5_conjurer.jpg"
  },
  {
    "id": "s5_detective",
    "season": "s5",
    "faction": "终极逆转",
    "title": "名侦探",
    "name": "柯毕",
    "hp": 4,
    "skills": [
      {
        "id": "s5_detective_1",
        "name": "以身犯险",
        "text": "准备阶段，你可以展示一张手牌，然后摸一张牌（每回合限一次）。",
        "trigger": "turnStart",
        "effect": "展示一张手牌并摸一张牌"
      },
      {
        "id": "s5_detective_2",
        "name": "探查真凶",
        "text": "你造成1点伤害后，可查看一名其他角色一张手牌（每回合限一次）。",
        "trigger": "dealingDamage",
        "effect": "查看目标一张手牌"
      },
      {
        "id": "s5_detective_3",
        "name": "真相",
        "text": "你查看过手牌后，本回合使用杀时目标不能用闪响应。",
        "trigger": "passive",
        "effect": "目标不能用闪响应"
      }
    ],
    "intro": "刑侦爱好者，如今面临职业生涯最大的挑战——「终极逆转悬案」。",
    "quote": "犯罪的本质就是人的欲望",
    "art": "assets/heroes/s5_detective.jpg"
  },
  {
    "id": "s5_designer",
    "season": "s5",
    "faction": "终极逆转",
    "title": "游戏设计师",
    "name": "逆",
    "hp": 4,
    "skills": [
      {
        "id": "s5_designer_1",
        "name": "空间开发",
        "text": "准备阶段，你可以横置一名其他角色（每回合限一次）。",
        "trigger": "turnStart",
        "effect": "目标横置"
      },
      {
        "id": "s5_designer_2",
        "name": "BOSS设计",
        "text": "你造成1点伤害后，可以摸一张牌（每回合限一次）。",
        "trigger": "dealingDamage",
        "effect": "摸一张牌"
      },
      {
        "id": "s5_designer_3",
        "name": "结局设定",
        "text": "游戏开始时，你可以令一名其他角色翻面。",
        "trigger": "gameStart",
        "effect": "目标翻面"
      }
    ],
    "intro": "《终极逆转》的创造者，面具之下是冰冷而优雅的虚无。",
    "quote": "满足是恩赐，还是另一种更精致的囚禁？",
    "art": "assets/heroes/s5_designer.jpg"
  },
  {
    "id": "s7_pirateking",
    "season": "s7",
    "faction": "海上战争",
    "title": "海盗之王",
    "name": "路索治",
    "hp": 4,
    "skills": [
      {
        "id": "s7_pirateking_1",
        "name": "登岛劫掠",
        "text": "出牌阶段限一次，你可以选择：摸一张牌，或弃置一名角色装备区一张牌。",
        "trigger": "playPhase",
        "effect": "摸一张牌或弃置目标装备"
      }
    ],
    "intro": "乘风破浪的海盗之王，自由之风的船长。",
    "quote": "强大如波塞西，却只引来毁灭？",
    "art": "assets/heroes/s7_pirateking.jpg"
  },
  {
    "id": "s7_navigator",
    "season": "s7",
    "faction": "海上战争",
    "title": "航海家",
    "name": "张振海",
    "hp": 4,
    "skills": [
      {
        "id": "s7_navigator_1",
        "name": "航行技巧",
        "text": "准备阶段，你可以跳过本回合判定阶段。",
        "trigger": "turnStart",
        "effect": "跳过判定阶段"
      },
      {
        "id": "s7_navigator_2",
        "name": "航海天候",
        "text": "出牌阶段限一次，你可横置一名其他角色并对其造成1点伤害（每局限一次）。",
        "trigger": "playPhase",
        "effect": "目标横置并造成1点伤害"
      }
    ],
    "intro": "不断探寻世界尽头的航海家，精通天候学。",
    "quote": "大海的尽头方才是这个世界的尽头",
    "art": "assets/heroes/s7_navigator.jpg"
  },
  {
    "id": "s7_admiral",
    "season": "s7",
    "faction": "海上战争",
    "title": "海军统帅",
    "name": "波蒂斯",
    "hp": 4,
    "skills": [
      {
        "id": "s7_admiral_1",
        "name": "海军战舰",
        "text": "准备阶段，你可以对一名其他角色造成1点伤害（每局限两次）。",
        "trigger": "turnStart",
        "effect": "造成1点伤害"
      },
      {
        "id": "s7_admiral_2",
        "name": "海军正义",
        "text": "出牌阶段限一次，你可以令一名其他角色本回合不能使用杀。",
        "trigger": "playPhase",
        "effect": "目标本回合不能使用杀"
      }
    ],
    "intro": "8 岁入伍、信仰铁腕政治的海军统帅，正在对抗岛国主的野心。",
    "quote": "坚守内心真正的正义",
    "art": "assets/heroes/s7_admiral.jpg"
  },
  {
    "id": "s7_postman",
    "season": "s7",
    "faction": "海上战争",
    "title": "海上邮差",
    "name": "星期三",
    "hp": 4,
    "skills": [
      {
        "id": "s7_postman_1",
        "name": "送信",
        "text": "你受到1点伤害后，可以摸一张牌（每回合限一次）。",
        "trigger": "damaged",
        "effect": "摸一张牌"
      },
      {
        "id": "s7_postman_2",
        "name": "特快专递",
        "text": "你的摸牌阶段多摸一张牌，弃牌阶段多弃一张牌。",
        "trigger": "passive",
        "effect": "多摸一张，多弃一张"
      }
    ],
    "intro": "没有人知道他的名字，只知道他的信总在星期三送到。",
    "quote": "星期三专递，送信必达",
    "art": "assets/heroes/s7_postman.jpg"
  },
  {
    "id": "s7_mermaid",
    "season": "s7",
    "faction": "海上战争",
    "title": "人鱼族",
    "name": "艾莉丝",
    "hp": 4,
    "skills": [
      {
        "id": "s7_mermaid_1",
        "name": "人鱼",
        "text": "你使用杀无距离限制。",
        "trigger": "passive",
        "effect": "使用杀无距离限制"
      },
      {
        "id": "s7_mermaid_2",
        "name": "魅惑",
        "text": "其他角色对你使用杀未造成伤害后，其本回合不能使用杀。",
        "trigger": "passive",
        "effect": "目标本回合不能使用杀"
      },
      {
        "id": "s7_mermaid_3",
        "name": "媚杀",
        "text": "出牌阶段限一次，你可诱一名角色对你出杀，其未命中则你对其造成1点伤害。",
        "trigger": "playPhase",
        "effect": "目标未命中则你造成1点伤害"
      }
    ],
    "intro": "美丽又危险的存在，海底是这个世界未知最多的地方。",
    "quote": "仅一眼，你便陷入沉沦",
    "art": "assets/heroes/s7_mermaid.jpg"
  },
  {
    "id": "s7_lighthouse",
    "season": "s7",
    "faction": "海上战争",
    "title": "守塔人",
    "name": "波尼",
    "hp": 4,
    "skills": [
      {
        "id": "s7_lighthouse_1",
        "name": "灯塔",
        "text": "你免疫其他角色弃置你装备区牌的效果。",
        "trigger": "passive",
        "effect": "免疫弃置装备"
      },
      {
        "id": "s7_lighthouse_2",
        "name": "指引",
        "text": "出牌阶段限一次，你可以摸一张牌，或横置一名其他角色。",
        "trigger": "playPhase",
        "effect": "摸一张牌或目标横置"
      }
    ],
    "intro": "单子峡的守塔人，被渔民虔诚地称为圣母。",
    "quote": "海面上泛起的莹莹的光，那是我对远方的向往",
    "art": "assets/heroes/s7_lighthouse.jpg"
  },
  {
    "id": "s7_islandking",
    "season": "s7",
    "faction": "海上战争",
    "title": "岛国王",
    "name": "波塞西",
    "hp": 4,
    "skills": [
      {
        "id": "s7_islandking_1",
        "name": "野心",
        "text": "游戏开始时，你可以失去1点体力，装备一把随机武器。",
        "trigger": "gameStart",
        "effect": "失去1点体力并装备武器"
      },
      {
        "id": "s7_islandking_2",
        "name": "岛主",
        "text": "每回合限一次，你可以防止自己受到的1点伤害。",
        "trigger": "passive",
        "effect": "防止受到的1点伤害"
      }
    ],
    "intro": "伯特利岛第 7 任岛主，因发现大海终极秘宝而无限膨胀。",
    "quote": "和平？切，那只不过是上位者的冠冕堂皇",
    "art": "assets/heroes/s7_islandking.jpg"
  },
  {
    "id": "s1_goldminer",
    "season": "s1",
    "faction": "狂野西部",
    "title": "淘金者",
    "name": "哈尔",
    "hp": 4,
    "skills": [
      {
        "id": "s1_goldminer_1",
        "name": "黄金开掘",
        "text": "摸牌阶段限一次，你可弃一张手牌，摸两张牌。",
        "trigger": "drawPhase",
        "effect": "弃一张手牌，摸两张牌"
      },
      {
        "id": "s1_goldminer_2",
        "name": "黑市交易",
        "text": "受到伤害后，你可以摸一张牌（每回合限一次）。",
        "trigger": "damaged",
        "effect": "摸一张牌"
      }
    ],
    "intro": "德尔塔镇最炙热的淘金者，在玛特山淘金三十年，终于攒够钱买下一座金矿——却被某人非法占有。",
    "quote": "不懂人们为什么喜欢钻石，黄金可是中子星爆炸的产物。",
    "art": "assets/heroes/s1_goldminer.jpg"
  },
  {
    "id": "s1_bartender",
    "season": "s1",
    "faction": "狂野西部",
    "title": "调酒师",
    "name": "班吉",
    "hp": 3,
    "skills": [
      {
        "id": "s1_bartender_1",
        "name": "美酒调制",
        "text": "准备阶段，若你的手牌数小于体力值，摸一张牌。",
        "trigger": "turnStart",
        "effect": "摸一张牌"
      },
      {
        "id": "s1_bartender_2",
        "name": "举杯",
        "text": "出牌阶段限一次，弃一张手牌，回复1点体力或摸两张牌。",
        "trigger": "playPhase",
        "effect": "回复1点体力或摸两张牌"
      }
    ],
    "intro": "父母早逝于白人恶霸之手，班吉在醉人酒馆当调酒师，借黑帮的酒局追查仇人线索。",
    "quote": "问你个问题，这杯……这杯算我的！",
    "art": "assets/heroes/s1_bartender.jpg"
  },
  {
    "id": "s1_cowboy",
    "season": "s1",
    "faction": "狂野西部",
    "title": "牛仔",
    "name": "杰伦",
    "hp": 4,
    "skills": [
      {
        "id": "s1_cowboy_1",
        "name": "快速拔枪",
        "text": "你的体力值≤2时，你使用杀无距离限制。",
        "trigger": "passive",
        "effect": "使用杀无距离限制"
      },
      {
        "id": "s1_cowboy_2",
        "name": "决斗",
        "text": "每局限一次，你使用杀时目标不能用闪响应。",
        "trigger": "playPhase",
        "effect": "目标不能用闪响应"
      }
    ],
    "intro": "德尔塔镇最出色的牛仔，保持着连续 76 场决斗不败的记录。第 77 场，是为了朵莉。",
    "quote": "七步之外，枪快；七步之内，枪又准又快。",
    "art": "assets/heroes/s1_cowboy.jpg"
  },
  {
    "id": "s1_sheriff",
    "season": "s1",
    "faction": "狂野西部",
    "title": "警长",
    "name": "克洛格",
    "hp": 4,
    "skills": [
      {
        "id": "s1_sheriff_1",
        "name": "端倪初现",
        "text": "你造成1点伤害后，可横置目标（每回合限一次）。",
        "trigger": "dealingDamage",
        "effect": "横置目标"
      },
      {
        "id": "s1_sheriff_2",
        "name": "请求支援",
        "text": "你累计失去2点体力后，摸两张牌（每局限一次）。",
        "trigger": "damaged",
        "effect": "摸两张牌"
      },
      {
        "id": "s1_sheriff_3",
        "name": "最终正义",
        "text": "濒死时，你可弃置全部手牌，令伤害来源失去1点体力。",
        "trigger": "dying",
        "effect": "伤害来源失去1点体力"
      }
    ],
    "intro": "与西里斯并称德尔塔镇「光暗组合」的警长，正逐渐察觉警局里有一只无形的手。",
    "quote": "我只会为心中的正义而战。",
    "art": "assets/heroes/s1_sheriff.jpg"
  },
  {
    "id": "s1_detective",
    "season": "s1",
    "faction": "狂野西部",
    "title": "探长",
    "name": "西里斯",
    "hp": 3,
    "skills": [
      {
        "id": "s1_detective_1",
        "name": "线索",
        "text": "每当你受到1点伤害，摸一张牌。",
        "trigger": "damaged",
        "effect": "摸一张牌"
      },
      {
        "id": "s1_detective_2",
        "name": "真相",
        "text": "出牌阶段限一次，你可弃一张手牌，令一名其他角色展示一张手牌。",
        "trigger": "playPhase",
        "effect": "目标展示一张手牌"
      }
    ],
    "intro": "曾经的警局警员，被内鬼出卖后假死潜入暗处，以新身份协助克洛格查明真相。",
    "quote": "排除所有不可能，最后一个无论多么不可思议，都是真相！",
    "art": "assets/heroes/s1_detective.jpg"
  },
  {
    "id": "s1_dancer",
    "season": "s1",
    "faction": "狂野西部",
    "title": "舞女",
    "name": "格瑞丝",
    "hp": 4,
    "skills": [
      {
        "id": "s1_dancer_1",
        "name": "共舞",
        "text": "准备阶段，你与一名角色各判定一次，点数差≤1则其本回合不能使用杀。",
        "trigger": "turnStart",
        "effect": "目标本回合不能使用杀"
      }
    ],
    "intro": "小镇所有男性的女神，也是野火帮老大格雷的女人。闺蜜朵莉身死的第二天，她秘密找到了克洛格。",
    "quote": "你怎能拒绝共舞一曲的邀请呢？",
    "art": "assets/heroes/s1_dancer.jpg"
  },
  {
    "id": "s1_mayor",
    "season": "s1",
    "faction": "狂野西部",
    "title": "镇长",
    "name": "格伦",
    "hp": 4,
    "skills": [
      {
        "id": "s1_mayor_1",
        "name": "城镇建设",
        "text": "出牌阶段限一次，你可令一名其他角色本回合不能使用锦囊。",
        "trigger": "playPhase",
        "effect": "目标本回合不能使用锦囊"
      },
      {
        "id": "s1_mayor_2",
        "name": "恶意侵占",
        "text": "出牌阶段限一次，你可弃置一名其他角色装备区的一张牌。",
        "trigger": "playPhase",
        "effect": "弃置目标装备一张牌"
      },
      {
        "id": "s1_mayor_3",
        "name": "反抗",
        "text": "被动：你免疫其他角色技能造成的横置与弃牌效果。",
        "trigger": "passive",
        "effect": "免疫横置与弃牌"
      }
    ],
    "intro": "战场立功受封男爵后返乡，用家族资金开发德尔塔镇，被推举为镇长。真的只是这样吗？",
    "quote": "为了乡镇的发展和大家的幸福，我保证做到鞠躬尽瘁。",
    "art": "assets/heroes/s1_mayor.jpg"
  },
  {
    "id": "s6_scientist",
    "season": "s6",
    "faction": "未来狂想曲",
    "title": "科学家",
    "name": "罗德",
    "hp": 4,
    "skills": [
      {
        "id": "s6_scientist_1",
        "name": "重力研究",
        "text": "准备阶段，你可以横置一名其他角色（每回合限一次）。",
        "trigger": "turnStart",
        "effect": "目标横置"
      },
      {
        "id": "s6_scientist_2",
        "name": "场景改造",
        "text": "出牌阶段限一次，你可以令一名其他角色本回合攻击范围视为1。",
        "trigger": "playPhase",
        "effect": "目标攻击范围视为1"
      }
    ],
    "intro": "重力研究项目的组织先驱者，借助力量宝石取得重大突破——目标是建起天空城。",
    "quote": "重力，是一切令人沉醉的物理原理的根基。",
    "art": "assets/heroes/s6_scientist.jpg"
  },
  {
    "id": "s6_astronaut",
    "season": "s6",
    "faction": "未来狂想曲",
    "title": "宇航员",
    "name": "爱",
    "hp": 4,
    "skills": [
      {
        "id": "s6_astronaut_1",
        "name": "星际改造",
        "text": "游戏开始时你判定：红色摸两张牌，黑色失去1点体力。",
        "trigger": "gameStart",
        "effect": "判定，红色摸牌/黑色失去体力"
      },
      {
        "id": "s6_astronaut_2",
        "name": "真空缺氧",
        "text": "回合结束时，若你本回合未造成也未受到伤害，失去1点体力。",
        "trigger": "endOfTurn",
        "effect": "失去1点体力"
      },
      {
        "id": "s6_astronaut_3",
        "name": "陨石尘暴",
        "text": "准备阶段，你可以对一名其他角色造成1点伤害（每局限两次）。",
        "trigger": "turnStart",
        "effect": "造成1点伤害"
      }
    ],
    "intro": "埃尔斯以「唯一无法用逻辑论证的情感」为女儿命名。飞船故障把她困在太空，这或许是一场错误的阴谋。",
    "quote": "如果你也像我一样去过太空，你一定能明白什么是真正的孤独。",
    "art": "assets/heroes/s6_astronaut.jpg"
  },
  {
    "id": "s6_traveler",
    "season": "s6",
    "faction": "未来狂想曲",
    "title": "时空旅人",
    "name": "德隆",
    "hp": 4,
    "skills": [
      {
        "id": "s6_traveler_1",
        "name": "前目的地",
        "text": "你受到伤害后，可以判定：红色你本回合使用杀无距离限制。",
        "trigger": "damaged",
        "effect": "判定，红色杀无距离限制"
      }
    ],
    "intro": "龙之国度千年来最优秀的人才之一，用时间宝石完成时空穿梭研究，只想阻止妻子的死亡。",
    "quote": "过去或者未来，总能找到答案。",
    "art": "assets/heroes/s6_traveler.jpg"
  },
  {
    "id": "s6_hypnotist",
    "season": "s6",
    "faction": "未来狂想曲",
    "title": "催眠师",
    "name": "杰森",
    "hp": 4,
    "skills": [
      {
        "id": "s6_hypnotist_1",
        "name": "梦境植入",
        "text": "出牌阶段限一次，你弃一张牌，令一名角色本回合不能使用杀。",
        "trigger": "playPhase",
        "effect": "目标本回合不能使用杀"
      },
      {
        "id": "s6_hypnotist_2",
        "name": "终极梦魇",
        "text": "你发动过两次梦境植入后，可令一名其他角色翻面（每局限一次）。",
        "trigger": "playPhase",
        "effect": "目标翻面"
      },
      {
        "id": "s6_hypnotist_3",
        "name": "游离",
        "text": "你与其他角色之间的距离视为-1（最小为1）。",
        "trigger": "passive",
        "effect": "你到其他角色距离-1"
      }
    ],
    "intro": "龙之国度最优秀的催眠师，能在催眠患者的同时为其制造梦境。这天他接到了一份天价邀约。",
    "quote": "我知道没几个人相信这世上有催眠术，这正好是我可以利用的一点，呵。",
    "art": "assets/heroes/s6_hypnotist.jpg"
  },
  {
    "id": "s6_quantum",
    "season": "s6",
    "faction": "未来狂想曲",
    "title": "量子学者",
    "name": "布歇",
    "hp": 4,
    "skills": [
      {
        "id": "s6_quantum_1",
        "name": "量子纠缠",
        "text": "出牌阶段限一次，你可以与一名其他角色交换一张手牌。",
        "trigger": "playPhase",
        "effect": "与目标交换一张手牌"
      },
      {
        "id": "s6_quantum_2",
        "name": "量子坍缩",
        "text": "你即将受到伤害时，可以判定：红色防止此伤害。",
        "trigger": "damaged",
        "effect": "判定，红色防止伤害"
      }
    ],
    "intro": "师从量子力学缔造者德利，结合空间宝石的力量，布歇终于创造出了人造黑洞。",
    "quote": "我曾以为科学都可以用数字和公式表示出来，直到我遇见了量子力学。",
    "art": "assets/heroes/s6_quantum.jpg"
  },
  {
    "id": "s6_logician",
    "season": "s6",
    "faction": "未来狂想曲",
    "title": "逻辑学者",
    "name": "埃尔斯",
    "hp": 4,
    "skills": [
      {
        "id": "s6_logician_1",
        "name": "时间悖论",
        "text": "出牌阶段限一次，你可以横置一名其他角色。",
        "trigger": "playPhase",
        "effect": "目标横置"
      },
      {
        "id": "s6_logician_2",
        "name": "生命悖论",
        "text": "出牌阶段限一次，你可以令你与一名其他角色各回复1点体力。",
        "trigger": "playPhase",
        "effect": "双方各回复1点体力"
      },
      {
        "id": "s6_logician_3",
        "name": "真理悖论",
        "text": "你累计发动三次悖论后，可令一名其他角色翻面（每局限一次）。",
        "trigger": "playPhase",
        "effect": "目标翻面"
      }
    ],
    "intro": "「强国七大研究」中唯一对高等智慧毫无结论的人。龙之国度怀疑他隐瞒了进程，秘密软禁了他的女儿。",
    "quote": "更高等的智慧的进化需要七步，但完成前六步已经具备进化的所有条件——那么第七步的答案是什么？",
    "art": "assets/heroes/s6_logician.jpg"
  },
  {
    "id": "s6_mechanic",
    "season": "s6",
    "faction": "未来狂想曲",
    "title": "机械师",
    "name": "威客",
    "hp": 5,
    "skills": [
      {
        "id": "s6_mechanic_1",
        "name": "小发明",
        "text": "出牌阶段限一次，你弃一张手牌，横置一名角色或弃其一张手牌。",
        "trigger": "playPhase",
        "effect": "目标横置或弃一张手牌"
      }
    ],
    "intro": "科学家古桑大师唯一的徒弟，机械制造上的绝对天才——不过她只喜欢捣鼓小玩意儿。",
    "quote": "我要把这玩意染成绿的。",
    "art": "assets/heroes/s6_mechanic.jpg"
  }
];

module.exports = { HEROES };
