// ============================================================
//  >>> DESTINATION: TheMostLocal/TRAPP2-Frontend
//  >>> FILE PATH:   tests/run.js
//  z240 - the frontend's own tests (the site review's prevention items: "a unit test per structure", "test MSFT",
//  "a stock against its own sector ETF > 0.5" ...). The app is plain scripts, so each test lifts the pure functions it
//  needs out of the shipped file by name (a top-level `function name(` ... the next `}` in column 0) and runs them in
//  isolation - what is tested is exactly what ships. Offline, < 1 s, no packages.
//  Run: node tests/run.js        (every test)      node tests/run.js F5   (the tests whose name contains "F5")
//  z241: + the keep-forever tests (analyst calls saved to XTRAPP + Supabase, merged without loss); extract() also lifts
//  one-line functions (the whole declaration on one line, its braces balanced).
//  z242: + CPI year-on-year by date (FRED has no 2025-10 CPI) - the same synthetic series as ANALYTICS'
//  test_official_cpi_roc_13_month_window, so the app and the Market Wrap's 'corrected' number are held to one rule.
// ============================================================
'use strict';
const fs = require('fs');
const path = require('path');
const assert = require('assert');

const ROOT = path.join(__dirname, '..');
const SRC = {};
function src(file) { return SRC[file] || (SRC[file] = fs.readFileSync(path.join(ROOT, file), 'utf8').replace(/\r\n/g, '\n')); }
// The text of a top-level function declaration in a file (async too).
function extract(name, file = 'app.js') {
  const s = src(file);
  const re = new RegExp('\\n(async )?function ' + name.replace(/\$/g, '\\$') + '\\(');
  const m = re.exec(s);
  if (!m) throw new Error(`no top-level function ${name} in ${file}`);
  const eol = s.indexOf('\n', m.index + 1), line = s.slice(m.index + 1, eol);
  const opens = (line.match(/\{/g) || []).length, closes = (line.match(/\}/g) || []).length;
  if (opens && opens === closes && /\}\s*$/.test(line)) return line + '\n';   // z241: a one-line function
  const j = s.indexOf('\n}\n', m.index + 1);
  return s.slice(m.index + 1, j + 2);
}
// Load functions (plus optional preamble code) into one scope; returns {name: fn}.
function load(names, { file = 'app.js', pre = '', globals = {} } = {}) {
  const body = pre + '\n' + names.map(n => extract(n, file)).join('\n') + `\nreturn { ${names.join(', ')} };`;
  return new Function(...Object.keys(globals), body)(...Object.values(globals));
}
const near = (a, b, tol, msg) => assert.ok(Math.abs(a - b) <= tol, `${msg || ''} ${a} vs ${b} (±${tol})`);

const TESTS = [];
function test(name, fn) { TESTS.push([name, fn]); }

// ------------------------------------------------------------------------------------------------ SR-F5 ---
test('F5 option P/L per structure - credit spread = credit received - cost to close (SHEL 90/95 bull put)', () => {
  const { _botOptionPnl } = load(['_botOptionPnl']);
  const shel = {
    instrument: 'option', ticker: 'SHEL', direction: 'long', entryDate: '2026-11-09', entryPrice: 99.09,
    optionStructure: 'bull_put_credit', optionType: 'put', optionStrike: 95, optionExpiry: '2027-01-15', optionContracts: 6,
    optionNet: -1.25, optionPremium: 1.25, optionCredit: true, optionWidth: 5, fees: 7.8, notional: 2250,
    optionLegs: [{ type: 'put', strike: 90, side: 'long', price: 1.35 }, { type: 'put', strike: 95, side: 'short', price: 2.6 }],
  };
  // the review's case: cost to close $2.05 on 12-18 (the runner's fresh chain mark is -2.05) -> about -$480, never a gain
  let r = _botOptionPnl(Object.assign({}, shel, { optionMark: -2.05, optionMarkAt: '2026-12-18' }), 93.62, '2026-12-18');
  assert.strictEqual(r.pnl, -487.8);                       // (-2.05 + 1.25) x 600 - 7.80 fees; the review: -$480 before fees
  assert.strictEqual(r.source, 'runner');
  // the journal's own number on 12-21 (mark -1.35): the runner wrote pnl -67.8
  r = _botOptionPnl(Object.assign({}, shel, { optionMark: -1.35, optionMarkAt: '2026-12-21' }), 95.435, '2026-12-21');
  assert.strictEqual(r.pnl, -67.8);
  // no fresh mark: the model - the stock below the short strike is a LOSS for a bull put
  r = _botOptionPnl(Object.assign({}, shel, { optionMark: -1.0, optionMarkAt: '2026-12-01' }), 93.62, '2026-12-18');
  assert.ok(r.pnl < -300 && r.value < 0 && r.value > -5 && r.source === 'model', JSON.stringify(r));
  // expiry: above both strikes -> keep the whole credit (max gain less fees); below both -> the width (max loss + fees)
  r = _botOptionPnl(shel, 101, '2027-01-15');
  assert.strictEqual(r.pnl, 742.2);
  r = _botOptionPnl(shel, 80, '2027-01-15');
  assert.strictEqual(r.pnl, -2257.8);
  assert.strictEqual(r.returnPct, +(-2257.8 / 2250 * 100).toFixed(2));
});

test('F5 option P/L per structure - debit spread, long call, long put', () => {
  const { _botOptionPnl } = load(['_botOptionPnl']);
  const debit = {
    instrument: 'option', entryDate: '2026-11-02', entryPrice: 100, optionStructure: 'bull_call_debit', optionType: 'call',
    optionExpiry: '2026-12-18', optionContracts: 4, optionNet: 2.0, optionPremium: 2.0, optionCredit: false, optionWidth: 5, fees: 5.2,
    optionLegs: [{ type: 'call', strike: 100, side: 'long', price: 3.0 }, { type: 'call', strike: 105, side: 'short', price: 1.0 }],
  };
  let r = _botOptionPnl(Object.assign({}, debit, { optionMark: 3.1, optionMarkAt: '2026-12-01' }), 104, '2026-12-01');
  assert.strictEqual(r.pnl, 434.8);                        // (3.10 - 2.00) x 400 - 5.20
  r = _botOptionPnl(debit, 110, '2026-12-18');             // expiry above both strikes: worth the width
  assert.strictEqual(r.pnl, (5 - 2) * 400 - 5.2);
  r = _botOptionPnl(debit, 90, '2026-12-18');              // below both: worth nothing, the debit is the loss
  assert.strictEqual(r.pnl, -2 * 400 - 5.2);
  const call = { instrument: 'option', entryDate: '2026-11-02', entryPrice: 100, optionType: 'call', optionStrike: 100,
                 optionExpiry: '2026-12-18', optionContracts: 2, optionPremium: 3.0 };
  r = _botOptionPnl(Object.assign({}, call, { optionMark: 4.5, optionMarkAt: '2026-12-01' }), 104, '2026-12-01');
  near(r.pnl, 300, 1e-9);                                  // (4.50 - 3.00) x 200
  r = _botOptionPnl(call, 50, '2026-12-18');               // a long option never loses more than its premium
  near(r.pnl, -600, 1e-9);
  const put = Object.assign({}, call, { optionType: 'put' });
  r = _botOptionPnl(put, 90, '2026-12-18');                // expiry: intrinsic 10
  near(r.pnl, (10 - 3) * 200, 1e-9);
  assert.strictEqual(_botOptionPnl({ instrument: 'shares' }, 10, '2026-12-01'), null);
});

// ------------------------------------------------------------------------------------------------ SR-F4 ---
const OPT_MATHS = ['_optN', '_opt76', '_opt76Iv', '_optYears', '_optGreeks', '_optWing'];
const OPT_LIVE = 'const _optLive = o => !!(o && o.bid > 0 && o.ask >= o.bid);\n';                 // app.js, word for word (checked in Z350)
test('F4 skew / term - one convention: the app computes exactly what the pipeline card shows (same chain)', () => {
  const fx = JSON.parse(fs.readFileSync(path.join(__dirname, 'fixtures', 'options_chain_syn.json'), 'utf8'));
  // z350: a real chain (AAPL, 12-29 1551 ET) and what TRAPP2-OPTIONS' z347 code reads on it
  const rx = JSON.parse(fs.readFileSync(path.join(__dirname, 'fixtures', 'options_chain_z350.json'), 'utf8'));
  const { optionsSkewTerm } = load(['_optIvOf', ...OPT_MATHS, 'optionsSkewTerm'], { pre: OPT_LIVE });
  const r = optionsSkewTerm(rx.chain);
  for (const k of ['skew25', 'skewErr', 'termSlope', 'atmIv30']) near(r[k], rx.expect[k], 0.00011, k);
  assert.ok(r.skewExpiry === rx.expect.skewExpiry && r.dte30 === rx.expect.dte30);
  assert.ok(r.skew25 > 0, 'puts richer reads +');
  const bare = JSON.parse(JSON.stringify(rx.chain));
  for (const e of bare.expiries) for (const o of [...e.calls, ...e.puts]) { o.bid = 0; o.ask = 0; }
  assert.strictEqual(optionsSkewTerm(bare).skew25, null, 'a chain without a live bid and ask has no skew, not the nearest IV');
  assert.ok(fx.botSignal.skew < 0, 'the bot\'s ATM gap on the same chain is negative - why it may not be shown as skew');
  const src = fs.readFileSync(path.join(ROOT, 'app.js'), 'utf8');
  assert.ok(src.includes('25Δ skew ${skewTxt}') && !src.includes('put/call skew ${skewTxt}'), 'the engine line shows the card convention');
  assert.ok(!src.includes("lead(mo.heaviestSkew, 'skew'"), 'the Market Options leaders are not the ATM gap');
  assert.strictEqual(optionsSkewTerm({ spot: 100, expiries: [] }), null);
});

// ------------------------------------------------------------------------------------------------ z350 options ---
test('Z350 options: Greeks from the mid on the forward (SR-193), monthly expiries and years on the pills (SR-191, SR-192), a day that is over', () => {
  const app = src('app.js');
  assert.ok(app.includes(OPT_LIVE.trim()));
  const G = load(OPT_MATHS, { pre: OPT_LIVE });
  // at the money, no carry: call delta N(s/2), put delta N(s/2) - 1, the same gamma and vega; put-call parity on the forward
  const e = { expiry: '2027-12-29', t: 1, r: 0.05, forward: 100 * Math.exp(0.05) }, c0 = G._opt76('call', e.forward, 100, 1, 0.05, 0.2), p0 = G._opt76('put', e.forward, 100, 1, 0.05, 0.2);
  near(c0, 10.4506, 0.0005, 'Black-Scholes 100 / 100 / 1y / 5 % / 20 %'); near(p0, 5.5735, 0.0005, 'its put');
  const c = G._optGreeks({ strike: 100, bid: c0 - 0.05, ask: c0 + 0.05 }, 'call', e, 100, 0, null), p = G._optGreeks({ strike: 100, bid: p0 - 0.05, ask: p0 + 0.05 }, 'put', e, 100, 0, null);
  near(c.iv, 0.2, 1e-4, 'the volatility back'); near(c.delta, 0.6368, 5e-4, 'call delta'); near(p.delta, -0.3632, 5e-4, 'put delta');
  near(c.gamma, 0.01876, 5e-5, 'gamma'); near(c.vega, 0.3752, 5e-4, 'vega a point'); near(c.theta, -6.4140 / 365, 5e-4, 'theta a day'); near(p.theta, -1.6579 / 365, 5e-4, 'put theta a day');
  assert.strictEqual(G._optGreeks({ strike: 380, bid: 0, ask: 0, last: 0.44, iv: 0.83 }, 'put', e, 460, 0, null), null, 'no live quote: no Greeks');
  assert.strictEqual(G._optGreeks({ strike: 50, bid: 40, ask: 41 }, 'call', e, 100, 0, null), null, 'under its exercise value: no volatility');
  near(G._optYears({ expiry: '2027-01-15' }, '2027-01-14T21:00:00Z'), 1 / 365, 1e-9, 'one day to 4 PM EST'); near(G._optYears({ expiry: '2027-07-16' }, '2027-07-15T20:00:00Z'), 1 / 365, 1e-9, 'and to 4 PM EDT');
  // the pills: January's third Friday is a monthly, June 2027's standard expiry is the Thursday, another year is written out
  const s = app.slice(app.indexOf('  const _isMonthly = (e) => {'), app.indexOf('  const _bucketTag = {'));
  const P = new Function('marketSession', '_optEtNow', s + '\nreturn { m: _isMonthly, b: _bucketOf, l: _expLabel };')(d => ({ tradingDay: d.toISOString().slice(0, 10) !== '2027-06-18' }), () => ({ day: '2026-12-29' }));
  assert.deepStrictEqual(['2027-01-15', '2027-01-08', '2027-06-17', '2027-06-24'].map(x => P.m({ expiry: x })), [true, false, true, false]);
  assert.ok(P.m({ expiry: '2027-01-15', monthly: false }) === false, "the file's own flag wins");
  assert.deepStrictEqual([P.b({ expiry: '2027-01-15', dte: 17 }), P.b({ expiry: '2027-01-08', dte: 10 }), P.b({ expiry: '2029-06-15', dte: 899 })], ['monthly', 'near', 'leap']);
  assert.deepStrictEqual([P.l({ expiry: '2026-12-31' }), P.l({ expiry: '2029-06-15' })], ['12-31', '06-15 ’29']);
  const O = load(['_optDayOver'], { globals: { _optEtNow: () => ({ day: '2026-12-24', min: 790 }), marketSession: () => ({ date: '2026-12-24', closeMin: 780 }) } });
  assert.strictEqual(O._optDayOver(), true, 'a half day is over at 1 PM');
});

// ------------------------------------------------------------------------------------------------ SR-F1 / F2 ---
const HEALTH_PRE = `const HEALTH_GRADE = { unknown: { label: 'UNKNOWN' }, strong: { label: 'STRONG' }, good: { label: 'GOOD' },
  neutral: { label: 'NEUTRAL' }, weak: { label: 'WEAK' }, poor: { label: 'POOR' } };`;
test('F1 growth is read as a fraction once - MSFT +18.8% (the book holds 0.188), never "+0.2%"', () => {
  const { _bookFraction, evaluateGrowth } = load(['sheetNum', '_bookFraction', 'gradeFromScore', 'evaluateGrowth'], { pre: HEALTH_PRE });
  const msft = { ticker: 'MSFT', revenuegrowth: '0.188', earningsgrowth: '0.323' };      // the books' row (Yahoo's fractions)
  assert.strictEqual(_bookFraction(msft, ['revenuegrowth'], ['growth', 'revenue growth']), 0.188);
  assert.strictEqual(_bookFraction({ 'revenue growth': '18.8%' }, ['revenuegrowth'], ['growth', 'revenue growth']), 0.188);   // a sheet's own header
  assert.strictEqual(_bookFraction({ revenuegrowth: '', earningsgrowth: '0.3' }, ['revenuegrowth'], ['growth', 'revenue growth']), null);   // never earnings growth
  const g = evaluateGrowth({ revenueGrowth: 0.188, epsGrowth: 0.323 });
  assert.ok(/Revenue \+18\.8% YoY \(strong; latest quarter vs a year earlier, Yahoo\)/.test(g.reason), g.reason);   // z252: + its period
  const q = evaluateGrowth({ revenueGrowth: 0.101 });                                   // QLYS
  assert.ok(/Revenue \+10\.1% YoY \(strong; /.test(q.reason), q.reason);
  const src = fs.readFileSync(path.join(ROOT, 'app.js'), 'utf8');
  assert.ok(!/sheetGrowth \? sheetGrowth \/ 100/.test(src), 'the second division is gone');
});

test('F2 the health score reads the cards\' files - MSFT FCF $59.96B (SEC TTM), vol 34.7% and 3M -8.5% (market statistics)', () => {
  const win = {
    AsFiled: { entry: t => t === 'MSFT' ? { end: '2026-09-30', bd: '2026-09-30',
      t: { fcf: 59.96e9, ocf: 136.2e9, capex: 76.24e9, rev: 293.8e9, ni: 104.9e9, eps: 14.1 },
      b: { cashT: 102.0e9, debt: 60.6e9, eq: 390.0e9 }, m: { dy: 0.0082 },
      use: { rev: 'sec', ni: 'sec', eps: 'sec', cash: 'sec', debt: 'sec', eq: 'sec', dy: 'sec', ebitda: 'yahoo' } } : null },
    MarketStats: { entry: t => t === 'MSFT' ? { d: '2026-12-21', s252: 34.7, dd: [-27.7, '2025-12-24', '2026-06-25'], r: { '3m': -8.54 }, q: [] } : null },
  };
  const { healthInputs, evaluateRisk } = load(['healthInputs', 'gradeFromScore', 'evaluateRisk'], { pre: HEALTH_PRE, globals: { window: win } });
  const s = healthInputs({ ticker: 'MSFT', currency: 'USD', freeCashFlow: 2994125056, cash: 64.5e9, dividendYield: 0.00877, beta: 1.05 });
  assert.strictEqual(s.freeCashFlow, 59.96e9);
  assert.strictEqual(s._inputSrc.freeCashFlow, 'SEC as filed, TTM to 2026-09-30');
  assert.strictEqual(s.cash, 102.0e9);
  assert.strictEqual(s.dividendYield, 0.0082);
  assert.ok(Math.abs(s.debtToEquity - 60.6 / 390) < 1e-12);
  assert.deepStrictEqual(s._mstat, { vol1y: 0.347, dd52: -0.277, r3m: -0.0854, d: '2026-12-21' });
  const r = evaluateRisk(s);
  assert.ok(/Realized vol 35% \(1y, normal\)/.test(r.reason), r.reason);
  // a foreign listing keeps its own figures; a flagged market-statistics row is not used
  const f = healthInputs({ ticker: 'MSFT', currency: 'EUR', freeCashFlow: 1 });
  assert.strictEqual(f.freeCashFlow, 1);
  win.MarketStats.entry = () => ({ d: '2026-12-21', s252: 34.7, r: { '3m': -8.54 }, q: ['jump:2026-12-01:x2.0'] });
  assert.strictEqual(healthInputs({ ticker: 'MSFT', currency: 'USD' })._mstat, undefined);
  const src = fs.readFileSync(path.join(ROOT, 'app.js'), 'utf8');
  assert.ok(src.includes('s = healthInputs(normalizeEngineFields(s));'), 'computeCompanyHealth reads the files first');
});

// ------------------------------------------------------------------------------------------------ z356 ---
test('Z356 SR-130 a figure the newest filings no longer carry is shown as the last one filed, never as today\'s (Deere\'s operating income to Oct 27, 2024)', () => {
  const document = { addEventListener() {}, getElementById: () => null, createElement: () => ({ style: {} }) };
  const window = {};
  new Function('window', 'document', fs.readFileSync(path.join(ROOT, 'asfiled.js'), 'utf8'))(window, document);
  const A = window.AsFiled;
  assert.ok(/^z35[6-9]$|^z3[6-9]\d$/.test(A.build));
  // TRAPP2-ANALYTICS data/derived/fundamentals.json, DE, 12-30 (trimmed)
  const DE = { end: '2026-11-01', bd: '2026-11-01', filed: ['10-K', '2026-12-17'],
    how: { rev: 'FY', ni: 'FY', oi: 'FY', eps: 'FY' }, t: { rev: 47704000000, ni: 4860000000, oi: 9039000000, eps: 17.95, fcf: 4834000000 },
    te: { oi: '2024-10-27', gp: '2020-11-01' }, use: { eps: 'sec', rev: 'sec', ni: 'sec' } };
  A._S.doc = { tickers: { DE } };
  const html = A.blockHtml({ ticker: 'DE', currency: 'USD', price: 520 });
  const text = html.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ');
  assert.ok(/Operating income — none in the filings since Oct 27, 2024 · last filed \$9\.04B/.test(text), text.slice(0, 600));
  assert.ok(!/Operating income \$9\.04B/.test(text), 'not as the current figure');
  assert.ok(/Revenue \$47\.70B/.test(text) && /Net income \$4\.86B/.test(text), 'the current figures stay');
  // a figure one quarter behind (a 10-Q that lacks one line) still shows, with its date
  A._S.doc = { tickers: { X: { end: '2026-09-30', t: { rev: 1e9, oi: 2e8 }, te: { oi: '2026-06-30' }, how: {}, use: {} } } };
  const t2 = A.blockHtml({ ticker: 'X', currency: 'USD', price: 10 }).replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ');
  assert.ok(/Operating income \$200\.00M/.test(t2) && /to Jun 30, 2026/.test(t2), t2.slice(0, 400));
});

// ------------------------------------------------------------------------------------------------ SR-F8 ---
test('F8 "SEC" is the filing\'s figure - QLYS header EPS $6.01 / P/E 40.01 (Yahoo $6.39 the check), never ✓ SEC beside Yahoo\'s', () => {
  const cells = {};
  const cell = () => ({ textContent: '$6.39', kids: [], appendChild(n) { this.kids.push(n); }, querySelectorAll() { return []; } });
  cells['s-eps'] = cell(); cells['s-pe'] = cell();
  const document = { addEventListener() {}, getElementById: id => cells[id] || null, createElement: () => ({ style: {}, set textContent(v) { this.t = v; }, get textContent() { return this.t; } }) };
  const window = {};
  new Function('window', 'document', fs.readFileSync(path.join(ROOT, 'asfiled.js'), 'utf8'))(window, document);
  const A = window.AsFiled;
  const qlys = { end: '2026-09-30', filed: ['10-Q', '2026-11-09'], t: { eps: 6.01 }, how: { eps: 'FY+3Q' },
                 y: { eps: [6.39, -0.0595, 'near'] }, use: { eps: 'sec' } };
  A._S.doc = { tickers: { QLYS: qlys } };
  const s = A.patchStock({ ticker: 'QLYS', currency: 'USD', price: 240.47, eps: 6.39, pe: 37.63 });
  assert.strictEqual(s.eps, 6.01); assert.strictEqual(s._epsYahoo, 6.39);
  near(s.pe, 240.47 / 6.01, 1e-9);                                       // 40.01, not 37.63
  A.renderCells(s);
  assert.strictEqual(cells['s-eps'].textContent, '$6.01');
  assert.strictEqual(cells['s-pe'].textContent, (240.47 / 6.01).toFixed(2));
  assert.strictEqual(cells['s-eps'].kids[0].textContent, 'SEC ≈');           // a 5.9 % gap is not a ✓
  assert.ok(/Yahoo: \$6\.39/.test(cells['s-eps'].kids[0].title));
  assert.strictEqual(A.secMark({ y: { eps: [15.68, 0.0006, 'agree'] } }, 'eps'), ' ✓');
  // disputed (the filing isn't used): the shown figure stays and gets "≠ SEC", never "✓ SEC"
  cells['s-eps'] = cell(); cells['s-pe'] = cell();
  A._S.doc = { tickers: { DJT: { end: '2026-09-30', t: { eps: -0.5 }, y: { eps: [-0.7, -0.29, 'check'] }, use: {} } } };
  A.renderCells({ ticker: 'DJT', currency: 'USD', price: 20 });
  assert.strictEqual(cells['s-eps'].textContent, '$6.39');
  assert.strictEqual(cells['s-eps'].kids[0].textContent, '≠ SEC');
  // the Sheet cross-check: ✓ only within 1 % per share
  const dr = fs.readFileSync(path.join(ROOT, 'datareview.js'), 'utf8');
  assert.ok(dr.includes("const tight = key === 'eps' ? 0.01 : 0.02;"));
});

// ------------------------------------------------------------------------------------------------ SR-F11 ---
test('F11 long lists draw about 50 rows at a time - the Stock Book\'s 2,484 rows start at 50; a new section / search / sort starts again', () => {
  const { listPage } = load(['listPage'], { pre: 'const LIST_PAGE = 50;' });
  const rows = Array.from({ length: 2484 }, (_, i) => ({ ticker: 'T' + i }));
  const L = {};
  let pg = listPage('stockbook', 'all||ticker|asc', rows, L);
  assert.strictEqual(pg.shown.length, 50); assert.strictEqual(pg.more, 2434); assert.strictEqual(pg.total, 2484);
  L.stockbook.n += 50;                                                     // "Show 50 more"
  assert.strictEqual(listPage('stockbook', 'all||ticker|asc', rows, L).shown.length, 100);
  assert.strictEqual(listPage('stockbook', 'equities||ticker|asc', rows, L).shown.length, 50);   // another section: back to 50
  L.stockbook.n = Infinity;                                                // "Show all"
  pg = listPage('stockbook', 'equities||ticker|asc', rows, L);
  assert.strictEqual(pg.shown.length, 2484); assert.strictEqual(pg.more, 0);
  assert.strictEqual(listPage('x', 'k', rows.slice(0, 7), L).shown.length, 7);
  const src = fs.readFileSync(path.join(ROOT, 'app.js'), 'utf8'), rs = fs.readFileSync(path.join(ROOT, 'pages', 'research.js'), 'utf8');
  assert.ok(src.includes('${_pg.shown.map(r => {') && !/\$\{rows\.map\(r => \{\s*\n\s*const statusClass/.test(src), 'the Stock Book maps the page, not every row');
  assert.ok(rs.includes('_pc.shown.map(') && rs.includes('const shown = _pm.shown;') && rs.includes('_pgr.shown.map('), 'the three Research lists page too');
});

// ------------------------------------------------------------------------------------------------ SR-F7 ---
test('F7 index levels and FX rates are never converted (z123) - ^HSI stays 22,006.64, not 2,835.26, on every path', () => {
  const { normalizeRowToUSD, _vTapeToUSD } = load(['_isCnIndexCode', 'rowUnitKind', 'normalizeRowToUSD', '_vTapeToUSD']);
  for (const [t, px, ccy] of [['^HSI', 22006.64, 'HKD'], ['^BVSP', 167388.4, 'BRL'], ['^AXJO', 8896.6, 'AUD'], ['^FTSE', 10684.8, 'GBP'],
                              ['^FCHI', 8154.31, 'EUR'], ['000001.SS', 3634.2, 'CNY'], ['JPY=X', 157.99, 'JPY'], ['EURCAD=X', 1.589, 'CAD']]) {
    const n = normalizeRowToUSD({ ticker: t, price: px, currency: ccy });
    assert.strictEqual(n.price, px, t); assert.strictEqual(n.converted, true, t);
    const v = _vTapeToUSD(t, px, ccy);                                       // the intraday tape's path
    assert.strictEqual(v.price, px, t + ' (tape)');
  }
  const src = fs.readFileSync(path.join(ROOT, 'app.js'), 'utf8');
  assert.ok(/const _unit = rowUnitKind\(row\);\s*\n\s*if \(_unit !== 'money'\)/.test(src.replace(/\r\n/g, '\n')), 'the rule sits at the top of the one converter');
});

// ------------------------------------------------------------------------------------------------ SR-F6 ---
test('F6 correlation pairs returns by date - a stock against its own sector ETF reads above 0.5 (MSFT / XLK read -0.03)', () => {
  const { pairwiseCorrelation } = load(['dailyLogReturns', 'pairwiseCorrelation']);
  // a common market factor + noise; the ETF's history starts later and misses sessions (as XLK's window did)
  let seed = 7; const rnd = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647 - 0.5; };
  const days = [], stock = [], etf = [];
  let ps = 100, pe = 50, d = new Date('2020-01-01T00:00:00Z');
  for (let i = 0; i < 700; i++) {
    d = new Date(d.getTime() + 864e5); if ([0, 6].includes(d.getUTCDay())) continue;
    const f = rnd() * 0.02, ds = d.toISOString().slice(0, 10);
    ps *= Math.exp(f + rnd() * 0.008); pe *= Math.exp(f + rnd() * 0.004);
    stock.push({ date: ds, price: ps });
    if (i > 40 && i % 37 !== 0) etf.push({ date: ds, price: pe });
  }
  const r = pairwiseCorrelation(stock, etf, 5);
  assert.ok(r && r.rho > 0.5, 'date-paired: ' + (r && r.rho));
  // what the old code did - the last n returns of each, by position - reads far lower on the same data
  const lr = h => h.slice(1).map((x, i) => Math.log(x.price / h[i].price));
  const a = lr(stock), b = lr(etf), n = Math.min(a.length, b.length), A = a.slice(-n), B = b.slice(-n);
  const m = x => x.reduce((s, v) => s + v, 0) / x.length, ma = m(A), mb = m(B);
  const old = A.reduce((s, v, i) => s + (v - ma) * (B[i] - mb), 0) / Math.sqrt(A.reduce((s, v) => s + (v - ma) ** 2, 0) * B.reduce((s, v) => s + (v - mb) ** 2, 0));
  assert.ok(Math.abs(old) < 0.3, 'position-paired (the bug): ' + old);
  const src = fs.readFileSync(path.join(ROOT, 'app.js'), 'utf8');
  assert.ok(src.includes('const r = pairwiseCorrelation(H[a], H[b], 5);'), 'the Technical matrix uses the date-paired engine');
});

// ------------------------------------------------------------------------------------------------ SR-F9 ---
test('F9 Pattern Read - no pole, no High Tight Flag; three tickers in a row each read their own (or "no scan"), never another\'s', () => {
  const els = { 's-tic': { textContent: 'AAPL' } };
  const document = { addEventListener() {}, getElementById: id => els[id] || null, querySelector: () => null, createElement: () => ({ style: {} }) };
  const window = {};
  new Function('window', 'document', 'setInterval', 'console', fs.readFileSync(path.join(ROOT, 'patterns.js'), 'utf8'))(window, document, () => 0, { log() {} });
  const T = window.__patternsTest;
  const cand = (p, last) => ({ p, ok: false, pv: [[last, 1, 'H']] });
  T.P.current = { templates: { high_tight_flag: { direction: 'bullish', kind: 'pattern' }, flat_base: { direction: 'bullish', kind: 'pattern' } },
    tickers: {
      MSFT: { dt: '2026-12-21', cand: { high_tight_flag: cand('01111', '2026-12-15'), flat_base: cand('1011101', '2026-12-15') } },
      QLYS: { dt: '2026-12-21', cand: { flat_base: cand('1111110', '2026-12-17') } },
    } };
  T.P.signals = { signals: [] };
  const msft = T.predictPattern('MSFT');
  assert.ok(!msft.some(x => x.key === 'high_tight_flag'), 'MSFT: 4 of 5 rules without the pole is not a High Tight Flag');
  assert.strictEqual(msft[0].key, 'flat_base');
  assert.strictEqual(T.predictPattern('QLYS')[0].key, 'flat_base');
  assert.strictEqual(T.predictPattern('GLD'), null);                       // no scan entry -> "no pattern scan for GLD"
  for (const tk of ['QLYS', 'GLD', 'MSFT']) { els['s-tic'].textContent = tk; assert.strictEqual(T.shownTicker(), tk); }   // the ticker on screen
  const src = fs.readFileSync(path.join(ROOT, 'patterns.js'), 'utf8');
  assert.ok(src.includes('no pattern scan for ${esc(t)}') && src.includes("host.title = '';"), 'no-scan text names the ticker; no stale tooltip');
});

// ------------------------------------------------------------------------------------------------ SR-F10 ---
test('F10 news - priced from the close before the article (QLYS +6.5% on its news day, not +0.0%), any timestamp form', () => {
  const { _newsMs, _closeBeforePublishIn } = load(['_newsMs', '_etDayAndMinute', '_closeBeforePublishIn']);
  const iso = '2026-12-18T16:00:00Z';                                        // 11:00 ET, in the session
  assert.strictEqual(_newsMs(iso), Date.parse(iso));
  assert.strictEqual(_newsMs(Date.parse(iso) / 1000), Date.parse(iso));      // Finnhub seconds
  assert.strictEqual(_newsMs(Date.parse(iso)), Date.parse(iso));             // ms
  assert.strictEqual(_newsMs(String(Date.parse(iso) / 1000)), Date.parse(iso));
  assert.strictEqual(_newsMs('not a date'), null);
  const h = [{ date: '2026-12-16', price: 221.1 }, { date: '2026-12-17', price: 225.8 }, { date: '2026-12-18', price: 240.47 }];
  const ref = _closeBeforePublishIn(h, _newsMs(iso));
  assert.deepStrictEqual(ref, { price: 225.8, date: '2026-12-17' });       // in-session news: the session before
  const since = (240.47 - ref.price) / ref.price * 100;
  assert.ok(since > 6.4 && since < 6.6, 'since ' + since);
  assert.strictEqual(_closeBeforePublishIn(h, Date.parse('2026-12-18T22:00:00Z')).date, '2026-12-18');   // 17:00 ET: that day's close
  assert.strictEqual(_closeBeforePublishIn(h, Date.parse('2026-12-19T15:00:00Z')).date, '2026-12-18');   // Saturday
  assert.strictEqual(_closeBeforePublishIn(h, Date.parse('2026-12-21T13:00:00Z')).date, '2026-12-18');   // Monday 08:00 ET
  assert.strictEqual(_closeBeforePublishIn(h, Date.parse('2026-07-01T20:30:00Z')), null);                // before the history
  const src = fs.readFileSync(path.join(ROOT, 'app.js'), 'utf8');
  assert.ok(src.includes("const label = fix.sentiment || a.sentiment || (_lex ? _lex.label : 'neutral');"), 'each story is scored');
  assert.ok(!src.includes('(a.datetime < 1e12 ? a.datetime : a.datetime / 1000)'), 'no number test on an ISO string');
});

// ------------------------------------------------------------------------------------------------ SR-F12 ---
test('F12 Find a Contract - the headline odds use the date\'s ATM IV (the Options Read\'s), printed; not the nearest expiry\'s', () => {
  const window = {};
  const document = { addEventListener() {}, querySelector: () => null, getElementById: () => null, readyState: 'complete' };
  new Function('window', 'document', 'setTimeout', 'setInterval', 'console', 'localStorage', 'fetch',
    fs.readFileSync(path.join(ROOT, 'options.js'), 'utf8'))(window, document, () => 0, () => 0, { log() {}, warn() {} }, { getItem: () => null }, async () => ({ ok: false }));
  const O = window.__optionsTest;
  const S = 452.15;
  const leg = (K, iv, type) => ({ strike: K, ivMid: iv, iv, bid: 1, ask: 1.1, mid: 1.05, openInterest: 100, type });
  const exp = (expiry, iv) => ({ expiry, calls: [leg(450, iv, 'call'), leg(500, iv * 0.8, 'call')], puts: [leg(450, iv, 'put'), leg(400, iv * 1.2, 'put')] });
  const data = { spot: S, riskFreeRate: 0.04, expiries: [exp('2026-12-24', 0.15), exp('2027-01-15', 0.315), exp('2027-02-19', 0.32)] };
  const ivd = O.ivForDate(data, '2027-01-20', '2026-12-22');
  assert.ok(ivd.iv > 0.31 && ivd.iv < 0.325, 'between the Jan and Feb ATM IVs: ' + ivd.iv);
  assert.ok(/between the 2027-01-15 and 2027-02-19 expiries/.test(ivd.how) && ivd.days === 29, ivd.how);
  const r = O.findContracts(data, S * 1.10, '2027-01-20', '2026-12-22');
  assert.ok(r.pTarget > 0.12 && r.pTarget < 0.17, 'MSFT +10% in 29 days on ~31.5% IV: ' + r.pTarget);   // the review: about 13-14%, the bug: 7%
  assert.ok(r.list.every(c => c.ivOdds > 0.3), 'every row\'s P(past BE) on its expiry\'s ATM IV');
  const src = fs.readFileSync(path.join(ROOT, 'options.js'), 'utf8');
  assert.ok(src.includes('(IV ${(r.ivd.iv * 100).toFixed(1)}%, ${esc(r.ivd.how)}, ${r.ivd.days} days)'), 'the IV is printed beside the odds');
});

// ------------------------------------------------------------------------------------------------ z400 ---
// ux.js in a page of plain objects: enough of the DOM for what it reads
function uxPage(globals) {
  const vm = require('vm');
  const doc = { readyState: 'loading', addEventListener() {}, getElementById: () => null, querySelector: () => null, body: {} };
  const sb = Object.assign({ console, document: doc, setTimeout, setInterval: () => 0, clearInterval() {}, MutationObserver: class { observe() {} }, NodeFilter: { SHOW_TEXT: 4 } }, globals);
  sb.window = sb;
  vm.createContext(sb); vm.runInContext(src('ux.js'), sb);
  return sb;
}
test('Z400 SR-252 a rating grade is not a company: AA, BB and CC stay text on the Credit pages and in a rating box', () => {
  const u = src('ux.js'), i = u.indexOf('  const GRADE = new Set('), is = new Function(u.slice(i, u.indexOf('\n  function tagLeaf', i)) + '; return isLabelWord;')();
  const at = (own, near, inside) => ({ textContent: own, parentElement: { textContent: near }, closest: q => (q === inside ? {} : null) });
  assert.ok(is(at('AA', 'Synthetic RatingAA'), 'AA') && is(at('BB', 'Credit rating BB'), 'BB') && !is(at('AA', 'AA Alcoa Corporation $41.20'), 'AA') && !is(at('BB', 'BB BlackBerry Rating: hold', 'td'), 'BB'));
  assert.ok(is(at('OI', 'P(past BE)OI', 'th'), 'OI') && !is(at('OI', 'OI O-I Glass, Inc. $14.02', 'td'), 'OI') && is(at('RSI', '⊢RSI'), 'RSI') && !is(at('RSI', 'RSI Rush Street Interactive', 'td'), 'RSI') && is(at('OR', 'OR just type a ticker'), 'OR') && !is(at('MSFT', 'x'), 'MSFT'));
  // every rating the Credit pages print sits in a cell ux.js leaves alone, and tagLeaf and the split cell both ask
  assert.ok(/'\.tk-nolink,/.test(u) && (u.match(/\|\| isLabelWord\(el, t\)\) /g) || []).length === 2);
  const c = src('credit.js'), rows = c.slice(c.indexOf('function boardRows('), c.indexOf('function finraHtml('));
  assert.strictEqual((rows.match(/<td class="tk-nolink">\$\{esc\(name\)\}/g) || []).length, 3); assert.ok(!/<td>\$\{esc\(name\)\}/.test(rows));
  assert.ok(/const badge = \(r, big\) => `<span class="tk-nolink"/.test(src('creditdesk.js')));
});
test('Z400 a symbol in brackets links only behind its own company\'s name: NEW YORK (AP) is not Ampco-Pittsburgh', () => {
  const u = src('ux.js'), i = u.indexOf('  const DULL = new Set('), ccy = u.slice(u.indexOf('  const CCY = new Set('), u.indexOf('\n', u.indexOf('  const CCY = new Set(')));
  const named = new Function(ccy + '\n' + u.slice(i, u.indexOf('\n  const INLINE_RE', i)) + '; return namedBefore;')();
  const N = { AP: 'Ampco-Pittsburgh Corporation', ABR: 'Arbor Realty Trust, Inc.', AI: 'C3.ai, Inc.', WTI: 'W&T Offshore, Inc.', EGP: 'EastGroup Properties, Inc.', GOOG: 'Alphabet Inc.', SPCX: 'Space Exploration Technologies Corp.', NVDA: 'NVIDIA Corporation',
    C: 'Citigroup Inc.', GM: 'General Motors Company', STM: 'STMicroelectronics N.V.', UNP: 'Union Pacific Corporation', 'BRK.B': 'Berkshire Hathaway Inc.', NONE: '' };
  const q = (txt, t) => named(txt, txt.indexOf('(' + t + ')'), t, N[t]);
  [['NEW YORK (AP) - Stocks rose', 'AP'], ['MILAN (AP) Luxury', 'AP'], ['Based on the average brokerage recommendation (ABR), analysts', 'ABR'], ['the promise of artificial intelligence (AI) has', 'AI'], ['West Texas Intermediate (WTI) fell', 'WTI'], ['the Egyptian Pound (EGP) lost', 'EGP']].forEach(([x, t]) => assert.ok(!q(x, t), x));
  [['shares of Ampco-Pittsburgh (AP) rose', 'AP'], ['Arbor Realty Trust (ABR) cut', 'ABR'], ['C3.ai (AI) fell', 'AI'], ['Google (GOOG) said', 'GOOG'], ['Elon Musk’s SpaceX (SPCX) rose', 'SPCX'], ['Key TakeawaysNvidia (NVDA) beat', 'NVDA'], ['Citi (C) raised', 'C'], ['General Motors (GM) said', 'GM'],
    ['led by ST Microelectronics (STM)', 'STM'], ['Union Pacific (UNP) Stock', 'UNP'], ['Berkshire Hathaway (BRK.B) bought', 'BRK.B'], ['No name on file (NONE) here', 'NONE']].forEach(([x, t]) => assert.ok(q(x, t), x));
});
test('Z400 SR-255 news cards: no company grade and no Value button for the dollar index or gold', () => {
  let drawn = 0;
  const btn = t => ({ textContent: t, title: '' }), bs = ['Value DX-Y.NYB →', 'Value GC=F →', 'Value SPY →', 'Value CVNA →', 'Value NEWCO →', '✓ Read'].map(btn);
  const rows = [{ ticker: 'DX-Y.NYB' }, { ticker: 'GC=F' }, { ticker: 'SPY', isEtf: true }, { ticker: 'CVNA' }];
  const line = n => { const a = src('app.js'), i = a.indexOf('const ' + n + ' = '); return a.slice(i, a.indexOf('\n', i)); };
  const cls = load(['classifyAssetRow', 'classifyAsset', '_classifyFn', '_isCnIndexCode'], { pre: line('KNOWN_ETF_PATTERN') + '\n' + line('US_INDEX_PATTERN'), globals: { getOverride: () => null } });
  const sb = uxPage({ state: { stockbook: { rows } }, classifyAssetRow: cls.classifyAssetRow, classifyAsset: cls.classifyAsset, computeCompanyHealth: s => (s ? { composite: 61, t: s.ticker } : null), renderNewsFeed: () => { drawn++; return 'done'; } });
  sb.document.getElementById = id => (id === 'news-feed' ? { querySelectorAll: q => (q === 'button.news-item-cta' ? bs : []) } : null);
  assert.ok(sb.computeCompanyHealth(rows[0]) === null && sb.computeCompanyHealth(rows[1]) === null && sb.computeCompanyHealth(rows[2]) === null && sb.computeCompanyHealth(rows[3]).composite === 61 && sb.computeCompanyHealth(null) === null);
  assert.strictEqual(sb.renderNewsFeed(), 'done'); assert.strictEqual(drawn, 1);
  assert.deepStrictEqual(bs.map(b => b.textContent), ['Open DX-Y.NYB →', 'Open GC=F →', 'Open SPY →', 'Value CVNA →', 'Value NEWCO →', '✓ Read']);
  assert.ok(/not a company/.test(bs[1].title) && bs[3].title === '');
  assert.ok(src('app.js').includes('>Value ${article.ticker} →</button>'), 'the button ux.js rewords');
});
test('Z400 SR-256 the credit ETF table says it shows a close, and of which day', async () => {
  const vm = require('vm'), els = {}, mk = () => ({ innerHTML: '', isConnected: true, querySelectorAll: () => [], querySelector: q => (els[q] = els[q] || mk()), addEventListener() {} });
  const px = { HYG: [['2026-12-28', 76.29], ['2026-12-29', 76.28]], LQD: [['2026-12-28', 102.92], ['2026-12-29', 102.78]], EMB: [['2026-12-24', 89.96]] };
  const sb = { console, document: { getElementById: () => null }, fetch: async () => ({ ok: false, status: 404 }), VChart: { fetchDaily: async t => { if (!px[t]) throw new Error('none'); return px[t].map(([d, c]) => ({ d, c })); } } };
  sb.window = sb; vm.createContext(sb); vm.runInContext(src('credit.js'), sb);
  await sb.CreditTab.render(mk());
  const t = els['#cr-etfs'].innerHTML.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ');
  assert.ok(/ETF Close, Dec 29 1M 3M 1Y/.test(t) && /HYG High-yield \(iShares\) \$76\.28 /.test(t) && !/\bLast\b/.test(t) && !t.includes('JNK'), t);
  assert.ok(/EMB EM sovereign \$ \$89\.96 Dec 24/.test(t) && /the ticker tape shows the latest price/.test(t), 'a row that is behind says its own day: ' + t);
  px.HYG = px.LQD = px.EMB = null; els['#cr-etfs'] = undefined; await sb.CreditTab.render(mk());
  assert.ok(/No ETF history/.test(els['#cr-etfs'].innerHTML));
});
test('Z400 SR-253 earnings: no estimate on file, no surprise (BB Jun 24, 2025 read 669.2%) · SR-237 the headcount panel names its 12 months', async () => {
  const vm = require('vm'), sec = { innerHTML: '', dataset: {}, isConnected: true, style: {}, querySelectorAll: () => [] };
  const docs = { 'tickers/BB.json': { updatedAt: '2026-12-25T14:02:27Z', history: [{ date: '2025-04-02', epsEstimate: null, epsActual: 0.03, surprisePct: 506.06 }, { date: '2025-06-24', epsEstimate: null, epsActual: 0.02, surprisePct: 669.23 },
    { date: '2025-09-25', epsEstimate: 0.01, epsActual: 0.04, surprisePct: 185.71 }, { date: '2025-12-18', epsEstimate: 0, epsActual: 0.05 }, { date: '2026-12-17', epsEstimate: 0.05, epsActual: 0.09, surprisePct: 92.84 }] },
    'headcount/BB.json': { points: [{ date: '2026-02-28', employees: 1749, source: 'profile' }], metrics: { latest: { date: '2026-02-28', employees: 1749 }, cadence: 'annual', currency: 'USD', peak: {},
      revenuePerEmployee: [{ date: '2026-02-28', revenue: 549100000, employees: 1749, rpe: 313951 }], rpeNow: { revenue: 635900032, employees: 1749, rpe: 363579 } } } };
  const page = (f, id) => { const sb = { console, encodeURIComponent, document: { getElementById: x => (x === id ? sec : { insertAdjacentElement() {} }), createElement: () => sec },
    fetch: async u => { const k = Object.keys(docs).find(x => u.split('?')[0].endsWith(x)); return k ? { ok: true, json: async () => docs[k] } : { ok: false, status: 404 }; } }; sb.window = sb; vm.createContext(sb); vm.runInContext(src(f), sb); return sb; };
  const txt = () => sec.innerHTML.replace(/<title>[^<]*<\/title>/g, '').replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ');
  await page('earnings.js', 'ern-ticker-section').EarningsTab.renderTicker('BB');
  let t = txt();
  assert.ok(!/506|669/.test(t) && /Jun 24 — \$0\.02 — /.test(t) && /Apr 2 — \$0\.03 — /.test(t) && /Dec 18 \$0\.00 \$0\.05 — BEAT/.test(t) && /\$0\.01 \$0\.04 300\.0% BEAT/.test(t), t);
  assert.strictEqual((sec.innerHTML.match(/No estimate on file for this report/g) || []).length, 2);
  await page('headcount.js', 'hc-ticker-section').Headcount.renderTicker('BB');
  t = txt();
  assert.ok(/12 months' revenue at the headcount date \(2026-02-28\), \$549\.10M ÷ 1,749 employees/.test(t) && !/trailing/i.test(t), t);
  delete docs['headcount/BB.json'].metrics.revenuePerEmployee; await page('headcount.js', 'hc-ticker-section').Headcount.renderTicker('BB');
  assert.ok(/trailing-12-month revenue on the quote page, \$635\.90M ÷ 1,749 employees/.test(txt()), txt());
});

// ------------------------------------------------------------------------------------------------ z355 ---
test('Z355 SR-104 one junk spread on the Credit page: the header takes the box\'s newer reading, the box says when the header is ahead', () => {
  const vm = require('vm');
  const sb = { window: {}, console, document: { getElementById: () => null } };
  vm.createContext(sb); vm.runInContext(src('credit.js'), sb);
  const C = sb.window.CreditTab;
  const hy = [['2026-11-20', 2.95], ['2026-12-01', 3.40], ['2026-12-19', 3.60], ['2026-12-22', 3.58]].map(([d, v]) => ({ d, v }));
  const doc = d => ({ series: { hy: Object.assign({ value: 3.55, date: d }) } });
  // the 12-25 audit: the header's copy stopped at Dec 22 (358 bp), the box had Dec 23 (3.55%)
  let data = { BAMLH0A0HYM2: hy.map(o => Object.assign({}, o)) };
  let rc = C._reconcile(data, doc('2026-12-23'));
  assert.ok(rc.added && rc.note === '', 'the newer box reading joins the header series');
  const head = C._headHtml(data).html.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ');
  assert.ok(/NORMAL · 355 bp/.test(head) && /2026-12-23/.test(head) && !/358/.test(head), 'the header now reads 355 bp on Dec 23: ' + head);
  // the other way: the header is a day ahead, the box says so in words
  data = { BAMLH0A0HYM2: hy.map(o => Object.assign({}, o)) };
  rc = C._reconcile(data, doc('2026-12-19'));
  assert.ok(!rc.added && /358 bp is from Dec 22, 2026, 3 days newer than this box's 355 bp \(Dec 19, 2026\)/.test(rc.note), rc.note);
  assert.strictEqual(data.BAMLH0A0HYM2.length, 4, 'an older box reading is not added');
  assert.ok(!/bp,\s*$/.test(C._read({ BAMLH0A0HYM2: [{ d: '2026-12-28', v: 3.52 }] }).text), 'z358: one point and no month before it: no loose comma');
  // same day, same value: nothing to say; same day, a revised value: said
  assert.deepStrictEqual(JSON.parse(JSON.stringify(C._reconcile({ BAMLH0A0HYM2: hy.map(o => Object.assign({}, o)) }, { series: { hy: { date: '2026-12-22', value: 3.58 } } }))), { added: false, note: '' });
  assert.ok(/FRED revised the day/.test(C._reconcile({ BAMLH0A0HYM2: hy.map(o => Object.assign({}, o)) }, { series: { hy: { date: '2026-12-22', value: 3.52 } } }).note));
  // no box, or an empty header copy: no throw; an empty header takes the box's one reading
  assert.deepStrictEqual(JSON.parse(JSON.stringify(C._reconcile({ BAMLH0A0HYM2: hy }, null))), { added: false, note: '' });
  const empty = { BAMLH0A0HYM2: [] };
  assert.ok(C._reconcile(empty, doc('2026-12-23')).added && empty.BAMLH0A0HYM2.length === 1);
  assert.ok(/^z35[5-9]$|^z3[6-9]\d$/.test(C.build));
});

// ------------------------------------------------------------------------------------------------ z245 ---
test('Z247 + Z248 Credit in context - the Credit page reads credit_context.json, the Fed by the books (contract fixture from credit_context.py on the real 12-18 data)', () => {
  const vm = require('vm');
  const sb = { window: {}, console, document: { getElementById: () => null } };
  vm.createContext(sb);
  vm.runInContext(src('credit.js'), sb);
  const C = sb.window.CreditTab;
  assert.ok(C && typeof C._contextHtml === 'function' && C.version === 'z248');
  const doc = JSON.parse(fs.readFileSync(path.join(ROOT, 'tests/fixtures/credit_context_sample.json'), 'utf8'));
  const h = C._contextHtml(doc);
  const text = h.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ');
  assert.ok(text.includes('Credit in context') && text.includes('context, not a driver'));
  assert.ok(text.includes('A credit-stress episode is on · high yield since Nov 20, 2026 (6-month low 2.60% on Aug 28, 2026)'), 'the episode and its start');
  assert.ok(text.includes('Recent high 3.91% on Dec 15, 2026 - the widest since Apr 30, 2025 (3.94%)'), "entry 8's FRED check");
  assert.ok(text.includes('12 months up 19 of 25 (76%) · median +17.0% up 79% · median +11.7%'), 'after a widening vs every day');
  assert.ok(text.includes('A new recession began within a year after 1 of 25'), 'recessions, with the base rate');
  assert.ok(text.includes('LOAN OFFICERS TIGHTENING net 1.7% · small firms 5.1%'));
  // z248: the Fed by the books, the verdict, the evidence against every recession
  assert.ok(text.includes('THE FED - WEAK WHEN PUSHED INTO CRISIS MODE'), 'the Fed signs');
  assert.ok(text.includes('Fast cuts no fed funds 3.88% (Nov 2026), +0.25 pt in 6 months'), 'fast cuts read');
  assert.ok(text.includes('not inverted in the last year'), 'the curve read');
  assert.ok(text.includes('Emergency lending not read discount-window primary credit - arrives with the next early-warning fetch'), 'not fetched yet: says so, not "no"');
  assert.ok(text.includes('room to cut 3.88 pts'), 'out of room as context');
  assert.ok(text.includes('Neither banks nor the Fed show weakness: the credit move stays context.'), 'the verdict');
  assert.ok(/Banks \+ Fed together 1990 39 64% 18% 3 of 4 1 of 5/.test(text), 'the evidence row for both together');
  assert.ok(/Fed weakness \(fast cuts or a bull-steepening un-inversion\) 1955 143 51% 26% 7 of 10 7 of 24/.test(text), 'the Fed row');
  assert.ok(text.includes('Why these signs (the books and the professionals)'), 'the sources');
  assert.ok(/High yield .*on/.test(text) && text.includes('RECENT EPISODES'), 'the open episode in the table');
  assert.ok(h.includes('min-width:440px') && h.includes('overflow-x:auto'), 'tables scroll on a phone');
  const evil = JSON.parse(JSON.stringify(doc)); evil.now.read = '<img src=x onerror=alert(1)>'; evil.fact.text = '<script>x</script>';
  const he = C._contextHtml(evil);
  assert.ok(!he.includes('<img src=x') && !he.includes('<script>x'), 'text from the file is escaped');
  assert.ok(C._contextHtml(null).includes("arrives with TRAPP2-ANALYTICS' next Today's Trends run"), 'no file yet: says what it waits for');
  const bare = { series: { hy: doc.series.hy }, now: { asOf: '2026-12-18', episodeOn: [] } };
  assert.ok(C._contextHtml(bare).includes('No credit-stress episode on'), 'a partial file still renders');
  assert.ok(/credit\.js\?v=20260615z(248|[34]\d\d)"/.test(src('index.html')));   // z309 (Claude Duet): z248 or later
});

test('Z245 What comes next - the card reads the pipeline\'s own files (contract fixtures from transitions.py on the real regime read)', () => {
  const vm = require('vm');
  const sb = { window: {}, console, document: { readyState: 'complete', getElementById: () => null, addEventListener() {} } };
  vm.createContext(sb);
  vm.runInContext(src('whatnext.js'), sb);
  const W = sb.window.WhatNext;
  assert.ok(W && typeof W.html === 'function' && W.version >= 'z299');   // z306 (Claude Duet): this build or a later one
  const tr = JSON.parse(fs.readFileSync(path.join(ROOT, 'tests/fixtures/transitions_sample.json'), 'utf8'));
  const sc = JSON.parse(fs.readFileSync(path.join(ROOT, 'tests/fixtures/scorecard_sample.json'), 'utf8'));
  const h = W.html(tr, sc);
  // today's regime and its run, from the real 147 snapshots (2026-05-24 .. 12-22)
  assert.ok(h.includes('now <b style="color:var(--amber)">Neutral</b> · 3 snapshot(s) since 2026-12-19'), 'today and since when');
  assert.ok(h.includes('From here · next session') && h.includes('From here · 5 sessions on') && h.includes('From here · next month'));
  assert.ok(/tested on \d+ steps, each from the history before it/.test(h), 'the walk-forward line');
  assert.ok(h.includes('"it stays"'), 'compared with persistence');
  assert.ok(h.includes('Q1') && h.includes('Q4'), 'the quad matrix');
  // the prediction table: made / resolved / open, the one resolved miss (risk-off predicted, neutral happened)
  assert.ok(h.includes('<strong>regime</strong> · 4 made · 1 resolved · 3 open'), 'the regime record');
  assert.ok(h.includes('1:2026-12-18 → Risk-off') && h.includes('was Neutral ✗'), 'the resolved miss is shown as a miss');
  // probabilities in a row sum to ~100 % on the bars
  const nums = [...h.matchAll(/text-align:right;font-variant-numeric:tabular-nums">(\d+)%<\/span>/g)].map(m => +m[1]);
  assert.ok(nums.length >= 8, 'bars drawn');
  // nothing from the files reaches the page unescaped
  const evil = JSON.parse(JSON.stringify(tr));
  evil.families.regime.label = '<img src=x onerror=alert(1)>';
  assert.ok(!W.html(evil, sc).includes('<img src=x'), 'labels escaped');
  assert.ok(W.html(null, null).includes('Waiting for TRAPP2-ANALYTICS'), 'no file yet: says what it waits for');
  assert.ok(/whatnext\.js\?v=20260615z(299|3\d\d)"/.test(src('index.html')));   // z306: z299 or later
});

// ------------------------------------------------------------------------------------------------ z246 ---
const plain = x => JSON.parse(JSON.stringify(x));                     // values made inside the VM sandbox
function analystSandbox() {
  const vm = require('vm');
  const sb = { window: {}, console };
  vm.createContext(sb);
  vm.runInContext(src('analystcalls.js'), sb);
  return sb.window.AnalystCalls;
}
const MU_LIST = () => fs.readFileSync(path.join(ROOT, 'tests/fixtures/analyst_calls_mu.txt'), 'utf8');   // his screenshot 2, 12-19
const MU_BOFA = () => fs.readFileSync(path.join(ROOT, 'tests/fixtures/analyst_call_bofa_mu.txt'), 'utf8'); // his screenshot 1, 12-18

test('Z246 analyst calls - his $MU list post gives 15 calls, one per bank, each with its move, target, prior, rating and day', () => {
  const A = analystSandbox();
  const r = A.parse(MU_LIST(), { postedAt: '2026-12-19' });           // a Saturday post: "this week" = Mon 12-14 .. Fri 12-18
  assert.strictEqual(r.calls.length, 15);
  assert.ok(r.dayWords);
  const by = Object.fromEntries(r.calls.map(c => [c.firm, c]));
  const row = c => [c.ticker, c.action, c.target, c.targetPrior, c.rating, c.date, c.direction];
  assert.deepStrictEqual(row(by['Rosenblatt']), ['MU', 'raise', 2000, 1900, 'Buy', '2026-12-18', 'bullish']);
  assert.deepStrictEqual(row(by['Susquehanna']), ['MU', 'affirm', 1750, 1750, 'Positive', '2026-12-18', 'bullish']);
  assert.deepStrictEqual(plain(by['Susquehanna'].history), [{ action: 'cut', date: '2026-12-14', from: 2000, to: 1750 }]);
  assert.deepStrictEqual(row(by['Lynx Equity']), ['MU', 'raise', 1575, 1325, null, '2026-12-17', 'bullish']);
  assert.deepStrictEqual(row(by['Baird']), ['MU', 'maintain', 1520, 1520, 'Outperform', '2026-12-15', 'bullish']);
  assert.deepStrictEqual(row(by['Freedom Capital']), ['MU', 'cut', 1250, 1600, 'Buy', '2026-12-18', 'bullish']);   // a cut, still a Buy
  assert.deepStrictEqual(row(by['Bank of America']), ['MU', 'raise', 1100, 950, 'Buy', '2026-12-18', 'bullish']);
  assert.deepStrictEqual(plain(by['Bank of America'].history), [{ action: 'cut', date: '2026-12-14', from: 1550, to: 950 }]);
  assert.deepStrictEqual(row(by['UBS']), ['MU', 'maintain', 1100, 1100, 'Buy', '2026-12-17', 'bullish']);
  assert.deepStrictEqual(row(by['J.P. Morgan']), ['MU', 'cut', 1075, 1540, 'Overweight', '2026-12-18', 'bullish']);
  assert.strictEqual(by['BMO Capital Markets'].action, 'affirm');
  assert.strictEqual(by['TD Cowen'].tier, null);
  assert.strictEqual(by['J.P. Morgan'].tier, 'bulge bracket');
  assert.strictEqual(by['Baird'].tier, 'middle market');
});

test('Z246 analyst calls - the BofA post alone is 1 call; both posts pasted together are still 15 (the BofA $1,100 raise merged)', () => {
  const A = analystSandbox();
  const one = A.parse(MU_BOFA(), { postedAt: '2026-12-18' });
  assert.strictEqual(one.calls.length, 1);
  const c = one.calls[0];
  assert.deepStrictEqual([c.firm, c.ticker, c.action, c.target, c.date, c.direction], ['Bank of America', 'MU', 'raise', 1100, '2026-12-18', 'bullish']);
  assert.ok(/AI-driven memory demand/.test(c.writeup), 'the write-up is kept with the call');
  for (const posted of ['2026-12-18', '2026-12-19']) {                // the duplicate merges whichever day "Posted on" says
    const both = A.parse(MU_BOFA() + '\n' + MU_LIST(), { postedAt: posted });
    assert.strictEqual(both.calls.length, 15, posted);
    const bofa = both.calls.filter(x => x.firmId === 'bank-of-america');
    assert.strictEqual(bofa.length, 1);
    assert.deepStrictEqual([bofa[0].date, bofa[0].target, bofa[0].targetPrior, bofa[0].mergedDuplicate], ['2026-12-18', 1100, 950, 1]);
  }
});

test('Z246 analyst calls - nicknames map, look-alikes don\'t: "bofa", "Evercore ISI", "$MS" is a stock, "oil wells" is no bank, "$1,100 kept" is not $1.1M', () => {
  const A = analystSandbox();
  assert.strictEqual(A.firmByName('bofa').name, 'Bank of America');
  assert.strictEqual(A.firmByName('Evercore ISI').name, 'Evercore');
  assert.strictEqual(A.firmByName('RBC Capital Markets').name, 'RBC');
  let r = A.parse('bofa raises $NVDA price target to $250 from $220, reiterates Buy', { postedAt: '2026-12-22' });
  assert.deepStrictEqual(plain(r.calls).map(c => [c.firm, c.ticker, c.action, c.target, c.targetPrior, c.rating]), [['Bank of America', 'NVDA', 'raise', 250, 220, 'Buy']]);
  r = A.parse('$MS trades higher after earnings; oil wells shut in Texas', { postedAt: '2026-12-22' });
  assert.strictEqual(r.calls.length, 0);
  r = A.parse('Morgan Stanley downgrades $TSLA to Underweight from Equal Weight, price target cut to $300', { postedAt: '2026-12-22' });
  assert.deepStrictEqual(plain(r.calls).map(c => [c.firm, c.action, c.rating, c.ratingPrior, c.target, c.direction]), [['Morgan Stanley', 'downgrade', 'Underweight', 'Equal Weight', 300, 'bearish']]);
  assert.strictEqual(A.toAppCall(r.calls[0], {}).note, 'downgrade + cut · PT $300 · Underweight (from Equal Weight)');
  r = A.parse('Goldman upgrades $AMD to Buy; Barclays cuts $INTC PT to $20 · Wells Fargo cuts $QCOM to Underweight; target $18 (from $25)', { postedAt: '2026-12-22' });
  assert.deepStrictEqual(plain(r.calls).map(c => [c.firm, c.ticker, c.action, c.target, c.targetPrior, c.rating, c.direction]),
    [['Goldman Sachs', 'AMD', 'upgrade', null, null, 'Buy', 'bullish'], ['Barclays', 'INTC', 'cut', 20, null, null, 'bearish'], ['Wells Fargo', 'QCOM', 'downgrade', 18, 25, 'Underweight', 'bearish']]);
  r = A.parse('Goldman Sachs initiates $AAPL at Neutral', { postedAt: '2026-12-22' });
  assert.deepStrictEqual(plain(r.calls).map(c => [c.firm, c.action, c.rating, c.target, c.direction]), [['Goldman Sachs', 'initiate', 'Neutral', null, 'neutral']]);   // no target: still a call
  r = A.parse('UBS $1,100 - Buy kept Thursday', { postedAt: '2026-12-19', ticker: 'MU' });
  assert.strictEqual(r.calls[0].target, 1100);
  r = A.parse('UBS reiterates Buy on $MU, price target $1,100', { postedAt: '2026-12-17' });
  const later = A.parse('UBS reiterates Buy on $MU, price target $1,100', { postedAt: '2027-03-10' }).calls[0];
  assert.ok(!A.sameCall(r.calls[0], later), 'the same target reiterated months later is a new call');
  assert.ok(A.sameCall(r.calls[0], Object.assign({}, later, { date: '2026-12-19' })), '… two days apart it is the same call');
  assert.strictEqual(A.weekdayDate('Monday', '2026-12-22'), '2026-12-21');   // a Tuesday paste: this week's Monday
  assert.strictEqual(A.weekdayDate('Friday', '2026-12-22'), '2026-12-18');   // … and last Friday, never a future day
  r = A.parse('Citi cuts price target to $90', { postedAt: '2026-12-22' });
  assert.ok(r.warnings.length && r.calls[0].ticker === null, 'no ticker: a warning, the call is not added unticked');
});

test('Z246 firms - every firm on his 12-21 tier list (STATUS §1r entry 19) is there with its tier; research arms are aliases', () => {
  const A = analystSandbox();
  const his = {
    'bulge bracket': ['JPMorgan', 'Goldman Sachs', 'Morgan Stanley', 'Bank of America', 'Citi'],
    'elite boutique': ['Centerview Partners', 'Evercore', 'Lazard', 'Moelis & Company', 'PJT Partners', 'Perella Weinberg Partners', 'Qatalyst Partners'],
    'global bank': ['Wells Fargo', 'RBC Capital Markets', 'BNP Paribas', 'HSBC', 'Mizuho', 'Mitsubishi UFJ', 'Nomura'],
    'middle market': ['Jefferies', 'Houlihan Lokey', 'William Blair', 'Piper Sandler', 'Raymond James', 'Baird'],
  };
  let n = 0;
  for (const [tier, names] of Object.entries(his)) for (const name of names) {
    const f = A.firmByName(name);
    assert.ok(f, name);
    assert.strictEqual(f.tier, tier, name);
    n++;
  }
  assert.strictEqual(n, 25);
  assert.strictEqual(A.FIRMS.filter(f => f.tier).length, 25, 'tiers only for his 25 - the rest are untiered until he says');
  const ids = A.FIRMS.map(f => f.id);
  assert.strictEqual(new Set(ids).size, ids.length, 'one id per firm');
  ids.forEach(id => assert.ok(/^[a-z0-9-]+$/.test(id), id));
  const alias = new Map();
  for (const f of A.FIRMS) for (const a of [f.name].concat(f.aliases)) {
    const k = a.toLowerCase();
    assert.ok(!alias.has(k) || alias.get(k) === f.id, `"${a}" names two firms`);
    alias.set(k, f.id);
  }
  assert.strictEqual(A.firmByName('RBC Capital Markets').home, 'RY.TO');
  for (const seen of ['Rosenblatt', 'Susquehanna', 'Lynx Equity', 'Cantor Fitzgerald', 'BMO Capital', 'Freedom Capital', 'TD Cowen', 'Wedbush', 'Melius Research', 'Needham', 'UBS', 'Deutsche Bank', 'Barclays', 'Bernstein', 'Evercore ISI'])
    assert.ok(A.firmByName(seen), seen + ' (his screenshots + the call tracker)');
});

test('Z246 analyst calls - the app record, the backend rows (owner only, insert-only), the paste card, neutral calls not scored', async () => {
  const A = analystSandbox();
  const c = A.parse(MU_LIST(), { postedAt: '2026-12-19' }).calls.find(x => x.firmId === 'bank-of-america');
  const a = A.toAppCall(c, { author: '@therotationwire', postedAt: '2026-12-19' });
  assert.deepStrictEqual([a.source, a.firmId, a.ticker, a.direction, a.date, a.target, a.targetPrior, a.rating, a.sourceAuthor],
    ['Bank of America', 'bank-of-america', 'MU', 'bullish', '2026-12-18', 1100, 950, 'Buy', '@therotationwire']);
  assert.strictEqual(a.note, 'raise · PT $1100 (from $950) · Buy');
  let posts = [];
  const fakeFetch = async (url, init) => { posts.push([url.replace(/^.*\/rest\/v1\//, ''), JSON.parse(init.body), init.headers.Prefer]); return { ok: true }; };
  let r = await A.pushToBackend([a], { url: 'https://x.supabase.co', signedIn: false, fetch: fakeFetch, headers: {} });
  assert.strictEqual(r.sent, 0); assert.strictEqual(posts.length, 0);                 // a visitor: nothing sent
  r = await A.pushToBackend([a], { url: 'https://x.supabase.co', signedIn: true, fetch: fakeFetch, headers: { Prefer: 'resolution=ignore-duplicates,return=minimal' } });
  assert.strictEqual(r.sent, 1);
  assert.deepStrictEqual(posts.map(p => p[0]), ['firms?on_conflict=id', 'analyst_calls?on_conflict=id']);
  assert.strictEqual(posts[1][1][0].id, 'bank-of-america|MU|2026-12-18|1100|raise');
  assert.strictEqual(posts[1][1][0].firm_id, 'bank-of-america');
  assert.deepStrictEqual(posts[1][1][0].history, [{ action: 'cut', date: '2026-12-14', from: 1550, to: 950 }]);
  assert.ok(/ignore-duplicates/.test(posts[1][2]), 'insert-only: a call already there is left as it is');
  const page = src('pages/probability.js');
  assert.ok(page.includes('_analystPasteCard(today)') && page.includes('_wireAnalystPaste(host)'));
  assert.ok(page.includes('AC.pushToBackend(mine)'), 'Sync also catches the backend copy up (insert-only)');
  assert.ok(/analystcalls\.js\?v=20260615z(2\d\d|3\d\d)/.test(src('index.html')));
  const { scoreCall } = load(['scoreCall', 'callOutcome', '_callCloses', 'rangeCallOutcome'], { globals: { _callPriceAt: (t, d) => (String(d).slice(0, 10) === '2026-12-18' ? 100 : 110) } });   // z330: + its rules
  const { callsBySource } = load(['callsBySource'], { globals: { window: { AnalystCalls: A }, callsScorecard: list => ({ n: list.length, pending: 0, winRate: null }) } });
  const board = callsBySource([{ source: 'Evercore ISI' }, { source: 'Evercore' }, { source: 'Me' }], '1M');
  assert.deepStrictEqual(board.map(x => [x.source, x.n]).sort(), [['Evercore', 2], ['Me', 1]]);
  const n = scoreCall({ ticker: 'AAPL', date: '2026-12-18', direction: 'neutral', priceAtCall: 100 });
  assert.strictEqual(n.retPct, null); assert.strictEqual(n.win, null); assert.strictEqual(n.rawPct, 10);
  const b = scoreCall({ ticker: 'AAPL', date: '2026-12-18', direction: 'bullish', priceAtCall: 100 });
  // z330 (Collin 12-29 0841 ET): a rating with no level and no date is OPEN with its return, not a win that flips daily
  assert.deepStrictEqual([b.win, b.status, b.retPct], [null, 'open', 10]);
});

// ------------------------------------------------------------------------------------------------ z249 ---
test('Z249 equity stakes both ways - Amazon owns Anthropic, Anthropic is owned by Amazon (contract fixture from stakes.py on the real data)', () => {
  const vm = require('vm');
  const sb = { window: {}, console, document: { getElementById: () => null } };
  vm.createContext(sb);
  vm.runInContext(src('stakes.js'), sb);
  const St = sb.window.Stakes;
  assert.ok(St && St.version === 'z249' && typeof St.html === 'function');
  const doc = JSON.parse(fs.readFileSync(path.join(ROOT, 'tests/fixtures/stakes_sample.json'), 'utf8'));
  const prices = { ANT: 150, AMZN: 270 }, caps = { AMZN: 2.9e12, ANT: 2.0e12 };
  const ctx = { price: t => prices[t] || null, mcap: t => caps[t] || null, name: t => ({ ANT: 'Anthropic', AMZN: 'Amazon.com' }[t] || null), money: v => St._usd(v) };
  const txt = h => h.replace(/<[^>]+>/g, ' ').replace(/&amp;/g, '&').replace(/\s+/g, ' ');
  // the holder's page
  const a = txt(St.html(doc, 'AMZN', ctx));
  assert.ok(a.includes('WHAT AMZN OWNS'), 'the holder side');
  assert.ok(a.includes('ANT Anthropic 1,936,452,353 Class N 14.5%'), a.slice(0, 400));
  assert.ok(a.includes('$290.5B') && a.includes('$522.6B'), 'value now at the live $150 and the converted maximum');
  assert.ok(a.includes('23.4%'), 'the converted maximum as a percent');
  assert.ok(a.includes('$1.9B'), '$ per $1 of ANT');
  assert.ok(a.includes('10.0%'), "the stake as a share of Amazon's market cap ($290.5B / $2.9T)");
  assert.ok(a.includes('$18.0B') && a.includes('$272.5B') && a.includes('×16.1'), 'cash paid, the gain on it and the multiple');
  assert.ok(a.includes('not yet checked'), 'not checked against the filing yet: says so');
  assert.ok(a.includes('The value is not cash flow'), "entry 7's accounting note");
  assert.ok(/BETA .*5\.3% of the class \(13G\)/.test(a), 'a 13G stake beside it, at its filed class percent');
  // the holding's page
  const o = txt(St.html(doc, 'ANT', ctx));
  assert.ok(o.includes('WHO OWNS ANT - COMPANIES · 8 from the prospectus hold 29.2%'), o.slice(0, 300));
  assert.ok(o.includes('AMZN Amazon.com 1,936,452,353 Class N') && o.indexOf('AMZN') < o.indexOf('GOOGL') && o.indexOf('GOOGL') < o.indexOf('NVDA'), 'largest first');
  assert.ok(o.includes('$20.0B+'), "Google's cost is partial: '+' and no gain");
  assert.ok(/TSM .*6,024,096 Class N .*TSMC Partners/.test(o), 'TSMC Partners named');
  // checked in the filing: the ✓ links to the 424B4
  const ok = JSON.parse(JSON.stringify(doc));
  ok.stakes.forEach(r => { if (r.kind === 'prospectus') { r.checked = true; r.checkedIn = { form: '424B4', url: 'https://www.sec.gov/Archives/edgar/data/2130357/x/d424b4.htm', filed: '2026-11-18' }; } });
  assert.ok(St.html(ok, 'ANT', ctx).includes('424B4 ✓'), 'checked');
  // no live price: the SEC run's, marked *
  const noLive = Object.assign({}, ctx, { price: () => null });
  assert.ok(txt(St.html(doc, 'AMZN', noLive)).includes('$287.6B*'), "the SEC run's price, starred");
  // nothing to show: nothing rendered; text from the file escaped
  assert.strictEqual(St.html(doc, 'ZZZZ', ctx), '');
  const evil = JSON.parse(JSON.stringify(doc)); evil.holdings.ANT.name = '<img src=x onerror=alert(1)>';
  assert.ok(!St.html(evil, 'AMZN', ctx).includes('<img src=x'), 'escaped');
  const page = src('pages/company.js');
  assert.ok(page.includes('<div id="company-stakes"></div>') && page.includes("window.Stakes.renderInto('company-stakes', s.ticker)"));
  assert.ok(src('index.html').includes('stakes.js?v=20260615z249'));
});

// -------------------------------------------------------------------------------------------------- run ---
// ------------------------------------------------------------------------------------------------ z244 ---
test('Z244 only the owner\'s device writes analytics_kv - a visitor\'s app (public anon key) pushed a restored, shorter NVDA thesis', async () => {
  const sent = [];
  const G = {};
  const mk = (owner, merging) => load(['_analyticsOwnerDevice', 'analyticsSupabasePushKV'], {   // z318: the owner's device = signed in
    pre: `let _analyticsLastPushError = null; const _xtSync = { mergeDepth: ${merging ? 1 : 0} }; G.err = () => _analyticsLastPushError;`,
    globals: {
      G, analyticsSupabaseConfigured: () => true, hasGitHubToken: () => owner, portAuthSignedIn: () => owner, portAuthEnsureFresh: async () => owner,
      loadTheses: () => [{ id: 't1792449969190', ticker: 'NVDA', probTimeline: [1, 2] }], loadCalls: () => [], callsBySource: () => [], scoreCall: c => c,
      getAnalyticsSupabaseUrl: () => 'https://gixs.supabase.co', _analyticsWriteHeaders: h => h || {},
      fetch: async (url, init) => { sent.push([url, JSON.parse(init.body)]); return { ok: true, text: async () => '' }; },
    },
  });
  // 0747 ET 12-22: a fresh browser (no token, not signed in) restored XTRAPP's copy and pushed it - now it pushes nothing
  let f = mk(false, false);
  assert.strictEqual(await f.analyticsSupabasePushKV(), 0);
  assert.strictEqual(G.err(), 'not-owner');
  assert.strictEqual(sent.length, 0);
  // the owner's device while it merges a copy (XTRAPP / the repo): not an edit, nothing pushed
  f = mk(true, true);
  assert.strictEqual(await f.analyticsSupabasePushKV(), 0);
  assert.strictEqual(sent.length, 0);
  // the owner's device, a real save: pushed
  f = mk(true, false);
  assert.strictEqual(await f.analyticsSupabasePushKV(), 1);
  assert.strictEqual(sent.length, 1);
  assert.strictEqual(sent[0][1][0].key, 'probability:NVDA');
  // signed in as the owner and the analytics tables in the PORT project: the write carries the owner's session, else the anon key
  const ANON = 'eyJhbGciOiJIUzI1NiJ9.eyJyb2xlIjoiYW5vbiJ9.YW5vbg';   // z345: a legacy (JWT) anon key keeps Bearer; see Z345
  const hdr = (sess, portUrl) => load(['_sbIsJwt', '_sbAuthHeaders', '_analyticsWriteHeaders'], { globals: {
    getAnalyticsSupabaseAnon: () => ANON, _portAuthGet: () => sess, getPortSupabaseUrl: () => portUrl, getAnalyticsSupabaseUrl: () => 'https://gixs.supabase.co' } })._analyticsWriteHeaders();
  assert.strictEqual(hdr({ access_token: 'owner-jwt' }, 'https://gixs.supabase.co').Authorization, 'Bearer owner-jwt');
  assert.strictEqual(hdr({ access_token: 'owner-jwt' }, 'https://other.supabase.co').Authorization, 'Bearer ' + ANON);
  assert.strictEqual(hdr(null, 'https://gixs.supabase.co').Authorization, 'Bearer ' + ANON);
  assert.strictEqual(hdr(null, '').apikey, ANON);
  assert.ok(/not-owner/.test(src('pages/probability.js')), 'the Calls sync button says why nothing was sent');
});

// ------------------------------------------------------------------------------------------------ z318 ---
test('Z318 theses and calls go to the database only from the signed-in owner, and the buttons say why when nothing was sent', async () => {
  // token: this device holds the GitHub token; session: 'live' | 'ended' (refresh refused) | 'offline' (no answer) | null; http: the database's answer
  const run = async ({ token = false, session = null, http = 201 }) => {
    let sess = session; const sent = [];
    const f = load(['_analyticsOwnerDevice', 'analyticsPushWhy', 'analyticsSupabasePushKV'], {
      pre: 'let _analyticsLastPushError = "http-500"; const _xtSync = { mergeDepth: 0 }; box.err = () => _analyticsLastPushError;',
      globals: {
        box: run, analyticsSupabaseConfigured: () => true, hasGitHubToken: () => token, portAuthSignedIn: () => !!sess,
        portAuthEnsureFresh: async () => { if (sess === 'ended') sess = null; return sess === 'live'; },
        loadTheses: () => [{ id: 't1', ticker: 'AAA' }], loadCalls: () => [{ id: 'c1', ticker: 'AAA' }], callsBySource: () => [], scoreCall: c => c,
        getAnalyticsSupabaseUrl: () => 'https://x.supabase.co', _analyticsWriteHeaders: h => h || {},
        fetch: async (url, init) => { sent.push(JSON.parse(init.body).map(r => r.key)); return { ok: http < 300, status: http, text: async () => '' }; },
      },
    });
    const n = await f.analyticsSupabasePushKV();
    return { n, sent, err: run.err(), why: f.analyticsPushWhy(run.err()) };
  };
  let r = await run({ session: 'live' });
  assert.strictEqual(r.n, 6);                                                 // 1 thesis, 1 call, 4 leaderboards
  assert.deepStrictEqual(r.sent[0].slice(0, 2), ['probability:AAA', 'call:c1']);
  assert.strictEqual(r.err, null);                                            // an older failure doesn't stick
  assert.strictEqual(r.why, '');
  // the GitHub token alone no longer writes the database (it would go out with the public anon key, which is refused)
  for (const c of [{ token: true }, { token: true, session: 'ended' }, { session: 'ended' }]) {
    r = await run(c);
    assert.deepStrictEqual([r.n, r.sent.length, r.err], [0, 0, 'signed-out'], JSON.stringify(c));
    assert.ok(/sign in under Data Sources/.test(r.why) && /still saved on this device/.test(r.why), r.why);
  }
  r = await run({});
  assert.deepStrictEqual([r.n, r.sent.length, r.err], [0, 0, 'not-owner']);   // a visitor
  r = await run({ session: 'offline' });
  assert.deepStrictEqual([r.n, r.sent.length, r.err], [0, 0, 'network']);
  assert.ok(/no answer from Supabase/.test(r.why));
  r = await run({ session: 'live', http: 403 });                              // signed in to an account that isn't the owner's
  assert.deepStrictEqual([r.n, r.err], [0, 'forbidden']);
  assert.ok(/only from the owner's sign-in/.test(r.why));
  // nothing in the site still tells anyone to open the table to the public key
  for (const file of ['app.js', 'index.html', 'pages/probability.js']) assert.ok(!/run analytics_anon_write\.sql/.test(src(file)), file);
  assert.ok(/analyticsPushWhy/.test(src('pages/probability.js')));
});

// ------------------------------------------------------------------------------------------------ z322 ---
test('Z322 a sync\'s answer shows beside the button that was pressed, not only in the Valuation page\'s toolbar', async () => {
  // the live check after z318: signed out, Sync to Supabase on Probability showed nothing - flashStatus writes to #status,
  // which is inside the Valuation page
  const html = src('index.html');
  const panel = id => { const at = html.indexOf(`id="${id}"`); assert.ok(at > 0, id); const m = [...html.slice(0, at).matchAll(/data-panel="([a-z]+)"/g)]; return m[m.length - 1][1]; };
  assert.strictEqual(panel('status'), 'valuation');
  assert.strictEqual(panel('prob-status'), 'probability');
  const beside = (btn, st) => { const a = html.indexOf(`id="${btn}"`), b = html.indexOf(`id="${st}"`); assert.ok(a > 0 && b > a && b - a < 700, `${st} sits just after ${btn}`); };
  beside('prob-sync-supabase-btn', 'prob-status');
  beside('analytics-supabase-sync-btn', 'analytics-supabase-status');

  const run = async ({ kv = 0, err = null }) => {
    const els = { 'prob-status': { style: {} }, 'analytics-supabase-status': { style: {} } }, flashed = [];
    const app = src('app.js'), at = app.indexOf("document.getElementById('prob-sync-supabase-btn')?.addEventListener('click', async () => {");
    assert.ok(at > 0);
    const body = app.slice(app.indexOf('async () => {', at), app.indexOf('\n});', at) + 2).replace(/\r/g, '');
    const btn = { textContent: 'Sync to Supabase', disabled: false };
    const f = load(['analyticsPushWhy', 'analyticsSyncSay', 'analyticsSupabasePushAll', 'analyticsPushedWords'], {   // z326: + the wording
      pre: `let _analyticsLastPushError = null, _analyticsLastPushCounts = null; box.setErr = v => { _analyticsLastPushError = v; }; const press = ${body}; box.press = () => press();`,
      globals: {
        box: run, document: { getElementById: id => (id === 'prob-sync-supabase-btn' ? btn : els[id] || null) }, flashStatus: (m, c) => flashed.push([m, c]),
        analyticsSupabaseConfigured: () => true, analyticsSupabasePushKV: async () => { run.setErr(err); return kv; },
      },
    });
    await run.press();
    const all = await f.analyticsSupabasePushAll();
    assert.strictEqual(btn.textContent, 'Sync to Supabase'); assert.strictEqual(btn.disabled, false);
    return { prob: els['prob-status'], src: els['analytics-supabase-status'], flashed, all };
  };
  let r = await run({ err: 'not-owner' });                                    // a visitor, or his device signed out
  for (const el of [r.prob, r.src]) {
    assert.ok(/^Not sent: sign in under Data Sources/.test(el.textContent), el.textContent);
    assert.strictEqual(el.style.color, 'var(--red)');
  }
  assert.strictEqual(r.flashed.length, 2);                                    // the Valuation toolbar still gets it
  r = await run({ kv: 9 });
  assert.ok(/^Sent 9 rows to Supabase/.test(r.prob.textContent) && /^Sent 9 rows to Supabase/.test(r.src.textContent), r.prob.textContent);   // z326 wording
  assert.strictEqual(r.prob.style.color, 'var(--green)');
  assert.strictEqual(r.all.kv, 9);
  r = await run({});                                                          // signed in, nothing saved on this device
  assert.ok(/^Nothing to send yet/.test(r.prob.textContent) && /^Nothing to push yet/.test(r.src.textContent));
});

// ------------------------------------------------------------------------------------------------ z243 ---
// numeraire.js is one closure, so it is run whole in a small sandbox (no page) and read through window.Numeraire.
function numeraireSandbox(loader) {
  const vm = require('vm');
  const sb = {
    window: {}, console, Promise, Date, Math, JSON, Intl, setTimeout, clearTimeout, setInterval, clearInterval,
    document: { readyState: 'complete', querySelector: () => null, getElementById: () => null, addEventListener() {},
                head: { appendChild() {} }, body: { appendChild() {} }, createElement: () => ({ style: {}, setAttribute() {}, appendChild() {} }) },
    localStorage: { getItem: () => null, setItem() {}, removeItem() {} },
    state: { stockbook: { rows: [] } },
  };
  if (loader) sb.loadStockBook = loader(sb);
  vm.createContext(sb);
  vm.runInContext(src('numeraire.js'), sb);
  return sb;
}

test('Z243 Units picker - it loads the books itself: "gold" read "No asset in the books matches." until the Stock Book was opened', async () => {
  let loads = 0;
  const sb = numeraireSandbox(s => async () => {
    loads++;
    await new Promise(r => setTimeout(r, 5));
    s.state.stockbook.rows = [{ ticker: 'GOLD', name: 'Gold.com, Inc.', price: 37.67 }, { ticker: 'GC=F', name: 'Gold Feb 27', price: 3603.4 }];
  });
  const N = sb.window.Numeraire;
  assert.ok(N && typeof N.ensureBooks === 'function', 'window.Numeraire.ensureBooks');
  // the 12-22 0748 ET cloud-browser check: landing on Valuation, the picker said nothing matched and offered USD / EUR / JPY only
  assert.ok(/^Loading the books/.test(N._listNote('gold', 0, true)), 'while the books load, the list says so');
  assert.strictEqual(N._listNote('gold', 2484, false), 'No asset in the books matches.');
  assert.strictEqual(N._listNote('', 0, true), '', 'no query, no note');
  const a = N.ensureBooks(), b = N.ensureBooks();
  assert.strictEqual(a, b, 'one load, shared by every caller');
  assert.strictEqual(await a, true);
  assert.strictEqual(loads, 1);
  assert.strictEqual(await N.ensureBooks(), true);
  assert.strictEqual(loads, 1, 'books in: no second load');
  // a page without the Stock Book loader: no load, no error
  const bare = numeraireSandbox(null).window.Numeraire;
  assert.strictEqual(await bare.ensureBooks(), false);
  // the picker and a saved unit both ask for the books
  const code = src('numeraire.js');
  assert.ok(/place\(\);\s*\n\s*ensureBooks\(\);/.test(code), 'openPop asks for the books');
  assert.ok(/if \(saved && saved !== 'USD'\) \{[\s\S]{0,200}ensureBooks\(\);/.test(code), 'a unit saved from an earlier visit asks too');
  assert.ok(/numeraire\.js\?v=20260615z(2(4[3-9]|[5-9]\d)|[3-9]\d\d)/.test(src('index.html')));   // z243 or later (z310: past z299 too)
});

// ------------------------------------------------------------------------------------------------ z242 ---
function cpiGapSeries() {                    // +0.25 % a month, 2024-01 .. 2026-12, no 2025-10 row (the shutdown)
  const obs = []; let v = 300, y = 2024, m = 1;
  while (y < 2026 || (y === 2026 && m <= 12)) {
    if (!(y === 2025 && m === 10)) obs.push({ date: `${y}-${String(m).padStart(2, '0')}-01`, value: +v.toFixed(4) });
    v *= 1.0025; m++; if (m > 12) { m = 1; y++; }
  }
  return obs;
}
function rowsBack(raw, k) {                  // the pre-z242 rule, kept here only to show what changed
  const out = [];
  for (let i = k; i < raw.length; i++) if (raw[i - k].value > 0) out.push({ date: raw[i].date, yoy: raw[i].value / raw[i - k].value - 1 });
  return out;
}

test('Z242 CPI year-on-year by date - with no 2025-10 CPI every month is a 12-month change (rows-back made Nov 2025 - Oct 2026 13-month)', () => {
  const { computeYoYSeriesFromFred } = load(['computeYoYSeriesFromFred', '_quadMonthShift']);
  const raw = cpiGapSeries(), TRUE = Math.pow(1.0025, 12) - 1;
  const yoy = computeYoYSeriesFromFred(raw, 12);
  const at = d => yoy.find(p => p.date === d);
  for (const p of yoy) {
    if (p.date === '2026-10-01') continue;
    near(p.yoy, TRUE, 2e-6, p.date);          // 4-decimal levels: a few e-7
    assert.ok(!p.interpolated, p.date);
  }
  assert.ok(at('2026-10-01').interpolated, '2026-10 compares with an interpolated 2025-10');
  near(at('2026-10-01').yoy, TRUE, 3e-5, '2026-10');
  assert.ok(!at('2025-10-01'), 'no point for a month FRED does not have');
  assert.strictEqual(yoy[0].date, '2025-01-01');
  const old = rowsBack(raw, 12), o = d => old.find(p => p.date === d).yoy;
  near(o('2026-08-01'), Math.pow(1.0025, 13) - 1, 2e-6, 'before: 2026-08 was a 13-month change');
  near(o('2026-11-01'), TRUE, 2e-6, 'before: 2026-11 already right (the gap is > 12 rows back)');
});

test('Z242 no gap = the old result exactly (monthly CPI, quarterly GDP); the quad history\'s inflation RoC for 2026-11 reads ~0, not the 13-month -0.26 pt', () => {
  const f = load(['computeYoYSeriesFromFred', '_quadMonthShift', 'buildQuadHistory', 'classifyQuad']);
  const full = []; let v = 250; for (let i = 0; i < 40; i++) { const y = 2023 + Math.floor(i / 12), m = 1 + (i % 12); full.push({ date: `${y}-${String(m).padStart(2, '0')}-01`, value: +(v *= 1 + 0.001 * ((i * 7) % 5)).toFixed(3) }); }
  assert.deepStrictEqual(f.computeYoYSeriesFromFred(full, 12), rowsBack(full, 12));
  const gdp = []; let g = 20000; for (let i = 0; i < 16; i++) { const y = 2023 + Math.floor(i / 4), m = 1 + 3 * (i % 4); gdp.push({ date: `${y}-${String(m).padStart(2, '0')}-01`, value: +(g *= 1.006 + 0.001 * (i % 3)).toFixed(1) }); }
  assert.deepStrictEqual(f.computeYoYSeriesFromFred(gdp, 4), rowsBack(gdp, 4));
  // the Macro tab's path: CPI with the gap + GDP -> buildQuadHistory
  const raw = cpiGapSeries();
  const gq = []; g = 20000; for (let i = 0; i < 16; i++) { const y = 2023 + Math.floor(i / 4), m = 1 + 3 * (i % 4); gq.push({ date: `${y}-${String(m).padStart(2, '0')}-01`, value: +(g *= 1.005).toFixed(1) }); }
  const hist = f.buildQuadHistory(f.computeYoYSeriesFromFred(gq, 4), f.computeYoYSeriesFromFred(raw, 12), 30);
  const nov = hist.find(h => h.date === '2026-11-01');
  assert.ok(nov && Math.abs(nov.inflationRoC) < 1e-4, `2026-11 inflation RoC ${nov && nov.inflationRoC}`);
  const before = f.buildQuadHistory(f.computeYoYSeriesFromFred(gq, 4), rowsBack(raw, 12), 30).find(h => h.date === '2026-11-01');
  assert.ok(before.inflationRoC < -0.002, `before: ${before.inflationRoC} (the wrap's 'official' biased down)`);
});

// ------------------------------------------------------------------------------------------------ z241 ---
function fakeStorage() {
  const m = new Map();
  return { getItem: k => (m.has(k) ? m.get(k) : null), setItem: (k, v) => m.set(k, String(v)), removeItem: k => m.delete(k), _m: m };
}
function callsKit() {
  const localStorage = fakeStorage(), log = [];
  const g = {
    localStorage,
    _xtrappSoon: why => log.push('xtrapp:' + why),
    analyticsSupabaseConfigured: () => true,
    analyticsSupabasePushKV: () => { log.push('supabase'); return Promise.resolve(1); },
  };
  const pre = "const CALLS_STORAGE = 'valuatio.calls.v1'; const CALLS_DELETED = 'valuatio.calls.deleted.v1';";
  const f = load(['loadCalls', 'saveCalls', 'loadCallTombstones', 'removeCall', 'mergeCalls'], { pre, globals: g });
  return Object.assign(f, { localStorage, log });
}

test('Z241 keep-forever - a saved call goes to XTRAPP and Supabase at once; removing one is recorded, not silent', () => {
  const k = callsKit();
  // the constants the test assumes are the shipped ones
  assert.ok(src('app.js').includes("const CALLS_STORAGE = 'valuatio.calls.v1';"));
  assert.ok(src('app.js').includes("const CALLS_DELETED = 'valuatio.calls.deleted.v1';"));
  const a = { id: 'SPY-2026-12-18-1', source: 'Me', ticker: 'SPY', direction: 'bullish', date: '2026-12-18', createdAt: '2026-12-18T10:00:00Z' };
  const b = { id: 'MU-2026-12-19-2', source: 'Citi', ticker: 'MU', direction: 'bullish', date: '2026-12-19', createdAt: '2026-12-19T10:00:00Z' };
  k.saveCalls([a, b]);
  assert.deepStrictEqual(k.loadCalls().map(c => c.id), [a.id, b.id]);
  assert.deepStrictEqual(k.log, ['xtrapp:calls', 'supabase']);      // before z241: neither - the call stayed in this browser
  k.log.length = 0;
  assert.strictEqual(k.removeCall(a.id), true);
  assert.deepStrictEqual(k.loadCalls().map(c => c.id), [b.id]);
  const dead = k.loadCallTombstones();
  assert.ok(/^\d{4}-\d\d-\d\dT/.test(dead[a.id]), 'the removal is recorded with its time');
  assert.deepStrictEqual(k.log, ['xtrapp:calls', 'supabase']);      // and travels at once
  assert.strictEqual(k.removeCall(''), false);
  // the button asks first and goes through removeCall (pages/probability.js)
  const page = src('pages/probability.js');
  const i = page.indexOf("querySelectorAll('[data-callrm]')");
  const handler = page.slice(i, page.indexOf('}));', i));
  assert.ok(/confirm\(/.test(handler) && /removeCall\(id\)/.test(handler), 'the remove button confirms, then removeCall');
});

test('Z241 keep-forever - merging another copy never drops a call: adds, newer edit wins, only the owner\'s removal removes', () => {
  const k = callsKit();
  const c1 = { id: 'c1', ticker: 'AAPL', createdAt: '2026-12-01T00:00:00Z', note: 'old' };
  const c2 = { id: 'c2', ticker: 'MSFT', createdAt: '2026-12-02T00:00:00Z' };
  const c3 = { id: 'c3', ticker: 'NVDA', createdAt: '2026-12-03T00:00:00Z' };
  k.saveCalls([c1, c2, c3]); k.log.length = 0;
  const c1new = Object.assign({}, c1, { note: 'edited', editedAt: '2026-12-10T00:00:00Z' });
  const c1stale = Object.assign({}, c1, { note: 'stale copy' });
  const c4 = { id: 'c4', ticker: 'MU', createdAt: '2026-12-19T00:00:00Z' };
  // another device: has c4 (new), an edit of c1, and removed c3
  let n = k.mergeCalls([c1new, c4, { id: 'c3', ticker: 'NVDA' }], { c3: '2026-12-20T00:00:00Z' });
  assert.strictEqual(n, 1);
  assert.deepStrictEqual(k.loadCalls().map(c => c.id).sort(), ['c1', 'c2', 'c4']);
  assert.strictEqual(k.loadCalls().find(c => c.id === 'c1').note, 'edited');
  assert.ok(k.loadCallTombstones().c3, 'the removal is kept on this device too');
  // an older copy never overwrites the newer edit; an empty copy drops nothing
  k.mergeCalls([c1stale], {});
  assert.strictEqual(k.loadCalls().find(c => c.id === 'c1').note, 'edited');
  k.mergeCalls([], {});
  assert.deepStrictEqual(k.loadCalls().map(c => c.id).sort(), ['c1', 'c2', 'c4']);
  // a removed call does not come back from a copy that still has it
  k.mergeCalls([{ id: 'c3', ticker: 'NVDA', createdAt: '2026-12-30T00:00:00Z' }], {});
  assert.ok(!k.loadCalls().some(c => c.id === 'c3'));
  assert.deepStrictEqual(k.log, [], 'a merge writes this device only - no push loop');
});

test('Z241 keep-forever - the calls ride in XTRAPP and in the PORT file, and the PORT import merges them', () => {
  const pay = extract('_buildXtrappPayload');
  assert.ok(pay.includes("calls: (typeof loadCalls === 'function') ? loadCalls() : [],"), 'XTRAPP payload: calls');
  assert.ok(pay.includes("callsDeleted: (typeof loadCallTombstones === 'function') ? loadCallTombstones() : {},"), 'XTRAPP payload: removals');
  assert.ok(/mergeCalls\(Array\.isArray\(j\.calls\) \? j\.calls : \[\], j\.callsDeleted \|\| \{\}\)/.test(src('app.js')), 'XTRAPP read merges calls');
  const k = callsKit();
  const call = { id: 'c9', ticker: 'GLD', createdAt: '2026-12-21T00:00:00Z' };
  k.saveCalls([call]);
  const { buildProbabilityData, applyProbabilityImport } = load(['buildProbabilityData', 'applyProbabilityImport'], {
    pre: 'const loadTheses = () => [];',
    globals: { loadCalls: k.loadCalls, loadCallTombstones: k.loadCallTombstones, mergeCalls: k.mergeCalls },
  });
  const doc = buildProbabilityData();
  assert.deepStrictEqual(doc.calls, [call]);
  assert.deepStrictEqual(doc.callsDeleted, {});
  const k2 = callsKit();
  const { applyProbabilityImport: imp2 } = load(['applyProbabilityImport'], {
    globals: { mergeCalls: k2.mergeCalls },
  });
  assert.strictEqual(imp2({ calls: [call], callsDeleted: {} }), 0);   // no theses in the file - the calls still land
  assert.deepStrictEqual(k2.loadCalls(), [call]);
  assert.strictEqual(typeof applyProbabilityImport, 'function');
});

test('Z251 official FX - the newer dated rate wins (TRAPP2-1 rates.json vs the ECB fixing); FX pairs fall back to the ECB series', () => {
  const store = {};
  const ls = { getItem: k => (k in store ? store[k] : null), setItem: (k, v) => { store[k] = String(v); } };
  const live = { updatedAt: '2026-12-22T15:30:00Z', rates: { EUR: { usdPer: 1.0451 }, KRW: { usdPer: 0.000686 } } };
  const off = { latestDate: '2026-12-21', rates: { EUR: { usdPer: 1.0449, date: '2026-12-21', fixedAt: '2026-12-21T13:15:00Z' },
                                                   TRY: { usdPer: 0.0274, date: '2026-12-21', fixedAt: '2026-12-21T13:15:00Z' } } };
  const { fxRatePick, _fxOfficialSlim, fxRatesUsdPer } = load(['fxRatePick', '_fxOfficialSlim', 'fxRatesUsdPer'], {
    pre: 'let _cache = null, _off = null; const loadFxRatesCache = () => _cache, loadFxOfficial = () => _off; ' +
         'const FX_USD_PER_FALLBACK = { EUR: 1.17, TRY: 0.03, HUF: 0.0028 }; function __set(c, o) { _cache = c; _off = o; }',
    globals: { localStorage: ls } });
  // TRAPP2-1 fresh (today 1530Z) beats the ECB's 12-21 fixing; a currency TRAPP2-1 lacks comes from the ECB
  assert.strictEqual(fxRatePick('EUR', live, off).src, 'TRAPP2-1 rates.json');
  assert.strictEqual(fxRatePick('TRY', live, off).usdPer, 0.0274);
  assert.strictEqual(fxRatePick('KRW', live, off).usdPer, 0.000686);
  // the local runner off since 12-19: its file is older than the fixing -> the ECB rate
  const old = { updatedAt: '2026-12-19T21:00:00Z', rates: live.rates };
  const p = fxRatePick('eur', old, off);
  assert.strictEqual(p.usdPer, 1.0449); assert.ok(/^ECB reference rate 2026-12-21/.test(p.src));
  // an undated live file loses to a dated fixing; neither -> null
  assert.strictEqual(fxRatePick('EUR', { rates: live.rates }, off).usdPer, 1.0449);
  assert.strictEqual(fxRatePick('HUF', old, off), null);
  // the slim copy kept in the browser: usdPer / date / fixedAt only, bad rows dropped
  const slim = _fxOfficialSlim({ latestDate: '2026-12-21', rates: { eur: { usdPer: 1.0449, perUsd: 0.957, pair: 'EURUSD=X', date: '2026-12-21', fixedAt: 'x', src: 'ECB' },
                                                                     BAD: { usdPer: 0 }, NAN: { usdPer: 'n/a' } } });
  assert.deepStrictEqual(Object.keys(slim.rates), ['EUR']);
  assert.deepStrictEqual(Object.keys(slim.rates.EUR).sort(), ['date', 'fixedAt', 'usdPer']);
  assert.strictEqual(_fxOfficialSlim({}), null);
  // the app's lookup (liveOnly = no hard-coded table): the dated rates first, the June table only when allowed
  assert.strictEqual(typeof fxRatesUsdPer, 'function');
  const a = src('app.js');
  assert.ok(/const pick = fxRatePick\(currency\);\n  if \(pick\) return pick\.usdPer;/.test(a), 'fxRatesUsdPer asks fxRatePick first');
  assert.ok(a.includes("const FX_OFFICIAL_URL = GH_RAW + '/TRAPP2-ANALYTICS/main/data/fx/official.json';"));
  assert.ok(/fetchFxOfficialFile\(\)\.catch\(\(\) => \{\}\);\n    setInterval\(\(\) => \{ fetchFxOfficialFile\(\)/.test(a), 'loaded at start, hourly');
  // FX pair histories: TRAPP2-1 first, then the ECB series, then the books; a stock never asks the FX folder
  const { _histBases } = load(['_histBases'], { pre: "const GH_RAW = 'R'; const FX_OFFICIAL_HIST = 'R/TRAPP2-ANALYTICS/main/data/fx/history/'; const _histBookGet = () => null; const window = {};" });
  assert.deepStrictEqual(_histBases('EURGBP=X').slice(0, 3), ['R/TRAPP2-1/main/data/history/', 'R/TRAPP2-ANALYTICS/main/data/fx/history/', 'R/TRAPP2/main/data/history/']);
  assert.ok(!_histBases('AAPL').some(b => b.includes('/fx/')) && !_histBases('BTC-USD').some(b => b.includes('/fx/')) && !_histBases('KRW=X').some(b => b.includes('/fx/')));
  // the ECB history file reads like a book's: {ticker, src, history: [[date, rate]]}
  const { normalizeHistoryArray } = load(['normalizeHistoryArray']);
  const h = normalizeHistoryArray({ ticker: 'AUDJPY=X', src: 'ECB', history: [['2026-12-18', 98.1], ['2026-12-21', 98.2]] }, 'AUDJPY=X');
  assert.ok(Array.isArray(h) && h.length === 2 && h[1].price === 98.2 && String(h[1].date).startsWith('2026-12-21'));
  // the Market Wrap report says which rates convert
  const w = src('wrap.js');
  assert.ok(w.includes("add('app.fx', 'watch', 'App',") && /const VER = 'z(25[1-9]|2[6-9]\d|[3-9]\d\d)';/.test(w));
  const b = /var APP_JS_BUILD = '(\d+z\d+)'/.exec(src('app.js'))[1];       // the guard, whatever the build: app.js = index.html
  assert.ok(src('index.html').includes(`app.js?v=${b}`) && src('index.html').includes(`var want = '${b}'`), b);
});

// ------------------------------------------------------------------------------------------------ z315 ---
// 2027 on the Fed tab (off-day inspection 12-26, §1r entry 110): the meetings, the Fed's own forecast, the market holidays.
const CLOCK_PRE = 'var _ET_PARTS_FMT = null;\nconst _MKT_HOLIDAY_CACHE = {};\n' + src('app.js').match(/\nconst _mktISO = .*\nconst _mktAddDays = .*\n/)[0];
const FED_PRE = CLOCK_PRE + (() => { const s = src('app.js'); const i = s.indexOf('const FOMC_SCHEDULE_2026 = ['), j = s.indexOf('// Decision history', i); return s.slice(i, j); })();
const CAL = () => JSON.parse(fs.readFileSync(path.join(__dirname, 'fixtures', 'macro_calendar_2027.json'), 'utf8'));
// app.js' own clock and exchange calendar, at a chosen moment
function clockAt(iso) {
  const RealDate = Date;
  class At extends RealDate { constructor(...a) { if (a.length) super(...a); else super(iso); } static now() { return RealDate.parse(iso); } }
  return At;
}
// planning.js as it ships: `files` answers fetch by the end of the address (missing = a 404), `now` is the moment it runs at
function planning(files, now) {
  const D = clockAt(now || '2026-12-26T20:00:00Z');
  const t = load(['_etParts', 'etTradingDate', '_mktNthWeekday', '_mktLastWeekday', '_mktEaster', '_mktObserved', 'marketHolidays', 'marketEarlyCloses'], { pre: CLOCK_PRE, globals: { Date: D } });
  const win = {}, log = [];
  const f = async url => { log.push(url); const k = Object.keys(files).find(x => url.split('?')[0].endsWith(x)); return k ? { ok: true, status: 200, json: async () => files[k] } : { ok: false, status: 404, json: async () => { throw new Error('404'); } }; };
  new Function('window', 'fetch', 'Date', 'etTradingDate', 'marketHolidays', 'marketEarlyCloses', src('planning.js'))(win, f, D, t.etTradingDate, t.marketHolidays, t.marketEarlyCloses);
  return Object.assign(win.Planning, { log });
}
const words = html => String(html).replace(/<[^>]*>/g, ' ').replace(/&amp;/g, '&').replace(/&#39;/g, "'").replace(/&quot;/g, '"').replace(/\s+/g, ' ').trim();

test('Z315 the next meeting is found across the year change, on New York\'s date, and never the strategy meeting', () => {
  const at = iso => load(['_etParts', 'etTradingDate', 'nextFomcMeeting'], { pre: FED_PRE, globals: { Date: clockAt(iso) } }).nextFomcMeeting();
  assert.strictEqual(at('2026-12-26T19:00:00Z').date, '2027-01-27', 'a closed Saturday in December: January, not nothing');
  assert.strictEqual(at('2027-01-01T05:30:00Z').date, '2027-01-27', 'the first minutes of 2027');
  assert.strictEqual(at('2027-01-28T01:00:00Z').date, '2027-01-27', '8 PM on the decision day is still that day in New York');
  assert.strictEqual(at('2027-01-28T15:00:00Z').date, '2027-03-17');
  assert.strictEqual(at('2027-10-01T15:00:00Z').date, '2027-11-17', 'October 26-27 takes no rate decision');
  assert.strictEqual(at('2027-12-20T15:00:00Z').date, '2028-01-26');
  assert.strictEqual(at('2028-02-01T15:00:00Z'), null);
});
test('Z315 the page\'s meeting dates are the ones the Fed publishes (the calendar file)', () => {
  const { s } = new Function(FED_PRE + '\nreturn { s: FOMC_SCHEDULE };')();
  const fed = CAL().fed.meetings;
  assert.deepStrictEqual(s.filter(m => m.date > '2026-12-31').map(m => [m.start, m.date, !!m.sep, m.decision !== false]), fed.map(m => [m.start, m.date, !!m.sep, m.decision !== false]));
  assert.strictEqual(fed.length, 9);
});
test('Z315 without odds "no change" is named an assumption, and the engine\'s number doesn\'t move', () => {
  const st = { currentRange: { low: 4, high: 4.25 }, marketOdds: {}, userOdds: {}, blendWeight: 0.6, history: [] };
  const run = (iso, s) => load(['_etParts', 'etTradingDate', 'nextFomcMeeting', 'fedForecastPath', 'fedRateExpectation'], { pre: FED_PRE, globals: { Date: clockAt(iso), loadFedState: () => s,
    blendedOddsFor: (d, f) => f.userOdds[d] || null, lastFomcDecision: () => null } }).fedRateExpectation();
  for (const iso of ['2026-12-26T19:00:00Z', '2026-12-31T23:00:00Z', '2027-01-01T06:00:00Z']) {
    const e = run(iso, st);
    assert.deepStrictEqual([e.year, e.noOdds, e.stance, e.expectedBpsChange, e.expectedYearEndRate, e.cumulativeCutProb], ['2027', true, 'on-hold', 0, 4.125, 0], iso);
  }
  const e = run('2026-12-26T19:00:00Z', Object.assign({}, st, { userOdds: { '2027-01-27': { cut: 0, hold: 0.2, hike: 0.8 }, '2027-10-27': { cut: 1, hold: 0, hike: 0 }, '2028-01-26': { cut: 1, hold: 0, hike: 0 } } }));
  assert.deepStrictEqual([e.noOdds, e.meetingsAhead, Math.round(e.expectedBpsChange), e.stance], [false, 1, 20, 'tightening'], 'his own odds for January count; the strategy meeting and 2028 don\'t');
});
test('Z315 the Fed\'s forecast: its own numbers, its own date, said to be a forecast and not odds', async () => {
  const P = planning({ 'data/macro/calendar.json': CAL() });
  const host = { innerHTML: '' };
  await P.renderFed(host);
  const t = words(host.innerHTML);
  assert.ok(/The Fed's own forecast US · the officials' projections, not market odds/.test(t), t.slice(0, 200));
  assert.ok(t.includes('The middle official puts the rate at 4.625% at the end of 2027, against 4.125% at the end of 2026: two quarter-point hikes. 17 of 18 officials expect a higher rate at the end of 2027 than at the end of 2026, 1 a lower one.'));
  assert.ok(/Fed funds rate, end of year 4\.1% 4\.6% was 4\.1% 4\.1% was 3\.9% 3\.6% 3\.4% was 3\.2%/.test(t));
  assert.ok(/Real GDP growth 2\.9% was 2\.3% 2\.5% was 2\.4%/.test(t) && /Core PCE inflation 3\.3% was 3\.4% 2\.7% was 2\.5% 2\.3% was 2\.2% 2\.0% —/.test(t));
  assert.ok(t.includes('Meeting of Dec 9, 2026, 18 officials') && t.includes('"was" = the Sep 16, 2026 projections') && t.includes('read Dec 26, 2026'));
  const d = P.dotsRead(CAL().fed.projections, 2027);
  assert.deepStrictEqual([d.from, d.to, d.bp, d.higher, d.same, d.lower, d.total], [4.125, 4.625, 50, 17, 0, 1, 18]);
  // the dots and the published median agree in every year
  const p = CAL().fed.projections;
  p.years.forEach((y, i) => { const v = p.dots[y].flatMap(([l, n]) => Array(n).fill(l)).sort((a, b) => a - b), m = (v[(v.length - 1) >> 1] + v[v.length >> 1]) / 2; near(m, p.rows.fedFunds.median[i], 0.051, y); });
});
test('Z315 the year\'s market holidays: 2027\'s ten and the early close, from December 26 through the year', async () => {
  const at = async (iso, files) => { const P = planning(files || { 'data/macro/calendar.json': CAL() }, iso), h = { innerHTML: '' }; await P.renderFed(h); return words(h.innerHTML); };
  let t = await at('2026-12-26T19:00:00Z');
  assert.ok(/2027 market holidays US · NYSE closed all day Fri, Jan 1 New Year's Day Mon, Jan 18 Martin Luther King Jr\. Day Mon, Feb 15 .* Fri, Mar 26 Good Friday Mon, May 31 .* Fri, Jun 18 .* Mon, Jul 5 .* Mon, Sep 6 Labor Day Thu, Nov 25 .* Fri, Nov 26 Day after Thanksgiving: closes 1 PM ET Fri, Dec 24 /.test(t), t.slice(-900));
  assert.ok((await at('2027-01-01T06:00:00Z')).includes('2027 market holidays'), 'the year change');
  assert.ok((await at('2027-06-18T15:00:00Z')).includes('2027 market holidays'), 'on a closed day');
  assert.ok((await at('2026-12-24T15:00:00Z')).includes('2026 market holidays'), 'this year until its last holiday is past');
  // the published list and the rules the site already runs on say the same days
  const P = planning({}, '2026-12-26T19:00:00Z');
  assert.deepStrictEqual(P.holidays(null, 2027).days.map(d => d.date), CAL().holidays.filter(h => h.date < '2028').map(h => h.date));
  assert.deepStrictEqual(P.holidays(null, 2027).early.map(d => d.date), ['2027-11-26']);
});
test('Z315 a missing or broken calendar file: it says so, the holidays stay, nothing is made up', async () => {
  for (const files of [{}, { 'data/macro/calendar.json': { schema: 'something else' } }]) {
    const P = planning(files), h = { innerHTML: '' };
    await P.renderFed(h);
    const t = words(h.innerHTML);
    assert.ok(t.includes('The Fed\'s projections couldn\'t be read') && !/4\.6%|4\.625/.test(t), t.slice(0, 300));
    assert.ok(t.includes('2027 market holidays') && t.includes('Mon, Jan 18') && t.includes('Computed from the exchange\'s holiday rules'));
  }
  // one source failed at the last reading: the last good numbers stay, and it says since when
  const c = CAL(); c.sources.sep = Object.assign({}, c.sources.sep, { ok: false, checkedAt: '2027-01-04T12:00:00Z' });
  const P = planning({ 'data/macro/calendar.json': c }), h = { innerHTML: '' };
  await P.renderFed(h);
  assert.ok(words(h.innerHTML).includes('couldn\'t be read again on Jan 4, 2027: these are the last good numbers'));
});
test('Z315 the Fed page says what reads its path, and every version line moved together', () => {
  const s = src('app.js'), h = src('index.html');
  assert.ok(s.includes('<strong>Regime, Bonds and Scenarios</strong> don\'t read it.') && !s.includes('the expected path shifts the modeled yield curve'));
  for (const f of ['pages/bonds.js', 'pages/scenarios.js']) if (fs.existsSync(path.join(ROOT, f))) assert.ok(!src(f).includes('fedRateExpectation'), f);
  assert.ok(h.indexOf('planning.js?v=') > h.indexOf('app.js?v='), 'loaded after app.js');
});

// ------------------------------------------------------------------------------------------------ z316 ---
// The calendar page: one month with the Fed, inflation, jobs and growth dates, the closed days and earnings - each date
// confirmed or estimated, never guessed.
const EARN = () => ({ asOf: '2026-12-26T19:32:24Z', tickers: {
  AAPL: { next: { date: '2027-01-28', time: 'AMC', est: 2.96, st: 'e' }, last: '2026-11-02' },
  JPM: { next: { date: '2027-01-14', time: 'BMO', est: 5.87, st: 'c', call: '2027-01-14T08:30' }, last: '2026-10-13' },
  STZ: { next: { date: '2027-01-06', time: 'AMC', est: 2.75, st: 'c', call: '2027-01-07T08:00' }, last: '2026-10-06' },
  NKE: { next: null, last: '2026-12-17' },
  OLD: { next: { date: '2026-12-22', time: 'AMC', est: 1, st: 'e' }, last: '2026-09-22' },
  'BRK-B': { next: { date: '2027-02-27', time: 'BMO', est: 5, st: 'e' }, last: '2026-11-07' },
  ZZZ: { next: { date: '2027-01-14', st: 'c' }, last: null } } });                     // not a member: never shown
const UNI = { indices: { SPY: { name: 'S&P 500', members: [['AAPL', 0.078], ['BRK-B', 0.016], ['JPM', 0.014], ['NKE', 0.001], ['OLD', 0.0005], ['STZ', 0.0004], ['GONE', 0.0001]].map(([ticker, weight]) => ({ ticker, weight, name: ticker + ' INC', sector: 'Technology' })) },
  DIA: { name: 'Dow 30', members: [{ ticker: 'JPM', weight: 0.04, name: 'JPM', sector: 'Financials' }] } } };
async function calendar(iso, over = {}) {
  const files = Object.assign({ 'data/macro/calendar.json': CAL(), 'data/earnings/calendar.json': EARN(), 'data/earnings/universe.json': UNI }, over);
  Object.keys(files).forEach(k => files[k] || delete files[k]);
  const D = clockAt(iso), P = planning(files, iso), t = load(['_etParts', 'etTradingDate'], { pre: CLOCK_PRE, globals: { Date: D } });
  const f = async url => { const k = Object.keys(files).find(x => url.split('?')[0].endsWith(x)); return k ? { ok: true, status: 200, json: async () => files[k] } : { ok: false, status: 404 }; };
  const win = { Planning: P }, sch = new Function(FED_PRE + '\nreturn FOMC_SCHEDULE;')();
  new Function('window', 'fetch', 'Date', 'etTradingDate', 'FOMC_SCHEDULE', src('calendar.js'))(win, f, D, t.etTradingDate, sch);
  const C = win.CalendarTab;
  C._S.ym = C.startMonth(t.etTradingDate());
  await C.load();
  return { C, S: C._S, text: () => words(C.view().replace(/<style>[^]*?<\/style>/g, '')) };
}
test('Z316 the calendar opens on the month that matters: January from a week before December ends, then with the year', async () => {
  const ym = async iso => (await calendar(iso)).S.ym;
  assert.strictEqual(await ym('2026-12-23T17:00:00Z'), '2026-12');
  assert.strictEqual(await ym('2026-12-26T17:00:00Z'), '2027-01', 'a closed Saturday, five days left');
  assert.strictEqual(await ym('2027-01-01T04:30:00Z'), '2027-01', '11:30 PM on New Year\'s Eve in New York');
  assert.strictEqual(await ym('2027-01-01T05:30:00Z'), '2027-01', 'the first minutes of 2027');
  assert.strictEqual(await ym('2027-01-27T17:00:00Z'), '2027-02');
  const { C } = await calendar('2026-12-26T17:00:00Z');
  assert.deepStrictEqual([C.addMonth('2026-12', 1), C.addMonth('2027-01', -1), C.addMonth('2027-11', 3)], ['2027-01', '2026-12', '2028-02']);
});
test('Z316 January 2027: every date in its place, closed days said, a date confirmed only when the company set it', async () => {
  const k = await calendar('2026-12-26T17:00:00Z'), t = k.text();
  assert.ok(t.includes('Fed decision Jan 27 · CPI Jan 13 · PCE Jan 28 · jobs report Jan 8 · 3 S&P 500 companies due to report: 2 confirmed, 1 estimated.'), t.slice(0, 500));
  assert.ok(/Fri 1 Market closed New Year's Day/.test(t) && /Mon 18 Market closed Martin Luther King Jr\. Day/.test(t));
  assert.ok(/Wed 13 Consumer prices \(CPI\) 8:30 AM ET · December 2026/.test(t) && /Wed 27 Fed rate decision 2:00 PM ET · meeting of Jan 26-27/.test(t));
  // z332: each day also carries its phone summary (the count of reports) after the full view
  assert.ok(/Thu 14 1 report Producer prices \(PPI\) 8:30 AM ET · December 2026 JPM(?: \d+)? Fri 15/.test(t) && /Thu 28 1 report .* ~AAPL(?: \d+)? Fri 29/.test(t), 'the estimate carries its mark');
  assert.ok(!t.includes('ZZZ') && !t.includes('GONE') && !t.includes('OLD'));
  k.S.open = '2027-01-06';
  const d = k.text();
  assert.ok(d.includes('Wednesday, January 6, 2027') && /after the close STZ STZ INC Technology confirmed by the company call Jan 7, 8:00 AM ET EPS est\. \$2\.75/.test(d), d.slice(-900));
  k.S.open = '2027-01-28';
  assert.ok(/8:30 AM GDP US Q4 2026, first estimate scheduled by the BEA/.test(k.text()) && /~AAPL AAPL INC Technology estimated EPS est\. \$2\.96/.test(k.text()));
  k.S.show = 'fed'; k.S.open = null;
  assert.ok(!/~AAPL Fri|Consumer prices/.test(k.text()) && k.text().includes('Fed rate decision'));
  k.S.show = 'all'; k.S.ix = 'DIA';
  assert.ok(k.text().includes('1 of the Dow 30 due to report: 1 confirmed, 0 estimated'));
});
test('Z316 the months around it: who reported, a date that passed, a Saturday report, the strategy meeting, the early close', async () => {
  const k = await calendar('2026-12-26T17:00:00Z');
  k.S.ym = '2026-12';
  let t = k.text();
  assert.ok(/Thu 17 1 report ✓NKE/.test(t) && t.includes('1 expected date passed with no report on file: left out.') && !/~OLD/.test(t), t.slice(0, 700));
  assert.ok(t.includes("The inflation, jobs and growth dates on file are 2027's: none for December 2026."));
  assert.ok(/Fri 25 Market closed/.test(t) && /Wed 9 Fed rate decision|Thu 24 Closes 1 PM ET/.test(t));
  k.S.ym = '2027-02'; assert.ok(/On a weekend: Sat, Feb 27 ~BRK-B/.test(k.text()));
  k.S.ym = '2027-10'; t = k.text();
  assert.ok(/Wed 27 Fed strategy meeting no rate decision/.test(t) && t.includes('no Fed decision'));
  k.S.ym = '2027-11'; assert.ok(/Fri 26 Closes 1 PM ET/.test(k.text()) && /Thu 25 Market closed Thanksgiving/.test(k.text()));
  k.S.ym = '2028-03'; assert.ok(k.text().includes("dates on file are 2027's: none for March 2028."));
});
test('Z316 a source is down: the page names it and shows the rest', async () => {
  let t = (await calendar('2026-12-26T17:00:00Z', { 'data/macro/calendar.json': null })).text();
  assert.ok(t.includes("The inflation, jobs and growth dates couldn't be read (HTTP 404).") && t.includes('Fed decision Jan 27') && /Mon 18 Market closed/.test(t) && /JPM/.test(t) && !/Consumer prices/.test(t), t.slice(0, 600));
  t = (await calendar('2026-12-26T17:00:00Z', { 'data/earnings/calendar.json': null })).text();
  assert.ok(t.includes("The earnings dates couldn't be read (HTTP 404).") && /Wed 13 Consumer prices/.test(t) && !/JPM/.test(t));
  t = (await calendar('2026-12-26T17:00:00Z', { 'data/earnings/universe.json': null })).text();
  assert.ok(t.includes("The list of index members couldn't be read (HTTP 404), so earnings are left out.") && /Fed rate decision/.test(t));
  const old = EARN(); Object.values(old.tickers).forEach(r => { if (r.next) { delete r.next.st; delete r.next.call; } });
  t = (await calendar('2026-12-26T17:00:00Z', { 'data/earnings/calendar.json': old })).text();
  assert.ok(t.includes('0 confirmed, 3 estimated') && t.includes('every one is shown as an estimate') && /~JPM/.test(t), 'the file from before z316');
});
test('Z316 the page is reachable, and the Earnings pages say whose date it is', () => {
  const h = src('index.html'), n = src('navgroups.js'), e = src('earnings.js');
  assert.ok(h.includes('data-panel="calendar"') && h.includes('id="calendar-mount"') && n.includes("['calendar', 'Calendar']") && n.includes("tab === 'calendar'"));
  assert.ok(h.indexOf('calendar.js?v=') > h.indexOf('planning.js?v=') && /navgroups\.js\?v=20260615z3(1[6-9]|[2-9]\d)/.test(h) && /earnings\.js\?v=20260615z(3(1[6-9]|[2-9]\d)|4\d\d)/.test(h))   // z340 / z349: the modules moved on (≥ z316);
  assert.ok(e.includes('setBy(nx.status)') && e.includes("u.st === 'c' ? 'confirmed' : 'estimated'"));
});

// ------------------------------------------------------------------------------------------------ z317 ---
// Market Wrap's Yearly tab: the live file of 12-26 (through the Dec 24 close).
const YR = () => JSON.parse(fs.readFileSync(path.join(__dirname, 'fixtures', 'wrap_yearly_2026-12-24.json'), 'utf8'));
const yearTab = () => { const win = {}; new Function('window', src('wrapyear.js'))(win); return win.WrapYear; };
test('Z317 2026 to date against the S&P 500: indexes, sectors, bonds, commodities, crypto, world - each with its date', () => {
  const t = words(yearTab().view(YR()));
  assert.ok(t.startsWith('2026 (to date) Dec 31, 2025 close → Dec 24 · 247 sessions 2026 (to date): the S&P 500 +8.55%, Nasdaq +8.37%, Dow +5.15%, Russell 2000 +8.84%. Not final: 2026\'s last close is Thursday, December 31, 4 trading days away. If the year ended today, the S&P 500\'s +8.55% year-to-date would rank 41st best of 70 calendar years since 1957'), t.slice(0, 420));
  assert.ok(/Main indexes US S&P 500 \+8\.55% — Dec 24 Nasdaq \+8\.37% −0\.18 Dec 24 Dow \+5\.15% −3\.40 Dec 24/.test(t));
  assert.ok(/Sectors, best to worst US Energy \+38\.85% \+30\.30 Dec 24 Health ?[Cc]are .* Consumer Discretionary −0\.34% −8\.89 Dec 24 Volatility US VIX −0\.13 pts — Dec 24 Rates US 10-year yield \+87 bp — Dec 24 Bond funds US/.test(t));
  assert.ok(/Japan Nikkei 225 JP \+19\.68% \+11\.13 Dec 25/.test(t) && /Germany DAX DE \+7\.41% −1\.14 Dec 23/.test(t), 'another market, another last close');
  assert.ok(/10-year yield: 4\.16% to 5\.03% \(\+87 bp\)/.test(t), 'the sentence and the row agree');
  assert.ok(t.includes("stock dividends and bond interest aren't counted"));
  const y = YR().periods.yearly, spx = y.markets.find(r => r.sym === '^GSPC');
  y.markets.filter(r => r.vs != null).forEach(r => near(r.vs, r.chg - spx.chg, 0.0051, r.sym));
  assert.ok(y.markets.every(r => r.asOf && r.country) && y.markets.length === 41);
  near(spx.chg, (spx.last / spx.base - 1) * 100, 0.001);
});
test('Z317 the last close and the new year: provisional on December 31, final after it, last year open in January', () => {
  const W = yearTab(), w = YR(), y = w.periods.yearly;
  assert.strictEqual(W.finalLine(Object.assign({}, y, { sessionsLeft: 1 })), "Not final: 2026's last close is Thursday, December 31, 1 trading day away.");
  assert.strictEqual(W.finalLine(Object.assign({}, y, { sessionsLeft: 0, through: '2026-12-31' })), 'The last session of 2026 is Thursday, December 31: these become final after its close.');
  const done = Object.assign({}, y, { label: '2026', complete: true, through: '2026-12-31', sessions: 251, sessionsLeft: 0 });
  assert.strictEqual(W.finalLine(done), "Final: 2026's results run through its last close, Dec 31.");
  assert.ok(!/<details class="wrap-details" open/.test(W.view(w)), 'in December last year stays folded');
  const jan = { periods: { yearly: Object.assign({}, y, { label: '2027 (to date)', year: 2027, from: '2026-12-31', through: '2027-01-04', sessions: 1, finalClose: '2027-12-31', sessionsLeft: 250 }), prevYear: done } };
  const h = W.view(jan), t = words(h);
  assert.ok(/<details class="wrap-details" open><summary>2026: the year before/.test(h) && t.startsWith('2027 (to date) Dec 31, 2026 close → Jan 4 · 1 session') && t.includes("Final: 2026's results"));
});
test('Z317 what is missing is said: no yearly block yet, a market without a year, a gap in the daily path, nothing made up', () => {
  const W = yearTab();
  assert.ok(/come with the next Market Wrap run/.test(W.view({ periods: { daily: {} } })) && /come with the next/.test(W.view(null)) && W.lines({ periods: {} }).length === 0);
  const t = words(W.view(YR()));
  assert.ok(/No 2025 result on file for US bonds, all \(AGG\) , .*UK FTSE 100/.test(t), t.slice(-900));
  const w = YR(), g = w.periods.yearly.markets.find(r => r.sym === 'GC=F');
  g.chg = null; delete g.vs; g.missing = 'no close'; w.periods.yearly.path.sessions = 245;
  const u = words(W.view(w));
  assert.ok(!/Gold −/.test(u.split('2025: the year before')[0]) && u.includes('No 2026 result on file for Gold .') && u.includes('The daily path has 245 of 247 sessions.'));
});
test('Z317 the tab, the report and the versions', () => {
  const s = src('wrap.js'), h = src('index.html'), L = yearTab().lines(YR());
  assert.ok(s.includes("['yearly', 'Yearly']") && s.includes("window.WrapYear.view(w)") && s.includes('window.WrapYear.lines(w)'));
  assert.ok(h.indexOf('wrapyear.js?v=') > 0 && h.indexOf('wrapyear.js?v=') < h.indexOf('"wrap.js?v=') && /"wrap\.js\?v=20260615z(31[7-9]|3[2-9]\d)"/.test(h));
  assert.ok(L[1].startsWith('YEARLY - 2026 (to date) (2025-12-31 -> 2026-12-24, 247 sessions)') && L.some(x => x.startsWith('LAST YEAR - 2025: the S&P 500 +16.39%')));
});

test('Z252 health score growth (SR-F1) - the SEC TTM against the TTM a year earlier when the SEC revenue is trusted; every figure says its period', () => {
  const asf = { MSFT: { end: '2026-09-30', t: { rev: 346445000000 }, b: {}, m: {}, use: { rev: 'sec' }, g: { rev: [0.1791, '2025-09-30', 293812000000] } },
                QLYS: { end: '2026-09-30', t: { rev: 700e6 }, b: {}, m: {}, use: { rev: 'yahoo' }, g: { rev: [0.107, '2025-09-30', 632e6] } },
                OLD:  { end: '2026-09-30', t: { rev: 1e9 }, b: {}, m: {}, use: { rev: 'sec' } } };
  const { healthInputs, evaluateGrowth } = load(['healthInputs', 'evaluateGrowth'], {
    pre: 'const window = { AsFiled: { entry: t => ASF[t] || null } }; const gradeFromScore = () => ({ label: "B" });',
    globals: { ASF: asf } });
  const m = healthInputs({ ticker: 'MSFT', currency: 'USD', revenueGrowth: 0.188 });     // 0.188 = Yahoo's latest quarter
  assert.strictEqual(m.revenueGrowth, 0.1791);
  assert.strictEqual(m._inputSrc.revenueGrowth, 'SEC as filed, TTM to 2026-09-30 vs TTM to 2025-09-30');
  assert.ok(evaluateGrowth(m).reason.startsWith('Revenue +17.9% YoY (strong; TTM to 2026-09-30 vs a year earlier, SEC)'), evaluateGrowth(m).reason);
  // the SEC revenue not trusted (use != 'sec'), or no year-earlier TTM: the books' figure stays and says it is Yahoo's quarter
  const q = healthInputs({ ticker: 'QLYS', currency: 'USD', revenueGrowth: 0.107 });
  assert.strictEqual(q.revenueGrowth, 0.107); assert.ok(!q._inputSrc.revenueGrowth);
  assert.ok(evaluateGrowth(q).reason.includes('(strong; latest quarter vs a year earlier, Yahoo)'));
  assert.strictEqual(healthInputs({ ticker: 'OLD', currency: 'USD', revenueGrowth: 0.05 }).revenueGrowth, 0.05);
  // a foreign listing never takes the USD file's figure
  assert.strictEqual(healthInputs({ ticker: 'MSFT', currency: 'EUR', revenueGrowth: 0.2 }).revenueGrowth, 0.2);
  assert.ok(/YoY \(\$\{s\._revGrowthPer \|\| 'latest quarter, Yahoo'\}\)/.test(src('app.js')), 'the reasoning chain\'s trajectory says its period too');
});

test('Z254 early-warning table - a change series shows its LEVEL (with the unit) and reads its change, labelled so', () => {
  const vm = require('vm');
  const sb = { window: {}, document: { getElementById: () => null, addEventListener: () => {}, querySelector: () => null, querySelectorAll: () => [] }, console, fetch: async () => ({ ok: false }), setTimeout: () => 0, setInterval: () => 0 };
  vm.createContext(sb); vm.runInContext(src('warning.js'), sb);
  const html = sb.window.EarlyWarning._indicatorsHtml({ indicators: [
    { key: 'baa_d', pillar: 'lender', label: 'Baa spread, 6-month change', series: 'BAA10Y', transform: 'chg6', value: 1.57, unit: 'pts', date: '2026-12-18', x: 0.0477, score: 59.4 },
    { key: 'cc_dq', pillar: 'loss', label: 'Credit-card delinquencies', series: 'DRCCLACBS', transform: 'yoy_diff', value: 2.83, unit: '%', date: '2026-07-01', x: -0.11, score: 48.7 }] });
  assert.ok(/<th title="the series' latest level[^"]*">Level<\/th>/.test(html), 'Level header with its tooltip');
  assert.ok(html.includes('1.57 <span style="color:var(--ink-faint)">pts</span>'), 'the level with its unit');
  assert.ok(html.includes('0.05 <span style="color:var(--ink-faint)">Δ 6m</span>'), 'the read: the 6-month change');
  assert.ok(!/<th>Latest<\/th>/.test(html));
  assert.ok(src('index.html').includes('warning.js?v=20260615z254'));
});

test('Z257 site check SR-76 / SR-77 - the command box takes every symbol the app takes; the tape % is today\'s move, never yesterday\'s', () => {
  const tre = /const TICKER_REGEX = [^\n]+;/.exec(src('app.js'))[0];
  const { parseCommand } = load(['isValidTicker', 'parseCommand'], { pre: tre + "\nconst TERMINAL_FUNCTIONS = { GP: {}, DES: {}, HELP: {} };" });
  for (const [cmd, t, m] of [['AUDUSD=X GP', 'AUDUSD=X', 'GP'], ['es=f gp', 'ES=F', 'GP'], ['^GSPC DES', '^GSPC', 'DES'], ['BTC-USD GP', 'BTC-USD', 'GP'],
                             ['7203.T DES', '7203.T', 'DES'], ['GOOGL GP', 'GOOGL', 'GP'], ['BRK-B', 'BRK-B', null]]) {
    const r = parseCommand(cmd);
    assert.strictEqual(r.ticker, t, cmd); assert.strictEqual(r.mnem, m, cmd);
  }
  assert.strictEqual(parseCommand('HELP').ticker, null);
  // the tape: the backend tape's session move first (SPY -0.58 % while its history's last two closes say +0.56 %)
  const mk = (tape, sessionOpen, hist, row) => load(['priceChangeFromHistory', '_histChangeNow', '_tapeChangePct'], { pre: `
    const vTapePrice = t => (${JSON.stringify(tape)})[t] || null;
    const getSheetCacheObj = () => ({ data: { priceHistory: ${JSON.stringify(hist)} } });
    const loadPriceHistCache = () => ({});
    const marketSession = () => ({ isOpen: ${sessionOpen} });
    const lastTradingDate = () => '2026-12-22';
    const state = { stockbook: { rows: ${JSON.stringify(row ? [row] : [])} } };` })._tapeChangePct;
  const hist = { SPY: [{ date: '2026-12-18', price: 670 }, { date: '2026-12-21', price: 673.75 }] };
  near(mk({ SPY: { changePct: -0.58, tier: 'LIVE' } }, true, hist)('SPY'), -0.0058, 1e-12, 'the tape');
  near(mk({ SPY: { changePct: -0.58, tier: 'STALE' } }, true, hist)('SPY'), -0.0058, 1e-12, 'a stale tape point is still the price shown beside it');
  assert.strictEqual(mk({}, true, hist)('SPY'), null, 'in session with no tape point: not yesterday\'s +0.56 %');
  assert.strictEqual(mk({}, true, hist, { ticker: 'SPY', changesPercentage: 0.56 })('SPY'), null, 'nor the book\'s last-run %');
  near(mk({}, false, hist)('SPY'), 673.75 / 670 - 1, 1e-12, 'after the close: the last completed session');
  near(mk({}, true, { SPY: [{ date: '2026-12-21', price: 673.75 }, { date: '2026-12-22', price: 669.84 }] })('SPY'), 669.84 / 673.75 - 1, 1e-12, 'a history with today\'s bar');
  near(mk({ '^GSPC': { changePct: (7306.35 / 7349.16 - 1) * 100 } }, true, {})('^GSPC'), 7306.35 / 7349.16 - 1, 1e-12, 'an index with no cached history now shows its %');
});

test('Z257 site check SR-78 - DES: the yield is the book\'s decimal, the market cap in UNITS, a listing after the first bar is not an IPO, the SIC line is the industry', async () => {
  const a = src('app.js');
  const des = extract('fnDES');
  assert.ok(des.includes('_researchDivYield(merged)') && !des.includes('dy < 0.001'), 'one yield reader');
  assert.ok(des.includes('fmt$(merged.marketCap)') && !des.includes('formatHumanNumber(merged.marketCap)'), 'market cap through fmt$ (UNITS)');
  assert.ok(/if \(merged\[k\] == null \|\| merged\[k\] === '' \|\| merged\[k\] === '—'\) merged\[k\] = v;/.test(des), 'the book row wins; enrichment fills blanks');
  const { _researchDivYield } = load(['_researchDivYield'], { pre: 'const _num = v => (v == null || v === "" || !isFinite(+v)) ? null : +v;' });
  assert.strictEqual((_researchDivYield({ dividendYield: 0.0081, _divYieldNormalized: true }) * 100).toFixed(2), '0.81', 'WMT 0.81 %, not 0.01 %');
  assert.strictEqual((_researchDivYield({ dividendYield: 0.0257 }) * 100).toFixed(2), '2.57');
  const { ipoDateView, _earliestIso } = load(['ipoDateView', '_earliestIso'], { pre: `
    const getHistoryForTicker = t => t === 'WMT' ? [{ date: '2006-06-13', price: 15.1 }, { date: '2006-06-14', price: 15.2 }] : null;
    const fetchGitHubHistory = async () => null; const window = {};` });
  const w = await ipoDateView('WMT', '2025-12-09');
  assert.strictEqual(w.label, 'Listed here'); assert.ok(/trading since 2006-06-13 or earlier, so not its IPO/.test(w.note));
  assert.strictEqual((await ipoDateView('WMT', '1972-08-25')).label, 'IPO Date');
  assert.strictEqual((await ipoDateView('NEWCO', '2025-12-09')).label, 'IPO Date', 'no history to check against: as given');
  assert.strictEqual(_earliestIso('2025-12-09', '1972-08-25', null, 'None'), '1972-08-25');
  assert.ok(a.includes('ipoDate: _earliestIso(polygon?.ipoDate, ov.IPODate)'));
  const { _sicLike, _sicTitle } = load(['_sicLike', '_sicTitle']);
  assert.ok(_sicLike('RETAIL-VARIETY STORES') && _sicLike('SERVICES-PREPACKAGED SOFTWARE') && !_sicLike('Retail') && !_sicLike('Consumer Defensive') && !_sicLike('IT'));
  assert.strictEqual(_sicTitle('RETAIL-VARIETY STORES'), 'Retail-Variety Stores');
  assert.ok(/sector: null,\n\s+industry: data\.sic_description \? _sicTitle\(data\.sic_description\) : null,/.test(a), 'Polygon\'s SIC line maps to industry');
});

test('Z257 site check SR-79 / SR-80 - the trends board says its time; the bot\'s risk figures: net of deposits, per trade, never off the tape', () => {
  const tr = src('trends.js');
  assert.ok(tr.includes('insideCard(doc, now)') && tr.includes('boardCard(doc, now)') && tr.includes("'Markets board' + asOfNote(doc, now)"));
  assert.ok(/as of \$\{esc\(doc\.etTime\)\} ET, the trends run - the headline is the/.test(tr));
  assert.ok(+(/trends\.js\?v=20260615z(\d+)/.exec(src('index.html')) || [])[1] >= 257);                        // z257 or later (z319 bumped it)
  assert.ok(extract('loadBotPriceHistories').includes('Object.assign(_botCloseCache, gotC)') && !extract('loadBotPriceHistories').includes('_botCloseCache[t] = '), 'the closes switch in at once');
  const mk = (series, closes, bets) => load(['_betTrimEvents', '_betExitRealized', 'botTradePl', 'botSettledStats', '_botSectorBreakdown', 'botRiskMetrics'], { pre: `
    const _botDailySeries = () => ${JSON.stringify(series)};
    const _botCloseCache = ${JSON.stringify(closes)};
    const BOT_STARTING_BANKROLL = 100000;
    const botMarkToMarket = () => ({ bets: ${JSON.stringify(bets)}, capitalBase: 100000 });
    const botTickerLedger = () => ({ positions: [], openPositions: [], totalRealized: 0, totalUnrealized: 0 });
    const _botPriceOf = () => null; const getHistoryForTicker = () => null; const getStockbookRow = () => null;` }).botRiskMetrics;
  const bets = [
    { ticker: 'AAA', status: 'closed', pnl: 300, entryDate: '2026-06-16', instrument: 'shares' },
    { ticker: 'BBB', status: 'closed', pnl: -200, entryDate: '2026-06-17', instrument: 'shares' },
    { ticker: 'CCC', status: 'closed', pnl: 100, entryDate: '2026-06-17', instrument: 'shares', trims: [{ date: '2026-06-18', realized: 50 }], realizedTrim: 50 },
    { ticker: 'GLD', status: 'open', pnl: 0, entryDate: '2026-06-18', instrument: 'shares' },
    { ticker: 'DJT', status: 'open', pnl: 0, entryDate: '2026-12-15', instrument: 'option', optionType: 'put' }];
  const series = [{ date: '2026-06-18', value: 100000, flow: 0 }, { date: '2026-06-22', value: 103929.07, flow: 3429.07 }, { date: '2026-06-23', value: 103000, flow: 0 },
                  { date: '2026-06-24', value: 104000, flow: 0 }, { date: '2026-06-25', value: 104500, flow: 0 }, { date: '2026-06-26', value: 104400, flow: 0 }];
  const r = mk(series, { AAA: [{ d: '2026-06-16', c: 10 }] }, bets)();
  near(r.bestDay, 1000 / 103000, 1e-9, 'the $3,429.07 adjustment day counts +0.5 %, not +3.9 % - the best day is 06-24\'s +0.97 %');
  near(r.worstDay, 103000 / 103929.07 - 1, 1e-9);
  near(r.maxDD, 103000 / 103929.07 - 1, 1e-9, 'the drawdown on the time-weighted index');
  assert.strictEqual(r.profitFactor, 400 / 200, 'per trade: (300 + 100) / 200 - CCC\'s exit 50 + trim 50');
  near(r.expectancy, 200 / 3, 1e-9, 'per closed trade');
  assert.deepStrictEqual(r.noHist, ['BBB', 'CCC', 'GLD'], 'names with no daily close');
  assert.strictEqual(r.optCount, 1);
  const r0 = mk(series, {}, bets)();
  assert.ok(r0.closesIn === false && r0.bestDay === null && r0.worstDay === null && r0.maxDD === null && r0.annVol === null && r0.sharpe === null, 'before the closes: no series figure off the tape');
  assert.strictEqual(r0.profitFactor, 2, 'the trade figures need no closes');
});

test('Z258 a foreign listing\'s valuation runs in USD (7203.T): the stock converts at the book\'s rule, a dollar price stays, the book row is never written in yen', () => {
  const a = src('app.js');
  const esc = /const EXCHANGE_SUFFIX_CURRENCY = \{[\s\S]*?\n\};/.exec(a)[0];
  const mk = (rowOf, jpy) => load(['_isCnIndexCode', 'rowUnitKind', '_tickerLocalCurrency', '_restoreLocalRow', 'normalizeRowToUSD', 'ensureRowNormalized', '_sourcesToUsd', '_valuationToUsd'], { pre: esc + `
    const _fxRateToUSD = c => (c === 'JPY' ? ${jpy} : c === 'GBP' ? 1.27 : null);
    const getStockbookRow = t => (${JSON.stringify(rowOf || {})})[t] || null; const window = {};` })._valuationToUsd;
  const toyota = () => ({ ticker: '7203.T', currency: 'USD', price: 3440, marketCap: 3440 * 13.0e9, eps: 345.15, totalDebt: 43.2e12, cash: 14.23e12,
    freeCashFlow: -3.04e12, ebitda: 5.95e12, operatingCashFlow: 4.2e12, capex: -7.2e12, high52: 22.11, low52: 21.27, priorClose: 3420 });
  const s = mk(null, 0.0062)(toyota());
  assert.ok(s._usdNormalized && s._localCurrency === 'JPY');
  near(s.price, 3440 * 0.0062, 1e-9, 'price $21.33, not "$3,440"');
  near(s.eps, 345.15 * 0.0062, 1e-9); near(s.totalDebt, 43.2e12 * 0.0062, 1); near(s.freeCashFlow, -3.04e12 * 0.0062, 1);
  near(s.operatingCashFlow, 4.2e12 * 0.0062, 1); near(s.capex, -7.2e12 * 0.0062, 1);
  near(s.priorClose, 3420 * 0.0062, 1e-9, 'a yen close converts');
  assert.strictEqual(s.high52, 22.11, 'a 52-week figure already in dollars beside a yen price is left alone');
  assert.strictEqual(s.low52, 21.27);
  // a dollar price (it matches the book row's USD price) is not converted again
  const row = { ticker: '7203.T', currency: 'JPY', price: 21.33, _usdNormalized: true, _localPrice: 3440, _localCurrency: 'JPY', _fxRate: 0.0062 };
  const d = mk({ '7203.T': row }, 0.0062)(Object.assign(toyota(), { price: 21.40 }));
  assert.ok(d._usdNormalized && d.price === 21.40 && d.eps === 345.15, 'flagged, not converted');
  // a US listing and an index are untouched; no FX rate converts nothing and says so
  const us = mk(null, 0.0062)({ ticker: 'AAPL', currency: 'USD', price: 270 });
  assert.ok(us.price === 270 && !us._usdNormalized);
  const ix = mk(null, 0.0062)({ ticker: '^N225', currency: 'JPY', price: 50000 });
  assert.strictEqual(ix.price, 50000);
  const nofx = mk(null, 'null')(toyota());
  assert.ok(nofx.price === 3440 && nofx._currencyUnconverted === true && !nofx._usdNormalized, 'nothing invented without a rate');
  // the wiring
  assert.ok(a.includes('const stock = _valuationToUsd(normalizeStock(raw));'));
  assert.ok(/price:\s+_localOnly \? null : \(stock\.price/.test(extract('syncStockToStockbook')), 'a local-currency stock never writes the USD row');
  assert.ok(extract('renderTodayStrip').includes("const open = _kv(parseNum(raw['priceopen']"), 'the strip\'s sheet cells in dollars');
  const nm = src('numeraire.js');
  assert.ok(nm.includes('const px = rowUsd != null ? rowUsd : stUsd;') && !nm.includes(': (stock && +stock.price);   // USD'), 'the Units card takes dollars only');
  assert.ok(/numeraire\.js\?v=20260615z(25[89]|2[6-9]\d|[3-9]\d\d)/.test(src('index.html')));   // z258 or later
});
test('Z258 live check #886 - the IPO check reads the FULL daily file (the sheet history is a year long)', async () => {
  const { ipoDateView } = load(['ipoDateView'], { pre: `
    const getHistoryForTicker = () => [{ date: '2025-12-22', price: 118 }, { date: '2025-12-23', price: 119 }];
    const fetchGitHubHistory = async () => null;
    const window = { VChart: { fetchDaily: async () => [{ d: '2006-06-13', c: 15.1 }, { d: '2006-06-14', c: 15.2 }] } };` });
  const w = await ipoDateView('WMT', '2025-12-09');
  assert.strictEqual(w.label, 'Listed here'); assert.ok(w.note.includes('2006-06-13'));
});

test('Z261 a Wikidata profile is used only when it is the company (12-22: UNH = University of New Hampshire, MS = EgyptAir)', async () => {
  const a = src('app.js');
  const i = a.indexOf('// z261: A WIKIDATA PROFILE IS USED ONLY WHEN IT IS THIS COMPANY.');
  const j = a.indexOf("if (typeof window !== 'undefined') window.companyProfileCheck = companyProfileCheck;");
  assert.ok(i > 0 && j > i);
  const { companyProfileCheck } = new Function(a.slice(i, j) + '\nreturn { companyProfileCheck };')();
  const R = (name, web_url, country, industry) => ({ name, web_url, country, industry });
  const W = (name, description, website) => ({ name, description, website });
  const no = [
    ['UNH', R('UnitedHealth Group Incorporated', 'https://www.unitedhealthgroup.com', 'United States', 'Healthcare Plans'), W('University of New Hampshire', 'public research university in New Hampshire, United States', 'https://www.unh.edu/')],
    ['MS', R('Morgan Stanley', 'https://www.morganstanley.com', 'United States', 'Capital Markets'), W('EgyptAir', 'national airline of Egypt', 'https://www.egyptair.com/')],
    ['KO', R('The Coca-Cola Company', 'https://www.coca-colacompany.com', 'United States', 'Beverages - Non-Alcoholic'), W('University of Copenhagen', 'public research university in Copenhagen, Denmark', 'https://www.ku.dk/')],
    ['BA', R('The Boeing Company', 'https://www.boeing.com', 'United States', 'Aerospace & Defense'), W('British Airways', 'flag carrier airline of the United Kingdom', 'https://britishairways.com/')],
    ['STEM', R('Stem, Inc.', 'https://www.stem.com', 'United States', 'Utilities - Renewable'), W('STEM', 'Czech company', 'https://en.stem.cz/')],
    ['CPRI', R('Capri Holdings Limited', 'https://www.capriholdings.com', 'United Kingdom', 'Luxury Goods'), W('Capri Nusa Satu Property', 'Indonesian company', 'http://www.caprinusa.com')],
    ['PENN', R('PENN Entertainment, Inc.', 'https://www.pennentertainment.com', 'United States', 'Resorts & Casinos'), W('University of Pennsylvania', 'private research university in Philadelphia, Pennsylvania, United States', 'https://upenn.edu')],
    ['DUK', R('Duke Energy Corporation', 'https://www.duke-energy.com', 'United States', 'Utilities - Regulated Electric'), W('Duke University', 'private university in Durham, North Carolina, USA', 'https://duke.edu')],
    ['DELL', R('Dell Technologies Inc.', 'https://www.dell.com', 'United States', 'Computer Hardware'), W('Dell Publishing', 'American publisher of books, magazines and comic books', 'http://bantam-dell.atrandom.com/')],
    ['HAL', R('Halliburton Company', 'https://www.halliburton.com', 'United States', 'Oil & Gas Equipment & Services'), W('HAL', 'French open access repository', 'https://hal.science/')],
    ['GOOG', R('Alphabet Inc.', 'https://abc.xyz', 'United States', 'Internet Content & Information'), W('Google', 'American multinational technology company, a subsidiary of Alphabet Inc.', 'https://about.google/')],
  ];
  for (const [t, row, wd] of no) assert.strictEqual(companyProfileCheck(row, wd).ok, false, `${t}: '${wd.name}' must not pass`);
  assert.ok(/university/.test(companyProfileCheck(no[0][1], no[0][2]).why));
  assert.strictEqual(companyProfileCheck(no[4][1], no[4][2]).why, "a company of czech republic; the listing's is united states");
  const yes = [
    ['IBM', R('International Business Machines Corporation', 'https://www.ibm.com', 'United States', 'Information Technology Services'), W('IBM', 'American multinational technology company', 'https://www.ibm.com/'), 'same website'],
    ['NFLX', R('Netflix, Inc.', 'https://www.netflix.com', 'United States', 'Entertainment'), W('Netflix, Inc.', 'American media company', 'https://ir.netflix.net/'), 'same name'],
    ['SPOT', R('Spotify Technology S.A.', 'https://www.spotify.com', 'Sweden', 'Internet Content & Information'), W('Spotify Technology', 'Luxembourgish holding company', 'https://investors.spotify.com/home/default.aspx'), 'same website'],
    ['BIRK', R('Birkenstock Holding plc', 'https://www.birkenstock-holding.com', 'United Kingdom', 'Footwear & Accessories'), W('Birkenstock', 'German shoe manufacturer', 'https://www.birkenstock.com/'), 'same name'],
    ['ADNT', R('Adient plc', 'https://www.adient.com', 'Ireland', 'Auto Parts'), W('Adient', 'American automotive parts manufacturer', 'http://www.adient.com'), 'same website'],
    ['TDOC', R('Teladoc Health, Inc.', 'https://www.teladochealth.com', 'United States', 'Health Information Services'), W('Teladoc', 'American healthcare company', 'http://www.teladoc.com/'), 'same name (shorter form)'],
  ];
  for (const [t, row, wd, why] of yes) assert.deepStrictEqual(companyProfileCheck(row, wd), { ok: true, why }, t);
  // no row to check against: not used (and not cached as a mismatch); a CIK match stands on its own
  assert.deepStrictEqual(companyProfileCheck(null, yes[0][2]), { ok: false, why: 'no book row to check it against', noRow: true });
  assert.deepStrictEqual(companyProfileCheck(null, { name: 'Alphabet Inc.', matchedBy: 'cik' }), { ok: true, why: 'SEC company number' });
  // the loader: a wrong profile is not returned and is remembered as rejected; a right one is returned and cached
  const files = { UNH: no[0][2], IBM: yes[0][2] };
  const rows = { UNH: no[0][1], IBM: yes[0][1] };
  const { fetchTrapp2CompanyFacts } = load(['fetchTrapp2CompanyFacts'], { pre: a.slice(i, j) + `
    const state = { company: {}, stock: null, _historyManifest: null };
    const GH_RAW = 'https://raw.githubusercontent.com/TheMostLocal';
    const getSheetUrls = () => [];
    const getCanonicalStockData = t => (${JSON.stringify(rows)})[t] || null;
    const console = { log() {}, warn() {} };
    const fetch = async url => { const t = url.split('/company/')[1].replace('.json', ''); const f = (${JSON.stringify(files)})[t];
      return f ? { ok: true, json: async () => JSON.parse(JSON.stringify(f)) } : { ok: false, status: 404 }; };
    globalThis.__z261state = state;` });
  assert.strictEqual(await fetchTrapp2CompanyFacts('UNH'), null);
  assert.strictEqual(globalThis.__z261state.company._factsRejected.UNH.name, 'University of New Hampshire');
  const ibm = await fetchTrapp2CompanyFacts('IBM');
  assert.ok(ibm && ibm.name === 'IBM' && ibm._identity === 'same website');
  assert.ok(/app\.js\?v=20260615z(2(6[1-9]|[7-9]\d)|[3-9]\d\d)/.test(src('index.html')) && /var APP_JS_BUILD = '20260615z(2(6[1-9]|[7-9]\d)|[3-9]\d\d)';/.test(a));   // z300: three-digit builds too   // z261 or later
});

test('Z263 the careers come only with a profile that is the company (12-22: BA showed British Airways\' Sean Doyle as its CEO)', async () => {
  const mk = (profile) => {
    const seen = [];
    const { fetchTrapp2LeadershipCareer } = load(['fetchTrapp2LeadershipCareer'], { pre: `
      const state = { _historyManifest: null };
      const GH_RAW = 'https://raw.githubusercontent.com/TheMostLocal';
      const fetchTrapp2CompanyFacts = async t => (${JSON.stringify(profile)});
      const fetch = async url => { __seen.push(url); return { ok: true, json: async () => ({ ticker: 'BA', people: [{ name: 'Sean Doyle' }] }) }; };`,
      globals: { __seen: seen } });
    return { f: fetchTrapp2LeadershipCareer, seen };
  };
  const wrong = mk(null);                                        // z261 set British Airways aside: no profile
  assert.strictEqual(await wrong.f('BA'), null);
  assert.strictEqual(wrong.seen.length, 0, 'the career file is never read');
  const right = mk({ name: 'IBM', _identity: 'same website' });
  const c = await right.f('IBM');
  assert.ok(c && c.people.length === 1 && right.seen[0].endsWith('/leadership/by_ticker/IBM.json'));
  const ceo = extract('fnCEO');
  assert.ok(ceo.includes('state.company?._factsRejected?.[String(ticker).toUpperCase()]') && ceo.includes("is another entity - <strong>"), 'the CEO function says why');
  const bv = (src('app.js').match(/var APP_JS_BUILD = '(20260615z\d+)';/) || [])[1];   // z268: any later build
  assert.ok(bv && bv >= '20260615z263' && src('index.html').includes(`app.js?v=${bv}`) && src('index.html').includes(`var want = '${bv}'`), bv);
});

// ------------------------------------------------------------------------------------------------ z265 ---
test('Z265 one person or two - the SEC leadership asks in Review (12-22: DGX listed J. E. Davis and James E. Davis as two CEOs)', () => {
  const vm = require('vm');
  const store = { 'valuatio.reviewQueue.v1': JSON.stringify([
    { id: 'person:DGX:davis+davis-james', type: 'dataCheck', feed: true, source: 'SEC filings', area: 'Leadership', kind: 'person', sev: 'divergence',
      ticker: 'DGX', label: "DGX: one person or two? 'J. E. Davis' and 'James E. Davis'", detail: 'Form 4 / 10-Q', names: ['J. E. Davis', 'James E. Davis'], why: 'an initial' },
    { id: 'wrap:x:2026-12-23', type: 'dataCheck', feed: true, source: 'Market Wrap', area: 'Inputs', kind: 'wrap', sev: 'error', label: 'x' },
    { id: 'ledger:1:stop', type: 'dataCheck', feed: true, source: 'Bot ledger audit', area: 'Bot', kind: 'ledger', sev: 'error', label: 'y' }]) };
  const resolved = {}, dismissed = [];
  const sb = { console, setTimeout: () => 0, setInterval: () => 0, Date, JSON, Math, Array, Set, Map, Object, String, Number, isFinite, parseFloat,
    localStorage: { getItem: k => (k in store ? store[k] : null), setItem: (k, v) => { store[k] = v; } },
    document: { readyState: 'complete', getElementById: () => null, querySelector: () => null, hidden: false },
    loadReviewResolved: () => Object.assign({}, resolved), saveReviewResolved: m => { Object.assign(resolved, m); },
    reviewDismiss: id => { dismissed.push(id); resolved[id] = '2026-12-23T12:00:00Z'; }, flashStatus: () => {} };
  sb.window = sb;
  vm.createContext(sb);
  vm.runInContext(src('datareview.js'), sb);
  const D = sb.window.DataReview;
  assert.ok(/^z\d{3}$/.test(D.VER) && D.VER >= 'z265', D.VER);              // z276: any later build
  const q = JSON.parse(store['valuatio.reviewQueue.v1'])[0];
  const html = D.card(q);
  assert.ok(html.includes("DataReview.person('person:DGX:davis+davis-james','same')") && html.includes('>Same person<') && html.includes('>Different people<'), 'two answers');
  assert.ok(!html.includes('✓ Reviewed'), 'no bare "reviewed" on a question');
  assert.ok(html.includes('J. E. Davis') && html.includes('(an initial)'));
  const sec = D.section(JSON.parse(store['valuatio.reviewQueue.v1']));
  const cats = D.chips(JSON.parse(store['valuatio.reviewQueue.v1']));      // z398: a category per kind
  assert.ok(cats.includes('One person or two · 1') && cats.includes('Bot trades · 1') && !cats.includes('Other ·'), cats);
  assert.ok(sec.includes('✓ Mark these 2 data checks reviewed'), 'the bulk button leaves the question out');
  D.person('person:DGX:davis+davis-james', 'same');
  assert.ok(resolved['person:DGX:davis+davis-james#same'] && dismissed[0] === 'person:DGX:davis+davis-james', 'the answer beside the decision (XTRAPP)');
  D.person('person:DGX:x+y', 'maybe');
  assert.strictEqual(dismissed.length, 1, 'only same / different');
  assert.ok(/datareview\.js\?v=20260615z(2[6-9]|3\d|4\d)\d/.test(src('index.html')));
});

// ------------------------------------------------------------------------------------------------ z266 ---
test('Z266 a value you entered vs the SEC filing - Review: keep mine, or use the SEC\'s (§1r entry 45)', () => {
  const vm = require('vm');
  const q = { id: 'fin:AVGO:manual:abc123def456', type: 'dataCheck', feed: true, source: 'Financials audit', area: 'Financials', kind: 'manual',
    sev: 'watch', ticker: 'AVGO', fixKey: 'balance|2026-11-01|totalStockholdersEquity', label: 'AVGO: your shareholders\' equity …',
    values: { manual: 112488000000, sec: 110000000000, yahoo: null } };
  const store = { 'valuatio.reviewQueue.v1': JSON.stringify([q]) }, cleared = [], dismissed = [];
  const sb = { console, setTimeout: () => 0, setInterval: () => 0, Date, JSON, Math, Array, Set, Map, Object, String, Number, isFinite, parseFloat,
    localStorage: { getItem: k => (k in store ? store[k] : null), setItem: (k, v) => { store[k] = v; } },
    document: { readyState: 'complete', getElementById: () => null, querySelector: () => null, hidden: false },
    loadReviewResolved: () => ({}), saveReviewResolved: () => {}, reviewDismiss: id => dismissed.push(id), flashStatus: () => {} };
  sb.window = sb;
  sb.FinMerge = { clearFix: (t, k) => cleared.push([t, k]) };
  vm.createContext(sb);
  vm.runInContext(src('datareview.js'), sb);
  const D = sb.window.DataReview;
  assert.ok(/^z\d{3}$/.test(D.VER) && D.VER >= 'z266', D.VER);              // z276: any later build
  const html = D.card(q);
  assert.ok(html.includes('yours 112.49B · SEC 110.00B') && html.includes('>Keep mine<') && html.includes(">Use the SEC's<"), html);
  assert.ok(html.includes("DataReview.done('fin:AVGO:manual:abc123def456')") && !html.includes('✓ Reviewed'));
  D.useSec(q.id);
  assert.deepStrictEqual(cleared, [['AVGO', 'balance|2026-11-01|totalStockholdersEquity']]);
  assert.deepStrictEqual(dismissed, [q.id]);
  assert.ok(/datareview\.js\?v=20260615z(2[6-9]|3\d|4\d)\d/.test(src('index.html')));
});

// ------------------------------------------------------------------------------------------------ z268 ---
test('Z268 dead symbols - the symbol registry: a book\'s tickers.txt lines in Review (Lists) and a symbol\'s history on DES', () => {
  const vm = require('vm');
  const reg = { schema: 'valuatio-symbols/v1', asOf: '2026-12-23T23:12:00Z', symbols: {
    PARA: { events: [
      { symbol: 'PARA', type: 'merged', date: '2025-08-07', text: 'Paramount Global merged into Paramount, a Skydance Corporation (PSKY) on 2025-08-07', source: 'https://www.nasdaqtrader.com/x', checked: '2026-12-23' },
      { symbol: 'PARA', type: 'reassigned', date: '2026-08-07', text: 'PARA is Banzai International, Inc. since 2026-08-07 (it was BNZI)', source: 'https://finviz.com/x', checked: '2026-12-23' },
      { symbol: 'PARA', type: 'company-renamed', date: '2026-10-27', text: 'Banzai International, Inc. renamed itself Parabolic Technologies, Inc. on 2026-10-27 (the symbol stayed PARA)', source: null, checked: null }],
      now: 'x', nowType: 'company-renamed', sameCompanySince: '2026-08-07' },
    BK: { events: [{ symbol: 'BK', type: 'renamed', date: '2026-05-21', text: 'BNY trades as BNY since 2026-05-21', source: 'https://www.bny.com/x', checked: '2026-12-23' }],
      now: 'The Bank of New York Mellon Corporation (BNY) trades as BNY since 2026-05-21 (NYSE)', nowType: 'renamed', gone: true },
    BNY: { formerly: [{ symbol: 'BK', on: '2026-05-21', text: 'BNY was BK until 2026-05-21 (The Bank of New York Mellon Corporation (BNY))', source: 'https://www.bny.com/x', checked: '2026-12-23' }] },
    'BRK-B': { events: [{ symbol: 'BRK-B', type: 'otc', date: '2026-12-20', text: 'x <b>bold</b>', source: 'javascript:alert(1)', detected: '2026-12-21' }], now: 'x', gone: true } } };
  const sb = { console, window: {}, fetch: async () => ({ ok: true, json: async () => reg }), Date, JSON, Math, String, Number, Array, Object, Promise };
  sb.window = sb;
  vm.createContext(sb);
  vm.runInContext(src('symbols.js'), sb);
  const S = sb.window.Symbols;
  assert.ok(S.VER >= 'z268', S.VER);                                            // z374: any later build
  S._set(reg);
  assert.strictEqual(S.key(' brk.b '), 'BRK-B');
  assert.strictEqual(JSON.stringify(S.lines('PARA').map(x => x.date)), JSON.stringify(['2026-10-27', '2026-08-07', '2025-08-07']), 'newest first');
  const para = S.html('para');
  assert.ok(para.includes('Symbol history · PARA') && para.includes("data kept under PARA before 2026-08-07 is another company's"), para);
  assert.ok(para.includes('href="https://finviz.com/x"') && para.includes('(it was BNZI)'));
  const bk = S.html('BK');
  assert.ok(bk.includes('BK no longer prices the company it named') && bk.includes('trades as BNY since 2026-05-21'));
  assert.ok(S.html('BNY').includes('BNY was BK until 2026-05-21'));
  const brk = S.html('BRK.B');
  assert.ok(brk.includes('x &lt;b&gt;bold&lt;/b&gt;') && !brk.includes('javascript:') && brk.includes("(seen in the SEC's ticker map)"), 'escaped; only https sources link');
  assert.strictEqual(S.html('AAPL'), '');
  // Review: one card per book
  const q = { id: 'symbols:TRAPP2-2:0123456789ab', type: 'dataCheck', feed: true, source: 'Symbol registry', area: 'Lists', kind: 'symbols', sev: 'watch',
    book: 'TRAPP2-2', asOf: '2026-12-23T23:12:00Z', label: "TRAPP2-2's tickers.txt: 2 lines to change - 1 renamed, 1 acquired", detail: 'd',
    lines: [{ line: 161, listed: 'BK', symbol: 'BK', status: 'renamed', why: 'BNY trades as BNY since 2026-05-21', suggest: 'change the line to BNY', source: 'https://www.bny.com/x', checked: '2026-12-23' },
            { line: 220, listed: 'ROKU', symbol: 'ROKU', status: 'acquired', why: 'Roku, Inc. was acquired by Fox Corporation (FOXA) on 2026-11-06', suggest: 'remove the line (Fox Corporation trades as FOXA)' }] };
  const store = { 'valuatio.reviewQueue.v1': JSON.stringify([q, { id: 'wrap:x:2026-12-23', type: 'dataCheck', feed: true, source: 'Market Wrap', kind: 'wrap', sev: 'error', label: 'x' }]) };
  const dismissed = [];
  const sb2 = { console, setTimeout: () => 0, setInterval: () => 0, Date, JSON, Math, Array, Set, Map, Object, String, Number, isFinite, parseFloat,
    localStorage: { getItem: k => (k in store ? store[k] : null), setItem: (k, v) => { store[k] = v; } },
    document: { readyState: 'complete', getElementById: () => null, querySelector: () => null, hidden: false },
    loadReviewResolved: () => ({}), saveReviewResolved: () => {}, reviewDismiss: id => dismissed.push(id), flashStatus: () => {} };
  sb2.window = sb2;
  vm.createContext(sb2);
  vm.runInContext(src('datareview.js'), sb2);
  const D = sb2.window.DataReview;
  assert.ok(D.VER >= 'z268', D.VER);                                            // z276: any later build
  const html = D.card(q);
  assert.ok(html.includes('line 161 · <b>BK</b>') && html.includes('→ change the line to BNY') && html.includes('>source</a>'), html);
  assert.ok(html.includes("DataReview.copyList('symbols:TRAPP2-2:0123456789ab')") && html.includes('>Copy the list<') && html.includes('✓ Reviewed'));
  assert.ok(html.includes('>acquired</span>') || html.includes(' acquired</span>'));
  const sec = D.section(JSON.parse(store['valuatio.reviewQueue.v1']));
  assert.ok(sec.includes('DATA CHECKS · ') && D.chips(JSON.parse(store['valuatio.reviewQueue.v1'])).includes('Ticker lists · 1'), 'a Ticker lists chip');
  const txt = D.copyList(q.id);
  assert.ok(txt.startsWith('TRAPP2-2 data/tickers.txt - 2 lines (Valuatio symbol registry, 2026-12-23)'), txt);
  assert.ok(txt.includes('line 161: BK - change the line to BNY. BNY trades as BNY since 2026-05-21 [https://www.bny.com/x]'), txt);
  D.done(q.id);
  assert.deepStrictEqual(dismissed, [q.id]);
  // the description page reads it, and index.html loads it
  const des = extract('fnDES');
  assert.ok(des.includes('symNote = await window.Symbols.note(merged.ticker || ticker)') && des.includes('setFnOverlayBody(`${symNote}'), 'DES shows the history on top');
  const ix = src('index.html');
  assert.ok(/<script src="datareview\.js\?v=20260615z\d+"><\/script>\n<script src="symbols\.js\?v=20260615z\d+"><\/script>/.test(ix));   // z276: datareview's ?v= moves on
});

// ------------------------------------------------------------------------------------------------ z374 ---
// The registry's own records (TRAPP2-ANALYTICS data/symbols/registry.json as pipeline/symbols.py writes it since z372)
const Z374 = () => JSON.parse(fs.readFileSync(path.join(__dirname, 'fixtures', 'symbols_registry_z374.json'), 'utf8'));
// symbols.js on a small page: just the elements it touches
function z374Page(reg, { rows = [], tic = '' } = {}) {
  const vm = require('vm');
  const el = id => ({ id, innerHTML: '', textContent: '', style: {}, dataset: {}, parentNode: { insertBefore(n) { els[n.id] = n; } },
    querySelector(q) { return q === '[data-sym-banner]' && /data-sym-banner/.test(this.innerHTML) ? this : null; },
    insertAdjacentHTML(w, h) { this.innerHTML = w === 'afterbegin' ? h + this.innerHTML : this.innerHTML + h; } });
  const els = { summary: el('summary'), 'fn-overlay-body': el('fn-overlay-body'), 'fn-overlay-tic': Object.assign(el('fn-overlay-tic'), { textContent: tic }) };
  const clicks = [], opened = [], closed = [];
  const sb = { console, Date, JSON, Math, String, Number, Array, Object, Promise, setTimeout: () => 0, fetch: async () => ({ ok: true, json: async () => reg }),
    state: { stock: null, stockbook: { rows } },
    document: { getElementById: id => els[id] || null, createElement: () => el(''), querySelector: () => null, querySelectorAll: () => [], addEventListener: (n, f) => { if (n === 'click') clicks.push(f); } },
    renderSummary: () => 'drawn', setFnOverlayBody: h => { els['fn-overlay-body'].innerHTML = h; }, closeFnOverlay: () => closed.push(1), openTickerInValuation: t => opened.push(t) };
  sb.window = sb;
  vm.createContext(sb);
  vm.runInContext(src('symbols.js'), sb);
  return { S: sb.Symbols, sb, els, clicks, opened, closed };
}
test('Z374 an old ticker says EXPIRED in big letters, what happened, when, what each share became and where it went (KVUE, EA, DISH)', () => {
  const { S } = z374Page(Z374());
  S._set(Z374());
  const k = S.banner('kvue');
  assert.ok(/data-sym-big[^>]*font-size:clamp\(30px[^>]*>EXPIRED</.test(k), k);
  assert.ok(k.includes('KVUE · Kenvue Inc.') && k.includes('BOUGHT · Nov 2, 2026'));
  assert.ok(k.includes('It was bought by Kimberly-Clark Corporation. Each share became 0.14625 KMB shares and $3.50 in cash.'));
  assert.ok(k.includes('data-sym-open="KMB"') && k.includes('KMB · Kimberly-Clark Corporation →'), 'a link to the successor');
  assert.ok(k.includes('href="https://www.sec.gov/Archives/edgar/data/1944048/'), 'the filing');
  const ea = S.banner('EA');
  assert.ok(ea.includes('WENT PRIVATE · Aug 4, 2026') && ea.includes('$210.00 in cash') && !ea.includes('data-sym-open'), 'no ticker to go on to');
  const dish = S.banner('DISH');
  assert.ok(dish.includes('data-sym-open="ECHO"') && dish.includes('EchoStar Corporation trades as ECHO since 2026-06-24'), 'the link goes to what the successor trades as today');
  assert.ok(S.banner('IMST').includes('Last traded Jul 31, 2026.'));
  assert.strictEqual(S.banner('AAPL'), '');
  // DES has it once: the banner, then the history under it
  const des = S.html('KVUE');
  assert.strictEqual(des.split('data-sym-banner').length, 2);
  assert.ok(des.indexOf('EXPIRED') < des.indexOf('Symbol history · KVUE') && !des.includes('no longer prices the company it named'));
});
test('Z374 a ticker that changed hands shows both companies (GOLD, LAZR, PARA); a renamed company that kept it shows none (BEP)', () => {
  const { S } = z374Page(Z374());
  S._set(Z374());
  const g = S.banner('GOLD');
  assert.ok(g.includes('GOLD has been two companies') && g.includes('GOLD · Gold.com, Inc.') && g.includes('SINCE Dec 2, 2025'), g);
  assert.ok(g.includes('Barrick Gold Corporation') && g.includes('data-sym-open="B"') && g.includes('NEW TICKER · May 9, 2025'));
  const p = S.banner('PARA');
  assert.ok(p.includes('PARA · Parabolic Technologies, Inc.') && p.includes('Paramount Global') && p.includes('data-sym-open="SKYD"'), 'the name it has now, and where the old one went');
  assert.ok(S.banner('LAZR').includes('Tema Photonics &amp; Optical ETF') && S.banner('LAZR').includes('Luminar Technologies, Inc.'));
  assert.strictEqual(S.banner('BEP'), '');
  assert.ok(S.chartNote('GOLD', '2004-01-02').includes("another company's ticker since Dec 2, 2025") && S.chartNote('GOLD', '2025-12-02') === '');
});
test('Z374 a bankruptcy while it still trades, an announced deal, a change not confirmed: said as what they are, never EXPIRED', () => {
  const reg = Z374();
  reg.pending = [{ symbol: 'ADT', name: 'ADT Inc.', by: 'Abode Parent, LLC', cash: 10, announced: '2026-12-01', source: 'https://www.sec.gov/x' },
    { symbol: 'SHLS', name: 'Shoals', by: 'Array Technologies', byTicker: 'ARRY', ratio: 1.6931, unclear: true }];
  reg.symbols.XYZ = { events: [], gone: true, expired: { on: '2026-12-01', word: "LEFT THE SEC'S LIST", name: 'X <b>Y</b>', headline: "The SEC's list no longer has it.", sure: false, source: 'javascript:alert(1)' } };
  const { S } = z374Page(reg);
  S._set(reg);
  const o = S.banner('OPTU');
  assert.ok(o.includes('BANKRUPTCY FILED') && o.includes('its plan cancels the existing shares') && !o.includes('EXPIRED'));
  const a = S.banner('ADT');
  assert.ok(a.includes('DEAL ANNOUNCED') && a.includes('ADT Inc. agreed to be bought by Abode Parent, LLC on Dec 1, 2026, for $10.00 in cash a share. It hasn\'t closed, so ADT still trades.') && !a.includes('EXPIRED'), a);
  assert.ok(!S.banner('SHLS').includes('1.6931'), 'terms that were not clear are not shown as terms');
  const m = S.banner('MAPS');
  assert.ok(m.includes('OFF ITS EXCHANGE') && m.includes('It left Nasdaq for the over-the-counter market. It still trades there') && !m.includes('EXPIRED'), m);
  assert.ok(S.badge('MAPS').includes('>OTC<') && S.tag('MAPS') === 'off its exchange since Apr 24, 2026' && S.chartNote('MAPS').includes('over the counter'));
  const x = S.banner('XYZ');
  assert.ok(x.includes('LOOKS EXPIRED') && x.includes('not confirmed by a filing yet') && x.includes('X &lt;b&gt;Y&lt;/b&gt;') && !x.includes('javascript:'));
  assert.ok(S.badge('XYZ').includes('EXPIRED?') && S.badge('OPTU') === '' && S.badge('GOLD') === '');
});
test('Z374 search finds an old ticker by its ticker or its name after its line has left the books, tagged EXPIRED', () => {
  const { S, sb } = z374Page(Z374());
  S._set(Z374());
  const by = q => Array.from(S.search(q), x => x.key);
  assert.strictEqual(by('KVUE').join(), 'KVUE');
  assert.ok(by('kenv').includes('KVUE') && by('KV').includes('KVUE'));
  assert.ok(S.search('KVUE')[0].desc.startsWith('EXPIRED · bought Nov 2, 2026 · now KMB'), S.search('KVUE')[0].desc);
  assert.deepStrictEqual([by('').length, by('OPTU').length, by('GOLD').length], [0, 0, 0], 'only stopped tickers');
  sb.state.stockbook.rows = [{ ticker: 'KVUE' }];
  assert.deepStrictEqual(by('KVUE').length, 0, 'one still in the books is in the ticker matches, not listed twice');
  assert.ok(S.tag('KVUE').includes('EXPIRED') && S.tag('GOLD').startsWith('was Barrick Gold Corporation'));
  const f = extract('updateSuggestions');
  assert.ok(f.includes('_sy.search(lastToken)') && f.includes('_sy.tag(r.ticker)'));
});
test('Z374 the banner stands on the Valuation page and on every function page, once; its link opens the successor', async () => {
  const pg = z374Page(Z374(), { tic: 'KVUE' });
  assert.strictEqual(pg.sb.renderSummary({ ticker: 'KVUE' }), 'drawn');
  await pg.S.load(); await new Promise(r => setImmediate(r));
  pg.sb.state.stock = { ticker: 'KVUE' };
  pg.sb.renderSummary({ ticker: 'KVUE' });
  assert.ok(pg.els['sym-banner'].innerHTML.includes('EXPIRED') && pg.els['sym-banner'].style.display === '');
  pg.sb.renderSummary({ ticker: 'AAPL' });
  assert.ok(pg.els['sym-banner'].innerHTML === '' && pg.els['sym-banner'].style.display === 'none', "the next ticker doesn't keep it");
  pg.sb.setFnOverlayBody('<p>the statements</p>');
  const b = pg.els['fn-overlay-body'].innerHTML;
  assert.ok(b.indexOf('EXPIRED') < b.indexOf('the statements') && b.split('data-sym-banner').length === 2);
  pg.sb.setFnOverlayBody(pg.S.html('KVUE') + '<p>DES</p>');
  assert.strictEqual(pg.els['fn-overlay-body'].innerHTML.split('data-sym-banner').length, 2, 'DES brings its own');
  let stopped = 0;
  pg.clicks[0]({ target: { closest: q => (q === '[data-sym-open]' ? { getAttribute: () => 'KMB' } : null) }, preventDefault: () => { stopped++; } });
  assert.deepStrictEqual([pg.opened[0], stopped, pg.closed.length], ['KMB', 1, 1]);
});
test('Z374 old prices and statements come from the archive: asked last, never remembered as the ticker\'s book', async () => {
  const { _histBases } = load(['_histBases'], { pre: "const GH_RAW = 'R'; const FX_OFFICIAL_HIST = 'R/TRAPP2-ANALYTICS/main/data/fx/history/'; const _histBookGet = () => null; const window = {};" });
  const b = _histBases('KVUE');
  assert.deepStrictEqual(b.slice(7), ['TRAPP2', 'TRAPP2-2', 'TRAPP2-3', 'TRAPP2-4', 'TRAPP2-5', 'TRAPP2-6'].map(r => `R/${r}/main/data/archive/history/`));
  assert.ok(b.slice(0, 7).every(x => !x.includes('archive')) && !_histBases('ES=F').some(x => x.includes('archive')));
  assert.ok(extract('fetchGitHubHistory').includes("if (!/\\/archive\\//.test(b)) _histBookSet("));
  const seen = [];
  const mk = has => new Function('GH_RAW', 'fetch', `${extract('_fetchBooksFinancials')}\nreturn _fetchBooksFinancials;`)('R',
    async u => { seen.push(u); return has && u.includes(has) ? { ok: true, status: 200, json: async () => ({ income: [1] }) } : { ok: false, status: 404 }; });
  const old = await mk('TRAPP2-2/main/data/archive/financials/KVUE.json')('KVUE');
  assert.ok(old.archived && old.doc.income.length === 1 && seen.findIndex(u => u.includes('/archive/')) === 7, 'after the live files');
  assert.deepStrictEqual(await mk(null)('NOPE'), { doc: null, absent: true });
  assert.ok(src('charts.js').includes("'archive/history'") && src('tachart.js').includes("'archive/history'") && src('tachart.js').includes("if (dir === 'history') TA.book.set(t, b);"));
  assert.ok(src('app.js').includes('window.Symbols.chartNote(tk, daily[0].d)') && src('tachart.js').includes('window.Symbols.chartNote(T, P.dates[i0])'), 'both charts say it');
  assert.ok(src('app.js').includes('window.Symbols.badge(r.ticker)') && src('pages/portfolio.js').includes('window.Symbols.badge(e.ticker)'), 'and the tables');
});

// ------------------------------------------------------------------------------------------------ z276 ---
test('Z276 Review asks about a 13D/13G individual no officer matches - Yes / No, answered once', () => {
  const vm = require('vm');
  const store = {}, dismissed = [], saved = [];
  let resolvedMap = {};
  const q = { id: 'holder:TSLA:elon-musk', type: 'dataCheck', source: 'SEC filings', area: 'Leadership', kind: 'holder', sev: 'watch',
              ticker: 'TSLA', name: 'Elon R. Musk', pct: 18.147, label: 'TSLA: is Elon R. Musk management? (13G 2026-06-16, 18.1% of the shares)',
              detail: 'Yes - management: the management score counts the stake as ownership held.' };
  store['valuatio.reviewQueue.v1'] = JSON.stringify([q]);
  const sb2 = { console, setTimeout: () => 0, setInterval: () => 0, clearTimeout, Promise, JSON, Math, Date, Number, String, Array, Object, RegExp, Set, Map,
    isFinite, parseFloat, localStorage: { getItem: k => (k in store ? store[k] : null), setItem: (k, v) => { store[k] = v; } },
    document: { readyState: 'complete', getElementById: () => null, querySelector: () => null, hidden: false },
    loadReviewResolved: () => resolvedMap, saveReviewResolved: m => { resolvedMap = m; saved.push(Object.keys(m)); },
    reviewDismiss: id => dismissed.push(id), flashStatus: () => {} };
  sb2.window = sb2;
  vm.createContext(sb2);
  vm.runInContext(src('datareview.js'), sb2);
  const D = sb2.window.DataReview;
  assert.ok(/^z\d{3}$/.test(D.VER) && D.VER >= 'z276', D.VER);
  const html = D.card(q);
  assert.ok(html.includes("DataReview.holder('holder:TSLA:elon-musk','yes')") && html.includes('>Yes, role not known<'), html);
  assert.ok(html.includes("DataReview.holder('holder:TSLA:elon-musk','no')") && html.includes('>No role<'));
  assert.ok(html.includes('Elon R. Musk') && html.includes('18.1% of TSLA'), html);
  assert.ok(!html.includes('✓ Reviewed'), 'a question needs its answer, not reviewed');
  D.holder(q.id, 'maybe');
  assert.deepStrictEqual(dismissed, [], 'only yes / no');
  D.holder(q.id, 'yes');
  assert.ok(resolvedMap['holder:TSLA:elon-musk#yes'], 'the answer rides beside the decision');
  assert.deepStrictEqual(dismissed, [q.id]);
  const ix = src('index.html');
  assert.ok(/<script src="datareview\.js\?v=20260615z(27[6-9]|2[89]\d|[34]\d\d)"><\/script>/.test(ix));
});

// ------------------------------------------------------------------------------------------------ z270 ---
test('Z270 a notice when TRAPP2-1 can\'t be read (build order #23, resilience 3)', async () => {
  const vm = require('vm');
  const sess = { getItem: k => sess._[k] || null, setItem: (k, v) => { sess._[k] = v; }, _: {} };
  const inserted = [];
  const doc = { readyState: 'complete', hidden: false, getElementById: () => null,
    createElement: () => { const o = { innerHTML: '' }; Object.defineProperty(o, 'firstElementChild', { get: () => ({ html: o.innerHTML }) }); return o; },
    querySelector: sel => (sel === 'header' ? { insertAdjacentElement: (pos, el) => inserted.push([pos, el.html]) } : null) };
  const sb = { console, setTimeout: () => 0, setInterval: () => 0, Date, JSON, Math, Array, Object, String, Number, isFinite, Promise,
    document: doc, sessionStorage: sess };
  sb.window = sb;
  vm.createContext(sb);
  vm.runInContext(src('t21notice.js'), sb);
  const N = sb.window.T21Notice;
  assert.strictEqual(N.VER, 'z270');
  const now = Date.parse('2026-12-23T16:00:00Z');                         // 11:00 ET, the market open
  const open = { trading: true, phase: 'open' }, wknd = { trading: false, phase: 'closed' };
  assert.strictEqual(N.assess({ runnerRead: true, runnerAt: '2026-12-23T15:52:00Z', session: open }, now).level, 'ok');
  const s = N.assess({ runnerRead: true, runnerAt: '2026-12-23T14:00:00Z', session: open }, now);
  assert.ok(s.level === 'stale' && s.ageMin === 120, JSON.stringify(s));
  assert.ok(N.text(s).startsWith('TRAPP2-1 last published 2 h ago (Dec 23, 9:00 AM ET)'), N.text(s));
  assert.strictEqual(N.assess({ runnerRead: true, runnerAt: '2026-12-23T14:00:00Z', session: wknd }, now).level, 'ok', 'off-session: 26 hours');
  assert.strictEqual(N.assess({ runnerRead: true, runnerAt: '2026-12-21T14:00:00Z', session: wknd }, now).level, 'stale');
  const d = N.assess({ runnerRead: false, tape: { ok: false, error: 'HTTP 404' }, session: open }, now);
  assert.strictEqual(d.level, 'down');
  assert.ok(N.text(d).startsWith("TRAPP2-1 can't be read right now") && N.text(d).includes("FX takes the ECB's fixing"));
  assert.strictEqual(N.assess({ runnerRead: false, tape: { ok: true, ageMin: 3 }, session: open }, now).level, 'ok', 'the tape is fresh');
  assert.strictEqual(N.assess({ runnerRead: false, ratesRead: false, session: open }, now).level, 'down');
  assert.ok(N.assess({}, now).unknown && N.assess({}, now).level === 'ok', 'nothing known: nothing said');
  // render + hide
  sb.window.__t21Mirror = { status: async () => ({ updatedAt: new Date(Date.now() - 3 * 3600000).toISOString() }) };
  sb.marketSession = () => ({ kind: 'regular', phase: 'open' });
  vm.runInContext('marketSession = window.marketSession', sb);
  const a = await N.check();
  assert.strictEqual(a.level, 'stale');
  assert.ok(inserted.length === 1 && inserted[0][0] === 'afterend' && inserted[0][1].includes('⚠ TRAPP2-1') && inserted[0][1].includes('T21Notice.hide()'));
  N.hide();
  assert.ok(Object.values(sess._)[0].startsWith('stale|'), 'hidden for this state only');
  assert.ok(src('index.html').includes('<script src="t21notice.js?v=20260615z398"></script>'));
});


// ------------------------------------------------------------------------------------------------ z278 ---
// SR-81 (daily site check 12-23, STATUS §1r entry 64): the description box showed Wikipedia pages of something else.
// The search results and page summaries below are Wikipedia's own answers, read 12-23 (trimmed to the fields used).
const WIKI_Z278 = {
  search: {
    'SI=F': ['SI=F', ['Rocco Siffredi', 'Sifan Hassan', 'Labi Siffre']],
    '7203.T': ['7203.T', ['720th Special Tactics Group', '720th Bombardment Squadron', '720th Military Police Battalion']],
    'TOYOTA MOTOR (company)': ['TOYOTA MOTOR (company)', ['Toyota Motor Company']],
  },
  page: {
    Toyota_Motor_Company: { type: 'standard', title: 'Toyota', description: 'Japanese automotive manufacturer',
      extract: 'Toyota Motor Corporation , commonly known as simply Toyota, is a Japanese multinational automotive manufacturer headquartered in Toyota City, Aichi, Japan. Founded in 1937 by Kiichiro Toyoda, Toyota is the largest automobile manufacturer in the world, producing about 10 million vehicles per year.' },
    '720th_Special_Tactics_Group': { type: 'standard', title: '720th Special Tactics Group', description: 'Military unit',
      extract: 'The 720th Special Tactics Group is one of the special operations ground components of the 24th Special Operations Wing, assigned to Air Force Special Operations Command (AFSOC) of the United States Air Force. The group is headquartered at Hurlburt Field, Florida.' },
    Rocco_Siffredi: { type: 'standard', title: 'Rocco Siffredi', description: 'Italian pornographic actor (born 1964)',
      extract: 'Rocco Antonio Tano, known professionally as Rocco Siffredi, is an Italian pornographic actor, director, and producer. He has starred in more than 1,300 pornographic films since 1986.' },
  },
};
function wikiZ278Kit() {
  const a = src('app.js');
  const i = a.indexOf('// z261: A WIKIDATA PROFILE IS USED ONLY WHEN IT IS THIS COMPANY.');
  const j = a.indexOf("if (typeof window !== 'undefined') window.companyProfileCheck = companyProfileCheck;");
  const asked = [];
  const fetch = async url => {
    asked.push(url);
    const q = (url.match(/[?&]search=([^&]+)/) || [])[1];
    if (q != null) { const r = WIKI_Z278.search[decodeURIComponent(q)]; return { ok: true, json: async () => r || [decodeURIComponent(q), []] }; }
    const t = decodeURIComponent(url.split('/page/summary/')[1] || '');
    const pg = WIKI_Z278.page[t];
    return pg ? { ok: true, json: async () => JSON.parse(JSON.stringify(pg)) } : { ok: false, status: 404 };
  };
  const names = ['_instrumentKind', 'instrumentDescription', '_firstSentence', '_descNamesCompany', 'wikiPageIsCompany', 'descriptionJunk',
    'fetchWikipediaSummary', 'displayNameForRow', 'classifyAsset', '_isCnIndexCode'];
  const consts = a.slice(a.indexOf('const _WIKI_NOT_CO = '), a.indexOf('function _descNamesCompany('));
  const etfRx = (a.match(/const KNOWN_ETF_PATTERN = [^\n]+\n/) || [''])[0], usIdx = (a.match(/const US_INDEX_PATTERN = [^\n]+\n/) || [''])[0];
  const kit = load(names, { pre: a.slice(i, j) + consts + etfRx + usIdx, globals: { fetch, window: undefined } });
  kit.asked = asked;
  return kit;
}

test('Z278 SR-81 - the description box: an instrument is not searched, a company by its name only, a page used only when it is the company', async () => {
  const K = wikiZ278Kit();
  // the symbols the check saw: no search at all - SI=F's first hit was a biography, 7203.T's a US Air Force unit
  assert.strictEqual(await K.fetchWikipediaSummary('SI=F', 'Silver Mar 27'), null);
  assert.strictEqual(await K.fetchWikipediaSummary('7203.T', null), null, 'no name: no search (the ticker found the 720th Special Tactics Group)');
  assert.strictEqual(await K.fetchWikipediaSummary('7203.T', '7203.T'), null);
  assert.strictEqual(K.asked.length, 0, K.asked);
  // by its name: Toyota, checked against the book row (same name, shorter form; Japanese = Japan)
  const toy = await K.fetchWikipediaSummary('7203.T', 'TOYOTA MOTOR CORP', { country: 'Japan' });
  assert.strictEqual(toy, 'Toyota Motor Corporation , commonly known as simply Toyota, is a Japanese multinational automotive manufacturer headquartered in Toyota City, Aichi, Japan.');
  assert.ok(K.asked.every(u => !/search=(SI%3DF|7203\.T)/.test(u)), 'the ticker is never searched');
  // the page check on the real summaries
  const P = WIKI_Z278.page;
  assert.deepStrictEqual(K.wikiPageIsCompany(P.Toyota_Motor_Company, { name: 'TOYOTA MOTOR CORP', country: 'Japan' }), { ok: true, why: 'same name (shorter form)' });
  assert.strictEqual(K.wikiPageIsCompany(P.Toyota_Motor_Company, { name: 'Toyota Industries Corp', country: 'Japan' }).ok, false, 'another Toyota');
  assert.strictEqual(K.wikiPageIsCompany(P.Toyota_Motor_Company, { name: 'Toyota Motor Corp', country: 'United States' }).ok, false, 'another country');
  assert.strictEqual(K.wikiPageIsCompany(P['720th_Special_Tactics_Group'], { name: 'TOYOTA MOTOR CORP' }).why, "it describes 'Military unit'");
  assert.strictEqual(K.wikiPageIsCompany(P.Rocco_Siffredi, { name: 'Rocco Siffredi Holdings' }).ok, false, 'a person, whatever the name');
  assert.strictEqual(K.wikiPageIsCompany({ type: 'disambiguation', title: 'Apollo' }, { name: 'Apollo' }).ok, false);
  // Wikipedia 12-23: 'Exxon Mobil (company)' finds 'Exxon Oil Company', a redirect to this page
  const xom = { type: 'standard', title: 'ExxonMobil', description: 'American multinational oil and gas company',
    extract: 'ExxonMobil Holdings Corporation is an American multinational oil and gas corporation headquartered in Spring, Texas, a suburb of Houston. Founded as the largest direct successor of John D. Rockefeller\'s Standard Oil, the company was formed in 1999.' };
  assert.deepStrictEqual(K.wikiPageIsCompany(xom, { name: 'Exxon Mobil Corporation', country: 'United States' }), { ok: true, why: 'same name' }, "'Exxon Mobil' = 'ExxonMobil'");
  assert.strictEqual(K._firstSentence(xom.extract), 'ExxonMobil Holdings Corporation is an American multinational oil and gas corporation headquartered in Spring, Texas, a suburb of Houston.');
  assert.strictEqual(K.wikiPageIsCompany({ type: 'standard', title: 'Exxon Mobil Corp. v. Allapattah Services, Inc.', description: '2005 United States Supreme Court case',
    extract: 'Exxon Mobil Corp. v. Allapattah Services, Inc., 545 U.S. 546 (2005), was a United States Supreme Court case.' }, { name: 'Exxon Mobil Corporation' }).ok, false, 'a court case');
  assert.strictEqual(K.wikiPageIsCompany({ type: 'standard', title: 'Exxon Mobil Corp. v. Allapattah Services, Inc.', description: '',
    extract: 'Exxon Mobil Corp. v. Allapattah Services, Inc., 545 U.S. 546 (2005), was a case.' }, { name: 'Exxon Mobil Corporation' }).ok, false, 'a page named after it, by its name alone');
  assert.strictEqual(K.wikiPageIsCompany({ type: 'standard', title: 'Toyota Motor North America', description: 'American subsidiary of Toyota',
    extract: 'Toyota Motor North America, Inc. is the North American subsidiary of Toyota.' }, { name: 'TOYOTA MOTOR CORP', country: 'Japan' }).ok, false, 'a subsidiary');
  assert.deepStrictEqual(K.wikiPageIsCompany({ type: 'standard', title: 'Birkenstock', description: 'German shoe manufacturer',
    extract: 'Birkenstock is a German shoe manufacturer.' }, { name: 'Birkenstock Holding plc', country: 'United Kingdom' }), { ok: true, why: 'same name' }, 'a holding: z261\'s offshore rule');
  assert.strictEqual(K.wikiPageIsCompany(P.Toyota_Motor_Company, null).ok, false, 'no name to check against: not used');
  // what an instrument says instead
  assert.strictEqual(K.instrumentDescription('SI=F', 'Silver Mar 27'), 'Silver futures - an exchange-traded futures contract (the front month), not a company.');
  assert.strictEqual(K.instrumentDescription('ES=F'), 'S&P 500 Future - an exchange-traded futures contract (the front month), not a company.');
  assert.strictEqual(K.instrumentDescription('BTC-USD', 'Bitcoin USD'), 'Bitcoin - a cryptocurrency priced in US dollars, not a company.');
  assert.strictEqual(K.instrumentDescription('EURUSD=X', 'EUR/USD'), 'EUR/USD - a currency exchange rate, not a company.');
  assert.strictEqual(K.instrumentDescription('^N225', 'Nikkei 225'), 'Nikkei 225 - a market index, not a company.');
  assert.strictEqual(K._instrumentKind('^N225'), 'index', 'an index (classifyAsset files it under FX for the global-markets tab)');
  assert.strictEqual(K._instrumentKind('DX-Y.NYB'), 'index');
  for (const t of ['7203.T', 'AAPL', 'BRK-B', 'MOEX.ME', 'SPAX.PVT']) assert.strictEqual(K.instrumentDescription(t), null, t);
  // first sentences: not cut at 'Inc.', 'U.S.' or an initial
  assert.strictEqual(K._firstSentence('Apple Inc. is an American multinational technology company headquartered in Cupertino, California. It designs phones.'),
    'Apple Inc. is an American multinational technology company headquartered in Cupertino, California.');
  assert.strictEqual(K._firstSentence('U.S. Bancorp is an American bank holding company. It is based in Minneapolis.'), 'U.S. Bancorp is an American bank holding company.');
  assert.strictEqual(K._firstSentence('Colette M. Kress is the CFO. She joined in 2013.'), 'Colette M. Kress is the CFO.');
  // text already on a device or in a book row: not shown where it is plainly another thing
  assert.ok(K.descriptionJunk('SI=F', P.Rocco_Siffredi.extract, 'Silver Mar 27'));
  assert.ok(!K.descriptionJunk('SI=F', K.instrumentDescription('SI=F'), 'Silver'));
  assert.ok(K.descriptionJunk('7203.T', P['720th_Special_Tactics_Group'].extract, 'TOYOTA MOTOR CORP'));
  assert.ok(!K.descriptionJunk('7203.T', toy, 'TOYOTA MOTOR CORP'));
  assert.ok(!K.descriptionJunk('SPY', 'The investment seeks to provide investment results that correspond to the S&P 500 index.', 'SPDR S&P 500 ETF Trust'), 'a fund\'s text');
  assert.ok(!K.descriptionJunk('BTC-USD', 'Bitcoin (BTC) is a cryptocurrency launched in 2010.', 'Bitcoin USD'));
});

test('Z278 SR-81 - enrichTicker: an instrument gets its line; a cached description that is another thing is dropped and looked up again', async () => {
  const K = wikiZ278Kit();
  const a = src('app.js');
  const store = {};
  const localStorage = { getItem: k => (k in store ? store[k] : null), setItem: (k, v) => { store[k] = String(v); }, removeItem: k => { delete store[k]; } };
  store['valuatio.desc.cache.v1'] = JSON.stringify({
    'SI=F': { sector: 'Commodities', description: WIKI_Z278.page.Rocco_Siffredi.extract, name: 'Silver Mar 27' },
    '7203.T': { sector: 'Consumer Cyclical', description: 'The 720th Special Tactics Group is one of the special operations ground components of the 24th Special Operations Wing, assigned to Air Force Special Operations Command (AFSOC) of the United States Air Force.', name: 'TOYOTA MOTOR CORP' },
    AAPL: { sector: 'Technology', description: 'Apple Inc.', name: 'Apple Inc.' },
    MSFT: { sector: 'Technology', description: 'Microsoft Corporation develops and supports software, services, devices and solutions worldwide.', name: 'Microsoft Corporation' },
  });
  const { enrichTicker } = load(['enrichTicker', '_sicLike', '_sicTitle'], { pre: `
    const DESC_CACHE_KEY = 'valuatio.desc.cache.v1';
    const HARDCODED_SECTORS = {};
    const fetchPolygonOverview = async () => null, fetchFinnhubProfile = async () => null, fetchFcsProfile = async () => null;
    const getApiKey = () => null, fetchAlphaVantageOverview = async () => ({});
    const fetch10kAbout = async () => null;                       // z288: no 10-K Item 1 on file for these
    const getStockbookRow = t => t === '7203.T' ? { ticker: t, name: 'TOYOTA MOTOR CORP', country: 'Japan' } : null;`,
    globals: { localStorage, _instrumentKind: K._instrumentKind, instrumentDescription: K.instrumentDescription, _firstSentence: K._firstSentence,
      _descNamesCompany: K._descNamesCompany, fetchWikipediaSummary: K.fetchWikipediaSummary } });
  const si = await enrichTicker('SI=F', 'Silver Mar 27');
  assert.strictEqual(si.description, 'Silver futures - an exchange-traded futures contract (the front month), not a company.');
  assert.strictEqual(si.sector, 'Commodities', 'the rest of the entry kept');
  assert.strictEqual(K.asked.length, 0, 'no lookup for an instrument');
  const toy = await enrichTicker('7203.T', 'TOYOTA MOTOR CORP');
  assert.ok(toy.description.startsWith('Toyota Motor Corporation , commonly known as simply Toyota, is a Japanese'), toy.description);
  assert.ok(toy.descV >= 278);                                   // z288: 288
  assert.ok(K.asked.some(u => u.includes('search=TOYOTA%20MOTOR%20(company)')) || K.asked.some(u => u.includes('TOYOTA%20MOTOR%20%28company%29')), K.asked);
  const n = K.asked.length;
  assert.strictEqual((await enrichTicker('MSFT', 'Microsoft Corporation')).description.slice(0, 21), 'Microsoft Corporation', 'a description naming the company stays');
  assert.strictEqual(K.asked.length, n, 'and is not looked up again');
  const ap = await enrichTicker('AAPL', 'Apple Inc.');
  assert.notStrictEqual(ap.description, 'Apple Inc.', "a sentence cut at 'Inc.' is looked up again");
  const saved = JSON.parse(store['valuatio.desc.cache.v1']);
  assert.ok(saved['SI=F'].descV >= 278 && saved['7203.T'].descV >= 278 && saved.MSFT.descV >= 278);   // z288: 288
  // the display paths read the same guard
  assert.ok(/!descriptionJunk\(s\.ticker, enriched\.description, s\.name\)/.test(a) && /const _okDesc = d => \(d && !descriptionJunk\(/.test(a));
  assert.ok(/\['fx', 'index', 'future'\]\.includes\(_instrumentKind\(s\.ticker\)\)/.test(a), 'the box: ^N225 is an index');
  assert.ok(a.includes("const d = (r.description && !descriptionJunk(r.ticker, r.description, r.name)) ? r.description : '';"), 'the Stock Book column too');
  assert.ok(!/\.match\(\/\^\[\^\.\]\+\\\.\/\)/.test(a.slice(a.indexOf('async function enrichTicker('), a.indexOf('// Legacy single-string description fetch'))), "no first sentence cut at the first '.'");
  const bv278 = (a.match(/var APP_JS_BUILD = '(20260615z\d+)';/) || [])[1];   // z282: z278 or later
  assert.ok(bv278 && bv278 >= '20260615z278' && src('index.html').includes(`app.js?v=${bv278}`) && src('index.html').includes(`var want = '${bv278}'`), bv278);
});

// ------------------------------------------------------------------------------------------------ z282 ---
test('Z282 SR-83 - the Bets sector chart: each position by the bot\'s own sector, not 100 % Other before the Stock Book loads', () => {
  const { _botSectorBreakdown } = load(['_botSectorBreakdown']);
  const open = [
    { ticker: 'LLY', shares: 10, live: 1000 }, { ticker: 'REGN', shares: 5, live: 600 }, { ticker: 'VRTX', shares: 4, live: 500 },
    { ticker: 'PG', shares: 20, live: 150 }, { ticker: 'NUE', shares: -10, live: 140 },
    { ticker: 'XYZQ', shares: 1, live: 100 }, { ticker: 'ABCQ', shares: 1, live: 50 }, { ticker: 'OPTX', shares: 1, live: null, costBasis: 70 },
  ];
  const bets = [
    { ticker: 'LLY', sector: 'Healthcare', status: 'open', entryDate: '2026-12-01' },
    { ticker: 'LLY', sector: 'Technology', status: 'closed', entryDate: '2026-12-10' },     // a closed bet never outranks an open one
    { ticker: 'REGN', sector: 'Healthcare', status: 'open', entryDate: '2026-11-20' },
    { ticker: 'VRTX', sector: 'Healthcare', status: 'open', entryDate: '2026-11-21' },
    { ticker: 'PG', sector: 'Consumer Defensive', status: 'open', entryDate: '2026-11-02' },
    { ticker: 'NUE', sector: 'Basic Materials', status: 'open', entryDate: '2026-12-03' },
    { ticker: 'XYZQ', sector: 'Unknown', status: 'open', entryDate: '2026-12-04' },
    { ticker: 'ABCQ', sector: 'Unknown', status: 'open', entryDate: '2026-12-04' },
    { ticker: 'OPTX', status: 'open', entryDate: '2026-12-05' },
  ];
  const gross = 10000 + 3000 + 2000 + 3000 + 1400 + 100 + 50 + 70;
  // the Stock Book not loaded yet: the bot's sectors carry the chart (before z282 every row here was 'Other')
  let r = _botSectorBreakdown(open, bets, () => null, gross);
  const by = Object.fromEntries(r.map(x => [x.sector, x]));
  assert.strictEqual(by.Healthcare.mv, 15000);
  near(by.Healthcare.pct, 15000 / gross * 100, 1e-9);
  assert.strictEqual(r[0].sector, 'Healthcare');
  assert.strictEqual(by['Basic Materials'].mv, 1400, 'a short counts by its size');
  assert.strictEqual(by.Unknown.mv, 150, "the bot's 'Unknown' stays when nothing better is known");
  assert.strictEqual(by.Other.mv, 70, 'no bet sector, no row: Other');
  assert.ok(!by.Technology);
  // once the Stock Book is in, it names what the bot didn't know - and never overrides what it did
  const rows = { XYZQ: { sector: 'Technology' }, LLY: { sector: 'Industrials' } };
  r = _botSectorBreakdown(open, bets, t => rows[t] || null, gross);
  const by2 = Object.fromEntries(r.map(x => [x.sector, x]));
  assert.strictEqual(by2.Technology.mv, 100);
  assert.strictEqual(by2.Unknown.mv, 50);
  assert.strictEqual(by2.Healthcare.mv, 15000);
  const a = src('app.js');
  assert.ok(a.includes("const sectorBreakdown = _botSectorBreakdown(open, bot.bets, t => (typeof getStockbookRow === 'function' ? getStockbookRow(t) : null), grossExp);"));
});

function z282Chains() {
  const a = src('app.js');
  const i = a.indexOf('\nconst SUPPLY_CHAINS = ['), j = a.indexOf('\n];\n', i);
  return new Function('return ' + a.slice(i + '\nconst SUPPLY_CHAINS = '.length, j + 2))();
}

test('Z282 SR-84 - SPLC: the curated chains the ticker is in, then same-sector peers once the Stock Book is loaded', async () => {
  const SUPPLY_CHAINS = z282Chains();
  assert.ok(SUPPLY_CHAINS.length >= 20, 'the app\'s chain table');
  const H = load(['_normalizeTickerForChainLookup', '_chainEntryMatchesTicker', 'findChainsForTicker'], { globals: { SUPPLY_CHAINS } });
  const costChains = H.findChainsForTicker('COST');
  assert.ok(costChains.length >= 1, 'COST is in the curated chains');
  let body = '', loads = 0;
  const state = { stockbook: { rows: [] } };
  const g = {
    state, SUPPLY_CHAINS, findChainsForTicker: H.findChainsForTicker,
    SC_CONFIDENCE: { disclosed: { label: 'disclosed', color: '#7faaca' }, inferred: { label: 'inferred', color: 'x' } },
    openFnOverlay: () => {}, setFnOverlayBody: h => { body = h; },
    escapeHtml: x => String(x).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;'),
    formatHumanNumber: n => String(n), renderChainCard: c => `<chaincard ${c.id}>`,
    loadStockBook: async () => { loads++; state.stockbook.rows = [
      { ticker: 'COST', sector: 'Consumer Defensive', name: 'Costco' }, { ticker: 'WMT', sector: 'Consumer Defensive', name: 'Walmart' },
      { ticker: 'TGT', sector: 'Consumer Defensive', name: 'Target' }, { ticker: 'NVDA', sector: 'Technology', name: 'NVIDIA' }]; },
  };
  g.getStockbookRow = t => state.stockbook.rows.find(r => r.ticker === t) || null;
  const { fnSPLC } = load(['fnSPLC'], { globals: g });
  await fnSPLC('COST');
  assert.strictEqual(loads, 1, 'the Stock Book is loaded first when it is empty');
  assert.ok(body.includes(`is in <strong>${costChains.length}</strong> curated supply chain`), body.slice(0, 400));
  for (const m of costChains) assert.ok(body.includes(`<chaincard ${m.chain.id}>`) && body.includes(m.chain.name.replace(/&/g, '&amp;')), m.chain.id);
  assert.ok(/downstream: Costco/.test(body), 'its role in the chain');
  assert.ok(body.includes('Same-sector peers · Consumer Defensive') && body.includes('WMT') && body.includes('TGT') && !body.includes('NVDA'));
  await fnSPLC('NVDA');
  assert.strictEqual(loads, 1, 'not loaded again');
  await fnSPLC('ZZZZ');
  assert.ok(body.includes("ZZZZ isn't in any of the " + SUPPLY_CHAINS.length + ' curated supply chains yet.') && body.includes('ZZZZ has no Stock Book row'));
  const a = src('app.js');
  const bld = (a.match(/var APP_JS_BUILD = '20260615(z\d+)';/) || [])[1] || '';                 // z282 or later (z287 bumped it)
  assert.ok(bld >= 'z282' && src('index.html').includes(`app.js?v=20260615${bld}`) && src('index.html').includes(`var want = '20260615${bld}'`));
});

test('z285 the management card names the proxy it read; board reasons show with the rest', () => {
  const vm = require('vm');
  const sb = { console, window: {}, Date, JSON, Math, String, Number, Array, Object, Promise, isFinite };
  sb.window = sb;
  vm.createContext(sb);
  vm.runInContext(src('secfilings.js'), sb);
  const S = sb.window.SecFilings;
  assert.ok(S.VER >= 'z285');
  const m = { score: 56, label: 'watch', points: -4, base: 60,
    reasons: [{ pts: -2, kind: 'board', text: '4 of 7 directors independent - under two thirds (proxy 2026-04-20): \u201cOur board is comprised of seven directors of which four are independent.\u201d', date: '2026-04-20', url: 'https://www.sec.gov/Archives/edgar/data/1873835/000149315226000005/formdef14a.htm' },
              { pts: -2, kind: 'board', text: 'the CEO is also Chair, and no lead independent director (the proxy says so) (proxy 2026-04-20): <x>', date: '2026-04-20', url: null }],
    window: { k502: true, events: 2, form4: 3, form144: 0, plans: 0, proxy: { filed: '2026-04-20', acc: '0001493152-26-000005', read: true }, from: '2024-12-18', to: '2026-12-18' } };
  const h = S.mgmtHtml('IMMX', m);
  assert.ok(h.includes('proxy (DEF 14A) 2026-04-20 ✓') && h.includes('4 of 7 directors independent - under two thirds') && h.includes('&lt;x&gt;'), h);
  assert.ok(h.includes('href="https://www.sec.gov/Archives/edgar/data/1873835/000149315226000005/formdef14a.htm"') && h.includes('the board (the proxy'));
  m.window.proxy = { filed: '2026-04-20', read: false, err: 'OSError' };
  assert.ok(S.mgmtHtml('IMMX', m).includes('proxy (DEF 14A) 2026-04-20 unreadable'));
  delete m.window.proxy;
  assert.ok(S.mgmtHtml('IMMX', m).includes('no proxy (DEF 14A) read yet'));
  assert.ok(/secfilings\.js\?v=20260615z(2(8[5-9]|9\d)|[34]\d\d)/.test(src('index.html')));   // z285 or later
});

test('z286 the management score from Supabase first, the GitHub shard as the fallback', async () => {
  const vm = require('vm');
  const now = Date.parse('2026-12-24T12:00:00Z');
  const row = (tk, asOf, score = 56) => ({ ticker: tk, score, label: 'watch', points: score - 60, evidence: 9, why_not: null, version: 3, as_of: asOf,
    reasons: [{ pts: -2, kind: 'board', text: '4 of 7 directors independent - under two thirds (proxy 2026-04-20): x', date: '2026-04-20', url: null }],
    window: { k502: true, events: 1, form4: 2, form144: 0, plans: 0, proxy: { filed: '2026-04-20', acc: 'a', read: true }, from: '2024-12-24', to: '2026-12-24' } });
  const shard = { asOf: '2026-12-20T23:31:59Z', version: 3, scores: { IMMX: { score: 60, label: 'steady', points: 0, reasons: [], window: {} }, OLD: { score: 61, label: 'steady', points: 1, reasons: [], window: {} } } };
  const rows = { IMMX: row('IMMX', '2026-12-24T11:31:59Z'), OLD: row('OLD', '2026-12-15T23:31:59Z', 50) };
  const asked = [];
  let sbDown = false;
  const fetch = async (u, o) => {
    asked.push(u);
    if (u.startsWith('https://sb.example/rest/v1/management_scores')) {
      if (sbDown) throw new Error('offline');
      assert.ok(o.headers.apikey === 'anon-key' && /select=ticker,score/.test(u));
      const tk = decodeURIComponent(u.match(/ticker=eq\.([^&]+)/)[1]);
      return { ok: true, json: async () => (rows[tk] ? [rows[tk]] : []) };
    }
    if (u.includes('/TRAPP2-ANALYTICS/main/data/sec/management/')) return { ok: true, json: async () => shard };
    return { ok: false, json: async () => null };
  };
  const RealDate = Date;
  class FixedDate extends RealDate { constructor(...a) { super(...(a.length ? a : [now])); } static now() { return now; } }
  const sb = { console, window: {}, fetch, Date: FixedDate, JSON, Math, String, Number, Array, Object, Promise, isFinite, setTimeout, clearTimeout, AbortController,
    getAnalyticsSupabaseUrl: () => 'https://sb.example/', getAnalyticsSupabaseAnon: () => 'anon-key' };
  sb.window = sb;
  vm.createContext(sb);
  vm.runInContext(src('secfilings.js'), sb);
  const S = sb.window.SecFilings;
  assert.ok(+S.VER.slice(1) >= 286, S.VER);                                       // z289 bumped it
  const m = await S.mgmtOf('immx');
  assert.ok(m.src === 'Supabase' && m.score === 56 && m.window.proxy.read && !asked.some(u => u.includes('raw.githubusercontent')), JSON.stringify(m));
  const h = S.mgmtHtml('IMMX', m);
  assert.ok(h.includes('scored 2026-12-24 (Supabase)') && h.includes('proxy (DEF 14A) 2026-04-20 ✓') && h.includes('4 of 7 directors independent'), h);
  // a row older than 4 days: the shard is read; the row still wins when the shard is older still
  const o = await S.mgmtOf('OLD');
  assert.ok(o.src === 'GitHub' && o.score === 61 && asked.some(u => u.includes('/management/o.json')), JSON.stringify(o));
  rows.ZZZ = row('ZZZ', '2026-12-10T23:31:59Z', 40);
  const z = await S.mgmtOf('ZZZ');
  assert.ok(z.src === 'Supabase' && z.score === 40, 'no shard entry: the old row is all there is');
  // no row, or Supabase down: the shard
  sbDown = true;
  const f = await S.mgmtOf('IMMX');
  assert.ok(f.src === 'Supabase', 'cached for 30 minutes');
  sb.window.SecFilings = null;
  vm.runInContext(src('secfilings.js'), sb);
  const d = await sb.window.SecFilings.mgmtOf('IMMX');
  assert.ok(d.src === 'GitHub' && d.score === 60 && sb.window.SecFilings.mgmtHtml('IMMX', d).includes('scored 2026-12-20 (GitHub)'), JSON.stringify(d));
  // no Supabase project in the app: the shard, nothing asked of Supabase
  const sb2 = Object.assign({}, sb, { window: {}, getAnalyticsSupabaseUrl: () => '', getAnalyticsSupabaseAnon: () => '' });
  sb2.window = sb2;
  vm.createContext(sb2);
  const before = asked.length;
  vm.runInContext(src('secfilings.js'), sb2);
  const n = await sb2.window.SecFilings.mgmtOf('IMMX');
  assert.ok(n.src === 'GitHub' && !asked.slice(before).some(u => u.startsWith('https://sb.example')), 'no project: GitHub only');
  assert.ok(+((src('index.html').match(/secfilings\.js\?v=20260615z(\d+)/) || [])[1] || 0) >= 286);   // z289 bumped it
});

test('z287 ETF look-through: the holdings viewer reads the SEC N-PORT first; the company card lists the books\' funds', async () => {
  const vm = require('vm');
  const fund = { ticker: 'BRZU', name: 'Direxion Daily MSCI Brazil Bull 2X Shares', cik: 1424958, acc: '0001424958-24-000077', filed: '2024-09-27',
    period: '2024-07-31', url: 'https://www.sec.gov/Archives/edgar/data/1424958/000142495824000077/primary_doc.xml',
    index: 'https://www.sec.gov/Archives/edgar/data/1424958/000142495824000077/0001424958-24-000077-index.htm', netAssets: 105318836,
    n: 8, nMapped: 1, mappedPct: 47.49, mix: [['STIV', 'cash / short-term vehicle', 67.9, 3]],
    deriv: { n: 4, notional: 159455812, pctOfNet: 151.4, refs: [['EWZ', 'EWZ', 'swapDeriv', 151.4, 0, 4]] },
    rows: [['EWZ', 'ISHARES MSCI SPAIN CAPPED ET', '464286400', 47.4903, 50016242, 1801089, 'NS', 'EC', 'US', null, 'RF'],
           ['', 'GOLDMAN FINANCIAL', 'S9999349', 39.0429, 41119565, 41119564.89, 'PA', 'STIV', 'US', null, 'RF'],
           ['', 'ISHARES MSCI BRAZIL CAPPED ETF SWAP', 'EWZJP', -13.9408, -14682325, 1, 'NC', 'DE', 'US', 136431927, 'OTHER'],
           ['', 'US Treasury Bill 0% 2024-09-12', '912797GN1', 2.5, 2630000, 2650000, 'PA', 'DBT', 'US', null, 'UST'],
           ['', 'Petrobras <b>', 'BRPETRACNPR6', 1.2, 1263000, 200000, 'NS', 'EC', 'BR', null, 'CORP']], rest: { n: 3, pct: 0.4 } };
  const held = { asOf: 'x', by: { NVDA: { funds: [['QQQ', 9.1, 30e9, 160000000, '2026-09-30'], ['VTI', 6.3554, 146e9, 729853903, '2026-06-30']],
    sharesHeld: 889853903, pctOfCompany: 3.662, swaps: [['NVDL', 200, 0, 'swapDeriv']] } } };
  const index = { none: { GLD: 'no N-PORT under its CIK - not a registered fund (a commodity pool, grantor trust or ETN files 10-K / 10-Q)' } };
  const asked = [];
  const fetch = async u => {
    asked.push(u);
    if (u.includes('/data/funds/BRZU.json')) return { ok: true, json: async () => fund };
    if (u.includes('/data/funds/held/n.json')) return { ok: true, json: async () => held };
    if (u.includes('/data/funds/index.json')) return { ok: true, json: async () => index };
    return { ok: false, json: async () => null };
  };
  const sb = { console, window: {}, fetch, Date, JSON, Math, String, Number, Array, Object, Promise, isFinite, Set, encodeURIComponent };
  sb.window = sb;
  vm.createContext(sb);
  vm.runInContext(src('funds.js'), sb);
  const F = sb.window.FundsLook;
  assert.strictEqual(F.VER, 'z287');
  const h = await F.holdings('brzu');
  assert.ok(h && h.rows.length === 5 && h.meta.acc === '0001424958-24-000077');
  const [ewz, mmf, swap, bill, petr] = h.rows;
  assert.deepStrictEqual([ewz.asset, ewz.weight, ewz.sharesNumber, ewz.assetClass], ['EWZ', 47.4903, 1801089, 'Fund']);
  assert.deepStrictEqual([mmf.asset, mmf.assetClass, mmf.sharesNumber], ['', 'Cash', null]);
  assert.ok(swap.assetClass === 'Derivative' && swap.subsector === 'notional $136.4M (129.5% of net assets)', swap.subsector);
  assert.ok(bill.assetClass === 'Government Bond' && petr.assetClass === 'Equity' && petr.subsector === 'BR');
  const s = F.sourceHtml(h.meta);
  assert.ok(s.includes('SEC Form N-PORT · as of 2024-07-31 · filed 2024-09-27') && s.includes('href="https://www.sec.gov/Archives/edgar/data/1424958/000142495824000077/0001424958-24-000077-index.htm"'), s);
  assert.ok(s.includes('8 holdings, 1 in the books (47.5% of net assets)') && s.includes('3 small holdings not listed'), s);
  assert.ok(s.includes('Derivatives: 4 · notional $159.5M = 151.4% of net assets (EWZ long 151.4%)'), s);
  assert.strictEqual(await F.holdings('SPY'), null);
  assert.ok((await F.whyNot('gld')).startsWith('no N-PORT under its CIK'));
  const e = await F.heldBy('nvda');
  const hh = F.heldHtml('NVDA', e);
  assert.ok(hh.includes("Held by the books' funds (SEC N-PORT):") && hh.indexOf('QQQ 9.10%') < hh.indexOf('VTI 6.36%'), hh);
  assert.ok(hh.includes('Together they hold 3.66% of its shares (889,853,903 shares)') && hh.includes('Through swaps: NVDL long 200% of its net assets'), hh);
  assert.ok(hh.includes('as filed for 2026-06-30 to 2026-09-30'), hh);
  assert.strictEqual(F.heldHtml('X', null), '');
  // the company card puts it in; the viewer takes N-PORT first (no FMP key asked, no 'add an API key')
  const sb2 = { console, document: { addEventListener() {}, getElementById: () => null, querySelector: () => null, querySelectorAll: () => [] },
    fetch, Date, JSON, Math, String, Number, Array, Object, Promise, isFinite, Set, Map, setTimeout: () => 0, clearTimeout() {},
    setInterval: () => 0, clearInterval() {}, addEventListener() {}, FundsLook: F };
  sb2.window = sb2;
  vm.createContext(sb2);
  vm.runInContext(src('businessweb.js'), sb2);
  const card = sb2.window.BusinessWeb.companyCardHtml('NVDA', { idx: { SPY: 5.41 } }, { edges: [] }, { chains: [] }, null, null, false, e);
  assert.ok(card.includes('Index weight: SPY 5.41%') && card.includes('data-funds-held="NVDA"'), card.slice(0, 400));
  const a = src('app.js');
  const viewer = a.slice(a.indexOf('async function showEtfHoldings('), a.indexOf('\n}\n', a.indexOf('async function showEtfHoldings(')));
  assert.ok(viewer.indexOf('window.FundsLook.holdings(ticker)') > 0 && viewer.indexOf('window.FundsLook.holdings(ticker)') < viewer.indexOf('fetchTrapp2EtfHoldings(ticker)'));
  assert.ok(!viewer.includes('Add an <strong') && viewer.includes('SEC Form N-PORT: ${escapeHtml(whyNot)}'));
  assert.ok(src('index.html').includes('funds.js?v=20260615z287') && +((src('index.html').match(/businessweb\.js\?v=20260615z(\d+)/) || [])[1] || 0) >= 287);   // z288 bumped businessweb.js
});

test('z288 the company card lists the customers its 10-K names; the description box takes the 10-K\'s Item 1 first', async () => {
  const vm = require('vm');
  const sb = { console, document: { addEventListener() {}, getElementById: () => null, querySelector: () => null, querySelectorAll: () => [] },
    fetch: async () => ({ ok: false, json: async () => null }), Date, JSON, Math, String, Number, Array, Object, Promise, isFinite, Set, Map,
    setTimeout: () => 0, clearTimeout() {}, setInterval: () => 0, clearInterval() {}, addEventListener() {} };
  sb.window = sb;
  vm.createContext(sb);
  vm.runInContext(src('businessweb.js'), sb);
  const BW = sb.window.BusinessWeb;
  const url = 'https://www.sec.gov/Archives/edgar/data/21076/000002107626000020/clx-20260630.htm';
  const n = { k10: { acc: '0000021076-26-000020', filed: '2026-08-10', period: '2026-06-30', url },
    profile10k: 'The Clorox Company is a leading multinational manufacturer and marketer of consumer and professional products <b>.',
    customers: [{ name: 'Walmart Stores, Inc', t: 'WMT', pct: 27, of: 'sales', kind: 'revenue' },
                { name: 'McKesson Corporation', t: 'MCK', all: true, of: 'sales', kind: 'revenue', with: ['Cardinal Health, Inc'] },
                { name: 'Skyrizi', together: 10, of: 'revenues', kind: 'revenue' }],
    suppliers: [{ name: 'Taiwan Semiconductor Manufacturing Company Limited', t: 'TSM', pct: 80, of: 'purchases', kind: 'supplier' }],
    customerGroups: [{ pct: 46, of: 'sales', kind: 'revenue', who: 'the Company’s five largest customers' }] };
  const money = { names: { WMT: 'Walmart Inc.', CLX: 'The Clorox Company', NVDA: 'NVIDIA Corporation' }, edges: [
    { id: 'K10-CLX-WMT', type: 'supplies', from: 'CLX', to: 'WMT', confidence: 'filing', pctOfRevenue: 27, amountUSD: 1917000000,
      amountNote: '≈ share of revenue × the supplier\'s current annual revenue', events: [{ date: '2026-08-10' }],
      label: 'The Clorox Company sells to Walmart Inc.: 27 % of The Clorox Company\'s net sales (10-K)' }] };
  const h = BW.customersHtml('CLX', n, money);
  assert.ok(h.includes(`What it says it is - its <a href="${url}"`) && h.includes('Item 1 (2026-06-30)') && h.includes('products &lt;b&gt;.'), h.slice(0, 500));
  assert.ok(h.includes('Customers it names - its <a') && h.includes('filed 2026-08-10'));
  assert.ok(h.includes('Walmart Stores, Inc <span style="color:var(--amber)">WMT</span>') && h.includes('<td>27%</td>') && h.includes('of sales'));      // z358: 'net sales' is read as such since z354
  assert.ok(h.includes('<td>substantially all</td>') && h.includes('with Cardinal Health, Inc') && h.includes('<td>10% together</td>'));
  assert.ok(h.includes('>supplier</td>') && h.includes('<td>80%</td>') && h.includes('of purchases (its purchases)'));
  assert.ok(h.includes('the Company’s five largest customers') && h.includes('<td>46%</td>'));
  const w = BW.customersHtml('WMT', { customerOf: [{ t: 'CLX', pct: 27, of: 'sales', filed: '2026-08-10' }],
                                      supplierOf: [{ t: 'NVDA', pct: 80, of: 'purchases', filed: '2026-02-25' }] }, money);
  assert.ok(w.includes("Other companies' 10-Ks name it: a customer of The Clorox Company <span style=\"color:var(--amber)\">CLX</span> (27% of its sales, 10-K 2026)"), w);
  assert.ok(w.includes('a supplier to NVIDIA Corporation <span style="color:var(--amber)">NVDA</span> (80% of its purchases, 10-K 2026)'), w);
  assert.strictEqual(BW.customersHtml('X', {}, money), '');
  assert.strictEqual(BW.customersHtml('X', null, money), '');
  const amt = BW.edgeAmount(money.edges[0]);
  assert.ok(amt.startsWith('≈$') && amt.includes("27% of the seller's revenue"), amt);
  assert.ok(BW.edgeAmount({ pctOf: [80, 'purchases'] }) === '80% of purchases' && BW.edgeAmount({ amountUSD: 2e9 }).startsWith('$'));
  const card = BW.companyCardHtml('CLX', n, money, { chains: [] }, null, null, false, null);
  assert.ok(card.includes('data-k10-customers="CLX"') && card.includes('data-k10-profile="CLX"') && card.includes('27% of the seller&#39;s revenue'), card.slice(0, 300));
  // app.js: the 10-K's Item 1 comes first in the description chain; Polygon no longer overwrites it
  const a = src('app.js').replace(/\r\n/g, '\n');
  const en = a.slice(a.indexOf('async function enrichTicker('), a.indexOf('\n}\n', a.indexOf('async function enrichTicker(')));
  assert.ok(en.indexOf('await fetch10kAbout(ticker)') > 0 && en.indexOf('await fetch10kAbout(ticker)') < en.indexOf('fetchPolygonOverview(ticker)'));
  assert.ok(en.includes('if (po.description && !result.description)') && en.includes('descV: 288') && en.includes('(cached.descV || 0) < 288'));
  assert.ok(a.includes("if (dEl && enriched.descSrc) dEl.title = 'From ' + enriched.descSrc;"));
  const fsrc = a.slice(a.indexOf('const _ABOUT10K = {};'), a.indexOf("if (typeof window !== 'undefined') window.fetch10kAbout"));
  const asked = [];
  const sb3 = { GH_RAW: 'https://raw.githubusercontent.com/TheMostLocal', Date, Math, String, Promise, JSON,
    _instrumentKind: t => (/[=^]/.test(t) ? 'future' : null),
    fetch: async u => { asked.push(u); return u.includes('/TRAPP2-ANALYTICS/main/data/web/about/c.json')
      ? { ok: true, json: async () => ({ about: { CLX: { p: n.profile10k, f: '2026-08-10', u: url }, CL: { p: 'too short' } } }) }
      : { ok: false, json: async () => null }; } };
  vm.createContext(sb3);
  vm.runInContext(fsrc + '\nthis.fetch10kAbout = fetch10kAbout;', sb3);
  const k = await sb3.fetch10kAbout('clx');
  assert.deepStrictEqual([k.text, k.src, k.url], [n.profile10k, 'its 10-K, Item 1 (filed 2026-08-10)', url]);
  assert.strictEqual(await sb3.fetch10kAbout('SI=F'), null);                  // an instrument: never
  assert.strictEqual(await sb3.fetch10kAbout('CL'), null);                    // shorter than a sentence: not used
  assert.strictEqual(await sb3.fetch10kAbout('ZZZ'), null);                   // a shard that isn't there
  assert.strictEqual(asked.filter(u => u.includes('/about/c.json')).length, 1); // one fetch per shard, then the cache
  // enrichTicker: a new ticker takes the 10-K first (Polygon's text doesn't overwrite it); a cached pre-z288 entry takes it too
  const K = wikiZ278Kit();
  const store = { 'valuatio.desc.cache.v1': JSON.stringify({ CLX: { sector: 'Consumer Defensive', description: 'Clorox makes bleach.', name: 'Clorox', descV: 278 },
                                                              KO: { sector: 'Consumer Defensive', description: 'The Coca-Cola Company is a beverage company.', name: 'Coca-Cola', descV: 278 } }) };
  const localStorage = { getItem: x => (x in store ? store[x] : null), setItem: (x, v) => { store[x] = String(v); }, removeItem: x => { delete store[x]; } };
  const PROF = { CLX: n.profile10k, PG: 'The Procter & Gamble Company is focused on providing branded consumer packaged goods of superior quality and value.' };
  const { enrichTicker } = load(['enrichTicker', '_sicLike', '_sicTitle'], { pre: `
    const DESC_CACHE_KEY = 'valuatio.desc.cache.v1';
    const HARDCODED_SECTORS = {};
    const fetchPolygonOverview = async t => ({ sector: 'Consumer Defensive', description: 'Polygon text about ' + t + '.', name: t + ' Co' });
    const fetchFinnhubProfile = async () => null, fetchFcsProfile = async () => null;
    const getApiKey = () => null, fetchAlphaVantageOverview = async () => ({});
    const fetch10kAbout = async t => PROF[t] ? { text: PROF[t], src: 'its 10-K, Item 1 (filed 2026-08-10)', url: 'https://x/' + t } : null;
    const getStockbookRow = () => null;`,
    globals: { localStorage, PROF, _instrumentKind: K._instrumentKind, instrumentDescription: K.instrumentDescription, _firstSentence: K._firstSentence,
      _descNamesCompany: K._descNamesCompany, fetchWikipediaSummary: K.fetchWikipediaSummary } });
  const pg = await enrichTicker('PG', 'Procter & Gamble');
  assert.deepStrictEqual([pg.description, pg.descSrc, pg.descV, pg.sector], [PROF.PG, 'its 10-K, Item 1 (filed 2026-08-10)', 288, 'Consumer Defensive']);
  const clx = await enrichTicker('CLX', 'Clorox');
  assert.deepStrictEqual([clx.description, clx.descUrl, clx.descV, clx.sector], [n.profile10k, 'https://x/CLX', 288, 'Consumer Defensive']);
  const ko = await enrichTicker('KO', 'Coca-Cola');
  assert.deepStrictEqual([ko.description, ko.descV, ko.descSrc], ['The Coca-Cola Company is a beverage company.', 288, undefined]);   // no 10-K on file: kept
  const saved = JSON.parse(store['valuatio.desc.cache.v1']);
  assert.ok(saved.CLX.descV === 288 && saved.CLX.description === n.profile10k && saved.KO.descV === 288 && saved.PG.descSrc);
  const fresh = await enrichTicker('ZZ', 'Zed');
  assert.strictEqual(fresh.description, 'Polygon text about ZZ.');                        // no 10-K: the chain as before
  assert.ok(+((src('index.html').match(/app\.js\?v=20260615z(\d+)/) || [])[1] || 0) >= 288 && /var want = '20260615z(29\d|2[89]\d|[3-9]\d\d)'/.test(src('index.html')) && +((src('index.html').match(/businessweb\.js\?v=20260615z(\d+)/) || [])[1] || 0) >= 288);   // z289 bumped businessweb.js
  assert.ok(+((src('index.html').match(/app\.js\?v=20260615z(\d+)/) || [])[1] || 0) >= 288 && +((src('index.html').match(/var want = '20260615z(\d+)'/) || [])[1] || 0) >= 288 && +((src('index.html').match(/businessweb\.js\?v=20260615z(\d+)/) || [])[1] || 0) >= 288);   // z295 bumped app.js   // z289 bumped businessweb.js
});

test('z289 segments: parts under their parent on the filings card; revenue by place on the company card and in the Companies view', async () => {
  const vm = require('vm');
  const sb = { console, document: { addEventListener() {}, getElementById: () => null, querySelector: () => null, querySelectorAll: () => [] },
    fetch: async () => ({ ok: false, json: async () => null }), Date, JSON, Math, String, Number, Array, Object, Promise, isFinite, Set, Map,
    setTimeout: () => 0, clearTimeout() {}, setInterval: () => 0, clearInterval() {}, addEventListener() {}, localStorage: { getItem: () => null, setItem() {} } };
  sb.window = sb;
  vm.createContext(sb);
  vm.runInContext(src('secfilings.js'), sb);
  const S = sb.window.SecFilings;
  assert.strictEqual(S.VER, 'z289');
  // Apple's FY2026 10-K as the z289 reader gives it (TRAPP2-ANALYTICS tests/fixtures/xbrl): labels as filed, parts under Products
  const R = (label, b, share, extra) => Object.assign({ label, value: b * 1e9, share }, extra || {});
  const d = { cik: 320193, periodic: { form: '10-K', formFiled: '10-K', fy: '2026', fp: 'FY', period: '2026-09-26', filed: '2026-10-31', url: 'https://x', quarter: { revenue: 478.834e9 },
    split: { product: [R('Products', 355.53, 74.25, { parts: 4 }), R('iPhone', 254.1, 53.07, { in: 'Products' }), R('Services', 123.3, 25.75),
                       R('Mac', 37.93, 7.92, { in: 'Products' }), R('Wearables, Home and Accessories', 35.58, 7.43, { in: 'Products' }), R('iPad', 27.93, 5.83, { in: 'Products' })],
             segment: [R('Total sales and revenues from reportable segments', 22.56, 109.08, { parts: 2, total: true }), R('Power & Energy', 8.78, 42.47, { in: 'Total sales and revenues from reportable segments' }),
                       R('Construction Industries', 7.98, 38.6, { in: 'Total sales and revenues from reportable segments' }), R('All Other Segment', 0.07, 0.35)],
             region: [R('Other countries', 228.71, 47.76), R('U.S.', 167.75, 35.03), R('China', 82.38, 17.2)] } } };
  const h = S._periodicHtml(d);
  const prod = h.slice(h.indexOf('data-split="product"'), h.indexOf('</div>', h.indexOf('data-split="product"')));
  assert.ok(prod.indexOf('Products') < prod.indexOf('(iPhone') && prod.indexOf('iPad') < prod.indexOf('Services'), prod);   // the parts inside Products, then Services
  assert.ok(prod.includes('Wearables, Home and Accessories') && !/· iPhone/.test(prod.split('(')[0]), prod);
  const seg = h.slice(h.indexOf('data-split="segment"'), h.indexOf('</div>', h.indexOf('data-split="segment"')));
  assert.ok(/<span style="[^"]*">Total sales and revenues from reportable segments/.test(seg) && seg.includes('(Power &amp; Energy') && seg.includes('All Other Segment'), seg);
  const old = S._periodicHtml({ periodic: { period: '2026-06-30', form: '10-Q', split: { region: [R('US', 10, 50), R('CN', 5, 25)] } } });   // a pre-z289 read: as before
  assert.ok(old.includes('US ') && old.includes('CN '));
  // the Business Web: the company card's line and the Companies view
  vm.runInContext(src('businessweb.js'), sb);
  const BW = sb.window.BusinessWeb;
  const n = { name: 'Apple Inc.', geo: { other: 47.8, us: 35.0, china: 17.2 }, geoOf: ['10-K', '2026-09-26', 'region'] };
  const g = BW.geoHtml(n);
  assert.ok(g.includes('Revenue by place: U.S. <strong>35%</strong> · China <strong>17.2%</strong> · elsewhere <strong>47.8%</strong>') && g.includes('its 10-K, the year to 2026-09-26'), g);
  assert.ok(BW.geoHtml({ geo: { europe: 24.6, china: 18.9, other: 50.1 }, geoOf: ['10-Q', '2026-06-30', 'segment'] }).includes('the quarter to 2026-06-30, from its geographic segments'));
  assert.strictEqual(BW.geoHtml({}), '');
  const card = BW.companyCardHtml('AAPL', n, { edges: [] }, { chains: [] }, null, null, false, null);
  assert.ok(card.includes('data-geo="1"'), card.slice(0, 300));
  const b = src('businessweb.js');
  assert.ok(b.includes("['china', 'Revenue from China (10-Q / 10-K)', r => r.china > 0]") && b.includes("th('companies', 'china', 'China %'") && /colspan="1[6-9]"/.test(b));   // z290 added a column
  assert.ok(+((src('index.html').match(/businessweb\.js\?v=20260615z(\d+)/) || [])[1] || 0) >= 289 && /secfilings\.js\?v=20260615z(289|29\d|[34]\d\d)/.test(src('index.html')));
});

test('z290 the bot records the Business Web on each trade (context only); the Bets strip shows its grades; the books\' ETFs column', async () => {
  const vm = require('vm');
  const store = {};
  const el = { id: 'botmirror-badge', innerHTML: '', remove() {} };
  const body = { insertBefore() {} };
  const sb = { console, Date, JSON, Math, String, Number, Array, Object, Promise, isFinite, Set, Map, Intl,
    localStorage: { getItem: k => (k in store ? store[k] : null), setItem: (k, v) => { store[k] = String(v); }, removeItem: k => { delete store[k]; } },
    document: { getElementById: id => (id === 'bets-body' ? body : id === 'botmirror-badge' ? el : null), createElement: () => el,
                querySelector: () => null, querySelectorAll: () => [], addEventListener() {}, hidden: false },
    setTimeout: () => 0, clearTimeout() {}, setInterval: () => 0, clearInterval() {}, fetch: async () => ({ ok: false, json: async () => null }) };
  sb.window = sb;
  vm.createContext(sb);
  vm.runInContext(src('botmirror.js'), sb);
  const saved = [];
  sb.loadBotState = () => ({ bets: [] });
  sb.saveBotState = b => saved.push(b);
  const J = { generatedAt: '2026-12-24T15:00:00Z', bankroll: 115000, trades: [{ id: 'T1', status: 'closed', webAtEntry: { loops: 2, asOf: '2026-12-24T14:00:00Z' } }],
              webScores: { closedWithContext: 31, conditions: [
                { condition: 'loop', label: 'on a money loop', with: { trades: 24, winRate: 0.583 }, without: { trades: 7, winRate: 0.429 }, enough: false },
                { condition: 'china20', label: 'China 20 % or more of revenue', with: { trades: 22, winRate: 0.5 }, without: { trades: 21, winRate: 0.524 }, enough: true }] } };
  const info = sb.BotMirror.mirrorFrom(J);
  assert.deepStrictEqual(JSON.parse(JSON.stringify(info.web)), { closed: 31, conditions: J.webScores.conditions });
  assert.ok(saved[0].bets[0].webAtEntry.loops === 2);                                  // the trade record travels as is
  store['valuatio.bot.mirror.v1'] = JSON.stringify(info);
  const bm = src('botmirror.js');
  assert.ok(bm.includes('${trendLn}${webLn}') && bm.includes('context only: nothing in the bot decides on it'));
  // draw the strip with the file's own code (badge isn't exported: the same source, badge added to the export)
  vm.runInContext(bm.replace("window.BotMirror = { sync,", "window.BotMirror = { badge, sync,"), sb);
  sb.BotMirror.badge();
  const h = el.innerHTML;
  assert.ok(h.includes('data-web-grades="1"') && h.includes('WEB CONTEXT</span> on 31 closed trades'), h.slice(0, 400));
  assert.ok(h.includes('on a money loop 24 <span style="color:var(--ink-faint)">(won 58% vs 43% without*)</span>'), h);
  assert.ok(h.includes('China 20 % or more of revenue 22 <span style="color:var(--ink-faint)">(won 50% vs 52% without)</span>') && h.includes('fewer than 20 a side'));
  store['valuatio.bot.mirror.v1'] = JSON.stringify(Object.assign({}, info, { web: { closed: 0, conditions: [] } }));
  sb.BotMirror.badge();
  assert.ok(el.innerHTML.includes('recorded on each new trade') && el.innerHTML.includes('graded once trades carrying it close'));
  store['valuatio.bot.mirror.v1'] = JSON.stringify(Object.assign({}, info, { web: null }));
  sb.BotMirror.badge();
  assert.ok(!el.innerHTML.includes('data-web-grades'));                                // a journal before z290: no line
  // the Companies view's column
  const b = src('businessweb.js');
  assert.ok(b.includes("th('companies', 'etf', 'Books\\' ETFs'") && b.includes("etf: n.etf && n.etf.pct != null ? +n.etf.pct : null") && b.includes('colspan="17"'));
  assert.ok(+((src('index.html').match(/botmirror\.js\?v=20260615z(\d+)/) || [])[1] || 0) >= 290 && +((src('index.html').match(/businessweb\.js\?v=20260615z(\d+)/) || [])[1] || 0) >= 290);   // z291 bumped botmirror.js
});

test('z291 the Trading Floor on the Bets strip: the nine with their books, the floor overall (every book added up)', async () => {
  const vm = require('vm');
  const store = {};
  const el = { id: 'botmirror-badge', innerHTML: '', remove() {} };
  const body = { insertBefore() {} };
  const FLOOR = { asOf: '2026-12-24T15:00:00Z', build: 'z291', bankroll: 106966.14,
    floor: { trades: 152, open: 38, closed: 114, won: 45, lost: 64, winRate: 0.413, realizedPnl: 2449.11, openAtCost: 75843.78 },
    members: [{ id: 'VAL', role: 'Rising Star', trading: true, status: 'trading', score: { trades: 152, open: 38, closed: 114, won: 45, lost: 64, winRate: 0.413, realizedPnl: 2449.11 } }]
      .concat(['VANCE', 'VITO', 'VAN', 'VEX', 'VIO', 'VON', 'VIK', 'VERA'].map(id => ({ id, role: id === 'VERA' ? 'Risk Manager' : 'x', trading: false, status: 'not trading - mandate not set (TRAPP2-FIRM ROSTER.md)', score: null }))) };
  const asked = [];
  const sb = { console, Date, JSON, Math, String, Number, Array, Object, Promise, isFinite, Set, Map, Intl,
    localStorage: { getItem: k => (k in store ? store[k] : null), setItem: (k, v) => { store[k] = String(v); }, removeItem: k => { delete store[k]; } },
    document: { getElementById: id => (id === 'bets-body' ? body : id === 'botmirror-badge' ? el : null), createElement: () => el,
                querySelector: () => null, querySelectorAll: () => [], addEventListener() {}, hidden: false },
    setTimeout: () => 0, clearTimeout() {}, setInterval: () => 0, clearInterval() {},
    fetch: async u => { asked.push(u); return u.includes('/TRAPP2-BOT/main/data/floor/floor.json') ? { ok: true, json: async () => FLOOR }
      : u.includes('/TRAPP2-BOT/main/data/bot_training_data.json') ? { ok: true, json: async () => ({ generatedAt: '2026-12-24T15:00:00Z', bankroll: 106966.14, trades: [{ id: 'T1', status: 'open' }] }) }
      : { ok: false, json: async () => null }; } };
  sb.window = sb;
  sb.loadBotState = () => ({ bets: [] });
  sb.saveBotState = () => {};
  vm.createContext(sb);
  vm.runInContext(src('botmirror.js').replace("window.BotMirror = { sync,", "window.BotMirror = { badge, sync,"), sb);
  const f = await sb.BotMirror.fetchFloor();
  assert.deepStrictEqual([f.members.length, f.members[0].id, f.members[0].trading, f.floor.trades], [9, 'VAL', true, 152]);
  const info = await sb.BotMirror.sync('test');
  assert.ok(info && info.floor && info.floor.members.length === 9, JSON.stringify(info));
  assert.ok(JSON.parse(store['valuatio.bot.mirror.v1']).floor.floor.realizedPnl === 2449.11);   // kept with the sync
  sb.BotMirror.badge();
  const h = el.innerHTML;
  assert.ok(h.includes('data-floor="1"') && h.includes('TRADING FLOOR</span> <strong>VAL</strong> <span style="color:var(--ink-faint)">Rising Star</span> 152 trades · 38 open · 41% won · realized'), h.slice(h.indexOf('data-floor'), h.indexOf('data-floor') + 600));
  assert.ok(h.includes('VANCE · VITO · VAN · VEX · VIO · VON · VIK · VERA: not trading - mandate not set (TRAPP2-FIRM ROSTER.md)'));   // z360: the file's own words
  assert.ok(h.includes('<strong>THE FLOOR</strong> <span style="color:var(--ink-faint)">(every book added up)</span> 152 trades'));
  // no floor file yet: the sync still works, no line
  const sb2 = Object.assign({}, sb, { fetch: async u => (u.includes('floor.json') ? { ok: false, json: async () => null } : sb.fetch(u)) });
  sb2.window = sb2;
  for (const k of Object.keys(store)) delete store[k];
  vm.createContext(sb2);
  vm.runInContext(src('botmirror.js').replace("window.BotMirror = { sync,", "window.BotMirror = { badge, sync,"), sb2);
  const info2 = await sb2.BotMirror.sync('test');
  assert.ok(info2 && !info2.floor);
  sb2.BotMirror.badge();
  assert.ok(!el.innerHTML.includes('data-floor'));
  assert.ok(+((src('index.html').match(/botmirror\.js\?v=20260615z(\d+)/) || [])[1] || 0) >= 291);   // z295 bumped botmirror.js
});

test('z360 the floor\'s other traders: what each book is worth, why the others are off, a chip each in the minutes', async () => {
  const vm = require('vm');
  const el = { id: 'botmirror-badge', innerHTML: '', remove() {} }, store = {};
  const off = 'switched off - rules set, not built', built = 'switched off - built, waits for Collin';
  const M = (id, status, x) => Object.assign({ id, role: id === 'VINCE' ? 'Founder' : id === 'VIRGIL' ? 'Crash Trader' : 'x', trading: status === 'trading', status, score: null }, x || {});
  let FLOOR = { asOf: 't', build: 'z360', bankroll: 1, floor: { trades: 160, open: 40, winRate: 0.41, realizedPnl: 10 },
    members: [M('VAL', 'trading', { score: { trades: 160, open: 40, winRate: 0.41, realizedPnl: 10 } }), M('VAN', off), M('VERA', off), M('VINCE', built), M('VIRGIL', built)] };
  const sb = { console, Date, JSON, Math, String, Number, Array, Object, Promise, isFinite, Set, Map, Intl,
    localStorage: { getItem: k => (k in store ? store[k] : null), setItem: (k, v) => { store[k] = String(v); }, removeItem: k => { delete store[k]; } },
    document: { getElementById: id => (id === 'bets-body' ? { insertBefore() {} } : id === 'botmirror-badge' ? el : null), createElement: () => el,
                querySelector: () => null, querySelectorAll: () => [], addEventListener() {}, hidden: false },
    setTimeout: () => 0, clearTimeout() {}, setInterval: () => 0, clearInterval() {},
    fetch: async u => (u.includes('/data/floor/floor.json') ? { ok: true, json: async () => FLOOR }
      : u.includes('/data/bot_training_data.json') ? { ok: true, json: async () => ({ generatedAt: '2026-12-30T17:00:00Z', bankroll: 1, trades: [{ id: 'T1', status: 'open' }] }) } : { ok: false, json: async () => null }) };
  sb.window = sb; sb.loadBotState = () => ({ bets: [] }); sb.saveBotState = () => {};
  vm.createContext(sb);
  vm.runInContext(src('botmirror.js').replace("window.BotMirror = { sync,", "window.BotMirror = { badge, sync,"), sb);
  await sb.BotMirror.sync('test'); sb.BotMirror.badge();
  assert.ok(el.innerHTML.includes(`VAN · VERA: ${off}`) && el.innerHTML.includes(`title="VINCE (Founder), VIRGIL (Crash Trader)">VINCE · VIRGIL: ${built}`), el.innerHTML.slice(el.innerHTML.indexOf('data-floor')).slice(0, 900));
  // one switched on, up; one switched off again with something left, down and past its line
  FLOOR = Object.assign({}, FLOOR, { members: [FLOOR.members[0], M('VINCE', 'trading', { score: { trades: 3, open: 3, winRate: null, realizedPnl: 0 }, money: { value: 101234.5, returnPct: 1.23 } }),
    M('VIRGIL', 'switched off - opens nothing, what it holds keeps its exits', { money: { value: 79000, returnPct: -21, opensNothing: 'the book is 21.0 % below its high' } })] });
  await sb.BotMirror.sync('test'); sb.BotMirror.badge();
  const h = el.innerHTML;
  assert.ok(/<strong>VINCE<\/strong> <span[^>]*>Founder<\/span> \$101,23[45](?:\.\d+)? <span style="color:var\(--pos\)">\(\+1\.2%\)<\/span> · 3 trades · 3 open/.test(h), h.slice(h.indexOf('data-floor')).slice(0, 900));
  assert.ok(h.includes('(−21.0%)</span> <span style="color:var(--neg)" title="the book is 21.0 % below its high">adds nothing now</span>: switched off - opens nothing'));
  // the minutes: VAL, VERA and the floor always; another trader only on a day it said something
  const rows = [{ t: '2026-12-30T17:05:00Z', who: 'VAL', kind: 'scan', text: 'scanned' }, { t: '2026-12-30T17:05:00Z', who: 'VINCE', kind: 'take', ticker: 'PNC', text: 'PNC: bought $5,000 <b>', ref: 'PNC-1' },
    { t: '2026-12-30T17:05:00Z', who: '"><img>', kind: 'x', text: 'odd' }];
  const m = sb.BotMirror.minutesHtml('2026-12-30', rows, 'VINCE');
  assert.ok(m.includes('data-minutes-who="VINCE"') && m.includes('>VINCE 1</button>') && m.includes('>all 3</button>') && !m.includes('VIRGIL 0'));
  assert.ok(m.includes('PNC: bought $5,000 &lt;b&gt;') && !m.includes('scanned') && !m.includes('<img>'));
  assert.ok(!sb.BotMirror.minutesHtml('2026-12-30', rows.slice(0, 1), '').includes('data-minutes-who="VINCE"'));
  assert.ok(+((src('index.html').match(/botmirror\.js\?v=20260615z(\d+)/) || [])[1] || 0) >= 360);
  // z382: most of the floor trading - a name and what its book is worth; the rest is on its page
  FLOOR = Object.assign({}, FLOOR, { members: [FLOOR.members[0]].concat(['VANCE', 'VITO', 'VAN', 'VEX', 'VIO'].map(id => M(id, 'trading', { role: `${id}'s role`, score: { trades: 3, open: 3, winRate: null, realizedPnl: 0 }, money: { value: 101234.5, returnPct: 1.23 } }))) });
  await sb.BotMirror.sync('test'); sb.BotMirror.badge();
  const most = el.innerHTML.slice(el.innerHTML.indexOf("data-floor"));
  assert.ok(/<strong>VAL<\/strong> <span[^>]*>x<\/span> 160 trades/.test(most) && /<strong>VITO<\/strong> \$101,23[45](?:\.\d+)? <span style="color:var\(--pos\)">\(\+1\.2%\)<\/span> · <strong>VAN<\/strong>/.test(most) && !most.includes('VITO&#39;s role') && !most.includes("VITO's role"), most.slice(0, 900));
});

// ------------------------------------------------------------------------------------------------ z382 ---
// The Floor: a third view on Bets - every trader with what it may trade, its rules and its own book (floordesk.js).
function floorDesk(files, els) {
  const vm = require('vm'), asked = [], went = [];
  const el = { id: 'floor-desk', innerHTML: '', on: {}, addEventListener(k, f) { this.on[k] = f; } };
  const sb = { console, Date, JSON, Math, String, Number, Array, Object, Promise, isFinite, Set, Map, Intl, document: { getElementById: id => (id === 'floor-desk' ? el : null), querySelector: () => null, addEventListener() {} },
    BotMirror: { colors: { VAL: 'gold', VITO: 'coral' } }, executeCommand: t => went.push(t),
    fetch: async (u, o) => { asked.push([u.replace(/\?.*/, ''), o]); const k = u.split('/TRAPP2-BOT/main/')[1].split('?')[0]; return files[k] ? { ok: true, json: async () => JSON.parse(JSON.stringify(files[k])) } : { ok: false, json: async () => null }; } };
  sb.window = sb; vm.createContext(sb); vm.runInContext(src('floordesk.js'), sb);
  return { D: sb.FloorDesk, el, asked, went, paths: () => asked.map(a => a[0].split('/main/')[1]) };
}
const F382 = { may: ['buy shares'], kinds: ['stock'], country: 'United States' }, R382 = (value, what, x) => Object.assign({ value, what, from: 'rule' }, x || {});
const RULES382 = { shared: { startingMoney: R382(100000, 'paper money each trader starts with', { unit: '$' }), books: R382('all', 'which books'), minSessionsOfHistory: R382(20, 'a new listing waits', { from: 'val' }) }, traders: {
  VITO: { field: R382({ may: ['buy shares', 'buy calls', 'buy puts'], kinds: ['stock', 'leveraged fund'], country: 'United States', leverage: [2, 3] }), minDollarVolume: R382(50000000, 'least traded in a day', { unit: '$' }), pauseHolds: R382(true, 'the pause holds'), highFrom: R382(null, 'a date'), stopPct: R382(6, 'out this far against the entry', { unit: '%' }) },
  VAN: { field: R382({ may: ['buy shares'], kinds: ['fund'], fundsFrom: ['coreFund', 'bondFunds'] }), coreFund: R382('SPY', 'core'), bondFunds: R382(['IEF', 'LQD'], 'bonds') },
  VON: { field: R382({ may: ['short shares', 'buy puts'], kinds: ['stock'], country: 'United States' }) },
  VIK: { field: R382({ may: ['buy spreads', 'sell spreads'], spreadsOn: 'any full chain' }) },
  VINCE: { field: R382({ may: ['buy shares'], kinds: ['stock'], country: 'United States', ofFrom: { bankIndustry: 'industry', techSector: 'sector' } }), bankIndustry: R382('Banks - Regional', 'b'), techSector: R382('Technology', 't') },
  VIRGIL: { field: R382({ may: ['buy shares', 'buy spreads'], kinds: ['fund'], fundsFrom: ['coreFund', 'countryFunds'] }), coreFund: R382('SPY', 'c'), countryFunds: R382({ EWZ: 'Brazil', EWJ: 'Japan', EWG: 'Germany', EWU: 'UK', INDA: 'India', EWY: 'Korea' }, 'countries') } } };
const MEM382 = (id, x) => Object.assign({ id, role: 'Role', desk: 'Equities', mandate: `${id}'s mandate`, trading: false, status: 'switched off - built, waits for Collin', score: null }, x || {});
const FLOOR382 = m => ({ asOf: '2026-12-30T20:36:00Z', floor: { trades: 160, open: 40, winRate: 0.41, realizedPnl: 2400 }, members: [MEM382('VAL', { trading: true, status: 'trading' })].concat(m) });

test('Z382 the Floor: what a trader may trade and how, from the rules the bot itself checks', () => {
  const { D } = floorDesk({});
  const w = id => D.fieldWords(RULES382.traders[id]);
  assert.strictEqual(w('VITO'), 'US stocks and 2x and 3x funds on the stock market. How: buys shares, calls and puts.');
  assert.strictEqual(w('VAN'), '3 funds (SPY, IEF, LQD). How: buys shares.');
  assert.strictEqual(w('VON'), 'US stocks. How: buys puts and sells short.');
  assert.strictEqual(w('VIK'), 'any stock or fund with a full option chain. How: buys and sells option spreads.');
  assert.strictEqual(w('VINCE'), 'US regional banks and technology companies. How: buys shares.');
  assert.strictEqual(w('VIRGIL'), '7 funds (SPY, EWZ, EWJ, EWG, EWU, INDA …). How: buys shares and option spreads.');
  assert.deepStrictEqual([D.fieldWords(null), D.fieldWords({}), D.fieldWords({ field: { value: 'x' } })], ['', '', '']);
  const v = (value, unit) => D.ruleValue({ value, unit });
  assert.deepStrictEqual([v(50000000, '$'), v(2e9, '$'), v(10000, '$'), v(6, '%'), v(1.35, 'x'), v(10, 'sessions'), v(18), v(true), v(false), v(null), v(['A', 'B']), v({ EWZ: 'Brazil' }), v('SPY'), v(0.5, '%')],
    ['$50M', '$2B', '$10,000', '6%', '1.35x', '10 sessions', '18', 'yes', 'no', 'not set', 'A, B', 'EWZ', 'SPY', '0.5%']);
  const P = t => D.positionWords(t);
  assert.deepStrictEqual([P({ instrument: 'shares', direction: 'long' }), P({ instrument: 'shares', direction: 'short' }),
    P({ instrument: 'option', optionStructure: 'long_put', optionContracts: 1, optionStrike: 90, optionExpiry: '2027-01-29' }),
    P({ instrument: 'option', optionStructure: 'bull_put_credit', optionContracts: 2, optionExpiry: '2027-01-29', optionLegs: [{ strike: 95 }, { strike: 90 }] })],
    ['long', 'short', '1 put $90 Jan 29', '2 sold put spreads 90/95 Jan 29']);
  assert.deepStrictEqual([D.factWords(['in a month', '+61.8 %']), D.factWords(['debt', 'debt $1.21B, up from $668.8M a year ago, while profit covers it']), D.factWords('15 %')], ['in a month +61.8 %', 'debt $1.21B, up from $668.8M a year ago, while profit covers it', '15 %']);
});

test('Z382 the Floor with everyone off: status, field and rules; no book is asked for, and nothing but public files is read', async () => {
  const { D, el, asked, paths } = floorDesk({ 'data/floor/floor.json': FLOOR382([MEM382('VITO'), MEM382('VAN')]), 'config/floor/mandates.json': RULES382 });
  assert.ok(D.html().includes('Reading the floor…') && D.html().includes('id="floor-desk"'));
  D.mount(); await new Promise(r => setTimeout(r, 20));
  assert.ok(el.innerHTML.includes('3 traders, 1 trading.') && el.innerHTML.includes('160 trades, 40 open, 41% won') && el.innerHTML.includes('Her book is the bot’s own journal'));
  D._state.sel = 'VITO'; await D.refresh();
  const h = el.innerHTML;
  assert.ok(h.includes('switched off - built, waits for Collin') && h.includes('No book yet.') && h.includes('<strong>May trade:</strong> US stocks and 2x and 3x funds'), h.slice(0, 1500));
  assert.ok(h.includes('4 rules, as the bot reads them') && h.includes('$50M') && h.includes('least traded in a day') && h.includes('approved') && h.includes('VAL&#39;s guard'));
  assert.ok(!h.includes('not set') && !h.includes('which books'));                         // an empty date and the field itself aren't rows
  assert.ok(h.includes('color:coral'));                                                     // botmirror.js has the colours
  assert.deepStrictEqual([...new Set(paths())].sort(), ['config/floor/mandates.json', 'data/floor/floor.json', 'data/floor/meeting.json', 'data/floor/views.json']);      // z414: the meeting's two
  assert.ok(asked.every(a => a[0].startsWith('https://raw.githubusercontent.com/TheMostLocal/TRAPP2-BOT/main/') && !(a[1].headers) && !a[1].method));
  assert.ok(!/getGitHubToken|Authorization|localStorage|method:|supabase/i.test(src('floordesk.js')), 'reads public files only, writes nowhere');
});

test('Z382 the Floor with a book: what it holds and why, what it closed, what is held still; every word of the file is text, never markup', async () => {
  const bad = '<img src=x onerror=alert(1)>', T = (id, x) => Object.assign({ id, ticker: 'AAA', name: 'Aaa Inc.', status: 'open', direction: 'long', instrument: 'shares', notional: 1000, pnl: 50, returnPct: 5, entryPrice: 10, lastPrice: 10.5, stopPrice: 9.4, entryDate: '2026-12-29', case: { see: ['up 60 % in a month'], wrongIf: ['the price at $9.40'] } }, x);
  const book = { trader: 'VITO', asOf: '2026-12-30T20:36:00Z', startingMoney: 100000, value: 101000, cash: 88000, returnPct: 1, counts: { open: 3, closed: 1, wins: 1, losses: 0 }, risk: { drawdownPct: 0.5, opensNothing: `the book is -3.1 % today ${bad}` },
    equityCurve: [{ date: '2026-12-29', value: 100000 }, { date: '2026-12-30', value: 101000 }],
    trades: [T('a'), T('b', { ticker: bad, name: bad, notional: 5000, case: { see: [bad], wrongIf: [bad] }, companyEvent: { why: `Bbb was bought ${bad}`, frozen: true } }), T('c', { ticker: 'CCC', pendingDeal: { by: 'Buyer Inc.' } }),
      T('d', { ticker: 'DDD', status: 'closed', exitPrice: 12, exitDate: '2026-12-30', exitReason: 'trail', exitNote: `5 % off ${bad}`, realizedPL: 200, returnPct: 20, dividendIncome: 3 })],
    memory: { bySetup: { five_down: { n: 20, won: 11, pl: -120.4 }, [bad]: { n: 1, won: 1, pl: 203 } } }, look: { date: '2026-12-30', names: Array.from({ length: 11 }, (_, i) => ({ t: `N${i}`, setup: i ? 'breakout' : bad, state: i ? 'right, not opened today' : 'opened', facts: [['in a month', i ? '+20 %' : bad]] })) },
    refused: [{ at: '2026-12-30T20:36:00Z', ticker: 'ADR', what: 'buy shares', why: `not a United States company ${bad}` }], reviews: [{ date: '2026-12-30', text: [bad] }] };
  const files = { 'data/floor/floor.json': FLOOR382([MEM382('VITO', { trading: true, status: 'trading', mandate: bad, money: { file: 'data/floor/books/VITO.json', asOf: book.asOf } })]), 'config/floor/mandates.json': RULES382, 'data/floor/books/VITO.json': book };
  const { D, el, went, paths } = floorDesk(files);
  D.mount();                                                                                // the first read is under way when he is opened
  el.on.click({ target: { closest: s => (s === '[data-fd-id]' ? { getAttribute: () => 'VITO' } : null) } });
  await new Promise(r => setTimeout(r, 30));
  const h = el.innerHTML;
  assert.ok(paths().includes('data/floor/books/VITO.json'), 'the book of the trader opened meanwhile is read');
  assert.ok(!h.includes('<img') && h.split('&lt;img src=x onerror=alert(1)&gt;').length > 9, 'escaped everywhere');
  assert.ok(/\$101,000 <span style="color:var\(--pos\)">\+1\.0%<\/span>/.test(h) && h.includes('$88,000') && h.includes('100% won') && h.includes('Adds nothing now: the book is -3.1 % today'));
  assert.ok(h.includes('Open positions · 3') && h.includes('Closed · 1') && h.indexOf('data-fd-fold="b"') < h.indexOf('data-fd-fold="a"'), 'the largest first');
  assert.ok(h.includes('held still') && h.includes('Bbb was bought') && h.includes('A deal is announced: Buyer Inc. is buying it') && h.includes('What would prove it wrong:</strong> the price at $9.40') && h.includes('out at $9.40'));
  assert.ok(h.includes('+$203.00') && h.includes('Why it was closed:</strong> 5 % off'));                 // a closed trade: its realized money and its dividends
  assert.ok(h.includes('3 more') && h.includes('N10') && h.includes('in a month +20 %') && h.includes('Refused: not its field') && h.includes('Reviews for Collin'));
  assert.ok(/<polyline[^>]+points="0\.0,[\d.]+ 600\.0,[\d.]+"/.test(h));
  assert.ok(/five down: 20 trades, 55% won, <span style="color:var\(--neg\)">−\$120<\/span>/.test(h) && h.includes('&lt;img src=x onerror=alert(1)&gt;: 1 trade, 100% won'), 'what each kind of reason has made');
  book.trades.push(...Array.from({ length: 70 }, (_, i) => T(`z${i}`, { ticker: `Z${i}`, status: 'closed', exitDate: '2026-11-01', exitPrice: 11, realizedPL: 5 })));
  await D.refresh(true); assert.ok(el.innerHTML.includes('Closed · 71') && el.innerHTML.includes('50 more') && el.innerHTML.includes('The 11 before these are in the book’s file.') && el.innerHTML.includes('data-fd-fold="closed-VITO"'));
  // a ticker opens; a fold stays open over a new paint
  el.on.click({ preventDefault() {}, stopPropagation() {}, target: { closest: s => (s === '[data-fd-tk]' ? { getAttribute: () => 'AAA' } : null) } });
  assert.deepStrictEqual(went, ['AAA']);
  el.on.toggle({ target: { getAttribute: () => 'a', open: true } });
  await D.refresh(); assert.ok(el.innerHTML.includes('<details data-fd-fold="a" open') && el.innerHTML.includes('<details data-fd-fold="c" style'));
  // the files go away: the last copy stays on screen and says so; another trader's odd path is never followed
  delete files['data/floor/floor.json']; await D.refresh(true);
  assert.ok(el.innerHTML.includes('can’t be read right now. This is the last copy, Dec 30, 3:36 PM ET') && el.innerHTML.includes('Open positions · 3'));
  for (const file of ['../../secret.json', 'data/floor/books/../x.json', 'data/bot_training_data.json', null]) {
    const o = floorDesk({ 'data/floor/floor.json': FLOOR382([MEM382('VITO', { trading: true, money: { file } })]), 'config/floor/mandates.json': RULES382 });
    o.D._state.sel = 'VITO'; o.D.mount(); await new Promise(r => setTimeout(r, 5));
    assert.ok(o.paths().every(x => /^(?:data\/floor\/(?:floor|meeting|views)|config\/floor\/mandates)\.json$/.test(x)), String(file));
    assert.ok(o.el.innerHTML.includes('Its book can’t be read right now.'));
  }
  const none = floorDesk({}); none.D.mount(); await new Promise(r => setTimeout(r, 5)); assert.ok(none.el.innerHTML.includes('The floor file can’t be read right now.'));
});

test('Z382 the Floor is a third button on Bets, put there after app.js has drawn the tab; the other view waits hidden', async () => {
  const vm = require('vm');
  // a page just large enough: elements with children, attributes, a style and listeners that run in capture order first
  const mk = (tag, attrs, kids) => {
    const n = { tag, attrs: Object.assign({}, attrs), kids: [], style: {}, on: [], parentElement: null, textContent: '',
      getAttribute: k => (k in n.attrs ? n.attrs[k] : null), setAttribute: (k, v) => { n.attrs[k] = String(v); }, addEventListener: (k, f, cap) => n.on.push([k, f, !!cap]),
      cloneNode: () => mk(tag, n.attrs), appendChild: c => { c.parentElement = n; n.kids.push(c); return c; },
      get nextElementSibling() { const p = n.parentElement, i = p ? p.kids.indexOf(n) : -1; return p && p.kids[i + 1] || null; },
      querySelectorAll: s => all(n).filter(e => is(e, s)), querySelector: s => all(n).find(e => is(e, s)) || null, closest: s => { for (let e = n; e; e = e.parentElement) if (is(e, s)) return e; return null; },
      insertAdjacentHTML: (w, h) => { assert.strictEqual(w, 'afterend'); const c = mk('div', { id: /id="([\w-]+)"/.exec(h)[1] }); c.innerHTML = h; c.parentElement = n.parentElement; n.parentElement.kids.splice(n.parentElement.kids.indexOf(n) + 1, 0, c); },
      click: () => { for (const cap of [true, false]) for (let e = n; e; e = e.parentElement) for (const [k, f, c] of e.on) if (k === 'click' && c === cap && (cap || e === n || e.attrs.id === 'floor-desk')) f({ target: n }); } };
    for (const c of kids || []) n.appendChild(c);
    return n;
  };
  const all = n => n.kids.flatMap(c => [c, ...all(c)]), is = (e, s) => { const m = /^(?:#bets-body )?\.([\w-]+)$/.exec(s); return m ? (e.attrs.class || '').split(' ').includes(m[1]) : s.startsWith('[') ? e.attrs[/\[([\w-]+)="/.exec(s)[1]] === /"([^"]*)"/.exec(s)[1] : e.attrs.id === s.slice(1); };
  const body = mk('div', { id: 'bets-body' });
  let view = 'portfolio', drawn = 0;
  const sb = { console, Date, JSON, Math, String, Number, Array, Object, Promise, isFinite, Set, Map, Intl,
    document: { getElementById: id => all(body).find(e => e.attrs.id === id) || null, querySelector: s => body.querySelector(s), addEventListener() {} },
    fetch: async u => (u.includes('floor.json') ? { ok: true, json: async () => FLOOR382([MEM382('VITO')]) } : { ok: false, json: async () => null }) };
  // what app.js does: the whole tab again, with a listener on each of its two buttons
  sb.renderBetsTab = () => { drawn++; body.kids = []; const btn = v => { const e = mk('button', { class: 'bets-view-btn', 'data-view': v, 'aria-pressed': String(view === v) }); e.addEventListener('click', () => { view = v; sb.renderBetsTab(); }); return e; };
    body.appendChild(mk('div', {}, [btn('portfolio'), btn('ledger')])); body.appendChild(mk('div', { id: 'card-' + view })); body.appendChild(mk('div', { id: 'note' })); };
  sb.renderBetsTab._z100 = true; sb.window = sb;
  vm.createContext(sb); vm.runInContext(src('floordesk.js'), sb);
  assert.ok(sb.renderBetsTab._floor && sb.renderBetsTab._z100, 'the marks of the other modules stay on it');
  const btns = () => body.querySelectorAll('.bets-view-btn').map(b => [b.attrs['data-view'], b.attrs['aria-pressed']]), shown = () => body.kids.filter(k => k.style.display !== 'none').map(k => k.attrs.id || 'bar');
  sb.renderBetsTab();
  assert.deepStrictEqual([btns(), shown()], [[['portfolio', 'true'], ['ledger', 'false'], ['floor', 'false']], ['bar', 'card-portfolio', 'note']]);
  body.querySelector('[data-view="floor"]').click(); await new Promise(r => setTimeout(r, 20));
  assert.deepStrictEqual([btns(), shown(), drawn], [[['portfolio', 'false'], ['ledger', 'false'], ['floor', 'true']], ['bar', 'floor-desk'], 1]);      // the other view isn't drawn again, only hidden
  assert.ok(sb.document.getElementById('floor-desk').innerHTML.includes('2 traders, 1 trading.'));
  sb.renderBetsTab();                                                                       // the bot's sync draws the tab again: the Floor stays open
  assert.deepStrictEqual([shown(), btns()[2]], [['bar', 'floor-desk'], ['floor', 'true']]);
  body.querySelector('[data-view="ledger"]').click();
  assert.deepStrictEqual([btns(), shown()], [[['portfolio', 'false'], ['ledger', 'true'], ['floor', 'false']], ['bar', 'card-ledger', 'note']]);
  // app.js still builds its two buttons that way, and the script comes after it and after the strip whose way of hooking in it follows
  const a = src('app.js'), h = src('index.html');
  assert.ok(/<button class="bets-view-btn" data-view="portfolio"/.test(a) && /<button class="bets-view-btn" data-view="ledger"/.test(a) && a.includes("btn.addEventListener('click', () => { _betsView = btn.dataset.view; renderBetsTab(); });") && !a.includes('FloorDesk'));
  assert.ok(h.indexOf('src="floordesk.js?v=20260615z') > h.indexOf('src="botmirror.js?v=20260615z') && h.indexOf('src="botmirror.js?v=') > h.indexOf('src="app.js?v='));
  assert.ok(/colors: WHO_COL \};/.test(src('botmirror.js')));
  for (const id of ['VAL', 'VANCE', 'VITO', 'VAN', 'VEX', 'VIO', 'VON', 'VIK', 'VERA', 'VINCE', 'VIRGIL']) assert.ok(new RegExp(`\\b${id}: '(#[0-9a-f]{6}|var\\(--amber\\))'`).test(src('botmirror.js')), id);
});

// ------------------------------------------------------------------------------------------------ Z414 ---
const V414 = (who, stance, text, facts) => ({ who, stance, text, facts });
const P414 = (tk, views, x) => Object.assign({ id: `${tk}-1`, who: 'VAL', ticker: tk, name: `${tk} Inc.`, up: true, what: 'long 10 shares', since: '2026-12-01', price: 10, move: 5.5, pct: 2, holder: { decision: 'hold', reason: 'thesis intact' }, views }, x || {});
const MEET414 = x => Object.assign({ schema: 'valuatio-floor-meeting/v1', asOf: '2026-12-31T15:06:00Z', openedAt: '2026-12-31T15:05:00Z', date: '2026-12-31', before: '2026-12-30', waiting: 0, patterns: null, counts: { positions: 4, for: 4, against: 3, careful: 1 },
  market: [V414('VIRGIL', 'careful', 'Under its average.', [{ what: 'against its average', value: '-1.1 %', kind: 'fact', asOf: '2026-12-30' }]), V414('VAN', 'none', 'The floor has 46 % in stocks.'), V414('VERA', 'careful', 'It would lose about $1,709.')],
  stress: { note: 'model estimate: by beta', left: ['ZC=F'], shocks: [{ spx: -10, dollars: -1709, pct: -1.6, most: [{ who: 'VAL', ticker: 'NUE', dollars: -344 }] }, { spx: 10, dollars: 1850, pct: 1.73, most: [{ who: 'VAL', ticker: 'NUE', dollars: 344 }] }] },
  positions: [P414('AAA', [V414('VIO', 'for', 'Cheap.'), V414('VITO', 'for', 'Rising.')], { pct: 9 }), P414('BBB', [V414('VANCE', 'none', 'Nothing new.'), V414('VIO', 'against', 'Dear: 40 against 20.', [{ what: 'price to earnings', value: '40', kind: 'model estimate', asOf: '2026-12-31' }]), V414('VON', 'against', 'Two warning signs.')]),
    P414('CCC', [V414('VIO', 'against', 'Dear.'), V414('VIK', 'careful', 'A bigger move than usual.'), V414('VITO', 'for', 'Rising.')], { up: false, what: 'short 3 shares', failed: ['VEX (KeyError)'] }), P414('GC=F', [], { note: 'nobody else trades this kind of thing' })],
  changes: [{ id: 'BBB-1', who: 'VIO', was: 'for', now: 'against', text: 'Dear: 40 against 20.', ticker: 'BBB', holder: 'VAL', up: true }, { id: 'CCC-1', who: 'VEX', was: 'for', now: null, text: 'nothing to say any more', ticker: 'CCC', holder: 'VAL', up: false }] }, x || {});
const text414 = h => h.replace(/<[^>]+>/g, ' ').replace(/&amp;/g, '&').replace(/\s+/g, ' ');

test('Z414 the meeting is the first page of the Floor once there is one: who is for and against each position, most argued first, and three ways to list them', async () => {
  const { D, el, paths } = floorDesk({ 'data/floor/floor.json': FLOOR382([MEM382('VITO'), MEM382('VIO')]), 'config/floor/mandates.json': RULES382, 'data/floor/meeting.json': MEET414(), 'data/floor/views.json': { score: { VON: { against: { said: 5, right: 4 } }, VIO: { for: { said: 3, right: 2 }, against: { said: 7, right: 4 } } } } });
  D.mount(); await new Promise(r => setTimeout(r, 20));
  const rows = () => [...el.innerHTML.matchAll(/data-fd-pos="([^"]+)"/g)].map(m => m[1]).join(' '), tap = (k, v) => el.on.click({ target: { closest: s => (s === `[${k}]` ? { getAttribute: () => v } : null) }, preventDefault() {}, stopPropagation() {} });
  assert.strictEqual(D._state.sel, 'MEETING'); let h = text414(el.innerHTML);
  assert.ok(/◉ The meeting/.test(h) && /The meeting Dec 31, 10:05 AM ET/.test(h) && /Positions 4 Views for ▲ 4 Views against ▼ 3 Careful ! 1/.test(h) && /Nobody trades here, and VAL decides by her own rules/.test(h), h.slice(0, 1200));
  assert.strictEqual(rows(), 'BBB-1 CCC-1', 'two against stand before one'); tap('data-fd-show', 'backed'); assert.strictEqual(rows(), 'AAA-1'); tap('data-fd-show', 'all'); assert.strictEqual(rows(), 'BBB-1 CCC-1 AAA-1 GC=F-1');
  h = text414(el.innerHTML);
  assert.ok(/BBB long ▼2 · VAL , 2\.0% of the book BBB Inc\.: long 10 shares since Dec 1, the price \+5\.5% since\. VAL decides: hold \. Thesis intact/.test(h), h.slice(h.indexOf('BBB long'), h.indexOf('BBB long') + 400));
  assert.ok(h.indexOf('▼ VIO against it') < h.indexOf('▼ VON against it') && h.indexOf('▼ VON against it') < h.indexOf('· VANCE : Nothing new.'), 'against first, "nothing" last');
  assert.ok(/price to earnings \(model estimate, Dec 31\)/.test(h) && /CCC short ▼1 ▲1 !1/.test(h) && /Not heard this time: VEX \(KeyError\)\./.test(h) && /nobody else trades this kind of thing\./.test(h));
  assert.ok(/New since Dec 30 · 2 VIO on BBB , VAL ’s long: for it → against it Dear: 40 against 20\. VEX on CCC , VAL ’s short: for it → nothing to say any more/.test(h), h.slice(h.indexOf('New since'), h.indexOf('New since') + 300));
  assert.ok(/S&P 500 −10% at once −\$1,709 −1\.6% most from NUE −\$344/.test(h) && /Not in it: ZC=F\./.test(h) && /VIO : 2 of 3 when for it, 4 of 7 when against it/.test(h) && /VON : 4 of 5 when against it/.test(h));
  assert.ok(!paths().some(p => /books\//.test(p)), 'no book is read for it'); tap('data-fd-id', 'VITO'); await new Promise(r => setTimeout(r, 20)); assert.ok(/VITO Role/.test(text414(el.innerHTML)) && !/Position by position/.test(el.innerHTML));
});

test('Z414 the first meeting has nothing "new"; a waiting rest and an unheard VEX are said; every word is text; without a meeting the page is as before', async () => {
  const bad = '<img src=x onerror=alert(1)>', files = { 'data/floor/floor.json': FLOOR382([]), 'data/floor/meeting.json': MEET414({ before: null, waiting: 7, patterns: 'the signal library can’t be read', positions: [P414('AAA', [V414(bad, 'against', bad, [{ what: bad, value: bad }]), V414('VIO', bad, 'x')], { name: bad, what: bad, who: bad, id: '"' + bad, holder: { decision: bad, reason: bad }, note: bad })] }) };
  let x = floorDesk(files); x.D.mount(); await new Promise(r => setTimeout(r, 20));
  assert.ok(!/<img/.test(x.el.innerHTML) && !/New since/.test(x.el.innerHTML) && /7 more wait for the bot’s next pass/.test(x.el.innerHTML) && /VEX was not heard: the signal library/.test(x.el.innerHTML));
  x = floorDesk({ 'data/floor/floor.json': FLOOR382([MEM382('VITO')]) }); x.D.mount(); await new Promise(r => setTimeout(r, 20));
  assert.ok(x.D._state.sel === 'VAL' && !/The meeting/.test(x.el.innerHTML));
});

test('Z414 a trader\'s own position shows what the others said, and the line in the Ledger names them; nobody\'s name becomes a stock link', async () => {
  const t = { id: 'AAA-1', ticker: 'AAA', status: 'open', instrument: 'shares', direction: 'long', entryDate: '2026-12-01', entryPrice: 9, lastPrice: 10, notional: 900, pnl: 100 };
  const { D, el } = floorDesk({ 'data/floor/floor.json': FLOOR382([MEM382('VITO', { trading: true, money: { file: 'data/floor/books/VITO.json', asOf: 'a' } })]), 'data/floor/meeting.json': MEET414({ positions: [P414('AAA', [V414('VON', 'careful', 'One warning sign.')], { who: 'VITO' })] }),
    'data/floor/books/VITO.json': { trader: 'VITO', asOf: 'a', value: 1000, trades: [t] } });
  D._state.sel = 'VITO'; D.mount(); await new Promise(r => setTimeout(r, 20));
  assert.ok(/What the others say \(Dec 31\): ! VON careful \. One warning sign\./.test(text414(el.innerHTML)), text414(el.innerHTML).slice(-700));
  const s = src('floordesk.js'); assert.ok((el.innerHTML.match(/class="tk-nolink"[^>]*>VON</g) || []).length === 1); assert.ok(/tr\.bot-receipt-row/.test(s) && /class="bot-receipt-row" data-ticker=/.test(src('app.js')) && /<h4>Open Positions/.test(src('app.js')), 'the rows it writes under are still drawn that way');
  assert.ok(!D._meet.SHOW.backed[1](P414('X', [V414('VIO', 'for', ''), V414('VON', 'for', ''), V414('VITO', 'against', '')])), 'backed = nobody against'); assert.ok(/load\(\)\.then\(\(\) => \{ drawMarks\(\); paint\(\); \}/.test(s), 'the Floor opened while the Ledger was reading is drawn when the reading ends');
  assert.deepStrictEqual([D._meet.count(MEET414().positions[1], 'against'), MEET414().positions.sort(D._meet.argued).map(p => p.ticker).join()], [2, 'BBB,CCC,AAA,GC=F']);
});

test('z295 the decision log on the trade receipt: the desk\'s record as first written, its review against the market', async () => {
  const vm = require('vm');
  const calls = [];
  const DOC = { asOf: '2026-12-24T17:40:00Z', build: 'z295', exitNote: 'asStood = …', reviewBasis: 'daily closes …', records: {
    'PLTR-1': { id: 'PLTR-1', ticker: 'PLTR', desk: 'VAL', recordedAt: '2026-12-24T15:07:29Z', atEntry: true, instrument: 'shares', status: 'open',
      thesis: { text: 'CORE · conf 0.79 · score 0.31. Triggers: trend +0.54', more: ['LONG horizon (~180 sessions, min hold 15)'], kind: 'opinion' },
      evidence: [{ signal: 'trend', value: 0.539, leaned: 'its way', kind: 'model estimate' }, { signal: 'meanReversion', value: -0.02, leaned: 'against', kind: 'model estimate' }],
      context: [{ what: 'price', value: '208.55 USD', kind: 'fact', asOf: '2026-12-24T15:00:06+00:00' }, { what: 'credit', value: 'A stable (model)', kind: 'model estimate', asOf: '2026-12-23' }],
      conviction: { score: 0.309, confidence: 0.789, longTermLean: 0.709, note: 'confidence in the call - not a probability of winning' },
      sizing: { notional: 893.45, allocationPct: 0.84, riskPct: 0.209, sizedBy: 'risk budget', stopDistPct: 25 },
      exit: { entryPrice: 208.55, stop: 156.4125, target: null, minHoldDays: 15, plannedExitBy: '2027-09-02', horizon: 'long', asStood: false },
      knew: { decided: '2026-12-24T15:05:00+00:00', quote: '2026-12-24T15:00:06+00:00', web: '2026-12-24T14:22:30Z' }, review: null },
    'XOM-1': { id: 'XOM-1', ticker: 'XOM', desk: 'VAL', recordedAt: '2026-12-24T17:40:00Z', atEntry: false, instrument: 'option', status: 'closed',
      thesis: { text: 'SWING · conf 0.70' }, evidence: [], context: [], conviction: {}, sizing: {}, exit: { asStood: true }, knew: {},
      review: { holdDays: 10, tradePct: 68.3, stockPct: 0.6, stockFrom: 'prices', marketPct: -1.55, sectorEtf: 'XLE', sectorPct: -0.47,
                vsMarketPts: 2.15, vsSectorPts: 1.07, won: true, read: 'won and beat the market', lesson: { verdict: 'win', validated: ['trend'], misled: ['meanReversion'] } } } } };
  const mk = fetch => {
    const sb = { console, Date, JSON, Math, String, Number, Array, Object, Promise, isFinite, Set, Map, Intl,
      localStorage: { getItem: () => null, setItem() {}, removeItem() {} },
      document: { getElementById: () => null, createElement: () => ({}), querySelector: () => null, querySelectorAll: () => [], addEventListener() {}, hidden: false },
      setTimeout: () => 0, clearTimeout() {}, setInterval: () => 0, clearInterval() {}, fetch };
    sb.window = sb;
    vm.createContext(sb);
    vm.runInContext(src('botmirror.js'), sb);
    return sb;
  };
  const sb = mk(async u => { calls.push(u); return u.includes('/TRAPP2-BOT/main/data/floor/decisions.json') ? { ok: true, json: async () => DOC } : { ok: false, json: async () => null }; });
  const rec = await sb.BotMirror.decision('PLTR-1');
  assert.strictEqual(rec.ticker, 'PLTR');
  assert.strictEqual(rec._file.asOf, '2026-12-24T17:40:00Z');
  assert.strictEqual(await sb.BotMirror.decision('nope'), null);
  assert.strictEqual(calls.filter(u => u.includes('decisions.json')).length, 1);           // kept 5 minutes
  const n404 = [];
  const sb2 = mk(async u => { n404.push(u); return { ok: false, json: async () => null }; });
  assert.strictEqual(await sb2.BotMirror.decision('PLTR-1'), null);
  assert.strictEqual(await sb2.BotMirror.decision('PLTR-1'), null);
  assert.strictEqual(n404.length, 2);                                                       // a miss is never cached
  // the receipt's section, with app.js's own code
  const { botDecisionHtml } = load(['botDecisionHtml'], { globals: { escapeHtml: s => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;') } });
  const h = botDecisionHtml(rec);
  assert.ok(h.includes("Decision log · the desk's record") && h.includes('recorded 2026-12-24 15:07 UTC · at the entry'), h.slice(0, 600));
  assert.ok(h.includes('CORE · conf 0.79') && h.includes('>opinion</span>') && h.includes('LONG horizon (~180 sessions, min hold 15)'));
  assert.ok(h.includes('trend +0.54') && h.includes('meanReversion -0.02') && h.includes("green leaned the trade's way, red against"));
  assert.ok(h.includes('price: <strong style="color:var(--ink)">208.55 USD</strong>') && h.includes('as of 2026-12-24 15:00 UTC') && h.includes('>model estimate</span>'));
  assert.ok(h.includes('confidence in the call - not a probability of winning'));
  assert.ok(h.includes('$893.45 · 0.84 % of the bankroll · risk 0.209 % · stop 25 % away') && h.includes('sized by: risk budget'), h);
  assert.ok(h.includes('entry 208.55 · stop 156.4125 · target — · min hold 15 sessions · planned exit by 2027-09-02 · long horizon') && !h.includes('as they stood'));
  assert.ok(h.includes('decided 2026-12-24 15:05 UTC · its quote 2026-12-24 15:00 UTC · Business Web as of 2026-12-24 14:22 UTC'));
  assert.ok(!h.includes('Against the market'));                                            // open: no review yet
  const x = botDecisionHtml(await sb.BotMirror.decision('XOM-1'));
  assert.ok(x.includes('the stock +0.60 % its way (the option +68.3 %) · SPY −1.55 % · XLE −0.47 % over 10 days'), x);
  assert.ok(x.includes('+2.15 pts vs SPY</strong> · +1.07 pts vs XLE - won and beat the market') && x.includes('validated: trend') && x.includes('misled by: meanReversion'));
  assert.ok(x.includes("later, from the trade's entry fields") && x.includes('as they stood when this record was first written'));
  assert.ok(botDecisionHtml(null).includes('No record for this trade yet'));
  assert.ok(botDecisionHtml(Object.assign({}, rec, { status: 'closed' })).includes("the review is added at the bot's next pass"));
  // wired into the receipt; the versions moved together
  const a = src('app.js');
  assert.ok(a.includes('<div id="bot-receipt-decision">') && a.includes('BM.decision(bet.id).then(rec => { if (decEl) decEl.innerHTML = botDecisionHtml(rec); })'));
  assert.ok(+((/var APP_JS_BUILD = '20260615z(\d+)'/.exec(a) || [])[1] || 0) >= 295 && /app\.js\?v=20260615z(29[5-9]|[3-9]\d\d)/.test(src('index.html')) && /var want = '20260615z(29[5-9]|[3-9]\d\d)'/.test(src('index.html')))   // z297 merge: z295 or a later build;
  assert.ok(+((src('index.html').match(/botmirror\.js\?v=20260615z(\d+)/) || [])[1] || 0) >= 295);   // z296 bumped botmirror.js
});

test('z296 the session minutes: the strip\'s Minutes button reads the day\'s file - who said what (VAL, VERA, the floor)', async () => {
  const vm = require('vm');
  const asked = [];
  const day = '2026-12-24';
  const L = [
    { t: '2026-12-24T15:07:29Z', who: 'VERA', kind: 'limits', text: 'limits: maxNew=6 maxPos=40 sizePct=3 reservePct=15 minScore=0.25' },
    { t: '2026-12-24T15:07:29Z', who: 'floor', kind: 'snapshot', text: 'market: NYSE open · Thu 2026-12-24 10:05 ET · closes 13:00 ET (early close)' },
    { t: '2026-12-24T15:07:29Z', who: 'VERA', kind: 'veto', ticker: 'HACK', text: 'risk: skip HACK long - cluster: moves with QLYS (+0.77), BUG (+0.99)' },
    { t: '2026-12-24T15:07:29Z', who: 'VAL', kind: 'take', ticker: 'PLTR', text: 'opened PLTR long shares · long · $893 (score 0.31)', ref: 'PLTR-2026-12-24-runner-1' },
    { t: '2026-12-24T15:35:13Z', who: 'VAL', kind: 'review', ticker: 'POOL', text: 'review POOL long · long (day 15 of ~180) → HOLD: signal faded to +0.24 <now>' }];
  const body = L.map(x => JSON.stringify(x)).join('\n') + '\nnot json\n';
  const nodes = {};
  const mkEl = () => ({ style: {}, dataset: {}, innerHTML: '', listeners: [], addEventListener(k, f) { this.listeners.push(f); }, remove() { delete nodes.modal; } });
  const sb = { console, Date, JSON, Math, String, Number, Array, Object, Promise, isFinite, Set, Map, Intl,
    localStorage: { getItem: () => null, setItem() {}, removeItem() {} },
    document: { getElementById: id => (id === 'bot-minutes-modal' ? nodes.modal || null : null), createElement: () => (nodes.modal = mkEl()),
                body: { appendChild() {} }, querySelector: () => null, querySelectorAll: () => [], addEventListener() {}, hidden: false },
    setTimeout: () => 0, clearTimeout() {}, setInterval: () => 0, clearInterval() {},
    fetch: async u => { asked.push(u); return u.includes(`/TRAPP2-BOT/main/data/floor/minutes/${day}.jsonl`) ? { ok: true, text: async () => body } : { ok: false, text: async () => '' }; } };
  sb.window = sb;
  vm.createContext(sb);
  vm.runInContext(src('botmirror.js'), sb);
  const rows = await sb.BotMirror.fetchMinutes(day);
  assert.strictEqual(rows.length, 5);                                                       // the bad line is left out
  await sb.BotMirror.fetchMinutes(day);
  assert.strictEqual(asked.length, 1);                                                      // kept 2 minutes
  const h = sb.BotMirror.minutesHtml(day, rows, '');
  assert.ok(h.includes('data-minutes-day="2026-12-23"') && h.includes('data-minutes-day="2026-12-25"') && h.includes('>all 5</button>'));
  assert.ok(h.includes('>VAL 2</button>') && h.includes('>VERA 2</button>') && h.includes('>the floor 1</button>'));
  assert.ok(h.includes('10:07 AM') && h.includes('>FLOOR</span>') && h.includes('risk: skip HACK long') && h.includes('[PLTR-2026-12-24-runner-1]'));
  assert.ok(h.includes('&lt;now&gt;') && !h.includes('<now>'));                              // the bot's words, escaped
  const v = sb.BotMirror.minutesHtml(day, rows, 'VERA');
  assert.ok(v.includes('limits: maxNew=6') && v.includes('risk: skip HACK') && !v.includes('opened PLTR') && !v.includes('market: NYSE'));
  assert.ok(sb.BotMirror.minutesHtml('2026-12-26', null, '').includes('No minutes for 2026-12-26'));
  assert.ok(sb.BotMirror.minutesHtml(day, rows, 'floor').includes('market: NYSE open'));
  // the modal: opens on the day asked, then the VERA chip and the day before
  const got = await sb.BotMirror.showMinutes(day, 'VERA');
  assert.strictEqual(got.length, 5);
  assert.ok(nodes.modal.innerHTML.includes('Session minutes') && nodes.modal.innerHTML.includes('risk: skip HACK') && !nodes.modal.innerHTML.includes('opened PLTR'));
  assert.strictEqual(await sb.BotMirror.showMinutes('2026-12-23'), null);                     // no file that day
  assert.ok(nodes.modal.innerHTML.includes('No minutes for 2026-12-23'));
  // the strip's button; the version moved
  assert.ok(src('botmirror.js').includes("${btn('Minutes', 'BotMirror.showMinutes()')}${btn('Refresh', \"BotMirror.sync('button')\")}"));
  assert.ok(+((src('index.html').match(/botmirror\.js\?v=20260615z(\d+)/) || [])[1] || 0) >= 296);
});


// ------------------------------------------------------------------------------------------------ z297 ---
// Claude Duet (main channel), 12-25 - TRAPP2-FIRM STATUS §1r entry 82. His 12-23 2153 ET list (Posted on 12-24, ticker box
// SPY) read '0 call(s)': no line has '$', 'PT' or a verb, so z246 saw each firm as a passing mention.
const SPX_LIST = () => fs.readFileSync(path.join(ROOT, 'tests/fixtures/analyst_targets_spx_2027.txt'), 'utf8');
test('Z297 a list of index targets - one call per line on ^GSPC, by 2027-12-31; header skipped; a range on its midpoint, two desks of one bank as two calls', () => {
  const A = analystSandbox();
  // with both rules off (z246's behaviour): 14 calls - the range has no target, the two desk pairs fold
  const r = plain(A.parse(SPX_LIST(), { postedAt: '2026-12-24', ticker: 'SPY', rangeRule: 'none', desksApart: false }));
  assert.strictEqual(r.calls.length, 14);
  assert.ok(r.calls.every(c => c.ticker === '^GSPC' && c.tickerAsWritten === 'SPY' && c.horizon === '2027-12-31' && c.action === 'target' && c.date === '2026-12-24'));
  const by = Object.fromEntries(r.calls.map(c => [c.firm, c.target]));
  assert.deepStrictEqual([by['Deutsche Bank'], by['Goldman Sachs'], by['Oppenheimer'], by['Societe Generale'], by['Seaport Research Partners'], by['Citi'], by['Jefferies'], by['Bank of America'], by['J.P. Morgan']],
    [9000, 8700, 8550, 8500, 8400, 8300, 8200, 7800, 7700]);
  assert.ok(r.warnings.some(w => /Wells Fargo Investment Institute: a range \(8200-8400\)/.test(w)));
  // the default since Collin's 12-25 1212 ET 'Both yes' (midpoint, desks apart): his 16 calls
  const r2 = plain(A.parse(SPX_LIST(), { postedAt: '2026-12-24', ticker: 'SPY' }));
  assert.strictEqual(r2.calls.length, 16);
  const wfi = r2.calls.find(c => c.desk === 'Wells Fargo Investment Institute');
  assert.deepStrictEqual([wfi.target, wfi.targetLow, wfi.targetHigh, wfi.targetFrom], [8300, 8200, 8400, 'range midpoint']);
  assert.deepStrictEqual(r2.calls.filter(c => c.firm === 'UBS').map(c => [c.desk, c.target]), [[null, 8900], ['UBS Global Wealth Management', 8200]]);
  // same targets from different firms are not duplicates
  assert.strictEqual(r2.calls.filter(c => c.target === 8700).length, 3);
});
test('Z297 list-line pieces - year end = last weekday, a month, a real SPY price stays SPY, a year is never a target', () => {
  const A = analystSandbox();
  assert.strictEqual(A.lastWeekday(2027, 12), '2027-12-31');           // a Friday
  assert.strictEqual(A.lastWeekday(2022, 12), '2022-12-30');           // Dec 31 2022 was a Saturday
  assert.deepStrictEqual(plain(A.horizonIn('YE 2027')), { year: 2027, month: 12 });
  assert.deepStrictEqual(plain(A.horizonIn('June 2027 target')), { year: 2027, month: 6 });
  assert.strictEqual(A.indexTicker('SPY', 9000), '^GSPC');
  assert.strictEqual(A.indexTicker('SPY', 735), 'SPY');
  assert.deepStrictEqual(plain(A.listTarget(' 2027 8,700')), { target: 8700, low: null, high: null });
  assert.strictEqual(A.listTarget(' points to strength'), null);
  // a call still with a verb reads as before (z246's $MU list: 15)
  assert.strictEqual(A.parse(MU_LIST(), { postedAt: '2026-12-19' }).calls.length, 15);
  // the record keeps the horizon, desk and range; a target call leans by the price that day at Add (probability.js)
  const ap = plain(A.toAppCall(plain(A.parse(SPX_LIST(), { postedAt: '2026-12-24', ticker: 'SPY', rangeRule: 'midpoint', desksApart: true })).calls.find(c => c.desk === 'Wells Fargo Investment Institute'), { postedAt: '2026-12-24' }));
  assert.deepStrictEqual([ap.ticker, ap.horizon, ap.targetLow, ap.targetHigh, ap.leanFromTarget], ['^GSPC', '2027-12-31', 8200, 8400, true]);
  assert.ok(/by 2027-12-31/.test(ap.note));
  assert.ok(src('pages/probability.js').includes("a.direction = a.target > a.priceAtCall ? 'bullish'"));
});
test('Z297 thesis reader - "under $100" is a below thesis even when the stock is already under; settled on the close', () => {
  const { thesisDirectionWords, thesisFromParsedPost } = load(['thesisDirectionWords', 'thesisFromParsedPost']);
  assert.deepStrictEqual(thesisDirectionWords('$CRWv under $100 by year end 2027'), { direction: 'below', word: 'under', stay: false });
  assert.strictEqual(thesisDirectionWords('NVDA stays above $250 through June').direction, 'above');
  assert.ok(thesisDirectionWords('NVDA stays above $250 through June').stay);
  assert.strictEqual(thesisDirectionWords('TSLA over 500 by March').direction, 'above');
  assert.strictEqual(thesisDirectionWords('$AAPL to the moon, $300').direction, null);  // no level word: sentiment decides
  // his 12-23 2208 ET paste: neutral sentiment, CRWV at $55.74
  const parsed = { primaryTicker: 'CRWV', priceTarget: 100, sentiment: { label: 'neutral' }, horizon: { targetDate: '2027-12-31T21:00:00Z' },
    entryPrice: 55.74, text: '$CRWv under $100 by year end 2027', postedAt: '2026-12-23' };
  const t = thesisFromParsedPost(parsed).thesis;
  assert.deepStrictEqual([t.ticker, t.direction, t.strike, t.settle, t.directionFrom], ['CRWV', 'below', 100, 'close', 'the words "under"']);
  // a bearish post with no level word still goes by sentiment, and a not-yet-true thesis keeps the touch rule
  const t2 = thesisFromParsedPost(Object.assign({}, parsed, { text: 'CRWV is going to $100', sentiment: { label: 'bullish' } })).thesis;
  assert.deepStrictEqual([t2.direction, t2.settle, t2.directionFrom], ['above', 'touch', 'sentiment']);
  // the archive skips the touch loop for a close-settled thesis; the card says it holds now
  const page = src('pages/probability.js');
  assert.ok(page.includes("for (const snap of (t.settle === 'close' ? [] : snapshots))"));
  assert.ok(page.includes('holds now · price'));
  assert.ok(src('app.js').includes("document.getElementById('prob-import-dir')?.addEventListener('change'"));
});


// ------------------------------------------------------------------------------------------------ z298 ---
// Claude Duet (main channel), 12-25 - the 12-24 daily check (TRAPP2-FIRM STATUS §1r entry 85).
test('Z298 SR-85 a ticker with no shares cancels the last ticker\'s Monte Carlo and empties the valuation', () => {
  const els = {};
  const el = id => (els[id] = els[id] || { id, textContent: 'OLD', innerHTML: 'OLD', style: { color: 'x' }, className: 'sub pos', width: 10, height: 10, getContext: () => ({ clearRect: () => { els[id].cleared = true; } }) });
  const timers = [];
  const globals = {
    state: { inputs: null, stock: null, results: {}, mcResults: null, mcTimer: null },
    document: { getElementById: el },
    setTimeout: (fn) => { timers.push({ fn, live: true }); return timers.length; },
    clearTimeout: (h) => { if (h && timers[h - 1]) timers[h - 1].live = false; },
    performance: { now: () => 0 },
    dcfValue: () => ({ perShare: 89 }), relativeValue: () => ({ blended: 60 }), capmJustified: () => ({ perShare: 50 }),
    costOfEquity: () => ({}), wacc: () => 0.08, monteCarlo: () => [80, 89, 95], renderMonteCarlo: () => { globals.mcDrawn = (globals.mcDrawn || 0) + 1; },
    renderResults: () => {}, renderProjection: () => {}, escapeHtml: s => s, renderDcfCashNote: () => {},
  };
  const { recalculate } = load(['clearMonteCarlo', 'clearValuationView', 'recalculate'], { globals });   // z314: the Monte Carlo part is its own function
  const S = globals.state;
  // 7203.T: a valuation with a Monte Carlo pending
  S.stock = { ticker: '7203.T' }; S.inputs = { sharesOutstanding: 1.3e10, currentPrice: 21.94, ticker: '7203.T' };
  recalculate();
  assert.strictEqual(timers.filter(t => t.live).length, 1);
  // switch to SOL-USD (no shares) before it fires: the run is cancelled, nothing of Toyota's stays
  S.stock = { ticker: 'SOL-USD' }; S.inputs = { sharesOutstanding: null, currentPrice: 124.5, ticker: 'SOL-USD' };
  recalculate();
  assert.strictEqual(timers.filter(t => t.live).length, 0);
  for (const t of timers) t.fn();                                     // even a stray timer lands nowhere
  assert.ok(!globals.mcDrawn);
  assert.strictEqual(S.mcResults, null);                              // z319: a summary or nothing
  assert.deepStrictEqual(S.results, {});
  assert.strictEqual(els['v-fair'].textContent, '—');
  assert.strictEqual(els['v-mos'].textContent, '—');
  assert.ok(/SOL-USD has no shares outstanding/.test(els['v-fair-sub'].textContent));
  assert.ok(/no shares outstanding/.test(els['methods'].innerHTML));
  assert.ok(els['mc-canvas'].cleared);
  // the page's other readers don't trip on the emptied results
  const { getBlendedFairValue } = load(['getBlendedFairValue'], { globals });
  assert.strictEqual(getBlendedFairValue(), null);
  assert.ok(extract('renderResults').includes("if (!(blended && price)) {"));
});
test('Z298 SR-86 the TA chart prints a foreign listing in its own currency (yen), not with a dollar sign', () => {
  const ta = src('tachart.js');
  const m = /function localCcy\(T\) \{[\s\S]*?\n  \}\n/.exec(ta);
  assert.ok(m, 'localCcy in tachart.js');
  const localCcy = new Function('CCY_SYMBOL', '_tickerLocalCurrency', m[0] + '\nreturn localCcy;')(
    { JPY: '¥', KRW: '₩' }, t => ({ T: 'JPY', KS: 'KRW' })[(String(t).match(/\.([A-Z]+)$/) || [])[1]] || null);
  assert.deepStrictEqual(localCcy('7203.T'), { code: 'JPY', sym: '¥' });
  assert.deepStrictEqual(localCcy('005930.KS'), { code: 'KRW', sym: '₩' });
  assert.strictEqual(localCcy('AAPL'), null);
  assert.ok(ta.includes("if (LOCAL) { const a = Math.abs(v);") && ta.includes('LOCAL = U ? null : localCcy(T);'));
  assert.ok(/tachart\.js\?v=20260615z(29[89]|3\d\d)/.test(src('index.html')));   // z365: or a later build
});
test('Z298 SR-88 the Food & Agriculture chain names Ingredion by its own ticker (INGR), not Inter Parfums (IPAR)', () => {
  const a = src('app.js');
  assert.ok(a.includes("{ ticker: 'INGR', role: 'Ingredion — starches/sweeteners'"));
  assert.ok(!/ticker: 'IPAR', role: 'Ingredion/.test(a));
});


// ------------------------------------------------------------------------------------------------ z299 ---
// Claude Duet (main channel), 12-25 - STATUS §1r entry 81. Contract fixtures written by TRAPP2-ANALYTICS z299 transitions.py
// on its own FRED copies (Baa - 10y, 10y - 3m, the 10-year), run once at 2026-09-30 and again at 12-24.
test('Z299 richer prediction tables - new families and horizons, independent outcomes, the record by horizon', () => {
  const vm = require('vm');
  const sb = { window: {}, console, document: { readyState: 'complete', getElementById: () => null, addEventListener() {} } };
  vm.createContext(sb);
  vm.runInContext(src('whatnext.js'), sb);
  const W = sb.window.WhatNext;
  const tr = JSON.parse(fs.readFileSync(path.join(ROOT, 'tests/fixtures/transitions_z299_sample.json'), 'utf8'));
  const sc = JSON.parse(fs.readFileSync(path.join(ROOT, 'tests/fixtures/scorecard_z299_sample.json'), 'utf8'));
  assert.deepStrictEqual(Object.keys(tr.families).sort(), ['credit.baa', 'rates.10y', 'rates.curve']);
  const h = W.html(tr, sc);
  for (const label of ["Baa corporate spread band", 'Yield curve band', '10-year yield, its move']) assert.ok(h.includes(label), label);
  assert.ok(h.includes('From here · 21 sessions on') && h.includes('From here · 63 sessions on'), 'a month and a quarter');
  // a 63-session test counts every 63rd window as independent
  const wf = tr.families['credit.baa'].horizons['63'].walkForward;
  assert.ok(h.includes(`${wf.independent} of them independent`));
  // the record by horizon, with the hit rate's 95 % interval, and the month-by-month line
  assert.ok(/1-step: 2 made · 1 resolved · hit 100% \(95 %: 21%-100%\)/.test(h), 'by horizon with its interval');
  assert.ok(h.includes('hit rate by month resolved: 2026-12'), 'the history line');
  // a thin test says so
  const thin = JSON.parse(JSON.stringify(tr));
  thin.families['credit.baa'].horizons['63'].walkForward = Object.assign({}, wf, { independent: 12, thin: true });
  assert.ok(W.html(thin, sc).includes('12 of them independent - <span style="color:var(--amber)">too few to lean on</span>'));
  assert.ok(/whatnext\.js\?v=20260615z(299|3\d\d)"/.test(src('index.html')));   // z306: z299 or later
});


// ------------------------------------------------------------------------------------------------ z300 ---
// Claude Duet (main channel), 12-25 - STATUS §1r entry 82's addition (Collin 12-23 2157 ET: "add names and keep a log").
function fakeBackend() {
  const db = { firms: [], analysts: [], analyst_firm_tenure: [], analyst_calls: [] };
  let nextId = 1, tick = 0;   // tick: every insert one second after the last - Date.now() could give two rows the same time
  const fetch = async (url, opt) => {
    const u = new URL(url), table = u.pathname.split('/').pop();
    if (opt && opt.method === 'POST') {
      const rows = JSON.parse(opt.body);
      const out = [];
      for (const r0 of rows) {
        const r = Object.assign({ added_at: new Date(Date.UTC(2026, 11, 25, 12) + (++tick) * 1000).toISOString() }, r0);
        if (table === 'analysts' || table === 'analyst_firm_tenure') r.id = nextId++;
        if (r.id != null && db[table].some(x => x.id === r.id)) continue;   // ignore-duplicates, insert-only
        db[table].push(r); out.push(r);
      }
      return { ok: true, status: 201, json: async () => out };
    }
    let rows = db[table].slice();
    const ab = u.searchParams.get('added_by');
    if (ab && ab.startsWith('like.')) { const p = ab.slice(5).replace('*', ''); rows = rows.filter(x => String(x.added_by || '').startsWith(p)); }
    return { ok: true, status: 200, json: async () => rows };
  };
  return { db, deps: { url: 'https://port.example', signedIn: true, fetch, headers: { apikey: 'k' } } };
}
test('Z300 a hand-logged call reaches analyst_calls with its firm (Bank of America, SPY, 12-18 - the one call that never did)', async () => {
  const A = analystSandbox();
  const { db, deps } = fakeBackend();
  assert.strictEqual(A.firmFor('Bank of America').id, 'bank-of-america');
  assert.strictEqual(A.firmFor('BofA').id, 'bank-of-america');
  assert.deepStrictEqual(plain(A.firmFor('Fundstrat')), { id: 'fundstrat', name: 'Fundstrat', tier: null, kind: null, country: null, ticker: null, aliases: [], home: null, isNew: true });
  // the record as 'Log a call' saved it on 12-19 (analytics_kv call:SPY-2026-12-18-…): no firmId
  const hand = { id: 'SPY-2026-12-18-1797693406265', source: 'Bank of America', ticker: 'SPY', direction: 'bullish', date: '2026-12-18', note: 'Triggered buy for stocks', priceAtCall: 727.39 };
  const r = await A.pushToBackend([hand, { id: 'x', source: 'Me', ticker: '' }], deps);
  assert.deepStrictEqual(plain(r), { sent: 1, held: 0, why: null });   // z305: + held (index calls waiting for the backend)
  assert.strictEqual(db.analyst_calls[0].firm_id, 'bank-of-america');
  assert.strictEqual(db.analyst_calls[0].ticker, 'SPY');
  // the page now sends hand-logged calls and gives a new one its firm
  const page = src('pages/probability.js');
  assert.ok(page.includes("firmId: firm ? firm.id : null") && page.includes('AC.pushToBackend([call])'));
  assert.ok(page.includes("loadCalls().filter(c => c.ticker && (c.firmId || (c.source && String(c.source).toLowerCase() !== 'me')))"));
});
test('Z300 add a firm (a desk too) or an analyst - insert-only, the reader knows the new name, the log lists who added what', async () => {
  const A = analystSandbox();
  const { db, deps } = fakeBackend();
  // a desk of a bank, as its own firm record (the desk rule for calls is still Collin's - this only adds the name)
  let r = plain(await A.addName({ kind: 'firm', name: 'Wells Fargo Investment Institute', aliases: ['WFII', ' '] }, deps));
  assert.deepStrictEqual(r, { sent: true, why: null, firmId: 'wells-fargo-investment-institute' });
  assert.deepStrictEqual(plain(db.firms[0].aliases), ['WFII']);
  assert.strictEqual(db.firms[0].added_by, 'app ' + A.version);   // z305: the build that added it
  // a name already on the list is not added twice
  r = plain(await A.addName({ kind: 'firm', name: 'BofA' }, deps));
  assert.strictEqual(r.sent, false);
  assert.ok(/already on the list/.test(r.why));
  // the reader now finds the new firm by its alias
  const p = plain(A.parse('WFII raises $SPY target to $800', { postedAt: '2026-12-24' }));
  assert.strictEqual(p.calls[0].firmId, 'wells-fargo-investment-institute');
  // an analyst at a firm: the analyst row + a dated tenure row
  r = plain(await A.addName({ kind: 'analyst', name: 'Savita Subramanian', firmId: 'bank-of-america', since: '2026-12-25' }, deps));
  assert.strictEqual(r.sent, true);
  assert.deepStrictEqual([db.analysts[0].name, db.analyst_firm_tenure[0].firm_id, db.analyst_firm_tenure[0].started_on], ['Savita Subramanian', 'bank-of-america', '2026-12-25']);
  // not signed in: nothing is sent
  assert.strictEqual((await A.addName({ kind: 'firm', name: 'Fundstrat' }, Object.assign({}, deps, { signedIn: false }))).sent, false);
  // the log: newest first, firms added from the app (not the z246 seed) and analysts with their firm
  db.firms.push({ id: 'ubs', name: 'UBS', added_by: 'postgres (seed z246)', added_at: '2026-12-22T09:50:00Z' });
  const log = plain(await A.namesLog(deps));
  assert.strictEqual(log.why, null);
  assert.deepStrictEqual(log.rows.map(x => [x.kind, x.name, x.firmId]), [['analyst', 'Savita Subramanian', 'bank-of-america'], ['firm', 'Wells Fargo Investment Institute', 'wells-fargo-investment-institute']]);
  // firms another device added join the list
  db.firms.push({ id: 'fundstrat', name: 'Fundstrat', aliases: ['Fundstrat Global'], added_by: 'app z300', added_at: '2026-12-25T12:00:00Z' });
  assert.strictEqual(await A.loadBackendFirms(deps), 1);
  assert.strictEqual(A.firmFor('Fundstrat Global').id, 'fundstrat');
  assert.ok(src('pages/probability.js').includes('_namesCard()') && src('pages/probability.js').includes('_wireNames(host)'));
});

const only = process.argv[2];
let ok = 0, fail = 0;
// ------------------------------------------------------------------- z301-z305 (Claude Duet, 12-25) ---
test('Z301 SR-86 Toyota: no CAPM value from negative free cash flow; the 52-week range from daily closes; an unknown range stays empty', async () => {
  const { capmJustified } = load(['capmJustified'], { globals: { costOfEquity: () => ({ coe: 0.08 }) } });
  const neg = capmJustified({ fcf: -1.2e12, sharesOutstanding: 1.3e10, terminalGrowth: 2 });
  assert.strictEqual(neg.perShare, null);                       // was -$41.12 on the site (12-24 check)
  assert.ok(/negative/.test(neg.why));
  const pos = capmJustified({ fcf: 1.3e10, sharesOutstanding: 1e9, terminalGrowth: 2 });
  near(pos.perShare, 13 * 1.02 / 0.06, 1e-9, 'a positive FCF keeps the perpetuity');
  assert.strictEqual(pos.why, undefined);
  // daily closes in yen; a close older than a year is left out; $ at 1/156
  const rows = [];
  const d0 = Date.UTC(2025, 11, 1);
  for (let k = 0; k < 400; k++) {
    const t = new Date(d0 + k * 864e5), wd = t.getUTCDay();
    if (wd === 0 || wd === 6) continue;
    rows.push({ d: t.toISOString().slice(0, 10), c: 3000 + (k % 50) * 10 });
  }
  rows.push({ d: '2025-12-10', c: 9000 });                       // outside the year to 12-25: ignored
  rows.sort((a, b) => (a.d < b.d ? -1 : 1));
  const { range52FromDaily, fill52wFromBook } = load(['range52FromDaily', '_rangeWithToday', 'fill52wFromBook'], { globals: { window: {} } });
  const r = range52FromDaily(rows, 1 / 156, '2026-12-25');
  near(r.high, 3490 / 156, 1e-9, 'high'); near(r.low, 3000 / 156, 1e-9, 'low');
  assert.strictEqual(range52FromDaily(rows.slice(0, 3), 1, '2026-12-25'), null);
  // the stock after _valuationToUsd: $21.94, rate 1/156; the price chart's history in yen fills the range
  const toyota = { ticker: '7203.T', price: 21.94, _fxRate: 1 / 156, high52: null, low52: null };
  const hist = rows.filter(x => x.d >= '2025-12-25').map(x => ({ date: x.d, close: x.c }));
  assert.strictEqual(await fill52wFromBook(toyota, hist), true);
  assert.ok(toyota.high52 > 21 && toyota.high52 < 23 && toyota.low52 > 19 && toyota.low52 < 20, `${toyota.low52}-${toyota.high52}`);
  // a history that already arrived in dollars is taken as it stands; one nowhere near the price is not a range
  const usd = { ticker: '7203.T', price: 21.94, _fxRate: 1 / 156 };
  assert.strictEqual(await fill52wFromBook(usd, hist.map(x => ({ date: x.date, close: x.close / 156 }))), true);
  near(usd.high52, 3490 / 156, 1e-9, 'dollar history');
  assert.strictEqual(await fill52wFromBook({ ticker: 'X', price: 21.94, _fxRate: 1 }, hist.map(x => ({ date: x.date, close: x.close * 1000 }))), false);
  // a reported range is never replaced
  const rep = { ticker: 'AAPL', price: 250, high52: 260, low52: 170 };
  assert.strictEqual(await fill52wFromBook(rep, hist), false);
  assert.strictEqual(rep.high52, 260);
  // the screen: an unknown 52-week figure is an empty box 'not known' and a dash on the card, never $0.00
  const app = src('app.js');
  assert.ok(app.includes(`const unknown52 = (key === 'high52' || key === 'low52') && !(v > 0);`) && app.includes(`placeholder="not known"`));
  assert.ok(app.includes(`\${merged.high52 > 0 ? fmt$(merged.high52) : '—'}`) && app.includes(`\${merged.low52 > 0 ? fmt$(merged.low52) : '—'}`));
  assert.ok(app.includes('fill52wFromBook(stock, h)') && app.includes('fill52wFromBook(stock).then'));
  assert.ok(app.includes('${capm.why ? `<strong>No value:</strong> ${capm.why}<br>` : \'\'}'));
});
test('Z302 SR-89 the bet tag shows the planned days (never "nulld"); the footer names the first bet when it comes before the recorded start', () => {
  const { betHorizonDaysTag, botFirstBetDate, botStartLabel } = load(['betHorizonDaysTag', 'botFirstBetDate', 'botStartLabel']);
  // PLTR 12-24 in the BOT mirror: horizonType core, horizonDays null, horizonDaysPlanned 180
  assert.strictEqual(betHorizonDaysTag({ horizonType: 'core', horizonDays: null, horizonDaysPlanned: '180' }), ' (180d)');
  assert.strictEqual(betHorizonDaysTag({ horizonType: 'swing', horizonDays: '10' }), ' (10d)');
  assert.strictEqual(betHorizonDaysTag({ horizonType: 'swing', horizonDays: null }), '');
  assert.strictEqual(betHorizonDaysTag({ horizonType: 'core', horizonDays: 'abc' }), '');
  assert.strictEqual(botFirstBetDate([{ entryDate: '2026-06-22T14:00:00Z' }, { entryDate: '2026-06-12' }, { entryDate: '' }]), '2026-06-12');
  assert.strictEqual(botFirstBetDate([]), null);
  const lab = botStartLabel({ startedAt: '2026-06-22T10:00:00Z', firstBetAt: '2026-06-12' });
  assert.ok(lab.startsWith('2026-06-12, the first bet') && lab.includes('2026-06-22'), lab);
  assert.strictEqual(botStartLabel({ startedAt: '2026-06-22', firstBetAt: '2026-06-25' }), '2026-06-22');
  assert.strictEqual(botStartLabel({ startedAt: null, firstBetAt: null }), 'not yet started');
  const app = src('app.js');
  assert.ok(app.includes('b.horizonType + betHorizonDaysTag(b)') && !app.includes(`b.horizonType + ' (' + b.horizonDays + 'd)'`));
  assert.ok(app.includes('from the day the bot started (${botStartLabel(perf)}).'));
  assert.ok(app.includes('firstBetAt: botFirstBetDate(bot.bets)'));
});
test('Z303 SR-87 Enter on a complete ticker (7203.T) runs it; a partial one still takes the suggestion first', () => {
  const { enterAcceptsSuggestion } = load(['enterAcceptsSuggestion'], { globals: { TERMINAL_FUNCTIONS: { GP: {}, DES: {} } } });
  const book = [{ ticker: '7203.T' }, { ticker: 'TSLA' }, { ticker: 'TSM' }];
  assert.strictEqual(enterAcceptsSuggestion('7203.T', '7203.T', book), false);   // the 12-24 check: nothing happened
  assert.strictEqual(enterAcceptsSuggestion('7203.t', 'OTHER', book), false);    // an exact book ticker
  assert.strictEqual(enterAcceptsSuggestion('GP', 'GP', []), false);             // an exact mnemonic
  assert.strictEqual(enterAcceptsSuggestion('TS', 'TSLA', book), true);          // partial: fill in TSLA first
  assert.strictEqual(enterAcceptsSuggestion('PL=F GP', 'GP', []), false);        // two words run as before
  assert.ok(src('app.js').includes("enterAcceptsSuggestion(cmdInput.value, selKey, (state.stockbook && state.stockbook.rows) || [])"));
});
test('Z304 adding a thesis on the phone: + Add a thesis and Paste a call sit on the Theses tab, with or without theses', () => {
  const { _addThesisBar } = load(['_addThesisBar'], { file: 'pages/probability.js' });
  const bar = _addThesisBar();
  assert.ok(bar.includes('data-addthesis="form">+ Add a thesis</button>') && bar.includes('data-addthesis="paste">Paste a call</button>'));
  const page = src('pages/probability.js');
  assert.ok(page.includes('grid.innerHTML = _subNav + _addThesisBar();'));                                        // no theses yet
  assert.ok(page.includes('grid.innerHTML = _subNav + _addThesisBar() + summaryHtml + activeCardsHtml + archivedHtml;'));
  assert.ok(page.includes("if (typeof openThesisModal === 'function') openThesisModal();") && page.includes("document.getElementById('prob-import-text')"));
  assert.ok(page.includes('min-height:44px'));                                                                    // a thumb-sized target
  assert.ok(src('index.html').includes('Tap <strong>+ Add a thesis</strong> just above'));
});
test('Z305 analyst calls keep horizon, desk, range and the symbol as written; before the migration the rest still goes and index calls wait', async () => {
  const calls = [
    { firmId: 'bank-of-america', source: 'Bank of America', ticker: '^GSPC', tickerAsWritten: 'SPY', target: 7500, targetLow: 7400, targetHigh: 7600,
      horizon: '2027-12-31', desk: 'BofA Global Research', date: '2026-12-20', direction: 'bullish', action: null },
    { firmId: 'bank-of-america', source: 'Bank of America', ticker: 'MU', target: 150, date: '2026-12-20', direction: 'bullish', action: 'raise' },
  ];
  // before z305 is applied: the backend refuses the new columns and the ^ symbol (HTTP 400), as PostgREST does
  const A = analystSandbox();
  const { db, deps } = fakeBackend();
  const f0 = deps.fetch;
  let refused = 0;
  deps.fetch = async (url, opt) => {
    if (/analyst_calls/.test(url) && opt && opt.method === 'POST') {
      const rows = JSON.parse(opt.body);
      if (rows.some(r => 'horizon' in r || /^\^/.test(r.ticker))) { refused++; return { ok: false, status: 400, json: async () => ({}) }; }
    }
    return f0(url, opt);
  };
  const r1 = await A.pushToBackend(calls, deps);
  assert.strictEqual(r1.sent, 1); assert.strictEqual(r1.held, 1); assert.ok(/1 index call \(\^GSPC\) wait/.test(r1.why), r1.why);
  assert.deepStrictEqual(db.analyst_calls.map(r => r.ticker), ['MU']);
  assert.ok(!('horizon' in db.analyst_calls[0]));
  const r2 = await A.pushToBackend(calls, deps);                 // the next Sync: straight to the plain send, no new refusal
  assert.strictEqual(refused, 1); assert.strictEqual(r2.held, 1);
  // after z305 is applied: everything goes, with the new fields
  const B = analystSandbox();
  const fb = fakeBackend();
  const r3 = await B.pushToBackend(calls, fb.deps);
  assert.deepStrictEqual(plain(r3), { sent: 2, held: 0, why: null });
  const spx = fb.db.analyst_calls.find(r => r.ticker === '^GSPC');
  assert.deepStrictEqual([spx.horizon, spx.desk, spx.target, spx.target_low, spx.target_high, spx.ticker_as_written],
    ['2027-12-31', 'BofA Global Research', 7500, 7400, 7600, 'SPY']);
  assert.ok(/^z3\d\d$/.test(B.version) && B.version >= 'z305', B.version);   // z307: z305 or a later build
});
// Claude Duet (main channel), 12-26 - z307 range calls (TRAPP2-FIRM STATUS §1r entry 97). Collin 12-26 1024 ET: "It should still
// be considered a call, they're saying price of gold will stay within these two prices". Fixture: the text of his screenshot
// (unusual_whales on X, 12-26 10:01 - a third-party post).
const UBS_METALS = () => fs.readFileSync(path.join(ROOT, 'tests/fixtures/analyst_range_ubs_metals.txt'), 'utf8');
// the live analyst_calls checks (read 12-26 from Supabase PORT + ANALYTICS), so a row the app sends is one the table takes
function liveCallRowOk(r) {
  const acts = ['upgrade', 'downgrade', 'initiate', 'raise', 'cut', 'reiterate', 'affirm', 'maintain'];
  return (r.action == null || acts.includes(r.action)) && ['bullish', 'bearish', 'neutral'].includes(r.direction)
    && /^\^?[A-Z0-9][A-Z0-9.=-]{0,14}$/.test(r.ticker) && (r.target == null || r.target > 0)
    && (r.target_low == null || r.target_low > 0) && (r.target_high == null || r.target_high > 0)
    && (r.target_low == null || r.target_high == null || r.target_low <= r.target_high) && r.id.length >= 3 && r.id.length <= 200;
}
test('Z307 range calls - UBS gold $3,500-$6,000 and silver $50-$120 in 2027 are two range calls; a target written as a range stays a target', () => {
  const A = analystSandbox();
  const r = plain(A.parse(UBS_METALS(), { postedAt: '2026-12-26' }));
  assert.deepStrictEqual(r.warnings, []);
  assert.deepStrictEqual(r.calls.map(c => [c.kind, c.firm, c.ticker, c.targetLow, c.targetHigh, c.target, c.action, c.direction, c.periodStart, c.horizon]), [
    ['range', 'UBS', 'GC=F', 3500, 6000, null, null, 'neutral', '2027-01-01', '2027-12-31'],
    ['range', 'UBS', 'SI=F', 50, 120, null, null, 'neutral', '2027-01-01', '2027-12-31'],   // "Its range for silver": UBS, 2027 from the line before
  ]);
  assert.strictEqual(r.calls[1].firmFrom, 'the line before');
  const app = r.calls.map(c => plain(A.toAppCall(c, { postedAt: '2026-12-26' })));
  assert.deepStrictEqual(app.map(a => a.id), ['GC=F-2026-12-26-ubs-range-3500-6000', 'SI=F-2026-12-26-ubs-range-50-120']);
  assert.ok(app[0].kind === 'range' && app[0].rangeRule === 'close' && app[0].note.includes('stays $3,500-$6,000') && app[0].note.includes('2027-01-01 to 2027-12-31'));
  // the wording decides: z297's list line is still one target on its midpoint; a price target range stays a target
  const wf = plain(A.parse('Wells Fargo Investment Institute 8,200-8,400', { postedAt: '2026-12-24', ticker: 'SPY' })).calls[0];
  assert.deepStrictEqual([wf.kind, wf.target, wf.targetLow, wf.targetHigh], [undefined, 8300, 8200, 8400]);
  assert.ok(plain(A.parse('Goldman sets $NVDA price target range of $200-$220', { postedAt: '2026-12-26' })).calls.every(c => c.kind !== 'range'));
  assert.strictEqual(A.rangeCallIn('sees $NVDA between 2026 and 2027'), null);           // two years, not a band
  // an index band by a month: from the post date; S&P 500 levels on ^GSPC
  const jp = plain(A.parse('JPMorgan sees the S&P 500 trading between 6,800 and 8,000 by June 2027', { postedAt: '2026-12-26' })).calls[0];
  assert.deepStrictEqual([jp.kind, jp.ticker, jp.periodStart, jp.horizon], ['range', '^GSPC', '2026-12-26', '2027-06-30']);
  // no period in the text: a year from the post date, and a warning says so
  const br = plain(A.parse('Citi sees Brent in a $60-$80 range', { postedAt: '2026-12-26' }));
  assert.deepStrictEqual([br.calls[0].ticker, br.calls[0].periodStart, br.calls[0].horizon], ['BZ=F', '2026-12-26', '2027-12-26']);
  assert.ok(/no period in the text/.test(br.warnings.join(' ')));
  // a range call is only the same call as a range call with the same band
  assert.ok(A.sameCall(r.calls[0], Object.assign({}, r.calls[0], { date: '2026-12-29' })));
  assert.ok(!A.sameCall(r.calls[0], Object.assign({}, r.calls[0], { targetHigh: 6500 })));
  assert.ok(!A.sameCall(r.calls[0], { firmId: 'ubs', ticker: 'GC=F', target: null, date: '2026-12-26' }));
  assert.ok(A.version >= 'z307', A.version);   // z307 or a later build (z309 merged in)
});
test('Z307 range call scoring - lost on the first close outside the band, won when the period ends inside; edges count as inside', () => {
  const { rangeCallOutcome } = load(['rangeCallOutcome']);
  const call = { kind: 'range', targetLow: 3500, targetHigh: 6000, periodStart: '2027-01-01', horizon: '2027-12-31', date: '2026-12-26' };
  const s = [['2026-12-24', 7000], ['2027-01-04', 4400], ['2027-03-01', 6000], ['2027-06-01', 5900]];   // Dec 24 is before the period
  let o = rangeCallOutcome(call, s, '2026-12-28');
  assert.deepStrictEqual([o.status, o.win], ['not started', null]);
  o = rangeCallOutcome(call, s, '2027-07-01');
  assert.deepStrictEqual([o.status, o.win, o.sessions, o.lastClose], ['inside so far', null, 3, 5900]);   // $6,000 on the edge is inside
  o = rangeCallOutcome(call, s.concat([{ date: '2027-07-02', close: 6000.5 }]), '2027-07-10');
  assert.deepStrictEqual([o.status, o.win, o.brokeOn, o.brokeAt, o.side], ['broken', false, '2027-07-02', 6000.5, 'above']);
  // today's ticks are not a close yet
  assert.strictEqual(rangeCallOutcome(call, s.concat([['2027-07-02', 3400]]), '2027-07-02').status, 'inside so far');
  // over: held with a close near the end; with the last close months before the end, not settled
  assert.deepStrictEqual([rangeCallOutcome(call, s.concat([['2027-12-31', 4100]]), '2028-01-03').status, rangeCallOutcome(call, s.concat([['2027-12-31', 4100]]), '2028-01-03').win], ['held', true]);
  assert.strictEqual(rangeCallOutcome(call, s, '2028-01-03').status, 'no prices to the end');
  // closes after the period's end are not counted
  assert.strictEqual(rangeCallOutcome(call, s.concat([['2027-12-31', 4100], ['2028-01-02', 9000]]), '2028-01-05').win, true);
  // rule 'end': only the close at the period's end counts
  const end = Object.assign({}, call, { rangeRule: 'end' });
  const wild = s.concat([['2027-07-02', 7000], ['2027-12-31', 5000]]);
  assert.deepStrictEqual([rangeCallOutcome(end, wild, '2027-08-01').status, rangeCallOutcome(end, wild, '2028-01-03').win], ['outside now', true]);
  assert.strictEqual(rangeCallOutcome(call, wild, '2028-01-03').win, false);
});
test('Z307 a settled range call counts as a win or a loss on the scorecard, with no return; the average uses returns only', () => {
  const hist = { 'GC=F': [['2025-01-02', 2650], ['2025-06-02', 3300], ['2025-12-31', 4300]], 'SI=F': [['2025-01-02', 29], ['2025-12-31', 71]], MU: [['2025-01-02', 100], ['2025-12-31', 110]] };
  const L = load(['_callPriceAt', 'rangeCallOutcome', 'scoreCall', 'callsScorecard', 'callOutcome', '_callCloses'], { globals: { getHistoryForTicker: t => (hist[t] || []).map(([date, close]) => ({ date, close })), getStockbookRow: () => null } });
  const calls = [
    { id: 'g', kind: 'range', ticker: 'GC=F', targetLow: 2500, targetHigh: 4500, periodStart: '2025-01-01', horizon: '2025-12-31', date: '2024-12-20', direction: 'neutral' },   // held
    { id: 's', kind: 'range', ticker: 'SI=F', targetLow: 25, targetHigh: 40, periodStart: '2025-01-01', horizon: '2025-12-31', date: '2024-12-20', direction: 'neutral' },      // broke above $40
    { id: 'm', ticker: 'MU', direction: 'bullish', date: '2025-01-02' },
  ];
  const g = L.scoreCall(calls[0]), sv = L.scoreCall(calls[1]);
  assert.deepStrictEqual([g.win, g.retPct, g.range.status], [true, null, 'held']);
  assert.deepStrictEqual([sv.win, sv.range.status, sv.range.brokeOn, sv.range.side], [false, 'broken', '2025-12-31', 'above']);
  const sc = L.callsScorecard(calls, 'all');
  // z330: MU's undated Buy is open (+10 % since), not a win - two settled calls, one open
  assert.deepStrictEqual([sc.n, sc.wins, sc.losses, sc.winRate, sc.avgReturn, sc.pending, sc.open, sc.openAvgReturn], [2, 1, 1, 50, null, 1, 1, 10]);
});
test('Z307 a range call goes to the backend as one row the live table takes: its band, no target, no action', async () => {
  const A = analystSandbox();
  const r = plain(A.parse(UBS_METALS(), { postedAt: '2026-12-26' }));
  const app = r.calls.map(c => A.toAppCall(c, { postedAt: '2026-12-26' }));
  const { db, deps } = fakeBackend();
  const out = plain(await A.pushToBackend(app, deps));
  assert.deepStrictEqual(out, { sent: 2, held: 0, why: null });
  const g = db.analyst_calls.find(x => x.ticker === 'GC=F');
  assert.deepStrictEqual([g.id, g.firm_id, g.target, g.action, g.direction, g.target_low, g.target_high, g.horizon, g.call_date],
    ['ubs|GC=F|2026-12-26|3500-6000|range', 'ubs', null, null, 'neutral', 3500, 6000, '2027-12-31', '2026-12-26']);
  assert.ok(db.analyst_calls.every(liveCallRowOk), JSON.stringify(db.analyst_calls.map(x => [x.id, x.action, x.ticker])));
  // sent twice: still two rows (insert-only, the same id)
  await A.pushToBackend(app, deps);
  assert.strictEqual(db.analyst_calls.length, 2);
});
// Claude Duet (main channel), 12-25 - Collin's 1236 ET pick "Sector predictions". Contract fixture written by TRAPP2-ANALYTICS
// z306 transitions.py on the TRAPP2 book's daily closes (eleven sector ETFs + SPY, to 2026-12-24).
test('Z306 sectors against the S&P 500 - one table: today against SPY, the odds a month on, whether that test beats the base rates', () => {
  const vm = require('vm');
  const sb = { window: {}, console, document: { readyState: 'complete', getElementById: () => null, addEventListener() {} } };
  vm.createContext(sb);
  vm.runInContext(src('whatnext.js'), sb);
  const W = sb.window.WhatNext;
  assert.strictEqual(W.version, 'z306');
  const tr = JSON.parse(fs.readFileSync(path.join(ROOT, 'tests/fixtures/transitions_z306_sample.json'), 'utf8'));
  assert.strictEqual(Object.keys(tr.families).filter(n => n.startsWith('sector.')).length, 11);
  const h = W.html(tr, null);
  assert.ok(h.includes('Sectors against the S&amp;P 500') && h.includes('(to 2026-12-24)'));
  assert.ok(!h.includes('Technology (XLK) vs the S&amp;P 500'), 'no eleven family cards');
  // best relative month first: Communication Services +9.7 %, then Technology +3.6 %; Staples last at -5.9 %
  const order = [...h.matchAll(/<td style="padding:3px 6px">([^<]+) <span style="color:var\(--ink-faint\)">(XL[A-Z]+)<\/span>/g)].map(m => m[2]);
  assert.deepStrictEqual(order.slice(0, 2), ['XLC', 'XLK']);
  assert.strictEqual(order[order.length - 1], 'XLP');
  assert.ok(h.includes('<b style="color:var(--pos)">Leading</b> +9.7%') && h.includes('<b style="color:var(--neg)">Lagging</b> -5.9%'));
  const k = tr.families['sector.XLK'].horizons['21'];
  assert.ok(h.includes(`${Math.round(k.fromHere.dist.leading * 100)}% · ${Math.round(k.fromHere.dist.lagging * 100)}%`));
  assert.ok(h.includes('<span style="color:var(--pos)">beats</span> the base rates') && h.includes('no better than the base rates'));
  // the other families still draw as cards beside it; labels escaped
  const evil = JSON.parse(JSON.stringify(tr));
  evil.families['sector.XLK'].sector = '<img src=x onerror=alert(1)>';
  assert.ok(!W.html(evil, null).includes('<img src=x'));
  assert.strictEqual(W.sectorTable({}), '');
  assert.ok(src('index.html').includes('whatnext.js?v=20260615z306'));
});
// Claude Duet (main channel), 12-26 - Collin's 1100 ET ask "Please add Saudi riyal exchange rate in currencies". The rate is the
// IMF's representative rate (TRAPP2-ANALYTICS z310 fx_official.py); Yahoo's daily closes for the pegged riyal read 3.62-3.79.
const Z310_FIRST = () => /\nconst FX_OFFICIAL_FIRST = \{[\s\S]*?\n\};\n/.exec(src('app.js'))[0];
const Z310_OFF = { latestDate: '2026-12-24', fetchedAt: Date.now(), rates: {
  EUR: { usdPer: 1.0449, date: '2026-12-24', fixedAt: '2026-12-24T13:15:00Z' },
  SAR: { usdPer: 0.2666666667, date: '2026-12-24', fixedAt: '2026-12-24T09:00:00Z', prev: { date: '2026-12-23', perUsd: 3.75 } } } };
test('Z310 Saudi riyal - its central bank rate goes before any quote; the 3.75 peg until it is read; the others keep the newer-wins rule', () => {
  const { fxRatePick, _fxOfficialSlim } = load(['fxRatePick', '_fxOfficialSlim'], { pre: Z310_FIRST() + 'const loadFxRatesCache = () => null, loadFxOfficial = () => null;' });
  // a newer live quote of 3.6375 (Yahoo's 12-24 close) is not used
  const live = { updatedAt: '2026-12-26T16:00:00Z', rates: { SAR: { usdPer: 1 / 3.6375 }, EUR: { usdPer: 1.0451 } } };
  const p = fxRatePick('SAR', live, Z310_OFF);
  near(p.usdPer, 1 / 3.75, 1e-9); assert.strictEqual(p.src, 'Saudi Central Bank rate (IMF) 2026-12-24');
  assert.strictEqual(fxRatePick('EUR', live, Z310_OFF).src, 'TRAPP2-1 rates.json');
  const peg = fxRatePick('sar', live, { rates: {} });
  near(peg.usdPer, 1 / 3.75, 1e-12); assert.strictEqual(peg.src, 'the 3.75 peg');
  // the browser's copy keeps the day before; a currency without one stays as z251 stores it
  const slim = _fxOfficialSlim({ rates: { SAR: Object.assign({ perUsd: 3.75, pair: 'USDSAR=X' }, Z310_OFF.rates.SAR), EUR: Z310_OFF.rates.EUR } });
  assert.deepStrictEqual(plain(slim.rates.SAR.prev), { date: '2026-12-23', perUsd: 3.75 });
  assert.ok(!('prev' in slim.rates.EUR));
  // the hard-coded table agrees with the peg
  assert.ok(src('app.js').includes('SAR: 1 / 3.75,'));
});
test('Z310 Saudi riyal - a Stock Book row like the other pairs: Currencies tab, USD/SAR 3.7500, change against the day before, never converted', async () => {
  const names = ['officialFxRows', 'withOfficialFxRows', 'sheetNum', 'sheetStr', 'fxPairQuote', 'fmtFxRate', 'fmtRowPrice', 'rowUnitKind', 'ensureRowNormalized'];
  const deps = names.filter(n => { try { extract(n); return true; } catch (e) { return false; } });
  assert.deepStrictEqual(deps, names);
  let asked = 0, store = Z310_OFF, file = Z310_OFF;
  const F = load(names, { pre: Z310_FIRST() + "const NEAR_PARITY_CCY = new Set(['EUR', 'USD', 'CHF', 'GBP', 'CAD', 'AUD']); function _restoreLocalRow() { throw new Error('converted'); } function normalizeRowToUSD() { throw new Error('converted'); } const US_INDEX_PATTERN = /^\\^/; const _isCnIndexCode = () => false; const fmt$ = v => '$' + v;",
    globals: { loadFxOfficial: () => store, fetchFxOfficialFile: async () => { asked++; return file; } } });
  const book = () => ({ headers: ['ticker', 'price'], rows: [{ ticker: 'SAR', price: '22.10', sector: 'Financials' }, { ticker: 'USDJPY=X', price: '157.2', sector: 'Currencies' }] });
  let s = await F.withOfficialFxRows(book());
  assert.strictEqual(asked, 0, 'a fresh copy is not asked for again');
  assert.deepStrictEqual(s.rows.map(r => r.ticker), ['SAR', 'USDJPY=X', 'USDSAR=X'], 'Saratoga Investment (SAR) stays its own row');
  assert.strictEqual(s.rows[0].price, '22.10');
  const r = s.rows[2];
  assert.ok(s.headers.includes('sector') && s.headers.includes('changepct'));
  assert.deepStrictEqual([r.sector, r.name, r.currency, r.date], ['Currencies', 'USD/SAR', 'SAR', '2026-12-24']);
  assert.strictEqual(F.sheetNum(r, 'price'), 3.75); assert.strictEqual(F.sheetNum(r, 'closeyest'), 3.75);
  assert.strictEqual(F.sheetNum(r, 'changepct'), 0); assert.strictEqual(r.rate_source, 'Saudi Central Bank rate (IMF), 2026-12-24');
  const row = { ticker: 'USDSAR=X', sector: 'Currencies', currency: 'SAR', price: 3.75 };
  assert.strictEqual(F.rowUnitKind(row), 'fx'); F.ensureRowNormalized(row); assert.strictEqual(row.price, 3.75);
  assert.strictEqual(F.fmtRowPrice(row, 3.75), '3.7500 SAR');
  // a change, should the peg ever move: against the reported day before
  const moved = F.officialFxRows({ rates: { SAR: { usdPer: 1 / 3.8, date: '2027-01-04', prev: { date: '2027-01-03', perUsd: 3.75 } } } })[0];
  assert.deepStrictEqual([moved.price, moved.change, moved.changepct], ['3.8', '0.05', '1.3333']);
  // a book that lists it one day: one row, at the official rate
  const b2 = book(); b2.rows.push({ ticker: 'USDSAR=X', price: '3.6375', exchange: 'CCY' });
  s = await F.withOfficialFxRows(b2);
  const own = s.rows.filter(x => x.ticker === 'USDSAR=X');
  assert.strictEqual(own.length, 1); assert.deepStrictEqual([own[0].price, own[0].exchange], ['3.75', 'CCY']);
  // before the first official file: the peg, and it says so; a refused read never costs the books their rows
  store = null; file = null;
  s = await F.withOfficialFxRows(book());
  assert.strictEqual(asked, 1); assert.deepStrictEqual([s.rows[2].price, s.rows[2].changepct], ['3.75', '']);
  assert.ok(/peg/.test(s.rows[2].rate_source));
  assert.strictEqual(await F.withOfficialFxRows(null), null);
  // both ways out of the book loader add it
  const f = extract('fetchSheetData');
  assert.ok(f.includes('return withOfficialFxRows(tagBookPrices(urls[0], await fetchAnyDataSource(urls[0])));') && f.includes('return withOfficialFxRows({'));
  assert.ok(/PRIMED_REFERENCE_TICKERS = \[[\s\S]*?'USDSAR=X'[\s\S]*?\];/.test(src('app.js')));
});
test('Z310 Saudi riyal - its history is the official series in every chart, and the Units picker lists it by name', async () => {
  const { _histBases } = load(['_histBases'], { pre: Z310_FIRST() + "const GH_RAW = 'R'; const FX_OFFICIAL_HIST = 'R/TRAPP2-ANALYTICS/main/data/fx/history/'; const _histBookGet = () => null; const window = {};" });
  assert.deepStrictEqual(_histBases('USDSAR=X'), ['R/TRAPP2-ANALYTICS/main/data/fx/history/']);
  assert.strictEqual(_histBases('USDJPY=X')[0], 'R/TRAPP2-1/main/data/history/');
  // charts.js: the same file, read as closes; nothing else is asked for
  const asked = [];
  const vm = require('vm');
  const el = () => ({ style: {}, classList: { add() {}, remove() {} }, appendChild() {}, setAttribute() {}, addEventListener() {} });
  const sb = { console, setTimeout, clearTimeout, location: { search: '' }, navigator: {}, localStorage: { getItem: () => null, setItem() {} },
    document: { readyState: 'complete', getElementById: () => null, querySelector: () => null, querySelectorAll: () => [], createElement: el, head: el(), body: el(), addEventListener() {} },
    fetch: async u => { asked.push(String(u)); return { ok: true, status: 200, json: async () => ({ ticker: 'USDSAR=X', src: 'IMF', history: [['2026-12-23', 3.75], ['2026-12-24', 3.75], ['bad', 1], ['2026-12-25', 0]] }) }; } };
  sb.window = sb; sb.addEventListener = () => {};
  vm.createContext(sb);
  vm.runInContext(Z310_FIRST() + src('charts.js'), sb);
  const h = await sb.VChart.fetchDaily('USDSAR=X');
  assert.deepStrictEqual(plain(h), [{ d: '2026-12-23', c: 3.75 }, { d: '2026-12-24', c: 3.75 }]);
  assert.strictEqual(asked.length, 1); assert.ok(/\/TRAPP2-ANALYTICS\/main\/data\/fx\/history\/USDSAR(=|%3D)X\.json/.test(asked[0]), asked[0]);
  // units per riyal for the converted charts: 1 / 3.75 from that one series
  const { fxHistoryUsdPer } = load(['fxHistoryUsdPer'], { pre: Z310_FIRST() + 'const _fxHistCache = {};',
    globals: { window: { VChart: { fetchDaily: async t => (t === 'USDSAR=X' ? Array.from({ length: 30 }, (_, i) => ({ d: `2026-11-${String(i + 1).padStart(2, '0')}`, c: 3.75 })) : [{ d: 'x', c: 99 }]) } } } });
  const u = await fxHistoryUsdPer('SAR');
  assert.strictEqual(u.length, 30); near(u[0].v, 1 / 3.75, 1e-12);
  assert.ok(src('numeraire.js').includes("SAR: 'Saudi riyal'"));
  for (const f of ['app.js', 'charts.js', 'numeraire.js']) assert.ok(new RegExp(f.replace('.', '\\.') + '\\?v=20260615z(31\\d|3[2-9]\\d|[4-9]\\d\\d)').test(src('index.html')), f);
});

// ------------------------------------------------------------------------------- z319 (Claude Duet, 12-26) ---
// Collin's "Fix those four": the Monte Carlo that dropped its high runs (SR-140) and kept the last ticker's card (SR-119),
// the yield curve that stopped at Dec 22 (SR-103), the missing 'last saved price' label (SR-92), 'Health Care' (SR-107).
const MC_FNS = ['costOfEquity', 'wacc', 'dcfCashFlow', 'dcfValue', 'fallbackDcf', 'monteCarlo', 'mcSummary', 'boxMuller', 'mcCount', 'mcAtText', 'mcRangeText', 'mcStatusText', 'mcWithheldText', 'mcMethodCard', 'deltaTag'];
function seededMath(seed) {                                     // the shipped code draws from Math.random: a fixed sequence for the tests
  const M = Object.create(Math); let s = seed >>> 0;
  M.random = () => { s = (s + 0x6D2B79F5) >>> 0; let t = s; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
  return M;
}
const mcLoad = (seed = 7) => load(MC_FNS, { pre: `const MC_MIN_IN_RANGE = 0.5; const fmt$ = v => v == null || !isFinite(v) ? '—' : Math.abs(v) >= 1e9 ? '$' + (v / 1e9).toFixed(2) + 'B' : '$' + v.toFixed(2);`, globals: { Math: seededMath(seed) } });
const MC_BASE = { riskFreeRate: 4.5, matureERP: 5.5, domesticCRP: 0, foreignRevenuePct: 30, foreignCRP: 1.5, preTaxCostOfDebt: 6, taxRate: 21, growthYears: 10,
  terminalGrowth: 2.5, expectedInflation: 2.5, operatingMargin: 15, granularity: 'annual', growthVol: 3, marginVol: 2, discountVol: 1.5 };
// 2222.SR in dollars: price $7.01, 52-week high $7.46, beta -0.03, 26 % first-year growth; cash flow set so its DCF reads the page's $58
const ARAMCO = { ...MC_BASE, currentPrice: 7.01, high52: 7.46, low52: 6.05, beta: -0.03, growthRate: 26, fcf: 92.1e9, revenue: 460e9, sharesOutstanding: 242e9, marketCap: 1.696e12, totalDebt: 88e9, cash: 60e9 };
const PLAIN = { ...MC_BASE, currentPrice: 100, high52: 120, low52: 80, beta: 1, growthRate: 6, fcf: 5e9, revenue: 60e9, sharesOutstanding: 1e9, marketCap: 1e11, totalDebt: 1e10, cash: 5e9 };

test('Z319 SR-140 Aramco: the runs over the cap are counted and there is no percentage - never "100% undervalued" on 47 of 10,000', () => {
  const f = mcLoad();
  const mc = f.monteCarlo(ARAMCO, 10000);
  assert.strictEqual(mc.inRange + mc.high + mc.low + mc.noValue, 10000, 'every run is accounted for');
  assert.ok(mc.high > 9500 && mc.inRange < 500, JSON.stringify([mc.inRange, mc.high, mc.low]));
  assert.ok(!mc.ok && mc.median === null && mc.mean === null && mc.probUnder === null);
  const c = f.mcMethodCard(mc, 7.01, ARAMCO), all = c.sub + c.value + c.delta + c.detail;
  assert.strictEqual(c.value, '—');
  assert.ok(/no percentage: too few runs in range/.test(c.delta) && !/P\(undervalued\)/.test(all) && !/100\.0%/.test(all));
  assert.ok(all.includes(`Only ${mc.inRange} of 10,000 runs landed in $1.51 – $22.38 (a quarter of the 52-week low to three times the 52-week high); ${mc.high.toLocaleString('en-US')} came out above it.`), all);
  assert.ok(all.includes('beta -0.03, year-1 growth 26.0%, free cash flow $92.10B'), 'it names the inputs to look at');
  assert.ok(f.mcStatusText(mc).startsWith(`10,000 simulations · ${mc.inRange} in range, ${mc.high.toLocaleString('en-US')} above it`));
});

test('Z319 SR-140 a company whose runs all land in range reads exactly as before (same draws: median, band, percentage, mean)', () => {
  const f = mcLoad(11), g = mcLoad(11);
  const mc = f.monteCarlo(PLAIN, 4000);
  // the code before z319: keep what is strictly inside, drop the rest
  const old = [], inp = { ...PLAIN }, mult = Math.max(0.5, Math.min(2.5, ((120 - 80) / 100) / 0.30));
  for (let k = 0; k < 4000; k++) {
    inp.growthRate = PLAIN.growthRate + g.boxMuller() * (3 * mult); inp.operatingMargin = Math.max(0, 15 + g.boxMuller() * (2 * mult));
    inp.beta = Math.max(0.1, 1 + g.boxMuller() * (1.5 * mult / 5));
    const v = g.dcfValue(inp).perShare; if (v > 20 && v < 360) old.push(v);
  }
  old.sort((a, b) => a - b);
  const pct = p => old[Math.min(Math.floor(old.length * p), old.length - 1)];
  assert.strictEqual(old.length, 4000, 'none dropped');
  assert.ok(mc.ok && mc.outside === 0 && mc.noValue === 0);
  assert.strictEqual(mc.median, pct(0.5)); assert.strictEqual(mc.at(0.05).v, pct(0.05)); assert.strictEqual(mc.at(0.95).v, pct(0.95));
  near(mc.probUnder, old.filter(v => v > 100).length / 4000, 1e-12); near(mc.mean, old.reduce((a, b) => a + b, 0) / 4000, 1e-9);
  const c = f.mcMethodCard(mc, 100, PLAIN);
  assert.strictEqual(c.sub, '4,000 simulations');
  assert.ok(/P\(undervalued\):<\/strong> \d+\.\d%/.test(c.detail) && !/fell outside/.test(c.detail));
  assert.strictEqual(f.mcStatusText(mc), '4,000 simulations, all in range');
});

test('Z319 SR-140 when the cap cuts part of the runs, the percentage and the ranks cover all of them, not the survivors', () => {
  const { mcSummary, mcAtText, mcMethodCard } = mcLoad();
  // 100 runs: 5 under the floor ($10), 65 at $11..$75, 30 over the cap ($80); price $40 -> above = $41..$75 + 30 = 65
  const values = Array.from({ length: 65 }, (_, k) => 11 + k);
  const mc = mcSummary({ n: 100, values, low: 5, high: 30, above: values.filter(v => v > 40).length + 30, cap: 80, floor: 10, from52: true });
  assert.ok(mc.ok); assert.strictEqual(mc.usable, 100);
  assert.strictEqual(mc.probUnder, 0.65, 'the survivors alone said 35 / 65 = 54 %');
  assert.strictEqual(mc.median, values[45], 'the 51st of all 100 runs, not the middle survivor');
  assert.strictEqual(mcAtText(mc.at(0.95)), 'over $80.00'); assert.strictEqual(mcAtText(mc.at(0.01)), 'under $10.00');
  near(mc.mean, (values.reduce((a, b) => a + b, 0) + 30 * 80 + 5 * 10) / 100, 1e-9);
  const c = mcMethodCard(mc, 40, PLAIN);
  assert.ok(c.detail.includes('$11.00 – over $80.00') && c.detail.includes('65.0%') && c.detail.includes('35 runs fell outside $10.00 – $80.00'), c.detail);
  assert.strictEqual(c.sub, '100 simulations · 65 in range');
  // the line: under half in range, or a middle run beyond an edge -> no numbers at all
  assert.strictEqual(mcSummary({ n: 100, values: values.slice(0, 49), high: 51, above: 60, cap: 80, floor: 10 }).ok, false);
  assert.strictEqual(mcSummary({ n: 100, values: values.slice(0, 50), high: 50, above: 60, cap: 80, floor: 10 }).ok, false);
  assert.strictEqual(mcSummary({ n: 100, values: values.slice(0, 51), high: 49, above: 60, cap: 80, floor: 10 }).ok, true);
});

test('Z319 SR-140 a run with no finite value is not a low one; a fund with no cash flow or revenue is not simulated', () => {
  const f = mcLoad();
  // cheap debt drowning the equity: the discount rate falls under the 2.5 % growth rate
  const sunk = f.monteCarlo({ ...PLAIN, preTaxCostOfDebt: 0.5, totalDebt: 5e12, marketCap: 1e9 }, 500);
  assert.strictEqual(sunk.noValue, 500); assert.strictEqual(sunk.low, 0); assert.ok(!sunk.ok);
  assert.ok(/500 had no value \(discount rate at or below growth\)/.test(f.mcWithheldText(sunk, PLAIN)));
  const fund = f.monteCarlo({ ...PLAIN, fcf: 0, revenue: 0 }, 500);
  assert.strictEqual(fund.n, 0); assert.ok(!fund.ok);
  const c = f.mcMethodCard(fund, 100, PLAIN);
  assert.ok(c.value === '—' && c.sub === 'Not run' && /no positive free cash flow and no revenue on file/.test(c.detail));
  // no 52-week range: the bounds are 0 to 20 times the price, and the text says so
  const no52 = f.monteCarlo({ ...ARAMCO, high52: 0, low52: 0, currentPrice: 1 }, 500);
  assert.ok(/\$0 – \$20\.00 \(up to 20 times the price\)/.test(f.mcRangeText(no52)));
});

test('Z319 SR-119 the Monte Carlo card is redrawn when its run lands, and a new ticker starts empty - not with the last one\'s result', () => {
  const timers = [], seen = [];
  const globals = {
    state: { inputs: null, stock: null, results: {}, mcResults: null, mcTimer: null },
    document: { getElementById: () => ({ textContent: '' }) }, performance: { now: () => 0 },
    setTimeout: fn => { timers.push(fn); return timers.length; }, clearTimeout: h => { if (h) timers[h - 1] = () => {}; },
    dcfValue: () => ({}), relativeValue: () => ({}), capmJustified: () => ({}), costOfEquity: () => ({}), wacc: () => 0.08,
    monteCarlo: i => ({ run: i.ticker }), mcStatusText: () => 'x', renderMonteCarlo: () => {}, renderProjection: () => {}, renderDcfCashNote: () => {},
    renderResults: () => seen.push([globals.state.stock.ticker, globals.state.mcResults && globals.state.mcResults.run]),
  };
  const { recalculate } = load(['clearValuationView', 'recalculate'], { globals });
  const go = t => { globals.state.stock = { ticker: t }; globals.state.inputs = { sharesOutstanding: 1, currentPrice: 1, ticker: t }; recalculate(); };
  go('COST'); timers[timers.length - 1]();
  go('XLE');
  assert.deepStrictEqual(seen, [['COST', null], ['COST', 'COST'], ['XLE', null]], 'XLE never shows COST\'s run');
  timers[timers.length - 1]();
  assert.deepStrictEqual(seen[3], ['XLE', 'XLE']);
  // the 52-week range that arrives after the first run (it sets the Monte Carlo's range) starts a new one
  assert.strictEqual((src('app.js').match(/try \{ renderSummary\(stock\); recalculate\(\); \} catch \(e\) \{\}/g) || []).length, 2);
});

test('Z319 SR-140 the distribution panel: too few runs clears the chart and says why; otherwise it draws the runs in range', () => {
  const f = mcLoad();
  const els = {}, calls = [];
  const ctx = new Proxy({}, { get: (o, k) => k in o ? o[k] : (...a) => { calls.push([k, ...a]); }, set: (o, k, v) => { o[k] = v; return true; } });
  const el = id => els[id] || (els[id] = { id, innerHTML: 'LAST TICKER', clientWidth: 600, clientHeight: 280, width: 1200, height: 280, getContext: () => ctx });
  const st = { inputs: ARAMCO, mcResults: f.monteCarlo(ARAMCO, 3000) };
  const { renderMonteCarlo } = load(['renderMonteCarlo', 'percentile', 'escapeHtml'], { globals: { state: st, document: { getElementById: el }, window: { devicePixelRatio: 1 }, renderValuationConfidenceAudit: () => {},
    mcWithheldText: f.mcWithheldText, mcAtText: f.mcAtText, mcCount: f.mcCount, mcRangeText: f.mcRangeText, fmt$: v => '$' + (+v).toFixed(2) } });
  renderMonteCarlo();
  assert.ok(calls.some(c => c[0] === 'clearRect') && !calls.some(c => c[0] === 'fillRect'), 'an empty chart');
  assert.ok(/No percentage/.test(els['mc-stats'].innerHTML) && /came out above it/.test(els['mc-stats'].innerHTML) && !/LAST TICKER|P\(undervalued\)/.test(els['mc-stats'].innerHTML));
  st.inputs = PLAIN; st.mcResults = f.monteCarlo({ ...PLAIN, high52: 58, low52: 42, currentPrice: 50 }, 3000);
  assert.ok(st.mcResults.ok && st.mcResults.outside > 0, 'a case with part of its runs outside');
  renderMonteCarlo();
  assert.ok(calls.filter(c => c[0] === 'fillRect').length === 60);
  assert.ok(/P\(undervalued\)/.test(els['mc-stats'].innerHTML) && /count in the ranks and the percentage/.test(els['mc-stats'].innerHTML));
});

test('Z319 SR-92 with the default source setting the books\' price is labelled as saved; a Google Sheet\'s live quote is not', async () => {
  const run = async (sources, pref = 'auto', quotes = {}) => {
    const { fetchSheetData, findSheetRow } = load(['fetchSheetData', 'tagBookPrices', 'isRawGitHubUrl', 'findSheetRow'], { globals: {
      getSheetUrls: () => Object.keys(sources), getSourcePref: () => pref, withOfficialFxRows: d => d, console: { log() {}, warn() {} },
      fetchAnyDataSource: async u => JSON.parse(JSON.stringify(sources[u])) } });
    const row = findSheetRow(await fetchSheetData(), 'COST');
    const { normalizeStock } = load(['isoCcy', 'normalizeStock', 'sheetNum', 'sheetStr', '_bookFraction', '_earliestIso'], { pre: 'const avNum = v => (v == null || !isFinite(+v)) ? null : +v; const DEFAULTS = { defaultBeta: 1 };', globals: { getHistoryForTicker: () => null } });
    return normalizeStock({ ticker: 'COST', sheetRow: row, sourcePref: pref, ...quotes });
  };
  const BOOK = 'https://raw.githubusercontent.com/TheMostLocal/TRAPP2/main/data/master.csv', SHEET = 'https://docs.google.com/spreadsheets/d/e/x/pub?output=csv';
  const book = { headers: ['ticker', 'price', 'fetched_at'], rows: [{ ticker: 'COST', price: '1051.810059', fetched_at: '2026-12-26T06:33:39+00:00' }] };
  const sheet = p => ({ headers: ['ticker', 'price'], rows: [{ ticker: 'COST', price: p, _tab: '0' }] });
  const { priceAsOf } = load(['priceAsOf'], { pre: 'const fmtNum = v => v.toFixed(2);' });
  for (const s of [await run({ [BOOK]: book }), await run({ [BOOK]: book, [BOOK + '#2']: { headers: ['ticker'], rows: [] } })]) {   // one source, and merged
    assert.strictEqual(s.price, 1051.810059); assert.strictEqual(s.priceSaved, true, 'the default setting takes the books first - this read "Sheet (live)"');
    assert.strictEqual(s.dataSource, "Books' last saved price");
    assert.ok(priceAsOf(s, Date.parse('2026-12-26T19:00:00Z')).text.startsWith('last saved price (books, not live) · pulled '));
  }
  // a live quote answered as well, but the setting put the books first: still saved, and the tooltip gives the quote
  const both = await run({ [BOOK]: book }, 'auto', { stooq: { close: 1049.5 } });
  assert.ok(both.priceSaved && /A live quote answered too: 1049\.50/.test(priceAsOf(both).title));
  // his own Google Sheet quoting live, with the book's row filling its gaps: not a saved price, and the book's time isn't its time
  const live = await run({ [SHEET]: sheet('1060.25'), [BOOK]: book });
  assert.strictEqual(live.price, 1060.25); assert.strictEqual(live.priceSaved, false); assert.strictEqual(live.priceSource, 'Sheet (live)');
  // the sheet has no price (#N/A): the book's fills in, and says so
  const gap = await run({ [SHEET]: sheet('#N/A'), [BOOK]: book });
  assert.strictEqual(gap.price, 1051.810059); assert.strictEqual(gap.priceSaved, true);
  assert.strictEqual(priceAsOf({ ...gap, _priceOverridden: true }).text, 'your price');
});

test('Z319 SR-107 the Market Wrap and Today\'s Trends say Healthcare, in names and sentences; a fund\'s own name stays', () => {
  const { sectorWords } = load(['sectorWords']);
  const w = sectorWords({ periods: { daily: { markets: [{ sym: 'XLV', name: 'Health Care', chg: 0.6 }],
    notable: ['Health Care: 7 straight higher closes (from Dec 16, 2026)'], bullets: ['Sectors: 11 of 11 up · best Health Care +1.21%'] } }, n: 3, x: null, ok: true });
  assert.deepStrictEqual(w.periods.daily, { markets: [{ sym: 'XLV', name: 'Healthcare', chg: 0.6 }], notable: ['Healthcare: 7 straight higher closes (from Dec 16, 2026)'], bullets: ['Sectors: 11 of 11 up · best Healthcare +1.21%'] });
  assert.ok(w.n === 3 && w.x === null && w.ok === true);
  assert.strictEqual(sectorWords('State Street Health Care Select Sector SPDR ETF'), 'State Street Health Care Select Sector SPDR ETF');
  assert.ok(src('wrap.js').includes("st.wrap = typeof sectorWords === 'function' ? sectorWords(w) : w;") && src('trends.js').includes("S.doc = typeof sectorWords === 'function' ? sectorWords(doc) : doc;"));
});

// the Treasury's table as published (home.treasury.gov, read 12-26), in the file's shape
const TSY_DOC = { tenors: ['1mo', '1.5mo', '2mo', '3mo', '4mo', '6mo', '1yr', '2yr', '3yr', '5yr', '7yr', '10yr', '20yr', '30yr'], rows: [
  ['2025-12-24', 3.8, null, 3.75, 3.7, 3.68, 3.6, 3.52, 3.5, 3.55, 3.7, 3.9, 4.15, 4.8, 4.82],
  ['2026-12-21', 4.31, 4.38, 4.45, 4.45, 4.54, 4.65, 4.76, 4.86, 4.86, 4.86, 4.93, 5.02, 5.44, 5.41],
  ['2026-12-22', 4.34, 4.41, 4.45, 4.45, 4.55, 4.65, 4.74, 4.85, 4.85, 4.86, 4.92, 5.02, 5.44, 5.41],
  ['2026-12-23', 4.35, 4.42, 4.46, 4.46, 4.57, 4.66, 4.75, 4.86, 4.86, 4.87, 4.93, 5.03, 5.45, 5.42],
  ['2026-12-24', 4.35, 4.44, 4.48, 4.46, 4.57, 4.66, 4.77, 4.85, 4.85, 4.86, 4.93, 5.04, 5.46, 5.43]] };
function curveLoad(names, { files = {}, now = '2026-12-26T19:30:00Z', fetched = [], more = {} } = {}) {
  const a = src('app.js');
  const cal = a.slice(a.indexOf('\nfunction _etParts('), a.indexOf('\nfunction marketSession('));       // the app's own market calendar
  class D extends Date { constructor(...x) { super(...(x.length ? x : [Date.parse(now)])); } static now() { return Date.parse(now); } }
  const srcs = a.slice(a.indexOf('\nconst CURVE_SOURCES = {'), a.indexOf('\n};', a.indexOf('\nconst CURVE_SOURCES = {')) + 3);
  return load(names, { pre: 'var _ET_PARTS_FMT = null;' + cal + srcs + "\nconst _tsyCurve = { rows: null, at: 0, pending: null }; const GH_RAW = 'https://raw.githubusercontent.com/TheMostLocal';", globals: { Date: D, console: { log() {}, warn() {} }, window: {},
    fetch: async u => { fetched.push(u); const k = Object.keys(files).find(x => u.includes(x)); return k ? { ok: true, json: async () => JSON.parse(JSON.stringify(files[k])) } : { ok: false, status: 404 }; }, ...more } });
}
test('Z319 SR-103 the yield curve is the Treasury\'s own, through Dec 24, and nothing else is fetched; the status gives its date and source', async () => {
  const fetched = [];
  const f = curveLoad(['curveDaysBehind', 'treasuryCurveRows', 'loadTreasuryCurve', 'fetchTreasuryYieldCurve', 'curveAsOfText', 'curveForCache'], { files: { 'TRAPP2-ANALYTICS/main/data/macro/treasury_curve.json': TSY_DOC }, fetched,
    more: { fetchGitHubYieldCurve: async () => { throw new Error('not needed'); }, fetchJsonWithProxies: async () => { throw new Error('not needed'); } } });
  const c = await f.fetchTreasuryYieldCurve();
  assert.strictEqual(c.source, 'treasury'); assert.strictEqual(fetched.length, 1);
  const last = c.rows[c.rows.length - 1];
  assert.strictEqual(last.date, '2026-12-24'); assert.strictEqual(last['10yr'], 5.04);
  assert.strictEqual(c.rows.find(r => r.date === '2026-12-22')['2mo'], 4.45, 'the Treasury\'s 2-month, not the halfway 4.39');
  assert.deepStrictEqual(f.curveAsOfText(c.rows, 'treasury', false), { late: false, text: 'As of Thu, Dec 24, 2026 · U.S. Treasury, daily par yields' });
  assert.deepStrictEqual(f.curveForCache(c.rows).map(r => r.date), ['2025-12-24', '2026-12-21', '2026-12-22', '2026-12-23', '2026-12-24'], 'the browser copy keeps the day a year back');
  // how late is late: weekends and holidays don't count, a session counts from 7 PM ET
  const at = (d, now) => f.curveDaysBehind(d, new Date(now));
  assert.strictEqual(at('2026-12-22', '2026-12-26T19:30:00Z'), 2);           // Dec 23 and 24; Christmas and the weekend don't count
  assert.strictEqual(at('2026-12-24', '2026-12-26T19:30:00Z'), 0);
  assert.strictEqual(at('2026-12-24', '2026-12-28T20:00:00Z'), 0);           // Monday 3 PM ET: not posted yet
  assert.strictEqual(at('2026-12-24', '2026-12-29T00:30:00Z'), 1);           // Monday 7:30 PM ET
});
test('Z319 SR-103 without the Treasury file the page falls back to FRED\'s copy, says so and says it is late; the 2-month bridge is marked', async () => {
  const obs = (id, v) => ({ observations: [{ date: '2026-12-21', value: v }, { date: '2026-12-22', value: v }] });
  const files = {}; for (const [id, v] of [['DGS1MO', 4.34], ['DGS3MO', 4.45], ['DGS2', 4.85], ['DGS10', 5.02]]) files[`/macro/${id}.json`] = obs(id, v);
  const a = src('app.js'), fy = a.slice(a.indexOf('\nconst FRED_YIELD_SERIES = {'), a.indexOf('\n};', a.indexOf('\nconst FRED_YIELD_SERIES = {')) + 3);
  const mk = extra => { const g = curveLoad(['curveDaysBehind', 'treasuryCurveRows', 'loadTreasuryCurve', 'fetchTreasuryYieldCurve', 'curveAsOfText'], { files: extra, more: {
    fetchGitHubYieldCurve: load(['fetchGitHubYieldCurve'], { pre: fy, globals: { resolveMacroBase: () => 'https://x/macro/', fetch: async u => { const k = Object.keys(files).find(x => u.endsWith(x)); return k ? { ok: true, json: async () => files[k] } : { ok: false }; } } }).fetchGitHubYieldCurve,
    fetchJsonWithProxies: async () => null, fetchFredYieldCurve: async () => null, fetchStooqYieldCurve: async () => null } }); return g; };
  const f = mk({}), c = await f.fetchTreasuryYieldCurve();
  assert.strictEqual(c.source, 'fred');
  const t = f.curveAsOfText(c.rows, c.source, false);
  assert.ok(t.late && t.text === "As of Tue, Dec 22, 2026 · FRED's copy of the Fed's H.15 release, which comes a business day later · 2 trading days behind", t.text);
  assert.deepStrictEqual(c.rows[1]._est, ['2mo']);
  assert.ok(extract('renderYieldCurveTable').includes("(today._est || []).includes(key) ? '≈ ' : ''"));
  // our Treasury job stuck for days: FRED's newer days are added, the Treasury's stand
  const old = { tenors: TSY_DOC.tenors, rows: [['2026-12-17', 4.31, 4.34, 4.44, 4.4, 4.52, 4.6, 4.73, 4.81, 4.81, 4.82, 4.89, 4.99, 5.41, 5.38]] };
  const m = await mk({ 'treasury_curve.json': old }).fetchTreasuryYieldCurve();
  assert.strictEqual(m.source, 'mixed'); assert.deepStrictEqual(m.rows.map(r => r.date), ['2026-12-17', '2026-12-21', '2026-12-22']);
  // the Bonds tab draws what came back, and keeps its source with the browser copy
  const lb = extract('loadBondsTab');
  assert.ok(lb.includes('setCurveStatus(ycStatus, yieldCurve, curve.source);') && lb.includes('curveSource: curve && curve.source') && lb.includes("cached.curveSource || 'fred', true"));
  assert.ok(extract('renderYieldCurveSvg').includes('findByDaysAgo(365) || yieldCurveData[0]'));
});
test('Z319 SR-103 Data > Yield curve and the Regime card end on the same day as the Bonds tab', async () => {
  const vm = require('vm');
  const fred = { observations: [{ date: '2026-12-21', value: 4.8 }, { date: '2026-12-22', value: 4.9 }] };
  const { treasuryCurveRows } = load(['treasuryCurveRows']);
  const sb = { console, Date, JSON, Math, String, Number, Array, Object, Promise, Map, Set, isFinite, setTimeout: () => 0, document: { addEventListener() {}, getElementById: () => null },
    fetch: async u => /\/macro\/(DGS\w+)\.json/.test(u) ? { ok: true, json: async () => JSON.parse(JSON.stringify(fred)) } : { ok: false, status: 404 },
    loadTreasuryCurve: async () => treasuryCurveRows(TSY_DOC) };
  sb.window = sb; vm.createContext(sb); vm.runInContext(src('datatab.js'), sb);
  const D = await sb.DataTab._curve.yieldDaily();
  assert.deepStrictEqual([...D.dates], ['2026-12-21', '2026-12-22', '2026-12-23', '2026-12-24']);
  assert.strictEqual(D.tsyFrom, '2026-12-23');
  assert.deepStrictEqual([...D.rows[3]], [4.35, 4.46, 4.66, 4.77, 4.85, 4.85, 4.86, 4.93, 5.04, 5.46, 5.43], 'Dec 24, 1M to 30Y, the Treasury\'s');
  assert.deepStrictEqual([...D.rows[1]], Array(11).fill(4.9), 'a day FRED has stays FRED\'s');
  assert.strictEqual((await sb.DataTab.curveSnapshot()).date, '2026-12-24');
  sb.loadTreasuryCurve = async () => null;                                  // the file missing: as before
  assert.deepStrictEqual([...(await sb.DataTab._curve.yieldDaily()).dates], ['2026-12-21', '2026-12-22']);
});

// ------------------------------------------------------------------------------- z309 (Claude Duet, 12-26) ---
test('Z309 (1) every visitor loads the books at start-up; the tape shows the backend tape\'s price when the book has none; DES waits for the books', () => {
  const app = src('app.js');
  assert.ok(!app.includes('if (getSheetUrls().length > 0) {\n  loadStockBook(false).catch(() => {});\n}'), 'no longer only for browsers that already had sources');
  assert.ok(app.includes("the bond ETFs read '—'. loadStockBook seeds the five books' public files, so it runs for all.\nloadStockBook(false).catch(() => {});")
         || app.includes('function _z313LoadBooksAtStart() { loadStockBook(false).catch(() => {}); }'));   // z313: the same load, after the script is read
  const { _tapePriceOf } = load(['_tapePriceOf'], { globals: { vTapePrice: t => (t === 'SPY' ? { price: 740.23, changePct: 0.4 } : null) } });
  assert.strictEqual(_tapePriceOf('SPY', { ticker: 'SPY', price: null }), 740.23);   // SR-76: a % and no price before
  assert.strictEqual(_tapePriceOf('SPY', { ticker: 'SPY', price: 741 }), 741);       // the book's row first
  assert.strictEqual(_tapePriceOf('XYZ', { ticker: 'XYZ', price: null }), null);
  assert.ok(app.includes('price: _tapePriceOf(ticker, row),') || app.includes('let price = _tapePriceOf(ticker, row);'));   // z311: the tape then falls back to the dated last close
  assert.ok(app.includes("if (!((state.stockbook && state.stockbook.rows) || []).length) { try { await loadStockBook(false); } catch (e) {} }"));
});
test('Z309 (2) analyst list calls save - a move the live table refuses ("target") goes as NULL, the call still goes', async () => {
  const A = analystSandbox();
  const { db, deps } = fakeBackend();
  const f0 = deps.fetch;
  const OK = new Set(['upgrade', 'downgrade', 'initiate', 'raise', 'cut', 'reiterate', 'affirm', 'maintain']);
  deps.fetch = async (url, opt) => {   // analyst_calls_action_check, as live (z246)
    if (/analyst_calls/.test(url) && opt && opt.method === 'POST' && JSON.parse(opt.body).some(r => r.action != null && !OK.has(r.action))) return { ok: false, status: 400, json: async () => ({}) };
    return f0(url, opt);
  };
  const calls = [
    { firmId: 'bank-of-america', source: 'Bank of America', ticker: '^GSPC', tickerAsWritten: 'SPY', target: 7100, horizon: '2027-12-31', date: '2026-12-23', direction: 'bullish', action: 'target' },
    { firmId: 'bank-of-america', source: 'Bank of America', ticker: 'MU', target: 150, date: '2026-12-20', direction: 'bullish', action: 'raise' },
  ];
  const r = await A.pushToBackend(calls, deps);
  assert.deepStrictEqual(plain(r), { sent: 2, held: 0, why: null });
  assert.deepStrictEqual(db.analyst_calls.map(x => [x.ticker, x.action]), [['^GSPC', null], ['MU', 'raise']]);
  assert.strictEqual(db.analyst_calls[0].id, 'bank-of-america|^GSPC|2026-12-23|7100|target');   // the id is unchanged
  assert.ok(+String(A.version).slice(1) >= 309, A.version);   // z326: z309 or a later build
});
test('Z309 (3) setup notes and the Review count show on the owner\'s device only', () => {
  let signed = false, token = '';
  const { isOwnerDevice } = load(['isOwnerDevice'], { globals: { portAuthSignedIn: () => signed, hasGitHubToken: () => !!token } });
  assert.strictEqual(isOwnerDevice(), false);
  token = 'x'; assert.strictEqual(isOwnerDevice(), true);
  token = ''; signed = true; assert.strictEqual(isOwnerDevice(), true);
  const app = src('app.js');
  assert.ok(app.includes("(isOwnerDevice() ? 'No description available. Run the FMPDATA Apps Script") && app.includes("'No description available for this ticker yet.'"));
  assert.ok(app.includes('This ticker has no price or 52-week range in the data yet.'));
  assert.ok(app.includes('if (!isOwnerDevice()) count = 0;'));
  assert.ok(app.includes("'No prices for these bond ETFs have loaded yet.'"));
  const credit = src('credit.js');
  assert.ok(credit.includes("isOwnerDevice()) ? 'TRACE breadth (FINRA): not connected. Add the free FINRA API credentials") && credit.includes("'TRACE breadth (FINRA): not available yet.'"));
});
test('Z309 (4) small fixes - ordinals, one Healthcare, the clock in New York time, a blank hold is no hold', () => {
  const credit = src('credit.js');
  const line = credit.split('\n').find(l => l.includes('const ordinal = n =>'));
  const ordinal = new Function(line.trim().replace(/^const ordinal = /, 'return ').replace(/;$/, ''))();
  assert.deepStrictEqual([1, 2, 3, 4, 11, 12, 13, 21, 22, 23, 82, 83, 100, 101, 111].map(ordinal),
    ['1st', '2nd', '3rd', '4th', '11th', '12th', '13th', '21st', '22nd', '23rd', '82nd', '83rd', '100th', '101st', '111th']);
  assert.ok(!/\+ 'th'|\}th percentile/.test(credit));
  const { normalizeSectorName } = load(['normalizeSectorName']);
  assert.deepStrictEqual(['Health Care', 'HEALTH CARE', 'healthcare', 'Consumer Defensive'].map(normalizeSectorName), ['Healthcare', 'Healthcare', 'Healthcare', 'Consumer Defensive']);
  const app = src('app.js');
  const fmtLine = app.slice(app.indexOf('const _clockFmtET'), app.indexOf('function clockTextET'));
  const { clockTextET } = load(['clockTextET'], { pre: fmtLine });
  assert.strictEqual(clockTextET(new Date('2026-12-26T15:23:07Z')), '2026-12-26 · 10:23:07 EST');   // SR-118: read 15:23 with no zone
  assert.strictEqual(clockTextET(new Date('2026-07-01T16:00:00Z')), '2026-07-01 · 12:00:00 EDT');
  const { betHoldDays } = load(['betHoldDays']);
  assert.strictEqual(betHoldDays({ horizonDays: null, horizonDaysPlanned: '180' }), 180);   // PLTR 12-24
  assert.strictEqual(betHoldDays({ horizonDays: '21' }), 21);
  assert.strictEqual(betHoldDays({ horizonDays: null }), null);
  assert.ok(app.includes('if (!exitReason && betHoldDays(bet) != null && ageDays >= betHoldDays(bet)) {') && !app.includes('ageDays >= bet.horizonDays'));
});
test('Z309 (5) a mistyped ticker gets "did you mean", and manual mode\'s Save waits for a price', () => {
  const { suggestTicker } = load(['_editDistance', 'suggestTicker']);
  const book = [{ ticker: 'AAPL', name: 'Apple Inc.', marketCap: 4e12 }, { ticker: 'NVDA', name: 'NVIDIA Corporation', marketCap: 5e12 },
    { ticker: 'XOM', name: 'Exxon Mobil Corporation', marketCap: 5e11 }, { ticker: 'AAP', name: 'Advance Auto Parts', marketCap: 3e9 }, { ticker: 'ES=F', name: 'E-mini' }];
  assert.strictEqual(suggestTicker('APPL', book).ticker, 'AAPL');      // two letters swapped (SR-101's "APPL")
  assert.strictEqual(suggestTicker('NVIDA', book).ticker, 'NVDA');     // SR-101's "NVIDA"
  assert.strictEqual(suggestTicker('AAPL', book), null);              // in the books: nothing to suggest
  assert.strictEqual(suggestTicker('QWERTY', book), null);            // nothing close
  assert.strictEqual(suggestTicker('XON', book).ticker, 'XOM');
  assert.strictEqual(suggestTicker('APPL', []), null);                // the books not loaded: no guess
  const app = src('app.js');
  assert.ok(app.includes("document.getElementById('save-btn').disabled = true;\n  try {\n    const guess = suggestTicker(ticker,"));
  assert.ok(app.includes("if (val > 0) { const sb = document.getElementById('save-btn'); if (sb) sb.disabled = false; }"));
  assert.ok(app.includes("isn't in the books. Did you mean "));
});
// Claude Duet (main channel), 12-26 - SR-92 (the 12-25 daily check + audit runs): no price reached the Valuation page.
// A browser whose sources weren't seeded yet (the five books are added only when the Stock Book loads) had nothing
// behind Stooq / Yahoo / Alpha Vantage, so every ticker went to "All data sources failed - manual mode".
function z308Harness({ seeded = false, csvOk = true } = {}) {
  const store = {};
  const localStorage = { getItem: k => (k in store ? store[k] : null), setItem: (k, v) => { store[k] = String(v); }, removeItem: k => { delete store[k]; } };
  const fetched = [];
  const COST = { ticker: 'COST', price: '1051.810059', closeyest: '1046.569946', fetched_at: '2026-12-26T06:33:39+00:00' };
  const globals = {
    localStorage, window: {},
    SHEET_URL_STORAGE: 'valuatio.sheet.url', SOURCE_PREF_STORAGE: 'valuatio.source.preference',
    DEFAULT_DATA_REPOS: ['TRAPP2', 'TRAPP2-1', 'TRAPP2-2', 'TRAPP2-3', 'TRAPP2-4', 'TRAPP2-5', 'TRAPP2-6'],
    GH_RAW: 'https://raw.githubusercontent.com/TheMostLocal',
    getApiKey: () => 'via-proxy', getPolygonKey: () => '', getFcsKey: () => '',
    fetchStooqPrice: () => Promise.reject(new Error('Stooq: no data')),
    fetchYahooQuote: () => Promise.resolve(null),
    fetchAlphaVantageOverview: () => Promise.reject(new Error('AV rate limit (free tier: 25/day)')),
    fetchAlphaVantageIncomeStatement: () => Promise.reject(new Error('AV rate limit')),
    fetchAlphaVantageCashFlow: () => Promise.reject(new Error('AV rate limit')),
    fetchAlphaVantageBalanceSheet: () => Promise.reject(new Error('AV rate limit')),
    fetchSheetData: async () => {
      const urls = (localStorage.getItem('valuatio.sheet.url') || '').split('\n').filter(Boolean);
      fetched.push(...urls);
      if (!urls.length) return null;
      if (!csvOk) throw new Error('network');
      return { headers: ['ticker', 'price', 'closeyest', 'fetched_at'], rows: [COST] };
    },
  };
  const f = load(['getSheetUrl', 'getSheetUrls', 'setSheetUrls', 'getSourcePref', 'ensureDefaultDataSources', 'findSheetRow', 'fetchStock'], { globals });
  if (seeded) f.ensureDefaultDataSources();
  return { f, store, fetched };
}
test('Z308 SR-92 Valuation in a browser that never opened the Stock Book: the books are read, COST gets its saved price (no manual mode)', async () => {
  const { f, store } = z308Harness();
  const env = await f.fetchStock('COST');
  assert.ok(env.sheetRow, 'the books were read');
  assert.strictEqual(env.sheetRow.price, '1051.810059');
  assert.strictEqual(env.stooq, null); assert.strictEqual(env.yahooQuote, null); assert.strictEqual(env.overview, null);
  assert.strictEqual(store['valuatio.sheet.url'].split('\n').length, 14, "the seven books' master.csv + history manifest, once");   // z377: + TRAPP2-5, TRAPP2-6
  await f.fetchStock('COST');
  assert.strictEqual(store['valuatio.sheet.url'].split('\n').length, 14, 'not added twice');
  // when even the books can't be read, it still says so (manual mode stays the last resort)
  const bad = z308Harness({ csvOk: false });
  await assert.rejects(() => bad.f.fetchStock('COST'), /All data sources failed/);
  // the code before z308, for the record: the same browser had no sheet URL, so nothing stood behind the quotes
  assert.ok(extract('fetchStock').indexOf('ensureDefaultDataSources()') < extract('fetchStock').indexOf('const sheetUrl = getSheetUrl()'));
});
test('Z308 SR-92 the books\' saved price is labelled as saved, not live - with the time the pipeline saved it', () => {
  const a = src('app.js');
  const ns = extract('normalizeStock');
  assert.ok(ns.includes(`priceSource = "Books' last saved price";`), 'the last-resort branch names the books');
  assert.ok(ns.includes("priceSaved: priceSource === \"Books' last saved price\""));
  assert.ok(ns.includes("fetched_at: priceSavedAt"));
  // the cascade order is unchanged: a live quote still wins over the saved price
  const iStooq = ns.indexOf("priceSource = 'Stooq (last close)'"), iYahoo = ns.indexOf("priceSource = 'Yahoo (live)'"), iBooks = ns.indexOf(`priceSource = "Books' last saved price"`);
  assert.ok(iStooq > 0 && iYahoo > iStooq && iBooks > iYahoo);
  const { priceAsOf } = load(['priceAsOf'], { pre: "const fmtNum = v => v.toFixed(2);" });              // z319: the text itself
  assert.ok(/^last saved price \(books, not live\) · pulled .* · 13h ago$/.test(priceAsOf({ priceSaved: true, fetched_at: '2026-12-26T06:33:39+00:00' }, Date.parse('2026-12-26T19:33:39Z')).text));
  assert.ok(extract('renderSummary').includes('const a = priceAsOf(s); asofEl.textContent = a.text; asofEl.title = a.title;'));
  // the build stamp moves with app.js (z223)
  const b = /var APP_JS_BUILD = '(20260615z\d+)'/.exec(a)[1];
  assert.ok(+b.slice(9) >= 308 && src('index.html').includes(`app.js?v=${b}`) && src('index.html').includes(`var want = '${b}'`));
});

// ------------------------------------------------------------------------------- z311 (Claude Duet, 12-26) ---
function z311Labels() {
  const book = JSON.parse(fs.readFileSync(path.join(ROOT, 'tests/fixtures/books_rows_z311.json'), 'utf8'));   // the 12-25 books' rows
  const a = src('app.js');
  const pre = /\nconst KNOWN_ETF_PATTERN = [^\n]*\n/.exec(a)[0] + /\nconst US_INDEX_PATTERN = [^\n]*\n/.exec(a)[0]
            + /\nconst KNOWN_VEHICLE_UNDERLYING = \{[\s\S]*?\n\};\n/.exec(a)[0];
  const f = load(['_rowLooksLikeFund', 'classifyAsset', '_isCnIndexCode', 'detectDerivativeRelationship'],
                 { pre, globals: { getStockbookRow: t => book[String(t).toUpperCase()] || null } });
  return { f, book };
}
test('Z311 SR-122 operating companies are no longer "DERIVATIVE - trading vehicle"; real leveraged / inverse funds keep it', () => {
  const { f, book } = z311Labels();
  // the audit's two and the trace's examples: 'track-type tractors', 'short trips', 'short-term disability', 'leveraged buyouts'
  for (const t of ['CAT', 'DE', 'UBER', 'LYFT', 'MET', 'KKR', 'NTRS', 'VNO']) {
    assert.strictEqual(f.detectDerivativeRelationship(book[t]), null, t);
    assert.strictEqual(f.detectDerivativeRelationship(t), null, t + ' by symbol');
  }
  // renderSummary passes the live stock object, which has no fund flags: the book row is looked up by ticker
  assert.strictEqual(f.detectDerivativeRelationship({ ticker: 'CAT', name: 'Caterpillar Inc.', description: book.CAT.description }), null);
  // funds keep it
  assert.strictEqual(f.detectDerivativeRelationship(book.NVDD).label, 'Inversely related to NVDA (-1x daily)');
  assert.strictEqual(f.detectDerivativeRelationship(book.SNK).relationship, 'inverse');
  assert.strictEqual(f.detectDerivativeRelationship(book.SNK).multiplier, -2);
  assert.strictEqual(f.detectDerivativeRelationship('NVDL').label, '+2x leveraged to NVDA (daily)');   // the known list, no row needed
  // and their labels are cleaner: 'metals' isn't Meta, 'U.S.' isn't a ticker
  assert.strictEqual(f.detectDerivativeRelationship(book.XLB).label, 'Index / sector fund');
  assert.strictEqual(f.detectDerivativeRelationship(book.HYG).label, 'Index / sector fund');
  // a row with no fund flags (an owner's sheet tab) still goes by its name
  assert.ok(f._rowLooksLikeFund({ ticker: 'ZZZQ', name: 'Direxion Daily ZZZ Bull 3X Shares' }, 'ZZZQ'));
  assert.ok(!f._rowLooksLikeFund({ ticker: 'ZZZC', name: 'Zed Tractor Corp' }, 'ZZZC'));
  // flags say company: a fund-like name can't overrule them; the sheet's own Function still wins over both
  assert.ok(!f._rowLooksLikeFund({ ticker: 'ZZZF', name: 'Zed Capital Fund', isetf: 'False', isfund: 'False' }, 'ZZZF'));
  assert.ok(f._rowLooksLikeFund({ ticker: 'ZZZF', name: 'Zed', isetf: 'False', function: 'Leveraged ETF' }, 'ZZZF'));
});
test('Z311 SR-122 the Stock Book\'s lightning mark goes by Yahoo\'s fund flags where a row has them, names only where it has none', () => {
  const a = src('app.js');
  assert.ok(a.includes("const nameSaysFund     = _flagsKnown ? _flagFund : nameIndicatesETF;"));
  assert.ok(a.includes("const nameSaysLeverage = _flagsKnown ? (_flagFund && nameIndicatesLeverage) : nameIndicatesLeverage;"));
  assert.ok(/const isDerivative =\n\s+fnSaysDerivative \|\|\n\s+nameSaysLeverage \|\| nameSaysFund \|\|/.test(a), 'isDerivative uses the gated names');
  assert.ok(!/const isDerivative =\n\s+fnSaysDerivative \|\|\n\s+nameIndicatesLeverage/.test(a), 'not the raw name words');
});
test('Z311 SR-76 the tape shows the last close, dated, when nothing is current - never as live', () => {
  const VTAPE = { byTicker: {
    AAPL: { price: 272.5, prevClose: 270, currency: 'USD', converted: true, asOf: '2026-12-25T00:59:00Z', date: '2026-12-24' },
    MSFT: { price: 480, prevClose: 482, currency: 'USD', converted: true, asOf: '2026-12-25T00:59:00Z' },          // no date: the ET day of asOf
    SAMS: { price: 90000, currency: 'KRW', converted: false, asOf: '2026-12-25T00:59:00Z' },
  } };
  const f = load(['_closeLabelFor', 'vTapeCloseOf', 'vTapeLastClose'], {   // z313: + the helpers it now calls
 pre: 'const V_TAPE_STALE_MAX_MIN = 24 * 60;\nconst V_TAPE_LAST_CLOSE_MAX_MIN = 7 * 24 * 60;', globals: { VTAPE } });
  const sat = Date.parse('2026-12-26T17:25:00Z');            // the audit: Saturday 12:25 ET, the tape 35 h old
  const lc = f.vTapeLastClose('aapl', sat);
  assert.strictEqual(lc.price, 272.5); assert.strictEqual(lc.label, 'Dec 24 close'); near(lc.changePct, 0.926, 0.001);
  assert.strictEqual(f.vTapeLastClose('MSFT', sat).label, 'Dec 24 close', '00:59Z is the evening of Dec 24 in New York');
  assert.strictEqual(f.vTapeLastClose('SAMS', sat), null, 'an unconverted foreign quote is withheld');
  assert.strictEqual(f.vTapeLastClose('AAPL', Date.parse('2026-12-25T10:00:00Z')), null, 'under 24 h: vTapePrice has it, not this');
  assert.strictEqual(f.vTapeLastClose('AAPL', Date.parse('2027-01-02T12:00:00Z')), null, 'over 7 days is not a last close');
  assert.strictEqual(f.vTapeLastClose('NOPE', sat), null);
  // the tape uses it only when there's no current price, and the date is in the text itself
  const b = extract('_tapeQuote');   // z313: the rule moved out of buildTickerTapeContent
  assert.ok(/if \(price == null\) \{[\s\S]*vTapeLastClose\(ticker, nowMs\)/.test(b));
  const fmtRowPrice = (it, p) => '$' + p.toFixed(2);
  const t = load(['_tapePriceText'], { globals: { fmtRowPrice } });
  assert.strictEqual(t._tapePriceText({ price: 272.5, closeLabel: 'Dec 24 close' }), '$272.50 · Dec 24 close');
  assert.strictEqual(t._tapePriceText({ price: 272.5, closeLabel: null }), '$272.50');
  assert.ok(extract('_updateTickerTapePricesInPlace').includes("classList.toggle('is-close', !!it.closeLabel)"), 'a live price replaces the dated close');
  // vTapePrice - which feeds prices into math elsewhere - keeps its 24-hour limit
  assert.ok(extract('vTapePrice').includes('if (age != null && age > V_TAPE_STALE_MAX_MIN) return null;'));
});

// ------------------------------------------------------------------------------- z313 (Claude Duet, 12-26) ---
test('Z313 books for every visitor: a browser with nothing stored seeds the five books and loads them (no "0 tickers loaded")', () => {
  const a = src('app.js');
  const start = a.indexOf('function _z313LoadBooksAtStart()');
  const decl = a.indexOf('\nconst DEFAULT_DATA_REPOS = ');
  assert.ok(start > 0 && decl > start, 'the start-up load sits above the const it needs - so it must wait');
  const block = a.slice(start, a.indexOf('\n}\n', a.indexOf('} else {', start)) + 3);
  // the file's own order: the start-up block, then (thousands of lines later) the const and the seeder
  const seeder = extract('ensureDefaultDataSources');
  const constLine = /\nconst DEFAULT_DATA_REPOS = [^\n]*\n/.exec(a)[0];
  const run = (startupCode) => {
    const stored = [];                                     // a first visit: no sheet URLs, nothing cached
    const listeners = [];
    const document = { readyState: 'loading', addEventListener: (ev, fn) => listeners.push([ev, fn]) };
    const warns = [];
    const console = { log() {}, warn: (...m) => warns.push(m.join(' ')) };
    // loadStockBook's first, synchronous step - as in app.js, declared in the same script
    const stub = 'async function loadStockBook() { ensureDefaultDataSources(); }';
    const body = `${stub}\n${startupCode}\n${constLine}\n${seeder}\nreturn { fire: () => listeners.forEach(([ev, fn]) => ev === 'DOMContentLoaded' && fn()) };`;
    const env = new Function('document', 'console', 'GH_RAW', 'getSheetUrls', 'setSheetUrls', 'listeners', 'setTimeout', body)(
      document, console, 'https://raw.githubusercontent.com/TheMostLocal', () => stored.slice(), u => { stored.length = 0; stored.push(...u); },
      listeners, fn => fn());
    return { env, stored, warns };
  };
  // before z313: the call ran while the script was read - DEFAULT_DATA_REPOS not yet initialized, the seed failed quietly
  const old = run('loadStockBook(false).catch(() => {});');
  assert.strictEqual(old.stored.length, 0, 'nothing seeded');
  assert.ok(old.warns.some(w => /default-seed failed/.test(w) && /before initialization/.test(w)), old.warns.join(' | '));
  // z313: the load waits for the whole script, then seeds the seven books' master.csv + history manifest
  const now = run(block);
  assert.strictEqual(now.stored.length, 0, 'nothing yet while the page is still loading');
  now.env.fire();
  assert.strictEqual(now.stored.length, 14);   // z377: + TRAPP2-5 and TRAPP2-6
  for (const b of ['TRAPP2-4', 'TRAPP2-5', 'TRAPP2-6']) assert.ok(now.stored.includes(`https://raw.githubusercontent.com/TheMostLocal/${b}/main/data/master.csv`), b);
  assert.strictEqual(now.warns.length, 0);
});
function z313Tape({ tape, stalePct } = {}) {   // stalePct: what the price-history fallback would say (another day's move)
  const a = src('app.js');
  const pre = 'const V_TAPE_STALE_MAX_MIN = 24 * 60;\nconst V_TAPE_LAST_CLOSE_MAX_MIN = 7 * 24 * 60;\nvar _ET_PARTS_FMT = null;\n'
            + a.slice(a.indexOf('\nconst MKT_OPEN_MIN'), a.indexOf('\n// Kept for back-compat with every existing call site'));   // the market clock: constants, holidays, marketSession, lastTradingDate
  const names = ['_etParts',
                 '_closeLabelFor', 'vTapeCloseOf', 'vTapeLastClose', '_tapePriceOf', '_tapeClosedNow', '_tapeRowDate', '_tapeRowDayPct',
                 '_tapeFallbackCloseDate', '_tapeQuote'];
  const missing = names.filter(n => !new RegExp('\\n(async )?function ' + n + '\\(').test(a));
  if (missing.length) throw new Error('missing ' + missing.join(','));
  const VTAPE = { byTicker: tape || {} };
  const vTapePrice = () => null;                              // a weekend: the backend tape is past its 24 h limit
  return load(names.concat(['_tapeChangePctStub']).filter(n => n !== '_tapeChangePctStub'), {
    pre: pre + 'const _tapeChangePct = () => (typeof STALE_PCT === "number" ? STALE_PCT : null);\n', globals: { VTAPE, vTapePrice, STALE_PCT: stalePct } });
}
test('Z313 SR-76 after a reload the tape still dates every old price and shows its %, from the book or the tape', () => {
  const sat = Date.parse('2026-12-26T18:30:00Z');                  // Saturday 1:30 PM ET, the site check
  const tape = { MSFT: { price: 466.10, prevClose: 460.21, currency: 'USD', converted: true, asOf: '2026-12-25T00:59:00Z', date: '2026-12-24' } };
  const f = z313Tape({ tape });
  // the books loaded (a reload reads them from the 5-minute cache at once): the row's own price, date and move
  const msft = { ticker: 'MSFT', price: 466.63, rawRow: { date: '2026-12-24', changepct: '1.395015', closeyest: '460.21' } };
  let q = f._tapeQuote('MSFT', msft, sat);
  assert.strictEqual(q.price, 466.63); assert.strictEqual(q.closeLabel, 'Dec 24 close'); near(q.pct, 0.01395, 1e-5);
  // a row with no changepct: price vs closeyest
  q = f._tapeQuote('GOOGL', { ticker: 'GOOGL', price: 292.91, rawRow: { date: '2026-12-24', closeyest: '289.42' } }, sat);
  assert.strictEqual(q.closeLabel, 'Dec 24 close'); near(q.pct, 0.01206, 1e-5);
  // before the books load (z311's case): the tape's close, dated, with its %
  q = f._tapeQuote('MSFT', { ticker: 'MSFT', price: null }, sat);
  assert.strictEqual(q.price, 466.10); assert.strictEqual(q.closeLabel, 'Dec 24 close'); near(q.pct, 0.0128, 1e-4);
  // a row whose sheet 'date' is old: the newer tape close wins
  q = f._tapeQuote('MSFT', { ticker: 'MSFT', price: 450, rawRow: { date: '2026-12-22' } }, sat);
  assert.strictEqual(q.price, 466.10);
  // an index or currency row with no date and no tape point: the last trading day (Dec 25 is a holiday)
  // the % belongs to the close shown or is left off: a price-history fallback can give another day's move (entry 110:
  // AMZN +1.91 % and GLD -1.53 %, Dec 18's, beside Dec 24 closes)
  const g = z313Tape({ tape: { GLD: { price: 412.4, currency: 'USD', converted: true, asOf: '2026-12-25T00:59:00Z', date: '2026-12-24' } }, stalePct: -0.0153 });
  q = g._tapeQuote('GLD', { ticker: 'GLD', price: null }, sat);
  assert.strictEqual(q.closeLabel, 'Dec 24 close'); assert.strictEqual(q.pct, null, 'no prevClose on the tape point: no %, not Dec 18');
  q = g._tapeQuote('AMZN', { ticker: 'AMZN', price: 231.2, rawRow: { date: '2026-12-24' } }, sat);
  assert.strictEqual(q.pct, null, 'a book row with no move of its own: no %');
  q = g._tapeQuote('AMZN', { ticker: 'AMZN', price: 231.2, rawRow: { date: '2026-12-24', changepct: '0.35' } }, sat);
  near(q.pct, 0.0035, 1e-9);
  // in a session the history fallback still counts (it guards its own date there)
  assert.strictEqual(g._tapeQuote('AMZN', { ticker: 'AMZN', price: 231.2 }, Date.parse('2026-12-29T16:00:00Z')).pct, -0.0153);
  q = f._tapeQuote('^GSPC', { ticker: '^GSPC', price: 7400.12, rawRow: { changepct: '0.3' } }, sat);
  assert.strictEqual(q.closeLabel, 'Dec 24 close'); near(q.pct, 0.003, 1e-9);
  // a weekday before the open: yesterday's close, not today's
  const tueEarly = Date.parse('2026-12-29T12:00:00Z');            // Tue 7:00 AM ET
  assert.strictEqual(f._tapeClosedNow(tueEarly), false, 'pre-market is a session (extended) - unchanged');
  const tue3am = Date.parse('2026-12-29T08:00:00Z');              // Tue 3:00 AM ET
  assert.strictEqual(f._tapeQuote('X', { ticker: 'X', price: 10 }, tue3am).closeLabel, 'Dec 28 close');
  // in a session nothing is dated when a price is current
  const tueOpen = Date.parse('2026-12-29T16:00:00Z');             // Tue 11:00 AM ET
  q = f._tapeQuote('MSFT', msft, tueOpen);
  assert.strictEqual(q.closeLabel, null); assert.strictEqual(q.price, 466.63);
  // buildTickerTapeContent takes all three from _tapeQuote, and the movers use the same %
  const b = extract('buildTickerTapeContent');
  assert.ok(b.includes('const { price, pct, closeLabel } = _tapeQuote(ticker, row);'));
  assert.ok(b.includes('_pct: _tapeQuote(r.ticker, r).pct'));
});
test('Z313 the tape\'s TOP LOSERS lists only names that fell, TOP GAINERS only names that rose', () => {
  const b = extract('buildTickerTapeContent');
  assert.ok(b.includes('const topGainers = withMoves.filter(r => r._pct > 0)'));
  assert.ok(b.includes('const topLosers  = withMoves.filter(r => r._pct < 0)'));
  // the rule on Dec 24's numbers: KO +0.51 % and XLY +0.52 % were the 'losers' of an up day
  const withMoves = [{ t: 'KO', _pct: 0.0051 }, { t: 'XLY', _pct: 0.0052 }, { t: 'NVDA', _pct: -0.012 }, { t: 'MU', _pct: 0.03 }];
  const losers = withMoves.filter(r => r._pct < 0).sort((x, y) => x._pct - y._pct).slice(0, 5).map(r => r.t);
  assert.deepStrictEqual(losers, ['NVDA']);
});

// ------------------------------------------------------------------------------------------------ z312 ---
// Claude Duet (main channel), 12-26 - Collin's "Fix the Sign out button" (SR-128). A stand-in for the portfolio project's Supabase
// Auth: the scope rules are those of its own logout handler (supabase/auth internal/api/logout.go, read 12-26) - it reads
// ?scope= from the query string only, no scope means 'global', an unknown one is a 400 and changes nothing. An access token works
// until its session ends (it is a signed token); a refresh token is replaced each time it is used.
function fakeAuth() {
  const sessions = new Map(), rows = [{ id: 'AAPL-1', position: { ticker: 'AAPL', qty: 100 } }, { id: 'txn:tx-1', position: { ticker: 'AAPL', type: 'buy' } }];
  const log = [];
  let n = 0;
  const srv = { sessions, rows, log, down: false, hold: null };
  const reply = (status, j) => ({ ok: status < 300, status, json: async () => { if (j === undefined) throw new Error('no body'); return j; } });
  const grant = (id, user) => { const t = ++n, s = sessions.get(id) || { user, access: [] }; s.access.push(`at-${t}`); s.refresh = `rt-${t}`; sessions.set(id, s); return { access_token: `at-${t}`, refresh_token: `rt-${t}`, expires_in: 3600, user: { id: user, email: `${user}@example.com` } }; };
  srv.fetch = async (url, opt) => {
    const u = new URL(url), method = (opt && opt.method) || 'GET', path = u.pathname, bearer = (opt.headers.Authorization || '').replace('Bearer ', '');   // z345: a non-JWT key sends no Bearer (sign-in / refresh don't need one)
    log.push(`${method} ${path}${u.search}`);
    if (srv.down) throw new TypeError('Failed to fetch');
    const mine = [...sessions].find(([, s]) => s.access.includes(bearer));
    if (path === '/auth/v1/token' && u.searchParams.get('grant_type') === 'password') return reply(200, grant(`s${n + 1}`, JSON.parse(opt.body).email.split('@')[0]));
    if (path === '/auth/v1/token') {
      const s = [...sessions].find(([, x]) => x.refresh === JSON.parse(opt.body).refresh_token);
      const r = s ? reply(200, grant(s[0], s[1].user)) : reply(400, { error_description: 'Invalid Refresh Token: Refresh Token Not Found' });
      if (srv.hold) await srv.hold;                                      // renewed on the server, the answer still on its way
      return r;
    }
    if (path === '/auth/v1/logout') {
      if (!mine) return reply(403, { msg: 'invalid JWT' });
      const scope = u.searchParams.get('scope') || 'global', user = mine[1].user;
      if (!['global', 'local', 'others'].includes(scope)) return reply(400, { msg: `Unsupported logout scope "${scope}"` });
      for (const [id, s] of [...sessions]) if (s.user === user && (scope === 'global' || (scope === 'local') === (id === mine[0]))) sessions.delete(id);
      return reply(204);
    }
    if (path === '/rest/v1/portfolio_positions' && method === 'GET') return reply(200, mine ? rows : []);
    throw new Error('the stand-in got an unexpected request: ' + method + ' ' + url);
  };
  return srv;
}
// One browser: its own storage, the shipped sign-in functions and the shipped button handler.
const Z312_CONSTS = ["const PORT_SUPABASE_URL_STORAGE = 'valuatio.portSupabase.url';", "const PORT_SUPABASE_ANON_STORAGE = 'valuatio.portSupabase.anon';", "const PORT_AUTH_STORAGE = 'valuatio.portSupabase.session';"];
function authBrowser(srv) {
  const localStorage = fakeStorage(), els = {}, said = [];
  const el = id => els[id] || (els[id] = { style: {}, textContent: '', value: '', on: {}, addEventListener(t, f) { this.on[t] = f; } });
  localStorage.setItem('valuatio.portSupabase.url', 'https://port.example');
  localStorage.setItem('valuatio.portSupabase.anon', 'anon-key');
  // what else a real browser holds: none of it may change
  localStorage.setItem('valuatio.portfolio.v1', JSON.stringify([{ id: 'AAPL-1', ticker: 'AAPL', qty: 100 }, { id: 'NEW-1', ticker: 'COST', qty: 5 }]));   // COST: added here, not synced yet
  localStorage.setItem('valuatio.transactions.v1', '[{"id":"tx-1"}]');
  localStorage.setItem('valuatio.cashPosition.v1', '94640');
  localStorage.setItem('valuatio.sheet.url', 'https://sheet.example/a.csv');
  const names = ['getPortSupabaseUrl', 'getPortSupabaseAnon', 'portSupabaseConfigured', '_portAuthGet', '_portAuthSave', 'portAuthSignedIn', 'portAuthEmail',
    '_sbIsJwt', '_sbAuthHeaders', '_portAuthPost', '_portAuthErr', 'portAuthEnsureFresh', 'portAuthSignIn', 'portAuthSignOut', 'portAuthRender'];
  const f = load(names, { pre: Z312_CONSTS.join('\n') + '\nlet _portAuthRefreshing = null;', globals: { localStorage, fetch: srv.fetch, document: { getElementById: el } } });
  const btn = /\ndocument\.getElementById\('port-auth-signout-btn'\)\?\.addEventListener\([\s\S]*?\n\}\);\n/.exec(src('app.js'))[0];
  new Function('document', 'portAuthSignOut', 'portAuthRender', 'flashStatus', btn)({ getElementById: el }, f.portAuthSignOut, f.portAuthRender, m => said.push(m));
  return Object.assign(f, { localStorage, els, said, press: () => el('port-auth-signout-btn').on.click(), all: () => Object.fromEntries(localStorage._m) });
}
test('Z312 SR-128 Sign out ends that device\'s sign-in only - the iPhone stays signed in and keeps working', async () => {
  for (const c of Z312_CONSTS) assert.ok(src('app.js').includes(c), c);
  const srv = fakeAuth(), laptop = authBrowser(srv), phone = authBrowser(srv), other = authBrowser(srv);
  for (const b of [laptop, phone]) assert.deepStrictEqual(await b.portAuthSignIn('owner@example.com', 'pw'), { ok: true });
  await other.portAuthSignIn('someone@example.com', 'pw');
  assert.strictEqual(srv.sessions.size, 3);
  await laptop.press();
  assert.ok(!laptop.portAuthSignedIn() && !laptop.portSupabaseConfigured(), 'the laptop is signed out');
  assert.strictEqual(laptop.els['port-auth-status'].textContent, '○ signed out · the portfolio stays in this browser only');
  assert.strictEqual(laptop.els['port-auth-signout-btn'].style.display, 'none');
  assert.ok(/^Signed out on this device · your other devices stay signed in/.test(laptop.said[0]), laptop.said[0]);
  assert.strictEqual(srv.sessions.size, 2, 'the laptop\'s session is ended on the server, the other two are not');
  assert.strictEqual(await phone.portAuthEnsureFresh(true), true, 'the phone can still renew its sign-in');
  assert.ok(phone.portAuthSignedIn() && other.portAuthSignedIn());
  const r = await srv.fetch('https://port.example/rest/v1/portfolio_positions', { headers: { Authorization: `Bearer ${phone._portAuthGet().access_token}` } });
  assert.strictEqual((await r.json()).length, 2, 'and still reads the portfolio');
  // the stand-in does show the old fault: the same call with no scope ends the phone's session too
  await phone._portAuthPost('logout', {}, phone._portAuthGet().access_token);
  assert.strictEqual(srv.sessions.size, 1);
  assert.strictEqual(await phone.portAuthEnsureFresh(true), false);
});
test('Z312 SR-128 signing out saves, syncs and removes nothing else - one request, one key', async () => {
  const srv = fakeAuth(), b = authBrowser(srv);
  await b.portAuthSignIn('owner@example.com', 'pw');
  const before = b.all(), rows = JSON.stringify(srv.rows), at = srv.log.length;
  await b.press();
  const { 'valuatio.portSupabase.session': gone, ...rest } = before;
  assert.ok(gone);
  assert.deepStrictEqual(b.all(), rest, 'only the session key leaves this browser');
  assert.deepStrictEqual(srv.log.slice(at), ['POST /auth/v1/logout?scope=local'], 'the only request');
  assert.strictEqual(JSON.stringify(srv.rows), rows);
  await b.press();                                                       // signed out already: nothing is sent
  assert.strictEqual(srv.log.length, at + 1);
});
test('Z312 SR-128 a token refresh under way can\'t sign the device back in; offline, it still signs out here', async () => {
  const srv = fakeAuth(), b = authBrowser(srv), phone = authBrowser(srv);
  await b.portAuthSignIn('owner@example.com', 'pw'); await phone.portAuthSignIn('owner@example.com', 'pw');
  let go; srv.hold = new Promise(r => { go = r; });
  const refresh = b.portAuthEnsureFresh(true);                           // coming back to the tab starts one
  const out = b.press();
  assert.ok(!b.portAuthSignedIn(), 'signed out at the press, not after the network');
  go(); srv.hold = null;
  await Promise.all([refresh, out]);
  assert.ok(!b.portAuthSignedIn(), 'and still signed out when the refresh lands');
  assert.strictEqual(srv.sessions.size, 1, 'its session is ended on the server, the phone\'s is not');
  assert.strictEqual(await phone.portAuthEnsureFresh(true), true);
  srv.down = true;
  await phone.press();
  assert.ok(!phone.portAuthSignedIn());
});
test('Z312 SR-128 no other call in the site signs anyone out, and the page says what the button does', () => {
  const files = fs.readdirSync(ROOT).filter(f => f.endsWith('.js')).concat(fs.readdirSync(path.join(ROOT, 'pages')).map(f => 'pages/' + f), 'index.html');
  const calls = files.flatMap(f => [...src(f).matchAll(/(?:['"`\/])logout\b[^'"`]*['"`]|\bauth\.signOut\(/g)].map(m => `${f} ${m[0]}`));
  assert.deepStrictEqual(calls, ["app.js 'logout?scope=local'"]);
  const h = src('index.html');
  assert.ok(/id="port-auth-signout-btn"[^>]*title="Signs out this browser only; your other devices stay signed in"/.test(h));
  assert.ok(h.includes('Each device signs in once and signs out on its own;'));
  const b = +/var APP_JS_BUILD = '20260615z(\d+)'/.exec(src('app.js'))[1];
  assert.ok(b >= 312 && h.includes(`app.js?v=20260615z${b}"`) && h.includes(`var want = '20260615z${b}'`));
});

// ------------------------------------------------------------------------------------------------ z314 ---
// Claude Duet (main channel), 12-26 - SR-123: the DCF's cash flow comes from the statements, dated and named; no verdict
// where there is none to trust. Figures are the companies' own as on file 12-26 (CAT, DE and UNH checked on sec.gov).
const DCF = () => require(path.join(ROOT, 'dcfcash.js'));
const NOW14 = '2026-12-26';
const q14 = (rows, src) => rows.map(([date, ocf, capex, x]) => Object.assign({ date, operatingCashFlow: ocf, capitalExpenditure: capex, _src: src || {} }, x || {}));
const Q4 = ['2026-09-30', '2026-06-30', '2026-03-31', '2025-12-31'];
const even = (ocf, capex, x) => q14(Q4.map(d => [d, ocf / 4, capex == null ? null : capex / 4, x]));
test('Z314 SR-123 the cash flow is the statements\' last twelve months, dated - not Yahoo\'s estimate, not the last fiscal year', () => {
  const D = DCF();
  const unh = { financialCurrency: 'USD', cashflowQuarterly: even(26.195e9, -3.369e9), cashflow: q14([['2025-12-31', 19.697e9, -3.622e9]]) };
  const p = D.pick({ ticker: 'UNH', industry: 'Healthcare Plans', doc: unh, now: NOW14 });
  near(p.v, 22.826e9, 1, 'UNH'); assert.deepStrictEqual([p.ok, p.kind, p.end, p.src], [true, 'ttm', '2026-09-30', 'SEC filings']);
  assert.strictEqual(D.label(p), 'Free Cash Flow (TTM)');
  assert.strictEqual(D.lines(p, v => (v / 1e9).toFixed(2), null)[0], 'Free cash flow 22.83 = operating cash flow 26.20 − capital spending 3.37 · twelve months to Sep 30, 2026 · SEC filings.');
  // no quarters: the fiscal year, and it says so - never under a TTM label
  const fy = D.pick({ ticker: 'UNH', industry: 'Healthcare Plans', doc: { cashflow: unh.cashflow }, now: NOW14 });
  assert.deepStrictEqual([fy.v, fy.kind, D.label(fy), D.period(fy)], [16.075e9, 'fy', 'Free Cash Flow (fiscal year)', 'fiscal year to Dec 31, 2025']);
  // the as-filed TTM where the statements lack a line; a figure too old is none at all
  const e = { end: '2026-09-30', t: { fcf: 9e9, ocf: 10e9, capex: 1e9 }, how: { ocf: 'FY+3Q' } };
  assert.strictEqual(D.pick({ ticker: 'X', entry: e, doc: { cashflowQuarterly: even(10e9, null) }, now: NOW14 }).v, 9e9);
  assert.strictEqual(D.pick({ ticker: 'X', entry: Object.assign({}, e, { end: '2025-12-31' }), now: NOW14 }).code, 'none');
});
test('Z314 a cash flow with no capital spending line is not a free cash flow; Yahoo\'s statement fills a quarter the filing lacks', () => {
  const D = DCF();
  const pld = D.pick({ ticker: 'PLD', industry: 'REIT - Industrial', doc: { cashflowQuarterly: even(5.55e9, null, { freeCashFlow: 1.39e9 }), cashflow: q14([['2025-12-31', 5.0e9, null]]) }, now: NOW14 });
  assert.deepStrictEqual([pld.ok, pld.v, pld.code], [false, null, 'none']);
  const dal = q14([['2026-09-30', 1.713e9, -1.413e9], ['2026-06-30', 1.595e9, -1.458e9]], { operatingCashFlow: 'NetCash', capitalExpenditure: 'yahoo' }).concat(q14([['2026-03-31', 2.432e9, -1.2e9], ['2025-12-31', 2.26e9, -0.907e9]]));
  const p = D.pick({ ticker: 'DAL', doc: { cashflowQuarterly: dal, ttm: { through: '2026-09-30', operatingCashFlow: 8e9 } }, now: NOW14 });   // the SEC file's own ttm has no capex
  near(p.v, 3.022e9, 1); assert.strictEqual(p.src, 'SEC filings, Yahoo\'s copy in the gaps');
  assert.strictEqual(D.ttmOf({ cashflowQuarterly: q14([['2026-09-30', 1, -1], ['2026-06-30', 1, -1], ['2025-12-31', 1, -1], ['2025-09-30', 1, -1]]) }), null, 'a missing quarter is no twelve months');
});
test('Z314 a finance arm, a lender, a fund, a split-off business: the figure is shown, no verdict, and the page says why', () => {
  const D = DCF();
  // CAT: $11.27B on the filing's one capex line, $9.62B with the equipment it leases out (Yahoo's copy of the same statement)
  const cat = D.pick({ ticker: 'CAT', industry: 'Farm & Heavy Construction Machinery', now: NOW14,
    doc: { cashflowQuarterly: even(14.184e9, -2.91e9, { _chk: { capitalExpenditure: { yahoo: -4.568e9 / 4, pct: 36 } } }) } });
  near(cat.v, 11.274e9, 1); near(cat.other.v, 9.616e9, 1);
  assert.deepStrictEqual([cat.ok, cat.code, cat.arm], [false, 'arm', 'Cat Financial']);
  assert.ok(/^Cat Financial's lending is inside these figures/.test(cat.why));
  const l = D.lines(cat, v => (v / 1e9).toFixed(2), D.gate(cat, cat.v, 18));
  assert.strictEqual(l[1], 'Yahoo\'s copy of the same statements gives 9.62: capital spending 4.57.');
  assert.strictEqual(l[2], 'No verdict: a finance arm is inside the figures. Type your own cash flow, debt and cash to value it.');
  assert.ok(D.ARMS.DE && D.ARMS.F && D.ARMS.GM && !D.ARMS.UNH && !D.ARMS.AAPL);
  for (const [ind, t, want] of [['Banks - Diversified', 'JPM', true], ['Insurance - Life', 'MET', true], ['Capital Markets', 'GS', true], ['Credit Services', 'COF', true], ['Asset Management', 'NTRS', true],
    ['Credit Services', 'V', false], ['Insurance Brokers', 'AON', false], ['Asset Management', 'BLK', false], ['Financial Data & Stock Exchanges', 'SPGI', false], ['Healthcare Plans', 'UNH', false]]) assert.strictEqual(D.isLender(ind, t), want, t);
  const doc = { cashflowQuarterly: even(1e9, -1e8) };
  assert.strictEqual(D.pick({ ticker: 'JPM', industry: 'Banks - Diversified', doc, now: NOW14 }).code, 'lender');
  for (const [t, fund] of [['QQQ', true], ['BTC-USD', false], ['GC=F', false], ['^GSPC', false]]) { const p = D.pick({ ticker: t, fund, now: NOW14 }); assert.deepStrictEqual([p.ok, p.code], [false, 'fund'], t); assert.ok(!/negative/.test(p.why)); }
  // HON after its split: the restated quarters no longer add up to the year
  const inc = [['2025-12-31', 9.758e9], ['2025-09-30', 4.929e9], ['2025-06-30', 9.322e9], ['2025-03-31', 8.95e9]].map(([date, revenue]) => ({ date, revenue }));
  const hon = Object.assign({ income: [{ date: '2025-12-31', revenue: 37.442e9 }], incomeQuarterly: inc }, doc);
  assert.strictEqual(D.pick({ ticker: 'HON', industry: 'Conglomerates', doc: hon, now: NOW14 }).code, 'perimeter');
  hon.income[0].revenue = 33.0e9;                                                              // and a year that does add up is fine
  assert.strictEqual(D.pick({ ticker: 'HON', industry: 'Conglomerates', doc: hon, now: NOW14 }).ok, true);
});
test('Z314 a company reporting in another currency is converted, its debt, cash and revenue too; no rate - no verdict', async () => {
  const D = DCF(), fxr = c => ({ USD: 1, TWD: 0.03018 }[c] || null);
  const state = { inputs: { fcf: 1, revenue: 4.94e12, ebitda: 3.6e12, totalDebt: 1.07e12, cash: 4.02e12, operatingMargin: 15 } };
  const { dcfCashFor, applyDcfCash } = load(['dcfCashFor', 'applyDcfCash'], { globals: { window: { DcfCash: D }, state, _fxRateToUSD: fxr } });
  const doc = { financialCurrency: 'TWD', cashflowQuarterly: even(3127.6e9, -1670e9), ttm: { operatingIncome: 58, revenue: 100 } };
  const tsm = { ticker: 'TSM', currency: 'USD', sheetRow: { financialcurrency: 'TWD', industry: 'Semiconductors' }, revenue: 4.94e12, ebitda: 3.6e12, totalDebt: 1.07e12, cash: 4.02e12 };
  tsm._dcf = await dcfCashFor(tsm, Promise.resolve(doc));
  near(tsm._dcf.v / 1e9, 43.99, 0.05); assert.strictEqual(tsm._dcf.ok, true);
  applyDcfCash(tsm);
  near(state.inputs.fcf / 1e9, 43.99, 0.05); near(state.inputs.totalDebt / 1e9, 32.3, 0.1); near(state.inputs.revenue / 1e9, 149.1, 0.1); near(state.inputs.operatingMargin, 58, 1e-9);
  const sek = await dcfCashFor({ ticker: 'ERIC', currency: 'USD', sheetRow: { financialcurrency: 'SEK' } }, Promise.resolve(Object.assign({}, doc, { financialCurrency: 'SEK' })));
  assert.deepStrictEqual([sek.ok, sek.code], [false, 'fx']);
  // the statements are slow: the page goes on, marked pending, and never waits past the limit
  const late = await dcfCashFor(tsm, new Promise(() => {}), 5);
  assert.deepStrictEqual([late.pending, late.ok], [true, false]);
});
test('Z314 zero or negative free cash flow runs on the company\'s own margin, never a 15 % default; both negative - no verdict', () => {
  const D = DCF();
  const mk = (oi) => D.pick({ ticker: 'X', now: NOW14, doc: { cashflowQuarterly: even(1e9, -3e9), ttm: { operatingIncome: oi, revenue: 100 } } });
  assert.strictEqual(D.gate(mk(28), -2e9, 28), null);
  assert.strictEqual(D.gate(mk(-5), -2e9, -5).code, 'neg');
  const none = D.pick({ ticker: 'X', now: NOW14, doc: { cashflowQuarterly: even(1e9, -3e9) } });
  assert.strictEqual(D.gate(none, -2e9, 15).code, 'neg', 'no filed margin: the default is not evidence');
  assert.strictEqual(D.gate(Object.assign({}, none, { userMargin: true }), -2e9, 12), null, 'a margin you typed is');
  assert.strictEqual(D.gate(null, 0, 15), null, 'manual mode as before');
  // a figure you type runs, whatever the page thought
  const own = D.own(D.pick({ ticker: 'CAT', doc: { cashflowQuarterly: even(14e9, -3e9) }, now: NOW14 }), 9.6e9);
  assert.strictEqual(D.gate(own, 9.6e9, 15), null); assert.strictEqual(D.label(own), 'Free Cash Flow (your figure)');
});
test('Z314 two sources more than 10 % apart: a verdict only when both give the same one; no verdict is saved as none', () => {
  const D = DCF();
  const state = { mcTimer: null, results: {} };
  const globals = { state, window: { DcfCash: D }, document: { getElementById: () => null }, setTimeout: () => 0, clearTimeout: () => {}, renderDcfCashNote: () => {}, renderResults: () => {}, renderProjection: () => {}, clearMonteCarlo: why => { state.mcWhy = why; } };
  const { recalculate, getBlendedFairValue } = load(['costOfEquity', 'wacc', 'dcfCashFlow', 'dcfValue', 'fallbackDcf', 'relativeValue', 'capmJustified', 'recalculate', 'blendFairValue', 'getBlendedFairValue'], { globals });
  const inputs = { currentPrice: 100, sharesOutstanding: 1e9, marketCap: 1e11, fcf: 6e9, revenue: 5e10, operatingMargin: 15, taxRate: 21, growthRate: 4, growthYears: 10, terminalGrowth: 2.5, expectedInflation: 2.5,
    riskFreeRate: 4.5, beta: 1, matureERP: 5.5, domesticCRP: 0, foreignRevenuePct: 30, foreignCRP: 1.5, preTaxCostOfDebt: 6, totalDebt: 1e10, cash: 5e9, sectorPE: 18, eps: 5, sectorEvEbitda: 12, ebitda: 9e9, granularity: 'annual' };
  const pick = (v, other, code) => ({ ok: !code, code: code || null, why: code || null, v, margin: 0.15, other: other ? { v: other } : null });
  const run = (p, fcf) => { state.stock = { ticker: 'T', _dcf: p }; state.inputs = Object.assign({}, inputs, { fcf }); recalculate(); return [state.results.noVerdict && state.results.noVerdict.code, getBlendedFairValue()]; };
  const [c0, b0] = run(pick(9e9), 9e9);
  assert.ok(c0 === null && D.verdict(b0, 100) === 'UNDER', String(b0));
  assert.strictEqual(run(pick(9e9, 10.5e9), 9e9)[0], null, 'both undervalued');
  const [c1, b1] = run(pick(9e9, 2e9), 9e9);
  assert.deepStrictEqual([c1, b1], ['dispute', null]); assert.ok(state.results.dcf.perShare > 0, 'the DCF on the filing\'s figure stays on its card');
  const [c2, b2] = run(pick(9e9, null, 'arm'), 9e9);
  assert.deepStrictEqual([c2, b2, state.results.dcf, state.results.capm.perShare], ['arm', null, null, null]);
  assert.strictEqual(state.mcWhy, 'No simulation: a finance arm is inside the figures');
  assert.ok(state.results.rel.blended > 0);
  // manual mode (no source on the stock): the page works as it did
  state.stock = { ticker: 'ZZZ' }; state.inputs = Object.assign({}, inputs); recalculate(); assert.ok(getBlendedFairValue() > 0 && state.results.noVerdict === null);
});
test('Z314 a valuation saved with no verdict: "no verdict" in the saved list, and counted neither over- nor undervalued', () => {
  const saved = [{ id: 1, ticker: 'CAT', name: 'Caterpillar', price: 100, fairValue: null, savedAt: '2026-12-26T12:00:00Z' }, { id: 2, ticker: 'UNH', name: 'UnitedHealth', price: 100, fairValue: 120, savedAt: '2026-12-26T12:00:00Z' }];
  let html = ''; const el = { innerHTML: '', querySelectorAll: () => [] };
  const globals = { loadSaved: () => saved, setFnOverlayBody: h => { html = h; }, openFnOverlay: () => {}, fmt$: v => (v == null ? '—' : '$' + v), document: { getElementById: () => el } };
  const { fnPORT, renderSaved } = load(['fnPORT', 'renderSaved'], { globals });
  fnPORT(); const cell = l => (new RegExp(`<div class="l">${l}</div><div class="v[^>]*>([^<]*)<`).exec(html) || [])[1];
  assert.deepStrictEqual(['Avg Margin of Safety', 'Undervalued', 'Fair', 'Overvalued', 'No verdict'].map(cell), ['20.0%', '1', '0', '0', '1']);
  renderSaved(); assert.ok(/\(no verdict\)/.test(el.innerHTML) && /\(\+20\.0%\)/.test(el.innerHTML) && !/undefined|NaN/.test(el.innerHTML), el.innerHTML);
});
test('Z314 wiring - the page reads the statements, FMP no longer overwrites with a fiscal year, and the file loads before app.js', async () => {
  const a = src('app.js'), h = src('index.html');
  assert.ok(/<script src="finmerge\.js[^>]*><\/script>[\s\S]*<script src="dcfcash\.js\?v=\d+z\d+"><\/script>\s*<script src="app\.js/.test(h));
  assert.ok(!a.includes('i.fcf = fcf;') && !a.includes('setAlways('), 'the FMP overwrite is gone');
  assert.ok(a.includes('stock._dcf = await dcfCashFor(stock, _docP);') && a.includes("const fcf = stock._dcf ? stock._dcf.v :"));
  assert.ok(!a.includes('TTM free cash flow (filed statements via FMP)'));
  // with an FMP key: UNH keeps its twelve months and newest debt; a company with no statements on file takes FMP's year, labelled
  const D = DCF(), state = { inputs: { fcf: 22.8e9, totalDebt: 74e9, cash: 28e9, operatingMargin: 5.3, taxRate: 21 }, stock: { ticker: 'UNH', _dcf: { ok: true, v: 22.8e9, code: null, margin: 0.053, finRate: 1 } } };
  const fmp = async () => [{ date: '2025-12-31', operatingCashFlow: 19.7e9, capitalExpenditure: -3.6e9, freeCashFlow: 16.07e9, totalDebt: 78e9, cashAndCashEquivalents: 24e9, revenue: 4e11, operatingIncome: 2e10 }];
  const { autoMergeFmpToAssumptions } = load(['applyDcfCash', 'autoMergeFmpToAssumptions'], { globals: { window: { DcfCash: D }, state, _fxRateToUSD: () => 1, fetchFmpIncome: fmp, fetchFmpBalance: fmp, fetchFmpCashflow: fmp, renderInputs: () => {}, recalculate: () => {}, flashStatus: () => {} } });
  await autoMergeFmpToAssumptions('UNH');
  assert.deepStrictEqual([state.inputs.fcf, state.inputs.totalDebt, state.inputs.cash, state.inputs.operatingMargin], [22.8e9, 74e9, 28e9, 5.3]);
  state.stock = { ticker: 'PLD', _dcf: { ok: false, v: null, code: 'none', margin: null, finRate: 1 } }; state.inputs.fcf = 0;
  await autoMergeFmpToAssumptions('PLD');
  near(state.inputs.fcf, 16.1e9, 1); assert.deepStrictEqual([D.label(state.stock._dcf), state.stock._dcf.src], ['Free Cash Flow (fiscal year)', 'FMP\'s copy of the statements']);
});

// ------------------------------------------------------------------------------- z320 (Claude Duet, 12-26) ---
test('Z320 the tape dates a book price by its close, not by the day the pipeline ran ("Dec 26 close" on a Saturday)', () => {
  const f = z313Tape({});
  const sat = Date.parse('2026-12-26T19:52:00Z');                 // the live check, Saturday 2:52 PM ET
  // TRAPP2's master.csv on 12-26: date 2026-12-26 (the run) over Dec 24's close
  let q = f._tapeQuote('AAPL', { ticker: 'AAPL', price: 345.67, rawRow: { date: '2026-12-26', changepct: '0.95' } }, sat);
  assert.strictEqual(q.closeLabel, 'Dec 24 close'); near(q.pct, 0.0095, 1e-9);
  // a Sunday run, Christmas Day: still the Dec 24 close
  assert.strictEqual(f._tapeQuote('X', { ticker: 'X', price: 1, rawRow: { date: '2026-12-27' } }, Date.parse('2026-12-27T15:00:00Z')).closeLabel, 'Dec 24 close');
  assert.strictEqual(f._tapeQuote('X', { ticker: 'X', price: 1, rawRow: { date: '2026-12-25' } }, sat).closeLabel, 'Dec 24 close');
  // a trading day's own date, after its close, stays that day; before the open it can't be that day's close yet
  assert.strictEqual(f._tapeQuote('X', { ticker: 'X', price: 1, rawRow: { date: '2026-12-28' } }, Date.parse('2026-12-29T01:00:00Z')).closeLabel, 'Dec 28 close');
  assert.strictEqual(f._tapeQuote('X', { ticker: 'X', price: 1, rawRow: { date: '2026-12-29' } }, Date.parse('2026-12-29T08:00:00Z')).closeLabel, 'Dec 28 close');
  // the tape's own close and a row's now agree, so the newer-wins test compares real closes
  const g = z313Tape({ tape: { MSFT: { price: 466.10, prevClose: 460.21, currency: 'USD', converted: true, asOf: '2026-12-25T00:59:00Z', date: '2026-12-24' } } });
  q = g._tapeQuote('MSFT', { ticker: 'MSFT', price: 466.63, rawRow: { date: '2026-12-26', changepct: '1.395015' } }, sat);
  assert.strictEqual(q.closeLabel, 'Dec 24 close'); assert.strictEqual(q.price, 466.63, 'a tie keeps the book row');
});

// ------------------------------------------------------------------------------- z324 (Claude Duet, 12-26) ---
// Collin 12-26 1751 ET, "Use the Fed's forecast": with no odds entered, Probability counts the Fed's own forecast for 2027.
const DEC9 = { low: 4, high: 4.25, asOf: '2026-12-09' }, SEED = { low: 3.5, high: 3.75, asOf: '2026-04-29' };
// planning.js and app.js' engine hook in one scope at one moment, as on the page
async function fedEngine(iso, { range = DEC9, userOdds = {}, doc = CAL(), sync, hang } = {}) {
  const D = clockAt(iso), st = { currentRange: range, marketOdds: {}, userOdds, blendWeight: 0.6, history: [] }, win = {}, calls = { file: 0, sync: 0 };
  const f = hang ? () => { calls.file++; return new Promise(() => {}); } : async () => { calls.file++; return doc ? { ok: true, status: 200, json: async () => doc } : { ok: false, status: 404 }; };
  const sch = new Function(FED_PRE + '\nreturn FOMC_SCHEDULE;')();
  const clock = load(['_etParts', 'etTradingDate'], { pre: CLOCK_PRE, globals: { Date: D } });
  const syncFn = async () => { calls.sync++; if (sync) Object.assign(st, { currentRange: sync }); return !!sync; };
  const wait = (fn, ms) => setTimeout(fn, ms === 4000 ? 40 : ms);          // the page's 4 seconds, in 40 ms
  new Function('window', 'fetch', 'Date', 'etTradingDate', 'FOMC_SCHEDULE', 'syncFedDecisionsFromFred', 'setTimeout', src('planning.js'))(win, f, D, clock.etTradingDate, sch, syncFn, wait);
  if (!hang) await win.Planning.ready();
  const e = load(['_etParts', 'etTradingDate', 'nextFomcMeeting', 'blendedOddsFor', 'fedForecastPath', 'fedRateExpectation'], { pre: FED_PRE,
    globals: { Date: D, window: win, loadFedState: () => st, lastFomcDecision: () => null } });
  return { P: win.Planning, st, calls, read: () => e.fedRateExpectation() };
}
const path3 = e => [e.basis, Math.round(e.expectedBpsChange), +e.expectedYearEndRate.toFixed(3), e.stance];
test('Z324 with no odds the path is the Fed\'s own forecast: 4.125% to 4.625%, two hikes', async () => {
  for (const iso of ['2026-12-26T22:51:00Z', '2026-12-31T23:30:00Z', '2027-01-01T06:00:00Z', '2027-01-27T15:00:00Z']) {
    const e = (await fedEngine(iso)).read();
    assert.deepStrictEqual(path3(e), ['forecast', 50, 4.625, 'tightening'], iso);
    assert.deepStrictEqual([e.year, e.noOdds, e.forecast.from, e.forecast.meeting], ['2027', true, 4.125, 'Dec 9, 2026']);
  }
  // a device that never opened the Fed page holds April's 3.50-3.75%: never four hikes
  assert.deepStrictEqual(path3((await fedEngine('2026-12-26T22:51:00Z', { range: SEED })).read()), ['forecast', 50, 4.625, 'tightening']);
});
test('Z324 the forecast counts from today\'s rate once the Fed moves, and is dropped when it is out of date', async () => {
  const hiked = { low: 4.25, high: 4.5, asOf: '2027-01-27' };
  assert.deepStrictEqual(path3((await fedEngine('2027-02-05T15:00:00Z', { range: hiked })).read()), ['forecast', 25, 4.625, 'tightening'], 'one hike done, one left');
  assert.deepStrictEqual(path3((await fedEngine('2027-01-29T15:00:00Z')).read()), ['forecast', 50, 4.625, 'tightening'], 'FRED needs a day or two');
  let e = (await fedEngine('2027-02-05T15:00:00Z')).read();
  assert.deepStrictEqual(path3(e), ['assumption', 0, 4.125, 'on-hold']); assert.ok(/hasn't been read since the decision of Jan 27, 2027/.test(e.forecastWhy), e.forecastWhy);
  assert.deepStrictEqual(path3((await fedEngine('2027-01-29T15:00:00Z', { range: SEED })).read()).slice(0, 2), ['assumption', 0], 'April\'s range is never "today\'s rate"');
  // March's projections are out and the file still has December's: a week's grace, then no longer
  const mar = { low: 4.25, high: 4.5, asOf: '2027-03-17' };
  assert.strictEqual((await fedEngine('2027-03-22T15:00:00Z', { range: mar })).read().basis, 'forecast');
  e = (await fedEngine('2027-03-26T15:00:00Z', { range: mar })).read();
  assert.strictEqual(e.basis, 'assumption'); assert.ok(/newer projections came out on Mar 17, 2027/.test(e.forecastWhy), e.forecastWhy);
  // March's table no longer has 2026: against today's rate; a cut path reads as easing
  const c = CAL(); c.fed.projections.meeting = '2027-03-17'; c.fed.projections.dots = { 2027: [[4.125, 10], [3.875, 8]], 2028: [[3.875, 18]] };
  assert.deepStrictEqual(path3((await fedEngine('2027-03-26T15:00:00Z', { range: mar, doc: c })).read()), ['forecast', -25, 4.125, 'easing']);
  assert.deepStrictEqual(path3((await fedEngine('2027-11-20T15:00:00Z', { range: { low: 4, high: 4.25, asOf: '2027-11-17' }, doc: Object.assign(CAL(), { fed: { projections: { meeting: '2027-11-17', dots: { 2027: [[4.125, 18]], 2028: [[3.625, 18]] } } } }) })).read()),
    ['forecast', -50, 3.625, 'easing'], 'after November\'s decision the year is 2028');
});
test('Z324 his own odds replace the forecast; no file or a broken one means no change, and says why', async () => {
  const own = { '2027-01-27': { cut: 0, hold: 0.2, hike: 0.8 } };
  let e = (await fedEngine('2026-12-26T22:51:00Z', { userOdds: own })).read();
  assert.deepStrictEqual([e.basis, Math.round(e.expectedBpsChange), e.forecast, e.noOdds], ['odds', 20, null, false]);
  for (const doc of [null, { schema: 'something else' }, Object.assign(CAL(), { fed: { meetings: [] } }), Object.assign(CAL(), { fed: { projections: { meeting: '2026-12-09', dots: { 2026: [[4.125, 18]] } } } })]) {
    e = (await fedEngine('2026-12-26T22:51:00Z', { doc })).read();
    assert.deepStrictEqual(path3(e), ['assumption', 0, 4.125, 'on-hold']); assert.ok(e.forecastWhy, 'says why');
  }
});
test('Z324 the inputs are read once for all theses, today\'s rate included, and a hanging read never holds the page', async () => {
  const x = await fedEngine('2027-02-05T15:00:00Z', { range: SEED, sync: { low: 4.25, high: 4.5, asOf: '2027-01-27' } });
  await Promise.all([1, 2, 3, 4].map(() => x.P.ready()));
  assert.deepStrictEqual(x.calls, { file: 1, sync: 1 });
  assert.deepStrictEqual(path3(x.read()).slice(0, 2), ['forecast', 25]);
  const h = await fedEngine('2026-12-26T22:51:00Z', { hang: true }), t = Date.now();
  assert.strictEqual(await h.P.ready(), false); assert.ok(Date.now() - t < 1000);
  assert.strictEqual(h.read().basis, 'assumption');
});
// the page's own functions: the Fed signal by sector, the blend, the card
const PROB = (fed, extra = {}) => load(['logit', 'invLogit', 'sigmoid', 'probCrossSignals', '_avg', 'blendProbabilities'], { file: 'pages/probability.js', globals: Object.assign({ fedRateExpectation: () => fed }, extra) });
test('Z324 Probability: rate-sensitive sectors get a headwind, banks a tailwind, the rest nothing', async () => {
  const on = (await fedEngine('2026-12-26T22:51:00Z')).read(), off = (await fedEngine('2026-12-26T22:51:00Z', { doc: null })).read();
  const sig = (fed, sector, direction = 'above') => PROB(fed).probCrossSignals({ ticker: 'X', direction }, { sector }, 100);
  for (const [sector, p] of [['Real Estate', 0.159], ['Utilities', 0.159], ['Technology', 0.269], ['Financials', 0.697], ['Energy', 0.458], ['Consumer Staples', 0.458]]) {
    const r = sig(on, sector); near(r.subSignals.fed, p, 0.001, sector); near(sig(on, sector, 'below').subSignals.fed, 1 - p, 0.001, sector + ' below');
    assert.deepStrictEqual([r.diag.fed.basis, r.diag.fed.expectedBpsChange], ['forecast', 50]);
    assert.strictEqual(sig(off, sector).subSignals.fed, 0.5, 'without the forecast: neutral, as before');
  }
  assert.strictEqual(sig(on, 'Healthcare').subSignals.fed, undefined);
  const pr = src('pages/probability.js'), i = pr.indexOf('window.Planning.ready()'), j = pr.indexOf('const crossResult = probCrossSignals(');
  assert.ok(i > 0 && i < j, 'the forecast is read before the number is computed');
});
test('Z324 the thesis card names the Fed input and what it rests on', async () => {
  const card = fed => {
    const cross = PROB(fed).probCrossSignals({ ticker: 'O', direction: 'above' }, { sector: 'Real Estate', revenueGrowth: 0.05 }, 60);
    const { renderThesisCard } = load(['renderThesisCard'], { file: 'pages/probability.js', globals: { etTradingDate: () => '2026-12-29', thesisRemainingDays: () => 90, fmt$: v => '$' + v, renderProbabilitySparkline: () => '', saveTheses: () => {}, state: { probability: { theses: [] } } } });
    const w = { ai: 0.35, hist: 0.18, val: 0.18, macro: 0.09, cross: 0.1, manual: 0.1 };
    return words(renderThesisCard({ id: 't', ticker: 'O', direction: 'above', strike: 65, days: 90, createdAt: '2026-12-26', manualPrior: 0.5, weights: w },
      { currentPrice: 60, sector: 'Real Estate', blended: 0.5, weights: w, components: { cross: cross.p, manual: 0.5 }, details: { cross }, diagnostics: {} }));
  };
  let t = card((await fedEngine('2026-12-26T22:51:00Z')).read());
  assert.ok(/2\/5 inputs: Fundamentals \d+% · Fed 16% · Fed: its own forecast, \+50bps by year-end/.test(t), t.slice(0, 900));
  t = card((await fedEngine('2026-12-26T22:51:00Z', { doc: null })).read()); assert.ok(t.includes('Fed 50% · Fed: no change assumed'));
  t = card((await fedEngine('2026-12-26T22:51:00Z', { userOdds: { '2027-01-27': { cut: 0, hold: 0, hike: 1 } } })).read()); assert.ok(t.includes('Fed: the odds on the Fed page'));
});
test('Z324 the Fed page shows the path the engine uses, and draws it again when the forecast arrives', async () => {
  const page = async opt => {
    const x = await fedEngine('2026-12-26T22:51:00Z', Object.assign({ hang: true }, opt)), D = clockAt('2026-12-26T22:51:00Z');
    const body = { innerHTML: '', draws: [], contains: () => false, querySelectorAll: () => [] }, slot = { innerHTML: '' };
    const doc = { activeElement: null, getElementById: id => (id === 'fed-body' ? body : id === 'fed-planning' ? slot : null) };
    const win = { Planning: Object.assign(x.P, { renderFed: async () => { if (opt.arrives) x.P._S.doc = CAL(); } }) };
    const g = { Date: D, window: win, document: doc, loadFedState: () => Object.assign(x.st, { history: [{ date: '2026-12-09', move: 'hold', bps: 0, rangeLow: 4, rangeHigh: 4.25 }] }), lastFomcDecision: () => null, syncFedDecisionsFromFred: async () => false, _priceMoveAfter: () => null, escapeHtml: v => String(v), appConfirm: async () => false };
    const { renderFedTab } = load(['_etParts', 'etTradingDate', 'nextFomcMeeting', 'blendedOddsFor', 'fedForecastPath', 'fedRateExpectation', 'renderFedTab'], { pre: FED_PRE, globals: g });
    renderFedTab(); const first = words(body.innerHTML);
    await new Promise(r => setTimeout(r, 20));
    return [first, words(body.innerHTML)];
  };
  let [a, b] = await page({ arrives: true });
  assert.ok(a.includes('No-Change Assumption · 2027 4.13%') && a.includes("The Fed's own forecast isn't used: it is still loading."), a.slice(0, 900));
  assert.ok(b.includes("Fed's Own Forecast · 2027 4.63% +50bps by year-end · the middle official on Dec 9, 2026 · not odds"), b.slice(0, 900));
  assert.ok(b.includes("the engine uses the Fed's own forecast : 4.625% at the end of 2027, against 4.125% today (+50bps)") && b.includes("uses the Fed's own forecast. Your odds then replace it for the whole year"), b);
  assert.ok(!/doesn't feed it|neutral \(50%\)/.test(b));
  [a, b] = await page({ arrives: false });
  assert.strictEqual(a, b); assert.ok(b.includes('that signal is neutral (50%)') || b.includes('At no change that signal is neutral'));
});

// ------------------------------------------------------------------------------------------------ z325 ---
// z325 (Claude Duet, 12-29): small fixes from the 12-26 audits for Opus (STATUS §1r entry 128)
test('Z325 SR-158 the header\'s per-source EPS and market cap convert with the stock (7203.T read "EPS $347.27" in yen)', () => {
  const a = src('app.js');
  const esc = /const EXCHANGE_SUFFIX_CURRENCY = \{[\s\S]*?\n\};/.exec(a)[0];
  const mk = (rowOf) => load(['_isCnIndexCode', 'rowUnitKind', '_tickerLocalCurrency', '_restoreLocalRow', 'normalizeRowToUSD', 'ensureRowNormalized', '_sourcesToUsd', '_valuationToUsd'], { pre: esc + `
    const _fxRateToUSD = c => (c === 'JPY' ? 0.00618 : null);
    const getStockbookRow = t => (${JSON.stringify(rowOf || {})})[t] || null; const window = {};` })._valuationToUsd;
  const toyota = () => ({ ticker: '7203.T', currency: 'USD', price: 3563, marketCap: 3563 * 13.0e9, eps: 347.27,
    _sources: { eps: [347.27, null, 2.15], marketCap: [3563 * 13.0e9, 22.0 * 13.0e9], pe: [10.26] } });
  const s = mk(null)(toyota());
  near(s.eps, 347.27 * 0.00618, 1e-9, 'the stock\'s own EPS converted (as before)');
  near(s._sources.eps[0], 347.27 * 0.00618, 1e-9, 'the sheet\'s yen EPS converts: about $2.15, not $347.27');
  assert.strictEqual(s._sources.eps[1], null);
  assert.strictEqual(s._sources.eps[2], 2.15, 'a source already in dollars is left alone');
  near(s._sources.marketCap[0], 3563 * 13.0e9 * 0.00618, 1, 'the yen market cap converts');
  assert.strictEqual(s._sources.marketCap[1], 22.0 * 13.0e9, 'a dollar market cap is left alone');
  assert.deepStrictEqual(s._sources.pe, [10.26], 'P/E has no unit');
  // the 'already in dollars' path: the book row's own pair converts a yen EPS that came with a dollar price
  const row = { ticker: '7203.T', currency: 'JPY', price: 22.02, _usdNormalized: true, _localPrice: 3563, _localCurrency: 'JPY', _fxRate: 0.00618,
    eps: 347.27 * 0.00618, _localFinancials: { eps: 347.27 } };
  const d = mk({ '7203.T': row })(Object.assign(toyota(), { price: 22.10 }));
  assert.strictEqual(d.price, 22.10, 'the dollar price stays');
  near(d.eps, 347.27 * 0.00618, 1e-9, 'its yen EPS converts by the book row\'s rate');
  near(d._sources.eps[0], 347.27 * 0.00618, 1e-9);
  // a US listing: nothing touched
  const us = mk(null)({ ticker: 'AAPL', currency: 'USD', price: 270, eps: 7.5, _sources: { eps: [7.5, 7.4] } });
  assert.deepStrictEqual(us._sources.eps, [7.5, 7.4]);
});

test('Z325 SR-86 the price chart\'s unit is the listing\'s own currency (2222.SR read "$26.28", 7203.T "$3,563.00")', () => {
  const a = src('app.js');
  const pre = /const EXCHANGE_SUFFIX_CURRENCY = \{[\s\S]*?\n\};/.exec(a)[0] + '\n' + /const CCY_SYMBOL = \{[\s\S]*?\};\nconst ccySymbol = [^\n]*/.exec(a)[0] + `
    const rowUnitKind = () => 'money'; const fmtFxRate = v => String(v);
    const ROWS = { '2222.SR': { ticker: '2222.SR', currency: 'USD', price: 7.01, _usdNormalized: true, _localPrice: 26.28, _localCurrency: 'SAR' },
                   '7203.T': { ticker: '7203.T', price: 22.02 }, 'AAPL': { ticker: 'AAPL', currency: 'USD' }, 'VOD.L': { ticker: 'VOD.L', currency: 'GBp' } };
    const getStockbookRow = t => ROWS[t] || null;`;
  const { _priceChartFormat } = load(['_tickerLocalCurrency', '_priceChartFormat'], { pre });
  assert.strictEqual(_priceChartFormat('2222.SR', false)(26.28), 'SAR 26.28', 'riyals, not dollars');
  assert.strictEqual(_priceChartFormat('7203.T', false, true)(3563), '¥3,563', 'yen on the axis');
  assert.strictEqual(_priceChartFormat('AAPL', false)(272.5), '$272.50');
  assert.strictEqual(_priceChartFormat('VOD.L', false)(72.4), '72.40p', 'pence stay pence');
});

test('Z325 SR-145 a coin on the tape is never called a close on a stock-market weekend (BTC-USD read "Dec 24 close")', () => {
  const a = src('app.js');
  const pre = 'const V_TAPE_STALE_MAX_MIN = 24 * 60;\nconst V_TAPE_LAST_CLOSE_MAX_MIN = 7 * 24 * 60;\nvar _ET_PARTS_FMT = null;\n'
            + a.slice(a.indexOf('\nconst MKT_OPEN_MIN'), a.indexOf('\n// Kept for back-compat with every existing call site'))
            + '\nconst _tapeChangePct = () => null;\nconst classifyAsset = t => (/-USD$/.test(t) ? "crypto" : "equity");\n';
  const sat = Date.parse('2026-12-26T18:30:00Z');
  const tape = { 'BTC-USD': { price: 49010.3, prevClose: 48500, currency: 'USD', converted: true, asOf: '2026-12-25T00:59:00Z', date: '2026-12-24' },
                 MSFT: { price: 466.10, prevClose: 460.21, currency: 'USD', converted: true, asOf: '2026-12-25T00:59:00Z', date: '2026-12-24' } };
  const f = load(['_etParts', '_closeLabelFor', 'vTapeCloseOf', 'vTapeLastClose', '_tapePriceOf', '_tapeClosedNow', '_tapeRowDate', '_tapeRowDayPct',
                  '_tapeFallbackCloseDate', '_tapeCloseTitle', '_tapeQuote'], { pre, globals: { VTAPE: { byTicker: tape }, vTapePrice: () => null } });
  // the book's current coin price on a Saturday: shown as it is, no close label
  let q = f._tapeQuote('BTC-USD', { ticker: 'BTC-USD', price: 49210.5, rawRow: { date: '2026-12-26' } }, sat);
  assert.strictEqual(q.price, 49210.5); assert.strictEqual(q.closeLabel, null, 'not "Dec 24 close"');
  // nothing current: the last tape price, 'as of' its day
  q = f._tapeQuote('BTC-USD', { ticker: 'BTC-USD', price: null }, sat);
  assert.strictEqual(q.price, 49010.3); assert.strictEqual(q.closeLabel, 'as of Dec 24');
  assert.strictEqual(f._tapeCloseTitle(q.closeLabel), 'Last price (as of Dec 24), not a live price');
  // a stock on the same Saturday keeps z313 / z320's dated close
  q = f._tapeQuote('MSFT', { ticker: 'MSFT', price: null }, sat);
  assert.strictEqual(q.closeLabel, 'Dec 24 close'); assert.strictEqual(f._tapeCloseTitle(q.closeLabel), 'Last close (Dec 24 close), not a live price');
});

test('Z325 SR-160 a visitor gets a plain line where Financials has no statements, the owner keeps the setup notes', () => {
  const { _finVisitorEmptyHtml } = load(['_finVisitorEmptyHtml'], { pre: "const escapeHtml = s => String(s);" });
  for (const q of [false, true]) {
    const h = _finVisitorEmptyHtml('7203.T', q);
    assert.ok(h.includes('7203.T') && /statements/.test(h), h);
    assert.ok(!/DevTools|FMP|quota|key|Console/i.test(h), 'no setup notes or dead ends for a visitor: ' + h);
  }
  const a = src('app.js'), lf = extract('loadFinancials');
  assert.ok(lf.includes("if (!getFmpKey() && !_finOwnerView()) { el.innerHTML = _finVisitorEmptyHtml(ticker, wantQuarterly); return; }"), 'no key, a visitor');
  assert.ok(lf.includes("if (!_finOwnerView()) { el.innerHTML = _finVisitorEmptyHtml(ticker, isQuarterly); return; }"), 'nothing from FMP, a visitor');
  assert.ok(lf.indexOf('_finVisitorEmptyHtml(ticker, isQuarterly)') < lf.indexOf('FMP daily quota (250) exhausted'), 'before the owner\'s text');
  const pd = extract('renderPublicDebt');
  assert.ok(pd.includes("${_finOwnerView() ? `<br>"), 'the DevTools line is the owner\'s only');
  const own = load(['_finOwnerView'], { pre: 'const isOwnerDevice = () => OWN;', globals: { OWN: true } })._finOwnerView;
  assert.strictEqual(own(), true);
});

test('Z325 SR-161 / SR-159 a fund gets no products picked from its description, and Products never shows the last ticker', async () => {
  const pre = `const getStockbookRow = t => ({ XLE: { ticker: 'XLE', isEtf: true }, CAT: { ticker: 'CAT', isEtf: false, isFund: false } })[t] || null;
    const classifyAssetRow = r => (r && r.isEtf ? 'etf' : 'equity'); const _rowLooksLikeFund = () => false;`;
  const { _companyIsFund } = load(['_companyIsFund'], { pre });
  assert.strictEqual(_companyIsFund({ ticker: 'XLE' }), true);
  assert.strictEqual(_companyIsFund({ ticker: 'CAT' }), false);
  const rp = extract('renderCompanyProducts');
  assert.ok(rp.includes("const extracted = isFund ? [] : extractProductsFromDescription("), 'no words picked for a fund');
  assert.ok(rp.includes("(isFund ? null : `https://www.${s.ticker.toLowerCase()}.com`)"), 'no guessed www.xle.com');
  assert.ok(src('pages/company.js').includes("if (enriched.description && !_isFund) {"), 'the overview\'s Products card too');
  // the ticker changes while Wikidata loads: the panel shows the new ticker's loading line, never XLE's catalog
  const el = { innerHTML: '' };
  const state = { stock: { ticker: 'XLE', name: 'Energy Select Sector SPDR', description: 'In the energy sector. It tracks GICS.' } };
  const env = { state, document: { getElementById: () => el }, escapeHtml: s => String(s),
    fetchTrapp2CompanyFacts: async () => { state.stock = { ticker: '7203.T' }; return { products: [], website: 'https://xle.com' }; } };
  const f = new Function(...Object.keys(env), extract('renderCompanyProducts') + '\nreturn renderCompanyProducts;')(...Object.values(env));
  await f();
  assert.ok(el.innerHTML.includes('Loading XLE products') && !/Catalog|xle\.com/.test(el.innerHTML), el.innerHTML);
  const rs = extract('renderSummary');
  assert.ok(rs.includes("state.valSubtab === 'company'") && rs.includes('onCompanyTabActive()'), 'a new ticker redraws an open Company panel');
});

test('Z325 SR-162 / SR-94 the market-statistics labels: a saved price isn\'t "live", a weak 1-year beta isn\'t shown as a beta, the short-interest count is named as the badge names it', () => {
  const window = {};
  const document = { addEventListener() {}, getElementById: () => null, querySelector: () => null, readyState: 'complete' };
  new Function('window', 'document', 'setTimeout', 'console', 'fetch', fs.readFileSync(path.join(ROOT, 'derived.js'), 'utf8'))(
    window, document, () => 0, { log() {}, warn() {} }, async () => ({ ok: false }));
  const M = window.MarketStats;
  M._S.doc = { tickers: { XLE: { px: 88.1, d: '2026-12-24', l52: [80, '2026-04-08'], h52: [99.3, '2026-01-30'], b1: [-0.15, 252, 0.01], b5: [0.49, 60, 0.08] },
                          COST: { px: 1051.8, d: '2026-12-24', l52: [900, '2026-04-08'], h52: [1100, '2026-02-12'], b1: [0.62, 252, 0.21] } } };
  const saved = M.blockHtml({ ticker: 'XLE', price: 88.1, priceSaved: true, priceSource: "Books' last saved price" });
  assert.ok(/saved price/.test(saved) && !/live price/.test(saved), 'XLE\'s books price is not tagged live');
  const live = M.blockHtml({ ticker: 'XLE', price: 88.1, priceSource: 'Yahoo (live)' });
  assert.ok(/live price/.test(live));
  assert.ok(/no reliable reading · R² 0\.01 \(slope -0\.15\)/.test(saved), 'XLE −0.15 with R² 0.01 is no beta');
  assert.ok(!/>-0\.15</.test(saved), 'the slope is not the cell\'s value');
  const cost = M.blockHtml({ ticker: 'COST', price: 1051.8, priceSource: 'Yahoo (live)' });
  assert.ok(/>0\.62</.test(cost) && /R² 0\.21 · 252 sessions/.test(cost), 'a beta the market explains is shown as before');
  const si = fs.readFileSync(path.join(ROOT, 'shortint.js'), 'utf8');
  assert.ok(si.includes("'Yahoo\\'s count (no SEC cover count)'") && !si.includes("'the trusted count (data/sec/shares.json)'"), 'the count is named as mcap.js names it');
});

test('Z325 SR-85 Pattern Read: a slow read for the last ticker never overwrites the new one ("PATTERN READ · QQQ" after BTC-USD)', async () => {
  const els = { 's-tic': { textContent: 'QQQ' } };
  const host = { dataset: {}, innerHTML: '', title: '' };
  const sec = { style: {}, insertBefore() {}, appendChild() {}, querySelector: () => null };
  const document = { addEventListener() {}, getElementById: id => els[id] || null, querySelector: s => (s === '#price-chart-section' ? sec : s === '#pat-pred' ? host : null),
                     createElement: () => ({ style: {} }), head: { appendChild() {} } };
  let release;
  const window = { RegimeCertainty: { load: () => new Promise(r => { release = r; }) } };
  new Function('window', 'document', 'setInterval', 'console', fs.readFileSync(path.join(ROOT, 'patterns.js'), 'utf8'))(window, document, () => 0, { log() {} });
  const T = window.__patternsTest;
  T.P.current = { templates: { flat_base: { direction: 'bullish', kind: 'pattern', label: 'Flat Base' } },
    tickers: { QQQ: { dt: '2026-12-24', cand: { flat_base: { p: '1111111', ok: true, pv: [['2026-12-23', 1, 'H']] } } } } };
  T.P.stats = { templates: {} }; T.P.signals = { signals: [] }; T.P.loadedAt = Date.now();
  const first = T.renderPrediction();                     // QQQ: waits on the regime file
  await new Promise(r => setTimeout(r, 0));
  els['s-tic'].textContent = 'BTC-USD';                   // the visitor loads BTC-USD meanwhile
  await T.renderPrediction();
  assert.ok(/BTC-USD/.test(host.innerHTML), host.innerHTML);
  release({ dialedIn: false });                           // the QQQ read finishes late
  await first;
  assert.ok(/PATTERN READ · BTC-USD/.test(host.innerHTML) && !/QQQ/.test(host.innerHTML), 'still BTC-USD: ' + host.innerHTML);
});

// ------------------------------------------------------------------------------------------------ z333 ---
test('Z333 SR-85 Pattern Read never shows the previous ticker: a slow load shows the new ticker at once, a ticker with no scan or no section leaves no old line', async () => {
  const els = { 's-tic': { textContent: 'USDJPY=X' } };
  const host = { dataset: {}, innerHTML: '', title: '', querySelector: () => null };
  const sec = { style: {}, insertBefore() {}, appendChild() {}, querySelector: () => null };
  const document = { addEventListener() {}, getElementById: id => els[id] || null, querySelector: s => (s === '#price-chart-section' ? sec : s === '#pat-pred' ? host : null),
                     createElement: () => ({ style: {} }), head: { appendChild() {} } };
  const waiting = []; let calls = 0;
  const fetch = url => { calls++; return new Promise(r => waiting.push(() => r({ ok: true, json: async () => (/current/.test(url)
    ? { templates: { flat_base: { direction: 'bullish', label: 'Flat Base' } }, tickers: { 'ETH-USD': { dt: '2026-12-29', cand: { flat_base: { p: '1111111', ok: true, pv: [['2026-12-28', 1, 'H']] } } } } }
    : /stats/.test(url) ? { templates: {} } : { signals: [] }) }))); };
  const window = { RegimeCertainty: { load: async () => ({ dialedIn: false }) } };
  new Function('window', 'document', 'setInterval', 'console', 'fetch', fs.readFileSync(path.join(ROOT, 'patterns.js'), 'utf8'))(window, document, () => 0, { log() {} }, fetch);
  const T = window.__patternsTest;
  const tick = () => new Promise(r => setTimeout(r, 0));
  // the shared files are slow: USDJPY=X's poll waits on them
  const p1 = T.renderPrediction();
  assert.ok(/PATTERN READ · USDJPY=X/.test(host.innerHTML) && /reading/.test(host.innerHTML), 'its own line at once: ' + host.innerHTML);
  // NESN.SW is opened while they load: its own line at once, never USDJPY=X's
  els['s-tic'].textContent = 'NESN.SW';
  const p2 = T.renderPrediction();
  assert.ok(/PATTERN READ · NESN\.SW/.test(host.innerHTML) && !/USDJPY/.test(host.innerHTML), host.innerHTML);
  await tick(); await T.renderPrediction();                 // more polls while loading start no second load
  assert.strictEqual(calls, 3, 'one load of the three shared files, not one per poll');
  waiting.forEach(f => f()); await p1; await p2; await tick();
  assert.ok(/no pattern scan for NESN\.SW/.test(host.innerHTML) && !/USDJPY/.test(host.innerHTML), 'a ticker with no scan says so: ' + host.innerHTML);
  // ETH-USD next: its full read, with ETH's name only
  els['s-tic'].textContent = 'ETH-USD';
  const p3 = T.renderPrediction();
  assert.ok(/PATTERN READ · ETH-USD/.test(host.innerHTML) && !/NESN/.test(host.innerHTML), 'not NESN.SW while ETH-USD reads: ' + host.innerHTML);
  await p3;
  assert.ok(/PATTERN READ · ETH-USD/.test(host.innerHTML) && /Flat Base/.test(host.innerHTML), host.innerHTML);
  // a ticker whose chart section is hidden, or no ticker on screen: no old line left
  sec.style.display = 'none'; await T.renderPrediction();
  assert.strictEqual(host.innerHTML, '', 'hidden section: the old read is cleared');
  sec.style.display = ''; els['s-tic'].textContent = '—'; host.innerHTML = 'PATTERN READ · ETH-USD'; host.dataset.t = 'ETH-USD';
  await T.renderPrediction();
  assert.strictEqual(host.innerHTML, '', 'no ticker shown: the old read is cleared');
});

// ------------------------------------------------------------------------------------------------ z365 ---
// The 12-30 site check (STATUS §1r entry 166): SR-240 ZC=F's quote bar mixed cents and dollars, SR-241 EURGBP=X opened
// turned over 'vs the dollar', SR-85 Pattern Read kept the ticker before for the seconds a new one loads.
function z365Kit(rows, state) {
  const app = src('app.js');
  const pre = /const EXCHANGE_SUFFIX_CURRENCY = \{[\s\S]*?\n\};/.exec(app)[0] + '\n' + /const CCY_SYMBOL = \{[\s\S]*?\};/.exec(app)[0] +
    "\nconst ccySymbol = c => CCY_SYMBOL[c] || (c + ' ');\nconst _fxRateToUSD = c => (c === 'USD' ? 1 : null);";
  return load(['usCentsQuote', '_isCnIndexCode', 'rowUnitKind', '_tickerLocalCurrency', '_restoreLocalRow', 'normalizeRowToUSD', 'ensureRowNormalized',
    '_sourcesToUsd', '_valuationToUsd', '_priceChartFormat', 'fxCrossSides', 'fxInvertOn', 'fxInvertTitle', '_fxViewCell'],
    { pre, globals: { getStockbookRow: t => rows[String(t || '').toUpperCase()] || null, state, fmtFxRate: v => (+v).toFixed(4) } });
}
test('Z365 SR-240 a future quoted in US cents is valued in dollars: ZC=F 443.25 cents reads $4.4325, a dollar future is left alone', () => {
  const rows = { 'ZC=F': { ticker: 'ZC=F', price: 443, currency: 'USX' }, 'CL=F': { ticker: 'CL=F', price: 76.87, currency: 'USD' } };
  const K = z365Kit(rows, { priceChart: {} });
  const corn = { ticker: 'ZC=F', price: 443.25, currency: 'USD', priorClose: 445.75, high52: 543, low52: 402, sheetRow: { currency: 'USX' } };
  assert.ok(K.usCentsQuote('ZC=F', corn) && K.usCentsQuote('zc=f') && !K.usCentsQuote('CL=F') && !K.usCentsQuote('AAPL', { ticker: 'AAPL', currency: 'USD' }));
  K._valuationToUsd(corn);
  near(corn.price, 4.4325, 1e-9, 'price'); near(corn.priorClose, 4.4575, 1e-9, 'prev close');
  near(corn.high52, 5.43, 1e-9, 'high'); near(corn.low52, 4.02, 1e-9, 'low');
  assert.ok(corn.currency === 'USX' && corn._usdNormalized && corn._fxRate === 0.01, JSON.stringify(corn));
  near(rows['ZC=F'].price, 4.43, 1e-9, 'the book row the strip reads, in dollars too');
  // no book row yet: the stock's own book line says cents
  const wheat = { ticker: 'ZW=F', price: 548.75, currency: 'USD', sheetRow: { currency: 'USX' } };
  K._valuationToUsd(wheat); near(wheat.price, 5.4875, 1e-9);
  // a dollar future, and a price that already came in dollars, stay as they are
  const oil = { ticker: 'CL=F', price: 76.87, currency: 'USD' }; K._valuationToUsd(oil); assert.strictEqual(oil.price, 76.87);
  const already = { ticker: 'ZC=F', price: 4.4325, currency: 'USD' }; K._valuationToUsd(already); near(already.price, 4.4325, 1e-9, 'not turned twice');
  // the six the books quote in cents (master.csv, 12-30): corn, wheat, soybeans, coffee, sugar, cotton - by their column, not a list
  assert.ok(!/ZC=F|KC=F/.test(extract('usCentsQuote')), 'read from the books\' currency column');
});
test('Z365 SR-240 the quote strip, the header and the price chart print a cents future in one unit, to the quarter cent', () => {
  const row = { ticker: 'ZC=F', price: 443, currency: 'USX', rawRow: { priceopen: '445', high: '446', low: '443', closeyest: '445.75', change: '-2.5', changepct: '-0.56', volume: '39000', date: '2026-12-30' } };
  const rows = { 'ZC=F': row }, state = { priceChart: {}, stock: null };
  const K = z365Kit(rows, state);
  const stock = { ticker: 'ZC=F', price: 443.25, currency: 'USD', sheetRow: { currency: 'USX' } };
  K._valuationToUsd(stock); state.stock = stock;
  const els = {}, el = id => (els[id] = els[id] || { id, style: {}, textContent: '', className: '' });
  const fmt$ = (n, dec = 2) => (n == null || !isFinite(n) ? '—' : (n < 0 ? '-' : '') + '$' + Math.abs(n).toFixed(dec));
  const strip = new Function('document', 'getStockbookRow', 'rowUnitKind', 'usCentsQuote', 'fmt$', 'fmtFxRate', extract('renderTodayStrip') + '\nreturn renderTodayStrip;')(
    { getElementById: el }, t => rows[t] || null, K.rowUnitKind, K.usCentsQuote, fmt$, v => String(v));
  strip(stock);
  const shown = ['today-last', 'today-open', 'today-high', 'today-low', 'today-prevclose'].map(id => el(id).textContent);
  assert.deepStrictEqual(shown, ['$4.4325', '$4.4500', '$4.4600', '$4.4300', '$4.4575'], 'the 12-30 strip read $443.25 beside $4.45');
  assert.strictEqual(el('today-change').textContent, '-0.0250');
  assert.ok(extract('renderSummary').includes('fmt$(s.price, usCentsQuote(s.ticker, s) ? 4 : 2)'), 'the header price too ($443.25 on 12-30)');
  // the chart: dollars to the quarter cent, never '$443.25' or 'USX 443.25'
  const f = K._priceChartFormat('ZC=F', false), ax = K._priceChartFormat('ZC=F', false, true);
  assert.strictEqual(f(4.4325), '$4.4325'); assert.strictEqual(ax(4.5), '$4.50');
  assert.strictEqual(K._priceChartFormat('CL=F', false)(76.87), '$76.87', 'a dollar future as before');
});
test('Z365 SR-240 the shared price chart turns a cents future\'s closes, today\'s price and its 1D bars into dollars (UNITS reads the cents itself)', () => {
  const row = { ticker: 'ZC=F', price: 443, currency: 'USX' };
  const state = { priceChart: { ticker: 'ZC=F', history: [{ date: '2026-12-29', price: 445.75 }, { date: '2026-12-30', price: 443.25 }] }, stock: { ticker: 'ZC=F', currency: 'USX' } };
  const rows = { 'ZC=F': row };
  const K = z365Kit(rows, state);
  let cfg = null, numSeen = null;
  const els = {}, el = id => (els[id] = els[id] || { id, style: {}, classList: { toggle() {} }, dataset: {}, title: '', appendChild() {} });
  const wrap = el('wrap'); const sec = { querySelector: () => wrap };
  const document = { getElementById: id => (id === 'price-chart-section' ? sec : id === 'price-vchart' ? el(id) : el(id)), createElement: () => ({ style: {} }) };
  const run = (numeraire) => new Function('document', 'state', 'window', 'getStockbookRow', 'fxInvertOn', 'fxCrossSides', 'fxInvertTitle', 'usCentsQuote', '_priceChartFormat',
    '_priceChartLive', 'renderPriceChartStats', extract('_renderPriceChartShared') + '\nreturn _renderPriceChartShared;')(
    document, state, { VChart: { mountSeriesChart: (m, c) => { cfg = c; } }, Numeraire: numeraire }, t => rows[t] || null, K.fxInvertOn, K.fxCrossSides, K.fxInvertTitle,
    K.usCentsQuote, K._priceChartFormat, (tk, tx) => ({ d: '2026-12-31', v: tx(442.5), label: 'live' }), () => {})();
  assert.strictEqual(run(null), true);
  near(cfg.daily[cfg.daily.length - 1].c, 4.4325, 1e-9, 'last close'); near(cfg.live.v, 4.425, 1e-9, 'today');
  near(cfg.tx(446), 4.46, 1e-9, '1D bars'); assert.strictEqual(cfg.fmt(cfg.daily[1].c), '$4.4325');
  // with UNITS on, the unit module gets the closes as the books hold them (cents) and converts them itself
  run({ active: () => true, chart: (tk, daily) => { numSeen = daily; return null; } });
  assert.strictEqual(numSeen[1].c, 443.25);
});
test('Z365 SR-241 a pair without the dollar opens as quoted and says its currencies: EURGBP=X 0.834 GBP per EUR, not \'inverted (value vs the dollar)\'', () => {
  const state = { priceChart: { ticker: 'EURGBP=X', history: [{ date: '2026-12-29', price: 0.8351 }, { date: '2026-12-30', price: 0.8342 }] }, stock: { ticker: 'EURGBP=X' } };
  const K = z365Kit({}, state);
  assert.strictEqual(K.fxInvertOn('EURGBP=X'), false, 'the 12-30 chart opened at 1.1988');
  assert.ok(!K.fxInvertOn('EURJPY=X') && !K.fxInvertOn('AUDJPY=X') && !K.fxInvertOn('GBPCHF=X'), 'every cross');
  // the dollar pairs as they were: quoted in dollars as quoted, the others turned to dollars a unit
  assert.ok(!K.fxInvertOn('EURUSD=X') && !K.fxInvertOn('GBPUSD=X') && K.fxInvertOn('USDJPY=X') && K.fxInvertOn('JPY=X') && K.fxInvertOn('USDKRW=X'));
  // your toggle for the pair still wins
  state.priceChart.fxInvertFor = 'EURGBP=X'; state.priceChart.fxInvert = true; assert.strictEqual(K.fxInvertOn('EURGBP=X'), true); delete state.priceChart.fxInvertFor;
  assert.deepStrictEqual(K.fxCrossSides('eurgbp=x'), { base: 'EUR', quote: 'GBP' });
  assert.ok(K.fxCrossSides('EURUSD=X') === null && K.fxCrossSides('USDJPY=X') === null && K.fxCrossSides('JPY=X') === null && K.fxCrossSides('ZC=F') === null);
  assert.ok(/GBP per EUR</.test(K._fxViewCell('EURGBP=X', false)) && /EUR per GBP \(inverted\)/.test(K._fxViewCell('EURGBP=X', true)));
  assert.ok(/\$\/unit \(inverted\)/.test(K._fxViewCell('USDJPY=X', true)) && K._fxViewCell('EURUSD=X', false) === '', 'dollar pairs as before');
  const btn = { title: 'Toggle between USD/foreign (rate) and foreign/USD (decimal value vs the dollar)', dataset: {} };
  K.fxInvertTitle(btn, K.fxCrossSides('EURGBP=X')); assert.ok(/GBP per EUR/.test(btn.title) && !/USD/.test(btn.title), btn.title);
  K.fxInvertTitle(btn, null); assert.ok(/vs the dollar/.test(btn.title), 'a dollar pair gets the page\'s own words back');
  // the chart: drawn as quoted, titled with its currencies
  let cfg = null;
  const els = {}, el = id => (els[id] = els[id] || { id, style: {}, classList: { toggle() {} }, dataset: {}, title: '', appendChild() {} });
  const sec = { querySelector: () => el('wrap') };
  const draw = tk => { state.priceChart.ticker = tk; state.stock = { ticker: tk };
    return new Function('document', 'state', 'window', 'getStockbookRow', 'fxInvertOn', 'fxCrossSides', 'fxInvertTitle', 'usCentsQuote', '_priceChartFormat',
    '_priceChartLive', 'renderPriceChartStats', extract('_renderPriceChartShared') + '\nreturn _renderPriceChartShared;')(
    { getElementById: id => (id === 'price-chart-section' ? sec : el(id)), createElement: () => ({ style: {} }) }, state,
    { VChart: { mountSeriesChart: (m, c) => { cfg = c; } } }, () => null, K.fxInvertOn, K.fxCrossSides, K.fxInvertTitle, K.usCentsQuote, K._priceChartFormat, () => null, () => {})(); };
  draw('EURGBP=X');
  assert.ok(/GBP per EUR/.test(cfg.title) && !/vs the dollar|inverted/.test(cfg.title) && cfg.tx === null, cfg.title);
  near(cfg.daily[1].c, 0.8342, 1e-9, 'as quoted');
  draw('USDJPY=X');
  assert.ok(/inverted \(value vs the dollar\)/.test(cfg.title), 'a dollar pair\'s title as before: ' + cfg.title);
});
test('Z365 SR-240 the market statistics read a cents future in dollars: 52W $4.02 - $5.43 and -18.4 % from the high, not -99 %', () => {
  const window = {};
  const document = { addEventListener() {}, getElementById: () => null, querySelector: () => null, readyState: 'complete' };
  const rows = { 'ZC=F': { ticker: 'ZC=F', currency: 'USX' } };
  const K = z365Kit(rows, { priceChart: {} });
  new Function('window', 'document', 'setTimeout', 'console', 'fetch', 'usCentsQuote', 'fmt$', fs.readFileSync(path.join(ROOT, 'derived.js'), 'utf8'))(
    window, document, () => 0, { log() {}, warn() {} }, async () => ({ ok: false }), K.usCentsQuote, (n, d = 2) => '$' + (+n).toFixed(d));
  const M = window.MarketStats;
  M._S.doc = { tickers: { 'ZC=F': { px: 443.25, d: '2026-12-30', l52: [402, '2026-08-12'], h52: [543, '2026-03-02'], m50: 444.57, m200: 459.08, ath: [831.25, '2022-05-12'], dv20: 1.73e9, n: 6600, f: '2000-07-17' },
                          'CL=F': { px: 76.87, d: '2026-12-30', l52: [60, '2026-04-08'], h52: [90, '2026-01-30'] } } };
  const h = M.blockHtml({ ticker: 'ZC=F', price: 4.4325, currency: 'USX', priceSource: 'Yahoo (live)' });
  assert.ok(h.includes('$4.02 – $5.43') && h.includes('$4.45') && h.includes('$4.59') && h.includes('$8.31'), 'range and averages in dollars');
  assert.ok(/−18\.4%|-18\.4%/.test(h) && !/99\.\d%/.test(h), 'from the 52-week high');
  assert.ok(!/USX/.test(h) && !/\$443|\$402\.00/.test(h), 'no cents with a dollar sign, no USX');
  const oil = M.blockHtml({ ticker: 'CL=F', price: 76.87, currency: 'USD', priceSource: 'Yahoo (live)' });
  assert.ok(oil.includes('$60.00 – $90.00'), 'a dollar future as before');
});
test('Z365 SR-240 the TA chart prints a cents future in dollars and says so; a dollar listing\'s chart is unchanged', () => {
  const ta = src('tachart.js');
  const usdM = /  let CENTS = 1;\n  function usd\(v, d\) \{[\s\S]*?\n  \}\n/.exec(ta), axM = /  function axisLabel\(v, mode, step\) \{[\s\S]*?\n  \}\n/.exec(ta);
  assert.ok(usdM && axM, 'usd() and axisLabel() in tachart.js');
  const mk = cents => new Function('fin', 'num', 'usdRaw', 'uNum', `let UNIT = null, LOCAL = null;\n${usdM[0]}\n${axM[0]}\nCENTS = ${cents};\nreturn { usd, axisLabel };`)(
    v => v != null && isFinite(v), (v, d) => Number(v).toLocaleString('en-US', { minimumFractionDigits: d, maximumFractionDigits: d }),
    (v, d) => { const a = Math.abs(v); if (d == null) d = a >= 1000 ? 0 : a >= 1 ? 2 : a >= 0.01 ? 3 : 4; return (v < 0 ? '−$' : '$') + Number(a).toLocaleString('en-US', { minimumFractionDigits: d, maximumFractionDigits: d }); }, a => String(a));
  const c = mk(0.01), d = mk(1);
  assert.strictEqual(c.usd(443.25), '$4.4325', 'was $443.25');
  assert.strictEqual(c.axisLabel(450, 'price', 10), '$4.50'); assert.strictEqual(c.axisLabel(443.25, 'price', 0.25), '$4.4325');
  assert.strictEqual(c.axisLabel(5, 'pct', 1), '+5%', 'a percent axis is a percent');
  assert.strictEqual(d.usd(443.25), '$443.25'); assert.strictEqual(d.axisLabel(450, 'price', 10), '$450');
  assert.ok(ta.includes("CENTS = !U && !LOCAL && typeof usCentsQuote === 'function'") && /exchange quotes \$\{esc\(T\)\} in US cents/.test(ta));
});
test('Z365 SR-85 Pattern Read names the ticker being loaded at once, not the one before (SOL-USD showed \'no pattern scan for 7203.T\', 12-30)', async () => {
  const els = { 's-tic': { textContent: '7203.T' }, 'fetch-btn': { disabled: false }, ticker: { value: '7203.T' } };
  const host = { dataset: {}, innerHTML: '', title: '', querySelector: () => null };
  const sec = { style: {}, insertBefore() {}, appendChild() {}, querySelector: () => null };
  const document = { addEventListener() {}, getElementById: id => els[id] || null, querySelector: s => (s === '#price-chart-section' ? sec : s === '#pat-pred' ? host : null),
                     createElement: () => ({ style: {} }), head: { appendChild() {} } };
  let observed = null;
  class MutationObserver { constructor(f) { observed = f; } observe() {} }
  const window = { RegimeCertainty: { load: async () => ({ dialedIn: false }) } };
  new Function('window', 'document', 'setInterval', 'console', 'MutationObserver', fs.readFileSync(path.join(ROOT, 'patterns.js'), 'utf8'))(window, document, () => 0, { log() {} }, MutationObserver);
  const T = window.__patternsTest;
  T.P.current = { templates: { flat_base: { direction: 'bullish', kind: 'pattern', label: 'Flat Base' } },
    tickers: { 'SOL-USD': { dt: '2026-12-29', cand: { flat_base: { p: '1111111', ok: true, pv: [['2026-12-28', 1, 'H']] } } } } };
  T.P.stats = { templates: {} }; T.P.signals = { signals: [] }; T.P.loadedAt = Date.now();
  await T.renderPrediction();
  assert.ok(/no pattern scan for 7203\.T/.test(host.innerHTML), host.innerHTML);
  // the visitor opens SOL-USD: the button reads 'Loading…', the summary still says 7203.T while the quote loads
  els.ticker.value = 'sol-usd '; els['fetch-btn'].disabled = true;
  assert.strictEqual(T.loadingTicker(), 'SOL-USD');
  assert.ok(typeof observed === 'function', 'the line follows the button and the summary, not only the poll');
  observed();
  assert.ok(/PATTERN READ · SOL-USD/.test(host.innerHTML) && /reading/.test(host.innerHTML) && !/7203/.test(host.innerHTML), 'at once: ' + host.innerHTML);
  await T.renderPrediction();                                  // more polls while it loads change nothing
  assert.ok(!/7203/.test(host.innerHTML), host.innerHTML);
  // the quote lands: the summary says SOL-USD, the button is back - its own read
  els['s-tic'].textContent = 'SOL-USD'; els['fetch-btn'].disabled = false;
  await T.renderPrediction();
  assert.ok(/PATTERN READ · SOL-USD/.test(host.innerHTML) && /Flat Base/.test(host.innerHTML), host.innerHTML);
  // a reload of the ticker on screen keeps its read
  els['fetch-btn'].disabled = true; els.ticker.value = 'SOL-USD';
  await T.renderPrediction();
  assert.ok(/Flat Base/.test(host.innerHTML), 'the same ticker again: ' + host.innerHTML);
});

// ------------------------------------------------------------------------------------------------ z326 ---
test('Z326 the review fixes (Opus): tape labels, thesis level words, list targets, month-end holidays, one row per thesis, the roll, sources at par', async () => {
  const app = src('app.js');
  // 1. a group's label rides on the first ticker it adds (TOP LOSERS / MAGNIFICENT 7 went unlabelled behind a duplicate)
  assert.ok(app.includes("addGroup(topLosers.map(r => r.ticker), 'TOP LOSERS', 'loser');") && app.includes("addGroup(MAG_7, 'MAGNIFICENT 7');"));
  assert.ok(!/forEach\(\(t, i\) => addItem\(t, \{ groupLabel: i === 0/.test(app));
  const g = load(['thesisDirectionWords']);
  const d = x => g.thesisDirectionWords(x).direction;
  assert.strictEqual(d('CRWV under $100 for year end'), 'below');
  assert.strictEqual(d('NVDA over 2027 to $250'), null);            // a year, not a level
  assert.strictEqual(d('less than 10% upside, target $90'), null);  // a share
  assert.strictEqual(d('more than 2x from here'), null);            // a multiple
  assert.strictEqual(d('over 3 months to 300'), null);              // a span of time
  assert.strictEqual(d('TSLA beyond 2026: over $500'), 'above');    // the next number is the level
  assert.strictEqual(d('sub-$100 by June'), 'below');
  assert.strictEqual(d('below 1,000 by Q2'), 'below');
  // 3. analystcalls.js
  const vm = require('vm'), sb = { window: {}, localStorage: { getItem: () => null, setItem() {} }, console, Date, Math, JSON };
  vm.createContext(sb); vm.runInContext(src('analystcalls.js'), sb);
  const A = sb.window.AnalystCalls;
  assert.deepStrictEqual(JSON.parse(JSON.stringify(A.listTarget(' 2026-2027 view: 7,500'))), { target: 7500, low: null, high: null });
  assert.deepStrictEqual(JSON.parse(JSON.stringify(A.listTarget(' 8,200-8,400'))), { target: null, low: 8200, high: 8400 });
  assert.deepStrictEqual(JSON.parse(JSON.stringify([A.horizonIn('Q2 2027'), A.horizonIn("3Q'27"), A.horizonIn('1H27'), A.horizonIn('H2 2027'), A.horizonIn('2026-2027 view')])),
    [{ year: 2027, month: 6 }, { year: 2027, month: 9 }, { year: 2027, month: 6 }, { year: 2027, month: 12 }, { year: 2027, month: 12 }]);
  assert.deepStrictEqual([A.lastWeekday(2027, 5), A.lastWeekday(2024, 3), A.lastWeekday(2029, 3), A.lastWeekday(2027, 12), A.lastWeekday(2027, 6)],
    ['2027-05-28', '2024-03-28', '2029-03-29', '2027-12-31', '2027-06-30']);
  assert.ok(src('analystcalls.js').includes('const off = hits[h].end - hits[h].start, after = part.slice(off).search('));
  // 4. one row per thesis: a second thesis on a ticker no longer sends the same key twice (Postgres refused the whole sync)
  const sent = [];
  const k = load(['analyticsSupabasePushKV', 'analyticsPushedWords'], {
    pre: 'let _analyticsLastPushError = null, _analyticsLastPushCounts = null;',
    globals: {
      analyticsSupabaseConfigured: () => true, _analyticsOwnerDevice: () => true, portAuthSignedIn: () => true, portAuthEnsureFresh: async () => true,
      getAnalyticsSupabaseUrl: () => 'https://x.supabase.co', _analyticsWriteHeaders: h => h,
      loadTheses: () => [{ id: 't1', ticker: 'NVDA' }, { id: 't2', ticker: 'nvda' }, { id: 't3', ticker: 'CRWV' }],
      loadCalls: () => [{ id: 'c1' }], scoreCall: c => c, callsBySource: () => [{ source: 'Me' }],
      fetch: async (url, o) => { sent.push(JSON.parse(o.body)); return { ok: true, status: 201, text: async () => '' }; },
    },
  });
  const n = await k.analyticsSupabasePushKV();
  const keys = sent[0].map(r => r.key);
  assert.deepStrictEqual(keys.slice(0, 3), ['probability:NVDA', 'probability:NVDA:t2', 'probability:CRWV']);
  assert.strictEqual(new Set(keys).size, keys.length);
  assert.strictEqual(n, 8);
  assert.strictEqual(k.analyticsPushedWords(n), '3 theses, 1 call and 4 leaderboards');
  // 5. the winner roll uses the planned hold when horizonDays is blank (it rolled 7 days for a 180-day plan)
  assert.ok(app.includes('bet.horizonDays = ageDays + Math.max(7, Math.round(betHoldDays(bet) * 0.4));'));
  // 6. a source already in dollars isn't converted again at a rate near 1 (EUR), nor is the converted EPS itself
  const u = load(['_sourcesToUsd']);
  const st = { eps: 5.40, _localFinancials: { eps: 5.00 }, marketCap: 108e9, _localMarketCap: 100e9, _sources: { eps: [5.0, 5.40], marketCap: [100e9] } };
  u._sourcesToUsd(st, null);
  assert.ok(Math.abs(st.eps - 5.40) < 1e-9 && Math.abs(st._sources.eps[0] - 5.40) < 1e-9 && Math.abs(st._sources.eps[1] - 5.40) < 1e-9, JSON.stringify(st));
  const jp = { eps: 2.2, _localFinancials: { eps: 347.27 }, _sources: { eps: [347.27, 2.2] } };
  u._sourcesToUsd(jp, null);
  assert.ok(Math.abs(jp._sources.eps[0] - 2.2) < 1e-9 && jp._sources.eps[1] === 2.2 && jp.eps === 2.2);
  // the stamps
  const bn = +((/var APP_JS_BUILD = '20260615z(\d+)'/.exec(app) || [])[1] || 0);      // z326 or a later build (z329-z332 stacked on it)
  assert.ok(bn >= 326 && src('index.html').includes(`app.js?v=20260615z${bn}`) && src('index.html').includes(`var want = '20260615z${bn}'`));
  assert.ok(/analystcalls\.js\?v=20260615z(32[6-9]|3[3-9]\d)/.test(src('index.html')));
});

// ------------------------------------------------------------------------------------------------ z329 ---
test('Z329 Bets: the chart ends on the top card - dividends on their ex-date (SR-116), a day without a mark keeps the last one (SR-117)', () => {
  const closes = { AAA: [['2026-12-01', 100], ['2026-12-02', 110], ['2026-12-03', 120], ['2026-12-04', 130]],
                   BBB: [['2026-12-01', 50], ['2026-12-02', 55], ['2026-12-03', 5000], ['2026-12-04', 60]] };
  const cache = {};
  for (const [k, v] of Object.entries(closes)) cache[k] = v.map(([d, c]) => ({ d, c }));
  const f = load(['botReconstructEquityCurve', '_betTrimEvents', '_betExitRealized', '_betDividendsTo'], {
    globals: { _botCloseCache: cache, _botIsTradingDay: d => ![0, 6].includes(new Date(d + 'T12:00:00Z').getUTCDay()), _botHeld24h: () => false,
               _botSharesOn: b => b.shares, _botFxAt: () => 1, BOT_STARTING_BANKROLL: 100000, lastTradingDate: () => '2026-12-04' },
  });
  const bot = { transactions: [], bets: [
    { id: 'a', ticker: 'AAA', direction: 'long', status: 'open', entryDate: '2026-12-01', entryPrice: 100, shares: 10, dividends: [{ exDate: '2026-12-03', amount: 10 }] },
    { id: 'b', ticker: 'BBB', direction: 'long', status: 'open', entryDate: '2026-12-01', entryPrice: 50, shares: 100 },
  ] };
  const c = f.botReconstructEquityCurve(bot).filter(p => !p.basis).map(p => [p.date, p.value]);
  assert.deepStrictEqual(c, [['2026-12-01', 100000], ['2026-12-02', 100600], ['2026-12-03', 100710], ['2026-12-04', 101310]]);
  assert.strictEqual(f._betDividendsTo(bot.bets[0], '2026-12-02'), 0);
  assert.strictEqual(f._betDividendsTo(bot.bets[0], null), 10);
  const app = src('app.js');
  assert.ok(app.includes('const ledgerLive = +(BOT_STARTING_BANKROLL + capital + closedPnl + partials + dividends + openUnreal).toFixed(2);'));
  assert.ok(app.includes("try { _openUnreal = botTickerLedger((bot.bets || []).filter(b => b.status === 'open'), _botPriceOf).totalUnrealized; }"));
});

// ------------------------------------------------------------------------------------------------ z330 ---
test('Z330 the calls scorecard by his rules: a dated target settles at its date, a level or range loses when broken, an undated target is open until reached', () => {
  const f = load(['callOutcome', '_callCloses', 'rangeCallOutcome']);
  const S = rows => rows.map(([d, c]) => ({ date: d, close: c }));
  const st = (c, series, live, today, entry) => f.callOutcome(c, series, live, today, entry).status;
  // 1. 'UBS: SPY to $900 by end of 2027' - neither until 1/1/28, then above or below
  const t900 = { date: '2026-12-29', target: 900, horizon: '2027-12-31', direction: 'bullish' };
  assert.strictEqual(st(t900, S([['2027-06-01', 950]]), 950, '2027-06-02', 690), 'open');          // past 900 in June: still open
  assert.strictEqual(st(t900, S([['2027-12-31', 950]]), 950, '2028-01-03', 690), 'win');
  assert.strictEqual(st(t900, S([['2027-06-01', 950], ['2027-12-31', 850]]), 860, '2028-01-03', 690), 'loss');
  // 2. 'stays within 500-800 by year end' - 801 tomorrow is a loss at once (a close, or the live price)
  const rg = { kind: 'range', date: '2026-12-29', periodStart: '2026-12-29', targetLow: 500, targetHigh: 800, horizon: '2027-12-31', rangeRule: 'close' };
  assert.strictEqual(st(rg, S([['2026-12-30', 801]]), 790, '2027-01-04', 690), 'loss');
  assert.strictEqual(st(rg, S([['2026-12-29', 700]]), 801, '2026-12-30', 690), 'loss');
  assert.strictEqual(st(rg, S([['2026-12-29', 700]]), 720, '2026-12-30', 690), 'open');
  // 3. "won't sink to 650 by EOY 2027" - reaching 650 loses
  const fl = { kind: 'floor', touch: true, level: 650, date: '2026-12-29', horizon: '2027-12-31' };
  assert.strictEqual(st(fl, S([['2027-03-01', 650]]), 700, '2027-03-02', 690), 'loss');
  assert.strictEqual(st(fl, S([['2027-12-31', 700]]), 700, '2028-01-03', 690), 'win');
  // 4. 'stays below 800' with no date - over 800 loses; never broken stays open
  const ce = { kind: 'ceiling', level: 800, date: '2026-12-29' };
  assert.strictEqual(st(ce, S([['2027-02-01', 801]]), 790, '2027-02-02', 690), 'loss');
  assert.strictEqual(st(ce, S([['2027-02-01', 790]]), 790, '2027-02-02', 690), 'open');
  assert.strictEqual(st(ce, S([['2027-02-01', 790]]), 800, '2027-02-02', 690), 'open');               // 800 is not over 800
  // 5. 'SPY to 800' with no date - a win when reached, otherwise open with how far it has to go
  const t800 = { date: '2026-12-29', target: 800, direction: 'bullish' };
  assert.strictEqual(st(t800, S([['2027-05-01', 801]]), 760, '2027-06-01', 690), 'win');
  const o = f.callOutcome(t800, S([['2027-05-01', 760]]), 760, '2027-06-01', 690);
  assert.strictEqual(o.status, 'open'); assert.ok(/no date - \+5\.3% to \$800/.test(o.reason), o.reason);
  // 6. closed out: a target he closes is a loss; a settled result is never changed by it
  assert.strictEqual(st(Object.assign({ closedOut: { at: '2027-06-01', as: 'loss' } }, t800), S([['2027-05-01', 760]]), 760, '2027-06-01', 690), 'loss');
  assert.strictEqual(st(Object.assign({ closedOut: { at: '2027-06-01', as: 'loss' } }, t800), S([['2027-05-01', 801]]), 760, '2027-06-01', 690), 'win');
  // 'won't reach 900' becomes a ceiling over the price at the call
  assert.strictEqual(st({ kind: 'avoid', level: 900, date: '2026-12-29' }, S([['2027-03-01', 900]]), 880, '2027-03-02', 690), 'loss');
  // the parser: who said it, and a level call
  const vm = require('vm'), sb = { window: {}, localStorage: { getItem: () => null, setItem() {} }, console, Date, Math, JSON };
  vm.createContext(sb); vm.runInContext(src('analystcalls.js'), sb);
  const A = sb.window.AnalystCalls;
  assert.strictEqual(A.analystNameIn("Morgan Stanley's Mike Wilson Raises S&P 500 Target"), 'Mike Wilson');
  assert.strictEqual(A.analystNameIn('Goldman Sachs chief US equity strategist David Kostin sees 7,600'), 'David Kostin');
  assert.strictEqual(A.analystNameIn('Jane Doe, chief strategist at Barclays, says'), 'Jane Doe');
  const r = A.parse("UBS: $SPY will stay below $800 by year end\nCiti's Scott Chronert: $SPY won't sink to 650 by EOY 2027", { postedAt: '2026-12-29' });
  assert.deepStrictEqual(JSON.parse(JSON.stringify(r.calls.map(c => [c.firm, c.kind, c.level, c.touch, c.horizon, c.analyst]))),
    [['UBS', 'ceiling', 800, false, '2026-12-31', null], ['Citi', 'floor', 650, true, '2027-12-31', 'Scott Chronert']]);
  const app = A.toAppCall(r.calls[1], { postedAt: '2026-12-29' });
  assert.ok(app.kind === 'floor' && app.level === 650 && app.touch === true && app.analyst === 'Scott Chronert' && app.horizon === '2027-12-31');
  const pg = src('pages/probability.js');
  assert.ok(pg.includes('data-callclose=') && pg.includes('id="call-analyst"') && pg.includes('data-acan='));
});

// ------------------------------------------------------------------------------------------------ z331 ---
test('Z331 the small fixes: the sector row lists its stocks, a tracking ETF is a fund, the header says when regime and quad disagree, the ledger loads past 500, headcount periods', () => {
  // 1. the sector row: parsePct was another function's - the list threw and stayed on 'Loading…'
  const el = { innerHTML: '', querySelectorAll: () => [] };
  const f = load(['populateSectorStocksList'], { globals: {
    document: { getElementById: id => (id === 'sector-stocks-list-XLK' ? el : null) },
    state: { stockbook: { rows: [{ ticker: 'AAPL', name: 'Apple', price: 270, sector: 'Technology', rawRow: { changepct: '-0.55' } }] } },
    SECTOR_HOLDINGS_WEIGHTED: { XLK: [['AAPL', 13.1], ['MSFT', 12.0]] }, SECTOR_HOLDINGS: {}, sectorNameToETF: () => 'XLK',
    escapeHtml: x => String(x), fmt$: v => '$' + v, switchTab() {},
  } });
  f.populateSectorStocksList('XLK');
  assert.ok(el.innerHTML.includes('AAPL') && el.innerHTML.includes('-0.55%') && el.innerHTML.includes('13.1%'), el.innerHTML.slice(0, 200));
  // 2. the header: the regime engine's read beside a quad that expects another one
  const badge = { style: {}, innerHTML: '' };
  const g = load(['regimeDayET', 'renderRegimeBadge'], { globals: { escapeHtml: x => String(x), _etParts: d => ({ date: d.toLocaleDateString('en-CA', { timeZone: 'America/New_York' }) }),
    document: { getElementById: () => badge }, REGIME_LABELS: { neutral: { label: 'Neutral / Mixed', color: '#888' }, expansion: { label: 'Expansion', color: '#0f0' } },
    state: { marketRegime: { regime: 'neutral', confidence: 0.98, date: '2026-12-29' }, macro: { current: { quad: 1 } } }, localStorage: { getItem: () => null },
  } });
  g.renderRegimeBadge();
  assert.ok(/disagrees with Quad 1/.test(badge.innerHTML) && !/98% confidence ·/.test(badge.innerHTML), badge.innerHTML);
  const h = load(['regimeDayET', 'renderRegimeBadge'], { globals: { escapeHtml: x => String(x), _etParts: d => ({ date: d.toLocaleDateString('en-CA', { timeZone: 'America/New_York' }) }),
    document: { getElementById: () => badge }, REGIME_LABELS: { expansion: { label: 'Expansion', color: '#0f0' }, neutral: { label: 'N', color: '#888' } },
    state: { marketRegime: { regime: 'expansion', confidence: 0.9, date: '2026-12-29' }, macro: { current: { quad: 1 } } }, localStorage: { getItem: () => null },
  } });
  h.renderRegimeBadge();
  assert.ok(/90% confidence/.test(badge.innerHTML) && !/disagrees/.test(badge.innerHTML));
  // 3. XLE: a fund that tracks an index, not a derivative
  const app = src('app.js');
  assert.ok(app.includes("const _plainFund = _rel.relationship === 'tracking';") && app.includes('an exchange-traded fund, not a company'));
  // 4. the quant ledger reads past 500, filters by symbol in the database, shows every row on request
  const q = src('quantdesk.js');
  assert.ok(q.includes('async function loadTrades()') && q.includes('trade->>symbol=eq.') && q.includes("id=\"quant-tk\"") && !q.includes('limit=500'));
  // 5. the headcount lists say their period
  assert.ok(src('headcount.js').includes('LAST 12 MONTHS') && src('headcount.js').includes('r.from && r.asOf'));
});

// ------------------------------------------------------------------------------------------------ z332 ---
test('Z332 the calendar: a phone grid, the Fed decision\'s result, report numbers with growth, every company', () => {
  const c = src('calendar.js');
  assert.ok(c.includes("['ALL', 'Every company']") && c.includes('function fedResult(o)') && c.includes('function numbers(r)'));
  assert.ok(c.includes('.cal-mini{display:block') && c.includes('.cal-full{display:none}') && c.includes('.cal-rep{display:none}'));
  assert.ok(/calendar\.js\?v=20260615z3[3-9]\d/.test(src('index.html')) && /quantdesk\.js\?v=20260615z3[3-9]\d/.test(src('index.html')) && /headcount\.js\?v=20260615z(3[3-9]|4\d)\d/.test(src('index.html')));
  assert.ok(/const VALUATIO_BUILD = '20260615z3[3-9]\d'/.test(src('app.js')));
});

// ------------------------------------------------------------------------------------------------ z334 ---
test('Z334 Bets (SR-180): before the closes arrive, the tape stand-in starts from the opening capital with the deposit on its day', () => {
  const bot = { bankroll: 107104.51, transactions: [{ type: 'adjustment', amount: 3429.07, ts: '2026-06-22T15:00:00Z' }],
    bets: [{ id: 'a', ticker: 'AAA', status: 'closed', entryDate: '2026-06-14', exitDate: '2026-07-01', pnl: 10 }] };
  const f = load(['_botDailySeries'], { globals: {
    botMarkToMarket: () => bot, loadBotPriceHistories() {}, _botCloseCache: {}, BOT_STARTING_BANKROLL: 100000,
    _botEquityTape: [{ t: '2026-08-03T20:00:00Z', value: 107137.76 }, { t: '2026-12-28T20:00:00Z', value: 106900 }],
    _botIsTradingDay: d => ![0, 6].includes(new Date(d + 'T12:00:00Z').getUTCDay()), botTickerLedger: () => ({ totalUnrealized: 0 }), _botPriceOf: () => null,
    lastTradingDate: () => '2026-12-29', _betExitRealized: b => b.pnl, _betTrimEvents: () => [], _betDividendsTo: () => 0, window: {},
  } });
  const s = f._botDailySeries();
  assert.deepStrictEqual([s[0].date, s[0].value, s[0].basis], ['2026-06-12', 100000, true]);     // the session before the first trade
  assert.strictEqual(s[1].date, '2026-08-03'); assert.strictEqual(s[1].flow, 3429.07);          // the June deposit rides on the tape's first day
  const capital = s[0].value + s.reduce((x, p) => x + (p.flow || 0), 0);
  assert.strictEqual(+capital.toFixed(2), 103429.07);                                              // the card's capital, not $107,137.76
});

// ------------------------------------------------------------------------------------------------ z335 ---
test('Z335 the admin feedback loop: where he is, the spot he points at, sent with his session, kept on the device when it fails', async () => {
  const store = {}, posts = [];
  const ls = { getItem: k => (k in store ? store[k] : null), setItem: (k, v) => { store[k] = String(v); }, removeItem: k => { delete store[k]; } };
  const el = (tag, props) => Object.assign({ tagName: tag, textContent: '', dataset: {}, classList: { contains: () => false }, querySelector: () => null, querySelectorAll: () => [], closest: () => null }, props || {});
  const tabBtn = el('BUTTON', { dataset: { tab: 'bets' }, textContent: '↗ Bets' });
  const viewBtn = el('BUTTON', { textContent: '◆ Portfolio' });
  // the chart's own range / interval buttons are not a view of the page
  const panel = el('DIV', { querySelectorAll: () => [el('BUTTON', { textContent: 'ALL' }), el('BUTTON', { textContent: 'D' }), el('BUTTON', { textContent: '1Y' }), viewBtn] });
  const doc = { readyState: 'complete', body: { appendChild() {}, style: {} }, getElementById: () => null, createElement: () => el('DIV', { style: {}, setAttribute() {} }),
    querySelector: q => (q === '.tab-btn.active[data-tab]' ? tabBtn : q === '.tab-panel.active' ? panel : null), querySelectorAll: () => [], addEventListener() {}, removeEventListener() {} };
  let ok = true;
  const sb = { window: {}, document: doc, localStorage: ls, console, JSON, Date, Math, String, Array, Object, Error, setTimeout, setInterval: () => 0, encodeURIComponent,
    getAnalyticsSupabaseUrl: () => 'https://x.supabase.co', portAuthSignedIn: () => true, portAuthEnsureFresh: async () => true,
    _analyticsWriteHeaders: h => Object.assign({ apikey: 'anon', Authorization: 'Bearer SESSION' }, h || {}),
    fetch: async (u, o) => { posts.push({ u, o }); return ok ? { ok: true, status: 201, text: async () => '[{"id":7}]' } : { ok: false, status: 403, text: async () => 'new row violates row-level security policy' }; } };
  sb.window.NavGroups = { groupOf: t => (t === 'bets' ? { label: 'Bets', tabs: [['bets', 'Bets']] } : null) };
  const vm = require('vm'); vm.createContext(sb); vm.runInContext(src('feedback.js'), sb);
  const F = sb.window.AdminFeedback;
  const w = F.where();
  assert.deepStrictEqual(JSON.parse(JSON.stringify(w)), { tab: 'bets', crumbs: ['Bets', 'Portfolio'], ticker: null });
  assert.strictEqual(F.pageLine(w, 'Bot equity'), 'Bets › Portfolio › Bot equity');
  // the spot: the closest heading above the tap, inside the smallest box that has one (cased as read, the count cut)
  const panelEl = el('DIV', {});
  const head = el('H4', { textContent: '  OPEN POSITIONS · 40 names ', compareDocumentPosition: () => 4, contains: () => false });
  const cardEl = el('DIV', { parentElement: panelEl, querySelectorAll: q => (q.includes('h4') ? [head] : []) });
  const chart = el('DIV', { parentElement: cardEl });
  assert.strictEqual(F.spotOf(el('svg', { parentElement: chart, closest: q => (q === '.tab-panel' ? panelEl : null) })), 'Open Positions');
  // in a table: the column too
  const ths = [el('TH', { textContent: 'Ticker' }), el('TH', { textContent: 'P/L' })];
  const tableEl = el('TABLE', { parentElement: cardEl, querySelectorAll: q => (q === 'thead th' ? ths : []) });
  const tr = el('TR', { parentElement: tableEl }), td0 = el('TD', { parentElement: tr }), td1 = el('TD', { parentElement: tr, textContent: '+$12.40' });
  tr.children = [td0, td1];
  td1.closest = q => (q === 'td, th' ? td1 : q === 'table' ? tableEl : q === '.tab-panel' ? panelEl : null);
  assert.strictEqual(F.spotOf(td1), 'Open Positions › P/L column');
  // the tab bar; a line with no heading above it
  assert.strictEqual(F.spotOf(el('SPAN', { closest: q => (q === '.tab-nav' ? {} : null) })), 'the tab bar');
  const line = el('SPAN', { parentElement: panelEl, textContent: "TRAPP2-1 can't be read right now - the macro book is offline", closest: q => (q === '.tab-panel' ? panelEl : null) });
  assert.strictEqual(F.spotOf(line), "“TRAPP2-1 can't be read right now - the macro book…”");
  // sent with his session, to the owner-only table
  const got = await F.send({ page: 'Bets › Portfolio', note: 'chart and card differ', category: 'bug', priority: 'now' });
  assert.strictEqual(got.id, 7);
  assert.ok(posts[0].u === 'https://x.supabase.co/rest/v1/admin_feedback' && posts[0].o.method === 'POST' && posts[0].o.headers.Authorization === 'Bearer SESSION' && posts[0].o.headers.Prefer === 'return=representation');
  // refused: a clear reason; flush keeps what it couldn't send
  ok = false;
  await assert.rejects(F.send({ note: 'x' }), /sign in as the owner/);
  store['valuatio.feedback.queue.v1'] = JSON.stringify([{ note: 'a' }, { note: 'b' }]);
  let r = await F.flush();
  assert.deepStrictEqual([r.sent, F.queue().length], [0, 2]);
  ok = true;
  r = await F.flush();
  assert.deepStrictEqual([r.sent, F.queue().length], [2, 0]);
  // the page loads it after app.js and the nav groups
  const html = src('index.html');
  assert.ok(html.indexOf('feedback.js?v=') > html.indexOf('navgroups.js?v=') && html.indexOf('navgroups.js?v=') > html.indexOf('app.js?v='));
});

// ------------------------------------------------------------------------------------------------ z336 ---
test('Z336 the news store: rows become feed articles with ms times; Supabase pages, then news/latest.json when the store fails', async () => {
  const calls = [];
  const rows = n => Array.from({ length: n }, (_, i) => ({ id: 'a' + i, url: 'https://x.com/' + i, headline: 'h' + i, summary: null, author: i ? null : 'Jane Roe',
    source: 'Reuters', ticker: 'AAPL', tickers: ['AAPL', 'MSFT'], topics: ['analyst'], targets: [{ value: 350, quote: 'q' }], product: null, award_of: null,
    published_at: '2026-12-29T14:00:00Z', time_check: 'ok', first_seen_at: '2026-12-29T15:00:0' + (i % 10) + 'Z', via: 'yfinance', confident: true, suggested: 'AAPL' }));
  let mode = 'ok';
  const fetch = async (u) => {
    calls.push(u);
    if (mode === 'down') return { ok: false, status: 404, json: async () => ({}) };
    const off = +(/offset=(\d+)/.exec(u) || [0, 0])[1];
    return { ok: true, status: 200, json: async () => rows(off === 0 ? 1000 : 250) };
  };
  const latest = { generatedAt: '2026-12-29T14:51:37+00:00', items: [{ url: 'https://y.com/1', headline: 'old', datetime: '2026-12-29T14:43:31Z', ticker: 'DX-Y.NYB' }] };
  const F = load(['_newsMs', '_newsNormalize', '_newsFromRow', '_newsFromStore'], { pre: "const NEWS_STORE_COLS = 'id,url';", globals: {
    fetch, getAnalyticsSupabaseUrl: () => 'https://p.supabase.co', getAnalyticsSupabaseAnon: () => 'anon', _analyticsSupabaseHeaders: () => ({ apikey: 'anon' }),
    fetchJsonMaybeGz: async () => latest, ANALYTICS_BASE: 'https://raw/' } });
  const a = F._newsFromRow(rows(1)[0]);
  assert.strictEqual(a.datetime, Date.parse('2026-12-29T14:00:00Z'));                      // a number: the feed's range filter keeps it
  assert.deepStrictEqual([a.publishedIso, a.ticker, a.tickers, a.author, a.timeCheck, a._fromStore, a._tickerConfident, a.summary], ['2026-12-29T14:00:00Z', 'AAPL', ['AAPL', 'MSFT'], 'Jane Roe', 'ok', true, true, '']);
  let out = await F._newsFromStore(7);
  assert.strictEqual(out.from, 'store');
  assert.strictEqual(out.items.length, 1250);                                              // a full page of 1,000, then 250: done
  assert.strictEqual(calls.length, 2);
  assert.ok(/news_articles\?select=id,url&published_at=gte\.[^&]+&order=published_at\.desc,id\.asc&limit=1000&offset=1000$/.test(calls[1]), calls[1]);
  assert.strictEqual(out.newestSeen, '2026-12-29T15:00:09Z');
  mode = 'down';
  out = await F._newsFromStore(7);
  assert.strictEqual(out.from, 'latest.json');
  assert.strictEqual(out.items[0].datetime, Date.parse('2026-12-29T14:43:31Z'));
  assert.ok(/404/.test(out.error));
  // the feed compares times as numbers; the loader asks the store first and keeps the old per-ticker fetch only as a fallback
  const app = src('app.js');
  assert.ok(app.includes("items = items.filter(a => (_newsMs(a.datetime) || 0) >= cutoff);"));
  assert.ok(app.indexOf("const _store = await _newsFromStore(") < app.indexOf("let items = hasFinnhub ? await fetchFinnhubNews(ticker"));
  assert.ok(app.includes("deduped = deduped.map(a => [score(a), a]).sort((x, y) => y[0] - x[0]).map(x => x[1]);"));
  assert.ok(app.includes("const inBook = _bookSet.has(a.ticker);"));
});

test('Z336 newsread: the time in ET with its check, targets word for word with who said them, Unread / All, buzz, relevant values', () => {
  const vm = require('vm');
  const marked = [];
  const sb = { window: {}, console, Intl, Date, Math, String, Number, Array, Object, Map, Set, JSON, isFinite, RegExp,
    state: { news: { filterView: 'unread', page: 3, storeFrom: 'store' } }, setArticleState: (a, st) => marked.push([a.url, st]), renderNewsFeed: () => marked.push('render'),
    _newsStoreLine: () => 'the news store (the whole book, every 2 h)', document: undefined };
  // the page: app.js's functions are on window, its `state` (a top-level const) is shared by name only
  sb.window = { setArticleState: sb.setArticleState, renderNewsFeed: sb.renderNewsFeed, _newsStoreLine: sb._newsStoreLine }; sb.globalThis = sb;
  vm.createContext(sb); vm.runInContext(src('newsread.js'), sb);
  Object.assign(sb, sb.window);
  const at = Date.parse('2026-12-29T14:43:00Z');
  let h = sb._newsTimeHtml({ datetime: at, timeCheck: 'ok', _fromStore: true, source: 'Reuters', firstSeen: '2026-12-29T15:00:00Z' }, '3h ago');
  assert.ok(h.startsWith('3h ago · Dec 29, 9:43 AM ET') && h.includes('>✓</span>') && h.includes('Published 2026-12-29 14:43 UTC by Reuters'), h);
  h = sb._newsTimeHtml({ datetime: at, timeCheck: 'estimated' }, '3h ago');
  assert.ok(h.includes('>≈</span>') && h.includes('gave no publish time'), h);
  assert.ok(!sb._newsTimeHtml({ datetime: at }, '1h ago').includes('</span>'));               // a browser-fetched article: no check claimed
  const t = { value: 273, from: 252, cur: '$', action: 'raise', rating: 'Overweight', ticker: 'AAPL', quote: 'Morgan Stanley analyst Erik Woodring raised his price target on Apple to $273 from $252.',
    where: 'summary', by: { kind: 'analyst', name: 'Erik Woodring', firm: 'Morgan Stanley' } };
  const html = sb._newsTargetsHtml({ targets: [t, { value: 220, cur: '$', action: 'states', quote: 'Our price target for Nvidia is $220.', where: 'summary', by: { kind: 'author', name: 'Jane Doe' } }] });
  assert.ok(html.includes('raised to <b style="color:var(--ink)">$273</b> from $252 · Overweight · on AAPL') && html.includes('said by Erik Woodring (Morgan Stanley)'), html);
  assert.ok(html.includes('“Morgan Stanley analyst Erik Woodring raised his price target on Apple to $273 from $252.”') && html.includes('the summary, word for word'));
  assert.ok(html.includes('said by Jane Doe (the author)'));
  assert.strictEqual(sb._newsWhoSaid({ by: { kind: 'firm', firm: 'Wedbush' } }).long, "Wedbush's note - no analyst named; the article reports it");
  assert.ok(sb._newsTargetChip(t).includes('🎯 $273 ← $252 · Erik Woodring (Morgan Stanley)'));
  assert.ok(sb._NEWS_PCT_CONTEXT.test('shares rose') && !sb._NEWS_PCT_CONTEXT.test('of respondents'));
  const chips = sb._newsTopicChips({ topics: ['macro', 'legal', 'award', 'product', 'earnings'], product: 'iPhone 18', awardOf: 'COST' });
  assert.ok(/⚖ legal \/ scandal.*◆ product: iPhone 18.*🏆 award · COST/.test(chips) && !chips.includes('macro'), chips);
  // Unread / All, and marking a page read
  const bar = sb._newsViewBar('unread', { unread: 1234, all: 1500 }, [{ url: 'u1' }, { url: 'u2' }]);
  assert.ok(bar.includes('Unread <b>1,234</b>') && bar.includes('All <b>1,500</b>') && bar.includes('✓ Mark these 2 read') && bar.includes('Read ones stay in All'));
  sb._newsMarkPageRead();
  assert.deepStrictEqual(marked, [['u1', 'read'], ['u2', 'read'], 'render']);
  sb._newsSetView('all');
  assert.deepStrictEqual([sb.state.news.filterView, sb.state.news.page], ['all', 1]);
  // buzz: 6 in 24 h against 8 in a week is a burst; 3 in 24 h is not
  const now = Date.now(), H = 3600000;
  const items = [];
  for (let i = 0; i < 6; i++) items.push({ url: 'n' + i, ticker: 'NVDA', datetime: now - i * H });
  for (let i = 0; i < 2; i++) items.push({ url: 'o' + i, ticker: 'NVDA', datetime: now - (3 + i) * 24 * H });
  for (let i = 0; i < 3; i++) items.push({ url: 'p' + i, ticker: 'PEP', datetime: now - i * H });
  const b = sb._newsBuzz(items);
  assert.ok(b.has('NVDA') && !b.has('PEP') && b.get('NVDA').n24 === 6 && b.get('NVDA').n7 === 8, JSON.stringify([...b]));
  // the page loads it after app.js
  const html2 = src('index.html');
  assert.ok(html2.indexOf('newsread.js?v=') > html2.indexOf('app.js?v='));
});

// ------------------------------------------------------------------------------------------------ z399 ---
// SR-251: 'BREAKING · CVNA · BANKRUPTCY' from a look back at 2022. The rule is run as the page runs it, on headlines that were really in the store
const Z399 = (() => {
  const NAMES = { CVNA: 'Carvana Co.', HOG: 'Harley-Davidson, Inc.', LVWR: 'LiveWire Group, Inc.', SPG: 'Simon Property Group, Inc.', GOOGL: 'Alphabet Inc.', GS: 'The Goldman Sachs Group, Inc.', MSTR: 'Strategy Inc',
    XYZ: 'Block, Inc.', TGT: 'Target Corporation', BA: 'The Boeing Company', PFE: 'Pfizer Inc.', AAPL: 'Apple Inc.', NVDA: 'NVIDIA Corporation', TSLA: 'Tesla, Inc.', CB: 'Chubb Limited', JNJ: 'Johnson & Johnson', ICE: 'Intercontinental Exchange, Inc.',
    PHG: 'Koninklijke Philips N.V.', DIS: 'The Walt Disney Company', CCL: 'Carnival Corporation & plc', GETY: 'Getty Images Holdings, Inc.', OPTU: 'Optimum Communications, Inc.', BB: 'BlackBerry Limited', KNTK: 'Kinetik Holdings Inc.', T: 'AT&T Inc.',
    SNAP: 'Snap Inc.', RSKD: 'Riskified Ltd.', SOFI: 'SoFi Technologies, Inc.', BSBR: 'Banco Santander (Brasil) S.A.', NVR: 'NVR, Inc.', UNP: 'Union Pacific Corporation', GIS: 'General Mills, Inc.' };
  const AT = Date.parse('2026-12-30T19:57:43Z');
  const NE = () => { const vm = require('vm'), sb = { Date, Intl, console }; sb.window = sb; vm.createContext(sb); vm.runInContext(src('newsevents.js'), sb); return sb.NewsEvents; };
  const art = (t, headline, summary, more) => Object.assign({ ticker: t, headline, summary: summary || '', datetime: AT, marketCap: 86e9 }, more);
  return { NAMES, AT, NE, art, rows: Object.entries(NAMES).map(([ticker, name]) => ({ ticker, name })) };
})();
const CVNA_1230 = Z399.art('CVNA', 'An Analyst Gave Carvana a $1 Price Target in 2022. $1,000 Invested at That Month’s Low Is Now Worth More Than $90,000',
  "Wall Street saw a bankruptcy and told investors the shares were worth a dollar. Carvana's turnaround since then rewrote the math, but the latest numbers show the story is far from settled, and one-year buyers are feeling it.",
  { topics: ['analyst', 'legal'], targets: [{ value: 1, cur: '$', action: 'states', by: { kind: 'author', name: '24/7 Wall St.' }, where: 'headline', quote: 'An Analyst Gave Carvana a $1 Price Target in 2022. $1,000 Invested at That Month’s Low Is Now Worth More Than $90,000' }] });

test('Z399 the Carvana story of 12-30 gets no BANKRUPTCY, no legal chip and no $1 target; a real filing still shows on the banner', () => {
  const vm = require('vm'), { NAMES, AT, art } = Z399, el = {}, node = id => (el[id] = el[id] || { id, style: {}, innerHTML: '', addEventListener() {} });
  const app = src('app.js'), sb = { console, Date, Intl, Math, sessionStorage: { getItem: () => null }, setInterval: () => 1, clearInterval() {}, loadArticleStates: () => ({}), articleKey: a => a.headline, fmt$H: v => '$' + v / 1e9 + 'B',
    escapeHtml: s => String(s), document: { getElementById: node, head: { appendChild() {} }, createElement: () => ({}) }, getStockbookRow: t => (NAMES[t] ? { ticker: t, name: NAMES[t] } : null) };
  sb.window = sb; vm.createContext(sb);
  const clock = `{ const D = Date; Date = class extends D { constructor(...a) { a.length ? super(...a) : super(${AT} + 3600e3); } static now() { return ${AT} + 3600e3; } }; }`;
  vm.runInContext(`${clock}\nconst state = { news: { items: [] }, stockbook: { rows: ${JSON.stringify(Z399.rows)} } };\n`
    + ['detectBreaking', 'pickBreakingForBanner', 'renderBreakingBanner', '_newsMs'].map(n => extract(n)).join('\n'), sb);
  const show = items => { sb.__i = items; vm.runInContext('state.news.items = __i; renderBreakingBanner();', sb); return el['breaking-banner'].style.display === 'none' ? null : el['breaking-banner-content'].innerHTML.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim(); };
  assert.strictEqual(show([CVNA_1230]), null, 'without newsevents.js nothing is marked (z411)');
  vm.runInContext(src('newsevents.js'), sb); vm.runInContext(src('newsread.js'), sb);          // as index.html loads them
  assert.strictEqual(show([CVNA_1230]), null);
  assert.strictEqual(show([CVNA_1230, art('CVNA', 'Carvana files for Chapter 11 bankruptcy protection')]), 'CVNA BANKRUPTCY · $86B Carvana files for Chapter 11 bankruptcy protection');
  assert.ok(!sb._newsTopicChips(CVNA_1230).includes('legal') && sb._newsTopicChips(CVNA_1230).includes('analyst'));
  assert.strictEqual(sb._newsTargetsHtml(CVNA_1230), ''); assert.strictEqual(sb._newsTargetChip(CVNA_1230.targets[0], CVNA_1230), '');
  // under $10B, over 6 hours old, an ISO time that is old, no time at all: no label, as before
  const real = art('CVNA', 'Carvana files for bankruptcy');
  assert.ok(sb.detectBreaking(real) && sb.detectBreaking(Object.assign({}, real, { datetime: new Date(AT).toISOString() })));
  for (const more of [{ marketCap: 9e9 }, { marketCap: null }, { datetime: AT - 7 * 3600e3 }, { datetime: '2026-12-29T12:00:00Z' }, { datetime: null }, { timeCheck: 'old' }]) assert.strictEqual(sb.detectBreaking(Object.assign({}, real, more)), null, JSON.stringify(more));
  assert.strictEqual(sb.detectBreaking(null), null); assert.strictEqual(sb.detectBreaking(art('', 'Mall retail chain closes all stores, files Chapter 11 bankruptcy')), null);
});

test('Z399 a label needs the event, to this company, now - never a rival, a question, a forecast, a condition or an earlier year', () => {
  const { NAMES, art } = Z399, NE = Z399.NE(), says = (t, h, s) => { const e = NE.event(art(t, h, s), { name: NAMES[t] }); return e ? e.category : null; };
  const no = (t, ...list) => list.forEach(h => assert.strictEqual(says(t, h), null, `${t}: ${h}`)), yes = (t, cat, ...list) => list.forEach(h => assert.strictEqual(says(t, h), cat, `${t}: ${h}`));
  no('CVNA', 'Carvana rival Vroom files for bankruptcy', 'Carvana to buy bankrupt Vroom’s assets', 'Carvana lender files for Chapter 11', 'Is Carvana headed for bankruptcy?', 'Will Carvana file for bankruptcy?', 'Carvana heads to bankruptcy court to buy ADESA',
    'Carvana files bankruptcy claim against Vroom', 'Short seller says Carvana will file for bankruptcy', 'Carvana will file for bankruptcy, analyst says', 'When Carvana files for bankruptcy, here is who gets paid', 'Carvana nearly filed for bankruptcy in 2022',
    'Carvana stock jumps after Vroom files for bankruptcy', 'Carvana wins ADESA in bankruptcy auction', 'Carvana sues Vroom following its bankruptcy filing', 'Carvana could file for bankruptcy by March', 'If Carvana files for bankruptcy, bondholders win',
    'Carvana filed for bankruptcy? No, but it was close', 'How Carvana escaped Chapter 11', 'Carvana bankruptcy odds fall to 1%', 'Carvana denies it filed for bankruptcy', 'Supplier to Carvana files for bankruptcy', 'Investors who bet Carvana would file for bankruptcy lost billions');
  yes('CVNA', 'bankruptcy', 'Carvana files for bankruptcy', 'Carvana Co. (NYSE: CVNA) files for Chapter 11', 'Carvana, the online used-car dealer, files for bankruptcy protection', 'Carvana has filed for Chapter 11 bankruptcy', 'Used-Car Seller Carvana Files for Bankruptcy',
    'Carvana to file for bankruptcy as lenders take control', 'Carvana stock plunges 60% after company files for bankruptcy', 'CVNA files for bankruptcy protection', 'Why Carvana filed for bankruptcy today', 'Carvana declares bankruptcy', 'Carvana enters Chapter 11 with $5.5 billion of debt', 'Carvana seeks Chapter 11 protection');
  assert.strictEqual(says('CVNA', 'Used-car giant gives up', 'Carvana Co. (NYSE:CVNA) filed for Chapter 11 bankruptcy protection on Wednesday, listing $6.1 billion of debt.'), 'bankruptcy', 'the summary’s first sentence counts too');
  // real headlines of the store: the filer, and the parent that didn't file
  const lw = 'LVWR Stock Alert: What to Know as Harley-Davidson’s LiveWire Files for Bankruptcy'; assert.deepStrictEqual([says('LVWR', lw), says('HOG', lw)], ['bankruptcy', null]);
  yes('GETY', 'bankruptcy', 'Getty Images to file for bankruptcy as investors pledge $533 million rescue'); yes('OPTU', 'bankruptcy', 'Optimum files for bankruptcy — here’s what it means for cable customers and billionaire owner Patrick Drahi');
  assert.strictEqual(says('NVR', 'NVR Stock Is Having a Worse Year Than 2007 or 2008', 'The homebuilder that walked out of bankruptcy and sailed through the housing crash now faces a harsher reckoning.'), null);
  assert.strictEqual(says('BSBR', 'ZOM Living nabs $84M construction loan for Miami rentals as related company faces bankruptcy'), null);
  no('SPG', 'Simon Property falls after the retailer files for bankruptcy'); no('XYZ', 'Block Energy files for bankruptcy'); no('TGT', 'Target Hospitality files for bankruptcy', 'Analysts raise price target after company files for bankruptcy');
  // takeovers, regulators, results, chiefs, moves
  yes('KNTK', 'ma', 'Targa to buy Kinetik in $13.3bn midstream deal'); yes('PFE', 'ma', 'Pfizer to acquire Metsera for $4.9 billion', 'Pfizer completes $43 billion acquisition of Seagen'); yes('ICE', 'ma', 'Intercontinental Exchange (ICE) Completes $5.9 Billion Acquisition'); yes('T', 'ma', 'AT&T to be acquired by Verizon in $200 billion deal');
  no('PFE', 'Pfizer in talks to acquire Metsera', 'Pfizer could acquire Metsera', 'Should Pfizer buy Metsera in a $5 billion deal?', 'How Pfizer’s 2023 acquisition of Seagen is paying off', '3 Reasons to Buy Pfizer Stock', 'Pfizer announces drug combination data');
  no('UNP', 'Union Pacific (UNP) Stock Could Be 11% Overvalued After Merger Scrutiny'); no('MSTR', 'Strategy acquires 1,200 bitcoin for $98 million'); no('TSLA', 'A Tesla-SpaceX merger could create a giant'); no('T', 'AT&T acquires 5 million new customers');
  yes('JNJ', 'regulatory', 'J&J moves forward with $5.5 billion talc settlement'); yes('TSLA', 'regulatory', 'US dramatically expands Tesla door handle investigation to include all 5 models'); yes('PHG', 'regulatory', 'Philips finalizes $335M DOJ settlement over recall of sleep apnea, respiratory devices'); yes('GOOGL', 'regulatory', 'EU fines Google $3.5 billion');
  no('GOOGL', 'FBI Probes Theft of Google’s Gemini 4 Code', 'FBI probes Google hack', 'EU could fine Google $3.5 billion', 'SEC charges former Google employee with insider trading'); no('AAPL', 'Rosen Law Firm Announces Investigation of Apple Inc.', 'Apple faces $1.2 billion in one-time charges'); no('CB', 'Chubb pays $1.6 billion in wildfire claims');
  yes('CCL', 'earnings', 'Carnival Q4 Earnings Beat Estimates on Demand and Cost Control'); no('CB', 'Can Chubb beat estimates?', 'Chubb expected to beat estimates'); no('GS', 'Goldman Sachs raises 2027 growth forecast for China');
  yes('BA', 'leadership', 'Boeing CEO Kelly Ortberg to step down', 'Boeing names Jane Smith as CEO'); yes('GIS', 'leadership', 'General Mills (GIS) Appoints Dana McNabb As CEO As Dividend Questions Grow'); no('BA', 'Boeing hires former Airbus CEO as adviser', 'Former Boeing CEO resigns from Caterpillar board', 'Boeing halted deliveries of the 787');
  yes('NVDA', 'marketShock', 'Nvidia Stock Plunges 17% on DeepSeek Fears', 'Nvidia soars to 52-week high'); no('NVDA', 'Nvidia soars 170% since the start of 2025', 'Nvidia surges 3%: Is This an Indication of Further Gains?', 'If Nvidia crashes, buy these stocks', 'Nvidia revenue soars 94%', 'Nvidia supplier SK Hynix soars 9%'); no('DIS', 'Disney (DIS) Surges 3.0%: Is This an Indication of Further Gains?');
  // what matched is said in the story's own words
  assert.strictEqual(NE.event(art('LVWR', lw), { name: NAMES.LVWR }).matchedKeyword, 'LiveWire Files for Bankruptcy');
});

test('Z399 a bankruptcy on file counts however the story is worded; the legal chip and past targets', () => {
  const { NAMES, art, rows } = Z399, NE = Z399.NE(), a = art('OPTU', 'Giant cable TV and internet provider files Chapter 11 bankruptcy', 'Optimum Communications Inc. will hand 95% common equity interest of the company to its prepetition lenders.');
  assert.strictEqual(NE.event(a, { name: NAMES.OPTU }), null, 'who filed is not said');
  assert.strictEqual(NE.event(a, { name: NAMES.OPTU, bankrupt: { date: '2026-12-16', chapter: '11' } }).category, 'bankruptcy');
  assert.strictEqual(NE.event(a, { name: NAMES.OPTU, bankrupt: { date: '2024-03-01' } }), null, 'an old filing is not news'); assert.strictEqual(NE.event(CVNA_1230, { name: NAMES.CVNA }), null);
  const legal = (t, h, s) => NE.legal(art(t, h, s), { rows });
  assert.ok(legal('JNJ', 'J&J moves forward with $5.5 billion talc settlement') && legal('TSLA', 'Tesla Faces Potential Recall of 3.7 Million Vehicles') && legal('SNAP', 'Investors shrug off Snapchat’s settlement of up to $500 million', 'Why Snap stock is rising after a child safety settlement with dozens of states.')
    && legal('GOOGL', 'Alphabet Stock Slips as FBI Probes Theft of Gemini 4 Code'));
  assert.ok(!legal('BB', 'BlackBerry Soars 12% as Google’s Gemini Code Theft Lifts Cyber Stocks', 'Key TakeawaysBlackBerry shares jumped 12% in a cybersecurity rally after Google said a hacker stole code from two of its Gemini AI models.'), 'it happened to Google');
  assert.ok(!legal('RSKD', '3 Key Takeaways Investors Should Know About Riskified Stock', 'AI is making fraud harder to detect') && !legal('SOFI', 'Why SoFi moves', 'It is for use by institutional trading and settlement clients.') && !legal('', 'Sugar futures end mixed', 'Sugar prices settled mixed on Tuesday'));
  const q = (quote, at) => NE.target({ value: 1, quote }, { datetime: at || Z399.AT });
  assert.strictEqual(q('An analyst gave Carvana a $1 price target in 2022.'), 'past'); assert.strictEqual(q('Two years ago Citi set a $40 price target.'), 'past'); assert.strictEqual(q('StoneX cut its rating to Hold from Buy and withdrew its $400 price target.'), 'withdrawn');
  for (const s of ['UBS trimmed its Coca-Cola price target to $105 from $106 on Dec. 22.', 'Gogo is back in focus after a major firm cut its price target on the stock to US$5.', 'UBS reiterated its end-2027 gold target at $5,000 an ounce.', 'Citi raises its 2027 price target to $107.']) assert.strictEqual(q(s), null, s);
});

test('Z399 wiring - after app.js, before newsread.js; nothing fetched or stored; the banner is drawn again when the book is in', () => {
  const ix = src('index.html'), at = f => ix.indexOf(`src="${f}?v=`), s = src('newsevents.js').replace(/^\s*\/\/.*$/gm, '');
  assert.ok(at('app.js') > 0 && at('app.js') < at('newsevents.js') && at('newsevents.js') < at('newsread.js') && ix.includes('newsread.js?v=20260615z399'));
  assert.ok(!/fetch\(|localStorage|supabase|XMLHttp/i.test(s));
  const vm = require('vm'), tick = []; let drawn = 0; const sb = { console, Date, setInterval: f => tick.push(f), clearInterval() {}, document: {}, renderBreakingBanner: () => drawn++, state: { stockbook: { rows: [] } }, getStockbookRow: t => sb.state.stockbook.rows.find(r => r.ticker === t) || null };
  sb.window = sb; vm.createContext(sb); vm.runInContext(src('newsevents.js'), sb);
  const a = Z399.art('HOG', 'Harley-Davidson, Inc. files for bankruptcy', '', { datetime: Date.now() });
  assert.strictEqual(sb.detectBreaking(a), null); sb.detectBreaking(a); assert.strictEqual(tick.length, 1); tick[0](); assert.strictEqual(drawn, 0);
  sb.state.stockbook.rows = Z399.rows; tick[0](); assert.strictEqual(drawn, 1); assert.strictEqual(sb.detectBreaking(a).category, 'bankruptcy');
});

// ------------------------------------------------------------------------------------------------ z337 ---
test('Z337 bot insights: the edge with its range, what works and what does not on enough trades, conviction, proposals (not acted on)', () => {
  const vm = require('vm');
  const sb = { console, Math, Number, String, Array, Object, Map, Set, JSON, isFinite, document: undefined };
  sb.window = sb; sb.globalThis = sb;
  vm.createContext(sb); vm.runInContext(src('botinsights.js'), sb);
  const S = sb._botStats;
  // Wilson: 7 of 10 -> 39.7 % - 89.2 %; 0 of 0 -> none
  const [lo, hi] = S.wilson(7, 10);
  near(lo, 0.3968, 0.0005, 'wilson lo'); near(hi, 0.8922, 0.0005, 'wilson hi');
  assert.strictEqual(JSON.stringify(S.wilson(0, 0)), '[null,null]');                 // made in the sandbox: compare as text
  near(S.spearman([1, 2, 3, 4, 5], [2, 4, 6, 8, 10]), 1, 1e-9, 'monotone = 1');
  near(S.spearman([1, 2, 3, 4], [4, 3, 2, 1]), -1, 1e-9, 'reversed = -1');
  // a book: Energy wins 18 of 20, Healthcare 4 of 26, Tech 12 of 24; conviction unrelated to the result
  const trades = [];
  let id = 0;
  const add = (sector, n, wins, exitReason, convFn) => { for (let i = 0; i < n; i++) { const w = i < wins; trades.push({ id: ++id, status: 'closed', sector, exitReason: w ? 'target' : exitReason,
    holdDays: 3 + (i % 20), conviction: convFn(i), returnPct: w ? 6 : -4, realizedPL: w ? 600 : -400, direction: 'long', instrument: 'shares', regimeAtEntry: 'neutral', dalioEnv: 'growth-up' }); } };
  add('Energy', 20, 18, 'stop-loss', i => (i * 37) % 100);
  add('Healthcare', 26, 4, 'stop-loss', i => (i * 53) % 100);
  add('Technology', 24, 12, 'horizon', i => (i * 71) % 100);
  trades.push({ id: 999, status: 'open', sector: 'Energy', realizedPL: 0 });
  const R = sb.botInsightsCompute(trades);
  assert.strictEqual(R.closed, 70);                                                    // the open one is left out
  near(R.edge.winRate, 34 / 70, 1e-9, 'book win rate');
  assert.ok(R.edge.lo < R.edge.winRate && R.edge.hi > R.edge.winRate);
  assert.ok(/edge|zero/.test(R.edge.verdict));
  const W = R.working.find(c => c.dim === 'sector' && c.key === 'Energy'), N = R.notWorking.find(c => c.dim === 'sector' && c.key === 'Healthcare');
  assert.ok(W && W.evidence === 'evidence' && W.lo > R.edge.winRate, JSON.stringify(W));
  assert.ok(N && N.evidence === 'evidence' && N.hi < R.edge.winRate, JSON.stringify(N));
  assert.ok(!R.working.concat(R.notWorking).some(c => c.dim === 'sector' && c.key === 'Technology' && c.evidence === 'evidence'));   // 50 % is not clear of 49 %
  assert.ok(R.proposals.some(p => p.kind === 'reduce' && /sector = Healthcare entries, or size them down: 15% won of 26/.test(p.text)), JSON.stringify(R.proposals));
  assert.ok(R.proposals.some(p => p.kind === 'lean' && /sector = Energy: 90% won of 20/.test(p.text)));
  assert.ok(R.proposals.some(p => p.kind === 'sizing'), 'conviction unrelated to results over 70 trades -> a sizing proposal');
  assert.ok(!R.proposals.some(p => p.kind === 'stops'));                               // 24 of 70 at the stop (34 %): under the 40 % line
  assert.ok(!R.working.concat(R.notWorking).some(c => c.dim === 'exit' || c.dim === 'hold'), 'exits and days held are results - never "working" or proposed');
  assert.ok(!R.proposals.some(p => /exit =|held =/.test(p.text)));
  const groups = R.groups.sector.rows.map(r => r.key);
  assert.strictEqual(JSON.stringify(groups), '["Energy","Technology","Healthcare"]');   // by P/L
  // drawn: the edge, working / not, the attribution table, and the proposals with the feedback button (the bot does not act)
  const html = sb.botInsightsHtml({ trades });
  assert.ok(html.includes('The edge so far · 70 closed trades') && html.includes('→ Admin feedback (your yes or no)') && html.includes('The bot does not act on these by itself'));
  assert.ok(html.includes('<b>Sector: Energy</b>') && html.includes('<b>Sector: Healthcare</b>'));
  // the feedback panel opens filled
  let opened = null;
  sb.AdminFeedback = { open: o => { opened = o; } };
  sb.botInsightsToFeedback();
  assert.ok(opened && opened.category === 'change' && opened.spot === 'Bot Training Insights' && /^Bot training insights - proposals for the bot \(from 70 closed trades/.test(opened.note));
  assert.ok(src('feedback.js').includes('function open(pre)') && src('app.js').includes("botInsightsHtml(d)"));
});

// ------------------------------------------------------------------------------------------------ z338 ---
test('Z338 one read: the regime engine on the quad axes - 12-29 live numbers sit on the growth line, consistent with Quad 1', () => {
  const vm = require('vm');
  const snap = { regime: 'neutral', confidence: 0.981, date: '2026-12-29',
    scores: { macro: 0.214, trend: 0.015, crypto: -0.451, breadth: -0.091, commodity: -0.421, liquidity: -0.057, valuation: -0.151, volatility: 0.786 },
    signal_notes: { commodity: { oil_60d_return: -0.2149, copper_60d_return: -0.1672 } },
    current_probabilities: { neutral: 0.7551, risk_off: 0.0927, expansion: 0.1101, recession_fear: 0.0125, inflation_shock: 0.0214, risk_on_melt_up: 0.0082 } };
  const sb = { console, Math, Number, String, Array, Object, Set, JSON, isFinite, Date, localStorage: { getItem: () => null },
    REGIME_LABELS: { neutral: { label: 'Neutral / Mixed' }, expansion: { label: 'Expansion' } }, state: { marketRegime: snap, macro: { current: { quad: 1 } } } };
  sb.window = {}; sb.globalThis = sb;
  vm.createContext(sb); vm.runInContext(src('regimequad.js'), sb); Object.assign(sb, sb.window);
  const imp = sb.regimeImpliedQuad(snap);
  near(imp.growth, -0.055 / 5.75, 1e-6, 'growth on the line');
  assert.strictEqual(imp.inflation, -1);                                      // oil −21 % in 60 days, capped
  assert.strictEqual(JSON.stringify([imp.quad, imp.onGrowthLine, imp.fits]), '[4,true,[4,1]]');
  let v = sb.macroHouseView();
  assert.strictEqual(v.verdict, 'close');
  assert.ok(/^a close call: the regime's signals sit on the growth line \(growth −0\.01, inflation −1\.00\) - inflation ↓ agrees \(−1\.00\); they fit Quad 4 or Quad 1, so they neither confirm nor contradict Quad 1$/.test(v.say), v.say);   // z343 (SR-197): said as a close call
  assert.ok(Math.abs(v.top.p - 0.7551) < 1e-9 && v.top.regime === 'neutral' && v.coverage === 0.981);
  let b = sb.macroBadgeParts(snap);
  assert.strictEqual(JSON.stringify([b.label, b.value, b.meta]), '["MACRO","Quad 1 · Goldilocks","regime: a close call"]');
  assert.ok(!/98%/.test(b.meta + b.value + b.label));                         // the coverage is not shown as a confidence
  const card = sb.macroAgreementHtml();
  assert.ok(card.includes('CLOSE CALL · ON THE GROWTH LINE') && card.includes('Neutral / Mixed · 76% likely') && card.includes('signal coverage 98%') && card.includes('oil −21% in 60 days'), card.slice(0, 400));
  // a clear agreement, and a clear disagreement
  v = sb.macroHouseView({ quad: 1, regime: { scores: { macro: 0.4, trend: 0.3, breadth: 0.3, liquidity: 0.2, volatility: 0.5, crypto: 0.2 }, signal_notes: { commodity: { oil_60d_return: -0.1 } } } });
  assert.strictEqual(v.verdict, 'agree');
  v = sb.macroHouseView({ quad: 1, regime: { scores: { macro: -0.4, trend: -0.5, breadth: -0.6, liquidity: -0.3, volatility: -0.7, crypto: -0.5 }, signal_notes: { commodity: { oil_60d_return: 0.2 } } } });
  assert.strictEqual(JSON.stringify([v.verdict, v.implied.quad]), '["disagree",3]');
  sb.state.macro.current.quad = 1; sb.state.marketRegime = { scores: { macro: -0.4, trend: -0.5, breadth: -0.6, liquidity: -0.3, volatility: -0.7, crypto: -0.5 }, signal_notes: { commodity: { oil_60d_return: 0.2 } } };
  b = sb.macroBadgeParts(sb.state.marketRegime);
  assert.strictEqual(JSON.stringify([b.label, b.meta]), '["MACRO · MIXED READ","regime reads Quad 3"]');
  // no quad yet: the regime alone, with how likely it is - never its coverage
  sb.state.macro = null;
  b = sb.macroBadgeParts(snap);
  assert.strictEqual(JSON.stringify([b.label, b.value, b.meta]), '["REGIME",null,"76% likely"]');
  const app = src('app.js');
  assert.ok(app.includes("typeof macroBadgeParts === 'function'") && app.includes('SIGNAL COVERAGE') && app.includes("host.id = 'quad-agreement'"));
  // the Regime hero's 'Computed' time: '+00:00' times were made '+00:00Z' - Invalid Date
  const re = /\(\?:\[zZ\]\|\[\+-\]\\d\\d:\?\\d\\d\)\$/;
  assert.ok(app.includes("/(?:[zZ]|[+-]\\d\\d:?\\d\\d)$/.test(r.computed_at) ? r.computed_at : r.computed_at + 'Z'"));
  assert.ok(!isNaN(new Date(/(?:[zZ]|[+-]\d\d:?\d\d)$/.test('2026-12-29T21:18:19+00:00') ? '2026-12-29T21:18:19+00:00' : '2026-12-29T21:18:19+00:00Z')));
});

// ------------------------------------------------------------------------------------------------ z339 ---
test('Z339 bonds: the coupon a new Treasury pays per $1,000, what one bought 3 months ago is worth, a one-point rise', () => {
  const vm = require('vm');
  const sb = { console, Math, Number, String, Object, isFinite };
  sb.window = {}; sb.globalThis = sb;
  vm.createContext(sb); vm.runInContext(src('bondmath.js'), sb); Object.assign(sb, sb.window);
  // a par bond is worth $1,000 at its own coupon
  near(sb.bondPrice(4.5, 4.5, 10), 1000, 1e-9, 'par');
  // a 10-year 4 % bond at 5 %: 1000 * [0.02 * (1 - 1.025^-20) / 0.025 + 1.025^-20] = 922.05
  near(sb.bondPrice(4, 5, 10), 922.05, 0.01, '10y 4 % at 5 %');
  // a 30-year at 4.85 %: duration ~ 15.7, +1 point ~ −$145
  const r30 = sb.bondRow('30yr', 4.85, 4.70);
  near(r30.coupon, 48.5, 1e-9, 'coupon'); near(r30.half, 24.25, 1e-9, 'semiannual');
  near(r30.duration, 15.6, 0.3, 'duration');
  assert.ok(r30.up1 < -130 && r30.up1 > -160, String(r30.up1));
  assert.ok(r30.old < 1000 && r30.oldGain < 0, 'yields rose 15 bp: the bond bought 3 months ago is worth less');
  // z350: three months older - half-way to its coupon a 5 % bond at 5 % is 1000 x 1.025^0.5 = 1012.42 with 12.50 accrued
  const mid = sb.bondPriceAt(5, 5, 9.75);
  near(mid.dirty, 1012.4228, 0.001, 'with interest'); near(mid.accrued, 12.5, 1e-9, 'accrued'); near(mid.clean, 999.9228, 0.001, 'quoted');
  near(sb.bondPriceAt(4, 5, 10).clean, sb.bondPrice(4, 5, 10), 1e-9, 'on a coupon day the two agree');
  // rolling down a rising curve: the same yields as three months ago still move the price
  const curve = { '5yr': 4.0, '7yr': 4.2, '10yr': 4.5 }, roll = sb.bondRow('10yr', 4.5, 4.5, curve);
  near(roll.yLeft, 4.475, 1e-9, '9.75 years: between the 7- and the 10-year'); assert.ok(roll.old > 1001 && roll.old < 1003, String(roll.old));
  // bills: no coupon - bought below $1,000
  const b3 = sb.bondRow('3mo', 3.70, 3.90);
  assert.strictEqual(b3.kind, 'bill');
  near(b3.price, 1000 / (1 + 0.037 * 91 / 365), 1e-9, '3-month bill price');
  assert.strictEqual(b3.old, null);                                            // a 3-month bill bought 3 months ago has matured
  const b6 = sb.bondRow('6mo', 3.60, 3.90);
  assert.ok(b6.old > 0, 'a 6-month bill held 3 months has grown toward $1,000');
  // the cells
  const c = sb.bondCells('10yr', 4.20, 4.00);
  assert.ok(c.includes('$42.00 / yr') && c.includes('($21.00 × 2)') && c.includes('class="neg"') && /−\$1\d|−\$1,|−\$[0-9]/.test(c), c);
  assert.ok(sb.bondCells('1mo', 3.70, null).includes('no coupon · $996.97 → $1,000'), sb.bondCells('1mo', 3.70, null));
  assert.strictEqual(sb.bondCells('15yr', 4, 4), '<td>—</td><td>—</td><td>—</td>');
  const app = src('app.js');
  assert.ok(app.includes("${typeof bondCells === 'function' ? bondCells(key, t, m3, today) : ''}") && app.includes('Coupon per $1,000'));
  const html = src('index.html');
  assert.ok(html.indexOf('bondmath.js?v=') > html.indexOf('app.js?v='));
});

// ------------------------------------------------------------------------------------------------ z340 ---
test('Z340 earnings: every company with earnings on file - the season reports with revenue and growth, what is still to come, all on request', () => {
  const vm = require('vm');
  const sb = { console, Math, Number, String, Array, Object, Set, JSON, isFinite, Date, document: undefined, getStockbookRow: t => (t === 'ZZZ' ? { sector: 'Energy' } : null) };
  sb.window = sb; sb.globalThis = sb;
  vm.createContext(sb); vm.runInContext(src('earnings.js'), sb);
  const E = sb.EarningsTab;
  E._S.cal = { asOf: '2026-12-29T14:00:00Z', tickers: {
    AAA: { q: { d: '2026-10-20', e: 1.00, a: 1.10, re: 1e9, r: 1.1e9, eg: 12.5, rg: 8.1 }, next: { date: '2027-01-20', time: 'AMC', est: 1.2, rev: 1.2e9, eg: 9, st: 'e' } },
    BBB: { q: { d: '2026-11-05', e: 2.00, a: 1.80, re: 5e8, r: 4.8e8 }, next: { date: '2027-02-05', est: 2.1 } },
    ZZZ: { q: { d: '2026-12-01', e: 0.50, a: 0.50 } },
    OLD: { q: { d: '2026-07-20', e: 1, a: 2 } },                       // last quarter's report: not this season
  } };
  E._S.uni = { indices: { SPY: { members: [{ ticker: 'AAA', sector: 'Technology' }, { ticker: 'BBB', sector: 'Financials' }] } } };
  const A = E._allView({ quarter: { label: '3Q26', from: '2026-10-01' } }, '2026-12-29');
  assert.strictEqual(A.rows, 4);
  assert.strictEqual(JSON.stringify(A.rep.map(r => [r.ticker, r.sector])), '[["ZZZ","Energy"],["BBB","Financials"],["AAA","Technology"]]');   // newest first; a sector from the Stock Book when no index lists it
  assert.strictEqual(JSON.stringify([A.beat, A.miss, A.dec, A.rv, A.rbeat]), '[1,1,3,2,1]');
  assert.ok(Math.abs(A.med - 0) < 1e-12, 'median surprise of +10 %, -10 %, 0 = 0');
  assert.strictEqual(JSON.stringify(A.up.map(u => [u.ticker, u.date])), '[["AAA","2027-01-20"],["BBB","2027-02-05"]]');
  const e = src('earnings.js');
  assert.ok(e.includes('data-ern-ix="ALL"') && e.includes("moreBtn('res', res.length, resAll.length)") && e.includes("moreBtn('up', up.length, upAll.length)") && e.includes('Rev. surprise'));
  assert.ok(/earnings\.js\?v=20260615z(3[4-9]|4\d)\d/.test(src('index.html')));
});

// ------------------------------------------------------------------------------------------------ z341 ---
test('Z341 options: the actual contracts - unusual (volume at or past open interest) and the most traded by style, and a board across the chains', () => {
  const vm = require('vm');
  const sb = { console, Math, Number, String, Array, Object, Set, JSON, isFinite, Date, document: undefined, fetch: async () => ({ ok: false }) };
  sb.window = sb; sb.globalThis = sb;
  vm.createContext(sb); vm.runInContext(src('optionshub.js'), sb);
  const H = sb._optionsHub;
  assert.strictEqual(JSON.stringify([H.styleOf(0), H.styleOf(7), H.styleOf(8), H.styleOf(45), H.styleOf(46), H.styleOf(180), H.styleOf(181)]), '["short","short","swing","swing","position","position","leaps"]');
  near(H.moneyness(110, 100, 'call'), 0.10, 1e-12, 'a call 10 % above spot is 10 % OTM');
  near(H.moneyness(90, 100, 'put'), 0.10, 1e-12, 'a put 10 % below spot is 10 % OTM');
  // z350: the pipeline's rule - 500 contracts and twice the open interest
  assert.ok(H.isUnusual({ volume: 600, openInterest: 300 }) && !H.isUnusual({ volume: 300, openInterest: 10 }) && !H.isUnusual({ volume: 700, openInterest: 400 }) && H.isUnusual({ volume: 600, openInterest: 0 }));
  const day = n => new Date(Date.now() + n * 864e5).toLocaleDateString('en-CA', { timeZone: 'America/New_York' });
  const chain = { spot: 100, expiries: [
    { expiry: day(-1), dte: 0, calls: [{ strike: 100, volume: 99999, openInterest: 1 }], puts: [] },                       // z350: over - not listed
    { expiry: day(4), dte: 4, calls: [{ strike: 105, volume: 5000, openInterest: 1200, mid: 1.1, iv: 0.4 }, { strike: 110, volume: 50, openInterest: 900 }], puts: [{ strike: 95, volume: 800, openInterest: 3000 }] },
    { expiry: day(52), dte: 52, calls: [{ strike: 120, volume: 700, openInterest: 100 }], puts: [] },
    { expiry: day(388), dte: 388, calls: [{ strike: 150, volume: 40, openInterest: 2000 }], puts: [{ strike: 80, volume: 0, openInterest: 50 }] } ] };
  const list = H.contractsOf(chain);
  assert.strictEqual(list.length, 6);
  const pop = H.popularByStyle(list);
  assert.strictEqual(JSON.stringify(pop.short.map(c => [c.type, c.strike])), '[["call",105],["put",95],["call",110]]');   // by volume
  assert.strictEqual(JSON.stringify([pop.swing.length, pop.position.map(c => c.strike), pop.leaps.map(c => c.strike)]), '[0,[120],[150]]');   // zero-volume contracts left out
  assert.strictEqual(JSON.stringify(list.filter(H.isUnusual).map(c => c.strike)), '[105,120]');
  // the board: every print across the chains, calls or puts, by style
  const d = { prints: [
    { ticker: 'AAL', spot: 12, expiry: '2099-01-01', type: 'put', strike: 11.5, volume: 6881, openInterest: 2170, volOi: 3.2, iv: 0.46 },
    { ticker: 'NVDA', spot: 140, expiry: '2099-01-01', type: 'call', strike: 150, volume: 9000, openInterest: 1000, volOi: 9.0, iv: 0.55 } ] };
  let html = H.boardHtml(d);
  assert.ok(html.includes('UNUSUAL ACTIVITY · 2 CONTRACTS ON 2 TICKERS') && html.indexOf('>NVDA<') < html.indexOf('>AAL<'), 'highest vol / OI first');
  assert.ok(html.includes('+7.1% OTM') && html.includes('LEAPS'));
  H._S.ux.side = 'put';
  html = H.boardHtml(d);
  assert.ok(html.includes('>AAL<') && !html.includes('>NVDA<'));
  H._S.ux.side = '';
  assert.ok(/optionshub\.js\?v=20260615z3(4[1-9]|[5-9]\d)/.test(src('index.html')));   // z343 moved it on
});

// ------------------------------------------------------------------------------------------------ z343 ---
test('Z343 audit fixes: an expiry is gone at the 4 PM ET close (SR-196), index stories are not "Nano-cap $0.00" (SR-195), one verdict on Macro Quad (SR-197), times in ET (SR-201)', () => {
  const F = load(['_optEtNow']);
  // 21:30 UTC on 12-29 is 4:30 PM ET: the 12-29 expiry has closed; 20:30 UTC (3:30 PM ET) it is still trading
  let et = F._optEtNow(Date.parse('2026-12-29T21:30:00Z'));
  assert.strictEqual(JSON.stringify(et), '{"day":"2026-12-29","min":990}');
  const keep = (exp, e) => { const d = Math.round((Date.parse(exp + 'T00:00:00Z') - Date.parse(e.day + 'T00:00:00Z')) / 86400000); return d > 0 || (d === 0 && e.min < 960); };
  assert.ok(!keep('2026-12-29', et) && keep('2026-12-30', et));
  et = F._optEtNow(Date.parse('2026-12-29T20:30:00Z'));
  assert.ok(keep('2026-12-29', et));
  // 03:00 UTC on 12-30 is still 12-29 in New York (the browser's own midnight was the bug's other half)
  assert.strictEqual(F._optEtNow(Date.parse('2026-12-30T03:00:00Z')).day, '2026-12-29');
  const app = src('app.js');
  assert.ok(app.includes("}).filter(e => e.dteNow > 0 || (e.dteNow === 0 && !_optDayOver()));"));
  assert.ok(app.includes("const kind = /^\\^/.test(tk) ? 'Index' : /=F$/.test(tk) ? 'Futures'") && app.includes("'Market cap n/a'"));
  assert.ok(app.includes("({ agree: 'AGREE', close: 'CLOSE CALL', disagree: 'MIXED READ' }[hv.verdict])") && app.includes("'% likely'"));
  assert.ok(src('optionshub.js').includes("timeZone: 'America/New_York', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' }) + ' ET'"));
});

// ------------------------------------------------------------------------------------------------ z344 ---
test('Z344 audit fixes: Macro Quad loads by itself (SR-198), the news card Today from the tape quote (SR-195), no Beta 1.00 / EPS $0.00 on an empty card (SR-200)', () => {
  const app = src('app.js');
  assert.ok(/if \(tabName === 'macro' && !state\.macro\) \{\s*loadMacroTab\(false\);\s*\}/.test(app), 'the Macro Quad tab loads without waiting for Refresh');
  assert.ok(app.includes("_tapeQuote(article.ticker, sbRow, Date.now())") && app.includes('${escapeHtml(dayLabel)}'));
  const stub = app.slice(app.indexOf('function openManualMode(ticker)'), app.indexOf('function openManualMode(ticker)') + 900);
  assert.ok(/beta: null,/.test(stub) && /eps: null,/.test(stub) && !/beta: 1\.0,/.test(stub));
  assert.ok(app.includes('beta: stock.beta || DEFAULTS.defaultBeta,') && app.includes('eps: stock.eps || 0,'), 'the model keeps its defaults');
});

test('Z344 SR-199: Communication Services is XLC and Materials is XLB (they were XLK and XLI); FRED goes through the key proxy and the app never asks for a key', () => {
  const { sectorNameToETF } = load(['sectorNameToETF'], { pre: src('app.js').slice(src('app.js').indexOf('const SECTOR_ETFS = ['), src('app.js').indexOf('// Curated list of representative large-cap holdings')) + '\nglobalThis.__z344etfs = SECTOR_ETFS;\n' });
  const cases = { 'Communication Services': 'XLC', 'Basic Materials': 'XLB', 'Materials': 'XLB', 'Technology': 'XLK', 'Industrials': 'XLI',
    'Telecom Services': 'XLC', 'Entertainment': 'XLC', 'Specialty Chemicals': 'XLB', 'Industrial Metals & Mining': 'XLB', 'Steel': 'XLB',
    'Communication Equipment': 'XLK', 'Aerospace & Defense': 'XLI', 'Building Products & Equipment': null, 'Gold': 'XLB', 'Semiconductors': 'XLK' };
  for (const [name, want] of Object.entries(cases)) assert.strictEqual(sectorNameToETF(name), want, name);
  const etfs = globalThis.__z344etfs; delete globalThis.__z344etfs;
  const xlc = etfs.find(e => e.ticker === 'XLC'), xlb = etfs.find(e => e.ticker === 'XLB');
  assert.deepStrictEqual([xlc.favors, xlc.hurts, xlb.favors, xlb.hurts], [[1], [], [], []]);
  const app = src('app.js');
  // every ticker a quad playbook names has a row (TLT / GLD included)
  const quads = app.slice(app.indexOf('const QUADS = {'), app.indexOf('// Sector ETF ticker'));
  for (const m of quads.matchAll(/'([A-Z]{2,4}) \(/g)) assert.ok(etfs.some(e => e.ticker === m[1]), m[1] + ' has a row');
  assert.ok(/XLC:\s+\['META'/.test(app) && /XLB:\s+\['LIN'/.test(app));
  assert.ok(app.includes("const useKey = fredKey || (viaKeyProxy ? KEY_VIA_PROXY : '');"));
  assert.ok(!/add a free FRED API key|Add a FRED API key|Add a free FRED API key/.test(app), 'no prompt asks the user for a FRED key');
});

// ------------------------------------------------------------------------------------------------ z345 ---
test("Z345 Supabase keys (STATUS ⏰ 168 (a)): the key always on apikey; Bearer = a session's token, or the key itself only when it is a legacy JWT", () => {
  const LEGACY = 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJyb2xlIjoiYW5vbiJ9.c2lnbmF0dXJl', PUB = 'sb_publishable_abc123XYZ', SESS = 'eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiJ1In0.c2Vzcw';
  const { _sbIsJwt, _sbAuthHeaders, _portSupabaseHeaders, _analyticsSupabaseHeaders, _analyticsWriteHeaders } =
    load(['_sbIsJwt', '_sbAuthHeaders', '_portSupabaseHeaders', '_analyticsSupabaseHeaders', '_analyticsWriteHeaders'], {
      pre: 'let K = "", S = null; const getPortSupabaseAnon = () => K, getAnalyticsSupabaseAnon = () => K, _portAuthGet = () => S;' +
           'const getPortSupabaseUrl = () => "https://p.supabase.co", getAnalyticsSupabaseUrl = () => "https://p.supabase.co";' +
           'globalThis.__z345 = { set: (k, s) => { K = k; S = s; } };' });
  const set = globalThis.__z345.set; delete globalThis.__z345;
  assert.ok(_sbIsJwt(LEGACY) && !_sbIsJwt(PUB) && !_sbIsJwt('') && !_sbIsJwt(null));
  assert.strictEqual(JSON.stringify(_sbAuthHeaders(LEGACY)), JSON.stringify({ apikey: LEGACY, Authorization: 'Bearer ' + LEGACY }), 'legacy: unchanged');
  assert.strictEqual(JSON.stringify(_sbAuthHeaders(PUB)), JSON.stringify({ apikey: PUB }), 'publishable: apikey only');
  assert.strictEqual(JSON.stringify(_sbAuthHeaders(PUB, SESS)), JSON.stringify({ apikey: PUB, Authorization: 'Bearer ' + SESS }), "a session's token still goes on Bearer");
  set(LEGACY, null);
  assert.strictEqual(_portSupabaseHeaders().Authorization, 'Bearer ' + LEGACY);
  assert.strictEqual(_analyticsSupabaseHeaders().Authorization, 'Bearer ' + LEGACY);
  assert.strictEqual(_analyticsWriteHeaders().Authorization, 'Bearer ' + LEGACY);
  set(PUB, null);
  for (const h of [_portSupabaseHeaders(), _analyticsSupabaseHeaders(), _analyticsWriteHeaders({ Prefer: 'x' })]) {
    assert.strictEqual(h.apikey, PUB); assert.ok(!('Authorization' in h), 'no Bearer for a publishable key');
  }
  set(PUB, { access_token: SESS });
  assert.strictEqual(_portSupabaseHeaders().Authorization, 'Bearer ' + SESS);
  assert.strictEqual(_analyticsWriteHeaders().Authorization, 'Bearer ' + SESS, "the owner's session on the same project");
  // the modules: no unconditional Bearer of the public key left, and their inline rule behaves the same
  for (const f of ['live.js', 'quantdesk.js', 'secfilings.js', 'wrap.js']) {
    const s = src(f);
    assert.ok(!/Authorization: 'Bearer ' \+ (a|p\.a)\b/.test(s), f + ': no unconditional Bearer');
    const rule = new Function('return ' + s.match(/\(k => \(\/\^eyJ[^\n]*?: \{ apikey: k \}\)\)/)[0])();
    assert.strictEqual(JSON.stringify(rule(LEGACY)), JSON.stringify({ apikey: LEGACY, Authorization: 'Bearer ' + LEGACY }), f);
    assert.strictEqual(JSON.stringify(rule(PUB)), JSON.stringify({ apikey: PUB }), f);
  }
  const app = src('app.js');
  assert.ok(!/'Authorization': `Bearer \$\{anon\}`|Bearer \$\{bearer \|\| anon\}|Bearer \$\{sess \? sess\.access_token : anon\}/.test(app), 'app.js: no unconditional anon Bearer');
});

// ------------------------------------------------------------------------------------------------ z349 ---
// risk.js in a sandbox. `over` adds or replaces globals (the app's own functions are plain window functions).
function riskTab(over = {}) {
  const vm = require('vm'), els = {};
  const el = id => els[id] || (els[id] = { id, innerHTML: '', textContent: '', hidden: false, dataset: {}, clientWidth: 640, offsetWidth: 640, isConnected: true, setAttribute() {}, focus() {}, addEventListener() {}, contains: () => false, querySelectorAll: () => [], querySelector: () => null });
  const store = {}, sb = Object.assign({ console: { log() {}, warn() {} }, setTimeout, clearTimeout, Date, Math, JSON, Promise, Float64Array, fetch: async () => ({ ok: false }),
    localStorage: { getItem: k => (k in store ? store[k] : null), setItem: (k, v) => { store[k] = String(v); }, removeItem: k => { delete store[k]; } },
    document: { getElementById: el, createElement: () => ({}), head: { appendChild() {} }, activeElement: null }, innerWidth: 1280, addEventListener() {} }, over);
  sb.window = sb; vm.createContext(sb); vm.runInContext(src('risk.js'), sb);
  return { T: sb.RiskTab, M: sb.RiskTab._math, els, el, store, sb };
}
const cycle = (pattern, n) => Float64Array.from({ length: n }, (_, i) => pattern[i % pattern.length]);

test('Z349 Risk maths against known answers: volatility, the 1-in-20 day, independent bets, risk shares, beta', () => {
  const { M } = riskTab(), n = 252, days = Array.from({ length: n + 1 }, (_, i) => 'd' + i), leg = (t, w, r) => ({ t, n: t, g: t, w, r });
  // +1 % / -1 % every other day: sd = 1 % x sqrt(n / (n - 1)), a year = x sqrt(252)
  near(M.vol(cycle([.01, -.01], n)).sd, .01 * Math.sqrt(252 / 251) * Math.sqrt(252), 1e-12);
  // 1..100 bps of loss and gain: a steady drift changes nothing, the 5th percentile is where it should be
  const ramp = Float64Array.from({ length: 201 }, (_, i) => (i - 100) / 1e4);
  near(M.badDay(ramp), .009, 1e-12); near(M.badDay(ramp.map(x => x + .003)), .009, 1e-12, 'drift taken out');
  // the Holy Grail curve: sqrt((1 + (n - 1) rho) / n) - 15 unrelated bets leave 25.8 % (a 74 % cut, SR-172), at 60 % alike 79 %
  near(M.left(15, 0), 1 / Math.sqrt(15), 1e-12); near(1 - M.left(15, 0), .742, .0005); near(M.left(15, .6), Math.sqrt(9.4 / 15), 1e-12);
  // four orthogonal series (Hadamard rows), equal weight: exactly four bets, half the risk of one, each a quarter of it
  const s = .01, H4 = [[1, -1, 1, -1], [1, 1, -1, -1], [1, -1, -1, 1]], mk = cycle([s, s, s, s, -s, -s, -s, -s], n);
  let m = M.measure([...H4.map((h, i) => leg('A' + i, .25, cycle(h.map(x => x * s), n))), leg('MK', .25, mk)], mk, days, n);
  near(m.bets, 4, .02); near(m.left, .5, .002); m.legs.forEach(l => near(l.risk, .25, .005)); near(m.legs.reduce((a, l) => a + l.risk, 0), 1, 1e-9, 'the shares add up');
  // the same thing twice is one bet; long and short the same thing is no risk; twice the market has beta 2, R2 1
  m = M.measure([leg('X', .5, mk), leg('Y', .5, mk)], mk, days, n); near(m.bets, 1, 1e-9); near(M.corr(m.legs[0], m.legs[1]), 1, 1e-9);
  m = M.measure([leg('X', .5, mk), leg('Y', -.5, mk)], mk, days, n); near(m.V.sd, 0, 1e-12); assert.ok(m.legs.every(l => l.risk === 0));
  m = M.measure([leg('L', 1, mk.map(x => 2 * x))], mk, days, n); near(m.beta, 2, 1e-9); near(m.r2, 1, 1e-9); near(m.V.sd, 2 * M.vol(mk).sd, 1e-9);
  // a hedge lowers the risk: its share is negative and the shares still add to one
  m = M.measure([leg('L', 1, mk.map((x, i) => x + H4[0][i % 4] * s)), leg('S', -.3, mk)], mk, days, n); assert.ok(m.legs[1].risk < 0); near(m.legs[0].risk + m.legs[1].risk, 1, 1e-9);
});

test('Z349 Risk: too little history says so - no 1-in-20 under 100 days, no 1-in-100 under 500, no name under 60', () => {
  const { M } = riskTab(), N = 1260, days = Array.from({ length: N + 1 }, (_, i) => 'd' + i), mk = cycle([.01, -.01, .02, -.015], N), leg = (t, r) => ({ t, n: t, g: 'G', w: .5, r });
  const at = n => M.measure([leg('A', mk)], mk, days, n);
  assert.strictEqual(at(63).bad, null); assert.ok(at(252).bad > 0); assert.strictEqual(at(252).bad99, null); assert.ok(at(1260).bad99 > 0);
  const young = k => mk.map((x, i) => (i < N - k ? NaN : 1.5 * x));
  let m = M.measure([leg('A', mk), leg('NEW', young(40))], mk, days, 252); assert.deepStrictEqual([m.names, m.out.length, m.out[0].t], [1, 1, 'NEW'], '40 days: left out');
  m = M.measure([leg('NEW', young(100))], mk, days, 252); assert.deepStrictEqual([m.names, m.young], [1, 1]); near(m.beta, .75, 1e-9, 'half the money in a 1.5-beta name: before it listed it stands in at that beta');
  assert.deepStrictEqual([M.recordStats(Array(59).fill(.01)).sd, M.recordStats([...cycle([.01, -.01], 60)]).bad], [null, null]);
  assert.ok(M.recordStats([...cycle([.01, -.01], 60)]).sd > 0 && M.recordStats([...cycle([.01, -.01], 100)]).bad > 0);
});

test('Z349 Risk: prices onto the calendar - a missing day keeps the last close, a 10x jump is a units mix-up, a rally before listing is unknown', () => {
  const { M } = riskTab(), h = [{ d: '2026-01-02', c: 100 }, { d: '2026-01-06', c: 110 }, { d: '2026-01-07', c: 11000 }, { d: '2026-01-08', c: 11110 }];
  const { r, own } = M.returnsOn(h, ['2026-01-05', '2026-01-06', '2026-01-07', '2026-01-08', '2026-01-09']);
  near(r[0], .1, 1e-12); assert.strictEqual(r[1], 0); near(r[2], .01, 1e-12); assert.strictEqual(r[3], 0); assert.strictEqual(own, 4);
  const late = M.returnsOn(h, ['2025-12-30', '2025-12-31', '2026-01-02', '2026-01-05', '2026-01-06']); assert.ok(isNaN(late.r[0]) && isNaN(late.r[1])); near(late.r[3], .1, 1e-12);
});

test("Z349 Risk: VAL's own record is Bets' record - the same volatility, 1-in-20 day and drawdown from the same days", () => {
  const { M } = riskTab(); let v = 1e5, seed = 7; const rnd = () => (seed = seed * 16807 % 2147483647) / 2147483647 - .5, series = [{ date: '2026-06-01', value: v, flow: 0 }];
  for (let i = 1; i < 139; i++) { const flow = i === 20 ? 3429.07 : 0; v = v * (1 + rnd() * .03) + flow; series.push({ date: new Date(Date.UTC(2026, 5, 1 + i)).toISOString().slice(0, 10), value: v, flow }); }
  const { botRiskMetrics } = load(['botRiskMetrics'], { globals: { _botCloseCache: { X: [1] }, _botDailySeries: () => series, botMarkToMarket: () => ({ bets: [] }), BOT_STARTING_BANKROLL: 1e5, _botPriceOf: () => null,
    botTickerLedger: () => ({ openPositions: [], totalRealized: 0, totalUnrealized: 0 }), botSettledStats: () => ({ closed: [], wins: [], losses: [], grossWin: 0, grossLoss: 0 }), _botSectorBreakdown: () => [], getHistoryForTicker: () => null } });
  const bets = botRiskMetrics(null), mine = M.recordOf(series.map(p => ({ d: p.date, v: p.value, flow: p.flow })), null);
  near(mine.sd, bets.annVol, 1e-12); near(mine.bad, -bets.var95, 1e-12); near(mine.dd, bets.maxDD, 1e-12); assert.strictEqual(mine.n, 138);
  // a ledger with weekends and a Saturday deposit: the deposit is never a gain, and lands on Monday
  const r = M.recordOf([{ d: 'fri', v: 1000 }, { d: 'sat', v: 1500, flow: 500 }, { d: 'mon', v: 1515 }], new Set(['fri', 'mon'])); near(r.days[0], .015, 1e-12); assert.strictEqual(r.n, 1);
});

test('Z349 Risk: positions - shorts are negative, options count at delta and cap at what they are worth, a cents quote is not 100x', () => {
  const { T } = riskTab({ getStockbookRow: () => null, classifyAsset: () => 'equity' }), px = { LLY: 1000, TSLA: 400, KO: 100, 'CT=F': 83.55, SHEL: 95 }, P = Object.fromEntries(T._books.botPositions([
    { status: 'open', ticker: 'LLY', direction: 'long', shares: 5, entryPrice: 900, sector: 'Healthcare', name: 'Eli Lilly and Company' },
    { status: 'open', ticker: 'TSLA', direction: 'short', shares: 10, entryPrice: 410, name: 'Tesla, Inc.' },
    { status: 'open', ticker: 'CT=F', direction: 'long', shares: 1000, entryPrice: .91 },
    { status: 'open', ticker: 'KO', direction: 'long', instrument: 'option', optionContracts: 2, optionDelta: .6, optionMark: 7.5, optionPremium: 8.95, entryPrice: 96 },
    { status: 'open', ticker: 'SHEL', direction: 'long', instrument: 'option', optionContracts: 6, optionDelta: .2, optionMark: -1.25, optionCredit: true, optionWidth: 5, entryPrice: 99 },
    { status: 'closed', ticker: 'NVDA', direction: 'long', shares: 99, entryPrice: 1 }], 1e5, t => px[t]).map(p => [p.t, p]));
  assert.strictEqual(Object.keys(P).length, 5); near(P.LLY.w, .05, 1e-12); near(P.TSLA.w, -.04, 1e-12); near(P['CT=F'].w, .008355, 1e-12);
  near(P.KO.w, 200 * .6 * 100 / 1e5, 1e-12); near(P.KO.cap, .015, 1e-12); near(P.SHEL.cap, 600 * 3.75 / 1e5, 1e-12, 'a credit spread loses its width less what is left of the credit');
  assert.strictEqual([P.LLY.n, P.LLY.g, P.TSLA.n].join('|'), 'Eli Lilly|Health care|Tesla');
  // a made-up account: $20,000 cash, 100 shares at $50, 20 short at $100, two bought calls worth $3 a share
  const row = { ZZA: { price: 50 }, ZZB: { price: 100 }, ZZC270618C00050000: { price: 3 }, ZZC: { price: 52 } };
  const R = riskTab({ getStockbookRow: t => row[t] || null, classifyAsset: () => 'equity', positionMultiplier: e => (/\d{8}$/.test(e.ticker) ? 100 : 1) }).T._books.portfolioPositions([
    { position: 'Long', ticker: 'ZZA', qty: 100, costBasis: 40 }, { position: 'Short', ticker: 'ZZB', qty: 20, costBasis: 90 }, { position: 'Long', ticker: 'ZZC270618C00050000', qty: 2, costBasis: 4 },
    { position: 'Watching', ticker: 'ZZD', qty: 5, costBasis: 1 }, { position: 'Sold', ticker: 'ZZA', qty: 5, costBasis: 1 }], 20000, t => row[t] && row[t].price, '2026-12-29');
  near(R.eq, 20000 + 5000 - 2000 + 600, 1e-9, 'net equity as the Portfolio tab counts it'); assert.strictEqual(R.pos.length, 3); near(R.pos[0].w, 5000 / R.eq, 1e-12); near(R.pos[1].w, -2000 / R.eq, 1e-12);
  assert.ok(R.pos[2].t === 'ZZC' && R.pos[2].no === 'no delta' && R.pos[2].w === 0, 'no closes yet: the option is left out and said so');
  const { M } = riskTab(); near(M.bsDelta(true, 100, 100, 1, .2, .05), .6368, 1e-4, 'Hull: at the money, 20 %, 5 %'); near(M.bsDelta(false, 100, 100, 1, .2, .05), -.3632, 1e-4);
});

test('Z349 Risk: past crashes - a bought option stops at its premium, a name without prices stands in at beta, another market\'s holiday uses the close before', () => {
  const { M } = riskTab(), two = (a, b) => [{ d: '2020-02-19', c: a }, { d: '2020-03-23', c: b }], spy = two(100, 66), h = { A: two(10, 5), OLD: [{ d: '2020-02-18', c: 10 }, { d: '2020-03-20', c: 8 }], NEW: [{ d: '2024-01-02', c: 1 }], X: [] };
  const run = pos => M.stress(pos, t => h[t], t => ({ NEW: 2, A: 1 }[t]), spy);
  let e = run([{ t: 'A', w: .5 }]); assert.strictEqual(e.length, 1); near(e[0].spx, -.34, 1e-12); near(e[0].book, -.25, 1e-12);
  near(run([{ t: 'A', w: .5, cap: .02 }])[0].book, -.02, 1e-12); near(run([{ t: 'A', w: -.5 }])[0].book, .25, 1e-12, 'a short gains');
  e = run([{ t: 'NEW', w: .1 }, { t: 'OLD', w: .1 }, { t: 'X', w: .4 }])[0]; near(e.book, -.068 - .02, 1e-12); assert.deepStrictEqual([e.fb, e.of], [1, 2]);
});

test('Z349 Risk: without the key the portfolio, the index and Quant are never read, and the page says only that they are private', async () => {
  const read = [], spy = n => () => { read.push(n); return []; }, day0 = Date.UTC(2021, 0, 1);
  const hist = Array.from({ length: 1400 }, (_, i) => ({ d: new Date(day0 + i * 864e5).toISOString().slice(0, 10), c: 100 + (i % 7) }));
  const world = owner => riskTab({ isOwnerDevice: () => owner, loadPortfolio: spy('portfolio'), getCashPosition: () => { read.push('cash'); return 1; }, getGoodGlobeIndexEntries: spy('index'), getStockbookRow: () => ({ sector: 'Technology' }), classifyAsset: () => 'equity',
    fetch: async u => { read.push('quant ' + u); return { ok: false }; }, loadBotState: () => ({ bets: [{ status: 'open', ticker: 'AAA', direction: 'long', shares: 10, entryPrice: 100 }] }), botBookValue: () => ({ cash: 9000, openMarketValue: 1000 }),
    botRiskMetrics: () => ({ closesIn: true, annVol: .1, var95: -.01 }), _botDailySeries: () => [], _botClosesLoading: false, _botCloseCache: { AAA: 1 },
    VChart: { fetchDaily: async () => hist, indexDaily: async () => { read.push('index'); return { points: [], members: [] }; }, accountSeries: async () => { read.push('ledger'); return null; } } });
  let w = world(false); w.T.render(w.el('risk-mount')); await new Promise(r => setTimeout(r, 60));
  assert.deepStrictEqual(read, [], 'nothing private read or fetched'); assert.strictEqual(w.T._books.BOOK.val.state, 'ready');
  const rows = w.els['rk-rows'].innerHTML; assert.strictEqual((rows.match(/Opens only with the key/g) || []).length, 3); assert.ok(/data-book="val"/.test(rows) && /data-book="build"/.test(rows) && !/data-book="(idx|prt|quant)"/.test(rows));
  w = world(true); w.T.render(w.el('risk-mount')); await new Promise(r => setTimeout(r, 60)); assert.ok(['portfolio', 'index'].every(x => read.includes(x)) && read.some(x => /TRAPP2-QUANT/.test(x)));
  assert.ok(!/Opens only/.test(w.els['rk-rows'].innerHTML));
});

test('Z349 Risk: the old calculator is out, its saved rows open under Build your own, and the tab is wired', () => {
  const { T } = riskTab(), old = T._books.fromOld(JSON.stringify({ legs: [{ name: 'GME · GameStop', weight: 25 }, { name: 'AAPL — Apple Inc', weight: 50 }, { name: 'Trend Following', weight: 12.5 }, { name: 'GME · GameStop', weight: 5 }] }), t => ['GME', 'AAPL'].includes(t));
  assert.strictEqual(JSON.stringify(old), JSON.stringify({ legs: [{ t: 'GME', w: .3 }, { t: 'AAPL', w: .5 }], lost: 1 })); assert.strictEqual(T._books.fromOld('not json', () => true).legs.length, 0);
  const app = src('app.js'), html = src('index.html');
  assert.ok(!/renderHolyGrailChart|RISK_PRESETS|state\.risk\b/.test(app + src('derived.js')) && !/risk-comp-corr|holy-grail-svg/.test(html), 'no sliders, presets or typed returns');
  assert.ok(app.includes("window.RiskTab.render(document.getElementById('risk-mount'))") && html.includes('<div id="risk-mount"></div>'));
  assert.ok(html.indexOf('risk.js?v=') > html.indexOf('derived.js?v=') && html.indexOf('risk.js?v=') > html.indexOf('charts.js?v='));
});

// ------------------------------------------------------------------------------------------------ z350 ---
test('Z350 the odds on a price: calendar days are not trading days, a short record is not a forecast, neutral evidence leaves them alone (SR-137)', () => {
  const P = load(['logit', 'invLogit', 'probHistorical', 'blendProbabilities'], { file: 'pages/probability.js', globals: { DRIFT_SPREAD: 0.05, normCdf: extractCdf() } });
  // +2 % / -1.8 % by turns on 252 closes a year: volatility ~30 %, a strong past
  const day = i => new Date(Date.UTC(2024, 0, 1) + i * 864e5 * 365.25 / 252).toISOString().slice(0, 10);
  let p = 100; const h = Array.from({ length: 505 }, (_, i) => ({ date: day(i), price: (p *= i % 2 ? 1.02 : 0.982) }));
  const S = h[h.length - 1].price, r = P.probHistorical(h, S, S, 'above', 365.25, 0.05);
  const x = [Math.log(1.02), Math.log(0.982)], sd = Math.sqrt(((x[0] - x[1]) / 2) ** 2 * 504 / 503) * Math.sqrt(252);
  near(r.annualizedVol, sd, 0.002); near(r.years, 2, 0.02);
  near(r.trust, .0025 / (.0025 + sd * sd / 2), 0.002, 'two years at this volatility say little');
  near(r.p, 1 - extractCdf()(-(r.annualizedDrift - sd * sd / 2) / sd), 0.003, 'a year ahead is a year, not 1.45 of them');
  near(P.probHistorical(h, S, S, 'below', 365.25, 0.05).p, 1 - r.p, 1e-12);
  // far past the level: $57 against 'below $100' in 90 days at 90 % volatility
  let q = 40; const wild = Array.from({ length: 440 }, (_, i) => ({ date: day(i), price: (q *= i % 2 ? 1.06 : 0.9475) }));
  const w = P.probHistorical(wild, 57.05, 100, 'below', 90, 0.05); assert.ok(w.p > 0.85 && w.p < 0.99, `it read 54 %: ${w.p}`);
  // today's ticks share one date: they are one close
  near(P.probHistorical(h.concat([1, 2, 3].map(k => ({ date: h[h.length - 1].date, price: S }))), S, S, 'above', 90).annualizedVol, r.annualizedVol, 1e-9);
  assert.strictEqual(P.probHistorical(h.slice(0, 20), S, S, 'above', 90), null);
  const s = src('pages/probability.js');
  assert.ok(s.includes('macro: lean(components.macro), cross: lean(components.cross), manual: manualP === 0.5 ? null : manualP'));
});
function extractCdf() { return load(['normCdf'], {}).normCdf; }

test('Z350 today\'s dollar ticks join a foreign history in its own currency; no rate, no tick (SR-174: 2222.SR\'s $1.87 low)', () => {
  const rows = { '2222.SR': { price: 7, _usdNormalized: true, _fxRate: 1 / 3.75 }, AAPL: { price: 340 } };
  const f = load(['_tickToListing', '_appendIntradayToHistory', '_intradayAsHistory'], { globals: { getStockbookRow: t => rows[t] || null, ensureRowNormalized: () => {}, _tickerLocalCurrency: t => (/\.SR$/.test(t) ? 'SAR' : /\.T$/.test(t) ? 'JPY' : null),
    getIntradayPoints: () => [{ t: 1, p: 7 }], etTradingDate: () => '2026-12-29' } });
  const hist = [{ date: '2026-12-28', price: 26.3, close: 26.3 }], out = f._appendIntradayToHistory('2222.SR', hist);
  near(out[1].price, 26.25, 1e-9); near(Math.min(...out.map(r => r.price)), 26.25, 1e-9);
  near(f._appendIntradayToHistory('AAPL', hist)[1].price, 7, 1e-12); assert.strictEqual(f._appendIntradayToHistory('7203.T', hist).length, 1, 'no rate for it: left out');
  const { _rangeWithToday: rw } = load(['_rangeWithToday'], {});
  assert.deepStrictEqual([{ ...rw({ price: 1.0632, low52: 1.0676, high52: 1.1974 }) }.low52, { ...rw({ price: 1.25, low52: 1.0676, high52: 1.1974 }) }.high52, { ...rw({ price: 0.2, low52: 1.0676, high52: 1.1974 }) }.low52], [1.0632, 1.25, 1.0676], 'a new low today counts, a units mix-up does not');
  assert.strictEqual(f._intradayAsHistory('7203.T'), null); near(f._intradayAsHistory('2222.SR')[0].close, 26.25, 1e-9);
});

test('Z350 the valuation\'s risk-free rate is the Treasury\'s 10-year of the day, and the box says where it is from (SR-175)', () => {
  const curve = { rows: [{ date: '2026-12-28', '10yr': 5.02 }, { date: '2026-12-29', '10yr': 5.06 }, { date: '2026-12-30', '10yr': null }] }, st = { inputs: { riskFreeRate: 5.06 } };
  const g = c => ({ _tsyCurve: c, DEFAULTS: { riskFreeRate: 0.045 }, state: st }), f = load(['riskFree10Y', 'riskFreeNote'], { globals: g(curve) });
  assert.deepStrictEqual({ ...f.riskFree10Y() }, { pct: 5.06, date: '2026-12-29' }); assert.strictEqual(f.riskFreeNote(), 'US Treasury, 2026-12-29');
  st.inputs.riskFreeRate = 4.5; assert.ok(/^kept as typed or saved - the 10-year is 5\.06% \(2026-12-29\)$/.test(f.riskFreeNote()));
  const none = load(['riskFree10Y', 'riskFreeNote'], { globals: g({}) }); assert.deepStrictEqual({ ...none.riskFree10Y() }, { pct: 4.5, date: null }); assert.ok(/stand-in/.test(none.riskFreeNote()));
  const a = src('app.js'); assert.ok(!a.includes('i.taxRate = taxRate'), 'last year\'s effective rate no longer lands in the marginal box (SR-177)');
  assert.ok(!a.includes('daily_treasury_yield_curve_rates') && a.includes('Math.max(Math.min(0.1, i.beta), i.beta + boxMuller()'), 'SR-152, SR-153');
});

test('Z350 a currency is quoted the right way round, its range in the same units, and never with a $ (SR-178)', () => {
  const els = {}, el = id => (els[id] = els[id] || { textContent: '', title: '', style: {} }), st = { priceChart: {} };
  const f = load(['updateFxPriceDisplay', 'fxInvertOn'], { globals: { document: { getElementById: el }, classifyAsset: () => 'fx', state: st } });
  f.updateFxPriceDisplay({ ticker: 'EURUSD=X', price: 1.0641, high52: 1.2, low52: 1.06 });
  assert.strictEqual(els['s-price'].textContent, '1.0641 USD per EUR'); assert.strictEqual(els['s-52w'].textContent, '1.06 – 1.2'); assert.strictEqual(els['s-52w-pct'].textContent, '3% of range');
  f.updateFxPriceDisplay({ ticker: 'JPY=X', price: 160, high52: 200, low52: 125 });
  assert.strictEqual(els['s-price'].textContent, '0.0062500 USD per JPY'); assert.strictEqual(els['s-52w'].textContent, '0.0050000 – 0.0080000'); assert.strictEqual(els['s-52w-pct'].textContent, '42% of range');
  Object.assign(st.priceChart, { fxInvert: false, fxInvertFor: 'JPY=X' }); assert.strictEqual(f.fxInvertOn('JPY=X'), false); assert.strictEqual(f.fxInvertOn('KRW=X'), true, 'your choice holds for that pair only'); assert.strictEqual(f.fxInvertOn('GBPUSD=X'), false);
});

test('Z350 the quant book\'s value counts every live trade, whatever the ledger has loaded (SR-189)', () => {
  const s = src('quantdesk.js'), i = s.indexOf('  function bookTotals(d) {'), bookTotals = new Function(s.slice(i, s.indexOf('\n  }\n', i) + 4) + '; return bookTotals;')();
  const shadow = Array.from({ length: 1000 }, () => ({ mode: 'shadow', pnl: -9 })), live = Array.from({ length: 14 }, (_, k) => ({ mode: 'live', pnl: k ? -4 : -6.49 }));
  const summ = { asOf: '2026-12-29T21:02:00Z', live: { n: 14 }, shadow: { n: 19489 }, curve: [['a', 0, 0], ['b', -58.49, -179190.55]] };
  let b = bookTotals({ trades: shadow, liveTrades: live, summ }); assert.strictEqual(b.live.n, 14); near(b.live.pnl, -58.49, 1e-9); near(b.shadow.pnl, -179190.55, 1e-9); assert.strictEqual(b.shadow.n, 19489);
  b = bookTotals({ trades: shadow, liveTrades: null, summ }); near(b.live.pnl, -58.49, 1e-9); assert.ok(b.live.asOf);
  b = bookTotals({ trades: shadow, summ: null }); assert.deepStrictEqual([b.live.n, b.live.loaded], [0, true], 'nothing to go by: it says so');
});

test('Z350 the calendar: the Fed\'s minutes three weeks after a decision, a holiday by its name, and minutes are not a decision (SR-187)', async () => {
  const doc = CAL(); doc.fed.meetings = [{ start: '2026-12-08', date: '2026-12-09', sep: true }].concat(doc.fed.meetings);
  const k = await calendar('2026-12-29T17:00:00Z', { 'data/macro/calendar.json': doc }); k.S.ym = '2026-12'; const t = k.text();
  assert.ok(/Wed 30 Fed minutes 2:00 PM ET . expected: three weeks after the Dec 8-9 meeting/.test(t), t.slice(t.indexOf('Tue 29'), t.indexOf('Tue 29') + 200));
  assert.ok(/Fri 25 Market closed Christmas Day/.test(t)); assert.ok(/Fed decision Dec 9(?!,)/.test(t), 'the minutes are not a second decision');
  k.S.ym = '2027-02'; assert.ok(/Wed 17 Fed minutes/.test(k.text()) && k.text().includes('no Fed decision'));
});

test('Z350 small ones: a peso is not ConocoPhillips, a place is not a product, euros are not dollars, a leveraged ETF is not levered twice', () => {
  const u = src('ux.js'), i = u.indexOf("  const CCY = new Set("), is = new Function(u.slice(i, u.indexOf('\n  function tagLeaf', i)) + '; return isCurrencyCode;')();
  const cell = (txt, own) => ({ textContent: own, parentElement: { textContent: txt } });
  assert.ok(is(cell('3.75 SAR', 'SAR'), 'SAR') && is(cell('USD/COP', 'COP'), 'COP') && !is(cell('COP ConocoPhillips', 'COP'), 'COP') && !is(cell('SAR Saratoga $25.10', 'SAR'), 'SAR') && !is(cell('AAPL 340', 'AAPL'), 'AAPL'));
  const a = src('app.js'), j = a.indexOf('const NOT_A_PRODUCT'), re = new Function(a.slice(j, a.indexOf("'i');", j) + 5) + '; return NOT_A_PRODUCT;')();
  ['It', 'In', 'Japan', 'Toyota Motor Corporation', 'All Other', 'North America'].forEach(x => assert.ok(re.test(x), x)); ['iPhone', 'Corolla', 'Azure', 'Costco', 'Model Y'].forEach(x => assert.ok(!re.test(x), x));
  const h = src('headcount.js'), m = h.indexOf('  const SYM = {'), money = new Function(h.slice(m, h.indexOf('\n  const qlab', m)) + '; return money;')();
  assert.strictEqual(money(751000, 'EUR'), '€751K'); assert.strictEqual(money(32.7e9, 'EUR'), '€32.7B'); assert.strictEqual(money(751000), '$751K'); assert.strictEqual(money(null, 'EUR'), '—');
  const { T, M } = riskTab({ getStockbookRow: () => null, classifyAsset: () => 'equity' }), p = T._books.botPositions([{ status: 'open', ticker: 'NVDA', markTicker: 'NVDL', instrument: 'leveraged_etf', leverage: 2, direction: 'long', shares: 10, entryPrice: 80 }], 1e5, () => 80);
  assert.strictEqual(p[0].t, 'NVDL'); near(p[0].w, .008, 1e-12);
  // a name listed inside the window keeps its own moves before it: as jumpy over the year as over the days it traded
  const N = 252, mk = cycle([.01, -.01, .01, -.01], N), own = cycle([.03, .03, -.03, -.03], N), y = mk.map((x, k) => (k < N - 100 ? NaN : 1.5 * x + own[k])), w = M.windowOf(y, mk, N);
  near(M.vol(w.r).sd, M.vol(w.r.slice(N - 100)).sd, 0.01); assert.ok(M.vol(w.r).sd > 1.8 * 1.5 * M.vol(mk).sd, 'at beta alone it was 1.5 x the market\'s');
  const c = src('credit.js'); assert.ok(c.includes('function episodeLine(doc)') && c.includes('id="cr-episode"'));
});

test('Z350 the Fed\'s range comes from the Fed\'s own calendar when FRED can\'t be read: 4.00-4.25 % after December, not April\'s 3.50-3.75 %', async () => {
  const st = { history: [{ date: '2026-04-29', move: 'hold', bps: 0, rangeLow: 3.5, rangeHigh: 3.75 }], currentRange: { low: 3.5, high: 3.75, asOf: '2026-04-29' } }; let saved = 0;
  const m = [['2026-04-29', 'hold', 0, 3.5], ['2026-06-17', 'hold', 0, 3.5], ['2026-09-16', 'hike', 25, 3.75], ['2026-12-09', 'hike', 25, 4]].map(([date, move, bp, lower]) => ({ date, outcome: { move, bp, lower, upper: lower + .25 } })).concat([{ date: '2027-01-27' }]);
  const f = load(['_fedLatest', 'syncFedDecisionsFromFred'], { globals: { _fedSyncAt: 0, _fedSyncing: false, FOMC_SCHEDULE: [], loadFedState: () => st, saveFedState: () => { saved++; }, GH_RAW: 'x', fetch: async () => ({ ok: false }),
    window: { Planning: { load: async () => {}, _S: { doc: { fed: { meetings: m } } } } } } });
  assert.strictEqual(await f.syncFedDecisionsFromFred(true), true); assert.strictEqual(saved, 1);
  assert.deepStrictEqual({ ...st.currentRange }, { low: 4, high: 4.25, asOf: '2026-12-09' }); assert.strictEqual(st.history.length, 4, 'the one on file stays, the one to come is not a decision');
  assert.strictEqual(await f.syncFedDecisionsFromFred(true), false, 'nothing new the second time');
});

test('Z350 the chief executive is the one in the company\'s filings, not the first officer on the feed\'s list (SR-134)', () => {
  const s = src('secfilings.js'), i = s.indexOf('  const nameWords ='), j = s.indexOf('\n  // ----', i), { ceoNow, prettyName } = new Function(s.slice(i, j) + '; return { ceoNow, prettyName };')();
  const co = roles => ({ leadership: { people: Object.fromEntries(roles.map(([name, title, asOf, x], k) => [k, { name, roles: [{ title, asOf, source: 'Form 4', ...x }] }])) } }), D = '2026-12-30';
  assert.deepStrictEqual({ ...ceoNow(co([['John Ternus', 'CEO', '2026-10-02'], ['Timothy D Cook', 'Exec Chair', '2026-10-02'], ['Kevan Parekh', 'CFO', '2026-10-17']]), 'Mr. Timothy Donald Cook', D) }, { name: 'John Ternus', title: 'CEO', source: 'Form 4', asOf: '2026-10-02' });
  // the same person under another spelling, a degree or a nickname: the page keeps its own form
  for (const [feed, sec] of [['Mr. Satya  Nadella', 'Satya Nadella'], ["Mr. Shane M. O'Kelly", 'Shane M. OKelly'], ['Mr. Ernesto Jose Garateix CPCU', 'Ernie J. Garateix'], ['Dr. Edward C. Dowling Jr., B.Sc., M.Sc., Ph.D.', 'Edward C. Dowling'], ['Mr. Mark  Pearson FCCA', 'Mark Pearson'], ['Mr. David  Velez-Osomo', 'Osorno David Velez'], ['Ms. Natascha  Viljoen BEng (PrEng), EMBA', 'Natascha Viljoen']])
    assert.strictEqual(ceoNow(co([[sec, 'CEO', '2026-12-01']]), feed, D), null, feed);
  assert.strictEqual(ceoNow(co([['Rory Patrick Byrne', 'CEO', '2026-12-22']]), 'Mr. Carl Patrick McCann BBS, FCA, MA', D).name, 'Rory Patrick Byrne', 'one first name in common is not one person');
  // left, long ago, not yet, or two people at once: not ours to say
  assert.strictEqual(ceoNow(co([['A Gone', 'CEO', '2026-06-01', { end: '2026-06-30' }]]), 'Mr. B Other', D), null); assert.strictEqual(ceoNow(co([['A Stale', 'CEO', '2025-10-01']]), 'Mr. B Other', D), null);
  assert.strictEqual(ceoNow(co([['Kevin D. Baney', 'CEO', '2027-03-01', { start: '2027-03-01' }]]), 'Mr. B Other', D), null); assert.strictEqual(ceoNow(co([['Clay Magouyrk', 'CEO', '2026-09-21'], ['Mike Sicilia', 'CEO', '2026-09-22']]), 'Mr. Lawrence J. Ellison', D), null);
  assert.strictEqual(ceoNow(co([['Mr. Sugarman', 'CEO', '2026-12-24'], ['Jay Sugarman', 'CEO', '2026-12-23']]), 'Mr. B Other', D).name, 'Jay Sugarman', 'one person written twice'); assert.strictEqual(ceoNow(null, 'x', D), null);
  assert.deepStrictEqual(['joshua ian weinstein', 'H Palmer Jr Proctor', 'Joshua W DAmaro', 'Raymond John III Adams', 'Dustin DiLullo'].map(prettyName), ['Joshua Ian Weinstein', 'H. Palmer Proctor Jr.', "Joshua W. D'Amaro", 'Raymond John Adams III', 'Dustin DiLullo']);
});

// ------------------------------------------------------------------------------------------------ z351 ---
test('Z351 the DCF pays the lenders once: a steady company is worth the same whether its lenders or its owners are asked', () => {
  const D = { terminalGrowth: .025 }, f = load(['costOfEquity', 'wacc', 'dcfCashFlow', 'dcfValue', 'fallbackDcf', 'capmJustified'], { globals: { DEFAULTS: D } });
  // $100 a year to the owners for ever at a 10 % cost of equity = $1,000 of shares; $500 of debt at 6 % pays $30 of interest.
  // Lenders and owners together: (100 + 30) / WACC of 8.67 % = $1,500 = 1,000 + 500
  const i = { fcf: 100, interestPaid: 30, taxRate: 0, totalDebt: 500, cash: 0, marketCap: 1000, sharesOutstanding: 10, riskFreeRate: 4, beta: 1, matureERP: 6, foreignRevenuePct: 0, domesticCRP: 0, foreignCRP: 0,
    preTaxCostOfDebt: 6, growthRate: 0, terminalGrowth: 0, growthYears: 10, expectedInflation: 2, granularity: 'annual', revenue: 1000, operatingMargin: 13 };
  near(f.dcfValue(i).perShare, 100, 1e-6); near(f.capmJustified(i).perShare, 100, 1e-6, 'the owners asked directly');
  near(f.dcfValue({ ...i, interestPaid: 0 }).perShare, 65.38, 0.01, 'before z351: the interest was taken off twice');
  near(f.dcfValue({ ...i, granularity: 'quarterly' }).perShare, (32.5 / (Math.pow(1 + 130 / 1500, 1 / 4) - 1) - 500) / 10, 1e-6, 'paid every quarter, it comes sooner');
  // with tax: interest saves it, at the rate the WACC uses - $500 at 6 %, 25 % tax: 22.50 of the 30 comes back
  near(f.dcfCashFlow({ ...i, taxRate: 25 }), 122.5, 1e-12); near(f.dcfValue({ ...i, taxRate: 25 }).perShare, 100, 1e-6);
  assert.strictEqual(f.dcfCashFlow({ ...i, totalDebt: 0 }), 100, 'no debt: nothing to take off, nothing added'); assert.strictEqual(f.dcfCashFlow({ fcf: -40 }), -40);
});

test('Z351 the interest is the statements\' own: the same twelve months, else the fiscal year, none for an IFRS filer or a misreading', () => {
  const D = require(path.join(ROOT, 'dcfcash.js')), q = (d, x) => ({ date: d, interestExpense: x }), c = { kind: 'ttm', end: '2026-09-30' };
  const doc = { taxonomy: 'us-gaap', incomeQuarterly: [q('2026-06-30', 11), q('2026-09-30', 12), q('2025-12-31', 9), q('2026-03-31', 10), q('2025-09-30', 8)], income: [q('2025-12-31', 38)] };
  const L = D.interestOf(doc, c); assert.deepStrictEqual(L.map(x => x.v), [42, 38]); assert.strictEqual(L[0].basis, 'the same twelve months'); assert.strictEqual(L[1].basis, 'the fiscal year to Dec 31, 2025');
  assert.deepStrictEqual(D.interestOf({ ...doc, incomeQuarterly: doc.incomeQuarterly.slice(0, 3) }, c).map(x => x.v), [38], 'three quarters are not a year');
  assert.deepStrictEqual(D.interestOf({ ...doc, taxonomy: 'ifrs-full' }, c), []); assert.deepStrictEqual(D.interestOf(null, c), []);
  assert.deepStrictEqual(D.interestOf({ income: [q('2024-06-30', 38)] }, c), [], 'two years old'); assert.deepStrictEqual(D.interestOf({ income: [q('2025-12-31', -5)] }, c), [], 'net interest income is not a cost');
  const p = { ok: true, interest: [{ v: 347.6, basis: 'a' }, { v: 47.2, basis: 'b' }] };                // GVA: one quarter misread
  assert.strictEqual(D.interestFor(p, 1300).v, 47.2); assert.strictEqual(D.interestFor(p, 100), null); assert.strictEqual(D.interestFor(p, 0), null); assert.strictEqual(D.interestFor({ ...p, user: true }, 1300), null, 'your own cash flow runs as typed');
});

test('Z351 borrowing cost by rating, revenue abroad as filed, the sector\'s real multiples - and each stand-in says it is one', () => {
  const oas = { AAA: 46, AA: 68, A: 79, BBB: 121, BB: 205, B: 393, CCC: 1339 }, by = { T: 'BBB', AMC: 'BB-', WOW: 'CCC-', NEW: 'NR', BK: 'D' };
  const g = { window: { CreditDesk: { ratingOf: t => (by[t] ? { r: by[t] } : null), _S: { rat: { oas, date: '2026-12-29', market: { ig: { date: '2026-12-28' } } } } } }, riskFree10Y: () => ({ pct: 5.06, date: '2026-12-29' }),
    _valx: { us: { AAPL: [35, '10-K', '2026-09-26'], SHEL: [20, '20-F', '2025-12-31'] } }, valuationMedians: () => ({ Technology: { pe: 27.4, evEbitda: 17.1 }, _all: { pe: 18.5, evEbitda: 12.6 } }) }, st = { inputs: {} };
  const f = load(['borrowingCost', 'revenueAbroad', 'inputsOnFile', 'inputNote'], { globals: { ...g, state: st, riskFreeNote: () => 'rf', fmt$: v => '$' + v } });
  near(f.borrowingCost('T').pct, 6.27, 1e-9); near(f.borrowingCost('AMC').pct, 7.11, 1e-9); near(f.borrowingCost('WOW').pct, 18.45, 1e-9); near(f.borrowingCost('BK').pct, 18.45, 1e-9); assert.strictEqual(f.borrowingCost('NEW'), null); assert.strictEqual(f.borrowingCost('ZZZ'), null);
  assert.deepStrictEqual({ ...f.revenueAbroad({ ticker: 'AAPL', country: 'United States' }) }, { pct: 65, form: '10-K', period: '2026-09-26' }); assert.strictEqual(f.revenueAbroad({ ticker: 'SHEL', country: 'United Kingdom' }), null, 'its home is not the US: the share is not its foreign share');
  let x = f.inputsOnFile({ ticker: 'T', sector: 'Technology', country: 'United States' }); assert.deepStrictEqual([x.foreignRevenuePct.v, x.preTaxCostOfDebt.v, x.sectorPE.v, x.sectorEvEbitda.v], [30, 6.27, 27.4, 17.1]); assert.ok(/stand-in/.test(x.foreignRevenuePct.text) && /BBB rating/.test(x.preTaxCostOfDebt.text) && /Technology/.test(x.sectorPE.text));
  x = f.inputsOnFile({ ticker: 'ZZZ', sector: 'Shipping' }); assert.deepStrictEqual([x.preTaxCostOfDebt.v, x.sectorPE.v], [6, 18.5]); assert.ok(/stand-in/.test(x.preTaxCostOfDebt.text) && /every company/.test(x.sectorPE.text));
  st.stock = { _from: { sectorPE: { v: 27.4, show: '27.4x', text: 'median' } } }; st.inputs.sectorPE = 27.4; assert.strictEqual(f.inputNote('sectorPE'), 'median'); st.inputs.sectorPE = 12; assert.strictEqual(f.inputNote('sectorPE'), 'kept as typed or saved - on file: 27.4x (median)'); assert.strictEqual(f.inputNote('beta'), '');
  assert.ok(!/stock\.pe \* 0\.9|evToEbitda \* 0\.9/.test(src('app.js')));
});

// ------------------------------------------------------------------------------------------------ z357 ---
test('Z357 counting on Today\'s Trends (STATUS 1r-103 stage 1, item 26) - "how many since 1920?" counted in the browser from saved closes, the page\'s rules, no model', () => {
  const vm = require('vm');
  const sb = { window: {}, console };
  vm.createContext(sb);
  vm.runInContext(src('trendsask.js'), sb);
  const T = sb.window.TrendsAsk;
  assert.ok(T && /^z35[7-9]$|^z3[6-9]\d$/.test(T.build));
  // the page's run rules (pipeline/trends.py runs / run_context): a flat close ends a run, the run in progress is left out
  const mk = (start, closes) => { const d0 = Date.UTC(+start.slice(0, 4), +start.slice(5, 7) - 1, +start.slice(8, 10));
    return closes.map((c, i) => ({ date: new Date(d0 + i * 864e5).toISOString().slice(0, 10), close: c })); };
  assert.deepStrictEqual(JSON.parse(JSON.stringify(T._runs([1, 2, 3, 3, 4, 5, 4, 3, 2, 1]))), [[1, 1, 2], [1, 4, 5], [-1, 6, 9]]);
  const s = T._series(mk('2000-01-01', [10, 11, 12, 13, 12, 13, 14, 15, 15, 16, 17, 18, 17, 18, 19]));
  const c3 = T._runContext(s, 'up', 3);
  assert.strictEqual(c3.atLeast, 3, 'up runs: 1-3, 5-7, 9-11 (the flat close on day 8 ends 5-7), 13-14 in progress');
  assert.strictEqual(T._runContext(s, 'up', 2).atLeast, 3, 'the run in progress (13-14) is left out');
  assert.strictEqual(c3.record.from, s.dates[9], 'the longest, the latest of equals');
  // the question: simple rules, no model
  const p = T._parse('How many 7-day losing runs has the S&P had since 1920?');
  assert.ok(p.year === 1920 && p.n === 7 && p.dir === 'down' && p.kind === 'count');
  const m = T._parse('days down 5% or more since 1990');
  assert.ok(m.kind === 'moves' && m.pct === 5 && m.dir === 'down' && m.year === 1990);
  assert.ok(T._parse('Will Monday be green?').kind === 'next' && T._parse('the longest').kind === 'longest' && !T._parse('banana').read);
  // the long S&P file joined to the newer closes: an old long file can't drop recent runs (1r-103 test 5)
  const all = mk('1928-01-20', [5, 6, 7, 8, 7, 8, 9, 10, 9, 10, 11, 12, 13, 12]);
  const rows = all.map(r => [r.date, null, null, null, r.close, null, false]);
  const fresh = T._join(T._series(rows.slice(0, 9)), T._series(all.slice(6)));
  assert.strictEqual(T._runContext(fresh, 'up', 3).atLeast, T._runContext(T._series(all), 'up', 3).atLeast);
  assert.strictEqual(T._runContext(T._series(rows.slice(0, 9)), 'up', 3).atLeast, 2, 'the old file alone misses the newest run');
  // the answer: asked before the record, that comes first; the page's own number beside it; S&P 90 before 1957
  const fact = { sym: '^GSPC', name: 'S&P 500', dir: 'up', n: 3, since: '1928-01-25' };
  const a = T._answer(fact, T._parse('how many since 1920?'), T._series(all));
  const t = a.text.replace(/<[^>]+>/g, '').replace(/&amp;/g, '&');
  assert.ok(t.startsWith('Daily S&P closes start Jan 20, 1928, so this counts from there. S&P 500: 3 runs of 3 or more higher closes since Jan 20, 1928.'), t);
  assert.ok(t.includes('The page counts from Jan 25, 1928: 1 since then.') && t.includes('Before Mar 4, 1957 the index is the S&P 90.'), t);
  // a market with no long file stays on the page's record and says so
  const nya = T._answer({ sym: '^NYA', name: 'NYSE Composite', dir: 'up', n: 3, since: '2006-09-29' }, T._parse('since 1920'), T._series(mk('2006-06-19', Array.from({ length: 200 }, (_, i) => 100 + Math.sin(i / 3) * 5))));
  assert.ok(nya.text.startsWith('The saved daily record for NYSE Composite starts Sep 29, 2006, so this counts from there.'), nya.text);
  // what came next: base rates, never a forecast; every number in a count answer is the counter's
  const nx = T._answer(fact, T._parse('will tomorrow be green?'), T._series(all)).text;
  assert.ok(nx.startsWith('No forecast - this is what followed before.'), nx);
  const big = T._answer(fact, T._parse('days down 5% or more since 1920'), T._series(all)).text.replace(/<[^>]+>/g, '');
  assert.ok(big.includes('S&amp;P 500: 3 sessions that fell 5% or more, close to close, since Jan 20, 1928.') && big.includes('The last: Feb 2, 1928 (-7.69%). The biggest: Jan 24, 1928 (-12.50%).'), big);
  // the page: Ask on a Notable run and on the headline; the facts come from the market's streak card
  const doc = { indices: { '^GSPC': { name: 'S&P 500', streak: { dir: 'up', n: 2, from: '2026-12-23', through: '2026-12-24', context: { n: 2, since: '2006-09-29' } },
                                      next: { after: '2026-12-24', green: { dir: 'up', n: 3 }, red: { dir: 'down', n: 1 } } } },
                sectors: { XLE: { name: 'Energy', streak: { dir: 'up', n: 9, context: { n: 9, since: '2006-09-29' } } } } };
  assert.strictEqual(T.fact(doc, '^GSPC:headline').n, 3, 'the headline\'s "a green close makes it 3"');
  assert.ok(T.fact(doc, 'XLE:streak').n === 9 && !T.fact(doc, 'XLE:dd') && T.askable({ kind: 'streak', sym: 'XLE' }) && !T.askable({ kind: 'trend', sym: 'XLE' }));
  T._A.open = 'XLE:streak';
  const h = T.panel(doc, 'XLE:streak');
  assert.ok(h.includes('no AI, no key, nothing sent') && h.includes('data-tt-askq="all"') && h.includes('data-tt-askform="XLE:streak"') && h.includes('runs of 9 or more higher closes'));
  const tr = src('trends.js');
  assert.ok(tr.includes('TrendsAsk.askable(n)') && tr.includes('askBtn(doc, `${SPX}:headline`)') && tr.includes('TrendsAsk.onClick(e, S.doc)') && tr.includes("TrendsAsk.onSubmit(e, S.doc)"));
  assert.ok(src('trendsask.js').includes("history_long/GSPC.json") && !/anthropic|openai|api[_-]?key/i.test(src('trendsask.js')), 'saved closes only, no model or key');
  assert.ok(/trends\.js\?v=20260615z357[\s\S]{0,80}trendsask\.js\?v=20260615z35[7-9]/.test(src('index.html')), 'loaded right after trends.js');
});

// ------------------------------------------------------------------------------------------------ z358 ---
test('Z358 a filed figure in another currency, years old or unproven is shown and used for nothing (Alibaba, Toyota, Oracle)', () => {
  const document = { addEventListener() {}, getElementById: () => null, createElement: () => ({ style: {} }) }, window = {};
  new Function('window', 'document', src('asfiled.js'))(window, document);
  const A = window.AsFiled, words_ = h => h.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ');
  // Alibaba as the file has it today (no 'fx' flag yet): the book's row says CNY, so the filing's $0.80 per ordinary share stays out
  A._S.doc = { tickers: {
    BABA: { end: '2026-03-31', bd: '2026-03-31', t: { eps: 0.8, rev: 137.3e9, fcf: 8e9 }, b: { eq: 153.8e9, cashT: 19.07e9 }, use: { eps: 'sec', rev: 'sec', eq: 'sec', cash: 'sec' }, y: { eps: [null, null, 'only'] } },
    TM: { end: '2013-03-31', bd: '2013-03-31', q: ['stale'], t: { eps: 3.23, fcf: 5e9, oi: 14e9, rev: 234e9, int: 2e8 }, b: { eq: 129.2e9 }, use: { eps: null, rev: null, eq: null }, y: { eps: [null, null, 'stale'] } },
    ORCL: { end: '2026-11-30', bd: '2026-11-30', t: { eps: 6.4, rev: 77.8e9 }, b: { eq: 76.3e9, cashT: 34.74e9, debt: 0 }, use: { eps: 'sec', rev: 'sec', eq: 'sec', cash: 'sec', debt: null },
            y: { eps: [6.4, 0, 'agree'], debt: [187.854e9, -0.7179, 'unproven'] } },
    QLYS: { end: '2026-09-30', t: { eps: 6.01 }, b: {}, use: { eps: 'sec' }, y: { eps: [6.39, -0.06, 'near'] } } } };
  const baba = { ticker: 'BABA', currency: 'USD', price: 81.68, eps: 6.73, pe: 12.14, sheetRow: { financialcurrency: 'CNY' } };
  A.patchStock(baba);
  assert.ok(baba.eps === 6.73 && baba.pe === 12.14 && !baba._epsSrc, 'the P/E stays 12.1, not 102');
  let t = words_(A.blockHtml(baba));
  assert.ok(/reports in another currency/.test(t) && /per ordinary share/.test(t) && !/P\/E/.test(t) && !/FCF yield/.test(t), t.slice(0, 900));
  const tm = { ticker: 'TM', currency: 'USD', price: 219.86, eps: 21.93, pe: 10.03 };
  A.patchStock(tm);
  t = words_(A.blockHtml(tm));
  assert.ok(tm.eps === 21.93 && /ended Mar 31, 2013, over 15 months ago/.test(t) && !/At today's price/.test(t), t.slice(0, 900));      // no yield, no cover on 2013
  // Oracle: the debt that misses its long-term line is named, Yahoo's is used, no EV
  t = words_(A.blockHtml({ ticker: 'ORCL', currency: 'USD', price: 126, marketCap: 362e9 }));
  assert.ok(/Not used - the filing's debt \(\$0\) may miss a line/.test(t) && /Yahoo's \(\$187\.85B\)/.test(t) && !/EV \/ sales/.test(t) && /P\/E 19\.7/.test(t), t.slice(0, 1400));
  // the note said "No source had an EPS" about nearly every company since z240
  const q = { ticker: 'QLYS', currency: 'USD', price: 240, eps: 6.39 };
  A.patchStock(q);
  t = words_(A.blockHtml(q));
  assert.ok(q.eps === 6.01 && /The valuation uses the filing's EPS \(\$6\.01\); Yahoo has \$6\.39\./.test(t) && !/No (other )?source/.test(t), t.slice(-600));
  // the health score: only figures of the record's own twelve months
  const { healthInputs } = load(['healthInputs'], { pre: HEALTH_PRE, globals: { window: { AsFiled: A } } });
  assert.strictEqual(healthInputs({ ticker: 'TM', currency: 'USD', freeCashFlow: -28e9 }).freeCashFlow, -28e9);
  assert.strictEqual(healthInputs({ ticker: 'BABA', currency: 'USD', freeCashFlow: 1, eps: 6.73, sheetRow: { financialcurrency: 'CNY' } }).eps, 6.73);
  A._S.doc.tickers.ALNY = { end: '2026-09-30', te: { fcf: '2025-12-31' }, t: { fcf: 5e8 }, use: {} };
  assert.strictEqual(healthInputs({ ticker: 'ALNY', currency: 'USD', freeCashFlow: 9e8 }).freeCashFlow, 9e8);
  // the DCF's own margin: not Toyota's of 2013
  const w2 = {}; new Function('window', src('dcfcash.js'))(w2);
  const old = { end: '2013-03-31', t: { oi: 14e9, rev: 234e9 } }, doc = { ttm: { operatingIncome: 4.5e12, revenue: 50e12 } };
  near(w2.DcfCash.ownMargin(old, doc, Math.round(Date.UTC(2026, 11, 30) / 864e5)), 0.09, 1e-12, 'the statements in yen');
  near(w2.DcfCash.ownMargin({ end: '2026-09-30', t: { oi: 126e9, rev: 410e9 } }, doc, Math.round(Date.UTC(2026, 11, 30) / 864e5)), 126 / 410, 1e-12, 'a current one');
});

test('Z358 the Business Web says what a customer\'s share is a share of, and how it was filed (z354\'s fields)', () => {
  const vm = require('vm');
  const sb = { console, document: { addEventListener() {}, getElementById: () => null, querySelector: () => null, querySelectorAll: () => [] },
    fetch: async () => ({ ok: false, json: async () => null }), Date, JSON, Math, String, Number, Array, Object, Promise, isFinite, Set, Map,
    setTimeout: () => 0, clearTimeout() {}, setInterval: () => 0, clearInterval() {}, addEventListener() {} };
  sb.window = sb; vm.createContext(sb); vm.runInContext(src('businessweb.js'), sb);
  const n = { k10: { filed: '2026-11-20' }, customers: [
      { name: 'Sysco', t: 'SYY', together: 40.8, with: ['US Foods'], base: 'Foodservice segment', of: 'net sales', kind: 'revenue' },
      { name: 'Walmart', t: 'WMT', pct: 25, hi: 28, of: 'net sales', kind: 'revenue' }, { name: 'Dell', t: 'DELL', pct: 12, yr: 2024, of: 'revenue', kind: 'revenue' },
      { name: 'McKesson', t: 'MCK', together: 51, atLeast: true, min: 10, of: 'revenue', kind: 'revenue' }, { name: 'Apple', t: 'AAPL', atLeast: true, min: 25, of: 'revenue', kind: 'revenue' }],
    customerGroups: [{ who: 'two customers', each: [20, 10.5], of: 'revenue', kind: 'revenue' }, { who: 'three distributors', atLeast: true, min: 10, of: 'accounts receivable', kind: 'receivables' }] };
  const h = sb.window.BusinessWeb.customersHtml('POST', n, null).replace(/<[^>]+>/g, '|');
  for (const want of ['40.8% together', 'of net sales, Foodservice segment only', '25–28%', '12% (2024)', '51% together, each over 10%', 'over 25%', '20% · 10.5%', 'over 10%', 'of receivables']) assert.ok(h.includes(want), want + ' in ' + h.slice(0, 1800));
  assert.ok(sb.window.BusinessWeb.customersHtml('SYY', { customerOf: [{ t: 'POST', together: 40.8, base: 'Foodservice segment', of: 'net sales', filed: '2026-11-20' }] }, null)
    .includes('(40.8% together of its net sales, Foodservice segment only, 10-K 2026)'));
});

test('Z358 earnings: EPS says its currency, members not read yet are said, no estimate is no beat', async () => {
  const vm = require('vm');
  const total = { members: 400, reported: 286, unread: 112, pctReported: 286 / 288, pctBeat: 0.7, pctMiss: 0.2, surprise: 0.05, returnSinceQEnd: 0.01 };
  const season = { asOf: '2026-12-30T12:28:00Z', quarter: { label: '3Q26', end: '2026-09-30', from: '2026-10-01', to: '2026-12-31' }, indices: { QQQ: { name: 'Nasdaq-100', total, groups: {}, sectors: {}, blendedEps: 415.76,
    epsTop: [['MU', 0.2], ['MSTR', 0.12]], results: [{ ticker: 'PDD', sector: 'Consumer Discretionary', date: '2026-11-20', est: 20.5, act: 21.04, revEst: 1.1e11, revAct: 1.12e11, ccy: 'CNY' }],
    upcoming: [{ ticker: 'BMA', date: '2027-02-20', est: 1200, ccy: 'ARS' }] } } };
  const docs = { 'season.json': season, 'history.json': { series: {} }, 'universe.json': { indices: {} },
    'calendar.json': { asOf: '2026-12-30T12:28:00Z', tickers: { PDD: { c: 'CNY', q: { d: '2026-11-20', e: 20.5, a: 21.04, re: 1.1e11, r: 1.12e11 } }, NOE: { q: { d: '2026-11-21', a: 0.4 } } } },
    'tickers/PDD.json': { ccy: 'CNY', updatedAt: '2026-12-30T12:00:00Z', next: { date: '2027-03-20', epsEstimate: 22.1 }, history: [{ date: '2026-08-20', epsActual: 5 }, { date: '2026-11-20', epsActual: 21.04, epsEstimate: 20.5 }] } };
  const host = () => ({ innerHTML: '', isConnected: true, dataset: {}, querySelectorAll: () => [] }), sec = host();
  const sb = { console, Math, Number, String, Array, Object, Set, JSON, isFinite, Date, Promise, encodeURIComponent, GH_RAW: 'x',
    document: { getElementById: id => (id === 'price-chart-section' ? { insertAdjacentElement() {} } : id === 'ern-ticker-section' ? sec : null), createElement: () => sec },
    fetch: async u => { const k = Object.keys(docs).find(x => u.split('?')[0].endsWith(x)); return k ? { ok: true, json: async () => docs[k] } : { ok: false, status: 404 }; } };
  sb.window = sb; sb.globalThis = sb;
  vm.createContext(sb); vm.runInContext(src('earnings.js'), sb);
  const E = sb.EarningsTab, h = host(), txt = x => x.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ');
  E._S.ix = 'QQQ'; await E.render(h);
  let t = txt(h.innerHTML);
  assert.ok(t.includes('286 of the 288 members read so far reported (99%); 112 of 400 not read yet'), t.slice(0, 700));
  assert.ok(t.includes('carried by MU 20%, MSTR 12%') && t.includes('CNY 20.50') && t.includes('CNY 21.04') && t.includes('CNY 112.00B') && t.includes('ARS 1200.00') && !t.includes('$21.04'), t);
  E._S.ix = 'ALL'; await E.render(h); t = txt(h.innerHTML);
  assert.ok(t.includes('CNY 21.04') && t.includes('CNY 112.00B') && /NOE — — \$0\.40 — /.test(t), t.slice(600));            // no estimate: no verdict
  await E.renderTicker('PDD'); t = txt(sec.innerHTML);
  assert.ok(t.includes('EPS estimate CNY 22.10') && t.includes('EPS in CNY, the currency the company reports in') && (t.match(/BEAT/g) || []).length === 1, t);
  const c = await calendar('2026-12-30T17:00:00Z', { 'data/earnings/calendar.json': { asOf: '2026-12-30T12:28:00Z', tickers: { JPM: { c: 'CNY', next: { date: '2027-01-14', time: 'BMO', est: 5.1, rev: 45e9, st: 'c' }, last: '2026-10-14' } } } });
  c.S.ym = '2027-01';
  assert.ok(/EPS est\. CNY 5\.10/.test(c.C.view()) && /revenue est\. CNY 45\.0B/.test(c.C.view()));
});

test('Z358 a switch of ticker takes the last one\'s chart and market-cap note away (NESN.SW kept 2222.SR\'s, live 12-30)', async () => {
  const els = {}, el = id => (els[id] = els[id] || { id, style: { cssText: '' }, innerHTML: '', notes: [], querySelector: () => el('wrap'), appendChild(x) { this.notes.push(x); }, clientWidth: 100, clientHeight: 50,
    getContext: () => ({ scale() {}, clearRect() {} }), querySelectorAll() { const me = this; return me.notes.map(n => ({ remove() { me.notes = me.notes.filter(z => z !== n); } })); } });
  const document = { getElementById: id => (id === 'price-vchart' && !els[id] ? null : el(id)), createElement: () => ({ style: {}, className: '' }) };
  let hist = { '2222.SR': [{ date: '2026-12-28', price: 23 }, { date: '2026-12-29', price: 24 }], 'NESN.SW': null }, gate = {}, drawn = [];
  const state = { priceChart: {}, stock: { ticker: 'NESN.SW' } };
  const F = load(['loadPriceChart', 'renderMarketCapCheck'], { globals: { document, state, fmt$: v => String(v),
    getPriceHistory: async t => { if (gate[t]) await gate[t]; return hist[t]; }, normalizeHistorySeries: h => h,
    renderPriceChart: () => { drawn.push(state.priceChart.ticker); el('price-vchart').style.display = ''; },
    checkMarketCapDiscrepancy: async s => (s.ticker === 'NESN.SW' ? null : { status: 'confirmed', sources: [{ name: 'a', value: 1 }, { name: 'b', value: 1 }] }) } });
  el('price-vchart');
  await F.loadPriceChart('2222.SR');
  assert.ok(state.priceChart.ticker === '2222.SR' && els['price-vchart'].style.display === '');
  await F.loadPriceChart('NESN.SW');
  assert.ok(els['price-vchart'].style.display === 'none' && state.priceChart.history === null && /No price history available for NESN\.SW/.test(el('price-chart-stats').innerHTML));
  // the slower of two switches lands last: not drawn
  let open; gate['2222.SR'] = new Promise(r => { open = r; }); hist.AAPL = hist['2222.SR'];
  const slow = F.loadPriceChart('2222.SR'); await F.loadPriceChart('AAPL'); open(); await slow;
  assert.deepStrictEqual(drawn, ['2222.SR', 'AAPL']); assert.strictEqual(state.priceChart.ticker, 'AAPL');
  const om = src('app.js'); assert.ok(om.slice(om.indexOf('function openManualMode('), om.indexOf('function suggestTicker(')).includes('loadPriceChart(ticker)'), 'a ticker with no data asks for its own chart too');
  // the market-cap note
  el('s-mcap').parentElement = el('mcap-cell'); el('mcap-cell').notes = [{ old: true }];
  await F.renderMarketCapCheck({ ticker: 'NESN.SW' });
  assert.strictEqual(el('mcap-cell').notes.length, 0, 'nothing to compare: the old note is gone');
  await F.renderMarketCapCheck({ ticker: '2222.SR' });                                  // the page moved on to NESN.SW meanwhile
  assert.strictEqual(el('mcap-cell').notes.length, 0);
  state.stock = { ticker: '2222.SR' };
  await F.renderMarketCapCheck(state.stock);
  assert.ok(el('mcap-cell').notes.length === 1 && /Confirmed across 2 sources/.test(el('mcap-cell').notes[0].innerHTML));
});

test('Z358 counting on Today\'s Trends reads ordinary wordings and counts as the pipeline does (one fixture, both sides)', () => {
  const vm = require('vm'), sb = { window: {}, console };
  vm.createContext(sb); vm.runInContext(src('trendsask.js'), sb);
  const T = sb.window.TrendsAsk, p = q => { const x = T._parse(q, '2026-12-30'); return [x.kind, x.n, x.dir, x.year].join(' '); };
  assert.strictEqual(p('7 lower days in a row'), 'count 7 down ');                         // the box's own example lost its 7
  assert.strictEqual(p('3 down days since 2008'), 'count 3 down 2008');
  assert.strictEqual(p('how many times has it fallen seven days straight in the last 20 years'), 'count 7 down 2006');
  assert.strictEqual(p('how many of 9+ since the 1980s'), 'count 9  1980');
  assert.strictEqual(p('how often after 9 green days'), 'next 9 up ');
  assert.strictEqual(p('Will Monday be green?'), 'next   ');                               // green is the question, not the run
  assert.strictEqual(p('the biggest drop since 1987'), 'biggest  down 1987');
  assert.strictEqual(p('the biggest run of up days'), 'longest  up ');
  assert.ok(T._parse('how many weeks in a row').other && !T._parse('in the last 20 years').other);
  // trends.py's own counts on 420 closes (TRAPP2-ANALYTICS tests/fixtures/trends_counting.json, checked there by test_trends.py)
  const d = JSON.parse(src('tests/fixtures/trends_counting.json')), s = { dates: d.dates, closes: d.closes }, plain = x => JSON.parse(JSON.stringify(x));
  assert.deepStrictEqual(plain(T._runs(d.closes)), d.runs);
  for (const [k, want] of Object.entries(d.expect)) {
    const dir = k.startsWith('up') ? 'up' : 'down', n = +k.replace(/\D/g, ''), f = T._forward(s, dir, n, [1, 5, 20]);
    assert.deepStrictEqual(plain(T._runContext(s, dir, n)), want.context, k);
    assert.strictEqual(f.events, want.events, k);
    for (const [h, w] of Object.entries(want.h)) { assert.strictEqual(f.h[h].count, w.count, k + h); if (w.up != null) near(f.h[h].up, w.up, 0.00051, k + h); near(f.h[h].baseUp, w.baseUp, 0.00051, k + h); }
  }
  const x = T._answer({ sym: 'X', name: 'X', dir: 'down', n: 2, since: d.dates[0] }, T._parse('the biggest drop'), s).text.replace(/<[^>]+>/g, '');
  const worst = Math.min(...d.closes.slice(1).map((c, i) => c / d.closes[i] - 1));
  assert.ok(x.includes(`the biggest one-day fall`) && x.includes(`${(worst * 100).toFixed(2)}%`), x);
});

// ------------------------------------------------------------------------------------------------ z359 ---
test('Z359 SR-224 a US stock you open stays a dollar stock: Polygon writes \'usd\', and that is USD (AAPL and MSFT, live 12-30)', async () => {
  const { isoCcy } = load(['isoCcy']);
  assert.deepStrictEqual(['usd', 'eur', ' cad ', 'USD', 'HKD'].map(isoCcy), ['USD', 'EUR', 'CAD', 'USD', 'HKD']);
  assert.deepStrictEqual(['GBp', 'GBX', 'ZAc', 'ILA', 'ILa', 'USd', 'USX'].map(isoCcy), ['GBp', 'GBX', 'ZAc', 'ILA', 'ILa', 'USd', 'USX'], 'pence, cents and agorot are units of their own');
  assert.ok(isoCcy(null) === null && isoCcy('') === null && isoCcy(undefined) === null);
  // Polygon's own answer, as the app reads it
  const { fetchPolygonOverview } = load(['isoCcy', 'fetchPolygonOverview'], { pre: "const getPolygonKey = () => 'k'; const _sicTitle = x => x;",
    globals: { fetch: async () => ({ ok: true, json: async () => ({ status: 'OK', results: { ticker: 'AAPL', name: 'Apple Inc.', currency_name: 'usd', locale: 'us' } }) }), console } });
  assert.strictEqual((await fetchPolygonOverview('AAPL')).currency, 'USD');
  assert.ok(src('app.js').includes("currency: isoCcy(pick(polygon?.currency, fcs?.currency, ov.Currency)) || 'USD'"), 'and once more where the sources meet');
  // what 'usd' did to the book's row: no rate for it, so the holding was marked at cost and its live quotes were skipped
  const esc = /const EXCHANGE_SUFFIX_CURRENCY = \{[\s\S]*?\n\};/.exec(src('app.js'))[0];
  const kit = load(['_isCnIndexCode', 'rowUnitKind', '_tickerLocalCurrency', '_restoreLocalRow', 'normalizeRowToUSD', 'ensureRowNormalized', '_portUsdMark'], { pre: esc + '\nconst _fxRateToUSD = c => (c === "USD" ? 1 : null);' });
  const mark = c => kit._portUsdMark({ ticker: 'AAPL', price: 343.4, marketCap: 4.99e12, currency: c });
  assert.strictEqual(mark('usd').source, 'cost', 'the fault');
  const ok = mark(isoCcy('usd'));
  assert.ok(ok.source === 'market' && ok.price === 343.4 && ok.localCurrency === 'USD', JSON.stringify(ok));
});

// ------------------------------------------------------------------------------------------------ z363 ---
test('Z363 BRK.B in the Valuation box opens BRK-B; a foreign listing keeps its suffix (SR-232)', () => {
  const { valuationSymbol } = load(['valuationSymbol']);
  assert.deepStrictEqual(['brk.b', ' BRK.B ', 'BF.B', 'MOG.A', 'BRK.A', 'LEN.B', 'HEI.A'].map(valuationSymbol), ['BRK-B', 'BRK-B', 'BF-B', 'MOG-A', 'BRK-A', 'LEN-B', 'HEI-A']);
  assert.deepStrictEqual(['BRK-B', 'AAPL', '2222.SR', 'NESN.SW', '7203.T', 'SHOP.TO', 'ABC.V', 'VOD.L', 'BMW.DE', 'ES=F', 'EURUSD=X', 'BTC-USD', '^GSPC', '000001.SS', ''].map(valuationSymbol),
    ['BRK-B', 'AAPL', '2222.SR', 'NESN.SW', '7203.T', 'SHOP.TO', 'ABC.V', 'VOD.L', 'BMW.DE', 'ES=F', 'EURUSD=X', 'BTC-USD', '^GSPC', '000001.SS', '']);
  const a = src('app.js'), lv = extract('loadValuation');
  assert.ok(lv.includes("valuationSymbol(document.getElementById('ticker').value)") && !lv.includes("document.getElementById('ticker').value.toUpperCase().trim()"), 'the box goes through it');
  const b = (a.match(/var APP_JS_BUILD = '(20260615z\d+)';/) || [])[1];
  assert.ok(b >= '20260615z363' && src('index.html').includes(`app.js?v=${b}`) && src('index.html').includes(`var want = '${b}'`));
});

test('Z363 earnings: the surprise is measured on the estimate the row shows - WFC 10-13 no longer +0.8 % beside MISS (SR-233)', async () => {
  const vm = require('vm');
  const total = { members: 30, reported: 2, pctReported: 2 / 30, pctBeat: 0.5, pctMiss: 0.5, surprise: 0.01, returnSinceQEnd: 0 };
  const season = { asOf: '2026-12-30T12:28:00Z', quarter: { label: '3Q26', end: '2026-09-30', from: '2026-10-01', to: '2026-12-31' }, indices: { DIA: { name: 'Dow', total, groups: {}, sectors: {}, blendedEps: 1,
    results: [{ ticker: 'WFC', sector: 'Financials', date: '2026-10-13', est: 1.8724, act: 1.87, surprisePct: 0.8 }, { ticker: 'JPM', sector: 'Financials', date: '2026-10-14', est: 4.85, act: 5.07, surprisePct: 4.5 }], upcoming: [] } } };
  const wfc = { updatedAt: '2026-12-30T12:00:00Z', history: [
    { date: '2026-07-14', epsEstimate: 1.72, epsActual: 2.0, surprisePct: 16.38 },
    { date: '2026-10-13', epsEstimate: 1.8724, epsActual: 1.87, surprisePct: 0.8, source: 'finnhub' }] };
  const docs = { 'season.json': season, 'history.json': { series: {} }, 'universe.json': { indices: {} }, 'calendar.json': { asOf: '2026-12-30T12:28:00Z', tickers: {} }, 'tickers/WFC.json': wfc };
  const host = () => ({ innerHTML: '', isConnected: true, dataset: {}, querySelectorAll: () => [] }), sec = host();
  const sb = { console, Math, Number, String, Array, Object, Set, JSON, isFinite, Date, Promise, encodeURIComponent, GH_RAW: 'x',
    document: { getElementById: id => (id === 'price-chart-section' ? { insertAdjacentElement() {} } : id === 'ern-ticker-section' ? sec : null), createElement: () => sec },
    fetch: async u => { const k = Object.keys(docs).find(x => u.split('?')[0].endsWith(x)); return k ? { ok: true, json: async () => docs[k] } : { ok: false, status: 404 }; } };
  sb.window = sb; sb.globalThis = sb;
  vm.createContext(sb); vm.runInContext(src('earnings.js'), sb);
  const E = sb.EarningsTab, h = host(), txt = x => x.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ');
  E._S.ix = 'DIA'; await E.render(h);
  let t = txt(h.innerHTML);
  assert.ok(/WFC \$1\.8724 \$1\.87 -0\.1% .*MISS/.test(t) && !/0\.8%/.test(t), t.slice(t.indexOf('WFC'), t.indexOf('WFC') + 160));
  assert.ok(/JPM \$4\.85 \$5\.07 4\.5% .*BEAT/.test(t), 'a beat keeps its surprise');
  await E.renderTicker('WFC'); t = txt(sec.innerHTML);
  assert.ok(/\$1\.8724 \$1\.87 -0\.1% MISS/.test(t) && !/0\.8%/.test(t) && /16\.3% BEAT/.test(t), t);
  assert.ok(/2026-10-13: -0\.1%/.test(sec.innerHTML), 'the bar too');
  assert.ok(/earnings\.js\?v=20260615z(36[3-9]|4\d\d)/.test(src('index.html')));
});

test('Z359 the as-filed tooltips name a sum\'s method only when its two lines share one (\'Sep 26, 2026: .\')', () => {
  const document = { addEventListener() {}, getElementById: () => null, createElement: () => ({ style: {} }) }, window = {};
  new Function('window', 'document', src('asfiled.js'))(window, document);
  const A = window.AsFiled, tip = (h, label) => (h.match(new RegExp(`title="([^"]*)"[^>]*>\\s*<div[^>]*>${label}</div>`)) || [])[1] || '';
  const rec = how => ({ tickers: { X: { end: '2026-09-26', how, t: { eps: 8.98, ebitda: 171.486e9, fcf: 136.056e9 }, use: {} } } });
  const s = { ticker: 'X', currency: 'USD', price: 343.4 };
  A._S.doc = rec({ eps: 'FY', oi: 'FY', da: 'FY', ocf: 'FY', capex: 'FY' });
  let h = A.blockHtml(s);
  assert.ok(/Twelve months to Sep 26, 2026: the fiscal year\./.test(tip(h, 'EBITDA')) && /Twelve months to Sep 26, 2026: the fiscal year\./.test(tip(h, 'Free cash flow')), tip(h, 'EBITDA'));
  A._S.doc = rec({ eps: 'FY', oi: 'FY', da: '4Q', ocf: 'FY' });
  h = A.blockHtml(s);
  assert.ok(/Twelve months to Sep 26, 2026\.$/.test(tip(h, 'EBITDA')) && /Twelve months to Sep 26, 2026\.$/.test(tip(h, 'Free cash flow')) && !/: \./.test(h), tip(h, 'EBITDA'));
});

// ------------------------------------------------------------------------------------------------ z361 ---
// VAL's page drawn from made-up closes. market: the S&P 500's days; own: the part of AAA's days that has nothing to do with it
async function riskPage({ link = 0, flat = false, risk = null, bets = null, n = 252 } = {}) {
  const day0 = Date.UTC(2021, 0, 1), series = f => { let c = 100; return Array.from({ length: 1400 }, (_, i) => ({ d: new Date(day0 + i * 864e5).toISOString().slice(0, 10), c: (c *= i ? 1 + f(i) : 1) })); };
  const mk = i => .01 * [1, 1, -1, -1][i % 4], own = i => .01 * [1, -1, 1, -1][i % 4], H = { SPY: series(mk), AAA: series(i => (flat ? 0 : own(i) + link * mk(i))), BBB: series(own) };
  const w = riskTab({ isOwnerDevice: () => false, getStockbookRow: t => ({ AAA: { sector: 'Healthcare' }, BBB: { sector: 'Technology' } }[t] || { sector: 'Technology' }), classifyAsset: () => 'equity',
    loadBotState: () => ({ bets: bets || [{ status: 'open', ticker: 'AAA', direction: 'long', shares: 100, entryPrice: 100, sector: 'Healthcare' }] }), botBookValue: () => ({ cash: 60000, openMarketValue: 40000 }), _botPriceOf: () => 100,
    botRiskMetrics: () => null, _botDailySeries: () => [], _botClosesLoading: false, _botCloseCache: { AAA: 1 }, VChart: { fetchDaily: async t => H[t] || H.SPY } });
  if (risk) w.store['valuatio.bot.mirror.v1'] = JSON.stringify({ risk });
  w.T._books.S.n = n; w.T.render(w.el('risk-mount')); await new Promise(r => setTimeout(r, 80));
  return w.els['rk-book'].innerHTML;
}

test('Z361 SR-227 a book the market hardly moves says so - never "No reading" and never "0%" for a small share', async () => {
  const beta = h => { const m = /Beta to the S&amp;P 500<\/span><b[^>]*>(.*?)<\/b><small>(.*?)<\/small>/.exec(h); assert.ok(m, h.slice(0, 200)); return [m[1], m[2]]; };
  // AAA = its own moves + link x the market's: the market explains link^2 / (1 + link^2) of them
  assert.deepStrictEqual(beta(await riskPage({ link: .08 })), ['Almost no link', 'the market explains under 1% of its moves over the last year'], '0.6 %, VAL over a year');
  assert.deepStrictEqual(beta(await riskPage({ link: .08, n: 63 })), ['Almost no link', 'the market explains under 1% of its moves over the last 3 months']);
  assert.deepStrictEqual(beta(await riskPage({ link: .17 })), ['Almost no link', 'the market explains 3% of its moves over the last year'], 'still under the floor of 5 %');
  // over the floor the number shows as before: beta = its weight x link
  const [b, s] = beta(await riskPage({ link: .5 })); near(+b, .05, .0051); assert.strictEqual(s, 'market explains 20% of its moves');
  // nothing to read is worded on its own
  assert.strictEqual(beta(await riskPage({ flat: true }))[0], 'No reading');
  assert.ok(/const R2_FLOOR = 0\.05;/.test(src('risk.js')), 'the floor is where it was');
});

test('Z361 SR-228 a sector\'s two shares say what each is a share of: the money in positions, or the whole account', async () => {
  const limits = { sectorCap: .15, grossCap: 1.1, netBetaCap: { dialedIn: .8, notDialedIn: .45 }, optionBookCap: .06 }, base = { at: '2026-12-30T17:00:00Z', limits, gross: .4, netBeta: .2, optionRisk: .01, dialedIn: false, drawdown: {} };
  const bets = [{ status: 'open', ticker: 'AAA', direction: 'long', shares: 220, entryPrice: 100, sector: 'Healthcare' }, { status: 'open', ticker: 'BBB', direction: 'short', shares: 180, entryPrice: 100, sector: 'Technology' }];
  const rows = h => [...h.matchAll(/<div class="rk-lim[^"]*"><div><span>(.*?)<\/span><b>(.*?)<\/b>/g)].map(m => `${m[1]}: ${m[2].replace(/<[^>]+>/g, '')}`);
  let h = await riskPage({ bets, risk: { ...base, bySector: { Healthcare: .22, Technology: -.18 }, overSectorCap: ['Healthcare', 'Technology'] } });
  assert.deepStrictEqual(rows(h), ['Health care, longs minus shorts: 22% of the account, limit 15%', 'Technology, shorts minus longs: 18% of the account, limit 15%',
    'Shares held, long plus short: 40% of the account, limit 110%', 'Market lean, net beta: 20% of the account, limit 45%', 'Options at risk: 1.0% of the account, limit 6%']);
  // the bars: 220 long and 180 short of 400 in positions
  assert.ok(/55\.0% of the money in positions, /.test(h) && /45\.0% of the money in positions, /.test(h) && /Share of the money in positions</.test(h), 'the bars and their key');
  assert.ok(/<h2>(Health care|Technology)[^<]* is \d+% of the money in positions and /.test(h) && !/of the money(?! in positions)/.test(h), 'and the heading');
  assert.ok(/each a share of the whole account/.test(h) && /split only the money in positions/.test(h), 'the card says why the two differ');
});

test('Z361 SR-229 the options board: each expected move with its own days, sorted on 30 days for every row', async () => {
  const vm = require('vm'), IV = (iv, d) => +(iv * Math.sqrt(d / 365) * 100).toFixed(2), chain = (iv, d, x) => Object.assign({ spot: 100, asOf: '2026-12-30T17:00:00Z', session: '2026-12-30', atmIv30: iv, dte30: d, expectedMove30Pct: IV(iv, d) }, x);
  // LONG prints the biggest move and is the calmest of the first three; the real rows on Dec 30 ran from 16 to 79 days
  const tickers = { LONG: chain(.30, 198), MID: chain(.40, 30), SHORT: chain(.45, 16), DEAD: chain(.90, 30, { noQuotes: true }), NEAR: { spot: 50, asOf: '2026-12-30T17:00:00Z', session: '2026-12-30', atmIv: .5, nearestExpiry: '2027-01-08', expectedMovePct: IV(.5, 9) }, BARE: { spot: 9, asOf: '2026-12-30T17:00:00Z', session: '2026-12-30', expectedMovePct: 99 } };
  const page = async tk => {
    const sb = { console, Math, Number, String, Array, Object, Set, JSON, isFinite, Date, Promise, setTimeout, clearTimeout, localStorage: { getItem: () => null }, document: undefined,
      fetch: async u => (/summary\.json/.test(u) ? { ok: true, json: async () => ({ asOf: '2026-12-30T17:21:15Z', session: '2026-12-30', tickers: tk }) } : { ok: false }) };
    sb.window = sb; vm.createContext(sb); vm.runInContext(src('optionshub.js'), sb);
    const host = { innerHTML: '', isConnected: true, querySelectorAll: () => [], querySelector: () => null }, H = sb._optionsHub;
    const draw = async (sort, dir) => { H._S.sort = sort; H._S.dir = dir; await sb.OptionsHub.render(host); return host.innerHTML; };
    return { draw, H };
  };
  const p = await page(tickers), order = h => [...h.matchAll(/data-oh-row="([A-Z]+)"/g)].map(m => m[1]).join(' '), text = h => h.replace(/<[^>]+>/g, '');
  let h = await p.draw('ticker', 'asc');
  for (const [v, d] of [[.45, 16], [.40, 30], [.30, 198], [.5, 9]]) assert.ok(text(h).includes(`±${IV(v, d).toFixed(2)}% in ${d}d`), `${d} days`);
  assert.ok(!/Sorted as if/.test(h) && /Over 30 days it would be ±12\.90%/.test(h), 'the hover holds the figure it sorts on');
  h = await p.draw('move', 'desc');
  assert.strictEqual(order(h), 'NEAR SHORT MID LONG BARE DEAD', 'by the same 30 days, not by the printed figures; no days or no quotes last');
  assert.ok(h.includes('Sorted as if every expected move ran 30 days. The moves shown cover 9 to 198 days, so they won\'t read in order.'));
  assert.strictEqual(order(await p.draw('move', 'asc')), 'LONG MID SHORT NEAR BARE DEAD');
  assert.ok(!/30-day expiry when available/.test(h) && /the listed expiry closest to 30 days out/.test(h), 'the footnote says what the file does');
  // when every row runs to the same day there is nothing to explain
  assert.ok(!/Sorted as if/.test(await (await page({ A: chain(.3, 30), B: chain(.2, 30) })).draw('move', 'desc')));
  assert.ok(/optionshub\.js\?v=20260615z3(6[1-9]|[7-9]\d)/.test(src('index.html')) && /[^\w]risk\.js\?v=20260615z3(6[1-9]|[7-9]\d)/.test(src('index.html')));
});

// ------------------------------------------------------------------------------------------------ z369 ---
// One of Collin's devices: its own storage, the shipped Review functions of app.js, reviewlog.js, finmerge.js and datareview.js,
// and a GitHub that holds one file. `now` moves with every decision, so each has its own time.
function reviewDevice({ gh = {}, queue = [], owner = true, resolved = {}, inputs = {}, token = 'x' } = {}) {
  const vm = require('vm'), store = {}, body = { innerHTML: '', offsetParent: {}, querySelector: () => null };
  if (queue.length) store['valuatio.reviewQueue.v1'] = JSON.stringify(queue);
  if (Object.keys(resolved).length) store['valuatio.reviewResolved.v1'] = JSON.stringify(resolved);
  if (token) store['valuatio.github.token'] = token;
  let now = Date.parse('2026-12-30T19:00:00.000Z');
  class D extends Date { constructor(...a) { super(...(a.length ? a : [now])); } static now() { return now; } }
  const sb = { console: { log() {}, warn() {}, error() {} }, JSON, Math, Array, Set, Map, Object, String, Number, Promise, isFinite, parseFloat, encodeURIComponent, decodeURIComponent, escape, unescape, Date: D,
    btoa: s => Buffer.from(s, 'latin1').toString('base64'), atob: s => Buffer.from(s, 'base64').toString('latin1'), setTimeout: () => 0, clearTimeout: () => {}, setInterval: () => 0,
    localStorage: { getItem: k => (k in store ? store[k] : null), setItem: (k, v) => { if (sb.full && String(v).length > sb.full) throw new Error('QuotaExceededError'); store[k] = String(v); }, removeItem: k => { delete store[k]; } },
    document: { readyState: 'complete', hidden: false, querySelector: () => null, querySelectorAll: () => sb.checked || [], getElementById: id => (id === 'review-body' ? body : id in inputs ? { value: inputs[id], style: {} } : null) },
    navigator: {}, flashStatus: () => {}, escapeHtml: s => String(s == null ? '' : s).replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`), confirm: () => true, appConfirm: async () => true, isOwnerDevice: () => sb.owner, owner, updateReviewBadge: () => {},
    retrainLexicon: () => {}, acceptPost: () => {}, setOverride: () => {}, clearOverrideField: () => {}, setArticleFix: () => {}, loadArticleFixes: () => ({}), saveArticleFixes: () => {}, applyArticleFix: () => {}, articleKey: a => a.url, renderNewsFeed: () => {}, renderProbabilityTab: () => {}, saveTheses: () => {}, _thesisTombstone: () => {}, _thesisDeleted: () => false,
    _thesesLive: () => sb.state.probability.theses, approveNewsFix: () => {}, revertNewsFix: () => {}, newsReportFix: () => {}, state: { news: { items: [] }, probability: { theses: [] } }, XTRAPP_EDITS_QUEUE_KEY: 'q', _researchCache: null,
    _xtrappSoon: () => {}, _renderXtrappSyncBadge: () => {}, _xtSetDirty: () => {}, _xtSync: {}, XTRAPP_FILE_API: 'https://api.github.com/repos/o/XTRAPP/contents/data/xtrapp_data.json', XTRAPP_FILE_EDIT: '', GH_TOKEN_KEY: 'valuatio.github.token',
    getGitHubToken: () => store['valuatio.github.token'], _ghUrls: () => ({ api: 'https://api.github.com/repos/o/XTRAPP/contents/data/xtrapp_data.json', edit: '' }),
    open: () => {}, isPermanentEditField: () => true,
    fetch: async (u, o = {}) => {                // GitHub's contents API: a PUT needs the sha of what it replaces; over 1 MB the content comes only raw
      if (!/XTRAPP/.test(u)) return { ok: false, status: 404 };
      if (o.method === 'PUT') { const b = JSON.parse(o.body); if ((b.sha || null) !== (gh.text == null ? null : 's' + gh.n)) return { ok: false, status: 409, json: async () => ({ message: 'sha' }) }; gh.text = Buffer.from(b.content, 'base64').toString('utf8'); gh.n = (gh.n || 0) + 1; return { ok: true, status: 200, json: async () => ({}) }; }
      if (gh.text == null) return { ok: false, status: 404, json: async () => ({}) };
      if (/raw/.test(o.headers.Accept)) return gh.rawFails ? { ok: false, status: 502 } : { ok: true, status: 200, text: async () => gh.text };
      return { ok: true, status: 200, json: async () => Object.assign({ sha: 's' + gh.n }, gh.big ? { content: '', encoding: 'none' } : { content: Buffer.from(gh.text, 'utf8').toString('base64').replace(/(.{60})/g, '$1\n'), encoding: 'base64' }) };
    } };
  sb.window = sb;
  vm.createContext(sb);
  const app = src('app.js');
  const fns = ['_reviewSay', 'saveReviewQueue', 'loadReviewQueue', '_reviewQueueRaw', '_reviewSkipped', '_reviewQueueStore', 'loadReviewResolved', 'saveReviewResolved', 'renderReviewHub', 'reviewConfirm', 'reviewResolveTicker', 'reviewDismiss', 'reviewFieldEditApprove', 'reviewFieldEditReject', '_reviewApproveOne',
    'reviewApproveSelected', '_reviewApproveMany', 'reviewAutoApproveAll', '_findQueuedArticle', 'reviewNewsConfirm', 'reviewNewsFix', 'reviewNewsBad', '_findThesisForReview', '_dequeue', '_afterThesisFix', 'reviewThesisConfirm', 'reviewThesisFixTicker', 'reviewThesisFlip', 'reviewThesisDelete',
    'reviewGenericOption', 'recordFieldEdit', '_buildXtrappPayload', '_xtKeepHistory', 'pushXtrappToGitHub', '_ghCommit'].map(n => extract(n)).join('\n');
  vm.runInContext("const REVIEW_QUEUE_KEY = 'valuatio.reviewQueue.v1', REVIEW_RESOLVED_KEY = 'valuatio.reviewResolved.v1'; const _lsJson = () => null; let _newsMemCache = null; const loadEditLog = () => ({}), saveEditLog = () => {};\n" + fns, sb);
  for (const f of ['reviewlog.js', 'finmerge.js', 'newsfix.js', 'datareview.js', 'newtickers.js']) vm.runInContext(src(f), sb);      // z411: newsfix.js draws the news cards
  // the lines of the real XTRAPP load that touch Review's decisions, in their order
  const a = app.indexOf('    // z137: decisions (tombstones) merge FIRST'), b = app.indexOf('    // z137: theses travel too', a);
  vm.runInContext('function _loadReview(j) {\n' + app.slice(a, b) + '\n}', sb);
  sb.tick = (ms = 60000) => { now += ms; };
  sb.load = () => sb._loadReview(JSON.parse(gh.text));
  sb.log = () => JSON.parse(store['valuatio.reviewHistory.v1'] || '[]');
  sb.store = store; sb.bodyEl = body;
  return sb;
}
const Z369 = {
  person: { id: 'person:DGX:davis+davis-james', type: 'dataCheck', feed: true, source: 'SEC filings', area: 'Leadership', kind: 'person', sev: 'divergence', ticker: 'DGX', label: "DGX: one person or two? 'J. E. Davis' and 'James E. Davis'", detail: "'J. E. Davis' - CEO (Form 4) · 'James E. Davis' - CEO (10-Q)", names: ['J. E. Davis', 'James E. Davis'], why: 'an initial' },
  person2: { id: 'person:A:adam-elinoff+adam-elinoff-stewart', type: 'dataCheck', feed: true, source: 'SEC filings', kind: 'person', ticker: 'A', label: "A: one person or two? 'Adam S. Elinoff' and 'Adam Stewart Elinoff'", names: ['Adam S. Elinoff', 'Adam Stewart Elinoff'] },
  holder: { id: 'holder:TSLA:elon-musk', type: 'dataCheck', feed: true, source: 'SEC filings', kind: 'holder', ticker: 'TSLA', name: 'Elon R. Musk', pct: 12.9, label: 'TSLA: is Elon R. Musk management?' },
  manual: { id: 'fin:AVGO:manual:abc', type: 'dataCheck', source: 'Financials audit', area: 'Financials', kind: 'manual', ticker: 'AVGO', label: 'AVGO: your revenue and the filing differ', values: { manual: 5.1e10, sec: 5.2e10 }, fixKey: 'income|2026-10-31|revenue' },
  manual2: { id: 'fin:ORCL:manual:def', type: 'dataCheck', source: 'Financials audit', area: 'Financials', kind: 'manual', ticker: 'ORCL', label: 'ORCL: your EPS and the filing differ', values: { manual: 4.5, sec: 4.34 }, fixKey: 'income|2026-05-31|epsdiluted' },
  disagree: { id: 'fin:KO:disagree:1', type: 'dataCheck', source: 'Financials audit', area: 'Financials', kind: 'disagree', ticker: 'KO', label: 'KO: revenue, SEC and Yahoo differ', values: { sec: 4.7e10, yahoo: 4.6e10 }, stmt: 'income', period: '2025-12-31', field: 'revenue' },
  disagree2: { id: 'fin:PEP:disagree:1', type: 'dataCheck', source: 'Financials audit', area: 'Financials', kind: 'disagree', ticker: 'PEP', label: 'PEP: revenue, SEC and Yahoo differ', values: { sec: 9.1e10, yahoo: 9.2e10 }, stmt: 'income', period: '2025-12-31', field: 'revenue' },
  missing: { id: 'fin:T:missing:77', type: 'dataCheck', source: 'Financials audit', area: 'Financials', kind: 'missing', ticker: 'T', label: 'T: 3 financial fields missing', fields: [
    { stmt: 'balanceQuarterly', period: '2026-09-30', field: 'inventory', label: 'Inventory', suggested: { value: 2.27e9, how: 'x' } }, { stmt: 'income', period: '2025-12-31', field: 'grossProfit', label: 'Gross profit' }, { stmt: 'income', period: '2025-12-31', field: 'sellingExpenses', label: 'Selling expenses' }] },
  wrap: { id: 'wrap:stale-cpi:2026-12-30', type: 'dataCheck', feed: true, source: 'Market Wrap', area: 'Inputs', kind: 'wrap', sev: 'stale', label: 'CPI is behind its schedule', detail: 'due Dec 10' },
  post: { id: 'post-1', type: 'sentiment', text: 'NVDA to $500 <b>soon</b>', author: '@a', primaryTicker: 'NVDA', brainGuess: 'bullish', confidence: 0.4, tickers: [{ ticker: 'NVDA' }] },
  post2: { id: 'post-2', type: 'sentiment', text: 'banks look tired', author: '@b', brainGuess: 'bullish', confidence: 0.3 },
  which: { id: 'post-3', type: 'ticker', text: 'META or MSFT?', author: '@c', brainGuess: 'bullish', confidence: 0.3, tickers: [{ ticker: 'META' }, { ticker: 'MSFT' }] },
  news: { id: 'rev-news-1798650000000', type: 'news', headline: 'Apple opens a store', matchedTicker: 'AAPL', source: 'Reuters', articleKey: 'https://x/1', url: 'https://x/1', allTickers: ['AAPL'] },
  news2: { id: 'rev-news-1798650000001', type: 'news', headline: 'Ford recalls trucks', matchedTicker: 'FORD', source: 'AP', articleKey: 'https://x/2', url: 'https://x/2', allTickers: ['FORD'] },
  news3: { id: 'rev-news-1798650000002', type: 'news', headline: 'Click here', matchedTicker: 'X', source: 'spam', articleKey: 'https://x/3', url: 'https://x/3', allTickers: ['X'] },
  edit: { id: 'rev-fieldedit-BRK-B-1798650000000', type: 'fieldEdit', ticker: 'BRK-B', source: 'editor', changes: [{ field: 'sector', label: 'Sector', oldValue: 'Industrials', newValue: 'Financials', oldDisplay: 'Industrials', newDisplay: 'Financials' }] },
  edit2: { id: 'rev-fieldedit-GE-1798650000001', type: 'fieldEdit', ticker: 'GE', source: 'editor', changes: [{ field: 'ceo', label: 'CEO', oldValue: 'A', newValue: 'B', oldDisplay: 'A', newDisplay: 'B' }] },
  thesis: { id: 'rev-thesis-1', type: 'thesis', thesisId: 't1', ticker: 'MU', strike: 200, direction: 'above', targetDate: '2027-06-30T00:00:00Z', sourceText: 'MU 200 by June', allTickers: ['MU'] },
  thesis2: { id: 'rev-thesis-2', type: 'thesis', thesisId: 't2', ticker: 'MV', strike: 50, direction: 'above', targetDate: '2027-06-30T00:00:00Z', sourceText: 'MV 50', allTickers: ['MV'] },
  thesis3: { id: 'rev-thesis-3', type: 'thesis', thesisId: 't3', ticker: 'F', strike: 9, direction: 'above', targetDate: '2027-06-30T00:00:00Z', allTickers: ['F'] },
  thesis4: { id: 'rev-thesis-4', type: 'thesis', thesisId: 't4', ticker: 'GM', strike: 60, direction: 'above', targetDate: '2027-06-30T00:00:00Z', allTickers: ['GM'] },
  fix: { id: 'rev-newsFix-1798650000003', type: 'newsFix', key: 'https://x/9', ticker: 'GM', label: 'News ticker fix: GM', detail: '"GM cuts" → GM', options: [{ label: 'Approve fix', action: 'approveNewsFix' }, { label: 'Revert', action: 'revertNewsFix' }] },
  fix2: { id: 'rev-newsFix-1798650000004', type: 'newsFix', key: 'https://x/8', ticker: 'F', label: 'News ticker fix: F', options: [{ label: 'Approve fix', action: 'approveNewsFix' }, { label: 'Revert', action: 'revertNewsFix' }] },
  grade: { id: 'rev-grade-1798650000005', type: 'grade', ticker: 'PLUG', reason: 'flagged from Research for data/grade review' },
};

test('Z369 every kind of Review item keeps its whole record when it is answered: what was asked, the answer, when; reviewResolved is as before', async () => {
  const Z = Z369, d = reviewDevice({ queue: Object.values(Z), inputs: { 'drv-fin_T_missing_77-1': '1.5B', 'newsfix-rev-news-1798650000001': 'f' } }), R = d.DataReview, t0 = '2026-12-30T19:01:00.000Z';
  d.tick();
  const steps = [
    ['person', () => R.person(Z.person.id, 'same'), 'yes', 'same', 'Same person'], ['person2', () => R.person(Z.person2.id, 'different'), 'no', 'different', 'Different people'],
    ['holder', () => R.holder(Z.holder.id, 'yes'), 'yes', 'yes', 'Has a role'],
    ['manual', () => R.done(Z.manual.id), 'yes', 'keep', 'Kept yours, 51.00B'], ['manual2', () => R.useSec(Z.manual2.id), 'chg', 'sec', "Used the SEC's 4.34 in place of yours"],
    ['disagree', () => R.done(Z.disagree.id), 'yes', 'keep', 'Kept the SEC figure, 47.00B'], ['disagree2', () => R.useYahoo(Z.disagree2.id), 'chg', 'yahoo', "Used Yahoo's 92.00B in place of the SEC's 91.00B"],
    ['wrap', () => R.done(Z.wrap.id), 'seen', 'reviewed', 'Marked reviewed'],
    ['post', () => d.reviewConfirm('post-1', 'bullish'), 'yes', 'bullish', 'Bullish'], ['post2', () => d.reviewConfirm('post-2', 'bearish'), 'chg', 'bearish', 'Bearish, where the model read bullish'], ['which', () => d.reviewDismiss('post-3'), 'seen', 'skip', 'Skipped'],
    ['news', () => d.reviewNewsConfirm(Z.news.id), 'yes', 'correct', 'All correct: AAPL'], ['news2', () => d.reviewNewsFix(Z.news2.id), 'chg', 'ticker', 'Ticker fixed to F'], ['news3', () => d.reviewNewsBad(Z.news3.id), 'no', 'bad', 'Bad article, hidden from future pulls'],
    ['edit', () => d.reviewFieldEditApprove(Z.edit.id), 'yes', 'approve', 'Approved and verified'], ['edit2', () => d.reviewFieldEditReject(Z.edit2.id), 'no', 'revert', 'Reverted to the source'],
    ['thesis', () => d.reviewThesisConfirm(Z.thesis.id), 'yes', 'correct', 'Correct'], ['thesis2', () => d.reviewThesisFixTicker(Z.thesis2.id, 'mu'), 'chg', 'ticker', 'Ticker changed to MU, was MV'],
    ['thesis3', () => d.reviewThesisFlip(Z.thesis3.id), 'chg', 'flip', 'Direction flipped to below'], ['thesis4', () => d.reviewThesisDelete(Z.thesis4.id), 'no', 'delete', 'Thesis deleted'],
    ['fix', () => d.reviewGenericOption(Z.fix.id, 0), 'yes', 'approveNewsFix', 'Approve fix'], ['fix2', () => d.reviewGenericOption(Z.fix2.id, 1), 'no', 'revertNewsFix', 'Revert'], ['grade', () => d.reviewDismiss(Z.grade.id, 'ok'), 'yes', 'ok', 'OK, confirmed'],
  ];
  assert.deepStrictEqual(new Set(steps.map(s => s[0]).concat('missing')), new Set(Object.keys(Z)), 'every kind is answered here');
  for (const [k, press, v, a, w] of steps) {
    const at = new d.Date().toISOString(), n = d.log().length;
    press();
    const r = d.log().find(x => x.id === Z[k].id);
    assert.ok(r && d.log().length === n + 1, k);
    assert.deepStrictEqual([r.v, r.a, r.w, r.at, r.how], [v, a, w, at, undefined], k);
    assert.ok(r.q && r.k === (Z[k].kind || Z[k].type) && (r.t || '') === (Z[k].ticker || Z[k].matchedTicker || Z[k].primaryTicker || ''), k + ' ' + JSON.stringify(r));
    assert.strictEqual(d.loadReviewResolved()[Z[k].id], at, 'reviewResolved: the id and its time, as before');
    await null; d.tick();
  }
  // a card with three open fields: two answers leave it open, the last one closes it - three records, none lost
  R.suggested(Z.missing.id, 0); d.tick(); R.save(Z.missing.id); d.tick();
  assert.ok(!d.loadReviewResolved()[Z.missing.id], 'still open');
  R.na(Z.missing.id, 0);
  const m = d.log().filter(r => r.id === Z.missing.id).map(r => [r.v, r.a, r.w, r.left || 0, r.ref.fix.join()]);
  assert.deepStrictEqual(m, [
    ['yes', 'suggested', 'Used the suggested value. Inventory, quarter ending 2026-09-30: 2.27B', 2, 'balanceQuarterly|2026-09-30|inventory'],
    ['chg', 'value', 'Entered Selling expenses, year ending 2025-12-31: 1.50B', 1, 'income|2025-12-31|sellingExpenses'],
    ['no', 'na', 'Marked not applicable: Gross profit, year ending 2025-12-31', 0, 'income|2025-12-31|grossProfit']]);
  // what an undo needs is in the record, and people_review.py's ids are what they were
  const by = id => d.log().find(r => r.id === id);
  assert.deepStrictEqual([by(Z.person.id).ref.names.join(' / '), by(Z.edit.id).ref.fields[0], by(Z.thesis.id).ref.thesis, by(Z.manual2.id).ref.fix[0], by(Z.fix2.id).ref.key], ['J. E. Davis / James E. Davis', 'sector', 't1', 'income|2026-05-31|epsdiluted', 'https://x/8']);
  const keys = Object.keys(d.loadReviewResolved()).filter(k => /^(person|holder):/.test(k)).sort();
  assert.deepStrictEqual(keys, ['holder:TSLA:elon-musk', 'holder:TSLA:elon-musk#yes', 'person:A:adam-elinoff+adam-elinoff-stewart', 'person:A:adam-elinoff+adam-elinoff-stewart#different', 'person:DGX:davis+davis-james', 'person:DGX:davis+davis-james#same']);
  assert.strictEqual(d.loadReviewQueue().length, 0); assert.ok(d.log().every(r => r.at >= t0));
});

test('Z369 one press for many items is marked in bulk, and an item that leaves without an answer says so - no answer is guessed', async () => {
  const Z = Z369;
  let d = reviewDevice({ queue: [Z.wrap, Z.person, Z.manual, Object.assign({}, Z.wrap, { id: 'wrap:other:2026-12-30' })] }), by = id => d.log().find(r => r.id === id);
  await d.DataReview.doneShown();
  assert.deepStrictEqual(d.log().map(r => [r.k, r.v, r.w, r.how, (r.items || [r]).map(x => x.id).join()]), [['wrap', 'seen', 'Marked reviewed', 'bulk', Z.wrap.id + ',wrap:other:2026-12-30'], ['manual', 'seen', 'Marked reviewed', 'bulk', Z.manual.id]], 'three reviewed at once, the question left open');
  assert.strictEqual(d.loadReviewQueue().length, 1);
  await null; d.tick(); d.DataReview.person(Z.person.id, 'same');
  assert.strictEqual(by(Z.person.id).how, undefined, 'the next one is one by one again');
  // two cards with Yahoo's figure, each value kept beside its card
  d = reviewDevice({ queue: [Z.disagree, Z.disagree2] }); await d.DataReview.useYahooShown();
  assert.deepStrictEqual(JSON.parse(JSON.stringify(d.log().map(r => [r.v, r.a, r.w, r.items.map(x => [x.t, x.w, x.ref.fix[0]])]))), [['chg', 'yahoo', "Used Yahoo's figures", [['KO', "Used Yahoo's 46.00B in place of the SEC's 47.00B", 'income|2025-12-31|revenue'], ['PEP', "Used Yahoo's 92.00B in place of the SEC's 91.00B", 'income|2025-12-31|revenue']]]]);
  // everything pending at once: one record per kind, 300 articles in one of them, each still findable and counted
  const lots = Array.from({ length: 300 }, (_, i) => Object.assign({}, Z.news, { id: `rev-news-${1798650001000 + i}`, headline: `Headline ${i} of the day`, matchedTicker: 'T' + i, articleKey: 'https://x/n' + i, url: 'https://x/n' + i, allTickers: ['T' + i] }));
  d = reviewDevice({ queue: [Z.post, Z.which, Z.edit, Z.thesis, Z.fix, Z.grade, Z.person, ...lots] });
  await d.reviewAutoApproveAll();
  assert.ok(d.log().length === 7 && d.log().every(r => r.how === 'bulk' && r.v === 'yes'), JSON.stringify(d.log().map(r => [r.k, r.v, r.w, r.how])));
  const big = d.log().find(r => r.items); assert.ok(big.k === 'news' && big.items.length === 300 && big.w === 'All correct' && JSON.stringify(big.items.map(x => Object.assign({}, x, { c: undefined, ref: undefined }))).length < 30000);   // z384: + the card, short
  d.ReviewLog.go('answered'); let h = d.bodyEl.innerHTML;
  assert.ok(/Answered · <span id="rvl-n-answered">306</.test(h) && /<summary[^>]*>300 items in one press</.test(h) && /Accepted · 306/.test(h) && /The first 200 of 300/.test(h));
  d.bodyEl.innerHTML = ''; d.ReviewLog.search('t271 headline'); d.renderReviewHub(); h = d.bodyEl.innerHTML;
  assert.ok(/<details open[\s\S]*1 item found of 300 in one press[\s\S]*Headline 271 of the day/.test(h) && /Accepted · 1</.test(h) && !/Headline 27 of/.test(h));
  assert.strictEqual(d.ReviewLog.absorb(), 0, 'the cards of a press have their record: no date-only rows beside it');
  assert.strictEqual(by(Z.which.id).w, 'Approved as read: META'); assert.strictEqual(by(Z.grade.id).w, 'Approved as shown');
  d = reviewDevice({ queue: [Z.edit, Z.edit2] }); d.NewsFix._st.sel.add(Z.edit.id); await d.reviewApproveSelected();      // z411: the ticks are kept in newsfix.js; it asks once
  assert.deepStrictEqual(d.log().map(r => [r.v, r.how]), [['yes', undefined]], 'one ticked item is one by one');
  // an edit made again before the first was answered, and an item pushed out by the queue's 500 limit
  d = reviewDevice({}); d.recordFieldEdit('GE', 'sector', 'Industrials', { oldValue: 'Energy' }); d.tick(); d.recordFieldEdit('GE', 'sector', 'Aerospace', { oldValue: 'Industrials' });
  assert.deepStrictEqual(d.log().map(r => [r.v, r.a, r.x]), [['none', 'replaced', 'sector: Energy → Industrials']]);
  await null; d.saveReviewQueue([]);
  assert.deepStrictEqual([d.log()[1].v, d.log()[1].w], ['none', 'Left Review without an answer']);
  d.ReviewLog.go('answered');
  assert.ok(/Nothing answered yet/.test(d.bodyEl.innerHTML) && /Left without an answer · 2/.test(d.bodyEl.innerHTML), 'not counted as answered');
});

test('Z369 the history has no 120-day cut, and what was decided before it shows its date and what the id tells, never a guess', () => {
  const at = '2026-12-20T15:00:00.000Z', d = reviewDevice({ resolved: { 'person:DGX:davis+davis-james': at, 'person:DGX:davis+davis-james#same': '2026-12-20T14:59:59.990Z', 'person:GE:a-b+a-c': at, 'holder:TSLA:elon-musk': at, 'holder:TSLA:elon-musk#no': at,
    'fin:AVGO:manual:abc': at, 'fin:JNJ:stale:x': at, 'wrap:stale-cpi:2026-12-18': at, 'rev-fieldedit-BRK-B-1798650000000': at, 'rev-news-1798650000000': at, 'rev-1798650000000': at, 'ledger:BRK-B-2026-10-29-runner-1-opt:exit-stale-quote': at, 'xchk:MU:eps:2026-11-30': at, 'symbols:TRAPP2-2:01ab': at, 'post-77': at } });
  d.ReviewLog.go('answered');
  const L = d.log(), r = id => { const x = L.filter(y => y.id === id); assert.strictEqual(x.length, 1, id); return x[0]; }, g = id => [r(id).k, r(id).t || '', r(id).v || '', r(id).w || ''];
  assert.ok(L.length === 13 && L.every(x => x.old === 1));
  assert.deepStrictEqual(g('person:DGX:davis+davis-james'), ['person', 'DGX', 'yes', 'Same person']); assert.strictEqual(r('person:DGX:davis+davis-james').at, at);
  assert.deepStrictEqual(g('person:GE:a-b+a-c'), ['person', 'GE', '', ''], 'a bare Reviewed: no answer'); assert.deepStrictEqual(g('holder:TSLA:elon-musk'), ['holder', 'TSLA', 'no', 'No role']);
  assert.deepStrictEqual([g('fin:AVGO:manual:abc'), g('fin:JNJ:stale:x'), g('wrap:stale-cpi:2026-12-18'), g('rev-fieldedit-BRK-B-1798650000000'), g('rev-news-1798650000000'), g('rev-1798650000000'), g('ledger:BRK-B-2026-10-29-runner-1-opt:exit-stale-quote'), g('xchk:MU:eps:2026-11-30'), g('symbols:TRAPP2-2:01ab'), g('post-77')].map(x => x.join('|')),
    ['manual|AVGO||', 'fin|JNJ||', 'wrap|||', 'fieldEdit|BRK-B||', 'news|||', 'fieldEdit|||', 'ledger|BRK-B||', 'xchk|MU||', 'symbols|||', 'other|||']);
  const h = d.bodyEl.innerHTML;
  assert.ok(/13 older answers had been saved with only the time/.test(h) && /13 still lack part of the card/.test(h) && /Answer not saved · 11/.test(h) && (h.match(/Missing: [^<]*your answer/g) || []).length === 11, 'said plainly');
  // half a year on: reviewResolved forgets, the history doesn't
  d.tick(200 * 864e5); d.saveReviewResolved(d.loadReviewResolved());
  assert.strictEqual(Object.keys(d.loadReviewResolved()).length, 0, 'reviewResolved keeps its 120 days');
  d.ReviewLog.mergeIn([]); assert.strictEqual(d.log().length, 13);
  // the real record of the same decision arrives from another device: it takes the date-only row's place
  d.ReviewLog.mergeIn([{ id: 'rev-news-1798650000000', at, k: 'news', q: 'Apple opens a store', v: 'yes', a: 'correct', w: 'All correct: AAPL' }]);
  assert.deepStrictEqual(d.log().filter(x => x.id === 'rev-news-1798650000000').map(x => [x.w, x.old]), [['All correct: AAPL', undefined]]);
});

test('Z369 two devices keep both histories: a push joins what the file holds first, whichever way it saves, and never replaces a file it could not read', async () => {
  const Z = Z369, ids = x => x.map(r => r.id).sort(), file = gh => ids(JSON.parse(gh.text).reviewHistory);
  for (const [how, opt] of [['pushXtrappToGitHub', {}], ['pushXtrappToGitHub', { big: true }], ['_ghCommit', {}], ['_ghCommit', { big: true }]]) {
    const gh = Object.assign({}, opt), A = reviewDevice({ gh, queue: [Z.person, Z.news] }), B = reviewDevice({ gh, queue: [Z.holder] });
    const push = d => how === '_ghCommit' ? d._ghCommit({ repo: 'XTRAPP', path: 'data/xtrapp_data.json', branch: 'main' }, d._buildXtrappPayload(), 'x') : d.pushXtrappToGitHub({ auto: true });
    A.DataReview.person(Z.person.id, 'different'); assert.strictEqual(await push(A), true);
    // B has not loaded A's answer, and saves over the whole file
    B.tick(5000); B.DataReview.holder(Z.holder.id, 'yes'); assert.strictEqual(await push(B), true);
    assert.deepStrictEqual(file(gh), [Z.holder.id, Z.person.id], how + JSON.stringify(opt) + ' keeps both');
    assert.deepStrictEqual(ids(B.log()), [Z.holder.id, Z.person.id], 'and B now has A\'s');
    A.tick(9000); A.reviewNewsBad(Z.news.id); A.load();
    assert.deepStrictEqual(ids(A.log()), [Z.holder.id, Z.person.id, Z.news.id].sort(), 'A learns B\'s on load, its own unsent answer stays');
    assert.strictEqual(A.log().find(r => r.id === Z.person.id).w, 'Different people');
    await push(A); B.load(); assert.deepStrictEqual(B.log(), A.log(), 'the same list on both');
  }
  // the file can't be read: nothing is replaced, and the answer waits on the device
  const gh = { big: true }, A = reviewDevice({ gh, queue: [Z.person] }), B = reviewDevice({ gh, queue: [Z.holder] });
  A.DataReview.person(Z.person.id, 'same'); await A.pushXtrappToGitHub({ auto: true });
  gh.rawFails = true; const was = gh.text; B.DataReview.holder(Z.holder.id, 'no');
  assert.strictEqual(await B.pushXtrappToGitHub({ auto: true }), false); assert.strictEqual(gh.text, was); assert.ok(/HTTP 502/.test(B._xtSync.lastError) && B.log().length === 1);
  // a broken file has nothing to keep and doesn't stop the save; another repo's file is left alone
  const g2 = { text: '{broken', n: 1 }, C = reviewDevice({ gh: g2, queue: [Z.holder] }); C.DataReview.holder(Z.holder.id, 'no');
  assert.strictEqual(await C.pushXtrappToGitHub({ auto: true }), true); assert.deepStrictEqual(file(g2), [Z.holder.id]);
  assert.strictEqual(await C._xtKeepHistory({ positions: [] }, { content: '', encoding: 'none' }, 'https://x', {}), false);
});

test('Z369 the Answered view: the owner\'s device only, newest first, accepted and declined apart, search and filters, no button that does nothing', async () => {
  const Z = Z369, fresh = o => { const d = reviewDevice(Object.assign({ queue: [Z.person, Z.person2, Z.post, Z.news3, Z.edit, Z.wrap] }, o)); d.DataReview.person(Z.person.id, 'same'); d.tick(); d.DataReview.person(Z.person2.id, 'different'); d.tick(); d.reviewConfirm('post-1', 'bullish'); d.tick(); d.reviewNewsBad(Z.news3.id); return d; };
  const v = fresh({ owner: false, token: '' });                              // a visitor: not one trace on the page, whatever is pressed
  v.renderReviewHub(); assert.ok(/This page is for the site's owner\./.test(v.bodyEl.innerHTML) && !/PENDING REVIEW|data-rev/.test(v.bodyEl.innerHTML) && !/rvl|ReviewLog|Answered|ANSWERED/.test(v.bodyEl.innerHTML));
  v.ReviewLog.go('answered'); assert.ok(!/rvl|ReviewLog|Answered|ANSWERED/.test(v.bodyEl.innerHTML) && v.ReviewLog.tabs(3) === '');
  const d = fresh(), html = () => { d.bodyEl.innerHTML = ''; d.renderReviewHub(); return d.bodyEl.innerHTML; }, rows = h => [...h.matchAll(/<div class="company-card rvl-row" data-rvl="([^"]*)" data-at="[^"]*" data-answer="([^"]*)"/g)].map(m => m[1] + ' ' + m[2]);
  assert.ok(/To decide · <span id="rvl-n-open">2</.test(html()) && /Answered · <span id="rvl-n-answered">4</.test(html()) && /PENDING REVIEW/.test(html()), 'the switch sits on top of the hub');
  d.ReviewLog.go('answered');
  assert.ok(!/PENDING REVIEW|LEXICON/.test(html()));
  assert.deepStrictEqual(rows(html()), [Z.news3.id + ' bad', 'post-1 bullish', Z.person2.id + ' different', Z.person.id + ' same'], 'newest first');
  assert.ok(/✓ Accepted<\/span>[\s\S]{0,200}One person or two · DGX[\s\S]{0,300}Dec 30, 2026, 2:00 PM ET[\s\S]{0,400}J\. E\. Davis[\s\S]{0,700}Your answer: <b[^>]*>Same person</.test(html()));
  assert.ok(html().includes('&quot;NVDA to $500 &lt;b&gt;soon&lt;/b&gt;&quot;') && !html().includes('<b>soon'), 'a card\'s text is text');
  assert.ok(/All · 4[\s\S]*Accepted · 2[\s\S]*Declined · 2[\s\S]*Changed · 0/.test(html()));
  d.ReviewLog.answer('no'); assert.deepStrictEqual(rows(html()), [Z.news3.id + ' bad', Z.person2.id + ' different']);
  d.ReviewLog.kind('person'); assert.deepStrictEqual(rows(html()), [Z.person2.id + ' different']); assert.ok(/<option value="person" selected>One person or two · 2</.test(html()));
  d.ReviewLog.answer('all'); d.ReviewLog.search('davis SAME'); assert.deepStrictEqual(rows(html()), [Z.person.id + ' same']); d.ReviewLog.search('zzz'); assert.ok(/Nothing answered fits this search and filter/.test(html()));
  d.ReviewLog.search(''); d.ReviewLog.kind('all');
  const list = h => h.slice(h.indexOf('id="rvl-list"'));
  assert.ok(!/<button/.test(list(html())), 'no button on a row until there is one that works');
  d.ReviewLog.rowAction = r => (r.k === 'person' ? `<button>Undo ${r.a}</button>` : ''); assert.strictEqual((list(html()).match(/<button>Undo/g) || []).length, 2, 'the place for the undo (entry 168)'); d.ReviewLog.rowAction = null;
  // answered twice: both stay in the history, the item shows once with the earlier answer under it (z384); details beside an answer (a role, dates, a source) show when they are there
  d.tick(); d.ReviewLog.add({ id: Z.person.id, k: 'person', t: 'DGX', q: 'x', v: 'no', a: 'different', w: 'Different people' });
  assert.ok(d.log().filter(r => r.id === Z.person.id).length === 2 && rows(html()).filter(x => x.startsWith(Z.person.id)).join() === Z.person.id + ' different' && (html().match(/Before that: Same person, Dec 30, 2026/g) || []).length === 1);
  const say = (id, more) => { d.localStorage.setItem('valuatio.reviewQueue.v1', JSON.stringify([Object.assign({}, Z.holder, { id })])); d.ReviewLog.say(id, { v: 'yes', a: 'yes', w: 'Management', more }); d.saveReviewQueue([]); return d.log().find(r => r.id === id); };
  assert.deepStrictEqual(JSON.parse(JSON.stringify(say('holder:TV:a', { role: ' Chairman ', status: 'current', from: 1997, source: 'https://www.forbes.com/profile/x/?a=1', note: '', other: 1 }).more)), { role: 'Chairman', status: 'current', from: '1997', source: 'https://www.forbes.com/profile/x/?a=1' });
  assert.ok(/Role: Chairman \(current\), since 1997 · source <a href="https:\/\/www\.forbes\.com\/profile\/x\/\?a=1"[^>]*>forbes\.com</.test(html()));
  say('holder:TV:c', { role: 'Chairman', status: 'former', from: '1997' }); assert.ok(/Role: Chairman \(former\), from 1997</.test(html()), 'z370: "since" would say it still holds');
  assert.strictEqual(say('holder:TV:b', { source: 'javascript:alert(1)', status: 'maybe' }).more, undefined, 'a link only as https, current or former only');
  // signed out on the Answered view: the next draw is the plain hub
  d.owner = false; assert.ok(!/rvl/.test(html()) && /This page is for the site's owner\./.test(html()));
});

test('Z369 the history stays small on a device: the oldest lose their details, never the answer or the date; XTRAPP keeps them whole; a full storage loses nothing', async () => {
  const at = i => new Date(Date.parse('2026-01-01T00:00:00Z') + i * 36e5).toISOString(), many = Array.from({ length: 2000 }, (_, i) => ({ id: `person:T${i}:a-b+a-c`, at: at(i), k: 'person', t: 'T' + i, q: `T${i}: one person or two? 'Aaaaaaa Bbbbbbbbb' and 'Aaaaaaa Cccccccc'`, x: 'x'.repeat(200), v: 'yes', a: 'same', w: 'Same person', ref: { names: ['a', 'b'] } }));
  const gh = {}, d = reviewDevice({ gh, queue: [Z369.holder] }); d.ReviewLog.save(many);
  let L = d.log();
  assert.ok(d.store['valuatio.reviewHistory.v1'].length < 440000 && L.length === 2000, 'all 2,000: ' + d.store['valuatio.reviewHistory.v1'].length);
  assert.ok(L[0].s === 1 && !L[0].x && L.every((r, i) => r.a === 'same' && r.at === at(i) && r.t === 'T' + i) && L.slice(-100).every(r => r.x && !r.s));
  gh.text = JSON.stringify({ _schema: 'valuatio-xtrapp-v1', reviewHistory: many }); gh.n = 1;
  d.DataReview.holder(Z369.holder.id, 'yes'); assert.strictEqual(await d.pushXtrappToGitHub({ auto: true }), true);
  const F = JSON.parse(gh.text).reviewHistory; assert.ok(F.length === 2001 && F.filter(r => r.k === 'person').every(r => r.x && !r.s), 'the file keeps every record whole');
  assert.ok(d.log().length === 2001 && d.log()[0].s === 1);
  const f = reviewDevice({ queue: [Z369.holder] }); f.full = 60; f.DataReview.holder(Z369.holder.id, 'yes');
  // a press over 9,000 articles: on a device the list goes last, its count stays
  const p = reviewDevice({ queue: [] }); p.ReviewLog.save([{ id: 'bulk:news:correct:1', at: at(0), k: 'news', v: 'yes', a: 'correct', w: 'All correct', how: 'bulk', items: Array.from({ length: 9000 }, (_, i) => ({ id: `rev-news-${1798650001000 + i}`, t: 'T' + i, q: 'Headline '.repeat(9) })) }].concat(many.slice(1, 101)));
  assert.ok(p.log()[0].n === 9000 && !p.log()[0].items && p.store['valuatio.reviewHistory.v1'].length < 300000); p.ReviewLog.go('answered'); p.ReviewLog.kind('news'); p.bodyEl.innerHTML = ''; p.renderReviewHub(); assert.ok(/9,000 items in one press/.test(p.bodyEl.innerHTML) && /XTRAPP keeps the whole record/.test(p.bodyEl.innerHTML));
  assert.ok(!f.store['valuatio.reviewHistory.v1'] && f._buildXtrappPayload().reviewHistory.length === 1, 'refused by the browser: still on its way to XTRAPP'); f.ReviewLog.go('answered'); assert.ok(/storage is full/.test(f.bodyEl.innerHTML));
});

test('Z369 wiring - the file loads before app.js, the builds match, and the history rides only in XTRAPP', () => {
  const ix = src('index.html'), app = src('app.js');
  assert.ok(/<script src="reviewlog\.js\?v=20260615z\d+"><\/script>/.test(ix) && ix.indexOf('src="reviewlog.js') < ix.indexOf('src="app.js?v='));
  assert.ok(/datareview\.js\?v=20260615z(369|3[7-9]\d|4\d\d)/.test(ix) && !src('datareview.js').includes('reviewDismiss(id);'));
  assert.ok(!app.includes('reviewDismiss(\'${q.id}\')">✓ OK'), 'OK and Skip are two answers');
  assert.strictEqual((app.match(/reviewHistory:/g) || []).length, 1, 'one payload carries it'); assert.ok(app.includes('window.ReviewLog.mergeIn(j.reviewHistory)'));
  assert.ok(!/fetch\(|supabase/i.test(src('reviewlog.js').replace(/^\s*\/\/.*$/gm, '')), 'the module sends nothing anywhere itself');
});

// ------------------------------------------------------------------------------------------------ z370 ---
// Review's question about a 5 %+ holder (z396: what role?): the filing's own stake, a role beside the answer, what becomes public, and the
// company's leadership list. The rules are TRAPP2-ANALYTICS pipeline/people_review.py's; the cases below are its test's too.
function holderHub({ owner = true, feed = null, queue = [], withLog = true } = {}) {
  const vm = require('vm');
  const store = { 'valuatio.reviewQueue.v1': JSON.stringify(queue) }, els = {};
  let resolved = {};
  const sb = { console, setTimeout: () => 0, setInterval: () => 0, clearTimeout, Promise, JSON, Math, Date, Number, String, Array, Object, RegExp, Set, Map, URL,
    isFinite, parseFloat, encodeURIComponent, localStorage: { getItem: k => (k in store ? store[k] : null), setItem: (k, v) => { store[k] = v; } },
    document: { readyState: 'complete', getElementById: id => els[id] || null, querySelector: () => null, hidden: false },
    isOwnerDevice: () => owner, loadReviewResolved: () => resolved, saveReviewResolved: m => { resolved = m; }, flashStatus: m => { sb.flashed = m; } };
  sb.window = sb;
  vm.createContext(sb);
  if (withLog) vm.runInContext(src('reviewlog.js'), sb);
  vm.runInContext(src('datareview.js'), sb);
  sb.loadReviewQueue = () => [...sb.DataReview.withFeed(JSON.parse(store['valuatio.reviewQueue.v1']))].filter(x => !resolved[x.id]);
  sb.reviewDismiss = id => {                     // the app's own path: what left the queue goes to the history
    const at = new Date().toISOString(), gone = sb.loadReviewQueue().filter(x => x.id === id);
    sb.DataReview.store(sb.loadReviewQueue().filter(x => x.id !== id));
    gone.forEach(x => { resolved[x.id] = at; });
    if (sb.ReviewLog) sb.ReviewLog.took(gone, at);
  };
  if (feed) sb.DataReview.apply(feed);
  return { D: sb.DataReview, log: () => (sb.ReviewLog ? sb.ReviewLog.load() : []), resolved: () => resolved, queue: () => sb.loadReviewQueue(), sb };
}
const TV_CARD = { id: 'holder:TV:azcarraga-emilio-fernando-jean', type: 'dataCheck', source: 'SEC filings', area: 'Leadership', kind: 'holder', sev: 'watch', ticker: 'TV',
  name: 'Emilio Fernando Azcarraga Jean', form: '13D', date: '2026-06-03', acc: '0001999371-26-012228', cik: 912892, pct: 22.3, basis: 'filing', filed: 22.3, counted: 0,
  label: 'TV: is Emilio Fernando Azcarraga Jean management? (13D 2026-06-03, 22.3%, by the filing)', others: [['Eduardo Tricio Haro', 9.4, '13D', '2026-06-03']] };

test('Z370 the holder card: the stake the filing states, never over 100 %, what is on file, and what each answer does', () => {
  const { D } = holderHub({ queue: [TV_CARD] });
  const h = D.card(TV_CARD);
  assert.ok(h.includes('22.3% of TV, as the filing states it'), h);
  assert.ok(h.includes('https://www.sec.gov/Archives/edgar/data/912892/000199937126012228/0001999371-26-012228-index.htm') && h.includes('Item 2'), 'the filing itself');
  assert.ok(h.includes('no officer on file') && h.includes('Eduardo Tricio Haro 9.4%'), h);
  assert.ok(h.includes("That adds 6 points to TV&#39;s management score.") && h.includes('No role, or only a former one: never counted.'), h);
  assert.ok(h.includes("DataReview.holder('" + TV_CARD.id + "','yes')") && h.includes('drv-role') && !h.includes('+ Add a role'), 'Yes and No stay one tap; z396: the roles are on the card');
  // a class's own % beside ours; officers and the same surname on file
  const levi = D.card({ ...TV_CARD, ticker: 'LEVI', pct: 11.096, basis: 'shares', filed: 30.2, officers: [['John M Vandemore', 'CFO', 'Form 4', '2026-11-02']], same: [['Rosa <b>', 'Director', '8-K', '2025-02-01']] });
  assert.ok(levi.includes('11.1% of LEVI (the filing says 30.2%, of one class of shares)') && levi.includes('John M Vandemore, CFO') && levi.includes('Rosa &lt;b&gt;, Director'), levi);
  // the feed before z370 still says 15,099.6 %: never shown, never saved
  const old = { id: TV_CARD.id, type: 'dataCheck', source: 'SEC filings', area: 'Leadership', kind: 'holder', sev: 'watch', ticker: 'TV', name: TV_CARD.name, pct: 15099.638,
    label: 'TV: is Emilio Fernando Azcarraga Jean management? (13D 2026-06-03, 15099.6% of the shares)', detail: 'Yes - management: ...' };
  const hub = holderHub({ feed: { items: [old, { ...old, id: 'holder:TSLA:elon-musk', ticker: 'TSLA', name: 'Elon R. Musk', pct: 18.147, label: 'TSLA: is Elon R. Musk management? (13G 2026-06-16, 18.1% of the shares)' }] } });
  const [a, b] = hub.queue();
  assert.ok(a.pct === null && a.label === 'Does Emilio Fernando Azcarraga Jean have a role at TV, and what is it? (13D 2026-06-03, stake not known)', JSON.stringify(a));
  assert.ok(b.pct === 18.147 && b.label.endsWith('18.1% of the shares)'));
  const h2 = hub.D.card(a);
  assert.ok(h2.includes('stake not known') && h2.includes('the size of the stake isn&#39;t known, so TV&#39;s management score stays as it is') && !/1509|15,099/.test(h2), h2);
  assert.ok(hub.D.card(old).includes('stake not known'), 'and not when an old card is drawn as it is');
  const E = hub.D._role.effect;
  assert.ok(E({ ticker: 'X', pct: 3, counted: 0 }, true).includes('adds 3 points') && E({ ticker: 'X', pct: 3, counted: 3 }, true).includes('adds 3 points')
    && E({ ticker: 'X', pct: 9, counted: 6 }, true).includes('already has these points') && E({ ticker: 'X', pct: 9 }, true).includes('+3') && E({ ticker: 'X', pct: 9, counted: 0 }, false).startsWith("The stake isn't counted"));
});

test('Z370 a role goes with the answer: saved with its dates, source and note; plain Yes and No as before', () => {
  let h = holderHub({ queue: [TV_CARD] });
  const id = TV_CARD.id, set = (hub, o) => Object.entries(o).forEach(([k, v]) => hub.D.role(id, k, v));
  h.D.openRole(id, true);
  assert.ok(h.D.card(TV_CARD).includes('drv-role') && h.D.card(TV_CARD).includes('Pick the role</option>'));
  set(h, { role: 'Chairman', from: '1997', source: 'https://www.forbes.com/profile/x/?sh=1', note: 'on leave since 2024' });
  const c = h.D.card(TV_CARD);
  assert.ok(c.includes('value="1997"') && c.includes('>Save the role<') && c.includes('That adds 6 points'), 'what was typed stays when the hub redraws');
  assert.ok(!c.includes('Yes, role not known') && c.includes('Cancel'), 'a plain Yes beside a picked role would drop what was typed');
  assert.ok(c.includes('Public in the leadership list, as entered by Collin: Chairman, from 1997, the link to forbes.com. Only you see your note.'), c);
  h.D.saveRole(id);
  assert.ok(h.resolved()[id + '#yes'] && h.resolved()[id] && !h.queue().length, 'answered');
  const r = h.log()[0];
  assert.deepStrictEqual(JSON.parse(JSON.stringify([r.id, r.k, r.t, r.v, r.a, r.w, r.more])), [id, 'holder', 'TV', 'yes', 'yes', 'Has a role',
    { role: 'Chairman', from: '1997', source: 'https://www.forbes.com/profile/x/?sh=1', note: 'on leave since 2024' }]);
  // former, a family tie, a controlling stake: never counted, said before it is saved
  for (const [o, said] of [[{ role: 'CEO', status: 'former', from: '1997', to: '2018' }, "A former role doesn&#39;t count."], [{ role: 'CEO', to: '2018' }, "A former role doesn&#39;t count."],
    [{ role: 'Controlling holder' }, 'Controlling holder isn&#39;t an office at the company.'], [{ role: 'Family member', status: 'current' }, 'Family member isn&#39;t an office at the company.']]) {
    h = holderHub({ queue: [TV_CARD] });
    h.D.openRole(id, true); set(h, o);
    const html = h.D.card(TV_CARD);
    assert.ok(html.includes(said) && html.includes('Save, not counted') && !html.includes('>Save the role<'), JSON.stringify(o) + html);
    h.D.saveRole(id);
    assert.ok(h.resolved()[id + '#no'] && !h.resolved()[id + '#yes'], JSON.stringify(o));
    assert.ok(h.log()[0].a === 'no' && h.log()[0].w === 'Not counted in the score' && h.log()[0].more.role === o.role && (o.to ? h.log()[0].more.status === 'former' : true));
  }
  // a founder, or his own words: he says which
  h = holderHub({ queue: [TV_CARD] });
  h.D.openRole(id, true); set(h, { role: 'Founder' });
  assert.ok(h.D.card(TV_CARD).includes('Helps run it, or on the board now?'));
  h.D.saveRole(id);
  assert.ok(h.queue().length === 1 && h.D.card(TV_CARD).includes('Say whether this person helps run the company or sits on its board now: Yes or No.'), 'not saved until he says');
  set(h, { counts: 'yes' }); h.D.saveRole(id);
  assert.ok(h.resolved()[id + '#yes'] && h.log()[0].more.role === 'Founder');
  // the plain answers: one tap, no details
  h = holderHub({ queue: [TV_CARD] }); h.D.holder(id, 'no');
  assert.ok(h.resolved()[id + '#no'] && h.log()[0].w === 'No role' && !h.log()[0].more);
});

test('Z370 a role that does not add up is not saved, and says why', () => {
  const { D } = holderHub({ queue: [TV_CARD] }), base = { role: 'CEO', own: '', status: '', from: '', to: '', source: '', note: '', counts: '' }, e = o => D._role.roleError({ ...base, ...o });
  assert.strictEqual(e({}), '');
  assert.ok(e({ role: '' }).startsWith('Pick the role first') && e({ role: 'own', own: ' ' }).startsWith('Write the role'));
  assert.ok(e({ from: '97' }).startsWith('From needs') && e({ to: '2018-13' }).startsWith('To needs') && e({ from: '2019', to: '2018-05' }) === 'From is after To.' && e({ from: '2018-05', to: '2018' }) === '');
  assert.ok(e({ status: 'current', to: '2018' }).startsWith('To has passed') && e({ source: 'forbes.com' }).includes('https://') && e({ source: 'https://forbes.com/x' }) === '');
  assert.ok(holderHub({ withLog: false }).D._role.roleError(base).startsWith("The role can't be saved"), 'no history on the page: nothing is lost quietly');
});

test('Z370 only the owner answers', () => {
  const h = holderHub({ owner: false, queue: [TV_CARD] });
  const c = h.D.card(TV_CARD);
  assert.ok(!/<button|<select|drv-role/.test(c) && c.includes('22.3% of TV'), 'a visitor sees the question, no buttons and no roles to pick');
  h.D.holder(TV_CARD.id, 'yes'); h.D.openRole(TV_CARD.id, true); h.D.saveRole(TV_CARD.id);
  assert.ok(!Object.keys(h.resolved()).length && !h.log().length && h.queue().length === 1);
});

test('Z370 what becomes public: the pipeline\'s own rules', () => {
  const { D } = holderHub(), { publicTitle: T, publicDay: P, publicLink: L, publicLine: S } = D._role;
  assert.deepStrictEqual(['Vice chair of the board & co-founder', 'Présidente', 'CEO'].map(T), ['Vice chair of the board & co-founder', 'Présidente', 'CEO']);
  for (const bad of ['call me 555-0100', 'a@b.com', 'see https://x.com/y', 'www.site.com', 'x'.repeat(61), '', null, '<b>CEO</b>', 'ceo of forbes.com', 'constructor2']) assert.strictEqual(T(bad), '', bad);
  assert.deepStrictEqual(['1997', '1997-03', '1997-03-04', '1997-13', '97', '1700', '2999', '2023-02-29', 'x', null, '2018-01-31 '].map(P), ['1997', '1997-03', '1997-03-04', '', '', '', '', '', '', '', '2018-01-31']);
  assert.strictEqual(L('https://www.sec.gov/Archives/edgar/data/912892/x.htm?a=1#b'), 'https://www.sec.gov/Archives/edgar/data/912892/x.htm');
  assert.strictEqual(L('https://forbes.com'), 'https://forbes.com/');
  for (const bad of ['http://forbes.com/x', 'https://user:pw@forbes.com/', 'https://10.0.0.1/x', 'https://localhost/x', 'https://forbes.com:8443/x', 'forbes.com', 'https://docs.google.com/document/d/abc',
    'https://drive.google.com/x', 'https://team.slack.com/a', 'https://claude.ai/chat/1', 'https://my.sharepoint.com/x', 'https://nas.local/x', 'https://a b.com/', 'https://x.com/"onload', 'javascript:alert(1)', '', null,
    'https://' + 'a'.repeat(300) + '.com']) assert.strictEqual(L(bad), '', String(bad));
  const d = { role: 'own', own: 'My uncle, call 555-0100', status: '', from: '', to: '', source: 'https://docs.google.com/document/d/abc', note: '', counts: 'no' };
  assert.strictEqual(S(d), 'Nothing about the role becomes public. Only you see the role (a public one has letters only, up to 60) and the link.');
});

test('Z370 the leadership list: entered by Collin, in a part of its own, never in place of a filing', () => {
  const vm = require('vm');
  const sb = { console, Date, JSON, Math, Promise, setTimeout: () => 0, document: { getElementById: () => null }, fetch: async () => ({ ok: false }) };
  sb.window = sb; vm.createContext(sb); vm.runInContext(src('secfilings.js'), sb);
  const S = sb.SecFilings, at = '2026-12-30T20:00:00Z';
  const d = { cik: 912892, leadership: { people: { 'denise-maerker': { name: 'Denise Maerker', roles: [{ title: 'Director', kind: 'director', status: 'reported', source: 'Form 4', asOf: '2026-11-23' }] } }, changes: [] } };
  const dec = { decisions: { TV: { 'azcarraga-emilio': { answer: 'yes', name: 'Emilio Azcarraga', answeredAt: at, role: { title: 'Chairman', status: 'current', from: '1997', source: 'https://www.forbes.com/profile/x/', by: 'entered', at } },
    'denise-maerker': { answer: 'no', name: 'Denise Maerker', role: { title: 'CEO <i>', status: 'former', to: '2018', source: 'javascript:alert(1)', at } }, 'plain-yes': { answer: 'yes', name: 'Plain Yes' } }, XX: { a: { answer: 'yes', role: { title: 'CEO' } } } } };
  const log = [{ id: 'holder:TV:new-one', at, k: 'holder', t: 'TV', a: 'no', more: { role: 'Founder' }, ref: { names: ['New One'] } }, { id: 'holder:TV:undone-one', at, k: 'holder', t: 'TV', a: 'yes', more: { role: 'CFO' } },
    { id: 'holder:TV:undone-one', at: '2026-12-31T20:00:00Z', k: 'holder', t: 'TV', a: 'undo' }, { id: 'holder:TV:azcarraga-emilio', at, k: 'holder', t: 'TV', a: 'yes', more: { role: 'Chairman' } }, { id: 'holder:BIDU:x', at, k: 'holder', t: 'BIDU', a: 'yes', more: { role: 'CEO' } }];
  const rows = S._enteredRoles('TV', dec, log);
  assert.deepStrictEqual(JSON.parse(JSON.stringify(rows.map(r => [r.name, r.role.title, r.answer, !!r.waiting]))), [['Denise Maerker', 'CEO <i>', 'no', false], ['Emilio Azcarraga', 'Chairman', 'yes', false], ['New One', 'Founder', 'no', true]]);
  const h = S._leadersHtml('TV', d, null, rows), i = h.indexOf('PEOPLE'), j = h.indexOf('ENTERED BY COLLIN · NOT FROM A FILING');
  assert.ok(i > 0 && j > i, 'under the filings\' people');
  assert.ok(h.includes('entered by Collin 2026-12-30') && h.includes('href="https://www.forbes.com/profile/x/"') && h.includes('1997 → now') && h.includes('not counted in the management score'), h.slice(j));
  assert.ok(h.includes('CEO &lt;i&gt;') && !h.includes('javascript:') && h.includes('no source given') && h.includes("the filings' own record of this person is above") && h.includes('only on your device until the next SEC run'));
  assert.ok(/Denise Maerker<\/b>[^]*Director · [^]*reported/.test(h.slice(i, j)), 'the filing\'s own title is untouched');
  assert.strictEqual(S.ceoNow({ leadership: d.leadership }, 'Someone Else', '2026-12-30'), null, 'an entered CEO never names the page\'s CEO');
  assert.ok(!S._leadersHtml('TV', d, null, []).includes('ENTERED BY') && !S._leadersHtml('TV', d, null).includes('ENTERED BY'), 'nothing entered, nothing shown');
  assert.ok(src('secfilings.js').includes("J('data/sec/holders/decisions.json', 30)") && src('secfilings.js').includes('isOwnerDevice() === true && window.ReviewLog'), 'this device\'s own answers only for the owner');
  const ix = src('index.html');
  assert.ok(/<script src="datareview\.js\?v=20260615z\d+"><\/script>/.test(ix) && /<script src="secfilings\.js\?v=20260615z(370|3[89]\d|4\d\d)"><\/script>/.test(ix));
});

// ------------------------------------------------------------------------------------------------ Z376 ---
const Z376 = {
  adsk: { id: 'newticker:ADSK', type: 'dataCheck', feed: true, source: 'News', area: 'News', kind: 'newticker', sev: 'watch', ticker: 'ADSK', name: 'Autodesk, Inc.', exchange: 'Nasdaq', secType: 'Stock', mcap: 6.42e10, n: 2, book: 'TRAPP2-3',
    label: 'ADSK: add Autodesk, Inc. to the app? The news names this company, and no book has it', detail: 'Nasdaq stock, $64.2B. Named in 2 separate stories: "Autodesk (ADSK) <b>CEO</b>" (Simply Wall St.)',
    stories: [{ h: 'Autodesk (ADSK) <b>CEO</b> on AI', u: 'https://example.com/a"b', s: 'Simply Wall St.', at: '2026-12-30T13:08:34', how: 'named' }, { h: 'Software rallies', u: 'https://example.com/2', s: 'Reuters', at: '2026-12-29T02:00:00', how: 'linked' }] },
  ctas: { id: 'newticker:CTAS', type: 'dataCheck', feed: true, source: 'News', area: 'News', kind: 'newticker', sev: 'watch', ticker: 'CTAS', name: 'Cintas Corporation', exchange: 'Nasdaq', secType: 'Stock', n: 1, book: 'TRAPP2-3',
    label: 'CTAS: add Cintas Corporation to the app?', detail: "x. The story doesn't write the company's name, so check that it means this one", stories: [{ h: 'Uniform maker jumps', u: 'javascript:alert(1)', s: 'X', at: '2026-12-30T13:08:34', how: 'tag', odd: true }] },
  ivvx: { id: 'newticker:IVVX', type: 'dataCheck', feed: true, source: 'News', area: 'News', kind: 'newticker', sev: 'watch', ticker: 'IVVX', name: 'iShares X ETF', exchange: 'NYSE Arca', secType: 'ETF', mcap: 5e9, n: 3, book: 'TRAPP2-3',
    label: 'IVVX: add iShares X ETF to the app?', detail: 'y', stories: [{ h: 'Funds', u: 'https://example.com/3', s: 'ETF.com', at: '2026-12-30T13:08:34', how: 'linked' }] },
};

test('Z376 a new ticker\'s card: the company, its size, how many stories, their links; one tap answers it and keeps the record', () => {
  const Z = Z376, d = reviewDevice({ queue: [Z.adsk, Z.ctas, Z.ivvx, Z369.person] }), N = d.NewTickers;
  let h = N.card(Z.adsk);
  assert.ok(h.includes('<b>ADSK</b> Autodesk, Inc.') && h.includes('Nasdaq · stock · $64.2B') && h.includes('Named in 2 separate stories. No book has it.') && h.includes('Accept puts it into TRAPP2-3 by itself.'), h);
  assert.ok(h.includes('Autodesk (ADSK) &lt;b&gt;CEO&lt;/b&gt; on AI') && !h.includes('<b>CEO') && !h.includes('a"b') && h.includes('href="https://example.com/2"') && h.includes('Reuters, Dec 28'), 'the evening before in New York: ' + h);
  assert.ok(h.includes("NewTickers.answer('newticker:ADSK','yes')") && h.includes('>✓ Accept<') && h.includes('>✕ Decline<') && !h.includes('Reviewed'));
  h = N.card(Z.ctas);
  assert.ok(!h.includes('javascript:') && h.includes('Named in 1 story.') && h.includes('check that it means this one'));
  assert.ok(N.card(Z.ivvx).includes('NYSE Arca · ETF · $5.0B') && N.card(Z.ivvx).includes('Yahoo links it to 3 separate stories, not named in the text'));
  assert.strictEqual(N.card(Object.assign({}, Z.adsk, { ticker: "A');alert(1)//" })), '');
  const v = reviewDevice({ queue: [Z.adsk, Z.ctas], owner: false }); v.DataReview.filter('news'); v.NewTickers.answer(Z.adsk.id, 'yes');
  h = v.DataReview.section([Z.adsk, Z.ctas]);
  assert.ok(h.includes('<b>ADSK</b>') && !h.includes('Accept') && !h.includes('Decline') && v.loadReviewQueue().length === 0, 'z393: a visitor\'s browser keeps no card, and one drawn has no button');
  // the hub: its own chip, beside the other questions, never a bare 'reviewed'
  const D = d.DataReview, all = [Z.adsk, Z.ctas, Z.ivvx, Z369.person];
  h = D.section(all);
  assert.ok(D.chips(all).includes('New tickers · 3') && !h.includes('Accept all') && !h.includes('Mark these'), 'no bulk press before the filter is on');
  D.filter('news'); h = D.section(all);
  assert.ok(h.includes('✓ Accept all 3') && h.includes('✕ Decline all 3') && !h.includes('DGX'));
  d.tick(); N.answer(Z.adsk.id, 'yes'); d.tick(); N.answer(Z.ctas.id, 'no'); N.answer('newticker:NOPE', 'yes'); N.answer(Z.ivvx.id, 'maybe');
  const r = d.loadReviewResolved();
  assert.deepStrictEqual(Object.keys(r).sort(), ['newticker:ADSK', 'newticker:ADSK#yes', 'newticker:CTAS', 'newticker:CTAS#no']);
  const log = d.log();
  assert.deepStrictEqual(log.map(x => [x.id, x.k, x.t, x.v, x.a, x.w]), [['newticker:ADSK', 'newticker', 'ADSK', 'yes', 'yes', 'Accepted, goes into TRAPP2-3 by itself'], ['newticker:CTAS', 'newticker', 'CTAS', 'no', 'no', 'Not for the app']]);
  assert.ok(log[0].q === Z.adsk.label && log[0].x.startsWith('Nasdaq stock, $64.2B'), 'what was asked and what the card showed');
  assert.strictEqual(d.ReviewLog.absorb(), 0, 'the #yes / #no beside the decision makes no second row');
  assert.deepStrictEqual([...d.loadReviewQueue()].map(x => x.id), [Z.ivvx.id, Z369.person.id]);
});

test('Z376 accept or decline all: one press, one record that lists them; the other questions stay', async () => {
  const Z = Z376, d = reviewDevice({ queue: [Z.adsk, Z.ctas, Z.ivvx, Z369.person] });
  d.tick(); d.appConfirm = async () => false; await d.NewTickers.answerAll('yes');
  assert.strictEqual(d.loadReviewQueue().length, 4, 'not confirmed: nothing answered');
  d.appConfirm = async t => { d.asked = t; return true; }; await d.NewTickers.answerAll('yes');
  assert.ok(/Accept all 3 new tickers\?/.test(d.asked) && /into the book of its sector by itself, at most 800 tickers a book/.test(d.asked) && /put it back under Answered/.test(d.asked), d.asked);
  assert.deepStrictEqual([...d.loadReviewQueue()].map(x => x.id), [Z369.person.id]);
  const l = d.log(), r = d.loadReviewResolved();
  assert.ok(l.length === 1 && l[0].how === 'bulk' && l[0].w === 'Accepted, goes into TRAPP2-3 by itself' && l[0].items.map(x => x.t).join() === 'ADSK,CTAS,IVVX', JSON.stringify(l));
  assert.ok(['ADSK', 'CTAS', 'IVVX'].every(t => r[`newticker:${t}`] && r[`newticker:${t}#yes`]) && d.ReviewLog.absorb() === 0);
});

test('Z407 an accepted ticker goes in by itself: the card follows it to its book, and is gone once the app has it; owner only', async () => {
  const at = '2026-12-30T18:30:00.000Z', later = '2026-12-31T19:00:00.000Z';                       // Wednesday 1:30 PM in New York; the device's clock says 2:00 PM
  const d = reviewDevice({ resolved: { 'newticker:ADSK': at, 'newticker:ADSK#yes': at, 'newticker:CTAS#yes': at, 'newticker:DKNG#yes': at, 'newticker:DKNG#no': later, 'newticker:ZZZ<b>#yes': at, 'holder:TSLA:elon-musk#yes': at } }), N = d.NewTickers;
  assert.deepStrictEqual(Array.from(N.accepted()), ['ADSK', 'CTAS'], 'a later no takes it off');
  const rec = { _schema: 'valuatio-ticker-decisions/v1', decisions: { ADSK: { answer: 'accepted', name: 'Autodesk, <b>Inc.', sector: 'Technology', book: 'TRAPP2-6', at }, SAIC: { answer: 'accepted', book: 'TRAPP2-6' } } };
  const lists = { 'TRAPP2-6': '# TRAPP2-6 Tracked Tickers\nABEV\nZVIA', 'TRAPP2-3': 'AAP\nZYXI\n' }, turn = async () => { for (let i = 0; i < 40; i++) await null; };
  d.urls = [];
  d.fetch = async u => { d.urls.push(u); const b = /TheMostLocal\/(TRAPP2[^/]*)\/main\/data\/tickers\.txt/.exec(u); return /decisions\.json/.test(u) ? { ok: true, status: 200, json: async () => rec } : { ok: !!(b && lists[b[1]]), status: 200, text: async () => lists[b[1]] }; };
  let h = N.toAdd();
  assert.ok(h.includes('Accepted · 2 on the way') && h.includes('<b style="color:var(--ink)">ADSK</b>') && h.includes('goes into the book of its sector') && /within the hour on a trading day, otherwise the next trading morning\. Nothing to paste\./.test(h) && !h.includes('<pre') && !h.includes('github.com'), h);
  await turn();
  const asked = () => d.urls.filter(u => /decisions\.json|tickers\.txt/.test(u)).length;
  assert.strictEqual(asked(), 7, 'the answers and the six lists: ' + d.urls.join(' ')); N.toAdd(); await turn(); assert.strictEqual(asked(), 7, 'once, not on every redraw');
  h = N.toAdd();
  assert.ok(h.includes('goes into TRAPP2-6') && h.includes('Autodesk, &lt;b&gt;Inc.') && h.includes('goes into the book of its sector'), h);
  // its line is in the list, the price isn't in the app yet; you pasted the other one yourself, into another book
  lists['TRAPP2-6'] += '\nADSK  # accepted in Review 2026-12-30 (z405)\n'; lists['TRAPP2-3'] += 'CTAS   # uniforms\n';
  d.tick(6 * 60000); N.toAdd(); await turn();
  assert.strictEqual(N.toAdd(), '', 'the app\'s own table isn\'t loaded: nothing to say yet');
  d.state.stockbook = { rows: [{ ticker: 'KO' }] }; h = N.toAdd();
  assert.ok(h.includes('Accepted · 2 in a list') && /ADSK<\/b> Autodesk[^<]* <span[^>]*>is in TRAPP2-6&#39;s list\. Its price comes|ADSK<\/b> Autodesk[^<]* <span[^>]*>is in TRAPP2-6's list\. Its price comes/.test(h) && /CTAS<\/b> <span[^>]*>is in TRAPP2-3's list/.test(h) && !h.includes('<pre'), h);
  d.state.stockbook = { rows: [{ ticker: 'ADSK' }, { ticker: 'CTAS' }] };
  assert.strictEqual(N.toAdd(), '', 'the app has them');
  d.state.stockbook = { rows: [{ ticker: 'KO' }] }; d.tick(80 * 3600000);
  assert.strictEqual(N.toAdd(), '', 'three days on, a listed one without a price is no news any more');
  d.state.stockbook = null; d.owner = false; const v = reviewDevice({ resolved: { 'newticker:ADSK#yes': at }, owner: false });
  assert.ok(N.toAdd() === '' && v.NewTickers.toAdd() === '', 'a visitor sees none of it');
  // answers from before the record existed, or from the other device: the right words
  const f = reviewDevice({ resolved: { 'newticker:ADSK': at, 'newticker:ADSK#yes': at, 'newticker:CTAS': at, 'newticker:CTAS#no': at } }); f.ReviewLog.absorb();
  assert.deepStrictEqual(f.log().map(x => [x.t, x.k, x.v, x.w]).sort(), [['ADSK', 'newticker', 'yes', 'Accepted'], ['CTAS', 'newticker', 'no', 'Not for the app']]);
  const ix = src('index.html');
  assert.ok(ix.search(/src="newtickers\.js\?v=20260615z(40[7-9]|4[1-9]\d|[5-9]\d\d)"/) > ix.search(/src="datareview\.js\?v=20260615z(376|39\d|4\d\d)"/) && /src="reviewlog\.js\?v=20260615z(376|3[89]\d|4\d\d)"/.test(ix));
});

test('Z407 one that did not go in after six hours of trading days comes with its line to paste, as before, in its own book\'s file', async () => {
  const at = '2026-12-30T18:30:00.000Z', turn = async () => { for (let i = 0; i < 40; i++) await null; };
  const make = (resolved, rec) => {
    const d = reviewDevice({ resolved }); d.marketHolidays = y => new Set(y === 2027 ? ['2027-01-01'] : []);
    d.fetch = async u => (/decisions\.json/.test(u) ? { ok: !!rec, status: rec ? 200 : 404, json: async () => ({ _schema: 'valuatio-ticker-decisions/v1', decisions: rec }) } : { ok: true, status: 200, text: async () => 'AAP\nZYXI\n' });
    return d;
  };
  const both = { 'newticker:ADSK#yes': at, 'newticker:CTAS#yes': at, 'newticker:SAIC#yes': at };
  const d = make(both, { ADSK: { answer: 'accepted', book: 'TRAPP2-6' }, CTAS: { answer: 'accepted', book: 'TRAPP2-5' }, SAIC: { answer: 'accepted' } }), N = d.NewTickers;
  assert.strictEqual(N.waited(at), 0); d.tick(5 * 3600000);                                          // 7 PM: five whole hours
  assert.strictEqual(N.waited(at), 5); N.toAdd(); await turn();
  assert.ok(N.toAdd().includes('3 on the way') && !N.toAdd().includes('<pre'));
  d.tick(12 * 3600000); assert.strictEqual(N.waited(at), 5, 'the night doesn\'t count');              // 7 AM on the 31st
  d.tick(3600000); N.toAdd(); await turn();
  let h = N.toAdd();
  assert.ok(h.includes('Accepted · 3 not in yet') && !h.includes('on the way'), h);
  assert.ok(/These haven't gone in by themselves yet\. You can paste the lines at the end of TRAPP2-6's tickers\.txt/.test(h) && h.includes('ADSK\nSAIC</pre>') && h.includes('https://github.com/TheMostLocal/TRAPP2-6/edit/main/data/tickers.txt') && h.includes("NewTickers.copy('TRAPP2-6')"), h);
  assert.ok(/This one hasn't gone in by itself yet\. You can paste the line at the end of TRAPP2-5's tickers\.txt/.test(h) && h.includes('>CTAS</pre>') && h.includes('https://github.com/TheMostLocal/TRAPP2-5/edit/main/data/tickers.txt'), h);
  assert.ok(N.copy('TRAPP2-6') === 'ADSK\nSAIC' && N.copy('TRAPP2-5') === 'CTAS' && N.copy('TRAPP2-4') === '' && N.copy() === 'ADSK\nSAIC');
  // a weekend and a holiday don't count: accepted on New Year's Eve at 5 PM, seen on Sunday evening
  const e = make({ 'newticker:ADSK#yes': '2026-12-31T22:00:00.000Z' }, null); e.tick(4.4 * 86400000);
  assert.strictEqual(new Date(e.Date.now()).toISOString().slice(0, 10), '2027-01-04'); assert.strictEqual(e.NewTickers.waited('2026-12-31T22:00:00.000Z'), 2);
  e.NewTickers.toAdd(); await turn(); assert.ok(e.NewTickers.toAdd().includes('1 on the way'));
  // nothing can be read: the way it was, with the line for the book new ones go to
  e.tick(86400000); const quiet = e.NewTickers; assert.ok(!e.NewTickers.toAdd().includes('<pre') || e.NewTickers.state.at > 0); await turn();
  h = quiet.toAdd(); assert.ok(h.includes('1 not in yet') && h.includes('>ADSK</pre>') && h.includes('/TRAPP2-6/edit/'), h);
  // before the first read it says nothing about old ones: most of them went in long ago
  const o = make({ 'newticker:ADSK#yes': '2026-11-02T15:00:00.000Z' }, { ADSK: { answer: 'accepted', book: 'TRAPP2-6', addedTo: 'TRAPP2-6', addedOn: '2026-11-02' } });
  assert.strictEqual(o.NewTickers.toAdd(), ''); await turn(); assert.strictEqual(o.NewTickers.toAdd(), ''); assert.deepStrictEqual(Array.from(o.NewTickers.accepted()), []);
});

test('Z407 a hundred accepted at once stay readable, and a wrong book name in the feed is never shown', () => {
  const at = '2026-12-30T18:30:00.000Z', ids = Array.from({ length: 30 }, (_, i) => `Q${String.fromCharCode(65 + i % 26)}${i > 25 ? 'X' : ''}`);
  const d = reviewDevice({ resolved: Object.fromEntries(ids.map(t => [`newticker:${t}#yes`, at])) }), h = d.NewTickers.toAdd();
  assert.ok(h.includes('30 on the way') && h.includes('and 18 more') && (h.match(/goes into the book of its sector/g) || []).length === 12);
  const bad = Object.assign({}, Z376.adsk, { book: 'TRAPP2-6"><img>', sector: 'Technology' }), c = d.NewTickers.card(bad);
  assert.ok(!c.includes('<img') && c.includes('Accept puts it into the book of its sector by itself.') && c.includes('$64.2B · Technology'), c);
  const e = reviewDevice({ queue: [bad] }); e.said = []; e.flashStatus = m => e.said.push(m); e.NewTickers.answer(bad.id, 'yes');
  assert.ok(e.said.join().includes('ADSK accepted. It goes into the book of its sector by itself') && e.log()[0].w === 'Accepted, goes into the book of its sector by itself');
  assert.ok(!reviewDevice({ owner: false }).NewTickers.card(Z376.adsk).includes('Accept puts'), 'a visitor has nothing to accept');
});

test('Z377 seven books: every list of the data repos names TRAPP2-5 and TRAPP2-6, and a stock that moved is found in its new book', () => {
  const BOOKS = ['TRAPP2', 'TRAPP2-1', 'TRAPP2-2', 'TRAPP2-3', 'TRAPP2-4', 'TRAPP2-5', 'TRAPP2-6'];
  let seen = 0;
  for (const f of ['app.js', 'charts.js', 'tachart.js']) {
    const lists = src(f).match(/\[(?:\s*'TRAPP2(?:-\d)?',?)+\s*\]/g) || [];
    for (const l of lists.filter(l => l.includes("'TRAPP2-4'"))) {   // z374's two archive lists leave TRAPP2-1 out (its files are on the laptop)
      seen++; assert.deepStrictEqual([...new Set(['TRAPP2-1', ...l.match(/TRAPP2(?:-\d)?/g)])].sort(), BOOKS, `${f}: ${l}`);
    }
  }
  assert.strictEqual(seen, 10, 'the lists this test knows of: signals, sources, movers, history x2, tape, archive x2, charts, tachart');
  const fin = extract('_fetchBooksFinancials');
  for (const b of BOOKS) assert.ok(fin.includes(`'/${b}/main/data/'`), 'financials: ' + b);
  // a browser that remembers the old book asks it first, then goes on to the new one
  const raw = 'https://raw.githubusercontent.com/TheMostLocal', old = `${raw}/TRAPP2-4/main/data/history/`;
  const { _histBases } = load(['_histBases', '_histBookGet'], { pre: "const HIST_BOOK_KEY = 'valuatio.histBook';", globals: {
    GH_RAW: raw, window: {}, FX_OFFICIAL_HIST: 'fx/', localStorage: { getItem: k => (k === 'valuatio.histBook' ? JSON.stringify({ GVA: old }) : null) } } });
  const order = _histBases('GVA', `${raw}/TRAPP2-1/main/data/history/`);
  assert.strictEqual(order[0], old);
  assert.ok(order.includes(`${raw}/TRAPP2-5/main/data/history/`) && order.includes(`${raw}/TRAPP2-6/main/data/history/`));
  assert.strictEqual(new Set(order).size, order.length, 'each once');
  assert.strictEqual(order.filter(b => !b.includes('/archive/')).length, 7);
});

// ------------------------------------------------------------------------------------------------ Z384 ---
// The undo. A device as reviewDevice() makes it, with app.js's own stores (overrides, article fixes, leadership) and the option
// actions behind the cards, then reviewundo.js on top, as index.html loads it.
function undoDevice(o = {}) {
  const d = reviewDevice(o), vm = require('vm'), app = src('app.js');
  const line = n => { const m = new RegExp(`\\nconst ${n} = [^\\n]*`).exec(app); if (!m) throw new Error('no const ' + n); return m[0].trim().replace(/^const /, 'var '); };
  const set = /\nconst VARIABLE_OVERRIDE_FIELDS = new Set\(\[[\s\S]*?\n\]\);/.exec(app)[0].trim().replace(/^const /, 'var ');
  const fns = ['loadOverrides', 'saveOverrides', 'setOverride', 'getOverride', 'clearOverrideField', '_overrideActive', '_normalizeOverride', 'isVariableField', 'loadArticleFixes', 'saveArticleFixes', 'setArticleFix', 'loadArticleStates', 'saveArticleStates',
    'slugifyName', 'loadLeadershipOverrides', 'saveLeadershipOverrides', 'deleteLeadershipPerson'].map(n => extract(n)).join('\n');
  const a = app.indexOf("  window.newsReportRemove = function"), b = app.indexOf('  // News fix approve = accept', a), from = app.indexOf('// Names removed by the human editor'); assert.ok(a > 0 && b > a && from > 0);
  const act = n => { const i = app.indexOf(`  window.${n} = function`), j = app.indexOf('\n  };', i); assert.ok(i > 0, n); return app.slice(i, j + 5); };
  vm.runInContext(['OVERRIDES_STORAGE', 'VARIABLE_OVERRIDE_DEFAULT_MS', 'ARTICLE_FIXES_KEY', 'ARTICLE_STATE_KEY', 'LEADERSHIP_OVERRIDES_KEY'].map(line).concat(set, fns, ['newsReportRemove', 'revertNewsFix', 'restoreNewsArticle', 'revertLeadershipEdit'].map(act)).join('\n'), d);
  d.tombs = []; d.recordXtrappTombstone = (...x) => d.tombs.push(x.join(':'));
  d.deletedTheses = []; d._thesisTombstone = id => d.deletedTheses.push(id); d.saveTheses = l => { d.savedTheses = JSON.parse(JSON.stringify(l)); };
  d.pushes = []; d._xtrappSoon = w => d.pushes.push(w); 
  vm.runInContext(src('reviewundo.js'), d);
  d.html = () => { d.bodyEl.innerHTML = ''; d.renderReviewHub(); return d.bodyEl.innerHTML; };
  d.q = () => [...d.loadReviewQueue()].map(x => x.id);
  d.at = id => d.ReviewLog.rows().find(r => r.id === id || (r.items || []).some(x => x.id === id)).at;
  d.shown = () => JSON.parse(JSON.stringify(d.ReviewLog.rows().map(r => [r.id, r.a || '', r.g || ''])));
  d.press = (word, id) => { const h = d.html(), m = [...h.matchAll(/<button[^>]* onclick="ReviewUndo\.(\w+)\(([^"]*)\)"[^>]*>([^<]*)</g)].find(x => x[3].startsWith(word) && x[2].includes(id)); if (!m) throw new Error(`no button "${word}" for ${id}`);
    const args = [...m[2].matchAll(/'([^']*)'/g)].map(x => x[1].replace(/&amp;/g, '&').replace(/&quot;/g, '"')); d.tick(); return d.ReviewUndo[m[1]](...args); };
  return d;
}
const plainCard = c => { const o = JSON.parse(JSON.stringify(c)); for (const k of ['feed', 'feedAt', 'queuedAt', 'back', '_dedupe']) delete o[k]; return o; };

test('Z384 an answer given by mistake goes back in Review: the same card on top, the answer no longer counts, and the next answer shows once', () => {
  const Z = Z369, d = undoDevice({ queue: [Z.person, Z.person2, Z.wrap] }); d.tick();
  d.DataReview.person(Z.person.id, 'same');
  d.ReviewLog.go('answered'); assert.ok(/Answered · <span id="rvl-n-answered">1</.test(d.html()) && /Change to different people</.test(d.html()) && /Put back in Review</.test(d.html()));
  d.press('Put back in Review', Z.person.id);
  assert.deepStrictEqual(d.q(), [Z.person.id, Z.person2.id, Z.wrap.id]); assert.deepStrictEqual(plainCard(d.loadReviewQueue()[0]), plainCard(Z.person), 'the card as it was');
  assert.ok(!Object.keys(d.loadReviewResolved()).some(k => k.startsWith(Z.person.id)) && !d.store['valuatio.reviewResolved.v1'].includes(Z.person.id), 'neither the decision nor #same is left');
  assert.ok(d.pushes.includes('review'));
  assert.ok(/↩ Put back[\s\S]*Back in Review, under To decide\.[\s\S]*Show it in Review</.test(d.html()), 'the row says so where it stood');
  d.ReviewLog.answer('all'); let h = d.html(); assert.ok(/Nothing answered/.test(h) && /Answered · <span id="rvl-n-answered">0</.test(h) && /Put back · 1</.test(h) && /All · 0</.test(h) && /Accepted · 0</.test(h), 'not counted as answered');
  d.ReviewLog.answer('back'); h = d.html(); assert.ok(/↩ Put back[\s\S]*Your answer was: <b[^>]*>Same person<[\s\S]*You put this back in Review on Dec 30, 2026/.test(h) && !/ReviewUndo\.(back|change)/.test(h.slice(h.indexOf('id="rvl-list"'))), 'once back, no button to press twice');
  d.ReviewLog.go('open'); h = d.html(); assert.ok(h.indexOf('PUT BACK FROM ANSWERED · 1') > 0 && h.indexOf('PUT BACK FROM ANSWERED') < h.indexOf(Z.person2.id) && (h.match(new RegExp(`data-rev="${Z.person.id.replace(/\+/g, '\\+')}"`, 'g')) || []).length === 1, 'on top of the data checks, once');
  d.tick(); d.DataReview.person(Z.person.id, 'different');
  assert.deepStrictEqual(d.q(), [Z.person2.id, Z.wrap.id]);
  const res = d.loadReviewResolved(); assert.ok(res[Z.person.id] && res[Z.person.id + '#different'] && !res[Z.person.id + '#same']);
  d.ReviewLog.go('answered'); d.ReviewLog.answer('all'); h = d.html(); assert.deepStrictEqual(d.shown(), [[Z.person.id, 'different', '']]);
  assert.ok(/Your answer: <b[^>]*>Different people<[\s\S]*Before that: Same person, Dec 30, 2026, 2:01 PM ET \(put back\)/.test(h) && !/Put back · /.test(h));
  assert.strictEqual(d.log().length, 3, 'the history only grows: answer, undo, answer');
});

test('Z384 Change answer: one tap where a question has two answers; any other opens the card again, a holder with the role as it was typed', () => {
  const Z = Z369, d = undoDevice({ queue: [Z.person, Z.holder, Z376.adsk, Z.disagree, Object.assign({}, Z.holder, { id: 'holder:TV:x', ticker: 'TV', name: 'X Y' })] }); d.tick();
  d.DataReview.person(Z.person.id, 'same'); d.tick(); d.DataReview.holder(Z.holder.id, 'no'); d.tick(); d.DataReview.filter('news'); d.NewTickers.answer(Z376.adsk.id, 'no'); d.DataReview.filter('all'); d.tick(); d.DataReview.useYahoo(Z.disagree.id); d.tick();
  d.DataReview.holder('holder:TV:x', 'yes', { role: 'Chairman', status: 'current', from: '1997', source: 'https://www.forbes.com/x/' });
  d.ReviewLog.go('answered');
  d.press('Change to different people', Z.person.id); d.press('Change to yes, has a role', Z.holder.id); d.press('Change to accepted', Z376.adsk.id);
  const res = d.loadReviewResolved(), keys = Object.keys(res).filter(k => k.includes('#')).sort();
  assert.deepStrictEqual(keys, ['holder:TSLA:elon-musk#yes', 'holder:TV:x#yes', 'newticker:ADSK#yes', Z.person.id + '#different'].sort()); assert.ok([Z.person.id, Z.holder.id, Z376.adsk.id].every(id => res[id]), 'still answered, so not asked again');
  assert.deepStrictEqual(d.q(), []); assert.deepStrictEqual(JSON.parse(JSON.stringify(d.NewTickers.accepted())), ['ADSK']);
  const now = d.log().slice(-3); assert.deepStrictEqual(now.map(r => [r.k, r.v, r.a, r.w]), [['person', 'no', 'different', 'Different people'], ['holder', 'yes', 'yes', 'Has a role'], ['newticker', 'yes', 'yes', 'Accepted, goes in TRAPP2-3']]);
  assert.ok(now[0].q === Z.person.label && now[0].ref.names.length === 2 && now[0].c, 'the new record is whole: it can be undone too');
  let h = d.html(); assert.ok(/Your answer: <b[^>]*>Has a role<[\s\S]*Before that: No role[\s\S]*Changed to yes, has a role\. The management score follows at the next SEC run/.test(h));
  const order = x => [...x.matchAll(/rvl-row" data-rvl="([^"]*)"/g)].map(m => m[1]).filter(id => [Z.person.id, Z.holder.id, Z.disagree.id].includes(id)); assert.deepStrictEqual(order(h), [Z.disagree.id, Z.holder.id, Z.person.id], 'a changed row stays where you pressed');
  d.ReviewLog.answer('all'); h = d.html(); assert.ok(!/rvl-now/.test(h)); assert.strictEqual(order(h)[2], Z.disagree.id, 'and moves to the top on the next look');
  d.press('Change to same person', Z.person.id); assert.ok(d.loadReviewResolved()[Z.person.id + '#same'] && !d.loadReviewResolved()[Z.person.id + '#different'], 'and back again');
  // no second answer to swap in: the card is open again, on To decide; what the answer changed is undone
  assert.ok(d.FinMerge.fixesFor('KO')['income|2025-12-31|revenue']);
  d.press('Change answer', Z.disagree.id); assert.deepStrictEqual(d.q(), [Z.disagree.id]); assert.strictEqual(d.ReviewLog.state.view, 'open'); assert.deepStrictEqual(JSON.parse(JSON.stringify(d.FinMerge.fixesFor('KO'))), {});
  d.ReviewLog.go('answered'); d.press('Change answer', 'holder:TV:x'); assert.deepStrictEqual(d.q(), ['holder:TV:x', Z.disagree.id]);
  const f = d.DataReview.state.roles['holder:TV:x']; assert.ok(f.role === 'Chairman' && f.status === 'current' && f.from === '1997' && f.source === 'https://www.forbes.com/x/' && f.counts === 'yes', JSON.stringify(f));
  assert.ok(/value="1997"/.test(d.html()), 'the form shows what was typed');
});

test('Z384 two devices: an undo on one takes the answer back on the other, whichever answered and whichever way it saves; an old copy can\'t bring it back', async () => {
  const Z = Z369;
  for (const push of ['pushXtrappToGitHub', '_ghCommit']) {
    const gh = {}, save = d => (push === '_ghCommit' ? d._ghCommit({ repo: 'XTRAPP', path: 'data/xtrapp_data.json', branch: 'main' }, d._buildXtrappPayload(), 'x') : d.pushXtrappToGitHub({ auto: true }));
    const A = undoDevice({ gh, queue: [Z.person, Z.news] }), B = undoDevice({ gh, queue: [Z.person] });
    A.tick(); A.DataReview.person(Z.person.id, 'same'); A.reviewNewsBad(Z.news.id); await save(A);
    B.tick(120000); B.load(); assert.deepStrictEqual(B.q(), [], push + ': B knows the answers');
    B.ReviewLog.go('answered'); B.press('Put back in Review', Z.person.id); B.press('Put back in Review', Z.news.id); assert.deepStrictEqual(B.q().sort(), [Z.news.id, Z.person.id].sort());
    await save(B);
    let file = JSON.parse(gh.text); assert.ok(!Object.keys(file.reviewResolved).length && file.reviewHistory.length === 4 && file.reviewQueue.map(x => x.id).sort().join() === [Z.news.id, Z.person.id].sort().join(), JSON.stringify(file.reviewResolved));
    assert.ok(A.loadReviewResolved()[Z.person.id]); A.tick(300000); A.load();
    assert.ok(!A.loadReviewResolved()[Z.person.id] && !A.loadReviewResolved()[Z.person.id + '#same'], 'A answered it, and lets go'); assert.deepStrictEqual(A.q().sort(), [Z.news.id, Z.person.id].sort());
    // A has not loaded since: its own push must not bring the answer back
    const old = undoDevice({ gh, resolved: { [Z.person.id]: '2026-12-30T19:01:00.000Z', [Z.person.id + '#same']: '2026-12-30T19:01:00.000Z', 'person:X:a+b': '2026-12-30T18:00:00.000Z' } }); await save(old);
    file = JSON.parse(gh.text); assert.deepStrictEqual(Object.keys(file.reviewResolved), ['person:X:a+b'], push); assert.strictEqual(old.loadReviewResolved()[Z.person.id], undefined);
    A.tick(); A.DataReview.person(Z.person.id, 'different'); await save(A); B.tick(900000); B.load();
    assert.ok(B.loadReviewResolved()[Z.person.id + '#different'] && !B.loadReviewResolved()[Z.person.id + '#same']); assert.deepStrictEqual(B.q(), [Z.news.id]);
    // B, which never saw a third device's answer, pushes: that answer stays in reviewResolved (it used to be dropped)
    const C = undoDevice({ gh, queue: [Z.holder] }); C.tick(960000); C.DataReview.holder(Z.holder.id, 'no'); await save(C); await save(B);
    file = JSON.parse(gh.text); assert.ok(file.reviewResolved[Z.holder.id] && file.reviewResolved[Z.holder.id + '#no'] && file.reviewResolved[Z.person.id + '#different'], Object.keys(file.reviewResolved).join());
  }
});

test('Z384 what an answer changed is undone, kind by kind; a value you changed again later stays', () => {
  const Z = Z369, back = (d, id) => { d.ReviewLog.go('answered'); d.tick(); const r = d.press('Put back in Review', id); d.told = d.html(); d.ReviewLog.go('open'); return r; }, live = (d, t) => JSON.parse(JSON.stringify(d.FinMerge.fixesFor(t)));
  let d = undoDevice({ queue: [Z.missing, Z.manual, Z.disagree2], inputs: { 'drv-fin_T_missing_77-1': '1.5B' } }); d.tick();
  // a card answered in parts: one part back leaves the other answers alone, and only its field is open again
  d.DataReview.suggested(Z.missing.id, 0); d.tick(); const first = d.log()[0].at;
  d.DataReview.na(Z.missing.id, 1); d.tick(); d.DataReview.na(Z.missing.id, 0);
  assert.strictEqual(Object.keys(live(d, 'T')).length, 3); assert.ok(d.loadReviewResolved()[Z.missing.id]);
  d.ReviewUndo.back(Z.missing.id, first); assert.deepStrictEqual(Object.keys(live(d, 'T')).sort(), ['income|2025-12-31|grossProfit', 'income|2025-12-31|sellingExpenses']);
  assert.deepStrictEqual(d.loadReviewQueue().find(x => x.id === Z.missing.id).fields.map(f => f.field), ['inventory']); assert.deepStrictEqual(d.shown().map(r => r[2]), ['', '', 'back']);
  back(d, Z.missing.id); assert.strictEqual(d.loadReviewQueue().find(x => x.id === Z.missing.id).fields.length, 2, 'the next one joins the open card');
  // yours against the SEC's: 'Use the SEC' puts yours back; 'Keep mine' changed nothing, so nothing moves
  d.FinMerge.setFix('AVGO', Z.manual.fixKey, { value: 5.1e10 }); d.tick(); d.DataReview.useSec(Z.manual.id); assert.deepStrictEqual(live(d, 'AVGO'), {}); back(d, Z.manual.id); assert.strictEqual(live(d, 'AVGO')[Z.manual.fixKey].value, 5.1e10);
  d.tick(); d.DataReview.done(Z.manual.id); back(d, Z.manual.id); assert.strictEqual(live(d, 'AVGO')[Z.manual.fixKey].value, 5.1e10);
  // changed again since: left alone, and it says so
  d.DataReview.useYahoo(Z.disagree2.id); d.tick(); d.FinMerge.setFix('PEP', 'income|2025-12-31|revenue', { value: 9.3e10 }); back(d, Z.disagree2.id); assert.strictEqual(live(d, 'PEP')['income|2025-12-31|revenue'].value, 9.3e10); assert.ok(/1 value you changed later stayed/.test(d.told));

  d = undoDevice({ queue: [Z.edit, Z.news, Z.news2, Z.news3, Z.fix], inputs: { 'newsfix-rev-news-1798650000001': 'f' } }); d.tick();
  d.setOverride('BRK-B', 'sector', 'Financials', { source: 'editor' }); d.reviewFieldEditReject(Z.edit.id); assert.strictEqual(d.getOverride('BRK-B', 'sector'), null); back(d, Z.edit.id); assert.strictEqual(d.getOverride('BRK-B', 'sector'), 'Financials');
  d.tick(); d.reviewFieldEditReject(Z.edit.id); d.tick(); d.setOverride('BRK-B', 'sector', 'Insurance', { source: 'editor' }); back(d, Z.edit.id); assert.strictEqual(d.getOverride('BRK-B', 'sector'), 'Insurance');
  d.reviewNewsBad(Z.news3.id); assert.strictEqual(d.loadArticleFixes()['https://x/3'].verdict, 'bad'); back(d, Z.news3.id); assert.ok(!d.loadArticleFixes()['https://x/3'] && d.tombs.includes('fix:https://x/3'), 'and its deletion travels');
  d.setArticleFix({ url: 'https://x/2' }, 'corrected', ['F'], { headline: 'Better' }); d.tick(); d.reviewNewsBad(Z.news2.id); back(d, Z.news2.id); assert.ok(d.loadArticleFixes()['https://x/2'].fixHeadline === 'Better' && d.loadArticleFixes()['https://x/2'].verdict === 'corrected', 'the fix the answer had replaced');
  d.reviewNewsConfirm(Z.news.id); d.tick(); d.setArticleFix({ url: 'https://x/1' }, 'corrected', ['MSFT']); back(d, Z.news.id); assert.deepStrictEqual([...d.loadArticleFixes()['https://x/1'].tickers], ['MSFT']); assert.ok(/you made to it later stayed/.test(d.told));
  d.setArticleFix({ url: 'https://x/9' }, 'corrected', ['GM']); d.tick(); d.reviewGenericOption(Z.fix.id, 1); assert.ok(!d.loadArticleFixes()['https://x/9']); back(d, Z.fix.id); assert.deepStrictEqual([...d.loadArticleFixes()['https://x/9'].tickers], ['GM']);
  assert.deepStrictEqual(d.loadReviewQueue().find(x => x.id === Z.fix.id).options, Z.fix.options, 'its buttons are back');

  const lead = { id: 'rev-leadershipEdit-1', type: 'leadershipEdit', key: 'ANF:Fran Horowitz', ticker: 'ANF', label: 'Leadership edit: Fran Horowitz', options: [{ label: 'Approve edit', action: 'approveLeadershipEdit' }, { label: 'Revert', action: 'revertLeadershipEdit' }] };
  const gone = { id: 'rev-newsRemoved-1', type: 'newsRemoved', key: 'https://x/7', label: 'Removed', options: [{ label: 'Restore', action: 'restoreNewsArticle' }] }, rep = { id: 'rev-newsReport-1', type: 'newsReport', key: 'https://x/6', label: 'Reported', options: [{ label: 'Remove', action: 'newsReportRemove' }] };
  d = undoDevice({ queue: [lead, gone, rep, Z.thesis, Z.thesis2, Z.thesis3] }); d.tick();
  d.saveLeadershipOverrides({ version: 1, people: { 'fran-horowitz': { slug: 'fran-horowitz', name: 'Fran Horowitz', positions: ['CEO'] } } }); d.reviewGenericOption(lead.id, 1); assert.deepStrictEqual(Object.keys(d.loadLeadershipOverrides().people), []);
  back(d, lead.id); assert.deepStrictEqual(d.loadLeadershipOverrides().people['fran-horowitz'].positions, ['CEO']);
  d.saveArticleStates({ 'https://x/7': { dismissed: true, ts: 1 } }); d.reviewGenericOption(gone.id, 0); back(d, gone.id); assert.ok(d.loadArticleStates()['https://x/7'].dismissed);
  d.reviewGenericOption(rep.id, 0); assert.strictEqual(d.loadArticleFixes()['https://x/6'].verdict, 'bad'); back(d, rep.id); assert.ok(!d.loadArticleFixes()['https://x/6']);
  d.state.probability.theses = [{ id: 't1', ticker: 'MU', direction: 'above', strike: 200 }, { id: 't2', ticker: 'MV', direction: 'above', strike: 50 }, { id: 't3', ticker: 'F', direction: 'above', strike: 9 }];
  d.reviewThesisFlip(Z.thesis.id); assert.strictEqual(d.state.probability.theses[0].direction, 'below'); back(d, Z.thesis.id); assert.strictEqual(d.state.probability.theses[0].direction, 'above');
  const q = d.loadReviewQueue(); q.find(x => x.id === Z.thesis2.id).thesis = { id: 't2', ticker: 'MV', direction: 'above', strike: 50, snapshots: [1, 2] }; d.store['valuatio.reviewQueue.v1'] = JSON.stringify(q);
  d.reviewThesisDelete(Z.thesis2.id); assert.deepStrictEqual(d.deletedTheses, ['t2']); back(d, Z.thesis2.id); const t = d.state.probability.theses.find(x => x.ticker === 'MV'); assert.ok(t && t.id !== 't2' && t.strike === 50, 'a deletion wins everywhere, so it returns under a new id');
  assert.strictEqual(d.loadReviewQueue().find(x => x.id === Z.thesis2.id).thesisId, t.id);
});

test('Z384 answered before the card was kept: a new ticker comes back from its id, a data check asks again, and one that can\'t come back has no button', () => {
  const at = '2026-12-30T18:00:00.000Z', ids = { 'person:DGX:davis+davis-james': 1, 'person:DGX:davis+davis-james#same': 1, 'holder:TV:slim-carlos': 1, 'holder:TV:slim-carlos#no': 1, 'newticker:CTAS': 1, 'newticker:CTAS#yes': 1, 'fin:T:missing:77': 1, 'wrap:stale-cpi:2026-12-20': 1, 'rev-news-1798650000000': 1 };
  const d = undoDevice({ resolved: Object.fromEntries(Object.keys(ids).map(k => [k, at])) }); d.ReviewLog.go('answered'); const h = d.html(), row = id => { const i = h.indexOf(`data-rvl="${id}"`), j = h.indexOf('rvl-row', i); return h.slice(i, j < 0 ? undefined : j); };
  assert.ok(/Change to different people/.test(row('person:DGX:davis+davis-james')) && /Change to yes, has a role/.test(row('holder:TV:slim-carlos')) && /Change to declined/.test(row('newticker:CTAS')));
  assert.ok(/Put back in Review</.test(row('fin:T:missing:77')) && !/Change/.test(row('fin:T:missing:77')) && /returns with the next data check/.test(row('fin:T:missing:77')));
  assert.ok(!/<button/.test(row('wrap:stale-cpi:2026-12-20')) && /That day&#39;s check is over|That day's check is over/.test(row('wrap:stale-cpi:2026-12-20')) && !/<button/.test(row('rev-news-1798650000000')) && /Missing: the question, your answer, a way back\./.test(row('rev-news-1798650000000')));
  d.press('Put back in Review', 'person:DGX'); d.press('Put back in Review', 'holder:TV'); d.press('Put back in Review', 'newticker:CTAS'); d.press('Put back in Review', 'fin:T');
  assert.deepStrictEqual(d.q(), ['newticker:CTAS'], 'z388: no card from an id, whose words are sorted A to Z: the next data check asks with the names as they are written'); assert.deepStrictEqual(Object.keys(d.loadReviewResolved()).sort(), ['rev-news-1798650000000', 'wrap:stale-cpi:2026-12-20']);
  d.ReviewLog.go('open'); const o = d.html(); assert.ok(!/Slim Carlos|Davis James/.test(h + o) && /returns with the next data check/.test(row('person:DGX:davis+davis-james')) && /sorted A to Z, not in the order they're written: davis · davis, james</.test(row('person:DGX:davis+davis-james')) && /NewTickers\.answer\('newticker:CTAS','yes'\)/.test(o), 'cards with their buttons');
  assert.strictEqual(d.ReviewLog.absorb(), 0, 'and no date-only row comes back');
  // a record z369 kept without the card: the fields it filled, open to fill again
  const e = undoDevice({ queue: [Object.assign({}, Z369.missing, { id: 'fin:T:missing:78' })] }); e.tick(); e.DataReview.suggested('fin:T:missing:78', 0); const l = e.log(); delete l[0].c; e.store['valuatio.reviewHistory.v1'] = JSON.stringify(l); e.store['valuatio.reviewQueue.v1'] = '[]';
  e.ReviewLog.go('answered'); e.press('Put back in Review', 'fin:T:missing:78'); assert.deepStrictEqual(e.loadReviewQueue()[0].fields.map(f => [f.stmt, f.period, f.field, f.label]), [['balanceQuarterly', '2026-09-30', 'inventory', 'Inventory']]); e.ReviewLog.go('open'); assert.ok(/id="drv-fin_T_missing_78-0"/.test(e.html()));
});

test('Z384 a feed built before the undo can\'t take the card away again; one built after it takes over', () => {
  const Z = Z369, d = undoDevice({ queue: [Z.person] }), feed = items => ({ generatedAt: '2026-12-30T19:30:00Z', items: JSON.parse(JSON.stringify(items)) }); d.tick();
  d.DataReview.person(Z.person.id, 'same'); d.ReviewLog.go('answered'); d.press('Put back in Review', Z.person.id); d.ReviewLog.go('open');
  d.DataReview.apply(feed([Z.wrap])); assert.ok(d.q().includes(Z.person.id));
  d.DataReview.apply(feed([Z.person, Z.wrap])); assert.strictEqual(d.q().filter(x => x === Z.person.id).length, 1);      // the feed on screen still has it: now its card
  d.DataReview.apply(feed([Z.wrap])); d.html(); assert.ok(d.q().includes(Z.person.id), 'a feed that was built from the old answer');
  d.DataReview.person(Z.person.id, 'different'); d.html(); assert.ok(!d.q().includes(Z.person.id), 'answered: it stays away');
  d.ReviewLog.go('answered'); d.press('Put back in Review', Z.person.id); d.ReviewLog.go('open'); d.DataReview.apply(feed([Z.person])); d.tick(3 * 864e5); d.DataReview.apply(feed([])); d.html(); assert.ok(!d.q().includes(Z.person.id), 'days later the feed decides');
});

test('Z384 a press over many items: one of them or all of them go back, the rest stay answered', async () => {
  const Z = Z369, lots = Array.from({ length: 40 }, (_, i) => Object.assign({}, Z376.adsk, { id: 'newticker:T' + i, ticker: 'T' + i, name: 'Company ' + i })), d = undoDevice({ queue: lots }); d.tick();
  d.DataReview.filter('news'); await d.NewTickers.answerAll('yes'); d.DataReview.filter('all'); assert.strictEqual(d.log().length, 1);
  d.ReviewLog.go('answered'); assert.ok(/Put all 40 back in Review/.test(d.html()));
  d.press('Put back in Review', 'newticker:T7'); assert.deepStrictEqual(d.q(), ['newticker:T7']); assert.strictEqual(d.loadReviewQueue()[0].name, 'Company 7');
  let h = d.html(); assert.ok(/Accepted · 39</.test(h) && /Put back · 1</.test(h) && /39 items of 40 in one press/.test(h) && !d.NewTickers.accepted().includes('T7') && d.NewTickers.accepted().length === 39);
  d.press('Change to declined', 'newticker:T8'); h = d.html(); assert.ok(/Accepted · 38</.test(h) && /Declined · 1</.test(h) && /Before that: Accepted, goes into TRAPP2-3 by itself/.test(h));
  await d.press('Put all 38', 'newticker:'); assert.ok(d.q().length === 39 && !d.q().includes('newticker:T8')); assert.deepStrictEqual(JSON.parse(JSON.stringify(d.NewTickers.accepted())), []);
  h = d.html(); assert.ok(/Accepted · 0</.test(h) && /Declined · 1</.test(h) && /Put back · 39</.test(h)); assert.strictEqual(d.log().length, 4);
  d.appConfirm = async () => false; await d.NewTickers.answerAll('no'); assert.strictEqual(d.q().length, 39);
});

test('Z384 a kind of data check that is newer than this file goes back as the card it was', () => {
  const co = k => ({ id: `${k}:EA:deal`, type: 'dataCheck', feed: true, source: 'Company events', area: 'Bot', kind: k, sev: 'watch', ticker: 'EA', label: 'EA is being bought', detail: 'cash, $210 a share' });
  for (const k of ['company', 'brandnew']) {
    const c = co(k), d = undoDevice({ queue: [c] }); d.tick(); d.DataReview.done(c.id); d.ReviewLog.go('answered'); d.press('Put back in Review', c.id);
    assert.deepStrictEqual(plainCard(d.loadReviewQueue()[0]), plainCard(c), k); d.ReviewLog.go('open'); assert.ok(/EA is being bought/.test(d.html()));
  }
});

test('Z384 the owner only: a visitor has no button, and calling the undo by hand does nothing', async () => {
  const Z = Z369, d = undoDevice({ queue: [Z.person, Z.wrap] }); d.tick(); d.DataReview.person(Z.person.id, 'same'); d.ReviewLog.go('answered'); assert.ok(/ReviewUndo\./.test(d.html()));
  d.owner = false; const before = JSON.stringify(d.store), at = d.log()[0].at;
  d.ReviewUndo.back(Z.person.id, at); d.ReviewUndo.change(Z.person.id, at); await d.ReviewUndo.backAll(Z.person.id, at);
  assert.strictEqual(JSON.stringify(d.store), before); assert.ok(!/ReviewUndo|Put back|PUT BACK|rvl/.test(d.html()));
  d.owner = true; d.ReviewUndo.back(Z.person.id, '2026-01-01T00:00:00.000Z'); d.ReviewUndo.back('person:X:a+b', at); assert.strictEqual(JSON.stringify(d.store), before, 'nothing that is not on the list');
});

test('Z384 the kept cards stay small: a fixed room (z388: no longer only a month), dropped before any answer, the same whichever list is joined first', () => {
  const Z = Z369, d = undoDevice({}), L = d.ReviewLog, day = n => new Date(Date.parse('2026-12-30T19:00:00Z') - n * 864e5).toISOString(), rec = (i, n) => ({ id: 'person:T' + i + ':a+b', at: day(n), k: 'person', v: 'yes', a: 'same', w: 'Same person', q: 'q' + i, c: { detail: 'x'.repeat(2000) } });
  const a = Array.from({ length: 120 }, (_, i) => rec(i, i / 10)), b = Array.from({ length: 120 }, (_, i) => rec(i + 60, (i + 60) / 10)).concat(rec(999, 401));
  const one = L.merge(a, b), two = L.merge(b, a); assert.strictEqual(JSON.stringify(one), JSON.stringify(two)); assert.strictEqual(one.length, 181);
  assert.ok(!one[0].c && one[one.length - 1].c && one.filter(r => r.c).length < 150 && one.every(r => r.w === 'Same person')); assert.strictEqual(JSON.stringify(L.merge(one, a)), JSON.stringify(one), 'settled');
  L.save(one); assert.ok(d.store['valuatio.reviewHistory.v1'].length <= 300000 && L.load().every(r => r.q && !r.s), 'on the device the cards go first, the records stay whole');
  const big = Object.assign({}, Z.person, { detail: 'y'.repeat(4000) }), e = undoDevice({ queue: [big] }); e.tick(); e.DataReview.person(big.id, 'same'); assert.ok(!e.log()[0].c); e.ReviewLog.go('answered'); e.press('Put back in Review', big.id); assert.deepStrictEqual(e.q(), [big.id], 'too big to keep: rebuilt from its names');
});

test('Z384 the company page lets go of a role that was put back or changed before the next SEC run', () => {
  const sb = { window: {}, document: { readyState: 'loading', addEventListener() {} }, console, setTimeout: () => 0, localStorage: { getItem: () => null } };
  const vm = require('vm'); sb.window = sb; vm.createContext(sb); vm.runInContext(src('secfilings.js'), sb);
  const at = '2026-12-30T20:00:00Z', later = '2026-12-30T21:00:00Z', dec = { decisions: { TV: { x: { answer: 'yes', name: 'X', answeredAt: at, role: { title: 'Chairman', at } }, y: { answer: 'yes', name: 'Y', answeredAt: at, role: { title: 'CEO', at } } } } };
  const rows = log => JSON.parse(JSON.stringify(sb.SecFilings._enteredRoles('TV', dec, log).map(r => [r.name, r.role.title, !!r.waiting]))), rec = (a, t, more) => ({ id: 'holder:TV:x', k: 'holder', t: 'TV', a, at: t, more, ref: { names: ['X'] } });
  assert.deepStrictEqual(rows([rec('yes', at, { role: 'Chairman' })]), [['X', 'Chairman', false], ['Y', 'CEO', false]]);
  assert.deepStrictEqual(rows([rec('yes', at, { role: 'Chairman' }), rec('undo', later)]), [['Y', 'CEO', false]]); assert.deepStrictEqual(rows([rec('no', later)]), [['Y', 'CEO', false]]);
  assert.deepStrictEqual(rows([rec('yes', later, { role: 'Founder' })]), [['X', 'Founder', true], ['Y', 'CEO', false]]);
});

test('Z384 wiring - after what it wraps, the versions raised, nothing sent by the module itself', () => {
  const ix = src('index.html'), at = f => ix.indexOf(`src="${f}?v=`), s = src('reviewundo.js');
  assert.ok(['app.js', 'reviewlog.js', 'finmerge.js', 'datareview.js', 'newtickers.js'].every(f => at(f) > 0 && at(f) < at('reviewundo.js')));
  assert.ok(/<script src="reviewundo\.js\?v=20260615z(38[4-9]|39\d|[4-9]\d\d)"><\/script>/.test(ix) && /src="reviewlog\.js\?v=20260615z(38[4-9]|39\d|[4-9]\d\d)"/.test(ix) && /src="secfilings\.js\?v=20260615z(38[4-9]|39\d|[4-9]\d\d)"/.test(ix));
  for (const f of ['loadReviewResolved', '_xtKeepHistory', 'renderReviewHub', 'loadArticleFixes', 'loadLeadershipOverrides', '_thesesLive', 'setOverride']) assert.ok(new RegExp(`\\n(async )?function ${f}\\(`).test(src('app.js')) && s.includes(f), f);
  for (const f of ['revertLeadershipEdit', 'revertNewsFix', 'newsReportRemove', 'restoreNewsArticle']) assert.ok(src('app.js').includes(`window.${f} = function`) && s.includes(f + ':'), f);
  assert.ok(!/fetch\(|supabase|XMLHttp/i.test(s.replace(/^\s*\/\/.*$/gm, '')));
});

// ------------------------------------------------------------------------------------------------ Z393 ---
// The whole Review list: TRAPP2-ANALYTICS writes two files since z392 (open.json, errors first, and rest.json, every other card).
const feedCard = (i, o) => Object.assign({ id: `fin:T${i}:missing:1`, source: 'Financials audit', area: 'Financials', kind: 'missing', sev: 'watch', ticker: `T${i}`, label: `T${i}: 1 financial field missing`, detail: 'x'.repeat(600), fields: [{ stmt: 'income', period: '2025-12-31', field: 'revenue', label: 'Revenue' }] }, o);
function feedDevice(files, o) {                 // a device whose raw.githubusercontent holds these files
  const d = undoDevice(o), other = d.fetch;
  d.asked = [];
  d.fetch = async (u, x) => {
    const m = /data\/review\/(\w+)\.json/.exec(u);
    if (!m) return other(u, x);
    d.asked.push(m[1]);
    const f = files[m[1]];
    return f ? { ok: true, status: 200, json: async () => JSON.parse(JSON.stringify(f)) } : { ok: false, status: 404 };
  };
  d.stored = () => JSON.parse(d.store['valuatio.reviewQueue.v1'] || '[]');
  return d;
}
const feedFile = (items, o) => Object.assign({ _schema: 'valuatio-review-feed/v1', build: 'z392', generatedAt: '2026-12-30T18:00:00Z', items, counts: { open: items.length } }, o);

test('Z393 Review reads both files: every card, none twice, and this browser stores none of them', async () => {
  const first = Array.from({ length: 500 }, (_, i) => feedCard(i, i < 47 ? { sev: 'error' } : null)), rest = [feedCard(499)].concat(Array.from({ length: 434 }, (_, i) => feedCard(1000 + i)));
  const files = { open: feedFile(first, { counts: { open: 500, rest: 434 } }), rest: feedFile(rest, { held: { fin: [{ t: 'ZZ', n: 1, why: 'x' }] } }) };
  const d = feedDevice(files, { queue: [Z369.edit, feedCard(7, { feed: true }), feedCard(5000, { feed: true })] }), R = d.DataReview;      // an item of your own, and two cards an older version stored
  await R.sync(true);
  assert.deepStrictEqual(d.asked.sort(), ['open', 'rest']);
  assert.strictEqual(d.q().length, 935); assert.strictEqual(new Set(d.q()).size, 935);
  assert.ok(!d.q().includes('fin:T5000:missing:1'), 'cleared at the source: gone, and not marked as decided'); assert.deepStrictEqual(Object.keys(d.loadReviewResolved()), []);
  assert.deepStrictEqual(d.stored().map(x => x.id), [Z369.edit.id], 'only your own item is stored');
  assert.strictEqual(R.state.feed.held.fin[0].t, 'ZZ');
  // an answer on a card of the second file: decided, recorded whole, and nothing else moves
  d.tick(); R.done('fin:T1200:missing:1');
  assert.strictEqual(d.q().length, 934); assert.deepStrictEqual(Object.keys(d.loadReviewResolved()), ['fin:T1200:missing:1']);
  assert.ok(d.log()[0].q.startsWith('T1200') && d.stored().length === 1);
  await R.sync(true); assert.strictEqual(d.q().length, 934, 'the next read leaves it answered');
  // put back: it's in Review again, stored until the pipelines ask it themselves
  d.ReviewLog.go('answered'); d.press('Put back in Review', 'fin:T1200:missing:1');
  assert.ok(d.q()[0] === 'fin:T1200:missing:1' && d.q().length === 935 && d.stored().length === 2);
  await R.sync(true); d.html(); assert.ok(d.q().length === 935 && new Set(d.q()).size === 935 && d.stored().length === 2);
  files.rest.items = files.rest.items.filter(x => x.ticker !== 'T1200'); d.tick(3 * 864e5); await R.sync(true); d.html();
  assert.ok(!d.q().includes('fin:T1200:missing:1') && d.stored().length === 1, 'days later the source has cleared it: gone here too');
});

test('Z393 a value you entered leaves its card at once and stays away until the audit has read it; another device\'s items join without storing the feed', async () => {
  const two = feedCard(1, { fields: [{ stmt: 'income', period: '2025-12-31', field: 'revenue', label: 'Revenue' }, { stmt: 'income', period: '2025-12-31', field: 'grossProfit', label: 'Gross profit' }] });
  const d = feedDevice({ open: feedFile([two, feedCard(2)]) }, { inputs: { 'drv-fin_T1_missing_1-0': '32.2B' }, gh: { text: JSON.stringify({ reviewQueue: [Z369.edit] }), n: 1 } }), R = d.DataReview;
  await R.sync(true); assert.strictEqual(R.state.short, null, 'no second file yet, and none was promised: nothing to say');
  const left = () => { const c = [...d.loadReviewQueue()].find(x => x.ticker === 'T1'); return c && [...c.fields].map(f => f.field); };
  R.save(two.id); assert.deepStrictEqual(left(), ['grossProfit']);
  await R.sync(true); assert.deepStrictEqual(left(), ['grossProfit'], 'the feed still lists it: not asked again');
  d.load(); assert.deepStrictEqual(d.q().sort(), [Z369.edit.id, 'fin:T1:missing:1', 'fin:T2:missing:1'].sort()); assert.deepStrictEqual(d.stored().map(x => x.id), [Z369.edit.id]);
  d.tick(4 * 864e5); await R.sync(true); assert.deepStrictEqual(left(), ['revenue', 'grossProfit'], 'the audit still misses it days later: it shows again');
});

test('Z393 an edit made while more than 500 cards are open leaves every one of them open (a cut at 500 marked the rest as decided)', async () => {
  const d = feedDevice({ open: feedFile(Array.from({ length: 700 }, (_, i) => feedCard(i))) });
  await d.DataReview.sync(true);
  d.recordFieldEdit('GE', 'sector', 'Industrials', { queueReview: true, source: 'editor' });
  assert.deepStrictEqual(Object.keys(d.loadReviewResolved()), []);
  assert.strictEqual(d.q().filter(x => x.startsWith('fin:')).length, 700);
});

test('Z393 the second file is missing though the first one promises more: Review says so; a visitor\'s browser reads and keeps nothing', async () => {
  const d = feedDevice({ open: feedFile([feedCard(1)], { counts: { open: 1, rest: 247 } }) });
  await d.DataReview.sync(true);
  assert.ok(d.html().includes("247 more cards are in a second file that didn't load (404), so press Re-read"), d.html().slice(0, 1500));
  const v = feedDevice({ open: feedFile([feedCard(1)]) }, { owner: false, queue: [feedCard(3, { feed: true }), Z369.post] });
  assert.deepStrictEqual(v.stored().map(x => x.id), ['post-1'], 'what older versions stored is cleared');
  await v.DataReview.sync(true); v.html();
  assert.deepStrictEqual(v.asked, []); assert.deepStrictEqual(v.q(), ['post-1']);
});

// ------------------------------------------------------------------------------------------------ Z388 ---
// Answers that were saved without their question. A device as undoDevice() makes it plus reviewfind.js, and a GitHub that has a past:
// XTRAPP's file and the data checks' feed as they were at each save ({ at, cards }), read through its commits.
function findDevice(o = {}) {
  const d = undoDevice(o), vm = require('vm'), past = { XTRAPP: [], 'TRAPP2-ANALYTICS': [], rest: [], same: [], holders: [] }, was = d.fetch;
  d.past = past; d.asks = []; d.tombMap = {}; d.recordXtrappTombstone = (...x) => { d.tombs.push(x.join(':')); d.tombMap[x.join(':')] = d.Date.now(); }; d.loadXtrappTombstones = () => d.tombMap;
  d._gcXtrappTombstones = x => x; d.loadThesisTombstones = () => d.deadTheses; d.deadTheses = {}; d._thesisTombstone = id => { d.deadTheses[id] = new Date(d.Date.now()).toISOString(); }; d.postList = []; d.loadPosts = () => d.postList;
  d.acceptPost = (p, s) => d.postList.unshift({ text: p.text, sentiment: s, acceptedAt: new Date(d.Date.now()).toISOString() });
  d.fetch = async (u, x = {}) => {
    const m = /repos\/[^/]+\/([\w-]+)\/(commits|contents)(?:\/[^?]*)?\?(.*)$/.exec(u); if (!m || !/until|ref=/.test(m[3]) || (/ref=main/.test(m[3]) && !/decisions\.json/.test(u))) return was(u, x);
    if (/decisions\.json/.test(u)) { const j = (d.decided || {})[/holders/.test(u) ? 'holder' : 'person']; return j ? { ok: true, status: 200, json: async () => j } : { ok: false, status: 404 }; }
    if (d.offline) throw new Error('offline'); d.asks.push(`${m[1]} ${m[2]}`); const q = new URLSearchParams(m[3]), U = decodeURIComponent(u), list = /rest\.json/.test(U) ? past.rest : /same_person/.test(U) ? past.same : /sec\/holders/.test(U) ? past.holders : past[m[1]];
    if (m[1] === 'XTRAPP' && !(x.headers && x.headers.Authorization)) return { ok: false, status: 404 };
    const out = m[2] === 'commits' ? list.filter(c => Date.parse(c.at) <= Date.parse(q.get('until'))).sort((a, b) => (a.at < b.at ? 1 : -1)).slice(0, +q.get('per_page')).map(c => ({ sha: 'c' + c.at, commit: { committer: { date: c.at } } }))
      : (c => (m[1] === 'XTRAPP' ? { reviewQueue: c.cards } : { items: c.cards }))(list.find(c => 'c' + c.at === q.get('ref')));
    return { ok: true, status: 200, json: async () => JSON.parse(JSON.stringify(out)) };
  };
  d.saved = (repo, at, cards) => past[repo].push({ at, cards: JSON.parse(JSON.stringify(cards)) });
  // a tab opened before z369: the same buttons, no history - an answer leaves its id and a time
  d.oldTab = fn => { const L = d.ReviewLog; d.ReviewLog = undefined; try { return fn(); } finally { d.ReviewLog = L; } };
  vm.runInContext(src('reviewfind.js'), d);
  return d;
}
const text = h => h.replace(/<[^>]+>/g, ' ').replace(/&#39;/g, "'").replace(/&quot;/g, '"').replace(/&amp;/g, '&').replace(/\s+/g, ' ');
const FED = new Set(['person', 'name', 'holder', 'missing', 'manual', 'disagree', 'symbols', 'ledger', 'wrap', 'fin', 'newticker', 'company']);
// one card of every kind Review knows, and the press that answers it
const Z388 = (() => {
  const Z = Z369, on = (c, x) => Object.assign({}, c, x), dc = (kind, id, x) => on({ id, type: 'dataCheck', feed: true, kind, source: 'Market Wrap', ticker: 'T', label: `${kind} to look at`, detail: 'why it is here' }, x), opt = (a, b) => [{ label: 'Yes', action: a }, { label: 'No', action: b }];
  return {
    person: [Z.person, (d, c) => d.DataReview.person(c.id, 'same'), 'yes|Same person'], name: [{ id: 'name:ALXO:chen-yu', type: 'dataCheck', feed: true, source: 'SEC filings', area: 'Leadership', kind: 'name', sev: 'watch', ticker: 'ALXO', name: 'Chen Yu', label: "ALXO: which is the last name? 'Chen Yu'", choices: [{ last: 'yu', shows: 'Chen Yu' }, { last: 'chen', shows: 'Yu Chen' }] }, (d, c) => d.DataReview.name(c.id, 'last-chen'), 'yes|Last name Chen: Yu Chen'], holder: [Z.holder, (d, c) => d.DataReview.holder(c.id, 'no'), 'no|No role'],
    newticker: [Z376.adsk, (d, c) => d.NewTickers.answer(c.id, 'yes'), 'yes|Accepted'], missing: [on(Z.missing, { feed: true, fields: Z.missing.fields.slice(0, 1) }), (d, c) => d.DataReview.suggested(c.id, 0), 'yes|Used the suggested value'],
    manual: [on(Z.manual, { feed: true }), (d, c) => d.DataReview.useSec(c.id), "chg|Used the SEC's"], disagree: [on(Z.disagree, { feed: true }), (d, c) => d.DataReview.useYahoo(c.id), "chg|Used Yahoo's"],
    symbols: [dc('symbols', 'symbols:TRAPP2-2:01ab', { book: 'TRAPP2-2', lines: [{ line: 3, symbol: 'X', suggest: 'Y' }] }), (d, c) => d.DataReview.done(c.id), 'seen|Marked reviewed'], ledger: [dc('ledger', 'ledger:GE-2026-10-29-x'), (d, c) => d.DataReview.done(c.id), 'seen|Marked reviewed'],
    wrap: [Z.wrap, (d, c) => d.DataReview.done(c.id), 'seen|Marked reviewed'], fin: [dc('fin', 'fin:JNJ:stale:x', { source: 'Financials audit', area: 'Financials' }), (d, c) => d.DataReview.done(c.id), 'seen|Marked reviewed'], company: [dc('company', 'company:PXD:2026-05-03'), (d, c) => d.DataReview.done(c.id), 'seen|Marked reviewed'],
    xchk: [dc('xchk', 'xchk:MU:eps:2026-11-30', { feed: false, source: 'Your Google Sheet' }), (d, c) => d.DataReview.done(c.id), 'seen|Marked reviewed'],
    news: [Z.news2, (d, c) => d.reviewNewsFix(c.id), 'chg|Ticker fixed to F'], newsFix: [Z.fix, (d, c) => d.reviewGenericOption(c.id, 1), 'no|Revert'],
    newsRemoved: [{ id: 'rev-newsRemoved-1798650000011', type: 'newsRemoved', key: 'https://x/11', ticker: 'GM', label: 'Removed article (GM): GM', detail: 'Source: AP', options: opt('confirmNewsRemoval', 'restoreNewsArticle') }, (d, c) => d.reviewGenericOption(c.id, 0), 'yes|'],
    newsReport: [{ id: 'rev-newsReport-1798650000012', type: 'newsReport', key: 'https://x/12', ticker: 'GM', label: 'Reported article: GM', options: opt('newsReportKeep', 'newsReportRemove') }, (d, c) => d.reviewGenericOption(c.id, 1), 'no|'],
    leadershipEdit: [{ id: 'rev-leadershipEdit-1798650000013', type: 'leadershipEdit', key: 'GM:Mary Barra', ticker: 'GM', label: 'Leadership edit (GM): Mary Barra', options: opt('approveLeadershipEdit', 'revertLeadershipEdit') }, (d, c) => d.reviewGenericOption(c.id, 0), 'yes|'],
    thesis: [on(Z.thesis, { id: 'rev-thesis-1798650000014' }), (d, c) => d.reviewThesisFlip(c.id), 'chg|Direction flipped to below'], fieldEdit: [Z.edit, (d, c) => d.reviewFieldEditReject(c.id), 'no|Reverted to the source'],
    sentiment: [on(Z.post, { id: 'rev-sentiment-1798650000015' }), (d, c) => d.reviewConfirm(c.id, 'bearish'), 'chg|Bearish, where the model read bullish'], ticker: [on(Z.which, { id: 'rev-ticker-1798650000016', primaryTicker: 'META' }), (d, c) => d.reviewConfirm(c.id, 'bullish'), 'yes|Bullish'],
    grade: [Z.grade, (d, c) => d.reviewDismiss(c.id, 'ok'), 'yes|'],
  };
})();
function seed(d) {                             // what stands behind the cards: the article a fix is on, a person, a thesis, an edit, a value of yours
  d.saveArticleFixes({ 'https://x/9': { verdict: 'fixed', tickers: ['GM'], ts: Date.parse('2026-12-30T18:00:00Z') } }); d.saveArticleStates({ 'https://x/11': { status: 'dismissed', ts: 1 } });
  d.saveLeadershipOverrides({ people: { 'mary-barra': { slug: 'mary-barra', name: 'Mary Barra' } } }); d.state.probability.theses = [{ id: 't1', ticker: 'MU', strike: 200, direction: 'above', targetDate: '2027-06-30T00:00:00Z', sourceText: 'MU 200 by June', snapshots: [] }];
  d.setOverride('BRK-B', 'sector', 'Financials', { source: 'editor' }); d.FinMerge.setFix('AVGO', 'income|2026-10-31|revenue', { value: 5.1e10 });
}

test('Z388 answers of every kind given in an old tab come back whole: the question from the saved copies, the answer from what the press wrote, and a way back', async () => {
  const cards = Object.values(Z388).map(x => x[0]), d = findDevice({ queue: cards, inputs: { 'newsfix-rev-news-1798650000001': 'f' } }); seed(d);
  d.saved('XTRAPP', '2026-12-30T18:59:30Z', cards.filter(c => !c.feed)); d.saved('TRAPP2-ANALYTICS', '2026-12-30T18:45:00Z', cards.filter(c => c.feed));
  d.oldTab(() => { for (const [c, press] of Object.values(Z388)) { d.tick(); press(d, c); } }); d.tick();
  assert.strictEqual(d.log().length, 0, 'the old tab kept nothing but ids and times'); assert.strictEqual(d.loadReviewQueue().length, 0);
  d.ReviewLog.go('answered'); assert.strictEqual(d.log().filter(r => r.old).length, cards.length);
  assert.deepStrictEqual(JSON.parse(JSON.stringify(await d.ReviewFind.run())), { back: cards.length, not: 0 });
  assert.deepStrictEqual(d.asks.reduce((c, a) => Object.assign(c, { [a]: (c[a] || 0) + 1 }), {}), { 'XTRAPP commits': 1, 'XTRAPP contents': 1, 'TRAPP2-ANALYTICS commits': 1, 'TRAPP2-ANALYTICS contents': 1 }, 'one saved copy serves them all');
  const log = d.log(), GUESS = { newsRemoved: 'yes', newsReport: 'no', leadershipEdit: 'yes', grade: 'seen' };
  for (const [k, [c, , said]] of Object.entries(Z388)) {
    const r = log.find(x => x.id === c.id); assert.ok(r && r.k === k && !r.old && r.q && r.c && r.got, k);
    if (GUESS[k]) assert.strictEqual(r.v, GUESS[k], k); else assert.ok(`${r.v}|${r.w}`.startsWith(said), `${k}: ${r.v}|${r.w}`);
    assert.deepStrictEqual(plainCard(d.ReviewLog.card(r)), plainCard(k === 'newticker' ? Object.assign({}, c, { stories: c.stories.slice(0, 1) }) : c), k + ': the card as it was');
    assert.deepStrictEqual([...d.ReviewLog.lacks(r)], [], k);
  }
  assert.strictEqual(d.ReviewLog.faults().length, 0);
  const h = text(d.html()); assert.ok(h.includes(`${cards.length} older answers had been saved with only the time. ${cards.length} are back in full: `) && /1 News ticker/.test(h) && !/Answer not saved/.test(h) && /Your answer, worked out: The edit stayed \(approved or skipped\)/.test(h) && /News ticker · FORD/.test(h));
  // the news answer goes back: the ticker fix it made is gone, the question is open again
  assert.ok(d.loadArticleFixes()['https://x/2']); await d.press('Put back in Review', Z369.news2.id); assert.ok(!d.loadArticleFixes()['https://x/2'] && d.q()[0] === Z369.news2.id && d.tombs.includes('fix:https://x/2'));
  assert.strictEqual(await d.ReviewFind.run(), null, 'nothing left to look for: GitHub is not asked again'); assert.strictEqual(d.asks.length, 4);
});

test('Z388 a row in no saved copy says why and what to do; a news answer still comes back from its ticker fix, but never from a guess', async () => {
  const Z = Z369, late = Object.assign({}, Z.news, { id: 'rev-news-1798657215000' }), fp = Object.assign({}, Z.edit, { id: 'rev-fieldedit-GE-1798657215001', ticker: 'GE' }), d = findDevice({ queue: [late, fp, Z.news3] });
  d.saved('XTRAPP', '2026-12-30T18:59:30Z', [Z.news3]); d.tick();                                            // the other two were asked after the last save
  d.oldTab(() => { d.reviewNewsConfirm(late.id); d.tick(); d.reviewDismiss(fp.id, 'keep'); d.tick(); d.reviewDismiss(Z.news3.id); }); d.tick(); d.ReviewLog.go('answered');
  assert.ok(/3 answered items are missing the question, your answer or a way back/.test(text(d.ReviewLog.top())));
  assert.deepStrictEqual(JSON.parse(JSON.stringify(await d.ReviewFind.run())), { back: 2, not: 1 });
  const r = id => d.log().find(x => x.id === id); assert.deepStrictEqual([r(late.id).got.q, r(late.id).w, r(late.id).q, r(late.id).ref.article], ['fix', 'All correct: AAPL', 'Apple opens a store', 'https://x/1']);
  assert.deepStrictEqual([r(Z.news3.id).v, r(Z.news3.id).w, r(Z.news3.id).got.a], ['seen', 'Skipped', 'skip'], 'worked out: any other button would have saved a fix');
  const f = JSON.parse(JSON.stringify(d.ReviewLog.faults())); assert.deepStrictEqual(f.map(x => [x.id, x.kind, x.t, x.lacks.join(), x.why]), [[fp.id, 'Field edit', 'GE', 'the question,your answer,a way back', 'It was asked and answered between two saves, so no saved copy has the question.']]);
  d.ReviewLog.showFaults(); const h = d.html(); assert.ok(/To fix · 1/.test(h) && /ReviewFind\.again\(\)/.test(h) && /ReviewFind\.company\('GE'\)/.test(h) && (h.match(/rvl-row/g) || []).length === 1);
  d.ReviewLog.go('open'); assert.ok(/1 answered item is missing the question/.test(text(d.html())), 'and Review says so on top');
  assert.strictEqual(await d.ReviewFind.run(), null, 'not looked for again by itself'); d.saved('XTRAPP', '2026-12-30T19:00:59Z', [fp]); await d.ReviewFind.run(true); assert.ok(r(fp.id).c && !r(fp.id).miss, 'Look again finds what is there now');
  // checked by you: no fault any more, the record stays
  const e = findDevice({ queue: [fp] }); e.tick(); e.oldTab(() => e.reviewDismiss(fp.id)); e.ReviewLog.go('answered'); await e.ReviewFind.run(); assert.strictEqual(e.ReviewLog.faults().length, 1); e.ReviewFind.checked(fp.id, e.log()[0].at); assert.ok(!e.ReviewLog.faults().length && e.log().length === 1 && /You marked this as checked/.test(e.html()));
  // two fixes within the same second, no card: not matched
  const g = findDevice({ resolved: { 'rev-news-1798657215000': '2026-12-30T19:00:00.500Z' } }); g.saveArticleFixes({ a: { verdict: 'bad', tickers: [], headline: 'A', ts: Date.parse('2026-12-30T19:00:00.200Z') }, b: { verdict: 'fixed', tickers: ['B'], headline: 'B', ts: Date.parse('2026-12-30T19:00:00.400Z') } }); g.ReviewLog.go('answered'); await g.ReviewFind.run(); assert.ok(!g.log()[0].got && g.ReviewLog.faults().length === 1);
});

test('Z388 from now on: every kind of question Review knows keeps the question, the answer and a way back when it is answered', () => {
  const kinds = [...(/const KIND = \{([\s\S]*?)\};/.exec(src('reviewlog.js'))[1]).matchAll(/(\w+): ['"]/g)].map(m => m[1]).sort(); assert.deepStrictEqual(Object.keys(Z388).sort(), kinds, 'a new kind needs its line in this test');
  const cards = Object.values(Z388).map(x => x[0]), d = findDevice({ queue: cards, inputs: { 'newsfix-rev-news-1798650000001': 'f' } }); seed(d);
  for (const [c, press] of Object.values(Z388)) { d.tick(); press(d, c); }
  const log = d.log(); assert.strictEqual(log.length, cards.length);
  for (const [k, [c]] of Object.entries(Z388)) { const r = log.find(x => x.id === c.id); assert.ok(r.k === k && r.q && r.w && r.v && r.v !== 'none' && r.c && !r.old, k); assert.deepStrictEqual([...d.ReviewLog.lacks(r)], [], k); assert.strictEqual(d.ReviewUndo.way(r, r), 'now', k); }
  assert.deepStrictEqual([d.ReviewLog.faults().length, d.asks.length], [0, 0]); assert.ok(!/older answer|To fix/.test((d.ReviewLog.go('answered'), d.html())));
  // and if one ever doesn't, it shows
  d.ReviewLog.add({ id: 'post-9', k: 'sentiment', v: 'yes', a: 'bullish', w: 'Bullish' }); assert.deepStrictEqual(JSON.parse(JSON.stringify(d.ReviewLog.faults())).map(f => f.lacks[0]), ['the question']); assert.ok(/To fix · 1/.test(d.html()));
  d.owner = false; d.ReviewLog.go('open'); assert.ok(!d.ReviewLog.faults().length && !/rvl-|To fix/.test(d.html()), 'the owner only');
});

test('Z388 a data check that was in the feed\'s second file is found there', async () => {
  const Z = Z369, d = findDevice({ queue: [Z.person, Z.person2, Z.holder] }); d.saved('TRAPP2-ANALYTICS', '2026-12-30T18:45:00Z', [Z.person]); d.saved('rest', '2026-12-30T18:45:00Z', [Z.person2]); d.tick();
  d.oldTab(() => { d.DataReview.person(Z.person.id, 'same'); d.DataReview.person(Z.person2.id, 'different'); d.DataReview.holder(Z.holder.id, 'yes'); }); d.ReviewLog.go('answered'); assert.deepStrictEqual(JSON.parse(JSON.stringify(await d.ReviewFind.run())), { back: 2, not: 1 });
  const r = id => d.log().find(x => x.id === id); assert.deepStrictEqual([r(Z.person.id).q, r(Z.person2.id).q, r(Z.person2.id).w, r(Z.person2.id).got.q], [Z.person.label, Z.person2.label, 'Different people', 'feed']);
  assert.ok(r(Z.holder.id).miss && r(Z.holder.id).w === 'Has a role' && !r(Z.holder.id).q); assert.deepStrictEqual(JSON.parse(JSON.stringify(d.ReviewLog.faults())).map(f => [f.id, f.lacks.join()]), [[Z.holder.id, 'the names as the filings write them']], 'in no file: your answer shows, and the missing name is something to fix');
});

test('Z388 a name is never shown in the order of its id: the names, the roles and the reason come from the feed, from the SEC data\'s own lists, or from the answers kept there', async () => {
  const at = '2026-12-30T19:27:39.137Z', P = 'person:ULCC:stedke+stedke-trevor', P2 = 'person:DGX:davis+davis-james', H = 'holder:TV:azcarraga-emilio', H2 = 'holder:TV:slim-carlos', H3 = 'holder:TV:nobody', ids = { [P]: 'same', [P2]: 'different', [H]: 'yes', [H2]: 'no', [H3]: 'no' };
  const d = findDevice({ resolved: Object.fromEntries(Object.entries(ids).flatMap(([i, a]) => [[i, at], [`${i}#${a}`, at]])) }), role = (title, source, asOf) => ({ title, source, asOf, start: null, status: 'reported' });
  // z384 stored the id's order as if it were the name; that wording goes, on this device and from another one
  d.store['valuatio.reviewHistory.v1'] = JSON.stringify([{ id: P, at, k: 'person', t: 'ULCC', q: "ULCC: one person or two? Stedke and Stedke Trevor (the names as the item's id spells them)", old: 1, v: 'yes', a: 'same', w: 'Same person' }]);
  d.saved('same', '2026-12-30T12:23:19Z', [{ id: P, ticker: 'ULCC', a: { name: 'Stedke', roles: [role('Senior Vice President of Operations', '10-Q', '2026-08-07')] }, b: { name: 'Trevor J. Stedke', roles: [role('Sr. Vice President, Operations', 'Form 4', '2026-11-06')] }, why: 'one is written with the last name only', both: [] }]);
  d.saved('holders', '2026-12-30T12:23:19Z', [{ id: H, ticker: 'TV', name: 'Emilio Azcarraga', kind: '13D', date: '2026-06-03', pct: 22.3, basis: 'filing' }]);
  d.decided = { person: { decisions: { DGX: { 'davis+davis-james': { answer: 'different', names: ['J. E. Davis', 'James E. Davis'] } } } }, holder: { decisions: { TV: { nobody: { answer: 'no' } } }, earlier: [{ ticker: 'TV', key: 'slim-carlos', name: 'Carlos Slim', answer: 'yes' }] } };
  d.ReviewLog.go('answered'); let h = text(d.html()); assert.ok(!/Stedke Trevor|Slim Carlos/.test(h) && !d.log().some(x => x.q));
  assert.deepStrictEqual(JSON.parse(JSON.stringify(await d.ReviewFind.run())), { back: 4, not: 1 }); const r = id => d.log().find(x => x.id === id);
  assert.deepStrictEqual([P, P2, H, H2].map(i => [r(i).q, r(i).w, r(i).got.q]), [["ULCC: one person or two? 'Stedke' and 'Trevor J. Stedke'", 'Same person', 'sec'], ["DGX: one person or two? 'J. E. Davis' and 'James E. Davis'", 'Different people', 'decided'],
    ['Does Emilio Azcarraga have a role at TV, and what is it? (13D 2026-06-03, 22.3%, by the filing)', 'Has a role', 'sec'], ['Does Carlos Slim have a role at TV, and what is it?', 'No role', 'decided']]);
  h = text(d.html()); assert.ok(/'Stedke' - Senior Vice President of Operations \(10-Q, as of 2026-08-07\) · 'Trevor J\. Stedke' - Sr\. Vice President, Operations \(Form 4, as of 2026-11-06\)/.test(h) && /Why it was asked: one is written with the last name only\./.test(h) && /the names from the answers the SEC data keeps, your answer was kept/.test(h));
  assert.deepStrictEqual(JSON.parse(JSON.stringify(d.ReviewLog.faults())).map(f => [f.id, f.lacks.join()]), [[H3, 'the names as the filings write them']]); assert.ok(/The item's id only has the words of the name, sorted A to Z, not in the order they're written: nobody/.test(h));
  await d.press('Put back in Review', P); assert.deepStrictEqual([d.loadReviewQueue()[0].id, d.loadReviewQueue()[0].names], [P, ['Stedke', 'Trevor J. Stedke']]);
});

test('Z388 answers spread over months: what one go can\'t reach is looked for the next time, never called not found', async () => {
  const id = i => `person:T${i}:a+a-b`, at = i => new Date(Date.parse('2026-09-01T12:00:00Z') + i * 864e5).toISOString(), N = 50, d = findDevice({ resolved: Object.fromEntries(Array.from({ length: N }, (_, i) => [[id(i), at(i)], [id(i) + '#same', at(i)]]).flat()) });
  for (let i = -40; i < N; i++) d.saved('same', at(i - 0.5), Array.from({ length: N }, (_, j) => ({ id: id(j), ticker: 'T' + j, a: { name: 'A' }, b: { name: 'Bo A' }, why: 'x', both: [] })).slice(Math.max(0, i)));
  d.ReviewLog.go('answered'); const n = []; for (let i = 0; i < 4; i++) { d.asks.length = 0; const r = await d.ReviewFind.run(); if (!r) break; n.push([r.back, r.not]); assert.ok(d.asks.length <= 60); }
  assert.deepStrictEqual([n.reduce((s, x) => s + x[0], 0), n.reduce((s, x) => s + x[1], 0)], [N, 0]); assert.ok(d.log().every(r => /'A' and 'Bo A'/.test(r.q)));
});

test('Z388 an old tab on another device: its bare answers are made whole here, and its save can\'t drop the answers this device keeps', async () => {
  const Z = Z369, gh = {}, a = findDevice({ gh, queue: [Z.news, Z.news2, Z.person] }), b = findDevice({ gh, queue: [Z.news, Z.news2, Z.person] }); a.saved('XTRAPP', '2026-12-30T18:59:30Z', [Z.news, Z.news2]);
  a.tick(); a.reviewNewsConfirm(Z.news.id); await a.pushXtrappToGitHub({ auto: true });
  b.tick(120000); b.oldTab(() => b.reviewNewsBad(Z.news2.id)); const f = JSON.parse(gh.text); delete f.reviewHistory; Object.assign(f.reviewResolved, b.loadReviewResolved()); gh.text = JSON.stringify(f); gh.n++;   // what z368 wrote: no reviewHistory
  a.tick(240000); a.load(); a.saveArticleFixes(Object.assign(a.loadArticleFixes(), b.loadArticleFixes())); assert.deepStrictEqual(a.log().map(r => [r.id, !!r.old]), [[Z.news.id, false], [Z.news2.id, true]]);
  await a.ReviewFind.run(); assert.deepStrictEqual(a.log().map(r => r.w), ['All correct: AAPL', 'Bad article, hidden from future pulls']); await a.pushXtrappToGitHub({ auto: true });
  const c = findDevice({ gh }); c.load(); assert.deepStrictEqual(c.log().map(r => [r.q, r.v, !!r.c]), [['Apple opens a store', 'yes', true], ['Ford recalls trucks', 'no', true]], 'a third device has both, whole, without asking'); assert.strictEqual(c.asks.length, 0);
});

test('Z388 a card this device let go is fetched when you put it back; if it can\'t be read, nothing is changed and it says so', async () => {
  const Z = Z369, d = findDevice({ queue: [Z.edit, Z.post] }); d.saved('XTRAPP', '2026-12-30T18:59:30Z', [Z.edit, Z.post]); d.setOverride('BRK-B', 'sector', 'Financials', { source: 'editor' }); d.tick(); d.reviewFieldEditReject(Z.edit.id);
  const l = d.log(); delete l[0].c; d.store['valuatio.reviewHistory.v1'] = JSON.stringify(l); const r = d.log()[0]; assert.strictEqual(d.ReviewUndo.way(r, r), 'find'); assert.strictEqual(d.ReviewLog.faults().length, 0);
  d.offline = true; d.ReviewLog.go('answered'); await d.press('Put back in Review', Z.edit.id); assert.ok(/couldn't be read, so nothing was changed/.test(text(d.html())) && !d.getOverride('BRK-B', 'sector') && d.q().length === 1);
  d.offline = false; await d.press('Put back in Review', Z.edit.id); assert.deepStrictEqual([d.getOverride('BRK-B', 'sector').value || d.getOverride('BRK-B', 'sector'), d.q()[0]], ['Financials', Z.edit.id]);
});

test('Z388 a waiting question can\'t leave Review unanswered: one manual edit with over 500 waiting, and two cards made in the same millisecond', () => {
  const lots = Array.from({ length: 928 }, (_, i) => ({ id: 'rev-news-' + (1798650000000 + i), type: 'news', headline: 'h' + i, articleKey: 'https://y/' + i })), d = findDevice({ queue: lots }); d.recordFieldEdit('GE', 'ceo', 'Larry Culp', { oldValue: 'X' });
  assert.strictEqual(d.loadReviewQueue().length, 929); assert.deepStrictEqual([Object.keys(d.loadReviewResolved()).length, d.log().length], [0, 0]);
  const vm = require('vm'), e = findDevice({}); e.getArticleFix = () => null; vm.runInContext(['_reviewNewId', 'queueArticleForReview', 'queueArticlesForReview', 'flagForReview'].map(n => extract(n)).join('\n'), e);
  for (let i = 0; i < 3; i++) { e.queueArticleForReview({ url: 'https://z/' + i, headline: 'n' + i }); e.flagForReview('newsReport', { key: 'k' + i }); } const ids = e.loadReviewQueue().map(x => x.id); assert.ok(ids.length === 6 && new Set(ids).size === 6 && ids.every(i => /^rev-(news|newsReport)-\d{13}$/.test(i)));
  e.tick(); e.reviewNewsBad(ids.find(i => /news-/.test(i))); assert.strictEqual(e.loadReviewQueue().length, 5, 'one answer takes one card');
});

test('Z388 a tab older than the site says so in Review, the owner\'s only; GitHub refusing the token is said too', async () => {
  const d = findDevice({ queue: [Z369.news] }), page = v => `<script src="app.js?v=${v}"></script>\n<script src="reviewlog.js?v=${v}"></script>`; let live = 'z1', n = 0; const was = d.fetch; d.fetch = async (u, o) => (/^index\.html/.test(u) ? (n++, { ok: true, text: async () => page(live) }) : was(u, o));
  d.document.querySelectorAll = s => (s === 'script[src]' ? ['app.js?v=z1', 'reviewlog.js?v=z1', 'other.js?v=9'].map(x => ({ getAttribute: () => x })) : []); d.tick(1e6);
  assert.strictEqual(await d.ReviewFind.newer(), false); live = 'z2'; assert.strictEqual(await d.ReviewFind.newer(), false, 'at most every 15 minutes'); d.tick(1e6); assert.strictEqual(await d.ReviewFind.newer(), true); assert.strictEqual(n, 2);
  assert.ok(/A newer Valuatio is out\. Reload this tab/.test(d.html())); d.owner = false; assert.ok(!/newer Valuatio/.test(d.html()));
  const e = findDevice({ queue: [Z369.edit], token: '' }); e.tick(); e.oldTab(() => e.reviewDismiss(Z369.edit.id)); e.ReviewLog.go('answered'); await e.ReviewFind.run(); assert.ok(/no GitHub token/.test(e.html()) && !e.log()[0].miss, 'it stays to be looked for');
});

// ------------------------------------------------------------------------------------------------ z396 ---
// Collin 12-30: "I would rather this ask if he has a role in the company and what is it? This is too bland. 'Management' seems to not
// include a chairman or exec role." Same ids, same '#yes' / '#no', same score; TRAPP2-ANALYTICS people_review.py has the same list.
const KIDD = { id: 'holder:USBC:gregory-kidd-robert', type: 'dataCheck', feed: true, source: 'SEC filings', area: 'Leadership', kind: 'holder', sev: 'watch', ticker: 'USBC', name: 'Robert Gregory Kidd',
  form: '13D', date: '2025-09-19', acc: '0001161697-25-000327', pct: 92.18, label: 'USBC: is Robert Gregory Kidd management? (13D 2025-09-19, 92.2% of the shares)' };

test('Z396 the holder card asks what role the person has: the roles are on the card, one tap is still enough', () => {
  const h = holderHub({ queue: [KIDD] }), c = h.D.card(KIDD), txt = c.replace(/<[^>]*>/g, ' ');
  assert.ok(c.includes('Does Robert Gregory Kidd have a role at USBC, and what is it?'), c);
  assert.ok(!/management/i.test(txt.replace(/management score/g, '')), 'management only names the score: ' + txt);
  for (const r of ['Chairman', 'Executive chairman', 'Vice chairman', 'Lead independent director', 'Director', 'CEO', 'Co-CEO', 'CFO', 'COO', 'CTO (technology)', 'CIO (information)', 'Chief accounting officer', 'Chief legal officer', 'Chief commercial officer',
    'Chief compliance officer', 'Chief human resources officer', 'President', 'Executive vice president', 'Senior vice president', 'General counsel', 'Treasurer', 'Secretary', 'Chief of staff', 'Founder', 'Family member', 'Controlling holder', 'In your own words'])
    assert.ok(c.includes(`>${r}</option>`), r);
  assert.deepStrictEqual([...c.matchAll(/<optgroup label="([^"]*)"/g)].map(m => m[1]), ['The board', 'Chief officers', 'Executives', 'Ties to the company']);
  assert.deepStrictEqual([...c.matchAll(/<button[^>]*>([^<]*)</g)].map(m => m[1]), ['Yes, role not known', 'No role'], 'one tap answers it');
  assert.ok(c.includes('With a role now: the 92.2% counts as held by USBC&#39;s own officers and directors: +3 in USBC&#39;s management score from 1%, +6 from 5%.'), c);
  assert.ok(!Object.keys(h.D.state.roles).length, 'drawing 365 cards keeps nothing for the ones you never touched');
  h.D.holder(KIDD.id, 'yes');
  const r = h.log()[0]; assert.ok(h.resolved()[KIDD.id + '#yes'] && r.a === 'yes' && r.w === 'Has a role' && !r.more, JSON.stringify(r));
  assert.strictEqual(r.q, 'Does Robert Gregory Kidd have a role at USBC, and what is it? (13D 2025-09-19, 92.2% of the shares)', 'the history asks it the same way, also from a feed built before');
  assert.ok(/Has a role/.test(h.sb.flashed) && !/management(?! score)/i.test(h.sb.flashed), h.sb.flashed);
});

test('Z396 what counts in the score is as before: an office held now counts, a former one or a tie does not, a founder and your own words are asked', () => {
  const R = holderHub().D._role.ROLES, all = Object.keys(R), no = all.filter(r => R[r] === false), asks = all.filter(r => R[r] == null);
  assert.deepStrictEqual([all.length, no, asks], [36, ['Family member', 'Controlling holder'], ['Founder']]);
  for (const role of all.filter(r => R[r] === true)) for (const status of ['', 'current', 'former']) {
    const h = holderHub({ queue: [KIDD] }); h.D.role(KIDD.id, 'role', role); if (status) h.D.role(KIDD.id, 'status', status); h.D.saveRole(KIDD.id);
    assert.ok(h.resolved()[`${KIDD.id}#${status === 'former' ? 'no' : 'yes'}`] && h.log()[0].more.role === role, role + status);
  }
  const h = holderHub({ queue: [KIDD] }); h.D.role(KIDD.id, 'role', 'own'); h.D.role(KIDD.id, 'own', 'Senior adviser');
  assert.ok(h.D.card(KIDD).includes('Helps run it, or on the board now?')); h.D.saveRole(KIDD.id); assert.strictEqual(h.queue().length, 1);
  h.D.openRole(KIDD.id, false); assert.ok(h.D.card(KIDD).includes('Yes, role not known') && !h.D.state.roles[KIDD.id], 'Cancel brings back the one-tap answers');
});

test('Z396 answered before: the rows read the new question and answer, what is stored keeps its words and codes', () => {
  const at = m => `2026-12-30T19:0${m}:00.000Z`, q = (t, n) => `${t}: is ${n} management? (13D 2026-06-03, 9.4% of the shares)`;
  const log = [{ id: 'holder:TV:a-b', at: at(1), k: 'holder', t: 'TV', q: q('TV', 'A. B'), v: 'no', a: 'no', w: 'Outside holder' }, { id: 'holder:TV:a-b', at: at(2), k: 'holder', t: 'TV', q: q('TV', 'A. B'), v: 'yes', a: 'yes', w: 'Management', ref: { names: ['A. B'] } },
    { id: 'holder:BRK-B:c-d', at: at(3), k: 'holder', t: 'BRK-B', q: q('BRK-B', 'C. D'), v: 'no', a: 'no', w: 'Not counted as management', more: { role: 'CEO', status: 'former' } }, { id: 'person:TV:x+y', at: at(4), k: 'person', t: 'TV', q: "TV: one person or two? 'X' and 'Y'", v: 'yes', a: 'same', w: 'Same person' }];
  const d = undoDevice({ resolved: { 'holder:DELL:dell-michael': at(0), 'holder:DELL:dell-michael#no': at(0) } }); d.store['valuatio.reviewHistory.v1'] = JSON.stringify(log); d.ReviewLog.go('answered');
  const h = d.html(), row = id => { const i = h.indexOf(`data-rvl="${id}"`), j = h.indexOf('rvl-row', i); return h.slice(i, j < 0 ? undefined : j); }, said = id => /Your answer: <b[^>]*>([^<]*)</.exec(row(id))[1];
  assert.ok(row('holder:TV:a-b').includes('Does A. B have a role at TV, and what is it? (13D 2026-06-03, 9.4% of the shares)') && row('holder:TV:a-b').includes('Before that: No role'), row('holder:TV:a-b'));
  assert.ok(row('holder:BRK-B:c-d').includes('Does C. D have a role at BRK-B, and what is it?') && row('holder:BRK-B:c-d').includes('Role: CEO (former)'));
  assert.deepStrictEqual(['holder:TV:a-b', 'holder:BRK-B:c-d', 'holder:DELL:dell-michael', 'person:TV:x+y'].map(said), ['Has a role', 'Not counted in the score', 'No role', 'Same person']);
  const list = h.slice(h.indexOf('id="rvl-list"')); assert.ok(/Role at the company/.test(list) && !/management|outside holder/i.test(list.replace(/<[^>]*>/g, ' ')), list.replace(/<[^>]*>/g, ' '));
  assert.deepStrictEqual(d.log().filter(r => !r.old).map(r => [r.q, r.a, r.w]), log.map(r => [r.q, r.a, r.w]), 'nothing stored was rewritten');
  d.ReviewLog.search('has a role'); const s = d.html(); assert.ok(s.includes('data-rvl="holder:TV:a-b"') && !s.includes('data-rvl="holder:BRK-B:c-d"'), 'the search finds the words that are shown'); d.ReviewLog.search('');
  // changed or put back from an old row: the new record and the card ask it the new way, with the same codes
  d.press('Change to no role', 'holder:TV:a-b'); const n = d.log().filter(r => r.id === 'holder:TV:a-b').slice(-1)[0]; assert.deepStrictEqual([n.q, n.v, n.a, n.w], ['Does A. B have a role at TV, and what is it? (13D 2026-06-03, 9.4% of the shares)', 'no', 'no', 'No role']); assert.ok(d.loadReviewResolved()['holder:TV:a-b#no']);
  d.press('Put back in Review', 'holder:TV:a-b'); d.ReviewLog.go('open'); const o = d.html(); assert.ok(o.includes('Does A. B have a role at TV, and what is it?') && o.includes('>Yes, role not known<') && !/management\?/.test(o));
});

test('Z388 wiring - after reviewundo.js, the versions raised, and XTRAPP is only read', () => {
  const ix = src('index.html'), at = f => ix.indexOf(`src="${f}?v=`), s = src('reviewfind.js'), code = s.replace(/^\s*\/\/.*$/gm, '');
  assert.ok(at('reviewfind.js') > at('reviewundo.js') && at('reviewundo.js') > at('reviewlog.js')); for (const f of ['app', 'reviewlog', 'reviewundo', 'reviewfind']) assert.ok(new RegExp(`src="${f}\\.js\\?v=20260615z(38[89]|39\\d|[4-9]\\d\\d)"`).test(ix), f);
  assert.ok(!/method\s*:|PUT|POST|PATCH|DELETE/.test(code), 'only reads'); assert.ok((code.match(/\bfetch\(/g) || []).length === 3);
  for (const f of ['loadArticleFixes', 'loadXtrappTombstones', 'loadThesisTombstones', 'loadOverrides', 'loadPosts', 'getGitHubToken', 'openTickerInValuation']) assert.ok(new RegExp(`\\nfunction ${f}\\(`).test(src('app.js')) && s.includes(f), f);
});

// ------------------------------------------------------------------------------------------------ Z398 ---
// Review's counts (Collin's picture, 12-30: To decide 1,441, All 500, and 941 items in no category) and the admin page.
const catCounts = h => { const m = [.../id="drv-cats"[\s\S]*?<\/div>/.exec(h)[0].matchAll(/filter\('(\w+)'\)">([^<]*?) · ([\d,]+)</g)]; return Object.fromEntries(m.map(x => [x[1], +x[3].replace(/,/g, '')])); };
const guessCards = k => Array.from({ length: k }, (_, i) => Object.assign({}, [Z369.news, Z369.post, Z369.which, Z369.thesis, Z369.edit, Z369.fix, Z369.grade][i < 900 ? 0 : i % 7], { id: `rev-guess-${1798650000000 + i}`, articleKey: 'https://x/' + i }));

test('Z398 To decide, All and the categories: one number, every item in exactly one category - after an answer, a put-back, a filter and Show more', async () => {
  const kinds = [{ kind: 'holder', source: 'SEC filings', name: 'A B', pct: 9, fields: undefined }, { kind: 'person', source: 'SEC filings', names: ['A B', 'A C B'], fields: undefined }, { kind: 'newticker', source: 'News', name: 'New Co', fields: undefined }, { kind: 'ledger', source: 'Bot ledger audit', fields: undefined }, null, { kind: 'identity', fields: undefined }, { kind: 'something new', fields: undefined }];
  const items = Array.from({ length: 500 }, (_, i) => feedCard(i, kinds[i % kinds.length] && Object.assign({}, kinds[i % kinds.length], { id: kinds[i % kinds.length].kind === 'newticker' ? `newticker:T${i}` : `${kinds[i % kinds.length].kind}:T${i}:x` })));
  const d = feedDevice({ open: feedFile(items) }, { queue: guessCards(941) }), R = d.DataReview;
  await R.sync(true);
  const check = (want, why) => {
    const h = d.html(), c = catCounts(h), { all, ...rest } = c;
    assert.strictEqual(all, want, why); assert.strictEqual(+/id="rvl-n-open">([\d,]+)</.exec(h)[1].replace(/,/g, ''), want, why + ': To decide');
    assert.strictEqual(Object.values(rest).reduce((a, b) => a + b, 0), want, why + ': the categories add up ' + JSON.stringify(c)); assert.strictEqual(d.q().length, want, why);
    return { h, c };
  };
  let { h, c } = check(1441, 'at first');
  assert.ok(c.other > 60 && c.art >= 900 && c.role === 72 && c.person === 72 && c.news === 72, 'a kind nobody named yet is counted too: ' + JSON.stringify(c));
  assert.ok((h.match(/data-rev="/g) || []).length < 80, 'twenty of each at a time, not 1,441');
  // a category shows its own items, all of them reachable, and the other numbers stay
  for (const k of Object.keys(c).filter(k => k !== 'all')) {
    R.filter(k); const one = check(1441, k);
    assert.deepStrictEqual(one.c, c, k);
    for (let i = 0; i < 60; i++) { R.more(); R.moreP(); }
    const shown = (d.html().match(/class="company-card[^>]*data-rev="/g) || []).length;
    assert.strictEqual(shown, c[k], `${k}: every one of its items, no other's`);
  }
  R.filter('role'); R.holder('holder:T0:x', 'yes'); ({ c } = check(1440, 'after an answer')); assert.strictEqual(c.role, 71);
  R.filter('all'); d.ReviewLog.go('answered'); d.press('Put back in Review', 'holder:T0:x'); d.ReviewLog.go('open'); ({ c } = check(1441, 'after a put-back')); assert.strictEqual(c.role, 72);
  // the last item of a category answered while it is on: it stays, at 0
  const bots = c.bot; d.saveReviewQueue([...d.loadReviewQueue()].filter(q => R.catOf(q) !== 'bot')); R.filter('bot'); assert.strictEqual(check(1441 - bots, 'an emptied category').c.bot, 0);
});

test('Z398 one holder with two filings is one question: the newest filing asks it, whichever comes first, and the older stake stays on it', async () => {
  const h = (date, form, pct, t) => ({ id: `holder:${t}:prem-watsa`, type: 'dataCheck', area: 'Leadership', kind: 'holder', sev: 'watch', ticker: t, name: 'Prem Watsa', pct, form, date, label: `${t}: ${form}`, detail: '' });
  const d = feedDevice({ open: feedFile([h('2026-12-23', '13D', 11.491, 'UA'), h('2025-12-22', '13G', 7.09, 'UA'), h('2025-12-22', '13G', 7.09, 'UAA'), h('2026-12-23', '13D', 11.491, 'UAA'), h('2026-05-27', '13G', 10.4, 'PSBD'), h('2026-05-27', '13G', 10.4, 'PSBD')]) });
  await d.DataReview.sync(true);
  const q = JSON.parse(JSON.stringify(d.loadReviewQueue()));
  assert.deepStrictEqual(q.map(x => [x.ticker, x.form, x.pct, (x.older || []).map(o => o.pct)]), [['UA', '13D', 11.491, [7.09]], ['UAA', '13D', 11.491, [7.09]], ['PSBD', '13G', 10.4, []]]);
  assert.strictEqual(catCounts(d.html()).all, 3);
});

test('Z398 a bulk button covers what it says and no more, with a category on or off', async () => {
  const make = async () => { const d = feedDevice({ open: feedFile([feedCard(1), feedCard(2), feedCard(3, { id: 'holder:T3:x', kind: 'holder', source: 'SEC filings', name: 'A B', fields: undefined })]) }, { queue: [Z369.news, Z369.news2, Z369.thesis, Z369.post] }); await d.DataReview.sync(true); d.tick(); return d; };
  const num = (h, re) => +(re.exec(h) || [])[1];
  let d = await make(), said = ''; d.appConfirm = async m => { said = m; return true; };
  assert.strictEqual(num(d.html(), /Auto-approve all \((\d+)\)/), 4); assert.strictEqual(num(d.html(), /Mark these (\d+) data checks reviewed/), 2);
  d.DataReview.filter('art'); assert.strictEqual(num(d.html(), /Auto-approve these \((\d+)\)/), 2); assert.ok(!/data checks reviewed/.test(d.html()));
  await d.reviewAutoApproveAll(); assert.ok(/all 2 pending/.test(said), said);
  assert.deepStrictEqual(d.q().sort(), [Z369.thesis.id, Z369.post.id, 'fin:T1:missing:1', 'fin:T2:missing:1', 'holder:T3:x'].sort(), 'the two articles, nothing else');
  d = await make(); d.DataReview.filter('miss'); assert.ok(!/Auto-approve/.test(d.html()));
  await d.DataReview.doneShown(); assert.deepStrictEqual(d.q().sort(), [Z369.news.id, Z369.news2.id, Z369.thesis.id, Z369.post.id, 'holder:T3:x'].sort());
  d = await make(); await d.DataReview.doneShown(); assert.strictEqual(d.q().length, 5, 'with All on: the two data checks its label counts, not the 4 guesses, not the question');
  // what you put back is never swept up by the next bulk press
  d.ReviewLog.go('answered'); await d.ReviewUndo.back('fin:T1:missing:1', d.at('fin:T1:missing:1')); d.ReviewLog.go('open');
  assert.ok(!/data checks reviewed/.test(d.html())); await d.DataReview.doneShown(); assert.ok(d.q().includes('fin:T1:missing:1'));
});

const BAM = { id: 'fin:BAM:identity:2026-09-30', source: 'Financials audit', area: 'Financials', kind: 'identity', sev: 'error', ticker: 'BAM', co: 'Brookfield Asset Management Ltd.', period: '2026-09-30', label: 'BAM: assets 27,409,000,000 vs liabilities + equity 24,490,000,000 (5.1 % apart, 2026-09-30)', detail: "doesn't add up",
  filing: { form: '10-Q', filed: '2026-11-09', period: '2026-09-30', url: 'https://www.sec.gov/Archives/edgar/data/1937926/bam-20260930.htm' }, parts: [['Total assets', 27409e6, 'Assets'], ['Total liabilities', 12680e6, 'Liabilities'], ["Shareholders' equity", 11810e6, 'derived'], ['Total equity, minority interest included', 11810e6, 'x'], ['Temporary equity', 1529e6, 'y'], ["The filing's own total of liabilities and equity", 27409e6, 'z']] };
test('Z398 a balance sheet that does not add up is fixed on its card: the figures with their sources, saved like any fix, open until it balances, undone when put back', async () => {
  const inputs = {}, d = feedDevice({ open: feedFile([BAM]) }, { inputs }), R = d.DataReview, dom = 'drv-fin_BAM_identity_2026-09-30-';
  await R.sync(true); d.tick();
  let h = R.card(d.loadReviewQueue()[0]);
  assert.ok(h.includes('27.41B') && h.includes('>Assets<') && h.includes(`id="${dom}1"`) && h.includes('Assets less liabilities and equity: 1.39B (5.1% of assets)') && h.includes('Save figures'), h);
  inputs[dom + '1'] = '13.0B'; R.saveParts(BAM.id);
  const fix = k => { const x = d.FinMerge.loadFixes().BAM; return x && x[`balanceQuarterly|2026-09-30|${k}`]; };
  assert.ok(fix('totalLiabilities').value === 13e9 && d.q().includes(BAM.id), 'saved, and still open: 3.9% apart'); assert.ok(R.card(d.loadReviewQueue()[0]).includes('yours, entered in Review'));
  d.tick(); inputs[dom + '1'] = '14.07B'; R.saveParts(BAM.id);
  assert.ok(!d.q().includes(BAM.id) && fix('totalLiabilities').value === 14.07e9 && d.log().find(r => r.id === BAM.id && !r.left).w === 'Entered Total liabilities: 14.07B');
  d.ReviewLog.go('answered'); await d.ReviewUndo.back(BAM.id, d.at(BAM.id));
  assert.ok(d.q().includes(BAM.id) && fix('totalLiabilities').del, 'put back: the figure is taken back too');
});

function fixDevice(o = {}) {                     // the admin page on a device: the feed's two files, a wrap with these checks
  const d = feedDevice(o.files || {}, o), vm = require('vm');
  d.navigator = {}; d.ValuatioWrap = { checks: () => (d.owner ? o.checks || [] : []), missing: () => o.missing || [] };
  vm.runInContext(src('fixlist.js'), d);
  return d;
}
test('Z398 Needs fixing: every company in full, each row with what is wrong, how it gets fixed and by whom; every count is its list\'s length', async () => {
  const items = Array.from({ length: 32 }, (_, i) => feedCard(i, { sev: 'error', co: `Company ${i} Inc.`, mcap: 1e9 * (32 - i), fields: [{ stmt: 'incomeQuarterly', period: '2026-10-31', field: 'netIncome', label: 'net income', last: ['2026-08-01', 851299000] }, { stmt: 'incomeQuarterly', period: '2026-10-31', field: 'revenue', label: 'revenue' }] }))
    .concat(BAM, { id: 'fin:CVX:disagree:1', source: 'Financials audit', kind: 'disagree', sev: 'watch', ticker: 'CVX', co: 'Chevron Corporation', label: 'CVX: cash & equivalents - SEC 7,285,000,000 vs Yahoo 6,293,000,000 (13.6 % apart)', detail: "the page shows the SEC's figure (Cash).", stmt: 'balance', period: '2025-12-31', field: 'cash', values: { sec: 7285e6, yahoo: 6293e6 } },
      { id: 'symbols:TRAPP2:1', source: 'Symbol registry', kind: 'symbols', sev: 'watch', book: 'TRAPP2', label: '2 lines', lines: [{ line: 37, listed: 'SPX', why: "SPX isn't a symbol", suggest: 'change the line to ^GSPC' }, { line: 38, listed: 'VIX', why: "VIX isn't a symbol", suggest: 'change the line to ^VIX' }] },
      { id: 'wrap:macro.quad:2026-12-30', source: 'Market Wrap', area: 'Macro', kind: 'wrap', sev: 'error', check: 'macro.quad', session: '2026-12-30', label: 'No quad file' }, Object.assign({}, Z369.holder, { co: 'Tesla, Inc.' }));
  const held = { fin: [{ t: 'BMO', n: 'Bank of Montreal', why: "The company's own filing for this period isn't due yet.", fields: ['net income'] }], notPresented: [{ t: 'AEON', n: 'AEON Biopharma', fields: ['revenue'] }], listedDebt: [['AFGB', 'American Financial Group']], auditCut: 261, news: [['ZZZ', 'Zed Co', 3]] };
  const checks = [{ id: 'fin.missing', sev: 'error', area: 'Financials', title: '32 companies', review: 'fin' }, { id: 'macro.quad', sev: 'error', area: 'Macro', title: 'No quad file', review: 'wrap:macro.quad:2026-12-30' }, { id: 'quant.live', sev: 'watch', area: 'Quant', title: 'Quant live: no signal' }, { id: 'health', sev: 'ok', area: 'Inputs', title: 'fine' }, { id: 'app.x', sev: 'error', area: 'App', title: 'done', reviewed: '2026-12-30T10:00:00Z' }];
  const d = fixDevice({ files: { open: feedFile(items.slice(0, 20)), rest: feedFile(items.slice(20), { held }) }, checks, missing: ['data/fred/A.json', 'data/fred/B.json'], queue: [Z369.post] }), F = d.FixList;
  await d.DataReview.sync(true);
  const rows = [...F.rows()], of = g => rows.filter(r => r.g === g);
  assert.deepStrictEqual(Object.fromEntries([...new Set(rows.map(r => r.g))].map(g => [g, of(g).length])), { checks: 2, missing: 32, identity: 1, disagree: 1, symbols: 2, files: 2, holder: 1, guess: 1, held: 1, later: 1, uncut: 1, absent: 1, debt: 1 });
  assert.deepStrictEqual(of('checks').map(r => [r.say, r.who, r.card]), [['No quad file', 'laptop', 'wrap:macro.quad:2026-12-30'], ['Quant live: no signal', 'none', '']], 'a check that only counts the cards below is their list, one that is reviewed or fine is no row, and a check and its card are one row');
  for (let i = 0; i < 32; i++) assert.ok(of('missing').some(r => r.t === 'T' + i && r.co === `Company ${i} Inc.`), 'T' + i);
  assert.strictEqual(of('missing')[0].say, 'No net income or revenue for the quarter ending Oct 31, 2026.'); assert.deepStrictEqual([...of('missing')[0].nums[0]], ['Net income, last on file', 851299000, 'period ending Aug 1, 2026']);
  assert.strictEqual(of('identity')[0].say, 'Assets and liabilities plus equity are 5.1% apart on the balance sheet of Sep 30, 2026.'); assert.strictEqual(of('disagree')[0].say, 'Cash & equivalents, year ending Dec 31, 2025: 13.6% apart.');
  assert.ok(rows.every(r => r.say && ['you', 'run', 'laptop', 'build', 'none'].includes(r.who)), 'no row without words or without who');
  assert.ok(!rows.some(r => /[…—]|undefined|null|NaN|\+\d+ more/.test([r.say, r.why, r.how, ...(r.nums || []).flat()].join(' '))), JSON.stringify(rows.find(r => /[…—]|undefined|null|NaN/.test([r.say, r.why, r.how].join(' ')))));
  // the text holds every company, whatever is on screen; Copy report leaves the questions out by number and says where they are
  const txt = F.text(rows), rep = F.report();
  for (let i = 0; i < 32; i++) assert.ok(txt.includes(`T${i} · (Company ${i} Inc.)`) && rep.includes(`T${i} · (Company ${i} Inc.)`), 'T' + i);
  assert.ok(!/ more\b(?! (is|are|card|was))|…/.test(rep.replace(/One more card|261 more cards were/g, '')) && rep.includes('QUESTIONS IN REVIEW (2)') && rep.includes('data/fred/B.json') && rep.includes('BMO · (Bank of Montreal)'), rep);
  // search and the two filters
  F.state.q = 'chevron'; assert.deepStrictEqual([...F.found()].map(r => r.t), ['CVX']); F.state.q = '';
  F.filter('sev', 'error'); assert.strictEqual(F.found().length, 34); F.filter('who', 'laptop'); assert.deepStrictEqual([...F.found()].map(r => r.say), ['No quad file']);
  F.filter('who', 'laptop'); F.filter('sev', 'error'); assert.strictEqual(F.found().length, rows.length);
  assert.ok(/^EVERYTHING THAT NEEDS FIXING \(40; /.test(rep), 'errors, differences and what is worth a look; the 2 questions, 2 that wait and 3 that need nothing are not in it: ' + rep.slice(0, 80));
  // answered in its row: the row is gone, and nothing else
  d.tick(); d.DataReview.useYahoo('fin:CVX:disagree:1'); assert.ok(F.rows().length === rows.length - 1 && !F.rows().some(r => r.t === 'CVX'));
});

test('Z398 a check whose companies are not in the list says so, and that the next run brings them', async () => {
  const d = fixDevice({ files: { open: feedFile([feedCard(1, { kind: 'person', name: 'A B' })]) }, checks: [{ id: 'fin.missing', sev: 'error', area: 'Financials', title: '31 companies are missing a core figure', fix: 'Enter it in Review.', review: 'fin' }] });
  await d.DataReview.sync(true);
  const r = [...d.FixList.rows()].find(x => x.g === 'checks');
  assert.deepStrictEqual([r.sev, r.who], ['error', 'run']); assert.ok(/^None of its cards is in Review's list/.test(r.how), r.how);
});

test('Z398 a visitor: no page, no checks, no report, no list to read; the owner\'s words come back with the key', async () => {
  const files = { open: feedFile([BAM]) }, d = fixDevice({ files, checks: [{ id: 'macro.quad', sev: 'error', area: 'Macro', title: 'No quad file' }], owner: false });
  await d.DataReview.sync(true); d.FixList.go(); d.renderReviewHub();
  assert.ok(d.asked.length === 0 && !d.FixList.state.on && /This page is for the site's owner\./.test(d.bodyEl.innerHTML) && !/BAM|Needs fixing|To decide/.test(d.bodyEl.innerHTML)); assert.strictEqual(d.FixList.report(), '');
  d.owner = true; await d.DataReview.sync(true); assert.ok(d.FixList.rows().length === 2 && d.FixList.report().includes('Brookfield Asset Management Ltd.'));
  // the Market Wrap: its checks and its report are the owner's
  const vm = require('vm'), sb = { console, JSON, Math, Date, Number, String, Array, Object, Set, Map, Promise, Intl, isFinite, setTimeout: () => 0, setInterval: () => 0, navigator: {}, localStorage: { length: 0, key: () => null, getItem: () => null, setItem: () => {} }, isOwnerDevice: () => sb.on, on: false, fetched: [],
    document: { readyState: 'loading', addEventListener: () => {}, getElementById: () => null, querySelectorAll: () => [], hidden: false }, fetch: async u => { sb.fetched.push(u); return /wrap\/latest/.test(u) ? { ok: true, json: async () => ({ _schema: 'x', build: 'z392', generatedAt: '2026-12-30T21:00:00Z', session: { label: 'Dec 30', state: 'closed' }, checks: [{ id: 'fin.missing', sev: 'error', area: 'Financials', title: '32 companies are missing a core figure' }], review: { open: 5, reviewed: 1 }, periods: {} }) } : { ok: false }; } };
  sb.window = sb; vm.createContext(sb); vm.runInContext(src('wrap.js'), sb);
  const W = sb.ValuatioWrap; await W.read(true);
  assert.ok(W.checks().length === 0 && W.report() === '' && W.missing().length === 0 && sb.fetched.length === 1, 'a visitor reads the wrap itself and none of what the checks compare: ' + sb.fetched);
  sb.on = true; await W.read(true); assert.ok(W.checks().some(c => c.id === 'fin.missing') && /FRONTEND REPORT[\s\S]*32 companies are missing a core figure/.test(W.report()));
  sb.FixList = { report: () => 'EVERY COMPANY' }; assert.ok(W.report().includes('EVERY COMPANY'));
  const html = src('index.html'), css = /html:not\(\.is-owner\) \.owner-only \{ display: none !important; \}/;
  assert.ok(css.test(html) && ['data-tab="review"', 'id="home-health"', 'id="debug-log-toggle"', 'id="stockbook-diag-btn"', 'id="macro-verify-btn"'].every(x => new RegExp(`<[^>]*class="[^"]*owner-only[^"]*"[^>]*${x}`).test(html)));
  assert.ok(html.search(/src="fixlist\.js\?v=20260615z(398|4\d\d)"/) > Math.max(...['wrap.js', 'datareview.js', 'newtickers.js', 'reviewundo.js', 'reviewfind.js'].map(f => html.indexOf(`src="${f}?v=`))));
});

// ------------------------------------------------------------------------------------------------ z402 ---
// People's names (owner 12-30 16:16): a last name alone says so and takes 'Not specific enough'; a name no filing settles is asked; an answer given
// on an unclear card comes back once and counts until it is answered anew; a filing's 'Last First' shows first name first.
const STEDKE = { id: 'person:ULCC:stedke+stedke-trevor', type: 'dataCheck', feed: true, source: 'SEC filings', area: 'Leadership', kind: 'person', sev: 'watch', ticker: 'ULCC', label: "ULCC: one person or two? 'Stedke' and 'Trevor J. Stedke'",
  detail: "'Stedke' - Senior Vice President of Operations (10-Q) · 'Trevor J. Stedke' - Sr. Vice President, Operations (Form 4). Same person: that is settled.", names: ['Stedke', 'Trevor J. Stedke'], why: 'one is written with one word only', bare: true,
  notice: "Not specific enough to be sure: the 10-Q says only 'Stedke'. Counted as Trevor J. Stedke until you say otherwise: no one else on file at ULCC fits." };
const CHENYU = { id: 'name:ALXO:chen-yu', type: 'dataCheck', feed: true, source: 'SEC filings', area: 'Leadership', kind: 'name', sev: 'watch', ticker: 'ALXO', name: 'Chen Yu', label: "ALXO: which is the last name? 'Chen Yu'",
  detail: "Written 'Chen Yu' in a Form 144. Both words are used as first and as last names. Until you say, the name shows as filed.", choices: [{ last: 'yu', shows: 'Chen Yu' }, { last: 'chen', shows: 'Yu Chen' }] };

test('Z402 a last name alone: the card says so, takes "Not specific enough", and the Answered page shows it, changes it and puts it back', () => {
  const d = undoDevice({ queue: [STEDKE, Z369.person] }), R = d.DataReview, res = () => d.loadReviewResolved(), id = STEDKE.id;
  const h = R.card(STEDKE), plain = R.card(Z369.person);
  assert.ok(/class="drv-notice"[^>]*>Not specific enough to be sure: the 10-Q says only &#39;Stedke&#39;\. Counted as Trevor J\. Stedke/.test(h), h);
  assert.deepStrictEqual([...h.matchAll(/DataReview\.person\('[^']+','(\w+)'\)/g)].map(m => m[1]), ['same', 'different', 'vague']); assert.ok(/>Not specific enough<\/button>/.test(h) && !/ASKED AGAIN|✓ Reviewed/.test(h));
  assert.ok(!/vague|drv-notice/.test(plain), 'two full names: two answers, no notice');
  d.tick(); R.person(id, 'vague');
  assert.deepStrictEqual(Object.keys(res()).sort(), [id, id + '#vague']); assert.ok(!d.q().includes(id));
  const r = d.log().find(x => x.id === id); assert.deepStrictEqual([r.v, r.a, r.w, r.k, r.t, r.ref.names.join()], ['vague', 'vague', 'Not specific enough', 'person', 'ULCC', 'Stedke,Trevor J. Stedke']);
  d.ReviewLog.go('answered'); let a = d.html();
  assert.ok(/≈ Not specific enough/.test(a) && /Not specific enough · 1</.test(a) && /Change to same person/.test(a) && /Change to different people/.test(a) && !/Change to not specific/.test(a), a.slice(0, 900));
  d.press('Change to same person', id); assert.ok(res()[id + '#same'] && !res()[id + '#vague']);
  assert.ok(/Change to not specific enough/.test(a = d.html())); d.press('Change to not specific enough', id); assert.ok(res()[id + '#vague'] && !res()[id + '#same']);
  d.press('Put back in Review', id); assert.ok(!res()[id] && !res()[id + '#vague'] && d.q().includes(id)); d.ReviewLog.go('open'); assert.ok(/drv-notice/.test(d.html()), 'the card comes back with its notice');
  d.tick(); R.person(id, 'nonsense'); R.person(id, 'constructor'); assert.ok(d.q().includes(id));
  // a pair of full names has no third answer on the Answered page either
  R.person(Z369.person.id, 'same'); d.ReviewLog.go('answered'); const row = d.html().split('rvl-row').find(x => x.includes('person:DGX')); assert.ok(/Change to different people/.test(row) && !/not specific/i.test(row));
});

test('Z402 an answered card that is asked again: open until it has a newer answer, the old one counting; the history keeps both; a card answered once stays answered', () => {
  const t0 = '2026-12-30T18:27:39.137Z', id = STEDKE.id, back = Object.assign({}, STEDKE, { again: { answer: 'same', at: t0, why: "'Stedke' alone is not specific enough" } });
  const d = undoDevice({ resolved: { [id]: '2026-12-30T18:27:39.140Z', [id + '#same']: t0, [Z369.person.id]: t0, [Z369.person.id + '#same']: t0 } }), R = d.DataReview, res = () => d.loadReviewResolved();
  d.ReviewLog.add({ id, at: t0, k: 'person', t: 'ULCC', q: "ULCC: one person or two? 'Stedke' and 'Stedke Trevor'", v: 'yes', a: 'same', w: 'Same person', ref: { names: ['Stedke', 'Stedke Trevor'] } });
  R.apply({ generatedAt: '2026-12-30T18:59:00Z', items: [back, Z369.person] });
  assert.deepStrictEqual(d.q(), [id], 'asked again; the other answered card is not'); assert.ok(res()[id + '#same'], 'the old answer counts until then');
  assert.ok(/ASKED AGAIN/.test(R.card(back)));
  d.ReviewLog.go('answered'); assert.ok(/Asked again under To decide: &#39;Stedke&#39; alone is not specific enough\. This answer counts until you give a new one\./.test(d.html()));
  d.tick(); const n = d.log().length; R.person(id, 'same');
  assert.ok(!d.q().includes(id) && res()[id] > t0 && res()[id + '#same'] > t0 && d.log().length === n + 1);
  R.apply({ generatedAt: '2026-12-30T18:59:00Z', items: [back] }); assert.deepStrictEqual(d.q(), [], 'the same feed again: answered');
  d.ReviewLog.go('answered'); const h = d.html(); assert.ok(/Before that: Same person/.test(h) && !/Asked again under/.test(h), 'one row, the first answer under it');
  // another answer than before: the old code goes, here and in what a push sends
  const e = undoDevice({ resolved: { [id]: t0, [id + '#same']: t0 } }); e.DataReview.apply({ generatedAt: 'x', items: [back] }); e.tick(); e.DataReview.person(id, 'different');
  assert.deepStrictEqual(Object.keys(e.loadReviewResolved()).sort(), [id, id + '#different']);
  const sent = e.ReviewLog.settle({ [id]: t0, [id + '#same']: t0 }, e.log()); assert.deepStrictEqual(Object.keys(sent).sort(), [id, id + '#different'], 'an older XTRAPP file cannot bring the old one back');
});

test('Z402 which word is the last name: two readings and "Can\'t tell", saved by their code, changed and put back', () => {
  const two = { ...CHENYU, id: 'name:TV:azcarraga-de-emilio', ticker: 'TV', name: 'De Azcárraga Emilio', choices: [{ last: 'de azcarraga', shows: 'Emilio De Azcárraga' }, { last: 'emilio', shows: 'De Azcárraga Emilio' }] };
  const d = undoDevice({ queue: [CHENYU, two] }), R = d.DataReview, id = CHENYU.id, res = () => d.loadReviewResolved(), h = R.card(CHENYU);
  assert.deepStrictEqual([...h.matchAll(/DataReview\.name\('[^']+','([\w-]+)'\)"[^>]*>(.*?)<\/button>/g)].map(m => [m[1], text(m[2]).trim()]), [['last-yu', 'Chen Yu · last name Yu'], ['last-chen', 'Yu Chen · last name Chen'], ['unsure', "Can't tell"]]);
  assert.ok(!/✓ Reviewed/.test(h)); assert.deepStrictEqual([R.nameCode(two.choices[0]), R.lastIn(two.choices[1])], ['last-de-azcarraga', 'Emilio']);
  d.tick(); R.name(id, 'last-smith'); assert.ok(d.q().includes(id), 'only what the card offers');
  R.name(id, 'last-chen'); assert.deepStrictEqual(Object.keys(res()).sort(), [id, id + '#last-chen']);
  assert.deepStrictEqual((r => [r.v, r.a, r.w, r.k])(d.log().find(x => x.id === id)), ['yes', 'last-chen', 'Last name Chen: Yu Chen', 'name']);
  d.ReviewLog.go('answered'); assert.ok(/Change to last name Yu/.test(d.html()) && /Change to can&#39;t tell/.test(d.html()));
  d.press('Change to last name Yu', id); assert.deepStrictEqual(Object.keys(res()).sort(), [id, id + '#last-yu']);
  d.press('Change to can', id); assert.ok(res()[id + '#unsure'] && !res()[id + '#last-yu']); assert.ok(/• Reviewed</.test(d.html()) && !/Skipped/.test(d.html()), 'z403: a skip has its own name');
  d.press('Put back in Review', id); assert.ok(d.q().includes(id) && !Object.keys(res()).some(k => k.startsWith('name:ALXO')));
  // two devices: the newer code wins, and a bare id from an old tab reads as what it is
  const L = d.ReviewLog, at = i => `2026-12-30T20:0${i}:00.000Z`;
  assert.deepStrictEqual(Object.keys(L.settle({ [id]: at(1), [id + '#last-yu']: at(1) }, [{ id, at: at(2), k: 'name', v: 'yes', a: 'last-chen', w: 'x' }])).sort(), [id, id + '#last-chen']);
  const o = reviewDevice({ resolved: { 'name:X:chen-yu': at(1), 'name:X:chen-yu#last-chen': at(1), 'person:Y:a+a-b': at(1), 'person:Y:a+a-b#vague': at(1) } }); o.ReviewLog.absorb();
  assert.deepStrictEqual(o.log().map(r => [r.id, r.k, r.t, r.a, r.v, r.w]), [['name:X:chen-yu', 'name', 'X', 'last-chen', 'yes', 'Last name Chen'], ['person:Y:a+a-b', 'person', 'Y', 'vague', 'vague', 'Not specific enough']]);
});

test('Z402 the categories, Needs fixing and the holder card know them; a visitor sees names first name first and none of the notes', () => {
  const back = Object.assign({}, STEDKE, { again: { answer: 'same', at: '2026-12-30T18:00:00Z', why: "'Stedke' alone is not specific enough" } });
  const d = fixDevice({ queue: [back, CHENYU] }), rows = d.FixList.rows().filter(r => ['person', 'name'].includes(r.g));
  assert.deepStrictEqual(JSON.parse(JSON.stringify(rows.map(r => [r.g, r.sev, r.t]).sort())), [['name', 'ask', 'ALXO'], ['person', 'ask', 'ULCC']]);
  assert.ok(/^Asked again: 'Stedke' alone is not specific enough\. Not specific enough to be sure/.test(rows.find(r => r.g === 'person').why) && rows.find(r => r.g === 'name').say === 'Chen Yu or Yu Chen?');
  const chips = text(d.DataReview.chips(d.loadReviewQueue())); assert.ok(/All · 2/.test(chips) && /One person or two · 1/.test(chips) && /Which is the last name · 1/.test(chips), chips);
  assert.ok(/drv-notice"[^>]*>Likely on file already: Elon Musk, CEO/.test(d.DataReview.card(Object.assign({}, Z369.holder, { fits: [['Elon Musk', 'CEO']], notice: 'Likely on file already: Elon Musk, CEO (Form 4).' }))));
  const vm = require('vm'), sb = { console, JSON, Math, Date, Number, String, Array, Object, Set, Map, Promise, isFinite, setTimeout: () => 0, clearTimeout: () => {}, encodeURIComponent, document: { getElementById: () => null }, fetch: async () => ({ ok: false }), isOwnerDevice: () => sb.on, on: false };
  sb.window = sb; vm.createContext(sb); vm.runInContext(src('secfilings.js'), sb);
  const doc = { cik: 1, names: { shown: { 'Stedke Trevor J.': 'Trevor J. Stedke', 'STEDKE TREVOR J': 'Trevor J. Stedke' } }, form144: [{ seller: 'Stedke Trevor J.', filed: '2026-11-06', shares: 1, value: 2 }, { seller: 'Barry Biffle', filed: '2026-11-06' }],
    leadership: { changes: [], people: { 'stedke-trevor': { name: 'Trevor J. Stedke', roles: [{ title: 'SVP', status: 'reported', source: 'Form 4' }], assumed: [{ said: 'Stedke', in: ['10-Q'] }] }, 'chen-yu': { name: 'Chen Yu', order: 'unsure', roles: [{ title: 'Director', status: 'reported', source: 'Form 144' }] } } } };
  const card = sb.SecFilings.cardHtml('ULCC', doc); assert.ok(/<b>Trevor J\. Stedke<\/b>/.test(card) && /<b>Barry Biffle<\/b>/.test(card) && !/Stedke Trevor/.test(card));
  const see = () => sb.SecFilings._leadersHtml('ULCC', doc, null, []);
  assert.ok(/Trevor J\. Stedke/.test(see()) && !/secf-name/.test(see()), 'a visitor'); sb.on = true;
  assert.ok(/10-Q says only &#39;Stedke&#39;, counted as Trevor J\. Stedke because no one else here has that last name/.test(see()) && /No filing settles which word is the last name/.test(see()), see());
  const ix = src('index.html'); for (const f of ['reviewlog', 'datareview', 'reviewundo', 'reviewfind', 'fixlist', 'secfilings', 'marketextras', 'businessweb']) assert.ok(new RegExp(`src="${f}\\.js\\?v=20260615z(40[2-9]|4[1-9]\\d)"`).test(ix), f);
  assert.ok(/doc\.names \|\| \{\}\)\.shown/.test(src('marketextras.js')) && /doc\.names \|\| \{\}\)\.shown/.test(src('businessweb.js')));
});

// ------------------------------------------------------------------------------------------------ Z403 ---
// 'Skip' keeps an article away (12-30: 941 news cards waited, and each news load asked the skipped ones again).
function newsDevice(o = {}) {                    // a device with the app's own queueArticleForReview, and the owner's Skip button
  const d = findDevice(o); require('vm').runInContext(['articleKey', 'getArticleFix', '_reviewNewId', 'queueArticleForReview', 'queueArticlesForReview'].map(n => extract(n)).join('\n'), d);
  d.news = (...n) => { d.tick(); n.forEach(i => d.queueArticleForReview({ url: `https://news/${i}?utm=x`, headline: `Story ${i} about Acme`, source: 'Wire' })); return d.heads(); };
  d.heads = () => [...d.loadReviewQueue()].filter(x => x.type === 'news').map(x => x.headline.split(' ')[1]).sort().join();
  d.skip = i => { d.tick(); const c = d.loadReviewQueue().find(x => (x.headline || '').startsWith(`Story ${i} `)); d.reviewDismiss(c.id); return c.id; };
  return d;
}
test('Z403 a skipped article is not asked again by the next news loads; a new article about the same company is', () => {
  const d = newsDevice(); assert.strictEqual(d.news(1, 2, 3), '1,2,3');
  const id = d.skip(2); assert.strictEqual(d.heads(), '1,3');
  assert.strictEqual(d.news(1, 2, 3), '1,3', 'the next load'); d.tick(200 * 864e5); d.store['valuatio.reviewResolved.v1'] = '{}'; assert.strictEqual(d.news(1, 2, 3), '1,3', 'nor long after, when the 120-day list has let its id go');
  assert.strictEqual(d.news(4), '1,3,4', 'another article comes in');
  const r = d.log().filter(x => x.a === 'skip'); assert.deepStrictEqual([r.length, r[0].id, r[0].w, d.log().length], [1, id, 'Skipped', 1]);
  d.queueArticleForReview({ url: 'https://news/2?utm=x', headline: 'Story 2 about Acme' }, 'you'); assert.strictEqual(d.heads(), '1,2,3,4', 'sent to Review by hand: asked again');
});

test('Z403 a skip shows under Answered as Skipped, apart from what was reviewed; put back it is asked again, and a second skip holds', () => {
  const d = newsDevice({ queue: [Z369.wrap] }); d.news(1, 2); const id = d.skip(1); d.tick(); d.DataReview.done(Z369.wrap.id); assert.ok(/title="Keeps this article out of Review\. You can put it back from Answered\.">Skip</.test(d.html()));
  d.ReviewLog.go('answered'); const h = d.html(); assert.ok(/ReviewLog\.answer\('skip'\)">Skipped · 1</.test(h) && /ReviewLog\.answer\('seen'\)">Reviewed · 1</.test(h), h.slice(0, 3000));
  d.ReviewLog.answer('skip'); assert.ok(d.html().includes('Story 1 about Acme') && !d.html().includes(Z369.wrap.label));
  d.press('Put back in Review', id); assert.strictEqual(d.heads(), '1,2'); assert.strictEqual(d.news(1, 2), '1,2', 'once, not twice');
  d.skip(1); assert.strictEqual(d.news(1, 2), '2'); assert.strictEqual(d.log().filter(x => x.a === 'skip').length, 2);
});

test('Z403 two devices: a card the other one made before it heard of the skip goes there too, without a new answer; the skip is not undone by it', () => {
  const a = newsDevice(), b = newsDevice(); a.news(1, 2); a.skip(1); b.tick(60000); assert.strictEqual(b.news(1, 2), '1,2');
  b.ReviewLog.mergeIn(JSON.parse(JSON.stringify(a.log()))); assert.strictEqual(b.heads(), '2'); const n = b.log().length;
  b.skip(2); assert.strictEqual(b.heads(), ''); assert.strictEqual(b.log().length, n + 1, 'the hidden card left no row of its own'); assert.ok(!b.log().some(r => r.v === 'none'));
  assert.strictEqual(b.news(1, 2), '');
});

test('Z403 a skip still holds when its record was shortened to save space; every other card is untouched; a visitor has no skips', () => {
  const d = newsDevice(); d.news(1, 2); d.skip(1);
  const big = Array.from({ length: 1500 }, (_, i) => ({ id: 'rev-news-' + (1799000000000 + i), at: new Date(Date.parse('2027-01-05T00:00:00Z') + i * 1000).toISOString(), k: 'news', q: 'q'.repeat(200), x: 'x'.repeat(100), v: 'seen', a: 'skip', w: 'Skipped', ref: { article: 'https://old/' + i } }));
  d.ReviewLog.save(d.log().concat(big)); const r = d.log().find(x => x.q && x.q.startsWith('Story 1')); assert.ok(r.s === 1 && !r.ref && /^[0-9a-z]{8,12}$/.test(r.sk), JSON.stringify(r));
  assert.strictEqual(d.news(1, 2), '2'); assert.ok([0, 700, 1499].every(i => d.ReviewLog.skipped('https://old/' + i)) && !d.ReviewLog.skipped('https://old/1500')); assert.strictEqual(new Set(d.log().map(x => x.sk).filter(Boolean)).size, d.log().filter(x => x.sk).length, 'no two share a code');
  const lots = Array.from({ length: 941 }, (_, i) => ({ id: 'rev-news-' + (1798650000000 + i), type: 'news', headline: `Story ${i} about Acme`, articleKey: 'https://y/' + i })), e = newsDevice({ queue: lots }); e.skip(5);
  assert.strictEqual(e.loadReviewQueue().length, 940); assert.strictEqual(e.stored ? e.stored().length : JSON.parse(e.store['valuatio.reviewQueue.v1']).length, 940);
  e.isOwnerDevice = () => false; assert.strictEqual(e.ReviewLog.skipped('https://y/5'), false);
});

test('Z390 the Financials merge - a Yahoo sheet whose liabilities are its assets fills nothing (POSCO), a real one still does', () => {
  const fm = require(path.join(ROOT, 'finmerge.js'));
  const row = (tl, eq) => ({ balanceQuarterly: [{ date: '2026-09-30', totalAssets: 106093, totalLiabilities: tl, totalStockholdersEquity: eq }], currency: 'KRW', financialCurrency: 'KRW' });
  const bad = fm.merge(row(106093, 56158), null, {}).balanceQuarterly[0];
  assert.ok(bad.totalLiabilities == null && bad.totalAssets === 106093 && bad.totalStockholdersEquity === 56158 && !('totalLiabilities' in bad._src), JSON.stringify(bad));
  assert.strictEqual(fm.merge(row(45549, 57465), null, {}).balanceQuarterly[0].totalLiabilities, 45549);
  assert.strictEqual(fm.merge(row(106093, 0), null, {}).balanceQuarterly[0].totalLiabilities, 106093);   // all debt, no equity: possible
  const sec = { currency: 'USD', balanceQuarterly: [{ date: '2026-09-30', totalAssets: 17983, totalLiabilities: 12575 }] };
  const usd = Object.assign(row(17983, 5387), { currency: 'USD', financialCurrency: 'USD' }); usd.balanceQuarterly[0].totalAssets = 17983;
  assert.ok(!(fm.merge(usd, sec, {}).balanceQuarterly[0]._chk || {}).totalLiabilities, 'nor is the filing compared with it (First American)');
});

test('Z390 a history TRAPP2-1 does not list is not asked for there; no list yet, asked as before', async () => {
  const pre = "const GH_RAW = 'R'; const FX_OFFICIAL_HIST = 'R/TRAPP2-ANALYTICS/main/data/fx/history/'; const _histBookGet = () => null; const window = {};";
  const t21 = 'R/TRAPP2-1/main/data/history/', many = Array.from({ length: 60 }, (_, i) => 'T' + i);
  const list = new Set(many.concat(['000001.SS', 'KRW=X', '^GSPC', 'EWG']));
  const on = load(['_histBases', '_t21HasHistory'], { pre, globals: { state: { _t21History: list } } })._histBases;
  for (const t of ['KRWUSD=X', 'USDTWD=X', 'USDKRW=X', 'ADA-USD', 'EWU', 'PARA', 'KVUE']) assert.ok(!on(t).includes(t21), t);
  for (const t of ['KRW=X', '^GSPC', '000001.SS', 'EWG']) assert.ok(on(t).includes(t21), t);
  assert.ok(on('USDKRW=X')[0].includes('/fx/history/') && on('PARA')[0] === 'R/TRAPP2/main/data/history/' && on('PARA').some(x => x.includes('/archive/')));
  const off = load(['_histBases', '_t21HasHistory'], { pre, globals: { state: {} } })._histBases;
  assert.ok(off('EWU').includes(t21) && off('USDKRW=X')[0] === t21, 'no list on this visit: every book is asked');
  // the list is TRAPP2-1's own, whichever manifest the page registers last
  const st = { _historyManifest: {} }, files = u => ({ ok: true, json: async () => ({ tickers: /TRAPP2-1/.test(u) ? [...list] : many.concat(['AAPL']) }) });
  const { fetchHistoryManifest } = load(['fetchHistoryManifest'], { globals: { state: st, fetchWithBranchFallback: async u => files(u) } });
  await fetchHistoryManifest('https://raw.githubusercontent.com/TheMostLocal/TRAPP2-1/main/data/history_manifest.json');
  await fetchHistoryManifest('https://raw.githubusercontent.com/TheMostLocal/TRAPP2/main/data/history_manifest.json');
  assert.ok(st._t21History.has('KRW=X') && !st._t21History.has('AAPL'));
  // the sample file is looked for in history/ first, and Shanghai's index goes by the books' name
  const f = extract('fetchAnyDataSource'); assert.ok(f.indexOf('fetchPerTickerHistory(historySubdir') > 0 && f.indexOf('fetchPerTickerHistory(historySubdir') < f.indexOf('fetchPerTickerHistory(manifestDir'));
  const primed = /PRIMED_REFERENCE_TICKERS = \[[\s\S]*?\];/.exec(src('app.js'))[0]; assert.ok(primed.includes("'000001.SS'") && !primed.includes("'^SSEC'"));
});

// ------------------------------------------------------------------------------------------------ Z411 ---
// A news article put right (his FIX #1 of 12-30): newsfix.js over the real stores of app.js. The box itself is walked in a browser.
function noteDevice(o = {}) {
  const d = undoDevice(o), vm = require('vm');
  vm.runInContext(['getArticleFix', 'articleFixTickers', 'applyArticleFix', 'unapplyArticleFix'].map(n => extract(n)).join('\n'), d);
  d.asked = []; d.appConfirm = async (m, x) => { d.asked.push([m, x && x.title]); return d.sayNo !== true; };
  d.card = id => { const m = new RegExp(`<div class="company-card"[^>]*data-rev="${id}">[\\s\\S]*?(?=\\n    </div>)`).exec(d.html()); return m ? m[0] : ''; };
  return d;
}
const general = (i, x) => Object.assign({ id: `rev-news-${1798660000000 + i}`, type: 'news', headline: `Markets today ${i}`, matchedTicker: null, source: 'AP', articleKey: `https://g/${i}`, url: `https://g/${i}`, allTickers: ['IBM', 'MSFT'] }, x);

test('Z411 the main ticker: "All correct" keeps the one the card shows, a general story stays general, and what he confirmed before reads right too', () => {
  const d = noteDevice(), T = f => { const r = d.articleFixTickers(f); return [r.main, ...r.tickers].join(' '); };
  // the same cases as TRAPP2-ANALYTICS tests/test_fix_tickers.py
  assert.strictEqual(T({ verdict: 'confirmed', tickers: ['IBM', 'MSFT'], originalTicker: null }), ' IBM MSFT', 'a general story he confirmed before z411 is no IBM story');
  assert.strictEqual(T({ verdict: 'confirmed', tickers: ['AAPL', 'META'], originalTicker: 'AAPL' }), 'AAPL AAPL META');
  assert.strictEqual(T({ verdict: 'confirmed', tickers: ['META', 'ORCL'], originalTicker: 'ORCL' }), 'ORCL ORCL META');
  assert.strictEqual(T({ verdict: 'confirmed', tickers: ['TSM', 'NVDA'], originalTicker: null, main: 'TSM' }), 'TSM TSM NVDA');
  assert.strictEqual(T({ verdict: 'fixed', tickers: ['TSM', 'NVDA'], originalTicker: 'INTC' }), 'TSM TSM NVDA');
  assert.strictEqual(T({ verdict: 'noticker', tickers: ['XLK', 'XLV', 'XLI'] }), ' XLK XLV XLI');
  assert.strictEqual(T({ verdict: 'noticker', tickers: [] }), ''); assert.strictEqual(T({ verdict: 'confirmed', tickers: ['KO'] }), 'KO KO'); assert.strictEqual(T(null), '');
  // on an article, and off again: as the feed had it
  const a = { url: 'https://g/1', ticker: '', tickers: ['IBM', 'MSFT'], headline: 'Old', summary: 's', expandedSummary: 'x' }, was = JSON.stringify(a);
  d.setArticleFix(a, 'noticker', ['XLK'], { headline: 'New', impact: 'low', sentiment: 'bullish' }); assert.ok(d.applyArticleFix(a));
  assert.deepStrictEqual([a.ticker, [...a.tickers], a._noTicker, a.headline, a.impact, a.sentiment], ['', ['XLK'], true, 'New', 'low', 'bullish']);
  d.setArticleFix(a, 'fixed', ['TSM']); assert.strictEqual(d.loadArticleFixes()['https://g/1'].originalTicker, null, 'as the feed had it, not as the first fix left it');
  d.unapplyArticleFix(a); assert.strictEqual(JSON.stringify(a), was);
});

test('Z411 the box saves whatever is filled in: nothing, only other tickers, only a tone; a wrong symbol is named; the feed\'s own words are not kept as his', () => {
  const N = noteDevice().NewsFix, was = { ticker: '', tickers: ['MSFT', 'OPAI.PVT', '^GSPC'], headline: 'H', summary: 'S' };
  const now = o => Object.assign({ main: [], extra: [], headline: 'H', stats: '', summary: 'S', sent: null, imp: null }, o), B = (o, w) => JSON.parse(JSON.stringify(N.built(now(o), w || was)));
  let x = B({}); assert.deepStrictEqual([x.verdict, x.tickers, x.opts.headline, x.opts.summary, x.opts.sentiment, x.opts.impact, x.opts.stats], ['noticker', [], null, null, null, null, null], 'nothing at all');
  x = B({ extra: N.symbols('xlk, $xlv xli,xlk'), imp: 'low' }); assert.deepStrictEqual([x.verdict, x.tickers, x.opts.impact], ['noticker', ['XLK', 'XLV', 'XLI'], 'low'], 'his own example');
  x = B({ main: ['TSM', 'NVDA'], extra: ['TSM', 'AMD'], headline: 'Better', sent: 'bearish' }); assert.deepStrictEqual([x.verdict, x.tickers, x.opts.headline, x.opts.sentiment, x.opts.main], ['fixed', ['TSM', 'NVDA', 'AMD'], 'Better', 'bearish', null]);
  x = B({ main: ['AAPL'], extra: ['META'] }, { ticker: 'AAPL', tickers: ['AAPL', 'META'], headline: 'H', summary: 'S' }); assert.deepStrictEqual([x.verdict, x.opts.main], ['confirmed', 'AAPL'], 'saved unchanged = confirmed');
  assert.deepStrictEqual(B({ main: ['TSM!'], extra: ["A'); alert(1)//", 'BRK-B', '^GSPC', 'HG=F', 'OPAI.PVT'].flatMap(s => [...N.symbols(s)]) }).wrong, ['TSM!', "A')", 'ALERT(1)//'], 'nothing that is not a symbol reaches the page');
  assert.ok(!B({ main: ['BRK-B'], extra: ['^GSPC', 'HG=F', 'OPAI.PVT', '601012.SS'] }).wrong);
  assert.strictEqual(N.words({ verdict: 'noticker', tickers: ['XLK', 'XLV', 'XLI'], impact: 'low' }), 'no main ticker (general news) · also XLK, XLV, XLI · low impact');
  assert.strictEqual(N.words({ verdict: 'fixed', tickers: ['TSM', 'AMD'], sentiment: 'bullish', fixHeadline: 'H2', stats: 'EPS $1' }, { headline: 'H' }), 'TSM · also AMD · ▲ bullish · new headline · figures: EPS $1');
});

test('Z411 two steps on the card: the answer is shown and asked once more, a double tap is not a yes, a saved fix is never written over, and it can be taken back', async () => {
  const Z = Z369, g = general(1), d = noteDevice({ queue: [g, Z.news, Z.news2, Z.news3], inputs: { [`newsfix-${Z.news2.id}`]: ' tsm nvda ' } }), N = d.NewsFix, F = () => d.loadArticleFixes(), says = (id, re) => assert.ok(re.test(d.card(id).replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ')), `${id}: ${d.card(id).replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ')}`);
  d.tick(); says(g.id, /Matched to: — \(the feed names IBM, MSFT\).*✓ All correct.*Fix article.*ticker only.*Bad article.*Skip/);
  N.ask(g.id, 'correct'); says(g.id, /All correct: general news with no main ticker, also IBM, MSFT\. Are you sure\? ✓ Yes No, go back/);
  N.yes(g.id); assert.strictEqual(d.q().length, 4, 'the same tap twice'); N.no(g.id); says(g.id, /✓ All correct/); assert.ok(!F()[g.articleKey]);
  N.ask(g.id, 'correct'); N.ask(Z.news.id, 'correct'); says(g.id, /✓ All correct/); says(Z.news.id, /All correct: AAPL\. Are you sure/);
  d.tick(1000); N.yes(Z.news.id); await null; assert.deepStrictEqual([F()['https://x/1'].verdict, F()['https://x/1'].main, d.log().at(-1).w], ['confirmed', 'AAPL', 'All correct: AAPL']);
  d.tick(); N.ask(g.id, 'correct'); d.tick(1000); N.yes(g.id); await null; assert.deepStrictEqual([F()[g.articleKey].verdict, [...F()[g.articleKey].tickers], d.articleFixTickers(F()[g.articleKey]).main], ['noticker', ['IBM', 'MSFT'], ''], 'general stays general');
  d.tick(); N.ask(Z.news2.id, 'ticker'); says(Z.news2.id, /Main ticker: TSM, also NVDA\. Are you sure/); d.tick(1000); N.yes(Z.news2.id); await null; assert.strictEqual(d.log().at(-1).w, 'Ticker fixed to TSM, NVDA');
  // a fix saved in the box: the card shows it and waits; "yes" keeps every word of it
  d.tick(); d.setArticleFix({ url: 'https://x/3', ticker: 'X' }, 'fixed', ['TSM', 'AMD'], { headline: 'Better', impact: 'high', stats: 'EPS $1' });
  says(Z.news3.id, /Your fix: TSM · also AMD · high impact · new headline · figures: EPS \$1 Are you sure\? ✓ Yes, approve ✎ Change it ↩ Take it back/);
  N.takeBack(Z.news3.id); assert.ok(!F()['https://x/3'] && d.tombs.includes('fix:https://x/3') && d.q().includes(Z.news3.id)); says(Z.news3.id, /✓ All correct/);
  d.tick(); d.setArticleFix({ url: 'https://x/3', ticker: 'X' }, 'fixed', ['TSM'], { headline: 'Better' }); N.yes(Z.news3.id); await null;
  assert.deepStrictEqual([F()['https://x/3'].fixHeadline, F()['https://x/3'].verdict, d.q().length, d.log().at(-1).a, d.log().at(-1).w], ['Better', 'fixed', 0, 'fix', 'Fixed: TSM · new headline']);
  // put back from Answered: the fix is still there and the card asks again
  d.tick(); d.ReviewUndo.back(Z.news3.id, d.at(Z.news3.id)); assert.ok(d.q().includes(Z.news3.id) && F()['https://x/3'].fixHeadline === 'Better'); says(Z.news3.id, /Your fix: TSM/);
});

test('Z411 the whole list in one press: asked once, written once, a saved fix kept, one record; Select all takes single ticks off and stays inside its category', async () => {
  const Z = Z369, many = Array.from({ length: 900 }, (_, i) => general(i)), d = noteDevice({ queue: [Z.edit, Z.post, ...many] }), N = d.NewsFix, R = d.DataReview;
  d.setArticleFix({ url: many[5].url }, 'fixed', ['TSM'], { headline: 'Mine' }); d.tick();
  let h = d.html(); assert.ok(/Show 20 more of 882/.test(h) && /Show all 902/.test(h) && /Select all 902/.test(h));
  R.allP(); h = d.html(); assert.ok((h.match(/data-rev="rev-news-\d+">/g) || []).length === 900 && /Show the first 20/.test(h) && (h.match(/nfx-bar/g) || []).length === 2, 'all on one page, the buttons at its end too');
  R.filter('art'); h = d.html(); assert.ok(/Show all 900/.test(h) && /Auto-approve these \(900\)/.test(h));
  N.selectAll(); assert.strictEqual(N.chosen().size, 900, 'also those further down'); N._st.sel.delete(many[7].id); N._st.sel.delete(many[8].id);
  R.filter('edit'); assert.strictEqual(N.chosen().size, 0, 'another category: its ticks only'); R.filter('art'); N.selectAll(); N._st.sel.delete(many[7].id); N._st.sel.delete(many[8].id);
  assert.ok(/Clear ticks/.test(d.html()) && /Approve selected · 898/.test(d.html()));
  d.sayNo = true; await d.reviewApproveSelected(); assert.deepStrictEqual([d.q().length, d.asked.length, d.asked[0].join(' | ')], [902, 1, 'Approve the 898 items you selected, as they stand now? | Are you sure?'], 'no = nothing');
  let writes = 0; const set = d.localStorage.setItem; d.localStorage.setItem = (k, v) => { if (k === 'valuatio.articleFixes.v1') writes++; return set(k, v); };
  d.sayNo = false; await d.reviewApproveSelected(); await null;
  assert.deepStrictEqual([d.asked.length, writes, d.q().length, N.chosen().size], [2, 1, 4, 0], 'one question, one write');
  const F = d.loadArticleFixes(); assert.deepStrictEqual([Object.keys(F).length, F[many[5].url].fixHeadline, F[many[6].url].verdict, [...F[many[6].url].tickers].join()], [898, 'Mine', 'noticker', 'IBM,MSFT']);
  assert.deepStrictEqual(d.log().map(r => [r.k, r.v, r.a, (r.items || [r]).length, r.how].join(' ')).sort(), ['news chg fix 1 bulk', 'news yes correct 897 bulk']);
  d.tick(); await d.reviewAutoApproveAll(); await null; assert.deepStrictEqual([d.asked.at(-1)[1], d.q().length], ['Are you sure?', 2], 'these: the two news items left, not the edit and the post');
  R.filter('all'); d.tick(); await d.reviewApproveSelected(); assert.strictEqual(d.asked.length, 3, 'nothing ticked, nothing asked');
});

test('Z411 what the app reads itself: the sector funds the words name, the figures with their words, how the week leans; too few stories say nothing', () => {
  const N = noteDevice().NewsFix, S = t => N.sectorFunds(t).map(x => x.t).join(' ');
  assert.strictEqual(S('Biggest AI takeaways from 2026 and a 2027 look-ahead for pharma and industrial stocks'), 'XLK XLV XLI', 'his article, in its own order');
  assert.strictEqual(S('Oil slides, banks rally as REITs lag'), 'XLE XLF XLRE'); assert.strictEqual(S('The plan was said to aid the chairman of a main street shop'), '', 'no fund for part of a word');
  assert.deepStrictEqual([...N.figuresIn('Revenue rose 18% to $2.4 billion while EPS hit $1.92 in 2026. Revenue rose 18%.')], ['Revenue rose 18%', '$2.4 billion', 'EPS hit $1.92']);
  const now = Date.parse('2026-12-31T12:00:00Z'), st = (t, s, n, o) => Array.from({ length: n }, () => Object.assign({ ticker: t, tickers: [t], datetime: now - 864e5, s }, o)), sec = t => ({ NVDA: 'Technology', PFE: 'Healthcare', GE: 'Industrials' }[t]);
  const M = (t, a) => N.moodOf(t, a, sec, x => x.s, now), week = [...st('NVDA', 1, 6), ...st('NVDA', -1, 2), ...st('PFE', -1, 3), ...st('PFE', 1, 1), ...st('GE', 1, 9), ...st('GE', -1, 9, { datetime: now - 9 * 864e5 }), ...st('GE', -1, 5, { _suppressed: true })];
  let m = M(['XLK', 'XLV', 'XLI'], week); assert.deepStrictEqual([m.rows.map(r => `${r.label} ${r.n} ${r.score}`).join('; '), +m.score.toFixed(3), m.label], ['technology 8 0.5; health care 4 -0.5; industrials 9 1', 0.333, 'bullish'], 'each sector weighs the same; old and hidden stories are out');
  m = M(['PFE', 'GE'], week.filter(a => a.ticker === 'PFE')); assert.deepStrictEqual([m.label, m.rows[1].n], ['bearish', 0]); m = M(['PFE'], week.filter(a => a.ticker === 'PFE').slice(0, 2)); assert.strictEqual(m.label, null, 'two stories: left unmarked');
});

test('Z411 wiring: the module stands between app.js and the modules that wrap its buttons, the builds match, an approved general story stays in the feed', () => {
  const h = src('index.html'), at = f => h.indexOf(`<script src="${f}?v=`), app = src('app.js');
  assert.ok(at('app.js') < at('newsfix.js') && at('newsfix.js') < at('datareview.js') && at('newsfix.js') < at('reviewundo.js') && at('newsfix.js') > 0);
  assert.ok(!/function openArticleEditor\(/.test(app) && /window\.openArticleEditor = open;/.test(src('newsfix.js')), 'one box');
  assert.ok(/return inBook \|\| a\._noTicker \|\| a\._tickerCorrected \|\| a\._tickerConfirmed;/.test(app)); assert.ok(!/No ticker<\/button>/.test(src('newsfix.js')), 'no "No ticker" button');
});

test('Z411 a story from a file comes in by the same door as the store\'s: his fixes, no bad article, the book, every field a card is drawn from; it never calls itself fresh', () => {
  const vm = require('vm'), store = {}, sb = { console, JSON, Date, Math, Object, Array, String, RegExp, Set, Map, Promise, Number, isFinite, state: { stockbook: { rows: [{ ticker: 'AAPL', name: 'Apple Inc.' }, { ticker: 'KO', name: 'Coca-Cola Co' }] }, news: { items: [] } }, idbSetDebounced() {}, NEWS_CACHE_TTL_MS: 18e5, ARTICLE_STATE_KEY: 'st', ARTICLE_FIX_KEY: 'fx',
    localStorage: { getItem: k => store[k] || null, setItem: (k, v) => { store[k] = v; } }, resolveTickerPriority: t => ({ tier: t === 'AAPL' ? 'mega' : 'low', label: t, color: '#fff', marketCap: 5 }), expandSummary: a => 'Long: ' + a.summary };
  vm.createContext(sb); vm.runInContext('let _newsMemCache = null; const _newsHeld = new Map(), mem = () => _newsMemCache, set = v => { _newsMemCache = v; };\n' + ['articleKey', 'loadArticleStates', '_newsMs', '_newsNormalize', 'getArticleFix', 'articleFixTickers', 'applyArticleFix', '_newsReady', '_newsAdd', 'loadNewsCache'].map(n => extract(n)).join('\n').replace(/loadArticleFixes\(\)/g, 'FIX') + '\nvar FIX = {}; this.api = { mem, set, held: _newsHeld, add: _newsAdd, cache: loadNewsCache, fix: f => { FIX = f; } };', sb);
  const A = sb.api, S = (i, t, x) => Object.assign({ url: `https://n/${i}`, headline: 'H' + i, summary: 'S' + i, ticker: t, tickers: t ? [t] : [], datetime: '2026-12-31T03:00:00Z' }, x);
  A.fix({ 'https://n/4': { verdict: 'bad' }, 'https://n/5': { verdict: 'noticker', tickers: ['XLK'] }, 'https://n/6': { verdict: 'fixed', tickers: ['XLV'], fixHeadline: 'Mine' } }); store.st = JSON.stringify({ 'https://n/7': { status: 'reported' } });
  const list = [S(1, 'AAPL'), S(2, ''), S(3, 'ZZZZ'), S(4, 'AAPL'), S(5, 'KO'), S(6, 'KO'), S(7, 'KO'), S(8, 'KO')], raw = JSON.stringify(list); assert.strictEqual(A.add(list), 4);
  const heads = () => sb.state.news.items.map(a => `${a.headline}|${a.ticker}|${a.tickers.join('/')}|${a.priority}|${a.expandedSummary}|${typeof a.datetime}`);
  assert.deepStrictEqual(heads(), ['H1|AAPL|AAPL|mega|Long: S1|number', 'H5||XLK|low|Long: S5|number', 'Mine|XLV|XLV|low|S6|number', 'H8|KO|KO|low|Long: S8|number'], 'no ticker = Review\'s, outside the book, bad and reported: not in the feed'); assert.deepStrictEqual([...A.held.values()].map(a => a.summary), ['S2'], 'kept for the edit box');
  assert.strictEqual(JSON.stringify(list), raw, 'the file\'s own rows stay as they came'); assert.deepStrictEqual([A.mem().items.length, A.mem().fetchedAt, A.cache()], [4, 0, null], 'the store is still read');
  assert.strictEqual(A.add(list), 0); assert.strictEqual(sb.state.news.items.length, 4, 'nothing twice');
  // after the store was read, the memory and the feed are one list: nothing comes back that the load had left out
  const one = [S(1, 'AAPL', { priority: 'mega' })]; sb.state.news.items = one; A.set({ fetchedAt: Date.now(), items: one }); assert.strictEqual(A.add(list), 3); assert.strictEqual(one.length, 4); assert.ok(A.cache().items.length === 4);
  const app = src('app.js'); assert.ok(/news-item-summary">\$\{escapeHtml\(article\.expandedSummary \|\| article\.summary \|\| ''\)\}/.test(app), 'never the word undefined'); assert.ok(/const added = _newsAdd\(j\.articles\)/.test(app) && /const added = _newsAdd\(j\.items\)/.test(app));
});

test('Z411 loading the news: a story without a ticker goes to Review before any company name is looked for, all of them in one write; what the pipeline is sure of stays', () => {
  const d = newsDevice(), vm = require('vm'); let hits = 0, writes = 0;
  d.applyArticleFix = () => {}; d.state = { stockbook: { rows: [{ ticker: 'AAPL', name: 'Apple Inc.' }, { ticker: 'CVX', name: 'Chevron Corporation' }] } }; d._aliasHit = (a, t) => { hits++; return t.toLowerCase().includes(a); };
  vm.runInContext(['_buildCompanyAliasMap', 'validateAndFixTicker'].map(n => extract(n)).join('\n'), d);
  const set = d.saveReviewQueue; d.saveReviewQueue = q => { writes++; return set(q); };
  const many = Array.from({ length: 300 }, (_, i) => ({ url: `https://g/${i}`, headline: `Stocks today ${i}`, summary: 'Apple and Chevron', ticker: '', tickers: ['MSFT'] })), later = [];
  d.tick(); many.forEach(a => d.validateAndFixTicker(a, later)); assert.deepStrictEqual([hits, later.length, writes], [0, 300, 0]);
  d.queueArticlesForReview(later); const q = d.q(); assert.deepStrictEqual([writes, q.length, new Set(q).size], [1, 300, 300], 'one write, an id each');
  d.queueArticlesForReview(later); assert.deepStrictEqual([writes, d.q().length], [1, 300], 'nothing new, nothing written');
  { const v = newsDevice(); v.isOwnerDevice = () => false; v.queueArticlesForReview(later); assert.strictEqual(v.q().length, 0, 'a visitor keeps no cards'); }
  const a = d.validateAndFixTicker({ url: 'https://g/x', headline: 'Chevron strikes oil', ticker: 'AAPL', _tickerConfident: false }); assert.deepStrictEqual([a.ticker, a._tickerConfidence], ['CVX', 'retagged']); assert.ok(hits > 0);
  assert.ok(/deduped = deduped\.map\(a => \(a\._tickerConfident === true && a\.ticker\) \? a : validateAndFixTicker\(a, unsure\)\);\s*queueArticlesForReview\(unsure\);/.test(src('app.js')));
});

// ------------------------------------------------------------------------------------------------ Z412 ---
test('Z412 the feedback tool names what he points at: the control, its card, the pop-up; the note carries its place, its item and his last buttons, never what he typed', async () => {
  const store = {}, posts = [], hear = {}, q = [{ id: 'rev-news-1', type: 'news', headline: 'Biggest AI takeaways', url: 'https://n/1', articleKey: 'https://n/1' }];
  const E = (tag, o = {}, kids = []) => { const e = Object.assign({ nodeType: 1, tagName: tag, id: '', className: '', attrs: {}, children: kids, style: {}, rect: [10, 10, 80, 30], isConnected: true, textContent: '' }, o); kids.forEach(k => { k.parentElement = e; }); if (!e.textContent) e.textContent = kids.map(k => k.textContent).join(' ');
    e.getAttribute = k => (k === 'id' ? e.id || null : k in e.attrs ? e.attrs[k] : null); e.hasAttribute = k => e.getAttribute(k) != null; e.getBoundingClientRect = () => ({ left: e.rect[0], top: e.rect[1], width: e.rect[2], height: e.rect[3], right: e.rect[0] + e.rect[2], bottom: e.rect[1] + e.rect[3] });
    const is = s => s.split(',').some(x => { const up = x.trim().split(' > '); x = up.pop(); if (up.length && !(e.parentElement && e.parentElement.matches && e.parentElement.matches(up.join(' > ')))) return false; const m = /^(\w+)?(?:#([\w-]+))?(?:\[([\w-]+)(?:="([^"]*)")?\])?(?:\.([\w-]+))?$/.exec(x); return !!m && (!m[1] || m[1].toUpperCase() === e.tagName) && (!m[2] || m[2] === e.id) && (!m[3] || (e.hasAttribute(m[3]) && (m[4] == null || e.getAttribute(m[3]) === m[4]))) && (!m[5] || e.className.split(' ').includes(m[5])) && !!(m[1] || m[2] || m[3] || m[5]); });
    e.matches = is; e.closest = s => { for (let a = e; a; a = a.parentElement) if (a.matches && a.matches(s)) return a; return null; }; e.contains = x => { for (; x; x = x.parentElement) if (x === e) return true; return false; };
    e.querySelectorAll = s => { const out = []; const go = n => n.children.forEach(k => { if (k.matches(s)) out.push(k); go(k); }); go(e); return out; }; e.querySelector = s => e.querySelectorAll(s)[0] || null; e.compareDocumentPosition = () => 4; return e; };
  const save = E('BUTTON', { id: 'ae-save', className: 'btn', textContent: 'Save fix' }), main = E('INPUT', { id: 'ae-main', attrs: { 'aria-label': 'Main ticker' }, value: 'SECRET' }), bigTap = E('DIV', { attrs: { onclick: 'x' }, textContent: 'A whole card that can be tapped, with far more words on it than any button ever has' });
  const dialog = E('DIV', { attrs: { role: 'dialog', 'aria-label': 'Edit article', 'data-article': 'https://n/1' }, fixed: true, rect: [0, 0, 390, 800] }, [main, save, bigTap]);
  const yes = E('BUTTON', { textContent: '✓ All correct' }), card = E('DIV', { className: 'company-card', attrs: { 'data-rev': 'rev-news-1' } }, [E('H4', { textContent: 'News ticker check' }), yes]), panel = E('DIV', { className: 'tab-panel' }, [card]), body = E('BODY', {}, [panel, dialog]);
  const doc = { readyState: 'complete', body, documentElement: E('HTML'), getElementById: () => null, createElement: () => E('DIV'), querySelector: s => body.querySelector(s), querySelectorAll: s => { try { return body.querySelectorAll(s); } catch (e) { return []; } }, addEventListener: (k, f) => { (hear[k] = hear[k] || []).push(f); }, removeEventListener() {} };
  const sb = { window: {}, document: doc, console, JSON, Date, Math, String, Array, Object, Error, RegExp, Set, Map, parseFloat, setTimeout: () => 0, clearTimeout() {}, setInterval: () => 0, encodeURIComponent, innerWidth: 390, innerHeight: 800, getComputedStyle: e => ({ position: e.fixed ? 'fixed' : 'static', zIndex: '1', pointerEvents: 'auto' }),
    localStorage: { getItem: k => store[k] || null, setItem: (k, v) => { store[k] = v; }, removeItem: k => { delete store[k]; } }, portAuthSignedIn: () => sb.owner !== false, loadReviewQueue: () => q };
  const vm = require('vm'); vm.createContext(sb); vm.runInContext(src('feedback.js'), sb);
  const F = sb.window.AdminFeedback, J = x => JSON.parse(JSON.stringify(x));
  assert.strictEqual(F.nameOf(save), '“Save fix” button › Edit article (pop-up)'); assert.strictEqual(F.nameOf(main), '“Main ticker” field › Edit article (pop-up)'); assert.strictEqual(F.nameOf(yes), '“All correct” button › News ticker check');
  assert.ok(!/button/.test(F.nameOf(bigTap)), 'a whole card is not called a button');
  let t = J(F.targetOf(save)); assert.deepStrictEqual([t.path, t.words, t.item.link, t.item.words], ['#ae-save', 'Save fix', 'https://n/1', 'Biggest AI takeaways']); assert.ok(!JSON.stringify(J(F.targetOf(main))).includes('SECRET'), 'what is typed in a field is never sent');
  t = J(F.targetOf(yes)); assert.deepStrictEqual([t.path, t.item.id], ['[data-rev="rev-news-1"] > button', 'rev-news-1']);
  const press = e => hear.click[0]({ target: e }); press(yes); press(save); press(save); press(main); assert.deepStrictEqual(J(F.steps()), ['All correct', 'Save fix'], 'labels, a double tap once, no field');
  sb.owner = false; press(yes); assert.strictEqual(F.steps().length, 2, 'nothing is kept for a visitor');
  const s = src('feedback.js'); assert.ok(/z-index:100010/.test(s) && /fb-point-glass/.test(s) && /touch-action:pan-x pan-y/.test(s) && /safe-area-inset-bottom/.test(s));
});

// ------------------------------------------------------------------------------------------------ Z416 ---
test('Z416 every note stays in the app: all of them, to build in the order they get built, a search; a waiting note goes once, says why it waits and is never pushed out', async () => {
  const store = {}, posts = [], K = 'valuatio.feedback.queue.v1';
  let answer = () => ({ ok: true, status: 201, text: async () => '[{"id":7}]' });
  const el = () => ({ dataset: {}, style: {}, querySelector: () => null, querySelectorAll: () => [], closest: () => null, setAttribute() {} });
  const sb = { window: {}, document: { readyState: 'complete', body: el(), getElementById: () => null, createElement: el, querySelector: () => null, querySelectorAll: () => [], addEventListener() {}, removeEventListener() {} },
    localStorage: { getItem: k => (k in store ? store[k] : null), setItem: (k, v) => { store[k] = String(v); }, removeItem: k => { delete store[k]; } }, console, JSON, Date, Math, String, Array, Object, Error, setTimeout, setInterval: () => 0,
    getAnalyticsSupabaseUrl: () => 'https://x.supabase.co', portAuthSignedIn: () => true, portAuthEnsureFresh: async () => true, _analyticsWriteHeaders: h => h || {}, fetch: async (u, o) => { posts.push({ u, o }); return answer(u, o); } };
  const vm = require('vm'); vm.createContext(sb); vm.runInContext(src('feedback.js'), sb);
  const F = sb.window.AdminFeedback, S = F._S, ids = () => F.shown().map(r => r.id).join(' ');
  const n = (id, category, priority, status, at, o) => Object.assign({ id, category, priority, status, created_at: at, page: 'Home', spot: null, note: `note ${id}` }, o || {});
  S.rows = [n(6, 'idea', 'later', 'new', '2026-12-31T23:30:00Z'), n(5, 'bug', 'soon', 'filed', '2026-12-31T20:00:00Z'), n(4, 'bug', 'now', 'done', '2026-12-31T19:00:00Z', { resolution: 'z1 - fixed <b>' }), n(3, 'question', 'soon', 'new', '2026-12-31T21:00:00Z'),
    n(2, 'change', 'now', 'in_progress', '2026-12-31T04:30:00.5+00:00', { spot: 'Pending Review' }), n(1, 'bug', 'soon', 'dropped', '2026-07-01T03:00:00Z')];
  assert.strictEqual(ids(), '6 5 4 3 2 1', 'all, the newest first'); assert.ok(/All 6<.*To build 4<.*Built 2</s.test(F.toolsHtml()) && !/data-fb-find/.test(F.toolsHtml()), 'the counts; no search for a handful');
  S.show = 'open'; assert.strictEqual(ids(), '2 3 5 6', 'now, soon, later; a question, a bug, a change, an idea'); assert.ok(/>1\.<\/strong> #2 /.test(F.listHtml()) && />4\.<\/strong> #6 /.test(F.listHtml()), 'numbered as they get built');
  S.show = 'built'; assert.strictEqual(ids(), '4 1');
  let h = F.listHtml(); assert.ok(h.includes('✓ z1 - fixed &lt;b&gt;') && h.includes('Jun 30, 2026, 11:00 PM ET') && !h.includes('Show all'), 'what was done; New York time, not the server\'s');
  S.show = 'all'; assert.ok(F.listHtml().includes('Dec 30, 2026, 11:30 PM ET') && F.listHtml().includes('IN PROGRESS'));
  S.q = 'PENDING'; assert.strictEqual(ids(), '2'); S.q = '#4'; assert.strictEqual(ids(), '4'); S.q = 'nowhere'; assert.ok(F.listHtml().includes('No note says that.')); S.q = '';
  S.rows = S.rows.filter(r => r.status === 'done'); S.show = 'open'; assert.ok(F.listHtml().includes('Nothing waits: every note is built.')); S.show = 'all';
  S.rows = Array.from({ length: 40 }, (_, i) => n(40 - i, 'idea', 'soon', 'new', '2026-12-31T20:00:00Z')); assert.ok(F.listHtml().includes('Show all 40') && (F.listHtml().match(/#\d+ ·/g) || []).length === 15 && /data-fb-find/.test(F.toolsHtml()));
  S.all = true; assert.strictEqual((F.listHtml().match(/#\d+ ·/g) || []).length, 40, 'and all of them on one press');
  answer = () => ({ ok: true, status: 200, text: async () => '[]' }); await F.load(); assert.ok(/limit=1000/.test(posts.pop().u), 'the last 25 only, once');
  // waiting notes: 60 stay 60, and say why
  answer = () => ({ ok: false, status: 403, text: async () => 'permission denied' }); store[K] = JSON.stringify(Array.from({ length: 60 }, (_, i) => ({ note: `w${i}` })));
  await F.flush(); assert.strictEqual(F.queue().length, 60); assert.strictEqual(F.queue()[0].note, 'w0'); assert.ok(/60 notes waiting on this device: Supabase refused it - sign in/.test(F.listHtml()));
  // two at the same moment: each goes once, and one written meanwhile is kept
  posts.length = 0; store[K] = JSON.stringify([{ note: 'a' }, { note: 'b' }]); answer = (u, o) => { if (/"b"/.test(o.body)) store[K] = JSON.stringify(JSON.parse(store[K]).concat({ note: 'c' })); return { ok: true, status: 201, text: async () => '[]' }; };
  await Promise.all([F.flush(), F.flush()]); assert.deepStrictEqual([posts.length, F.queue().map(x => x.note).join('')], [2, 'c']); assert.strictEqual(S.stuck, null);
  await F.flush(); assert.deepStrictEqual([posts.length, F.queue().length], [3, 0]);
});

// ------------------------------------------------------------------------------------------------ Z404 ---
test('Z404 Home: the list of tickers a book lacks is the owner\'s, for every way it can read', () => {
  const vm = require('vm'), made = [];
  const grid = { nextSibling: null, parentNode: { insertBefore: el => made.push(el) } };
  const run = (backend, rows) => {
    made.length = 0;
    const sb = { state: { stockbook: { rows } }, _backendResearch: backend, escapeHtml: x => String(x), loadPortfolio: () => [], window: {}, document: { getElementById: id => id === 'home-stats-grid' ? grid : null, createElement: () => ({ style: {} }) } };
    vm.createContext(sb); vm.runInContext(extract('renderBackendCoverageGaps') + '\nrenderBackendCoverageGaps();', sb);
    return made[0];
  };
  const all = [run({ byTicker: { AAPL: 1 } }, [{ ticker: 'AAPL' }, { ticker: 'USDSAR=X' }]), run({ byTicker: { AAPL: 1 } }, [{ ticker: 'AAPL' }]), run(null, [])];
  assert.ok(/Needing Backend Addition \(1\)/.test(all[0].innerHTML) && /USDSAR=X/.test(all[0].innerHTML));
  assert.deepStrictEqual(all.map(h => [h.id, h.className]), Array(3).fill(['home-backend-gaps', 'owner-only']));
});

(async () => {                                // z243: a test may return a promise - it is awaited
  for (const [name, fn] of TESTS) {
    if (only && !name.includes(only)) continue;
    try { const r = fn(); if (r && typeof r.then === 'function') await r; ok++; console.log('PASS', name); }
    catch (e) { fail++; console.log('FAIL', name, '\n  ', (e && e.stack || String(e)).split('\n').slice(0, 4).join('\n   ')); }
  }
  console.log(`\n${ok} passed, ${fail} failed`);
  process.exit(fail ? 1 : 0);
})();
