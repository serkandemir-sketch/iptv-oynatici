/* Uygulama başlangıcı. MIT Lisansı. */
'use strict';
(async () => {
  const { $ } = App;
  for (const b of document.querySelectorAll('.rail button[data-view]')) {
    b.onclick = () => { if (b.dataset.view === 'live') App.live.showFavorites(!!b.dataset.favs); App.view.show(b.dataset.view); };
  }
  App.on('loading', (name) => { if (!App.player.item) App.player.status(`"${name}" yükleniyor…`); });
  App.on('data', (d) => {
    if (App.player.item) return;
    const last = App.prefs.get('lastLive');
    const ch = last && App.live.byUrl(last);
    if (ch) { $('#npName').textContent = ch.name; App.player.status('Son izlenen kanal. Oynatmak için listeden seçin.'); }
    else if (d.live.length) App.player.status(`${d.live.length} kanal hazır. İzlemek için bir kanal seçin.`);
  });

  /** Bir sürümün yeniliklerini gösterir (önce yerel sürüm notları, yoksa sürüm sayfasındaki metin). */
  App.showNotes = (version, text, updated) => {
    const e = App.changelog.find((x) => x[0] === version);
    const lines = e ? e[1] : (text || '').split('\n').map((l) => l.replace(/^[-*•]\s*/, '').trim()).filter(Boolean);
    const u = App.update || {};
    App.modal.open(
      App.el('h2', {}, updated ? `🎉 Sürüm ${version} yüklendi` : `Sürüm ${version} — yenilikler`),
      lines.length ? App.el('ul', {}, ...lines.map((l) => App.el('li', {}, l))) : App.el('p', { class: 'muted' }, 'Bu sürüm için not bulunamadı.'),
      !updated && u.status === 'ready' && App.el('div', { class: 'm-actions' },
        App.el('button', { class: 'btn primary', onclick: () => { App.modal.close(); App.installUpdate(); } }, 'Şimdi yükle')),
      App.el('p', { class: 'muted small' }, 'Tüm sürüm notları: Ayarlar → Sürüm notları'));
  };

  // Masaüstü uygulaması: sürüm bilgisi ve otomatik güncelleme
  App.update = { status: 'idle' };
  App.installUpdate = () => {
    if (App.recorder.active) App.recorder.stop();
    App.toast('Güncelleme yükleniyor. Program birkaç saniye içinde kendiliğinden yeniden açılacak.', { timeout: 0 });
    window.desktop.installUpdate();
  };
  if (window.desktop) {
    App.appVersion = await window.desktop.version();
    let announced = '', found = '';
    const onUpd = (u) => {
      App.update = u; App.emit('update', u);
      document.querySelector('.rail [data-view=settings]').classList.toggle('dot', u.status === 'ready' || u.status === 'downloading');
      if (u.status === 'downloading' && found !== u.version) {
        found = u.version;
        App.toast(`Yeni sürüm ${u.version} bulundu, arka planda indiriliyor…`, { action: 'Yenilikler', onAction: () => App.showNotes(u.version, u.notes) });
      }
      if (u.status === 'ready' && announced !== u.version) {
        announced = u.version;
        App.toast(`Sürüm ${u.version} yüklenmeye hazır.`, { action: 'Şimdi yükle', timeout: 0, onAction: () => App.installUpdate() });
      }
    };
    window.desktop.onUpdate(onUpd);
    onUpd(await window.desktop.updateState());
  }

  // Güncellemeden sonraki ilk açılışta yenilikleri göster
  const ver = App.appVersion || App.changelog[0][0], seen = App.prefs.get('seenVersion', '');
  if (seen && seen !== ver) setTimeout(() => App.showNotes(ver, '', true), 1500);
  App.prefs.set('seenVersion', ver);

  await App.net.detect();
  App.view.show(App.prefs.get('view', 'live'));
  await App.sources.init();
  if (!App.sources.lists.length) {
    const close = App.toast('Hoş geldiniz! Başlamak için bir çalma listesi ekleyin.', { action: 'Liste ekle', timeout: 0, onAction: () => App.view.show('settings') });
    App.on('lists', close);
  }
})();
