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

const { spawn, spawnSync } = require('child_process');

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

/**
 * Yayının ilk baytlarına bakıp türünü belirler (hls / ts / flv / mp4) ve bağlantıyı hemen kapatır.
 * Uzantısız adreslerde oynatıcının doğru motoru ilk denemede seçmesini sağlar.
 */
function probe(target, ua, res, hops = 0) {
  const done = (o) => { if (!res.headersSent) { res.writeHead(200, { 'content-type': 'application/json', 'cache-control': 'no-store' }); res.end(JSON.stringify(o)); } };
  let url;
  try { url = new URL(target); } catch { return done({ ok: false, error: 'Geçersiz adres' }); }
  if (!/^https?:$/.test(url.protocol)) return done({ ok: false, error: 'Desteklenmeyen adres' });
  const lib = url.protocol === 'https:' ? https : http;
  const up = lib.get(url, { headers: { 'user-agent': ua || 'Mozilla/5.0', accept: '*/*', 'accept-encoding': 'identity' }, timeout: 12000 }, (ur) => {
    const code = ur.statusCode || 0, ct = String(ur.headers['content-type'] || '');
    if (code >= 300 && code < 400 && ur.headers.location && hops < 6) {
      ur.resume(); up.destroy();
      return probe(new URL(ur.headers.location, url).href, ua, res, hops + 1);
    }
    if (code >= 400) { up.destroy(); return done({ ok: false, status: code, contentType: ct }); }
    let buf = Buffer.alloc(0);
    const finish = () => {
      clearTimeout(t); up.destroy();
      const head = buf.toString('latin1', 0, Math.min(buf.length, 64)).replace(/^﻿|^\xEF\xBB\xBF/, '').trimStart();
      let type = '';
      if (head.startsWith('#EXTM3U')) type = 'hls';
      else if (buf[0] === 0x47 && (buf.length < 189 || buf[188] === 0x47)) type = 'ts';
      else if (head.startsWith('FLV')) type = 'flv';
      else if (buf.toString('latin1', 4, 8) === 'ftyp') type = 'mp4';
      else if (/mpegurl/i.test(ct)) type = 'hls';
      else if (/mp2t/i.test(ct)) type = 'ts';
      else if (/flv/i.test(ct)) type = 'flv';
      done({ ok: true, type, contentType: ct, finalUrl: url.href });
    };
    const t = setTimeout(finish, 6000);
    ur.on('data', (c) => { buf = Buffer.concat([buf, c]); if (buf.length >= 376) finish(); });
    ur.on('end', finish);
    ur.on('error', finish);
  });
  up.on('timeout', () => up.destroy(new Error('timeout')));
  up.on('error', (e) => done({ ok: false, error: e.message }));
}

/* ---------- FFmpeg canlı yayın motoru ----------
 * Canlı yayını FFmpeg okur ve tarayıcıya temiz, kesintisiz bir MPEG-TS akışı olarak verir:
 *  - sağlayıcıya tek bağlantı açılır; bağlantı koparsa sessizce yeniden bağlanılır, görüntü kesilmez,
 *  - HLS / TS / uzantısız fark etmez, türü FFmpeg kendisi anlar,
 *  - ses her zaman AAC'ye çevrilir (AC-3, MP2 gibi tarayıcının çalamadığı biçimler sorun olmaz),
 *  - görüntü yeniden kodlanmaz (işlemciyi yormaz).
 */
