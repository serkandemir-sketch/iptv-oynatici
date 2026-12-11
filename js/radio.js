/* İnternet radyosu (bilgisayar): Türkiye'nin ve dünyanın radyoları, favoriler, son dinlenenler. MIT Lisansı.
 * İstasyon listesi radio-browser.info'dan (ücretsiz, anahtarsız, topluluk tarafından tutulan dizin). TV'de şimdilik kapalı. */
'use strict';
(() => {
  if (App.tv && App.tv.on) return;
  const { $, el } = App;
  const SERVERS = ['de1', 'de2', 'fi1', 'at1', 'nl1'].map((s) => `https://${s}.api.radio-browser.info`);
  const mini = (s) => ({ id: s.stationuuid || s.id, name: (s.name || '').trim(), url: s.url_resolved || s.url, url2: s.url, logo: s.favicon || s.logo || '',
    tags: (s.tags || '').split(',').filter(Boolean).slice(0, 3).join(', '), codec: s.codec || '', hls: !!s.hls || /\.m3u8/i.test(s.url_resolved || s.url || '') });

  const audio = new Audio();
  audio.preload = 'none';
  let hls = null, server = 0;

  const R = (App.radio = {
    current: null,
    audio,
    favs() { return App.prefs.get('radioFavs', []); },
    recent() { return App.prefs.get('radioRecent', []); },
    isFav(s) { return R.favs().some((x) => x.id === s.id); },
    toggleFav(s) {
      const on = R.isFav(s);
      App.prefs.set('radioFavs', on ? R.favs().filter((x) => x.id !== s.id) : [...R.favs(), s]);
      App.emit('radio');
      return !on;
    },
    /** Radyo dizininden istek; bir sunucu yanıt vermezse sıradakini dener. */
    async api(path) {
      let err;
      for (let i = 0; i < SERVERS.length; i++) {
        const b = SERVERS[(server + i) % SERVERS.length];
        try {
          const ctl = new AbortController(); const t = setTimeout(() => ctl.abort(), 10000);
          const r = await fetch(b + path, { signal: ctl.signal }); clearTimeout(t);
          if (!r.ok) throw new Error('HTTP ' + r.status);
          server = (server + i) % SERVERS.length;
          return await r.json();
        } catch (e) { err = e; }
      }
      throw err || new Error('radyo dizinine ulaşılamadı');
    },
    async search(params) {
      const q = new URLSearchParams({ hidebroken: 'true', order: 'clickcount', reverse: 'true', limit: '120', ...params });
      const seen = new Set();
      return (await R.api('/json/stations/search?' + q)).map(mini).filter((s) => s.url && !seen.has(s.name.toLowerCase()) && seen.add(s.name.toLowerCase()));
    },
    /** Çalar. opts.quiet: alt çubuğu gösterme (ör. ninni ekranında). */
    play(s, opts = {}) {
      if (App.player.item) App.player.close(); // aynı anda video ve radyo çalmasın
      R.stop(true);
      R.current = s; R.quiet = !!opts.quiet;
      const url = s.url;
      if (s.hls && window.Hls && Hls.isSupported() && !audio.canPlayType('application/vnd.apple.mpegurl')) {
        hls = new Hls(); hls.loadSource(url); hls.attachMedia(audio);
      } else audio.src = url;
      audio.volume = App.prefs.get('radioVol', 0.8);
      audio.play().catch(() => {});
      App.prefs.set('radioRecent', [s, ...R.recent().filter((x) => x.id !== s.id)].slice(0, 20));
      if (s.id && !String(s.id).startsWith('local:')) R.api('/json/url/' + encodeURIComponent(s.id)).catch(() => {}); // dizine "dinlendi" bilgisi
      draw(); App.emit('radio');
    },
    stop(keep) {
      if (hls) { hls.destroy(); hls = null; }
      audio.pause(); audio.removeAttribute('src'); audio.load();
      if (!keep) { R.current = null; draw(); App.emit('radio'); }
    },
    toggle() { if (!R.current) return; if (audio.paused) audio.play().catch(() => {}); else audio.pause(); },
    get playing() { return !!R.current && !audio.paused; },
  });

  // Yayın açılamazsa: önce yönlendirilmemiş adresi dene, olmazsa haber ver
  audio.addEventListener('error', () => {
    const s = R.current; if (!s || !audio.getAttribute('src') && !hls) return;
    if (s.url2 && s.url2 !== s.url && !s.tried) { s.tried = true; audio.src = s.url2; audio.play().catch(() => {}); return; }
    App.toast(`📻 "${s.name}" şu an çalmıyor. Başka bir radyo deneyin.`);
    R.stop();
  });
  for (const ev of ['play', 'pause', 'playing', 'waiting']) audio.addEventListener(ev, () => draw());

  // Video oynatılınca radyo dursun
  const play0 = App.player.play;
  App.player.play = function (...a) { if (R.current) R.stop(); return play0.apply(this, a); };

  /* ---------- Alttaki radyo çubuğu (her sayfada) ---------- */
  const bar = el('div', { id: 'radioBar', class: 'radio-bar', hidden: true });
  document.body.append(bar);
  const vol = el('input', { type: 'range', min: '0', max: '1', step: '0.05', title: 'Ses' });
  vol.oninput = () => { audio.volume = +vol.value; App.prefs.set('radioVol', +vol.value); };
  function draw() {
    const s = R.current;
    bar.hidden = !s || R.quiet;
    document.body.classList.toggle('radio-on', !bar.hidden);
    if (!s) return;
    vol.value = audio.volume;
    const state = audio.paused ? 'Duraklatıldı' : audio.readyState < 3 ? 'Bağlanıyor…' : 'Çalıyor';
    const sl = el('button', { class: 'icon', title: 'Uyku zamanlayıcısı', onclick: () => App.sleep && App.sleep.menu() }, '🌙');
    if (App.sleep && App.sleep.left()) sl.classList.add('on');
    bar.replaceChildren(logo(s, 'rb-logo'),
      el('div', { class: 'rb-text' }, el('b', {}, s.name), el('small', { class: 'muted' }, '📻 ' + state)),
      el('button', { class: 'icon', title: audio.paused ? 'Çal' : 'Duraklat', onclick: R.toggle }, audio.paused ? '▶' : '⏸'),
      vol, sl,
      el('button', { class: 'icon', title: R.isFav(s) ? 'Favoriden çıkar' : 'Favorilere ekle', onclick: () => { R.toggleFav(s); draw(); } }, R.isFav(s) ? '★' : '☆'),
      el('button', { class: 'icon', title: 'Radyoyu kapat', onclick: () => R.stop() }, '✕'));
  }
  const logo = (s, cls) => {
    const ph = el('div', { class: cls + ' ph' }, '📻');
    if (!s.logo) return ph;
    const i = el('img', { class: cls, src: s.logo, alt: '', loading: 'lazy', referrerPolicy: 'no-referrer' });
    i.onerror = () => i.replaceWith(ph);
    return i;
  };
  R.logo = logo;

  /* ---------- Radyo sayfası ---------- */
  const TABS = [['tr', '🇹🇷 Türkiye'], ['fav', '★ Favoriler'], ['recent', '🕘 Son dinlenenler'], ['world', '🌍 Dünya']];
  let tab = App.prefs.get('radioTab', 'tr'), cache = {};
  const view = el('section', { class: 'view', id: 'view-radio' });
  const tabs = el('div', { class: 'tabs' });
  const q = el('input', { type: 'search', placeholder: 'Radyo ara… (ör. Kral, Süper FM, jazz)' });
  const count = el('span', { class: 'muted small' });
  const grid = el('div', { class: 'radio-grid' });
  view.append(el('div', { class: 'toolbar' }, el('h2', {}, 'Radyo'), tabs, q, count), grid);
  $('main.views').append(view);

  async function list() {
    const v = q.value.trim();
    if (tab === 'fav') return R.favs();
    if (tab === 'recent') return R.recent();
    const k = tab + ':' + v;
    if (cache[k]) return cache[k];
    const p = tab === 'tr' ? { countrycode: 'TR' } : {};
    if (v) p.name = v;
    return (cache[k] = await R.search(p));
  }
  async function render() {
    tabs.replaceChildren(...TABS.map(([k, n]) => el('button', { class: 'btn' + (tab === k ? ' on' : ''), onclick: () => { tab = k; App.prefs.set('radioTab', k); render(); } }, n)));
    grid.replaceChildren(el('p', { class: 'muted', style: 'grid-column:1/-1' }, 'Radyolar yükleniyor…'));
    let items;
    try { items = await list(); } catch (e) { grid.replaceChildren(el('p', { style: 'grid-column:1/-1' }, 'Radyo listesi alınamadı: ' + e.message, ' ', el('button', { class: 'btn', onclick: render }, 'Tekrar dene'))); return; }
    const v = App.norm(q.value);
    if (v && (tab === 'fav' || tab === 'recent')) items = items.filter((s) => App.norm(s.name).includes(v));
    count.textContent = `${items.length} radyo`;
    if (!items.length) {
      grid.replaceChildren(el('p', { class: 'muted', style: 'grid-column:1/-1' }, v ? 'Bulunamadı.' : tab === 'fav' ? 'Henüz favori radyo yok. Bir radyonun ☆ işaretine basın.' : tab === 'recent' ? 'Henüz radyo dinlemediniz.' : 'Bulunamadı.'));
      return;
    }
    grid.replaceChildren(...items.map((s) => el('div', { class: 'radio-card' + (R.current && R.current.id === s.id ? ' on' : ''), 'data-id': s.id, title: s.name, onclick: () => R.play(s) },
      logo(s, 'rc-logo'),
      el('div', { class: 'rc-text' }, el('b', {}, s.name), el('small', { class: 'muted' }, s.tags || s.codec || '')),
      el('button', { class: 'icon rc-fav', title: 'Favori', onclick: (e) => { e.stopPropagation(); e.target.textContent = R.toggleFav(s) ? '★' : '☆'; } }, R.isFav(s) ? '★' : '☆'))));
  }
  q.addEventListener('input', App.debounce(render, 450));
  App.on('view', (v) => v === 'radio' && render());
  App.on('radio', () => { for (const c of grid.querySelectorAll('.radio-card')) c.classList.toggle('on', !!R.current && c.dataset.id === String(R.current.id)); });

  const btn = el('button', { 'data-view': 'radio' }, el('span', {}, '📻'), 'Radyo');
  $('.rail [data-view=downloads]').before(btn);
})();
