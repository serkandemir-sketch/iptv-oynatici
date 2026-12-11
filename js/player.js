/* Oynatıcı (HLS / MPEG-TS / doğrudan) ve canlı yayın kaydı. MIT Lisansı. */
'use strict';
(() => {
  const { $ } = App;
  const video = $('#video'), stage = $('#stage');
  const VOD_EXT = /^(mp4|mkv|avi|mov|wmv|m4v|webm|mpg|mpeg|mp3|aac|ogg)$/;

  const ENGINE_NAME = { ffmpeg: 'FFmpeg canlı yayın motoru', hls: 'HLS (hls.js)', mpegts: 'MPEG-TS (mpegts.js)', native: 'Yerel oynatıcı' };

  /** Arabellek modları: akıcı = daha fazla arabellek, daha az takılma; düşük = daha az gecikme. */
  const bufferMode = () => 'smooth'; // ayar kaldırıldı: her zaman akıcı oynatma
  function hlsConfig() {
    const m = bufferMode();
    const policy = (ttfb, load, retries) => ({ default: {
      maxTimeToFirstByteMs: ttfb, maxLoadTimeMs: load,
      timeoutRetry: { maxNumRetry: 3, retryDelayMs: 0, maxRetryDelayMs: 0 },
      errorRetry: { maxNumRetry: retries, retryDelayMs: 1000, maxRetryDelayMs: 8000 } } });
    return {
      enableWorker: true,
      lowLatencyMode: m === 'low',
      liveSyncDurationCount: m === 'smooth' ? 4 : m === 'balanced' ? 3 : 2,
      maxBufferLength: m === 'smooth' ? 60 : m === 'balanced' ? 30 : 12,
      maxMaxBufferLength: m === 'smooth' ? 120 : 60,
      backBufferLength: 30,
      nudgeMaxRetry: 10,
      manifestLoadPolicy: policy(15000, 20000, 3),
      playlistLoadPolicy: policy(15000, 20000, 6),
      fragLoadPolicy: policy(20000, 60000, 6),
    };
  }
  function mpegtsConfig(isLive) {
    const m = bufferMode();
    const cfg = { enableWorker: true, lazyLoad: false, autoCleanupSourceBuffer: true,
      autoCleanupMaxBackwardDuration: 60, autoCleanupMinBackwardDuration: 30, fixAudioTimestampGap: true };
    if (!isLive) return { ...cfg, enableStashBuffer: true };
    if (m === 'low') return { ...cfg, enableStashBuffer: false, liveBufferLatencyChasing: true };
    if (m === 'balanced') return { ...cfg, enableStashBuffer: true, stashInitialSize: 384 * 1024,
      liveSync: true, liveSyncMaxLatency: 10, liveSyncTargetLatency: 5, liveSyncPlaybackRate: 1.05 };
    return { ...cfg, enableStashBuffer: true, stashInitialSize: 1024 * 1024 }; // akıcı: gecikme kovalama yok
  }

  const P = (App.player = {
    video, item: null, attempts: [], idx: 0, started: false,
    hls: null, mts: null, stallTimer: null, retries: 0, gen: 0, reconnectTimer: null, holdTimer: null, holding: false, cushion: 4,
    log: [], probeType: '',

    note(msg) {
      // Aynı hata art arda gelirse tek satırda sayılır; böylece ilk (asıl) hata listeden düşmez
      const t = new Date().toLocaleTimeString('tr-TR');
      if (this.lastNote === msg && this.log.length) { this.noteN = (this.noteN || 1) + 1; this.log[0] = `${t}  ${msg}  (×${this.noteN})`; return; }
      this.lastNote = msg; this.noteN = 1;
      this.log.unshift(`${t}  ${msg}`);
      this.log.length = Math.min(this.log.length, 25);
    },
    /** Görüntü öğesinin kendi hatası (MSE hatalarının asıl nedeni) bir kez yazılır. */
    mediaErr() {
      const e = video.error;
      if (e && this.lastMediaErr !== e) { this.lastMediaErr = e; this.note(`Görüntü hatası (kod ${e.code}): ${(e.message || '').slice(0, 160)}`); }
    },

    async play(item, { theater } = {}) {
      if (!item || !item.url) return;
      if (App.tv && App.tv.native && !item.local) return App.tv.play(item); // Android TV: Android'in kendi oynatıcısı
      if (App.recorder.active) App.recorder.stop('Yayın değiştiği için kayıt durduruldu ve kaydedildi.');
      this.destroy();
      const gen = ++this.gen;
      this.item = item; this.started = false; this.mediaFails = 0; this.retries = 0; this.probeType = ''; this.log = []; this.lastNote = ''; this.cushion = 4;
      stage.classList.add('playing');
      const isLive = item.kind === 'live';
      stage.classList.toggle('theater', theater ?? (!isLive && App.view.current !== 'live'));
      if (isLive) {
        App.prefs.set('lastLive', item.url);
        const h = App.prefs.get('history', []).filter((u) => u !== item.url);
        App.prefs.set('history', [item.url, ...h].slice(0, 40));
      }
      this.updateInfo();
      App.emit('play', item);

      // Canlı yayınlarda FFmpeg motoru: tek bağlantı, kopmada sessiz yeniden bağlanma, her biçim.
      if ((isLive || item.kind === 'catchup') && !item.local && App.net.useProxy && App.net.ffmpeg) {
        const urls = [item.url, ...(item.alts || [])];
        this.attempts = urls.map((url) => ({ url, engine: 'ffmpeg' }));
        for (const url of urls) for (const engine of this.enginesFor(url, item)) this.attempts.push({ url, engine });
        // HLS (.m3u8) yayınlarında önce hls.js: reklam aralarındaki çözünürlük değişimini donmadan geçer.
        // Açamazsa (ör. AC-3 ses) FFmpeg motoru devreye girer.
        if (this.extOf(item.url) === 'm3u8' && window.Hls && Hls.isSupported()) {
          const i = this.attempts.findIndex((a) => a.engine === 'hls' && a.url === item.url);
          if (i > 0) this.attempts.unshift(...this.attempts.splice(i, 1));
        }
        // Bu kanalda FFmpeg motoru daha önce görüntü hatası verdiyse önce hls.js (HLS yayınlarında çözünürlük değişimini doğru işler)
        const pref = App.prefs.get('enginePref', {})[item.url];
        if (pref) { const i = this.attempts.findIndex((a) => a.engine === pref); if (i > 0) this.attempts.unshift(...this.attempts.splice(i, 1)); }
        this.idx = 0;
        return this.start();
      }

      // Uzantısız canlı yayın adreslerinde türü önceden öğren: yanlış motorla 10 sn beklemeyi ve fazladan bağlantıyı önler.
      const urls = [item.url, ...(item.alts || [])];
      const types = {};
      for (const url of urls) {
        if (gen !== this.gen) return;
        if (!item.local && !this.extOf(url) && App.net.useProxy) {
          this.status('Yayın türü belirleniyor…');
          types[url] = await this.probe(url);
          if (gen !== this.gen) return;
          if (types[url]) { this.probeType = types[url]; this.note(`Yayın türü: ${types[url].toUpperCase()}`); break; }
        }
      }
      this.attempts = [];
      for (const url of urls) for (const engine of this.enginesFor(url, item, types[url])) this.attempts.push({ url, engine });
      this.idx = 0;
      this.start();
    },

    extOf(url) { return ((url.split(/[?#]/)[0].match(/\.(\w{2,5})$/) || [])[1] || '').toLowerCase(); },

    async probe(url) {
      try {
        const ua = App.prefs.get('userAgent', '');
        const r = await fetch('api/probe?url=' + encodeURIComponent(url) + (ua ? '&ua=' + encodeURIComponent(ua) : ''), { cache: 'no-store' });
        const j = await r.json();
        if (!j.ok) this.note(`Ön kontrol: ${j.status ? 'HTTP ' + j.status : j.error || 'yanıt yok'}`);
        return j.ok ? j.type : '';
      } catch { return ''; }
    },

    enginesFor(url, item, sniffed = '') {
      if (item.local || url.startsWith('blob:')) return ['native'];
      const ext = this.extOf(url);
      const hls = window.Hls && Hls.isSupported() ? 'hls' : null;
      const nhls = video.canPlayType('application/vnd.apple.mpegurl') ? 'native' : null;
      const mts = window.mpegts && mpegts.getFeatureList().mseLivePlayback ? 'mpegts' : null;
      const forced = 'auto';
      let list;
      if (forced === 'hls') list = [hls, nhls];
      else if (forced === 'mpegts') list = [mts];
      else if (sniffed === 'hls' || ext === 'm3u8') list = hls ? [hls] : [nhls]; // Electron'un "yerel" HLS desteği açamıyor
      else if (sniffed === 'ts' || sniffed === 'flv' || ext === 'ts' || ext === 'flv') list = [mts, 'native'];
      else if (sniffed === 'mp4' || VOD_EXT.test(ext)) list = ['native'];
      else list = item.kind === 'live' ? [mts, hls, 'native'] : ['native', hls];
      return [...new Set(list.filter(Boolean))];
    },

    start() {
      const a = this.attempts[this.idx];
      if (!a) return this.status('Bu yayın açılamadı.');
      this.destroyEngine();
      this.playStart = null; this.flowing = false;
      const gen = this.gen;
      const mine = () => gen === this.gen && this.attempts[this.idx] === a;
      const src = new URL(App.net.wrap(a.url), location.href).href;
      this.engine = a.engine;
      this.note(`Başlatılıyor: ${ENGINE_NAME[a.engine]}`);
      this.status(this.idx ? 'Başka bir yöntemle deneniyor…' : 'Yükleniyor…');
      if (a.engine === 'ffmpeg') {
        const ua = App.prefs.get('userAgent', '');
        const live = new URL('live?url=' + encodeURIComponent(a.url) + (ua ? '&ua=' + encodeURIComponent(ua) : '') +
          (this.item.kind === 'catchup' ? '&once=1' : ''), location.href).href;
        const m = (this.mts = mpegts.createPlayer({ type: 'mpegts', isLive: true, url: live }, {
          enableWorker: true, lazyLoad: false, enableStashBuffer: true, stashInitialSize: 128 * 1024,
          // Geri sarma için izlenen kısmın 15 dakikası tutulur (tarayıcının bellek sınırı kadar)
          autoCleanupSourceBuffer: true, autoCleanupMaxBackwardDuration: 900, autoCleanupMinBackwardDuration: 600,
          fixAudioTimestampGap: true,
          // Canlıya yetişme aşağıda elle yapılır: kullanıcı durdurduysa veya geri sardıysa hızlanmaz
          liveSync: false,
        }));
        m.on(mpegts.Events.ERROR, (type, detail, info) => {
          if (!mine()) return;
          this.mediaErr();
          this.note(`Hata: ${type} / ${detail}${info && info.msg ? ' — ' + info.msg : ''}`);
          // Görüntü (kod çözme) hatası tekrarlarsa ve yayın HLS ise hls.js'ye geç, kanal için hatırla
          if (type === 'MediaError' && ++this.mediaFails >= 2 && !this.reconnectTimer) {
            const i = this.attempts.findIndex((x, k) => k > this.idx && x.engine === 'hls');
            if (i > 0) {
              this.note('Görüntü hatası tekrarlandı, HLS (hls.js) ile deneniyor');
              const pref = App.prefs.get('enginePref', {}); pref[this.item.url] = 'hls'; App.prefs.set('enginePref', pref);
              this.mediaFails = 0; this.retries = 0; this.idx = i; return this.start();
            }
          }
          this.started ? this.reconnect() : this.fail();
        });
        m.on(mpegts.Events.LOADING_COMPLETE, () => {
          if (!mine()) return;
          this.note('Yayın akışı sona erdi');
          if (this.item.kind === 'catchup' && this.started) return; // geçmiş yayın bitti: arabellekteki kısım oynamaya devam eder
          this.started ? this.reconnect() : this.fail();
        });
        m.attachMediaElement(video); m.load();
        Promise.resolve(m.play()).catch(() => {});
      } else if (a.engine === 'hls') {
        const h = (this.hls = new Hls(hlsConfig()));
        h.on(Hls.Events.MANIFEST_PARSED, () => mine() && video.play().catch(() => {}));
        h.on(Hls.Events.ERROR, (_, d) => {
          if (!mine()) return;
          if (!d.fatal) { if (d.details !== 'bufferStalledError') this.note(`Uyarı: ${d.details}`); return; }
          this.note(`Hata: ${d.details}`);
          if (/IncompatibleCodecs|addCodec|bufferAddCodecError/i.test(d.details)) return this.codecError();
          if (!this.started) return this.fail();
          if (d.type === Hls.ErrorTypes.MEDIA_ERROR) { this.status('Görüntü hatası, düzeltiliyor…'); h.recoverMediaError(); }
          else this.reconnect();
        });
        h.loadSource(src); h.attachMedia(video);
      } else if (a.engine === 'mpegts') {
        const isLive = this.item.kind === 'live';
        const type = this.probeType === 'flv' || /\.flv(\?|$)/i.test(a.url) ? 'flv' : 'mpegts';
        const m = (this.mts = mpegts.createPlayer({ type, isLive, url: src }, mpegtsConfig(isLive)));
        m.on(mpegts.Events.ERROR, (type, detail, info) => {
          if (!mine()) return;
          this.mediaErr();
          this.note(`Hata: ${type} / ${detail}${info && info.msg ? ' — ' + info.msg : ''}`);
          if (/codec|unsupported/i.test(String(detail) + (info && info.msg))) return this.codecError();
          this.started ? this.reconnect() : this.fail();
        });
        if (isLive) m.on(mpegts.Events.LOADING_COMPLETE, () => {
          if (!mine()) return;
          this.note('Yayın akışı sona erdi');
          this.started ? this.reconnect() : this.fail();
        });
        m.attachMediaElement(video); m.load();
        Promise.resolve(m.play()).catch(() => {});
      } else {
        video.src = src;
        video.play().catch(() => {});
      }
    },

    codecError() {
      const a = this.attempts[this.idx];
      if (a && a.engine !== 'ffmpeg' && this.attempts.some((x, k) => k > this.idx && x.engine === 'ffmpeg')) {
        this.note('Ses/görüntü biçimi desteklenmiyor, FFmpeg motoruyla deneniyor');
        this.retries = 0; this.started = false; this.idx = this.attempts.findIndex((x, k) => k > this.idx && x.engine === 'ffmpeg');
        return this.start();
      }
      this.destroyEngine();
      this.status('Bu kanalın ses veya görüntü biçimi bu oynatıcıda desteklenmiyor (ör. AC-3 ses).');
    },
    fail() {
      if (this.idx < this.attempts.length - 1) { this.idx++; this.start(); }
      else { this.destroyEngine(); this.status('Bu yayın açılamadı. Bağlantıyı veya yayın adresini kontrol edin.'); }
    },
    reconnect() {
      if (this.reconnectTimer) return; // aynı anda gelen birden fazla hata tek yeniden bağlanma yapsın
      // Aynı yöntem görüntü veremeden iki kez koptuysa sıradaki yöntemi dene (ör. FFmpeg → tarayıcı oynatıcısı)
      const cur = this.attempts[this.idx] || {};
      // Daha önce görüntü vermiş yöntem bırakılmaz (bir hata yüzünden çalışmayan yöntemlere geçip donmasın)
      if (this.retries >= 2 && !cur.worked && this.idx < this.attempts.length - 1) {
        this.note('Bu yöntem görüntü vermedi, başka yöntem deneniyor');
        this.retries = 0; this.idx++; this.started = false;
        return this.start();
      }
      if (this.retries++ > (cur.worked ? 10 : 5)) return this.status('Bağlantı koptu. Tekrar denemek için kanala tıklayın.');
      this.status('Bağlantı koptu, yeniden bağlanılıyor…');
      this.note('Yeniden bağlanılıyor');
      const gen = this.gen;
      this.reconnectTimer = setTimeout(() => {
        this.reconnectTimer = null;
        if (gen === this.gen && this.item) this.start();
      }, Math.min(1000 * this.retries, 5000));
    },

    destroyEngine() {
      clearTimeout(this.stallTimer); clearTimeout(this.reconnectTimer); this.reconnectTimer = null;
      clearInterval(this.holdTimer); this.holdTimer = null; this.holding = false;
      if (this.hls) { this.hls.destroy(); this.hls = null; }
      if (this.mts) { try { this.mts.pause(); this.mts.unload(); this.mts.detachMediaElement(); this.mts.destroy(); } catch {} this.mts = null; }
      video.removeAttribute('src'); video.load();
    },
    destroy() { this.saveProgress(true); this.destroyEngine(); },

    close() {
      if (App.recorder.active) App.recorder.stop();
      this.destroy(); this.item = null;
      stage.classList.remove('playing', 'theater');
      this.updateInfo();
    },

    status(t) { $('#npNow').textContent = t; },

    /* ---------- Bilgi çubuğu ---------- */
    updateInfo() {
      const it = this.item;
      $('#npName').textContent = it ? it.name : 'Kanal seçilmedi';
      const logo = it && (it.logo || it.poster);
      $('#npLogo').hidden = !logo; if (logo) $('#npLogo').src = logo;
      document.title = it ? it.name + ' — MimiTV' : 'MimiTV';
      $('#btnFav').textContent = it && App.favs.has(it) ? '★' : '☆';
      $('#btnFav').classList.toggle('on', !!(it && App.favs.has(it)));
      $('#btnRec').hidden = !(it && it.kind === 'live');
      this.updateEpg();
    },
    updateEpg() {
      const it = this.item, bar = $('#npProg');
      bar.style.width = '0';
      if (!it || it.kind !== 'live' || !this.started) return;
      const { cur, next } = App.epg.nowNext(it);
      if (cur) {
        bar.style.width = Math.min(100, ((Date.now() - cur.s) / (cur.e - cur.s)) * 100) + '%';
        this.status(`${App.fmtTime(cur.s)}–${App.fmtTime(cur.e)}  ${cur.t}` + (next ? `   ·   Sonra: ${App.fmtTime(next.s)} ${next.t}` : ''));
      } else this.status('Canlı');
    },

    /* ---------- Kaldığın yerden devam ---------- */
    progressKey(it) { return it && it.kind !== 'live' && !it.local ? it.url : null; },
    saveProgress(force) {
      const k = this.progressKey(this.item);
      if (!k || !this.started || !video.duration || !isFinite(video.duration)) return;
      const now = Date.now();
      if (!force && now - (this._lastSave || 0) < 5000) return;
      this._lastSave = now;
      const all = App.prefs.get('progress', {});
      if (video.currentTime > video.duration - 90 || video.currentTime < 20) delete all[k];
      else all[k] = { t: video.currentTime, d: video.duration, at: now };
      const keys = Object.keys(all);
      if (keys.length > 400) keys.sort((a, b) => all[a].at - all[b].at).slice(0, 50).forEach((x) => delete all[x]);
      App.prefs.set('progress', all);
      App.emit('watched', { it: this.item, t: video.currentTime, d: video.duration });
    },
    resumeFrom(it) { const p = App.prefs.get('progress', {})[it.url]; return p ? p.t : 0; },
  });

  /* ---------- Canlı yayını durdur / geri sar (zaman kaydırma) ----------
   * Durdurulan veya geri sarılan canlı yayın kaldığı yerden devam eder; "CANLI" ile en güncel ana dönülür.
   * Canlı yayında birkaç saniyelik yedek (arabellek) bilerek korunur: sağlayıcıdan veri bir an gecikince
   * görüntü bu yedekten oynar ve takılmaz. Oynatıcı yalnızca yedek çok büyürse hafifçe hızlanır. */
  const TS = { behind: false };
  const liveEdge = () => (video.buffered.length ? video.buffered.end(video.buffered.length - 1) : 0);
  const lag = () => Math.max(0, liveEdge() - video.currentTime);
  const isLiveItem = () => P.item && P.item.kind === 'live' && P.started;
  P.goLive = () => { if (!video.buffered.length) return; TS.behind = false; video.currentTime = Math.max(video.buffered.start(0), liveEdge() - P.cushion); video.play().catch(() => {}); tsUi(); };
  P.rewind = (sec) => {
    if (!video.buffered.length) return;
    const min = video.buffered.start(0) + 0.5;
    video.currentTime = Math.max(min, video.currentTime - sec);
    TS.behind = true; tsUi();
  };
  function tsUi() {
    const live = isLiveItem();
    $('#btnBack').hidden = $('#btnLive').hidden = !(P.item && P.item.kind === 'live');
    const l = live ? lag() : 0;
    if (TS.behind && l < P.cushion + 4 && !video.paused) TS.behind = false;
    $('#btnLive').classList.toggle('behind', TS.behind);
    $('#btnLive').textContent = TS.behind ? `● CANLI  −${App.fmtDur(l)}` : '● CANLI';
  }
  video.addEventListener('pause', () => { if (isLiveItem() && !P.holding) { TS.behind = true; tsUi(); } });
  setInterval(() => {
    if (!isLiveItem() || video.paused) return;
    // Eskiden 8 sn'yi aşan yedek 1,1 kat hızla 3 sn'ye eritiliyordu; bu, sağlayıcıdaki her küçük gecikmede takılmaya yol açıyordu.
    const far = P.cushion + 20;
    if (!TS.behind) video.playbackRate = lag() > far ? 1.05 : lag() < far - 10 ? 1 : video.playbackRate;
    else video.playbackRate = 1;
    tsUi();
  }, 1000);
  App.on('play', () => { TS.behind = false; video.playbackRate = 1; tsUi(); });
  $('#btnBack').onclick = () => P.rewind(30);
  $('#btnLive').onclick = () => P.goLive();

  /* ---------- Video olayları ---------- */
  video.addEventListener('playing', () => {
    clearTimeout(P.stallTimer);
    if (P.item && !P.flowing && !P.holding) {
      P.flowing = true;
      const a = P.attempts[P.idx]; if (a) a.worked = true;
      // Yayın (yeniden) açılırken birkaç saniyelik yedek biriktir (en çok 5 sn bekle)
      if (P.item.kind === 'live' && aheadNow() < 3) P.hold(3, 5000);
    }
    if (!P.started && P.item) {
      P.started = true;
      const t = P.resumeFrom(P.item);
      if (t && P.item.kind !== 'live') {
        video.currentTime = t;
        App.toast(`Kaldığınız yerden (${App.fmtDur(t)}) devam ediliyor.`, { action: 'Baştan başla', onAction: () => { video.currentTime = 0; } });
      }
    }
    P.updateEpg();
    if (P.item && P.item.kind !== 'live') P.status('Oynatılıyor');
  });
  /** Canlı yayında görüntüyü kısa süre bekletip önde en az `target` saniyelik yedek biriktirir.
   *  Tarayıcı kendi hâline bırakılırsa çok az veriyle oynatmaya döner ve hemen yeniden takılır. */
  const aheadNow = () => { const b = video.buffered, t = video.currentTime; for (let i = 0; i < b.length; i++) if (b.start(i) <= t + 0.3 && b.end(i) > t) return b.end(i) - t; return 0; };
  P.hold = (target, maxWait = 30000) => {
    if (!P.item || P.holding) return;
    const gen = P.gen, t0 = Date.now();
    let lastEnd = liveEdge(), grewAt = Date.now();
    P.holding = true; clearTimeout(P.stallTimer);
    if (!video.paused) video.pause();
    const done = () => { clearInterval(P.holdTimer); P.holdTimer = null; P.holding = false; };
    clearInterval(P.holdTimer);
    P.holdTimer = setInterval(() => {
      if (gen !== P.gen || !P.item) return done();
      const b = video.buffered, t = video.currentTime;
      // Önde ayrı bir parça varsa boşluğun ötesine atla
      if (aheadNow() < 0.2) for (let i = 0; i < b.length; i++) if (b.start(i) > t && b.end(i) - b.start(i) > 0.5) { P.note('Arabellek boşluğu atlandı'); video.currentTime = b.start(i) + 0.1; break; }
      const a = aheadNow();
      if (liveEdge() > lastEnd + 0.05) { lastEnd = liveEdge(); grewAt = Date.now(); }
      P.status(`Arabelleğe alınıyor… %${Math.min(99, Math.round(a / target * 100))}`);
      if (a >= target || (Date.now() - t0 > maxWait && a > 1)) { done(); video.play().catch(() => {}); return; }
      if (Date.now() - grewAt > 12000) { done(); P.note('Yayından veri gelmiyor'); P.reconnect(); }
    }, 250);
  };
  video.addEventListener('waiting', () => {
    if (!P.item) return;
    P.status('Arabelleğe alınıyor…');
    clearTimeout(P.stallTimer);
    // Geri sarma / CANLI düğmesiyle atlama da kısa bir bekleme yaratır; bu takılma sayılmaz
    if (P.item.kind !== 'live' || !P.started || !P.flowing || P.holding || TS.behind || video.seeking) {
      if (P.item.kind === 'live' && P.started && !P.holding) { const gen = P.gen; P.stallTimer = setTimeout(() => gen === P.gen && P.reconnect(), 15000); }
      return;
    }
    // Önde yeterli veri varken durduysa sorun internet değil, kod çözücü (ör. reklam arasında çözünürlük değişimi):
    // yedeği büyütmek işe yaramaz; görüntü biraz ileri itilir.
    if (aheadNow() > 1.5) {
      const gen = P.gen, t = video.currentTime;
      P.stallTimer = setTimeout(() => {
        if (gen !== P.gen || video.currentTime > t + 0.05 || video.paused) return;
        P.note('Görüntü dondu, ileri itildi'); video.currentTime = t + 0.5;
        P.stallTimer = setTimeout(() => gen === P.gen && video.currentTime <= t + 0.6 && P.reconnect(), 8000);
      }, 1000);
      return;
    }
    // Takıldı: bir dahaki sefere daha büyük yedekle oynat (en çok 12 sn; her bekleme bu kadar sürer)
    P.cushion = Math.min(12, P.cushion + 4);
    P.note(`Takılma: yedek ${P.cushion} sn'ye çıkarıldı`);
    P.hold(P.cushion);
  });
  video.addEventListener('error', () => {
    if (!P.item || P.hls || P.mts || !video.getAttribute('src')) return;
    P.note('Hata: ' + (video.error ? 'MediaError ' + video.error.code + ' ' + (video.error.message || '') : 'bilinmiyor'));
    P.started ? P.reconnect() : P.fail();
  });
  video.addEventListener('ended', () => {
    if (P.item && P.item.kind === 'live') { P.note('Oynatıcı yayının bittiğini bildirdi'); P.reconnect(); }
  });
  video.addEventListener('timeupdate', () => {
    P.saveProgress();
    // Yeniden bağlanma sayacı yalnızca görüntü gerçekten ilerleyince sıfırlanır (0:00'da takılan yayın döngüye girmesin)
    if (P.playStart == null) P.playStart = video.currentTime;
    else if (P.retries && video.currentTime - P.playStart > 5) P.retries = 0;
  });
  video.addEventListener('pause', () => P.saveProgress(true));
  setInterval(() => P.updateEpg(), 30000);
  App.on('epg', () => P.updateEpg());
  App.on('favs', () => P.updateInfo());

  /* ---------- Düğmeler ---------- */
  $('#btnFav').onclick = () => { if (P.item) App.favs.toggle(P.item); };
  $('#btnTheater').onclick = () => {
    if (!P.item && App.view.current !== 'live') return;
    stage.classList.toggle('theater');
  };
  $('#btnClose').onclick = () => {
    if (stage.classList.contains('theater') && App.view.current === 'live') stage.classList.remove('theater');
    else P.close();
  };
  $('#btnPip').onclick = async () => {
    try {
      if (document.pictureInPictureElement) await document.exitPictureInPicture();
      else await video.requestPictureInPicture();
    } catch { App.toast('Resim içinde resim bu tarayıcıda desteklenmiyor.'); }
  };
  /* ---------- Görüntü oranı / yakınlaştırma ---------- */
  // auto: olduğu gibi · fill: ekranı doldur (kenarlar kırpılır) · stretch: uzat · 16:9 ve 4:3: o orana zorla
  const ASPECTS = [['auto', 'Otomatik'], ['fill', 'Ekranı doldur'], ['stretch', 'Uzat'], ['16:9', '16:9'], ['4:3', '4:3']];
  App.aspects = ASPECTS;
  function applyAspect() {
    const m = App.prefs.get('aspect', 'auto');
    const forced = m === '16:9' || m === '4:3';
    video.style.objectFit = m === 'fill' ? 'cover' : m === 'stretch' || forced ? 'fill' : 'contain';
    video.style.width = video.style.height = video.style.margin = '';
    if (forced && !document.fullscreenElement) {
      // Oynatıcı kutusunu istenen oranda küçült, görüntü bu kutuya gerilir
      const wrap = video.parentElement, W = wrap.clientWidth, H = wrap.clientHeight, t = m === '16:9' ? 16 / 9 : 4 / 3;
      if (W && H) {
        const [w, h] = t > W / H ? [W, W / t] : [H * t, H];
        video.style.width = Math.round(w) + 'px'; video.style.height = Math.round(h) + 'px'; video.style.margin = 'auto';
      }
    }
    const b = $('#btnAspect'); if (b) { b.classList.toggle('on', m !== 'auto'); b.title = 'Görüntü: ' + (ASPECTS.find((x) => x[0] === m) || ASPECTS[0])[1] + ' (Z)'; }
  }
  P.setAspect = (m) => { App.prefs.set('aspect', m); applyAspect(); };
  P.cycleAspect = () => {
    const i = ASPECTS.findIndex((x) => x[0] === App.prefs.get('aspect', 'auto'));
    const [m, name] = ASPECTS[(i + 1) % ASPECTS.length];
    P.setAspect(m); App.toast('Görüntü: ' + name, { timeout: 1800 });
  };
  $('#btnAspect').onclick = () => P.cycleAspect();
  video.addEventListener('loadedmetadata', applyAspect);
  video.addEventListener('resize', applyAspect);
  new ResizeObserver(() => applyAspect()).observe(video.parentElement);
  document.addEventListener('fullscreenchange', applyAspect);
  applyAspect();

  /* ---------- Yayın bilgisi (tanılama) ---------- */
  let diagTimer = 0, ffLog = [];
  const pullFfLog = () => P.engine === 'ffmpeg' && fetch('api/livelog', { cache: 'no-store' }).then((r) => r.json()).then((l) => { ffLog = l; }).catch(() => {});
  function diagText() {
    const it = P.item;
    if (!it) return 'Oynatılan yayın yok.';
    const L = [];
    const buf = (() => { const b = video.buffered; for (let i = 0; i < b.length; i++) if (b.start(i) <= video.currentTime + 0.5 && b.end(i) >= video.currentTime) return (b.end(i) - video.currentTime).toFixed(1) + ' sn'; return '0 sn'; })();
    const q = video.getVideoPlaybackQuality ? video.getVideoPlaybackQuality() : null;
    let vc = '', ac = '', speed = '';
    if (P.hls) {
      const lv = P.hls.levels && P.hls.levels[P.hls.currentLevel];
      if (lv) { vc = lv.videoCodec || ''; ac = lv.audioCodec || ''; }
      if (P.hls.bandwidthEstimate) speed = (P.hls.bandwidthEstimate / 1e6).toFixed(1) + ' Mbit/sn (tahmini)';
    }
    if (P.mts) {
      const mi = P.mts.mediaInfo || {}, st = P.mts.statisticsInfo || {};
      vc = mi.videoCodec || ''; ac = mi.audioCodec || '';
      if (st.speed) speed = (st.speed * 8 / 1000).toFixed(1) + ' Mbit/sn';
    }
    L.push(`Kanal:        ${it.name}`);
    L.push(`Motor:        ${ENGINE_NAME[P.engine] || '—'}${P.probeType ? '  (algılanan tür: ' + P.probeType.toUpperCase() + ')' : ''}`);
    L.push(`Bağlantı:     ${App.net.useProxy ? 'yerel sunucu üzerinden' : 'doğrudan'}`);
    L.push(`Arabellek:    ${buf}${it.kind === 'live' ? '  (hedef yedek: ' + P.cushion + ' sn)' : ''}`);
    L.push(`Çözünürlük:   ${video.videoWidth ? video.videoWidth + '×' + video.videoHeight : '—'}`);
    L.push(`Kodek:        ${[vc, ac].filter(Boolean).join(' / ') || '—'}`);
    if (speed) L.push(`İndirme hızı: ${speed}`);
    if (q) L.push(`Düşen kare:   ${q.droppedVideoFrames} / ${q.totalVideoFrames}`);
    L.push(`Durum:        ${video.paused ? 'duraklatıldı' : video.readyState < 3 ? 'arabelleğe alınıyor' : 'oynatılıyor'} · yeniden bağlanma: ${P.retries}`);
    L.push(`Adres türü:   ${P.extOf(it.url) ? '.' + P.extOf(it.url) : 'uzantısız'}`);
    if (P.log.length) L.push('', 'Son olaylar:', ...P.log);
    if (P.engine === 'ffmpeg' && ffLog.length) L.push('', 'FFmpeg:', ...ffLog.slice(0, 8));
    return L.join('\n');
  }
  const diagShow = (on) => {
    $('#diag').hidden = !on; $('#btnInfo').classList.toggle('on', on);
    clearInterval(diagTimer);
    if (on) { const f = () => { pullFfLog(); $('#diagText').textContent = diagText(); }; f(); diagTimer = setInterval(f, 1000); }
  };
  $('#btnInfo').onclick = () => diagShow($('#diag').hidden);
  $('#diagClose').onclick = () => diagShow(false);
  $('#diagCopy').onclick = () => navigator.clipboard.writeText(diagText()).then(() => App.toast('Yayın bilgisi kopyalandı.'), () => App.toast('Kopyalanamadı.'));

  $('#btnRec').onclick = () => (App.recorder.active ? App.recorder.stop() : App.recorder.start());

  /* ---------- Canlı yayın kaydı ---------- */
  const R = (App.recorder = {
    active: null,
    start({ scheduled = false, label, stopAt } = {}) {
      const it = P.item;
      if (!it || !P.started) { App.toast('Kayda başlamak için önce yayın açılmalı.'); return false; }
      if (this.active) return false;
      const capture = video.captureStream || video.mozCaptureStream;
      if (!capture || !window.MediaRecorder) { App.toast('Bu tarayıcı kayıt yapmayı desteklemiyor.'); return false; }
      let rec, mime;
      try {
        const stream = capture.call(video);
        mime = ['video/mp4;codecs=avc1.42E01E,mp4a.40.2', 'video/webm;codecs=vp9,opus', 'video/webm;codecs=vp8,opus', 'video/webm']
          .find((t) => MediaRecorder.isTypeSupported(t)) || '';
        rec = new MediaRecorder(stream, mime ? { mimeType: mime, videoBitsPerSecond: 5e6 } : undefined);
        const chunks = [];
        rec.ondataavailable = (e) => e.data && e.data.size && chunks.push(e.data);
        rec.onstop = () => {
          const type = rec.mimeType || mime || 'video/webm';
          const blob = new Blob(chunks, { type });
          if (blob.size) App.downloads.saveBlob({ name: label || `${it.name} — ${App.fmtDay(Date.now())} ${App.fmtTime(this._started)}`,
            kind: 'recording', blob, poster: it.logo || '' });
        };
        rec.start(2000);
      } catch (e) {
        App.toast('Bu yayın kaydedilemiyor (' + (e.name === 'SecurityError' ? 'yayın sunucusu izin vermiyor; programı "node server.js" ile başlatın' : e.message) + ').');
        return false;
      }
      this._started = Date.now();
      this.active = { rec, scheduled, stopAt, url: it.url };
      $('#recBadge').hidden = false; $('#btnRec').classList.add('rec-on');
      this.timer = setInterval(() => {
        $('#recBadge span').textContent = App.fmtDur((Date.now() - this._started) / 1000);
        if (this.active && this.active.stopAt && Date.now() >= this.active.stopAt) this.stop('Zamanlanmış kayıt tamamlandı.');
      }, 1000);
      App.toast('Kayıt başladı.'); App.emit('recording', true);
      return true;
    },
    stop(msg) {
      if (!this.active) return;
      try { this.active.rec.stop(); } catch {}
      this.active = null; clearInterval(this.timer);
      $('#recBadge').hidden = true; $('#btnRec').classList.remove('rec-on'); App.emit('recording', false);
      App.toast(msg || 'Kayıt İndirilenler bölümüne kaydedildi.', { action: 'Göster', onAction: () => App.view.show('downloads') });
    },
  });
})();