// Yalnızca "-version" yetmez: bazı derlemeler MPEG-TS okurken çöküyor. Küçük bir deneme yayını
// üretilip canlı yayın motorundaki işlemlerin aynısından geçirilir; başarısız olan FFmpeg kullanılmaz.
function ffmpegWorks(bin) {
  try {
    const opt = { timeout: 15000, windowsHide: true, maxBuffer: 16 * 1024 * 1024 };
    const gen = spawnSync(bin, ['-v', 'error', '-nostdin', '-f', 'lavfi', '-i', 'testsrc=d=1:s=64x64:r=25',
      '-f', 'lavfi', '-i', 'sine=d=1', '-c:v', 'mpeg2video', '-c:a', 'mp2', '-f', 'mpegts', 'pipe:1'], opt);
    if (gen.status !== 0 || !gen.stdout || gen.stdout.length < 1000) return false;
    const run = spawnSync(bin, ['-v', 'error', '-fflags', '+genpts+discardcorrupt', '-i', 'pipe:0',
      '-map', '0:v:0?', '-map', '0:a:0?', '-c:v', 'copy', '-c:a', 'aac', '-ac', '2', '-af', 'aresample=async=1000',
      '-output_ts_offset', '1', '-f', 'mpegts', 'pipe:1'], { ...opt, input: gen.stdout });
    return run.status === 0 && run.stdout && run.stdout.length > 1000;
  } catch { return false; }
}
function findFfmpeg() {
  const candidates = [];
  if (process.env.FFMPEG_PATH) candidates.push(process.env.FFMPEG_PATH);
  try { const p = require('ffmpeg-static'); if (p) candidates.push(p.replace('app.asar' + path.sep, 'app.asar.unpacked' + path.sep)); } catch {}
  candidates.push('ffmpeg');
  for (const c of candidates) {
    if (ffmpegWorks(c)) { console.log('FFmpeg: ' + c); return c; }
    console.log('FFmpeg kullanılamıyor: ' + c);
  }
  return '';
}
let FFMPEG; // ilk kullanımda aranır
const ffmpegPath = () => (FFMPEG === undefined ? (FFMPEG = findFfmpeg()) : FFMPEG);

const liveLog = [];
const logLive = (m) => { liveLog.unshift(new Date().toLocaleTimeString('tr-TR') + '  ' + m); liveLog.length = Math.min(liveLog.length, 30); };
// Her oynatıcı yuvasında tek yayın (ana oynatıcı 0, çoklu ekran 1–4): yuvada yeni yayın açılınca eskisi kapanır,
// böylece sağlayıcının bağlantı sınırına takılmaz.
const current = new Map();

