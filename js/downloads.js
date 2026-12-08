/* İndirilenler: film/bölüm indirme, kayıtlar, çevrimdışı izleme. MIT Lisansı. */
'use strict';
(() => {
  const { $, el } = App;
  const KIND = { movie: '🎬 Film', episode: '🎞️ Bölüm', recording: '⏺ Kayıt' };
  const extOf = (url) => ((url.split(/[?#]/)[0].match(/\.(\w{2,4})$/) || [])[1] || 'mp4').toLowerCase();
  const MIME = { mp4: 'video/mp4', m4v: 'video/mp4', mkv: 'video/x-matroska', webm: 'video/webm', avi: 'video/x-msvideo', mov: 'video/quicktime', ts: 'video/mp2t' };
  let objUrl = null;

  const D = (App.downloads = {
    active: new Map(),

    async start(item) {
      if (/\.m3u8(\?|$)/i.test(item.url)) return App.toast('Bu içerik bir HLS akışı; doğrudan indirilemez. Oynatırken kayıt alabilirsiniz.');
      if ([...this.active.values()].some((a) => a.url === item.url)) return App.toast('Bu içerik zaten indiriliyor.');
      const ext = extOf(item.url);
      const a = { id: App.uid(), url: item.url, name: item.name, poster: item.poster || item.logo || '', kind: item.kind,
        got: 0, total: 0, ctrl: new AbortController(), ext };
      this.active.set(a.id, a); this.renderActive();
      App.toast(`İndirme başladı: ${item.name}`, { action: 'Göster', onAction: () => App.view.show('downloads') });
      if (navigator.storage && navigator.storage.persist) navigator.storage.persist().catch(() => {});
      try {
        const r = await App.net.fetch(item.url, { signal: a.ctrl.signal });
        a.total = Number(r.headers.get('content-length')) || 0;
        const reader = r.body.getReader(), chunks = [];
        let last = 0;
        for (;;) {
          const { done, value } = await reader.read();
          if (done) break;
          chunks.push(value); a.got += value.length;
          if (Date.now() - last > 400) { last = Date.now(); this.renderActive(); }
        }
        const type = MIME[ext] || r.headers.get('content-type') || 'video/mp4';
        await this.saveBlob({ name: a.name, kind: a.kind, blob: new Blob(chunks, { type }), poster: a.poster, ext });
        App.toast(`İndirme tamamlandı: ${a.name}`);
      } catch (e) {
        if (e.name === 'AbortError') App.toast('İndirme iptal edildi.');
        else App.toast('İndirilemedi: ' + e.message, { action: 'Tarayıcıyla indir', timeout: 12000, onAction: () => {
          el('a', { href: item.url, download: '', target: '_blank', rel: 'noopener' }).click();
        } });
      } finally { this.active.delete(a.id); this.renderActive(); }
    },

    async saveBlob({ name, kind, blob, poster = '', ext }) {
      ext ||= /mp4/.test(blob.type) ? 'mp4' : 'webm';
      try {
        await App.db.put('files', { id: App.uid(), name, kind, poster, ext, size: blob.size, type: blob.type, created: Date.now(), blob });
      } catch (e) {
        App.toast('Kaydedilemedi (depolama alanı dolu olabilir). Dosya bilgisayarınıza indiriliyor.');
        this.saveToDisk({ name, ext, blob });
      }
      this.render();
    },

    renderActive() {
      const box = $('#dlActive');
      box.replaceChildren(...[...this.active.values()].map((a) => {
        const f = a.total ? a.got / a.total : 0;
        return el('div', { class: 'dl' }, App.logo(a.poster, a.name),
          el('div', { class: 'row-text' }, el('b', {}, a.name),
            el('small', {}, `İndiriliyor… ${App.fmtSize(a.got)}${a.total ? ' / ' + App.fmtSize(a.total) + ` (%${Math.floor(f * 100)})` : ''}`),
            el('div', { class: 'progress' }, el('i', { style: `width:${a.total ? f * 100 : 5}%` }))),
          el('button', { class: 'btn danger', onclick: () => a.ctrl.abort() }, 'İptal'));
      }));
    },

    async render() {
      const files = (await App.db.all('files').catch(() => [])).sort((a, b) => b.created - a.created);
      $('#dlList').replaceChildren(...(files.length ? files.map((f) => el('div', { class: 'dl' }, App.logo(f.poster, f.name),
        el('div', { class: 'row-text' }, el('b', {}, f.name),
          el('small', {}, `${KIND[f.kind] || 'Dosya'} · ${App.fmtSize(f.size)} · ${App.fmtDay(f.created)} ${App.fmtTime(f.created)}`)),
        el('button', { class: 'btn primary', onclick: () => this.play(f) }, '▶ Oynat'),
        el('button', { class: 'btn', title: 'Bilgisayara kaydet', onclick: () => this.saveToDisk(f) }, '💾 Dosyaya kaydet'),
        el('button', { class: 'btn danger', onclick: async () => {
          if (!confirm(`"${f.name}" silinsin mi?`)) return;
          await App.db.del('files', f.id); this.render();
        } }, 'Sil')))
        : [el('div', { class: 'empty' }, 'Henüz indirilen içerik veya kayıt yok. Filmler ve Diziler bölümünden ⬇ ile indirebilir, canlı yayında ⏺ ile kayıt alabilirsiniz.')]));
      if (navigator.storage && navigator.storage.estimate) {
        const { usage, quota } = await navigator.storage.estimate();
        $('#storageInfo').textContent = `Kullanılan alan: ${App.fmtSize(usage)} / ${App.fmtSize(quota)}`;
      }
    },

    play(f) {
      if (objUrl) URL.revokeObjectURL(objUrl);
      objUrl = URL.createObjectURL(f.blob);
      App.player.play({ kind: f.kind === 'recording' ? 'recording' : 'download', id: f.id, name: f.name, url: objUrl, poster: f.poster, local: true }, { theater: true });
    },

    saveToDisk(f) {
      const u = URL.createObjectURL(f.blob);
      const name = (f.name || 'video').replace(/[\\/:*?"<>|]+/g, '_').slice(0, 120) + '.' + (f.ext || 'mp4');
      el('a', { href: u, download: name }).click();
      setTimeout(() => URL.revokeObjectURL(u), 60000);
    },
  });

  App.on('view', (v) => v === 'downloads' && D.render());
  window.addEventListener('beforeunload', (e) => {
    if (D.active.size || App.recorder.active) { e.preventDefault(); e.returnValue = ''; }
  });
})();
