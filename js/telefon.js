/* Android telefon/tablet uygulaması: yayınlar uygulamanın kendi oynatıcısında (ExoPlayer) açılır; bilgisayardan liste alma,
 * uyku zamanlayıcısı, indirme, yedek kaydetme, geri tuşu ve otomatik güncelleme. Başka yerlerde hiçbir şey yapmaz.
 * (Bilgisayarda görünümü denemek için adres: ?telefon=1) MIT Lisansı. */
'use strict';
(() => {
  const { $, el } = App;
  const A = window.MimiPhone;
  const S = (App.phone = { on: !!A || /[?&]telefon=1/.test(location.search) });
  if (!S.on) return;
  document.documentElement.classList.add('phone');
  if (A) App.appVersion = A.version();
  $('#liveSearch').placeholder = 'Kanal ara…'; // klavye kısayolu telefonda yok

  /* ---------- Oynatıcı ---------- */
  const addHistory = (url) => {
    App.prefs.set('lastLive', url);
    App.prefs.set('history', [url, ...App.prefs.get('history', []).filter((u) => u !== url)].slice(0, 40));
  };
  const now = (c) => { try { const { cur } = App.epg.nowNext(c); return (cur && cur.t) || ''; } catch { return ''; } };

  /** Oynatmayı telefonun oynatıcısına verir. Canlı yayında kanal listesi de gider (oynatıcıda kanal değiştirmek için). */
  S.play = (item) => {
    if (App.radio && App.radio.current) App.radio.stop(); // aynı anda radyo ve video çalmasın
    const live = item.kind === 'live';
    let list = [item], index = 0;
    if (live) {
      const items = (App.live && App.live.items) || [];
      const i = items.findIndex((c) => c.url === item.url);
      if (i >= 0) { const from = Math.max(0, i - 500); list = items.slice(from, i + 500); index = i - from; }
      addHistory(item.url);
    }
    S.cur = item;
    A.play(JSON.stringify({
      kind: live ? 'live' : 'vod', index, ua: App.prefs.get('userAgent', ''), aspect: App.prefs.get('aspect', 'auto'),
      key: App.player.progressKey(item) || '', sleepAt: App.sleep ? App.sleep.at() : 0,
      startMs: live ? 0 : Math.round(App.player.resumeFrom(item) * 1000),
      list: list.map((c, i) => ({ name: c.name || '', url: c.url, alts: c.alts || [], num: Number(c.num) || i + 1, now: live ? now(c) : '' })),
    }));
  };

  /** Oynatıcıdan gelen sonuç: son kanal geçmişe, filmde/dizide kalınan yer kaydedilir. */
  S.sync = () => {
    if (!A) return;
    let r; try { r = JSON.parse(A.takeResult() || 'null'); } catch { return; }
    if (!r) return;
    if (r.aspect && r.aspect !== App.prefs.get('aspect', 'auto')) App.prefs.set('aspect', r.aspect);
    if (App.sleep && r.end !== 'sleep' && r.sleepAt !== App.sleep.at()) { App.prefs.set('sleepAt', r.sleepAt || 0); drawSleep(); }
    if (r.kind === 'live') { if (r.url) addHistory(r.url); App.emit('history'); if (App.live) App.live.draw(); } // oynatıcıda kanal değişmiş olabilir
    else if (r.key && r.dur) {
      const all = App.prefs.get('progress', {});
      if (r.pos > r.dur - 90 || r.pos < 20) delete all[r.key]; else all[r.key] = { t: r.pos, d: r.dur, at: Date.now() };
      App.prefs.set('progress', all);
      App.emit('progress');
      if (S.cur && App.player.progressKey(S.cur) === r.key) App.emit('watched', { it: S.cur, t: r.pos, d: r.dur });
    }
    if (r.end === 'sleep' && App.sleep && App.prefs.get('sleepAt', 0)) { App.sleep.fire(); drawSleep(); }
  };

  // Tüm bölümler (kanallar, filmler, diziler, Bugün…) App.player.play'i kullanır
  const webPlay = App.player.play.bind(App.player);
  App.player.play = (item, opts) => (A && item && item.url && !item.local && !String(item.url).startsWith('blob:') ? S.play(item) : webPlay(item, opts));

  /* ---------- Uyku zamanlayıcısı düğmesi (sayfadaki oynatıcı telefonda görünmediği için kanal listesinin üstünde) ---------- */
  const sleepBtn = el('button', { class: 'btn', id: 'liveSleep', title: 'Uyku zamanlayıcısı', onclick: () => App.sleep.menu() }, '🌙');
  $('#liveNow').after(sleepBtn);
  function drawSleep() {
    const left = App.sleep ? App.sleep.left() : 0;
    sleepBtn.textContent = left ? `🌙 ${left} dk` : '🌙';
    sleepBtn.classList.toggle('on', !!left);
  }
  setInterval(drawSleep, 5000); drawSleep();
  $('#modal').addEventListener('close', drawSleep);

  /* ---------- İndirme: Android'in kendi indiricisi ---------- */
  if (A) App.downloads.start = (item) => {
    if (/\.m3u8(\?|$)/i.test(item.url)) return App.toast('Bu içerik bir canlı akış (HLS); indirilemez.');
    const ext = ((item.url.split(/[?#]/)[0].match(/\.(\w{2,4})$/) || [])[1] || 'mp4').toLowerCase();
    const ok = A.download(item.url, `${item.name || 'MimiTV'}.${ext}`, App.prefs.get('userAgent', ''));
    App.toast(ok ? `İndirme başladı: ${item.name}. İlerlemeyi telefonun bildirimlerinde görebilirsiniz.` : 'İndirme başlatılamadı.');
  };

  // Yedek dosyası: sayfanın "indir" bağlantısı telefonda çalışmaz, kaydetme ekranı açılır
  if (A) {
    const click = HTMLAnchorElement.prototype.click;
    HTMLAnchorElement.prototype.click = function () {
      if (!this.download || !this.href.startsWith('blob:')) return click.call(this);
      const name = this.download;
      fetch(this.href).then((r) => r.text()).then((t) => A.saveFile(name, t)).catch(() => App.toast('Dosya kaydedilemedi.'));
    };
  }

  /* ---------- YouTube: doğrudan YouTube uygulaması (yoksa tarayıcı) ---------- */
  if (A && $('#railYouTube')) $('#railYouTube').addEventListener('click', (e) => { e.stopImmediatePropagation(); A.openUrl('https://www.youtube.com/'); }, true);

  /* ---------- Geri tuşu ---------- */
  /** Yapılacak bir şey yoksa false döner (uygulama çıkışı sorar). */
  S.back = () => {
    const dialogs = [...document.querySelectorAll('dialog[open]')];
    if (dialogs.length) { const d = dialogs.pop(); if (d.id === 'modal') App.modal.close(); else d.close(); return true; }
    const ctx = document.querySelector('.ctx:not([hidden])');
    if (ctx) { ctx.hidden = true; return true; }
    if ($('#night')) { document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })); return true; } // ninni / masal ekranı
    if ($('#stage').classList.contains('playing')) { App.player.close(); return true; }
    const a = document.activeElement;
    if (a && a.matches('input[type=search]') && a.value) { a.value = ''; a.dispatchEvent(new Event('input', { bubbles: true })); a.blur(); return true; }
    if (App.view.current !== 'live') { App.view.show('live'); return true; }
    return false;
  };

  /* ---------- Bilgisayardan liste alma ---------- */
  let pairing = false;
  const endPair = () => { if (!pairing) return; pairing = false; try { A.stopPairing(); } catch {} };
  S.showPair = () => {
    let p = {}; try { p = JSON.parse(A.startPairing()); } catch {}
    pairing = true;
    App.modal.open(el('h2', {}, '💻 → 📱 Listeleri bilgisayardan al'),
      !p.ip ? el('p', { class: 'warn' }, 'Telefon Wi-Fi ağına bağlı görünmüyor. Bilgisayarla aynı Wi-Fi ağına bağlanıp yeniden deneyin.')
        : !p.ok ? el('p', { class: 'warn' }, 'Bağlantı açılamadı. Uygulamayı kapatıp yeniden açın.')
          : el('div', { class: 'tv-pair' },
            el('ol', {},
              el('li', {}, 'Bilgisayarda MimiTV\'yi açın (telefonla aynı Wi-Fi ağında olmalı).'),
              el('li', {}, 'Ayarlar → Yedekleme → "📺 TV\'ye / 📱 telefona gönder" düğmesine basın. Telefonunuz listede görünür.'),
              el('li', {}, 'Aşağıdaki PIN\'i yazıp "Gönder"e basın.')),
            el('div', { class: 'tv-code' },
              el('div', {}, el('small', {}, 'PIN'), el('b', {}, p.pin)),
              el('div', {}, el('small', {}, 'Telefon adresi'), el('b', {}, p.ip))),
            el('p', { class: 'muted small' }, 'Bu pencere açık kaldığı sürece çalışır. Listeleriniz, favorileriniz ve ayarlarınız yalnızca ev ağınızın içinden geçer.')),
      el('div', { class: 'm-actions' }, el('button', { class: 'btn', onclick: () => { App.modal.close(); App.view.show('settings'); } }, 'Listeyi elle ekle')));
  };
  $('#modal').addEventListener('close', endPair);
  document.addEventListener('visibilitychange', () => { if (document.hidden && pairing) App.modal.close(); });

  // Cihaza özel ayarlar bilgisayardan alınmaz
  const SKIP = ['seenVersion', 'view', 'profilePin', 'profile', 'kidsUsage', 'sleepAt'].map((k) => 'iptv.' + k);
  S.importBackup = async (json) => {
    try {
      const j = JSON.parse(json);
      if (j.app !== 'iptv-player') throw new Error('Bu bir yedek değil');
      for (const [k, v] of Object.entries(j.prefs || {})) if (k.startsWith('iptv.') && !SKIP.includes(k)) localStorage.setItem(k, v);
      await App.db.put('kv', j.lists || [], 'lists');
      App.modal.close();
      App.toast(`Bilgisayardan ${(j.lists || []).length} liste alındı, açılıyor…`, { timeout: 0 });
      setTimeout(() => location.reload(), 1500);
    } catch (e) { App.toast('Aktarım başarısız: ' + e.message); }
  };

  /* ---------- Güncelleme ---------- */
  let shown = '', stopToast = null;
  S.onUpdate = (u) => {
    const dot = $('.rail [data-view=settings]');
    const say = (msg, opts) => { if (stopToast) stopToast(); stopToast = App.toast(msg, opts); };
    if (u.status === 'available') {
      S.update = u; if (dot) dot.classList.add('dot');
      if (shown !== u.version) { shown = u.version; say(`🆕 Yeni sürüm ${u.version} var.`, { action: 'Şimdi yükle', timeout: 0, onAction: () => A.installUpdate() }); }
    } else if (u.status === 'downloading') say(`Sürüm ${u.version} indiriliyor… %${u.percent}`, { timeout: 0 });
    else if (u.status === 'installing') say('İndirildi. Açılan ekranda "Güncelle"ye basın.');
    else if (u.status === 'permission') say('Açılan ekranda "Bu kaynaktan izin ver"i açıp geri dönün; yükleme kendiliğinden devam eder.', { timeout: 15000 });
    else if (u.status === 'latest' && u.manual) say('Uygulama güncel.');
    else if (u.status === 'error' && u.manual) say('Güncelleme yapılamadı. ' + (u.message || ''));
  };

  /* ---------- Ayarlar bölümü ---------- */
  S.panel = () => el('div', { class: 'panel' }, el('h2', {}, '📱 Telefon uygulaması'),
    el('p', { class: 'small' }, `Sürüm ${App.appVersion || ''}. Yeni sürümler kendiliğinden denetlenir.`),
    A && el('div', { class: 'm-actions' },
      S.update && el('button', { class: 'btn primary', onclick: () => A.installUpdate() }, `Sürüm ${S.update.version}'i yükle`),
      el('button', { class: 'btn', onclick: () => { App.toast('Denetleniyor…', { timeout: 2000 }); A.checkUpdate(); } }, 'Güncellemeleri denetle'),
      el('button', { class: 'btn', onclick: S.showPair }, '💻 Bilgisayardan liste al')),
    el('p', { class: 'muted small' }, 'Oynatıcıda ekrana dokununca düğmeler görünür. Canlı yayında sola/sağa kaydırınca kanal değişir, ☰ kanal listesini açar. ' +
      'Filmde ekranın sağına/soluna çift dokununca 10 saniye ileri/geri gider. Solda yukarı/aşağı kaydırma parlaklığı, sağda sesi ayarlar. ' +
      'Ev tuşuna basınca yayın küçük pencerede sürer.'));

  window.addEventListener('load', () => setTimeout(() => {
    S.sync();
    if (A && !(App.sources.lists || []).length && !$('#modal').open) S.showPair(); // ilk açılış
  }, 1500));
})();
