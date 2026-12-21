# -*- coding: utf-8 -*-
"""由 skillreview_data.json 生成技能审阅稿 HTML（数据驱动，不编造）。"""
import json, os, html

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.join(HERE, '..')
RID = 'skillreview_20261217_154555'
OUT = os.path.join(ROOT, 'output', RID, 'stage2')
os.makedirs(OUT, exist_ok=True)

data = json.load(open(os.path.join(ROOT, 'output', 'skillreview_data.json'), encoding='utf-8'))
heroes = data['heroes']
weapons = data['weapons']
SN = data['season_names']
SEASONS = ['s1', 's2', 's3', 's5', 's6', 's7']

TRIGGER_NAME = {
    'gameStart': '游戏开始', 'turnStart': '准备阶段', 'drawPhase': '摸牌阶段',
    'playPhase': '出牌阶段', 'discardPhase': '弃牌阶段', 'damaged': '受到伤害后',
    'dealingDamage': '造成伤害后', 'dying': '濒死时', 'endOfTurn': '回合结束时',
    'passive': '被动/持续',
}
FACTION_COLOR = {'s1': '#C8893A', 's2': '#3EA66A', 's3': '#A77BE0',
                 's5': '#E0483D', 's6': '#3AD0E0', 's7': '#2C7BB6'}

def esc(s):
    return html.escape(str(s if s is not None else ''), quote=True)

parts = []
parts.append('''<!DOCTYPE html>
<html lang="zh-CN">
<head>
<meta charset="UTF-8">
<meta name="docx-page-size" content="A4">
<title>七步杀 · 技能设计审阅稿</title>
<style>
:root{
  --color-text:#1a1a1a; --color-muted:#555555; --color-line:#c9c2b0; --color-gold:#8C6A24;
  --color-bg-soft:#f7f4ec; --color-head:#2b2b2b;
  --fs-body:12pt; --fs-h1:28pt; --fs-sub:14pt; --fs-meta:11pt;
  --fs-h2:16pt; --fs-h3:12.5pt; --fs-small:10.5pt;
  --ff-body:"SimSun","宋体"; --ff-head:"SimHei","黑体";
}
@page {
  @top-center { content: "七步杀 · 技能设计审阅稿"; }
  @bottom-center { content: counter(page); }
}
@page :first {
  @top-center { content: none; }
  @bottom-center { content: none; }
}
body{ font-family:var(--ff-body); font-size:var(--fs-body); color:var(--color-text); line-height:1.5; }
.cover{ text-align:center; padding-top:5cm; }
.cover h1{ font-family:var(--ff-head); font-size:var(--fs-h1); margin-bottom:0.6cm; }
.cover .sub{ font-size:var(--fs-sub); color:var(--color-muted); margin-bottom:2cm; }
.cover .meta{ font-size:var(--fs-meta); color:var(--color-muted); line-height:2; }
h2.season{ font-family:var(--ff-head); font-size:var(--fs-h2); color:var(--color-head);
  border-bottom:2px solid var(--color-gold); padding-bottom:4px; margin-top:1cm; }
h3.hero{ font-family:var(--ff-head); font-size:var(--fs-h3); margin-top:0.6cm; margin-bottom:2px; }
.hero-meta{ font-size:var(--fs-small); color:var(--color-muted); margin:0 0 4px 0; }
table{ border-collapse:collapse; width:100%; margin:4px 0 10px 0; font-size:var(--fs-small); }
th,td{ border:1px solid var(--color-line); padding:4px 6px; vertical-align:top; }
th{ background:var(--color-bg-soft); font-family:var(--ff-head); font-weight:bold; text-align:left; }
td.skill-name{ font-weight:bold; white-space:nowrap; }
td.effect{ color:var(--color-text); }
ul.rules{ margin:6px 0; }
p{ text-indent:2em; margin:6px 0; }
p.noindent{ text-indent:0; }
.note{ font-size:var(--fs-small); color:var(--color-muted); }
</style>
</head>
<body>
<section role="cover">
  <div class="cover">
    <h1 style="text-align:center;">七步杀 · 技能设计审阅稿</h1>
    <div class="sub">42 位英雄 · 94 个技能 · 23 把武器</div>
    <div class="meta">
      <div>用途：技能逐条审阅与优化调整</div>
      <div>数据源：design/英雄技能改写对照.md、src/js/data/{heroes,weapons}.js</div>
      <div>生成日期：2026-12-17</div>
    </div>
  </div>
</section>
<section role="body" data-page-restart="1">
''')

# 说明
parts.append('''<h2 class="season">审阅说明</h2>
<p>本稿把《七步之内》的战棋技能转译为三国杀式 5 人身份局可执行的技能。每位英雄含 1–3 个技能，
逐条列出技能名、发动时机、改写文本、效果原语、改写依据与原始技能，便于对照原文做优化调整。</p>
<p class="noindent note">改写红线：无法实现原技能者，保留技能名与主题，改用「摸牌/伤害/回复/横置/翻面/弃牌/判定/距离/禁牌/额外目标」之一，并在依据列说明取舍。</p>
''')

