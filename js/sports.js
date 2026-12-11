/* Spor merkezi: canlı skorlar ve spor kanalları. MIT Lisansı.
 * Skorlar ESPN'in herkese açık skor tablosu verisinden alınır (resmî bir API değildir; değişebilir). */
'use strict';
(() => {
  const { $, el } = App;
  const LEAGUES = [
    ['soccer/tur.1', 'Süper Lig'], ['soccer/uefa.champions', 'Şampiyonlar Ligi'], ['soccer/uefa.europa', 'Avrupa Ligi'],
    ['soccer/uefa.europa.conf', 'Konferans Ligi'], ['soccer/eng.1', 'Premier Lig'], ['soccer/esp.1', 'La Liga'],
    ['soccer/ita.1', 'Serie A'], ['soccer/ger.1', 'Bundesliga'], ['soccer/fra.1', 'Ligue 1'],
    ['soccer/fifa.world', 'Dünya Kupası'], ['basketball/nba', 'NBA'],
  ];
  const SPORT_RE = /spor|sport|bein|eurosport|exxen|futbol|football|soccer|nba|basket|tivibu ?spor|s ?sport|tabii ?spor|a ?spor|ht ?spor|trt ?spor|smart ?spor|dazn|arena/i;
  let timer = 0, loading = false;

  const S = (App.sports = {
    LEAGUES,
    enabled() { return App.prefs.get('leagues', LEAGUES.map((l) => l[0])); },
    async load() {
      if (loading) return;
      loading = true; $('#sportsStatus').textContent = 'Yükleniyor…';
      const off = +$('#sportsDay').value;
      const res = await this.fetchDay(off).catch(() => []);
      loading = false;
      if (off === 0) this.last = res; // "Yayın bul" için bugünün maçları
      this.render(res);
      const live = res.some((l) => l.events.some((e) => e.status.type.state === 'in'));
      const errs = res.filter((l) => l.error).length;
      $('#sportsStatus').textContent = `${App.fmtTime(Date.now())} güncellendi` + (live ? ' · canlı maçlar her dakika yenilenir' : '') +
        (errs === res.length && res.length ? ' · skor sunucusuna ulaşılamadı' : '');
      clearTimeout(timer);
      if (live && off === 0) timer = setTimeout(() => App.view.current === 'sports' && this.load(), 60000);
    },
    /** Bugünün maçları (Bugün paneli için; 10 dakikalık önbellek). */
    async today() {
      if (this.last && this.lastAt > Date.now() - 600e3) return this.last;
      this.last = await this.fetchDay(0); this.lastAt = Date.now();
      return this.last;
    },
    /** off günü (0: bugün) için açık liglerin maçları. */
    async fetchDay(off) {
      const d = new Date(Date.now() + off * 864e5);
      const ymd = `${d.getFullYear()}${String(d.getMonth() + 1).padStart(2, '0')}${String(d.getDate()).padStart(2, '0')}`;
      const want = LEAGUES.filter((l) => this.enabled().includes(l[0]));
      const res = await Promise.all(want.map(async ([id, name]) => {
        const url = `https://site.api.espn.com/apis/site/v2/sports/${id}/scoreboard?dates=${ymd}`;
        try {
          let r;
          // Yerel sunucu varsa onun üzerinden, yoksa doğrudan (ESPN CORS izni veriyor)
          try { r = App.net.useProxy ? await App.net.fetch(url) : await fetch(url); }
          catch { r = App.net.useProxy ? await fetch(url) : await App.net.fetch(url); }
          if (!r.ok) throw new Error('HTTP ' + r.status);
          const j = await r.json();
          return { id, name, logo: j.leagues && j.leagues[0] && j.leagues[0].logos && j.leagues[0].logos[0] && j.leagues[0].logos[0].href, events: j.events || [] };
        } catch { return { id, name, events: [], error: true }; }
      }));
      if (off === 0) this.lastAt = Date.now();
      return res;
    },
    render(leagues) {
      const box = $('#scores');
      const blocks = leagues.filter((l) => l.events.length).map((l) => el('div', { class: 'league' },
        el('h3', {}, l.logo && el('img', { src: l.logo, alt: '' }), l.name),
        ...l.events.sort((a, b) => new Date(a.date) - new Date(b.date)).map(matchRow)));
      box.replaceChildren(...(blocks.length ? blocks : [el('div', { class: 'empty' }, 'Seçilen ligler için bu gün maç yok.')]),
        el('p', { class: 'muted small' }, 'Skor verisi ESPN tarafından herkese açık olarak sunulan veriden alınır. Ligleri Ayarlar bölümünden seçebilirsiniz.'));
    },
    channels() {
      const box = $('#sportsChannels');
      const list = App.sources.data.live.filter((c) => SPORT_RE.test(c.group) || SPORT_RE.test(c.name)).slice(0, 300);
      box.replaceChildren(...(list.length ? list.map((c) => {
        const { cur } = App.epg.nowNext(c);
        return el('div', { class: 'sch', onclick: () => App.player.play(c) }, App.logo(c.logo, c.name),
          el('div', { class: 'row-text' }, el('b', {}, c.name), cur && el('small', {}, cur.t)));
      }) : [el('p', { class: 'muted small' }, 'Listede spor kanalı bulunamadı.')]));
    },
  });

  function matchRow(e) {
    const comp = e.competitions[0];
    const home = comp.competitors.find((c) => c.homeAway === 'home') || comp.competitors[0];
    const away = comp.competitors.find((c) => c.homeAway === 'away') || comp.competitors[1];
    const st = e.status.type.state;
    const label = st === 'pre' ? App.fmtTime(e.date) : st === 'in' ? (e.status.displayClock && e.status.displayClock !== "0'" ? e.status.displayClock : e.status.type.shortDetail) : (e.status.type.completed ? 'MS' : e.status.type.shortDetail);
    const team = (c, cls) => el('div', { class: 'team ' + cls },
      cls === 'away' && c.team.logo && el('img', { src: c.team.logo, alt: '' }),
      el('span', {}, c.team.shortDisplayName || c.team.displayName),
      cls === 'home' && c.team.logo && el('img', { src: c.team.logo, alt: '' }));
    return el('div', { class: 'match', onclick: () => findBroadcast(e, home, away) },
      el('span', { class: 'st' + (st === 'in' ? ' live' : '') }, label),
      team(home, 'home'),
      el('span', { class: 'score' }, st === 'pre' ? '–' : `${home.score ?? 0} - ${away.score ?? 0}`),
      team(away, 'away'));
  }

  /** Maçı rehberde arar ve yayınlayan kanalları listeler. */
  function findBroadcast(e, home, away) {
    const t = new Date(e.date).getTime();
    const words = [home.team.shortDisplayName, away.team.shortDisplayName, home.team.name, away.team.name].filter(Boolean)
      .flatMap((w) => w.split(/\s+/)).filter((w) => w.length >= 4);
    const hits = App.epg.search([...new Set(words)], t - 2 * 3600e3, t + 3 * 3600e3);
    App.modal.open(el('h2', {}, `${home.team.displayName} – ${away.team.displayName}`),
      el('p', { class: 'muted' }, `${App.fmtDay(t)} ${App.fmtTime(t)}` + (comp(e).venue ? ' · ' + comp(e).venue.fullName : '')),
      el('h3', {}, 'Rehberde bulunan yayınlar'),
      ...(hits.length ? hits.slice(0, 30).map(({ ch, p }) => el('div', { class: 'sch', onclick: () => { App.modal.close(); App.player.play(ch); App.view.show('live'); } },
        App.logo(ch.logo, ch.name), el('div', { class: 'row-text' }, el('b', {}, ch.name), el('small', {}, `${App.fmtTime(p.s)}–${App.fmtTime(p.e)} ${p.t}`)),
        p.s > Date.now() && el('button', { class: 'btn', onclick: (ev) => { ev.stopPropagation(); App.reminders.add(ch, p, 'remind'); } }, '🔔')))
        : [el('p', { class: 'muted' }, App.epg.byId.size ? 'Rehberde bu maçı yayınlayan kanal bulunamadı.' : 'Yayın aramak için TV rehberi gerekli.')]));
  }
  const comp = (e) => e.competitions[0];

  $('#sportsDay').onchange = () => S.load();
  $('#sportsRefresh').onclick = () => S.load();
  App.on('view', (v) => { if (v === 'sports') { S.load(); S.channels(); } });
  App.on('data', () => App.view.current === 'sports' && S.channels());
  App.on('epg', () => App.view.current === 'sports' && S.channels());
})();
