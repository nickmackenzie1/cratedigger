# How KEXP changed year by year and hour by hour (Seattle time). Variety = different artists per 1,000 plays.
# "New" = the song released within a year before the play (where KEXP's log gives a release date). 1950-01-01 is a
# placeholder in KEXP's log (21,546 plays in 2017 alone), so it isn't a release date here. Song age is the median.
# Heavy rotation is a share of ALL plays: the "Library" label mostly stopped being logged in 2020, so a share of the
# labelled plays would jump for no reason.
import sys, os, json, sqlite3
sys.path.insert(0, os.path.dirname(__file__)); from common import *
b = sqlite3.connect('file:out/base.db?mode=ro', uri=True)
import statistics as stx
def dated(where, v):
    ages = [r[0] for r in b.execute(f"select (julianday(ldate) - julianday(release_date)) / 365.25 from plays where {where} and release_date like '____-__-__' and release_date != '1950-01-01' and release_date <= ldate", (v,))]
    return sum(1 for a in ages if a <= 366 / 365.25) / len(ages), stx.median(ages)
print("year   plays  artists/1000  local  requests  live  new-of-dated  heavy-rotation  median song age (dated)")
yrs = []
for y, n, art, loc, req, live in b.execute("select year, count(*), count(distinct ak), avg(local=1), avg(request=1), avg(live=1) from plays group by year"):
    new, age = dated("year = ?", y)
    heavy = b.execute("select avg(coalesce(rotation, '') = 'Heavy') from plays where year = ?", (y,)).fetchone()[0]
    yrs.append(dict(year=y, plays=n, variety=art / n * 1000, local=loc, request=req, live=live, new=new, age=age, heavy=heavy))
    print(f"{y}  {n:7,}  {art/n*1000:6.0f}       {loc:5.1%}  {req:5.1%}   {live:5.2%}  {new:6.1%}        {heavy:6.1%}        {age:5.1f} y")
print("\nhour (Seattle)  plays  artists/1000  local  new-of-dated  median song age   most-played artist there (all years)")
hrs = []
for h, n, art, loc in b.execute("select hour, count(*), count(distinct ak), avg(local=1) from plays group by hour"):
    new, age = dated("hour = ?", h)
    top = b.execute("select min(artist), count(*) c from plays where hour = ? group by ak order by c desc limit 1", (h,)).fetchone()
    hrs.append(dict(hour=h, plays=n, variety=art / n * 1000, local=loc, new=new, age=age, top=top))
    print(f"  {h:02}:00  {n:8,}   {art/n*1000:5.0f}      {loc:5.1%}  {new:6.1%}       {age:5.1f} y     {top[0]} ({top[1]})")
json.dump(dict(years=yrs, hours=hrs), open('out/f6_years_hours.json', 'w'))
