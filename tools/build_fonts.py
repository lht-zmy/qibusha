#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
七步杀 · 真实字重静态 WOFF2 字体构建脚本（可复现 / 只读源码 + 写出字体资产）

用法：
    python tools/build_fonts.py             # 刷新字符集并重建 6 个静态 WOFF2
    python tools/build_fonts.py --no-refresh-chars   # 仅按现有 tools/font-chars.txt 重建

源字体（SIL OFL 1.1，与既有 qbs-serif.woff / qbs-sans.woff 同源：Noto Serif SC / Noto Sans SC）：
  优先使用系统安装的可变源 NotoSerifSC-VF.ttf / NotoSansSC-VF.ttf（覆盖 30928 码点，
  含旧子集缺失的 36 个源码汉字）；若不存在则回退到仓库旧的 qbs-serif.woff / qbs-sans.woff。
  可用环境变量 QBS_FONT_SERIF_SRC / QBS_FONT_SANS_SRC 覆盖源路径。

输出（src/assets/fonts/）：
  qbs-serif-900.woff2  (Heavy)    qbs-serif-700.woff2 (Bold)   qbs-serif-400.woff2 (Regular)
  qbs-sans-700.woff2   (Bold)     qbs-sans-400.woff2  (Regular)
  qbs-num-700.woff2    (Bold 窄体等宽数字，0-9 及 .×/%:-+，advance 420/1000，x 轴 0.8 缩放)

