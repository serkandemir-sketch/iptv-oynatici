/* Altyazılar: OpenSubtitles.com'da çevrim içi arama ve bilgisayardan .srt/.vtt yükleme. MIT Lisansı. */
'use strict';
(() => {
  const { $, el } = App;
  const video = $('#video');
  const LANGS = [['tr', 'Türkçe'], ['en', 'İngilizce'], ['de', 'Almanca'], ['fr', 'Fransızca'], ['ar', 'Arapça'], ['es', 'İspanyolca'], ['ru', 'Rusça']];
  let current = null; // { label, url, shift }

  /** SRT veya VTT metnini WebVTT'ye çevirir (dosyadan yüklenenler için). */
  function toVtt(buf) {
    let text;
    try { text = new TextDecoder('utf-8', { fatal: true }).decode(buf); } catch { text = new TextDecoder('windows-1254').decode(buf); }
    text = text.replace(/^﻿/, '').replace(/\r\n?/g, '\n');
    return /^WEBVTT/.test(text) ? text : 'WEBVTT\n\n' + text.replace(/(\d{1,2}:\d{2}:\d{2}),(\d{3})/g, '$1.$2');
  }

  /** Oynatılan içerikten arama bilgisi çıkarır: ad, yıl, sezon, bölüm. */
  function guess(it) {
    let name = it.kind === 'episode' ? (it.series || it.name.split(' — ')[0]) : it.name;
    const year = (name.match(/\((19|20)\d{2}\)|\b(19|20)\d{2}\b/) || [''])[0].replace(/\D/g, '');
    name = name.replace(/\[[^\]]*\]|\([^)]*\)/g, ' ').replace(/^[A-Z]{2,3}\s*[•|:-]\s*/, '')
      .replace(/\b(19|20)\d{2}\b|\b(1080p|720p|4k|fhd|hd|tr|altyazılı|dublaj)\b/gi, ' ').replace(/\s+/g, ' ').trim();
    const m = (it.name || '').match(/S(\d+)\s*B(\d+)/i);
    return { name, year, season: it.season || (m && +m[1]) || '', episode: it.episode || (m && +m[2]) || '' };
  }

  const S = (App.subs = {
    key: () => App.prefs.get('osKey', ''),
    clear() {
      for (const t of video.querySelectorAll('track[data-sub]')) { URL.revokeObjectURL(t.src); t.remove(); }
      current = null; S.sync();
    },
    attach(vtt, label) {
      S.clear();
      const url = URL.createObjectURL(new Blob([vtt], { type: 'text/vtt' }));
      const t = el('track', { kind: 'subtitles', label, srclang: 'tr', src: url, default: '' });
      t.dataset.sub = '1';
      video.append(t);
      t.track.mode = 'showing';
      current = { label, shift: 0 };
      S.sync();
      App.toast('Altyazı eklendi: ' + label);
    },
    /** Altyazıyı ileri/geri kaydırır (saniye). */
    shift(d) {
      const t = video.querySelector('track[data-sub]'); if (!t || !t.track.cues) return;
      for (const c of t.track.cues) { c.startTime = Math.max(0, c.startTime + d); c.endTime = Math.max(0, c.endTime + d); }
      current.shift = Math.round((current.shift + d) * 10) / 10;
      S.sync();
    },
    sync() { $('#btnSubs').classList.toggle('on', !!current); const s = $('#subShift'); if (s) s.textContent = current ? `${current.shift > 0 ? '+' : ''}${current.shift} sn` : ''; },

    open() {
      const it = App.player.item; if (!it) return;
      const g = guess(it);
      const q = el('input', { value: g.name, placeholder: 'Film veya dizi adı' });
      const year = el('input', { value: g.year, placeholder: 'Yıl', style: 'width:80px' });
      const lang = el('select', {}, ...LANGS.map(([v, t]) => new Option(t, v)));
      lang.value = App.prefs.get('subLang', 'tr');
      const out = el('div', { class: 'sub-results' });
      const msg = el('p', { class: 'muted small' });
      const file = el('input', { type: 'file', accept: '.srt,.vtt,.sub,.txt', hidden: true });
      file.onchange = async () => {
        const f = file.files[0]; if (!f) return;
        S.attach(toVtt(new Uint8Array(await f.arrayBuffer())), f.name); App.modal.close();
      };

      const search = async () => {
        if (!S.key()) {
          msg.textContent = '';
          out.replaceChildren(el('p', {}, 'Çevrim içi arama için ücretsiz bir OpenSubtitles.com API anahtarı gerekir. ',
            el('a', { href: '#', onclick: (e) => { e.preventDefault(); App.modal.close(); App.view.show('settings'); setTimeout(() => $('#subsPanel') && $('#subsPanel').scrollIntoView(), 50); } }, 'Ayarlar → Altyazı'),
            ' bölümünden ekleyebilirsiniz. Bilgisayarınızdaki bir altyazı dosyasını yine de yükleyebilirsiniz.'));
          return;
        }
        App.prefs.set('subLang', lang.value);
        msg.textContent = 'Aranıyor…'; out.replaceChildren();
        const p = new URLSearchParams({ q: q.value, lang: lang.value });
        if (year.value) p.set('year', year.value);
        if (it.kind === 'episode' && g.season) { p.set('season', g.season); p.set('episode', g.episode); }
        try {
          const r = await fetch('api/subs/search?' + p, { headers: { 'x-os-key': S.key() } });
          const j = await r.json();
          if (!r.ok) throw new Error(j.error);
          msg.textContent = j.results.length ? `${j.results.length} altyazı bulundu (en çok indirilen üstte).` : 'Altyazı bulunamadı. Adı kısaltmayı, yılı silmeyi veya başka bir dili denemeyi deneyin.';
          j.results.sort((a, b) => b.downloads - a.downloads);
          out.replaceChildren(...j.results.slice(0, 40).map((s) => el('div', { class: 'line' },
            el('div', { class: 'row-text' }, el('b', {}, s.name),
              el('small', {}, [s.title, s.year, s.lang && s.lang.toUpperCase(), `${s.downloads} indirme`, s.hi && 'işitme engelli'].filter(Boolean).join(' · '))),
            el('button', { class: 'btn primary', onclick: async (e) => {
              e.target.disabled = true; e.target.textContent = 'İndiriliyor…';
              try {
                const d = await fetch('api/subs/get?id=' + s.id, { headers: { 'x-os-key': S.key() } });
                if (!d.ok) throw new Error((await d.json()).error);
                S.attach(await d.text(), s.name); App.modal.close();
              } catch (err) { msg.textContent = 'Hata: ' + err.message; e.target.disabled = false; e.target.textContent = 'Seç'; }
            } }, 'Seç'))));
        } catch (e) { msg.textContent = 'Hata: ' + (e.message || 'altyazı sunucusuna ulaşılamadı'); }
      };
      q.onkeydown = (e) => e.key === 'Enter' && search();

      App.modal.open(
        el('h2', {}, 'Altyazı'),
        current && el('div', { class: 'm-actions' },
          el('span', { class: 'muted' }, 'Etkin: ' + current.label),
          el('button', { class: 'btn', onclick: () => S.shift(-0.5) }, '−0,5 sn'),
          el('span', { id: 'subShift' }), el('button', { class: 'btn', onclick: () => S.shift(0.5) }, '+0,5 sn'),
          el('button', { class: 'btn danger', onclick: () => { S.clear(); App.modal.close(); } }, 'Altyazıyı kapat')),
        el('div', { class: 'm-actions' }, q, year, lang, el('button', { class: 'btn primary', onclick: search }, '🔍 Çevrim içi ara'),
          el('button', { class: 'btn', onclick: () => file.click() }, '📁 Dosyadan yükle'), file),
        msg, out);
      S.sync();
      search(); // anahtar yoksa nasıl ekleneceğini gösterir
    },

    panel() {
      const key = el('input', { type: 'password', value: S.key(), placeholder: 'OpenSubtitles API anahtarı', autocomplete: 'off' });
      const save = el('button', { class: 'btn primary', onclick: () => { App.prefs.set('osKey', key.value.trim()); App.toast('Altyazı ayarı kaydedildi.'); } }, 'Kaydet');
      return el('div', { class: 'panel', id: 'subsPanel' }, el('h2', {}, 'Altyazı'),
        el('p', { class: 'small' }, 'Altyazısı olmayan film ve dizilerde oynatıcıdaki CC düğmesiyle OpenSubtitles.com üzerinde çevrim içi altyazı arayabilirsiniz. Bunun için ücretsiz bir API anahtarı gerekir:'),
        el('ol', { class: 'small' },
          el('li', {}, el('a', { href: 'https://www.opensubtitles.com/tr/users/sign_up', target: '_blank' }, 'opensubtitles.com'), ' adresinde ücretsiz hesap açın.'),
          el('li', {}, el('a', { href: 'https://www.opensubtitles.com/tr/consumers', target: '_blank' }, 'API sayfasında'), ' "New consumer" ile bir anahtar oluşturun.'),
          el('li', {}, 'Anahtarı aşağıya yapıştırıp kaydedin.')),
        el('div', { class: 'm-actions' }, key, save),
        el('p', { class: 'muted small' }, 'Ücretsiz hesapla günde sınırlı sayıda altyazı indirilebilir. Bilgisayarınızdaki .srt / .vtt dosyalarını anahtarsız da yükleyebilirsiniz.'));
    },
  });

  App.on('play', (it) => { S.clear(); $('#btnSubs').hidden = !it || it.kind === 'live'; });
  $('#btnSubs').onclick = () => S.open();
})();
