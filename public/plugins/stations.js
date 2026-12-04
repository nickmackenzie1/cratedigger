/* Station histories (user, 2026-11-30): what other stations played, kept on the NAS in stations.db: ABC Australia
   (Double J, triple j back to 2014, Unearthed, Jazz, Country, Classic), every SomaFM channel, Radio Paradise and BBC 6
   Music, plus a sample of iHeart's rock and alternative stations (Rebrowser's free dataset). A list of stations with how much is kept, and for each one its recent plays and most-played artists. */
(() => {
  const E = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const get = async u => { const r = await fetch(u); const j = await r.json().catch(() => ({})); if (!r.ok) throw new Error(j.error || 'HTTP ' + r.status); return j; };
  const day = t => (t ? new Date(t).toLocaleDateString('en-CA', { year: 'numeric', month: 'short', day: 'numeric' }) : '');
  const time = t => (t ? new Date(t).toLocaleString('en-CA', { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' }) : '');
  Cadence.registerPlugin({
    id: 'stations', name: 'Station histories', version: '1.0.0', category: 'Media', color: '#4f7a9a',
    icon: '<path d="M4.9 19.1C1 15.2 1 8.8 4.9 4.9"/><path d="M19.1 4.9C23 8.8 23 15.1 19.1 19"/><circle cx="12" cy="12" r="2"/>',
    tagline: 'What Double J, triple j, SomaFM, Radio Paradise and 6 Music played, kept on your NAS.',
    description: 'Keeps the play history of stations with an open playlist: ABC Australia (triple j back to 2014), every SomaFM channel, Radio Paradise and BBC 6 Music. The past fills in slowly when you are not using the app.',
    setup(api) {
      const S = { list: null, at: 0, id: api.storage.get('stId') || null, period: api.storage.get('stPeriod') || 30, c: {}, busy: {} };
      const load = (k, u, maxAge = 60e3) => { const c = S.c[k]; if (c && (Date.now() - c.at < maxAge || S.busy[k])) return c.v;
        if (!S.busy[k]) { S.busy[k] = true; get(u).then(v => { S.c[k] = { v, at: Date.now() }; }, e => { S.c[k] = { v: { error: e.message }, at: Date.now() }; }).finally(() => { S.busy[k] = false; api.ui.refresh(); }); }
        return c ? c.v : null; };
      const mb = b => (b < 1048576 ? Math.max(1, Math.round(b / 1024)) + ' KB' : (b / 1048576).toFixed(b < 10485760 ? 1 : 0) + ' MB');
      api.views.add({ id: 'stations', group: 'music', order: 32, title: 'Station histories', icon: '📻', subtitle: 'What other stations played, kept on your NAS', wide: true, render: el => {
        const d = load('list', 'api/radio/archive', 60e3);
        let body;
        if (!d) body = api.ui.skeleton(4);
        else if (d.error) body = `<p class="muted">${E(d.error)}</p>`;
        else {
          // while the NAS is still counting (a moment after it starts), every station is listed
          const kept = d.counting ? d.list : d.list.filter(s => s.plays), waiting = d.counting ? [] : d.list.filter(s => !s.plays);
          // the stations you keep a history of on Radio (2026-12-04), listed first, as kept:<id>
          const mine = (d.kept || []).map(k => ({ id: 'kept:' + k.id, name: k.name, place: 'Kept from Radio', plays: k.plays, first: k.first || k.since, mine: true }));
          const cur = S.id && [...mine, ...d.list].find(s => s.id === S.id);
          const row = s => `<button class="st-st${S.id === s.id ? ' on' : ''}" data-s="pick" data-id="${E(s.id)}"><b>${E(s.name)}</b><span class="muted">${E(s.place || '')}</span>
            <span class="muted st-n">${s.mine ? (s.plays ? `${s.plays.toLocaleString()} plays since ${E(day(s.first))}` : 'Nothing saved yet') : d.counting ? 'Counting…' : s.plays ? `${s.plays.toLocaleString()} plays since ${E(day(s.first))}` : 'Starting soon'}${s.backfill && s.backfill !== 'done' && s.plays ? ` · filling in the past (at ${E(day(s.backfill))})` : ''}</span></button>`;
          let detail = '';
          if (cur) {
            const plays = load('plays:' + cur.id, `api/radio/archive/plays?id=${encodeURIComponent(cur.id)}&limit=60`, 60e3), top = load(`top:${cur.id}:${S.period}`, `api/radio/archive/top?id=${encodeURIComponent(cur.id)}&days=${S.period}`, 5 * 60e3);
            detail = `<div class="st-d"><h3>${E(cur.name)}</h3>
              <div class="kx-chips" role="tablist">${[[30, 'Month'], [365, 'Year'], [36500, 'All kept']].map(([v, l]) => `<button class="kx-chip${+S.period === v ? ' on' : ''}" data-s="period" data-v="${v}" role="tab" aria-selected="${+S.period === v}">${l}</button>`).join('')}</div>
              <h4>Most played</h4>${!top ? api.ui.skeleton(2) : top.error ? `<p class="muted">${E(top.error)}</p>` : !top.length ? '<p class="muted">Nothing yet for this stretch.</p>' : `<ol class="st-top">${top.map(t => `<li><a href="#" data-s="artist" data-a="${E(t.artist)}">${E(t.artist)}</a> <span class="muted">${t.plays.toLocaleString()}</span></li>`).join('')}</ol>`}
              <h4>Lately</h4>${!plays ? api.ui.skeleton(3) : plays.error ? `<p class="muted">${E(plays.error)}</p>` : `<ul class="rd-pl">${plays.map(p => `<li><span class="muted">${E(time(p.at))}</span><div><b>${E(p.song || '')}</b> <span class="muted">· ${E(p.artist || '')}${p.album ? ' · ' + E(p.album) : ''}${p.year ? ' (' + p.year + ')' : ''}${p.show && cur.id === 'iheart:rock' ? ' · on ' + E(p.show) : ''}</span></div></li>`).join('')}</ul>`}</div>`;
          }
          body = `<p class="muted">${d.counting ? 'Counting what is kept…' : kept.length ? `${kept.reduce((n, s) => n + s.plays, 0).toLocaleString()} plays from ${kept.length} stations · ${mb(d.bytes || 0)} on your NAS` : 'Nothing kept yet. The first plays arrive a few minutes after the NAS starts.'}</p>
            <div class="st-grid"><div class="st-list">${mine.length ? `<p class="muted st-g">Kept from Radio</p>${mine.map(row).join('')}<p class="muted st-g">Collected from the stations' own lists</p>` : ''}${kept.map(row).join('')}${waiting.length ? `<details><summary class="muted">${waiting.length} more starting soon</summary>${waiting.map(row).join('')}</details>` : ''}</div>${detail}</div>`;
        }
        el.innerHTML = `<div class="rd st">${body}</div>`;
        const root = el.querySelector('.st');
        root.onclick = e => { const b = e.target.closest('[data-s]'); if (!b) return; e.preventDefault();
          if (b.dataset.s === 'pick') { S.id = b.dataset.id; api.storage.set('stId', S.id); api.ui.refresh(); }
          else if (b.dataset.s === 'period') { S.period = +b.dataset.v; api.storage.set('stPeriod', S.period); api.ui.refresh(); }
          else if (b.dataset.s === 'artist' && window.CadenceArtist) window.CadenceArtist.open(b.dataset.a); };
      } });
    },
  });
  const css = document.createElement('style');
  css.textContent = `.st-grid{display:grid;grid-template-columns:minmax(220px,300px) 1fr;gap:16px;align-items:start}
    .st-list{display:flex;flex-direction:column;gap:4px}.st-g{margin:10px 8px 2px;font-size:12px}.st-list details summary{cursor:pointer;padding:6px 8px;font-size:13px}
    .st-st{display:flex;flex-direction:column;gap:1px;text-align:left;background:none;border:1px solid transparent;border-radius:var(--r-m);padding:8px 10px;cursor:pointer;color:inherit;font:inherit}
    .st-st:hover{background:var(--hover,rgba(0,0,0,.04))}.st-st.on{border-color:var(--line);background:var(--card)}.st-st .muted{font-size:12px}
    .st-d{background:var(--card);border:1px solid var(--line);border-radius:var(--r);padding:14px 16px;display:flex;flex-direction:column;gap:8px}.st-d h3,.st-d h4{margin:0}
    .st-top{margin:0;padding-left:1.4em;columns:2;column-gap:24px;font-size:14px}.st-top li{break-inside:avoid;padding:1px 0}
    @media (max-width:700px){.st-grid{grid-template-columns:1fr}.st-top{columns:1}}`;
  document.head.appendChild(css);
})();
