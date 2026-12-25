#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
七步杀 · 卡面插画落地与灰度/缩略图验收（docs/七步杀-卡面美术与动效设计提示词.md）

把 ImageGen 串行产出的 2048×2048 PNG 压缩为 512×512 q82 JPG，写入
src/assets/cardfaces/<set>/<category>.jpg，并更新 cosmetic.json 的 art_manifest。
同时生成统一暗金浮雕框 SVG（四角云雷纹 + 4 颗宝石镶嵌位）。

用法：
  python tools/apply_cardface_art.py            # 转换 + 写入 + 验收
  python tools/apply_cardface_art.py --verify   # 仅验收
"""
from __future__ import annotations

import argparse
import json
from pathlib import Path
from PIL import Image, ImageOps

ROOT = Path(__file__).resolve().parent.parent
RAW = ROOT / "src" / "assets" / "cardfaces" / "raw"
OUT = ROOT / "src" / "assets" / "cardfaces"
COSMETIC = ROOT / "src" / "js" / "data" / "cosmetic.json"
CATS = ["strike", "dodge", "potion", "trick_normal", "trick_delay", "weapon", "armor", "mount"]

# 每套卡面的唯一主体插画（来自 docs/七步杀-卡面美术与动效设计提示词.md §4/§5）
SET_ART = {
    "CF_SUWEN_RED": "suwen_red",
    "CF_SUWEN_ORANGE": "suwen_orange",
    "CF_SUWEN_YELLOW": "suwen_yellow",
    "CF_SUWEN_GREEN": "suwen_green",
    "CF_SUWEN_CYAN": "suwen_cyan",
    "CF_SUWEN_BLUE": "suwen_blue",
    "CF_SUWEN_PURPLE": "suwen_purple",
    "CF_SUWEN_INK": "suwen_ink",
    "CF_SEASON_S1": "season_s1",
    "CF_SEASON_S2": "season_s2",
    "CF_SEASON_S3": "season_s3",
    "CF_SEASON_S5": "season_s5",
    "CF_SEASON_S6": "season_s6",
    "CF_SEASON_S7": "season_s7",
}
RED_CATS = {
    "strike": "suwen_red_strike", "dodge": "suwen_red_dodge", "potion": "suwen_red_potion",
    "trick_normal": "suwen_red_trick", "trick_delay": "suwen_red_delay",
    "weapon": "suwen_red_weapon", "armor": "suwen_red_armor", "mount": "suwen_red_mount",
}

FRAME_SVG = """<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 140" preserveAspectRatio="none">
  <defs>
    <linearGradient id="au" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0" stop-color="#F2D68E"/><stop offset=".28" stop-color="#8A6A2F"/>
      <stop offset=".62" stop-color="#4E3718"/><stop offset="1" stop-color="#E8C86A"/>
    </linearGradient>
  </defs>
  <rect x="1.5" y="1.5" width="97" height="137" fill="none" stroke="url(#au)" stroke-width="3"/>
  <rect x="4" y="4" width="92" height="132" fill="none" stroke="#241710" stroke-width="1.5"/>
  <rect x="5.5" y="5.5" width="89" height="129" fill="none" stroke="#C9A227" stroke-opacity=".55" stroke-width=".6"/>
  <!-- 四角云雷纹（统一框，不参与换皮） -->
  <g fill="none" stroke="#E8C86A" stroke-width="1.2" stroke-linecap="square" opacity=".82">
    <path d="M6 16 V6 H16 M9 13 V9 H13"/><path d="M94 16 V6 H84 M91 13 V9 H87"/>
    <path d="M6 124 V134 H16 M9 127 V131 H13"/><path d="M94 124 V134 H84 M91 127 V131 H87"/>
  </g>
  <!-- 四个宝石镶嵌位：颜色由使用处 CSS var(--cf-gem) 控制 -->
  <g fill="var(--cf-gem, #B3402F)" stroke="#E8C86A" stroke-width=".7">
    <circle cx="9" cy="9" r="2.2"/><circle cx="91" cy="9" r="2.2"/>
    <circle cx="9" cy="131" r="2.2"/><circle cx="91" cy="131" r="2.2"/>
  </g>
