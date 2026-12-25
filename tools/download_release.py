#!/usr/bin/env python3
"""七步杀 · GitHub Release APK 高速下载（8 路并发 Range 分片 + 重试 + 校验）

用法：python tools/download_release.py --tag v1.0.8 --out 七步杀-v1.0.8-最终版.apk
原理：单连接经代理访问 release-assets.githubusercontent.com 会被限速；
      走 api.github.com 资产通道并拆 8 个 Range 分片并发，可提速约 3 倍。
"""
import argparse
import json
import shutil
import subprocess
import sys
import time
import urllib.error
import urllib.request
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
MAX_WORKERS = 8
CHUNK = 1024 * 1024  # 1MB 分片，便于失败重传


class NoRedirect(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, req, fp, code, msg, headers, newurl):
        return None


def resolve_cdn_url(url):
    """通过 github.com 下载页的 302 取签名 CDN 直链，完全绕开 api.github.com 的 60 次/小时限额。"""
    req = urllib.request.Request(url, headers={'Accept': 'application/octet-stream', 'User-Agent': 'qbs-downloader'})
    opener = urllib.request.build_opener(NoRedirect)
    for attempt in range(8):
        try:
            opener.open(req, timeout=30)
        except urllib.error.HTTPError as e:
            if e.code in (301, 302, 303, 307, 308) and e.headers.get('Location'):
                return e.headers['Location']
        except Exception as e:
            if attempt == 7:
                raise
            time.sleep(1 + attempt)
    return url


def probe_size(url):
    for attempt in range(8):
        try:
            req = urllib.request.Request(url, headers={'Range': 'bytes=0-0', 'User-Agent': 'qbs-downloader'})
            with urllib.request.urlopen(req, timeout=30) as r:
                cr = r.headers.get('Content-Range') or ''
                if '/' in cr:
                    return int(cr.split('/')[-1])
                raise IOError('no Content-Range: ' + cr)
        except Exception as e:
            if attempt == 7:
                raise
            time.sleep(1 + attempt)


def api_json(url):
    req = urllib.request.Request(url, headers={'Accept': 'application/vnd.github+json', 'User-Agent': 'qbs-downloader'})
    with urllib.request.urlopen(req, timeout=30) as r:
        return json.load(r)


def fetch_chunk(args):
    url, start, end, dest = args
    for attempt in range(6):
        if dest.exists() and dest.stat().st_size == end - start + 1:
            return True, ''
        req = urllib.request.Request(url, headers={
            'Accept': 'application/octet-stream',
            'Range': 'bytes=%d-%d' % (start, end),
            'User-Agent': 'qbs-downloader'
        })
        try:
            with urllib.request.urlopen(req, timeout=90) as r:
                data = r.read()
            if len(data) != end - start + 1:
                raise IOError('short read %d/%d' % (len(data), end - start + 1))
            dest.write_bytes(data)
            return True, ''
        except Exception as e:
            err = str(e)
            time.sleep(1 + attempt)
    return False, err


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('--tag', required=True)
    ap.add_argument('--out', required=True)
    ap.add_argument('--workers', type=int, default=MAX_WORKERS)
    ap.add_argument('--mirror', default='', help='可选 GitHub 代理前缀，如 https://ghproxy.net')
    a = ap.parse_args()

    page_url = 'https://github.com/lht-zmy/qibusha/releases/download/%s/app-debug.apk' % a.tag
    if a.mirror:
        page_url = a.mirror.rstrip('/') + '/' + page_url
    url = resolve_cdn_url(page_url)
    size = probe_size(url)
    print('[info] tag=%s asset=app-debug.apk size=%d workers=%d cdn=%s' %
          (a.tag, size, a.workers, 'signed' if url != page_url else 'direct'))

    parts_dir = ROOT / '_qbs_dl_parts'
    if parts_dir.exists():
        shutil.rmtree(parts_dir)
    parts_dir.mkdir(parents=True, exist_ok=True)
    tasks = []
    idx = 0
    for start in range(0, size, CHUNK):
        end = min(size - 1, start + CHUNK - 1)
        tasks.append((url, start, end, parts_dir / ('part_%03d' % idx)))
        idx += 1

    t0 = time.time()
    with ThreadPoolExecutor(max_workers=a.workers) as ex:
        results = list(ex.map(fetch_chunk, tasks))
    bad = [r[1] for r in results if not r[0]]
    if bad:
        print('[FAIL] %d chunks failed: %s' % (len(bad), bad[:3]))
        return 1
    dt = time.time() - t0
    print('[info] downloaded %d chunks in %.1fs = %.1f KB/s' % (len(tasks), dt, size / max(0.1, dt) / 1024))

    out = Path(a.out) if Path(a.out).is_absolute() else ROOT / a.out
    with out.open('wb') as w:
        for _, _, _, p in tasks:
            w.write(p.read_bytes())
    shutil.rmtree(parts_dir)
    print('[info] merged -> %s (%d B)' % (out, out.stat().st_size))

    rc = subprocess.call([sys.executable, str(ROOT / 'tests/verify-apk.py'), str(out)], cwd=str(ROOT))
    if rc != 0:
        print('[FAIL] APK verification failed')
        return 1
    print('[done] %s' % out)
    return 0


if __name__ == '__main__':
    sys.exit(main())
