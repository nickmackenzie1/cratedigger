# CRATE DIGGER: handoff

## Where this came from (2026-11-25)
The user wanted the music side of THING to be its own app. It was split out with THING's core and shell, plus these
plugins: music-radar, artist, downloads, radio, kexp-race, podcasts, lyrics, visualizer, coverflow, themes-music,
themes-live, dbview, island, notify, status, secure-phone, account, datepick and the theme packs. THING's task side,
Havoc and the life/work tools stayed in THING. THING's history up to the split is in the cadence repo (its docs/HANDOFF.md
has the music notes: Radar, Downloads, KEXP and so on).

## Status
- Runs as a music app: opens on Music Radar, the sidebar lists the music pages, phone tabs are Radar / Want to hear / Radio.
- Running on the NAS since 2026-11-25, with the user's music data imported from THING. THING's music is gone; THING's
  `music-link` plugin links here and shows what's playing (it reads `api/now`, fed by `plugins/now-share.js`).
- Own sign-in cookie (`cratedigger_session`, SESSION_COOKIE in docker-compose.yml) so THING's and this one don't clash.
- Added after the split: jobs.js (Background work), the music checks, the music Connections keys; the watch-list keys
  (TMDB, TheGamesDB) were left out.

## Backlog
- THING's music data is imported (done by the user, 2026-11-25).
- Cleanup after the split (2026-11-25): THING-only server code removed (calendar, daily, feeds, Havoc, NHL, company
  lookup, Zoho Cliq, recipes, and unused vendor files such as Harper and the Havoc engine). meeting.js is no longer
  loaded: core.js runs without it when there are no tasks. Words on screen use the app's name (`window.CadenceAppName`).
