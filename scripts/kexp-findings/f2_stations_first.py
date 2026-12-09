# Heard it first, against the other stations, song by song (same artist and title on both, so two bands with one name
# can't be mixed up): KEXP's first play of a song vs The Current (Minneapolis; here 2005-12-22..2024-01-01) and ABC's
# Triple J / Double J / Unearthed (Australia; here from 2014-04-30). Fair window: only songs whose first play on BOTH
# falls a year in from the other station's start and before its end. A day either way counts as the same day.
import sys, os, json, statistics as stx, sqlite3, datetime as dt
sys.path.insert(0, os.path.dirname(__file__)); from common import *
b = sqlite3.connect('file:out/base.db?mode=ro', uri=True)
st = sqlite3.connect('file:db/stations.db?mode=ro', uri=True)
kfirst = {}
rel = {}   # the song's earliest release date KEXP's log gives, where it gives one
for ak, sk, r in b.execute("select ak, sk, min(release_date) from plays where release_date like '____-__-__' group by ak, sk"): rel[(ak, sk)] = r
for ak, sk, at, a, s, prog, hosts, n in b.execute("select ak, sk, min(at), artist, song, program, hosts, count(*) from plays where sk != '' group by ak, sk"):
    kfirst[(ak, sk)] = (at, a, s, prog, hosts, n)
# a new song when KEXP first played it: released no more than a year before that first play
new = lambda k: k in rel and dt.date.fromisoformat(rel[k]) >= (dt.datetime.fromtimestamp(kfirst[k][0], dt.timezone.utc).date() - dt.timedelta(days=366))
ts = lambda y, m, d: int(dt.datetime(y, m, d, tzinfo=dt.timezone.utc).timestamp())
GROUPS = {'The Current': (['mpr:current'], ts(2006, 12, 22), ts(2024, 1, 1)),
          'Triple J, Double J and Unearthed': (['abc:triplej', 'abc:doublej', 'abc:unearthed'], ts(2015, 4, 30), ts(2026, 12, 9))}
out = {}
for name, (ids, lo, hi) in GROUPS.items():
    sfirst = {}
    q = f"select artist, song, min(at), count(*) from st_plays where station in ({','.join('?' * len(ids))}) and artist is not null and song is not null group by artist, song"
    for a, s, at, n in st.execute(q, ids):
        if is_country(a): continue
        k = (akey(a), skey(s))
        if not k[0] or not k[1]: continue
        c = sfirst.get(k)
        sfirst[k] = (min(at, c[0]), (c[1] if c else 0) + n) if c else (at, n)
    both = [(k, kfirst[k], sfirst[k]) for k in sfirst if k in kfirst and lo <= kfirst[k][0] < hi and lo <= sfirst[k][0] < hi]
    kx = [x for x in both if x[1][0] < x[2][0] - 86400]
    sx = [x for x in both if x[2][0] < x[1][0] - 86400]
    lead = [(x[2][0] - x[1][0]) / 86400 for x in kx]; lag = [(x[1][0] - x[2][0]) / 86400 for x in sx]
    print(f"\n{name}: songs both played, first played inside the window: {len(both):,}")
    print(f"  KEXP first: {len(kx):,} ({len(kx)/len(both):.0%}), median {stx.median(lead):.0f} days ahead")
    print(f"  {name} first: {len(sx):,} ({len(sx)/len(both):.0%}), median {stx.median(lag):.0f} days ahead")
    print(f"  same day (within a day): {len(both)-len(kx)-len(sx):,}")
    nb = [x for x in both if new(x[0])]; nk = [x for x in nb if x[1][0] < x[2][0] - 86400]; ns = [x for x in nb if x[2][0] < x[1][0] - 86400]
    print(f"  new songs only ({len(nb):,}): KEXP first {len(nk)/len(nb):.0%}, median {stx.median([(x[2][0]-x[1][0])/86400 for x in nk]):.0f} days ahead; {name} first {len(ns)/len(nb):.0%}, median {stx.median([(x[1][0]-x[2][0])/86400 for x in ns]):.0f} days")
    kx = nk
    # songs the other station went on to play a lot, that KEXP had longest before
    top = sorted([x for x in kx if x[2][1] >= 100], key=lambda x: x[1][0] - x[2][0])[:15]
    for k, kf, sf in top:
        print(f"    {(sf[0]-kf[0])/86400:5.0f} d  {kf[1]} - {kf[2]}: KEXP {day(kf[0])} ({kf[3] or 'show unknown'}{', ' + kf[4] if kf[4] else ''}) → {day(sf[0])}, then {sf[1]:,} plays there")
    out[name] = dict(both=len(both), kexp_first=len([x for x in both if x[1][0] < x[2][0] - 86400]), other_first=len(sx), median_lead=stx.median(lead), median_lag=stx.median(lag),
                     new_both=len(nb), new_kexp_first=len(nk), new_other_first=len(ns),
                     top=[dict(artist=kf[1], song=kf[2], kexp=day(kf[0]), program=kf[3], hosts=kf[4], other=day(sf[0]), other_plays=sf[1]) for k, kf, sf in top])
json.dump(out, open('out/f2_stations_first.json', 'w'))
