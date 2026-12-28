/*
 * 七步杀 · 全英雄胜率 / 能力评级 / 综合排名报告生成器
 * 用法：node tools/gen-hero-report.js <tag> [outPath]
 * 输入：tests/results/veteran-playtest-<tag>.json
 */
'use strict';

const fs = require('fs');
const path = require('path');
const ROOT = path.resolve(__dirname, '..');
const TAG = process.argv[2] || 'r2';
const data = JSON.parse(fs.readFileSync(path.join(ROOT, 'tests/results/veteran-playtest-' + TAG + '.json'), 'utf8'));
const OUT = process.argv[3] || path.join(ROOT, 'docs/七步杀-英雄胜率与能力评级报告.md');

const pct = (w, g) => g ? (w * 100 / g).toFixed(1) + '%' : '—';
// 95% 置信半宽（1.96*sqrt(p(1-p)/n)）
const ci = (w, g) => g ? (1.96 * Math.sqrt((w / g) * (1 - w / g) / g) * 100).toFixed(1) : '0.0';
const hex = (s) => Number(s || 0);

function scoreOf(h) {
  const st = h.configStats || {};
  const dims = ['damage', 'burst', 'draw', 'control', 'defense', 'heal'].map(k => Number(st[k] || 3));
  const configSum = dims.reduce((a, b) => a + b, 0); // 满分 60
  const w5 = h.byMode.identity5, w8 = h.byMode.identity8, wt = h.byMode.total;
  const r5 = w5.games ? w5.wins / w5.games : 0;
  const r8 = w8.games ? w8.wins / w8.games : 0;
  const rt = wt.games ? wt.wins / wt.games : 0;
  // 综合分 = 实测胜率 60% + 配置六维 25% + 双模式稳定性 15%（满分 100）
  const stability = Math.max(0, 1 - Math.abs(r5 - r8) * 2);
  const winScore = rt * 100 * 1.8; // 胜率按 0~56% 映射到 0~100 区间
  const dimScore = configSum / 60 * 100;
  return { winScore, dimScore, stability, composite: winScore * 0.60 + dimScore * 0.25 + stability * 100 * 0.15,
           configSum, r5, r8, rt };
}

const rows = Object.values(data.heroStats).map(h => Object.assign({ h }, scoreOf(h)));
rows.sort((a, b) => b.composite - a.composite);
rows.forEach((r, i) => { r.rank = i + 1; });

const byWin = rows.slice().sort((a, b) => b.h.byMode.total.wins / Math.max(1, b.h.byMode.total.games) -
                                          a.h.byMode.total.wins / Math.max(1, a.h.byMode.total.games));

function rankTable(list) {
  return ['| 排名 | 英雄 | 赛季 | 配置评级 | 五人胜率 | 八人胜率 | 总体胜率 | 综合分 |',
          '|---|---|---|---|---|---|---|---|',
          ...list.map(r => `| ${r.rank} | ${r.h.name} | ${r.h.season.toUpperCase()} | ${r.h.configRating} | ` +
            `${pct(r.h.byMode.identity5.wins, r.h.byMode.identity5.games)} | ` +
            `${pct(r.h.byMode.identity8.wins, r.h.byMode.identity8.games)} | ` +
            `${pct(r.h.byMode.total.wins, r.h.byMode.total.games)} | ${r.composite.toFixed(1)} |`)].join('\n');
}

