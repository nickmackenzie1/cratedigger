/* Pitchfork reviews (user, 2026-11-30): Pitchfork's own reviews, kept on the NAS from public datasets (see
   server/services/pitchfork.js), on artist pages and on a record in Your records. Always credited: the reviewer, the
   date and a link to the review on pitchfork.com. The review opens in full when you ask for it. */
(() => {
  const E = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const day = d => { const t = Date.parse(d); return Number.isFinite(t) ? new Date(t).toLocaleDateString('en-CA', { year: 'numeric', month: 'short', day: 'numeric', timeZone: 'UTC' }) : (d || ''); };
  const score = n => (n == null ? '' : (+n).toFixed(1));
  Cadence.registerPlugin({
    id: 'pitchfork', name: 'Pitchfork reviews', version: '1.0.0', category: 'Media', color: '#222',
    icon: '<path d="M4 4h16v16H4z"/><path d="M8 8h8M8 12h8M8 16h5"/>',
    tagline: "Pitchfork's reviews of the records you look at, credited and linked.",
    description: "Shows Pitchfork's review of a record on artist pages and in Your records: the score, the reviewer, the date and the review itself, with a link to it on pitchfork.com. The reviews come from public datasets your NAS downloads once.",
    setup(api) {
      const C = new Map(), open = new Set();
      const get = (k, u) => { if (C.has(k)) return C.get(k); C.set(k, null); fetch(u).then(r => r.ok ? r.json() : []).catch(() => []).then(v => { C.set(k, v); api.ui.refresh(); }); return null; };
      const credit = r => `Review by ${E(r.reviewer || 'Pitchfork')} for Pitchfork${r.date ? ', ' + E(day(r.date)) : ''}. <a href="${E(r.url)}" target="_blank" rel="noopener">${r.linked ? 'Read it on pitchfork.com' : 'Find it on pitchfork.com'}</a>`;
      const full = (artist, album) => { const k = 'f|' + artist + '|' + album, v = get(k, `api/radar/pitchfork?artist=${encodeURIComponent(artist)}&album=${encodeURIComponent(album)}`);
        if (!v) return '<p class="muted">Opening the review…</p>'; const r = v[0]; if (!r || !r.review) return '<p class="muted">The datasets only have the summary for this one.</p>';
        return `<div class="pf-text">${String(r.review).split(/\n{2,}|\r?\n/).filter(x => x.trim()).map(p => `<p>${E(p)}</p>`).join('')}</div>`; };
      const row = r => { const k = r.artist + '|' + r.album, isOpen = open.has(k);
        return `<li class="pf-r"><span class="pf-s" title="Pitchfork's score">${score(r.score)}</span><div class="pf-b"><b>${E(r.album)}</b> ${(window.CadenceRow ? window.CadenceRow(r.artist, r.album, 'album', 'Pitchfork') : '')}${r.year ? ` <span class="muted">(${r.year})</span>` : ''}
          ${r.blurb ? `<p class="pf-blurb">${E(r.blurb)}</p>` : ''}<p class="muted pf-cr">${credit(r)}</p>
          <button class="btn sm ghost" data-pf="${E(k)}">${isOpen ? 'Hide the review' : 'Read the review here'}</button>${isOpen ? full(r.artist, r.album) : ''}</div></li>`; };
      window.CadencePitchfork = {
        artistBlock(name) { if (!name) return ''; const v = get('a|' + name.toLowerCase(), `api/radar/pitchfork?artist=${encodeURIComponent(name)}`);
          return v && v.length ? `<div class="pf"><h4>Pitchfork reviews</h4><ul class="pf-l">${v.map(row).join('')}</ul></div>` : ''; },
        albumBlock(artist, album) { if (!artist || !album) return ''; const v = get('b|' + artist + '|' + album, `api/radar/pitchfork?artist=${encodeURIComponent(String(artist).split(/,\s*/)[0])}&album=${encodeURIComponent(album)}`);
          return v && v.length ? `<div class="pf"><ul class="pf-l">${v.slice(0, 1).map(r => row({ ...r, album: r.album })).join('')}</ul></div>` : ''; },
      };
      document.addEventListener('click', e => { const b = e.target.closest('[data-pf]'); if (!b) return; e.preventDefault(); e.stopPropagation(); const k = b.dataset.pf; if (open.has(k)) open.delete(k); else open.add(k); api.ui.refresh(); }, true);
    },
  });
  const css = document.createElement('style');
  css.textContent = `.pf{margin-top:10px}.pf h4{margin:0 0 6px}.pf-l{list-style:none;margin:0;padding:0;display:flex;flex-direction:column;gap:12px}
    .pf-r{display:flex;gap:12px;align-items:flex-start}.pf-s{flex:none;width:2.6em;height:2.6em;border-radius:50%;border:2px solid var(--line);display:grid;place-items:center;font-weight:700;font-variant-numeric:tabular-nums}
    .pf-b{flex:1;min-width:0;display:flex;flex-direction:column;gap:4px;align-items:flex-start}.pf-blurb{margin:0;font-size:14px}.pf-cr{margin:0;font-size:12px}
    .pf-text{max-width:68ch;font-size:15px;line-height:1.6;margin-top:6px}.pf-text p{margin:0 0 .9em}`;
  document.head.appendChild(css);
})();
