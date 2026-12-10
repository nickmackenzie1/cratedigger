/* The same buttons everywhere (user, 2026-12-10: "rock it"): every song and record row in the app gets one set of
   actions, Play (a preview, or the whole song when you have it), Want to hear, Get (digital, into your music folder),
   Want on vinyl (your Discogs wantlist, records only) and Facts, a drawer with everything Stereo knows about it from
   saved data (services/facts.js): KEXP and the other stations, every chart, the year-end and all-time lists, Pitchfork,
   your library. Pages call window.CadenceRow(artist, title, kind, from); kind is 'song' or 'album'. */
(() => {
  const E = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
  let API = null;
  window.CadenceRow = (artist, title, kind = 'song', from = '') => {
    if (!artist || !API) return '';
    const k = kind === 'album' || kind === 'albums' ? 'album' : 'song';
    const base = window.CadencePreview && window.CadencePreview.buttons ? window.CadencePreview.buttons(artist, title, k, from) : '';
    const facts = title ? `<button class="pv-b" data-facts="${k}" data-a="${E(artist)}" data-t="${E(title)}" aria-label="What Stereo knows about ${E(title)}" title="Facts: stations, charts, lists">${API.ui.icon('panel-right-open')}</button>` : '';
    return `<span class="rw-acts">${base.replace(/<\/span>$/, facts + '</span>') || facts}</span>`;
  };
  const mo = m => { if (!m) return ''; const d = new Date(String(m).length === 7 ? m + '-15' : m); return isNaN(d) ? String(m) : d.toLocaleDateString(undefined, { month: 'short', year: 'numeric' }); };
  const pl = (n, w) => `${(+n).toLocaleString()} ${w}${+n === 1 ? '' : 's'}`;
  function factsBody(f, kind, artist, title) {
    const sec = (h, items, src) => items.length ? `<section class="fx-s"><h4>${h}</h4><ul>${items.map(x => `<li>${x}</li>`).join('')}</ul>${src ? `<p class="muted fx-src">${src}</p>` : ''}</section>` : '';
    const st = (f.stations || []).map(s => `<b>${E(s.name)}</b> <span class="muted">${pl(s.plays, 'play')}${s.first ? ` · ${s.first === s.last ? mo(s.first) : `${mo(s.first)} to ${mo(s.last)}`}` : ''}</span>`);
    const kx = f.kexp ? [`<b>KEXP</b> <span class="muted">${pl(f.kexp.plays, 'play')} of songs from it · ${mo(f.kexp.first)} to ${mo(f.kexp.last)}</span>`] : [];
    const ch = (f.charts || []).map(c => `<b>${E(c.name)}</b> <span class="muted">${c.what === 'album' && kind === 'song' ? `the album ${E(c.title)} · ` : ''}peaked at #${c.peak}${c.peakWeek ? ` in ${E(String(c.peakWeek).slice(0, 4))}` : ''}${c.weeks ? ` · ${pl(c.weeks, 'week')}` : ''}</span>`);
    const L = f.lists || [], ye = L.filter(l => !l.canon), at = L.filter(l => l.canon);
    const li = l => `${l.pos ? `<b>#${l.pos}</b> ` : ''}<a href="${E(l.url)}" target="_blank" rel="noopener">${E(l.list || l.site)}</a> <span class="muted">· ${E(l.site)}${l.year ? ' · ' + l.year : ''}</span>`;
    const pf = f.pitchfork ? [`${f.pitchfork.url ? `<a href="${E(f.pitchfork.url)}" target="_blank" rel="noopener">Pitchfork: ${E(f.pitchfork.score)}</a>` : `Pitchfork: ${E(f.pitchfork.score)}`}${f.pitchfork.best ? ' · Best New Music' : ''} <span class="muted">${E(f.pitchfork.album || '')}${f.pitchfork.reviewer ? ' · ' + E(f.pitchfork.reviewer) : ''}</span>`] : [];
    const lib = f.library ? [f.library.song ? 'In your Navidrome library' : f.library.artistSongs ? `Not this one, but ${pl(f.library.artistSongs, 'song')} by ${E(artist)} in your library` : 'Not in your Navidrome library'] : [];
    const body = [sec('On the radio', [...kx, ...st], 'From KEXP\'s playlist, Station histories and the stations you keep.'), sec('On the charts', ch, 'From the charts Stereo keeps.'),
      sec('On year-end lists', ye.map(li), ''), sec('On the all-time lists', at.map(li), at.length ? 'From the Album List of Lists, a Google Sheet by Reddit user u/PMc1579.' : ''),
      sec('Reviews', pf, ''), sec('Yours', lib, '')].join('');
    return body || '<p class="muted">Nothing saved about it yet: no station, chart or list Stereo keeps has it.</p>';
  }
  async function open(kind, artist, title) {
    const head = `<span class="fx-h"><b>${E(title)}</b><span class="muted"> · ${E(artist)}${kind === 'album' ? ' · record' : ''}</span></span>`;
    const links = `<p class="fx-go"><a href="#" data-artist="${E(artist)}">The artist's page</a>${kind === 'song' ? ` · <a href="#view-song" data-song="${E(title)}" data-song-artist="${E(artist)}">The song's page</a>` : ''}</p>`;
    API.ui.modal(head, `<div class="fx">${API.ui.skeleton(3, 'Looking it up')}</div>`, '', 'fx-modal');
    const u = kind === 'album' ? `api/radio/facts/album?artist=${encodeURIComponent(artist)}&album=${encodeURIComponent(title)}` : `api/radio/facts/song?artist=${encodeURIComponent(artist)}&title=${encodeURIComponent(title)}`;
    const f = await fetch(u).then(r => r.ok ? r.json() : null).catch(() => null);
    const box = document.querySelector('#modal .fx'); if (!box) return;
    box.innerHTML = `<div class="fx-acts">${window.CadenceRow(artist, title, kind, 'facts').replace(/<button class="pv-b" data-facts[^>]*>[\s\S]*?<\/button>/, '')}</div>${!f || f.error ? `<p class="muted">${E((f && f.error) || "Couldn't look it up just now.")}</p>` : factsBody(f, kind, artist, title)}${links}`;
  }
  window.CadenceFacts = { open };
  document.addEventListener('click', e => {
    const b = e.target.closest('[data-facts]'); if (!b) return; e.preventDefault(); e.stopPropagation();
    open(b.dataset.facts === 'album' ? 'album' : 'song', b.dataset.a, b.dataset.t);
  }, true);
  // links inside the drawer close it on the way
  document.addEventListener('click', e => { if (e.target.closest('#modal .fx-go a') && API) setTimeout(() => { const c = document.querySelector('#modal [data-act="close-modal"]'); if (c) c.click(); }, 0); });

  Cadence.registerPlugin({
    id: 'rows', name: 'Song and record actions', version: '1.0.0', category: 'Media', spaces: ['life'],
    tagline: 'Play, Get, Want on vinyl and Facts beside every song and record.',
    setup(api) {
      API = api;
      const css = document.createElement('style');
      css.textContent = `.rw-acts{display:inline-flex;flex:none}.fx-h{display:flex;gap:4px;align-items:baseline;flex-wrap:wrap;min-width:0}
        .fx{display:flex;flex-direction:column;gap:14px;max-width:560px}.fx-s h4{margin:0 0 6px;font-size:13px;text-transform:uppercase;letter-spacing:.06em;color:var(--muted)}
        .fx-s ul{list-style:none;margin:0;padding:0;display:grid;gap:5px;font-size:14px}.fx-src{font-size:12px;margin:6px 0 0}.fx-go{font-size:13px;margin:0}.fx-acts .pv-btns{gap:6px}
        .tr-wr{display:grid;grid-template-columns:auto 1fr;column-gap:8px;align-items:start}.tr-wr>.rw-acts{grid-row:span 3}.yl-r>.rw-acts,.rc-li>.rw-acts{align-self:flex-start}`;
      document.head.appendChild(css);
    },
  });
})();
