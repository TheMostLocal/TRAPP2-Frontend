// ============================================================
//  >>> DESTINATION: TheMostLocal/TRAPP2-Frontend
//  >>> FILE PATH:   signals.js      (index.html loads it after quantdesk.js)
//
//  z217 - THE QUANT SIGNAL LIBRARY on the Quant tab, under the quant book: every quant-style buy and sell signal the
//  system tests (TRAPP2-ANALYTICS pipeline/signal_lab.py -> data/signals/library.json), each with its formula and,
//  for every kind of asset (stocks, ETFs, indices, gold, silver, crypto, commodities, rates, FX, volatility), the
//  verdict of a 2006-2026 event study - supported / inconclusive / too few / rejected - with the out-of-sample
//  numbers behind it; then the latest session's events (data/signals/active.json) - which names fired which
//  signal, supported ones first - and each signal's live record (graded when its horizon passes). Supported signals
//  feed the bot ("quantEvent" in its score) and the quant book's event_reversal strategy (shadow until its lab
//  approves it). Read-only; nothing stored.
// ============================================================
(function () {
  'use strict';
  if (typeof window === 'undefined' || window.__valuatioSignals) return;
  window.__valuatioSignals = true;

  const RAW = () => (typeof GH_RAW !== 'undefined' ? GH_RAW : 'https://raw.githubusercontent.com/TheMostLocal');
  const SCOPES = [['equity', 'Stocks'], ['etf', 'ETFs'], ['index', 'Indices'], ['gold', 'Gold'], ['silver', 'Silver'], ['crypto', 'Crypto'],
    ['commodity', 'Commod.'], ['rates', 'Rates'], ['fx', 'FX'], ['vol', 'Vol']];
  const VCOL = { supported: 'var(--pos)', rejected: 'var(--neg)', inconclusive: 'var(--ink-dim)', 'too few': 'var(--ink-faint)' };
  const VSYM = { supported: '✓', rejected: '✕', inconclusive: '~', 'too few': '·' };
  const st = { lib: null, act: null, at: 0, open: {}, filter: 'supported' };
  const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const num = v => (typeof v === 'number' && isFinite(v) ? v : null);
  const bp = v => (num(v) == null ? '—' : `${v > 0 ? '+' : v < 0 ? '−' : ''}${Math.abs(v).toFixed(1)} bp`);
  const col = v => (num(v) == null ? 'var(--ink-faint)' : v > 0 ? 'var(--pos)' : v < 0 ? 'var(--neg)' : 'var(--ink-dim)');
  const dshort = iso => { const p = String(iso || '').split('-'); if (p.length < 3) return String(iso || ''); return new Date(Date.UTC(+p[0], +p[1] - 1, +p[2], 12)).toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric', timeZone: 'UTC' }); };

  async function load(force) {
    if (!force && st.lib && Date.now() - st.at < 600000) return;
    const b = Math.floor(Date.now() / (force ? 1000 : 600000));
    const get = p => fetch(`${RAW()}/TRAPP2-ANALYTICS/main/data/signals/${p}?_=${b}`, { cache: 'no-cache' }).then(r => (r.ok ? r.json() : null)).catch(() => null);
    const [lib, act] = await Promise.all([get('library.json'), get('active.json')]);
    if (lib) st.lib = lib;
    if (act) st.act = act;
    st.at = Date.now();
  }

  const card = (title, inner, sub) => `<div class="company-card" style="margin:0 0 14px"><div style="font-family:var(--mono);font-size:10px;letter-spacing:.12em;color:var(--ink-dim);text-transform:uppercase">${title}</div>${sub ? `<div style="font-family:var(--mono);font-size:9.5px;color:var(--ink-faint);margin-top:3px;line-height:1.5">${sub}</div>` : ''}<div style="margin-top:10px">${inner}</div></div>`;
  const side = s => `<span style="font-family:var(--mono);font-size:9px;font-weight:700;letter-spacing:.08em;padding:1px 6px;border-radius:3px;color:var(--bg);background:${s === 'buy' ? 'var(--pos)' : 'var(--neg)'}">${s === 'buy' ? 'BUY' : 'SELL'}</span>`;

  function bestScope(s) {
    const xs = Object.entries(s.scopes || {}).filter(([, r]) => r && r.test && r.test.blocks);
    xs.sort((a, b) => ((b[1].verdict === 'supported') - (a[1].verdict === 'supported')) || ((b[1].test.t || -99) - (a[1].test.t || -99)));
    return xs[0] || null;
  }

  function libraryCard() {
    const lib = st.lib;
    if (!lib) return card('Quant signal library', '<div style="font-family:var(--mono);font-size:10.5px;color:var(--ink-faint);line-height:1.6">Not built yet - TRAPP2-ANALYTICS → Actions → Analytics refresh (03:00 UTC after a trading day) writes data/signals/library.json.</div>');
    const cnt = {};
    (lib.signals || []).forEach(s => Object.values(s.scopes || {}).forEach(r => { cnt[r.verdict] = (cnt[r.verdict] || 0) + 1; }));
    const head = `<div style="display:flex;flex-wrap:wrap;gap:6px 14px;font-family:var(--mono);font-size:10.5px;margin-bottom:10px">${['supported', 'inconclusive', 'too few', 'rejected'].map(v => `<span style="color:${VCOL[v]}">${VSYM[v]} ${cnt[v] || 0} ${v}</span>`).join('')}<span style="color:var(--ink-faint)">signal × asset class · ${(lib.signals || []).length} signals · session ${esc(lib.session)}</span></div>`;
    const rows = (lib.signals || []).map(s => {
      const chips = SCOPES.filter(([k]) => s.scopes && s.scopes[k]).map(([k, l]) => {
        const r = s.scopes[k], te = r.test || {};
        const t = `${l}: ${r.verdict} · out of sample (2018+) ${s.side === 'sell' ? 'short' : 'long'} edge ${bp(te.mean)} net over ${s.h} sessions, t ${te.t ?? '—'}, right ${te.hit ?? '—'}% · ${te.events ?? 0} events in ${te.blocks ?? 0} blocks${r.q != null ? ' · q ' + r.q : ''}`;
        return `<span title="${esc(t)}" style="font-family:var(--mono);font-size:9.5px;padding:2px 6px;border:1px solid ${VCOL[r.verdict] || 'var(--rule)'};color:${VCOL[r.verdict] || 'var(--ink-dim)'};border-radius:10px;white-space:nowrap">${VSYM[r.verdict] || ''} ${l}</span>`;
      }).join('');
      const b = bestScope(s), lv = s.live;
      const best = b ? `<span>best 2018+: ${esc((SCOPES.find(x => x[0] === b[0]) || [b[0], b[0]])[1])} ${s.side === 'sell' ? 'short' : 'long'} edge <strong style="color:${col(b[1].test.mean)}">${bp(b[1].test.mean)}</strong> · t ${b[1].test.t ?? '—'} · right ${b[1].test.hit ?? '—'}% · ${b[1].test.events} events</span>` : '<span>no out-of-sample events</span>';
      const live = lv && lv.graded ? `<span>live: ${lv.right}/${lv.graded} right · ${bp(lv.mean)} avg</span>` : '<span style="color:var(--ink-faint)">live: none graded yet</span>';
      return `<div style="padding:10px 0;border-top:1px solid var(--rule)">
        <div style="display:flex;flex-wrap:wrap;align-items:baseline;gap:6px 10px">${side(s.side)}<strong style="font-family:var(--serif);font-size:15px">${esc(s.name)}</strong><span style="font-family:var(--mono);font-size:9.5px;color:var(--ink-faint)">${esc(s.id)} · ${s.h} session${s.h === 1 ? '' : 's'}</span></div>
        <div style="font-family:var(--mono);font-size:10.5px;color:var(--ink);margin:4px 0 2px">${esc(s.formula)}</div>
        <div style="font-family:var(--mono);font-size:9.5px;color:var(--ink-dim);line-height:1.5;margin-bottom:6px">${esc(s.why)}</div>
        <div style="display:flex;flex-wrap:wrap;gap:5px;margin-bottom:6px">${chips}</div>
        <div style="display:flex;flex-wrap:wrap;gap:4px 14px;font-family:var(--mono);font-size:9.5px;color:var(--ink-dim)">${best}${live}</div></div>`;
    }).join('');
    const note = `<div style="font-family:var(--mono);font-size:9px;color:var(--ink-faint);line-height:1.6;margin-top:10px">${esc(lib.method || '')} Edge = the move in the signal's direction (a sell's + is the price falling), after costs and the asset's own drift; right = the share of events that moved its way. Supported = out-of-sample (2018+) mean net of costs > 0 at t ≥ ${lib.rules?.tTest ?? 2}, the same sign in 2006–2017 at t ≥ ${lib.rules?.tTrain ?? 1}, ≥ ${lib.rules?.minBlocks ?? 20} independent blocks, false-discovery q ≤ ${Math.round((lib.rules?.q ?? 0.1) * 100)} %. Costs per round trip: ${Object.entries(lib.rules?.costBps || {}).map(([k, v]) => `${k} ${v} bp`).join(', ')}. Hover a chip for its numbers. Supported signals feed the bot (quantEvent) and the quant book (event_reversal, shadow until its lab approves it).</div>`;
    return card('Quant signal library · buy & sell signals, tested', head + rows + note,
      'Each signal is a formula on daily closes, judged on every history in the books - the "margin-call puke" (a 4–5σ down day) is one of them');
  }

  function eventsCard() {
    const a = st.act;
    if (!a) return '';
    const latest = a.session;
    const evs = (a.events || []).filter(e => e.d === latest);
    const f = st.filter;
    const shown = evs.filter(e => f === 'all' || (f === 'supported' ? e.verdict === 'supported' : e.verdict !== 'supported'));
    const by = {};
    shown.forEach(e => { (by[e.s] = by[e.s] || []).push(e); });
    const name = id => ((st.lib && st.lib.signals || []).find(s => s.id === id) || {}).name || id;
    const groups = Object.entries(by).sort((x, y) => y[1].length - x[1].length).map(([sid, list]) => {
      const e0 = list[0], x = e0.exp || {};
      const items = list.slice(0, 60).map(e => {
        const v = e.v || {};
        const extra = v.rsi2 != null ? `RSI2 ${v.rsi2}` : v.volx != null ? `vol ×${v.volx}` : v.stretch != null ? `stretch ${v.stretch}` : v.streak != null ? `${v.streak} down` : v.breadth != null ? `${v.breadth}% up` : v.z != null ? `z ${v.z}` : '';
        return `<button type="button" data-sigt="${esc(e.t)}" title="${esc((e.name || e.t) + ' · ' + e.scope + ' · ' + e.verdict + ' · open in Valuation')}" style="font-family:var(--mono);font-size:10px;padding:2px 7px;border:1px solid var(--rule);border-radius:10px;white-space:nowrap;background:transparent;color:var(--ink);cursor:pointer">${esc(e.t)} <span style="color:var(--ink-faint)">${esc(extra)}</span></button>`;
      }).join('');
      return `<div style="padding:8px 0;border-top:1px solid var(--rule)">
        <div style="display:flex;flex-wrap:wrap;align-items:baseline;gap:6px 10px;margin-bottom:6px">${side(e0.side)}<strong style="font-family:var(--mono);font-size:11px">${esc(name(sid))}</strong>
          <span style="font-family:var(--mono);font-size:9.5px;color:var(--ink-faint)">${list.length} name${list.length === 1 ? '' : 's'} · ${esc(e0.verdict)}${num(x.mean) != null ? ` · ${e0.side === 'sell' ? 'short' : 'long'} edge ${bp(x.mean)} net over ${x.h} sessions (2018+: t ${x.t ?? '—'}, right ${x.hit ?? '—'}%)` : ''}</span></div>
        <div style="display:flex;flex-wrap:wrap;gap:5px">${items}${list.length > 60 ? `<span style="font-family:var(--mono);font-size:10px;color:var(--ink-faint)">+${list.length - 60} more</span>` : ''}</div></div>`;
    }).join('');
    const nSup = evs.filter(e => e.verdict === 'supported').length;
    const chip = (k, l) => `<button class="seg-btn ${f === k ? 'active' : ''}" data-sigf="${k}" style="font-size:10px">${l}</button>`;
    const bar = `<div style="display:flex;flex-wrap:wrap;gap:8px;align-items:center;margin-bottom:6px"><span class="seg-control" style="font-size:10px">${chip('supported', `Supported ${nSup}`)}${chip('other', `Others ${evs.length - nSup}`)}${chip('all', `All ${evs.length}`)}</span></div>`;
    return card(`Signals that fired · ${esc(dshort(latest))} close`, bar + (groups || '<div style="font-family:var(--mono);font-size:10.5px;color:var(--ink-faint)">None in this group.</div>'),
      `${evs.length} events on ${new Set(evs.map(e => e.t)).size} names · the bot weighs the supported ones while their horizon runs; every one is graded when it ends`);
  }

  function mount() {
    const panel = document.querySelector('.tab-panel[data-panel="quant"]');
    if (!panel) return null;
    let host = document.getElementById('quant-signals');
    if (!host) {
      host = document.createElement('div');
      host.id = 'quant-signals';
      host.className = 'tab-body-pad';
      host.style.cssText = 'padding:0 32px 60px;overflow-x:auto';
      const qb = document.getElementById('quant-body');
      if (qb && qb.parentElement === panel) panel.insertBefore(host, qb.nextSibling); else panel.appendChild(host);
      host.addEventListener('click', e => {
        const b = e.target.closest('[data-sigf]');
        if (b) { st.filter = b.dataset.sigf; render(); return; }
        const t = e.target.closest('[data-sigt]');
        if (t && typeof window.openTickerInValuation === 'function') window.openTickerInValuation(t.dataset.sigt);
      });
    }
    return host;
  }
  function render() {
    const host = mount();
    if (!host) return;
    host.innerHTML = eventsCard() + libraryCard();
  }
  async function refresh(force) {
    const panel = document.querySelector('.tab-panel[data-panel="quant"]');
    if (!panel || !panel.classList.contains('active')) return;
    await load(force);
    render();
  }
  function init() {
    mount();
    const panel = document.querySelector('.tab-panel[data-panel="quant"]');
    // the tab opening (switchTab toggles .active on the panel) - however it was opened: a tab button, the menu, a link
    if (panel && typeof MutationObserver !== 'undefined') {
      let was = panel.classList.contains('active');
      new MutationObserver(() => { const on = panel.classList.contains('active'); if (on && !was) refresh(false); was = on; })
        .observe(panel, { attributes: true, attributeFilter: ['class'] });
    }
    setInterval(() => refresh(false), 300000);
    setTimeout(() => refresh(false), 1500);
  }
  window.QuantSignals = { refresh: () => refresh(true) };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init); else init();
})();
