/* Canlı TV: sanal kaydırmalı kanal listesi. MIT Lisansı. */
'use strict';
(() => {
  const { $, el } = App;
  const ROW = 56;
  const ALL = 'Tüm kanallar', FAV = '★ Favoriler', HIST = '🕘 Son izlenenler';
  const list = $('#liveList'), search = $('#liveSearch'), group = $('#liveGroup');
  const spacer = el('div', { style: 'position:relative' });
  let drawn = '';
  list.append(spacer);

  const L = (App.live = {
    items: [],
    byUrl(url) { return App.sources.data.live.find((c) => c.url === url); },
    refreshGroups() {
      const prev = group.value || App.prefs.get('liveGroup', ALL);
      const gs = [...new Set(App.sources.data.live.map((c) => c.group))];
      group.replaceChildren(...[ALL, FAV, HIST, ...gs].map((g) => new Option(g, g)));
      group.value = [...group.options].some((o) => o.value === prev) ? prev : ALL;
    },
    filter() {
      const q = App.norm(search.value), g = group.value;
      let src = App.sources.data.live;
      if (g === HIST) src = App.prefs.get('history', []).map((u) => this.byUrl(u)).filter(Boolean);
      this.items = src.filter((c) =>
        (g === ALL || g === HIST || (g === FAV ? App.favs.has(c) : c.group === g)) &&
        (!q || App.norm(c.name).includes(q)));
      spacer.style.height = this.items.length * ROW + 'px';
      $('#liveCount').textContent = g === FAV && !this.items.length && !q
        ? 'Henüz favori kanalınız yok. Bir kanalı açıp oynatıcıdaki ☆ düğmesine basarak ekleyin.'
        : App.sources.data.live.length
        ? `${this.items.length} / ${App.sources.data.live.length} kanal` : 'Henüz kanal yok. Ayarlar → Çalma listeleri bölümünden ekleyin.';
      this.draw();
    },
    draw(force = true) {
      const top = list.scrollTop, h = list.clientHeight || 800;
      const from = Math.max(0, Math.floor(top / ROW) - 5), to = Math.min(this.items.length, Math.ceil((top + h) / ROW) + 5);
      if (!force && drawn === from + ':' + to) return;
      drawn = from + ':' + to;
      const cur = App.player.item && App.player.item.url;
      const rows = [];
      for (let i = from; i < to; i++) {
        const c = this.items[i];
        const { cur: p } = App.epg.nowNext(c);
        rows.push(el('div', { class: 'row' + (c.url === cur ? ' active' : ''), style: `top:${i * ROW}px`, 'data-i': i },
          el('span', { class: 'num' }, c.num || i + 1),
          App.logo(c.logo, c.name),
          el('div', { class: 'row-text' }, el('b', {}, c.name), p && el('small', {}, `${App.fmtTime(p.s)} ${p.t}`)),
          App.favs.has(c) && el('span', { class: 'star' }, '★')));
      }
      spacer.replaceChildren(...rows);
    },
    step(d) {
      if (!this.items.length) return;
      const cur = App.player.item;
      let i = this.items.findIndex((c) => cur && c.url === cur.url);
      i = (i + d + this.items.length) % this.items.length;
      App.player.play(this.items[i]);
      this.reveal(i);
    },
    reveal(i) {
      const y = i * ROW;
      if (y < list.scrollTop || y > list.scrollTop + list.clientHeight - ROW) list.scrollTop = y - list.clientHeight / 2;
      this.draw();
    },
    /** Kenar menüsündeki "Favoriler" ve "Canlı TV" düğmeleri. */
    showFavorites(on) {
      if (on && group.value !== FAV) { App.prefs.set('liveGroupBeforeFav', group.value); group.value = FAV; }
      else if (!on && group.value === FAV) group.value = App.prefs.get('liveGroupBeforeFav', ALL) === FAV ? ALL : App.prefs.get('liveGroupBeforeFav', ALL);
      else return;
      if (![...group.options].some((o) => o.value === group.value)) group.value = ALL;
      App.prefs.set('liveGroup', group.value); list.scrollTop = 0; this.filter();
    },
    syncRail() {
      const live = App.view.current === 'live', fav = live && group.value === FAV;
      $('#railFavs').classList.toggle('active', fav);
      $('#railLive').classList.toggle('active', live && !fav);
    },
    jumpToNumber(n) {
      const i = this.items.findIndex((c) => Number(c.num) === n);
      if (i >= 0) { App.player.play(this.items[i]); this.reveal(i); }
    },
  });

  let raf = 0;
  list.addEventListener('scroll', () => { cancelAnimationFrame(raf); raf = requestAnimationFrame(() => L.draw(false)); });
  list.addEventListener('click', (e) => {
    const r = e.target.closest('.row'); if (r) App.player.play(L.items[+r.dataset.i]);
  });
  search.addEventListener('input', App.debounce(() => L.filter(), 150));
  group.addEventListener('change', () => { App.prefs.set('liveGroup', group.value); list.scrollTop = 0; L.filter(); L.syncRail(); });

  App.on('data', () => { L.refreshGroups(); L.filter(); L.syncRail(); });
  App.on('favs', () => L.filter());
  App.on('epg', () => L.draw());
  App.on('play', () => L.draw());
  App.on('view', (v) => { L.syncRail(); if (v === 'live') requestAnimationFrame(() => L.draw()); });
  window.addEventListener('resize', () => L.draw());
  setInterval(() => App.view.current === 'live' && L.draw(), 60000);

  /* ---------- Klavye / kumanda ---------- */
  let numBuf = '', numTimer;
  document.addEventListener('keydown', (e) => {
    if (e.target.matches('input, select, textarea') || $('#modal').open || e.ctrlKey || e.metaKey || e.altKey) return;
    const v = App.player.video;
    if (App.view.current === 'live' && /^\d$/.test(e.key)) {
      numBuf += e.key; clearTimeout(numTimer);
      App.player.status('Kanal: ' + numBuf);
      numTimer = setTimeout(() => { L.jumpToNumber(+numBuf); numBuf = ''; }, 1200);
      return;
    }
    switch (e.key) {
      case 'ArrowDown': case 'ChannelDown': case 'PageDown': if (App.view.current !== 'live') return; L.step(1); break;
      case 'ArrowUp': case 'ChannelUp': case 'PageUp': if (App.view.current !== 'live') return; L.step(-1); break;
      case 'f': case 'F': document.fullscreenElement ? document.exitFullscreen() : v.requestFullscreen && v.requestFullscreen(); break;
      case 'm': case 'M': v.muted = !v.muted; break;
      case ' ': if (!App.player.item) return; v.paused ? v.play() : v.pause(); break;
      case 'r': case 'R': if (App.player.item && App.player.item.kind === 'live') $('#btnRec').click(); break;
      case 'Escape': if (!$('#stage').classList.contains('theater')) return; $('#stage').classList.remove('theater'); break;
      case '/': if (App.view.current !== 'live') return; search.focus(); break;
      default: return;
    }
    e.preventDefault();
  });
})();
