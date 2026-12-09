# Days one artist took over: for every Seattle-time day, the artist with the most plays and their share of the day.
# Days where one artist had at least 5% of the music, 20+ plays, spread over 6+ different hours (so a whole station's
# day, not one show playing an album) are listed, with a DJ's note from that
# day that names the artist, if there is one (quoted as typed, with the DJ's name; notes exist from 2012).
import sys, os, json, sqlite3, re
sys.path.insert(0, os.path.dirname(__file__)); from common import *
b = sqlite3.connect('file:out/base.db?mode=ro', uri=True)
JUNK = re.compile(r'various', re.I)
tot = dict(b.execute("select ldate, count(*) from plays group by ldate"))
days = []
for d, ak, a, n, hrs in b.execute("select ldate, ak, min(artist), count(*) c, count(distinct hour) h from plays group by ldate, ak having c >= 20 and h >= 6"):
    if JUNK.search(a): continue
    share = n / tot[d]
    if share >= 0.05: days.append((d, a, n, share, ak))
days.sort()
out = []
for d, a, n, share, ak in days:
    note = b.execute("""select comment, hosts from plays where ldate = ? and ak = ? and comment is not null and length(comment) between 20 and 400 and comment not like '%http%' and lower(comment) not like '%johnny cash%' and lower(comment) not like '%john prine%' and lower(comment) not like '%country%'
                        order by at limit 1""", (d, ak)).fetchone()
    out.append(dict(day=d, artist=a, plays=n, share=share, note=note[0] if note else None, by=note[1] if note else None))
    print(f"{d}  {a}: {n} plays, {share:.0%} of the day" + (f"\n             \"{note[0][:160].strip()}\" ({note[1] or 'DJ unknown'})" if note else ''))
json.dump(out, open('out/f7_days.json', 'w'))
