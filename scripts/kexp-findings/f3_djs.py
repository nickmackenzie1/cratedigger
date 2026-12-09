# Each DJ's signature songs and habits. Only plays whose show is known (about 37-54% of each year), so these are
# shares of a large sample, not complete counts. A signature song: the DJ played it at least 15 times and made up
# at least half of all its plays by a known DJ. Hosts with at least 10,000 known plays; "Guest DJ" left out.
import sys, os, json, sqlite3
sys.path.insert(0, os.path.dirname(__file__)); from common import *
b = sqlite3.connect('file:out/base.db?mode=ro', uri=True)
hosts = [h for h, n in b.execute("select hosts, count(*) n from plays where hosts is not null and hosts != '' group by hosts having n >= 10000 order by n desc") if h != 'Guest DJ']
song_total = {(ak, sk): n for ak, sk, n in b.execute("select ak, sk, count(*) from plays where hosts is not null group by ak, sk")}
out = []
for h in hosts:
    n, y0, y1, loc, req, live, notes = b.execute("""select count(*), min(year), max(year), avg(local=1), avg(request=1), avg(live=1),
        avg(case when year >= 2012 then (comment is not null and trim(comment) != '') end) from plays where hosts = ?""", (h,)).fetchone()
    progs = b.execute("select program, count(*) c from plays where hosts = ? group by program order by c desc limit 3", (h,)).fetchall()
    hour = b.execute("select hour, count(*) c from plays where hosts = ? group by hour order by c desc limit 1", (h,)).fetchone()[0]
    sig = []
    for ak, sk, a, s, c in b.execute("select ak, sk, min(artist), min(song), count(*) c from plays where hosts = ? group by ak, sk having c >= 15 order by c desc", (h,)):
        share = c / song_total[(ak, sk)]
        if share >= 0.5: sig.append((c, share, a, s))
    top_artist = b.execute("select min(artist), count(*) c from plays where hosts = ? group by ak order by c desc limit 1", (h,)).fetchone()
    distinct = b.execute("select count(distinct ak) from plays where hosts = ?", (h,)).fetchone()[0]
    out.append(dict(host=h, plays=n, years=f"{y0}-{y1}", programs=[p for p, _ in progs], peak_hour=hour, local=loc, request=req, live=live,
                    notes_2012=notes, artists=distinct, artists_per_1000=distinct / n * 1000, top_artist=top_artist, signatures=sig[:5]))
for d in out:
    print(f"\n{d['host']}: {d['plays']:,} plays {d['years']}, {', '.join(p or '?' for p in d['programs'])}; peak {d['peak_hour']}:00; local {d['local']:.0%}, requests {d['request']:.1%}, notes {d['notes_2012'] or 0:.0%} of plays since 2012; {d['artists_per_1000']:.0f} different artists per 1,000 plays; most played: {d['top_artist'][0]} ({d['top_artist'][1]})")
    for c, sh, a, s in d['signatures']: print(f"     {c:4} ({sh:.0%} of its DJ plays)  {a} - {s}")
json.dump(out, open('out/f3_djs.json', 'w'), default=str)
