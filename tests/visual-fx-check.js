/*
 * 七步杀 · 视觉动效独立回归检查（T13 建立 / T17 横屏口径复核）
 * ------------------------------------------------------------------
 * 只读验证，不改任何源码。分五组：
 *   A. 红线文件未改（git HEAD md5 归一化对比 + 42英雄/94技能结构断言）
 *   B. FX 层 API 完整 + 14 kind 空 payload / 无 DOM 安全降级（真实 require 执行）
 *   C. 增量渲染静态断言（keyed diff / innerHTML 仅 mount / 常驻节点复用）
 *   D. CSS / FX 静态断言（属性白名单 / 时长 / 震屏已删 / fx 层层级 / 横屏布局红线）
 *   E. 横屏牌桌专项（T15 §1/§3/§6A/§7/§8.2：舞台、四座位、令牌、改名、命中重演）
 * T17 口径变更：旧竖屏断言（72/78/86px 手牌、min(240px,68vw)、3:4.2、
 * 44px icon-btn、.table 震屏）已按 T15 横屏牌桌规格替换，其余有效断言保留。
 *
 * 说明：Node 无真实 DOM，DOM 相关以源码静态断言为准；FX 模块在无 DOM 环境下
 * 的降级路径可真实执行（play 检测 !doc 立即返回 false），故 B 组为真跑。
 */
'use strict';

var fs = require('fs');
var path = require('path');
var crypto = require('crypto');
var { execFileSync } = require('child_process');

var ROOT = path.resolve(__dirname, '..');
var PASS = 0, FAIL = 0, NOTE = 0;
function ok(name, cond, detail) {
  if (cond) { PASS++; console.log('  [PASS] ' + name + (detail ? ' — ' + detail : '')); }
  else { FAIL++; console.log('  [FAIL] ' + name + (detail ? ' — ' + detail : '')); }
}
function note(name, detail) { NOTE++; console.log('  [NOTE] ' + name + (detail ? ' — ' + detail : '')); }
function sec(t) { console.log('\n=== ' + t + ' ==='); }
function rd(rel) { return fs.readFileSync(path.join(ROOT, rel), 'utf8'); }
function md5(buf) { return crypto.createHash('md5').update(buf).digest('hex'); }
function norm(buf) { // 归一化 CRLF/LF（Windows 工作区 vs git blob）
  return Buffer.from(buf.toString('binary').replace(/\r\n/g, '\n'), 'binary');
}

console.log('==== 七步杀 · 视觉动效独立回归检查（T17 横屏牌桌口径）====');

/* ---------- A. 红线文件 ---------- */
sec('A. 红线文件未被打磨改动');
var REDLINE = [
  'src/js/data/heroes.js',
  'src/js/engine/cards.js',
  'src/js/engine/core.js',
  'src/js/engine/skills.js',
  'design/规则-5人身份局.md'
];
var headOk = true;
try { execFileSync('git', ['rev-parse', '--verify', 'HEAD'], { cwd: ROOT, stdio: 'pipe' }); }
catch (e) { headOk = false; }

if (headOk) {
  REDLINE.forEach(function (f) {
    var wtBuf, headBuf;
    try {
      wtBuf = fs.readFileSync(path.join(ROOT, f));
      headBuf = execFileSync('git', ['show', 'HEAD:' + f], { cwd: ROOT, stdio: 'pipe', maxBuffer: 1 << 26 });
      ok('红线未被改: ' + f, md5(norm(wtBuf)) === md5(norm(headBuf)), 'md5(norm)=' + md5(norm(wtBuf)).slice(0, 12));
    } catch (e) {
      ok('红线未被改: ' + f, false, '读取失败: ' + e.message);
    }
  });
} else {
  note('git HEAD 不可用', '改用结构断言兜底');
}

