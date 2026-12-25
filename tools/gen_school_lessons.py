#!/usr/bin/env python3
"""七步杀 · 技能演示课程表生成器（学堂重构提示词 V1.1 §4.4）

从唯一数据源生成 161 节真实引擎课程：每英雄每技能一课，独立打勾。
输出：src/js/data/school-lessons.json
"""
import json
import re
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
DATA = ROOT / 'src/js/data'

heroes_js = (DATA / 'heroes.js').read_text(encoding='utf-8')
arr = json.loads(heroes_js[heroes_js.index('['):heroes_js.rindex(']') + 1])
spec = json.loads((DATA / 'skills-spec.json').read_text(encoding='utf-8'))
lang = json.loads((DATA / 'lang-zh.json').read_text(encoding='utf-8'))
spec_by_id = {s['skill_id']: s for s in spec['skills']}
skills_zh = lang.get('skills', {})

TYPE_CN = {'active': '主动技', 'normal': '普通技', 'passive': '锁定技', 'locked': '锁定技',
           'limited': '限定技', 'awakening': '觉醒技', 'trigger': '触发技'}
TRIGGER_CN = {'PHASE_START': '准备阶段', 'PHASE_PLAY': '出牌阶段', 'PHASE_DISCARD': '弃牌阶段',
              'ON_DAMAGE': '受伤时', 'ON_HP_CHANGE': '体力变化时', 'ON_CARD_USED': '使用牌时',
              'ON_TURN_START': '回合开始时', 'ON_TURN_END': '回合结束时', 'ON_JUDGE': '判定时',
              'ON_DYING': '濒死时', 'ON_DEATH': '阵亡时', 'ALWAYS': '常驻'}

lessons = []
for h in arr:
    for idx, sid in enumerate(h.get('skills', [])):
        zh = skills_zh.get(sid, {})
        sp = spec_by_id.get(sid, {})
        name = zh.get('name') or sp.get('skill_name') or sid
        text = zh.get('text') or ''
        first = re.split(r'[\n。；;]', text.replace('\n', ' '))[0].strip()
        typ = TYPE_CN.get(sp.get('type', ''), '主动技')
        phase = TRIGGER_CN.get(sp.get('trigger', ''), '出牌阶段')
        cost = sp.get('cost', 'none')
        cost_cn = '弃 1 张牌' if 'discard' in str(cost) else ('失去 1 点体力' if 'hp' in str(cost) else '无')
        is_passive = typ in ('锁定技', '触发技', '普通技') and sp.get('trigger') not in ('PHASE_PLAY', 'PHASE_START')
        summary = ('【' + name + '】' + (first[:38] + ('…' if len(first) > 38 else '')) if first
                   else '【' + name + '】' + typ + ' · ' + phase + '，在真实对局中按条件发动。')
        coach = [
            {'highlight': 'skill_icon_' + sid, 'message': ('留意自动触发的【' + name + '】' if is_passive
                                                          else '先点【' + name + '】技能图标')},
            {'highlight': 'seat_1', 'message': '选择一名合法目标（可以是自己）'},
            {'highlight': 'btn_confirm', 'message': '确认发动，观察真实结算'}
        ]
        lessons.append({
            'scenario_id': 'LES_%s_%02d' % (h['id'], idx + 1),
            'hero_id': h['id'],
            'skill_id': sid,
            'title': name + '：怎么用',
            'skill_name': name,
            'skill_type': typ,
            'phase': phase,
            'cost': cost_cn,
            'skill_text': text,
            'setup': {
                'mode': 'duel', 'seed': 101 + len(lessons), 'hero': h['id'],
                'hp': h.get('hp', 3), 'hand': ['strike', 'dodge', 'heal'],
                'opponent_hand': ['strike', 'dodge'], 'current_turn': 0, 'phase': 'play'
            },
            'script': [],
            'success_condition': 'skill_activated && effect_resolved',
            'coach_steps': coach,
            'teach_summary': summary,
            'passive': is_passive
        })

out = {'version': '1.0', 'engine': 'real', 'count': len(lessons),
       'note': '每课 setup 通过 QBS.Main.start 真实引擎初始化，禁止演示专用结算逻辑。',
       'lessons': lessons}
(DATA / 'school-lessons.json').write_text(json.dumps(out, ensure_ascii=False, indent=1) + '\n', encoding='utf-8')
print('[gen_school_lessons] heroes=%d lessons=%d passive=%d' %
      (len(arr), len(lessons), sum(1 for l in lessons if l['passive'])))
