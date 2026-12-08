#!/usr/bin/env node
/*
 * IPTV Oynatıcı — yerel sunucu (MIT Lisansı)
 *
 * 1) Uygulama dosyalarını sunar.
 * 2) /proxy?url=... ile IPTV sunucularına aracılık eder. Tarayıcıların CORS ve
 *    "karışık içerik" engellerini aşar; kayıt ve indirme özellikleri bunun
 *    sayesinde çalışır.
 *
 * Ek paket gerektirmez:  node server.js
 * Ortam değişkenleri:   PORT=8080  HOST=127.0.0.1 (ağdaki TV'den erişim için HOST=0.0.0.0)
 */
'use strict';
const http = require('http');
const https = require('https');
const fs = require('fs');
const path = require('path');

const PORT = Number(process.env.PORT) || 8080;
const HOST = process.env.HOST || '127.0.0.1';
const ROOT = __dirname;
const MIME = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8', '.json': 'application/json', '.svg': 'image/svg+xml',
  '.png': 'image/png', '.ico': 'image/x-icon', '.webmanifest': 'application/manifest+json',
  '.txt': 'text/plain; charset=utf-8', '.md': 'text/plain; charset=utf-8',
};

function proxied(abs, ua) {
  return '/proxy?url=' + encodeURIComponent(abs) + (ua ? '&ua=' + encodeURIComponent(ua) : '');
}

/* HLS çalma listesindeki tüm adresleri vekil sunucu üzerinden geçecek şekilde yeniden yazar. */
function rewritePlaylist(text, base, ua) {
  const abs = (u) => { try { return proxied(new URL(u, base).href, ua); } catch { return u; } };
  return text.split(/\r?\n/).map((line) => {
    const t = line.trim();
    if (!t) return line;
    if (t.startsWith('#')) return line.replace(/URI="([^"]+)"/g, (_, u) => `URI="${abs(u)}"`);
    return abs(t);
  }).join('\n');
}

function proxy(target, req, res, ua, hops = 0) {
  let url;
  try { url = new URL(target); } catch { return fail(res, 400, 'Geçersiz adres'); }
  if (!/^https?:$/.test(url.protocol)) return fail(res, 400, 'Yalnızca http/https desteklenir');

  const headers = {
    'user-agent': ua || req.headers['user-agent'] || 'Mozilla/5.0',
    accept: '*/*',
    'accept-encoding': 'identity',
  };
  if (req.headers.range) headers.range = req.headers.range;

  const lib = url.protocol === 'https:' ? https : http;
  const up = lib.get(url, { headers, timeout: 20000 }, (ur) => {
    const code = ur.statusCode || 502;
    if (code >= 300 && code < 400 && ur.headers.location && hops < 6) {
      ur.resume();
      return proxy(new URL(ur.headers.location, url).href, req, res, ua, hops + 1);
    }
    const ct = String(ur.headers['content-type'] || '');
    const maybeHls = /mpegurl/i.test(ct) || /\.m3u8$/i.test(url.pathname);
    const len = Number(ur.headers['content-length'] || 0);

    if (maybeHls && code < 300 && (!len || len < 5e6)) {
      const chunks = []; let size = 0;
      ur.on('data', (c) => { chunks.push(c); size += c.length; if (size > 5e6) ur.destroy(); });
      ur.on('end', () => {
        let body = Buffer.concat(chunks).toString('utf8');
        // Yalnızca gerçek HLS listelerini yeniden yaz; kanal listelerine (M3U) dokunma.
        if (/#EXT-X-(TARGETDURATION|STREAM-INF|MEDIA-SEQUENCE|MAP|KEY)/.test(body)) {
          body = rewritePlaylist(body, url.href, ua);
        }
        res.writeHead(code, {
          'content-type': ct || 'application/vnd.apple.mpegurl',
          'cache-control': 'no-store',
        });
        res.end(body);
      });
      ur.on('error', () => fail(res, 502, 'Yayın okunamadı'));
      return;
    }

    const out = { 'cache-control': 'no-store' };
    for (const h of ['content-type', 'content-length', 'content-range', 'accept-ranges', 'last-modified', 'content-disposition']) {
      if (ur.headers[h]) out[h] = ur.headers[h];
    }
    res.writeHead(code, out);
    ur.pipe(res);
  });
  up.on('timeout', () => up.destroy(new Error('timeout')));
  up.on('error', (e) => fail(res, 502, 'Sunucuya ulaşılamadı: ' + e.message));
  res.on('close', () => up.destroy()); // izleyici ayrılınca yayını indirmeyi bırak
}

function fail(res, code, msg) {
  if (res.headersSent) return res.destroy();
  res.writeHead(code, { 'content-type': 'text/plain; charset=utf-8' });
  res.end(msg);
}

function serveStatic(pathname, res, root = ROOT) {
  let rel = decodeURIComponent(pathname);
  if (rel.endsWith('/')) rel += 'index.html';
  const file = path.normalize(path.join(root, rel));
  if (!file.startsWith(root + path.sep) || /[\\/]\./.test(rel)) return fail(res, 403, 'Yasak');
  fs.stat(file, (err, st) => {
    if (err || !st.isFile()) return fail(res, 404, 'Bulunamadı');
    res.writeHead(200, {
      'content-type': MIME[path.extname(file).toLowerCase()] || 'application/octet-stream',
      'content-length': st.size,
    });
    fs.createReadStream(file).pipe(res);
  });
}

/** Uygulama sunucusunu oluşturur (masaüstü sürümü de bunu kullanır). */
function createServer(root = ROOT) {
  return http.createServer((req, res) => {
    const u = new URL(req.url, 'http://localhost');
    if (u.pathname === '/api/ping') {
      res.writeHead(200, { 'content-type': 'application/json' });
      return res.end(JSON.stringify({ ok: true, proxy: true }));
    }
    if (u.pathname === '/proxy') return proxy(u.searchParams.get('url') || '', req, res, u.searchParams.get('ua') || '');
    if (req.method !== 'GET' && req.method !== 'HEAD') return fail(res, 405, 'İzin verilmiyor');
    serveStatic(u.pathname, res, root);
  });
}

module.exports = { createServer };

if (require.main === module) {
  createServer().listen(PORT, HOST, () => {
    const shown = HOST === '0.0.0.0' ? 'localhost' : HOST;
    console.log(`IPTV Oynatıcı çalışıyor:  http://${shown}:${PORT}`);
    if (HOST === '0.0.0.0') console.log('Ağdaki diğer cihazlar bu bilgisayarın IP adresiyle bağlanabilir.');
  });
}
