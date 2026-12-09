# Heard it first, against the charts: KEXP's first play of an artist vs the artist's first week on the Hot 100 or
# Billboard 200 as the lead credit (every spelling). Rules, so a lead is real:
# - KEXP's "first play" is the start of its run of plays leading up to the chart entry: no gap of more than 3 years
#   (so a different act with the same name years earlier doesn't count: Leon Thomas the jazz singer in 2003);
# - at least 3 KEXP plays before the chart week;
# - that first play on or after 2002-01-01 (the log starts 2001-01-01, so a 2001 "first" is often the data starting).
import sys, os, re, json, statistics as stx, datetime as dt
sys.path.insert(0, os.path.dirname(__file__)); from common import *
b = ro_base = __import__('sqlite3').connect('file:out/base.db?mode=ro', uri=True)
ch = ro('charts')
SPLIT = re.compile(r'\s+(?:feat\.?|featuring|ft\.?|with|x|vs\.?)\s+|\s*,\s*|\s+&\s+|\s+and\s+', re.I)
first_chart = {}   # akey -> (week, chart, title, peak, credit)
for chart, artist, title, peak, fw in ch.execute("select chart, artist, title, peak, first_week from ch_songs order by first_week"):
    lead = re.split(r'\s+(?:feat\.?|featuring|ft\.?|with|x|vs\.?)\s+|\s*,\s*', artist or '', flags=re.I)[0]
    for k in {akey(artist), akey(lead)}:
        if k and k not in first_chart: first_chart[k] = (fw, chart, title, peak, artist)
# KEXP's first play of each artist key, with who was on (if the show is known)
import bisect
GAP = int(3 * 365.25 * 86400)
seq = {}
for ak, at, a, s, prog, hosts in b.execute("select ak, at, artist, song, program, hosts from plays order by at"):
    if ak: seq.setdefault(ak, []).append((at, a, s, prog, hosts))
first = {ak: v[0] for ak, v in seq.items()}
plays = dict(b.execute("select ak, count(*) from plays group by ak"))
# checked by hand: same name, different act (KEXP's plays are the jazz singer's "The Creator Has a Master Plan")
NOT_SAME = {akey('Leon Thomas')}
rows = []
cut = int(dt.datetime(2002, 1, 1, tzinfo=dt.timezone.utc).timestamp())
for ak, v in seq.items():
    if ak not in first_chart or ak in NOT_SAME: continue
    fw, chart, title, peak, credit = first_chart[ak]
    cw = int(dt.datetime.fromisoformat(fw).replace(tzinfo=dt.timezone.utc).timestamp())
    before = v[:bisect.bisect_left([x[0] for x in v], cw)]
    if len(before) < 3: continue
    i = len(before) - 1
    while i > 0 and before[i][0] - before[i - 1][0] <= GAP: i -= 1
    at, a, s, prog, hosts = before[i]
    if at < cut or len(before) - i < 3: continue
    rows.append(dict(artist=a, kexp_first=day(at), kexp_song=s, program=prog, hosts=hosts, chart=chart, chart_first=fw,
                     chart_title=title, peak=peak, lead_days=(cw - at) // 86400, kexp_plays=plays[ak]))
both = [r for r in rows]
leads = [r['lead_days'] for r in both]
# artists KEXP played (first from 2002) who ever charted, and how many of them KEXP had before the charts
charted_since = [ak for ak in first_chart if ak in first and first_chart[ak][0] >= '2002-01-01']
print(f"artists KEXP played who first charted (lead credit) 2002+: {len(charted_since):,}; of them KEXP first: {len(both):,} ({len(both)/len(charted_since):.0%})")
print(f"lead before first chart week: median {stx.median(leads):.0f} days, mean {stx.mean(leads):.0f}")
big = sorted([r for r in both if r['peak'] <= 10 and r['kexp_plays'] >= 50], key=lambda r: -r['lead_days'])
print("\nreached the top 10, KEXP longest ahead:")
for r in big[:25]:
    print(f"  {r['lead_days']/365.25:4.1f} y  {r['artist']} — KEXP {r['kexp_first']} ({r['kexp_song']}; {r['program'] or 'show unknown'}{', ' + r['hosts'] if r['hosts'] else ''}) → {r['chart']} {r['chart_first']} '{r['chart_title']}' peak {r['peak']}")
json.dump(dict(n_charted=len(charted_since), n_first=len(both), median=stx.median(leads), rows=sorted(both, key=lambda r: -r['lead_days'])), open('out/f1_charts_first.json', 'w'))
