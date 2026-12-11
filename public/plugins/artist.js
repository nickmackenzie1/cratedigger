/* Artist page (user, 2026-11-16): one artist, everything Cadence knows, from api/radar/artist. Any element with
   data-artist="Name" anywhere in the app opens it (Radar, KEXP history, Radio). MusicBrainz details are looked up in the
   background on the NAS the first time, so the page fills in a few seconds later. */
(() => {
  const E = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const A = (u, t, cls = '') => `<a ${cls ? `class="${cls}" ` : ''}href="${E(u)}" target="_blank" rel="noopener">${t}</a>`;
  const LINK_NAMES = { bandcamp: 'Bandcamp', website: 'Website', wikipedia: 'Wikipedia', instagram: 'Instagram', youtube: 'YouTube', spotify: 'Spotify', apple: 'Apple Music', soundcloud: 'SoundCloud', bluesky: 'Bluesky', mastodon: 'Mastodon', facebook: 'Facebook', twitter: 'X (Twitter)', lastfm: 'Last.fm' };
  const day = ts => new Date(ts * 1000).toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' });
  const year = d => d ? String(d).slice(0, 4) : '';
  let current = null;
  window.CadenceArtist = { open(name) { if (!name) return; current = String(name); try { const r = JSON.parse(localStorage.getItem('cadence.recentArtists') || '[]').filter(x => x.toLowerCase() !== current.toLowerCase()); localStorage.setItem('cadence.recentArtists', JSON.stringify([current, ...r].slice(0, 40))); } catch (e) {} try { sessionStorage.setItem('cadence.artist', current); } catch (e) {} if (location.hash === '#view-artist') window.dispatchEvent(new Event('cadence-artist')); else location.hash = 'view-artist'; } };
  // ---- listening: 30-second previews (Deezer, via the NAS) in the shared player, and Want to hear ----
  const P = () => window.CadencePodcasts;
  const PV = { queue: [], want: null, wantAt: 0, toast: m => {} };
  const key = (a, t) => (String(a) + '|' + (t || '')).toLowerCase();
  const wantList = async (force) => { if (!force && PV.want && Date.now() - PV.wantAt < 30e3) return PV.want;
    try { PV.want = await window.CadenceCached('api/radar/want', v => { PV.want = v; }); PV.wantAt = Date.now(); } catch (e) { PV.want = PV.want || []; } return PV.want; };
  const wantPost = async body => { PV.want = await (await fetch('api/radar/want', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) })).json(); PV.wantAt = Date.now(); window.dispatchEvent(new Event('cadence-want')); return PV.want; };
  const playOne = async (artist, title) => {
    const p = P(); if (!p) return;
    // a song in your music folder plays in full (Downloads)
    const own = title && window.CadenceGet && (window.CadenceGet.file(artist, title) || (window.CadenceGet.fileAsync && await window.CadenceGet.fileAsync(artist, title)));
    if (own) { p.load({ uuid: 'own:' + key(artist, title), preview: true, full: true, title, podcastTitle: artist, url: own, from: { artist, title } }, true); return true; }
    let v; try { v = await (await fetch(`api/radar/preview?artist=${encodeURIComponent(artist)}&title=${encodeURIComponent(title || '')}`)).json(); } catch (e) { v = null; }
    if (!v || !v.found) { PV.toast(`No preview found for ${artist}${title ? ' – ' + title : ''}`); return false; }
    p.load({ uuid: 'preview:' + key(v.artist, v.title), preview: true, title: v.title, podcastTitle: v.artist, url: v.preview, art: v.cover, link: v.link, from: { artist, title } }, true);
    return true;
  };
  // ---- following artists: the list and what's new are kept on the NAS (api/radar/follow) ----
  // the same name matching the NAS uses (radar/lib/extract.mjs norm): "Black Country, New Road" = "black country new road"
  // (2026-11-17: comparing plain lowercase made Follow look like it did nothing when the names were spelled differently)
  const norm = n => String(n).toLowerCase().trim().replace(/\s+(feat\.?|ft\.?|featuring|with|x|&|,)\s+.*$/, '')
    .normalize('NFKD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9 ]/g, '').replace(/\s+/g, ' ').trim();
  const FW = { d: null, at: 0, pending: new Map() };
  const fwLoad = async (body) => {
    let ok = false;
    try {
      const r = await fetch('api/radar/follow', body ? { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) } : {});
      if (r.ok) { const d = await r.json(); FW.d = body && body.news === false ? { ...d, news: (FW.d && FW.d.news) || [] } : d; FW.at = Date.now(); ok = true; }
    } catch (e) {}
    window.dispatchEvent(new Event('cadence-follow'));
    return ok ? FW.d : null;
  };
  // follow / unfollow: the button changes at once; the NAS answers without working out the news (that comes after)
  const fwChange = async (name, add) => {
    const k = norm(name); FW.pending.set(k, add); window.dispatchEvent(new Event('cadence-follow'));
    const d = await fwLoad(add ? { add: name, news: false } : { remove: name, news: false });
    FW.pending.delete(k);
    if (d) setTimeout(() => fwLoad(), 1500); else window.dispatchEvent(new Event('cadence-follow'));
    return d;
  };
  window.CadenceFollow = {
    peek: () => FW.d || { follows: [], news: [] },
    load: (force) => (!force && FW.d && Date.now() - FW.at < 60e3 ? Promise.resolve(FW.d) : fwLoad()),
    loaded: () => !!FW.d,
    has: name => { if (!name) return false; const k = norm(name); if (FW.pending.has(k)) return FW.pending.get(k); return !!FW.d && FW.d.follows.some(f => f.key === k || norm(f.name) === k); },
    add: name => fwChange(name, true), remove: name => fwChange(name, false), seen: (name) => fwLoad({ seen: name || true })
  };
  window.CadencePreview = {
    play: (artist, title) => { PV.queue = []; return playOne(artist, title); },
    // play a list in order (Want to hear → Play all); skips ones without a preview
    playAll: async (items) => { PV.queue = items.slice(); while (PV.queue.length) { const n = PV.queue.shift(); if (await playOne(n.artist, n.title)) break; } },
    want: { peek: () => PV.want || [], list: wantList, has: (a, t) => !!(PV.want || []).find(x => key(x.artist, x.title) === key(a, t)), add: it => wantPost({ add: it }), remove: it => wantPost({ remove: it }) },
  };
  // ---- what you listen to, for Radar's "For you" and Your year in music (user, 2026-11-16) ----
  // One line per song: a preview (stopped in its first 8 seconds = a skip), or a song heard live on a station.
  // Counted only while it's actually playing; sent to the NAS when the song changes or the page closes.
  const LST = { id: null, it: null, secs: 0, tick: 0 };
  const listenOf = c => {
    if (!c) return null;
    if (c.preview) return { id: 'pv|' + c.podcastTitle + '|' + c.title, kind: 'preview', artist: c.podcastTitle, title: c.title, url: c.url };
    if (c.live && c.now && c.now.artist && !c.now.airbreak) return { id: 'lv|' + c.station + '|' + c.now.artist + '|' + c.now.song, kind: c.station === 'kexp' ? 'kexp' : 'live', artist: c.now.artist, title: c.now.song, station: c.title };
    return null;
  };
  // ---- the sound of a song (2026-11-17): a preview you let play is read once for tempo, key and energy (Essentia.js, in a
  // worker, in your browser), and the numbers go to the NAS for the artist page and the Friday mix's running order ----
  const SND = { worker: null, busy: false, queue: [], seq: 0, wait: new Map() };
  const sndDone = () => { try { return new Set(JSON.parse(localStorage.getItem('cadence.snd.done') || '[]')); } catch (e) { return new Set(); } };
  const sndMark = id => { const d = [...sndDone(), id].slice(-3000); try { localStorage.setItem('cadence.snd.done', JSON.stringify(d)); } catch (e) {} };
  function soundOf(it) {
    if (!it || !it.url || !window.Worker || !window.OfflineAudioContext || sndDone().has(it.id) || SND.queue.some(x => x.id === it.id)) return;
    SND.queue.push(it); if (!SND.busy) soundNext();
  }
  async function soundNext() {
    const it = SND.queue.shift(); if (!it) { SND.busy = false; return; }
    SND.busy = true;
    try {
      // through the NAS relay: a browser may only decode sound it fetched from its own server
      const r = await fetch('api/radio/stream?u=' + encodeURIComponent(it.url)); if (!r.ok) throw new Error('preview ' + r.status);
      const buf = await r.arrayBuffer();
      const dec = await new OfflineAudioContext(1, 44100 * 31, 44100).decodeAudioData(buf);
      const ch = dec.getChannelData(0), pcm = new Float32Array(ch.length); pcm.set(ch);
      if (dec.numberOfChannels > 1) { const c2 = dec.getChannelData(1); for (let i = 0; i < pcm.length; i++) pcm[i] = (pcm[i] + c2[i]) / 2; }
      if (!SND.worker) { SND.worker = new Worker('sound-worker.js'); SND.worker.onmessage = e => { const f = SND.wait.get(e.data.id); if (f) { SND.wait.delete(e.data.id); f(e.data); } }; }
      const id = ++SND.seq, out = await new Promise(ok => { SND.wait.set(id, ok); SND.worker.postMessage({ id, pcm }, [pcm.buffer]); setTimeout(() => { if (SND.wait.has(id)) { SND.wait.delete(id); ok({ error: 'took too long' }); } }, 60000); });
      sndMark(it.id);
      if (!out.error) await fetch('api/radar/sound', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ artist: it.artist, title: it.title, ...out, id: undefined }) });
    } catch (e) { sndMark(it.id); }
    setTimeout(soundNext, 1500);
  }
  window.CadenceSound = { analyse: soundOf };
  // ---- your Discogs records (2026-11-18): "In your records" / "On your wantlist" marks, an artist's records, the shelf ----
  const DG = window.CadenceDiscogs = (() => {
    let ix = null, loading = false, sum = null, sumAt = 0; const per = new Map(), E2 = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
    // the app's one song matcher (public/songkey.js), the same file the NAS uses, so the marks line up
    const nk = n => window.CadenceSongKey.artistKey(n);
    const key = (a, t) => window.CadenceSongKey.songKey(a, t || '');
    const get = u => fetch(u).then(r => r.ok ? r.json() : null).catch(() => null);
    const load = () => { if (loading || ix) return; loading = true;
      get('api/radar/discogs?index=1').then(j => { ix = j ? { on: !!j.on, artists: new Set(j.artists), own: new Set(j.own), want: new Set(j.want) } : { on: false, artists: new Set(), own: new Set(), want: new Set() }; if (ix.artists.size || ix.want.size) DG.changed(); }).finally(() => { loading = false; }); };
    const rec = r => `<a class="dg-rec" href="https://www.discogs.com/release/${+r.rid}" target="_blank" rel="noopener" title="${E2(r.artist + ' – ' + r.title + (r.year ? ' (' + r.year + ')' : ''))}">${r.thumb || r.cover ? `<img src="${E2(r.thumb || r.cover)}" alt="" loading="lazy" referrerpolicy="no-referrer" onerror="this.style.visibility='hidden'">` : '<span class="dg-noimg"></span>'}<span><b>${E2(r.title)}</b><span class="muted">${[r.year, r.format].filter(Boolean).map(E2).join(' · ')}</span></span></a>`;
    return {
      changed: () => {},
      // a small mark next to something you own or want (an album; or, with no album, an artist you own records by)
      chip(artist, title) {
        load(); if (!ix || !artist) return '';
        const k = title ? key(artist, title) : null;
        if (k && ix.own.has(k)) return '<span class="dg-chip own" title="On your Discogs collection">In your records</span>';
        if (k && ix.want.has(k)) return '<span class="dg-chip" title="On your Discogs wantlist">On your wantlist</span>';
        if (!title && ix.artists.has(nk(artist))) return '<span class="dg-chip own" title="You own records by them">In your records</span>';
        return '';
      },
      owns: (a, t) => !!(ix && ix.own.has(key(a, t))), wants: (a, t) => !!(ix && ix.want.has(key(a, t))),
      // Want on vinyl (2026-12-10): beside Play and Get on every record; digital (Get) and vinyl (the wantlist) are two
      // separate wishes, so having one never ticks off the other. Only when Discogs is set up; not for records you own.
      on: () => { load(); return !!(ix && ix.on); },
      wantButton(artist, title, cls = 'pv-b') {
        load(); if (!ix || !ix.on || !artist || !title) return '';
        if (ix.own.has(key(artist, title))) return `<span class="${cls} on dg-own" title="On your Discogs shelf" aria-label="On your Discogs shelf">${window.CadenceIcon ? window.CadenceIcon('disc-3') : ''}</span>`;
        const on = ix.want.has(key(artist, title));
        return `<button class="${cls} dg-vw${on ? ' on' : ''}" data-dg-want="${E2(artist)}" data-dg-title="${E2(title)}" data-on="${on ? 1 : ''}" aria-label="${on ? 'On your vinyl wantlist' : 'Want it on vinyl'}" title="${on ? 'On your Discogs wantlist (vinyl). Press to take it off' : 'Want it on vinyl: adds a vinyl pressing to your Discogs wantlist'}">${window.CadenceIcon ? window.CadenceIcon(on ? 'disc-3' : 'disc') : ''}</button>`;
      },
      // on an artist's page: the records of theirs you own, and the ones on your wantlist
      artistBlock(name) {
        const c = per.get(name.toLowerCase());
        if (!c) { per.set(name.toLowerCase(), { loading: true }); get('api/radar/discogs?artist=' + encodeURIComponent(name)).then(d => { per.set(name.toLowerCase(), d || { off: true }); if (d && ((d.own || []).length || (d.want || []).length)) DG.changed(); }); return ''; }
        if (c.loading || c.off || c.pending || (!(c.own || []).length && !(c.want || []).length)) return '';
        return `<div class="dg-ap">${c.own.length ? `<div><h4>In your records</h4><div class="dg-recs">${c.own.map(rec).join('')}</div></div>` : ''}${c.want.length ? `<div><h4>On your wantlist</h4><div class="dg-recs">${c.want.map(rec).join('')}</div></div>` : ''}</div>`;
      },
      // the "Your records" card on Music Radar: counts, the newest, and one pulled from the shelf (a different one each day)
      card() {
        if (!sum || Date.now() - sumAt > 5 * 60e3) { sumAt = Date.now(); get('api/radar/discogs').then(d => { const had = !!sum; sum = d; if (d && (d.on || had)) DG.changed(); }); }
        if (!sum || sum.off) return '';
        if (sum.pending) return '<section class="mr-card w12 dg-card"><h3>Your records</h3><p class="mr-sub">Copying your Discogs collection and wantlist. This takes a minute or two the first time.</p></section>';
        return `<section class="mr-card w12 dg-card"><div class="mr-row" style="justify-content:space-between"><div><h3>Your records</h3><p class="mr-sub">${sum.records.toLocaleString()} in your Discogs collection · ${sum.wants.toLocaleString()} on your wantlist</p></div>
          <button class="btn sm" data-dg-sync>Check Discogs now</button></div>
          ${sum.shelf ? `<div class="dg-shelf"><span class="mr-small">Pulled from the shelf today</span>${rec(sum.shelf)}</div>` : ''}
          ${sum.recent.length ? `<h4>Newest in your collection</h4><div class="dg-recs">${sum.recent.map(rec).join('')}</div>` : ''}</section>`;
      },
      async sync() { const r = await fetch('api/radar/discogs/sync', { method: 'POST' }).then(x => x.json()).catch(() => ({ error: true })); ix = null; per.clear(); sum = null; DG.changed(); return r; },
      async want(artist, title, add = true) {
        const r = await fetch('api/radar/discogs/want', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ artist, title, add }) }).then(x => x.json()).catch(() => ({ error: true }));
        if (r.ok) { ix = null; per.delete(String(artist).toLowerCase()); } return r;
      },
    };
  })();
  const sendListen = (it, secs, beacon) => {
    if (!it || secs < 1) return;
    if (it.kind === 'preview' && secs >= 8 && !beacon) soundOf(it);
    const b = JSON.stringify({ ...it, id: undefined, url: undefined, secs, skipped: it.kind === 'preview' && secs < 8 });
    if (beacon && navigator.sendBeacon) navigator.sendBeacon('api/radar/listen', new Blob([b], { type: 'application/json' }));
    else fetch('api/radar/listen', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: b }).catch(() => {});
  };
  const listenTick = () => {
    const p = P(); if (!p) return;
    const it = listenOf(p.current), id = it ? it.id : null;
    if (id !== LST.id) { sendListen(LST.it, LST.secs); LST.id = id; LST.it = it; LST.secs = 0; }
    if (it && !p.audio.paused && p.audio.readyState >= 2) LST.secs++;
  };
  setInterval(listenTick, 1000);
  addEventListener('pagehide', () => { sendListen(LST.it, LST.secs, true); LST.secs = 0; });
  const hook = () => { const p = P(); if (!p || p.onPreviewEnded) return;
    p.onPreviewEnded = async () => { while (PV.queue.length) { const n = PV.queue.shift(); if (await playOne(n.artist, n.title)) return; } };
    p.hasNextPreview = () => PV.queue.length > 0; };
  let toast = () => {};
  // "Not for me" anywhere: <button data-nfm-type="artist|genre|source" data-nfm-value="…"> (data-nfm-off undoes it)
  window.CadenceNfm = {
    list: null,
    async set(type, value, on) {
      const r = await fetch('api/radar/nfm', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ type, value, on }) });
      this.list = await r.json(); window.dispatchEvent(new CustomEvent('cadence-radar-reload', { detail: { type, value, on } })); return this.list;
    },
    has(type, v) { const l = this.list && this.list[type + 's']; return !!l && l.some(x => x.toLowerCase() === String(v).toLowerCase()); },
    async load() { try { this.list = await (await fetch('api/radar/nfm')).json(); } catch (e) {} return this.list; }
  };
  // buttons any page can drop next to a pick: <button data-pv data-a="…" data-t="…"> and <button data-want …>
  document.addEventListener('click', async e => {
    const nb = e.target.closest('[data-nfm-type]');
    if (nb) { e.preventDefault(); e.stopPropagation(); const off = !!nb.dataset.nfmOff, v = nb.dataset.nfmValue, t = nb.dataset.nfmType;
      await window.CadenceNfm.set(t, v, !off);
      const label = t === 'source' ? (v.startsWith('blog:') ? v.slice(5) : v) : v;
      toast(off ? `Showing ${label} again` : `Hidden: ${label}. Undo under Music Radar, For you.`);
      if (nb.closest('.modal')) { const li = nb.closest('li'); if (li) li.remove(); }
      return; }
    const fb = e.target.closest('[data-follow]');
    if (fb) { e.preventDefault(); e.stopPropagation(); if (fb.disabled) return;
      const n = fb.dataset.follow;
      if (!window.CadenceFollow.loaded()) await window.CadenceFollow.load();   // know where you stand before changing it
      const on = window.CadenceFollow.has(n); fb.disabled = true;
      const d = await (on ? window.CadenceFollow.remove(n) : window.CadenceFollow.add(n)); fb.disabled = false;
      PV.toast(!d ? 'Couldn\'t reach Music Radar just now. Try again in a moment.' : on ? 'Stopped following ' + n : 'Following ' + n + '. You\'ll get a note when they turn up.'); return; }
    const b = e.target.closest('[data-pv],[data-want]'); if (!b) return;
    e.preventDefault(); e.stopPropagation(); hook();
    const a = b.dataset.a, t = b.dataset.t || null;
    if (b.hasAttribute('data-pv')) { b.classList.add('pv-busy'); await window.CadencePreview.play(a, t); b.classList.remove('pv-busy'); }
    else { const on = window.CadencePreview.want.has(a, t); await (on ? window.CadencePreview.want.remove({ artist: a, title: t }) : window.CadencePreview.want.add({ artist: a, title: t, type: b.dataset.type || null, from: b.dataset.from || null }));
      PV.toast(on ? 'Removed from Want to hear' : 'Saved to Want to hear'); }
  }, true);
  wantList();

  // any artist name in the app: <… data-artist="Name">
  document.addEventListener('click', e => {
    const el = e.target.closest('[data-artist]'); if (!el || e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey) return;
    e.preventDefault(); e.stopPropagation(); window.CadenceArtist.open(el.dataset.artist);
  }, true);

  Cadence.registerPlugin({
    id: 'artist-page', name: 'Artist pages', version: '1.0.0', category: 'Media', color: '#db2777',
    icon: '<circle cx="12" cy="8" r="4"/><path d="M6 20c0-3.3 2.7-6 6-6s6 2.7 6 6"/><path d="M18 4l2 2-2 2"/>',
    tagline: 'Everything about an artist on one page.',
    description: 'Click any artist name in Music Radar, Radio or KEXP history: where they\'re from, their releases with covers, every blog, chart and community talking about them, their KEXP plays and DJs, and links to Bandcamp and their site.',
    setup(api) {
      toast = m => api.ui.toast(m);
      if (api.system().mode === 'nas') window.CadenceNfm.load();
      window.addEventListener('cadence-radar-reload', () => { if (api.ui.currentRoute() === 'view-artist') api.ui.refresh(); });
      const G = {};
      PV.toast = m => api.ui.toast(m); hook();
      // play + want buttons for one pick (used by Music Radar and this page)
      // TasteDive's "fans also like" for an artist page (2026-11-19): asked once, kept on the NAS; nothing shows without a key
      const TD = new Map();
      const tdArtists = (name, skip) => {
        const k = name.toLowerCase();
        if (!TD.has(k)) { TD.set(k, null); fetch('api/similar?' + new URLSearchParams({ q: name, type: 'music' })).then(r => r.json()).catch(() => null).then(v => { TD.set(k, v); if (v && v.results && v.results.length && api.ui.currentRoute() === 'view-artist') api.ui.refresh(); }); }
        const v = TD.get(k), no = new Set([k, ...skip.map(x => String(x).toLowerCase())]);
        return v && v.results ? v.results.filter(x => !no.has(x.name.toLowerCase())).slice(0, 8) : [];
      };
      window.CadencePreview.buttons = (artist, title, type, from) => { if (!artist) return ''; const on = window.CadencePreview.want.has(artist, title);
        return `<span class="pv-btns"><button class="pv-b" data-pv data-a="${E(artist)}" data-t="${E(title || '')}" aria-label="Play a preview of ${E(title || artist)}" title="Play a 30-second preview">${api.ui.icon('play')}</button><button class="pv-b${on ? ' on' : ''}" data-want data-a="${E(artist)}" data-t="${E(title || '')}" data-type="${E(type || '')}" data-from="${E(from || '')}" aria-label="${on ? 'Remove from' : 'Save to'} Want to hear" title="${on ? 'In Want to hear' : 'Save to Want to hear'}">${api.ui.icon(on ? 'bookmark-check' : 'bookmark-plus')}</button>${window.CadenceGet ? window.CadenceGet.button(artist, title, type) : ''}${type === 'album' && title ? DG.wantButton(artist, title) : ''}${type === 'song' && title && window.CadenceLyrics ? window.CadenceLyrics.button(artist, title) : ''}</span>`; };
      window.CadenceIcon = n => api.ui.icon(n);
      document.addEventListener('click', async e => {
        const b = e.target.closest('[data-dg-want]'); if (!b) return; e.preventDefault(); e.stopPropagation(); if (b.disabled) return;
        const on = !!b.dataset.on; b.disabled = true; const r = await DG.want(b.dataset.dgWant, b.dataset.dgTitle, !on); b.disabled = false;
        api.ui.toast(r.ok ? (on ? 'Taken off your Discogs wantlist' : r.vinyl ? `On your wantlist on vinyl${r.pressing ? ` (${r.pressing})` : ''}` : "Added to your Discogs wantlist. Discogs had no vinyl pressing, so it's the first release listed") : r.off ? 'Add your Discogs token in Settings → Connections to use your wantlist' : r.none ? "Discogs doesn't have that record" : "Couldn't reach Discogs just now. Try again in a moment.");
        DG.changed();
      }, true);
      DG.changed = () => { clearTimeout(DG._t); DG._t = setTimeout(() => api.ui.refresh(), 60); };
      document.addEventListener('click', async e => { const b = e.target.closest('[data-dg-sync]'); if (!b) return; b.disabled = true; const r = await DG.sync(); api.ui.toast(r.error ? "Couldn't reach Discogs just now" : r.off ? 'Add DISCOGS_TOKEN to .env on the NAS' : `Discogs: ${r.records} records, ${r.wants} wanted`); });
      const onWant = () => { const r = api.ui.currentRoute(); if (r === 'view-radar' || r === 'view-artist' || r === 'view-want' || r === 'view-artists') api.ui.refresh(); };
      window.addEventListener('cadence-want', onWant);
      window.addEventListener('cadence-follow', onWant);
      // a calm note when something new turns up for an artist you follow: each item once, checked every 30 minutes
      const noteFollow = async () => {
        const d = await window.CadenceFollow.load(true); if (!d || !d.news.length || !api.island || !api.island.notify) return;
        let told = []; try { told = JSON.parse(localStorage.getItem('cadence.followNoted') || '[]'); } catch (e) {}
        const fresh = d.news.filter(n => !told.includes(n.artist + '|' + n.text)); if (!fresh.length) return;
        localStorage.setItem('cadence.followNoted', JSON.stringify([...told, ...fresh.map(n => n.artist + '|' + n.text)].slice(-400)));
        const n = fresh[0], more = fresh.length - 1;
        api.island.notify({ icon: 'mic-vocal', title: n.artist + ': ' + n.text, sub: more ? `and ${more} more about artists you follow` : 'An artist you follow', actions: [{ label: 'See', run: () => api.ui.navigate('view-artists') }] });
      };
      const fwT1 = setTimeout(noteFollow, 20000), fwT2 = setInterval(noteFollow, 30 * 60e3);

      // calm notes: your Friday mix is ready (Fridays, once), and release day for artists you follow or saved (once each)
      const told = (k, v) => { let l = []; try { l = JSON.parse(localStorage.getItem(k) || '[]'); } catch (e) {} if (l.includes(v)) return true; localStorage.setItem(k, JSON.stringify([...l, v].slice(-300))); return false; };
      const noteMusic = async () => {
        if (api.system().mode !== 'nas' || !api.island || !api.island.notify) return;
        const now = new Date();
        if (now.getMonth() === 11 && now.getDate() >= 1 && !told('cadence.yearNoted', String(now.getFullYear()))) api.island.notify({ icon: 'calendar-days', title: `Your ${now.getFullYear()} in music is ready`, sub: 'Who you listened to most, your stations, and who you found early', actions: [{ label: 'See it', run: () => api.ui.navigate('view-year') }] });
        if (now.getDay() === 5 && now.getHours() >= 7) {
          const wk = `${now.getFullYear()}-${now.getMonth() + 1}-${now.getDate()}`;
          if (!told('cadence.mixNoted', wk)) api.island.notify({ icon: 'disc-3', title: 'Your Friday mix is ready', sub: 'New picks for you, and new music from people you follow', actions: [{ label: 'Listen', run: () => api.ui.navigate('view-mix') }] });
        }
        try {
          const R = await (await fetch('api/radar/releases')).json(), today = R.today;
          for (const x of (R.thisWeek || []).filter(x => x.date === today)) if (!told('cadence.releaseNoted', x.artist + '|' + x.title)) {
            api.island.notify({ icon: 'calendar-days', title: `Out today: ${x.title}`, sub: `${x.artist}, ${x.why}`, actions: [{ label: 'Play a preview', run: () => window.CadencePreview.play(x.artist, x.title) }] }); break;
          }
        } catch (e) {}
      };
      const msT1 = setTimeout(noteMusic, 35000), msT2 = setInterval(noteMusic, 60 * 60e3);
      // Said the Gramophone: Sean's 100 favourite songs and favourite albums of every year since 2005, read from the blog
      const SG = { d: null, year: null, tab: 'artists', at: 0 };
      // the last copy on this device first (2026-11-19), then the NAS's
      const sgLoad = async (year) => { let sync = true, changed = false;
        const job = api.cached('api/radar/stg' + (year ? '?year=' + year : ''), v => { SG.d = v; SG.at = Date.now(); if (!sync) changed = true; });
        sync = false;
        try { await job; } catch (e) { SG.d = SG.d || { err: true }; changed = true; }
        if (changed && api.ui.currentRoute() === 'view-stg') api.ui.refresh();
        if (SG.d && SG.d.status && SG.d.status.running) setTimeout(() => api.ui.currentRoute() === 'view-stg' && sgLoad(SG.year), 8000); };
      api.views.add({ id: 'stg', group: 'music', order: 50, site: 'saidthegramophone.com', title: 'Said the Gramophone', icon: '🎼', subtitle: 'Best songs and albums of every year, from the blog', render: el => {
        if (!SG.d || Date.now() - SG.at > 60e3) sgLoad(SG.year);
        const d = SG.d;
        if (!d) { el.innerHTML = api.ui.skeleton(4); return; }
        if (d.err) { el.innerHTML = '<p class="muted">The NAS didn\'t answer. Try again in a moment.</p>'; return; }
        const st = d.status, errs = Object.entries(st.errors || {});
        const head = `<p class="muted">${st.years.length ? `${st.years.length} years, ${st.songs.toLocaleString()} songs and ${st.albums} albums of the year` : 'Nothing read yet'}${st.running ? ' · reading the archive now, a page every few seconds…' : ''}
          ${!st.running ? ` · <button class="linkish" id="sg-again">Look again</button>` : ''}</p>
          ${!d.on && !st.years.length ? '<p class="muted">Reading the archive is switched off on this NAS (STG=0).</p>' : ''}
          ${errs.length ? `<details class="sg-err"><summary>${errs.length} year${errs.length === 1 ? '' : 's'} didn't read</summary><ul>${errs.map(([y, m]) => `<li>${y}: ${E(m)}</li>`).join('')}</ul></details>` : ''}`;
        const tabs = `<div class="sg-tabs"><button class="sg-c${SG.tab === 'artists' ? ' on' : ''}" data-sgt="artists">Most-loved artists</button>${d.years.map(y => `<button class="sg-c${SG.tab === 'year' && d.year === y ? ' on' : ''}" data-sgy="${y}">${y}</button>`).join('')}</div>`;
        let body = '';
        if (SG.tab === 'artists') {
          body = d.artists.length ? `<p class="muted">Artists who keep coming back: how many years they made his lists (songs or albums), and their best spot.</p>
            <ul class="sg-l">${d.artists.map(a => `<li><span class="sg-n">${a.n}</span>${window.CadencePreview.buttons(a.artist, (a.songs[0] || {}).title, null, 'Said the Gramophone')}<div><a class="ar-link" href="#view-artist" data-artist="${E(a.artist)}"><b>${E(a.artist)}</b></a>
              <span class="muted">${a.years.join(', ')}${a.best ? ` · best #${a.best}` : ''}${a.albums.length ? ` · ${a.albums.length} album${a.albums.length === 1 ? '' : 's'} of the year` : ''}</span></div></li>`).join('')}</ul>` : '<p class="muted">Once a few years are read, the artists he loves year after year show up here.</p>';
        } else if (d.list) {
          const L = d.list;
          body = `<p class="muted"><a href="${E(L.url)}" target="_blank" rel="noopener">Read the ${d.year} post</a> · <button class="linkish" id="sg-all">${api.ui.icon('play')}Play previews in order</button></p>
            ${L.albums.length ? `<h3>Favourite albums of ${d.year}</h3><ul class="sg-l">${L.albums.map(a => `<li>${window.CadencePreview.buttons(a.artist, a.title, 'album', 'Said the Gramophone ' + d.year)}<div><a class="ar-link" href="#view-artist" data-artist="${E(a.artist)}"><b>${E(a.artist)}</b></a> — ${E(a.title)}</div></li>`).join('')}</ul>` : ''}
            <h3>Best songs of ${d.year}</h3><ol class="sg-l sg-songs">${L.songs.map(x => `<li><span class="sg-n">${x.rank}</span>${window.CadencePreview.buttons(x.artist, x.title, 'song', 'Said the Gramophone ' + d.year)}<div><a class="ar-link" href="#view-artist" data-artist="${E(x.artist)}"><b>${E(x.artist)}</b></a> — ${E(x.title)}</div></li>`).join('')}</ol>`;
        }
        el.innerHTML = `<div class="sg">${head}${tabs}${body}</div>`;
        el.querySelectorAll('[data-sgy]').forEach(b => b.onclick = () => { SG.tab = 'year'; SG.year = +b.dataset.sgy; SG.at = 0; sgLoad(SG.year); });
        el.querySelectorAll('[data-sgt]').forEach(b => b.onclick = () => { SG.tab = 'artists'; api.ui.refresh(); });
        const again = el.querySelector('#sg-again'); if (again) again.onclick = async () => { await fetch('api/radar/stg', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ refresh: 'missing' }) }); api.ui.toast('Looking through the archive again'); setTimeout(() => sgLoad(SG.year), 1500); };
        const all = el.querySelector('#sg-all'); if (all) all.onclick = () => window.CadencePreview.playAll(d.list.songs.map(x => ({ artist: x.artist, title: x.title })));
      } });

      // Shows: concerts near home, the ones by artists you care about first (NAS: api/radar/shows)
      const SH = { d: null, at: 0, busy: false };
      const shLoad = async (extra = {}) => { SH.busy = true;
        let recent = []; try { recent = JSON.parse(localStorage.getItem('cadence.recentArtists') || '[]'); } catch (e) {}
        try { const r = await fetch('api/radar/shows', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ recent, ...extra }) }); SH.d = await r.json(); if (!r.ok) SH.d = { error: SH.d.error || 'HTTP ' + r.status }; }
        catch (e) { SH.d = { error: e.message }; }
        SH.busy = false; SH.at = Date.now(); if (api.ui.currentRoute() === 'view-shows') api.ui.refresh(); };
      const dateLabel = (d, t) => { if (!d) return 'Date to be announced'; const x = new Date(d + 'T' + (t || '12:00') + ':00');
        return x.toLocaleDateString(undefined, { weekday: 'short', month: 'short', day: 'numeric', year: x.getFullYear() === new Date().getFullYear() ? undefined : 'numeric' }) + (t ? ' · ' + x.toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' }) : ''); };
      const showRow = (e, full) => `<li><span class="sh-d">${E(dateLabel(e.date, e.time))}</span>${full && e.match ? window.CadencePreview.buttons(e.match.name, null, 'artist', 'Shows') : ''}<div>
          <span class="sh-a">${e.artists.map((a, i) => `<a class="ar-link" href="#view-artist" data-artist="${E(a)}">${i ? E(a) : `<b>${E(a)}</b>`}</a>`).join(', ')}${e.title && e.title !== e.artists.join(', ') ? ` <span class="muted">· ${E(e.title.split(': ')[0])}</span>` : ''}</span>
          <span class="muted">${E([e.venue, e.city, e.km != null ? e.km + ' km away' : null, e.price].filter(Boolean).join(' · '))}${e.url ? ` · <a href="${E(e.url)}" target="_blank" rel="noopener">${api.ui.logo(e.url, { size: 12 })}Details</a>` : ''}</span>
          ${e.note ? `<span class="muted sh-note">${E(e.note)}</span>` : ''}
          ${(e.heard || []).map(h => `<span class="sh-heard">${api.ui.icon('message-square-quote')}${e.artists.length > 1 ? `${E(h.artist)}: ` : ''}${E(h.where.join(' · '))}</span>`).join('')}
          ${full && e.match ? `<span class="sh-why">${E(e.match.why)}</span>` : ''}</div></li>`;
      api.views.add({ id: 'shows', group: 'music', order: 45, title: 'Shows', icon: '🗓', subtitle: 'Concerts near home, by artists you care about first', render: el => {
        const d = SH.d;
        if (!d || Date.now() - SH.at > 10 * 60e3) { if (!SH.busy) shLoad(); if (!d) { el.innerHTML = '<p class="muted">Looking for shows… (the first look can take a minute)</p>'; return; } }
        if (d.error) { el.innerHTML = `<p class="muted">Couldn't check for shows: ${E(d.error)}</p>`; return; }
        const c = d.cfg, k = d.keys;
        const dist = [[50, '50 km'], [100, '100 km: Kingston, Belleville, Gananoque'], [200, '200 km: adds Ottawa and Peterborough'], [300, '300 km: adds Toronto and Montreal']];
        const noKey = d.note === 'needs a key';
        const setup = `<details class="sh-set" ${noKey ? 'open' : ''}><summary>Where the shows come from</summary>
          <p class="muted">Kingston Live needs nothing. The other two are free, each with its own key in the NAS <code>.env</code> (the NAS picks up a changed .env on its next update check):</p>
          <ul><li>${k.kingstonlive ? api.ui.icon('circle-check') : api.ui.icon('circle')}<div><b>${api.ui.logo('kingstonlive.ca')}Kingston Live</b>: the volunteer-run listings for Kingston${k.kingstonlive ? ' (used when Kingston is inside your circle)' : ' (turned off with KINGSTONLIVE=0)'}</div></li><li>${k.ticketmaster ? api.ui.icon('circle-check') : api.ui.icon('circle')}<div><b>${api.ui.logo('ticketmaster.ca')}Ticketmaster</b>: every concert near you. Sign up at <a href="https://developer.ticketmaster.com" target="_blank" rel="noopener">developer.ticketmaster.com</a>, open My Apps, copy the Consumer Key, and add <code>TICKETMASTER_API_KEY=…</code></div></li>
            <li>${k.bandsintown ? api.ui.icon('circle-check') : api.ui.icon('circle')}<div><b>${api.ui.logo('bandsintown.com')}Bandsintown</b>: tour dates for the artists you care about, including smaller venues. Bandsintown gives app IDs on request; add <code>BANDSINTOWN_APP_ID=…</code></div></li></ul><div class="sh-vp"><b>Venue pages</b>
            <p class="muted">A venue's own events page, for places Kingston Live and Ticketmaster miss. Ollama (or Claude) reads the page and lists its shows, only as the page writes them; it reads it again when the page changes. Needs Ollama or Claude in Settings → Connections.</p>
            ${(d.venueStatus || []).length ? `<ul class="sh-vpl">${d.venueStatus.map((v, i) => `<li><div><b>${E(v.name)}</b> <a class="muted" href="${E(v.url)}" target="_blank" rel="noopener">${E(v.url.replace(/^https?:\/\//, '').slice(0, 60))}</a>
              <div class="muted">${v.error ? "Couldn't read it last time: " + E(v.error) : v.at ? `${v.shows} show${v.shows === 1 ? '' : 's'} · read ${E(new Date(v.at).toLocaleDateString('en-CA', { month: 'short', day: 'numeric' }))}` : 'Not read yet'}</div></div>
              <button class="btn sm ghost" data-vpdel="${i}">Remove</button></li>`).join('')}</ul>` : ''}
            <form class="sh-vpadd"><input class="inp" name="n" placeholder="Venue name" maxlength="80" required><input class="inp" name="u" type="url" placeholder="Its events page, https://…" required><button class="btn">Add</button></form></div></details>`;
        el.innerHTML = `<div class="sg sh">
          <div class="sh-bar"><label>Around ${E(c.place)}, within <select class="inp" id="sh-km">${dist.map(([v, l]) => `<option value="${v}" ${c.radiusKm === v ? 'selected' : ''}>${l}</option>`).join('')}${dist.some(x => x[0] === c.radiusKm) ? '' : `<option selected value="${c.radiusKm}">${c.radiusKm} km</option>`}</select></label>
            ${!noKey ? `<button class="linkish" id="sh-again">${api.ui.icon('refresh-cw')}Check again</button>` : ''}</div>
          ${noKey ? '<p>Shows need Kingston inside your circle, or a free key from Ticketmaster or Bandsintown. Here\'s how:</p>' + setup : `
          ${(d.errors || []).map(x => `<p class="muted" title="${E(x)}">${E(x.split(':')[0])} couldn't be reached just now. It'll try again on the next check.</p>`).join('')}
          <h3>By artists you care about</h3>
          ${d.matches.length ? `<ul class="sh-l">${d.matches.map(e => showRow(e, true)).join('')}</ul>` : '<p class="muted">Nobody from your lists is playing nearby right now. Shows by artists in Want to hear, climbing on Radar, played a lot on KEXP, or that you look up will show here.</p>'}
          ${(d.local || []).length ? `<h3>${api.ui.logo('kingstonlive.ca')}Kingston Live</h3><ul class="sh-l sh-kl">${d.local.map(e => showRow(e, false)).join('')}</ul>` : ''}
          ${(d.venues || []).length ? `<h3>From venue pages</h3><ul class="sh-l sh-kl">${d.venues.map(e => showRow(e, false)).join('')}</ul>` : ''}
          ${(() => { if (!SH.local) { SH.local = 'busy'; fetch('api/radio/artist-extra/local').then(r => r.json()).then(v => { SH.local = v; }, () => { SH.local = { none: true }; }).then(() => { if (api.ui.currentRoute() === 'view-shows') api.ui.refresh(); }); }
            const L = SH.local; if (!L || L === 'busy' || L.off || L.none || L.error || !(L.shows || []).length) return '';
            return `<h3>${api.ui.logo('setlist.fm')}Lately in ${E(L.city)}</h3><p class="muted">Shows people have logged on setlist.fm, newest first.</p><ul class="ap-list">${L.shows.slice(0, 15).map(x => `<li><span class="ap-src">${E(x.date ? new Date(x.date + 'T12:00:00').toLocaleDateString('en-CA', { year: 'numeric', month: 'short', day: 'numeric' }) : '')}</span><div><a href="#" data-artist="${E(x.artist)}">${E(x.artist)}</a><span class="muted">${E(x.venue || '')} · <a href="${E(x.url)}" target="_blank" rel="noopener">setlist</a></span></div></li>`).join('')}</ul>`; })()}
          ${d.nearby.length ? `<details class="sh-more"><summary>Everything else nearby (${d.nearby.length})</summary><ul class="sh-l">${d.nearby.map(e => showRow(e, false)).join('')}</ul></details>` : ''}
          ${setup}`}</div>`;
        const km = el.querySelector('#sh-km'); if (km) km.onchange = () => { SH.d = null; api.ui.refresh(); shLoad({ settings: { radiusKm: +km.value } }); };
        const ag = el.querySelector('#sh-again'); if (ag) ag.onclick = () => { api.ui.toast('Checking for shows'); shLoad({ refresh: true }); };
        const vps = () => (d.venueStatus || []).map(v => ({ name: v.name, url: v.url }));
        const vf = el.querySelector('.sh-vpadd'); if (vf) vf.onsubmit = e => { e.preventDefault(); const n = vf.n.value.trim(), u = vf.u.value.trim(); if (!n || !/^https?:\/\//i.test(u)) return;
          api.ui.toast('Added. Reading the page now'); shLoad({ settings: { venues: vps().concat([{ name: n, url: u }]) } }); setTimeout(() => shLoad({ refresh: true }), 60e3); };
        el.querySelectorAll('[data-vpdel]').forEach(b => b.onclick = () => { const l = vps(); l.splice(+b.dataset.vpdel, 1); shLoad({ settings: { venues: l } }); });
      } });

      // Artists: open any artist by name, the ones you looked at lately, and the ones in Want to hear
      // ---- suggestions as you type (user, 2026-11-17): names you've looked at straight away, then the NAS's mix of
      // Radar, KEXP history and Deezer's artist search (/api/radar/find) with a photo and a line on where they're from.
      // Arrow keys move, Enter opens the highlighted one (or looks up exactly what you typed), Escape closes.
      function suggest(inp, known) {
        if (!inp) return;
        const box = document.createElement('div'); box.className = 'ar-sug'; box.setAttribute('role', 'listbox'); box.hidden = true;
        inp.parentNode.style.position = 'relative'; inp.parentNode.appendChild(box);
        inp.setAttribute('role', 'combobox'); inp.setAttribute('aria-autocomplete', 'list'); inp.setAttribute('aria-expanded', 'false');
        // Enter or Look up opens a page only for a name that matches; otherwise "Did you mean…" (user, 2026-12-10)
        let items = [], sel = -1, timer = 0, ctl = null, seq = 0, head = '', anyway = '';
        const nk = s => String(s || '').toLowerCase().normalize('NFKD').replace(/[\u0300-\u036f]/g, '').replace(/&/g, 'and').replace(/^the\s+/, '').replace(/[^a-z0-9]+/g, '');
        const fmt = n => n >= 1e6 ? (n / 1e6).toFixed(n >= 1e7 ? 0 : 1) + 'M' : n >= 1e3 ? Math.round(n / 1e3) + 'K' : String(n);
        const line = a => [a.spelled ? 'close spelling' : '', a.mb || '', a.library ? 'in your library' : '', a.kexp ? `KEXP played them ${a.kexp.toLocaleString('en-CA')} time${a.kexp === 1 ? '' : 's'}` : '', a.radar ? 'on Radar' : '', a.mine ? 'looked at before' : '',
          a.fans ? `${fmt(a.fans)} fans on Deezer` : '', a.albums ? `${a.albums} release${a.albums === 1 ? '' : 's'}` : ''].filter(Boolean).join(' · ');
        const open = name => { box.hidden = true; inp.setAttribute('aria-expanded', 'false'); window.CadenceArtist.open(name); location.hash = 'view-artist'; };
        const draw = () => {
          const show = !!(items.length || head);
          box.hidden = !show; inp.setAttribute('aria-expanded', String(show));
          box.innerHTML = (head ? `<div class="ar-sg-h" role="presentation">${E(head)}</div>` : '') + items.map((a, i) => `<button type="button" role="option" class="ar-sg${i === sel ? ' on' : ''}" data-i="${i}" aria-selected="${i === sel}">
            <span class="ar-sg-im">${a.image ? `<img src="api/logo?u=${encodeURIComponent(a.image)}" alt="" loading="lazy">` : api.ui.icon('mic-vocal')}</span>
            <span class="ar-sg-t"><b>${E(a.name)}</b>${line(a) ? `<small>${E(line(a))}</small>` : ''}</span></button>`).join('')
            + (anyway ? `<button type="button" role="option" class="ar-sg ar-sg-any" data-any="1">${api.ui.icon('search')}<span class="ar-sg-t"><b>Look up “${E(anyway)}” anyway</b></span></button>` : '');
        };
        const local = q => { const l = q.toLowerCase(); return known.filter(n => n.toLowerCase().includes(l)).slice(0, 3).map(n => ({ name: n, mine: true })); };
        const merge = (mine, far) => { const out = [...mine]; for (const a of far) { const m = out.find(x => x.name.toLowerCase() === a.name.toLowerCase()); if (m) Object.assign(m, a, { mine: true }); else out.push(a); } return out.slice(0, 8); };
        const submit = async () => {
          const q = inp.value.trim(); if (!q) return;
          if (sel >= 0 && items[sel]) return open(items[sel].name);
          clearTimeout(timer); if (ctl) ctl.abort();
          const my = ++seq; head = 'Looking…'; anyway = ''; draw();
          let far = []; try { far = await (await fetch('api/radar/find?deep=1&q=' + encodeURIComponent(q))).json(); } catch (e) {}
          if (my !== seq) return;
          items = merge(local(q), Array.isArray(far) ? far : []); sel = -1;
          const exact = items.find(a => nk(a.name) === nk(q));
          if (exact) { head = ''; return open(exact.name); }
          head = items.length ? 'No artist by exactly that name. Did you mean…' : 'Nothing by that name in Stereo or on MusicBrainz.';
          anyway = q; draw(); inp.focus();
        };
        inp.addEventListener('input', () => {
          head = ''; anyway = '';
          const q = inp.value.trim(); clearTimeout(timer); if (ctl) ctl.abort();
          if (q.length < 2) { items = []; sel = -1; return draw(); }
          items = local(q); sel = -1; draw();
          const my = ++seq;
          timer = setTimeout(async () => {
            ctl = new AbortController();
            try { const far = await (await fetch('api/radar/find?q=' + encodeURIComponent(q), { signal: ctl.signal })).json(); if (my === seq && Array.isArray(far)) { items = merge(local(q), far); draw(); } } catch (e) {}
          }, 160);
        });
        inp.addEventListener('keydown', e => {
          if (e.key === 'Enter' && sel < 0) { e.preventDefault(); submit(); return; }
          if (box.hidden) return;
          if (e.key === 'ArrowDown') { sel = Math.min(sel + 1, items.length - 1); draw(); e.preventDefault(); }
          else if (e.key === 'ArrowUp') { sel = Math.max(sel - 1, -1); draw(); e.preventDefault(); }
          else if (e.key === 'Escape') { items = []; draw(); e.stopPropagation(); }
          else if (e.key === 'Enter' && sel >= 0 && items[sel]) { e.preventDefault(); open(items[sel].name); }
        });
        box.addEventListener('mousedown', e => e.preventDefault());   // keep the focus in the box while choosing
        box.addEventListener('click', e => { if (e.target.closest('[data-any]')) { const q = anyway; head = ''; anyway = ''; return open(q); } const b = e.target.closest('[data-i]'); if (b) open(items[+b.dataset.i].name); });
        inp.addEventListener('blur', () => setTimeout(() => { box.hidden = true; inp.setAttribute('aria-expanded', 'false'); }, 120));
        inp.addEventListener('focus', () => { if (items.length || head) draw(); });
        return { submit };
      }
      if (!document.getElementById('ar-sug-css')) { const st = document.createElement('style'); st.id = 'ar-sug-css'; st.textContent = `
        .ar-sug{position:absolute;left:0;right:0;top:calc(100% + 4px);z-index:30;background:var(--panel);border:1px solid var(--line);border-radius:var(--r-l);box-shadow:0 10px 30px rgba(0,0,0,.12);padding:4px;max-height:420px;overflow:auto}
        .ar-sg{display:flex;align-items:center;gap:10px;width:100%;text-align:left;border:0;background:none;color:inherit;padding:6px 8px;border-radius:var(--r);cursor:pointer;font:inherit}
        .ar-sg.on,.ar-sg:hover{background:var(--hover,rgba(127,127,127,.1))}
        .ap-meant{margin:0 0 14px;padding:10px 14px;border:1px solid var(--line);border-radius:var(--r-l);font-size:14px} .ap-meant a{font-weight:600} .ar-sg-h{padding:8px 10px 4px;font-size:12px;color:var(--muted)} .ar-sg-any{border-top:1px solid var(--line);border-radius:0 0 var(--r) var(--r);margin-top:2px} .ar-sg-any svg{width:16px;height:16px;color:var(--muted);margin:0 10px}
        .ar-sg-im{flex:none;width:36px;height:36px;border-radius:50%;overflow:hidden;display:grid;place-items:center;background:var(--line);color:var(--muted)}
        .ar-sg-im img{width:100%;height:100%;object-fit:cover} .ar-sg-im svg{width:16px;height:16px}
        .ar-sg-t{display:flex;flex-direction:column;min-width:0} .ar-sg-t b{font-weight:600;overflow:hidden;text-overflow:ellipsis;white-space:nowrap} .ar-sg-t small{color:var(--muted);font-size:12px}`;
        document.head.appendChild(st); }
      // ⌘K with nothing typed: the artists you looked at lately
      api.search.recent(() => { let r = []; try { r = JSON.parse(localStorage.getItem('cadence.recentArtists') || '[]'); } catch (e) {} return r.slice(0, 6).reverse().map(n => ({ title: n, k: 'artist · looked at lately', run: () => { window.CadenceArtist.open(n); location.hash = 'view-artist'; } })); });
      // artists in ⌘K, from the same search as the suggestions above (NAS only)
      api.search.add(async q => {
        if (api.system().mode !== 'nas') return [];
        const r = await fetch('api/radar/find?q=' + encodeURIComponent(q)); if (!r.ok) return [];
        return (await r.json()).slice(0, 6).map(a => ({ title: a.name, k: ['artist', a.spelled ? 'close spelling' : '', a.kexp ? `KEXP ${a.kexp.toLocaleString('en-CA')} plays` : '', a.radar ? 'on Radar' : ''].filter(Boolean).join(' · '),
          run: () => { window.CadenceArtist.open(a.name); location.hash = 'view-artist'; } }));
      });
      api.views.add({ id: 'artists', group: 'music', order: 60, title: 'Artists', icon: '🎤', subtitle: 'Look anyone up, or go back to who you looked at', render: el => {
        let recent = []; try { recent = JSON.parse(localStorage.getItem('cadence.recentArtists') || '[]'); } catch (e) {}
        const saved = [...new Set((PV.want || []).map(x => x.artist))].filter(a => !recent.some(r => r.toLowerCase() === a.toLowerCase()));
        const chips = list => `<div class="ars">${list.map(a => `<a class="ar-chip" href="#view-artist" data-artist="${E(a)}">${E(a)}</a>`).join('')}</div>`;
        el.innerHTML = `<div class="sg"><form id="ar-find" class="ar-find"><input class="inp" id="ar-q" placeholder="Any artist or band" aria-label="Artist name" autocomplete="off"><button class="btn primary" type="submit">Look up</button></form>
          ${(() => { const F = window.CadenceFollow.peek(); if (!F.follows.length) return '<h3>Following</h3><p class="muted">Follow an artist from their page to hear when they turn up: a blog post, a release, a chart, KEXP or a station playing them, a show nearby. Following someone also keeps them off your mainstream list.</p>';
            const by = {}; for (const n of F.news) (by[n.key] ||= []).push(n);
            return `<div class="fw-head"><h3>Following</h3>${F.news.length ? '<button class="linkish" id="fw-seen">Mark everything as seen</button>' : ''}</div><ul class="fw-l">${F.follows.map(f => `<li><div class="fw-n"><a class="ar-link" href="#view-artist" data-artist="${E(f.name)}"><b>${E(f.name)}</b></a>
              <button class="linkish fw-x" data-unfollow="${E(f.name)}">Unfollow</button></div>${(by[f.key] || []).length ? `<ul class="fw-news">${by[f.key].slice(0, 6).map(n => `<li>${n.url ? `<a href="${E(n.url)}" target="_blank" rel="noopener">${api.ui.logo(n.url, { size: 13 })}${E(n.text)}</a>` : E(n.text)}</li>`).join('')}${by[f.key].length > 6 ? `<li class="muted">and ${by[f.key].length - 6} more</li>` : ''}</ul>` : '<span class="muted">Nothing new since you last looked</span>'}</li>`).join('')}</ul>`; })()}
          <h3>Looked at lately</h3>${recent.length ? chips(recent) : '<p class="muted">Artists you open from Radar, Radio or KEXP history show up here.</p>'}
          ${saved.length ? `<h3>From Want to hear</h3>${chips(saved)}` : ''}
          ${recent.length ? '<p><button class="linkish" id="ar-clear">Clear the list</button></p>' : ''}</div>`;
        const sug = suggest(el.querySelector('#ar-q'), [...recent, ...saved]);
        el.querySelector('#ar-find').onsubmit = e => { e.preventDefault(); sug.submit(); };
        const c = el.querySelector('#ar-clear'); if (c) c.onclick = () => { localStorage.removeItem('cadence.recentArtists'); api.ui.refresh(); };
        if (!PV.want) wantList().then(() => api.ui.currentRoute() === 'view-artists' && api.ui.refresh());
        if (!FW.d) window.CadenceFollow.load().then(() => api.ui.currentRoute() === 'view-artists' && api.ui.refresh());
        const fs = el.querySelector('#fw-seen'); if (fs) fs.onclick = () => window.CadenceFollow.seen().then(() => { localStorage.setItem('cadence.followNoted', '[]'); api.ui.refresh(); });
        el.querySelectorAll('[data-unfollow]').forEach(b => b.onclick = () => window.CadenceFollow.remove(b.dataset.unfollow).then(() => { api.ui.toast('Stopped following ' + b.dataset.unfollow); api.ui.refresh(); }));
      } });

      // the Want to hear page: everything you saved, to listen through
      // ---- Your year in music: from what you actually listened to (user, 2026-11-16) ----
      const YR = { d: null, y: null, at: 0 };
      const yrLoad = async y => { try { YR.d = await (await fetch('api/radar/year' + (y ? '?y=' + y : ''))).json(); } catch (e) { YR.d = { error: e.message }; } YR.at = Date.now(); if (api.ui.currentRoute() === 'view-year') api.ui.refresh(); };
      api.views.add({ id: 'year', group: 'music', order: 70, title: 'Your year', icon: '📅', subtitle: 'Your year in music, from what you listened to', render: el => {
        if (api.system().mode !== 'nas') { el.innerHTML = '<p class="muted">Your year in music needs the NAS.</p>'; return; }
        const d = YR.d;
        if (!d || Date.now() - YR.at > 10 * 60e3) { yrLoad(YR.y); if (!d) { el.innerHTML = '<div class="yr" aria-busy="true"><i class="sk sk-l" style="width:30%;height:22px"></i><div class="yr-tiles">' + '<i class="sk" style="height:76px"></i>'.repeat(4) + '</div></div>'; return; } }
        if (d.error) { el.innerHTML = `<p class="muted">Couldn't put it together: ${E(d.error)}</p>`; return; }
        const max = Math.max(1, ...d.months), mon = i => new Date(2000, i, 1).toLocaleDateString(undefined, { month: 'short' });
        const hrs = m => m >= 120 ? Math.round(m / 60) + ' hours' : m + ' minutes';
        el.innerHTML = `<div class="yr">
          <div class="yr-head"><h2>${d.year} in music</h2>${d.years.length > 1 ? `<select class="inp" id="yr-y">${d.years.map(y => `<option ${y === d.year ? 'selected' : ''}>${y}</option>`).join('')}</select>` : ''}</div>
          ${!d.songs ? '<p class="muted">Nothing yet. Every preview you play and every song you hear on a station adds to it.</p>' : `
          <div class="yr-tiles"><div><b>${E(hrs(d.minutes))}</b><span>listening</span></div><div><b>${d.artistsCount.toLocaleString()}</b><span>artists</span></div>
            <div><b>${d.live.toLocaleString()}</b><span>songs on the radio</span></div><div><b>${d.previews.toLocaleString()}</b><span>previews played</span></div>
            ${d.follows ? `<div><b>${d.follows}</b><span>artists followed</span></div>` : ''}${d.saved ? `<div><b>${d.saved}</b><span>saved to Want to hear</span></div>` : ''}</div>
          <div class="yr-grid">
            <section><h3>Who you listened to most</h3><ol class="yr-l">${d.artists.map(a => `<li>${window.CadencePreview.buttons(a.artist, null, 'artist', 'Your year')}<div><a class="ar-link" href="#view-artist" data-artist="${E(a.artist)}"><b>${E(a.artist)}</b></a><span class="muted">${E(hrs(a.minutes))}${a.songs.length ? ' · ' + E(a.songs.join(', ')) : ''}</span></div></li>`).join('')}</ol></section>
            <section><h3>Month by month</h3><div class="yr-m">${d.months.map((m, i) => `<div title="${E(hrs(m))}"><i style="height:${Math.round(m / max * 100)}%"></i><span>${E(mon(i))}</span></div>`).join('')}</div>
              ${d.genres.length ? `<h3>Your sound</h3><div class="ap-tags">${d.genres.map(g => `<span>${E(g)}</span>`).join('')}</div>` : ''}
              ${d.stations.length ? `<h3>Your stations</h3><ul class="yr-s">${d.stations.map(x => `<li><span>${E(x.station)}</span><span class="muted">${E(hrs(x.minutes))}</span></li>`).join('')}</ul>` : ''}
              ${d.early.length ? `<h3>${api.ui.icon('trophy')}Found early</h3><ul class="yr-s">${d.early.map(x => `<li><span><a class="ar-link" href="#view-artist" data-artist="${E(x.artist)}">${E(x.artist)}</a></span><span class="muted">${x.days} days before ${E(x.what)}</span></li>`).join('')}</ul>` : ''}</section>
          </div>`}</div>`;
        const ys = el.querySelector('#yr-y'); if (ys) ys.onchange = () => { YR.y = +ys.value; YR.d = null; yrLoad(YR.y); };
      } });

      // ---- Friday mix: a new set of previews every Friday (user, 2026-11-16) ----
      const MX = { d: null, at: 0, week: null };
      const mxLoad = async (opts = {}) => {
        try { MX.d = opts.again ? await (await fetch('api/radar/mix', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ again: true }) })).json()
          : await (await fetch('api/radar/mix' + (opts.week ? '?week=' + encodeURIComponent(opts.week) : ''))).json(); } catch (e) { MX.d = { error: e.message }; }
        if (!opts.week && MX.d && MX.d.weeks) MX.weeks = MX.d.weeks;
        MX.at = Date.now(); if (api.ui.currentRoute() === 'view-mix') api.ui.refresh();
      };
      const bcUrl = a => 'https://bandcamp.com/search?q=' + encodeURIComponent(a) + '&item_type=b';
      const GROUPS = [['foryou', 'For you'], ['follow', 'New from people you follow'], ['rising', 'Climbing fast'], ['wild', 'Wildcards']];
      api.views.add({ id: 'mix', group: 'music', order: 12, title: 'Friday mix', icon: '💿', subtitle: 'A new set of previews every Friday, picked for you', render: el => {
        if (api.system().mode !== 'nas') { el.innerHTML = '<p class="muted">The Friday mix needs the NAS.</p>'; return; }
        const d = MX.d;
        if (!d || (!MX.week && Date.now() - MX.at > 10 * 60e3)) { if (!d) { el.innerHTML = '<p class="muted">Putting this week\'s mix together…</p>'; mxLoad(); return; } mxLoad(); }
        if (d.error) { el.innerHTML = `<p class="muted">Couldn't make the mix: ${E(d.error)}</p>`; return; }
        const day = w => new Date(w + 'T12:00:00').toLocaleDateString(undefined, { weekday: 'short', month: 'short', day: 'numeric' });
        const items = d.items || [];
        el.innerHTML = `<div class="mx">
          <div class="mx-head"><div><h2>Week of ${E(day(d.week))}</h2><p class="muted">${items.length} picks: for you, new from people you follow, climbing fast, and a few wildcards</p></div>
            <div class="mx-act">${items.length ? `<button class="btn primary" id="mx-all">${api.ui.icon('play')}Play all</button><button class="btn" id="mx-save">${api.ui.icon('bookmark-plus')}Save all to Want to hear</button>` : ''}
              ${!MX.week ? `<button class="btn ghost" id="mx-again">${api.ui.icon('refresh-cw')}Make a new one</button>` : ''}
              ${(MX.weeks || []).length > 1 ? `<select class="inp" id="mx-week">${MX.weeks.map(w => `<option value="${E(w)}" ${w === d.week ? 'selected' : ''}>${E(day(w))}</option>`).join('')}</select>` : ''}</div></div>
          ${items.length ? GROUPS.map(([g, label]) => { const l = items.filter(x => x.group === g); return l.length ? `<h3>${label}</h3><ol class="mx-l">${l.map(x => `<li>${window.CadencePreview.buttons(x.artist, x.title, x.type, 'Friday mix')}
              <div class="mx-t"><span><a class="ar-link" href="#view-artist" data-artist="${E(x.artist)}"><b>${E(x.artist)}</b></a>${x.title ? ' — ' + E(x.title) : ''}${DG.chip(x.artist, x.title)}</span><span class="muted">${E(x.why)}</span></div>
              <a class="mx-bc" href="${E(bcUrl(x.artist))}" target="_blank" rel="noopener" title="Find ${E(x.artist)} on Bandcamp">${api.ui.logo('bandcamp.com', { size: 14 })}Bandcamp</a></li>`).join('')}</ol>` : ''; }).join('')
            : '<p class="muted">Nothing to put in it yet. Follow a few artists or let Music Radar run a couple of scans.</p>'}</div>`;
        const all = el.querySelector('#mx-all'); if (all) all.onclick = () => window.CadencePreview.playAll(items.map(x => ({ artist: x.artist, title: x.title })));
        const sv = el.querySelector('#mx-save'); if (sv) sv.onclick = async () => { for (const x of items) if (!window.CadencePreview.want.has(x.artist, x.title)) await window.CadencePreview.want.add({ artist: x.artist, title: x.title, type: x.type, from: 'Friday mix' }); api.ui.toast(`Saved ${items.length} to Want to hear`); api.ui.refresh(); };
        const ag = el.querySelector('#mx-again'); if (ag) ag.onclick = () => { api.ui.toast('Making a new mix'); mxLoad({ again: true }); };
        const wk = el.querySelector('#mx-week'); if (wk) wk.onchange = () => { const w = wk.value; MX.week = w === MX.weeks[0] ? null : w; MX.d = null; mxLoad(MX.week ? { week: w } : {}); };
      } });

      api.views.add({ id: 'want', group: 'music', order: 40, title: 'Want to hear', icon: '🎧', subtitle: 'Music you saved to listen to', render: el => {
        const list = PV.want;
        if (!list) { el.innerHTML = api.ui.skeleton(4); wantList(true).then(() => api.ui.refresh()); return; }
        el.innerHTML = `<div class="wh">${list.length ? `<button class="btn primary" id="wh-all">${api.ui.icon('play')}Play all previews</button>
          <ul class="wh-l">${list.map(x => `<li>${window.CadencePreview.buttons(x.artist, x.title, x.type, x.from)}<div><span><a class="ar-link" href="#view-artist" data-artist="${E(x.artist)}"><b>${E(x.artist)}</b></a>${x.title ? ' — ' + E(x.title) : ''}${DG.chip(x.artist, x.title)}</span>
            <span class="muted">${x.from ? 'from ' + E(x.from) + ' · ' : ''}saved ${new Date(x.at).toLocaleDateString(undefined, { month: 'short', day: 'numeric' })}</span></div>
            ${x.title && window.CadenceDiscogs && !DG.owns(x.artist, x.title) ? `<button class="btn sm ghost dg-wb" data-dg-want="${E(x.artist)}" data-dg-title="${E(x.title)}" data-on="${DG.wants(x.artist, x.title) ? 1 : ''}">${DG.wants(x.artist, x.title) ? 'On your Discogs wantlist' : 'Add to my Discogs wantlist'}</button>` : ''}</li>`).join('')}</ul>`
          : '<p class="muted">Nothing saved yet. Use the bookmark next to any pick in Music Radar or on an artist page.</p>'}</div>`;
        const all = el.querySelector('#wh-all'); if (all) all.onclick = () => window.CadencePreview.playAll(list);
      } });
      // Pages you've opened are remembered in this browser (the last 40), so opening one again draws at once and then
      // updates quietly; the NAS keeps its own copy too and rebuilds it in the background (user, 2026-11-16).
      const KEEP = (() => {
        let dbp = null; const dbo = () => dbp || (dbp = new Promise((ok, no) => { try { const r = indexedDB.open('cadence-artists', 1); r.onupgradeneeded = () => r.result.createObjectStore('p'); r.onsuccess = () => ok(r.result); r.onerror = () => no(r.error); } catch (e) { no(e); } }));
        const st = (mode, fn) => dbo().then(db => new Promise((ok, no) => { const t = db.transaction('p', mode), q = fn(t.objectStore('p')); t.oncomplete = () => ok(q && q.result); t.onerror = () => no(t.error); }));
        return {
          get: k => st('readonly', s => s.get(k)).catch(() => null),
          put: (k, d) => st('readwrite', s => s.put({ d, at: Date.now() }, k)).then(() => st('readonly', s => s.getAllKeys())).then(async keys => {
            if (keys.length <= 40) return;
            const all = await Promise.all(keys.map(x => st('readonly', s => s.get(x)).then(v => [x, v ? v.at : 0])));
            all.sort((a, b) => a[1] - b[1]); for (const [x] of all.slice(0, keys.length - 40)) await st('readwrite', s => s.delete(x));
          }).catch(() => {})
        };
      })();
      // more from outside sources (2026-12-05): setlist.fm, the Live Music Archive, CritiqueBrainz; one request each per
      // artist, kept on the NAS (services/artist-extra.js)
      const XT = {};
      const xt = url => { if (XT[url] !== undefined) return XT[url]; XT[url] = null;
        fetch(url).then(r => r.ok ? r.json() : Promise.reject(new Error('HTTP ' + r.status))).then(v => { XT[url] = v; }, e => { XT[url] = { error: e.message }; })
          .then(() => { if (api.ui.currentRoute() === 'view-artist') api.ui.refresh(); }); return null; };
      const fmtDay = d => d ? new Date(d + 'T12:00:00').toLocaleDateString('en-CA', { year: 'numeric', month: 'short', day: 'numeric' }) : '';
      const extras = d => {
        const mbid = d.mb && d.mb.mbid, out = [];
        const lv = mbid ? xt('api/radio/artist-extra/live?mbid=' + encodeURIComponent(mbid)) : null;
        const where = x => [x.venue, x.city, x.region || x.country].filter(Boolean).join(', ');
        if (lv && !lv.error && !lv.none) out.push(lv.off ? `<section><h3>${api.ui.logo('setlist.fm')}Live</h3><p class="muted">Add a setlist.fm key in Settings → Connections to see their shows.</p></section>`
          : `<section><h3>${api.ui.logo('setlist.fm')}Live</h3><p>${lv.total.toLocaleString()} show${lv.total === 1 ? '' : 's'} on setlist.fm${lv.near ? ` · ${lv.near.total.toLocaleString()} in ${E(lv.region)}, last ${E(fmtDay(lv.near.latest[0].date))} at ${E(where(lv.near.latest[0]))}` : ''}</p>
            <ul class="ap-list">${lv.latest.slice(0, 6).map(x => `<li><span class="ap-src">${E(fmtDay(x.date))}</span><div><a href="${E(x.url)}" target="_blank" rel="noopener">${E(where(x))}</a><span class="muted">${x.songs ? `${x.songs} songs` : 'no setlist yet'}${x.tour ? ' · ' + E(x.tour) : ''}</span></div></li>`).join('')}</ul>
            <p class="muted ap-src-note">From setlist.fm.</p></section>`);
        const ar = xt('api/radio/artist-extra/archive?name=' + encodeURIComponent(d.name));
        if (ar && !ar.error && !ar.none) out.push(`<section><h3>${api.ui.logo('archive.org')}Live recordings</h3><p>${ar.total.toLocaleString()} recording${ar.total === 1 ? '' : 's'} in the Live Music Archive</p>
            <ul class="ap-list">${ar.list.slice(0, 8).map(x => `<li><span class="ap-src">${E(fmtDay(x.date))}</span><div><a href="${E(x.url)}" target="_blank" rel="noopener">${E(x.venue || x.title)}</a><span class="muted">${E(x.place || '')}</span></div></li>`).join('')}</ul>
            <p class="muted ap-src-note">Taped by fans, shared with the band's blessing, on <a href="${E(ar.url)}" target="_blank" rel="noopener">archive.org</a>.</p></section>`);
        const rv = mbid ? xt('api/radio/artist-extra/reviews?mbid=' + encodeURIComponent(mbid)) : null;
        if (rv && !rv.error && !rv.none) out.push(`<section class="ap-wide"><h3>${api.ui.logo('critiquebrainz.org')}Reviews from CritiqueBrainz</h3><div class="ap-rv">${rv.list.slice(0, 6).map(r => `<article>
            <h4>${r.about.kind === 'artist' ? 'On ' + E(d.name) : E(r.about.title)}${r.about.date ? ` <span class="muted">(${E(String(r.about.date).slice(0, 4))})</span>` : ''}${r.rating != null ? ` <span class="muted">· ${r.rating} out of 5</span>` : ''}</h4>
            <p>${E(r.text)}</p><p class="muted ap-src-note">${E(r.by)}${r.at ? ', ' + E(fmtDay(String(r.at).slice(0, 10))) : ''} · <a href="${E(r.url)}" target="_blank" rel="noopener">${r.long ? 'Read it all' : 'On CritiqueBrainz'}</a>${r.licence ? ` · ${r.licence.url ? `<a href="${E(r.licence.url)}" target="_blank" rel="noopener">${E(r.licence.name)}</a>` : E(r.licence.name)}` : ''}</p></article>`).join('')}</div></section>`);
        return out.join('');
      };
      const again = (name, k, ms) => setTimeout(() => { if (current && current.toLowerCase() === k && api.ui.currentRoute() === 'view-artist') load(name, true); }, ms);
      const AP = { tab: 'overview' };   // the artist page's open tab, for this visit
      const load = (name, force) => {
        const k = name.toLowerCase(), c = G[k];
        if (c && !force && (c.busy || Date.now() - c.at < 60e3)) return c.d;
        G[k] = { d: c && c.d, at: Date.now(), busy: true };
        // nothing in memory yet: draw what this browser kept while the NAS answers
        if (!c) KEEP.get(k).then(v => { if (v && G[k] && G[k].busy && !G[k].d) { G[k].d = v.d; if (api.ui.currentRoute() === 'view-artist') api.ui.refresh(); } });
        const tries = force ? (c && c.tries) || 0 : 0;
        fetch('api/radar/artist?name=' + encodeURIComponent(name)).then(r => r.ok ? r.json() : Promise.reject(new Error('HTTP ' + r.status)))
          .then(d => {
            G[k] = { d, at: Date.now(), tries: tries + 1 }; if (d && !d.error) KEEP.put(k, d);
            // the NAS answered from its copy and is rebuilding: pick the new one up shortly (a few times at most)
            if (d && (d.refreshing || d.mbPending || d.adbPending) && tries < 6) { G[k].tries = tries + 1; again(name, k, d.refreshing ? 2500 : 5000); }
          }, e => { G[k] = { d: (c && c.d) || (G[k] && G[k].d) || { error: e.message }, at: Date.now() }; })
          .then(() => { if (api.ui.currentRoute() === 'view-artist') api.ui.refresh(); });
        return G[k].d;
      };
      const onOpen = () => { if (api.ui.currentRoute() === 'view-artist') api.ui.refresh(); };
      window.addEventListener('cadence-artist', onOpen);

      api.views.add({ id: 'artist', group: 'music', order: 99, title: 'Artist', icon: '🎤', hidden: true, wide: true, render: el => {
        if (!current) { try { current = sessionStorage.getItem('cadence.artist'); } catch (e) {} }
        if (!current) { el.innerHTML = '<p class="muted">Pick an artist from Music Radar, Radio or KEXP history.</p>'; return; }
        if (api.system().mode !== 'nas') { el.innerHTML = '<p class="muted">Artist pages need the NAS.</p>'; return; }
        const d = load(current);
        if (!d) { el.innerHTML = `<div class="ap" aria-busy="true"><header class="ap-head"><i class="ap-img sk"></i><div class="ap-skh"><h2>${E(current)}</h2><i class="sk sk-l" style="width:46%"></i><i class="sk sk-l" style="width:62%"></i><i class="sk sk-b"></i></div></header>
          <div class="ap-grid">${[0, 1, 2].map(() => `<section><i class="sk sk-l" style="width:40%;height:16px"></i>${[80, 64, 72, 58].map(w => `<i class="sk sk-l" style="width:${w}%"></i>`).join('')}</section>`).join('')}</div></div>`; return; }
        if (d.error) { el.innerHTML = `<div class="ap"><h2>${E(current)}</h2><p class="muted">Couldn't load this artist right now.</p></div>`; return; }
        const mb = d.mb, k = d.kexp, ad = d.adb;
        // images from TheAudioDB go through the NAS (kept there), like every other logo
        const kept = u => (u ? 'api/logo?u=' + encodeURIComponent(u) : '');
        const formed = (mb && mb.since && year(mb.since)) || (ad && (ad.formed || ad.born)) || null;
        const facts = [mb && mb.type, (mb && (mb.from || mb.country)) || (ad && ad.country), formed && `since ${formed}${(mb && mb.ended) || (ad && ad.disbanded) ? ' (ended)' : ''}`,
          ad && ad.members > 1 && `${ad.members} members`, ad && ad.label, d.radar && d.radar.listeners && `${d.radar.listeners.toLocaleString()} ${d.radar.listenersFrom === 'lb' ? 'ListenBrainz' : 'Last.fm'} listeners`].filter(Boolean);
        const dbTags = [...((mb && mb.tags) || []), ...(ad ? [ad.genre, ad.style].filter(Boolean) : [])], tags = [...new Set((dbTags.length ? dbTags : (d.genres || []).filter(t => !/[\/|]|^(reviews?|tracks?|news|music|new music|video|premiere)$/i.test(t))).map(t => t.toLowerCase()).filter(t => !/\d|victim|seen live|favou?rite/.test(t)))].slice(0, 8);
        // links: MusicBrainz first, then anything TheAudioDB adds on a site MusicBrainz didn't list
        const host = u => { try { return new URL(u).hostname.replace(/^www\./, ''); } catch (e) { return ''; } };
        const links = [...((mb && mb.links) || [])]; for (const l of (ad && ad.links) || []) if (!links.some(x => host(x.url) === host(l.url))) links.push(l);
        // the two databases side by side, marking where they disagree
        const cmpRows = mb && ad ? [
          ['Formed', mb.since ? year(mb.since) : null, ad.formed || ad.born],
          ['From', mb.from || mb.country, ad.country],
          ['Kind', mb.type, ad.members > 1 ? `Group of ${ad.members}` : ad.members === 1 || ad.gender ? 'Person' : null],
          ['Genre', (mb.tags || []).slice(0, 3).join(', '), [ad.genre, ad.style].filter(Boolean).join(', ')],
          ['Label', null, ad.label]].filter(x => x[1] || x[2]) : [];
        const differs = (a, b) => { if (!a || !b) return false; const A = String(a).toLowerCase(), B = String(b).toLowerCase(); return !(A.includes(B) || B.includes(A) || A.split(/[ ,]+/).some(w => w.length > 3 && B.includes(w))); };
        const charts = d.mentions.filter(m => m.rank != null), other = d.mentions.filter(m => m.rank == null);
        const bigArt = u => String(u || '').replace(/-250\.jpg$/, '-500.jpg').replace(/_thumb250\.jpg$/, '_thumb500.jpg') || null;
        const art = (ad && ad.photo && kept(ad.photo)) || d.art || (mb && mb.releases[0] && mb.releases[0].cover) || (k && k.image && bigArt(k.image));
        // links KEXP's DJs put in their comments about this artist's songs (Bandcamp, YouTube, their site…)
        const djl = (k && k.links) || [], djBc = djl.find(l => l.kind === 'bandcamp');
        // Laid out again (user, 2026-12-10: "artist page need a design make over, love all the details and data, need a
        // better way to present"): a header, a row of figures at a glance, and tabs (Overview, Radio, Charts and lists,
        // Writing, Releases, Live) instead of one long grid. Every section is the same data as before.
        const fa = xt('api/radio/facts/artist?artist=' + encodeURIComponent(d.name)), so = xt('api/radio/archive/artist?name=' + encodeURIComponent(d.name));
        const jr = xt('api/radio/kexp?view=journey&artist=' + encodeURIComponent(d.name)), chv = window.CadenceCharts ? window.CadenceCharts.artistData(d.name) : null;
        const stPlays = so && !so.error && so.stations ? so.stations.reduce((t, x) => t + x.plays, 0) : 0;
        const peaks = chv && !chv.error ? [...(chv.songs || []).map(r => ({ p: r.peak, c: 'Billboard Hot 100' })), ...(chv.albums || []).map(r => ({ p: r.peak, c: 'Billboard 200' })), ...(chv.canada || []).map(r => ({ p: r.peak, c: 'RPM' })), ...(chv.other || []).flatMap(c => c.rows.map(r => ({ p: r.peak, c: c.name })))] : [];
        const best = peaks.sort((x, y) => x.p - y.p)[0];
        const tiles = [
          k && k.plays && ['radio', k.plays.toLocaleString(), 'KEXP plays', `since ${new Date(k.first).toLocaleDateString(undefined, { month: 'short', year: 'numeric' })}`],
          stPlays && ['radio', stPlays.toLocaleString(), 'plays on other stations', `${so.stations.length} station${so.stations.length === 1 ? '' : 's'}`],
          best && ['charts', '#' + best.p, 'best chart peak', best.c.replace(/^UK Official /, 'UK ')],
          fa && fa.lists && fa.lists.length && ['charts', fa.lists.length, `year-end list${fa.lists.length === 1 ? '' : 's'}`, [...new Set(fa.lists.map(l => l.year))].sort().reverse().slice(0, 3).join(', ')],
          fa && fa.writers && fa.writers.length && ['writing', fa.writers.length + (fa.writers.length >= 12 ? '+' : ''), `post${fa.writers.length === 1 ? '' : 's'} about them`, fa.writers[0].feed],
          fa && fa.library && ['releases', fa.library.songs.toLocaleString(), `song${fa.library.songs === 1 ? '' : 's'} in your library`, 'Navidrome'],
        ].filter(Boolean);
        // every link once: MusicBrainz and TheAudioDB's, the ones KEXP's DJs posted, and the blogs' listen links
        const seenL = new Set(), allLinks = [...links.map(l => ({ url: l.url, label: LINK_NAMES[l.kind] || l.kind, kind: l.kind })), ...djl.map(l => ({ url: l.url, label: LINK_NAMES[l.kind] || l.kind, kind: l.kind, dj: true })), ...(d.listen || []).map(l => ({ url: l.url, label: LINK_NAMES[l.kind] || l.kind, kind: l.kind }))]
          .filter(l => { let pth = ''; try { pth = new URL(l.url, location.href).pathname.replace(/\/$/, ''); } catch (e) {} const key = host(l.url) + pth; if (seenL.has(key) || /bandcamp\.com/.test(l.url) && seenL.has('bc')) return false; seenL.add(key); if (/bandcamp\.com/.test(l.url)) seenL.add('bc'); return true; })
          // one of each (2026-12-10: "Website" and "YouTube" showed twice): Bandcamp has its own button; a second website
          // shows its own address; any other second one of a kind goes
          .filter(l => !/bandcamp\.com/.test(l.url)).filter((l, i, a) => { const before = a.slice(0, i).some(x => x.label === l.label); if (!before) return true; if (l.kind === 'website') { l.label = host(l.url).replace(/^www\./, ''); return !a.slice(0, i).some(x => x.label === l.label); } return false; });
        const fday = t => new Date(t).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' });
        const jrOk = !!(jr && !jr.error && jr.events && jr.events.length > 1);
        const journeyHtml = () => {
          if (!jrOk) return '';
          const IC = { begin: 'sprout', radar: 'radar', writers: 'notebook-pen', kexp: 'archive', station: 'radio-tower', chart: 'trending-up', lists: 'trophy' };
          const when = e => e.kind === 'lists' || (e.kind === 'begin' && !e.exact) ? e.date.slice(0, 4) : e.at ? fday(e.at) : new Date(e.date + 'T12:00:00Z').toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' });
          return `<section><h3>${api.ui.icon('route')}Their journey</h3><ol class="ap-jr">${jr.events.map(e => `<li class="ap-jr-${e.kind}"><span class="ap-jr-d">${E(when(e))}</span><span class="ap-jr-i">${api.ui.icon(IC[e.kind] || 'circle')}</span><div><b>${e.url ? `<a href="${E(e.url)}" target="_blank" rel="noopener">${E(e.text)}</a>` : E(e.text)}</b>${e.detail ? `<span class="muted">${E(e.detail)}</span>` : ''}${e.late ? '<span class="muted ap-late">its history here starts after KEXP\'s first play</span>' : ''}</div></li>`).join('')}</ol>
            <p class="muted ap-src-note">Every first Stereo knows: MusicBrainz, Music Radar, Writers, KEXP's playlist, Station histories, the charts and the year-end lists.</p></section>`;
        };
        const canonHtml = () => { const C = (fa && fa.lists || []).filter(l => l.canon); if (!C.length) return ''; const by = new Map(); for (const l of C) { if (!by.has(l.title)) by.set(l.title, []); by.get(l.title).push(l); }
          return `<section><h3>${api.ui.icon('award')}On the all-time album lists</h3><ul class="ap-list">${[...by].sort((a, b) => b[1].length - a[1].length).map(([t, L]) => `<li><span class="ap-src">${L.length} list${L.length === 1 ? '' : 's'}</span><div>${E(t)}<span class="muted">${L.map(l => E(l.list) + (l.pos ? ' #' + l.pos : '')).join(' · ')}</span></div></li>`).join('')}</ul><p class="muted">From <a href="${E(C[0].url)}" target="_blank" rel="noopener">the Album List of Lists</a>, a Google Sheet by Reddit user u/PMc1579. The books number their albums without ranking them.</p></section>`; };
        const listsHtml = () => { const Y = fa && !fa.error && fa.lists ? fa.lists.filter(l => !l.canon) : []; return (!Y.length ? '' : `<section><h3>${api.ui.icon('trophy')}On year-end lists</h3><ul class="ap-list">${Y.slice(0, 12).map(l => `<li><span class="ap-src">${l.pos ? '#' + l.pos : l.year}</span><div>${E(l.title)}<span class="muted"><a href="${E(l.url)}" target="_blank" rel="noopener">${E(l.list || l.site)}</a> · ${E(l.site)} · ${l.year}</span></div></li>`).join('')}</ul>
          ${Y.length > 12 ? `<p class="muted ap-src-note">And ${Y.length - 12} more.</p>` : ''}</section>`) + canonHtml(); };
        const writersHtml = () => !fa || fa.error || !fa.writers || !fa.writers.length ? '' : `<section><h3>${api.ui.icon('notebook-pen')}Written about</h3><ul class="ap-list">${fa.writers.map(w => `<li><span class="ap-src">${E(new Date(w.at * 1000).toLocaleDateString(undefined, { month: 'short', year: 'numeric' }))}</span><div><a href="${E(w.url)}" target="_blank" rel="noopener">${E(w.title || w.feed)}</a><span class="muted">${E(w.feed || '')}${w.releases.length ? ' · ' + E(w.releases.join(', ')) : ''}</span></div></li>`).join('')}</ul><p class="muted ap-src-note">Posts from the blogs on the Writers page.</p></section>`;
        // the latest few places they're showing up, for the Overview (the full list is under Writing)
        const latestHtml = () => !other.length ? '' : `<section><h3>${api.ui.icon('radar')}Lately</h3><ul class="ap-list ap-lately">${other.slice(0, 5).map(m => `<li><span class="ap-src">${api.ui.logo(m.url || '', { size: 14 })}${E(m.feed || m.sourceName)}</span><div>${m.url ? A(m.url, E(m.title || d.name)) : E(m.title || d.name)}<span class="muted">${day(m.first)}${m.seen > 1 ? ` · seen ${m.seen} times` : ''}</span></div></li>`).join('')}</ul>
          ${other.length > 5 ? `<button class="linkish" data-aptab="writing">Everything under Writing</button>` : ''}</section>`;
        const aboutHtml = ad && ad.bio ? `<section class="ap-about"><h3>${api.ui.logo('theaudiodb.com')}About</h3>${(() => { const b = ad.bio, cut = b.length > 480 ? b.slice(0, 480).replace(/\s+\S*$/, '') : b;
          return `<p>${E(cut).replace(/\n+/g, '</p><p>')}${cut !== b ? '…' : ''}</p>${cut !== b ? `<details><summary>Read the rest</summary><p>${E(b.slice(cut.length)).replace(/\n+/g, '</p><p>')}</p></details>` : ''}`; })()}<p class="muted ap-credit">From ${A(ad.page, 'TheAudioDB')}</p></section>` : '';
        if (AP.name !== d.name) { AP.name = d.name; AP.tab = 'overview'; }   // a different artist opens on Overview
        const T = AP.tab || 'overview';
        const TABS = [['overview', 'Overview', 'route'], ['radio', 'Radio', 'radio-tower'], ['charts', 'Charts and lists', 'trending-up'], ['writing', 'Writing', 'notebook-pen'], ['releases', 'Releases', 'disc-3'], ['live', 'Live', 'mic-vocal']];
        const pane = {
          overview: `<div class="ap-cols"><div class="ap-main">${jrOk ? journeyHtml() : `<section><h3>${api.ui.logo('kexp.org')}On KEXP</h3>
            ${k ? `<p>${k.plays.toLocaleString()} play${k.plays === 1 ? '' : 's'} · first ${new Date(k.first).toLocaleDateString(undefined, { month: 'short', year: 'numeric' })} · last ${new Date(k.last).toLocaleDateString(undefined, { month: 'short', day: 'numeric' })}</p>
              <ul class="ap-list">${k.songs.slice(0, 6).map(s => `<li><span class="ap-src">${s.plays}×</span><div><a class="ar-link" href="#view-song" data-song="${E(s.song)}" data-song-artist="${E(current)}">${E(s.song)}</a><span class="muted">${E(s.album || '')}</span></div></li>`).join('')}</ul>
              ${k.djs && k.djs.length ? `<h4>Who plays them</h4><ul class="ap-list">${k.djs.slice(0, 5).map(x => `<li><span class="ap-src">${x.plays}×</span><div>${E(x.hosts)}<span class="muted">${E(x.program || '')}</span></div></li>`).join('')}</ul>` : ''}
              <button class="btn" data-ap="kexp">${api.ui.icon('list-music')}Every KEXP play</button>` : '<p class="muted">KEXP hasn\'t played them since your NAS started keeping track.</p>'}</section>`}</div><div class="ap-side">${aboutHtml}${other.length ? latestHtml() : `<section><h3>Where they're showing up</h3>
            ${other.length || d.picks.length ? `<ul class="ap-list">
              ${other.slice(0, 30).map(m => `<li><span class="ap-src">${api.ui.logo(m.url || '', { size: 14 })}${E(m.feed || m.sourceName)}</span><div>${m.url ? A(m.url, E(m.title || d.name)) : E(m.title || d.name)}<span class="muted">${E(m.sourceName)}${m.tier === 'small' ? ' · small blog' : ''} · ${day(m.first)}${m.seen > 1 ? ` · seen ${m.seen} times` : ''}</span></div></li>`).join('')}
              ${d.picks.map(p => `<li><span class="ap-src">${api.ui.logo(p.link || p.thread || '', { size: 14 })}${E((p.subs || []).slice(0, 2).join(', ') || 'Communities')}</span><div>${p.link ? A(p.link, E(p.song || 'recommended')) : E(p.song || 'recommended')}<span class="muted">Lemmy & Mastodon · ${day(p.ts)}${p.thread ? ' · ' + A(p.thread, 'discussion') : ''}</span></div></li>`).join('')}
            </ul>` : `<p class="muted">${(() => {
              const also = [d.stg && d.stg.length ? "Said the Gramophone's best-of lists" : null, k && k.plays ? `KEXP (${k.plays.toLocaleString()} plays)` : null].filter(Boolean);
              return also.length ? `No blog, chart or community has mentioned them lately. They do turn up on ${E(also.join(' and '))}, further down.` : 'No blog, chart or community has mentioned them yet.';
            })()}</p>`}</section>`}${(d.similar || []).length ? `<section class="ap-wide"><h3>${api.ui.icon('sparkles')}Sounds like</h3><ul class="ap-sim">${d.similar.map(x => `<li>${window.CadencePreview.buttons(x.name, null, 'artist', 'Sounds like ' + d.name)}<div><a class="ar-link" href="#view-artist" data-artist="${E(x.name)}"><b>${E(x.name)}</b></a><span class="muted">${E(x.why)}</span></div></li>`).join('')}</ul></section>` : ''}${(() => { const l = tdArtists(d.name, (d.similar || []).map(x => x.name)); return l.length ? `<section class="ap-wide"><h3>${api.ui.icon('users')}Fans also like</h3><ul class="ap-sim">${l.map(x => `<li>${window.CadencePreview.buttons(x.name, null, 'artist', 'Fans of ' + d.name)}<div><a class="ar-link" href="#view-artist" data-artist="${E(x.name)}"><b>${E(x.name)}</b></a>${x.teaser ? `<span class="muted">${E(x.teaser.length > 120 ? x.teaser.slice(0, 120) + '…' : x.teaser)}</span>` : ''}</div></li>`).join('')}</ul><p class="muted ap-credit">Suggestions from TasteDive</p></section>` : ''; })()}${cmpRows.length ? `<section class="ap-cmp"><h3>MusicBrainz and TheAudioDB side by side</h3><table><tr><th></th><th>${api.ui.logo('musicbrainz.org', { size: 13 })}MusicBrainz</th><th>${api.ui.logo('theaudiodb.com', { size: 13 })}TheAudioDB</th></tr>
            ${cmpRows.map(([l, a, b]) => `<tr class="${differs(a, b) ? 'diff' : ''}"><th>${E(l)}</th><td>${a ? E(a) : '<span class="muted">not listed</span>'}</td><td>${b ? E(b) : '<span class="muted">not listed</span>'}</td></tr>`).join('')}</table>
            ${cmpRows.some(([, a, b]) => differs(a, b)) ? '<p class="muted">Highlighted rows: the two disagree.</p>' : '<p class="muted">They agree wherever both have an answer.</p>'}</section>` : ''}</div></div>`,
          radio: `<div class="ap-cols2"><section><h3>${api.ui.logo('kexp.org')}On KEXP</h3>
            ${k ? `<p>${k.plays.toLocaleString()} play${k.plays === 1 ? '' : 's'} · first ${new Date(k.first).toLocaleDateString(undefined, { month: 'short', year: 'numeric' })} · last ${new Date(k.last).toLocaleDateString(undefined, { month: 'short', day: 'numeric' })}</p>
              <ul class="ap-list">${k.songs.slice(0, 6).map(s => `<li><span class="ap-src">${s.plays}×</span><div><a class="ar-link" href="#view-song" data-song="${E(s.song)}" data-song-artist="${E(current)}">${E(s.song)}</a><span class="muted">${E(s.album || '')}</span></div></li>`).join('')}</ul>
              ${k.djs && k.djs.length ? `<h4>Who plays them</h4><ul class="ap-list">${k.djs.slice(0, 5).map(x => `<li><span class="ap-src">${x.plays}×</span><div>${E(x.hosts)}<span class="muted">${E(x.program || '')}</span></div></li>`).join('')}</ul>` : ''}
              <button class="btn" data-ap="kexp">${api.ui.icon('list-music')}Every KEXP play</button>` : '<p class="muted">KEXP hasn\'t played them since your NAS started keeping track.</p>'}</section>${(() => { // the other stations (2026-12-09): every station history and the stations you keep, matched across spellings
            if (!so || so.error || !so.stations || !so.stations.length) return '';
            const mo = m => { const [y, mm] = String(m).split('-'); return new Date(Date.UTC(+y, +mm - 1, 15)).toLocaleDateString(undefined, { month: 'short', year: 'numeric', timeZone: 'UTC' }); };
            return `<section><h3>${api.ui.icon('radio-tower')}On other stations</h3>
              <ul class="ap-list">${so.stations.slice(0, 8).map(x => `<li><span class="ap-src">${x.plays.toLocaleString()}×</span><div>${E(x.name)}<span class="muted">${x.first === x.last ? mo(x.first) : `${mo(x.first)} to ${mo(x.last)}`}${x.kind === 'kept' ? ' · a station you keep' : ''}</span></div></li>`).join('')}</ul>
              ${so.songs.length ? `<h4>Their songs the stations play most</h4><ul class="ap-list">${so.songs.map(x => `<li><span class="ap-src">${x.plays}×</span><div><a class="ar-link" href="#view-song" data-song="${E(x.song)}" data-song-artist="${E(d.name)}">${E(x.song)}</a><span class="muted">${E(x.stations.join(', '))}</span></div></li>`).join('')}</ul>` : ''}
              <p class="muted ap-src-note">From Station histories and the stations you keep on Radio.</p></section>`; })()}</div>`,
          charts: `<div class="ap-cols2"><section><h3>${api.ui.icon('trending-up')}On the charts</h3>${window.CadenceCharts ? window.CadenceCharts.artistBlock(d.name) || '<p class="muted">Not on any chart Stereo keeps.</p>' : ''}${window.CadencePitchfork ? window.CadencePitchfork.artistBlock(d.name) : ''}</section>${listsHtml()}${d.stg && d.stg.length ? `<section><h3>${api.ui.logo('saidthegramophone.com')}On Said the Gramophone's best-of lists</h3><ul class="ap-list ap-stg">${d.stg.map(x => `<li><span class="ap-src">${x.year}</span><div><span>${x.kind === 'song' ? `#${x.rank} song: ` : 'Album of the year: '}${A(x.url, E(x.title))}</span></div>${window.CadencePreview.buttons(d.name, x.title, x.kind, "Said the Gramophone " + x.year)}</li>`).join('')}</ul></section>` : ''}${charts.length ? `<section><h3>On the charts Radar follows</h3>
            ${charts.length ? `<ul class="ap-list">${charts.map(m => { const run = (m.run || []).map(x => x.rank); const first = run[0], lastR = run[run.length - 1];
              return `<li><span class="ap-src">${api.ui.logo(m.url || '', { size: 14 })}${E(m.sourceName)}</span><div>${E(m.feed || '')}${m.title ? ' · ' + E(m.title) : ''}<span class="muted">now #${m.rank}${m.best && m.best !== m.rank ? `, best #${m.best}` : ''}${run.length > 1 ? ` · #${first} → #${lastR} over ${run.length} checks` : ''}</span>
                ${run.length > 1 ? spark(run) : ''}</div></li>`; }).join('')}</ul>` : ''}</section>` : ''}</div>`,
          writing: `<div class="ap-cols2">${writersHtml()}<section><h3>Where they're showing up</h3>
            ${other.length || d.picks.length ? `<ul class="ap-list">
              ${other.slice(0, 30).map(m => `<li><span class="ap-src">${api.ui.logo(m.url || '', { size: 14 })}${E(m.feed || m.sourceName)}</span><div>${m.url ? A(m.url, E(m.title || d.name)) : E(m.title || d.name)}<span class="muted">${E(m.sourceName)}${m.tier === 'small' ? ' · small blog' : ''} · ${day(m.first)}${m.seen > 1 ? ` · seen ${m.seen} times` : ''}</span></div></li>`).join('')}
              ${d.picks.map(p => `<li><span class="ap-src">${api.ui.logo(p.link || p.thread || '', { size: 14 })}${E((p.subs || []).slice(0, 2).join(', ') || 'Communities')}</span><div>${p.link ? A(p.link, E(p.song || 'recommended')) : E(p.song || 'recommended')}<span class="muted">Lemmy & Mastodon · ${day(p.ts)}${p.thread ? ' · ' + A(p.thread, 'discussion') : ''}</span></div></li>`).join('')}
            </ul>` : `<p class="muted">${(() => {
              const also = [d.stg && d.stg.length ? "Said the Gramophone's best-of lists" : null, k && k.plays ? `KEXP (${k.plays.toLocaleString()} plays)` : null].filter(Boolean);
              return also.length ? `No blog, chart or community has mentioned them lately. They do turn up on ${E(also.join(' and '))}, further down.` : 'No blog, chart or community has mentioned them yet.';
            })()}</p>`}</section></div>`,
          releases: `${!mb && d.mbPending ? `<section class="ap-wide" aria-busy="true"><h3>${api.ui.logo('musicbrainz.org')}Releases</h3><div class="ap-rel">${'<span class="ap-r"><i class="ap-cover sk"></i><i class="sk sk-l" style="width:80%"></i><i class="sk sk-l" style="width:50%"></i></span>'.repeat(6)}</div></section>` : ''}
          ${mb && mb.releases.length ? `<section class="ap-wide"><h3>${api.ui.logo('musicbrainz.org')}Releases</h3>${window.CadenceCoverFlow
            // Cover Flow, the record bin or the grid (public/plugins/coverflow.js; user, 2026-11-18)
            ? window.CadenceCoverFlow.html(mb.releases.slice(0, 40).map(r => ({ ...r, link: 'https://musicbrainz.org/release-group/' + encodeURIComponent(r.id) })), { key: 'artist:' + d.name.toLowerCase(), artist: d.name })
            : `<div class="ap-rel">${mb.releases.slice(0, 18).map(r => `<a class="ap-r" href="https://musicbrainz.org/release-group/${E(r.id)}" target="_blank" rel="noopener">
              <span class="ap-cover"><img src="${E(r.cover)}" alt="" loading="lazy" onerror="this.remove()">${api.ui.icon('disc-3')}</span><b>${E(r.title)}</b><span class="muted">${E([year(r.date), r.type].filter(Boolean).join(' · '))}</span></a>`).join('')}</div>`}
            ${window.CadenceCoverFlow ? '' : `<p class="ap-relplay">${mb.releases.slice(0, 6).map(r => `<button class="btn" data-pv data-a="${E(d.name)}" data-t="${E(r.title)}">${api.ui.icon('play')}${E(r.title)}</button>`).join('')}</p>`}</section>` : ''}${DG.artistBlock(d.name) ? `<section class="ap-wide"><h3>${api.ui.icon('circle-dot')}Your records</h3>${DG.artistBlock(d.name)}</section>` : ''}`,
          live: `<div class="ap-cols2">${extras(d) || '<p class="muted">No shows or recordings found yet.</p>'}</div>`,
        };
        // the hero (2026-12-10: "the top part could be cooler using the images in a creative way"): TheAudioDB's wide
        // fanart photo across the top, drifting slowly; the band's own logo over it (the name in big type when there's
        // none); their cut-out photo standing on the right; the page tinted with a colour from the photo. Artists
        // without fanart keep the banner and photo as before.
        // no wide photo but their own portrait (2026-12-10, Cameron Winter): the same header, the portrait blurred in black
        // and white behind and shown sharp, framed, on the right
        const thumbHero = !!(ad && !ad.fanart && ad.photo), hero = !!(ad && ad.fanart) || thumbHero;
        const heroHtml = hero ? `<section class="ap-hero${thumbHero ? ' has-cut ap-thumbhero' : ''}" style="--fan:url('${E(kept(thumbHero ? ad.photo : ad.fanart))}')"><div class="ap-hero-clip" aria-hidden="true"><i class="ap-hero-bg"></i><i class="ap-hero-tint"></i></div>
            ${thumbHero ? `<img class="ap-tphoto" src="${E(kept(ad.photo))}" alt="" onerror="this.remove()">` : ad.cutout ? `<img class="ap-cut" src="${E(kept(ad.cutout))}" alt="" onerror="this.remove()" data-cut>` : ''}
            <div class="ap-hero-txt">${ad.logo ? `<img class="ap-hlogo" src="${E(kept(ad.logo))}" alt="" onerror="var h=this.parentNode.querySelector('h2');if(h)h.classList.remove('ap-vh');this.remove()">` : ''}<h2${ad.logo ? ' class="ap-vh"' : ''}>${E(d.name)}</h2>
              ${mb && mb.disambiguation ? `<p class="ap-dis">${E(mb.disambiguation)}</p>` : ''}${facts.length ? `<p class="ap-facts">${facts.map(E).join(' · ')}</p>` : ''}
              ${tags.length ? `<div class="ap-tags">${tags.map(t => `<span>${E(t)}</span>`).join('')}</div>` : ''}</div></section>` : '';
        // nobody by this name anywhere Stereo looks (an old link, a typo): the close spellings, at the top (2026-12-10)
        const unknown = !mb && !ad && !(k && k.plays) && !d.radar && !(d.mentions || []).length;   // (shown while lookups are still going too; it goes once one finds them)
        const near = unknown ? xt('api/radar/find?deep=1&q=' + encodeURIComponent(d.name)) : null;
        const nk = s => String(s || '').toLowerCase().normalize('NFKD').replace(/[\u0300-\u036f]/g, '').replace(/^the\s+/, '').replace(/[^a-z0-9]+/g, '');
        const alts = Array.isArray(near) ? near.filter(a => nk(a.name) !== nk(d.name)).slice(0, 5) : [];
        const meant = unknown && alts.length ? `<p class="ap-meant">Stereo doesn't know anyone called “${E(d.name)}”. Did you mean ${alts.map(a => `<a href="#view-artist" data-artist="${E(a.name)}">${E(a.name)}</a>`).join(', ')}?</p>` : '';
        el.innerHTML = `<div class="ap${hero ? ' ap-hashero' : ''}">${meant}
          ${!hero && ad && ad.banner ? `<img class="ap-banner" src="${E(kept(ad.banner))}" alt="" width="1000" height="185" onerror="this.remove()">` : ''}
          <header class="ap-head">${heroHtml}${hero ? '' : art ? `<img class="ap-img" src="${E(art)}" alt="" width="150" height="150" onerror="this.replaceWith(Object.assign(document.createElement('i'),{className:'ap-img ap-noimg'}))">` : !ad && d.adbPending ? '<i class="ap-img sk"></i>' : `<i class="ap-img ap-noimg">${api.ui.icon('user')}</i>`}
            <div class="ap-hd">${hero ? '' : `${ad && ad.logo && !ad.banner ? `<span class="ap-logo"><img src="${E(kept(ad.logo))}" alt="${E(d.name)} logo" onerror="this.parentNode.remove()"></span>` : ''}<h2>${E(d.name)}</h2>${mb && mb.disambiguation ? `<p class="muted ap-dis">${E(mb.disambiguation)}</p>` : ''}
              ${facts.length ? `<p class="ap-facts">${facts.map(E).join(' · ')}</p>` : ''}
              ${tags.length ? `<div class="ap-tags">${tags.map(t => `<span>${E(t)}</span>`).join('')}</div>` : ''}`}
              ${d.called && d.called.lead > 0 ? `<p class="ap-called">${api.ui.icon('trophy')}Radar spotted them on ${E(d.called.via)}, ${d.called.milestones.map(m => `${m.days} days before ${E(m.what)}`).join(' and ')}</p>` : ''}
              ${d.sound ? `<p class="muted ap-sound" title="Read from the previews you've played">${api.ui.icon('audio-waveform')}${E(d.sound.words)} <span>(from ${d.sound.songs} preview${d.sound.songs === 1 ? '' : 's'})</span></p>` : ''}
              <div class="ap-acts">${(() => { if (!window.CadenceFollow.loaded()) window.CadenceFollow.load(); const f = window.CadenceFollow.has(d.name); return `<button class="btn${f ? '' : ' primary'}" data-follow="${E(d.name)}" aria-pressed="${f}">${api.ui.icon(f ? 'user-check' : 'user-plus')}${f ? 'Following' : 'Follow'}</button>`; })()}<button class="btn" data-pv data-a="${E(d.name)}">${api.ui.icon('play')}Play a preview</button>${(() => { const on = window.CadencePreview.want.has(d.name, null);
                return `<button class="btn" data-want data-a="${E(d.name)}" data-type="artist" data-from="artist page">${api.ui.icon(on ? 'bookmark-check' : 'bookmark-plus')}${on ? 'In Want to hear' : 'Save to Want to hear'}</button>`; })()}${(() => { const no = window.CadenceNfm.has('artist', d.name);
                return `<button class="btn ghost" data-nfm-type="artist" data-nfm-value="${E(d.name)}"${no ? ' data-nfm-off="1"' : ''} aria-pressed="${no}" title="${no ? 'Show them in Music Radar again' : 'Hide them in Music Radar, and For you learns from it'}">${api.ui.icon(no ? 'eye' : 'eye-off')}${no ? 'Not for me (undo)' : 'Not for me'}</button>`; })()}</div>
              ${(() => { const bc = links.find(l => /bandcamp\.com/.test(l.url)) || djBc; return `<div class="ap-links"><a class="btn" href="${E(bc ? bc.url : 'https://bandcamp.com/search?q=' + encodeURIComponent(d.name) + '&item_type=b')}" target="_blank" rel="noopener">${api.ui.logo('bandcamp.com', { size: 15 })}${bc ? 'Buy on Bandcamp' : 'Find on Bandcamp'}</a></div>`; })()}
              ${(() => { /* the waiting note sits at the end of the links row, not on a line of its own, so the boxes below
                 don't jump when it goes (2026-12-10) */ const wait = d.mbPending || d.adbPending ? `<span class="muted ap-wait">Looking up ${d.mbPending ? 'releases and links' : 'photos, logo and biography'}…</span>` : '';
                return allLinks.length || wait ? `<div class="ap-lk">${allLinks.map(l => `<a href="${E(l.url)}" target="_blank" rel="noopener" title="${E(l.label)}${l.dj ? ' (posted by a KEXP DJ)' : ''}">${api.ui.logo(l.url, { size: 15 }) || api.ui.icon(l.kind === 'website' ? 'globe' : 'external-link')}<span>${E(l.label)}</span></a>`).join('')}${wait}</div>` : ''; })()}
              ${d.mainstream ? `<p class="muted">Hidden from Music Radar by your mainstream filter.</p>` : ''}</div></header>
          ${tiles.length ? `<div class="ap-tiles">${tiles.map(([t, n, l, sub]) => `<button class="ap-tile" data-aptab="${t}"><b>${E(n)}</b><span>${E(l)}</span>${sub ? `<span class="muted">${E(sub)}</span>` : ''}</button>`).join('')}</div>` : ''}
          <div class="ap-tabs" role="tablist">${TABS.map(([id, l, i]) => `<button role="tab" data-aptab="${id}" aria-selected="${T === id}" class="${T === id ? 'on' : ''}">${api.ui.icon(i)}${l}</button>`).join('')}</div>
          <div class="ap-pane">${pane[T] || pane.overview}</div>
          <p class="muted ap-src-note">From Music Radar's sources, KEXP's playlist, the other stations' histories, the charts, the year-end lists, the blogs on Writers, MusicBrainz and TheAudioDB.</p></div>`;
        el.querySelectorAll('[data-aptab]').forEach(b => b.onclick = () => { AP.tab = b.dataset.aptab; api.ui.refresh(); window.scrollTo({ top: Math.min(window.scrollY, (el.querySelector('.ap-tabs') || el).offsetTop - 60) }); });
        if (hero) tintFor(kept(ad.photo || ad.fanart), c => { const a = el.querySelector('.ap'); if (a && c) a.style.setProperty('--ap-tint', c); });
        // the cut-out only when it really is one (2026-12-10: Big Thief's "cut-out" is a whole photo, which looked pasted
        // on): its edges must be mostly see-through
        const lg = el.querySelector('.ap-hlogo'); if (lg) logoDark(lg, dark => { if (dark) lg.classList.add('dark'); });
        const cut = el.querySelector('img[data-cut]'); if (cut) cutOk(cut.getAttribute('src'), ok => { if (ok) { if (ok !== cut.getAttribute('src')) cut.src = ok; cut.classList.add('ok'); const h = cut.closest('.ap-hero'); if (h) h.classList.add('has-cut'); } else { const h = cut.closest('.ap-hero'); if (h) h.classList.add('no-cut'); cut.remove(); } });
        else { const h = el.querySelector('.ap-hero:not(.ap-thumbhero)'); if (h) h.classList.add('no-cut'); }
        // a logo on a solid block (not see-through) looks like a sticker over the photo: show the name instead
        if (lg) logoSolid(lg, solid => { if (!solid) return; const h = lg.parentNode && lg.parentNode.querySelector('h2'); if (h) h.classList.remove('ap-vh'); lg.remove(); });
        const kb = el.querySelector('[data-ap="kexp"]'); if (kb) kb.onclick = () => window.CadenceKexpHistory ? window.CadenceKexpHistory.artist(d.name) : api.ui.navigate('view-kexp-history');
      } });

      // a colour from the artist's photo, for the page's tint: the average of its livelier pixels (kept per photo)
      const TINT = new Map();
      function tintFor(url, cb) {
        if (!url) return cb(null); if (TINT.has(url)) return cb(TINT.get(url));
        const img = new Image(); img.onload = () => { try {
          const c = document.createElement('canvas'); c.width = c.height = 32; const x = c.getContext('2d', { willReadFrequently: true }); x.drawImage(img, 0, 0, 32, 32);
          const d = x.getImageData(0, 0, 32, 32).data; let r = 0, g = 0, b = 0, w = 0;
          for (let i = 0; i < d.length; i += 4) { const R = d[i], G = d[i + 1], B = d[i + 2], mx = Math.max(R, G, B), mn = Math.min(R, G, B), sat = mx ? (mx - mn) / mx : 0, lum = (mx + mn) / 510;
            if (lum < .08 || lum > .92) continue; const k = .15 + sat * sat; r += R * k; g += G * k; b += B * k; w += k; }
          const v = w ? `rgb(${Math.round(r / w)}, ${Math.round(g / w)}, ${Math.round(b / w)})` : null; TINT.set(url, v); cb(v);
        } catch (e) { cb(null); } }; img.onerror = () => cb(null); img.src = url;
      }
      // is a picture cut out (see-through around its edges)? kept per picture
      const CUT = new Map();
      function cutOk(url, cb) {
        if (CUT.has(url)) return cb(CUT.get(url));
        const img = new Image(); img.onload = () => { try {
          const W = 48, c = document.createElement('canvas'); c.width = c.height = W; const x = c.getContext('2d', { willReadFrequently: true }); x.drawImage(img, 0, 0, W, W);
          const d = x.getImageData(0, 0, W, W).data, clear = (px, py) => d[(py * W + px) * 4 + 3] < 40;
          // the top, and each side down to its last quarter (where a cut-out may stand on the edge), each almost all
          // see-through (2026-12-10: Big Thief's keeps a grey slab of floor and wall out to its right edge)
          const share = pts => pts.filter(([px, py]) => clear(px, py)).length / pts.length, H = Math.floor(W * 0.75), R = [...Array(W).keys()], D = [...Array(H).keys()];
          const ok = share(R.map(i => [i, 0])) > 0.9 && share(D.map(i => [0, i])) > 0.9 && share(D.map(i => [W - 1, i])) > 0.9;
          // many cut-outs keep a faint dark haze where they should be see-through (2026-12-10: a dark box behind The Cure
          // and Nirvana): wipe the nearly see-through pixels so only the people show
          let out = ok ? url : '';
          if (ok) try { const f = document.createElement('canvas'); f.width = img.naturalWidth; f.height = img.naturalHeight; const g = f.getContext('2d', { willReadFrequently: true }); g.drawImage(img, 0, 0);
            const id = g.getImageData(0, 0, f.width, f.height), p = id.data; for (let i = 3; i < p.length; i += 4) if (p[i] < 48) p[i] = 0; g.putImageData(id, 0, 0); out = f.toDataURL('image/png'); } catch (e) { out = url; }
          CUT.set(url, out); cb(out);
        } catch (e) { cb(false); } }; img.onerror = () => cb(false); img.src = url;
      }
      // does a logo sit on a solid block? (all four corners opaque)
      function logoSolid(img, cb) {
        const go = () => { try { const W = 32, c = document.createElement('canvas'); c.width = c.height = W; const x = c.getContext('2d', { willReadFrequently: true }); x.drawImage(img, 0, 0, W, W);
          const d = x.getImageData(0, 0, W, W).data, a = (px, py) => d[(py * W + px) * 4 + 3]; cb([[0, 0], [W - 1, 0], [0, W - 1], [W - 1, W - 1]].every(([px, py]) => a(px, py) > 230)); } catch (e) { cb(false); } };
        if (img.complete && img.naturalWidth) go(); else img.addEventListener('load', go, { once: true });
      }
      // is a logo dark (it would vanish on the dark backdrop)? the brightness of its visible pixels
      function logoDark(img, cb) {
        const go = () => { try { const W = 48, c = document.createElement('canvas'); c.width = c.height = W; const x = c.getContext('2d', { willReadFrequently: true }); x.drawImage(img, 0, 0, W, W);
          const d = x.getImageData(0, 0, W, W).data; let l = 0, n = 0; for (let i = 0; i < d.length; i += 4) if (d[i + 3] > 120) { l += (0.2126 * d[i] + 0.7152 * d[i + 1] + 0.0722 * d[i + 2]) / 255; n++; }
          cb(n ? l / n < 0.45 : false); } catch (e) { cb(false); } };
        if (img.complete && img.naturalWidth) go(); else img.addEventListener('load', go, { once: true });
      }
      // a tiny rank line (lower rank = higher on the chart = higher on the line)
      function spark(ranks) {
        const w = 120, h = 24, max = Math.max(...ranks), min = Math.min(...ranks), span = Math.max(1, max - min);
        const pts = ranks.map((r, i) => `${(i / Math.max(1, ranks.length - 1) * w).toFixed(1)},${(2 + (r - min) / span * (h - 4)).toFixed(1)}`).join(' ');
        return `<svg class="ap-spark" viewBox="0 0 ${w} ${h}" width="${w}" height="${h}" aria-hidden="true"><polyline points="${pts}" fill="none" stroke="currentColor" stroke-width="1.5"/></svg>`;
      }

      const css = document.createElement('style');
      css.textContent = `.ap{max-width:1100px} .ap-head{display:flex;gap:22px;align-items:flex-start;margin-bottom:16px}
        .ap-hd{min-width:0;flex:1}.ap-dis{margin:0 0 2px}
        .ap-acts{display:flex;flex-wrap:wrap;gap:6px;margin-top:12px}.ap-acts+.ap-links{margin-top:6px}
        .ap-lk{display:flex;flex-wrap:wrap;gap:4px 14px;margin-top:10px;font-size:12.5px}.ap-lk a{display:inline-flex;align-items:center;gap:5px;color:var(--muted);text-decoration:none}.ap-lk a:hover{color:var(--text)}.ap-lk svg{width:14px;height:14px} .ap-lk .ap-wait{font-style:italic;opacity:.8}
        .ap-tiles{display:grid;grid-template-columns:repeat(auto-fit,minmax(150px,1fr));gap:8px;margin:4px 0 18px}
        .ap-tile{display:flex;flex-direction:column;align-items:flex-start;gap:1px;padding:10px 12px;border:1px solid var(--line);border-radius:var(--r,10px);background:var(--panel);text-align:left;font:inherit;color:var(--text);cursor:pointer}
        .ap-tile:hover{border-color:var(--accent)}.ap-tile b{font-size:22px;font-weight:650;font-variant-numeric:tabular-nums;line-height:1.15}.ap-tile span{font-size:12.5px}.ap-tile .muted{font-size:11.5px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;max-width:100%}
        .ap-tabs{display:flex;gap:2px;flex-wrap:wrap;border-bottom:1px solid var(--line);margin:0 0 16px;position:sticky;top:0;background:var(--bg);z-index:2}
        .ap-tabs button{display:inline-flex;gap:6px;align-items:center;background:none;border:0;border-bottom:2px solid transparent;margin-bottom:-1px;padding:9px 12px;font:inherit;font-size:13.5px;color:var(--muted);cursor:pointer}
        .ap-tabs button.on{color:var(--text);border-bottom-color:var(--accent)}.ap-tabs button:hover{color:var(--text)}.ap-tabs svg{width:15px;height:15px}
        .ap-cols{display:grid;grid-template-columns:minmax(0,1.5fr) minmax(0,1fr);gap:28px}.ap-cols2{display:grid;grid-template-columns:repeat(auto-fit,minmax(340px,1fr));gap:28px;align-items:start}
        .ap-main,.ap-side{display:flex;flex-direction:column;gap:22px;min-width:0}.ap-pane section{min-width:0}.ap-pane>section+section{margin-top:22px}
        .ap-about p{font-size:13.5px;line-height:1.55;margin:0 0 8px}.ap-lately li{grid-template-columns:120px 1fr}.ap-late{font-style:italic}
        .ap h3 svg,.ap h3 img{width:16px;height:16px;vertical-align:-3px;margin-right:6px;color:var(--muted)}
        @media (max-width:820px){.ap-cols{grid-template-columns:1fr}.ap-head{flex-direction:column}.ap-tiles{grid-template-columns:repeat(2,1fr)}}
        .ap-img{width:120px;height:120px;border-radius:var(--r-l);object-fit:cover;flex:none;background:var(--accent-soft)} .ap-noimg{display:grid;place-items:center;color:var(--accent)} .ap-noimg svg{width:40px;height:40px}
        .ap-head h2{margin:0 0 4px;font-size:26px} .ap-facts{margin:4px 0;color:var(--muted)}
        .ap-tags{display:flex;flex-wrap:wrap;gap:4px;margin:6px 0} .ap-tags span{font-size:12px;border:1px solid var(--line);border-radius:999px;padding:1px 8px}
        .ap-links{display:flex;flex-wrap:wrap;gap:6px;margin-top:8px} .ap-listen{align-items:center} .dg-chip{display:inline-block;margin-left:6px;padding:0 7px;border-radius:999px;font-size:11px;line-height:18px;background:var(--accent-soft);color:var(--text);vertical-align:1px;white-space:nowrap}.dg-chip.own{background:color-mix(in srgb,var(--ok,#3a9a5b) 18%,transparent)}
    .dg-ap{display:flex;flex-wrap:wrap;gap:16px;margin:12px 0}.dg-ap h4,.dg-card h4{margin:0 0 6px;font-size:13px;color:var(--muted);font-weight:600}
    .dg-recs{display:flex;flex-wrap:wrap;gap:8px}.dg-rec{display:flex;align-items:center;gap:8px;max-width:260px;padding:4px 8px 4px 4px;border:1px solid var(--line);border-radius:10px;color:inherit;text-decoration:none}
    .dg-rec:hover{border-color:var(--accent)}.dg-rec img,.dg-noimg{width:40px;height:40px;border-radius:6px;object-fit:cover;flex:none;background:var(--hover)}.dg-rec>span{display:flex;flex-direction:column;min-width:0}
    .dg-rec b{font-size:13px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}.dg-rec .muted{font-size:12px}.dg-shelf{display:flex;flex-direction:column;gap:4px;margin:8px 0 12px}.dg-wb{margin-left:auto}
    .ap-sound{display:flex;align-items:center;gap:6px;margin:6px 0 0;font-size:13px} .ap-sound svg{width:14px;height:14px} .ap-listen>.muted{font-size:13px} .ap-links .btn{display:inline-flex;gap:6px;align-items:center;font-size:13px} .ap-links svg{width:14px;height:14px}
        .ap-grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(320px,1fr));gap:20px} .ap-wide{grid-column:1/-1} .ap-rv{display:grid;grid-template-columns:repeat(auto-fit,minmax(300px,1fr));gap:16px} .ap-rv article p{font-size:13px;line-height:1.5;white-space:pre-line;margin:4px 0} .ap h3{margin:0 0 8px;font-size:15px} .ap h4{margin:12px 0 6px;font-size:13px}
        .ap-rel{display:grid;grid-template-columns:repeat(auto-fill,minmax(120px,1fr));gap:12px} .ap-r{display:flex;flex-direction:column;gap:2px;color:inherit;text-decoration:none;font-size:13px}
        .ap-cover{position:relative;aspect-ratio:1;border-radius:var(--r-m);background:var(--accent-soft);display:grid;place-items:center;overflow:hidden;color:var(--accent)} .ap-cover img{position:absolute;inset:0;width:100%;height:100%;object-fit:cover}
        .ap-list{list-style:none;margin:0;padding:0;display:flex;flex-direction:column;gap:8px} .ap-list li{display:grid;grid-template-columns:110px 1fr;gap:10px;font-size:13px}
        .ap-jr{list-style:none;margin:0;padding:0;display:flex;flex-direction:column;gap:0;position:relative}.ap-jr li{display:grid;grid-template-columns:96px 22px 1fr;gap:10px;align-items:start;font-size:13px;padding:5px 0;position:relative}
        .ap-jr li:not(:last-child) .ap-jr-i:after{content:"";position:absolute;left:10px;top:24px;bottom:-6px;width:1px;background:var(--line)}.ap-jr-i{position:relative;width:22px;height:22px;border-radius:50%;display:grid;place-items:center;background:var(--hover);color:var(--muted)}.ap-jr-i svg{width:12px;height:12px}
        .ap-jr-d{color:var(--muted);font-variant-numeric:tabular-nums;text-align:right;padding-top:2px}.ap-jr li>div{display:flex;flex-direction:column;min-width:0}.ap-jr li>div b{font-weight:550}.ap-jr-kexp .ap-jr-i{color:var(--accent)}
        .ap-list li>div{display:flex;flex-direction:column;gap:1px;min-width:0} .ap-list .muted{font-size:12px}
        .ap .cx-logo,.sh .cx-logo,.sg .cx-logo{vertical-align:-2px} .ap-src .cx-logo{margin-right:5px} .ap-links .btn .cx-logo{margin:0}
        .yr-head{display:flex;align-items:center;gap:12px} .yr-head h2{margin:0} .yr-head .inp{width:auto}
        .yr-tiles{display:grid;grid-template-columns:repeat(auto-fill,minmax(150px,1fr));gap:10px;margin:14px 0 18px} .yr-tiles>div{border:1px solid var(--line);border-radius:var(--r-l);padding:12px 14px;background:var(--panel)} .yr-tiles b{display:block;font-size:22px} .yr-tiles span{color:var(--muted);font-size:13px}
        .yr-grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(320px,1fr));gap:22px} .yr h3{font-size:15px;margin:14px 0 6px} .yr h3 svg{width:15px;height:15px;vertical-align:-2px;margin-right:6px;color:var(--muted)}
        .yr-l{list-style:none;padding:0;margin:0;display:flex;flex-direction:column;gap:8px} .yr-l li{display:flex;align-items:center;gap:8px} .yr-l li>div{display:flex;flex-direction:column;min-width:0} .yr-l .muted{font-size:12px}
        .yr-m{display:grid;grid-template-columns:repeat(12,1fr);gap:4px;height:120px;align-items:end} .yr-m>div{display:flex;flex-direction:column;justify-content:flex-end;height:100%;gap:4px} .yr-m i{display:block;background:var(--accent);border-radius:3px 3px 0 0;min-height:2px;opacity:.75} .yr-m span{font-size:10px;color:var(--muted);text-align:center}
        .yr-s{list-style:none;padding:0;margin:0} .yr-s li{display:flex;justify-content:space-between;gap:10px;padding:4px 0;border-bottom:1px solid var(--line);font-size:13px}
        .mx-head{display:flex;justify-content:space-between;align-items:flex-start;gap:12px;flex-wrap:wrap} .mx-head h2{margin:0} .mx-act{display:flex;gap:8px;flex-wrap:wrap;align-items:center} .mx-act .inp{width:auto}
        .mx-l{list-style:none;padding:0;margin:6px 0 16px;display:flex;flex-direction:column;gap:8px} .mx-l li{display:flex;align-items:center;gap:10px;font-size:14px}
        .mx-t{flex:1;min-width:0;display:flex;flex-direction:column} .mx-t .muted{font-size:12px} .mx-bc{font-size:12px;color:var(--muted);white-space:nowrap} .mx h3{margin:14px 0 4px;font-size:15px}
        .ap-sim{list-style:none;padding:0;margin:0;display:grid;grid-template-columns:repeat(auto-fill,minmax(230px,1fr));gap:8px 16px} .ap-sim li{display:flex;align-items:center;gap:8px;min-width:0} .ap-sim li>div{display:flex;flex-direction:column;min-width:0} .ap-sim .muted{font-size:12px} .ap-wide h3 svg{width:16px;height:16px;vertical-align:-2px;margin-right:6px;color:var(--muted)}
        .ap-called{display:flex;align-items:center;gap:6px;font-size:13px;color:var(--accent);margin:2px 0 6px} .ap-called svg{width:14px;height:14px;flex:none}
        .ap-hashero .ap-head{flex-direction:column;align-items:stretch;gap:14px}
        .ap-hero{position:relative;isolation:isolate;min-height:clamp(260px,32vw,380px);display:flex;align-items:flex-end;margin:0 0 2px}
        .ap-hero-clip{position:absolute;inset:0;overflow:hidden;border-radius:var(--r-l);z-index:-1;background:#0c0c0f}
        /* the photo as a backdrop (2026-12-10: "looks thrown together", then The Shins in full colour looked right): the photo
           in its own colours, a touch darker, shaded on the left where the logo and words sit, a breath of the artist's colour;
           no movement */
        .ap-hero-bg{position:absolute;inset:0;background:var(--fan) center 30%/cover;filter:brightness(.86) saturate(.95)}
        .ap-hero-tint{position:absolute;inset:0;background:var(--ap-tint,transparent);mix-blend-mode:soft-light;opacity:.35}
        .ap-hero-clip::after{content:'';position:absolute;inset:0;background:linear-gradient(90deg,rgba(6,6,9,.78) 0%,rgba(6,6,9,.5) 34%,rgba(6,6,9,.08) 68%,transparent 100%),linear-gradient(to top,rgba(6,6,9,.72),transparent 50%)}
        .ap-cut{position:absolute;right:3%;bottom:0;height:96%;max-width:46%;object-fit:contain;object-position:bottom right;z-index:0;pointer-events:none;opacity:0;transition:opacity .4s ease;
          -webkit-mask-image:linear-gradient(to top,transparent 0,#000 24%);mask-image:linear-gradient(to top,transparent 0,#000 24%)}
        /* with the band cut out in front, the photo behind turns to colour and atmosphere: blurred and darker (2026-12-10:
           Big Thief's fanart is a collage with a grey panel that the cut-out landed on, like a pasted box) */
        /* 2026-12-10 later: "the blur is a little much... maybe slight blur black and white": a light blur, in black and white */
        .ap-hero.has-cut .ap-hero-bg{inset:-16px;filter:blur(5px) grayscale(1) brightness(.5) contrast(1.05)} .ap-hero.has-cut .ap-hero-tint{opacity:.3}
        /* no cut-out: the logo moves up into the top-left corner, smaller, off the faces (2026-12-10, Big Thief's logo sat
           across a face); hidden while the cut-out check runs so it doesn't jump */
        .ap-hero.no-cut .ap-hero-txt{position:static} .ap-hero.no-cut .ap-hlogo{position:absolute;z-index:1;top:24px;left:30px;max-height:72px;max-width:min(300px,38%);object-position:left top;margin:0}
        .ap-hero:has(.ap-cut:not(.ok)) .ap-hlogo{opacity:0} .ap-hlogo{transition:opacity .3s ease}
        .ap-tphoto{position:absolute;right:5%;top:50%;transform:translateY(-50%);height:78%;aspect-ratio:1;object-fit:cover;border-radius:var(--r-l);z-index:0;box-shadow:0 10px 40px rgba(0,0,0,.45)}
        .ap-thumbhero .ap-hero-bg{background-position:center}
        .ap-cut.ok{opacity:1} .ap-hlogo.dark{filter:drop-shadow(0 0 1px rgba(255,255,255,.85)) drop-shadow(0 0 10px rgba(255,255,255,.45)) drop-shadow(0 0 26px rgba(255,255,255,.2))} @media (prefers-reduced-motion:reduce){.ap-cut{transition:none}}
        .ap-hero-txt{position:relative;z-index:1;padding:26px 30px 28px;max-width:min(620px,62%);color:#fff}
        .ap-hlogo{display:block;max-height:104px;max-width:min(420px,100%);object-fit:contain;object-position:left bottom;margin:0 0 14px;filter:drop-shadow(0 1px 2px rgba(0,0,0,.8)) drop-shadow(0 0 18px rgba(0,0,0,.6))}
        .ap-hero h2{font-size:clamp(32px,5.2vw,56px);line-height:.98;letter-spacing:-.01em;margin:0 0 10px;color:#fff;text-shadow:0 2px 18px rgba(0,0,0,.5)}
        .ap-vh{position:absolute!important;width:1px;height:1px;overflow:hidden;clip:rect(0 0 0 0);white-space:nowrap}
        .ap-hero .ap-dis{margin:0 0 4px;font-size:15px;color:rgba(255,255,255,.92)} .ap-hero .ap-facts{color:rgba(255,255,255,.72);margin:0 0 12px}
        .ap-hero .ap-tags span{background:rgba(255,255,255,.08);border-color:rgba(255,255,255,.18);color:rgba(255,255,255,.9)}
        .ap-hashero .ap-tile{border-color:color-mix(in srgb,var(--ap-tint,var(--line)) 40%,var(--line));background:linear-gradient(160deg,color-mix(in srgb,var(--ap-tint,transparent) 12%,transparent),transparent 70%)}
        .ap-hashero .ap-tabs button.on{border-color:color-mix(in srgb,var(--ap-tint,var(--accent)) 70%,var(--accent))}
        @media (max-width:700px){.ap-cut,.ap-tphoto{display:none} .ap-hero-txt{max-width:100%;padding:18px} .ap-hero.no-cut .ap-hlogo{top:16px;left:18px;max-height:56px}}
        .ap-banner{display:block;width:100%;height:auto;aspect-ratio:1000/185;max-height:200px;object-fit:cover;border-radius:var(--r-l);margin:0 0 14px}
        /* placeholders while parts are still on their way (user, 2026-11-16: parts coming in were jarring) */
        .sk{display:block;background:linear-gradient(90deg,var(--hover) 0%,color-mix(in srgb,var(--line) 70%,var(--hover)) 50%,var(--hover) 100%);background-size:200% 100%;animation:ap-sk 1.6s ease-in-out infinite;border-radius:var(--r-s)}
        .sk-l{height:11px;margin:9px 0} .sk-b{height:30px;width:280px;max-width:100%;margin-top:14px;border-radius:var(--r-m)} .ap-skh{flex:1;min-width:0} .ap-skh h2{margin:0 0 4px}
        i.ap-banner.sk{height:auto} .ap-r .sk.ap-cover{border-radius:var(--r-m)}
        @keyframes ap-sk{from{background-position:100% 0}to{background-position:-100% 0}} @media (prefers-reduced-motion:reduce){.sk{animation:none}}
        .ap-head.ap-fan{position:relative;isolation:isolate;padding:14px;border-radius:var(--r-l);overflow:hidden} .ap-head.ap-fan::before{content:'';position:absolute;inset:0;z-index:-1;background:var(--fan) center/cover;opacity:.16}
        .ap-logo{display:inline-block;background:#18181c;border-radius:var(--r-m);padding:6px 10px;margin-bottom:6px} .ap-logo img{display:block;max-height:46px;max-width:240px;object-fit:contain}
        .ap-about p{margin:0 0 8px;font-size:14px;line-height:1.55;max-width:75ch} .ap-about details summary{cursor:pointer;color:var(--muted);font-size:13px;margin-bottom:6px} .ap-credit{font-size:12px}
        .ap-cmp table{width:100%;border-collapse:collapse;font-size:13px} .ap-cmp th,.ap-cmp td{text-align:left;padding:5px 8px;border-bottom:1px solid var(--line);vertical-align:top} .ap-cmp tr>th:first-child{color:var(--muted);font-weight:500;width:70px}
        .ap-cmp tr.diff td{background:color-mix(in srgb,var(--warn,#d4a72c) 14%,transparent)} .ap-cmp p{font-size:12px;margin:6px 0 0}
        .ap-list.ap-stg li{grid-template-columns:48px 1fr auto;align-items:center} .ap-list.ap-stg li>div{display:block} .ap-src{color:var(--muted);font-size:12px;overflow:hidden;text-overflow:ellipsis}
        .ap-spark{color:var(--accent);margin-top:2px} .ap-relplay{display:flex;flex-wrap:wrap;gap:6px;margin-top:10px} .ap-relplay .btn{display:inline-flex;gap:4px;align-items:center;font-size:12px;padding:3px 8px}
        .pv-btns{display:inline-flex;gap:2px;vertical-align:middle} .pv-b{background:none;border:0;padding:3px;border-radius:var(--r-s);cursor:pointer;color:var(--muted);display:inline-flex}
        .pv-b:hover{background:var(--accent-soft);color:var(--accent)} .pv-b.on{color:var(--accent)} .pv-b svg{width:16px;height:16px} .pv-busy{opacity:.4}
        .sh-vp{margin-top:12px;display:flex;flex-direction:column;gap:6px}.sh-vpl{list-style:none;margin:0;padding:0;display:flex;flex-direction:column;gap:6px}.sh-vpl li{display:flex;gap:10px;align-items:center;justify-content:space-between}.sh-vpadd{display:flex;gap:6px;flex-wrap:wrap}.sh-vpadd .inp{flex:1;min-width:160px}
        .sh-bar{display:flex;flex-wrap:wrap;gap:10px;align-items:center;margin:2px 0 14px}.sh-bar .inp{width:auto;display:inline-block;margin-left:4px}
        .sh-l{list-style:none;padding:0;margin:8px 0 16px;display:flex;flex-direction:column;gap:10px}.sh-l li{display:flex;gap:12px;align-items:flex-start;font-size:14px}
        .sh-l li>div{flex:1;min-width:0;display:flex;flex-direction:column}.sh-l .muted{font-size:12px}.sh-d{min-width:9em;color:var(--muted);font-size:13px}
        .sh-why{font-size:12px;color:var(--accent)} .sh-heard{font-size:12px;color:var(--muted);display:flex;gap:5px;align-items:flex-start} .sh-heard svg{width:13px;height:13px;flex:none;margin-top:2px}.sh-more>summary,.sh-set>summary{cursor:pointer;color:var(--muted);margin:8px 0}
        .sh-set ul{list-style:none;padding:0;display:flex;flex-direction:column;gap:8px;font-size:14px}.sh-set li{display:flex;gap:8px;align-items:flex-start}.sh-set li svg{width:15px;height:15px;flex:none;margin-top:2px}
        .fw-head{display:flex;align-items:baseline;justify-content:space-between;gap:12px}.fw-l{list-style:none;padding:0;margin:6px 0 18px;display:flex;flex-direction:column;gap:12px}
        .fw-n{display:flex;align-items:baseline;gap:10px}.fw-x{font-size:12px;color:var(--muted)!important}.fw-l>li>.muted{font-size:12px}
        .fw-news{list-style:none;padding:0 0 0 2px;margin:4px 0 0;display:flex;flex-direction:column;gap:3px;font-size:13px}.fw-news li::before{content:'';display:inline-block;width:5px;height:5px;border-radius:50%;background:var(--accent);margin:0 8px 2px 0}
        .ar-find{display:flex;gap:8px;max-width:520px;margin:4px 0 18px}.ar-find .inp{flex:1}
        .ars{display:flex;flex-wrap:wrap;gap:6px;margin:6px 0 16px}.ar-chip{border:1px solid var(--line);background:var(--panel);border-radius:999px;padding:4px 12px;font-size:13px;color:var(--text);text-decoration:none}.ar-chip:hover{border-color:var(--accent);color:var(--accent)}
        .sg{max-width:820px} .sg-tabs{display:flex;flex-wrap:wrap;gap:6px;margin:10px 0 14px} .sg-c{border:1px solid var(--line);background:var(--panel);color:var(--muted);border-radius:999px;padding:3px 10px;font-size:13px;cursor:pointer} .sg-c.on{border-color:var(--accent);color:var(--accent);background:var(--accent-soft)} .sg-l{list-style:none;padding:0;margin:6px 0 18px;display:flex;flex-direction:column;gap:6px}
        .sg-l li{display:flex;gap:10px;align-items:flex-start;font-size:14px} .sg-l li>div{flex:1;min-width:0;display:flex;flex-direction:column} .sg-l .muted{font-size:12px}
        .sg-n{min-width:2.2em;text-align:right;color:var(--muted);font-variant-numeric:tabular-nums} .sg-songs li>div{flex-direction:row;flex-wrap:wrap;gap:0 4px}
        .sg-err{font-size:13px;color:var(--muted);margin:6px 0} .linkish{background:none;border:0;padding:0;color:var(--accent);cursor:pointer;font:inherit;display:inline-flex;gap:3px;align-items:center} .linkish svg{width:13px;height:13px}
        .wh{max-width:760px} .wh-l{list-style:none;padding:0;margin:14px 0 0;display:flex;flex-direction:column;gap:8px} .wh-l li{display:flex;gap:10px;align-items:flex-start;font-size:14px}
        .wh-l li>div{display:flex;flex-direction:column} .wh-l .muted{font-size:12px} .wh .btn.primary{display:inline-flex;gap:6px;align-items:center} .ap-src-note{font-size:12px;margin-top:20px} .ap a{color:inherit}
        [data-artist]{cursor:pointer} .ar-link{color:inherit;text-decoration:none;font:inherit;background:none;border:0;padding:0} .ar-link:hover{text-decoration:underline}
        @media (max-width:640px){.ap-head{flex-direction:column} .ap-list li{grid-template-columns:80px 1fr}}`;
      document.head.appendChild(css);
      return () => { window.removeEventListener('cadence-artist', onOpen); window.removeEventListener('cadence-want', onWant); window.removeEventListener('cadence-follow', onWant); clearTimeout(fwT1); clearInterval(fwT2); clearTimeout(msT1); clearInterval(msT2); css.remove(); };
    },
  });
})();
