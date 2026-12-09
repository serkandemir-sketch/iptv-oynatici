/* Kanal ve kategori düzenleme: gizleme, sıralama, yeniden adlandırma ve favori klasörleri. MIT Lisansı.
 * Sağ tık (veya satırdaki ⋯) menüsüyle kullanılır. */
'use strict';
(() => {
  const { $, el } = App;
  const P = App.prefs;
  const key = (c) => App.favs.key(c);

  /* ---------- Basit sağ tık menüsü ---------- */
  const menuEl = el('div', { class: 'ctx', hidden: true });
  document.body.append(menuEl);
  const hide = () => { menuEl.hidden = true; };
  document.addEventListener('click', hide);
  document.addEventListener('keydown', (e) => e.key === 'Escape' && hide());
  window.addEventListener('blur', hide);
  function menu(x, y, title, items) {
    menuEl.replaceChildren(el('div', { class: 'ctx-title' }, title), ...items.filter(Boolean).map((it) =>
      it === '-' ? el('hr') : el('button', { class: it.danger ? 'danger' : '', onclick: (e) => { e.stopPropagation(); hide(); it.run(); } }, it.label)));
    menuEl.hidden = false;
    const r = menuEl.getBoundingClientRect();
    menuEl.style.left = Math.min(x, innerWidth - r.width - 8) + 'px';
    menuEl.style.top = Math.min(y, innerHeight - r.height - 8) + 'px';
  }

  const ask = (title, value) => new Promise((resolve) => {
    const inp = el('input', { value: value || '', style: 'flex:1' });
    const ok = () => { App.modal.close(); resolve(inp.value.trim()); };
    inp.onkeydown = (e) => e.key === 'Enter' && ok();
    App.modal.open(el('h2', {}, title), el('div', { class: 'm-actions' }, inp, el('button', { class: 'btn primary', onclick: ok }, 'Kaydet')));
    setTimeout(() => { inp.focus(); inp.select(); }, 50);
  });

  const changed = () => { App.emit('manage'); };
  // Gizlenenler: ayarlar değişmedikçe yeniden okunmaz (liste süzülürken her kanal için sorulur)
  const hidden = App.prefs.memo(() => ({ g: new Set(P.get('hiddenGroups', [])), c: new Set(P.get('hiddenCh', [])) }));

  const M = (App.manage = {
    menu,
    /** Liste yüklenince yeniden adlandırmaları uygular. */
    apply(data) {
      const ren = P.get('renames', {});
      for (const c of data.live) { c.origName ||= c.name; c.name = ren[key(c)] || c.origName; }
    },
    hiddenGroups: () => new Set(P.get('hiddenGroups', [])),
    hiddenCh: () => new Set(P.get('hiddenCh', [])),
    visible(c) { const h = hidden(); return !h.g.has(c.group) && !(h.c.size && h.c.has(key(c))); },
    /** Kategorileri kullanıcının sırasına göre dizer. */
    sortGroups(entries) {
      const order = P.get('groupOrder', []);
      const idx = (g) => { const i = order.indexOf(g); return i < 0 ? 1e6 : i; };
      return entries.map((e, i) => [e, i]).sort((a, b) => idx(a[0][0]) - idx(b[0][0]) || a[1] - b[1]).map((x) => x[0]);
    },
    moveGroup(g, dir, all) {
      let order = P.get('groupOrder', []);
      const cur = M.sortGroups(all.map((x) => [x])).map((x) => x[0]);
      order = cur; // mevcut görünen sırayı esas al
      const i = order.indexOf(g); if (i < 0) return;
      const j = dir === 'top' ? 0 : Math.max(0, Math.min(order.length - 1, i + dir));
      order.splice(i, 1); order.splice(j, 0, g);
      P.set('groupOrder', order); changed();
    },
    toggleHiddenGroup(g) { const s = M.hiddenGroups(); s.has(g) ? s.delete(g) : s.add(g); P.set('hiddenGroups', [...s]); changed(); },
    toggleHiddenCh(c) { const s = M.hiddenCh(); const k = key(c); s.has(k) ? s.delete(k) : s.add(k); P.set('hiddenCh', [...s]); changed(); },
    async rename(c) {
      const n = await ask('Kanalı yeniden adlandır', c.name);
      const ren = P.get('renames', {});
      if (!n || n === c.origName) delete ren[key(c)]; else ren[key(c)] = n;
      P.set('renames', ren); c.name = ren[key(c)] || c.origName; changed();
    },

    /* ---------- Favori klasörleri ---------- */
    folders: () => P.get('folders', []),
    saveFolders(f) { P.set('folders', f); changed(); },
    async newFolder(c) {
      const name = await ask('Yeni klasör adı', '');
      if (!name) return;
      const f = M.folders(); const id = App.uid();
      f.push({ id, name, keys: c ? [key(c)] : [] }); M.saveFolders(f);
      App.toast(`"${name}" klasörü oluşturuldu.` + (c ? ` ${c.name} eklendi.` : ' Kanallara sağ tıklayıp "Klasöre ekle" ile doldurabilirsiniz.'));
    },
    inFolder(id, c) { const f = M.folders().find((x) => x.id === id); return !!f && f.keys.includes(key(c)); },
    toggleInFolder(id, c) {
      const f = M.folders(); const x = f.find((y) => y.id === id); if (!x) return;
      const k = key(c); x.keys = x.keys.includes(k) ? x.keys.filter((y) => y !== k) : [...x.keys, k];
      M.saveFolders(f);
    },
    folderItems(id) { const x = M.folders().find((y) => y.id === id); const ks = new Set(x ? x.keys : []); return App.sources.data.live.filter((c) => ks.has(key(c))); },

    channelMenu(e, c) {
      e.preventDefault();
      const fav = App.favs.has(c);
      menu(e.clientX, e.clientY, c.name, [
        { label: '▶ Oynat', run: () => App.player.play(c) },
        { label: fav ? '♥ Favorilerden çıkar' : '♡ Favorilere ekle', run: () => App.favs.toggle(c) },
        ...M.folders().map((f) => ({ label: (M.inFolder(f.id, c) ? '✓ ' : '📁 ') + f.name + (M.inFolder(f.id, c) ? ' klasöründen çıkar' : ' klasörüne ekle'), run: () => M.toggleInFolder(f.id, c) })),
        { label: '📁 Yeni klasöre ekle…', run: () => M.newFolder(c) },
        '-',
        { label: '✏️ Yeniden adlandır', run: () => M.rename(c) },
        { label: '🙈 Kanalı gizle', run: () => M.toggleHiddenCh(c) },
      ]);
    },
    groupMenu(e, g, all) {
      e.preventDefault();
      const locked = App.lock.on && App.lock.groups().has(g);
      menu(e.clientX, e.clientY, g, [
        { label: '⤒ En üste taşı', run: () => M.moveGroup(g, 'top', all) },
        { label: '↑ Yukarı taşı', run: () => M.moveGroup(g, -1, all) },
        { label: '↓ Aşağı taşı', run: () => M.moveGroup(g, 1, all) },
        '-',
        { label: '🙈 Kategoriyi gizle', run: () => M.toggleHiddenGroup(g) },
        App.lock.on && { label: locked ? '🔓 Kilidi kaldır' : '🔒 Kilitle', run: async () => { if (App.lock.unlocked || await App.lock.ask('Kilit ayarı')) App.lock.toggleGroup(g); } },
      ]);
    },
    folderMenu(e, id) {
      e.preventDefault();
      const f = M.folders().find((x) => x.id === id); if (!f) return;
      menu(e.clientX, e.clientY, f.name, [
        { label: '✏️ Yeniden adlandır', run: async () => { const n = await ask('Klasör adı', f.name); if (n) { const all = M.folders(); all.find((x) => x.id === id).name = n; M.saveFolders(all); } } },
        { label: '🗑 Klasörü sil', danger: true, run: () => { if (confirm(`"${f.name}" klasörü silinsin mi? (Kanallar silinmez)`)) M.saveFolders(M.folders().filter((x) => x.id !== id)); } },
      ]);
    },
    /** Gizlenen kategori ve kanalları gösterip geri açma penceresi. */
    showHidden() {
      const draw = () => {
        const hg = [...M.hiddenGroups()], hc = [...M.hiddenCh()];
        const byKey = new Map(App.sources.data.live.map((c) => [key(c), c]));
        App.modal.open(el('h2', {}, 'Gizlenenler'),
          el('h3', {}, 'Kategoriler'),
          ...(hg.length ? hg.map((g) => el('div', { class: 'line' }, el('div', { class: 'row-text' }, el('b', {}, g)),
            el('button', { class: 'btn', onclick: () => { M.toggleHiddenGroup(g); draw(); } }, 'Göster'))) : [el('p', { class: 'muted small' }, 'Gizli kategori yok.')]),
          el('h3', {}, 'Kanallar'),
          ...(hc.length ? hc.map((k) => { const c = byKey.get(k); return el('div', { class: 'line' }, el('div', { class: 'row-text' }, el('b', {}, c ? c.name : k)),
            el('button', { class: 'btn', onclick: () => { const s = M.hiddenCh(); s.delete(k); P.set('hiddenCh', [...s]); changed(); draw(); } }, 'Göster')); })
            : [el('p', { class: 'muted small' }, 'Gizli kanal yok.')]));
      };
      draw();
    },
  });
})();
