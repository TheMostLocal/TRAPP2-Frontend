/* ==========================================================================
   options.js — Options finder + on-demand coverage (z90). Loaded after app.js.

   Valuation → Options gets a "FIND A CONTRACT" panel: enter a target price and a
   date, and every call (target above spot) or put (target below) in the chain
   is valued AT THAT DATE IF THE STOCK IS AT THE TARGET (Black-Scholes with the
   contract's own IV and its remaining time), against what it costs now (ask):
       value at target, return, breakeven at expiry, and the market-implied odds
       of finishing past breakeven (lognormal with the contract's IV).
   Ranked by return. Everything is computed in the browser from the chain file.

   No chain for a ticker? "Request options" dispatches the TRAPP2-OPTIONS
   workflow for it (needs a GitHub token with Actions: write on that repo); the
   chain appears a few minutes later and the ticker stays covered.
   ========================================================================== */
(function () {
  'use strict';
  const $ = (s, r) => (r || document).querySelector(s);
  const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const N = x => { const t = 1 / (1 + 0.2316419 * Math.abs(x)), d = 0.3989423 * Math.exp(-x * x / 2);
    const p = d * t * (0.3193815 + t * (-0.3565638 + t * (1.781478 + t * (-1.821256 + t * 1.330274)))); return x > 0 ? 1 - p : p; };
  function bs(type, S, K, T, r, v) {
    if (T <= 0 || !(v > 0)) return Math.max(0, type === 'call' ? S - K : K - S);
    const d1 = (Math.log(S / K) + (r + v * v / 2) * T) / (v * Math.sqrt(T)), d2 = d1 - v * Math.sqrt(T);
    return type === 'call' ? S * N(d1) - K * Math.exp(-r * T) * N(d2) : K * Math.exp(-r * T) * N(-d2) - S * N(-d1);
  }
  // P(S_T beyond level) under lognormal with vol v (risk-neutral drift r)
  const pBeyond = (S, L, T, r, v, above) => {
    if (!(T > 0) || !(v > 0)) return above ? (S > L ? 1 : 0) : (S < L ? 1 : 0);
    const d2 = (Math.log(S / L) + (r - v * v / 2) * T) / (v * Math.sqrt(T));
    return above ? N(d2) : N(-d2);
  };
  const yrs = (a, b) => Math.max(0, (Date.parse(b + 'T21:00:00Z') - Date.parse(a + 'T21:00:00Z')) / (365 * 864e5));
  const todayISO = () => { try { return new Date().toLocaleDateString('en-CA', { timeZone: 'America/New_York' }); } catch (e) { return new Date().toISOString().slice(0, 10); } };   // z350: New York's day
  const money = v => (v == null || !isFinite(v)) ? '—' : '$' + (+v).toFixed(2);
  const pct = v => (v == null || !isFinite(v)) ? '—' : `${v >= 0 ? '+' : ''}${(v * 100).toFixed(0)}%`;

  // z240 SR-F12 (site review addenda 63, 71, 74): ONE IV rule for every odds figure - the ATM IV of the expiry in
  // question (the mean IV at the strike nearest spot: the OPTIONS READ card's definition, the one its expected move
  // uses); the headline's date between two expiries reads the total variance interpolated between them. The headline
  // used the NEAREST expiry's ATM contract (a day or two out) and each row its own strike's IV, so MSFT's +10% by
  // 2027-01-20 read 7% beside the card's +-8.72% (about 13-14%). The IV and days used are printed beside the odds.
  const ivOf = o => { const v = +(o && (o.ivMid || o.iv)); return v > 0 && v < 5 ? v : null; };
  function atmIvOf(e, S) {
    const rows = [...(e.calls || []), ...(e.puts || [])].filter(o => ivOf(o));
    if (!rows.length) return null;
    const k = rows.reduce((b, o) => Math.abs(o.strike - S) < Math.abs(b.strike - S) ? o : b).strike;
    const ivs = rows.filter(o => o.strike === k).map(ivOf);
    return ivs.reduce((a, b) => a + b, 0) / ivs.length;
  }
  function ivForDate(data, date, now) {
    const S = +data.spot, T = yrs(now, date);
    const ex = (data.expiries || []).filter(e => e.expiry > now).map(e => ({ e, T: yrs(now, e.expiry), v: atmIvOf(e, S) }))
      .filter(x => x.v != null && x.T > 0).sort((a, b) => a.T - b.T);
    if (!ex.length) return null;
    const lo = [...ex].reverse().find(x => x.T <= T), hi = ex.find(x => x.T >= T);
    if (lo && hi && lo !== hi) {
      const w = lo.v * lo.v * lo.T + (hi.v * hi.v * hi.T - lo.v * lo.v * lo.T) * (T - lo.T) / (hi.T - lo.T);
      return { iv: Math.sqrt(Math.max(w, 0) / T), how: `ATM IV between the ${lo.e.expiry} and ${hi.e.expiry} expiries`, days: Math.round(T * 365) };
    }
    const one = hi || lo;
    return { iv: one.v, how: `ATM IV of the ${one.e.expiry} expiry`, days: Math.round(T * 365) };
  }

  function findContracts(data, target, date, nowISO) {
    const S = +data.spot, r0 = +data.riskFreeRate || 0.04, now = nowISO || todayISO();
    const side = target >= S ? 'calls' : 'puts', type = side === 'calls' ? 'call' : 'put';
    const exps = (data.expiries || []).filter(e => e.expiry >= date);
    const use = (exps.length ? exps : (data.expiries || []).slice(-1)).slice(0, 3);
    const out = [];
    let r = r0;
    for (const e of use) {
      const Trem = yrs(date, e.expiry), Tnow = yrs(now, e.expiry);
      r = e.r != null && isFinite(e.r) ? +e.r : r0;                       // z350: the Treasury rate of its own maturity, when the file has it
      const eAtm = atmIvOf(e, S);                                         // z240 SR-F12: this expiry's ATM IV for the odds
      for (const c of (e[side] || [])) {
        // z350: a contract nobody is offering has no price to buy it at - its last trade ranked '$0.05, +900 %' first
        if (!(+c.bid > 0 && +c.ask >= +c.bid)) continue;
        const cost = +c.ask;
        const civ = +(c.ivMid || c.iv);          // z107: parity-consistent mid IV when available
        if (!(cost > 0.01) || !(civ > 0)) continue;
        const val = bs(type, target, +c.strike, Trem, r, civ);
        const be = type === 'call' ? +c.strike + cost : +c.strike - cost;
        out.push({ expiry: e.expiry, strike: +c.strike, type, cost, val, ret: val / cost - 1, be,
                   pBe: pBeyond(S, be, Tnow, r, eAtm || civ, type === 'call'), oi: +c.openInterest || 0, iv: civ, ivOdds: eAtm || civ });
      }
    }
    out.sort((a, b) => b.ret - a.ret);
    // odds the stock is past the target by the date - the ATM IV for that date (z240 SR-F12)
    const ivd = ivForDate(data, date, now);
    const pTarget = ivd ? pBeyond(S, target, yrs(now, date), r, ivd.iv, target >= S) : null;
    return { list: out.slice(0, 8), side, pTarget, S, ivd };
  }

  function finderHtml(tk, data) {
    const S = +data.spot;
    const d0 = new Date(Date.now() + 30 * 864e5).toISOString().slice(0, 10);
    return `<div class="company-card" id="opt-finder" style="margin:0 0 12px">
      <div style="font-family:var(--mono);font-size:10px;letter-spacing:.12em;color:var(--ink-dim);margin-bottom:8px">FIND A CONTRACT · TARGET PRICE &amp; DATE</div>
      <div style="display:flex;flex-wrap:wrap;gap:8px;align-items:center;font-family:var(--mono);font-size:11px">
        <label>Target $ <input id="opt-f-px" inputmode="decimal" value="${(S * 1.1).toFixed(2)}" style="width:90px;background:var(--bg-elev);border:1px solid var(--rule);color:var(--ink);padding:5px 6px;border-radius:4px;font-family:var(--mono)"></label>
        <label>by <input id="opt-f-date" type="date" value="${d0}" style="background:var(--bg-elev);border:1px solid var(--rule);color:var(--ink);padding:4px 6px;border-radius:4px;font-family:var(--mono)"></label>
        <button class="btn" id="opt-f-go" style="padding:5px 12px;font-size:10px">Find</button>
        <span style="color:var(--ink-faint)">spot ${money(S)}</span>
      </div>
      <div id="opt-f-out" style="margin-top:10px"></div>
    </div>`;
  }
  function renderFinder(tk, data) {
    const out = $('#opt-f-out'); if (!out) return;
    const target = parseFloat(($('#opt-f-px').value || '').replace(/[$,]/g, ''));
    const date = $('#opt-f-date').value;
    if (!(target > 0) || !/^\d{4}-\d{2}-\d{2}$/.test(date)) { out.innerHTML = '<div style="color:var(--ink-faint);font-family:var(--mono);font-size:10px">Enter a target price and date.</div>'; return; }
    const r = findContracts(data, target, date);
    if (!r.list.length) { out.innerHTML = '<div style="color:var(--ink-faint);font-family:var(--mono);font-size:10px">No contract on that side had a live bid and ask when this chain was read.</div>'; return; }
    const head = `<div style="font-family:var(--mono);font-size:10px;color:var(--ink-dim);margin-bottom:6px">${esc(tk)} ${target >= r.S ? '▲' : '▼'} to ${money(target)} (${pct(target / r.S - 1)}) by ${esc(date)} → best ${r.side}, valued at that date if ${esc(tk)} is there.
      ${r.pTarget != null ? `Options market odds of ${esc(tk)} being past ${money(target)} by then: <strong style="color:var(--ink)">${(r.pTarget * 100).toFixed(0)}%</strong> <span style="color:var(--ink-faint)">(IV ${(r.ivd.iv * 100).toFixed(1)}%, ${esc(r.ivd.how)}, ${r.ivd.days} days)</span>.` : ''}</div>`;
    out.innerHTML = head + `<div style="overflow-x:auto"><table class="sb-table" style="font-size:11px;min-width:max-content"><thead><tr>
      <th>contract</th><th>cost now</th><th>value at target</th><th>return</th><th>breakeven</th><th>P(past BE)</th><th>OI</th></tr></thead><tbody>` +
      r.list.map(c => `<tr><td>${esc(c.expiry)} ${c.strike} ${c.type === 'call' ? 'C' : 'P'}</td><td>${money(c.cost)}</td><td>${money(c.val)}</td>
        <td style="color:${c.ret >= 0 ? 'var(--pos)' : 'var(--neg)'}">${pct(c.ret)}</td><td>${money(c.be)}</td><td title="lognormal on the ${esc(c.expiry)} expiry's ATM IV ${(c.ivOdds * 100).toFixed(1)}% (z240)">${(c.pBe * 100).toFixed(0)}%</td><td>${c.oi}</td></tr>`).join('') +
      `</tbody></table></div><div style="font-family:var(--mono);font-size:9px;color:var(--ink-faint);margin-top:6px">Value at target = Black-Scholes with each contract's IV and its time left after your date; cost = current ask. Odds are market-implied (lognormal on the ATM IV of the expiry in question - the Options Read's IV, the one its expected move uses), not a forecast. Per share — x100 per contract. Paper research, not advice.</div>`;
  }

  // ---- Options read (z114): TRAPP2-OPTIONS summary.json, one card per ticker ----
  let SUMM = null, summAt = 0;
  async function loadSummary() {
    if (SUMM && Date.now() - summAt < 10 * 60 * 1000) return SUMM;
    try {
      const base = (typeof GH_RAW !== 'undefined' ? GH_RAW : 'https://raw.githubusercontent.com/TheMostLocal') + '/TRAPP2-OPTIONS/main/data/options/summary.json';
      const r = await fetch(base, { cache: 'no-cache' }); if (r.ok) { SUMM = await r.json(); summAt = Date.now(); }
    } catch (e) {}
    return SUMM;
  }
  // z240 SR-F4: the summary row's skew / term (the OPTIONS READ card's convention) for the engine read beside it -
  // synchronous, from what loadSummary() already holds (null until it has loaded)
  window.__optionsTest = { findContracts, ivForDate, atmIvOf };      // z240: tests/run.js
  window.optionsSummaryRow = tk => {
    const r = SUMM && SUMM.tickers ? SUMM.tickers[String(tk || '').toUpperCase()] : null;
    return r ? { skew25: r.skew25 != null ? r.skew25 : null, termSlope: r.termSlope != null ? r.termSlope : null, atmIv30: r.atmIv30, dte30: r.dte30 } : null;
  };
  function readHtml(tk, s) {
    if (!s) return '';
    if (s.noQuotes) {                                                   // z208: fetched with no live quotes
      return `<div class="company-card" id="opt-read" style="margin:0 0 12px;font-family:var(--mono)"><div style="font-size:10px;letter-spacing:.12em;color:var(--ink-dim);margin-bottom:6px">OPTIONS READ · ${esc(tk)} <span style="color:var(--ink-faint)">· ${esc(etWhen(s.asOf))}</span></div>`
        + `<div style="font-size:11px;color:var(--amber);line-height:1.5">This chain was fetched with no live quotes (${s.quoteQualityPct != null ? s.quoteQualityPct + '% two-sided' : 'none two-sided'} - Yahoo's overnight answer: bid = ask = 0 and placeholder volatilities). No IV, expected move, skew or term read until the next chain with quotes; open interest and max pain below still stand.</div>`
        + `<div style="font-size:11px;margin-top:6px">Put/call OI ${s.putCallOI != null ? s.putCallOI.toFixed(2) : '—'} · max pain ${s.maxPain != null ? '$' + s.maxPain : '—'}</div></div>`;
    }
    const pc = v => v == null ? '—' : (v * 100).toFixed(1) + '%';
    const pts = v => v == null ? '—' : `${v >= 0 ? '+' : ''}${(v * 100).toFixed(1)} pts`;
    const kv = (k, v, sub, col) => `<div><div style="font-size:9px;letter-spacing:.1em;color:var(--ink-faint)">${k}</div><div style="font-size:14px;color:${col || 'var(--ink)'}">${v}</div>${sub ? `<div style="font-size:9px;color:var(--ink-faint)">${sub}</div>` : ''}</div>`;
    const rk = s.ivRank || {};
    const rank = rk.rank != null ? `${rk.rank.toFixed(0)}` : '—';
    const rankSub = rk.rank != null ? `percentile ${rk.percentile}% · ${rk.n} days` : `building history: ${rk.n || 0}/20 days`;
    const skCol = s.skew25 == null ? null : s.skew25 > 0.03 ? 'var(--neg)' : s.skew25 < 0 ? 'var(--pos)' : null;
    const tsCol = s.termSlope == null ? null : s.termSlope < -0.01 ? 'var(--neg)' : null;
    const ua = (s.unusual || []).slice(0, 4).map(u => `<div>${esc(u.expiry)} ${u.strike} ${u.type === 'call' ? 'C' : 'P'} · vol ${u.volume.toLocaleString()} vs OI ${u.openInterest.toLocaleString()} (${u.volOi}×)</div>`).join('');
    return `<div class="company-card" id="opt-read" style="margin:0 0 12px;font-family:var(--mono)">
      <div style="font-size:10px;letter-spacing:.12em;color:var(--ink-dim);margin-bottom:8px">OPTIONS READ · ${esc(tk)} <span style="color:var(--ink-faint)">· ${esc(etWhen(s.asOf))}</span></div>
      <div style="display:grid;grid-template-columns:repeat(auto-fill,minmax(120px,1fr));gap:10px 14px">
        ${kv('ATM IV (30d)', pc(s.atmIv30), s.dte30 ? `nearest ${s.dte30}-day expiry` : '')}
        ${kv('IV RANK', rank, rankSub)}
        ${kv('EXPECTED MOVE', s.expectedMove30Pct != null ? '±' + s.expectedMove30Pct + '%' : '—', 'to that expiry (1 sd)')}
        ${kv('25Δ SKEW', pts(s.skew25), s.skew25 > 0 ? 'puts richer — downside demand' : s.skew25 < 0 ? 'calls richer' : '', skCol)}
        ${kv('TERM SLOPE', pts(s.termSlope), s.termSlope == null ? '' : s.termSlope < -0.01 ? 'inverted — near-term stress' : s.termSlope > 0.01 ? 'normal (longer dated higher)' : 'flat', tsCol)}
        ${kv('PUT/CALL OI', s.putCallOI != null ? s.putCallOI.toFixed(2) : '—', '')}
        ${kv('MAX PAIN', s.maxPain != null ? '$' + s.maxPain : '—', 'nearest expiry')}
        ${kv('QUOTE QUALITY', s.quoteQualityPct != null ? s.quoteQualityPct + '%' : '—', 'clean two-sided quotes')}
      </div>
      ${ua ? `<div style="margin-top:10px;font-size:9px;letter-spacing:.1em;color:var(--ink-dim)">UNUSUAL ACTIVITY · volume ≥ 500 and ≥ 2× open interest</div><div style="font-size:10px;color:var(--ink);line-height:1.6">${ua}</div>` : ''}
    </div>`;
  }

  async function requestCoverage(tk, btn) {
    const token = localStorage.getItem('valuatio.github.token');
    const msg = $('#opt-req-msg');
    if (!token) { if (msg) msg.textContent = 'Needs a GitHub token (Home → Connections) with Actions: write on TRAPP2-OPTIONS.'; return; }
    btn.disabled = true;
    try {
      const api = (typeof GH_API_REPOS !== 'undefined' ? GH_API_REPOS : 'https://api.github.com/repos/TheMostLocal') + '/TRAPP2-OPTIONS/actions/workflows/options.yml/dispatches';
      const r = await fetch(api, { method: 'POST', headers: { Authorization: 'Bearer ' + token, Accept: 'application/vnd.github+json' },
                                   body: JSON.stringify({ ref: 'main', inputs: { tickers: tk } }) });
      if (r.status === 204) { if (msg) msg.textContent = `Requested — ${tk}'s chain should appear in about 3–6 minutes and stays covered from now on.`; }
      else if (r.status === 404) { if (msg) msg.textContent = 'TRAPP2-OPTIONS repo or workflow not found (create the repo first — see STATUS) or the token can\'t see it.'; btn.disabled = false; }
      else if (r.status === 403) { if (msg) msg.textContent = 'Token lacks Actions: write on TRAPP2-OPTIONS.'; btn.disabled = false; }
      else { if (msg) msg.textContent = 'Request failed: HTTP ' + r.status; btn.disabled = false; }
    } catch (e) { if (msg) msg.textContent = 'Request failed: ' + e.message; btn.disabled = false; }
  }

  // z350: when the read was made, in New York time (the file's stamp is UTC: '2026-12-29 20:51' was 3:51 PM)
  const etWhen = t => { const d = new Date(t); return t && isFinite(d) ? d.toLocaleString('en-US', { timeZone: 'America/New_York', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' }) + ' ET' : '—'; };

  // Wrap the app's Options renderer: after it draws, add the finder (or the
  // request button when there's no chain).
  function wrap() {
    if (typeof window.renderOptionsTab !== 'function' || window.renderOptionsTab._z90) return false;
    const orig = window.renderOptionsTab;
    const wrapped = async function (ticker) {
      const res = await orig.apply(this, arguments);
      try {
        const tk = String(ticker || '').toUpperCase();
        const body = document.getElementById('options-body');
        if (!body) return res;
        const data = (typeof loadOptionsForTicker === 'function') ? await loadOptionsForTicker(tk) : null;
        if (data && data.expiries && data.expiries.length) {
          if (!$('#opt-finder', body)) body.insertAdjacentHTML('afterbegin', finderHtml(tk, data));
          const sm = await loadSummary();
          const srow = sm && sm.tickers && sm.tickers[tk];
          if (srow && !$('#opt-read', body)) body.insertAdjacentHTML('afterbegin', readHtml(tk, srow));
          const go = () => renderFinder(tk, data);
          $('#opt-f-go').onclick = go; $('#opt-f-px').onkeydown = e => { if (e.key === 'Enter') go(); };
          go();
        } else if (!$('#opt-req', body) && localStorage.getItem('valuatio.github.token') && !/=X$|=F$|^\^|-USDT?$/.test(tk)) {   // z350 (SR-171): only where it can do something - with the token, and for a listing that has US options
          body.insertAdjacentHTML('beforeend', `<div class="company-card" id="opt-req" style="margin:12px 0 0;font-family:var(--mono);font-size:11px">
            <button class="btn" id="opt-req-btn" style="padding:5px 12px;font-size:10px">Request options for ${esc(tk)}</button>
            <div id="opt-req-msg" style="color:var(--ink-faint);font-size:10px;margin-top:6px">Adds ${esc(tk)} to TRAPP2-OPTIONS coverage and fetches its chain now.</div></div>`);
          $('#opt-req-btn').onclick = e => requestCoverage(tk, e.currentTarget);
        }
      } catch (e) { console.warn('[options] finder', e); }
      return res;
    };
    wrapped._z90 = true;
    window.renderOptionsTab = wrapped;
    return true;
  }
  if (!wrap()) document.addEventListener('DOMContentLoaded', wrap);
  window.OptionsFinder = { findContracts, bs, pBeyond };
})();
