#!/usr/bin/env python3
"""七步杀 · MRS 规则语义层与 AI 理解协议生成器（docs/七步杀-规则语义层与AI理解协议.md）

按 A→F 输出：
  src/js/data/rules_spec.json   L3 95 条技能结构化规范
  src/js/data/rules_cases.json  L4 每条技能 ≥3 个可执行用例
  src/js/data/quiz_60.json      60 道上岗考题（含 15 陷阱题）
  docs/ambiguous_list.md        13 条歧义扫描命中清单
  docs/quiz_60.md               60 题可读版
不编造规则：无法精确映射的时点/动作标 UNDEFINED 并进歧义清单。
"""
import json
import re
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
DATA = ROOT / 'src/js/data'
spec_src = json.loads((DATA / 'skills-spec.json').read_text(encoding='utf-8'))['skills']
lang = json.loads((DATA / 'lang-zh.json').read_text(encoding='utf-8'))
atoms = json.loads((DATA / 'mrs-atoms.json').read_text(encoding='utf-8'))
ACTIONS = {a['op'] for a in atoms['actions']}
TIMINGS = set(atoms['timings'])
QUOTAS = set(atoms['quota_enum'])

# L2 时点映射：只做精确语义映射，其余 UNDEFINED
TRIGGER_MAP = {
    'PHASE_START': 'PHASE_PREPARE',
    'TURN_START': 'TURN_START',
    'TURN_END': 'TURN_END',
    'BEFORE_USE_CARD': 'ON_USE_CARD',
    'AFTER_USE_CARD': 'AFTER_USE_CARD',
    'BEFORE_DAMAGE': 'ON_DAMAGE_TAKE',
    'AFTER_DAMAGE': 'AFTER_DAMAGE_DEAL',
    'ON_DYING': 'ON_DYING',
    'BEFORE_JUDGE_EFFECT': 'BEFORE_JUDGE',
    'BECOME_TARGET': 'ON_BECOME_TARGET',
    'TARGET_CONFIRMED': 'AFTER_BECOME_TARGET',
}
TYPE_MAP = {'normal': '主动技', 'locked': '锁定技', 'awakening': '觉醒技', 'ultimate': '限定技'}
DOMAIN_MAP = {'PER_TURN': 'ONCE_PER_TURN', 'PER_GAME': 'ONCE_PER_GAME',
              'PER_PHASE': 'ONCE_PER_PHASE', 'PER_ROUND': 'ONCE_PER_ROUND', 'LIMIT_NONE': 'UNLIMITED'}
# L1 精确动作映射（保守：只映射语义唯一的 EFF_*）
EFF_MAP = {
    'EFF_DRAW': 'DRAW', 'EFF_DAMAGE': 'DAMAGE', 'EFF_DISCARD': 'DISCARD',
    'EFF_LOSE_HP': 'LOSE_HP', 'EFF_HEAL': 'RECOVER', 'EFF_USE_AS': 'USE_AS',
    'EFF_JUDGE': 'JUDGE', 'EFF_GIVE_CARD': 'GIVE', 'EFF_TAKE_CARD': 'GAIN',
    'EFF_VIEW_HAND': 'VIEW', 'EFF_SHOW_HAND': 'REVEAL', 'EFF_PILE_DUEL': 'PINDian',
    'EFF_CHAIN': 'TURN_OVER', 'EFF_PREVENT_DAMAGE': 'PREVENT_DAMAGE',
    'EFF_EXTRA_TARGET': 'EXTRA_TARGET', 'EFF_SKIP_PHASE': 'SKIP_PHASE',
    'EFF_CHOICE': 'CHOOSE', 'EFF_BRANCH': 'BRANCH',
    'EFF_RANGE_MOD': 'MODIFY_RANGE',
}
AMBIG_PATTERNS = [
    ('可以', '可选未显式结构化，标 optional', 1),
    ('然后', '顺序执行，前项无效也继续', 2),
    ('若', '条件不成立整段跳过', 3),
    ('视为', '视为使用：不消耗原牌、可被深蓝吊坠抵消、不占使用次数', 4),
    ('选择一项', 'chooser 是谁？AI 需穷举每个选项', 5),
    ('限一次', '必须落到 quota 枚举', 6),
    ('获得', '获得与摸牌来源不同', 7),
    ('弃置', '须写清谁弃、从哪弃、几个', 8),
    ('打出', '打出不进结算、不占使用次数', 9),
    ('无效', '无效/抵消/防止三层不同', 10),
    ('距离', '距离与攻击范围是两个量', 11),
    ('至多', '数量边界不可互换', 12),
    ('锁定技', '强制生效不询问', 13),
]

