// ============================================================
//   bondmath.js - z339 (Opus, 12-29): what a Treasury at each point of the curve is worth and pays.
//
//   Collin 12-29 0841 ET (STATUS entry 130): "Bonds: show the bond value and the annual coupon amount - more informative."
//   Per $1,000 of face value, from the curve's own yields:
//     notes / bonds (2Y-30Y)  a new one at today's yield pays that yield as its coupon: $ a year (half every six months)
//     bills (1M-1Y)           no coupon - bought below $1,000, paid $1,000 at maturity (what it earns by then)
//     bought 3M ago           a bond bought at $1,000 three months ago (its coupon = that day's yield): what it is worth
//                             now - z350: with three months less to run, at the yield today's curve gives that shorter
//                             maturity, and the interest it has earned since counted apart
//     if +1 %                 what today's new bond would lose if yields rose one point (and its duration)
//   Standard semiannual pricing; bills on the bond-equivalent yield (price = 1000 / (1 + y·days/365)). Pure; tested.
// ============================================================
(function () {
  const g = typeof window !== 'undefined' ? window : globalThis;
  const YEARS = { '1mo': 1 / 12, '2mo': 2 / 12, '3mo': 0.25, '4mo': 4 / 12, '6mo': 0.5, '1yr': 1, '2yr': 2, '3yr': 3, '5yr': 5, '7yr': 7, '10yr': 10, '20yr': 20, '30yr': 30 };

  // price per $1,000 of a bond paying couponPct a year (semiannually), years to maturity, at yieldPct
  function price(couponPct, yieldPct, years) {
    const n = Math.max(1, Math.round(years * 2)), c = couponPct / 100 * 1000 / 2, y = yieldPct / 100 / 2;
    if (Math.abs(y) < 1e-12) return c * n + 1000;
    const df = Math.pow(1 + y, -n);
    return c * (1 - df) / y + 1000 * df;
  }
  // z350: any time to maturity - {dirty, clean, accrued} per $1,000. The next coupon is f of a half-year away; the part of
  // it already earned is accrued interest, and the quoted (clean) price leaves that out
  function priceAt(couponPct, yieldPct, years) {
    const c = couponPct / 100 * 1000 / 2, y = yieldPct / 100 / 2, m = years * 2, n = Math.max(1, Math.ceil(m - 1e-9)), f = m - (n - 1);
    let dirty = 0;
    for (let k = 0; k < n; k++) dirty += c / Math.pow(1 + y, f + k);
    dirty += 1000 / Math.pow(1 + y, f + n - 1);
    const accrued = c * (1 - f);
    return { dirty, clean: dirty - accrued, accrued };
  }
  // the curve's yield at any maturity: straight between the two points around it (curve = {'5yr': 4.6, …})
  function yieldAt(curve, years) {
    const p = Object.keys(YEARS).filter(k => curve && curve[k] != null && isFinite(curve[k])).map(k => [YEARS[k], Number(curve[k])]).sort((a, b) => a[0] - b[0]);
    if (!p.length) return null;
    if (years <= p[0][0]) return p[0][1];
    for (let i = 1; i < p.length; i++) if (years <= p[i][0]) { const [a, u] = p[i - 1], [z, v] = p[i]; return u + (v - u) * (years - a) / (z - a); }
    return p[p.length - 1][1];
  }
  function billPrice(yieldPct, years) {
    return 1000 / (1 + yieldPct / 100 * Math.round(years * 365) / 365);
  }
  // modified duration of a par bond (years), by a 1 bp move each way
  function duration(couponPct, yieldPct, years) {
    const p0 = price(couponPct, yieldPct, years), up = price(couponPct, yieldPct + 0.01, years), dn = price(couponPct, yieldPct - 0.01, years);
    return (dn - up) / (2 * p0 * 0.0001);
  }

  function row(key, yNow, yOld, curve) {
    const T = YEARS[key];
    if (T == null || yNow == null || !isFinite(yNow)) return null;
    if (T <= 1) {
      const p = billPrice(yNow, T);
      return { kind: 'bill', years: T, price: p, earns: 1000 - p,
               old: yOld != null && isFinite(yOld) && T > 0.25 ? billPrice(curve ? yieldAt(curve, T - 0.25) : yNow, T - 0.25) - billPrice(yOld, T) : null };   // a 3-month-older bill, held
    }
    const coupon = yNow * 10;                                         // $ a year on $1,000 at par
    // bought at par 3 months ago: three months less to run, at today's yield for what is left
    const yLeft = curve ? yieldAt(curve, T - 0.25) : yNow, aged = yOld != null && isFinite(yOld) ? priceAt(yOld, yLeft, T - 0.25) : null, old = aged ? aged.clean : null;
    const up1 = price(yNow, yNow + 1, T) - 1000;
    return { kind: T >= 20 ? 'bond' : 'note', years: T, coupon, half: coupon / 2, old, oldGain: old != null ? old - 1000 : null, oldInterest: aged ? aged.accrued : null, yLeft,
             up1, duration: duration(yNow, yNow, T) };
  }

  const $ = (x, d = 2) => (x == null || !isFinite(x) ? '—' : (x < 0 ? '−$' : '$') + Math.abs(x).toLocaleString(undefined, { minimumFractionDigits: d, maximumFractionDigits: d }));
  const sgn = (x, d = 2) => (x == null || !isFinite(x) ? '—' : (x >= 0 ? '+' : '−') + '$' + Math.abs(x).toLocaleString(undefined, { minimumFractionDigits: d, maximumFractionDigits: d }));
  const cls = x => (x == null ? '' : x > 0.005 ? 'pos' : x < -0.005 ? 'neg' : '');

  // the three cells the yield-curve table adds per tenor
  function cells(key, yNow, yOld, curve) {
    const r = row(key, yNow, yOld, curve);
    if (!r) return '<td>—</td><td>—</td><td>—</td>';
    if (r.kind === 'bill') {
      return `<td title="Bills pay no coupon: bought at ${$(r.price)} for $1,000 at maturity">no coupon · ${$(r.price)} → $1,000 <span style="color:var(--ink-faint)">(earns ${$(r.earns)})</span></td>`
        + `<td class="${cls(r.old)}" title="A bill bought 3 months ago at that day's yield, against what it is worth now - the yield's move plus 3 months of growing toward $1,000">${r.old == null ? '—' : sgn(r.old)}</td>`
        + `<td style="color:var(--ink-faint)">—</td>`;
    }
    return `<td title="A new ${r.kind} at today's yield pays it as its coupon: ${$(r.half)} every six months">${$(r.coupon)} / yr <span style="color:var(--ink-faint)">(${$(r.half)} × 2)</span></td>`
      + `<td class="${cls(r.oldGain)}" title="Bought at $1,000 three months ago (coupon = that day's yield). It has three months less to run; at today's ${r.yLeft != null ? r.yLeft.toFixed(2) + '%' : 'yield'} for that it is worth ${$(r.old)}, and it has earned ${$(r.oldInterest)} of interest on top">${r.old == null ? '—' : `${$(r.old, 0)} <span style="opacity:.8">(${sgn(r.oldGain, 0)})</span>`}</td>`
      + `<td class="neg" title="Today's new ${r.kind} if yields rose one point; modified duration ${r.duration.toFixed(1)} years">${sgn(r.up1, 0)} <span style="color:var(--ink-faint)">· dur ${r.duration.toFixed(1)}</span></td>`;
  }

  Object.assign(g, { bondPrice: price, bondPriceAt: priceAt, bondYieldAt: yieldAt, billPrice, bondDuration: duration, bondRow: row, bondCells: cells, BOND_YEARS: YEARS });
})();
