/* The House (2026-12-02, user: "add the House look as a new theme and make it the default"). The look and voice of the
   family's suite of apps, from lifesuite-hub docs/DESIGN.md and design/tokens.css: near-black ground, warm paper text,
   hairlines, square corners, no shadows, one orange light; Jost capitals for titles, IBM Plex Mono for labels, Inter for
   reading. Symmetry: the app name, page titles and tabs are centred, and the page is framed by a top bar and a foot
   (three parts: where you are, the app, the version), heavier rules at top and bottom.
   A theme like any other: core.css and the other themes are untouched. It's the default the first time (the plugin
   below switches to it once, and to dark, as DESIGN.md asks); pick any other theme in Themes as before. */
(() => {
  const T = { title: "Jost, Futura, 'Century Gothic', sans-serif", mono: "'IBM Plex Mono', ui-monospace, monospace" };
  const F = 'vendor/themes/fonts/';
  const tok = m => ({
    '--ls-ground': m.ground, '--ls-raised': m.raised, '--ls-line': m.line, '--ls-line-strong': m.strong, '--ls-text': m.text, '--ls-text-2': m.text2, '--ls-text-3': m.text3,
    '--ls-accent': m.accent, '--ls-accent-soft': m.soft, '--ls-on-accent': m.on, '--ls-title': T.title,
    // the app's own tokens, from the House's. No red for status: what was "danger" reads in the normal text colour
    // (the words say what's wrong); what needs attention gets the accent
    '--bg': m.ground, '--panel': m.raised, '--side': m.ground, '--text': m.text, '--muted': m.text3, '--faint': m.text3, '--line': m.line,
    '--hover': m.hover, '--accent': m.accent, '--accent-soft': `color-mix(in srgb, ${m.accent} 14%, ${m.ground})`, '--on-accent': m.on,
    '--danger': m.text, '--danger-soft': m.raised, '--ok': m.text2, '--warn': m.accent, '--warn-soft': `color-mix(in srgb, ${m.accent} 12%, ${m.ground})`,
    '--client': m.accent, '--client-soft': `color-mix(in srgb, ${m.accent} 12%, ${m.ground})`, '--shadow': 'none', '--r': '0px', '--mono': T.mono,
  });
  const DARK = tok({ ground: '#0E0E10', raised: '#151518', line: '#2A2A2E', strong: '#3A3A40', text: '#EDEAE3', text2: '#B8B4AC', text3: '#9A968E', accent: '#F28C38', soft: '#F7A866', on: '#0E0E10', hover: 'rgba(237,234,227,.05)' });
  const LIGHT = tok({ ground: '#F2F0EA', raised: '#FFFFFF', line: '#D9D6CE', strong: '#B9B5AC', text: '#141416', text2: '#3D3B37', text3: '#5E5B55', accent: '#A8480A', soft: '#8F3D08', on: '#FFFFFF', hover: 'rgba(20,20,22,.04)' });

  const css = `
    :skin *,:skin *::before,:skin *::after{border-radius:0!important;box-shadow:none!important;text-shadow:none!important}
    :skin .ar-sg-im,:skin .av,:skin .bl-ach i,:skin .br-rec b,:skin .bw-wheel,:skin .check,:skin .cz-tape i,:skin .dc-i,:skin .dc-me,:skin .dc-me i,:skin .dock .dk,:skin .dot,:skin .dp-grid button.busy:before,:skin .dp-grid button.t:after,:skin .fw-news li::before,:skin .group-h::before,:skin .group::after,:skin .gw-lantern::after,:skin .hd i:after,:skin .hw-light,:skin .ic::after,:skin .isl-check,:skin .isl-dot,:skin .isl-ico,:skin .isl-spin,:skin .jp-amber,:skin .jp-ripple,:skin .kx-dj,:skin .live i,:skin .lt-dj img,:skin .lt-ember,:skin .lt-on i,:skin .lt-rec .lt-disc,:skin .mi-dot,:skin .mk-bar .mk-c,:skin .msn-menu i,:skin .nt-it.new:before,:skin .pc-ib,:skin .pc-m-time.live::before,:skin .pc-play,:skin .pc-tuck .pc-noart,:skin .pf-s,:skin .pl-coin,:skin .qa .plus,:skin .r b,:skin .sp-donut,:skin .st-dot,:skin .st-dot.ping:after,:skin .st-spin,:skin .swatches button,:skin .switch:after,:skin .sync i,:skin .sync i.ping:after,:skin .tb-add svg,:skin .te-step i,:skin .thg-fam i,:skin .tt-acorn,:skin .vgrid .vt{border-radius:50%!important}
    :skin :focus-visible{outline:2px solid var(--accent)!important;outline-offset:2px}
    :skin body{font-size:14px;line-height:1.5}
    :skin input[type=checkbox],:skin input[type=radio],:skin input[type=range]{accent-color:var(--accent)}
    /* the side: the app's name centred, the character underneath; the pages as a register of hairlines */
    :skin .side{background:var(--bg);border-right:1px solid var(--line)}
    :skin .brand{flex-direction:column;align-items:center;gap:4px;padding:14px 6px 14px;margin:0 0 6px;border-top:1px solid var(--text);border-bottom:1px solid var(--line);
      font:800 20px/1.1 var(--ls-title);letter-spacing:.18em;text-indent:.18em;text-transform:uppercase;text-align:center}
    :skin .brand .logo,:skin .brand kbd{display:none}
    :skin .brand .hs-sub{font:500 11px/1.3 var(--mono);letter-spacing:.16em;text-indent:.16em;color:var(--muted)}
    :skin .sect{justify-content:center;padding:18px 8px 8px;font:500 11px var(--mono);letter-spacing:.16em;text-transform:uppercase;color:var(--muted)}
    :skin .nav{gap:0;border-top:1px solid var(--line)}
    :skin .nav a{height:38px;border-bottom:1px solid var(--line);padding:0 10px;font-weight:500}
    :skin .nav a:hover{background:var(--hover)}
    :skin .nav a.on{background:var(--text);color:var(--bg)}
    :skin .nav a.on .ic{color:var(--bg)}
    @media (pointer:coarse){:skin .nav a{height:auto;min-height:44px}}
    /* the frame around each page */
    :skin .hs-bar{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));align-items:center;gap:8px;max-width:1184px;margin:24px auto 0;padding:12px 0;
      font:500 12px/1.4 var(--mono);letter-spacing:.14em;text-transform:uppercase;color:var(--muted);border-top:1px solid var(--text);border-bottom:1px solid var(--line)}
    :skin .hs-bar .m{text-align:center;color:var(--text)}
    :skin .hs-bar .r{text-align:right}
    :skin .hs-bar .l{white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
    :skin .hs-foot{border-top:1px solid var(--line);border-bottom:1px solid var(--text);margin:0 auto 40px}
    :skin .hs-foot .m{color:var(--muted)}
    :skin .hs-wrap{padding:0 40px}
    :skin .wrap{padding-top:36px;padding-bottom:56px}
    @media (max-width:900px){:skin .hs-wrap{padding:0 14px 0 60px}:skin .hs-bar{grid-template-columns:1fr;text-align:center;margin-top:12px}:skin .hs-bar .l,:skin .hs-bar .r{display:none}
      :skin .hs-foot{margin-bottom:calc(100px + env(safe-area-inset-bottom))}:skin .hs-wrap.f{padding-left:14px}}
    /* one title per page, centred */
    :skin .head{flex-direction:column;align-items:center;text-align:center;gap:8px;margin-bottom:28px}
    :skin .head>div{display:flex;flex-direction:column;align-items:center}
    :skin .head h1{justify-content:center;font:800 clamp(26px,4.2vw,42px)/1.08 var(--ls-title);letter-spacing:.16em;text-indent:.16em;text-transform:uppercase}
    :skin .head .sub{color:var(--ls-text-2);font-size:14px;margin-top:8px;max-width:60ch}
    :skin .head .actions{margin-left:0;justify-content:center;flex-wrap:wrap}
    :skin .ins-tabs{justify-content:center;gap:0;padding:0;margin:0 0 28px;border-top:1px solid var(--line);border-bottom:1px solid var(--line)}
    :skin .ins-tabs a,:skin .ins-tabs button{display:inline-flex;align-items:center;min-height:44px;padding:0 16px;font:500 12px var(--mono);letter-spacing:.14em;text-transform:uppercase;color:var(--ls-text-2);background:none}
    :skin .ins-tabs a.on,:skin .ins-tabs button.on{background:var(--text);color:var(--bg)}
    /* section headings are labels on a folder; a second title (an artist, a year) in the title face */
    :skin .wrap h3{font:500 12px/1.4 var(--mono);letter-spacing:.14em;text-transform:uppercase;color:var(--muted)}
    :skin .wrap h3 svg{color:var(--muted)}
    :skin .wrap h2{font:700 22px/1.2 var(--ls-title);letter-spacing:.12em;text-transform:uppercase}
    /* buttons, inputs, segments, chips: square, hairlines, 44px to touch */
    :skin .btn{min-height:44px;padding:0 16px;border:1px solid var(--ls-line-strong);background:transparent;font-weight:500}
    :skin .btn:hover{border-color:var(--muted)}
    :skin .btn.primary,:skin .btn.pri{background:var(--accent);border-color:var(--accent);color:var(--on-accent)}
    :skin .btn.primary:hover,:skin .btn.pri:hover{filter:none;background:var(--ls-accent-soft);border-color:var(--ls-accent-soft)}
    :skin .btn.ghost{border-color:transparent}
    :skin .btn.danger{color:var(--text)}
    :skin .inp,:skin .wrap select{min-height:44px;border:1px solid var(--ls-line-strong);background:var(--bg)}
    :skin .inp:focus{border-color:var(--accent)}
    :skin .seg{border:1px solid var(--ls-line-strong);background:transparent;padding:0}
    :skin .seg button{min-height:40px;padding:0 14px}
    :skin .seg button.on{background:var(--text);color:var(--bg)}
    :skin .chip{border:1px solid var(--line);background:transparent}
    :skin .skel{background:var(--panel)}
    /* notices from the shared island: no alarm colours */
    :skin .isl-ico,:skin .isl-cel{--ic:var(--ls-text-3)!important}
    :skin .isl-pill{--glow:transparent!important;border:1px solid var(--line)}:skin .isl-pill::before,:skin .isl-pill::after{display:none}
    :skin .isl-check{background:var(--ls-text-2)}
    :skin .dbv-diff .m{color:var(--text)}:skin .dbv-diff .p{color:var(--ls-text-2)}
    /* pages with a layout of their own (2026-12-05, backlog 7: "different layouts per page, sharing common themes"),
       all in the same palette, type and frame: */
    /* Radar is a crate: each section is filed behind a divider whose tab sticks up, and the picks are records you flip through */
    :skin #view[data-page=radar] .mr-card{border:1px solid var(--line);border-top:2px solid var(--text);padding-top:0;margin-top:14px;overflow:visible}
    :skin #view[data-page=radar] .mr-card h3{display:inline-block;margin:-1px 0 10px;padding:6px 12px;background:var(--text);color:var(--bg);position:relative;top:-1px}
    :skin #view[data-page=radar] .mr-card h3 svg{color:var(--bg)}
    :skin #view[data-page=radar] .mr-fyl li{border-left:3px solid var(--ls-line-strong);padding:6px 0 6px 10px;transition:border-color .15s}
    :skin #view[data-page=radar] .mr-fyl li:hover{border-left-color:var(--accent)}
    /* Radio is a receiver: the dial in the frame's rules, the stations as preset buttons */
    :skin #view[data-page=radio] .rd-tuner{background:var(--bg);border:0;border-top:1px solid var(--text);border-bottom:1px solid var(--text);padding:18px 0 14px}
    :skin #view[data-page=radio] .rd-st{border-color:var(--line)}
    :skin #view[data-page=radio] .rd-st b{font:500 13px var(--mono);letter-spacing:.08em;text-transform:uppercase}
    /* songs and artists are sleeves: the front large and square in a hairline frame, the name set like a cover, the
       page's own title left to the bar above */
    :skin #view[data-page=song]>.head,:skin #view[data-page=artist]>.head,:skin #view[data-page=person]>.head{display:none}
    :skin #view[data-page=song] .so-front{border-color:var(--ls-line-strong)}
    :skin #view[data-page=song] .so-info h2,:skin #view[data-page=person] .so-head h2{font:800 clamp(26px,4vw,40px)/1.05 var(--ls-title);letter-spacing:.1em;text-transform:uppercase;margin-bottom:8px}
    :skin #view[data-page=song] .so-back{border-top:1px solid var(--text)}
    :skin #view[data-page=song] .so-cr dt{font:500 11px/1.9 var(--mono);letter-spacing:.12em;text-transform:uppercase}
    :skin #view[data-page=artist] .ap-head{display:grid;grid-template-columns:240px 1fr;gap:28px;align-items:start}
    :skin #view[data-page=artist] .ap-img{width:240px;height:240px;border:1px solid var(--ls-line-strong)}
    :skin #view[data-page=artist] .ap-head h2{font:800 clamp(28px,4.4vw,44px)/1.05 var(--ls-title);letter-spacing:.1em;text-transform:uppercase}
    @media (max-width:700px){:skin #view[data-page=artist] .ap-head{grid-template-columns:1fr}:skin #view[data-page=artist] .ap-img{width:180px;height:180px}}
    @media (prefers-reduced-motion:reduce){:skin *{animation:none!important;transition:none!important}}
  `;

  // the frame: the character under the name, and a top bar and foot around each page (only while this theme is on)
  function enhance() {
    const made = [], obs = [], E = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
    const name = () => String(window.CadenceAppName || 'Stereo');
    const ver = () => { try { return window.Cadence.version || ''; } catch (e) { return ''; } };
    const page = () => { const h = document.querySelector('#view .head h1'); return h ? h.textContent.trim() : ''; };
    function brand() {
      const b = document.querySelector('#side-head .brand'); if (!b || b.querySelector('.hs-sub')) return;
      // plain name first, the old name underneath as character (DESIGN.md, Names)
      if (name().toUpperCase() !== 'CRATE DIGGER') { const s = document.createElement('span'); s.className = 'hs-sub'; s.textContent = 'CRATE DIGGER'; b.appendChild(s); made.push(s); }
    }
    const main = document.querySelector('.main'), view = document.getElementById('view');
    let top = null, foot = null;
    function bars() {
      if (!top) return;
      const p = page(), crumb = ['THE HOUSE', name(), p].filter(Boolean).map(E).join(' / ');
      top.querySelector('.l').innerHTML = crumb;
    }
    if (main && view) {
      top = document.createElement('div'); top.className = 'hs-wrap'; top.innerHTML = `<header class="hs-bar"><span class="l"></span><span class="m">${E(name())}</span><span class="r">${E(ver())}</span></header>`;
      foot = document.createElement('div'); foot.className = 'hs-wrap f'; foot.innerHTML = `<footer class="hs-bar hs-foot"><span class="l">${E(name())} ${E(ver())}</span><span class="m">CRATE DIGGER</span><span class="r"></span></footer>`;
      main.insertBefore(top, view); view.after(foot); made.push(top, foot);
      const o = new MutationObserver(() => requestAnimationFrame(bars)); o.observe(view, { childList: true }); obs.push(o);
    }
    const side = document.getElementById('side-head');
    if (side) { const o = new MutationObserver(brand); o.observe(side, { childList: true, subtree: true }); obs.push(o); }
    brand(); bars();
    return () => { obs.forEach(o => o.disconnect()); made.forEach(e => e.remove()); };
  }

  window.CadenceThemes && window.CadenceThemes.register({
    id: 'house', name: 'House', category: 'Useful', family: 'House',
    tagline: 'The family suite’s look: hairlines, square corners, one orange light',
    light: LIGHT, dark: DARK,
    font: 'Inter, system-ui, sans-serif',
    fonts: [{ family: 'Jost', src: F + 'jost-latin-wght-normal.woff2', weight: '100 900' }, { family: 'IBM Plex Mono', src: F + 'ibm-plex-mono-latin-400-normal.woff2', weight: 400 },
      { family: 'IBM Plex Mono', src: F + 'ibm-plex-mono-latin-500-normal.woff2', weight: 500 }],
    css, enhance,
  });

  // the default: switch to it once (and to dark, DESIGN.md's default). Anyone who had picked another theme keeps it;
  // after this, Themes works as always.
  Cadence.registerPlugin({
    id: 'house', name: 'The House look', version: '1.0.0', category: 'Look', color: '#F28C38',
    icon: '<path d="M3 10.5 12 3l9 7.5"/><path d="M5 9.5V21h14V9.5"/>',
    tagline: 'Makes the House theme the default',
    description: 'Switches CRATE DIGGER to the House theme (the look shared by the family suite) the first time. Pick any other theme in Themes as before.',
    setup(api) {
      // 2026-12-04: the first version only switched from Cadence, but a new Life space starts on Calm, so it never
      // switched anyone; it also marked itself done either way. A new key, and both old defaults count. A theme you
      // picked yourself stays.
      if (api.storage.get('defaulted2')) return;
      api.storage.set('defaulted2', Date.now());
      const TH = window.CadenceThemes, cur = TH && TH.current(), id = cur && typeof cur === 'object' ? cur.id : cur;   // current() gives the theme itself
      if (!TH || !['cadence', 'calm'].includes(id)) return;
      TH.apply('house');
      if (api.ui.colorMode && api.ui.colorMode() !== 'dark') api.ui.setColorMode('dark');
    },
  });
})();
