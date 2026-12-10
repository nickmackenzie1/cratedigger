/* Your records (user, 2026-11-30: "all of them, build, push"): your Discogs collection and wantlist as a page of
   their own, joined to the KEXP history and the music folder (the NAS side is server/services/records.js).
   Tabs: Shelf (Pull a record, crates, value), On the radio (KEXP and your shelf), Wantlist (top prices and the
   listening booth), Collector (label runs, first pressings, rare pulls, your year) and Record store (look it up and
   add it with what you paid and where). Calm on purpose: no counts in red, no countdowns, plain words. */
(() => {
  const E = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const BASE = 'api/radar/records';
  const get = async u => { const r = await fetch(BASE + u); const j = await r.json().catch(() => ({})); if (!r.ok) throw new Error(j.error || 'HTTP ' + r.status); return j; };
  const post = async (u, b) => { const r = await fetch(BASE + u, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(b || {}) }); const j = await r.json().catch(() => ({})); if (!r.ok) throw new Error(j.error || 'HTTP ' + r.status); return j; };
  const money = (n, c) => { if (n == null || !Number.isFinite(+n)) return ''; try { return new Intl.NumberFormat('en-CA', { style: 'currency', currency: c || 'CAD', maximumFractionDigits: +n >= 100 ? 0 : 2 }).format(+n); } catch (e) { return '$' + (+n).toFixed(2); } };
  const when = t => { if (!t) return ''; const d = new Date(typeof t === 'number' && t < 1e12 ? t * 1000 : t); return isNaN(d) ? '' : d.toLocaleDateString('en-CA', { year: 'numeric', month: 'short', day: 'numeric' }); };
  const yr = t => { if (!t) return null; const d = new Date(typeof t === 'number' && t < 1e12 ? t * 1000 : t); return isNaN(d) ? null : d.getFullYear(); };
  const dg = rid => `https://www.discogs.com/release/${+rid}`;
  const pl = (n, w) => `${(+n || 0).toLocaleString()} ${w}${+n === 1 ? '' : 's'}`;

  Cadence.registerPlugin({
    id: 'records', name: 'Your records', version: '1.0.0', category: 'Media', color: '#7c5cbf',
    icon: '<circle cx="12" cy="12" r="10"/><circle cx="12" cy="12" r="3"/><path d="M12 2a10 10 0 0 1 10 10"/>',
    tagline: 'Your Discogs collection and wantlist, with KEXP, prices and the record store.',
    description: 'Pull a record from your shelf, sort it into crates and rate it; see which of your records KEXP played and what it played that you don\'t own; set a top price for wants; complete a label\'s run; and look records up at the store. Needs a Discogs token (Settings → Connections).',
    setup(api) {
      const ic = n => api.ui.icon(n);
      const S = { tab: api.storage.get('rcTab') || 'shelf', ov: null, c: {}, busy: {}, folder: +api.storage.get('rcFolder') || 0, q: '', pull: null, era: 'all', year: null, store: null, storeQ: '', sticker: '', open: null, booth: null, prices: {}, flipped: new Set() };
      // a cached GET: shows the last answer, fetches again when it's older than a few minutes
      const load = (k, u, maxAge = 5 * 60e3) => {
        const c = S.c[k]; if (c && (Date.now() - c.at < maxAge || S.busy[k])) return c.v;
        if (!S.busy[k]) { S.busy[k] = true; get(u).then(v => { S.c[k] = { v, at: Date.now() }; }, e => { S.c[k] = { v: { error: e.message }, at: Date.now() }; }).finally(() => { S.busy[k] = false; api.ui.refresh(); }); }
        return c ? c.v : null;
      };
      const drop = (...ks) => { for (const k of ks) for (const key of Object.keys(S.c)) if (key === k || key.startsWith(k + ':')) delete S.c[key]; };
      const toast = m => api.ui.toast(m);
      const chips = (name, cur, opts) => `<div class="kx-chips" role="tablist">${opts.map(([v, l]) => `<button class="kx-chip${String(cur) === String(v) ? ' on' : ''}" data-r="${name}" data-v="${E(v)}" role="tab" aria-selected="${String(cur) === String(v)}">${l}</button>`).join('')}</div>`;
      const cover = (r, cls = '') => r && (r.thumb || r.cover) ? `<img class="rc-cv ${cls}" src="${E(r.thumb || r.cover)}" alt="" loading="lazy" referrerpolicy="no-referrer" onerror="this.replaceWith(Object.assign(document.createElement('span'),{className:'rc-cv rc-nocv ${cls}'}))">` : `<span class="rc-cv rc-nocv ${cls}"></span>`;
      const name = r => `<b>${E(r.title)}</b><span class="muted"> · <a href="#" data-r="artist" data-a="${E(String(r.artist).split(/,\s*/)[0])}">${E(r.artist)}</a></span>`;
      const wantBtn = (a, t) => {
        const D = window.CadenceDiscogs; if (D && D.wants && D.wants(a, t)) return `<span class="dg-chip">On your wantlist</span>`;
        if (D && D.owns && D.owns(a, t)) return `<span class="dg-chip own">In your records</span>`;
        return `<button class="btn sm" data-r="want" data-a="${E(a)}" data-t="${E(t)}">${ic('bookmark-plus')} Want</button>`;
      };
      const priceBtn = (a, t) => { const k = a + '|' + t, p = S.prices[k];
        if (!p) return `<button class="btn sm ghost" data-r="price" data-a="${E(a)}" data-t="${E(t)}">${ic('tag')} Price</button>`;
        if (p === 'busy') return `<span class="muted rc-small">Asking Discogs…</span>`;
        if (p.none || p.error) return `<span class="muted rc-small">No vinyl found on Discogs</span>`;
        return `<a class="rc-small" href="${dg(p.rid)}" target="_blank" rel="noopener">${p.lowest != null ? 'From ' + money(p.lowest, p.curr) + ` · ${p.forSale} for sale` : 'None for sale right now'}</a>`; };

      // ---- Shelf ----
      const chart = h => {
        const pts = (h || []).filter(x => x.med != null); if (pts.length < 2) return '';
        const W = 560, H = 120, P = 6, lo = Math.min(...pts.map(p => p.min ?? p.med)), hi = Math.max(...pts.map(p => p.max ?? p.med)), sx = i => P + i * (W - 2 * P) / (pts.length - 1), sy = v => H - P - (v - lo) / Math.max(1, hi - lo) * (H - 2 * P);
        const band = pts.map((p, i) => `${sx(i)},${sy(p.max ?? p.med)}`).join(' ') + ' ' + pts.map((p, i) => `${sx(i)},${sy(p.min ?? p.med)}`).reverse().join(' ');
        return `<svg class="rc-chart" viewBox="0 0 ${W} ${H}" preserveAspectRatio="none" role="img" aria-label="Your collection's value over time"><polygon points="${band}" class="rc-band"/><polyline points="${pts.map((p, i) => `${sx(i)},${sy(p.med)}`).join(' ')}" class="rc-line"/></svg>
          <div class="rc-axis muted"><span>${E(when(pts[0].day))}</span><span>${E(when(pts[pts.length - 1].day))}</span></div>`;
      };
      const stars = r => `<span class="rc-stars" role="group" aria-label="Your rating">${[1, 2, 3, 4, 5].map(n => `<button class="rc-star${(r.rating || 0) >= n ? ' on' : ''}" data-r="rate" data-iid="${+r.iid}" data-rid="${+r.rid}" data-n="${(r.rating || 0) === n ? 0 : n}" aria-label="${n} of 5" title="${n} of 5">${ic('star')}</button>`).join('')}</span>`;
      const crateSel = (r, folders) => `<label class="rc-small muted">Crate <select data-r="move" data-iid="${+r.iid}" data-rid="${+r.rid}">${folders.filter(f => f.id !== 0).map(f => `<option value="${f.id}" ${f.id === r.folder ? 'selected' : ''}>${E(f.name)}</option>`).join('')}</select></label>`;
      const pullHtml = ov => {
        const p = S.pull;
        if (!p) return `<div class="rc-pull rc-card"><div><h3>Pull a record</h3><p class="muted">One from your shelf you haven't played in a while${S.folder ? ', from this crate' : ''}. Its songs play from your music folder where you have them.</p></div><button class="btn" data-r="pull">${ic('disc-3')} Pull a record</button></div>`;
        if (p === 'busy') return `<div class="rc-pull rc-card"><p class="muted">Pulling one…</p></div>`;
        if (p.none) return `<div class="rc-pull rc-card"><p class="muted">Nothing on this shelf yet.</p><button class="btn sm" data-r="pull">Try again</button></div>`;
        const r = p.record;
        return `<div class="rc-pull rc-card on">${cover(r, 'big')}<div class="rc-pi">
          <span class="muted rc-small">${p.times ? `Last pulled ${E(when(p.last))}` : 'Never pulled before'}</span>
          <div class="rc-pt">${name(r)}</div>
          <div class="muted rc-small">${[r.year, r.label, r.catno, r.format].filter(Boolean).map(E).join(' · ')}</div>
          <div class="rc-row">${p.files.length ? `<button class="btn" data-r="play-pull">${ic('play')} Play from your music (${pl(p.files.length, 'song')})</button>` : p.tracks.length ? `<button class="btn" data-r="preview-pull">${ic('play')} Hear previews</button>` : ''}
            <button class="btn ghost" data-r="pulled">${ic('check')} Played it</button><button class="btn ghost" data-r="pull">${ic('shuffle')} Another</button></div>
          <div class="rc-row">${r.iid ? stars(r) : ''}${r.iid ? crateSel(r, ov.folders || []) : ''}<a class="rc-small" href="${dg(r.rid)}" target="_blank" rel="noopener">On Discogs</a></div>
        </div></div>`;
      };
      const shelfHtml = ov => {
        const folders = ov.folders || [], v = ov.value && ov.value.latest;
        const sh = load('shelf:' + S.folder, `/shelf?folder=${S.folder}`, 60e3);
        const nq = S.q.toLowerCase(), list = sh && sh.list ? sh.list.filter(r => !nq || (r.artist + ' ' + r.title + ' ' + (r.label || '')).toLowerCase().includes(nq)) : null;
        return `${pullHtml(ov)}
          ${v ? `<div class="rc-card"><div class="rc-row rc-between"><h3>What your shelf is worth</h3><span class="muted rc-small">Discogs' estimate from recent sales</span></div>
            <p class="rc-big">About ${E(money(v.med, ov.curr))} <span class="muted rc-small">(low ${E(money(v.min, ov.curr))}, high ${E(money(v.max, ov.curr))})</span></p>${chart(ov.value.history)}</div>` : ''}
          <div class="rc-card"><div class="rc-row rc-between"><h3>Crates</h3><div class="rc-row">${S.folder || (sh && sh.total) ? `<button class="btn sm" data-r="mix">${ic('shuffle')} Play this crate</button>` : ''}</div></div>
            ${chips('folder', S.folder, [[0, `Everything (${(ov.records || 0).toLocaleString()})`], ...folders.map(f => [f.id, `${E(f.name)} (${f.count})`])])}
            <form class="rc-row rc-new" data-r="crate-form"><input class="inp" name="crate" placeholder="New crate, like Sunday morning" aria-label="New crate name" maxlength="60"><button class="btn sm ghost">${ic('plus')} Add crate</button></form>
            <p class="muted rc-small">Crates are your Discogs folders, so they show on discogs.com too.</p></div>
          <div class="rc-card"><div class="rc-row rc-between"><h3>${S.folder ? E((folders.find(f => f.id === S.folder) || {}).name || 'Crate') : 'The shelf'}</h3><input class="inp rc-q" type="search" placeholder="Find on the shelf" aria-label="Find on the shelf" value="${E(S.q)}" data-r="q"></div>
            ${!list ? api.ui.skeleton(3) : !list.length ? `<p class="muted">${S.q ? 'Nothing on the shelf matches that.' : 'This crate is empty. Move records into it from Pull a record or a record below.'}</p>` :
            `<div class="rc-grid">${list.slice(0, 300).map(r => `<button class="rc-tile${S.open === r.iid ? ' on' : ''}" data-r="open" data-iid="${+r.iid}" title="${E(r.artist + ' – ' + r.title)}">${cover(r)}<span class="rc-tt">${E(r.title)}</span><span class="rc-ta muted">${E(r.artist)}</span></button>`).join('')}</div>
            ${list.length > 300 ? `<p class="muted rc-small">Showing 300 of ${list.length.toLocaleString()}. Find narrows it down.</p>` : ''}${openHtml(list, folders)}`}
          </div>`;
      };
      // the record across the other sources (2026-12-09, services/facts.js): every album chart, the year-end lists, and how
      // often KEXP and the other stations played songs from it
      const FA = {};
      const factsHtml = r => {
        const key = (r.artist + '|' + r.title).toLowerCase();
        if (FA[key] === undefined) { FA[key] = null; fetch(`api/radio/facts/album?artist=${encodeURIComponent(r.artist)}&album=${encodeURIComponent(r.title)}`).then(x => x.ok ? x.json() : null).then(v => { FA[key] = v || {}; api.ui.refresh(); }, () => { FA[key] = {}; }); }
        const f = FA[key]; if (!f || f.error) return '';
        const mo = m => new Date(m + (m.length === 7 ? '-15' : '')).toLocaleDateString(undefined, { month: 'short', year: 'numeric' });
        const lines = [
          f.kexp && `KEXP played songs from it ${f.kexp.plays.toLocaleString()} time${f.kexp.plays === 1 ? '' : 's'}, ${mo(f.kexp.first.slice(0, 7))} to ${mo(f.kexp.last.slice(0, 7))}`,
          f.stations && f.stations.length && `On other stations: ${f.stations.slice(0, 4).map(s => `${E(s.name)} ${s.plays.toLocaleString()}`).join(', ')}${f.stations.length > 4 ? ` and ${f.stations.length - 4} more` : ''}`,
          ...(f.charts || []).map(c => `${E(c.name)}: peaked at #${c.peak}${c.peakWeek ? ` in ${E(String(c.peakWeek).slice(0, 4))}` : ''}${c.weeks ? ` · ${c.weeks} week${c.weeks === 1 ? '' : 's'}` : ''}`),
          ...(f.lists || []).slice(0, 6).map(l => `${l.pos ? `#${l.pos} on ` : 'On '}<a href="${E(l.url)}" target="_blank" rel="noopener">${E(l.list || l.site)}</a> (${E(l.site)})`),
        ].filter(Boolean);
        return lines.length ? `<ul class="rc-facts muted rc-small">${lines.map(x => `<li>${x}</li>`).join('')}</ul>` : '';
      };
      const openHtml = (list, folders) => {
        const r = S.open && list.find(x => x.iid === S.open); if (!r) return '';
        const ov = S.ov || {}, f = ov.fields || {};
        const note = (k, label) => f[k] ? `<label class="rc-small">${label} <input class="inp sm" data-r="note" data-field="${k}" data-iid="${+r.iid}" data-rid="${+r.rid}" value="${E((r.notes || {})[f[k].id] || '')}" placeholder="${k === 'paid' ? 'e.g. 12' : 'e.g. Value Village Kingston'}"></label>` : '';
        return `<div class="rc-open rc-card">${cover(r, 'big')}<div class="rc-pi"><div class="rc-pt">${name(r)}</div>
          <div class="muted rc-small">${[r.year, r.label, r.catno, r.country, (r.desc || []).join(', ')].filter(Boolean).map(E).join(' · ')}</div>
          <div class="muted rc-small">${r.have != null ? `${r.have.toLocaleString()} people have it, ${r.want.toLocaleString()} want it` : ''}${r.lowest != null ? ` · from ${E(money(r.lowest, r.curr))} on Discogs` : ''}</div>
          <div class="rc-row">${stars(r)}${crateSel(r, folders)}</div><div class="rc-row">${note('paid', 'Paid')}${note('found', 'Found at')}</div>
          ${factsHtml(r)}
          ${window.CadencePitchfork ? window.CadencePitchfork.albumBlock(r.artist, r.title) : ''}
          <div class="rc-row"><button class="btn sm" data-r="pull-this" data-rid="${+r.rid}">${ic('disc-3')} Pull this one</button><button class="btn sm ghost" data-r="booth" data-rid="${+r.rid}">${ic('headphones')} Listen</button><a class="rc-small" href="${dg(r.rid)}" target="_blank" rel="noopener">On Discogs</a><button class="btn sm ghost" data-r="close">Close</button></div></div></div>`;
      };

      // ---- On the radio ----
      const radioHtml = () => {
        const d = load('radio', '/radio', 10 * 60e3); if (!d) return api.ui.skeleton(4);
        if (d.error) return `<p class="muted">${E(d.error)}</p>`;
        if (d.building && !d.artists) return `<div class="rc-card"><p class="muted">Matching your shelf to KEXP's history. This runs in the background when you're not using the app, so check back in a little while.</p></div>`;
        const decade = y => (y >= 2020 ? '2020s' : y >= 2010 ? '2010s' : y >= 2000 ? '2000s' : 'earlier');
        const miss = (d.missing || []).filter(r => S.era === 'all' || decade(yr(r.first)) === S.era);
        const row = (r, extra) => `<li class="rc-li">${cover(r)}<div class="rc-pi">${name(r)}<div class="muted rc-small">${extra}</div></div></li>`;
        const rrow = r => `<li class="rc-li"><span class="rc-n">${(+r.plays).toLocaleString()}</span><div class="rc-pi"><div><b>${E(r.title)}</b><span class="muted"> · <a href="#" data-r="artist" data-a="${E(r.artist)}">${E(r.artist)}</a></span></div>
          <div class="muted rc-small">${pl(r.plays, 'play')} on KEXP${r.heavy ? `, ${r.heavy.toLocaleString()} in heavy rotation` : ''} · first ${E(when(r.first))}</div></div><div class="rc-act">${priceBtn(r.artist, r.title)}${r.want ? '<span class="dg-chip">On your wantlist</span>' : wantBtn(r.artist, r.title)}</div></li>`;
        return `${d.building ? `<p class="muted rc-small">Still matching: ${d.artists.toLocaleString()} of ${d.of.toLocaleString()} artists so far.</p>` : ''}
          <div class="rc-card"><h3>Your records on the radio</h3><p class="muted">KEXP has played ${d.playedCount.toLocaleString()} of your ${d.records.toLocaleString()} records.</p>
            ${d.played.length ? `<ul class="rc-list">${d.played.slice(0, 40).map(r => row(r, `${pl(r.plays, 'play')} on KEXP${r.heavy ? `, ${r.heavy} in heavy rotation` : ''} · first played ${E(when(r.first))}${r.firstBy ? ` by ${E(r.firstBy)}` : ''}${r.firstShow ? ` (${E(r.firstShow)})` : ''}${r.year && yr(r.first) && yr(r.first) < r.year ? ' · before this pressing came out' : ''}`)).join('')}</ul>` : ''}</div>
          ${d.deep.length ? `<div class="rc-card"><h3>More from your artists</h3><p class="muted">Records by artists on your shelf that KEXP played, and you don't have yet.</p><ul class="rc-list">${d.deep.slice(0, 30).map(rrow).join('')}</ul></div>` : ''}
          <div class="rc-card"><div class="rc-row rc-between"><h3>KEXP rotation you don't own</h3>${chips('era', S.era, [['all', 'All time'], ['2020s', '2020s'], ['2010s', '2010s'], ['2000s', '2000s']])}</div>
            <p class="muted">The records KEXP played most in heavy and medium rotation${d.rotationAt ? '' : ' (being worked out)'}.</p>
            ${miss.length ? `<ul class="rc-list">${miss.slice(0, 60).map(rrow).join('')}</ul>` : `<p class="muted">${d.rotationAt ? 'Nothing for that stretch.' : 'Check back after the background work has run.'}</p>`}</div>`;
      };

      // ---- Wantlist and the booth ----
      const boothHtml = () => {
        const b = S.booth; if (!b) return '';
        if (b === 'busy') return `<div class="rc-card rc-booth"><p class="muted">Opening the listening booth…</p></div>`;
        if (b.error) return `<div class="rc-card rc-booth"><p class="muted">${E(b.error)}</p></div>`;
        return `<div class="rc-card rc-booth"><div class="rc-row rc-between"><h3>Listening booth: ${E(b.title)}</h3><button class="btn sm ghost" data-r="booth-close">Close</button></div>
          <p class="muted rc-small">${E(b.artist)}${b.year ? ' · ' + b.year : ''}. Songs play as previews (or in full from your music folder).</p>
          ${b.tracks.length ? `<ol class="rc-tracks">${b.tracks.map(t => `<li><button class="rc-tr" data-r="track" data-a="${E(String(b.artist).split(/,\s*/)[0])}" data-t="${E(t)}">${ic('play')} ${E(t)}</button></li>`).join('')}</ol>` : ''}
          ${b.videos.length ? `<h4>Videos on the record's Discogs page</h4><div class="rc-vids">${b.videos.map((v, i) => { const id = (/(?:v=|youtu\.be\/)([\w-]{11})/.exec(v.uri) || [])[1]; return id ? `<div class="rc-vid" data-vid="${E(id)}"><button class="btn sm ghost" data-r="video" data-i="${i}">${ic('play')} ${E(v.title || 'Video')}</button></div>` : ''; }).join('')}</div>` : ''}</div>`;
      };
      const wantsHtml = ov => {
        const d = load('wants', '/wants', 2 * 60e3); if (!d) return api.ui.skeleton(4);
        if (d.error) return `<p class="muted">${E(d.error)}</p>`;
        const list = d.list || [];
        return `${boothHtml()}<div class="rc-card"><h3>Your wantlist</h3><p class="muted">Give a record a top price and CRATE DIGGER checks Discogs a few times a day. When one's for sale under it, you get one note. Top prices are kept in the want's notes on Discogs.</p>
          ${!list.length ? '<p class="muted">Your Discogs wantlist is empty.</p>' : `<ul class="rc-list">${list.map(w => `<li class="rc-li">${cover(w)}<div class="rc-pi">${name(w)}${(window.CadenceRow ? window.CadenceRow(w.artist, w.title, 'album', 'wantlist') : '')}
            <div class="muted rc-small">${w.lowest != null ? `From ${E(money(w.lowest, w.curr))} · ${w.forSale} for sale${w.top != null && w.lowest <= w.top ? ' · <b class="rc-good">under your top price</b>' : ''}` : w.forSale === 0 ? 'None for sale right now' : 'Price not checked yet'}${w.year ? ' · ' + w.year : ''}</div></div>
            <div class="rc-act"><form class="rc-top" data-r="top-form" data-rid="${+w.rid}"><label class="rc-small muted">Top price <input class="inp sm" name="top" inputmode="decimal" value="${w.top != null ? E(w.top) : ''}" placeholder="${E(d.curr)}" aria-label="Top price for ${E(w.title)}"></label><button class="btn sm ghost">Save</button></form>
            <button class="btn sm" data-r="booth" data-rid="${+w.rid}">${ic('headphones')} Listen</button><a class="rc-small" href="${dg(w.rid)}" target="_blank" rel="noopener">On Discogs</a></div></li>`).join('')}</ul>`}</div>`;
      };

      // ---- Worth hunting (2026-12-10): records the critics, the vinyl buyers and KEXP agree on, not on your shelf ----
      const huntHtml = () => {
        const d = load('hunting', '/hunting', 10 * 60e3); if (!d) return api.ui.skeleton(4);
        if (d.error) return `<p class="muted">${E(d.error)}</p>`;
        const why = r => [r.lists && `on ${r.lists} publications' ${d.year} lists${r.best ? ` (best #${r.best})` : ''}`, r.vinyl && `UK vinyl chart, peaked at #${r.vinyl.peak} in the last 8 weeks (${r.vinyl.weeks} week${r.vinyl.weeks === 1 ? '' : 's'})`, r.kexp && `KEXP played it ${r.kexp} times in the last 90 days`].filter(Boolean);
        return `<div class="rc-card"><h3>Worth hunting</h3><p class="muted">Records the year-end lists, the UK vinyl chart and KEXP agree on that aren't on your shelf${d.shelf ? '' : ' (connect Discogs to leave out what you have)'}. More than one of them agreeing puts a record higher.</p>
          ${d.list.length ? `<p><button class="btn sm ghost" data-crate="hunting">${(window.CadenceIcon ? window.CadenceIcon('gallery-horizontal') : '')} Flip through</button></p>` : ''}${!d.list.length ? '<p class="muted">Nothing yet: the year-end lists, the vinyl chart and KEXP\'s plays fill this in as they come in.</p>' : `<ul class="rc-list">${d.list.map(r => `<li class="rc-li">${(window.CadenceRow ? window.CadenceRow(r.artist, r.title, 'album', 'worth hunting') : '')}<div class="rc-pi"><div class="rc-pt"><b>${E(r.title)}</b> <span class="muted">· ${E(r.artist)}</span></div>
            <div class="muted rc-small">${why(r).map(E).join(' · ')}</div>
            <div class="rc-small">${r.want ? `On your wantlist${r.want.lowest != null ? ` · from ${E(money(r.want.lowest, r.want.curr))} on Discogs` : ''}` : `<a href="https://www.discogs.com/search/?type=release&format_exact=Vinyl&q=${encodeURIComponent(r.artist + ' ' + r.title)}" target="_blank" rel="noopener">Look for it on Discogs</a>`}</div></div></li>`).join('')}</ul>`}</div>`;
      };
      // ---- Collector ----
      const cardHtml = (k, label, r, line) => r ? `<button class="rc-holo${S.flipped.has(k) ? ' flip' : ''}" data-r="flip" data-k="${E(k)}" aria-label="${E(label)}: ${E(r.artist + ' – ' + r.title)}"><span class="rc-face rc-front"><span class="rc-hl">${E(label)}</span>${cover(r)}<span class="rc-tt">${E(r.title)}</span><span class="rc-ta">${E(r.artist)}</span></span><span class="rc-face rc-back"><span class="rc-hl">${E(label)}</span><span class="rc-line">${line}</span></span></button>` : '';
      const collectorHtml = () => {
        const d = load('collector', '/collector', 10 * 60e3); if (!d) return api.ui.skeleton(4);
        if (d.error) return `<p class="muted">${E(d.error)}</p>`;
        const y = load('year:' + (S.year || ''), '/year' + (S.year ? '?y=' + S.year : ''), 10 * 60e3);
        const yearCards = y && !y.error && y.count ? `<div class="rc-pack">${[
          cardHtml('first', 'First of the year', y.first, `Added ${E(when(y.first && y.first.added))}`),
          cardHtml('valuable', 'Most valuable', y.valuable, y.valuable ? `From ${E(money(y.valuable.lowest, y.curr))} on Discogs` : ''),
          cardHtml('deal', 'Best find', y.deal, y.deal ? `You paid ${E(money(y.deal.paid, y.curr))}; Discogs has it from ${E(money(y.deal.lowest, y.curr))}` : ''),
          cardHtml('pulled', 'Most pulled', y.mostPulled, y.mostPulled ? `Pulled ${pl(y.mostPulled.pulls, 'time')}` : ''),
          cardHtml('kexp', "KEXP's favourite", y.kexp, y.kexp ? `${pl(y.kexp.plays, 'play')} on KEXP` : ''),
          cardHtml('rarest', 'Rarest', y.rarest, y.rarest ? `Only ${y.rarest.have.toLocaleString()} people have it` : ''),
          cardHtml('latest', 'Latest', y.latest, `Added ${E(when(y.latest && y.latest.added))}`)].join('')}</div>` : `<p class="muted">${y ? 'No records added that year.' : 'Opening your year…'}</p>`;
        const pressing = r => `<li class="rc-li">${cover(r)}<div class="rc-pi">${name(r)}<div class="muted rc-small">Yours is from ${r.myYear}. The first vinyl pressing came out in ${r.first.year}${r.first.label ? ` on ${E(r.first.label)}` : ''}${r.first.catno ? ` (${E(r.first.catno)})` : ''}${r.first.country ? `, ${E(r.first.country)}` : ''}${r.first.have != null ? ` · ${r.first.have.toLocaleString()} have it, ${r.first.want.toLocaleString()} want it` : ''}</div></div><div class="rc-act"><a class="btn sm ghost" href="${dg(r.first.rid)}" target="_blank" rel="noopener">${ic('search')} Look at it</a></div></li>`;
        return `<div class="rc-card"><div class="rc-row rc-between"><h3>Your year in records</h3>${y && y.years && y.years.length ? chips('year', y.year, y.years.slice(0, 8).map(v => [v, v])) : ''}</div>
            ${y && y.count ? `<p class="muted">${pl(y.count, 'record')} added in ${y.year}${y.pulls ? `, ${pl(y.pulls, 'pull')} from the shelf` : ''}. Tap a card to turn it over.</p>` : ''}${yearCards}</div>
          <div class="rc-card"><h3>Rare pulls</h3><p class="muted">Your records the most people want for every one who has it.</p>
            ${d.rare.length ? `<div class="rc-pack">${d.rare.slice(0, 8).map(r => cardHtml('rare' + r.rid, 'Rare pull', r, `${r.want.toLocaleString()} want it, ${r.have.toLocaleString()} have it`)).join('')}</div>` : '<p class="muted">Filling in from Discogs. Check back in a little while.</p>'}</div>
          <div class="rc-card"><h3>Complete the run</h3><p class="muted">Labels you have three or more records on, and the LPs they put out in the years you collect them that you don't have.</p>
            ${d.runs.length ? d.runs.map(l => `<details class="rc-run"><summary><b>${E(l.name)}</b> <span class="muted">· you have ${l.own}${l.years ? ` from ${l.years[0]}–${l.years[1]}` : ''}${l.ready ? ` · ${l.missingCount} more` : ' · looking'}</span></summary>
              ${l.missing.length ? `<ul class="rc-list">${l.missing.map(m => `<li class="rc-li">${cover(m)}<div class="rc-pi"><b>${E(m.title)}</b><span class="muted"> · ${E(m.artist)}</span><div class="muted rc-small">${[m.year, m.catno, m.format].filter(Boolean).map(E).join(' · ')}</div></div><div class="rc-act">${wantBtn(m.artist, m.title)}<a class="rc-small" href="${dg(m.rid)}" target="_blank" rel="noopener">On Discogs</a></div></li>`).join('')}</ul>` : `<p class="muted rc-small">${l.ready ? 'You have the whole run for those years.' : 'Looking up the label on Discogs.'}</p>`}</details>`).join('') : '<p class="muted">No label with three or more of your records yet.</p>'}</div>
          <div class="rc-card"><h3>First pressings</h3><p class="muted">Records you own as a later pressing, and the first vinyl pressing of each.</p>
            ${d.pressings.length ? `<ul class="rc-list">${d.pressings.slice(0, 25).map(pressing).join('')}</ul>` : '<p class="muted">Filling in from Discogs. Check back in a little while.</p>'}</div>
          ${d.valuable.length ? `<div class="rc-card"><h3>Most valuable</h3><ul class="rc-list">${d.valuable.slice(0, 10).map(r => `<li class="rc-li">${cover(r)}<div class="rc-pi">${name(r)}<div class="muted rc-small">From ${E(money(r.lowest, d.curr))} on Discogs · ${r.forSale} for sale</div></div></li>`).join('')}</ul></div>` : ''}`;
      };

      // ---- Record store ----
      const storeHtml = ov => {
        const st = S.store, f = ov.fields || {}, scan = 'BarcodeDetector' in window;
        const res = st && st.results;
        return `<div class="rc-card"><h3>At the record store</h3><p class="muted">Type the barcode, catalogue number or name. Add the sticker price to see how it compares.</p>
          <form class="rc-row rc-store" data-r="store-form"><input class="inp" name="q" placeholder="Barcode, cat no, or artist and title" aria-label="Barcode, catalogue number or name" value="${E(S.storeQ)}" autocomplete="off">
            <input class="inp sm" name="sticker" inputmode="decimal" placeholder="Sticker price" aria-label="Sticker price" value="${E(S.sticker)}">
            <button class="btn">${ic('search')} Look it up</button>${scan ? `<button class="btn ghost" type="button" data-r="scan">${ic('scan-barcode')} Scan</button>` : photoBtn('store-photo')}</form>
          <video class="rc-cam" playsinline muted hidden></video>
          ${!f.paid || !f.found ? `<p class="muted rc-small">To keep what you paid and where you found each record, add notes fields named <b>Paid</b> and <b>Found at</b> on discogs.com (your Collection → Settings → Custom notes fields). They show up here after the next check.</p>` : ''}</div>
          ${st === 'busy' ? `<p class="muted">Asking Discogs…</p>` : st && st.error ? `<p class="muted">${E(st.error)}</p>` : res ? (!res.length ? '<p class="muted">Discogs has nothing for that. Try the catalogue number on the spine.</p>' :
          `<ul class="rc-list">${res.map((r, i) => `<li class="rc-li rc-hit">${cover(r)}<div class="rc-pi"><div>${name(r)}</div>
            <div class="muted rc-small">${[r.year, r.country, r.label, r.catno, r.format].filter(Boolean).map(E).join(' · ')}</div>
            <div class="rc-row">${r.ownThis ? '<span class="dg-chip own">You own this pressing</span>' : r.ownIt ? '<span class="dg-chip own">You own a copy</span>' : ''}${r.wantIt ? '<span class="dg-chip">On your wantlist</span>' : ''}
              ${r.kexpPlays ? `<span class="rc-small">${pl(r.kexpPlays, 'play')} on KEXP</span>` : ''}${r.lowest != null ? `<span class="rc-small">From ${E(money(r.lowest, r.curr))} on Discogs · ${r.forSale} for sale</span>` : ''}</div>
            ${r.verdict ? `<p class="rc-verdict ${E(r.verdict.kind)}">${E(r.verdict.text)}</p>` : ''}
            ${S.adding === i ? `<form class="rc-row" data-r="add-form" data-rid="${+r.rid}"><input class="inp sm" name="paid" inputmode="decimal" placeholder="Paid" aria-label="Paid" value="${E(S.sticker)}"><input class="inp" name="found" placeholder="Found at" aria-label="Found at" value="${E(api.storage.get('rcFound') || '')}"><button class="btn sm">${ic('plus')} Add to my records</button></form>` :
              `<div class="rc-row">${r.ownThis ? '' : `<button class="btn sm" data-r="adding" data-i="${i}">${ic('plus')} I bought it</button>`}${r.wantIt || r.ownThis ? '' : `<button class="btn sm ghost" data-r="want-rid" data-rid="${+r.rid}" data-a="${E(r.artist)}" data-t="${E(r.title)}">${ic('bookmark-plus')} Want</button>`}<button class="btn sm ghost" data-r="booth" data-rid="${+r.rid}">${ic('headphones')} Listen</button><a class="rc-small" href="${dg(r.rid)}" target="_blank" rel="noopener">On Discogs</a></div>`}
          </div></li>`).join('')}</ul>`) : ''}${S.tab === 'store' ? boothHtml() : ''}`;
      };

      // ---- On the turntable (2026-12-05): scan or find a record, say which side you played, and it's logged ----
      const photoBtn = r => `<label class="btn ghost rc-photo">${ic('scan-barcode')} Photo of the barcode<input type="file" accept="image/*" capture="environment" data-r="${r}" hidden></label>`;
      const turntableHtml = () => {
        const T = S.tt || (S.tt = { q: '', res: null, rec: null, spins: null });
        if (!T.spins) { T.spins = 'busy'; get('/spins').then(v => { T.spins = v; }, () => { T.spins = { recent: [], most: [] }; }).then(() => api.ui.refresh()); }
        const sides = rec => { const by = new Map(); for (const t of rec.tracks) { const sd = (String(t.pos).match(/^([A-Z])/i) || [])[1]; const k = sd ? sd.toUpperCase() : ''; if (!by.has(k)) by.set(k, []); by.get(k).push(t); } return by; };
        const mins = list => Math.round(list.reduce((m, t) => m + (t.secs || 210), 0) / 60);
        const rec = T.rec && T.rec !== 'busy' ? T.rec : null;
        const sp = T.spins && T.spins !== 'busy' ? T.spins : null;
        return `<div class="rc-card"><h3>On the turntable</h3><p class="muted">Put a record on, then find it here and say what you played. Its songs go into your listening (and to ListenBrainz or Koito, if they're set up), timed back from now.</p>
          <form class="rc-row" data-r="tt-form"><input class="inp" name="q" placeholder="Barcode, cat no, or artist and title" aria-label="Find the record you're playing" value="${E(T.q)}" autocomplete="off"><button class="btn">${ic('search')} Find it</button>${photoBtn('tt-photo')}</form>
          ${T.res === 'busy' ? '<p class="muted">Asking Discogs…</p>' : T.res && T.res.error ? `<p class="muted">${E(T.res.error)}</p>` : T.res && T.res.results && !rec ? (!T.res.results.length ? '<p class="muted">Discogs has nothing for that. Try the catalogue number on the spine.</p>'
            : `<ul class="rc-list">${T.res.results.map(r => `<li class="rc-li">${cover(r)}<div class="rc-pi"><div>${name(r)}</div><div class="muted rc-small">${[r.year, r.country, r.label, r.catno, r.format].filter(Boolean).map(E).join(' · ')}${r.ownThis ? ' · your copy' : ''}</div>
              <div class="rc-row"><button class="btn sm" data-r="tt-pick" data-rid="${+r.rid}">${ic('disc-3')} This one</button></div></div></li>`).join('')}</ul>`) : ''}
          ${T.rec === 'busy' ? '<p class="muted">Getting the track list…</p>' : rec ? (() => { const by = sides(rec); return `<div class="rc-li rc-tt">${cover(rec)}<div class="rc-pi"><div><b>${E(rec.title)}</b> <span class="muted">· ${E(rec.artist)}${rec.year ? ' · ' + rec.year : ''}</span></div>
              <div class="rc-row">${[...by].filter(([k]) => k).map(([k, l]) => `<button class="btn sm" data-r="tt-spin" data-side="${E(k)}">I played side ${E(k)} <span class="muted">(${l.length} songs, ${mins(l)} min)</span></button>`).join('')}
                <button class="btn sm ghost" data-r="tt-spin" data-side="">The whole record <span class="muted">(${mins(rec.tracks)} min)</span></button><button class="btn sm ghost" data-r="tt-back">Another record</button></div>
              <details class="rc-small"><summary>The songs</summary><ol class="rc-tl">${rec.tracks.map(t => `<li><span class="muted">${E(t.pos)}</span> ${E(t.title)}${t.secs ? ` <span class="muted">${Math.floor(t.secs / 60)}:${String(t.secs % 60).padStart(2, '0')}</span>` : ''}</li>`).join('')}</ol></details></div></div>`; })() : ''}
          </div>
          ${sp && sp.recent.length ? `<div class="rc-card"><h3>Recent spins</h3><ul class="rc-list">${sp.recent.slice(0, 12).map(x => `<li class="rc-li">${cover(x)}<div class="rc-pi"><div><b>${E(x.title)}</b> <span class="muted">· ${E(x.artist)}</span></div>
              <div class="muted rc-small">${x.side ? 'Side ' + E(x.side) : 'The whole record'} · ${pl(x.songs, 'song')} · ${E(when(x.at))}</div></div></li>`).join('')}</ul>
            ${sp.most.some(x => x.n > 1) ? `<h4>On the most</h4><ul class="rc-list">${sp.most.filter(x => x.n > 1).map(x => `<li class="rc-li">${cover(x)}<div class="rc-pi"><div><b>${E(x.title)}</b> <span class="muted">· ${E(x.artist)}</span></div><div class="muted rc-small">${pl(x.n, 'spin')}</div></div></li>`).join('')}</ul>` : ''}</div>` : ''}`;
      };
      // a photo of a barcode, read in the browser (ZXing, Apache 2.0; loaded only when used). Works on an iPhone over
      // plain http, where the live camera isn't allowed.
      const zxing = () => window.ZXing ? Promise.resolve(window.ZXing) : new Promise((ok, no) => { const sc = document.createElement('script'); sc.src = 'vendor/zxing/zxing.min.js'; sc.onload = () => ok(window.ZXing); sc.onerror = () => no(new Error('Couldn\'t load the barcode reader')); document.head.appendChild(sc); });
      async function readPhoto(file) {
        const Z = await zxing(), u = URL.createObjectURL(file);
        try { const r = await new Z.BrowserMultiFormatReader().decodeFromImageUrl(u); return r && r.getText(); } catch (e) { return null; } finally { URL.revokeObjectURL(u); }
      }
      const ttFind = async q => { const T = S.tt; T.q = q; T.rec = null; T.res = 'busy'; api.ui.refresh(); const digits = /^[\d\s-]{8,14}$/.test(q);
        try { T.res = await get(`/lookup?${digits ? 'barcode' : 'q'}=${encodeURIComponent(q)}${digits ? '&q=' + encodeURIComponent(q) : ''}`); } catch (er) { T.res = { error: er.message }; } api.ui.refresh(); };

      api.views.add({ id: 'records', group: 'music', order: 15, title: 'Your records', icon: '◉', subtitle: 'Your Discogs shelf and wantlist, with KEXP, prices and the record store', wide: true, render: el => {
        const ov = load('ov', '', 3 * 60e3); S.ov = ov && !ov.error ? ov : S.ov;
        let body;
        if (!ov) body = api.ui.skeleton(4);
        else if (ov.error) body = `<p class="muted">${E(ov.error)}</p>`;
        else if (ov.off) body = `<div class="rc-card"><h3>Connect Discogs</h3><p class="muted">Paste a Discogs token in Settings → Connections (discogs.com → Settings → Developers → Generate new token). Your collection and wantlist are copied to your NAS every few hours.</p></div>`;
        else if (ov.pending) body = `<div class="rc-card"><p class="muted">Copying your Discogs collection and wantlist. This takes a minute or two the first time.</p></div>`;
        else {
          const tabs = chips('tab', S.tab, [['shelf', 'Shelf'], ['radio', 'On the radio'], ['hunt', 'Worth hunting'], ['wants', 'Wantlist'], ['collector', 'Collector'], ['store', 'Record store'], ['turntable', 'On the turntable']]);
          const inner = S.tab === 'hunt' ? huntHtml() : S.tab === 'radio' ? radioHtml() : S.tab === 'wants' ? wantsHtml(ov) : S.tab === 'collector' ? collectorHtml() : S.tab === 'store' ? storeHtml(ov) : S.tab === 'turntable' ? turntableHtml() : shelfHtml(ov);
          body = `<p class="muted rc-sum">${pl(ov.records, 'record')} · ${pl(ov.wants, 'want')}${ov.value && ov.value.latest ? ` · worth about ${E(money(ov.value.latest.med, ov.curr))}` : ''} · copied from Discogs ${E(when(ov.at))}${ov.details && ov.details.cached < ov.details.total ? ` · details for ${ov.details.cached.toLocaleString()} of ${ov.details.total.toLocaleString()} filled in` : ''}</p>${tabs}<div class="rc-in">${inner}</div>`;
        }
        // keep what you're typing when the page redraws
        const a = document.activeElement, keepName = a && el.contains(a) && (a.name || a.dataset.r), keepVal = a && a.value, keepPos = a && a.selectionStart;
        el.innerHTML = `<div class="rc">${body}</div>`;
        if (keepName) { const b = el.querySelector(`[name="${keepName}"], [data-r="${keepName}"]`); if (b && b.tagName === 'INPUT') { b.value = keepVal; b.focus(); try { b.setSelectionRange(keepPos, keepPos); } catch (e) {} } }
        wire(el.querySelector('.rc'));
      } });

      // ---- what the buttons do ----
      const playFiles = (p) => {
        const P = window.CadencePodcasts; if (!P || !p.files.length) return;
        const r = p.record, files = p.files.slice(); let i = 0;
        const url = f => 'api/radar/get/file?p=' + encodeURIComponent(f), t = f => f.split('/').pop().replace(/\.[^.]+$/, '').replace(/^\s*\d{1,3}\s*[-._)]?\s*/, '');
        const next = () => { if (i >= files.length) return; const f = files[i++]; P.load({ uuid: 'own:' + f, preview: true, full: true, title: t(f), podcastTitle: r.artist, art: r.cover || r.thumb, url: url(f) }, true); };
        const au = P.audio; if (au) { if (S.onEnd) au.removeEventListener('ended', S.onEnd); S.onEnd = () => { if (P.current && String(P.current.uuid).startsWith('own:') && files.includes(String(P.current.uuid).slice(4))) next(); }; au.addEventListener('ended', S.onEnd); }
        next();
      };
      const run = async (fn, okMsg) => { try { const r = await fn(); if (okMsg) toast(okMsg); return r; } catch (e) { toast(e.message); return null; } finally { api.ui.refresh(); } };
      function wire(root) {
        if (!root) return;
        root.onclick = async e => {
          const b = e.target.closest('[data-r]'); if (!b || b.tagName === 'INPUT' || b.tagName === 'SELECT' || b.tagName === 'FORM') return;
          const k = b.dataset.r; e.preventDefault();
          if (k === 'tab') { S.tab = b.dataset.v; api.storage.set('rcTab', S.tab); S.booth = null; api.ui.refresh(); }
          else if (k === 'folder') { S.folder = +b.dataset.v; api.storage.set('rcFolder', S.folder); S.open = null; api.ui.refresh(); }
          else if (k === 'era') { S.era = b.dataset.v; api.ui.refresh(); }
          else if (k === 'year') { S.year = +b.dataset.v; api.ui.refresh(); }
          else if (k === 'artist') { window.CadenceArtist && window.CadenceArtist.open(b.dataset.a); }
          else if (k === 'pull' || k === 'pull-this') { S.pull = 'busy'; api.ui.refresh(); try { S.pull = await post('/pull', k === 'pull-this' ? { rid: +b.dataset.rid } : { folder: S.folder }); if (k === 'pull-this') { S.tab = 'shelf'; root.scrollIntoView && window.scrollTo({ top: 0, behavior: 'smooth' }); } } catch (er) { S.pull = null; toast(er.message); } api.ui.refresh(); }
          else if (k === 'play-pull' && S.pull && S.pull.files) playFiles(S.pull);
          else if (k === 'preview-pull' && S.pull) window.CadencePreview && window.CadencePreview.playAll(S.pull.tracks.map(t => ({ artist: String(S.pull.record.artist).split(/,\s*/)[0], title: t })));
          else if (k === 'pulled' && S.pull && S.pull.record) { await run(() => post('/pulled', { rid: S.pull.record.rid }), 'Back on the shelf'); S.pull = null; drop('year'); api.ui.refresh(); }
          else if (k === 'rate') { const n = +b.dataset.n; await run(() => post('/rate', { iid: +b.dataset.iid, rid: +b.dataset.rid, rating: n }), n ? `Rated ${n} of 5 on Discogs` : 'Rating cleared');
            if (S.pull && S.pull.record && S.pull.record.iid === +b.dataset.iid) S.pull.record.rating = n; drop('shelf'); }
          else if (k === 'open') { S.open = S.open === +b.dataset.iid ? null : +b.dataset.iid; api.ui.refresh(); }
          else if (k === 'close') { S.open = null; api.ui.refresh(); }
          else if (k === 'mix') { const m = await run(() => get(`/mix?folder=${S.folder}`)); if (m && m.list && m.list.length) playMix(m.list); else if (m) toast('Nothing to play in this crate yet'); }
          else if (k === 'want') { const D = window.CadenceDiscogs; if (!D) return; const r = await D.want(b.dataset.a, b.dataset.t); toast(r && r.ok ? 'Added to your Discogs wantlist' : r && r.none ? 'Discogs has no record by that name' : 'Discogs didn\'t answer'); drop('wants', 'radio', 'collector'); api.ui.refresh(); }
          else if (k === 'want-rid') { const D = window.CadenceDiscogs; const r = await fetch('api/radar/discogs/want', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ rid: +b.dataset.rid, artist: b.dataset.a, title: b.dataset.t }) }).then(x => x.json()).catch(() => ({}));
            toast(r.ok ? 'Added to your Discogs wantlist' : 'Discogs didn\'t answer'); if (r.ok && S.store && S.store.results) S.store.results.forEach(x => { if (x.rid === +b.dataset.rid) x.wantIt = true; }); drop('wants'); if (D && D.sync) {} api.ui.refresh(); }
          else if (k === 'price') { const key = b.dataset.a + '|' + b.dataset.t; S.prices[key] = 'busy'; api.ui.refresh(); try { S.prices[key] = await get(`/price?artist=${encodeURIComponent(b.dataset.a)}&title=${encodeURIComponent(b.dataset.t)}`); } catch (er) { S.prices[key] = { error: er.message }; } api.ui.refresh(); }
          else if (k === 'booth') { S.booth = 'busy'; if (S.tab !== 'store' && S.tab !== 'wants') { S.tab = 'wants'; api.storage.set('rcTab', 'wants'); } api.ui.refresh(); try { S.booth = await get('/booth?rid=' + +b.dataset.rid); } catch (er) { S.booth = { error: er.message }; } api.ui.refresh(); }
          else if (k === 'booth-close') { S.booth = null; api.ui.refresh(); }
          else if (k === 'track') window.CadencePreview && window.CadencePreview.play(b.dataset.a, b.dataset.t);
          else if (k === 'video') { const box = b.closest('.rc-vid'), id = box && box.dataset.vid; if (id) { const P = window.CadencePodcasts; if (P && P.audio && !P.audio.paused) P.audio.pause(); box.innerHTML = `<iframe src="https://www.youtube-nocookie.com/embed/${encodeURIComponent(id)}?autoplay=1" title="Video" allow="autoplay; encrypted-media; picture-in-picture" allowfullscreen loading="lazy"></iframe>`; } }
          else if (k === 'flip') { const key = b.dataset.k; if (S.flipped.has(key)) S.flipped.delete(key); else S.flipped.add(key); b.classList.toggle('flip'); }
          else if (k === 'adding') { S.adding = +b.dataset.i; api.ui.refresh(); }
          else if (k === 'scan') scanBarcode(root);
          else if (k === 'tt-pick') { const T = S.tt; T.rec = 'busy'; api.ui.refresh(); try { T.rec = await get('/sides?rid=' + +b.dataset.rid); } catch (er) { T.rec = null; toast(er.message); } api.ui.refresh(); }
          else if (k === 'tt-back') { S.tt.rec = null; api.ui.refresh(); }
          else if (k === 'tt-spin') { const T = S.tt, rec = T.rec; if (!rec || rec === 'busy') return; const side = b.dataset.side;
            const r = await run(() => post('/spin', { rid: rec.rid, side }));
            if (r && r.ok) { toast(`${side ? 'Side ' + side : 'The whole record'} logged: ${pl(r.songs, 'song')}${r.sent ? ', sent to your scrobbler' : ''}`); T.spins = null; T.rec = null; T.res = null; T.q = ''; api.ui.refresh(); } }
        };
        root.onchange = async e => {
          const t = e.target, k = t.dataset && t.dataset.r;
          if ((k === 'tt-photo' || k === 'store-photo') && t.files && t.files[0]) {
            toast('Reading the barcode…'); const code = await readPhoto(t.files[0]).catch(() => null); t.value = '';
            if (!code) { toast('No barcode found in that photo. Try closer, or type it'); return; }
            if (k === 'tt-photo') ttFind(code); else { S.storeQ = code; const f = root.querySelector('[data-r=store-form]'); if (f) { f.elements.q.value = code; f.requestSubmit(); } }
            return;
          }
          if (k === 'move') { await run(() => post('/move', { iid: +t.dataset.iid, rid: +t.dataset.rid, to: +t.value }), 'Moved to ' + t.selectedOptions[0].textContent); if (S.pull && S.pull.record && S.pull.record.iid === +t.dataset.iid) S.pull.record.folder = +t.value; drop('shelf', 'ov'); }
          else if (k === 'note') { await run(() => post('/note', { iid: +t.dataset.iid, rid: +t.dataset.rid, field: t.dataset.field, value: t.value }), 'Saved on Discogs'); drop('shelf', 'year'); }
        };
        root.oninput = e => { const t = e.target; if (t.dataset && t.dataset.r === 'q') { S.q = t.value; clearTimeout(S.qT); S.qT = setTimeout(() => api.ui.refresh(), 200); } };
        root.onsubmit = async e => {
          e.preventDefault(); const f = e.target, k = f.dataset.r, v = n => (f.elements[n] ? f.elements[n].value.trim() : '');
          if (k === 'tt-form') { const q = v('q'); if (q) ttFind(q); return; }
          if (k === 'crate-form') { const n = v('crate'); if (!n) return; await run(() => post('/crate', { name: n }), `Made the crate ${n}`); drop('ov'); }
          else if (k === 'top-form') { const t = v('top').replace(',', '.'); await run(() => post('/top', { rid: +f.dataset.rid, top: t ? +t : 0 }), t ? 'Top price saved on Discogs' : 'Top price cleared'); drop('wants'); }
          else if (k === 'store-form') { S.storeQ = v('q'); S.sticker = v('sticker'); if (!S.storeQ) return; S.store = 'busy'; S.adding = null; api.ui.refresh(); const digits = /^[\d\s-]{8,14}$/.test(S.storeQ);
            try { S.store = await get(`/lookup?${digits ? 'barcode' : 'q'}=${encodeURIComponent(S.storeQ)}${digits ? '&q=' + encodeURIComponent(S.storeQ) : ''}&sticker=${encodeURIComponent(S.sticker.replace(',', '.'))}`); } catch (er) { S.store = { error: er.message }; } api.ui.refresh(); }
          else if (k === 'add-form') { const found = v('found'); if (found) api.storage.set('rcFound', found);
            const r = await run(() => post('/add', { rid: +f.dataset.rid, paid: v('paid').replace(',', '.'), found }));
            if (r && r.ok) { toast(r.missingFields && r.missingFields.length ? `Added. Make the ${r.missingFields.join(' and ')} field on discogs.com to keep that too` : 'Added to your records on Discogs'); S.adding = null; if (S.store && S.store.results) S.store.results.forEach(x => { if (x.rid === +f.dataset.rid) { x.ownThis = true; x.ownIt = true; } }); drop('ov', 'shelf'); api.ui.refresh(); } }
        };
      }
      // a crate as a play queue: your own songs in full, previews for the rest
      const playMix = list => {
        const P = window.CadencePodcasts, PV = window.CadencePreview; if (!P) return;
        const own = list.filter(x => x.file);
        if (own.length === list.length || !PV) { playFiles({ record: { artist: list[0].artist, cover: list[0].cover }, files: own.map(x => x.file) }); toast(`Playing ${pl(own.length, 'song')} from this crate`); return; }
        PV.playAll(list.map(x => ({ artist: x.artist, title: x.title }))); toast(`Playing a song from each of ${pl(list.length, 'record')}`);
      };
      // the camera's barcode reader, where the browser has one (Chrome on Android; not Safari yet)
      async function scanBarcode(root) {
        const v = root.querySelector('.rc-cam'); if (!v) return;
        let stream; try { stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment' } }); } catch (e) { toast('The camera needs the https address and your OK'); return; }
        v.hidden = false; v.srcObject = stream; await v.play().catch(() => {});
        const det = new window.BarcodeDetector({ formats: ['ean_13', 'upc_a', 'upc_e', 'ean_8'] }); const t0 = Date.now();
        const stop = () => { stream.getTracks().forEach(t => t.stop()); v.hidden = true; };
        const tick = async () => {
          if (Date.now() - t0 > 30000) { stop(); toast('No barcode seen. Try typing it'); return; }
          try { const c = await det.detect(v); if (c && c[0]) { stop(); S.storeQ = c[0].rawValue; const f = root.querySelector('[data-r=store-form]'); if (f) { f.elements.q.value = S.storeQ; f.requestSubmit(); } return; } } catch (e) {}
          requestAnimationFrame(tick);
        };
        tick();
      }
    },
  });

  const css = document.createElement('style');
  css.textContent = `.rc{max-width:960px;display:flex;flex-direction:column;gap:12px}
    .rc-in{display:flex;flex-direction:column;gap:12px}.rc-sum{margin:0}
    .rc-card{background:var(--card);border:1px solid var(--line);border-radius:var(--r);padding:14px 16px;display:flex;flex-direction:column;gap:8px}
    .rc-card h3{margin:0;font-size:16px}.rc-card h4{margin:6px 0 0;font-size:14px}.rc-card p{margin:0}
    .rc-row{display:flex;flex-wrap:wrap;gap:8px;align-items:center}.rc-between{justify-content:space-between}
    .rc-small{font-size:12px}.rc-facts{list-style:none;margin:4px 0;padding:0;display:flex;flex-direction:column;gap:2px}.rc-big{font-size:22px;font-weight:600}
    .rc-cv{width:48px;height:48px;border-radius:6px;object-fit:cover;flex:none;background:var(--hover,rgba(0,0,0,.06))}
    .rc-cv.big{width:132px;height:132px;border-radius:10px}.rc-nocv{display:inline-block}
    .rc-pull{flex-direction:row;align-items:center;justify-content:space-between;gap:16px}.rc-pull.on{align-items:flex-start;justify-content:flex-start}
    .rc-pi{flex:1;min-width:0;display:flex;flex-direction:column;gap:5px}.rc-pt{font-size:18px}
    .rc-stars{display:inline-flex;gap:0}.rc-star{background:none;border:0;padding:3px;cursor:pointer;color:var(--muted);opacity:.55}
    .rc-star.on{color:var(--accent);opacity:1}.rc-star.on svg{fill:currentColor}
    .rc-chart{width:100%;height:120px;display:block}.rc-band{fill:var(--accent);opacity:.14}.rc-line{fill:none;stroke:var(--accent);stroke-width:2;vector-effect:non-scaling-stroke}
    .rc-axis{display:flex;justify-content:space-between;font-size:11px}
    .rc-new .inp{flex:1;min-width:180px}.rc-q{max-width:260px}
    .rc-grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(112px,1fr));gap:10px}
    .rc-tile{background:none;border:0;padding:4px;border-radius:8px;text-align:left;cursor:pointer;display:flex;flex-direction:column;gap:3px;color:inherit;font:inherit;min-width:0}
    .rc-tile:hover,.rc-tile.on{background:var(--hover,rgba(0,0,0,.05))}.rc-tile .rc-cv{width:100%;height:auto;aspect-ratio:1}
    .rc-tt{font-size:13px;font-weight:500;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}.rc-ta{font-size:12px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
    .rc-open{flex-direction:row;gap:14px;align-items:flex-start;margin-top:6px}
    .rc-list{list-style:none;margin:0;padding:0;display:flex;flex-direction:column;gap:2px}
    .rc-li{display:flex;gap:10px;align-items:center;padding:6px;border-radius:8px}.rc-li:hover{background:var(--hover,rgba(0,0,0,.04))}
    .rc-act{display:flex;flex-wrap:wrap;gap:6px;align-items:center;justify-content:flex-end;flex:none;max-width:50%}
    .rc-n{min-width:3.2em;text-align:right;font-variant-numeric:tabular-nums;color:var(--muted);font-size:13px}
    .rc-top{display:flex;gap:4px;align-items:center}.rc-top .inp{width:5.5em}
    .rc-good{color:var(--accent)}
    .rc-tracks{margin:0;padding-left:1.4em;columns:2;column-gap:20px}.rc-tracks li{break-inside:avoid}
    .rc-tr{background:none;border:0;padding:3px 0;cursor:pointer;color:inherit;font:inherit;display:inline-flex;gap:6px;align-items:center;text-align:left}
    .rc-vids{display:grid;grid-template-columns:repeat(auto-fill,minmax(260px,1fr));gap:10px}.rc-vid iframe{width:100%;aspect-ratio:16/9;border:0;border-radius:8px}
    .rc-run summary{cursor:pointer;padding:4px 0}
    .rc-store .inp:first-child{flex:1;min-width:200px}.rc-store .inp.sm{width:8em}
    .rc-cam{width:100%;max-width:420px;border-radius:10px}
    .rc-photo{cursor:pointer;display:inline-flex;gap:6px;align-items:center}.rc-tl{margin:6px 0 0;padding-left:1.4em;columns:2;column-gap:24px}.rc-tt{align-items:flex-start}
    .rc-verdict{font-size:13px;margin:2px 0}.rc-verdict.find{color:var(--accent);font-weight:600}
    .rc-pack{display:grid;grid-template-columns:repeat(auto-fill,minmax(150px,1fr));gap:12px;perspective:900px}
    .rc-holo{position:relative;height:230px;border:0;padding:0;background:none;cursor:pointer;transform-style:preserve-3d;transition:transform .5s ease;font:inherit;color:inherit}
    .rc-holo.flip{transform:rotateY(180deg)}
    .rc-face{position:absolute;inset:0;border-radius:12px;padding:10px;display:flex;flex-direction:column;gap:5px;backface-visibility:hidden;-webkit-backface-visibility:hidden;overflow:hidden;
      background:var(--card);border:1px solid var(--line);text-align:left}
    .rc-face::after{content:'';position:absolute;inset:0;pointer-events:none;background:linear-gradient(115deg,transparent 30%,rgba(255,120,220,.16) 42%,rgba(120,220,255,.18) 50%,rgba(255,240,140,.16) 58%,transparent 70%);background-size:250% 250%;background-position:100% 0;transition:background-position .8s ease;mix-blend-mode:screen}
    .rc-holo:hover .rc-face::after,.rc-holo:focus-visible .rc-face::after{background-position:0 100%}
    .rc-front .rc-cv{width:100%;height:auto;aspect-ratio:1;border-radius:8px}
    .rc-back{transform:rotateY(180deg);justify-content:center}.rc-hl{font-size:11px;letter-spacing:.06em;text-transform:uppercase;color:var(--muted)}.rc-line{font-size:14px}
    @media (prefers-reduced-motion: reduce){.rc-holo{transition:none}.rc-face::after{transition:none}}
    @media (max-width:640px){.rc-pull,.rc-open{flex-direction:column}.rc-act{max-width:none;justify-content:flex-start}.rc-li{flex-wrap:wrap}.rc-tracks{columns:1}.rc-cv.big{width:100%;height:auto;aspect-ratio:1;max-width:320px}}`;
  document.head.appendChild(css);
})();
