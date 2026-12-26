/* 生成 docs/七步杀-技能五管线分类表.md（数据来自引擎实算：Core.pipelineOf） */
'use strict';
const fs = require('fs');
const path = require('path');
const ROOT = path.resolve(__dirname, '..');
globalThis.QBS = {};
const C = require(path.join(ROOT, 'src/js/engine/core.js'));
C.newGame({ mode: 'identity5', seed: 1, disableSkills: true });
const D = C.Data;
const heroes = C.listHeroes().filter(h => !/^sg_/.test(h.id));
const heroByName = {};
heroes.forEach(h => { heroByName[(D.lang.heroes[h.id] || {}).name || h.name] = h; });
const specs = D.skillsSpec.filter(s => !/^sg_/.test(s.skill_id));
const txtOf = s => String(((D.lang.skills || {})[s.skill_id] || {}).text || '');

const PIPE_DEF = {
  A: { name: 'A 主动', ui: '技能按钮', desc: '玩家在出牌阶段点技能按钮发起' },
  B: { name: 'B 事件询问', ui: '询问条', desc: '事件发生时引擎发起，玩家只能答是/否' },
  C: { name: 'C 锁定自动', ui: '自动播报', desc: '引擎自动执行并播报，不询问' },
  D: { name: 'D 常驻修改器', ui: '无（修改器）', desc: '不执行，只修改常量（手牌上限/距离/次数上限）' },
  E: { name: 'E 固定阶段入口', ui: '阶段流程面板', desc: '进入固定阶段时自动开启流程，可含判定、选人、循环' }
};
const TRIG_CN = {
  PHASE_START: '阶段开始时', TURN_START: '回合开始时', TURN_END: '回合结束时', ROUND_START: '每轮开始时',
  GAME_START: '游戏开始时', BEFORE_USE_CARD: '使用牌前', BEFORE_PLAY_CARD: '打出牌前',
  AFTER_PLAY_CARD: '打出牌后', AFTER_USE_CARD: '使用牌后', AFTER_DAMAGE: '受到/造成伤害后',
  BEFORE_DAMAGE: '受到伤害时', ON_DYING: '濒死时', ON_HP_CHANGE: '体力变化时', BEFORE_HP_CHANGE: '体力变化前',
  ON_CARD_LOST: '失去牌后', BECOME_TARGET: '成为目标时', TARGET_CONFIRMED: '成为目标后',
  BEFORE_JUDGE_EFFECT: '判定生效前', ON_ATTACKED: '被使用【开火】指定时', ON_KILL: '击杀后'
};
const COND_CN = {
  'phase==prepare': '准备阶段', 'phase==play': '出牌阶段', 'phase==draw': '摸牌阶段', 'phase==play_or_prepare': '准备阶段或出牌阶段',
  'always': '无额外条件', '': ''
};
const LIMIT_CN = { PER_PHASE: '每阶段', PER_TURN: '每回合', PER_ROUND: '每轮', PER_GAME: '每局', LIMIT_NONE: '无限制' };
const TYPE_CN = s => s.type === 'locked' ? '锁定技' : s.type === 'awakening' ? '觉醒技'
  : (s.type === 'ultimate' || s.limit_domain === 'PER_GAME') ? '限定技'
  : (C.isManualSkill && C.isManualSkill(s) ? '主动技' : '触发技');

function firstSentence(t) { return t.replace(/\s+/g, ' ').trim().split(/[。；\n]/)[0].slice(0, 36); }
const esc = v => String(v == null ? '' : v).replace(/\|/g, '｜');

const rows = [], doubts = [];
const pipeCount = {};
specs.forEach((s, i) => {
  const txt = txtOf(s);
  const hero = heroByName[s.hero_name];
  const season = hero ? String(hero.season || '').toUpperCase() : '—';
  const pipe = C.pipelineOf(s);
  pipeCount[pipe] = (pipeCount[pipe] || 0) + 1;
  const hasJudge = /判定/.test(txt);
  const hasLoop = /重复此流程|循环|再次判定|再判定|重复进行/.test(txt);
  const hasBranch = (s.effects || []).some(e => /^EFF_BRANCH/.test(String(e))) || /若|否则/.test(txt);
  const hasTarget = (s.effects || []).some(e => /TARGET|CHOICE/.test(String(e)));
  const optional = /你可以|可选择|可以弃|可以摸|可以令/.test(txt) ? '是' : '否';
  const trig = (TRIG_CN[s.trigger] || s.trigger) + (s.condition && s.condition !== 'always' ? '（' + (COND_CN[s.condition] || s.condition) + '）' : '');
  const row = {
    idx: i + 1, name: s.skill_name, hero: s.hero_name, season, type: TYPE_CN(s), pipe,
    trig, optional, limit: LIMIT_CN[s.limit_domain] || s.limit_domain || '—',
    target: hasTarget ? '是' : '否', judge: hasJudge ? '是' : '否', loop: hasLoop ? '是' : '否', branch: hasBranch ? '是' : '否',
    ui: PIPE_DEF[pipe].ui, basis: firstSentence(txt) || '（文本为空）', doubt: ''
  };
  const d = [];
  if (/^锁定技/.test(txt.trim()) && hasJudge) d.push('锁定技文本含「判定」：按 Step1 强制归 C，但 C 不询问选牌、判定分支无法处理，列入疑义待人工裁决');
  if (/^(回合开始时|准备阶段|判定阶段|摸牌阶段|弃牌阶段|结束阶段)/.test(txt.trim()) && pipe !== 'E') d.push('首词为阶段词却未落入管线 E');
  if (pipe === 'D' && /你可以/.test(txt)) d.push('归 D（常驻修改器）但文本含「你可以」，更像需要玩家选择的事件/主动技能');
  if (/锁定技/.test(txt) && /你可以/.test(txt)) d.push('锁定技文本出现「你可以」，需人工裁决是否删去可选词');
  const stageWords = txt.match(/回合开始时|准备阶段|判定阶段|摸牌阶段|弃牌阶段|结束阶段|回合结束时/g) || [];
  const uniqStage = Array.from(new Set(stageWords));
  if (uniqStage.length > 1 && pipe !== 'E') d.push('同一文本出现多个阶段时点（' + uniqStage.join('、') + '），触发时点不唯一');
  if (d.length) { row.doubt = d.join('；'); doubts.push({ name: s.skill_name, hero: s.hero_name, pipe, type: TYPE_CN(s), doubt: row.doubt }); }
  rows.push(row);
});

