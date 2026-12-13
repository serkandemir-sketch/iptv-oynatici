/* Filmler ve diziler. MIT Lisansı. */
'use strict';
(() => {
  const { $, el } = App;
  const PAGE = 120;
  const ALL = 'Tümü', FAV = '★ Favoriler', CONT = '▶ İzlemeye devam et', LATER = '🔖 Daha sonra izle', SEEN = '✓ İzlendi';

  const poster = (src, name) => {
    const ph = el('div', { class: 'poster' }, '🎬');
    if (!src) return ph;
    const img = el('img', { class: 'poster', src, alt: name || '', loading: 'lazy', decoding: 'async', referrerPolicy: 'no-referrer' });
    img.onerror = () => img.replaceWith(ph);
    return img;
  };
  const progressOf = (url) => { const p = App.prefs.get('progress', {})[url]; return p ? p.t / p.d : 0; };
  const progressBar = (f) => f > 0 && el('div', { class: 'progress' }, el('i', { style: `width:${f * 100}%` }));

  /* ---------- İzlemeye devam et ---------- */
  // Her profil (MİMİ / ÇOCUK) kendi listesini görür. Bir öğe: son oynatılan film veya dizinin son bölümü.
  const mini = (e) => e && { kind: e.kind, url: e.url, id: e.id, name: e.name, label: e.label, season: e.season, episode: e.episode,
    series: e.series, sid: e.sid, sgroup: e.sgroup, poster: e.poster, alts: e.alts, ext: e.ext, xt: e.xt };
  const prof = () => (App.profile && App.profile.kids ? 'kids' : 'main');
  const C = (App.cont = {
    all() { return App.prefs.get('continue', []); },
    save(l) { App.prefs.set('continue', l.slice(0, 40)); App.emit('cont'); },
    keyOf(it) { return it.kind === 'movie' ? 'm:' + it.url : it.kind === 'episode' && (it.sid || it.series) ? 's:' + (it.sid || it.series) : null; },
    /** Oynatılınca listenin başına alınır. */
    record(it) {
      const k = it && this.keyOf(it); if (!k) return;
      const p = prof(), l = this.all().filter((c) => !(c.k === k && c.prof === p));
      const ep = it.kind === 'episode';
      l.unshift({ k, prof: p, kind: ep ? 'series' : 'movie', name: ep ? it.series || it.name : it.name, poster: ep ? it.sposter || it.poster : it.poster,
        group: ep ? it.sgroup : it.group, item: mini(it), next: ep ? mini(it.next) : null, at: Date.now(), done: false });
      this.save(l);
    },
    /** Oynatıcı kapanınca / ilerledikçe: bitti mi? */
    watched(it, t, d) {
      const k = it && this.keyOf(it); if (!k || !d) return;
      const l = this.all(), c = l.find((x) => x.k === k && x.prof === prof() && x.item.url === it.url); if (!c) return;
      c.t = t; c.d = d; c.done = t > d - 90;
      this.save(l.filter((x) => !(x.done && (x.kind === 'movie' || !x.next))));
    },
    list(kind) {
      const p = prof(), want = kind === 'movie' ? 'movie' : 'series';
      const ok = App.profile && App.profile.kids ? (c) => App.profile.vodAllowedCont(c) : () => true;
      return this.all().filter((c) => c.prof === p && c.kind === want && ok(c)).slice(0, 15);
    },
    resume(c) {
      if (c.kind === 'movie') {
        const m = App.sources.data.movies.find((x) => x.url === c.item.url) || c.item;
        return App.player.play(m, { theater: true });
      }
      const want = c.done ? c.next : c.item;
      const s = App.sources.data.series.find((x) => String(x.id) === String(c.item.sid));
      // Bölüm listesini alıp tam bölümü bul (sonraki bölüme geçiş de çalışsın); alınamazsa kayıtlı bilgiyle oynat
      (async () => {
        let e = null;
        if (s && want) try { e = (await episodes(s)).find((x) => x.url === want.url); } catch {}
        if (e) return App.player.play({ ...e, name: epName(e), kind: 'episode' }, { theater: true });
        if (want) return App.player.play({ ...want, kind: 'episode', name: want.label ? epName(want) : want.name, sid: c.item.sid, series: c.item.series || c.name, sposter: c.poster, sgroup: c.group }, { theater: true });
        if (s) showSeries(s);
      })();
    },
  });
  /* ---------- Daha sonra izle / İzlendi ---------- */
  // Her profil kendi listesini tutar. Anahtar: film 'm:'+adres, dizi 's:'+kimlik, bölüm 'e:'+adres.
  const kOf = (x) => (x.kind === 'movie' ? 'm:' + x.url : x.kind === 'series' ? 's:' + (x.id != null ? x.id : x.name) : x.kind === 'episode' ? 'e:' + x.url : null);
  const M = (App.vodMarks = {
    get(name) { return (App.prefs.get(name, {})[prof()]) || {}; },
    set(name, m) { const all = App.prefs.get(name, {}); all[prof()] = m; App.prefs.set(name, all); App.emit('vodmarks'); },
    has(name, x) { const k = kOf(x); return !!k && !!this.get(name)[k]; },
    toggle(name, x, on) {
      const k = kOf(x); if (!k) return false;
      const m = this.get(name); on = on == null ? !m[k] : on;
      if (on) m[k] = Date.now(); else delete m[k];
      this.set(name, m); return on;
    },
    later: (x) => M.has('watchLater', x),
    seen: (x) => M.has('watched', x),
    toggleLater(x, on) { return this.toggle('watchLater', x, on); },
    /** İzlendi işaretlenince "Daha sonra izle"den çıkar. */
    toggleSeen(x, on) { const r = this.toggle('watched', x, on); if (r) this.toggle('watchLater', x, false); return r; },
    at(name, x) { return this.get(name)[kOf(x)] || 0; },
  });
  // Film veya bölüm sonuna gelince (son 90 sn ya da %95) kendiliğinden "izlendi"; dizinin son bölümü bitince dizi de
  App.on('watched', (w) => {
    const it = w && w.it; if (!it || !w.d || !(w.t > w.d - 90 || w.t / w.d > 0.95)) return;
    if (it.kind === 'movie' && !M.seen(it)) M.toggleSeen(it, true);
    if (it.kind === 'episode') {
      if (!M.seen(it)) M.toggle('watched', it, true);
      if (!it.next && (it.sid != null || it.series)) {
        const s = { kind: 'series', id: it.sid != null ? it.sid : undefined, name: it.series };
        if (!M.seen(s)) M.toggleSeen(s, true);
      }
    }
  });

  const play0 = App.player.play;
  App.player.play = function (item, ...a) { try { C.record(item); } catch {} return play0.call(this, item, ...a); };
  App.on('watched', (w) => C.watched(w.it, w.t, w.d));

  function section(kind) {
    const pre = kind === 'movie' ? 'movie' : 'series';
    const grid = $(`#${pre}Grid`), group = $(`#${pre}Group`), search = $(`#${pre}Search`), count = $(`#${pre}Count`);
    const all = () => (kind === 'movie' ? App.sources.data.movies : App.sources.data.series);
    const kids = () => App.profile && App.profile.kids;
    // Çocuk profilinde yalnızca çocuk kategorilerindeki filmler/diziler
    const src = () => (kids() ? App.profile.vodItems(kind) : all());
    const contBox = el('div', { class: 'cont' });
    grid.before(contBox);
    let items = [], shown = PAGE;
    const sentinel = el('div', { class: 'more' });
    const io = new IntersectionObserver((es) => { if (es[0].isIntersecting && shown < items.length) { shown += PAGE; render(); } }, { root: grid.closest('.view'), rootMargin: '600px' });
    io.observe(sentinel);

    function groups() {
      const prev = group.value;
      const gs = [...new Set(src().filter((x) => App.lock.visible(x)).map((x) => x.group))].sort((a, b) => a.localeCompare(b, 'tr'));
      const head = kids() ? [ALL, LATER, SEEN] : kind === 'movie' ? [ALL, FAV, CONT, LATER, SEEN] : [ALL, FAV, LATER, SEEN];
      group.replaceChildren(...[...head, ...gs].map((g) => new Option(g, g)));
      group.value = [...group.options].some((o) => o.value === prev) ? prev : ALL;
    }
    function filter() {
      const q = App.norm(search.value), g = group.value;
      const prog = App.prefs.get('progress', {});
      items = src().filter((x) => App.lock.visible(x) && (g === ALL || (g === FAV ? App.favs.has(x) : g === CONT ? prog[x.url]
        : g === LATER ? M.later(x) : g === SEEN ? M.seen(x) : x.group === g)) &&
        (!q || App.norm(x.name).includes(q)));
      if (g === CONT) items.sort((a, b) => prog[b.url].at - prog[a.url].at);
      if (g === LATER) items.sort((a, b) => M.at('watchLater', b) - M.at('watchLater', a));
      if (g === SEEN) items.sort((a, b) => M.at('watched', b) - M.at('watched', a));
      shown = PAGE;
      count.textContent = `${items.length} ${kind === 'movie' ? 'film' : 'dizi'}`;
      drawCont(q || g !== ALL);
      render();
    }
    function render() {
      const g = group.value;
      if (src().length && !items.length && (g === LATER || g === SEEN) && !search.value) {
        grid.replaceChildren(el('div', { class: 'empty', style: 'grid-column:1/-1' }, g === LATER
          ? `"Daha sonra izle" listeniz boş. ${kind === 'movie' ? 'Bir filmin' : 'Bir dizinin'} sayfasındaki 🔖 düğmesiyle ekleyin.`
          : `Henüz izlendi olarak işaretlenen ${kind === 'movie' ? 'film' : 'dizi'} yok. Sonuna kadar izledikleriniz buraya kendiliğinden gelir.`));
        return;
      }
      if (!src().length) {
        grid.replaceChildren(el('div', { class: 'empty', style: 'grid-column:1/-1' }, kids() && all().length
          ? `Çocuk profilinde ${kind === 'movie' ? 'film' : 'dizi'} yok. MİMİ profilinde Ayarlar → Profiller bölümünden çocuk kategorilerini seçin.` :
          `Etkin listede ${kind === 'movie' ? 'film' : 'dizi'} yok. Xtream Codes hesabı veya film/dizi içeren bir M3U listesi ekleyin.`));
        return;
      }
      grid.replaceChildren(...items.slice(0, shown).map((x) => el('div', { class: 'card', onclick: () => (kind === 'movie' ? showMovie(x) : showSeries(x)) },
        poster(x.poster, x.name), badges(x),
        el('div', { class: 'meta' }, el('b', { title: x.name }, (App.favs.has(x) ? '★ ' : '') + x.name),
          el('small', {}, [x.year, x.rating && x.rating !== '0' ? '★ ' + x.rating : ''].filter(Boolean).join(' · ') || x.group),
          kind === 'movie' && progressBar(progressOf(x.url))))), sentinel);
    }
    /** Üstteki "İzlemeye devam et" sırası: tek basışta kalınan yerden oynar. */
    function drawCont(hide) {
      const list = hide ? [] : App.cont.list(kind);
      contBox.hidden = !list.length;
      if (!list.length) { contBox.replaceChildren(); return; }
      const prog = App.prefs.get('progress', {});
      contBox.replaceChildren(el('h3', {}, '▶ İzlemeye devam et'), el('div', { class: 'cont-list' }, ...list.map((c) => {
        const p = prog[c.item.url], f = c.done ? 0 : p ? p.t / p.d : c.d ? c.t / c.d : 0;
        const sub = kind === 'movie'
          ? (p ? `${Math.max(1, Math.round((p.d - p.t) / 60))} dk kaldı` : '')
          : (c.done && c.next ? `Sıradaki: S${c.next.season} B${c.next.episode}` : `S${c.item.season} B${c.item.episode}` + (p ? ` · ${Math.max(1, Math.round((p.d - p.t) / 60))} dk kaldı` : ''));
        return el('div', { class: 'card cont-card', title: c.name, onclick: () => App.cont.resume(c) },
          poster(c.poster, c.name),
          el('div', { class: 'meta' }, el('b', {}, c.name), el('small', {}, sub), progressBar(f)));
      })));
    }
    group.onchange = filter;
    search.oninput = App.debounce(filter, 200);
    App.on('data', () => { groups(); filter(); });
    App.on('lock', () => { groups(); filter(); });
    App.on('favs', () => App.view.current === pre + (kind === 'movie' ? 's' : '') && filter());
    App.on('view', (v) => { if ((v === 'movies' && kind === 'movie') || (v === 'series' && kind === 'series')) filter(); });
    App.on('profile', () => { groups(); filter(); });
    App.on('cont', () => drawCont(!!search.value || group.value !== ALL));
    App.on('vodmarks', () => App.view.current === pre + (kind === 'movie' ? 's' : '') && filter());
  }
  section('movie');
  section('series');

  const kidsNow = () => App.profile && App.profile.kids;
  /** Afiş köşesindeki işaretler: ✓ izlendi, 🔖 daha sonra izle */
  function badges(x) {
    const s = M.seen(x), l = !s && M.later(x);
    return (s || l) && el('span', { class: 'vm-badge' + (s ? ' seen' : ''), title: s ? 'İzlendi' : 'Daha sonra izle' }, s ? '✓' : '🔖');
  }
  const laterBtn = (x) => {
    const lbl = (on) => (on ? '🔖 Listede' : '🔖 Daha sonra izle');
    const b = el('button', { class: 'btn' + (M.later(x) ? ' on' : ''), title: '"Daha sonra izle" listesine ekle / çıkar' }, lbl(M.later(x)));
    b.onclick = () => { const on = M.toggleLater(x); b.textContent = lbl(on); b.classList.toggle('on', on); };
    return b;
  };
  const seenBtn = (x, after) => {
    const lbl = (on) => (on ? '✓ İzlendi' : '○ İzlendi olarak işaretle');
    const b = el('button', { class: 'btn' + (M.seen(x) ? ' on' : ''), title: 'İzlendi işaretini aç / kapat' }, lbl(M.seen(x)));
    b.onclick = () => { const on = M.toggleSeen(x); b.textContent = lbl(on); b.classList.toggle('on', on); after && after(on); };
    return b;
  };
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
          !kidsNow() && el('button', { class: 'btn', onclick: () => App.downloads.start(m) }, '⬇ İndir'),
          !kidsNow() && favBtn(m), laterBtn(m), seenBtn(m)),
        info)));
    const d = await App.sources.movieInfo(m);
    const lines = [d.plot || d.description, d.genre && 'Tür: ' + d.genre, d.duration && 'Süre: ' + d.duration,
      d.director && 'Yönetmen: ' + d.director, (d.cast || d.actors) && 'Oyuncular: ' + (d.cast || d.actors),
      d.releasedate && 'Yayın: ' + d.releasedate].filter(Boolean);
    info.replaceChildren(App.tmdb.box('movie', m, d.tmdb_id || d.tmdb || m.tmdb, lines.map((l) => el('p', {}, l))));
  }

  /** Dizinin bölümleri, sıralı ve her biri bir sonrakini bilerek. */
  async function episodes(s) {
    const eps = (await App.sources.seriesEpisodes(s)).slice();
    eps.sort((a, b) => a.season - b.season || a.episode - b.episode);
    eps.forEach((e, i) => { e.series = s.name; e.sid = s.id; e.sposter = s.poster; e.sgroup = s.group; e.next = eps[i + 1] || null; e.label = `${s.name} — S${e.season} B${e.episode}`; });
    return eps;
  }
  const epName = (e) => `${e.label}${e.name && !/^Bölüm/.test(e.name) ? ' · ' + e.name : ''}`;

  async function showSeries(s) {
    const body = el('div', {}, el('p', { class: 'muted' }, 'Bölümler yükleniyor…'));
    App.modal.open(el('div', { class: 'm-head' }, s.poster && el('img', { src: s.poster, alt: '', referrerPolicy: 'no-referrer' }),
      el('div', { class: 'm-info' }, el('h2', {}, s.name),
        el('p', { class: 'muted' }, [s.group, s.year, s.rating && s.rating !== '0' && '★ ' + s.rating].filter(Boolean).join(' · ')),
        el('div', { class: 'm-actions' }, !kidsNow() && favBtn(s), laterBtn(s), seenBtn(s)), App.tmdb.box('tv', s, s.tmdb, s.plot ? [el('p', {}, s.plot)] : []))), body);
    let eps;
    try { eps = await episodes(s); }
    catch (e) { body.replaceChildren(el('p', {}, 'Bölümler yüklenemedi: ' + e.message)); return; }
    if (!eps.length) { body.replaceChildren(el('p', { class: 'muted' }, 'Bölüm bulunamadı.')); return; }
    const seasons = [...new Set(eps.map((e) => e.season))];
    const prog = App.prefs.get('progress', {});
    const lastWatched = eps.filter((e) => prog[e.url]).sort((a, b) => prog[b.url].at - prog[a.url].at)[0];
    let cur = lastWatched ? lastWatched.season : seasons[0];
    const tabs = el('div', { class: 'tabs' }), list = el('div');
    const playEp = (e) => { App.modal.close(); App.player.play({ ...e, name: epName(e), kind: 'episode' }, { theater: true }); };
    const drawSeason = () => {
      tabs.replaceChildren(...seasons.map((n) => el('button', { class: 'btn' + (n === cur ? ' on' : ''), onclick: () => { cur = n; drawSeason(); } }, `${n}. Sezon`)));
      list.replaceChildren(...eps.filter((e) => e.season === cur).map((e) => el('div', { class: 'ep' + (M.seen({ ...e, kind: 'episode' }) ? ' seen' : '') },
        el('span', { class: 'num' }, e.episode),
        el('div', { class: 'row-text' }, el('b', {}, e.name), e.duration && el('small', {}, e.duration), progressBar(progressOf(e.url))),
        el('button', { class: 'icon ep-seen', title: 'İzlendi işaretini aç / kapat', onclick: () => { M.toggle('watched', { ...e, kind: 'episode' }); drawSeason(); } },
          M.seen({ ...e, kind: 'episode' }) ? '✓' : '○'),
        el('button', { class: 'icon', title: 'Oynat', onclick: () => playEp(e) }, '▶'),
        !kidsNow() && el('button', { class: 'icon', title: 'İndir', onclick: () => App.downloads.start({ ...e, name: e.label + (e.name ? ' · ' + e.name : '') }) }, '⬇'))));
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
