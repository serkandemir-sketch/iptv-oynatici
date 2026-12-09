/* IPTV Oynatıcı — temel yardımcılar. MIT Lisansı. */
'use strict';
const App = (window.App = {});

/* ---------- DOM ---------- */
App.$ = (sel, root = document) => root.querySelector(sel);
App.el = (tag, props = {}, ...kids) => {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(props || {})) {
    if (v == null || v === false) continue;
    if (k === 'class') e.className = v;
    else if (k === 'style') e.style.cssText = v;
    else if (k.startsWith('on')) e.addEventListener(k.slice(2), v);
    else if (k in e && k !== 'list') e[k] = v;
    else e.setAttribute(k, v);
  }
  for (const k of kids.flat()) if (k != null && k !== false) e.append(k.nodeType ? k : String(k));
  return e;
};
App.logo = (src, name, cls = 'logo') => {
  const ph = App.el('div', { class: cls }, (name || '?').replace(/[^\p{L}\p{N}]/gu, '').slice(0, 2).toUpperCase());
  if (!src) return ph;
  const img = App.el('img', { class: cls, src, alt: '', loading: 'lazy', decoding: 'async', referrerPolicy: 'no-referrer' });
  img.onerror = () => img.replaceWith(ph);
  return img;
};

/* ---------- Biçimlendirme ---------- */
// Biçimleyiciler bir kez kurulur: rehberde yüzlerce saat yazılırken her seferinde kurmak yavaş TV'lerde çok zaman alır
const fmtT = new Intl.DateTimeFormat('tr-TR', { hour: '2-digit', minute: '2-digit' });
const fmtD = new Intl.DateTimeFormat('tr-TR', { weekday: 'short', day: 'numeric', month: 'short' });
App.fmtTime = (t) => { const d = new Date(t); return isNaN(d) ? String(d) : fmtT.format(d); };
App.fmtDay = (t) => { const d = new Date(t); return isNaN(d) ? String(d) : fmtD.format(d); };
App.fmtSize = (b) => {
  if (!b) return '0 B';
  const u = ['B', 'KB', 'MB', 'GB', 'TB']; const i = Math.min(4, Math.floor(Math.log(b) / Math.log(1024)));
  return (b / 1024 ** i).toFixed(i > 1 ? 1 : 0) + ' ' + u[i];
};
App.fmtDur = (s) => {
  s = Math.max(0, Math.round(s)); const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), x = s % 60;
  return (h ? h + ':' + String(m).padStart(2, '0') : m) + ':' + String(x).padStart(2, '0');
};
App.norm = (s) => (s || '').toLocaleLowerCase('tr').normalize('NFD').replace(/[̀-ͯ]/g, '')
  .replace(/\b(hd|fhd|uhd|4k|sd|hevc|h265|tr|turk)\b/g, '').replace(/[^a-z0-9]/g, '');
App.uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
App.debounce = (fn, ms = 200) => { let t; return (...a) => { clearTimeout(t); t = setTimeout(() => fn(...a), ms); }; };

/* ---------- Küçük ayarlar (localStorage) ---------- */
App.prefs = {
  v: 0, // her kayıtta artar: sık okunan ayarlardan türetilen değerler bununla önbelleğe alınır
  get(k, d) { try { const v = JSON.parse(localStorage.getItem('iptv.' + k)); return v ?? d; } catch { return d; } },
  set(k, v) { localStorage.setItem('iptv.' + k, JSON.stringify(v)); this.v++; },
};
/** Ayarlardan türetilen bir değeri, ayarlar değişene kadar saklar (binlerce kanal süzülürken tekrar tekrar okumamak için). */
App.prefs.memo = (make) => { let v = -1, val; return () => { if (v !== App.prefs.v) { v = App.prefs.v; val = make(); } return val; }; };

