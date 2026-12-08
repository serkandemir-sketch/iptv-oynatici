/* Program hatırlatıcıları, bildirimler ve zamanlanmış kayıtlar. MIT Lisansı.
 * Not: Bir web uygulaması yalnızca açıkken çalışabilir; program sekmesi açık kalmalıdır. */
'use strict';
(() => {
  const { el } = App;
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
    remove(ch, p) { this.list = this.list.filter((r) => !(r.url === ch.url && r.s === p.s)); this.save(); },
    removeId(id) { this.list = this.list.filter((r) => r.id !== id); this.save(); },

    channel(r) { return App.live.byUrl(r.url) || { kind: 'live', name: r.ch, url: r.url, logo: r.logo }; },
    watch(r) { App.player.play(this.channel(r)); App.view.show('live'); },

    tick() {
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
          ...(items.length ? items.map((r) => el('div', { class: 'line' },
            el('span', {}, r.type === 'record' ? '⏺' : '🔔'),
            el('div', { class: 'row-text' }, el('b', {}, r.title), el('small', {}, `${r.ch} · ${App.fmtDay(r.s)} ${App.fmtTime(r.s)}–${App.fmtTime(r.e)}`)),
            el('button', { class: 'btn danger', onclick: () => { this.removeId(r.id); draw(); } }, 'Kaldır')))
            : [el('p', { class: 'muted' }, 'Kayıtlı hatırlatıcı yok. Rehberde bir programa tıklayarak ekleyebilirsiniz.')]));
      };
      draw();
    },
  });
  setInterval(() => R.tick(), 15000);
  setTimeout(() => R.tick(), 3000);
})();
