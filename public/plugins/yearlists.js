/* Year-end lists (2026-12-08): every best-of list the music sites publish, gathered whole (services/yearlists.js), and
   checked against what Stereo already knows: which records the most sites picked, which ones KEXP played before anyone,
   the picks no station played at all, and which you already have. Each pick as the site printed it, credited and
   linked; the dates and counts are KEXP's playlist, the stations' and Billboard's, never a guess. */
(() => {
  const E = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const longDay = d => d ? new Date(String(d).slice(0, 10) + (String(d).length === 7 ? '-15' : '') + 'T12:00:00Z').toLocaleDateString('en-CA', { year: 'numeric', month: 'long', ...(String(d).length > 7 ? { day: 'numeric' } : {}), timeZone: 'UTC' }) : '';
  const TABS = [['most', 'Most listed'], ['rank', 'By Album of the Year'], ['called', 'Who called it'], ['you', 'You and the critics'], ['canon', 'All time'], ['first', 'KEXP had it first'], ['unplayed', 'No station played'], ['charted', 'Charted too'], ['lists', 'Every list'], ['sites', 'Sites']];
  Cadence.registerPlugin({
    id: 'yearlists', name: 'Year-end lists', version: '1.0.0', category: 'Music', color: '#6a7a5a',
    icon: '<path d="M8 6h13M8 12h13M8 18h13"/><path d="M3 6h.01M3 12h.01M3 18h.01"/>',
    tagline: "Every site's best-of lists in one place, checked against KEXP, the stations and your library.",
    description: "The year-end lists from the music sites, gathered whole: what the most sites picked, what KEXP played first, what no station touched, and what you already have.",
    setup(api) {
      const S = { decade: null, canon: null, cOwned: null, tab: api.storage.get('ylTab') || 'most', year: null, data: null, loading: false, owned: null, msg: '' };
      const load = () => {
        if (S.loading) return; S.loading = true;
        fetch('api/radio/year-lists' + (S.year ? '?year=' + S.year : '')).then(r => r.ok ? r.json() : { error: true }).catch(() => ({ error: true }))
          .then(v => { S.data = v; S.loading = false; if (!S.year && v.year) S.year = v.year; S.owned = null; ownedCheck(); if (api.ui.currentRoute() === 'view-yearlists') api.ui.refresh(); });
      };
      const ownedCheck = () => {
        const all = (S.data && S.data.all) || []; if (!all.length) return;
        ownedFetch({ method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ items: all.map(g => ({ artist: g.artist, title: g.title, kind: g.kind })) }) })
          .then(r => r.ok ? r.json() : {}).catch(() => ({})).then(v => { S.owned = v; if (api.ui.currentRoute() === 'view-yearlists') api.ui.refresh(); });
      };
      const post = (path, body) => fetch(path, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }).then(r => r.json().catch(() => ({}))).catch(() => ({ error: 'No answer' }));
      // the music side answers 503 for a few seconds while it starts (after an update): try once more, quietly
      const ownedFetch = (u, o) => fetch('api/radio/year-lists/owned', o).then(r => r.status === 503 ? new Promise(ok => setTimeout(ok, 4000)).then(() => fetch('api/radio/year-lists/owned', o)) : r);
      const canonLoad = () => {
        if (S.cLoading) return; S.cLoading = true; const dec = S.decade || null;
        fetch('api/radio/year-lists/canon' + (dec ? '?decade=' + dec : '')).then(r => r.ok ? r.json() : { error: true }).catch(() => ({ error: true }))
          .then(v => { S.cLoading = false; v.decade = dec; S.canon = v; S.cOwned = null; if (api.ui.currentRoute() === 'view-yearlists') api.ui.refresh();
            if (v.rows && v.rows.length) ownedFetch({ method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ items: v.rows.slice(0, 300).map(r => ({ artist: r.artist, title: r.title, kind: 'albums' })) }) })
              .then(r => r.ok ? r.json() : {}).catch(() => ({})).then(o => { S.cOwned = o; if (api.ui.currentRoute() === 'view-yearlists') api.ui.refresh(); }); });
      };
      const playsOf = (o, a, t) => { const v = o && window.CadenceSongKey && o[window.CadenceSongKey.songKey(a, t)]; return v && v.plays ? v.plays : 0; };
      const cHave = r => !!(S.cOwned && window.CadenceSongKey && S.cOwned[window.CadenceSongKey.songKey(r.artist, r.title)]);
      const have = g => !!(S.owned && window.CadenceSongKey && S.owned[window.CadenceSongKey.songKey(g.artist, g.title)]);
      // each list it's on: the site, the list's own name (shortened), its number there
      const short = t => { t = String(t || '').replace(/\s*[|–—-]\s*[^|–—-]*$/, '').trim(); return t.length > 44 ? t.slice(0, 42) + '…' : t; };
      const rankChip = g => g.rank ? `<a href="${E(g.rank.url)}" target="_blank" rel="noopener" class="yl-on yl-rk" title="Album of the Year's ranking of every publication's list">Album of the Year #${g.rank.pos}</a>` : '';
      const where = g => rankChip(g) + g.on.map(o => `<a href="${E(o.url)}" target="_blank" rel="noopener" class="yl-on" title="${E(o.list || '')}${/\/spreadsheets\/d\//.test(o.url) ? ' (from the Top Albums Mega List)' : ''}">${E(o.siteName)}${o.list ? ': ' + E(short(o.list)) : ''}${o.pos != null ? ' #' + o.pos : ''}</a>`).join('');
      const facts = g => {
        const f = [];
        if (g.kexp && g.kexp.first) f.push(`KEXP first played it ${E(longDay(g.kexp.first))} (${g.kexp.n.toLocaleString('en-CA')} play${g.kexp.n === 1 ? '' : 's'})`);
        else if (g.kexp && g.kexp.artistFirst) f.push(`KEXP first played ${E(g.artist)} ${E(longDay(g.kexp.artistFirst))}`);
        if (g.stations) f.push(`${g.stations.song ? 'Other stations from' : 'The artist on other stations from'} ${E(longDay(g.stations.first))} (${E(g.stations.station)}${g.stations.stations > 1 ? ` and ${g.stations.stations - 1} more` : ''})`);
        if (g.radar) f.push(`Radar spotted ${E(g.artist)} ${E(longDay(g.radar))}`);
        if (g.chart) f.push(`${E(g.chart.chart)}: peaked at #${g.chart.peak}${g.chart.first ? `, from ${E(longDay(g.chart.first))}` : ''}`);
        for (const c of (g.charts || []).slice(0, 3)) f.push(`${E(c.chart)}: peaked at #${c.peak}`);
        if (g.pitchfork) f.push(g.pitchfork.url ? `<a href="${E(g.pitchfork.url)}" target="_blank" rel="noopener">Pitchfork ${E(g.pitchfork.score)}</a>` : `Pitchfork ${E(g.pitchfork.score)}`);
        if (have(g)) { const n = playsOf(S.owned, g.artist, g.title); f.push(`<b>You have it</b>${n ? ` · played ${n.toLocaleString()} time${n === 1 ? '' : 's'}` : ''}`); }
        return f.length ? `<div class="yl-f muted">${f.join(' · ')}</div>` : '';
      };
      const row = (g, i) => `<li class="yl-r"><span class="yl-n">${i + 1}</span>${(window.CadenceRow ? window.CadenceRow(g.artist, g.title, g.kind === 'songs' ? 'song' : 'album', 'year-end lists') : '')}<div class="yl-b">
          <div>${g.kind === 'songs' ? `<a href="#view-song" data-song="${E(g.title)}" data-song-artist="${E(g.artist)}"><b>${E(g.title)}</b></a>` : `<b>${E(g.title)}</b>`} <span class="muted">· <a href="#" data-artist="${E(g.artist)}">${E(g.artist)}</a>${g.extra ? ' · ' + E(g.extra) : ''}${g.kind === 'albums' ? ' · album' : g.kind === 'songs' ? ' · song' : ''}</span></div>
          <div class="yl-w">${g.sites > 1 ? `<span class="yl-c">${g.sites} publications</span>` : ''}${where(g)}</div>${facts(g)}</div></li>`;
      const listOf = (rows, empty, note = '') => rows && rows.length ? `${note ? `<p class="muted yl-note">${note}</p>` : ''}<ol class="yl-l">${rows.map(row).join('')}</ol>${rows.some(g => g.kind === 'songs') ? `<p><button class="btn sm" data-yl="play">${api.ui.icon('play')}Play the songs</button>${window.CadenceND && window.CadenceND.on ? ' <button class="btn sm ghost" data-yl="nd">Save the songs to Navidrome</button>' : ''}</p>` : ''}` : `<p class="muted">${empty}</p>`;
      // the gathering, on this page (user, 2026-12-10: "where the album of the year jobs and how can i kick that off and
      // view progress"): the three jobs that fill it, what each is doing, Run now; checked every few seconds while one works
      const YJ = [['year-lists', 'Reading the sites (Album of the Year, Pitchfork, Stereogum and the rest)'], ['yl-megalist', 'The Top Albums Mega List (dozens of publications)'], ['yl-canon', 'The all-time lists (Album List of Lists)']];
      const jobsLoad = () => fetch('api/radar/jobs', { cache: 'no-store' }).then(r => r.ok ? r.json() : []).catch(() => []).then(l => {
        const jobs = (Array.isArray(l) ? l : []).filter(j => YJ.some(y => y[0] === j.name)), was = S.jobsSig;
        S.jobs = jobs; S.jobsAt = Date.now();
        S.jobsSig = JSON.stringify(jobs.map(j => [j.name, j.state, j.soon, j.progress && [j.progress.done, j.progress.total, j.progress.what], j.last && j.last.at, j.next]));
        clearTimeout(S.jobsT); if (jobs.some(j => j.state === 'running' || j.soon)) S.jobsT = setTimeout(() => { if (api.ui.currentRoute() === 'view-yearlists') jobsLoad(); }, 6000);
        // redraw only when something about the jobs changed (2026-12-10: "a weird refresh happening on pages")
        if (S.jobsSig !== was && api.ui.currentRoute() === 'view-yearlists') api.ui.refresh(); });
      const jAgo = t => { const m = Math.round((Date.now() - t) / 60e3); return m < 1 ? 'just now' : m < 60 ? m + ' min ago' : m < 1440 ? Math.round(m / 60) + ' h ago' : Math.round(m / 1440) + ' d ago'; };
      const jUntil = t => { const m = Math.round((t - Date.now()) / 60e3); return m < 1 ? 'in a moment' : m < 60 ? `in about ${m} min` : m < 1440 ? `in about ${Math.round(m / 60)} h` : `in about ${Math.round(m / 1440)} d`; };
      const jobsHtml = () => {
        if (!S.jobs) return '';
        if (!S.jobs.length) return `<p class="muted yl-jn">The jobs that gather the lists aren't running in this copy of Stereo yet. Once the box has updated (0.13.76 or later), they show here.</p>`;
        return `<details class="yl-jobs"${S.jobsOpen || S.jobs.some(j => j.state === 'running') ? ' open' : ''}><summary>${api.ui.icon('clock')} Gathering the lists${S.jobs.some(j => j.state === 'running') ? ' · working now' : ''}</summary><ul>${YJ.map(([id, name]) => { const j = S.jobs.find(x => x.name === id); if (!j) return '';
          const p = j.progress, pct = p && p.total ? Math.min(100, Math.floor((p.done || 0) / p.total * 100)) : null;
          const now = j.state === 'running' ? `Working now${p && p.what ? ': ' + E(p.what) : ''}${p && p.total ? ` · ${p.done || 0} of ${p.total} ${E(p.unit || '')}` : ''}`
            : j.soon ? 'Starting in a moment' : j.state === 'paused' ? 'Paused (Background work)' : j.last ? `Last ran ${jAgo(j.last.at)}${j.last.note ? ': ' + E(j.last.note) : ''}${j.last.ok === false && j.last.error ? ` · didn't work: ${E(j.last.error)}` : ''}` : 'Not run yet';
          return `<li><div><b>${E(name)}</b><span class="muted">${now}${j.next && j.state !== 'running' && !j.soon ? ` · next ${jUntil(j.next)}` : ''}</span>${pct != null && j.state === 'running' ? `<div class="yl-jb"><i style="width:${pct}%"></i></div>` : ''}</div>
            <button class="btn sm" data-yl-run="${E(id)}" ${j.state === 'running' || j.soon ? 'disabled' : ''}>${api.ui.icon('play')} Run now</button></li>`; }).join('')}</ul>
          <p class="muted yl-jn">Pages behind a browser check go through FlareSolverr; <a href="#view-jobs">Background work</a> has its log.</p></details>`;
      };
      const years = () => { const n = new Date(), y = n.getMonth() >= 5 ? n.getFullYear() : n.getFullYear() - 1; return [y, y - 1, y - 2]; };
      const shown = () => { const d = S.data || {}; return S.tab === 'you' ? d.consensus : S.tab === 'most' ? d.consensus : S.tab === 'rank' ? d.byRank : S.tab === 'first' ? d.calledIt : S.tab === 'unplayed' ? d.unplayed : S.tab === 'charted' ? d.charted : null; };
      // a list you bring in yourself: pasted, or a page saved from a site that won't let Stereo read it (2026-12-10)
      const bringHtml = () => `<details class="yl-bring"${S.bringOpen ? ' open' : ''}><summary><b>Add a list yourself</b> <span class="muted">· paste one, or a page you saved from a site that blocks Stereo</span></summary>
          <form id="yl-bring" class="yl-bf">
            <div class="yl-row"><input class="inp" name="pub" placeholder="Publication, e.g. Treble" aria-label="Publication" required><input class="inp" name="title" placeholder="The list's name, e.g. Top 50 Albums of ${E(S.year || '')}" aria-label="List name">
              <select class="inp" name="kind" aria-label="Albums or songs"><option value="">Albums or songs</option><option value="albums">Albums</option><option value="songs">Songs</option></select></div>
            <input class="inp" name="url" type="url" placeholder="Link to the list (for the credit, optional)" aria-label="Link to the list">
            <textarea class="inp" name="text" rows="6" placeholder="Paste the list here, one pick per line, e.g.
1. Artist – Album" aria-label="The list"></textarea>
            <div class="yl-row"><label class="muted yl-sm">Or a saved page (.html) <input type="file" name="file" accept=".html,.htm,.txt,text/html,text/plain"></label><button class="btn">Add the list</button></div>
          </form></details>`;
      const sitesHtml = d => bringHtml() + `<form class="yl-add" id="yl-add"><input class="inp" name="url" type="url" placeholder="A site's best-of page or year-in-review index" aria-label="Site address" required><input class="inp" name="name" placeholder="Name (optional)" aria-label="Site name"><button class="btn">Add the site</button></form>
          ${S.msg ? `<p class="muted">${E(S.msg)}</p>` : ''}
          <ul class="yl-s">${(d.sitesList || []).map(s => `<li><div><b>${E(s.name)}</b> <span class="muted">· ${s.lists} list${s.lists === 1 ? '' : 's'} read${s.todo ? `, ${s.todo} waiting` : ''}${s.last ? ` · last looked ${E(new Date(s.last).toLocaleDateString('en-CA', { month: 'short', day: 'numeric' }))}` : ' · not looked at yet'}${s.off ? ' · left out' : ''}</span>${s.note ? `<div class="muted yl-sm">${E(s.note)}</div>` : ''}<div class="muted yl-sm">${s.start.map(u => E(u.replace(/^list:/, ''))).join('<br>')}</div></div>
            <span class="yl-sb"><button class="btn sm ghost" data-yl="${s.off ? 'on' : 'off'}" data-id="${E(s.id)}">${s.off ? 'Include' : 'Leave out'}</button>${s.mine ? ` <button class="btn sm ghost" data-yl="remove" data-id="${E(s.id)}">Remove</button>` : ''}</span></li>`).join('')}</ul>
          <p><button class="btn sm ghost" data-yl="look">Look for new lists now</button> <button class="btn sm ghost" data-yl="step">Read a few lists now</button></p>
          ${(d.other || []).length ? `<h3>Pages that didn't give a list</h3><ul class="yl-s">${d.other.map(o => `<li><div><a href="${E(o.url)}" target="_blank" rel="noopener">${E(o.title || o.url)}</a> <span class="muted">· ${E(o.siteName)} · ${o.status === 'todo' ? 'waiting to be read' : o.status === 'failed' ? "couldn't be read" + (o.note ? ` (${E(o.note)})` : '') : o.note ? 'left out: ' + E(o.note) : 'no list found on it'}</span></div>${o.status !== 'todo' ? `<button class="btn sm ghost" data-yl="again" data-url="${E(o.url)}">Read again</button>` : ''}</li>`).join('')}</ul>` : ''}`;
      const listsHtml = () => {
        const L = S.lists; if (!L) { fetch('api/radio/year-lists/lists?year=' + (S.year || '')).then(r => r.json()).catch(() => ({ lists: [] })).then(v => { S.lists = v; api.ui.refresh(); }); return '<p class="muted">Looking…</p>'; }
        if (!L.lists.length) return '<p class="muted">No lists read yet.</p>';
        return L.lists.map(l => `<details class="yl-d"><summary><b>${E(l.title || l.url)}</b> <span class="muted">· ${E(l.siteName)} · ${l.picks.length} pick${l.picks.length === 1 ? '' : 's'}${l.ranked ? '' : ', in no order'}</span></summary>
          <p class="muted yl-sm">${/\/spreadsheets\/d\//.test(l.url) ? `${E(l.siteName)}'s picks, as gathered in <a href="${E(l.url)}" target="_blank" rel="noopener">the Top Albums Mega List</a> (a public Google Sheet)` : `<a href="${E(l.url)}" target="_blank" rel="noopener">The list on ${E(l.siteName)}</a>`}${l.how && l.how !== 'page' ? ` · read with the ${E(l.how)}` : ''}</p>
          <ol class="yl-l yl-plain">${l.picks.map((p, i) => `<li><span class="yl-n">${p.pos ?? i + 1}</span><div><b>${E(p.title)}</b> <span class="muted">· ${E(p.artist)}${p.extra ? ' · ' + E(p.extra) : ''}</span></div></li>`).join('')}</ol></details>`).join('');
      };
      api.views.add({ id: 'yearlists', group: 'music', order: 35, title: 'Year-end lists', icon: '🏆', subtitle: "Every site's best of the year", wide: true, render: el => {
        if (!S.data && !S.loading) load();
        const d = S.data;
        const head = d && !d.error ? `<p class="muted">${d.lists} list${d.lists === 1 ? '' : 's'} from ${d.sites} publication${d.sites === 1 ? '' : 's'}, ${d.picks.toLocaleString('en-CA')} different picks${(d.rankings || []).length ? `, and Album of the Year's ranking beside them` : ''}.</p>` : '';
        let body;
        if (!d) body = '<p class="muted">Looking…</p>';
        else if (d.error) body = '<p class="muted">The lists aren\'t available right now.</p>';
        else if (S.tab === 'sites') body = sitesHtml(d);
        else if (S.tab === 'lists') body = listsHtml();
        else if (!d.lists) body = `<p class="muted">No lists read yet. They're gathered in the background through the day; <a href="#" data-yl-tab="sites">Sites</a> shows how it's going.</p>`;
        else if (S.tab === 'called') {
          // Who called it (2026-12-10): who played or charted each record on two or more lists first, and a tally
          const w = d.whoCalled || { picks: [], board: [] }, gapTxt = n => n < 14 ? `${n} day${n === 1 ? '' : 's'}` : n < 61 ? `${Math.round(n / 7)} weeks` : `${Math.round(n / 30.44)} months`;
          body = !w.picks.length ? '<p class="muted">None of the records on two or more lists has been played or charted where Stereo keeps a history yet.</p>'
            : `<p class="muted">For each record on two or more lists: who played or charted that exact record first, among KEXP's DJs, the stations in Station histories and the charts (college radio among them). Only what Stereo has saved counts, so a station whose history here starts later can't be first.</p>
              <h4 class="rd-h">First most often</h4><ol class="yl-board">${w.board.map(b => `<li><b>${E(b.who)}</b> <span class="muted">${E(b.where === 'KEXP DJ' ? 'on KEXP' : b.where === 'chart' ? 'chart' : b.where === 'station' ? 'station' : '')} · first on ${b.n} · ${b.picks.map(E).join(', ')}${b.n > b.picks.length ? '…' : ''}</span></li>`).join('')}</ol>
              <h4 class="rd-h">Each record</h4><ol class="yl-l">${w.picks.map(x => `<li class="yl-r"><div class="yl-b"><div><b>${E(x.title)}</b> <span class="muted">· ${E(x.artist)} · on ${x.sites} lists</span></div>
                <div class="yl-f muted">First: <b>${E(x.first.who)}</b>${x.first.where === 'KEXP DJ' ? ' on KEXP' : ''}, ${E(longDay(x.first.date))}${x.next ? ` · ${gapTxt(x.next.days)} before ${E(x.next.who)}` : ' · nobody else here yet'}</div></div></li>`).join('')}</ol>`;
        }
        else if (S.tab === 'canon') {
          // All time (2026-12-10): the Album List of Lists sheet, the great all-time lists side by side, and which you have
          const C = S.canon;
          if (!C || C.decade !== S.decade) { body = api.ui.skeleton(4, 'Getting the all-time lists'); canonLoad(); }
          else if (C.error || !C.total) body = `<p class="muted">The all-time lists haven't been read yet. They come from <a href="${E(C.url || '')}" target="_blank" rel="noopener">the Album List of Lists</a> (a Google Sheet by Reddit user u/PMc1579), read once a month in the background.</p>`;
          else {
            const short = { rs: 'Rolling Stone', nme: 'NME', dimery: '1001 Albums', moon: '1,000 Recordings', guardian: 'The Guardian 1000', larkin94: "Larkin '94", larkin98: "Larkin '98", larkin00: "Larkin '00", larkinGenre: 'Larkin genre' };
            const top = C.rows.slice(0, 100), yes = S.cOwned ? top.filter(cHave).length : null;
            body = `<p class="muted yl-note">From <a href="${E(C.url)}" target="_blank" rel="noopener">${E(C.credit)}</a>: ${C.total.toLocaleString('en-CA')} albums across Rolling Stone's 500 (2020), NME's 500 (2013), Colin Larkin's Top 1000 (1994, 1998, 2000), and the 1001 Albums, 1,000 Recordings and Guardian 1000 books, which number their albums without ranking them. Ordered by how many of the lists an album is on (the sheet's count), then by how high the ranked lists put it. <button class="btn sm ghost" data-crate="canon">${(window.CadenceIcon ? window.CadenceIcon('gallery-horizontal') : '')} Flip through</button></p>
              <div class="yl-top"><label>Decade <select class="inp" id="yl-dec" aria-label="Decade"><option value="">All</option>${C.decades.map(x => `<option value="${x}"${+S.decade === x ? ' selected' : ''}>${x}s</option>`).join('')}</select></label>
              ${yes != null ? `<span class="yl-you"><b>You have ${yes} of ${S.decade ? `the ${S.decade}s'` : 'the'} top ${top.length}.</b> <span class="muted">Navidrome and your Discogs shelf.</span></span>` : ''}</div>
              <ol class="yl-l">${C.rows.slice(0, 300).map(r => `<li class="yl-r"><span class="yl-n">${r.place}</span>${(window.CadenceRow ? window.CadenceRow(r.artist, r.title, 'album', 'all-time lists') : '')}<div class="yl-b">
                <div><b>${E(r.title)}</b> <span class="muted">· <a href="#" data-artist="${E(r.artist)}">${E(r.artist)}</a>${r.year ? ' · ' + r.year : ''}</span>${cHave(r) ? ` <b class="yl-own">You have it${playsOf(S.cOwned, r.artist, r.title) ? ` · played ${playsOf(S.cOwned, r.artist, r.title).toLocaleString()} time${playsOf(S.cOwned, r.artist, r.title) === 1 ? '' : 's'}` : ''}</b>` : ''}</div>
                <div class="yl-w"><span class="yl-c">on ${r.n} list${r.n === 1 ? '' : 's'}</span>${r.lists.map(l => `<span class="yl-on" title="${E(l.list)}">${E(short[l.id] || l.list)}${l.pos != null ? ' #' + l.pos : ''}</span>`).join('')}</div></div></li>`).join('')}</ol>
              ${C.shown > 300 ? `<p class="muted">The first 300 of ${C.shown.toLocaleString('en-CA')}; the rest are on <a href="${E(C.url)}" target="_blank" rel="noopener">the sheet</a>.</p>` : ''}`;
          }
        }
        else if (S.tab === 'you') {
          // You and the critics (2026-12-10): the most-listed records you have (Navidrome or your Discogs shelf) and the ones you don't yet
          const top = (d.consensus || []).slice(0, 100);
          if (!top.length) body = '<p class="muted">No record is on two or more lists yet this year.</p>';
          else if (!S.owned) body = api.ui.skeleton(3, 'Checking your music');
          else { const yes = top.filter(have), no = top.filter(g => !have(g));
            const played = yes.filter(g => playsOf(S.owned, g.artist, g.title)); yes.sort((a, b) => playsOf(S.owned, b.artist, b.title) - playsOf(S.owned, a.artist, a.title));
            body = `<p class="yl-you"><b>You have ${yes.length} of the ${top.length} most-listed records${played.length ? `, and you've played ${played.length} of them` : ''}.</b> <span class="muted">Checked against your Navidrome library (plays from any app) and your Discogs shelf.</span></p>
              ${yes.length ? `<h4 class="rd-h">Yours, and on the lists</h4><ol class="yl-l">${yes.map(row).join('')}</ol>` : ''}
              ${no.length ? `<h4 class="rd-h">Everyone loved, not yours yet</h4><ol class="yl-l">${no.slice(0, 40).map(row).join('')}</ol>` : ''}`; }
        }
        else if (S.tab === 'rank') body = listOf(d.byRank, "Album of the Year's ranking hasn't been read for this year. If the site asked for a browser check, Sites says so.", "Album of the Year's ranking, made from every publication's list, in its order. Shown beside the picks, not counted as one more list.");
        else body = S.tab === 'most' ? listOf(d.consensus, 'Nothing is on more than one list yet.', `On more than one list, the most publications first. Each publication counts once. <button class="btn sm ghost" data-crate="year">${(window.CadenceIcon ? window.CadenceIcon('gallery-horizontal') : '')} Flip through</button>`)
          : S.tab === 'first' ? listOf(d.calledIt, 'Nothing here yet.', `Picks KEXP played before ${d.year}, or before any other station Stereo follows. Oldest first.`)
          : S.tab === 'unplayed' ? listOf(d.unplayed, 'Every pick was played somewhere.', 'Picks that neither KEXP nor the other stations Stereo follows have played.')
          : listOf(d.charted, 'None of the picks reached the charts Stereo keeps.', 'Picks that also made the charts: Billboard, the UK charts (indie and vinyl too), Spotify and college radio.');
        el.innerHTML = `<div class="yl">
          <div class="yl-top"><label>Year <select class="inp" id="yl-y" aria-label="Year">${years().map(y => `<option${y === S.year ? ' selected' : ''}>${y}</option>`).join('')}</select></label>${head}</div>
          ${jobsHtml()}
          <div class="kx-chips yl-t" role="tablist">${TABS.map(([id, t]) => `<button class="kx-chip${S.tab === id ? ' on' : ''}" role="tab" aria-selected="${S.tab === id}" data-yl-tab="${id}">${t}</button>`).join('')}</div>
          ${body}</div>`;
        const dec = el.querySelector('#yl-dec'); if (dec) dec.onchange = () => { S.decade = dec.value ? +dec.value : null; canonLoad(); api.ui.refresh(); };
        if (!S.jobs || Date.now() - (S.jobsAt || 0) > 30e3) { if (!S.jobsBusy) { S.jobsBusy = true; jobsLoad().finally(() => { S.jobsBusy = false; }); } }
        el.querySelectorAll('details.yl-jobs').forEach(d => d.ontoggle = () => { S.jobsOpen = d.open; });
        el.querySelectorAll('[data-yl-run]').forEach(b => b.onclick = async () => { b.disabled = true;
          const r = await fetch('api/radar/jobs/' + encodeURIComponent(b.dataset.ylRun), { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ action: 'run' }) }).catch(() => null);
          api.ui.toast(r && r.ok ? 'Started. Progress shows here as it goes.' : "Couldn't start it just now"); S.jobsOpen = true; setTimeout(jobsLoad, 800); });
        const y = el.querySelector('#yl-y'); if (y) y.onchange = () => { S.year = +y.value; S.data = null; S.lists = null; load(); api.ui.refresh(); };
        const bf = el.querySelector('#yl-bring');
        if (bf) { bf.closest('details').ontoggle = ev => { S.bringOpen = ev.target.open; };
          bf.onsubmit = async e => {
            e.preventDefault(); const btn = bf.querySelector('button'); btn.disabled = true;
            const file = bf.file.files[0]; let html = '', text = bf.text.value;
            if (file) { const t = await file.text(); if (/\.html?$/i.test(file.name) || /<html|<body|<h\d/i.test(t.slice(0, 5000))) html = t; else text = t; }
            const r = await post('api/radio/year-lists/bring', { year: S.year, pub: bf.pub.value, title: bf.title.value, kind: bf.kind.value, url: bf.url.value, text: html ? '' : text, html });
            btn.disabled = false;
            if (r.error) { S.msg = r.error; api.ui.refresh(); return; }
            api.ui.toast(`Added: ${r.picks} picks from ${bf.pub.value}${r.dropped ? ` (${r.dropped} left out, not in what you pasted)` : ''}`);
            S.msg = ''; S.bringOpen = false; S.data = null; S.lists = null; load();
          }; }
        const f = el.querySelector('#yl-add');
        if (f) f.onsubmit = async e => { e.preventDefault(); const r = await post('api/radio/year-lists/sites', { action: 'add', url: f.url.value, name: f.name.value }); S.msg = r.error ? r.error : 'Added. It will be looked at in the next few minutes.'; if (!r.error) post('api/radio/year-lists/step', {}); S.data = null; load(); };
        el.querySelector('.yl').onclick = async e => {
          const t = e.target.closest('[data-yl-tab]'); if (t) { e.preventDefault(); S.tab = t.dataset.ylTab; api.storage.set('ylTab', S.tab); api.ui.refresh(); return; }
          const b = e.target.closest('[data-yl]'); if (!b) return; e.preventDefault();
          const a = b.dataset.yl, songs = () => (shown() || []).filter(g => g.kind === 'songs').map(g => ({ artist: g.artist, title: g.title }));
          if (a === 'play') { if (window.CadencePreview) window.CadencePreview.playAll(songs()); return; }
          if (a === 'nd') { window.CadenceND.save(`Year-end lists ${S.year}: ${TABS.find(x => x[0] === S.tab)[1]}`, songs()); return; }
          b.disabled = true;
          if (a === 'step') { const r = await post('api/radio/year-lists/step', { year: S.year }); S.msg = r.note || r.error || ''; }
          else { const r = await post('api/radio/year-lists/sites', { action: a, id: b.dataset.id, url: b.dataset.url }); S.msg = r.error || (a === 'look' ? 'The sites will be looked at again in the next few minutes.' : ''); if (a === 'look') post('api/radio/year-lists/step', { year: S.year }); }
          S.data = null; S.lists = null; load();
        };
      } });
      const css = document.createElement('style');
      css.textContent = `.yl{max-width:1000px;margin:0 auto}.yl-top{display:flex;gap:16px;align-items:center;flex-wrap:wrap}.yl-top label{display:flex;gap:8px;align-items:center;font-size:13px}
        .yl-t{margin:12px 0 16px}.yl-note{margin:0 0 10px;font-size:13px}.yl-l{list-style:none;margin:0 0 12px;padding:0;display:flex;flex-direction:column;gap:12px}
        .yl-r,.yl-plain li{display:flex;gap:12px;align-items:baseline}.yl-plain{gap:5px;font-size:14px}.yl-n{min-width:2em;text-align:right;color:var(--muted);font-variant-numeric:tabular-nums;font-size:12px;flex:none}
        .yl-b{min-width:0}.yl-w{display:flex;flex-wrap:wrap;gap:6px;margin-top:4px}.yl-on,.yl-c{font-size:12px;padding:1px 8px;border-radius:999px;border:1px solid var(--line);text-decoration:none;color:inherit}
        .yl-c,.yl-rk{background:var(--soft,transparent);font-weight:600}.yl-f{font-size:12px;margin-top:4px;line-height:1.5}.yl-sm{font-size:12px}.yl-board{margin:4px 0 14px;padding-left:22px;display:flex;flex-direction:column;gap:4px;font-size:14px}.yl-you{font-size:15px}.yl-jobs{border:1px solid var(--line);border-radius:var(--r-m,10px);padding:8px 12px;margin:0 0 14px}.yl-jobs summary{cursor:pointer;display:flex;gap:6px;align-items:center;font-size:14px}.yl-jobs summary svg{width:15px;height:15px}.yl-jobs ul{list-style:none;padding:0;margin:10px 0 0;display:grid;gap:10px}.yl-jobs li{display:flex;gap:12px;align-items:center;justify-content:space-between}.yl-jobs li>div{display:flex;flex-direction:column;gap:2px;min-width:0;font-size:14px}.yl-jobs li span{font-size:12.5px}.yl-jb{margin-top:4px;height:5px;border-radius:3px;background:var(--line);overflow:hidden;max-width:360px}.yl-jb i{display:block;height:100%;background:var(--accent)}.yl-jn{font-size:12.5px;margin:8px 0 0}.yl-own{font-size:12px;margin-left:6px}
        .yl-bring{margin:0 0 16px;padding:10px 14px;border:1px solid var(--line);border-radius:var(--r-l)}.yl-bring summary{cursor:pointer}.yl-bf{display:flex;flex-direction:column;gap:8px;margin-top:10px}.yl-row{display:flex;flex-wrap:wrap;gap:8px;align-items:center}.yl-row .inp{flex:1 1 200px}.yl-bf textarea{font:inherit;resize:vertical}
        .yl-add{display:flex;flex-wrap:wrap;gap:8px;margin-bottom:12px}.yl-add .inp[name=url]{flex:1 1 320px}.yl-s{list-style:none;padding:0;margin:0 0 14px;display:flex;flex-direction:column;gap:10px}
        .yl-s li{display:flex;justify-content:space-between;gap:12px;align-items:flex-start}.yl-sb{display:flex;gap:6px;flex:none}.yl-d{margin:0 0 8px}.yl-d summary{cursor:pointer;padding:6px 0}`;
      document.head.appendChild(css);
    },
  });
})();
