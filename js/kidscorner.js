/* Çocuk köşesi (bilgisayar): kumanda/fare ile oynanan eğitici oyunlar (hafıza, sayılar, harfler, renkler)
 * ve uyku öncesi "Ninni ve masal" modu (program içinde üretilen ninniler, yağmur/deniz sesi, uyku radyosu,
 * sesli okunan masallar). MIT Lisansı. TV'de şimdilik kapalı. */
'use strict';
(() => {
  if (App.tv && App.tv.on) return;
  const { $, el } = App;
  const rnd = (n) => Math.floor(Math.random() * n);
  const shuffle = (a) => { a = a.slice(); for (let i = a.length - 1; i > 0; i--) { const j = rnd(i + 1); [a[i], a[j]] = [a[j], a[i]]; } return a; };
  const pick = (a) => a[rnd(a.length)];
  const upper = (s) => s.toLocaleUpperCase('tr');

  /* ---------- Ses: konuşma (Türkçe ses varsa) ve küçük efektler ---------- */
  let trVoice = null;
  const pickVoice = () => { try { trVoice = speechSynthesis.getVoices().find((v) => /^tr/i.test(v.lang)) || null; } catch {} };
  if ('speechSynthesis' in window) { pickVoice(); speechSynthesis.addEventListener('voiceschanged', pickVoice); }
  const voiceOn = () => App.prefs.get('kidsVoice', true);
  /** Türkçe okur; Türkçe ses yoksa veya kapalıysa hemen biter. */
  const say = (t, rate = 0.95) => new Promise((res) => {
    if (!trVoice || !voiceOn()) return res(false);
    try {
      speechSynthesis.cancel();
      const u = new SpeechSynthesisUtterance(t); u.voice = trVoice; u.lang = trVoice.lang; u.rate = rate; u.pitch = 1.1;
      u.onend = () => res(true); u.onerror = () => res(false);
      speechSynthesis.speak(u);
    } catch { res(false); }
  });
  const hush = () => { try { speechSynthesis.cancel(); } catch {} };

  let ac = null;
  const actx = () => { ac ||= new (window.AudioContext || window.webkitAudioContext)(); if (ac.state === 'suspended') ac.resume(); return ac; };
  function tone(freq, t0, dur, { type = 'sine', vol = 0.2, dest = null } = {}) {
    const c = actx(), o = c.createOscillator(), g = c.createGain();
    o.type = type; o.frequency.value = freq;
    g.gain.setValueAtTime(0.0001, t0); g.gain.linearRampToValueAtTime(vol, t0 + 0.015); g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
    o.connect(g).connect(dest || c.destination); o.start(t0); o.stop(t0 + dur + 0.05);
  }
  const sfx = {
    ok() { const t = actx().currentTime; [523, 659, 784, 1047].forEach((f, i) => tone(f, t + i * 0.09, 0.4, { type: 'triangle', vol: 0.16 })); },
    no() { const t = actx().currentTime; tone(240, t, 0.22, { type: 'triangle', vol: 0.14 }); tone(190, t + 0.14, 0.3, { type: 'triangle', vol: 0.14 }); },
    flip() { tone(900, actx().currentTime, 0.07, { vol: 0.06 }); },
  };

  /* ---------- Sayfa ---------- */
  const view = el('section', { class: 'view', id: 'view-kidsc' });
  const bar = el('div', { class: 'toolbar' });
  const stage = el('div', { class: 'kc' });
  view.append(bar, stage);
  $('main.views').append(view);
  const railBtn = el('button', { 'data-view': 'kidsc' }, el('span', {}, '🧸'), 'Çocuk köşesi');
  $('.rail [data-view=downloads]').before(railBtn);

  let game = null; // { name, stop() }
  function header(title) {
    const v = el('button', { class: 'btn', title: 'Sesli anlatım', onclick: () => { App.prefs.set('kidsVoice', !voiceOn()); header(title); } }, voiceOn() ? '🔊 Ses açık' : '🔇 Ses kapalı');
    bar.replaceChildren(...[game ? el('button', { class: 'btn', onclick: home }, '‹ Oyunlar') : null, el('h2', {}, title), v,
      voiceOn() && !trVoice && el('span', { class: 'muted small' }, 'Sesli anlatım için Windows\'ta Türkçe konuşma sesi gerekir (Ayarlar → Saat ve dil → Konuşma).')].filter(Boolean));
  }
  const GAMES = [
    ['memory', '🃏', 'Hafıza oyunu', 'Aynı hayvanları eşleştir'],
    ['numbers', '🔢', 'Sayılar', 'Kaç tane var? Say bakalım'],
    ['letters', '🔤', 'Harfler', 'Hangi harfle başlıyor?'],
    ['colors', '🎨', 'Renkler', 'Doğru rengi bul'],
    ['night', '🌙', 'Ninni ve masal', 'Uyku vakti: ninni, masal, yağmur sesi'],
  ];
  function home() {
    if (game) { game.stop && game.stop(); game = null; }
    hush();
    header('🧸 Çocuk köşesi');
    stage.replaceChildren(el('div', { class: 'kc-tiles' }, ...GAMES.map(([k, ico, name, sub]) => el('button', { class: 'kc-tile kc-' + k, onclick: () => start(k) },
      el('span', { class: 'kc-ico' }, ico), el('b', {}, name), el('small', {}, sub)))));
  }
  function start(k) {
    if (k === 'night') return Night.open();
    game = { name: k };
    ({ memory, numbers, letters, colors })[k]();
  }
  App.on('view', (v) => { if (v === 'kidsc') home(); else if (game) { game.stop && game.stop(); game = null; hush(); } });

  /** Kutlama: yıldızlar ve "Aferin!" */
  function celebrate(msg, again) {
    sfx.ok();
    const box = el('div', { class: 'kc-win' },
      ...Array.from({ length: 26 }, () => el('i', { style: `left:${rnd(100)}%;animation-delay:${(Math.random() * 0.8).toFixed(2)}s;font-size:${20 + rnd(26)}px` }, pick(['⭐', '🌟', '🎉', '✨', '🎈', '💖']))),
      el('div', { class: 'kc-win-box' }, el('div', { class: 'kc-big' }, '🏆'), el('h2', {}, 'Aferin!'), el('p', {}, msg),
        el('div', { class: 'm-actions' }, el('button', { class: 'btn primary', onclick: again }, '🔁 Tekrar oyna'), el('button', { class: 'btn', onclick: home }, 'Oyunlar'))));
    stage.append(box);
    say('Aferin! ' + msg);
  }
  /** Soru-cevap oyunları için ortak düzen: soru alanı, seçenekler, 10 yıldızlık ilerleme. */
  function quiz(title, round) {
    let stars = 0;
    header(title);
    const q = el('div', { class: 'kc-q' }), opts = el('div', { class: 'kc-opts' }), prog = el('div', { class: 'kc-stars' });
    stage.replaceChildren(el('div', { class: 'kc-quiz' }, prog, q, opts));
    const drawStars = () => prog.replaceChildren(...Array.from({ length: 10 }, (_, i) => el('span', { class: i < stars ? 'on' : '' }, '★')));
    let alive = true;
    game.stop = () => { alive = false; };
    function next() {
      if (!alive) return;
      drawStars();
      const r = round();
      q.replaceChildren(...r.show);
      say(r.ask);
      opts.replaceChildren(...r.options.map((o) => {
        const b = el('button', { class: 'kc-opt', style: o.style || '', onclick: async () => {
          if (b.disabled) return;
          if (o.ok) {
            for (const x of opts.children) x.disabled = true;
            b.classList.add('right'); sfx.ok(); stars++; drawStars();
            if (r.reveal) q.replaceChildren(...r.reveal);
            await Promise.all([say(r.praise), new Promise((s) => setTimeout(s, 1300))]);
            if (!alive) return;
            if (stars >= 10) { stars = 0; celebrate('10 yıldız topladın!', () => { stage.querySelector('.kc-win').remove(); next(); }); return; }
            next();
          } else { b.classList.add('wrong'); b.disabled = true; sfx.no(); say('Tekrar dene'); }
        } }, o.label);
        return b;
      }));
    }
    next();
  }

  /* ---------- Hafıza oyunu ---------- */
  const ANIMALS = [['🐶', 'Köpek'], ['🐱', 'Kedi'], ['🐭', 'Fare'], ['🐰', 'Tavşan'], ['🦊', 'Tilki'], ['🐻', 'Ayı'], ['🐼', 'Panda'], ['🐨', 'Koala'],
    ['🐯', 'Kaplan'], ['🦁', 'Aslan'], ['🐮', 'İnek'], ['🐸', 'Kurbağa'], ['🐵', 'Maymun'], ['🐔', 'Tavuk'], ['🐧', 'Penguen'], ['🐢', 'Kaplumbağa'],
    ['🦋', 'Kelebek'], ['🐘', 'Fil'], ['🦒', 'Zürafa'], ['🐙', 'Ahtapot']];
  function memory(level = App.prefs.get('memLevel', 'kolay')) {
    App.prefs.set('memLevel', level);
    const pairs = { kolay: 6, orta: 8, zor: 12 }[level];
    const cards = shuffle(shuffle(ANIMALS).slice(0, pairs).flatMap((a) => [a, a]));
    let open = [], found = 0, moves = 0, lock = false;
    header('🃏 Hafıza oyunu');
    const info = el('div', { class: 'kc-info' });
    const lv = el('div', { class: 'tabs' }, ...[['kolay', 'Kolay'], ['orta', 'Orta'], ['zor', 'Zor']].map(([k, n]) => el('button', { class: 'btn' + (k === level ? ' on' : ''), onclick: () => memory(k) }, n)));
    const grid = el('div', { class: 'kc-mem', style: `grid-template-columns:repeat(${pairs === 12 ? 6 : 4}, 1fr)` });
    const drawInfo = () => info.replaceChildren(el('span', {}, `Hamle: ${moves}`), el('span', {}, `Bulunan: ${found} / ${pairs}`));
    cards.forEach(([ico, name], i) => {
      const c = el('button', { class: 'mem-card', 'data-i': i }, el('span', { class: 'back' }, '🐾'), el('span', { class: 'front' }, ico));
      c.onclick = () => {
        if (lock || c.classList.contains('open')) return;
        c.classList.add('open'); sfx.flip(); open.push([c, name]);
        if (open.length < 2) return;
        moves++;
        const [[a, na], [b, nb]] = open; open = [];
        if (na === nb) {
          found++; a.classList.add('done'); b.classList.add('done'); sfx.ok(); say(na); drawInfo();
          if (found === pairs) setTimeout(() => celebrate(`${moves} hamlede hepsini buldun!`, () => memory(level)), 700);
        } else { lock = true; drawInfo(); setTimeout(() => { a.classList.remove('open'); b.classList.remove('open'); lock = false; }, 950); }
      };
      grid.append(c);
    });
    drawInfo();
    stage.replaceChildren(el('div', { class: 'kc-memwrap' }, el('div', { class: 'kc-row' }, lv, info), grid));
    say('Aynı hayvanları bul!');
  }

  /* ---------- Sayılar ---------- */
  const THINGS = [['🍎', 'elma'], ['🍌', 'muz'], ['🍓', 'çilek'], ['🎈', 'balon'], ['⭐', 'yıldız'], ['🐟', 'balık'], ['🚗', 'araba'], ['🌸', 'çiçek'], ['🐥', 'civciv'], ['🍪', 'kurabiye']];
  const NUMS = ['', 'bir', 'iki', 'üç', 'dört', 'beş', 'altı', 'yedi', 'sekiz', 'dokuz', 'on'];
  function numbers() {
    let last = 0;
    quiz('🔢 Sayılar', () => {
      let n; do n = 1 + rnd(10); while (n === last); last = n;
      const [ico, name] = pick(THINGS);
      const set = new Set([n]); while (set.size < 3) { const x = 1 + rnd(10); if (Math.abs(x - n) <= 3) set.add(x); }
      return {
        show: [el('div', { class: 'kc-things' }, ...Array.from({ length: n }, () => el('span', {}, ico))), el('p', { class: 'kc-ask' }, `Kaç tane ${name} var?`)],
        ask: `Kaç tane ${name} var?`,
        options: [...set].sort((a, b) => a - b).map((x) => ({ label: String(x), ok: x === n })),
        praise: `Evet! ${NUMS[n]} tane ${name}.`,
      };
    });
  }

  /* ---------- Harfler ---------- */
  const WORDS = [['Arı', '🐝'], ['Balık', '🐟'], ['Civciv', '🐥'], ['Çilek', '🍓'], ['Dondurma', '🍦'], ['Elma', '🍎'], ['Fil', '🐘'], ['Gemi', '🚢'],
    ['Havuç', '🥕'], ['İnek', '🐄'], ['Kedi', '🐱'], ['Limon', '🍋'], ['Muz', '🍌'], ['Otobüs', '🚌'], ['Ördek', '🦆'], ['Penguen', '🐧'],
    ['Roket', '🚀'], ['Saat', '⏰'], ['Şemsiye', '☂️'], ['Tavşan', '🐰'], ['Uçak', '✈️'], ['Üzüm', '🍇'], ['Yıldız', '⭐'], ['Zürafa', '🦒']];
  const LETTERS = [...'ABCÇDEFGHIİJKLMNOÖPRSŞTUÜVYZ'];
  function letters() {
    let last = '';
    quiz('🔤 Harfler', () => {
      let w; do w = pick(WORDS); while (w[0] === last); last = w[0];
      const [word, ico] = w, L = upper(word[0]);
      const set = new Set([L]); while (set.size < 3) set.add(pick(LETTERS));
      const rest = upper(word.slice(1));
      return {
        show: [el('div', { class: 'kc-pic' }, ico), el('div', { class: 'kc-word' }, el('span', { class: 'gap' }, '?'), rest), el('p', { class: 'kc-ask' }, 'Hangi harfle başlıyor?')],
        reveal: [el('div', { class: 'kc-pic' }, ico), el('div', { class: 'kc-word' }, el('span', { class: 'gap got' }, L), rest)],
        ask: `${word}. Hangi harfle başlıyor?`,
        options: shuffle([...set]).map((x) => ({ label: x, ok: x === L })),
        praise: `${L} harfi! ${word}.`,
      };
    });
  }

  /* ---------- Renkler ---------- */
  const COLORS = [['kırmızı', '#ef4444'], ['mavi', '#3b82f6'], ['sarı', '#facc15'], ['yeşil', '#22c55e'], ['turuncu', '#f97316'], ['mor', '#a855f7'],
    ['pembe', '#f472b6'], ['kahverengi', '#8b5a2b'], ['siyah', '#111111'], ['beyaz', '#ffffff']];
  function colors() {
    let last = '';
    quiz('🎨 Renkler', () => {
      const opts = shuffle(COLORS).slice(0, 4);
      let ans = pick(opts); if (ans[0] === last) ans = opts.find((c) => c !== ans); last = ans[0];
      return {
        show: [el('div', { class: 'kc-pic' }, '🎨'), el('p', { class: 'kc-ask' }, `Hangisi ${ans[0]}?`)],
        ask: `Hangisi ${ans[0]}?`,
        options: opts.map(([n, c]) => ({ label: '', ok: n === ans[0], style: `background:${c}` })),
        praise: `Evet, bu ${ans[0]}!`,
      };
    });
  }

  /* ---------- Ninni ve masal ---------- */
  const STORIES = [
    ['Mimi ve Uykucu Ay', [
      'Bir varmış, bir yokmuş. Pembe kulaklı, kocaman gözlü Mimi adında küçük bir kedi varmış.',
      'Mimi her akşam pencerenin önüne oturur, gökyüzündeki Ay\'a bakarmış.',
      'Bir gece Ay çok yorgun görünüyormuş. Esneyip duruyormuş.',
      '"Ay Dede, neden bu kadar uykulusun?" diye sormuş Mimi.',
      '"Bütün gece dünyayı aydınlattım, küçük kedi" demiş Ay. "Şimdi biraz dinlenmem lazım."',
      'Mimi, Ay\'a yardım etmek istemiş. Yıldızları tek tek çağırmış.',
      '"Yıldızlar, bu gece Ay\'ın yerine siz parlayın" demiş.',
      'Yıldızlar göz kırpmış, gökyüzü minicik ışıklarla dolmuş.',
      'Ay gülümsemiş, bulutlardan yumuşacık bir yorgana sarılıp uyumuş.',
      'Mimi de sepetine kıvrılmış. Patilerini yanağının altına koymuş.',
      'Yıldızlar ikisine de ninni söylemiş: "Uyu küçük kedi, uyu güzel Ay."',
      'Ve hepsi tatlı tatlı rüyalara dalmış. İyi geceler.',
    ]],
    ['Pofuduk Bulut', [
      'Gökyüzünde Pofuduk adında, pamuk gibi yumuşak küçük bir bulut yaşarmış.',
      'Pofuduk bütün gün rüzgârla birlikte uçar, tarlaların, denizlerin üstünden geçermiş.',
      'Bir gün aşağıda susuz kalmış küçük bir çiçek görmüş.',
      '"Merak etme" demiş Pofuduk. "Sana birkaç damla yağmur getireyim."',
      'Pıt, pıt, pıt... Minik damlalar çiçeğin yapraklarına düşmüş.',
      'Çiçek başını kaldırmış, rengârenk açmış ve teşekkür etmiş.',
      'Akşam olunca güneş batmış, gökyüzü turuncuya, sonra mora boyanmış.',
      'Pofuduk yorulmuş. Dağın tepesine konup dinlenmeye karar vermiş.',
      'Rüzgâr ona hafifçe esmiş, yıldızlar başucunda parlamış.',
      'Pofuduk gözlerini kapatmış ve yağmur kokulu güzel rüyalar görmüş.',
      'Sen de gözlerini kapat, Pofuduk gibi yumuşacık uyu. İyi geceler.',
    ]],
    ['Ormanın En Sessiz Gecesi', [
      'Yeşil bir ormanda bütün hayvanlar akşam olunca evlerine dönermiş.',
      'Tavşan yuvasına girmiş, havuçlarını sayıp yatağına uzanmış.',
      'Sincap ağacın kovuğunda fındıklarını yastık yapmış.',
      'Küçük ayı, annesine sarılmış. "Anne, bana bir ninni söyler misin?" demiş.',
      'Anne ayı gülümsemiş ve kısık sesle mırıldanmaya başlamış.',
      'Baykuş ağacın tepesinden "Hu hu" diye ormanı kontrol etmiş: herkes güvendeymiş.',
      'Ateşböcekleri minik fenerlerini yakıp yolları aydınlatmış.',
      'Dere usul usul akmış, yapraklar hışır hışır sallanmış.',
      'Ormanda sadece yumuşak sesler kalmış: rüzgâr, dere ve ninni.',
      'Küçük ayı esnemiş, gözleri yavaş yavaş kapanmış.',
      'O gece orman, dünyanın en sessiz ve en huzurlu yeri olmuş. İyi geceler.',
    ]],
  ];
  // Küçük yıldız (geleneksel, telifsiz ezgi): [nota, vuruş]
  const TWINKLE = 'C4 C4 G4 G4 A4 A4 G4:2 F4 F4 E4 E4 D4 D4 C4:2 G4 G4 F4 F4 E4 E4 D4:2 G4 G4 F4 F4 E4 E4 D4:2 C4 C4 G4 G4 A4 A4 G4:2 F4 F4 E4 E4 D4 D4 C4:3'
    .split(' ').map((x) => { const [n, b] = x.split(':'); return [n, +(b || 1)]; });
  const freq = (n) => { const i = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 }[n[0]], o = +n.slice(-1); return 440 * 2 ** ((i + (o + 1) * 12 - 69) / 12); };

  const Night = (() => {
    let ov = null, master = null, nodes = [], timers = [], endAt = 0, endT = 0, idleT = 0, mode = '', storyRun = 0;
    const stopSound = () => {
      timers.forEach(clearTimeout); timers = []; storyRun++;
      nodes.forEach((n) => { try { n.stop ? n.stop() : n.disconnect(); } catch {} }); nodes = [];
      if (App.radio && App.radio.current && App.radio.quiet) App.radio.stop();
      hush();
    };
    const out = () => { const c = actx(); if (!master) { master = c.createGain(); master.connect(c.destination); } master.gain.cancelScheduledValues(c.currentTime); master.gain.setValueAtTime(0.9, c.currentTime); return master; };
    function reverb(dest) { // yumuşak yankı
      const c = actx(), d = c.createDelay(1), fb = c.createGain(), wet = c.createGain();
      d.delayTime.value = 0.33; fb.gain.value = 0.32; wet.gain.value = 0.35;
      d.connect(fb).connect(d); d.connect(wet).connect(dest); nodes.push(d, fb, wet);
      return d;
    }
    function bell(f, t, vol, dest, rv) {
      tone(f, t, 2.2, { vol, dest }); tone(f * 2, t, 1.2, { vol: vol * 0.25, dest }); tone(f * 3, t, 0.6, { vol: vol * 0.08, dest });
      if (rv) tone(f, t, 1.6, { vol: vol * 0.6, dest: rv });
    }
    function twinkle() {
      const dest = out(), rv = reverb(dest), beat = 0.62;
      const loop = () => {
        let t = actx().currentTime + 0.1;
        for (const [n, b] of TWINKLE) { bell(freq(n), t, 0.16, dest, rv); t += b * beat; }
        timers.push(setTimeout(loop, (t - actx().currentTime + 1.2) * 1000));
      };
      loop();
    }
    function dream(vol = 0.12) {
      const dest = out(), rv = reverb(dest), scale = ['C4', 'D4', 'E4', 'G4', 'A4', 'C5', 'D5', 'E5', 'G5'];
      let i = 4;
      const step = () => {
        i = Math.max(0, Math.min(scale.length - 1, i + pick([-2, -1, -1, 1, 1, 2, 0])));
        const t = actx().currentTime + 0.05;
        bell(freq(scale[i]), t, vol, dest, rv);
        if (Math.random() < 0.3) bell(freq(scale[Math.max(0, i - 2)]) / 2, t, vol * 0.7, dest, rv);
        timers.push(setTimeout(step, 700 + rnd(900)));
      };
      step();
    }
    function noise(kind) {
      const c = actx(), dest = out();
      const buf = c.createBuffer(1, c.sampleRate * 3, c.sampleRate), d = buf.getChannelData(0);
      let b = 0; for (let i = 0; i < d.length; i++) { b = 0.98 * b + 0.02 * (Math.random() * 2 - 1); d[i] = kind === 'rain' ? Math.random() * 2 - 1 : b * 6; }
      const src = c.createBufferSource(); src.buffer = buf; src.loop = true;
      const f = c.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = kind === 'rain' ? 1400 : 600;
      const g = c.createGain(); g.gain.value = kind === 'rain' ? 0.18 : 0.25;
      src.connect(f).connect(g).connect(dest); src.start(); nodes.push(src, f, g);
      if (kind === 'sea') { // dalgalar: sesi yavaşça açıp kısan salınım
        const lfo = c.createOscillator(), lg = c.createGain(); lfo.frequency.value = 0.09; lg.gain.value = 0.2;
        lfo.connect(lg).connect(g.gain); lfo.start(); nodes.push(lfo, lg);
      }
    }
    async function sleepRadio() {
      setText('📻 Uyku radyosu aranıyor…');
      try {
        let l = await App.radio.search({ tag: 'lullaby', limit: '20' });
        if (l.length < 3) l = [...l, ...await App.radio.search({ tag: 'sleep', limit: '20' })];
        if (!l.length) throw new Error('yok');
        const s = l[0];
        App.radio.play(s, { quiet: true });
        setText(`📻 ${s.name}`);
      } catch { setText('Uyku radyosu bulunamadı. Ninni veya yağmur sesini deneyin.'); }
    }
    async function story(i) {
      const [title, lines] = STORIES[i];
      const run = ++storyRun;
      dream(0.05);
      setText(title, true);
      await say(title, 0.85); await wait(1500);
      for (const line of lines) {
        if (run !== storyRun) return;
        setText(line);
        const spoke = await say(line, 0.82);
        if (run !== storyRun) return;
        await wait(spoke ? 900 : Math.max(5000, line.length * 90));
      }
      if (run === storyRun) setText('Son. İyi geceler 💤', true);
    }
    const wait = (ms) => new Promise((r) => timers.push(setTimeout(r, ms)));
    function setText(t, big) { const b = ov && ov.querySelector('.nt-text'); if (b) { b.textContent = t; b.classList.toggle('big', !!big); b.classList.remove('fade'); void b.offsetWidth; b.classList.add('fade'); } }

    const SOUNDS = [['twinkle', '🎵 Küçük yıldız ninnisi'], ['dream', '🎶 Rüya müziği'], ['rain', '🌧️ Yağmur sesi'], ['sea', '🌊 Deniz dalgaları'], ['radio', '📻 Uyku radyosu']];
    function play(k) {
      stopSound(); mode = k; setText(''); ov && ov.classList.remove('done');
      if (k === 'twinkle') twinkle(); else if (k === 'dream') dream(); else if (k === 'rain' || k === 'sea') noise(k); else if (k === 'radio') sleepRadio();
      else if (k.startsWith('story')) story(+k.slice(5));
      draw();
    }
    function setTimer(min) {
      App.prefs.set('nightMin', min);
      endAt = Date.now() + min * 60e3;
      clearTimeout(endT); endT = setTimeout(finish, min * 60e3);
      draw();
    }
    /** Süre doldu: ses yavaşça kısılır, ekran kararır. */
    function finish() {
      if (!ov) return;
      const c = actx();
      if (master) { master.gain.setValueAtTime(master.gain.value, c.currentTime); master.gain.linearRampToValueAtTime(0.0001, c.currentTime + 20); }
      if (App.radio && App.radio.current) { const a = App.radio.audio, v0 = a.volume; let k = 0; const iv = setInterval(() => { a.volume = Math.max(0, v0 * (1 - ++k / 20)); if (k >= 20) { clearInterval(iv); App.radio.stop(); a.volume = v0; } }, 1000); }
      timers.push(setTimeout(() => { stopSound(); mode = ''; ov && ov.classList.add('done'); setText('İyi geceler 💤', true); draw(); }, 20000));
    }
    function draw() {
      if (!ov) return;
      const ctl = ov.querySelector('.nt-ctl');
      const left = endAt ? Math.max(0, Math.ceil((endAt - Date.now()) / 60e3)) : 0;
      ctl.replaceChildren(
        el('div', { class: 'nt-row' }, ...SOUNDS.map(([k, n]) => el('button', { class: 'btn' + (mode === k ? ' on' : ''), onclick: () => play(k) }, n))),
        el('div', { class: 'nt-row' }, el('span', { class: 'muted' }, '📖 Masallar:'), ...STORIES.map(([t], i) => el('button', { class: 'btn' + (mode === 'story' + i ? ' on' : ''), onclick: () => play('story' + i) }, t))),
        el('div', { class: 'nt-row' }, el('span', { class: 'muted' }, '⏱️ Kapanma:'), ...[15, 30, 45, 60].map((m) => el('button', { class: 'btn' + (App.prefs.get('nightMin', 30) === m ? ' on' : ''), onclick: () => setTimer(m) }, `${m} dk`)),
          el('span', { class: 'muted small' }, left ? `${left} dk sonra ses kısılıp kapanır` : ''),
          el('button', { class: 'btn', onclick: close }, '✕ Çık')),
        !trVoice && el('p', { class: 'muted small' }, 'Masallar ekranda yazıyla gösterilir. Sesli okunması için Windows\'ta Türkçe konuşma sesi gerekir.'));
    }
    const wake = () => { if (!ov) return; ov.classList.remove('idle'); clearTimeout(idleT); idleT = setTimeout(() => ov && ov.classList.add('idle'), 7000); };
    function open() {
      if (ov) return;
      if (App.player.item) App.player.close();
      if (App.radio && App.radio.current) App.radio.stop();
      ov = el('div', { id: 'night', class: 'night' },
        ...Array.from({ length: 60 }, () => el('i', { class: 'star', style: `left:${rnd(100)}%;top:${rnd(70)}%;animation-delay:${(Math.random() * 4).toFixed(2)}s;transform:scale(${(0.4 + Math.random()).toFixed(2)})` })),
        el('div', { class: 'nt-moon' }, '🌙'),
        el('div', { class: 'nt-cat' }, el('img', { src: 'css/mimi.svg', alt: '' }), el('span', { class: 'zzz' }, 'z'), el('span', { class: 'zzz z2' }, 'z'), el('span', { class: 'zzz z3' }, 'z')),
        el('div', { class: 'nt-text' }),
        el('div', { class: 'nt-ctl' }));
      document.body.append(ov);
      ov.addEventListener('mousemove', wake); ov.addEventListener('click', wake);
      document.addEventListener('keydown', onKey, true);
      setTimer(App.prefs.get('nightMin', 30));
      play('twinkle');
      wake();
    }
    const onKey = (e) => { if (!ov) return; if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); close(); } else wake(); };
    function close() {
      stopSound(); clearTimeout(endT); clearTimeout(idleT); endAt = 0; mode = '';
      document.removeEventListener('keydown', onKey, true);
      if (ov) { ov.remove(); ov = null; }
    }
    setInterval(() => ov && draw(), 30e3);
    return { open, close, play, isOpen: () => !!ov };
  })();
  App.kidsCorner = { say, Night, stories: STORIES };
})();
