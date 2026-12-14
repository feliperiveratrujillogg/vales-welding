'use strict';
var L = require('./_lib.js');
var TYPES = { job: 1, worker: 1, hours: 1, invoice: 1, pay: 1, expense: 1 };
function validId(id) { return typeof id === 'string' && /^[A-Za-z0-9_-]{4,64}$/.test(id); }

module.exports = async function (req, res) {
  if (!L.configured()) return L.json(res, 503, { error: 'not_configured' });
  if (!L.authorized(req)) return L.json(res, 401, { error: 'unauthorized' });
  try {
    if (req.method === 'GET') {
      await L.seedIfNeeded();
      return L.json(res, 200, { records: await L.getAll(), now: Date.now() });
    }
    if (req.method === 'POST') {
      var body = await L.readJson(req);
      var puts = Array.isArray(body.put) ? body.put : [];
      var dels = Array.isArray(body.del) ? body.del : [];
      if (puts.length + dels.length > 400) return L.json(res, 400, { error: 'too_many' });
      for (var i = 0; i < puts.length; i++) {
        var r = puts[i];
        if (!r || !validId(r.id) || !TYPES[r.t]) return L.json(res, 400, { error: 'bad_record' });
        if (JSON.stringify(r).length > 20000) return L.json(res, 400, { error: 'record_too_big' });
      }
      for (var j = 0; j < dels.length; j++) if (!validId(dels[j])) return L.json(res, 400, { error: 'bad_id' });
      await Promise.all(puts.map(L.put).concat(dels.map(L.del)));
      return L.json(res, 200, { ok: true });
    }
    return L.json(res, 405, { error: 'method_not_allowed' });
  } catch (e) {
    return L.json(res, 500, { error: 'server_error' });
  }
};
