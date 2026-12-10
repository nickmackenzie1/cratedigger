/* Today, the front door (user, 2026-12-10: "rock it"): what's new, what's cheap, what KEXP played of yours, what's
   out, and this week in years past, from services/today.js. Saved data only; a part with nothing to say is left out. */
(() => {
  const E = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
  const T = { d: null, at: 0, loading: false };
  const row = (a, t, k, from) => window.CadenceRow ? window.CadenceRow(a, t, k, from) : '';
  const money = (n, c) => { try { return Number(n).toLocaleString(undefined, { style: 'currency', currency: c || 'CAD' }); } catch { return `${n} ${c || ''}`; } };
  const clock = t => new Date(t).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
  const day = d => new Date(d + 'T12:00:00').toLocaleDateString(undefined, { weekday: 'long', month: 'long', day: 'numeric' });
  const artistA = a => `<a href="#" data-artist="${E(a)}">${E(a)}</a>`;
  const first = a => String(a || '').split(/\s+(?:feat\.?|featuring|ft\.?|with|x|&)\s+/i)[0];

  Cadence.registerPlugin({
    id: 'today', name: 'Today', version: '1.0.0', category: 'Media', spaces: ['life'],
    tagline: "Today's story from everything Stereo keeps.",
    setup(api) {
      const ic = n => api.ui.icon(n);
      const load = () => {
        if (T.loading) return; T.loading = true;
        fetch('api/radio/today').then(r => r.ok ? r.json() : { error: true }).catch(() => ({ error: true }))
          .then(d => { T.d = d; T.at = Date.now(); T.loading = false; if (api.ui.currentRoute() === 'view-home') api.ui.refresh(); });
      };
      // covers (2026-12-10, "this could be presented better"): the record's own, else the Cover Art Archive through
      // Radar's lookup (one a second in the background; asked again a little later for the ones not known yet)
      // asked again a few times for the ones not known yet, without redrawing the page unless a cover came back (2026-12-10:
      // "a weird refresh happening on pages": it used to redraw every 15 s while any cover was missing)
      const art = new Map(), asked = new Set(), tries = new Map();
      const askArt = items => {
        const want = items.filter(x => x.artist && x.title && !art.has(x.artist + '|' + x.title) && !asked.has(x.artist + '|' + x.title) && (tries.get(x.artist + '|' + x.title) || 0) < 4); if (!want.length) return;
        want.forEach(x => { const k = x.artist + '|' + x.title; asked.add(k); tries.set(k, (tries.get(k) || 0) + 1); });
        fetch('api/radar/art', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ items: want.map(x => ({ artist: x.artist, title: x.title })) }) }).then(r => r.ok ? r.json() : {}).catch(() => ({}))
          .then(v => { let n = 0; for (const [k, a] of Object.entries(v || {})) { if (!art.has(k)) { art.set(k, a.img); n++; } } if (n && api.ui.currentRoute() === 'view-home') api.ui.refresh();
            const left = want.filter(x => !art.has(x.artist + '|' + x.title));
            if (left.length) setTimeout(() => { left.forEach(x => asked.delete(x.artist + '|' + x.title)); if (api.ui.currentRoute() === 'view-home') askArt(left); }, 20000); });
      };
      const coverOf = x => x.cover || art.get(x.artist + '|' + x.title) || null;
      const sleeve = (x, cls = 'td-sl') => { const c = coverOf(x); return `<span class="${cls}">${c ? `<img src="${E(c)}" alt="" loading="lazy" referrerpolicy="no-referrer">` : ic('disc-3')}</span>`; };
      // one record: sleeve, title, artist, a quiet line; the shared buttons show on hover or focus (always on touch)
      const item = (x, kind, from, sub) => `<li class="td-i rw-hover">${sleeve(x)}<div class="td-t"><b>${E(x.title)}</b><span>${artistA(x.artist)}</span>${sub ? `<small>${sub}</small>` : ''}</div>${row(x.artist, x.title, kind, from)}</li>`;
      const sec = (icon, h, body, foot = '', cls = '') => `<section class="td-c ${cls}"><h3>${ic(icon)}${h}</h3>${body}${foot ? `<p class="td-f">${foot}</p>` : ''}</section>`;
      api.views.add({ id: 'home', group: 'music', order: 1, title: 'Today', icon: '🌅', subtitle: '', wide: true, render: el => {
        if (!T.d || Date.now() - T.at > 10 * 60e3) load();
        if (!T.d) { el.innerHTML = api.ui.skeleton(5, 'Putting today together'); return; }
        const d = T.d;
        if (d.error) { el.innerHTML = '<p class="muted">Couldn\'t put today together just now. It tries again in a moment.</p>'; return; }
        const R = d.radar || {}, picks = R.picks || [], past = d.past || [];
        askArt([...picks, ...(d.wantlist || []), ...(d.released || []), ...past.flatMap(p => p.charts.filter(c => c.kind === 'album').map(c => ({ artist: first(c.artist), title: c.title })))]);
        const top = [];
        if (d.friday) top.push(`<a class="td-fri" href="#view-mix">${ic('disc-3')}<span><b>Your Friday mix is ready.</b> <span class="muted">New picks for you, and new music from people you follow.</span></span></a>`);
        // the shelf: new on Radar, covers first
        if (picks.length) top.push(`<section class="td-c td-new"><h3>${ic('radar')}New on Radar <button class="btn sm ghost td-flip" data-crate="radar">${ic('gallery-horizontal')} Flip through</button></h3>
          <ul class="td-shelf">${picks.map(p => `<li class="td-card rw-hover">${sleeve(p, 'td-big')}<div class="td-t"><b>${E(p.title)}</b><span>${artistA(p.artist)}</span><small>${p.subs.length} source${p.subs.length === 1 ? '' : 's'}: ${p.subs.map(E).join(', ')}</small></div>${row(p.artist, p.title, p.type, 'Today')}</li>`).join('')}</ul>
          ${(R.risers || []).length ? `<p class="td-rise">${ic('trending-up')}<span class="muted">Climbing this week</span>${R.risers.map(r => `<a href="#" data-artist="${E(r.artist)}" class="td-chip" title="${E(r.sources.join(', '))}">${E(r.artist)}</a>`).join('')}<a href="#view-radar" class="td-more">All of Music Radar</a></p>` : ''}</section>`);
        const lists = [];
        if ((d.kexp || []).length) lists.push(sec('radio', 'KEXP played yours', `<ul class="td-l">${d.kexp.map(k => item(k, 'song', 'KEXP', `${E(clock(k.at))} · ${E(k.where)}`)).join('')}</ul>`, 'In the last day, against your library, Downloads and your shelf.'));
        if ((d.wantlist || []).length) lists.push(sec('tag', 'Under your top price', `<ul class="td-l">${d.wantlist.map(w => item(w, 'album', 'wantlist', `<a href="https://www.discogs.com/sell/release/${+w.rid}" target="_blank" rel="noopener">From ${E(money(w.lowest, w.curr))}</a> · your top ${E(money(w.top, w.curr))}`)).join('')}</ul>`, 'Discogs prices, checked every few hours. <a href="#view-records">Your wantlist</a>'));
        if ((d.released || []).length) lists.push(sec('calendar-days', 'Out this week', `<ul class="td-l">${d.released.map(x => item(x, x.type === 'album' ? 'album' : 'song', 'out this week', `${E(new Date(x.date + 'T12:00:00').toLocaleDateString(undefined, { weekday: 'long' }))}${x.why ? ' · ' + E(x.why) : ''}`)).join('')}</ul>`));
        if (lists.length) top.push(`<div class="td-row">${lists.join('')}</div>`);
        // this week in years past: a card per year
        if (past.length) top.push(`<section class="td-c td-pastc"><h3>${ic('history')}This week in years past</h3><div class="td-years">${past.map(p => `<div class="td-y"><div class="td-yh"><b>${p.year}</b><span>${p.back} years ago</span></div><ul class="td-l">
            ${p.charts.map(c => item({ artist: first(c.artist), title: c.title }, c.kind === 'album' ? 'album' : 'song', c.chart, `#1 on the ${E(c.chart.replace(/^Billboard /, 'Billboard '))}`)).join('')}
            ${p.kexp ? item(p.kexp, 'song', 'KEXP', `KEXP's most played (${p.kexp.plays} plays)`) : ''}</ul></div>`).join('')}</div>
          <p class="td-f">From the charts Stereo keeps and KEXP's playlist. <a href="#view-timemachine">Time machine</a> goes to any day.</p></section>`);
        el.innerHTML = `<div class="td"><p class="td-day">${E(day(d.day))}</p>${top.length ? top.join('') : '<p class="muted">Nothing new yet today. Radar, the charts and KEXP fill this in as they come in.</p>'}</div>
          <style>.td{display:flex;flex-direction:column;gap:22px}.td-day{font-size:15px;color:var(--muted);margin:0 0 -8px}
          .td-c{border:1px solid var(--line);border-radius:var(--r-m,10px);padding:16px 18px;min-width:0}.td-c h3{display:flex;gap:8px;align-items:center;margin:0 0 14px;font-size:16px}.td-c h3>svg{width:18px;height:18px;color:var(--accent)}.td-flip{margin-left:auto}
          .td-shelf{list-style:none;margin:0;padding:0;display:grid;grid-template-columns:repeat(auto-fill,minmax(150px,1fr));gap:18px}
          .td-card{position:relative;display:flex;flex-direction:column;gap:8px;min-width:0}.td-big{display:flex;align-items:center;justify-content:center;aspect-ratio:1;border-radius:6px;overflow:hidden;background:var(--accent-soft);color:var(--accent)}.td-big img{width:100%;height:100%;object-fit:cover}.td-big svg{width:42px;height:42px;opacity:.7}
          .td-t{display:flex;flex-direction:column;gap:1px;min-width:0;font-size:14px;line-height:1.35}.td-t b{overflow:hidden;text-overflow:ellipsis}.td-t span a{color:var(--muted)}.td-t small{font-size:12px;color:var(--faint,var(--muted))}
          .td-card .rw-acts{position:absolute;top:6px;left:6px;right:6px;background:rgba(0,0,0,.62);border-radius:6px;padding:3px;justify-content:center}.td-card .rw-acts .pv-b{color:#fff}
          .td-l{list-style:none;margin:0;padding:0;display:grid;gap:10px}.td-i{position:relative;display:flex;gap:10px;align-items:center;min-width:0}.td-i .td-t{flex:1}
          @media (hover:hover){.td-i .rw-acts{position:absolute;right:0;top:50%;transform:translateY(-50%);background:var(--panel,var(--bg));border:1px solid var(--line);border-radius:6px;padding:2px;box-shadow:0 4px 14px rgba(0,0,0,.25)}}
          .td-sl{flex:none;width:44px;height:44px;border-radius:4px;overflow:hidden;display:flex;align-items:center;justify-content:center;background:var(--accent-soft);color:var(--accent)}.td-sl img{width:100%;height:100%;object-fit:cover}.td-sl svg{width:20px;height:20px;opacity:.7}
          .rw-hover .rw-acts{opacity:0;transition:opacity .15s}.rw-hover:hover .rw-acts,.rw-hover:focus-within .rw-acts{opacity:1}@media (hover:none){.rw-hover .rw-acts{opacity:1}}
          .td-rise{display:flex;flex-wrap:wrap;gap:8px;align-items:center;margin:16px 0 0;font-size:13.5px}.td-rise>svg{width:16px;height:16px;color:var(--accent)}.td-chip{padding:3px 10px;border:1px solid var(--line);border-radius:999px;color:inherit;text-decoration:none}.td-chip:hover{border-color:var(--accent)}.td-more{margin-left:auto;font-size:13px}
          .td-row{display:grid;grid-template-columns:repeat(auto-fit,minmax(300px,1fr));gap:22px;align-items:start}
          .td-years{display:grid;grid-template-columns:repeat(auto-fit,minmax(250px,1fr));gap:22px}.td-yh{display:flex;gap:8px;align-items:baseline;margin:0 0 10px;padding-bottom:6px;border-bottom:1px solid var(--line)}.td-yh b{font-size:20px}.td-yh span{font-size:13px;color:var(--muted)}
          .td-f{font-size:12.5px;color:var(--muted);margin:14px 0 0}
          .td-fri{display:flex;gap:10px;align-items:center;padding:12px 14px;border-radius:var(--r-m,10px);background:var(--accent-soft);color:inherit;text-decoration:none}.td-fri svg{color:var(--accent)}</style>`;
      } });
    },
  });
})();
