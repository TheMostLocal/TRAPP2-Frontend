// ============================================================
//   botinsights.js - z337 (Opus, 12-29): Bets → Bot Training Insights that say something.
//
//   Collin 12-29 0841 ET (STATUS entry 130): "trading insights not informative and need to feed back to the bot".
//   From the same closed trades the panel already reads (buildBotTrainingData().trades):
//     EDGE         expectancy per trade, win rate with its 95 % range (Wilson), payoff, profit factor, and whether the
//                  average return is told apart from zero yet (t-stat) - in plain words
//     BETTER / WORSE THAN THE BOOK  the groups (sector, exit, holding period, conviction, regime at entry, environment, direction,
//                  instrument) that beat or trail the book on enough trades to judge, with their evidence
//     ATTRIBUTION  every group on one dimension at a time: trades, win % and range, average return, P/L, per trade
//     CONVICTION   does the bot's conviction rank its outcomes (Spearman) - it sizes by it
//     FOR THE BOT  proposals built from that evidence. The bot does NOT act on them: its rules are Collin's (§1d).
//                  "→ Admin feedback" files them into TRAPP2-FIRM FIX/ (z335) for his yes or no.
//   Pure maths in botInsightsCompute (tested); botInsightsHtml draws it. Loaded after app.js.
// ============================================================
(function () {
  const g = typeof window !== 'undefined' ? window : globalThis;
  const esc = s => (typeof g.escapeHtml === 'function' ? g.escapeHtml(s) : String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c])));

  // ---------------- statistics ----------------
  function wilson(w, n, z = 1.96) {
    if (!n) return [null, null];
    const p = w / n, z2 = z * z, den = 1 + z2 / n;
    const mid = (p + z2 / (2 * n)) / den, half = z * Math.sqrt(p * (1 - p) / n + z2 / (4 * n * n)) / den;
    return [Math.max(0, mid - half), Math.min(1, mid + half)];
  }
  function meanSd(xs) {
    const n = xs.length;
    if (!n) return { mean: null, sd: null, t: null };
    const mean = xs.reduce((a, b) => a + b, 0) / n;
    const sd = n > 1 ? Math.sqrt(xs.reduce((a, b) => a + (b - mean) * (b - mean), 0) / (n - 1)) : null;
    return { mean, sd, t: sd ? mean / (sd / Math.sqrt(n)) : null };
  }
  // z350: is this group different from the rest of the book? One two-sided p per group - the better of its two tests (the
  // average return, Welch; the win rate, two proportions), doubled for having looked at both - and Benjamini-Hochberg over
  // every group looked at. Forty groups judged one by one at t = 2 give two 'findings' out of nothing.
  function normP(z) {                                            // two-sided
    const x = Math.abs(z), t = 1 / (1 + 0.2316419 * x);
    const q = 0.3989422804 * Math.exp(-x * x / 2) * t * (0.31938153 + t * (-0.356563782 + t * (1.781477937 + t * (-1.821255978 + t * 1.330274429))));
    return Math.min(1, 2 * q);
  }
  const tP = (t, df) => normP(t * (1 - 1 / (4 * df)) / Math.sqrt(1 + t * t / (2 * df)));      // Student's t by its normal approximation
  function versusRest(a, b) {                                    // a, b: {rets, wins, dec} -> {p, side}
    const A = meanSd(a.rets), B = meanSd(b.rets), out = [];
    if (A.sd != null && B.sd != null && A.sd + B.sd > 0) {
      const va = A.sd * A.sd / a.rets.length, vb = B.sd * B.sd / b.rets.length, t = (A.mean - B.mean) / Math.sqrt(va + vb);
      const df = (va + vb) ** 2 / (va * va / (a.rets.length - 1) + vb * vb / (b.rets.length - 1));
      out.push([tP(t, Math.max(1, df)), t]);
    }
    if (a.dec && b.dec) {
      const p1 = a.wins / a.dec, p2 = b.wins / b.dec, p = (a.wins + b.wins) / (a.dec + b.dec), se = Math.sqrt(p * (1 - p) * (1 / a.dec + 1 / b.dec));
      if (se > 0) out.push([normP((p1 - p2) / se), p1 - p2]);
    }
    if (!out.length) return null;
    const best = out.sort((x, y) => x[0] - y[0])[0];
    return { p: Math.min(1, best[0] * out.length), side: best[1] >= 0 ? 'better' : 'worse' };
  }
  function bh(list, q) {                                         // marks .kept on the ones that hold at a false-discovery rate q
    const s = [...list].sort((x, y) => x.p - y.p); let k = 0;
    s.forEach((x, i) => { if (x.p <= q * (i + 1) / s.length) k = i + 1; });
    s.forEach((x, i) => { x.kept = i < k; });
    return list;
  }
  function ranks(xs) {
    const idx = xs.map((v, i) => [v, i]).sort((a, b) => a[0] - b[0]);
    const r = new Array(xs.length);
    for (let i = 0; i < idx.length;) {
      let j = i;
      while (j + 1 < idx.length && idx[j + 1][0] === idx[i][0]) j++;
      const avg = (i + j) / 2 + 1;
      for (let k = i; k <= j; k++) r[idx[k][1]] = avg;
      i = j + 1;
    }
    return r;
  }
  function spearman(xs, ys) {
    if (xs.length < 3) return null;
    const a = ranks(xs), b = ranks(ys), ma = meanSd(a).mean, mb = meanSd(b).mean;
    let num = 0, da = 0, db = 0;
    for (let i = 0; i < a.length; i++) { num += (a[i] - ma) * (b[i] - mb); da += (a[i] - ma) ** 2; db += (b[i] - mb) ** 2; }
    return da && db ? num / Math.sqrt(da * db) : null;
  }

  // ---------------- the groups ----------------
  const pnlOf = t => Number(t.realizedPL != null ? t.realizedPL : t.pnl) || 0;
  const retOf = t => { const r = t.returnPct == null || t.returnPct === '' ? NaN : Number(t.returnPct); return isFinite(r) ? r / 100 : null; };   // the journal stores a percent (5.2 = 5.2 %); z350: none is none, not 0 %
  const retsOf = list => list.map(retOf).filter(r => r != null);
  const holdBucket = d => (d == null ? 'unknown' : d <= 2 ? '0-2 days' : d <= 7 ? '3-7 days' : d <= 21 ? '8-21 days' : '22+ days');
  const DIMS = [
    ['sector', 'Sector', t => t.sector || 'Unknown'],
    ['exit', 'Exit', t => String(t.exitReason || 'unknown').replace(/-/g, ' ')],
    ['hold', 'Held', t => holdBucket(t.holdDays)],
    ['conviction', 'Conviction', null],                 // tertiles, set below
    ['regime', 'Regime at entry', t => t.regimeAtEntry || 'unclassified'],
    ['env', 'Environment', t => t.dalioEnv || 'unclassified'],
    ['direction', 'Direction', t => t.direction || 'long'],
    ['instrument', 'Instrument', t => (t.leveragedEtf ? 'leveraged ETF' : t.instrument === 'option' ? 'option' + (t.optionType ? ' ' + t.optionType : '') : t.instrument || 'shares')],
  ];
  function stats(list) {
    const pn = list.map(pnlOf), dec = list.filter(t => pnlOf(t) !== 0), wins = dec.filter(t => pnlOf(t) > 0).length;
    const [lo, hi] = wilson(wins, dec.length);
    const r = meanSd(retsOf(list));
    const total = pn.reduce((a, b) => a + b, 0);
    const winsSum = pn.filter(x => x > 0).reduce((a, b) => a + b, 0), lossSum = -pn.filter(x => x < 0).reduce((a, b) => a + b, 0);
    return { n: list.length, decisive: dec.length, wins, winRate: dec.length ? wins / dec.length : null, lo, hi,
             avgRet: r.mean, t: r.t, totalPnl: total, perTrade: list.length ? total / list.length : null,
             profitFactor: lossSum > 0 ? winsSum / lossSum : null };
  }

  function compute(trades, opts = {}) {
    const MIN = opts.min || 10, JUDGE = opts.judge || 15;
    const closed = (trades || []).filter(t => (t.status || (t.exitDate ? 'closed' : 'open')) === 'closed');
    const all = stats(closed);
    const wl = closed.filter(t => pnlOf(t) > 0).map(pnlOf), ll = closed.filter(t => pnlOf(t) < 0).map(pnlOf);
    const avgWin = wl.length ? wl.reduce((a, b) => a + b, 0) / wl.length : null, avgLoss = ll.length ? ll.reduce((a, b) => a + b, 0) / ll.length : null;
    const edge = Object.assign({}, all, { avgWin, avgLoss, payoff: avgWin != null && avgLoss ? avgWin / Math.abs(avgLoss) : null });
    edge.verdict = all.t == null ? 'not enough trades to say' : Math.abs(all.t) >= 2
      ? (all.t > 0 ? 'a real edge so far: the average return is told apart from zero' : 'losing on average, told apart from zero')
      : `not told apart from zero yet (t = ${all.t.toFixed(2)}; about 2 is needed)`;
    // conviction: tertiles, and whether it ranks the outcomes
    // the journal's conviction is signed (a short's is negative): its strength is the size of it, either way
    const cv = t => Math.abs(Number(t.conviction));
    const conv = closed.filter(t => t.conviction != null && isFinite(cv(t)) && retOf(t) != null);
    const cs = conv.map(cv).sort((a, b) => a - b);
    const q1 = cs[Math.floor(cs.length / 3)], q2 = cs[Math.floor(2 * cs.length / 3)];
    DIMS[3][2] = t => (t.conviction == null || !isFinite(cv(t)) ? 'unknown' : cv(t) < q1 ? 'low' : cv(t) < q2 ? 'middle' : 'high');
    const rho = conv.length >= 3 ? spearman(conv.map(cv), conv.map(retOf)) : null;
    const groups = {};
    for (const [key, label, fn] of DIMS) {
      const m = new Map();
      for (const t of closed) { const k = fn(t); if (!m.has(k)) m.set(k, []); m.get(k).push(t); }
      groups[key] = { label, rows: [...m.entries()].map(([k, list]) => Object.assign({ key: k }, stats(list))).sort((a, b) => b.totalPnl - a.totalPnl) };
    }
    // working / not: enough trades, and the win range clear of the book's win rate or the return t-stat past 2
    // only what was known when the trade was opened: the exit and the days held are results (a 'target' exit always won),
    // so they stay in the table and never become 'working' or a proposal
    const ENTRY = new Set(['sector', 'conviction', 'regime', 'env', 'direction', 'instrument']);
    // z350: each against the REST of the book, and only what holds after looking at every group (10 % false discoveries)
    const cand = [], looked = [];
    const side3 = list => ({ rets: retsOf(list), wins: list.filter(t => pnlOf(t) > 0).length, dec: list.filter(t => pnlOf(t) !== 0).length });
    for (const [dim, label, fn] of DIMS) {
      if (!ENTRY.has(dim)) continue;
      for (const r of groups[dim].rows) {
        if (r.decisive < MIN || r.n === closed.length) continue;
        const v = versusRest(side3(closed.filter(t => fn(t) === r.key)), side3(closed.filter(t => fn(t) !== r.key)));
        looked.push(Object.assign({ dim, dimLabel: label, p: 1, side: null }, v || {}, { r }));
      }
    }
    bh(looked, 0.10);
    for (const x of looked) {
      const lean = !x.kept && x.r.decisive >= JUDGE ? (x.r.perTrade > (all.perTrade || 0) ? 'better' : 'worse') : null;
      if (x.kept || lean) cand.push(Object.assign({ dim: x.dim, dimLabel: x.dimLabel, p: x.p, evidence: x.kept ? 'evidence' : 'leaning', side: x.kept ? x.side : lean }, x.r));
    }
    const working = cand.filter(c => c.side === 'better').sort((a, b) => (b.evidence === 'evidence') - (a.evidence === 'evidence') || b.totalPnl - a.totalPnl).slice(0, 4);
    const notWorking = cand.filter(c => c.side === 'worse').sort((a, b) => (b.evidence === 'evidence') - (a.evidence === 'evidence') || a.totalPnl - b.totalPnl).slice(0, 4);
    // proposals for the bot - evidence only; it does not act on them (§1d)
    const pct = x => (x == null ? '—' : Math.round(x * 100) + '%');
    const money = x => (x == null ? '—' : (x < 0 ? '−$' : '$') + Math.abs(Math.round(x)).toLocaleString());
    const proposals = [];
    for (const c of notWorking.filter(c => c.evidence === 'evidence')) {
      proposals.push({ kind: 'reduce', text: `Take fewer ${c.dimLabel.toLowerCase()} = ${c.key} entries, or size them down: ${pct(c.winRate)} won of ${c.decisive} (95 % range ${pct(c.lo)}-${pct(c.hi)}) against the book's ${pct(all.winRate)}; ${money(c.totalPnl)} in all, ${money(c.perTrade)} a trade. It holds after looking at ${looked.length} groups.` });
    }
    for (const c of working.filter(c => c.evidence === 'evidence')) {
      proposals.push({ kind: 'lean', text: `Lean into ${c.dimLabel.toLowerCase()} = ${c.key}: ${pct(c.winRate)} won of ${c.decisive} (95 % range ${pct(c.lo)}-${pct(c.hi)}) against ${pct(all.winRate)}; ${money(c.totalPnl)}, ${money(c.perTrade)} a trade. It holds after looking at ${looked.length} groups.` });
    }
    if (rho != null && conv.length >= 30 && rho < 0 && -rho * Math.sqrt(conv.length - 1) >= 2) {
      proposals.push({ kind: 'sizing', text: `Stronger conviction has done worse (Spearman ${rho.toFixed(2)} over ${conv.length} trades, past chance) while the bot sizes up on it - recalibrate conviction before it sizes anything.` });
    } else if (rho != null && conv.length >= 30 && Math.abs(rho) < 0.1) {
      proposals.push({ kind: 'sizing', text: `Conviction is not ranking outcomes (Spearman ${rho.toFixed(2)} over ${conv.length} trades) while the bot sizes by it - recalibrate it, or size flatter until it does.` });
    }
    const stops = groups.exit.rows.find(r => /stop/.test(r.key));
    if (stops && closed.length >= 20 && stops.n / closed.length > 0.4) {
      proposals.push({ kind: 'stops', text: `${pct(stops.n / closed.length)} of closed trades ended at the stop (${money(stops.totalPnl)}) - stops may sit inside the names' normal range; worth testing wider stops with smaller size.` });
    }
    return { closed: closed.length, looked: looked.length, edge, groups, working, notWorking, conviction: { rho, n: conv.length, cuts: [q1, q2] }, proposals };
  }

  // ---------------- drawing ----------------
  let dim = 'sector';
  const pct = x => (x == null || !isFinite(x) ? '—' : Math.round(x * 100) + '%');
  const pct1 = x => (x == null || !isFinite(x) ? '—' : (x >= 0 ? '+' : '−') + Math.abs(x * 100).toFixed(1) + '%');
  const money = x => (x == null || !isFinite(x) ? '—' : (x < 0 ? '−$' : '+$') + Math.abs(x).toLocaleString(undefined, { maximumFractionDigits: 0 }));
  const col = x => (x == null ? 'var(--ink-dim)' : x > 0 ? 'var(--pos)' : x < 0 ? 'var(--neg)' : 'var(--ink-dim)');
  const H = 'font-family:var(--mono);font-size:9px;color:var(--ink-faint);text-transform:uppercase;letter-spacing:0.05em;margin:14px 0 6px';
  const TD = 'font-family:var(--mono);font-size:10px;padding:2px 4px';
  function line(c) {
    return `<li style="margin-bottom:3px"><b>${esc(c.dimLabel)}: ${esc(c.key)}</b> · ${pct(c.winRate)} won of ${c.decisive} <span style="color:var(--ink-faint)">(${pct(c.lo)}-${pct(c.hi)})</span> · avg ${pct1(c.avgRet)} · <span style="color:${col(c.totalPnl)}">${money(c.totalPnl)}</span>${c.evidence === 'leaning' ? ' <span style="color:var(--ink-faint)" title="enough trades to lean on, not enough to call it">· leaning</span>' : ''}</li>`;
  }
  function html(d) {
    if (!d || !Array.isArray(d.trades)) return '';
    const R = compute(d.trades);
    if (R.closed < 5) return '';
    const e = R.edge, gr = R.groups[dim] || R.groups.sector;
    const tabs = Object.entries(R.groups).map(([k, v]) => `<button type="button" class="seg-btn${k === dim ? ' active' : ''}" aria-pressed="${k === dim}" style="font-size:9px" onclick="botInsightsDim('${k}')">${esc(v.label)}</button>`).join('');
    const rows = gr.rows.slice(0, 14).map(r => `<tr>
      <td style="${TD}">${esc(r.key)}</td><td style="${TD};text-align:right;color:var(--ink-dim)">${r.n}</td>
      <td style="${TD};text-align:right" title="95 % range ${pct(r.lo)}-${pct(r.hi)} over ${r.decisive} decided trades">${pct(r.winRate)} <span style="color:var(--ink-faint)">${r.decisive >= 5 ? `${pct(r.lo)}-${pct(r.hi)}` : ''}</span></td>
      <td style="${TD};text-align:right;color:${col(r.avgRet)}">${pct1(r.avgRet)}</td>
      <td style="${TD};text-align:right;color:${col(r.totalPnl)}">${money(r.totalPnl)}</td>
      <td style="${TD};text-align:right;color:${col(r.perTrade)}">${money(r.perTrade)}</td></tr>`).join('');
    const rho = R.conviction.rho;
    const convLine = rho == null ? 'not enough trades with a conviction yet'
      : `Spearman ${rho.toFixed(2)} over ${R.conviction.n} trades, conviction's strength (a short's is negative) against the return - ${Math.abs(rho) < 0.1 ? 'it is not ranking the outcomes (the bot sizes by it)' : rho > 0 ? 'stronger conviction has done better' : 'stronger conviction has done worse'}${Math.abs(rho) >= 0.1 && R.conviction.n >= 30 && Math.abs(rho) * Math.sqrt(R.conviction.n - 1) >= 2 ? ' - past chance (about 2 standard errors)' : ' - not past chance yet'}`;
    const prop = R.proposals.length
      ? `<ul style="margin:0;padding-left:18px;font-size:11px;line-height:1.5;color:var(--ink-dim)">${R.proposals.map(p => `<li style="margin-bottom:4px">${esc(p.text)}</li>`).join('')}</ul>
         <div style="display:flex;gap:8px;align-items:center;flex-wrap:wrap;margin-top:8px">
           <button type="button" class="btn btn-ghost" style="font-size:10px" onclick="botInsightsToFeedback()">→ Admin feedback (your yes or no)</button>
           <span style="font-family:var(--mono);font-size:9px;color:var(--ink-faint)">The bot does not act on these by itself - its rules are yours (§1d). Sent, they land in TRAPP2-FIRM FIX/ for Claude to build what you approve.</span>
         </div>`
      : `<div style="font-family:var(--mono);font-size:10px;color:var(--ink-faint)">No group is clear of the book's results on enough trades yet (≥ ${10} decided, its 95 % range past the book's win rate) - nothing to propose.</div>`;
    g._botInsightsLast = R;
    return `<div class="bot-insights-deep" style="border-top:1px dashed var(--rule);margin-top:14px;padding-top:4px">
      <div style="${H}">The edge so far · ${R.closed} closed trades</div>
      <div style="display:flex;flex-wrap:wrap;gap:14px;font-family:var(--mono);font-size:10px;color:var(--ink-dim)">
        <span title="average P/L per closed trade">per trade <b style="color:${col(e.perTrade)}">${money(e.perTrade)}</b></span>
        <span title="95 % range (Wilson) over ${e.decisive} decided trades">won <b style="color:var(--ink)">${pct(e.winRate)}</b> (${pct(e.lo)}-${pct(e.hi)})</span>
        <span title="average win / average loss">payoff <b style="color:var(--ink)">${e.payoff == null ? '—' : e.payoff.toFixed(2)}×</b></span>
        <span>profit factor <b style="color:var(--ink)">${e.profitFactor == null ? '—' : e.profitFactor.toFixed(2)}</b></span>
        <span title="average return per trade">avg return <b style="color:${col(e.avgRet)}">${pct1(e.avgRet)}</b></span>
      </div>
      <div style="font-family:var(--mono);font-size:9.5px;color:var(--ink-faint);margin-top:4px">${esc(e.verdict)}</div>
      <div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(260px,1fr));gap:16px">
        <div style="grid-column:1/-1;font-family:var(--mono);font-size:9px;color:var(--ink-faint);margin-top:4px">Judged only on what was known at entry (sector, conviction, regime, environment, direction, instrument) - the exit and the days held are results, so they appear in the table only. Each group is set against the rest of the book, and counts as evidence only when it holds after all ${R.looked} groups were looked at; the rest are marked "leaning".</div>
        <div><div style="${H}">Better than the book</div>${R.working.length ? `<ul style="margin:0;padding-left:18px;font-size:11px;line-height:1.5">${R.working.map(line).join('')}</ul>` : '<div style="font-family:var(--mono);font-size:10px;color:var(--ink-faint)">Nothing ahead of the book on enough trades yet.</div>'}</div>
        <div><div style="${H}">Worse than the book</div>${R.notWorking.length ? `<ul style="margin:0;padding-left:18px;font-size:11px;line-height:1.5">${R.notWorking.map(line).join('')}</ul>` : '<div style="font-family:var(--mono);font-size:10px;color:var(--ink-faint)">Nothing behind the book on enough trades yet.</div>'}</div>
      </div>
      <div style="${H}">Where the P/L came from</div>
      <div class="seg-control" style="display:flex;flex-wrap:wrap;gap:0;margin-bottom:6px">${tabs}</div>
      <div style="overflow-x:auto"><table style="width:100%;border-collapse:collapse;min-width:420px">
        <thead><tr>${['', 'TRADES', 'WON (95 % RANGE)', 'AVG RETURN', 'P/L', 'PER TRADE'].map((h, i) => `<th style="font-family:var(--mono);font-size:8px;color:var(--ink-faint);text-align:${i ? 'right' : 'left'};padding:2px 4px">${h}</th>`).join('')}</tr></thead>
        <tbody>${rows}</tbody></table></div>
      <div style="${H}">Conviction</div>
      <div style="font-family:var(--mono);font-size:10px;color:var(--ink-dim)">${esc(convLine)}</div>
      <div style="${H}">For the bot - proposals from this evidence</div>
      ${prop}
    </div>`;
  }
  function setDim(k) {
    dim = k;
    const card = document.getElementById('bot-insights-card');
    if (card && typeof g.renderBotTrainingInsights === 'function') {
      const wrap = document.createElement('div');
      wrap.innerHTML = g.renderBotTrainingInsights();
      const fresh = wrap.querySelector('#bot-insights-card');
      if (fresh) card.replaceWith(fresh);
    }
  }
  function toFeedback() {
    const R = g._botInsightsLast;
    if (!R || !R.proposals.length) return;
    const note = 'Bot training insights - proposals for the bot (from ' + R.closed + ' closed trades; approve, change or drop each):\n'
      + R.proposals.map((p, i) => `${i + 1}. ${p.text}`).join('\n');
    if (g.AdminFeedback && typeof g.AdminFeedback.open === 'function') g.AdminFeedback.open({ note, category: 'change', priority: 'soon', spot: 'Bot Training Insights' });
  }
  Object.assign(g, { botInsightsCompute: compute, botInsightsHtml: html, botInsightsDim: setDim, botInsightsToFeedback: toFeedback, _botStats: { wilson, meanSd, spearman } });
})();
