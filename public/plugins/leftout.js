/* Left out (2026-12-08, user: "absolutely no country music", then "ability to add or remove that"): the artists and
   words kept off every music page (server/lib/no-country.js). The ones Stereo found itself, ones you add, ones you take
   back, and words or genres of your own to leave out too. */
(() => {
  const E = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  Cadence.registerPlugin({
    id: 'leftout', name: 'Left out', version: '1.0.0', category: 'Music', color: '#6a6a6a',
    icon: '<circle cx="12" cy="12" r="9"/><path d="M5.6 5.6l12.8 12.8"/>',
    tagline: 'The artists and genres kept off every page, to add to or take back.',
    description: 'Artists and genres Stereo keeps off every music page: the ones it found, the ones you add, and the ones you take back.',
    setup(api) {
      const S = { d: null, msg: '', q: '' };
      const load = () => fetch('api/radio/left-out').then(r => r.json()).catch(() => ({ error: true })).then(v => { S.d = v; if (api.ui.currentRoute() === 'view-leftout') api.ui.refresh(); });
      const post = body => fetch('api/radio/left-out', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }).then(r => r.json()).catch(() => ({ error: 'No answer' }))
        .then(v => { if (v.error) S.msg = v.error; else { S.d = v; S.msg = ''; } api.ui.refresh(); });
      const li = (x, act, label) => `<li><span>${E(x.who)}</span><button class="btn sm ghost" data-lo="${act}" data-k="${E(x.k)}">${label}</button></li>`;
      api.views.add({ id: 'leftout', group: '', order: 90, title: 'Left out', icon: '🙈', subtitle: 'Kept off every page', render: el => {
        if (!S.d) { load(); el.innerHTML = '<p class="muted">Looking…</p>'; return; }
        const d = S.d; if (d.error) { el.innerHTML = '<p class="muted">Not available right now.</p>'; return; }
        const q = S.q.toLowerCase(), all = [...d.added.map(x => ({ ...x, mine: true })), ...d.found].filter(x => !q || x.who.toLowerCase().includes(q));
        el.innerHTML = `<div class="lo">
          <p class="muted">Kept off the charts, KEXP, the stations, Radar, the year-end lists and Trends. Genres always left out: ${E(d.builtIn)}.</p>
          ${S.msg ? `<p class="muted">${E(S.msg)}</p>` : ''}
          <h3>Artists</h3>
          ${(d.fine || []).length ? `<p class="muted">Always fine: ${d.fine.map(E).join(', ')}. Add one below to leave them out after all.</p>` : ''}
          <form class="lo-f" id="lo-a"><input class="inp" name="name" placeholder="An artist to leave out" aria-label="Artist to leave out" required><button class="btn">Leave out</button></form>
          ${d.found.length + d.added.length > 12 ? `<input class="inp lo-q" id="lo-q" placeholder="Find one" aria-label="Find an artist" value="${E(S.q)}">` : ''}
          ${all.length ? `<ul class="lo-l">${all.slice(0, 400).map(x => li(x, 'remove', 'Take back')).join('')}</ul>${all.length > 400 ? `<p class="muted">And ${all.length - 400} more; type to find one.</p>` : ''}` : '<p class="muted">None yet. They\'re worked out in the background from the stations and Radar.</p>'}
          ${d.removed.length ? `<h3>Taken back</h3><ul class="lo-l">${d.removed.map(x => li(x, 'restore', 'Leave out again')).join('')}</ul>` : ''}
          <h3>Words and genres of your own</h3>
          <form class="lo-f" id="lo-w"><input class="inp" name="word" placeholder="A genre or word, e.g. americana" aria-label="Word to leave out" required><button class="btn">Leave out</button></form>
          ${d.words.length ? `<ul class="lo-l">${d.words.map(w => `<li><span>${E(w)}</span><button class="btn sm ghost" data-lo="remove-word" data-w="${E(w)}">Take back</button></li>`).join('')}</ul>` : ''}
          <h3>Events that aren't music</h3>
          <p class="muted">Left out of Shows and Radar's Close to home: ${E(d.notShowsBuiltIn || '')}, and your own words below.</p>
          <form class="lo-f" id="lo-s"><input class="inp" name="word" placeholder="A word, e.g. open mic" aria-label="Event word to leave out" required><button class="btn">Leave out</button></form>
          ${(d.notShows || []).length ? `<ul class="lo-l">${d.notShows.map(w => `<li><span>${E(w)}</span><button class="btn sm ghost" data-lo="remove-show-word" data-w="${E(w)}">Take back</button></li>`).join('')}</ul>` : ''}
        </div>`;
        el.querySelector('#lo-s').onsubmit = e => { e.preventDefault(); post({ action: 'add-show-word', word: e.target.word.value }); };
        el.querySelector('#lo-a').onsubmit = e => { e.preventDefault(); post({ action: 'add', name: e.target.name.value }); };
        el.querySelector('#lo-w').onsubmit = e => { e.preventDefault(); post({ action: 'add-word', word: e.target.word.value }); };
        const qq = el.querySelector('#lo-q'); if (qq) qq.oninput = () => { S.q = qq.value; const p = qq.selectionStart; api.ui.refresh(); const n = document.getElementById('lo-q'); if (n) { n.focus(); n.setSelectionRange(p, p); } };
        el.querySelector('.lo').onclick = e => { const b = e.target.closest('[data-lo]'); if (!b) return; e.preventDefault(); b.disabled = true; post({ action: b.dataset.lo, k: b.dataset.k, word: b.dataset.w }); };
      } });
      const css = document.createElement('style');
      css.textContent = `.lo{max-width:720px;margin:0 auto}.lo h3{margin:22px 0 8px}.lo-f{display:flex;gap:8px;flex-wrap:wrap;margin-bottom:10px}.lo-f .inp{flex:1 1 240px}.lo-q{margin-bottom:8px;width:100%}
        .lo-l{list-style:none;padding:0;margin:0;display:flex;flex-direction:column}.lo-l li{display:flex;justify-content:space-between;align-items:center;gap:10px;padding:6px 0;border-bottom:1px solid var(--line)}`;
      document.head.appendChild(css);
    },
  });
})();
