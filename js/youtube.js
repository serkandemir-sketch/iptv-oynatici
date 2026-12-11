/* YouTube kısayolu. TV'de YouTube uygulamasını açar; bilgisayarda YouTube'u MimiTV'nin kendi penceresinde
 * (veya istenirse varsayılan tarayıcıda) açar. Çocuk profilinde menüde görünmez. MIT Lisansı. */
'use strict';
(() => {
  const { $, el } = App;
  const URL_YT = 'https://www.youtube.com/';
  const tv = App.tv && App.tv.on;

  function openTv() {
    const a = window.AndroidTV;
    if (a && a.openApp && a.openApp('com.google.android.youtube.tv')) return;
    if (a && a.openApp && a.openApp('com.google.android.youtube')) return;
    App.toast('YouTube uygulaması bu TV\'de bulunamadı. Google Play\'den kurabilirsiniz.');
  }

  function openDesktop() {
    const inApp = !!window.desktop; // Windows uygulaması: MimiTV penceresi açılabilir
    if (!inApp) { window.open(URL_YT, '_blank', 'noopener'); return; }
    App.modal.open(el('h2', {}, '▶️ YouTube'),
      el('div', { class: 'yt-pick' },
        el('button', { class: 'btn primary', onclick: () => { App.modal.close(); window.open(URL_YT, 'mimi-youtube'); } },
          el('b', {}, '🪟 MimiTV penceresinde aç'), el('small', {}, 'Ayrı tarayıcı gerekmez. Google hesabıyla giriş burada engellenebilir.')),
        el('button', { class: 'btn', onclick: () => { App.modal.close(); window.open(URL_YT, '_blank'); } },
          el('b', {}, '🌐 Tarayıcımda aç'), el('small', {}, 'Hesabınızla girmek, abonelikleriniz ve listeleriniz için.'))));
  }

  const btn = el('button', { id: 'railYouTube', title: 'YouTube', onclick: () => (tv ? openTv() : openDesktop()) },
    el('span', {}, '▶️'), 'YouTube');
  const s = $('#rail [data-view=downloads]') || $('#rail [data-view=settings]');
  s ? s.before(btn) : $('#rail').append(btn);
  App.youtube = { open: () => (tv ? openTv() : openDesktop()) };
})();
