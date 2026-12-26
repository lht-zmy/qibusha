// 七步杀 v2 · 全英雄基础数据（42 本作 + 40 免费三国杀英雄，由 tools/gen_v2_pool.py + gen_sg40.py 生成，请勿手工改动）
const HEROES = [
  {
    "id": "s1_bartender",
    "season": "s1",
    "faction": "狂野西部",
    "title": "调酒师",
    "name": "班吉",
    "hp": 3,
    "skills": [
      "skill_banji_meijiu"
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
      "skill_jielun_kuaisu",
      "skill_jielun_juedou"
    ],
    "intro": "德尔塔镇最出色的牛仔，保持着连续 76 场决斗不败的记录。第 77 场，是为了朵莉。",
    "quote": "七步之外，枪快；七步之内，枪又准又快。",
    "art": "assets/heroes/s1_cowboy.jpg"
  },
  {
    "id": "s1_dancer",
    "season": "s1",
    "faction": "狂野西部",
    "title": "舞女",
    "name": "格瑞丝",
    "hp": 3,
    "skills": [
      "skill_geruisi_gongwu",
      "skill_geruisi_wuban"
    ],
    "intro": "小镇所有男性的女神，也是野火帮老大格雷的女人。闺蜜朵莉身死的第二天，她秘密找到了克洛格。",
    "quote": "你怎能拒绝共舞一曲的邀请呢？",
    "art": "assets/heroes/s1_dancer.jpg"
  },
  {
    "id": "s1_detective",
    "season": "s1",
    "faction": "狂野西部",
    "title": "探长",
    "name": "西里斯",
    "hp": 3,
    "skills": [
      "skill_xilisi_xiansuo",
      "skill_xilisi_zhenxiang"
    ],
    "intro": "曾经的警局警员，被内鬼出卖后假死潜入暗处，以新身份协助克洛格查明真相。",
    "quote": "排除所有不可能，最后一个无论多么不可思议，都是真相！",
    "art": "assets/heroes/s1_detective.jpg"
  },
  {
    "id": "s1_goldminer",
    "season": "s1",
    "faction": "狂野西部",
    "title": "淘金者",
    "name": "哈尔",
    "hp": 4,
    "skills": [
      "skill_haer_huangjin",
      "skill_haer_heishi"
    ],
    "intro": "德尔塔镇最炙热的淘金者，在玛特山淘金三十年，终于攒够钱买下一座金矿——却被某人非法占有。",
    "quote": "不懂人们为什么喜欢钻石，黄金可是中子星爆炸的产物。",
    "art": "assets/heroes/s1_goldminer.jpg"
  },
  {
    "id": "s1_mayor",
    "season": "s1",
    "faction": "狂野西部",
    "title": "镇长",
    "name": "格伦",
    "hp": 4,
    "skills": [
      "skill_gelun_chengzhen",
      "skill_gelun_eyiqinzhan",
      "skill_gelun_fankang"
    ],
    "intro": "战场立功受封男爵后返乡，用家族资金开发德尔塔镇，被推举为镇长。真的只是这样吗？",
    "quote": "为了乡镇的发展和大家的幸福，我保证做到鞠躬尽瘁。",
    "art": "assets/heroes/s1_mayor.jpg"
  },
  {
    "id": "s1_sheriff",
    "season": "s1",
    "faction": "狂野西部",
    "title": "警长",
    "name": "克洛格",
    "hp": 4,
    "skills": [
      "skill_keluoge_duanni",
      "skill_keluoge_qingqiu",
      "skill_keluoge_zhengyi"
    ],
    "intro": "与西里斯并称德尔塔镇「光暗组合」的警长，正逐渐察觉警局里有一只无形的手。",
    "quote": "我只会为心中的正义而战。",
    "art": "assets/heroes/s1_sheriff.jpg"
  },
  {
    "id": "s2_adventurer",
    "season": "s2",
    "faction": "丛林秘宝",
    "title": "冒险家",
    "name": "杰斯",
    "hp": 4,
    "skills": [
      "skill_jiesi_weida"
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
      "skill_leiluo_yiji",
      "skill_leiluo_tansuo"
    ],
    "intro": "世界上最伟大的考古学家，怒潮神殿的发现者。",
    "quote": "猜猜我发现了什么了不得的遗迹！",
    "art": "assets/heroes/s2_archaeologist.jpg"
  },
  {
    "id": "s2_builder",
    "season": "s2",
    "faction": "丛林秘宝",
    "title": "建造师",
    "name": "斐乐",
    "hp": 4,
    "skills": [
      "skill_feile_kaituo",
      "skill_feile_jianzao"
    ],
    "intro": "坠机困于凯斯勒森林，被「林之子」救下，为野人部落筑起石屋。",
    "quote": "我将用我的心血构筑出最坚固的堡垒",
    "art": "assets/heroes/s2_builder.jpg"
  },
  {
    "id": "s2_chieftain",
    "season": "s2",
    "faction": "丛林秘宝",
    "title": "帝首",
    "name": "克劳德",
    "hp": 4,
    "skills": [
      "skill_keliaode_jundui",
      "skill_keliaode_famuzhe",
      "skill_keliaode_zhuangjia"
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
      "skill_kaikai_xunshou",
      "skill_kaikai_yexing",
      "skill_kaikai_shouwei"
    ],
    "intro": "与野兽为伴长大的林之子副统领，只听吉吉的命令。",
    "quote": "跟随吉吉作战",
    "art": "assets/heroes/s2_savage.jpg"
  },
  {
    "id": "s2_savageking",
    "season": "s2",
    "faction": "丛林秘宝",
    "title": "野人王",
    "name": "吉吉",
    "hp": 3,
    "skills": [
      "skill_jiji_yexingbeneng",
      "skill_jiji_tengman",
      "skill_jiji_conglinzhixin"
    ],
    "intro": "林之子第一位女首领，唯一被「丛林之心」认可的野人。",
    "quote": "森林…孕育生命，也带来危险",
    "art": "assets/heroes/s2_savageking.jpg"
  },
  {
    "id": "s2_shaman",
    "season": "s2",
    "faction": "丛林秘宝",
    "title": "萨满",
    "name": "古萨",
    "hp": 3,
    "skills": [
      "skill_gusa_yanggu",
      "skill_gusa_zheyao",
      "skill_gusa_guyao"
    ],
    "intro": "林之子部落的萨满，因丛林之心选择了吉吉而脱离部落。",
    "quote": "万能的丛林先知，吾以吾之血祭养您",
    "art": "assets/heroes/s2_shaman.jpg"
  },
  {
    "id": "s3_archmage",
    "season": "s3",
    "faction": "宗教与魔法",
    "title": "魔法协会会长",
    "name": "艾尔德里奇",
    "hp": 4,
    "skills": [
      "skill_aierdeliqi_yinchang",
      "skill_aierdeliqi_aoshu"
    ],
    "intro": "男爵之子，从东方僧人处获得奥术迷言，创建魔法师协会以反抗教廷。",
    "quote": "圣光出自信仰，魔法出自本心",
    "art": "assets/heroes/s3_archmage.jpg"
  },
  {
    "id": "s3_bishop",
    "season": "s3",
    "faction": "宗教与魔法",
    "title": "光明主教",
    "name": "奥古斯都",
    "hp": 4,
    "skills": [
      "skill_aogusidu_xinyanghongxi",
      "skill_aogusidu_shenfa"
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
      "skill_kaerna_renbu",
      "skill_kaerna_dibu",
      "skill_kaerna_tianbu"
    ],
    "intro": "陨石中出生的「妖女」，无师自通的占卜天才。",
    "quote": "旦夕祸福，都能从占卜中得知",
    "art": "assets/heroes/s3_diviner.jpg"
  },
  {
    "id": "s3_elementalist",
    "season": "s3",
    "faction": "宗教与魔法",
    "title": "元素使",
    "name": "波尼",
    "hp": 4,
    "skills": [
      "skill_boni_elem_wuxing"
    ],
    "intro": "被父亲献给主教的少女，逃出教会后在魔法师协会觉醒元素天赋。",
    "quote": "光明就是最腐朽的黑暗",
    "art": "assets/heroes/s3_elementalist.jpg"
  },
  {
    "id": "s3_monk",
    "season": "s3",
    "faction": "宗教与魔法",
    "title": "僧侣",
    "name": "缘真",
    "hp": 3,
    "skills": [
      "skill_yuanzhen_chanzuo",
      "skill_yuanzhen_wudao"
    ],
    "intro": "来自东方古寺的僧侣，17 岁踏上前往云间圣地的苦行。",
    "quote": "真教难仰，莫能一其旨归",
    "art": "assets/heroes/s3_monk.jpg"
  },
  {
    "id": "s3_paladin",
    "season": "s3",
    "faction": "宗教与魔法",
    "title": "圣骑士",
    "name": "亚克斯",
    "hp": 4,
    "skills": [
      "skill_yakesi_shengdun",
      "skill_yakesi_fuhuoshizi",
      "skill_yakesi_shengyou"
    ],
    "intro": "圣骑士团的中流砥柱，在教会与协会的战争中被「圣光」复活成行尸走肉。",
    "quote": "我的圣光在战争中腐朽",
    "art": "assets/heroes/s3_paladin.jpg"
  },
  {
    "id": "s3_priest",
    "season": "s3",
    "faction": "宗教与魔法",
    "title": "牧师",
    "name": "斐济",
    "hp": 4,
    "skills": [
      "skill_feiji_shengguang",
      "skill_feiji_duoguang",
      "skill_feiji_moyan",
      "skill_feiji_chiyan"
    ],
    "intro": "光明教会最年轻的光明牧师，因无法治愈波尼的心而陷入挣扎。",
    "quote": "圣光的力量到底能否治愈人心",
    "art": "assets/heroes/s3_priest.jpg"
  },
  {
    "id": "s5_boxer",
    "season": "s5",
    "faction": "终极逆转",
    "title": "地下拳手",
    "name": "雷龙",
    "hp": 4,
    "skills": [
      "skill_leilong_heiming",
      "skill_leilong_zhengyi",
      "skill_leilong_heian"
    ],
    "intro": "被改造的地下拳手，在正义与黑暗之间切换。",
    "quote": "我的双拳从不是用来获得胜利的",
    "art": "assets/heroes/s5_boxer.jpg"
  },
  {
    "id": "s5_conjurer",
    "season": "s5",
    "faction": "终极逆转",
    "title": "魔术师",
    "name": "卡黄",
    "hp": 4,
    "skills": [
      "skill_kahuang_xifa",
      "skill_kahuang_paisha",
      "skill_kahuang_wangpai"
    ],
    "intro": "最好的扑克牌魔术师，连最高帧率摄像机都捕捉不到他的手。",
    "quote": "扑克牌一共有 365 个点数",
    "art": "assets/heroes/s5_conjurer.jpg"
  },
  {
    "id": "s5_designer",
    "season": "s5",
    "faction": "终极逆转",
    "title": "游戏设计师",
    "name": "逆",
    "hp": 3,
    "skills": [
      "skill_ni_kongjian",
      "skill_ni_boss",
      "skill_ni_jieju"
    ],
    "intro": "《终极逆转》的创造者，面具之下是冰冷而优雅的虚无。",
    "quote": "满足是恩赐，还是另一种更精致的囚禁？",
    "art": "assets/heroes/s5_designer.jpg"
  },
  {
    "id": "s5_detective",
    "season": "s5",
    "faction": "终极逆转",
    "title": "名侦探",
    "name": "柯毕",
    "hp": 4,
    "skills": [
      "skill_kebi_yishen",
      "skill_kebi_tancha",
      "skill_kebi_zhenxiang"
    ],
    "intro": "刑侦爱好者，如今面临职业生涯最大的挑战——「终极逆转悬案」。",
    "quote": "犯罪的本质就是人的欲望",
    "art": "assets/heroes/s5_detective.jpg"
  },
  {
    "id": "s5_gambler",
    "season": "s5",
    "faction": "终极逆转",
    "title": "赌徒",
    "name": "郭杰",
    "aka": "曾用名：郭嘉",
    "hp": 4,
    "skills": [
      "skill_guojia_duyun",
      "skill_guojia_duidu",
      "skill_guojia_fanhui"
    ],
    "intro": "以身入局的疯狂赌徒，第一届终极逆转大赛参赛者。",
    "quote": "用命来赌我的赌运就有 50%",
    "art": "assets/heroes/s5_gambler.jpg"
  },
  {
    "id": "s5_hacker",
    "season": "s5",
    "faction": "终极逆转",
    "title": "黑客",
    "name": "琪琪",
    "hp": 4,
    "skills": [
      "skill_qiqi_shentou",
      "skill_qiqi_poyi"
    ],
    "intro": "白天是总裁秘书，夜里是夜店太妹，只有广利知道她的第三重身份。",
    "quote": "mission success",
    "art": "assets/heroes/s5_hacker.jpg"
  },
  {
    "id": "s5_prodigy",
    "season": "s5",
    "faction": "终极逆转",
    "title": "纨绔天才",
    "name": "广利",
    "hp": 4,
    "skills": [
      "skill_guangli_wanku",
      "skill_guangli_bingdu"
    ],
    "intro": "广茂集团太子爷，为救沉迷游戏的父亲而调查「终极逆转」。",
    "quote": "只有濒临灭亡才能领悟人生的真谛",
    "art": "assets/heroes/s5_prodigy.jpg"
  },
  {
    "id": "s6_astronaut",
    "season": "s6",
    "faction": "未来狂想曲",
    "title": "宇航员",
    "name": "爱",
    "hp": 4,
    "skills": [
      "skill_ai_xingji"
    ],
    "intro": "埃尔斯以「唯一无法用逻辑论证的情感」为女儿命名。飞船故障把她困在太空，这或许是一场错误的阴谋。",
    "quote": "如果你也像我一样去过太空，你一定能明白什么是真正的孤独。",
    "art": "assets/heroes/s6_astronaut.jpg"
  },
  {
    "id": "s6_hypnotist",
    "season": "s6",
    "faction": "未来狂想曲",
    "title": "催眠师",
    "name": "杰森",
    "hp": 4,
    "skills": [
      "skill_jiesen_mengjing",
      "skill_jiesen_mengyan",
      "skill_jiesen_youli"
    ],
    "intro": "龙之国度最优秀的催眠师，能在催眠患者的同时为其制造梦境。这天他接到了一份天价邀约。",
    "quote": "我知道没几个人相信这世上有催眠术，这正好是我可以利用的一点，呵。",
    "art": "assets/heroes/s6_hypnotist.jpg"
  },
  {
    "id": "s6_logician",
    "season": "s6",
    "faction": "未来狂想曲",
    "title": "逻辑学者",
    "name": "埃尔斯",
    "hp": 4,
    "skills": [
      "skill_aiersi_beilun",
      "skill_aiersi_wufalunzheng"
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
      "skill_weike_xiaofaming"
    ],
    "intro": "科学家古桑大师唯一的徒弟，机械制造上的绝对天才——不过她只喜欢捣鼓小玩意儿。",
    "quote": "我要把这玩意染成绿的。",
    "art": "assets/heroes/s6_mechanic.jpg"
  },
  {
    "id": "s6_quantum",
    "season": "s6",
    "faction": "未来狂想曲",
    "title": "量子学者",
    "name": "布歇",
    "hp": 4,
    "skills": [
      "skill_buxie_liangzi",
      "skill_buxie_tansuo"
    ],
    "intro": "师从量子力学缔造者德利，结合空间宝石的力量，布歇终于创造出了人造黑洞。",
    "quote": "我曾以为科学都可以用数字和公式表示出来，直到我遇见了量子力学。",
    "art": "assets/heroes/s6_quantum.jpg"
  },
  {
    "id": "s6_scientist",
    "season": "s6",
    "faction": "未来狂想曲",
    "title": "科学家",
    "name": "罗德",
    "hp": 4,
    "skills": [
      "skill_luode_zhongli",
      "skill_luode_changjing"
    ],
    "intro": "重力研究项目的组织先驱者，借助力量宝石取得重大突破——目标是建起天空城。",
    "quote": "重力，是一切令人沉醉的物理原理的根基。",
    "art": "assets/heroes/s6_scientist.jpg"
  },
  {
    "id": "s6_traveler",
    "season": "s6",
    "faction": "未来狂想曲",
    "title": "时空旅人",
    "name": "德隆",
    "hp": 4,
    "skills": [
      "skill_delong_qiandao"
    ],
    "intro": "龙之国度千年来最优秀的人才之一，用时间宝石完成时空穿梭研究，只想阻止妻子的死亡。",
    "quote": "过去或者未来，总能找到答案。",
    "art": "assets/heroes/s6_traveler.jpg"
  },
  {
    "id": "s7_pirateking",
    "season": "s7",
    "faction": "海上战争",
    "title": "海盗之王",
    "name": "路索治",
    "hp": 4,
    "skills": [
      "skill_lusuozhi_dengdao"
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
      "skill_zhangzhenhai_hangxing",
      "skill_zhangzhenhai_tianhou"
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
      "skill_bodisi_zhanjian",
      "skill_bodisi_zhengyi"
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
      "skill_xingqisan_songxin"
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
      "skill_ailisi_meihuo",
      "skill_ailisi_meisha"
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
    "name": "波妮",
    "hp": 4,
    "skills": [
      "skill_boni_keeper_dengta",
      "skill_boni_keeper_zhiyin"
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
      "skill_boseixi_yexin",
      "skill_boseixi_haiwang",
      "skill_boseixi_tianwang",
      "skill_boseixi_mingwang",
      "skill_boseixi_daozhu"
    ],
    "intro": "伯特利岛第 7 任岛主，因发现大海终极秘宝而无限膨胀。",
    "quote": "和平？切，那只不过是上位者的冠冕堂皇",
    "art": "assets/heroes/s7_islandking.jpg"
  },
  {
    "id": "sg_caocao",
    "season": "sg",
    "faction": "魏",
    "title": "魏",
    "name": "曹操",
    "hp": 4,
    "skills": [
      "sg_caocao_1",
      "sg_caocao_2"
    ],
    "intro": "曹操 · 魏 · 体力 4 · 评级 A · 定位：续航·滚雪球 · 单挑：建议禁",
    "quote": "",
    "art": "assets/heroes/sg/sg_caocao.jpg",
    "is_free": true,
    "rating": "A",
    "role_tag": "续航",
    "duel_ban": "建议禁"
  },
  {
    "id": "sg_simayi",
    "season": "sg",
    "faction": "魏",
    "title": "魏",
    "name": "司马懿",
    "hp": 3,
    "skills": [
      "sg_simayi_1",
      "sg_simayi_2"
    ],
    "intro": "司马懿 · 魏 · 体力 3 · 评级 A · 定位：反制·改判 · 单挑：可用",
    "quote": "",
    "art": "assets/heroes/sg/sg_simayi.jpg",
    "is_free": true,
    "rating": "A",
    "role_tag": "反制",
    "duel_ban": "可用"
  },
  {
    "id": "sg_xiahoudun",
    "season": "sg",
    "faction": "魏",
    "title": "魏",
    "name": "夏侯惇",
    "hp": 4,
    "skills": [
      "sg_xiahoudun_1"
    ],
    "intro": "夏侯惇 · 魏 · 体力 4 · 评级 B · 定位：防守·威慑 · 单挑：可用",
    "quote": "",
    "art": "assets/heroes/sg/sg_xiahoudun.jpg",
    "is_free": true,
    "rating": "B",
    "role_tag": "防守",
    "duel_ban": "可用"
  },
  {
    "id": "sg_zhangliao",
    "season": "sg",
    "faction": "魏",
    "title": "魏",
    "name": "张辽",
    "hp": 4,
    "skills": [
      "sg_zhangliao_1"
    ],
    "intro": "张辽 · 魏 · 体力 4 · 评级 A · 定位：控手牌·节奏 · 单挑：可用",
    "quote": "",
    "art": "assets/heroes/sg/sg_zhangliao.jpg",
    "is_free": true,
    "rating": "A",
    "role_tag": "控手牌",
    "duel_ban": "可用"
  },
  {
    "id": "sg_xuchu",
    "season": "sg",
    "faction": "魏",
    "title": "魏",
    "name": "许褚",
    "hp": 4,
    "skills": [
      "sg_xuchu_1"
    ],
    "intro": "许褚 · 魏 · 体力 4 · 评级 B · 定位：单点爆发 · 单挑：可用",
    "quote": "",
    "art": "assets/heroes/sg/sg_xuchu.jpg",
    "is_free": true,
    "rating": "B",
    "role_tag": "单点爆发",
    "duel_ban": "可用"
  },
  {
    "id": "sg_guojia",
    "season": "sg",
    "faction": "魏",
    "title": "魏",
    "name": "郭嘉",
    "hp": 3,
    "skills": [
      "sg_guojia_1",
      "sg_guojia_2"
    ],
    "intro": "郭嘉 · 魏 · 体力 3 · 评级 A · 定位：过牌·分配 · 单挑：可用",
    "quote": "",
    "art": "assets/heroes/sg/sg_guojia.jpg",
    "is_free": true,
    "rating": "A",
    "role_tag": "过牌",
    "duel_ban": "可用"
  },
  {
    "id": "sg_zhenji",
    "season": "sg",
    "faction": "魏",
    "title": "魏",
    "name": "甄姬",
    "hp": 3,
    "skills": [
      "sg_zhenji_1",
      "sg_zhenji_2"
    ],
    "intro": "甄姬 · 魏 · 体力 3 · 评级 A · 定位：闪避储备·连续判定 · 单挑：可用",
    "quote": "",
    "art": "assets/heroes/sg/sg_zhenji.jpg",
    "is_free": true,
    "rating": "A",
    "role_tag": "闪避储备",
    "duel_ban": "可用"
  },
  {
    "id": "sg_caopi",
    "season": "sg",
    "faction": "魏",
    "title": "魏",
    "name": "曹丕",
    "hp": 3,
    "skills": [
      "sg_caopi_1",
      "sg_caopi_2",
      "sg_caopi_3"
    ],
    "intro": "曹丕 · 魏 · 体力 3 · 评级 A · 定位：翻面控制·收割 · 单挑：可用",
    "quote": "",
    "art": "assets/heroes/sg/sg_caopi.jpg",
    "is_free": true,
    "rating": "A",
    "role_tag": "翻面控制",
    "duel_ban": "可用"
  },
  {
    "id": "sg_caoren",
    "season": "sg",
    "faction": "魏",
    "title": "魏",
    "name": "曹仁",
    "hp": 4,
    "skills": [
      "sg_caoren_1"
    ],
    "intro": "曹仁 · 魏 · 体力 4 · 评级 B · 定位：厚积·爆发 · 单挑：可用",
    "quote": "",
    "art": "assets/heroes/sg/sg_caoren.jpg",
    "is_free": true,
    "rating": "B",
    "role_tag": "厚积",
    "duel_ban": "可用"
  },
  {
    "id": "sg_xiahouyuan",
    "season": "sg",
    "faction": "魏",
    "title": "魏",
    "name": "夏侯渊",
    "hp": 4,
    "skills": [
      "sg_xiahouyuan_1"
    ],
    "intro": "夏侯渊 · 魏 · 体力 4 · 评级 A · 定位：距离压制 · 单挑：可用",
    "quote": "",
    "art": "assets/heroes/sg/sg_xiahouyuan.jpg",
    "is_free": true,
    "rating": "A",
    "role_tag": "距离压制",
    "duel_ban": "可用"
  },
  {
    "id": "sg_liubei",
    "season": "sg",
    "faction": "蜀",
    "title": "蜀",
    "name": "刘备",
    "hp": 4,
    "skills": [
      "sg_liubei_1",
      "sg_liubei_2"
    ],
    "intro": "刘备 · 蜀 · 体力 4 · 评级 A · 定位：辅助·回复 · 单挑：建议禁",
    "quote": "",
    "art": "assets/heroes/sg/sg_liubei.jpg",
    "is_free": true,
    "rating": "A",
    "role_tag": "辅助",
    "duel_ban": "建议禁"
  },
  {
    "id": "sg_guanyu",
    "season": "sg",
    "faction": "蜀",
    "title": "蜀",
    "name": "关羽",
    "hp": 4,
    "skills": [
      "sg_guanyu_1"
    ],
    "intro": "关羽 · 蜀 · 体力 4 · 评级 A · 定位：红牌转化·稳定输出 · 单挑：可用",
    "quote": "",
    "art": "assets/heroes/sg/sg_guanyu.jpg",
    "is_free": true,
    "rating": "A",
    "role_tag": "红牌转化",
    "duel_ban": "可用"
  },
  {
    "id": "sg_zhangfei",
    "season": "sg",
    "faction": "蜀",
    "title": "蜀",
    "name": "张飞",
    "hp": 4,
    "skills": [
      "sg_zhangfei_1"
    ],
    "intro": "张飞 · 蜀 · 体力 4 · 评级 B · 定位：连击·简单粗暴 · 单挑：可用",
    "quote": "",
    "art": "assets/heroes/sg/sg_zhangfei.jpg",
    "is_free": true,
    "rating": "B",
    "role_tag": "连击",
    "duel_ban": "可用"
  },
  {
    "id": "sg_zhaoyun",
    "season": "sg",
    "faction": "蜀",
    "title": "蜀",
    "name": "赵云",
    "hp": 4,
    "skills": [
      "sg_zhaoyun_1"
    ],
    "intro": "赵云 · 蜀 · 体力 4 · 评级 A · 定位：攻守互换 · 单挑：可用",
    "quote": "",
    "art": "assets/heroes/sg/sg_zhaoyun.jpg",
    "is_free": true,
    "rating": "A",
    "role_tag": "攻守互换",
    "duel_ban": "可用"
  },
  {
    "id": "sg_machao",
    "season": "sg",
    "faction": "蜀",
    "title": "蜀",
    "name": "马超",
    "hp": 4,
    "skills": [
      "sg_machao_1",
      "sg_machao_2"
    ],
    "intro": "马超 · 蜀 · 体力 4 · 评级 A · 定位：距离·强命 · 单挑：可用",
    "quote": "",
    "art": "assets/heroes/sg/sg_machao.jpg",
    "is_free": true,
    "rating": "A",
    "role_tag": "距离",
    "duel_ban": "可用"
  },
  {
    "id": "sg_zhugeliang",
    "season": "sg",
    "faction": "蜀",
    "title": "蜀",
    "name": "诸葛亮",
    "hp": 3,
    "skills": [
      "sg_zhugeliang_1",
      "sg_zhugeliang_2"
    ],
    "intro": "诸葛亮 · 蜀 · 体力 3 · 评级 S · 定位：控顶·绝对防御 · 单挑：必禁",
    "quote": "",
    "art": "assets/heroes/sg/sg_zhugeliang.jpg",
    "is_free": true,
    "rating": "S",
    "role_tag": "控顶",
    "duel_ban": "必禁"
  },
  {
    "id": "sg_huangyueying",
    "season": "sg",
    "faction": "蜀",
    "title": "蜀",
    "name": "黄月英",
    "hp": 3,
    "skills": [
      "sg_huangyueying_1",
      "sg_huangyueying_2"
    ],
    "intro": "黄月英 · 蜀 · 体力 3 · 评级 A · 定位：锦囊流 · 单挑：可用",
    "quote": "",
    "art": "assets/heroes/sg/sg_huangyueying.jpg",
    "is_free": true,
    "rating": "A",
    "role_tag": "锦囊流",
    "duel_ban": "可用"
  },
  {
    "id": "sg_huangzhong",
    "season": "sg",
    "faction": "蜀",
    "title": "蜀",
    "name": "黄忠",
    "hp": 4,
    "skills": [
      "sg_huangzhong_1"
    ],
    "intro": "黄忠 · 蜀 · 体力 4 · 评级 B · 定位：远程强命 · 单挑：可用",
    "quote": "",
    "art": "assets/heroes/sg/sg_huangzhong.jpg",
    "is_free": true,
    "rating": "B",
    "role_tag": "远程强命",
    "duel_ban": "可用"
  },
  {
    "id": "sg_weiyan",
    "season": "sg",
    "faction": "蜀",
    "title": "蜀",
    "name": "魏延",
    "hp": 4,
    "skills": [
      "sg_weiyan_1"
    ],
    "intro": "魏延 · 蜀 · 体力 4 · 评级 B · 定位：近身续航 · 单挑：可用",
    "quote": "",
    "art": "assets/heroes/sg/sg_weiyan.jpg",
    "is_free": true,
    "rating": "B",
    "role_tag": "近身续航",
    "duel_ban": "可用"
  },
  {
    "id": "sg_liushan",
    "season": "sg",
    "faction": "蜀",
    "title": "蜀",
    "name": "刘禅",
    "hp": 3,
    "skills": [
      "sg_liushan_1",
      "sg_liushan_2"
    ],
    "intro": "刘禅 · 蜀 · 体力 3 · 评级 A · 定位：免疫·额外回合 · 单挑：可用",
    "quote": "",
    "art": "assets/heroes/sg/sg_liushan.jpg",
    "is_free": true,
    "rating": "A",
    "role_tag": "免疫",
    "duel_ban": "可用"
  },
  {
    "id": "sg_sunquan",
    "season": "sg",
    "faction": "吴",
    "title": "吴",
    "name": "孙权",
    "hp": 4,
    "skills": [
      "sg_sunquan_1",
      "sg_sunquan_2"
    ],
    "intro": "孙权 · 吴 · 体力 4 · 评级 S · 定位：换牌·续航 · 单挑：建议禁",
    "quote": "",
    "art": "assets/heroes/sg/sg_sunquan.jpg",
    "is_free": true,
    "rating": "S",
    "role_tag": "换牌",
    "duel_ban": "建议禁"
  },
  {
    "id": "sg_ganning",
    "season": "sg",
    "faction": "吴",
    "title": "吴",
    "name": "甘宁",
    "hp": 4,
    "skills": [
      "sg_ganning_1"
    ],
    "intro": "甘宁 · 吴 · 体力 4 · 评级 A · 定位：拆牌·压制 · 单挑：可用",
    "quote": "",
    "art": "assets/heroes/sg/sg_ganning.jpg",
    "is_free": true,
    "rating": "A",
    "role_tag": "拆牌",
    "duel_ban": "可用"
  },
  {
    "id": "sg_lumeng",
    "season": "sg",
    "faction": "吴",
    "title": "吴",
    "name": "吕蒙",
    "hp": 4,
    "skills": [
      "sg_lumeng_1"
    ],
    "intro": "吕蒙 · 吴 · 体力 4 · 评级 B · 定位：蓄牌 · 单挑：可用",
    "quote": "",
    "art": "assets/heroes/sg/sg_lumeng.jpg",
    "is_free": true,
    "rating": "B",
    "role_tag": "蓄牌",
    "duel_ban": "可用"
  },
  {
    "id": "sg_huanggai",
    "season": "sg",
    "faction": "吴",
    "title": "吴",
    "name": "黄盖",
    "hp": 4,
    "skills": [
      "sg_huanggai_1"
    ],
    "intro": "黄盖 · 吴 · 体力 4 · 评级 A · 定位：自损换牌 · 单挑：可用",
    "quote": "",
    "art": "assets/heroes/sg/sg_huanggai.jpg",
    "is_free": true,
    "rating": "A",
    "role_tag": "自损换牌",
    "duel_ban": "可用"
  },
  {
    "id": "sg_zhouyu",
    "season": "sg",
    "faction": "吴",
    "title": "吴",
    "name": "周瑜",
    "hp": 3,
    "skills": [
      "sg_zhouyu_1",
      "sg_zhouyu_2"
    ],
    "intro": "周瑜 · 吴 · 体力 3 · 评级 A · 定位：过牌·定向伤害 · 单挑：建议禁",
    "quote": "",
    "art": "assets/heroes/sg/sg_zhouyu.jpg",
    "is_free": true,
    "rating": "A",
    "role_tag": "过牌",
    "duel_ban": "建议禁"
  },
  {
    "id": "sg_daqiao",
    "season": "sg",
    "faction": "吴",
    "title": "吴",
    "name": "大乔",
    "hp": 3,
    "skills": [
      "sg_daqiao_1",
      "sg_daqiao_2"
    ],
    "intro": "大乔 · 吴 · 体力 3 · 评级 A · 定位：延时控制·转移 · 单挑：可用",
    "quote": "",
    "art": "assets/heroes/sg/sg_daqiao.jpg",
    "is_free": true,
    "rating": "A",
    "role_tag": "延时控制",
    "duel_ban": "可用"
  },
  {
    "id": "sg_luxun",
    "season": "sg",
    "faction": "吴",
    "title": "吴",
    "name": "陆逊",
    "hp": 3,
    "skills": [
      "sg_luxun_1",
      "sg_luxun_2"
    ],
    "intro": "陆逊 · 吴 · 体力 3 · 评级 A · 定位：免疫·连补 · 单挑：可用",
    "quote": "",
    "art": "assets/heroes/sg/sg_luxun.jpg",
    "is_free": true,
    "rating": "A",
    "role_tag": "免疫",
    "duel_ban": "可用"
  },
  {
    "id": "sg_taishici",
    "season": "sg",
    "faction": "吴",
    "title": "吴",
    "name": "太史慈",
    "hp": 4,
    "skills": [
      "sg_taishici_1"
    ],
    "intro": "太史慈 · 吴 · 体力 4 · 评级 A · 定位：拼点·爆发 · 单挑：可用",
    "quote": "",
    "art": "assets/heroes/sg/sg_taishici.jpg",
    "is_free": true,
    "rating": "A",
    "role_tag": "拼点",
    "duel_ban": "可用"
  },
  {
    "id": "sg_zhoutai",
    "season": "sg",
    "faction": "吴",
    "title": "吴",
    "name": "周泰",
    "hp": 4,
    "skills": [
      "sg_zhoutai_1"
    ],
    "intro": "周泰 · 吴 · 体力 4 · 评级 B · 定位：不死 · 单挑：必禁",
    "quote": "",
    "art": "assets/heroes/sg/sg_zhoutai.jpg",
    "is_free": true,
    "rating": "B",
    "role_tag": "不死",
    "duel_ban": "必禁"
  },
  {
    "id": "sg_sunjian",
    "season": "sg",
    "faction": "吴",
    "title": "吴",
    "name": "孙坚",
    "hp": 4,
    "skills": [
      "sg_sunjian_1"
    ],
    "intro": "孙坚 · 吴 · 体力 4 · 评级 A · 定位：受伤换收益 · 单挑：可用",
    "quote": "",
    "art": "assets/heroes/sg/sg_sunjian.jpg",
    "is_free": true,
    "rating": "A",
    "role_tag": "受伤换收益",
    "duel_ban": "可用"
  },
  {
    "id": "sg_lubu",
    "season": "sg",
    "faction": "群",
    "title": "群",
    "name": "吕布",
    "hp": 4,
    "skills": [
      "sg_lubu_1"
    ],
    "intro": "吕布 · 群 · 体力 4 · 评级 S · 定位：无双·压迫 · 单挑：必禁",
    "quote": "",
    "art": "assets/heroes/sg/sg_lubu.jpg",
    "is_free": true,
    "rating": "S",
    "role_tag": "无双",
    "duel_ban": "必禁"
  },
  {
    "id": "sg_diaoshan",
    "season": "sg",
    "faction": "群",
    "title": "群",
    "name": "貂蝉",
    "hp": 3,
    "skills": [
      "sg_diaoshan_1",
      "sg_diaoshan_2"
    ],
    "intro": "貂蝉 · 群 · 体力 3 · 评级 A · 定位：离间·过牌 · 单挑：建议禁",
    "quote": "",
    "art": "assets/heroes/sg/sg_diaoshan.jpg",
    "is_free": true,
    "rating": "A",
    "role_tag": "离间",
    "duel_ban": "建议禁"
  },
  {
    "id": "sg_huatuo",
    "season": "sg",
    "faction": "群",
    "title": "群",
    "name": "华佗",
    "hp": 3,
    "skills": [
      "sg_huatuo_1",
      "sg_huatuo_2"
    ],
    "intro": "华佗 · 群 · 体力 3 · 评级 A · 定位：回血双轨 · 单挑：建议禁",
    "quote": "",
    "art": "assets/heroes/sg/sg_huatuo.jpg",
    "is_free": true,
    "rating": "A",
    "role_tag": "回血双轨",
    "duel_ban": "建议禁"
  },
  {
    "id": "sg_dongzhuo",
    "season": "sg",
    "faction": "群",
    "title": "群",
    "name": "董卓",
    "hp": 8,
    "skills": [
      "sg_dongzhuo_1",
      "sg_dongzhuo_2",
      "sg_dongzhuo_3"
    ],
    "intro": "董卓 · 群 · 体力 8 · 评级 S · 定位：血量压制·崩坏代价 · 单挑：必禁",
    "quote": "",
    "art": "assets/heroes/sg/sg_dongzhuo.jpg",
    "is_free": true,
    "rating": "S",
    "role_tag": "血量压制",
    "duel_ban": "必禁"
  },
  {
    "id": "sg_jiaxu",
    "season": "sg",
    "faction": "群",
    "title": "群",
    "name": "贾诩",
    "hp": 3,
    "skills": [
      "sg_jiaxu_1",
      "sg_jiaxu_2",
      "sg_jiaxu_3"
    ],
    "intro": "贾诩 · 群 · 体力 3 · 评级 S · 定位：禁疗·限定爆发 · 单挑：必禁",
    "quote": "",
    "art": "assets/heroes/sg/sg_jiaxu.jpg",
    "is_free": true,
    "rating": "S",
    "role_tag": "禁疗",
    "duel_ban": "必禁"
  },
  {
    "id": "sg_pangde",
    "season": "sg",
    "faction": "群",
    "title": "群",
    "name": "庞德",
    "hp": 4,
    "skills": [
      "sg_pangde_1",
      "sg_pangde_2"
    ],
    "intro": "庞德 · 群 · 体力 4 · 评级 A · 定位：距离·跟进拆牌 · 单挑：可用",
    "quote": "",
    "art": "assets/heroes/sg/sg_pangde.jpg",
    "is_free": true,
    "rating": "A",
    "role_tag": "距离",
    "duel_ban": "可用"
  },
  {
    "id": "sg_yanliangwenchou",
    "season": "sg",
    "faction": "群",
    "title": "群",
    "name": "颜良文丑",
    "hp": 4,
    "skills": [
      "sg_yanliangwenchou_1"
    ],
    "intro": "颜良文丑 · 群 · 体力 4 · 评级 B · 定位：双雄转化 · 单挑：可用",
    "quote": "",
    "art": "assets/heroes/sg/sg_yanliangwenchou.jpg",
    "is_free": true,
    "rating": "B",
    "role_tag": "双雄转化",
    "duel_ban": "可用"
  },
  {
    "id": "sg_menghuo",
    "season": "sg",
    "faction": "群",
    "title": "群",
    "name": "孟获",
    "hp": 4,
    "skills": [
      "sg_menghuo_1",
      "sg_menghuo_2"
    ],
    "intro": "孟获 · 群 · 体力 4 · 评级 B · 定位：免疫·回血 · 单挑：可用",
    "quote": "",
    "art": "assets/heroes/sg/sg_menghuo.jpg",
    "is_free": true,
    "rating": "B",
    "role_tag": "免疫",
    "duel_ban": "可用"
  },
  {
    "id": "sg_zhurong",
    "season": "sg",
    "faction": "群",
    "title": "群",
    "name": "祝融",
    "hp": 4,
    "skills": [
      "sg_zhurong_1",
      "sg_zhurong_2"
    ],
    "intro": "祝融 · 群 · 体力 4 · 评级 A · 定位：南蛮免疫·拼点夺牌 · 单挑：可用",
    "quote": "",
    "art": "assets/heroes/sg/sg_zhurong.jpg",
    "is_free": true,
    "rating": "A",
    "role_tag": "南蛮免疫",
    "duel_ban": "可用"
  },
  {
    "id": "sg_zhangjiao",
    "season": "sg",
    "faction": "群",
    "title": "群",
    "name": "张角",
    "hp": 3,
    "skills": [
      "sg_zhangjiao_1",
      "sg_zhangjiao_2",
      "sg_zhangjiao_3"
    ],
    "intro": "张角 · 群 · 体力 3 · 评级 A · 定位：闪避转雷电 · 单挑：建议禁",
    "quote": "",
    "art": "assets/heroes/sg/sg_zhangjiao.jpg",
    "is_free": true,
    "rating": "A",
    "role_tag": "闪避转雷电",
    "duel_ban": "建议禁"
  }
];

if (typeof module === "object" && module.exports) module.exports = { HEROES: HEROES };
if (typeof globalThis !== "undefined") globalThis.HEROES = HEROES;