- THING keeps its own copy of core.js and the shell plugins as they are (user, 2026-11-25: THING is fine).
- The task code is still inside core.js (kept identical to THING's). Turned off with `tasks: false`; cutting it out
  would split the two copies.
- The Movie night theme reads Letterboxd from THING's Feeds plugin, which isn't here: it only shows its "add your
  diary" note.
- A CRATE DIGGER logo and favicon (Lucide, no copied artwork).
- From THING's backlog, music items: Radar mix playlists (Flows), a Navidrome / Plex / Jellyfin library link.

## Ideas: holographic foil (2026-11-25, holospot: github.com/dmitrykurash/holospot, MIT)
The user loved these for CRATE DIGGER. THING already has the kit working (cadence: public/plugins/foil.js with
window.CadenceFoil, public/vendor/holo + three; real foil only on a real GPU, plain look otherwise). Port that here, then:
1. Holo record cards: covers in Cover Flow and on artist pages as foil trading cards that catch the light as the pointer
   moves or the phone tilts (motion needs https).
2. Rare-pull foil, by kind of find: a FLAC from Downloads in Gold Shatter, a Radar deep cut in Prism, a song KEXP played
   before it charted in Nebula Glitter.
3. Your year as a pack of holo cards to flip through (top artist, most-played song, best find, first FLAC).
4. Pick of the day: one foil card at the top of Radar, the pick it's surest you'll love.
5. A Foil Emboss CRATE DIGGER logo (sign-in page, sidebar).
Phones use the kit's lowest quality; three.js and the kit load only when a foil card first shows.
- SomaFM (user, 2026-11-30, api.somafm.com/channels.json): already used. Radio's SomaFM section reads the same
  channels.json (all channels, now playing, listeners, logos, streams). Not used yet: each channel's song history
  (api.somafm.com/songs/<id>.json), which could go into radio_plays so SomaFM counts in Close to home and Radar like
  the other stations.
- Station histories (user, 2026-11-30: "grab these and continue to grab these histories"), each with a slow backfill
  and new plays kept from then on, like KEXP:
  - ABC Australia: music.abcradio.net.au/api/v1/plays/search.json?station=triplej&from=…&to=… (limit max 100).
    triple j back to about May 2014; station ids jazz, dig, doublej, unearthed, country, triplej, classic. Double J
    is the closest to KEXP.
  - SomaFM: each channel's song history (api.somafm.com/songs/<id>.json) kept from now on.
  - 89.3 The Current (Minneapolis): a ready-made dataset of its playlist history on Hugging Face for the past.
  - CFRC 101.9 (Queen's, Kingston): playlists show up on aggregator sites but no API found; maybe email them.
  - FIP / Radio France: official API, key from developers.radiofrance.fr. Playlist data only: its terms rule out
    apps that aggregate live streams or podcasts, so no re-streaming the audio.
  - CBC Music: no public API, but the site's GetPlaylog query returns a day's playlog as JSON (network tab).
    CBC is looking into some shows' playlogs going missing.
- Charts and one music database (user, 2026-11-30: "making it amazing databases"):
  1. charts.db, set up like kexp.db: Billboard Hot 100 (1958 on) and Billboard 200 (1967 on, for matching records)
     from github.com/mhollingshead/billboard-hot-100 (date/<DATE>.json or all.json, updated daily) and
     github.com/utdata/rwd-billboard-data (CSVs; Billboard 200; minor errors noted by its maintainers); RPM Canada
     1964–2000 from Library and Archives Canada's RPM database (a search site: scrape once, slowly). UK Official
     Charts: no feed; github.com/datamgmt/Music-Chart-Downloader scrapes the public archive. Tables: one row per
     position per week, and a summary per song (peak, peak week, first week, weeks on).
  2. One shared songKey(artist, title): lowercase, strip "feat.", "(Remaster)", "The ", punctuation, & vs and. Used by
     charts, KEXP, radio_plays and Discogs so the separate files join. Keep everything as fetched (raw) and match
     in a separate step that can be re-run; keep unmatched plays with their text. MusicBrainz ids where known.
  3. Better station data: ABC (triple j, Double J; back to 2014), BBC 6 Music (segments endpoint), Radio Paradise
     (now_playing endpoint: album and year), CFRC (Radiomast /metadata live feed: done 2026-11-30). ListenBrainz
     listen counts later.
  4. Trend views: afterlife of old hits (still on KEXP / 6 Music), sleepers (heavy radio play, never charted),
     Canada vs US (RPM vs Billboard), chart lifespan by decade, station overlap, your shelf vs the charts and its
     peak year, this day in chart history ("#1 in Canada on this date in 1983, and do you own it"), and the foil
     card for "a song KEXP played before it charted". A record or play shows "Peaked at #9, 1983 · 14 weeks · #3
     in Canada".
  CFRC extras: hourly audio archives at audio.cfrc.ca/archives/YYYY-MM-DD-HH.mp3 (link a logged track to its hour);
  some shows publish Spotify playlists (The Charts, Fridays at 10); emailing CFRC for full DJ playlists (album,
  label) is still worth doing.
- Ideas to borrow (user, 2026-11-30):
  - kopf/radiostats: a normalize step that asks for the official artist and title ("Beatles, The - Taxman" = "The
    Beatles - Taxman"), plus removing tracks a station's site lists twice. Use MusicBrainz / ListenBrainz for it
    (a Last.fm key needs a Pro account from December 1).
  - apsteinmetz/wfmu: strip DJs' signature opening/closing songs (same DJ, same slot, every week) before trends, or
    each DJ's theme tops the all-time KEXP list.
  - jherskowitz/spinbin: export any trend view ("sleepers on KEXP this year") as an XSPF playlist your music server
    can play.
  - brki/rpspot: Radio Paradise history mapped to songs, the same pattern as Downloads.
  - kexp.org/music-data (Tableau): questions worth showing, like when you're most likely to hear Radiohead vs The
    Cure, and which DJ plays Jay Som most; kexp.db already has the data.
  - Maloja: multi-artist credit, so "A feat. B" counts for both artists in artist trends (matters for Billboard
    since the 2000s).
  - Your Spotify: a listening dashboard (top artists and songs over time, time of day and week, genres) from your
    CRATE DIGGER listening.
  - multi-scrobbler: plays from other apps (Plex, Jellyfin, Navidrome, YouTube Music) into CRATE DIGGER; only if
    wanted (scrobbles already go to ListenBrainz and Koito).
  - Explo (ListenBrainz-based Discover Weekly into your library): reference for Radar mix playlists (Flows).
  - deepcrate: listen to a 30-second preview, then approve a Radar pick into Downloads (slskd).
  - digarr: approved picks go to services by hand or automatically above a score; its docs/COMPARISON.md compares
    about ten discovery tools (Aurral, Lidify, Sonobarr and others).
- More sources (user, 2026-11-30; their suggested order: charts and songKey, Discogs market stats, Genius, then
  setlist.fm and the Live Music Archive):
  1. Genius song relationships (free token): samples, sampled in, interpolates, cover of, covered by, remix of.
     Search for the song's id, then fetch its relationships. A "Dig deeper" panel on any KEXP song, following the
     chain back to the original record; with charts: "this 1983 #9 hit has been sampled 40 times since".
  2. setlist.fm (free non-commercial key; artists by MusicBrainz id, setlists by venue and city): "played live 212
     times, last in Toronto", and every show at Kingston venues. Live Music Archive on archive.org (keyless search
     and metadata; only bands that allow taping, so downloads are allowed): a "Live recordings" section on artist
     pages.
  3. Discogs market data: price suggestions per condition (Mint, NM, VG+…) need the personal token (already in
     .env). Value over time, rarest (want/have), and a quiet note when a want gets cheaper are built (Your records,
     2026-11-30); price by condition isn't yet.
  4. Save the sound analysis (tempo, key, energy from Essentia on previews) per song instead of showing it once, then
     compare with charts: have hits got slower or faster by decade, does KEXP play faster music than the Hot 100.
  Note: songKey() should start from discogs.mjs's key(artist, title) so the app has one matcher, not two.
