/* Geçmiş yayın (catch-up / arşiv): rehberdeki geçmiş programı veya yayındaki programı baştan izleme. MIT Lisansı.
 * Xtream "timeshift" adresleri ve M3U catchup türleri (default, append, shift, flussonic, xc) desteklenir. */
'use strict';
(() => {
  const { $, el } = App;
  const pad = (n) => String(n).padStart(2, '0');

  /** Tarihi belirli bir saat diliminde "YYYY-MM-DD:HH-MM" biçimine çevirir (Xtream). */
  function xcTime(t, tz) {
    let f;
    try { f = new Intl.DateTimeFormat('en-GB', { timeZone: tz, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }); }
    catch { f = new Intl.DateTimeFormat('en-GB', { year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }); }
    const o = Object.fromEntries(f.formatToParts(new Date(t)).map((x) => [x.type, x.value]));
    return `${o.year}-${o.month}-${o.day}:${o.hour}-${o.minute}`;
  }

  /** catchup-source şablonundaki yer tutucuları doldurur. */
  function fill(tpl, start, end) {
    const s = Math.floor(start / 1000), e = Math.floor(end / 1000), now = Math.floor(Date.now() / 1000), d = new Date(start);
    const map = {
      utc: s, start: s, timestamp: now, lutc: now, now, utcend: e, end: e, duration: e - s, offset: now - s,
      Y: d.getFullYear(), m: pad(d.getMonth() + 1), d: pad(d.getDate()), H: pad(d.getHours()), M: pad(d.getMinutes()), S: pad(d.getSeconds()),
    };
    return tpl
      .replace(/\$?\{duration:(\d+)\}/g, (_, div) => Math.round((e - s) / Number(div)))
      .replace(/\$?\{\(b\)yyyy-MM-dd-HH-mm-ss\}/g, `${map.Y}-${map.m}-${map.d}-${map.H}-${map.M}-${map.S}`)
      .replace(/\$?\{(\w+)\}/g, (all, k) => (k in map ? map[k] : all));
  }

  const C = (App.catchup = {
    /** Bu kanalın bu programı arşivden izlenebilir mi? */
    can(ch, p) {
      if (!ch || !ch.cu || !p) return false;
      const now = Date.now();
      return p.s < now && p.s > now - ch.cu.days * 86400e3;
    },
    url(ch, start, end) {
      const cu = ch.cu, durMin = Math.max(1, Math.ceil((end - start) / 60e3));
      const m = ch.url.match(/^(https?:\/\/[^/]+)\/(?:live\/)?([^/]+)\/([^/]+)\/(\d+)(?:\.(\w+))?$/);
      if (cu.type === 'xc' || cu.xc) {
        const x = cu.xc || (m && { base: m[1], u: m[2], p: m[3], id: m[4], tz: Intl.DateTimeFormat().resolvedOptions().timeZone });
        if (x) return `${x.base}/timeshift/${x.u}/${x.p}/${durMin}/${xcTime(start, x.tz)}/${x.id}.ts`;
      }
      if (cu.type === 'flussonic' || cu.type === 'fs' || cu.type === 'flussonic-ts') {
        const s = Math.floor(start / 1000), dur = Math.floor((end - start) / 1000);
        if (/\.m3u8(\?|$)/.test(ch.url)) return ch.url.replace(/\/[^/?]*\.m3u8/, `/archive-${s}-${dur}.m3u8`);
        return ch.url.replace(/\/(mpegts|video\.ts)(\?|$)/, `/timeshift_abs-${s}.ts$2`);
      }
      if (cu.type === 'shift') return ch.url + (ch.url.includes('?') ? '&' : '?') + fill('utc={utc}&lutc={lutc}', start, end);
      if (cu.src) {
        const src = fill(cu.src, start, end);
        return /^https?:\/\//.test(src) && cu.type !== 'append' ? src : ch.url + src;
      }
      return ch.url + (ch.url.includes('?') ? '&' : '?') + fill('utc={utc}&lutc={lutc}', start, end); // en yaygın varsayılan
    },
    /** Programı başından (veya offsetMs kadar ileriden) oynatır. */
    play(ch, p, offsetMs = 0) {
      const start = Math.min(p.s + Math.max(0, offsetMs), Math.min(p.e, Date.now()) - 30e3);
      const end = Math.max(p.e, start + 60e3);
      App.player.play({ kind: 'catchup', name: `${ch.name} · ${p.t}`, url: C.url(ch, Math.max(p.s, start), end),
        logo: ch.logo, arc: { ch, p, start: Math.max(p.s, start) } });
      if (App.view.current !== 'live' && App.view.current !== 'guide') App.view.show('live');
    },
  });

  /* ---------- Geçmiş yayın çubuğu (ileri/geri sarma) ---------- */
  const bar = $('#cuBar'), video = $('#video');
  const range = bar.querySelector('input'), label = bar.querySelector('.cu-pos');
  const pos = () => { const it = App.player.item; return it && it.arc ? it.arc.start - it.arc.p.s + video.currentTime * 1000 : 0; };
  const seekTo = (ms) => { const it = App.player.item; if (it && it.arc) C.play(it.arc.ch, it.arc.p, Math.max(0, ms)); };
  function update() {
    const it = App.player.item;
    if (!it || !it.arc) return;
    const dur = it.arc.p.e - it.arc.p.s, cur = pos();
    if (!range.matches(':active')) { range.max = dur; range.value = cur; }
    label.textContent = `${App.fmtTime(it.arc.p.s + cur)}  ·  ${App.fmtDur(cur / 1000)} / ${App.fmtDur(dur / 1000)}`;
  }
  range.addEventListener('change', () => seekTo(+range.value));
  bar.querySelector('[data-j="-300"]').onclick = () => seekTo(pos() - 300e3);
  bar.querySelector('[data-j="-30"]').onclick = () => seekTo(pos() - 30e3);
  bar.querySelector('[data-j="30"]').onclick = () => seekTo(pos() + 30e3);
  bar.querySelector('[data-j="300"]').onclick = () => seekTo(pos() + 300e3);
  bar.querySelector('[data-j="live"]').onclick = () => { const it = App.player.item; if (it && it.arc) App.player.play(it.arc.ch); };
  video.addEventListener('timeupdate', update);
  App.on('play', (it) => { bar.hidden = !(it && it.kind === 'catchup'); update(); });
})();