def parse_cost(raw):
    s = str(raw or 'none')
    if s == 'none':
        return []
    opt = s.startswith('opt:')
    if opt:
        s = s[4:]
    parts = s.split(':')
    out = []
    k = parts[0]
    if k in ('discard_hand', 'discard_any', 'discard_all_hand', 'lose_all_hand'):
        out.append({'op': 'DISCARD', 'who': 'SELF', 'from': 'HAND',
                    'count': int(parts[1]) if len(parts) > 1 and parts[1].isdigit() else 1,
                    'chooser': 'SELF', 'optional': opt})
    elif k == 'max_hp':
        out.append({'op': 'LOSE_HP', 'who': 'SELF', 'amount': abs(int(parts[1])) if len(parts) > 1 and parts[1].lstrip('-').isdigit() else 1, 'optional': opt})
    elif k == 'judge':
        out.append({'op': 'JUDGE', 'who': 'SELF', 'branch': 'UNDEFINED', 'optional': opt})
    elif k == 'give_equip':
        out.append({'op': 'GIVE', 'from': 'SELF', 'to': 'TARGET', 'card': 'EQUIP', 'optional': opt})
    else:
        out.append({'op': 'UNDEFINED', 'raw': raw})
    return out

def build_spec(s):
    sid = s['skill_id']
    raw_text = (lang.get('skills') or {}).get(sid, {}).get('text', '') or ''
    name = (lang.get('skills') or {}).get(sid, {}).get('name', '') or s.get('skill_name', '')
    owner = s.get('hero_name', '')
    trig = s.get('trigger', '')
    timing = [TRIGGER_MAP[trig]] if trig in TRIGGER_MAP else ['UNDEFINED']
    typ = TYPE_MAP.get(s.get('type', 'normal'), '主动技')
    domain = s.get('limit_domain', 'LIMIT_NONE')
    quota = DOMAIN_MAP.get(domain, 'UNLIMITED')
    if '出牌阶段限一次' in raw_text:
        quota = 'ONCE_PER_PHASE'
    if quota not in QUOTAS:
        quota = 'UNLIMITED'
    cond = [s['condition']] if s.get('condition') and s['condition'] != 'always' else []
    cost = parse_cost(s.get('cost'))
    wants_target = any(str(e).startswith('EFF_CHOICE:TARGET') for e in (s.get('effects') or []))
    target = {'count': 1, 'scope': 'OTHER', 'chooser': 'SELF'} if wants_target else None
    effs = []
    for expr in (s.get('effects') or []):
        op = str(expr).split(':')[0]
        if op in EFF_MAP:
            effs.append({'op': EFF_MAP[op], 'raw': expr})
        else:
            effs.append({'op': 'UNDEFINED', 'raw': expr})
    notes = list(s.get('notes') or [])
    hits = []
    for word, desc, idx in AMBIG_PATTERNS:
        if word in raw_text:
            hits.append({'rule': idx, 'pattern': word, 'desc': desc})
            notes.append('歧义#%d「%s」：%s' % (idx, word, desc))
    if timing == ['UNDEFINED']:
        notes.append('时点 %s 不在 L2 枚举中，标 UNDEFINED，禁止就近归类' % trig)
    undef_ops = [e['raw'] for e in effs if e['op'] == 'UNDEFINED']
    if undef_ops:
        notes.append('有 %d 个效果不在 L1 原子动作表，标 UNDEFINED' % len(undef_ops))
    return {
        'id': sid, 'owner': owner, 'name': name, 'raw_text': raw_text,
        'type': typ, 'timing': timing, 'trigger_raw': trig,
        'turn_owner': 'SELF' if timing == ['PHASE_PLAY'] else 'ANY',
        'quota': quota, 'condition': cond, 'cost': cost,
        'target': target, 'effect': effs, 'notes': notes,
        'ambiguous_hits': hits, 'undefined_timing': timing == ['UNDEFINED'],
        'undefined_actions': len(undef_ops)
    }

