/* Ayarlar: çalma listeleri, rehber, tema, bağlantı, spor, yedekleme. MIT Lisansı. */
'use strict';
(() => {
  const { $, el } = App;
  const VERSION = '2.9.0';
  const panel = (title, ...kids) => el('div', { class: 'panel' }, el('h2', {}, title), ...kids);

  function listsPanel() {
    const S = App.sources;
    const msg = el('p', { class: 'muted small' });
    const busy = async (fn) => {
      msg.textContent = 'Yükleniyor…';
      try { await fn(); msg.textContent = ''; } catch (e) { msg.textContent = 'Hata: ' + e.message; }
    };
    const rows = S.lists.length ? S.lists.map((l) => el('div', { class: 'line' },
      el('div', { class: 'row-text' },
        el('b', {}, l.name, ' ', S.active && S.active.id === l.id && el('span', { class: 'badge' }, 'Etkin')),
        el('small', {}, l.type === 'xtream' ? `Xtream Codes · ${l.server}` : l.url ? `M3U · ${l.url}` : 'M3U dosyası')),
      el('button', { class: 'btn', onclick: () => busy(async () => { await S.activate(l.id); App.toast(`"${l.name}" yüklendi.`); }) },
        S.active && S.active.id === l.id ? 'Yenile' : 'Etkinleştir'),
      el('button', { class: 'btn danger', onclick: async () => { if (confirm(`"${l.name}" silinsin mi?`)) await S.remove(l.id); } }, 'Sil')))
      : [el('p', { class: 'muted' }, 'Henüz liste yok. Aşağıdan ekleyin; istediğiniz kadar liste ekleyebilirsiniz.')];

    let type = 'm3u';
    const f = {
      name: el('input', { placeholder: 'Liste adı (ör. Evim)' }),
      url: el('input', { type: 'url', placeholder: 'https://…/liste.m3u' }),
      file: el('input', { type: 'file', accept: '.m3u,.m3u8,.txt' }),
      server: el('input', { type: 'url', placeholder: 'Sunucu: http://sunucu-adresi:8080' }),
      user: el('input', { placeholder: 'Kullanıcı adı', autocomplete: 'off' }),
      pass: el('input', { type: 'password', placeholder: 'Şifre', autocomplete: 'new-password' }),
      epg: el('input', { type: 'url', placeholder: 'Rehber (XMLTV) adresi — isteğe bağlı' }),
    };
    const fields = el('div', { class: 'form' });
    const tabs = el('div', { class: 'tabs' });
    const drawForm = () => {
      tabs.replaceChildren(...[['m3u', 'M3U adresi'], ['file', 'M3U dosyası'], ['xtream', 'Xtream Codes']].map(([k, label]) =>
        el('button', { class: 'btn' + (type === k ? ' on' : ''), onclick: () => { type = k; drawForm(); } }, label)));
      const wrap = (i) => { i.classList.add('full'); return i; };
      fields.replaceChildren(wrap(f.name),
        ...(type === 'm3u' ? [wrap(f.url)] : type === 'file' ? [wrap(f.file)] : [wrap(f.server), f.user, f.pass]),
        wrap(f.epg),
        el('div', { class: 'full' }, el('button', { class: 'btn primary', onclick: add }, 'Listeyi ekle')));
    };
    async function add() {
      const list = { name: f.name.value.trim(), epgUrl: f.epg.value.trim() };
      if (type === 'm3u') {
        if (!f.url.value.trim()) return (msg.textContent = 'Bir adres girin.');
        Object.assign(list, { type: 'm3u', url: f.url.value.trim() });
        list.name ||= safeHost(list.url);
      } else if (type === 'file') {
        const file = f.file.files[0]; if (!file) return (msg.textContent = 'Bir dosya seçin.');
        Object.assign(list, { type: 'm3u', text: await file.text() });
        list.name ||= file.name;
      } else {
        if (!f.server.value.trim() || !f.user.value.trim()) return (msg.textContent = 'Sunucu ve kullanıcı adı gerekli.');
        let server = f.server.value.trim(); if (!/^https?:\/\//i.test(server)) server = 'http://' + server;
        Object.assign(list, { type: 'xtream', server, user: f.user.value.trim(), pass: f.pass.value });
        list.name ||= safeHost(server);
      }
      await busy(async () => {
        const d = await App.sources.add(list);
        App.toast(`"${list.name}" eklendi: ${d.live.length} kanal, ${d.movies.length} film, ${d.series.length} dizi.`);
        for (const i of Object.values(f)) i.value = '';
      });
    }
    drawForm();
    return panel('Çalma listeleri', ...rows, el('h3', {}, 'Yeni liste ekle'), tabs, fields, msg);
  }
  const safeHost = (u) => { try { return new URL(u).hostname; } catch { return 'Liste'; } };

  function epgPanel() {
    const S = App.sources;
    const input = el('input', { type: 'url', placeholder: 'XMLTV adresi (.xml veya .xml.gz)', value: (S.active && S.active.epgUrl) || '' });
    const status = el('p', { class: 'muted small', id: 'epgStatusSet' }, App.epg.status || '');
    return panel('TV rehberi',
      el('p', { class: 'muted small' }, S.data.epgUrl ? 'Listenin kendi rehber adresi otomatik kullanılır. İsterseniz başka bir adres girebilirsiniz.' : 'Listenizin rehberi yoksa bir XMLTV adresi girin.'),
      el('div', { style: 'display:flex;gap:8px' }, input,
        el('button', { class: 'btn primary', disabled: !S.active, onclick: async () => {
          S.active.epgUrl = input.value.trim(); await S.save(); App.epg.load(S.epgUrl(), true);
        } }, 'Kaydet ve yenile')),
      el('p', { class: 'small' }, 'Kullanılan adres: ', el('span', { class: 'muted' }, maskCreds(S.epgUrl()) || '—')),
      status);
  }
  const maskCreds = (u) => (u || '').replace(/(password=)[^&]+/i, '$1••••');

  function playbackPanel() {
    const N = App.net;
    const ua = el('input', { placeholder: 'Boş bırakılırsa tarayıcınınki kullanılır', value: App.prefs.get('userAgent', '') });
    ua.onchange = () => App.prefs.set('userAgent', ua.value.trim());
    const fmt = el('select', {}, new Option('HLS (m3u8)', 'm3u8'), new Option('MPEG-TS (ts)', 'ts'));
    fmt.value = App.prefs.get('xtFormat', 'm3u8');
    fmt.onchange = () => { App.prefs.set('xtFormat', fmt.value); App.toast('Değişiklik, liste yenilenince uygulanır.'); };
    return panel('Oynatma ve bağlantı',
      ...(N.ffmpeg || App.tv?.native ? [
        el('label', { class: 'chk' }, el('input', { type: 'checkbox', checked: App.smartLive.enabled(),
          onchange: e => App.prefs.set('smartLive', e.target.checked) }), 'Akıllı yayın seçimi'),
        el('p', { class: 'small' }, App.tv?.native ? 'Açılamayan kanallarda eşleşen alternatifleri dene.' :
          'FFmpeg ile sık takılmalarda aynı kanalın alternatiflerini dene. İki dakika sonra ilk kaliteyi tekrar dene. Değişiklik bir sonraki kanal açılışında uygulanır.'),
        ...(N.ffmpeg ? [el('button', { class: 'btn', onclick: () => {
          App.prefs.set('liveHealth', {}); App.toast('Yayın geçmişi temizlendi.');
        } }, 'Yayın performansı geçmişini temizle')] : [])
      ] : []),
      el('p', { class: 'small' }, window.MimiPhone ? '✅ Yayınlar uygulamanın kendi oynatıcısında açılıyor: kopmalarda kendiliğinden yeniden bağlanır.' : N.ffmpeg
        ? '✅ Canlı yayınlar FFmpeg motoruyla oynatılıyor: kopmalarda kendiliğinden yeniden bağlanır, tüm yayın biçimlerini açar.'
        : 'ℹ️ FFmpeg bulunamadı; canlı yayınlar tarayıcı oynatıcısıyla açılıyor.'),
      N.hasServer
        ? el('label', { class: 'chk' }, el('input', { type: 'checkbox', checked: App.prefs.get('proxy', true),
          onchange: (e) => App.prefs.set('proxy', e.target.checked) }), 'Yayınlara yerel sunucu üzerinden bağlan (önerilir)')
        : el('p', { class: 'small' }, '⚠️ Program yerel sunucu olmadan açılmış. Birçok IPTV sunucusu tarayıcıdan doğrudan erişime izin vermez; kayıt ve indirme de etkilenebilir. ',
          'Klasörde ', el('code', {}, 'node server.js'), ' komutunu çalıştırıp ', el('code', {}, 'http://localhost:8080'), ' adresini açın.'),
      el('div', { class: 'form', style: 'margin-top:12px' },
        el('label', {}, 'Görüntü oranı (oynatıcıda ▭ düğmesi veya Z tuşu; TV\'de oynatırken OK\'a basılı tutun)', (() => {
          const s = el('select', {}, ...App.aspects.map(([v, n]) => new Option(n, v)));
          s.value = App.prefs.get('aspect', 'auto'); s.onchange = () => App.player.setAspect(s.value); return s;
        })()),
        el('label', {}, 'Xtream canlı yayın biçimi', fmt),
        App.tv && App.tv.native && el('label', { class: 'chk full' }, el('input', { type: 'checkbox', checked: !!App.prefs.get('afr', false),
          onchange: (e) => App.prefs.set('afr', e.target.checked) }),
          'Otomatik kare hızı: TV ekranının yenileme hızını yayına uydurur (25/50 kare yayınlarda takılmayı önler; geçişte ekran 1-2 saniye kararabilir)'),
        el('label', {}, 'Sunucuya gönderilecek User-Agent', ua)));
  }

  function sportsPanel() {
    const on = new Set(App.sports.enabled());
    return panel('Spor merkezi ligleri',
      el('div', { class: 'themes' }, ...App.sports.LEAGUES.map(([id, name]) => el('label', { class: 'chk' },
        el('input', { type: 'checkbox', checked: on.has(id), onchange: (e) => {
          e.target.checked ? on.add(id) : on.delete(id); App.prefs.set('leagues', [...on]);
        } }), name))));
  }

  function notifPanel() {
    const state = !window.Notification ? 'Bu tarayıcı bildirimleri desteklemiyor.'
      : Notification.permission === 'granted' ? 'Bildirimlere izin verildi.'
      : Notification.permission === 'denied' ? 'Bildirimler engellenmiş; tarayıcı ayarlarından izin verebilirsiniz.' : 'Bildirim izni henüz verilmedi.';
    return panel('Hatırlatıcılar ve bildirimler',
      el('p', { class: 'muted small' }, state, ' Hatırlatıcılar program içinde de gösterilir. Program açık kalmalıdır.'),
      el('div', { class: 'm-actions' },
        window.Notification && Notification.permission === 'default' &&
          el('button', { class: 'btn primary', onclick: () => Notification.requestPermission().then(render) }, 'Bildirimlere izin ver'),
        el('button', { class: 'btn', onclick: () => App.reminders.showList() }, `Hatırlatıcıları göster (${App.reminders.list.length})`)));
  }

  const makeBackup = () => {
    const prefs = {};
    for (let i = 0; i < localStorage.length; i++) { const k = localStorage.key(i); if (k.startsWith('iptv.')) prefs[k] = localStorage.getItem(k); }
    return { app: 'iptv-player', version: VERSION, date: new Date().toISOString(), prefs, lists: App.sources.lists };
  };

  /** Listeleri ve ayarları aynı ağdaki Android TV uygulamasına gönderir. TV ağda kendiliğinden aranır;
   *  TV'de henüz liste yoksa PIN de gerekmez. Bulunamazsa adres ve PIN elle yazılabilir. */
  function sendToTv() {
    const addr = el('input', { placeholder: 'TV adresi (ör. 192.168.1.23)', value: App.prefs.get('tvAddr', ''), style: 'flex:1;min-width:200px' });
    const pin = el('input', { placeholder: 'PIN', inputmode: 'numeric', maxlength: '4', style: 'width:90px' });
    const msg = el('p', { class: 'small' });
    const found = el('div', { class: 'tv-found' });
    const send = async (host, pinVal) => {
      let a = String(host || '').trim().replace(/^https?:\/\//, '').replace(/\/.*$/, '');
      if (!a) { msg.textContent = 'TV adresini yazın.'; return; }
      if (!/:\d+$/.test(a)) a += ':38517';
      msg.textContent = 'Gönderiliyor…';
      try {
        const ctl = new AbortController(); const t = setTimeout(() => ctl.abort(), 15000);
        const r = await fetch(`http://${a}/api/import?pin=${encodeURIComponent(String(pinVal || '').trim())}`, { method: 'POST', body: JSON.stringify(makeBackup()), headers: { 'content-type': 'text/plain' }, signal: ctl.signal });
        clearTimeout(t);
        const j = await r.json().catch(() => ({}));
        if (!r.ok) throw new Error(j.error || 'TV yanıtı: HTTP ' + r.status);
        App.prefs.set('tvAddr', a.replace(/:38517$/, ''));
        msg.textContent = '';
        App.modal.close(); App.toast('Listeler gönderildi. Cihazda program kendiliğinden yenilenecek.');
      } catch (e) {
        msg.textContent = e.name === 'AbortError' || e instanceof TypeError
          ? 'Cihaza ulaşılamadı. Uygulama açık mı, adres doğru mu ve bilgisayarla aynı ağda mı?' : e.message;
      }
    };
    const scan = async () => {
      found.replaceChildren(el('p', { class: 'muted' }, '🔎 Ağda TV ve telefon aranıyor…'));
      let tvs = [];
      try { tvs = (await (await fetch('api/tvscan', { cache: 'no-store' })).json()).tvs || []; } catch {}
      if (!tvs.length) {
        found.replaceChildren(el('p', { class: 'small' }, 'Cihaz bulunamadı. TV\'de MimiTV açık mı? Telefon / iPhone\'da Ayarlar → "💻 Bilgisayardan liste al" penceresi açık mı? Hepsi bilgisayarla aynı Wi-Fi ağında mı?'),
          el('button', { class: 'btn', onclick: scan }, '🔎 Tekrar ara'));
        return;
      }
      // Tek TV var ve PIN istemiyorsa hemen gönder
      if (tvs.length === 1 && tvs[0].open) { found.replaceChildren(el('p', {}, `📺 ${tvs[0].name || 'TV'} bulundu (${tvs[0].ip}).`)); return send(tvs[0].ip); }
      found.replaceChildren(...tvs.map((tv) => {
        const p = el('input', { placeholder: 'PIN', inputmode: 'numeric', maxlength: '4', style: 'width:90px' });
        return el('div', { class: 'line' },
          el('div', { class: 'row-text' }, el('b', {}, (/^(iPhone|Telefon)/.test(tv.name || '') ? '📱 ' : '📺 ') + (tv.name || 'TV')), el('small', {}, tv.ip + (tv.open ? '' : ' · cihaz ekranındaki PIN gerekli'))),
          !tv.open && p, el('button', { class: 'btn primary', onclick: () => send(tv.ip, p.value) }, 'Gönder'));
      }));
    };
    pin.onkeydown = (e) => e.key === 'Enter' && send(addr.value, pin.value);
    App.modal.open(el('h2', {}, '📺 Listeleri TV\'ye / 📱 telefona gönder'),
      el('p', { class: 'small' }, 'TV\'de MimiTV uygulamasını açın; telefon veya iPhone\'da Ayarlar → "💻 Bilgisayardan liste al" penceresini açın. Bilgisayarla aynı ev ağındaysa kendiliğinden bulunur.'),
      found, msg,
      el('details', {}, el('summary', { class: 'small' }, 'TV bulunamazsa: adresi elle yazın'),
        el('p', { class: 'muted small' }, 'Adres ve PIN, TV\'deki uygulamada görünür (Ayarlar → TV uygulaması → Bilgisayardan liste aktar).'),
        el('div', { class: 'm-actions' }, addr, pin, el('button', { class: 'btn', onclick: () => send(addr.value, pin.value) }, 'Gönder'))),
      el('p', { class: 'muted small' }, 'Listeleriniz, favorileriniz ve ayarlarınız yalnızca ev ağınızın içinden, doğrudan cihaza gider.'));
    scan();
  }

  function backupPanel() {
    const file = el('input', { type: 'file', accept: '.json', hidden: true });
    file.onchange = async () => {
      try {
        const j = JSON.parse(await file.files[0].text());
        if (j.app !== 'iptv-player') throw new Error('Bu dosya bir yedek değil.');
        for (const [k, v] of Object.entries(j.prefs || {})) localStorage.setItem(k, v);
        await App.db.put('kv', j.lists || [], 'lists');
        App.toast('Yedek geri yüklendi, sayfa yenileniyor…'); setTimeout(() => location.reload(), 1200);
      } catch (e) { App.toast('Yedek okunamadı: ' + e.message); }
    };
    return panel('Yedekleme',
      el('p', { class: 'muted small' }, 'Listeleriniz, favorileriniz, temalarınız ve ayarlarınız tek bir dosyaya kaydedilir. İndirilen videolar yedeğe dahil değildir. Yedek dosyası şifrelerinizi içerir; güvenli bir yerde saklayın.'),
      el('div', { class: 'm-actions' },
        el('button', { class: 'btn', onclick: () => {
          const blob = new Blob([JSON.stringify(makeBackup(), null, 1)], { type: 'application/json' });
          const u = URL.createObjectURL(blob);
          el('a', { href: u, download: `iptv-yedek-${new Date().toISOString().slice(0, 10)}.json` }).click();
          setTimeout(() => URL.revokeObjectURL(u), 5000);
        } }, '⬇ Yedeği indir'),
        el('button', { class: 'btn', onclick: () => file.click() }, '⬆ Yedekten geri yükle'),
        !(App.tv && App.tv.on) && el('button', { class: 'btn primary', onclick: sendToTv }, '📺 TV\'ye / 📱 telefona gönder'), file));
  }

  function aboutPanel() {
    const upd = window.desktop && el('div', { class: 'line' },
      el('div', { class: 'row-text' }, el('b', {}, 'Güncellemeler'), el('small', { id: 'updText' }, updateText(App.update))),
      el('button', { class: 'btn', id: 'updBtn', onclick: () => (App.update.status === 'ready' ? App.installUpdate() : window.desktop.checkUpdate()) },
        App.update.status === 'ready' ? 'Yeniden başlat ve güncelle' : 'Güncellemeleri denetle'));
    return panel('Hakkında',
      el('p', {}, `MimiTV ${App.appVersion || VERSION} · Açık kaynak (MIT Lisansı).`),
      upd,
      el('p', { class: 'muted small' }, 'Bu program yalnızca bir oynatıcıdır ve içinde yayın bulunmaz. Yalnızca izleme hakkınız olan yayınları kullanın.'),
      el('p', { class: 'muted small' }, 'Kullanılan açık kaynak bileşenler: hls.js (Apache 2.0), mpegts.js (Apache 2.0), qrcode-generator (MIT), FFmpeg (GPL 3.0). Film bilgileri TMDB\'den alınır; bu ürün TMDB API\'sini kullanır ancak TMDB tarafından onaylanmamıştır. Hava durumu: Open-Meteo.com (CC BY 4.0). Radyo listesi: radio-browser.info topluluk dizini.'));
  }

  function changelogPanel() {
    const [first, ...rest] = App.changelog;
    const block = ([v, notes]) => el('div', { class: 'cl' }, el('b', {}, 'Sürüm ' + v), el('ul', { class: 'small' }, ...notes.map((n) => el('li', {}, n))));
    const more = el('div', { hidden: true }, ...rest.map(block));
    return panel('Sürüm notları', block(first), more,
      rest.length && el('button', { class: 'btn', onclick: (e) => { more.hidden = !more.hidden; e.target.textContent = more.hidden ? 'Önceki sürümler' : 'Gizle'; } }, 'Önceki sürümler'));
  }

  function render() {
    if (App.view.current !== 'settings') return;
    const y = $('#view-settings').scrollTop;
    $('#settings').replaceChildren(...[listsPanel(), epgPanel(), panel('Görünüm ve temalar', App.themes.panel()),
      playbackPanel(), App.tmdb.panel(), App.subs.panel(), App.lock.panel(), App.profile.panel(), notifPanel(), sportsPanel(), backupPanel(), App.tv && App.tv.on && App.tv.panel(), App.ios && App.ios.on && App.ios.panel(), App.phone && App.phone.on && App.phone.panel(), App.reroute && App.reroute.panel(), changelogPanel(), aboutPanel()].filter(Boolean));
    $('#view-settings').scrollTop = y;
  }
  function updateText(u) {
    return ({
      idle: 'Program açılışta ve birkaç saatte bir yeni sürüm olup olmadığını kendisi denetler.',
      checking: 'Yeni sürüm denetleniyor…',
      latest: 'En güncel sürümü kullanıyorsunuz.',
      downloading: `Yeni sürüm ${u.version || ''} indiriliyor… %${u.percent || 0}`,
      ready: `Yeni sürüm ${u.version || ''} hazır. Yeniden başlatınca birkaç saniyede kendiliğinden kurulur.`,
      installing: 'Güncelleme yükleniyor, program yeniden açılacak…',
      error: 'Güncelleme denetlenemedi: ' + (u.message || 'bağlantı hatası'),
      dev: 'Geliştirme modunda güncelleme yapılmaz.',
    })[u.status] || '';
  }
  App.on('update', (u) => {
    const t = $('#updText'), b = $('#updBtn');
    if (t) t.textContent = updateText(u);
    if (b) b.textContent = u.status === 'ready' ? 'Yeniden başlat ve güncelle' : 'Güncellemeleri denetle';
  });

  App.settings = { render };
  App.on('view', (v) => v === 'settings' && render());
  App.on('lists', render);
  App.on('data', render);
  App.on('epg-status', (s) => { const e = $('#epgStatusSet'); if (e) e.textContent = s; });
})();
