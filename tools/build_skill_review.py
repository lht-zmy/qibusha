# -*- coding: utf-8 -*-
"""把英雄技能对照 md + 武器数据整理成结构化 JSON，供生成 docx 审阅稿。"""
import json, os, re, html

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), '..'))
MD = os.path.join(ROOT, 'design', '英雄技能改写对照.md')

SEASON_NAME = {'s1': 'S1 · 狂野西部', 's2': 'S2 · 丛林秘宝', 's3': 'S3 · 宗教与魔法',
               's5': 'S5 · 终极逆转', 's6': 'S6 · 未来狂想曲', 's7': 'S7 · 海上战争'}

def parse_md(path):
    with open(path, encoding='utf-8') as f:
        lines = f.read().split('\n')
    heroes = {}   # id -> {name, skills:[...]}
    season = None
    for ln in lines:
        m = re.match(r'^## (S\d) · (.+)$', ln)
        if m:
            season = m.group(1).lower()
            continue
        if not ln.strip().startswith('|'):
            continue
        cells = [c.strip() for c in ln.strip().strip('|').split('|')]
        if len(cells) < 6:
            continue
        if cells[0].startswith('`') and cells[0].endswith('`'):
            hid = cells[0].strip('`')
            name = cells[1]
            orig = cells[2]
            rewritten = cells[3]
            effect = cells[4]
            basis = cells[5]
            # 解析技能名与时机：**名**［trigger］文本
            sm = re.match(r'\*\*(.+?)\*\*［(\w+)］(.+)', rewritten)
            if sm:
                sk_name, trigger, text = sm.group(1), sm.group(2), sm.group(3)
            else:
                sk_name, trigger, text = rewritten, '', rewritten
            if hid not in heroes:
                heroes[hid] = {'id': hid, 'name': name, 'season': season, 'skills': []}
            heroes[hid]['skills'].append({
                'name': sk_name, 'trigger': trigger, 'text': text,
                'effect': effect, 'basis': basis, 'original': orig,
            })
    return heroes

def parse_weapons():
    js = open(os.path.join(ROOT, 'src', 'js', 'data', 'weapons.js'), encoding='utf-8').read()
    start = js.find('[')
    end = js.rfind(']')
    arr = json.loads(js[start:end+1])
    return arr

def parse_heroes_data():
    js = open(os.path.join(ROOT, 'src', 'js', 'data', 'heroes.js'), encoding='utf-8').read()
    start = js.find('[')
    end = js.rfind(']')
    return json.loads(js[start:end+1])

heroes = parse_md(MD)
heroes_data = {h['id']: h for h in parse_heroes_data()}
weapons = parse_weapons()

# 合并体力/称号/intro/quote 到对照数据
for hid, h in heroes.items():
    hd = heroes_data.get(hid, {})
    h['hp'] = hd.get('hp', '')
    parts = re.match(r'(.+)（(.+)）', h['name'])
    if parts:
        h['realname'] = parts.group(1)
        h['title'] = parts.group(2)
    else:
        h['realname'] = h['name']
        h['title'] = ''
    h['intro'] = hd.get('intro', '')
    h['quote'] = hd.get('quote', '')
    h['faction'] = hd.get('faction', '')

out = {'heroes': heroes, 'weapons': weapons,
       'season_names': SEASON_NAME,
       'stats': {'heroes': len(heroes),
                 'skills': sum(len(h['skills']) for h in heroes.values()),
                 'weapons': len(weapons)}}

with open(os.path.join(os.path.dirname(__file__), '..', 'output', 'skillreview_data.json'), 'w', encoding='utf-8') as f:
    json.dump(out, f, ensure_ascii=False, indent=1)

print('heroes:', out['stats']['heroes'], 'skills:', out['stats']['skills'], 'weapons:', out['stats']['weapons'])
for s in ['s1','s2','s3','s5','s6','s7']:
    hs = [h for h in heroes.values() if h['season'] == s]
    print(' ', SEASON_NAME[s], len(hs), '位英雄', sum(len(h['skills']) for h in hs), '个技能')
