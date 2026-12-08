/* Android TV uygulaması: kumandayla gezinme, Android'in kendi oynatıcısı, bilgisayardan liste aktarma
 * ve otomatik güncelleme. Bilgisayar/tarayıcıda hiçbir şey yapmaz (adres ?tv=1 ile denenebilir). MIT Lisansı. */
'use strict';
(() => {
  const { $, el } = App;
  const A = window.AndroidTV;
  const T = (App.tv = { on: !!A || /[?&]tv=1/.test(location.search), native: !!A });
  if (!T.on) return;

  document.documentElement.classList.add('tv');
  const vp = document.querySelector('meta[name=viewport]');
  if (vp) vp.content = 'width=1280'; // TV'de her şey uzaktan okunacak büyüklükte
  if (A) App.appVersion = A.version();

  /* ---------- Yerleşik oynatıcı ---------- */
  const ua = () => App.prefs.get('userAgent', '') || navigator.userAgent.replace(/\s*IPTVOynaticiTV\/\S+/, '');
  const addHistory = (url) => {
    App.prefs.set('lastLive', url);
    App.prefs.set('history', [url, ...App.prefs.get('history', []).filter((u) => u !== url)].slice(0, 40));
  };

  /** Oynatmayı Android'in oynatıcısına verir. Canlı yayında görünen kanal listesi de gönderilir (kanal değiştirmek için). */
  T.play = (item) => {
    let list = [item], index = 0;
    if (item.kind === 'live') {
      const items = (App.live && App.live.items) || [];
      const i = items.findIndex((c) => c.url === item.url);
      if (i >= 0) { list = items; index = i; }
      addHistory(item.url);
    }
    const now = (c) => { try { const { cur } = App.epg.nowNext(c); return (cur && cur.t) || ''; } catch { return ''; } };
    T.cur = item;
    A.play(JSON.stringify({
      kind: item.kind === 'live' ? 'live' : 'vod', index, ua: ua(),
      startMs: item.kind === 'live' ? 0 : Math.round(App.player.resumeFrom(item) * 1000),
      list: list.map((c, i) => ({ name: c.name, url: c.url, alts: c.alts || [], num: Number(c.num) || i + 1, group: c.group || '', now: item.kind === 'live' ? now(c) : '' })),
    }));
  };

  /** Oynatıcı kapanınca: son kanalı geçmişe yaz, filmde kalınan yeri kaydet. */
  T.nativeDone = (json) => {
    let r; try { r = JSON.parse(json); } catch { return; }
    if (r.kind === 'live') {
      addHistory(r.url);
      const i = App.live.items ? App.live.items.findIndex((c) => c.url === r.url) : -1;
      if (i >= 0 && App.view.current === 'live') focusRow(i);
    } else if (T.cur && r.dur) {
      const k = App.player.progressKey(T.cur);
      if (k) {
        const all = App.prefs.get('progress', {});
        if (r.pos > r.dur - 90 || r.pos < 20) delete all[k]; else all[k] = { t: r.pos, d: r.dur, at: Date.now() };
        App.prefs.set('progress', all);
        App.emit('progress');
      }
    }
  };

  /* ---------- Kumanda ile gezinme ---------- */
  const SEL = 'button, a[href], input, select, textarea, summary, [tabindex], .lt-ch, .lt-prog, .card, .f-row, .sch, .theme, .lt-row';
  const scope = () => {
    if ($('#modal').open) return $('#modal');
    const ctx = document.querySelector('.ctx:not([hidden])');
    return ctx || document.body;
  };
  function usable(e) {
    if (e.disabled || e.closest('[hidden]') || e.getAttribute('tabindex') === '-2') return null;
    const r = e.getBoundingClientRect();
    if (r.width < 2 || r.height < 2 || r.bottom < 0 || r.right < 0 || r.top > innerHeight || r.left > innerWidth) return null;
    const x = Math.min(Math.max(r.left + r.width / 2, 1), innerWidth - 1), y = Math.min(Math.max(r.top + r.height / 2, 1), innerHeight - 1);
    const hit = document.elementFromPoint(x, y);
    if (!hit || !(hit === e || e.contains(hit) || hit.contains(e))) return null; // başka bir şeyin altında kalmış
    return r;
  }
  function candidates(cur) {
    const out = [];
    for (const e of scope().querySelectorAll(SEL)) {
      if (e === cur || (cur && (cur.contains(e) || e.contains(cur))) || e.matches('.lt-ch button')) continue; // ♥ ve ⋯: OK'a basılı tutunca açılan menüde
      const r = usable(e); if (r) out.push([e, r]);
    }
    return out;
  }
  function best(cur, dir) {
    const r = cur.getBoundingClientRect();
    const cx = r.left + r.width / 2, cy = r.top + r.height / 2;
    let win = null, ws = Infinity;
    for (const [e, c] of candidates(cur)) {
      let main, cross;
      const hGap = Math.max(0, c.left - r.right, r.left - c.right), vGap = Math.max(0, c.top - r.bottom, r.top - c.bottom);
      if (dir === 'down') { if (c.top < r.bottom - 4 || c.top + c.height / 2 <= cy) continue; main = c.top - r.bottom; cross = hGap; }
      else if (dir === 'up') { if (c.bottom > r.top + 4 || c.top + c.height / 2 >= cy) continue; main = r.top - c.bottom; cross = hGap; }
      else if (dir === 'right') { if (c.left < r.right - 4 || c.left + c.width / 2 <= cx) continue; main = c.left - r.right; cross = vGap; }
      else { if (c.right > r.left + 4 || c.left + c.width / 2 >= cx) continue; main = r.left - c.right; cross = vGap; }
      const off = dir === 'up' || dir === 'down' ? Math.abs(c.left + c.width / 2 - cx) : Math.abs(c.top + c.height / 2 - cy);
      const s = Math.max(0, main) + cross * 4 + off * 0.05;
      if (s < ws) { ws = s; win = e; }
    }
    return win;
  }
  function scrollable(e, dir) {
    const v = dir === 'up' || dir === 'down';
    for (let p = e && e.parentElement; p && p !== document.body; p = p.parentElement) {
      const s = getComputedStyle(p);
      if (v ? /(auto|scroll)/.test(s.overflowY) && p.scrollHeight > p.clientHeight + 2 : /(auto|scroll)/.test(s.overflowX) && p.scrollWidth > p.clientWidth + 2) return p;
    }
    return null;
  }
  function focus(e) {
    if (!e) return false;
    if (!e.matches('button, a[href], input, select, textarea, summary, [tabindex]')) e.tabIndex = -1;
    e.focus({ preventScroll: true });
    e.scrollIntoView({ block: 'nearest', inline: 'nearest' });
    return true;
  }
  function focusRow(i) {
    const list = $('#liveList'), ROW = 54, HEAD = 30;
    const top = HEAD + i * ROW;
    if (top < list.scrollTop + HEAD || top + ROW > list.scrollTop + list.clientHeight) list.scrollTop = Math.max(0, top - list.clientHeight / 2);
    App.live.draw(true);
    requestAnimationFrame(() => focus(document.querySelector(`#liveList .lt-row[data-i="${i}"] .lt-ch`)));
  }
  function start() {
    const order = ['#modal[open] button:not(.m-close), #modal[open] input', '.ctx:not([hidden]) button', `#view-${App.view.current} .lt-row.active .lt-ch`, `#view-${App.view.current} .lt-ch`, `#view-${App.view.current} .card`, `#view-${App.view.current} button`, '.rail button'];
    for (const s of order) for (const e of document.querySelectorAll(s)) if (usable(e)) return focus(e);
    return false;
  }
  T.move = (dir) => {
    const cur = document.activeElement;
    if (!cur || cur === document.body || !scope().contains(cur) || !usable(cur)) return start();
    const n = best(cur, dir);
    if (n) return focus(n);
    // Bu yönde görünen öğe yok: listeyi kaydırıp yeniden dene (uzun listeler ekranda tümüyle yer almaz)
    const box = scrollable(cur, dir);
    if (!box) return false;
    const v = dir === 'up' || dir === 'down', sign = dir === 'down' || dir === 'right' ? 1 : -1;
    if (v) box.scrollTop += sign * Math.max(60, box.clientHeight * 0.6); else box.scrollLeft += sign * Math.max(80, box.clientWidth * 0.5);
    requestAnimationFrame(() => requestAnimationFrame(() => { const m = best(cur, dir); if (m) focus(m); }));
    return true;
  };

  const menuFor = (e) => {
    const r = e.getBoundingClientRect();
    e.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: r.left + Math.min(40, r.width / 2), clientY: r.top + r.height / 2 }));
    setTimeout(() => { const b = document.querySelector('.ctx:not([hidden]) button'); if (b) focus(b); }, 30);
  };

  const DIRS = { ArrowUp: 'up', ArrowDown: 'down', ArrowLeft: 'left', ArrowRight: 'right' };
  let enterDown = null, longDone = false;
  window.addEventListener('keydown', (e) => {
    const a = document.activeElement;
    const typing = a && a.matches('input:not([type=checkbox]):not([type=radio]):not([type=range]), textarea');
    if (DIRS[e.key]) {
      if (typing && (e.key === 'ArrowLeft' || e.key === 'ArrowRight')) {
        const atEdge = e.key === 'ArrowLeft' ? a.selectionStart === 0 : a.selectionEnd === (a.value || '').length;
        if (!atEdge) return;
      }
      if (a && a.matches('input[type=range]') && (e.key === 'ArrowLeft' || e.key === 'ArrowRight')) return;
      e.preventDefault(); e.stopImmediatePropagation();
      T.move(DIRS[e.key]);
      return;
    }
    if (e.key === 'Enter' && !typing) {
      e.preventDefault(); e.stopImmediatePropagation();
      if (e.repeat) { if (!longDone && enterDown) { longDone = true; menuFor(enterDown); } return; }
      enterDown = a; longDone = false;
      return;
    }
    if (e.key === 'ContextMenu' && a && a !== document.body) { e.preventDefault(); menuFor(a); }
  }, true);
  window.addEventListener('keyup', (e) => {
    if (e.key !== 'Enter') return;
    const a = enterDown; enterDown = null;
    if (!a || longDone || a !== document.activeElement) return;
    e.preventDefault();
    if (a.matches('select')) { try { a.showPicker(); } catch { a.focus(); } }
    else if (a.matches('input[type=checkbox], input[type=radio]')) a.click();
    else if (a.matches('input, textarea')) a.focus();
    else a.click();
  }, true);

  /** Kumandadaki Geri tuşu. Yapılacak bir şey yoksa false döner (uygulama çıkışı sorar). */
  T.back = () => {
    if ($('#modal').open) { App.modal.close(); setTimeout(start, 30); return true; }
    const ctx = document.querySelector('.ctx:not([hidden])');
    if (ctx) { ctx.hidden = true; start(); return true; }
    const a = document.activeElement;
    if (a && a.matches('input, textarea, select')) { a.blur(); start(); return true; }
    if (a && a.closest('.rail') == null && document.querySelector('.rail button.on, .rail button')) {
      // Önce sol menüye dön
      const r = document.querySelector(`.rail button.on`) || document.querySelector('.rail button');
      if (!a.closest('.rail')) { focus(r); return true; }
    }
    if (App.view.current !== 'live') { App.view.show('live'); setTimeout(start, 50); return true; }
    return false;
  };

  // Kanal satırına gelince üstte o kanalın yayın bilgisini göster (TV'de oynatıcı tam ekran açılır)
  let infoT;
  document.addEventListener('focusin', (e) => {
    const row = e.target.closest && e.target.closest('#liveList .lt-row');
    if (!row) return;
    clearTimeout(infoT);
    infoT = setTimeout(() => { const c = App.live.items[+row.dataset.i]; if (c) App.live.drawInfo(c); }, 250);
  });

  /* ---------- Bilgisayardan liste aktarma ---------- */
  const pair = () => { try { return JSON.parse(A.pairInfo()); } catch { return {}; } };
  T.pairBox = () => {
    const p = pair();
    if (!p.ip) return el('p', { class: 'muted' }, 'TV bir ağa bağlı görünmüyor. Wi-Fi veya kablo bağlantısını kontrol edin.');
    return el('div', { class: 'tv-pair' },
      el('ol', {},
        el('li', {}, 'Bilgisayardaki IPTV Oynatıcı\'yı açın (aynı ev ağına bağlı olmalı).'),
        el('li', {}, 'Ayarlar → Yedekleme → "📺 TV\'ye gönder" düğmesine basın.'),
        el('li', {}, 'Açılan pencereye şunları yazın:')),
      el('div', { class: 'tv-code' },
        el('div', {}, el('small', {}, 'TV adresi'), el('b', {}, p.ip + (p.port !== 38517 ? ':' + p.port : ''))),
        el('div', {}, el('small', {}, 'PIN'), el('b', {}, p.pin))),
      el('p', { class: 'muted small' }, 'Listeleriniz, favorileriniz ve ayarlarınız TV\'ye geçer; bir daha girmeniz gerekmez.'));
  };
  T.showPair = () => App.modal.open(el('h2', {}, '💻 → 📺 Listeleri bilgisayardan aktar'), T.pairBox(),
    el('div', { class: 'm-actions' }, el('button', { class: 'btn', onclick: () => { App.modal.close(); App.view.show('settings'); } }, 'Listeyi elle ekle')));

  T.importBackup = async (json) => {
    try {
      const j = JSON.parse(json);
      if (j.app !== 'iptv-player') throw new Error('Bu bir yedek değil');
      for (const [k, v] of Object.entries(j.prefs || {})) if (k.startsWith('iptv.') && !['iptv.seenVersion', 'iptv.view'].includes(k)) localStorage.setItem(k, v);
      await App.db.put('kv', j.lists || [], 'lists');
      if (App.modal) App.modal.close();
      App.toast(`Bilgisayardan ${(j.lists || []).length} liste aktarıldı, açılıyor…`, { timeout: 0 });
      setTimeout(() => location.reload(), 1500);
    } catch (e) { App.toast('Aktarım başarısız: ' + e.message); }
  };

  /* ---------- Güncelleme ---------- */
  let shown = '';
  T.onUpdate = (u) => {
    const dot = document.querySelector('.rail [data-view=settings]');
    if (u.status === 'available') {
      T.update = u; dot && dot.classList.add('dot');
      if (shown !== u.version) {
        shown = u.version;
        App.toast(`Yeni sürüm ${u.version} var.`, { action: 'Şimdi yükle', timeout: 0, onAction: () => A.installUpdate() });
        setTimeout(() => { const b = [...document.querySelectorAll('.toast button')].find((x) => x.textContent === 'Şimdi yükle'); if (b) focus(b); }, 100);
      }
    } else if (u.status === 'downloading' && u.percent === 0) App.toast(`Sürüm ${u.version} indiriliyor…`);
    else if (u.status === 'installing') App.toast('İndirildi. Açılan ekranda "Yükle"ye basın.');
    else if (u.status === 'permission') App.toast('Açılan ekranda "Bu kaynaktan izin ver"i açıp Geri\'ye basın; yükleme kendiliğinden devam eder.', { timeout: 15000 });
    else if (u.status === 'latest' && u.manual) App.toast('Program güncel.');
    else if (u.status === 'error' && u.manual) App.toast('Güncelleme kontrol edilemedi. ' + (u.message || ''));
  };

  T.panel = () => el('div', { class: 'panel' }, el('h2', {}, '📺 TV uygulaması'),
    el('p', { class: 'small' }, `Sürüm ${App.appVersion || ''}. Yeni sürümler kendiliğinden kontrol edilir.`),
    A && el('div', { class: 'm-actions' },
      el('button', { class: 'btn primary', onclick: () => { App.toast('Kontrol ediliyor…'); A.checkUpdate(); } }, 'Güncellemeleri kontrol et'),
      T.update && el('button', { class: 'btn', onclick: () => A.installUpdate() }, `Sürüm ${T.update.version}'i yükle`),
      el('button', { class: 'btn', onclick: T.showPair }, '💻 Bilgisayardan liste aktar'),
      el('button', { class: 'btn danger', onclick: () => A.exitApp() }, 'Programdan çık')),
    el('p', { class: 'muted small' }, 'Kumanda: ok tuşları ile gezinin, OK ile seçin, OK\'a basılı tutunca kanal menüsü açılır. Yayında yukarı/aşağı veya CH+/CH− kanal değiştirir, rakamlarla kanal numarası girilir, OK ile ses ve altyazı seçilir.'));

  // İlk açılış: liste yoksa bilgisayardan aktarmayı öner
  window.addEventListener('load', () => setTimeout(() => {
    if (A && !(App.sources.lists || []).length && !$('#modal').open) T.showPair();
    if (!document.activeElement || document.activeElement === document.body) start();
  }, 1500));
})();
