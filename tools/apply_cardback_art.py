#!/usr/bin/env python3
"""七步杀 · 卡背图案落地与客观验收（40px / 镜像 / 去色 / 同屏）

用法：
  python tools/apply_cardback_art.py --ingest CB_PLAIN_RED
  python tools/apply_cardback_art.py --verify
"""
import argparse
import json
import os
import sys
from pathlib import Path
from PIL import Image, ImageChops, ImageOps

ROOT = Path(__file__).resolve().parent.parent
TMP = ROOT / '_tmp-cardbacks'
OUT = ROOT / 'src/assets/cardbacks'
REPORT = ROOT / 'tests/results/cardback-art'
TARGET = (360, 504)
THUMB = (40, 56)

IDS = [
    'CB_PLAIN_RED', 'CB_PLAIN_ORANGE', 'CB_PLAIN_YELLOW', 'CB_PLAIN_GREEN',
    'CB_PLAIN_CYAN', 'CB_PLAIN_BLUE', 'CB_PLAIN_PURPLE', 'CB_PLAIN_INK',
    'CB_SEASON_S1', 'CB_SEASON_S2', 'CB_SEASON_S3', 'CB_SEASON_S5',
    'CB_SEASON_S6', 'CB_SEASON_S7',
    'CB_MASTERY_GOLD', 'CB_MASTERY_IRON', 'CB_MASTERY_AZURE', 'CB_MASTERY_CRIMSON',
    'CB_LEGEND_SEVEN'
]
PLAIN = [x for x in IDS if x.startswith('CB_PLAIN_')]


def crop_5_7(im):
    w, h = im.size
    want_h = int(round(w * 7 / 5))
    if want_h <= h:
        top = (h - want_h) // 2
        im = im.crop((0, top, w, top + want_h))
    else:
        want_w = int(round(h * 5 / 7))
        left = (w - want_w) // 2
        im = im.crop((left, 0, left + want_w, h))
    return im.resize(TARGET, Image.LANCZOS)


def ingest(cid):
    src = TMP / (cid + '.png')
    if not src.is_file():
        print('[ingest] missing ' + str(src))
        return 1
    OUT.mkdir(parents=True, exist_ok=True)
    REPORT.mkdir(parents=True, exist_ok=True)
    im = Image.open(src).convert('RGB')
    im = crop_5_7(im)
    dst = OUT / (cid + '.jpg')
    im.save(dst, 'JPEG', quality=82, optimize=True)
    im.resize(THUMB, Image.LANCZOS).save(REPORT / (cid + '_40px.png'))
    src.unlink()
    print('[ingest] %s -> %s (%d B)' % (cid, dst, dst.stat().st_size))
    return 0


def mean_diff(a, b):
    diff = ImageChops.difference(a.convert('RGB'), b.convert('RGB'))
    return sum(sum(p) for p in diff.getdata()) / (a.width * a.height * 3)


def verify():
    errs = []
    rows = []
    for cid in IDS:
        p = OUT / (cid + '.jpg')
        if not p.is_file():
            errs.append('missing ' + cid)
            continue
        im = Image.open(p).convert('RGB')
        if im.size != TARGET:
            errs.append('size %s=%s' % (cid, im.size))
        flip = ImageOps.mirror(im)
        sym = mean_diff(im.resize((90, 126)), flip.resize((90, 126)))
        rows.append({'id': cid, 'bytes': p.stat().st_size, 'mirror_diff': round(sym, 2)})
    # 8 素面灰度两两区分（40×56）
    grays = {}
    for cid in PLAIN:
        p = OUT / (cid + '.jpg')
        if p.is_file():
            grays[cid] = ImageOps.grayscale(Image.open(p).resize(THUMB, Image.LANCZOS))
    pairs = []
    keys = sorted(grays)
    for i in range(len(keys)):
        for j in range(i + 1, len(keys)):
            d = mean_diff(grays[keys[i]], grays[keys[j]])
            pairs.append({'a': keys[i], 'b': keys[j], 'diff': round(d, 2)})
            if d < 6.0:
                errs.append('grayscale too similar %s vs %s (%.2f)' % (keys[i], keys[j], d))
    # 40px 缩略拼图 + 同屏 5 张并排拼图
    if len(grays) >= 5:
        strip = Image.new('RGB', (THUMB[0] * len(keys), THUMB[1]), (20, 14, 10))
        for i, k in enumerate(keys):
            strip.paste(Image.open(OUT / (k + '.jpg')).resize(THUMB, Image.LANCZOS), (i * THUMB[0], 0))
        strip.save(REPORT / 'plain-40px-strip.png')
        board = Image.new('RGB', (200 * 5, 280), (20, 14, 10))
        for i, k in enumerate(keys[:5]):
            board.paste(Image.open(OUT / (k + '.jpg')).resize((200, 280), Image.LANCZOS), (i * 200, 0))
        board.save(REPORT / 'same-screen-5.png')
    res = {'count': len(rows), 'total_bytes': sum(r['bytes'] for r in rows),
           'mirror_avg': round(sum(r['mirror_diff'] for r in rows) / max(1, len(rows)), 2),
           'gray_pairs': len(pairs), 'gray_min': min((p['diff'] for p in pairs), default=0),
           'errors': errs, 'rows': rows}
    REPORT.mkdir(parents=True, exist_ok=True)
    (REPORT / 'cardback-art-report.json').write_text(json.dumps(res, ensure_ascii=False, indent=2), encoding='utf-8')
    print('[verify] count=%d/%d bytes=%d mirror_avg=%.2f gray_pairs=%d gray_min=%.2f errors=%d' %
          (len(rows), len(IDS), res['total_bytes'], res['mirror_avg'], len(pairs), res['gray_min'], len(errs)))
    for e in errs:
        print('  [FAIL] ' + e)
    print('RESULT: ' + ('PASS' if not errs else 'FAIL'))
    return 0 if not errs else 1


if __name__ == '__main__':
    ap = argparse.ArgumentParser()
    ap.add_argument('--ingest')
    ap.add_argument('--verify', action='store_true')
    a = ap.parse_args()
    code = 0
    if a.ingest:
        code |= ingest(a.ingest)
    if a.verify:
        code |= verify()
    sys.exit(code)
