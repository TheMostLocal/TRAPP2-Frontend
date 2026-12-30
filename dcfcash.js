// ============================================================
//  >>> DESTINATION: TheMostLocal/TRAPP2-Frontend
//  >>> FILE PATH:   dcfcash.js      (index.html loads it after finmerge.js, before app.js)
//
//  z314 (Claude Duet, 12-26; Collin 12-26 1409 ET "Do all five", build 1; SR-123) - THE CASH FLOW THE DCF RUNS ON.
//  Before: the "Free Cash Flow (TTM)" input was the book's Yahoo field freeCashflow, Yahoo's own "levered free cash flow"
//  estimate, not operating cash flow - capex (CAT $3.97B; its filings: $11.27B on one capex line, $9.62B with the equipment
//  it leases out). With an FMP key, the last FISCAL YEAR's figure replaced it under the same TTM label (UNH $16.07B for
//  FY2025; the twelve months to Sep 30, 2026: $22.83B). Two browsers could give one company two verdicts.
//  Now, for every company, one figure = operating cash flow - capital spending, dated and named:
//    1. the twelve months to the newest quarter, from the statements the Financials page shows (finmerge.js: the SEC's as
//       filed first, the book's Yahoo statements in the gaps) - or the "Fundamentals as filed" TTM where those lack a line
//    2. else the last fiscal year, labelled as a fiscal year
//    3. else none: no DCF, no verdict, and the page says why
//  A figure with no capital-spending line is not a free cash flow (PLD's "FCF" was its operating cash flow): not used.
//  A company that reports in another currency is converted (TSM's NT$1.46T was read as dollars: "+2,354 % undervalued").
//  NO VERDICT, with the reason on the page:
//    * a fund, coin, currency, index or future: not a company (QQQ and BTC-USD read 'free cash flow is negative' at 0)
//    * banks, insurers, brokers, lenders: operating cash flow is their customers' money moving
//    * a manufacturer or dealer with a finance arm (ARMS): its debt funds customer loans the DCF does not credit, and its
//      cash flow mixes both businesses (CAT: $35.6B of $45.2B debt is Cat Financial's, against $36.0B of customer loans)
//    * a business split off, sold or bought, the quarters restated: they no longer add up to the fiscal year (HON, APTV)
//    * two sources more than 10 % apart on the same twelve months, when the two figures give different verdicts
//    * free cash flow and operating income both negative: nothing to project
//  When free cash flow is zero or negative the DCF's margin method needs the company's OWN operating margin: it ran on a
//  15 % default for every company (the book's column is 'operatingmargin'; the code asked for 'operating margin').
//  Pure functions: tests/run.js 'Z314 ...' run them as shipped.
// ============================================================
(function () {
  'use strict';
  if (typeof window !== 'undefined' && window.DcfCash) return;

  const VER = 'z351';
  const TOL = 0.10;                                   // two sources further apart than this are "in dispute" (z204's rule)
  const MAX_Q = 230, MAX_FY = 480;                    // days a quarter-built / fiscal-year figure may be old
  // Finance arms: a consolidated lender whose borrowing is a large part of the company's debt. Name -> the arm.
  const ARMS = {
    CAT: 'Cat Financial', DE: 'John Deere Financial', PCAR: 'PACCAR Financial', CNH: 'CNH Capital', F: 'Ford Credit', GM: 'GM Financial',
    HOG: 'Harley-Davidson Financial Services', KMX: 'CarMax Auto Finance', LAD: 'Driveway Finance',
    TM: 'Toyota Financial Services', '7203.T': 'Toyota Financial Services', HMC: 'Honda Finance', '7267.T': 'Honda Finance',
    VWAGY: 'Volkswagen Financial Services', 'VOW3.DE': 'Volkswagen Financial Services', 'VOW.DE': 'Volkswagen Financial Services',
    'BMW.DE': 'BMW Financial Services', BMWYY: 'BMW Financial Services', 'MBG.DE': 'Mercedes-Benz Mobility', MBGYY: 'Mercedes-Benz Mobility',
    'RNO.PA': 'Mobilize Financial Services', NSANY: 'Nissan Financial Services', '7201.T': 'Nissan Financial Services',
  };
  const num = v => (typeof v === 'number' && isFinite(v)) ? v : null;
  const T = t => String(t || '').toUpperCase().trim();
  const CCY = c => T(c).replace(/[^A-Z]/g, '').slice(0, 3) || 'USD';
  const dayNo = s => { const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(s || '')); return m ? Math.round(Date.UTC(+m[1], +m[2] - 1, +m[3]) / 864e5) : null; };
  const MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  const dlabel = s => { const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(s || '')); return m ? `${MON[+m[2] - 1]} ${+m[3]}, ${m[1]}` : '—'; };
  const gap = (a, b) => { const m = Math.max(Math.abs(a), Math.abs(b)); return m === 0 ? 0 : Math.abs(a - b) / m; };

  // a bank, insurer, broker or lender, by Yahoo's industry name - less the payment networks filed under "Credit Services",
  // plus the banks and insurers filed under "Asset Management"
  const NETWORKS = new Set(['V', 'MA', 'PYPL', 'WU']);
  const LENDERS = new Set(['STT', 'NTRS', 'RJF', 'AMP', 'EQH', 'CRBG', 'KKR', 'APO', 'BN']);
  const LENDER_RE = /^banks|^insurance(?! brokers)|^capital markets|^credit services|^mortgage finance|^financial conglomerates|^reit - mortgage|^shell compan/i;
  const isLender = (industry, ticker) => LENDERS.has(T(ticker)) || (!NETWORKS.has(T(ticker)) && LENDER_RE.test(String(industry || '').trim()));

  // operating cash flow - capital spending of one statements row / TTM; null when either line is missing
  function fcfOf(r) {
    const o = num((r || {}).operatingCashFlow), c = num((r || {}).capitalExpenditure);
    return o == null || c == null ? null : { v: o - Math.abs(c), ocf: o, capex: Math.abs(c) };
  }
  // the same period on Yahoo's own statement lines, where finmerge marked them more than 2 % apart (_chk)
  function otherOf(rows) {
    let o = 0, c = 0, any = false;
    for (const r of rows) {
      const k = (r || {})._chk || {}, ko = num((k.operatingCashFlow || {}).yahoo), kc = num((k.capitalExpenditure || {}).yahoo);
      if (ko != null || kc != null) any = true;
      o += ko != null ? ko : num(r.operatingCashFlow); c += Math.abs(kc != null ? kc : num(r.capitalExpenditure));
    }
    return any ? { v: o - c, ocf: o, capex: c } : null;
  }

  // four consecutive quarters of the merged statements with both lines -> { v, ocf, capex, end, rows }. The document's own
  // `ttm` is not used: it is the SEC file's when the dates match, without the lines Yahoo's statements fill (DAL: capex).
  function ttmOf(doc) {
    const q = ((doc || {}).cashflowQuarterly || []).filter(r => r && r.date).slice().sort((a, b) => (a.date < b.date ? 1 : -1)).slice(0, 4);
    if (q.length !== 4 || !q.every(r => fcfOf(r))) return null;
    const span = dayNo(q[0].date) - dayNo(q[3].date);
    if (!(span >= 250 && span <= 300)) return null;
    const f = q.map(fcfOf), sum = k => f.reduce((x, r) => x + r[k], 0);
    return { v: sum('v'), ocf: sum('ocf'), capex: sum('capex'), end: q[0].date, rows: q };
  }
  const srcOf = rows => {
    if (rows.every(r => r._src === 'fmp')) return 'FMP\'s copy of the statements';
    const y = k => rows.filter(r => (r._src || {})[k] === 'yahoo').length, n = rows.length, o = y('operatingCashFlow'), c = y('capitalExpenditure');
    const base = o + c === 0 ? 'SEC filings' : o === n && c === n ? 'Yahoo\'s copy of the statements' : 'SEC filings, Yahoo\'s copy in the gaps';
    return base + (rows.some(r => ['operatingCashFlow', 'capitalExpenditure'].some(k => (r._src || {})[k] === 'fixed (XTRAPP)')) ? ', your Review fixes' : '');
  };

  // the candidates, newest first: { v, ocf, capex, end, kind: 'ttm' | 'fy', src, ccy, other }
  function candidates(entry, doc) {
    const out = [], ccy = CCY((doc || {}).financialCurrency || (doc || {}).currency);
    const q = ttmOf(doc);
    if (q) out.push({ v: q.v, ocf: q.ocf, capex: q.capex, end: q.end, kind: 'ttm', src: srcOf(q.rows), ccy, other: otherOf(q.rows) });
    const t = (entry || {}).t || {}, end = ((entry || {}).te || {}).fcf || (entry || {}).end;
    if (num(t.fcf) != null && end) out.push({ v: t.fcf, ocf: num(t.ocf), capex: num(t.capex) != null ? Math.abs(t.capex) : null, end, kind: 'ttm', src: 'SEC filings', ccy: 'USD', other: null });
    const y = ((doc || {}).cashflow || [])[0], fy = fcfOf(y);
    if (fy) out.push(Object.assign(fy, { end: y.date, kind: 'fy', src: srcOf([y]), ccy, other: otherOf([y]) }));
    // the newest twelve months first; within 20 days of each other, in the order above
    return out.map((x, i) => [x, i]).sort((a, b) => { const d = dayNo(b[0].end) - dayNo(a[0].end); return Math.abs(d) > 20 ? d : a[1] - b[1]; }).map(x => x[0]);
  }

  // A business split off or sold: the filings restate the newer quarters, so the last fiscal year's four quarters no
  // longer add up to that year (HON 12 % short after its 2026 split) and a trailing sum mixes two companies.
  function perimeter(doc) {
    const y = ((doc || {}).income || [])[0], yr = num((y || {}).revenue);
    if (!(yr > 0)) return null;
    const q = (doc.incomeQuarterly || []).filter(r => { const g = dayNo(y.date) - dayNo(r.date); return g >= -15 && g <= 290; });
    if (q.length !== 4 || !q.every(r => num(r.revenue) != null)) return null;
    const k = q.reduce((a, r) => a + r.revenue, 0) / yr - 1;
    return Math.abs(k) > TOL ? k : null;
  }

  // the company's own operating margin over the twelve months (a fraction), or null
  function ownMargin(entry, doc, today) {
    const t = (entry || {}).t || {}, te = (entry || {}).te || {}, end = te.oi || (entry || {}).end;
    const old = today != null && end && today - dayNo(end) > MAX_FY;               // z358: Toyota's dollar facts end in March 2013
    if (!old && num(t.oi) != null && num(t.rev) > 0 && end === (te.rev || entry.end)) return t.oi / t.rev;
    const m = (doc || {}).ttm;
    if (m && num(m.operatingIncome) != null && num(m.revenue) > 0) return m.operatingIncome / m.revenue;
    const r = ((doc || {}).income || [])[0];
    if (r && num(r.operatingIncome) != null && num(r.revenue) > 0) return r.operatingIncome / r.revenue;
    return null;
  }

  // z350 (R11): what the DCF discounts. Under US GAAP operating cash flow is AFTER interest paid, and the DCF discounts at the
  // WACC (lenders' return included) and then takes the whole debt off - the lenders were counted twice, and every company
  // with debt read too low. The cash flow to everyone who funds it = this one + its interest after tax. The interest is the
  // income statement's: of the same twelve months, else of the last fiscal year. An IFRS filer may book interest paid under
  // financing, so its operating cash flow can already be before interest: nothing is added for one.
  // -> the candidates, best first: [{ v, basis }]
  function interestOf(doc, c) {
    if (!doc || !c || /ifrs/i.test(String(doc.taxonomy || ''))) return [];
    const out = [], val = r => { const x = num((r || {}).interestExpense); return x == null ? null : x; };
    if (c.kind === 'ttm') {
      const q = (doc.incomeQuarterly || []).filter(r => r && r.date).slice().sort((a, b) => (a.date < b.date ? 1 : -1));
      const i = q.findIndex(r => Math.abs(dayNo(r.date) - dayNo(c.end)) <= 20), four = i < 0 ? [] : q.slice(i, i + 4);
      const span = four.length === 4 ? dayNo(four[0].date) - dayNo(four[3].date) : 0;
      if (span >= 250 && span <= 300 && four.every(r => val(r) != null)) out.push({ v: four.reduce((a, r) => a + val(r), 0), basis: 'the same twelve months' });
    }
    const y = (doc.income || []).find(r => r && r.date && val(r) != null && dayNo(c.end) - dayNo(r.date) >= -20 && dayNo(c.end) - dayNo(r.date) <= MAX_FY);
    if (y) out.push({ v: val(y), basis: `the fiscal year to ${dlabel(y.date)}` });
    return out.filter(x => x.v > 0);
  }
  // the one to use beside this much debt: a figure above 15 % of the debt is a misreading or another year's debt, not its cost
  const interestFor = (p, debt) => (p && p.ok && !p.user && !p.savedAt && debt > 0 ? (p.interest || []).find(x => x.v <= 0.15 * debt) || null : null);

  // pick(): the figure, or why there is none. rate(ccy) -> USD per unit, or null. now: 'YYYY-MM-DD'.
  function pick({ ticker, industry, entry, doc, rate, now, fund }) {
    const tk = T(ticker), today = dayNo(now || new Date().toISOString());
    const c = candidates(entry, doc).filter(x => { const age = today - dayNo(x.end); return age >= -7 && age <= (x.kind === 'ttm' ? MAX_Q : MAX_FY); })[0] || null;
    const out = { ver: VER, ok: false, v: null, end: null, kind: null, src: null, ocf: null, capex: null, other: null, margin: ownMargin(entry, doc, today), why: null, code: null };
    if (c) {
      const k = c.ccy === 'USD' ? 1 : (typeof rate === 'function' ? num(rate(c.ccy)) : null);
      if (!(k > 0)) { out.code = 'fx'; out.why = `reports in ${c.ccy} and no exchange rate is loaded`; }
      else {
        Object.assign(out, { ok: true, v: c.v * k, ocf: c.ocf != null ? c.ocf * k : null, capex: c.capex != null ? c.capex * k : null, end: c.end, kind: c.kind, src: c.src, ccy: c.ccy, rate: k,
          interest: interestOf(doc, c).map(x => ({ v: x.v * k, basis: x.basis })) });   // z350
        if (c.other && gap(c.v, c.other.v) > TOL) out.other = { v: c.other.v * k, ocf: c.other.ocf * k, capex: c.other.capex * k, src: 'Yahoo\'s copy of the same statements' };
      }
    } else { out.code = 'none'; out.why = 'no current statement on file gives its capital spending, so there is no free cash flow to value'; }
    if (fund || /[=^]|-USD$/.test(tk)) { out.ok = false; out.code = 'fund'; out.why = 'a fund, coin, currency, index or future is not a company: a cash flow valuation does not apply'; }
    else if (isLender(industry, tk)) { out.ok = false; out.code = 'lender'; out.why = 'a bank, insurer, broker or lender: its operating cash flow is customers\' money moving, so a cash flow valuation does not apply'; }
    else if (out.ok && out.kind === 'ttm' && perimeter(doc) != null) { out.ok = false; out.code = 'perimeter'; out.why = 'a business was split off, sold or bought and the quarters restated: they no longer add up to the fiscal year, so twelve months would mix two companies'; }
    else if (ARMS[tk]) { out.ok = false; out.code = 'arm'; out.arm = ARMS[tk]; out.why = `${ARMS[tk]}${/s$/.test(ARMS[tk]) ? '\'' : '\'s'} lending is inside these figures: its debt funds customer loans, so the cash flow and the debt belong to two businesses`; }
    return out;
  }

  // the page's own verdict bands: more than 10 % above / below the price
  const verdict = (fair, price) => (num(fair) == null || !(price > 0) ? null : fair / price - 1 > 0.10 ? 'UNDER' : fair / price - 1 < -0.10 ? 'OVER' : 'FAIR');
  // a figure typed into the box: yours, so it runs - no gate, no dispute
  const own = (p, v) => Object.assign({}, p, { ok: true, code: null, why: null, other: null, user: true, v });
  // Why no DCF can run on these inputs, or null. fcf / margin (percent) as they stand in the boxes.
  function gate(p, fcf, marginPct) {
    if (!p) return null;                                                    // manual mode: the page works as before
    if (!p.ok) return { code: p.code, why: p.why };
    if (fcf > 0) return null;
    if (p.margin == null && !p.userMargin) return { code: 'neg', why: 'free cash flow is negative and no statement gives an operating margin to work from' };
    return marginPct > 0 ? null : { code: 'neg', why: 'free cash flow and operating income are both negative: there is no cash flow to project' };
  }
  // the same reason in a few words, for the method cards and the line under "Assumptions" (the verdict gives it in full)
  const BRIEF = { fund: 'not a company', lender: 'a bank, insurer, broker or lender', arm: 'a finance arm is inside the figures', perimeter: 'a business left or joined during these twelve months',
    none: 'no free cash flow on file', neg: 'no positive cash flow or margin to project', fx: 'no exchange rate loaded', dispute: 'the two figures give different verdicts', debt: 'no value left after debt' };
  const brief = g => (g ? BRIEF[g.code] || g.why : '');
  const period = p => (!p || !p.end ? '' : p.kind === 'fy' ? `fiscal year to ${dlabel(p.end)}` : `twelve months to ${dlabel(p.end)}`);
  const label = p => (!p ? 'Free Cash Flow (TTM)' : p.user ? 'Free Cash Flow (your figure)' : p.savedAt ? 'Free Cash Flow (as saved)' : p.kind === 'fy' ? 'Free Cash Flow (fiscal year)' : 'Free Cash Flow (TTM)');
  // the lines under "Assumptions": where the figure comes from, and why there is no verdict. f(n) formats dollars.
  function lines(p, f, g) {
    if (!p) return [];
    const out = [];
    if (p.user) out.push(`Free cash flow: your figure${p.was != null ? ` (from the statements: ${f(p.was)}, ${period(p)})` : ''}.`);
    else if (p.savedAt) out.push(`Free cash flow: as you saved it on ${dlabel(p.savedAt)}${p.now != null ? ` (from the statements now: ${f(p.now)}, ${period(p)})` : ''}.`);
    else if (p.v != null) out.push(`Free cash flow ${f(p.v)}${p.ocf != null && p.capex != null ? ` = operating cash flow ${f(p.ocf)} − capital spending ${f(p.capex)}` : ''} · ${period(p)} · ${p.src}${p.ccy && p.ccy !== 'USD' ? ` · converted from ${p.ccy}` : ''}.`);
    if (p.other && !p.user) out.push(`Yahoo's copy of the same statements gives ${f(p.other.v)}: ${gap(p.ocf || 0, p.other.ocf) > 0.02 ? `operating cash flow ${f(p.other.ocf)}, ` : ''}capital spending ${f(p.other.capex)}.`);
    if (p.pending) out.push('Still loading the statements.');
    if (g) out.push(`No verdict: ${brief(g)}.${g.code === 'arm' || g.code === 'none' ? ' Type your own cash flow, debt and cash to value it.' : ''}`);
    return out;
  }

  const api = { VER, TOL, ARMS, CCY, isLender, fcfOf, otherOf, ttmOf, perimeter, candidates, ownMargin, interestOf, interestFor, pick, verdict, brief, own, gate, period, label, lines, dlabel };
  if (typeof window !== 'undefined') window.DcfCash = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})();
