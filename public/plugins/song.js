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
    id: 'said', order: 30, col: 'notes', title: 'What KEXP DJs have said', url: (a, t) => `api/radio/kexp?view=said&artist=${enc(a)}&song=${enc(t)}`,
    html: list => {
      if (!Array.isArray(list) || !list.length) return '';
      const one = c => `<li><blockquote>${E(c.comment)}</blockquote><div class="muted so-by">${c.hosts.length ? E(c.hosts.join(', ')) : 'A KEXP DJ'}${c.program ? ` · ${E(c.program)}` : ''} · ${E(day(c.at))}${c.times > 1 ? ` · said ${c.times} times${yr(c.last) !== yr(c.at) ? ` up to ${yr(c.last)}` : ''}` : ''}</div></li>`;
      const about = list.filter(c => !c.notice), other = list.filter(c => c.notice);
      return `${about.length ? `<ol class="so-said">${about.map(one).join('')}</ol>` : ''}
        ${other.length ? `<details class="so-more"><summary class="muted">Other notes: gigs, sessions, thank-yous (${other.length})</summary><ol class="so-said">${other.map(one).join('')}</ol></details>` : ''}
        <p class="muted so-src">From KEXP's playlists, in the DJs' own words.</p>`;
    },
  });

  // Genius: the song's story, and what it samples, what sampled it, covers and remixes
  const gUrl = (a, t) => `api/radio/song-info/genius?artist=${enc(a)}&title=${enc(t)}`;
  const para = t => String(t).split(/\n{2,}/).map(x => `<p>${E(x.trim())}</p>`).join('');
  S.add({
    id: 'genius', order: 24, col: 'notes', title: 'On Genius', url: gUrl, quietErrors: true,
    html: g => g.off || g.none || !g.description ? '' : `<div class="so-text">${para(g.description)}</div><p class="muted so-src">Written by Genius contributors. <a href="${E(g.url)}" target="_blank" rel="noopener">Read it on Genius</a></p>`,
    empty: g => g.off ? 'Add a Genius token in Settings → Connections to see songs\' stories, samples and covers from Genius.' : '',
  });
  S.add({
    id: 'wiki', order: 26, col: 'notes', title: 'On Wikipedia', url: (a, t) => `api/radio/song-info/wiki?artist=${enc(a)}&title=${enc(t)}`, quietErrors: true,
    html: w => w.none ? '' : `<div class="so-text">${para(w.lead)}</div>${w.sections.map(x => `<details class="so-more"><summary>${E(x.title)}</summary><div class="so-text">${para(x.text)}</div></details>`).join('')}
      <p class="muted so-src">From the Wikipedia article <a href="${E(w.url)}" target="_blank" rel="noopener">${E(w.page)}</a> (CC BY-SA), found through MusicBrainz and Wikidata.</p>`,
  });
  S.add({
    id: 'related', order: 40, col: 'side', title: 'Samples, covers and remixes', url: gUrl, quietErrors: true,
    html: g => !g.relationships || !g.relationships.length ? '' : g.relationships.map(r => `<h4 class="so-h">${E(r.label)}</h4><ul class="so-rel">${r.songs.map(x => `<li><a href="#view-song" data-song="${E(x.title)}" data-song-artist="${E(x.artist || '')}"><b>${E(x.title)}</b></a> <span class="muted">· <a href="#" data-artist="${E(x.artist || '')}">${E(x.artist || '')}</a>${x.year ? ' · ' + E(x.year) : ''}</span></li>`).join('')}</ul>`).join('')
      + `<p class="muted so-src">From <a href="${E(g.url)}" target="_blank" rel="noopener">Genius</a>.</p>`,
  });
  // Marrying the data (2026-12-09, user: "all of them"): the other sources on the song page, one request for all of them
  // (services/facts.js): the other stations, every chart, the year-end lists, Pitchfork's review, your library; and
  // Heard it first (KEXP's first play against the stations and charts whose history here starts earlier)
  const fUrl = (a, t) => `api/radio/facts/song?artist=${enc(a)}&title=${enc(t)}`;
  const mo = m => { const [y, mm] = String(m).split('-'); return new Date(Date.UTC(+y, +mm - 1, 15)).toLocaleDateString(undefined, { month: 'short', year: 'numeric', timeZone: 'UTC' }); };
  const gap = d => { const a = Math.abs(d); return a === 0 ? 'the same day' : (a < 14 ? `${a} day${a === 1 ? '' : 's'}` : a < 61 ? `${Math.round(a / 7)} weeks` : a < 730 ? `${Math.round(a / 30.44)} months` : `${Math.round(a / 365.25)} years`) + (d > 0 ? ' later' : ' earlier'); };
  S.add({
    id: 'first', order: 12, col: 'side', title: 'Heard it first', url: (a, t) => `api/radio/kexp?view=first&artist=${enc(a)}&song=${enc(t)}`, quietErrors: true,
    html: r => {
      if (!r || !r.kexp) return '';
      const k = r.kexp, head = k.fromStart ? `Already in KEXP's playlist when the saved history starts (${E(day(k.historyFrom))}).` : `KEXP first played it ${E(day(k.first))}${k.program ? ` on ${E(k.program)}` : ''}${k.dj ? `, with ${E(k.dj)}` : ''}.`;
      return `<p>${head}</p>${r.others.length ? `<ul class="so-rel">${r.others.map(x => `<li><b>${E(x.name)}</b> <span class="muted">${k.fromStart ? 'first ' + E(day(x.first)) : gap(x.days)}${x.peak ? ` · peaked at ${x.peak}` : ''}</span></li>`).join('')}</ul>` : '<p class="muted">No other station or chart here had it before then.</p>'}
        ${r.later ? `<p class="muted so-src">${r.later} more station${r.later === 1 ? '' : 's'} or chart${r.later === 1 ? '' : 's'} had it too, but their history here starts after KEXP's first play.</p>` : ''}`;
    },
  });
  S.add({
    id: 'stations', order: 14, col: 'side', title: 'On other stations', url: fUrl, quietErrors: true,
    html: f => !f.stations || !f.stations.length ? '' : `<ul class="so-rel">${f.stations.slice(0, 10).map(x => `<li><b>${E(x.name)}</b> <span class="muted">${x.plays.toLocaleString()} play${x.plays === 1 ? '' : 's'} · ${x.first === x.last ? mo(x.first) : `${mo(x.first)} to ${mo(x.last)}`}${x.kind === 'kept' ? ' · a station you keep' : ''}</span></li>`).join('')}</ul>
      <p class="muted so-src">From Station histories and the stations you keep on Radio.</p>`,
  });
  S.add({
    id: 'allcharts', order: 16, col: 'side', title: 'On the charts', url: fUrl, quietErrors: true,
    html: f => !f.charts || !f.charts.length ? '' : `<ul class="so-rel">${f.charts.map(c => `<li><b>${E(c.name)}</b> <span class="muted">${c.what === 'album' ? `the album ${E(c.title)} · ` : ''}peaked at #${c.peak}${c.peakWeek ? ` in ${E(String(c.peakWeek).slice(0, 4))}` : ''}${c.weeks ? ` · ${c.weeks} week${c.weeks === 1 ? '' : 's'}` : ''}${c.first ? ` · first ${E(day(c.first))}` : ''}</span></li>`).join('')}</ul>
      <p class="muted so-src">From the charts Stereo keeps (officialcharts.com, kworb.net, naccchart.com and the Billboard archive).</p>`,
  });
  S.add({
    id: 'lists', order: 28, col: 'notes', title: 'On year-end lists', url: fUrl, quietErrors: true,
    html: f => !f.lists || !f.lists.length ? '' : `<ul class="so-rel">${f.lists.map(l => `<li>${l.pos ? `<b>#${l.pos}</b> ` : ''}<a href="${E(l.url)}" target="_blank" rel="noopener">${E(l.list || l.site)}</a> <span class="muted">· ${E(l.site)}${l.kind === 'albums' && f.album ? ` · the album ${E(f.album)}` : ''}</span></li>`).join('')}</ul>
      <p class="muted so-src">From the year-end lists Stereo reads, linked to each list.</p>`,
  });
  S.add({
    id: 'pitchfork', order: 22, col: 'notes', title: 'Pitchfork on the album', url: fUrl, quietErrors: true,
    html: f => !f.pitchfork ? '' : `<p><b>${E(f.pitchfork.score)}</b> for <i>${E(f.pitchfork.album)}</i>${f.pitchfork.reviewer ? ` · reviewed by ${E(f.pitchfork.reviewer)}` : ''}${f.pitchfork.date ? `, ${E(day(f.pitchfork.date))}` : ''}</p>
      <p class="muted so-src">${f.pitchfork.url ? `<a href="${E(f.pitchfork.url)}" target="_blank" rel="noopener">Read the review on Pitchfork</a>` : 'From Pitchfork'}.</p>`,
  });
  S.add({
    id: 'library', order: 8, col: 'side', title: 'In your music', url: fUrl, quietErrors: true,
    html: f => !f.library ? '' : `<p>${f.library.song ? 'This song is in your Navidrome library.' : 'Not in your Navidrome library yet.'}${f.library.artistSongs ? ` You have ${f.library.artistSongs.toLocaleString()} song${f.library.artistSongs === 1 ? '' : 's'} by this artist.` : ''}</p>`,
  });
  // MusicBrainz: writers and who made the recording; each name opens everything else they're credited on
  const who = list => { const by = new Map(); for (const p of list) { const x = by.get(p.id) || { ...p, roles: [] }; by.set(p.id, x); if (!x.roles.includes(p.role)) x.roles.push(p.role); } return [...by.values()]; };
  S.add({
    id: 'credits', order: 50, col: 'side', title: 'Credits', url: (a, t) => `api/radio/song-info/credits?artist=${enc(a)}&title=${enc(t)}`, quietErrors: true,
    html: m => m.none || (!m.credits.length && !m.writers.length) ? '' : `<dl class="so-cr">${[...who(m.writers), ...who(m.credits)].map(p => `<dt>${E(p.roles.join(', '))}</dt><dd><a href="#view-person" data-person="${E(p.id)}">${E(p.name)}</a></dd>`).join('')}</dl>
      <p class="muted so-src">From <a href="https://musicbrainz.org/recording/${E(m.mbid)}" target="_blank" rel="noopener">MusicBrainz</a>. Tap a name for everything else they're credited on.</p>`,
    empty: m => m.none ? '' : 'MusicBrainz has no credits for this recording yet.',
  });
  // a person: every song they're credited on that's been looked up
  let pid = null; try { pid = sessionStorage.getItem('cadence.person'); } catch (e) {}
  document.addEventListener('click', e => {
    const el = e.target.closest('[data-person]'); if (!el || e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey) return;
    e.preventDefault(); pid = el.dataset.person; try { sessionStorage.setItem('cadence.person', pid); } catch (er) {}
    if (location.hash !== '#view-person') location.hash = 'view-person'; else window.dispatchEvent(new Event('cadence-song'));
  });

  Cadence.registerPlugin({
    id: 'song', name: 'Song pages', version: '1.0.0', category: 'Music', color: '#5b6b7a',
    icon: '<circle cx="8" cy="18" r="4"/><path d="M12 18V2l7 4"/>',
    tagline: 'Everything real that is known about one song, each part credited.',
    description: 'Open any song from KEXP history or an artist page: its KEXP plays, what KEXP DJs have said about it, how it charted, and (where the sources know it) its story, samples, covers and credits.',
    setup(api) {
      const load = (p, c) => {
        const k = p.url(c.artist, c.title);
        if (parts[k] !== undefined) return parts[k];
        parts[k] = null;
        getJson(p.url(c.artist, c.title)).then(v => { parts[k] = v; }, e => { parts[k] = { error: e.message }; })
          .then(() => { if (['view-song', 'view-person'].includes(api.ui.currentRoute())) api.ui.refresh(); });
        return null;
      };
      window.addEventListener('cadence-song', () => { if (['view-song', 'view-person'].includes(api.ui.currentRoute())) api.ui.refresh(); });
      api.views.add({ id: 'person', group: 'music', order: 99, title: 'Credits', icon: '👤', hidden: true, wide: true, render: el => {
        if (!pid) { el.innerHTML = '<p class="muted">Pick a name from a song\'s credits.</p>'; return; }
        const r = load({ id: 'person', url: () => 'api/radio/song-info/person?id=' + enc(pid) }, { artist: '', title: '' });
        if (!r) { el.innerHTML = '<p class="muted">Loading…</p>'; return; }
        if (r.error) { el.innerHTML = '<p class="muted">Nothing saved for that name yet.</p>'; return; }
        el.innerHTML = `<div class="so"><header class="so-head"><h2>${E(r.name)}</h2><p class="muted">Credited on ${r.songs.length.toLocaleString()} song${r.songs.length === 1 ? '' : 's'} looked up so far, the ones KEXP plays most first.${r.url ? ` <a href="${E(r.url)}" target="_blank" rel="noopener">Everything on MusicBrainz</a>` : ''}</p>
          <div class="so-act"><button class="btn" id="so-pall">${api.ui.icon('play')}Play all</button>${window.CadenceND && window.CadenceND.on ? `<button class="btn ghost" id="so-pnd">Save to Navidrome</button>` : ''}</div></header>
          <ol class="so-rel so-pl">${r.songs.map(x => `<li><a href="#view-song" data-song="${E(x.title)}" data-song-artist="${E(x.artist)}"><b>${E(x.title)}</b></a> <span class="muted">· <a href="#" data-artist="${E(x.artist)}">${E(x.artist)}</a> · ${E(x.roles.join(', '))}${x.kexp ? ` · ${x.kexp.toLocaleString()} KEXP plays` : ''}</span></li>`).join('')}</ol>
          <p class="muted so-src">From the credits on MusicBrainz and Genius. More songs are looked up every night.</p></div>`;
        const pn = el.querySelector('#so-pnd'); if (pn) pn.onclick = () => window.CadenceND.save(`Credited to ${r.name}`, r.songs.map(x => ({ artist: x.artist, title: x.title })));
        const pa = el.querySelector('#so-pall'); if (pa) pa.onclick = () => window.CadencePreview && window.CadencePreview.playAll(r.songs.map(x => ({ artist: x.artist, title: x.title })));
      } });
      api.views.add({ id: 'song', group: 'music', order: 99, title: 'Song', icon: '🎵', hidden: true, wide: true, render: el => {
        if (!cur) { el.innerHTML = '<p class="muted">Pick a song from KEXP history or an artist page.</p>'; return; }
        const c = cur, got = id => { const p = S.parts.find(x => x.id === id); return p ? load(p, c) : null; };
        const kx = got('kexp'), ch = got('charts');
        const k = kx && !kx.error ? kx : null, song = ch && !ch.error ? ch.song : null, ye = ch && !ch.error ? ch.yearEnd : null, f = ye && ye.features;
        const facts = [
          k && `${k.plays.length.toLocaleString()}${k.plays.length >= 500 ? '+' : ''} KEXP play${k.plays.length === 1 ? '' : 's'}, ${yr(k.plays[k.plays.length - 1].at) === yr(k.plays[0].at) ? yr(k.plays[0].at) : `${yr(k.plays[k.plays.length - 1].at)}–${yr(k.plays[0].at)}`}`,
          song && `Hot 100: peaked at #${song.peak} in ${song.peakWeek.slice(0, 4)} · ${song.weeks} week${song.weeks === 1 ? '' : 's'}`,
          ch && !ch.error && ch.canada && `Canada (RPM): peaked at #${ch.canada.peak} in ${String(ch.canada.peakWeek).slice(0, 4)}`,
          ye && ye.years.length && `Year-End: ${ye.years.map(y => `#${y.rank} in ${y.year}`).join(', ')}`,
        ].filter(Boolean);
        const meas = f ? [f.tempo && `${f.tempo} BPM`, f.key, f.length && `${Math.floor(f.length / 60)}:${String(f.length % 60).padStart(2, '0')}`, f.energy != null && `energy ${f.energy}`, f.danceability != null && `danceability ${f.danceability}`, f.valence != null && `mood ${f.valence}`].filter(Boolean) : [];
        const title = (k && k.song) || c.title, artist = (k && k.artist) || c.artist;
        const sec = col => S.parts.filter(p => !p.head && (p.col || 'notes') === col).map(p => {
          const d = load(p, c);
          if (d === null) return `<section class="so-sec" aria-busy="true"><h3>${E(p.title)}</h3><p class="muted">Looking…</p></section>`;
          if (d.error) return p.quietErrors ? '' : `<section class="so-sec"><h3>${E(p.title)}</h3><p class="muted">Couldn't reach it right now.</p></section>`;
          const h = p.html(d, c), msg = !h && p.empty && p.empty(d);
          return h ? `<section class="so-sec"><h3>${E(p.title)}</h3>${h}</section>` : msg ? `<section class="so-sec"><h3>${E(p.title)}</h3><p class="muted">${E(msg)}</p></section>` : '';
        }).join('');
        const notes = sec('notes'), side = sec('side');
        // the sleeve (2026-12-05, backlog 7): the front (the record's art from KEXP, or the title set in type) beside what's
        // known at a glance; below, the back of the sleeve: liner notes on the left, credits and connections on the right
        const art = k && (k.plays.find(p => p.image) || {}).image;
        el.innerHTML = `<div class="so">
          <header class="so-head so-sleeve"><div class="so-front${art ? '' : ' so-plain'}">${art ? `<img src="${E(art)}" alt="" onerror="this.parentNode.classList.add('so-plain');this.remove()">` : ''}<div class="so-type"><b>${E(title)}</b><span>${E(artist)}</span></div></div><div class="so-info"><h2>${E(title)}</h2><p class="so-a"><a href="#" data-artist="${E(artist)}">${E(artist)}</a>${k && k.album ? ` <span class="muted">· ${E(k.album)}</span>` : ''}</p>
            <div class="so-act"><button class="btn" id="so-play">${api.ui.icon('play')}Play</button>${k ? `<button class="btn ghost" id="so-kexp">${api.ui.icon('radio')}Every KEXP play</button>` : ''}<button class="btn ghost" id="so-lw">${api.ui.icon('route')}The long way round from here</button></div>
          ${facts.length ? `<p class="so-facts">${facts.map(E).join('<span class="muted"> · </span>')}</p>` : !kx || !ch ? '<p class="muted">Loading…</p>' : ''}
          ${meas.length ? `<p class="so-facts muted">${meas.map(E).join(' · ')} <span class="so-src">(Spotify's measures, from <a href="https://github.com/zhao1701/spotify-song-lyric-analysis" target="_blank" rel="noopener">Zhao's Year-End dataset</a>)</span></p>` : ''}
          </div></header>
          <div class="so-back${side ? '' : ' one'}"><div class="so-notes">${notes}</div>${side ? `<aside class="so-side">${side}</aside>` : ''}</div></div>`;
        const pl = el.querySelector('#so-play'); if (pl) pl.onclick = () => window.CadencePreview && window.CadencePreview.playAll([{ artist, title }]);
        const lw = el.querySelector('#so-lw'); if (lw) lw.onclick = () => window.CadenceLongWay && window.CadenceLongWay.from(artist, title);
        const kb = el.querySelector('#so-kexp'); if (kb) kb.onclick = () => window.CadenceKexpHistory && window.CadenceKexpHistory.song && window.CadenceKexpHistory.song(artist, title);
      } });
      const css = document.createElement('style'); css.textContent = CSS; document.head.appendChild(css);
    },
  });
  const CSS = `
    .so{max-width:1060px;margin:0 auto}.so-head h2{margin:0 0 4px}
    .so-sleeve{display:grid;grid-template-columns:240px 1fr;gap:28px;align-items:start}
    .so-front{position:relative;aspect-ratio:1;border:1px solid var(--line);background:var(--panel,var(--card));overflow:hidden}
    .so-front img{position:absolute;inset:0;width:100%;height:100%;object-fit:cover}
    .so-type{position:absolute;inset:0;display:flex;flex-direction:column;justify-content:flex-end;gap:6px;padding:18px;border-top:6px solid var(--accent)}
    .so-front img+.so-type{display:none}
    .so-type b{font:800 24px/1.05 var(--ls-title,inherit);letter-spacing:.06em;text-transform:uppercase;overflow-wrap:anywhere}.so-type span{font:500 11px var(--mono,ui-monospace,monospace);letter-spacing:.14em;text-transform:uppercase;color:var(--muted)}
    .so-back{display:grid;grid-template-columns:minmax(0,1.6fr) minmax(0,1fr);gap:36px;margin-top:8px;border-top:1px solid var(--line)}.so-back.one{grid-template-columns:1fr}
    .so-side .so-sec:first-child,.so-notes .so-sec:first-child{margin-top:18px}
    @media (max-width:700px){.so-sleeve{grid-template-columns:1fr}.so-front{max-width:220px}.so-front.so-plain{display:none}.so-back{grid-template-columns:1fr;gap:0}}.so-a{margin:0 0 10px}.so-act{display:flex;gap:8px;flex-wrap:wrap}
    .so-facts{margin:12px 0 0;font-size:14px}.so-src{font-size:12px}.so-sec{margin-top:24px}.so-sec h3{margin:0 0 10px;font-size:16px}
    .so-said{margin:0;padding-left:0;list-style:none;display:flex;flex-direction:column;gap:14px}
    .so-said blockquote{margin:0;padding-left:12px;border-left:2px solid var(--line);white-space:pre-line;font-size:14px;line-height:1.5}
    .so-text p{margin:0 0 10px;font-size:14px;line-height:1.55;max-width:70ch}.so-h{margin:14px 0 6px;font-size:13px}.so-rel{margin:0;padding-left:1.2em;display:flex;flex-direction:column;gap:4px;font-size:14px}
    .so-cr{display:grid;grid-template-columns:max-content 1fr;gap:4px 16px;margin:0;font-size:14px}.so-cr dt{color:var(--muted)}.so-cr dd{margin:0}.so-pl{padding-left:1.6em;margin-top:14px}
    .so-by{font-size:12px;margin:4px 0 0 14px}.so-more{margin-top:14px}.so-more summary{cursor:pointer}.so-more .so-said{margin-top:10px}`;
})();
