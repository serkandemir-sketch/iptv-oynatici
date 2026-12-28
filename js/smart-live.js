/* Canlı yayın kaynakları ve yerel kalite geçmişi. MIT Lisansı. */
'use strict';
(() => {
  const enabled = () => App.prefs.get('smartLive', true);
  const ranks = { SD: 1, '480P': 1, HD: 2, '720P': 2, FHD: 3, '1080P': 3, UHD: 4, '4K': 4, '2160P': 4 };
  function describe(c) {
    const name = (c.name || '').trim().toUpperCase().replace(/FULL[ -]?HD/g, 'FHD');
    const m = name.match(/[\s|._:(\[\-]+(SD|HD|FHD|UHD|4K|480P|720P|1080P|2160P)[\])]*$/);
    return { ...c, base: m ? name.slice(0, m.index).trim() : name, rank: m ? ranks[m[1]] : 0 };
  }
  // Bağlantı adresleri ve kullanıcı bilgileri istatistiklere yazılmaz.
  function key(url) {
    let n = 2166136261;
    for (const ch of url) n = Math.imul(n ^ ch.charCodeAt(0), 16777619);
    return String(n >>> 0);
  }
  const history = () => App.prefs.get('liveHealth', {});
  function record(c, event) {
    const data = history(), k = key(c.url);
    const row = data[k] || { starts: 0, stalls: 0, errors: 0 };
    row[event]++; row.time = Date.now();
    data[k] = row;
    try { App.prefs.set('liveHealth', Object.fromEntries(Object.entries(data)
      .sort((a, b) => b[1].time - a[1].time).slice(0, 300))); } catch {}
  }
  function index() {
    const groups = new Map(), data = history();
    for (const c of App.sources.data.live) {
      if (!App.lock.visible(c) || !App.manage.visible(c) || !/^https?:/i.test(c.url)) continue;
      const d = describe(c);
      if (!groups.has(d.base)) groups.set(d.base, []);
      groups.get(d.base).push(d);
    }
    return item => {
      const a = describe(item), seen = new Set([item.url, ...(item.alts || [])]);
      const penalty = c => {
        const r = data[key(c.url)];
        return r && Date.now() - r.time < 86400000 ? (r.stalls + 2 * r.errors) / (1 + r.starts) : 0;
      };
      const options = (groups.get(a.base) || []).filter(b => {
        if (!a.base || seen.has(b.url) || b.rank > a.rank || !!a.rank !== !!b.rank) return false;
        if (a.epgId && b.epgId ? a.epgId !== b.epgId : !a.group || a.group !== b.group) return false;
        seen.add(b.url);
        return true;
      }).sort((x, y) => penalty(x) - penalty(y) || y.rank - x.rank);
      return [a, ...options.slice(0, 5)];
    };
  }
  function session(item) {
    const list = index()(item);
    let last = 0, count = 0, stable = 0, restored = false;
    const urls = new Map();
    for (const c of list) for (const u of [c.url, ...(c.alts || [])]) if (!urls.has(u)) urls.set(u, c);
    return {
      urls: [...urls.keys()], list,
      current(p) { return urls.get(p.attempts[p.idx]?.url) || list[0]; },
      mark(p, event, switchAllowed = true) {
        const c = this.current(p);
        record(c, event);
        stable = 0;
        if (!switchAllowed || event === 'starts') return;
        const now = Date.now();
        count = now - last < 60000 ? count + 1 : 1;
        last = now;
        if (count >= 2 || restored) return this.next(p);
      },
      next(p) {
        const c = this.current(p);
        const target = list.slice(list.indexOf(c) + 1).find(x => x.rank <= c.rank);
        return target && this.change(p, target);
      },
      resetClock() { stable = 0; },
      tick(p) {
        const c = this.current(p);
        if (p.video.readyState < 3 || p.video.seeking) { stable = 0; return; }
        if (!stable) stable = Date.now();
        if (!restored && c.rank < list[0].rank && Date.now() - stable >= 120000 && !App.recorder.active) {
          restored = true;
          this.change(p, list[0]);
        }
      },
      change(p, c) {
        if (App.recorder.active || !enabled() || !App.lock.visible(c) || !App.manage.visible(c)) return false;
        const i = p.attempts.findIndex(a => a.url === c.url);
        if (i < 0) return false;
        stable = count = 0;
        p.idx = i; p.retries = 0; p.started = false;
        p.note('Kaynak değişti: ' + c.name);
        App.toast('Yayın kaynağı değişti · ' + c.name);
        p.start();
        return true;
      },
      info(p) {
        const c = this.current(p), data = history();
        return ['Etkin kaynak: ' + c.name + ' (' + (list.indexOf(c) + 1) + '/' + list.length + ')',
          ...list.map(source => {
            const r = data[key(source.url)];
            return source.name + ' · ' + (r?.starts || 0) + ' açılış · ' + (r?.stalls || 0) + ' bekleme · ' + (r?.errors || 0) + ' hata';
          })];
      }
    };
  }
  App.smartLive = { enabled, index, session };
})();
