/* iPhone uygulaması: yayınlar iPhone'un içindeki VLC oynatıcısında açılır (her yayın türünü oynatır),
 * uygulamanın süresi (ücretsiz Apple hesabıyla 7 gün) ve yeni sürüm uyarısı. Başka yerlerde hiçbir şey yapmaz. MIT Lisansı. */
'use strict';
(() => {
  const I = window.MimiIOS;
  const H = window.webkit && window.webkit.messageHandlers && window.webkit.messageHandlers.mimi;
  const S = (App.ios = { on: !!(I && H) });
  if (!S.on) return;
  const { el, $ } = App;
  document.documentElement.classList.add('ios');
  App.appVersion = I.version;
  const post = (m) => { try { H.postMessage(m); } catch {} };

  /* ---------- Oynatıcı ---------- */
  const addHistory = (url) => {
    App.prefs.set('lastLive', url);
    App.prefs.set('history', [url, ...App.prefs.get('history', []).filter((u) => u !== url)].slice(0, 40));
  };
  const now = (c) => { try { const { cur } = App.epg.nowNext(c); return (cur && cur.t) || ''; } catch { return ''; } };

  /** Oynatmayı iPhone'un oynatıcısına verir. Canlı yayında kanal listesi de gider (oynatıcıda kanal değiştirmek için). */
  S.play = (item) => {
    if (App.radio && App.radio.current) App.radio.stop(); // aynı anda radyo ve video çalmasın
    let list = [item], index = 0;
    if (item.kind === 'live') {
      const items = (App.live && App.live.items) || [];
      const i = items.findIndex((c) => c.url === item.url);
      if (i >= 0) { list = items.slice(Math.max(0, i - 300), i + 300); index = list.indexOf(items[i]); }
      addHistory(item.url);
    }
    S.cur = item;
    post({ type: 'play', data: {
      kind: item.kind === 'live' ? 'live' : 'vod', index, ua: App.prefs.get('userAgent', ''),
      startMs: item.kind === 'live' ? 0 : Math.round(App.player.resumeFrom(item) * 1000),
      list: list.map((c, i) => ({ name: c.name || '', url: c.url, alts: c.alts || [], num: Number(c.num) || i + 1, logo: c.logo || '', now: item.kind === 'live' ? now(c) : '' })),
    } });
  };

  /** Oynatıcı kapanınca: son kanalı geçmişe yaz, filmde/dizide kalınan yeri kaydet. */
  S.done = (r) => {
    if (!r) return;
    if (r.kind === 'live') { if (r.url) addHistory(r.url); App.emit('history'); return; }
    const it = S.cur;
    if (!it || !r.dur) return;
    const k = App.player.progressKey(it);
    if (!k) return;
    const all = App.prefs.get('progress', {});
    if (r.pos > r.dur - 90 || r.pos < 20) delete all[k]; else all[k] = { t: r.pos, d: r.dur, at: Date.now() };
    App.prefs.set('progress', all);
    App.emit('progress');
    App.emit('watched', { it, t: r.pos, d: r.dur });
  };

  // Tüm bölümler (kanallar, filmler, diziler, Bugün…) App.player.play'i kullanır; indirilen dosyalar sayfada oynar.
  const webPlay = App.player.play.bind(App.player);
  App.player.play = (item, opts) => (item && item.url && !item.local && !String(item.url).startsWith('blob:') ? S.play(item) : webPlay(item, opts));

  /* ---------- Uygulamanın süresi (ücretsiz Apple hesabı: 7 gün) ---------- */
  S.expires = I.expires ? new Date(I.expires) : null;
  S.daysLeft = () => (S.expires ? Math.floor((S.expires - Date.now()) / 864e5) : null);
  const fmtDate = (d) => d.toLocaleString('tr-TR', { weekday: 'long', day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit' });
  setTimeout(() => {
    const d = S.daysLeft();
    if (d == null || d > 1) return;
    App.toast(d < 1 ? `⏳ Uygulamanın süresi bugün (${fmtDate(S.expires)}) doluyor. Bilgisayardan Sideloadly ile yeniden yükleyin; listeleriniz silinmez.`
      : `⏳ Uygulamanın süresi yarın (${fmtDate(S.expires)}) doluyor. Bilgisayardan Sideloadly ile yeniden yükleyin; listeleriniz silinmez.`, { timeout: 15000 });
  }, 3000);

  /* ---------- Yeni sürüm uyarısı ---------- */
  const REPO = 'serkandemir-sketch/iptv-oynatici';
  const newer = (a, b) => { const x = a.split('.').map(Number), y = b.split('.').map(Number); for (let i = 0; i < 3; i++) if ((x[i] || 0) !== (y[i] || 0)) return (x[i] || 0) > (y[i] || 0); return false; };
  S.latest = null;
  async function checkUpdate() {
    try {
      const r = await App.net.fetch(`https://api.github.com/repos/${REPO}/releases/latest`);
      const j = await r.json();
      const v = String(j.tag_name || '').replace(/^v/, '');
      if (!v || !(j.assets || []).some((a) => /\.ipa$/i.test(a.name))) return;
      S.latest = v;
      if (newer(v, I.version) && App.prefs.get('iosUpdateSeen', '') !== v) {
        App.prefs.set('iosUpdateSeen', v);
        App.toast(`🆕 iPhone için MimiTV ${v} hazır. Bir sonraki yeniden yüklemede (Sideloadly) yeni dosyayı kullanın.`, { timeout: 12000 });
      }
    } catch {}
  }
  setTimeout(checkUpdate, 8000);

  /* ---------- Otomatik deneme (yalnızca derleme sunucusundaki simülatör testi) ---------- */
  if (I.testList) {
    App.on('data', () => { if (!S.tested && App.sources.data.live.length) { S.tested = true; setTimeout(() => App.player.play(App.sources.data.live[0]), 1500); } });
    setTimeout(async () => {
      if (App.sources.lists.length) { if (!S.tested && App.sources.data.live.length) { S.tested = true; App.player.play(App.sources.data.live[0]); } return; }
      try { await App.sources.add({ id: 'test', name: 'Deneme', type: 'm3u', url: I.testList, epgUrl: '' }); } catch (e) { App.toast('Deneme listesi: ' + e.message); }
      if (!S.tested && App.sources.data.live.length) { S.tested = true; setTimeout(() => App.player.play(App.sources.data.live[0]), 1500); }
    }, 2500);
  }

  /* ---------- Ayarlar bölümü ---------- */
  /* ---------- Bilgisayardan liste alma ---------- */
  // Bilgisayarda Ayarlar → Yedekleme → "📺 TV'ye gönder" iPhone'u da bulur (pencere açıkken, aynı Wi-Fi'de).
  let pairing = false;
  const endPair = () => { if (!pairing) return; pairing = false; post({ type: 'pairStop' }); };
  S.showPair = () => {
    pairing = true;
    App.modal.open(el('h2', {}, '💻 → 📱 Listeleri bilgisayardan al'), el('p', { class: 'muted', id: 'iosPairBody' }, 'Hazırlanıyor…'));
    post({ type: 'pairStart' });
  };
  /** Uygulama kapıyı açınca bilgileri gönderir. */
  S.pairInfo = (p) => {
    const box = document.getElementById('iosPairBody'); if (!box || !pairing) return;
    box.replaceWith(!p.ip ? el('p', { class: 'warn' }, 'iPhone Wi-Fi ağına bağlı görünmüyor. Bilgisayarla aynı Wi-Fi ağına bağlanıp yeniden deneyin.')
      : !p.ok ? el('p', { class: 'warn' }, 'Bağlantı açılamadı. Uygulamayı kapatıp yeniden açın.')
        : el('div', { class: 'tv-pair' },
          el('ol', {},
            el('li', {}, 'Bilgisayarda MimiTV\'yi açın (iPhone ile aynı Wi-Fi ağında olmalı).'),
            el('li', {}, 'Ayarlar → Yedekleme → "📺 TV\'ye / 📱 telefona gönder" düğmesine basın. iPhone listede görünür.'),
            el('li', {}, 'Aşağıdaki PIN\'i yazıp "Gönder"e basın. Bu sırada iPhone\'u kilitlemeyin, uygulamadan çıkmayın.')),
          el('div', { class: 'tv-code' },
            el('div', {}, el('small', {}, 'PIN'), el('b', {}, p.pin)),
            el('div', {}, el('small', {}, 'iPhone adresi'), el('b', {}, p.ip))),
          el('p', { class: 'muted small' }, 'İlk seferde iPhone "yerel ağdaki aygıtları bulma" izni sorar; "İzin Ver"e basın. ' +
            'Yanlışlıkla reddettiyseniz: Ayarlar → Gizlilik ve Güvenlik → Yerel Ağ → MimiTV\'yi açın.')));
  };
  $('#modal').addEventListener('close', endPair);
  document.addEventListener('visibilitychange', () => { if (document.hidden && pairing) App.modal.close(); });
  // Cihaza özel ayarlar bilgisayardan alınmaz
  const SKIP = ['seenVersion', 'view', 'profilePin', 'profile', 'kidsUsage', 'sleepAt', 'iosUpdateSeen'].map((k) => 'iptv.' + k);
  S.importBackup = async (json) => {
    try {
      const j = JSON.parse(json);
      if (j.app !== 'iptv-player') throw new Error('Bu bir yedek değil');
      for (const [k, v] of Object.entries(j.prefs || {})) if (k.startsWith('iptv.') && !SKIP.includes(k)) localStorage.setItem(k, v);
      await App.db.put('kv', j.lists || [], 'lists');
      App.modal.close();
      App.toast(`Bilgisayardan ${(j.lists || []).length} liste alındı, açılıyor…`, { timeout: 0 });
      setTimeout(() => location.reload(), 1500);
      return true;
    } catch (e) { App.toast('Aktarım başarısız: ' + e.message); return false; }
  };

  S.panel = () => {
    const d = S.daysLeft();
    return el('div', { class: 'panel' }, el('h2', {}, '📱 iPhone uygulaması'),
      el('p', {}, `MimiTV ${I.version}`),
      S.expires && el('p', { class: d != null && d <= 1 ? 'warn' : 'muted small' },
        `Uygulamanın süresi ${fmtDate(S.expires)} tarihinde doluyor${d != null && d >= 0 ? ` (${d} gün kaldı)` : ''}. ` +
        'O zamana kadar bilgisayardan Sideloadly ile yeniden yükleyin; listeleriniz ve ayarlarınız silinmez.'),
      S.latest && newer(S.latest, I.version) && el('p', { class: 'warn' }, `Yeni sürüm hazır: ${S.latest}. Yeniden yüklerken yeni .ipa dosyasını kullanın.`),
      el('div', { class: 'm-actions' },
        el('button', { class: 'btn primary', onclick: S.showPair }, '💻 Bilgisayardan liste al'),
        el('button', { class: 'btn', onclick: () => post({ type: 'open', url: `https://github.com/${REPO}/releases/latest` }) }, '⬇ Son sürümün sayfası')),
      el('p', { class: 'muted small' }, 'Yayınlar iPhone\'un içindeki VLC oynatıcısında açılır. Oynatıcıda ekrana dokununca düğmeler görünür; canlı yayında ◀ ▶ ile kanal değişir.'));
  };
  // İlk açılış: liste yoksa bilgisayardan alma penceresini göster
  window.addEventListener('load', () => setTimeout(() => {
    if ((I.testPair && !sessionStorage.getItem('pairTested') && (sessionStorage.setItem('pairTested', '1'), true)) || (!I.testList && !(App.sources.lists || []).length && !$('#modal').open)) S.showPair();
  }, 2000));
})();
