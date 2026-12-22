// ============================================================
//  >>> DESTINATION: TheMostLocal/TRAPP2-Frontend
//  >>> FILE PATH:   tests/run.js
//  z240 - the frontend's own tests (the site review's prevention items: "a unit test per structure", "test MSFT",
//  "a stock against its own sector ETF > 0.5" ...). The app is plain scripts, so each test lifts the pure functions it
//  needs out of the shipped file by name (a top-level `function name(` ... the next `}` in column 0) and runs them in
//  isolation - what is tested is exactly what ships. Offline, < 1 s, no packages.
//  Run: node tests/run.js        (every test)      node tests/run.js F5   (the tests whose name contains "F5")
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
test('F4 skew / term - one convention: the app computes exactly what the pipeline card shows (same chain)', () => {
  const fx = JSON.parse(fs.readFileSync(path.join(__dirname, 'fixtures', 'options_chain_syn.json'), 'utf8'));
  const { optionsSkewTerm } = load(['_optIvOf', 'optionsSkewTerm']);
  const r = optionsSkewTerm(fx.chain);
  assert.deepStrictEqual(r, { skew25: fx.expect.skew25, termSlope: fx.expect.termSlope, atmIv30: fx.expect.atmIv30, dte30: fx.expect.dte30 });
  assert.ok(r.skew25 > 0, 'puts richer reads +');                         // +5.0 pts
  assert.ok(fx.botSignal.skew < 0, 'the bot\'s ATM gap on the same chain is negative - why it may not be shown as skew');
  const src = fs.readFileSync(path.join(ROOT, 'app.js'), 'utf8');
  assert.ok(src.includes('25Δ skew ${skewTxt}') && !src.includes('put/call skew ${skewTxt}'), 'the engine line shows the card convention');
  assert.ok(!src.includes("lead(mo.heaviestSkew, 'skew'"), 'the Market Options leaders are not the ATM gap');
  assert.strictEqual(optionsSkewTerm({ spot: 100, expiries: [] }), null);
});

// -------------------------------------------------------------------------------------------------- run ---
const only = process.argv[2];
let ok = 0, fail = 0;
for (const [name, fn] of TESTS) {
  if (only && !name.includes(only)) continue;
  try { fn(); ok++; console.log('PASS', name); }
  catch (e) { fail++; console.log('FAIL', name, '\n  ', (e && e.stack || String(e)).split('\n').slice(0, 4).join('\n   ')); }
}
console.log(`\n${ok} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
