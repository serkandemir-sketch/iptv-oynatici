/* "Bugün" paneli (bilgisayar): saat, hava durumu, izlemeye devam et, son kanallar, bugünkü maçlar,
 * hatırlatıcılar ve radyolar tek ekranda. MIT Lisansı. TV'de şimdilik kapalı. */
'use strict';
(() => {
  if (App.tv && App.tv.on) return;
  const { $, el } = App;
  // İstenirse program bu sayfayla açılır (app.js kayıtlı sayfayı açar)
  if (App.prefs.get('todayStart', false)) App.prefs.set('view', 'today');

  const view = el('section', { class: 'view', id: 'view-today' });
  $('main.views').prepend(view);
  const btn = el('button', { 'data-view': 'today' }, el('span', {}, '🏠'), 'Bugün');
  ($('#railWeather') || $('#rail .brand')).after(btn);

  const fmtDate = new Intl.DateTimeFormat('tr-TR', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });
  const greet = (h) => (h < 5 ? 'İyi geceler' : h < 11 ? 'Günaydın' : h < 17 ? 'İyi günler' : h < 22 ? 'İyi akşamlar' : 'İyi geceler');
  const clock = el('div', { class: 'td-clock' });
  const card = (title, ...kids) => el('div', { class: 'td-card' }, el('h3', {}, title), ...kids);
  const empty = (t) => el('p', { class: 'muted small' }, t);

  function tick() {
    const d = new Date();
    clock.replaceChildren(el('div', { class: 'td-time' }, d.toLocaleTimeString('tr-TR', { hour: '2-digit', minute: '2-digit' })),
      el('div', {}, el('b', {}, greet(d.getHours()) + ' 😺'), el('div', { class: 'muted' }, fmtDate.format(d))));
  }

  function weatherCard() {
    const box = card('🌤️ Hava durumu', empty('Yükleniyor…'));
    const W = App.weather; if (!W) return box;
    W.get().then((d) => {
      const c = d.current, now = W.info(c.weather_code, c.is_day);
      box.replaceChildren(el('h3', {}, `🌤️ ${W.city().name}`),
        el('div', { class: 'td-wx', onclick: () => W.show(), title: '7 günlük tahmin' },
          el('span', { class: 'wx-big' }, now.icon),
          el('div', {}, el('b', { class: 'wx-temp' }, `${Math.round(c.temperature_2m)}°`), el('div', {}, now.text),
            el('small', { class: 'muted' }, `Hissedilen ${Math.round(c.apparent_temperature)}°`))),
        el('div', { class: 'td-wxdays' }, ...W.days(d).slice(1, 4).map((x) => el('div', {}, el('small', {}, x.name), el('span', {}, W.info(x.code).icon), el('small', {}, `${x.max}° / ${x.min}°`)))));
    }).catch(() => box.replaceChildren(el('h3', {}, '🌤️ Hava durumu'), empty('Hava durumu alınamadı.')));
    return box;
  }

  function contCard() {
    const C = App.cont; if (!C) return null;
    const list = [...C.list('movie'), ...C.list('series')].sort((a, b) => b.at - a.at).slice(0, 6);
    return card('▶ İzlemeye devam et', list.length ? el('div', { class: 'td-posters' }, ...list.map((c) => el('div', { class: 'td-poster', title: c.name, onclick: () => C.resume(c) },
      c.poster ? el('img', { src: c.poster, alt: '', loading: 'lazy', referrerPolicy: 'no-referrer', onerror: (e) => { e.target.replaceWith(el('div', { class: 'ph' }, '🎬')); } }) : el('div', { class: 'ph' }, '🎬'),
      el('small', {}, c.kind === 'series' && c.item ? `${c.name} · S${(c.done && c.next ? c.next : c.item).season} B${(c.done && c.next ? c.next : c.item).episode}` : c.name))))
      : empty('Yarım kalan film veya dizi yok.'));
  }

  function channelsCard() {
    const hist = App.prefs.get('history', []).map((u) => App.live && App.live.byUrl(u)).filter(Boolean).slice(0, 8);
    return card('📡 Son izlenen kanallar', hist.length ? el('div', { class: 'td-chs' }, ...hist.map((c) => {
      let now = ''; try { const { cur } = App.epg.nowNext(c); now = (cur && cur.t) || ''; } catch {}
      return el('button', { class: 'td-ch', title: c.name, onclick: () => { App.view.show('live'); App.player.play(c); } },
        App.logo(c.logo, c.name), el('div', { class: 'row-text' }, el('b', {}, c.name), now && el('small', { class: 'muted' }, now)));
    })) : empty(App.sources.data.live.length || !App.prefs.get('activeList') ? 'Henüz kanal izlemediniz.' : 'Kanal listesi yükleniyor…'));
  }

  function sportsCard() {
    const box = card('⚽ Bugünkü maçlar', empty('Yükleniyor…'));
    if (!App.sports || !App.sports.today) return null;
    App.sports.today().then((ls) => {
      const evs = ls.flatMap((l) => l.events.map((e) => ({ l, e }))).sort((a, b) => {
        const st = (x) => (x.e.status.type.state === 'in' ? 0 : x.e.status.type.state === 'pre' ? 1 : 2);
        return st(a) - st(b) || new Date(a.e.date) - new Date(b.e.date);
      }).slice(0, 8);
      box.replaceChildren(el('h3', {}, '⚽ Bugünkü maçlar'), ...(evs.length ? evs.map(({ l, e }) => {
        const c = e.competitions[0], [h, a] = [c.competitors.find((x) => x.homeAway === 'home'), c.competitors.find((x) => x.homeAway === 'away')];
        const st = e.status.type.state;
        const mid = st === 'pre' ? App.fmtTime(e.date) : `${h.score} - ${a.score}`;
        return el('div', { class: 'td-match' + (st === 'in' ? ' live' : ''), onclick: () => App.view.show('sports') },
          el('small', { class: 'muted' }, l.name), el('span', {}, h.team.shortDisplayName), el('b', {}, mid), el('span', {}, a.team.shortDisplayName),
          st === 'in' && el('small', { class: 'td-live' }, '● ' + (e.status.displayClock || 'CANLI')));
      }) : [empty('Bugün seçili liglerde maç yok.')]));
    }).catch(() => box.replaceChildren(el('h3', {}, '⚽ Bugünkü maçlar'), empty('Skorlar alınamadı.')));
    return box;
  }

  function remindersCard() {
    const R = App.reminders; if (!R) return null;
    const now = Date.now();
    const list = R.list.filter((r) => r.e > now && r.s < now + 24 * 3600e3).sort((a, b) => a.s - b.s).slice(0, 6);
    if (!list.length) return null;
    return card('🔔 Yaklaşan hatırlatıcı ve kayıtlar', ...list.map((r) => el('div', { class: 'td-rem' },
      el('b', {}, App.fmtTime(r.s)), el('span', {}, `${r.type === 'record' ? '⏺' : '🔔'} ${r.title}`), el('small', { class: 'muted' }, r.ch))));
  }

  function radioCard() {
    const R = App.radio; if (!R) return null;
    const list = [...R.favs(), ...R.recent().filter((x) => !R.isFav(x))].slice(0, 6);
    return card('📻 Radyolarım', list.length ? el('div', { class: 'td-chs' }, ...list.map((s) => el('button', { class: 'td-ch', title: s.name, onclick: () => R.play(s) },
      R.logo(s, 'rc-logo'), el('div', { class: 'row-text' }, el('b', {}, s.name), el('small', { class: 'muted' }, R.isFav(s) ? '★ Favori' : 'Son dinlenen')))))
      : el('div', {}, empty('Henüz radyo dinlemediniz.'), el('button', { class: 'btn', onclick: () => App.view.show('radio') }, '📻 Radyolara göz at')));
  }

  function render() {
    if (App.view.current !== 'today') return;
    tick();
    const start = el('label', { class: 'chk small' }, el('input', { type: 'checkbox', checked: App.prefs.get('todayStart', false),
      onchange: (e) => App.prefs.set('todayStart', e.target.checked) }), 'Program açılınca bu sayfa açılsın');
    view.replaceChildren(el('div', { class: 'td' },
      el('div', { class: 'td-head' }, clock, start),
      el('div', { class: 'td-grid' }, ...[weatherCard(), contCard(), channelsCard(), sportsCard(), remindersCard(), radioCard()].filter(Boolean))));
  }
  setInterval(() => App.view.current === 'today' && tick(), 10e3);
  App.on('view', (v) => v === 'today' && render());
  App.on('data', () => App.view.current === 'today' && render());
})();
