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
      const card = (icon, h, body, foot = '') => `<section class="td-c"><h3>${ic(icon)}${h}</h3>${body}${foot ? `<p class="muted td-f">${foot}</p>` : ''}</section>`;
      api.views.add({ id: 'home', group: 'music', order: 1, title: 'Today', icon: '🌅', subtitle: '', wide: true, render: el => {
        if (!T.d || Date.now() - T.at > 10 * 60e3) load();
        if (!T.d) { el.innerHTML = api.ui.skeleton(5, 'Putting today together'); return; }
        const d = T.d, parts = [];
        if (d.error) { el.innerHTML = '<p class="muted">Couldn\'t put today together just now. It tries again in a moment.</p>'; return; }
        if (d.friday) parts.push(`<a class="td-fri" href="#view-mix">${ic('disc-3')}<span><b>Your Friday mix is ready.</b> <span class="muted">New picks for you, and new music from people you follow.</span></span></a>`);
        const R = d.radar || {};
        if ((R.picks || []).length || (R.risers || []).length) parts.push(card('radar', 'New on Radar',
          `${(R.picks || []).length ? `<ul class="td-l">${R.picks.map(p => `<li>${row(p.artist, p.title, p.type, 'Today')}<div><b>${E(p.title)}</b> <span class="muted">· ${artistA(p.artist)}${p.type === 'album' ? ' · record' : ''}</span><div class="muted td-s">heard on ${p.subs.map(E).join(', ')}</div></div></li>`).join('')}</ul>` : ''}
          ${(R.risers || []).length ? `<p class="td-rise"><span class="muted">Climbing this week:</span> ${R.risers.map(r => `${artistA(r.artist)} <span class="muted">(${r.sources.map(E).join(', ')})</span>`).join(' · ')}</p>` : ''}`,
          `<a href="#view-radar">All of Music Radar</a> <button class="btn sm ghost" data-crate="radar">${(window.CadenceIcon ? window.CadenceIcon('gallery-horizontal') : '')} Flip through</button>`));
        if ((d.wantlist || []).length) parts.push(card('tag', 'Under your top price',
          `<ul class="td-l">${d.wantlist.map(w => `<li>${row(w.artist, w.title, 'album', 'wantlist')}<div><b>${E(w.title)}</b> <span class="muted">· ${artistA(w.artist)}${w.year ? ' · ' + w.year : ''}</span>
            <div class="td-s"><a href="https://www.discogs.com/sell/release/${+w.rid}" target="_blank" rel="noopener">From ${E(money(w.lowest, w.curr))} on Discogs</a> <span class="muted">· your top price ${E(money(w.top, w.curr))}${w.forSale ? ` · ${w.forSale} for sale` : ''}</span></div></div></li>`).join('')}</ul>`,
          'Prices from Discogs, checked every few hours. <a href="#view-records">Your wantlist</a>'));
        if ((d.kexp || []).length) parts.push(card('radio', 'KEXP played yours',
          `<ul class="td-l">${d.kexp.map(k => `<li>${row(k.artist, k.title, 'song', 'KEXP')}<div><b>${E(k.title)}</b> <span class="muted">· ${artistA(k.artist)}</span><div class="muted td-s">${E(clock(k.at))} · ${E(k.where)}</div></div></li>`).join('')}</ul>`,
          "From KEXP's playlist in the last day, checked against your library, Downloads and your Discogs shelf."));
        if ((d.released || []).length) parts.push(card('calendar-days', 'Out this week',
          `<ul class="td-l">${d.released.map(x => `<li>${row(x.artist, x.title, x.type === 'album' ? 'album' : 'song', 'out this week')}<div><b>${E(x.title)}</b> <span class="muted">· ${artistA(x.artist)}</span><div class="muted td-s">${E(new Date(x.date + 'T12:00:00').toLocaleDateString(undefined, { weekday: 'long' }))}${x.why ? ' · ' + E(x.why) : ''}</div></div></li>`).join('')}</ul>`));
        if ((d.past || []).length) parts.push(card('history', 'This week in years past',
          `<div class="td-past">${d.past.map(p => `<div class="td-y"><h4>${p.year} <span class="muted">· ${p.back} years ago</span></h4><ul class="td-l">
            ${p.charts.map(c => `<li>${row(first(c.artist), c.title, c.kind === 'album' ? 'album' : 'song', c.chart)}<div><b>${E(c.title)}</b> <span class="muted">· ${artistA(first(c.artist))}</span><div class="muted td-s">#1 on the ${E(c.chart)}</div></div></li>`).join('')}
            ${p.kexp ? `<li>${row(p.kexp.artist, p.kexp.title, 'song', 'KEXP')}<div><b>${E(p.kexp.title)}</b> <span class="muted">· ${artistA(p.kexp.artist)}</span><div class="muted td-s">KEXP's most played that week (${p.kexp.plays} plays)</div></div></li>` : ''}</ul></div>`).join('')}</div>`,
          'From the charts Stereo keeps and KEXP\'s playlist. <a href="#view-timemachine">Time machine</a> goes to any day.'));
        el.innerHTML = `<div class="td"><p class="td-day">${E(day(d.day))}</p>${parts.length ? `<div class="td-g">${parts.join('')}</div>` : '<p class="muted">Nothing new yet today. Radar, the charts and KEXP fill this in as they come in.</p>'}</div>
          <style>.td-day{font-size:15px;color:var(--muted);margin:0 0 14px}.td-g{display:grid;grid-template-columns:repeat(auto-fit,minmax(320px,1fr));gap:18px;align-items:start}
          .td-c{border:1px solid var(--line);border-radius:var(--r-m,10px);padding:14px 16px}.td-c h3{display:flex;gap:8px;align-items:center;margin:0 0 10px;font-size:16px}.td-c h3 svg{width:18px;height:18px;color:var(--accent)}
          .td-l{list-style:none;margin:0;padding:0;display:grid;gap:9px}.td-l li{display:flex;gap:8px;align-items:flex-start}.td-l li>div{min-width:0}.td-s{font-size:12.5px;margin-top:1px}.td-f{font-size:12.5px;margin:10px 0 0}
          .td-rise{font-size:13.5px;margin:12px 0 0;line-height:1.6}.td-past{display:grid;gap:12px}.td-y h4{margin:0 0 6px;font-size:14px}
          .td-fri{display:flex;gap:10px;align-items:center;padding:12px 14px;border-radius:var(--r-m,10px);background:var(--accent-soft);margin:0 0 18px;color:inherit;text-decoration:none;grid-column:1/-1}.td-fri svg{color:var(--accent)}</style>`;
      } });
    },
  });
})();
