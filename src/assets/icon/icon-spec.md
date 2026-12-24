# 七步杀 · 应用图标规格说明（QBS-ICON-01）

## 视觉锚点与设计方案
对齐 `docs/final-qa-menu-1600x900.png` 与 `src/assets/table/table-bg.jpg` 的实拍调性：
深棕雕花木底（取自真实桌面木纹并压暗、加暗角）+ 做旧铜双线回纹外框与铜铆钉 + 中央朱红印章，白文大字「杀」（米黄宣纸色）。无霓虹、无扁平色块、无乱码文字。

## 产出文件与尺寸

| 文件 | 尺寸 | 模式 | 用途 |
|---|---|---|---|
| `icon-master-1024.png` | 1024 × 1024 | RGBA | 圆角方形主图标，四周含 2.7% 安全边距，透明圆角；供前景/旧版图标裁切 |
| `ic_launcher_foreground-1080.png` | 1080 × 1080 | RGBA | Android 自适应图标前景（圆形朱红印章「杀」+ 铜环），四周透明 |
| `ic_launcher_background-1080.png` | 1080 × 1080 | RGB | Android 自适应图标背景（纯木纹/深棕，无文字，铺满无透明） |
| `ic_launcher-512.png` | 512 × 512 | RGBA（全不透明） | 传统方形图标母版，供 mipmap 各密度缩放 |
| `icon-preview.png` | 800 × 300 | RGB | 192 / 96 / 48 px 深浅桌面验收预览 |

## 色值
- 深棕木底：`#3A2416`（高光 `#70472B`，暗角 `#1C110B`）
- 做旧铜：`#C9A063`（亮 `#EBCA8F`，暗 `#74532D`）
- 米黄宣纸 / 字色：`#F8EBCD`（内衬 `#EEDCB6`）
- 朱红印章：`#C43124` → `#841812` 渐变

## 字体与安全区
- 字体：`C:/Windows/Fonts/msyhbd.ttc`（Microsoft YaHei Bold，index 0），仅渲染单个汉字「杀」，程序化绘制，零乱码风险。
- 自适应图标安全区：前景全部图形（含阴影）严格位于中心半径 327.5px（直径 655px）圆内，满足 Android 66/108 = 660px 安全圆；背景铺满 1080×1080。
- 48×48dp 可读性：「杀」字视觉高度约占 48px 图标的 18px，朱红底与米黄字对比明确（中心区域亮度 40–249）。

## Android 资源映射（Capacitor `android/app/src/main/res/`）
```
mipmap-mdpi/ic_launcher.png      <- ic_launcher-512.png 缩至 48x48
mipmap-hdpi/ic_launcher.png      <- 72x72
mipmap-xhdpi/ic_launcher.png     <- 96x96
mipmap-xxhdpi/ic_launcher.png    <- 144x144
mipmap-xxxhdpi/ic_launcher.png   <- 192x192
mipmap-anydpi-v26/ic_launcher.xml / ic_launcher_round.xml:
  <adaptive-icon>
    <background android:drawable="@mipmap/ic_launcher_background"/>
    <foreground android:drawable="@mipmap/ic_launcher_foreground"/>
  </adaptive-icon>
drawable/ic_launcher_background.png <- ic_launcher_background-1080.png
drawable/ic_launcher_foreground.png <- ic_launcher_foreground-1080.png
```
（自适应前景/背景也可放入 `mipmap-anydpi-v26/` 对应密度目录；Capacitor 默认 `ic_launcher.xml` 引用 `@mipmap/ic_launcher_background` 与 `@mipmap/ic_launcher_foreground`，按实际生成模板放置即可。）

## 复现脚本
`tools/gen_icon.py`（Python 3 + Pillow + NumPy），2048 超采样后 Lanczos 降采样，可重复生成以上全部 PNG。
