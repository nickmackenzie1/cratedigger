# Independent re-checks of the headline numbers, straight from the raw tables (kexp.db, stations.db), written
# separately from the findings scripts. Seattle time via SQLite's 'localtime' can't be used (the box is UTC), so
# Pacific time is worked out here with zoneinfo.
import sqlite3, datetime as dt
from zoneinfo import ZoneInfo
LA = ZoneInfo('America/Los_Angeles')
k = sqlite3.connect('file:db/kexp.db?mode=ro', uri=True)
st = sqlite3.connect('file:db/stations.db?mode=ro', uri=True)
def local(t): return dt.datetime.fromtimestamp(t, LA)
ok = lambda name, got, want: print(f"{'OK ' if got == want else 'DIFF'} {name}: {got} (findings said {want})")
# 1. the Friday song
rows = [r[0] for r in k.execute("select airdate from kexp_plays where artist like 'Mint Royale%' and song like 'Show Me%'")]
fri = sum(1 for t in rows if local(t).isoweekday() == 5)
ok("Mint Royale 'Show Me' plays", len(rows), 1207); print(f"     on a Friday (Seattle time): {fri} ({fri/len(rows):.0%})")
since06 = [t for t in rows if local(t).year >= 2006]
print(f"     2006-2026: {len(since06)} plays, {len(since06)/21:.1f} a year, Fridays {sum(1 for t in since06 if local(t).isoweekday()==5)/len(since06):.0%}")
# 2. tribute days
def day_count(artist_like, date):
    tot = n = 0
    d0 = dt.datetime.fromisoformat(date).replace(tzinfo=LA); a, b = int(d0.timestamp()), int((d0 + dt.timedelta(days=1)).timestamp())
    for art, song in k.execute("select artist, song from kexp_plays where airdate >= ? and airdate < ?", (a, b)):
        if not art or not song: continue
        tot += 1; n += art.lower().startswith(artist_like)
    return n, tot
for art, date, want_n in [('david bowie', '2016-01-11', 119), ('aretha franklin', '2018-08-16', 128), ('prince', '2016-04-21', 86), ('soundgarden', '2017-05-18', 100)]:
    n, tot = day_count(art, date); print(f"{'OK ' if n == want_n else 'DIFF'} {art} {date}: {n} of {tot} plays ({n/tot:.0%}) (findings said {want_n})")
# 3. a segue
def nxt(a_art, a_song, b_art, b_song):
    c = 0; prev = None
    for at, sid, art, song in k.execute("select airdate, show_id, artist, song from kexp_plays where artist is not null and song is not null order by airdate"):
        if prev and prev[1] == sid and 0 < at - prev[0] <= 900 and prev[2].lower().startswith(a_art) and prev[3].lower().startswith(a_song) and art.lower().startswith(b_art) and song.lower().startswith(b_song): c += 1
        prev = (at, sid, art, song)
    return c
ok("Paper Planes → Straight to Hell", nxt('m.i.a', 'paper planes', 'the clash', 'straight to hell'), 46)
# 4. first plays
for art, want in [('Macklemore', '2005-10-30'), ('Gotye', '2006-01-17'), ('Lizzo', '2017-01-18'), ('boygenius', '2018-08-21')]:
    t = k.execute("select min(airdate) from kexp_plays where artist = ? collate nocase", (art,)).fetchone()[0]
    ok(f"first KEXP play of {art}", local(t).strftime('%Y-%m-%d'), want)
t = st.execute("select min(at) from st_plays where station='mpr:current' and artist like 'Fleet Foxes' and song like 'Quiet Houses%'").fetchone()[0]
ok("The Current's first 'Quiet Houses'", dt.datetime.fromtimestamp(t, dt.timezone.utc).strftime('%Y-%m-%d'), '2008-12-11')
# 5. requests and variety, two years
for y in (2004, 2026):
    a, b = int(dt.datetime(y, 1, 1, tzinfo=LA).timestamp()), int(dt.datetime(y + 1, 1, 1, tzinfo=LA).timestamp())
    n, req, arts = k.execute("select count(*), sum(request=1), count(distinct lower(trim(artist))) from kexp_plays where airdate >= ? and airdate < ? and artist is not null and song is not null", (a, b)).fetchone()
    print(f"     {y}: requests {req/n:.1%}, different artist names per 1,000 plays {arts/n*1000:.0f} (raw names, country not removed)")
