/* ==========================================================================
   risk.js — the RISK TAB (z349, Claude Duet; Collin 12-29: "automatically calculate the bot(s), good globe index and the
   user portfolio to show risk. I need this whole tab modernized and better looking"; design approved 12-29, STATUS §1r
   entry 150). Load after app.js, charts.js, botmirror.js and derived.js.

   Every book sits on one volatility scale and opens to its own page:
     VAL             the bot's open positions (its journal), and the account's own record from Bets
     Quant           behind the key - flat every night, so it says what it is waiting for
     GoodGlobe Index behind the key - live members, equal weight, shorts in reverse; its record from VChart.indexDaily
     Your portfolio  behind the key - this device's holdings and cash; its record from VChart.accountSeries
     Build your own  any names, weights and shorts, started from any book or the Stock Book

   TWO numbers per book, never blended: today's holdings replayed over past days (weights x each name's daily moves) and
   the account's own record. For VAL they differ by a factor of two: the record holds closed trades the book no longer has.

   Rules it keeps:
     · nothing typed goes in - every volatility, correlation and beta is measured from the books' daily closes
     · a number shows only with enough history behind it (NEED); otherwise the page says what is missing
     · the 1-in-20 day of a replay is taken around a zero average, so a lucky year doesn't hide risk
     · VAL's record comes from Bets' own botRiskMetrics(), so the two pages can't disagree
     · a book behind the key is neither read nor fetched without it (isOwnerDevice)
   ========================================================================== */
