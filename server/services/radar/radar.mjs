#!/usr/bin/env node
/**
 * Music Radar — one run: collect → AI/rule extraction → trends → score → enrich → feed + alerts.
 * Run every few hours (cron / Task Scheduler). See README.md.
 *
 *   node radar.mjs [--top 15] [--playlist]
 */
import { COMMENT_POSTS, WINDOW_HOURS, TOO_BIG, ALERT_MIN_SCORE, now, DAY } from "./lib/config.mjs";
import { loadState, saveState, appendJsonl, readJsonl, getKv, setKv } from "./lib/store.mjs";
import { fetchLemmy, fetchMastodon, fetchLemmyComments, DEFAULT_COMMUNITIES, DEFAULT_TAGS } from "./lib/fediverse.mjs";
import { extractAll, norm } from "./lib/extract.mjs";
import { hotness, buildCandidates, albumBoard } from "./lib/score.mjs";
import { subWeights } from "./lib/trends.mjs";
import { tasteModel } from "./lib/taste.mjs";
import { sizeCandidates, sizeFactor, scaled, sizeText } from "./lib/enrich.mjs";
import { hasAI, aiName } from "./lib/ai.mjs";
import { notify } from "./lib/notify.mjs";
import { writeRss } from "./lib/rss.mjs";
import { updatePlaylist } from "./lib/spotify.mjs";

function defaultBlurb(c) {
  const bits = [`${c.mentions} mention${c.mentions > 1 ? "s" : ""} across ${c.subs.join(", ")}`];
  if (!c.commentOnly) bits.push(`${c.upvotes.toLocaleString()} upvotes, ${c.comments.toLocaleString()} comments`);
  else bits.push("recommended by commenters");
  if (c.genres.length) bits.push(c.genres.slice(0, 2).join(" / "));
  if (c.fresh) bits.push("brand-new release");
  if (c.listeners != null) bits.push(sizeText({ n: c.listeners, from: c.listenersFrom }));
  if (c.sentiment > 0.3) bits.push("comments love it");
  return bits.join(" · ");
}


