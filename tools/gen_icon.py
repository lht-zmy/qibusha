#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""Procedural game icon generator for 七步杀 (Capacitor / Android).

Produces master, adaptive foreground/background, legacy mipmap source and
an 800x300 visual-acceptance preview. No ImageGen, no external fonts beyond
Windows system fonts; Chinese glyph rendered with Microsoft YaHei Bold.
"""
from __future__ import annotations

import math
from pathlib import Path

import numpy as np
from PIL import Image, ImageDraw, ImageFilter, ImageFont

ROOT = Path(__file__).resolve().parent.parent
ICON_DIR = ROOT / "src" / "assets" / "icon"
TABLE_BG = ROOT / "src" / "assets" / "table" / "table-bg.jpg"
FONT_BOLD = Path("C:/Windows/Fonts/msyhbd.ttc")
FONT_REG = Path("C:/Windows/Fonts/msyh.ttc")

# Palette aligned with docs/final-qa-menu-1600x900.png & src/assets/table/table-bg.jpg
WOOD_BASE = np.array([58, 36, 22], dtype=np.float32)       # #3A2416
WOOD_HI = np.array([112, 71, 43], dtype=np.float32)        # #70472B
WOOD_LO = np.array([28, 17, 11], dtype=np.float32)         # #1C110B
COPPER = (201, 160, 99)                                    # #C9A063
COPPER_LIGHT = (235, 202, 143)                             # #EBCA8F
COPPER_DARK = (116, 83, 45)                                # #74532D
IVORY = (248, 235, 205)                                    # #F8EBCD
IVORY_SOFT = (238, 220, 182)                               # #EEDCB6
VERMILION_HI = np.array([196, 49, 36], dtype=np.float32)   # #C43124
VERMILION_LO = np.array([132, 24, 18], dtype=np.float32)   # #841812
SEAL_SHADOW = (52, 10, 8, 150)

S = 2048  # supersampling canvas


def wood_texture(size: int, seed: int = 7) -> Image.Image:
    """Photographic wood grain from table-bg.jpg, graded to warm dark carved wood."""
    src = Image.open(TABLE_BG).convert("RGB")
    # Clean wood-floor corner of the table photograph (no carvings, no table edge)
    strip = src.crop((0, 0, 90, 420)).resize((size, size), Image.Resampling.BICUBIC)
    arr = np.asarray(strip, dtype=np.float32)
    lum = 0.299 * arr[:, :, 0] + 0.587 * arr[:, :, 1] + 0.114 * arr[:, :, 2]
    # Normalize into a controlled warm wood ramp
    lo, hi = np.percentile(lum, 3), np.percentile(lum, 97)
    t = np.clip((lum - lo) / max(hi - lo, 1.0), 0.0, 1.0)
    t = 0.78 * t + 0.22 * np.linspace(0.0, 1.0, size, dtype=np.float32)[None, :]
    graded = WOOD_BASE[None, None, :] + (WOOD_HI - WOOD_BASE)[None, None, :] * (t[:, :, None] ** 1.35)
    # Blend a little of the original hue for photographic authenticity
    graded = 0.88 * graded + 0.12 * arr

    # Subtle procedural vertical wood grain streaks
    rng = np.random.default_rng(seed)
    col = rng.normal(0.0, 1.0, (1, size)).astype(np.float32)
    col = np.convolve(col.ravel(), np.ones(9, dtype=np.float32) / 9, mode="same")[None, :]
    wave = np.sin(np.linspace(0, 26 * math.pi, size, dtype=np.float32))[None, :] * 0.35
    graded += (col * 7.0 + wave * 3.0)[:, :, None] * np.array([1.0, 0.65, 0.38], dtype=np.float32)

    # Radial vignette + warm top-left key light
    yy, xx = np.mgrid[0:size, 0:size].astype(np.float32)
    nx = (xx / size - 0.5) * 2.0
    ny = (yy / size - 0.5) * 2.0
    r = np.sqrt(nx * nx + ny * ny)
    vig = np.clip(1.08 - 0.42 * (r ** 1.7), 0.52, 1.08)
    key = np.clip(1.0 - 0.16 * ((nx + 0.45) ** 2 + (ny + 0.45) ** 2), 0.84, 1.0)
    graded = graded * (vig * key)[:, :, None]
    graded = np.clip(graded, 0, 255).astype(np.uint8)
    return Image.fromarray(graded, "RGB")


def rounded_mask(size: int, box: tuple[int, int, int, int], radius: int) -> Image.Image:
    m = Image.new("L", (size, size), 0)
    ImageDraw.Draw(m).rounded_rectangle(box, radius=radius, fill=255)
    return m


def circle_mask(size: int, cx: int, cy: int, r: int) -> Image.Image:
    m = Image.new("L", (size, size), 0)
    ImageDraw.Draw(m).ellipse((cx - r, cy - r, cx + r, cy + r), fill=255)
    return m


def draw_meander_corner(draw: ImageDraw.ImageDraw, x0: int, y0: int, u: int,
                        color: tuple[int, int, int, int], width: int,
                        flip_x: bool = False, flip_y: bool = False) -> None:
    """Chinese 回纹 square-spiral corner ornament."""
    pts = [
        (0.00, 1.00), (0.00, 0.00), (1.00, 0.00), (1.00, 0.72),
        (0.28, 0.72), (0.28, 0.28), (0.72, 0.28), (0.72, 0.50),
        (0.50, 0.50),
    ]
    mapped = []
    for px, py in pts:
        if flip_x:
            px = 1.0 - px
        if flip_y:
            py = 1.0 - py
        mapped.append((x0 + px * u, y0 + py * u))
    draw.line(mapped, fill=color, width=width, joint="curve")


def draw_frame(layer: Image.Image, box: tuple[int, int, int, int],
               radius: int, meander_u: int = 108) -> None:
    """Double-line antique copper 回纹 frame with four bronze rivets."""
    d = ImageDraw.Draw(layer, "RGBA")
    x0, y0, x1, y1 = box
    # Outer double copper line (dark underlay + bright bevel)
    d.rounded_rectangle(box, radius=radius, outline=(*COPPER_DARK, 255), width=18)
    d.rounded_rectangle(box, radius=radius, outline=(*COPPER_LIGHT, 235), width=7)
    b2 = (x0 + 62, y0 + 62, x1 - 62, y1 - 62)
    d.rounded_rectangle(b2, radius=max(radius - 56, 20), outline=(*COPPER_DARK, 245), width=13)
    d.rounded_rectangle(b2, radius=max(radius - 56, 20), outline=(*COPPER, 230), width=5)

    # Corner 回纹 ornaments in the band between the two lines
    u = meander_u
    c = (*COPPER_LIGHT, 225)
    draw_meander_corner(d, x0 + 96, y0 + 96, u, c, 9, False, False)
    draw_meander_corner(d, x1 - 96 - u, y0 + 96, u, c, 9, True, False)
    draw_meander_corner(d, x0 + 96, y1 - 96 - u, u, c, 9, False, True)
    draw_meander_corner(d, x1 - 96 - u, y1 - 96 - u, u, c, 9, True, True)

    # Two small centered 回纹 accents on top & bottom edge
    for cx, cy in [((x0 + x1) // 2, y0 + 31), ((x0 + x1) // 2, y1 - 31)]:
        d.rectangle((cx - 46, cy - 11, cx + 46, cy + 11), outline=(*COPPER_LIGHT, 210), width=6)
        d.rectangle((cx - 22, cy - 5, cx + 22, cy + 5), outline=(*COPPER_DARK, 200), width=4)

    # Bronze rivets at the four inner corners
    for cx, cy in [(x0 + 205, y0 + 205), (x1 - 205, y0 + 205),
                   (x0 + 205, y1 - 205), (x1 - 205, y1 - 205)]:
        draw_rivet(layer, cx, cy, 40)


def draw_rivet(layer: Image.Image, cx: int, cy: int, r: int) -> None:
    d = ImageDraw.Draw(layer, "RGBA")
    d.ellipse((cx - r - 5, cy - r - 5, cx + r + 5, cy + r + 5), fill=(24, 14, 9, 190))
    d.ellipse((cx - r, cy - r, cx + r, cy + r), fill=(*COPPER_DARK, 255))
    d.ellipse((cx - r + 7, cy - r + 7, cx + r - 7, cy + r - 7), fill=(*COPPER, 255))
    d.ellipse((cx - r + 12, cy - r + 12, cx + r - 16, cy + r - 16), fill=(*COPPER_LIGHT, 235))
    d.ellipse((cx - r + 16, cy - r + 16, cx + 2, cy + 2), fill=(255, 240, 205, 190))
    d.ellipse((cx - r + 18, cy - r + 20, cx - r + 28, cy - r + 30), fill=(255, 250, 230, 235))


def glyph_layer(size: int, glyph: str, target_box: int, cx: int, cy: int,
                shadow_offset: int = 9) -> Image.Image:
    """Crisp bold Chinese glyph with subtle embossed shadow, centered by visual bbox."""
    font = ImageFont.truetype(str(FONT_BOLD), 100, index=0)
    b = font.getbbox(glyph)
    fs = int(100 * target_box / max(b[2] - b[0], b[3] - b[1]))
    font = ImageFont.truetype(str(FONT_BOLD), fs, index=0)
    b = font.getbbox(glyph)
    gw, gh = b[2] - b[0], b[3] - b[1]
    # anchor='lt' draws bbox at (x+b[0], y+b[1]); center visual bbox precisely
    x = cx - gw / 2 - b[0]
    y = cy - gh / 2 - b[1]

    shadow = Image.new("RGBA", (size, size), (0, 0, 0, 0))
    ImageDraw.Draw(shadow).text((x, y + shadow_offset), glyph, font=font, fill=SEAL_SHADOW)
    shadow = shadow.filter(ImageFilter.GaussianBlur(5))

    layer = Image.new("RGBA", (size, size), (0, 0, 0, 0))
    layer.alpha_composite(shadow)
    ImageDraw.Draw(layer).text((x, y), glyph, font=font, fill=(*IVORY, 255))
    return layer


def draw_seal(base: Image.Image, box: tuple[int, int, int, int],
              radius: int, glyph_box: int, circular: bool = False,
              seed: int = 19) -> None:
    """Vermilion seal (朱红印章) with aged ink texture, double ivory/copper rim and 杀 glyph."""
    x0, y0, x1, y1 = box
    w, h = x1 - x0, y1 - y0

    # Soft drop shadow under seal
    sh = Image.new("RGBA", base.size, (0, 0, 0, 0))
    sd = ImageDraw.Draw(sh)
    if circular:
        sd.ellipse((x0 + 6, y0 + 22, x1 + 6, y1 + 22), fill=(20, 8, 5, 130))
    else:
        sd.rounded_rectangle((x0 + 6, y0 + 22, x1 + 6, y1 + 22), radius=radius, fill=(20, 8, 5, 130))
    sh = sh.filter(ImageFilter.GaussianBlur(26))
    base.alpha_composite(sh)

    # Vermilion gradient + subtle aged ink grain
    yy, xx = np.mgrid[0:h, 0:w].astype(np.float32)
    nx, ny = xx / w, yy / h
    t = np.clip(0.55 * (nx * 0.55 + ny * 0.45) + 0.45 * (1.0 - np.clip(1.0 - nx - ny, 0, 1)), 0, 1)
    rng = np.random.default_rng(seed)
    grain = rng.normal(0, 5.0, (h, w)).astype(np.float32)
    blotch = np.sin(nx * 19.0) * np.cos(ny * 17.0) * 4.0
    seal = (VERMILION_HI[None, None, :] * (1 - t[:, :, None])
            + VERMILION_LO[None, None, :] * t[:, :, None]
            + (grain + blotch)[:, :, None])
    seal = np.clip(seal, 0, 255).astype(np.uint8)
    seal_img = Image.fromarray(seal, "RGB").convert("RGBA")

    if circular:
        m = circle_mask(w, w // 2, h // 2, min(w, h) // 2)
    else:
        m = rounded_mask(w, (0, 0, w, h), radius)
    seal_img.putalpha(m)

    # Inner double rim drawn on the seal itself
    sd = ImageDraw.Draw(seal_img, "RGBA")
    inset = max(26, int(w * 0.036))
    if circular:
        r1 = w // 2 - inset
        sd.ellipse((w // 2 - r1, h // 2 - r1, w // 2 + r1, h // 2 + r1),
                   outline=(*IVORY, 215), width=max(7, int(w * 0.009)))
        r2 = w // 2 - inset - max(18, int(w * 0.024))
        sd.ellipse((w // 2 - r2, h // 2 - r2, w // 2 + r2, h // 2 + r2),
                   outline=(*COPPER_LIGHT, 160), width=max(4, int(w * 0.005)))
    else:
        sd.rounded_rectangle((inset, inset, w - inset, h - inset), radius=max(radius - inset, 12),
                             outline=(*IVORY, 215), width=max(7, int(w * 0.009)))
        inset2 = inset + max(18, int(w * 0.022))
        sd.rounded_rectangle((inset2, inset2, w - inset2, h - inset2),
                             radius=max(radius - inset2, 8),
                             outline=(*COPPER_LIGHT, 160), width=max(4, int(w * 0.005)))

    base.alpha_composite(seal_img, dest=(x0, y0))
    base.alpha_composite(glyph_layer(base.size[0], "杀", glyph_box,
                                     (x0 + x1) // 2, (y0 + y1) // 2,
                                     shadow_offset=max(6, int(glyph_box * 0.014))))


def build_square_art(round_corners: bool) -> Image.Image:
    """Full icon artwork at 2048: wood plaque + copper 回纹 frame + vermilion 杀 seal."""
    wood = wood_texture(S)
    canvas = Image.new("RGBA", (S, S), (0, 0, 0, 0))
    if round_corners:
        body = (56, 56, S - 56, S - 56)
        radius = 340
        canvas.paste(wood.convert("RGBA"))
        # Inner carved bevel on the wooden plaque
        bd = ImageDraw.Draw(canvas, "RGBA")
        bd.rounded_rectangle(body, radius=radius, outline=(255, 224, 175, 70), width=10)
        bd.rounded_rectangle((body[0] + 14, body[1] + 14, body[2] - 14, body[3] - 14),
                             radius=radius - 12, outline=(12, 6, 3, 110), width=12)
    else:
        canvas.paste(wood.convert("RGBA"))

    draw_frame(canvas, (112, 112, S - 112, S - 112), radius=300 if round_corners else 230)
    draw_seal(canvas, (500, 500, S - 500, S - 500), radius=96, glyph_box=770, seed=23)
    # Enforce clean silhouette and fully opaque body (translucent strokes must not punch holes)
    if round_corners:
        canvas.putalpha(rounded_mask(S, body, radius))
    else:
        canvas.putalpha(Image.new("L", (S, S), 255))
    return canvas


def build_adaptive_foreground() -> Image.Image:
    """1080 adaptive foreground, all content within diameter-660 safe circle (at 1080 scale)."""
    T = 2160  # 2x supersample of 1080
    cx = cy = T // 2
    safe_r = 660  # 660/1080 of 1080 -> at 2160 this is 660 radius? No: 660/1080*2160 = 1320 diameter = 660 radius
    canvas = Image.new("RGBA", (T, T), (0, 0, 0, 0))
    d = ImageDraw.Draw(canvas, "RGBA")

    # Everything strictly inside r <= safe_r - 5 = 655 (at 2160) => 327.5 at 1080
    d.ellipse((cx - 650, cy - 650, cx + 650, cy + 650), fill=(24, 14, 9, 255))
    d.ellipse((cx - 638, cy - 638, cx + 638, cy + 638), outline=(*COPPER_DARK, 255), width=28)
    d.ellipse((cx - 638, cy - 638, cx + 638, cy + 638), outline=(*COPPER_LIGHT, 240), width=11)
    d.ellipse((cx - 606, cy - 606, cx + 606, cy + 606), outline=(*COPPER, 220), width=8)

    # Four small 回纹-inspired copper lozenges at the cardinal points of the ring
    for ang in (0, 90, 180, 270):
        rad = math.radians(ang)
        px = cx + int(622 * math.cos(rad))
        py = cy + int(622 * math.sin(rad))
        d.ellipse((px - 9, py - 9, px + 9, py + 9), fill=(*COPPER_LIGHT, 240))

    draw_seal(canvas, (cx - 586, cy - 586, cx + 586, cy + 586),
              radius=586, glyph_box=760, circular=True, seed=31)
    # Clip all artwork (including soft shadows) strictly inside the 660px safe circle
    clipped = Image.new("RGBA", (T, T), (0, 0, 0, 0))
    clipped.paste(canvas, (0, 0), circle_mask(T, cx, cy, safe_r - 5))
    return clipped.resize((1080, 1080), Image.Resampling.LANCZOS)


def build_adaptive_background() -> Image.Image:
    """1080 wood texture, fully opaque, no text."""
    return wood_texture(1080, seed=7)


def build_preview(icon: Image.Image) -> Image.Image:
    """800x300 acceptance preview: 192 / 96 / 48 straddling dark & light desktop bands."""
    W, H = 800, 300
    prev = Image.new("RGB", (W, H), (36, 30, 26))
    pd = ImageDraw.Draw(prev)
    pd.rectangle((0, 0, W, 150), fill=(35, 29, 25))          # dark desktop
    pd.rectangle((0, 150, W, H), fill=(239, 233, 221))       # light desktop
    pd.line((0, 150, W, 150), fill=(168, 145, 110), width=1)

    label_font = ImageFont.truetype(str(FONT_REG), 17, index=0)
    placements = [(40, 192, "192 × 192"), (310, 96, "96 × 96"), (476, 48, "48 × 48")]
    for x, sz, label in placements:
        y = 150 - sz // 2
        ico = icon.resize((sz, sz), Image.Resampling.LANCZOS)
        sh = Image.new("RGBA", (W, H), (0, 0, 0, 0))
        ImageDraw.Draw(sh).rounded_rectangle((x + 3, y + 7, x + sz + 3, y + sz + 7),
                                             radius=int(sz * 0.17), fill=(0, 0, 0, 90))
        sh = sh.filter(ImageFilter.GaussianBlur(5))
        prev.paste(sh, (0, 0), sh)
        prev.paste(ico, (x, y), ico)
        pd.text((x + sz // 2, 16), label, font=label_font, fill=(232, 216, 184), anchor="mt")

    # Right-hand dedicated dark / light comparison for the critical 48px size
    px0, py0 = 580, 20
    pd.rectangle((px0, py0, px0 + 196, py0 + 122), fill=(35, 29, 25), outline=(110, 94, 72), width=1)
    pd.rectangle((px0, py0 + 136, px0 + 196, py0 + 258), fill=(239, 233, 221), outline=(186, 172, 148), width=1)
    ico48 = icon.resize((48, 48), Image.Resampling.LANCZOS)
    prev.paste(ico48, (px0 + 74, py0 + 37), ico48)
    prev.paste(ico48, (px0 + 74, py0 + 173), ico48)
    pd.text((px0 + 98, py0 + 100), "48px / dark", font=ImageFont.truetype(str(FONT_REG), 13, index=0),
            fill=(210, 194, 164), anchor="mt")
    pd.text((px0 + 98, py0 + 236), "48px / light", font=ImageFont.truetype(str(FONT_REG), 13, index=0),
            fill=(90, 74, 56), anchor="mt")
    return prev


def main() -> None:
    ICON_DIR.mkdir(parents=True, exist_ok=True)
    master = build_square_art(round_corners=True)
    legacy = build_square_art(round_corners=False)
    fg = build_adaptive_foreground()
    bg = build_adaptive_background()

    master.resize((1024, 1024), Image.Resampling.LANCZOS).save(ICON_DIR / "icon-master-1024.png")
    fg.save(ICON_DIR / "ic_launcher_foreground-1080.png")
    bg.save(ICON_DIR / "ic_launcher_background-1080.png")
    legacy.resize((512, 512), Image.Resampling.LANCZOS).save(ICON_DIR / "ic_launcher-512.png")
    build_preview(legacy.resize((512, 512), Image.Resampling.LANCZOS)).save(ICON_DIR / "icon-preview.png")
    print("Generated 5 icon files in", ICON_DIR)


if __name__ == "__main__":
    main()
