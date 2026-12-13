/* TV rehberi ızgarası. MIT Lisansı. */
'use strict';
(() => {
  const { $, el } = App;
  const H = 3600e3, HW = 240, ROW = 56, CHW = 200, HEAD = 34, HOURS = 74;
  const ALL = 'Tüm kanallar', FAV = '★ Favoriler';
  const scroll = $('#guideScroll'), inner = $('#guideInner'), group = $('#guideGroup'), search = $('#guideSearch');
  const rowsBox = el('div'), head = el('div', { class: 'g-head' }), nowLine = el('div', { class: 'g-now' });
  let start = 0, chans = [], dirty = true, drawn = '';

  const x = (t) => CHW + ((t - start) / H) * HW;

  function build() {
    dirty = false;
    start = Math.floor((Date.now() - 2 * H) / H) * H;
    const q = App.norm(search.value), g = group.value;
    const all = App.sources.data.live;
    const anyEpg = all.some((c) => App.epg.progs(c).length);
    chans = all.filter((c) => App.lock.visible(c) && App.manage.visible(c) && (g === ALL || (g === FAV ? App.favs.has(c) : c.group === g)) &&
      (!q || App.norm(c.name).includes(q)) && (!anyEpg || App.epg.progs(c).length));
    const w = CHW + HOURS * HW;
    inner.style.width = w + 'px';
    inner.style.height = HEAD + chans.length * ROW + 'px';
    const ticks = [el('div', { class: 'corner' })];
    for (let i = 0; i < HOURS * 2; i++) {
      const t = start + i * H / 2, d = new Date(t);
      const label = (d.getHours() === 0 && d.getMinutes() === 0 ? App.fmtDay(t) + ' ' : '') + App.fmtTime(t);
      ticks.push(el('div', { class: 'g-tick', style: `left:${x(t)}px` }, label));
    }
    head.style.width = w + 'px';
    head.replaceChildren(...ticks);
    nowLine.style.height = chans.length * ROW + 'px';
    inner.replaceChildren(head, rowsBox, nowLine);
    placeNow();
    if (!all.length) inner.replaceChildren(el('div', { class: 'empty' }, 'Önce bir çalma listesi ekleyin.'));
    else if (!anyEpg) inner.append(el('div', { class: 'empty', style: `position:absolute;top:${HEAD}px;left:${CHW}px;width:600px` },
      App.epg.loading ? 'Rehber yükleniyor…' : 'Bu liste için rehber verisi yok. Ayarlar → TV rehberi bölümünden bir XMLTV adresi ekleyebilirsiniz.'));
    draw();
  }

  function placeNow() { nowLine.style.left = x(Date.now()) + 'px'; nowLine.style.top = HEAD + 'px'; }

  function draw(force = true) {
    const top = scroll.scrollTop - HEAD, hgt = scroll.clientHeight || 800;
    const from = Math.max(0, Math.floor(top / ROW) - 3), to = Math.min(chans.length, Math.ceil((top + hgt) / ROW) + 3);
    if (!force && drawn === from + ':' + to) return; // yalnızca yatay kaydırma: yeniden çizmeye gerek yok
    drawn = from + ':' + to;
    const now = Date.now(), end = start + HOURS * H;
    const out = [];
    for (let i = from; i < to; i++) {
      const c = chans[i];
      const row = el('div', { class: 'g-row', style: `top:${HEAD + i * ROW}px;width:${CHW + HOURS * HW}px` },
        el('div', { class: 'g-ch', title: c.name, onclick: () => { App.player.play(c); App.view.show('live'); } },
          App.logo(c.logo, c.name), el('span', {}, c.name)));
      for (const p of App.epg.progs(c)) {
        if (p.e <= start || p.s >= end) continue;
        const l = x(Math.max(p.s, start)), w = Math.max(4, x(Math.min(p.e, end)) - l);
        const cls = 'g-prog' + (p.s <= now && p.e > now ? ' live' : p.e <= now ? ' past' : '');
        row.append(el('div', { class: cls, style: `left:${l}px;width:${w - 2}px`, title: p.t, onclick: () => G.show(c, p) },
          App.reminders.has(c, p) && el('span', { class: 'bell' }, App.reminders.has(c, p) === 'record' ? '⏺' : '🔔'),
          el('b', {}, p.t), el('small', {}, `${App.fmtTime(p.s)} – ${App.fmtTime(p.e)}`)));
      }
      out.push(row);
    }
    rowsBox.replaceChildren(...out);
  }

  const G = (App.guide = {
    jumpNow() { scroll.scrollLeft = x(Date.now()) - CHW - HW / 2; },
    show(ch, p) {
      const now = Date.now(), live = p.s <= now && p.e > now, future = p.s > now;
      const r = App.reminders.has(ch, p), rule = App.reminders.ruleFor(ch, p);
      App.modal.open(
        el('h2', {}, p.t),
        el('p', { class: 'muted' }, `${ch.name} · ${App.fmtDay(p.s)} ${App.fmtTime(p.s)} – ${App.fmtTime(p.e)}` + (p.c ? ` · ${p.c}` : '')),
        p.d && el('p', {}, p.d),
        el('div', { class: 'm-actions' },
          (live || !future) && el('button', { class: 'btn primary', onclick: () => { App.modal.close(); App.player.play(ch); App.view.show('live'); } }, '▶ Kanalı aç'),
          App.catchup.can(ch, p) && el('button', { class: 'btn primary', onclick: () => { App.modal.close(); App.catchup.play(ch, p); App.view.show('live'); } },
            live ? '⏮ Baştan izle' : '⟲ Geçmiş yayını izle'),
          live && !window.MimiPhone && el('button', { class: 'btn', onclick: () => { App.modal.close(); App.reminders.add(ch, p, 'record'); } }, '⏺ Bitene kadar kaydet'),
          future && !r && el('button', { class: 'btn primary', onclick: () => { App.reminders.add(ch, p, 'remind'); App.modal.close(); } }, '🔔 Hatırlat'),
          future && !r && !window.MimiPhone && el('button', { class: 'btn', onclick: () => { App.reminders.add(ch, p, 'record'); App.modal.close(); } }, '⏺ Zamanlı kaydet'),
          r && el('button', { class: 'btn danger', onclick: () => { App.reminders.remove(ch, p); App.modal.close(); } },
            r === 'record' ? (App.reminders.find(ch, p).rule ? 'Bu yayını kaydetme' : 'Zamanlı kaydı iptal et') : 'Hatırlatıcıyı kaldır'),
          (live || future) && !App.tv.on && !window.MimiPhone && (rule
            ? el('button', { class: 'btn danger', onclick: () => { App.reminders.removeRule(rule.id); App.modal.close(); App.toast('Tekrarlayan kayıt kaldırıldı.'); } }, '🔁 Tekrarlayan kaydı kaldır')
            : el('button', { class: 'btn', onclick: () => G.repeat(ch, p) }, '🔁 Tekrarlayan kayıt'))),
        rule && el('p', { class: 'muted small' }, `🔁 Tekrarlayan kayıt açık: ${App.reminders.MODES[rule.mode].toLocaleLowerCase('tr')}.`));
    },
    /** Tekrarlayan kayıt türünü sorar. */
    repeat(ch, p) {
      const d = new Date(p.s), day = d.toLocaleDateString('tr-TR', { weekday: 'long' }), t = App.fmtTime(p.s);
      const opt = (mode, label, sub) => el('button', { class: 'line pick', onclick: () => { App.modal.close(); App.reminders.addRule(ch, p, mode); } },
        el('div', { class: 'row-text' }, el('b', {}, label), el('small', {}, sub)));
      App.modal.open(el('h2', {}, '🔁 Tekrarlayan kayıt'),
        el('p', { class: 'muted' }, `${p.t} · ${ch.name}`),
        opt('series', 'Bu programın her yayını', 'Rehberde bu kanalda "' + p.t + '" adıyla görünen her yayın kaydedilir (saati değişse de).'),
        opt('daily', `Her gün ${t}`, `Her gün ${t}–${App.fmtTime(p.e)} arası kaydedilir.`),
        opt('weekdays', `Hafta içi her gün ${t}`, 'Pazartesi–Cuma, aynı saatte.'),
        opt('weekly', `Her ${day} ${t}`, 'Her hafta aynı gün ve saatte.'),
        el('p', { class: 'muted small' }, 'Kayıtların yapılması için bilgisayarda MimiTV açık kalmalıdır. Kayıtlar İndirilenler bölümüne düşer.'));
    },
    refreshGroups() {
      const prev = group.value || App.prefs.get('guideGroup', ALL);
      const gs = [...new Set(App.sources.data.live.map((c) => c.group))];
      group.replaceChildren(...[ALL, FAV, ...gs].map((g) => new Option(g, g)));
      group.value = [...group.options].some((o) => o.value === prev) ? prev : ALL;
    },
  });

  let raf = 0;
  scroll.addEventListener('scroll', () => { cancelAnimationFrame(raf); raf = requestAnimationFrame(() => draw(false)); });
  group.onchange = () => { App.prefs.set('guideGroup', group.value); build(); };
  search.oninput = App.debounce(build, 200);
  $('#guideNow').onclick = () => G.jumpNow();
  $('#guideReminders').onclick = () => App.reminders.showList();

  const mark = () => { dirty = true; if (App.view.current === 'guide') { build(); } };
  App.on('data', () => { G.refreshGroups(); mark(); });
  App.on('epg', mark);
  App.on('favs', mark);
  App.on('lock', mark);
  App.on('manage', mark);
  App.on('reminders', () => App.view.current === 'guide' && draw());
  App.on('epg-status', (s) => { $('#guideStatus').textContent = s; });
  App.on('view', (v) => { if (v === 'guide') { if (dirty) build(); else draw(); requestAnimationFrame(() => G.jumpNow()); } });
  setInterval(() => App.view.current === 'guide' && placeNow(), 30000);
})();