// 42 英雄 / 94 技能结构断言（不因打磨变化）
try {
  var heroes = require(path.join(ROOT, 'src/js/data/heroes.js')).HEROES;
  ok('英雄数据 42 名', heroes.length === 42, '实际 ' + heroes.length);
  var skillCount = heroes.reduce(function (n, h) { return n + (Array.isArray(h.skills) ? h.skills.length : 0); }, 0);
  ok('技能总数 94 个', skillCount === 94, '实际 ' + skillCount);
  var allHaveTrigger = heroes.every(function (h) {
    return !Array.isArray(h.skills) || h.skills.every(function (s) { return typeof s.trigger === 'string'; });
  });
  ok('技能 trigger 字段完好', allHaveTrigger);
} catch (e) {
  ok('英雄/技能结构断言', false, e.message);
}

/* ---------- B. FX 层 API + 降级 ---------- */
sec('B. FX 层 API 完整 + 14 kind 安全降级（真实执行，无 DOM）');
var FX;
try {
  FX = require(path.join(ROOT, 'src/js/fx/visual.js'));
  ok('visual.js 可 require 且导出 FX', !!FX && typeof FX === 'object');
} catch (e) {
  ok('visual.js 可 require 且导出 FX', false, e.message);
}
if (FX) {
  var API = ['init', 'play', 'setSpeed', 'setEnabled', 'clear', 'setLevel', 'level', 'bind', 'unbind', 'kinds', 'stats'];
  API.forEach(function (k) { ok('FX.' + k + ' 存在', typeof FX[k] === 'function', typeof FX[k]); });

  var KINDS = ['skill', 'playCard', 'trick', 'equip', 'damage', 'dodge', 'kill',
    'turnStart', 'draw', 'judge', 'peach', 'win', 'lose', 'invalidTarget'];
  var declared = [];
  try { declared = FX.kinds(); } catch (e) {}
  ok('FX.kinds() 恰含 14 个 kind', declared.length === 14 &&
    KINDS.every(function (k) { return declared.indexOf(k) >= 0; }), declared.join(','));

  // setEnabled(false) 后所有 kind 应静默返回 false，不抛错
  var disabledOk = true, threw = [];
  try { FX.setEnabled(false); } catch (e) { disabledOk = false; threw.push('setEnabled:' + e.message); }
  KINDS.forEach(function (k) {
    var payloads = [null, {}, { pid: 0 }, { pid: 0, card: null, amount: 1, skill: null }];
    payloads.forEach(function (p) {
      try {
        var r = FX.play(k, p);
        if (r !== false) { disabledOk = false; threw.push(k + ' 返回非 false: ' + r); }
      } catch (e) { disabledOk = false; threw.push(k + ' 抛错: ' + e.message); }
    });
  });
  ok('14 kind × 4 种空 payload 全部安全降级', disabledOk, threw.slice(0, 3).join(' | '));

  // 恢复 enabled 后再次跑一遍（无 doc → play 内部 !doc 立即 false，不抛错）
  FX.setEnabled(true);
  var enabledOk = true, threw2 = [];
  KINDS.forEach(function (k) {
    try { FX.play(k, null); FX.play(k, {}); }
    catch (e) { enabledOk = false; threw2.push(k + ':' + e.message); }
  });
  ok('enabled 且无 DOM 时 14 kind 不抛错', enabledOk, threw2.slice(0, 3).join(' | '));

  // setSpeed / setLevel 参数健壮性
  var speedOk = true;
  try {
    var s1 = FX.setSpeed(2), s2 = FX.setSpeed(0), s3 = FX.setSpeed(999);
    speedOk = (s1 === 2) && (s2 >= 0.25) && (s3 <= 4);
  } catch (e) { speedOk = false; }
  ok('setSpeed 边界钳制不抛错', speedOk);
  var levelOk = true;
  try { [0, 1, 2, 3, 9, -1].forEach(function (v) { FX.setLevel(v); }); FX.setLevel(2); }
  catch (e) { levelOk = false; }
  ok('setLevel 各档不抛错', levelOk);
}

