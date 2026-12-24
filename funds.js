/* ==========================================================================
   funds.js — z287: ETF LOOK-THROUGH FROM SEC FORM N-PORT (#21 Business Web, P3; owner 11-19: "each ticker inside an ETF
   is weighted").
   Reads TRAPP2-ANALYTICS data/funds (pipeline/fetch_nport.py, with every SEC run):
     <T>.json          - a fund's newest NPORT-P: every holding's weight (% of net assets, as the fund filed it), value,
                         share count, asset category, issuer category, country; mapped to the books' tickers (by the
                         fund's ticker, else CUSIP / ISIN); derivatives by the reference they track (notional over net
                         assets - a leveraged / inverse fund's real exposure)
     held/<l>.json     - per company: the books' funds holding it (weight in the fund, value, shares, period), how much
                         of the company they hold together (with the SEC share count), and exposure held through swaps
   Gives the app:
     · the ETF holdings viewer (app.js showEtfHoldings) - SEC N-PORT first, with its period, filing date and link;
       FMP (a key) and the static list only when a fund has no N-PORT (commodity pools, grantor trusts file none)
     · the company page's Business Web card - 'Held by the books' funds (SEC N-PORT)'
   In-memory only - nothing is written to browser storage.
   ========================================================================== */
(function () {
  'use strict';
  if (typeof window === 'undefined' || window.FundsLook) return;
  const RAW = () => (typeof GH_RAW !== 'undefined' ? GH_RAW : 'https://raw.githubusercontent.com/TheMostLocal');
  const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const usd = v => v == null || !isFinite(v) ? '—' : (v < 0 ? '−' : '') + '$' + (Math.abs(v) >= 1e12 ? (Math.abs(v) / 1e12).toFixed(2) + 'T' : Math.abs(v) >= 1e9 ? (Math.abs(v) / 1e9).toFixed(2) + 'B' : Math.abs(v) >= 1e6 ? (Math.abs(v) / 1e6).toFixed(1) + 'M' : Math.abs(v).toLocaleString('en-US', { maximumFractionDigits: 0 }));
  const pct = (v, d = 2) => v == null || !isFinite(v) ? '—' : (+v).toFixed(d) + '%';
  const C = {};
  async function J(path, ttlMin = 30) {
    if (C[path] && Date.now() - C[path].t < ttlMin * 60000) return C[path].v;
    let v = null;
    try {
      const r = await fetch(`${RAW()}/TRAPP2-ANALYTICS/main/${path}?_=${Math.floor(Date.now() / 600000)}`, { cache: 'no-cache' });
      if (r.ok) v = await r.json();
    } catch (e) {}
    C[path] = { t: Date.now(), v };
    return v;
  }
  const shardOf = t => { const c = String(t || '_').charAt(0).toLowerCase(); return /[a-z0-9]/.test(c) ? c : '_'; };
  const GOV = { UST: 1, USGA: 1, USGSE: 1, NUSS: 1 };
  // the viewer's asset classes (its colours key off these words)
  function classOf(cat, icat) {
    if (cat === 'EC') return icat === 'RF' ? 'Fund' : 'Equity';
    if (cat === 'EP') return 'Preferred Stock';
    if (cat === 'DBT') return GOV[icat] ? 'Government Bond' : icat === 'MUN' ? 'Municipal Bond' : 'Corporate Bond';
    if (/^ABS/.test(cat || '')) return 'Securitized';
    if (/^D(CO|CR|E|FE|IR|O)$/.test(cat || '')) return 'Derivative';
    if (cat === 'STIV' || cat === 'RA') return 'Cash';
    if (cat === 'LON') return 'Loan';
    if (cat === 'COMM') return 'Commodity';
    if (cat === 'RE') return 'Real Estate';
    return 'Other';
  }
  // a fund's holdings in the viewer's shape (+ the filing it came from)
  async function holdings(tk) {
    tk = String(tk || '').toUpperCase();
    const d = await J(`data/funds/${encodeURIComponent(tk)}.json`);
    if (!d || !Array.isArray(d.rows) || !d.rows.length) return null;
    const net = +d.netAssets || null;
    const rows = d.rows.map(r => ({
      asset: r[0] || '', name: r[1] || r[2] || null, id: r[2] || null, weight: r[3] == null ? null : +r[3],
      marketValue: r[4] == null ? null : +r[4], sharesNumber: r[6] === 'NS' && r[5] != null ? +r[5] : null,
      assetClass: classOf(r[7], r[10]),
      subsector: r[9] ? `notional ${usd(r[9])}${net ? ` (${(r[9] / net * 100).toFixed(1)}% of net assets)` : ''}` : (r[8] && r[8] !== 'US' ? r[8] : null),
    }));
    return { rows, meta: d };
  }
  // the viewer's source line: the filing, net assets, what's mapped, derivatives
  function sourceHtml(d) {
    if (!d) return '';
    const link = d.index || d.url;
    const dv = d.deriv;
    const refs = dv && Array.isArray(dv.refs) ? dv.refs.slice(0, 3).map(r => `${esc(r[1] || r[0])} ${r[3] > 0 ? 'long' : r[3] < 0 ? 'short' : ''} ${r[3] ? pct(Math.abs(r[3]), 1) : r[4] ? pct(r[4], 1) + ' (direction not stated)' : ''}`.replace(/\s+/g, ' ').trim()) : [];
    return `SEC Form N-PORT · as of ${esc(d.period || '—')} · filed ${esc(d.filed || '—')}${link ? ` · <a href="${esc(link)}" target="_blank" rel="noopener" style="color:var(--ink-dim)">filing ↗</a>` : ''}`
      + ` · net assets ${usd(d.netAssets)} · ${esc(d.n)} holdings, ${esc(d.nMapped)} in the books (${pct(d.mappedPct, 1)} of net assets)`
      + (d.rest && d.rest.n ? ` · ${esc(d.rest.n)} small holdings not listed (${pct(d.rest.pct, 2)})` : '')
      + (dv ? `<br>Derivatives: ${esc(dv.n)} · notional ${usd(dv.notional)} = ${pct(dv.pctOfNet, 1)} of net assets${refs.length ? ` (${refs.join(' · ')})` : ''} - their weight above is their mark-to-market, the notional is the exposure` : '')
      + `<br><span style="color:var(--ink-faint)">Weights as the fund filed them for its period end; N-PORT is public ~60 days after each quarter, so they lag the fund's daily holdings.</span>`;
  }
  // why a fund has no N-PORT (data/funds/index.json 'none': not a registered fund, another fund's filing under its CIK …)
  async function whyNot(tk) {
    const ix = await J('data/funds/index.json');
    return ((ix && ix.none) || {})[String(tk || '').toUpperCase()] || null;
  }
  // the other way: the books' funds holding a company
  async function heldBy(tk) {
    tk = String(tk || '').toUpperCase();
    const sh = await J(`data/funds/held/${encodeURIComponent(shardOf(tk))}.json`);
    return ((sh && sh.by) || {})[tk] || null;
  }
  function heldHtml(tk, e) {
    if (!e || ((!e.funds || !e.funds.length) && (!e.swaps || !e.swaps.length))) return '';
    const f = (e.funds || []).slice(0, 12);
    const more = (e.funds || []).length - f.length;
    const periods = [...new Set((e.funds || []).map(x => x[4]).filter(Boolean))].sort();
    const sw = (e.swaps || []).map(s => `${esc(s[0])} ${s[1] ? `${s[1] > 0 ? 'long' : 'short'} ${pct(Math.abs(s[1]), 0)}` : `${pct(s[2], 0)} (direction not stated)`} of its net assets`);
    return `<div style="font-family:var(--mono);font-size:10px;color:var(--ink-dim);margin-top:6px;line-height:1.6" data-funds-held="${esc(tk)}">
      <strong style="color:var(--ink)">Held by the books' funds (SEC N-PORT):</strong> ${f.map(x => `<span title="${esc(x[0])}: ${pct(x[1], 2)} of its net assets · ${usd(x[2])}${x[3] ? ` · ${(+x[3]).toLocaleString('en-US')} shares` : ''} · as of ${esc(x[4] || '')}">${esc(x[0])} ${pct(x[1], 2)}</span>`).join(' · ')}${more > 0 ? ` · +${more} more` : ''}
      ${e.pctOfCompany != null ? `<br>Together they hold ${pct(e.pctOfCompany, 2)} of its shares (${(+e.sharesHeld || 0).toLocaleString('en-US')} shares)` : ''}
      ${sw.length ? `<br>Through swaps: ${sw.join(' · ')}` : ''}
      <br><span style="color:var(--ink-faint)">Weight = % of each fund's net assets, as filed for ${esc(periods.length > 1 ? `${periods[0]} to ${periods[periods.length - 1]}` : periods[0] || 'its period')}.</span></div>`;
  }
  window.FundsLook = { holdings, sourceHtml, whyNot, heldBy, heldHtml, classOf, VER: 'z287' };
})();
