# The country artists to leave out, worked out the way Stereo's 'no-country' job does (server/services/no-country.js):
# artists ABC Country played >= 3 times where >= 60% of all their plays (ABC Country + other stations + KEXP) were
# there, plus Radar artists whose genres are country ones. Writes out/country.json (lowercased names).
import sqlite3, json, re, os
GENRE = re.compile(r'\b(country|bluegrass|honky[\s-]?tonk|nashville sound|red dirt|western swing|countrypolitan|outlaw country|bro[\s-]country)\b', re.I)
NOT = re.compile(r'\bblack country\b|\bcountry of\b|\bcountry teasers\b|\bcountryside\b', re.I)
st = sqlite3.connect('db/stations.db')
st.execute("create index if not exists ix_st_artist on st_plays(artist collate nocase, station)")
kx = sqlite3.connect('file:db/kexp.db?mode=ro', uri=True)
abc = st.execute("select min(artist), count(*) from st_plays where station='abc:country' and artist is not null group by artist collate nocase having count(*) >= 3").fetchall()
found = set()
for a, n in abc:
    o = st.execute("select count(*) from st_plays where artist = ? collate nocase and station != 'abc:country'", (a,)).fetchone()[0]
    k = (kx.execute("select plays from kexp_artists where key = ?", (a.strip().lower(),)).fetchone() or [0])[0]
    if n >= 0.6 * (n + o + k): found.add(a.strip().lower())
rd = sqlite3.connect('file:db/cadence.db?mode=ro', uri=True)
radar = 0
for name, g in rd.execute("select name, genres from radar_artists where genres is not null and genres != ''"):
    if GENRE.search(g) and not NOT.search(g): found.add(name.strip().lower()); radar += 1
# Plainly country, but played so widely that the plays rule misses them (checked 2026-12-09); on the app, add them on the
# Left out page. Pitchfork's genre can't help: its one "Folk/Country" genre also holds folk singers.
EXTRA = ['Johnny Cash', 'John Prine']
found.update(a.lower() for a in EXTRA)
os.makedirs('out', exist_ok=True)
json.dump(sorted(found), open('out/country.json', 'w'))
print(f"ABC Country artists with >=3 plays: {len(abc)}; left out: {len(found)} (from Radar genres: {radar})")
