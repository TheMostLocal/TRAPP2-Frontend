// ============================================================
//  >>> DESTINATION: TheMostLocal/TRAPP2-Frontend
//  >>> FILE PATH:   stakes.js      (index.html loads it; pages/company.js calls Stakes.renderInto on the company page)
//
//  z249 - EQUITY STAKES, BOTH WAYS (build order #6, TRAPP2-FIRM STATUS §1r entry 7). Collin 12-19 on Amazon's stake in
//  Anthropic: "needs to be picked up by the system and thrown into Amazons investing cash flow. Also needs to be linked to
//  Anthropic as it owns some of it". One record, both pages: the holder's page lists what it owns and what that is worth;
//  the holding's page lists who owns how much. Three numbers stay apart (entry 7's accounting note):
//    cash paid   the holder's investing cash flow, when paid
//    value now   shares x the holding's live price (the stock book), the converted maximum beside it - a balance-sheet item
//    gain        value - cost: non-cash, non-operating income - shown only where every payment is itemised
//  Data: TRAPP2-ANALYTICS data/derived/stakes.json (pipeline/stakes.py, the SEC run): Anthropic's owners from its 424B4
//  (each share count checked word for word against the filing on EDGAR: ✓) + the 13D / 13G / 13F stakes of the Business
//  Web. Amounts follow the UNITS switch (numeraire.js) when a unit is on.
// ============================================================
(function () {
  'use strict';
  if (typeof window === 'undefined' || window.Stakes) return;
  const VER = 'z249';
  const RAW = () => (typeof GH_RAW !== 'undefined' ? GH_RAW : 'https://raw.githubusercontent.com/TheMostLocal');
  const S = { doc: null, at: 0 };
  const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const fin = v => typeof v === 'number' && isFinite(v);
  const MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  const day = s => { const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(s || '')); return m ? `${MON[+m[2] - 1]} ${+m[3]}, ${m[1]}` : ''; };

  async function load() {
    if (S.doc && Date.now() - S.at < 10 * 60000) return S.doc;
    try {
      const r = await fetch(`${RAW()}/TRAPP2-ANALYTICS/main/data/derived/stakes.json?_=${Math.floor(Date.now() / 600000)}`, { cache: 'no-cache' });
      if (r.ok) { S.doc = await r.json(); S.at = Date.now(); }
    } catch (e) {}
    return S.doc;
  }

  // dollars, compact; in the active unit when the UNITS switch is on (at the amount's own day)
  function usd(v) {
    if (!fin(v)) return '—';
    const a = Math.abs(v), sg = v < 0 ? '−' : '';
    return sg + '$' + (a >= 1e12 ? (a / 1e12).toFixed(2) + 'T' : a >= 1e9 ? (a / 1e9).toFixed(1) + 'B' : a >= 1e6 ? (a / 1e6).toFixed(1) + 'M' : Math.round(a).toLocaleString('en-US'));
  }
  function money(v, at) {
    const N = window.Numeraire;
    try { if (N && typeof N.unit === 'function' && N.unit() && typeof N.moneyAt === 'function') return N.moneyAt(v, at || null); } catch (e) {}
    return usd(v);
  }
  function liveCtx() {
    const row = t => (typeof getStockbookRow === 'function' ? getStockbookRow(t) : null);
    const usdRow = r => r && (!r.currency || r.currency === 'USD');
    return {
      price: t => { const r = row(t); return usdRow(r) && fin(+r.price) && +r.price > 0 ? +r.price : null; },
      mcap: t => { const r = row(t); return usdRow(r) && fin(+r.marketCap) && +r.marketCap > 0 ? +r.marketCap : null; },
      name: t => { const r = row(t); return r && r.name ? r.name : null; },
      money,
    };
  }

  // one stake re-marked to the live price (else the SEC run's)
  function marked(r, ctx) {
    const lp = ctx.price(r.holding), px = lp || r.price;
    const value = fin(r.shares) && fin(px) ? r.shares * px : null;
    const cost = r.cost && fin(r.cost.usd) ? r.cost.usd : null;
    return { px, live: !!lp, value, valueMax: fin(r.sharesMax) && fin(px) ? r.sharesMax * px : null,
      gain: value != null && cost != null && !r.cost.partial ? value - cost : null,
      multiple: value != null && cost && !r.cost.partial ? value / cost : null, cost };
  }

  function stakeCell(r, doc) {
    const cls = r.class ? ` Class ${esc(r.class)}` : '';
    const sh = fin(r.shares) ? r.shares.toLocaleString('en-US') + cls : '—';
    const pct = fin(r.pct) ? `${r.pct.toFixed(r.pct < 1 ? 2 : 1)}%` + (r.kind === 'prospectus' ? '' : ` of the class (${esc(r.kind)})`) : '';
    return `${sh}${pct ? `<div style="color:var(--ink-faint);font-size:9.5px">${pct}${r.holderEntity && r.kind === 'prospectus' ? ` · ${esc(r.holderEntity)}` : ''}</div>` : ''}`;
  }
  function sourceCell(r, doc) {
    const srcs = (r.src || []).map(k => (doc.sources || {})[k]).filter(Boolean);
    const link = s => (s.url ? `<a href="${esc(s.url)}" target="_blank" rel="noopener" style="color:var(--ink-dim)" title="${esc(s.title)}">source</a>` : `<span title="${esc(s.title)}">source</span>`);
    const chk = r.kind !== 'prospectus' ? `<span title="read from the ${esc(r.kind)} itself${r.filedDate ? ', ' + esc(r.filedDate) : ''}">${esc(r.kind)} ✓</span>`
      : r.checked ? `<a href="${esc((r.checkedIn || {}).url || '#')}" target="_blank" rel="noopener" style="color:var(--pos)" title="every share count found word for word in the ${esc((r.checkedIn || {}).form || 'filing')} on EDGAR${(r.checkedIn || {}).filed ? ' (' + esc(r.checkedIn.filed) + ')' : ''}">${esc((r.checkedIn || {}).form || 'filing')} ✓</a>`
      : r.checked === false ? '<span style="color:var(--neg)" title="a share count was not found in the filing - see the SEC run log">not in the filing</span>'
      : '<span style="color:var(--ink-faint)" title="checked against the filing at the next SEC run">not yet checked</span>';
    return chk + (srcs.length ? ' · ' + srcs.map(link).join(' · ') : '');
  }
  const tick = t => `<a href="#" data-stake-t="${esc(t)}" style="color:var(--amber);font-weight:700;text-decoration:none">${esc(t)}</a>`;

  function html(doc, ticker, ctx) {
    ctx = ctx || liveCtx();
    const T = String(ticker || '').toUpperCase();
    if (!doc || !doc.stakes || !T) return '';
    const by = {}; doc.stakes.forEach(r => { by[r.id] = r; });
    const held = ((doc.byHolder || {})[T] || []).map(id => by[id]).filter(Boolean);
    const owners = ((doc.byHolding || {})[T] || []).map(id => by[id]).filter(Boolean);
    if (!held.length && !owners.length) return '';
    const head = `<h4>Equity stakes <span style="color:var(--ink-faint);font-size:9px;text-transform:none;letter-spacing:0;font-weight:400">· both ways · cash paid, value and gain kept apart · ${esc(doc.build || '')}</span></h4>`;
    const note = t => `<div style="font-family:var(--mono);font-size:9px;color:var(--ink-faint);line-height:1.6;margin-top:6px">${t}</div>`;
    let out = '';
    if (held.length) {
      const rows = held.map(r => ({ r, m: marked(r, ctx) })).sort((a, b) => (b.m.value || 0) - (a.m.value || 0));
      const mc = ctx.mcap(T) || ((doc.stakes.find(x => x.holder === T && fin(x.holderMcap)) || {}).holderMcap);
      const shown = rows.slice(0, 15);
      const tv = rows.reduce((s, x) => s + (x.m.value || 0), 0);
      out += `<div style="font-family:var(--mono);font-size:9.5px;color:var(--ink-faint);margin:4px 0">WHAT ${esc(T)} OWNS${mc && tv ? ` · together ${money(tv)}, ${(tv / mc * 100).toFixed(1)}% of its market cap` : ''}</div>
        <div style="overflow-x:auto"><table class="sb-table" style="width:100%;min-width:720px"><thead><tr><th style="text-align:left">Company</th><th style="text-align:left">Stake</th><th>Value now</th><th>Fully converted</th><th>Per $1 of its price</th><th>Of ${esc(T)}'s market cap</th><th>Cash paid</th><th>Gain on cost</th><th style="text-align:left">Checked</th></tr></thead><tbody>
        ${shown.map(({ r, m }) => {
          const nm = ((doc.holdings || {})[r.holding] || {}).name || ctx.name(r.holding) || '';
          const pAt = r.placementShares && r.placementShares === r.shares ? ((((doc.holdings || {})[r.holding] || {}).placement) || {}).date : null;
          return `<tr><td style="text-align:left">${tick(r.holding)}${nm ? ` <span style="color:var(--ink-faint)">${esc(nm)}</span>` : ''}</td>
            <td style="text-align:left">${stakeCell(r, doc)}</td>
            <td title="${m.live ? 'at the live price' : 'at the SEC run\'s price' + (r.priceAsOf ? ' (' + esc(r.priceAsOf.slice(0, 10)) + ')' : '')}">${money(m.value)}${m.live ? '' : '*'}</td>
            <td title="${esc(r.maxWhy || '')}">${m.valueMax != null ? `${money(m.valueMax)}${fin(r.pctMax) ? `<div style="color:var(--ink-faint);font-size:9.5px">${r.pctMax.toFixed(1)}%</div>` : ''}` : '—'}</td>
            <td title="the stake's value moves this much for each $1 of ${esc(r.holding)}'s price">${fin(r.shares) ? usd(r.shares) : '—'}</td>
            <td>${m.value != null && mc ? (m.value / mc * 100).toFixed(m.value / mc < 0.01 ? 2 : 1) + '%' : '—'}</td>
            <td title="${esc((r.cost || {}).how || '')}">${m.cost != null ? money(m.cost, pAt) + (r.cost.partial ? '+' : '') : '—'}</td>
            <td title="${r.cost && r.cost.partial ? 'earlier payments not itemised - no gain shown' : 'value now minus the cash paid: a non-cash gain'}">${m.gain != null ? `<span style="color:${m.gain >= 0 ? 'var(--pos)' : 'var(--neg)'}">${money(m.gain)}</span><div style="color:var(--ink-faint);font-size:9.5px">×${m.multiple.toFixed(1)}</div>` : '—'}</td>
            <td style="text-align:left;font-size:9.5px">${sourceCell(r, doc)}</td></tr>`;
        }).join('')}</tbody></table></div>${rows.length > shown.length ? note(`and ${rows.length - shown.length} more (smaller) stakes`) : ''}`;
    }
    if (owners.length) {
      const rows = owners.map(r => ({ r, m: marked(r, ctx) })).sort((a, b) => (b.r.shares || 0) - (a.r.shares || 0));
      const pro = rows.filter(x => x.r.kind === 'prospectus');
      const pctSum = pro.reduce((s, x) => s + (fin(x.r.pct) ? x.r.pct : 0), 0);
      out += `<div style="font-family:var(--mono);font-size:9.5px;color:var(--ink-faint);margin:${held.length ? 12 : 4}px 0 4px">WHO OWNS ${esc(T)} - COMPANIES${pro.length ? ` · ${pro.length} from the prospectus hold ${pctSum.toFixed(1)}%` : ''}</div>
        <div style="overflow-x:auto"><table class="sb-table" style="width:100%;min-width:600px"><thead><tr><th style="text-align:left">Holder</th><th style="text-align:left">Stake</th><th>Value now</th><th>Fully converted</th><th>Cash paid</th><th>Gain on cost</th><th style="text-align:left">Checked</th></tr></thead><tbody>
        ${rows.slice(0, 15).map(({ r, m }) => `<tr><td style="text-align:left">${tick(r.holder)}${ctx.name(r.holder) ? ` <span style="color:var(--ink-faint)">${esc(ctx.name(r.holder))}</span>` : ''}</td>
            <td style="text-align:left">${stakeCell(r, doc)}</td><td>${money(m.value)}${m.live ? '' : '*'}</td>
            <td title="${esc(r.maxWhy || '')}">${m.valueMax != null ? money(m.valueMax) : '—'}</td>
            <td title="${esc((r.cost || {}).how || '')}">${m.cost != null ? money(m.cost) + (r.cost.partial ? '+' : '') : '—'}</td>
            <td>${m.gain != null ? `<span style="color:${m.gain >= 0 ? 'var(--pos)' : 'var(--neg)'}">${money(m.gain)}</span>` : '—'}</td>
            <td style="text-align:left;font-size:9.5px">${sourceCell(r, doc)}</td></tr>`).join('')}</tbody></table></div>`;
    }
    const h = (doc.holdings || {})[T];
    out += note(esc(doc.accounting || ''))
      + note(`* at the SEC run's price (${esc(String(doc.pricesAsOf || '').slice(0, 10))}) - the stock book has no live price for it. "+" = earlier payments not itemised, so no gain is shown.`
        + (h && h.sharesOutstanding ? ` ${esc(T)}: ${(+h.sharesOutstanding.value).toLocaleString('en-US')} shares (${esc(h.sharesOutstanding.how || '')}).` : '')
        + (h && h.classes && h.classes.N ? ` ${esc(h.classes.N)}.` : ''));
    return head + out;
  }

  async function renderInto(hostId, ticker) {
    const host = typeof document !== 'undefined' ? document.getElementById(hostId) : null;
    if (!host || !ticker) return;
    const doc = await load();
    if (!host.isConnected) return;
    const h = html(doc, ticker);
    host.innerHTML = h ? `<div class="company-card">${h}</div>` : '';
    host.querySelectorAll('[data-stake-t]').forEach(a => a.addEventListener('click', e => {
      e.preventDefault();
      const t = a.getAttribute('data-stake-t');
      if (t && typeof lookupTicker === 'function') lookupTicker(t);
    }));
  }

  window.Stakes = { version: VER, load, html, renderInto, _marked: marked, _usd: usd };
})();