function live(target, ua, req, res, { slot = '0', once = false } = {}) {
  let url;
  try { url = new URL(target); } catch { return fail(res, 400, 'Geçersiz adres'); }
  if (!/^https?:$/.test(url.protocol)) return fail(res, 400, 'Yalnızca http/https desteklenir');
  const bin = ffmpegPath();
  if (!bin) return fail(res, 501, 'FFmpeg bulunamadı');

  const prev = current.get(slot);
  if (prev) { logLive('Önceki yayın kapatıldı'); prev.kill(); }

  // Sağlayıcı bağlantıyı kapatırsa (bağlantı sınırı, zaman aşımı, sunucu yeniden başlatma) FFmpeg
  // yeniden başlatılır ve tarayıcıya giden akış hiç kesilmeden devam eder. Zaman damgaları kaldığı
  // yerden sürdürülür, böylece oynatıcı yeniden bağlanıldığını fark etmez.
  const argsFor = (offset) => [
    '-hide_banner', '-loglevel', 'warning', '-nostdin', '-stats', '-stats_period', '0.5',
    '-user_agent', ua || 'Mozilla/5.0',
    '-reconnect', '1', '-reconnect_streamed', '1', '-reconnect_on_network_error', '1',
    '-reconnect_on_http_error', '5xx', '-reconnect_delay_max', '5',
    '-rw_timeout', '15000000',
    '-fflags', '+genpts+discardcorrupt', '-analyzeduration', '2000000', '-probesize', '2000000',
    '-i', url.href,
    '-map', '0:v:0?', '-map', '0:a:0?', '-sn', '-dn',
    '-c:v', 'copy',
    '-c:a', 'aac', '-b:a', '160k', '-ac', '2', '-af', 'aresample=async=1000',
    '-output_ts_offset', offset.toFixed(3),
    '-f', 'mpegts', '-muxdelay', '0', '-muxpreload', '0', '-flush_packets', '1',
    'pipe:1',
  ];

  let stopped = false, ff = null, offset = 0, failures = 0, runs = 0;
  const session = { kill() { stopped = true; if (ff) { try { ff.kill('SIGKILL'); } catch {} } } };
  current.set(slot, session);
  const finish = () => { session.kill(); if (current.get(slot) === session) current.delete(slot); if (!res.writableEnded) res.end(); };
  res.on('close', finish);

  const run = () => {
    if (stopped || res.destroyed) return;
    runs++;
    logLive(runs === 1 ? 'Yayın açıldı: ' + url.host : 'Sağlayıcıya yeniden bağlanılıyor…');
    const proc = (ff = spawn(bin, argsFor(offset), { stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true }));
    let bytes = 0, outTime = 0, errBuf = '';
    proc.stdout.on('data', (d) => {
      bytes += d.length;
      if (!res.headersSent) res.writeHead(200, { 'content-type': 'video/mp2t', 'cache-control': 'no-store' });
      if (!res.write(d)) { proc.stdout.pause(); res.once('drain', () => proc.stdout.resume()); }
    });
    proc.stderr.on('data', (d) => {
      errBuf += d.toString();
      const parts = errBuf.split(/[\r\n]/); errBuf = parts.pop();
      for (const line of parts) {
        const m = /time=\s*(-?)(\d+):(\d+):([\d.]+)/.exec(line);
        if (m && !m[1]) outTime = +m[2] * 3600 + +m[3] * 60 + +m[4];
        // İlerleme satırları ve yayın açılırken çıkan zararsız kod çözücü uyarıları günlüğe yazılmaz
        if (/time=|no frame!|decode_slice_header|non-existing PPS|Last message repeated/.test(line) || !line.trim()) continue;
        logLive(line.trim().slice(0, 200));
      }
    });
    proc.on('error', (e) => { logLive('FFmpeg başlatılamadı: ' + e.message); });
    proc.on('close', (code) => {
      if (ff === proc) ff = null;
      if (stopped || res.destroyed) return;
      if (once && bytes > 0) { logLive('Yayın sona erdi'); return finish(); } // geçmiş yayın: bitince yeniden başlatma
      if (bytes > 0) { failures = 0; offset += outTime + 0.1; } else failures++;
      logLive(`Sağlayıcı bağlantısı kapandı (kod ${code}${bytes ? ', ' + outTime.toFixed(0) + ' sn yayın' : ', veri gelmedi'})`);
      // Hiç veri alınamadıysa birkaç kez daha dene, sonra vazgeç (oynatıcı başka yöntem dener).
      if (failures > (offset > 0 ? 6 : 0)) { logLive('Yayına ulaşılamadı'); return finish(); }
      setTimeout(run, failures ? Math.min(1000 * failures, 5000) : 300);
    });
  };
  // Önceki bağlantının sağlayıcı tarafında kapanması için kısa bir bekleme
  setTimeout(run, prev ? 400 : 0);
}

/* ---------- Film/dizi ses dönüştürme ----------
 * Tarayıcının çözemediği sesler (AC-3, E-AC-3, DTS…) için: görüntü olduğu gibi kopyalanır, ses AAC'ye çevrilir,
 * parça parça MP4 olarak oynatıcıya akar. İleri/geri sarmada ?t= ile o saniyeden yeniden başlatılır.
 * Sağlayıcıya tek bağlantı açılır (önceki dönüştürme kapatılır). */
