# Writing Stereo plugins

Everything beyond the core is a plugin: Music Radar, Radio, KEXP history, Downloads, Podcasts, the themes and the
rest. Built-in plugins live in `public/plugins/` and are the best examples. (The core came from THING; its tasks,
clients, meetings and quick add were taken out on 2026-12-04.) A plugin is one call:

```js
Cadence.registerPlugin({
  id: 'my-plugin',            // unique, stable
  name: 'My plugin',
  version: '1.0.0',
  description: 'Shown when the card is opened in Settings → Plugins',

  // how the plugin looks in Settings → Plugins (all optional)
  tagline: 'One short line on the card',
  icon: '<path d="M4 12h16"/>',  // SVG paths (24×24, drawn as white strokes), a full <svg>, an image URL, or an emoji
  color: '#2f7de1',               // the icon tile's colour
  category: 'Music',              // Music · Media · Look & feel · Essentials · System
  settings(api) { api.ui.modal('My plugin', '…') },  // adds a Settings button to the card

  setup(api) { /* register things */ }
});
```

`setup` runs again whenever plugins are toggled. Only register things there; don't keep state in closures.
Use `api.storage` for anything that should persist.

## Extension points

| API | What it adds |
|---|---|
| `api.commands.add({ title, hint?, run(api) })` | Entry in the ⌘K command palette |
| `api.views.add({ id, title, icon, subtitle?, group?: 'music', order?, site?, wide?, hidden?, render(el, api) })` | A page in the sidebar; render into `el`. `group: 'music'` lists it with the music pages |
| `api.search.add(async q => [{ title, k?, run() }])` | More results in ⌘K (asked once you've typed two letters; up to 8 each, before the pages unless one starts with what was typed) |
| `api.search.recent(() => [{ title, k?, run() }])` | What ⌘K shows before anything is typed (up to 6 each, at the top), e.g. the artists you looked at lately |
| `api.onSettings(fn)` | The Settings button for your plugin in the plugin browser (or define `settings(api)` on the plugin) |
| `api.on(event, fn)` | `render` ({route}) `render:side` `sync` ({phase: push/saved/pull/pulled/connected/error, ms}) `refocus` `*` |

## Data and helpers

```
api.storage.get(key) / set(key, value)        // namespaced to your plugin, synced with the rest of the data
api.ui.toast(msg, [{label, run}]) / navigate(route) / refresh() / copy(text) / modal(title, bodyHTML, footHTML, cls) / close() / esc(str) / currentRoute()
api.cached(url, onData)                        // GET from the NAS, showing this device's last copy first
api.settings()                                 // { theme, … }
api.system()                                   // { space, mode: 'nas'|'claude'|'local', status, latency, lastSyncAt, health, version, plugins }
api.ui.icon(name) / logo(site, opts) / skeleton(cards) / empty(title, sub) / pointer() / openSettings(tab)
api.util.ymd(date) / fmtDate(ymd) / addDays(date, n) / todayKey() / fromYmd(s) / fmtTime(hhmm)
```

Everything returned is a copy. Change data through the API so events fire and the data syncs.

## The Island (`api.island`)

The pill at the top of the app is shared by every plugin. Use it for anything worth a glance; it falls back to a plain toast if the Island plugin is turned off.

```js
api.island.show({ title: 'Download finished', sub: 'Artist · Album', icon: '✓', color: '#2f7de1',
  actions: [{ label: 'Open', run: () => {} }] });          // 1–2 actions sit inline, more stack below

api.island.show({ image: '<img src="…">', title: 'New on Radar', key: 'radar' }); // same key = updates in place

const job = api.island.progress('scan', 'Scanning blogs…');  // spinner (or pass { value: 0 } for a bar)
job.update({ progress: 0.6, sub: '12 of 20 sources' });
job.done({ title: 'Scan done', sub: '20 sources' });         // turns into a check, then fades


api.island.live('timer', { prio: 5, view: () => ({ html: '<span class="isl-t"><b>Focus</b></span><span class="isl-right" data-live-tick>25:00</span>', tick: () => '24:59', onClick() {} }) });
api.island.clear('timer');
```

Options for `show`: `title`, `sub`, `icon` + `color`, `image` (HTML, e.g. an avatar or `<img>`), `right` (small text on the right), `check`, `spin`, `progress` (0–1), `actions`, `onClick`, `key`, `sticky`, `ms`. Plain notices: the newest wins. Celebrations, sticky and keyed notices wait their turn. Live activities (what's playing) show whenever nothing else is.

## Themes (`window.CadenceThemes`)

The Themes plugin is a small engine that every plugin can use. A theme is a set of design tokens (CSS variables)
plus optional CSS, fonts, stylesheets and effects. The active theme is synced like everything else.

```js
CadenceThemes.register({
  id: 'sunset', name: 'Sunset', category: 'Fun',            // Useful · Fun · Crazy
  tagline: 'Shown on the gallery card',
  vars:  { '--bg': '#1b1020', '--panel': '#24152b', '--text': '#ffe9dc', '--accent': '#ff7a59' },
  light: { … }, dark: { … },                                 // optional: follow the moon toggle instead of vars
  font: '"My Font", system-ui', fonts: [{ family: 'My Font', src: 'vendor/my.woff2' }],
  stylesheets: ['vendor/lib.css'], scripts: ['vendor/lib.js'], // only loaded while the theme is active
  css: ':skin .btn { border-radius: 0 }',                     // :skin = html[data-skin="sunset"]
  enhance(ctx) { /* DOM tweaks that are part of the look */ return () => {} },
  effects(ctx) { ctx.layer.innerHTML = '…'; return () => {} },  // motion; skipped when Effects is Off or reduced motion
  // pictures, each shown with its credit (pick one): stills from TMDB, fanart from TheGamesDB, a free-licence
  // Wikimedia Commons photo of a subject, and/or a brand's own logo from its site (keys: Settings → Connections)
  tmdb: { type: 'movie', title: 'Dune', year: 2021 }, game: { title: 'Portal 2' }, commons: 'snowy forest Ontario', site: 'kexp.org',
});
CadenceThemes.apply('sunset'); CadenceThemes.current(); CadenceThemes.list();
CadenceThemes.token('--accent'); CadenceThemes.isDark();
CadenceThemes.on(({ id, dark }) => …);   // or document.addEventListener('cadence:theme', e => e.detail)
```

**Tokens every plugin should use** (instead of hard-coded colours, so themes reach you): `--bg` `--panel` `--side`
`--text` `--muted` `--faint` `--line` `--hover` `--accent` `--accent-soft` `--danger` `--danger-soft` `--ok`
`--client` `--client-soft` `--shadow` `--mono`, and `--on-accent` (text on an accent background, defaults to white).
`effects(ctx)` gets `ctx.layer`, a fixed overlay above the page (`pointer-events:none`); set `ctx.layer.style.zIndex = '0'`
to draw *behind* the app (the theme's CSS then makes `.app` `position:relative; z-index:1` and panels translucent).
Built-in themes live in `public/plugins/themes-pack.js`; open-source credits in `public/vendor/themes/CREDITS.md`.

## Shipping a plugin

Paste it into Settings → Developer to try it out. To ship it to everyone, add it next to the
built-in plugins in `public/index.html` and push. It goes live on the next deploy, with no rebuild.

## Built-in plugins worth reading

`radio.js` (pages, a player, logos), `music-radar.js` (a big page with tabs), `podcasts.js` (a page with its own
player), `island.js` (`window.CadenceIsland`), `themes.js` (the theme engine, `window.CadenceThemes`), `house.js`
(a tiny plugin that runs once). Copy one as a starting point.

## Types

`types/cadence.d.ts` describes this API. `npm run typecheck` checks every plugin against it (CI runs it before the
tests): calling something that doesn't exist (`api.ui.toats`) or using a name defined nowhere fails the build. Editors
that understand TypeScript (VS Code and others) use the same file for completion and hover help in plain .js plugins.

