/* Profiller (TV): açılışta MİMİ (PIN korumalı, her şey açık) veya ÇOCUK (yalnızca seçilen çocuk kanalları).
 * Çocuk kanalları kendiliğinden önerilir; bilgisayarda veya TV'de (MİMİ'de) elle de seçilebilir. MIT Lisansı. */
'use strict';
(() => {
  const { $, el } = App;
  const TV = !!(App.tv && App.tv.on);
  const DEFAULT_PIN = '9999';
  const hash = async (s) => [...new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode('iptv-profil:' + s)))]
    .map((b) => b.toString(16).padStart(2, '0')).join('');

  /* ---------- Türkiye çocuk kanallarını bulma ---------- */
  // Adlar App.norm ile küçük harfe çevrilip Türkçe işaretlerinden arındırılmış hâlde karşılaştırılır (çocuk → cocuk).
  const TR_KIDS = /cocuk|minika|yumurcak|minimini|cizgi ?film/;
  const INTL_KIDS = /cartoon|boomerang|disney|\bnick(elodeon|toons| ?jr)?\b|baby ?tv|duck ?tv|da ?vinci|tiny ?pop|pop ?kids|jim ?jam|cbeebies|\bkids?\b|kidz|junior|toon/;
  const KIDS_GROUP = /cocuk|cizgi|\bkids?\b|children|cartoon|animasyon|cocuklar/;
  const TR = /(^|[^a-z0-9])(tr|tur|turk|turkiye|turkey|turkish|turkce)([^a-z0-9]|$)/;
  const FOREIGN = /^\W*(uk|us|usa|de|ger|fr|ar|arab|nl|it|es|pl|ru|ro|gr|al|bg|rs|hr|ba|mk|pt|br|in|pk|se|no|dk|fi|be|ch|at|hu|cz|sk|ir|az|kur|ku|ex-?yu|latino|mx|ca|au|ie|il|ae|sa|afr|nordic|balkan)\b\s*[:|\]\-)]/;
  const ADULT = /(\+18|18\+|xxx|adult|yetiskin|porn|erotic)/;

  function isKids(c) {
    const n = App.norm(c.name), g = App.norm(c.group);
    if (ADULT.test(n) || ADULT.test(g)) return false;
    if (FOREIGN.test(n) || (FOREIGN.test(g) && !TR.test(n))) return false;
    const tr = TR.test(n) || TR.test(g);
    if (TR_KIDS.test(n)) return true; // TRT Çocuk, Minika, Planet Çocuk, Yumurcak…
    if (INTL_KIDS.test(n) && tr) return true; // TR Cartoon Network, TR Disney Junior…
    return KIDS_GROUP.test(g) && (tr || TR_KIDS.test(g)); // "TR | ÇOCUK" gibi kategoriler
  }

  // Film ve dizi kategorileri (ör. "Çocuk Filmleri", "Animasyon", "Çizgi Diziler", "Disney")
  const VOD_KIDS = /cocuk|cizgi|animasyon|animation|animated|\bkids?\b|children|cartoon|disney|pixar|dreamworks|masal/;
  const vodKids = (g) => { const n = App.norm(g); return !!n && VOD_KIDS.test(n) && !ADULT.test(n) && !FOREIGN.test(n) && !/anime\b/.test(n); };
  const vodData = (kind) => (kind === 'movie' ? App.sources.data.movies : App.sources.data.series) || [];
  const vodCache = {};

  let cache = null;
  const P = (App.profile = {
    kids: TV, // TV'de profil seçilene kadar güvenli tarafta kal
    current: null,
    /** Kendiliğinden önerilen çocuk kanalları. */
    suggested() { return App.sources.data.live.filter(isKids); },
    /** Çocuk profilinde görünen kanallar (elle seçilmişse onlar, yoksa öneriler). */
    list() {
      const live = App.sources.data.live, v = App.prefs.v;
      if (cache && cache.live === live && cache.v === v) return cache.items;
      const keys = App.prefs.get('kidsChannels', null);
      let items;
      if (Array.isArray(keys)) { const s = new Set(keys); items = live.filter((c) => s.has(App.favs.key(c))); }
      else items = live.filter(isKids);
      cache = { live, v, items };
      return items;
    },
    get manual() { return Array.isArray(App.prefs.get('kidsChannels', null)); },

    /** Listedeki tüm film/dizi kategorileri ve önerilen çocuk kategorileri. */
    vodAllGroups(kind) { return [...new Set(vodData(kind).map((x) => x.group || ''))].filter(Boolean).sort((a, b) => a.localeCompare(b, 'tr')); },
    vodSuggested(kind) { return this.vodAllGroups(kind).filter(vodKids); },
    /** Çocuk profilinde açık olan kategoriler (elle seçilmişse onlar, yoksa öneriler). */
    vodGroups(kind) {
      const d = vodData(kind), v = App.prefs.v, c = vodCache[kind];
      if (c && c.d === d && c.v === v) return c.set;
      const saved = (App.prefs.get('kidsVod', null) || {})[kind];
      const set = new Set(Array.isArray(saved) ? saved : this.vodSuggested(kind));
      vodCache[kind] = { d, v, set, items: null };
      return set;
    },
    vodItems(kind) {
      const set = this.vodGroups(kind), c = vodCache[kind];
      if (!c.items) c.items = vodData(kind).filter((x) => set.has(x.group));
      return c.items;
    },
    vodManual(kind) { return Array.isArray((App.prefs.get('kidsVod', null) || {})[kind]); },
    /** "İzlemeye devam et"teki bir öğe çocuk profilinde hâlâ açık mı? */
    vodAllowedCont(c) { return this.vodGroups(c.kind === 'movie' ? 'movie' : 'series').has(c.group); },
  });

  /* ---------- Çocuk film / dizi kategorilerini seçme ---------- */
  P.pickVod = (kind) => {
    const word = kind === 'movie' ? 'film' : 'dizi';
    const groups = P.vodAllGroups(kind);
    if (!groups.length) return App.toast(`Etkin listede ${word} yok.`);
    const sel = new Set(P.vodGroups(kind));
    const counts = new Map(); for (const x of vodData(kind)) counts.set(x.group, (counts.get(x.group) || 0) + 1);
    const sug = new Set(P.vodSuggested(kind));
    const q = el('input', { type: 'search', placeholder: '🔎 Kategori ara (ör. çocuk, animasyon, çizgi)', style: 'flex:1;min-width:180px' });
    const count = el('b', {}), box = el('div', { class: 'kc-list' });
    const draw = () => {
      count.textContent = `${sel.size} kategori seçili`;
      const s = App.norm(q.value);
      const list = groups.filter((g) => !s || App.norm(g).includes(s)).sort((a, b) => (sel.has(b) - sel.has(a)) || (sug.has(b) - sug.has(a)));
      box.replaceChildren(...list.map((g) => {
        const cb = el('input', { type: 'checkbox', checked: sel.has(g) });
        cb.onchange = () => { cb.checked ? sel.add(g) : sel.delete(g); count.textContent = `${sel.size} kategori seçili`; };
        return el('label', { class: 'kc-row' }, cb, el('div', { class: 'row-text' }, el('b', {}, (sug.has(g) ? '★ ' : '') + g), el('small', {}, `${counts.get(g) || 0} ${word}`)));
      }), !list.length && el('p', { class: 'muted small' }, 'Kategori bulunamadı.'));
    };
    q.addEventListener('input', App.debounce(draw, 200));
    App.modal.open(el('h2', {}, kind === 'movie' ? '🎬 Çocuk profilindeki film kategorileri' : '🎞️ Çocuk profilindeki dizi kategorileri'),
      el('p', { class: 'small' }, `Çocuk profilinde yalnızca işaretli kategorilerdeki ${word}ler görünür. ★ işaretliler çocuk kategorisi olarak önerilenlerdir.`),
      el('div', { class: 'm-actions' }, count,
        el('button', { class: 'btn', onclick: () => { for (const g of sug) sel.add(g); draw(); } }, '★ Önerilenleri ekle'),
        el('button', { class: 'btn', onclick: () => { sel.clear(); draw(); } }, 'Hepsini kaldır')),
      el('div', { class: 'm-actions' }, q), box,
      el('div', { class: 'm-actions' },
        el('button', { class: 'btn primary', onclick: () => {
          const all = { ...(App.prefs.get('kidsVod', null) || {}) }; all[kind] = [...sel];
          App.prefs.set('kidsVod', all); App.modal.close(); App.emit('profile');
          App.toast(`Çocuk profili: ${sel.size} ${word} kategorisi kaydedildi.` + (TV ? '' : ' TV\'ye aktarmak için Yedekleme → 📺 TV\'ye gönder.'));
        } }, 'Kaydet'),
        el('button', { class: 'btn', onclick: () => App.modal.close() }, 'Vazgeç')));
    draw();
  };

  /* ---------- Kanal seçme penceresi (bilgisayarda ve TV'de MİMİ profilinde) ---------- */
  P.pick = () => {
    const all = App.sources.data.live;
    if (!all.length) return App.toast('Önce bir çalma listesi ekleyin.');
    const key = (c) => App.favs.key(c);
    const sel = new Set(P.list().map(key));
    const SELECTED = '✔ Seçilenler', SUGGEST = '★ Önerilenler', ALL = 'Tüm kanallar';
    const groups = [...new Set(all.map((c) => c.group || ''))].filter(Boolean).sort((a, b) => a.localeCompare(b, 'tr'));
    const gsel = el('select', {}, ...[SELECTED, SUGGEST, ALL, ...groups].map((g) => new Option(g, g)));
    const q = el('input', { type: 'search', placeholder: '🔎 Kanal ara (ör. TRT Çocuk, Minika, Cartoon)', style: 'flex:1;min-width:180px' });
    const count = el('b', {});
    const box = el('div', { class: 'kc-list' });
    const MAX = 150;
    const draw = () => {
      count.textContent = `${sel.size} kanal seçili`;
      const g = gsel.value, s = App.norm(q.value);
      let src = g === SELECTED ? all.filter((c) => sel.has(key(c))) : g === SUGGEST ? P.suggested() : g === ALL ? all : all.filter((c) => c.group === g);
      if (s) src = src.filter((c) => App.norm(c.name).includes(s));
      const rows = src.slice(0, MAX).map((c) => {
        const k = key(c);
        const cb = el('input', { type: 'checkbox', checked: sel.has(k) });
        cb.onchange = () => { cb.checked ? sel.add(k) : sel.delete(k); count.textContent = `${sel.size} kanal seçili`; };
        return el('label', { class: 'kc-row' }, cb, App.logo(c.logo, c.name), el('div', { class: 'row-text' }, el('b', {}, c.name), el('small', {}, c.group || '')));
      });
      if (!src.length) rows.push(el('p', { class: 'muted small' }, g === SELECTED ? 'Henüz kanal seçilmedi. Üstten "Önerilenler"i ya da bir kategoriyi seçin.' : 'Kanal bulunamadı.'));
      if (src.length > MAX) rows.push(el('p', { class: 'muted small' }, `İlk ${MAX} kanal gösteriliyor (toplam ${src.length}). Aramayla daraltın.`));
      box.replaceChildren(...rows);
    };
    gsel.onchange = draw;
    q.addEventListener('input', App.debounce(draw, 200));
    App.modal.open(el('h2', {}, '🧸 Çocuk profilindeki kanallar'),
      el('p', { class: 'small' }, 'Çocuk profilinde yalnızca burada işaretli kanallar görünür. "Önerilenler", listenizde Türkiye çocuk kanalı olarak bulunanlardır.'),
      el('div', { class: 'm-actions' }, count,
        el('button', { class: 'btn', onclick: () => { for (const c of P.suggested()) sel.add(key(c)); draw(); } }, '★ Önerilenlerin hepsini ekle'),
        el('button', { class: 'btn', onclick: () => { sel.clear(); draw(); } }, 'Hepsini kaldır')),
      el('div', { class: 'm-actions' }, gsel, q),
      box,
      el('div', { class: 'm-actions' },
        el('button', { class: 'btn primary', onclick: () => {
          App.prefs.set('kidsChannels', [...sel]);
          App.modal.close(); App.emit('profile');
          App.toast(TV ? `Çocuk profili: ${sel.size} kanal kaydedildi.` : `Çocuk profili: ${sel.size} kanal kaydedildi. TV'ye aktarmak için Yedekleme → 📺 TV'ye gönder.`);
        } }, 'Kaydet'),
        el('button', { class: 'btn', onclick: () => App.modal.close() }, 'Vazgeç')));
    if (!sel.size) gsel.value = SUGGEST;
    draw();
  };

  /* ---------- Çocuk ekran süresi: günlük süre ve yatma saati ---------- */
  const hm = (t) => { const [h, m] = String(t || '').split(':').map(Number); return (h || 0) * 60 + (m || 0); };
  const today = () => new Date().toLocaleDateString('sv'); // YYYY-AA-GG
  const KT = (P.time = {
    limits() { return { daily: 0, bed: '', wake: '07:00', ...App.prefs.get('kidsLimit', {}) }; },
    usage() { const u = App.prefs.get('kidsUsage', {}); return u.day === today() ? u : { day: today(), sec: 0, extra: u.extra || 0 }; },
    add(sec) { if (!(sec > 0)) return; const u = this.usage(); u.sec = Math.round(u.sec + sec); App.prefs.set('kidsUsage', u); },
    extend(min) { const u = this.usage(); u.extra = Date.now() + min * 60e3; App.prefs.set('kidsUsage', u); },
    inBed(d = new Date()) {
      const L = this.limits(); if (!L.bed) return false;
      const m = d.getHours() * 60 + d.getMinutes(), b = hm(L.bed), w = hm(L.wake);
      return b > w ? m >= b || m < w : m >= b && m < w;
    },
    /** Şu an kilitli mi? 'bed' (yatma saati), 'daily' (günlük süre doldu) veya null. */
    reason(now = Date.now()) {
      const L = this.limits(), u = this.usage();
      if (now < (u.extra || 0)) return null;
      if (this.inBed(new Date(now))) return 'bed';
      if (L.daily > 0 && u.sec >= L.daily * 60) return 'daily';
      return null;
    },
    /** Kalan saniye (sınır yoksa Infinity). */
    left(now = Date.now()) {
      const L = this.limits(), u = this.usage();
      if (this.reason(now)) return 0;
      const c = [];
      if (L.daily > 0) c.push(L.daily * 60 - u.sec);
      if (L.bed) {
        const d = new Date(now); d.setHours(0, 0, 0, 0);
        let b = d.getTime() + hm(L.bed) * 60e3; if (b <= now) b += 864e5;
        c.push((b - now) / 1000);
      }
      if (!c.length) return Infinity;
      return Math.max(Math.min(...c), ((u.extra || 0) - now) / 1000, 0);
    },
  });
  const limitPanel = () => {
    const L = KT.limits();
    const save = (k, v) => { App.prefs.set('kidsLimit', { ...KT.limits(), [k]: v }); };
    const sel = (k, opts) => { const s = el('select', {}, ...opts.map(([v, n]) => new Option(n, v))); s.value = String(L[k]); s.onchange = () => save(k, k === 'daily' ? +s.value : s.value); return s; };
    const times = (a, b) => { const o = []; for (let m = a; m <= b; m += 30) o.push(`${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`); return o; };
    const used = Math.round(KT.usage().sec / 60);
    return [el('h3', {}, '⏰ Çocuk ekran süresi'),
      el('div', { class: 'form' },
        el('label', {}, 'Günlük izleme süresi', sel('daily', [[0, 'Sınırsız'], [30, '30 dakika'], [45, '45 dakika'], [60, '1 saat'], [90, '1,5 saat'], [120, '2 saat'], [180, '3 saat'], [240, '4 saat']])),
        el('label', {}, 'Yatma saati', sel('bed', [['', 'Yok'], ...times(18 * 60, 23 * 60).map((t) => [t, t])])),
        el('label', {}, 'Kalkış saati', sel('wake', times(5 * 60, 10 * 60).map((t) => [t, t])))),
      el('p', { class: 'muted small' }, 'Süre dolunca veya yatma saatinde çocuk profilinde yayın kapanır ve sevimli bir "Bugünlük bu kadar" ekranı çıkar. MİMİ PIN\'iyle 30 dakika ek süre verilebilir.' +
        (TV ? ` Bugün izlenen: ${used} dakika.` : ''))];
  };

  /** Ayarlar sayfasındaki bölüm. */
  P.panel = () => {
    const n = P.list().length;
    return el('div', { class: 'panel' }, el('h2', {}, '👤 Profiller (TV)'),
      el('p', { class: 'small' }, 'TV uygulaması açılırken iki profil sorar: MİMİ (PIN ile korunur, her şey açık) ve ÇOCUK (yalnızca seçilen çocuk kanalları, filmleri ve dizileri).'),
      el('div', { class: 'line' },
        el('div', { class: 'row-text' }, el('b', {}, `🧸 Çocuk kanalları: ${n}`),
          el('small', {}, P.manual ? 'Elle seçildi.' : 'Listenizdeki Türkiye çocuk kanalları kendiliğinden seçildi.')),
        el('button', { class: 'btn primary', onclick: P.pick }, 'Kanalları seç')),
      ...['movie', 'series'].map((k) => el('div', { class: 'line' },
        el('div', { class: 'row-text' }, el('b', {}, `${k === 'movie' ? '🎬 Çocuk film' : '🎞️ Çocuk dizi'} kategorileri: ${P.vodGroups(k).size} (${P.vodItems(k).length} ${k === 'movie' ? 'film' : 'dizi'})`),
          el('small', {}, P.vodManual(k) ? 'Elle seçildi.' : 'Çocuk, animasyon, çizgi film gibi kategoriler kendiliğinden seçildi.')),
        el('button', { class: 'btn', onclick: () => P.pickVod(k) }, 'Kategorileri seç'))),
      ...limitPanel(),
      TV && el('div', { class: 'm-actions' },
        el('button', { class: 'btn', onclick: () => P.show('verify') }, '🔑 MİMİ PIN\'ini değiştir'),
        el('button', { class: 'btn', onclick: () => P.show('pick') }, '👤 Profil değiştir')),
      !TV && el('p', { class: 'muted small' }, 'Seçimden sonra Yedekleme → 📺 TV\'ye gönder ile TV\'ye aktarın. TV\'deki MİMİ PIN\'i değişmez.'));
  };

  if (!TV) return;

  /* ---------- TV: profil seçme ekranı ve PIN ---------- */
  document.documentElement.classList.add('kids');
  const ov = el('div', { id: 'profiles', class: 'pf' });
  document.body.append(ov);

  let mode = 'pick', buf = '', first = '', msg = '', note = '', fails = 0, waitUntil = 0, math = null, after = null;
  let pendingUpdate = null;

  const newMath = () => {
    const r = (a, b) => a + Math.floor(Math.random() * (b - a + 1));
    const a = r(23, 97), b = r(123, 987), c = r(101, 999);
    math = { q: `${a} × ${b} − ${c}`, a: String(a * b - c) };
  };
  const pinOk = async (p) => {
    const h = App.prefs.get('profilePin', '');
    return h ? (await hash(p)) === h : p === DEFAULT_PIN;
  };
  const isDefault = () => !App.prefs.get('profilePin', '');

  const TITLES = {
    enter: ['🔒 MİMİ', 'PIN\'i girin'],
    verify: ['🔑 PIN değiştir', 'Önce şu anki PIN\'i girin'],
    new: ['🔑 Yeni PIN', '4 haneli yeni bir PIN girin'],
    confirm: ['🔑 Yeni PIN', 'Yeni PIN\'i tekrar girin'],
    math: ['🧮 PIN\'i unuttum', 'Yeni PIN belirlemek için bu işlemi çözün'],
    extend: ['⏰ Ek süre', '30 dakika daha için MİMİ PIN\'ini girin'],
  };

  function render() {
    const prev = document.activeElement && ov.contains(document.activeElement) ? document.activeElement.dataset.k || document.activeElement.dataset.p : null;
    if (mode === 'pick') {
      const tile = (p, icon, name, sub) => el('button', { class: 'pf-tile', 'data-p': p }, el('span', { class: 'pf-ico' }, icon), el('b', {}, name), el('small', {}, sub));
      ov.replaceChildren(el('div', { class: 'pf-box' },
        el('h1', {}, 'Kim izliyor?'),
        el('div', { class: 'pf-tiles' },
          tile('mimi', '👨‍👩‍👧', 'MİMİ', '🔒 PIN ile'),
          tile('kids', '🧸', 'ÇOCUK', 'Çizgi film ve çocuk kanalları'))));
    } else if (mode === 'limit') {
      const bed = KT.reason() === 'bed';
      ov.replaceChildren(el('div', { class: 'pf-box pf-limit' },
        el('img', { class: 'pf-cat', src: 'css/mimi.svg', alt: '' }),
        el('h1', {}, bed ? '🌙 Uyku vakti!' : '⏰ Bugünlük bu kadar!'),
        el('p', { class: 'pf-sub' }, bed ? `İyi geceler 😺 Sabah ${KT.limits().wake}'den sonra yine görüşürüz.` : 'Bugünkü izleme süren doldu. Yarın yine görüşürüz 😺'),
        el('div', { class: 'pf-links' },
          el('button', { 'data-k': 'extend' }, '⏰ 30 dakika daha (MİMİ PIN)'),
          el('button', { 'data-k': 'switch' }, '👤 Profil değiştir'))));
    } else {
      const [t, sub] = TITLES[mode];
      const len = mode === 'math' ? 0 : 4;
      const dots = mode === 'math'
        ? el('div', { class: 'pf-ans' }, buf || ' ')
        : el('div', { class: 'pf-dots' }, ...[0, 1, 2, 3].map((i) => el('i', { class: i < buf.length ? 'on' : '' })));
      const keys = ['1', '2', '3', '4', '5', '6', '7', '8', '9', '⌫', '0', '✓'];
      ov.replaceChildren(el('div', { class: 'pf-box' },
        el('h1', {}, t), el('p', { class: 'pf-sub' }, sub),
        note && el('p', { class: 'pf-note' }, note),
        mode === 'math' && el('div', { class: 'pf-math' }, math.q + ' = ?'),
        dots,
        el('p', { class: 'pf-msg' }, msg),
        el('div', { class: 'pf-pad' }, ...keys.map((k) => el('button', { 'data-k': k, class: k === '✓' && (len ? buf.length < len : !buf) ? 'dim' : '' }, k))),
        el('div', { class: 'pf-links' },
          mode === 'enter' && el('button', { 'data-k': 'forgot' }, 'PIN\'imi unuttum'),
          el('button', { 'data-k': 'back' }, after || mode === 'extend' ? 'Vazgeç' : '‹ Profillere dön'))));
    }
    const want = (prev && ov.querySelector(`[data-k="${prev}"], [data-p="${prev}"]`))
      || (mode === 'pick' ? ov.querySelector(`[data-p="${App.prefs.get('profile', 'kids')}"]`) : mode === 'limit' ? ov.querySelector('[data-k="switch"]') : ov.querySelector('[data-k="5"]'));
    if (want) want.focus({ preventScroll: true });
  }

  const go = (m, m2 = '') => { mode = m; buf = ''; msg = m2; if (m !== 'new' && m !== 'confirm') note = ''; render(); };

  async function submit() {
    if (Date.now() < waitUntil) { msg = `Çok fazla yanlış deneme. ${Math.ceil((waitUntil - Date.now()) / 1000)} sn bekleyin.`; buf = ''; return render(); }
    const v = buf; buf = '';
    if (mode === 'extend') {
      if (await pinOk(v)) { fails = 0; KT.extend(30); App.toast('⏰ 30 dakika ek süre verildi.'); return close(); }
      if (++fails >= 5) { fails = 0; waitUntil = Date.now() + 30e3; return go(mode, 'Çok fazla yanlış deneme. 30 sn bekleyin.'); }
      return go(mode, 'PIN yanlış, tekrar deneyin.');
    }
    if (mode === 'enter' || mode === 'verify') {
      if (await pinOk(v)) {
        fails = 0;
        if (mode === 'enter' && !isDefault()) return enter('mimi');
        note = mode === 'enter' ? 'İlk giriş: güvenliğiniz için 9999 yerine kendi PIN\'inizi belirleyin.' : '';
        return go('new');
      }
      if (++fails >= 5) { fails = 0; waitUntil = Date.now() + 30e3; return go(mode, 'Çok fazla yanlış deneme. 30 sn bekleyin.'); }
      return go(mode, 'PIN yanlış, tekrar deneyin.');
    }
    if (mode === 'math') {
      if (v === math.a) { note = 'Doğru! Şimdi yeni PIN\'inizi belirleyin.'; return go('new'); }
      newMath();
      return go('math', 'Yanlış cevap. Yeni bir işlem geldi.');
    }
    if (mode === 'new') {
      if (v === DEFAULT_PIN) return go('new', '9999 dışında bir PIN seçin.');
      first = v; return go('confirm');
    }
    if (mode === 'confirm') {
      if (v !== first) return go('new', 'İki PIN aynı değil. Baştan girin.');
      App.prefs.set('profilePin', await hash(v));
      note = ''; App.toast('Yeni PIN kaydedildi.');
      return enter('mimi');
    }
  }

  function press(k) {
    if (mode === 'pick') return;
    if (mode === 'limit') { if (k === 'extend') { fails = 0; go('extend'); } else if (k === 'switch' || k === 'back') go('pick'); return; }
    const len = mode === 'math' ? 6 : 4;
    if (k === 'back') { if (mode === 'extend') return go('limit'); if (after) return close(); return go('pick'); }
    if (k === 'forgot') { newMath(); return go('math'); }
    if (k === '⌫') { buf = buf.slice(0, -1); msg = ''; return render(); }
    if (k === '✓') { if (mode === 'math' ? buf : buf.length === 4) submit(); return; }
    if (/^\d$/.test(k) && buf.length < len) {
      buf += k; msg = '';
      if (mode !== 'math' && buf.length === 4) { render(); return setTimeout(submit, 120); }
      render();
    }
  }

  function close() {
    ov.hidden = true; after = null;
    setTimeout(() => App.tv.start && App.tv.start(), 30);
  }
  function apply() {
    document.documentElement.classList.toggle('kids', P.kids);
    if (P.kids && !KIDS_VIEWS.includes(App.view.current)) App.view.show('live');
    App.emit('profile');
  }
  function enter(p) {
    P.current = p; P.kids = p === 'kids';
    App.prefs.set('profile', p);
    apply(); close();
    if (!P.kids && pendingUpdate) { const u = pendingUpdate; pendingUpdate = null; setTimeout(() => upd(u), 800); }
    if (P.kids && !P.list().length && App.sources.data.live.length)
      App.toast('Çocuk profilinde henüz kanal yok. MİMİ profilinde Ayarlar → Profiller → Kanalları seç.', { timeout: 10000 });
    if (P.kids) { warned5 = false; checkLimit(); }
  }

  /* ---------- TV: çocuk ekran süresinin sayılması ---------- */
  let warned5 = false, lastTick = Date.now();
  /** Süre dolduysa "Bugünlük bu kadar" ekranını açar. */
  function checkLimit() {
    if (!P.kids || !ov.hidden || !KT.reason()) return false;
    if (App.modal) App.modal.close();
    if (App.tv.kbIsOpen && App.tv.kbIsOpen()) App.tv.back();
    const ctx = document.querySelector('.ctx:not([hidden])'); if (ctx) ctx.hidden = true;
    after = null; ov.hidden = false; go('limit');
    return true;
  }
  // Çocuk profilinde program önündeyken geçen süre sayılır (oynatıcıdaki süreyi oynatıcı bildirir)
  setInterval(() => {
    const now = Date.now(), d = (now - lastTick) / 1000; lastTick = now;
    if (!P.kids || !ov.hidden || App.tv.nativeOpen || document.visibilityState !== 'visible') return;
    KT.add(Math.min(d, 30));
    const left = KT.left();
    if (left <= 300 && left > 0 && !warned5) { warned5 = true; App.toast(`⏳ ${Math.ceil(left / 60)} dakika sonra izleme süresi doluyor.`, { timeout: 15000 }); }
    checkLimit();
  }, 15000);
  App.tv.addPlayExtra(() => {
    if (!P.kids) return {};
    const left = KT.left();
    return Number.isFinite(left) ? { stopAt: Date.now() + Math.round(left * 1000), stopMsg: KT.inBed(new Date(Date.now() + left * 1000 + 1000)) ? '🌙 Uyku vakti yaklaştı: 1 dakika sonra yayın kapanacak' : '⏳ İzleme süresi 1 dakika sonra doluyor' } : {};
  });
  App.on('native-done', (r) => {
    if (!P.kids) return;
    KT.add(Math.min(+r.played || 0, 12 * 3600));
    lastTick = Date.now();
    checkLimit();
  });

  /** Profil ekranını açar. m: 'pick' (profil seç) veya 'verify' (MİMİ'deyken PIN değiştir). */
  P.show = (m = 'pick') => {
    if (App.modal) App.modal.close();
    const ctx = document.querySelector('.ctx:not([hidden])'); if (ctx) ctx.hidden = true;
    after = m === 'verify' ? 'settings' : null;
    note = ''; ov.hidden = false; go(m);
  };
  P.open = () => !ov.hidden;
  /** Kumandadaki Geri tuşu profil ekranındayken. false: uygulamadan çıkış sorulsun. */
  P.back = () => {
    if (mode === 'pick' || mode === 'limit') return false;
    press('back'); return true;
  };
  // Program uzun süre arka planda kaldıktan sonra MİMİ'den çıkılır (Android tarafı çağırır)
  App.tv.relock = () => { if (P.current === 'mimi' && ov.hidden) { P.kids = true; P.current = null; apply(); P.show('pick'); } };

  ov.addEventListener('click', (e) => {
    const t = e.target.closest('button'); if (!t) return;
    if (t.dataset.p === 'kids') return enter('kids');
    if (t.dataset.p === 'mimi') { fails = 0; return go('enter'); }
    if (t.dataset.k) press(t.dataset.k);
  });
  // Kumandanın rakam tuşları PIN'e yazılır (arkadaki kanal listesine gitmez)
  window.addEventListener('keydown', (e) => {
    if (ov.hidden) return;
    if (/^\d$/.test(e.key)) { e.preventDefault(); e.stopImmediatePropagation(); press(e.key); }
    else if (e.key === 'Backspace' || e.key === 'Delete') { e.preventDefault(); e.stopImmediatePropagation(); press('⌫'); }
    else if (!/^Arrow|^Enter$/.test(e.key)) e.stopImmediatePropagation();
  }, true);

  /* ---------- Çocuk profilinde kısıtlamalar ---------- */
  // Başka sayfalara (filmler, ayarlar…) geçilmez
  const show = App.view.show;
  const KIDS_VIEWS = ['live', 'movies', 'series'];
  App.view.show = function (name) { return show.call(this, P.kids && !KIDS_VIEWS.includes(name) ? 'live' : name); };
  // Basılı tutunca / sağ tıkla açılan kanal menüsü yok
  window.addEventListener('contextmenu', (e) => { if (P.kids || !ov.hidden) { e.preventDefault(); e.stopImmediatePropagation(); } }, true);
  // Program kutusuna basınca hatırlatıcı/arşiv yerine kanal açılır
  $('#liveList').addEventListener('click', (e) => {
    if (!P.kids || !e.target.closest('.lt-prog, .lt-ch button')) return;
    e.stopImmediatePropagation();
    const row = e.target.closest('.lt-row'), c = row && App.live.items[+row.dataset.i];
    if (c) App.player.play(c);
  }, true);
  // Güncelleme bildirimi çocuk profilinde gösterilmez, MİMİ'ye girilince gösterilir
  const upd = App.tv.onUpdate;
  App.tv.onUpdate = (u) => { if (P.kids && u.status === 'available') { pendingUpdate = u; return; } upd(u); };

  // Kenar menüsünde profil değiştirme düğmesi (data-view yok: app.js'in sayfa geçişi bağlamaz)
  {
    const b = el('button', { id: 'railProfile', title: 'Profil değiştir' }, el('span', {}, '👤'), 'Profil');
    b.addEventListener('click', () => P.show('pick'));
    const s = document.querySelector('.rail [data-view=settings]');
    s ? s.after(b) : $('#rail').append(b);
    // Çocuk profilinde kendi rengini seçmek için (MİMİ'de tema Ayarlar'dan seçilir)
    const t = el('button', { id: 'railTheme', title: 'Renkler' }, el('span', {}, '🎨'), 'Renkler');
    t.addEventListener('click', () => App.themes.picker());
    b.before(t);
  }

  App.on('profile', () => { if (!App.live) return; $('#liveSearch').value = ''; App.live.refreshGroups(); App.live.filter(); App.live.syncRail(); App.live.drawInfo(); });

  // Hiç liste yoksa (ilk kurulum) profil sorulmaz: bilgisayardan aktarma ekranı açılır
  render();
  App.db.get('kv', 'lists').then((l) => {
    if (l && l.length) return;
    P.kids = false; P.current = 'mimi'; ov.hidden = true;
    document.documentElement.classList.remove('kids');
  }).catch(() => {});
})();
