/* Shared helpers for the Vale's finance API (CommonJS, no npm deps).
   Storage: Upstash Redis via the Vercel KV REST API, keys prefixed "vales:".
   Auth: HMAC-signed bearer tokens issued after the shared password. */
'use strict';
var crypto = require('crypto');

var KV_URL = process.env.KV_REST_API_URL || process.env.UPSTASH_REDIS_REST_URL || '';
var KV_TOKEN = process.env.KV_REST_API_TOKEN || process.env.UPSTASH_REDIS_REST_TOKEN || '';
var PASSWORD = process.env.TRACKER_PASSWORD || '';
var SECRET = process.env.AUTH_SECRET || '';

var REC_KEY = 'vales:fin:records';   // hash: field = record id, value = JSON
var SEED_KEY = 'vales:fin:seeded';   // set once so deleted starter rows never come back

function configured() { return !!(KV_URL && KV_TOKEN && PASSWORD && SECRET); }

function kv(command) {
  return fetch(KV_URL, {
    method: 'POST',
    headers: { Authorization: 'Bearer ' + KV_TOKEN, 'Content-Type': 'application/json' },
    body: JSON.stringify(command)
  }).then(function (r) {
    return r.json().then(function (j) {
      if (!r.ok || (j && j.error)) throw new Error('KV error: ' + (j && j.error ? j.error : r.status));
      return j.result;
    });
  });
}

function b64url(buf) { return Buffer.from(buf).toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, ''); }
function fromB64url(s) { s = String(s).replace(/-/g, '+').replace(/_/g, '/'); while (s.length % 4) s += '='; return Buffer.from(s, 'base64'); }

function sign(payload) {
  var data = b64url(JSON.stringify(payload));
  return data + '.' + b64url(crypto.createHmac('sha256', SECRET).update(data).digest());
}
function verifyToken(token) {
  if (!token || token.indexOf('.') < 0) return null;
  var p = token.split('.');
  var expect = b64url(crypto.createHmac('sha256', SECRET).update(p[0]).digest());
  var a = Buffer.from(p[1] || ''), b = Buffer.from(expect);
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return null;
  var payload; try { payload = JSON.parse(fromB64url(p[0]).toString('utf8')); } catch (e) { return null; }
  if (!payload || !payload.exp || Date.now() > payload.exp) return null;
  return payload;
}
function checkPassword(pw) {
  if (!pw || !PASSWORD) return false;
  var a = Buffer.from(String(pw).trim().toLowerCase()), b = Buffer.from(PASSWORD.toLowerCase());
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}
function authorized(req) {
  var m = /^Bearer\s+(.+)$/i.exec(req.headers['authorization'] || '');
  return !!(m && verifyToken(m[1].trim()));
}
function readJson(req) {
  return new Promise(function (resolve) {
    if (req.body && typeof req.body === 'object') return resolve(req.body);
    var raw = '';
    req.on('data', function (c) { raw += c; if (raw.length > 2e6) req.destroy(); });
    req.on('end', function () { try { resolve(raw ? JSON.parse(raw) : {}); } catch (e) { resolve({}); } });
    req.on('error', function () { resolve({}); });
  });
}
function json(res, code, obj) {
  res.statusCode = code;
  res.setHeader('Content-Type', 'application/json');
  res.setHeader('Cache-Control', 'no-store');
  res.end(JSON.stringify(obj));
}

/* ---- records ---- */
function getAll() {
  return kv(['HGETALL', REC_KEY]).then(function (res) {
    var out = [];
    if (Array.isArray(res)) {
      for (var i = 0; i < res.length; i += 2) { try { var o = JSON.parse(res[i + 1]); o.id = res[i]; out.push(o); } catch (e) {} }
    } else if (res && typeof res === 'object') {
      Object.keys(res).forEach(function (k) { try { var o = JSON.parse(res[k]); o.id = k; out.push(o); } catch (e) {} });
    }
    return out;
  });
}
function put(rec) {
  var copy = {}; for (var k in rec) if (k !== 'id') copy[k] = rec[k];
  copy.updated = Date.now();
  return kv(['HSET', REC_KEY, rec.id, JSON.stringify(copy)]);
}
function del(id) { return kv(['HDEL', REC_KEY, id]); }

/* Starter rows: the owner, the first GC, and the insurance payment schedule. */
function seedRows() {
  var rows = [
    { id: 'seed-w-owner', t: 'worker', name: 'Valentin Trujillo-Guerrero', role: 'Owner', rate: '', phone: '(912) 657-5060', w9: 'n/a', insured: 'n/a', start: '', notes: 'Owner. Hours are billed to the GC but not paid as wages.' },
    { id: 'seed-j-mock', t: 'job', name: 'Mock first job', gc: 'Mock Plumbing & Mechanical', site: '', rate: '', terms: 30, start: '', status: 'Upcoming', notes: 'Fill in the site, start date and the hourly rate Vale\'s bills Mock.' },
    { id: 'seed-e-down', t: 'expense', date: '2026-12-10', category: 'Insurance', vendor: 'Amerispan (down payments GL + WC)', amount: 2380.95, job: '', status: 'Paid', note: 'Xpress-pay transaction 17441612102026527, checking ending 1919' }
  ];
  for (var m = 1; m <= 5; m++) rows.push({ id: 'seed-e-wc-' + m, t: 'expense', date: '2027-0' + m + '-11', category: 'Insurance', vendor: 'Honor Capital (workers\' comp loan, acct 16289019)', amount: 174.56, job: '', status: 'Due', note: 'Payment ' + m + ' of 5. $10 late fee after 5 days.' });
  for (var n = 1; n <= 9; n++) rows.push({ id: 'seed-e-gl-' + n, t: 'expense', date: '2027-0' + n + '-11', category: 'Insurance', vendor: 'Standard Premium Finance (GL loan, contract 9281908)', amount: 106.03, job: '', status: 'Due', note: 'Payment ' + n + ' of 9. 5% late fee after 5 days.' });
  return rows;
}
function seedIfNeeded() {
  return kv(['SET', SEED_KEY, String(Date.now()), 'NX']).then(function (r) {
    if (r !== 'OK') return false;
    return Promise.all(seedRows().map(put)).then(function () { return true; });
  });
}

module.exports = { configured: configured, sign: sign, checkPassword: checkPassword, authorized: authorized,
  readJson: readJson, json: json, getAll: getAll, put: put, del: del, seedIfNeeded: seedIfNeeded };
