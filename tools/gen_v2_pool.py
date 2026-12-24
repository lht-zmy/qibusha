#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
七步杀 v2 · 编程化数据层生成器
唯一数据源：tools/v2-data.json（只读）
产出：
  src/js/data/cards.json    160 张牌，逐格展开 suit_grid
  src/js/data/lang-zh.json  中文语言包（牌名/技能名/装备名/效果文本）
  src/js/data/alias.json    旧中文名 -> 英文键映射 + normalize() 规则
  src/js/data/heroes.js     42 英雄基础数据，skills 为 skill_id 引用
"""
import json
import os
import re
from collections import OrderedDict

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
SRC = os.path.join(ROOT, 'tools', 'v2-data.json')
OUT = os.path.join(ROOT, 'src', 'js', 'data')

with open(SRC, encoding='utf-8') as f:
    V2 = json.load(f)
SPEC_PATH = os.path.join(ROOT, 'tools', 'skills-spec.json')
SPEC = json.load(open(SPEC_PATH, encoding='utf-8')) if os.path.exists(SPEC_PATH) else None
SKILL_IDS_BY_HERO = OrderedDict()
if SPEC:
    for s in SPEC['skills']:
        SKILL_IDS_BY_HERO.setdefault(s['hero_index'], []).append(s['skill_id'])
    # Runtime copy for browser / Capacitor asset packaging (never modifies tools/skills-spec.json).
    with open(os.path.join(OUT, 'skills-spec.json'), 'w', encoding='utf-8') as f:
        json.dump(SPEC, f, ensure_ascii=False, indent=2)
        f.write('\n')

SUITS = ['spade', 'heart', 'club', 'diamond']
SUIT_CN = {'spade': '♠', 'heart': '♥', 'club': '♣', 'diamond': '♦'}
RANKS = ['A', '2', '3', '4', '5', '6', '7', '8', '9', '10', 'J', 'Q', 'K']
RANK_NUM = {r: i + 1 for i, r in enumerate(RANKS)}

# ---------------------------------------------------------------------------
# 46 种牌的英文定义（逻辑层唯一标识；中文只在 lang-zh.json / alias.json）
# ---------------------------------------------------------------------------
# (cn, key, category, sub_type, damage_type, effect_id, targeting, attack_range, slot, tags, orig)
CARD_DEFS = [
    # --- 基本牌 85 ---
    ('普通开火', 'strike',          'basic', 'strike',  'normal',  'EFF_STRIKE',           'single_enemy_in_range', 0, None, ['strike', 'per_turn_limit'], '杀'),
    ('强力开火', 'strike_fire',     'basic', 'strike',  'fire',    'EFF_STRIKE_FIRE',      'single_enemy_in_range', 0, None, ['strike', 'fire', 'per_turn_limit'], '火杀'),
    ('电击',     'strike_thunder',  'basic', 'strike',  'thunder', 'EFF_STRIKE_THUNDER',   'single_enemy_in_range', 0, None, ['strike', 'thunder', 'per_turn_limit'], '雷杀'),
    ('闪避',     'dodge',           'basic', 'dodge',   'none',    'EFF_DODGE',            'none',                  0, None, ['response', 'all_red'], '闪'),
    ('药剂',     'heal',            'basic', 'heal',    'none',    'EFF_HEAL',             'self',                  0, None, ['rescue', 'all_red'], '桃'),
    ('酒',       'wine',            'basic', 'wine',    'none',    'EFF_WINE',             'self',                  0, None, ['rescue', 'damage_boost'], '酒'),

    # --- 锦囊 50：非延时 43（12 种） ---
    ('悖论窃影', 'paradox',         'trick', 'trick_instant', 'none', 'EFF_DRAW_TWO',        'self',                  0, None, ['trick', 'negatable'], '无中生有'),
    ('变量清除', 'purge',           'trick', 'trick_instant', 'none', 'EFF_DISCARD_CARD',    'single_other',          0, None, ['trick', 'negatable'], '过河拆桥'),
    ('信仰征用', 'requisition',     'trick', 'trick_instant', 'none', 'EFF_TAKE_CARD',       'single_nearby',         0, None, ['trick', 'negatable'], '顺手牵羊'),
    ('真理交锋', 'duel',            'trick', 'trick_instant', 'none', 'EFF_DUEL',            'single_other',          0, None, ['trick', 'negatable'], '决斗'),
    ('血色夜幕', 'nightfall',       'trick', 'trick_instant', 'none', 'EFF_NIGHTFALL',       'all_other',             0, None, ['trick', 'negatable', 'global'], '南蛮入侵'),
    ('焦土弹雨', 'barrage',         'trick', 'trick_instant', 'none', 'EFF_BARRAGE',         'all_other',             0, None, ['trick', 'negatable', 'global'], '万箭齐发'),
    ('心辉初绽', 'bloom',           'trick', 'trick_instant', 'none', 'EFF_BLOOM',           'all',                   0, None, ['trick', 'negatable', 'global'], '桃园结义'),
    ('丛林之心', 'jungle_heart',    'trick', 'trick_instant', 'none', 'EFF_JUNGLE_HEART',    'all',                   0, None, ['trick', 'negatable', 'global', 'whole_negate'], '五谷丰登'),
    ('他手之刃', 'borrowed_blade',  'trick', 'trick_instant', 'none', 'EFF_BORROWED_BLADE',  'single_armed_other',    0, None, ['trick', 'negatable'], '借刀杀人'),
    ('深蓝吊坠', 'pendant',         'trick', 'trick_instant', 'none', 'EFF_NEGATE_TRICK',    'response',              0, None, ['trick', 'response', 'lifo', 'all_red'], '无懈可击'),
    ('思维圣殿', 'chain',           'trick', 'trick_instant', 'none', 'EFF_CHAIN',           'one_or_two',            0, None, ['trick', 'negatable'], '铁索连环'),
    ('净化之火', 'purify_fire',     'trick', 'trick_instant', 'none', 'EFF_PURIFY_FIRE',     'single_other',          0, None, ['trick', 'negatable'], '火攻'),

    # --- 锦囊 50：延时 7（3 种） ---
    ('终极逆转', 'reverse',         'trick', 'trick_delayed', 'none', 'EFF_DELAY_REVERSE',   'single_other',          0, None, ['trick', 'delayed', 'negatable'], '乐不思蜀'),
    ('焦土纪元', 'scorched',        'trick', 'trick_delayed', 'none', 'EFF_DELAY_SCORCHED',  'single_nearby',         0, None, ['trick', 'delayed', 'negatable'], '兵粮寸断'),
    ('星殒之劫', 'starfall',        'trick', 'trick_delayed', 'none', 'EFF_DELAY_STARFALL',  'self_or_next',          0, None, ['trick', 'delayed', 'thunder_damage', 'spade_2_to_9'], '闪电'),

    # --- 装备 25：武器 12 ---
    ('加特林机枪', 'gatling',        'equip', 'weapon',    'none', 'EFF_GATLING',          'self', 3, 'weapon',    ['unlimited_strike'], '诸葛连弩'),
    ('魔法权杖',   'magic_wand',     'equip', 'weapon',    'none', 'EFF_MAGIC_WAND',       'self', 4, 'weapon',    ['convert_strike_fire'], '朱雀羽扇'),
    ('十字连弩',   'crossbow',       'equip', 'weapon',    'none', 'EFF_CROSSBOW',         'self', 3, 'weapon',    ['extra_targets'], '方天画戟'),
    ('定时炸弹',   'time_bomb',      'equip', 'weapon',    'none', 'EFF_TIME_BOMB',        'self', 2, 'weapon',    ['force_hit_on_dodge'], '贯石斧'),
    ('海神三叉戟', 'trident',        'equip', 'weapon',    'none', 'EFF_TRIDENT',          'self', 4, 'weapon',    ['follow_up_strike'], '青龙偃月刀'),
    ('左轮手枪',   'revolver',       'equip', 'weapon',    'none', 'EFF_REVOLVER',         'self', 2, 'weapon',    ['empty_hand_bonus'], '古锭刀'),
    ('猎鹿狙击枪', 'deer_sniper',    'equip', 'weapon',    'none', 'EFF_DEER_SNIPER',      'self', 5, 'weapon',    ['ignore_armor'], '青釭剑'),
    ('古灵精怪枪', 'odd_gun',        'equip', 'weapon',    'none', 'EFF_ODD_GUN',          'self', 2, 'weapon',    ['two_cards_as_strike'], '丈八蛇矛'),
    ('双管猎枪',   'shotgun',        'equip', 'weapon',    'none', 'EFF_SHOTGUN',          'self', 2, 'weapon',    ['prevent_damage_discard_two'], '寒冰剑'),
    ('制式火铳',   'standard_musket','equip', 'weapon',    'none', 'EFF_STANDARD_MUSKET',  'self', 3, 'weapon',    ['no_dodge'], None),
    ('圣十字架',   'holy_cross',     'equip', 'weapon',    'none', 'EFF_HOLY_CROSS',       'self', 2, 'weapon',    ['heal_on_damage'], None),
    ('鱼雷',       'torpedo',        'equip', 'weapon',    'none', 'EFF_TORPEDO',          'self', 2, 'weapon',    ['discard_mount'], '麒麟弓'),

    # --- 装备 25：防具 6 ---
    ('藤蔓护甲',   'vine_armor',     'equip', 'armor',     'none', 'EFF_ARMOR_VINE',       'self', 0, 'armor',     ['block_normal_strike', 'block_nightfall', 'block_barrage', 'fire_vuln'], '藤甲'),
    ('龙鳞甲',     'dragon_armor',   'equip', 'armor',     'none', 'EFF_ARMOR_DRAGON',     'self', 0, 'armor',     ['block_normal_strike', 'block_nightfall', 'block_barrage', 'fire_vuln'], '藤甲'),
    ('圣光胸甲',   'holy_armor',     'equip', 'armor',     'none', 'EFF_ARMOR_HOLY',       'self', 0, 'armor',     ['block_black_strike'], '仁王盾'),
    ('相位护盾',   'phase_shield',   'equip', 'armor',     'none', 'EFF_ARMOR_JUDGE_DODGE','self', 0, 'armor',     ['judge_dodge'], '八卦阵'),
    ('深潜服',     'deep_suit',      'equip', 'armor',     'none', 'EFF_ARMOR_JUDGE_DODGE','self', 0, 'armor',     ['judge_dodge'], '八卦阵'),
    ('玄铁重铠',   'iron_armor',     'equip', 'armor',     'none', 'EFF_ARMOR_IRON',       'self', 0, 'armor',     ['cap_damage_1', 'heal_on_lose'], '白银狮子'),

    # --- 装备 25：坐骑 7 ---
    ('铁甲战马（+1）', 'iron_horse',    'equip', 'mount_plus',  'none', 'EFF_DIST_PLUS_1',  'self', 0, 'horsePlus',  ['dist_plus_1'], None),
    ('装甲履带车（+1）','armored_track','equip', 'mount_plus',  'none', 'EFF_DIST_PLUS_1',  'self', 0, 'horsePlus',  ['dist_plus_1'], None),
    ('龙魂坐骑（+1）', 'dragon_mount',  'equip', 'mount_plus',  'none', 'EFF_DIST_PLUS_1',  'self', 0, 'horsePlus',  ['dist_plus_1'], None),
    ('相位滑板（+1）', 'phase_board',   'equip', 'mount_plus',  'none', 'EFF_DIST_PLUS_1',  'self', 0, 'horsePlus',  ['dist_plus_1'], None),
    ('赤焰摩托（-1）', 'flame_moto',    'equip', 'mount_minus', 'none', 'EFF_DIST_MINUS_1', 'self', 0, 'horseMinus', ['dist_minus_1'], None),
    ('荒野摩托（-1）', 'wild_moto',     'equip', 'mount_minus', 'none', 'EFF_DIST_MINUS_1', 'self', 0, 'horseMinus', ['dist_minus_1'], None),
    ('疾风快艇（-1）', 'wind_boat',     'equip', 'mount_minus', 'none', 'EFF_DIST_MINUS_1', 'self', 0, 'horseMinus', ['dist_minus_1'], None),
]

DEF_BY_CN = {d[0]: d for d in CARD_DEFS}
DEF_BY_KEY = {d[1]: d for d in CARD_DEFS}
assert len(CARD_DEFS) == 46, len(CARD_DEFS)

# 收集效果文本（唯一数据源 v2-data.json）
EFFECT_TEXT = {}
for table, col in [('basic_index', 3), ('trick_index', 3), ('equip_index', 3)]:
    for row in V2['pool'][table][1:]:
        if row[0] in DEF_BY_CN:
            EFFECT_TEXT[DEF_BY_CN[row[0]][1]] = row[col]
# ---------------------------------------------------------------------------
# 1. 展开 suit_grid -> cards.json（160 张，card_id 唯一）
# ---------------------------------------------------------------------------
def suit_prefix(suit):
    return {'spade': 'S', 'heart': 'H', 'club': 'C', 'diamond': 'D'}[suit]

def key_tag(key, n):
    return ('%s_%02d' % (key.upper(), n))

cards = []
seen_ids = set()
grid = V2['pool']['suit_grid']
assert grid[0] == ['点数', '♠ 黑桃', '♥ 红桃', '♣ 梅花', '♦ 方块']
for row in grid[1:]:
    rank_str = row[0]
    rank = RANK_NUM[rank_str]
    for col, suit in enumerate(SUITS):
        cell = row[col + 1]
        names = [x.strip() for x in cell.split('\n') if x.strip()]
        per_name = {}
        for cn in names:
            assert cn in DEF_BY_CN, 'Unknown card name in suit_grid: %s' % cn
            d = DEF_BY_CN[cn]
            key = d[1]
            per_name[key] = per_name.get(key, 0) + 1
            cid = '%s%s_%s_%02d' % (suit_prefix(suit), rank_str, key.upper(), per_name[key])
            assert cid not in seen_ids, 'Duplicate card_id: %s' % cid
            seen_ids.add(cid)
            card = OrderedDict()
            card['card_id'] = cid
            card['name_key'] = 'card.' + key
            card['key'] = key
            card['suit'] = suit
            card['color'] = 'red' if suit in ('heart', 'diamond') else 'black'
            card['rank'] = rank
            card['rank_label'] = rank_str
            card['category'] = d[2]
            card['sub_type'] = d[3]
            card['damage_type'] = d[4]
            card['effect_id'] = d[5]
            card['targeting'] = d[6]
            card['attack_range'] = d[7]
            card['slot'] = d[8]
            card['tags'] = list(d[9])
            cards.append(card)

assert len(cards) == 160, len(cards)
with open(os.path.join(OUT, 'cards.json'), 'w', encoding='utf-8') as f:
    json.dump(cards, f, ensure_ascii=False, indent=2)
    f.write('\n')

# ---------------------------------------------------------------------------
# 2. 语言包 lang-zh.json
# ---------------------------------------------------------------------------
lang = OrderedDict()
lang['version'] = '2.0.0'
lang['source'] = 'tools/v2-data.json'
lang['cards'] = OrderedDict(('card.' + d[1], d[0]) for d in CARD_DEFS)
lang['card_effects'] = OrderedDict(('card.' + key, EFFECT_TEXT.get(key, '')) for key in DEF_BY_KEY)
lang['card_aliases_orig'] = OrderedDict(('card.' + d[1], d[10]) for d in CARD_DEFS if d[10])
lang['equip'] = OrderedDict(('equip.' + d[1], d[0]) for d in CARD_DEFS if d[2] == 'equip')
lang['effects'] = OrderedDict((d[5], EFFECT_TEXT.get(d[1], '')) for d in CARD_DEFS)
lang['skills'] = OrderedDict()
lang['heroes'] = OrderedDict()
lang['phases'] = OrderedDict([
    ('prepare', '准备'), ('judge', '判定'), ('draw', '摸牌'),
    ('play', '出牌'), ('discard', '弃牌'), ('end', '结束')
])
lang['identities'] = OrderedDict([
    ('lord', '主公'), ('loyalist', '忠臣'), ('rebel', '反贼'), ('traitor', '内奸'), ('unknown', '未知')
])
lang['ui'] = OrderedDict([
    ('prompt.dodge', '是否打出「闪避」？'),
    ('prompt.strike', '是否打出「开火」？'),
    ('prompt.heal', '是否打出「药剂」？'),
    ('prompt.pendant', '是否打出「深蓝吊坠」？'),
    ('event.damage', '受到伤害'),
    ('event.dodge', '闪避'),
    ('event.judge', '判定'),
    ('event.death', '死亡'),
])
with open(os.path.join(OUT, 'lang-zh.json'), 'w', encoding='utf-8') as f:
    json.dump(lang, f, ensure_ascii=False, indent=2)
    f.write('\n')

# ---------------------------------------------------------------------------
# 3. 别名表 alias.json（旧中文名 -> 英文键，唯一数据源 + normalize 规则）
# ---------------------------------------------------------------------------
aliases = OrderedDict()
counts = OrderedDict()
for d in CARD_DEFS:
    cn, key = d[0], d[1]
    aliases[key] = key                       # 英文键幂等
    aliases['card.' + key] = key
    aliases[cn] = key                        # 新中文名
    if d[10]:
        aliases[d[10]] = key                 # 三国杀原名
    aliases[re.sub(r'[（(][+-]1[)）]', '', cn)] = key  # 坐骑去括号简写
    counts[key] = 0
for c in cards:
    counts[c['key']] += 1

# 额外常见旧简称 / 历史存档键
EXTRA_ALIAS = {
    '火杀': 'strike_fire', '雷杀': 'strike_thunder', '普通杀': 'strike',
    '闪': 'dodge', '桃': 'heal', '酒': 'wine', '杀': 'strike',
    '无中生有': 'paradox', '无中': 'paradox',
    '过河拆桥': 'purge', '过拆': 'purge',
    '顺手牵羊': 'requisition', '顺手': 'requisition',
    '决斗': 'duel', '南蛮入侵': 'nightfall', '南蛮': 'nightfall',
    '万箭齐发': 'barrage', '万箭': 'barrage',
    '桃园结义': 'bloom', '桃园': 'bloom',
    '五谷丰登': 'jungle_heart', '五谷': 'jungle_heart',
    '借刀杀人': 'borrowed_blade', '借刀': 'borrowed_blade',
    '无懈可击': 'pendant', '无懈': 'pendant',
    '铁索连环': 'chain', '铁索': 'chain',
    '火攻': 'purify_fire',
    '乐不思蜀': 'reverse', '乐': 'reverse',
    '兵粮寸断': 'scorched', '兵粮': 'scorched',
    '闪电': 'starfall',
    'sha': 'strike', 'shan': 'dodge', 'tao': 'heal', 'jiu': 'wine',
    'wuzhong': 'paradox', 'guohe': 'purge', 'shunshou': 'requisition',
    'juedou': 'duel', 'nanman': 'nightfall', 'wanjian': 'barrage',
    'taoyuan': 'bloom', 'wugu': 'jungle_heart', 'jiedao': 'borrowed_blade',
    'wuxie': 'pendant', 'le': 'reverse', 'bing': 'scorched',
    '诸葛连弩': 'gatling', '朱雀羽扇': 'magic_wand', '方天画戟': 'crossbow',
    '贯石斧': 'time_bomb', '青龙偃月刀': 'trident', '古锭刀': 'revolver',
    '青釭剑': 'deer_sniper', '丈八蛇矛': 'odd_gun', '寒冰剑': 'shotgun',
    '藤甲': 'vine_armor', '仁王盾': 'holy_armor', '八卦阵': 'phase_shield',
    '白银狮子': 'iron_armor',
}
aliases.update(EXTRA_ALIAS)
alias_json = OrderedDict()
alias_json['version'] = '2.0.0'
alias_json['strict'] = True
alias_json['strip_pattern'] = '[\\s「」【】《》：:·]'
alias_json['error_code'] = 'ALIAS_UNMAPPED'
alias_json['aliases'] = aliases
alias_json['counts'] = counts
alias_json['reverse'] = OrderedDict((k, DEF_BY_CN[v[0]][0]) for k, v in [(d[1], d) for d in CARD_DEFS])
with open(os.path.join(OUT, 'alias.json'), 'w', encoding='utf-8') as f:
    json.dump(alias_json, f, ensure_ascii=False, indent=2)
    f.write('\n')

# ---------------------------------------------------------------------------
# 4. 英雄基础数据 heroes.js（42 位；skills 为 skill_id 引用；中文展示进语言包）
# ---------------------------------------------------------------------------
old_src = open(os.path.join(OUT, 'heroes.js'), encoding='utf-8').read()
old_heroes = json.loads(old_src[old_src.index('['):old_src.rindex(']') + 1])
old_by_key = {(h['name'], h['title']): h for h in old_heroes}

heroes = []
for h in V2['heroes']:
    old = old_by_key[(h['name'], h['title'])]
    hid = old['id']
    m = re.search(r'体力\s*(\d+)', h['card_info'])
    hp = int(m.group(1)) if m else int(old['hp'])
    skill_ids = (SKILL_IDS_BY_HERO.get(h['index']) if SPEC else None) or \
                ['%s_s%d' % (hid, i) for i in range(1, len(h['skills']) + 1)]
    heroes.append(OrderedDict([
        ('id', hid),
        ('season', old['season']),
        ('faction', old['faction']),
        ('title', h['title']),
        ('name', h['name']),
        ('hp', hp),
        ('skills', skill_ids),
        ('intro', old['intro']),
        ('quote', old['quote']),
        ('art', old['art']),
    ]))
    lang['heroes'][hid] = OrderedDict([
        ('name', h['name']), ('title', h['title']), ('faction', old['faction']),
        ('intro', old['intro']), ('quote', old['quote']),
    ])
    for i, sk in enumerate(h['skills'], 1):
        sid = skill_ids[i - 1]
        lang['skills'][sid] = OrderedDict([('name', sk['name']), ('text', sk['text'])])

# 语言包补写英雄与技能中文
with open(os.path.join(OUT, 'lang-zh.json'), 'w', encoding='utf-8') as f:
    json.dump(lang, f, ensure_ascii=False, indent=2)
    f.write('\n')

lines = [
    '// 七步杀 v2 · 英雄基础数据（由 tools/gen_v2_pool.py 从 tools/v2-data.json 生成，请勿手工改动）',
    '// skills 为 skill_id 引用，技能结构化规格见 tools/skills-spec.json；中文展示统一在 lang-zh.json。',
    'const HEROES = ' + json.dumps(heroes, ensure_ascii=False, indent=2) + ';',
    '',
    'if (typeof module === "object" && module.exports) module.exports = { HEROES: HEROES };',
    'if (typeof globalThis !== "undefined") globalThis.HEROES = HEROES;',
    ''
]
with open(os.path.join(OUT, 'heroes.js'), 'w', encoding='utf-8') as f:
    f.write('\n'.join(lines))

print('generated cards=%d, aliases=%d, heroes=%d, skills=%d' %
      (len(cards), len(aliases), len(heroes), sum(len(h['skills']) for h in heroes)))
