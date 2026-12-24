# -*- coding: utf-8 -*-
"""从《七步杀-三国杀40英雄接入与对局模式提示词.docx》提取40英雄+模式规范。
用 $TENCENT_DOCX_PYTHON 运行。
"""
import os, re, json
from tencent_docx import Document

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), '..'))
DOC = os.path.join(ROOT, 'docs', '七步杀-三国杀40英雄接入与对局模式提示词.docx')
d = Document(DOC)
ps = [p.text.strip() for p in d.paragraphs if p.text.strip()]
tables = [[[c.text.strip() for c in r.cells] for r in t.rows] for t in d.tables]

# 标题「名字（势力）」后紧跟信息行「名字 · 势力 · 体力 N · 评级 X · 定位：... · 单挑：...」
heroes = []
for i, p in enumerate(ps):
    m = re.match(r'^([\u4e00-\u9fa5]+)（(魏|蜀|吴|群)）$', p)
    if not m:
        continue
    name, kingdom = m.group(1), m.group(2)
    info = ps[i+1] if i+1 < len(ps) else ''
    hm = re.search(r'体力\s*(\d+)', info)
    rm = re.search(r'评级\s*([SAB]\+?)', info)
    lm = re.search(r'定位：([^·]+)', info)
    bm = re.search(r'单挑：(\S+)', info)
    idx = len(heroes)
    tbl = tables[idx + 1]  # 表0是牌名对照
    skills = []
    for r in tbl[1:]:
        if len(r) >= 2:
            skills.append({'name': r[0].strip(), 'text': re.sub(r'\n{3,}', '\n\n', r[1].strip())})
    heroes.append({
        'index': idx + 1, 'name': name, 'kingdom': kingdom,
        'hp': int(hm.group(1)) if hm else None,
        'rating': rm.group(1) if rm else '',
        'role_tag': lm.group(1).strip() if lm else '',
        'duel_ban': bm.group(1).strip() if bm else '可用',
        'card_info': info, 'skills': skills,
    })

assert len(heroes) == 40, '英雄数异常: %d' % len(heroes)
data = {
    'name_map': tables[0],
    'mode_spec': [p for p in ps[:41]],
    'mode_table': tables[41],
    'heroes': heroes,
    'stats': {
        'heroes': len(heroes),
        'skills': sum(len(h['skills']) for h in heroes),
        'by_kingdom': {k: sum(1 for h in heroes if h['kingdom'] == k) for k in '魏蜀吴群'},
        'duel_must_ban': [h['name'] for h in heroes if h['duel_ban'] == '必禁'],
        'duel_suggest_ban': [h['name'] for h in heroes if h['duel_ban'] == '建议禁'],
    }
}
out = os.path.join(ROOT, 'tools', 'sg40-data.json')
with open(out, 'w', encoding='utf-8') as f:
    json.dump(data, f, ensure_ascii=False, indent=1)

md = ['# 七步杀 · 40 位三国杀英雄（提取）\n',
      '统计：%s\n' % json.dumps(data['stats'], ensure_ascii=False)]
for h in heroes:
    md.append('## %d. %s（%s）\n' % (h['index'], h['name'], h['kingdom']))
    md.append('>%s\n' % h['card_info'])
    for s in h['skills']:
        md.append('- **%s**：%s' % (s['name'], s['text'].replace('\n', ' ')))
    md.append('')
with open(os.path.join(ROOT, 'tools', 'sg40-data.md'), 'w', encoding='utf-8') as f:
    f.write('\n'.join(md))

print('提取完成:', json.dumps(data['stats'], ensure_ascii=False))
print('输出:', out)