(function () {
  'use strict';
  const YEAR = Math.sqrt(252), LONG = 1260;
  const NEED = { vol: 60, day20: 100, day100: 500, sharpe: 756 };
  const WIN = { 63: '3 months', 252: 'year', 1260: '5 years' };
  const R2_FLOOR = 0.05;                 // derived.js BETA_R2_FLOOR (z325, SR-94): under it the slope isn't a beta

  // ======================================================================== maths (pure - tests/run.js "Z349") ===
  const mean = a => { let s = 0; for (const x of a) s += x; return a.length ? s / a.length : 0; };
  function cov(a, b) {
    const ma = mean(a), mb = mean(b); let s = 0;
    for (let i = 0; i < a.length; i++) s += (a[i] - ma) * (b[i] - mb);
    return a.length > 1 ? s / (a.length - 1) : 0;
  }
  function quantile(a, q) {
    const s = Float64Array.from(a).sort(), k = (s.length - 1) * q, i = Math.floor(k);
    return s[i] + (k - i) * ((i + 1 < s.length ? s[i + 1] : s[i]) - s[i]);
  }
  // A year's volatility with its 95 % range. Fat tails widen it: standard error = sd x sqrt((kurtosis - 1) / 4n)
  function vol(r) {
    const n = r.length, m = mean(r), v = cov(r, r); let f = 0;
    for (const x of r) f += (x - m) ** 4;
    const k = v > 0 ? f / n / v ** 2 : 3, e = 1.96 * Math.sqrt(Math.max(k - 1, 2) / (4 * n)), sd = Math.sqrt(v) * YEAR;
    return { sd, lo: Math.max(0, sd * (1 - e)), hi: sd * (1 + e) };
  }
  // The loss passed on q of the days, around a zero average
  function badDay(r, q = 0.05) { const m = mean(r); return Math.max(0, -quantile(Array.from(r, x => x - m), q)); }
  // Risk left after spreading money evenly over n equally risky names that are all alike by rho (the Holy Grail curve)
  const left = (n, rho) => Math.sqrt((1 + (n - 1) * rho) / n);

  // Daily moves of a price series on a calendar (dates[0] is the base day). A day without a close keeps the last one; days
  // before the first close are NaN. A 10x jump is a units mix-up, not a move (the guard Bets uses).
  function returnsOn(hist, dates) {
    const out = new Float64Array(dates.length - 1).fill(NaN);
    let i = 0, prev = null;
    const upto = d => { let c = null; while (i < hist.length && hist[i].d <= d) { c = hist[i].c; i++; } return c; };
    prev = upto(dates[0]);
    let own = 0;
    for (let k = 1; k < dates.length; k++) {
      const c = upto(dates[k]);
      if (prev != null) { const x = c == null ? 1 : c / prev; out[k - 1] = x > 10 || x < 0.1 ? 0 : x - 1; own++; }
      if (c != null) prev = c;
    }
    return { r: out, own };
  }
  function betaOf(r, mkt) {              // over the days the name has
    const a = [], b = [];
    for (let i = 0; i < r.length; i++) if (!isNaN(r[i])) { a.push(r[i]); b.push(mkt[i]); }
    const v = cov(b, b);
    return a.length >= NEED.vol && v > 0 ? cov(a, b) / v : null;
  }
  // The last n days of a name. One listed inside the window stands in, before its first close, at beta x market plus its own
  // day-to-day moves (what the market doesn't explain, mean taken out, repeated in order) - z350: with beta alone a new,
  // jumpy name looked as calm as an index fund over the days it didn't trade. One with fewer than NEED.vol days of its own
  // can't be measured (null).
  function windowOf(r, mkt, n) {
    const x = r.slice(r.length - n), m = mkt.slice(mkt.length - n); let own = 0;
    for (const v of x) if (!isNaN(v)) own++;
    if (own < Math.min(NEED.vol, n)) return null;
    if (own < n) {
      const b = betaOf(r, mkt) || 0, e = [];
      for (let i = 0; i < r.length; i++) if (!isNaN(r[i])) e.push(r[i] - b * mkt[i]);
      const mu = e.reduce((s, v) => s + v, 0) / e.length;
      for (let i = 0, k = 0; i < n; i++) if (isNaN(x[i])) x[i] = b * m[i] + e[k++ % e.length] - mu;
    }
    return { r: x, own };
  }
  // legs: [{t, n, g, w, r (LONG days)}] - one per name. mkt: the S&P 500's LONG days. dates: their dates.
  function measure(legs, mkt, dates, n) {
    const spx = mkt.slice(mkt.length - n), P = new Float64Array(n), use = [], out = [];
    for (const l of legs) {
      if (!l.w) continue;
      const x = l.r && windowOf(l.r, mkt, n);
      if (x) use.push(Object.assign({}, l, { r: x.r, own: x.own })); else out.push(l);
    }
    for (const l of use) for (let k = 0; k < n; k++) P[k] += l.w * l.r[k];
    const V = vol(P), vp = cov(P, P), gross = use.reduce((s, l) => s + Math.abs(l.w), 0);
    let sum = 0;
    for (const l of use) {
      l.sd = Math.sqrt(cov(l.r, l.r)); sum += Math.abs(l.w) * l.sd;
      l.money = gross > 0 ? Math.abs(l.w) / gross : 0;
      l.risk = vp > 1e-18 ? l.w * cov(l.r, P) / vp : 0;
    }
    const cs = cov(P, spx), vs = cov(spx, spx), lf = sum > 0 ? Math.min(1, Math.sqrt(Math.max(0, vp)) / sum) : 1;
    let wi = 0; for (let k = 1; k < n; k++) if (P[k] < P[wi]) wi = k;
    return { n, r: P, V, legs: use, out, gross, net: use.reduce((s, l) => s + l.w, 0), names: use.length,
      bad: n >= NEED.day20 ? badDay(P) : null, bad99: n >= NEED.day100 ? badDay(P, 0.01) : null,
      worst: P[wi], worstD: dates[dates.length - n + wi], left: lf, bets: lf > 0 ? 1 / lf ** 2 : use.length,
      beta: vs > 0 ? cs / vs : null, r2: vs > 0 && vp > 0 ? cs * cs / (vs * vp) : 0, young: use.filter(l => l.own < n).length };
  }
  function groupsOf(m) {
    const g = {};
    for (const l of m.legs) { const k = l.g || 'Other', o = g[k] || (g[k] = { n: k, money: 0, risk: 0 }); o.money += l.money; o.risk += l.risk; }
    return Object.values(g).sort((a, b) => b.risk - a.risk);
  }
  const corr = (a, b) => (a.sd > 0 && b.sd > 0 ? Math.sign(a.w) * Math.sign(b.w) * cov(a.r, b.r) / (a.sd * b.sd) : 0);
  // An account's own record from daily values: each day net of that day's deposit or withdrawal; days off the calendar
  // (weekends, holidays) drop out and their flows wait for the next session. bad = Bets' rule (botRiskMetrics' VaR 95 %).
  function recordOf(points, onCal) {
    const r = [], d = []; let prev = null, flow = 0, twr = 1, peak = 1, dd = 0;
    for (const p of points) {
      flow += +p.flow || 0;
      if (onCal && !onCal.has(p.d)) continue;
      if (prev != null && prev > 0 && isFinite(p.v)) {
        const x = (p.v - flow - prev) / prev; r.push(x); d.push(p.d);
        twr *= 1 + x; peak = Math.max(peak, twr); dd = Math.min(dd, twr / peak - 1);
      }
      prev = p.v; flow = 0;
    }
    return Object.assign({ days: r, dates: d, n: r.length, dd: r.length ? dd : null }, recordStats(r));
  }
  function recordStats(r) {
    if (r.length < NEED.vol) return { sd: null, bad: null };
    let bad = null;
    if (r.length >= NEED.day20) { const s = r.slice().sort((a, b) => a - b); bad = Math.max(0, -s[Math.max(0, Math.floor(0.05 * s.length) - 1)]); }
    return { sd: vol(r).sd, bad };
  }
  // Black-Scholes delta (no dividends) - a portfolio option carries no delta of its own
  function cdf(z) { const t = 1 / (1 + 0.2316419 * Math.abs(z)), p = 0.3989422804 * Math.exp(-z * z / 2) * t * (0.31938153 + t * (-0.356563782 + t * (1.781477937 + t * (-1.821255978 + t * 1.330274429)))); return z >= 0 ? 1 - p : p; }
  function bsDelta(call, S, K, years, sd, rate = 0.04) {
    if (!(S > 0 && K > 0)) return null;
    if (!(years > 0) || !(sd > 0)) return call ? (S > K ? 1 : 0) : (S < K ? -1 : 0);
    const d1 = (Math.log(S / K) + (rate + sd * sd / 2) * years) / (sd * Math.sqrt(years));
    return call ? cdf(d1) : cdf(d1) - 1;
  }
  const EPISODES = [['Financial crisis', '2008-09-12', '2008-11-20'], ['Covid crash', '2020-02-19', '2020-03-23'],
    ['2022 bear market', '2022-01-03', '2022-10-12'], ['April 2025 tariff drop', '2025-04-02', '2025-04-08']];
  function closeAt(hist, d) {            // the close on the day, or up to a week before it (another market's holiday)
    let lo = 0, hi = hist.length - 1, k = -1;
    while (lo <= hi) { const m = (lo + hi) >> 1; if (hist[m].d <= d) { k = m; lo = m + 1; } else hi = m - 1; }
    return k >= 0 && Date.parse(d) - Date.parse(hist[k].d) <= 7 * 864e5 ? hist[k].c : null;
  }
  // Today's positions through past falls. pos: [{t, w, cap (most it can lose, as a share of the book)}]
  function stress(pos, histOf, betas, spy) {
    return EPISODES.map(([n, a, b]) => {
      const s0 = closeAt(spy, a), s1 = closeAt(spy, b); if (!(s0 > 0 && s1 > 0)) return null;
      const mk = s1 / s0 - 1; let tot = 0, fb = 0, of = 0;
      for (const p of pos) {
        const h = histOf(p.t), be = betas(p.t); if (!h || !h.length) continue;
        const c0 = closeAt(h, a), c1 = c0 && closeAt(h, b); let mv;
        if (c0 > 0 && c1 > 0) mv = c1 / c0 - 1; else if (be != null) { mv = Math.max(-1, be * mk); fb++; } else continue;
        of++;
        let x = p.w * mv; if (p.cap != null) x = Math.max(x, -p.cap);
        tot += x;
      }
      return { n, a, b, spx: mk, book: tot, fb, of };
    }).filter(Boolean);
  }
  // Positions of the same name are one bet
  function mergeLegs(pos) {
    const by = new Map();
    for (const p of pos) { const o = by.get(p.t); if (o) o.w += p.w; else by.set(p.t, { t: p.t, n: p.n, g: p.g, w: p.w }); }
    return [...by.values()];
  }
  const M = { mean, cov, quantile, vol, badDay, left, returnsOn, betaOf, windowOf, measure, groupsOf, corr, recordOf, recordStats, bsDelta, closeAt, stress, mergeLegs, NEED };

  // ============================================================================================ words & helpers ===
  const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const minus = v => (v < 0 ? '\u2212' : '');
  const pct = (v, d = 1) => (v == null || !isFinite(v) ? '\u2014' : minus(+(v * 100).toFixed(d)) + Math.abs(v * 100).toFixed(d) + '%');
  const usd = v => minus(Math.round(v)) + '$' + Math.round(Math.abs(v)).toLocaleString('en-US');
  const num = v => (v < 9.95 ? v.toFixed(1) : v.toFixed(0));
  const MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  const day = (s, y = true) => { const [a, m, d] = String(s).slice(0, 10).split('-'); return a && d ? `${MON[m - 1]} ${+d}${y ? ', ' + a : ''}` : '\u2014'; };
  const plural = (n, w) => `${n} ${w}${n === 1 ? '' : 's'}`;
  const SECTOR = { 'Healthcare': 'Health care', 'Consumer Defensive': 'Staples', 'Financial Services': 'Financials', 'Financial': 'Financials', 'Basic Materials': 'Materials',
    'Consumer Cyclical': 'Discretionary', 'Communication Services': 'Communication', 'Commodities & Futures': 'Commodities' };
  const sectorName = s => SECTOR[s] || s;
  // Funds: grouped by what they hold, where the ticker says it plainly
  const FUND = { SPY: 'Broad market', VOO: 'Broad market', IVV: 'Broad market', VTI: 'Broad market', DIA: 'Broad market', IWM: 'Broad market', XLK: 'Technology', VGT: 'Technology', QQQ: 'Technology', SMH: 'Technology', SOXX: 'Technology', XLF: 'Financials', KRE: 'Financials', XLE: 'Energy', XOP: 'Energy', XLV: 'Health care', XBI: 'Health care', IBB: 'Health care', XLI: 'Industrials', JETS: 'Industrials',
    XLY: 'Discretionary', XLP: 'Staples', XLB: 'Materials', XLC: 'Communication', XLU: 'Utilities', XLRE: 'Real estate', VNQ: 'Real estate', TLT: 'Bonds', IEF: 'Bonds', SHY: 'Bonds', AGG: 'Bonds', BND: 'Bonds', LQD: 'Bonds', HYG: 'Bonds', JNK: 'Bonds', TIP: 'Bonds', BIL: 'Bonds', SGOV: 'Bonds',
    GLD: 'Metals', IAU: 'Metals', SLV: 'Metals', GDX: 'Metals', ZSL: 'Metals', USO: 'Commodities', DBC: 'Commodities', IBIT: 'Crypto', FBTC: 'Crypto' };
  function shortName(n, t) {
    const fund = /\b(ETF|ETN|Fund|SPDR)\b/.test(String(n || ''));
    if (fund) {
      const f = String(n).replace(/^(State Street|SPDR|iShares|Vanguard|ProShares|Invesco|Direxion( Daily)?|VanEck|Schwab|Global X|WisdomTree|First Trust)\s+/i, '').replace(/\b(Select Sector|SPDR|ETF|ETN|Trust|Fund|Shares)\b/g, '').replace(/\s+/g, ' ').trim();
      if (f) return (f.length > 25 ? f.slice(0, 24).trim() + '\u2026' : f) + ' fund';
    }
    const s = String(n || '').replace(/^The /, '').replace(/\s*\(.*?\)\s*/g, ' ')
      .replace(/,?\s+(Inc|Incorporated|Corp|Corporation|Company|Co|plc|PLC|Ltd|Limited|N\.?V|S\.?A|AG|SE|Holdings?|Group|Common Stock|ADR|L\.?P)\.?(?=$|[\s,]).*$/, '').replace(/(\s+and|[,&\s])+$/, '').trim();
    return s ? (s.length > 26 ? s.slice(0, 25).trim() + '\u2026' : s) : t;
  }
  const $ = id => document.getElementById(id);
  const g = (n, ...a) => { try { const f = window[n]; return typeof f === 'function' ? f(...a) : undefined; } catch (e) { return undefined; } };
  const owner = () => g('isOwnerDevice') === true;
  const rowOf = t => g('getStockbookRow', t) || null;
  const wait = ms => new Promise(r => setTimeout(r, ms));
  async function until(ok, ms) { const end = Date.now() + ms; while (!ok()) { if (Date.now() > end) return false; await wait(250); } return true; }

  // ================================================================================================== prices ===
  const H = {}, RET = {}, BETA = {};                              // ticker -> closes in dollars, LONG daily moves, beta
  let CAL = null;                                                 // {dates (LONG + 1), mkt, set}
  async function closesUsd(t) {
    if (H[t]) return H[t];
    let h = []; try { h = (await window.VChart.fetchDaily(t)) || []; } catch (e) {}
    // another currency: each close at its own day's rate (a constant factor like pence doesn't change a move)
    const row = rowOf(t); if (row) g('ensureRowNormalized', row);
    const ccy = row && row._localCurrency;
    if (h.length && ccy && ccy !== 'USD' && ccy !== 'USX') {
      let fx = null; try { fx = await window.fxHistoryUsdPer(ccy); } catch (e) {}
      if (fx && fx.length) { let i = 0, v = null; h = h.map(b => { while (i < fx.length && fx[i].d <= b.d) v = fx[i++].v; return v ? { d: b.d, c: b.c * v } : null; }).filter(Boolean); }
    }
    if (h.length) H[t] = h;                                       // a failed read is tried again next time
    return h;
  }
  async function calendar() {
    if (CAL) return CAL;
    const h = await closesUsd('SPY'); if (h.length <= LONG) return null;
    const dates = h.slice(-(LONG + 1)).map(b => b.d);
    return (CAL = { dates, mkt: returnsOn(h, dates).r, set: new Set(h.map(b => b.d)), spy: h });
  }
  async function readCloses(tickers, step) {
    let done = 0; const q = [...new Set(tickers)], n = q.length;
    await Promise.all(Array.from({ length: 8 }, async () => {
      while (q.length) {
        const t = q.shift(), h = await closesUsd(t);
        if (h.length && !RET[t]) { RET[t] = returnsOn(h, CAL.dates).r; BETA[t] = betaOf(RET[t], CAL.mkt); }
        if (step) step(++done, n);
      }
    }));
  }
  const measured = t => !!RET[t] && Array.from(RET[t].slice(-NEED.vol)).every(x => !isNaN(x));
  function groupOf(t, sector) {
    if (FUND[t]) return FUND[t];
    const row = rowOf(t), s = sector && sector !== 'Unknown' ? sector : row && row.sector;
    if (/^(etf|etfs|fund|funds)$/i.test(s || '')) return 'Funds';
    if (s && s !== 'Unknown') return sectorName(s);
    return { etf: 'Funds', mutual: 'Funds', crypto: 'Crypto', future: 'Commodities', fx: 'Currencies', index: 'Indexes' }[g('classifyAsset', t)] || 'Other';
  }

  // =================================================================================================== books ===
  // A book: {name, sub, lock, state: 'idle' | 'load' | 'ready' | 'wait' | 'empty', msg, pos [{t, n, g, w, cap}], eq, rec, stress}
  const BOOK = {
    val: { name: 'VAL', sub: 'The bot', state: 'idle' },
    quant: { name: 'Quant', sub: 'The second bot', lock: 1, state: 'idle' },
    idx: { name: 'GoodGlobe Index', sub: 'Every live member', lock: 1, state: 'idle' },
    prt: { name: 'Your portfolio', sub: 'What this device holds', lock: 1, state: 'idle' },
  };
  const S = { book: 'val', n: 252, by: 'g', host: null };
  const cache = {};
  function get(k) {
    const b = BOOK[k], id = k + S.n;
    return cache[id] && cache[id].v === b.v ? cache[id].m : (cache[id] = { v: b.v, m: measure(legsOf(b.pos), CAL.mkt, CAL.dates, S.n) }).m;
  }
  const legsOf = pos => mergeLegs(pos).map(l => Object.assign(l, { r: RET[l.t] || null }));
  const setMsg = (b, msg) => { b.msg = msg; const e = $('rk-msg-' + b.k); if (e) e.textContent = msg; };
  for (const k in BOOK) BOOK[k].k = k;

  async function open(k, build) {
    const b = BOOK[k];
    if (b.lock && !owner()) { if (b.pos || b.rec) for (const x of ['pos', 'rec', 'stress', 'eq', 'note']) delete b[x]; b.state = 'idle'; return; }
    if (b.busy) return;
    b.busy = true; if (b.state !== 'ready') { b.state = 'load'; b.msg = 'Reading prices'; }
    try {
      if (!await until(() => window.VChart && window.VChart.fetchDaily, 15000) || !await calendar()) { b.state = 'wait'; b.msg = 'The price files can\u2019t be read right now. Open the tab again in a minute.'; return; }
      // sectors, currencies and live prices come from the Stock Book's rows
      await until(() => !!rowOf('AAPL'), 12000);
      await build(b);
    } catch (e) { console.warn('[risk]', k, e); if (b.state !== 'ready') { b.state = 'wait'; b.msg = 'This book couldn\u2019t be read. Open the tab again in a minute.'; } }
    finally { b.busy = false; b.v = (b.v || 0) + 1; paint(k); }
  }
  async function fill(b, pos, eq) {
    await readCloses(pos.map(p => p.t), (i, n) => setMsg(b, `Reading daily closes, ${i} of ${n} names`));
    if (b.lock && !owner()) return false;                          // signed out while it read
    b.pos = pos; b.eq = eq || null;
    b.stress = stress(pos.filter(p => RET[p.t]), t => H[t], t => BETA[t], CAL.spy);
    b.state = pos.some(p => RET[p.t]) ? 'ready' : 'empty';
    if (b.state === 'empty') b.msg = 'No daily closes for anything it holds yet.';
    return b.state === 'ready';
  }

  // ---- VAL: the bot's journal. Options count at their delta when opened and can't lose more than they're worth
  function botPositions(bets, eq, priceOf) {
    const out = [];
    for (const b of bets) {
      if (!b || b.status !== 'open') continue;
      const lev = b.instrument === 'leveraged_etf', t = String((lev && b.markTicker) || b.ticker || '').toUpperCase(); let px = priceOf(t);
      if (px / b.entryPrice > 50 && px / b.entryPrice < 200) px /= 100;        // quoted in cents (cotton), booked in dollars
      const p = { t, n: shortName(b.name, t), g: groupOf(t, b.sector) };
      if (b.instrument === 'option' || b.optionType) {
        const n = 100 * (+b.optionContracts || 1), mark = Math.abs(+(b.optionMark != null ? b.optionMark : b.optionPremium) || 0), de = +b.optionDelta;
        if (!isFinite(de) || b.optionDelta == null || !(px > 0)) { out.push(Object.assign(p, { w: 0, opt: 1, no: 'no delta' })); continue; }
        const most = b.optionCredit ? Math.max(0, (+b.optionWidth || 0) - mark) : mark;
        out.push(Object.assign(p, { w: n * de * px / eq, cap: b.optionCredit && !(+b.optionWidth > 0) ? null : n * most / eq, opt: 1 }));
      } else out.push(Object.assign(p, { w: (lev || b.direction !== 'short' ? 1 : -1) * (+b.shares || 0) * (lev ? 1 : +b.leverage || 1) * (px || 0) / eq }));   // z350: a leveraged ETF's own closes already carry its leverage
    }
    return out;
  }
  const lastUsd = t => { const h = H[t]; return h && h.length ? h[h.length - 1].c * usdFactor(t) : null; };
  function usdFactor(t) { const row = rowOf(t), c = row && row._localCurrency; return c && c !== 'USD' && c !== 'USX' ? 1 : g('_botUsdFactor', t) || 1; }   // closesUsd already converted a foreign currency
  async function openVal(b) {
    const bets = () => ((g('loadBotState') || {}).bets || []);
    if (!bets().length) { setMsg(b, 'Reading the bot\u2019s journal'); try { if (window.BotMirror) window.BotMirror.sync('risk'); } catch (e) {} await until(() => bets().length > 0, 20000); }
    const held = bets().filter(x => x.status === 'open');
    if (!held.length) { b.state = 'empty'; b.msg = bets().length ? 'It holds nothing right now.' : 'The bot\u2019s journal can\u2019t be read right now.'; return; }
    const tk = x => String((x.instrument === 'leveraged_etf' && x.markTicker) || x.ticker || '').toUpperCase();
    await readCloses(held.map(tk), (i, n) => setMsg(b, `Reading daily closes, ${i} of ${n} names`));
    const bk = g('botBookValue'), eq = bk ? bk.cash + bk.openMarketValue : null;
    if (!(eq > 0)) throw new Error('no book value');
    const live = t => { const p = g('_botPriceOf', t); return p > 0 ? +p : lastUsd(t); };
    if (await fill(b, botPositions(held, eq, live), eq)) { b.count = held.length; b.limits = botLimits(); }
    if (!b.rec || Date.now() - b.recAt > 6e5) valRecord(b);        // after the first draw: every past trade's closes
  }
  async function valRecord(b) {
    b.recAt = Date.now(); if (!b.rec) b.recMsg = 'Reading its own record';
    try { await g('loadBotPriceHistories'); } catch (e) {}
    await until(() => { try { return !_botClosesLoading && Object.keys(_botCloseCache).length > 0; } catch (e) { return false; } }, 60000);
    const r = g('botRiskMetrics'), pts = (g('_botDailySeries') || []).map(p => ({ d: p.date, v: p.value, flow: p.flow }));
    if (!r || !r.closesIn || pts.length < 2) { b.recMsg = 'Its own record can\u2019t be read right now'; return paint('val'); }
    const rec = recordOf(pts, null);                               // Bets' own days, its own figures
    b.rec = Object.assign(rec, { sd: rec.n >= NEED.vol ? r.annVol : null, bad: rec.n >= NEED.day20 && r.var95 != null ? Math.max(0, -r.var95) : null, sharpe: r.sharpe, from: pts[0].d });
    b.recMsg = null; b.v++; paint('val');
  }
  function botLimits() {
    let i = null; try { i = JSON.parse(localStorage.getItem('valuatio.bot.mirror.v1') || 'null'); } catch (e) {}
    const R = i && i.risk, L = R && R.limits; if (!L) return null;
    const sec = Object.entries(R.bySector || {}).filter(([k]) => k !== 'Unknown').sort((a, z) => Math.abs(z[1]) - Math.abs(a[1])), over = R.overSectorCap || [];
    const list = (over.length ? sec.filter(([k]) => over.includes(k)) : sec.slice(0, 1)).map(([k, v]) => [`${sectorName(k)}, ${v < 0 ? 'shorts minus longs' : 'longs minus shorts'}`, Math.abs(v), L.sectorCap]);
    // the bot's own readings, by the bot's own rules (TRAPP2-BOT pipeline/risk_book.py) - the caps are held against these, not against this page's sums
    list.push(['Shares held, long plus short', R.gross, L.grossCap], ['Market lean, net beta', Math.abs(R.netBeta), (L.netBetaCap || {})[R.dialedIn ? 'dialedIn' : 'notDialedIn']], ['Options at risk', R.optionRisk, L.optionBookCap]);
    return { at: R.at, dd: R.drawdown || {}, halted: R.halted, list: list.filter(x => isFinite(x[1]) && x[2] > 0) };
  }

  // ---- GoodGlobe Index: every live member the same size, shorts in reverse
  async function openIdx(b) {
    const s = await window.VChart.indexDaily(), live = (s.members || []).filter(m => !m.exit);
    if (!live.length) { b.state = 'empty'; b.msg = 'No live members on this device. Sign in under Data Sources to bring them in.'; return; }
    const pos = live.map(m => { const t = String(m.ticker).toUpperCase(), row = rowOf(t); return { t, n: shortName(row && row.name, t), g: groupOf(t), w: m.dir / live.length }; });
    b.rec = Object.assign(recordOf(s.points.map(p => ({ d: p.t, v: p.v })), CAL.set), { from: s.inception });
    b.sub = `${plural(live.length, 'live member')}, equal weight`;
    // when half of today's members had joined: the record before that is mostly another list
    const j = live.map(m => m.join).sort(), half = j[Math.floor((j.length - 1) / 2)];
    b.note = Date.parse(half) - Date.parse(s.inception) > 14 * 864e5
      ? `Every member counts the same, and a short member counts in reverse. ${j.filter(d => d >= half).length} of today\u2019s ${j.length} members joined on ${day(half)} or later, so the older part of its record describes a different list.`
      : 'Every member counts the same, and a short member counts in reverse.';
    await fill(b, pos);
  }

  // ---- Your portfolio: this device's holdings and cash, valued as the Portfolio tab does (net equity)
  const OCC = /^([A-Z.]+)(\d{2})(\d{2})(\d{2})([CP])(\d{8})$/;
  function portfolioPositions(entries, cash, priceOf, today) {
    const ACTIVE = ['Long', 'Short', 'Buy to open', 'Sell to open']; let eq = +cash || 0; const raw = [];
    for (const e of entries) {
      if (!ACTIVE.includes(e.position) || !(+e.qty > 0)) continue;
      const T = String(e.ticker || '').toUpperCase(), dir = e.position === 'Short' || e.position === 'Sell to open' ? -1 : 1, mult = +(g('positionMultiplier', e) || 1), o = OCC.exec(T);
      const px = priceOf(T) || +e.costBasis || 0, val = dir * e.qty * px * mult; eq += val;
      if (o) raw.push({ t: o[1], opt: { call: o[5] === 'C', K: +o[6] / 1000, exp: `20${o[2]}-${o[3]}-${o[4]}` }, dir, q: e.qty * mult, val });
      else raw.push({ t: T, val });
    }
    if (!(eq > 0)) return { eq, pos: [] };
    return { eq, pos: raw.map(p => {
      const row = rowOf(p.t), o = { t: p.t, n: shortName(row && row.name, p.t), g: groupOf(p.t) };
      if (!p.opt) return Object.assign(o, { w: p.val / eq });
      const S0 = priceOf(p.t), r = RET[p.t], sd = r ? vol(Array.from(r.slice(-252)).filter(x => !isNaN(x))).sd : null;
      const de = S0 && sd ? bsDelta(p.opt.call, S0, p.opt.K, (Date.parse(p.opt.exp) - Date.parse(today)) / 864e5 / 365, sd) : null;
      return Object.assign(o, { opt: 1, est: 1, w: de == null ? 0 : p.dir * de * p.q * S0 / eq, cap: p.dir > 0 ? Math.abs(p.val) / eq : null, no: de == null ? 'no delta' : undefined });
    }) };
  }
  async function openPrt(b) {
    const entries = g('loadPortfolio') || [], cash = g('getCashPosition') || 0, today = CAL.dates[CAL.dates.length - 1];
    const under = entries.filter(e => +e.qty > 0).map(e => { const T = String(e.ticker || '').toUpperCase(), o = OCC.exec(T); return o ? o[1] : T; });
    const price = t => { const row = rowOf(t); if (row) g('ensureRowNormalized', row); return row && +row.price > 0 ? +row.price : lastUsd(t); };
    if (!under.length) { b.state = 'empty'; b.msg = 'No holdings on this device. Sign in under Data Sources to bring them in.'; return; }
    await readCloses(under, (i, n) => setMsg(b, `Reading daily closes, ${i} of ${n} names`));
    const x = portfolioPositions(entries, cash, price, today);
    if (!x.pos.length) { b.state = 'empty'; b.msg = 'Nothing held right now.'; return; }
    const c = Math.max(0, cash) / x.eq; b.sub = c >= 0.005 ? `${pct(c, 0)} in cash` : 'Fully invested';
    try {
      const s = await window.VChart.accountSeries();
      if (s && s.points) { b.rec = Object.assign(recordOf(s.points.map(p => ({ d: p.t, v: p.v, flow: p.flow })), CAL.set), { from: s.points[0].t }); }
    } catch (e) { console.warn('[risk] ledger', e); }
    b.note = b.rec && b.rec.n ? `Its own record runs from ${day(b.rec.from)}, with deposits and withdrawals taken out. Today\u2019s holdings are replayed on their own, because the mix has changed along the way.` : 'Today\u2019s holdings are replayed on their own. There\u2019s no account record on this device yet.';
    await fill(b, x.pos, x.eq);
  }

  // ---- Quant: flat every night, so there is no book to replay; it needs days of its own
  async function openQuant(b) {
    const raw = typeof GH_RAW !== 'undefined' ? GH_RAW : 'https://raw.githubusercontent.com/TheMostLocal';
    const j = async f => { try { const r = await fetch(`${raw}/TRAPP2-QUANT/main/data/quant/${f}`, { cache: 'no-cache' }); return r.ok ? await r.json() : null; } catch (e) { return null; } };
    const [sum, op] = await Promise.all([j('summary.json'), j('open.json')]);
    b.state = 'wait';
    if (!sum) { b.msg = 'Its results can\u2019t be read right now.'; return; }
    const now = op && Array.isArray(op.positions) ? op.positions.length : 0;
    b.msg = `Nothing to measure yet. It has ${plural((sum.live && sum.live.n) || 0, 'live paper trade')} and ${now ? `sells all ${plural(now, 'position')} before the close` : 'holds nothing overnight'}. It needs ${NEED.vol} trading days of its own first.`;
  }

  // ================================================================================================== charts ===
  const width = el => (el && el.clientWidth) || 640;
  const phone = () => window.innerWidth < 600;
  const niceStep = span => [0.0005, 0.001, 0.002, 0.0025, 0.005, 0.01, 0.02, 0.05].find(s => span / s <= 46) || 0.1;
  function drawDays(el, m, rec, name) {
    if (!el) return;
    const last = rec && rec.n >= 5 ? rec.days.slice(-40) : [], W = width(el), hi = (Math.max(0.0005, ...Array.from(m.r, Math.abs), ...last.map(Math.abs))) * 1.04, st = niceStep(hi * 2), off = m.bad || 0, H1 = 210, top = 34;
    const x = v => W / 2 + v / hi * (W / 2 - 4), bin = v => Math.floor((v + off) / st + 1e-9), cnt = {};
    for (const v of m.r) { const b = bin(v); cnt[b] = (cnt[b] || 0) + 1; }
    const mx = Math.max(...Object.values(cnt)), bw = Math.max(1, x(st) - x(0) - (W > 500 ? 2 : 1));
    let s = '';
    for (const b in cnt) {
      const c = cnt[b], h = Math.max(2, c / mx * (H1 - top)), l = (+b) * st - off, r = Math.min(3, bw / 2, h), x0 = x(l) + 0.5, y0 = H1 - h, tail = m.bad != null && +b < 0;
      s += `<path d="M${x0.toFixed(1)} ${H1}V${(y0 + r).toFixed(1)}q0 ${-r} ${r} ${-r}H${(x0 + bw - r).toFixed(1)}q${r} 0 ${r} ${r}V${H1}Z" class="rk-fnow" opacity="${tail || m.bad == null ? 1 : 0.42}" data-tip="${c} of ${m.n} days between ${pct(l, 2)} and ${pct(l + st, 2)}"/>`;
    }
    if (m.bad != null) { const xv = x(-m.bad).toFixed(1); s += `<line x1="${xv}" x2="${xv}" y1="${top - 12}" y2="${H1}" class="rk-sink" stroke-width="1.5"/><text class="rk-hi" x="${xv - 8}" y="${top - 2}" text-anchor="end">1 day in 20: ${pct(-m.bad)}</text>`; }
    s += `<line x1="0" x2="${W}" y1="${H1}" y2="${H1}" class="rk-srule"/>`;
    const tk = [0.002, 0.005, 0.01, 0.02, 0.05, 0.1].find(t => hi / t <= 4) || 0.2;
    for (let k = -Math.floor(hi / tk); k * tk <= hi; k++) s += `<text x="${x(k * tk).toFixed(1)}" y="${H1 + 19}" text-anchor="middle">${k ? pct(k * tk, tk < 0.01 ? 1 : 0) : '0%'}</text>`;
    let H2 = H1 + 26;
    if (last.length) {                                             // the account's own days on the same axis
      const rd = W > 500 ? 5 : 4, dst = Math.max(st, rd * 2.3 / (W / 2 - 4) * hi), db = v => Math.floor((v + off) / dst + 1e-9), dots = {};
      for (const v of last) (dots[db(v)] || (dots[db(v)] = [])).push(v);
      const deep = Math.max(...Object.values(dots).map(a => a.length)); H2 = H1 + 64 + deep * rd * 2.3;
      s += `<text class="rk-hi" x="0" y="${H1 + 50}">${esc(name)}, its last ${last.length} real days</text>`;
      for (const b in dots) dots[b].forEach((v, i) => { s += `<circle cx="${x((+b + 0.5) * dst - off).toFixed(1)}" cy="${(H2 - 6 - i * rd * 2.3).toFixed(1)}" r="${rd}" class="rk-frec" data-tip="${pct(v, 2)} in one day"/>`; });
      s += `<line x1="0" x2="${W}" y1="${H2}" y2="${H2}" class="rk-srule"/>`; H2 += 4;
    }
    el.setAttribute('height', H2); el.setAttribute('viewBox', `0 0 ${W} ${H2}`); el.innerHTML = s;
  }
  function drawCurve(el, m, name, ghost) {
    if (!el) return;
    const W = width(el), Ht = Math.max(270, Math.min(390, W * 0.7)), l = 42, r = 78, t = 14, b = 46, N = Math.max(25, Math.ceil((m.names + 3) / 5) * 5);
    const x = n => l + (n - 1) / (N - 1) * (W - l - r), y = v => t + (1 - v) * (Ht - t - b), jump = Math.ceil(N / (W < 460 ? 5 : 9) / 5) * 5;
    let s = '';
    for (const v of [0, 0.25, 0.5, 0.75, 1]) s += `<line x1="${l}" x2="${W - r}" y1="${y(v)}" y2="${y(v)}" class="rk-srule"/><text x="${l - 8}" y="${y(v) + 4}" text-anchor="end">${v * 100}%</text>`;
    for (let n = 0; n <= N; n += jump) s += `<text x="${x(n || 1).toFixed(1)}" y="${Ht - b + 19}" text-anchor="middle">${n || 1}</text>`;
    s += `<text x="${(l + W - r) / 2}" y="${Ht - 6}" text-anchor="middle">Names in the book</text>`;
    for (const rho of [0.6, 0.4, 0.2, 0]) {                         // the formula itself at every tenth of a name: nothing between points to ripple
      let d = ''; for (let i = 0; i <= (N - 1) * 10; i++) { const n = 1 + i / 10; d += (d ? 'L' : 'M') + x(n).toFixed(1) + ' ' + y(left(n, rho)).toFixed(1); }
      s += `<path d="${d}" fill="none" class="${rho ? 'rk-sspx' : 'rk-sink'}" stroke-width="${rho ? 1.25 : 2}"/><text x="${W - r + 8}" y="${(y(left(N, rho)) + 4).toFixed(1)}"${rho ? '' : ' class="rk-hi"'}>${rho ? rho * 100 + '% alike' : 'Unrelated'}</text>`;
    }
    if (m.names) {
      const px = x(m.names), py = y(m.left), bx = x(Math.min(m.names, m.bets)), end = px > (l + W - r) / 2;
      if (ghost && ghost.names) s += `<circle cx="${x(Math.min(N, ghost.names)).toFixed(1)}" cy="${y(ghost.left).toFixed(1)}" r="6" class="rk-fbg rk-sspx" stroke-width="2.5" data-tip="Where you started: ${pct(ghost.left, 0)} of the risk left"/>`;
      if (m.names > 1) s += `<line x1="${bx.toFixed(1)}" x2="${px.toFixed(1)}" y1="${py.toFixed(1)}" y2="${py.toFixed(1)}" class="rk-snow" stroke-width="1.5" stroke-dasharray="4 4"/><circle cx="${bx.toFixed(1)}" cy="${py.toFixed(1)}" r="5" class="rk-fbg rk-snow" stroke-width="2"/><text class="rk-hi rk-halo" x="${(bx + 2).toFixed(1)}" y="${(py - 12).toFixed(1)}">Same as ${num(m.bets)} unrelated bets</text>`;
      s += `<circle cx="${px.toFixed(1)}" cy="${py.toFixed(1)}" r="8" class="rk-fnow rk-sbg" stroke-width="2" data-tip="${plural(m.names, 'name')}, ${pct(m.left, 0)} of the risk left"/>`;
      if (W >= 460 || !end) s += `<text class="rk-hi rk-halo" x="${px.toFixed(1)}" y="${(py + 25).toFixed(1)}" text-anchor="${end ? 'end' : 'start'}">${esc(name)}, ${plural(m.names, 'name')}</text>`;
    }
    el.setAttribute('height', Ht); el.setAttribute('viewBox', `0 0 ${W} ${Ht}`); el.innerHTML = s;
  }
  function sourceBars(m, by) {
    let a = by === 'g' ? groupsOf(m) : [...m.legs].sort((p, q) => q.risk - p.risk);
    if (by === 'g' && a.length > 9) { const rest = a.slice(7), add = k => rest.reduce((s, o) => s + o[k], 0); a = [...a.slice(0, 7), { n: `${rest.length} more groups`, money: add('money'), risk: add('risk') }]; }
    const list = a.length > 11 ? [...a.slice(0, 8), ...a.slice(-3)] : a, mx = Math.max(1e-9, ...list.flatMap(o => [o.money, Math.abs(o.risk)]));
    return `<div class="rk-key"><span><i class="rk-m"></i>Share of the money in positions</span><span><i class="rk-r"></i>Share of the risk</span>${list.some(o => o.risk < -0.0005) ? '<span><i class="rk-h"></i>Lowers the risk</span>' : ''}</div>`
      + list.map(o => { const n = by === 'g' ? o.n : `${o.n}${o.w < 0 ? ', short' : ''}`; return `<div class="rk-br" data-tip="${esc(o.t ? o.t + ', ' : '')}${esc(o.n)}: ${pct(o.money)} of the money in positions, ${pct(o.risk)} of the risk"><span>${esc(n)}</span><span class="rk-bars"><i class="rk-m" style="width:${(o.money / mx * 100).toFixed(1)}%"></i><i class="${o.risk < 0 ? 'rk-h' : 'rk-r'}" style="width:${(Math.abs(o.risk) / mx * 100).toFixed(1)}%"></i></span><small>${pct(o.money, 0)}</small><b>${pct(o.risk, 0)}</b></div>`; }).join('')
      + (a.length > 11 ? `<p class="rk-sub rk-fine">The 8 that add the most and the 3 that offset the most, of ${a.length}.</p>` : '');
  }
  function pairs(m, k) {
    const a = [...m.legs].sort((p, q) => q.risk - p.risk).slice(0, k); let best = null;
    const c = a.map((p, i) => a.map((q, j) => { const v = i === j ? 1 : corr(p, q); if (i < j && (!best || v > best.v)) best = { v, a: p.n, b: q.n }; return v; }));
    return { a, c, best };
  }
  function gridHtml({ a, c }) {
    const col = v => `background:color-mix(in srgb,var(${v < 0 ? '--rk-rec' : '--rk-now'}) ${Math.round(Math.min(1, Math.abs(v)) * 92)}%,var(--bg-card));color:${Math.abs(v) > 0.72 ? 'var(--rk-hot)' : 'var(--ink)'}`;
    return `<div class="rk-grid" style="grid-template-columns:58px repeat(${a.length},minmax(0,1fr))"><span></span>${a.map(p => `<span class="rk-gt">${esc(p.t)}</span>`).join('')}${a.map((p, i) => `<span class="rk-gl">${esc(p.t)}</span>` + a.map((q, j) => (i === j ? '<span class="rk-gd"></span>' : `<span style="${col(c[i][j])}" data-tip="${esc(p.n)} and ${esc(q.n)}: ${pct(c[i][j], 0)}, measured over the last ${WIN[S.n]}">${(c[i][j] * 100).toFixed(0).replace(/^-0$/, '0').replace('-', '\u2212')}</span>`)).join('')).join('')}</div>`;
  }
  function stressHtml(st) {
    const mx = Math.max(0.45, ...st.map(e => Math.abs(e.book)), ...st.map(e => Math.abs(e.spx))), bar = (v, c, t) => `<div class="rk-b"><i class="${c}" style="width:${(Math.abs(v) / mx * 62).toFixed(1)}%"></i><span>${t}</span></div>`;
    return st.map(e => `<div class="rk-st"><div><b>${e.n}</b><small>${day(e.a, e.a.slice(0, 4) !== e.b.slice(0, 4))} to ${day(e.b)}</small></div><div>${bar(e.book, e.book > 0 ? 'rk-h' : 'rk-r', `<b>${e.book > 0 ? '+' : ''}${pct(e.book)}</b> this book`)}${bar(e.spx, 'rk-m', `${pct(e.spx)} S&amp;P 500`)}</div></div>`).join('');
  }

  // ==================================================================================================== pages ===
  const vis = () => Object.keys(BOOK).filter(k => !(BOOK[k].lock && !owner()));
  function drawRows() {
    if (!$('rk-rows')) return;
    const me = owner(), ready = vis().filter(k => BOOK[k].state === 'ready'), spx = CAL ? vol(CAL.mkt.slice(-S.n)).sd : null;
    const top = Math.max(0.15, spx || 0, ...ready.flatMap(k => [get(k).V.hi, (BOOK[k].rec && BOOK[k].rec.sd) || 0])), max = Math.ceil(top * 100 / 5 + 0.2) * 5, x = v => (v * 10000 / max).toFixed(2) + '%', step = max > 60 ? 20 : max > 25 ? 10 : 5;
    $('rk-scale').innerHTML = spx ? `<div class="rk-axis"><span class="rk-asp" style="left:${x(spx)}">S&amp;P 500 ${pct(spx)}</span>${Array.from({ length: Math.floor(max / step) + 1 }, (_, i) => `<span style="left:${x(i * step / 100)}">${i * step}%</span>`).join('')}</div>` : '';
    const nm = (a, b) => `<span class="rk-nm"><b>${a}</b><small>${b}</small></span>`;
    $('rk-rows').innerHTML = Object.keys(BOOK).map(k => {
      const b = BOOK[k];
      if (b.lock && !me) return `<button type="button" class="rk-row rk-wide" disabled>${nm(b.name, 'Private')}<span class="rk-msg">Opens only with the key</span></button>`;
      if (b.state !== 'ready') return `<button type="button" class="rk-row rk-wide" disabled>${nm(b.name, b.sub)}<span class="rk-msg" id="rk-msg-${k}" role="status">${esc(b.msg || 'Reading prices')}</span></button>`;
      const m = get(k), a = m.V.sd, c = b.rec && b.rec.sd;
      return `<button type="button" class="rk-row" id="rk-row-${k}" data-book="${k}" aria-current="${S.book === k}">${nm(b.name, k === 'val' ? `The bot, ${plural(b.count, 'paper position')}` : esc(b.sub))}
        <span class="rk-track"><i class="rk-tsp" style="left:${x(spx)}"></i>${c ? `<i class="rk-span" style="left:${x(Math.min(a, c))};width:${x(Math.abs(a - c))}"></i><i class="rk-dot rk-drec" style="left:${x(c)}" data-tip="${b.name}, its own record: ${pct(c)} a year over ${b.rec.n} days"></i>` : ''}<i class="rk-dot rk-dnow" style="left:${x(a)}" data-tip="Today\u2019s holdings over the last ${WIN[S.n]}: ${pct(a)}, likely between ${pct(m.V.lo)} and ${pct(m.V.hi)}"></i></span>
        <span class="rk-vl"><b>${pct(a)}</b><small>${c ? `record ${pct(c)}` : b.recMsg ? 'reading its record' : b.rec && b.rec.n ? `record too short` : 'no record yet'}</small></span></button>`;
    }).join('') + `<button type="button" class="rk-row rk-wide" id="rk-row-build" data-book="build" aria-current="${S.book === 'build'}">${nm('Build your own', 'Start from any book, or from nothing')}<span class="rk-msg">Change the weights and see the risk move.</span></button>`;
  }
  function headline(k, m, b) {
    const spx = vol(CAL.mkt.slice(-S.n)).sd, q = m.V.sd / spx;
    if (k === 'val' && b.rec && b.rec.sd && m.V.sd > 0) {
      const x = b.rec.sd / m.V.sd, why = `Its record counts every trade since ${day(b.rec.from)}, most of them closed now. What it holds today is measured on its own, so the page shows both and never blends them.`;
      if (x > 1.15) return [`VAL\u2019s account has swung ${x.toFixed(1)} times as hard as its positions today would`, why];
      if (x < 0.87) return [`VAL\u2019s positions today would swing ${(1 / x).toFixed(1)} times as hard as its account has`, why];
      return ['VAL\u2019s positions today swing about as much as its account has', why];
    }
    const w = q < 0.85 ? `${Math.round((1 - q) * 100)}% less than` : q > 1.15 ? `${Math.round((q - 1) * 100)}% more than` : 'about as much as';
    return [`${{ val: 'VAL\u2019s positions today swing', idx: 'The index swings', prt: 'Your portfolio swings' }[k]} ${w} the S&P 500`, b.note || ''];
  }
  // z361 (SR-227): under the floor the slope isn't a beta, but that is a finding (the market hardly moves this book), not a
  // failed reading - and a small share is never printed as 0 %. 'No reading' is left for a book that didn't move at all
  function betaFact(m) {
    if (m.beta == null || !(m.V.sd > 1e-9)) return ['No reading', 'its value didn\u2019t move in these days', 1];
    if (m.r2 < R2_FLOOR) return ['Almost no link', `the market explains ${m.r2 < 0.01 ? 'under 1%' : pct(m.r2, 0)} of its moves over the last ${WIN[m.n]}`, 1];
    return [m.beta.toFixed(2), `market explains ${pct(m.r2, 0)} of its moves`, 0];
  }
  function drawBook() {
    const k = S.book, b = BOOK[k], el = $('rk-book'); if (!el) return;
    if (!b || b.state !== 'ready' || (b.lock && !owner())) { el.innerHTML = `<section class="rk-open"><p class="rk-why" role="status">${!b || b.state === 'load' || b.state === 'idle' ? 'Reading prices. The first open takes a few seconds.' : esc(b.msg || 'Pick a book above to open it.')}</p></section>`; return; }
    const m = get(k), rec = b.rec;
    if (!m.names) { el.innerHTML = `<section class="rk-open"><h2>${b.name} can\u2019t be measured yet</h2><p class="rk-why">None of its holdings has ${NEED.vol} days of closes.</p></section>`; return; }
    const [h, why] = headline(k, m, b), kinds = new Set(m.legs.map(l => l.g)).size, gr = kinds > 1 ? groupsOf(m)[0] : [...m.legs].sort((x, y) => y.risk - x.risk)[0], P = pairs(m, Math.min(phone() ? 6 : 8, m.names)), cv = b.stress.find(e => e.n === 'Covid crash'), eq = b.eq, be = betaFact(m);
    const money = v => (eq ? usd(v * eq) : pct(v)), big = (c, t, v, sub, no) => `<div class="rk-big"><span class="${c}">${t}</span>${v == null ? `<b class="rk-no">Too few days</b><span>${no}</span>` : `<b>${money(-v)}</b><span>${sub}</span>`}</div>`;
    const miss = [...new Set(b.pos.filter(p => p.no || !RET[p.t] || m.out.some(o => o.t === p.t)).map(p => p.n))], gone = b.pos.filter(p => !RET[p.t] || p.no).reduce((s, p) => s + Math.abs(p.w), 0), all = b.pos.reduce((s, p) => s + Math.abs(p.w), 0);
    const L = b.limits, over = L ? L.list.filter(x => x[1] > x[2]).length : 0, asOf = day(CAL.dates[CAL.dates.length - 1]);
    el.innerHTML = `
    <section class="rk-open"><span class="rk-tag">Closes through ${asOf}</span><h2>${esc(h)}</h2><p class="rk-why">${esc(why)}</p>
      <div class="rk-day"><div class="rk-bigs">
        ${big('rk-c1', 'Bad day, 1 in 20, holdings today', m.bad, eq ? `${pct(-m.bad)} of the account, 1-day value at risk` : '1-day value at risk, 95%', `This needs ${NEED.day20} days. Pick 1 year to see it.`)}
        ${big('rk-c2', `Bad day, 1 in 20, ${k === 'idx' ? 'its own record' : 'real account'}`, rec ? rec.bad : null, rec && eq ? `${pct(-rec.bad)}, from ${rec.n} days since ${day(rec.from, false)}` : `from ${rec ? rec.n : 0} days of its own record`, b.recMsg ? esc(b.recMsg) + '.' : `It has ${rec ? rec.n : 0} days of its own, and this needs ${NEED.day20}.`)}</div>
        <div><p class="rk-cap">Every day of the last ${WIN[S.n]}, replayed with today\u2019s holdings</p><svg id="rk-days" role="img" aria-label="How often each daily move would have happened with today\u2019s holdings, above the account\u2019s own days"></svg></div></div>
      <div class="rk-facts">
        <div><span>Volatility, a year</span><b>${pct(m.V.sd)}</b><small>likely ${pct(m.V.lo)} to ${pct(m.V.hi)}</small></div>
        <div><span>Worst day in the replay</span><b>${pct(m.worst)}</b><small>${day(m.worstD)}</small></div>
        <div><span>Independent bets</span><b>${num(m.bets)}</b><small>out of ${plural(m.names, 'name')}</small></div>
        <div><span>Beta to the S&amp;P 500</span><b${be[2] ? ' class="rk-no"' : ''}>${be[0]}</b><small>${be[1]}</small></div>
      </div></section>
    <section class="rk-two"><div><h2>${esc(gr.n)}${gr.w < 0 ? ', short,' : ''} is ${pct(gr.money, 0)} of the money in positions and ${pct(gr.risk, 0)} of the risk</h2>
        <div class="rk-seg rk-by" role="group" aria-label="Group the bars">${kinds > 1 ? `<button type="button" id="rk-by-g" data-by="g" aria-pressed="${S.by === 'g'}">By group</button>` : ''}<button type="button" id="rk-by-t" data-by="t" aria-pressed="${S.by === 't' || kinds < 2}">By name</button></div><div id="rk-src">${sourceBars(m, kinds > 1 ? S.by : 't')}</div></div>
      <div><h2>${m.names === 1 ? 'One name is one bet' : `${m.names} names act like ${num(m.bets)} independent bets`}</h2><p class="rk-sub">The Holy Grail curve: how much of a single bet\u2019s risk is left as you add names. The lower the line, the less alike they are.</p><svg id="rk-curve" role="img" aria-label="Risk left against number of names, with this book marked"></svg></div></section>
    <section class="rk-two"><div>${cv ? `<h2>A repeat of the Covid crash would ${cv.book < 0 ? `cost about ${pct(-cv.book, 0)}` : `gain about ${pct(cv.book, 0)}`}</h2><p class="rk-sub">Today\u2019s holdings through past crashes. A name that didn\u2019t trade yet stands in at its usual share of the market\u2019s move${b.stress[0].fb ? ` (${b.stress[0].fb} of ${b.stress[0].of} in 2008${cv.fb ? `, ${cv.fb} in 2020` : ''})` : ''}.</p>${stressHtml(b.stress)}` : ''}</div>
      <div>${P.best ? `<h2>${esc(P.best.a)} and ${esc(P.best.b)} move together most</h2><p class="rk-sub">Correlation, in percent, between the ${P.a.length} names that add the most risk. Shorts are counted in reverse.</p>${gridHtml(P)}` : ''}</div></section>
    <section class="${L ? 'rk-two' : ''}">${L ? `<div><h2>${over ? `VAL is over ${over === 1 ? 'one' : over} of its own limits` : 'VAL is inside its own limits'}</h2><p class="rk-sub">The bot\u2019s own reading, ${day(L.at)}.${L.dd.dd > 0 ? ` It is ${pct(L.dd.dd, 0)} below its ${day(L.dd.hwmDate, false)} high${L.dd.scale < 1 ? `, so new trades go in at ${pct(L.dd.scale, 0)} of their usual size` : ''}.` : ''}${L.halted ? ' It takes no new trades today.' : ''}</p>${L.list.map(([n, v, c]) => `<div class="rk-lim${v > c ? ' rk-x' : ''}"><div><span>${esc(n)}</span><b>${pct(v, v < 0.0995 ? 1 : 0)} <span>of the account, limit ${pct(c, 0)}</span></b></div><div class="rk-t"><i style="width:${(v / Math.max(v, c) * 100).toFixed(1)}%"></i><u style="left:${(c / Math.max(v, c) * 100).toFixed(1)}%"></u></div></div>`).join('')}<p class="rk-sub rk-fine">These are the bot\u2019s own sums, live from its journal, each a share of the whole account, cash included. A sector counts its longs minus its shorts. The bars higher up split only the money in positions, longs and shorts added together, so the same sector shows a different share there. Shares held leaves options out. Market lean takes each name\u2019s beta over two years, pulled a third of the way to 1, so it can sit well above the measured beta at the top of this page.</p></div>` : ''}
      <div><h2>What the numbers rest on</h2><p class="rk-sub">A number shows only when there is enough history behind it.</p><table class="rk-table"><thead><tr><th>Number</th><th>Needs</th><th>Has</th><th>So it</th></tr></thead><tbody>
        ${[['Volatility, correlation', `${NEED.vol} days`, `${S.n} days of closes for ${m.names}${miss.length ? ` of ${m.names + miss.length}` : ''} names`, 'Shows, with its range'],
          ['Bad day, 1 in 20', `${NEED.day20} days`, `${S.n} replayed, ${rec ? rec.n : 0} real`, m.bad != null && rec && rec.bad != null ? 'Shows both' : m.bad != null ? 'Shows for today\u2019s holdings only' : rec && rec.bad != null ? 'Shows for the record only' : 'Stays hidden'],
          ['Bad day, 1 in 100', `${NEED.day100} days`, `${S.n} replayed, ${rec ? rec.n : 0} real`, m.bad99 != null ? `Shows: ${pct(-m.bad99)}, today\u2019s holdings` : 'Stays hidden. Pick 5 years to see it'],
          ['Sharpe ratio', '3 years of its own record', plural(rec ? rec.n : 0, 'day'), `Stays hidden${k === 'val' && rec && rec.sharpe != null && rec.n ? `. Bets shows ${rec.sharpe.toFixed(2).replace('-', '\u2212')} today, and the real range runs from ${(rec.sharpe - 1.96 * Math.sqrt(252 / rec.n)).toFixed(1).replace('-', '\u2212')} to ${(rec.sharpe + 1.96 * Math.sqrt(252 / rec.n)).toFixed(1).replace('-', '\u2212')}` : ''}`]]
          .map(r => `<tr>${r.map(c => `<td>${esc(c)}</td>`).join('')}</tr>`).join('')}
      </tbody></table>${[miss.length ? `${miss.length > 3 ? miss.slice(0, 3).join(', ') + ` and ${miss.length - 3} more` : miss.join(' and ')} ${miss.length === 1 ? 'is' : 'are'} left out${all > 0 && gone > 0 ? ` (${pct(gone / all, 0)} of its exposure)` : ''}: too few daily closes to measure.` : '',
        m.young ? `${plural(m.young, 'name')} listed inside this window ${m.young === 1 ? 'stands' : 'stand'} in before that at ${m.young === 1 ? 'its' : 'their'} beta plus ${m.young === 1 ? 'its' : 'their'} own daily moves, repeated.` : '',
        b.pos.some(p => p.opt && !p.no) ? `Options count at ${b.pos.some(p => p.est) ? 'an estimated delta' : 'their delta when they were opened'}, and a bought option can\u2019t lose more than it\u2019s worth.` : ''].filter(Boolean).map(t => `<p class="rk-sub rk-fine">${esc(t)}</p>`).join('')}</div></section>`;
    drawDays($('rk-days'), m, rec, k === 'val' ? 'The account' : b.name); drawCurve($('rk-curve'), m, b.name);
  }

  // =========================================================================================== build your own ===
  const KEY = 'valuatio.risk.mix.v2', OLD = 'valuatio.risk.portfolio.v1';
  let B = null;                                                   // {base, start [{t, w}], legs [{t, w}], past, all, note}
  // The old calculator's saved rows: 'GME · GameStop' with a weight. A row without a ticker had only typed figures.
  function fromOld(raw, known) {
    let o = null; try { o = JSON.parse(raw || 'null'); } catch (e) {}
    const legs = [], lost = [];
    for (const l of (o && Array.isArray(o.legs) ? o.legs : [])) {
      const m = /^([A-Z0-9^][A-Z0-9.\-=^]{0,11})(?=\s|$|·|—)/.exec(String(l && l.name || '').trim()), w = +(l && l.weight) / 100;
      if (m && known(m[1]) && isFinite(w)) legs.push({ t: m[1], w: +w.toFixed(4) }); else lost.push(l);
    }
    return { legs: mergeLegs(legs).map(l => ({ t: l.t, w: l.w })), lost: lost.length };
  }
  const bookLegs = k => mergeLegs(BOOK[k].pos.filter(p => RET[p.t] && p.w)).map(l => ({ t: l.t, w: +l.w.toFixed(4) }));
  function stockBookLegs() {                                      // the 12 largest companies, equal weight
    const rows = (typeof state !== 'undefined' && state.stockbook && state.stockbook.rows) || [], seen = new Set();
    return rows.filter(r => !r.isDerivative && +r.marketCap > 0 && g('classifyAsset', r.ticker) === 'equity').sort((a, b) => b.marketCap - a.marketCap)
      .filter(r => { const n = shortName(r.name, r.ticker).toLowerCase(); if (seen.has(n)) return false; seen.add(n); return true; }).slice(0, 12).map(r => ({ t: r.ticker.toUpperCase(), w: +(1 / 12).toFixed(4) }));
  }
  const starts = () => [...['val', 'idx', 'prt'].filter(k => vis().includes(k) && BOOK[k].state === 'ready').map(k => [k, BOOK[k].name]), ['sb', 'Stock Book\u2019s 12 largest'], ['none', 'Nothing']];
  const keep = () => { try { localStorage.setItem(KEY, JSON.stringify({ base: B.base, start: B.start, legs: B.legs })); } catch (e) {} };
  const PRIVATE = ['idx', 'prt'];                               // a mix started from one of these stays behind the key with it
  const snap = () => JSON.stringify({ base: B.base, start: B.start, legs: B.legs });
  const push = was => { B.past.push(was || snap()); if (B.past.length > 50) B.past.shift(); };
  async function begin(base, start, note, legs) {                 // legs: the mix as it was left, when it isn't the start itself
    if (B) push();
    const past = (B && B.past) || [];
    B = { base, start, legs: (legs || start).map(l => ({ ...l })), past, all: false, note: note || '', wait: true };
    if (S.book === 'build') drawBuild();
    const all = [...new Set([...B.start, ...B.legs].map(l => l.t))];
    if (await calendar()) await readCloses(all);
    const bad = all.filter(t => !RET[t]);
    if (bad.length) { B.legs = B.legs.filter(l => RET[l.t]); B.start = B.start.filter(l => RET[l.t]); B.note = [B.note, `${bad.join(', ')} ${bad.length === 1 ? 'has' : 'have'} no daily closes, so ${bad.length === 1 ? 'it was' : 'they were'} left out.`].filter(Boolean).join(' '); }
    B.wait = false; keep(); if (S.book === 'build') drawBuild();
  }
  function firstMix() {
    let o = null; try { o = JSON.parse(localStorage.getItem(KEY) || 'null'); } catch (e) {}
    const mine = o && (o.base === 'idx' || o.base === 'prt') && !owner();      // a private book's copy needs the key too
    if (o && !mine && Array.isArray(o.legs)) { const ok = a => (Array.isArray(a) ? a : []).filter(l => l && l.t && isFinite(l.w)).map(l => ({ t: String(l.t), w: +l.w })); begin(o.base || 'none', ok(o.start || o.legs), '', ok(o.legs)); return; }
    const old = !o && fromOld(localStorage.getItem(OLD), t => !!rowOf(t));
    if (old && old.legs.length) { begin('old', old.legs, `This is the mix you saved in the old calculator.${old.lost ? ` ${plural(old.lost, 'row')} had no ticker, so ${old.lost === 1 ? 'it' : 'they'} can\u2019t be measured.` : ''}`); return; }
    if (BOOK.val.state === 'ready') begin('val', bookLegs('val')); else begin('none', [{ t: 'SPY', w: 0.5 }]);
  }
  const full = a => a.map(l => { const row = rowOf(l.t), p = vis().flatMap(k => BOOK[k].pos || []).find(q => q.t === l.t); return { t: l.t, w: l.w, n: p ? p.n : shortName(row && row.name, l.t), g: p ? p.g : groupOf(l.t), r: RET[l.t] || null }; });
  function drawResult() {
    const el = $('rk-res'); if (!el) return;
    const m = measure(full(B.legs), CAL.mkt, CAL.dates, S.n), a = measure(full(B.start), CAL.mkt, CAL.dates, S.n), kinds = new Set([...m.legs, ...a.legs].map(l => l.g)).size, lead = q => (kinds > 1 ? groupsOf(q) : [...q.legs].sort((c, d) => d.risk - c.risk))[0], x = lead(m), y = lead(a);
    const short = m.out.map(l => l.t), tooNew = short.length ? `<p>${esc(short.join(', '))} ${short.length === 1 ? 'is' : 'are'} left out: fewer than ${NEED.vol} days of closes in this window.</p>` : '';
    if (!m.names) { el.innerHTML = '<h3>Add a name to see its risk</h3>'; $('rk-curve2').innerHTML = ''; $('rk-src2').innerHTML = ''; $('rk-bh').textContent = 'Nothing in the mix yet'; return; }
    const row = (n, now, was) => `<dt>${n}</dt><dd class="rk-w">${a.names ? was : '\u2014'}</dd><dd class="rk-n">${now}</dd>`, bd = v => (v == null ? 'Pick 1 year' : pct(-v));
    el.innerHTML = `<h3>Over the last ${WIN[S.n]}</h3><dl><dt class="rk-dh"></dt><dd class="rk-w rk-dh">Before</dd><dd class="rk-w rk-dh">Now</dd>${row('Volatility, a year', pct(m.V.sd), pct(a.V.sd))}${row('Bad day, 1 in 20', bd(m.bad), bd(a.bad))}${row('Independent bets', m.bets.toFixed(1), a.bets.toFixed(1))}${row('Long plus short', pct(m.gross, 0), pct(a.gross, 0))}${row('Biggest source', pct(x.risk, 0), y ? pct(y.risk, 0) : '\u2014')}</dl><p>${!y || x.n === y.n ? `${esc(x.n)} is the biggest source of risk.` : `The biggest source moved from ${esc(y.n)} to ${esc(x.n)}.`}</p>${tooNew}`;
    $('rk-src2').innerHTML = sourceBars(m, kinds > 1 ? 'g' : 't'); $('rk-bh').textContent = m.names === 1 ? 'One name is one bet' : `${m.names} names act like ${num(m.bets)} independent bets`;
    drawCurve($('rk-curve2'), m, 'Your mix', a);
    const rk = new Map(m.legs.map(l => [l.t, l.risk]));
    S.host.querySelectorAll('[data-rs]').forEach(e => { e.textContent = rk.has(e.dataset.rs) ? pct(rk.get(e.dataset.rs), 0) : '0%'; });
  }
  function drawBuild() {
    const el = $('rk-book'); if (!el) return;
    if (!B) { el.innerHTML = '<section class="rk-open"><p class="rk-why" role="status">Reading prices</p></section>'; if (CAL) firstMix(); return; }
    const list = B.all || B.legs.length <= 12 ? B.legs : [...B.legs].sort((a, b) => Math.abs(b.w) - Math.abs(a.w)).slice(0, 10), F = new Map(full(list).map(l => [l.t, l]));
    el.innerHTML = `<section class="rk-open"><h2>Build your own mix</h2><p class="rk-why">Set each name\u2019s share of your money. A minus sign makes it a short. Every correlation is measured, never typed.</p>
      <div class="rk-bar"><span>Start from</span>${starts().map(([k, n]) => `<button type="button" class="rk-btn" id="rk-st-${k}" data-start="${k}">${esc(n)}</button>`).join('')}<button type="button" class="rk-btn" id="rk-undo"${B.past.length ? '' : ' disabled'}>Undo</button></div>
      <p class="rk-sub rk-fine" id="rk-note" role="status">${esc(B.wait ? 'Reading daily closes' : B.note)}</p>
      <div class="rk-mk"><div>${list.map(p => `<div class="rk-leg"><div><b>${esc(p.t)}</b><small>${esc(F.get(p.t).n)}</small></div><div class="rk-step"><button type="button" data-step="-1" data-t="${esc(p.t)}" aria-label="Less ${esc(p.t)}">\u2212</button><input data-w="${esc(p.t)}" inputmode="text" autocomplete="off" aria-label="${esc(p.t)}, percent of your money" value="${(p.w * 100).toFixed(1)}"><button type="button" data-step="1" data-t="${esc(p.t)}" aria-label="More ${esc(p.t)}">+</button></div><div class="rk-rs"><span data-rs="${esc(p.t)}"></span><small>of risk</small></div><button type="button" class="rk-del" data-del="${esc(p.t)}" aria-label="Remove ${esc(p.t)}">\u00d7</button></div>`).join('')}
        <div class="rk-bar">${B.legs.length > 12 ? `<button type="button" class="rk-btn" id="rk-more">${B.all ? 'Show the 10 largest' : `Show all ${B.legs.length}`}</button>` : ''}<form id="rk-addf" class="rk-add"><input id="rk-add" list="rk-names" placeholder="Add a ticker" autocomplete="off" autocapitalize="characters" aria-label="Add a ticker"><datalist id="rk-names"></datalist><button class="rk-btn">Add</button></form></div></div>
        <div class="rk-res" id="rk-res" aria-live="polite"></div></div></section>
      <section class="rk-two"><div><h2 id="rk-bh"></h2><p class="rk-sub">The hollow ring is where you started.</p><svg id="rk-curve2" role="img" aria-label="Risk left against number of names, with your mix marked"></svg></div><div><h2>Where the risk comes from</h2><div class="rk-src2" id="rk-src2"></div></div></section>`;
    if (!B.wait) drawResult();
  }
  const setW = (t, w) => { const p = B.legs.find(q => q.t === t); if (p) p.w = Math.max(-1, Math.min(2, +w.toFixed(4))); return p; };
  const say = t => { const e = $('rk-note'); if (e) e.textContent = t; };
  async function addName(text) {
    const t = String(text || '').trim().toUpperCase().split(/[\s,·]/)[0]; if (!t) return;
    if (B.legs.some(l => l.t === t)) return say(`${t} is already in the mix.`);
    if (B.legs.length >= 100) return say('A mix holds up to 100 names.');
    say(`Reading ${t}\u2019s daily closes`); await readCloses([t]);
    if (!measured(t)) return say(`${t} doesn\u2019t have ${NEED.vol} days of closes in the books, so it can\u2019t be measured.`);
    push(); B.legs.push({ t, w: 0.05 }); B.all = true; B.note = ''; keep(); drawBuild();
    const i = S.host.querySelector(`[data-w="${CSS.escape(t)}"]`); if (i) { i.focus(); i.select(); }
  }
  function suggest(v) {
    const q = v.trim().toUpperCase(), rows = (typeof state !== 'undefined' && state.stockbook && state.stockbook.rows) || []; if (!q || !$('rk-names')) return;
    const hit = [], low = q.toLowerCase(); for (const r of rows) { if (String(r.ticker).toUpperCase().startsWith(q) || String(r.name || '').toLowerCase().startsWith(low)) hit.push(r); if (hit.length >= 12) break; }
    $('rk-names').innerHTML = hit.map(r => `<option value="${esc(r.ticker)}">${esc(shortName(r.name, r.ticker))}</option>`).join('');
  }

  // =================================================================================================== wiring ===
  function paint(k) {
    if (!S.host || !S.host.isConnected || !CAL) { if (S.host && S.host.isConnected) drawRows(); return; }
    drawRows();
    if (S.book === 'build') { if (!B) firstMix(); else if (!B.wait && !(document.activeElement && document.activeElement.tagName === 'INPUT' && S.host.contains(document.activeElement))) drawBuild(); } else if (!k || k === S.book) drawBook();
  }
  function skeleton() {
    return `<div class="rk"><section class="rk-books"><div class="rk-head"><h1>Risk</h1><div class="rk-win"><span id="rk-winl">Replayed over</span><div class="rk-seg" role="group" aria-labelledby="rk-winl">${Object.keys(WIN).map(n => `<button type="button" id="rk-w${n}" data-n="${n}" aria-pressed="${+n === S.n}">${n === '252' ? '1 year' : WIN[n]}</button>`).join('')}</div></div></div>
      <p class="rk-lede">How far each book swings in a year. Pick one to open it.</p><div class="rk-scale" id="rk-scale"></div><div id="rk-rows"></div>
      <div class="rk-legend"><span><i class="rk-k1"></i>What it holds today, replayed</span><span><i class="rk-k2"></i>What its own record shows</span><span><i class="rk-k3"></i>S&amp;P 500</span></div></section>
      <div id="rk-book"></div><div id="rk-tip" role="tooltip" hidden></div></div>`;
  }
  function onClick(e) {
    const b = e.target.closest('button'); if (!b || !S.host.contains(b)) return; const d = b.dataset;
    if (d.n) { S.n = +d.n; S.host.querySelectorAll('[data-n]').forEach(x => x.setAttribute('aria-pressed', +x.dataset.n === S.n)); paint(); }
    else if (d.book) { S.book = d.book; if (S.book === 'build') { drawRows(); drawBuild(); } else paint(); const r = $('rk-row-' + S.book); if (r) r.focus({ preventScroll: true }); }
    else if (d.by) { S.by = d.by; $('rk-src').innerHTML = sourceBars(get(S.book), S.by); S.host.querySelectorAll('[data-by]').forEach(x => x.setAttribute('aria-pressed', x.dataset.by === S.by)); }
    else if (d.start) { const k = d.start; begin(k, k === 'none' ? [] : k === 'sb' ? stockBookLegs() : bookLegs(k)); }
    else if (b.id === 'rk-undo') { if (B.past.length) { Object.assign(B, JSON.parse(B.past.pop()), { note: '' }); keep(); drawBuild(); } }
    else if (b.id === 'rk-more') { B.all = !B.all; drawBuild(); }
    else if (d.del) { push(); B.legs = B.legs.filter(l => l.t !== d.del); keep(); drawBuild(); }
    else if (d.step) { push(); const p = B.legs.find(l => l.t === d.t); setW(d.t, p.w + d.step * 0.01); b.parentNode.querySelector('input').value = (p.w * 100).toFixed(1); $('rk-undo').disabled = false; keep(); drawResult(); }
  }
  function onInput(e) {
    if (e.target.id === 'rk-add') return suggest(e.target.value);
    const t = e.target.dataset && e.target.dataset.w; if (!t) return;
    const v = parseFloat(e.target.value.replace('\u2212', '-').replace(',', '.')); if (!isFinite(v)) return;
    if (e.target._was) { push(e.target._was); e.target._was = null; $('rk-undo').disabled = false; }
    setW(t, v / 100); keep(); drawResult();
  }
  function onTip(e) {
    const tip = $('rk-tip'); if (!tip) return; const t = e.target.closest && e.target.closest('[data-tip]');
    if (!t) { tip.hidden = true; return; }
    tip.textContent = t.getAttribute('data-tip'); tip.hidden = false;
    const w = tip.offsetWidth, h = tip.offsetHeight; tip.style.left = Math.max(8, Math.min(window.innerWidth - w - 8, e.clientX - w / 2)) + 'px'; tip.style.top = (e.clientY - h - 14 < 4 ? e.clientY + 18 : e.clientY - h - 14) + 'px';
  }
  function redraw() {
    if (!S.host || !S.host.isConnected || !CAL || !S.host.offsetWidth) return;
    if (S.book === 'build') { if (B && !B.wait) drawResult(); } else drawBook();
  }
  function render(host) {
    if (!host) return;
    if (S.host !== host) {
      S.host = host; styles(); host.innerHTML = skeleton();
      host.addEventListener('click', onClick); host.addEventListener('input', onInput);
      host.addEventListener('focusin', e => { if (e.target.dataset && e.target.dataset.w) e.target._was = snap(); });
      host.addEventListener('submit', e => { if (e.target.id === 'rk-addf') { e.preventDefault(); addName($('rk-add').value); } });
      host.addEventListener('pointermove', onTip); host.addEventListener('pointerdown', onTip); host.addEventListener('pointerleave', () => { const t = $('rk-tip'); if (t) t.hidden = true; });
      let last = window.innerWidth, tm; window.addEventListener('resize', () => { if (window.innerWidth === last) return; last = window.innerWidth; clearTimeout(tm); tm = setTimeout(redraw, 150); });
    }
    if (S.book !== 'build' && !vis().includes(S.book)) S.book = 'val';
    if (!owner() && B) { if (PRIVATE.includes(B.base)) B = null; else B.past = B.past.filter(x => !PRIVATE.includes(JSON.parse(x).base)); }
    paint();
    if (!CAL) drawBook();
    open('val', openVal).then(() => { if (owner()) { open('idx', openIdx); open('prt', openPrt); open('quant', openQuant); } else { open('idx'); open('prt'); } });
    if (!CAL || !B) drawRows();
  }

  function styles() {
    if ($('rk-css')) return;
    const st = document.createElement('style'); st.id = 'rk-css';
    st.textContent = `
.rk{--rk-now:#c98a24;--rk-rec:#5b8fd6;--rk-spx:#8f897c;--rk-bad:#e08a7c;--rk-on:#17130a;--rk-hot:#17130a;max-width:1180px;margin:0 auto;padding:12px 20px 60px;font:16px/1.5 var(--sans);color:var(--ink);font-variant-numeric:tabular-nums;letter-spacing:normal;text-transform:none}
html[data-theme="light"] .rk{--rk-now:#b8721c;--rk-rec:#2f64ad;--rk-spx:#6d7078;--rk-bad:#96392c;--rk-on:#fffaf0;--rk-hot:#1a1f2e}
.rk *{box-sizing:border-box;min-width:0}.rk h1,.rk h2,.rk h3,.rk p{margin:0;padding:0;border:0;color:inherit;text-transform:none;letter-spacing:normal}
.rk h1,.rk h2{font-family:var(--serif);font-weight:600;line-height:1.12;letter-spacing:-.01em;text-wrap:balance}.rk h1{font-size:44px}.rk h2{font-size:30px}.rk h3{font:600 16px/1.35 var(--sans)}.rk p{max-width:66ch;font-size:16px;line-height:1.5}
.rk button,.rk input{font:inherit;color:inherit;letter-spacing:normal;text-transform:none;margin:0;box-shadow:none}.rk button{cursor:pointer;background:none;border:0;border-radius:0;padding:0}
.rk :focus-visible{outline:2px solid var(--amber);outline-offset:2px}.rk [hidden]{display:none!important}
.rk section{padding:36px 0;margin:0;border:0;border-bottom:1px solid var(--rule);background:none}.rk #rk-book>section:last-child{border:0}
.rk .rk-head{display:flex;align-items:center;justify-content:space-between;gap:16px;flex-wrap:wrap}.rk .rk-win{display:flex;align-items:center;gap:12px;font-size:14px;color:var(--ink-dim)}.rk .rk-lede,.rk .rk-why{color:var(--ink-dim);margin-top:6px}
.rk .rk-seg{display:inline-flex;border:1px solid var(--rule);border-radius:8px;padding:3px;flex:none}.rk .rk-seg button{border-radius:6px;padding:0 14px;min-height:38px;font-size:14px;color:var(--ink-dim);white-space:nowrap}.rk .rk-seg button[aria-pressed=true]{background:var(--amber);color:var(--rk-on);font-weight:600}
.rk .rk-scale,.rk .rk-row{display:grid;grid-template-columns:232px minmax(0,1fr) 168px;gap:24px;align-items:center}.rk .rk-scale{height:44px;margin-top:20px;font-size:13px;color:var(--ink-dim)}
.rk .rk-axis{position:relative;height:100%;grid-column:2}.rk .rk-axis span{position:absolute;bottom:4px;transform:translateX(-50%);white-space:nowrap}.rk .rk-axis .rk-asp{bottom:auto;top:0;color:var(--ink);font-weight:500}
.rk .rk-row{width:100%;text-align:left;border-top:1px solid var(--rule);padding:14px 0;min-height:76px;position:relative}.rk .rk-nm b{display:block;font-size:17px;font-weight:600}.rk .rk-nm small,.rk .rk-vl small{display:block;font-size:13px;color:var(--ink-dim);line-height:1.35}.rk .rk-vl b{font-size:20px;font-weight:600}
.rk .rk-row[aria-current=true]{background:var(--bg-elev);box-shadow:-20px 0 0 var(--bg-elev),20px 0 0 var(--bg-elev)}.rk .rk-row:hover:not(:disabled) .rk-nm b{color:var(--amber)}.rk .rk-row:disabled{cursor:default;opacity:1}.rk .rk-msg{grid-column:2/4;color:var(--ink-dim);font-size:15px}
.rk .rk-track{position:relative;height:28px;display:block}.rk .rk-track::before{content:"";position:absolute;inset:13px 0 auto;height:1px;background:var(--rule)}.rk .rk-tsp{position:absolute;top:-24px;bottom:-24px;width:0;border-left:1px dashed var(--rk-spx)}.rk .rk-span{position:absolute;top:12px;height:4px;border-radius:2px;background:var(--rule)}
.rk .rk-dot{position:absolute;top:6px;width:16px;height:16px;margin-left:-8px;border-radius:50%;box-shadow:0 0 0 2px var(--bg)}.rk .rk-dnow{background:var(--rk-now)}.rk .rk-drec{background:var(--bg);border:4px solid var(--rk-rec)}
.rk .rk-legend{display:flex;flex-wrap:wrap;gap:6px 24px;font-size:14px;color:var(--ink-dim);border-top:1px solid var(--rule);padding-top:14px}.rk .rk-legend i{display:inline-block;width:12px;height:12px;border-radius:50%;margin-right:8px;vertical-align:-1px}.rk .rk-k1{background:var(--rk-now)}.rk .rk-k2{border:3px solid var(--rk-rec)}.rk .rk-legend .rk-k3{width:0;border-radius:0;border-left:2px dashed var(--rk-spx);height:14px;vertical-align:-2px}
.rk .rk-tag{display:inline-block;font-size:13px;font-weight:500;border:1px solid var(--rule);border-radius:99px;padding:1px 10px;color:var(--ink-dim);white-space:nowrap;margin-bottom:12px}
.rk .rk-open{padding-top:40px}.rk .rk-open h2{font-size:38px;max-width:22ch}.rk .rk-open .rk-why{margin-top:12px}
.rk .rk-day{display:grid;grid-template-columns:300px minmax(0,1fr);gap:40px;margin-top:32px;align-items:start}.rk .rk-cap{font-weight:600;font-size:14px;margin-bottom:4px}
.rk .rk-big+.rk-big{margin-top:24px;padding-top:24px;border-top:1px solid var(--rule)}.rk .rk-big span{display:block;font-size:14px;color:var(--ink-dim)}.rk .rk-big b{display:block;font:600 46px/1.1 var(--serif);margin:4px 0;white-space:nowrap}.rk .rk-big .rk-no{font-size:28px;color:var(--ink-dim)}
.rk .rk-c1::before,.rk .rk-c2::before{content:"";display:inline-block;width:11px;height:11px;border-radius:50%;margin-right:8px;vertical-align:-1px;background:var(--rk-now)}.rk .rk-c2::before{background:none;border:3px solid var(--rk-rec)}
.rk svg{display:block;width:100%;overflow:visible}.rk svg text{fill:var(--ink-dim);font:13px var(--sans)}.rk svg .rk-hi{fill:var(--ink);font-weight:600}.rk svg .rk-halo{paint-order:stroke;stroke:var(--bg);stroke-width:5px;stroke-linejoin:round}
.rk .rk-fnow{fill:var(--rk-now)}.rk .rk-frec{fill:var(--rk-rec)}.rk .rk-fbg{fill:var(--bg)}.rk .rk-snow{stroke:var(--rk-now)}.rk .rk-sspx{stroke:var(--rk-spx)}.rk .rk-sink{stroke:var(--ink)}.rk .rk-srule{stroke:var(--rule)}.rk .rk-sbg{stroke:var(--bg)}
.rk .rk-facts{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));margin-top:36px;border-top:1px solid var(--rule)}.rk .rk-facts div{padding:16px 20px 0 0}.rk .rk-facts div+div{padding-left:20px;border-left:1px solid var(--rule)}.rk .rk-facts span,.rk .rk-facts small{display:block;font-size:14px;color:var(--ink-dim)}.rk .rk-facts b{display:block;font-size:24px;font-weight:600;line-height:1.3;margin:2px 0}.rk .rk-facts .rk-no{font-size:20px;line-height:1.56}
.rk .rk-two{display:grid;grid-template-columns:minmax(0,1fr) minmax(0,1fr);gap:56px;align-items:start}.rk .rk-sub{color:var(--ink-dim);margin:8px 0 22px}.rk .rk-fine{font-size:14px;margin:10px 0 0}.rk .rk-by{margin:18px 0 16px}
.rk .rk-br{display:grid;grid-template-columns:128px minmax(0,1fr) 40px 44px;gap:0 12px;align-items:center;padding:7px 0;font-size:15px;min-height:38px;line-height:1.3}.rk .rk-bars{display:block}.rk .rk-bars i{display:block;height:9px;border-radius:0 4px 4px 0;min-width:2px}.rk .rk-bars i+i{margin-top:3px}.rk .rk-m{background:var(--rk-spx);opacity:.65}.rk .rk-r{background:var(--rk-now)}.rk .rk-h{background:var(--rk-rec)}.rk .rk-br b,.rk .rk-br small{text-align:right}.rk .rk-br b{font-weight:600}.rk .rk-br small{font-size:14px;color:var(--ink-dim)}
.rk .rk-key{display:flex;flex-wrap:wrap;gap:4px 20px;font-size:14px;color:var(--ink-dim);margin-bottom:10px}.rk .rk-key i{display:inline-block;width:18px;height:9px;border-radius:0 4px 4px 0;margin-right:8px}
.rk .rk-grid{display:grid;gap:2px;font-size:13px}.rk .rk-grid span{display:grid;place-items:center;height:42px;border-radius:3px}.rk .rk-grid .rk-gl{place-items:center start;color:var(--ink-dim)}.rk .rk-grid .rk-gt{height:28px;color:var(--ink-dim)}.rk .rk-grid>span:first-child{height:28px}.rk .rk-grid .rk-gd{background:var(--bg-elev)}
.rk .rk-st{display:grid;grid-template-columns:200px minmax(0,1fr);gap:0 24px;padding:14px 0;border-top:1px solid var(--rule);align-items:center}.rk .rk-st small{display:block;color:var(--ink-dim);font-size:13px}.rk .rk-b{display:flex;align-items:center;gap:10px;font-size:14px}.rk .rk-b+.rk-b{margin-top:5px}.rk .rk-b i{height:14px;border-radius:0 4px 4px 0;min-width:2px;flex:none}.rk .rk-b span{white-space:nowrap}
.rk .rk-lim{padding:14px 0;border-top:1px solid var(--rule)}.rk .rk-lim>div:first-child{display:flex;justify-content:space-between;gap:16px}.rk .rk-lim b{font-weight:600;white-space:nowrap}.rk .rk-lim b span{font-weight:400;color:var(--ink-dim)}.rk .rk-t{position:relative;height:10px;border-radius:5px;background:var(--bg-card);margin-top:9px}.rk .rk-t i{position:absolute;inset:0 auto 0 0;border-radius:5px;background:var(--rk-now)}.rk .rk-t u{position:absolute;top:-4px;bottom:-4px;width:2px;background:var(--ink)}.rk .rk-x b{color:var(--rk-bad)}.rk .rk-x .rk-t i{background:var(--rk-bad)}
.rk .rk-table{border-collapse:collapse;width:100%;font:15px/1.5 var(--sans)}.rk .rk-table th{font:500 14px/1.5 var(--sans);color:var(--ink-dim);text-transform:none;letter-spacing:normal;background:none}.rk .rk-table th,.rk .rk-table td{text-align:left;padding:12px 20px 12px 0;border:0;border-top:1px solid var(--rule);vertical-align:top}.rk .rk-table thead th{border:0;padding-top:0}.rk .rk-table td:first-child{font-weight:600}
.rk .rk-bar{display:flex;flex-wrap:wrap;gap:12px;align-items:center;margin:22px 0 0;font-size:14px;color:var(--ink-dim)}.rk .rk-btn{border:1px solid var(--rule);background:var(--bg-elev);border-radius:8px;min-height:44px;padding:0 16px;font-size:15px;color:var(--ink)}.rk .rk-btn:disabled{opacity:.45;cursor:default}.rk .rk-add{display:flex;gap:8px}.rk .rk-add input{border:1px solid var(--rule);background:var(--bg-elev);border-radius:8px;min-height:44px;padding:0 14px;width:180px;font-size:16px}
.rk .rk-mk{display:grid;grid-template-columns:minmax(0,1.25fr) minmax(0,1fr);gap:56px;align-items:start;margin-top:22px}.rk .rk-leg{display:grid;grid-template-columns:minmax(0,1fr) auto 74px 44px;gap:12px;align-items:center;border-top:1px solid var(--rule);padding:8px 0}.rk .rk-leg small{display:block;color:var(--ink-dim);font-size:13px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}.rk .rk-rs{text-align:right;font-size:14px}
.rk .rk-step{display:flex;border:1px solid var(--rule);border-radius:8px;overflow:hidden}.rk .rk-step button{background:var(--bg-elev);width:44px;height:44px;font-size:20px}.rk .rk-step input{width:74px;border:0;border-radius:0;background:var(--bg);text-align:center;height:44px;padding:0;font-size:16px}.rk .rk-del{height:44px;width:44px;color:var(--ink-dim);font-size:22px}
.rk .rk-res{position:sticky;top:20px;background:var(--bg-elev);border-radius:12px;padding:22px 24px}.rk .rk-res p{font-size:14px;color:var(--ink-dim)}.rk .rk-res dl{margin:14px 0 0;display:grid;grid-template-columns:1fr auto auto;gap:0 20px}.rk .rk-res dt,.rk .rk-res dd{margin:0;padding:11px 0;border-top:1px solid var(--rule)}.rk .rk-res dd{text-align:right}.rk .rk-res .rk-n{font-size:20px;font-weight:600}.rk .rk-res .rk-w{color:var(--ink-dim);align-self:center}.rk .rk-res .rk-dh{border:0;font-size:14px}.rk .rk-src2{margin-top:22px}
#rk-tip{position:fixed;z-index:60;max-width:260px;background:var(--ink);color:var(--bg);font-size:14px;line-height:1.4;border-radius:6px;padding:7px 10px;pointer-events:none}
@media(max-width:900px){.rk .rk-two,.rk .rk-mk{grid-template-columns:minmax(0,1fr);gap:36px}.rk .rk-day{grid-template-columns:minmax(0,1fr);gap:28px}.rk .rk-bigs{display:grid;grid-template-columns:1fr 1fr;gap:24px}.rk .rk-big+.rk-big{margin:0;padding:0 0 0 24px;border-top:0;border-left:1px solid var(--rule)}
.rk .rk-facts{grid-template-columns:1fr 1fr}.rk .rk-facts div{padding-bottom:14px}.rk .rk-facts div:nth-child(3){padding-left:0;border-left:0}.rk .rk-facts div:nth-child(n+3){border-top:1px solid var(--rule)}.rk .rk-scale,.rk .rk-row{grid-template-columns:170px minmax(0,1fr) 120px;gap:16px}.rk .rk-res{position:static}}
@media(max-width:600px){.rk .rk-lim>div:first-child{display:block}.rk .rk-lim b{display:block}.rk .rk-facts .rk-no{font-size:18px;line-height:1.73}.rk h1{font-size:38px}.rk h2,.rk .rk-open h2{font-size:28px}.rk section{padding:28px 0}.rk .rk-win>span{display:none}.rk .rk-win,.rk .rk-win .rk-seg{width:100%}.rk .rk-win .rk-seg button{flex:1;padding:0 6px}
.rk .rk-scale{grid-template-columns:minmax(0,1fr);height:40px;margin-top:14px}.rk .rk-axis{grid-column:1;margin-inline:8px}.rk .rk-row{grid-template-columns:minmax(0,1fr) auto;gap:4px 16px;padding:14px 0 10px}.rk .rk-row .rk-vl{text-align:right}.rk .rk-row .rk-track{grid-column:1/3;grid-row:2;margin-inline:8px}.rk .rk-row.rk-wide{grid-template-columns:minmax(0,1fr)}.rk .rk-msg{grid-column:1}.rk .rk-tsp{top:-6px;bottom:-10px}
.rk .rk-big b{font-size:clamp(24px,8vw,34px)}.rk .rk-big .rk-no{font-size:22px}.rk .rk-big+.rk-big{padding-left:18px}.rk .rk-bigs{gap:18px}.rk .rk-br{grid-template-columns:104px minmax(0,1fr) 34px 38px;gap:0 8px;font-size:14px}.rk .rk-grid{gap:1px}.rk .rk-grid span{height:36px}.rk .rk-st{grid-template-columns:minmax(0,1fr);gap:8px}
.rk .rk-leg{grid-template-columns:minmax(0,1fr) auto 44px;gap:8px}.rk .rk-rs{display:none}.rk .rk-step input{width:62px}.rk .rk-res{padding:18px}.rk .rk-res dl{gap:0 14px}.rk .rk-add{width:100%}.rk .rk-add input{flex:1;width:auto}
.rk .rk-table thead{display:none}.rk .rk-table tr{display:grid;padding:12px 0;border-top:1px solid var(--rule)}.rk .rk-table td{border:0;padding:2px 0}.rk .rk-table td:nth-child(2)::before{content:"Needs ";color:var(--ink-dim)}.rk .rk-table td:nth-child(3)::before{content:"Has ";color:var(--ink-dim)}}
@media(prefers-reduced-motion:no-preference){.rk .rk-dot,.rk .rk-span{transition:left .35s,width .35s}}`;
    document.head.appendChild(st);
  }
  window.RiskTab = { render, _math: M, _books: { botPositions, portfolioPositions, fromOld, BOOK, S } };
})();
