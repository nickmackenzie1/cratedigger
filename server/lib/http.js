'use strict';
/* Tiny HTTP helpers: send a response, read a request body. */

// the music pages' data, with country music left out (user, 2026-12-08: "absolutely no country music"; lib/no-country.js)
const MUSIC_API = /^\/api\/(radio|radar|records|now|lookup)(\/|$|\?)/;
function send(res, code, body, type = 'application/json') {
  if (body && typeof body === 'object' && !Buffer.isBuffer(body) && res.req && MUSIC_API.test(res.req.url || '') && !/^\/api\/radio\/left-out/.test(res.req.url)) { try { body = require('./no-country').scrub(body); } catch (e) { console.error('no-country', e.message); } }
  res.writeHead(code, { 'Content-Type': type, 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' });
  res.end(typeof body === 'string' || Buffer.isBuffer(body) ? body : JSON.stringify(body));
}
function readBody(req, limit = 10 * 1024 * 1024) {
  return new Promise((resolve, reject) => {
    let size = 0; const chunks = [];
    req.on('data', c => { size += c.length; if (size > limit) { reject(new Error('Body too large')); req.destroy(); } else chunks.push(c); });
    req.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')));
    req.on('error', reject);
  });
}

// A route returns NEXT when the request isn't one of its own, so the next route gets a turn (like Express's next()).
const NEXT = Symbol('next');

module.exports = { NEXT, readBody, send };
