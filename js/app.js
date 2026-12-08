/* Uygulama başlangıcı. MIT Lisansı. */
'use strict';
(async () => {
  const { $ } = App;
  for (const b of document.querySelectorAll('.rail button')) {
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

  // Masaüstü uygulaması: sürüm bilgisi ve otomatik güncelleme
  App.update = { status: 'idle' };
  App.installUpdate = () => {
    if (App.recorder.active) App.recorder.stop();
    App.toast('Güncelleme yükleniyor. Program birkaç saniye içinde kendiliğinden yeniden açılacak.', { timeout: 0 });
    window.desktop.installUpdate();
  };
  if (window.desktop) {
    App.appVersion = await window.desktop.version();
    let announced = '';
    const onUpd = (u) => {
      App.update = u; App.emit('update', u);
      if (u.status === 'ready' && announced !== u.version) {
        announced = u.version;
        App.toast(`Yeni sürüm ${u.version} indirildi.`, { action: 'Yeniden başlat', timeout: 0, onAction: () => App.installUpdate() });
      }
    };
    window.desktop.onUpdate(onUpd);
    onUpd(await window.desktop.updateState());
  }

  await App.net.detect();
  App.view.show(App.prefs.get('view', 'live'));
  await App.sources.init();
  if (!App.sources.lists.length) {
    const close = App.toast('Hoş geldiniz! Başlamak için bir çalma listesi ekleyin.', { action: 'Liste ekle', timeout: 0, onAction: () => App.view.show('settings') });
    App.on('lists', close);
  }
})();
