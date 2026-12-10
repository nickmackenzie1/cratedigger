/* Charts (user, 2026-11-30): the Billboard Hot 100 (1958 on) and Billboard 200 (1967 on), kept on the NAS
   (server/services/charts.js). "On the charts" on artist pages, a record's Billboard 200 peak in Your records, and a
   Charts page: pick any week and see that week's chart, and play it in chart order (your own files where you have
   them, previews for the rest). Source: UT Austin's rwd-billboard-data archive.
   Year-End (2026-12-02): each year's Billboard Year-End Hot 100, 1960–2017, with Spotify's measures for most songs
   (tempo, key, length, energy, danceability, mood), and the averages decade by decade. Collected by Zhao
   (zhao1701/spotify-song-lyric-analysis) from Wikipedia's tables and Spotify; credited under the list. */
(() => {
  const E = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const day = d => (d ? new Date(d + 'T12:00:00Z').toLocaleDateString('en-CA', { year: 'numeric', month: 'short', day: 'numeric', timeZone: 'UTC' }) : '');
  const yr = d => (d ? String(d).slice(0, 4) : '');
  const SRC = '<a href="https://utdata.github.io/rwd-billboard-data/" target="_blank" rel="noopener">Billboard chart archive (UT Austin)</a>';
  const YSRC = 'Year-End lists from Wikipedia’s Billboard Year-End Hot 100 tables; tempo, key and the other measures are Spotify’s, matched to the songs by <a href="https://github.com/zhao1701/spotify-song-lyric-analysis" target="_blank" rel="noopener">Zhao’s song analysis</a> (a few matches may be a different recording).';
  const mmss = s => (s ? Math.floor(s / 60) + ':' + String(s % 60).padStart(2, '0') : '');
  const featLine = f => [f.tempo ? f.tempo + ' BPM' : '', f.key || '', mmss(f.length)].filter(Boolean).join(' · ');
  Cadence.registerPlugin({
    id: 'charts', name: 'Charts', version: '1.0.0', category: 'Media', color: '#b07a2a',
    icon: '<path d="M3 3v18h18"/><path d="M7 16v-4M12 16V8M17 16v-7"/>',
    tagline: 'Billboard Hot 100 and Billboard 200, every week since 1958.',
    description: "Where songs and albums peaked on the Billboard charts, on artist pages and in Your records, and a Charts page where you pick any week since 1958 and play that week's chart in order.",
    setup(api) {
      const C = new Map();
      const get = (k, u) => { if (C.has(k)) return C.get(k); C.set(k, null); fetch(u).then(r => r.ok ? r.json() : null).catch(() => null).then(v => { C.set(k, v || { error: true }); api.ui.refresh(); }); return null; };
      const peakLine = r => `#${r.peak}${r.peakWeek ? ` in ${yr(r.peakWeek)}` : ''} · ${r.weeks} week${r.weeks === 1 ? '' : 's'}`;
      window.CadenceCharts = {
        // the same data for the artist page's figures (null while it loads)
        artistData(name) { if (!name) return null; return get('a|' + name.toLowerCase(), `api/radio/charts/artist?name=${encodeURIComponent(name)}`); },
        artistBlock(name) {
          if (!name) return ''; const v = get('a|' + name.toLowerCase(), `api/radio/charts/artist?name=${encodeURIComponent(name)}`);
          if (!v || v.error || (!v.songs.length && !v.albums.length && !(v.yearEnd && v.yearEnd.length) && !(v.canada && v.canada.length) && !(v.other && v.other.length))) return '';
          const li = (r, kind) => `<li><b>${E(r.title)}</b> <span class="muted">· peaked at ${peakLine(r)}${kind === 'song' && r.first ? ` · first charted ${E(day(r.first))}` : ''}</span></li>`;
          return `<div class="chx"><h4>On the charts</h4>${v.songs.length ? `<p class="muted chx-h">Billboard Hot 100</p><ul class="chx-l">${v.songs.slice(0, 25).map(r => li(r, 'song')).join('')}</ul>` : ''}
            ${v.yearEnd && v.yearEnd.length ? `<p class="muted chx-h">Billboard Year-End Hot 100</p><ul class="chx-l">${v.yearEnd.slice(0, 25).map(r => `<li><b>${E(r.title)}</b> <span class="muted">· #${r.rank} of ${r.year}</span></li>`).join('')}</ul>` : ''}
            ${v.canada && v.canada.length ? `<p class="muted chx-h">RPM Top Singles (Canada)</p><ul class="chx-l">${v.canada.slice(0, 25).map(r => li(r, 'song')).join('')}</ul>` : ''}
            ${v.albums.length ? `<p class="muted chx-h">Billboard 200</p><ul class="chx-l">${v.albums.slice(0, 25).map(r => li(r, 'album')).join('')}</ul>` : ''}
            ${(v.other || []).map(c => `<p class="muted chx-h">${E(c.name)}</p><ul class="chx-l">${c.rows.slice(0, 15).map(r => li(r, c.kind)).join('')}</ul>`).join('')}<p class="muted chx-src">From the ${SRC}${v.canada && v.canada.length ? ', and RPM\'s charts read from scans at Library and Archives Canada' : ''}${(v.other || []).length ? `; the others from ${[...new Set(v.other.map(c => c.via ? c.via.name : 'officialcharts.com'))].join(', ')}` : ''}.</p></div>`;
        },
        albumLine(artist, title) {
          if (!artist || !title) return ''; const v = get('b|' + artist + '|' + title, `api/radio/charts/song?artist=${encodeURIComponent(String(artist).split(/,\s*/)[0])}&title=${encodeURIComponent(title)}`);
          return v && v.album ? `<div class="muted rc-small">Billboard 200: peaked at ${peakLine(v.album)}</div>` : '';
        },
      };
      const S = { chart: api.storage.get('chChart') || 'hot100', date: api.storage.get('chDate') || '', year: +api.storage.get('chYear') || 1984 };
      // the Year-End view: a year's hundred with Spotify's measures, and how the hits changed decade by decade
      function yearEndHtml() {
        const y = get('ye|' + S.year, `api/radio/charts/year-end?year=${S.year}`);
        if (!y) return api.ui.skeleton(4);
        if (y.error || !y.list) return '<p class="muted">The Year-End lists are not ready yet.</p>';
        if (!y.list.length) return '<p class="muted">The Year-End lists are being copied to your NAS. This happens once, in a quiet moment.</p>';
        const years = []; for (let i = y.last || 2017; i >= (y.first || 1960); i--) years.push(i);
        const D = y.decades || [];
        return `<div class="chx-bar"><label class="muted">Year <select class="inp" data-c="year" aria-label="Year">${years.map(i => `<option value="${i}"${i === y.year ? ' selected' : ''}>${i}</option>`).join('')}</select></label>
            <button class="btn" data-c="playye">Play this year</button></div>
          <h3>Billboard Year-End Hot 100, ${y.year}</h3>
          <ol class="chx-week">${y.list.map(r => `<li><span class="chx-pos">${r.rank}</span><div><b>${E(r.title)}</b> <span class="muted">· <a href="#" data-c="artist" data-a="${E(r.artist)}">${E(r.artist)}</a></span>
            ${r.features ? `<div class="muted chx-sm">${E(featLine(r.features))}</div>` : ''}</div></li>`).join('')}</ol>
          ${D.length ? `<h3>The hits, decade by decade</h3><p class="muted chx-sm">Averages over each decade’s Year-End songs that Spotify measured. Energy, danceability, mood (Spotify calls it valence) and acoustic are Spotify’s own scores, 0 to 100.</p>
          <div class="chx-scroll"><table class="chx-t"><thead><tr><th>Decade</th><th>Songs</th><th>Tempo</th><th>Length</th><th>Energy</th><th>Danceability</th><th>Mood</th><th>Acoustic</th><th>In a major key</th><th>Explicit</th></tr></thead>
            <tbody>${D.map(d => `<tr><td>${d.decade}s</td><td>${d.measured}</td><td>${d.tempo ?? ''} BPM</td><td>${mmss(d.length)}</td><td>${d.energy ?? ''}</td><td>${d.danceability ?? ''}</td><td>${d.valence ?? ''}</td><td>${d.acousticness ?? ''}</td><td>${d.major ?? ''}%</td><td>${d.explicit ?? ''}%</td></tr>`).join('')}</tbody></table></div>` : ''}
          <p class="muted chx-src">${YSRC}</p>`;
      }
      // RPM, read from the scanned pages on the box (services/rpm.js): how far it's got, the scans behind this week, and
      // the pages that look wrong, each with its scan
      function rpmHtml(w) {
        const r = get('rpm', 'api/radio/charts/rpm'); if (!r || r.error) return '';
        const pages = w && w.week ? get('rpmp|' + w.week, 'api/radio/charts/rpm/pages?week=' + w.week) : null;
        const done = r.read + r.check + r.failed;
        return `<p class="muted chx-sm">${!r.indexed ? 'RPM Canada is read from its scanned pages, a few at a time, in the background. It starts soon.' : `RPM Canada, read from the scanned pages: ${done.toLocaleString()} of ${r.total.toLocaleString()} weekly pages so far${r.first ? `, ${E(day(r.first))} to ${E(day(r.last))}` : ''}.`}
            The scans come from Library and Archives Canada, by way of <a href="https://archive.org/details/rpm_dataset" target="_blank" rel="noopener">the RPM dataset</a>; letters can be misread, so each week links to its page.</p>
          ${pages && pages.length ? `<p class="chx-sm">${pages.map((p, i) => `<a href="${E(p.scan)}" target="_blank" rel="noopener">The scan${pages.length > 1 ? ' ' + (i + 1) : ''}</a>${p.status === 'check' ? ' <span class="muted">(looks incomplete)</span>' : ''}`).join(' · ')}</p>` : ''}
          ${r.toCheck.length ? `<details class="chx-sm"><summary>${r.toCheck.length} page${r.toCheck.length === 1 ? '' : 's'} to check</summary><ul class="chx-l">${r.toCheck.slice(0, 60).map(p => `<li>${E(day(p.week))}: ${p.entries} rows${p.missing ? `, ${p.missing} missing` : ''}${p.note ? ` · ${E(p.note)}` : ''} · <a href="${E(p.scan)}" target="_blank" rel="noopener">the scan</a> · <button class="btn sm ghost" data-c="rpm-again" data-n="${E(p.name)}">Read it again</button></li>`).join('')}</ul></details>` : ''}`;
      }
      api.views.add({ id: 'charts', group: 'music', order: 33, title: 'Charts', icon: '📈', subtitle: 'Any week of the Billboard charts since 1958', wide: true, render: el => {
        const st = get('status', 'api/radio/charts'), ye = S.chart === 'yearend', w = ye ? null : get(`w|${S.chart}|${S.date}`, `api/radio/charts/week?chart=${S.chart}&date=${encodeURIComponent(S.date)}`);
        const empty = st && !st.error && !Object.values(st.charts).some(c => c.entries);
        el.innerHTML = `<div class="chx-p">
          <p class="muted">Pick a week, and play that chart in order: your own songs in full where you have them, previews for the rest. From the ${SRC}; its makers note a few small errors.</p>
          <div class="chx-bar"><div class="kx-chips" role="tablist">${[['hot100', 'Hot 100'], ['bb200', 'Billboard 200'], ['uk_singles', 'UK singles'], ['uk_albums', 'UK albums'], ['uk_indie_albums', 'UK indie albums'], ['uk_vinyl_albums', 'UK vinyl'], ['nacc', 'College radio'], ['sp_ca', 'Spotify Canada'], ['sp_us', 'Spotify US'], ['sp_gb', 'Spotify UK'], ['sp_global', 'Spotify global'], ['rpm', 'Canada (RPM)'], ['yearend', 'Year-End']].map(([v, l]) => `<button class="kx-chip${S.chart === v ? ' on' : ''}" data-c="chart" data-v="${v}" role="tab" aria-selected="${S.chart === v}">${l}</button>`).join('')}</div>
            ${ye ? '' : `<label class="muted">Week of <input class="inp" type="date" data-c="date" value="${E(S.date)}" min="1958-08-04" aria-label="Week of"></label>`}
            ${(S.chart === 'hot100' || S.chart === 'rpm' || S.chart === 'uk_singles' || S.chart.startsWith('sp_')) && w && w.list && w.list.length ? `<button class="btn" data-c="play">Play this chart</button>${window.CadenceND && window.CadenceND.on ? ` <button class="btn ghost" data-c="nd">Save to Navidrome</button>` : ''}` : ''}</div>
          ${S.chart === 'rpm' ? rpmHtml(w) : ''}
          ${ye ? yearEndHtml() : empty ? '<p class="muted">The charts are being copied to your NAS. This happens once, in a quiet moment, and then weekly.</p>' : !w ? api.ui.skeleton(4) : w.error ? '<p class="muted">The charts are not ready yet.</p>' : !w.week ? '<p class="muted">No chart for that week.</p>' :
            `<h3>${E(w.name)}, week of ${E(day(w.week))}</h3>${w.via ? `<p class="muted">${w.chart === 'nacc' ? 'The free top 30, as posted on' : "Spotify's chart as posted on"} <a href="${E(w.via.url)}" target="_blank" rel="noopener">${E(w.via.name)}</a>. Kept here from the first week Stereo read it.</p>` : ''}<ol class="chx-week">${w.list.map(r => `<li><span class="chx-pos">${r.pos}</span>${window.CadenceRow ? window.CadenceRow(String(r.artist).split(/\s+(?:feat\.?|featuring|ft\.?|with|x)\s+/i)[0], r.title, w.kind === 'album' ? 'album' : 'song', w.name || 'charts') : ''}<div><b>${E(r.title)}</b> <span class="muted">· <a href="#" data-c="artist" data-a="${E(r.artist)}">${E(r.artist)}</a></span>${r.kexp ? ` <span class="muted chx-kx">· ${r.kexp.lead > 13 ? `KEXP had it ${r.kexp.lead < 61 ? Math.round(r.kexp.lead / 7) + ' weeks' : Math.round(r.kexp.lead / 30.44) + ' months'} before it charted` : 'KEXP plays it'}</span>` : ''}${r.mine ? ' <span class="muted chx-kx">· in your library</span>' : ''}
              <div class="muted chx-sm">${S.chart === 'rpm' ? '' : r.last ? `last week #${r.last}` : 'new this week'}${r.peak ? ` · peak #${r.peak}` : ''}${r.weeks ? ` · ${r.weeks} week${r.weeks === 1 ? '' : 's'} on` : ''}</div></div></li>`).join('')}</ol>`}</div>`;
        const root = el.querySelector('.chx-p');
        root.onclick = e => { const b = e.target.closest('[data-c]'); if (!b || b.tagName === 'INPUT' || b.tagName === 'SELECT') return; e.preventDefault();
          if (b.dataset.c === 'chart') { S.chart = b.dataset.v; api.storage.set('chChart', S.chart); api.ui.refresh(); }
          else if (b.dataset.c === 'nd' && w && w.list && window.CadenceND) window.CadenceND.save(`${w.name || 'Chart'}, week of ${w.week}`, w.list.map(r => ({ artist: String(r.artist).split(/\s+(?:feat\.?|featuring|ft\.?|with|x)\s+/i)[0], title: r.title })));
          else if (b.dataset.c === 'rpm-again') { fetch('api/radio/charts/rpm/again?name=' + encodeURIComponent(b.dataset.n), { method: 'POST' }).then(() => { b.textContent = 'In the queue'; b.disabled = true; }); }
          else if (b.dataset.c === 'artist' && window.CadenceArtist) window.CadenceArtist.open(b.dataset.a);
          else if (b.dataset.c === 'playye') { const y = C.get('ye|' + S.year); if (y && y.list && window.CadencePreview) window.CadencePreview.playAll(y.list.map(r => ({ artist: String(r.artist).split(/\s+(?:feat\.?|featuring|ft\.?)\s+/i)[0], title: r.title }))); }
          else if (b.dataset.c === 'play' && w && w.list && window.CadencePreview) window.CadencePreview.playAll(w.list.map(r => ({ artist: String(r.artist).split(/\s+(?:feat\.?|featuring|ft\.?)\s+/i)[0], title: r.title }))); };
        const ys = root.querySelector('[data-c=year]'); if (ys) ys.onchange = () => { S.year = +ys.value; api.storage.set('chYear', S.year); api.ui.refresh(); };
        const di = root.querySelector('[data-c=date]'); if (di) di.onchange = () => { S.date = di.value; api.storage.set('chDate', S.date); api.ui.refresh(); };
      } });
    },
  });
  const css = document.createElement('style');
  css.textContent = `.chx{margin-top:10px}.chx h4{margin:0 0 4px}.chx-h{margin:6px 0 2px;font-size:12px;text-transform:uppercase;letter-spacing:.05em}
    .chx-l{margin:0;padding-left:1.2em;font-size:14px;display:flex;flex-direction:column;gap:2px}.chx-src{font-size:12px;margin:6px 0 0}
    .chx-p{max-width:860px;display:flex;flex-direction:column;gap:10px}.chx-p h3{margin:4px 0}.chx-bar{display:flex;flex-wrap:wrap;gap:10px;align-items:center}
    .chx-week{list-style:none;margin:0;padding:0;display:flex;flex-direction:column;gap:6px}.chx-week li{display:flex;gap:12px;align-items:flex-start}
    .chx-scroll{overflow-x:auto}.chx-t{border-collapse:collapse;font-size:13px;min-width:640px}.chx-t th,.chx-t td{text-align:right;padding:6px 10px;border-bottom:1px solid var(--line);font-variant-numeric:tabular-nums;white-space:nowrap}
    .chx-t th:first-child,.chx-t td:first-child{text-align:left}.chx-t th{font-weight:600;color:var(--muted);font-size:12px}
    .chx-pos{min-width:2.2em;text-align:right;font-weight:700;font-variant-numeric:tabular-nums;font-size:18px}.chx-sm{font-size:12px}`;
  document.head.appendChild(css);
})();
