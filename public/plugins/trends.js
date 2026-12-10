/* Trends (user, 2026-11-30): fixed lists on real numbers from KEXP's history, your station histories, the Billboard
   charts and your Discogs shelf (server/services/trends.js), each saying where its numbers come from. Worked out once a
   week, early in the morning. */
(() => {
  const E = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const yr = d => (d ? String(d).slice(0, 4) : '');
  const day = d => (d ? new Date(String(d).slice(0, 10) + 'T12:00:00Z').toLocaleDateString('en-CA', { year: 'numeric', month: 'short', day: 'numeric', timeZone: 'UTC' }) : '');
  const pl = (n, w) => `${(+n || 0).toLocaleString()} ${w}${+n === 1 ? '' : 's'}`;
  const TABS = [['sleepers', 'Sleepers'], ['afterlife', 'Afterlife'], ['forgotten', 'Forgotten number ones'], ['early', 'Early ears'], ['lifespans', 'Chart lifespans'], ['shelf', 'Your shelf'], ['canada', 'Canada vs US']];
  Cadence.registerPlugin({
    id: 'trends', name: 'Trends', version: '1.0.0', category: 'Media', color: '#5a7d5a',
    icon: '<path d="M3 17l6-6 4 4 8-8"/><path d="M14 7h7v7"/>',
    tagline: 'KEXP, your stations and the charts, side by side.',
    description: 'Lists worked out from real plays and chart weeks: songs KEXP kept playing that never charted, old hits still on the radio, number ones nobody plays, songs KEXP played before they charted, how long hits lasted by decade, and your shelf against the Billboard 200.',
    setup(api) {
      const S = { tab: api.storage.get('trTab') || 'sleepers', who: {}, c: {} };
      const get = (k, u) => { if (k in S.c) return S.c[k]; S.c[k] = null; fetch(u).then(r => r.json()).catch(e => ({ error: e.message })).then(v => { S.c[k] = v; api.ui.refresh(); }); return null; };
      const a = n => `<a href="#" data-t="artist" data-a="${E(n)}">${E(n)}</a>`;
      const play = (artist, title) => `<button class="btn sm ghost" data-t="play" data-a="${E(artist)}" data-s="${E(title)}">Play</button>`;
      api.views.add({ id: 'trends', group: 'music', order: 34, title: 'Trends', icon: '📊', subtitle: 'KEXP, your stations and the charts, side by side', wide: true, render: el => {
        const d = get('t', 'api/radio/trends');
        let inner = '';
        if (!d) inner = api.ui.skeleton(4);
        else if (d.error) inner = `<p class="muted">${E(d.error)}</p>`;
        else if (d.building && S.tab !== 'shelf') inner = '<p class="muted">The trends are worked out once a week, early in the morning, after the charts and KEXP history are in. Check back tomorrow.</p>';
        else if (S.tab === 'sleepers') inner = `<p class="muted">Songs KEXP has played at least a dozen times across eight years or more, and that never made the Billboard Hot 100.</p>
          <ol class="tr-l">${d.sleepers.map(r => `<li class="tr-wr">${window.CadenceRow ? window.CadenceRow(r.artist, r.song, 'song', 'trends') : ''}<div><b>${E(r.song)}</b> · ${a(r.artist)}</div><div class="muted tr-sm">${pl(r.plays, 'play')} on KEXP, ${yr(r.first)}–${yr(r.last)}${r.recent ? ` · ${r.recent} in the last two years` : ''} ${play(r.artist, r.song)}</div></li>`).join('')}</ol>`;
        else if (S.tab === 'afterlife') inner = `<p class="muted">Top-10 hits from before 2000 that KEXP or your other stations played in the last two years.</p>
          <ol class="tr-l">${d.afterlife.map(r => `<li class="tr-wr">${window.CadenceRow ? window.CadenceRow(r.artist, r.title, 'song', 'trends') : ''}<div><b>${E(r.title)}</b> · ${a(r.artist)}</div><div class="muted tr-sm">#${r.peak} in ${yr(r.peak_week)} · ${r.kexp ? pl(r.kexp, 'KEXP play') : ''}${r.kexp && r.radio ? ', ' : ''}${r.radio ? `${pl(r.radio, 'play')} on ${pl(r.stations, 'other station')}` : ''} lately ${play(r.artist, r.title)}</div></li>`).join('')}</ol>`;
        else if (S.tab === 'forgotten') inner = `<p class="muted">Billboard number ones that neither KEXP nor any of your other stations played in the last two years.</p>
          <ol class="tr-l">${d.forgotten.map(r => `<li class="tr-wr">${window.CadenceRow ? window.CadenceRow(r.artist, r.title, 'song', 'trends') : ''}<div><b>${E(r.title)}</b> · ${a(r.artist)}</div><div class="muted tr-sm">Number one in ${yr(r.peak_week)} · ${r.weeks} weeks on the chart${r.kexpEver ? ` · KEXP played it ${pl(r.kexpEver, 'time')}, longer ago` : ''} ${play(r.artist, r.title)}</div></li>`).join('')}</ol>`;
        else if (S.tab === 'early') inner = `${d.ears && d.ears.length ? `<h3>Early ears</h3><p class="muted">KEXP DJs, by how many artists they played at least a month before the artist first made the Hot 100 or Canada's RPM chart. "First" is how many of those they played before anyone else at KEXP.</p>
          <table class="tr-t tr-ears"><thead><tr><th>DJ</th><th>Early on</th><th>First</th><th>Usually ahead by</th></tr></thead><tbody>${d.ears.map((e, i) => `<tr><td><details${i === 0 ? ' open' : ''}><summary><b>${E(e.dj)}</b></summary>
            <ul class="tr-ex">${e.examples.map(x => `<li>${a(x.artist)} <span class="muted tr-sm">· first played ${E(day(x.firstPlay))}, charted ${E(day(x.charted))} (peak #${x.peak})${x.first ? ' · first at KEXP' : ''}</span></li>`).join('')}</ul></details></td>
            <td>${pl(e.artists, 'artist')}</td><td>${e.first}</td><td>${e.medianLead >= 730 ? Math.round(e.medianLead / 365) + ' years' : e.medianLead >= 60 ? Math.round(e.medianLead / 30) + ' months' : pl(e.medianLead, 'day')}</td></tr>`).join('')}</tbody></table>
          <h3>Songs KEXP heard first</h3>` : ''}<p class="muted">Songs KEXP played at least two weeks before they first made the Billboard Hot 100, longest lead first. "Who" looks up the DJ.</p>
          <ol class="tr-l">${d.early.map((r, i) => { const w = S.who[i]; return `<li class="tr-wr">${window.CadenceRow ? window.CadenceRow(r.artist, r.title, 'song', 'trends') : ''}<div><b>${E(r.title)}</b> · ${a(r.artist)}</div><div class="muted tr-sm">KEXP first played it ${E(day(r.kexpFirst))}; it first charted ${E(day(r.first_week))} and peaked at #${r.peak}
            <button class="btn sm ghost" data-t="who" data-i="${i}">Who</button>${w === 'busy' ? ' Looking…' : w ? ` ${E(w.hosts || 'A KEXP DJ')}${w.program ? ` (${E(w.program)})` : ''}` : ''}</div></li>`; }).join('')}</ol>`;
        else if (S.tab === 'lifespans') inner = `<p class="muted">How many weeks a Billboard Hot 100 song stayed on the chart, by the decade it first charted.</p>
          <table class="tr-t"><thead><tr><th>Decade</th><th>Songs</th><th>Average weeks</th><th>Top 10s</th><th>Number ones</th><th>Number ones, weeks</th><th>Longest</th></tr></thead><tbody>
          ${d.lifespans.map(r => { const lg = (d.longest || []).find(x => x.decade === r.decade); return `<tr><td>${E(r.decade)}</td><td>${r.songs.toLocaleString()}</td><td>${r.avgWeeks}</td><td>${r.avgWeeksTop10 ?? ''}</td><td>${r.numberOnes}</td><td>${r.avgWeeksNumberOne ?? ''}</td><td>${lg ? `${E(lg.title)} · ${E(lg.artist)} (${lg.weeks})` : r.longest}</td></tr>`; }).join('')}</tbody></table>`;
        else if (S.tab === 'shelf') { const s = get('shelf', 'api/radio/trends/shelf');
          inner = !s ? api.ui.skeleton(3) : s.error ? `<p class="muted">${E(s.error)}</p>` : s.none ? '<p class="muted">Connect Discogs to see your shelf here.</p>' :
            `<p class="muted">${pl(s.charted.length, 'record')} of your ${s.records.toLocaleString()} made the Billboard 200${s.top10 ? `, ${s.top10} of them the top 10` : ''}${s.numberOnes ? ` and ${s.numberOnes} went to number one` : ''}.${s.peakYear ? ` Your shelf's busiest year is ${s.peakYear.year} (${pl(s.peakYear.records, 'record')}).` : ''}</p>
            <div class="tr-dec">${Object.entries(s.decades).sort().map(([k, n]) => `<span><b>${E(k)}</b> ${n}</span>`).join('')}</div>
            <ol class="tr-l">${s.charted.map(r => `<li class="tr-wr">${window.CadenceRow ? window.CadenceRow(r.artist, r.title, 'song', 'trends') : ''}<div><b>${E(r.title)}</b> · ${a(r.artist)}</div><div class="muted tr-sm">Peaked at #${r.peak} in ${yr(r.peakWeek)} · ${pl(r.weeks, 'week')} on the Billboard 200</div></li>`).join('')}</ol>`; }
        else if (S.tab === 'canada') { const c = get('canada', 'api/radio/trends/canada');
          const us = r => r.us_peak ? `#${r.us_peak} in the US` : 'never on the Hot 100';
          inner = !c ? api.ui.skeleton(3) : c.error ? `<p class="muted">${E(c.error)}</p>` : !c.weeks ? '<p class="muted">The RPM charts (1964–2000) are being read from their scanned pages on your box, a few at a time. This fills in as they come.</p>'
            : `<p class="muted">From ${pl(c.weeks, 'week')} of RPM's Top Singles read so far (${E(day(c.first))} to ${E(day(c.last))}): ${pl(c.ones, 'number one')}, ${c.both} of them number one in the US too. Read from scans, so a title can be off: each week on Charts links to its page.</p>
              <h3>Big in Canada</h3><p class="muted tr-sm">Top 10 on RPM, and no higher than 40 on Billboard's Hot 100 (or not on it at all).</p>
              <ol class="tr-l">${c.here.map(r => `<li class="tr-wr">${window.CadenceRow ? window.CadenceRow(r.artist, r.title, 'song', 'trends') : ''}<div><b>${E(r.title)}</b> · ${a(r.artist)}</div><div class="muted tr-sm">#${r.peak} in Canada, ${yr(r.peak_week)} · ${pl(r.weeks, 'week')} on RPM · ${us(r)}</div></li>`).join('')}</ol>
              ${c.there.length ? `<h3>Big in the US</h3><p class="muted tr-sm">Top 5 on the Hot 100, and only past 30 on RPM.</p>
              <ol class="tr-l">${c.there.map(r => `<li class="tr-wr">${window.CadenceRow ? window.CadenceRow(r.artist, r.title, 'song', 'trends') : ''}<div><b>${E(r.title)}</b> · ${a(r.artist)}</div><div class="muted tr-sm">#${r.us_peak} in the US, ${yr(r.us_week)} · #${r.peak} in Canada</div></li>`).join('')}</ol>` : ''}`; }
        el.innerHTML = `<div class="tr"><div class="kx-chips" role="tablist">${TABS.map(([v, l]) => `<button class="kx-chip${S.tab === v ? ' on' : ''}" data-t="tab" data-v="${v}" role="tab" aria-selected="${S.tab === v}">${l}</button>`).join('')}</div>
          ${d && d.at ? `<p class="muted tr-src">From KEXP's play history, your station histories, the Billboard chart archive and your Discogs shelf. Worked out ${E(new Date(d.at).toLocaleDateString('en-CA', { month: 'short', day: 'numeric' }))}.</p>` : ''}${inner}</div>`;
        el.querySelector('.tr').onclick = e => { const b = e.target.closest('[data-t]'); if (!b) return; e.preventDefault();
          if (b.dataset.t === 'tab') { S.tab = b.dataset.v; api.storage.set('trTab', S.tab); api.ui.refresh(); }
          else if (b.dataset.t === 'artist' && window.CadenceArtist) window.CadenceArtist.open(b.dataset.a);
          else if (b.dataset.t === 'play' && window.CadencePreview) window.CadencePreview.play(b.dataset.a, b.dataset.s);
          else if (b.dataset.t === 'who') { const i = +b.dataset.i, r = d.early[i]; S.who[i] = 'busy'; api.ui.refresh();
            fetch(`api/radio/trends/first?artist=${encodeURIComponent(r.kArtist)}&song=${encodeURIComponent(r.kSong)}`).then(x => x.json()).catch(() => null).then(v => { S.who[i] = v || {}; api.ui.refresh(); }); } };
      } });
    },
  });
  const css = document.createElement('style');
  css.textContent = `.tr{max-width:900px;display:flex;flex-direction:column;gap:10px}.tr-src{font-size:12px;margin:0}
    .tr-l{margin:0;padding-left:1.8em;display:flex;flex-direction:column;gap:8px;font-size:14px}.tr-sm{font-size:12px;display:flex;flex-wrap:wrap;gap:6px;align-items:center}
    .tr-ears td{vertical-align:top}.tr-ears summary{cursor:pointer}.tr-ex{margin:6px 0 4px;padding-left:1.1em;text-align:left;white-space:normal}
    .tr-t{border-collapse:collapse;font-size:13px;width:100%}.tr-t th,.tr-t td{text-align:left;padding:5px 8px;border-bottom:1px solid var(--line)}.tr-t th{font-weight:600;color:var(--muted)}
    .tr-dec{display:flex;flex-wrap:wrap;gap:12px;font-size:13px}`;
  document.head.appendChild(css);
})();
