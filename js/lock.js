/* Ebeveyn kilidi: seçilen kategoriler (ve istenirse yetişkin içerikler) PIN ile kilitlenir. MIT Lisansı. */
'use strict';
(() => {
  const { $, el } = App;
  const ADULT = /(\+18|18\+|xxx|adult|yeti[sş]kin|porn|erotic|for adults)/i;
  const hash = async (s) => [...new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode('iptv-oynatici:' + s)))]
    .map((b) => b.toString(16).padStart(2, '0')).join('');

  // Kilit ayarları: ayarlar değişmedikçe yeniden okunmaz (her kanal/film için sorulur)
  const conf = App.prefs.memo(() => ({ on: !!App.prefs.get('lockPin', ''), groups: new Set(App.prefs.get('lockGroups', [])),
    adult: App.prefs.get('lockAdult', true), seen: new Map() }));

  const K = (App.lock = {
    unlocked: false,
    get on() { return conf().on; },
    groups() { return new Set(conf().groups); },
    lockedGroup(g) {
      const c = conf();
      if (!c.on) return false;
      let r = c.seen.get(g);
      if (r === undefined) { r = c.groups.has(g) || (c.adult && ADULT.test(g || '')); c.seen.set(g, r); }
      return r;
    },
    /** Kilit açık değilse kilitli kategorideki içerik gizlenir. */
    visible(item) { return this.unlocked || !this.lockedGroup(item && item.group); },
    async check(pin) { return (await hash(pin)) === App.prefs.get('lockPin', ''); },

    /** PIN sorar; doğruysa bu oturum boyunca kilit açılır. */
    ask(reason = 'Kilitli içerik') {
      return new Promise((resolve) => {
        const inp = el('input', { type: 'password', inputmode: 'numeric', maxlength: '8', placeholder: 'PIN', autocomplete: 'off', style: 'font-size:20px;width:160px;letter-spacing:6px' });
        const msg = el('p', { class: 'muted small' });
        let done = false;
        const ok = async () => {
          if (await K.check(inp.value)) { done = true; K.unlocked = true; App.modal.close(); App.emit('lock'); App.toast('Kilit açıldı. Program kapanana kadar açık kalır.'); resolve(true); }
          else { msg.textContent = 'PIN yanlış.'; inp.value = ''; inp.focus(); }
        };
        inp.onkeydown = (e) => e.key === 'Enter' && ok();
        App.modal.open(el('h2', {}, '🔒 ' + reason), el('p', {}, 'Devam etmek için ebeveyn kilidi PIN\'ini girin.'),
          el('div', { class: 'm-actions' }, inp, el('button', { class: 'btn primary', onclick: ok }, 'Aç')), msg);
        $('#modal').addEventListener('close', () => { if (!done) resolve(false); }, { once: true });
        setTimeout(() => inp.focus(), 50);
      });
    },
    relock() { K.unlocked = false; App.emit('lock'); App.toast('Ebeveyn kilidi yeniden etkin.'); },
    toggleGroup(g) {
      const s = K.groups(); s.has(g) ? s.delete(g) : s.add(g);
      App.prefs.set('lockGroups', [...s]); App.emit('lock');
    },

    panel() {
      const box = el('div', { class: 'panel', id: 'lockPanel' }, el('h2', {}, '🔒 Ebeveyn kilidi'));
      const draw = () => {
        const kids = [];
        if (!K.on) {
          const a = el('input', { type: 'password', inputmode: 'numeric', maxlength: '8', placeholder: 'Yeni PIN (4–8 rakam)' });
          const b = el('input', { type: 'password', inputmode: 'numeric', maxlength: '8', placeholder: 'PIN tekrar' });
          const msg = el('p', { class: 'muted small' });
          kids.push(el('p', { class: 'small' }, 'Bir PIN belirleyin; seçtiğiniz kategoriler ve yetişkin içerikler PIN girilmeden görünmez.'),
            el('div', { class: 'm-actions' }, a, b, el('button', { class: 'btn primary', onclick: async () => {
              if (!/^\d{4,8}$/.test(a.value)) return (msg.textContent = 'PIN 4–8 rakam olmalı.');
              if (a.value !== b.value) return (msg.textContent = 'PIN\'ler aynı değil.');
              App.prefs.set('lockPin', await hash(a.value)); K.unlocked = false; App.emit('lock'); App.toast('Ebeveyn kilidi açıldı.'); draw();
            } }, 'Kilidi etkinleştir')), msg);
        } else if (!K.unlocked) {
          kids.push(el('p', { class: 'small' }, 'Kilit etkin. Ayarları değiştirmek için PIN girin.'),
            el('button', { class: 'btn', onclick: async () => { if (await K.ask('Kilit ayarları')) draw(); } }, 'PIN gir'));
        } else {
          const all = [...new Set([...App.sources.data.live, ...App.sources.data.movies, ...App.sources.data.series].map((x) => x.group).filter(Boolean))].sort((x, y) => x.localeCompare(y, 'tr'));
          const locked = K.groups();
          const adult = el('input', { type: 'checkbox' }); adult.checked = App.prefs.get('lockAdult', true);
          adult.onchange = () => { App.prefs.set('lockAdult', adult.checked); App.emit('lock'); };
          kids.push(
            el('label', { class: 'chk' }, adult, 'Yetişkin içerikleri (18+, XXX, Adult…) otomatik kilitle'),
            el('h3', {}, 'Kilitli kategoriler'),
            el('div', { class: 'lock-groups' }, ...all.map((g) => {
              const c = el('input', { type: 'checkbox' }); c.checked = locked.has(g) || (adult.checked && ADULT.test(g));
              c.disabled = adult.checked && ADULT.test(g) && !locked.has(g);
              c.onchange = () => K.toggleGroup(g);
              return el('label', { class: 'chk' }, c, g);
            })),
            el('div', { class: 'm-actions' },
              el('button', { class: 'btn primary', onclick: () => { K.relock(); draw(); } }, '🔒 Şimdi kilitle'),
              el('button', { class: 'btn danger', onclick: () => { if (confirm('Ebeveyn kilidi kapatılsın mı?')) { App.prefs.set('lockPin', ''); App.emit('lock'); draw(); } } }, 'Kilidi kapat')));
        }
        box.replaceChildren(el('h2', {}, '🔒 Ebeveyn kilidi'), ...kids);
      };
      draw();
      return box;
    },
  });
})();