// 三个必须单列的标记
const judges = rows.filter(r => r.judge === '是');
const loops = specs.map((s, i) => ({ s, r: rows[i] })).filter(x => x.r.loop === '是');
const loseHp = specs.map((s, i) => ({ s, r: rows[i] })).filter(x => /失去\s*\d*\s*点?体力|失去体力/.test(txtOf(x.s)));

const out = [];
out.push('# 七步杀 · 95 技能五管线分类表（v1.0.13 归档）');
out.push('');
out.push('> 本表由生成脚本直接读取 `src/js/data/skills-spec.json` 与 `src/js/data/lang-zh.json`，并调用引擎函数 `Core.pipelineOf()` 实算输出，与游戏内判定同源，不是手抄。');
out.push('> 复算命令：`node tools/gen-skill-pipeline-md.js`（仓库内脚本）；回归用例：`node tests/faction-and-duyun-check.js`（E 段）。');
out.push('');
out.push('## 1. 五条管线定义（不再分「主动 / 被动」两类）');
out.push('');
out.push('| 管线 | 定义 | UI 表现 |');
out.push('|---|---|---|');
['A', 'B', 'C', 'D', 'E'].forEach(k => out.push('| ' + PIPE_DEF[k].name + ' | ' + PIPE_DEF[k].desc + ' | ' + PIPE_DEF[k].ui + ' |'));
out.push('');
out.push('分类统计：**' + ['A', 'B', 'C', 'D', 'E'].map(k => k + ' ' + PIPE_DEF[k].name.slice(2) + ' ' + (pipeCount[k] || 0)).join(' · ') + '；合计 ' + specs.length + ' 条**（每条技能有且仅有一个管线）。');
out.push('');
out.push('## 2. 分类总表（' + rows.length + ' 条）');
out.push('');
out.push('| # | 技能名 | 英雄 | 赛季 | 类型 | 管线 | 时点枚举 | 是否可选 | 限额枚举 | 需选目标 | 含判定 | 含循环 | 含分支 | UI 表现 | 判定依据（原文关键词） | 疑义 |');
out.push('|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|');
rows.forEach(r => {
  out.push('| ' + [r.idx, r.name, r.hero, r.season, r.type, r.pipe, r.trig, r.optional, r.limit, r.target, r.judge, r.loop, r.branch, r.ui, r.basis, r.doubt || '—'].map(esc).join(' | ') + ' |');
});
out.push('');
out.push('## 3. 管线 E 名单（' + (rows.filter(r => r.pipe === 'E').length) + ' 条，固定阶段入口）');
out.push('');
rows.filter(r => r.pipe === 'E').forEach(r => out.push('- **' + r.name + '**（' + r.hero + ' · ' + r.type + '）：' + r.trig + '；' + r.basis));
out.push('');
out.push('其中【赌运】（郭杰）带 `flow.type = "judge_loop"`：判定 → 红色：获得判定牌 + 摸 1 张 + 询问是否「继续押注 / 见好就收」→ 继续则再判定；黑色：失去 1 点体力并结束（非伤害）；循环上限 12 次。');
out.push('');
out.push('## 4. 三个必须单列的标记');
out.push('');
out.push('### 4.1 含「判定」的技能（共 ' + judges.length + ' 条）——需判定 + 需展示判定牌 1.3 秒（≥1.2s）');
out.push('');
out.push('| 技能 | 英雄 | 管线 | 判定归属 |');
out.push('|---|---|---|---|');
judges.forEach(r => out.push('| ' + r.name + ' | ' + r.hero + ' | ' + r.pipe + ' | ' + (r.pipe === 'E' || r.pipe === 'A' || r.pipe === 'B' ? '合规（A/E/B）' : '锁定技按 Step1 归 C，见疑义清单') + ' |'));
out.push('');
out.push('### 4.2 含「循环 / 重复此流程」的技能（共 ' + loops.length + ' 条）——均须写明终止条件');
out.push('');
out.push('| 技能 | 英雄 | 管线 | 文本中的循环描述 | 终止条件 |');
out.push('|---|---|---|---|---|');
loops.forEach(x => {
  const t = txtOf(x.s);
  const m = t.match(/[^。；\n]*(重复此流程|循环|再次判定|再判定|重复进行)[^。；\n]*/);
  const term = (x.s.flow && x.s.flow.max) ? ('黑色判定（失去 1 点体力）立即结束；红色后可由玩家选「见好就收」；引擎另有循环上限 ' + x.s.flow.max + ' 次兜底') : '见原文';
  out.push('| ' + x.r.name + ' | ' + x.r.hero + ' | ' + x.r.pipe + ' | ' + esc((m ? m[0] : firstSentence(t)).slice(0, 70)) + ' | ' + esc(term) + ' |');
});
out.push('');
out.push('### 4.3 含「失去体力」的技能（共 ' + loseHp.length + ' 条）——属于「非伤害」');
out.push('');
out.push('| 技能 | 英雄 | 管线 | 原文关键词 |');
out.push('|---|---|---|---|');
loseHp.forEach(x => {
  const t = txtOf(x.s);
  const m = t.match(/[^。；\n]*失去[^。；\n]*体力[^。；\n]*/);
  out.push('| ' + x.r.name + ' | ' + x.r.hero + ' | ' + x.r.pipe + ' | ' + esc((m ? m[0] : '').slice(0, 70)) + ' |');
});
out.push('');
out.push('语义约定：失去体力不走 `DAMAGE` 事件，不触发「受到伤害时 / 造成伤害后」类技能，不进入濒死求【药剂】流程，只在体力值 ≤ 0 时按规则阵亡。');
out.push('');
out.push('## 5. 疑义清单（共 ' + doubts.length + ' 条，待人工裁决）');
out.push('');
if (!doubts.length) out.push('（无）');
else {
  out.push('| 技能 | 英雄 | 类型 | 管线 | 疑义说明 |');
  out.push('|---|---|---|---|---|');
  doubts.forEach(d => out.push('| ' + d.name + ' | ' + d.hero + ' | ' + d.type + ' | ' + d.pipe + ' | ' + esc(d.doubt) + ' |'));
}
out.push('');
out.push('## 6. 自检（对应提示词 F1–F5）');
out.push('');
const headStage = specs.filter(s => /^(回合开始时|准备阶段|判定阶段|摸牌阶段|弃牌阶段|结束阶段)/.test(txtOf(s).trim()));
const f1 = rows.every(r => 'ABCDE'.indexOf(r.pipe) >= 0) && rows.length === 95;
const f2 = headStage.length > 0 && headStage.every(s => C.pipelineOf(s) === 'E');
const f3 = rows.filter(r => r.judge === '是' && r.pipe === 'C').every(r => r.type === '锁定技' || r.type === '觉醒技');
const f4 = loops.every(x => (x.s.flow && x.s.flow.max) || /结束|止|上限|最多|直到|不再|立即/.test(txtOf(x.s)));
const f5 = specs.filter(s => s.type === 'locked').every(s => !/你可以/.test(txtOf(s)));
out.push('| 项 | 标准 | 结果 |');
out.push('|---|---|---|');
out.push('| F1 | 95 条技能各有且仅有一个合法管线 | ' + (f1 ? 'PASS' : 'FAIL') + '（共 ' + rows.length + ' 条） |');
out.push('| F2 | 「回合开始时 / 准备阶段…」开头的技能 100% 落在 E | ' + (f2 ? 'PASS' : 'FAIL') + '（' + headStage.length + ' 条全部为 E） |');
out.push('| F3 | 含判定的技能没有落在 C（锁定技例外已列疑义） | ' + (f3 ? 'PASS（C 中仅锁定技/觉醒技）' : 'FAIL') + ' |');
out.push('| F4 | 含循环的技能均写明终止条件 | ' + (f4 ? 'PASS' : 'FAIL') + ' |');
out.push('| F5 | 锁定技文本不出现「你可以」 | ' + (f5 ? 'PASS' : 'FAIL') + ' |');
out.push('');
out.push('---');
out.push('');
out.push('*配套：《七步杀-技能类型判定与胜负逻辑修复提示词.md》第 1 节；《七步杀-v1.0.13-验收报告.md》。*');
out.push('');

const dest = path.join(ROOT, 'docs/七步杀-技能五管线分类表.md');
fs.writeFileSync(dest, out.join('\n'), 'utf8');
console.log('written', dest, 'rows', rows.length, 'doubts', doubts.length, 'judges', judges.length, 'loops', loops.length, 'loseHp', loseHp.length, 'counts', JSON.stringify(pipeCount));
console.log('F:', f1, f2, f3, f4, f5);