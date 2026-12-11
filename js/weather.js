/* Hava durumu (bilgisayar): kenar menüde anlık sıcaklık, tıklayınca 7 günlük tahmin. MIT Lisansı.
 * Veriler Open-Meteo.com'dan (anahtar gerekmez, CC BY 4.0). TV'de şimdilik kapalı. */
'use strict';
(() => {
  if (App.tv && App.tv.on) return;
  const { $, el } = App;
  const CACHE = 'mimi-weather';
  const DEF = { name: 'İstanbul', admin: 'İstanbul', lat: 41.01, lon: 28.98 };

  // WMO hava kodları → Türkçe ad ve simge (gece için ay)
  const CODES = {
    0: ['Açık', '☀️', '🌙'], 1: ['Az bulutlu', '🌤️', '🌙'], 2: ['Parçalı bulutlu', '⛅', '☁️'], 3: ['Kapalı', '☁️', '☁️'],
    45: ['Sisli', '🌫️'], 48: ['Kırağılı sis', '🌫️'],
    51: ['Hafif çisenti', '🌦️', '🌧️'], 53: ['Çisenti', '🌦️', '🌧️'], 55: ['Yoğun çisenti', '🌧️'], 56: ['Donan çisenti', '🌧️'], 57: ['Donan çisenti', '🌧️'],
    61: ['Hafif yağmur', '🌦️', '🌧️'], 63: ['Yağmurlu', '🌧️'], 65: ['Kuvvetli yağmur', '🌧️'], 66: ['Donan yağmur', '🌧️'], 67: ['Donan yağmur', '🌧️'],
    71: ['Hafif kar', '🌨️'], 73: ['Karlı', '🌨️'], 75: ['Yoğun kar', '❄️'], 77: ['Kar taneleri', '🌨️'],
    80: ['Sağanak', '🌦️', '🌧️'], 81: ['Sağanak', '🌧️'], 82: ['Şiddetli sağanak', '⛈️'], 85: ['Kar sağanağı', '🌨️'], 86: ['Kar sağanağı', '❄️'],
    95: ['Gök gürültülü', '⛈️'], 96: ['Dolu ve fırtına', '⛈️'], 99: ['Dolu ve fırtına', '⛈️'],
  };
  const info = (c, day = 1) => { const x = CODES[c] || ['—', '🌡️']; return { text: x[0], icon: (!day && x[2]) || x[1] }; };
  const DAYS = ['Pazar', 'Pazartesi', 'Salı', 'Çarşamba', 'Perşembe', 'Cuma', 'Cumartesi'];

  const W = (App.weather = {
    base: 'https://api.open-meteo.com/v1/forecast',
    geo: 'https://geocoding-api.open-meteo.com/v1/search',
    data: null,
    city() { return App.prefs.get('weatherCity', DEF); },
    info,
    /** Tahmin (30 dakikalık önbellek; force: yeniden al). */
    async get(force) {
      const c = W.city(), key = `${c.lat},${c.lon}`;
      if (!force && W.data && W.data.key === key && Date.now() - W.data.at < 30 * 60e3) return W.data;
      if (!force) try { const x = JSON.parse(localStorage.getItem(CACHE) || 'null'); if (x && x.key === key && Date.now() - x.at < 30 * 60e3) return (W.data = x); } catch {}
      const u = `${W.base}?latitude=${c.lat}&longitude=${c.lon}&timezone=auto&forecast_days=7` +
        '&current=temperature_2m,apparent_temperature,relative_humidity_2m,weather_code,wind_speed_10m,is_day' +
        '&daily=weather_code,temperature_2m_max,temperature_2m_min,precipitation_probability_max,sunrise,sunset';
      const r = await fetch(u);
      if (!r.ok) throw new Error('HTTP ' + r.status);
      const j = await r.json();
      if (j.error) throw new Error(j.reason || 'hata');
      W.data = { key, at: Date.now(), current: j.current, daily: j.daily };
      try { localStorage.setItem(CACHE, JSON.stringify(W.data)); } catch {}
      App.emit('weather', W.data);
      return W.data;
    },
    /** Günlük tahmin satırları. */
    days(d = W.data) {
      if (!d || !d.daily) return [];
      const D = d.daily;
      return D.time.map((t, i) => {
        const dt = new Date(t + 'T12:00');
        return { date: dt, name: i === 0 ? 'Bugün' : i === 1 ? 'Yarın' : DAYS[dt.getDay()], code: D.weather_code[i],
          max: Math.round(D.temperature_2m_max[i]), min: Math.round(D.temperature_2m_min[i]), rain: D.precipitation_probability_max ? D.precipitation_probability_max[i] : null,
          sunrise: D.sunrise && D.sunrise[i], sunset: D.sunset && D.sunset[i] };
      });
    },
    /** Ayrıntı penceresi: bugün ve 7 gün, şehir değiştirme. */
    async show() {
      const body = el('div', {}, el('p', { class: 'muted' }, 'Yükleniyor…'));
      App.modal.open(el('h2', {}, `🌤️ Hava durumu · ${W.city().name}`), body,
        el('div', { class: 'm-actions' }, el('button', { class: 'btn', onclick: W.pickCity }, '📍 Şehri değiştir')),
        el('p', { class: 'muted tiny' }, 'Hava durumu verileri: Open-Meteo.com'));
      try {
        const d = await W.get();
        const c = d.current, now = info(c.weather_code, c.is_day);
        body.replaceChildren(
          el('div', { class: 'wx-now' }, el('span', { class: 'wx-big' }, now.icon),
            el('div', {}, el('b', { class: 'wx-temp' }, `${Math.round(c.temperature_2m)}°`), el('div', {}, now.text),
              el('small', { class: 'muted' }, `Hissedilen ${Math.round(c.apparent_temperature)}° · Nem %${c.relative_humidity_2m} · Rüzgâr ${Math.round(c.wind_speed_10m)} km/sa`))),
          el('div', { class: 'wx-days' }, ...W.days(d).map((x) => el('div', { class: 'wx-day' },
            el('b', {}, x.name), el('span', { class: 'wx-ico' }, info(x.code).icon), el('small', {}, info(x.code).text),
            el('div', {}, el('b', {}, `${x.max}°`), ' ', el('span', { class: 'muted' }, `${x.min}°`)),
            x.rain != null && el('small', { class: 'muted' }, `☔ %${x.rain}`)))));
      } catch (e) { body.replaceChildren(el('p', {}, 'Hava durumu alınamadı: ' + e.message)); }
    },
    /** Şehir arama ve seçme. */
    pickCity() {
      const q = el('input', { type: 'search', placeholder: 'Şehir veya ilçe yazın (ör. Kadıköy, Ankara)', style: 'flex:1' });
      const list = el('div', { class: 'wx-cities' });
      const search = async () => {
        const v = q.value.trim(); if (v.length < 2) return;
        list.replaceChildren(el('p', { class: 'muted' }, 'Aranıyor…'));
        try {
          const r = await fetch(`${W.geo}?name=${encodeURIComponent(v)}&count=10&language=tr`);
          const res = ((await r.json()).results || []);
          list.replaceChildren(...(res.length ? res.map((x) => el('button', { class: 'line wx-city', onclick: () => {
            App.prefs.set('weatherCity', { name: x.name, admin: x.admin1 || '', lat: +x.latitude.toFixed(3), lon: +x.longitude.toFixed(3) });
            W.data = null; App.modal.close(); App.toast(`📍 Hava durumu: ${x.name}`); W.refresh(true);
          } }, el('b', {}, x.name), el('small', { class: 'muted' }, [x.admin1, x.country].filter(Boolean).join(', '))))
            : [el('p', { class: 'muted' }, 'Bulunamadı.')]));
        } catch (e) { list.replaceChildren(el('p', {}, 'Arama yapılamadı: ' + e.message)); }
      };
      q.addEventListener('input', App.debounce(search, 400));
      q.addEventListener('keydown', (e) => e.key === 'Enter' && search());
      App.modal.open(el('h2', {}, '📍 Şehir seçin'), el('div', { class: 'm-actions' }, q), list);
      setTimeout(() => q.focus(), 50);
    },
    async refresh(force) {
      try { await W.get(force); } catch { chip.title = 'Hava durumu alınamadı (internet bağlantısını kontrol edin)'; if (!W.data) chip.replaceChildren(el('span', {}, '🌡️'), '–'); return; }
      draw();
    },
  });

  // Kenar menüde, simgenin altında küçük hava kutusu
  const chip = el('button', { id: 'railWeather', class: 'wx-chip', title: 'Hava durumu', onclick: () => W.show() }, el('span', {}, '🌡️'), '…');
  $('#rail .brand').after(chip);
  function draw() {
    const d = W.data; if (!d) return;
    const c = info(d.current.weather_code, d.current.is_day);
    chip.replaceChildren(el('span', {}, c.icon), `${Math.round(d.current.temperature_2m)}°`);
    chip.title = `${W.city().name}: ${c.text}, ${Math.round(d.current.temperature_2m)}°`;
  }
  W.refresh();
  setInterval(() => W.refresh(), 30 * 60e3);
})();