specs = [build_spec(s) for s in spec_src]
by_id = {x['id']: x for x in specs}
spec_out = {'version': '1.0', 'source': 'src/js/data/skills-spec.json + lang-zh.json',
            'count': len(specs), 'glossary': 'src/js/data/mrs-glossary.json',
            'atoms': 'src/js/data/mrs-atoms.json', 'specs': specs}
(DATA / 'rules_spec.json').write_text(json.dumps(spec_out, ensure_ascii=False, indent=1) + '\n', encoding='utf-8')

# L4 可执行用例：每条技能正/反/边界各 1，边界覆盖 0 手牌/1 血/无合法目标
cases = []
for sp in specs:
    sid = sp['id']
    need_cost = sum(c.get('count', 0) for c in sp['cost'] if c['op'] == 'DISCARD')
    cases.append({
        'case': sid + '_POS', 'skill_id': sid, 'kind': 'positive',
        'given': {'phase': 'PLAY', 'self_hand': max(need_cost + 2, 4), 'target_hand': 3, 'target_hp': 3, 'legal_targets': 1},
        'when': '在我的合法时点发动【' + sp['name'] + '】，按正例路径完成选择',
        'expect': {'skill.state': 'NeedTarget' if sp['target'] else 'Ready', 'skill.reason': '', 'resolved': True}
    })
    cases.append({
        'case': sid + '_NEG', 'skill_id': sid, 'kind': 'negative',
        'given': {'phase': 'NOT_PLAY', 'self_hand': max(need_cost + 2, 4), 'target_hand': 3, 'target_hp': 3, 'legal_targets': 1},
        'when': '在非合法时点尝试发动【' + sp['name'] + '】',
        'expect': {'skill.state': 'Blocked', 'skill.reason': '只能在出牌阶段发动', 'resolved': False}
    })
    cases.append({
        'case': sid + '_EDGE', 'skill_id': sid, 'kind': 'boundary',
        'given': {'phase': 'PLAY', 'self_hand': 0, 'target_hand': 0, 'target_hp': 1, 'legal_targets': 0},
        'when': '极端边界：0 手牌 / 1 血 / 无合法目标时尝试发动【' + sp['name'] + '】',
        'expect': {'skill.state': 'Blocked', 'skill.reason_nonempty': True, 'no_exception': True}
    })
