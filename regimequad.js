// ============================================================
//   regimequad.js - z338 (Opus, 12-29): one read of the macro picture - the quad and the regime on the same axes.
//
//   Collin 12-29 0841 ET (STATUS entry 130): "get quad and regime to agree (disagreement unhealthy)… Regime: good; make
//   quad agree… not wise to show the regime and its confidence up here if it isn't 100 % agreeing with the quad".
//
//   Why they seemed to disagree (12-29): the quad is a growth / inflation call (the market nowcast: Quad 1, Goldilocks),
//   the regime engine a six-way market mood (neutral, 76 % likely). They answer different questions, and the header
//   printed the engine's "98 % confidence" - which is its average SIGNAL COVERAGE (classify_regime.py), not how likely
//   'neutral' is. And one input reads opposite ways: falling oil is 'bearish' to the regime engine, 'inflation ↓' to the
//   quad.
//   Here the regime engine's own signal scores are put on the quad's two axes - growth (macro, trend, breadth, credit,
//   volatility, crypto, copper) and inflation (oil's 60-day move) - so both say a quad and can be compared:
//     agree       the regime's signals land in the same quad
//     close       a close call: they land on a line (an axis within ±0.05) - they fit the quad on either side of it
//     disagree    a different quad, clearly
//   Pure maths in regimeImpliedQuad / macroHouseView (tested); macroAgreementHtml draws the card for Regime and Macro Quad.
// ============================================================
(function () {
  const g = typeof window !== 'undefined' ? window : globalThis;
  const esc = s => (typeof g.escapeHtml === 'function' ? g.escapeHtml(s) : String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c])));
  const clamp = x => Math.max(-1, Math.min(1, x));
  const num = v => (v == null || v === '' ? null : (isFinite(Number(v)) ? Number(v) : null));
  const NAMES = { 1: 'Goldilocks', 2: 'Reflation', 3: 'Stagflation', 4: 'Deflation' };
  const AXES = { 1: 'growth ↑ · inflation ↓', 2: 'growth ↑ · inflation ↑', 3: 'growth ↓ · inflation ↑', 4: 'growth ↓ · inflation ↓' };
  const LINE = 0.05;
  const G_WEIGHTS = [['macro', 1], ['trend', 1], ['breadth', 1], ['liquidity', 1], ['volatility', 0.75], ['crypto', 0.5]];

  // the regime engine's scores on the quad's axes
  function impliedQuad(snap) {
    const s = snap && snap.scores;
    if (!s) return null;
    const notes = snap.signal_notes || {};
    const com = notes.commodity || {};
    let gs = 0, gw = 0;
    const parts = [];
    for (const [k, w] of G_WEIGHTS) {
      const v = num(s[k]);
      if (v == null) continue;
      gs += w * v; gw += w; parts.push([k, v, w]);
    }
    const cu = num(com.copper_60d_return);
    if (cu != null) { const v = clamp(cu / 0.15); gs += 0.5 * v; gw += 0.5; parts.push(['copper', v, 0.5]); }
    const growth = gw ? gs / gw : null;
    const oilRet = num(com.oil_60d_return);
    const inflation = oilRet != null ? clamp(oilRet / 0.15) : num(s.commodity);
    if (growth == null || inflation == null) return null;
    const quad = growth >= 0 ? (inflation < 0 ? 1 : 2) : (inflation >= 0 ? 3 : 4);
    const onGrowthLine = Math.abs(growth) < LINE, onInflationLine = Math.abs(inflation) < LINE;
    const alt = new Set([quad]);
    if (onGrowthLine) alt.add({ 1: 4, 4: 1, 2: 3, 3: 2 }[quad]);
    if (onInflationLine) alt.add({ 1: 2, 2: 1, 3: 4, 4: 3 }[quad]);
    return { growth, inflation, quad, onGrowthLine, onInflationLine, fits: [...alt], parts, oilRet };
  }

  function topProb(snap) {
    const p = (snap && (snap.current_probabilities || snap.probabilities)) || null;
    if (!p || typeof p !== 'object') return null;
    const best = Object.entries(p).filter(([, v]) => isFinite(v)).sort((a, b) => b[1] - a[1])[0];
    return best ? { regime: best[0], p: best[1] } : null;
  }

  // one read: the quad (the nowcast, or the official GDP / CPI one), and how the regime engine's signals sit against it
  function houseView(opts = {}) {
    const st = (typeof state !== 'undefined' ? state : g.state) || {};   // eslint-disable-line no-undef
    const snap = opts.regime !== undefined ? opts.regime : st.marketRegime;
    let quad = opts.quad != null ? opts.quad : (st.macro && st.macro.current && st.macro.current.quad) || null;
    if (quad == null && opts.quad === undefined) {
      try {
        const kept = JSON.parse(localStorage.getItem('valuatio.lastQuad.v1') || 'null');
        if (kept && kept.quad && Date.now() - (kept.at || 0) < 3 * 864e5) quad = kept.quad;
      } catch (e) {}
    }
    quad = quad != null ? Number(quad) : null;
    const imp = impliedQuad(snap);
    const top = topProb(snap);
    let verdict = null;
    if (quad && imp) verdict = imp.quad === quad && !imp.onGrowthLine && !imp.onInflationLine ? 'agree' : imp.fits.includes(quad) ? 'close' : 'disagree';
    const sign = x => (x >= 0 ? '+' : '−') + Math.abs(x).toFixed(2);
    let say = '';
    if (verdict === 'agree') say = `the regime's own signals land in Quad ${quad} too (growth ${sign(imp.growth)} · inflation ${sign(imp.inflation)})`;
    else if (verdict === 'close') {
      const axis = imp.onGrowthLine && imp.onInflationLine ? 'both lines' : imp.onGrowthLine ? 'the growth line' : 'the inflation line';
      const firm = imp.onGrowthLine && !imp.onInflationLine ? `inflation ${imp.inflation < 0 ? '↓' : '↑'} agrees (${sign(imp.inflation)})` : !imp.onGrowthLine ? `growth ${imp.growth >= 0 ? '↑' : '↓'} agrees (${sign(imp.growth)})` : 'neither axis is clear';
      say = `a close call: the regime's signals sit on ${axis} (growth ${sign(imp.growth)}, inflation ${sign(imp.inflation)}) - ${firm}; they fit Quad ${imp.fits.join(' or Quad ')}, so they neither confirm nor contradict Quad ${quad}`;
    } else if (verdict === 'disagree') say = `the regime's signals land in Quad ${imp.quad} (${AXES[imp.quad]}: growth ${sign(imp.growth)} · inflation ${sign(imp.inflation)}) - a mixed read`;
    return { quad, name: quad ? NAMES[quad] : null, axes: quad ? AXES[quad] : null, implied: imp, verdict, say, top,
             coverage: snap && isFinite(snap.confidence) ? snap.confidence : null, regime: snap ? snap.regime : null };
  }

  function cardHtml(opts = {}) {
    const v = houseView(opts);
    if (!v.quad && !v.implied) return '';
    const st = (typeof state !== 'undefined' ? state : g.state) || {};   // eslint-disable-line no-undef
    const qd = g._quadDoc || {}, off = qd.official || qd.officialLatest;
    const col = v.verdict === 'agree' ? 'var(--pos)' : v.verdict === 'close' ? 'var(--data-amber, #d4a24c)' : v.verdict === 'disagree' ? 'var(--neg)' : 'var(--ink-dim)';
    const lineName = v.implied && v.implied.onGrowthLine && v.implied.onInflationLine ? 'BOTH LINES' : v.implied && v.implied.onGrowthLine ? 'THE GROWTH LINE' : 'THE INFLATION LINE';
    const badge = v.verdict === 'agree' ? 'AGREE' : v.verdict === 'close' ? `CLOSE CALL · ON ${lineName}` : v.verdict === 'disagree' ? 'MIXED READ' : 'ONE SIDE MISSING';   // z343 (SR-197): was 'CONSISTENT - ON A LINE'
    const pct = x => Math.round(x * 100) + '%';
    const label = v.regime && typeof REGIME_LABELS !== 'undefined' && REGIME_LABELS[v.regime] ? REGIME_LABELS[v.regime].label : (v.regime || '—');   // eslint-disable-line no-undef
    const rows = [
      ['Growth / inflation quad (market nowcast)', v.quad ? `Quad ${v.quad} · ${v.name} <span style="color:var(--ink-faint)">(${v.axes})</span>` : '<span style="color:var(--ink-faint)">not loaded yet</span>'],
      off && off.quad ? ['Official GDP / CPI quad (lags ~2 months)', `Quad ${off.quad} · ${NAMES[off.quad] || ''}`] : null,
      v.implied ? ['The regime engine, on the same two axes', `Quad ${v.implied.quad} · ${NAMES[v.implied.quad]} <span style="color:var(--ink-faint)">(growth ${(v.implied.growth >= 0 ? '+' : '−') + Math.abs(v.implied.growth).toFixed(2)} · inflation ${(v.implied.inflation >= 0 ? '+' : '−') + Math.abs(v.implied.inflation).toFixed(2)}${v.implied.oilRet != null ? `, oil ${v.implied.oilRet < 0 ? '−' : '+'}${Math.abs(v.implied.oilRet * 100).toFixed(0)}% in 60 days` : ''})</span>`] : null,
      v.regime ? ['The regime engine\'s own label', `${esc(label)}${v.top ? ` · ${pct(v.top.p)} likely` : ''}${v.coverage != null ? ` <span style="color:var(--ink-faint)" title="classify_regime.py: the average of its signals' confidences - how much of its data it had, not how likely the regime is">· signal coverage ${pct(v.coverage)}</span>` : ''}`] : null,
    ].filter(Boolean);
    return `<div class="macro-agreement company-card" style="margin:12px 0;border-left:3px solid ${col}">
      <div style="display:flex;justify-content:space-between;align-items:baseline;gap:8px;flex-wrap:wrap">
        <h4 style="margin:0">One read of the macro picture</h4>
        <span style="font-family:var(--mono);font-size:10px;font-weight:700;color:${col}">${badge}</span>
      </div>
      <table style="width:100%;border-collapse:collapse;margin-top:8px">${rows.map(([k, val]) => `<tr><td style="font-family:var(--mono);font-size:10px;color:var(--ink-dim);padding:3px 8px 3px 0;vertical-align:top;width:44%">${k}</td><td style="font-size:11.5px;padding:3px 0">${val}</td></tr>`).join('')}</table>
      ${v.say ? `<div style="font-size:11px;color:var(--ink-dim);margin-top:6px;line-height:1.5">${esc(v.say.charAt(0).toUpperCase() + v.say.slice(1))}.${off && off.quad && v.quad && off.quad !== v.quad ? ` The official GDP / CPI quad says Quad ${off.quad} - it trails the market nowcast by about two months.` : ''}</div>` : ''}
      <div style="font-family:var(--mono);font-size:9px;color:var(--ink-faint);margin-top:6px;line-height:1.5">The regime engine names a market mood (six kinds); the quad names where growth and inflation are heading. Its scores are put on the quad's axes - growth: macro, trend, breadth, credit, volatility, crypto, copper; inflation: oil's 60-day move - so the two can be compared. 'Neutral' there is a weak overall score, not a different quad.</div>
    </div>`;
  }

  // the header: the quad when one is known (the regime engine's coverage % is not a probability - it is not shown there)
  function badgeParts(r) {
    const v = houseView(r ? { regime: r } : {});
    if (!v.quad) {
      const t = v.top;
      return { label: 'REGIME', value: null, meta: t ? `${Math.round(t.p * 100)}% likely` : '', border: null, title: 'The regime engine\'s market mood. The growth / inflation quad has not loaded yet.' };
    }
    const meta = v.verdict === 'agree' ? 'regime agrees' : v.verdict === 'close' ? 'regime: a close call' : v.verdict === 'disagree' ? `regime reads Quad ${v.implied.quad}` : 'regime not loaded';
    return { label: v.verdict === 'disagree' ? 'MACRO · MIXED READ' : 'MACRO', value: `Quad ${v.quad} · ${v.name}`, meta,
             border: v.verdict === 'agree' ? 'var(--pos)' : v.verdict === 'disagree' ? 'var(--data-amber, #d4a24c)' : null,
             title: `Growth / inflation quad (market nowcast): Quad ${v.quad} · ${v.name} (${v.axes}). ${v.say ? v.say.charAt(0).toUpperCase() + v.say.slice(1) + '.' : ''} Open the regime detail for the engine's own read.` };
  }

  // z350 (R4): on a first visit the header had no quad until the Macro page was opened, so it fell back to the engine's
  // 'neutral'. The day's quad is one small file: read once a page load, kept for the next visit, and the badge redrawn.
  let primed = null;
  function primeQuad() {
    if (primed) return primed;
    primed = (async () => {
      const st = (typeof state !== 'undefined' ? state : g.state) || {};   // eslint-disable-line no-undef
      if (st.macro && st.macro.current && st.macro.current.quad) return st.macro.current.quad;
      const base = typeof g.resolveMacroBase === 'function' ? g.resolveMacroBase() : null;
      if (!base) return null;
      const res = await fetch(base + 'quad.json', { cache: 'no-store' });
      const doc = res.ok ? await res.json() : null, q = doc && doc.current && Number(doc.current.quad);
      if (!(q >= 1 && q <= 4)) return null;
      if (!g._quadDoc) g._quadDoc = doc;
      try { localStorage.setItem('valuatio.lastQuad.v1', JSON.stringify({ quad: q, at: Date.now() })); } catch (e) {}
      if (typeof g.renderRegimeBadge === 'function') g.renderRegimeBadge();
      return q;
    })().catch(() => { primed = null; return null; });       // a failed read is tried again at the next draw
    return primed;
  }

  Object.assign(g, { primeQuad, regimeImpliedQuad: impliedQuad, macroHouseView: houseView, macroAgreementHtml: cardHtml, macroBadgeParts: badgeParts });
})();
