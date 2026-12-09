/* TV rehberi (XMLTV) okuyucu. Büyük ve .gz sıkıştırılmış dosyaları akış hâlinde okur.
 * Normalde ayrı bir iş parçacığında (Web Worker) çalışır: rehber yüklenirken program donmaz.
 * Bu mümkün değilse sayfanın içinde, araya ekran için boşluk bırakarak çalışır. MIT Lisansı. */
'use strict';
(() => {
  const H = 3600e3;
  const ENT = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" };
  const decode = (s) => (s || '').replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1')
    .replace(/&(#x[0-9a-f]+|#\d+|\w+);/gi, (m, e) => e[0] === '#'
      ? String.fromCodePoint(e[1] === 'x' || e[1] === 'X' ? parseInt(e.slice(2), 16) : +e.slice(1))
      : ENT[e] ?? m).trim();
  const tag = (xml, name) => { const m = xml.match(new RegExp(`<${name}[^>]*>([\\s\\S]*?)</${name}>`)); return m ? decode(m[1]) : ''; };
  const attr = (xml, name) => { const m = xml.match(new RegExp(`\\b${name}="([^"]*)"`)); return m ? decode(m[1]) : ''; };
  // core.js'teki App.norm ile aynı olmalı: rehberdeki kanal adları listedekilerle bu biçimde eşleştirilir
  const norm = (s) => (s || '').toLocaleLowerCase('tr').normalize('NFD').replace(/[̀-ͯ]/g, '')
    .replace(/\b(hd|fhd|uhd|4k|sd|hevc|h265|tr|turk)\b/g, '').replace(/[^a-z0-9]/g, '');

  function xmltvTime(s) {
    const m = (s || '').match(/(\d{4})(\d\d)(\d\d)(\d\d)(\d\d)(\d\d)?\s*([+-]\d{4})?/);
    if (!m) return NaN;
    const utc = Date.UTC(+m[1], m[2] - 1, +m[3], +m[4], +m[5], +(m[6] || 0));
    if (!m[7]) return utc;
    const off = (m[7][0] === '-' ? -1 : 1) * (+m[7].slice(1, 3) * 60 + +m[7].slice(3, 5));
    return utc - off * 60000;
  }

  /**
   * Rehberi indirir ve listedeki kanallara ait programları çıkarır.
   * o: { url, ids: listedeki epg kimlikleri, names: listedeki kanal adları, past, future (ms), descMax, proxied,
   *      status(bayt) — ilerleme, pause() — sayfa içinde çalışırken ekrana nefes aldırır }
   */
  async function parse(o) {
    const wantIds = new Set(o.ids.map((x) => (x || '').toLowerCase()).filter(Boolean));
    const wantNames = new Set(o.names.map(norm).filter(Boolean));
    const keep = new Set(wantIds);
    const byId = new Map(), names = new Map();
    const min = Date.now() - o.past, max = Date.now() + o.future;

    let res;
    try { res = await fetch(o.url); } catch (e) {
      if (e.name === 'AbortError') throw e;
      throw new Error(o.proxied ? 'Sunucuya ulaşılamadı.' : 'Erişim engellendi (CORS). Programı "node server.js" ile başlatırsanız bu sorun çözülür.');
    }
    if (!res.ok) throw new Error('Sunucu yanıtı: HTTP ' + res.status);
    const reader = res.body.getReader();
    const first = await reader.read();
    let bytes = first.value ? first.value.length : 0;
    let stream = new ReadableStream({
      start(c) { if (first.value) c.enqueue(first.value); if (first.done) c.close(); },
      async pull(c) {
        const { done, value } = await reader.read();
        if (done) return c.close();
        bytes += value.length; c.enqueue(value);
      },
      cancel() { reader.cancel(); },
    });
    const v = first.value;
    if (v && v[0] === 0x1f && v[1] === 0x8b) {
      if (!self.DecompressionStream) throw new Error('Tarayıcı .gz açamıyor');
      stream = stream.pipeThrough(new DecompressionStream('gzip'));
    }
    const tr = stream.pipeThrough(new TextDecoderStream()).getReader();

    const onChannel = (x) => {
      const id = attr(x, 'id').toLowerCase(); if (!id) return;
      for (const m of x.matchAll(/<display-name[^>]*>([\s\S]*?)<\/display-name>/g)) {
        const n = norm(decode(m[1]));
        if (n && wantNames.has(n)) { keep.add(id); if (!names.has(n)) names.set(n, id); }
      }
    };
    const onProg = (x) => {
      const head = x.slice(0, x.indexOf('>'));
      const id = attr(head, 'channel').toLowerCase();
      if (!keep.has(id)) return;
      const s = xmltvTime(attr(head, 'start')), e = xmltvTime(attr(head, 'stop')) || s + H;
      if (!(e > min && s < max)) return;
      const p = { s, e, t: tag(x, 'title') || 'Program' };
      const d = tag(x, 'desc'); if (d) p.d = d.slice(0, o.descMax || 600);
      const c = tag(x, 'category'); if (c) p.c = c;
      if (!byId.has(id)) byId.set(id, []);
      byId.get(id).push(p);
    };

    let buf = '', last = 0, slice = Date.now();
    for (;;) {
      const { done, value } = await tr.read();
      if (value) buf += value;
      let pos = 0;
      for (;;) {
        const a = buf.indexOf('<channel', pos), b = buf.indexOf('<programme', pos);
        const st = a < 0 ? b : b < 0 ? a : Math.min(a, b);
        if (st < 0) { pos = Math.max(pos, buf.length - 16); break; }
        const isCh = st === a;
        const endTag = isCh ? '</channel>' : '</programme>';
        const gt = buf.indexOf('>', st);
        if (gt < 0) { pos = st; break; }
        let end;
        if (buf[gt - 1] === '/') end = gt + 1; // kendiliğinden kapanan etiket
        else { end = buf.indexOf(endTag, gt); if (end < 0) { pos = st; break; } end += endTag.length; }
        (isCh ? onChannel : onProg)(buf.slice(st, end));
        pos = end;
      }
      buf = buf.slice(pos);
      if (o.status && Date.now() - last > 500) { last = Date.now(); o.status(bytes); }
      if (o.pause && Date.now() - slice > 25) { await o.pause(); slice = Date.now(); }
      if (done) break;
    }
    for (const ps of byId.values()) ps.sort((x, y) => x.s - y.s);
    return { byId, names };
  }

  if (typeof WorkerGlobalScope === 'undefined' || !(self instanceof WorkerGlobalScope)) {
    // Sayfanın içinde yüklendi: iş parçacığı kurulamazsa epg.js bunu kullanır
    App.xmltv = { parse, norm };
    return;
  }

  /* ---------- Ayrı iş parçacığı ---------- */
  let dbp;
  const db = () => (dbp ||= new Promise((res, rej) => {
    const r = indexedDB.open('iptv-player', 1);
    r.onupgradeneeded = () => { r.result.createObjectStore('kv'); r.result.createObjectStore('files', { keyPath: 'id' }); };
    r.onsuccess = () => res(r.result);
    r.onerror = () => rej(r.error);
  }));
  const kv = (mode, fn) => db().then((d) => new Promise((res, rej) => {
    const t = d.transaction('kv', mode); const q = fn(t.objectStore('kv'));
    t.oncomplete = () => res(q.result);
    t.onerror = t.onabort = () => rej(t.error);
  }));
  const post = (m) => self.postMessage(m);

  /** Sonucu küçük parçalar hâlinde gönderir: sayfa her parçayı ayrı ayrı alır, ekran takılmaz. */
  function send(ids, names, time, cached, past) {
    const min = Date.now() - past;
    let batch = [], n = 0;
    for (const [id, ps] of ids) {
      const left = ps.filter((p) => p.e > min);
      batch.push([id, left]); n += left.length + 1;
      if (n >= 2500) { post({ type: 'batch', ids: batch }); batch = []; n = 0; }
    }
    if (batch.length) post({ type: 'batch', ids: batch });
    post({ type: 'done', names, time, cached });
  }

  self.onmessage = async ({ data: m }) => {
    try {
      if (!m.force) {
        const c = await kv('readonly', (s) => s.get('epg')).catch(() => null);
        if (c && c.key === m.key && Date.now() - c.time < m.maxAge) return send(c.ids, c.names, c.time, true, m.past);
      }
      const { byId, names } = await parse({ ...m, status: (bytes) => post({ type: 'status', bytes }) });
      const time = Date.now(), ids = [...byId], nm = [...names];
      send(ids, nm, time, false, m.past);
      await kv('readwrite', (s) => s.put({ key: m.key, time, ids, names: nm }, 'epg')).catch(() => {});
      post({ type: 'saved' });
    } catch (e) {
      post({ type: 'error', message: (e && e.message) || String(e) });
    }
  };
})();