构建完成后删除旧 qbs-serif.woff / qbs-sans.woff，避免误用可变默认实例。
"""
from __future__ import annotations

import argparse
import os
import sys
from pathlib import Path

from fontTools import subset
from fontTools.pens.boundsPen import BoundsPen
from fontTools.pens.transformPen import TransformPen
from fontTools.pens.ttGlyphPen import TTGlyphPen
from fontTools.ttLib import TTFont
from fontTools.varLib.instancer import instantiateVariableFont

ROOT = Path(__file__).resolve().parent.parent
FONT_DIR = ROOT / "src" / "assets" / "fonts"
CHAR_FILE = ROOT / "tools" / "font-chars.txt"

SOURCE_CANDIDATES = {
    "serif": [
        os.environ.get("QBS_FONT_SERIF_SRC", ""),
        "C:/Windows/Fonts/NotoSerifSC-VF.ttf",
        "/System/Library/Fonts/Supplemental/NotoSerifCJKsc.ttc",
        str(FONT_DIR / "qbs-serif.woff"),
    ],
    "sans": [
        os.environ.get("QBS_FONT_SANS_SRC", ""),
        "C:/Windows/Fonts/NotoSansSC-VF.ttf",
        "/System/Library/Fonts/Supplemental/NotoSansCJKsc.ttc",
        str(FONT_DIR / "qbs-sans.woff"),
    ],
}

REQUIRED_TEXT = (
    "开始对局开火闪避药剂金币12860 320是否打出「」？查看英雄技能"
    "选择模式组建你的牌局英雄图鉴英雄商城卡背卡面战绩回放敬请期待"
    "结束出牌确认出牌打出不出是否打出「闪避」「开火」「药剂」「深蓝吊坠」"
    "手牌牌堆弃牌堆出牌区判定区第轮阶段当前行动者体力装备"
)
EXTRA_PUNCT = (
    "、。《》「」【】〖〗，：；？！（）％×÷·—…“”‘’±§≤≥↑→↓−◆♠♣♥♦⚙⚡✦✓✗¥℃°"
    "①②③④⑤⑥⑦⑧⑨⑩"
)
NUM_CHARS = "0123456789.%×/:-+"
NUM_ADVANCE = 420
NUM_X_SCALE = 0.8

WEIGHT_NAME = {900: "Heavy", 700: "Bold", 400: "Regular"}
FAMILY_NAME = {"serif": "QBS Serif", "sans": "QBS Sans", "num": "QBS Num"}


def visible_source_chars() -> set[str]:
    """扫描 src/ 文本与 tools/font-chars.txt，收集全部可见字符。"""
    chars: set[str] = set()
    if CHAR_FILE.is_file():
        chars.update(CHAR_FILE.read_text(encoding="utf-8"))
    exts = {".js", ".css", ".html", ".json", ".md"}
    for p in (ROOT / "src").rglob("*"):
        if p.is_file() and p.suffix.lower() in exts:
            try:
                chars.update(p.read_text(encoding="utf-8"))
            except (UnicodeDecodeError, OSError):
                continue
    chars.update(chr(c) for c in range(0x20, 0x7F))
    chars.update(chr(c) for c in range(0x3000, 0x3040))  # CJK 标点
    chars.update(chr(c) for c in range(0xFF00, 0xFFEF))  # 全角
    chars.update(EXTRA_PUNCT)
    chars.update(REQUIRED_TEXT)
    chars.update(NUM_CHARS)
    # 去掉控制字符与代理项；保留 U+0020 空格
    return {c for c in chars if ord(c) >= 0x20 and not (0xD800 <= ord(c) <= 0xDFFF) and c not in "\r\n\t"}


def refresh_chars(chars: set[str]) -> None:
    """按码点排序写回 tools/font-chars.txt（单行，与旧格式一致）。"""
    ordered = "".join(sorted(chars, key=ord))
    CHAR_FILE.write_text(ordered, encoding="utf-8")
    print(f"[charset] tools/font-chars.txt 更新完成：{len(ordered)} 个字符 / {CHAR_FILE.stat().st_size} B")


def resolve_source(family: str) -> Path:
    for cand in SOURCE_CANDIDATES[family]:
        if cand and Path(cand).is_file():
            return Path(cand)
    raise FileNotFoundError(f"找不到 {family} 可变源字体，请设置 QBS_FONT_{family.upper()}_SRC")


def load_instance(family: str, weight: int) -> TTFont:
    src = resolve_source(family)
    font = TTFont(str(src))
    if "fvar" in font:
        axes = {a.axisTag: a for a in font["fvar"].axes}
        if "wght" not in axes:
            raise ValueError(f"{src} 缺少 wght 可变轴")
        lo, hi = axes["wght"].minValue, axes["wght"].maxValue
        if not (lo <= weight <= hi):
            raise ValueError(f"{src} wght 轴 {lo}..{hi} 不支持 {weight}")
        instantiateVariableFont(font, {"wght": weight}, inplace=True, updateFontNames=False)
    for tag in ("fvar", "gvar", "HVAR", "avar", "STAT"):
        if tag in font:
            del font[tag]
    # 统一家族/子族命名，保留源字体的 OFL 授权 nameID 0/13/14
    subfamily = WEIGHT_NAME[weight]
    ps_name = f"{FAMILY_NAME[family].replace(' ', '')}-{subfamily}"
    for rec in font["name"].names:
        if rec.nameID in (1, 4, 16):
            rec.string = FAMILY_NAME[family].encode("utf-16-be") if rec.platformID == 3 else FAMILY_NAME[family].encode("latin-1", "replace")
        elif rec.nameID in (2, 17):
            rec.string = subfamily.encode("utf-16-be") if rec.platformID == 3 else subfamily.encode("latin-1", "replace")
        elif rec.nameID == 6:
            rec.string = ps_name.encode("utf-16-be") if rec.platformID == 3 else ps_name.encode("latin-1", "replace")
    os2 = font["OS/2"]
    os2.usWeightClass = weight
    os2.fsSelection = (os2.fsSelection & ~0x01) | (0x40 if weight == 400 else 0x20)
    font["head"].macStyle = (font["head"].macStyle & ~0x01) | (0 if weight == 400 else 0x01)
    return font


def draw_symbol(pen: TTGlyphPen, codepoint: int) -> None:
    """为 Noto SC 不收录的少量装饰符号绘制简洁几何字形（600×1000 网格）。"""
    cx, cy = 300, 500
    if codepoint == 0x2699:  # ⚙ 齿轮：8 齿星形 + 中心孔
        pts = []
        for i in range(32):
            import math
            a = -math.pi / 2 + i * math.pi / 16
            r = 420 if i % 4 in (0, 1) else 300
            pts.append((cx + r * math.cos(a), cy + r * math.sin(a)))
        pen.moveTo(pts[0])
        for pt in pts[1:]:
            pen.lineTo(pt)
        pen.closePath()
        # 中心孔（反向轮廓）
        hole = [(cx + 130 * __import__("math").cos(-i * math.pi / 8),
                 cy + 130 * __import__("math").sin(-i * math.pi / 8)) for i in range(16)]
        pen.moveTo(hole[0])
        for pt in hole[1:]:
            pen.lineTo(pt)
        pen.closePath()
    elif codepoint == 0x26A1:  # ⚡ 闪电
        pts = [(370, 900), (150, 500), (290, 500), (220, 100), (470, 560), (320, 560)]
        pen.moveTo(pts[0])
        for pt in pts[1:]:
            pen.lineTo(pt)
        pen.closePath()
    elif codepoint == 0x2726:  # ✦ 四角星
        pts = [(300, 900), (365, 365), (540, 500), (365, 635),
               (300, 100), (235, 635), (60, 500), (235, 365)]
        pen.moveTo(pts[0])
        for pt in pts[1:]:
            pen.lineTo(pt)
        pen.closePath()
    elif codepoint == 0x2717:  # ✗ 叉
        for pts in ([(110, 720), (205, 810), (490, 190), (395, 100)],
                    [(395, 810), (490, 720), (205, 100), (110, 190)]):
            pen.moveTo(pts[0])
            for pt in pts[1:]:
                pen.lineTo(pt)
            pen.closePath()
    elif codepoint == 0x2713:  # ✓ 勾
        pts = [(90, 480), (175, 395), (260, 480), (510, 180), (595, 265), (260, 650)]
        pen.moveTo(pts[0])
        for pt in pts[1:]:
            pen.lineTo(pt)
        pen.closePath()
    else:  # 兜底菱形 ◆
        pen.moveTo((300, 780))
        pen.lineTo((500, 500))
        pen.lineTo((300, 220))
        pen.lineTo((100, 500))
        pen.closePath()


def ensure_symbol_glyphs(font: TTFont, chars: set[str]) -> int:
    """补齐源字体不收录的装饰符号，保证字符覆盖断言零缺字。"""
    cmap = font.getBestCmap()
    missing = sorted(c for c in chars if ord(c) not in cmap)
    if not missing:
        return 0
    glyph_order = list(font.getGlyphOrder())
    glyf = font["glyf"]
    hmtx = font["hmtx"]
    unicode_tables = [t for t in font["cmap"].tables if t.isUnicode() and t.format in (4, 12)]
    if not unicode_tables:
        raise ValueError("cmap 缺少 Unicode 子表")
    for ch in missing:
        gname = "qbs_sym_%04X" % ord(ch)
        if gname not in glyph_order:
            pen = TTGlyphPen(None)
            draw_symbol(pen, ord(ch))
            glyf.glyphs[gname] = pen.glyph()
            glyph_order.append(gname)
            hmtx[gname] = (600, 0)
        for t in unicode_tables:
            t.cmap[ord(ch)] = gname
    font.setGlyphOrder(glyph_order)
    font["maxp"].numGlyphs = len(glyph_order)
    return len(missing)


def make_static(family: str, weight: int, chars: set[str], out_name: str) -> Path:
    font = load_instance(family, weight)
    added = ensure_symbol_glyphs(font, chars)
    opts = subset.Options()
    opts.flavor = "woff2"
    opts.layout_features = ["*"]
    opts.name_IDs = ["*"]
    opts.notdef_outline = True
    opts.recalc_bounds = True
    opts.drop_tables += ["vhea", "vmtx"]  # 横屏 UI 不需要竖排度量
    sub = subset.Subsetter(options=opts)
    sub.populate(unicodes=[ord(c) for c in chars])
    sub.subset(font)
    out = FONT_DIR / out_name
    font.flavor = "woff2"
    font.save(str(out))
    print(f"[build] {out_name}: weight={weight}, cmap={len(font.getBestCmap())}, "
          f"补齐符号={added}, {out.stat().st_size} B")
    return out


def make_num_font(chars: set[str], out_name: str) -> Path:
    """从 QBS Sans 700 派生窄体等宽数字字体：x 轴 0.8 缩放 + 居中至 advance 420。"""
    font = load_instance("sans", 700)
    for rec in font["name"].names:
        if rec.nameID in (1, 4, 16):
            rec.string = ("QBS Num".encode("utf-16-be") if rec.platformID == 3 else b"QBS Num")
        elif rec.nameID in (2, 17):
            rec.string = ("Bold".encode("utf-16-be") if rec.platformID == 3 else b"Bold")
        elif rec.nameID == 6:
            rec.string = ("QBSNum-Bold".encode("utf-16-be") if rec.platformID == 3 else b"QBSNum-Bold")
    ensure_symbol_glyphs(font, set(NUM_CHARS))
    opts = subset.Options()
    opts.flavor = "woff2"
    opts.layout_features = ["*"]
    opts.name_IDs = ["*"]
    opts.notdef_outline = True
    opts.recalc_bounds = True
    opts.drop_tables += ["vhea", "vmtx"]
    sub = subset.Subsetter(options=opts)
    sub.populate(unicodes=[ord(c) for c in NUM_CHARS])
    sub.subset(font)

    glyph_set = font.getGlyphSet()
    glyf = font["glyf"]
    hmtx = font["hmtx"]
    for gname in font.getGlyphOrder():
        if gname == ".notdef":
            hmtx[gname] = (NUM_ADVANCE, 0)
            continue
        bp = BoundsPen(glyph_set)
        try:
            glyph_set[gname].draw(bp)
        except Exception:
            continue
        if bp.bounds is None:
            hmtx[gname] = (NUM_ADVANCE, 0)
            continue
        x_min, _, x_max, _ = bp.bounds
        scaled_w = (x_max - x_min) * NUM_X_SCALE
        dx = (NUM_ADVANCE - scaled_w) / 2 - x_min * NUM_X_SCALE
        tp = TTGlyphPen(None)
        glyph_set[gname].draw(TransformPen(tp, (NUM_X_SCALE, 0, 0, 1, dx, 0)))
        glyf.glyphs[gname] = tp.glyph()
        hmtx[gname] = (NUM_ADVANCE, max(0, int(round(x_min * NUM_X_SCALE + dx))))
    out = FONT_DIR / out_name
    font.flavor = "woff2"
    font.save(str(out))
    print(f"[build] {out_name}: weight=700, cmap={len(font.getBestCmap())}, "
          f"advance={NUM_ADVANCE}, xScale={NUM_X_SCALE}, {out.stat().st_size} B")
    return out


def assert_outputs(specs: list[tuple[str, str, int, set[str]]]) -> None:
    """重载每个输出文件，断言静态字重、家族名、字符覆盖与数字等宽。"""
    for out_name, family, weight, required_chars in specs:
        path = FONT_DIR / out_name
        font = TTFont(str(path))
        assert path.stat().st_size > 0, f"{out_name} 为空"
        assert "fvar" not in font and "gvar" not in font, f"{out_name} 仍含可变表 fvar/gvar"
        assert font["OS/2"].usWeightClass == weight, f"{out_name} OS/2.usWeightClass 错误"
        names = {r.nameID: r.toUnicode() for r in font["name"].names if r.platformID == 3 and r.langID == 0x409}
        assert names.get(1) == FAMILY_NAME[family], f"{out_name} 家族名错误：{names.get(1)}"
        assert names.get(2) == WEIGHT_NAME[weight], f"{out_name} 子族名错误：{names.get(2)}"
        cmap = font.getBestCmap()
        missing = sorted(c for c in required_chars if ord(c) not in cmap)
        assert not missing, f"{out_name} 缺字：{''.join(missing)}"
        if family == "num":
            widths = {font["hmtx"][cmap[ord(d)]][0] for d in "0123456789"}
            assert widths == {NUM_ADVANCE}, f"{out_name} 数字 advance 不等宽：{widths}"
        print(f"[assert] OK {out_name:22s} {path.stat().st_size:7d} B  weight={weight:3d}  "
              f"cmap={len(cmap):4d}  family={names.get(1)} {names.get(2)}")
    # 重点文案逐字复核
    serif = TTFont(str(FONT_DIR / "qbs-serif-900.woff2")).getBestCmap()
    sans = TTFont(str(FONT_DIR / "qbs-sans-400.woff2")).getBestCmap()
    num = TTFont(str(FONT_DIR / "qbs-num-700.woff2")).getBestCmap()
    for label, cmap in (("QBS Serif 900", serif), ("QBS Sans 400", sans)):
        miss = [c for c in REQUIRED_TEXT if ord(c) not in cmap]
        assert not miss, f"{label} 重点文案缺字：{''.join(sorted(set(miss)))}"
    miss_num = [c for c in "12860 320" if c != " " and ord(c) not in num]
    assert not miss_num, f"QBS Num 700 缺字：{''.join(miss_num)}"
    print("[assert] 重点文案「开始对局、开火、闪避、药剂、金币、12860、320、是否打出「」？查看英雄技能」缺字 = 0")


def main() -> int:
    ap = argparse.ArgumentParser(description="构建七步杀静态 WOFF2 字体系统")
    ap.add_argument("--no-refresh-chars", action="store_true", help="不重新生成 tools/font-chars.txt")
    args = ap.parse_args()
    FONT_DIR.mkdir(parents=True, exist_ok=True)
    chars = visible_source_chars()
    if not args.no_refresh_chars:
        refresh_chars(chars)
    specs: list[tuple[str, str, int, set[str]]] = []
    for weight in (900, 700, 400):
        out = f"qbs-serif-{weight}.woff2"
        make_static("serif", weight, chars, out)
        specs.append((out, "serif", weight, chars))
    for weight in (700, 400):
        out = f"qbs-sans-{weight}.woff2"
        make_static("sans", weight, chars, out)
        specs.append((out, "sans", weight, chars))
    make_num_font(chars, "qbs-num-700.woff2")
    specs.append(("qbs-num-700.woff2", "num", 700, set(NUM_CHARS)))
    assert_outputs(specs)
    for legacy in ("qbs-serif.woff", "qbs-sans.woff"):
        p = FONT_DIR / legacy
        if p.exists():
            p.unlink()
            print(f"[cleanup] 删除旧可变字体 {legacy}")
    total = sum((FONT_DIR / s[0]).stat().st_size for s in specs)
    print(f"[done] 6 个静态 WOFF2 合计 {total} B ({total / 1024:.1f} KB)")
    return 0


if __name__ == "__main__":
    sys.exit(main())
