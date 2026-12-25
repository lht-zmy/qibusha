#!/usr/bin/env python3
"""Local static server with explicit font MIME types for QBS browser audits.

Python 3.13's http.server/mimetypes does not always map .woff2 to font/woff2,
which makes audit-fonts.js fail its MIME assertions even though the font files
are valid (200 / wOF2). This tool registers the required MIME types before
starting ThreadingHTTPServer. No game logic or font assets are modified.

Usage:
    python tools/serve-mime.py --directory src --port 4173
    node tests/results/font-audit-after/audit-fonts.js
"""
import argparse
import functools
import http.server
import mimetypes
import os
import sys

MIME_TYPES = {
    ".woff2": "font/woff2",
    ".woff": "font/woff",
    ".ttf": "font/ttf",
    ".otf": "font/otf",
    ".html": "text/html; charset=utf-8",
    ".htm": "text/html; charset=utf-8",
    ".js": "text/javascript; charset=utf-8",
    ".css": "text/css; charset=utf-8",
    ".json": "application/json; charset=utf-8",
    ".svg": "image/svg+xml",
    ".png": "image/png",
    ".jpg": "image/jpeg",
    ".jpeg": "image/jpeg",
    ".webp": "image/webp",
}


def register_mime_types():
    for ext, mime in MIME_TYPES.items():
        mimetypes.add_type(mime, ext)


def main():
    parser = argparse.ArgumentParser(description="QBS static server with font MIME mapping")
    parser.add_argument("--directory", default="src", help="static root directory (default: src)")
    parser.add_argument("--port", type=int, default=4173, help="listen port (default: 4173)")
    parser.add_argument("--host", default="127.0.0.1", help="bind host (default: 127.0.0.1)")
    args = parser.parse_args()

    root = os.path.abspath(args.directory)
    if not os.path.isdir(root):
        parser.error("directory does not exist: " + root)

    register_mime_types()
    handler = functools.partial(http.server.SimpleHTTPRequestHandler, directory=root)
    server = http.server.ThreadingHTTPServer((args.host, args.port), handler)
    print("Serving %s at http://%s:%d/" % (root, args.host, args.port), flush=True)
    print("MIME .woff2 -> %s" % mimetypes.guess_type("qbs-serif-900.woff2")[0], flush=True)
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        pass
    finally:
        server.server_close()
    return 0


if __name__ == "__main__":
    sys.exit(main())
