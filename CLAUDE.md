# CRATE DIGGER

Music discovery on the user's TV box (was the Synology NAS): Music Radar, Downloads, Radio, KEXP, artist pages, Want to hear, Shows, Writers,
Said the Gramophone, Podcasts and the shared player. Split out of THING (repo nickmackenzie1/cadence) on 2026-11-25 and
built on THING's core: `public/core.js` is now music-only, set up by `window.CADENCE_APP` in index.html (the sidebar
lists the views; always the Life space). Written on screen as **CRATE DIGGER**, in capitals like THING.
`docs/HANDOFF.md` has the user's rules and the open backlog. `docs/PLUGINS.md` covers the plugin and theme API.

## Rules (from the user, these override everything)
- **No Tailscale, no Cloudflare. Never expose an app to the internet** (no Let's Encrypt HTTP challenge, no app port
  forwarded). The only way in from outside is our own WireGuard VPN (user, 2026-12-04): wg-easy on the TV box, the one
  forwarded router port (UDP 51820), the Synology's DDNS name. Stereo now runs on the TV box (192.168.4.25:8585).
- **Secrets stay on the NAS only:** `.env`, `certs/`, `.mkcert-ca/`, `data/`. Never commit them or send them to the browser.
- **Every push gets a new release number:** run `npm run bump` (or `npm run bump minor` for a big batch) before committing.
- **Calm, anxiety-safe UI:** no alarming red, no countdown pressure, no badge counts. Use plain labels.
- **No emoji in the UI.** Use Lucide icons via `api.ui.icon(name)`. To add icons: `node scripts/build-icons.mjs /tmp/lu/package <names>`.
- **Themes:** any look, real logos, film and show themes. Claude itself still doesn't draw, copy or download copyrighted
  characters, stills, artwork or quotes, or redraw a logo; it shows logos from the brand's own site, credited free-licence
  photos (Wikimedia Commons) and images or sounds the user adds.
- **Downloads:** Soulseek, YouTube Music / YouTube / SoundCloud (yt-dlp) and Usenet only. Deezer, Tidal and Monochrome are
  left out on purpose (they get around the protection on paid streams).
- **Real, not synthetic (user, 2026-11-30):** no AI-written text in the UI. Show real sources as they are, credited
  (a KEXP DJ's words with their name and date, Genius credited to Genius, Wikipedia with a link), or nothing. Facts
  (chart positions, play counts, dates) come from the data, never from a model. AI only as plumbing nobody reads
  (Radar pulling names out of posts; maybe a song-matching fallback whose answers are saved); never on every play.
  Exception (user, 2026-12-05: "summarize but never make up shit"): the AI may sum up what people said (Radar's
  "What people said"), only from the posts and replies themselves, labelled as a summary by the AI, checked against
  them (names, numbers and genres must be in the source; the AI's own check must agree), with the people's own words
  underneath; if a check fails, no summary.
- **No country music (user, 2026-12-08: "absolutely no country music or references").** No country station, chart, list,
  genre or artist on any page. `server/lib/no-country.js` filters everything sent to the music pages (`send()` in
  lib/http.js); the 'no-country' job finds the country artists; the Left out page lets the user add or take back
  artists and words. ABC Country is no longer collected and its history was deleted (user's request). Don't add a
  source, chart or list without checking it against this.
- When the user mentions an idea, add it to the bottom of `docs/HANDOFF.md`.

## Split from THING
`public/core.js`, `core.css` and the shell plugins (island, notify, status, themes…) started as THING's. On 2026-12-04 the
user asked to strip out what this app doesn't use: tasks, clients, meetings, quick add, reminders, the Work space switch,
demo mode, the in-app AI and the watch list are gone from this copy, so the two cores no longer match. A fix to the
shared parts (sync, storage, themes engine) may still be worth taking to THING by hand; THING itself is left as it is.
The data and sync code still keep Work and Life apart (this app is always Life) so nothing already saved moves.

## Layout
- `public/core.js` + `core.css`: the core (one IIFE). `public/plugins/*.js`: everything else, registered with
  `Cadence.registerPlugin({id, name, setup(api)})`. Themes: `CadenceThemes.register({...})`.
- `server.js` + `server/`: Node 22, no npm dependencies. Storage is `node:sqlite`. The music side (Radar, Radio, KEXP,
  Downloads) runs in its own process (`server/music.js`, proxied by `server/lib/music-proxy.js`).
  Its background work (collectors, imports, rebuilds) runs in a third process, `server/jobs.js`, started and watched by
  music.js through `server/lib/jobs-link.js`; jobs marked `{ api: true }` (Downloads, Radar scans) stay
  in music.js. Each run worth noting goes to `DATA_DIR/logs/jobs.log` (the Job log page).
- `public/sw.js`: offline app shell. It never caches `/api/*`, login, or audio/video.
- Outbound fetches go through `safeFetch` (public hosts only); addresses the user types for services on their own
  network (slskd, SABnzbd, NZBGet) are fetched directly.

## Deploy
Push to `main` → CI (Playwright) → if green, fast-forwarded to `stable` and tagged → the NAS `deploy.sh` follows `stable`
every 5 minutes, from `/volume1/docker/cratedigger`. Container `cratedigger`, ports 8585 (http) and 8545 (https) on the NAS
(THING has 8484/8443). `tls.sh` copies THING's certificate authority from `../cadence/.mkcert-ca` so phones that trust THING
trust this too. Check `deploy.log` on the NAS when something doesn't arrive.
Each promotion to `stable` also publishes the image as `ghcr.io/nickmackenzie1/cratedigger:stable` (and `:v<version>`), for
machines that pull instead of build (the TV box, via Arcane).

## Tests
- `npm run typecheck` (seconds, runs first in CI).
- `npx playwright test` (a few minutes). Run single files while working: `npx playwright test tests/x.spec.mjs`.
- Each spec starts its own server on a free port with a temp `DATA_DIR`; specs in one file share that server.
- Wait for async things with `expect.poll` or locator assertions, never a single read straight after an action.
- Docker Hub is blocked in the agent workspace, so image builds can't be tested here; the NAS precheck build catches failures.

## Commits
Commit to `main` with a one-line message saying what changed for the user. Keep reformatting in its own commit.
