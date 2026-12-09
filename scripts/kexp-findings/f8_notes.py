# The DJs' notes (KEXP's comment field; none before 2012): how many plays carry one, how long they are, notes that
# mark a death ("RIP", "rest in peace/power", "passed away"), and the notes on the Friday song (Mint Royale, "Show Me").
import sys, os, re, json, sqlite3, statistics as stx
sys.path.insert(0, os.path.dirname(__file__)); from common import *
b = sqlite3.connect('file:out/base.db?mode=ro', uri=True)
has = "comment is not null and trim(comment) != ''"
RIP = re.compile(r'\bR\.?I\.?P\b|rest in (peace|power)|passed away|has died|died (today|yesterday|this)', re.I)
print("year  plays-with-note  median-length  death-notes")
yrs = []
for y, n, w in b.execute(f"select year, count(*), sum({has}) from plays where year >= 2012 group by year"):
    notes = [c for (c,) in b.execute(f"select comment from plays where year = ? and {has}", (y,))]
    rip = sum(1 for c in notes if RIP.search(c))
    yrs.append(dict(year=y, share=w / n, median_len=stx.median(len(c) for c in notes), rip=rip))
    print(f"{y}   {w/n:5.0%}            {stx.median(len(c) for c in notes):5.0f}         {rip:4}")
print("\nDJs (5,000+ known plays since 2012): share of plays with a note, median length")
for h, n, w in b.execute(f"select hosts, count(*), sum({has}) from plays where year >= 2012 and hosts is not null group by hosts having count(*) >= 5000 order by 1.0 * sum({has}) / count(*) desc"):
    med = stx.median(len(c) for (c,) in b.execute(f"select comment from plays where year >= 2012 and hosts = ? and {has}", (h,)))
    print(f"  {h:22} {w/n:5.0%}  {med:5.0f} chars")
fri = b.execute(f"select ldate, hosts, comment from plays where ak = ? and sk = ? and {has} order by at", (akey('Mint Royale'), skey('Show Me'))).fetchall()
words = {}
for _, _, c in fri:
    for m in re.findall(r'friday song', c, re.I): words[m.lower()] = words.get(m.lower(), 0) + 1
print(f"\nthe Friday song: {len(fri)} plays with a note; notes that say 'Friday song': {sum(1 for *_, c in fri if re.search('friday song', c, re.I))}")
print("  earliest:", fri[0][0], fri[0][1], repr(fri[0][2][:140]))
json.dump(dict(years=yrs), open('out/f8_notes.json', 'w'))