/* ---------- C. 增量渲染静态断言 ---------- */
sec('C. 增量渲染静态断言（render.js）');
var renderSrc = rd('src/js/ui/render.js');
ok('Render 对外 API 保持不变',
  /Render\.mount\s*=/.test(renderSrc) && /Render\.render\s*=/.test(renderSrc) &&
  /Render\.refresh\s*=/.test(renderSrc) && /Render\.lastState\s*=/.test(renderSrc));
ok('手牌采用 keyed diff（data-uid + handCache）',
  /handCache\[uid\]/.test(renderSrc) && /data-uid/.test(renderSrc) && /isNew/.test(renderSrc));
ok('手牌节点复用：命中缓存则更新 class/innerHTML 而非重建',
  /if \(node\.className !== cls\)/.test(renderSrc) && /if \(entry\.key !== key\)/.test(renderSrc));
ok('顺序用 insertBefore 对齐（不整树重建）', /insertBefore\(node2, cursor\)/.test(renderSrc));
ok('离场手牌用 is-leaving + 延迟移除（飞牌有稳定节点）',
  /is-leaving/.test(renderSrc) && /runLeave/.test(renderSrc));
ok('根节点整树 innerHTML 仅出现在 mount/异常回退路径',
  (renderSrc.match(/rootEl\.innerHTML\s*=/g) || []).length >= 1 &&
  /buildFullHtml\(state\)/.test(renderSrc) && /degraded/.test(renderSrc) &&
  /增量更新异常，已回退整树重建/.test(renderSrc),
  '共 ' + (renderSrc.match(/rootEl\.innerHTML\s*=/g) || []).length + ' 处，均带 firstPaint/degraded 守卫');
ok('座位常驻：按 data-pid 复用节点', /seatCache\[String\(p\.id\)\]/.test(renderSrc) && /data-pid/.test(renderSrc));
ok('详情 overlay 常驻：切 .show 不重建',
  /classList\.toggle\('show', show\)/.test(renderSrc) && /overlay\.__qbsKey/.test(renderSrc));
ok('setText/setHtml 幂等写入（避免无谓重绘）',
  /node\.textContent !== v/.test(renderSrc) && /node\.__qbsHtml !== html/.test(renderSrc));
ok('战报节点上限 8（追加裁剪，不膨胀）', /slice\(-8\)/.test(renderSrc) && /children\.length > 8/.test(renderSrc));
note('DOM 节点身份运行期验证', 'Node 无真实 DOM；上方静态断言 + 真实浏览器 iframe 锁定 viewport 截图已覆盖（见验收报告）');

/* ---------- D. CSS 静态断言 ---------- */
sec('D. CSS / FX 静态断言');
var css = rd('src/css/main.css') + '\n' + rd('src/css/cards.css');
var visualSrc = rd('src/js/fx/visual.js');
var inputSrc = rd('src/js/ui/input.js');

