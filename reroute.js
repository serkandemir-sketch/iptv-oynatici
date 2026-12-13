/* Yol iyileştirme: sağlayıcının sunucusu AS211484 ağındaysa (ör. up1.live), o ağın herkese açık
   "Reroute Tool" sitesinden (reroute.as211484.net) bu evin internet adresi için en hızlı uluslararası hattı seçer.
   Sitedeki "Reroute" düğmesinin yaptığının aynısıdır; yalnız hız ölçümü her hatta 6 saniyeyle sınırlıdır
   (100 MB yerine), böylece kota harcanmaz. MIT Lisansı. */
'use strict';
const https = require('https');
const http = require('http');
const dns = require('dns').promises;

const SITE = 'reroute.as211484.net';
// Denemeler için: REROUTE_TEST=127.0.0.1:9797 verilirse sahte siteye (http) gidilir
const TEST = process.env.REROUTE_TEST ? process.env.REROUTE_TEST.split(':') : null;
const net = TEST ? http : https;
const target = TEST ? { host: TEST[0], port: Number(TEST[1]) } : { host: SITE };
const ASN = '211484';
// Sitenin kendisiyle aynı seçim: bu 5 hat her zaman, diğerlerinden rastgele 3 tane
const MANDATORY = ['dynamic', 'ix5-cogent', 'nik-arelion', 'nik-ntt', 'haa-level3'];
const OTHERS = ['ix5-level3', 'ix5-arelion', 'haa-interlink', 'haa-arelion', 'haa-cogent', 'haa-ntt', 'nik-cogent', 'nik-level3', 'nik-interlink'];
const NAMES = { dynamic: 'Otomatik (varsayılan)', 'ix5-cogent': 'Cogent (IX5)', 'ix5-level3': 'Lumen (IX5)', 'ix5-arelion': 'Arelion (IX5)',
  'haa-interlink': 'Inter.link (IMDC)', 'haa-arelion': 'Arelion (IMDC)', 'haa-level3': 'Lumen (IMDC)', 'haa-cogent': 'Cogent (IMDC)', 'haa-ntt': 'NTT (IMDC)',
  'nik-arelion': 'Arelion (Nikhef)', 'nik-ntt': 'NTT (Nikhef)', 'nik-cogent': 'Cogent (Nikhef)', 'nik-level3': 'Lumen (Nikhef)', 'nik-interlink': 'Inter.link (Nikhef)' };
const ALL = [...MANDATORY, ...OTHERS];
const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) MimiTV';

function req(method, path, { headers = {}, body, timeout = 20000 } = {}) {
  return new Promise((resolve, reject) => {
    const r = net.request({ ...target, path, method, timeout, headers: { 'user-agent': UA, ...headers } }, (res) => {
      const chunks = [];
      res.on('data', (c) => chunks.push(c));
      res.on('end', () => resolve({ status: res.statusCode, headers: res.headers, body: Buffer.concat(chunks).toString('utf8') }));
      res.on('error', reject);
    });
    r.on('timeout', () => r.destroy(new Error('zaman aşımı')));
    r.on('error', reject);
    if (body) r.write(body);
    r.end();
  });
}

/** Sitenin istediği güvenlik anahtarını (CSRF) ve çerezi alır. */
async function session() {
  const r = await req('GET', '/token');
  if (r.status !== 200) throw new Error('Yol sitesi yanıt vermedi (' + r.status + ')');
  const token = JSON.parse(r.body).token;
  const cookie = [].concat(r.headers['set-cookie'] || []).map((c) => c.split(';')[0]).join('; ');
  if (!token) throw new Error('Yol sitesinden anahtar alınamadı');
  return { token, cookie };
}
const form = (o) => Object.entries(o).map(([k, v]) => encodeURIComponent(k) + '=' + encodeURIComponent(v)).join('&');
function post(s, path, data) {
  return req('POST', path, { body: form(data), headers: { 'content-type': 'application/x-www-form-urlencoded', 'x-csrf-token': s.token,
    cookie: s.cookie, origin: 'https://' + SITE, referer: 'https://' + SITE + '/' } });
}
async function setRoute(s, nexthop, duration = 86400, auto = false) {
  if (!NAMES[nexthop]) throw new Error('Bilinmeyen hat: ' + nexthop);
  const d = { nexthop, duration: String(duration), setreroute: 'Add Route' };
  if (auto) d.auto = 'true';
  const r = await post(s, '/', d);
  if (r.status >= 400) throw new Error('Hat ayarlanamadı (' + r.status + ')');
  return true;
}

