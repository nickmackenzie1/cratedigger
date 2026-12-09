# Shared by every findings script: name keys, the country list, read-only database paths.
import re, unicodedata, json, sqlite3, datetime as dt
def fold(s):
    return unicodedata.normalize('NFKD', s or '').encode('ascii', 'ignore').decode().lower()
FEAT = re.compile(r'\s+(?:feat\.?|featuring|ft\.?|with)\s+.*$', re.I)
def akey(artist):
    """Artist key: accents folded, lowercase, '&' = 'and', leading 'the' and 'feat. ...' dropped, letters and digits only."""
    s = fold(FEAT.sub('', artist or '')).replace('&', ' and ').replace('+', ' and ')
    s = re.sub(r'^\s*the\s+', '', s)
    return re.sub(r'[^a-z0-9]', '', s)
def skey(song):
    """Song key: the title without (...) or [...] parts, 'feat.' credits and punctuation."""
    s = re.sub(r'\s*[\(\[].*?[\)\]]', '', song or '')
    s = FEAT.sub('', s)
    return re.sub(r'[^a-z0-9]', '', fold(s))
COUNTRY = set(json.load(open('out/country.json')))
def fullkey(artist):
    """Like akey but keeps 'feat. ...': a guest spot on a country record doesn't make the main artist country."""
    s = re.sub(r'^\s*the\s+', '', fold(artist).replace('&', ' and '))
    return re.sub(r'[^a-z0-9]', '', s)
COUNTRY_KEYS = {fullkey(a) for a in COUNTRY}
def is_country(artist): return (artist or '').strip().lower() in COUNTRY or fullkey(artist) in COUNTRY_KEYS
def ro(name): return sqlite3.connect(f'file:db/{name}.db?mode=ro', uri=True)
from zoneinfo import ZoneInfo
LA = ZoneInfo('America/Los_Angeles')
def day(t):
    """A KEXP play's date in Seattle time."""
    return dt.datetime.fromtimestamp(t, LA).strftime('%Y-%m-%d')
def utcday(t): return dt.datetime.fromtimestamp(t, dt.timezone.utc).strftime('%Y-%m-%d')
