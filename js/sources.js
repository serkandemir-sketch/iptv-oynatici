/* Çalma listeleri: M3U (adres/dosya) ve Xtream Codes. MIT Lisansı. */
'use strict';
(() => {
  const VOD_EXT = /\.(mp4|mkv|avi|mov|wmv|m4v|webm|mpg|mpeg)(\?|$)/i;
  const SXE = /^(.*?)[\s._\-:|]*\bS(\d{1,2})\s*[._\-]?\s*E(\d{1,3})\b/i;

  function parseAttrs(s) {
    const out = {}; let end = 0;
    for (const m of s.matchAll(/([\w-]+)="([^"]*)"/g)) { out[m[1].toLowerCase()] = m[2]; end = m.index + m[0].length; }
    return { attrs: out, end };
  }

  /** M3U metnini kanal / film / dizi listelerine ayırır. */
  function fromM3U(text) {
    const live = [], movies = [], seriesMap = new Map();
    let epgUrl = '', info = null, n = 0, head = { type: '', src: '', days: 0 };
    for (const raw of text.split(/\r?\n/)) {
      const line = raw.trim();
      if (!line) continue;
      if (line.startsWith('#EXTM3U')) {
        const { attrs } = parseAttrs(line);
        epgUrl = (attrs['url-tvg'] || attrs['x-tvg-url'] || '').split(',')[0].trim();
        head = { type: (attrs.catchup || '').toLowerCase(), src: attrs['catchup-source'] || '', days: Number(attrs['catchup-days']) || 0 };
      } else if (line.startsWith('#EXTINF')) {
        const { attrs, end } = parseAttrs(line);
        const comma = line.indexOf(',', end || line.indexOf(':'));
        info = {
          name: (comma >= 0 ? line.slice(comma + 1) : '').trim() || attrs['tvg-name'] || '',
          logo: attrs['tvg-logo'] || '', group: attrs['group-title'] || '',
          epgId: attrs['tvg-id'] || '', type: (attrs['tvg-type'] || attrs.type || '').toLowerCase(),
          cuType: (attrs.catchup || attrs['catchup-type'] || '').toLowerCase(), cuSrc: attrs['catchup-source'] || '',
          cuDays: Number(attrs['catchup-days'] || attrs.timeshift || attrs['tvg-rec']) || 0,
        };
      } else if (line.startsWith('#EXTGRP:') && info) {
        info.group ||= line.slice(8).trim();
      } else if (!line.startsWith('#')) {
        const it = info || { name: '', logo: '', group: '', epgId: '', type: '' };
        info = null;
        it.url = line;
        it.name ||= decodeURIComponent(line.split('/').pop().split('?')[0]) || line;
        it.group ||= 'Diğer';
        const g = it.group.toLocaleLowerCase('tr');
        const isSeries = it.type === 'series' || /\/series\//i.test(line) ||
          (/(dizi|series|serie)/.test(g) && (VOD_EXT.test(line) || SXE.test(it.name)));
        const isMovie = !isSeries && (it.type === 'movie' || /\/movie\//i.test(line) ||
          (VOD_EXT.test(line) && !/\.(m3u8|ts)(\?|$)/i.test(line)));
        if (isSeries) {
          const m = it.name.match(SXE);
          const sName = (m ? m[1] : it.name).trim() || it.name;
          const key = App.norm(sName) || sName;
          if (!seriesMap.has(key)) {
            seriesMap.set(key, { kind: 'series', id: 'ms:' + key, name: sName, poster: it.logo, group: it.group, episodes: [] });
          }
          const s = seriesMap.get(key);
          s.episodes.push({ kind: 'episode', id: 'me:' + line, name: it.name, url: line, poster: it.logo,
            season: m ? +m[2] : 1, episode: m ? +m[3] : s.episodes.length + 1 });
        } else if (isMovie) {
          const y = it.name.match(/\((19|20)\d{2}\)/);
          movies.push({ kind: 'movie', id: 'mm:' + line, name: it.name, url: line, poster: it.logo,
            group: it.group, year: y ? y[0].slice(1, 5) : '' });
        } else {
          const cuType = it.cuType || head.type, cuDays = it.cuDays || head.days;
          live.push({ kind: 'live', id: 'ml:' + line, name: it.name, url: line, logo: it.logo,
            group: it.group, epgId: it.epgId, num: ++n,
            cu: (cuType || cuDays) ? { type: cuType || 'xc', src: it.cuSrc || head.src, days: cuDays || 3 } : undefined });
        }
      }
    }
    return { live, movies, series: [...seriesMap.values()], epgUrl };
  }

  /* ---------- Xtream Codes ---------- */
  function xtCtx(list) {
    const base = list.server.trim().replace(/\/+$/, '');
    const u = encodeURIComponent(list.user), p = encodeURIComponent(list.pass);
    const q = `username=${u}&password=${p}`;
    return { base, u, p, q, api: (action, extra = '') =>
      App.net.json(`${base}/player_api.php?${q}${action ? '&action=' + action : ''}${extra}`) };
  }

  async function fromXtream(list) {
    const x = xtCtx(list);
    const info = await x.api('');
    if (!info || !info.user_info || String(info.user_info.auth) === '0') throw new Error('Kullanıcı adı veya şifre hatalı.');
    const safe = (p) => p.then((r) => (Array.isArray(r) ? r : [])).catch(() => []);
    const [lc, ls, vc, vs, sc, ss] = await Promise.all([
      safe(x.api('get_live_categories')), safe(x.api('get_live_streams')),
      safe(x.api('get_vod_categories')), safe(x.api('get_vod_streams')),
      safe(x.api('get_series_categories')), safe(x.api('get_series')),
    ]);
    const cats = (c) => Object.fromEntries(c.map((k) => [String(k.category_id), k.category_name]));
    const lC = cats(lc), vC = cats(vc), sC = cats(sc);
    const tz = (info.server_info && info.server_info.timezone) || 'UTC'; // geçmiş yayın adresleri sunucu saatine göre
    const fmt = App.prefs.get('xtFormat', 'm3u8'), alt = fmt === 'm3u8' ? 'ts' : 'm3u8';
    const live = ls.map((s, i) => ({
      kind: 'live', id: 'xl:' + s.stream_id, name: s.name || '', logo: s.stream_icon || '',
      group: lC[String(s.category_id)] || 'Diğer', epgId: s.epg_channel_id || '', num: Number(s.num) || i + 1,
      url: `${x.base}/live/${x.u}/${x.p}/${s.stream_id}.${fmt}`,
      cu: Number(s.tv_archive) ? { type: 'xc', days: Number(s.tv_archive_duration) || 3, xc: { base: x.base, u: x.u, p: x.p, id: s.stream_id, tz: tz } } : undefined,
      alts: [`${x.base}/live/${x.u}/${x.p}/${s.stream_id}.${alt}`],
    }));
    const movies = vs.map((v) => ({
      kind: 'movie', id: 'xv:' + v.stream_id, name: v.name || '', poster: v.stream_icon || '',
      group: vC[String(v.category_id)] || 'Diğer', rating: v.rating || '', added: Number(v.added) || 0,
      url: `${x.base}/movie/${x.u}/${x.p}/${v.stream_id}.${v.container_extension || 'mp4'}`, xt: v.stream_id,
      ...(+v.tmdb || +v.tmdb_id ? { tmdb: +v.tmdb || +v.tmdb_id } : {}),
    }));
    const series = ss.map((s) => ({
      kind: 'series', id: 'xs:' + s.series_id, name: s.name || '', poster: s.cover || '',
      group: sC[String(s.category_id)] || 'Diğer', rating: s.rating || '', plot: s.plot || '',
      year: (s.releaseDate || s.release_date || '').slice(0, 4), xt: s.series_id,
      ...(+s.tmdb || +s.tmdb_id ? { tmdb: +s.tmdb || +s.tmdb_id } : {}),
    }));
    return { live, movies, series, epgUrl: `${x.base}/xmltv.php?${x.q}`, account: info.user_info };
  }

  App.sources = {
    lists: [], active: null,
    data: { live: [], movies: [], series: [], epgUrl: '' },

    async init() {
      this.lists = (await App.db.get('kv', 'lists')) || [];
      const id = App.prefs.get('activeList');
      const l = this.lists.find((x) => x.id === id) || this.lists[0];
      if (l) await this.activate(l.id).catch((e) => App.toast('Liste yüklenemedi: ' + e.message));
    },
    async save() { await App.db.put('kv', this.lists, 'lists'); App.emit('lists'); },

    /** Listeyi doğrular, kaydeder ve etkinleştirir. */
    async add(list) {
      list.id ||= App.uid();
      const data = await this.load(list);
      this.lists = this.lists.filter((l) => l.id !== list.id).concat(list);
      await this.save();
      this.use(list, data);
      return data;
    },
    async remove(id) {
      this.lists = this.lists.filter((l) => l.id !== id);
      await this.save();
      if (this.active && this.active.id === id) {
        this.active = null; this.use(null, { live: [], movies: [], series: [], epgUrl: '' });
      }
    },
    async activate(id) {
      const list = this.lists.find((l) => l.id === id);
      if (!list) return;
      App.emit('loading', list.name);
      this.use(list, await this.load(list));
    },
    load(list) {
      if (list.type === 'xtream') return fromXtream(list);
      if (list.text) return Promise.resolve(fromM3U(list.text));
      return App.net.fetch(list.url).then((r) => r.text()).then((t) => {
        const d = fromM3U(t);
        if (!d.live.length && !d.movies.length && !d.series.length) throw new Error('Listede yayın bulunamadı.');
        return d;
      });
    },
    use(list, data) {
      App.manage.apply(data);
      this.active = list; this.data = data;
      if (list) App.prefs.set('activeList', list.id);
      App.emit('data', data);
    },
    epgUrl() { return (this.active && this.active.epgUrl) || this.data.epgUrl || ''; },

    /** Xtream dizisinin bölümlerini, film ayrıntılarını gerektiğinde yükler. */
    async seriesEpisodes(s) {
      if (s.episodes) return s.episodes;
      const x = xtCtx(this.active);
      const info = await x.api('get_series_info', '&series_id=' + s.xt);
      s.plot ||= (info.info && info.info.plot) || '';
      const eps = info.episodes || {};
      s.episodes = Object.entries(eps).flatMap(([season, list]) => (list || []).map((e) => ({
        kind: 'episode', id: 'xe:' + e.id, name: e.title || `Bölüm ${e.episode_num}`,
        season: Number(season), episode: Number(e.episode_num) || 0,
        url: `${x.base}/series/${x.u}/${x.p}/${e.id}.${e.container_extension || 'mp4'}`,
        poster: (e.info && e.info.movie_image) || s.poster, plot: (e.info && e.info.plot) || '',
        duration: (e.info && e.info.duration) || '',
      })));
      return s.episodes;
    },
    async movieInfo(m) {
      if (m.info || !m.xt || !this.active || this.active.type !== 'xtream') return m.info || {};
      try { m.info = (await xtCtx(this.active).api('get_vod_info', '&vod_id=' + m.xt)).info || {}; }
      catch { m.info = {}; }
      return m.info;
    },
    parseM3U: fromM3U,
  };
})();
