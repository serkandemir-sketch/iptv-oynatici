/* Film ve dizi bilgileri (TMDB, themoviedb.org): Türkçe özet, puan, türler, oyuncular ve fragman. MIT Lisansı.
 * Kullanıcının kendi ücretsiz TMDB anahtarıyla çalışır; anahtar yoksa hiçbir istek yapılmaz.
 * "This product uses the TMDB API but is not endorsed or certified by TMDB." */
'use strict';
(() => {
  const { el } = App;
  const A = window.AndroidTV;
  const IMG = 'https://image.tmdb.org/t/p/';
  const CACHE = 'mimi-tmdb'; // yedeğe girmesin diye "iptv." ile başlamıyor
  const mem = new Map();

  const D = (App.tmdb = {
    base: 'https://api.themoviedb.org/3',
    key: () => App.prefs.get('tmdbKey', '').trim(),
    has: () => !!D.key(),

    /** Listedeki adı aramaya uygun hâle getirir: "TR: Yüzüklerin Efendisi (2001) [Dublaj] 4K" → ad + yıl. */
    clean(name) {
      let s = String(name || '');
      // Yıl yalnızca parantez içinde veya " - 2010" biçimindeyse alınır ("Blade Runner 2049" adın parçası)
      const y = s.match(/\(((?:19|20)\d\d)\)|\s-\s*((?:19|20)\d\d)\s*$/);
      const year = y ? +(y[1] || y[2]) : 0;
      s = s.replace(/^\s*(?:\[[^\]]*\]|\|[^|]*\||[A-Z]{2,3}\s*[:|]|[A-Z]{2,3}\s+-\s+)\s*/, '') // "TR: ", "[TR] ", "|TR| ", "TR - "
        .replace(/\((?:19|20)\d\d\)|\s-\s*(?:19|20)\d\d\s*$/g, ' ')
        .replace(/\[[^\]]*\]|\([^)]*\)/g, ' ')
        .replace(/\b(4k|uhd|fhd|hd|sd|hevc|x26[45]|multi|tr ?dublaj|türkçe ?dublaj|dublaj|altyaz[ıi]l[ıi]|altyaz[ıi]|tr ?altyaz[ıi])\b/gi, ' ')
        .replace(/[|_]+/g, ' ').replace(/\s+-\s*$/, '').replace(/\s+/g, ' ').trim();
      return { q: s, year };
    },

    async get(path, params = {}) {
      const k = D.key(); if (!k) throw new Error('nokey');
      const bearer = k.length > 40; // v4 okuma anahtarı (eyJ…) veya v3 API anahtarı
      const u = new URL(D.base + path);
      for (const [a, b] of Object.entries({ language: 'tr-TR', ...params })) if (b != null && b !== '') u.searchParams.set(a, b);
      if (!bearer) u.searchParams.set('api_key', k);
      const r = await fetch(u, { headers: bearer ? { Authorization: 'Bearer ' + k, accept: 'application/json' } : { accept: 'application/json' } });
      if (r.status === 401) throw new Error('key');
      if (!r.ok) throw new Error('HTTP ' + r.status);
      return r.json();
    },

    load() { try { return JSON.parse(localStorage.getItem(CACHE) || '{}'); } catch { return {}; } },
    store(id, v) {
      mem.set(id, v);
      try {
        const c = D.load(); c[id] = { ...v, at: Date.now() };
        const keys = Object.keys(c); if (keys.length > 300) keys.sort((a, b) => c[a].at - c[b].at).slice(0, keys.length - 300).forEach((x) => delete c[x]);
        localStorage.setItem(CACHE, JSON.stringify(c));
      } catch {}
    },

    /** Bir film ('movie') veya dizi ('tv') için bilgiler. tmdbId biliniyorsa (Xtream bazen verir) doğrudan alınır. */
    async info(kind, name, tmdbId, year0) {
      const { q, year } = D.clean(name);
      const id0 = `${kind}:${tmdbId || q.toLocaleLowerCase('tr') + ':' + (year0 || year || '')}`;
      if (mem.has(id0)) return mem.get(id0);
      const c = D.load()[id0];
      if (c && Date.now() - c.at < 14 * 864e5) { mem.set(id0, c); return c; }
      let id = +tmdbId || 0;
      if (!id) {
        if (!q) return null;
        const y = year0 || year;
        let res = (await D.get(`/search/${kind}`, { query: q, [kind === 'movie' ? 'year' : 'first_air_date_year']: y || '' })).results || [];
        if (!res.length && y) res = (await D.get(`/search/${kind}`, { query: q })).results || [];
        if (!res.length) { D.store(id0, { none: true }); return null; }
        id = res[0].id;
      }
      const d = await D.get(`/${kind}/${id}`, { append_to_response: 'credits,videos', include_video_language: 'tr,en,null' });
      let overview = d.overview;
      if (!overview) try { overview = (await D.get(`/${kind}/${id}`, { language: 'en-US' })).overview; } catch {}
      const vids = ((d.videos && d.videos.results) || []).filter((v) => v.site === 'YouTube');
      const trailer = vids.find((v) => v.type === 'Trailer' && v.iso_639_1 === 'tr') || vids.find((v) => v.type === 'Trailer') || vids.find((v) => v.type === 'Teaser') || vids[0];
      const crew = (d.credits && d.credits.crew) || [];
      const v = {
        id, kind,
        title: d.title || d.name || '', original: d.original_title || d.original_name || '',
        year: (d.release_date || d.first_air_date || '').slice(0, 4),
        vote: d.vote_average ? Math.round(d.vote_average * 10) / 10 : 0,
        runtime: d.runtime || (d.episode_run_time && d.episode_run_time[0]) || 0,
        seasons: d.number_of_seasons || 0,
        genres: (d.genres || []).map((g) => g.name),
        overview: overview || '',
        director: kind === 'movie' ? crew.filter((x) => x.job === 'Director').map((x) => x.name).slice(0, 2) : (d.created_by || []).map((x) => x.name).slice(0, 2),
        cast: ((d.credits && d.credits.cast) || []).slice(0, 10).map((x) => ({ n: x.name, c: x.character || '', p: x.profile_path || '' })),
        trailer: trailer ? trailer.key : '',
        backdrop: d.backdrop_path || '', poster: d.poster_path || '',
      };
      D.store(id0, v);
      return v;
    },

    /** Fragmanı açar: TV'de YouTube uygulamasında, bilgisayarda pencere içinde. */
    trailer(key, title) {
      if (!key) return;
      const url = 'https://www.youtube.com/watch?v=' + encodeURIComponent(key);
      if (A && A.openUrl) return A.openUrl(url);
      App.modal.open(el('h2', {}, '🎬 Fragman' + (title ? ': ' + title : '')),
        el('div', { class: 'trailer' }, el('iframe', {
          src: `https://www.youtube-nocookie.com/embed/${encodeURIComponent(key)}?autoplay=1&rel=0`,
          allow: 'autoplay; encrypted-media; picture-in-picture; fullscreen', allowFullscreen: true, referrerPolicy: 'strict-origin-when-cross-origin',
        })),
        el('p', { class: 'muted small' }, 'Açılmazsa: ', el('a', { href: url, target: '_blank', rel: 'noopener' }, 'YouTube\'da izle')));
    },

    /** Film/dizi penceresine eklenen bilgi kutusu. Anahtar yoksa nasıl alınacağını söyleyen kısa bir not. */
    box(kind, item, extraId, fallback = []) {
      const box = el('div', { class: 'tmdb' });
      const fb = (msg) => box.replaceChildren(...fallback, msg && el('p', { class: 'muted small' }, msg));
      if (!D.has()) {
        fb(!(App.profile && App.profile.kids) && 'ℹ️ Fragman, oyuncular ve Türkçe özet için Ayarlar → Film ve dizi bilgileri bölümüne ücretsiz bir TMDB anahtarı girin.');
        return box;
      }
      box.append(el('p', { class: 'muted small' }, 'TMDB bilgileri yükleniyor…'));
      const tmdbId = extraId || item.tmdb || item.tmdb_id || '';
      D.info(kind, item.series || item.name, tmdbId, item.year && String(item.year).slice(0, 4)).then((v) => {
        if (!v || v.none) { fb(fallback.length ? '' : 'TMDB\'de bulunamadı.'); return; }
        const facts = [v.year, v.vote && `★ ${v.vote.toLocaleString('tr')}/10`, v.runtime && `${v.runtime} dk`, v.seasons && `${v.seasons} sezon`, v.genres.slice(0, 3).join(', ')].filter(Boolean).join(' · ');
        box.replaceChildren(...[
          v.backdrop && el('div', { class: 'tmdb-bg', style: `background-image:url("${IMG}w780${v.backdrop}")` }),
          el('div', { class: 'tmdb-head' },
            el('div', {}, el('b', {}, v.title + (v.original && v.original !== v.title ? ` (${v.original})` : '')), el('small', { class: 'muted' }, facts)),
            v.trailer && el('button', { class: 'btn primary', onclick: () => D.trailer(v.trailer, v.title) }, '▶ Fragman')),
          v.overview && el('p', { class: 'tmdb-ov' }, v.overview),
          v.director.length > 0 && el('p', { class: 'small' }, (kind === 'movie' ? 'Yönetmen: ' : 'Yaratıcı: ') + v.director.join(', ')),
          v.cast.length > 0 && el('div', { class: 'tmdb-cast' }, ...v.cast.map((p) => el('div', { class: 'tmdb-p' },
            p.p ? el('img', { src: IMG + 'w185' + p.p, alt: '', loading: 'lazy', referrerPolicy: 'no-referrer' }) : el('div', { class: 'tmdb-ph' }, (p.n || '?')[0]),
            el('b', {}, p.n), el('small', {}, p.c)))),
          el('p', { class: 'muted tiny' }, 'Bilgiler: TMDB (themoviedb.org)')].filter(Boolean));
      }).catch((e) => {
        fb(e.message === 'key' ? 'TMDB anahtarı geçersiz. Ayarlar → Film ve dizi bilgileri bölümünden kontrol edin.' : 'TMDB bilgileri alınamadı (' + e.message + ').');
      });
      return box;
    },

    panel() {
      const key = el('input', { type: 'password', value: D.key(), placeholder: 'TMDB API anahtarı (v3) veya okuma erişim anahtarı (v4)', autocomplete: 'off', style: 'flex:1;min-width:220px' });
      const msg = el('p', { class: 'small' });
      const save = async () => {
        App.prefs.set('tmdbKey', key.value.trim());
        if (!key.value.trim()) { msg.textContent = 'Anahtar silindi.'; return; }
        msg.textContent = 'Deneniyor…';
        try { await D.get('/configuration'); msg.textContent = '✅ Anahtar çalışıyor. Film ve dizi pencerelerinde bilgiler görünecek.'; }
        catch (e) { msg.textContent = e.message === 'key' ? '❌ Anahtar geçersiz.' : '⚠️ TMDB\'ye ulaşılamadı: ' + e.message; }
      };
      return el('div', { class: 'panel' }, el('h2', {}, '🎬 Film ve dizi bilgileri (TMDB)'),
        el('p', { class: 'small' }, 'Film ve dizi pencerelerinde Türkçe özet, puan, oyuncular ve fragman gösterilir. Bunun için ücretsiz bir TMDB anahtarı gerekir:'),
        el('ol', { class: 'small' },
          el('li', {}, 'themoviedb.org adresinde ücretsiz hesap açın.'),
          el('li', {}, 'Hesap → Ayarlar → API bölümünden "API anahtarı" isteyin (kişisel kullanım).'),
          el('li', {}, 'Anahtarı aşağıya yapıştırıp Kaydet\'e basın.')),
        el('div', { class: 'm-actions' }, key, el('button', { class: 'btn primary', onclick: save }, 'Kaydet')),
        msg,
        el('p', { class: 'muted small' }, (App.tv && App.tv.on) ? 'İpucu: anahtarı bilgisayardaki MimiTV\'ye girip "📺 TV\'ye / 📱 telefona gönder" ile aktarabilir ya da 📱 Telefondan kumanda ile yazabilirsiniz.' : 'Anahtar, "📺 TV\'ye / 📱 telefona gönder" ile TV\'ye de aktarılır.'),
        el('p', { class: 'muted tiny' }, 'Bu ürün TMDB API\'sini kullanır ancak TMDB tarafından onaylanmamıştır.'));
    },
  });
})();