/** Sitenin deneme dosyasını en çok `sec` saniye indirip hızı (bayt/sn) ölçer. */
function measure(sec = 6) {
  return new Promise((resolve) => {
    let bytes = 0, t0 = 0, done = false;
    const finish = (r) => { if (done) return; done = true; clearTimeout(timer); try { rq.destroy(); } catch {} resolve(r); };
    const rq = net.get({ ...target, path: '/data/100mb.file?cacheBuster=' + Date.now(), headers: { 'user-agent': UA }, timeout: 15000 }, (res) => {
      if (res.statusCode !== 200) { res.resume(); return finish(0); }
      t0 = Date.now();
      res.on('data', (c) => { bytes += c.length; });
      res.on('end', () => finish(bytes / Math.max(0.001, (Date.now() - t0) / 1000)));
      res.on('error', () => finish(bytes && t0 ? bytes / ((Date.now() - t0) / 1000) : 0));
    });
    rq.on('timeout', () => finish(0));
    rq.on('error', () => finish(0));
    const timer = setTimeout(() => finish(t0 ? bytes / ((Date.now() - t0) / 1000) : 0), sec * 1000 + 15000);
    // Ölçüm süresi dolunca kes
    const cut = setInterval(() => { if (t0 && Date.now() - t0 >= sec * 1000) { clearInterval(cut); finish(bytes / ((Date.now() - t0) / 1000)); } }, 200);
    rq.on('close', () => clearInterval(cut));
  });
}
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

let running = null;
/** Hatları tek tek dener, en hızlısını 24 saatliğine ayarlar. */
function findBest(onStep) {
  if (running) return running;
  running = (async () => {
    const s = await session();
    const extra = OTHERS.slice().sort(() => Math.random() - 0.5).slice(0, 3);
    const routes = [...MANDATORY, ...extra], results = {};
    for (const r of routes) {
      onStep && onStep(r);
      try { await setRoute(s, r, 21600, true); } catch { results[r] = 0; continue; }
      await sleep(3000);
      results[r] = await measure(6);
    }
    const best = Object.keys(results).reduce((a, b) => (results[a] >= results[b] ? a : b));
    const chosen = results[best] > 0 ? best : 'dynamic';
    await setRoute(s, chosen, 86400, true);
    // Site kendi istatistiği için seçimi kaydediyor; aynısını yapıyoruz (süre ms cinsinden beklendiği için 100 MB'lık tahmini süre)
    try {
      const d = { chosen }; for (const [k, v] of Object.entries(results)) d[`transits[${k}]`] = v > 0 ? Math.round(100e6 / v * 1000) : 'Infinity';
      await post(s, '/stats', d);
    } catch {}
    const speeds = {}; for (const [k, v] of Object.entries(results)) speeds[k] = Math.round(v * 8 / 1e5) / 10; // Mbit/sn
    return { best: chosen, name: NAMES[chosen], speeds, at: Date.now() };
  })().finally(() => { running = null; });
  return running;
}

/** Kayıtlı en iyi hattı 24 saat daha uzatır (hız ölçmeden). */
async function apply(route) {
  const s = await session();
  await setRoute(s, route, 86400);
  return { ok: true, route, name: NAMES[route], at: Date.now() };
}

/** Sağlayıcının sunucusu bu ağda mı? (alan adı → IP → RIPE kaydı) */
const asnCache = new Map();
async function check(host) {
  host = String(host || '').replace(/^\w+:\/\//, '').replace(/[:/].*$/, '').trim().toLowerCase();
  if (!host) return { ok: false, host };
  if (asnCache.has(host)) return asnCache.get(host);
  let ip = host;
  if (!/^\d+\.\d+\.\d+\.\d+$/.test(host)) ip = (await dns.lookup(host, { family: 4 })).address;
  const j = await new Promise((resolve, reject) => {
    https.get({ host: 'stat.ripe.net', path: '/data/network-info/data.json?resource=' + encodeURIComponent(ip), timeout: 15000, headers: { 'user-agent': UA } }, (res) => {
      let b = ''; res.on('data', (c) => (b += c)); res.on('end', () => { try { resolve(JSON.parse(b)); } catch (e) { reject(e); } });
    }).on('error', reject).on('timeout', function () { this.destroy(new Error('zaman aşımı')); });
  });
  const asns = (j.data && j.data.asns) || [];
  const r = { ok: asns.includes(ASN), host, ip, asns };
  asnCache.set(host, r);
  return r;
}

/** /api/reroute?action=check|test|apply|reset */
async function handle(u, res) {
  const send = (code, o) => { res.writeHead(code, { 'content-type': 'application/json', 'cache-control': 'no-store' }); res.end(JSON.stringify(o)); };
  try {
    const a = u.searchParams.get('action');
    if (a === 'check') return send(200, await check(u.searchParams.get('host')));
    if (a === 'test') return send(200, await findBest());
    if (a === 'apply') return send(200, await apply(u.searchParams.get('route') || 'dynamic'));
    if (a === 'reset') return send(200, await apply('dynamic'));
    if (a === 'status') return send(200, { running: !!running });
    send(400, { error: 'bilinmeyen işlem' });
  } catch (e) { send(502, { error: e.message || String(e) }); }
}

module.exports = { handle, findBest, apply, check, measure, NAMES, ALL };
