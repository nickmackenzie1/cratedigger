/* Job log (2026-12-01): what the NAS's background work did, newest first, from DATA_DIR/logs/jobs.log (written by
   server/lib/scheduler.js in each process). One line per run worth noting: anything that took a second or more, said
   something, or didn't finish. Plain words; a run that didn't finish is marked, not shouted. */
(() => {
  const E = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const dur = ms => ms < 1000 ? ms + ' ms' : ms < 60e3 ? (ms / 1000).toFixed(1) + ' s' : Math.round(ms / 60e3) + ' min';
  const when = t => new Date(t).toLocaleString('en-CA', { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });
  const WHERE = { jobs: 'Background', music: 'Music side', app: 'App' };
  Cadence.registerPlugin({
    id: 'jobs-log', name: 'Job log', version: '1.0.0', category: 'System', color: '#64748b',
    icon: '<path d="M4 6h16"/><path d="M4 12h16"/><path d="M4 18h10"/>',
    tagline: 'What the background work did, newest first',
    description: 'A plain list of what the NAS’s background jobs did: collecting plays, imports, rebuilds. Anything that took a while, said something, or didn’t finish.',
    setup(api) {
      const S = { rows: null, at: 0, busy: false, only: 'all' };
      const load = () => { if (S.busy) return; S.busy = true;
        fetch('api/radar/jobs/log?limit=400').then(r => r.ok ? r.json() : []).then(v => { S.rows = Array.isArray(v) ? v : []; S.at = Date.now(); }, () => { S.rows = S.rows || []; })
          .finally(() => { S.busy = false; if (api.ui.currentRoute() === 'view-jobs-log') api.ui.refresh(); }); };
      api.views.add({ id: 'jobs-log', title: 'Job log', icon: '🧾', subtitle: 'What the background work did, newest first', render: el => {
        if (!S.rows || Date.now() - S.at > 15e3) load();
        if (!S.rows) { el.innerHTML = api.ui.skeleton(6); return; }
        const rows = S.rows.filter(r => S.only === 'all' || (S.only === 'notdone' ? !r.ok : r.where === S.only));
        el.innerHTML = `<div class="jl">
          <div class="jl-top"><div class="seg">${[['all', 'Everything'], ['jobs', 'Background'], ['music', 'Music side'], ['notdone', "Didn't finish"]].map(([k, l]) => `<button class="${S.only === k ? 'on' : ''}" data-jl="${k}">${l}</button>`).join('')}</div>
            <button class="btn ghost" id="jl-re">${api.ui.icon('refresh-cw')} Refresh</button></div>
          ${rows.length ? `<ol class="jl-l">${rows.map(r => `<li class="${r.ok ? '' : 'jl-nf'}"><span class="muted">${E(when(r.at))}</span><b>${E(r.label || r.job)}</b><span>${E(r.what)}${r.also ? ` <span class="muted">(and ${r.also} more like it)</span>` : ''}</span><span class="muted">${E(dur(r.ms || 0))} · ${E(WHERE[r.where] || r.where)}</span></li>`).join('')}</ol>`
            : '<p class="muted">Nothing here yet. Runs that take a second or more, say something, or don’t finish show up here.</p>'}
        </div>`;
        el.querySelectorAll('[data-jl]').forEach(b => b.onclick = () => { S.only = b.dataset.jl; api.ui.refresh(); });
        const re = el.querySelector('#jl-re'); if (re) re.onclick = load;
      } });
      api.commands.add({ title: 'Job log: what the background work did', icon: 'receipt', run: () => api.ui.navigate('view-jobs-log') });
      window.CadenceKit.css('jl-css', `
        .jl{max-width:980px}.jl-top{display:flex;gap:12px;align-items:center;justify-content:space-between;flex-wrap:wrap;margin-bottom:12px}
        .jl-top .btn svg{width:15px;height:15px}
        .jl-l{list-style:none;margin:0;padding:0;border:1px solid var(--line);border-radius:var(--r);background:var(--panel)}
        .jl-l li{display:grid;grid-template-columns:130px minmax(160px,260px) 1fr auto;gap:12px;padding:8px 12px;font-size:13px;border-top:1px solid var(--line)}
        .jl-l li:first-child{border-top:0}.jl-l li b{font-weight:600}
        .jl-nf{background:var(--hover)}.jl-nf b::after{content:' · didn’t finish';font-weight:400;color:var(--muted)}
        @media (max-width:760px){.jl-l li{grid-template-columns:1fr}}
      `);
    }
  });
})();