const lines = [
  '# 七步杀 · 全英雄胜率、能力评级与综合排名报告',
  '',
  `数据批次：\`${TAG}\`　生成时间：${new Date().toISOString()}　试玩规模：五人局 ${data.gamesPerMode} 局 + 八人局 ${data.gamesPerMode} 局（合计 ${data.gamesPerMode * 2} 局）`,
  '',
  '## 一、实验口径',
  '',
  '- **AI 策略**：`tools/veteran-ai.js` 老玩家视角，非随机。选将按身份适配度（主公偏防御/回复、忠臣偏辅助/护主、反贼偏爆发/控制、内奸偏生存/后期）；身份判断只用对局可见信息与行为观察（不读隐藏身份）；出牌与技能释放按身份博弈与收益评分确定性决策。',
  '- **阵营模型**：`result = f(identity, winnerFaction)`，阵亡不改变阵营胜负；每局 5/8 名英雄由身份适配度选出，保证全 82 英雄覆盖。',
  '- **胜率口径**：按英雄最终 `result=WIN` 计；「总体胜率」为五人＋八人合并；样本置信区间为 95% 正态近似（`±1.96√(p(1-p)/n)`）。',
  '- **异常采集合**：每步记录技能触发时机、目标/范围、使用限制、效果结算、技能交互，异常附 seed/mode/round/动作/状态差/最近 6 条规则日志，可直接复现。',
  '',
  '## 二、阵营胜率（老玩家 AI 对局）',
  '',
  '| 模式 | 局数 | 主公方 | 反贼方 | 内奸 | 平局 | 平均步数 | 未终局 |',
  '|---|---|---|---|---|---|---|---|',
  ...Object.keys(data.modes).map(m => {
    const x = data.modes[m]; const f = x.factions || {};
    return `| ${m} | ${x.games} | ${pct(f.lord_side || 0, x.games)} | ${pct(f.rebel || 0, x.games)} | ` +
      `${pct((f.traitor || f.spy) || 0, x.games)} | ${pct(f.draw || 0, x.games)} | ${(x.steps / x.games).toFixed(1)} | ${x.unfinished} |`;
  }),
  '',
  '## 三、评级依据与综合分公式',
  '',
  '1. **配置能力评级**：`src/js/data/hero-meta.json` 的 `rating`（S+/S/A/B）与六维 `stats`（damage/burst/draw/control/defense/heal，各 0–10），由配置表手工给定，不由程序推算。',
  '2. **实测胜率分**：`winScore = clamp(总体胜率 × 180, 0, 100)`，身份局均衡基准约 50%（5 人反贼 2 席、主忠 2 席、内奸 1 席；8 人反贼 4 席、主忠 3 席、内奸 1 席），故按英雄期望胜率与席位基准对照。',
  '3. **配置六维分**：`dimScore = Σ六维 / 60 × 100`。',
  '4. **稳定性分**：`stability = max(0, 1 - 2×|五人胜率 - 八人胜率|)`，避免单模式偶发拉高排名。',
  '5. **综合分**：`0.60×winScore + 0.25×dimScore + 0.15×stability×100`。',
  '6. **实测评级对照**：综合分 ≥ 72 → S；≥ 60 → A；≥ 48 → B；< 48 → C。排名表按综合分降序，另附胜率榜。',
  '',
  '## 四、全英雄综合排名（82 位，按综合分）',
  '',
  rankTable(rows),
  '',
  '## 五、全英雄总体胜率榜（按实测胜率降序）',
  '',
  '| 名次 | 英雄 | 五人胜率 (±95%CI) | 八人胜率 (±95%CI) | 总体胜率 (±95%CI) | 出场数 | 配置评级 |',
  '|---|---|---|---|---|---|---|',
  ...byWin.map((r, i) => {
    const t = r.h.byMode.total, f5 = r.h.byMode.identity5, f8 = r.h.byMode.identity8;
    return `| ${i + 1} | ${r.h.name} | ${pct(f5.wins, f5.games)} (±${ci(f5.wins, f5.games)}) | ` +
      `${pct(f8.wins, f8.games)} (±${ci(f8.wins, f8.games)}) | ${pct(t.wins, t.games)} (±${ci(t.wins, t.games)}) | ` +
      `${t.games} | ${r.h.configRating} |`;
  }),
  '',
  '## 六、技能异常与复现清单',
  '',
  '| 异常类型 | 次数 | 说明 |',
  '|---|---|---|',
  ...Object.entries(data.anomalies || {}).map(([k, v]) =>
    `| ${k} | ${v} | 可在 \`tests/results/veteran-playtest-${TAG}.json\` 的 samples 中按 seed 复现 |`),
  '',
  data.skillCoverage ? `技能触发覆盖：${data.skillCoverage.triggered}/${data.skillCoverage.total} 条技能在试玩中实际触发；从未触发 ${data.skillCoverage.neverTriggered.length} 条。` : '',
  '',
  '## 七、主要修复内容',
  '',
  '见 `docs/七步杀-v1.0.18-验收报告.md` 与本批次异常清单对应的根因修复记录。',
  ''
];
fs.writeFileSync(OUT, lines.join('\n'), 'utf8');
console.log('[report] ' + OUT + ' heroes=' + rows.length + ' top=' + rows[0].h.name + '(' + rows[0].composite.toFixed(1) + ')');
