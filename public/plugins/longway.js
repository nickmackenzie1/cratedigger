/* The long way round (2026-12-05, backlog 12): from one song or artist to another through real links only (a DJ segue,
   a sample or cover from Genius, a shared producer or player from MusicBrainz), each step with where it comes from.
   Server: services/long-way.js. Also opened from a song page ("The long way round from here"). */
(() => {
  const E = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const enc = encodeURIComponent;
  const S = { from: null, to: null, st: false, r: null, busy: false };
  try { Object.assign(S, JSON.parse(sessionStorage.getItem('cadence.longway') || '{}'), { r: null, busy: false }); } catch (e) {}
  const save = () => { try { sessionStorage.setItem('cadence.longway', JSON.stringify({ from: S.from, to: S.to, st: S.st })); } catch (e) {} };
  // "Artist – Song", "Artist - Song" or just "Artist"
  const parse = t => { t = String(t || '').trim(); if (!t) return null; const m = t.split(/\s+[–—-]\s+/); return m.length > 1 ? { artist: m[0].trim(), title: m.slice(1).join(' - ').trim() } : { artist: t, title: '' }; };
  const label = x => x ? (x.title ? `${x.artist} – ${x.title}` : x.artist) : '';
  window.CadenceLongWay = { from(artist, title) { S.from = { artist, title: title || '' }; S.r = null; save(); location.hash = 'view-longway'; } };
  const song = x => `<a href="#view-song" data-song="${E(x.title)}" data-song-artist="${E(x.artist)}"><b>${E(x.title)}</b></a> <span class="muted">· <a href="#" data-artist="${E(x.artist)}">${E(x.artist)}</a></span>`;
  const KIND = { sample: ['samples', 'was sampled in'], interpolation: ['is borrowed in', 'borrows from'], cover: ['was covered as', 'is a cover of'], remix: ['was remixed as', 'is a remix of'] };
  function why(s) {
    if (s.kind === 'credit') {
      const same = s.rolesFrom.join(', ') === s.rolesTo.join(', ');
      return `<a href="#view-person" data-person="${E(s.personId)}">${E(s.person)}</a> ${same ? `is credited on both (${E(s.rolesFrom.join(', ').toLowerCase())})` : `(${E(s.rolesFrom.join(', ').toLowerCase())}) is also on the next (${E(s.rolesTo.join(', ').toLowerCase())})`} <span class="muted">· ${E(s.src)}</span>`;
    }
    if (s.kind === 'segue') {
      const who = s.src === 'KEXP' ? `KEXP DJs played ${s.forward ? 'it into the next' : 'the next into it'}` : `${E((s.stations || ['other stations']).join(', '))} played ${s.forward ? 'it into the next' : 'the next into it'}`;
      return `${who} ${s.n} times${s.by ? `, first ${E(s.by)}${s.year ? ' in ' + s.year : ''}` : ''}`;
    }
    const k = KIND[s.kind] || [s.kind, s.kind];
    return `${s.forward ? k[0] : k[1]} the next <span class="muted">· ${s.url ? `<a href="${E(s.url)}" target="_blank" rel="noopener">Genius</a>` : 'Genius'}</span>`;
  }
  Cadence.registerPlugin({
    id: 'longway', name: 'The long way round', version: '1.0.0', category: 'Music', color: '#6b5b7a',
    icon: '<circle cx="6" cy="19" r="3"/><path d="M9 19h8.5a3.5 3.5 0 0 0 0-7h-11a3.5 3.5 0 0 1 0-7H15"/><circle cx="18" cy="5" r="3"/>',
    tagline: 'From one song or artist to another, through real links only.',
    description: 'Type two songs or artists and see how to get from one to the other through DJ segues, samples and covers, and producers and players they share, each step with its source.',
    setup(api) {
      const run = () => {
        if (!S.from || !S.to) return; S.busy = true; S.r = null; api.ui.refresh();
        const q = `fa=${enc(S.from.artist)}&ft=${enc(S.from.title)}&ta=${enc(S.to.artist)}&tt=${enc(S.to.title)}&stations=${S.st ? 1 : 0}`;
        fetch('api/radio/long-way?' + q).then(r => r.json()).then(v => { S.r = v; }, e => { S.r = { error: e.message }; }).then(() => { S.busy = false; if (api.ui.currentRoute() === 'view-longway') api.ui.refresh(); });
      };
      api.views.add({ id: 'longway', group: 'music', order: 49, title: 'The long way round', icon: '🛤', subtitle: 'From one song or artist to another, through real links', render: el => {
        const r = S.r;
        let out = '';
        if (S.busy) out = '<p class="muted">Looking…</p>';
        else if (r && r.error) out = `<p class="muted">Couldn't look right now.</p>`;
        else if (r && !r.found) out = r.missing ? `<p class="muted">No links saved yet for ${E(label(r.missing === 'from' ? S.from : S.to))}. Open their songs' pages, or check back after the nightly look-ups: the links grow every night.</p>`
          : `<p class="muted">No way through yet, out of ${r.nodes.toLocaleString()} linked songs. The links grow as song pages are looked up each night.${S.st ? '' : ' Try with other stations\' segues too.'}</p>`;
        else if (r) {
          const songs = r.steps.length ? [r.steps[0].from, ...r.steps.map(s => s.to)] : [r.start];
          out = `<p class="muted">${r.steps.length ? `${r.steps.length} step${r.steps.length === 1 ? '' : 's'}.` : 'They meet straight away.'}</p>
            <ol class="lw">${songs.map((x, i) => `<li><div class="lw-s">${song(x)}</div>${i < r.steps.length ? `<div class="lw-w">${api.ui.icon('arrow-down')}<span>${why(r.steps[i])}</span></div>` : ''}</li>`).join('')}</ol>
            <button class="btn" id="lw-play">${api.ui.icon('play')}Play the way</button>${window.CadenceND && window.CadenceND.on ? ` <button class="btn ghost" id="lw-nd">Save to Navidrome</button>` : ''}`;
        }
        el.innerHTML = `<div class="lw-p"><form id="lw-f" class="lw-f">
            <label>From<input class="inp" name="from" list="lw-sug" placeholder="An artist, or Artist – Song" value="${E(label(S.from))}" autocomplete="off"></label>
            <label>To<input class="inp" name="to" list="lw-sug" placeholder="An artist, or Artist – Song" value="${E(label(S.to))}" autocomplete="off"></label>
            <datalist id="lw-sug"></datalist>
            <div class="lw-b"><label class="muted"><input type="checkbox" name="st" ${S.st ? 'checked' : ''}> Other stations' segues too</label><button class="btn" type="submit">${api.ui.icon('route')}Find the way</button></div></form>
          <p class="muted lw-note">Only real links: KEXP DJs playing one song into another, samples and covers from Genius, and producers, engineers, writers and players credited on both on MusicBrainz.</p>${out}</div>`;
        const f = el.querySelector('#lw-f');
        f.onsubmit = e => { e.preventDefault(); S.from = parse(f.from.value); S.to = parse(f.to.value); S.st = f.st.checked; save(); run(); };
        let t = null; const dl = el.querySelector('#lw-sug');
        for (const inp of [f.from, f.to]) inp.oninput = () => { clearTimeout(t); const v = inp.value.trim(); if (v.length < 2 || /\s[–—-]\s/.test(v)) return;
          t = setTimeout(() => fetch('api/radio/long-way/suggest?q=' + enc(v)).then(r => r.json()).then(list => { dl.innerHTML = list.map(x => `<option value="${E(label(x))}">`).join(''); }).catch(() => {}), 200); };
        const pl = el.querySelector('#lw-play'); if (pl && r && r.found) pl.onclick = () => window.CadencePreview && window.CadencePreview.playAll((r.steps.length ? [r.steps[0].from, ...r.steps.map(s => s.to)] : [r.start]).map(x => ({ artist: x.artist, title: x.title })));
        const nd = el.querySelector('#lw-nd'); if (nd && r && r.found) nd.onclick = () => window.CadenceND.save(`The long way round: ${label(S.from)} to ${label(S.to)}`, (r.steps.length ? [r.steps[0].from, ...r.steps.map(s => s.to)] : [r.start]).map(x => ({ artist: x.artist, title: x.title })));
        if (S.from && S.to && !r && !S.busy) run();
      } });
      const css = document.createElement('style');
      css.textContent = `.lw-p{max-width:760px}.lw-f{display:grid;grid-template-columns:1fr 1fr;gap:10px 14px}.lw-f>label{display:flex;flex-direction:column;gap:4px;font-size:13px}
        .lw-b{grid-column:1/-1;display:flex;justify-content:space-between;align-items:center;gap:10px;flex-wrap:wrap}.lw-note{font-size:12px}
        .lw{list-style:none;margin:16px 0;padding:0}.lw-s{font-size:15px;padding:6px 0}.lw-w{display:flex;gap:8px;align-items:flex-start;margin:2px 0 2px 6px;font-size:13px;color:var(--muted)}
        .lw-w svg{width:14px;height:14px;flex:none;margin-top:3px}.lw-w a{color:var(--text)}
        @media (max-width:600px){.lw-f{grid-template-columns:1fr}}`;
      document.head.appendChild(css);
    },
  });
})();
