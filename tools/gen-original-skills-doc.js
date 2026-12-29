#!/usr/bin/env node
/* 导出 42 位本作原创英雄（不含三国杀 40 位）的全部技能列表为 Word 可打开的 .doc 文件 */
'use strict';
const fs = require('fs');
const path = require('path');
const ROOT = path.resolve(__dirname, '..');
const D = path.join(ROOT, 'src/js/data');
const read = f => JSON.parse(fs.readFileSync(path.join(D, f), 'utf8'));
const heroesMod = require(path.join(D, 'heroes.js'));
const heroes = heroesMod.HEROES || heroesMod;
const lang = read('lang-zh.json');
const specs = Object.fromEntries(read('skills-spec.json').skills.map(s => [s.skill_id, s]));
const meta = Object.fromEntries(read('hero-meta.json').heroes.map(m => [m.hero_id, m]));
const esc = s => String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

const own = heroes.filter(h => !h.id.startsWith('sg_'))
  .sort((a, b) => (a.season || '').localeCompare(b.season || '') || (a.hero_index || 0) - (b.hero_index || 0));
if (own.length !== 42) throw new Error('expected 42 own heroes, got ' + own.length);

let totalSkills = 0;
const rows = [];
own.forEach((h, idx) => {
  const hid = h.id;
  const m = meta[hid] || {};
  const hname = ((lang.heroes || {})[hid] || {}).name || h.name;
  const skills = h.skills || [];
  totalSkills += skills.length;
  const baseTitle = (sid, fallback) => (((lang.skills || {})[sid] || {}).name) || fallback || '—';
  const baseText = sid => (((lang.skills || {})[sid] || {}).text) || '';
  const triggerOf = sid => (specs[sid] || {}).trigger || '—';
  const col = n => 'rowspan="' + (skills.length || 1) + '"';
  if (skills.length) {
    rows.push('<tr><td ' + col() + '>' + (idx + 1) + '</td><td ' + col() + '>' + esc(hname) +
      '</td><td ' + col() + '>' + esc((h.season || '').toUpperCase()) + '</td><td ' + col() + '>' +
      esc(h.faction || '') + '</td><td ' + col() + '>' + esc(h.hp) + '</td><td ' + col() + '>' +
      esc(m.rating || '—') + '</td><td>' + esc(baseTitle(skills[0], skills[0])) + '</td><td>' +
      esc(baseText(skills[0])) + '</td><td>' + esc(triggerOf(skills[0])) + '</td></tr>');
    skills.slice(1).forEach(sid => {
      rows.push('<tr><td>' + esc(baseTitle(sid, sid)) + '</td><td>' + esc(baseText(sid)) +
        '</td><td>' + esc(triggerOf(sid)) + '</td></tr>');
    });
  } else {
    rows.push('<tr><td>' + (idx + 1) + '</td><td>' + esc(hname) + '</td><td>' +
      esc((h.season || '').toUpperCase()) + '</td><td>' + esc(h.faction || '') + '</td><td>' +
      esc(h.hp) + '</td><td>' + esc(m.rating || '—') + '</td><td>—</td><td>—</td><td>—</td></tr>');
  }
});

const html = `<html xmlns:o="urn:schemas-microsoft-com:office:office"
 xmlns:w="urn:schemas-microsoft-com:office:word" xmlns="http://www.w3.org/TR/REC-html40">
<head><meta charset="utf-8">
<!--[if gte mso 9]><xml><w:WordDocument><w:View>Print</w:View><w:Zoom>100</w:Zoom></w:WordDocument></xml><![endif]-->
<style>
@page { size: A4 landscape; margin: 1.5cm; }
body { font-family: "Microsoft YaHei", "SimSun", sans-serif; font-size: 10pt; color: #241710; }
h1 { font-size: 16pt; margin: 0 0 6pt 0; color: #6e4b1f; }
p.meta { font-size: 9pt; color: #666; margin: 0 0 10pt 0; }
table { border-collapse: collapse; width: 100%; table-layout: fixed; }
th, td { border: 1px solid #8a6a2f; padding: 4pt 5pt; vertical-align: top; word-wrap: break-word; }
th { background: #efe2c4; font-weight: bold; text-align: left; }
tr { page-break-inside: avoid; }
</style></head><body>
<h1>七步杀 · 原创 42 英雄技能列表（不含三国杀 40 位）</h1>
<p class="meta">共 ${own.length} 位原创英雄 / ${totalSkills} 条技能；按赛季排序。技能名与技能文本取自 lang-zh.json，触发源取自 skills-spec.json。</p>
<table>
<colgroup><col width="4%"><col width="8%"><col width="6%"><col width="9%"><col width="4%"><col width="5%"><col width="11%"><col width="47%"><col width="6%"></colgroup>
<tr><th>序号</th><th>英雄</th><th>赛季</th><th>势力</th><th>体力</th><th>评级</th><th>技能名</th><th>技能文本</th><th>触发源</th></tr>
${rows.join('\n')}
</table></body></html>`;
const out = path.join(ROOT, 'docs/七步杀-原创42英雄技能列表.doc');
fs.writeFileSync(out, html, 'utf8');
console.log('[doc] ' + out + ' heroes=' + own.length + ' skills=' + totalSkills + ' bytes=' + fs.statSync(out).size);
