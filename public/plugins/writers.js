/* Writers (user, 2026-12-05, after Manual Play): the blogs and magazines Radar reads, as the writers wrote them. Each
   post, newest first: the blog's name and date, its own headline linked back to the post, and the records it's about,
   each with a play button and a way to the artist's page. No ranking and nothing written by a model: the records are
   names picked out of the post (by Radar's rules, or by Ollama or Claude reading it, words copied from the post only).
   Server: radar_posts (services/radar/lib/store.mjs) and the writer-picks job (services/radar.js). */
(() => {
  const E = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const day = (d, at) => { const t = Date.parse(d) || (at ? at * 1000 : NaN); return Number.isFinite(t) ? new Date(t).toLocaleDateString('en-CA', { month: 'short', day: 'numeric', year: new Date(t).getFullYear() === new Date().getFullYear() ? undefined : 'numeric' }) : ''; };
  const KIND = { album: 'Album', ep: 'EP', track: 'Song' };
  Cadence.registerPlugin({
    id: 'writers', name: 'Writers', version: '1.0.0', category: 'Music', color: '#7a5c3e',
    icon: '<path d="M12 20h9"/><path d="M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4Z"/>',
    tagline: 'The records the blogs you read are writing about, post by post.',
    description: 'Every post from the blogs and magazines Music Radar reads, newest first, with the records each one is about: play them, open the artist, or go to the post. Pick one writer to see only theirs. With Ollama or Claude set up, each post is read once to find every record in it, not only the one in the headline.',
    setup(api) {
      const S = { feed: api.storage.get('feed') || null, d: null, busy: false, more: false };
      const load = async (more) => {
        if (S.busy) return; S.busy = true;
        const before = more && S.d && S.d.posts.length ? S.d.posts[S.d.posts.length - 1].at : null;
        try {
          const r = await fetch(`api/radar/writers?limit=60${S.feed ? '&feed=' + encodeURIComponent(S.feed) : ''}${before ? '&before=' + before : ''}`);
          const d = r.ok ? await r.json() : { feeds: [], posts: [] };
          S.d = more && S.d ? { feeds: d.feeds, posts: S.d.posts.concat(d.posts) } : d; S.more = d.posts.length >= 40;
        } catch { if (!S.d) S.d = { feeds: [], posts: [], error: true }; }
        S.busy = false; if (api.ui.currentRoute() === 'view-writers') api.ui.refresh();
      };
      const rel = r => `<li class="wr-r">${r.pos != null ? `<span class="wr-pos">${r.pos}</span>` : ''}<button class="wr-play" data-w="play" data-a="${E(r.artist)}" data-s="${E(r.title || '')}" title="Play a preview" aria-label="Play ${E(r.artist)}">${api.ui.icon('play')}</button>
        <div><a href="#" data-w="artist" data-a="${E(r.artist)}"><b>${E(r.artist)}</b></a>${r.title ? ` <span class="wr-t">${E(r.title)}</span>` : ''}${r.type && KIND[r.type] ? ` <span class="muted wr-k">${KIND[r.type]}</span>` : ''}</div>
        <button class="btn sm ghost wr-want" data-w="want" data-a="${E(r.artist)}" data-s="${E(r.title || '')}" data-k="${E(r.type || '')}" title="Add to Want to hear">${api.ui.icon('bookmark-plus')}</button></li>`;
      const post = p => `<article class="wr-p">
        ${p.image ? `<img class="wr-img" src="${E(p.image)}" alt="" loading="lazy" referrerpolicy="no-referrer">` : ''}
        <div class="wr-b"><div class="wr-meta"><button class="wr-feed" data-w="feed" data-f="${E(p.feed)}">${E(p.feed)}</button><span class="muted">${E(day(p.date, p.at))}</span></div>
          <h3 class="wr-h">${p.url ? `<a href="${E(p.url)}" target="_blank" rel="noopener">${E(p.title)}</a>` : E(p.title)}</h3>
          ${p.list ? `<p class="muted wr-list">A year-end list, read in full: ${p.list.n} pick${p.list.n === 1 ? '' : 's'}${p.list.ranked ? ', in its order' : ''}. <a href="#view-yearlists">On Year-end lists</a></p>` : ''}
          <ul class="wr-rs${p.list && p.list.n > 5 ? ' wr-long' : ''}">${p.releases.map(rel).join('')}</ul></div></article>`;
      api.views.add({ id: 'writers', group: 'music', order: 48, title: 'Writers', icon: '📝',
        subtitle: 'What the blogs you read are writing about, as they wrote it',
        render(el) {
          if (!S.d) { el.innerHTML = api.ui.skeleton(5, 'Loading the posts'); load(); return; }
          const d = S.d, feeds = d.feeds || [];
          el.innerHTML = `<div class="wr">
            <div class="kx-chips wr-feeds" role="tablist"><button class="kx-chip${!S.feed ? ' on' : ''}" data-w="feed" data-f="">All writers</button>${feeds.map(f => `<button class="kx-chip${S.feed === f.feed ? ' on' : ''}" data-w="feed" data-f="${E(f.feed)}">${E(f.feed)}</button>`).join('')}</div>
            ${d.posts.length ? d.posts.map(post).join('') : `<div class="wr-empty">${api.ui.empty(d.error ? "Couldn't reach the server" : 'No posts yet', d.error ? 'Try again in a moment.' : "Music Radar keeps the blog posts it reads. They'll show here after its next scan (turn on Blogs and magazines in Radar's sources).")}</div>`}
            ${S.more ? `<button class="btn wr-moreb" data-w="more" ${S.busy ? 'disabled' : ''}>${S.busy ? 'Loading…' : 'Older posts'}</button>` : ''}
          </div>`;
          el.querySelector('.wr').onclick = e => {
            const b = e.target.closest('[data-w]'); if (!b) return; const w = b.dataset.w;
            if (w === 'feed') { e.preventDefault(); S.feed = b.dataset.f || null; api.storage.set('feed', S.feed); S.d = null; api.ui.refresh(); }
            else if (w === 'more') { e.preventDefault(); load(true); api.ui.refresh(); }
            else if (w === 'play') { e.preventDefault(); if (window.CadencePreview) window.CadencePreview.play(b.dataset.a, b.dataset.s || null); }
            else if (w === 'artist') { e.preventDefault(); if (window.CadenceArtist) window.CadenceArtist.open(b.dataset.a); }
            else if (w === 'want') { e.preventDefault();
              fetch('api/radar/want', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ add: { artist: b.dataset.a, title: b.dataset.s || null, type: b.dataset.k || null, from: 'Writers' } }) })
                .then(r => { if (!r.ok) throw 0; api.ui.toast('Added to Want to hear'); }, () => api.ui.toast("Couldn't add it just now")).catch(() => api.ui.toast("Couldn't add it just now")); }
          };
        } });
      const css = document.createElement('style');
      css.textContent = `.wr{max-width:860px;display:flex;flex-direction:column;gap:14px}.wr-feeds{flex-wrap:wrap}
        .wr-p{display:flex;gap:14px;padding:14px 0;border-top:1px solid var(--line)}.wr-p:first-of-type{border-top:0}
        .wr-img{width:96px;height:96px;object-fit:cover;border-radius:var(--r);flex:none;background:var(--panel)}
        .wr-b{min-width:0;flex:1;display:flex;flex-direction:column;gap:6px}.wr-meta{display:flex;gap:8px;align-items:baseline;font-size:12px}
        .wr-feed{border:0;background:none;padding:0;font:inherit;font-weight:600;color:var(--accent);cursor:pointer}
        .wr-h{margin:0;font-size:16px;line-height:1.3}.wr-h a{color:inherit;text-decoration:none}.wr-h a:hover{text-decoration:underline}
        .wr-rs{list-style:none;margin:2px 0 0;padding:0;display:flex;flex-direction:column;gap:4px}
        .wr-r{display:flex;align-items:center;gap:8px;font-size:14px}.wr-pos{min-width:22px;text-align:right;color:var(--muted);font-variant-numeric:tabular-nums}.wr-list{font-size:12.5px;margin:2px 0 6px}.wr-r>div{flex:1;min-width:0}.wr-r a{color:inherit;text-decoration:none}.wr-r a:hover b{text-decoration:underline}
        .wr-t{color:var(--muted)}.wr-k{font-size:12px}
        .wr-play{width:30px;height:30px;border-radius:50%;border:1px solid var(--line);background:var(--panel);color:var(--text);display:grid;place-items:center;cursor:pointer;flex:none}
        .wr-play svg,.wr-want svg{width:15px;height:15px}.wr-want{opacity:.7}.wr-want:hover{opacity:1}
        .wr-moreb{align-self:center}@media (max-width:640px){.wr-img{width:64px;height:64px}}`;
      document.head.appendChild(css);
    },
  });
})();
