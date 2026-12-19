// ============================================================
//  >>> DESTINATION: TheMostLocal/TRAPP2-Frontend
//  >>> FILE PATH:   mirror.js      (index.html loads it in <head>, before every other script)
//
//  z210 - TRAPP2-1 FROM ITS MIRROR. GitHub disabled TheMostLocal/TRAPP2-1 on 11-24 (review pending); its workflows
//  now run on the owner's computer (the local runner), which publishes data/ to a PUBLIC Supabase Storage bucket
//  under the same paths:
//      https://raw.githubusercontent.com/TheMostLocal/TRAPP2-1/main/data/fx/rates.json
//   -> https://gixshznhazbnsnwzmyrr.supabase.co/storage/v1/object/public/mirror/TRAPP2-1/main/data/fx/rates.json
//  Every fetch() of a TRAPP2-1 raw URL - app.js, datatab, fedmon, regimecert, credit, quantdesk, marketextras,
//  charts, trends - goes to the mirror first and falls back to GitHub (if the repository comes back nothing has to
//  change); app_config.json (key proxy + public Supabase settings for a new device) comes back the same way.
//  No header from the caller is forwarded and no credentials are sent: a GitHub token can never reach the mirror.
//  The query string (the app's cache-busters) is dropped on the mirror - its CDN serves prices / FX / the tape for
//  at most 60 s, history 1 h, and `cache: 'no-cache'` still revalidates (a 304 costs no egress).
//  Object names: characters the bucket refuses become "(" + UTF-8 hex + ")": history/^GSPC.json ->
//  history/(5E)GSPC.json - the same rule as the runner (mirror.py) and the bot (t21_mirror.py).
//  Off switch for one browser: localStorage['valuatio.t21mirror'] = 'off'. Console: __t21Mirror.stats, .status()
//  z229: stats.missingPaths - which files were on neither (the Market Wrap's Copy report names them; Collin's 12-18
//  report counted 21 without saying which).
// ============================================================
(function () {
  'use strict';
  if (typeof window === 'undefined' || typeof window.fetch !== 'function' || window.__t21Mirror) return;
  var BASE = 'https://gixshznhazbnsnwzmyrr.supabase.co/storage/v1/object/public/mirror';
  var REPOS = { 'TRAPP2-1': true };
  var RAW = /^https:\/\/raw\.githubusercontent\.com\/([^\/]+)\/([^\/]+)\/(?:refs\/heads\/)?main\/([^?#]+)/;
  var SAFE = /^[A-Za-z0-9\/!\-_.*'):&$@=;+,]$/;
  var OFF_KEY = 'valuatio.t21mirror';
  var orig = window.fetch.bind(window);
  var enc = typeof TextEncoder !== 'undefined' ? new TextEncoder() : null;
  var stats = { mirror: 0, github: 0, missing: 0, missingPaths: [] };

  function off() { try { return window.localStorage.getItem(OFF_KEY) === 'off'; } catch (e) { return false; } }
  function hexOf(ch) {
    var b = enc ? enc.encode(ch) : unescape(encodeURIComponent(ch)).split('').map(function (c) { return c.charCodeAt(0); });
    var h = '';
    for (var i = 0; i < b.length; i++) h += (b[i] < 16 ? '0' : '') + b[i].toString(16).toUpperCase();
    return h;
  }
  function key(path) {
    var out = '';
    for (var ch of path) out += SAFE.test(ch) ? ch : '(' + hexOf(ch) + ')';
    return out;
  }
  function decode(p) { try { return decodeURIComponent(p); } catch (e) { return p; } }
  function mirrorUrl(url) {
    var m = RAW.exec(String(url || ''));
    if (!m || !REPOS[m[2]]) return null;
    return BASE + '/' + m[2] + '/main/' + key(decode(m[3]));
  }
  function miss(url) {                                     // z229: remember which file (the path after main/)
    var m = RAW.exec(String(url || ''));
    var p = m ? decode(m[3]) : String(url || '');
    if (stats.missingPaths.indexOf(p) < 0 && stats.missingPaths.length < 60) stats.missingPaths.push(p);
  }
  function count(r, url) {
    if (r && r.ok) stats.github++;
    else { stats.missing++; miss(url); }
    return r;
  }

  window.fetch = function (input, init) {
    var isReq = input && typeof input === 'object' && 'url' in input;
    var url = typeof input === 'string' ? input : (isReq ? input.url : String(input));
    var method = String((init && init.method) || (isReq && input.method) || 'GET').toUpperCase();
    var murl = (method === 'GET' || method === 'HEAD') && !off() ? mirrorUrl(url) : null;
    if (!murl) return orig(input, init);
    var opts = { method: method, mode: 'cors', credentials: 'omit', redirect: 'follow' };
    if (init && init.cache) opts.cache = init.cache;
    var sig = (init && init.signal) || (isReq && input.signal) || null;
    if (sig) opts.signal = sig;
    return orig(murl, opts).then(function (r) {
      if (r.ok) { stats.mirror++; return r; }
      return orig(input, init).then(function (g) { return count(g, url); }, function () { stats.missing++; miss(url); return r; });
    }, function (err) {
      if (sig && sig.aborted) throw err;
      return orig(input, init).then(function (g) { return count(g, url); });
    });
  };

  window.__t21Mirror = {
    base: BASE, url: mirrorUrl, key: key, stats: stats,
    status: function () {
      return orig(BASE + '/TRAPP2-1/main/data/_runner/status.json', { cache: 'no-cache', credentials: 'omit' })
        .then(function (r) { return r.ok ? r.json() : null; })['catch'](function () { return null; });
    }
  };
})();
