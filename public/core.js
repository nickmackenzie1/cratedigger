/* Cadence core — state, storage, rendering, plugin host.
   Plugins live in plugins/*.js and use window.Cadence.registerPlugin (see docs/PLUGINS.md). */
/* =========================================================
   Stereo's core (split from THING's on 2026-11-25; the task, client and meeting parts were taken out on 2026-12-04)
   Core: state, storage, sync, rendering, plugin host
   ========================================================= */
/* Problems: errors in this page are sent to the NAS's Problems log (Settings → Problems), at most once a minute per
   message, so a crash while moving around shows up there with where it happened (user, 2026-11-17). */
(function () {
  const seen = new Map();
  const send = (msg, stack) => {
    try {
      if (!/^https?:$/.test(location.protocol)) return;
      const k = String(msg).slice(0, 200), t = seen.get(k); if (t && Date.now() - t < 60e3) return; seen.set(k, Date.now());
      let version = null; try { version = (document.querySelector('meta[name="cadence-version"]') || {}).content || null; } catch (e) {}
      fetch('api/problems/browser', { method: 'POST', headers: { 'Content-Type': 'application/json' }, keepalive: true,
        body: JSON.stringify({ msg: k, stack: stack ? String(stack).slice(0, 3000) : null, where: location.hash || '/', version }) }).catch(() => {});
    } catch (e) {}
  };
  // "Script error." with nothing else is what a browser says about an error in a script from somewhere else (a Safari
  // extension, a content blocker): nothing in Stereo to look at, so it isn't sent (2026-12-05)
  window.addEventListener('error', e => { if (!e || !(e.message || e.error)) return; if (/^Script error\.?$/.test(e.message || '') && !e.error && !e.filename) return; send(e.message || String(e.error), e.error && e.error.stack); });
  window.addEventListener('unhandledrejection', e => { const r = e && e.reason; if (r && !/AbortError|Failed to fetch|NetworkError|Load failed/.test(String(r.name || r.message || r))) send('Unhandled: ' + (r.message || String(r)), r.stack); });
  window.CadenceReportProblem = send;
})();
(function () {
  'use strict';
  const $ = (s, r = document) => r.querySelector(s);
  const $$ = (s, r = document) => [...r.querySelectorAll(s)];
  const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
  const uid = (p = '') => p + Math.random().toString(36).slice(2, 9) + Date.now().toString(36).slice(-3);
  const clone = o => JSON.parse(JSON.stringify(o));
  const COLORS = [
    '#5b5bd6',
    '#2f9e6b',
    '#d4533b',
    '#c2771c',
    '#0e8fb5',
    '#b0459a',
    '#7a8a2a',
    '#7a5af8',
    '#e0607e',
    '#3f7d8c',
    '#a0522d',
    '#4a6cf7'
  ];

  /* ---------- dates ---------- */
  const pad = n => String(n).padStart(2, '0');
  const ymd = d => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
  const fromYmd = s => {
    const [y, m, d] = s.split('-').map(Number);
    return new Date(y, m - 1, d);
  };
  const addDays = (d, n) => {
    const x = new Date(d);
    x.setDate(x.getDate() + n);
    return x;
  };
  const todayKey = () => ymd(new Date());
  function fmtTime(t) {
    if (!t) return '';
    let [h, m] = t.split(':').map(Number);
    const ap = h >= 12 ? 'PM' : 'AM';
    h = h % 12 || 12;
    return m ? `${h}:${pad(m)} ${ap}` : `${h} ${ap}`;
  }
  function fmtDate(key) {
    if (!key) return '';
    const t = todayKey(),
      d = fromYmd(key),
      diff = Math.round((d - fromYmd(t)) / 864e5);
    if (diff === 0) return 'Today';
    if (diff === 1) return 'Tomorrow';
    if (diff === -1) return 'Yesterday';
    if (diff > 1 && diff < 7) return d.toLocaleDateString(undefined, { weekday: 'long' });
    return d.toLocaleDateString(undefined, {
      month: 'short',
      day: 'numeric',
      year: d.getFullYear() !== new Date().getFullYear() ? 'numeric' : undefined
    });
  }

  /* ---------- state ---------- */
  const LS_KEY = 'cadence.v1';
  // this tab, so live sync can tell its own changes from another tab's or device's (Live below)
  const TAB_ID = Math.random().toString(36).slice(2, 10);
  const blank = () => ({
    v: 1,
    clients: [],
    tasks: [],
    meetings: [],
    settings: { myName: '', theme: 'light', remindLead: 10 },
    disabled: ['haunted'],
    userPlugins: [],
    pluginData: {},
    activeMeeting: null,
    updatedAt: 0
  });
  /* ---------- spaces: Work and Life are two complete Cadences (own tasks, areas/clients, plugins, theme, dashboards).
   The space you're in is per device; both sync through the same per-record sync. ---------- */
  /* which app this is: index.html sets window.CADENCE_APP = { name, home, tabs, groups }. Always the Life space (the data
     and sync still keep Work and Life apart, as THING did, so nothing already saved moves). */
  const APP = Object.assign({ name: 'Stereo', home: 'view-radar', tabs: null }, window.CADENCE_APP || {});
  window.CadenceAppName = APP.name;   // for plugins' plain words ("Open CRATE DIGGER from the NAS")
  const SPACE = 'life';
  const LS_KEYS = { work: LS_KEY, life: 'cadence.life.v1' };
  const LIFE = () => SPACE === 'life';
  function lifeSeed() {
    const d = Object.assign(blank(), { lifeSeeded: Date.now() });
    d.pluginData = { themes: { theme: 'calm' } };
    d.disabled = ['haunted']; // Life starts calm; switch it on in Plugins if you like (Havoc is on in Life too: user, 2026-11-18)
    return d;
  }
  /* Local copies are plain JSON while small; past ~150 KB they're stored compressed (lz-string, about 4-6x smaller), so
   the browser's ~5 MB storage holds far more before it fills. Reading accepts both. The plugin switches are also kept
   in their own small key, which the page reads before anything else loads (server/lib/bundle.js). */
  const LZ_MIN = 150000;
  /* IndexedDB (2026-11-16): every save of the big documents (each space, and the sync records) also goes into this
   browser's IndexedDB, which has far more room than localStorage (~5 MB). localStorage stays the quick copy the app
   opens from while it fits; when a save no longer fits, a tiny "idb1:" marker takes its place and the app opens from
   IndexedDB instead: before it draws, saves or syncs (see Boot). Small keys (settings, cadence.off.*) stay as they are.
   Without IndexedDB (some private windows) everything works as before. */
  const IDB = (() => {
    const ok = typeof indexedDB !== 'undefined';
    let dbp = null;
    const db = () =>
      (dbp =
        dbp ||
        new Promise((res, rej) => {
          // (re)open, creating the store if it's missing (a database made by something else has none)
          const go = v => {
            const r = v ? indexedDB.open('cadence', v) : indexedDB.open('cadence');
            r.onupgradeneeded = () => r.result.objectStoreNames.contains('docs') || r.result.createObjectStore('docs');
            r.onsuccess = () => {
              const d = r.result;
              // another tab (or a repair) needs the database: let go, and reopen on the next save
              d.onversionchange = () => {
                d.close();
                dbp = null;
              };
              if (d.objectStoreNames.contains('docs')) return res(d);
              const next = d.version + 1;
              d.close();
              go(next);
            };
            r.onerror = () => rej(r.error);
            r.onblocked = () => rej(new Error('IndexedDB is blocked by another tab'));
          };
          go(0);
        }));
    const tx = (mode, fn) =>
      db().then(
        d =>
          new Promise((res, rej) => {
            const t = d.transaction('docs', mode),
              out = fn(t.objectStore('docs'));
            t.oncomplete = () => res(out && 'result' in out ? out.result : undefined);
            t.onerror = t.onabort = () => rej(t.error);
          })
      );
    const timers = {},
      latest = {};
    return {
      ok,
      get: k => (ok ? tx('readonly', st => st.get(k)) : Promise.resolve(undefined)),
      // soon (coalesced), or at once when this key lives only here
      put(k, obj, now) {
        if (!ok) return;
        latest[k] = obj;
        clearTimeout(timers[k]);
        const go = () => {
          const v = latest[k];
          delete latest[k];
          tx('readwrite', st => st.put(v, k)).catch(e => localSaveFailed(e));
        };
        if (now) go();
        else timers[k] = setTimeout(go, 400);
      },
      flush() {
        for (const k of Object.keys(latest)) {
          clearTimeout(timers[k]);
          this.put(k, latest[k], true);
        }
      }
    };
  })();
  /* Freezes, measured where you use THING (2026-11-19, "the saving locks things up"): the steps that can take a while
   (saving on this device, working out what changed for the NAS, drawing the page) note how long they took, and a
   heartbeat notices when the page stops answering. A step over 400 ms, or a freeze over 700 ms while the page is in
   front, goes to Problems (at most one a minute) with what was running and how big the spaces are. */
  const Slow = (() => {
    const recent = [];
    let last = 0;
    const sizes = () => {
      try {
        const out = [];
        for (const sp of ['work', 'life']) {
          const d = sp === SPACE ? S : otherDoc();
          if (!d) continue;
          const plug = Object.entries(d.pluginData || {}).map(([k, v]) => [k, JSON.stringify(v || null).length]).sort((a, b) => b[1] - a[1]);
          out.push(`${sp}: ${Math.round(JSON.stringify(d).length / 1024)} KB, ${(d.tasks || []).length} tasks; biggest plugin data ${plug.slice(0, 3).map(([k, n]) => `${k} ${Math.round(n / 1024)} KB`).join(', ')}`);
        }
        return out.join(' · ');
      } catch (e) { return ''; }
    };
    const report = (msg) => {
      if (Date.now() - last < 60e3 || !/^https?:$/.test(location.protocol)) return;
      last = Date.now();
      let version = null; try { version = (window.__cadenceBundle && window.__cadenceBundle.version) || null; } catch (e) {}
      const dev = (() => { try { return Sync.device(); } catch (e) { return ''; } })();
      fetch('api/problems/browser', { method: 'POST', headers: { 'Content-Type': 'application/json' }, keepalive: true,
        body: JSON.stringify({ kind: 'slow', msg: msg + (dev ? ` (${dev})` : ''), where: location.hash || '/', version, detail: sizes() }) }).catch(() => {});
    };
    let beat = performance.now(), vis = document.visibilityState === 'visible', focus = document.hasFocus(), away = 0;
    // iPhone Safari playing audio with the screen locked or another app in front keeps the page "visible" but runs its
    // timers about once a minute (2026-12-05: "froze for 57.5 s", three times, with nothing running): those aren't
    // freezes. Gaps over 20 s, or while the page had no focus or was just hidden, are left out.
    for (const ev of ['pagehide', 'blur', 'freeze']) window.addEventListener(ev, () => { away = performance.now(); });
    document.addEventListener('visibilitychange', () => { if (document.visibilityState !== 'visible') away = performance.now(); });
    setInterval(() => {
      const now = performance.now(), gap = now - beat - 250, wasVis = vis, wasFocus = focus;
      beat = now; vis = document.visibilityState === 'visible'; focus = document.hasFocus();
      if (!wasVis || !vis || !wasFocus || gap < 700 || gap > 20e3 || now - away < gap + 2000) return;   // hidden, away, throttled or asleep: not a freeze
      const cause = recent.filter(r => now - r.at < gap + 1000).sort((a, b) => b.ms - a.ms)[0];
      report(`The page froze for ${(gap / 1000).toFixed(1)} s` + (cause ? `, mostly ${cause.what} (${Math.round(cause.ms)} ms)` : ''));
    }, 250);
    return {
      note(what, ms) {
        recent.push({ what, ms, at: performance.now() });
        if (recent.length > 30) recent.shift();
        if (ms > 400) report(`${what.charAt(0).toUpperCase() + what.slice(1)} took ${(ms / 1000).toFixed(1)} s`);
      },
      recent: () => recent.slice()
    };
  })();
  const BIG = new Set(); // keys whose current copy is only in IndexedDB
  addEventListener('pagehide', () => IDB.flush());
  function lsRead(k) {
    const r = localStorage.getItem(k);
    if (!r) return null;
    if (r.startsWith('idb1:')) {
      BIG.add(k);
      return null;
    }
    return JSON.parse(r.startsWith('lz1:') && window.LZString ? LZString.decompressFromUTF16(r.slice(4)) : r);
  }
  function lsWrite(k, obj) {
    if (HOLD.on) return; // still opening the IndexedDB copy: never save the placeholder over it
    if (IDB.ok && BIG.has(k)) return IDB.put(k, obj, true);   // already IndexedDB-only: no need to turn it into text
    const j = JSON.stringify(obj);
    // big documents live in IndexedDB only (2026-11-19): compressing them for localStorage on every save took most of
    // the time an edit spent saving (about a second each with a few thousand tasks). A marker stays in localStorage,
    // and the app opens from IndexedDB, as it already did when localStorage was full. No IndexedDB: compressed, as before.
    if (IDB.ok && j.length > LZ_MIN) {
      IDB.put(k, obj, true);
      if (!BIG.has(k)) {
        try { localStorage.setItem(k, 'idb1:' + Date.now()); } catch (_) {}
        BIG.add(k);
      }
      return;
    }
    IDB.put(k, obj, BIG.has(k));
    try {
      localStorage.setItem(k, j.length > LZ_MIN && window.LZString ? 'lz1:' + LZString.compressToUTF16(j) : j);
      BIG.delete(k);
    } catch (e) {
      if (!IDB.ok) throw e;
      // too big for localStorage: IndexedDB keeps it; leave a marker so the next start reads from there
      if (!BIG.has(k)) IDB.put(k, obj, true);
      BIG.add(k);
      try {
        localStorage.setItem(k, 'idb1:' + Date.now());
      } catch (_) {
        localStorage.removeItem(k);
        throw e;
      }
    }
  }
  const HOLD = { on: false, spaces: new Set(), sync: false };
  function noteOff(space, d) {
    if (HOLD.on) return;
    try {
      localStorage.setItem('cadence.off.' + space, JSON.stringify(d.disabled || []));
    } catch (e) {}
  }
  function loadDoc(space) {
    try {
      const raw = lsRead(LS_KEYS[space]);
      if (raw) {
        return Object.assign(blank(), raw);
      }
    } catch (e) {}
    // its copy is in IndexedDB: a placeholder until Boot has read it (nothing is saved or synced meanwhile)
    if (BIG.has(LS_KEYS[space])) {
      HOLD.on = true;
      HOLD.spaces.add(space);
      return blank();
    }
    if (space === 'life') return null;
    return blank();
  }
  let S = loadDoc(SPACE) || lifeSeed();
  try {
    const ok2 = SPACE === 'work' ? 'life' : 'work';
    if ((localStorage.getItem(LS_KEYS[ok2]) || '').startsWith('idb1:')) {
      BIG.add(LS_KEYS[ok2]);
      HOLD.on = true;
      HOLD.spaces.add(ok2);
    }
  } catch (e) {}
  let OTHER; // the other space's document, loaded when first needed (undefined = not loaded, null = doesn't exist yet)
  function otherDoc() {
    if (OTHER === undefined) OTHER = loadDoc(SPACE === 'work' ? 'life' : 'work');
    return OTHER;
  }
  function docOf(space) {
    return space === SPACE ? S : otherDoc();
  }
  function setDoc(space, d) {
    if (space === SPACE) S = d;
    else OTHER = d;
  }
  function persistDoc(space) {
    const d = docOf(space);
    if (d)
      try {
        lsWrite(LS_KEYS[space], d);
        noteOff(space, d);
      } catch (e) {
        localSaveFailed(e);
      }
  }
  // The browser's own storage has a limit (about 5 MB). If a save here fails, say so once, calmly: with the NAS
  // connected everything is still safe there; without it, this device has stopped keeping changes.
  function localSaveFailed(e) {
    if (localSaveFailed.told) return;
    localSaveFailed.told = true;
    console.warn(APP.name + ': local save failed', e);
    setTimeout(() => {
      let nas = false;
      try {
        nas = !!(Sync.st && Sync.st.init) && navigator.onLine;
      } catch (_) {}
      toast(
        nas
          ? 'This device’s browser storage is full, so it can’t keep its own copy. Your changes are still saved on the NAS.'
          : 'This device’s browser storage is full, so new changes aren’t being kept here. Connect to the NAS, or export a backup from Settings.',
        [],
        { sticky: true }
      );
    }, 400);
  }
  document.documentElement.dataset.space = SPACE;
  const reducedMotion = () =>
    S.settings.motion === 'reduce' ||
    (S.settings.motion !== 'full' && window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches);

  /* storage: localStorage instantly, account sync (artifact db) when available */
  /* ---- settings that follow you: these browser-saved settings are mirrored to the NAS (last write wins), so the
   weather town, Christmas, typing effects, focus timer, energy check-in, podcast spots… are the same on every device ---- */
  const Prefs = (() => {
    const KEYS = new Set([
      'cadence.weather',
      'cadence.typing',
      'cadence.xmas',
      'cadence.focus',
      'cadence.energy',
      'cadence.podpos',
      'cadence.sheep',
      'cadence.orbit',
      'cadence.moves',
      'cadence.donelist',
      'cadence.grandma',
      'cadence.kind',
      'cadence.areas',
      'cadence.pins',
      'cadence.havoc'
    ]);
    const sync = k => KEYS.has(k) || /^cadence\.pins\./.test(k);
    const LS = window.localStorage,
      set0 = Storage.prototype.setItem,
      del0 = Storage.prototype.removeItem;
    const ats = () => {
      try {
        return JSON.parse(LS.getItem('cadence.prefs.at') || '{}');
      } catch (e) {
        return {};
      }
    };
    let out = {},
      t = 0,
      on = false;
    const queue = (k, v) => {
      const a = ats();
      a[k] = Date.now();
      set0.call(LS, 'cadence.prefs.at', JSON.stringify(a));
      out[k] = { v, at: a[k] };
      clearTimeout(t);
      t = setTimeout(flush, 800);
    };
    async function flush() {
      if (!on || !Object.keys(out).length) return;
      const body = out;
      out = {};
      try {
        await fetch('api/prefs?tab=' + TAB_ID, { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
      } catch (e) {
        Object.assign(out, body);
      }
    }
    Storage.prototype.setItem = function (k, v) {
      set0.call(this, k, v);
      if (this === LS && sync(k)) queue(k, String(v));
    };
    Storage.prototype.removeItem = function (k) {
      del0.call(this, k);
      if (this === LS && sync(k)) queue(k, null);
    };
    async function pull() {
      if (!on) return;
      let d;
      try {
        d = await (await fetch('api/prefs', { cache: 'no-store' })).json();
      } catch (e) {
        return;
      }
      const a = ats();
      let changed = false;
      for (const [k, x] of Object.entries(d || {})) {
        if (!sync(k) || (a[k] || 0) >= x.at) continue;
        a[k] = x.at;
        changed = true;
        x.v == null ? del0.call(LS, k) : set0.call(LS, k, x.v);
      }
      // anything set here before the NAS knew about it goes up
      for (const k of Object.keys(a)) if (sync(k) && (!d[k] || d[k].at < a[k])) out[k] = { v: LS.getItem(k), at: a[k] };
      set0.call(LS, 'cadence.prefs.at', JSON.stringify(a));
      flush();
      if (changed) {
        rebuildPlugins();
        render();
      }
    }
    return {
      start() {
        on = true;
        pull();
        setInterval(pull, 120000);
        document.addEventListener('visibilitychange', () => {
          if (!document.hidden) pull();
        });
      },
      pull,
      flush
    };
  })();
  /* One shared see-through effects layer, built on the Elements engine (vendor/elements-engine.js): Christmas snow and
   lights, typing fire, the sand jar and the weather all live in it. CadenceFX.world() loads the engine once and resolves
   to the layer (or null with reduced motion); each user says what it needs with world.set({...}) / spawn / heatAt. */
  window.CadenceFX = (() => {
    let p = null;
    const wants = {};
    // the layer rebuilds itself when the window is resized: put back what everyone asked for
    addEventListener('elements:ready', e => {
      if (p && e.detail && e.detail.world === window.__fx) window.CadenceFX.want('_', null);
    });
    const load = () =>
      new Promise((res, rej) => {
        if (window.ElementsWorld) return res();
        const s = document.createElement('script');
        s.src = 'vendor/elements-engine.js';
        s.onload = res;
        s.onerror = () => rej(new Error('effects engine missing'));
        document.head.appendChild(s);
      });
    return {
      world() {
        if (matchMedia('(prefers-reduced-motion: reduce)').matches) return Promise.resolve(null);
        return (p =
          p ||
          load()
            .then(() => {
              const w = window.ElementsWorld.create({
                kind: 'ambient',
                cell: 3,
                floor: false,
                z: 60,
                hidden: () => !!document.querySelector('#scrim.open, #elements-host')
              });
              w.start();
              window.__fx = w;
              return w;
            })
            .catch(() => {
              p = null;
              return null;
            }));
      },
      // several plugins can want snow, rain or lights at once: each says what it wants under its own key, the layer gets
      // the combination (snow if anyone wants it, the heaviest rain, the lights from whoever hangs them, the weather's wind)
      wanted: () => JSON.parse(JSON.stringify(wants)), // what each plugin asked for (tests, debugging)
      want(key, o) {
        if (o) wants[key] = o;
        else delete wants[key];
        return this.world().then(w => {
          if (!w) return null;
          const m = { snow: false, everywhere: false, rain: 0, storm: false, lights: null, palette: 'classic', wind: 0.3 };
          for (const v of Object.values(wants)) {
            if (v.snow) m.snow = true;
            if (v.everywhere) m.everywhere = true;
            if ((v.rain || 0) > m.rain) m.rain = v.rain;
            if (v.storm) m.storm = true;
            if (v.lights) {
              m.lights = v.lights;
              m.palette = v.palette || m.palette;
            }
            if ('wind' in v) m.wind = v.wind;
          }
          w.set(m);
          return w;
        });
      }
    };
  })();
  const Store = {
    ref: null,
    busy: false,
    again: false,
    status: 'local',
    timer: null,
    async init() {
      if (!window.claude || !window.claude.use) {
        return this.initServer();
      }
      try {
        const [db, user] = await Promise.all([claude.use('db'), claude.use('user')]);
        if (!db || !user) return;
        const id = await user.id();
        if (!id) return;
        this.ref = db.collection('data/users/' + id).doc('app');
        let first = true;
        const t = setTimeout(() => {
          if (first) {
            this.setStatus('local');
          }
        }, 10000);
        this.ref.onSnapshot(
          snap => {
            if (snap.metadata && snap.metadata.hasPendingWrites) return;
            clearTimeout(t);
            const d = snap.exists ? snap.data() : null;
            if (
              d &&
              d.json &&
              ((d.updatedAt || 0) > (S.updatedAt || 0) || (first && !S.tasks.length && !S.clients.length && !S.meetings.length))
            ) {
              try {
                S = Object.assign(blank(), JSON.parse(d.json));
                persistLocal();
                rebuildPlugins();
                render();
              } catch (e) {
                console.error(e);
              }
            } else if (first && (!d || (d.updatedAt || 0) < (S.updatedAt || 0)) && S.updatedAt) {
              this.push();
            }
            first = false;
            this.setStatus('synced');
          },
          err => {
            clearTimeout(t);
            console.warn('db', err);
            this.setStatus('local');
          }
        );
      } catch (e) {
        console.warn(e);
      }
    },
    /* self-hosted mode (Synology / Docker): server.js exposes api/sync (per-record) + api/state (whole document, fallback) + api/ai */
    server: false,
    mode: 'records',
    // opened offline (or the NAS was down): keep looking for it, every 30 s and whenever the device comes back online
    retryServer() {
      if (this.server || this.retrying) return;
      this.retrying = true;
      const again = () => {
        if (this.server) {
          removeEventListener('online', again);
          clearInterval(t);
          return;
        }
        this.initServer();
      };
      const t = setInterval(again, 30000);
      addEventListener('online', again);
    },
    async initServer() {
      if (location.protocol === 'file:' || this.server || this.connecting) return;
      this.connecting = true;
      try {
        const h = await fetch('api/health', { cache: 'no-store' });
        if (!h.ok) return this.retryServer();
        const info = await h.json();
        if (!info.ok) return this.retryServer();
        this.server = true;
        this.health = info;
        render();
        emit('sync', { phase: 'connected', health: info });
        Prefs.start();
        this.mode = info.storage === 'sqlite' ? 'records' : 'doc';
        await this.pull(true);
        Live.start();
        setInterval(() => this.pull(false), 20000);
        document.addEventListener('visibilitychange', () => {
          if (!document.hidden) this.pull(false);
        });
        addEventListener('online', () => this.push());
      } catch (e) {
        console.warn('No ' + APP.name + ' server found, using browser storage', e);
        this.retryServer();
      } finally {
        this.connecting = false;
      }
    },
    async pull(first) {
      if (this.mode === 'doc') return this.pullDoc(first);
      if (this.busy) return;
      const t0 = performance.now();
      emit('sync', { phase: 'pull' });
      try {
        const fresh = first && !Sync.st.init;
        const r = await fetch('api/sync?since=' + (fresh ? 0 : Sync.st.cursor), { cache: 'no-store' });
        if (r.status === 501) {
          this.mode = 'doc';
          return this.pullDoc(first);
        }
        if (!r.ok) throw new Error(r.status);
        const d = await r.json();
        this.latency = Math.round(performance.now() - t0);
        this.lastSyncAt = Date.now();
        if (fresh) Sync.adopt(d);
        else Sync.apply(d, new Map());
        if (Sync.pending()) this.schedule();
        this.setStatus('synced');
        emit('sync', { phase: 'pulled', ms: this.latency, first });
        if (d.conflicts && !Sync.told) {
          Sync.told = true;
          Sync.notify(d.conflicts, true);
        }
      } catch (e) {
        this.setStatus('local');
        emit('sync', { phase: 'error', error: String(e.message || e) });
      }
    },
    setStatus(s) {
      this.status = s;
      const el = $('#sync');
      if (el) {
        el.className = 'sync' + (s === 'synced' ? ' ok' : '');
        el.lastChild.textContent = s === 'synced'
            ? this.server
              ? 'Synced to NAS'
              : 'Synced'
            : 'This browser';
      }
    },
    schedule() {
      if (!this.ref && !this.server) return;
      clearTimeout(this.timer);
      this.timer = setTimeout(() => this.push(), 700);
    },
    async push() {
      if (!this.ref && !this.server) return;
      if (this.server && this.mode === 'records') return this.pushRecords();
      if (LIFE()) return;
      if (this.busy) {
        this.again = true;
        return;
      }
      this.busy = true;
      emit('sync', { phase: 'push' });
      const t0 = performance.now();
      try {
        if (this.server) {
          const r = await fetch('api/state', {
            method: 'PUT',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ json: JSON.stringify(S), updatedAt: S.updatedAt })
          });
          if (r.status === 409) {
            this.busy = false;
            return this.pullDoc(false);
          }
          if (!r.ok) throw new Error('HTTP ' + r.status);
        } else await this.ref.set({ json: JSON.stringify(S), updatedAt: S.updatedAt });
        this.latency = Math.round(performance.now() - t0);
        this.lastSyncAt = Date.now();
        this.setStatus('synced');
        emit('sync', { phase: 'saved', ms: this.latency });
      } catch (e) {
        console.warn('sync failed', e);
        emit('sync', { phase: 'error', error: String(e.message || e) });
        if (e && e.code === 'quota_exceeded') toast('Sync storage is full — archive old tasks in Settings.');
      }
      this.busy = false;
      if (this.again) {
        this.again = false;
        this.push();
      }
    },
    /* per-record sync: send only what changed since the server last confirmed it; the server merges field by field */
    async pushRecords() {
      if (this.busy) {
        this.again = true;
        return;
      }
      if (!Sync.st.init) return this.pull(true);
      const td = performance.now();
      const { changes, sent } = Sync.diff();
      Slow.note('working out what changed for the NAS', performance.now() - td);
      if (!changes.length) return;
      this.busy = true;
      emit('sync', { phase: 'push' });
      const t0 = performance.now();
      try {
        const r = await fetch('api/sync', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ device: Sync.device(), tab: TAB_ID, since: Sync.st.cursor, changes })
        });
        if (r.status === 501) {
          this.mode = 'doc';
          this.busy = false;
          return this.push();
        }
        if (!r.ok) throw new Error('HTTP ' + r.status);
        const d = await r.json();
        Sync.apply(d, sent);
        this.latency = Math.round(performance.now() - t0);
        this.lastSyncAt = Date.now();
        this.setStatus('synced');
        emit('sync', { phase: 'saved', ms: this.latency, records: changes.length });
        if (d.newConflicts && d.newConflicts.length) Sync.notify(d.newConflicts.length);
      } catch (e) {
        console.warn('sync failed', e);
        this.setStatus('local');
        emit('sync', { phase: 'error', error: String(e.message || e) });
      }
      this.busy = false;
      // more edits arrived meanwhile: send them (bounded, so a stubborn record can never spin)
      this.spins = Sync.pending() ? (this.spins || 0) + 1 : 0;
      if (this.again || (this.spins && this.spins < 4)) {
        this.again = false;
        setTimeout(() => this.push(), 50 * (this.spins || 1));
      }
    },
    /* whole-document sync (servers without SQLite) */
    async pullDoc(first) {
      if (LIFE()) return; // whole-document sync (servers without SQLite) only carries Work; Life stays on this device
      const t0 = performance.now();
      emit('sync', { phase: 'pull' });
      try {
        const r = await fetch('api/state', { cache: 'no-store' });
        if (!r.ok) throw new Error(r.status);
        this.latency = Math.round(performance.now() - t0);
        this.lastSyncAt = Date.now();
        const d = await r.json();
        const localEmpty = !S.tasks.length && !S.clients.length && !S.meetings.length;
        if (d && d.json && ((d.updatedAt || 0) > (S.updatedAt || 0) || (first && localEmpty))) {
          S = Object.assign(blank(), JSON.parse(d.json));
          persistLocal();
          rebuildPlugins();
          render();
        } else if (first && (d.updatedAt || 0) < (S.updatedAt || 0)) this.push();
        this.setStatus('synced');
        emit('sync', { phase: 'pulled', ms: this.latency, first });
      } catch (e) {
        this.setStatus('local');
        emit('sync', { phase: 'error', error: String(e.message || e) });
      }
    }
  };

  /* ---------- live sync (user, 2026-11-17): changes from other devices arrive within a second ----------
     The NAS sends "something changed" on GET /api/events (server/lib/live.js) whenever a device saves; we pull then.
     One tab per browser holds that stream (a Web Lock; when it closes, the next tab takes over) and passes each message
     to the other tabs over a BroadcastChannel, so ten open tabs still use one connection. Each tab ignores its own
     changes (TAB_ID). The 20-second check stays as a safety net. Not in the demo. */
  const Live = {
    started: false,
    connected: false,
    ch: null,
    timer: 0,
    start() {
      if (this.started || typeof EventSource === 'undefined') return;
      this.started = true;
      try {
        this.ch = new BroadcastChannel('cadence-live');
        this.ch.onmessage = e => this.got(e.data, false);
      } catch (e) {}
      const hold = () =>
        new Promise(() => {
          const es = new EventSource('api/events');
          es.onopen = () => {
            // (re)connected: catch up on anything missed while the stream was down
            if (this.connected === false && this.everConnected) this.got({ kind: 'sync' }, true);
            this.connected = this.everConnected = true;
          };
          es.onerror = () => {
            this.connected = false;
          };
          es.onmessage = e => {
            let d;
            try {
              d = JSON.parse(e.data);
            } catch (er) {
              return;
            }
            this.got(d, true);
          };
        });
      if (navigator.locks && navigator.locks.request) navigator.locks.request('cadence-live', hold).catch(() => {});
      else hold();
    },
    got(d, fromStream) {
      if (!d || !d.kind) return;
      if (fromStream && this.ch) this.ch.postMessage(d);
      if (d.tab && d.tab === TAB_ID) return; // our own change
      clearTimeout(this.timer);
      this.timer = setTimeout(() => {
        if (d.kind === 'prefs') Prefs.pull();
        else Store.pull(false);
      }, 120);
    }
  };

  /* ---------- per-record sync state (survives reloads, so offline edits are sent later) ---------- */
  // a record's fingerprint (2026-11-19): the sync state used to keep a full copy of every record's text just to see
  // whether it changed; a 64-bit hash plus the length does the same and keeps the sync state small. Old full copies
  // are turned into fingerprints when it's read, so nothing is sent again.
  const fp = str => {
    if (str == null) return null;
    let h1 = 0xdeadbeef, h2 = 0x41c6ce57;
    for (let i = 0; i < str.length; i++) {
      const c = str.charCodeAt(i);
      h1 = Math.imul(h1 ^ c, 2654435761);
      h2 = Math.imul(h2 ^ c, 1597334677);
    }
    h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
    h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
    return (h2 >>> 0).toString(36) + (h1 >>> 0).toString(36) + ':' + str.length;
  };
  const FP_RE = /^[0-9a-z]+:\d+$/;
  const fpRecs = recs => {
    for (const r of Object.values(recs || {})) if (r && typeof r.h === 'string' && !FP_RE.test(r.h)) r.h = fp(r.h);
    return recs;
  };
  const Sync = {
    KEY: LS_KEY + '.sync',
    ARR: { task: 'tasks', client: 'clients', meeting: 'meetings' },
    told: false,
    st: (() => {
      try {
        const v = lsRead(LS_KEY + '.sync');
        if (!v && BIG.has(LS_KEY + '.sync')) {
          HOLD.on = true;
          HOLD.sync = true;
        }
        const st = Object.assign({ init: false, cursor: 0, recs: {}, dirty: {} }, v || {});
        fpRecs(st.recs);
        return st;
      } catch (e) {
        return { init: false, cursor: 0, recs: {}, dirty: {} };
      }
    })(),
    save() {
      try {
        lsWrite(this.KEY, this.st);
      } catch (e) {
        localSaveFailed(e);
      }
    },
    k: (kind, id) => kind + '\u0000' + id,
    device() {
      let d = '';
      try {
        d = localStorage.getItem('cadence.device') || '';
      } catch (e) {}
      if (d) return d;
      const ua = navigator.userAgent,
        os = /iPhone/.test(ua)
          ? 'iPhone'
          : /iPad/.test(ua)
            ? 'iPad'
            : /Android/.test(ua)
              ? 'Android'
              : /Mac/.test(ua)
                ? 'Mac'
                : /Windows/.test(ua)
                  ? 'Windows'
                  : /Linux/.test(ua)
                    ? 'Linux'
                    : 'Device';
      const br = /Edg\//.test(ua)
        ? 'Edge'
        : /Firefox\//.test(ua)
          ? 'Firefox'
          : /Chrome\//.test(ua)
            ? 'Chrome'
            : /Safari\//.test(ua)
              ? 'Safari'
              : 'Browser';
      return os + ' · ' + br;
    },
    // the local state as records (same split as the server), for both spaces; Life's plugin/doc ids carry a 'life:' prefix
    local() {
      const m = new Map();
      for (const space of ['work', 'life']) {
        const D = docOf(space);
        if (!D) continue;
        const pre = space === 'life' ? 'life:' : '';
        for (const [kind, key] of Object.entries(this.ARR))
          (D[key] || []).forEach((x, i) => {
            if (x && x.id != null) m.set(this.k(kind, x.id), { kind, id: String(x.id), data: x, pos: i, space, h: fp(JSON.stringify(x)) });
          });
        for (const [pid, d] of Object.entries(D.pluginData || {}))
          m.set(this.k('plugin', pre + pid), { kind: 'plugin', id: pre + pid, data: d, space, h: fp(JSON.stringify(d)) });
        const root = {};
        for (const [k, v] of Object.entries(D)) if (!['tasks', 'clients', 'meetings', 'pluginData', 'updatedAt'].includes(k)) root[k] = v;
        m.set(this.k('doc', pre + 'root'), { kind: 'doc', id: pre + 'root', data: root, space, h: fp(JSON.stringify(root)) });
      }
      return m;
    },
    diff() {
      const local = this.local(),
        now = Date.now(),
        changes = [],
        sent = new Map(),
        st = this.st;
      for (const [k, r] of local) {
        const s = st.recs[k];
        if (s && !s.deleted && s.h === r.h) continue;
        st.dirty[k] = st.dirty[k] || now;
        changes.push({
          kind: r.kind,
          id: r.id,
          space: r.space,
          data: r.data,
          pos: s ? undefined : r.pos,
          baseRev: s ? s.rev : 0,
          at: st.dirty[k]
        });
        sent.set(k, r.h);
      }
      for (const [k, s] of Object.entries(st.recs)) {
        if (s.deleted || local.has(k)) continue;
        st.dirty[k] = st.dirty[k] || now;
        const [kind, id] = k.split('\u0000');
        changes.push({ kind, id, space: s.space || (/^life:/.test(id) ? 'life' : 'work'), deleted: true, baseRev: s.rev, at: st.dirty[k] });
        sent.set(k, null);
      }
      this.save();
      return { changes, sent };
    },
    pending() {
      const local = this.local();
      for (const [k, r] of local) {
        const s = this.st.recs[k];
        if (!s || s.deleted || s.h !== r.h) return true;
      }
      return Object.entries(this.st.recs).some(([k, s]) => !s.deleted && !local.has(k));
    },
    spaceOf: rec => rec.space || (/^life:/.test(rec.id) ? 'life' : 'work'),
    // put one server record into its space's document (creating Life if another device started it)
    put(rec, D) {
      const space = this.spaceOf(rec);
      if (!D) {
        D = docOf(space);
        if (!D) {
          D = Object.assign(blank(), {});
          setDoc(space, D);
        }
      }
      const key = this.ARR[rec.kind],
        id = rec.id.replace(/^life:/, '');
      if (key) {
        const arr = D[key] || (D[key] = []),
          i = arr.findIndex(x => String(x.id) === rec.id);
        if (rec.deleted) {
          if (i > -1) arr.splice(i, 1);
        } else if (i > -1) arr[i] = rec.data;
        else arr.splice(Math.min(rec.pos != null ? rec.pos : arr.length, arr.length), 0, rec.data);
      } else if (rec.kind === 'plugin') {
        D.pluginData = D.pluginData || {};
        if (rec.deleted) delete D.pluginData[id];
        else D.pluginData[id] = rec.data;
      } else if (rec.kind === 'doc' && !rec.deleted && rec.data && typeof rec.data === 'object') Object.assign(D, rec.data);
      return space;
    },
    // merge server records into local state; `sent` = what this device just sent (key -> json, null = deleted)
    apply(d, sent) {
      const local = this.local(),
        st = this.st,
        touched = new Set();
      let any = false,
        structural = false;
      for (const rec of d.records || []) {
        const k = this.k(rec.kind, rec.id),
          h = fp(JSON.stringify(rec.data)),
          l = local.get(k),
          s = st.recs[k];
        const localH = l ? l.h : null;
        if (sent.has(k)) {
          st.recs[k] = { rev: rec.rev, h, deleted: !!rec.deleted, space: this.spaceOf(rec) };
          if (localH === sent.get(k)) {
            delete st.dirty[k];
            if (localH !== h || !!rec.deleted !== !l) {
              const sp = this.put(rec);
              touched.add(sp);
              if (sp === SPACE) {
                any = true;
                structural = structural || rec.kind === 'doc' || rec.kind === 'plugin';
              }
            }
          }
          // else: edited again while this was in flight: keep the local edit, it goes out next with the new base
        } else {
          const dirty = s ? (s.deleted ? !!l : localH !== s.h) : !!l;
          if (dirty) continue; // local edits waiting: the server merges them on the next push
          st.recs[k] = { rev: rec.rev, h, deleted: !!rec.deleted, space: this.spaceOf(rec) };
          if (localH !== h || !!rec.deleted !== !l) {
            const sp = this.put(rec);
            touched.add(sp);
            if (sp === SPACE) {
              any = true;
              structural = structural || rec.kind === 'doc' || rec.kind === 'plugin';
            }
          }
        }
      }
      // changes the server accepted without needing a new revision (already identical) count as synced too
      const back = new Set((d.records || []).map(r => this.k(r.kind, r.id)));
      for (const [k, h] of sent) {
        if (back.has(k)) continue;
        const s = st.recs[k],
          l = local.get(k);
        if ((l ? l.h : null) !== h) continue;
        if (h === null) {
          if (s) s.deleted = true;
        } else st.recs[k] = { rev: s ? s.rev : 0, h, deleted: false, space: l ? l.space : s && s.space };
        delete st.dirty[k];
      }
      st.cursor = Math.max(st.cursor || 0, d.cursor || 0);
      this.save();
      for (const sp of touched) if (sp !== SPACE) persistDoc(sp);
      if (any) {
        persistLocal();
        if (structural) rebuildPlugins();
        render();
      }
    },
    // first sync of this device: adopt the server's copy, unless this device has newer unsynced work (pre-upgrade)
    adopt(d) {
      const st = this.st,
        recs = d.records || [];
      const W = docOf('work'),
        localHas = W && (W.tasks.length || W.clients.length || W.meetings.length);
      const localNewer = localHas && (W.updatedAt || 0) > (d.docUpdatedAt || 0);
      st.recs = {};
      st.dirty = {};
      for (const rec of recs)
        st.recs[this.k(rec.kind, rec.id)] = { rev: rec.rev, h: fp(JSON.stringify(rec.data)), deleted: !!rec.deleted, space: this.spaceOf(rec) };
      st.cursor = d.cursor || 0;
      st.init = true;
      if (!recs.length) {
        this.save();
        return;
      } // empty server: everything local goes up on the next push
      const fresh = { work: Object.assign(blank(), { pluginData: {} }), life: null };
      for (const r of recs.filter(r => !r.deleted).sort((a, b) => (a.pos || 0) - (b.pos || 0) || a.rev - b.rev)) {
        const sp = this.spaceOf(r);
        if (sp === 'life' && !fresh.life) fresh.life = Object.assign(blank(), { pluginData: {} });
        this.put(r, fresh[sp]);
      }
      fresh.work.updatedAt = d.docUpdatedAt || Date.now();
      if (!localNewer) setDoc('work', fresh.work); // otherwise this device's newer Work is pushed
      if (fresh.life) setDoc('life', fresh.life); // a Life made only on this device (not on the server yet) is kept and pushed
      if (SPACE === 'life' && !docOf('life')) setDoc('life', lifeSeed());
      persistDoc('work');
      persistDoc('life');
      this.save();
      rebuildPlugins();
      render();
    },
    notify(n, quiet) {
      if (!n) return;
      const msg = n === 1 ? '1 change clashed with another device' : `${n} changes clashed with other devices`;
      const show = window.CadenceIsland && enabled('island') ? o => window.CadenceIsland.show(o) : o => toast(o.title, o.actions);
      show({
        icon: '⇄',
        color: '#f5a524',
        title: msg,
        sub: quiet ? 'Newest edits were kept' : 'Kept the newest. Review?',
        actions: [{ label: 'Review', run: () => openConflicts() }],
        ms: 9000
      });
    }
  };

  /* ---------- clash review: both versions side by side, keep either ---------- */
  const FIELD_NAMES = {
    assignedAt: 'Handed over',
    stage: 'Progress',
    log: 'Steps',
    title: 'Title',
    dueDate: 'Due date',
    dueTime: 'Due time',
    priority: 'Priority',
    notes: 'Notes',
    owner: 'Who owes it',
    assignee: 'Assignee',
    tags: 'Tags',
    done: 'Done',
    clientId: 'Client',
    repeat: 'Repeat',
    name: 'Name',
    status: 'Status',
    settings: 'Settings',
    disabled: 'Plugins switched off',
    userPlugins: 'Your plugins',
    '(deleted)': 'Deleted on one device',
    order: 'Position'
  };
  function conflictValue(c, v) {
    if (c.field === '(deleted)') return v === 'deleted' ? 'Deleted' : 'Kept';
    if (v == null || v === '') return '<span class="muted">(empty)</span>';
    if (typeof v === 'object') return `<code style="font-size:11px">${esc(JSON.stringify(v).slice(0, 160))}</code>`;
    return esc(String(v));
  }
  async function openConflicts() {
    let list = [];
    try {
      list = (await (await fetch('api/conflicts', { cache: 'no-store' })).json()).conflicts || [];
    } catch (e) {
      return toast('Could not load clashes');
    }
    if (!list.length) {
      closeModal();
      return toast('No clashes to review');
    }
    const when = t => (t ? new Date(t).toLocaleString([], { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' }) : '');
    openModalHTML(
      'Sync clashes',
      `<p class="muted" style="margin:0 0 12px;font-size:13px">These were changed on two devices at once. The newest edit was kept; pick the other one if that's the right one.</p>
    <div class="cf-list">${list
      .map(c => {
        const live = Sync.ARR[c.kind] && (S[Sync.ARR[c.kind]] || []).find(x => String(x.id) === c.id);
        return `<div class="cf" data-cid="${c.cid}"><div class="cf-h"><b>${esc((live && (live.title || live.name)) || c.title || c.kind)}</b><span>${esc(FIELD_NAMES[c.field] || c.field)}</span></div>
      <div class="cf-row"><div class="cf-opt on"><small>Kept · ${esc(c.keptDevice || 'a device')} · ${esc(when(c.keptAt))}</small><div>${conflictValue(c, c.kept)}</div><button class="btn" data-keep="kept">Keep this</button></div>
      <div class="cf-opt"><small>${esc(c.otherDevice || 'a device')} · ${esc(when(c.otherAt))}</small><div>${conflictValue(c, c.other)}</div><button class="btn" data-keep="other">Use this instead</button></div></div></div>`;
      })
      .join('')}</div>`,
      `<button class="btn" id="cf-all">Keep everything as it is</button><button class="btn primary" data-act="close-modal">Done</button>`,
      'wide'
    );
    const resolve = async ids => {
      try {
        await fetch('api/conflicts/resolve', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ cid: ids })
        });
      } catch (e) {}
    };
    $$('.cf').forEach(el =>
      el.querySelectorAll('[data-keep]').forEach(
        b =>
          (b.onclick = async () => {
            const c = list.find(x => x.cid === +el.dataset.cid);
            if (b.dataset.keep === 'other') useConflictValue(c);
            await resolve([c.cid]);
            el.classList.add('done');
            setTimeout(() => {
              el.remove();
              if (!$$('.cf').length) {
                closeModal();
                toast('All clashes sorted');
              }
            }, 250);
          })
      )
    );
    $('#cf-all').onclick = async () => {
      await resolve(list.map(c => c.cid));
      closeModal();
      toast('Kept the newest everywhere');
    };
  }
  function useConflictValue(c) {
    const key = Sync.ARR[c.kind];
    if (c.field === '(deleted)') {
      if (c.other === 'deleted') {
        if (key) {
          S[key] = S[key].filter(x => String(x.id) !== c.id);
        }
      }
    } else if (key) {
      const x = S[key].find(r => String(r.id) === c.id);
      if (x) {
        if (c.other === null || c.other === undefined) delete x[c.field];
        else x[c.field] = c.other;
      }
    } else if (c.kind === 'plugin') {
      const d = S.pluginData[c.id];
      if (d && typeof d === 'object') d[c.field] = c.other;
    } else if (c.kind === 'doc') {
      S[c.field] = c.other;
    }
    save();
    rebuildPlugins();
    render();
  }
  function persistLocal() {
    const t0 = performance.now();
    try {
      lsWrite(LS_KEYS[SPACE], S);
      noteOff(SPACE, S);
    } catch (e) {
      localSaveFailed(e);
    }
    Slow.note('saving on this device', performance.now() - t0);
  }
  // an edit's own save waits a moment (2026-11-19: "the saving locks things up"): the click, the typing and the redraw
  // happen first, and a run of quick edits is written once. Written at once when the page is hidden or closed, before
  // switching space, and by anything that calls persistLocal() itself. Sync to the NAS reads memory, so it's unaffected.
  // Small spaces save in a few ms, so they're still written straight away; only once a save has taken longer than
  // 12 ms does the wait kick in.
  const LocalQ = {
    t: 0,
    ms: 0,
    docs: new Map(),
    add() {
      this.docs.set(SPACE, S);
      clearTimeout(this.t);
      if (this.ms <= 12 && !BIG.has(LS_KEYS[SPACE])) return this.flush();
      this.t = setTimeout(() => this.flush(), 250);
    },
    flush() {
      clearTimeout(this.t);
      if (!this.docs.size) return;
      const t0 = performance.now();
      for (const [sp, d] of this.docs) {
        try {
          lsWrite(LS_KEYS[sp], d);
          noteOff(sp, d);
        } catch (e) {
          localSaveFailed(e);
        }
      }
      this.docs.clear();
      this.ms = performance.now() - t0;
      Slow.note('saving on this device', this.ms);
    }
  };
  addEventListener('pagehide', () => LocalQ.flush());
  document.addEventListener('visibilitychange', () => { if (document.hidden) LocalQ.flush(); });
  function save() {
    S.updatedAt = Date.now();
    LocalQ.add();
    Store.schedule();
  }

  /* ---------- model ops ---------- */
  const logoDomain = x => { if (!x) return ''; let h = String(x).trim(); try { if (/^[a-z]+:\/\//i.test(h)) h = new URL(h).hostname; } catch (e) { return ''; } return h.replace(/^www\./i, '').toLowerCase().replace(/[^a-z0-9.-]/g, ''); };
  const logoHtml = (site, o = {}) => {
    const d = logoDomain(site), fav = d && /\./.test(d) ? faviconUrl(d) : '';
    const own = o.img && /^https?:\/\//i.test(o.img) ? (Store.server ? 'api/logo?u=' + encodeURIComponent(o.img) : o.img) : '';
    const src = own || fav; if (!src) return '';
    const sz = +o.size || 16;
    return `<img class="cx-logo${o.cls ? ' ' + esc(o.cls) : ''}" src="${esc(src)}" ${own && fav ? `data-fb="${esc(fav)}" ` : ''}alt="" width="${sz}" height="${sz}" loading="lazy" decoding="async" onerror="if(this.dataset.fb){this.src=this.dataset.fb;this.dataset.fb=''}else this.remove()">`;
  };
  const faviconUrl = (d, v) =>
    Store.server
      ? 'api/favicon?d=' + encodeURIComponent(d) + (v ? '&v=' + v : '')
      : 'https://www.google.com/s2/favicons?sz=128&domain=' + encodeURIComponent(d);


  /* =========================================================
   Plugin host
   ========================================================= */
  const Reg = {
    defs: [],
    commands: [],
    searchers: [],
    recents: [],
    views: [],
    listeners: [],
    settingsPanels: []
  };
  function spaceOk(pid) {
    const d = Reg.defs.find(x => x.id === pid);
    return !d || !d.spaces || d.spaces.includes(SPACE);
  }
  function enabled(pid) {
    return !S.disabled.includes(pid) && spaceOk(pid);
  }
  function icon(name, cls = '') {
    const d = window.LUCIDE && window.LUCIDE[name];
    return d ? `<svg class="lu ${cls}" viewBox="0 0 24 24" aria-hidden="true">${d}</svg>` : '';
  }
  function icon(name, cls = '') {
    const d = window.LUCIDE && window.LUCIDE[name];
    return d ? `<svg class="lu ${cls}" viewBox="0 0 24 24" aria-hidden="true">${d}</svg>` : '';
  }
  const EMOJI_ICONS = {
    '↩️': 'undo-2',
    '💿': 'disc-3',
    '🎧': 'headphones',
    '📻': 'radio',
    '🎼': 'list-music',
    '🛤': 'route',
    '⏱': 'clock',
    '🙈': 'eye-off',
    '🎵': 'music',
    '👤': 'user',
    '🗓': 'calendar-days',
    '🧺': 'shopping-basket',
    '🎤': 'mic-vocal',
    '🎼': 'list-music',
    '✦': 'sparkles',
    '⛺': 'tent',
    '✈': 'plane',
    '❤️': 'heart',
    '❤': 'heart',
    '📥': 'inbox',
    '⬇️': 'download',
    '⬇': 'download',
    '🍳': 'cooking-pot',
    '🎬': 'film',
    '🎮': 'gamepad-2',
    '📍': 'map-pin',
    '🔁': 'repeat',
    '👵': 'user',
    '💵': 'banknote',
    '🗺️': 'map',
    '🐟': 'fish',
    '📡': 'radar',
    '🪴': 'sprout',
    '⏪': 'rewind',
    '🎲': 'dices',
    '💀': 'skull',
    '⚔️': 'swords',
    '⏱️': 'timer',
    '🪐': 'orbit',
    '🕓': 'clock-4',
    '◉': 'circle-dot',
    '▦': 'layout-grid',
    '◇': 'diamond',
    '◖': 'palette',
    '◐': 'palette',
    '◑': 'palette',
    '◒': 'palette',
    '◓': 'palette',
    '☰': 'menu',
    '🏠': 'house',
    '💚': 'heart-pulse',
    '💰': 'piggy-bank',
    '🛠️': 'wrench',
    '💻': 'laptop',
    '🏭': 'factory',
    '🩺': 'stethoscope',
    '⚖️': 'scale',
    '💼': 'briefcase',
    '🛡️': 'shield',
    '🏗️': 'construction',
    '🛍️': 'shopping-bag',
    '🚚': 'truck',
    '🎓': 'graduation-cap',
    '🤝': 'handshake',
    '🏨': 'hotel',
    '📣': 'megaphone',
    '⚡': 'zap',
    '🚗': 'car',
    '🏢': 'building-2',
    '↗': 'arrow-up-right',
    '⚙': 'cog',
    '🎯': 'target',
    '🎉': 'party-popper',
    '📌': 'pin',
    '⚠': 'triangle-alert',
    '🔔': 'bell',
    '✉': 'mail',
    '▶': 'play',
    '⏳': 'hourglass',
    '⏰': 'alarm-clock',
    '🗓️': 'calendar-days',
    '🌿': 'leaf',
    '☀': 'sun',
    '👋': 'hand',
    '👍': 'thumbs-up',
    '⚽': 'volleyball',
    '🍳': 'cooking-pot',
    '🧺': 'shirt',
    '🌱': 'sprout',
    '🐶': 'dog',
    '✈️': 'plane',
    '🎨': 'palette',
    '📚': 'library-big',
    '👶': 'baby',
    '🎵': 'music',
    '🏃': 'footprints',
    '🛒': 'shopping-cart',
    '🧘': 'flower-2',
    '🎁': 'gift',
    '🚀': 'rocket',
    '📦': 'package',
    '🧪': 'flask-conical',
    '🧭': 'compass',
    '💡': 'lightbulb',
    '🧰': 'toolbox',
    '⚙️': 'cog',
    '🗂️': 'folder-kanban',
    '☑': 'square-check',
    '✔': 'check',
    '↔': 'arrow-left-right',
    '✨': 'sparkles',
    '📅': 'calendar',
    '📝': 'notebook-pen',
    '🔒': 'lock',
    '🎫': 'ticket',
    '👻': 'ghost',
    '💥': 'zap',
    '🏡': 'house',
    '🏘️': 'building',
    '🛋️': 'sofa',
    '🔑': 'key-round',
    '📄': 'file-text',
    '❄️': 'snowflake',
    '🌦️': 'cloud-sun-rain',
    '☀️': 'sun',
    '🔥': 'flame',
    '♻️': 'recycle',
    '♨️': 'heater',
    '🤷': 'circle-help',
    '🪟': 'app-window',
    '🌬️': 'wind',
    '🌀': 'fan',
    '💧': 'droplet',
    '🪵': 'tree-pine',
    '🛢️': 'cylinder',
    '🚰': 'glass-water',
    '🌊': 'waves',
    '🧂': 'package-2',
    '🧊': 'box',
    '🪣': 'paint-bucket',
    '🚽': 'toilet',
    '🏊': 'waves-ladder',
    '🚨': 'siren',
    '🧯': 'fire-extinguisher',
    '🍽️': 'utensils',
    '🛞': 'life-buoy',
    '🧾': 'receipt',
    '☕': 'coffee',
    '🔗': 'link',
    '🗡️': 'sword',
    '💎': 'gem',
    '🏔️': 'mountain-snow',
    '⭐': 'star',
    '🌟': 'star',
    '🧹': 'brush-cleaning',
    '📭': 'mailbox',
    '🏆': 'trophy',
    '👑': 'crown',
    '🌳': 'trees',
    '🌸': 'flower',
    '🌻': 'flower-2',
    '🫐': 'cherry',
    '🖼️': 'image',
    '🧩': 'puzzle',
    '🖌': 'paintbrush',
    '📈': 'trending-up',
    '📉': 'trending-down',
    '📊': 'chart-line',
    '▫': 'square',
    '🚧': 'construction'
  };
  const EMO_RE = /\p{Extended_Pictographic}(?:\uFE0F|\u200D\p{Extended_Pictographic}|\p{Emoji_Modifier})*|[✦◉▦◇◖◐◑◒◓☰]/gu;
  function icon(name, cls = '') {
    const d = window.LUCIDE && window.LUCIDE[name];
    return d ? `<svg class="lu ${cls}" viewBox="0 0 24 24" aria-hidden="true">${d}</svg>` : '';
  }
  const iconFor = e =>
    EMOJI_ICONS[e] || EMOJI_ICONS[e.replace(/\uFE0F/g, '')] || EMOJI_ICONS[e + '\uFE0F'] || EMOJI_ICONS[e.replace(/\u200D[\s\S]*/, '')];
  const Deemoji = (() => {
    const ATTRS = ['title', 'placeholder', 'aria-label'];
    const skip = n => {
      const p = n.parentElement;
      return !p || p.closest('script,style,textarea,svg,[contenteditable="true"],.keep-emoji');
    };
    const fix = node => {
      if (node.nodeType === 3) {
        const t = node.nodeValue;
        if (!t || !EMO_RE.test(t)) return;
        EMO_RE.lastIndex = 0;
        if (skip(node)) return;
        const frag = document.createDocumentFragment();
        let last = 0,
          m,
          any = false;
        while ((m = EMO_RE.exec(t))) {
          // one with a matching Lucide icon becomes the icon; any other emoji is left out (user, 2026-11-18: "all emojis")
          const n = iconFor(m[0]);
          any = true;
          if (m.index > last) frag.appendChild(document.createTextNode(t.slice(last, m.index)));
          if (n) {
            const sp = document.createElement('span');
            sp.className = 'lu-w';
            sp.innerHTML = icon(n);
            frag.appendChild(sp);
          }
          last = m.index + m[0].length;
          if (!n && t[last] === ' ') last++;
          if (t[last] === ' ' && t[last + 1] === ' ') last++;
        }
        EMO_RE.lastIndex = 0;
        if (!any) return;
        if (last < t.length) frag.appendChild(document.createTextNode(t.slice(last)));
        node.parentNode.replaceChild(frag, node);
        return;
      }
      if (node.nodeType !== 1 || node.matches('script,style,textarea,svg,canvas')) return;
      // words in tooltips, placeholders and screen-reader labels can't hold an icon: the emoji just goes (user, 2026-11-18: "all emojis")
      const attrs = el => { for (const a of ATTRS) { const v = el.getAttribute(a); if (v && EMO_RE.test(v)) { EMO_RE.lastIndex = 0; el.setAttribute(a, v.replace(EMO_RE, '').replace(/\s{2,}/g, ' ').trim()); } EMO_RE.lastIndex = 0; } };
      if (!node.closest('.keep-emoji')) { attrs(node); node.querySelectorAll('[title],[placeholder],[aria-label]').forEach(attrs); }
      const w = document.createTreeWalker(node, NodeFilter.SHOW_TEXT),
        list = [];
      let n;
      while ((n = w.nextNode()))
        if (EMO_RE.test(n.nodeValue)) {
          EMO_RE.lastIndex = 0;
          list.push(n);
        } else EMO_RE.lastIndex = 0;
      list.forEach(fix);
    };
    let queue = new Set(),
      sched = false;
    const flush = () => {
      sched = false;
      const q = queue;
      queue = new Set();
      q.forEach(x => x.isConnected && fix(x));
    };
    const mo = new MutationObserver(ms => {
      for (const m of ms) {
        if (m.type === 'characterData') queue.add(m.target);
        else if (m.type === 'attributes') queue.add(m.target);
        else m.addedNodes.forEach(x => queue.add(x));
      }
      if (!sched) {
        sched = true;
        queueMicrotask(flush);
      }
    });
    const start = () => {
      fix(document.documentElement);
      mo.observe(document.documentElement, { childList: true, subtree: true, characterData: true, attributes: true, attributeFilter: ATTRS });
      const tt = () => { if (EMO_RE.test(document.title)) { EMO_RE.lastIndex = 0; document.title = document.title.replace(EMO_RE, '').replace(/\s{2,}/g, ' ').trim(); } EMO_RE.lastIndex = 0; };
      tt(); const te = document.querySelector('title'); if (te) new MutationObserver(tt).observe(te, { childList: true, characterData: true, subtree: true });
    };
    if (document.body) start();
    else addEventListener('DOMContentLoaded', start);
    return { fix };
  })();
  /* errors surface instead of failing silently: a toast with the message, and a log you can copy (⌘K → Copy error log) */
  const ErrLog = (() => {
    let list = [];
    try {
      list = JSON.parse(sessionStorage.getItem('cadence.errors') || '[]');
    } catch (e) {}
    const seen = new Set();
    const add = (msg, stack) => {
      msg = String(msg || 'Unknown error').slice(0, 300);
      const e = {
        at: new Date().toISOString(),
        route: location.hash,
        msg,
        stack: String(stack || '')
          .split('\n')
          .slice(0, 6)
          .join('\n')
      };
      list = list.concat([e]).slice(-30);
      try {
        sessionStorage.setItem('cadence.errors', JSON.stringify(list));
      } catch (x) {}
      if (seen.has(msg)) return;
      seen.add(msg);
      try {
        toast(`Something went wrong: ${msg.slice(0, 90)}`, [{ label: 'Copy details', run: () => copy() }]);
      } catch (x) {}
    };
    const text = () =>
      `${APP.name} ${document.querySelector('meta[name=version]')?.content || ''} · ${navigator.userAgent}\n\n` +
      list.map(e => `${e.at} ${e.route}\n${e.msg}\n${e.stack}`).join('\n\n');
    const copy = () => copyText(text());
    addEventListener('error', e => {
      if (e.filename && !/\/(core|plugins\/[\w-]+)\.js/.test(e.filename)) return;
      add(e.message, e.error && e.error.stack);
    });
    addEventListener('unhandledrejection', e => {
      const r = e.reason;
      if (r && /Failed to fetch|NetworkError|aborted/i.test(String(r.message || r))) return;
      add((r && r.message) || r, r && r.stack);
    });
    return { add, list: () => list.slice(), copy, text };
  })();
  window.CadenceErrors = ErrLog;
  /* notifications: everything goes through here so the notification centre (notify.js) sees it all */
  function notify(n) {
    n = Object.assign({ id: uid('n'), at: Date.now(), pid: 'core', title: '', body: '' }, n);
    const handled = Reg.listeners.some(l => l.ev === 'notify');
    emit('notify', n);
    // no notification centre: still show it in the Island
    if (!handled && !n.quiet && window.CadenceIsland)
      window.CadenceIsland.show({ icon: n.icon || '🔔', color: n.color || '', title: n.title, sub: n.body || '' });
    return handled;
  }
  function emit(ev, payload) {
    for (const l of Reg.listeners)
      if (l.ev === ev || l.ev === '*') {
        try {
          l.fn(payload, ev);
        } catch (e) {
          console.error(`[plugin ${l.pid}]`, e);
          ErrLog.add(`[${l.pid}] ${e.message}`, e.stack);
        }
      }
  }
  // Show something at once (2026-11-19): the last copy of a NAS answer saved on this device is handed over straight
  // away (synchronously, so a view can draw it in the same render), then the fresh one when it arrives, only if it
  // changed. Kept in localStorage per address, up to `max` characters (1 MB); errors are quiet when there's a copy.
  function cachedGet(url, onData, o = {}) {
    const key = 'cadence.c.' + url;
    let had = null;
    try { had = localStorage.getItem(key); } catch {}
    if (had) { try { onData(JSON.parse(had), { stale: true }); } catch {} }
    return fetch(url, { cache: 'no-store' }).then(async r => {
      if (!r.ok) throw new Error(String(r.status));
      const text = await r.text();
      if (text !== had) {
        try { if (text.length <= (o.max || 1e6)) localStorage.setItem(key, text); else localStorage.removeItem(key); } catch {}
        onData(JSON.parse(text), { stale: false });
      }
      return JSON.parse(text);
    }).catch(e => { if (had) return JSON.parse(had); throw e; });
  }
  window.CadenceCached = cachedGet;   // the same, for plugin code outside setup()
  // the Work space as it is now, for theme code that reads a setting or a plugin's data (read it, don't change it):
  // big spaces live in IndexedDB, so localStorage may hold only a marker
  window.CadenceWorkDoc = () => (SPACE === 'work' ? S : otherDoc());
  function makeApi(pid) {
    return Object.freeze({
      pluginId: pid,
      on: (ev, fn) => Reg.listeners.push({ pid, ev, fn }),
      commands: { add: c => Reg.commands.push({ ...c, pid }) },
      /* more results in ⌘K: api.search.add(async q => [{ title, k?, run() }]). Asked once you've typed two letters (and
         paused); slow or failing ones are left out. Up to 5 results each, shown after THING's own. */
      search: { add: fn => Reg.searchers.push({ fn, pid }), recent: fn => Reg.recents.push({ fn, pid }) },
      views: { add: v => Reg.views.push({ ...v, pid }) },
      db: { snapshot: () => clone(S) },
      /* the Island, for any plugin — falls back to a plain toast when the Island plugin is off */
      island: (() => {
        const I = () => enabled('island') && window.CadenceIsland;
        const noop = {
          update() {},
          done(p) {
            if (p && p.title) toast(p.title);
          },
          dismiss() {}
        };
        return {
          available: () => !!I(),
          notify: n => notify({ ...n, pid }),
          show: n => {
            if (n && n.title && n.log !== false)
              notify({ pid, title: n.title, body: n.sub || '', icon: n.icon || '', color: n.color || '', quiet: true });
            return I() ? I().show(n) : (toast(n.title + (n.sub ? ' — ' + n.sub : ''), n.actions || []), noop);
          },
          celebrate: n => (I() ? I().celebrate(n) : (toast((n.icon ? n.icon + ' ' : '') + n.title), noop)),
          progress: (key, title, o) => (I() ? I().progress(key, title, o) : noop),
          live: (key, l) => I() && I().live(pid + ':' + key, l),
          clear: key => I() && I().clear(pid + ':' + key)
        };
      })(),
      /* a notification: lands in the notification centre (if enabled), and as a desktop/push notice per its settings.
       api.notify({ title, body?, route?, icon?, tag? }) */
      notify: n => notify({ ...n, pid }),
      /* the Settings button for this plugin (in the plugin browser): api.onSettings(() => openMySettings()) */
      onSettings: fn => {
        Reg.settingsPanels = Reg.settingsPanels.filter(x => x.pid !== pid).concat([{ pid, fn }]);
      },
      plugins: { enabled: id => enabled(id), list: () => Reg.defs.map(d => ({ id: d.id, name: d.name, icon: d.icon || '', enabled: enabled(d.id) })) },
      space: () => SPACE,
      system: () => ({
        space: SPACE,
        mode: Store.server ? 'nas' : Store.ref ? 'claude' : 'local',
        status: Store.status,
        lastSyncAt: Store.lastSyncAt || null,
        latency: Store.latency ?? null,
        health: Store.health || null,
        version: window.Cadence.version,
        plugins: Reg.defs.filter(d => enabled(d.id)).length
      }),
      ui: {
        icon,
        reducedMotion,
        toast,
        ask,
        refreshSide: () => renderSide(),
        colorMode: () => (S.settings.theme === 'dark' ? 'dark' : 'light'),
        openSettings: tab => openSettings(tab),   // e.g. 'connections'
        setColorMode: m => {
          S.settings.theme = m === 'dark' ? 'dark' : 'light';
          save();
          render();
        },
        pointer: () => ({ ...lastPointer }),
        faviconUrl: (d, v) => faviconUrl(d, v),
        /* a site's or service's logo, shown small next to its name (user, 2026-11-16: logos wherever they make sense).
           site: a domain or any address on it; opts.img: the thing's own logo image (fetched and kept by the NAS),
           falling back to the site's icon; opts.size in px (16). Gone quietly if neither exists. */
        logo: (site, opts = {}) => logoHtml(site, opts),
        navigate: r => go(r),
        refresh: () => render(),
        copy: copyText,
        esc,
        modal: openModalHTML,
        close: closeModal,
        currentRoute: () => route(),
        // placeholder outlines for a page or section that's on its way: a title line, then `cards` cards
        skeleton: (cards = 3, label = 'Loading') =>
          `<div class="skel-wrap" role="status" aria-label="${esc(label)}"><div class="skel skel-line" style="width:38%"></div><div class="skel skel-line" style="width:62%"></div>${'<div class="skel skel-card"></div>'.repeat(Math.max(0, cards))}</div>`,
        empty: (title, sub, ic, sm) =>
          `<div class="empty${sm ? ' sm' : ''}">${ic ? `<div class="big">${ic}</div>` : ''}<b>${esc(title)}</b>${sub ? esc(sub) : ''}</div>`
      },
      cached: (url, onData, o) => cachedGet(url, onData, o),
      storage: {
        get: k => (S.pluginData[pid] || {})[k],
        set: (k, v) => {
          (S.pluginData[pid] = S.pluginData[pid] || {})[k] = v;
          save();
        }
      },
      settings: () => clone(S.settings),
      util: { ymd, fmtDate, addDays, todayKey, fromYmd, fmtTime }
    });
  }
  /* plugins whose files were left out of this load because they're switched off everywhere (server/lib/bundle.js):
   they show in Settings → Plugins as placeholders, and their file is fetched the moment one is switched on (here, on
   another device, or by moving to the other space) — the real plugin then registers over its placeholder. */
  const LazyPlugins = (() => {
    const B = window.__cadenceBundle,
      loading = new Set();
    if (B && B.skipped)
      for (const f of B.skipped)
        for (const m of B.plugins[f] || []) Reg.defs.push(Object.assign({}, m, { builtin: true, stub: f, setup() {} }));
    return {
      load(f) {
        if (!B || loading.has(f)) return;
        loading.add(f);
        const s = document.createElement('script');
        s.src = `bundle.js?v=${B.v}&only=${encodeURIComponent(f)}`;
        s.onerror = () => {
          loading.delete(f);
          s.remove();
          toast('That plugin didn’t load. It will try again next time.');
        };
        document.body.appendChild(s);
      },
      get skipped() {
        return (B && B.skipped) || [];
      }
    };
  })();
  function rebuildPlugins() {
    for (const k of ['commands', 'searchers', 'recents', 'views', 'listeners', 'settingsPanels']) Reg[k] = [];
    for (const def of Reg.defs) {
      if (def.stub) {
        if (enabled(def.id)) LazyPlugins.load(def.stub);
        continue;
      }
      if (!enabled(def.id)) continue;
      try {
        def.setup(makeApi(def.id));
      } catch (e) {
        console.error(`Plugin ${def.id} failed`, e);
        ErrLog.add(`Plugin ${def.id} failed to start: ${e.message}`, e.stack);
      }
    }
  }
  let loadingUser = null;
  function registerPlugin(def) {
    if (!def || !def.id || typeof def.setup !== 'function') throw new Error('Plugin needs { id, name, setup(api) }');
    if (loadingUser != null) def = Object.assign({}, def, { userCode: loadingUser });
    else if (!('builtin' in def)) def = Object.assign({}, def, { builtin: true }); // shipped in plugins/*.js
    Reg.defs = Reg.defs.filter(d => d.id !== def.id);
    Reg.defs.push(def);
    // while the page is still loading, ~60 plugins register one after another: set them all up once when the last has
    // arrived (DOMContentLoaded) instead of re-running every plugin's setup on each registration (that was ~1,800 setups
    // and dozens of duplicate fetches on every load)
    if (document.readyState === 'loading') {
      if (!registerPlugin.waiting) {
        registerPlugin.waiting = true;
        document.addEventListener(
          'DOMContentLoaded',
          () => {
            registerPlugin.waiting = false;
            rebuildPlugins();
            if (booted) render();
          },
          { once: true }
        );
      }
      return;
    }
    rebuildPlugins();
    if (booted) {
      cancelAnimationFrame(registerPlugin.raf);
      registerPlugin.raf = requestAnimationFrame(() => render());
    }
  }
  /* accessibility: icon-only buttons and links get their tooltip as an accessible name, and anything clickable that
   isn't a real button gets a role and a keyboard stop. Runs on every change, cheaply. */
  (() => {
    const fix = root => {
      (root.querySelectorAll ? root : document)
        .querySelectorAll('button:not([aria-label]),a:not([aria-label]),[role=button]:not([aria-label])')
        .forEach(el => {
          if (el.textContent.trim()) return;
          const t = el.getAttribute('title') || (el.querySelector('img[alt]') && el.querySelector('img[alt]').alt);
          if (t) el.setAttribute('aria-label', t);
        });
    };
    // straight away on the added nodes (the observer runs right after each change), so nothing is ever briefly unlabelled
    const mo = new MutationObserver(ms => {
      for (const m of ms)
        for (const n of m.addedNodes)
          if (n.nodeType === 1) {
            fix(n);
            if (n.matches && n.matches('button,a,[role=button]')) fix(n.parentNode || n);
          }
    });
    if (document.body) {
      mo.observe(document.body, { childList: true, subtree: true });
      fix(document);
    } else
      document.addEventListener('DOMContentLoaded', () => {
        mo.observe(document.body, { childList: true, subtree: true });
        fix(document);
      });
  })();
  /* Put the cursor in a box a moment after it appears, unless you've already clicked or started typing somewhere
     else by then (2026-11-16: the late focus used to pull the cursor away mid-typing, so text landed in the wrong box). */
  function focusLater(get, ms = 30) {
    const before = document.activeElement;
    setTimeout(() => {
      const now = document.activeElement;
      if (now && now !== before && now !== document.body && now.matches && now.matches('input,textarea,select,[contenteditable="true"]')) return;
      const el = typeof get === 'function' ? get() : typeof get === 'string' ? document.querySelector(get) : get;
      if (el && el.focus) el.focus();
    }, ms);
  }
  /* shared helpers for plugins (so each plugin doesn't carry its own copy) */
  window.CadenceKit = Object.freeze({
    focusLater,
    icon: n => icon(n),
    logo: (site, o) => logoHtml(site, o),
    esc: s =>
      String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]),
    css: (id, text) => {
      if (document.getElementById(id)) return;
      const st = document.createElement('style');
      st.id = id;
      st.textContent = text;
      document.head.appendChild(st);
    },
    uid: () => Date.now().toString(36) + Math.random().toString(36).slice(2, 6)
  });
  window.Cadence = Object.freeze({
    version: (window.__cadenceBundle && window.__cadenceBundle.version) || 'dev',
    registerPlugin,
    /* send a notification from anywhere: Cadence.notify({ title, body?, icon?, route?, taskId?, source? }) */
    notify: n => notify({ ...(n || {}), pid: (n && n.source) || 'external' })
  });

  /* =========================================================
   Routing & render
   ========================================================= */
  let booted = false;
  const route = () => (location.hash || '#' + APP.home).slice(1);
  const go = r => {
    if (route() === r) render();
    else location.hash = r;
  };
  window.addEventListener('hashchange', () => render());

  // Text on the accent colour (buttons, today's date, schedule blocks) picks white or near-black, whichever reads
  // better on the accent in use: dark mode's light violet needs dark text (dark mode pass, 2026-11-20). A theme that
  // sets --on-accent itself still wins.
  let accProbe = null, accSeen = '';
  function onAccent() {
    const h = document.documentElement, a = getComputedStyle(h).getPropertyValue('--accent').trim();
    if (a === accSeen) return; accSeen = a;
    if (!accProbe) { accProbe = document.createElement('i'); accProbe.style.cssText = 'position:absolute;width:0;height:0;overflow:hidden;color:var(--accent)'; document.body.appendChild(accProbe); }
    const m = getComputedStyle(accProbe).color.match(/[\d.]+/g); if (!m) return;
    const lin = v => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; };
    const L = 0.2126 * lin(+m[0]) + 0.7152 * lin(+m[1]) + 0.0722 * lin(+m[2]);
    h.style.setProperty('--on-accent-auto', 1.05 / (L + 0.05) >= (L + 0.05) / 0.0585 ? '#fff' : '#15152b');
  }
  // themes change the accent without a full render: follow the <html> attributes and any theme stylesheet
  new MutationObserver(() => requestAnimationFrame(onAccent)).observe(document.documentElement, { attributes: true, attributeFilter: ['style', 'class', 'data-theme'] });
  new MutationObserver(() => requestAnimationFrame(onAccent)).observe(document.head, { childList: true, subtree: true, characterData: true });
  function render() {
    document.documentElement.dataset.theme = S.settings.theme;
    onAccent(); requestAnimationFrame(onAccent);   // again once a theme's styles have landed
    document.documentElement.dataset.motion = reducedMotion() ? 'reduce' : 'full';
    renderSide();
    renderView();
  }
  const NAV_ICONS = {
    grid: '<svg viewBox="0 0 24 24"><rect x="4" y="4" width="6.5" height="6.5" rx="1.5"/><rect x="13.5" y="4" width="6.5" height="6.5" rx="1.5"/><rect x="4" y="13.5" width="6.5" height="6.5" rx="1.5"/><rect x="13.5" y="13.5" width="6.5" height="6.5" rx="1.5"/></svg>',
    keys: '<svg viewBox="0 0 24 24"><rect x="2.5" y="6" width="19" height="12" rx="2.5"/><path d="M6 10h.01M9.5 10h.01M13 10h.01M16.5 10h.01M7.5 14h9"/></svg>',
    puzzle:
      '<svg viewBox="0 0 24 24"><path d="M9 4.5a2 2 0 0 1 4 0V6h3.5A1.5 1.5 0 0 1 18 7.5V11h1.5a2 2 0 0 1 0 4H18v3.5a1.5 1.5 0 0 1-1.5 1.5H13v-1.5a2 2 0 0 0-4 0V20H5.5A1.5 1.5 0 0 1 4 18.5V15h1.5a2 2 0 0 0 0-4H4V7.5A1.5 1.5 0 0 1 5.5 6H9z"/></svg>',
    palette:
      '<svg viewBox="0 0 24 24"><path d="M12 3a9 9 0 1 0 0 18c1.1 0 1.8-.8 1.8-1.8 0-.5-.2-.9-.5-1.2-.3-.3-.5-.7-.5-1.2 0-1 .8-1.8 1.8-1.8h2.2A4.2 4.2 0 0 0 21 10.8C21 6.5 17 3 12 3z"/><circle cx="7.5" cy="11.5" r="1"/><circle cx="10.5" cy="7.5" r="1"/><circle cx="15" cy="7.5" r="1"/></svg>',
    moon: '<svg viewBox="0 0 24 24"><path d="M20 14.5A8 8 0 0 1 9.5 4a8 8 0 1 0 10.5 10.5z"/></svg>',
    gear: '<svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="3"/><path d="M12 2.8l1.6 2.3 2.8-.4.9 2.7 2.6 1.1-.5 2.8 1.8 2.2-1.8 2.2.5 2.8-2.6 1.1-.9 2.7-2.8-.4L12 21.2l-1.6-2.3-2.8.4-.9-2.7-2.6-1.1.5-2.8L2.8 12l1.8-2.2-.5-2.8 2.6-1.1.9-2.7 2.8.4z"/></svg>'
  };
  /* an app without tasks (CRATE DIGGER): the sidebar is its views, in their order; a group's views listed together */
  // sections (APP.sections): a heading per section that folds, remembered on this device; the open page's section stays open
  const foldKey = 'cadence-side-fold';
  const folds = () => { try { return JSON.parse(localStorage.getItem(foldKey) || '{}'); } catch (e) { return {}; } };
  function sideSections(r, nav, vs) {
    const f = folds(), seen = new Set(), secs = APP.sections.map(([id, name, ids, folded]) => {
      const list = ids.map(i => vs.find(v => v.id === i)).filter(Boolean); list.forEach(v => seen.add(v.id));
      return { id, name, list, folded: !!folded };
    });
    for (const v of vs) if (!seen.has(v.id)) (secs.find(x => x.id === (v.group === 'music' ? 'discover' : 'behind')) || secs[secs.length - 1]).list.push(v);
    const ic = v => { const n = (APP.icons || {})[v.id], line = n ? icon(n) : esc(v.icon || '');
      return v.site ? `${line}${logoHtml(v.site, { size: 16 })}` : line; };
    return secs.filter(x => x.list.length).map(x => {
      const here = x.list.some(v => r === 'view-' + v.id), shut = !here && (x.id in f ? f[x.id] : x.folded);
      return `<button class="sect fold${shut ? ' shut' : ''}" data-sect="${esc(x.id)}" aria-expanded="${!shut}">${esc(x.name)}${icon('chevron-down')}</button>
        <nav class="nav"${shut ? ' hidden' : ''}>${x.list.map(v => nav('view-' + v.id, ic(v), esc(v.title))).join('')}</nav>`;
    }).join('');
  }
  document.addEventListener('click', e => {
    const b = e.target.closest && e.target.closest('#side-main .sect.fold'); if (!b) return;
    const f = folds(), shut = !b.classList.contains('shut'); f[b.dataset.sect] = shut;
    try { localStorage.setItem(foldKey, JSON.stringify(f)); } catch (err) {}
    b.classList.toggle('shut', shut); b.setAttribute('aria-expanded', String(!shut)); const n = b.nextElementSibling; if (n) n.hidden = shut;
  });
  function sideViews(r, nav) {
    const vs = Reg.views.filter(v => !v.hidden).sort((a, b) => (a.order ?? 50) - (b.order ?? 50));
    if (Array.isArray(APP.sections)) return sideSections(r, nav, vs);
    const groups = [...new Set(vs.map(v => v.group || ''))];
    const name = g => (APP.groups && APP.groups[g]) || '';
    return groups.map(g => `${name(g) ? `<div class="sect">${esc(name(g))}</div>` : ''}<nav class="nav">${vs.filter(v => (v.group || '') === g).map(v => nav('view-' + v.id, v.site ? logoHtml(v.site, { size: 16 }) || esc(v.icon || '◇') : esc(v.icon || '◇'), esc(v.title))).join('')}</nav>`).join('');
  }
  function renderSide() {
    const r = route();
    const nav = (id, ic, label) => `<a class="${r === id ? 'on' : ''}" href="#${id}"><span class="ic">${ic}</span><span class="t">${label}</span></a>`;
    if (!$('#side-head').firstChild) $('#side-head').innerHTML = `<div class="brand"><span class="logo"></span>${esc(APP.name)}<kbd title="Command palette">⌘K</kbd></div>`;
    $('#side-main').innerHTML = sideViews(r, nav);
    $('#side-foot').innerHTML = `<div class="foot-row"><span class="sync ${Store.status === 'synced' ? 'ok' : ''}" id="sync"><i></i><span>${Store.status === 'synced' ? (Store.server ? 'Synced to NAS' : 'Synced') : 'This browser'}</span></span></div>
      <div class="foot-btns"><button data-act="shortcuts" title="Keyboard shortcuts (?)">${NAV_ICONS.keys}<span>Keys</span></button><button data-act="theme" title="Theme">${NAV_ICONS.palette}<span>Theme</span></button><button data-act="open-plugins" title="Plugins">${NAV_ICONS.puzzle}<span>Plugins</span></button><button data-act="settings" title="Settings">${NAV_ICONS.gear}<span>Settings</span></button></div>`;
    emit('render:side', {});
  }
  // re-fit when the look changes size: theme switches, web fonts arriving
  document.addEventListener('cadence:theme', () => setTimeout(() => renderSide(), 80));
  document.fonts && document.fonts.ready.then(() => renderSide && renderSide());
  let sideFitT;
  addEventListener('resize', () => {
    clearTimeout(sideFitT);
    sideFitT = setTimeout(() => {
      renderSide();
    }, 120);
  });
  function emptyState(icon, title, sub) {
    return `<div class="empty"><div class="big">${icon}</div><b>${title}</b>${sub || ''}</div>`;
  }

  // ---- keep what's already on screen across a redraw (user, 2026-11-17: no framework; redraws replaced everything,
  // so pictures flashed, typing lost focus, and lists jumped back to the top). Pages still draw with innerHTML as
  // before (their click handlers and logic are untouched); around each redraw the core:
  //   - moves already-loaded pictures into the new page instead of loading them again (same address)
  //   - on the same page: puts focus, cursor and unsaved typing back, restores the scroll of inner lists and strips,
  //     and keeps fold-outs (<details>) you opened or closed
  // data-fresh on an element opts it out (always the newly drawn one).
  const KEEP = { route: null };
  const keyOf = (el, root) => {
    if (el.id) return '#' + el.id;
    const nm = el.getAttribute && el.getAttribute('name'); if (nm) return el.tagName + '[name=' + nm + ']';
    const path = []; let n = el;
    while (n && n !== root && n.parentElement) { const p = n.parentElement; path.unshift(n.tagName + ':' + Array.prototype.indexOf.call(p.children, n)); if (p.id) { path.unshift('#' + p.id); break; } n = p; }
    return path.join('/');
  };
  const findKey = (root, key) => {
    if (key.startsWith('#')) { const parts = key.split('/'); let n = document.getElementById(parts[0].slice(1)); if (!n || !root.contains(n) && n !== root) return null; for (const step of parts.slice(1)) { const [tag, i] = step.split(':'); n = n && n.children[+i]; if (!n || n.tagName !== tag) return null; } return n; }
    if (key.includes('[name=')) { const [tag, nm] = key.split('[name='); return root.querySelector(`${tag.toLowerCase()}[name="${CSS.escape(nm.slice(0, -1))}"]`); }
    let n = root; for (const step of key.split('/')) { const [tag, i] = step.split(':'); n = n && n.children[+i]; if (!n || n.tagName !== tag) return null; } return n;
  };
  // same: given for a dashboard card (its own element redrawn), else worked out from the page's route
  function keepBefore(v, r, same) {
    const k = { same: same === undefined ? KEEP.route === r : same, imgs: new Map(), focus: null, scroll: [], details: [] };
    if (same === undefined) KEEP.route = r;
    try {
      for (const img of v.querySelectorAll('img')) if (img.complete && img.naturalWidth && !img.hasAttribute('data-fresh')) { const src = img.getAttribute('src'); if (!src) continue; const l = k.imgs.get(src) || []; l.push(img); k.imgs.set(src, l); }
      if (!k.same) return k;
      const a = document.activeElement;
      if (a && v.contains(a) && a !== v) k.focus = { key: keyOf(a, v), value: 'value' in a ? a.value : null, def: 'defaultValue' in a ? a.defaultValue : null, s: a.selectionStart ?? null, e: a.selectionEnd ?? null };
      for (const el of v.querySelectorAll('*')) if ((el.scrollTop > 0 || el.scrollLeft > 0) && el.scrollHeight > el.clientHeight - 1) k.scroll.push({ key: keyOf(el, v), t: el.scrollTop, l: el.scrollLeft });
      for (const d of v.querySelectorAll('details')) { const sm = d.querySelector('summary'); k.details.push({ key: keyOf(d, v), text: sm ? sm.textContent.trim() : null, open: d.open }); }
    } catch (e) { /* keeping is a nicety; never break a redraw */ }
    return k;
  }
  function keepAfter(v, k) {
    try {
      if (k.imgs.size) for (const img of v.querySelectorAll('img')) {
        if (img.hasAttribute('data-fresh')) continue;
        const l = k.imgs.get(img.getAttribute('src')); if (!l || !l.length) continue;
        const old = l.shift();
        for (const at of [...old.attributes]) if (!img.hasAttribute(at.name)) old.removeAttribute(at.name);
        for (const at of [...img.attributes]) if (old.getAttribute(at.name) !== at.value) old.setAttribute(at.name, at.value);
        img.replaceWith(old);
      }
      if (!k.same) return;
      for (const d of k.details) { const n = findKey(v, d.key); if (n && n.tagName === 'DETAILS') { const sm = n.querySelector('summary'); if (!d.text || (sm && sm.textContent.trim() === d.text)) n.open = d.open; } }
      for (const sc of k.scroll) { const n = findKey(v, sc.key); if (n) { n.scrollTop = sc.t; n.scrollLeft = sc.l; } }
      if (k.focus && !v.contains(document.activeElement)) {
        const n = findKey(v, k.focus.key);
        if (n && typeof n.focus === 'function') {
          // typing that wasn't saved yet: put it back only if the page drew the same starting value
          if (k.focus.value != null && 'value' in n && n.value === k.focus.def && k.focus.value !== k.focus.def) n.value = k.focus.value;
          n.focus({ preventScroll: true });
          if (k.focus.s != null && typeof n.setSelectionRange === 'function') try { n.setSelectionRange(k.focus.s, k.focus.e); } catch (e) {}
        }
      }
    } catch (e) { /* never break a redraw */ }
  }
  function renderView() {
    const v = $('#view'), k = v ? keepBefore(v, route()) : null, t0 = performance.now();
    try { renderViewNow(); } finally { if (v && k) keepAfter(v, k); Slow.note('drawing the page (' + route() + ')', performance.now() - t0); }
  }
  function renderViewNow() {
    const r = route(),
      v = $('#view');
    v.classList.remove('vw-wide');
    delete v.dataset.page;
    let html = '';
    if (r === 'music') {
      // the first music page (old links to #music)
      const mus = Reg.views.filter(x => x.group === 'music' && !x.hidden).sort((a, b) => (a.order ?? 50) - (b.order ?? 50));
      if (mus.length) { location.replace('#view-' + ((mus.find(x => x.id === S.settings.musicTab) || mus[0]).id)); return; }
      html = emptyState(icon('headphones'), 'No music yet', 'Turn on Radio or Music Radar in Settings → Plugins.');
    } else if (r === 'plugins') {
      renderPlugins(v);
      emit('render', { route: r });
      return;
    } else if (r.startsWith('view-')) {
      const pv = Reg.views.find(x => 'view-' + x.id === r);
      // music pages share one width and one set of styles (core.css: Music pages), so switching tabs moves nothing
      v.classList.toggle('vw-wide', !!(pv && (pv.wide || pv.group === 'music')));
      v.classList.toggle('vw-music', !!(pv && pv.group === 'music'));
      // which page, for themes that lay some pages out their own way (the House: crate, receiver, sleeve)
      if (pv) v.dataset.page = pv.id; else delete v.dataset.page;
      if (pv) {
        if (pv.group === 'music' && !pv.hidden && S.settings.musicTab !== pv.id) { S.settings.musicTab = pv.id; persistLocal(); }
        delete v.dataset.drawn;
        v.innerHTML = `<div class="head"><div><h1>${(pv.site ? logoHtml(pv.site, { size: 28, cls: 'h1-logo' }) : '') + esc(pv.title)}</h1>${pv.subtitle ? `<div class="sub">${esc(pv.subtitle)}</div>` : ''}</div></div><div id="pv"></div>`;
        try {
          pv.render($('#pv'), makeApi(pv.pid));
        } catch (e) {
          $('#pv').textContent = 'Plugin view failed: ' + e.message;
        }
        emit('render', { route: r });
        return;
      }
      html = emptyState('◇', 'View not available', 'The plugin providing it may be disabled.');
    } else {
      location.hash = APP.home;
      return;
    }
    // the same page redrawn: change only what changed (idiomorph), so focus, scroll and open sections survive
    if (window.Idiomorph && v.dataset.drawn === r && !morphOff()) {
      try {
        Idiomorph.morph(v, html, { morphStyle: 'innerHTML', ignoreActiveValue: true, restoreFocus: true, callbacks: {
          beforeAttributeUpdated: (attr, el) => !(attr === 'open' && el.tagName === 'DETAILS'),
        } });
      } catch (e) { console.warn('morph', e); v.innerHTML = html; }
    } else v.innerHTML = html;
    v.dataset.drawn = r;
    emit('render', { route: r });
  }
  // Settings → Developer can turn morphing off (localStorage cadence.morph = 'off'), to compare if something looks wrong
  const morphOff = () => { try { return localStorage.getItem('cadence.morph') === 'off'; } catch (e) { return false; } };

  function popOutside(e) {
    const p = $('#pop');
    if (p && !p.contains(e.target)) {
      closePop();
      if (!e.target.closest('.te-chip')) e.stopPropagation();
    }
  }
  function closePop() {
    const p = $('#pop');
    if (p) {
      p.classList.add('out');
      p.id = '';
      setTimeout(() => p.remove(), 140);
    }
    document.removeEventListener('pointerdown', popOutside, true);
  }


  /* ---------- toasts ---------- */
  let lastPointer = { x: innerWidth / 2, y: innerHeight - 60, t: 0, target: null };
  document.addEventListener(
    'pointerdown',
    e => {
      lastPointer = { x: e.clientX, y: e.clientY, t: Date.now(), target: e.target };
    },
    true
  );
  let floatStack = 0;
  /* Shared from the phone's share menu (user, 2026-11-17). manifest.webmanifest's share_target opens
     ./?share_title=…&share_text=…&share_url=… ; whatever came is put in quick add on Today, ready to check and add with
     Enter (nothing is saved by itself). Links become link cards like a pasted one. Android and desktop Chrome/Edge show
     THING in the share menu once it's installed; iPhone doesn't offer this to web apps. */
  function takeShare() {
    let q;
    try { q = new URLSearchParams(location.search); } catch (e) { return; }
    if (!['share_title', 'share_text', 'share_url'].some(k => q.has(k))) return;
    const title = (q.get('share_title') || '').trim(), text = (q.get('share_text') || '').trim();
    let url = (q.get('share_url') || '').trim();
    if (!url) { const m = text.match(/https?:\/\/\S+/); if (m) url = m[0]; }   // many apps put the link inside the text
    const firstLine = text.replace(url, '').split('\n').map(x => x.trim()).find(Boolean) || '';
    const words = (title || firstLine).replace(/\s+/g, ' ').trim().slice(0, 200);
    const line = [words, url].filter(Boolean).join(' ');
    history.replaceState(null, '', location.pathname + '#today');
    if (route() !== 'today') go('today');
    if (!line) return;
    const fill = (n = 0) => {
      const i = document.getElementById('qa');
      if (!i) return void (n < 40 && setTimeout(() => fill(n + 1), 100));
      i.value = line;
      i.dispatchEvent(new Event('input', { bubbles: true }));
      i.focus(); i.setSelectionRange(i.value.length, i.value.length);
      toast('Shared into quick add. Press Enter to add it.');
    };
    setTimeout(fill, 0);
  }
  function toast(msg, actions = [], opts = {}) {
    // contextual: a toast caused by a click appears as a bubble right where you clicked
    const at = opts.at || (!opts.sticky && !opts.bottom && Date.now() - lastPointer.t < 900 ? lastPointer : null);
    // not caused by a click: let it flow out of the Island at the top, if that plugin is on
    if (!at && window.CadenceIsland && enabled('island')) return window.CadenceIsland.toast(msg, actions, opts);
    if (at) {
      const el = document.createElement('div');
      el.className = 'ftoast';
      el.innerHTML = `<span>${esc(msg)}</span>` + actions.map((a, i) => `<button data-i="${i}">${esc(a.label)}</button>`).join('');
      const slot = floatStack++;
      setTimeout(() => (floatStack = Math.max(0, floatStack - 1)), 2200);
      document.body.appendChild(el);
      const w = el.offsetWidth,
        h = el.offsetHeight;
      const x = Math.max(10, Math.min(innerWidth - w - 10, at.x - w / 2)),
        y = Math.max(10, Math.min(innerHeight - h - 10, at.y - h - 22 - slot * (h + 8)));
      el.style.left = x + 'px';
      el.style.top = y + 'px';
      el.addEventListener('click', e => {
        const b = e.target.closest('button');
        if (!b) return;
        actions[+b.dataset.i].run();
        el.remove();
      });
      const life = opts.ms || (actions.length ? 3600 : 2200);
      setTimeout(() => el.classList.add('out'), life);
      setTimeout(() => el.remove(), life + 400);
      return;
    }
    const el = document.createElement('div');
    el.className = 'toast ' + (opts.cls || '');

    el.innerHTML =
      `<span>${esc(msg)}</span>` +
      actions.map((a, i) => `<button data-i="${i}">${esc(a.label)}</button>`).join('') +
      (opts.sticky ? '<button data-x>✕</button>' : '');
    el.addEventListener('click', e => {
      const b = e.target.closest('button');
      if (!b) return;
      if (b.dataset.i) actions[+b.dataset.i].run();
      el.remove();
    });
    $('#toasts').appendChild(el);
    const all = $$('.toast:not(.rem)');
    while (all.length > 3) all.shift().remove();
    if (!opts.sticky) setTimeout(() => el.remove(), opts.ms || 4000);
  }
  async function copyText(text) {
    try {
      await navigator.clipboard.writeText(text);
      toast('Copied to clipboard');
      return true;
    } catch (e) {
      openModalHTML('Copy this', `<textarea class="inp" style="min-height:300px" id="copy-fallback">${esc(text)}</textarea>`, '');
      setTimeout(() => {
        const t = $('#copy-fallback');
        t && t.select();
      }, 30);
      return false;
    }
  }


  /* ---------- modal & palette ---------- */
  /* a small Cadence dialog instead of the browser's prompt(): ask(title, [{k, label, type, def, opts, ph}]) -> values or null */
  function ask(title, fields, intro = '') {
    return new Promise(resolve => {
      let done = false;
      const fin = v => {
        if (done) return;
        done = true;
        resolve(v);
      };
      const f = x => {
        const id = 'ask-' + x.k,
          v = x.def ?? '';
        if (x.type === 'select')
          return `<select class="inp" id="${id}">${x.opts.map(([a, b]) => `<option value="${esc(a)}" ${String(v) === String(a) ? 'selected' : ''}>${esc(b)}</option>`).join('')}</select>`;
        if (x.type === 'textarea') return `<textarea class="inp" id="${id}" rows="3" placeholder="${esc(x.ph || '')}">${esc(v)}</textarea>`;
        return `<input class="inp" id="${id}" type="${x.type || 'text'}" value="${esc(v)}" placeholder="${esc(x.ph || '')}" ${x.min != null ? `min="${x.min}"` : ''} ${x.max != null ? `max="${x.max}"` : ''}>`;
      };
      openModalHTML(
        title,
        `${intro ? `<p class="muted" style="margin:0 0 10px;font-size:13px">${intro}</p>` : ''}${fields.map(x => `<div class="field"><label for="ask-${x.k}">${esc(x.label)}</label>${f(x)}</div>`).join('')}`,
        `<button class="btn" id="ask-no">Cancel</button><button class="btn primary" id="ask-ok">OK</button>`
      );
      const read = () => {
        const o = {};
        for (const x of fields) {
          const el = document.getElementById('ask-' + x.k);
          o[x.k] = x.type === 'number' ? (el.value === '' ? null : +el.value) : el.value.trim();
        }
        return o;
      };
      $('#ask-ok').onclick = () => {
        const v = read();
        closeModal();
        fin(v);
      };
      $('#ask-no').onclick = () => {
        closeModal();
        fin(null);
      };
      $$('.modal input', document).forEach(i =>
        i.addEventListener('keydown', e => {
          if (e.key === 'Enter') {
            e.preventDefault();
            $('#ask-ok').click();
          }
        })
      );
      const obs = new MutationObserver(() => {
        if (!document.getElementById('ask-ok')) {
          obs.disconnect();
          fin(null);
        }
      });
      obs.observe($('#modal'), { childList: true });
      setTimeout(() => {
        const i = $('.modal .inp');
        i && i.focus();
        i && i.select && i.select();
      }, 30);
    });
  }
  /* pinned views per space (synced), and the "All views" picker grouped by kind */
  const pinKey = () => 'cadence.pins.' + (LIFE() ? 'life' : 'work');
  function viewPins(loose) {
    let p = null;
    try {
      p = JSON.parse(localStorage.getItem(pinKey()) || 'null');
    } catch (e) {}
    return Array.isArray(p) ? p : loose.slice(0, 6).map(v => v.id);
  }
  function allViews() {
    const loose = Reg.views.filter(v => !v.group && !v.hidden),
      pins = viewPins(loose),
      groups = {};
    loose.forEach(v => {
      const d = Reg.defs.find(x => x.id === v.pid) || {};
      (groups[d.category || 'Other'] = groups[d.category || 'Other'] || []).push(v);
    });
    const body = () =>
      Object.entries(groups)
        .sort((a, b) => a[0].localeCompare(b[0]))
        .map(
          ([g, vs]) =>
            `<div class="av-g"><div class="av-h">${esc(g)}</div><div class="av-l">${vs
              .map(v => {
                const on = viewPins(loose).includes(v.id);
                return `<div class="av-it"><a href="#view-${esc(v.id)}" data-av-go><span class="ic">${v.site ? logoHtml(v.site, { size: 18 }) || esc(v.icon || '◇') : esc(v.icon || '◇')}</span><span><b>${esc(v.title)}</b>${v.subtitle ? `<small>${esc(v.subtitle)}</small>` : ''}</span></a><button class="av-pin ${on ? 'on' : ''}" data-av-pin="${esc(v.id)}" aria-pressed="${on}" aria-label="${on ? 'Unpin' : 'Pin'} ${esc(v.title)} in the sidebar" title="${on ? 'Unpin from' : 'Pin to'} the sidebar">${icon('pin')}</button></div>`;
              })
              .join('')}</div></div>`
        )
        .join('');
    openModalHTML(
      'All views',
      `<p class="muted" style="margin:0 0 10px;font-size:13px">Pin the ones you use to keep them in the sidebar.</p><div id="av-body">${body()}</div>`,
      '',
      'wide'
    );
    const wire = () => {
      $$('[data-av-pin]').forEach(
        b =>
          (b.onclick = () => {
            const cur = viewPins(loose),
              id = b.dataset.avPin;
            localStorage.setItem(pinKey(), JSON.stringify(cur.includes(id) ? cur.filter(x => x !== id) : [...cur, id]));
            $('#av-body').innerHTML = body();
            wire();
            renderSide();
          })
      );
      $$('[data-av-go]').forEach(a => a.addEventListener('click', () => setTimeout(closeModal, 0)));
    };
    wire();
  }
  function openModalHTML(title, body, foot = '', cls = '') {
    $('#modal').className = 'modal ' + cls;
    $('#modal').innerHTML =
      (title
        ? `<div class="modal-h">${title}<span style="margin-left:auto"></span><button class="btn ghost" data-act="close-modal">✕</button></div>`
        : '') +
      `<div class="modal-b">${body}</div>` +
      (foot ? `<div class="modal-f">${foot}</div>` : '');
    $('#scrim').classList.add('open');
  }
  function closeModal() {
    $('#scrim').classList.remove('open');
    $('#modal').innerHTML = '';
  }
  function coreCommands() {
    const cmds = [
      {
        title: 'Copy error log',
        run: () => {
          closeModal();
          ErrLog.list().length ? ErrLog.copy() : toast('No errors logged this session');
        }
      },
      {
        title: 'Toggle dark mode',
        run: () => {
          closeModal();
          S.settings.theme = S.settings.theme === 'dark' ? 'light' : 'dark';
          save();
          render();
        }
      },
      { title: 'Settings & plugins', run: () => openSettings() },
      { title: 'Review sync clashes', run: () => openConflicts() },
      { title: 'Keyboard shortcuts', k: '?', run: () => showShortcuts() },
      ...Reg.commands.map(c => ({
        title: c.title,
        k: c.hint,
        ic: c.icon,
        run: () => {
          closeModal();
          c.run(makeApi(c.pid));
        }
      })),
      // every plugin view (Podcasts, Feeds, …), pinned or not, so search finds them
      ...Reg.views
        .filter(v => !v.hidden && v.title)
        .map(v => ({
          title: 'Go to ' + v.title,
          run: () => {
            closeModal();
            go('view-' + v.id);
          }
        }))
    ];
    return cmds;
  }
  function openPalette(start = '') {
    const cmds = coreCommands();
    let sel = 0,
      list = cmds,
      remote = [],
      seq = 0,
      timer = 0;
    $('#modal').className = 'modal pal';
    $('#modal').innerHTML = `<input id="pal-in" placeholder="Search artists, songs, stations or a command…" autocomplete="off" autocorrect="off" autocapitalize="off" spellcheck="false" data-no-grammar><div class="pal-list" id="pal-list"></div>`;
    $('#scrim').classList.add('open');
    /* ⌘K: commands and pages, then whatever plugins add (api.search, e.g. artists and songs). Every word you type has to
       match, in any order. */
    /* (2026-12-10, user: "search artists whenever I type") artists and songs come first unless a page or command starts
       with what you typed; the last answers stay up while the next ones load, with "Looking…" until the first arrive */
    let asking = false;
    const draw = () => {
      const q = $('#pal-in').value.toLowerCase().trim();
      const mine = cmds.filter(c => !q || q.split(' ').every(w => c.title.toLowerCase().includes(w)));
      // nothing typed yet: what you looked at lately first (api.search.recent), then the pages and commands
      if (!q) for (const r of Reg.recents.slice().reverse()) { try { for (const x of (r.fn() || []).slice(0, 6)) if (x && x.title && typeof x.run === 'function') mine.unshift({ title: String(x.title), k: x.k ? String(x.k) : '', run: () => { closeModal(); x.run(); } }); } catch (e) {} }
      const starts = c => c.title.toLowerCase().replace(/^go to /, '').startsWith(q);
      const lead = q && mine.some(starts);
      if (lead) mine.sort((a, b) => (starts(a) ? 0 : 1) - (starts(b) ? 0 : 1));
      const looking = asking && !remote.length && q.length >= 2 ? [{ title: 'Looking for artists and songs…', k: '', look: true, run: () => {} }] : [];
      list = (lead ? [...mine, ...remote, ...looking] : [...remote, ...looking, ...mine]).slice(0, 40);
      sel = Math.max(0, Math.min(sel, list.length - 1));
      $('#pal-list').innerHTML =
        list
          .map(
            (c, i) =>
              `<div class="pal-item ${i === sel ? 'on' : ''}${c.look ? ' muted' : ''}" data-i="${i}">${c.ic ? icon(c.ic) : ''}${esc(c.title)}${c.k ? `<span class="k">${esc(c.k)}</span>` : ''}</div>`
          )
          .join('') || '<div class="muted" style="padding:12px">No matches</div>';
      const on = $('#pal-list .pal-item.on');
      if (on) on.scrollIntoView({ block: 'nearest' });
    };
    // plugins' results: asked after a short pause, each with 3 s to answer; only the newest question's answers count
    const askPlugins = () => {
      const q = $('#pal-in').value.trim(),
        my = ++seq;
      clearTimeout(timer);
      if (q.length < 2 || !Reg.searchers.length) { remote = []; asking = false; return; }
      asking = true;
      timer = setTimeout(async () => {
        const within = p => Promise.race([Promise.resolve(p), new Promise(r => setTimeout(() => r([]), 3000))]);
        const got = await Promise.all(
          Reg.searchers.map(s =>
            within(
              (async () => {
                try {
                  return await s.fn(q);
                } catch (e) {
                  return [];
                }
              })()
            )
          )
        );
        if (my !== seq || !$('#pal-in')) return;
        asking = false;
        remote = got
          .flatMap(r => (Array.isArray(r) ? r.slice(0, 8) : []))
          .filter(x => x && x.title && typeof x.run === 'function')
          .map(x => ({
            title: String(x.title),
            k: x.k ? String(x.k) : '',
            run: () => {
              closeModal();
              x.run();
            }
          }));
        draw();
      }, 120);
    };
    const inp = $('#pal-in');
    if (start) { inp.value = start; askPlugins(); }
    draw();
    inp.focus();
    inp.addEventListener('input', () => {
      sel = 0;
      draw();
      askPlugins();
    });
    inp.addEventListener('keydown', e => {
      if (e.key === 'ArrowDown') {
        sel = Math.min(sel + 1, list.length - 1);
        draw();
        e.preventDefault();
      }
      if (e.key === 'ArrowUp') {
        sel = Math.max(sel - 1, 0);
        draw();
        e.preventDefault();
      }
      if (e.key === 'Enter' && list[sel]) list[sel].run();
    });
    $('#pal-list').addEventListener('click', e => {
      const it = e.target.closest('.pal-item');
      if (it) list[+it.dataset.i].run();
    });
  }

  /* ---------- settings ---------- */
  let settingsTab = 'general';
  const plugUI = { q: '', cat: 'All', open: null, tab: 'active' };
  /* ---------- plugin browser (its own page: #plugins) ---------- */
  function hasSettings(pid) {
    const d = Reg.defs.find(x => x.id === pid);
    return !!(d && enabled(pid) && (d.settings || Reg.settingsPanels.some(x => x.pid === pid)));
  }
  function openPluginSettings(pid) {
    const d = Reg.defs.find(x => x.id === pid);
    if (!d) return;
    if (!enabled(pid)) return toast(`Turn ${d.name || pid} on to change its settings`);
    const panel = Reg.settingsPanels.find(x => x.pid === pid);
    closeModal();
    setTimeout(() => {
      try {
        (d.settings ? d.settings : panel.fn)(makeApi(pid));
      } catch (e) {
        toast('Settings failed: ' + e.message);
      }
    }, 40);
  }
  function pluginAdds(pid) {
    const by = k => Reg[k].filter(x => x.pid === pid);
    const out = [];
    by('views').forEach(v => out.push(['View', v.title]));
    by('commands').forEach(c => out.push(['⌘K', c.title]));
    return out;
  }
  function renderPlugins(v) {
    const all = Reg.defs.filter(d => spaceOk(d.id)),
      on = all.filter(d => enabled(d.id)),
      off = all.filter(d => !enabled(d.id)),
      mine = all.filter(d => d.userCode);
    const tabs = [
      ['active', 'Active', on.length],
      ['available', 'Turned off', off.length],
      ['all', 'All', all.length],
      ['yours', 'Yours', mine.length]
    ];
    const base = { active: on, available: off, all, yours: mine }[plugUI.tab] || on;
    const cats = [...new Set(base.map(d => d.category || 'Other'))].sort((a, b) => PLUG_CATS.indexOf(a) - PLUG_CATS.indexOf(b));
    if (plugUI.cat !== 'All' && !cats.includes(plugUI.cat)) plugUI.cat = 'All';
    v.innerHTML = `<div class="pb">
    <div class="pb-hero"><div><h1>Plugins</h1><div class="sub">${on.length} of ${all.length} on. Switch things on, tune them, or write your own.</div></div>
      <div class="pb-search">${NAV_ICONS.puzzle}<input id="pb-q" placeholder="Search plugins…" value="${esc(plugUI.q)}" autocomplete="off"></div></div>
    <div class="pb-tabs">${tabs.map(([k, l, n]) => `<button class="${plugUI.tab === k ? 'on' : ''}" data-act="pl-tab" data-t="${k}">${l}<span>${n}</span></button>`).join('')}<button class="pb-dev" data-act="set-tab" data-tab="dev">+ Write a plugin</button></div>
    <div class="pl-cats">${['All', ...cats].map(c => `<button class="${c === plugUI.cat ? 'on' : ''}" data-act="pl-cat" data-c="${esc(c)}">${esc(c)}</button>`).join('')}</div>
    <div class="pb-grid" id="pb-grid"></div>
    ${plugUI.open ? pluginDetail(plugUI.open) : ''}</div>`;
    const grid = () => {
      const q = plugUI.q.toLowerCase();
      const list = base.filter(
        d =>
          (plugUI.cat === 'All' || (d.category || 'Other') === plugUI.cat) &&
          (!q || [d.name, d.id, d.tagline, d.description, d.category].join(' ').toLowerCase().includes(q))
      );
      $('#pb-grid').innerHTML =
        list
          .map(d => {
            const adds = enabled(d.id) ? pluginAdds(d.id) : [],
              kinds = [...new Set(adds.map(x => x[0]))].slice(0, 3);
            return `<div class="pl-card pb-card ${enabled(d.id) ? '' : 'off'} ${plugUI.open === d.id ? 'sel' : ''}" data-act="pl-open" data-pid="${esc(d.id)}" style="--pc:${esc(d.color || '#5b5bd6')}">
        <div class="pb-top">${plugIcon(d, 44)}<div class="pb-act">${hasSettings(d.id) ? `<button class="pb-gear" data-act="pl-settings" data-pid="${esc(d.id)}" title="Settings">${NAV_ICONS.gear}</button>` : ''}<button class="switch sm ${enabled(d.id) ? 'on' : ''}" data-act="toggle-plugin" data-pid="${esc(d.id)}" aria-label="Turn ${esc(d.name || d.id)} ${enabled(d.id) ? 'off' : 'on'}"></button></div></div>
        <b>${esc(d.name || d.id)}</b><span class="pb-tag">${esc(d.tagline || d.description || '')}</span>
        <div class="pb-foot"><i>${esc(d.category || 'Other')}</i>${d.spaces && d.spaces.length === 1 ? `<i>${d.spaces[0] === 'work' ? 'Work only' : 'Life only'}</i>` : ''}${kinds.map(k => `<i class="k">${esc(k)}</i>`).join('')}${d.userCode ? '<i class="k">Yours</i>' : ''}</div>
      </div>`;
          })
          .join('') ||
        `<div class="pb-empty">${plugUI.tab === 'available' && !q ? 'Everything is switched on. Bold.' : 'No plugins match.'}</div>`;
    };
    grid();
    const qi = $('#pb-q');
    qi.oninput = () => {
      plugUI.q = qi.value;
      grid();
    };
    if (plugUI.q) {
      qi.focus();
      qi.setSelectionRange(qi.value.length, qi.value.length);
    }
  }
  function pluginDetail(pid) {
    const d = Reg.defs.find(x => x.id === pid);
    if (!d) return '';
    const adds = enabled(pid) ? pluginAdds(pid) : [];
    return `<div class="pb-scrim" data-act="pl-close"></div><aside class="pb-detail" style="--pc:${esc(d.color || '#5b5bd6')}">
    <button class="pb-x" data-act="pl-close" aria-label="Close">✕</button>
    <div class="pb-dh">${plugIcon(d, 64)}<div><h2>${esc(d.name || d.id)}</h2><div class="muted">${esc(d.tagline || '')}</div></div></div>
    <div class="pb-dbtns"><button class="btn ${enabled(pid) ? '' : 'primary'}" data-act="toggle-plugin" data-pid="${esc(pid)}">${enabled(pid) ? 'Turn off' : 'Turn on'}</button>
      ${hasSettings(pid) ? `<button class="btn primary" data-act="pl-settings" data-pid="${esc(pid)}">${NAV_ICONS.gear} Settings</button>` : ''}
      ${d.userCode ? `<button class="btn ghost danger" data-act="remove-plugin" data-pid="${esc(pid)}">Remove</button>` : ''}</div>
    <p>${esc(d.description || '')}</p>
    ${adds.length ? `<div class="pb-sec">What it adds</div><ul class="pb-adds">${adds.map(([k, t]) => `<li><i>${esc(k)}</i>${esc(t)}</li>`).join('')}</ul>` : enabled(pid) ? '' : '<div class="pb-sec">Turn it on to see what it adds.</div>'}
    <div class="pb-meta"><span>v${esc(d.version || '1.0')}</span><span>${d.userCode ? 'Installed by you' : 'Built-in'}</span><span>${esc(d.category || 'Other')}</span><span class="mono">${esc(d.id)}</span></div>
  </aside>`;
  }
  const PLUG_CATS = ['Meetings', 'Clients', 'Productivity', 'Look & feel', 'Fun', 'Integrations', 'System', 'Other'];
  /* plugin icon: SVG markup (inner paths or a full <svg>), an image URL, or an emoji — on a tile in the plugin's colour */
  function plugIcon(d, size = 36) {
    const col = d.color || COLORS[Math.abs([...String(d.id)].reduce((a, ch) => (a * 31 + ch.charCodeAt(0)) | 0, 7)) % COLORS.length];
    const ic = String(d.icon || '');
    const inner = !ic
      ? `<b>${esc((d.name || d.id || '?').trim()[0].toUpperCase())}</b>`
      : /^(https?:|data:image)/.test(ic)
        ? `<img src="${esc(ic)}" alt="">`
        : ic.trim().startsWith('<svg')
          ? ic
          : ic.trim().startsWith('<')
            ? `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">${ic}</svg>`
            : `<span>${esc(ic)}</span>`;
    // a plugin built around one service shows that service's logo, over its own icon (seen again if the logo can't load)
    const lg = d.site ? logoHtml(d.site, { size: Math.round(size * 0.62) }) : '';
    return `<span class="pl-ic${lg ? ' has-site' : ''}" style="--pc:${esc(col)};width:${size}px;height:${size}px;border-radius:${Math.round(size * 0.28)}px">${inner}${lg}</span>`;
  }
  // Settings → Connections (2026-11-18): paste keys for outside services; the NAS keeps them and never sends them back
  async function drawConnections() {
    const box = $('#conn-list'); if (!box) return;
    let list;
    try { const r = await fetch('api/keys'); if (!r.ok) throw new Error(); list = await r.json(); }
    catch (e) { box.innerHTML = '<p class="muted">Connections are kept on your NAS. Open ' + esc(APP.name) + ' from the NAS to set them up.</p>'; return; }
    const row = k => `<div class="conn" data-k="${esc(k.id)}"><div class="conn-h"><b>${esc(k.name)}</b><span class="conn-st ${k.set ? 'on' : ''}">${k.set ? `${icon('check')}Connected${k.tail ? ' · ends in ' + esc(k.tail) : ''}${k.from === 'env' ? ' · from .env' : ''}` : 'Not connected'}</span></div>
      <div class="muted conn-for">${esc(k.for)}</div>
      <div class="row conn-in"><input class="inp" type="password" autocomplete="off" spellcheck="false" placeholder="${k.set ? 'Paste a new key to replace it' : 'Paste the key'}" aria-label="${esc(k.name)} key">
        <button class="btn primary" data-conn="save">Save</button>${k.from === 'page' ? '<button class="btn ghost" data-conn="remove">Remove</button>' : ''}</div>
      <div class="muted conn-get">Where to get it: ${esc(k.get)} · <a href="${esc(k.link)}" target="_blank" rel="noopener">open</a></div></div>`;
    box.innerHTML = list.map(row).join('');
    box.querySelectorAll('.conn').forEach(c => {
      const id = c.dataset.k, inp = c.querySelector('input');
      const send = async value => {
        const r = await fetch('api/keys', { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ id, value }) });
        const j = await r.json().catch(() => ({}));
        if (!r.ok) return toast(j.error || "Couldn't save that key");
        toast(value ? "Saved. It's used from now on." : 'Removed');
        // the record collection comes over now rather than at the next 6-hourly copy
        if (id === 'DISCOGS_TOKEN' && value) fetch('api/radar/discogs/sync', { method: 'POST' }).catch(() => {});
        drawConnections();
      };
      c.querySelector('[data-conn=save]').onclick = () => { const v = inp.value.trim(); if (!v) return inp.focus(); send(v); };
      inp.onkeydown = e => { if (e.key === 'Enter') c.querySelector('[data-conn=save]').click(); };
      const rm = c.querySelector('[data-conn=remove]'); if (rm) rm.onclick = () => send('');
    });
  }
  function openSettings(tab) {
    if (tab) settingsTab = tab;
    const tabs = [
      ['general', 'General'],
      ['plugins', 'Plugins'],
      ['connections', 'Connections'],
      ['dev', 'Developer'],
      ['data', 'Data']
    ];
    let body = `<div class="tabs">${tabs.map(([k, l]) => `<button class="${settingsTab === k ? 'on' : ''}" data-act="set-tab" data-tab="${k}">${l}</button>`).join('')}</div>`;
    if (settingsTab === 'general') {
      body += `<div class="field"><label>Desktop notifications</label><button class="btn" data-act="notif">${'Notification' in window && Notification.permission === 'granted' ? '✓ Enabled' : 'Enable notifications'}</button><div class="muted" style="font-size:12px;margin-top:6px">Notices also appear in the app itself.</div></div>
      <div class="field"><label>Theme</label><div class="seg"><button data-act="set-theme" data-v="light" class="${S.settings.theme === 'light' ? 'on' : ''}">Light</button><button data-act="set-theme" data-v="dark" class="${S.settings.theme === 'dark' ? 'on' : ''}">Dark</button></div></div>
      <div class="field"><label>Motion</label><div class="row" style="align-items:center"><select class="inp" id="set-motion" style="width:auto">${[
        ['auto', 'Match system'],
        ['reduce', 'Reduced'],
        ['full', 'Full']
      ]
        .map(([v, l]) => `<option value="${v}" ${(S.settings.motion || 'auto') === v ? 'selected' : ''}>${l}</option>`)
        .join(
          ''
        )}</select><span class="muted" style="font-size:12px">Reduced turns off damage numbers, confetti, springs and the living garden.</span></div></div>`;
    } else if (settingsTab === 'plugins' && !openSettings.legacy) {
      settingsTab = 'general';
      closeModal();
      go('plugins');
      return;
    } else if (settingsTab === 'plugins') {
      const cats = [...new Set(Reg.defs.map(d => d.category || 'Other'))].sort((a, b) => PLUG_CATS.indexOf(a) - PLUG_CATS.indexOf(b));
      const q = (plugUI.q || '').toLowerCase(),
        cat = plugUI.cat || 'All';
      const list = Reg.defs.filter(
        d =>
          (cat === 'All' || (d.category || 'Other') === cat) &&
          (!q || [d.name, d.id, d.tagline, d.description].join(' ').toLowerCase().includes(q))
      );
      const on = Reg.defs.filter(d => enabled(d.id)).length;
      body += `<div class="pl-bar"><input class="inp" id="pl-q" placeholder="Search ${Reg.defs.length} plugins…" value="${esc(plugUI.q || '')}"><span class="muted" style="font-size:12px;white-space:nowrap">${on} on</span></div>
      <div class="pl-cats">${['All', ...cats].map(c => `<button class="${c === cat ? 'on' : ''}" data-act="pl-cat" data-c="${esc(c)}">${esc(c)}</button>`).join('')}</div>
      <div class="pl-grid">${
        list
          .map(d => {
            const open = plugUI.open === d.id;
            return `<div class="pl-card ${enabled(d.id) ? '' : 'off'} ${open ? 'open' : ''}" data-act="pl-open" data-pid="${esc(d.id)}">
          <div class="pl-top">${plugIcon(d, 36)}<div class="pl-tx"><b>${esc(d.name || d.id)}</b><span>${esc(d.tagline || d.description || '')}</span></div><button class="switch sm ${enabled(d.id) ? 'on' : ''}" data-act="toggle-plugin" data-pid="${esc(d.id)}" aria-label="Turn ${esc(d.name || d.id)} ${enabled(d.id) ? 'off' : 'on'}"></button></div>
          ${open ? `<div class="pl-more"><p>${esc(d.description || '')}</p><div class="pl-meta"><span>v${esc(d.version || '1.0')}</span><span>${d.userCode ? 'Installed by you' : 'Built-in'}</span>${d.category ? `<span>${esc(d.category)}</span>` : ''}${d.settings && enabled(d.id) ? `<button class="btn" data-act="pl-settings" data-pid="${esc(d.id)}">Settings</button>` : ''}${d.userCode ? `<button class="btn ghost danger" data-act="remove-plugin" data-pid="${esc(d.id)}">Remove</button>` : ''}</div></div>` : ''}
        </div>`;
          })
          .join('') || '<div class="muted" style="padding:20px 0;font-size:13px">No plugins match.</div>'
      }</div>`;
    } else if (settingsTab === 'connections') {
      body += `<p class="muted" style="margin:0 0 12px">Keys for the outside services ${esc(APP.name)} can use. Paste one and it's used straight away. Keys are kept on your NAS only: this page can save or remove them but never shows them again. Keys in <code>.env</code> work too; one pasted here takes over.</p><div id="conn-list"><p class="muted">Loading…</p></div>`;
    } else if (settingsTab === 'dev') {
      body += `<p class="muted" style="margin:0">Every page in ${esc(APP.name)} (Radar, Radio, KEXP, Downloads…) is a plugin built on this API. Write your own:</p>
<pre class="code">Cadence.registerPlugin({
  id: 'my-page', name: 'My page', version: '1.0.0',
  description: 'A page of my own',
  setup(api) {
    // a page in the sidebar ('music' puts it with the music pages)
    api.views.add({ id: 'mine', title: 'Mine', icon: '◇', group: 'music',
      render: (el, api) =&gt; { el.innerHTML = '...'; } });

    // command palette entries (⌘K), and more search results there
    api.commands.add({ title: 'Do something', run: api =&gt; { ... } });
    api.search.add(async q =&gt; [{ title: 'A result', run() { } }]);

    // also: api.storage.{get,set}  api.ui.{toast,navigate,copy,modal,close,icon,logo}
    //       api.island.{show,live,clear}  api.notify({...})  api.on('render', ...)
  }
});</pre>
      <div class="field"><label>Install a plugin from code</label><textarea class="inp" id="dev-code" style="min-height:140px;font-family:var(--mono);font-size:12px" placeholder="Paste a Cadence.registerPlugin({...}) call"></textarea><div class="row" style="margin-top:8px"><button class="btn primary" data-act="dev-install">Install</button></div></div>`;
    } else {
      body += `<div class="field"><label>Storage</label><div class="muted">${Store.status === 'synced' ? (Store.server ? 'Saved on your ' + esc(APP.name) + ' server (NAS), with daily backups — shared by every device that opens it.' : 'Synced to your Claude account — available on any device where you open Cadence.') : 'Saved in this browser only.'} ${S.tasks.length} tasks · ${S.clients.length} clients · ${S.meetings.length} meetings.</div></div>
      <div class="field"><label>Backup</label><div class="row"><button class="btn" data-act="export">Copy backup (JSON)</button><button class="btn" data-act="import-open">Restore from backup…</button></div></div>`;
    }
    openModalHTML('Settings', body, '', 'wide');
    if (settingsTab === 'connections') drawConnections();
    const pq = $('#pl-q');
    if (pq)
      pq.addEventListener('input', () => {
        plugUI.q = pq.value;
        clearTimeout(plugUI.t);
        plugUI.t = setTimeout(() => {
          const pos = pq.selectionStart;
          openSettings();
          const n = $('#pl-q');
          if (n) {
            n.focus();
            n.setSelectionRange(pos, pos);
          }
        }, 140);
      });
    const mo = $('#set-motion');
    if (mo)
      mo.addEventListener('change', () => {
        S.settings.motion = mo.value;
        save();
        render();
      });
  }

  /* =========================================================
   Global events
   ========================================================= */
  document.addEventListener('click', e => {
    const a = e.target.closest('[data-act]');
    const gl = e.target.closest('.gl');
    if (gl) {
      const g = gl.dataset.go;
      if (g && g.startsWith('#')) {
        const el = $(g);
        el && el.scrollIntoView({ behavior: 'smooth', block: 'start' });
      } else if (g && g !== route()) go(g);
      return;
    }
    if (e.target.id === 'scrim') {
      closeModal();
      return;
    }
    if (!a) return;
    const act = a.dataset.act;
    switch (act) {
      case 'remove-plugin': {
        const d = Reg.defs.find(x => x.id === a.dataset.pid);
        if (!d || !d.userCode) break;
        S.userPlugins = S.userPlugins.filter(c => c !== d.userCode);
        Reg.defs = Reg.defs.filter(x => x !== d);
        plugUI.open = null;
        save();
        rebuildPlugins();
        render();
        toast(`Removed ${d.name || d.id}`);
        break;
      }
      case 'pl-cat':
        plugUI.cat = a.dataset.c;
        route() === 'plugins' ? renderView() : openSettings();
        break;
      case 'pl-tab':
        plugUI.tab = a.dataset.t;
        plugUI.cat = 'All';
        renderView();
        break;
      case 'pl-open':
        if (e.target.closest('button')) break;
        plugUI.open = plugUI.open === a.dataset.pid ? null : a.dataset.pid;
        route() === 'plugins' ? renderView() : openSettings();
        break;
      case 'pl-close':
        plugUI.open = null;
        renderView();
        break;
      case 'pl-settings':
        openPluginSettings(a.dataset.pid);
        break;
      case 'all-views':
        e.preventDefault();
        allViews();
        break;
      case 'open-plugins':
        closeModal();
        go('plugins');
        break;
      case 'ins-tab':
        S.settings.insightsTab = a.dataset.id;
        persistLocal();
        render();
        break;
      case 'theme': // the Themes plugin offers a quick switcher; without it this is the plain light/dark toggle
        if (window.CadenceThemes && window.CadenceThemes.quick && enabled('themes')) window.CadenceThemes.quick(a);
        else {
          S.settings.theme = S.settings.theme === 'dark' ? 'light' : 'dark';
          save();
          render();
        }
        break;
      case 'settings':
        openSettings();
        break;
      case 'set-tab':
        openSettings(a.dataset.tab);
        break;
      case 'set-theme':
        S.settings.theme = a.dataset.v;
        save();
        render();
        openSettings();
        break;
      case 'notif':
        try {
          Notification.requestPermission()
            .then(p => {
              toast(p === 'granted' ? 'Desktop notifications on' : 'Notifications blocked here — in-app reminders still work');
              openSettings();
            })
            .catch(() => toast('Notifications aren’t available in this window — in-app reminders still work'));
        } catch (err) {
          toast('Notifications aren’t available in this window — in-app reminders still work');
        }
        break;
      case 'toggle-plugin': {
        const p = a.dataset.pid,
          was = enabled(p);
        S.disabled = was ? [...S.disabled, p] : S.disabled.filter(x => x !== p);
        save();
        rebuildPlugins();
        render();
        if (route() !== 'plugins') openSettings();
        else {
          const d = Reg.defs.find(x => x.id === p);
          toast(
            `${d ? d.name || d.id : p} ${was ? 'turned off' : 'is on'}`,
            was
              ? [
                  {
                    label: 'Undo',
                    run: () => {
                      S.disabled = S.disabled.filter(x => x !== p);
                      save();
                      rebuildPlugins();
                      render();
                    }
                  }
                ]
              : hasSettings(p)
                ? [{ label: 'Settings', run: () => openPluginSettings(p) }]
                : []
          );
        }
        break;
      }
      case 'dev-install': {
        const code = $('#dev-code').value.trim();
        if (!code) return;
        try {
          loadingUser = code;
          try {
            new Function('Cadence', code)(window.Cadence);
          } finally {
            loadingUser = null;
          }
          S.userPlugins = [...S.userPlugins, code];
          save();
          toast('Plugin installed');
          openSettings('plugins');
        } catch (err) {
          toast(
            /eval|unsafe|Content Security/i.test(String(err))
              ? 'This host blocks running pasted code. Plugins can be added in the app source instead.'
              : 'Plugin error: ' + err.message
          );
        }
        break;
      }
      case 'export':
        copyText(JSON.stringify(S, null, 2));
        break;
      case 'import-open':
        openModalHTML(
          'Restore from backup',
          `<p class="muted" style="margin:0">This replaces everything currently in Cadence.</p><textarea class="inp" id="imp-json" style="min-height:260px;font-family:var(--mono);font-size:12px" placeholder="Paste backup JSON"></textarea>`,
          `<button class="btn" data-act="close-modal">Cancel</button><button class="btn primary" data-act="import-run">Restore</button>`
        );
        break;
      case 'import-run':
        try {
          const d = JSON.parse($('#imp-json').value);
          if (!Array.isArray(d.tasks)) throw new Error('Not a ' + APP.name + ' backup');
          S = Object.assign(blank(), d);
          save();
          rebuildPlugins();
          closeModal();
          render();
          toast('Backup restored');
        } catch (err) {
          toast('Could not restore: ' + err.message);
        }
        break;
      case 'close-modal':
        closeModal();
        break;
      case 'shortcuts':
        showShortcuts();
        break;
    }
  });
  function showShortcuts() {
    const rows = [
      ['⌘K  or  /', 'Command palette & search'],
      ['Any letter', 'Start typing anywhere to search artists, songs and pages'],
      ['?', 'This help'],
      ['Esc', 'Close panel']
    ];
    openModalHTML('Keyboard shortcuts', `<div class="kbd-grid">${rows.map(([k, l]) => `<kbd>${k}</kbd><span>${l}</span>`).join('')}</div>`, `<button class="btn primary" data-act="close-modal">Got it</button>`);
  }

  document.addEventListener('keydown', e => {
    const typing = /INPUT|TEXTAREA|SELECT/.test(e.target.tagName) || e.target.isContentEditable;
    if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
      e.preventDefault();
      $('#scrim').classList.contains('open') ? closeModal() : openPalette();
      return;
    }
    if (e.key === 'Escape') {
      if ($('#scrim').classList.contains('open')) closeModal();
      return;
    }
    if (typing || e.metaKey || e.ctrlKey || e.altKey) return;
    if (e.key === '/') {
      e.preventDefault();
      openPalette();
    }
    // just start typing on a page (no box focused) and ⌘K opens with what you typed (2026-12-10); not over crate mode or a panel
    if (e.key.length === 1 && /[\p{L}\p{N}]/u.test(e.key) && !$('#scrim').classList.contains('open') && !document.body.classList.contains('cr-on')) {
      e.preventDefault();
      openPalette(e.key);
      return;
    }
    if (e.key === '?') {
      e.preventDefault();
      showShortcuts();
    }
  });




  /* user-installed plugins */
  function loadUserPlugins() {
    for (const code of S.userPlugins || []) {
      loadingUser = code;
      try {
        new Function('Cadence', code)(window.Cadence);
      } catch (e) {
        console.warn('User plugin failed', e);
      }
      loadingUser = null;
    }
  }
  loadUserPlugins();

  booted = true;
  noteOff(SPACE, S);
  render();
  takeShare();
  // the service worker keeps an offline copy of the app (sw.js), so Cadence opens away from the NAS from this
  // browser's own data. HTTPS (or localhost) only, as browsers require.
  if ('serviceWorker' in navigator && window.isSecureContext)
    addEventListener('load', () => navigator.serviceWorker.register('sw.js').catch(() => {}), { once: true });
  /* a new version on the NAS: old tabs running old code against new data cause odd bugs. Background tabs with nothing
   half-typed reload themselves; otherwise a banner asks. */
  const Build = { id: null, pending: false };
  const busyEditing = () =>
    !!(
      (document.activeElement &&
        document.activeElement.matches('input:not(.pop-search),textarea,[contenteditable="true"]') &&
        document.activeElement.value !== '') ||
      $('#modal.on, #modal:not([hidden]) .inp:focus')
    );
  async function checkBuild(onFocus) {
    try {
      const r = await fetch('api/health', { cache: 'no-store' });
      if (!r.ok) return;
      const j = await r.json();
      if (!j.build) return;
      if (!Build.id) {
        Build.id = j.build;
        return;
      }
      if (j.build !== Build.id) {
        Build.pending = true;
        if (onFocus && !busyEditing()) return reloadNow();
        newBuild();
      }
    } catch (e) {}
  }
  function reloadNow() {
    try {
      persistLocal && persistLocal();
    } catch (e) {}
    location.reload();
  }
  function newBuild() {
    if (document.hidden && !busyEditing()) return reloadNow();
    if ($('#upd-bar')) return;
    const b = document.createElement('div');
    b.id = 'upd-bar';
    b.innerHTML = `<span>✨ ${esc(APP.name)} was updated on your NAS</span><button class="btn primary" id="upd-go">Reload</button><button class="upd-x" id="upd-x" title="Later">✕</button>`;
    document.body.appendChild(b);
    $('#upd-go').onclick = reloadNow;
    $('#upd-x').onclick = () => b.remove();
  }
  document.addEventListener('visibilitychange', () => {
    if (document.hidden && Build.pending && !busyEditing()) reloadNow();
    else if (!document.hidden) refocus();
  });
  /* coming back to Cadence (tab shown or window focused): fetch everything again, and if the NAS has a newer version,
   reload straight away unless something is half-typed or a meeting is open (then the banner asks). Plugins get 'refocus'. */
  let lastFocus = 0;
  function refocus() {
    if (Date.now() - lastFocus < 4000) return;
    lastFocus = Date.now();
    checkBuild(true);
    if (Store.mode) {
      try {
        Store.pull(false);
      } catch (e) {}
      try {
        Prefs.pull();
      } catch (e) {}
    }
    emit('refocus');
  }
  addEventListener('focus', refocus);
  setTimeout(checkBuild, 2500);
  setInterval(checkBuild, 60000);
  /* the saved copy lives in IndexedDB (too big for localStorage): read it, then draw, and only then sync */
  if (HOLD.on) {
    const shown = setTimeout(() => toast('Opening your saved copy…'), 600);
    Promise.all([
      ...[...HOLD.spaces].map(sp => IDB.get(LS_KEYS[sp]).then(v => [sp, v])),
      HOLD.sync ? IDB.get(Sync.KEY).then(v => ['sync', v]) : null
    ])
      .then(rows => {
        for (const r of rows) {
          if (!r) continue;
          const [k, v] = r;
          if (k === 'sync') {
            if (v) { Sync.st = Object.assign({ init: false, cursor: 0, recs: {}, dirty: {} }, v); fpRecs(Sync.st.recs); }
            continue;
          }
          if (!v) continue;
          setDoc(k, Object.assign(blank(), v));
        }
      })
      .catch(e => {
        // couldn't read it: start this device fresh against the NAS (a full pull), never pushing the empty placeholder
        console.warn(APP.name + ': IndexedDB copy unreadable', e);
        Sync.st = { init: false, cursor: 0, recs: {}, dirty: {} };
        toast("Couldn't open this browser's saved copy. Your NAS has everything; it's loading from there.");
      })
      .finally(() => {
        clearTimeout(shown);
        HOLD.on = false;
        loadUserPlugins();
        noteOff(SPACE, S);
        rebuildPlugins();
        render();
        Store.init();
      });
  } else Store.init();
  /* phones (user, 2026-11-17): a tab bar along the bottom, within thumb reach: the app's tabs (CADENCE_APP.tabs), Search
     (⌘K) and Menu (the slide-over sidebar, in place of the corner button). Plain icons and labels, no counts. Shown by
     core.css at 640 px and narrower. */
  (() => {
    const bar = document.createElement('nav');
    bar.id = 'tabbar';
    bar.setAttribute('aria-label', 'Main');
    const glass =
      '<svg viewBox="0 0 24 24"><circle cx="11" cy="11" r="6.5"/><path d="M16 16l4.5 4.5"/></svg>';
    const menu = '<svg viewBox="0 0 24 24"><path d="M4 7h16M4 12h16M4 17h16"/></svg>';
    bar.innerHTML = (APP.tabs || []).map(([k, ic, label]) => [k, icon(ic), label]).concat([['search', glass, 'Search'], ['menu', menu, 'Menu']])
      .map(([k, ic, label]) => `<button type="button" data-tb="${k}" class="tb-${k}">${ic}<span>${label}</span></button>`)
      .join('');
    document.body.appendChild(bar);
    bar.addEventListener('click', e => {
      const b = e.target.closest('[data-tb]');
      if (!b) return;
      const k = b.dataset.tb;
      if (k === 'menu') return void document.body.classList.toggle('nav-open');
      document.body.classList.remove('nav-open');
      if (k === 'search') return void openPalette();
      go(k);
    });
    const mark = () => {
      const r = route();
      bar.querySelectorAll('[data-tb]').forEach(b => {
        const on = b.dataset.tb === r || (b.dataset.tb === 'menu' && document.body.classList.contains('nav-open'));
        b.classList.toggle('on', on);
        if (b.dataset.tb === r) b.setAttribute('aria-current', 'page');
        else b.removeAttribute('aria-current');
      });
    };
    addEventListener('hashchange', mark);
    new MutationObserver(mark).observe(document.body, { attributes: true, attributeFilter: ['class'] });
    mark();
  })();
  /* narrow layout: slide-over sidebar */
  $('#nav-btn') && $('#nav-btn').addEventListener('click', () => document.body.classList.toggle('nav-open'));
  $('#nav-scrim') && $('#nav-scrim').addEventListener('click', () => document.body.classList.remove('nav-open'));
  addEventListener('hashchange', () => document.body.classList.remove('nav-open'));
  // phones: anything you tap in the slide-over menu that does something closes it (not the widget dock, which opens beside it)
  document.addEventListener('click', e => {
    if (!document.body.classList.contains('nav-open')) return;
    const a = e.target.closest('.side a[href], .side [data-act]');
    if (a && !/^dock-/.test(a.dataset.act || '')) setTimeout(() => document.body.classList.remove('nav-open'), 30);
  });
})();
