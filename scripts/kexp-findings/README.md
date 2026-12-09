# KEXP findings (2026-12-09)

The scripts behind the findings for "Heard It First". They read **copies** of Stereo's databases, never the live ones,
and write nothing back. Every number in the findings comes from one of these.

## Getting the copies
On the box, a consistent snapshot while Stereo keeps running (the sqlite backup API), into `db/` next to these scripts:
`kexp.db`, `stations.db`, `charts.db`, `cadence.db` (Radar), `songinfo.db`. Python 3.9+ (standard library only).

## Order
1. `country.py`: the country artists to leave out (Stereo's no-country rule, plus Johnny Cash and John Prine, which the
   rule misses) → `out/country.json`.
2. `build_base.py`: one row per KEXP play, music only, country and *Swingin' Doors* left out, with show, DJ, Seattle
   time and name keys → `out/base.db`.
3. The findings, any order: `f1_charts_first.py` (vs Billboard), `f2_stations_first.py` (vs The Current and ABC),
   `f3_djs.py` (signatures and habits), `f4_canon.py` (most played, never charted), `f5_segues.py`,
   `f6_years_hours.py`, `f7_days.py` (days one artist took over), `f8_notes.py` (the DJs' notes).
4. `verify.py`: headline numbers re-counted straight from the raw tables with separately written queries.
`inventory.py <file.db>` lists tables and row counts.

Run from this folder: `python3 -I country.py` etc. (the scripts expect `db/` and `out/` in the working directory).