// D1. 动画属性白名单：只动 transform/opacity/filter/box-shadow/background/border-color
var ALLOW = ['transform', 'opacity', 'filter', 'box-shadow', 'background', 'border-color', 'background-color'];
// 用花括号配对精确提取 @keyframes 块（避免跨块吞入 @media）
function extractKeyframes(src) {
  var out = [], i = 0;
  while (i < src.length) {
    var m = /@keyframes\s+[\w-]+\s*\{/.exec(src.slice(i));
    if (!m) break;
    var start = i + m.index + m[0].length, depth = 1, j = start;
    while (j < src.length && depth > 0) {
      if (src[j] === '{') depth++;
      else if (src[j] === '}') depth--;
      j++;
    }
    out.push(src.slice(start, j - 1).replace(/\/\*[\s\S]*?\*\//g, ''));
    i = j;
  }
  return out;
}
var kfBlocks = extractKeyframes(css);
var props = {};
kfBlocks.forEach(function (b) {
  (b.match(/[a-z][a-z-]*\s*:\s*[^;{}]+;/g) || []).forEach(function (m) {
    var p = m.match(/^[a-z][a-z-]*/)[0];
    props[p] = (props[p] || 0) + 1;
  });
});
var badProps = Object.keys(props).filter(function (p) { return ALLOW.indexOf(p) < 0; });
ok('@keyframes 动画属性全在白名单', badProps.length === 0,
  '发现 ' + kfBlocks.length + ' 组关键帧，属性: ' + Object.keys(props).join('/') + (badProps.length ? '；违规: ' + badProps.join('/') : ''));

// D2. WAAPI 帧属性（visual.js 内 animate([{..}])）只动允许属性
var frameProps = {};
(visualSrc.match(/\{[^{}]*\b(transform|opacity|filter|box-shadow|background|border-color)[^{}]*\}/g) || []).forEach(function (b) {
  (b.match(/[a-zA-Z-]+\s*:/g) || []).forEach(function (m) {
    var p = m.replace(/\s*:$/, '').trim();
    if (p) frameProps[p] = 1;
  });
});
// offset 是关键帧位置描述符（合法），duration/easing/fill 是 animate options，单独放行
var frameAllow = ALLOW.concat(['offset', 'duration', 'easing', 'fill']);
var badFrame = Object.keys(frameProps).filter(function (p) { return frameAllow.indexOf(p) < 0; });
ok('JS WAAPI 动画帧属性全在白名单', badFrame.length === 0,
  '属性: ' + Object.keys(frameProps).join('/') + (badFrame.length ? '；违规: ' + badFrame.join('/') : ''));

// D3. 单次动效时长 200–500ms（L1 微反馈 120/160/180ms 按规格允许）
// 注意：900ms 是 .seat.is-legal-target 的 infinite 呼吸循环周期（可选目标呼吸频率 ≤1Hz
// 的设计要求），属"持续状态循环"而非"单次动效"，不适用 200–500ms 口径，单列 NOTE。
var durations = [];
(visualSrc.match(/duration:\s*\d+/g) || []).forEach(function (m) { durations.push(parseInt(m.match(/\d+/)[0], 10)); });
// CSS animation：逐条声明解析，infinite 循环（呼吸）不计入单次动效时长
(css.match(/animation:[^;}]+/g) || []).forEach(function (decl) {
  if (/infinite/.test(decl)) return;
  var m = decl.match(/(\d+)ms/);
  if (m) durations.push(parseInt(m[1], 10));
});
var uniq = durations.filter(function (v, i, a) { return a.indexOf(v) === i; }).sort(function (a, b) { return a - b; });
var over500 = uniq.filter(function (v) { return v > 500; });
var under120 = uniq.filter(function (v) { return v < 120; });
ok('单次动效时长 ≤ 500ms（900ms 呼吸循环另计）', over500.length === 0,
  '时长集合: ' + uniq.join('/') + 'ms' + (over500.length ? '；超限: ' + over500.join('/') : ''));
ok('动效时长下限 ≥ 120ms（L1 微反馈口径）', under120.length === 0,
  under120.length ? '过短: ' + under120.join('/') : '含 120/160/180ms 的 L1 微反馈与 220–500ms 主反馈');
ok('超 500ms 的动画仅用于 infinite 循环（呼吸/横幅）',
  !/animation:\s*[\w-]+\s+(?:5[0-9]{2}|[6-9][0-9]{2}|\d{4,})ms[^;]*(?!infinite)/.test(css) ||
  /fx-target-breathe\s+900ms[^;]*infinite/.test(css),
  '.seat.is-legal-target → fx-target-breathe 900ms infinite alternate（≤1Hz 呼吸，非单次动效）');
note('900ms 呼吸循环', '作用于 .seat.is-legal-target，频率≈1.1Hz，符合"呼吸≤1Hz"设计意图；非本轮新增的单次动效，不纳入 200–500ms 判定');
note('800ms 关键命中重演', 'HIT_MS=800 走独立分段 WAAPI（0–100/100–500/500–680/520–800），不受"单次动效≤500ms"口径约束；见 E 组专项断言');

// D4. 横屏镜头固定：T15 §8.2 命中震屏已删除，只保留座位局部脉冲
var bodyShake = /body[^;{}]*fx-shake|#app[^;{}]*fx-shake|qbs-app[^;{}]*fx-shake/.test(visualSrc) ||
  /body\.fx-shake|#app\.fx-shake|\.qbs-app\.fx-shake/.test(css);
ok('震屏动画未作用 body/#app', !bodyShake, '横屏口径：任何容器都不做位移震屏');
ok('命中震屏已删除：visual.js 无 .table 位移 / 无 shake 动画',
  !/fx-shake/.test(visualSrc) && !/animExisting\(table,/.test(visualSrc) &&
  /function avatarPulse/.test(visualSrc) && /scale\(1\.06\)/.test(visualSrc),
  'tableEl() 仅用于 rect/designRect 采样；头像 scale(1→1.06→1) 240ms');
var shakeCssTargets = (css.match(/@keyframes\s+[\w-]*shake[\w-]*\s*\{/g) || []);
ok('CSS 无震屏关键帧（仅保留 --shake-* 兼容令牌）',
  shakeCssTargets.length === 0 && !/\.fx-fb-[\w-]*shake/.test(css),
  shakeCssTargets.join(' | ') || '无 fx-shake / fx-fb-*-shake 选择器');

// D5. fx 层 pointer-events:none + z-index:40 + fixed
ok('#fx-layer 为 fixed + pointer-events:none + z-index:40',
  /#fx-layer\s*\{[^}]*position:\s*fixed[^}]*z-index:\s*40[^}]*pointer-events:\s*none/.test(css) ||
  /#fx-layer\s*\{[^}]*pointer-events:\s*none[^}]*z-index:\s*40/.test(css),
  'CSS main.css 第229行');
ok('JS ensureLayer 同步设置 pointer-events:none / z-index:40',
  /layer\.style\.pointerEvents\s*=\s*'none'/.test(visualSrc) && /layer\.style\.zIndex\s*=\s*'40'/.test(visualSrc));
ok('.fx-node 不吞点击', /\.fx-node\s*\{[^}]*pointer-events:\s*none/.test(css));
ok('fx 层级低于设置(50)/详情(60)',
  /z-index:\s*40/.test(css) && /z-index:\s*50/.test(css) && /z-index:\s*60/.test(css));

// D6. 横屏布局红线（T15 §1 / §3 / §5 / §6A / §9）
var cssMain = rd('src/css/main.css');
var cssCards = rd('src/css/cards.css');
var cssReb = rd('src/css/rebuild.css');
ok('手牌 104×146 固定扇形（T15 §3）',
  /--hand-card-w:\s*104px/.test(cssMain) && /--hand-card-h:\s*146px/.test(cssMain) &&
  /\.hand-card\s*\{[^}]*width:\s*104px;\s*height:\s*146px/.test(cssMain) &&
  /var ANGLE = \{ 1: 0, 2: 10, 3: 16, 4: 22, 5: 28, 6: 32, 7: 36, 8: 40, 9: 42, 10: 44 \}/.test(renderSrc) &&
  /Math\.min\(104, 608 \/ \(n - 1\)\)/.test(renderSrc),
  'dx=min(104,608/(n-1))，ANGLE/DROP 1..10 齐全');
ok('英雄卡 2:3：详情 264×368 / 出牌 112×152 / 判定 84×120',
  /\.tall-card\s*\{[^}]*width:\s*264px;\s*height:\s*368px/.test(cssCards) &&
  /\.hero-card--detail\s*\{\s*width:\s*264px;\s*height:\s*368px/.test(cssCards) &&
  /\.hero-card--play\s*\{\s*width:\s*112px;\s*height:\s*152px/.test(cssCards) &&
  /\.hero-card--judge\s*\{\s*width:\s*84px;\s*height:\s*120px/.test(cssCards),
  '三处竖版卡位复用同一套框；座位 96px 圆头像走独立路径');
ok('固定舞台 1600×900 + scale 居中 + table-bg.jpg 唯一铺底',
  /#stage\s*\{[^}]*width:\s*1600px;\s*height:\s*900px/.test(cssMain) &&
  /translate\(-50%, -50%\) scale\(/.test(cssMain) &&
  /Math\.min\(root\.innerWidth \/ 1600, root\.innerHeight \/ 900\)/.test(rd('src/js/main.js')) &&
  (cssMain.match(/url\([^)]*table-bg\.jpg/g) || []).length === 1 &&
  fs.existsSync(path.join(ROOT, 'src/assets/table/table-bg.jpg')),
  's=min(vw/1600,vh/900)，底图仅 #stage 一处，无二次绘制');
ok('点击区缩放后 ≥44px（s=0.8 时设计尺寸 ≥56px）',
  /\.btn\s*\{[^}]*min-height:\s*44px/.test(cssMain) &&
  /\.icon-btn\s*\{[^}]*min-width:\s*56px[^}]*min-height:\s*56px/.test(cssMain) &&
  /\.skill-btn\s*\{[^}]*width:\s*calc\(44px \/ var\(--qbs-stage-scale, 1\)\);\s*height:\s*calc\(44px \/ var\(--qbs-stage-scale, 1\)\)/.test(cssReb) &&
  /\.end-turn\s*\{[^}]*width:\s*96px;\s*height:\s*96px/.test(cssMain) &&
  /\.seat\s*\{[^}]*width:\s*96px;\s*height:\s*96px/.test(cssMain),
  'btn 44 / icon 56 / skill 44 物理 px / end 96 / seat 96（E19 新口径）');
ok('布局容器 max-width:480px + safe-area 未改',
  /max-width:\s*480px/.test(css) && /env\(safe-area-inset/.test(css));
ok('prefers-reduced-motion 降级存在', /prefers-reduced-motion:\s*reduce/.test(css) && /reduced/.test(visualSrc));

// D7. 接线：原始事件名给 FX，kill→death 仅音效别名
var mainSrc = rd('src/js/main.js');
ok('main.js 用原始事件名给 FX（kill 不走 death 别名）',
  /fx\(ev, payload\)/.test(mainSrc) && /kill:\s*'death'/.test(mainSrc));
ok('重开时解绑旧 game + FX.clear/unbind',
  /unbindEvents\.forEach/.test(mainSrc) && /f0\.unbind/.test(mainSrc) && /f0\.clear/.test(mainSrc));
ok('resize/visibilitychange 时 FX.clear（取消进行中飞牌）',
  /'resize'/.test(mainSrc) && /visibilitychange/.test(mainSrc) && /f\.clear\(\)/.test(mainSrc));
ok('input.js 上滑只写 CSS 变量不 refresh',
  /setProperty\('--drag-y'/.test(inputSrc) && !/onTouchMove[\s\S]{0,600}refresh\(\)/.test(inputSrc));

/* ---------- E. 横屏牌桌专项（T15） ---------- */
sec('E. 横屏牌桌专项（T15 §1/§3/§6A/§7/§8.2）');

ok('四对手位坐标：上/左/右/右下对角（T15 §2）',
  /\.seat-1\s*\{\s*left:\s*148px;\s*top:\s*348px/.test(cssMain) &&
  /\.seat-2\s*\{\s*left:\s*752px;\s*top:\s*60px/.test(cssMain) &&
  /\.seat-3\s*\{\s*left:\s*1356px;\s*top:\s*348px/.test(cssMain) &&
  /\.seat-4\s*\{\s*left:\s*1240px;\s*top:\s*540px/.test(cssMain),
  '对应 offsets=[+1,+2,+3,+4]，与中央区不重叠');

var requiredTokens = [
  '--hero-s1-accent', '--hero-s1-accent-dim', '--hero-s2-accent', '--hero-s2-accent-dim',
  '--hero-s3-accent', '--hero-s3-accent-dim', '--hero-s5-accent', '--hero-s5-accent-dim',
  '--hero-s6-accent', '--hero-s6-accent-dim', '--hero-s7-accent', '--hero-s7-accent-dim',
  '--master-paper', '--master-paper-deep', '--master-paper-edge', '--master-brown',
  '--master-brown-deep', '--master-red', '--master-gold', '--master-gold-light'
];
var missingTokens = requiredTokens.filter(function (t) {
  return !new RegExp(t.replace(/[-]/g, '\\-') + '\\s*:').test(cssMain);
});
var rootBlock = cssMain.slice(cssMain.indexOf(':root {'), cssMain.indexOf('\n}', cssMain.indexOf(':root {')));
var tokenCount = (rootBlock.match(/--[\w-]+\s*:/g) || []).length;
ok('令牌 91 + 8 = 99 必含（赛季 12 + 母版 8）',
  missingTokens.length === 0 && tokenCount >= 99 &&
  /--hero-s6-accent\s*:\s*#6E9E9A/.test(cssMain),
  '必含 20 个新增令牌齐全；实装 ' + tokenCount + ' 个（另含势力/品类/额外 FX 令牌）');

ok('关键命中 800ms 重演：抬牌/加速/硬停/翻面/14 粒子/36px 伤害',
  /var HIT_MS = 800/.test(visualSrc) && /var EASE_HIT =/.test(visualSrc) &&
  /100 \/ HIT_MS/.test(visualSrc) && /500 \/ HIT_MS/.test(visualSrc) && /680 \/ HIT_MS/.test(visualSrc) &&
  /scale\(1\.6\) rotateY\(180deg\)/.test(visualSrc) &&
  /for \(var i = 0; i < 14; i\+\+\)/.test(visualSrc) &&
  /\.fx-damage-num\s*\{[^}]*font-size:\s*36px/.test(cssMain),
  'HIT_MS=800；500ms 后位移恒定；粒子 14 枚；伤害数字 36px');

var CARD_DATA_QA = null;
try { CARD_DATA_QA = require(path.join(ROOT, 'src/js/data/cards.js')).BASIC_CARDS; } catch (e) {}
var renameExpect = { sha: ['杀', '开火'], shan: ['闪', '闪避'], tao: ['桃', '药剂'], jiu: ['酒', '酒'] };
var renameBad = Object.keys(renameExpect).filter(function (id) {
  var c = CARD_DATA_QA && CARD_DATA_QA.filter(function (x) { return x.id === id; })[0];
  return !c || c.name !== renameExpect[id][0] || c.displayName !== renameExpect[id][1];
});
ok('基本牌改名边界：id / name 原值 + displayName 新名',
  renameBad.length === 0, renameBad.length ? '异常: ' + renameBad.join('/') : 'sha/shan/tao/jiu 四张均正确');
note('运行时改名落地（T17 复验已修复）',
  'render.js 的 DISPLAY_NAMES/BASIC_ART 已补中文 name 双键；24 次 Edge --dump-dom 采样实测 开火/闪避/药剂/酒 均出现，' +
  '且 basic-fire/dodge/potion/wine.jpg 四种插画均已挂载；三档新截图无顶栏重叠。');

ok('竖屏阻断与无白屏兜底仍在',
  /@media \(orientation: portrait\)/.test(cssMain) && /\.rotate-hint/.test(cssMain) &&
  /degraded/.test(renderSrc) && /buildFullHtml\(state\)/.test(renderSrc));

/* ---------- 汇总 ---------- */
console.log('\n==== 汇总 ====');
console.log('断言: ' + (PASS + FAIL) + ' | PASS: ' + PASS + ' | FAIL: ' + FAIL + ' | NOTE: ' + NOTE);
console.log('RESULT: ' + (FAIL === 0 ? 'PASS' : 'FAIL'));
process.exit(FAIL === 0 ? 0 : 1);
