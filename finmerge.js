// ============================================================
//  >>> DESTINATION: TheMostLocal/TRAPP2-Frontend
//  >>> FILE PATH:   finmerge.js      (index.html loads it before app.js uses it - the Financials page, fnFA)
//
//  z220 - WHAT THE FINANCIALS PAGE SHOWS. One rule set, the same as TRAPP2-ANALYTICS pipeline/fin_audit.py merge()
//  (tests/test_fin_audit.py pins it; the z220 parity check ran this file and the Python on the same inputs):
//    1. the SEC statements as filed (TRAPP2-ANALYTICS data/fin/<T>.json - every line's XBRL concept or formula kept)
//    2. the book's Yahoo file (TRAPP2..-4 data/financials/<T>.json) fills the fields the SEC rows lack and the
//       periods they don't have (Yahoo dates a quarter at the month end: a row within 20 days is the same period;
//       z221: the SEC statements are in the company's reporting currency - TSM's IFRS in TWD - and Yahoo in another
//       currency fills nothing; a period with no figures is dropped)
//    3. your fixes from Review on top (XTRAPP finFixes - "stmt|date|field" -> {value} or {na})
//  Each row keeps _src (field -> concept / 'derived: …' / 'yahoo' / 'fixed (XTRAPP)'), _chk (SEC vs Yahoo more than
//  2 % apart) and _na (fields you marked not applicable). Plus ttm (four consecutive quarters) and latestBalance.
//  The fixes store: localStorage valuatio.finFixes.v1 = {T: {key: {value | na, note, setAt} | {del, setAt}}}; it rides
//  in XTRAPP (newer setAt wins per key), so every device, the audit and the Market Wrap read the same fixes.
// ============================================================
(function () {
  'use strict';
  if (typeof window !== 'undefined' && window.FinMerge) return;

  const VER = 'z220';
  const STMTS = [['income', ''], ['balance', ''], ['cashflow', ''], ['income', 'Quarterly'], ['balance', 'Quarterly'], ['cashflow', 'Quarterly']];
  const CAP = { '': 5, Quarterly: 8 };
  const WINDOW = 20, TOL = 0.02;
  const META = new Set(['date', 'calendarYear', 'period', 'fillingDate', 'form', '_src', '_chk', '_na', '_ydate', 'reportedCurrency',
    'acceptedDate', 'cik', 'link', 'finalLink', 'symbol']);
  const FIX_KEY = 'valuatio.finFixes.v1';

  // ---- Python's semantics, exactly ----
  const num = v => typeof v === 'number' && v === v;                       // int / float, not NaN (bool is not a number here)
  const pct = (a, b) => { const m = Math.max(Math.abs(a), Math.abs(b)); return m === 0 ? 0 : Math.abs(a - b) / m; };
  const empty = o => !o || (typeof o === 'object' && !Array.isArray(o) && Object.keys(o).length === 0);
  const clone = o => JSON.parse(JSON.stringify(o));
  function day(s) {                                                          // date.fromisoformat(s[:10]) -> days, or null
    if (s == null) return null;
    const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(s).slice(0, 10));
    if (!m) return null;
    const y = +m[1], mo = +m[2], d = +m[3];
    const t = Date.UTC(y, mo - 1, d), x = new Date(t);
    if (x.getUTCFullYear() !== y || x.getUTCMonth() !== mo - 1 || x.getUTCDate() !== d) return null;
    return Math.round(t / 864e5);
  }
  const byDateDesc = rows => (rows || []).slice().sort((a, b) => { const x = (a && a.date) || '', y = (b && b.date) || ''; return x < y ? 1 : x > y ? -1 : 0; });
  const round = (x, n) => Number(x.toFixed(n));

  function fixHits(keyStmt, stmt, suf) {
    // a year and its 4th quarter end on the same date but are different numbers; a balance sheet is one instant
    return keyStmt === stmt + suf || (stmt === 'balance' && (keyStmt === 'balance' || keyStmt === 'balanceQuarterly'));
  }
  const liveFix = fx => fx && typeof fx === 'object' && (fx.na || num(fx.value));
  function hasFix(fixes, stmt, suf, date, field) {
    for (const [k, fx] of Object.entries(fixes || {})) {
      if (!liveFix(fx)) continue;
      const [st, dt, fl] = (String(k).split('|').concat(['', '', ''])).slice(0, 3);
      if (dt === date && fl === field && fixHits(st, stmt, suf)) return true;
    }
    return false;
  }

  function ttmOf(doc) {
    const q = doc.incomeQuarterly || [];
    if (q.length < 4) return null;
    const w = q.slice(0, 4);
    const a = day(w[0].date), b = day(w[3].date);
    if (a == null || b == null || !(a - b >= 250 && a - b <= 300)) return null;
    const out = { through: w[0].date, quarters: w.map(r => r.date) };
    for (const f of ['revenue', 'netIncome', 'operatingIncome', 'grossProfit', 'epsdiluted']) {
      const vals = w.map(r => r[f]);
      if (vals.every(num)) { const s = vals.reduce((x, y) => x + y, 0); out[f] = f === 'epsdiluted' ? round(s, 4) : s; }
    }
    const c = {};
    for (const r of doc.cashflowQuarterly || []) c[r.date] = r;
    for (const f of ['operatingCashFlow', 'capitalExpenditure', 'freeCashFlow']) {
      const vals = w.map(r => (c[r.date] || {})[f]);
      if (vals.every(num)) out[f] = vals.reduce((x, y) => x + y, 0);
    }
    return out;
  }

  // z390: a Yahoo balance row whose total liabilities ARE its total assets, with shareholders' equity beside them (POSCO's
  // September quarter: 106.1 trillion won each, equity 56.2; First American, California Resources): it filled the line with
  // "liabilities and equity". That figure fills nothing and is compared with nothing (fin_audit.py's impossible() is the same).
  function impossible(r) {
    const a = r.totalAssets, l = r.totalLiabilities, e = r.totalStockholdersEquity;
    return num(a) && num(l) && num(e) && a > 0 && Math.abs(a - l) <= 0.0005 * a && Math.abs(e) > 0.02 * a;
  }
  function merge(yahoo, sec, fixes) {
    yahoo = empty(yahoo) ? null : yahoo; sec = empty(sec) ? null : sec; fixes = fixes || {};
    const yccy = String((yahoo || {}).financialCurrency || (yahoo || {}).currency || 'USD').toUpperCase();
    // z221: the SEC statements are in the company's reporting currency (TSM: TWD) - Yahoo fills only in the same one
    const sccy = String((sec || {}).financialCurrency || (sec || {}).currency || 'USD').toUpperCase();
    const usdOk = !sec || yccy === sccy;
    const upd = [(sec || {}).updated || '', (yahoo || {}).updated || ''].sort().pop();
    const out = {
      ticker: (sec || yahoo || {}).ticker, source: sec && yahoo ? 'sec+yahoo' : sec ? 'sec' : yahoo ? 'yahoo' : null,
      currency: sec ? ((sec || {}).currency || 'USD') : (yahoo || {}).currency, financialCurrency: sec ? sccy : (yahoo || {}).financialCurrency,
      updated: upd || null, unclassified: !!(sec || {}).unclassified,
    };
    const secDates = {};
    for (const suf of ['', 'Quarterly']) {
      const s = new Set();
      for (const st of ['income', 'balance', 'cashflow']) for (const r of (sec || {})[st + suf] || []) if (r.date) s.add(r.date);
      secDates[suf] = [...s].sort();
    }
    for (const [stmt, suf] of STMTS) {
      const key = stmt + suf;
      const S = byDateDesc((sec || {})[key]);
      const Y = (usdOk ? byDateDesc((yahoo || {})[key]) : [])            // one currency per company (z221)
        .map(y => (stmt === 'balance' && impossible(y)) ? Object.assign({}, y, { totalLiabilities: null }) : y);   // z390
      let rows = []; const used = new Set();
      for (const s of S) {
        const r = clone(s);
        r._src = Object.assign({}, s._src || {});
        for (const [k, v] of Object.entries(s)) if (!META.has(k) && num(v) && !(k in r._src)) r._src[k] = 'sec';
        const sd = day(s.date);
        let best = null, bi = null;
        Y.forEach((y, i) => {
          const yd = day(y.date);
          if (used.has(i) || sd == null || yd == null) return;
          const gap = Math.abs(yd - sd);
          if (gap <= WINDOW && (best == null || gap < best)) { best = gap; bi = i; }
        });
        if (bi != null) {
          used.add(bi);
          for (const [k, v] of Object.entries(Y[bi])) {
            if (META.has(k) || !num(v)) continue;
            if (!num(r[k])) { r[k] = v; r._src[k] = 'yahoo'; }
            else if (pct(r[k], v) > TOL) { (r._chk = r._chk || {})[k] = { yahoo: v, pct: round(pct(r[k], v) * 100, 2) }; }
          }
        }
        rows.push(r);
      }
      const have = new Set(rows.map(r => r.date));
      Y.forEach((y, i) => {
        if (used.has(i)) return;
        const r = clone(y);
        r._src = {};
        for (const [k, v] of Object.entries(y)) if (!META.has(k) && num(v)) r._src[k] = 'yahoo';
        const yd = day(y.date);
        let near = null;
        for (const sd of secDates[suf]) {
          const g = (yd != null && day(sd) != null) ? Math.abs(day(sd) - yd) : 999;
          if (g <= WINDOW && (near == null || g < near[0]) && !have.has(sd)) near = [g, sd];
        }
        if (near) { r._ydate = y.date; r.date = near[1]; }
        rows.push(r);
        have.add(r.date);
      });
      // z221: a period with no figures isn't a period (Yahoo's fifth annual column is often all blank)
      rows = rows.filter(r => Object.entries(r).some(([k, v]) => !META.has(k) && num(v)));
      rows = byDateDesc(rows).slice(0, CAP[suf]);
      for (const r of rows) {
        for (const [f, fx] of Object.entries(fixes)) {
          const [st, dt, field] = (String(f).split('|').concat(['', '', ''])).slice(0, 3);
          if (!fixHits(st, stmt, suf) || dt !== r.date || !field || !fx || typeof fx !== 'object' || Array.isArray(fx)) continue;
          if (fx.na) {
            delete r[field];
            (r._na = r._na || {})[field] = fx.note || "doesn't apply (your review)";
            delete r._src[field];
          } else if (num(fx.value)) {
            r[field] = fx.value; r._src[field] = 'fixed (XTRAPP)';
            if (r._chk) delete r._chk[field];
          }
        }
      }
      out[key] = rows;
    }
    const st = (sec || {}).ttm;
    out.ttm = (st && ((out.incomeQuarterly || [])[0] || {}).date === st.through) ? st : ttmOf(out);
    const b = [].concat((out.balance || []).slice(0, 1), (out.balanceQuarterly || []).slice(0, 1)).map(r => r.date).filter(Boolean);
    out.latestBalance = b.length ? b.sort().pop() : null;
    return out;
  }

  // ---- labels ----
  const MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  function dlabel(iso) {
    const t = day(iso);
    if (t == null) return iso || '—';
    const x = new Date(t * 864e5);
    return `${MON[x.getUTCMonth()]} ${x.getUTCDate()}, ${x.getUTCFullYear()}`;
  }
  function periodLabel(r) {                       // the SEC's fiscal label (Q3 FY2027 / FY2026), else the calendar month
    if (!r) return '—';
    if (/^Q[1-4]$/.test(r.period || '') && r.calendarYear) return `${r.period} FY${r.calendarYear}`;
    if (r.period === 'FY' && r.calendarYear) return `FY${r.calendarYear}`;
    if (!r.period && r.calendarYear) return `FY${r.calendarYear}`;        // a book's annual row (its quarters carry 'Q3 2026')
    const t = day(r._ydate || r.date);
    if (t == null) return r.date || '—';
    const x = new Date(t * 864e5);
    return `${MON[x.getUTCMonth()]} ${x.getUTCFullYear()}`;
  }
  function srcLabel(s) {
    if (!s) return '';
    if (s === 'yahoo') return 'Yahoo (the book\'s file)';
    if (s === 'fixed (XTRAPP)') return 'your fix (Review → XTRAPP)';
    if (s === 'sec') return 'SEC filing';
    if (String(s).startsWith('derived: ')) return 'SEC, ' + s;
    return 'SEC filing · ' + s;                                             // the XBRL concept
  }
  function sourceLabel(doc) {
    if (!doc || !doc.source) return 'no statements';
    let nY = 0, nF = 0, nC = 0;
    for (const [stmt, suf] of STMTS) for (const r of (doc[stmt + suf] || []).slice(0, 1)) {
      for (const v of Object.values(r._src || {})) { if (v === 'yahoo') nY++; else if (v === 'fixed (XTRAPP)') nF++; }
      nC += Object.keys(r._chk || {}).length;
    }
    const filed = ((doc.incomeQuarterly || [])[0] || {}).fillingDate || ((doc.income || [])[0] || {}).fillingDate;
    const parts = [];
    if (doc.source.startsWith('sec')) parts.push(`SEC filings as filed${filed ? ' (newest filed ' + dlabel(filed) + ')' : ''}`);
    if (doc.source === 'yahoo') parts.push('Yahoo (the book\'s file)');
    else if (doc.source === 'sec+yahoo' && nY) parts.push(`Yahoo fills ${nY} field${nY === 1 ? '' : 's'} on the newest periods`);
    if (nF) parts.push(`${nF} fixed in Review`);
    if (nC) parts.push(`${nC} differ from Yahoo by >2% (hover the Statements cells)`);
    return parts.join(' · ');
  }

  // ---- the fixes store (Review -> XTRAPP finFixes) ----
  function loadFixes() { try { const m = JSON.parse(localStorage.getItem(FIX_KEY) || '{}'); return (m && typeof m === 'object') ? m : {}; } catch (e) { return {}; } }
  function saveFixes(m) { try { localStorage.setItem(FIX_KEY, JSON.stringify(m || {})); } catch (e) {} }
  function fixesFor(t) { const m = loadFixes()[String(t || '').toUpperCase()] || {}; const o = {}; for (const [k, v] of Object.entries(m)) if (liveFix(v)) o[k] = v; return o; }
  function afterChange(t) {
    try { if (typeof _repoFinancialsCache !== 'undefined') delete _repoFinancialsCache[String(t).toUpperCase()]; } catch (e) {}
    try { if (typeof state !== 'undefined' && state.financials) { state.financials.ticker = null; state.financials.data = null; } } catch (e) {}
    try { if (typeof _xtrappSoon === 'function') _xtrappSoon('finfix'); } catch (e) {}
  }
  function setFix(t, key, fx) {
    t = String(t || '').toUpperCase();
    const m = loadFixes();
    (m[t] = m[t] || {})[key] = Object.assign({}, fx, { setAt: new Date().toISOString() });
    saveFixes(m); afterChange(t);
  }
  function clearFix(t, key) {
    t = String(t || '').toUpperCase();
    const m = loadFixes();
    if (!m[t] || !m[t][key]) return;
    m[t][key] = { del: true, setAt: new Date().toISOString() };         // a deletion that travels: newer setAt wins
    saveFixes(m); afterChange(t);
  }
  function mergeFixes(a, b) {                     // XTRAPP sync: per ticker, per key, the newer setAt wins
    const out = clone(a || {});
    for (const [t, keys] of Object.entries(b || {})) {
      if (!keys || typeof keys !== 'object') continue;
      out[t] = out[t] || {};
      for (const [k, fx] of Object.entries(keys)) {
        const cur = out[t][k];
        if (!cur || String((fx || {}).setAt || '') > String(cur.setAt || '')) out[t][k] = fx;
      }
    }
    return out;
  }

  const api = { VER, merge, ttmOf, fixHits, hasFix, day, dlabel, periodLabel, srcLabel, sourceLabel,
    loadFixes, saveFixes, fixesFor, setFix, clearFix, mergeFixes, FIX_KEY };
  if (typeof window !== 'undefined') window.FinMerge = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})();
