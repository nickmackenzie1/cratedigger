# KEXP's most-played songs by artists who never appeared on the Hot 100 or Billboard 200 under any credit.
# Each song is marked when it's a ritual rather than a favourite:
#  - theme: at least half its plays (where the show is known) in the first 10 minutes of a show;
#  - weekly: at least 60% of its plays on one weekday (Seattle time).
import sys, os, re, json, sqlite3
sys.path.insert(0, os.path.dirname(__file__)); from common import *
b = sqlite3.connect('file:out/base.db?mode=ro', uri=True)
k = ro('kexp'); start = dict(k.execute("select id, start from kexp_shows"))
ch = ro('charts')
SPLIT = re.compile(r'\s+(?:feat\.?|featuring|ft\.?|with|x|vs\.?)\s+|\s*,\s*|\s+&\s+|\s+and\s+', re.I)
charted = set()
for (a,) in ch.execute("select distinct artist from ch_songs"):
    charted.add(akey(a)); charted.update(akey(p) for p in SPLIT.split(a or ''))
JUNK = re.compile(r'various|^kexp$|unknown|^n/?a$', re.I)
songs = b.execute("""select ak, sk, min(artist), min(song), count(*) n, min(at), max(at) from plays
                     where sk != '' group by ak, sk order by n desc limit 3000""").fetchall()
out = []
for ak, sk, a, s, n, f, l in songs:
    if ak in charted or JUNK.search(a) or JUNK.search(s): continue
    rows = b.execute("select at, show_id, wday from plays where ak = ? and sk = ?", (ak, sk)).fetchall()
    known = [(at, sid) for at, sid, _ in rows if sid in start]
    theme = sum(1 for at, sid in known if 0 <= at - start[sid] < 600) / len(known) if known else 0
    wd = {}
    for _, _, w in rows: wd[w] = wd.get(w, 0) + 1
    topday, topn = max(wd.items(), key=lambda x: x[1])
    out.append(dict(artist=a, song=s, plays=n, first=day(f), last=day(l), theme=theme, weekday=topday, weekday_share=topn / n))
    if len(out) >= 40: break
DAYS = ' Mon Tue Wed Thu Fri Sat Sun'.split(' ')
for r in out:
    tag = 'THEME ' if r['theme'] >= 0.5 else ('WEEKLY(' + DAYS[r['weekday']] + ') ' if r['weekday_share'] >= 0.6 else '')
    print(f"{r['plays']:5}  {tag}{r['artist']} - {r['song']}  ({r['first']} .. {r['last']})")
json.dump(out, open('out/f4_canon.json', 'w'))
