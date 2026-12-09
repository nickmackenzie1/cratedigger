# Segues DJs keep doing: one song straight into another (next music play, within 15 minutes, same show), counted
# over the whole log; and the pairs one DJ did most (known shows only). Same-song pairs and theme or ritual songs
# (the canon's THEME/WEEKLY ones) don't count as segues.
import sys, os, json, sqlite3
sys.path.insert(0, os.path.dirname(__file__)); from common import *
b = sqlite3.connect('file:out/base.db?mode=ro', uri=True)
skip = {(akey('Mint Royale'), skey('Show Me')), (akey("Bibi Den's Tshibayi"), skey('"The Best" Ambiance')),
        (akey('The Twistin Tarantulas'), skey("Ain' t Got All Night")), (akey('Baby Dayliner'), skey("You Push I'll Go"))}
pairs, byhost, names, years = {}, {}, {}, {}
prev = None
for at, sid, hosts, ak, sk, a, s, y in b.execute("select at, show_id, hosts, ak, sk, artist, song, year from plays order by at"):
    cur = (ak, sk); names.setdefault(cur, (a, s))
    if prev and prev[1] == sid and 0 < at - prev[0] <= 900 and prev[2] != cur and prev[2] not in skip and cur not in skip:
        p = (prev[2], cur); pairs[p] = pairs.get(p, 0) + 1; years.setdefault(p, set()).add(y)
        if hosts: byhost[(hosts, p)] = byhost.get((hosts, p), 0) + 1
    prev = (at, sid, cur)
top = sorted(pairs.items(), key=lambda x: -x[1])
print(f"segues counted: {sum(pairs.values()):,}; different pairs: {len(pairs):,}; pairs done 5+ times: {sum(1 for _, n in top if n >= 5):,}")
print("\nmost repeated (different artists):")
shown = 0
for (x, y), n in top:
    if x[0] == y[0]: continue
    print(f"  {n:3}x  {names[x][0]} - {names[x][1]}  →  {names[y][0]} - {names[y][1]}   ({min(years[(x,y)])}-{max(years[(x,y)])})"); shown += 1
    if shown >= 20: break
print("\nmost repeated by one DJ:")
for (h, (x, y)), n in sorted(byhost.items(), key=lambda x: -x[1])[:15]:
    if x[0] == y[0]: continue
    print(f"  {n:3}x  {h}: {names[x][0]} - {names[x][1]}  →  {names[y][0]} - {names[y][1]}")
json.dump([dict(n=n, a=names[x], b=names[y], years=sorted(years[(x, y)])) for (x, y), n in top[:200]], open('out/f5_segues.json', 'w'))
