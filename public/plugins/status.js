/* System status — boot sequence, live connection/sync/AI panel and an activity log.
   Everything you'd want to know about what THING is doing, without getting in the way. */
(() => {
  const G = window.__status = window.__status || { log: [], lat: [], booted: false };
  if (!G.style) {
    G.style = document.createElement('style');
    G.style.textContent = `
      .st-boot{position:fixed;right:18px;bottom:18px;z-index:90;cursor:pointer;transition:opacity .4s, transform .4s}
      .st-boot.out{opacity:0;transform:translateY(8px);pointer-events:none}
      .st-term{width:300px;border-radius:var(--r-l);background:rgba(18,17,25,.92);backdrop-filter:blur(14px);-webkit-backdrop-filter:blur(14px);color:#d9d6e8;box-shadow:0 18px 50px rgba(0,0,0,.28),inset 0 0 0 1px rgba(255,255,255,.07);padding:12px 14px 11px;font:11.5px/1.7 "JetBrains Mono",ui-monospace,monospace;animation:stin .45s cubic-bezier(.2,1.3,.4,1);overflow:hidden;transition:width .45s cubic-bezier(.2,.9,.2,1), padding .45s, border-radius .45s}
      @keyframes stin{from{opacity:0;transform:translateX(24px) scale(.96)}}
      .st-term .st-lines{max-height:160px;transition:max-height .45s, opacity .3s}
      .st-boot.mini .st-term{width:118px;padding:8px 12px;border-radius:999px}
      .st-boot.mini .st-lines,.st-boot.mini .st-prog,.st-boot.mini .hd span{max-height:0;opacity:0;margin:0}
      .st-boot.mini .hd{margin:0}
      .st-boot.mini .hd b{color:#4cc38a}
      .st-term .hd{display:flex;align-items:center;gap:9px;margin-bottom:7px;font:700 12px/1 ui-sans-serif,system-ui;color:#fff;letter-spacing:.02em;white-space:nowrap;transition:margin .4s}
      .st-term .hd i{flex:none;width:18px;height:18px;border-radius:var(--r-s);background:conic-gradient(from 210deg,#5b5bd6,#b06bd6,#ff7a8a,#5b5bd6);position:relative}
      .st-term .hd i:after{content:"";position:absolute;inset:5px;border-radius:50%;background:#121119}
      .st-term .hd span{margin-left:auto;font:500 11px/1 "JetBrains Mono",monospace;color:#7d7a90}
      .st-line{display:flex;gap:10px;opacity:0;transform:translateX(-6px);transition:opacity .2s,transform .2s}
      .st-line.in{opacity:1;transform:none}
      .st-line .k{color:#7d7a90;width:14px}
      .st-line .v{margin-left:auto;color:#7d7a90;white-space:nowrap}
      .st-line .v.ok{color:#4cc38a}.st-line .v.warn{color:#e5a24a}.st-line .v.off{color:#7d7a90}
      .st-spin{display:inline-block;width:10px;height:10px;border:1.5px solid #7d7a90;border-top-color:#b28cff;border-radius:50%;animation:stsp .7s linear infinite;vertical-align:-1px}
      @keyframes stsp{to{transform:rotate(360deg)}}
      .st-prog{height:2px;border-radius:var(--r-m);background:rgba(255,255,255,.07);margin-top:8px;overflow:hidden;transition:opacity .3s}
      .st-prog i{display:block;height:100%;width:0;background:linear-gradient(90deg,#5b5bd6,#b06bd6,#ff7a8a);transition:width .3s}
      .st-card{border-radius:var(--r-l);border:1px solid var(--line);background:var(--panel);padding:8px 10px;font-size:12px;cursor:pointer;transition:box-shadow .2s}
      .st-card:hover{box-shadow:0 4px 14px rgba(0,0,0,.06)}
      .st-row{display:flex;align-items:center;gap:8px;height:22px}
      .st-row .lbl{color:var(--muted);width:34px;font-weight:600;font-size:11px;letter-spacing:.04em}
      .st-row .val{font-variant-numeric:tabular-nums;flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
      .st-dot{width:7px;height:7px;border-radius:50%;background:var(--faint);flex:none;position:relative}
      .st-dot.ok{background:var(--ok)}.st-dot.warn{background:var(--client)}.st-dot.err{background:var(--danger)}
      .st-dot.ping:after{content:"";position:absolute;inset:-4px;border-radius:50%;border:1.5px solid currentColor;color:var(--ok);animation:stping .8s ease-out}
      @keyframes stping{from{transform:scale(.4);opacity:1}to{transform:scale(1.6);opacity:0}}
      .st-spark{width:56px;height:16px;flex:none}
      .st-grid{display:grid;grid-template-columns:repeat(3,1fr);gap:10px}
      .st-tile{background:var(--bg);border:1px solid var(--line);border-radius:var(--r-l);padding:10px 12px}
      .st-tile .v{font:700 17px/1.2 ui-sans-serif,system-ui;font-variant-numeric:tabular-nums}
      .st-tile .l{font-size:11px;color:var(--muted);margin-top:2px}
      .st-log{font:11.5px/1.7 "JetBrains Mono",ui-monospace,monospace;background:var(--bg);border:1px solid var(--line);border-radius:var(--r);padding:8px 10px;max-height:220px;overflow:auto}
      .st-log div{display:flex;gap:10px}.st-log span{color:var(--muted)}
    `;
    document.head.appendChild(G.style);
  }
  const fmtAgo = t => { if (!t) return '—'; const s = Math.round((Date.now() - t) / 1000); return s < 5 ? 'just now' : s < 60 ? s + 's ago' : s < 3600 ? Math.round(s / 60) + 'm ago' : Math.round(s / 3600) + 'h ago'; };
  const fmtBytes = b => b > 1e6 ? (b / 1e6).toFixed(1) + ' MB' : b > 1e3 ? Math.round(b / 1e3) + ' KB' : (b || 0) + ' B';
  const fmtUp = s => s > 86400 ? Math.floor(s / 86400) + 'd ' + Math.floor(s % 86400 / 3600) + 'h' : s > 3600 ? Math.floor(s / 3600) + 'h ' + Math.floor(s % 3600 / 60) + 'm' : Math.floor(s / 60) + 'm';
  const log = (msg, kind = '') => { G.log.push({ t: Date.now(), msg, kind }); if (G.log.length > 200) G.log.shift(); };

  Cadence.registerPlugin({
    id: 'status', name: 'System status', version: '1.0.0', icon: '<path d="M4 16a8 8 0 0116 0"/><path d="M12 16l4-5"/>', color: '#64748b', category: 'System', tagline: 'Sync, latency & health',
    description: 'Boot sequence, a live panel for NAS connection, sync, AI and caches, and an activity log of what ' + window.CadenceAppName + ' is doing.',
    setup(api) {
      const settings = () => Object.assign({ boot: true }, api.storage.get('settings') || {});
      let phase = G.phase || 'idle'; let widget = null;

      /* ------------ events */
      api.on('sync', e => {
        if (e.phase === 'push') { phase = 'saving'; }
        if (e.phase === 'saved' || e.phase === 'pulled') { phase = 'idle'; if (e.ms != null) { G.lat.push(e.ms); if (G.lat.length > 24) G.lat.shift(); } if (e.phase === 'saved') log(`saved · ${e.ms} ms`, 'ok'); else if (e.first) log(`loaded workspace · ${e.ms} ms`, 'ok'); }
        if (e.phase === 'connected') { G.connectedAt = Date.now(); log('connected to NAS', 'ok'); G.onConnect && G.onConnect(e.health); }
        if (e.phase === 'error') { phase = 'error'; log('sync error: ' + e.error, 'err'); }
        G.phase = phase; paint(e.phase === 'saved' || e.phase === 'pulled');
      });
      api.on('*', (p, ev) => {
        if (ev === 'sync' || ev === 'render' || ev === 'render:side') return;
        const name = p && (p.title || p.name || (p.meeting && 'meeting')) || '';
        log(`${ev}${name ? ' · ' + String(name).slice(0, 40) : ''}`);
      });

      /* ------------ new version on the NAS → offer a reload (once) */
      function checkBuild(h) {
        if (!h || !h.build) return;
        if (!G.build) { G.build = h.build; return; }

      }
      // the reload offer moved into core (always on); keep the build for the status panel only
      /* ------------ periodic health ping (NAS only) */
      async function ping() {
        if (api.system().mode !== 'nas') return null;
        const t0 = performance.now();
        try { const r = await fetch('api/health', { cache: 'no-store' }); const j = await r.json(); const ms = Math.round(performance.now() - t0); G.health = j; checkBuild(j); G.pingMs = ms; G.lat.push(ms); if (G.lat.length > 24) G.lat.shift(); paint(true); return j; }
        catch (e) { G.pingMs = null; phase = 'error'; log('NAS unreachable', 'err'); paint(); return null; }
      }
      clearInterval(G.pingT); G.pingT = setInterval(ping, 20000);

      /* ------------ status lives in the footer's sync line: hover for details, click for the panel */
      if (!G.clickBound) { G.clickBound = true; document.addEventListener('click', e => { if (e.target.closest('#sync') && G.open) G.open(); }); }
      api.on('render:side', () => paint());
      function paint(pinged) {
        const el = document.getElementById('sync'); if (!el) return;
        const sys = api.system(), nas = sys.mode === 'nas', ms = G.pingMs ?? sys.latency;
        const state = phase === 'saving' ? 'busy' : phase === 'error' ? 'err' : (sys.status === 'synced' ? 'ok' : '');
        el.className = 'sync clickable ' + state;
        const label = phase === 'saving' ? 'Saving…' : phase === 'error' ? 'Offline · retrying' : nas ? 'Synced to NAS' : sys.mode === 'claude' ? 'Synced' : 'This browser';
        el.innerHTML = `<i class="${pinged && state === 'ok' ? 'ping' : ''}"></i><span>${label}</span>${nas && ms != null && state === 'ok' ? `<span class="ms">${ms} ms</span>` : ''}`;
        el.title = `${nas ? 'NAS' : sys.mode} · ${ms != null ? ms + ' ms' : '—'}\nLast sync: ${fmtAgo(sys.lastSyncAt)}\nClick for system details`;
      }
      clearInterval(G.paintT); G.paintT = setInterval(() => paint(), 5000);

      /* ------------ details panel */
      async function openPanel() {
        const h = await ping() || G.health, sys = api.system(), lat = G.lat.length ? G.lat : [0];
        // the AI Radar and the background jobs use (Ollama found on the box, or Claude), from the music side
        let ai = null; try { const r = await fetch('api/radar/ai-usage'); if (r.ok) ai = (await r.json()).ai || null; } catch (e) {}
        const avg = Math.round(lat.reduce((a, b) => a + b, 0) / lat.length), E = api.ui.esc;
        api.ui.modal('System', `
          <div class="st-grid">
            <div class="st-tile"><div class="v">${sys.mode === 'nas' ? 'NAS' : sys.mode === 'claude' ? 'Claude' : 'Browser'}</div><div class="l">Storage mode</div></div>
            <div class="st-tile"><div class="v">${G.pingMs ?? sys.latency ?? '—'} ms</div><div class="l">Latency · avg ${avg} ms</div></div>
            <div class="st-tile"><div class="v">${fmtAgo(sys.lastSyncAt)}</div><div class="l">Last sync</div></div>
            <div class="st-tile"><div class="v">${sys.plugins}</div><div class="l">Plugins active</div></div>
            ${h ? `<div class="st-tile"><div class="v">${fmtUp(h.uptime || 0)}</div><div class="l">Server uptime · ${E(h.node || '')}</div></div>
            <div class="st-tile"><div class="v">${fmtBytes(h.dataBytes)}</div><div class="l">Data · ${h.backups} daily backups</div></div>
            <div class="st-tile"><div class="v">${h.logos}</div><div class="l">Logos cached</div></div>
            <div class="st-tile"><div class="v">${ai ? E(ai.split(' (')[0]) : 'Off'}</div><div class="l">AI${ai && ai.includes(' (') ? ' · ' + E(ai.split(' (')[1].replace(/\)$/, '')) : ''}</div></div>
            <div class="st-tile"><div class="v">${h.auth ? 'On' : 'Off'}</div><div class="l">Login protection</div></div>
            <div class="st-tile"><div class="v">v${E(h.version || '?')}</div><div class="l">Server · app v${E(sys.version)}</div></div>` : ''}
          </div>
          <div class="field"><label>Activity</label><div class="st-log">${G.log.slice().reverse().slice(0, 80).map(l => `<div><span>${new Date(l.t).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' })}</span><b style="font-weight:500;color:${l.kind === 'err' ? 'var(--danger)' : l.kind === 'ok' ? 'var(--ok)' : 'inherit'}">${E(l.msg)}</b></div>`).join('') || '<span>Nothing yet</span>'}</div></div>
          <label class="row muted" style="align-items:center;gap:8px;font-size:13px"><input type="checkbox" id="st-bootset" ${settings().boot ? 'checked' : ''}> Show the boot sequence when ${window.CadenceAppName} opens</label>`,
          `<button class="btn" id="st-ping" style="margin-right:auto">↻ Re-check</button><button class="btn primary" data-act="close-modal">Close</button>`, 'wide');
        document.querySelector('#st-bootset').onchange = e => api.storage.set('settings', { ...settings(), boot: e.target.checked });
        document.querySelector('#st-ping').onclick = () => openPanel();
      }
      G.open = openPanel;
      api.commands.add({ title: 'System status', run: () => openPanel() });

      // ---- Problems: what went wrong on the NAS or in this browser, newest first (user, 2026-11-17) ----
      const PR = { d: null, at: 0 };
      const KIND = { error: ['Error', 'circle-alert'], failed: ['Failed request', 'circle-alert'], stopped: ['Stopped unexpectedly', 'power'], stuck: ['Froze', 'hourglass'], slow: ['Slow', 'clock'], browser: ['In the browser', 'monitor'] };
      const prLoad = async () => {
        // background jobs on the NAS (server/lib/scheduler.js): the app's and the music side's
        const jobs = async u => { try { const r = await fetch(u); return r.ok ? await r.json() : []; } catch (e) { return []; } };
        // both at once, and the Problems list from this device's last copy first (2026-11-19)
        const log = api.cached('api/problems', v => { PR.d = v; });   // hands over the saved copy before anything waits
        const [j1, j2] = await Promise.all([jobs('api/jobs'), jobs('api/radar/jobs')]); PR.jobs = [...j1, ...j2];
        try { await log; } catch (e) { PR.d = PR.d && !PR.d.error ? PR.d : { error: e.message }; } PR.at = Date.now(); if (api.ui.currentRoute() === 'view-problems') api.ui.refresh(); };
      // the same problem over and over (2026-12-10, "this could be presented better"): one card, how many times, when it
      // started, and the range of the numbers that differ (seconds held up); the newest copy is the one shown
      const groups = list => { const m = new Map();
        for (const x of list) { const k = x.kind + '|' + String(x.msg || '').replace(/\d+(\.\d+)?/g, '#'); const g = m.get(k);
          const sec = /(\d+(?:\.\d+)?)s\b/.exec(String(x.msg || '')); const v = sec ? +sec[1] * 1000 : null;
          if (g) { g.n++; if (x.at < g.first) g.first = x.at; if (x.at > g.x.at) g.x = x; if (v != null) g.ms.push(v); }
          else m.set(k, { x, n: 1, first: x.at, ms: v != null ? [v] : [] }); }
        return [...m.values()].sort((a, b) => b.x.at - a.x.at); };
      api.views.add({ id: 'problems', title: 'Problems', icon: '🩺', subtitle: 'Errors, freezes and slow spots on the server and in this browser', render: el => {
        if (api.system().mode !== 'nas') { el.innerHTML = '<p class="muted">The Problems log lives on the NAS.</p>'; return; }
        if (!PR.d || Date.now() - PR.at > 15e3) { prLoad(); if (!PR.d) { el.innerHTML = api.ui.skeleton(5, 'Loading the log'); return; } }
        if (PR.d.error) { el.innerHTML = `<p class="muted">Couldn't read the log: ${api.ui.esc(PR.d.error)}</p>`; return; }
        const E = api.ui.esc, list = PR.d, f = PR.f || 'all';
        const shown = list.filter(x => f === 'all' || (f === 'serious' ? ['error', 'failed', 'stopped', 'stuck', 'browser'].includes(x.kind) : x.kind === f));
        const counts = k => list.filter(x => x.kind === k).length;
        el.innerHTML = `<div class="pr">
          <div class="pr-bar"><div class="pr-f">${[['all', 'Everything'], ['serious', 'Errors and freezes'], ['slow', 'Slow']].map(([k, l]) => `<button class="chip${f === k ? ' on' : ''}" data-pf="${k}">${l}</button>`).join('')}</div>
            <div><button class="btn ghost" id="pr-re">${api.ui.icon('refresh-cw')}Check again</button>${list.length ? `<button class="btn ghost" id="pr-clear">Clear the log</button>` : ''}</div></div>
          ${!list.length ? '<p class="muted">Nothing has gone wrong that ' + window.CadenceAppName + ' noticed.</p>' : `<p class="muted pr-sum">${[['stopped', 'unexpected stops'], ['error', 'errors'], ['stuck', 'freezes'], ['slow', 'slow spots'], ['browser', 'browser errors']].map(([k, l]) => counts(k) ? counts(k) + ' ' + l : '').filter(Boolean).join(' · ')}</p>
          <ul class="pr-l">${groups(shown).map(({ x, n, first, ms }) => { const [label, ic] = KIND[x.kind] || [x.kind, 'circle-alert'];
            return `<li class="pr-${E(x.kind)}"><span class="pr-ic">${api.ui.icon(ic)}</span><div><div class="pr-h"><b>${E(label)}</b>${n > 1 ? `<span class="pr-n">${n} times</span>` : ''}<span class="muted">${n > 1 ? `latest ${E(new Date(x.at).toLocaleString())}, first ${E(new Date(first).toLocaleString())}${ms.length > 1 ? ` · ${(Math.min(...ms) / 1000).toFixed(1)} to ${(Math.max(...ms) / 1000).toFixed(1)} s` : ''}` : E(new Date(x.at).toLocaleString())}${x.mb ? ` · ${x.mb} MB in use` : ''}</span></div><div class="pr-m">${E(x.msg)}</div>
              ${x.stack || x.where || x.doing || x.before || x.lastMb || x.detail ? `<details><summary>Details</summary><pre>${E([x.where && 'Page: ' + x.where, x.detail && 'Sizes: ' + x.detail, x.doing && 'Was serving: ' + x.doing, x.lastMb && 'Memory in use before it stopped: ' + x.lastMb + ' MB', x.lastVersion && 'Version: ' + x.lastVersion, x.version && 'Version: ' + x.version, x.before, x.stack].filter(Boolean).join('\n'))}</pre></details>` : ''}</div></li>`; }).join('')}</ul>`}</div>`;
        el.querySelector('.pr').insertAdjacentHTML('beforeend', jobsHtml(PR.jobs || []));
        el.querySelectorAll('[data-pf]').forEach(b => b.onclick = () => { PR.f = b.dataset.pf; api.ui.refresh(); });
        const re = el.querySelector('#pr-re'); if (re) re.onclick = () => { PR.d = null; prLoad(); };
        const cl = el.querySelector('#pr-clear'); if (cl) cl.onclick = async () => { await fetch('api/problems', { method: 'DELETE' }); PR.d = null; prLoad(); api.ui.toast('Cleared the Problems log'); };
      } });
      // Background work: one line per job, plain words (no red, no countdowns): what it is, what it's doing, when it last ran
      const ago = t => { const m = Math.round((Date.now() - t) / 60e3); return m < 1 ? 'just now' : m < 60 ? m + ' min ago' : m < 1440 ? Math.round(m / 60) + ' h ago' : Math.round(m / 1440) + ' d ago'; };
      const until = t => { const m = Math.round((t - Date.now()) / 60e3); return m < 1 ? 'in a moment' : m < 60 ? 'in ' + m + ' min' : m < 1440 ? 'in ' + Math.round(m / 60) + ' h' : 'in ' + Math.round(m / 1440) + ' d'; };
      const dur = ms => ms < 1000 ? ms + ' ms' : ms < 60e3 ? (ms / 1000).toFixed(1) + ' s' : Math.round(ms / 60e3) + ' min';
      function jobsHtml(list) {
        if (!list.length) return '';
        const E = api.ui.esc, order = { running: 0, waiting: 1, scheduled: 2, finished: 3, stopped: 4 };
        const now = j => j.state === 'running' ? 'Running now' : j.state === 'waiting' ? (j.waiting ? j.waiting.charAt(0).toUpperCase() + j.waiting.slice(1) : 'Waiting its turn') : j.state === 'finished' ? 'Finished' : j.state === 'stopped' ? 'Stopped' : j.next ? 'Next ' + until(j.next) : '';
        const last = j => !j.last ? 'Not run yet' : `Last ran ${ago(j.last.at)}, took ${dur(j.last.ms)}${j.last.ok ? (j.last.note ? ' · ' + j.last.note : '') : ' · didn’t finish: ' + j.last.error}`;
        return `<h3 class="pr-jh">Background work</h3><p class="muted pr-sum">Heavy jobs take turns, one at a time. <a href="#view-jobs">Run, pause or change them on the Background work page</a>.</p>
          <ul class="pr-jobs">${list.slice().sort((a, b) => (order[a.state] - order[b.state]) || a.label.localeCompare(b.label)).map(j => `<li class="${j.last && !j.last.ok ? 'pr-jfail' : ''}">
            <span class="pr-ic">${api.ui.icon(j.state === 'running' ? 'loader' : j.state === 'waiting' ? 'hourglass' : j.state === 'finished' ? 'check' : 'clock')}</span>
            <div><div class="pr-h"><b>${E(j.label)}</b><span class="muted">${j.where === 'music' ? 'Music side' : 'App'}${j.heavy ? ' · takes turns' : ''}</span></div>
            <div class="pr-m">${E(now(j))} · ${E(last(j))}</div></div></li>`).join('')}</ul>`;
      }
      api.commands.add({ title: 'Problems', run: () => api.ui.navigate('view-problems') });
      if (!document.getElementById('pr-css')) { const st = document.createElement('style'); st.id = 'pr-css'; st.textContent = `
        .pr-bar{display:flex;justify-content:space-between;gap:10px;flex-wrap:wrap;align-items:center;margin-bottom:8px} .pr-f{display:flex;gap:6px;flex-wrap:wrap}
        .pr-l{list-style:none;padding:0;margin:8px 0;display:flex;flex-direction:column;gap:8px} .pr-l li{display:flex;gap:10px;border:1px solid var(--line);border-radius:var(--r-l);padding:10px 12px;background:var(--panel)}
        .pr-ic{color:var(--muted);flex:none} .pr-ic svg{width:16px;height:16px} .pr-error .pr-ic,.pr-stopped .pr-ic,.pr-failed .pr-ic{color:var(--warn,#c08a2c)} .pr-stuck .pr-ic{color:var(--accent)}
        .pr-jh{font-size:14px;margin:20px 0 2px} .pr-jobs{list-style:none;padding:0;margin:8px 0;display:flex;flex-direction:column;gap:6px}
        .pr-jobs li{display:flex;gap:10px;border:1px solid var(--line);border-radius:var(--r-l);padding:8px 12px;background:var(--panel)} .pr-jobs li>div{flex:1;min-width:0}
        .pr-jfail .pr-ic{color:var(--warn,#c08a2c)}
        .pr-l li>div{flex:1;min-width:0} .pr-h{display:flex;gap:10px;flex-wrap:wrap;align-items:baseline;font-size:13px} .pr-h .muted{font-size:12px} .pr-n{font-size:12px;padding:0 8px;border-radius:999px;background:var(--accent-soft)} .pr-m{font-size:13px;margin-top:2px;word-break:break-word}
        .pr-l pre{white-space:pre-wrap;word-break:break-word;font-size:11px;background:var(--hover);padding:8px;border-radius:var(--r-s);max-height:260px;overflow:auto} .pr-l summary{cursor:pointer;font-size:12px;color:var(--muted)}`;
        document.head.appendChild(st); }
      api.onSettings(() => openPanel());

      /* ------------ boot sequence (once per page load) */
      if (!G.booted) {
        G.booted = true; log('boot');
        if (settings().boot) { if (window.CadenceIsland && api.plugins && api.plugins.enabled('island')) islandBoot(); else boot(); }
      }
      // startup inside the Island: connecting… → result → ready
      async function islandBoot() {
        const I = window.CadenceIsland, sleep = ms => new Promise(r => setTimeout(r, ms));
        const n = { spin: true, title: 'Connecting…', sub: window.CadenceAppName + ' v' + api.system().version, sticky: true };
        // the notice's own handle: updating or dismissing "whatever's on the Island" could hit another notice and leave
        // this one stuck on Connecting… (fixed 2026-11-20)
        const t0 = Date.now(), hn = I.show(n);
        const h = await new Promise(r => { G.onConnect = r; setTimeout(() => r(null), 2500); });
        await sleep(Math.max(0, 1500 - (Date.now() - t0)));           // every step stays readable
        const sys = api.system();
        n.title = sys.mode === 'nas' ? 'Connected to NAS' : sys.mode === 'claude' ? 'Claude storage' : 'Local mode';
        n.sub = sys.mode === 'nas' ? `${sys.latency ?? '—'} ms · loading…` : 'loading…'; hn.update({ title: n.title, sub: n.sub });
        await sleep(1600);
        const s2 = api.system();
        hn.update({ title: `${window.CadenceAppName || 'Ready'} is ready`, sub: 'Synced with the NAS' });
        await sleep(1500);
        hn.dismiss();
        I.show({ check: true, ms: 4200, title: 'Ready', sub: [`${s2.plugins} plugins`, h ? `${h.logos} logos cached` : ''].filter(Boolean).join(' · '), onClick: () => openPanel() });
        paint(true);
      }
      function boot() {
        const ov = document.createElement('div'); ov.className = 'st-boot';
        ov.innerHTML = `<div class="st-term"><div class="hd"><i></i><b>Starting…</b><span style="margin-left:auto;font:500 10.5px/1 'JetBrains Mono',monospace;color:#7d7a90">v${api.system().version}</span></div><div class="st-lines"></div><div class="st-prog"><i></i></div></div>`;
        document.body.appendChild(ov);
        let skip = false; ov.addEventListener('click', () => { skip = true; finish(); openPanel(); });
        const lines = ov.querySelector('.st-lines'), prog = ov.querySelector('.st-prog i');
        const steps = [];
        const line = (label) => { const el = document.createElement('div'); el.className = 'st-line'; el.innerHTML = `<span class="k">▸</span><span>${label}</span><span class="v"><span class="st-spin"></span></span>`; lines.appendChild(el); requestAnimationFrame(() => el.classList.add('in')); return (txt, cls = 'ok') => { el.querySelector('.v').className = 'v ' + cls; el.querySelector('.v').textContent = txt; }; };
        const wait = ms => new Promise(r => setTimeout(r, skip ? 0 : ms));
        const connected = new Promise(r => { G.onConnect = r; setTimeout(() => r(null), 1500); });
        (async () => {
          let done = line('Booting core'); await wait(160); done('ok'); prog.style.width = '15%';
          done = line('Connecting to NAS'); const h = await connected; await wait(120);
          const sys = api.system();
          if (h || sys.mode === 'nas') done(`ok · ${sys.latency ?? '—'} ms`); else if (sys.mode === 'claude') done('Claude storage', 'ok'); else done('local mode', 'warn');
          prog.style.width = '40%';
          const s2 = api.system(); prog.style.width = '70%';
          done = line('Plugins'); await wait(140); done(`${s2.plugins} active`); prog.style.width = '88%';
          if (h) { done = line('Caches'); await wait(120); done(`${h.logos} logos · ${h.backups} backups`); }
          prog.style.width = '100%';
          ov.querySelector('.hd b').textContent = 'Ready';
          await wait(900); ov.classList.add('mini');          // collapse into a little pill
          await wait(1400); finish();
        })();
        function finish() { if (ov.classList.contains('out')) return; ov.classList.add('out'); setTimeout(() => ov.remove(), 500); paint(true); }
      }
    }
  });
})();
