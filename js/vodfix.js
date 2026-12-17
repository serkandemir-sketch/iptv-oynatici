/* Film/dizi ses kurtarma (bilgisayar): tarayıcının çözemediği seslerde (AC-3, E-AC-3, DTS…) görüntü gelir ama ses gelmez.
   Oynatma başladıktan birkaç saniye sonra ses çözülmüyorsa yayın, programın içindeki FFmpeg üzerinden sesi
   AAC'ye çevrilerek kaldığı saniyeden yeniden açılır. Bu kipte tarayıcının kendi denetimleri yerine
   aşağıdaki çubuk kullanılır (ileri/geri sarma o saniyeden yeniden başlatır). Canlı yayınlara dokunmaz. MIT Lisansı. */
'use strict';
(() => {
  const { $, el } = App;
  if ((App.tv && App.tv.on) || window.MimiIOS || (App.phone && App.phone.on)) return;
  const P = App.player, video = P.video, wrap = video.parentElement;
  const isVod = (it) => it && (it.kind === 'movie' || it.kind === 'episode') && !it.local && !String(it.url).startsWith('blob:');

  const F = (App.vodfix = { on: false, base: 0, dur: 0, item: null, checkedFor: null, forced: new Set(JSON.parse(localStorage.getItem('iptv.vodfixUrls') || '[]')) });
  const remember = (url) => { F.forced.add(url); localStorage.setItem('iptv.vodfixUrls', JSON.stringify([...F.forced].slice(-300))); };
  const now = () => F.base + (video.currentTime || 0);

  /* ---------- Denetim çubuğu ---------- */
  const playBtn = el('button', { class: 'icon', title: 'Oynat / duraklat (Boşluk)' }, '⏸');
  const range = el('input', { type: 'range', min: '0', max: '1', step: '1', value: '0', title: 'İleri / geri sar' });
  const time = el('span', { class: 'vf-time' }, '0:00 / 0:00');
  const muteBtn = el('button', { class: 'icon', title: 'Ses (M)' }, '🔊');
  const vol = el('input', { type: 'range', min: '0', max: '1', step: '0.05', value: String(video.volume), class: 'vf-vol', title: 'Ses düzeyi' });
  const bar = el('div', { class: 'vf-bar', hidden: true },
    playBtn,
    el('button', { class: 'icon', title: '10 saniye geri', onclick: () => seek(now() - 10) }, '⟲10'),
    el('button', { class: 'icon', title: '30 saniye ileri', onclick: () => seek(now() + 30) }, '30⟳'),
    range, time, muteBtn, vol,
    el('span', { class: 'vf-tag', title: 'Bu dosyanın sesi tarayıcıda çalmadığı için program sesi dönüştürüyor' }, '🔊 ses dönüştürülüyor'));
  wrap.append(bar);
  const fmt = (s) => { s = Math.max(0, Math.floor(s || 0)); const h = Math.floor(s / 3600), m = Math.floor(s / 60) % 60, x = s % 60; return (h ? h + ':' + String(m).padStart(2, '0') : m) + ':' + String(x).padStart(2, '0'); };
  let dragging = false;
  function draw() {
    if (!F.on) return;
    playBtn.textContent = video.paused ? '▶' : '⏸';
    muteBtn.textContent = video.muted || video.volume === 0 ? '🔇' : '🔊';
    range.max = String(Math.max(1, Math.floor(F.dur || now() + 1)));
    if (!dragging) range.value = String(Math.floor(now()));
    time.textContent = `${fmt(dragging ? +range.value : now())} / ${F.dur ? fmt(F.dur) : '…'}`;
  }
  playBtn.onclick = () => (video.paused ? video.play() : video.pause()).catch?.(() => {});
  muteBtn.onclick = () => { video.muted = !video.muted; draw(); };
  vol.oninput = () => { video.volume = +vol.value; video.muted = false; draw(); };
  range.addEventListener('input', () => { dragging = true; draw(); });
  range.addEventListener('change', () => { dragging = false; seek(+range.value); });
  let hideT;
  const poke = () => { if (!F.on) return; bar.classList.add('show'); clearTimeout(hideT); hideT = setTimeout(() => !video.paused && bar.classList.remove('show'), 3000); };
  wrap.addEventListener('mousemove', poke);
  video.addEventListener('click', () => { if (F.on) { playBtn.onclick(); poke(); } });

  /* ---------- Dönüştürme kipi ---------- */
  function src(t) {
    const ua = App.prefs.get('userAgent', '');
    return 'vodfix?url=' + encodeURIComponent(F.item.url) + '&t=' + Math.floor(t) + (ua ? '&ua=' + encodeURIComponent(ua) : '');
  }
  function start(t) {
    P.destroyEngine();
    F.on = true; F.base = Math.max(0, Math.floor(t)); F.item = P.item; F.errors = 0;
    video.controls = false; bar.hidden = false; poke();
    P.note && P.note('Ses dönüştürülerek oynatılıyor (FFmpeg)');
    P.status('Ses dönüştürülerek açılıyor…');
    video.src = src(F.base);
    video.play().catch(() => {});
    draw();
  }
  function seek(t) {
    if (!F.on) return;
    if (F.dur) t = Math.min(t, F.dur - 3);
    t = Math.max(0, t);
    saveProgress(true);
    F.base = Math.floor(t);
    P.status('Sarılıyor…');
    video.src = src(F.base);
    video.play().catch(() => {});
    draw(); poke();
  }
  F.seek = seek;
  function stop() {
    if (!F.on) return;
    F.on = false; F.item = null; bar.hidden = true; video.controls = true;
  }
  async function loadInfo() {
    for (let i = 0; i < 10 && F.on && !F.dur; i++) {
      try { const j = await (await fetch('api/vodinfo?url=' + encodeURIComponent(F.item.url), { cache: 'no-store' })).json(); if (j.duration) F.dur = j.duration; F.codec = j.audio; } catch {}
      if (!F.dur) await new Promise((r) => setTimeout(r, 1000));
    }
    draw();
  }

  /* Kaldığın yerden devam: oynatıcının kendi kaydı bu kipte çalışmadığı için aynı biçimde burada tutulur */
  let lastSave = 0;
  function saveProgress(force) {
    if (!F.on || !F.dur || !F.item) return;
    const t = now(), d = F.dur, at = Date.now();
    if (!force && at - lastSave < 5000) return;
    lastSave = at;
    const all = App.prefs.get('progress', {}), k = F.item.url;
    if (t > d - 90 || t < 20) delete all[k]; else all[k] = { t, d, at };
    App.prefs.set('progress', all);
    App.emit('watched', { it: F.item, t, d });
  }

  /* ---------- Sessiz yayını algıla ---------- */
  App.on('play', (it) => {
    stop();
    F.checkedFor = null; F.dur = 0; F.probed = null;
  });
  // Sesinin çalmadığı daha önce görülen dosya doğrudan dönüştürülerek açılır (önce tarayıcıda denenip vakit kaybedilmez)
  const start0 = P.start.bind(P);
  const GOOD = /^(aac|mp3|opus|vorbis|flac)$/i; // tarayıcının çalabildiği sesler
  function startFixed(p, it) {
    const t = p.resumeFrom(it);
    p.started = true; F.checkedFor = it;
    start(t); loadInfo();
    if (t) App.toast(`Kaldığınız yerden (${App.fmtDur(t)}) devam ediliyor.`, { action: 'Baştan başla', onAction: () => seek(0) });
  }
  P.start = function () {
    const it = this.item;
    if (F.on || !isVod(it) || !App.net.useProxy || !App.net.ffmpeg || this.idx > 0) return start0();
    if (F.forced.has(it.url)) return startFixed(this, it);
    if (F.probed === it) return start0();
    // Açmadan önce ses biçimine bak: çalınamayan sesse sessiz açıp sonra dönmek yerine baştan dönüştür
    F.probed = it;
    const gen = this.gen, ua = App.prefs.get('userAgent', '');
    this.status('Ses biçimine bakılıyor…');
    Promise.race([
      fetch('api/vodprobe?url=' + encodeURIComponent(it.url) + (ua ? '&ua=' + encodeURIComponent(ua) : ''), { cache: 'no-store' }).then((r) => r.json()),
      new Promise((r) => setTimeout(() => r({}), 10000)),
    ]).catch(() => ({})).then((j) => {
      if (gen !== this.gen || this.item !== it) return;
      if (j.duration) F.dur = j.duration;
      if (j.audio && !GOOD.test(j.audio)) {
        this.note && this.note(`Ses biçimi ${j.audio.toUpperCase()}: dönüştürülerek oynatılıyor`);
        remember(it.url); return startFixed(this, it);
      }
      start0();
    });
  };
  // Oynatıcının kendi kaydı bu kipte süre bilinmediği için yanlış olabilir: kaydı burası yapar
  const save0 = P.saveProgress.bind(P);
  P.saveProgress = function (force) { return F.on ? saveProgress(force) : save0(force); };
  App.on('view', () => draw());

  video.addEventListener('loadedmetadata', () => { if (!F.on && isVod(P.item) && isFinite(video.duration)) F.dur = video.duration; });
  video.addEventListener('timeupdate', () => {
    if (F.on) { draw(); saveProgress(); return; }
    const it = P.item;
    if (!isVod(it) || F.checkedFor === it || !App.net.useProxy || !App.net.ffmpeg) return;
    if (video.paused || video.webkitAudioDecodedByteCount === undefined) return;
    F.t0 = F.t0 && F.t0.it === it ? F.t0 : { it, t: video.currentTime };
    if (video.currentTime - F.t0.t < 2.5) return;
    F.checkedFor = it;
    if (video.webkitAudioDecodedByteCount === 0 && video.webkitVideoDecodedByteCount > 0) {
      P.note && P.note('Ses çözülemedi; ses dönüştürülerek açılıyor');
      remember(it.url);
      const t = video.currentTime;
      start(t); loadInfo();
      App.toast('Bu bölümün sesi tarayıcıda çalmıyor; program sesi dönüştürüyor.', { timeout: 5000 });
    }
  });
  // Dosya hiç açılamazsa (biçim desteklenmiyor) da dönüştürmeyi dene
  video.addEventListener('error', (e) => {
    const it = P.item;
    if (F.on) {
      e.stopImmediatePropagation();
      if (++F.errors <= 3) setTimeout(() => F.on && seek(now()), 1500 * F.errors);
      else P.status('Bu dosya oynatılamadı.');
      return;
    }
    if (isVod(it) && App.net.useProxy && App.net.ffmpeg && video.error && (video.error.code === 3 || video.error.code === 4) && !F.forced.has(it.url)) {
      e.stopImmediatePropagation();
      remember(it.url);
      start(video.currentTime || P.resumeFrom(it)); loadInfo();
    }
  }, true);
  video.addEventListener('playing', () => { if (F.on) { P.status('Oynatılıyor'); F.errors = 0; draw(); } });
  video.addEventListener('pause', () => { if (F.on) { saveProgress(true); draw(); bar.classList.add('show'); } });
  video.addEventListener('volumechange', () => { if (F.on) { vol.value = String(video.volume); draw(); } });
  // Bağlantı film bitmeden koparsa kaldığı yerden yeniden bağlan (bölüm bitti sanılmasın)
  video.addEventListener('ended', (e) => {
    if (F.on && F.dur && now() < F.dur - 60 && ++F.errors <= 5) { e.stopImmediatePropagation(); P.note && P.note('Bağlantı koptu, kaldığı yerden sürdürülüyor'); seek(now()); }
  }, true);
  window.addEventListener('beforeunload', () => saveProgress(true));
  // Oynatıcı kapanınca
  const close0 = P.close.bind(P);
  P.close = function () { const r = close0(); stop(); return r; }; // kayıt, kapanırken bu kip açıkken yapılır
})();
