// 七步杀 · 基本牌 / 锦囊牌 / 身份牌 与牌堆配方
// 规则文本沿用三国杀军争标准；配比按 5 人局重算（总数 160，含 23 把武器）。
// 详细结算见 design/规则-5人身份局.md。

const BASIC_CARDS = [
  {
    id: 'sha', name: '杀', displayName: '开火', type: 'basic',
    text: '出牌阶段限一张，对攻击范围内一名角色使用。目标打出一张闪则无效，否则受到1点伤害。'
  },
  {
    id: 'shan', name: '闪', displayName: '闪避', type: 'basic',
    text: '响应杀、万箭齐发或需要闪的技能时打出，抵消一次该事件。'
  },
  {
    id: 'tao', name: '桃', displayName: '药剂', type: 'basic',
    text: '出牌阶段对自己使用回复1点体力；或任意角色濒死时打出救其回复1点体力。'
  },
  {
    id: 'jiu', name: '酒', displayName: '酒', type: 'basic',
    text: '出牌阶段使用：本回合下一张杀伤害+1；自己濒死时使用：回复1点体力。每回合限一张。'
  }
];

const TRICK_CARDS = [
  { id:'shunshou', name:'顺手牵羊', type:'trick', timing:'instant',
    text:'对距离1以内一名其他角色使用，获得其手牌区或装备区一张牌（使用者指定）。' },
  { id:'guohe', name:'过河拆桥', type:'trick', timing:'instant',
    text:'对一名其他角色使用，弃置其手牌区、装备区或判定区一张牌（使用者指定）。' },
  { id:'wuzhong', name:'无中生有', type:'trick', timing:'instant',
    text:'对自己使用，摸两张牌。' },
  { id:'juedou', name:'决斗', type:'trick', timing:'instant',
    text:'与一名其他角色轮流打出杀，目标先出。先不能打出杀的一方受到1点伤害。' },
  { id:'nanman', name:'南蛮入侵', type:'trick', timing:'instant',
    text:'所有其他角色按座次依次打出一张杀，否则受到1点伤害。' },
  { id:'wanjian', name:'万箭齐发', type:'trick', timing:'instant',
    text:'所有其他角色按座次依次打出一张闪，否则受到1点伤害。' },
  { id:'taoyuan', name:'桃园结义', type:'trick', timing:'instant',
    text:'所有角色按座次从使用者开始各回复1点体力。' },
  { id:'wugu', name:'五谷丰登', type:'trick', timing:'instant',
    text:'亮出牌堆顶与存活角色数相等的牌，从使用者起按座次各选一张，余牌置弃牌堆。' },
  { id:'jiedao', name:'借刀杀人', type:'trick', timing:'instant',
    text:'令有武器的角色A对B使用杀；A未使用或不能使用，则你获得A的武器。' },
  { id:'wuxie', name:'无懈可击', type:'trick', timing:'response',
    text:'抵消一张正在结算的锦囊，或抵消另一张无懈可击。同链每张锦囊每人限一张。' },
  { id:'le', name:'乐不思蜀', type:'trick', timing:'delayed', judge:'heart',
    text:'置入一名其他角色判定区。其判定阶段判定：红桃则跳过本回合出牌阶段。' },
  { id:'bing', name:'兵粮寸断', type:'trick', timing:'delayed', judge:'club',
    text:'置入一名其他角色判定区。其判定阶段判定：梅花则跳过本回合摸牌阶段。' }
];

const IDENTITY_CARDS = [
  { id:'lord', name:'主公', count:1, open:true,
    text:'体力上限+1。主忠方胜利条件：反贼全部死亡且主公存活。' },
  { id:'loyalist', name:'忠臣', count:1, open:false,
    text:'保护主公；主公死亡则败，除非内奸为唯一存活者。' },
  { id:'rebel', name:'反贼', count:2, open:false,
    text:'杀死主公即胜（内奸独活除外）；杀死反贼者摸三张牌。' },
  { id:'spy', name:'内奸', count:1, open:false,
    text:'先清除其他角色，最后单挑并杀死主公方可获胜。' }
];

// 牌堆配方：每种张数明确、可重算。
// 基本 90 + 锦囊 47 + 武器 23 = 160；身份牌 5 张另发，不入牌堆。
const DECK_RECIPE = {
  basic: { sha:44, shan:24, tao:14, jiu:8 },
  trick: {
    shunshou:6, guohe:7, wuzhong:4, juedou:4, nanman:3, wanjian:2,
    taoyuan:2, wugu:3, jiedao:3, wuxie:7, le:3, bing:3
  },
  weapons: 23,                    // 全部来自 src/js/data/weapons.js，按 id 混入牌堆
  identity: { lord:1, loyalist:1, rebel:2, spy:1 },
  total: 160,
  // 花色/点数按洗好的牌堆顺序循环分配，供乐不思蜀/兵粮寸断与技能判定使用：
  suitCycle: ['spade', 'heart', 'club', 'diamond'],
  rankCycle: ['A','2','3','4','5','6','7','8','9','10','J','Q','K'],
  note: '5 人局军争结构简化配比；牌堆空则重洗弃牌堆，两堆皆空时用虚拟循环序列补牌（见规则文档第9节）。'
};

module.exports = { BASIC_CARDS, TRICK_CARDS, IDENTITY_CARDS, DECK_RECIPE };