/* ---------- Büyük veriler (IndexedDB) ---------- */
App.db = (() => {
  let dbp;
  const open = () => (dbp ||= new Promise((res, rej) => {
    const r = indexedDB.open('iptv-player', 1);
    r.onupgradeneeded = () => {
      r.result.createObjectStore('kv');
      r.result.createObjectStore('files', { keyPath: 'id' });
    };
    r.onsuccess = () => res(r.result);
    r.onerror = () => rej(r.error);
  }));
  const tx = async (store, mode, fn) => {
    const db = await open();
    return new Promise((res, rej) => {
      const t = db.transaction(store, mode); const s = t.objectStore(store);
      const req = fn(s);
      t.oncomplete = () => res(req && req.result);
      t.onerror = () => rej(t.error); t.onabort = () => rej(t.error);
    });
  };
  return {
    get: (store, key) => tx(store, 'readonly', (s) => s.get(key)),
    put: (store, val, key) => tx(store, 'readwrite', (s) => (key === undefined ? s.put(val) : s.put(val, key))),
    del: (store, key) => tx(store, 'readwrite', (s) => s.delete(key)),
    all: (store) => tx(store, 'readonly', (s) => s.getAll()),
  };
})();

/* ---------- Olay yolu ---------- */
App.bus = new EventTarget();
App.on = (name, fn) => App.bus.addEventListener(name, (e) => fn(e.detail));
App.emit = (name, detail) => App.bus.dispatchEvent(new CustomEvent(name, { detail }));

/* ---------- Ağ / vekil sunucu ---------- */
App.net = {
  hasServer: false, ffmpeg: false,
  get useProxy() { return this.hasServer && App.prefs.get('proxy', true); },
  wrap(url) {
    if (!this.useProxy || !/^https?:\/\//i.test(url)) return url;
    const ua = App.prefs.get('userAgent', '');
    return 'proxy?url=' + encodeURIComponent(url) + (ua ? '&ua=' + encodeURIComponent(ua) : '');
  },
  async detect() {
    if (location.protocol === 'file:') return;
    try {
      const r = await fetch('api/ping', { cache: 'no-store' });
      const j = r.ok ? await r.json() : {};
      this.hasServer = j.proxy === true;
      this.ffmpeg = j.ffmpeg === true;
    } catch { this.hasServer = false; }
  },
  async fetch(url, opts) {
    try {
      const r = await fetch(this.wrap(url), opts);
      if (!r.ok) throw new Error('Sunucu yanıtı: HTTP ' + r.status);
      return r;
    } catch (e) {
      if (e.name === 'AbortError') throw e;
      if (e instanceof TypeError) {
        throw new Error(this.useProxy ? 'Sunucuya ulaşılamadı.'
          : 'Erişim engellendi (CORS). Programı "node server.js" ile başlatırsanız bu sorun çözülür.');
      }
      throw e;
    }
  },
  async json(url) { return (await this.fetch(url)).json(); },
};

/* ---------- Bildirim kutucukları ---------- */
App.toast = (msg, { action, onAction, timeout = 6000 } = {}) => {
  const close = () => t.remove();
  const t = App.el('div', { class: 'toast' }, App.el('div', {}, msg),
    action && App.el('button', { class: 'btn primary', onclick: () => { close(); onAction(); } }, action),
    App.el('button', { class: 'icon', onclick: close, title: 'Kapat' }, '✕'));
  App.$('#toasts').append(t);
  if (timeout) setTimeout(close, timeout);
  return close;
};

/* ---------- Açılır pencere ---------- */
App.modal = {
  open(...content) {
    const body = App.$('#modalBody');
    body.replaceChildren(App.el('button', { class: 'icon m-close', onclick: () => App.modal.close() }, '✕'), ...content.flat().filter((c) => c != null && c !== false && c !== ''));
    const d = App.$('#modal'); if (!d.open) d.showModal();
    return body;
  },
  close() { const d = App.$('#modal'); if (d.open) d.close(); },
};
App.$('#modal').addEventListener('click', (e) => { if (e.target.id === 'modal') App.modal.close(); });

/* ---------- Favoriler (sınırsız) ---------- */
App.favs = {
  set: new Set(App.prefs.get('favs', [])),
  key: (it) => (it.kind || 'live') + ':' + (it.url || it.id),
  has(it) { return this.set.has(this.key(it)); },
  toggle(it) {
    const k = this.key(it);
    this.set.has(k) ? this.set.delete(k) : this.set.add(k);
    App.prefs.set('favs', [...this.set]);
    App.emit('favs');
    return this.set.has(k);
  },
};

/* ---------- Görünüm geçişi ---------- */
App.view = {
  current: 'live',
  show(name) {
    this.current = name;
    document.body.dataset.view = name;
    for (const b of document.querySelectorAll('.rail button')) b.classList.toggle('active', b.dataset.view === name);
    App.prefs.set('view', name);
    App.emit('view', name);
  },
};
