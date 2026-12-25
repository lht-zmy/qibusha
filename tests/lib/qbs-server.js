/*
 * 七步杀 · 验收脚本内置静态服务（自动启停，跑完即关）
 * ------------------------------------------------------------------
 * 用途：替代外部常驻的 python tools/serve-mime.py。
 *  - 以 src/ 为根提供静态文件，显式注册 font/woff2 等 MIME；
 *  - 默认尝试 127.0.0.1:4173，端口被占用自动顺延；
 *  - 注册 process exit / SIGINT / SIGTERM 兜底关闭，不留常驻进程；
 *  - 若外部显式传入 QBS_URL，则复用该服务、不自行启停。
 *
 * 用法：
 *   const srv = require('./lib/qbs-server').start();
 *   const BASE = srv.base;
 *   ...
 *   srv.stop();   // 可选；不调也会在进程退出时关闭
 */
'use strict';

const http = require('http');
const fs = require('fs');
const path = require('path');

const SRC = path.resolve(__dirname, '../../src');
const MIME = {
  '.woff2': 'font/woff2', '.woff': 'font/woff', '.ttf': 'font/ttf', '.otf': 'font/otf',
  '.html': 'text/html; charset=utf-8', '.htm': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8', '.svg': 'image/svg+xml',
  '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg',
  '.webp': 'image/webp', '.gif': 'image/gif', '.mp3': 'audio/mpeg',
  '.mp4': 'video/mp4', '.ico': 'image/x-icon'
};

function handler(req, res) {
  let urlPath;
  try { urlPath = decodeURIComponent(String(req.url || '/').split('?')[0]); }
  catch (e) { res.writeHead(400); res.end('Bad Request'); return; }
  const rel = urlPath === '/' ? 'index.html' : urlPath.replace(/^\/+/, '');
  const file = path.resolve(SRC, rel);
  if (file !== SRC && file.indexOf(SRC + path.sep) !== 0) {
    res.writeHead(403); res.end('Forbidden'); return;
  }
  fs.stat(file, function (err, st) {
    if (err || !st.isFile()) { res.writeHead(404); res.end('Not Found'); return; }
    const type = MIME[path.extname(file).toLowerCase()] || 'application/octet-stream';
    res.writeHead(200, { 'Content-Type': type, 'Cache-Control': 'no-store' });
    fs.createReadStream(file).pipe(res);
  });
}

function listen(server, port, tries) {
  return new Promise(function (resolve, reject) {
    function attempt(p, left) {
      server.once('error', function onErr(err) {
        if (err && err.code === 'EADDRINUSE' && left > 0) {
          server.removeListener('error', onErr);
          attempt(p + 1, left - 1);
        } else reject(err);
      });
      server.listen(p, '127.0.0.1', function () {
        server.removeAllListeners('error');
        resolve(p);
      });
    }
    attempt(port, tries);
  });
}

let active = null;

// Node 的 net.Server.listen 是异步的，因此提供 async start()；
// 验收脚本在 async main() 内 await start() 后取 base，退出时自动 stop()。
async function startAsync(options) {
  const opts = options || {};
  if (process.env.QBS_URL) {
    return { base: process.env.QBS_URL.replace(/\/?$/, '/'), port: null, owned: false, stop: function () {} };
  }
  if (active) return active;
  const server = http.createServer(handler);
  const state = {
    base: '', port: 0, owned: true,
    stop: function () {
      if (!state.owned) return;
      state.owned = false;
      try { if (server.closeAllConnections) server.closeAllConnections(); } catch (e) {}
      try { server.close(); } catch (e) {}
      if (active === state) active = null;
    }
  };
  const port = await listen(server, Number(opts.port) || 4173, Number(opts.tries) || 30);
  state.port = port;
  state.base = 'http://127.0.0.1:' + port + '/';
  active = state;
  process.once('exit', state.stop);
  if (!opts.noSignal) {
    process.once('SIGINT', function () { state.stop(); process.exit(130); });
    process.once('SIGTERM', function () { state.stop(); process.exit(143); });
  }
  return state;
}

module.exports = { start: startAsync, startAsync: startAsync, SRC: SRC, MIME: MIME };

