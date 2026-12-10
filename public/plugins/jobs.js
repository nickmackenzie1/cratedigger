/* Background work (user, 2026-11-18: "a place where we could view these jobs and control them"). Every job the NAS
   runs on its own (server/lib/scheduler.js), from both the app and the music side, with what it's doing now, when it
   last ran and how that went, and its last few runs. Each can be run now, paused (remembered across restarts) or set
   to run more or less often. Plain words, no red, no countdowns: "in about 2 h", not a ticking clock. */
(() => {
  Cadence.registerPlugin({
    id: 'jobs', name: 'Background work', version: '1.0.0', category: 'System', color: '#64748b',
    icon: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>',
    tagline: 'See and control what the NAS does on its own',
    description: 'Every background job on the NAS (KEXP history, Radar scans, feeds, reminders, database upkeep…): what it is doing, when it last ran and how long it took. Run one now, pause it, or change how often it runs.',
    setup(api) {
      const E = api.ui.esc, ic = n => api.ui.icon(n);
      const G = { list: null, at: 0, open: {}, busy: {}, err: null, timer: 0 };
      const url = j => (j.where === 'music' ? 'api/radar/jobs/' : 'api/jobs/') + encodeURIComponent(j.name);
      const getJ = async u => { try { const r = await fetch(u); return r.ok ? await r.json() : []; } catch { return []; } };
      // the list from this device's last copy straight away (2026-11-19), the NAS's when both answer
      try { const a = JSON.parse(localStorage.getItem('cadence.c.jobs') || 'null'); if (Array.isArray(a)) G.list = a; } catch {}
      const load = async () => {
        const [a, m] = await Promise.all([getJ('api/jobs'), getJ('api/radar/jobs')]);
        try { const t = JSON.stringify([...a, ...m]); if (t.length < 400000) localStorage.setItem('cadence.c.jobs', t); } catch {}
        G.list = [...a, ...m]; G.at = Date.now();
        if (api.ui.currentRoute() === 'view-jobs') draw();
      };
      const ago = t => { const m = Math.round((Date.now() - t) / 60e3); return m < 1 ? 'just now' : m < 60 ? m + ' min ago' : m < 1440 ? Math.round(m / 60) + ' h ago' : Math.round(m / 1440) + ' d ago'; };
      const until = t => { const m = Math.round((t - Date.now()) / 60e3); return m < 1 ? 'in a moment' : m < 60 ? 'in about ' + m + ' min' : m < 1440 ? 'in about ' + Math.round(m / 60) + ' h' : 'in about ' + Math.round(m / 1440) + ' d'; };
      const dur = ms => ms < 1000 ? ms + ' ms' : ms < 60e3 ? (ms / 1000).toFixed(1) + ' s' : Math.round(ms / 60e3) + ' min';
      const every = ms => !ms ? '' : ms < 60e3 ? 'in small steps' : ms < 3600e3 ? `every ${Math.round(ms / 60e3)} min` : ms < 86400e3 ? `every ${+(ms / 3600e3).toFixed(1)} h` : ms === 86400e3 ? 'once a day' : `every ${+(ms / 86400e3).toFixed(1)} days`;
      const PACES = [[15 * 60e3, 'Every 15 minutes'], [3600e3, 'Every hour'], [3 * 3600e3, 'Every 3 hours'], [6 * 3600e3, 'Every 6 hours'], [12 * 3600e3, 'Every 12 hours'], [86400e3, 'Once a day'], [7 * 86400e3, 'Once a week']];
      const tags = j => [j.where === 'music' ? 'Music side' : 'App', j.heavy && 'takes turns', j.quiet && 'waits while you use ' + window.CadenceAppName, j.hours && `only ${j.hours[0]}:00–${j.hours[1]}:00`, j.every && every(j.every) + (j.changed ? ' (changed)' : '')].filter(Boolean);

      async function act(j, body) {
        G.busy[j.where + j.name] = true; draw();
        try {
          const r = await fetch(url(j), { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
          const d = await r.json().catch(() => ({}));
          if (!r.ok) throw new Error(d.error || 'HTTP ' + r.status);
          const i = G.list.findIndex(x => x.name === j.name && x.where === j.where); if (i >= 0) G.list[i] = d;
          api.ui.toast(body.action === 'run' ? `${j.label}: running it now` : body.action === 'pause' ? `Paused ${j.label}` : body.action === 'resume' ? `${j.label} is back on` : `${j.label}: ${every(d.every)}`);
        } catch (e) { api.ui.toast(`Couldn’t change that: ${e.message}`); }
        delete G.busy[j.where + j.name]; draw();
        setTimeout(load, 1200);
      }
      async function all(action) {
        const list = (G.list || []).filter(j => action === 'pause' ? j.state !== 'paused' && j.state !== 'finished' : j.state === 'paused');
        for (const j of list) { try { await fetch(url(j), { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ action }) }); } catch {} }
        api.ui.toast(action === 'pause' ? `Paused ${list.length} background job${list.length === 1 ? '' : 's'}` : `Resumed ${list.length}`);
        load();
      }

      // Laid out like Immich's Jobs page (user, 2026-11-18: "base it off immich"): a card per job with its icon, name and
      // a line on what it does, two counters (Last run, Next run) and its buttons on the right; grouped by what they serve
      // grouped by what they serve (2026-12-09: by job name, so every job lands somewhere), each with the files it fills
      const GROUPS = [
        [/^kexp-/, 'KEXP', 'archive', '#e8590c', ['kexp.db'], 'KEXP\'s playlist since 2001, its shows, DJs and summaries'],
        [/^(stations-|station-segues|radio-)/, 'Station histories', 'radio-tower', '#0c8599', ['stations.db', 'cadence.db'], 'What other stations played, and the stations you keep'],
        [/^(charts|charts-sweep|rpm|uk-charts|spotify-charts|nacc-chart)$/, 'Charts', 'trending-up', '#1c7ed6', ['charts.db'], 'Billboard, RPM, UK, Spotify and college radio charts, week by week'],
        [/^(year-lists|yl-megalist|yl-canon|pitchfork|stg|writer-picks|song-info)$/, 'Lists and writing', 'book-open', '#2b8a3e', ['yearlists.db', 'pitchfork.db', 'songinfo.db'], 'Year-end lists, reviews, blogs and song stories'],
        [/^(radar-|artist-warm|lb-similar|wd-origin|venue-|trends|song-match)/, 'Radar and artists', 'radar', '#7048e8', ['radar/', 'ai-usage.db'], 'Music Radar, artist pages, shows and the AI\'s reading'],
        [/^(records-|discogs|nd-plays)/, 'Your records', 'circle-dot', '#c2255c', [], 'Your Discogs shelf and wantlist, and what you play in Navidrome'],
        [/^(get-|ytdlp|beets-)/, 'Downloads', 'download', '#5c940d', [], 'Songs and records into your music folder'],
        [/^(db-|backup)/, 'Upkeep', 'database', '#495057', ['backups/', 'logs/'], 'Backups, tidying, the job log']];
      const groupOf = j => { const g = GROUPS.find(([re]) => re.test(j.name)) || [null, 'Other', 'cog', '#495057', [], '']; return { name: g[1], icon: g[2], col: g[3], files: g[4], about: g[5] }; };
      const ICON = j => groupOf(j).icon;
      const title = j => { const i = j.label.indexOf(': '); return i > 0 && i < 24 ? [j.label.slice(0, i), j.label.slice(i + 2)] : [j.label, '']; };
      const stat = (head, val, sub, cls = '') => `<div class="jb-stat ${cls}"><div class="jb-sh">${head}</div><div class="jb-sv">${val}</div>${sub ? `<div class="jb-ss">${sub}</div>` : ''}</div>`;
      const lastStat = j => !j.last ? stat('Last run', '–', 'not yet') : stat('Last run', E(ago(j.last.at)), j.last.ok ? E(dur(j.last.ms)) : 'didn’t finish', j.last.ok ? '' : 'jb-soft');
      const nextStat = j => j.state === 'running' ? stat('Now', 'Running', '', 'jb-live') : j.state === 'paused' ? stat('Next run', 'Paused', '') : j.state === 'finished' ? stat('Next run', 'Done', 'nothing left')
        : j.state === 'waiting' ? stat('Next run', 'Waiting', E(j.waiting ? j.waiting.replace(/^waits /, '') : 'its turn')) : j.next ? stat('Next run', E(until(j.next).replace('in about ', '')), j.every ? E(every(j.every)) : '') : stat('Next run', '–', '');

      // data health (2026-12-09): each source's newest data, and the ones that have gone quiet, in plain words
      const healthHtml = () => {
        if (!G.health) { G.health = 'loading'; fetch('api/radio/health').then(r => r.ok ? r.json() : []).then(l => { G.health = l; draw(); }).catch(() => { G.health = []; }); return ''; }
        if (!Array.isArray(G.health) || !G.health.length) return '';
        const quiet = G.health.filter(x => x.quiet), every = ms => ms >= 6 * 864e5 ? 'every week' : ms >= 864e5 ? 'every day' : 'every few hours';
        return `<details class="jb-health" open><summary><b>Sources</b> <span class="muted">${quiet.length ? `${quiet.length} of ${G.health.length} have gone quiet` : `all ${G.health.length} bringing in new data`}</span></summary>
          <ul>${G.health.map(x => `<li class="${x.quiet ? 'jb-hq' : ''}"><span>${E(x.name)}</span> <span class="muted">${x.last ? 'newest ' + E(ago(Date.parse(x.last))) : 'nothing yet'}${x.quiet ? ` · usually ${every(x.every)}` : ''}</span>${x.quiet && x.note ? `<div class="muted jb-hn">${E(x.note)}</div>` : ''}</li>`).join('')}</ul></details>`;
      };
      let root = null;
      // stepping aside while you use the app: a setting since 2026-12-05 (off unless you turn it on)
      if (!G.set) fetch('api/radar/jobs-settings').then(r => r.json()).then(v => { G.set = v; draw(); }).catch(() => {});
      document.addEventListener('change', e => { if (e.target && e.target.id === 'jb-aside') fetch('api/radar/jobs-settings', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ stepAside: e.target.checked }) })
        .then(r => r.json()).then(v => { G.set = v; api.ui.toast(v.stepAside ? 'The quieter jobs will wait while you use the app' : 'Background work keeps going while you use the app'); draw(); }); });
      // Laid out again (user, 2026-12-09: "a mess and hard to read and long ass scrolling and its lacking information and
      // size it takes"): tabs instead of one long page; the jobs as a compact table, grouped, with filters and search;
      // a Storage tab with what each part of the data takes on disk.
      const TABS = [['jobs', 'Jobs', 'list'], ['queue', 'Now and next', 'activity'], ['sources', 'Sources', 'radio-tower'], ['storage', 'Storage', 'database'], ['ai', 'AI use', 'sparkles'], ['checks', 'Outside services', 'globe'], ['browser', 'FlareSolverr', 'globe']];
      G.tab = G.tab || api.storage.get('jbTab') || 'jobs'; G.filter = G.filter || 'all'; G.q = G.q || ''; G.shut = G.shut || api.storage.get('jbShut') || {};
      const statusOf = j => {
        const p = j.progress, pct = p && p.total ? Math.min(100, Math.floor(p.done / p.total * 100)) : null;
        if (j.state === 'running') return `<span class="jt-s run">${ic('loader')}Working${pct != null ? ` · ${pct}%` : ''}</span>`;
        if (j.state === 'waiting') return `<span class="jt-s">${ic('hourglass')}Waiting its turn</span>`;
        if (j.state === 'paused') return `<span class="jt-s muted">${ic('pause')}Paused</span>`;
        if (j.state === 'finished') return `<span class="jt-s muted">${ic('circle-check')}Done</span>`;
        if (pct != null && pct < 100) return `<span class="jt-s">${ic('layers')}${pct}% through · next ${E(until(j.next).replace('in about ', 'in '))}</span>`;
        return j.next ? `<span class="jt-s muted">${ic('clock')}${E(until(j.next).replace('in about ', 'in '))}</span>` : '<span class="jt-s muted">–</span>';
      };
      const lastOf = j => !j.last ? '<span class="muted">Not run yet</span>'
        : `<span class="${j.last.ok ? '' : 'jt-no'}">${E(ago(j.last.at))} · ${E(dur(j.last.ms))}</span><span class="muted jt-note">${E(j.last.ok ? (j.last.note || 'Finished') : 'Didn’t finish: ' + (j.last.error || 'no details'))}</span>`;
      function rowHtml(j, g) {
        const k = j.where + j.name, open = !!G.open[k], busy = !!G.busy[k];
        let [t1, t2] = title(j); if (t2 && t1.toLowerCase() === g.name.toLowerCase().replace(/ histories$/, '').replace(/^station$/, 'station histories')) { t1 = t2.charAt(0).toUpperCase() + t2.slice(1); t2 = ''; }
        if (t2 && g.name.toLowerCase().startsWith(t1.toLowerCase())) { t1 = t2.charAt(0).toUpperCase() + t2.slice(1); t2 = ''; }
        const p = j.progress, pct = p && p.total ? Math.min(100, Math.floor(p.done / p.total * 1000) / 10) : null;
        return `<div class="jt-r jb-${j.state}${open ? ' open' : ''}" data-k="${E(k)}">
          <button class="jt-main" data-jo="${E(k)}" aria-expanded="${open}"><span class="jt-n"><b>${E(t2 ? `${t1}: ${t2}` : t1)}</b>${p && p.what && j.state === 'running' ? `<span class="muted jt-note">${E(p.what)}</span>` : ''}</span>
            ${statusOf(j)}<span class="jt-l">${lastOf(j)}</span>${ic('chevron-down')}</button>
          ${pct != null && pct < 100 ? `<div class="jt-bar" title="${num(p.done)} of ${num(p.total)} ${E(p.unit || '')}"><i style="width:${pct}%"></i></div>` : ''}
          ${open ? `<div class="jt-more">
            <div class="jt-facts"><span>${E(every(j.every) || 'runs when needed')}${j.changed ? ' (changed)' : ''}</span>${j.heavy ? '<span>takes turns with the other big jobs</span>' : ''}${j.quiet ? `<span>can wait while you use ${E(window.CadenceAppName)}</span>` : ''}${j.hours ? `<span>only ${j.hours[0]}:00–${j.hours[1]}:00</span>` : ''}
              <span>${j.runs} run${j.runs === 1 ? '' : 's'} since the server started${j.fails ? `, ${j.fails} didn’t finish` : ''}</span>${p && p.total ? `<span>${num(p.done)} of ${num(p.total)} ${E(p.unit || '')}${p.rate != null ? ' · ' + E(rateTxt(p)) : ''}${p.left != null && p.total > p.done ? ' · ' + E(leftTxt(p.left)) : ''}</span>` : ''}</div>
            <div class="jt-btns"><button class="btn sm" data-ja="run" ${busy || j.state === 'running' ? 'disabled' : ''}>${ic('play')} Run now</button>
              ${j.state === 'paused' ? `<button class="btn sm" data-ja="resume" ${busy ? 'disabled' : ''}>${ic('play')} Resume</button>` : j.state !== 'finished' ? `<button class="btn sm ghost" data-ja="pause" ${busy ? 'disabled' : ''}>${ic('pause')} Pause</button>` : ''}
              ${j.base && j.base >= 60e3 ? `<label class="jb-pace">How often <select class="inp sm" data-jp>${[[j.base, `As it came (${every(j.base)})`], ...PACES.filter(([v]) => v !== j.base)].map(([v, l]) => `<option value="${v}" ${v === j.every ? 'selected' : ''}>${E(l)}</option>`).join('')}${PACES.some(([v]) => v === j.every) || j.every === j.base ? '' : `<option value="${j.every}" selected>${E(every(j.every))}</option>`}</select></label>` : ''}</div>
            ${j.history && j.history.length ? `<ol class="jt-h">${j.history.map(h => `<li><span>${E(new Date(h.at).toLocaleString([], { weekday: 'short', hour: 'numeric', minute: '2-digit' }))}</span><span>${h.n > 1 ? `${h.n} steps, ` : ''}${E(dur(h.ms))}</span><span class="muted">${h.ok ? E(h.note || 'Finished') : 'Didn’t finish: ' + E(h.error || '')}</span></li>`).join('')}</ol>` : ''}
          </div>` : ''}</div>`;
      }
      // what each part of the data takes on disk (api/db: the data folder), a file and its -wal/-shm together
      const FILES = { 'kexp.db': 'KEXP\'s playlist since 2001, shows, DJ notes and summaries', 'stations.db': 'Other stations\' histories', 'charts.db': 'Weekly charts and year-end charts',
        'cadence.db': 'Your follows, saves, settings, kept stations and Radar\'s history', 'yearlists.db': 'Year-end best-of lists', 'pitchfork.db': 'Pitchfork reviews', 'songinfo.db': 'Song credits and stories',
        'ai-usage.db': 'Every question the AI was asked, and its answer', 'radar/': 'Music Radar\'s sources and picks', 'backups/': 'Daily and weekly backups', 'logs/': 'The job log', 'favicons/': 'Site icons', 'covers/': 'Album covers' };
      const bytesTxt = b => b >= 1e9 ? (b / 1e9).toFixed(1) + ' GB' : b >= 1e6 ? Math.round(b / 1e6) + ' MB' : b >= 1e3 ? Math.round(b / 1e3) + ' KB' : (b || 0) + ' B';
      const filesOf = () => { const m = new Map(); for (const e of ((G.db && G.db.entries) || [])) { if (e.secret) continue; const n = e.name.replace(/-(wal|shm)$/, ''); const x = m.get(n) || { name: n, bytes: 0, dir: e.dir, files: e.files }; x.bytes += e.bytes || 0; m.set(n, x); } return m; };
      const loadDb = () => fetch('api/db', { cache: 'no-store' }).then(r => r.ok ? r.json() : null).then(d => { if (d) { G.db = d; G.dbAt = Date.now(); draw(); } }, () => {});
      function storageHtml() {
        if (!G.db) { loadDb(); return api.ui.skeleton(4, 'Measuring'); }
        const fs = [...filesOf().values()].filter(f => f.bytes > 0).sort((a, b) => b.bytes - a.bytes), total = fs.reduce((t, f) => t + f.bytes, 0), max = Math.max(1, ...fs.map(f => f.bytes));
        return `<p class="muted jb-intro">Everything ${E(window.CadenceAppName)} keeps, ${bytesTxt(total)} in all. A database's write-ahead log is counted with it.</p>
          <ul class="jt-files">${fs.map(f => `<li><span class="jt-fn"><b>${E(f.name)}</b><span class="muted">${E(FILES[f.name] || (f.dir ? `${(f.files || 0).toLocaleString()} files` : ''))}</span></span><span class="jt-fb"><i style="width:${Math.max(1, Math.round(f.bytes / max * 100))}%"></i></span><span class="jt-fs">${bytesTxt(f.bytes)}</span></li>`).join('')}</ul>`;
      }
      function jobsHtml(list) {
        const q = G.q.trim().toLowerCase();
        const keep = j => (G.filter === 'all' || (G.filter === 'now' && (j.state === 'running' || j.state === 'waiting')) || (G.filter === 'trouble' && j.last && !j.last.ok) || (G.filter === 'paused' && j.state === 'paused'))
          && (!q || (j.label + ' ' + j.name).toLowerCase().includes(q));
        const groups = []; for (const j of list.filter(keep)) { const g = groupOf(j); let e = groups.find(x => x.name === g.name); if (!e) groups.push(e = { ...g, jobs: [] }); e.jobs.push(j); }
        const ORDG = GROUPS.map(g => g[1]).concat('Other'); groups.sort((a, b) => ORDG.indexOf(a.name) - ORDG.indexOf(b.name));
        const fm = filesOf(), n = f => list.filter(j => f === 'now' ? j.state === 'running' || j.state === 'waiting' : f === 'trouble' ? j.last && !j.last.ok : f === 'paused' ? j.state === 'paused' : true).length;
        return `<div class="jt-bar2"><div class="seg">${[['all', 'All'], ['now', 'Working now'], ['trouble', 'Didn’t finish'], ['paused', 'Paused']].map(([k, l]) => `<button data-jf="${k}" class="${G.filter === k ? 'on' : ''}">${l}${k !== 'all' && n(k) ? ` (${n(k)})` : ''}</button>`).join('')}</div>
            <input class="inp" id="jt-q" type="search" placeholder="Find a job" aria-label="Find a job" value="${E(G.q)}"></div>
          ${groups.length ? groups.map(g => { const shut = !q && G.filter === 'all' && !!G.shut[g.name] && !g.jobs.some(j => j.state === 'running'); const size = g.files.map(f => fm.get(f)).filter(Boolean).reduce((t, f) => t + f.bytes, 0);
            const working = g.jobs.filter(j => j.state === 'running').length;
            return `<section class="jt-g" style="--jc:${g.col}"><button class="jt-gh" data-jg="${E(g.name)}" aria-expanded="${!shut}"><span class="jt-gi">${ic(g.icon)}</span><b>${E(g.name)}</b>
              <span class="muted">${g.jobs.length} job${g.jobs.length === 1 ? '' : 's'}${working ? ` · ${working} working` : ''}${size ? ` · ${bytesTxt(size)} on disk` : ''}${g.about ? ' · ' + E(g.about) : ''}</span>${ic('chevron-down')}</button>
              ${shut ? '' : `<div class="jt-rows">${g.jobs.sort((a, b) => a.label.localeCompare(b.label)).map(j => rowHtml(j, g)).join('')}</div>`}</section>`; }).join('')
            : '<p class="muted">No job matches that.</p>'}`;
      }
      // ---- FlareSolverr (2026-12-10, user: "where can i see flaresolver working… details of that log and what its doing"):
      // is it there, what it opened for which part of Stereo, how long it took and what it said, and a test read
      const loadBr = () => fetch('api/jobs/browser', { cache: 'no-store' }).then(r => r.ok ? r.json() : null).then(d => { if (d) { G.br = d; G.brAt = Date.now(); if (G.tab === 'browser') draw(); } }, () => {});
      function browserHtml() {
        if (!G.br || Date.now() - (G.brAt || 0) > 10e3) { if (!G.brLoading) { G.brLoading = true; loadBr().finally(() => { G.brLoading = false; }); } if (!G.br) return api.ui.skeleton(4, 'Asking FlareSolverr'); }
        const { status: st, log } = G.br, day = Date.now() - 864e5, recent = log.filter(x => x.at >= day && !x.skipped), skipped = log.filter(x => x.skipped);
        const head = !st.on ? `<div class="jb-ck"><p><b>FlareSolverr isn't set up.</b></p><p class="muted">Some free sites (Album of the Year, Acclaimed Music) show a browser check before the page. FlareSolverr opens those pages in a real browser on your box, the way you would, and hands Stereo what it sees. Add the <code>flaresolverr</code> container to Stereo's stack and set <code>FLARESOLVERR_URL=http://flaresolverr:8191/v1</code> (or the FlareSolverr address on the keys page).</p>${skipped.length ? `<p class="muted">${skipped.length} page${skipped.length === 1 ? '' : 's'} asked for a browser check and ${skipped.length === 1 ? 'was' : 'were'} left alone, most recently ${E(ago(skipped[0].at))}: ${[...new Set(skipped.map(x => x.host))].slice(0, 5).map(E).join(', ')}.</p>` : ''}</div>`
          : st.ok ? `<div class="jb-ck jt-brok"><p>${ic('circle-check')} <b>FlareSolverr is ready</b>${st.version ? ` · version ${E(st.version)}` : ''} · answered in ${st.ms} ms</p><p class="muted">At <code>${E(st.url)}</code>${st.userAgent ? `, browsing as ${E(st.userAgent.replace(/^Mozilla\/5\.0 /, ''))}` : ''}.</p></div>`
          : `<div class="jb-ck"><p>${ic('circle-alert')} <b>Can't reach FlareSolverr</b> at <code>${E(st.url)}</code>${st.error ? `: ${E(st.error)}` : st.msg ? `: ${E(st.msg)}` : ''}.</p><p class="muted">Check that the <code>flaresolverr</code> container is running in Arcane, in the same stack as Stereo.</p></div>`;
        const ok = recent.filter(x => x.ok).length, solved = recent.filter(x => /solved/i.test(x.said || '')).length, avg = recent.length ? Math.round(recent.reduce((t, x) => t + (x.ms || 0), 0) / recent.length / 100) / 10 : 0;
        const by = new Map(); for (const x of log.filter(x => !x.skipped)) { const h = by.get(x.host) || { host: x.host, n: 0, ok: 0, last: 0, why: x.why }; h.n++; if (x.ok) h.ok++; h.last = Math.max(h.last, x.at); by.set(x.host, h); }
        const sec = ms => ms >= 1000 ? (ms / 1000).toFixed(1) + ' s' : ms + ' ms';
        return `${head}
          ${st.on ? `<div class="jt-bar2"><button class="btn sm" id="jb-brtest" ${G.brTesting ? 'disabled' : ''}>${ic('play')} ${G.brTesting ? 'Trying…' : 'Try it now'}</button><span class="muted">Opens Album of the Year's front page through FlareSolverr${G.brTest ? ` · last try: ${G.brTest.ok ? `got through, ${(G.brTest.bytes / 1024).toFixed(0)} KB${G.brTest.title ? ` ("${E(G.brTest.title.trim().slice(0, 60))}")` : ''}` : E(G.brTest.error || 'didn’t get through')}` : ''}</span></div>` : ''}
          ${log.length ? `<p class="jt-line">${recent.length ? `In the last day: ${recent.length} page${recent.length === 1 ? '' : 's'}, ${ok} got through${solved ? `, ${solved} after solving a check` : ''}, ${avg} s each on average.` : 'Nothing opened in the last day.'}</p>
            <h4 class="rd-h">By site</h4><ul class="jt-files">${[...by.values()].sort((a, b) => b.last - a.last).map(h => `<li><span class="jt-fn"><b>${E(h.host)}</b><span class="muted">for ${E(h.why || 'Stereo')} · last ${E(ago(h.last))}</span></span><span class="muted">${h.ok} of ${h.n} got through</span><span class="jt-fs">${h.n}</span></li>`).join('')}</ul>
            <h4 class="rd-h">Every page, newest first</h4><ol class="jt-brlog">${log.slice(0, 150).map(x => `<li class="${x.ok ? '' : 'no'}"><span class="muted">${E(new Date(x.at).toLocaleString([], { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit', second: '2-digit' }))}</span>
              <span class="jt-fn"><b>${E(x.host)}</b><a class="muted" href="${E(x.url)}" target="_blank" rel="noopener">${E((() => { try { const u = new URL(x.url); return (u.pathname + u.search).slice(0, 90) || '/'; } catch { return x.url; } })())}</a><span class="muted">${E(x.why || '')}</span></span>
              <span>${x.skipped ? '<span class="muted">left alone: FlareSolverr isn’t set up</span>' : x.ok ? `${E(x.said || 'Read')}<span class="muted">HTTP ${x.status} · ${((x.bytes || 0) / 1024).toFixed(0)} KB${x.final ? ' · ended at ' + E(x.final.replace(/^https?:\/\/(www\.)?/, '').slice(0, 50)) : ''}</span>` : `<b class="jt-no">Didn’t get through</b><span class="muted">${E(x.error || '')}</span>`}</span>
              <span class="jt-fs">${x.ms != null ? sec(x.ms) : ''}</span></li>`).join('')}</ol>`
          : `<p class="muted">${st.on ? 'Nothing opened through it yet. It\'s only used when a site answers with a browser check; the year-end lists\' daily look is the first to need it.' : ''}</p>`}`;
      }
      function draw() {
        if (!root || !root.isConnected) return;
        if (!G.list) { root.innerHTML = api.ui.skeleton(6, 'Loading the jobs'); return; }
        if (G.db === undefined || Date.now() - (G.dbAt || 0) > 60e3) { G.db = G.db || null; G.dbAt = Date.now(); loadDb(); }
        const list = G.list.slice(), n = s => list.filter(j => j.state === s).length, paused = n('paused'), live = list.filter(j => j.state !== 'paused' && j.state !== 'finished').length;
        const run = list.filter(j => j.state === 'running'), nxt = list.filter(j => j.state === 'scheduled' && j.next).sort((a, b) => a.next - b.next)[0];
        const quiet = Array.isArray(G.health) ? G.health.filter(x => x.quiet).length : 0, tr = list.filter(j => j.last && !j.last.ok).length;
        const line = [run.length ? `${run.length} working now: ${run.slice(0, 2).map(j => E(title(j)[1] || title(j)[0])).join(', ')}${run.length > 2 ? '…' : ''}` : 'Nothing working this moment',
          n('waiting') ? `${n('waiting')} waiting their turn` : '', nxt ? `next: ${E(title(nxt)[1] || title(nxt)[0])} ${E(until(nxt.next))}` : '', paused ? `${paused} paused` : ''].filter(Boolean).join(' · ');
        const tab = G.tab;
        const body = tab === 'queue' ? `<div id="jb-q">${queueHtml()}</div>` : tab === 'sources' ? (healthHtml() || api.ui.skeleton(3, 'Checking the sources')) : tab === 'storage' ? storageHtml() : tab === 'ai' ? (usageHtml() || '<p class="muted">Loading…</p>') : tab === 'checks' ? checksHtml() : tab === 'browser' ? browserHtml() : jobsHtml(list);
        root.innerHTML = `<div class="jb">
          <div class="jt-top"><p class="jt-line">${line}</p>
            <div class="jb-all">${live ? `<button class="btn ghost sm" data-jall="pause">${ic('pause')} Pause all</button>` : ''}${paused ? `<button class="btn ghost sm" data-jall="resume">${ic('play')} Resume all</button>` : ''}<button class="btn ghost sm" id="jb-re">${ic('refresh-cw')} Refresh</button></div></div>
          ${quiet || tr ? `<p class="muted jt-heads">${[quiet ? `${quiet} source${quiet === 1 ? ' has' : 's have'} gone quiet (see Sources)` : '', tr ? `${tr} job${tr === 1 ? '' : 's'} didn’t finish last time` : ''].filter(Boolean).join(' · ')}</p>` : ''}
          <div class="jt-tabs" role="tablist">${TABS.map(([k, l, i]) => `<button role="tab" data-jt="${k}" aria-selected="${tab === k}" class="${tab === k ? 'on' : ''}">${ic(i)}${l}</button>`).join('')}</div>
          <div class="jt-body">${body}</div>
          <label class="muted jb-aside"><input type="checkbox" id="jb-aside" ${G.set && G.set.stepAside ? 'checked' : ''}> Pause the quieter jobs while I'm using ${E(window.CadenceAppName)} (for a slower machine). Big jobs always take turns, one at a time.</label>
        </div>`;
        if (!G.health) healthHtml();   // starts loading the sources for the line at the top
        root.querySelectorAll('[data-jt]').forEach(b => b.onclick = () => { G.tab = b.dataset.jt; api.storage.set('jbTab', G.tab); draw(); });
        root.querySelectorAll('[data-jf]').forEach(b => b.onclick = () => { G.filter = b.dataset.jf; draw(); });
        root.querySelectorAll('[data-jg]').forEach(b => b.onclick = () => { const g = b.dataset.jg; G.shut[g] = !G.shut[g]; api.storage.set('jbShut', G.shut); draw(); });
        const qi = root.querySelector('#jt-q'); if (qi) qi.oninput = () => { G.q = qi.value; const pos = qi.selectionStart; draw(); const n2 = root.querySelector('#jt-q'); if (n2) { n2.focus(); n2.setSelectionRange(pos, pos); } };
        root.querySelectorAll('[data-jo]').forEach(b => b.onclick = () => { const k = b.dataset.jo; G.open[k] = !G.open[k]; draw(); });
        const job = el => { const k = el.closest('[data-k]').dataset.k; return G.list.find(j => j.where + j.name === k); };
        root.querySelectorAll('[data-ja]').forEach(b => b.onclick = () => act(job(b), { action: b.dataset.ja }));
        root.querySelectorAll('[data-jp]').forEach(s2 => s2.onchange = () => act(job(s2), { action: 'every', every: +s2.value }));
        root.querySelectorAll('[data-jall]').forEach(b => b.onclick = () => all(b.dataset.jall));
        const re = root.querySelector('#jb-re'); if (re) re.onclick = () => { load(); loadDb(); if (G.tab === 'browser') loadBr(); };
        const bt = root.querySelector('#jb-brtest'); if (bt) bt.onclick = async () => { G.brTesting = true; draw(); try { G.brTest = await (await fetch('api/jobs/browser/test', { method: 'POST' })).json(); } catch (e) { G.brTest = { ok: false, error: e.message }; } G.brTesting = false; await loadBr(); draw(); };
        if (G.tab === 'browser') { clearTimeout(G.brT); G.brT = setTimeout(() => { if (root.isConnected && G.tab === 'browser') loadBr(); }, 10e3); }
        const ck = root.querySelector('#jb-check'); if (ck) ck.onclick = runChecks;
        root.querySelectorAll('[data-au]').forEach(b => b.onclick = () => { AU.span = b.dataset.au; draw(); loadUsage(); });
        root.querySelectorAll('[data-aulog]').forEach(b => b.onclick = () => { const j = b.dataset.aulog; if (AU.open === j) { AU.open = null; AU.log = null; draw(); return; } AU.open = j; AU.log = null; draw(); loadLog(j); });
        const am = root.querySelector('[data-aumore]'); if (am) am.onclick = () => loadLog(AU.open, true);
        const ar = root.querySelector('[data-aurun]'); if (ar) ar.onclick = async () => {   // user, 2026-12-05: "can I force a first pass?"
          const want = ['radar-scan', 'writer-picks', 'radio-names', 'song-match', 'charts-sweep', 'venue-pages'];
          const jobs = want.map(n2 => G.list.find(j => j.name === n2)).filter(Boolean);
          for (const j of jobs) { try { await fetch(url(j), { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ action: 'run' }) }); } catch (e) {} }
          api.ui.toast(`Started ${jobs.length} AI jobs. Their progress shows under Now and next`); setTimeout(() => { loadUsage(); }, 30e3);
        };
      }
      // ---- AI use (user, 2026-12-04: "can I see our token usage"): tokens read and written, per job and AI ----
      const AU = { d: null, span: 'week', open: null, log: null };
      const loadLog = (job, more) => fetch('api/radar/ai-log?limit=20&job=' + encodeURIComponent(job) + (more && AU.log && AU.log.length ? '&before=' + AU.log[AU.log.length - 1].id : ''))
        .then(r => r.ok ? r.json() : []).then(l => { if (AU.open !== job) return; AU.log = more && AU.log ? AU.log.concat(l) : l; AU.more = l.length === 20; draw(); }, () => {});
      const loadUsage = () => fetch('api/radar/ai-usage').then(r => r.ok ? r.json() : null).then(d => { if (d) { AU.d = d; if (api.ui.currentRoute() === 'view-jobs') draw(); } }, () => {});
      loadUsage();
      const JOBN = { 'radar-posts': 'Music Radar: reading posts', 'radar-headlines': 'Music Radar: reading blog headlines', 'radio-names': 'Radio: tidier song names', 'song-match': 'Song matching, second try', 'writer-picks': 'Writers: reading blog posts', 'venue-pages': 'Shows: reading venue pages', other: 'Other' };
      const num = n => (n || 0).toLocaleString();
      // big numbers short on the tiles (531K, 1.2M), the full number on hover
      const short = n => { n = n || 0; return n >= 1e6 ? (n / 1e6).toFixed(n >= 1e7 ? 0 : 1) + 'M' : n >= 1e4 ? Math.round(n / 1e3) + 'K' : n.toLocaleString(); };
      const aiLabel = a => { const [who, m] = String(a).split(/:(.*)/); return (who === 'ollama' ? 'Ollama' : who === 'claude' ? 'Claude' : who) + (m ? ` (${m})` : ''); };
      // ---- The queue (user, 2026-12-05: "what's queued, what's currently working, percentage etc, like a BitTorrent
      // screen. I love information"): what the AI is on this second, then every job that's working, waiting its turn,
      // part-way through a backlog, or coming up, in that order, with progress, speed and roughly how long is left.
      // Refreshed every 2 seconds while the page is open (only this panel, so the rest of the page stays as it is). ----
      const Q = { now: [], t: 0 };
      const secs = ms => ms < 60e3 ? Math.max(1, Math.round(ms / 1000)) + ' s' : ms < 3600e3 ? Math.round(ms / 60e3) + ' min' : (ms / 3600e3).toFixed(1) + ' h';
      const leftTxt = ms => ms == null ? '' : ms < 60e3 ? 'under a minute left' : ms < 3600e3 ? `about ${Math.round(ms / 60e3)} min left` : ms < 86400e3 ? `about ${+(ms / 3600e3).toFixed(1)} h left` : `about ${Math.round(ms / 86400e3)} days left`;
      const rateTxt = (p) => p.rate == null ? '' : `${p.rate >= 10 ? Math.round(p.rate).toLocaleString() : p.rate.toFixed(1)} ${p.unit || 'done'}/min`;
      function qRow(j, kind) {
        const p = j.progress, pct = p && p.total ? Math.min(100, Math.floor(p.done / p.total * 1000) / 10) : null;
        const [t1, t2] = title(j);
        const st = kind === 'run' ? `<span class="jq-st jq-run">${ic('loader')} Working · ${secs(Date.now() - (j.runAt || Date.now()))}</span>`
          : kind === 'wait' ? `<span class="jq-st">${ic('hourglass')} ${E(j.waiting || 'Waiting its turn')}</span>`
          : kind === 'backlog' ? `<span class="jq-st">${ic('layers')} Part-way, next go ${E(until(j.next))}</span>`
          : `<span class="jq-st">${ic('clock')} ${E(until(j.next))}</span>`;
        return `<div class="jq-r jq-${kind}"><div class="jq-n"><b>${E(t2 ? t2.charAt(0).toUpperCase() + t2.slice(1) : t1)}</b><span class="muted">${E(t2 ? t1 : '')}</span></div>${st}
          ${pct != null ? `<div class="jq-bar" role="progressbar" aria-valuenow="${pct}" aria-valuemin="0" aria-valuemax="100"><i style="width:${pct}%"></i><span>${pct}%</span></div>` : kind === 'run' ? '<div class="jq-bar jq-ind"><i></i><span>working</span></div>' : '<div></div>'}
          <div class="jq-nums">${p && p.total != null ? `<span>${num(p.done)} / ${num(p.total)} ${E(p.unit || '')}</span>` : ''}${p && p.rate != null ? `<span>${E(rateTxt(p))}</span>` : ''}${p && p.left != null && p.total > p.done ? `<span>${E(leftTxt(p.left))}</span>` : ''}</div>
          ${p && p.what && (kind === 'run' || kind === 'backlog') ? `<div class="jq-what muted">${E(p.what)}</div>` : ''}</div>`;
      }
      function queueHtml() {
        const l = G.list || [], ord = (a, b) => (a.next || 0) - (b.next || 0);
        const run = l.filter(j => j.state === 'running'), wait = l.filter(j => j.state === 'waiting').sort(ord);
        const backlog = l.filter(j => j.state === 'scheduled' && j.progress && j.progress.total > j.progress.done).sort(ord);
        const next = l.filter(j => j.state === 'scheduled' && !backlog.includes(j) && j.next).sort(ord).slice(0, 8);
        const ai = (Q.now || []).map(n => `<div class="jq-ai">${ic('activity')}<span><b>${E(String(n.ai).replace(/^ollama:/, 'Ollama ').replace(/^claude:/, 'Claude '))}</b> is reading for <b>${E(JOBN[n.job] || n.job)}</b> · ${secs(Date.now() - n.started)} so far · ${num(n.chars)} characters in</span></div>`).join('');
        const sec = (h, rows, kind) => rows.length ? `<h4 class="jq-h">${h} <span class="muted">${rows.length}</span></h4>${rows.map(j => qRow(j, kind)).join('')}` : '';
        return `<div class="jb-ck jq">
          ${ai || '<div class="jq-ai muted">' + ic('activity') + '<span>The AI is idle</span></div>'}
          ${sec('Working now', run, 'run') || '<p class="muted jq-idle">Nothing working this moment.</p>'}
          ${sec('Waiting their turn', wait, 'wait')}${sec('Part-way through', backlog, 'backlog')}${sec('Coming up', next, 'next')}
          <p class="muted jq-foot">Updates every 2 seconds while this page is open. Speed and time left come from the last few minutes.</p></div>`;
      }
      const drawQueue = () => { const el = document.getElementById('jb-q'); if (el) el.innerHTML = queueHtml(); else if (G.tab === 'jobs' && root && root.isConnected && !root.querySelector('#jt-q:focus') && !root.querySelector('select:focus')) draw(); };
      const pollQ = async () => {
        if (api.ui.currentRoute() !== 'view-jobs' || document.hidden) return;
        const [a, m, u] = await Promise.all([getJ('api/jobs'), getJ('api/radar/jobs'), fetch('api/radar/ai-usage').then(r => r.ok ? r.json() : null).catch(() => null)]);
        if (a.length || m.length) G.list = [...a, ...m]; if (u) { Q.now = u.now || []; AU.d = u; }
        drawQueue();
      };
      setInterval(pollQ, 2000);

      // one job's questions and answers (user, 2026-12-05: "log the prompts and the outputs… dig down")
      const when = t => new Date(t).toLocaleString('en-CA', { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });
      function logHtml() {
        if (!AU.log) return '<p class="muted jb-ai-log">Loading…</p>';
        if (!AU.log.length) return '<p class="muted jb-ai-log">No questions logged yet (they are kept from version 0.13.9 on).</p>';
        return `<div class="jb-ai-log">${AU.log.map(x => `<details class="jb-ai-q"><summary><span>${E(when(x.at))}</span><span class="muted">${x.error ? "didn't answer" : `${num(x.tin + x.tout)} tokens · ${dur(x.ms)}`}</span><span class="jb-ai-k">${E(String(x.kept || x.error || '').split('\n')[0].slice(0, 90))}</span></summary>
          ${x.kept ? `<h5>What was kept</h5><pre>${E(x.kept)}</pre>` : ''}${x.answer != null ? `<h5>The answer, as it came back</h5><pre>${E(x.answer)}</pre>` : ''}${x.error ? `<h5>What went wrong</h5><pre>${E(x.error)}</pre>` : ''}
          <details><summary>The question it was asked (${num((x.prompt || '').length)} characters)</summary><pre>${E(x.prompt || '')}</pre></details></details>`).join('')}
          ${AU.more ? '<button class="btn sm ghost" data-aumore="1">Older</button>' : ''}</div>`;
      }
      function usageHtml() {
        const d = AU.d; if (!d) return '';
        const rows = d[AU.span] || [], tin = rows.reduce((a, r) => a + r.tin, 0), tout = rows.reduce((a, r) => a + r.tout, 0), calls = rows.reduce((a, r) => a + r.calls, 0);
        const max = Math.max(1, ...(d.days || []).map(x => x.tin + x.tout));
        return `<div class="jb-ck jb-ai">
            <div class="jb-ck-top"><p class="muted">The AI only reads things for ${api.ui.esc(window.CadenceAppName)}: nothing it writes is shown. ${d.ai ? 'Using ' + E(d.ai) + '.' : 'No AI set up (Settings → Connections), so the rules do the reading.'} <a href="#view-corrections">See what it changed, and undo any of it</a></p>
              <div class="seg">${[['today', 'Today'], ['week', '7 days'], ['month', '30 days'], ['all', 'All']].map(([k, l]) => `<button data-au="${k}" class="${AU.span === k ? 'on' : ''}">${l}</button>`).join('')}</div></div>
            ${d.ai ? `<p style="margin:10px 0 0"><button class="btn" data-aurun="1">${api.ui.icon('play')} Run the AI jobs now</button> <span class="muted">Radar scans first, then the rest read what's new. They take turns, so it can take a while.</span></p>` : ''}
            <div class="jb-ai-sum">${[[tin + tout, 'tokens'], [tin, 'read'], [tout, 'written'], [calls, 'questions']].map(([v, l]) => `<div title="${num(v)} ${l}"><b>${short(v)}</b><span>${l}</span></div>`).join('')}</div>
            ${(d.days || []).length > 1 ? `<div class="jb-ai-days" title="Tokens per day, the last 30 days">${d.days.map(x => `<i style="height:${Math.max(2, Math.round((x.tin + x.tout) / max * 100))}%" title="${E(x.day)}: ${num(x.tin + x.tout)} tokens"></i>`).join('')}</div>` : ''}
            ${rows.length ? `<ul class="jb-ai-l">${rows.map(r => `<li><button class="jb-ai-j" data-aulog="${E(r.job)}" aria-expanded="${AU.open === r.job}">${api.ui.icon(AU.open === r.job ? 'chevron-up' : 'chevron-down')}<b>${E(JOBN[r.job] || r.job)}</b></button><span class="muted">${E(aiLabel(r.ai))}</span><span>${num(r.tin + r.tout)} tokens · ${num(r.calls)} question${r.calls === 1 ? '' : 's'} · ${dur(Math.round(r.ms / Math.max(1, r.calls - r.fails)))} each${r.fails ? ` · ${num(r.fails)} didn't answer` : ''}</span>${AU.open === r.job ? logHtml() : ''}</li>`).join('')}</ul>` : `<p class="muted" style="margin:10px 0 0">Nothing asked ${AU.span === 'today' ? 'today' : 'in this time'}.</p>`}
          </div>`;
      }
      // ---- Check outside services (2026-11-19): every service THING reaches, asked once, and whether THING can read it ----
      const CK = { d: null, busy: false };
      fetch('api/checks').then(r => r.ok ? r.json() : null).then(d => { if (d && d.results) { CK.d = d; draw(); } }, () => {});
      async function runChecks() {
        if (CK.busy) return; CK.busy = true; draw();
        try { const r = await fetch('api/checks', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}' }); CK.d = r.ok ? await r.json() : CK.d; }
        catch { api.ui.toast("Couldn't reach the NAS"); }
        CK.busy = false; draw();
      }
      const CKS = { ok: ['circle-check', 'Works'], nokey: ['key-round', 'No key'], unreadable: ['circle-help', "Can't read it"], down: ['cloud-off', "Didn't answer"] };
      function checksHtml() {
        const d = CK.d, rs = d && d.results ? d.results.slice().sort((a, b) => ['unreadable', 'down', 'nokey', 'ok'].indexOf(a.state) - ['unreadable', 'down', 'nokey', 'ok'].indexOf(b.state)) : [];
        const okN = rs.filter(r => r.state === 'ok').length;
        return `<div class="jb-ck">
            <div class="jb-ck-top"><p class="muted">Asks each outside service ${api.ui.esc(window.CadenceAppName)} uses, once, and checks it can read the answer.${d && d.at ? ` Last checked ${E(new Date(d.at).toLocaleString(undefined, { weekday: 'short', hour: 'numeric', minute: '2-digit' }))}: ${okN} of ${rs.length} work.` : ''}</p>
              <button class="btn" id="jb-check" ${CK.busy ? 'disabled' : ''}>${ic(CK.busy ? 'loader' : 'globe')}${CK.busy ? 'Checking…' : 'Check outside services'}</button></div>
            ${CK.busy && !rs.length ? '<div class="skel skel-card"></div>' : ''}
            ${rs.length ? `<ul class="jb-ck-l">${rs.map(r => `<li class="ck-${r.state}">${ic(CKS[r.state][0])}<div><b>${E(r.name)}</b> <span class="muted">${E(r.what)}</span><div class="ck-n">${E(CKS[r.state][1])}${r.note ? ' · ' + E(r.note) : ''}${r.ms != null ? ` <span class="muted">· ${r.ms < 1000 ? r.ms + ' ms' : (r.ms / 1000).toFixed(1) + ' s'}</span>` : ''}</div></div></li>`).join('')}</ul>` : ''}
          </div>`;
      }
      function card(j, g) {
        const k = j.where + j.name, open = !!G.open[k], busy = !!G.busy[k], canPace = j.base && j.base >= 60e3;
        // under the KEXP heading, "KEXP: saving the shows you keep" reads as "Saving the shows you keep"
        let [t1, t2] = title(j); if (t2 && t1.toLowerCase() === g.name.toLowerCase()) { t1 = t2.charAt(0).toUpperCase() + t2.slice(1); t2 = ''; }
        return `<section class="jb-j jb-${j.state}" data-k="${E(k)}" style="--jc:${g.col}">
          <div class="jb-card">
            <div class="jb-ic">${ic(ICON(j))}</div>
            <div class="jb-tx"><b>${E(t1)}</b>${t2 ? `<span>${E(t2)}</span>` : ''}
              <div class="jb-tags">${tags(j).map(t => `<span class="chip">${E(t)}</span>`).join('')}</div>
              ${j.last && j.last.ok && j.last.note ? `<div class="muted jb-note">${E(j.last.note)}</div>` : ''}
              ${j.last && !j.last.ok ? `<div class="jb-err">Last time it didn’t finish: ${E(j.last.error || 'no details')}</div>` : ''}</div>
            <div class="jb-stats">${lastStat(j)}${nextStat(j)}</div>
            <div class="jb-btns">
              <button class="btn sm jb-run" data-ja="run" ${busy || j.state === 'running' ? 'disabled' : ''}>${ic('play')} Run now</button>
              ${j.state === 'paused' ? `<button class="btn sm" data-ja="resume" ${busy ? 'disabled' : ''}>${ic('play')} Resume</button>` : j.state !== 'finished' ? `<button class="btn sm ghost" data-ja="pause" ${busy ? 'disabled' : ''}>${ic('pause')} Pause</button>` : ''}
              <button class="btn sm ghost jb-row" data-jo="${E(k)}" aria-expanded="${open}">${ic('settings')} ${open ? 'Less' : 'More'}</button>
            </div>
          </div>
          ${open ? `<div class="jb-more">
            <div class="jb-ctl">${canPace ? `<label class="jb-pace">How often <select class="inp sm" data-jp>${[[j.base, `As it came (${every(j.base)})`], ...PACES.filter(([v]) => v !== j.base)].map(([v, l]) => `<option value="${v}" ${v === j.every ? 'selected' : ''}>${E(l)}</option>`).join('')}${PACES.some(([v]) => v === j.every) || j.every === j.base ? '' : `<option value="${j.every}" selected>${E(every(j.every))}</option>`}</select></label>` : '<span class="muted">Runs in small steps until its work is done, so it has no fixed pace.</span>'}
              <span class="muted">${j.runs} run${j.runs === 1 ? '' : 's'} since the NAS last started${j.fails ? `, ${j.fails} didn’t finish` : ''}</span></div>
            ${j.history && j.history.length ? `<div class="jb-h"><span class="muted">Recent runs</span><ol>${j.history.map(h => `<li><span>${E(new Date(h.at).toLocaleString([], { weekday: 'short', hour: 'numeric', minute: '2-digit' }))}</span><span>${h.n > 1 ? `${h.n} steps, ` : ''}${E(dur(h.ms))}</span><span class="muted">${h.ok ? E(h.note || 'Finished') : 'Didn’t finish: ' + E(h.error || '')}</span></li>`).join('')}</ol></div>` : '<span class="muted">No runs yet since the NAS last started.</span>'}
          </div>` : ''}
        </section>`;
      }
      api.views.add({ id: 'jobs', title: 'Background work', icon: '⏱️', subtitle: 'What the server does on its own, and when', render: el => {
        if (api.system().mode !== 'nas') { el.innerHTML = '<p class="muted">Background work runs on the NAS.</p>'; return; }
        root = el; draw();
        if (!G.list || Date.now() - G.at > 4000) load();
        // keep it current while the page is open (every 5 s; stops when you leave)
        clearInterval(G.timer);
        G.timer = setInterval(() => { if (api.ui.currentRoute() !== 'view-jobs' || document.hidden) { if (api.ui.currentRoute() !== 'view-jobs') clearInterval(G.timer); return; } load(); }, 5000);
      } });
      api.commands.add({ title: 'Background work: see and control the NAS’s jobs', icon: 'timer', run: () => api.ui.navigate('view-jobs') });

      window.CadenceKit.css('jb-css', `
        .jb{max-width:1080px}
        .jt-top{display:flex;gap:12px;align-items:center;justify-content:space-between;flex-wrap:wrap}.jt-line{margin:0;font-size:14px}
        .jt-heads{margin:6px 0 0;font-size:13px}
        .jt-tabs{display:flex;gap:2px;flex-wrap:wrap;border-bottom:1px solid var(--line);margin:14px 0 12px}
        .jt-tabs button{display:inline-flex;gap:6px;align-items:center;background:none;border:0;border-bottom:2px solid transparent;margin-bottom:-1px;padding:8px 12px;font:inherit;font-size:13px;color:var(--muted);cursor:pointer}
        .jt-tabs button.on{color:var(--text);border-bottom-color:var(--accent)}.jt-tabs button:hover{color:var(--text)}.jt-tabs svg{width:15px;height:15px}
        .jt-bar2{display:flex;gap:10px;align-items:center;flex-wrap:wrap;margin-bottom:10px}.jt-bar2 .inp{flex:1;min-width:180px;max-width:320px}
        .jt-g{margin-bottom:8px;border:1px solid var(--line);border-radius:var(--r,8px);background:var(--panel);overflow:hidden}
        .jt-gh{display:flex;gap:10px;align-items:center;width:100%;background:none;border:0;padding:10px 12px;font:inherit;color:var(--text);cursor:pointer;text-align:left}
        .jt-gh .muted{font-size:12.5px;flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}.jt-gh>svg{width:15px;height:15px;color:var(--muted);transition:transform .15s}.jt-gh[aria-expanded=false]>svg{transform:rotate(-90deg)}
        .jt-gi{width:26px;height:26px;border-radius:7px;display:grid;place-items:center;flex:none;color:var(--jc);background:color-mix(in srgb,var(--jc) 14%,transparent)}.jt-gi svg{width:15px;height:15px}
        .jt-r{border-top:1px solid var(--line)}
        .jt-main{display:grid;grid-template-columns:minmax(0,3fr) minmax(140px,1.1fr) minmax(0,1.6fr) 16px;gap:12px;align-items:center;width:100%;background:none;border:0;padding:7px 12px;font:inherit;font-size:13px;color:var(--text);cursor:pointer;text-align:left}
        .jt-main:hover{background:var(--hover)}.jt-main>svg{width:14px;height:14px;color:var(--muted);transition:transform .15s}.jt-r.open .jt-main>svg{transform:rotate(180deg)}
        .jt-n,.jt-l{display:flex;flex-direction:column;min-width:0}.jt-n b{font-weight:550;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
        .jt-note{font-size:11.5px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}.jt-l>span:first-child{font-variant-numeric:tabular-nums}.jt-no{font-weight:600}
        .jt-s{display:inline-flex;gap:6px;align-items:center;font-size:12.5px;min-width:0;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}.jt-s svg{width:14px;height:14px;flex:none}.jt-s.run{color:var(--accent);font-weight:600}.jt-s.run svg{animation:jqspin 1.4s linear infinite}
        .jt-bar{height:2px;background:var(--hover);margin:0 12px 6px}.jt-bar i{display:block;height:100%;background:var(--accent)}
        .jt-more{padding:6px 12px 12px 12px;display:flex;flex-direction:column;gap:8px;font-size:12.5px;background:var(--bg)}
        .jt-facts{display:flex;flex-wrap:wrap;gap:4px 14px;color:var(--muted)}
        .jt-btns{display:flex;gap:6px;flex-wrap:wrap;align-items:center}.jt-btns svg{width:14px;height:14px}
        .jt-h{list-style:none;margin:0;padding:0;display:flex;flex-direction:column;gap:2px}.jt-h li{display:grid;grid-template-columns:120px 110px 1fr;gap:10px}
        .jt-files{list-style:none;margin:0;padding:0;display:flex;flex-direction:column;gap:2px}
        .jt-files li{display:grid;grid-template-columns:minmax(0,2fr) minmax(80px,1fr) 70px;gap:12px;align-items:center;padding:7px 4px;border-top:1px solid var(--line);font-size:13px}
        .jt-fn{display:flex;flex-direction:column;min-width:0}.jt-fn .muted{font-size:12px}.jt-fb{height:8px;border-radius:4px;background:var(--hover);overflow:hidden}.jt-fb i{display:block;height:100%;background:var(--accent);opacity:.7}
        .jt-fs{text-align:right;font-variant-numeric:tabular-nums}
        .jb-aside{display:block;margin-top:16px;font-size:12.5px}
        .jt-brok svg{color:var(--accent);width:15px;height:15px;vertical-align:-2px}
        .jt-brlog{list-style:none;margin:0;padding:0}.jt-brlog li{display:grid;grid-template-columns:130px minmax(0,2fr) minmax(0,1.6fr) 60px;gap:12px;align-items:start;padding:7px 4px;border-top:1px solid var(--line);font-size:12.5px}
        .jt-brlog li>span{display:flex;flex-direction:column;min-width:0}.jt-brlog a{overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
        @media (max-width:760px){.jt-brlog li{grid-template-columns:1fr 60px}.jt-brlog li>span:nth-child(3){grid-column:1/-1}}
        @media (max-width:760px){.jt-main{grid-template-columns:minmax(0,1fr) 16px}.jt-main .jt-s,.jt-main .jt-l{grid-column:1}.jt-h li{grid-template-columns:1fr 1fr}.jt-h li span:last-child{grid-column:1/-1}}
        .jb-top{display:flex;gap:12px;align-items:center;justify-content:space-between;flex-wrap:wrap}
        .jb-sum{display:flex;gap:8px;flex-wrap:wrap}
        .jb-pill{display:flex;gap:6px;align-items:baseline;padding:6px 12px;border-radius:999px;background:var(--hover);font-size:13px;color:var(--muted)}
        .jb-pill b{font-size:16px;color:var(--text)}.jb-pill.zero{opacity:.75}
        .jb-all{display:flex;gap:6px;flex-wrap:wrap}.jb-all svg{width:15px;height:15px}
        .jb-intro{margin:10px 0 4px;font-size:13px}
        .jb-ai-sum{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:12px 8px;margin-top:12px}.jb-ai-sum b{overflow-wrap:anywhere;line-height:1.1}@media (max-width:600px){.jb-ai-sum{grid-template-columns:repeat(2,minmax(0,1fr))}}.jb-ai-sum div{display:flex;flex-direction:column}.jb-ai-sum b{font-size:20px;font-variant-numeric:tabular-nums}.jb-ai-sum span{font-size:12px;color:var(--muted)}
        .jb-ai-days{display:flex;align-items:flex-end;gap:2px;height:44px;margin-top:12px}.jb-ai-days i{flex:1;background:var(--accent);opacity:.7;border-radius:2px 2px 0 0;min-height:2px}
        .jb-ai-l{list-style:none;margin:12px 0 0;padding:0;display:grid;gap:6px}.jb-ai-l li{display:flex;flex-wrap:wrap;gap:4px 10px;font-size:13px;align-items:baseline}
        #jb-q .jq{display:flex;flex-direction:column;gap:6px}.jq-h{margin:10px 0 2px;font-size:12px;text-transform:uppercase;letter-spacing:.06em;color:var(--muted)}
        .jq-ai{display:flex;gap:8px;align-items:center;font-size:13px}.jq-ai svg{width:16px;height:16px;flex:none}
        .jq-r{display:grid;grid-template-columns:minmax(150px,1.4fr) minmax(120px,1fr) minmax(120px,1.2fr) minmax(140px,1.2fr);gap:4px 12px;align-items:center;padding:7px 0;border-top:1px solid var(--line);font-size:13px}
        .jq-n{display:flex;flex-direction:column;min-width:0}.jq-n b,.jq-n span{overflow:hidden;text-overflow:ellipsis;white-space:nowrap}.jq-n span{font-size:11px}
        .jq-st{display:flex;gap:5px;align-items:center;font-size:12px;min-width:0}.jq-st svg{width:14px;height:14px;flex:none}.jq-run svg{animation:jqspin 1.4s linear infinite}
        @keyframes jqspin{to{transform:rotate(360deg)}}@media (prefers-reduced-motion:reduce){.jq-run svg{animation:none}}
        .jq-bar{position:relative;height:18px;border-radius:5px;background:var(--bg);overflow:hidden;border:1px solid var(--line)}.jq-bar i{position:absolute;inset:0 auto 0 0;background:var(--accent);opacity:.55}
        .jq-bar span{position:relative;display:block;text-align:center;font-size:11px;line-height:16px;font-variant-numeric:tabular-nums;font-weight:600}
        .jq-ind i{width:30%;animation:jqind 1.6s ease-in-out infinite alternate}@keyframes jqind{from{left:0}to{left:70%}}@media (prefers-reduced-motion:reduce){.jq-ind i{animation:none}}
        .jq-nums{display:flex;flex-wrap:wrap;gap:2px 10px;font-size:12px;font-variant-numeric:tabular-nums}.jq-what{grid-column:1/-1;font-size:12px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
        .jq-foot{font-size:11px;margin:6px 0 0}.jq-idle{margin:6px 0;font-size:13px}
        @media (max-width:700px){.jq-r{grid-template-columns:1fr 1fr}.jq-bar{grid-column:1/-1}.jq-nums{grid-column:1/-1}}
        .jb-ai-j{display:inline-flex;align-items:center;gap:4px;border:0;background:none;padding:0;font:inherit;color:inherit;cursor:pointer}.jb-ai-j svg{width:14px;height:14px}
        .jb-ai-log{flex-basis:100%;display:flex;flex-direction:column;gap:4px;margin:6px 0 4px 18px}
        .jb-ai-q{border:1px solid var(--line);border-radius:var(--r);padding:6px 10px;background:var(--panel)}.jb-ai-q>summary{display:flex;flex-wrap:wrap;gap:4px 10px;cursor:pointer}
        .jb-ai-k{flex-basis:100%;color:var(--muted);overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
        .jb-ai-q h5{margin:10px 0 4px;font-size:12px;color:var(--muted);font-weight:600}.jb-ai-q details>summary{cursor:pointer;margin-top:10px;font-size:12px;color:var(--muted)}
        .jb-ai-q pre{white-space:pre-wrap;word-break:break-word;font-size:12px;max-height:340px;overflow:auto;margin:0;padding:8px;background:var(--bg);border-radius:6px}
        .jb-ck{border:1px solid var(--line);border-radius:var(--r);background:var(--panel);padding:12px 14px;margin-bottom:24px}.jb-ck-top{display:flex;gap:12px;align-items:center;justify-content:space-between;flex-wrap:wrap}.jb-ck-top p{margin:0;flex:1;min-width:220px;font-size:13px}
        .jb-ck-l{list-style:none;margin:12px 0 0;padding:0;display:grid;grid-template-columns:repeat(auto-fill,minmax(280px,1fr));gap:8px 16px}.jb-ck-l li{display:flex;gap:8px;align-items:flex-start;font-size:13px}.jb-ck-l li svg{flex:none;margin-top:2px;width:15px;height:15px}
        .jb-ck-l .ck-n{font-size:12px}.ck-ok svg{color:var(--good,#3a9d6a)}.ck-nokey svg{color:var(--muted)}.ck-unreadable svg,.ck-down svg{color:var(--warn,#c08a2b)}
        .jb-gh{font-size:12px;letter-spacing:.06em;text-transform:uppercase;color:var(--muted);font-weight:600;margin:22px 0 8px}
        .jb-j{border:1px solid var(--line);border-radius:calc(var(--r,8px) + 4px);background:var(--panel);margin-bottom:10px;overflow:hidden}
        .jb-card{display:grid;grid-template-columns:44px minmax(0,1fr) auto auto;gap:16px;align-items:center;padding:14px 16px}
        .jb-ic{width:44px;height:44px;border-radius:12px;display:grid;place-items:center;color:var(--jc);background:color-mix(in srgb,var(--jc) 13%,transparent)}
        .jb-ic svg{width:22px;height:22px}
        .jb-running .jb-ic svg{animation:jbpulse 1.6s ease-in-out infinite}
        @keyframes jbpulse{50%{opacity:.45}}
        @media (prefers-reduced-motion:reduce){.jb-running .jb-ic svg{animation:none}}
        .jb-tx{display:flex;flex-direction:column;gap:3px;min-width:0}
        .jb-tx b{font-size:15px;font-weight:650;letter-spacing:.01em}
        .jb-tx>span{font-size:13.5px;color:var(--muted)}
        .jb-tags{display:flex;gap:5px;flex-wrap:wrap;margin-top:4px}.jb-tags .chip{font-size:11.5px}
        .jb-note{font-size:12.5px;margin-top:2px}
        .jb-err{font-size:12.5px;margin-top:4px;padding:6px 8px;border-radius:6px;background:var(--hover)}
        .jb-stats{display:flex;gap:8px}
        .jb-health{margin:6px 0 14px}.jb-health ul{list-style:none;margin:6px 0 0;padding:0;display:flex;flex-direction:column;gap:4px;font-size:13px}.jb-hq>span:first-child{font-weight:600}.jb-hn{font-size:12px;margin-left:12px}
        .jb-stat{width:112px;border:1px solid var(--line);border-radius:10px;overflow:hidden;text-align:center;background:var(--bg)}
        .jb-sh{font-size:10.5px;text-transform:uppercase;letter-spacing:.07em;font-weight:600;padding:4px 0;background:var(--hover);color:var(--muted)}
        .jb-sv{font-size:16px;font-weight:650;padding:7px 4px 1px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
        .jb-ss{font-size:11.5px;color:var(--muted);padding:0 4px 7px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
        .jb-stat:not(:has(.jb-ss)) .jb-sv{padding-bottom:9px}
        .jb-live .jb-sh{background:color-mix(in srgb,var(--jc) 18%,transparent);color:var(--jc)}
        .jb-soft .jb-ss{color:var(--text)}
        .jb-paused .jb-ic{filter:grayscale(1);opacity:.6}.jb-paused .jb-tx b{color:var(--muted)}
        .jb-btns{display:flex;flex-direction:column;gap:6px;min-width:112px}
        .jb-btns .btn{justify-content:center;display:flex;gap:6px;align-items:center}.jb-btns svg{width:14px;height:14px}
        .jb-more{border-top:1px solid var(--line);padding:12px 16px 14px 76px;display:flex;flex-direction:column;gap:10px;font-size:13px;background:var(--bg)}
        .jb-ctl{display:flex;gap:14px;flex-wrap:wrap;align-items:center}
        .jb-pace{display:flex;gap:6px;align-items:center;color:var(--muted);white-space:nowrap}
        .jb-h ol{list-style:none;margin:6px 0 0;padding:0;display:flex;flex-direction:column;gap:3px}
        .jb-h li{display:grid;grid-template-columns:120px 110px 1fr;gap:10px;font-size:12.5px}
        @media (max-width:760px){.jb-card{grid-template-columns:44px minmax(0,1fr)}.jb-stats,.jb-btns{grid-column:1/-1}.jb-stat{flex:1;width:auto}.jb-btns{flex-direction:row;flex-wrap:wrap}
          .jb-more{padding-left:16px}.jb-h li{grid-template-columns:1fr 1fr}.jb-h li span:last-child{grid-column:1/-1}}
      `);
    }
  });
})();
