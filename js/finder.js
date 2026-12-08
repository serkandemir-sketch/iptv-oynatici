/* Yayın bul: kanal adına değil yayın içeriğine göre arama ("formula", "houston rockets"…). MIT Lisansı.
 * Rehberdeki program adlarını, açıklamalarını ve türlerini, kanal/kategori adlarını ve spor merkezindeki
 * maç bilgisini birlikte tarar; o an yayında olanları ve yakında başlayacakları ayrı gösterir. */
'use strict';
(() => {
  const { $, el } = App;
  const H = 3600e3;

  // Aynı şeyi anlatan farklı yazımlar (Türkçe / İngilizce / kısaltma). Anahtar normalleştirilmiş olmalı.
  const ALIASES = {
    'formula': ['formula 1', 'formula1', 'formula one', 'f1', 'grand prix', 'grand prix', 'formula 2', 'f2', 'formula 3', 'f3', 'formula e'],
    'f1': ['formula 1', 'formula1', 'formula one', 'grand prix'],
    'motogp': ['motogp', 'moto gp', 'moto2', 'moto3'],
    'nba': ['nba', 'basketball', 'basketbol'],
    'basketbol': ['basketbol', 'basketball', 'nba', 'euroleague', 'bsl'],
    'futbol': ['futbol', 'football', 'soccer', 'super lig', 'premier league', 'la liga', 'serie a', 'bundesliga'],
    'super lig': ['super lig', 'trendyol super lig', 'superlig'],
    'sampiyonlar ligi': ['sampiyonlar ligi', 'champions league', 'ucl'],
    'champions league': ['champions league', 'sampiyonlar ligi'],
    'avrupa ligi': ['avrupa ligi', 'europa league', 'uel'],
    'premier lig': ['premier lig', 'premier league'],
    'tenis': ['tenis', 'tennis', 'atp', 'wta', 'wimbledon', 'roland garros', 'us open', 'australian open'],
    'boks': ['boks', 'boxing'],
    'ufc': ['ufc', 'mma'],
    'voleybol': ['voleybol', 'volleyball'],
    'golf': ['golf', 'pga'],
    'nfl': ['nfl', 'american football', 'amerikan futbolu', 'super bowl'],
    'dakar': ['dakar', 'rally', 'ralli'],
    'ralli': ['ralli', 'rally', 'wrc'],
  };
  const STOP = new Set(['ve', 'ile', 'the', 'of', 'vs', 'fc', 'sk', 'and', 'de', 'la', 'canli', 'live', 'mac', 'maci']);

  // Boşlukları koruyan normalleştirme (App.norm boşlukları ve "tr", "hd" gibi kelimeleri siler)
  const N = (s) => (s || '').toLocaleLowerCase('tr').replace(/ı/g, 'i').normalize('NFD').replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]+/g, ' ').trim();
  const esc = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const wordRe = (w) => new RegExp('(^|[^a-z0-9])' + esc(w) + '($|[^a-z0-9])');

  /** Sorgudan aranacak ifadeleri ve puanlarını çıkarır. */
  function terms(query) {
    const q = N(query).replace(/\s+/g, ' ').trim();
    const words = q.split(' ').filter((w) => w.length >= 2 && !STOP.has(w));
    const phrases = new Set([q]);
    for (const [k, list] of Object.entries(ALIASES)) if (q === k || q.includes(k)) list.forEach((a) => phrases.add(a));
    return { q, words, phrases: [...phrases].filter(Boolean).map((p) => ({ p, re: wordRe(p) })) };
  }

  /** Metnin sorguya uygunluk puanı: tam ifade/eş anlamlı 3, tüm kelimeler 2, ayırt edici tek kelime 1. */
  function score(text, T) {
    if (!text) return 0;
    if (T.phrases.some((x) => x.re.test(text))) return 3;
    if (T.words.length > 1 && T.words.every((w) => text.includes(w))) return 2;
    if (T.words.length > 1 && T.words.some((w) => w.length >= 5 && wordRe(w).test(text))) return 1;
    return 0;
  }

  /** Spor merkezindeki maçlardan sorguya uyanlar (ör. "houston rockets" → Rockets maçı). */
  function matches(T) {
    const out = [];
    for (const l of (App.sports && App.sports.last) || []) for (const e of l.events) {
      const c = e.competitions && e.competitions[0]; if (!c) continue;
      const names = c.competitors.map((x) => N([x.team.displayName, x.team.shortDisplayName, x.team.name, x.team.abbreviation].join(' '))).join(' | ');
      const sc = score(names + ' | ' + N(l.name), T);
      if (sc >= 2 || (sc === 1 && T.words.length > 1)) out.push({ league: l, e, c });
    }
    return out;
  }

  const F = (App.finder = {
    run(query) {
      const T = terms(query);
      const now = Date.now(), until = now + 30 * H;
      const live = [], soon = [], chans = [];
      if (!T.q) return { T, live, soon, chans, games: [], vod: [] };
      for (const ch of App.sources.data.live) {
        if (!App.lock.visible(ch) || !App.manage.visible(ch)) continue;
        const chScore = score(N(ch.name + ' | ' + (ch.group || '')), T);
        let best = 0;
        for (const p of App.epg.progs(ch)) {
          if (p.e <= now || p.s > until) continue;
          const sc = score(N(p.t), T) * 2 || score(N((p.c || '') + ' ' + (p.d || '')), T);
          if (!sc) continue;
          best = Math.max(best, sc);
          (p.s <= now ? live : soon).push({ ch, p, sc: sc + chScore * 0.1 });
        }
        if (chScore >= 2 && !best) chans.push({ ch, sc: chScore });
      }
      // Spor merkezindeki maçlar: rehberde takım adlarıyla, maç saatine yakın programları da ekle
      const games = matches(T).map(({ league, e, c }) => {
        const t = new Date(e.date).getTime();
        const words = c.competitors.flatMap((x) => [x.team.shortDisplayName, x.team.name]).filter((w) => w && w.length >= 4);
        const hits = App.epg.search([...new Set(words)], t - 2 * H, t + 4 * H);
        for (const h of hits) {
          const bucket = h.p.s <= now && h.p.e > now ? live : h.p.s > now ? soon : null;
          if (bucket && !bucket.some((x) => x.ch === h.ch && x.p === h.p)) bucket.push({ ch: h.ch, p: h.p, sc: 3 });
        }
        return { league, e, c, t };
      });
      // Film ve diziler (genel arama)
      const vod = [...App.sources.data.movies, ...App.sources.data.series].filter((v) => App.lock.visible(v))
        .map((v) => ({ v, sc: score(N(v.name), T) || (N(v.name).includes(T.q) ? 2 : 0) }))
        .filter((x) => x.sc >= 2).sort((a, b) => b.sc - a.sc).map((x) => x.v);
      const dedupe = (arr) => { const seen = new Set(); return arr.filter((x) => { const k = x.ch.url + '|' + x.p.s; if (seen.has(k)) return false; seen.add(k); return true; }); };
      return {
        T, games, vod,
        live: dedupe(live.sort((a, b) => b.sc - a.sc || a.p.e - b.p.e)),
        soon: dedupe(soon.sort((a, b) => a.p.s - b.p.s || b.sc - a.sc)),
        chans: chans.sort((a, b) => b.sc - a.sc),
      };
    },

    async open(query) {
      query = (query || '').trim();
      if (!query) return;
      App.prefs.set('findHistory', [query, ...App.prefs.get('findHistory', []).filter((q) => q !== query)].slice(0, 8));
      // Spor merkezi verisi yoksa arka planda yükle (takım adıyla aramalar için)
      if (!App.sports.last && App.sports.load) { F.render(query, true); await App.sports.load().catch(() => {}); }
      F.render(query, false);
    },

    render(query, loadingSports) {
      const R = F.run(query), now = Date.now();
      const play = (ch) => { App.modal.close(); App.player.play(ch); App.view.show('live'); };
      const progRow = ({ ch, p }) => {
        const isLive = p.s <= now;
        const r = App.reminders.has(ch, p);
        return el('div', { class: 'f-row', onclick: () => play(ch) },
          App.logo(ch.logo, ch.name),
          el('div', { class: 'row-text' },
            el('b', {}, p.t),
            el('small', {}, `${ch.name} · ${isLive ? '' : App.fmtDay(p.s) + ' '}${App.fmtTime(p.s)}–${App.fmtTime(p.e)}`),
            isLive && el('div', { class: 'progress' }, el('i', { style: `width:${Math.min(100, ((now - p.s) / (p.e - p.s)) * 100)}%` }))),
          isLive ? el('button', { class: 'btn primary' }, '▶ İzle')
            : el('span', { class: 'f-btns' },
              el('button', { class: 'btn' + (r ? ' on' : ''), title: 'Başlayınca haber ver', onclick: (ev) => { ev.stopPropagation(); if (!r) { App.reminders.add(ch, p, 'remind'); ev.target.textContent = '✓'; } } }, r ? '✓' : '🔔'),
              el('button', { class: 'btn', title: 'Zamanlı kaydet', onclick: (ev) => { ev.stopPropagation(); App.reminders.add(ch, p, 'record'); ev.target.textContent = '✓'; } }, '⏺')));
      };
      const section = (title, rows, empty) => [el('h3', {}, title, rows.length ? el('span', { class: 'muted small' }, `  ${rows.length}`) : null),
        ...(rows.length ? [el('div', { class: 'f-list' }, ...rows)] : empty ? [el('p', { class: 'muted small' }, empty)] : [])];
      const noEpg = !App.epg.byId || !App.epg.byId.size;

      App.modal.open(
        el('h2', {}, `"${query}" için yayınlar`),
        noEpg && el('p', { class: 'muted small' }, 'Bu listede TV rehberi yok; yalnızca kanal adlarında aranabildi. Rehber eklemek için Ayarlar → TV rehberi.'),
        R.games.length ? section('Maçlar', R.games.map(({ league, c, t, e }) => el('div', { class: 'f-row' },
          el('span', { class: 'f-live' + (e.status.type.state === 'in' ? ' on' : '') }, e.status.type.state === 'in' ? 'CANLI' : App.fmtTime(t)),
          el('div', { class: 'row-text' }, el('b', {}, c.competitors.map((x) => x.team.displayName).join(' – ')),
            el('small', {}, `${league.name} · ${e.status.type.shortDetail || ''}`))))) : null,
        ...section('🔴 Şu an yayında', R.live.slice(0, 40).map(progRow),
          noEpg ? '' : 'Şu an bu içerikte yayın yapan kanal rehberde bulunamadı.' + (R.games.length ? ' Maç saatine yakın yayınlar aşağıda.' : '')),
        ...section('🕒 Yakında (30 saat)', R.soon.slice(0, 60).map(progRow), noEpg ? '' : 'Yakında başlayacak bir yayın bulunamadı.'),
        R.chans.length ? section('📺 Adı uyan kanallar', R.chans.slice(0, 40).map(({ ch }) => {
          const { cur } = App.epg.nowNext(ch);
          return el('div', { class: 'f-row', onclick: () => play(ch) }, App.logo(ch.logo, ch.name),
            el('div', { class: 'row-text' }, el('b', {}, ch.name), el('small', {}, [ch.group, cur && `Şimdi: ${cur.t}`].filter(Boolean).join(' · '))),
            el('button', { class: 'btn primary' }, '▶ İzle'));
        })) : null,
        R.vod.length ? section('🎬 Filmler ve diziler', R.vod.slice(0, 30).map((v) => el('div', { class: 'f-row', onclick: () => { App.modal.close(); v.kind === 'series' ? App.vod.showSeries(v) : App.vod.showMovie(v); } },
          App.logo(v.poster, v.name), el('div', { class: 'row-text' }, el('b', {}, v.name), el('small', {}, (v.kind === 'series' ? 'Dizi' : 'Film') + (v.group ? ' · ' + v.group : ''))),
          el('button', { class: 'btn' }, 'Aç')))) : null,
        loadingSports && el('p', { class: 'muted small' }, 'Spor merkezinden maç bilgisi alınıyor…'),
        !R.live.length && !R.soon.length && !R.chans.length && !R.games.length && !R.vod.length && !loadingSports &&
          el('p', {}, 'Sonuç yok. Daha kısa bir kelime deneyin (ör. "rockets", "formula").'));
    },
  });

  /* Arama kutusu: canlı TV çubuğunda */
  const input = $('#findInput');
  const go = () => F.open(input.value);
  input.addEventListener('keydown', (e) => { if (e.key === 'Enter') go(); });
  $('#findBtn').onclick = go;
  const dl = $('#findHistory');
  const fillHist = () => dl.replaceChildren(...App.prefs.get('findHistory', []).map((q) => el('option', { value: q })));
  input.addEventListener('focus', fillHist);
})();
