/*
 * 七步杀 · 学堂（玩法说明 / 英雄图鉴入口 / 卡牌说明 / 能力说明 / 技能沙盒）
 * 对应 docs/七步杀-学堂与图鉴重构提示词 (1).md
 * 所有页数由配置表实时统计；沙盒复用真实引擎，禁止演示专用假逻辑。
 */
(function (root, factory) {
  var ns = (typeof globalThis !== 'undefined' ? globalThis.QBS : null) || (root && root.QBS) || {};
  if (typeof globalThis !== 'undefined') globalThis.QBS = ns;
  if (root) root.QBS = ns;
  var out = ns.School = ns.School || {};
  if (typeof module === 'object' && module.exports) module.exports = out;
  factory(out, ns, root);
})(typeof globalThis !== 'undefined' ? globalThis : this, function (S, QBS, root) {
  'use strict';

  var CHAPTERS = [
    { title: '三分钟看懂一局', core: '摸两张、出一张、轮到下家', body: '每回合依次经过准备、摸牌、出牌、弃牌四个阶段。摸牌阶段摸 2 张，出牌阶段可打出手牌、发动主动技能、装备武器防具坐骑，弃牌阶段手牌超过体力上限时弃至上限。' },
    { title: '五种身份与胜负', core: '主公活到最后，反贼杀主公', body: '主公与忠臣同阵营，反贼以击杀主公获胜，内奸需先清场再单挑主公。5 人局为 1 主 1 忠 2 反 1 内，8 人局为 1 主 2 忠 4 反 1 内。' },
    { title: '牌怎么出', core: '出牌阶段主动出，响应阶段被动出', body: '出牌阶段点选或拖动手牌到目标即可出牌；被【开火】指准时进入响应阶段，可在右侧询问条选择打出【闪避】或不响应。' },
    { title: '距离与范围', core: '武器决定能打到谁', body: '相邻座位距离为 1，武器上的攻击范围决定能打到多远；+1 坐骑让其他角色到你的距离 +1，−1 坐骑让你到别人的距离 −1。' },
    { title: '伤害与属性', core: '火焰怕藤蔓，雷电怕圣光', body: '普通开火造成 1 点伤害；强力开火带火焰属性，对藤蔓护甲额外 +1；电击带雷电属性，可被圣光胸甲抵挡。每次伤害播报都会显示体力前后值（如 3/4 → 2/4）。' },
    { title: '锦囊与反制', core: '深蓝吊坠能让锦囊失效', body: '多数延时或即时锦囊可被【深蓝吊坠】抵消，抵消后目标可再打出一张深蓝吊坠形成连锁，直到有人不再反制。' },
    { title: '判定与延时锦囊', core: '先判后生效', body: '星殒之劫、思维圣殿等延时锦囊挂在判定区，轮到该角色判定阶段时翻开判定牌，按牌面花色点数决定是否生效。' },
    { title: '濒死与救援', core: '0 血不是立刻死，先求药剂', body: '体力降到 0 时进入濒死，按座次依次询问是否使用【药剂】救援；无人救援才正式阵亡。' },
    { title: '新手最常犯的 10 个错', core: '对照错误与正确，少走弯路', body: '' }
  ];
  var MISTAKES = [
    ['手里有闪避却不出，被白打', '被开火时在询问条点打出【闪避】'],
    ['把药剂留在手里舍不得用，结果被一刀带走', '濒死时优先救人，自己 1 血也及时回复'],
    ['深蓝吊坠留着不用，锦囊结算完才想起来', '锦囊生效前在询问条及时打出【深蓝吊坠】'],
    ['装了武器没注意攻击范围，以为能打到所有人', '看武器牌上的范围数字与座位距离'],
    ['对藤蔓护甲用强力开火，多送一点伤害', '先看一下目标装备，换普通开火或绕开'],
    ['忘了自己有锁定技，以为技能坏了', '锁定技自动生效，不会出现在主动技能栏'],
    ['出牌阶段把牌出完，弃牌阶段没牌可弃却以为卡了', '手牌不超过体力上限时无需弃牌，直接结束'],
    ['内奸太早暴露', '前期协助控场，避免过早成为集火目标'],
    ['忠臣打主公（误伤）', '先看清身份与座次，主公头上有明置标识'],
    ['濒死时不呼救，直接认输', '濒死时先用【药剂】自救，再等队友救援']
  ];
  var DIMENSIONS = [
    ['过牌', '每回合能多摸或多换的牌数', '手牌越打越多'],
    ['伤害', '单回合能造成的最大伤害', '一回合打 3 点以上'],
    ['控制', '能否限制对手出牌与行动', '让人出不了牌、打不到人'],
    ['防御', '抗伤害与抗锦囊能力', '有护甲、有免伤、有闪避来源'],
    ['回复', '恢复体力的能力', '能自救、能救队友'],
    ['爆发', '短时间内的上限', '有连招、有翻盘手段']
  ];

  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c];
    });
  }
  function store(key, dflt) {
    try { var v = localStorage.getItem(key); return v ? JSON.parse(v) : dflt; } catch (e) { return dflt; }
  }
  function save(key, val) { try { localStorage.setItem(key, JSON.stringify(val)); } catch (e) {} }
  function shell(title, body, active) {
    return '<div class="screen screen-school"><div class="school-bar">' +
      '<button class="copper-btn codex-back" data-act="school-back">‹</button>' +
      '<div class="codex-title">学堂 › ' + esc(title) + '</div>' +
      '<div class="school-tabs">' +
        [['home', '学堂首页'], ['play', '玩法说明'], ['heroes', '英雄图鉴'], ['cards', '卡牌说明'], ['stats', '能力说明']].map(function (t) {
          return '<button class="school-tab' + (active === t[0] ? ' is-on' : '') + '" data-act="school-tab" data-tab="' + t[0] + '">' + t[1] + '</button>';
        }).join('') +
      '</div></div><div class="school-body">' + body + '</div></div>';
  }
  function homeHtml() {
    var done = store('qbs.school.chapters', {});
    var read = Object.keys(done).length;
    return '<div class="school-home">' +
      '<div class="school-home-head"><h1>学堂</h1><p>先学规则，再练技能 —— 82 位英雄、' + cardCounts().total + ' 张牌，全部可查可练</p></div>' +
      '<div class="school-cards">' +
        [['play', '① 玩法说明', '9 章 · 已读 ' + read + '/9', '从摸牌出牌到濒死救援，第 9 章列出新手最常犯的 10 个错'],
         ['heroes', '② 英雄图鉴', '82 位英雄 · 技能演示', '横屏双栏、四类技能标签、六维数值与评级公式，未拥有也能练'],
         ['cards', '③ 卡牌说明', '基本 / 锦囊 / 装备', '每张牌五行说明 + 装备范围示意 + 术语点击跳转'],
         ['stats', '④ 能力说明', '六维定义与评级权重', '公开公式与权重，玩家可自行验算']
        ].map(function (c) {
          return '<button class="school-card" data-act="school-tab" data-tab="' + c[0] + '"><b>' + c[1] + '</b>' +
            '<span class="school-card-sub">' + c[2] + '</span><p>' + c[3] + '</p></button>';
        }).join('') +
      '</div></div>';
  }
  function playHtml(idx) {
    idx = Math.max(0, Math.min(CHAPTERS.length - 1, Number(idx) || 0));
    var ch = CHAPTERS[idx];
    var body = '<div class="school-chapter"><div class="school-ch-no">第 ' + (idx + 1) + ' / ' + CHAPTERS.length + ' 章</div>' +
      '<h2>' + esc(ch.title) + '</h2><div class="school-ch-core">' + esc(ch.core) + '</div>';
    if (idx === 8) {
      body += '<div class="school-mistakes">' + MISTAKES.map(function (m, i) {
        return '<div class="school-mistake-row"><b>' + (i + 1) + '.</b><span class="bad">✕ ' + esc(m[0]) + '</span>' +
          '<span class="good">✓ ' + esc(m[1]) + '</span></div>';
      }).join('') + '</div>';
    } else {
      body += '<p class="school-ch-text">' + esc(ch.body) + '</p>';
    }
    body += '<div class="school-ch-nav">' +
      '<button class="paper-btn" data-act="school-chapter" data-index="' + (idx - 1) + '"' + (idx === 0 ? ' disabled' : '') + '>上一章</button>' +
      '<button class="copper-btn" data-act="school-chapter" data-index="' + (idx + 1) + '"' + (idx === CHAPTERS.length - 1 ? ' disabled' : '') + '>下一章</button>' +
      '<button class="paper-btn" data-act="school-back">跳过 / 返回</button></div></div>';
    var done = store('qbs.school.chapters', {});
    done[ch.title] = true;
    save('qbs.school.chapters', done);
    return body;
  }
  // 唯一牌池数据源：CARDS_JSON（160 张实体牌）+ glossary.json（本作名/原名/一句话解释）+ lang-zh.json（本作效果）
  function cardEntryMap() {
    var map = Object.create(null);
    ((QBS.GLOSSARY && QBS.GLOSSARY.entries) || []).forEach(function (e) {
      if (e.entry_type === 'card' && e.name_key) map[e.name_key] = e;
    });
    return map;
  }
  function cardGroups() {
    var all = Array.isArray(QBS.CARDS_JSON) ? QBS.CARDS_JSON : [];
    var langs = (QBS.LANG_ZH && QBS.LANG_ZH.cards) || {};
    var byCat = { basic: Object.create(null), trick: Object.create(null), equip: Object.create(null) };
    all.forEach(function (d) {
      var cat = d.category === 'basic' ? 'basic' : (d.category === 'trick' ? 'trick' : (d.category === 'equip' ? 'equip' : null));
      if (!cat || !d.name_key) return;
      var item = byCat[cat][d.name_key];
      if (!item) {
        item = { name_key: d.name_key, key: d.key, category: cat, sub_type: d.sub_type,
                 attack_range: d.attack_range || 0, slot: d.slot, count: 0,
                 suits: Object.create(null), ranks: Object.create(null) };
        byCat[cat][d.name_key] = item;
      }
      item.count++;
      item.suits[d.suit] = true;
      item.ranks[d.rank_label] = true;
      if (!item.name) item.name = langs[d.name_key] || d.name_key;
    });
    return [['basic', '基本牌', Object.keys(byCat.basic).map(k => byCat.basic[k])],
            ['trick', '锦囊牌', Object.keys(byCat.trick).map(k => byCat.trick[k])],
            ['equip', '装备牌', Object.keys(byCat.equip).map(k => byCat.equip[k])]];
  }
  function cardCounts() {
    var g = cardGroups();
    return { basic: g[0][2].length, trick: g[1][2].length, equip: g[2][2].length,
             total: g[0][2].length + g[1][2].length + g[2][2].length };
  }
  function termLink(nameKey, label) {
    return '<button class="school-term-link" data-act="school-card-jump" data-name-key="' + esc(nameKey) + '">' + esc(label) + '</button>';
  }
  function cardsHtml(tab, focusKey) {
    var groups = cardGroups();
    var g = groups.filter(function (x) { return x[0] === tab; })[0] || groups[0];
    var entries = cardEntryMap();
    var effects = (QBS.LANG_ZH && QBS.LANG_ZH.card_effects) || {};
    var body = '<div class="school-card-tabs">' + groups.map(function (x) {
      return '<button class="school-tab' + (x[0] === g[0] ? ' is-on' : '') + '" data-act="school-card-tab" data-tab="' + x[0] + '">' +
        x[1] + ' ' + x[2].length + '</button>';
    }).join('') + '</div><div class="school-card-list">' + g[2].map(function (d) {
      var entry = entries[d.name_key] || {};
      var name = entry['本作名'] || d.name || d.name_key;
      var orig = entry['原名'] || '';
      var plain = entry['一句话解释'] || effects[d.name_key] || '';
      var suitStr = Object.keys(d.suits).map(function (s) {
        return ({ spade: '♠', heart: '♥', club: '♣', diamond: '♦' })[s] || s;
      }).join('/');
      var when = d.category === 'trick' ? '出牌阶段主动使用，按目标与响应条件打出'
        : (d.category === 'equip' ? '出牌阶段装备到对应槽位，自动替换旧装备'
        : (/strike/.test(d.sub_type || '') ? '出牌阶段限一张，对攻击范围内角色使用；响应阶段按【' + termLink('card.dodge', '闪避') + '】抵消'
        : (/dodge/.test(d.sub_type || '') ? '响应【' + termLink('card.strike', '普通开火') + '】等攻击时打出'
        : '出牌阶段主动使用，或濒死求救时打出')));
      var resp = /strike/.test(d.sub_type || '')
        ? '可被【' + termLink('card.dodge', '闪避') + '】抵消；【' + termLink('card.vine_armor', '藤蔓护甲') + '】对火焰属性额外 +1'
        : (/dodge/.test(d.sub_type || '') ? '专门响应【' + termLink('card.strike', '普通开火') + '】等攻击'
        : (d.category === 'trick' ? '多数锦囊可被【' + termLink('card.pendant', '深蓝吊坠') + '】抵消' : '装备生效期间持续起作用'));
      var equipRow = '';
      if (d.category === 'equip') {
        if (/weapon/.test(d.sub_type || '')) {
          equipRow = '<div>④ 范围示意：攻击范围 ' + esc(d.attack_range || 1) +
            ' <span class="school-range">◉</span><span class="school-range-ring" style="--r:' + Math.min(4, d.attack_range || 1) + '"></span></div>';
        } else if (/mount/.test(d.sub_type || '')) {
          equipRow = '<div>④ 范围示意：' + (/plus/.test(d.sub_type) ? '他人到你的距离 +1' : '你到他人的距离 −1') +
            ' <span class="school-range">⇄</span></div>';
        } else {
          equipRow = '<div>④ 防御示意：装备后持续抵挡/加成，不占出牌次数</div>';
        }
      }
      return '<div class="school-card-row' + (focusKey === d.name_key ? ' is-focus' : '') + '" id="school-card-' + esc(d.name_key) + '">' +
        '<div class="school-card-mini"><b>' + esc(name) + '</b><small>' + esc(suitStr) + ' ' + esc(Object.keys(d.ranks).slice(0, 3).join('/')) + '</small></div>' +
        '<div class="school-card-info"><div class="school-card-title">' + esc(name) +
          (orig ? '<span>（原：' + esc(orig) + '）</span>' : '') + '<span> · 共 ' + d.count + ' 张</span></div>' +
          '<div>① ' + esc(plain || '—') + '</div>' +
          '<div>② 什么时候用：' + when + '</div>' +
          '<div>③ 响应关系：' + resp + '</div>' +
          equipRow + '</div></div>';
    }).join('') + '</div>';
    return body;
  }
  function statsHtml() {
    return '<div class="school-stats"><h2>六维与评级</h2><p>六维值直接读配置表，不由程序推算；评级公开权重，可自行验算。</p>' +
      '<div class="school-dim-list">' + DIMENSIONS.map(function (d) {
        return '<div class="school-dim"><b>' + d[0] + '</b><span>' + d[1] + '</span><em>高分：' + d[2] + '</em></div>';
      }).join('') + '</div>' +
      '<div class="school-formula"><b>综合评级公式</b><div>伤害×0.25 + 爆发×0.2 + 过牌×0.15 + 控制×0.15 + 防御×0.15 + 回复×0.1</div></div></div>';
  }
  var sandbox = { active: false, step: 'watch', heroId: '', skillIndex: 0, lessonId: '', hint: '' };
  function lessonFor(heroId, skillIndex) {
    var all = (QBS.SCHOOL_LESSONS && QBS.SCHOOL_LESSONS.lessons) || [];
    var byHero = all.filter(function (x) { return x.hero_id === heroId; });
    return byHero[Number(skillIndex) || 0] || null;
  }
  // 多目标 / 群体 / 阵营类技能：用 5 人局（自己 + 4 个无技能白板），其余技能用 1v1 白板。
  function lessonMode(lesson) {
    if (!lesson) return 'duel';
    if (lesson.setup && lesson.setup.mode && lesson.setup.mode !== 'duel') return lesson.setup.mode;
    var txt = String(lesson.skill_text || '');
    if (/其他角色|所有角色|每名角色|每名其他角色|任意名|至多[两二三四五]名|一至[两二三四五]名|全体|主公技|势力相同|其他势力|场上/.test(txt)) return 'identity5';
    return 'duel';
  }
  function lessonSeats(lesson) {
    return lessonMode(lesson) === 'duel' ? 2 : 5;
  }
  function lessonBlankIds(lesson) {
    var seats = lessonSeats(lesson), arr = [];
    for (var i = 0; i < seats; i++) arr.push(i === 0 ? lesson.hero_id : 'qbs_blank');
    return arr;
  }
  function sandboxHtml(heroId, skillIndex) {
    var h = (QBS.HEROES || []).filter(function (x) { return x.id === heroId; })[0] || (QBS.HEROES || [])[0];
    var lesson = lessonFor(h && h.id, skillIndex);
    sandbox.active = true; sandbox.heroId = h && h.id; sandbox.skillIndex = Number(skillIndex) || 0;
    sandbox.step = 'watch'; sandbox.lessonId = lesson ? lesson.scenario_id : ((h && h.id) + ':' + sandbox.skillIndex);
    var seats = lessonBlankIds(lesson);
    var blanks = seats.length - 1;
    return '<div class="school-sandbox"><div class="school-sandbox-progress">看 1/3 → 试 2/3 → 验 3/3 · ' +
        esc(lesson ? lesson.scenario_id : '课程') + '</div>' +
      '<h2>这一课约 40 秒 · ' + esc(lesson ? lesson.title : '技能演示') + '</h2>' +
      '<div class="codex-skill-tags"><span>试玩模式：' + esc(blanks === 1 ? '对战白板英雄（无技能）' : '对战 ' + blanks + ' 名白板英雄（多人局）') + '</span>' +
        (lesson ? '<span>' + esc(lesson.skill_type) + '</span><span>' + esc(lesson.phase) + '</span><span>代价：' + esc(lesson.cost) + '</span>' : '') + '</div>' +
      '<p>' + esc((lesson && lesson.skill_text) || '') + '</p>' +
      '<p class="school-sandbox-note">' + esc((lesson && lesson.teach_summary) || '') +
        '　试玩直接调用游戏真实引擎初始化与结算，与实战规则完全一致；试玩不计入战绩与收益。</p>' +
      '<div class="school-sandbox-actions">' +
        '<button class="copper-btn" data-act="school-sandbox-start">开始（看 → 试 → 验）</button>' +
        '<button class="paper-btn" data-act="school-back">稍后</button></div></div>';
  }
  function render(rootEl, section, params) {
    if (!rootEl) return;
    var p = params || {};
    if (section === 'heroes') {
      if (QBS.Render && QBS.Render.renderCodex) QBS.Render.renderCodex();
      else rootEl.innerHTML = shell('英雄图鉴', '<p>英雄图鉴暂不可用</p>', 'heroes');
      return;
    }
    if (section === 'sandbox') { rootEl.innerHTML = shell('技能演示', sandboxHtml(p.heroId, p.skillIndex), 'heroes'); return; }
    if (section === 'play') { rootEl.innerHTML = shell('玩法说明', playHtml(p.index), 'play'); return; }
    if (section === 'cards') { rootEl.innerHTML = shell('卡牌说明', cardsHtml(p.tab || 'basic', p.focusKey), 'cards'); return; }
    if (section === 'stats') { rootEl.innerHTML = shell('能力说明', statsHtml(), 'stats'); return; }
    rootEl.innerHTML = shell('首页', homeHtml(), 'home');
  }
  // 真实引擎技能沙盒：按 school-lessons.json 逐课驱动「看 → 试 → 验」，禁止演示专用结算逻辑
  function launchLesson(opts) {
    var o = opts || {};
    var heroId = o.heroId || sandbox.heroId;
    var skillIndex = Number(o.skillIndex != null ? o.skillIndex : sandbox.skillIndex) || 0;
    var lesson = lessonFor(heroId, skillIndex);
    if (!lesson) { if (o.onExit) o.onExit(); return null; }
    var timers = [], offs = [], settled = false, retries = 0;
    var skillName = lesson.skill_name, skillId = lesson.skill_id;
    function clearHighlights() {
      Array.prototype.forEach.call(document.querySelectorAll('.is-coach-highlight'), function (n) {
        n.classList.remove('is-coach-highlight');
      });
    }
    function highlight(sel) {
      clearHighlights();
      if (!sel || sel.indexOf('skill_icon_') === 0) {
        var sid = sel ? sel.slice(11) : '';
        var btn = (sid && document.querySelector('.skill-btn[data-skill-id="' + sid + '"]')) ||
                  document.querySelector('.skill-btn') ||
                  document.querySelector('.seat[data-pid="0"]') ||
                  document.querySelector('.hand-card');
        if (btn) btn.classList.add('is-coach-highlight');
      } else if (sel === 'seat_1') {
        var seat = document.querySelector('.seat[data-pid="1"]');
        if (seat) seat.classList.add('is-coach-highlight');
      } else if (sel === 'btn_confirm') {
        var cb = document.querySelector('.action-stage .btn.primary, .btn[data-act="confirm"]');
        if (cb) cb.classList.add('is-coach-highlight');
      }
    }
    function clearAll() {
      timers.forEach(function (t) { clearTimeout(t); clearInterval(t); });
      timers = [];
      offs.forEach(function (f) { try { f(); } catch (e) {} });
      offs = [];
      clearHighlights();
      var bar = document.getElementById('qbs-sandbox-coach');
      if (bar && bar.parentNode) bar.parentNode.removeChild(bar);
      sandbox.active = false;
    }
    function coach(step, text, sel) {
      var bar = document.getElementById('qbs-sandbox-coach');
      if (!bar) {
        bar = document.createElement('div');
        bar.id = 'qbs-sandbox-coach';
        bar.className = 'qbs-sandbox-coach';
        (document.body || document.documentElement).appendChild(bar);
      }
      bar.innerHTML = '<span class="qbs-sandbox-step">' + esc(step) + '</span>' +
        '<span class="qbs-sandbox-tip">' + esc(text) + '</span>' +
        (step.indexOf('看') === 0 ? '<button class="qbs-sandbox-skip" data-act="school-sandbox-skip">跳过看阶段</button>' : '') +
        '<button class="qbs-sandbox-exit" data-act="school-sandbox-exit">✕ 退出本课</button>';
      sandbox.step = step;
      sandbox.hint = text;
      if (step.indexOf('验') === 0) clearHighlights(); else highlight(sel);
    }
    function confirmExit() {
      var bar = document.getElementById('qbs-sandbox-coach');
      if (!bar) return;
      bar.innerHTML = '<span class="qbs-sandbox-step">退出本课？</span>' +
        '<span class="qbs-sandbox-tip">退出后不保存进度，下次从「看」重来</span>' +
        '<button class="qbs-sandbox-skip" data-act="school-sandbox-exit-yes">确认退出</button>' +
        '<button class="qbs-sandbox-exit" data-act="school-sandbox-exit-no">取消</button>';
    }
    function finish() {
      if (settled) return;
      settled = true;
      var rec = store('qbs.skill_lessons', {});
      rec[heroId] = rec[heroId] || {};
      rec[heroId][skillId] = true;
      save('qbs.skill_lessons', rec);
      if (QBS.Main && QBS.Main.broadcast) QBS.Main.broadcast('已掌握【' + skillName + '】', 2200);
      clearAll();
      if (o.onExit) o.onExit();
    }
    if (o.startMatch) {
      o.startMatch({ mode: lessonMode(lesson), seed: lesson.setup.seed || 101, humanHeroId: heroId,
                     heroIds: lessonBlankIds(lesson), trial: true });
    }
    var g = QBS.Main && QBS.Main.game && QBS.Main.game();
    if (g && g.raw) {
      var cardDb = (QBS.Core && QBS.Core.Data && QBS.Core.Data.cardByKey) || {};
      var spec = (QBS.Core && QBS.Core.Data && QBS.Core.Data.skillById &&
        QBS.Core.Data.skillById[skillId]) || {};
      function buildHand(keys) {
        return (keys || []).map(function (k) {
          var d = cardDb[k];
          return d ? Object.assign({}, d, { markers: {} }) : null;
        }).filter(Boolean);
      }
      function buildEquip(equip) {
        var out = {};
        if (!equip) return out;
        ['weapon', 'armor', 'horsePlus', 'horseMinus'].forEach(function (slot) {
          var k = equip[slot];
          if (k && cardDb[k]) out[slot] = Object.assign({}, cardDb[k], { markers: {} });
        });
        return out;
      }
      function lessonPhase() {
        var setupPhase = String((lesson.setup && lesson.setup.phase) || '');
        if (['prepare', 'draw', 'judge', 'play', 'discard', 'end'].indexOf(setupPhase) >= 0) return setupPhase;
        var m = String(spec.condition || '').match(/phase==(\w+)/);
        if (m) return m[1];
        return 'play';
      }
      var me = g.raw.players[0];
      if (me) {
        me.hp = lesson.setup.hp || me.maxHp;
        me.hand = buildHand(lesson.setup.hand);
        me.markers = Object.assign({}, me.markers || {}, lesson.setup.markers || {});
        me.equip = Object.assign({}, me.equip, buildEquip(lesson.setup.equip));
        if (lesson.setup.used_skills && lesson.setup.used_skills.length) {
          g.raw.flags.everUsedSkills = g.raw.flags.everUsedSkills || {};
          g.raw.flags.everUsedSkills[0] = g.raw.flags.everUsedSkills[0] || {};
          g.raw.flags.usedSkills = g.raw.flags.usedSkills || {};
          g.raw.flags.usedSkills[0] = g.raw.flags.usedSkills[0] || {};
          lesson.setup.used_skills.forEach(function (sid) {
            g.raw.flags.everUsedSkills[0][sid] = true;
            g.raw.flags.usedSkills[0][sid] = true;
          });
        }
        if (lesson.setup.option_sets) {
          g.raw.flags.optionSets = g.raw.flags.optionSets || {};
          Object.keys(lesson.setup.option_sets).forEach(function (sid) {
            g.raw.flags.optionSets[sid] = Object.assign({}, g.raw.flags.optionSets[sid], lesson.setup.option_sets[sid]);
          });
        }
      }
      // 其他座位全部为无技能白板；每个白板给基础手牌，供群体/多目标技能有合法目标。
      for (var si = 1; si < g.raw.players.length; si++) {
        var dummy = g.raw.players[si];
        dummy.hp = dummy.maxHp || 4;
        dummy.hand = buildHand(lesson.setup.opponent_hand && lesson.setup.opponent_hand.length ? lesson.setup.opponent_hand : ['strike', 'dodge']);
        dummy.markers = Object.assign({}, dummy.markers || {}, (lesson.setup && lesson.setup.opponent_markers) || {});
      }
      // 阶段入口技能按规范停在准备/摸牌/回合开始阶段，并直接派发对应事件；其余主动技由玩家先手出牌阶段开始。
      var phase = lessonPhase();
      g.raw.current = 0;
      g.raw.phase = phase;
      g.raw.pending = null;
      if (g.raw.flags) { g.raw.flags.turnSerial = 0; g.raw.flags.turnCount = g.raw.flags.turnCount || {}; g.raw.flags.turnCount[0] = 1; }
      if (phase === 'prepare' || phase === 'draw' || phase === 'judge' || spec.trigger === 'TURN_START') {
        var timing = spec.trigger === 'TURN_START' ? 'TURN_START' : 'PHASE_START';
        if (g.api && g.api.skills && g.api.skills().dispatch) {
          g.api.skills().dispatch(g.raw, g.api, timing, { pid: 0, phase: phase });
        }
        // 阶段入口技能的询问帧已压入响应栈；按栈顶帧重建 pending，避免询问栏被空 pending 覆盖。
        if (g.raw.resp && g.raw.resp.length) {
          var top = g.raw.resp[g.raw.resp.length - 1];
          if (top.allow === 'choose') {
            g.raw.pending = { type: 'choose', pid: top.pid, prompt: top.prompt, options: top.options };
          } else if (top.allow === 'discard') {
            g.raw.pending = { type: 'discard', pid: top.pid, need: top.need, prompt: top.prompt };
          } else {
            g.raw.pending = { type: 'respond', pid: top.pid, allow: top.allow, prompt: top.prompt };
          }
        }
      } else {
        g.raw.pending = { type: 'play', pid: 0 };
      }
      QBS.UIState = QBS.UIState || {};
      QBS.UIState.activeHeroId = heroId;
      if (QBS.Render && QBS.Render.render) QBS.Render.render(g.getState(0));
    }
    function enterTry() {
      var step = lesson.coach_steps[0] || { highlight: '', message: '按提示操作' };
      coach('试 2/3', step.message, step.highlight);
      var onClick = function (e) {
        if (sandbox.step !== 'try' || !e.target || !e.target.closest) return;
        var valid = lesson.passive ? e.target.closest('.hand-card, .btn[data-act="confirm"]')
                  : e.target.closest('.skill-btn, .hand-card, .seat');
        if (!valid) return;
        clearHighlights();
        var s2 = lesson.coach_steps[1] || { message: '选择合法目标并确认' };
        coach('验 3/3', '自己做：不提示，独立完成整条链路（' + s2.message + '）', '');
        watchResult();
      };
      document.addEventListener('click', onClick);
      offs.push(function () { document.removeEventListener('click', onClick); });
    }
    function watchResult() {
      var startLog = g && g.raw && g.raw.log ? g.raw.log.length : 0;
      var poll = setInterval(function () {
        var logs = (g && g.raw && g.raw.log) || [];
        var added = logs.slice(startLog).map(function (x) { return String(x.text || ''); }).join('|');
        if (added.indexOf(skillName) >= 0 || /使用【|打出【|发动|获得/.test(added)) finish();
      }, 300);
      timers.push(poll);
      timers.push(setTimeout(function () {
        if (settled) return;
        retries++;
        if (retries >= 3) {
          clearInterval(poll);
          enterTry(); // 第 3 次失败回到「试」阶段
        }
      }, 12000));
    }
    coach('看 1/3', '自动演示【' + skillName + '】：' + lesson.teach_summary,
      lesson.coach_steps[0] && lesson.coach_steps[0].highlight);
    timers.push(setTimeout(function () { if (!settled && sandbox.step.indexOf('看') === 0) enterTry(); }, 2800));
    var onBarAct = function (e) {
      var t = e.target && e.target.closest && e.target.closest('[data-act]');
      if (!t) return;
      var act = t.getAttribute('data-act');
      if (act === 'school-sandbox-skip') {
        if (sandbox.step.indexOf('看') === 0) enterTry();
      } else if (act === 'school-sandbox-exit') {
        confirmExit();
      } else if (act === 'school-sandbox-exit-no') {
        coach(sandbox.step, sandbox.hint, lesson.coach_steps[0] && lesson.coach_steps[0].highlight);
      } else if (act === 'school-sandbox-exit-yes') {
        clearAll();
        if (o.onExit) o.onExit();
      }
    };
    document.addEventListener('click', onBarAct);
    offs.push(function () { document.removeEventListener('click', onBarAct); });
    return { clear: clearAll, finish: finish, state: sandbox, lesson: lesson };
  }

  function clearCoach() {
    var bar = document.getElementById('qbs-sandbox-coach');
    if (bar && bar.parentNode) bar.parentNode.removeChild(bar);
    Array.prototype.forEach.call(document.querySelectorAll('.is-coach-highlight'), function (n) {
      n.classList.remove('is-coach-highlight');
    });
    sandbox.active = false;
  }
  S.render = render;
  S.launchLesson = launchLesson;
  S.clearCoach = clearCoach;
  S.CHAPTERS = CHAPTERS;
  S.MISTAKES = MISTAKES;
  S.DIMENSIONS = DIMENSIONS;
  S.cardCounts = cardCounts;
  S.sandbox = sandbox;
});