let vodProc = null;
const vodInfo = new Map(); // adres → { duration, audio, video }
// Film/bölüm açılmadan önce ses biçimine bakılır: tarayıcının çalamadığı sesse baştan dönüştürülerek açılır
function vodprobe(target, ua, res) {
  const send = (o) => { if (!res.headersSent) { res.writeHead(200, { 'content-type': 'application/json', 'cache-control': 'no-store' }); res.end(JSON.stringify(o)); } };
  let url;
  try { url = new URL(target); } catch { return send({}); }
  const bin = ffmpegPath();
  if (!bin || !/^https?:$/.test(url.protocol)) return send({});
  const proc = spawn(bin, ['-hide_banner', '-nostdin', '-user_agent', ua || 'Mozilla/5.0', '-rw_timeout', '8000000', '-i', url.href], { stdio: ['ignore', 'ignore', 'pipe'], windowsHide: true });
  let err = '';
  const timer = setTimeout(() => { try { proc.kill('SIGKILL'); } catch {} }, 9000);
  proc.stderr.on('data', (d) => { err += d.toString(); if (err.length > 20000) err = err.slice(-20000); });
  proc.on('error', () => send({}));
  proc.on('close', () => {
    clearTimeout(timer);
    const info = vodInfo.get(url.href) || {};
    const m = /Duration:\s*(\d+):(\d+):([\d.]+)/.exec(err); if (m) info.duration = +m[1] * 3600 + +m[2] * 60 + +m[3];
    const a = /Stream #0:\d+[^:]*: Audio: (\w+)/.exec(err); if (a) info.audio = a[1];
    const v = /Stream #0:\d+[^:]*: Video: (\w+)/.exec(err); if (v) info.video = v[1];
    vodInfo.set(url.href, info);
    send(info);
  });
  res.on('close', () => { try { proc.kill('SIGKILL'); } catch {} });
}
function vodfix(target, ua, t, res) {
  let url;
  try { url = new URL(target); } catch { return fail(res, 400, 'Geçersiz adres'); }
  if (!/^https?:$/.test(url.protocol)) return fail(res, 400, 'Yalnızca http/https desteklenir');
  const bin = ffmpegPath();
  if (!bin) return fail(res, 501, 'FFmpeg bulunamadı');
  if (vodProc) { try { vodProc.kill('SIGKILL'); } catch {} vodProc = null; }
  const args = ['-hide_banner', '-loglevel', 'info', '-nostdin',
    '-user_agent', ua || 'Mozilla/5.0',
    '-reconnect', '1', '-reconnect_streamed', '1', '-reconnect_on_network_error', '1', '-reconnect_delay_max', '5', '-rw_timeout', '20000000',
    // Görüntü kopyalandığı için ancak anahtar kareden başlayabilir: ses de aynı kareden başlasın (yoksa ses önde kalır)
    ...(t > 0 ? ['-noaccurate_seek', '-ss', String(t)] : []),
    '-i', url.href,
    '-map', '0:v:0?', '-map', '0:a:0?', '-sn', '-dn',
    '-c:v', 'copy', '-c:a', 'aac', '-b:a', '192k', '-ac', '2', '-af', 'aresample=async=1000',
    '-avoid_negative_ts', 'make_zero',
    '-f', 'mp4', '-movflags', 'frag_keyframe+empty_moov+default_base_moof', '-frag_duration', '1000000',
    'pipe:1'];
  const proc = (vodProc = spawn(bin, args, { stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true }));
  const info = vodInfo.get(url.href) || {};
  let err = '';
  proc.stderr.on('data', (d) => {
    err += d.toString(); if (err.length > 20000) err = err.slice(-20000);
    const m = /Duration:\s*(\d+):(\d+):([\d.]+)/.exec(err);
    if (m && !info.duration) info.duration = +m[1] * 3600 + +m[2] * 60 + +m[3];
    const a = /Stream #0:\d+[^:]*: Audio: (\w+)/.exec(err); if (a) info.audio = a[1];
    const v = /Stream #0:\d+[^:]*: Video: (\w+)/.exec(err); if (v) info.video = v[1];
    vodInfo.set(url.href, info);
  });
  proc.stdout.on('data', (d) => {
    if (!res.headersSent) res.writeHead(200, { 'content-type': 'video/mp4', 'cache-control': 'no-store' });
    if (!res.write(d)) { proc.stdout.pause(); res.once('drain', () => proc.stdout.resume()); }
  });
  proc.on('error', () => {});
  proc.on('close', (code) => {
    if (vodProc === proc) vodProc = null;
    if (!res.headersSent) { info.error = (err.split('\n').filter((l) => /error|invalid|not found|denied|refused|forbidden/i.test(l)).pop() || 'kod ' + code).trim().slice(0, 200); return fail(res, 502, 'Dönüştürme başlatılamadı: ' + info.error); }
    res.end();
  });
  res.on('close', () => { try { proc.kill('SIGKILL'); } catch {} });
}

