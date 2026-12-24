#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
七步杀 v2 · 40 位三国杀英雄数据接入生成器（只读 tools/sg40-data.json）
产出：
  src/js/data/heroes.js    42 + 40 = 82 英雄（技能数组为 skill_id 引用）
  src/js/data/lang-zh.json 补 40 英雄名/66 技能名与文本、sg40 名称→ID 映射、禁选理由
  src/js/data/sg40-spec-fallback.json 66 技能的结构化规格（仅在策划 sg40-spec.json 未到位时兜底）
"""
import json
import os
import re

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
DATA = os.path.join(ROOT, 'src', 'js', 'data')
SG = json.load(open(os.path.join(ROOT, 'tools', 'sg40-data.json'), encoding='utf-8'))
ART_DIR = os.path.join(ROOT, 'src', 'assets', 'heroes', 'sg')

# 中文名 -> 立绘英文 ID（唯一数据源，中文只写入语言包/数据层）
NAME_TO_ID = {
    '曹操': 'sg_caocao', '司马懿': 'sg_simayi', '夏侯惇': 'sg_xiahoudun',
    '张辽': 'sg_zhangliao', '许褚': 'sg_xuchu', '郭嘉': 'sg_guojia',
    '甄姬': 'sg_zhenji', '曹丕': 'sg_caopi', '曹仁': 'sg_caoren',
    '夏侯渊': 'sg_xiahouyuan', '刘备': 'sg_liubei', '关羽': 'sg_guanyu',
    '张飞': 'sg_zhangfei', '赵云': 'sg_zhaoyun', '马超': 'sg_machao',
    '诸葛亮': 'sg_zhugeliang', '黄月英': 'sg_huangyueying', '黄忠': 'sg_huangzhong',
    '魏延': 'sg_weiyan', '刘禅': 'sg_liushan', '孙权': 'sg_sunquan',
    '甘宁': 'sg_ganning', '吕蒙': 'sg_lumeng', '黄盖': 'sg_huanggai',
    '周瑜': 'sg_zhouyu', '大乔': 'sg_daqiao', '陆逊': 'sg_luxun',
    '太史慈': 'sg_taishici', '周泰': 'sg_zhoutai', '孙坚': 'sg_sunjian',
    '吕布': 'sg_lubu', '貂蝉': 'sg_diaoshan', '华佗': 'sg_huatuo',
    '董卓': 'sg_dongzhuo', '贾诩': 'sg_jiaxu', '庞德': 'sg_pangde',
    '颜良文丑': 'sg_yanliangwenchou', '孟获': 'sg_menghuo', '祝融': 'sg_zhurong',
    '张角': 'sg_zhangjiao',
}
assert len(NAME_TO_ID) == 40
for cn, hid in NAME_TO_ID.items():
    assert os.path.exists(os.path.join(ART_DIR, hid + '.jpg')), 'missing art: ' + hid

lang = json.load(open(os.path.join(DATA, 'lang-zh.json'), encoding='utf-8'))
heroes_js = open(os.path.join(DATA, 'heroes.js'), encoding='utf-8').read()
HEROES = json.loads(heroes_js[heroes_js.index('['):heroes_js.rindex(']') + 1])
HEROES = [h for h in HEROES if h.get('season') != 'sg']  # idempotent: keep only the 42 base heroes
base_ids = {h['id'] for h in HEROES}
assert len(HEROES) == 42

# 必禁 / 建议禁理由（来自 mode_spec 第 21/22 行）
BAN_REASONS = {
    '吕布': '无双要求双闪避，1v1 无解',
    '董卓': '8 体力，血线压制无法翻盘',
    '诸葛亮': '空城在对手手牌枯竭时锁死开火',
    '贾诩': '完杀使对手无法自救，斩杀线过高',
    '周泰': '不屈可反复复活，单挑时长失控',
}
SUGGEST_BAN_REASON = '单挑中续航或定向伤害过强，但仍可通过操作对抗'

lang.setdefault('heroes', {})
lang.setdefault('skills', {})
lang.setdefault('roles', {})
lang.setdefault('ban_reasons', {})
lang['roles']['duelist'] = '单挑'
lang['roles']['duel'] = '单挑'
lang['sg40_name_to_id'] = NAME_TO_ID
lang['sg40_must_ban'] = [NAME_TO_ID[n] for n in SG['stats']['duel_must_ban']]
lang['sg40_suggest_ban'] = [NAME_TO_ID[n] for n in SG['stats']['duel_suggest_ban']]
lang['sg40_lord_skill_ids'] = []
for cn, reason in BAN_REASONS.items():
    lang['ban_reasons'][NAME_TO_ID[cn]] = reason

sg_skills = []
for h in SG['heroes']:
    hid = NAME_TO_ID[h['name']]
    assert hid not in base_ids, 'duplicate hero id: ' + hid
    skill_ids = []
    for i, sk in enumerate(h['skills'], 1):
        sid = '%s_%d' % (hid, i)
        skill_ids.append(sid)
        m = re.match(r'^(.+?)（([^）]+)）\s*', sk['text'])
        skill_name = sk['name']
        skill_text = sk['text']
        stype = 'normal'
        if m:
            tag = m.group(2)
            skill_text = sk['text'][m.end():].strip()
            if '主公技' in tag: stype = 'lord'
            elif '锁定技' in tag: stype = 'locked'
            elif '限定技' in tag: stype = 'ultimate'
            elif '觉醒技' in tag: stype = 'awakening'
        lang['skills'][sid] = {'name': skill_name, 'text': skill_text}
        if stype == 'lord':
            lang['sg40_lord_skill_ids'].append(sid)
        sg_skills.append({
            'skill_id': sid,
            'hero_id': hid,
            'hero_name': h['name'],
            'skill_name': skill_name,
            'type': stype,
            'trigger': 'GAME_START',
            'condition': 'always',
            'cost': 'none',
            'limit_domain': 'LIMIT_NONE',
            'effects': [],
            'text': skill_text,
            'source': 'tools/sg40-data.json'
        })
    lang['heroes'][hid] = {
        'name': h['name'], 'title': h['kingdom'], 'faction': h['kingdom'],
        'intro': h['card_info'], 'quote': '', 'rating': h['rating'], 'role_tag': h['role_tag']
    }
    HEROES.append({
        'id': hid,
        'season': 'sg',
        'faction': h['kingdom'],
        'title': h['kingdom'],
        'name': h['name'],
        'hp': h['hp'],
        'skills': skill_ids,
        'intro': h['card_info'],
        'quote': '',
        'art': 'assets/heroes/sg/' + hid + '.jpg',
        'is_free': True,
        'rating': h['rating'],
        'role_tag': h['role_tag'],
        'duel_ban': h['duel_ban'],
    })

assert len(HEROES) == 82, len(HEROES)
assert len(sg_skills) == 66, len(sg_skills)

with open(os.path.join(DATA, 'lang-zh.json'), 'w', encoding='utf-8') as f:
    json.dump(lang, f, ensure_ascii=False, indent=2)
    f.write('\n')

with open(os.path.join(DATA, 'heroes.js'), 'w', encoding='utf-8') as f:
    f.write('// 七步杀 v2 · 全英雄基础数据（42 本作 + 40 免费三国杀英雄，由 tools/gen_v2_pool.py + gen_sg40.py 生成，请勿手工改动）\n')
    f.write('const HEROES = ' + json.dumps(HEROES, ensure_ascii=False, indent=2) + ';\n\n')
    f.write('if (typeof module === "object" && module.exports) module.exports = { HEROES: HEROES };\n')
    f.write('if (typeof globalThis !== "undefined") globalThis.HEROES = HEROES;\n')

# 兜底技能规格（仅当策划未落盘 sg40-spec.json 时由引擎加载）
with open(os.path.join(DATA, 'sg40-spec-fallback.json'), 'w', encoding='utf-8') as f:
    json.dump({'skills': sg_skills, 'stats': {'skill_total': 66, 'hero_total': 40}}, f, ensure_ascii=False, indent=2)
    f.write('\n')

print('generated heroes=%d (42+40), sg_skills=%d, must_ban=%d, suggest_ban=%d' %
      (len(HEROES), len(sg_skills), len(lang['sg40_must_ban']), len(lang['sg40_suggest_ban'])))
