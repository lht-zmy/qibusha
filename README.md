# 七步杀

基于《七步之内》英雄 / 武器素材的三国杀式移动端单机手游。5 人身份局（主公 / 忠臣 / 2 反贼 / 内奸），AI 托管其余 4 家，全离线，Capacitor 打包 Android APK。

## 想直接玩？

- **手机先玩网页版**：把整个 `src/` 目录用任意静态服务器托管（例如 `npx serve src`），手机连同一 WiFi 打开即可。
- **装成 APK**：见 [`docs/APK构建说明.md`](docs/APK构建说明.md)——推到 GitHub 打 `v1.0.0` 标签，Actions 云端自动构建，下载 APK 安装（需允许"未知来源"）。本机无需 Java / Android SDK。

## 项目结构

```
七步杀/
├─ src/                       # 游戏前端（Capacitor webDir）
│  ├─ index.html             # 入口
│  ├─ css/                   # main.css(令牌/布局) + cards.css(卡面)
│  ├─ js/
│  │  ├─ data/               # 42英雄 / 23武器 / 160张牌堆（唯一数值源）
│  │  ├─ engine/             # core状态机 + cards结算 + skills钩子
│  │  ├─ ai/                 # aiDecide 三级难度
│  │  ├─ ui/                 # render渲染 + input触控
│  │  └─ fx/audio.js         # WebAudio 合成音效（零音频文件）
│  └─ assets/                # 42英雄立绘 + 23武器立绘
├─ design/                    # 设计文档（GDD/规则/技能改写/美术/音频/提示词）
├─ docs/                      # APK构建说明 / 版本方案 / 测试报告
├─ tests/                     # 冒烟+规则边界+数据完整性+AI安全性测试
├─ tools/                     # CONTRACT契约 + 原始数据
├─ package.json / package-lock.json
├─ capacitor.config.json
└─ .github/workflows/build-apk.yml
```

## 本地运行

```bash
npm install
npm run serve          # http://localhost:3000
```

## 测试

```bash
node tests/smoke-100.js 100        # 100局AI对战冒烟
node tests/rules-edge.js           # 规则边界（如已产出）
node tests/data-integrity.js       # 数据完整性
node tests/ai-safety.js            # AI安全性
```

## 内容来源（数据可验证）

- 英雄 42 位、武器 29 把取自定义文件 `tools/raw-*.json`，由 `miniprogram/core/game.js` 导出。
- 武器牌池筛 23 把：12 把沿用原立绘，11 把用图像生成模型补齐（画风锚点与英雄立绘统一，提示词见 `design/武器立绘提示词.md`）。
- 英雄 `intro` / `quote` / 体力等字段与原始数据逐字段一致，技能改写为三国杀式效果，逐条留痕见 `design/英雄技能改写对照.md`。
- 锦囊 / 基本牌 / 身份牌沿用三国杀军争标准，牌堆配比见 `src/js/data/cards.js` 的 `DECK_RECIPE`（可重算）。

## 关键约定

- 势力 = 赛季（S4 留空不做）：s1 狂野西部 / s2 丛林秘宝 / s3 宗教与魔法 / s5 终极逆转 / s6 未来狂想曲 / s7 海上战争。
- 引擎层零 DOM、零音频依赖，通过 `on(event,cb)` 广播；`game.getState()` 是唯一状态读取入口（`g.gameOver` 这类直接读法会拿到 undefined）。
- 30 轮硬上限 + 虚拟循环牌堆保证任何对局必然终止。
- 跨成员数据契约见 `tools/CONTRACT.md`；改动数据前先读它。

## 版本

1.0.0 · 首个可玩版本（5人身份局 + 42英雄 + 23武器 + AI + APK 云构建）。
