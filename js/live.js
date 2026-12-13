/* Canlı TV: kategoriler, oynatıcı + yayın bilgisi, rehberli kanal listesi. MIT Lisansı. */
'use strict';
(() => {
  const { $, el } = App;
  const ROW = 54, CHW = 360, HW = 300, HEAD = 30, H = 3600e3, HOURS = 30;
  const ALL = 'Tüm kanallar', FAV = '★ Favoriler', HIST = '🕘 Son izlenenler';
  const list = $('#liveList'), search = $('#liveSearch'), groupSel = $('#liveGroup');
  const catList = $('#catList'), catSearch = $('#catSearch'), info = $('#liveInfo');
  const inner = el('div', { class: 'lt-inner' });
  const head = el('div', { class: 'lt-head' }), rowsBox = el('div'), nowLine = el('div', { class: 'lt-now' });
  inner.append(head, rowsBox, nowLine);
  list.append(inner);
  let drawn = '', start = 0, hasEpg = false;
  const rowEls = new Map(); // satır numarası → ekrandaki satır (yalnızca görünen kısım çizilir)

  const x = (t) => CHW + ((t - start) / H) * HW;
  const tags = (name) => [...new Set((name.match(/\b(4K|UHD|FHD|HD|SD|HEVC|H265|RAW)\b/gi) || []).map((t) => t.toUpperCase()))];

  /** Bir kanal satırı: kanal adı ve (rehber varsa) o kanalın programları. */
  function makeRow(i, cur, now, end) {
    const c = L.items[i], fav = App.favs.has(c);
    const { cur: p } = App.epg.nowNext(c);
    const row = el('div', { class: 'lt-row' + (c.url === cur ? ' active' : ''), style: `top:${HEAD + i * ROW}px`, 'data-i': i },
      el('div', { class: 'lt-ch' },
        el('span', { class: 'num' }, c.num || i + 1),
        App.logo(c.logo, c.name),
        el('div', { class: 'row-text', title: c.name }, el('b', {}, c.name), !hasEpg && p && el('small', {}, `${App.fmtTime(p.s)} ${p.t}`)),
        ...tags(c.name).filter((t) => t !== 'RAW').slice(0, 1).map((t) => el('span', { class: 'tag' }, t)),
        el('button', { class: 'heart' + (fav ? ' on' : ''), title: fav ? 'Favorilerden çıkar' : 'Favorilere ekle', 'data-fav': i }, fav ? '♥' : '♡'),
        el('button', { class: 'more', title: 'Diğer işlemler (sağ tık)', 'data-more': i }, '⋯')));
    if (hasEpg) for (const q of App.epg.progs(c)) {
      if (q.e <= start || q.s >= end) continue;
      const l = x(Math.max(q.s, start)), w = Math.max(4, x(Math.min(q.e, end)) - l);
      const live = q.s <= now && q.e > now;
      row.append(el('div', { class: 'lt-prog' + (live ? ' live' : q.e <= now ? ' past' : '') + (q.s < now && App.catchup.can(c, q) ? ' cu' : ''), style: `left:${l}px;width:${w - 2}px`, title: q.t, 'data-p': q.s },
        App.reminders.has(c, q) && el('span', { class: 'bell' }, App.reminders.has(c, q) === 'record' ? '⏺' : '🔔'),
        el('b', {}, (live ? '▸ ' : '') + q.t), el('small', {}, `${App.fmtTime(q.s)} – ${App.fmtTime(q.e)}`)));
    }
    return row;
  }

  const L = (App.live = {
    items: [],
    group: App.prefs.get('liveGroup', ALL),
    byUrl(url) { return App.sources.data.live.find((c) => c.url === url); },

    /* ---------- Kategoriler ---------- */
    refreshGroups() {
      const counts = new Map();
      for (const c of App.sources.data.live) counts.set(c.group, (counts.get(c.group) || 0) + 1);
      this.allGroups = [...counts.keys()];
      const hidden = App.manage.hiddenGroups();
      this.groups = App.manage.sortGroups([...counts].filter(([g]) => !hidden.has(g))); // kilitli kategoriler 🔒 ile görünür
      const folders = App.manage.folders().map((f) => 'folder:' + f.id);
      const valid = [ALL, FAV, HIST, ...folders, ...this.groups.map((x) => x[0])];
      if (!valid.includes(this.group) || (App.lock.lockedGroup(this.group) && !App.lock.unlocked)) this.group = ALL;
      groupSel.replaceChildren(...[ALL, FAV, HIST, ...this.groups.map((x) => x[0])].map((g) => new Option(g, g)));
      groupSel.value = this.group;
      this.drawCats();
    },
    drawCats() {
      const q = App.norm(catSearch.value);
      const live = App.sources.data.live.filter((c) => App.lock.visible(c) && App.manage.visible(c));
      $('#cntFav').textContent = live.filter((c) => App.favs.has(c)).length || '';
      $('#cntHist').textContent = App.prefs.get('history', []).length || '';
      $('#cntCats').textContent = (this.groups || []).length || '';
      const rows = [el('button', { class: 'cat' + (this.group === ALL ? ' active' : ''), 'data-g': ALL },
        el('b', {}, 'Tüm kanallar'), el('i', {}, live.length || ''))];
      for (const [g, n] of this.groups || []) {
        if (q && !App.norm(g).includes(q)) continue;
        const locked = App.lock.lockedGroup(g) && !App.lock.unlocked;
        rows.push(el('button', { class: 'cat' + (this.group === g ? ' active' : '') + (locked ? ' locked' : ''), 'data-g': g, title: g },
          el('b', {}, (locked ? '🔒 ' : '') + g), el('i', {}, locked ? '' : n)));
      }
      catList.replaceChildren(...rows);
      $('#catFolders').replaceChildren(...App.manage.folders().map((f) => el('button', { class: 'cat' + (this.group === 'folder:' + f.id ? ' active' : ''), 'data-g': 'folder:' + f.id, 'data-folder': f.id },
        el('span', {}, '📁'), el('b', {}, f.name), el('i', {}, f.keys.length || ''))));
      for (const b of document.querySelectorAll('.cats-quick .cat[data-g]')) b.classList.toggle('active', b.dataset.g === this.group);
      const nh = App.manage.hiddenGroups().size + App.manage.hiddenCh().size;
      $('#cntHidden').textContent = nh || ''; $('#catHidden').hidden = !nh;
      $('#catLock').hidden = !App.lock.on;
      $('#catLock').querySelector('b').textContent = App.lock.unlocked ? 'Kilitle' : 'Kilidi aç';
      $('#catLock').querySelector('span').textContent = App.lock.unlocked ? '🔓' : '🔒';
    },
    async setGroup(g) {
      if (g === this.group) return;
      if (App.lock.lockedGroup(g) && !App.lock.unlocked && !(await App.lock.ask(g))) return;
      this.group = g; groupSel.value = g;
      App.prefs.set('liveGroup', g); list.scrollTop = 0;
      this.drawCats(); this.filter(); this.syncRail();
    },

    /* ---------- Kanal listesi ve rehber ---------- */
    filter() {
      const kids = App.profile && App.profile.kids; // çocuk profili: yalnızca seçilen çocuk kanalları
      const q = App.norm(search.value), g = kids ? ALL : this.group;
      let src = kids ? App.profile.list() : App.sources.data.live;
      if (g === HIST) src = App.prefs.get('history', []).map((u) => this.byUrl(u)).filter(Boolean);
      const folder = g.startsWith('folder:') && new Set(App.manage.folderItems(g.slice(7)));
      this.items = kids ? src.filter((c) => !q || App.norm(c.name).includes(q)) : src.filter((c) => App.lock.visible(c) && (folder || App.manage.visible(c)) &&
        (g === ALL || g === HIST || (folder ? folder.has(c) : g === FAV ? App.favs.has(c) : c.group === g)) &&
        (!q || App.norm(c.name).includes(q)));
      hasEpg = this.items.some((c) => App.epg.progs(c).length);
      start = Math.floor((Date.now() - 2 * H) / H) * H;
      list.classList.toggle('no-epg', !hasEpg);
      inner.style.width = hasEpg ? CHW + HOURS * HW + 'px' : '100%';
      inner.style.height = HEAD + this.items.length * ROW + 'px';
      const ticks = [el('div', { class: 'corner' }, hasEpg ? 'Kanallar' : '')];
      if (hasEpg) for (let i = 0; i < HOURS * 2; i++) {
        const t = start + i * H / 2, d = new Date(t);
        ticks.push(el('div', { class: 'lt-tick' + (d.getMinutes() ? ' half' : ''), style: `left:${x(t)}px` },
          (d.getHours() === 0 && !d.getMinutes() ? App.fmtDay(t) + ' ' : '') + App.fmtTime(t)));
      }
      head.replaceChildren(...ticks);
      nowLine.hidden = !hasEpg;
      nowLine.style.height = this.items.length * ROW + 'px';
      this.placeNow();
      $('#liveCount').textContent = kids ? (this.items.length ? `${this.items.length} çocuk kanalı` : 'Çocuk profilinde kanal yok. MİMİ profilinde Ayarlar → Profiller → Kanalları seç.')
        : g === FAV && !this.items.length && !q
        ? 'Henüz favori kanalınız yok. Kanal satırındaki ♡ ile ekleyin.'
        : App.sources.data.live.length
        ? `${this.items.length} kanal` : 'Henüz kanal yok. Ayarlar → Çalma listeleri bölümünden ekleyin.';
      this.draw();
    },
    placeNow() { nowLine.style.left = x(Date.now()) + 'px'; },
    jumpNow() { list.scrollLeft = Math.max(0, x(Date.now()) - CHW - HW * 0.75); },
    /**
     * Görünen satırları çizer. Kaydırınca yalnızca görünür alana yeni giren satırlar eklenir, çıkanlar silinir
     * (yavaş TV'lerde akıcılık için). force: hepsini yeniden kur; kumandayla odaklanılmış öğe yerinde kalır.
     */
    draw(force = true) {
      const top = list.scrollTop - HEAD, h = list.clientHeight || 600;
      const from = Math.max(0, Math.floor(top / ROW) - 4), to = Math.min(this.items.length, Math.ceil((top + h) / ROW) + 4);
      if (!force && drawn === from + ':' + to) return;
      drawn = from + ':' + to;
      const fe = document.activeElement, fr = fe && fe !== document.body && rowsBox.contains(fe) ? fe.closest('.lt-row') : null;
      const fi = fr ? +fr.dataset.i : -1, fp = fr && fe.matches('.lt-prog') ? fe.dataset.p : '';
      if (force) { rowsBox.textContent = ''; rowEls.clear(); }
      else for (const [i, r] of rowEls) if (i < from || i >= to) { r.remove(); rowEls.delete(i); }
      const pi = App.player.item, cur = pi && (pi.arc ? pi.arc.ch.url : pi.url), now = Date.now(), end = start + HOURS * H;
      let first = Infinity; for (const i of rowEls.keys()) if (i < first) first = i;
      const above = [], below = []; // DOM sırası ekrandaki sırayla aynı kalsın
      for (let i = from; i < to; i++) {
        if (rowEls.has(i)) continue;
        const row = makeRow(i, cur, now, end);
        rowEls.set(i, row);
        (first !== Infinity && i < first ? above : below).push(row);
      }
      if (above.length) rowEls.get(first).before(...above);
      if (below.length) rowsBox.append(...below);
      if (fi >= 0 && !fe.isConnected) { // odaklı satır yeniden kuruldu: odağı yeni hâline taşı
        const r = rowEls.get(fi), t = r && ((fp && r.querySelector(`.lt-prog[data-p="${fp}"]`)) || r.querySelector('.lt-ch'));
        if (t) { t.tabIndex = -1; t.focus({ preventScroll: true }); }
      }
    },
    /**
     * Satırı (ve bir altını/üstünü) görünür alana getirir; kumandayla gezinirken liste satır satır kayar.
     * center: satır hiç görünmüyorsa ortaya getir (ör. oynatıcıda kanal değiştirip dönünce).
     */
    ensureVisible(i, center = false) {
      const y = HEAD + i * ROW, top = list.scrollTop + HEAD, bottom = list.scrollTop + list.clientHeight;
      if (center && (y + ROW <= top || y >= bottom)) list.scrollTop = Math.max(0, y - (list.clientHeight - ROW) / 2);
      else if (y - ROW < top) list.scrollTop = Math.max(0, y - ROW - HEAD);
      else if (y + 2 * ROW > bottom) list.scrollTop = y + 2 * ROW - list.clientHeight;
      this.draw(false);
      return rowEls.get(i) || null;
    },
    /** Kumanda: program kutusundan yukarı/aşağı inince yeni satırda aynı saate denk gelen program. */
    progNear(row, cell) {
      const l = parseFloat(cell.style.left) || 0, r = l + (parseFloat(cell.style.width) || 0);
      const vl = list.scrollLeft + CHW, vr = list.scrollLeft + list.clientWidth;
      const a = Math.max(l, vl), b = Math.min(r, vr), x = a < b ? (a + b) / 2 : (l + r) / 2;
      let best = null, bd = Infinity;
      for (const p of row.querySelectorAll('.lt-prog')) {
        const pl = parseFloat(p.style.left) || 0, pr = pl + (parseFloat(p.style.width) || 0);
        const d = x < pl ? pl - x : x > pr ? x - pr : 0;
        if (d < bd) { bd = d; best = p; if (!d) break; }
      }
      return best;
    },
    /** Program kutusunu yatayda görünür alana getirir (soldaki sabit kanal sütununun altında kalmasın). */
    revealProg(e) {
      const l = parseFloat(e.style.left) || 0, w = e.offsetWidth, vl = list.scrollLeft + CHW, vr = list.scrollLeft + list.clientWidth;
      if (l < vl) list.scrollLeft = Math.max(0, l - CHW - 24);
      else if (l + w > vr) list.scrollLeft = Math.min(l - CHW - 24, l + w - list.clientWidth + 24);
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
      const y = HEAD + i * ROW;
      if (y < list.scrollTop + HEAD || y > list.scrollTop + list.clientHeight - ROW) list.scrollTop = y - list.clientHeight / 2;
      this.draw();
    },
    /** Kenar menüsündeki "Favoriler" ve "Canlı TV" düğmeleri. */
    showFavorites(on) {
      if (on && this.group !== FAV) { App.prefs.set('liveGroupBeforeFav', this.group); this.setGroup(FAV); }
      else if (!on && this.group === FAV) { const g = App.prefs.get('liveGroupBeforeFav', ALL); this.setGroup(g === FAV ? ALL : g); }
    },
    syncRail() {
      const live = App.view.current === 'live', fav = live && this.group === FAV;
      $('#railFavs').classList.toggle('active', fav);
      $('#railLive').classList.toggle('active', live && !fav);
    },
    jumpToNumber(n) {
      const i = this.items.findIndex((c) => Number(c.num) === n);
      if (i >= 0) { App.player.play(this.items[i]); this.reveal(i); }
    },

    /* ---------- Oynatıcının yanındaki yayın bilgisi ---------- */
    drawInfo(preview) {
      const it = preview || App.player.item, c = it && it.arc ? it.arc.ch : it;
      if (!c || c.kind !== 'live') {
        info.replaceChildren(el('div', { class: 'li-empty' }, App.sources.data.live.length
          ? 'İzlemek için aşağıdan bir kanal seçin.' : 'Başlamak için Ayarlar → Çalma listeleri bölümünden listenizi ekleyin.'));
        return;
      }
      const now = Date.now(), { cur: p } = App.epg.nowNext(c);
      const dayEnd = new Date(); dayEnd.setHours(23, 59, 59, 999);
      const upcoming = App.epg.progs(c).filter((q) => q.s > now && q.s <= Math.max(+dayEnd, now + 6 * H)).slice(0, 10);
      const fav = App.favs.has(c), rec = App.recorder && App.recorder.active;
      const parts = [
        el('div', { class: 'li-head' },
          App.logo(c.logo, c.name),
          el('div', { class: 'row-text' }, el('b', {}, c.name),
            el('small', {}, [c.group, ...tags(c.name)].filter(Boolean).join(' · '))),
          el('button', { class: 'heart big' + (fav ? ' on' : ''), title: 'Favori', onclick: () => App.favs.toggle(c) }, fav ? '♥' : '♡')),
      ];
      if (p) {
        const left = Math.max(0, Math.round((p.e - now) / 60e3));
        parts.push(
          el('div', { class: 'li-label' }, 'ŞİMDİ OYNATILIYOR'),
          el('h2', { class: 'li-title' }, p.t),
          el('div', { class: 'li-time' }, el('span', {}, `${App.fmtTime(p.s)} – ${App.fmtTime(p.e)}`),
            el('b', {}, left >= 60 ? `${Math.floor(left / 60)} sa ${left % 60} dk kaldı` : `${left} dk kaldı`)),
          el('div', { class: 'progress li-prog' }, el('i', { style: `width:${Math.min(100, ((now - p.s) / (p.e - p.s)) * 100)}%` })),
          p.d && el('p', { class: 'li-desc' }, p.d));
      } else {
        parts.push(el('p', { class: 'muted small li-gap' }, App.epg.loading ? 'Rehber yükleniyor…' : 'Bu kanal için rehber bilgisi yok.'));
      }
      parts.push(el('div', { class: 'li-actions' },
        !App.tv.on && !window.MimiPhone && el('button', { class: 'btn rec' + (rec ? ' on' : ''), onclick: () => $('#btnRec').click() }, rec ? '■ Kaydı durdur' : '● Kaydet'),
        p && !App.tv.on && !window.MimiPhone && el('button', { class: 'btn', onclick: () => App.reminders.add(c, p, 'record') }, '⏺ Program bitene kadar kaydet'),
        p && App.catchup.can(c, p) && el('button', { class: 'btn', title: 'Yayındaki programı arşivden baştan izle', onclick: () => App.catchup.play(c, p) }, '⏮ Baştan izle')));
      if (upcoming.length) {
        parts.push(el('div', { class: 'li-label' }, 'SIRADAKİ PROGRAMLAR'),
          el('div', { class: 'li-next' }, ...upcoming.map((q) => {
            const r = App.reminders.has(c, q);
            return el('div', { class: 'li-row' },
              el('span', { class: 'muted' }, App.fmtTime(q.s)), el('b', { title: q.d || q.t }, q.t),
              el('button', { class: 'icon sm' + (r ? ' on' : ''), title: r ? 'Hatırlatıcıyı kaldır' : 'Hatırlat',
                onclick: () => { r ? App.reminders.remove(c, q) : App.reminders.add(c, q, 'remind'); L.drawInfo(); } }, r === 'record' ? '⏺' : '🔔'));
          })));
      }
      info.replaceChildren(...parts);
    },
  });

  /* ---------- Olaylar ---------- */
  let raf = 0;
  list.addEventListener('scroll', () => { cancelAnimationFrame(raf); raf = requestAnimationFrame(() => L.draw(false)); });
  list.addEventListener('click', (e) => {
    const more = e.target.closest('[data-more]');
    if (more) { const r = more.getBoundingClientRect(); App.manage.channelMenu({ preventDefault() {}, clientX: r.left, clientY: r.bottom }, L.items[+more.dataset.more]); e.stopPropagation(); return; }
    const heart = e.target.closest('[data-fav]');
    if (heart) { App.favs.toggle(L.items[+heart.dataset.fav]); return; }
    const row = e.target.closest('.lt-row'); if (!row) return;
    const c = L.items[+row.dataset.i];
    const pe = e.target.closest('.lt-prog');
    if (pe) {
      const q = App.epg.progs(c).find((x) => x.s === +pe.dataset.p);
      if (q && q.s > Date.now()) return App.guide.show(c, q); // ileri tarihli program: hatırlatıcı / kayıt penceresi
      if (q && q.e <= Date.now() && App.catchup.can(c, q)) return App.catchup.play(c, q); // geçmiş program: arşivden izle
    }
    App.player.play(c);
  });
  catList.addEventListener('click', (e) => { const b = e.target.closest('.cat'); if (b) L.setGroup(b.dataset.g); });
  list.addEventListener('contextmenu', (e) => { const row = e.target.closest('.lt-row'); if (row) App.manage.channelMenu(e, L.items[+row.dataset.i]); });
  catList.addEventListener('contextmenu', (e) => { const b = e.target.closest('.cat'); if (b && b.dataset.g !== ALL) App.manage.groupMenu(e, b.dataset.g, (L.groups || []).map((x) => x[0])); });
  $('#catFolders').addEventListener('click', (e) => { const b = e.target.closest('.cat'); if (b) L.setGroup(b.dataset.g); });
  $('#catFolders').addEventListener('contextmenu', (e) => { const b = e.target.closest('.cat'); if (b) App.manage.folderMenu(e, b.dataset.folder); });
  $('#catNewFolder').onclick = () => App.manage.newFolder();
  $('#catHidden').onclick = () => App.manage.showHidden();
  $('#catLock').onclick = () => (App.lock.unlocked ? App.lock.relock() : App.lock.ask('Kilitli kategoriler'));
  const regroup = () => { L.refreshGroups(); L.filter(); L.drawInfo(); };
  App.on('manage', regroup);
  App.on('lock', regroup);
  for (const b of document.querySelectorAll('.cats-quick .cat[data-g]')) b.onclick = () => L.setGroup(b.dataset.g);
  $('#catRec').onclick = () => App.view.show('downloads');
  catSearch.addEventListener('input', App.debounce(() => L.drawCats(), 120));
  groupSel.addEventListener('change', () => L.setGroup(groupSel.value));
  search.addEventListener('input', App.debounce(() => L.filter(), 150));
  $('#liveNow').onclick = () => L.jumpNow();

  App.on('data', () => { L.refreshGroups(); L.filter(); L.syncRail(); L.drawInfo(); requestAnimationFrame(() => L.jumpNow()); });
  App.on('favs', () => { L.drawCats(); L.filter(); L.drawInfo(); });
  App.on('epg', () => { L.filter(); L.drawInfo(); requestAnimationFrame(() => L.jumpNow()); });
  App.on('reminders', () => { L.draw(); L.drawInfo(); });
  App.on('play', () => { L.draw(); L.drawInfo(); $('#cntHist').textContent = App.prefs.get('history', []).length || ''; });
  App.on('recording', () => L.drawInfo());
  App.on('view', (v) => { L.syncRail(); if (v === 'live') requestAnimationFrame(() => L.draw()); });
  window.addEventListener('resize', () => L.draw());
  setInterval(() => { if (App.view.current === 'live') { L.placeNow(); L.draw(); L.drawInfo(); } }, 30000);
  L.drawInfo();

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
      case 'z': case 'Z': if (!App.player.item) return; App.player.cycleAspect(); break;
      case ' ': if (!App.player.item) return; v.paused ? v.play() : v.pause(); break;
      case 'r': case 'R': if (App.player.item && App.player.item.kind === 'live') $('#btnRec').click(); break;
      case 'Escape': if (!$('#stage').classList.contains('theater')) return; $('#stage').classList.remove('theater'); break;
      case '/': if (App.view.current !== 'live') return; search.focus(); break;
      default: return;
    }
    e.preventDefault();
  });
})();
