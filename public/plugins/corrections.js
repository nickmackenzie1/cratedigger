/* AI corrections (user, 2026-12-05: "the things it tidies up, song artists… another screen where you look at the
   corrections to monitor and roll back if needed"). Two lists, newest first:
     Radio names   what a station sent, what the rules made of it, what the AI made of it, how many plays that changed.
                   Undo (back to the rules' split, never asked again), Fix (your own artist and song), Ask again.
     Song matches  a chart's or Pitchfork's title the AI matched to a song spelled differently. Undo or Ask again.
   Server: radio.js names/undoName/fixName/askAgain, lib/song-match.js list/setMatch. */
(() => {
  Cadence.registerPlugin({
    id: 'corrections', name: 'AI corrections', version: '1.0.0', category: 'System', color: '#64748b',
    icon: '<path d="M3 12a9 9 0 1 0 3-6.7L3 8"/><path d="M3 3v5h5"/>',
    tagline: 'Check what the AI tidied up, and take any of it back',
    description: 'Every radio song name the AI tidied and every song it matched across sources: what came in, what it became and how many plays it changed. Undo any of them (back to how the rules read it), fix one by hand, or have it asked again.',
    setup(api) {
      const E = api.ui.esc, ic = n => api.ui.icon(n);
      const S = { tab: 'names', kind: 'all', q: '', d: null, busy: false, edit: null };
      const KINDS = { names: [['all', 'All'], ['changed', 'Changed'], ['notsong', 'Not a song'], ['kept', 'Left as it was'], ['undone', 'Undone'], ['yours', 'Fixed by you'], ['waiting', 'Waiting']],
        matches: [['all', 'All'], ['matched', 'Matched'], ['none', 'No match'], ['undone', 'Undone']], venues: [] };
      const NOT = { show: 'a show', station: "the station's name or its software", ad: 'an ad', other: 'a show or ad label' };
      const SCOPE = { hot100: 'Hot 100', bb200: 'Billboard 200', pf: 'Pitchfork' };
      const when = t => t ? new Date(t * 1000).toLocaleString('en-CA', { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' }) : '';
      const who = b => b === 'you' ? 'you' : b === 'rules' ? 'the rules' : String(b || '').replace(/^Ollama \((.*)\)$/, 'Ollama $1');
      const load = async more => {
        S.busy = true;
        const last = more && S.d && S.d.rows.length ? S.d.rows[S.d.rows.length - 1].at : null;
        const u = (S.tab === 'names' ? 'api/radio/names' : S.tab === 'venues' ? 'api/radar/venues' : 'api/radar/matches') + `?limit=50&kind=${S.kind}&q=${encodeURIComponent(S.q)}${last ? '&before=' + last : ''}`;
        try { const r = await fetch(u); let d = await r.json();
          if (S.tab === 'venues') { const q = S.q.toLowerCase(); d = { counts: {}, rows: d.filter(g => !q || [g.to, ...g.names].some(n => n.toLowerCase().includes(q))) }; S.d = d; S.more = false; }
          else { S.d = more && S.d ? { counts: d.counts, rows: S.d.rows.concat(d.rows) } : d; S.more = d.rows.length === 50; } }
        catch { S.d = { counts: {}, rows: [], error: true }; }
        S.busy = false; if (api.ui.currentRoute() === 'view-corrections') api.ui.refresh();
      };
      const post = async (u, body, done) => {
        try { const r = await fetch(u, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }); const d = await r.json(); if (!r.ok) throw new Error(d.error || 'HTTP ' + r.status); api.ui.toast(done); S.edit = null; load(); }
        catch (e) { api.ui.toast(`Couldn't do that: ${e.message}`); }
      };
      const nameRow = (r, i) => {
        const became = r.kind === 'song' ? `<b>${E(r.artist)}</b> <span class="cx-s">${E(r.song)}</span>` : r.kind == null ? '<span class="muted">waiting to be asked</span>'
          : r.kind === 'kept' ? '<span class="muted">left as the rules read it</span>' : r.kind === 'undone' ? '<span class="muted">undone: as the rules read it</span>' : `<span class="muted">${E(NOT[r.kind] || r.kind)}: not counted as a play</span>`;
        const rule = r.rule && r.rule.artist ? `${E(r.rule.artist)} <span class="cx-s">${E(r.rule.song)}</span>` : `<span class="cx-s">${E(r.rule ? r.rule.song : r.raw)}</span> <span class="muted">(no artist)</span>`;
        return `<li class="cx-r">
          <div class="cx-raw" title="What the station sent">${E(r.raw)}</div>
          <div class="cx-cmp"><div><span class="cx-lb">Rules</span>${rule}</div><div>${ic('arrow-right')}</div><div><span class="cx-lb">${r.by === 'you' ? 'You' : r.by === 'rules' ? 'Rules: not music' : 'AI'}</span>${became}</div></div>
          <div class="cx-meta muted">${r.plays.toLocaleString()} play${r.plays === 1 ? '' : 's'}${r.stations.length ? ' · ' + E(r.stations.join(', ')) : ''}${r.by ? ' · ' + E(who(r.by)) : ''}${r.at ? ' · ' + E(when(r.at)) : ''}${r.note ? `<br>${E(r.note)}` : ''}</div>
          ${S.edit === i ? `<form class="cx-fix" data-i="${i}"><input class="inp" name="a" value="${E(r.artist || (r.rule && r.rule.artist) || '')}" placeholder="Artist" required><input class="inp" name="s" value="${E(r.song || (r.rule && r.rule.song) || '')}" placeholder="Song" required><button class="btn sm">Save</button><button type="button" class="btn sm ghost" data-cx="cancel">Cancel</button></form>`
          : `<div class="cx-b">${r.kind !== 'undone' && r.kind !== 'kept' && r.kind != null ? `<button class="btn sm" data-cx="undo" data-i="${i}">${ic('undo-2')} Undo</button>` : ''}<button class="btn sm ghost" data-cx="fix" data-i="${i}">${ic('pencil')} Fix</button>${r.kind != null ? `<button class="btn sm ghost" data-cx="again" data-i="${i}">${ic('refresh-cw')} Ask again</button>` : ''}</div>`}
        </li>`;
      };
      const matchRow = (r, i) => `<li class="cx-r">
          <div class="cx-raw">${E(r.artist)}: “${E(r.asked)}”</div>
          <div class="cx-cmp"><div><span class="cx-lb">Looked for</span><span class="cx-s">${E(r.asked)}</span></div><div>${ic('arrow-right')}</div><div><span class="cx-lb">${E(SCOPE[r.scope] || r.scope)}</span>${r.matched ? `<b>${E(r.matched)}</b>` : `<span class="muted">${r.by === 'you' ? 'undone: no match' : 'no match'}</span>`}</div></div>
          <div class="cx-meta muted">${E(who(r.by))}${r.at ? ' · ' + E(when(r.at)) : ''}</div>
          <div class="cx-b">${r.matched ? `<button class="btn sm" data-cx="mundo" data-i="${i}">${ic('undo-2')} Undo</button>` : ''}<button class="btn sm ghost" data-cx="magain" data-i="${i}">${ic('refresh-cw')} Ask again</button></div></li>`;
      // venues joined under one name (radar/lib/venues.mjs): the names, what they're shown as now, Undo
      const venueRow = (r, i) => `<li class="cx-r">
          <div class="cx-raw">${r.names.map(E).join(' · ')}</div>
          <div class="cx-cmp"><div><span class="cx-lb">Written as</span><span class="cx-s">${r.names.length} ways</span></div><div>${ic('arrow-right')}</div><div><span class="cx-lb">Shown as</span><b>${E(r.to)}</b></div></div>
          <div class="cx-meta muted">${E(who(r.by))}${r.at ? ' · ' + E(when(Math.round(r.at / 1000))) : ''}</div>
          <div class="cx-b"><button class="btn sm" data-cx="vundo" data-i="${i}">${ic('undo-2')} Undo</button></div></li>`;
      api.views.add({ id: 'corrections', title: 'AI corrections', icon: '↩️', subtitle: 'What the AI tidied up, to check and take back', render(el) {
        if (!S.d) { el.innerHTML = api.ui.skeleton(4, 'Loading'); if (!S.busy) load(); return; }
        const c = S.d.counts || {}, rows = S.d.rows || [];
        el.innerHTML = `<div class="cx">
          <div class="seg cx-tabs"><button data-tab="names" class="${S.tab === 'names' ? 'on' : ''}">Radio names</button><button data-tab="matches" class="${S.tab === 'matches' ? 'on' : ''}">Song matches</button><button data-tab="venues" class="${S.tab === 'venues' ? 'on' : ''}">Venues</button></div>
          <div class="kx-chips cx-k">${KINDS[S.tab].map(([k, l]) => `<button class="kx-chip${S.kind === k ? ' on' : ''}" data-k="${k}">${l}${c[k] != null ? ` <span class="muted">${c[k].toLocaleString()}</span>` : ''}</button>`).join('')}</div>
          <input class="inp cx-q" type="search" placeholder="${S.tab === 'names' ? 'Search what stations sent, artists, songs' : S.tab === 'venues' ? 'Search venue names' : 'Search artists and titles'}" value="${E(S.q)}">
          ${rows.length ? `<ul class="cx-l">${rows.map(S.tab === 'names' ? nameRow : S.tab === 'venues' ? venueRow : matchRow).join('')}</ul>` : `<p class="muted">${S.d.error ? "Couldn't load them just now." : 'Nothing here yet. Corrections show up as the AI jobs on Background work go through the backlog.'}</p>`}
          ${S.more ? `<button class="btn cx-more" data-cx="more">Older</button>` : ''}</div>`;
        const root = el.querySelector('.cx');
        root.querySelectorAll('[data-tab]').forEach(b => b.onclick = () => { S.tab = b.dataset.tab; S.kind = 'all'; S.d = null; S.edit = null; api.ui.refresh(); });
        root.querySelectorAll('[data-k]').forEach(b => b.onclick = () => { S.kind = b.dataset.k; S.d = null; api.ui.refresh(); });
        let t = 0; const q = root.querySelector('.cx-q'); q.oninput = () => { clearTimeout(t); t = setTimeout(() => { S.q = q.value.trim(); load(); }, 300); };
        root.onclick = e => {
          const b = e.target.closest('[data-cx]'); if (!b) return; const a = b.dataset.cx, r = rows[+b.dataset.i];
          if (a === 'more') return load(true);
          if (a === 'cancel') { S.edit = null; return api.ui.refresh(); }
          if (a === 'fix') { S.edit = +b.dataset.i; return api.ui.refresh(); }
          if (a === 'undo') return post('api/radio/names', { action: 'undo', raw: r.raw }, `Undone: ${r.plays.toLocaleString()} play${r.plays === 1 ? '' : 's'} back as the rules read them`);
          if (a === 'again') return post('api/radio/names', { action: 'again', raw: r.raw }, 'It will be asked again on the next run');
          if (a === 'vundo') return post('api/radar/venues', { to: r.to, at: r.at }, `Undone: ${r.names.length} names shown as written again, and not joined again`);
          if (a === 'mundo') return post('api/radar/matches', { action: 'undo', scope: r.scope, q: r.q }, 'Undone: no match');
          if (a === 'magain') return post('api/radar/matches', { action: 'again', scope: r.scope, q: r.q }, 'It will be asked again on the next run');
        };
        const f = root.querySelector('.cx-fix'); if (f) { f.a.focus(); f.onsubmit = e => { e.preventDefault(); const r = rows[+f.dataset.i]; post('api/radio/names', { action: 'fix', raw: r.raw, artist: f.a.value, song: f.s.value }, 'Saved your fix'); }; }
      } });
      const css = document.createElement('style');
      css.textContent = `.cx{max-width:900px;display:flex;flex-direction:column;gap:10px}.cx-k{flex-wrap:wrap}.cx-q{max-width:420px}
        .cx-l{list-style:none;margin:0;padding:0;display:flex;flex-direction:column}
        .cx-r{display:flex;flex-direction:column;gap:5px;padding:10px 0;border-top:1px solid var(--line);font-size:14px}
        .cx-raw{font-family:ui-monospace,SFMono-Regular,Menlo,monospace;font-size:12px;color:var(--muted);word-break:break-word}
        .cx-cmp{display:grid;grid-template-columns:1fr auto 1fr;gap:8px;align-items:start}.cx-cmp svg{width:14px;height:14px;opacity:.6;margin-top:16px}
        .cx-lb{display:block;font-size:11px;text-transform:uppercase;letter-spacing:.06em;color:var(--muted)}.cx-cmp .cx-lb{margin-bottom:1px}.cx-s{color:var(--muted)}
        .cx-meta{font-size:12px}.cx-b{display:flex;gap:6px;flex-wrap:wrap}.cx-b svg{width:14px;height:14px}
        .cx-fix{display:flex;gap:6px;flex-wrap:wrap}.cx-fix .inp{flex:1;min-width:140px}.cx-more{align-self:center}
        @media (max-width:600px){.cx-cmp{grid-template-columns:1fr}.cx-cmp>div:nth-child(2){display:none}}`;
      document.head.appendChild(css);
    },
  });
})();
