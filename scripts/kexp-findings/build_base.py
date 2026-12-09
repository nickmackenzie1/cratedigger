# out/base.db: one row per KEXP play, music only, country left out, with its show, program, hosts and keys.
# Seattle local time (America/Los_Angeles, with daylight saving) for hour, weekday and local date.
import sqlite3, os, sys, datetime as dt
from zoneinfo import ZoneInfo
sys.path.insert(0, os.path.dirname(__file__)); from common import *
LA = ZoneInfo('America/Los_Angeles')
k = ro('kexp')
shows = {r[0]: r[1:] for r in k.execute("select id, program, hosts from kexp_shows")}
if os.path.exists('out/base.db'): os.remove('out/base.db')
b = sqlite3.connect('out/base.db')
b.execute("""create table plays (id integer primary key, at integer, ldate text, year integer, hour integer, wday integer,
  artist text, song text, album text, label text, release_date text, rotation text, comment text, live int, local int, request int,
  show_id int, program text, hosts text, ak text, sk text)""")
# KEXP's own country show: left out whole (plays whose show isn't known can't be told apart)
COUNTRY_SHOWS = {"Swingin' Doors"}
rows, skipped, country = [], 0, 0
for (pid, at, a, s, al, lb, rd, rot, cm, live, loc, req, sid) in k.execute(
        "select id, airdate, artist, song, album, label, release_date, rotation, comment, live, local, request, show_id from kexp_plays order by airdate"):
    if not a or not s: skipped += 1; continue
    if is_country(a): country += 1; continue
    pr, ho = shows.get(sid, (None, None))
    if pr in COUNTRY_SHOWS: country += 1; continue
    t = dt.datetime.fromtimestamp(at, LA)
    rows.append((pid, at, t.strftime('%Y-%m-%d'), t.year, t.hour, t.isoweekday(), a, s, al, lb, rd, rot, cm, live, loc, req, sid, pr, ho, akey(a), skey(s)))
    if len(rows) >= 200000: b.executemany("insert into plays values (" + ",".join("?" * 21) + ")", rows); rows = []
b.executemany("insert into plays values (" + ",".join("?" * 21) + ")", rows); b.commit()
for ix in ["at", "ak", "ak, sk", "ldate, hour", "program", "hosts", "year"]:
    b.execute(f"create index ix_{ix.replace(', ', '_')} on plays({ix})")
b.commit()
n = b.execute("select count(*) from plays").fetchone()[0]
print(f"plays kept {n:,}; without artist or song {skipped:,}; by country artists {country:,}")
print("with a known show:", b.execute("select count(*) from plays where program is not null").fetchone()[0])
