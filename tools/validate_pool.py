#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
七步杀 v2 · 牌池与数据层校验
运行：python tools/validate_pool.py
退出码 0 = 全绿；1 = 存在违规。
"""
import collections
import json
import os
import re
import sys

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
DATA = os.path.join(ROOT, 'src', 'js', 'data')
V2 = json.load(open(os.path.join(ROOT, 'tools', 'v2-data.json'), encoding='utf-8'))
CARDS = json.load(open(os.path.join(DATA, 'cards.json'), encoding='utf-8'))
LANG = json.load(open(os.path.join(DATA, 'lang-zh.json'), encoding='utf-8'))
ALIAS = json.load(open(os.path.join(DATA, 'alias.json'), encoding='utf-8'))
HEROES_SRC = open(os.path.join(DATA, 'heroes.js'), encoding='utf-8').read()
HEROES = json.loads(HEROES_SRC[HEROES_SRC.index('['):HEROES_SRC.rindex(']') + 1])

errors = []
def check(cond, msg):
    if not cond:
        errors.append(msg)

VALID_SUITS = {'spade', 'heart', 'club', 'diamond'}
VALID_CATEGORIES = {'basic', 'trick', 'equip'}
VALID_SUBTYPES = {'strike', 'dodge', 'heal', 'wine', 'trick_instant', 'trick_delayed',
                  'weapon', 'armor', 'mount_plus', 'mount_minus'}
VALID_DAMAGE = {'normal', 'fire', 'thunder', 'none'}

# 1. 总数与唯一主键
check(len(CARDS) == 160, '牌池总数必须为 160，实际 %d' % len(CARDS))
ids = [c['card_id'] for c in CARDS]
check(len(set(ids)) == len(ids), 'card_id 不唯一')

# 2. 必备字段与枚举
for c in CARDS:
    for k in ('card_id', 'name_key', 'key', 'suit', 'rank', 'category', 'sub_type',
              'damage_type', 'tags', 'effect_id', 'targeting'):
        check(k in c, '%s 缺少字段 %s' % (c.get('card_id'), k))
    check(c['suit'] in VALID_SUITS, '%s 非法花色 %s' % (c['card_id'], c['suit']))
    check(isinstance(c['rank'], int) and 1 <= c['rank'] <= 13, '%s 非法点数' % c['card_id'])
    check(c['category'] in VALID_CATEGORIES, '%s 非法 category' % c['card_id'])
    check(c['sub_type'] in VALID_SUBTYPES, '%s 非法 sub_type' % c['card_id'])
    check(c['damage_type'] in VALID_DAMAGE, '%s 非法 damage_type' % c['card_id'])
    check(c['color'] == ('red' if c['suit'] in ('heart', 'diamond') else 'black'),
          '%s 红黑与花色不符' % c['card_id'])
    check(c['name_key'] in LANG['cards'], '%s 的 name_key 在语言包中缺失' % c['card_id'])
    check(bool(LANG['cards'][c['name_key']]), '%s 的语言包中文为空' % c['card_id'])
    check(c['name_key'] in ALIAS['aliases'], '%s 的 name_key 未进 ALIAS' % c['card_id'])
    check(LANG['cards'][c['name_key']] in ALIAS['aliases'],
          '%s 的中文名未进 ALIAS' % c['card_id'])

# 3. 红黑 / 四花色分布
suits = collections.Counter(c['suit'] for c in CARDS)
colors = collections.Counter(c['color'] for c in CARDS)
check(colors['red'] == 80 and colors['black'] == 80,
      '红黑必须各 80，实际 %s' % dict(colors))
check(suits == {'heart': 41, 'diamond': 39, 'spade': 40, 'club': 40},
      '四花色分布必须为 ♥41 ♦39 ♠40 ♣40，实际 %s' % dict(suits))

# 4. 类别 / 子类统计
cats = collections.Counter(c['category'] for c in CARDS)
subs = collections.Counter(c['sub_type'] for c in CARDS)
keys = collections.Counter(c['key'] for c in CARDS)
check(cats == {'basic': 85, 'trick': 50, 'equip': 25},
      '基本85/锦囊50/装备25 不符，实际 %s' % dict(cats))
check(subs['weapon'] == 12 and subs['armor'] == 6 and
      subs['mount_plus'] == 4 and subs['mount_minus'] == 3,
      '装备构成不符，实际 %s' % dict(subs))
check(subs['trick_delayed'] == 7 and subs['trick_instant'] == 43,
      '锦囊延时7/非延时43 不符，实际 %s' % dict(subs))

# 5. 开火族三分、闪避/药剂全红
strike_family = [c for c in CARDS if c['sub_type'] == 'strike']
check(len(strike_family) == 44, '开火族必须 44 张，实际 %d' % len(strike_family))
check(keys['strike'] == 30, '普通开火必须 30 张，实际 %d' % keys['strike'])
check(keys['strike_fire'] == 5, '强力开火必须 5 张，实际 %d' % keys['strike_fire'])
check(keys['strike_thunder'] == 9, '电击必须 9 张，实际 %d' % keys['strike_thunder'])
check(all(c['damage_type'] == 'normal' for c in CARDS if c['key'] == 'strike'),
      '普通开火 damage_type 必须为 normal')
check(all(c['damage_type'] == 'fire' and c['color'] == 'red' for c in CARDS if c['key'] == 'strike_fire'),
      '强力开火必须全红且 fire')
check(all(c['damage_type'] == 'thunder' and c['color'] == 'black' for c in CARDS if c['key'] == 'strike_thunder'),
      '电击必须全黑且 thunder')
dodges = [c for c in CARDS if c['sub_type'] == 'dodge']
check(len(dodges) == 24 and all(c['color'] == 'red' for c in dodges), '闪避必须 24 张且全红')
heals = [c for c in CARDS if c['sub_type'] == 'heal']
check(len(heals) == 12 and all(c['color'] == 'red' for c in heals), '药剂必须 12 张且全红')
check(sum(1 for c in CARDS if c['sub_type'] == 'wine') == 5, '酒必须 5 张')

# 6. 与 v2-data.json suit_grid 逐格交叉核对
grid = V2['pool']['suit_grid']
suit_cn = {'♠': 'spade', '♥': 'heart', '♣': 'club', '♦': 'diamond'}
rank_map = {'A': 1, '2': 2, '3': 3, '4': 4, '5': 5, '6': 6, '7': 7,
            '8': 8, '9': 9, '10': 10, 'J': 11, 'Q': 12, 'K': 13}
expected = collections.Counter()
for row in grid[1:]:
    rank = rank_map[row[0]]
    for col, sym in enumerate(['♠', '♥', '♣', '♦']):
        suit = suit_cn[sym]
        for cn in row[col + 1].split('\n'):
            if cn.strip():
                expected[(suit, rank, cn.strip())] += 1
actual = collections.Counter((c['suit'], c['rank'], LANG['cards'][c['name_key']]) for c in CARDS)
check(expected == actual,
      'cards.json 与 suit_grid 不一致：缺失 %d 格、多出 %d 格' %
      (len(expected - actual), len(actual - expected)))

# 7. 英雄 / 技能 / 别名
check(len(HEROES) in (42, 82), '英雄必须为 42 或 42+40=82 位，实际 %d' % len(HEROES))
skill_ids = [sid for h in HEROES for sid in h['skills']]
check(len(skill_ids) in (95, 161), '技能引用必须为 95 或 95+66=161 条，实际 %d' % len(skill_ids))
check(len(set(skill_ids)) == len(skill_ids), 'skill_id 不唯一')
for sid in skill_ids:
    check(sid in LANG['skills'], '技能 %s 在语言包中缺失' % sid)
check(ALIAS.get('strict') is True, 'alias.json 必须启用 strict 模式')
for cn, key in [('杀', 'strike'), ('火杀', 'strike_fire'), ('雷杀', 'strike_thunder'),
                ('闪', 'dodge'), ('桃', 'heal'), ('无懈可击', 'pendant'),
                ('顺手牵羊', 'requisition'), ('借刀杀人', 'borrowed_blade'),
                ('闪电', 'starfall'), ('铁索连环', 'chain')]:
    check(ALIAS['aliases'].get(cn) == key, 'ALIAS 缺少 %s -> %s' % (cn, key))

# 8. 装备范围核对
ranges = {c['key']: c['attack_range'] for c in CARDS if c['sub_type'] == 'weapon'}
for w in V2['weapons']:
    key = next(k for k, v in LANG['cards'].items() if v == w['武器名']).split('.', 1)[1]
    check(ranges.get(key) == int(w['范围']), '武器 %s 范围不符' % key)

print('=== 七步杀 v2 牌池校验 ===')
print('牌池总数: %d  唯一 card_id: %d' % (len(CARDS), len(set(ids))))
print('类别: 基本 %d / 锦囊 %d / 装备 %d' % (cats['basic'], cats['trick'], cats['equip']))
print('四花色: ♠%d ♥%d ♣%d ♦%d   红 %d / 黑 %d' %
      (suits['spade'], suits['heart'], suits['club'], suits['diamond'], colors['red'], colors['black']))
print('开火族: %d (普通 %d / 强力 %d / 电击 %d)' %
      (len(strike_family), keys['strike'], keys['strike_fire'], keys['strike_thunder']))
print('闪避: %d 全红   药剂: %d 全红   酒: %d' %
      (len(dodges), len(heals), keys['wine']))
print('装备: 武器 %d / 防具 %d / +1坐骑 %d / -1坐骑 %d' %
      (subs['weapon'], subs['armor'], subs['mount_plus'], subs['mount_minus']))
print('英雄: %d  技能引用: %d  别名条目: %d' % (len(HEROES), len(skill_ids), len(ALIAS['aliases'])))
if errors:
    print('\n[FAIL] 共 %d 项违规:' % len(errors))
    for e in errors[:40]:
        print('  - ' + e)
    sys.exit(1)
print('[PASS] 全部校验通过')
