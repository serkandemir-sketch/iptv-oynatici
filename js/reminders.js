/* Program hatırlatıcıları, bildirimler ve zamanlanmış kayıtlar. MIT Lisansı.
 * Not: Bir web uygulaması yalnızca açıkken çalışabilir; program sekmesi açık kalmalıdır. */
'use strict';
(() => {
  const { el } = App;
  const hm = (t) => { const d = new Date(t); return d.getHours() * 60 + d.getMinutes(); };
  const R = (App.reminders = {
    list: App.prefs.get('reminders', []),
    save() { App.prefs.set('reminders', this.list); App.emit('reminders'); },
    find(ch, p) { return this.list.find((r) => r.url === ch.url && r.s === p.s); },
    has(ch, p) { const r = this.find(ch, p); return r ? r.type : false; },

    add(ch, p, type) {
      this.list = this.list.filter((r) => !(r.url === ch.url && r.s === p.s));
      this.list.push({ id: App.uid(), type, url: ch.url, ch: ch.name, logo: ch.logo || '', title: p.t, s: p.s, e: p.e });
      this.save();
      if (window.Notification && Notification.permission === 'default') Notification.requestPermission().catch(() => {});
      App.toast(type === 'record'
        ? `Zamanlı kayıt ayarlandı: ${p.t} (${App.fmtTime(p.s)}–${App.fmtTime(p.e)}). Program açık kalmalıdır.`
        : `Hatırlatıcı kuruldu: ${p.t}, ${App.fmtDay(p.s)} ${App.fmtTime(p.s)}`);
      this.tick();
    },
    remove(ch, p) { const r = this.find(ch, p); if (r) this.skip(r); this.list = this.list.filter((x) => !(x.url === ch.url && x.s === p.s)); this.save(); },
    removeId(id) { const r = this.list.find((x) => x.id === id); if (r) this.skip(r); this.list = this.list.filter((x) => x.id !== id); this.save(); },
    /** Tekrarlayan kayıttan gelen tek bir yayın kaldırılırsa bir daha eklenmesin. */
    skip(r) {
      if (!r.rule) return;
      const rules = this.rules(), x = rules.find((q) => q.id === r.rule);
      if (x) { x.skip = [...(x.skip || []).filter((s) => s > Date.now() - 864e5), r.s]; App.prefs.set('recRules', rules); }
    },

    /* ---------- Tekrarlayan kayıt ----------
     * series: bu kanalda aynı adlı programın her yayını (rehbere göre) · daily: her gün aynı saatte
     * weekdays: hafta içi her gün aynı saatte · weekly: her hafta aynı gün ve saatte */
    MODES: { series: 'Bu programın her yayını', daily: 'Her gün bu saatte', weekdays: 'Hafta içi her gün bu saatte', weekly: 'Her hafta bu gün ve saatte' },
    rules() { return App.prefs.get('recRules', []); },
    ruleFor(ch, p) { const n = App.norm(p.t); return this.rules().find((r) => r.url === ch.url && (r.mode === 'series' ? r.nt === n : r.hm === hm(p.s) && r.nt === n)); },
    addRule(ch, p, mode) {
      const d = new Date(p.s);
      const rule = { id: App.uid(), mode, url: ch.url, ch: ch.name, logo: ch.logo || '', title: p.t, nt: App.norm(p.t), hm: hm(p.s), dur: p.e - p.s, dow: d.getDay(), skip: [] };
      App.prefs.set('recRules', [...this.rules().filter((r) => !(r.url === ch.url && r.nt === rule.nt && r.mode === mode)), rule]);
      this.expand(true);
      const n = this.list.filter((r) => r.rule === rule.id).length;
      App.toast(`🔁 Tekrarlayan kayıt kuruldu: ${p.t} — ${this.MODES[mode].toLocaleLowerCase('tr')}.` + (n ? ` Sıradaki ${n} yayın kayıt listesinde.` : '') + ' Program açık kalmalıdır.', { timeout: 9000 });
      if (window.Notification && Notification.permission === 'default') Notification.requestPermission().catch(() => {});
    },
    removeRule(id) {
      App.prefs.set('recRules', this.rules().filter((r) => r.id !== id));
      const now = Date.now();
      this.list = this.list.filter((r) => r.rule !== id || r.started && now < r.e); // süren kayıt yarıda kesilmesin
      this.save();
    },
    /** Kurallara göre önümüzdeki 26 saatteki yayınları kayıt listesine ekler. */
    expand(force) {
      const now = Date.now();
      if (!force && now - (this._exp || 0) < 60e3) return;
      this._exp = now;
      const until = now + 26 * 3600e3;
      let added = false;
      for (const rule of this.rules()) {
        const ch = (App.live && App.live.byUrl(rule.url)) || { kind: 'live', name: rule.ch, url: rule.url, logo: rule.logo };
        const want = [];
        if (rule.mode === 'series') {
          for (const q of App.epg.progs(ch)) if (q.e > now && q.s < until && App.norm(q.t) === rule.nt) want.push({ s: q.s, e: q.e, t: q.t });
        } else {
          for (let day = -1; day <= 1; day++) {
            const d = new Date(); d.setHours(0, 0, 0, 0); d.setDate(d.getDate() + day);
            const s = +d + rule.hm * 60e3, e = s + rule.dur;
            const wd = new Date(s).getDay();
            if (e <= now || s > until) continue;
            if (rule.mode === 'weekdays' && (wd === 0 || wd === 6)) continue;
            if (rule.mode === 'weekly' && wd !== rule.dow) continue;
            const q = App.epg.progs(ch).find((x) => x.s <= s + 60e3 && x.e > s + 60e3); // rehberde o saatteki programın adı
            want.push({ s, e, t: q && App.norm(q.t) === rule.nt ? q.t : rule.title });
          }
        }
        for (const w of want) {
          if ((rule.skip || []).includes(w.s) || this.list.some((r) => r.url === rule.url && r.s === w.s)) continue;
          this.list.push({ id: App.uid(), type: 'record', url: rule.url, ch: rule.ch, logo: rule.logo, title: w.t, s: w.s, e: w.e, rule: rule.id });
          added = true;
        }
      }
      if (added) this.save();
    },

    channel(r) { return App.live.byUrl(r.url) || { kind: 'live', name: r.ch, url: r.url, logo: r.logo }; },
    watch(r) { App.player.play(this.channel(r)); App.view.show('live'); },

    tick() {
      this.expand();
      const now = Date.now();
      let changed = false;
      for (const r of this.list) {
        if (r.type === 'remind' && !r.fired && now >= r.s - 60e3 && now < r.e) {
          r.fired = true; changed = true; this.notify(r);
        }
        if (r.type === 'record' && !r.started && now >= r.s - 30e3 && now < r.e) {
          r.started = true; changed = true; this.record(r);
        }
      }
      const before = this.list.length;
      this.list = this.list.filter((r) => now < r.e + 5 * 60e3 && !(r.type === 'remind' && r.fired && now > r.e));
      if (changed || before !== this.list.length) this.save();
    },

    notify(r) {
      App.toast(`🔔 ${App.fmtTime(r.s)} · ${r.title} — ${r.ch}`, { action: 'İzle', timeout: 60000, onAction: () => this.watch(r) });
      if (window.Notification && Notification.permission === 'granted') {
        try {
          const n = new Notification('Program başlıyor: ' + r.title, { body: `${r.ch} · ${App.fmtTime(r.s)}`, icon: r.logo || undefined, tag: r.id });
          n.onclick = () => { window.focus(); this.watch(r); n.close(); };
        } catch {}
      }
    },

    record(r) {
      if (App.recorder.active) {
        App.toast(`Zamanlı kayıt başlatılamadı: başka bir kayıt sürüyor (${r.title}).`, { timeout: 0 });
        return;
      }
      App.player.play(this.channel(r));
      const startedAt = Date.now();
      const wait = setInterval(() => {
        if (App.player.started && App.player.item && App.player.item.url === r.url) {
          clearInterval(wait);
          App.recorder.start({ scheduled: true, stopAt: r.e + 2 * 60e3, label: `${r.title} — ${r.ch} (${App.fmtDay(r.s)})` });
        } else if (Date.now() - startedAt > 60e3) {
          clearInterval(wait);
          App.toast(`Zamanlı kayıt başlatılamadı: ${r.ch} açılamadı.`, { timeout: 0 });
        }
      }, 1000);
    },

    showList() {
      const draw = () => {
        const items = [...this.list].sort((a, b) => a.s - b.s);
        App.modal.open(el('h2', {}, 'Hatırlatıcılar ve zamanlı kayıtlar'),
          el('p', { class: 'muted small' }, 'Bildirimlerin ve zamanlı kayıtların çalışması için program açık kalmalıdır.'),
          ...this.rules().length ? [el('h3', {}, '🔁 Tekrarlayan kayıtlar'), ...this.rules().map((x) => el('div', { class: 'line' },
            el('span', {}, '🔁'),
            el('div', { class: 'row-text' }, el('b', {}, x.title), el('small', {}, `${x.ch} · ${this.MODES[x.mode]}` + (x.mode === 'series' ? '' : ` · ${String(Math.floor(x.hm / 60)).padStart(2, '0')}:${String(x.hm % 60).padStart(2, '0')}`))),
            el('button', { class: 'btn danger', onclick: () => { this.removeRule(x.id); draw(); } }, 'Kaldır'))), el('h3', {}, 'Yaklaşanlar')] : [],
          ...(items.length ? items.map((r) => el('div', { class: 'line' },
            el('span', {}, r.type === 'record' ? (r.rule ? '🔁' : '⏺') : '🔔'),
            el('div', { class: 'row-text' }, el('b', {}, r.title), el('small', {}, `${r.ch} · ${App.fmtDay(r.s)} ${App.fmtTime(r.s)}–${App.fmtTime(r.e)}`)),
            el('button', { class: 'btn danger', onclick: () => { this.removeId(r.id); draw(); } }, 'Kaldır')))
            : [el('p', { class: 'muted' }, 'Kayıtlı hatırlatıcı yok. Rehberde bir programa tıklayarak ekleyebilirsiniz.')]));
      };
      draw();
    },
  });
  App.on('epg', () => R.expand(true));
  setInterval(() => R.tick(), 15000);
  setTimeout(() => R.tick(), 3000);
})();
