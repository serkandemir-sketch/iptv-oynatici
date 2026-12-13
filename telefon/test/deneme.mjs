// Sanal telefonda uçtan uca deneme: node telefon/test/deneme.mjs <apk klasörü> <ekran görüntüsü klasörü>
// Bilgisayardan liste alma, kanal açma (MP2/AC-3/HLS), kaydırarak kanal değiştirme, kanal listesi, küçük pencere,
// filmde kalınan yer, otomatik güncelleme ve asıl (imzalı) uygulamanın açılması denenir. Başarısız adım varsa 1 ile çıkar.
import { execFileSync } from 'node:child_process';
import { createServer } from 'node:http';
import { createReadStream, existsSync, mkdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const [APKS, SHOTS] = process.argv.slice(2);
const here = dirname(fileURLToPath(import.meta.url));
const MEDIA = join(here, 'media'), PKG = 'com.marcopasa.mimitv', PORT = 8099, BASE = `http://10.0.2.2:${PORT}`;
const VERSION = JSON.parse(readFileSync(join(here, '../../package.json'), 'utf8')).version;
mkdirSync(SHOTS, { recursive: true });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const adb = (...a) => execFileSync('adb', a, { encoding: 'utf8', maxBuffer: 64e6, timeout: 180000 });
const sh = (c) => adb('shell', c);
const tryDo = (f, d = '') => { try { return f(); } catch { return d; } };
let n = 0;
const shot = (name) => writeFileSync(join(SHOTS, `${String(++n).padStart(2, '0')}-${name}.png`), execFileSync('adb', ['exec-out', 'screencap', '-p'], { maxBuffer: 64e6, timeout: 60000 }));

/* ---------- Deneme yayınlarını ve sahte sürüm sayfasını sunan sunucu ---------- */
const requests = [];
const TYPES = { ts: 'video/mp2t', m3u8: 'application/vnd.apple.mpegurl', mp4: 'video/mp4', apk: 'application/vnd.android.package-archive' };
createServer((q, s) => {
  const p = new URL(q.url, BASE).pathname; requests.push(p);
  if (p === '/latest.json') {
    const size = statSync(join(APKS, 'yeni.apk')).size;
    s.setHeader('content-type', 'application/json');
    // TV dosyası da var: telefon uygulaması onu değil, kendi dosyasını seçmeli
    return s.end(JSON.stringify({ tag_name: 'v' + VERSION, body: '', assets: [
      { name: 'IPTV-Oynatici-TV.apk', size: 10, browser_download_url: `${BASE}/tv.apk` },
      { name: 'MimiTV-Telefon.APK', size, browser_download_url: `${BASE}/yeni.apk` }] }));
  }
  const f = p === '/yeni.apk' ? join(APKS, 'yeni.apk') : join(MEDIA, p.slice(1));
  if (p.includes('..') || !existsSync(f) || !statSync(f).isFile()) { s.statusCode = 404; return s.end(); }
  const size = statSync(f).size, m = /bytes=(\d+)-(\d*)/.exec(q.headers.range || '');
  const a = m ? +m[1] : 0, b = m && m[2] ? +m[2] : size - 1;
  s.writeHead(m ? 206 : 200, { 'content-type': TYPES[f.split('.').pop().toLowerCase()] || 'application/octet-stream', 'content-length': b - a + 1, 'accept-ranges': 'bytes', ...(m && { 'content-range': `bytes ${a}-${b}/${size}` }) });
  createReadStream(f, { start: a, end: b }).pipe(s).on('error', () => {});
}).listen(PORT);

/* ---------- Uygulamanın sayfasına bağlanma (Chrome DevTools) ---------- */
let ws = null, id = 0; const wait = new Map();
async function connect() {
  if (ws) { try { ws.close(); } catch {} ws = null; }
  for (let i = 0; i < 60; i++) {
    try {
      const pid = sh(`pidof ${PKG}`).trim();
      adb('forward', 'tcp:9333', `localabstract:webview_devtools_remote_${pid}`);
      const page = (await (await fetch('http://127.0.0.1:9333/json')).json()).find((x) => x.type === 'page' && x.url.includes('127.0.0.1'));
      if (page) {
        ws = new WebSocket(page.webSocketDebuggerUrl);
        await new Promise((ok, no) => { ws.onopen = ok; ws.onerror = no; });
        ws.onmessage = (e) => { const j = JSON.parse(e.data); const w = wait.get(j.id); if (w) { wait.delete(j.id); w(j); } };
        if (await js("!!(window.App && App.phone && App.settings && App.sources && App.net.hasServer && document.readyState === 'complete')")) { await sleep(1500); return; } // başlangıç bitsin
      }
    } catch {}
    await sleep(1000);
  }
  throw new Error('Sayfaya bağlanılamadı');
}
async function js(code) {
  const i = ++id;
  const r = await new Promise((ok, no) => {
    wait.set(i, ok); setTimeout(() => no(new Error('JS yanıt vermedi: ' + code.slice(0, 80))), 15000);
    ws.send(JSON.stringify({ id: i, method: 'Runtime.evaluate', params: { expression: code, awaitPromise: true, returnByValue: true } }));
  });
  if (r.result.exceptionDetails) throw new Error('JS hatası: ' + JSON.stringify(r.result.exceptionDetails.exception?.description || r.result.exceptionDetails.text));
  return r.result.result.value;
}
async function until(what, f, ms = 30000) {
  const t = Date.now(); let last;
  while (Date.now() - t < ms) { try { last = await f(); if (last) return last; } catch (e) { last = e.message; } await sleep(700); }
  throw new Error(`${what} (son durum: ${JSON.stringify(last)})`);
}

/* ---------- Yardımcılar ---------- */
const log = () => sh('logcat -d -s MimiPlayer:*');
const clearLog = () => adb('logcat', '-c');
const top = () => sh('dumpsys activity activities').split('\n').filter((l) => /ResumedActivity/.test(l)).join(' ');
const size = () => { // o anki yöne göre ekran boyu
  const m = /cur=(\d+)x(\d+)/.exec(sh('dumpsys window displays')); return [+m[1], +m[2]];
};
const tap = (x, y) => sh(`input tap ${Math.round(x)} ${Math.round(y)}`);
const ui = () => { tryDo(() => sh('uiautomator dump /sdcard/u.xml')); return tryDo(() => sh('cat /sdcard/u.xml')); };
function find(xml, re) {
  for (const m of xml.matchAll(/<node [^>]*>/g)) {
    const t = (/ text="([^"]*)"/.exec(m[0]) || [])[1] || '', d = (/content-desc="([^"]*)"/.exec(m[0]) || [])[1] || '';
    const b = /bounds="\[(-?\d+),(-?\d+)\]\[(-?\d+),(-?\d+)\]"/.exec(m[0]);
    if (b && (re.test(t) || re.test(d))) return [(+b[1] + +b[3]) / 2, (+b[2] + +b[4]) / 2];
  }
  return null;
}
async function tapOn(re, what, before) {
  const p = await until(`${what} bulunamadı`, async () => { if (before) await before(); return find(ui(), re); }, 40000);
  tap(...p);
}
/** Oynatıcı düğmeleri 4 sn sonra gizlenir: görünmüyorsa ekrana dokun. */
const showControls = async () => { if (!find(ui(), /^Kapat$/)) { const [w, h] = size(); tap(w / 2, h * 0.3); await sleep(700); } };
/** Oynatıcının üst düğmesine basar. Ekran okuma (uiautomator) yavaş, düğmeler ise 4 sn'de gizlenir: önce yerini öğren, sonra göster ve hemen bas. */
async function playerBtn(re, what) {
  const p = await until(`${what} bulunamadı`, async () => { await showControls(); return find(ui(), re); }, 40000);
  await sleep(6000); const [w, h] = size(); tap(w / 2, h * 0.3); await sleep(900); tap(...p);
}
/** Küçük penceredeki oynatıcının [genişlik, yükseklik] ölçüsü; küçük pencere yoksa null. */
function pip() {
  const d = sh('dumpsys activity activities');
  for (const b of d.split(/\n(?=\s*\* Task\{)/)) if (/mode=pinned|WindowingMode=pinned/i.test(b) && b.includes('PlayerActivity')) {
    const m = /mBounds=Rect\((-?\d+), (-?\d+) - (-?\d+), (-?\d+)\)/.exec(b) || /bounds=\[(-?\d+),(-?\d+)\]\[(-?\d+),(-?\d+)\]/i.exec(b);
    return m ? [m[3] - m[1], m[4] - m[2]] : [0, 0];
  }
  return null;
}
const frame = (name, after = 0) => until(`"${name}" görüntüsü gelmedi`, () => { const m = [...log().matchAll(/FRAME (.+) @(\d+)/g)].filter((x) => x[1] === name); return m.length > after && m.at(-1); }, 45000);

const results = []; let failed = 0;
async function step(name, f) {
  const t = Date.now();
  try { const info = await f(); results.push(`✅ ${name}${info ? ' — ' + info : ''}`); console.log(results.at(-1), `(${Math.round((Date.now() - t) / 1000)} sn)`); }
  catch (e) { failed++; results.push(`❌ ${name} — ${e.message}`); console.log(results.at(-1)); tryDo(() => shot('HATA'));
    // Sanal telefonun kendisi kapandıysa kalan adımlar anlamsız (adb sonsuza dek bekler)
    if (!tryDo(() => execFileSync('adb', ['get-state'], { encoding: 'utf8', timeout: 15000 })).includes('device')) { console.log('SANAL TELEFON KAPANDI: uygulama hatası değil, denemeyi yeniden çalıştırın'); process.exit(1); }
  }
}
const eq = (a, b, m) => { if (a !== b) throw new Error(`${m}: beklenen ${JSON.stringify(b)}, gelen ${JSON.stringify(a)}`); };

/* ---------- Deneme ---------- */
const LIST = `#EXTM3U
#EXTINF:-1 tvg-id="k1" tvg-chno="1" group-title="Deneme",Kanal MP2
${BASE}/k1.ts
#EXTINF:-1 tvg-id="k2" tvg-chno="2" group-title="Deneme",Kanal AC3
${BASE}/k2.ts
#EXTINF:-1 tvg-id="k3" tvg-chno="3" group-title="Deneme",Kanal HLS
${BASE}/k3.m3u8
#EXTINF:-1 group-title="Filmler",Deneme Filmi (2024)
${BASE}/film.mp4
`;
const BACKUP = JSON.stringify({ app: 'iptv-player', version: '2.7.5', prefs: { 'iptv.favs': JSON.stringify([`live:${BASE}/k3.m3u8`]), 'iptv.view': '"movies"' },
  lists: [{ id: 'deneme', name: 'Deneme', type: 'm3u', text: LIST, epgUrl: '' }] });

tryDo(() => sh('settings put system accelerometer_rotation 0')); tryDo(() => sh('settings put secure immersive_mode_confirmations confirmed'));
const launch = (extra = '') => sh(`am start -W -n ${PKG}/.MainActivity ${extra}`);

await step('Kurulum ve ilk açılış', async () => {
  adb('install', '-r', join(APKS, 'eski.apk')); clearLog(); launch(`--es updateApi ${BASE}/latest.json`); await connect();
  eq(await js('MimiPhone.version()'), '0.0.1', 'sürüm'); eq(await js('App.net.hasServer'), true, 'yerel sunucu');
  eq(await js('typeof window.AndroidTV'), 'undefined', 'TV modu kapalı olmalı');
  await until('"Bilgisayardan liste al" penceresi açılmadı', () => js("document.querySelector('#modal').open && /PIN/.test(document.querySelector('#modal').textContent)"));
  await sleep(1500); shot('ilk-acilis');
  return 'WebView ' + (await js('(navigator.userAgent.match(/Chrome\\/(\\d+)/)||[])[1]'));
});

await step('Bilgisayardan liste alma (yanlış PIN reddedilir, doğru PIN ile gelir, sonra kapı kapanır)', async () => {
  adb('forward', 'tcp:18600', 'tcp:38517');
  const hello = await (await fetch('http://127.0.0.1:18600/api/hello')).json();
  eq(hello.app, 'iptv-oynatici-tv', 'tanıtım'); eq(hello.open, false, 'PIN zorunlu');
  const pin = await js("document.querySelector('.tv-code b').textContent");
  const send = (p) => fetch(`http://127.0.0.1:18600/api/import?pin=${p}`, { method: 'POST', body: BACKUP });
  eq((await send(pin === '1234' ? '4321' : '1234')).status, 403, 'yanlış PIN');
  eq((await fetch('http://127.0.0.1:18600/proxy?url=http://example.com')).status, 403, 'ağdan vekil sunucu kullanımı');
  eq((await send(pin)).status, 200, 'doğru PIN');
  await sleep(4000); await connect();
  await until('kanallar yüklenmedi', async () => (await js('App.sources.data.live.length')) === 3);
  eq(await js('App.favs.set.size'), 1, 'favoriler');
  eq(await js("document.querySelector('#modal').open"), false, 'pencere');
  if (await tryFetch('http://127.0.0.1:18600/api/hello')) throw new Error('aktarım kapısı açık kaldı');
  await sleep(1000); shot('kanal-listesi');
});
async function tryFetch(u, o) { try { const r = await fetch(u, { ...o, signal: AbortSignal.timeout(4000) }); return r.status; } catch { return 0; } }

await step('Yerel sunucuyu başka siteler kullanamaz', async () => {
  const port = await js('location.port'); adb('forward', `tcp:${port}`, `tcp:${port}`);
  eq(await tryFetch(`http://127.0.0.1:${port}/api/ping`), 200, 'kendi sayfası');
  eq(await tryFetch(`http://127.0.0.1:${port}/api/ping`, { headers: { origin: 'https://kotu.example' } }), 403, 'başka site');
});

await step('Kanal açma: MPEG-TS + MP2 ses', async () => {
  clearLog();
  const r = await js("(()=>{const b=[...document.querySelectorAll('#liveList .lt-row')].find(x=>/Kanal MP2/.test(x.textContent)).getBoundingClientRect();return {x:(b.left+90)*devicePixelRatio,y:(b.top+b.height/2)*devicePixelRatio}})()");
  const bar = statusBar(); tap(r.x, r.y + bar); // gerçek dokunuş
  await frame('Kanal MP2'); await sleep(2500); shot('oynatici-mp2');
  const a = /AUDIO (\S+)/.exec(log()); if (!a) throw new Error('ses çözücü açılmadı'); return 'ses: ' + a[1];
});
function statusBar() { const m = /statusBars.*?frame=\[0,0\]\[\d+,(\d+)\]/.exec(sh('dumpsys window windows | grep -i -A0 "statusBars" | head -n 20')); if (m) return +m[1]; const d = +(/density: (\d+)/.exec(sh('wm density')) || [0, 420])[1]; return Math.round(24 * d / 160); }

await step('Sola kaydırınca sonraki kanal (AC-3 ses)', async () => {
  clearLog(); const [w, h] = size(); sh(`input swipe ${w * 0.8 | 0} ${h / 2 | 0} ${w * 0.2 | 0} ${h / 2 | 0} 150`);
  await frame('Kanal AC3'); await sleep(1500); const a = /AUDIO (\S+)/.exec(log()); if (!a) throw new Error('ses çözücü açılmadı');
  return 'ses: ' + a[1];
});

await step('Yavaş kaydırma da sayılır: sağa, önceki kanal', async () => {
  clearLog(); const [w, h] = size(); sh(`input swipe ${w * 0.25 | 0} ${h / 2 | 0} ${w * 0.7 | 0} ${h / 2 | 0} 1500`); await frame('Kanal MP2');
});

await step('Kanal listesinden seçme (HLS)', async () => {
  clearLog(); await playerBtn(/^Kanal listesi$/, 'kanal listesi düğmesi'); await sleep(800); shot('oynatici-kanal-listesi');
  await tapOn(/Kanal HLS/, 'listedeki kanal'); await frame('Kanal HLS');
});

await step('Yan çevirme', async () => {
  const [sw, sh2] = size(), dpi = +/(\d+)\s*$/.exec(sh('wm density').trim())[1];
  if (Math.min(sw, sh2) * 160 / dpi >= 600) { // tablet: düğme olmamalı, görüntü ekranın bütün enini kullanmalı
    await until('oynatıcı düğmeleri görünmedi', async () => { await showControls(); const x = ui(); if (!find(x, /^Kanal listesi$/)) return false; if (find(x, /^Ekranı çevir$/)) throw new Error('tablette çevirme düğmesi var'); return true; });
    shot('oynatici-tablet'); return 'tablette düğme yok, yön cihazdan';
  }
  const before = size(); await playerBtn(/^Ekranı çevir$/, 'çevirme düğmesi'); await sleep(2500);
  const after = size(); if ((before[0] > before[1]) === (after[0] > after[1])) throw new Error(`ekran dönmedi ${before} → ${after}`);
  await showControls(); shot('oynatici-dondurulmus');
});

await step('Ev tuşu: küçük pencerede devam, tıklayınca geri', async () => {
  const full = size(); sh('input keyevent HOME');
  let last; const b = await until('küçük pencere açılmadı', () => { const x = pip(); const ok = x && x[0] > 0 && x[0] < full[0] * 0.8 && x[1] < full[1] * 0.8; last = x; return ok && x; }, 20000).catch((e) => { shot('kucuk-pencere-HATA'); writeFileSync(join(SHOTS, 'pip.txt'), sh('dumpsys activity activities')); throw new Error(e.message + ' ölçü: ' + last); });
  await sleep(3000); shot('kucuk-pencere');
  sh(`am start -n ${PKG}/.MainActivity`); await sleep(2000); clearLog();
  await js("App.player.play(App.sources.data.live[1])"); await frame('Kanal AC3'); await sleep(1500);
  if (!/PlayerActivity/.test(top())) throw new Error('oynatıcı öne gelmedi: ' + top());
  // Asıl ölçü: oynatıcı düğmeleri geri geldi ve ekranı kaplıyor (uygulama küçük pencereden çıktığını ancak sistem haber verince bilir)
  await until('küçük pencereden çıkılmadı', async () => { await showControls(); const p = find(ui(), /^Kanal listesi$/); return p && p[0] > size()[0] * 0.8; }, 40000)
    .catch((e) => { writeFileSync(join(SHOTS, 'pip-cikis.txt'), sh('dumpsys activity activities')); throw e; });
  const left = pip(); if (left) writeFileSync(join(SHOTS, 'pip-cikis.txt'), sh('dumpsys activity activities'));
  return `pencere ${b.join('x')}, ekran ${full.join('x')}`;
});

await step('Ekran kapanınca yayın kesilir, açılınca sürer', async () => {
  clearLog(); sh('input keyevent SLEEP'); await sleep(3000); sh('input keyevent WAKEUP'); sh('wm dismiss-keyguard'); await frame('Kanal AC3');
});

await step('Geri tuşu: listeye dönülür, son kanal kaydedilir', async () => {
  sh('input keyevent BACK'); await until('ana ekrana dönülmedi', () => /MainActivity/.test(top()));
  await until('son kanal kaydedilmedi', async () => (await js("App.prefs.get('lastLive')")) === `${BASE}/k2.ts`);
});

await step('Film: kalınan yerden devam ve kaydetme', async () => {
  clearLog(); await js(`App.prefs.set('progress', {'${BASE}/film.mp4': {t: 100, d: 300, at: Date.now()}})`);
  await js("App.player.play(App.sources.data.movies[0])");
  const m = await frame('Deneme Filmi (2024)'); if (+m[2] < 95000 || +m[2] > 115000) throw new Error('yanlış yerden başladı: ' + m[2]);
  await sleep(3000); const [w, h] = size(); sh(`input tap ${w * 0.8 | 0} ${h * 0.4 | 0} & input tap ${w * 0.8 | 0} ${h * 0.4 | 0}`); await sleep(1500);
  await showControls(); shot('oynatici-film'); sh('input keyevent BACK');
  const t = await until('kalınan yer kaydedilmedi', async () => { const p = await js(`(App.prefs.get('progress',{})['${BASE}/film.mp4']||{}).t`); return p > 102 && p; });
  return `${Math.round(t)}. saniye`;
});

await step('Sayfalar', async () => {
  for (const v of ['movies', 'settings']) { await js(`App.view.show('${v}')`); await sleep(1200); shot('sayfa-' + v); }
  eq(await js("[...document.querySelectorAll('#settings h2')].some(x=>/Telefon uygulaması/.test(x.textContent))"), true, 'telefon ayarları');
  sh('input keyevent BACK'); await until('geri tuşu kanal listesine dönmedi', async () => (await js('App.view.current')) === 'live');
});

await step('Otomatik güncelleme: kendi dosyasını bulur, indirir, kurar; listeler kalır', async () => {
  sh(`appops set ${PKG} REQUEST_INSTALL_PACKAGES allow`);
  await js('MimiPhone.checkUpdate()');
  await until('yeni sürüm bulunmadı', () => js('!!App.phone.update')); eq(await js('App.phone.update.version'), VERSION, 'bulunan sürüm'); shot('guncelleme-var');
  await js('MimiPhone.installUpdate()');
  // Yalnızca sistemin yükleme ekranındaki düğme (uygulamanın kendi "Güncelle" düğmesi değil: ona dokunmak yükleme ekranını kapatır)
  await tapOn(/^(Update|Install)$/, 'yükleme ekranı'); shot('guncelleme-yukleme');
  await until('güncelleme kurulmadı', () => sh(`dumpsys package ${PKG} | grep versionName`).includes(VERSION), 90000);
  if (requests.includes('/tv.apk')) throw new Error('TV dosyasını indirdi');
  await sleep(2000); tryDo(() => sh('input keyevent HOME')); launch(); await connect();
  eq(await js('MimiPhone.version()'), VERSION, 'yeni sürüm');
  await until('listeler kayboldu', async () => (await js('App.sources.data.live.length')) === 3); await sleep(2000); shot('guncelleme-sonrasi');
});

await step('Asıl (imzalı) uygulama açılır ve çökmez', async () => {
  adb('uninstall', PKG); adb('install', join(APKS, 'MimiTV-Telefon.APK')); clearLog(); launch(); await sleep(9000); shot('asil-uygulama');
  if (!/MainActivity/.test(top())) throw new Error('ekran açık değil: ' + top());
  const crash = sh('logcat -d -b crash'); if (crash.includes(PKG)) throw new Error('çökme: ' + crash.slice(0, 600));
});

tryDo(() => writeFileSync(join(SHOTS, 'log.txt'), sh('logcat -d -t 4000')));
writeFileSync(join(SHOTS, 'sonuc.txt'), results.join('\n') + '\n');
console.log('\n' + results.join('\n') + `\n\n${failed ? failed + ' adım BAŞARISIZ' : 'Hepsi başarılı'}`);
process.exit(failed ? 1 : 0);
