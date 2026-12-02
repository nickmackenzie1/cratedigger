// One way to tell that two spellings are the same song, for the NAS and the browser alike (2026-12-01: one file, so
// the two can't drift apart). The NAS loads it through server/lib/songkey.js; the browser gets window.CadenceSongKey.
(function (root) {
  'use strict';
  // One way to tell that two spellings are the same song (user, 2026-11-30: "one shared songKey(artist, title)… this is
  // the part that needs the most care"). Charts, KEXP, the station histories, Discogs and Pitchfork all hang off it, so
  // the separate database files can be joined on it. Started from discogs.mjs's key() (2026-11-18).
  //   artist: lowercase, accents off, "&"/"+" = "and", a leading "The" dropped, anything after feat./featuring/ft./with
  //           dropped (those artists are kept separately by artistsOf), punctuation to spaces.
  //   title:  the same, plus "(feat. …)", "(Remastered 2011)", "- Remaster", "(Radio Edit)", "(Single Version)",
  //           "(Mono)", "(Deluxe…)" and bracketed years dropped. "(Live)" is kept: a live version is its own thing.
  // When matching gets better, change it here and re-run the matching; the raw text is always kept beside the key.
  const FEAT = /\s*(?:\(|\[)?\s*\b(?:feat\.?|featuring|ft\.?|with)\s+[^)\]]*(?:\)|\])?/i;
  const base = s => String(s == null ? '' : s).toLowerCase().normalize('NFKD').replace(/[̀-ͯ]/g, '')
    .replace(/[’‘`´]/g, "'").replace(/\s*(?:&|\+)\s*/g, ' and ');
  const tidy = s => s.replace(/'/g, '').replace(/[^a-z0-9]+/g, ' ').trim();
  function artistKey(a) {
    let s = base(a).split(FEAT)[0];
    s = s.replace(/^the\s+/, '').replace(/,\s*the$/, '');
    return tidy(s);
  }
  const VERSION = /\s*[([]\s*(?:\d{4}\s+)?(?:digital(?:ly)?\s+)?(?:re-?master(?:ed)?|remaster(?:ed)?\s+version|radio\s+edit|single\s+version|album\s+version|edit|mono|stereo|deluxe[^)\]]*|expanded[^)\]]*|anniversary[^)\]]*|bonus\s+track|explicit|clean|\d{4})(?:\s+(?:version|edition|mix|\d{4}))?\s*[)\]]/gi;
  function titleKey(t) {
    let s = base(t).replace(FEAT, ' ');
    s = s.replace(VERSION, ' ').replace(/\s+-\s+(?:\d{4}\s+)?(?:re-?master(?:ed)?|radio edit|single version|mono|stereo)(?:\s+\d{4})?(?:\s+version)?\s*$/i, ' ');
    return tidy(s);
  }
  const songKey = (artist, title) => artistKey(artist) + '|' + titleKey(title);
  // every artist credited ("A feat. B", "A, B"), for artist-level counts (an idea from Maloja)
  function artistsOf(a) {
    const s = base(a);
    // only on feat./featuring/ft./with, commas and slashes: "and", "&" and "x" are often part of a name (Simon &
    // Garfunkel, Lil Nas X), so they stay joined
    return [...new Set(s.split(/\s*(?:,|\bfeat\.?|\bfeaturing\b|\bft\.?|\bwith\b|\/)\s*/i).map(x => tidy(x.replace(/^the\s+/, ''))).filter(Boolean))];
  }
  // V: bump when a change to the matcher changes keys, so tables keyed with it are worked out again (kexp_songs, st_songs)
  const API = { V: '1', songKey, artistKey, titleKey, artistsOf };
  if (typeof module === 'object' && module.exports) module.exports = API; else root.CadenceSongKey = API;
})(typeof window !== 'undefined' ? window : globalThis);
