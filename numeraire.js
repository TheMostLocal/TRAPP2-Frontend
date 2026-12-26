// ============================================================
//  >>> DESTINATION: TheMostLocal/TRAPP2-Frontend
//  >>> FILE PATH:   numeraire.js      (index.html loads it after app.js and the tab modules)
//
//  z217 - UNITS ("switch to"). The UNITS pill in the top-right corner shows a stock's numbers in ANY asset of the
//  books instead of US dollars - gold, bitcoin, SPY, MSFT, the euro, a barrel of oil. Nothing is stored: every
//  figure is the dollar figure the app already has, divided by that asset's dollar price, and the precision is in
//  WHICH price each figure is divided by:
//    valuation views    price, market cap, EV, intrinsic values, targets, projections, Monte Carlo - point-in-time
//                       amounts: today's price of the unit (the z123 lens, so every ratio - P/E, upside - is
//                       unchanged)
//    price chart        day by day: each close over the unit's close that day (the last one on or before it - a
//                       24/7 coin's weekend, a holiday), both first in dollars at that day's FX rate
//    statements         each period at its own price: a balance sheet at the unit's close on the period-end date;
//                       income and cash flow over the period at the AVERAGE OF 1 / price across it - a dollar earned
//                       on day t buys 1 / P(t) units that day, so a flow earned evenly converts at the mean of
//                       1 / P (the harmonic mean of the price), not at 1 / mean(P); TTM = the last 365 days
//    look-through       an S&P 500 fund (SPY, VOO, IVV, SPLG) in one of its members: shares of the member inside one
//                       fund share = weight x fund price / member price (State Street's SPY holdings,
//                       TRAPP2-ANALYTICS data/earnings/universe.json)
//  A unit's price older than ~1.5 sessions is flagged on the pill and under the price. Stores one preference
//  (localStorage valuatio.units).
//
//  z227 - THE MASTER SWITCH (owner 12-18 1105 ET: "It needs to also consider the price of something like gold per
//  ounce during the time of comparison, especially on a price chart but also financial data. If I'm looking at a price
//  point 3 years ago it needs to consider gold from 3 years ago. Again it needs to apply to everything when switched.
//  Consider this a master switch. Even the Bot trader should be in gold per ounce."). The rule, everywhere:
//    an amount AT a moment   a price, a fill, a holding's value, cash, equity, a balance-sheet line - x units per USD
//                            THAT day: the unit's close on or before it (today: its latest quote)  -> u(day)
//    a flow OVER a period    revenue, EPS, a cash flow, a fee, a dividend year - x the average of 1 / price across the
//                            period (a dollar earned on day t buys 1 / P(t) units that day)    -> uOver(start, end)
//    a gain or a loss        from its converted parts: what it was worth when sold (or now) in units minus what it
//                            cost in units when bought; deposits / withdrawals at their own days - NEVER the dollar
//                            P&L over today's price (a trade can win in dollars and lose in gold)
//    a ratio                 P/E, margins, RSI, %B, volume, shares - unit-free, unchanged
//    inflation (I/A)         a dollar measure; in a unit it doesn't apply (the unit is the yardstick)
//    saved text              notes, ledger memos - always USD (fmtUSD), whatever the switch says
//  fmt$ (app.js) follows the switch app-wide: an amount with no date is 'now'; fmt$(v, dec, day) is that day.
//  The bot and the portfolio keep running in dollars (orders, sizing, the learning) - only what you SEE switches.
// ============================================================
(function () {
  'use strict';
  if (typeof window === 'undefined' || window.Numeraire) return;

  const VER = 'z243';
  const KEY = 'valuatio.units';
  const RAW = () => (typeof GH_RAW !== 'undefined' ? GH_RAW : 'https://raw.githubusercontent.com/TheMostLocal');
  // Futures: what one unit of the contract's PRICE is (USD per troy ounce, per barrel ...), so value / price = that unit
  const FUT = {
    'GC=F': ['oz gold', 'Gold · COMEX front month, USD per troy oz'], 'SI=F': ['oz silver', 'Silver · COMEX front month, USD per troy oz'],
    'PL=F': ['oz platinum', 'Platinum · NYMEX front month, USD per troy oz'], 'PA=F': ['oz palladium', 'Palladium · NYMEX front month, USD per troy oz'],
    'HG=F': ['lb copper', 'Copper · COMEX front month, USD per pound'], 'CL=F': ['bbl WTI', 'WTI crude · NYMEX front month, USD per barrel'],
    'BZ=F': ['bbl Brent', 'Brent crude · ICE front month, USD per barrel'], 'NG=F': ['MMBtu gas', 'Natural gas · NYMEX front month, USD per MMBtu'],
    'ZC=F': ['bu corn', 'Corn · CBOT front month, US cents per bushel'], 'ZW=F': ['bu wheat', 'Wheat · CBOT front month, US cents per bushel']
  };
  const CCY_NAME = { EUR: 'Euro', JPY: 'Japanese yen', GBP: 'British pound', CHF: 'Swiss franc', CAD: 'Canadian dollar', AUD: 'Australian dollar',
    CNY: 'Chinese yuan', HKD: 'Hong Kong dollar', INR: 'Indian rupee', KRW: 'Korean won', MXN: 'Mexican peso', BRL: 'Brazilian real',
    SEK: 'Swedish krona', NOK: 'Norwegian krone', DKK: 'Danish krone', SGD: 'Singapore dollar', NZD: 'New Zealand dollar', ZAR: 'South African rand',
    TWD: 'Taiwan dollar', ILS: 'Israeli shekel', TRY: 'Turkish lira', PLN: 'Polish zloty', SAR: 'Saudi riyal' };   // z310: + SAR
  const QUICK = ['USD', 'GC=F', 'IAU', 'BTC-USD', 'IBIT', 'ETH-USD', 'SPY', 'QQQ', 'MSFT', 'EURUSD=X', 'USDJPY=X', 'CL=F'];
  const SP500_FUNDS = { SPY: 1, VOO: 1, IVV: 1, SPLG: 1 };

  const st = { code: 'USD', d: null, ser: {}, pend: {}, err: {}, sp: null, spPend: null, books: null };

  // ------------------------------------------------------------------ helpers ----
  const $ = id => document.getElementById(id);
  const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const fin = v => typeof v === 'number' && isFinite(v);
  const rowOf = t => (typeof getStockbookRow === 'function' ? getStockbookRow(t) : null);
  const rows = () => { try { return (state && state.stockbook && state.stockbook.rows) || []; } catch (e) { return []; } };
  // z243 (build order #18, the z227 visual check): the picker lists the Stock Book's rows, and those load only when the Stock
  // Book is opened - landing anywhere else, 'gold' read "No asset in the books matches." and only USD / EUR / JPY showed.
  // The picker (and a unit saved from an earlier visit) now loads the books itself, once, and redraws when they're in.
  function ensureBooks(loader) {
    if (rows().length) return Promise.resolve(true);
    if (st.books) return st.books;
    const load = loader || (typeof loadStockBook === 'function' ? loadStockBook : null);
    if (!load) return Promise.resolve(false);
    st.books = Promise.resolve().then(() => load(false)).then(() => {
      if (st.d && !st.d.row && rows().length) set(st.code);   // a unit described before its row arrived: describe it again
      pill(); renderPop();
      return rows().length > 0;
    }, () => { st.books = null; renderPop(); return false; });
    return st.books;
  }
  const listNote = (q, nRows, loading) => !q ? '' : nRows ? 'No asset in the books matches.'
    : loading ? 'Loading the books - the Stock Book\'s assets (gold, bitcoin, every ticker) appear here in a moment…' : 'No asset in the books matches.';
  const usdPerCcy = c => { try { return typeof _fxRateToUSD === 'function' ? _fxRateToUSD(c) : null; } catch (e) { return null; } };
  const isoDay = t => new Date(t).toISOString().slice(0, 10);
  const fmtET = iso => { const t = Date.parse(iso); return isFinite(t) ? new Date(t).toLocaleString('en-US', { timeZone: 'America/New_York', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' }) + ' ET' : ''; };
  const load = () => { try { return localStorage.getItem(KEY) || 'USD'; } catch (e) { return 'USD'; } };
  const save = c => { try { if (c === 'USD') localStorage.removeItem(KEY); else localStorage.setItem(KEY, c); } catch (e) {} };

  // A number in the unit: compact above a million, grouped above a thousand, 2 decimals above 1, 4 significant
  // digits below (a share of EPS in bitcoin is 0.0001390, not 0.00).
  function fmtUnits(n, axis) {
    if (!fin(n)) return '—';
    const a = Math.abs(n), s = n < 0 ? '-' : '';
    if (a >= 1e12) return s + (a / 1e12).toFixed(2) + 'T';
    if (a >= 1e9) return s + (a / 1e9).toFixed(2) + 'B';
    if (a >= 1e6) return s + (a / 1e6).toFixed(2) + 'M';
    if (a >= 1e3) return s + a.toLocaleString('en-US', { maximumFractionDigits: axis ? 0 : 1 });
    if (a >= 1) return s + a.toFixed(axis ? 2 : (a >= 100 ? 2 : 4));
    if (a === 0) return '0';
    return s + a.toPrecision(axis ? 3 : 4);
  }

  // ------------------------------------------------------------------ the unit ----
  // A currency: a bare ISO code the app has a rate for (EUR), or an FX pair row (EURUSD=X, JPY=X, USDJPY=X).
  function ccyOf(code) {
    let m = /^([A-Z]{3})([A-Z]{3})=X$/.exec(code);
    if (m) return m[1] === 'USD' ? m[2] : m[2] === 'USD' ? m[1] : null;
    m = /^([A-Z]{3})=X$/.exec(code);
    if (m) return m[1];
    if (/^[A-Z]{3}$/.test(code) && !rowOf(code) && (CCY_NAME[code] || (typeof CCY_SYMBOL !== 'undefined' && CCY_SYMBOL[code]))) return code;
    return null;
  }
  // What a history file's numbers are in: index levels are points; else the row's TRADING currency, sub-units kept
  // (USX = US cents - corn, wheat; GBp = pence; ZAc = SA cents; ILA = agorot), as app.js normalizeRowToUSD reads them
  const SUB = { USX: ['USD', 0.01], USd: ['USD', 0.01], GBp: ['GBP', 0.01], GBX: ['GBP', 0.01], ZAc: ['ZAR', 0.01], ZAC: ['ZAR', 0.01], ILA: ['ILS', 0.01], ILa: ['ILS', 0.01] };
  function listingUnit(code, row) {
    if (/^\^/.test(code) || code === 'DX-Y.NYB') return 'PTS';
    // the TRADING currency exactly as ensureRowNormalized reads it: the row's own field, else the ticker's suffix
    let raw = row && row.currency && row.currency !== 'USD' ? row.currency : null;
    if (!raw) { try { raw = typeof _tickerLocalCurrency === 'function' ? _tickerLocalCurrency(code) : null; } catch (e) { raw = null; } }
    raw = String(raw || 'USD');
    return SUB[raw] ? raw : raw.toUpperCase();
  }
  const unitToUsd = unit => (unit === 'USD' || unit === 'PTS') ? ['USD', 1] : SUB[unit] ? SUB[unit] : [unit, 1];
  function describe(code) {
    code = String(code || '').toUpperCase().trim();
    if (!code || code === 'USD') return null;
    const ccy = ccyOf(code);
    if (ccy) {
      // canonical XXXUSD=X - HKD, INR and NOK are also tickers in the books, so a bare code means the stock
      const sym = typeof ccySymbol === 'function' ? ccySymbol(ccy) : ccy + ' ';
      return { code: ccy + 'USD=X', tag: ccy, kind: 'ccy', ccy, symbol: sym, suffix: '', unit: ccy, name: CCY_NAME[ccy] || ccy, short: ccy };
    }
    const row = rowOf(code);
    const d = { code, tag: code, kind: 'asset', row, symbol: '', suffix: ' ' + code, unit: code + ' shares', name: (row && row.name) || code, short: code };
    if (code === 'BTC-USD') Object.assign(d, { symbol: '₿', suffix: '', unit: 'bitcoin', short: 'BTC', name: 'Bitcoin' });
    else if (code === 'ETH-USD') Object.assign(d, { symbol: 'Ξ', suffix: '', unit: 'ether', short: 'ETH', name: 'Ether' });
    else if (/-USD$/.test(code)) { const c = code.replace(/-USD$/, ''); Object.assign(d, { suffix: ' ' + c, unit: c, short: c }); }
    else if (FUT[code]) Object.assign(d, { suffix: ' ' + FUT[code][0], unit: FUT[code][0], name: FUT[code][1], short: FUT[code][0] });
    else if (/^\^/.test(code) || code === 'DX-Y.NYB') Object.assign(d, { kind: 'index', suffix: ' × ' + code, unit: code + ' (index points as dollars)' });
    else if (row && (row.fund || /ETF|Trust|Fund/i.test(row.name || ''))) d.unit = code + ' fund shares';
    d.listing = listingUnit(code, row);
    return d;
  }
  const active = () => !!st.d;

  // ------------------------------------------------------------------ dollar prices of the unit ----
  // Now: the books' latest quote (USD - foreign rows are normalised to USD on load), else the last close on file.
  function usdNow(d) {
    d = d || st.d;
    if (!d) return null;
    if (d.kind === 'ccy') {
      for (const [t, inv] of [[`${d.ccy}USD=X`, false], [`USD${d.ccy}=X`, true], [`${d.ccy}=X`, true]]) {
        const r = rowOf(t), p = r ? +(r._localPrice != null ? r._localPrice : r.price) : NaN;
        if (fin(p) && p > 0) return { v: inv ? 1 / p : p, at: r.fetched_at || r._fetchedAt || (r.rawRow && (r.rawRow.fetched_at || r.rawRow.fetchedat)) || null, src: 'books quote ' + t };
      }
      const v = usdPerCcy(d.ccy);
      let at = null;
      try { at = (typeof _fxRatesMem !== 'undefined' && _fxRatesMem && (_fxRatesMem.updatedAt || _fxRatesMem.fetchedAt)) || null; } catch (e) {}
      return fin(v) && v > 0 ? { v, at: typeof at === 'number' ? new Date(at).toISOString() : at, src: 'FX rates' } : null;
    }
    const row = rowOf(d.code);
    try { if (row && typeof ensureRowNormalized === 'function') ensureRowNormalized(row); } catch (e) {}
    let v = row && !row._currencyUnconverted ? +row.price : NaN;      // USD (app.js normalises foreign / cents rows)
    const at = row ? (row.fetched_at || row._fetchedAt || (row.rawRow && (row.rawRow.fetched_at || row.rawRow.fetchedat)) || null) : null;
    if (fin(v) && v > 0) return { v, at, src: 'books quote' };
    const s = st.ser[d.code];
    if (s && s.d.length) return { v: s.u[s.u.length - 1], at: s.d[s.d.length - 1] + 'T21:00:00Z', src: 'last close on file' };
    return null;
  }
  function ageHours(at) { const t = Date.parse(at); return isFinite(t) ? (Date.now() - t) / 36e5 : null; }
  function staleNote(d) {
    const n = usdNow(d);
    if (!n) return 'no price for this unit';
    const h = ageHours(n.at);
    if (h == null) return '';
    // z310: the riyal's official rate comes once a working day (Saudi weeks run Sunday to Thursday) and is pegged - a week is fine
    const daily = d.kind === 'ccy' && typeof FX_OFFICIAL_FIRST !== 'undefined' && !!FX_OFFICIAL_FIRST[d.ccy];
    const wd = new Date().getUTCDay(), lim = daily ? 168 : (wd === 1 ? 84 : wd === 0 || wd === 6 ? 72 : 36);
    return h > lim ? `⚠ its price is ${h >= 48 ? Math.round(h / 24) + ' d' : Math.round(h) + ' h'} old` : '';
  }

  // Daily USD per 1 unit, sorted: {d: [...], u: [...]} - an asset's closes in dollars at each day's FX rate.
  async function fxDaily(ccy) {
    if (!ccy || ccy === 'USD') return null;
    try { return typeof fxHistoryUsdPer === 'function' ? await fxHistoryUsdPer(ccy) : null; } catch (e) { return null; }
  }
  function rateOn(h, day) {                      // the FX close on / before day (fxRateAt with days = 0)
    if (!h || !h.length) return null;
    if (typeof fxRateAt === 'function') return fxRateAt(h, day, 0);
    let v = null;
    for (const b of h) { if (b.d <= day) v = b.v; else break; }
    return v;
  }
  async function usdSeries(code, unit, bars) {
    // bars [{d, c}] in `unit` -> [{d, u}] in USD (a non-USD close at that day's FX close)
    const [ccy, k] = unitToUsd(unit);
    if (ccy === 'USD') return bars.map(b => ({ d: b.d, u: b.c * k }));
    const h = await fxDaily(ccy);
    const spot = usdPerCcy(ccy);
    const out = [];
    for (const b of bars) {
      const r = h ? rateOn(h, b.d) : null;
      const x = r || (h ? null : spot);       // no FX history at all: spot (said in the note); history but no rate that early: skip
      if (x > 0) out.push({ d: b.d, u: b.c * k * x });
    }
    return out;
  }
  function loadSeries(d) {
    d = d || st.d;
    if (!d) return Promise.resolve(null);
    if (st.ser[d.code]) return Promise.resolve(st.ser[d.code]);
    if (st.pend[d.code]) return st.pend[d.code];
    st.pend[d.code] = (async () => {
      let pts = [];
      try {
        if (d.kind === 'ccy') {
          const h = await fxDaily(d.ccy);
          pts = (h || []).filter(b => b && b.v > 0).map(b => ({ d: b.d, u: b.v }));
        } else {
          const fd = window.VChart && window.VChart.fetchDaily;
          const bars = fd ? (await fd(d.code)) || [] : [];
          pts = await usdSeries(d.code, d.listing || 'USD', bars);
        }
      } catch (e) { st.err[d.code] = String(e && e.message || e); }
      pts = pts.filter(p => p && p.d && p.u > 0).sort((a, b) => (a.d < b.d ? -1 : 1));
      const ser = { d: pts.map(p => p.d), u: pts.map(p => p.u) };
      st.ser[d.code] = ser;
      delete st.pend[d.code];
      return ser;
    })();
    return st.pend[d.code];
  }
  // index of the last observation on / before day (binary search), or -1
  function idxOn(ser, day) {
    let lo = 0, hi = ser.d.length - 1, r = -1;
    while (lo <= hi) { const m = (lo + hi) >> 1; if (ser.d[m] <= day) { r = m; lo = m + 1; } else hi = m - 1; }
    return r;
  }
  const dayDiff = (a, b) => (Date.parse(a + 'T00:00:00Z') - Date.parse(b + 'T00:00:00Z')) / 864e5;

  // Units of the numeraire per USD at a date. kind 'stock': the close on / before the date (within 10 days);
  // kind 'flow': the mean of 1 / price over (date - days, date] - needs 45 % of the window's sessions on file.
  function perUsdAt(day, kind, days) {
    const d = st.d, ser = d && st.ser[d.code];
    if (!ser || !ser.d.length || !day) return null;
    day = String(day).slice(0, 10);
    if (kind !== 'flow') {
      const i = idxOn(ser, day);
      return i >= 0 && dayDiff(day, ser.d[i]) <= 10 ? 1 / ser.u[i] : null;
    }
    days = days || 365;
    const from = isoDay(Date.parse(day + 'T00:00:00Z') - days * 864e5);
    let s = 0, n = 0;
    for (let i = idxOn(ser, day); i >= 0 && ser.d[i] > from; i--) { s += 1 / ser.u[i]; n++; }
    const perYear = d.code === 'BTC-USD' || d.code === 'ETH-USD' || /-USD$/.test(d.code) ? 365 : 252;
    return n >= 0.45 * perYear * days / 365 ? s / n : null;
  }

  // ------------------------------------------------------------------ z227: the master switch ----
  const etDay = () => new Date().toLocaleDateString('en-CA', { timeZone: 'America/New_York' });
  const dayOf = x => (x == null ? null : String(typeof x === 'number' ? new Date(x).toISOString() : x).slice(0, 10));
  // units per USD NOW (the latest quote of the unit), or null
  function uNow() { const n = st.d ? usdNow(st.d) : null; return n && n.v > 0 ? 1 / n.v : null; }
  // units per USD for an amount AT a day: the unit's close on / before it (within 10 days); today or later = now.
  // Before the unit's history starts (or while it loads): null - the caller shows '—', never a guess.
  function uAt(day) {
    if (!st.d) return 1;
    day = dayOf(day);
    if (!day || day >= etDay()) return uNow();
    const v = perUsdAt(day, 'stock');
    if (v != null) return v;
    const ser = st.ser[st.d.code];
    if (ser && ser.d.length && day >= ser.d[ser.d.length - 1]) return uNow();   // after the last close on file
    return null;
  }
  // units per USD for a flow earned over (start, end]: the mean of 1 / price over the period's sessions
  function uOver(start, end) {
    if (!st.d) return 1;
    end = dayOf(end); start = dayOf(start);
    if (!end) return null;
    const days = start ? Math.max(1, Math.round(dayDiff(end, start))) : 365;
    return perUsdAt(end, 'flow', days);
  }
  const toU = (usd, day) => { if (!fin(usd)) return null; const k = uAt(day); return k != null ? usd * k : null; };
  // a number already in units -> text: '0.0412 oz gold', '₿0.00213', '3.81 MSFT'; sign: '+' prints a plus
  function fmtU(v, o) {
    o = o || {};
    const d = st.d;
    if (!fin(v)) return '—';
    if (!d) return (v < 0 ? '-' : o.sign && v > 0 ? '+' : '') + '$' + Math.abs(v).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
    const sg = v < 0 ? '−' : o.sign && v > 0 ? '+' : '';
    return sg + d.symbol + fmtUnits(Math.abs(v), o.axis) + d.suffix;
  }
  // a USD amount at a day -> text in the unit (or '—' when the unit has no price that day)
  const moneyAt = (usd, day, o) => { const v = toU(usd, day); return v == null ? '—' : fmtU(v, o); };
  // a copy of a dated series with each value in units (points without a unit price that day are dropped).
  // keys: date -> the day field ('t' / 'd' / 'date'), vals -> the money fields to convert (default ['v'])
  function convSeries(points, date, vals) {
    vals = vals || ['v'];
    const out = [];
    for (const p of points || []) {
      if (!p) continue;
      const k = uAt(p[date || 't']);
      if (k == null) continue;
      const q = Object.assign({}, p);
      for (const f of vals) if (fin(q[f])) q[f] = q[f] * k;
      out.push(q);
    }
    return out;
  }
  function ready() { return st.d ? loadSeries(st.d).then(() => true) : Promise.resolve(true); }
  const loaded = () => !st.d || !!st.ser[st.d.code];
  const serLen = () => { const s2 = st.d && st.ser[st.d.code]; return s2 ? s2.d.length : 0; };
  // USD per 1 unit of a ticker's LISTING (its history's own numbers) on a day: 1 for a dollar listing; pence, a euro
  // listing, a yen one at that day's FX close (no FX history at all: today's rate, as usdSeries does). Loads the FX
  // history once: {ready: false, pending} until then.
  const _lf = {};
  function listingUsd(tk) {
    tk = String(tk || '').toUpperCase();
    const [ccy, k] = unitToUsd(listingUnit(tk, rowOf(tk)));
    if (ccy === 'USD') return { ready: true, ccy, at: () => k };
    const c = _lf[ccy];
    if (c && c.done) return { ready: true, ccy, at: day => { const r = c.h ? rateOn(c.h, String(day).slice(0, 10)) : usdPerCcy(ccy); return r > 0 ? r * k : null; } };
    if (!c) { const e = _lf[ccy] = { done: false, h: null }; e.p = fxDaily(ccy).then(h => { e.h = h && h.length ? h : null; e.done = true; }, () => { e.done = true; }); }
    return { ready: false, ccy, pending: _lf[ccy].p };
  }
  // A REPORTING currency's FX history (a statement in EUR, TWD): Promise once loading, true when there's nothing to load
  function ccyLoad(ccy) {
    ccy = String(ccy || 'USD').toUpperCase();
    if (ccy === 'USD') return Promise.resolve(true);
    if (!_lf[ccy]) { const e = _lf[ccy] = { done: false, h: null }; e.p = fxDaily(ccy).then(h => { e.h = h && h.length ? h : null; e.done = true; }, () => { e.done = true; }); }
    return _lf[ccy].done ? Promise.resolve(true) : _lf[ccy].p.then(() => true);
  }
  const ccyReady = ccy => { ccy = String(ccy || 'USD').toUpperCase(); return ccy === 'USD' || !!(_lf[ccy] && _lf[ccy].done); };
  // Units per 1 of a statement's currency for a figure dated `date`:
  //   kind 'stock' (a balance-sheet line)  the FX close that day x the unit's units-per-dollar that day
  //   kind 'flow'  (revenue, EPS, a cash flow over `days` to `date`)  the mean, over the unit's sessions in the period,
  //                of (USD per 1 of the currency that day x units per USD that day) - one rate per day, then averaged
  // null when the unit (or the currency) has no price in the period: the caller shows '—', never a guess.
  function stmtAt(ccy, date, kind, days) {
    if (!st.d) return null;
    ccy = String(ccy || 'USD').toUpperCase();
    const day = dayOf(date);
    if (!day) return null;
    let fx = null;
    if (ccy !== 'USD') {
      const c = _lf[ccy];
      if (!c || !c.done) return null;
      fx = dd => { const r = c.h ? rateOn(c.h, dd) : usdPerCcy(ccy); return r > 0 ? r : null; };
    }
    if (kind !== 'flow') {
      const u = uAt(day);
      if (u == null) return null;
      if (!fx) return u;
      const r = fx(day);
      return r != null ? u * r : null;
    }
    if (!fx) return perUsdAt(day, 'flow', days || 365);
    const ser = st.ser[st.d.code];
    if (!ser || !ser.d.length) return null;
    days = days || 365;
    const from = isoDay(Date.parse(day + 'T00:00:00Z') - days * 864e5);
    let sum = 0, n = 0;
    for (let i = idxOn(ser, day); i >= 0 && ser.d[i] > from; i--) { const r = fx(ser.d[i]); if (r == null) continue; sum += r / ser.u[i]; n++; }
    const perYear = /-USD$/.test(st.d.code) ? 365 : 252;
    return n >= 0.45 * perYear * days / 365 ? sum / n : null;
  }
  // the lens fmt$ uses when no valuation lens is set: today's price, plus .at(day) for dated amounts
  let _lensNow = null;
  function lensNow() {
    const d = st.d; if (!d) return null;
    const k = uNow();
    if (k == null) return null;
    if (!_lensNow || _lensNow.code !== d.code || _lensNow.factor !== k) _lensNow = { code: d.code, symbol: d.symbol, suffix: d.suffix, factor: k, numeraire: true, at: uAt };
    return _lensNow;
  }
  const label = () => (st.d ? (st.d.kind === 'ccy' ? st.d.ccy : st.d.unit) : 'USD');
  const short = () => (st.d ? (st.d.kind === 'ccy' ? st.d.ccy : st.d.short) : 'USD');

  // ------------------------------------------------------------------ the lens (valuation views) ----
  function lens(stock) {
    const d = st.d;
    if (!d) return null;
    const tk = String((stock && stock.ticker) || '').toUpperCase();
    if (/=X$/.test(tk)) return null;                 // an FX pair keeps its own quote
    const n = usdNow(d);
    if (!n) return null;
    return { code: d.code, symbol: d.symbol, suffix: d.suffix, factor: 1 / n.v, numeraire: true, at: uAt };
  }

  // ------------------------------------------------------------------ the price chart ----
  function unitFmt(axis) {
    const d = st.d;
    return v => (+v < 0 ? '−' : '') + d.symbol + fmtUnits(Math.abs(+v), axis) + d.suffix;
  }
  // daily [{d, c}] in the listing's own unit (from app.js), live {d, v, label} -> the chart in the unit, or
  // {pending: Promise} while a history (the unit's, an FX rate's) is loading.
  const _assetSer = {};
  function chart(tk, daily, live) {
    const d = st.d;
    if (!d || !daily || daily.length < 2) return null;
    tk = String(tk || '').toUpperCase();
    const row = rowOf(tk), unit = listingUnit(tk, row);
    const need = [];
    if (!st.ser[d.code]) need.push(loadSeries(d));
    const akey = tk + '|' + daily.length + '|' + daily[daily.length - 1].d;
    if (!_assetSer[akey]) need.push(usdSeries(tk, unit, daily).then(s => { _assetSer[akey] = s; }));
    if (need.length) return { pending: Promise.all(need) };
    const den = st.ser[d.code], a = _assetSer[akey];
    if (!den.d.length) return { error: `no price history for ${d.tag}` };
    const out = [];
    for (const p of a) {
      const i = idxOn(den, p.d);
      if (i < 0 || dayDiff(p.d, den.d[i]) > 7) continue;      // no unit price within a week: no point
      out.push({ d: p.d, c: p.u / den.u[i] });
    }
    let lv = null;
    const nowU = usdNow(d);
    if (live && live.v > 0 && nowU) {
      const [ccy, k] = unitToUsd(unit);
      let usd = live.v * k;
      if (ccy !== 'USD') { const r = usdPerCcy(ccy); usd = r ? usd * r : null; }
      if (usd > 0) lv = { d: live.d, v: usd / nowU.v, label: `${live.label || 'latest'} over ${d.short} ${nowU.src === 'books quote' ? 'now' : 'last close'}` };
    }
    const first = out[0] && out[0].d;
    const stale = staleNote(d);
    return {
      daily: out, live: lv, fmt: unitFmt(false), axisFmt: unitFmt(true),
      title: `${tk}${row && row.name ? ' · ' + row.name : ''} · in ${d.unit}`,
      ranges: ['1W', '1M', '3M', '6M', 'YTD', '1Y', '5Y', 'ALL'],
      note: `In ${esc(d.unit)}: each close (in USD at that day's FX rate) ÷ ${esc(d.tag)}'s ${d.kind === 'ccy' ? 'USD rate' : 'close'} that day (the last one on or before it)`
        + `${first ? ` · from ${first}` : ''} · daily closes only, so no 1D${d.code === 'BTC-USD' || /-USD$/.test(d.code) ? ' · a coin\'s daily close is 00:00 UTC, a stock\'s 4:00 PM ET' : ''}`
        + `${FUT[d.code] ? ' · a front-month future rolls every 1-3 months (small steps)' : ''}${stale ? ' · ' + esc(stale) : ''}`
    };
  }

  // ------------------------------------------------------------------ the statements ----
  async function forStatements() {
    const d = st.d;
    if (!d) return null;
    await loadSeries(d);
    const today = new Date().toISOString().slice(0, 10);
    const label = d.kind === 'ccy' ? d.ccy : d.unit;
    const at = (date, kind, days) => perUsdAt(date, kind === 'flow' ? 'flow' : 'stock', days || 365);   // z227: days = the period's length
    const show = (v, date, kind) => {
      if (!fin(v)) return '—';
      const m = date ? at(date, kind) : perUsdAt(today, 'flow', 365);
      return m != null ? d.symbol + fmtUnits(v * m) + d.suffix : '— (no ' + esc(d.short) + ' price)';
    };
    const ser = st.ser[d.code];
    return {
      code: d.code, label, at, show, fmt: n => fmtUnits(n), ttm: () => perUsdAt(today, 'flow', 365),
      method: `balance sheets at ${d.tag}'s close on each period-end date; income and cash flow at the average of 1 ÷ its price over each period (a dollar earned on a day buys 1 ÷ that day's price), TTM over the last 365 days; EPS per share the same way${ser && ser.d.length ? ` · ${d.tag} prices on file from ${ser.d[0]}` : ''}; a period before that shows —`
    };
  }

  // ------------------------------------------------------------------ look-through (S&P 500 funds) ----
  function spHoldings() {
    if (st.sp || st.spPend) return st.spPend || Promise.resolve(st.sp);
    st.spPend = fetch(`${RAW()}/TRAPP2-ANALYTICS/main/data/earnings/universe.json?_=${Math.floor(Date.now() / 36e5)}`, { cache: 'no-cache' })
      .then(r => (r.ok ? r.json() : null)).catch(() => null)
      .then(u => {
        const idx = u && u.indices && u.indices.SPY;
        const w = {};
        ((idx && idx.members) || []).forEach(m => { if (m && m.ticker && m.weight > 0) w[String(m.ticker).toUpperCase()] = +m.weight; });
        st.sp = { w, at: (idx && idx.updatedAt) || (u && u.updatedAt) || null };
        st.spPend = null;
        return st.sp;
      });
    return st.spPend;
  }

  // ------------------------------------------------------------------ the line under the price ----
  function bar(stock) {
    const priceEl = $('s-price');
    let el = $('num-lens-bar');
    const d = st.d, tk = String((stock && stock.ticker) || '').toUpperCase();
    const z = $('ccy-lens-bar');
    if (z) z.style.display = d ? 'none' : '';
    if (!priceEl || !d || !tk || /=X$/.test(tk)) { if (el) el.remove(); return; }
    if (!el) {
      el = document.createElement('div');
      el.id = 'num-lens-bar';
      el.style.cssText = 'display:flex;flex-wrap:wrap;gap:4px 14px;align-items:baseline;font-family:var(--mono);font-size:10px;line-height:1.5;color:var(--ink-dim);margin:0 0 10px;padding:6px 10px;border-left:2px solid var(--amber);background:var(--bg-elev, transparent)';
      const grid = priceEl.closest('.summary-stats');            // a full-width line above the stats grid
      if (grid && grid.parentElement) grid.parentElement.insertBefore(el, grid);
      else { const a = priceEl.parentElement || priceEl; (a.parentElement || a).insertBefore(el, a.nextSibling); }
    }
    const n = usdNow(d), row = rowOf(tk);
    try { if (row && typeof ensureRowNormalized === 'function') ensureRowNormalized(row); } catch (e) {}
    // z258: dollars only - the book row once normalised, else the valuation stock if it is in USD (converted, or a listing
    // with no local currency). The fallback took a yen price as dollars: 7203.T read 0.95 oz gold, +16,190 %.
    const _loc = (typeof window._tickerLocalCurrency === 'function') ? window._tickerLocalCurrency(tk) : null;
    const rowUsd = row && !row._currencyUnconverted && (row._usdNormalized || !_loc) && +row.price > 0 ? +row.price : null;
    const stUsd = stock && +stock.price > 0 && (stock._usdNormalized || (!_loc && (!stock.currency || stock.currency === 'USD'))) ? +stock.price : null;
    const px = rowUsd != null ? rowUsd : stUsd;   // USD
    const parts = [];
    if (n && px > 0) {
      const r = px / n.v;
      parts.push(`<span style="color:var(--amber);font-weight:700">1 ${esc(tk)} = ${esc(d.symbol + fmtUnits(r) + d.suffix)}</span>`);
      parts.push(`<span>1 ${esc(d.short)} = ${esc(fmtUnits(1 / r))} ${esc(tk)}</span>`);
      parts.push(`<span>1 ${esc(d.short)} = $${n.v.toLocaleString('en-US', { minimumFractionDigits: n.v < 1 ? 4 : 2, maximumFractionDigits: n.v < 1 ? 6 : 2 })}${n.at ? ' · ' + esc(fmtET(n.at)) : ''}</span>`);
    } else parts.push(!n ? `<span>no ${esc(d.tag)} price - amounts stay in USD</span>` : `<span>no dollar price for ${esc(tk)} yet (${esc(_loc || 'local')} quote, no FX rate) - its ${esc(d.short)} figures wait for it</span>`);   // z258
    const stl = staleNote(d);
    if (stl) parts.push(`<span style="color:var(--amber)">${esc(stl)}</span>`);
    parts.push(`<span style="color:var(--ink-faint)">master switch: every amount in ${esc(d.short)} at its own day's price - today's at today's, a chart point or a fill at its day's, a statement over its period · the model and the bot run in USD</span>`);
    el.innerHTML = parts.join('');
    if (n && px > 0) precise(tk, d, px / n.v);
    if (SP500_FUNDS[tk] && d.kind === 'asset') {
      spHoldings().then(sp => {
        const w = sp && sp.w[d.code];
        const cur = $('num-lens-bar');
        if (!w || !cur || !n || !(px > 0) || st.d !== d) return;
        const sh = w * px / n.v;
        const span = document.createElement('span');
        span.style.color = 'var(--ink)';
        span.textContent = `look-through: each ${tk} share holds ${fmtUnits(sh)} ${d.code} (${(w * 100).toFixed(2)}% of the S&P 500 · State Street ${String(sp.at || '').slice(0, 10)})`;
        cur.insertBefore(span, cur.children[2] || null);
      });
    }
  }

  // ------------------------------------------------------------------ the market figures, exactly ----
  // The spot lens is right for point-in-time amounts, not for figures that span time. In the unit:
  //   52-week range  the lowest and highest DAILY CLOSE of (asset in USD ÷ unit in USD) over the last 365 days - not
  //                  the dollar range over today's unit price
  //   today          last = asset now ÷ unit now; previous close = the ratio at the last close before today; change
  //                  and % against it. Open / high / low show — : two separate highs (lows, opens) don't happen at
  //                  the same moment, so the ratio's intraday extremes aren't knowable from them
  const etToday = () => new Date().toLocaleDateString('en-CA', { timeZone: 'America/New_York' });
  const setTxt = (id, txt, title) => { const e = $(id); if (e) { e.textContent = txt; if (title != null) e.title = title; } };
  let _precTok = 0;
  async function precise(tk, d, now) {
    const tok = ++_precTok;
    const sd = describe(tk);
    if (!sd || sd.kind === 'ccy') return;
    const [ss, den] = await Promise.all([loadSeries(sd), loadSeries(d)]);
    const cur = (typeof state !== 'undefined' && state.stock) ? String(state.stock.ticker || '').toUpperCase() : '';
    if (tok !== _precTok || st.d !== d || cur !== tk || !ss || !ss.d.length || !den || !den.d.length) return;
    const today = etToday(), from = isoDay(Date.parse(today + 'T00:00:00Z') - 365 * 864e5);
    let lo = Infinity, hi = -Infinity, loD = '', hiD = '', prev = null, prevD = '';
    for (let k = 0; k < ss.d.length; k++) {
      const day = ss.d[k];
      if (day <= from) continue;
      const i = idxOn(den, day);
      if (i < 0 || dayDiff(day, den.d[i]) > 7) continue;
      const r = ss.u[k] / den.u[i];
      if (r < lo) { lo = r; loD = day; }
      if (r > hi) { hi = r; hiD = day; }
      if (day < today) { prev = r; prevD = day; }
    }
    const f = unitFmt(false);
    if (isFinite(lo) && isFinite(hi) && hi > lo) {
      const t = `The lowest (${loD}) and highest (${hiD}) daily close of ${tk} ÷ ${d.tag} over the last 52 weeks, each day at that day's prices`;
      setTxt('s-52w', `${f(lo)} – ${f(hi)}`, t);
      setTxt('s-52w-low', f(lo), t);
      setTxt('s-52w-high', f(hi), t);
      const c = Math.max(0, Math.min(1, (now - lo) / (hi - lo)));
      setTxt('s-52w-pct', (c * 100).toFixed(0) + '% of range');
      const fl = $('s-52w-fill'), mk = $('s-52w-marker');
      if (fl) fl.style.width = c * 100 + '%';
      if (mk) mk.style.left = c * 100 + '%';
    }
    if (prev > 0 && $('today-strip') && $('today-strip').style.display !== 'none') {
      const ch = now - prev, pc = now / prev - 1;
      setTxt('today-last', f(now), `${tk} now ÷ ${d.tag} now`);
      setTxt('today-prevclose', f(prev), `${prevD}: ${tk}'s close ÷ ${d.tag}'s close`);
      const ce = $('today-change'), pe = $('today-changepct');
      if (ce) { ce.textContent = (ch >= 0 ? '+' : '−') + d.symbol + fmtUnits(Math.abs(ch)) + d.suffix; ce.className = 'today-value ' + (ch > 0 ? 'up' : ch < 0 ? 'down' : ''); ce.title = 'Change of the ratio since that close'; }
      if (pe) { pe.textContent = (pc >= 0 ? '+' : '') + (pc * 100).toFixed(2) + '%'; pe.className = 'today-value ' + (pc > 0 ? 'up' : pc < 0 ? 'down' : ''); pe.title = `${tk} against ${d.tag}: (1 + its % move) ÷ (1 + ${d.tag}'s) − 1`; }
      const nt = `Not defined in ${d.unit}: ${tk}'s and ${d.tag}'s opens, highs and lows don't happen at the same moment`;
      setTxt('today-open', '—', nt); setTxt('today-high', '—', nt); setTxt('today-low', '—', nt);
    }
  }

  // ------------------------------------------------------------------ re-render on a change ----
  function visible(id) { const e = $(id); return !!(e && e.offsetParent !== null); }
  function rerender() {
    try { window.dispatchEvent(new CustomEvent('numeraire:change', { detail: { code: st.code } })); } catch (e) {}
    // z227: the master switch - every view on screen that shows amounts redraws
    const call = (name, ...a) => { try { const f = window[name]; if (typeof f === 'function') f(...a); } catch (e) { console.warn('[units] ' + name, e); } };
    if (visible('ta-chart-svg')) call('taRenderChart');
    if (visible('bets-body')) call('renderBetsTab');
    if (visible('stockbook-content')) call('renderStockBook');                 // the Stock Book, its Portfolio and GoodGlobe sections
    if (visible('financials-content')) call('renderFinancials');
    if (visible('gg-hist-mount') && window.VChart && window.VChart.mountGoodGlobeChart) { try { window.VChart.mountGoodGlobeChart(); } catch (e) {} }
    try { const s = typeof state !== 'undefined' ? state.stock : null; if (s && typeof renderSummary === 'function') { renderSummary(s); if (typeof recalculate === 'function') recalculate(); } } catch (e) { console.warn('[units] summary', e); }
    try { if (typeof state !== 'undefined' && state.priceChart && state.priceChart.history && typeof renderPriceChart === 'function') renderPriceChart(); } catch (e) { console.warn('[units] chart', e); }
    try {
      const ov = $('fn-overlay'), m = $('fn-overlay-mnem'), t = $('fn-overlay-tic');
      if (ov && ov.style.display !== 'none' && m && m.textContent === 'FA' && t && t.textContent && typeof fnFA === 'function') fnFA(t.textContent);
    } catch (e) { console.warn('[units] financials', e); }
  }
  function set(code) {
    code = String(code || 'USD').toUpperCase().trim();
    const d = describe(code);
    st.d = d;
    st.code = d ? d.code : 'USD';
    save(st.code);
    pill();
    if (d) loadSeries(d).then(() => { pill(); rerender(); renderPop(); });
    rerender();
    renderPop();
  }

  // ------------------------------------------------------------------ the pill + the picker ----
  const CSS = `
  #units-btn { display:inline-flex; align-items:center; gap:6px; font-family:var(--mono); font-size:9.5px; letter-spacing:.12em; text-transform:uppercase;
    color:var(--ink-dim); background:transparent; border:1px solid var(--rule); border-radius:12px; padding:3px 10px; cursor:pointer; margin-bottom:6px; white-space:nowrap; }
  #units-btn:hover { color:var(--ink); border-color:var(--ink-faint); }
  #units-btn.on { color:var(--amber); border-color:var(--amber); }
  #units-btn .warn { color:var(--amber); }
  #units-pop { position:fixed; z-index:1200; width:min(380px, calc(100vw - 16px)); max-height:min(70vh, 560px); overflow:auto; background:var(--bg-card);
    border:1px solid var(--rule); box-shadow:0 12px 32px rgba(0,0,0,.45); padding:12px 14px; font-family:var(--mono); }
  #units-pop .u-h { display:flex; justify-content:space-between; align-items:center; font-size:9.5px; letter-spacing:.14em; text-transform:uppercase; color:var(--ink-faint); margin-bottom:8px; }
  #units-pop .u-x { background:none; border:none; color:var(--ink-dim); font-size:18px; cursor:pointer; line-height:1; }
  #units-pop .u-cur { font-size:13px; font-weight:700; color:var(--ink); margin-bottom:2px; overflow-wrap:anywhere; }
  #units-pop .u-sub { font-size:9.5px; color:var(--ink-dim); line-height:1.5; margin-bottom:10px; overflow-wrap:anywhere; }
  #units-pop input { width:100%; box-sizing:border-box; font-family:var(--mono); font-size:12px; padding:8px 10px; background:var(--bg); color:var(--ink); border:1px solid var(--rule); }
  #units-pop .u-chips { display:flex; flex-wrap:wrap; gap:6px; margin:10px 0; }
  #units-pop .u-chip { font-family:var(--mono); font-size:10px; padding:3px 8px; border:1px solid var(--rule); background:transparent; color:var(--ink-dim); cursor:pointer; border-radius:10px; }
  #units-pop .u-chip.on { color:var(--amber); border-color:var(--amber); }
  #units-pop .u-list { display:flex; flex-direction:column; }
  #units-pop .u-row { display:grid; grid-template-columns:auto minmax(0,1fr) auto; gap:8px; align-items:baseline; text-align:left; padding:7px 4px; border:none; border-bottom:1px solid var(--rule);
    background:transparent; color:var(--ink); font-family:var(--mono); font-size:11px; cursor:pointer; }
  #units-pop .u-row:hover { background:var(--bg-elev); }
  #units-pop .u-row .n { color:var(--ink-dim); overflow:hidden; text-overflow:ellipsis; white-space:nowrap; font-size:10px; }
  #units-pop .u-row .p { color:var(--ink-faint); font-size:10px; }
  #units-pop .u-note { font-size:9px; color:var(--ink-faint); line-height:1.55; margin-top:10px; }
  `;
  function pill() {
    const b = $('units-btn');
    if (!b) return;
    const d = st.d, stl = d ? staleNote(d) : '';
    b.classList.toggle('on', !!d);
    b.innerHTML = `Units · ${esc(d ? (d.kind === 'ccy' ? d.ccy : d.short) : 'USD')}${stl ? ' <span class="warn" title="' + esc(stl) + '">⚠</span>' : ''} ▾`;
    b.title = d ? `Amounts in ${d.unit} (${d.name}). Click to switch.` : 'Show amounts in any asset of the books - gold, bitcoin, SPY, a stock, a currency';
  }
  function candidates(q) {
    q = String(q || '').trim().toUpperCase();
    const out = [];
    if (!q) return out;
    const seen = new Set();
    const add = (code, name, price) => { if (!seen.has(code)) { seen.add(code); out.push({ code, name, price }); } };
    Object.keys(CCY_NAME).forEach(c => { if ((c.startsWith(q) || CCY_NAME[c].toUpperCase().includes(q)) && usdPerCcy(c) > 0) add(c + 'USD=X', CCY_NAME[c] + ' (currency)', null); });
    const rs = rows();
    const score = r => { const t = String(r.ticker || '').toUpperCase(), n = String(r.name || '').toUpperCase(); return t === q ? 0 : t.startsWith(q) ? 1 : n.startsWith(q) ? 2 : n.includes(q) || t.includes(q) ? 3 : 9; };
    rs.filter(r => r && r.ticker && score(r) < 9).sort((a, b) => score(a) - score(b) || String(a.ticker).length - String(b.ticker).length)
      .slice(0, 40).forEach(r => add(String(r.ticker).toUpperCase(), r.name || '', +r.price));
    return out.slice(0, 15);
  }
  function renderPop() {
    const p = $('units-pop');
    if (!p || p.style.display === 'none') return;
    const d = st.d, n = d ? usdNow(d) : null;
    const q = (p.querySelector('input') || {}).value || '';
    const cur = d ? `${esc(d.symbol || '')}${esc(d.kind === 'ccy' ? d.ccy : d.code)} · ${esc(d.name)}` : 'US dollar (USD)';
    const sub = d ? (n ? `1 ${esc(d.short)} = $${n.v.toLocaleString('en-US', { maximumFractionDigits: n.v < 1 ? 6 : 2 })} · ${esc(n.src)}${n.at ? ' · ' + esc(fmtET(n.at)) : ''}${staleNote(d) ? ' · <span style="color:var(--amber)">' + esc(staleNote(d)) + '</span>' : ''}` : 'no price for this unit in the books')
      + (st.ser[d.code] ? ` · daily history from ${esc(st.ser[d.code].d[0] || '—')}` : st.pend[d.code] ? ' · loading its history…' : '') : 'the model\'s own unit';
    const canon = c => (ccyOf(c) ? ccyOf(c) + 'USD=X' : c);
    const chips = QUICK.filter(c => c === 'USD' || ccyOf(c) ? (c === 'USD' || usdPerCcy(ccyOf(c)) > 0) : !!rowOf(c))
      .map(c => `<button class="u-chip ${(d ? d.code : 'USD') === canon(c) ? 'on' : ''}" data-u="${esc(c)}">${esc(c === 'GC=F' ? 'Gold' : c === 'BTC-USD' ? 'Bitcoin' : c === 'ETH-USD' ? 'Ether' : c === 'CL=F' ? 'Oil' : ccyOf(c) || c)}</button>`).join('');
    const list = candidates(q).map(c => `<button class="u-row" data-u="${esc(c.code)}"><span>${esc(ccyOf(c.code) && / \(currency\)$/.test(c.name) ? ccyOf(c.code) : c.code)}</span><span class="n">${esc(c.name)}</span><span class="p">${fin(c.price) && c.price > 0 ? '$' + c.price.toLocaleString('en-US', { maximumFractionDigits: c.price < 1 ? 4 : 2 }) : ''}</span></button>`).join('');
    p.querySelector('.u-cur').innerHTML = cur;
    p.querySelector('.u-sub').innerHTML = sub;
    p.querySelector('.u-chips').innerHTML = chips;
    const note = listNote(q, rows().length, !!st.books);
    p.querySelector('.u-list').innerHTML = list || (note ? '<div class="u-note">' + esc(note) + '</div>' : '');
  }
  function place() {
    const p = $('units-pop'), b = $('units-btn');
    if (!p || !b) return;
    const r = b.getBoundingClientRect();
    p.style.top = Math.round(r.bottom + 6) + 'px';
    p.style.right = Math.max(8, Math.round(window.innerWidth - r.right)) + 'px';
  }
  function openPop() {
    let p = $('units-pop');
    if (!p) {
      p = document.createElement('div');
      p.id = 'units-pop';
      p.setAttribute('role', 'dialog');
      p.setAttribute('aria-label', 'Show amounts in');
      p.innerHTML = `<div class="u-h"><span>Show amounts in</span><button class="u-x" type="button" aria-label="Close">×</button></div>
        <div class="u-cur"></div><div class="u-sub"></div>
        <input type="search" placeholder="Any asset in the books - ticker or name (gold, BTC, MSFT, EUR…)" autocomplete="off" spellcheck="false">
        <div class="u-chips"></div><div class="u-list"></div>
        <div class="u-note"><b>A master switch</b> - every amount in the app in this unit, each at its own day's price: today's figures at today's price, every chart point at that day's price, a buy at its fill day's and a sale at its own, a balance sheet at its period end, income and cash flow over their period (the average of 1 ÷ price). Gains and losses come from those converted amounts - a trade can win in dollars and lose in gold. P/E and other ratios are unit-free; I/A (inflation) is a dollar measure and steps aside. The bot and your portfolio keep trading in USD - only what you see switches. Nothing is stored.</div>`;
      document.body.appendChild(p);
      p.querySelector('.u-x').addEventListener('click', closePop);
      p.querySelector('input').addEventListener('input', renderPop);
      p.querySelector('input').addEventListener('keydown', e => {
        if (e.key === 'Enter') { const first = p.querySelector('.u-row'); if (first) { set(first.dataset.u); closePop(); } }
        if (e.key === 'Escape') closePop();
      });
      p.addEventListener('click', e => { const t = e.target.closest('[data-u]'); if (t) { set(t.dataset.u); if (t.classList.contains('u-row')) closePop(); } });
    }
    p.style.display = '';
    place();
    ensureBooks();                                  // z243: the list needs the books' rows
    renderPop();
    const i = p.querySelector('input');
    if (i && window.innerWidth > 760) i.focus({ preventScroll: true });
  }
  function closePop() { const p = $('units-pop'); if (p) p.style.display = 'none'; }
  const isOpen = () => { const p = $('units-pop'); return !!p && p.style.display !== 'none'; };

  function build() {
    const meta = document.querySelector('.masthead-meta');
    if (!meta || $('units-btn')) return false;
    const s = document.createElement('style');
    s.id = 'units-css';
    s.textContent = CSS;
    document.head.appendChild(s);
    const b = document.createElement('button');
    b.id = 'units-btn';
    b.type = 'button';
    b.setAttribute('aria-haspopup', 'dialog');
    meta.insertBefore(b, meta.firstChild);
    b.addEventListener('click', e => { e.stopPropagation(); isOpen() ? closePop() : openPop(); });
    document.addEventListener('click', e => { if (isOpen() && !e.target.closest('#units-pop') && !e.target.closest('#units-btn')) closePop(); });
    document.addEventListener('keydown', e => { if (e.key === 'Escape' && isOpen()) closePop(); });
    window.addEventListener('resize', () => { if (isOpen()) place(); });
    window.addEventListener('scroll', () => { if (!isOpen()) return; const r = $('units-btn').getBoundingClientRect(); if (r.bottom < 0 || r.top > innerHeight) closePop(); else place(); }, { passive: true });
    // the line under the price follows every summary render (z123 wraps renderSummary too; this wraps outside it)
    const orig = window.renderSummary;
    if (typeof orig === 'function' && !orig._z217) {
      const w = function () { const r = orig.apply(this, arguments); try { bar(arguments[0]); } catch (e) {} return r; };
      w._z217 = true;
      window.renderSummary = w;
    }
    pill();
    return true;
  }

  window.Numeraire = {
    active, lens, chart, forStatements, set, fmtUnits, describe, usdNow: () => usdNow(), perUsdAt,
    code: () => st.code, version: VER, _state: st,
    // z227: the master switch
    u: uAt, uNow, uOver, toU, fmtU, moneyAt, convSeries, ready, loaded, serLen, listingUsd, ccyLoad, ccyReady, stmtAt, lensNow, label, short,
    unit: () => st.d,
    ensureBooks, _listNote: listNote               // z243
  };

  function init() {
    if (!build()) return;
    const saved = load();
    if (saved && saved !== 'USD') {
      // the books' rows arrive after the first paint - describe the unit once they're in (z243: and ask for them)
      ensureBooks();
      let tries = 0;
      const t = setInterval(() => {
        tries++;
        if (rows().length || tries > 40) { clearInterval(t); set(saved); }
      }, 500);
    }
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init); else init();
})();
