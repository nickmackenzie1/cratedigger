// Radar's scan and the other sources, on a thread of their own (2026-12-01): a scan reads all of Radar, checks the
// communities and sources, and writes everything back; on the music side's main thread that held every music page up
// for minutes at a time. One thread per job (so it sees any key pasted in Settings since), its log lines sent back for
// the Background work page. workerData: { kind: 'scan' | 'sources', only } → { line } …, then { done } or { error }.
import { parentPort, workerData } from "node:worker_threads";
const send = (level) => (...a) => { const t = a.map((x) => (typeof x === "string" ? x : x instanceof Error ? (x.stack || x.message) : JSON.stringify(x))).join(" "); parentPort.postMessage({ line: t, level }); };
console.log = send("log"); console.warn = send("warn"); console.error = send("error");
const m = (n) => import(new URL(n, import.meta.url).href);
try {
  const [radar, store, sources, srcData] = await Promise.all([m("./radar.mjs"), m("./lib/store.mjs"), m("./lib/sources.mjs"), m("./lib/sources-data.mjs")]);
  const runSources = async (only) => { console.log("Checking other sources…"); await sources.runSources(srcData.sourcesCfg(), { store, state: store.loadState(), only }); };
  if (workerData.kind === "scan") { await radar.run({ quiet: false, playlist: false }); parentPort.postMessage({ scanned: true }); await runSources(); }
  else await runSources(workerData.only);
  parentPort.postMessage({ done: true });
} catch (e) { parentPort.postMessage({ error: String((e && e.stack) || e) }); }
