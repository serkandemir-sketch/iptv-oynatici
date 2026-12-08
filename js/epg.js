/* TV rehberi (XMLTV). Büyük ve .gz sıkıştırılmış dosyaları akış hâlinde okur. MIT Lisansı. */
'use strict';
(() => {
  const H = 3600e3;
  const KEEP_PAST = 3 * H, KEEP_FUTURE = 4 * 24 * H, MAX_AGE = 12 * H;

  const ENT = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" };
  const decode = (s) => (s || '').replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1')
    .replace(/&(#x[0-9a-f]+|#\d+|\w+);/gi, (m, e) => e[0] === '#'
      ? String.fromCodePoint(e[1] === 'x' || e[1] === 'X' ? parseInt(e.slice(2), 16) : +e.slice(1))
      : ENT[e] ?? m).trim();
  const tag = (xml, name) => { const m = xml.match(new RegExp(`<${name}[^>]*>([\\s\\S]*?)</${name}>`)); return m ? decode(m[1]) : ''; };
  const attr = (xml, name) => { const m = xml.match(new RegExp(`\\b${name}="([^"]*)"`)); return m ? decode(m[1]) : ''; };

  function xmltvTime(s) {
    const m = (s || '').match(/(\d{4})(\d\d)(\d\d)(\d\d)(\d\d)(\d\d)?\s*([+-]\d{4})?/);
    if (!m) return NaN;
    const utc = Date.UTC(+m[1], m[2] - 1, +m[3], +m[4], +m[5], +(m[6] || 0));
    if (!m[7]) return utc;
    const off = (m[7][0] === '-' ? -1 : 1) * (+m[7].slice(1, 3) * 60 + +m[7].slice(3, 5));
    return utc - off * 60000;
  }

  const E = (App.epg = {
    byId: new Map(),   // küçük harfli epg kimliği → programlar (başlangıca göre sıralı)
    names: new Map(),  // normalleştirilmiş kanal adı → epg kimliği
    url: '', loadedAt: 0, loading: false, status: '',

    setStatus(s) { this.status = s; App.emit('epg-status', s); },

    async load(url, force = false) {
      const live = App.sources.data.live;
      const key = url + '|' + live.length;
      if (!url || !live.length) { this.byId.clear(); this.names.clear(); this.url = ''; this.setStatus(url ? '' : 'Rehber adresi yok.'); App.emit('epg'); return; }
      if (this.loading) return;
      if (!force) {
        const c = await App.db.get('kv', 'epg').catch(() => null);
        if (c && c.key === key && Date.now() - c.time < MAX_AGE) {
          const min = Date.now() - KEEP_PAST;
          this.byId = new Map(c.ids.map(([id, ps]) => [id, ps.filter((p) => p.e > min)]));
          this.names = new Map(c.names); this.url = url; this.loadedAt = c.time;
          this.setStatus(this.summary()); App.emit('epg'); return;
        }
      }
      this.loading = true; this.setStatus('Rehber indiriliyor…');
      try {
        await this.parse(url, live);
        this.url = url; this.loadedAt = Date.now();
        this.setStatus(this.summary()); App.emit('epg');
        App.db.put('kv', { key, time: this.loadedAt, ids: [...this.byId], names: [...this.names] }, 'epg').catch(() => {});
      } catch (e) {
        this.setStatus('Rehber yüklenemedi: ' + e.message);
      } finally { this.loading = false; }
    },

    summary() {
      let n = 0; for (const p of this.byId.values()) n += p.length;
      return n ? `${this.byId.size} kanal, ${n} program · ${App.fmtTime(this.loadedAt || Date.now())} güncellendi` : 'Rehberde bu listeye uyan kanal bulunamadı.';
    },

    async parse(url, live) {
      const wantIds = new Set(live.map((c) => c.epgId.toLowerCase()).filter(Boolean));
      const wantNames = new Set(live.map((c) => App.norm(c.name)).filter(Boolean));
      const keep = new Set(wantIds);
      const byId = new Map(), names = new Map();
      const min = Date.now() - KEEP_PAST, max = Date.now() + KEEP_FUTURE;

      const res = await App.net.fetch(url);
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
        if (!window.DecompressionStream) throw new Error('Tarayıcı .gz açamıyor');
        stream = stream.pipeThrough(new DecompressionStream('gzip'));
      }
      const tr = stream.pipeThrough(new TextDecoderStream()).getReader();

      const onChannel = (x) => {
        const id = attr(x, 'id').toLowerCase(); if (!id) return;
        for (const m of x.matchAll(/<display-name[^>]*>([\s\S]*?)<\/display-name>/g)) {
          const n = App.norm(decode(m[1]));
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
        const d = tag(x, 'desc'); if (d) p.d = d.slice(0, 600);
        const c = tag(x, 'category'); if (c) p.c = c;
        if (!byId.has(id)) byId.set(id, []);
        byId.get(id).push(p);
      };

      let buf = '', last = 0;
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
        if (Date.now() - last > 500) { last = Date.now(); this.setStatus(`Rehber işleniyor… ${App.fmtSize(bytes)}`); }
        if (done) break;
      }
      for (const ps of byId.values()) ps.sort((x, y) => x.s - y.s);
      this.byId = byId; this.names = names;
    },

    idFor(ch) {
      if (!ch) return '';
      const id = (ch.epgId || '').toLowerCase();
      if (id && this.byId.has(id)) return id;
      return this.names.get(App.norm(ch.name)) || '';
    },
    progs(ch) { return this.byId.get(this.idFor(ch)) || []; },
    nowNext(ch, t = Date.now()) {
      const ps = this.progs(ch);
      const i = ps.findIndex((p) => p.e > t);
      if (i < 0) return {};
      return ps[i].s <= t ? { cur: ps[i], next: ps[i + 1] } : { next: ps[i] };
    },
    /** Rehberde metin arar (ör. spor merkezinde takım adı). */
    search(words, from, to) {
      const out = [];
      const ws = words.map(App.norm).filter((w) => w.length >= 3);
      if (!ws.length) return out;
      for (const ch of App.sources.data.live) {
        for (const p of this.progs(ch)) {
          if (p.e < from || p.s > to) continue;
          const t = App.norm(p.t + ' ' + (p.d || ''));
          if (ws.some((w) => t.includes(w))) out.push({ ch, p });
        }
      }
      return out.sort((a, b) => a.p.s - b.p.s);
    },
  });

  App.on('data', () => E.load(App.sources.epgUrl()));
})();