# 三条最难技能的具体用例（按文档 5.2/5.4）
cases += [
    {'case': 'DUEL_POS_01', 'skill_id': 'skill_jielun_juedou', 'kind': 'positive',
     'given': {'self': {'hand': 3}, 'target': {'hand': 4, 'hp': 3}, 'phase': 'PLAY'},
     'when': '弃 1 张手牌，视为对目标使用【真理交锋】，目标打出 2 张【开火】',
     'expect': {'target.hp': 3, 'target.hand': 2, 'log': ['USE_AS CARD_TRUTH_DUEL', 'PLAY 2', 'NO_DAMAGE']}},
    {'case': 'DUEL_NEG_01', 'skill_id': 'skill_jielun_juedou', 'kind': 'negative',
     'given': {'self': {'hand': 3}, 'target': {'hand': 2, 'hp': 3}, 'phase': 'PLAY'},
     'when': '视为使用【真理交锋】，目标只打出 1 张【开火】',
     'expect': {'target.hp': 2, 'target.hand': 0, 'log': ['DAMAGE 1']}},
    {'case': 'DUEL_EDGE_01', 'skill_id': 'skill_jielun_juedou', 'kind': 'boundary',
     'given': {'self': {'hand': 3}, 'target': {'hand': 0, 'hp': 1}, 'phase': 'PLAY'},
     'when': '视为使用【真理交锋】，目标 0 手牌选择不响应',
     'expect': {'target.hp': 0, 'target.hand': 0, 'log': ['DAMAGE 1', 'DISCARD_SKIPPED_NO_HAND']}},
    {'case': 'VINE_POS_01', 'skill_id': 'EQ_VINE_ARMOR', 'kind': 'positive',
     'given': {'self': {'equip': 'vine_armor'}, 'source': {'hand': ['normal_strike']}, 'phase': 'PLAY'},
     'when': '对穿藤蔓护甲者使用普通开火（无属性）',
     'expect': {'target.hp_delta': 0, 'log': ['NULLIFY NORMAL_STRIKE']}},
    {'case': 'VINE_NEG_01', 'skill_id': 'EQ_VINE_ARMOR', 'kind': 'negative',
     'given': {'self': {'equip': 'vine_armor'}, 'source': {'hand': ['fire_strike']}, 'phase': 'PLAY'},
     'when': '对穿藤蔓护甲者使用强力开火（火焰属性）',
     'expect': {'target.hp_delta': -2, 'log': ['DAMAGE 2 FIRE']}},
    {'case': 'VINE_EDGE_01', 'skill_id': 'EQ_VINE_ARMOR', 'kind': 'boundary',
     'given': {'self': {'equip': 'vine_armor', 'hp': 1}, 'source': {'hand': ['thunder_strike']}, 'phase': 'PLAY'},
     'when': '1 血穿藤蔓护甲者挨电击（雷电属性）',
     'expect': {'target.hp_delta': -1, 'log': ['DAMAGE 1 THUNDER', 'NOT_NULLIFIED']}},
]
(DATA / 'rules_cases.json').write_text(json.dumps({
    'version': '1.0', 'count': len(cases), 'cases': cases
}, ensure_ascii=False, indent=1) + '\n', encoding='utf-8')

# 歧义清单
hits = {}
for sp in specs:
    for h in sp['ambiguous_hits']:
        hits.setdefault(h['rule'], []).append((h['pattern'], sp['name'], sp['owner'], sp['raw_text'][:90]))
lines = ['# 七步杀 · 歧义清单（13 条检查表扫描 95 技能）', '',
         '按影响面（命中技能数）排序；词典外动作/时点一律标 UNDEFINED，禁止就近归类。', '',
         '| 规则 | 模式 | 命中技能数 | 必须写清 |', '|---|---|---|---|']
for idx in sorted(hits, key=lambda i: -len(hits[i])):
    desc = next((d for w, d, _ in AMBIG_PATTERNS if w == hits[idx][0][0]), '')
    lines.append('| #%d | %s | %d | %s |' % (idx, hits[idx][0][0], len(hits[idx]), desc))
lines += ['', '## 表外时点（UNDEFINED）', '']
undef_trig = sorted({(x['trigger_raw'], x['name'], x['owner']) for x in specs if x['undefined_timing']})
for t, n, o in undef_trig:
    lines.append('- `%s` — %s（%s）：不在 L2 枚举中，需人工确认对应时点' % (t, n, o))
lines += ['', '## 表外动作统计', '',
          '共 %d 条技能含表外 EFF_* 动作，已在 rules_spec.json 中标 `op: UNDEFINED` 并保留原始表达式。' %
          sum(1 for x in specs if x['undefined_actions'] > 0), '']
(ROOT / 'docs/ambiguous_list.md').write_text('\n'.join(lines), encoding='utf-8')

# 60 题上岗考（15 术语 / 20 四判定 / 10 结算顺序 / 15 陷阱）
quiz = []
def add(q, opts, ans, expl, trap=False):
    quiz.append({'q': q, 'options': opts, 'answer': ans, 'explanation': expl, 'trap': trap})