/* ---------- Çevrim içi altyazı (OpenSubtitles.com) ----------
 * Kullanıcının kendi ücretsiz API anahtarıyla çalışır. Altyazı indirilip tarayıcının
 * oynatabildiği WebVTT biçimine çevrilir; Türkçe altyazılardaki eski kodlama (Windows-1254) düzeltilir.
 */
const OS_API = process.env.OS_API || 'https://api.opensubtitles.com/api/v1';
const OS_UA = 'IPTVOynatici v' + (() => { try { return require('./package.json').version; } catch { return '2'; } })();

function httpsJson(method, url, key, body) {
  return new Promise((resolve, reject) => {
    const data = body ? Buffer.from(JSON.stringify(body)) : null;
    const r = (url.startsWith('https:') ? https : http).request(url, { method, timeout: 20000, headers: {
      'Api-Key': key, 'User-Agent': OS_UA, Accept: 'application/json',
      ...(data ? { 'Content-Type': 'application/json', 'Content-Length': data.length } : {}) } }, (up) => {
      const chunks = []; up.on('data', (d) => chunks.push(d));
      up.on('end', () => {
        let j = null; try { j = JSON.parse(Buffer.concat(chunks).toString('utf8')); } catch {}
        resolve({ status: up.statusCode, json: j });
      });
    });
    r.on('timeout', () => r.destroy(new Error('Altyazı sunucusu yanıt vermedi')));
    r.on('error', reject);
    if (data) r.write(data);
    r.end();
  });
}

function fetchBuffer(url, hops = 0) {
  return new Promise((resolve, reject) => {
    const lib = url.startsWith('https:') ? https : http;
    lib.get(url, { headers: { 'User-Agent': OS_UA }, timeout: 20000 }, (up) => {
      if ([301, 302, 303, 307, 308].includes(up.statusCode) && up.headers.location && hops < 5) {
        up.resume(); return resolve(fetchBuffer(new URL(up.headers.location, url).href, hops + 1));
      }
      if (up.statusCode !== 200) { up.resume(); return reject(new Error('HTTP ' + up.statusCode)); }
      const chunks = []; up.on('data', (d) => chunks.push(d)); up.on('end', () => resolve(Buffer.concat(chunks)));
    }).on('error', reject).on('timeout', function () { this.destroy(new Error('zaman aşımı')); });
  });
}

/** SRT/VTT baytlarını düzgün kodlanmış WebVTT metnine çevirir. */
function toVtt(buf) {
  let text;
  try { text = new TextDecoder('utf-8', { fatal: true }).decode(buf); }
  catch { try { text = new TextDecoder('windows-1254').decode(buf); } catch { text = buf.toString('latin1'); } }
  text = text.replace(/^﻿/, '').replace(/\r\n?/g, '\n');
  if (/^WEBVTT/.test(text)) return text;
  return 'WEBVTT\n\n' + text.replace(/(\d{1,2}:\d{2}:\d{2}),(\d{3})/g, '$1.$2');
}

