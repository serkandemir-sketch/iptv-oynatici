/* Tam ekranda kanal listesi: tam ekrandan çıkmadan kanal değiştirme, her kanalda "şimdi / sonra". MIT Lisansı.
   Tam ekran artık yalnız video öğesine değil, oynatıcı kutusuna uygulanır; böylece liste görüntünün üstünde açılabilir.
   Aç/kapat: C tuşu, ekranın sol kenarı veya ☰ düğmesi. Liste açıkken ↑/↓ seçer, Enter oynatır, C kapatır. */
'use strict';
(() => {
  const { $, el } = App;
  if ((App.tv && App.tv.on) || window.MimiIOS || window.MimiPhone) return; // TV, iPhone ve Android telefon kendi oynatıcısını kullanır
  const video = App.player.video, wrap = video.parentElement;
  const ROW = 72;

  /* ---------- Tam ekranı oynatıcı kutusuna taşı ---------- */
  video.setAttribute('controlslist', ((video.getAttribute('controlslist') || '') + ' nofullscreen').trim());
  const fsOn = () => document.fullscreenElement === wrap;
  const enter = () => (wrap.requestFullscreen ? wrap.requestFullscreen().catch(() => {}) : null);
  const toggle = () => (document.fullscreenElement ? document.exitFullscreen().catch(() => {}) : enter());
  video.requestFullscreen = enter; // F tuşu ve diğer çağrılar
  video.addEventListener('dblclick', (e) => { e.preventDefault(); e.stopPropagation(); toggle(); }, true);
  // Tarayıcı yine de yalnız videoyu tam ekran yaparsa kutuya geçir
  document.addEventListener('fullscreenchange', () => {
    if (document.fullscreenElement === video) document.exitFullscreen().then(enter).catch(() => {});
    document.body.classList.toggle('fs-on', fsOn());
    if (!fsOn()) close();
    poke();
  });
  const fsBtn = el('button', { class: 'icon', id: 'btnFs', title: 'Tam ekran (F) · tam ekranda C ile kanal listesi', onclick: toggle }, '⤢');
  const closeBtn = $('#btnClose'); if (closeBtn) closeBtn.before(fsBtn);

  /* ---------- Liste ---------- */
  const search = el('input', { type: 'search', placeholder: 'Kanal ara…', class: 'fsl-search' });
  const groupSel = el('select', { class: 'fsl-group', title: 'Kategori' });
  const scroller = el('div', { class: 'fsl-list' }), inner = el('div', { class: 'fsl-inner' });
  scroller.append(inner);
  const panel = el('div', { class: 'fsl', hidden: true },
    el('div', { class: 'fsl-head' }, groupSel, el('button', { class: 'icon', title: 'Kapat (C)', onclick: () => close() }, '✕')),
    search, scroller,
    el('div', { class: 'fsl-help muted' }, '↑↓ seç · Enter izle · C kapat'));
  const tab = el('div', { class: 'fsl-tab' },
    el('button', { class: 'btn', onclick: () => open() }, '☰ Kanallar (C)'),
    el('button', { class: 'btn', title: 'Tam ekrandan çık (F)', onclick: toggle }, '⤡'));
  wrap.append(panel, tab);

  let items = [], sel = 0, isOpen = false;
  const isLive = () => { const it = App.player.item; return !!it && (it.kind === 'live' || !!it.arc); };
  const curUrl = () => { const it = App.player.item; return it ? (it.arc ? it.arc.ch.url : it.url) : null; };

  function fillGroups() {
    const src = $('#liveGroup');
    if (!src) return;
    groupSel.replaceChildren(...[...src.options].map((o) => new Option(o.text, o.value)));
    groupSel.value = src.value;
    groupSel.hidden = !!(App.profile && App.profile.kids);
  }
  function refresh() {
    const q = App.norm(search.value);
    items = (App.live.items || []).filter((c) => !q || App.norm(c.name).includes(q));
    inner.style.height = items.length * ROW + 'px';
    const i = items.findIndex((c) => c.url === curUrl());
    sel = Math.max(0, Math.min(sel, items.length - 1));
    return i;
  }
  function row(c, i, now) {
    const { cur, next } = App.epg.nowNext(c, now);
    const f = cur ? Math.min(1, (now - cur.s) / (cur.e - cur.s)) : 0;
    const logo = c.logo ? el('img', { src: c.logo, alt: '', loading: 'lazy', referrerPolicy: 'no-referrer' }) : el('span', { class: 'fsl-ph' }, (c.name || '?').slice(0, 2).toUpperCase());
    if (c.logo) logo.onerror = () => logo.replaceWith(el('span', { class: 'fsl-ph' }, (c.name || '?').slice(0, 2).toUpperCase()));
    return el('div', { class: 'fsl-row' + (c.url === curUrl() ? ' active' : '') + (i === sel ? ' sel' : ''), style: `top:${i * ROW}px`, 'data-i': i },
      el('span', { class: 'fsl-num' }, c.num || i + 1), logo,
      el('div', { class: 'fsl-text' },
        el('b', { title: c.name }, c.name),
        cur ? el('small', { title: cur.t }, '▸ ' + cur.t) : el('small', { class: 'muted' }, 'Rehber bilgisi yok'),
        cur && el('div', { class: 'progress' }, el('i', { style: `width:${f * 100}%` })),
        next && el('small', { class: 'muted', title: next.t }, `${App.fmtTime(next.s)} ${next.t}`)));
  }
  function draw() {
    if (!isOpen) return;
    const top = scroller.scrollTop, h = scroller.clientHeight || 600, now = Date.now();
    const a = Math.max(0, Math.floor(top / ROW) - 4), b = Math.min(items.length, Math.ceil((top + h) / ROW) + 4);
    const rows = [];
    for (let i = a; i < b; i++) rows.push(row(items[i], i, now));
    inner.replaceChildren(...(rows.length ? rows : [el('div', { class: 'fsl-empty muted' }, search.value ? 'Eşleşen kanal yok.' : 'Bu kategoride kanal yok.')]));
  }
  function reveal(i) {
    const y = i * ROW;
    if (y < scroller.scrollTop || y > scroller.scrollTop + scroller.clientHeight - ROW) scroller.scrollTop = y - scroller.clientHeight / 2 + ROW / 2;
    draw();
  }
  function open() {
    if (!fsOn() || !isLive()) return;
    isOpen = true; panel.hidden = false; wrap.classList.add('fsl-open');
    search.value = ''; fillGroups();
    const i = refresh(); sel = i >= 0 ? i : 0;
    requestAnimationFrame(() => reveal(sel));
  }
  function close() {
    if (!isOpen) return;
    isOpen = false; panel.hidden = true; wrap.classList.remove('fsl-open');
    if (document.activeElement && panel.contains(document.activeElement)) document.activeElement.blur();
  }
  function playAt(i) { const c = items[i]; if (!c) return; sel = i; App.player.play(c); draw(); }

  scroller.addEventListener('scroll', () => requestAnimationFrame(draw), { passive: true });
  inner.addEventListener('click', (e) => { const r = e.target.closest('.fsl-row'); if (r) playAt(+r.dataset.i); });
  search.addEventListener('input', App.debounce(() => { sel = 0; refresh(); scroller.scrollTop = 0; draw(); }, 150));
  groupSel.onchange = async () => {
    await App.live.setGroup(groupSel.value);
    const s = $('#liveGroup'); if (s) s.value = groupSel.value;
    sel = 0; const i = refresh(); if (i >= 0) sel = i; reveal(sel);
  };
  App.on('play', () => { if (isOpen) { refresh(); draw(); } });
  App.on('epg', () => isOpen && draw());
  setInterval(() => isOpen && draw(), 30000);

  /* Klavye: liste açıkken oklar listede gezer (kanal değiştirmez) */
  document.addEventListener('keydown', (e) => {
    if (!fsOn() || e.ctrlKey || e.metaKey || e.altKey || $('#modal').open) return;
    const inSearch = e.target === search;
    if (!isOpen) {
      if ((e.key === 'c' || e.key === 'C') && !e.target.matches('input, select, textarea') && isLive()) { e.preventDefault(); e.stopImmediatePropagation(); open(); }
      return;
    }
    let k = true;
    switch (e.key) {
      case 'ArrowDown': sel = Math.min(items.length - 1, sel + 1); reveal(sel); break;
      case 'ArrowUp': sel = Math.max(0, sel - 1); reveal(sel); break;
      case 'PageDown': sel = Math.min(items.length - 1, sel + 8); reveal(sel); break;
      case 'PageUp': sel = Math.max(0, sel - 8); reveal(sel); break;
      case 'Enter': playAt(sel); break;
      case 'c': case 'C': if (inSearch) k = false; else close(); break;
      case 'Backspace': if (inSearch) k = false; else close(); break;
      default:
        // Harf yazınca aramaya geç (F tam ekran, M ses, Z görüntü oranı, rakamlar kanal numarası olarak kalır)
        if (!inSearch && e.key.length === 1 && /[^\d\sfFmMzZ]/.test(e.key)) search.focus();
        return;
    }
    if (k) { e.preventDefault(); e.stopImmediatePropagation(); }
  }, true);

  /* Fare: sol kenara gelince liste açılır; hareket edince ☰ düğmesi görünür */
  let idle;
  function poke() {
    wrap.classList.toggle('fsl-tab-on', fsOn() && isLive() && !isOpen);
    clearTimeout(idle);
    idle = setTimeout(() => wrap.classList.remove('fsl-tab-on'), 2500);
  }
  wrap.addEventListener('mousemove', (e) => {
    if (!fsOn()) return;
    poke();
    if (!isOpen && e.clientX <= 8 && isLive()) open();
  });
  wrap.addEventListener('mouseleave', () => wrap.classList.remove('fsl-tab-on'));
  // Listenin dışına (videoya) tıklayınca kapan
  video.addEventListener('click', () => { if (isOpen) close(); });

  App.fslist = { open, close, toggleFullscreen: toggle, get isOpen() { return isOpen; } };
})();
