// ============================================================
//  >>> DESTINATION: TheMostLocal/TRAPP2-Frontend
//  >>> FILE PATH:   wrap.js      (index.html loads it after the tab modules)
//
//  z216 - MARKET WRAP. A paper / note button next to the notifications bell opens a drawer:
//    Daily · Weekly · Monthly   the latest session (provisional while it trades), the week and the month to date -
//                               indices, sectors, the 10-year, credit, the dollar, commodities, bitcoin, the VIX,
//                               breadth, options positioning, the macro quad, both books - and the last full week /
//                               month underneath
//    Checks                     every place the data disagree with itself: error (fix the data) · stale (older than
//                               its schedule) · divergence (two independent measures disagree - not an error) ·
//                               watch · ok. The pipeline's checks (TRAPP2-ANALYTICS data/wrap/latest.json, rebuilt
//                               after each Today's Trends run) plus what THIS browser reads right now: the quad and
//                               regime certainty (TRAPP2-1 via its mirror), QUANT's live regime gate (the quant_state
//                               row the QUANT tab reads), Today's Trends, Data Health, the mirror itself.
//  "Copy report" puts all of it on the clipboard as plain text - paste it into a chat to check the data together.
//  z220 - the Financials checks (the financial statements audit: missing fields, statements behind the newest 10-Q /
//  10-K, SEC vs Yahoo, balance sheets that don't add up) and THE REVIEW LINK: every error / stale check and every
//  Financials card is in Review (data/review/open.json -> datareview.js). A check decided there shows "reviewed" here
//  and no longer counts on the badge; "In Review" opens the hub.
//  z223 - IN CONTEXT (Daily tab, under the headline): the wrap's context facts - today's S&P 500 against history, one
//  computed sentence each (TRAPP2-ANALYTICS pipeline/context_facts.py: the year-to-date rank among calendar years since
//  1957, and when notable the distance from the 52-week high, a streak, the biggest move in a while, volatility at an
//  extreme). Hover a sentence for its basis. Copy report carries them too.
//  z236 - THE REPORT GOES BACK BY ITSELF (Collin 12-19: "the report automatically read back to the system and to you so
//  that we can get the errors it's reporting fixed right away"). After the app's first loads, every hour while it's
//  open, when it's put away and after Copy report, the report this browser would copy - with the checks only a browser
//  can make - is written to XTRAPP data/frontend_report.json with the GitHub token this device already holds for XTRAPP
//  (no token here: nothing is sent, and the Checks tab says so). Only when it changed (its checks, or the wrap behind
//  it), at most every 15 minutes (and once in 6 hours to show it's alive). The scheduled triage run reads it with the
//  wrap, Review and the bot's ledger audit and files what it found and fixed in TRAPP2-FIRM reports/.
//  z317 - YEARLY: the calendar year to date against the S&P 500, last year's final results under it (wrapyear.js draws it).
//  z398 - THE CHECKS ARE THE OWNER'S (owner 12-30: "This is the admin seeing this ... for a regular user again we wont see these things").
//  Checks, the badge, Copy report, Share, what a browser reads and the notes that point to them show on the owner's devices only
//  (isOwnerDevice, app.js); a visitor's drawer holds the markets, the read and the books, and makes none of the reads behind the checks.
//  On the owner's device Copy report names every company in full with what it is missing (fixlist.js report()), and Checks opens that page.
//  The button's badge counts errors + stale inputs (red when there is an error). Public files only; stores one
//  preference (the last tab) and when the report was last sent in localStorage.
// ============================================================
(function () {
  'use strict';
  if (typeof window === 'undefined' || window.__valuatioWrap) return;
  window.__valuatioWrap = true;

  const VER = 'z398';
  const RAW = () => (typeof GH_RAW !== 'undefined' ? GH_RAW : 'https://raw.githubusercontent.com/TheMostLocal');
  const TAB_KEY = 'valuatio.wrap.tab';
  const TABS = [['daily', 'Daily'], ['weekly', 'Weekly'], ['monthly', 'Monthly'], ['yearly', 'Yearly'], ['checks', 'Checks']];
  const SEV = {
    error: { icon: '✖', label: 'ERROR', color: 'var(--red)' },
    stale: { icon: '◷', label: 'STALE', color: 'var(--amber)' },
    divergence: { icon: '◆', label: 'DIVERGENCE', color: 'var(--data-amber)' },
    watch: { icon: '•', label: 'WATCH', color: 'var(--ink-dim)' },
    ok: { icon: '✓', label: 'OK', color: 'var(--pos)' }
  };
  const ORDER = { error: 0, stale: 1, divergence: 2, watch: 3, ok: 4 };
  const QN = { 1: 'Goldilocks', 2: 'Reflation', 3: 'Stagflation', 4: 'Deflation' };
  const GROUPS = [['index', 'Indices'], ['vol', 'Volatility'], ['rates', 'Rates'], ['credit', 'Credit'], ['fx', 'Dollar'],
    ['commodity', 'Commodities'], ['crypto', 'Crypto']];

  const owner = () => { try { return typeof isOwnerDevice === 'function' && isOwnerDevice() === true; } catch (e) { return false; } };   // z398
  const st = { wrap: null, wrapAt: 0, wrapErr: '', probe: null, tab: 'daily', busy: false, sent: null };

  // ---------------------------------------------------------------- helpers ----
  const $ = id => document.getElementById(id);
  const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const num = v => (typeof v === 'number' && isFinite(v) ? v : null);
  const sign = v => (v > 0 ? '+' : v < 0 ? '−' : '');
  const pct = (v, nd = 2) => (num(v) == null ? 'n/a' : sign(v) + Math.abs(v).toFixed(nd) + '%');
  const col = v => (num(v) == null ? 'var(--ink-faint)' : v < 0 ? 'var(--neg)' : v > 0 ? 'var(--pos)' : 'var(--ink-dim)');
  const usd = v => (num(v) == null ? 'n/a' : sign(v) + '$' + Math.abs(v).toLocaleString('en-US', { maximumFractionDigits: 0 }));
  const fmtET = iso => {
    const t = Date.parse(iso);
    if (!isFinite(t)) return '—';
    return new Date(t).toLocaleString('en-US', { timeZone: 'America/New_York', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' }) + ' ET';
  };
  const ago = iso => {
    const m = Math.round((Date.now() - Date.parse(iso)) / 60000);
    if (!isFinite(m)) return '';
    return m < 1 ? 'just now' : m < 60 ? `${m} min ago` : m < 2880 ? `${Math.round(m / 60)} h ago` : `${Math.round(m / 1440)} d ago`;
  };
  const dshort = iso => { const p = String(iso || '').slice(0, 10).split('-'); if (p.length < 3) return String(iso || ''); const d = new Date(Date.UTC(+p[0], +p[1] - 1, +p[2], 12)); return d.toLocaleDateString('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' }); };
  const etNow = () => {
    const p = new Intl.DateTimeFormat('en-US', { timeZone: 'America/New_York', weekday: 'short', hour: 'numeric', minute: 'numeric', hour12: false }).formatToParts(new Date());
    const g = k => (p.find(x => x.type === k) || {}).value;
    const wd = { Sun: 0, Mon: 1, Tue: 2, Wed: 3, Thu: 4, Fri: 5, Sat: 6 }[g('weekday')];
    const mins = (+g('hour') % 24) * 60 + (+g('minute'));
    return { wd, mins, open: wd >= 1 && wd <= 5 && mins >= 570 && mins < 960, weekend: wd === 0 || wd === 6 };
  };
  const tabSaved = () => { try { return localStorage.getItem(TAB_KEY) || ''; } catch (e) { return ''; } };
  const tabSave = t => { try { localStorage.setItem(TAB_KEY, t); } catch (e) {} };

  async function getJSON(url, opts) {
    try { const r = await fetch(url, Object.assign({ cache: 'no-cache' }, opts || {})); return r.ok ? await r.json() : null; } catch (e) { return null; }
  }

  // ---------------------------------------------------------------- data ----
  async function loadWrap(force) {
    if (!force && st.wrap && Date.now() - st.wrapAt < 300000) return st.wrap;
    const w = await getJSON(`${RAW()}/TRAPP2-ANALYTICS/main/data/wrap/latest.json?_=${Math.floor(Date.now() / (force ? 1000 : 300000))}`);
    if (w && w._schema) { st.wrap = typeof sectorWords === 'function' ? sectorWords(w) : w; st.wrapAt = Date.now(); st.wrapErr = ''; } else if (!st.wrap) st.wrapErr = 'no wrap file yet (TRAPP2-ANALYTICS data/wrap/latest.json)';
    badge();
    return st.wrap;
  }

  async function sbLive() {        // the row the QUANT tab reads (quantdesk.js sb): the live engine's own regime gate
    try {
      const an = typeof getAnalyticsSupabaseUrl === 'function' && getAnalyticsSupabaseUrl();
      const u = (an || (typeof getSupabaseUrl === 'function' ? getSupabaseUrl() : '') || '').replace(/\/+$/, '').replace(/\/rest\/v1$/, '');
      const a = an ? (typeof getAnalyticsSupabaseAnon === 'function' ? getAnalyticsSupabaseAnon() : '') : (typeof getSupabaseAnon === 'function' ? getSupabaseAnon() : '');
      if (!u || !a) return { err: 'no Supabase settings in this browser' };
      // z345 (⏰ 168 (a)): the key on apikey; Bearer only when it is a legacy JWT (a new sb_publishable_ key is not)
      const r = await fetch(u + '/rest/v1/quant_state?id=eq.live&select=doc,updated_at', { headers: (k => (/^eyJ[\w-]*\.[\w-]+\.[\w-]+$/.test(String(k || '')) ? { apikey: k, Authorization: 'Bearer ' + k } : { apikey: k }))(a), cache: 'no-store' });
      if (!r.ok) return { err: 'HTTP ' + r.status };
      const j = await r.json();
      const row = j && j[0];
      return row ? { regime: (row.doc || {}).regime || null, at: row.updated_at } : { err: 'no live row' };
    } catch (e) { return { err: 'offline' }; }
  }

  function storageBytes() {
    try { let n = 0; for (let i = 0; i < localStorage.length; i++) { const k = localStorage.key(i); n += (k.length + (localStorage.getItem(k) || '').length) * 2; } return n; } catch (e) { return null; }
  }
  function versions() {
    const v = {};
    document.querySelectorAll('script[src]').forEach(s => {
      const m = /([\w.-]+)\.js\?v=\d*(z\d+)/.exec(s.getAttribute('src') || '');
      if (m) v[m[1]] = m[2];
    });
    return v;
  }
  function mirrorInfo() {
    const m = window.__t21Mirror;
    let off = false;
    try { off = localStorage.getItem('valuatio.t21mirror') === 'off'; } catch (e) {}
    return m ? { on: !off, stats: Object.assign({}, m.stats) } : null;
  }

  async function probe() {
    if (!owner()) return st.probe = null;
    const b10 = Math.floor(Date.now() / 600000), b1 = Math.floor(Date.now() / 60000);
    const [quad, cert, trends, health, live, runner] = await Promise.all([
      getJSON(`${RAW()}/TRAPP2-1/main/data/macro/quad.json?_=${b10}`),
      getJSON(`${RAW()}/TRAPP2-1/main/data/regime_certainty.json?_=${b10}`),
      getJSON(`${RAW()}/TRAPP2-ANALYTICS/main/data/trends/latest.json?_=${b1}`),
      getJSON(`${RAW()}/TRAPP2-ANALYTICS/main/data/health.json?_=${b1}`),
      sbLive(),
      window.__t21Mirror && window.__t21Mirror.status ? window.__t21Mirror.status().catch(() => null) : Promise.resolve(null)
    ]);
    st.probe = { quad, cert, trends, health, live, runner, at: new Date().toISOString(), mirror: mirrorInfo(), storage: storageBytes(), versions: versions() };
    return st.probe;
  }

  // ------------------------------------------------- what this browser reads ----
  function quadLine(q) {
    if (!q) return 'macro quad: n/a (quad.json unreadable)';
    const o = q.official || q.officialLatest || {}, n = q.nowcast || {}, ag = q.agree || {};
    return `macro quad: Q${o.quad} ${QN[o.quad] || '?'} official GDP/CPI · ${o.asOf} · Q${n.quad} ${QN[n.quad] || '?'} market nowcast · ${n.asOf}`
      + (ag.sameQuad === false && ag.note ? ` ⚠ ${ag.note}` : '');
  }
  function runnerTime(r) {
    if (!r || typeof r !== 'object') return null;
    for (const k of ['updatedAt', 'updated_at', 'generatedAt', 'at', 'time', 'asOf', 'lastRun', 'last']) if (typeof r[k] === 'string' && isFinite(Date.parse(r[k]))) return r[k];
    return null;
  }
  function browserLines(p) {
    if (!p) return [];
    const out = [quadLine(p.quad)];
    const c = p.cert;
    out.push(c ? `regime certainty: ${num(c.certainty) != null ? Math.round(c.certainty * 100) + '%' : 'n/a'} (needs ${Math.round((c.threshold || 0.65) * 100)}%) · dialed in ${c.dialedIn ? 'YES' : 'NO'} · ${c.mode || ''} · ${c.asOf || ''}` : 'regime certainty: n/a (regime_certainty.json unreadable)');
    const lv = p.live || {};
    out.push(lv.regime ? `regime gate (QUANT live engine, ${fmtET(lv.at)}): ${lv.regime.ok ? 'OPEN' : 'SHUT'} - ${lv.regime.why || ''}` : `regime gate (QUANT live engine): n/a - ${lv.err || 'no regime in the live row'}`);
    const t = p.trends;
    if (t) {
      const g = (t.indices || {})['^GSPC'] || {}, rd = t.read || {};
      out.push(`today's trends ${t.date} (${t.state}): S&P 500 ${pct(num(g.chg))} · read ${rd.label || rd.state || 'n/a'} (${rd.on}/${rd.of}) · built ${fmtET(t.asOf)}`);
    } else out.push("today's trends: n/a (latest.json unreadable)");
    const h = p.health;
    if (h) { const s = h.summary || {}; out.push(`data health: ${s.ok || 0} ok · ${s.stale || 0} stale · ${s.missing || 0} missing · ${s.notDue || 0} not due · ${fmtET(h.asOf)}`); }
    const m = p.mirror;
    out.push(m ? `TRAPP2-1 mirror: ${m.on ? 'on' : 'OFF in this browser'} · this visit ${m.stats.mirror || 0} from the mirror, ${m.stats.github || 0} from GitHub, ${m.stats.missing || 0} missing`
      + (runnerTime(p.runner) ? ` · local runner status ${fmtET(runnerTime(p.runner))}` : p.runner ? '' : ' · runner status unreadable') : 'TRAPP2-1 mirror: mirror.js not loaded');
    return out;
  }

  function clientChecks(w, p) {
    const out = [];
    const add = (id, sev, area, title, detail) => out.push({ id, sev, area, title, detail: detail || '', client: true });
    const now = etNow();
    if (!w) add('app.wrap', 'error', 'App', 'No market wrap file yet', 'TRAPP2-ANALYTICS data/wrap/latest.json is written after each Today\'s Trends run once z216 is committed.');
    else {
      const age = (Date.now() - Date.parse(w.generatedAt)) / 60000;
      const lim = now.open ? 90 : now.weekend ? 80 * 60 : 20 * 60;
      if (age > lim) add('app.wrap', 'stale', 'App', `The wrap was built ${ago(w.generatedAt)} (${fmtET(w.generatedAt)})`, 'It rebuilds after every Today\'s Trends run: every 30 min 0945-1645 ET and 1845 ET on trading days.');
    }
    if (!p) return out;
    const wm = (w && w.macro) || {};
    // the quad: this browser vs the pipeline
    if (!p.quad) add('app.quad', 'error', 'App', 'This browser can\'t read quad.json (TRAPP2-1 - the mirror, then GitHub)', 'The QUANT tab and the regime badge read the same file.');
    else if (w && wm.official && wm.nowcast) {
      const bo = p.quad.official || p.quad.officialLatest || {}, bn = p.quad.nowcast || {};
      const so = wm.official, sn = wm.nowcast;
      if (bo.quad !== so.quad || bo.asOf !== so.asOf || bn.quad !== sn.quad || bn.asOf !== sn.asOf) {
        const newer = String(bn.asOf || '') > String(sn.asOf || '') || String(bo.asOf || '') > String(so.asOf || '');
        add('app.quad', newer ? 'watch' : 'error', 'App',
          `This browser reads official Q${bo.quad} (${bo.asOf}) / nowcast Q${bn.quad} (${bn.asOf}); the wrap read Q${so.quad} (${so.asOf}) / Q${sn.quad} (${sn.asOf})`,
          newer ? 'The quad changed after the wrap was built; the next build reads it.' : 'This browser holds an OLDER quad.json than the pipeline read - a cached copy. Reload the page; if it stays, the mirror is serving an old file.');
      } else add('app.quad', 'ok', 'App', `This browser and the wrap read the same quad.json (official ${bo.asOf}, nowcast ${bn.asOf})`);
    }
    const wc = wm.certainty;
    if (!p.cert) add('app.cert', 'error', 'App', 'This browser can\'t read regime_certainty.json (TRAPP2-1)');
    else if (wc) {
      if (p.cert.asOf !== wc.asOf || p.cert.certainty !== wc.value) {
        const newer = String(p.cert.asOf || '') > String(wc.asOf || '');
        add('app.cert', newer ? 'watch' : 'error', 'App', `This browser reads certainty ${Math.round((p.cert.certainty || 0) * 100)}% (${p.cert.asOf}); the wrap read ${Math.round((wc.value || 0) * 100)}% (${wc.asOf})`,
          newer ? 'Certainty rescored after the wrap was built.' : 'This browser holds an older regime_certainty.json - a cached copy.');
      } else add('app.cert', 'ok', 'App', `This browser and the wrap read the same regime certainty (${Math.round((wc.value || 0) * 100)}%, ${wc.asOf})`);
    }
    // QUANT's live engine vs its own rule on the current files
    const lv = p.live || {}, g = wm.gate;
    if (lv.err) add('app.gate', 'watch', 'Quant', `QUANT's live state: ${lv.err}`, 'The QUANT tab reads the same row (quant_state, id = live).');
    else if (lv.regime && g) {
      if (!!lv.regime.ok !== !!g.ok) add('app.gate', 'error', 'Quant', `QUANT's live engine says the regime gate is ${lv.regime.ok ? 'OPEN' : 'SHUT'}; its own rule on the current files says ${g.ok ? 'OPEN' : 'SHUT'}`, `live (${fmtET(lv.at)}): ${lv.regime.why || ''} · rule: ${g.why}`);
      else add('app.gate', 'ok', 'Quant', `QUANT's live gate matches its rule: ${lv.regime.ok ? 'OPEN' : 'SHUT'}`, lv.regime.why || '');
      if (now.open && now.mins >= 600 && lv.at && Date.now() - Date.parse(lv.at) > 45 * 60000) add('app.gate_age', 'stale', 'Quant', `QUANT's live state was written ${ago(lv.at)}`, 'The engine writes it every minute or so while it trades.');
    }
    // Today's Trends: this browser vs the pipeline
    const ti = ((w && w.inputs) || []).find(x => x.path === 'data/trends/latest.json');
    if (p.trends && ti && ti.asOf && p.trends.asOf && p.trends.asOf < ti.asOf)
      add('app.trends', 'error', 'App', `This browser reads Today's Trends built ${fmtET(p.trends.asOf)}; the wrap read ${fmtET(ti.asOf)}`, 'A cached copy - reload the page.');
    // the mirror
    const m = p.mirror;
    if (!m) add('app.mirror', 'watch', 'App', 'mirror.js is not loaded - TRAPP2-1 reads go to GitHub (TRAPP2-1 is disabled there since 11-24)');
    else if (!m.on) add('app.mirror', 'watch', 'App', 'The TRAPP2-1 mirror is switched OFF in this browser (localStorage valuatio.t21mirror)');
    else if (m.stats.missing) {
      const mp = (m.stats.missingPaths || []).map(x => String(x).replace(/^data\//, ''));     // z229: which ones
      const k = mp.length || m.stats.missing;                       // z398: each file once, so the number is the list's
      add('app.mirror', 'watch', 'App', `${k} TRAPP2-1 file${k === 1 ? ' was' : 's were'} on neither the mirror nor GitHub this visit`
        + (mp.length ? `: ${mp.join(', ')}` : ''),
        'The local runner publishes these to the mirror; a file it never publishes (or a path the app asks for that no longer exists) misses every visit.');
    }
    // z251: which FX rates this browser converts foreign listings with - TRAPP2-1's rates.json (every 15 min while the
    // local runner runs) or the ECB's official fixing (TRAPP2-ANALYTICS data/fx/official.json), whichever is newer
    try {
      const lc = (typeof window.loadFxRatesCache === 'function') ? window.loadFxRatesCache() : null;
      const of = (typeof window.loadFxOfficial === 'function') ? window.loadFxOfficial() : null;
      const la = lc && lc.updatedAt ? Date.parse(lc.updatedAt) : NaN;
      const fd = of && of.latestDate;
      const wk = !now.weekend;
      if (!lc && !of) add('app.fx', 'error', 'App', 'No FX rates loaded - foreign listings convert with the hard-coded June-2026 table',
        'TRAPP2-1 data/fx/rates.json (the mirror, then GitHub) and TRAPP2-ANALYTICS data/fx/official.json both failed.');
      else if (wk && (!isFinite(la) || Date.now() - la > 6 * 3600e3)) add('app.fx', 'watch', 'App',
        (isFinite(la) ? `TRAPP2-1's FX rates were written ${ago(lc.updatedAt)}` : 'No TRAPP2-1 FX rates')
        + (fd ? ` - currencies convert at the ECB's ${fd} fixing where it is newer` : ' and no official rates loaded'),
        'The local runner writes rates.json every 15 minutes while it runs; the ECB fixes once a day (14:15 CET).');
      else add('app.fx', 'ok', 'App', `FX rates: TRAPP2-1 ${isFinite(la) ? fmtET(lc.updatedAt) : 'not loaded'}${fd ? ` · ECB fixing ${fd}` : ''}`);
    } catch {}
    const rt = runnerTime(p.runner);
    if (m && m.on && rt && now.open && Date.now() - Date.parse(rt) > 45 * 60000) add('app.runner', 'stale', 'App', `The local runner's status was written ${ago(rt)}`, 'In the session it publishes every few minutes - check the Chromebook (valuatio status).');
    if (num(p.storage) != null && p.storage > 4.5e6) add('app.storage', 'watch', 'App', `Browser storage ${(p.storage / 1e6).toFixed(2)} MB of the 5 MB budget`);
    return out;
  }

  function allChecks() {
    if (!owner()) return [];
    const w = st.wrap;
    const list = ((w && w.checks) || []).concat(clientChecks(w, st.probe));
    return list.sort((a, b) => (ORDER[a.sev] ?? 9) - (ORDER[b.sev] ?? 9));
  }
  const counts = list => list.reduce((o, c) => { o[c.sev] = (o[c.sev] || 0) + 1; return o; }, {});
  // z220: what still needs a person - a check decided in Review (c.reviewed) is shown, not counted
  const openCounts = list => counts(list.filter(c => !c.reviewed));
  const reviewedLabel = c => c.reviewed ? `reviewed ${fmtET(c.reviewed)}` : '';
  function goFix() {                            // z398: the page that lists everything, one row each
    close();
    if (window.FixList) window.FixList.open(); else goReview();
  }
  function goReview() {
    close();
    try { if (typeof switchTab === 'function') switchTab('review'); } catch (e) {}
    try { if (window.DataReview) window.DataReview.sync(true); } catch (e) {}
  }

  // ---------------------------------------------------------------- the report ----
  function report(brief) {                      // brief: without the page's list of every company (z398) - what goes to XTRAPP, where the run reads the audit itself
    if (!owner()) return '';
    const w = st.wrap, p = st.probe, L = [];
    const now = new Date();
    L.push(`VALUATIO · FRONTEND REPORT · ${now.toLocaleString('en-US', { timeZone: 'America/New_York', weekday: 'short', month: 'short', day: 'numeric', year: 'numeric', hour: 'numeric', minute: '2-digit' })} ET`);
    const v = (p && p.versions) || versions();
    L.push(`app ${v.app || '?'} · wrap.js ${VER} · wrap ${w ? `${w.build} built ${fmtET(w.generatedAt)} (${ago(w.generatedAt)}) · session ${w.session.label} (${w.session.state})` : 'n/a - ' + (st.wrapErr || 'not loaded')}`
      + (p && num(p.storage) != null ? ` · storage ${(p.storage / 1e6).toFixed(2)} MB of 5 MB` : ''));
    const mods = Object.entries(v).filter(([k]) => k !== 'app').map(([k, x]) => `${k} ${x}`).join(', ');
    if (mods) L.push('modules: ' + mods);
    const list = allChecks(), n = counts(list);
    L.push('', `CHECKS - ${['error', 'stale', 'divergence', 'watch', 'ok'].map(k => `${n[k] || 0} ${k}`).join(' · ')}`);
    if (w && w.review) L.push(`REVIEW - ${openCards(w)} cards open in Review (data/review/open.json${w.review.rest ? ' + rest.json' : ''}) · ${w.review.reviewed} reviewed`);
    list.forEach(c => {
      const s = SEV[c.sev] || SEV.watch;
      const rv = c.reviewed ? ` [${reviewedLabel(c)}]` : c.review ? ' [in Review]' : '';
      L.push(`${s.icon} ${s.label} [${c.area}${c.client ? ' · this browser' : ''}] ${c.title}${rv}`);
      if (c.sev !== 'ok') {
        if (c.detail) L.push('   ' + c.detail);
        if (c.fix) L.push('   Fix: ' + c.fix);
      }
    });
    if (!brief && window.FixList) { try { const all = window.FixList.report(); if (all) L.push('', all); } catch (e) { console.warn('[wrap] the list of fixes:', e.message); } }
    if (p) { L.push('', 'WHAT THIS BROWSER READS (' + fmtET(p.at) + ')'); browserLines(p).forEach(x => L.push(x)); }
    if (w) {
      L.push('', 'WHAT THE PIPELINE READ (wrap ' + fmtET(w.generatedAt) + ')');
      (w.snapshot || []).forEach(x => L.push(x));
      const P = w.periods || {};
      [['daily', 'DAILY'], ['weekly', 'WEEKLY'], ['monthly', 'MONTHLY']].forEach(([k, t]) => {
        const x = P[k];
        if (!x) return;
        L.push('', `${t} - ${x.label} (${x.from} -> ${x.through}, ${x.sessions} session${x.sessions === 1 ? '' : 's'})`, x.headline);
        (x.bullets || []).forEach(b => L.push('- ' + b));
        if (k === 'daily') ctxFacts(w).forEach(f => L.push('- in context: ' + f.text));
      });
      [['prevWeek', 'LAST WEEK'], ['prevMonth', 'LAST MONTH']].forEach(([k, t]) => { const x = P[k]; if (x) L.push('', `${t} - ${x.headline}`); });
      if (window.WrapYear) window.WrapYear.lines(w).forEach(x => L.push(x));   // z317
      L.push('', 'INPUTS (as the wrap read them)');
      (w.inputs || []).forEach(i => L.push(`${i.ok ? '' : 'MISSING '}${i.name} · ${i.repo} ${i.path} · ${i.asOf ? fmtET(i.asOf) + ' (' + ago(i.asOf) + ')' : 'n/a'}`));
      if ((w.missingHistory || []).length) L.push('no history: ' + w.missingHistory.join(', '));
    }
    return L.join('\n');
  }

  async function copyReport(btn) {
    const txt = report();
    let ok = false;
    try { if (navigator.clipboard && window.isSecureContext) { await navigator.clipboard.writeText(txt); ok = true; } } catch (e) {}
    if (!ok) {
      const ta = document.createElement('textarea');
      ta.value = txt; ta.setAttribute('readonly', ''); ta.style.position = 'fixed'; ta.style.top = '-1000px';
      document.body.appendChild(ta); ta.select();
      try { ok = document.execCommand('copy'); } catch (e) {}
      document.body.removeChild(ta);
    }
    if (btn) { const t = btn.textContent; btn.textContent = ok ? 'Copied ✓' : 'Copy failed - use the preview'; setTimeout(() => { btn.textContent = t; }, 2200); }
    sendReport('copy').then(() => { if (isOpen()) render(); });          // z236: what you copied goes back to the system too
    if (!ok) { st.tab = 'checks'; render(); const d = $('wrap-report-pre'); if (d) d.open = true; }
  }
  async function shareReport() {
    try { await navigator.share({ title: 'Valuatio frontend report', text: report() }); } catch (e) {}
  }

  // ---------------------------------------------------------------- z236: the report back to the system ----
  const SENT_KEY = 'valuatio.wrap.reportSent';
  const SEND_MIN_MS = 15 * 60000, SEND_ALIVE_MS = 6 * 3600000;
  const tokenHere = () => { try { return localStorage.getItem(typeof GH_TOKEN_KEY !== 'undefined' ? GH_TOKEN_KEY : 'valuatio.github.token') || ''; } catch (e) { return ''; } };
  const sentLast = () => { try { return JSON.parse(localStorage.getItem(SENT_KEY) || '{}') || {}; } catch (e) { return {}; } };
  function reportDoc() {
    const w = st.wrap, p = st.probe, list = allChecks(), mi = p && p.mirror && p.mirror.stats;
    return { _schema: 'valuatio.frontend-report/1', at: new Date().toISOString(), wrapJs: VER,
             app: ((p && p.versions) || versions()).app || null,
             wrap: w ? { build: w.build, generatedAt: w.generatedAt, session: (w.session || {}).label || null } : null,
             counts: counts(list), open: openCounts(list),
             checks: list.map(c => ({ id: c.id, sev: c.sev, area: c.area, client: !!c.client, title: c.title, detail: c.detail || '',
                                      fix: c.fix || '', review: c.review || null, reviewed: c.reviewed || null })),
             mirror: mi ? { on: !!p.mirror.on, mirror: mi.mirror, github: mi.github, missing: mi.missing, missingPaths: (mi.missingPaths || []).slice(0, 60) } : null,
             text: report(true) };
  }
  const sigOf = d => JSON.stringify([d.wrap && d.wrap.generatedAt, d.checks.map(c => [c.id, c.sev, c.title])]);
  async function sendReport(reason) {
    if (!owner()) return false;
    const tok = tokenHere(), api = typeof GH_API_REPOS !== 'undefined' ? GH_API_REPOS : '';
    if (!tok || !api) { st.sent = { ok: false, why: 'no GitHub token for XTRAPP on this device - Settings → GitHub token sends it' }; return false; }
    if (!st.wrap) return false;
    const last = sentLast(), now = Date.now();
    if (reason !== 'copy' && last.at && now - last.at < SEND_MIN_MS) return false;
    const d = reportDoc(), sig = sigOf(d);
    if (last.sig === sig && last.at && now - last.at < SEND_ALIVE_MS) return false;
    const url = api + '/XTRAPP/contents/data/frontend_report.json';
    const headers = { Authorization: 'Bearer ' + tok, Accept: 'application/vnd.github+json' };
    const body = sha => JSON.stringify({ message: `frontend report ${d.at} (${reason})`, content: btoa(unescape(encodeURIComponent(JSON.stringify(d)))),
                                         ...(sha ? { sha } : {}) });
    try {
      const first = last.sha ? body(last.sha) : '';                 // z398: a browser refuses a keepalive request over 64 KB, and the lists are whole now
      let r = first ? await fetch(url, { method: 'PUT', headers, body: first, keepalive: reason === 'hidden' && first.length < 60000 }) : null;
      if (!r || r.status === 409 || r.status === 422) {          // no sha yet, or another device wrote it since: read it, then write
        const cur = await fetch(url, { headers, cache: 'no-store' });
        const sha = cur.ok ? (await cur.json()).sha : undefined;
        if (!cur.ok && cur.status !== 404) throw new Error('HTTP ' + cur.status);
        r = await fetch(url, { method: 'PUT', headers, body: body(sha) });
      }
      if (!r.ok) throw new Error('HTTP ' + r.status + (r.status === 401 || r.status === 403 ? ' - the token cannot write XTRAPP' : ''));
      const j = await r.json().catch(() => ({}));
      localStorage.setItem(SENT_KEY, JSON.stringify({ at: now, sig, sha: (j.content || {}).sha || null }));
      st.sent = { ok: true, at: d.at };
      return true;
    } catch (e) {
      st.sent = { ok: false, at: new Date().toISOString(), why: String((e && e.message) || e) };
      return false;
    }
  }
  async function autoSend(reason) {
    if (!owner()) return;
    if (document.hidden && reason !== 'hidden') return;
    try { if (reason !== 'hidden') { await loadWrap(false); if (!st.probe || Date.now() - Date.parse(st.probe.at) > 1800000) await probe(); } } catch (e) {}
    await sendReport(reason);
    if (isOpen()) render();
  }
  const sentLine = () => {
    const l = sentLast();
    if (st.sent && st.sent.ok === false) return `Report not sent to the system: ${st.sent.why}`;
    return l.at ? `Report sent to the system ${fmtET(new Date(l.at).toISOString())} (XTRAPP data/frontend_report.json - the scheduled triage reads it)`
      : (tokenHere() ? 'Report not sent yet this visit' : 'Report not sent: no GitHub token for XTRAPP on this device');
  };

  // ---------------------------------------------------------------- render ----
  function fmtLast(r) {
    const v = num(r.last);
    if (v == null) return '—';
    if (r.sym === '^TNX') return v.toFixed(2) + '%';
    if (r.sym === 'BTC-USD') return '$' + v.toLocaleString('en-US', { maximumFractionDigits: 0 });
    return v.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  }
  function fmtChg(r) {
    if (num(r.chg) == null) return `<span style="color:var(--ink-faint)" title="${esc(r.missing || '')}">n/a</span>`;
    if (r.sym === '^TNX' && num(r.chgBp) != null) return `<span style="color:${col(r.chgBp)}">${sign(r.chgBp)}${Math.abs(r.chgBp).toFixed(0)} bp</span>`;
    if (r.sym === '^VIX' && num(r.points) != null) return `<span style="color:${col(-r.points)}">${sign(r.points)}${Math.abs(r.points).toFixed(2)} pts</span>`;
    return `<span style="color:${col(r.chg)}">${pct(r.chg)}</span>`;
  }
  function marketsGrid(rows) {
    let h = '<div class="wrap-grid">';
    GROUPS.forEach(([g, label]) => {
      const rs = rows.filter(r => r.group === g);
      if (!rs.length) return;
      h += `<div class="g">${label}</div>`;
      rs.forEach(r => { h += `<div class="n" title="${esc(r.sym)}">${esc(r.name)}</div><div class="v">${fmtLast(r)}</div><div class="c">${fmtChg(r)}</div>`; });
    });
    return h + '</div>';
  }
  function sectorsGrid(rows) {
    const s = rows.filter(r => r.group === 'sector');
    if (!s.length) return '';
    const have = s.filter(r => num(r.chg) != null).sort((a, b) => b.chg - a.chg), miss = s.filter(r => num(r.chg) == null);
    const max = Math.max(0.01, ...have.map(r => Math.abs(r.chg)));
    let h = '<div class="wrap-grid wrap-grid-bars">';
    have.concat(miss).forEach(r => {
      const w = num(r.chg) == null ? 0 : Math.round(Math.abs(r.chg) / max * 100);
      h += `<div class="n">${esc(r.name)} <span class="wrap-faint">${esc(r.sym)}</span></div><div class="b"><span style="width:${w}%;background:${col(r.chg)}"></span></div><div class="c">${fmtChg(r)}</div>`;
    });
    return h + '</div>' + (miss.length ? `<div class="wrap-note">n/a: ${miss.map(r => esc(r.sym)).join(', ')}${owner() ? ' - see Checks' : ''}</div>` : '');
  }
  function booksBlock(p) {
    const b = p.bot || {}, q = p.quant;
    const tile = (k, v, s) => `<div class="wrap-tile"><div class="k">${k}</div><div class="v">${v}</div><div class="s">${s || ''}</div></div>`;
    let h = '<div class="wrap-tiles">';
    h += tile('BOT P&L', num(b.pnl) != null ? `<span style="color:${col(b.pnl)}">${usd(b.pnl)}</span>` : 'n/a',
      num(b.ret) != null ? `${pct(b.ret)}${num(b.vsSpx) != null ? ` · ${sign(b.vsSpx)}${Math.abs(b.vsSpx).toFixed(2)} pts vs S&P` : ''}` : (b.src ? '' : 'no equity points'));
    h += tile('BOT TRADES', `${b.opened || 0} in · ${b.closed || 0} out`, b.closed ? `${b.wins || 0} won · realized ${usd(b.realized)}` : '');
    if (q) h += tile('QUANT BOOK', q.trades ? `<span style="color:${col(q.pnl)}">${usd(q.pnl)}</span>` : 'no trades', q.trades ? `${q.trades} trades` : '');
    h += '</div>';
    const bw = [];
    if (b.best && num(b.best.pnl) != null && b.best.pnl > 0) bw.push(`best ${esc(b.best.ticker)} ${usd(b.best.pnl)}${b.best.why ? ` (${esc(b.best.why)})` : ''}`);
    if (b.worst && num(b.worst.pnl) != null && b.worst.pnl < 0) bw.push(`worst ${esc(b.worst.ticker)} ${usd(b.worst.pnl)}${b.worst.why ? ` (${esc(b.worst.why)})` : ''}`);
    if (bw.length) h += `<div class="wrap-note">closed: ${bw.join(' · ')}</div>`;
    return h;
  }
  function prevBlock(x, title) {
    if (!x) return '';
    const r = {};
    (x.markets || []).forEach(m => { r[m.sym] = m; });
    const sec = (x.markets || []).filter(m => m.group === 'sector' && num(m.chg) != null).sort((a, b) => b.chg - a.chg);
    const b = x.bot || {};
    return `<div class="wrap-sec"><div class="modal-label">${esc(title)} · ${esc(x.label)}</div>`
      + `<div class="wrap-small">${esc(x.headline)}</div>`
      + `<div class="wrap-small" style="margin-top:6px">`
      + (sec.length ? `best ${esc(sec[0].name)} <span style="color:${col(sec[0].chg)}">${pct(sec[0].chg)}</span> · worst ${esc(sec[sec.length - 1].name)} <span style="color:${col(sec[sec.length - 1].chg)}">${pct(sec[sec.length - 1].chg)}</span> · ` : '')
      + `bot ${num(b.pnl) != null ? `<span style="color:${col(b.pnl)}">${usd(b.pnl)}</span> (${pct(b.ret)})` : 'n/a'}`
      + `${num(b.vsSpx) != null ? ` · ${sign(b.vsSpx)}${Math.abs(b.vsSpx).toFixed(2)} pts vs S&P` : ''}</div></div>`;
  }
  function ctxFacts(w) {           // z223
    const c = (w && w.context) || {};
    return (c.facts || []).filter(f => f && f.text);
  }
  function contextBlock(w) {
    const fs = ctxFacts(w);
    if (!fs.length) return '';
    return `<div class="wrap-sec"><div class="modal-label">In context</div><ul class="wrap-list">${fs.map(f => `<li title="${esc(f.basis || '')}">${esc(f.text)}</li>`).join('')}</ul></div>`;
  }
  function periodView(k) {
    const w = st.wrap;
    if (!w) return emptyView();
    if (k === 'yearly') return window.WrapYear ? window.WrapYear.view(w) : '<div class="wrap-sec wrap-small">The yearly page did not load: reload the page.</div>';   // z317
    const p = (w.periods || {})[k];
    if (!p) return '<div class="wrap-sec wrap-small">No ' + k + ' wrap in the file.</div>';
    const meta = `${dshort(p.from)} close → ${dshort(p.through)} · ${p.sessions} session${p.sessions === 1 ? '' : 's'} · ${p.final ? 'final' : 'provisional'}${p.complete ? '' : (k === 'daily' ? '' : ' · to date')}`;
    let h = `<div class="wrap-sec"><div class="wrap-period"><span>${esc(p.label)}</span><span class="wrap-faint">${esc(meta)}</span></div>`
      + `<div class="wrap-headline">${esc(p.headline)}</div></div>`;
    if (k === 'daily') h += contextBlock(w);
    h += `<div class="wrap-sec"><div class="modal-label">Markets</div>${marketsGrid(p.markets || [])}</div>`;
    const sg = sectorsGrid(p.markets || []);
    if (sg) h += `<div class="wrap-sec"><div class="modal-label">Sectors</div>${sg}</div>`;
    h += `<div class="wrap-sec"><div class="modal-label">The read</div><ul class="wrap-list">${(p.bullets || []).map(b => `<li>${esc(b)}</li>`).join('')}</ul></div>`;
    if ((p.notable || []).length) h += `<div class="wrap-sec"><div class="modal-label">Notable · Today's Trends</div><ul class="wrap-list">${p.notable.map(b => `<li>${esc(b)}</li>`).join('')}</ul></div>`;
    h += `<div class="wrap-sec"><div class="modal-label">${owner() ? 'Your books' : 'The paper books'}</div>${booksBlock(p)}</div>`;
    if (k === 'weekly') h += prevBlock((w.periods || {}).prevWeek, 'Last week');
    if (k === 'monthly') h += prevBlock((w.periods || {}).prevMonth, 'Last month');
    return h;
  }
  function checkItem(c) {
    const s = SEV[c.sev] || SEV.watch;
    const rv = c.reviewed ? `<div class="r" style="color:var(--pos)">✓ ${esc(reviewedLabel(c))}</div>`
      : (c.review && c.sev !== 'ok') ? `<div class="r"><button class="btn btn-ghost wrap-review" type="button" data-review="1">In Review →</button>${c.values && c.values.open ? ` <span class="wrap-faint">${c.values.open} card${c.values.open === 1 ? '' : 's'}</span>` : ''}</div>` : '';
    return `<div class="wrap-chk" style="border-left-color:${s.color};${c.reviewed ? 'opacity:.72' : ''}"><div class="t"><span style="color:${s.color};font-weight:700">${s.icon} ${s.label}</span> <span class="wrap-faint">${esc(c.area)}${c.client ? ' · this browser' : ''}</span><br>${esc(c.title)}</div>`
      + (c.detail && c.sev !== 'ok' ? `<div class="d">${esc(c.detail)}</div>` : '')
      + (c.fix ? `<div class="f">Fix: ${esc(c.fix)}</div>` : '') + rv + '</div>';
  }
  function checksView() {
    const w = st.wrap, list = allChecks(), n = counts(list);
    const rvLine = (w && w.review) ? `<div class="wrap-note" style="color:var(--ink-dim)">Review: <strong>${openCards(w).toLocaleString('en-US')}</strong> cards open · ${w.review.reviewed} reviewed · <button class="btn btn-ghost wrap-review" type="button" data-review="1" style="padding:2px 8px;font-size:9.5px">Open Review →</button></div>` : '';
    const fix = window.FixList ? `<div style="margin:0 0 12px"><button class="btn wrap-fix" type="button" data-fix="1" style="font-size:10px">Open the full list, company by company →</button></div>` : '';
    let h = `<div class="wrap-sec">${fix}<div class="wrap-chips">${['error', 'stale', 'divergence', 'watch', 'ok'].map(k => `<span class="wrap-chip" style="border-color:${SEV[k].color};color:${SEV[k].color}">${SEV[k].icon} ${n[k] || 0} ${k}</span>`).join('')}</div>`
      + '<div class="wrap-note">error = fix the data · stale = older than its schedule · divergence = two independent measures disagree (not an error) · watch = worth a look</div>'
      + rvLine + (st.probe ? '' : '<div class="wrap-note">Reading what this browser sees…</div>')
      + `<div class="wrap-note">${esc(sentLine())}</div>` + '</div>';
    const bad = list.filter(c => c.sev !== 'ok'), good = list.filter(c => c.sev === 'ok');
    h += `<div class="wrap-sec">${bad.map(checkItem).join('') || '<div class="wrap-small">Nothing to fix.</div>'}`
      + (good.length ? `<details class="wrap-details"><summary>${good.length} checks agree</summary>${good.map(checkItem).join('')}</details>` : '') + '</div>';
    if (st.probe) h += `<div class="wrap-sec"><div class="modal-label">What this browser reads</div><ul class="wrap-list">${browserLines(st.probe).map(x => `<li>${esc(x)}</li>`).join('')}</ul></div>`;
    if (w) {
      h += `<div class="wrap-sec"><div class="modal-label">What the pipeline read · ${esc(fmtET(w.generatedAt))}</div><ul class="wrap-list">${(w.snapshot || []).map(x => `<li>${esc(x)}</li>`).join('')}</ul></div>`;
      h += `<div class="wrap-sec"><div class="modal-label">Inputs</div><div class="wrap-grid wrap-grid-inputs">${(w.inputs || []).map(i => `<div class="n" title="${esc(i.repo + ' ' + i.path)}">${i.ok ? '' : '<span style="color:var(--red)">MISSING </span>'}${esc(i.name)}</div><div class="v">${i.asOf ? esc(fmtET(i.asOf)) : 'n/a'}</div><div class="c wrap-faint">${i.asOf ? esc(ago(i.asOf)) : ''}</div>`).join('')}</div></div>`;
    }
    h += `<div class="wrap-sec"><details class="wrap-details" id="wrap-report-pre"><summary>Report preview (what Copy report copies)</summary><pre class="wrap-pre">${esc(report())}</pre></details></div>`;
    return h;
  }
  function emptyView() {
    return `<div class="wrap-sec"><div class="wrap-headline">No market wrap yet.</div><div class="wrap-small" style="margin-top:8px">${esc(st.wrapErr || 'Loading…')}</div>`
      + (owner() ? '<div class="wrap-note">The Checks tab still shows what this browser reads, and Copy report still works.</div>' : '') + '</div>';
  }
  function openCards(w) {                       // z398: the cards Review shows here, once it has read them; until then what the run wrote
    const f = window.DataReview && window.DataReview.state && window.DataReview.state.feed;
    return f && typeof loadReviewQueue === 'function' ? loadReviewQueue().filter(q => q && q.type === 'dataCheck').length : w.review.total || w.review.open;
  }
  function mine() {                             // z398: the owner's parts of the drawer, shown or hidden as this device is now
    const on = owner();
    ['wrap-copy', 'wrap-share'].forEach(id => { const e = $(id); if (e) e.style.display = on ? '' : 'none'; });
    document.querySelectorAll('#wrap-tabs [data-tab="checks"]').forEach(b => { b.style.display = on ? '' : 'none'; });
    if (!on && st.tab === 'checks') st.tab = 'daily';
    return on;
  }
  function render() {
    const body = $('wrap-body');
    if (!body) return;
    mine();
    document.querySelectorAll('#wrap-tabs .seg-btn').forEach(b => {
      b.classList.toggle('active', b.dataset.tab === st.tab);
      b.setAttribute('aria-selected', b.dataset.tab === st.tab ? 'true' : 'false');
      if (b.dataset.tab === 'checks') { const n = openCounts(allChecks()); const k = (n.error || 0) + (n.stale || 0); b.textContent = k ? `Checks · ${k}` : 'Checks'; }
    });
    const w = st.wrap, sub = $('wrap-sub');
    if (sub) sub.innerHTML = w ? `<span>Built ${esc(fmtET(w.generatedAt))} · ${esc(ago(w.generatedAt))}</span><span>Session ${esc(w.session.label)} · ${esc(w.session.state)}</span>` : `<span>${esc(st.wrapErr || 'Loading…')}</span>`;
    const keep = body.scrollTop;
    body.innerHTML = st.tab === 'checks' ? checksView() : periodView(st.tab);
    body.querySelectorAll('[data-review]').forEach(b => b.addEventListener('click', goReview));   // z220
    body.querySelectorAll('[data-fix]').forEach(b => b.addEventListener('click', goFix));
    body.scrollTop = st.tab === body.dataset.tab ? keep : 0;
    body.dataset.tab = st.tab;
  }

  const TITLE = 'Market wrap · daily / weekly / monthly / yearly';
  function badge() {
    const b = $('wrap-badge');
    if (!b) return;
    if (!owner()) { b.style.display = 'none'; const x = $('wrap-btn'); if (x) x.title = TITLE; return; }
    const list = ((st.wrap && st.wrap.checks) || []).concat(st.probe ? clientChecks(st.wrap, st.probe) : []);
    const n = openCounts(list), k = (n.error || 0) + (n.stale || 0);
    if (!k) { b.style.display = 'none'; return; }
    b.style.display = '';
    b.textContent = k > 9 ? '9+' : String(k);
    b.style.background = n.error ? 'var(--neg)' : 'var(--amber)';
    b.style.color = n.error ? '#fff' : 'var(--bg)';
    const btn = $('wrap-btn');
    if (btn) btn.title = `${TITLE} · ${n.error || 0} error, ${n.stale || 0} stale, ${n.divergence || 0} divergence`;
  }

  // ---------------------------------------------------------------- open / close ----
  async function open() {
    ['notif-drawer', 'notif-drawer-backdrop', 'home-drawer', 'home-drawer-backdrop'].forEach(id => { const e = $(id); if (e) e.style.display = 'none'; });
    $('wrap-drawer').style.display = '';
    $('wrap-backdrop').style.display = '';
    render();
    const c = $('wrap-drawer').querySelector('.side-drawer-close');
    if (c) c.focus({ preventScroll: true });
    await refresh(false);
  }
  function close() {
    const d = $('wrap-drawer'), b = $('wrap-backdrop');
    if (d) d.style.display = 'none';
    if (b) b.style.display = 'none';
    const btn = $('wrap-btn');
    if (btn) btn.focus({ preventScroll: true });
  }
  const isOpen = () => { const d = $('wrap-drawer'); return !!d && d.style.display !== 'none'; };
  async function refresh(force) {
    if (st.busy) return;
    st.busy = true;
    const r = $('wrap-refresh');
    if (r) r.textContent = '…';
    try { await Promise.all([loadWrap(force), probe()]); } finally { st.busy = false; if (r) r.textContent = '↻'; }
    badge();
    if (isOpen()) render();
  }

  // ---------------------------------------------------------------- build the UI ----
  const ICON = '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><polyline points="14 2 14 8 20 8"/><line x1="16" y1="13" x2="8" y2="13"/><line x1="16" y1="17" x2="8" y2="17"/><line x1="10" y1="9" x2="8" y2="9"/></svg>';
  const CSS = `
  #wrap-drawer { width: 540px; }
  #wrap-drawer .wrap-subbar { display:flex; flex-wrap:wrap; gap:4px 14px; padding:8px 22px; font-family:var(--mono); font-size:9.5px; color:var(--ink-faint); border-bottom:1px solid var(--rule); flex-shrink:0; }
  #wrap-drawer .wrap-tabsbar { padding:10px 22px; border-bottom:1px solid var(--rule); flex-shrink:0; }
  #wrap-drawer .wrap-tabsbar .seg-control { display:flex; width:100%; }
  #wrap-drawer .wrap-tabsbar .seg-btn { flex:1 1 0; padding:8px 4px; white-space:nowrap; }
  #wrap-drawer .wrap-sec { padding:14px 22px; border-bottom:1px solid var(--rule); }
  #wrap-drawer .wrap-sec:last-child { border-bottom:none; }
  #wrap-drawer .wrap-period { display:flex; flex-wrap:wrap; justify-content:space-between; gap:2px 10px; font-family:var(--mono); font-size:11px; font-weight:700; color:var(--amber); margin-bottom:8px; letter-spacing:.04em; }
  #wrap-drawer .wrap-headline { font-family:var(--serif); font-size:15px; line-height:1.5; color:var(--ink); }
  #wrap-drawer .wrap-faint { color:var(--ink-faint); font-weight:400; }
  #wrap-drawer .wrap-small { font-family:var(--mono); font-size:10.5px; line-height:1.6; color:var(--ink-dim); }
  #wrap-drawer .wrap-note { font-family:var(--mono); font-size:9.5px; line-height:1.55; color:var(--ink-faint); margin-top:8px; }
  #wrap-drawer .wrap-grid { display:grid; grid-template-columns:minmax(0,1fr) auto auto; gap:3px 14px; font-family:var(--mono); font-size:11px; font-variant-numeric:tabular-nums; align-items:center; }
  #wrap-drawer .wrap-grid .g { grid-column:1/-1; font-size:9px; letter-spacing:.14em; text-transform:uppercase; color:var(--ink-faint); margin-top:7px; }
  #wrap-drawer .wrap-grid .g:first-child { margin-top:0; }
  #wrap-drawer .wrap-grid .n { min-width:0; overflow:hidden; text-overflow:ellipsis; white-space:nowrap; color:var(--ink-dim); }
  #wrap-drawer .wrap-grid .v { text-align:right; color:var(--ink); white-space:nowrap; }
  #wrap-drawer .wrap-grid .c { text-align:right; min-width:68px; white-space:nowrap; }
  #wrap-drawer .wrap-grid-bars { grid-template-columns:minmax(0,1fr) minmax(40px,30%) auto; }
  #wrap-drawer .wrap-grid-bars .b { height:6px; background:var(--bg-elev); position:relative; }
  #wrap-drawer .wrap-grid-bars .b span { position:absolute; left:0; top:0; bottom:0; opacity:.85; }
  #wrap-drawer .wrap-grid-inputs { font-size:10px; }
  #wrap-drawer .wrap-list { margin:0; padding:0 0 0 16px; font-family:var(--mono); font-size:10.5px; line-height:1.6; color:var(--ink-dim); }
  #wrap-drawer .wrap-list li { margin:0 0 4px; overflow-wrap:anywhere; }
  #wrap-drawer .wrap-tiles { display:flex; flex-wrap:wrap; gap:10px 14px; }
  #wrap-drawer .wrap-tile { flex:1 1 130px; min-width:0; }
  #wrap-drawer .wrap-tile .k { font-family:var(--mono); font-size:9px; letter-spacing:.1em; color:var(--ink-faint); }
  #wrap-drawer .wrap-tile .v { font-family:var(--mono); font-size:15px; font-weight:700; margin-top:2px; color:var(--ink); }
  #wrap-drawer .wrap-tile .s { font-family:var(--mono); font-size:9px; color:var(--ink-faint); margin-top:2px; }
  #wrap-drawer .wrap-chips { display:flex; flex-wrap:wrap; gap:6px; }
  #wrap-drawer .wrap-chip { font-family:var(--mono); font-size:9.5px; padding:2px 8px; border:1px solid var(--rule); border-radius:10px; white-space:nowrap; }
  #wrap-drawer .wrap-chk { border-left:3px solid var(--rule); background:var(--bg-card); padding:8px 10px; margin:0 0 8px; }
  #wrap-drawer .wrap-chk .t { font-family:var(--mono); font-size:10.5px; line-height:1.5; color:var(--ink); overflow-wrap:anywhere; }
  #wrap-drawer .wrap-chk .d { font-family:var(--mono); font-size:9.5px; line-height:1.55; color:var(--ink-dim); margin-top:4px; overflow-wrap:anywhere; }
  #wrap-drawer .wrap-chk .f { font-family:var(--mono); font-size:9.5px; line-height:1.5; color:var(--amber); margin-top:4px; overflow-wrap:anywhere; }
  #wrap-drawer .wrap-chk .r { font-family:var(--mono); font-size:9.5px; margin-top:6px; }
  #wrap-drawer .wrap-chk .r .btn { padding:3px 9px; font-size:9.5px; }
  #wrap-drawer .wrap-details summary { cursor:pointer; font-family:var(--mono); font-size:10px; color:var(--ink-dim); letter-spacing:.06em; margin:4px 0 8px; }
  #wrap-drawer .wrap-pre { white-space:pre-wrap; overflow-wrap:anywhere; font-family:var(--mono); font-size:9.5px; line-height:1.5; color:var(--ink-dim); background:var(--bg); border:1px solid var(--rule); padding:10px; max-height:320px; overflow:auto; margin:0; }
  #wrap-drawer .wrap-foot { display:flex; flex-wrap:wrap; gap:8px; padding:12px 22px; border-top:1px solid var(--rule); background:var(--bg-card); flex-shrink:0; }
  #wrap-drawer .wrap-foot .btn { padding:9px 14px; font-size:10px; }
  #wrap-drawer .wrap-foot .btn-ghost { padding:9px 12px; }
  @media (max-width: 760px) {
    #wrap-drawer .wrap-sec, #wrap-drawer .wrap-subbar, #wrap-drawer .wrap-tabsbar, #wrap-drawer .wrap-foot { padding-left:14px; padding-right:14px; }
    #wrap-drawer .wrap-headline { font-size:14px; }
    #wrap-drawer .wrap-grid { gap:3px 10px; font-size:10.5px; }
    #wrap-drawer .wrap-grid .c { min-width:58px; }
  }`;

  function build() {
    const notif = $('notif-btn');
    if (!notif || $('wrap-btn')) return false;
    const st_ = document.createElement('style');
    st_.id = 'wrap-css';
    st_.textContent = CSS;
    document.head.appendChild(st_);

    const btn = document.createElement('button');
    btn.className = 'masthead-icon-btn';
    btn.id = 'wrap-btn';
    btn.type = 'button';
    btn.title = TITLE;
    btn.setAttribute('aria-label', 'Open the market wrap');
    btn.innerHTML = ICON + '<span class="notif-badge" id="wrap-badge" style="display:none">0</span>';
    notif.insertAdjacentElement('afterend', btn);
    btn.addEventListener('click', () => (isOpen() ? close() : open()));

    const bd = document.createElement('div');
    bd.className = 'side-drawer-backdrop';
    bd.id = 'wrap-backdrop';
    bd.style.display = 'none';
    bd.addEventListener('click', e => { if (e.target === bd) close(); });
    const dr = document.createElement('aside');
    dr.className = 'side-drawer side-drawer-wide';
    dr.id = 'wrap-drawer';
    dr.style.display = 'none';
    dr.setAttribute('aria-label', 'Market wrap');
    dr.innerHTML = `
      <div class="side-drawer-head">
        <div class="side-drawer-title">${ICON.replace('width="20" height="20"', 'width="18" height="18" style="margin-right:8px;vertical-align:-3px"')}Market Wrap</div>
        <button class="side-drawer-close" type="button" aria-label="Close the market wrap">×</button>
      </div>
      <div class="wrap-subbar" id="wrap-sub"><span>Loading…</span></div>
      <div class="wrap-tabsbar"><div class="seg-control" id="wrap-tabs" role="tablist">${TABS.map(([k, l]) => `<button class="seg-btn" type="button" role="tab" data-tab="${k}">${l}</button>`).join('')}</div></div>
      <div class="side-drawer-body" id="wrap-body"></div>
      <div class="wrap-foot">
        <button class="btn" type="button" id="wrap-copy">Copy report</button>
        ${navigator.share ? '<button class="btn btn-ghost" type="button" id="wrap-share">Share</button>' : ''}
        <button class="btn btn-ghost" type="button" id="wrap-refresh" title="Read everything again" aria-label="Refresh">↻</button>
      </div>`;
    document.body.appendChild(bd);
    document.body.appendChild(dr);
    dr.querySelector('.side-drawer-close').addEventListener('click', close);
    dr.querySelectorAll('#wrap-tabs .seg-btn').forEach(b => b.addEventListener('click', () => { st.tab = b.dataset.tab; tabSave(st.tab); render(); }));
    $('wrap-copy').addEventListener('click', e => copyReport(e.currentTarget));
    if ($('wrap-share')) $('wrap-share').addEventListener('click', shareReport);
    $('wrap-refresh').addEventListener('click', () => refresh(true));
    document.addEventListener('keydown', e => { if (e.key === 'Escape' && isOpen()) close(); });
    const saved = tabSaved();
    if (TABS.some(t => t[0] === saved) && (saved !== 'checks' || owner())) st.tab = saved;
    return true;
  }

  function init() {
    if (!build()) return;
    setTimeout(() => loadWrap(false), 4000);                    // the badge, after the app's own first loads
    setInterval(() => { if (!document.hidden) loadWrap(false); }, 600000);
    // z236: the report back to the system - 90 s in (the visit's mirror misses counted), hourly, and when put away
    setTimeout(() => autoSend('load'), 90000);
    setInterval(() => autoSend('hourly'), 3600000);
    document.addEventListener('visibilitychange', () => { if (document.hidden && st.wrap) sendReport('hidden'); });
  }
  // z398: for fixlist.js - the checks, the files this browser asked for and didn't get, and a read of both without opening the drawer
  const read = async force => { await loadWrap(force); if (force || !st.probe || Date.now() - Date.parse(st.probe.at) > 600000) await probe(); badge(); return true; };
  const missing = () => { const m = owner() && mirrorInfo(); return m && m.on ? (m.stats.missingPaths || []).map(String) : []; };
  window.ValuatioWrap = { open, close, checks: () => (st.wrap || st.wrapErr ? allChecks() : []), missing, read, report: () => report(), refresh: () => refresh(true), send: () => sendReport('copy'),
    openChecks: () => { if (owner()) { st.tab = 'checks'; tabSave('checks'); } return open(); } };   // z220: Review -> the report
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init); else init();
})();
