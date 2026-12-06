/* Song page (2026-12-05, user picked 8–11 from the backlog): everything real that's known about one song, each part from
   its own source and credited, loaded one part at a time so a slow source doesn't hold up the rest:
   - KEXP: plays, first and last, and What KEXP DJs have said (every comment, the same words once, notes about gigs and
     thank-yous kept apart);
   - the charts: Hot 100 peak and weeks, Year-End ranks, and Spotify's measures (tempo, key, energy) from Zhao's copy;
   - Genius: the song's description, and what it samples, what sampled it, covers and remixes (with a Genius token);
   - Wikipedia: the song's article (background, writing, recording), found through MusicBrainz and Wikidata;
   - MusicBrainz: who wrote, produced, engineered and played on it, each name opening everything else they're credited on.
   Nothing written by a model. Opened with window.CadenceSong.open(artist, title), or any element with data-song and
   data-song-artist. */
(() => {
  const E = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const enc = encodeURIComponent;
  const day = t => new Date(t).toLocaleDateString('en-CA', { year: 'numeric', month: 'short', day: 'numeric' });
  const yr = t => new Date(t).getFullYear();
  const getJson = async u => { const r = await fetch(u); const j = await r.json().catch(() => ({})); if (!r.ok) throw new Error(j.error || 'HTTP ' + r.status); return j; };
  let cur = null;
  try { cur = JSON.parse(sessionStorage.getItem('cadence.song') || 'null'); } catch (e) {}
  const parts = {};     // key → data | null (loading) | { error }
  window.CadenceSong = {
    open(artist, title) {
      if (!artist || !title) return;
      cur = { artist: String(artist), title: String(title) };
      try { sessionStorage.setItem('cadence.song', JSON.stringify(cur)); } catch (e) {}
      if (location.hash !== '#view-song') location.hash = 'view-song'; else window.dispatchEvent(new Event('cadence-song'));
    },
    // other plugins add a part (Genius, Wikipedia, credits…): { id, order, title, url(artist, title), html(data, cur), empty }
    parts: [],
    add(part) { this.parts.push(part); this.parts.sort((a, b) => (a.order ?? 50) - (b.order ?? 50)); },
  };
  // any <… data-song="Title" data-song-artist="Artist"> opens the song page
  document.addEventListener('click', e => {
    const el = e.target.closest('[data-song][data-song-artist]'); if (!el || e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey) return;
    e.preventDefault(); window.CadenceSong.open(el.dataset.songArtist, el.dataset.song);
  });

  const S = window.CadenceSong;
  // the parts that come with the page: KEXP, the charts, and what KEXP DJs have said
  S.add({ id: 'kexp', order: 10, url: (a, t) => `api/radio/kexp?view=song&artist=${enc(a)}&song=${enc(t)}`, head: true });
  S.add({ id: 'charts', order: 20, url: (a, t) => `api/radio/charts/song?artist=${enc(a)}&title=${enc(t)}`, head: true });
  S.add({
    id: 'said', order: 30, title: 'What KEXP DJs have said', url: (a, t) => `api/radio/kexp?view=said&artist=${enc(a)}&song=${enc(t)}`,
    html: list => {
      if (!Array.isArray(list) || !list.length) return '';
      const one = c => `<li><blockquote>${E(c.comment)}</blockquote><div class="muted so-by">${c.hosts.length ? E(c.hosts.join(', ')) : 'A KEXP DJ'}${c.program ? ` · ${E(c.program)}` : ''} · ${E(day(c.at))}${c.times > 1 ? ` · said ${c.times} times${yr(c.last) !== yr(c.at) ? ` up to ${yr(c.last)}` : ''}` : ''}</div></li>`;
      const about = list.filter(c => !c.notice), other = list.filter(c => c.notice);
      return `${about.length ? `<ol class="so-said">${about.map(one).join('')}</ol>` : ''}
        ${other.length ? `<details class="so-more"><summary class="muted">Other notes: gigs, sessions, thank-yous (${other.length})</summary><ol class="so-said">${other.map(one).join('')}</ol></details>` : ''}
        <p class="muted so-src">From KEXP's playlists, in the DJs' own words.</p>`;
    },
  });

  Cadence.registerPlugin({
    id: 'song', name: 'Song pages', version: '1.0.0', category: 'Music', color: '#5b6b7a',
    icon: '<circle cx="8" cy="18" r="4"/><path d="M12 18V2l7 4"/>',
    tagline: 'Everything real that is known about one song, each part credited.',
    description: 'Open any song from KEXP history or an artist page: its KEXP plays, what KEXP DJs have said about it, how it charted, and (where the sources know it) its story, samples, covers and credits.',
    setup(api) {
      const load = (p, c) => {
        const k = p.id + '|' + c.artist + '|' + c.title;
        if (parts[k] !== undefined) return parts[k];
        parts[k] = null;
        getJson(p.url(c.artist, c.title)).then(v => { parts[k] = v; }, e => { parts[k] = { error: e.message }; })
          .then(() => { if (api.ui.currentRoute() === 'view-song') api.ui.refresh(); });
        return null;
      };
      window.addEventListener('cadence-song', () => { if (api.ui.currentRoute() === 'view-song') api.ui.refresh(); });
      api.views.add({ id: 'song', group: 'music', order: 99, title: 'Song', icon: '🎵', hidden: true, wide: true, render: el => {
        if (!cur) { el.innerHTML = '<p class="muted">Pick a song from KEXP history or an artist page.</p>'; return; }
        const c = cur, got = id => { const p = S.parts.find(x => x.id === id); return p ? load(p, c) : null; };
        const kx = got('kexp'), ch = got('charts');
        const k = kx && !kx.error ? kx : null, song = ch && !ch.error ? ch.song : null, ye = ch && !ch.error ? ch.yearEnd : null, f = ye && ye.features;
        const facts = [
          k && `${k.plays.length.toLocaleString()}${k.plays.length >= 500 ? '+' : ''} KEXP play${k.plays.length === 1 ? '' : 's'}, ${yr(k.plays[k.plays.length - 1].at)}–${yr(k.plays[0].at)}`,
          song && `Hot 100: peaked at #${song.peak} in ${song.peakWeek.slice(0, 4)} · ${song.weeks} week${song.weeks === 1 ? '' : 's'}`,
          ye && ye.years.length && `Year-End: ${ye.years.map(y => `#${y.rank} in ${y.year}`).join(', ')}`,
        ].filter(Boolean);
        const meas = f ? [f.tempo && `${f.tempo} BPM`, f.key, f.length && `${Math.floor(f.length / 60)}:${String(f.length % 60).padStart(2, '0')}`, f.energy != null && `energy ${f.energy}`, f.danceability != null && `danceability ${f.danceability}`, f.valence != null && `mood ${f.valence}`].filter(Boolean) : [];
        const title = (k && k.song) || c.title, artist = (k && k.artist) || c.artist;
        const sections = S.parts.filter(p => !p.head).map(p => {
          const d = load(p, c);
          if (d === null) return `<section class="so-sec" aria-busy="true"><h3>${E(p.title)}</h3><p class="muted">Looking…</p></section>`;
          if (d.error) return p.quietErrors ? '' : `<section class="so-sec"><h3>${E(p.title)}</h3><p class="muted">Couldn't reach it right now.</p></section>`;
          const h = p.html(d, c); return h ? `<section class="so-sec"><h3>${E(p.title)}</h3>${h}</section>` : (p.empty ? `<section class="so-sec"><h3>${E(p.title)}</h3><p class="muted">${p.empty(d)}</p></section>` : '');
        }).join('');
        el.innerHTML = `<div class="so">
          <header class="so-head"><div><h2>${E(title)}</h2><p class="so-a"><a href="#" data-artist="${E(artist)}">${E(artist)}</a>${k && k.album ? ` <span class="muted">· ${E(k.album)}</span>` : ''}</p>
            <div class="so-act"><button class="btn" id="so-play">${api.ui.icon('play')}Play</button>${k ? `<button class="btn ghost" id="so-kexp">${api.ui.icon('radio')}Every KEXP play</button>` : ''}</div></div></header>
          ${facts.length ? `<p class="so-facts">${facts.map(E).join('<span class="muted"> · </span>')}</p>` : !kx || !ch ? '<p class="muted">Loading…</p>' : ''}
          ${meas.length ? `<p class="so-facts muted">${meas.map(E).join(' · ')} <span class="so-src">(Spotify's measures, from <a href="https://github.com/zhao1701/spotify-song-lyric-analysis" target="_blank" rel="noopener">Zhao's Year-End dataset</a>)</span></p>` : ''}
          ${sections}</div>`;
        const pl = el.querySelector('#so-play'); if (pl) pl.onclick = () => window.CadencePreview && window.CadencePreview.playAll([{ artist, title }]);
        const kb = el.querySelector('#so-kexp'); if (kb) kb.onclick = () => window.CadenceKexpHistory && window.CadenceKexpHistory.song && window.CadenceKexpHistory.song(artist, title);
      } });
      const css = document.createElement('style'); css.textContent = CSS; document.head.appendChild(css);
    },
  });
  const CSS = `
    .so{max-width:860px;margin:0 auto}.so-head h2{margin:0 0 4px}.so-a{margin:0 0 10px}.so-act{display:flex;gap:8px;flex-wrap:wrap}
    .so-facts{margin:12px 0 0;font-size:14px}.so-src{font-size:12px}.so-sec{margin-top:24px}.so-sec h3{margin:0 0 10px;font-size:16px}
    .so-said{margin:0;padding-left:0;list-style:none;display:flex;flex-direction:column;gap:14px}
    .so-said blockquote{margin:0;padding-left:12px;border-left:2px solid var(--line);white-space:pre-line;font-size:14px;line-height:1.5}
    .so-by{font-size:12px;margin:4px 0 0 14px}.so-more{margin-top:14px}.so-more summary{cursor:pointer}.so-more .so-said{margin-top:10px}`;
})();