export async function run({ top = 15, demoPosts = null, playlist = false, quiet = false } = {}) {
  const log = quiet ? () => {} : console.log;
  const t = now();
  const state = loadState();

  // 1. collect
  // community posts: Lemmy communities and Mastodon hashtags (Reddit was removed 2026-11-16 at the user's request)
  const fedi = getKv("fediCfg", {}) || {};
  let posts = demoPosts;
  if (!posts) {
    posts = [];
    const comms = fedi.communities || DEFAULT_COMMUNITIES, tags = fedi.tags || DEFAULT_TAGS;
    if (comms.length) { log(`Fetching ${comms.length} Lemmy communities…`); posts.push(...await fetchLemmy(comms, log)); }
    if (tags.length) { log(`Fetching ${tags.length} Mastodon hashtags…`); posts.push(...await fetchMastodon(tags, log)); }
  }
  const windowPosts = posts.filter((p) => t - p.created < WINDOW_HOURS * 3600 && p.created <= t);
  const fresh = windowPosts.filter((p) => !state.extractCache[p.id]);
  if (!demoPosts) {
    const hot = [...fresh].sort((a, b) => hotness(b, t) - hotness(a, t)).slice(0, COMMENT_POSTS);
    log(`Reading comments on ${hot.length} posts…`);
    for (const p of hot) { try { p.commentTexts = await fetchLemmyComments(p); } catch {} }
  }

  // 2. extract (Claude reads titles + comments if ANTHROPIC_API_KEY is set)
  log(`Extracting music data from ${fresh.length} new posts${hasAI() ? " with " + aiName() : ""}…`);
  const ext = await extractAll(fresh);

  // 3. fold new posts into long-running trend data (each post counted once)
  const genreCounts = {}, termCounts = {};
  for (const p of fresh) {
    const e = ext[p.id];
    state.extractCache[p.id] = { ...e, ts: t };
    if (state.seenPosts[p.id]) continue;
    state.seenPosts[p.id] = t;
    for (const s of e.subMentions || []) state.subMentions[s] = (state.subMentions[s] || 0) + 1;
    if (!e.music) continue;
    for (const g of e.genres || []) genreCounts[g] = (genreCounts[g] || 0) + 1;
    for (const term of e.terms || []) termCounts[term] = (termCounts[term] || 0) + 1;
    for (const name of [e.artist, ...(e.mentioned || [])].filter(Boolean)) {
      const key = norm(name);
      if (!key) continue;
      const a = (state.artists[key] ||= { name, firstSeen: {}, genres: {} });
      if (!a.firstSeen[p.sub] || p.created < a.firstSeen[p.sub]) a.firstSeen[p.sub] = p.created;
      if (name === e.artist) for (const g of e.genres || []) a.genres[g] = (a.genres[g] || 0) + 1;
    }
    for (const [x, y] of e.soundsLike || []) {
      const [a, b] = [norm(x), norm(y)].sort();
      if (!a || !b || a === b) continue;
      const k = `${a}|||${b}`;
      const edge = (state.edges[k] ||= { a, b, aName: a === norm(x) ? x : y, bName: b === norm(y) ? y : x, n: 0 });
      edge.n++; edge.ts = t;
    }
  }
  appendJsonl("genres", Object.entries(genreCounts).map(([genre, n]) => ({ ts: t, genre, n })));
  appendJsonl("terms", Object.entries(termCounts).map(([term, n]) => ({ ts: t, term, n })));

  // 4. score
  const taste = tasteModel(state);
  let cands = buildCandidates(windowPosts, { now: t, subWeights: subWeights(state.artists), taste, ext: state.extractCache });

  // 5. how big are they really? (ListenBrainz, or Last.fm while its key works) — otherwise the hand-made list
  await sizeCandidates(state, cands.slice(0, 40));
  for (const c of cands.slice(0, 40)) c.score *= sizeFactor(scaled(c.listeners == null ? null : { n: c.listeners, from: c.listenersFrom }));
  cands = cands.filter((c) => c.score > 0 && (c.listeners != null || !TOO_BIG.has(c.key)));
  cands.sort((a, b) => b.score - a.score);
  const albums = albumBoard(cands);

  // 6. snapshot for charts (read the previous run first, for spike alerts)
  const prev = new Map();
  for (const s of readJsonl("snapshots", t - 3 * DAY)) if (s.ts < t && s.kind !== "album") prev.set(s.key, Math.max(prev.get(s.key) || 0, s.score));
  appendJsonl("snapshots", [
    ...cands.slice(0, 200).map((c) => ({ ts: t, kind: "artist", key: c.key, artist: c.artist, score: +c.score.toFixed(2),
      mentions: c.mentions, subs: c.subs, upvotes: c.upvotes, genres: c.genres, listeners: c.listeners ?? null, listenersFrom: c.listenersFrom ?? null })),
    ...albums.slice(0, 50).map((a) => ({ ts: t, kind: "album", key: a.key, artist: a.artist, album: a.album, type: a.type,
      score: +a.score.toFixed(2), subs: a.subs, link: a.link, thread: a.thread })),
  ]);

  // 7. pick what goes in the feed (new songs/albums only; comment-only finds need 2+ mentions)
  const featured = new Set(state.picks.map((p) => `${p.key}::${(p.song || "").toLowerCase()}`));
  const recentArtists = new Set(state.picks.filter((p) => t - p.ts < 3 * DAY).map((p) => p.key));
  // (2026-12-05, user: "why only a single post then!") a quiet week used to fill the feed with one post nobody had
  // reacted to. Now a pick needs some sign people care: two or more mentions, or posts in two or more communities, or
  // a post that got upvotes (RADAR_MIN_UPVOTES, 5) or comments (RADAR_MIN_COMMENTS, 2). Fewer picks, better ones.
  const MIN_UP = Number(process.env.RADAR_MIN_UPVOTES ?? 5), MIN_COM = Number(process.env.RADAR_MIN_COMMENTS ?? 2);
  const heard = (c) => c.mentions >= 2 || (c.subs || []).length >= 2 || (c.upvotes || 0) >= MIN_UP || (c.comments || 0) >= MIN_COM;
  const picks = cands.filter((c) => {
    if (recentArtists.has(c.key)) return false;
    if (!heard(c)) return false;
    if (c.commentOnly) return c.mentions >= 2 && !featured.has(`${c.key}::`);
    return !featured.has(`${c.key}::${(c.song || "").toLowerCase()}`);
  }).slice(0, top);
  for (const c of picks) {
    state.picks.push({ id: `${c.key.replace(/\s+/g, "-")}-${Math.round(t).toString(36)}`, key: c.key, artist: c.artist,
      song: c.song, type: c.type, score: +c.score.toFixed(2), link: c.link, thread: c.thread, genres: c.genres, subs: c.subs,
      listeners: c.listeners ?? null, listenersFrom: c.listenersFrom ?? null, blurb: defaultBlurb(c), ts: t,
      mentions: c.mentions, upvotes: c.upvotes, comments: c.comments });
    // the posts behind the pick, for "What people said" (radar.js radar-said), kept on their own so the scan's state stays small
    try {
      const id = state.picks[state.picks.length - 1].id;
      setKv("said:" + id, { pending: true, artist: c.artist, song: c.song || null, sources: (c.sources || []).slice(0, 4).map((x) => ({ ...x, body: x.body ? x.body.slice(0, 800) : null, commentTexts: (x.commentTexts || []).slice(0, 6) })) });
      setKv("saidQueue", [...(getKv("saidQueue", []) || []), id].slice(-200));
    } catch {}
    log(`  ${c.score.toFixed(1).padStart(7)}  ${c.type !== "track" ? "[album] " : ""}${c.artist} — ${c.song ?? "(recommended in comments)"}  [${c.subs.join(", ")}]`);
  }

  // 8. phone alert when something suddenly spikes across communities
  for (const c of cands.slice(0, 30)) {
    const before = prev.get(c.key) || 0;
    const spiking = c.subs.length >= 2 && c.score >= ALERT_MIN_SCORE && c.score >= 2 * before;
    if (spiking && !(t - (state.alerts[c.key] || 0) < 7 * DAY)) {
      state.alerts[c.key] = t;
      await notify({ title: `${c.artist} is getting a lot of attention`, url: c.link,
        message: `${c.song ? c.song + " · " : ""}${c.mentions} mentions across ${c.subs.join(", ")} (score ${c.score.toFixed(0)}${before ? `, was ${before.toFixed(0)}` : ""})` });
      log(`  alert: ${c.artist}`);
    }
  }

  saveState(state);
  const out = writeRss(state);
  if (playlist) { try { const r = await updatePlaylist(state); if (r) log(`Spotify playlist updated: ${r.count} tracks`); } catch (e) { log(`  ! Spotify: ${e.message}`); } }
  log(`Wrote ${picks.length} new picks → ${out}  (dashboard: CRATE DIGGER → Life → Music Radar)`);
  return { picks, cands, albums };
}
