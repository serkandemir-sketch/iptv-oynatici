/* Uygulama başlangıcı. MIT Lisansı. */
'use strict';
(async () => {
  const { $ } = App;
  for (const b of document.querySelectorAll('.rail button')) b.onclick = () => App.view.show(b.dataset.view);
  App.on('loading', (name) => { if (!App.player.item) App.player.status(`"${name}" yükleniyor…`); });
  App.on('data', (d) => {
    if (App.player.item) return;
    const last = App.prefs.get('lastLive');
    const ch = last && App.live.byUrl(last);
    if (ch) { $('#npName').textContent = ch.name; App.player.status('Son izlenen kanal. Oynatmak için listeden seçin.'); }
    else if (d.live.length) App.player.status(`${d.live.length} kanal hazır. İzlemek için bir kanal seçin.`);
  });

  await App.net.detect();
  App.view.show(App.prefs.get('view', 'live'));
  await App.sources.init();
  if (!App.sources.lists.length) {
    const close = App.toast('Hoş geldiniz! Başlamak için bir çalma listesi ekleyin.', { action: 'Liste ekle', timeout: 0, onAction: () => App.view.show('settings') });
    App.on('lists', close);
  }
})();
