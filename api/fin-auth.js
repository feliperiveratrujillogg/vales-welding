'use strict';
var L = require('./_lib.js');
module.exports = async function (req, res) {
  if (req.method !== 'POST') return L.json(res, 405, { error: 'method_not_allowed' });
  if (!L.configured()) return L.json(res, 503, { error: 'not_configured' });
  var body = await L.readJson(req);
  if (!L.checkPassword(body && body.password)) return L.json(res, 401, { error: 'bad_password' });
  return L.json(res, 200, { token: L.sign({ exp: Date.now() + 60 * 24 * 60 * 60 * 1000 }) });
};
