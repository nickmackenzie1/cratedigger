/* Time machine (2026-12-05, backlog 17): pick a day and hear it. That week's Billboard Hot 100 and Canada's RPM chart,
   the Billboard 200's top ten, and what KEXP actually played that morning (or any hours you pick, Seattle time), each
   playable in order: your own songs in full where you have them, previews for the rest. Nothing made up: the charts
   as printed (RPM read from its scans) and KEXP's own playlist. */
(() => {
  const E = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const enc = encodeURIComponent;
  const longDay = d => new Date(String(d).slice(0, 10) + 'T12:00:00Z').toLocaleDateString('en-CA', { weekday: 'long', year: 'numeric', month: 'long', day: 'numeric', timeZone: 'UTC' });
  const clock = t => new Date(t).toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit', timeZone: 'America/Los_Angeles' });
  const firstArtist = a => String(a || '').split(/\s+(?:feat\.?|featuring|ft\.?|with|x)\s+/i)[0];
  Cadence.registerPlugin({
    id: 'timemachine', name: 'Time machine', version: '1.0.0', category: 'Music', color: '#7a6a4a',
    icon: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>',
    tagline: 'Pick a day and hear it: the charts that week, and what KEXP played that morning.',
    description: "Any day since 1958: that week's Billboard Hot 100, Canada's RPM chart and the top albums, and KEXP's real playlist from any hours of that day, each played in order.",
    setup(api) {
      const today = new Date();
      const S = { day: api.storage.get('tmDay') || `${today.getFullYear() - 20}-${String(today.getMonth() + 1).padStart(2, '0')}-${String(today.getDate()).padStart(2, '0')}`, hour: +(api.storage.get('tmHour') ?? 6), c: {} };
      const get = (k, u) => { if (k in S.c) return S.c[k]; S.c[k] = null; fetch(u).then(r => r.ok ? r.json() : { error: true }).catch(() => ({ error: true })).then(v => { S.c[k] = v; if (api.ui.currentRoute() === 'view-timemachine') api.ui.refresh(); }); return null; };
      const play = list => window.CadencePreview && window.CadencePreview.playAll(list.map(r => ({ artist: firstArtist(r.artist), title: r.title || r.song })));
      const chart = (id, n, title) => {
        const w = get(id + S.day, `api/radio/charts/week?chart=${id}&date=${S.day}`);
        if (!w) return `<section class="tm-c"><h3>${title}</h3><p class="muted">Looking…</p></section>`;
        if (w.error || !w.week || !w.list.length || (id !== 'rpm' && Date.parse(S.day) - Date.parse(w.week) > 14 * 864e5) || (id === 'rpm' && Date.parse(S.day) - Date.parse(w.week) > 21 * 864e5)) return id === 'rpm' ? '' : `<section class="tm-c"><h3>${title}</h3><p class="muted">No chart for that week.</p></section>`;
        return `<section class="tm-c"><h3>${title}</h3><p class="muted tm-sm">Week of ${E(longDay(w.week))}</p>
          <ol class="tm-l">${w.list.slice(0, n).map(r => `<li><span class="tm-n">${r.pos}</span>${window.CadenceRow ? window.CadenceRow(firstArtist(r.artist), r.title, w.kind === 'album' ? 'album' : 'song', 'time machine') : ''}<div><a href="#view-song" data-song="${E(r.title)}" data-song-artist="${E(firstArtist(r.artist))}"><b>${E(r.title)}</b></a> <span class="muted">· <a href="#" data-artist="${E(firstArtist(r.artist))}">${E(r.artist)}</a></span></div></li>`).join('')}</ol>
          <button class="btn sm" data-tm="play" data-k="${E(id + S.day)}">${api.ui.icon('play')}Play ${w.list.length > n && id !== 'bb200' ? `all ${w.list.length}` : 'these'}</button>${window.CadenceND && window.CadenceND.on ? ` <button class="btn sm ghost" data-tm="nd" data-k="${E(id + S.day)}" data-n="${E(title + ', week of ' + w.week)}">Save to Navidrome</button>` : ''}</section>`;
      };
      // other pages open a day here (KEXP history's On this day, 2026-12-09)
      window.CadenceTimeMachine = { open(day, hour = 6) { S.day = String(day).slice(0, 10); S.hour = +hour; api.storage.set('tmDay', S.day); api.storage.set('tmHour', S.hour); api.ui.navigate('view-timemachine'); } };
      api.views.add({ id: 'timemachine', group: 'music', order: 34, title: 'Time machine', icon: '⏱', subtitle: 'Pick a day and hear it', wide: true, render: el => {
        const k = get(`k${S.day}|${S.hour}`, `api/radio/kexp?view=between&day=${S.day}&hour=${S.hour}&hours=3`);
        const kexp = !k ? '<p class="muted">Looking…</p>' : k.error ? '<p class="muted">KEXP history isn\'t on this machine.</p>' : !k.plays.length
          ? `<p class="muted">Nothing saved for those hours${k.first && S.day < k.first.slice(0, 10) ? `; the history here starts ${E(longDay(k.first))}` : ''}.</p>`
          : `<ol class="tm-l tm-k">${k.plays.map(p => `<li><span class="tm-n">${E(clock(p.at))}</span>${window.CadenceRow ? window.CadenceRow(p.artist, p.song, 'song', 'time machine') : ''}<div><a href="#view-song" data-song="${E(p.song)}" data-song-artist="${E(p.artist)}"><b>${E(p.song)}</b></a> <span class="muted">· <a href="#" data-artist="${E(p.artist)}">${E(p.artist)}</a>${p.show && p.show.hosts ? ' · ' + E(p.show.hosts) : ''}</span>${p.comment ? `<div class="muted tm-sm tm-cm">${E(p.comment)}</div>` : ''}</div></li>`).join('')}</ol>
            <button class="btn sm" data-tm="playk">${api.ui.icon('play')}Play these ${k.plays.length}</button>${window.CadenceND && window.CadenceND.on ? ` <button class="btn sm ghost" data-tm="ndk">Save to Navidrome</button>` : ''}`;
        el.innerHTML = `<div class="tm">
          <form class="tm-f" id="tm-f"><label>Day<input class="inp" type="date" name="day" value="${E(S.day)}" min="1958-08-04" aria-label="Day"></label>
            <label>KEXP from<select class="inp" name="hour" aria-label="KEXP from">${Array.from({ length: 24 }, (_, h) => `<option value="${h}"${h === S.hour ? ' selected' : ''}>${new Date(Date.UTC(2000, 0, 1, h)).toLocaleTimeString('en-US', { hour: 'numeric', timeZone: 'UTC' })}</option>`).join('')}</select></label>
            <button class="btn ghost" type="button" data-tm="year" data-d="-1">A year earlier</button><button class="btn ghost" type="button" data-tm="year" data-d="1">A year later</button><button class="btn ghost" type="button" data-tm="surprise">${api.ui.icon('shuffle')}Surprise me</button></form>
          <h2 class="tm-day">${E(longDay(S.day))}</h2>
          <div class="tm-g">${chart('hot100', 20, 'Billboard Hot 100')}${chart('rpm', 20, 'Canada (RPM)')}${chart('bb200', 10, 'Billboard 200')}</div>
          <section class="tm-c tm-kx"><h3>${api.ui.logo('kexp.org')}KEXP that day</h3><p class="muted tm-sm">Three hours from ${E(new Date(Date.UTC(2000, 0, 1, S.hour)).toLocaleTimeString('en-US', { hour: 'numeric', timeZone: 'UTC' }))}, Seattle time, as KEXP's playlist has it.</p>${kexp}</section></div>`;
        const f = el.querySelector('#tm-f');
        f.day.onchange = () => { if (f.day.value) { S.day = f.day.value; api.storage.set('tmDay', S.day); api.ui.refresh(); } };
        f.hour.onchange = () => { S.hour = +f.hour.value; api.storage.set('tmHour', S.hour); api.ui.refresh(); };
        el.querySelector('.tm').onclick = e => {
          const b = e.target.closest('[data-tm]'); if (!b) return; e.preventDefault();
          const t = b.dataset.tm;
          if (t === 'play') { const w = S.c[b.dataset.k]; if (w && w.list) play(w.list); }
          else if (t === 'nd') { const w = S.c[b.dataset.k]; if (w && w.list) window.CadenceND.save(b.dataset.n, w.list.map(r => ({ artist: firstArtist(r.artist), title: r.title }))); }
          else if (t === 'ndk') { const v = S.c[`k${S.day}|${S.hour}`]; if (v && v.plays) window.CadenceND.save(`KEXP, ${S.day} from ${S.hour}:00`, v.plays.map(p => ({ artist: p.artist, title: p.song }))); }
          else if (t === 'playk') { const v = S.c[`k${S.day}|${S.hour}`]; if (v && v.plays) play(v.plays); }
          else if (t === 'year' || t === 'surprise') {
            const d = new Date(S.day + 'T12:00:00Z');
            if (t === 'year') d.setUTCFullYear(d.getUTCFullYear() + +b.dataset.d);
            else { d.setUTCFullYear(1964 + Math.floor(Math.random() * 42)); d.setUTCMonth(Math.floor(Math.random() * 12)); d.setUTCDate(1 + Math.floor(Math.random() * 28)); }
            S.day = d.toISOString().slice(0, 10); api.storage.set('tmDay', S.day); api.ui.refresh();
          }
        };
      } });
      const css = document.createElement('style');
      css.textContent = `.tm{max-width:1100px;margin:0 auto}.tm-f{display:flex;flex-wrap:wrap;gap:10px;align-items:flex-end}.tm-f label{display:flex;flex-direction:column;gap:4px;font-size:13px}
        .tm-day{margin:22px 0 4px}.tm-g{display:grid;grid-template-columns:repeat(auto-fit,minmax(300px,1fr));gap:24px;margin-top:14px}.tm-c h3{margin:0 0 2px}.tm-sm{font-size:12px;margin:0 0 8px}
        .tm-l{list-style:none;margin:0 0 10px;padding:0;display:flex;flex-direction:column;gap:5px;font-size:14px}.tm-l li{display:flex;gap:10px;align-items:baseline}
        .tm-n{min-width:2em;text-align:right;font-variant-numeric:tabular-nums;color:var(--muted);font-size:12px;flex:none}.tm-k .tm-n{min-width:5.2em}
        .tm-kx{margin-top:28px}.tm-cm{white-space:pre-line;margin-top:2px}`;
      document.head.appendChild(css);
    },
  });
})();
