'use strict';
/* Data health (user, 2026-12-09, after the findings showed the charts had stopped at 2026-09-26, The Current at
   2024-01-01 and iHeart at 2026-11-24 without anyone noticing): each source's newest data against how often it
   usually brings something new. A source that has gone quiet is named on the Background work page, plainly, with
   what to check. Read when asked (each check is one indexed lookup). */
const HOUR = 3600e3, DAY = 864e5;
function check() {
  const out = [], now = Date.now();
  const add = (group, name, last, expect, note) => {
    const t = last ? Date.parse(last) || +last : null;
    out.push({ group, name, last: t ? new Date(t).toISOString() : null, every: expect, quiet: !t || now - t > expect * 3, note: note || null });
  };
  // KEXP: a play every few minutes, day and night
  try {
    const K = require('./kexp-log');
    if (K.isOn()) { const r = K.open().prepare('SELECT MAX(airdate) AS t FROM kexp_plays').get(); add('KEXP', "KEXP's playlist", r && r.t ? r.t * 1000 : null, 2 * HOUR); }
  } catch {}
  // the other stations: the ones collected live (a station whose history is only an archive isn't checked)
  try {
    const ST = require('./stations');
    for (const s of ST.stations().list) {
      if (!s.plays) continue;
      add('Stations', s.name, s.last, 12 * HOUR, s.error ? `Last error: ${s.error}` : null);
    }
  } catch {}
  // the charts: a new week every week (Billboard via utdata's archive); RPM ended in 2000, so it isn't checked
  try {
    const C = require('./charts'), st = C.status();
    for (const [id, c] of Object.entries(st.charts)) {
      if (id === 'rpm' || !c.entries) continue;
      const via = (C.CHARTS[id] || {}).via, bb = id === 'hot100' || id === 'bb200';
      add('Charts', c.name, c.last ? Date.parse(c.last + 'T12:00:00Z') : null, (bb ? 7 : 10) * DAY,
        bb ? 'From the rwd-billboard-data archive (utdata on GitHub); if it stops adding weeks, nothing new arrives here'
          : `Read weekly from ${via ? via.name : 'officialcharts.com'}; if that page changes, nothing new arrives here`);
    }
  } catch {}
  return out;
}
module.exports = { check };
