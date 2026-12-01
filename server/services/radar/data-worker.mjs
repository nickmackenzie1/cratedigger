// Radar's whole picture, worked out on a thread of its own (2026-12-01). It took about 2 s on the NAS when Radar was
// young; with the full KEXP history and every source in, it took minutes, on the music side's main thread, so every
// other music request (follow, releases, KEXP history…) waited behind it and the app froze. It reads the store with its
// own connection and sends the finished picture back. One thread, kept for the next build; radar.js asks for builds.
import { parentPort } from "node:worker_threads";
import * as store from "./lib/store.mjs";
import * as data from "./lib/dashboard-data.mjs";
parentPort.on("message", async ({ id }) => {
  try { parentPort.postMessage({ id, v: await data.dashboardData(store.loadState()) }); }
  catch (e) { parentPort.postMessage({ id, error: String((e && e.stack) || e) }); }
});