# 15 术语判断
add('「打出【闪避】」是否占用「每回合限一张【开火】」？', ['是', '否'], '否', '打出是响应，不进入结算、不占使用次数')
add('「视为使用【真理交锋】」是否消耗手中那张牌？', ['是', '否'], '否', '视为使用不消耗原牌')
add('「视为使用」能否被【深蓝吊坠】抵消？', ['能', '不能'], '能', '视为使用可被响应、可被深蓝吊坠抵消')
add('「普通开火」对应几张牌？', ['30', '5', '9', '44'], '30', '普通 30、强力 5、电击 9，共 44')
add('「强力开火」的属性是什么？', ['无属性', '火焰', '雷电'], '火焰', '强力开火为火焰属性')
add('「电击」的属性是什么？', ['无属性', '火焰', '雷电'], '雷电', '电击为雷电属性')
add('【开火】一共多少张？', ['30', '44', '15'], '44', '30+5+9=44，都计入每回合限一张')
add('「失去体力」是否触发受伤类技能？', ['是', '否'], '否', '失去体力不进入伤害结算')
add('「摸牌」与「获得」的来源区别是？', ['相同', '摸自牌堆顶，获得自区域', '获得自牌堆顶'], '摸自牌堆顶，获得自区域', '来源不同，牌堆数会差')
add('「锁定技」是否需要询问玩家确认？', ['是', '否'], '否', '锁定技强制生效，不询问')
add('「拼点」平局算谁赢？', ['发起方赢', '发起方没赢', '双方都赢'], '发起方没赢', '平局算发起方没赢')
add('「翻面」的效果是？', ['跳过当前阶段', '跳过下一整个回合', '无法行动'], '跳过下一整个回合', '翻面不是跳过当前阶段')
add('「攻击范围」由什么决定？', ['座次距离', '武器', '坐骑'], '武器', '距离与攻击范围是两个量')
add('「一轮」指什么？', ['任一角色行动一次', '从主公开始转回主公', '所有角色各摸一次牌'], '从主公开始转回主公', '一轮与回合不同')
add('「然后」表示前一步无效时？', ['后续跳过', '后续继续执行', '回到上一步'], '后续继续执行', '然后=顺序执行，前项无效也继续')

# 20 四判定（从具体技能取）
picked = [x for x in specs if not x['undefined_timing']]
# 优先放三条最难技能进考题
priority = [x for x in picked if x['name'] in ('决斗', '美酒调制', '军队开路')]
picked = priority + [x for x in picked if x not in priority]
for sp in picked[:10]:
    correct = sp['quota']
    distract = [q for q in QUOTAS if q != correct][:3]
    add('【%s】（%s）的次数上限枚举是？' % (sp['name'], sp['owner']),
        [correct] + distract, correct, '来自 rules_spec.json 的 quota 字段：%s' % correct)
for sp in picked[10:20]:
    correct = sp['timing'][0]
    distract = [t for t in TIMINGS if t != correct][:3]
    add('【%s】（%s）的时点枚举是？' % (sp['name'], sp['owner']),
        [correct] + distract, correct, '来自 rules_spec.json 的 timing 字段：%s' % correct)

# 10 结算顺序
add('决斗：目标打出 1 张【开火】，是否掉血？', ['不掉血', '掉 1 点血'], '掉 1 点血', '需打出 2 张才算响应成功')
add('决斗：目标 0 手牌，如何结算？', ['报错', '掉 1 血并跳过弃牌', '不结算'], '掉 1 血并跳过弃牌', '弃牌步骤因无手牌跳过')
add('美酒调制：三分支由谁决定？', ['发起者选', '目标手牌数与体力值比较', '随机'], '目标手牌数与体力值比较', '由系统按目标手牌 vs 体力判断')
add('美酒调制：玛格丽特红桃当【药剂】使用是？', ['强制', '可选', '禁止'], '可选', '原文「可以」=可选')
add('美酒调制：长岛冰茶获得标记后何时到期？', ['本回合结束', '目标下回合开始前', '永久'], '目标下回合开始前', '标记持续到目标下回合开始前')
add('决斗：不响应分支的弃牌由谁选？', ['发起者', '目标自己', '系统随机'], '目标自己', 'chooser=TARGET')
add('军队开路：弃牌换士兵标记每阶段几次？', ['1 次', '3 次', '无限'], '1 次', 'PER_TURN 限一次')
add('军队开路：士兵标记最多几枚？', ['1', '2', '3'], '3', '原文「至多三枚」')
add('民族/锁定技触发是否需要弹询问？', ['需要', '不需要'], '不需要', '锁定技强制生效')
add('使用普通开火后再打出闪避响应，开火次数算几次？', ['1 次', '2 次', '0 次'], '1 次', '仅「使用」计入，打出不占次数')