const osError = (status, j) =>
  status === 401 || status === 403 ? 'OpenSubtitles API anahtarı geçersiz. Ayarlar → Altyazı bölümünden kontrol edin.'
  : status === 406 || status === 429 ? 'Günlük altyazı indirme sınırına ulaşıldı. Yarın tekrar deneyin.'
  : (j && (j.message || (j.errors && j.errors.join(', ')))) || 'Altyazı sunucusu hata verdi (HTTP ' + status + ').';

async function subs(u, req, res) {
  const send = (code, obj) => { res.writeHead(code, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' }); res.end(JSON.stringify(obj)); };
  const key = req.headers['x-os-key'] || '';
  if (!key) return send(400, { error: 'Altyazı aramak için Ayarlar → Altyazı bölümüne OpenSubtitles API anahtarınızı girin.' });
  try {
    if (u.pathname === '/api/subs/search') {
      const q = new URLSearchParams({ query: u.searchParams.get('q') || '', languages: u.searchParams.get('lang') || 'tr' });
      if (u.searchParams.get('year')) q.set('year', u.searchParams.get('year'));
      if (u.searchParams.get('season')) q.set('season_number', u.searchParams.get('season'));
      if (u.searchParams.get('episode')) q.set('episode_number', u.searchParams.get('episode'));
      q.set('query', q.get('query').trim().toLocaleLowerCase('tr'));
      q.sort(); // API, parametrelerin alfabetik sırada olmasını ister (yoksa yönlendirir)
      const r = await httpsJson('GET', OS_API + '/subtitles?' + q, key);
      if (r.status !== 200) return send(r.status, { error: osError(r.status, r.json) });
      const out = [];
      for (const d of (r.json && r.json.data) || []) {
        const a = d.attributes || {}, f = (a.files || [])[0];
        if (!f) continue;
        out.push({ id: f.file_id, name: a.release || f.file_name || (a.feature_details && a.feature_details.title) || 'Altyazı',
          lang: a.language, downloads: a.download_count || 0, title: a.feature_details && (a.feature_details.movie_name || a.feature_details.title),
          year: a.feature_details && a.feature_details.year, hi: !!a.hearing_impaired });
      }
      return send(200, { results: out });
    }
    if (u.pathname === '/api/subs/get') {
      const r = await httpsJson('POST', OS_API + '/download', key, { file_id: Number(u.searchParams.get('id')) });
      if (r.status !== 200 || !r.json || !r.json.link) return send(r.status === 200 ? 502 : r.status, { error: osError(r.status, r.json) });
      const vtt = toVtt(await fetchBuffer(r.json.link));
      res.writeHead(200, { 'content-type': 'text/vtt; charset=utf-8', 'cache-control': 'no-store' });
      return res.end(vtt);
    }
    send(404, { error: 'Bilinmeyen istek' });
  } catch (e) { send(502, { error: 'Altyazı sunucusuna ulaşılamadı: ' + e.message }); }
}

/* ---------- Ağdaki TV uygulamasını bulma ----------
 * Bilgisayarın bağlı olduğu yerel ağlarda (ör. 192.168.1.0/24) Android TV uygulamasının
 * küçük sunucusunu (port 38517) arar. Böylece "TV'ye gönder" için adres yazmak gerekmez. */
const TV_PORT = 38517;
function tvHello(ip, timeout = 900) {
  return new Promise((resolve) => {
    const r = http.get({ host: ip, port: TV_PORT, path: '/api/hello', timeout }, (up) => {
      let b = ''; up.setEncoding('utf8');
      up.on('data', (d) => { b += d; if (b.length > 4096) up.destroy(); });
      up.on('end', () => { try { const j = JSON.parse(b); resolve(j && j.app === 'iptv-oynatici-tv' ? { ip, port: TV_PORT, version: j.version, open: !!j.open, name: j.name || '' } : null); } catch { resolve(null); } });
    });
    r.on('timeout', () => r.destroy());
    r.on('error', () => resolve(null));
  });
}
async function tvScan() {
  const nets = [];
  for (const list of Object.values(require('os').networkInterfaces())) for (const a of list || []) {
    if (a.family !== 'IPv4' && a.family !== 4) continue;
    if (a.internal || !/^(10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.)/.test(a.address)) continue;
    const base = a.address.split('.').slice(0, 3).join('.');
    if (!nets.includes(base)) nets.push(base);
  }
  // Test veya özel ağlar için: TV_SCAN_SUBNETS=192.168.1,10.0.0
  if (process.env.TV_SCAN_SUBNETS) nets.splice(0, nets.length, ...process.env.TV_SCAN_SUBNETS.split(',').map((x) => x.trim()).filter(Boolean));
  // Ev ağları genelde 192.168.x.x: önce onlar
  nets.sort((x, y) => (y.startsWith('192.168.') ? 1 : 0) - (x.startsWith('192.168.') ? 1 : 0));
  const ips = [];
  for (const base of nets.slice(0, 4)) for (let i = 1; i < 255; i++) ips.push(base + '.' + i);
  const found = []; let next = 0;
  await Promise.all(Array.from({ length: 96 }, async () => {
    while (next < ips.length) { const r = await tvHello(ips[next++]); if (r) found.push(r); }
  }));
  return found;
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
      return res.end(JSON.stringify({ ok: true, proxy: true, ffmpeg: !!ffmpegPath() }));
    }
    if (u.pathname === '/live') return live(u.searchParams.get('url') || '', u.searchParams.get('ua') || req.headers['user-agent'] || '', req, res,
      { slot: (u.searchParams.get('slot') || '0').slice(0, 4), once: u.searchParams.get('once') === '1' });
    if (u.pathname === '/api/tvscan') {
      return tvScan().then((tvs) => { res.writeHead(200, { 'content-type': 'application/json', 'cache-control': 'no-store' }); res.end(JSON.stringify({ tvs })); });
    }
    if (u.pathname === '/api/livelog') { res.writeHead(200, { 'content-type': 'application/json', 'cache-control': 'no-store' }); return res.end(JSON.stringify(liveLog)); }
    if (u.pathname.startsWith('/api/subs/')) return subs(u, req, res);
    if (u.pathname === '/api/reroute') return require('./reroute').handle(u, res);
    if (u.pathname === '/vodfix') return vodfix(u.searchParams.get('url') || '', u.searchParams.get('ua') || '', Math.max(0, Number(u.searchParams.get('t')) || 0), res);
    if (u.pathname === '/api/vodprobe') return vodprobe(u.searchParams.get('url') || '', u.searchParams.get('ua') || '', res);
    if (u.pathname === '/api/vodinfo') { res.writeHead(200, { 'content-type': 'application/json', 'cache-control': 'no-store' }); return res.end(JSON.stringify(vodInfo.get(u.searchParams.get('url') || '') || {})); }
    if (u.pathname === '/api/probe') return probe(u.searchParams.get('url') || '', u.searchParams.get('ua') || req.headers['user-agent'] || '', res);
    if (u.pathname === '/proxy') return proxy(u.searchParams.get('url') || '', req, res, u.searchParams.get('ua') || '');
    if (req.method !== 'GET' && req.method !== 'HEAD') return fail(res, 405, 'İzin verilmiyor');
    serveStatic(u.pathname, res, root);
  });
}

module.exports = { createServer, ffmpegWorks, toVtt };

if (require.main === module) {
  createServer().listen(PORT, HOST, () => {
    const shown = HOST === '0.0.0.0' ? 'localhost' : HOST;
    console.log(`IPTV Oynatıcı çalışıyor:  http://${shown}:${PORT}`);
    if (HOST === '0.0.0.0') console.log('Ağdaki diğer cihazlar bu bilgisayarın IP adresiyle bağlanabilir.');
  });
}
