/* Yol iyileştirme (bilgisayar): sağlayıcının sunucusu AS211484 ağındaysa her gün en hızlı hattı otomatik ayarlar.
   İşin kendisini yerel sunucu (reroute.js) yapar; burası zamanlama ve Ayarlar bölümüdür. MIT Lisansı. */
'use strict';
(() => {
  const { el } = App;
  const DAY = 864e5, REAPPLY = 20 * 36e5, RETEST = 7 * DAY;
  const R = (App.reroute = {
    get on() { return App.net.hasServer && !(App.tv && App.tv.on) && !(App.phone && App.phone.on) && !window.MimiIOS; },
    st() { return App.prefs.get('reroute', {}); },
    save(p) { App.prefs.set('reroute', { ...this.st(), ...p }); App.emit('reroute'); },
    host() { const l = App.sources.active; return l ? (l.server || l.url || '') : ''; },
    busy: false,
    async api(q) {
      const r = await fetch('api/reroute?' + q, { cache: 'no-store' });
      const j = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(j.error || 'HTTP ' + r.status);
      return j;
    },
    /** Etkin listenin sunucusu o ağda mı? */
    async check() {
      const h = this.host(); if (!h) return null;
      const s = this.st();
      if (s.host === h && s.checkedAt && Date.now() - s.checkedAt < 7 * DAY) return s.inNet;
      try { const r = await this.api('action=check&host=' + encodeURIComponent(h)); this.save({ host: h, inNet: !!r.ok, checkedAt: Date.now() }); return !!r.ok; }
      catch { return s.host === h ? s.inNet : null; }
    },
    async test(manual) {
      if (this.busy) return;
      this.busy = true; App.emit('reroute');
      if (manual) App.toast('En hızlı yol aranıyor… (1-2 dakika sürer, bu sırada yayın kısa takılabilir)', { timeout: 6000 });
      try {
        const r = await this.api('action=test');
        this.save({ best: r.best, name: r.name, speeds: r.speeds, testedAt: r.at, appliedAt: r.at, error: '' });
        App.toast(`Yol iyileştirme: en hızlı hat ${r.name} (${r.speeds[r.best] || 0} Mbit/sn).`, { timeout: 6000 });
      } catch (e) { this.save({ error: e.message, testedAt: Date.now() - RETEST + 6 * 36e5 }); if (manual) App.toast('Yol iyileştirme yapılamadı: ' + e.message); }
      finally { this.busy = false; App.emit('reroute'); }
    },
    async apply() {
      const s = this.st(); if (!s.best || this.busy) return;
      try { await this.api('action=apply&route=' + encodeURIComponent(s.best)); this.save({ appliedAt: Date.now(), error: '' }); }
      catch (e) { this.save({ error: e.message }); }
    },
    async reset() {
      try { await this.api('action=reset'); this.save({ best: null, name: null, speeds: null, appliedAt: 0, testedAt: 0, enabled: false }); App.toast('Yol normale döndürüldü, otomatik iyileştirme kapatıldı.'); }
      catch (e) { App.toast('Yapılamadı: ' + e.message); }
    },
    /** Yarım saatte bir: gerekiyorsa hız ölç (haftada bir, yayın yokken) veya hattı 24 saat uzat (her gün). */
    async tick() {
      if (!this.on || this.busy) return;
      const s = this.st();
      if (s.enabled === false) return;
      if (!(await this.check())) return;
      const idle = !App.player.item || App.player.video.paused;
      if (!s.best || !s.testedAt || Date.now() - s.testedAt > RETEST) { if (idle) await this.test(false); return; }
      if (!s.appliedAt || Date.now() - s.appliedAt > REAPPLY) await this.apply();
    },

    panel() {
      const s = this.st(), box = el('div', { class: 'panel', id: 'reroutePanel' }, el('h2', {}, '🛣️ Yol iyileştirme'));
      box.append(el('p', { class: 'small' }, 'Sağlayıcınızın sunucusu AS211484 ağındaysa (ör. up1.live), o ağın kendi "Reroute" aracıyla evinize en hızlı gelen uluslararası hat seçilir. ' +
        'Program bunu her gün kendiliğinden yeniler; hız ölçümü haftada bir, yayın izlemiyorken yapılır (her hatta 6 saniye).'));
      if (!this.on) { box.append(el('p', { class: 'muted small' }, 'Bu özellik yalnızca bilgisayar programında çalışır. Bilgisayar, TV ve evdeki Wi-Fi\'ye bağlı telefon aynı ev internetini kullandığı için bilgisayarda yapılan ayar onlarda da geçerlidir.')); return box; }
      const host = this.host();
      if (host && !(s.host === host && s.inNet != null) && !this.checking) {
        this.checking = true; this.check().finally(() => { this.checking = false; App.emit('reroute'); });
      }
      box.append(el('p', { class: 'small' }, host ? (s.host === host && s.inNet != null
        ? (s.inNet ? '✅ Sağlayıcınızın sunucusu bu ağda; özellik işe yarar.' : '➖ Sağlayıcınızın sunucusu bu ağda değil; bu özellik sizde işe yaramaz.')
        : 'Sağlayıcınızın sunucusu denetleniyor…') : 'Önce bir liste ekleyin.'));
      box.append(el('label', { class: 'chk' }, el('input', { type: 'checkbox', checked: s.enabled !== false, onchange: (e) => { this.save({ enabled: e.target.checked }); if (e.target.checked) this.tick(); } }),
        ' Her gün otomatik iyileştir'));
      if (s.best) {
        const sp = s.speeds || {};
        box.append(el('p', { class: 'small' }, `Seçili hat: `, el('b', {}, s.name || s.best),
          s.appliedAt ? ` · son yenileme ${App.fmtDay ? App.fmtDay(s.appliedAt) + ' ' : ''}${App.fmtTime(s.appliedAt)}` : ''),
        Object.keys(sp).length ? el('p', { class: 'muted small' }, 'Son ölçüm: ' + Object.entries(sp).sort((a, b) => b[1] - a[1]).map(([k, v]) => `${(App.rerouteNames || {})[k] || k} ${v} Mbit/sn`).join(' · ')) : '');
      }
      if (s.error) box.append(el('p', { class: 'warn small' }, 'Son deneme başarısız: ' + s.error));
      box.append(el('div', { class: 'm-actions' },
        el('button', { class: 'btn primary', disabled: this.busy || s.inNet === false, onclick: () => this.test(true) }, this.busy ? '⏳ Ölçülüyor…' : 'Şimdi en hızlı yolu bul'),
        s.best && el('button', { class: 'btn', onclick: () => this.reset() }, 'Normale döndür')));
      return box;
    },
  });
  App.rerouteNames = { dynamic: 'Otomatik', 'ix5-cogent': 'Cogent (IX5)', 'ix5-level3': 'Lumen (IX5)', 'ix5-arelion': 'Arelion (IX5)', 'haa-interlink': 'Inter.link (IMDC)',
    'haa-arelion': 'Arelion (IMDC)', 'haa-level3': 'Lumen (IMDC)', 'haa-cogent': 'Cogent (IMDC)', 'haa-ntt': 'NTT (IMDC)', 'nik-arelion': 'Arelion (Nikhef)',
    'nik-ntt': 'NTT (Nikhef)', 'nik-cogent': 'Cogent (Nikhef)', 'nik-level3': 'Lumen (Nikhef)', 'nik-interlink': 'Inter.link (Nikhef)' };

  let started = false;
  const start = () => { if (started) return; started = true; setTimeout(() => R.tick(), 20000); setInterval(() => R.tick(), 30 * 60e3); };
  App.on('data', start);
  App.on('reroute', () => { const p = document.getElementById('reroutePanel'); if (p && App.view.current === 'settings') p.replaceWith(R.panel()); });
  App.on('lists', () => { if (R.on) R.check().then(() => App.emit('reroute')); });
})();