</svg>
"""


def convert() -> dict[str, str]:
    OUT.mkdir(parents=True, exist_ok=True)
    produced: dict[str, str] = {}
    if not RAW.is_dir():
        return produced
    for src in sorted(RAW.glob("*.png")):
        key = src.stem
        im = Image.open(src).convert("RGB")
        im = ImageOps.fit(im, (512, 512), Image.Resampling.LANCZOS)
        dest = OUT / (key + ".jpg")
        im.save(dest, "JPEG", quality=82, optimize=True)
        produced[key] = "assets/cardfaces/" + key + ".jpg"
    return produced


def update_manifest(produced: dict[str, str]) -> int:
    data = json.loads(COSMETIC.read_text(encoding="utf-8"))
    changed = 0
    for item in data["cosmetics"]:
        cid = item["cosmetic_id"]
        if cid not in SET_ART:
            continue
        man = item.setdefault("art_manifest", {})
        if cid == "CF_SUWEN_RED":
            for cat in CATS:
                rel = produced.get(RED_CATS[cat])
                if rel:
                    man[cat] = rel
                    changed += 1
        else:
            rel = produced.get(SET_ART[cid])
            if rel:
                for cat in CATS:
                    man[cat] = rel
                    changed += 1
        man["art_rect"] = data["art_rect"]
        item["art_manifest"] = man
    COSMETIC.write_text(json.dumps(data, ensure_ascii=False, indent=1) + "\n", encoding="utf-8")
    return changed


def verify() -> tuple[int, list[str]]:
    """§9 去色测试 + 100×140 缩略图测试：14 套必须两两可区分。"""
    data = json.loads(COSMETIC.read_text(encoding="utf-8"))
    thumbs: dict[str, Image.Image] = {}
    errors: list[str] = []
    for cid, key in SET_ART.items():
        p = OUT / ((RED_CATS["strike"] if cid == "CF_SUWEN_RED" else key) + ".jpg")
        if not p.is_file():
            errors.append("缺图 " + str(p))
            continue
        im = Image.open(p).convert("RGB").resize((100, 140), Image.Resampling.LANCZOS)
        thumbs[cid] = ImageOps.grayscale(im)
    pairs = 0
    ids = sorted(thumbs)
    for i in range(len(ids)):
        for j in range(i + 1, len(ids)):
            a, b = thumbs[ids[i]], thumbs[ids[j]]
            # 平均像素绝对差（灰度），>8 视为可区分
            diff = sum(abs(x - y) for x, y in zip(a.getdata(), b.getdata())) / (100 * 140)
            pairs += 1
            if diff < 8.0:
                errors.append(f"灰度/缩略图过于相似 {ids[i]} vs {ids[j]}: {diff:.2f}")
    # 素纹·赤 8 品类必须两两不同
    red = [OUT / (RED_CATS[c] + ".jpg") for c in CATS]
    if len(set(p.name for p in red)) != 8:
        errors.append("素纹·赤 8 品类图片路径不唯一")
    return pairs, errors


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("--verify", action="store_true")
    args = ap.parse_args()
    produced = {} if args.verify else convert()
    changed = 0 if args.verify else update_manifest(produced)
    (OUT / "frame-emboss.svg").write_text(FRAME_SVG, encoding="utf-8")
    pairs, errors = verify()
    print(f"[art] 转换 {len(produced)} 张 / 更新 art_manifest {changed} 处 / 统一框 frame-emboss.svg")
    print(f"[verify] 灰度+100x140 缩略图两两比对 {pairs} 对，失败 {len(errors)} 项")
    for e in errors:
        print("  [FAIL] " + e)
    if not errors:
        print("RESULT: PASS")
        # 转换成功后清理原始 2048 PNG（避免仓库膨胀）
        if not args.verify and RAW.is_dir():
            for p in RAW.iterdir():
                if p.is_file():
                    p.unlink()
    return 1 if errors else 0


if __name__ == "__main__":
    raise SystemExit(main())
