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
- Song meanings, one section per song (user, 2026-11-30): what it means, what it samples, how it charted, and how
  KEXP DJs talked about it.
  1. KEXP DJ comments (already in kexp.db): add `comment` to the full-text index (kexp_fts covers artist, song,
     album now) so the stories are searchable, and a "What KEXP DJs have said" panel on any song with every comment
     across 25 years.
  2. Genius (same free token as the sample chains): the song description (an annotation) and annotations/referents
     by song id. No lyrics from Genius (lyrics stay on LRCLIB). Personal use is fine; commercial needs a licence.
  3. Wikipedia "Background" / "Composition" sections for bigger songs, found through MusicBrainz → Wikidata, not by
     guessing the title.
  Not used: Songfacts (paid API; link to its page instead), SongMeanings (no usable API).
  Shown as the real sources, each credited (no AI-written summary: see the rule in CLAUDE.md). Sorting DJ comments
  into song stories vs gig announcements and donor shout-outs by simple rules or by hand, not by a model.
- Rule (user, 2026-11-30): "I just don't want it to become not real and synthetic feeling, I'm okay with curated
  data of what we have." No AI-written text in the UI; no plain-English question box; trend views are fixed screens
  on real numbers that say where their numbers came from. Radar's existing AI (names out of posts) stays.
- More data (user, 2026-11-30):
  - MusicBrainz credits (inc=artist-rels+recording-level-rels+work-rels): producer, engineers, musicians per
    instrument. Dig by producer or session player ("everything Steve Albini engineered that KEXP plays").
  - AcousticBrainz dump (project closed; data public domain): BPM for millions of recordings by MusicBrainz id, so
    tempo trends across chart history need no previews. Key was only accurate for some styles.
- KEXP segues and more (user, 2026-11-30):
  - DJ-approved segues: songs KEXP DJs played back to back (in order, same show), the pairs done more than once,
    the most popular segues, and repeated sets (runs of songs played in the same order more than once). Use them to
    sequence your own playlists like a DJ would, and show the source: "Cheryl Waters did this segue in 2009".
  - Early ears: per KEXP DJ, how often they played an artist before the artist first charted (first plays + chart
    data); a leaderboard.
  - Time machine: pick a date (June 1983) and get that week's real RPM or Billboard chart, playing in chart order
    from your music folder; or replay KEXP's actual playlist from a morning in 2006.
  - Lost hits: songs that charted once (often only in Canada) that nobody plays anymore (no radio plays in years,
    few ListenBrainz listeners), with the Discogs lowest price: a shopping list for Kingston shops.
  - Your shelf's heartbeat: per record you own, a small line of how often radio played it each year since release.
  - The long way round: connect two songs through real links only (a sample, a shared producer, a cover, a DJ
    segue), each step with its source ("The Tragically Hip to Kendrick Lamar in four steps").
  - Vinyl plays count: scan a record's barcode when you put it on (Discogs barcode lookup) and log it as a listen,
    sent on to ListenBrainz too.
- More sources (user, 2026-11-30):
  - Polaris Music Prize: every winner and shortlist since 2006; in 2016 the full list of all 232 albums with at least
    one vote ("albums Canadian critics loved"), to check against your shelf and KEXP plays; the Heritage Prize for
    albums from before Polaris.
  - CritiqueBrainz: MusicBrainz's review site, all CC-licensed (about 9,000 donated BBC reviews to start), with an
    API by MusicBrainz id: real, credited reviews on album pages.
  - AcoustID: identifies recordings from the audio (match score + MusicBrainz recording id); free non-commercial.
    Files from Downloads with messy tags get the right id from the sound, so they join charts and KEXP plays.
  - Discogs monthly data dumps (CC0; releases, artists, labels, masters): Complete the run and every version of a
    song as local lookups with no rate limit. The token stays for your collection, wantlist and prices.
  - Your own MusicBrainz mirror (musicbrainz-docker, hourly replication): only once matching is the bottleneck
    (the public API allows one call a second). Big install.
  - ListenBrainz public dumps (incl. full listens): "what people still listen to", offline.
- Space (user, 2026-11-30, "how much data is this all using?"): kexp.db about 1 GB (full history); stations.db about
  1–2 GB once ABC's six stations are back to 2014 (user chose all six); SomaFM kept for indie and rock channels only
  (about 120 MB a year instead of about 1 GB for all 51; SOMAFM_KEEP in .env overrides); charts about 100–200 MB.
- Hugging Face and similar datasets (user, 2026-11-30, "any other hugging face data we can get?"):
  - Pitchfork reviews (huggingface.co/datasets/mattismegevand/pitchfork; also bigdata-pw/Pitchfork, about 14k):
    artist, album, year, score, reviewer, genre, label, review date. Keep the score, reviewer and date and link to the
    review on pitchfork.com; don't copy the review text into the app.
  - iHeart airplay (github.com/rebrowser/iheart-dataset; also on Hugging Face/Kaggle): thousands of US stations with
    hundreds of millions of plays (artist, title, time, station). Far too big whole; take only rock/alternative
    stations if wanted (rock alone is about 18M rows).
  - Not useful: anything generated by a model (e.g. infinite-dataset-hub's "BillboardChartAnalyzer"): not real data.
- Pitchfork reviews in the database (user, 2026-11-30: "could we have the data in the db? it's just personal use and
  not for resale, I would love the reviews, we could credit and link back"): done in 0.6.0 (data/pitchfork.db, full
  reviews shown credited with reviewer, date and a link to pitchfork.com). The user loved all the dataset ideas;
  iHeart rock airplay (about 18M rows) still to confirm, for its size.
- iHeart (user said yes, 2026-11-30): the free copy is only the last 60 days, a sample of 10,000 plays a day across
  ~3,600 stations, in Parquet; the full archive is only on rebrowser.net. Built as 'iheart:rock' in stations.db from
  Hugging Face's datasets-server row pages (its /filter endpoint errored), read weekly, rock and alternative only.
  Credit: Rebrowser iHeart dataset, free for non-commercial use with attribution.
- iHeart genres (user, 2026-11-30): hip hop and R&B, top 40 and pop, classic hits/oldies/AC, "indie or anything",
  as well as rock and alternative; country, talk, news and sports left out. Each group is its own station
  (iheart:rock, iheart:hiphop, iheart:pop, iheart:classic, iheart:other).
- Charts, first part (2026-12-01): charts.db with Billboard Hot 100 and 200 (utdata rwd-billboard-data CSVs, fetched
  weekly when changed), lib/songkey.js (the shared matcher), "On the charts" on artist pages, Billboard 200 peaks in
  Your records, and a Charts page (any week since 1958, played in chart order). Still to do: RPM Canada (a one-time
  scrape of Library and Archives Canada), moving KEXP / stations / Discogs / Pitchfork onto songKey, and the trend
  views (sleepers, afterlife, Canada vs US, lifespan, shelf vs charts, "KEXP played it before it charted").
- Matcher and trends (2026-12-01): public/songkey.js is the one matcher (the NAS loads it through lib/songkey.js, the
  browser as window.CadenceSongKey); Discogs' index, the "in your records" marks, Your records and Pitchfork use it
  (Pitchfork re-keys its saved reviews once). Trends page: sleepers, afterlife, forgotten number ones, "KEXP heard it
  first" (with the DJ), chart lifespans by decade, your shelf vs the Billboard 200; Canada vs US waits for RPM.
  Still on their own matching: KEXP history pages and the station histories (they key at query time for Trends).
- Stability, 2026-12-01 (the app froze for minutes; the NAS log showed Radar): Radar's front page (data-worker.mjs) and
  its scan and source checks (scan-worker.mjs) run on threads of their own; Radar saves only changed rows (writeState);
  Math.max(...bigList) overflows fixed; music requests answer "busy" after 30 s and a watchdog restarts a stuck music
  side; the slowdown log names the running job; Station histories counts on its own thread; stations.db is copied to
  backups/ weekly (2 kept); deploy.sh waits up to 5 minutes for a new version (90 s rolled good updates back).
  Next (the plan agreed with the user): a separate jobs process, one writer per database, a song key column on
  plays, running totals, and a job log file.

## 2026-12-01: background work in its own process (stage 1 of "do 1 and 2")
- `server/jobs.js`, started and watched by music.js (`lib/jobs-link.js`): heartbeat every 5 s, restarted after 90 s of
  silence or a crash. Every scheduler job runs there except `{ api: true }` ones (Downloads, artist warm-up, Radar scans).
- Imports, rebuilds and "run it now" (`archive/run`, `trends/build`, `charts/import`, `kexp-segues/build`,
  `pitchfork/import`, `discogs/sync`, `records/build`) are passed to it, so each database has one writer.
- Small in-memory state the pages show (KEXP backfill progress, CFRC live title) is copied across every second
  (`share()`); Radar's data cache is cleared across with `emit('radar-bust')`.
- Job log: `DATA_DIR/logs/jobs.log` (1 MB, one old copy), shown on the Job log page.
- KEXP's play count is now a running total in `kexp_meta.plays_n` (counted once, then added to as plays are saved).
- `MUSIC_JOBS=inline` puts everything back in one music process.

## 2026-12-01: running totals (stage 2 of "do 1 and 2")
- `kexp_songs` (kexp.db): one row per song, keyed with songkey, built in steps (`kexp-songs` job) and kept current by
  save(). Trends reads it plus only the last two years of plays, instead of grouping every play.
- `st_counts` (stations.db): plays per station kept by a trigger (counted once by `stations-counts` for an existing
  history). The Station histories list reads it directly.
- `st_songs` (stations.db): plays per song per station per month, built by `stations-songs`, kept current by save().
  Trends' station numbers come from it.
- songkey.js has `V`: bump it when the matcher changes and both song summaries are worked out again from the start.
- Segues (2026-12-02, after the user said the KEXP backfill is done): kept in `kexp_seg` / `kexp_seg_occ`. A full
  pass the first time and monthly (picks up show names that arrive late); every night otherwise, only plays older than
  2 days past `seg_upto` are added. A new run is looked up in the history (artist index) and kept once done twice.
  `POST /api/radio/kexp-segues/build?full=1` forces a full pass. A test checks nightly == full.

## 2026-12-02: the House look (lifesuite-hub docs/DESIGN.md)
- User: "add the House look as a new theme and make it the default. Don't rewrite core.css's base styles, and don't
  change or remove any existing theme." `public/plugins/house.js`: the `house` theme (DESIGN.md tokens for light and
  dark, Jost + IBM Plex Mono in vendor/themes/fonts, square corners, hairlines, centred titles and tabs, mono section
  labels, top bar and foot added by its enhance()) and a small plugin that switches to it once (and to dark), only if
  the theme was still the old default. Other themes were checked against screenshots: unchanged.
