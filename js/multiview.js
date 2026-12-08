/* Çoklu ekran: aynı anda 2, 4 veya 6 kanal. Yalnızca seçilen ekranın sesi açıktır. MIT Lisansı. */
'use strict';
(() => {
  const { $, el } = App;
  const grid = $('#mvGrid');
  const cells = [];
  let layout = App.prefs.get('mvLayout', 4);

  function makeCell(i) {
    const video = el('video', { muted: '', playsinline: '', autoplay: '' });
    video.muted = true;
    const name = el('span', { class: 'mv-name' });
    const status = el('span', { class: 'mv-status' });
    const box = el('div', { class: 'mv-cell', 'data-i': i },
      video,
      el('div', { class: 'mv-bar' }, name, status,
        el('button', { class: 'icon sm', title: 'Sesi bu ekrandan ver', 'data-a': 'audio' }, '🔇'),
        el('button', { class: 'icon sm', title: 'Kanal değiştir', 'data-a': 'pick' }, '⇄'),
        el('button', { class: 'icon sm', title: 'Tam ekran', 'data-a': 'full' }, '⛶'),
        el('button', { class: 'icon sm', title: 'Kapat', 'data-a': 'close' }, '✕')),
      el('button', { class: 'mv-add', 'data-a': 'pick' }, '+ Kanal ekle'));
    return { i, box, video, name, status, ch: null, eng: null };
  }

  function stop(c) {
    if (c.eng) { try { c.eng.destroy(); } catch {} c.eng = null; }
    c.video.removeAttribute('src'); c.video.load();
    c.ch = null; c.box.classList.remove('on', 'audio'); c.name.textContent = ''; c.status.textContent = '';
  }

  function start(c, ch) {
    stop(c);
    c.ch = ch; c.box.classList.add('on'); c.name.textContent = ch.name; c.status.textContent = 'Yükleniyor…';
    const ua = App.prefs.get('userAgent', '');
    const ext = ((ch.url.split(/[?#]/)[0].match(/\.(\w{2,5})$/) || [])[1] || '').toLowerCase();
    try {
      if (App.net.useProxy && App.net.ffmpeg) {
        const url = new URL(`live?slot=mv${c.i}&url=${encodeURIComponent(ch.url)}${ua ? '&ua=' + encodeURIComponent(ua) : ''}`, location.href).href;
        c.eng = mpegts.createPlayer({ type: 'mpegts', isLive: true, url }, { enableWorker: true, liveSync: true, liveSyncMaxLatency: 8, liveSyncTargetLatency: 3, autoCleanupSourceBuffer: true });
        c.eng.attachMediaElement(c.video); c.eng.load(); Promise.resolve(c.eng.play()).catch(() => {});
        c.eng.on(mpegts.Events.ERROR, () => { c.status.textContent = 'Bağlantı koptu, yeniden deneniyor…'; setTimeout(() => c.ch === ch && start(c, ch), 2000); });
        c.eng.on(mpegts.Events.LOADING_COMPLETE, () => setTimeout(() => c.ch === ch && start(c, ch), 1000));
      } else if (ext === 'm3u8' && window.Hls && Hls.isSupported()) {
        const h = (c.eng = new Hls({ liveSyncDurationCount: 3 }));
        h.loadSource(new URL(App.net.wrap(ch.url), location.href).href); h.attachMedia(c.video);
        h.on(Hls.Events.ERROR, (_, d) => { if (d.fatal) c.status.textContent = 'Açılamadı'; });
      } else {
        c.eng = mpegts.createPlayer({ type: 'mpegts', isLive: true, url: new URL(App.net.wrap(ch.url), location.href).href }, { liveSync: true });
        c.eng.attachMediaElement(c.video); c.eng.load(); Promise.resolve(c.eng.play()).catch(() => {});
        c.eng.on(mpegts.Events.ERROR, () => { c.status.textContent = 'Açılamadı'; });
      }
    } catch (e) { c.status.textContent = 'Açılamadı'; }
    save();
  }

  const save = () => App.prefs.set('mvChannels', cells.map((c) => c.ch && c.ch.url));

  function setAudio(c) {
    for (const x of cells) { x.video.muted = x !== c; x.box.classList.toggle('audio', x === c); x.box.querySelector('[data-a=audio]').textContent = x === c ? '🔊' : '🔇'; }
  }

  function pick(c) {
    const q = el('input', { type: 'search', placeholder: 'Kanal ara…', autofocus: '' });
    const list = el('div', { class: 'f-list mv-pick' });
    const draw = () => {
      const n = App.norm(q.value);
      const items = App.sources.data.live.filter((ch) => App.lock.visible(ch) && (!n || App.norm(ch.name).includes(n))).slice(0, 150);
      list.replaceChildren(...items.map((ch) => {
        const { cur } = App.epg.nowNext(ch);
        return el('div', { class: 'f-row', onclick: () => { App.modal.close(); start(c, ch); if (!cells.some((x) => !x.video.muted)) setAudio(c); } },
          App.logo(ch.logo, ch.name), el('div', { class: 'row-text' }, el('b', {}, ch.name), el('small', {}, [ch.group, cur && cur.t].filter(Boolean).join(' · '))));
      }));
    };
    q.oninput = App.debounce(draw, 120);
    App.modal.open(el('h2', {}, `Ekran ${c.i + 1} için kanal`), q, list);
    draw(); setTimeout(() => q.focus(), 50);
  }

  function render() {
    grid.dataset.n = layout;
    for (const b of document.querySelectorAll('[data-mv]')) b.classList.toggle('on', +b.dataset.mv === layout);
    while (cells.length < layout) cells.push(makeCell(cells.length));
    cells.forEach((c, i) => { if (i >= layout && c.ch) stop(c); });
    grid.replaceChildren(...cells.slice(0, layout).map((c) => c.box));
  }

  grid.addEventListener('click', (e) => {
    const box = e.target.closest('.mv-cell'); if (!box) return;
    const c = cells[+box.dataset.i], a = e.target.closest('[data-a]');
    const act = a && a.dataset.a;
    if (act === 'pick') pick(c);
    else if (act === 'close') { stop(c); save(); }
    else if (act === 'full') c.video.requestFullscreen && c.video.requestFullscreen();
    else if (c.ch) setAudio(c); // ekrana tıklamak sesi oraya verir
  });
  grid.addEventListener('dblclick', (e) => { const box = e.target.closest('.mv-cell'); if (box) { const v = cells[+box.dataset.i].video; v.requestFullscreen && v.requestFullscreen(); } });
  for (const b of document.querySelectorAll('[data-mv]')) b.onclick = () => { layout = +b.dataset.mv; App.prefs.set('mvLayout', layout); render(); save(); };
  $('#mvClear').onclick = () => { cells.forEach(stop); save(); };

  App.on('view', (v) => {
    if (v === 'multi') {
      // Ana oynatıcıyı kapat: sağlayıcının bağlantı sınırını çoklu ekrana bırak
      if (App.player.item) App.player.close();
      render();
      const saved = App.prefs.get('mvChannels', []);
      cells.slice(0, layout).forEach((c, i) => {
        if (!c.ch && saved[i]) { const ch = App.live.byUrl(saved[i]); if (ch) start(c, ch); }
      });
      if (!cells.some((x) => x.ch && !x.video.muted)) { const f = cells.find((x) => x.ch); if (f) setAudio(f); }
    } else if (cells.some((c) => c.ch)) {
      cells.forEach((c) => { if (c.eng) { try { c.eng.destroy(); } catch {} c.eng = null; } c.video.removeAttribute('src'); c.video.load(); c.ch = null; c.box.classList.remove('on'); });
    }
  });
  for (const c of cells) c.video.addEventListener('playing', () => { c.status.textContent = ''; });
  grid.addEventListener('playing', (e) => { const box = e.target.closest('.mv-cell'); if (box) cells[+box.dataset.i].status.textContent = ''; }, true);
})();