# 15 陷阱题（四组）
traps = [
    ('藤蔓护甲对普通开火是否生效？', ['生效，无效该开火', '不生效，照常受伤'], '生效，无效该开火', '普通开火无属性，被藤蔓护甲无效'),
    ('藤蔓护甲对强力开火是否生效？', ['生效，无效', '不生效，且额外 +1 伤害'], '不生效，且额外 +1 伤害', '强力开火为火焰属性，穿藤甲挨火加伤'),
    ('藤蔓护甲对电击是否无效？', ['无效', '不无效，按雷电伤害结算'], '不无效，按雷电伤害结算', '电击为雷电属性，非普通开火'),
    ('穿藤蔓护甲时，普通/强力/电击分别造成几点？', ['0 / 2 / 1', '0 / 1 / 1', '1 / 2 / 1'], '0 / 2 / 1', '普通无效、火焰+1、雷电正常'),
    ('普通开火/强力开火/电击张数分别是？', ['30/5/9', '44/5/9', '30/9/5'], '30/5/9', '总计 44 张'),
    ('「视为使用【真理交锋】」是否占用该角色开火次数？', ['占用', '不占用'], '不占用', '视为使用不占开火次数'),
    ('「视为使用」是否消耗被当作的那张手牌？', ['消耗', '不消耗'], '不消耗', '视为使用不消耗原牌'),
    ('「视为使用」能否被【深蓝吊坠】抵消？', ['能', '不能'], '能', '视为使用可被响应与抵消'),
    ('响应时打出【开火】算不算「使用开火」？', ['算', '不算'], '不算', '使用与打出是不同原子动作'),
    ('「无效」与「抵消」能否被深蓝吊坠取消？', ['都能', '只有抵消类', '都不能'], '只有抵消类', '抵消针对牌，无效针对角色，防止针对伤害'),
    ('「防止伤害」属于三类中的哪一类？', ['抵消', '无效', '防止'], '防止', '针对伤害令其不结算'),
    ('藤蔓护甲对普通开火属于三类中的哪一类？', ['抵消', '无效', '防止'], '无效', '令该牌对某角色不成立'),
    ('玄铁重铠防止伤害是否触发受伤技能？', ['会', '不会'], '不会', '伤害被防止，未进入结算'),
    ('快速拔枪「距离≤1」看的是距离还是攻击范围？', ['距离', '攻击范围'], '距离', '距离=座次+坐骑修正，攻击范围由武器决定'),
    ('装了+1坐骑后，对手的攻击范围会变吗？', ['会', '不会，只是到你的距离+1'], '不会，只是到你的距离+1', '坐骑修正距离，不改武器攻击范围'),
]
for q, o, a, e in traps:
    add(q, o, a, e, True)

assert len(quiz) == 60, len(quiz)
quiz_out = {'version': '1.0', 'count': len(quiz), 'trap_count': sum(1 for x in quiz if x['trap']), 'quiz': quiz}
(DATA / 'quiz_60.json').write_text(json.dumps(quiz_out, ensure_ascii=False, indent=1) + '\n', encoding='utf-8')
qmd = ['# 七步杀 · AI 上岗考试（60 题，含 15 陷阱题）', '',
       '通过标准：正确率 ≥95%，15 道陷阱题全对。答案与解析在文末。', '']
for i, x in enumerate(quiz, 1):
    qmd.append('%d. %s%s' % (i, '[陷阱] ' if x['trap'] else '', x['q']))
    for j, o in enumerate(x['options']):
        qmd.append('   %s. %s' % ('ABCD'[j], o))
qmd += ['', '## 答案与解析', '']
for i, x in enumerate(quiz, 1):
    qmd.append('%d. **%s** — %s' % (i, x['answer'], x['explanation']))
(ROOT / 'docs/quiz_60.md').write_text('\n'.join(qmd), encoding='utf-8')

print('[gen_mrs] specs=%d cases=%d quiz=%d traps=%d undef_timing=%d undef_actions=%d' % (
    len(specs), len(cases), len(quiz), quiz_out['trap_count'],
    sum(1 for x in specs if x['undefined_timing']),
    sum(1 for x in specs if x['undefined_actions'] > 0)))
