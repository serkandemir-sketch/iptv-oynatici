/* TV rehberi (XMLTV): yükleme, önbellek ve sorgular. Dosyayı okuma işi epg-worker.js'te. MIT Lisansı. */
'use strict';
(() => {
  const H = 3600e3;
  const KEEP_PAST = 3 * H, KEEP_FUTURE = 4 * 24 * H, MAX_AGE = 12 * H;
  const idCache = new WeakMap(); // kanal → [rehber sürümü, epg kimliği]: her çizimde ad eşleştirmeyi yeniden yapmamak için

  const E = (App.epg = {
    byId: new Map(),   // küçük harfli epg kimliği → programlar (başlangıca göre sıralı)
    names: new Map(),  // normalleştirilmiş kanal adı → epg kimliği
    url: '', loadedAt: 0, loading: false, status: '',

    setStatus(s) { this.status = s; App.emit('epg-status', s); },

    gen: 0, ver: 0, worker: null,

    /** Rehberi yükler: önce kayıtlı kopyaya bakar, eskiyse yeniden indirir. Yeni bir çağrı öncekini iptal eder. */
    async load(url, force = false) {
      const live = App.sources.data.live, gen = ++this.gen;
      this.stop();
      if (!url || !live.length) { this.loading = false; this.apply(new Map(), new Map(), '', 0); this.setStatus(url ? '' : 'Rehber adresi yok.'); return; }
      const job = {
        url: new URL(App.net.wrap(url), location.href).href, key: url + '|' + live.length, force,
        ids: live.map((c) => c.epgId || ''), names: live.map((c) => c.name),
        // TV'de bellek az: 2 gün ve kısa açıklamalar yeter (kanal listesindeki rehber 30 saati gösterir)
        past: KEEP_PAST, future: App.tv.on ? 2 * 24 * H : KEEP_FUTURE, descMax: App.tv.on ? 300 : 600,
        maxAge: MAX_AGE, proxied: App.net.useProxy,
      };
      this.loading = true;
      try {
        const r = await this.run(job, gen);
        if (gen !== this.gen) return;
        this.loading = false;
        this.apply(r.byId, r.names, url, r.time);
      } catch (e) {
        if (gen !== this.gen) return;
        this.loading = false;
        this.setStatus('Rehber yüklenemedi: ' + e.message);
      }
    },
    stop() { if (this.worker) { this.worker.terminate(); this.worker = null; } },
    apply(byId, names, url, time) {
      this.byId = byId; this.names = names; this.url = url; this.loadedAt = time; this.ver++;
      if (url) this.setStatus(this.summary());
      App.emit('epg');
    },

    /** Ayrı iş parçacığında çalıştırır; kurulamazsa sayfanın içinde. */
    run(job, gen) {
      let w = null;
      try { if (window.Worker && location.protocol !== 'file:') w = new Worker('js/epg-worker.js'); } catch { w = null; }
      if (!w) return this.inPage(job, gen);
      this.worker = w;
      return new Promise((resolve, reject) => {
        const byId = new Map(); let heard = false;
        const end = () => { w.terminate(); if (this.worker === w) this.worker = null; };
        w.onmessage = ({ data: m }) => {
          heard = true;
          if (m.type === 'status') { if (gen === this.gen) this.setStatus(`Rehber işleniyor… ${App.fmtSize(m.bytes)}`); }
          else if (m.type === 'batch') for (const [id, ps] of m.ids) byId.set(id, ps);
          else if (m.type === 'done') { if (m.cached) end(); else if (gen === this.gen) this.setStatus('Rehber hazırlanıyor…'); resolve({ byId, names: new Map(m.names), time: m.time }); }
          else if (m.type === 'saved') end();
          else if (m.type === 'error') { end(); reject(new Error(m.message)); }
        };
        w.onerror = (e) => {
          e.preventDefault(); end();
          if (heard) reject(new Error(e.message || 'Rehber okunamadı'));
          else this.inPage(job, gen).then(resolve, reject); // iş parçacığı hiç açılamadı
        };
        if (!job.force) this.setStatus('Rehber yükleniyor…'); else this.setStatus('Rehber indiriliyor…');
        w.postMessage(job);
      });
    },
    async inPage(job, gen) {
      if (!job.force) {
        const c = await App.db.get('kv', 'epg').catch(() => null);
        if (c && c.key === job.key && Date.now() - c.time < job.maxAge) {
          const min = Date.now() - job.past;
          return { byId: new Map(c.ids.map(([id, ps]) => [id, ps.filter((p) => p.e > min)])), names: new Map(c.names), time: c.time };
        }
      }
      this.setStatus('Rehber indiriliyor…');
      const r = await App.xmltv.parse({ ...job,
        status: (b) => { if (gen === this.gen) this.setStatus(`Rehber işleniyor… ${App.fmtSize(b)}`); },
        pause: () => new Promise((res) => setTimeout(res, 0)) });
      const time = Date.now();
      App.db.put('kv', { key: job.key, time, ids: [...r.byId], names: [...r.names] }, 'epg').catch(() => {});
      return { byId: r.byId, names: r.names, time };
    },

    summary() {
      let n = 0; for (const p of this.byId.values()) n += p.length;
      return n ? `${this.byId.size} kanal, ${n} program · ${App.fmtTime(this.loadedAt || Date.now())} güncellendi` : 'Rehberde bu listeye uyan kanal bulunamadı.';
    },

    idFor(ch) {
      if (!ch) return '';
      const c = idCache.get(ch);
      if (c && c[0] === this.ver) return c[1];
      const id = (ch.epgId || '').toLowerCase();
      const r = id && this.byId.has(id) ? id : this.names.get(App.norm(ch.name)) || '';
      idCache.set(ch, [this.ver, r]);
      return r;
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
