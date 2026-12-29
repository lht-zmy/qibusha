/*
 * 生成未触发技能分类清单：区分「引擎/统计盲区」「需响应层改造」「条件苛刻」「常驻/锁定技」
 * 用法：node tools/gen-never-skills.js <tag>
 */
'use strict';
const fs = require('fs');
const path = require('path');
const ROOT = path.resolve(__dirname, '..');
const TAG = process.argv[2] || 'v1019';
const data = JSON.parse(fs.readFileSync(path.join(ROOT, 'tests/results/veteran-playtest-' + TAG + '.json'), 'utf8'));
const Core = require(path.join(ROOT, 'src/js/engine/core.js'));
Core.newGame({ mode: 'identity5', seed: 1 });
const lang = require(path.join(ROOT, 'src/js/data/lang-zh.json'));
const never = data.skillCoverage.neverTriggered;

const cats = {
  '需响应/判定层改造': [], '条件苛刻（万局未达成）': [], '锁定技/常驻修改器（不播触发）': [], '其他': []
};
never.forEach(id => {
  const s = Core.Data.skillById[id] || {};
  const text = (lang.skills[id] && lang.skills[id].text) || '';
  const p = Core.pipelineOf(s);
  const name = (lang.skills[id] && lang.skills[id].name) || s.skill_name || '';
  const row = '| ' + id + ' | ' + name + ' | ' + (s.hero_name || (Core.Data.heroList || []).find(h => h.skills && h.skills.includes(id))?.name || '—') +
    ' | ' + p + ' | ' + text.replace(/\n/g, ' ').slice(0, 90) + ' |';
  if (/(视为|当【闪避】|当【开火】|当【药剂】|当【酒】|代替之|改为判定|花色|性别|拼点|额外回合|跳过弃牌)/.test(text)) {
    cats['需响应/判定层改造'].push(row);
  } else if (s.type === 'locked' || s.type === 'awakening' || p === 'D') {
    cats['锁定技/常驻修改器（不播触发）'].push(row);
  } else if (/(marker\(|used\(|dead_count|equipped_count|hp\(self\)>=|declared_for|PER_GAME|每局限一次|准备阶段|回合开始)/.test(String(s.condition || '')) ||
             /(remove_marker|give_equip|lose_all_hand|discard_all_hand)/.test(String(s.cost || ''))) {
    cats['条件苛刻（万局未达成）'].push(row);
  } else cats['其他'].push(row);
});

const lines = [
  '# 七步杀 · 未触发技能分类清单（批次 ' + TAG + '）', '',
  '总技能 ' + data.skillCoverage.total + '，触发 ' + data.skillCoverage.triggered +
  '，未触发 ' + never.length + '。分类说明：', '',
  '- **需响应/判定层改造**：文本要求「视为使用/打出、替代牌、改判定牌、花色/性别条件、拼点、额外回合」等，当前引擎响应栈不支持，属于真实未实现能力。',
  '- **条件苛刻**：需特定标记、已用技能顺序、无人阵亡、装备或牌型，10000 局内未满足。',
  '- **锁定技/常驻修改器**：只改常量或被动生效，不触发 `SKILL_TRIGGER` 事件，非引擎故障。',
  '', '## 分类汇总', '',
  '| 类别 | 数量 |', '|---|---|',
  ...Object.entries(cats).map(([k, v]) => '| ' + k + ' | ' + v.length + ' |'), ''
];
Object.entries(cats).forEach(([k, v]) => {
  lines.push('## ' + k + '（' + v.length + '）', '',
    '| skill_id | 技能名 | 英雄 | 管线 | 原文摘要 |', '|---|---|---|---|---|', ...v, '');
});
const out = path.join(ROOT, 'docs/七步杀-未触发技能分类清单.md');
fs.writeFileSync(out, lines.join('\n'), 'utf8');
console.log('[never-skills] ' + out + ' ' + JSON.stringify(Object.fromEntries(Object.entries(cats).map(([k, v]) => [k, v.length]))));
