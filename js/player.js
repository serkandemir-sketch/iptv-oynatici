/* Oynatıcı (HLS / MPEG-TS / doğrudan) ve canlı yayın kaydı. MIT Lisansı. */
'use strict';
(() => {
  const { $ } = App;
  const video = $('#video'), stage = $('#stage');
  const VOD_EXT = /^(mp4|mkv|avi|mov|wmv|m4v|webm|mpg|mpeg|mp3|aac|ogg)$/;

  const P = (App.player = {
    video, item: null, attempts: [], idx: 0, started: false,
    hls: null, mts: null, stallTimer: null, retries: 0,

    play(item, { theater } = {}) {
      if (!item || !item.url) return;
      if (App.recorder.active) App.recorder.stop('Yayın değiştiği için kayıt durduruldu ve kaydedildi.');
      this.destroy();
      this.item = item; this.started = false; this.retries = 0;
      this.attempts = [];
      for (const url of [item.url, ...(item.alts || [])]) {
        for (const engine of this.enginesFor(url, item)) this.attempts.push({ url, engine });
      }
      this.idx = 0;
      stage.classList.add('playing');
      const isLive = item.kind === 'live';
      stage.classList.toggle('theater', theater ?? (!isLive && App.view.current !== 'live'));
      if (isLive) {
        App.prefs.set('lastLive', item.url);
        const h = App.prefs.get('history', []).filter((u) => u !== item.url);
        App.prefs.set('history', [item.url, ...h].slice(0, 40));
      }
      this.updateInfo();
      this.start();
      App.emit('play', item);
    },

    enginesFor(url, item) {
      if (item.local || url.startsWith('blob:')) return ['native'];
      const ext = ((url.split(/[?#]/)[0].match(/\.(\w{2,5})$/) || [])[1] || '').toLowerCase();
      const hls = window.Hls && Hls.isSupported() ? 'hls' : null;
      const nhls = video.canPlayType('application/vnd.apple.mpegurl') ? 'native' : null;
      const mts = window.mpegts && mpegts.getFeatureList().mseLivePlayback ? 'mpegts' : null;
      let list;
      if (ext === 'm3u8') list = [hls, nhls];
      else if (ext === 'ts' || ext === 'flv') list = [mts, 'native'];
      else if (VOD_EXT.test(ext)) list = ['native'];
      else list = item.kind === 'live' ? [hls, mts, 'native'] : ['native', hls];
      return list.filter(Boolean);
    },

    start() {
      const a = this.attempts[this.idx];
      if (!a) return this.status('Bu yayın açılamadı.');
      this.destroyEngine();
      const src = new URL(App.net.wrap(a.url), location.href).href;
      this.status(this.idx ? 'Başka bir yöntemle deneniyor…' : 'Yükleniyor…');
      if (a.engine === 'hls') {
        const h = (this.hls = new Hls({ enableWorker: true, backBufferLength: 60, maxBufferLength: 30 }));
        h.on(Hls.Events.MANIFEST_PARSED, () => video.play().catch(() => {}));
        h.on(Hls.Events.ERROR, (_, d) => {
          if (!d.fatal) return;
          if (!this.started) return this.fail();
          if (d.type === Hls.ErrorTypes.MEDIA_ERROR) { this.status('Görüntü hatası, düzeltiliyor…'); h.recoverMediaError(); }
          else this.reconnect();
        });
        h.loadSource(src); h.attachMedia(video);
      } else if (a.engine === 'mpegts') {
        const isLive = this.item.kind === 'live';
        const type = /\.flv(\?|$)/i.test(a.url) ? 'flv' : 'mpegts';
        const m = (this.mts = mpegts.createPlayer({ type, isLive, url: src },
          { enableStashBuffer: !isLive, liveBufferLatencyChasing: isLive, lazyLoad: false, autoCleanupSourceBuffer: true }));
        m.on(mpegts.Events.ERROR, () => (this.started ? this.reconnect() : this.fail()));
        m.attachMediaElement(video); m.load();
        Promise.resolve(m.play()).catch(() => {});
      } else {
        video.src = src;
        video.play().catch(() => {});
      }
    },

    fail() {
      if (this.idx < this.attempts.length - 1) { this.idx++; this.start(); }
      else { this.destroyEngine(); this.status('Bu yayın açılamadı. Bağlantıyı veya yayın adresini kontrol edin.'); }
    },
    reconnect() {
      if (this.retries++ > 5) return this.status('Bağlantı koptu. Tekrar denemek için kanala tıklayın.');
      this.status('Bağlantı koptu, yeniden bağlanılıyor…');
      setTimeout(() => this.item && this.start(), 1500 * this.retries);
    },

    destroyEngine() {
      clearTimeout(this.stallTimer);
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
      document.title = it ? it.name + ' — IPTV Oynatıcı' : 'IPTV Oynatıcı';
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
    },
    resumeFrom(it) { const p = App.prefs.get('progress', {})[it.url]; return p ? p.t : 0; },
  });

  /* ---------- Video olayları ---------- */
  video.addEventListener('playing', () => {
    clearTimeout(P.stallTimer);
    if (!P.started && P.item) {
      P.started = true; P.retries = 0;
      const t = P.resumeFrom(P.item);
      if (t && P.item.kind !== 'live') {
        video.currentTime = t;
        App.toast(`Kaldığınız yerden (${App.fmtDur(t)}) devam ediliyor.`, { action: 'Baştan başla', onAction: () => { video.currentTime = 0; } });
      }
    }
    P.retries = 0;
    P.updateEpg();
    if (P.item && P.item.kind !== 'live') P.status('Oynatılıyor');
  });
  video.addEventListener('waiting', () => {
    if (!P.item) return;
    P.status('Arabelleğe alınıyor…');
    clearTimeout(P.stallTimer);
    if (P.item.kind === 'live' && P.started) P.stallTimer = setTimeout(() => P.reconnect(), 15000);
  });
  video.addEventListener('error', () => {
    if (!P.item || P.hls || P.mts) return;
    P.started ? P.reconnect() : P.fail();
  });
  video.addEventListener('timeupdate', () => P.saveProgress());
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
      App.toast('Kayıt başladı.');
      return true;
    },
    stop(msg) {
      if (!this.active) return;
      try { this.active.rec.stop(); } catch {}
      this.active = null; clearInterval(this.timer);
      $('#recBadge').hidden = true; $('#btnRec').classList.remove('rec-on');
      App.toast(msg || 'Kayıt İndirilenler bölümüne kaydedildi.', { action: 'Göster', onAction: () => App.view.show('downloads') });
    },
  });
})();