# 转译原则表
parts.append('''<h3 class="hero">转译原则（逐条对照的判据）</h3>
<table><thead><tr><th>原始战棋概念</th><th>三国杀概念</th><th>落地方式</th></tr></thead><tbody>
<tr><td>开火 / 攻击</td><td>使用杀</td><td>攻击范围内指定目标，目标出闪</td></tr>
<tr><td>换弹 / 禅坐 / 蓄力</td><td>跳过阶段 / 翻面</td><td>用「翻面」表示跳过一整回合的蓄力或蛰伏</td></tr>
<tr><td>掩体 / 工事 / 灯塔</td><td>装备区 / 距离</td><td>工事→距离+1；掩体不可摧毁→免疫弃装备</td></tr>
<tr><td>数字格 / 移动步数</td><td>距离</td><td>±1格→距离±1；环海/走遍→翻面或距离修正</td></tr>
<tr><td>骰子 / 概率</td><td>判定</td><td>红/黑 或 点数大小给出确定分支</td></tr>
<tr><td>空投 / 宝藏 / 奖励</td><td>摸牌 / 装备</td><td>奖励→摸牌；终极武器→随机装备</td></tr>
<tr><td>血量消耗</td><td>失去体力</td><td>直接扣体力（不进伤害结算、不触发求桃）</td></tr>
<tr><td>先攻值</td><td>出牌顺序 / 禁闪</td><td>先攻高→额外出杀或目标不能用闪</td></tr>
<tr><td>拼点 / 情报 / 揭示</td><td>判定 / 展示手牌</td><td>比点数→判定；获知走位→查看手牌</td></tr>
<tr><td>蛊 / 枷锁 / 毒 / 增益格</td><td>横置</td><td>统一的「被限制」标记，回合结束清除</td></tr>
</tbody></table>
''')

# 各赛季英雄
for s in SEASONS:
    hs = [h for h in heroes.values() if h['season'] == s]
    parts.append('<h2 class="season">%s（%d 位英雄 / %d 个技能）</h2>' % (esc(SN[s]), len(hs), sum(len(h['skills']) for h in hs)))
    parts.append('<p class="noindent note">下表按英雄逐条列出技能。可直接修改「改写文本」与「效果原语」两列；时机与效果原语需保持与引擎效果解释器一致。</p>')
    for h in sorted(hs, key=lambda x: x['id']):
        meta = '%s · %s · 体力 %s · 势力：%s' % (esc(h['realname']), esc(h['title']), esc(h['hp']), esc(h['faction']))
        quote = '「%s」' % esc(h['quote']) if h.get('quote') else ''
        parts.append('<h3 class="hero">%s（%s）</h3>' % (esc(h['realname']), esc(h['title'])))
        parts.append('<p class="hero-meta">%s　%s</p>' % (meta, quote))
        parts.append('<table><thead><tr><th style="width:14%%">技能名</th><th style="width:11%%">时机</th><th style="width:28%%">改写文本</th><th style="width:16%%">效果原语</th><th style="width:19%%">改写依据</th><th style="width:12%%">原始技能</th></tr></thead><tbody>')
        for sk in h['skills']:
            parts.append('<tr><td class="skill-name">%s</td><td>%s</td><td>%s</td><td class="effect">%s</td><td class="note">%s</td><td class="note">%s</td></tr>' % (
                esc(sk['name']), esc(TRIGGER_NAME.get(sk['trigger'], sk['trigger'])), esc(sk['text']),
                esc(sk['effect']), esc(sk['basis']), esc(sk['original'])))
        parts.append('</tbody></table>')

# 武器
parts.append('<h2 class="season">武器牌（%d 把）</h2>' % len(weapons))
parts.append('<p class="noindent note">攻击范围沿用原始数据；效果为战棋描述改写后的三国杀式装备效果；背景说明沿用原始 quote（未编造）。</p>')
parts.append('<table><thead><tr><th style="width:16%%">武器名</th><th style="width:9%%">势力</th><th style="width:9%%">攻击范围</th><th style="width:40%%">装备效果</th><th style="width:26%%">背景说明</th></tr></thead><tbody>')
for w in weapons:
    parts.append('<tr><td class="skill-name">%s</td><td>%s</td><td>%s</td><td>%s</td><td class="note">%s</td></tr>' % (
        esc(w['name']), esc(SN.get(w['season'], w['season']).split('·')[-1].strip()), esc(w['range']),
        esc(w['effect']), esc(w['desc'])))
parts.append('</tbody></table>')

# 附录
parts.append('''<h2 class="season">附录：已知不可直接映射机制的裁决</h2>
<ul class="rules">
<li>地图格/洋流/弹药/掩体耐久：五人身份局没有棋盘与弹药系统，一律改为距离、判定、摸牌、弃牌或翻面，技能名与主题保留。</li>
<li>跨赛季借技（时空旅人「前目的地」）：完整实现需动态技能库，超出 MVP；改为判定获得一次性「杀无距离限制」。</li>
<li>七项悖论（逻辑学者）与「无法论证」判负：压缩为三个可结算技能；「悖论用尽判负」未做成技能，属规则层风险提示。</li>
<li>多形态与充能：形态切换用「翻面」表达，充能用「累计后触发」表达，不做持久化计数器。</li>
<li>查看/展示手牌类技能：工程需支持最小信息接口；若 MVP 不做，可降级为「摸一张牌」。</li>
<li>英雄体力：卡面 hp 沿用原始 3/4/5；主公开局 +1 上限（三国杀标准）。</li>
</ul>
<p class="noindent note">审阅建议：直接在对应单元格修改「改写文本」与「效果原语」两列；若改动机/数值，请同步通知工程更新 src/js/data/heroes.js 与引擎效果解释器。</p>
''')

parts.append('</section>\n</body>\n</html>')

outpath = os.path.join(OUT, 'formatted-技能设计审阅稿.html')
with open(outpath, 'w', encoding='utf-8') as f:
    f.write('\n'.join(parts))
print('HTML written:', outpath, os.path.getsize(outpath), 'bytes')
