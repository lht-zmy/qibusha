#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""生成并校验《七步杀》金币商城 / 成就 / 卡面卡背 / 英雄定价四份配置数据。

用法（仓库根目录）：
    python tools/gen-economy-data.py

只写以下 4 个文件：
    src/js/data/economy.json
    src/js/data/achievement.json
    src/js/data/cosmetic.json
    src/js/data/hero-pricing.json

原则：金币与积分只能从对局获得；金币只能购买静态外观（common/fine）；
卡背立绘走积分在线 AI 生图；所有数值来自 JSON，禁止写进代码。
"""

import json
import os
import sys

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
SRC = os.path.join(ROOT, 'src')
DATA = os.path.join(SRC, 'js', 'data')
OUT_ECONOMY = os.path.join(DATA, 'economy.json')
OUT_ACHIEVEMENT = os.path.join(DATA, 'achievement.json')
OUT_COSMETIC = os.path.join(DATA, 'cosmetic.json')
OUT_HERO_PRICING = os.path.join(DATA, 'hero-pricing.json')

ART_RECT = {'x': 0.06, 'y': 0.12, 'w': 0.88, 'h': 0.62}
CATEGORIES = ['strike', 'dodge', 'potion', 'trick_normal', 'trick_delay',
              'weapon', 'armor', 'mount']
CATEGORY_ART = {
    'strike': 'assets/cards/art/cardbase-strike.jpg',
    'dodge': 'assets/cards/art/cardbase-dodge.jpg',
    'potion': 'assets/cards/art/cardbase-heal.jpg',
    'trick_normal': 'assets/cards/art/cardbase-duel.jpg',
    'trick_delay': 'assets/cards/art/cardbase-starfall.jpg',
    'weapon': 'assets/cards/art/cardbase-revolver.jpg',
    'armor': 'assets/cards/art/cardbase-iron_armor.jpg',
    'mount': 'assets/cards/art/cardbase-iron_horse.jpg',
}
FREE_SEASONS = ['S1', 'S2', 'S3', 'S5', 'S6', 'S7']
SEASON_NAMES = {
    'S1': '狂野西部',
    'S2': '丛林秘宝',
    'S3': '宗教与魔法',
    'S5': '终极逆转',
    'S6': '未来狂想曲',
    'S7': '海上战争',
}
PRICE_BY_TIER = {'normal': 1800, 'elite': 3200, 'legend': 6800}
PRICE_TIER_BY_VALUE = {1800: 'normal', 3200: 'elite', 6800: 'legend'}
RATING_PRICE = {'S+': 6800, 'S': 3200, 'A': 1800, 'B': 1800}
ACHIEVEMENT_COINS = {'bronze': 100, 'silver': 200, 'gold': 400, 'legend': 800}
VALID_CONDITIONS = {
    'TOTAL_GAMES', 'TOTAL_WINS', 'WINS_BY_IDENTITY', 'WIN_STREAK',
    'DAMAGE_IN_TURN', 'CARDS_PLAYED_IN_GAME', 'GAMES_WITHOUT_DAMAGE',
    'HEROES_OWNED', 'SEASON_FULL_WIN', 'CARD_USED_COUNT',
}
PROGRESS_KEYS = {
    'TOTAL_GAMES': 'total_games',
    'TOTAL_WINS': 'total_wins',
    'WINS_BY_IDENTITY': 'wins_by_identity',
    'WIN_STREAK': 'max_win_streak',
    'DAMAGE_IN_TURN': 'max_damage_in_turn',
    'CARDS_PLAYED_IN_GAME': 'max_cards_played_in_game',
    'GAMES_WITHOUT_DAMAGE': 'games_without_damage',
    'HEROES_OWNED': 'heroes_owned',
    'SEASON_FULL_WIN': 'season_full_win',
    'CARD_USED_COUNT': 'card_used_count',
}
FORBIDDEN_SOURCE_KEYS = (
    'recharge', 'topup', 'top_up', 'iap', 'in_app', 'payment', 'paid',
    'signin', 'sign_in', 'checkin', 'check_in', 'advert', 'ad_reward',
    'share_reward', 'tutorial', 'daily_task', 'weekly_task', 'mission',
    'season_settlement', 'season_reward', 'gift_pack', 'bundle', 'coins_from_',
)


def load_json(path):
    with open(path, 'r', encoding='utf-8') as f:
        return json.load(f)


def write_json(path, obj):
    with open(path, 'w', encoding='utf-8', newline='\n') as f:
        json.dump(obj, f, ensure_ascii=False, indent=2)
        f.write('\n')


def check_art_paths():
    for cat, rel in CATEGORY_ART.items():
        full = os.path.join(SRC, rel)
        if not os.path.isfile(full):
            raise RuntimeError('缺失美术原画: %s (%s)' % (cat, full))


def build_economy():
    return {
        'version': '2.0',
        'source': 'docs/七步杀-金币商城与卡面体系提示词.md',
        'currency': {
            'coins': {'only_from_matches': True, 'recharge': False},
            'points': {
                'only_from_matches': True,
                'recharge': False,
                'per_match': {'win': 12, 'lose': 6, 'first_win_bonus': 10},
                'daily_cap': 120,
            },
        },
        'match': {
            'base': {
                'pvp_win': 60,
                'pvp_win_after_daily5': 20,
                'pvp_loss': 25,
                'ai_normal': 20,
                'ai_hard': 45,
                'ai_daily_counted_games': 3,
            },
            'identity_bonus': {
                'renegade_win': 30,
                'lord_win': 20,
                'loyalist_win': 15,
                'rebel_win': 15,
            },
            'duration_bonus': {'min_ms': 720000, 'coins': 10},
            'lose_streak': {'start_at': 2, 'step': 10, 'cap': 30},
            'first_win_daily': 80,
            'soft_cap': 180,
            'daily_cap': 1200,
            'afk_min_actions': 3,
            'surrender_half_after': 3,
        },
        'shop': {
            'avg_win_coins': 85,
            'tiers': {'normal': 1800, 'elite': 3200, 'legend': 6800},
            'free_seasons': list(FREE_SEASONS),
        },
        'cosmetics': {
            'common_price': 600,
            'fine_price': 1500,
            'art_rect': dict(ART_RECT),
        },
        'pack': {
            'first_match': True,
            'second_at_games': 50,
            'pending_days': 7,
            'remind_before_days': 3,
            'first_pool_tiers': ['common', 'fine'],
            'second_pool_max_tier': 'epic',
        },
        'achievement_coins': dict(ACHIEVEMENT_COINS),
        'studio': {
            'endpoint': '',
            'timeout_ms': 20000,
            'mode': 'online_ai',
            'cost_currency': 'points',
            'cost_points': {
                'cardback_static': 60,
                'cardface_static': 80,
                'motion_rare': 150,
                'motion_epic': 300,
            },
            'blocked_keywords': ['充值', '色情', '暴力血腥', '他人肖像', '政治敏感'],
            'templates': [
                {
                    'id': 'tpl_gem',
                    'name': '七色宝石',
                    'prompt': '七色宝石镶嵌在暗色金属纹样中，暖金勾边，无文字，无卡框，无水印',
                },
                {
                    'id': 'tpl_season',
                    'name': '赛季地貌',
                    'prompt': '荒原/丛林/圣殿/逆转/星舰/海域，$SEASON 地貌，写实厚涂，暗色基底，无文字',
                },
                {
                    'id': 'tpl_bronze',
                    'name': '做旧铜铭',
                    'prompt': '做旧铜板浮雕铭纹，宣纸暗纹底，暖金主光，无文字，无水印',
                },
            ],
        },
        'note': '当前为离线 AI 对局；PVP 与 AI 两档公式均完整配置，由对局 report.opponent 选择。金币与积分仅从对局获得，成就金币仅作为对局达成奖励；卡背立绘消耗积分走在线 AI 生图。',
    }


# 20 条成就（严格对齐 V2 §5.1）。condition 仅使用 10 种合法类型。
ACHIEVEMENTS = [
    ('ACH_FIRST_BATTLE', '初战', 'bronze', '完成 1 局对局',
     'TOTAL_GAMES', 1, None, None, None, 'total_games', 'CF_CHUHUO', False, 'general'),
    ('ACH_FIRST_WIN', '首胜', 'bronze', '赢得 1 局对局',
     'TOTAL_WINS', 1, None, None, None, 'total_wins', 'CF_SHOUKAI', False, 'general'),
    ('ACH_100_GAMES', '百战', 'bronze', '完成 100 局对局',
     'TOTAL_GAMES', 100, None, None, None, 'total_games', 'CF_BAIZHANWEN', False, 'general'),
    ('ACH_5_STREAK', '五连', 'bronze', '连胜 5 局',
     'WIN_STREAK', 5, None, None, None, 'max_win_streak', 'CF_LIANFENG', False, 'general'),
    ('ACH_EMBER', '余烬', 'bronze', '濒死自救 10 次（打出药剂）',
     'CARD_USED_COUNT', 10, None, None, 'heal', 'card_used_count', 'CF_YUJIN', False, 'general'),
    ('ACH_100_WINS', '百胜', 'silver', '赢得 100 局对局',
     'TOTAL_WINS', 100, None, None, None, 'total_wins', 'CF_BAISHENGYIN', False, 'general'),
    ('ACH_LOYAL_OATH', '忠誓', 'silver', '忠臣身份胜 20 局',
     'WINS_BY_IDENTITY', 20, 'loyalist', None, None, 'wins_by_identity', 'CF_SHOUSHI', False, 'general'),
    ('ACH_REBEL_FLAME', '逆火', 'silver', '反贼身份胜 30 局',
     'WINS_BY_IDENTITY', 30, 'rebel', None, None, 'wins_by_identity', 'CF_NIHUO', False, 'general'),
    ('ACH_THRONE', '王座', 'silver', '主公身份胜 20 局',
     'WINS_BY_IDENTITY', 20, 'lord', None, None, 'wins_by_identity', 'CF_WANGZUO', False, 'general'),
    ('ACH_SILENCE', '缄默', 'silver', '单局打出 3 张深蓝吊坠',
     'CARD_USED_COUNT', 3, None, None, 'pendant', 'card_used_count', 'CF_JIANMO', False, 'general'),
    ('ACH_OVERTHROW', '倾覆', 'silver', '单回合造成 8 点伤害',
     'DAMAGE_IN_TURN', 8, None, None, None, 'max_damage_in_turn', 'CF_QINGFU', False, 'general'),
    ('ACH_LONE_WALKER', '独行者', 'gold', '内奸身份胜 10 局',
     'WINS_BY_IDENTITY', 10, 'traitor', None, None, 'wins_by_identity', 'CF_DUXING', False, 'renegade'),
    ('ACH_1000_GAMES', '千战', 'gold', '完成 1000 局对局',
     'TOTAL_GAMES', 1000, None, None, None, 'total_games', 'CF_QIANZHANBEI', False, 'general'),
    ('ACH_UNFALLEN', '不落', 'gold', '连胜 10 局',
     'WIN_STREAK', 10, None, None, None, 'max_win_streak', 'CF_BULUO', False, 'general'),
    ('ACH_UNTOUCHED', '未触', 'gold', '全场未受伤害获胜',
     'GAMES_WITHOUT_DAMAGE', 1, None, None, None, 'games_without_damage', 'CF_WEICHU', False, 'general'),
    ('ACH_COLLECTOR', '藏家', 'gold', '拥有 30 名英雄',
     'HEROES_OWNED', 30, None, None, None, 'heroes_owned', 'CF_CANGJIA', False, 'general'),
    ('ACH_SEASON_MASTER', '赛季专精', 'gold', '单赛季 7 名英雄各胜 1 局',
     'SEASON_FULL_WIN', 7, None, '{season}', None, 'season_full_win', 'CF_ZHUANJING_{season}', False, 'general'),
    ('ACH_LONE_KING', '独行之王', 'legend', '内奸身份胜 50 局',
     'WINS_BY_IDENTITY', 50, 'traitor', None, None, 'wins_by_identity', 'CF_DUXINGZHIWANG', False, 'renegade'),
    ('ACH_5000_GAMES', '万战', 'legend', '完成 5000 局对局',
     'TOTAL_GAMES', 5000, None, None, None, 'total_games', 'CF_WANZHAN', False, 'general'),
    ('ACH_ALL_KNOWING', '全知', 'legend', '160 张牌各使用 ≥ 20 次',
     'CARD_USED_COUNT', 20, None, None, '*', 'card_used_count', 'CF_QUANZHI', False, 'general'),
]


def build_achievements():
    items = []
    for (aid, name, tier, desc, ctype, threshold, identity, season, card_key,
         pkey, reward_cosmetic, hidden, group) in ACHIEVEMENTS:
        cond = {'type': ctype, 'threshold': threshold}
        if identity is not None:
            cond['identity'] = identity
        if season is not None:
            cond['season'] = season
        if card_key is not None:
            cond['card_key'] = card_key
        items.append({
            'achievement_id': aid,
            'name': name,
            'tier': tier,
            'desc': desc,
            'condition': cond,
            'progress_key': pkey,
            'reward_coins': ACHIEVEMENT_COINS[tier],
            'reward_cosmetic_id': reward_cosmetic,
            'hidden': hidden,
            'group': group,
        })
    return {'version': '2.0', 'achievements': items}


COMMON_FACES = [
    ('CF_SUWEN_RED', '素纹·赤', '#B83A32', '#4A1B19', '#8A6A3B', '#F0C674'),
    ('CF_SUWEN_ORANGE', '素纹·橙', '#C86A28', '#4A2A16', '#8A6A3B', '#F5C97A'),
    ('CF_SUWEN_YELLOW', '素纹·黄', '#C7A030', '#443716', '#8A6A3B', '#F7E09B'),
    ('CF_SUWEN_GREEN', '素纹·绿', '#3C8A56', '#173A26', '#8A6A3B', '#A8E0B4'),
    ('CF_SUWEN_CYAN', '素纹·青', '#2C8F96', '#143A3E', '#8A6A3B', '#9BE4E8'),
    ('CF_SUWEN_BLUE', '素纹·蓝', '#2F5FA8', '#152B4A', '#8A6A3B', '#9CC4F5'),
    ('CF_SUWEN_PURPLE', '素纹·紫', '#7844A0', '#2E1B42', '#8A6A3B', '#D3A9F2'),
    ('CF_SUWEN_INK', '素纹·墨', '#4A5266', '#1B2030', '#8A6A3B', '#CBD2E0'),
]
FINE_FACE_PALETTE = {
    'S1': ('#B8783A', '#3A2416', '#C9A15A', '#F5D89A'),
    'S2': ('#3C8A56', '#173A26', '#C9A15A', '#A8E0B4'),
    'S3': ('#8C6BB0', '#2F2242', '#D4B16A', '#E8D3F5'),
    'S5': ('#3B7FA8', '#162C40', '#C9A15A', '#9CC4F5'),
    'S6': ('#2C8F96', '#122C3A', '#C9A15A', '#9BE4E8'),
    'S7': ('#2F5FA8', '#13243E', '#C9A15A', '#9CC4F5'),
}
RARE_FACES = [
    ('CF_CHUHUO', '初火', 'ACH_FIRST_BATTLE', '#C4602E', '#3A1E14', '#B08E52', '#F7CE8A'),
    ('CF_SHOUKAI', '首开', 'ACH_FIRST_WIN', '#C9963A', '#3A2A14', '#C9A15A', '#F9E1A4'),
    ('CF_BAIZHANWEN', '百战纹', 'ACH_100_GAMES', '#8C8A82', '#27262A', '#C9A15A', '#F3D79B'),
    ('CF_LIANFENG', '连锋', 'ACH_5_STREAK', '#B84A3A', '#3A1918', '#C9A15A', '#F5C088'),
    ('CF_YUJIN', '余烬', 'ACH_EMBER', '#B05A2C', '#341B15', '#B08E52', '#F0B878'),
    ('CF_DUXING', '独行', 'ACH_LONE_WALKER', '#2F6E7A', '#12262E', '#C9A15A', '#A8E6EA'),
    ('CF_QIANZHANBEI', '千战碑', 'ACH_1000_GAMES', '#7E7A6E', '#242320', '#C9A15A', '#EED6A0'),
    ('CF_BULUO', '不落', 'ACH_UNFALLEN', '#4A6EA8', '#1A2740', '#C9A15A', '#BAD4F8'),
    ('CF_WEICHU', '未触', 'ACH_UNTOUCHED', '#B3944C', '#332A1A', '#C9A15A', '#F7E5B0'),
    ('CF_CANGJIA', '藏家', 'ACH_COLLECTOR', '#7B4EA0', '#2B1C3D', '#C9A15A', '#DDBBF5'),
]
EPIC_FACES = [
    ('CF_BAISHENGYIN', '百胜印', 'ACH_100_WINS', '#C9A15A', '#3A2A16', '#E0BE78', '#FFF0BC'),
    ('CF_SHOUSHI', '守誓', 'ACH_LOYAL_OATH', '#4C84C2', '#1B2E48', '#D9B66E', '#C3DCF8'),
    ('CF_NIHUO', '逆火', 'ACH_REBEL_FLAME', '#C04A32', '#3C1816', '#D9B66E', '#F8B88C'),
    ('CF_WANGZUO', '王座', 'ACH_THRONE', '#C29A36', '#3A2B12', '#E0BE78', '#FFE7A6'),
    ('CF_JIANMO', '缄默', 'ACH_SILENCE', '#335A96', '#14233C', '#D9B66E', '#A9C9F5'),
    ('CF_QINGFU', '倾覆', 'ACH_OVERTHROW', '#A84238', '#301616', '#D9B66E', '#F4AE8E'),
]
LEGEND_FACES = [
    ('CF_DUXINGZHIWANG', '独行之王', 'ACH_LONE_KING', '#2D7C8A', '#102830', '#E8C77A', '#B4F2F5'),
    ('CF_WANZHAN', '万战', 'ACH_5000_GAMES', '#B08E46', '#2E2414', '#E8C77A', '#FFF0C2'),
    ('CF_QUANZHI', '全知', 'ACH_ALL_KNOWING', '#7B52AE', '#281B3C', '#E8C77A', '#E6C8FF'),
]


def palette(primary, secondary, frame, accent):
    return {'primary': primary, 'secondary': secondary, 'frame': frame, 'accent': accent}


def make_art_manifest():
    manifest = dict(CATEGORY_ART)
    manifest['art_rect'] = dict(ART_RECT)
    return manifest


def make_cardface(cid, name, tier, source, price_coins, motion_level, frame_style, pal,
                  unlock_rule=None, extra=None):
    entry = {
        'cosmetic_id': cid,
        'type': 'cardface',
        'name': name,
        'tier': tier,
        'source': source,
        'price_coins': price_coins,
        'motion_level': motion_level,
        'frame_style': frame_style,
        'art_rect': dict(ART_RECT),
        'palette': dict(pal),
        'art_manifest': make_art_manifest(),
    }
    entry['art_manifest']['palette'] = dict(pal)
    entry['art_manifest']['frame_style'] = frame_style
    entry['art_manifest']['motion_level'] = motion_level
    if unlock_rule is not None:
        entry['unlock_rule'] = dict(unlock_rule)
    if extra:
        entry.update(extra)
    return entry


def make_cardback(cid, name, tier, source, price_coins, motion_level, frame_style, pal,
                  unlock_rule=None):
    entry = {
        'cosmetic_id': cid,
        'type': 'cardback',
        'name': name,
        'tier': tier,
        'source': source,
        'price_coins': price_coins,
        'motion_level': motion_level,
        'frame_style': frame_style,
        'art_rect': dict(ART_RECT),
        'palette': dict(pal),
        'art_manifest': {
            'back': 'vector:' + cid,
            'art_rect': dict(ART_RECT),
        },
    }
    if unlock_rule is not None:
        entry['unlock_rule'] = dict(unlock_rule)
    return entry


def build_cosmetics():
    items = []
    # 卡面 common 8 + fine 6 = 14（首局自选包池）
    for cid, name, primary, secondary, frame, accent in COMMON_FACES:
        items.append(make_cardface(
            cid, name, 'common', 'shop', 600, 'L0', 'matte_flat',
            palette(primary, secondary, frame, accent), {'type': 'shop'}))
    for season in FREE_SEASONS:
        primary, secondary, frame, accent = FINE_FACE_PALETTE[season]
        items.append(make_cardface(
            'CF_SEASON_' + season, '赛季·' + SEASON_NAMES[season],
            'fine', 'shop', 1500, 'L1', 'gilded_gradient',
            palette(primary, secondary, frame, accent), {'type': 'shop'}))
    # 卡面 rare 10（L2 扫光，成就解锁）
    for cid, name, aid, primary, secondary, frame, accent in RARE_FACES:
        items.append(make_cardface(
            cid, name, 'rare', 'achievement', None, 'L2', 'embossed_sweep',
            palette(primary, secondary, frame, accent),
            {'type': 'achievement', 'achievement_id': aid}))
    # 卡面 epic 6（L3 插画内流动，成就解锁）
    for cid, name, aid, primary, secondary, frame, accent in EPIC_FACES:
        items.append(make_cardface(
            cid, name, 'epic', 'achievement', None, 'L3', 'gilded_relief_flow',
            palette(primary, secondary, frame, accent),
            {'type': 'achievement', 'achievement_id': aid}))
    # 卡面 legend 3（L4 呼吸 + L5 出牌释放，成就解锁）
    for cid, name, aid, primary, secondary, frame, accent in LEGEND_FACES:
        items.append(make_cardface(
            cid, name, 'legend', 'achievement', None, 'L5', 'royal_breath_release',
            palette(primary, secondary, frame, accent),
            {'type': 'achievement', 'achievement_id': aid},
            {'motion_stack': ['L4', 'L5']}))

    # 卡背 common 6（600 金币，静态）
    plain_backs = [
        ('CB_PLAIN_RED', '素面·赤', '#B83A32', '#4A1B19', '#8A6A3B', '#F0C674'),
        ('CB_PLAIN_ORANGE', '素面·橙', '#C86A28', '#4A2A16', '#8A6A3B', '#F5C97A'),
        ('CB_PLAIN_YELLOW', '素面·黄', '#C7A030', '#443716', '#8A6A3B', '#F7E09B'),
        ('CB_PLAIN_CYAN', '素面·青', '#2C8F96', '#143A3E', '#8A6A3B', '#9BE4E8'),
        ('CB_PLAIN_BLUE', '素面·蓝', '#2F5FA8', '#152B4A', '#8A6A3B', '#9CC4F5'),
        ('CB_PLAIN_PURPLE', '素面·紫', '#7844A0', '#2E1B42', '#8A6A3B', '#D3A9F2'),
    ]
    for cid, name, primary, secondary, frame, accent in plain_backs:
        items.append(make_cardback(
            cid, name, 'common', 'shop', 600, 'L0', 'matte_flat',
            palette(primary, secondary, frame, accent), {'type': 'shop'}))
    # 卡背 fine 6（赛季主题，1500 金币，静态烫金）
    for season in FREE_SEASONS:
        primary, secondary, frame, accent = FINE_FACE_PALETTE[season]
        items.append(make_cardback(
            'CB_SEASON_' + season, '赛季·' + SEASON_NAMES[season],
            'fine', 'shop', 1500, 'L1', 'gilded_gradient',
            palette(primary, secondary, frame, accent), {'type': 'shop'}))
    # 卡背 rare 4（英雄熟练度 10 级解锁，L1/L2）
    mastery_backs = [
        ('CB_MASTERY_GOLD', '熟炼·鎏金', 'L2', '#C9A15A', '#3A2A16', '#E0BE78', '#FFF0BC'),
        ('CB_MASTERY_IRON', '熟炼·玄铁', 'L1', '#6E7482', '#22262E', '#C9A15A', '#C6CEDB'),
        ('CB_MASTERY_AZURE', '熟炼·苍蓝', 'L2', '#3B7FA8', '#162C40', '#C9A15A', '#9CC4F5'),
        ('CB_MASTERY_CRIMSON', '熟炼·绯红', 'L1', '#B84A3A', '#3A1918', '#C9A15A', '#F5C088'),
    ]
    for cid, name, motion, primary, secondary, frame, accent in mastery_backs:
        items.append(make_cardback(
            cid, name, 'rare', 'mastery', None, motion,
            'mastery_breath' if motion == 'L2' else 'mastery_relief',
            palette(primary, secondary, frame, accent),
            {'type': 'mastery', 'level': 10}))

    # 「专精·{赛季}」成就卡面模板：6 季共享 1 个 cosmetic_id，按赛季动态命名
    variants = []
    for season in FREE_SEASONS:
        primary, secondary, frame, accent = FINE_FACE_PALETTE[season]
        variants.append({
            'season': season,
            'cosmetic_id': 'CF_ZHUANJING_{season}',
            'resolved_id': 'CF_ZHUANJING_' + season,
            'name': '专精·' + season,
            'tier': 'rare',
            'source': 'achievement',
            'price_coins': None,
            'motion_level': 'L2',
            'palette': palette(primary, secondary, frame, accent),
            'unlock_rule': {'type': 'achievement', 'achievement_id': 'ACH_SEASON_MASTER'},
        })
    templates = {
        'CF_ZHUANJING_{season}': {
            'achievement_id': 'ACH_SEASON_MASTER',
            'name_template': '专精·{season}',
            'tier': 'rare',
            'motion_level': 'L2',
            'frame_style': 'embossed_sweep',
            'season_param': 'season',
            'seasons': list(FREE_SEASONS),
            'variants': variants,
        }
    }
    return {
        'version': '2.0',
        'art_rect': dict(ART_RECT),
        'categories': list(CATEGORIES),
        'category_art': dict(CATEGORY_ART),
        'cosmetics': items,
        'achievement_templates': templates,
    }


def build_hero_pricing():
    meta = load_json(os.path.join(DATA, 'hero-meta.json'))
    sg_spec = load_json(os.path.join(DATA, 'sg40-spec.json'))
    sg_data = load_json(os.path.join(DATA, 'sg40-data.json'))
    # heroes.js 是 JS 字面量（const HEROES = [...]），用严格 JSON 片段解析
    with open(os.path.join(DATA, 'heroes.js'), 'r', encoding='utf-8') as f:
        js_text = f.read()
    heroes_all = json.loads(js_text[js_text.index('['):js_text.rindex(']') + 1])

    sg_spec_ids = set(s['hero_id'] for s in sg_spec['skills'])
    sg_data_rating = {h['name']: h['rating'] for h in sg_data['heroes']}
    heroes_by_id = {h['id']: h for h in heroes_all}

    heroes = []
    seen = set()
    for h in meta['heroes']:
        hid = h['hero_id']
        assert hid not in seen, '重复英雄: ' + hid
        seen.add(hid)
        price = h['price']
        tier = PRICE_TIER_BY_VALUE[price]
        heroes.append({
            'hero_id': hid,
            'price': price,
            'price_tier': tier,
            'is_free_slot': False,
            'season': h['season'],
            'rating': h['rating'],
            'source': 'hero-meta',
        })

    sg_entries = [h for h in heroes_all if h['id'].startswith('sg_')]
    assert len(sg_entries) == 40, 'SG40 英雄数不是 40: %d' % len(sg_entries)
    assert sg_spec_ids == set(h['id'] for h in sg_entries), 'sg40-spec 与 heroes.js 英雄集合不一致'
    for h in sg_entries:
        hid = h['id']
        assert hid not in seen, '重复英雄: ' + hid
        seen.add(hid)
        rating = sg_data_rating.get(h['name']) or h.get('rating')
        assert rating in RATING_PRICE, '未知 SG40 评级: %s %s' % (hid, rating)
        price = RATING_PRICE[rating]
        heroes.append({
            'hero_id': hid,
            'price': price,
            'price_tier': PRICE_TIER_BY_VALUE[price],
            'is_free_slot': False,
            'season': 'SG40',
            'rating': rating,
            'source': 'sg40-spec',
        })

    assert len(heroes) == 82, '英雄定价总数不是 82: %d' % len(heroes)
    return {
        'version': '2.0',
        'source': ['src/js/data/hero-meta.json', 'src/js/data/sg40-spec.json'],
        'heroes': heroes,
    }


def validate_generated(economy, achievements, cosmetics, hero_pricing):
    errors = []

    def err(msg):
        errors.append(msg)

    # 1) 货币与金币来源硬约束
    cur = economy['currency']
    for c in ('coins', 'points'):
        if not cur[c]['only_from_matches'] or cur[c]['recharge'] is not False:
            err('货币 %s 不是仅对局产出' % c)

    def scan_forbidden(obj, path=''):
        if isinstance(obj, dict):
            for k, v in obj.items():
                kl = str(k).lower()
                if kl == 'recharge':
                    if v is not False:
                        err('recharge 必须为 false: %s' % path)
                elif any(bad in kl for bad in FORBIDDEN_SOURCE_KEYS):
                    err('发现禁止的产币/付费字段: %s.%s' % (path, k))
                scan_forbidden(v, path + '.' + str(k))
        elif isinstance(obj, list):
            for i, v in enumerate(obj):
                scan_forbidden(v, '%s[%d]' % (path, i))

    for name, doc in (('economy', economy), ('achievement', achievements),
                      ('cosmetic', cosmetics), ('hero-pricing', hero_pricing)):
        scan_forbidden(doc, name)

    # 2) 成就
    achs = achievements['achievements']
    if len(achs) != 20:
        err('成就数不是 20: %d' % len(achs))
    cosmetic_by_id = {c['cosmetic_id']: c for c in cosmetics['cosmetics']}
    templates = cosmetics['achievement_templates']
    for a in achs:
        cond = a['condition']
        if cond['type'] not in VALID_CONDITIONS:
            err('非法 condition.type: %s' % a['achievement_id'])
        if a['progress_key'] != PROGRESS_KEYS.get(cond['type']):
            err('progress_key 不匹配: %s' % a['achievement_id'])
        if a['reward_coins'] != ACHIEVEMENT_COINS[a['tier']]:
            err('reward_coins 与档位不符: %s' % a['achievement_id'])
        rid = a['reward_cosmetic_id']
        if rid in templates:
            tpl = templates[rid]
            if tpl['achievement_id'] != a['achievement_id'] or len(tpl['variants']) != 6:
                err('成就模板不匹配: %s' % rid)
        elif rid not in cosmetic_by_id:
            err('reward_cosmetic_id 不存在: %s' % rid)
        else:
            c = cosmetic_by_id[rid]
            if c['type'] != 'cardface' or c['source'] != 'achievement' or c['price_coins'] is not None:
                err('成就奖励卡面不合法: ' + rid)
            if c.get('unlock_rule', {}).get('achievement_id') != a['achievement_id']:
                err('成就与卡面 unlock_rule 不对应: ' + rid)
    renegades = [a['achievement_id'] for a in achs if a['group'] == 'renegade']
    if renegades != ['ACH_LONE_WALKER', 'ACH_LONE_KING']:
        err('renegade 组不是恰好两条内奸成就: %s' % renegades)

    # 3) 卡面 / 卡背
    cardfaces = [c for c in cosmetics['cosmetics'] if c['type'] == 'cardface']
    cardbacks = [c for c in cosmetics['cosmetics'] if c['type'] == 'cardback']
    tiers = {t: sum(1 for c in cardfaces if c['tier'] == t)
             for t in ('common', 'fine', 'rare', 'epic', 'legend')}
    if len(cardfaces) != 33 or tiers != {'common': 8, 'fine': 6, 'rare': 10, 'epic': 6, 'legend': 3}:
        err('卡面分级数量不符: total=%d %s' % (len(cardfaces), tiers))
    if len(cardbacks) != 16:
        err('卡背数不是 16: %d' % len(cardbacks))
    back_tiers = {t: sum(1 for c in cardbacks if c['tier'] == t)
                  for t in ('common', 'fine', 'rare')}
    if back_tiers != {'common': 6, 'fine': 6, 'rare': 4}:
        err('卡背分级数量不符: %s' % back_tiers)

    allowed_motion = {
        'common': {'L0', 'L1'}, 'fine': {'L0', 'L1'}, 'rare': {'L2'},
        'epic': {'L3'}, 'legend': {'L4', 'L5'},
    }
    pool = 0
    for c in cosmetics['cosmetics']:
        tier, source = c['tier'], c['source']
        if tier in ('rare', 'epic', 'legend') and (source == 'shop' or c['price_coins'] is not None):
            err('金币买到动效/高稀有外观: %s' % c['cosmetic_id'])
        if source == 'shop':
            expected = economy['cosmetics']['common_price'] if tier == 'common' else economy['cosmetics']['fine_price']
            if tier not in ('common', 'fine') or c['price_coins'] != expected:
                err('商城价格或档位不符: %s' % c['cosmetic_id'])
        else:
            if c['price_coins'] is not None:
                err('非商城外观 price_coins 必须为 null: %s' % c['cosmetic_id'])
            if c.get('unlock_rule', {}).get('type') not in ('achievement', 'mastery'):
                err('非商城外观缺少合法 unlock_rule: %s' % c['cosmetic_id'])
        valid_motion = allowed_motion.get(tier, set())
        if c['type'] == 'cardback' and tier == 'rare':
            valid_motion = {'L1', 'L2'}
        if c['motion_level'] not in valid_motion:
            err('tier/motion_level 强校验失败: %s' % c['cosmetic_id'])
        if c['art_rect'] != ART_RECT:
            err('art_rect 不一致: %s' % c['cosmetic_id'])
        if c['type'] == 'cardface':
            if source == 'shop' and tier in economy['pack']['first_pool_tiers']:
                pool += 1
            am = c['art_manifest']
            if set(k for k in am if k in CATEGORIES) != set(CATEGORIES):
                err('art_manifest 缺少 8 品类: %s' % c['cosmetic_id'])
            for cat, rel in CATEGORY_ART.items():
                if am.get(cat) != rel or not os.path.isfile(os.path.join(SRC, rel)):
                    err('art_manifest 路径不存在或不匹配: %s.%s' % (c['cosmetic_id'], cat))
            if am.get('art_rect') != ART_RECT:
                err('art_manifest.art_rect 不一致: %s' % c['cosmetic_id'])
        else:
            am = c['art_manifest']
            if am.get('back') != 'vector:' + c['cosmetic_id'] or am.get('art_rect') != ART_RECT:
                err('cardback art_manifest 不合法: %s' % c['cosmetic_id'])
    if pool != 14:
        err('首局自选包池不是 14 套: %d' % pool)

    # 4) 英雄定价
    hp_list = hero_pricing['heroes']
    hp_map = {h['hero_id']: h for h in hp_list}
    if len(hp_list) != 82 or len(hp_map) != 82:
        err('英雄定价不是 82 条且不重复: total=%d unique=%d' % (len(hp_list), len(hp_map)))
    meta = load_json(os.path.join(DATA, 'hero-meta.json'))
    for h in meta['heroes']:
        e = hp_map.get(h['hero_id'])
        if not e or e['price'] != h['price'] or e['price_tier'] != PRICE_TIER_BY_VALUE[h['price']] or e['is_free_slot'] is not False:
            err('hero-meta 价格不一致: %s' % h['hero_id'])
    for h in hp_list:
        if h['price'] != PRICE_BY_TIER.get(h['price_tier']) or h['is_free_slot'] is not False:
            err('英雄定价档位不一致: %s' % h['hero_id'])

    if errors:
        raise RuntimeError('生成结果校验失败:\n' + '\n'.join(errors))


def main():
    check_art_paths()
    economy = build_economy()
    achievements = build_achievements()
    cosmetics = build_cosmetics()
    hero_pricing = build_hero_pricing()
    validate_generated(economy, achievements, cosmetics, hero_pricing)
    write_json(OUT_ECONOMY, economy)
    write_json(OUT_ACHIEVEMENT, achievements)
    write_json(OUT_COSMETIC, cosmetics)
    write_json(OUT_HERO_PRICING, hero_pricing)
    cf = [c for c in cosmetics['cosmetics'] if c['type'] == 'cardface']
    cb = [c for c in cosmetics['cosmetics'] if c['type'] == 'cardback']
    print('OK: economy / achievement(%d) / cosmetic(cardface=%d, cardback=%d) / hero-pricing(%d)' %
          (len(achievements['achievements']), len(cf), len(cb), len(hero_pricing['heroes'])))
    return 0


if __name__ == '__main__':
    try:
        sys.exit(main())
    except Exception as exc:
        print('FAIL:', exc, file=sys.stderr)
        sys.exit(1)
