# -*- coding: utf-8 -*-
"""从用户改版的两份 docx 精确提取全量数据，输出 v2-data.json 与 v2-data.md。
必须用 $TENCENT_DOCX_PYTHON 运行（含 tencent-docx）。
"""
import os, re, json, sys
from tencent_docx import Document

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), '..'))
DOCS = os.path.join(ROOT, 'docs')
OUT = os.path.join(ROOT, 'tools')

def rows_of(t):
    return [[c.text.strip() for c in r.cells] for r in t.rows]

def clean(s):
    return re.sub(r'\n{3,}', '\n\n', s.replace('\r\n', '\n')).strip()

# ===== 1. 牌池花色总表 =====
d1 = Document(os.path.join(DOCS, '七步杀-牌池花色总表.docx'))
t_pool = [rows_of(t) for t in d1.tables]
pool_summary = t_pool[0]
suit_grid = t_pool[1]
basic_index = t_pool[2]
trick_index = t_pool[3]
equip_index = t_pool[4]

# ===== 2. 英雄技能与装备全表 =====
d2 = Document(os.path.join(DOCS, '七步杀-英雄技能与装备全表.docx'))
ps = [p.text.strip() for p in d2.paragraphs if p.text.strip()]
t_hero = [rows_of(t) for t in d2.tables]

# 英雄标题：42 个「名字（职业）」，排除末尾 4 个分类标题
hero_titles = [(i, p) for i, p in enumerate(ps) if re.match(r'^[\u4e00-\u9fa5]+（[^）]+）$', p)]
hero_titles = [x for x in hero_titles if not x[1].endswith('（12 把）') and
               not x[1].endswith('（6 件）') and not x[1].endswith('（4 种）') and
               not x[1].endswith('（15 种）')]
assert len(hero_titles) == 42, '英雄标题数异常: %d' % len(hero_titles)

heroes = []
for k, (pidx, title) in enumerate(hero_titles):
    m = re.match(r'^(.+?)（(.+?)）$', title)
    name, job = m.group(1), m.group(2)
    # 卡面信息行：紧接标题后（可能隔一个空段落已被过滤）
    info = ''
    for j in range(pidx+1, min(pidx+4, len(ps))):
        if '体力' in ps[j] and '势力' in ps[j]:
            info = ps[j]
            break
    skills = []
    tbl = t_hero[k+1]  # 表 0 是转译原则
    for r in tbl[1:]:
        if len(r) >= 2:
            skills.append({'name': clean(r[0]), 'text': clean(r[1])})
    heroes.append({'index': k+1, 'name': name, 'title': job, 'card_info': info, 'skills': skills})

weapons = [dict(zip(t_hero[43][0], r)) for r in t_hero[43][1:]]
armors  = [dict(zip(t_hero[44][0], r)) for r in t_hero[44][1:]]
basic_map = [dict(zip(t_hero[45][0], r)) for r in t_hero[45][1:]]
trick_map = [dict(zip(t_hero[46][0], r)) for r in t_hero[46][1:]]
translate_principle = t_hero[0]

data = {
    'pool': {
        'summary': pool_summary,
        'suit_grid': suit_grid,
        'basic_index': basic_index,
        'trick_index': trick_index,
        'equip_index': equip_index,
    },
    'heroes': heroes,
    'weapons': weapons,
    'armors': armors,
    'basic_map': basic_map,
    'trick_map': trick_map,
    'translate_principle': translate_principle,
    'stats': {
        'heroes': len(heroes),
        'skills': sum(len(h['skills']) for h in heroes),
        'weapons': len(weapons),
        'armors': len(armors),
        'basic_types': len(basic_map),
        'trick_types': len(trick_map),
    }
}
with open(os.path.join(OUT, 'v2-data.json'), 'w', encoding='utf-8') as f:
    json.dump(data, f, ensure_ascii=False, indent=1)

# 可读 Markdown（供团队 Read）
md = []
md.append('# 七步杀 v2 改版数据（从用户两份 docx 精确提取）\n')
md.append('统计：%s\n' % json.dumps(data['stats'], ensure_ascii=False))
md.append('## 一、牌池构成\n')
for r in pool_summary:
    md.append('| ' + ' | '.join(r) + ' |')
md.append('\n## 二、花色点数总表\n')
for r in suit_grid:
    md.append('| ' + ' | '.join(x.replace('\n', ' / ') for x in r) + ' |')
md.append('\n## 三、基本牌索引\n')
for r in basic_index:
    md.append('| ' + ' | '.join(r) + ' |')
md.append('\n## 四、锦囊牌索引\n')
for r in trick_index:
    md.append('| ' + ' | '.join(r) + ' |')
md.append('\n## 五、装备牌索引\n')
for r in equip_index:
    md.append('| ' + ' | '.join(r) + ' |')
md.append('\n## 六、42 英雄 95 技能\n')
for h in heroes:
    md.append('### %s（%s）\n' % (h['name'], h['title']))
    if h['card_info']:
        md.append('>%s\n' % h['card_info'])
    for s in h['skills']:
        md.append('- **%s**：%s' % (s['name'], s['text'].replace('\n', ' ')))
    md.append('')
md.append('## 七、武器牌（12 把）\n')
for r in t_hero[43]:
    md.append('| ' + ' | '.join(x.replace('\n',' ') for x in r) + ' |')
md.append('\n## 八、防具牌（6 件）\n')
for r in t_hero[44]:
    md.append('| ' + ' | '.join(x.replace('\n',' ') for x in r) + ' |')
md.append('\n## 九、新牌名对照\n')
md.append('### 基本牌\n')
for r in t_hero[45]:
    md.append('| ' + ' | '.join(x.replace('\n',' ') for x in r) + ' |')
md.append('\n### 锦囊牌\n')
for r in t_hero[46]:
    md.append('| ' + ' | '.join(x.replace('\n',' ') for x in r) + ' |')

with open(os.path.join(OUT, 'v2-data.md'), 'w', encoding='utf-8') as f:
    f.write('\n'.join(md))

print('提取完成:', json.dumps(data['stats'], ensure_ascii=False))
print('JSON:', os.path.join(OUT, 'v2-data.json'))
print('MD:', os.path.join(OUT, 'v2-data.md'), os.path.getsize(os.path.join(OUT,'v2-data.md'))//1024, 'KB')
