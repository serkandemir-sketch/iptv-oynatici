/* Temalar ve özel temalar. MIT Lisansı. */
'use strict';
(() => {
  const { el } = App;
  const KEYS = [['bg', 'Arka plan'], ['panel', 'Panel'], ['line', 'Çizgi'], ['text', 'Yazı'], ['muted', 'Soluk yazı'], ['accent', 'Vurgu']];
  const PRESETS = {
    'MimiTV': { bg: '#16112a', panel: '#211a3c', line: '#382c5e', text: '#f7f0ff', muted: '#b7a8dc', accent: '#ff5fa2' },
    'MimiTV Açık': { bg: '#fdf3fa', panel: '#ffffff', line: '#eedcf0', text: '#2d1b3d', muted: '#86709c', accent: '#8b6cff' },
    'Koyu': { bg: '#0f1115', panel: '#171a21', line: '#262b36', text: '#e6e8ee', muted: '#8b93a7', accent: '#3b82f6' },
    'OLED Siyah': { bg: '#000000', panel: '#0b0b0b', line: '#1f1f1f', text: '#f2f2f2', muted: '#8a8a8a', accent: '#3b82f6' },
    'Gece Mavisi': { bg: '#0b1220', panel: '#111a2e', line: '#1e2a44', text: '#e2e8f0', muted: '#8aa0c0', accent: '#38bdf8' },
    'Zümrüt': { bg: '#0c1411', panel: '#111d18', line: '#1e3029', text: '#e6f2ec', muted: '#86a597', accent: '#10b981' },
    'Gün Batımı': { bg: '#17110f', panel: '#211815', line: '#352621', text: '#f5ebe6', muted: '#b09a90', accent: '#f97316' },
    'Mor': { bg: '#120f1a', panel: '#1a1526', line: '#2b2340', text: '#ece8f5', muted: '#9d93b5', accent: '#a855f7' },
    'Kırmızı': { bg: '#140e0f', panel: '#1e1517', line: '#332226', text: '#f3e9ea', muted: '#a8918f', accent: '#ef4444' },
    'Açık': { bg: '#f4f5f7', panel: '#ffffff', line: '#e2e5ea', text: '#15181e', muted: '#5f6878', accent: '#2563eb' },
  };

  const T = (App.themes = {
    all() { return { ...PRESETS, ...Object.fromEntries(App.prefs.get('customThemes', []).map((t) => [t.name, t.vars])) }; },
    // MİMİ (yetişkin) ve ÇOCUK profillerinin temaları ayrı saklanır
    key() { return App.profile && App.profile.kids ? 'themeKids' : 'theme'; },
    current() { return App.prefs.get(this.key(), this.key() === 'themeKids' ? 'MimiTV' : 'Koyu'); },
    apply(name) {
      const vars = this.all()[name] || PRESETS['Koyu'];
      for (const [k, v] of Object.entries(vars)) document.documentElement.style.setProperty('--' + k, v);
      document.documentElement.style.colorScheme = name === 'Açık' || isLight(vars.bg) ? 'light' : 'dark';
      App.prefs.set(this.key(), name);
    },
    /** Çocuk profilinde kenar menüdeki "Renkler" düğmesi: yalnızca hazır temalardan seçilir. */
    picker() {
      const draw = () => {
        const cur = this.current();
        App.modal.open(el('h2', {}, '🎨 Renkler'), el('p', { class: 'small' }, 'Beğendiğin rengi seç.'),
          el('div', { class: 'themes' }, ...Object.entries(PRESETS).map(([n, v]) => el('button', { class: 'theme' + (n === cur ? ' on' : ''),
            style: `background:${v.panel};color:${v.text};text-align:left;font:inherit`, onclick: () => { this.apply(n); draw(); } },
            el('b', {}, n), el('div', { class: 'sw' }, ...['bg', 'line', 'accent', 'text'].map((k) => el('i', { style: `background:${v[k]};border:1px solid ${v.line}` })))))));
        setTimeout(() => { const b = document.querySelector('#modal .theme.on'); if (b) b.focus(); }, 30);
      };
      draw();
    },
    panel() {
      const box = el('div');
      const draw = () => {
        const cur = this.current(), customs = App.prefs.get('customThemes', []);
        const card = (name, v, custom) => el('div', { class: 'theme' + (name === cur ? ' on' : ''),
          style: `background:${v.panel};color:${v.text}`, onclick: () => { this.apply(name); draw(); } },
          el('b', {}, name),
          el('div', { class: 'sw' }, ...['bg', 'line', 'accent', 'text'].map((k) => el('i', { style: `background:${v[k]};border:1px solid ${v.line}` }))),
          custom && el('small', { style: `color:${v.muted};cursor:pointer`, onclick: (e) => {
            e.stopPropagation();
            App.prefs.set('customThemes', customs.filter((t) => t.name !== name));
            if (cur === name) this.apply('Koyu');
            draw();
          } }, 'Sil'));
        const base = this.all()[cur] || PRESETS['Koyu'];
        const inputs = Object.fromEntries(KEYS.map(([k]) => [k, el('input', { type: 'color', value: base[k], oninput: preview })]));
        function preview() { for (const [k, i] of Object.entries(inputs)) document.documentElement.style.setProperty('--' + k, i.value); }
        const name = el('input', { placeholder: 'Tema adı', value: '' });
        box.replaceChildren(
          el('div', { class: 'themes' }, ...Object.entries(PRESETS).map(([n, v]) => card(n, v)), ...customs.map((t) => card(t.name, t.vars, true))),
          el('h3', {}, 'Özel tema oluştur'),
          el('p', { class: 'muted small' }, 'Renkleri değiştirdikçe önizleme anında uygulanır.'),
          el('div', { style: 'display:flex;flex-wrap:wrap;gap:12px;align-items:center;margin:8px 0' },
            ...KEYS.map(([k, label]) => el('label', { class: 'chk' }, inputs[k], label))),
          el('div', { style: 'display:flex;gap:8px' }, name,
            el('button', { class: 'btn primary', onclick: () => {
              const n = name.value.trim() || 'Özel tema ' + (customs.length + 1);
              if (PRESETS[n]) return App.toast('Bu ad hazır bir temaya ait, başka bir ad seçin.');
              const vars = Object.fromEntries(Object.entries(inputs).map(([k, i]) => [k, i.value]));
              App.prefs.set('customThemes', customs.filter((t) => t.name !== n).concat({ name: n, vars }));
              this.apply(n); draw(); App.toast(`"${n}" teması kaydedildi.`);
            } }, 'Temayı kaydet'),
            el('button', { class: 'btn', onclick: () => { this.apply(cur); draw(); } }, 'Vazgeç')));
      };
      draw();
      return box;
    },
  });

  function isLight(hex) {
    const n = parseInt(hex.slice(1), 16);
    return ((n >> 16) * 299 + ((n >> 8) & 255) * 587 + (n & 255) * 114) / 1000 > 140;
  }
  T.apply(T.current());
  App.on('profile', () => T.apply(T.current()));
})();