- The app is called **Stereo** (DESIGN.md, Names): index.html, the manifest, the sign-in page. CRATE DIGGER stays as
  character (under the name in the House theme, the foot, and in sentences inside the app).
- Suggested for DESIGN.md (not invented here): room number for Stereo (shown only once the Hub gives one); the frame
  vs. themes; sidebar navigation for apps with many pages; buttons sentence case vs. the Hub's mono capitals.

## Ideas (user, 2026-12-02)
- **zhao1701/spotify-song-lyric-analysis**: Billboard Year-End Hot 100 1960–2017 (5,566 songs, from Wikipedia's tables)
  with Spotify audio features for 5,396 (tempo, key, mode, energy, danceability, valence, acousticness, loudness,
  length) and lyrics. No licence file in the repo (personal use, credited and linked, like Pitchfork). Spotify closed
  audio features to new apps in Nov 2024, so this frozen copy is worth keeping. Possible: `ch_yearend` in charts.db
  (year-end ranks), song facts on song/artist pages ("118 BPM · A minor", credited to Spotify via the dataset),
  "how the hits changed 1960–2017" in Trends, tempo/key for segue-sequenced playlists. Leave out the lyrics text
  (copyrighted); its word counts are fine. Ignore the repo's credentials.dict.
- **kelvingakuo/fycharts** (Spotify Charts Top 200 / Viral 50): dead since April 2021 (Cloudflare on
  spotifycharts.com; the site is now charts.spotify.com behind a login). Not usable as is.

## 2026-12-02: the lock-up after 0.11 (fixed in 0.12.1)
- Cause: 0.11.1's first KEXP play count ran inside a write lock on the background process's main thread. On the NAS
  (kexp.db 1.2 GB + 970 MB write-ahead log) it took minutes: every KEXP/station write failed "database is locked",
  the watchdog killed the background process after 90 s, and the restart counted again, keeping the disk busy so the
  pages timed out. Also: the station counts held stations.db's lock while grouping; EPIPE crash on restart.
- Fixes: count on the slow reader with no lock (plays up to the highest id; newer ones added in a short write);
  station counts the same way (trigger first, base id, count, short add); `db-tidy` job folds and truncates the
  write-ahead logs every 3 h (journal_size_limit 64 MB in sqlite-tune); artist warm-up moved to the background
  process; ABC responses up to 16 MB.
- Lesson: on this NAS (1.75 GB RAM, slow disk) no COUNT/GROUP BY over a big table inside a write transaction or on a
  process's main thread, ever.
- The user asked about nugs.net: no public API; unofficial downloaders use a paid login (out under the Downloads rule).
  Live Music Archive (archive.org) is the free alternative, already in the backlog.
- **nugs.net with your own login (user, 2026-12-02: "if i have login, i should be able to download from nugs"):**
  backlog. Only what nugs itself lets your account download (shows you bought, offered as downloads on the site),
  fetched with your login and kept on the NAS. Not ripping the subscription streams: that's what the Downloads rule
  leaves out for Deezer and Tidal. Needs a look at how nugs serves account downloads before building.

## 2026-12-02 morning: the NAS stopped answering (0.12.3)
- The user couldn't reach the NAS at all the morning after 0.12.1. Likely: the first full segue pass (2–6 am) pulled
  every repeated run into the background process and sorted in RAM (temp_store=MEMORY everywhere) on a 1.75 GB NAS.
  Not proven (no logs from inside the outage).
- Fixes: segue full pass is pure SQL on a worker with a temp table on disk; temp_store=FILE for every connection;
  container `mem_limit` 900m (MEM_LIMIT in .env) so only Stereo restarts if it runs out; background process heap
  capped at 384 MB (JOBS_MAX_MB).
- **Manual Play (manualplay.com, user, 2026-12-03):** an iPhone/Mac app that turns the RSS feeds of writers and
  magazines you pick into a plain list of the releases they wrote about, playable, with credits; no ranking, no mixes.
  Radar already reads ~40 blog feeds (hard-coded in radar/lib/sources.mjs) but blends them into one ranking. Ideas:
  add your own feed in Radar's Sources; a "Writers" view: per feed, newest first, each release they wrote about with
  a link back to the post and a play button (real, credited, no model text beyond Radar's existing name extraction).

## 2026-12-04: Radio history and Station histories, together
- User (on the box): "history is not working when I select them in the radio stations; is Station histories showing
  the radio stations we choose to save also". A Radio station's page now also shows what Station histories collected
  for it (Radio Paradise, SomaFM channels: radio.js ARCHIVE_ID), and the stations you keep a history of on Radio
  (radio_follow) are listed first in Station histories, as `kept:<id>`, with their plays, top artists and recent plays.
- The NAS's kept-station history: copy its cadence.db (and -wal) into data/ as old-cadence.db; the `radio-import`
  job adds the kept stations and their plays once, then renames the file .imported.

## 2026-12-04: THING's leftovers taken out
- User: "go over the app and strip out anything from THING that is not needed or referenced". Gone: tasks, clients and
  areas, meetings (and meeting screenshots), quick add and its parser, the task editor, reminders (in the app and pushed
  by the NAS), drag and drop, task keyboard shortcuts, the Work/Life switch, demo mode (demo.js), the date picker, the
  dashboard widgets and dock, the in-app AI proxy (/api/ai; Radar's own use of the Anthropic key stays), the watch
  list's TMDB/TheGamesDB lookups (theme pictures stay), and the task bits in themes (Up next player, hearts, coins,
  stamina wheel, Seasons fireworks, Discord's client rail now lists the app's pages). About 3,900 lines of core.js and
  a third of core.css. Kept on purpose: the sync and storage code (it still keeps Work and Life apart so saved data
  doesn't move), themes' own CSS for task rows (dead but part of each theme), now-share (tells THING what's playing).
- Found on the way: the House default never applied because `CadenceThemes.current()` returns the theme, not its id.
- Idea (user, 2026-12-04, about the redesign directions): different layouts per page are good, as long as they share
  common themes so it all hangs together (e.g. record-store crate for Radar, receiver for Radio, sleeve for song and
  artist pages, one shared palette, type and frame).

## 2026-12-04: Radar reads posts with Ollama; no more AI-written lines
- User: "fix, but also point at Ollama, but keep Claude optional". Radar's AI (picking artists, songs, genres, "sounds
  like" pairs and comment mood out of posts and blog headlines) now asks Ollama when OLLAMA_URL is set in Settings →
  Connections (OLLAMA_MODEL, default qwen3:8b; think off; 8k window like Open WebUI, so smaller batches), and Claude
  when there's no Ollama or Ollama fails. The one-line description under each pick and the weekly digest's intro are
  plain facts now (they were written by Claude, against the "real, not synthetic" rule); old picks' lines are replaced
  with the facts kept for them when they're read.
- Ollama for more (user, 2026-12-04, picked 1, 2, 4, 5 of: tidier radio names, song matching, better download picks,
  writers' picks, local shows, searchable podcasts). Tidier radio names: radio.js `radio-names` job (radio_names table,
  once per text, only texts the rules aren't sure about; words not in the text are thrown away; shows/station
  names/ads lose their artist so they aren't counted).
- Song matching, second try: lib/song-match.js (data/matches.db). Charts (song, album, peaks) and Pitchfork (album,
  scores): when songKey misses but the artist is there, the question is put aside and the `song-match` job asks once;
  the answer can only be one of the real titles. `charts-sweep` goes through KEXP's and the stations' songs already
  played (most played first, nightly) so old data gets matched too (user: "should it clean up data we already have?").
- AI use (user, 2026-12-04: "can I see our token usage… locally"): every AI answer's tokens (read and written), time
  and failures are counted per day, job and AI in data/ai-usage.db (radar/lib/ai.mjs); the Background work page has
  an "AI use" section (today, 7 days, 30 days, all; tokens per day; per job). /api/radar/ai-usage.
- Writers page (user picked it 2026-12-04, after Manual Play): plugins/writers.js, #view-writers. Radar now keeps every
  blog post it reads in radar_posts (text, link, what the headline is about) and doesn't read a headline again on the
  next scan (it used to send every headline to the AI on every scan). The `writer-picks` job has the AI read each new
  post once (last 60 days) for every record in it; names not in the post are dropped. The page: posts newest first,
  per writer or all, the writer's own headline linked back, each record with play, artist page, Want to hear.
- Shows from venue pages: Shows → "Where the shows come from" → Venue pages (name + events page address, up to 15).
  The `venue-pages` job (twice a day, and straight away when one is added) fetches each page (safeFetch, public only),
  and the AI lists its shows only when the page has changed (or after a week); acts not on the page and dates not
  written there are dropped (radar/lib/shows.mjs checkEvents). Listed as "From venue pages", linked to the page.
- Ollama found by itself (user, 2026-12-05: "add the Ollama reference for me"; from the box, containers reach it at
  http://host.containers.internal:11434, other devices at http://192.168.4.25:11434). With no OLLAMA_URL, radar/lib/ai.mjs
  tries host.containers.internal first (then host.docker.internal and the usual bridge gateways), every 10 minutes
  until one answers, and picks qwen3:8b if pulled (else the first non-embedding model). OLLAMA_URL=off turns it off.
- AI log (user, 2026-12-05: "log the prompts and the outputs to see if I like it… dig down"): every question, answer
  and what the job kept (ai_log in data/ai-usage.db, last 200 per job, 20,000 characters each). Background work →
  AI use → click a job: its questions newest first, each with what was kept, the raw answer and the question asked.
- Idea (user, 2026-12-05): a globe of which artists are popping off where. A spinning globe (or map) with places lit
  by what's rising there: Radar's sources by city/country (local subreddits, stations' home cities, Bandcamp/Last.fm
  geo charts, KEXP/station plays by station location), each place showing its climbers; tap a place for its list,
  tap an artist for their page. Facts from the data only (counts, ranks), no AI text.
- Queue on Background work (user, 2026-12-05: "what's queued, what's currently working, percentage… like a BitTorrent
  screen. I love information"): sched.progress(name, { done, total, unit, what }) from inside a job (speed and time
  left from the last 15 minutes of reports); the AI's current question in ai_now (data/ai-usage.db). The panel shows
  what the AI is reading this second, then Working now / Waiting their turn / Part-way through / Coming up, with bars,
  counts, speed and time left, refreshed every 2 s while the page is open. Progress reported by: radio-names,
  song-match, writer-picks, venue-pages, charts-sweep, radar-scan (its current step).
- AI corrections page (user, 2026-12-05: "a screen where you look at the corrections to monitor and roll back"):
  plugins/corrections.js, #view-corrections (linked from AI use). Radio names: what the station sent, the rules' split,
  what the AI made of it, plays changed; Undo (back to the rules' split, kind 'undone', never asked again), Fix (your
  own artist and song, by 'you'), Ask again. Song matches: Undo (no match) or Ask again. Filters and search.
- Not music, by rule (user, 2026-12-05: Radar's Canada list showed "Met Radio 1280 AM", "Airtime", "RCHKR
  CZWARTEK.2026"): radio.js notMusic(): the station's own name/call letters/frequency as the artist, the playout
  software's idle text (Airtime, LibreTime…), an all-capitals code with a year. New plays drop the artist straight away;
  the radio-names job went back over every saved play once (rulesV 2), with or without an AI. Kept as by 'rules' in
  radio_names, so they show (and can be undone) on AI corrections; an undone or fixed text isn't touched again.
- Real-artist check before "not music" (user, 2026-12-05: "afraid of obscure stuff getting missed… there could be a
  Mark By artist or something"): lib/known-artist.js looks for the name in KEXP's history, the station histories, then
  MusicBrainz and Deezer (answers kept in matches.db). The rules' not-music calls are now only hints (radio_names.hint)
  until checked; the AI's show/station/ad calls get the same check. Found anywhere: the play stays (kind 'kept', with
  the reason in radio_names.note, shown on AI corrections). The 0.13.13 rule calls were put back and checked again.
- Threshold (user, 2026-12-05: "maybe do a threshold?"): a text is only dropped as not music once it has come round at
  least 5 times on at least 2 different days (RADIO_NOT_MUSIC_PLAYS / RADIO_NOT_MUSIC_DAYS), as well as not being an
  artist anywhere. Until then it keeps its plays and waits (AI corrections → Waiting says how far along it is). The
  AI's "not a song" answers below the threshold wait the same way and aren't asked again.
- (2026-12-05) Segue chains: "make a playlists of matching ones see how long of play list you can make of popular segues". Done in the Segues tab (Chains, Play all, Chain from here). Also "add other station data if possible with a toggle": done (Other stations too, from the station histories and kept stations, worked out weekly). Automated stations (SomaFM and the like) repeat their own order, so their segues say which station did them.
- **Ideas from other apps (user, 2026-12-02):**
  - fsahin/artist-explorer (MIT): a tree of related artists you click through, previewing as you go. Its source
    (Spotify related artists) is closed to new apps, but Stereo already has similar artists (ListenBrainz, radar_alike)
    and KEXP's "played together" to grow the tree from.
  - Chevron7Locked/kima-hub (GPL-3.0): mixes capped at 2 songs per album and 4 per artist; Lidarr for missing albums;
    OpenSubsonic so phone players can play the NAS library; mood from audio models (models' guesses, so only as plumbing
    under the "real, not synthetic" rule); its mood weights are CC BY-NC.
  - staniel359/muffon (AGPL-3.0): search by several tags at once, tag radio, charts by country, lyrics with
    annotations (Genius, already in the backlog). Its Deezer/VK sources are out under the Downloads rule.
- (2026-12-05) User picked 7, 8, 9, 10, 11, 12, 13, 14, 15, 16 and 29 from the numbered backlog. 16 (Year-End) shipped in
  0.13.17. 8: Song pages (plugins/song.js, #view-song, `CadenceSong.open(artist, title)`, any `data-song` +
  `data-song-artist`; parts added with `CadenceSong.add`), opened from KEXP history's song view and artist pages.
  What KEXP DJs have said: kexp-log.js said() (same words once, with how many times; gig/ticket/thank-you notes kept
  apart by a word rule) and the DJ notes tab (kexp_cfts, its own FTS5 index over comments, filled by the
  `kexp-comments` job and kept up to date by triggers).
- 9, 10, 11 (2026-12-05): services/song-info.js (data/songinfo.db). Genius (GENIUS_TOKEN in Connections): description
  and relationships (samples, sampled in, covers, remixes…), kept as si_links for the long way round. MusicBrainz:
  recording credits + the work's writers and Wikidata item (one request a second), kept as si_credits; a person page
  (#view-person) lists every looked-up song they're credited on, KEXP's most played first. Wikipedia only through that
  Wikidata item: the lead and background/writing/recording sections, credited CC BY-SA. The `song-info` job looks up
  KEXP's most played songs, 250 a night (1–6 am). setlist.fm key added to Connections for 13.
- 13, 14 (2026-12-05): services/artist-extra.js. Artist pages: Live (setlist.fm, SETLISTFM_API_KEY: total shows, latest
  eight, how many in Ontario), Live recordings (the Live Music Archive on archive.org, no key), Reviews from
  CritiqueBrainz (artist and album reviews, licence linked). Shows: "Lately in Kingston" from setlist.fm (LIVE_CITY,
  LIVE_STATE, LIVE_COUNTRY to change). Cached in songinfo.db.
- 12 (2026-12-05): The long way round (plugins/longway.js, #view-longway; services/long-way.js). From a song or artist
  to another through KEXP (and optionally station) segues, Genius samples/covers/remixes (si_links) and shared credits
  (si_credits, a person as one step; people on more than 400 songs skipped). Bidirectional breadth-first search; no
  same-artist steps. Opened from a song page too. Gets better as song-info looks up more songs each night.
- 29 (2026-12-05): Your records → On the turntable. Find the record (barcode, cat no, name, or a photo of the barcode:
  public/vendor/zxing, @zxing/library 0.21.3 UMD, Apache 2.0, loaded only when used; works on an iPhone over plain
  http where the live camera and BarcodeDetector don't), pick it, "I played side A" / the whole record. records.js
  spin(): each song logged as a listen (kind 'vinyl', timed back from now by the Discogs track lengths, 3:30 when
  missing) and sent to ListenBrainz/Koito (media_player "Turntable", release_name); kv dgSpins keeps the last 500
  for Recent spins and On the most. Discogs release() now keeps `tl` (position, title, artist, length). The Record
  store tab gets the photo button too when the browser has no live barcode reader. UPC-A and EAN-13 spellings of
  a barcode are tried both ways.
- 15 (2026-12-05): RPM Canada is blocked on data. LAC's RPM database is now chart page scans (PDFs) in Collection
  search, with no per-song entries; github.com/cdrini/rpmd has the 10,534 PDFs and page metadata on archive.org
  (rpm_dataset) but its song-level CSV (phase 2) isn't out. Options put to the user: OCR the PDFs on the box, use
  Wikipedia's yearly RPM number-one lists, or wait for rpmd.
  User picked 1 (read the scans on the box), built in 0.13.25: services/rpm.js. The zip on archive.org
  (rpm_dataset/rpm_charts_pages.zip, 840 MB) is never downloaded whole: its end record and central directory are read
  by byte range, then each Top Singles page (RPM_CHARTS to add others) is fetched by range and inflated. pdftotext,
  or for scans pdftoppm at 300 dpi + tesseract (poppler-utils, tesseract-ocr, tesseract-ocr-data-eng added to the
  Dockerfile). Ollama/Claude (job 'rpm') turns the page text into pos/title/artist rows; a row is kept only if its
  title's and artist's words are in the page text (one miss allowed in three or more words). Under ten rows, or gaps
  over 10%, marks the page 'check' (Charts → Canada (RPM) → pages to check, with the scan and "Read it again").
  Rows go to ch_entries as chart 'rpm' (titles in capitals put in title case); summarize every 100 pages and at the
  end. Shown: Charts (Canada (RPM) chip, each week links to its scan), artist pages, song pages, Trends → Canada vs
  US (trends.js canada(): big in Canada = RPM top 10 and Hot 100 past 40 or absent; big in the US = Hot 100 top 5
  and RPM past 30). Runs 3 pages a step, all day, until through.
- 7 (2026-12-05): pages with layouts of their own, same palette, type and frame. core.js sets `#view[data-page=<id>]`
  so a theme can style one page. Radio gets a receiver dial for every theme (radio.js dial(): FM stations at their
  frequency on 87.5–108, AM on its own scale, online-only ones as presets, the needle on what's playing; tap to play).
  In the House theme (house.js): Radar is a crate (each section filed behind a divider with an inverted tab, picks
  as records with a spine that lights on hover); Radio's dial sits between the frame's rules and station names are
  set in mono; song, person and artist pages are sleeves (the generic page title left to the top bar; a 240px square
  front, the name set like a cover; song pages get liner notes on the left and credits on the right, for every
  theme). Ideas for more: Your records as a shelf of spines, KEXP history as a playlist printout, Shows as a gig poster.
- (2026-12-05) User: "unpause all the jobs and see how it goes, the ones that pause when I use the app". Stepping
  aside while the app is in use is now a setting (data/jobs-settings.json, read by both processes; JOBS_STEP_ASIDE=1/0
  overrides), off by default now that Stereo runs on the box: quiet jobs and KEXP's backfill keep going while you
  browse. Background work → "Pause the quieter jobs while I'm using Stereo" turns the old waiting back on.
  POST /api/radar/jobs/__all {action:'resume'} resumes every paused job in both processes.
- 17, 18 (2026-12-05, user: "do it" to 5 and 6 of the next list): Time machine (plugins/timemachine.js,
  #view-timemachine): a day → that week's Hot 100 (top 20, play all), RPM, Billboard 200 top 10, and KEXP's playlist
  for three hours from any hour, Seattle time (kexp-log.js between(): the day and hour turned into Pacific time with
  daylight time right); a year earlier/later, Surprise me. Early ears (trends.js earlyEars(), in the weekly Trends
  build): for each artist on the Hot 100 or RPM, the KEXP DJs who played them at least a month before they first
  charted, and who was first; a leaderboard of the top 40 DJs (two or more artists) with examples, on Trends → Early ears.
  Artists are joined by artistKey, so two KEXP spellings count once.
- (2026-12-05) Problems page cleanup from the user's screenshots: the iPhone "froze for 53–58 s" reports were Safari
  running the page's timers about once a minute while audio played with the screen locked; gaps over 20 s, or with
  the page unfocused or just hidden (pagehide/blur/freeze), aren't reported now. Slow requests aren't logged twice
  (main and music both logged /api/radar|radio); outside lookups (artist-extra, song-info, favicon, logo) only past
  15 s. Wikidata hometowns: batches of 20, and a timeout or 429/5xx ends the run quietly ({ again: 2 h }).
- (2026-12-05) User asked why Radar's picks were single posts with 0 upvotes and 0 comments: each scan took the top 15
  candidates whatever their score, so a quiet week filled the feed with one-post finds. radar.mjs step 7 now needs a
  sign people care: 2+ mentions, or 2+ communities, or 5+ upvotes (RADAR_MIN_UPVOTES), or 2+ comments
  (RADAR_MIN_COMMENTS). Fewer picks on a quiet week. They also asked about Ollama summaries of the comments: that
  would break the "real, not synthetic" rule; offered quoted excerpts of the post and best comments (credited)
  instead, or labelled Ollama summaries if they choose to relax it. Waiting on their answer.
- (2026-12-05) "What people said" on Radar's picks (user: "summarize but never make up shit"; rule amended in
  CLAUDE.md). Posts now keep their body and poster (fediverse.mjs); each new pick's posts (up to 4, with top replies)
  go to kv said:<pick id> and saidQueue at pick time (kept out of the scan's state). Job radar-said (radar.js): fetch
  Lemmy replies if missing; under 60 characters of actual words → no AI, just the post; else Ollama sums up in 1–2
  sentences (SAID_PROMPT), then honest() (every capitalised name, number and genre must be in the posts) and a
  second AI check (CHECK_PROMPT, {"ok":true}); either fails → no summary, only the quotes. Shown under each pick:
  the summary, "Summary by <AI>, from the post and N replies, checked against them", and "Their words" (credited,
  linked). The reason a summary was dropped is kept (why) and in the AI log.
- (2026-12-05) User: "I need the segues and sets all processed for the whole KEXP dataset". The full pass already went
  through every saved play, but only the top 3,000 pairs and 600 sets were kept for the page, chains and the long way
  round, and old plays added by KEXP's backfill (older than seg_upto) were only picked up by the monthly full pass.
  Now: kexp_seg_sum keeps every pair and set done more than once (built on a worker after each pass); kept() reads
  all of it once per build (warm() ahead of time on the music side); the page pages through everything (Show more,
  limit up to 3,000) and says how far the history goes; a full pass runs whenever the oldest saved play is earlier
  than at the last pass (seg_from); "Go through everything now" on the Segues tab (POST /api/radio/kexp-segues/full,
  meta seg_force, runs the job straight away, ignoring its 2–6 am hours). SEGV 3 forces one full pass after deploy.
- (2026-12-05) Problems page again: radio-names failed on an answer with one broken row ("Expected ',' or '}'…").
  parseJson now keeps every row of a list that reads on its own; and namesStep treats an unreadable answer as no
  answer (those texts keep the rules' reading, Ask again on AI corrections) instead of failing the job. "Script
  error." with no file or stack (an error from a script elsewhere: a Safari extension or content blocker) isn't
  reported any more.
- (2026-12-05) User's AI ideas list (picked 8): one name per venue, radar/lib/venues.mjs. Rules first (ruleName:
  "X, The" → "The X", the city taken off the end, ALL CAPS evened out; venueKey = city + words). Then job
  'venue-names' (radar.js, every 12 h): per city, the names the rules left apart go to Ollama once ("which are the
  same place?"; asked again only when a new name turns up in that city); a group is kept only when its names share
  a real word (not the/hall/bar/club/city names…). Applied on Shows (shows.mjs, before dedupe) and setlist.fm's
  Kingston list. AI corrections → Venues lists each join with Undo (api/radar/venues); undone names are never joined
  again (never list). Other AI ideas offered: DJ-taste summaries, comment sorting, mood/scene tags, better download
  picks, podcast transcripts, "ask your music", linking artists named in DJ comments.
- (2026-12-06) Music server: user is setting up Navidrome on the box (deluan/navidrome, port 4533, library on the
  Synology mounted at /var/mnt/music; Amperfy on the iPhone). Decided not to build our own server or a native app
  (no Mac for Xcode; web apps are weak at background play on iPhone): Stereo works with Navidrome instead.
  services/navidrome.js (Subsonic API, token auth; NAVIDROME_URL/USER/PASSWORD in Connections, fetched directly as
  a service on their own network): the whole song list read every 30 min and matched by song key, merged into
  /api/radar/get/owned (so CadenceGet.file / fileAsync play library songs in full, through /api/radio/nd/stream with
  Range, so the password never reaches the browser); /api/radio/nd/playlist saves a list as a Navidrome playlist
  (Save to Navidrome on chains, Time machine charts and KEXP hours, Charts weeks, the long way round, credits
  pages); a finished download asks Navidrome to rescan. Still to do from that list: favourites both ways, and
  Navidrome plays into the listening history. Also asked for (paused for these): the Insights dashboards
  (monopoly angle: Ticketmaster promoter field, CRTC/FCC station owners, MusicBrainz/Discogs label owners; radio
  sameness, majors vs indies on KEXP, top 1% on KEXP, songs shorter/faster, KEXP's canon that never charted,
  CanCon before/after 1971) and new sources (earshot, Spinitron, WFMU, UK/ARIA charts, Shazam city charts,
  Bandcamp sales feed, Wikipedia page views, Last.fm, YouTube views, AcousticBrainz).
- (2026-12-06) Correction: by "monopolistic" the user meant monetize ("monetize the data service"), not monopoly.
  Talked through what can and can't be sold (most sources are licensed for personal or non-commercial use only).
  Also: the AI use tiles ran together on a phone; they now show short numbers (531K, 1.2M; full on hover) in two
  columns on narrow screens.
- (2026-12-06) Public project idea, user's: a tribute to KEXP ("Heard It First"), from their KEXP history (from 2001),
  as a static site on its own domain (no home app exposed): KEXP heard it first, the DJs (plays, signature songs,
  segues, their own notes quoted), the canon nobody charted, the art of the segue, year by year, on this day, in
  their words; links back to KEXP and a support link; ask KEXP's blessing before going public; no KEXP logo unless
  they agree. Three design directions on a Design canvas (claude.ai/artifact/H3wNx5MWZRgrUZdefnTV7D): A the playlist
  sheet (newsprint, Anton + Plex Mono), B 3 a.m. on the dial (dark, amber needle), C telephone-pole flyers (poster
  colours, tilted cards). Next: the user picks one, then Stereo exports the data and the site is built from it.
  Also from this chat: monetizing ideas (newsletter on the findings, an early-ears tip sheet, Stereo open source,
  station consulting, an open-data dataset).
- (2026-12-06) KEXP tribute, follow-up. The user found the three designs (A/B/C) a bit generic: same template, three
  colour schemes, and placeholders make anything look stock. New directions, built out of the data itself:
  1. **The Wall**: every KEXP play since 2001 as one tile (years across, 24 hours down, ~3M tiles); shows, DJ
     changes and eras visible from afar; zoom to a single play.
  2. **What was on**: type any moment (a birthday, a wedding) and get the songs KEXP actually played that hour, as a
     shareable card. The part most likely to spread.
  3. **The ripple**: a heard-it-first band starts as one dot on KEXP, then other stations, then the charts, animated
     over time (needs the other stations' data).
  4. **The booth notes**: the site is the DJs' typed comments, 25 years of them, searchable, names and dates.
  Suggested: 1 with 2 built in (the Wall as the front page, typing a date zooms to that moment). Build it from the
  real data, not another mock-up.
- (2026-12-06) The user wants Claude to dig through the real data and find things too. The data folder is gigabytes
  (mostly indexes, caches and other stations). Two ways in:
  - **Link a computer** (user's choice): Claude Desktop for Linux is beta, Ubuntu/Debian only, so on Bazzite try it
    in Distrobox (`distrobox create -i ubuntu:24.04`, apt install inside); otherwise copy the `.db` files (with their
    -wal/-shm, or stop the container while copying) to the Windows PC and link that folder. Leave out `.env`, `certs/`.
  - **Export for analysis** (Job log page, not built yet): part 1 KEXP (plays with DJs/shows/times, DJ comments,
    segues, charts incl. RPM, song credits), names stored once and plays as numbers, zipped, about 50-150 MB
    estimated; part 2 the other stations' plays, separately. Never keys, tokens or the user's own listening.
    Show the size before download; split into parts if large.
  The other stations make "heard it first" stronger: "KEXP played it N months before any other station we track".
- (2026-12-08) Year-end lists, user's idea ("all these websites are releasing top 10s for end of year… I would like it
  all", e.g. KCRW's best of 2026, Stereogum's year in review, Arctic Drones' "15 albums you might have missed" series).
  Built: services/yearlists.js (data/yearlists.db) and the Year-end lists page. Each site's index pages are read for
  links to best-of lists with the year, every list read once: headings and list items first, then the data a
  script-built page carries (JSON-LD, Next.js), then the AI, keeping only names that are on the page. Checked against
  KEXP (first play of the artist and of the record or song, deluxe editions count), the other stations, Billboard,
  Radar's first sighting and your music folder / Navidrome. Tabs: Most listed, KEXP had it first, No station played,
  Charted too, Every list (as printed, linked), Sites (add any site's best-of or index page; leave one out).
  Built in: Stereogum, Arctic Drones, KCRW. KCRW's page is built by script; if it carries no data, it falls to the AI
  or shows as "no list found" on Sites, then needs its own reader. Not tried on the real sites from here (the
  workspace can't reach them): check Sites on the box after the first runs. Ideas left: more built-in sites
  (Pitchfork, NPR, The Quietus, Bandcamp Daily, KEXP's own lists, Exclaim! and CBC for Canada), a consensus score that
  weighs rank, and lists from past years.
- (2026-12-08) **No country music**, user's rule ("absolutely no country music or references… I see country charts and
  that makes me sick"), now in CLAUDE.md. lib/no-country.js filters every music page's data (charts, KEXP, stations,
  Radar, year-end lists, trends): items tagged with a country genre, stations and lists named for it, and songs by
  country artists. The 'no-country' job works out the country artists (ABC Country plays where most of the artist's
  plays were there; Radar genres) into data/no-country.json, then deletes ABC Country's history from stations.db (the
  user asked: "remove those country plays and remove all together"); the weekly stations backup keeps it about two
  weeks. ABC Country is no longer collected. Radar always hides country genres. Year-end lists skip country lists
  and month-by-month roundups. The Left out page: add an artist, take one back, add words (e.g. americana).
  Not done: KEXP's own plays of country artists are hidden from pages, not deleted.
- (2026-12-08) Year-end lists: built in now also Pitchfork, NPR Music, The Quietus, Bandcamp Daily, KEXP (DJ and
  listener lists, read from their tables), Exclaim! and CBC Music. Sites you added can be removed.
- (2026-12-09) **CI was red from 2026-12-06 01:10 UTC to 0.13.40** (17 pushes): none reached `stable`, so the box kept
  the 2026-12-06 build (ABC Country still collected, 1,809,862 plays in stations.db; no-country job never ran; no
  yearlists.db; RPM, venues, Navidrome not running). Causes, all in shard 3: CI had no pdftotext/tesseract (rpm.spec;
  now installed in the workflow like the image); specs that set DATA_DIR in the test process left later specs in the
  same worker on a removed folder (storage-tidy now reloads the server modules; venues runs its in-process steps in
  their own process, tests/helpers/venues-steps.mjs); redraw-keep removed its folder while the server was still
  writing (now waits for exit). Check after deploy: ABC Country gone from Station histories, the no-country job in
  the Job log, Year-end lists filling.
- (2026-12-09) Claude dug through copies of the box's databases (made with the sqlite backup API into ~/stereo-copy,
  slimmed without indexes and gzipped to get them across). Data fixes the user asked about ("can we correct some
  data too? or make it more useful"), not built yet:
  1. kexp_shows is missing 1,620,823 plays' shows (of 2,947,346): fetch the missing show ids from KEXP so DJs and
     programs cover the whole history.
  2. Mark show themes and running bits (Best Ambiance's opener, Shake the Shack's, Mint Royale "Show Me", the Friday
     song on The Morning Show, ~50 a year since 2006) so most-played lists aren't led by them.
  3. DJ comments: tell announcements (links, "get your votes in") from notes about the music.
  4. One artist-name match across KEXP, charts and stations ("&"/"and", accents: Björk/Bjork).
  5. 96 duplicate KEXP plays (same time, artist, song); The Current's history stops 2024-01-01 and iHeart's
     2026-11-24 (check those collectors); charts end 2026-09-26.
  DJ comments only exist from 2012.
- (2026-12-09) No-country rule, version 2 (0.13.41): version 1 counted each exact spelling on its own, so guest spots
  and rare spellings on ABC Country left out Mercury Rev ("Mercury Rev feat. Margo Price"), Whitney and Mark Ronson.
  Now every spelling of a name is added up first. A list made by version 1 is worked out again (and replaced; your
  own adds and take-backs stay), from the newest weekly backup if ABC Country was already deleted. Still flagged by
  name: David Holmes (KEXP's is the Belfast DJ, ABC Country's is someone else) and J.J. Cale, The Holmes Brothers:
  take them back on the Left out page if you want them.
- (2026-12-09) KEXP findings for "Heard It First": scripts in scripts/kexp-findings (README there), run on copies.
  Data notes found along the way: 1950-01-01 is a placeholder release date in KEXP's log (55,423 plays); the "Library"
  rotation label mostly stopped being logged in 2020; "(Various Artists)" and "KEXP - Events Calendar" appear as
  artists/songs; "Test Program" as a show. The no-country rule misses artists played everywhere (Johnny Cash, John
  Prine): add them on the Left out page; Pitchfork's genre can't be used for it (one "Folk/Country" genre for both).
  KEXP's own country show, Swingin' Doors, is left out of the findings.
- (2026-12-09) User: the KEXP experiment is "less about the site but more about Stereo and what can we do with all
  that data". The site (export job, the Wall) is on hold. Ideas from the findings (scripts/kexp-findings), for Stereo:
  1. Fill in the missing shows (1,620,823 plays with no show or DJ), so DJ features cover the whole history.
  2. "Heard it first" on artist and song pages: KEXP's lead over the charts (artist, with the 3-year-gap rule) and over
     The Current / ABC (song by song), and the DJ who played it first.
  3. Early ears, live: songs KEXP plays this week that The Current, ABC and the charts haven't had yet.
  4. DJ pages: signature songs, habits (hours, local, requests), their repeat segues, their notes.
  5. On this day: this date in past years, days one artist took over (deaths, birthdays), rituals (Clash Day, the
     Friday song).
  6. Repeat segues as playable pairs (song into its sample, one riddim, wordplay), in chains and to Navidrome.
  7. Cleaner data: show themes and rituals marked, notes vs announcements, one name match across sources, the
     1950-01-01 placeholder treated as no date.
  8. Insights: the station's shape by year and hour (variety, song age, local, requests).
- (2026-12-09) KEXP: the missing shows get a job of their own ('kexp-shows', 0.13.44): 1,620,823 plays (38,636 shows)
  had no program or DJ. The backfill named them 6 at a time as a heavy job and lost the batch on any failed fetch
  ("fetch failed" on 86 of 209 runs). Now 40 a run, 0.4 s apart, newest first, failures put back (3 tries a day),
  progress on the Job log; at that pace about a day for the lot.
- (2026-12-09) DJ pages and On this day (0.13.45, services/kexp-djs.js, worked out weekly into kexp_djs and kexp_days):
  a DJ's page (KEXP history → Top → DJs) now has their hours (Seattle time), habits (local, requests, notes since
  2012, artists per 1,000 plays), signature songs (15+ plays, at least half of the song's known-DJ plays), the
  segues they repeat (playable) and their latest notes about the music, quoted with the date (links, tickets,
  giveaways left out). New tab On this day: every year's plays on a date (Hear that morning opens the Time machine),
  the days one artist took over (5%+ of the day, 20+ plays, 6+ hours), and Biggest days. Country artists and
  Swingin' Doors (NC.isCountryShow) left out. On the real history the build takes about 30 s (87 DJs, 102 days).
  DJ pages fill out as the 'kexp-shows' job names the old shows.
- (2026-12-09) 0.13.47: the shows job shows its progress (user: "can we show progress of that, what it's currently
  searching"): every show on the Job log (count, speed, time left, "Named: Variety Mix with Kevin Cole, Mar 14, 2009"),
  and a progress line at the top of KEXP history while it runs (kept in kexp_meta 'shows_fill', refreshed every 15 s).
  Year-end lists (user's screenshots): page furniture read as picks ("$50 – $25", "Menu 1 – Main Menu", Condé Nast's
  paywall and Bon Appétit boxes on all 9 Pitchfork lists). Now left out when read: on 80%+ of one site's lists, a
  site's own words (menu, sign in, AI can make mistakes, no results, recipes…), or an artist with no letters. Station
  names instead of ids ("89.3 The Current", not "mpr:current").
- (2026-12-09) Cleaner KEXP data (0.13.48): show themes and weekly rituals worked out weekly (kexp_rituals, with the DJ
  pages) and labelled on Top songs ("Friday ritual on The Morning Show", "Best Ambiance's theme"); on the real history
  31, e.g. Mint Royale "Show Me" (Fridays), Flight of the Conchords "Business Time" (Wednesdays, The Midday Show),
  Morphine "Thursday" (Thursdays), FIDLAR "West Coast" (Fridays); talk segments left out. DJ notes search: "Only notes
  about the music" (on by default) hides the ones marked as notices (tickets, giveaways…). Top songs leave out
  Various Artists and KEXP's own items. KEXP's 1950-01-01 placeholder (2017-2019) is no release date: not in Crate
  digging, no "from 1950". Not changed: SK.artistKey treats "M.I.A." and "MIA" as two artists (fixing it changes
  every stored key, so all summaries would be rebuilt): ask the user. Segues were already playable (Segues tab).
- (2026-12-09) Year-end lists: built in also The Discover Tab (Substack), Post-Trash and Too Sweet Reviews (user's
  picks). A start page written "list:…" is read as a list itself as well as the site's index being searched.
- (2026-12-09) The user pointed at github.com/JahsiasWhite/AlbumOfTheYearAPI (an unofficial Python scraper for
  albumoftheyear.org). Not used: it gets past Cloudflare's bot check with the browser's cf_clearance cookie and a faked
  browser, which is getting around the site's protection. Instead Album of the Year's year-end summary page is a
  built-in year-end list, read the ordinary way (its robots.txt allows /list/ pages); if Cloudflare challenges Stereo,
  it stops and the Sites tab says so. Any site behind a bot check gets the same plain note.
- (2026-12-09) From the user's screenshots: Shows and Radar's Close to home leave out events that aren't music (trivia,
  karaoke, pantomimes, comedy, school musicals…; lib/no-country.js notMusic, own words on the Left out page). Dolly
  Parton is always fine (user: "DOLLY IS FINE"). Year-end lists: seasons and months left out (Bandcamp's Spring/Winter
  lists), "You have it" checks records in one pass (was timing out, 503), "Read a few lists now" starts the background
  job instead of making the page wait. Background work: a network blip or a slow Ollama is only a Problem when it
  happens three times in a row; RPM waits half an hour when Ollama is slow; a Discogs token it won't accept (401) is a
  note in the Job log, tried again daily. Wording: "the server", not "the NAS", on Problems and KEXP through the years.
- (2026-12-09) Year-end lists: Album of the Year's combined ranking is no longer counted as one more list (it's made
  from everyone's lists, so it double-counted). It shows beside each pick ("Album of the Year #4") and has its own tab,
  By Album of the Year. Most listed counts publications, each once: a list that comes through an aggregator (an AOTY
  copy of Pitchfork's) is credited to the publication, and the publication's own copy wins when both are read.
  Still open: an "Add a list" box (paste a list or upload a saved page) for sites that block automated reading.
- (2026-12-09) MusicBrainz ids for KEXP (services/kexp-mb.js): KEXP's API gives each play artist_ids, recording_id and
  release_group_id. New plays keep them (kexp_play_ids); 'kexp-ids' pages back through the history for the rest
  (1,000 a request, every 3 s, newest first); 'kexp-mb' looks each artist up on MusicBrainz, most-played first, one a
  1.1 s (kexp_mb_artists: type, where from, life span, genres, member of / members, Wikidata link). Used by: the KEXP
  artist page (who this is, credited and linked; "KEXP has played 2 different artists by this name", each with
  plays and years); takeover days ("The day / the day after X died", MusicBrainz's life span); the no-country rule
  (main MusicBrainz genre plainly country; alt-country, country rock, Americana don't count: the user keeps Neko
  Case, Drive-By Truckers, Wilco). Wikidata: the link is kept from MusicBrainz; birth and death dates come from
  MusicBrainz (CC0), so no second lookup.
- (2026-12-09) Data health (services/health.js, GET /api/radio/health): Background work has a Sources section, each
  source's newest data against how often it usually brings something new (KEXP every 2 h, live stations 12 h, charts
  weekly; quiet = three times that), open when any has gone quiet, with what to check. On the box: the Billboard
  charts (utdata's rwd-billboard-data archive, newest week 2026-09-26) and iHeart (2026-11-24) show as quiet; The
  Current's page collector reported "getaddrinfo EAI_AGAIN www.thecurrent.org" (the box's DNS, now and then).
- (2026-12-09) ListenBrainz: 'kexp-lb' asks ListenBrainz's popularity API (POST /1/popularity/artist, 50 artist ids
  a request, every 2 s, again after 30 days) for the artists looked up on MusicBrainz; kept in kexp_lb (listens,
  listeners); the KEXP artist page shows "N listeners on ListenBrainz" (their users, not everyone), linked.
- (2026-12-09) The Current, why it stopped at 2024-01-01: the 2005-2023 history is a Hugging Face dataset that never
  got 2024+, and the page collector found nothing on thecurrent.org since the site moved to Next.js's app router (no
  __NEXT_DATA__; the plays come in self.__next_f.push([1, "…"]) strings: play_id, played_at with its offset, song
  {title, artist, album, album_mbid}). currentPagePlays reads that now (checked on the real 2026-12-08 page: 359
  plays, 00:00 to 23:55); the pages-back job fills 2024-01-01 to now, 3 days a run. Also seen: "getaddrinfo
  EAI_AGAIN www.thecurrent.org" on the box (DNS, now and then).
- (2026-12-09) Station histories: KCRW (Los Angeles) added, from its own tracklist API (tracklist-api.kcrw.com/Music/
  date/YYYY/MM/DD, with program and host), recent plays every 30 min and the history back to 2008, 4 days a run.
  Looked at and left: WFUV (a recent paged playlist only, no history by date), CFRC (no archive of its own; third
  parties keep 7 days), Earshot (no archive found), WFMU (playlists back to 2002, but one page per show in freeform
  formats: possible later).
- (2026-12-09) UK Official Singles and Albums Charts (services/uk-charts.js, charts 'uk_singles' / 'uk_albums' in
  charts.db): officialcharts.com's weekly pages (any date opens the week holding it; the week from the page title;
  entries split on data-item="item-" because number 1's block is "primis chart-item"; names can hold <wbr>). The
  newest week of each once a week, then one page every 20 s back to 2001, summarised every 100 pages. Checked on the
  real pages (2003, 2012, 2025): all 100 entries. Charts page: UK singles and UK albums tabs.

- 2026-12-09, Your DJ: the weekly DJ build now keeps each DJ's 300 most-played artists and 100 most-played songs.
  When Navidrome is set up, Top → DJs starts with "Closest to your library" (the share of each DJ's plays that are
  artists in your music), and each DJ's page has "You and <DJ>" (artists you share, their most-played songs you don't
  have yet). Worked out on the box when the page opens, from your own Navidrome; nothing leaves the house. Shows
  nothing until the next weekly DJ build (or Job log → run kexp-djs) and nothing if Navidrome isn't set up.

- 2026-12-09, Heard it first and Early ears (services/firsts.js). Artist and song pages in KEXP history now say when
  KEXP first played them (show and DJ) and, for every other station and chart we keep, how much later (or earlier)
  they had it; a chart also gives its peak. A station or chart is only compared when its history here starts before
  KEXP's first play, and the others are counted ("their history here starts after KEXP's first play"). If the
  artist or song was already in KEXP's playlist when the saved history starts (2001), it says so and gives plain
  dates instead of gaps. New to KEXP has "Early ears": songs KEXP played at least twice this week that none of the
  other stations has played and no chart has had. Worked out when the page opens (milliseconds warm).

- 2026-12-09, year-end lists and KSUA (from the user's screenshots of Sites and Outside services):
  - Bandcamp Daily and NPR write a pick as "Artist <br> *Album*" (NPR adds "1." above, and puts songs in quotes), with
    no dash, so nothing was read. The new stacked reader gets them: on the real pages, Bandcamp's 20 best albums and
    20 other notable albums, NPR's 26 albums and 50 songs. Pages that gave no list before are read again once.
  - Bandcamp's year index linked to itself (with and without ?all-nav), shown twice as "no list found": a page's
    links to itself are no longer lists.
  - NPR's start page moved from /sections/music/ to /music/.
  - A year's page that isn't there yet (KEXP's 2026 countdown) says "not posted yet for 2026" instead of HTTP 404.
  - Seasonal lists left out on purpose now say "left out: a season or a month, not the year" (were "no list found").
  - KSUA's Spinitron page is gone (404; Spinitron works for other stations, and KSUA's site links no playlist). The
    stream stays; the playlist and its check are taken out. KCRW (429, too many requests) and CBC (timeout) left
    as they are: they're the sites' answers on the day, and the daily look tries again.

- 2026-12-09, bot checks (user: "this is a personal app and i would go to those sites… emulating my user is not a bad
  idea… reevaluate other options we might have missed because of this stance"). Replaces the stance above (AOTY note):
  a free, public page that answers with a bot check is read through FlareSolverr on the box (lib/browser-fetch.js,
  FLARESOLVERR_URL on the keys page), one page at a time, 4 s apart, only after an ordinary read met the check. Still
  off: paid gates (HTTP 402 / TollBit "pay to license", e.g. Billboard's Canadian Hot 100), pages behind a sign-in,
  and the user's own rule on paid streams (Deezer, Tidal, Monochrome).
  - Album of the Year: its year index (lists.php?y=YEAR) is now a start page, so every publication's list on it is
    read; those count as the publication's own (publication()), only the summary stays the combined ranking.
    Readers' own lists (/user/…) are not followed.
  - To try once FlareSolverr runs: Acclaimed Music (frozen July 2025; all-time and per-year ranks for artists,
    albums, songs, credited and linked) — look at its pages through Stereo first, then decide on an import.
  - Spotify Charts (charts.spotify.com) needs a Spotify sign-in: not part of this; see Spotify below if wanted.

- 2026-12-09, Spotify charts (user: "just do that for me", no CSV downloads): services/spotify-charts.js reads Spotify's
  weekly top 200 for Canada, the US and global from kworb.net's public pages once a day and saves each new week
  (charts 'sp_ca', 'sp_us', 'sp_global'; Charts tabs "Spotify Canada/US/global", credited to kworb.net). Kworb keeps
  only the latest week, so the history starts the week this first runs. Spotify Canada stands in for the Canadian
  Hot 100 (Billboard's is a paid gate). charts.spotify.com itself needs a sign-in: not used.

- 2026-12-09, more charts (user: "yes"): UK Official Independent Albums (since 2001) and Vinyl Albums (since 2015,
  when it starts) through uk-charts.js; Spotify Weekly UK (kworb.net); NACC, college and community radio in the US
  and Canada (services/nacc-chart.js): the free top 30 albums from naccchart.com each week (the full 200 is for paid
  subscribers: not read), "AVALANCHES, THE" turned round, compilations read right; history grows from now. Charts
  tabs: UK indie albums, UK vinyl, College radio, Spotify UK. One UK chart failing no longer holds up the others.
  Sources health line: each chart credited to where it's read from (was "rwd-billboard-data" for every chart).
  Looked at and left: Earshot (page still shows 2021), Spotify Viral 50 (kworb dropped it), Billboard Alternative /
  Adult Alternative (paid gate), Apple Music worldwide (mostly the same as Spotify global).

- 2026-12-09, sidebar and notifications (user: "the notifications, looks like shit tbh"; "go for it"):
  - Sidebar in sections (CADENCE_APP.sections in index.html): Listen, KEXP, Explore, Yours, Behind the scenes (folded
    at first). Each heading folds, remembered on the device; the open page's section stays open. Every entry has a named
    Lucide icon (CADENCE_APP.icons); a site's logo sits over it and the icon shows if the logo doesn't load (KEXP and
    Said the Gramophone entries were blank). A view not listed goes to Explore (music) or Behind the scenes.
  - Footer: "Synced to NAS · 9 ms" on one line; Keys, Theme, Plugins, Settings labelled underneath.
  - The sidebar notice card stays inside the sidebar (it used to grow past the edge into the page) and fades plainly
    from one notice to the next (was blur and zoom). Notices arriving together show as one: "3 new" with where from.
  - Notification centre: a solid panel (was see-through and blurred), each notice with its source's icon (no bell
    emoji), the same notice again grouped ("and 2 times before"), new ones in bold instead of orange dots, real times
    ("9:05 PM", "Tue", "Dec 2"). A notice from no known plugin is credited to Stereo (was "external").

- 2026-12-09, artist page (user: "its only showing kexp plays and not other stations, is that intentional?" — it
  wasn't): "On other stations" — every station history (stations.db's song summary, matched by artist key across
  spellings) and the stations you keep from Radio (cadence.db radio_plays, new index on artist), plays, first to last
  month, and their songs the stations play most (services/artist-stations.js, /api/radio/archive/artist). The chart
  block on artist pages now lists every chart Stereo keeps (UK singles/albums/indie/vinyl, Spotify, NACC), not only
  Billboard and RPM. User next: "we really need to check that we are marrying the data where possible and where it
  makes sense in good and amazing and interesting ways" — an audit of every source against every page.

- 2026-12-09, Background work laid out again (user: "a mess and hard to read and long ass scrolling and its lacking
  information and size it takes"). The page was 11,880 px tall (55+ job cards, the queue, AI use, sources and outside
  services stacked). Now: one line at the top (what's working, what's next, what's paused), Pause all / Refresh, a
  line when a source has gone quiet or a job didn't finish; tabs Jobs · Now and next · Sources · Storage · AI use ·
  Outside services (remembered). Jobs: grouped by job name (KEXP, Station histories, Charts, Lists and writing, Radar
  and artists, Your records, Downloads, Upkeep; nothing falls to Other), each group with its job count, what it's
  working on and the size of the files it fills; one line per job (name, status with %, last run and what it did) that
  opens for how often (and the pace), what it waits for, runs since start, progress and speed, recent runs, Run now
  and Pause; filters All / Working now / Didn't finish / Paused and a search. Storage: every file and folder in the
  data folder with what it holds and its size (a database and its -wal counted together). ~2,800 px on a test copy.

- 2026-12-09, marrying the data (user: "check that we are marrying the data where possible and where it makes sense in
  good and amazing and interesting ways"; then "all of them" to the audit's list). services/facts.js (/api/radio/facts/
  song and /artist): one song (and the album KEXP's plays name for it) or one artist across the other stations, every
  chart, the year-end lists, Pitchfork and your Navidrome library. Song page new parts: Heard it first, On other stations,
  On the charts (UK/Spotify/NACC, song and album), On year-end lists, Pitchfork on the album, In your music. Artist page:
  Heard it first, On year-end lists, Written about (Writers' posts, store.writersFor), your library. Heard it first and
  the station lookups read the plays until the station song summary is built (they showed nothing before).
- 2026-12-10, marrying the data, batch 2: Your records — each record's details list every album chart (UK albums,
  indie, vinyl, NACC as well as the Billboard 200), the year-end lists it made, and how often KEXP and the other
  stations played songs from it (/api/radio/facts/album; st_plays names the album). Charts page — each song row says
  how long before it charted KEXP had it, and whether it's in your library. Year-end lists — every chart a pick made
  and Pitchfork's score; "Charted too" counts every chart Stereo keeps. Music Radar — three sources read from Stereo's
  own data: College radio (NACC's top 30, an early source), Station histories (artists the stations started playing
  this week, 3+ plays), Year-end lists (records on 2+ publications' lists this year, weight 1.5, not early).
- 2026-12-10, batch 3. Year-end lists, new tabs: "Who called it" — for each record on 2+ lists, who played or charted
  that exact record first among KEXP's DJs (each pick now carries the DJ of KEXP's first play), each station (song, or
  a song from the album: st_plays names the album) and each chart (college radio included), by how long before the
  next, and a tally of who was first most often; "You and the critics" — how many of the 100 most-listed records you
  have (Navidrome or your Discogs shelf), yours on the lists, everyone loved and not yours yet. Artist page: "Their
  journey" (replaces Heard it first there): every first in date order — formed or born (MusicBrainz), Radar first
  spotted them, first Writers post, KEXP's first play and DJ, each station's first play, each chart entered and peak,
  the year-end lists by year; a station or chart whose history here starts after KEXP's first play is marked.
- 2026-12-10, batch 4. Your records, new tab "Worth hunting" (records.hunting, /api/radar/records/hunting): records
  not on your shelf that this year's year-end lists (2+ publications), the UK Official Vinyl Albums Chart (last 8
  weeks) and KEXP (8+ plays in 90 days) agree on; more of them agreeing ranks higher; each with its reasons and the
  Discogs price when it's on your wantlist. Radar's Close to home: Canadian artists KEXP played in the last 60 days
  (MusicBrainz country/area/begin area; Kingston ones in the Kingston column), and college radio (NACC's latest top 30)
  added as a reason for the ones known to be from here. !earshot's chart page has been stale since 2021.
- 2026-12-10, FlareSolverr tab (user: "where can i see flaresolver working, there should be details of that log and what
  its doing, almost dedicated tab, more details better"): Background work → FlareSolverr. Whether it's set up and
  answering (version, how fast, the browser it uses), "Try it now" (opens Album of the Year's front page through it),
  the last day in a line (pages, got through, checks solved, average time), by site (for which part of Stereo, how
  many got through, last), and every page newest first (when, page, why, what FlareSolverr said, HTTP status, size,
  where it ended up, time, or the error). lib/browser-fetch.js writes DATA_DIR/logs/flaresolverr.jsonl (any process),
  including pages left alone while it isn't set up. Next: the artist page made over ("love all the details and data,
  need a better way to present").
- 2026-12-10, artist page made over (user: "artist page need a design make over, love all the details and data, need a
  better way to present"). Header: photo, name, facts, genres from MusicBrainz/TheAudioDB only (the blogs' tags gave
  "reviews / tracks" and a remixer's name), the actions, and every link once (MusicBrainz, TheAudioDB, KEXP DJs' and
  the blogs' links deduplicated; Bandcamp was listed twice). A row of figures (KEXP plays, plays on other stations,
  best chart peak, year-end lists, posts about them, songs in your library), each opening its tab. Tabs: Overview
  (their journey; About, Lately, Sounds like, Fans also like, MusicBrainz vs TheAudioDB; for an artist with little
  data, the KEXP summary and "no blog… yet"), Radio (KEXP and the other stations side by side), Charts and lists
  (every chart Stereo keeps, Pitchfork, year-end lists, Said the Gramophone, Radar's chart sources only when there's
  something), Writing (Written about, Where they're showing up, reviews), Releases (Cover Flow laid out properly again,
  your records), Live. A different artist opens on Overview. Journey dates fixed: a play or post shows in your own time
  zone, a chart week or list year as written (they showed a day early in Toronto).

- 2026-12-10 (user): the "2025 Top Albums Mega List" Google Sheet (1kNeK3w0…) is now read weekly (job yl-megalist): one list per publication
  column per year tab (2023–2025 so far), credited to the sheet, counted per publication; a publication whose own list we read wins.
  Same ask, done too: the Reddit "Album List of Lists" all-time sheet (u/PMc1579), read monthly (job yl-canon) into the canon table: an "All time"
  tab on Year-end lists (by number of lists, then rank; by decade; what you have), plus each album's lists on artist, record and song pages.
  Rolling Stone left out: its pages answer 402 through TollBit (the paid-gate rule); its 500 Greatest Albums is in the sheet anyway.
- 2026-12-10 (user): asked about Dave's Music Database (davesmusicdatabase.blogspot.com): one person's rankings (top songs by year 1890–2025,
  #1 pop songs, top 100 albums of each century) on blog pages, no data files, methodology not stated.
- Tag and cover art for what Stereo downloads (user, 2026-12-10). Stereo already knows what it fetched (artist, title,
  album), so when a file lands it can write those tags and the album's cover from the Cover Art Archive into the file
  (ffmpeg, which is already in the image; no npm packages), credited like everything else. The exact, no-guessing
  version only; beets on the TV box stays as the safety net for the rest of the library (quiet mode, tags and art
  only, never moves files, because Stereo keeps track of where each file is).
- A fuller Downloads page (user, 2026-12-10: "a download tab in Stereo to show current downloads, source, quality, all
  that good stuff"). The page already lists the queue with status, source, quality label, file, Play, Better copy and
  Try again. Wanted on top: live progress for what's downloading now (percent, speed, size, which Soulseek user or
  YouTube link it's coming from), the format and bitrate of the finished file (FLAC 16/44.1, MP3 320, AAC 256), and
  every source it tried in order with why each one didn't work (for example "Soulseek: the user had banned us"), so a
  YouTube copy shows why it isn't FLAC. Calm UI: no red, no counts.
- 2026-12-10 (user: "the fuller Downloads page"; chose live progress of the four parts offered): each job now keeps
  `steps` (what was tried, with counts from the sources: people who answered on Soulseek, yt-dlp results, Usenet
  releases, and why each one didn't work) and an in-memory `progress` (slskd's bytes, speed and queue place; SABnzbd's or
  NZBGet's queue, unpacking; yt-dlp's --progress-template lines). The page shows a bar and "What happened" (kept open
  across redraws). No time-left figure (calm UI). Not done, offered too: "What you've got" summary, Get in bulk from a
  list, Pick the copy yourself.
- 2026-12-10 (user: "rock it", on five ideas: same buttons everywhere, a front door, fewer rooms, close the loop,
  a lean-back crate mode). 1, same buttons: public/plugins/rows.js gives window.CadenceRow(artist, title, kind, from):
  Play, Want to hear, Get (digital), Want on vinyl (records, Discogs wantlist; the vinyl pressing most people own, from
  the master's versions) and Facts (one drawer from services/facts.js). On year-end lists, All time, Worth hunting,
  the wantlist, Pitchfork, the charts, Trends and Time machine. Digital and vinyl are separate wishes: having one never
  ticks off the other.
  2, the front door: Today (view-home, now the home and the first phone tab), services/today.js + /api/radio/today:
  Radar's records heard from 2+ places and the climbers, wantlist records under your top price, what KEXP played in
  the last day that you have (Navidrome, Downloads, Discogs shelf), out this week, and this week 5/10/15… years ago
  (the Billboard 200, Hot 100 and UK albums #1s when Stereo has that week, KEXP's most played song with 3+ plays).
  3, fewer rooms: the sidebar is Listen (Today, Radio, Friday mix, Podcasts), Discover, Lists and charts, Your music
  (Want to hear, Downloads, Your records, Your year) and Behind the scenes; a page not listed goes under Discover.
  4, close the loop: Navidrome's song list carries each song's playCount, played and starred; navidrome.js keeps them
  per record (albumPlays) and per artist (artistPlays). The hourly 'nd-plays' job saves artist plays in the Radar store
  (kv libraryPlays) and For you weighs them (1 + log2(1 + plays), at most 6; a star counts 1–2) with the plays as the
  reason. Year-end lists (You have it · played N times; You and the critics: how many of the most-listed you've played,
  yours sorted by plays) and All time show your plays.
  5, crate mode: public/plugins/crate.js, view-crate in Listen and window.CadenceCrate.open(items, { title, start }):
  one record full screen (cover from the item or the Cover Art Archive through POST /api/radar/art, the facts in short
  lines, the shared buttons), arrow keys / swipe / buttons, Enter plays, Escape closes; under the facts drawer (z 28).
  Crates: New on Radar, Worth hunting, this year's most listed, the all-time lists, your shelf (shuffled), Want to hear;
  "Flip through" on Today's Radar card, Worth hunting, the year-end Most listed tab and All time.
- 2026-12-10 (user: "where the album of the year jobs and how can i kick that off and view progress"): the Year-end
  lists page now has "Gathering the lists" at the top: year-lists, yl-megalist and yl-canon with what each is doing
  (sched.progress), last run and note, next run, and Run now; open while one works, checked every 4 s.
- 2026-12-10 (user, screenshots of Today and Problems: "this could be presented better"): Today with covers (Cover Art
  Archive through /api/radar/art), New on Radar as a shelf, the shorter lists side by side, this week in years past as a
  card per year; the shared buttons show on hover or focus (always on touch). Problems groups repeats (count, first and
  latest, the range of seconds). A locked database in a job (another job writing the same file longer than the 5 s
  wait) is now a quiet two-minute wait, logged only after ten in a row. station-segues drops last time's _new_n index
  (index names survive a table rename). Background work's memory limit is 2 GB by default (JOBS_MAX_MB; 384 MB was for
  the Synology; user: "i have a lot"), and every database cache and mmap is ×4 (SQLITE_MEM_X, 1 = the old sizes), and a held-up note now says which jobs finished in that stretch and the heap in use of its limit.
  Still open: NACC "no chart found on the page" (naccchart.com may have changed; not reachable from the agent).
- 2026-12-10 (user: Stereogum's "The 10 Best Jazz Albums Of 2026", shown on Writers with one record): the year-end reader
  now takes a place number on its own line before each heading (numberedHeadings; Stereogum's marker span, then the cover,
  then "Artist - Album (Label)"), so genre lists come in ranked. Writers shows a post that is a read year-end list as
  the whole list in its order (matched by address), linked to Year-end lists, instead of the AI's picks from the words.
- 2026-12-10 (user: beets "the download page has details of what it got and you can match manually ... a beets tab to
  show all the jobs"; chose beets-flask, "lets rock it"): services/beets.js. Downloads saves each finished record (songs
  when "Send songs to beets too" is on) into its own folder in BEETS_INBOX (inside the music folder, with .ndignore);
  beets-flask (metasauce/beets-flask, autotag auto, copy: yes for undo) files it; the 'beets-watch' job (2 min) reads
  beets' library.db (BEETS_DB, read-only) for the record's new files and its match (release, year, label, MusicBrainz,
  format, cover), moves Stereo's file list and provenance to them, and rescans Navidrome. The inbox copy of a filed
  record is cleared after BEETS_KEEP_DAYS (7). Beets page (Your music): waiting in the inbox, your downloads in beets,
  filed lately, Pick a match → beets-flask (BEETS_URL). Box setup in docs/BEETS.md.
  On the box (2026-12-10): beets-flask needs user 0:0 under keep-id; its settings want plugins as a list; its beets
  (2.14) keeps paths relative to the music folder and drops columns between versions, so beets.js reads relative
  paths and asks only for columns the library has.
- 2026-12-10 (user idea, asked "audio muse can be used in stereo?"): AudioMuse-AI (github NeptuneHub/AudioMuse-AI,
  sonic analysis of the library through Navidrome; Flask + worker + PostgreSQL, web on :8000, CPU on the box since the
  GPU images are Nvidia-only and the RX 580 is AMD; API documented only at /apidocs/ on a running copy). Possible in
  Stereo: "Sounds like" (nearest songs you own, by sound) on song pages and in crate mode; a station play's nearest
  songs you own; a sonic path between two songs as a mix; search by sound; seeding the Friday mix and For you. Shown as
  your own songs, labelled "matched by sound" (no model text). Not started: needs AudioMuse running on the box first.
- 2026-12-10 (user, Problems screenshots): the freezes (8 to 20 s) were not memory (22 of 2,096 MB): every one had
  db-tidy's TRUNCATE checkpoint finishing in it (it holds the write lock while waiting for readers; main-thread writes
  then wait up to 5 s each, synchronously). db-tidy now checkpoints PASSIVE first, waits at most 250 ms for the
  TRUNCATE (sql-job busyMs), and first runs 30 min after a start; no-country first runs at 45 min and breathes between
  its reads. Not logged as slow any more: audio files (/get/file) and KEXP's API pages for the backfill (only over 20 s,
  named for what it is). HTTP 502/503/504 and timeouts from outside sites: a quiet retry in 5 minutes, a failure only
  after five in a row. The year-end pages retry the owned check once on a 503 (the music side starting up).
- 2026-12-10 (user: "the top part could be cooler using the images in a creative way"): artist pages with TheAudioDB
  fanart get a hero: the fanart across the top (slow drift, off with reduced motion), the band's logo over it (the h2
  kept for screen readers, shown if the logo fails), the cut-out standing on the right, and --ap-tint from the photo's
  livelier pixels on the gradient, the stat tiles and the tab underline. Without fanart: banner and photo as before.
  Links: Bandcamp only as its button; one of each kind (a second website by its address).
  Hero, second pass (user: "an animation on the background that looks awkward ... looks kinda thrown together like a bad
  photoshop"; The Shins and Westside Cowboy looked right): no movement; the photo in its own colours, a touch darker,
  shaded on the left for the logo and words, a soft-light breath of --ap-tint; the cut-out only when its top and sides
  are mostly see-through (cutOk; Big Thief's is a whole photo and is left out), inside the frame, fading out at the
  bottom; stronger shadow behind the logo.
- 2026-12-10 (user: "a weird refresh happening on pages"): Today redrew every 15 s while any cover was missing (now: asked
  again up to 4 times without redrawing, redrawn only when a cover arrives); the year-end "Gathering the lists" panel
  redrew every 4 s while a job worked (now every 6 s, and only when the jobs' state, progress or last run changed).
  Hero, third pass (checked against Big Thief's real TheAudioDB pictures in the browser pane): their "cut-out" keeps a
  grey slab of floor and wall to its right edge, so cutOk now wants the top and each side (down to its last quarter)
  each over 90% see-through; with a real cut-out the photo behind is blurred to a backdrop (.has-cut). A dark logo
  (average brightness of its visible pixels under 0.45) gets a soft light halo.
- (2026-12-10) Artist search (user: "when I search artist there should be results or suggested in the input box so I
  get the choice because right now even if I miss spell the artist it goes to that page"): Enter or Look up opens an
  artist only when a suggestion matches the name exactly (any case, "the" and accents aside). Otherwise the box says
  "No artist by exactly that name. Did you mean…" with the closest names, and "Look up “…” anyway" at the bottom.
  Suggestions now include close spellings of names Stereo knows (KEXP, Radar, your music library: lib/close-names.js,
  shared letter pairs), marked "close spelling"; on Enter MusicBrainz is asked too (its search forgives spelling).
  ⌘K uses the same search, so close spellings show there as well. Note: today.spec's date check can fail when a run
  crosses midnight UTC.
- (2026-12-10) ⌘K (user: "I want that K menu to search artists whenever I type"): just start typing on any page (no
  box focused, not in crate mode) and ⌘K opens with that letter. Artists and songs come first unless a page or
  command starts with what you typed; up to 6 artists, close spellings marked; the last answers stay up while the
  next load, with "Looking for artists and songs…" until the first arrive; asked 120 ms after a key (was 180).
  Also fixed: Today showed tomorrow's date after 7 p.m. (the server's day was UTC); it's the day at home now
  (HOME_TZ, America/Toronto by default).
- (2026-12-10) Quick wins, user said yes to all three:
  - ⌘K opened with nothing typed shows the artists you looked at lately first (api.search.recent, in PLUGINS.md).
  - The artist page for a name Stereo knows nothing about (an old link, a typo) says "Stereo doesn't know anyone
    called “…”. Did you mean …?" with the close spellings, at the top.
  - Year-end lists → Sites → Add a list yourself: paste a list (one pick per line, or the artist and the record on
    alternate lines) or choose a page saved from a site that blocks Stereo; credited to the publication you name (a
    site "added by you", removable), read like any list (AI last, checked against what you gave), counted once;
    bringing the same list again replaces it.
