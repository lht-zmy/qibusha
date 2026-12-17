# 七步杀 · 跨成员数据契约 v1.0

> 编排者制定，全体成员必须遵守。文件归属见第 7 节，禁止跨界写他人的文件。
> 原始数据：`tools/raw-heroes.json`（42）、`tools/raw-weapons.json`（29）。

## 0. 产品口径（不可改）
- 移动端单机手游，Capacitor 打包 APK，5 人身份局 + AI 托管 4 家。
- 身份牌 / 基本牌 / 锦囊牌沿用三国杀；英雄牌 / 武器牌取自《七步之内》素材。
- 势力 = 赛季：s1 狂野西部 / s2 丛林秘宝 / s3 宗教与魔法 / s5 终极逆转 / s6 未来狂想曲 / s7 海上战争（S4 留空，不做）。
- 全离线，无后端，无账号。

## 1. 英雄牌 HeroCard
```
{ id, season, faction, title, name, hp, skills:[{id,name,text,trigger,effect}], intro, quote, art }
```
- `id` 沿用原始（如 `s2_builder`）；`faction` 取第 0 节势力中文名。
- `hp` 沿用原始体力（3/4）。
- `skills`：每个英雄 1–3 个，把原始走格子技能**改写为三国杀式技能**（时机 + 条件 + 效果），
  保留英雄主题与人名，不照搬战棋术语（换弹/开火/掩体/数字格须转成判定/出牌/装备/距离等）。
  `trigger` 枚举：gameStart / turnStart / drawPhase / playPhase / discardPhase / damaged / dealingDamage / dying / endOfTurn / passive。
  `effect` 用简短可执行的动词短语（如 "目标横置"、"摸一张牌"、"回复1点体力"）。
- `art`：`assets/heroes/<id>.jpg`（已复制到位，42 张齐全）。
- `intro` / `quote` 直接沿用原始字段，不得编造。

## 2. 武器牌 WeaponCard（23 把）
```
{ id, name, range, effect, desc, art, season }
```
- `range` 沿用原始（攻击范围 2–6）。`effect` = 三国杀式装备效果（改写原始 desc 的战棋描述）。
- `desc` 沿用原始武器背景 quote（不得编造）。
- `art`：`assets/weapons/<file>.jpg`；无图者 `assets/weapons/gen_<id>.jpg`（待生成）。

武器牌池 23 把（12 有立绘 + 11 生成）：
- 有立绘(12)：crossbow, shotgun, weirdgun, holycross, staff6, wand, timedbomb, bloodeagle, wander, trident, musket, torpedo
- 待生成(11)：revolver, winchester, sniper, gatling, blowdart, holybell, flaregun, laserbore, railgun, plasmacutter, harpoon

## 3. 基本牌 / 锦囊牌 / 身份牌（沿用三国杀，不改写规则文本）
- 基本牌：杀、闪、桃、酒。
- 锦囊：顺手牵羊、过河拆桥、无中生有、决斗、南蛮入侵、万箭齐发、桃园结义、五谷丰登、借刀杀人、无懈可击、乐不思蜀（判定）、兵粮寸断（判定）。
- 身份：主公、忠臣、反贼、内奸。5 人局 = 1 主 + 1 忠 + 2 反 + 1 内。
- 牌堆数量用标准三国杀军争配比写入 `src/js/data/cards.js`。

## 4. 对局状态机（引擎层）
阶段枚举：`prepare → judge → draw → play → discard → end`；每回合循环。
玩家槽位：0 主公 / 1 忠臣 / 2 反贼 / 3 反贼 / 4 内奸（座次固定，身份开局暗置）。
胜负：主公死 → 反胜（内奸单活则内胜）；反贼全死 → 主忠胜；内奸最后单挑主公并杀死 → 内胜。
引擎必须暴露：`newGame(opts)`、`step(action)`、`legalActions(pid)`、`getState(pid)`、`on(event,cb)`。
AI 接口：`aiDecide(state, pid, level) -> action`，三级难度。

## 5. 事件 / 音效契约（audio 与 engine 对接）
事件名：`draw / playCard / kill / dodge / damage / peach / trick / equip / judge / win / lose / turnStart / skill`。
`src/js/fx/audio.js` 导出 `sfx(kind)` 与 `bgm(kind)`，引擎触发事件时 UI 层调用，engine 本身不 import audio。

## 6. 视觉令牌（art 与 engineering 对接）
主色按势力区分，暗色底 + 金色描边卡牌风。art 成员在 `design/美术规格.md` 给出 CSS 变量清单
（`--faction-s1` ... `--faction-s7`、`--card-bg`、`--gold`、`--hp-red` 等）与卡牌尺寸（竖版 3:4.2）。
engineering 用这些变量写 `src/css/cards.css`，不自行发明配色。

## 7. 文件归属（禁止跨界写）
| 成员 | 独占写入路径 |
|---|---|
| design-strategist | `design/GDD.md`、`design/规则-5人身份局.md`、`design/英雄技能改写对照.md`、`src/js/data/heroes.js`、`src/js/data/weapons.js`、`src/js/data/cards.js` |
| art-director | `design/美术规格.md`、`design/武器立绘提示词.md` |
| audio-director | `src/js/fx/audio.js`、`design/音频设计.md` |
| release-ops-lead | `package.json`、`capacitor.config.json`、`.github/workflows/build-apk.yml`、`docs/APK构建说明.md`、`docs/版本方案.md` |
| engineering-lead | `src/index.html`、`src/css/*`、`src/js/engine/*`、`src/js/ai/*`、`src/js/ui/*`、`src/js/main.js` |
| quality-lead | `tests/*`、`docs/测试报告.md` |
| 编排者(team-lead) | `tools/*`、`tools/CONTRACT.md`、汇编与验收 |

## 8. 交付门禁
- 设计：42 英雄技能 100% 改写、规则闭环（无未定义分支）、牌堆可重算。
- 工程：5 人身份局可从开局跑到分出胜负；AI 不卡死；手机触控目标选取可用。
- 美术：11 把武器提示词画风锚点统一。
- 构建：GitHub Actions workflow 产出可安装 APK（签名用 debug keystore 或 CI 生成）。
- 测试：规则闭环测试 + 100 局 AI 对局无异常。
