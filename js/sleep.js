/* Uyku zamanlayıcısı: seçilen süre dolunca yayın kapanır (TV'de program da kapanır). MIT Lisansı.
 * TV'de oynatıcı açıkken süreyi Android oynatıcısı izler; sarı tuşla oradan da ayarlanabilir. */
'use strict';
(() => {
  const { $, el } = App;
  const A = window.AndroidTV;
  const TV = !!(App.tv && App.tv.on);
  const STEPS = [15, 30, 45, 60, 90, 120];
  let warned = false;

  const S = (App.sleep = {
    /** Kapanma saati (ms) veya 0. */
    at() { const t = +App.prefs.get('sleepAt', 0) || 0; return t > Date.now() ? t : 0; },
    /** Kalan dakika (0: kapalı). */
    left() { const t = S.at(); return t ? Math.max(1, Math.ceil((t - Date.now()) / 60e3)) : 0; },
    set(min, quiet) {
      App.prefs.set('sleepAt', min ? Date.now() + min * 60e3 : 0);
      warned = false; draw();
      if (!quiet) App.toast(min ? `😴 Uyku zamanlayıcısı: ${min} dakika sonra kapanacak.` : '😴 Uyku zamanlayıcısı kapatıldı.');
    },
    menu() {
      const left = S.left();
      const pick = (m) => { App.modal.close(); S.set(m); };
      App.modal.open(el('h2', {}, '😴 Uyku zamanlayıcısı'),
        el('p', { class: 'small' }, left ? `${left} dakika sonra kapanacak.` : 'Seçtiğiniz süre dolunca yayın kapanır' + (TV ? ' ve MimiTV kapanır.' : '.')),
        el('div', { class: 'sleep-opts' },
          ...STEPS.map((m) => el('button', { class: 'btn', onclick: () => pick(m) }, m < 60 ? `${m} dk` : m % 60 ? `${Math.floor(m / 60)},5 saat` : `${m / 60} saat`)),
          left && el('button', { class: 'btn danger', onclick: () => pick(0) }, 'Kapat')),
        TV && el('p', { class: 'muted small' }, 'İpucu: yayın açıkken kumandanın sarı tuşuyla da ayarlanır.'));
    },
    /** Süre doldu. */
    fire() {
      App.prefs.set('sleepAt', 0); warned = false; draw();
      if (TV && A) { try { A.exitApp(); } catch {} return; }
      try { if (document.fullscreenElement) document.exitFullscreen(); } catch {}
      if (App.player.item) App.player.close();
      if (App.radio && App.radio.current) App.radio.stop();
      App.emit('sleep-fired');
      App.toast('😴 Uyku zamanlayıcısı doldu, yayın kapatıldı.', { timeout: 0 });
    },
  });

  // Düğmeler: bilgisayarda oynatıcının altında, TV'de kanal listesinin üstünde
  const btns = [];
  if (TV) {
    const b = el('button', { class: 'btn', id: 'liveSleep', title: 'Uyku zamanlayıcısı', onclick: () => S.menu() });
    $('#liveNow').after(b); btns.push(b);
  } else {
    const b = el('button', { class: 'icon', id: 'btnSleep', title: 'Uyku zamanlayıcısı', onclick: () => S.menu() }, '🌙');
    $('#btnAspect').before(b); btns.push(b);
  }
  function draw() {
    const left = S.left();
    for (const b of btns) {
      b.classList.toggle('on', !!left);
      b.title = left ? `Uyku zamanlayıcısı: ${left} dk kaldı` : 'Uyku zamanlayıcısı';
      if (TV) b.textContent = left ? `🌙 ${left} dk` : '🌙 Uyku';
    }
  }

  setInterval(() => {
    const t = S.at(), raw = +App.prefs.get('sleepAt', 0) || 0;
    if (TV && App.tv.nativeOpen) return draw(); // oynatıcı açık: süreyi o izliyor
    if (raw && !t) { if (Date.now() - raw < 120e3) return S.fire(); App.prefs.set('sleepAt', 0); } // eskiden kalmışsa sessizce sil
    if (t && !warned && t - Date.now() <= 60e3) {
      warned = true;
      App.toast('😴 Uyku zamanlayıcısı: 1 dakika sonra kapanacak.', { action: 'İptal et', timeout: 55000, onAction: () => S.set(0) });
    }
    draw();
  }, 5000);

  if (TV) {
    App.tv.addPlayExtra(() => ({ sleepAt: S.at() }));
    // Oynatıcıda sarı tuşla değiştirildiyse veya süre orada dolduysa
    App.on('native-done', (r) => {
      if (r.end === 'sleep') return S.fire();
      if (typeof r.sleepAt === 'number' && r.sleepAt !== S.at()) { App.prefs.set('sleepAt', r.sleepAt); warned = false; }
      draw();
    });
  }
  draw();
})();
