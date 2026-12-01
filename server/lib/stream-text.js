'use strict';
// Big downloads read a piece at a time (2026-12-01): the Pitchfork and The Current datasets are 40–90 MB each, and
// reading one whole into memory and parsing it in one go froze the music side (and could run it out of memory, so it
// restarted and tried again). streamText hands the text over in chunks and waits for each to be dealt with; CsvParser
// keeps its place between chunks (quoted fields can hold commas, quotes and newlines). Callers yield to the event loop
// between batches (tick) so pages keep answering while an import runs.
async function streamText(url, onText, { timeoutMs = 30 * 60e3, maxBytes = 400 * 1024 * 1024, headers = {} } = {}) {
  const r = await fetch(url, { headers: { 'User-Agent': 'CrateDigger/1 (self-hosted music app; personal use)', ...headers }, redirect: 'follow', signal: AbortSignal.timeout(timeoutMs) });
  if (!r.ok || !r.body) throw new Error('HTTP ' + r.status);
  const dec = new TextDecoder('utf-8'), reader = r.body.getReader(); let bytes = 0;
  for (;;) {
    const { done, value } = await reader.read(); if (done) break;
    bytes += value.length; if (bytes > maxBytes) { try { await reader.cancel(); } catch {} throw new Error('Download bigger than expected'); }
    await onText(dec.decode(value, { stream: true }));
  }
  const tail = dec.decode(); if (tail) await onText(tail);
  return bytes;
}
class CsvParser {
  constructor() { this.row = []; this.f = ''; this.q = false; this.qPending = false; this.cr = false; }
  feed(text) {
    const out = []; let { row, f, q, qPending, cr } = this;
    for (let i = 0; i < text.length; i++) {
      const c = text[i];
      if (cr) { cr = false; if (c === '\n') continue; }
      if (qPending) { qPending = false; if (c === '"') { f += '"'; continue; } q = false; }
      if (q) { if (c === '"') { qPending = true; continue; } f += c; continue; }
      if (c === '"') { q = true; continue; }
      if (c === ',') { row.push(f); f = ''; continue; }
      if (c === '\n' || c === '\r') { if (c === '\r') cr = true; row.push(f); f = ''; out.push(row); row = []; continue; }
      f += c;
    }
    Object.assign(this, { row, f, q, qPending, cr }); return out;
  }
  end() { if (this.qPending) this.q = false; const out = []; if (this.f || this.row.length) { this.row.push(this.f); out.push(this.row); } this.row = []; this.f = ''; return out; }
}
// lines of a text stream (JSONL)
class LineSplitter { constructor() { this.rest = ''; } feed(t) { const s = this.rest + t, parts = s.split('\n'); this.rest = parts.pop(); return parts; } end() { const r = this.rest; this.rest = ''; return r ? [r] : []; } }
const tick = () => new Promise(r => setImmediate(r));
module.exports = { streamText, CsvParser, LineSplitter, tick };
