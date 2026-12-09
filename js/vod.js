/* Filmler ve diziler. MIT Lisansı. */
'use strict';
(() => {
  const { $, el } = App;
  const PAGE = 120;
  const ALL = 'Tümü', FAV = '★ Favoriler', CONT = '▶ İzlemeye devam et';

  const poster = (src, name) => {
    const ph = el('div', { class: 'poster' }, '🎬');
    if (!src) return ph;
    const img = el('img', { class: 'poster', src, alt: name || '', loading: 'lazy', decoding: 'async', referrerPolicy: 'no-referrer' });
    img.onerror = () => img.replaceWith(ph);
    return img;
  };
  const progressOf = (url) => { const p = App.prefs.get('progress', {})[url]; return p ? p.t / p.d : 0; };
  const progressBar = (f) => f > 0 && el('div', { class: 'progress' }, el('i', { style: `width:${f * 100}%` }));

  function section(kind) {
    const pre = kind === 'movie' ? 'movie' : 'series';
    const grid = $(`#${pre}Grid`), group = $(`#${pre}Group`), search = $(`#${pre}Search`), count = $(`#${pre}Count`);
    const src = () => (kind === 'movie' ? App.sources.data.movies : App.sources.data.series);
    let items = [], shown = PAGE;
    const sentinel = el('div', { class: 'more' });
    const io = new IntersectionObserver((es) => { if (es[0].isIntersecting && shown < items.length) { shown += PAGE; render(); } }, { root: grid.closest('.view'), rootMargin: '600px' });
    io.observe(sentinel);

    function groups() {
      const prev = group.value;
      const gs = [...new Set(src().filter((x) => App.lock.visible(x)).map((x) => x.group))].sort((a, b) => a.localeCompare(b, 'tr'));
      const head = kind === 'movie' ? [ALL, FAV, CONT] : [ALL, FAV];
      group.replaceChildren(...[...head, ...gs].map((g) => new Option(g, g)));
      group.value = [...group.options].some((o) => o.value === prev) ? prev : ALL;
    }
    function filter() {
      const q = App.norm(search.value), g = group.value;
      const prog = App.prefs.get('progress', {});
      items = src().filter((x) => App.lock.visible(x) && (g === ALL || (g === FAV ? App.favs.has(x) : g === CONT ? prog[x.url] : x.group === g)) &&
        (!q || App.norm(x.name).includes(q)));
      if (g === CONT) items.sort((a, b) => prog[b.url].at - prog[a.url].at);
      shown = PAGE;
      count.textContent = `${items.length} ${kind === 'movie' ? 'film' : 'dizi'}`;
      render();
    }
    function render() {
      if (!src().length) {
        grid.replaceChildren(el('div', { class: 'empty', style: 'grid-column:1/-1' },
          `Etkin listede ${kind === 'movie' ? 'film' : 'dizi'} yok. Xtream Codes hesabı veya film/dizi içeren bir M3U listesi ekleyin.`));
        return;
      }
      grid.replaceChildren(...items.slice(0, shown).map((x) => el('div', { class: 'card', onclick: () => (kind === 'movie' ? showMovie(x) : showSeries(x)) },
        poster(x.poster, x.name),
        el('div', { class: 'meta' }, el('b', { title: x.name }, (App.favs.has(x) ? '★ ' : '') + x.name),
          el('small', {}, [x.year, x.rating && x.rating !== '0' ? '★ ' + x.rating : ''].filter(Boolean).join(' · ') || x.group),
          kind === 'movie' && progressBar(progressOf(x.url))))), sentinel);
    }
    group.onchange = filter;
    search.oninput = App.debounce(filter, 200);
    App.on('data', () => { groups(); filter(); });
    App.on('lock', () => { groups(); filter(); });
    App.on('favs', () => App.view.current === pre + (kind === 'movie' ? 's' : '') && filter());
    App.on('view', (v) => { if ((v === 'movies' && kind === 'movie') || (v === 'series' && kind === 'series')) filter(); });
  }
  section('movie');
  section('series');

  const favBtn = (x) => {
    const b = el('button', { class: 'btn' }, App.favs.has(x) ? '★ Favoride' : '☆ Favorilere ekle');
    b.onclick = () => { b.textContent = App.favs.toggle(x) ? '★ Favoride' : '☆ Favorilere ekle'; };
    return b;
  };

  async function showMovie(m) {
    const info = el('div', { class: 'muted' }, 'Ayrıntılar yükleniyor…');
    const t = App.player.resumeFrom(m);
    App.modal.open(el('div', { class: 'm-head' }, m.poster && el('img', { src: m.poster, alt: '', referrerPolicy: 'no-referrer' }),
      el('div', { class: 'm-info' }, el('h2', {}, m.name), el('p', { class: 'muted' }, [m.group, m.year, m.rating && '★ ' + m.rating].filter(Boolean).join(' · ')),
        el('div', { class: 'm-actions' },
          el('button', { class: 'btn primary', onclick: () => { App.modal.close(); App.player.play(m, { theater: true }); } }, t ? `▶ Devam et (${App.fmtDur(t)})` : '▶ Oynat'),
          el('button', { class: 'btn', onclick: () => App.downloads.start(m) }, '⬇ İndir'),
          favBtn(m)),
        info)));
    const d = await App.sources.movieInfo(m);
    const lines = [d.plot || d.description, d.genre && 'Tür: ' + d.genre, d.duration && 'Süre: ' + d.duration,
      d.director && 'Yönetmen: ' + d.director, (d.cast || d.actors) && 'Oyuncular: ' + (d.cast || d.actors),
      d.releasedate && 'Yayın: ' + d.releasedate].filter(Boolean);
    info.replaceChildren(...(lines.length ? lines.map((l) => el('p', {}, l)) : []));
  }

  async function showSeries(s) {
    const body = el('div', {}, el('p', { class: 'muted' }, 'Bölümler yükleniyor…'));
    App.modal.open(el('div', { class: 'm-head' }, s.poster && el('img', { src: s.poster, alt: '', referrerPolicy: 'no-referrer' }),
      el('div', { class: 'm-info' }, el('h2', {}, s.name),
        el('p', { class: 'muted' }, [s.group, s.year, s.rating && s.rating !== '0' && '★ ' + s.rating].filter(Boolean).join(' · ')),
        el('div', { class: 'm-actions' }, favBtn(s)), s.plot && el('p', {}, s.plot))), body);
    let eps;
    try { eps = await App.sources.seriesEpisodes(s); }
    catch (e) { body.replaceChildren(el('p', {}, 'Bölümler yüklenemedi: ' + e.message)); return; }
    if (!eps.length) { body.replaceChildren(el('p', { class: 'muted' }, 'Bölüm bulunamadı.')); return; }
    eps.sort((a, b) => a.season - b.season || a.episode - b.episode);
    eps.forEach((e, i) => { e.series = s.name; e.next = eps[i + 1] || null; e.label = `${s.name} — S${e.season} B${e.episode}`; });
    const seasons = [...new Set(eps.map((e) => e.season))];
    const prog = App.prefs.get('progress', {});
    const lastWatched = eps.filter((e) => prog[e.url]).sort((a, b) => prog[b.url].at - prog[a.url].at)[0];
    let cur = lastWatched ? lastWatched.season : seasons[0];
    const tabs = el('div', { class: 'tabs' }), list = el('div');
    const playEp = (e) => { App.modal.close(); App.player.play({ ...e, name: `${e.label}${e.name && !/^Bölüm/.test(e.name) ? ' · ' + e.name : ''}`, kind: 'episode' }, { theater: true }); };
    const drawSeason = () => {
      tabs.replaceChildren(...seasons.map((n) => el('button', { class: 'btn' + (n === cur ? ' on' : ''), onclick: () => { cur = n; drawSeason(); } }, `${n}. Sezon`)));
      list.replaceChildren(...eps.filter((e) => e.season === cur).map((e) => el('div', { class: 'ep' },
        el('span', { class: 'num' }, e.episode),
        el('div', { class: 'row-text' }, el('b', {}, e.name), e.duration && el('small', {}, e.duration), progressBar(progressOf(e.url))),
        el('button', { class: 'icon', title: 'Oynat', onclick: () => playEp(e) }, '▶'),
        el('button', { class: 'icon', title: 'İndir', onclick: () => App.downloads.start({ ...e, name: e.label + (e.name ? ' · ' + e.name : '') }) }, '⬇'))));
    };
    drawSeason();
    body.replaceChildren(...[
      lastWatched && el('div', { class: 'm-actions' }, el('button', { class: 'btn primary', onclick: () => playEp(lastWatched) }, `▶ Devam et: S${lastWatched.season} B${lastWatched.episode}`)),
      tabs, list].filter(Boolean));
  }

  App.vod = { showMovie, showSeries };

  /* Dizi bölümü bitince sıradakini oynat */
  App.player.video.addEventListener('ended', () => {
    const it = App.player.item;
    if (it && it.kind === 'episode' && it.next) {
      const n = it.next;
      App.toast(`Sıradaki bölüm: S${n.season} B${n.episode}`, { action: 'Şimdi oynat', timeout: 10000,
        onAction: () => App.player.play({ ...n, name: n.label, kind: 'episode' }, { theater: true }) });
    }
  });
})();
