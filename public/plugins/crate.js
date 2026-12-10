/* Crate mode (user, 2026-12-10: "rock it", on "a lean-back mode: full-screen crate flipping"). One record at a time,
   full screen: the cover, what Stereo knows about it (lists, charts, KEXP), and Play, Get, Want on vinyl and Facts.
   Arrow keys, a swipe, or the buttons flip; Enter or Space plays; Escape closes. Made for the TV box and a remote too.
   Crates: new on Radar, Worth hunting, this year's most listed, the all-time lists, your shelf, Want to hear.
   window.CadenceCrate.open(items, { title, start }) opens any list of { artist, title, cover?, year?, why? }. */
(() => {
  const E = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
  const C = { items: [], i: 0, title: '', el: null, art: new Map(), facts: new Map(), asked: new Set() };
  let API = null;
  const k = x => x.artist + '|' + x.title;
  const big = u => u ? String(u).replace(/-250(\.jpg)?$/, '-500$1').replace(/\/front-250$/, '/front-500') : u;
  const ic = n => API ? API.ui.icon(n) : '';
  const get = u => fetch(u).then(r => r.ok ? r.json() : null).catch(() => null);

  // covers: the item's own, else the Cover Art Archive (asked for the records around the current one)
  async function covers() {
    const near = C.items.slice(Math.max(0, C.i - 2), C.i + 8).filter(x => !x.cover && !C.art.has(k(x)) && !C.asked.has(k(x)));
    if (!near.length) return;
    near.forEach(x => C.asked.add(k(x)));
    const r = await fetch('api/radar/art', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ items: near.map(x => ({ artist: x.artist, title: x.title })) }) }).then(x => x.json()).catch(() => ({}));
    let got = 0; for (const [kk, v] of Object.entries(r || {})) { C.art.set(kk, v); got++; }
    // ones not known yet are being looked up (one a second): ask again in a little while
    if (near.some(x => !C.art.has(k(x)))) setTimeout(() => { near.forEach(x => { if (!C.art.has(k(x))) C.asked.delete(k(x)); }); if (C.el) covers(); }, 12000);
    if (got && C.el) draw();
  }
  function facts(x) {
    const kk = k(x); if (C.facts.has(kk)) return C.facts.get(kk);
    C.facts.set(kk, null);
    get(`api/radio/facts/album?artist=${encodeURIComponent(x.artist)}&album=${encodeURIComponent(x.title)}`).then(f => { C.facts.set(kk, f || {}); if (C.el && k(C.items[C.i]) === kk) draw(); });
    return null;
  }
  const factLines = f => {
    if (!f || f.error) return [];
    const L = f.lists || [], ye = L.filter(l => !l.canon), at = L.filter(l => l.canon), out = [];
    if (ye.length) out.push(`On ${ye.length} year-end list${ye.length === 1 ? '' : 's'}${ye[0].pos ? `, #${ye[0].pos} on ${E(ye[0].site)}` : ''}`);
    if (at.length) out.push(`On ${at.length} all-time list${at.length === 1 ? '' : 's'}${at.find(l => l.pos) ? `, #${at.find(l => l.pos).pos} on ${E(at.find(l => l.pos).list)}` : ''}`);
    const best = (f.charts || []).slice().sort((a, b) => a.peak - b.peak)[0]; if (best) out.push(`Peaked at #${best.peak} on the ${E(best.name)}`);
    if (f.kexp) out.push(`KEXP played songs from it ${f.kexp.plays.toLocaleString()} time${f.kexp.plays === 1 ? '' : 's'}`);
    if ((f.stations || []).length) out.push(`On ${f.stations.length} other station${f.stations.length === 1 ? '' : 's'}`);
    return out;
  };
  function draw() {
    if (!C.el) return;
    const x = C.items[C.i]; if (!x) return close();
    const a = C.art.get(k(x)) || {}, cover = big(x.cover || a.img), yr = x.year || a.year, f = facts(x), lines = factLines(f);
    const side = d => { const y = C.items[C.i + d]; if (!y) return '<div class="cr-side"></div>'; const c = big(y.cover || (C.art.get(k(y)) || {}).img); return `<button class="cr-side" data-cr="${d < 0 ? 'prev' : 'next'}" aria-label="${d < 0 ? 'Previous' : 'Next'}: ${E(y.title)}">${c ? `<img src="${E(c)}" alt="" referrerpolicy="no-referrer">` : `<span>${E(y.title)}</span>`}</button>`; };
    C.el.innerHTML = `<div class="cr-top"><b>${E(C.title)}</b><span class="muted">${C.i + 1} of ${C.items.length}</span><button class="cr-x" data-cr="close" aria-label="Close crate mode">${ic('x')}</button></div>
      <div class="cr-stage">${side(-1)}<div class="cr-main"><div class="cr-cover">${cover ? `<img src="${E(cover)}" alt="Cover of ${E(x.title)}" referrerpolicy="no-referrer">` : `<div class="cr-blank">${ic('disc-3')}<span>${E(x.title)}</span></div>`}</div></div>${side(1)}</div>
      <div class="cr-info"><h2>${E(x.title)}</h2><p><a href="#" data-artist="${E(x.artist)}" data-cr="artist">${E(x.artist)}</a>${yr ? ` <span class="muted">· ${E(yr)}</span>` : ''}</p>
        ${x.why ? `<p class="muted cr-why">${E(x.why)}</p>` : ''}
        <ul class="cr-facts muted">${f === null ? '<li>Looking it up…</li>' : lines.map(l => `<li>${l}</li>`).join('')}</ul>
        <div class="cr-acts">${window.CadenceRow ? window.CadenceRow(x.artist, x.title, 'album', 'crate') : ''}</div>
        <p class="muted cr-keys">Arrow keys or swipe to flip · Enter plays · Esc closes</p></div>`;
    covers();
  }
  function go(d) { const n = C.i + d; if (n < 0 || n >= C.items.length) return; C.i = n; draw(); }
  function play() { const x = C.items[C.i]; if (x && window.CadencePreview) window.CadencePreview.play(x.artist, x.title); }
  const onKey = e => {
    if (!C.el || document.querySelector('#scrim.open')) return;   // the facts drawer is on top: it keeps the keys
    if (e.key === 'ArrowRight' || e.key === 'ArrowDown') { e.preventDefault(); go(1); }
    else if (e.key === 'ArrowLeft' || e.key === 'ArrowUp') { e.preventDefault(); go(-1); }
    else if ((e.key === 'Enter' || e.key === ' ') && !e.target.closest('button,a')) { e.preventDefault(); play(); }
    else if (e.key === 'Escape') { e.preventDefault(); close(); }
  };
  let sx = null;
  const down = e => { sx = e.clientX; }, up = e => { if (sx == null) return; const dx = e.clientX - sx; sx = null; if (Math.abs(dx) > 50) go(dx < 0 ? 1 : -1); };
  function open(items, { title = 'Crate', start = 0 } = {}) {
    const list = (items || []).filter(x => x && x.artist && x.title); if (!list.length) { API && API.ui.toast('Nothing in this crate yet'); return; }
    C.items = list; C.i = Math.max(0, Math.min(start, list.length - 1)); C.title = title;
    if (!C.el) { C.el = document.createElement('div'); C.el.className = 'cr'; C.el.setAttribute('role', 'dialog'); C.el.setAttribute('aria-label', 'Crate mode'); document.body.appendChild(C.el);
      document.addEventListener('keydown', onKey, true); C.el.addEventListener('pointerdown', down); C.el.addEventListener('pointerup', up); }
    document.body.classList.add('cr-on'); draw(); C.el.setAttribute('tabindex', '-1'); C.el.focus();
  }
  function close() { if (!C.el) return; document.removeEventListener('keydown', onKey, true); document.body.classList.remove('cr-on'); C.el.remove(); C.el = null; }
  document.addEventListener('click', e => {
    const b = e.target.closest('[data-cr]'); if (!b || !C.el || !C.el.contains(b)) return;
    const a = b.dataset.cr; if (a === 'artist') { close(); return; }   // the artist link opens the page (its own handler)
    e.preventDefault(); if (a === 'prev') go(-1); else if (a === 'next') go(1); else if (a === 'close') close();
  }, true);
  window.CadenceCrate = { open, close };

  // the crates
  const CRATES = [
    ['radar', 'New on Radar', 'radar', async () => { const d = await get('api/radar/data'); return ((d && d.albums) || []).map(a => ({ artist: a.artist, title: a.album, why: (a.subs || []).length ? 'Heard on ' + a.subs.slice(0, 3).join(', ') : '' })); }],
    ['hunting', 'Worth hunting', 'search', async () => { const d = await get('api/radar/records/hunting'); return ((d && d.list) || []).map(r => ({ artist: r.artist, title: r.title, year: r.year || null })); }],
    ['year', "This year's most listed", 'trophy', async () => { const d = await get('api/radio/year-lists'); return ((d && d.consensus) || []).filter(g => g.kind !== 'songs').map(g => ({ artist: g.artist, title: g.title, why: `On ${g.sites} publications' lists` })); }],
    ['canon', 'The all-time lists', 'award', async () => { const d = await get('api/radio/year-lists/canon'); return ((d && d.rows) || []).map(r => ({ artist: r.artist, title: r.title, year: r.year, why: `#${r.place} of the all-time lists · on ${r.n} list${r.n === 1 ? '' : 's'}` })); }],
    ['shelf', 'Your shelf', 'circle-dot', async () => { const d = await get('api/radar/records/shelf'); return ((d && d.list) || []).map(r => ({ artist: String(r.artist).split(/,\s*/)[0], title: r.title, year: r.year || null, cover: r.cover || r.thumb || null })).sort(() => Math.random() - 0.5); }],
    ['want', 'Want to hear', 'list-music', async () => { const l = window.CadencePreview ? await window.CadencePreview.want.list(true) : []; return (l || []).filter(x => x.title).map(x => ({ artist: x.artist, title: x.title, why: x.from ? 'Saved from ' + x.from : '' })); }],
  ];
  async function openCrate(id) { const c = CRATES.find(x => x[0] === id); if (!c) return; API.ui.toast(`Filling the crate: ${c[1]}`); open(await c[3]().catch(() => []), { title: c[1] }); }
  window.CadenceCrate.crate = openCrate;
  // "Flip through" on any page: <button data-crate="hunting">
  document.addEventListener('click', e => { const b = e.target.closest('[data-crate]'); if (!b) return; e.preventDefault(); openCrate(b.dataset.crate); });

  Cadence.registerPlugin({
    id: 'crate', name: 'Crate mode', version: '1.0.0', category: 'Media', spaces: ['life'],
    tagline: 'Flip through records full screen, one at a time.',
    setup(api) {
      API = api;
      api.views.add({ id: 'crate', group: 'music', order: 3, title: 'Crate mode', icon: '💿', subtitle: 'Flip through records full screen, one at a time. Arrow keys, a swipe or a remote.', render: el => {
        el.innerHTML = `<div class="crs">${CRATES.map(([id, name, icon]) => `<button class="crs-c" data-crate="${id}">${api.ui.icon(icon)}<b>${E(name)}</b></button>`).join('')}</div>`;
      } });
      const css = document.createElement('style');
      css.textContent = `.crs{display:grid;grid-template-columns:repeat(auto-fill,minmax(200px,1fr));gap:14px}.crs-c{display:flex;flex-direction:column;gap:10px;align-items:flex-start;padding:22px 18px;border:1px solid var(--line);border-radius:var(--r-m,10px);background:none;color:inherit;font:inherit;cursor:pointer;text-align:left}
        .crs-c:hover,.crs-c:focus-visible{border-color:var(--accent)}.crs-c svg{width:26px;height:26px;color:var(--accent)}.crs-c b{font-size:16px}
        .cr{position:fixed;inset:0;z-index:28;background:var(--bg,#111);color:var(--text,#eee);display:flex;flex-direction:column;padding:18px 24px;overflow:auto;outline:none;touch-action:pan-y}
        .cr-top{display:flex;gap:12px;align-items:center}.cr-top b{font-size:15px}.cr-x{margin-left:auto;background:none;border:0;color:inherit;cursor:pointer;padding:8px}.cr-x svg{width:22px;height:22px}
        .cr-stage{display:flex;align-items:center;justify-content:center;gap:2.5vw;margin:2vh 0}.cr-main{flex:none}
        .cr-cover,.cr-blank{width:min(52vh,78vw,520px);aspect-ratio:1;border-radius:6px;overflow:hidden;box-shadow:0 18px 50px rgba(0,0,0,.45)}.cr-cover img{width:100%;height:100%;object-fit:cover;display:block}
        .cr-blank{display:flex;flex-direction:column;gap:12px;align-items:center;justify-content:center;background:var(--accent-soft);text-align:center;padding:20px}.cr-blank svg{width:64px;height:64px;color:var(--accent)}
        .cr-side{width:min(22vh,14vw,200px);aspect-ratio:1;opacity:.35;border:0;padding:0;background:var(--line);border-radius:4px;overflow:hidden;cursor:pointer;color:inherit;font:inherit;flex:none;transition:opacity .2s}.cr-side:hover{opacity:.7}
        .cr-side img{width:100%;height:100%;object-fit:cover}.cr-side span{display:block;padding:8px;font-size:12px}div.cr-side{background:none;cursor:default}
        .cr-info{text-align:center;max-width:640px;margin:0 auto}.cr-info h2{margin:0 0 4px;font-size:clamp(20px,3vw,30px)}.cr-info p{margin:0 0 6px}.cr-why{font-size:14px}
        .cr-facts{list-style:none;padding:0;margin:8px 0 14px;font-size:14px;display:grid;gap:3px}.cr-acts .pv-btns{justify-content:center;gap:10px}.cr-acts .pv-b{transform:scale(1.25)}.cr-acts{display:flex;justify-content:center;margin:6px 0 10px}
        .cr-keys{font-size:12px}.cr-info a{color:inherit;text-decoration:none;border-bottom:1px solid var(--line)}body.cr-on .isl{display:none}@media (max-width:640px){.cr-side{display:none}}`;
      document.head.appendChild(css);
    },
  });
})();
