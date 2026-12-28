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

  // Diğer bölümlerin oynatıcıya ekleyeceği bilgiler (uyku zamanlayıcısı, çocuk süre sınırı…)
  const extras = [];
  T.addPlayExtra = (fn) => extras.push(fn);
  T.nativeOpen = false;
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
    const more = {};
    for (const f of extras) { try { Object.assign(more, f(item) || {}); } catch {} }
    const match = item.kind === 'live' && App.smartLive.enabled() ? App.smartLive.index() : null;
    T.nativeOpen = true;
    A.play(JSON.stringify({
      ...more, afr: !!App.prefs.get('afr', false),
      kind: item.kind === 'live' ? 'live' : 'vod', index, ua: ua(), aspect: App.prefs.get('aspect', 'auto'),
      startMs: item.kind === 'live' ? 0 : Math.round(App.player.resumeFrom(item) * 1000),
      list: list.map((c, i) => ({ name: c.name, url: c.url, alts: [...(c.alts || []), ...(match ? match(c).slice(1).map(v => v.url) : [])], num: Number(c.num) || i + 1, group: c.group || '', now: item.kind === 'live' ? now(c) : '' })),
    }));
  };

  /** Oynatıcı kapanınca: son kanalı geçmişe yaz, filmde kalınan yeri kaydet. */
  T.nativeDone = (json) => {
    T.nativeOpen = false;
    let r; try { r = JSON.parse(json); } catch { return; }
    try { App.emit('native-done', r); } catch {}
    if (r.aspect && r.aspect !== App.prefs.get('aspect', 'auto')) App.prefs.set('aspect', r.aspect); // oynatıcıda değiştirilen görüntü oranı
    if (r.kind === 'live') {
      addHistory(r.url);
      const i = App.live.items ? App.live.items.findIndex((c) => c.url === r.url) : -1;
      if (i >= 0 && App.view.current === 'live' && !pf()) focusRow(i);
    } else if (T.cur && r.dur) {
      const k = App.player.progressKey(T.cur);
      if (k) {
        const all = App.prefs.get('progress', {});
        if (r.pos > r.dur - 90 || r.pos < 20) delete all[k]; else all[k] = { t: r.pos, d: r.dur, at: Date.now() };
        App.prefs.set('progress', all);
        App.emit('progress');
        App.emit('watched', { it: T.cur, t: r.pos, d: r.dur });
      }
    }
  };

  // Ana ekrana dönüldü (oynatıcı, sesli arama veya Ev tuşundan sonra)
  T.resumed = () => { setTimeout(() => { T.nativeOpen = false; }, 500); };

  /* ---------- Kumanda ile gezinme ---------- */
  T.start = () => start();
  // Seçilebilen öğeler. Kanal listesindeki program kutularına kanal adından sağa basarak geçilir.
  const SEL = 'button, a[href], input, select, textarea, summary, [tabindex], .lt-ch, .card, .f-row, .sch, .theme';
  const FOCUSABLE = 'button, a[href], input, select, textarea, summary, [tabindex]';
  const list = $('#liveList');
  list.removeAttribute('tabindex'); // TV'de listenin kendisi değil satırları seçilir
  const pf = () => App.profile && App.profile.open && App.profile.open() && $('#profiles');
  const scope = () => ($('#tvkb') && $('#tvkb').open && $('#tvkb')) || pf() || ($('#modal').open ? $('#modal') : document.querySelector('.ctx:not([hidden])') || document.body);
  const skip = (e) => e.disabled || e.matches('.lt-ch button, .lt-prog') || e.getAttribute('tabindex') === '-2';
  const inView = (c) => c.width >= 2 && c.height >= 2 && c.bottom > 0 && c.right > 0 && c.top < innerHeight && c.left < innerWidth;
  /** Öğe gerçekten görünüyor mu (ör. sabit bir başlığın altında kalmamış mı)? Birkaç noktaya bakar. */
  function hit(e, r) {
    const y = Math.min(Math.max(r.top + r.height / 2, 1), innerHeight - 1);
    for (const f of [0.5, 0.85, 0.15]) {
      const x = Math.min(Math.max(r.left + r.width * f, 1), innerWidth - 1);
      const h = document.elementFromPoint(x, y);
      if (h && (h === e || e.contains(h) || h.contains(e))) return true;
    }
    return false;
  }
  function usable(e) {
    if (!e || !e.isConnected || skip(e) || e.closest('[hidden]')) return false;
    const r = e.getBoundingClientRect();
    return inView(r) && hit(e, r);
  }
  /**
   * dir yönündeki en uygun öğe. within verilirse yalnızca o kaydırılabilir kutunun içinde, ekran dışındakiler de
   * dahil aranır (odaklanınca kutu gerektiği kadar kayar). Pahalı görünürlük denetimi yalnızca en iyi adaylara yapılır.
   */
  function best(cur, dir, within) {
    const r = cur.getBoundingClientRect();
    const cx = r.left + r.width / 2, cy = r.top + r.height / 2, vert = dir === 'up' || dir === 'down';
    // Sol menüye yalnızca sola basarak girilir (aşağı/yukarı basınca çapraz atlamasın)
    const rail = vert && !cur.closest('.rail') ? document.querySelector('.rail') : null;
    const found = [];
    for (const e of (within || scope()).querySelectorAll(SEL)) {
      if (e === cur || e.contains(cur) || cur.contains(e) || skip(e) || (rail && rail.contains(e))) continue;
      const c = e.getBoundingClientRect();
      if (c.width < 2 || c.height < 2 || (!within && !inView(c))) continue;
      let main;
      // Yön, merkezlere göre belirlenir: kısmen başka bir şeyin altında kalan uzun kutularda da doğru çalışır
      if (dir === 'down') { if (c.top < r.top + 2 || c.top + c.height / 2 <= cy) continue; main = c.top - r.bottom; }
      else if (dir === 'up') { if (c.bottom > r.bottom - 2 || c.top + c.height / 2 >= cy) continue; main = r.top - c.bottom; }
      else if (dir === 'right') { if (c.left < r.left + 2 || c.left + c.width / 2 <= cx) continue; main = c.left - r.right; }
      else { if (c.right > r.right - 2 || c.left + c.width / 2 >= cx) continue; main = r.left - c.right; }
      // Yan eksende ne kadar örtüşüyor? (Örtüşmeyenler çok geride kalır)
      const overlap = vert ? Math.min(r.right, c.right) - Math.max(r.left, c.left) : Math.min(r.bottom, c.bottom) - Math.max(r.top, c.top);
      const off = vert ? Math.abs(c.left + c.width / 2 - cx) : Math.abs(c.top + c.height / 2 - cy);
      if (overlap <= 2 && main < 0) continue; // yan yana durmayan ve tam ötede olmayan: atla
      found.push([Math.max(0, main) + (overlap > 2 ? off * 0.3 : 5000 + off * 2), e, c]);
    }
    found.sort((x, y) => x[0] - y[0]);
    for (const [, e, c] of found) if (!e.closest('[hidden]') && (within || hit(e, c))) return e;
    return null;
  }
  function scrollable(e, dir) {
    const v = dir === 'up' || dir === 'down';
    for (let p = e && e.parentElement; p && p !== document.body; p = p.parentElement) {
      const s = getComputedStyle(p);
      if (v ? /(auto|scroll)/.test(s.overflowY) && p.scrollHeight > p.clientHeight + 2 : /(auto|scroll)/.test(s.overflowX) && p.scrollWidth > p.clientWidth + 2) return p;
    }
    return null;
  }
  const canScroll = (b, dir) => (dir === 'down' ? b.scrollTop + b.clientHeight < b.scrollHeight - 2 : dir === 'up' ? b.scrollTop > 2
    : dir === 'right' ? b.scrollLeft + b.clientWidth < b.scrollWidth - 2 : b.scrollLeft > 2);
  // Yazma kutuları: üzerine gelince Android klavyesi açılmaz (salt okunur). OK'a basınca programın kendi
  // ekran klavyesi açılır; kumandanın ok tuşları ve OK ile, ya da rakam tuşlarıyla yazılır.
  const TEXT = 'input:not([type=checkbox]):not([type=radio]):not([type=range]):not([type=button]):not([type=submit]):not([type=file]):not([type=color]), textarea';
  function quiet(e) {
    if (!e.matches(TEXT) || e.readOnly) return;
    e.readOnly = true; e.dataset.tvRo = '1';
  }
  document.addEventListener('focusin', (ev) => { const e = ev.target; if (e && e.matches && !e.closest('#tvkb')) quiet(e); }, true);

  const kb = el('dialog', { id: 'tvkb', class: 'tvkb' });
  document.body.append(kb);
  let kbT = null, kbUpper = false, kbSym = false, kbPhone = false;
  const ROWS = { letters: ['1234567890', 'QWERTYUIOPĞÜ', 'ASDFGHJKLŞİ', 'ZXCVBNMÖÇ.'], symbols: ['1234567890', '.,:;/\\-_@', '!?&=+*#%()', '\'"<>[]{}~|'] };
  const kbShow = () => { const t = kbT; if (!t) return; const v = t.value || ''; kb.querySelector('.kb-val').textContent = v; kb.querySelector('.kb-ph').hidden = !!v; };
  const kbSet = (v) => {
    const t = kbT; if (!t) return;
    const max = +t.getAttribute('maxlength') || 0;
    if (max > 0) v = v.slice(0, max);
    if (t.type === 'number' || t.inputMode === 'numeric') v = v.replace(/[^0-9]/g, '');
    t.value = v; t.dispatchEvent(new Event('input', { bubbles: true }));
    kbShow();
  };
  function kbDraw() {
    const prev = document.activeElement && kb.contains(document.activeElement) ? document.activeElement.dataset.c : null;
    const key = (ch) => { const s = kbUpper ? ch.toLocaleUpperCase('tr') : ch.toLocaleLowerCase('tr'); return el('button', { 'data-c': ch, 'data-v': s }, s); };
    const rows = (kbSym ? ROWS.symbols : ROWS.letters).map((r) => el('div', { class: 'kb-row' }, ...[...r].map(key)));
    kb.replaceChildren(el('div', { class: 'kb-box' },
      el('div', { class: 'kb-top' }, el('small', {}, kbT.placeholder || kbT.getAttribute('aria-label') || 'Yazın'),
        el('div', { class: 'kb-field' }, el('span', { class: 'kb-ph' }, kbT.placeholder || ''), el('span', { class: 'kb-val' }), el('i', { class: 'kb-caret' })),
        el('div', { class: 'kb-extra' },
          T.hasVoice() && el('button', { 'data-c': 'voice' }, '🎤 Sesle'),
          A && el('button', { 'data-c': 'phone', class: kbPhone ? 'on' : '' }, '📱 Telefondan'))),
      kbPhone ? el('div', { class: 'kb-phone' }, T.phoneBox()) : rows,
      el('div', { class: 'kb-row' },
        el('button', { 'data-c': 'case', class: 'wide' + (kbUpper ? ' on' : '') }, '⇧ ' + (kbUpper ? 'ABC' : 'abc')),
        el('button', { 'data-c': 'sym', class: 'wide' }, kbSym ? 'ABC' : '?123'),
        el('button', { 'data-c': 'space', class: 'xwide' }, 'Boşluk'),
        el('button', { 'data-c': 'del', class: 'wide' }, '⌫ Sil'),
        el('button', { 'data-c': 'clear', class: 'wide' }, 'Temizle'),
        el('button', { 'data-c': 'ok', class: 'wide ok' }, '✓ Tamam'))));
    kbShow();
    const f = (prev && kb.querySelector(`[data-c="${CSS.escape(prev)}"]`)) || kb.querySelector('[data-c="Q"]') || kb.querySelector('[data-c="1"]') || kb.querySelector('[data-c="phone"]');
    if (f) f.focus();
  }
  function kbOpen(t) {
    kbT = t; kbSym = false; kbPhone = false;
    kbUpper = false;
    if (!kb.open) kb.showModal();
    kbDraw();
  }
  function kbClose(submit) {
    const t = kbT; kbT = null;
    if (kb.open) kb.close();
    if (!t) return;
    focus(t);
    if (submit) {
      t.dispatchEvent(new Event('change', { bubbles: true }));
      t.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', code: 'Enter', keyCode: 13, bubbles: true }));
    }
  }
  kb.addEventListener('click', (e) => {
    const b = e.target.closest('button'); if (!b || !kbT) return;
    const c = b.dataset.c, v = kbT.value || '';
    if (c === 'ok') return kbClose(true);
    if (c === 'del') return kbSet(v.slice(0, -1));
    if (c === 'clear') return kbSet('');
    if (c === 'space') return kbSet(v + ' ');
    if (c === 'case') { kbUpper = !kbUpper; return kbDraw(); }
    if (c === 'sym') { kbSym = !kbSym; return kbDraw(); }
    if (c === 'phone') { kbPhone = !kbPhone; return kbDraw(); }
    if (c === 'voice') return T.voice(kbT);
    kbSet(v + b.dataset.v);
  });
  kb.addEventListener('cancel', (e) => { e.preventDefault(); kbClose(false); });
  // Klavye açıkken kumandanın rakam tuşları ve (varsa) fiziksel klavye doğrudan yazar
  window.addEventListener('keydown', (e) => {
    if (!kb.open || !kbT || !e.isTrusted) return;
    if (e.key.length === 1 && !e.ctrlKey && !e.metaKey && !e.altKey && e.key !== ' ' || e.key === ' ' && document.activeElement === document.body) { e.preventDefault(); e.stopImmediatePropagation(); kbSet((kbT.value || '') + e.key); }
    else if (e.key === 'Backspace' || e.key === 'Delete') { e.preventDefault(); e.stopImmediatePropagation(); kbSet((kbT.value || '').slice(0, -1)); }
  }, true);
  T.kbOpen = (t) => kbOpen(t);

  /* ---------- Telefondan yazma ve sesli arama ---------- */
  const SEARCH = { live: '#liveSearch', guide: '#guideSearch', movies: '#movieSearch', series: '#seriesSearch' };
  /** Gelen yazının gideceği kutu: açık klavyedeki, seçili olan ya da o sayfanın arama kutusu. */
  function target() {
    if (kb.open && kbT) return kbT;
    const a = document.activeElement;
    if (a && a.matches(TEXT) && scope().contains(a)) return a;
    if (pf() || $('#modal').open) return null;
    if (!SEARCH[App.view.current]) App.view.show('live');
    return $(SEARCH[App.view.current]);
  }
  function fill(t, text, done) {
    if (!t || !t.isConnected) return;
    if (kb.open && t === kbT) { kbSet(text); if (done) kbClose(true); return; }
    t.value = text; t.dispatchEvent(new Event('input', { bubbles: true }));
    if (done) {
      t.dispatchEvent(new Event('change', { bubbles: true }));
      t.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', code: 'Enter', keyCode: 13, bubbles: true }));
      if (t.offsetParent) focus(t);
    }
  }
  /** Telefondaki kumanda sayfasından gelen yazı (done: "Gönder"e basıldı). */
  T.remoteText = (text, done) => fill(target(), String(text || ''), !!done);

  T.hasVoice = () => { try { return !!(A && A.hasVoice && A.hasVoice()); } catch { return false; } };
  let voiceFor = null;
  /** Kumandanın mikrofonuyla arama. t: yazının gideceği kutu (verilmezse o sayfanın arama kutusu). */
  T.voice = (t) => {
    if (!T.hasVoice()) { App.toast('Bu TV\'de sesli arama kullanılamıyor (Google konuşma tanıma uygulaması gerekir).'); return; }
    voiceFor = (t && t.nodeType && t) || target();
    if (!voiceFor) return;
    A.voice();
  };
  T.voiceText = (text) => {
    const t = voiceFor; voiceFor = null;
    if (!text) { App.toast('🎤 Ses anlaşılamadı, tekrar deneyin.'); return; }
    App.toast(`🎤 "${text}" aranıyor`);
    fill(t && t.isConnected ? t : target(), text, true);
  };
  // TV'de arama kutularının yanında mikrofon düğmesi
  if (T.hasVoice()) for (const s of Object.values(SEARCH)) {
    const i = $(s); if (!i) continue;
    i.after(el('button', { class: 'btn voice-btn', title: 'Sesle ara', onclick: () => T.voice(i) }, '🎤'));
  }

  // QR kod kütüphanesi yalnızca gerektiğinde yüklenir
  let qrLib = null;
  const loadQr = () => (qrLib ||= new Promise((ok, no) => {
    const s = document.createElement('script'); s.src = 'js/lib/qrcode.js'; s.onload = ok; s.onerror = () => { qrLib = null; no(new Error('qr')); };
    document.head.append(s);
  }));
  /** Telefonla okutulacak QR kod: telefonda yazı yazma ve kumanda sayfası açılır. */
  T.phoneBox = () => {
    let info = {}; try { info = JSON.parse(A.remoteInfo()); } catch {}
    if (!info.ip) return el('p', { class: 'muted' }, 'TV bir ağa bağlı görünmüyor. Wi-Fi veya kablo bağlantısını kontrol edin.');
    const url = `http://${info.ip}:${info.port}/remote?k=${info.token}`;
    const box = el('div', { class: 'qr' }, '…');
    loadQr().then(() => {
      const q = window.qrcode(0, 'M'); q.addData(url); q.make();
      box.innerHTML = q.createSvgTag({ cellSize: 6, margin: 2, scalable: true });
    }).catch(() => { box.textContent = 'QR kod gösterilemedi.'; });
    return el('div', { class: 'phone-box' }, box,
      el('div', {},
        el('b', {}, '📱 Telefonun kamerasıyla okutun'),
        el('p', { class: 'small' }, 'Telefonda açılan sayfada yazdıklarınız TV\'deki arama kutusuna geçer. Aynı sayfada kumanda tuşları da var.'),
        el('p', { class: 'small' }, '📲 Bir kez okutmanız yeterli: telefonda sayfayı ana ekrana ekleyin, sonra uygulama gibi açılır.'),
        el('p', { class: 'muted small' }, 'Telefon, TV ile aynı Wi-Fi ağında olmalı. Okutamazsanız telefonun tarayıcısına şunu yazın:'),
        el('code', { class: 'small' }, url)));
  };
  T.showPhone = () => App.modal.open(el('h2', {}, '📱 Telefondan yaz ve kumanda et'), T.phoneBox(),
    A && A.resetRemote && el('div', { class: 'm-actions' }, el('button', { class: 'btn', onclick: () => {
      if (!confirm('Telefon bağlantısı sıfırlansın mı? Telefonlardaki eski kısayollar çalışmaz, QR kodu yeniden okutmanız gerekir.')) return;
      A.resetRemote(); T.showPhone(); App.toast('Yeni QR kod oluşturuldu.');
    } }, '🔄 Telefon bağlantısını sıfırla')),
    el('p', { class: 'muted small' }, 'Not: TV\'nin ağ adresi değişirse (ör. modem yenilenince) telefondaki kısayol çalışmayabilir; o zaman QR kodu yeniden okutun.'));
  T.kbIsOpen = () => kb.open;
  function focus(e) {
    if (!e) return false;
    quiet(e);
    if (!e.matches(FOCUSABLE)) e.tabIndex = -1;
    const row = e.closest('#liveList .lt-row');
    if (row && e.matches('.lt-ch')) App.live.ensureVisible(+row.dataset.i);
    e.focus({ preventScroll: true });
    if (!row) e.scrollIntoView({ block: 'nearest', inline: 'nearest' });
    return true;
  }
  function focusRow(i) {
    const r = App.live.ensureVisible(i, true);
    if (r) focus(r.querySelector('.lt-ch'));
  }
  function start() {
    if (kb.open) { const b = kb.querySelector('button'); return b ? focus(b) : false; }
    if (pf()) { const b = pf().querySelector('button'); return b ? focus(b) : false; }
    const order = ['#modal[open] button:not(.m-close), #modal[open] input', '.ctx:not([hidden]) button', `#view-${App.view.current} .lt-row.active .lt-ch`, `#view-${App.view.current} .lt-ch`, `#view-${App.view.current} .card`, `#view-${App.view.current} button`, '.rail button'];
    for (const s of order) for (const e of document.querySelectorAll(s)) if (usable(e)) return focus(e);
    return false;
  }

  /**
   * Kanal listesi ve rehber: satır satır, program program gezinme. Ekrandaki her öğeyi tek tek ölçmek yavaş
   * TV'lerde tuş başına çok zaman aldığından burada satır numarası ve programların konumu kullanılır.
   * n: art arda basılan (veya basılı tutulan) tuş sayısı. null dönerse listeden çıkılır.
   */
  function listMove(cur, dir, n) {
    const L = App.live, row = cur.closest('.lt-row');
    if (!row) return null;
    const i = +row.dataset.i, last = L.items.length - 1, prog = cur.matches('.lt-prog');
    if (dir === 'up' || dir === 'down') {
      let j = i + (dir === 'down' ? n : -n);
      if (j < 0) { if (i === 0) return null; j = 0; } // en üstteki satırdan yukarı: arama kutusu ve düğmeler
      if (j > last) { if (i === last) return true; j = last; }
      const r = L.ensureVisible(j); if (!r) return true;
      const t = (prog && L.progNear(r, cur)) || r.querySelector('.lt-ch');
      if (t.matches('.lt-prog')) L.revealProg(t);
      return focus(t);
    }
    if (!prog) {
      if (dir === 'left') return null; // kategorilere
      const t = row.querySelector('.lt-prog.live') || row.querySelector('.lt-prog:not(.past)') || row.querySelector('.lt-prog');
      if (!t) return null;
      L.revealProg(t);
      return focus(t);
    }
    let t = cur;
    for (let k = 0; k < n; k++) {
      const s = dir === 'right' ? t.nextElementSibling : t.previousElementSibling;
      if (!s || !s.matches('.lt-prog')) break;
      t = s;
    }
    if (t === cur) return dir === 'left' ? focus(row.querySelector('.lt-ch')) : true;
    L.revealProg(t);
    return focus(t);
  }
  function scrollStep(box, dir) {
    const sign = dir === 'down' || dir === 'right' ? 1 : -1;
    if (dir === 'up' || dir === 'down') box.scrollTop += sign * Math.max(60, box.clientHeight * 0.6);
    else box.scrollLeft += sign * Math.max(80, box.clientWidth * 0.5);
  }
  /** Kanal listesinin dışında bir adım. */
  function step(cur, dir) {
    if (cur.closest('#liveList')) { // listeden çıkış
      if (dir === 'left') { // sola: seçili kategoriye dön
        const a = document.querySelector('#view-live .cats .cat.active');
        if (a && usable(a)) return focus(a);
      }
      return focus(best(cur, dir));
    }
    // Sol menüde yukarı/aşağı yalnızca menünün içinde gezinilir (en alttan yandaki sütunlara atlamasın)
    const rail = (dir === 'up' || dir === 'down') && cur.closest('.rail');
    if (rail) return focus(best(cur, dir, rail));
    // Önce bulunduğu kaydırılabilir kutunun (kategoriler, film ızgarası, ayarlar…) içinde ara; dışarı ancak orada bir şey kalmayınca çık
    const box = scrollable(cur, dir);
    if (box) {
      const t = best(cur, dir, box);
      if (t) return focus(t);
      if (canScroll(box, dir)) { scrollStep(box, dir); return true; } // seçilecek öğe yok ama okunacak yer var
    }
    return focus(best(cur, dir));
  }
  /** n: art arda basılan tuş sayısı. Kanal listesinde hepsi birden atlanır, başka yerlerde sırayla uygulanır. */
  T.move = (dir, n = 1) => {
    let moved = false;
    for (let left = n; left > 0; left--) {
      const cur = document.activeElement;
      if (!cur || cur === document.body || !cur.isConnected || !scope().contains(cur)) return start();
      const rc = cur.getBoundingClientRect();
      if (rc.width < 1 || rc.height < 1) return start();
      if (cur.closest('#liveList')) {
        const r = listMove(cur, dir, left);
        if (r != null) return r || moved;
      }
      if (!step(cur, dir)) return moved;
      moved = true;
    }
    return moved;
  };

  const menuFor = (e) => {
    const r = e.getBoundingClientRect();
    e.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: r.left + Math.min(40, r.width / 2), clientY: r.top + r.height / 2 }));
    setTimeout(() => { const b = document.querySelector('.ctx:not([hidden]) button'); if (b) focus(b); }, 30);
  };

  const DIRS = { ArrowUp: 'up', ArrowDown: 'down', ArrowLeft: 'left', ArrowRight: 'right' };
  // Ok tuşları bir sonraki ekran karesinde topluca işlenir: yavaş TV'de basılı tutulan tuşlar birikip
  // bırakıldıktan sonra da kaymaya devam etmez; kanal listesinde birikenler kadar satır birden atlanır.
  let pend = null, pendN = 0, praf = 0;
  const flush = () => {
    if (praf) { cancelAnimationFrame(praf); praf = 0; }
    if (!pend) return;
    const d = pend, n = Math.min(pendN, 8);
    pend = null; pendN = 0;
    T.move(d, n);
  };
  let enterDown = null, longDone = false;
  window.addEventListener('keydown', (e) => {
    if (!e.isTrusted) return; // programın kendi gönderdiği tuşlar (ör. klavyedeki "Tamam" → Enter)
    if (pend && DIRS[e.key] !== pend) flush(); // başka bir tuş: önce bekleyen hareketi uygula (ör. aşağı + OK)
    const a = document.activeElement;
    const typing = a && a.matches(TEXT) && !a.readOnly;
    if (DIRS[e.key]) {
      if (typing && (e.key === 'ArrowLeft' || e.key === 'ArrowRight')) {
        const atEdge = e.key === 'ArrowLeft' ? a.selectionStart === 0 : a.selectionEnd === (a.value || '').length;
        if (!atEdge) return;
      }
      if (a && a.matches('input[type=range]') && (e.key === 'ArrowLeft' || e.key === 'ArrowRight')) return;
      e.preventDefault(); e.stopImmediatePropagation();
      pend = DIRS[e.key]; pendN++;
      if (!praf) praf = requestAnimationFrame(flush);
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
    flush();
    const a = enterDown; enterDown = null;
    if (!a || longDone || a !== document.activeElement) return;
    e.preventDefault();
    if (a.matches('select')) { try { a.showPicker(); } catch { a.focus(); } }
    else if (a.matches('input[type=checkbox], input[type=radio]')) a.click();
    else if (a.matches(TEXT)) { if (!a.readOnly || a.dataset.tvRo) kbOpen(a); }
    else a.click();
  }, true);

  /** Kumandadaki Geri tuşu. Yapılacak bir şey yoksa false döner (uygulama çıkışı sorar). */
  T.back = () => {
    if (kb.open) { kbClose(false); return true; }
    if (pf()) return App.profile.back();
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
  // Henüz liste yokken bilgisayar TV'yi kendisi bulup PIN sormadan gönderebilir
  const syncOpen = () => { try { A && A.setOpen && A.setOpen(!(App.sources.lists || []).length); } catch {} };
  App.on('lists', syncOpen); App.on('data', syncOpen);
  const pair = () => { try { return JSON.parse(A.pairInfo()); } catch { return {}; } };
  T.pairBox = () => {
    const p = pair();
    if (!p.ip) return el('p', { class: 'muted' }, 'TV bir ağa bağlı görünmüyor. Wi-Fi veya kablo bağlantısını kontrol edin.');
    return el('div', { class: 'tv-pair' },
      el('ol', {},
        el('li', {}, 'Bilgisayardaki MimiTV\'yi açın (TV ile aynı ev ağında olmalı).'),
        el('li', {}, 'Ayarlar → Yedekleme → "📺 TV\'ye / 📱 telefona gönder" düğmesine basın. TV kendiliğinden bulunur.'),
        el('li', {}, 'TV bulunamazsa açılan pencereye şunları yazın:')),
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
      for (const [k, v] of Object.entries(j.prefs || {})) if (k.startsWith('iptv.') && !['iptv.seenVersion', 'iptv.view', 'iptv.profilePin', 'iptv.profile', 'iptv.kidsUsage', 'iptv.sleepAt'].includes(k)) localStorage.setItem(k, v);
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
      el('button', { class: 'btn', onclick: T.showPhone }, '📱 Telefondan kumanda'),
      el('button', { class: 'btn danger', onclick: () => A.exitApp() }, 'Programdan çık')),
    el('p', { class: 'muted small' }, 'Kumanda: ok tuşları ile gezinin, OK ile seçin, OK\'a basılı tutunca kanal menüsü açılır. Yayında yukarı/aşağı veya CH+/CH− kanal değiştirir, rakamlarla kanal numarası girilir, OK ile ses ve altyazı seçilir, sarı tuş uyku zamanlayıcısını ayarlar.'));

  // İlk açılış: liste yoksa bilgisayardan aktarmayı öner
  window.addEventListener('load', () => setTimeout(() => {
    syncOpen();
    if (A && !(App.sources.lists || []).length && !$('#modal').open) T.showPair();
    if (!document.activeElement || document.activeElement === document.body) start();
  }, 1500));
})();
