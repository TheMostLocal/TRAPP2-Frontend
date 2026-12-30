/* ==========================================================================
   patterns.js — Patterns & Templates (z83, WIP; z222: drawn on the TA chart)

   For the TA ticker:
     • the price line coloured by the Minervini trend-template score, with the
       50/150/200-day SMAs
     • for the chosen template: every historical identification the backend
       engine made (pivots, neckline, confirmation, target, outcome) and the
       CURRENT candidate with each rule's pass/fail — so you can read the
       template yourself ("guide" mode) with or without the system's calls
     • the track record: this ticker's identifications + success rate, and the
       template's universe-wide record (backtest + live) with 95% CIs and edge
       vs the unconditional baseline
   z222 (owner 12-18: "instead of making a new chart below can we just keep the
   same chart. I really like the look of the patterns chart and the color looks
   great"): the colouring, the SMAs, the calls and the guide are drawn ON the
   Technical Analysis chart (tachart.js asks window.PatternsOverlay); this card
   keeps the template menu, the checklist, the record and the signals. The range
   follows the TA chart's range buttons.

   Data: TRAPP2-ANALYTICS/data/patterns/{current,stats,signals}.json and
   records/<TICKER>.json (written by pipeline/scan_patterns.py); prices = the TA
   chart's own daily history. Geometry is drawn at the exact bar/price of each
   pivot (bar-index x-axis, so weekends don't distort it).
   Loaded after app.js; uses app globals when present, never requires them.
   ========================================================================== */
(function () {
  'use strict';
  const VER = 'z365';
  const $ = (s, r) => (r || document).querySelector(s);
  const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const base = () => {
    try { if (typeof ANALYTICS_BASE !== 'undefined') return ANALYTICS_BASE + 'patterns/'; } catch (e) {}
    try { if (typeof GH_RAW !== 'undefined') return GH_RAW + '/TRAPP2-ANALYTICS/main/data/patterns/'; } catch (e) {}
    return 'https://raw.githubusercontent.com/TheMostLocal/TRAPP2-ANALYTICS/main/data/patterns/';
  };

  const P = { current: null, stats: null, signals: null, loadedAt: 0, rec: {},
              ticker: null, tpl: 'minervini', showCalls: true, showGuide: true };
  const STATUS = {
    success:     { c: 'var(--green,#6cc28a)', g: '✓', t: 'Success — target reached' },
    failure:     { c: 'var(--red,#d97a6c)',   g: '✗', t: 'Failure — stopped out after confirmation' },
    invalidated: { c: 'var(--red,#d97a6c)',   g: '⨯', t: 'Invalidated — broke out the other way (misidentified)' },
    expired:     { c: 'var(--ink-faint,#6e6a5f)', g: '○', t: 'Expired — never confirmed' },
    timeout:     { c: 'var(--amber,#e0b04c)', g: '◔', t: 'Timeout — neither target nor stop in 60 bars' },
    confirmed:   { c: '#5aa9e6', g: '◆', t: 'Confirmed — in progress' },
    open:        { c: '#5aa9e6', g: '◇', t: 'Open — not enough bars to judge yet' },
  };
  const PIVOT_LABELS = { hs_top: ['LS', 'T1', 'H', 'T2', 'RS'], hs_bottom: ['LS', 'P1', 'H', 'P2', 'RS'],
                         double_top: ['P1', 'T', 'P2'], double_bottom: ['B1', 'P', 'B2'],
                         cup_handle: ['Rim', 'Cup', 'Rim', 'Handle'], bull_flag: ['Base', 'Pole', 'Flag'],
                         bear_flag: ['Top', 'Pole', 'Flag'], asc_triangle: ['R1', 'S1', 'R2', 'S2'],
                         desc_triangle: ['S1', 'R1', 'S2', 'R2'], breakout_52w: ['52W hi', 'Breakout'],
                         flat_base: ['Base', 'Low', 'High', 'Pivot'], high_tight_flag: ['Pole low', 'Pole high', 'Flag'] };
  // VCP has 2 or 3 contractions -> label by position (H1 L1 H2 L2 ...)
  const labelsFor = (tpl, pv) => PIVOT_LABELS[tpl] ||
    pv.map((p, k) => (p[2] === 'H' ? 'H' : 'L') + (Math.floor(k / 2) + 1));
  const GROUPS = [['Trend templates', ['minervini']],
                  ['Reversal patterns', ['hs_top', 'hs_bottom', 'double_top', 'double_bottom']],
                  ['Continuation patterns', ['vcp', 'cup_handle', 'flat_base', 'high_tight_flag', 'bull_flag', 'bear_flag', 'asc_triangle', 'desc_triangle']],
                  ['Breakouts', ['breakout_52w']]];

  async function getJSON(url) {
    const r = await fetch(url, { cache: 'no-cache' });
    if (!r.ok) throw new Error(`HTTP ${r.status}`);
    return r.json();
  }
  let sharedPending = null;                    // z333: one load at a time (the 1.2 s poll started a new one each tick)
  async function loadShared(force) {
    if (!force && P.current && Date.now() - P.loadedAt < 30 * 60 * 1000) return;
    if (sharedPending) return sharedPending;
    sharedPending = (async () => {
      const b = base();
      const [cur, st, sg] = await Promise.all([getJSON(b + 'current.json'), getJSON(b + 'stats.json'),
                                               getJSON(b + 'signals.json').catch(() => null)]);
      P.current = cur; P.stats = st; P.signals = sg; P.loadedAt = Date.now();
    })();
    try { return await sharedPending; } finally { sharedPending = null; }
  }
  async function loadRecord(t) {
    if (P.rec[t] !== undefined) return P.rec[t];
    try { P.rec[t] = await getJSON(base() + 'records/' + encodeURIComponent(t.replace('/', '_')) + '.json'); }
    catch (e) { P.rec[t] = null; }
    return P.rec[t];
  }
  // ---- indicators (same definitions as patterns_engine.py) ----
  function sma(c, n) {
    const o = new Array(c.length).fill(null); let s = 0;
    for (let i = 0; i < c.length; i++) { s += c[i]; if (i >= n) s -= c[i - n]; if (i >= n - 1) o[i] = s / n; }
    return o;
  }
  // Per-bar Minervini score from the 9 PRICE criteria (RS needs the whole
  // universe, so it's only known for today - shown in the checklist).
  function priceScores(c) {
    const s50 = sma(c, 50), s150 = sma(c, 150), s200 = sma(c, 200), out = new Array(c.length).fill(null);
    for (let i = 252; i < c.length; i++) {
      if (s200[i] == null || s200[i - 22] == null) continue;
      let hi = -Infinity, lo = Infinity;
      for (let k = i - 251; k <= i; k++) { if (c[k] > hi) hi = c[k]; if (c[k] < lo) lo = c[k]; }
      const p = c[i];
      out[i] = (p > s50[i]) + (p > s150[i]) + (p > s200[i]) + (s50[i] > s150[i]) + (s50[i] > s200[i]) +
               (s150[i] > s200[i]) + (p >= lo * 1.3) + (p >= hi * 0.75) + (s200[i] > s200[i - 22]);
    }
    return { s50, s150, s200, score: out };
  }
  function scoreColor(s) {          // 0 (red) → 4.5 (amber) → 9 (teal)
    if (s == null) return 'var(--ink-faint,#6e6a5f)';
    const t = Math.max(0, Math.min(1, s / 9));
    const a = [217, 122, 108], m = [224, 176, 76], z = [64, 214, 214];
    const mix = (x, y, u) => x.map((v, i) => Math.round(v + (y[i] - v) * u));
    const rgb = t < 0.5 ? mix(a, m, t / 0.5) : mix(m, z, (t - 0.5) / 0.5);
    return `rgb(${rgb[0]},${rgb[1]},${rgb[2]})`;
  }

  // ---- styles ----
  function injectCSS() {
    if ($('#pat-css')) return;
    const st = document.createElement('style'); st.id = 'pat-css';
    st.textContent = `
#pat-card{margin:14px 0}
#pat-card .pat-bar{display:flex;flex-wrap:wrap;gap:8px;align-items:center;margin:4px 0 10px}
#pat-card select,#pat-card .pat-seg button{background:var(--bg-elev,#14161a);color:var(--ink,#f0e7d0);border:1px solid var(--rule,#2d2d33);font-family:var(--mono,monospace);font-size:11px;padding:5px 8px;border-radius:4px}
#pat-card .pat-seg button.on{border-color:var(--amber,#e0b04c);color:var(--amber,#e0b04c)}
#pat-card label{font-family:var(--mono,monospace);font-size:11px;color:var(--ink-dim,#b8b1a4);display:flex;gap:4px;align-items:center}
#pat-card .pat-grid{display:grid;grid-template-columns:minmax(0,1fr) minmax(0,1fr);gap:12px}
@media (max-width:900px){#pat-card .pat-grid{grid-template-columns:1fr}}
#pat-card .pat-box{background:var(--bg-card,#1a1d22);border:1px solid var(--rule,#2d2d33);border-radius:6px;padding:10px;font-family:var(--mono,monospace);font-size:11px;color:var(--ink,#f0e7d0)}
#pat-card .pat-box h4{margin:0 0 8px;font-size:11px;letter-spacing:.04em;color:var(--ink-dim,#b8b1a4);font-weight:600}
#pat-card .pat-row{display:flex;justify-content:space-between;gap:8px;padding:2px 0}
#pat-card .ok{color:var(--green,#6cc28a)} #pat-card .no{color:var(--red,#d97a6c)} #pat-card .dim{color:var(--ink-faint,#6e6a5f)}
#pat-card table{width:100%;border-collapse:collapse;font-family:var(--mono,monospace);font-size:10.5px}
#pat-card th,#pat-card td{padding:3px 6px;border-bottom:1px solid var(--rule,#2d2d33);text-align:right;white-space:nowrap}
#pat-card th:first-child,#pat-card td:first-child{text-align:left}
#pat-card .pat-scroll{max-height:260px;overflow:auto}
#pat-card .pat-note{font-family:var(--mono,monospace);font-size:10px;color:var(--ink-faint,#6e6a5f);margin-top:6px;line-height:1.5}
#pat-card .pat-sig{cursor:pointer} #pat-card .pat-sig:hover td{color:var(--amber,#e0b04c)}
#pat-pred{font-family:var(--mono,monospace);font-size:11px;color:var(--ink-dim,#b8b1a4);margin:6px 2px 2px;display:flex;flex-wrap:wrap;gap:4px 10px;align-items:baseline}
#pat-pred .k{color:var(--ink-faint,#6e6a5f);letter-spacing:.04em}
#pat-pred .v{color:var(--ink,#f0e7d0)} #pat-pred .up{color:var(--green,#6cc28a)} #pat-pred .dn{color:var(--red,#d97a6c)}
#pat-pred a{color:var(--ink-faint,#6e6a5f);cursor:pointer;text-decoration:underline dotted}
#pat-pred a:hover{color:var(--amber,#e0b04c)}`;
    document.head.appendChild(st);
  }

  function ensureCard() {
    let card = $('#pat-card');
    if (card) return card;
    const panel = $('.val-subpanel[data-subpanel="ta"]');
    const grid = (panel && $('.ta-analytics-grid', panel)) || $('.ta-analytics-grid');
    if (!grid) return null;
    injectCSS();
    card = document.createElement('section');
    card.className = 'ta-card'; card.id = 'pat-card';
    card.innerHTML = `<h3>Patterns &amp; Templates <span class="dim" style="font-size:10px;font-weight:400">· drawn on the chart above · statistically tracked · WIP</span></h3>
      <div class="pat-bar">
        <select id="pat-tpl" title="Which template's calls and guide are drawn on the chart"></select>
        <label title="Draw every identification the engine made (and its outcome)"><input type="checkbox" id="pat-calls" checked> system calls</label>
        <label title="Draw the latest candidate for this template with its rule checklist — read it yourself"><input type="checkbox" id="pat-guide" checked> template guide</label>
        <span class="dim" id="pat-asof" style="margin-left:auto;font-family:var(--mono);font-size:10px"></span>
      </div>
      <div class="pat-note" id="pat-legend" style="margin:0 0 10px"></div>
      <div class="pat-grid">
        <div class="pat-box" id="pat-check"></div>
        <div class="pat-box" id="pat-stats"></div>
      </div>
      <div class="pat-grid" style="margin-top:10px">
        <div class="pat-box"><h4>TRACK RECORD — THIS TICKER</h4><div class="pat-scroll" id="pat-record"></div></div>
        <div class="pat-box"><h4>ACTIVE SIGNALS — LAST 10 BARS</h4><div class="pat-scroll" id="pat-signals"></div></div>
      </div>
      <div class="pat-note">Close-based detection (daily closes, no intraday wicks), no lookahead: a pattern is only identified on the bar its last pivot became knowable, and is then judged only by later bars. Success = target before the stop within 60 bars of confirmation (measured move for H&amp;S, doubles, triangles, cup &amp; handle; the pole for flags; 2R for VCP and 52-week breakouts); unsuccessful = invalidated (broke out the other way), expired (never confirmed in 40 bars) or stopped out. Minervini = fresh 10/10, judged on 63-day return vs SPY. Paper research — not advice.</div>`;
    // Full-width section right under the TA chart (before the analytics grid).
    grid.parentNode.insertBefore(card, grid);
    const sel = $('#pat-tpl', card);
    buildMenu(sel);
    sel.onchange = () => { P.tpl = sel.value; render(); redrawChart(); };
    $('#pat-calls', card).onchange = e => { P.showCalls = e.target.checked; redrawChart(); };
    $('#pat-guide', card).onchange = e => { P.showGuide = e.target.checked; redrawChart(); };
    return card;
  }
  function redrawChart() { try { if (typeof window.taRenderChart === 'function') window.taRenderChart(); } catch (e) {} }

  // Template menu - rebuilt from current.json once it loads, so new templates
  // published by the scanner appear without a frontend change.
  function buildMenu(sel) {
    const tpls = (P.current && P.current.templates) || { minervini: { label: 'Minervini Trend Template' } };
    if (sel.dataset.n === String(Object.keys(tpls).length)) return;
    sel.dataset.n = String(Object.keys(tpls).length);
    const seen = new Set();
    sel.innerHTML = GROUPS.map(([g, keys]) => {
      const opts = keys.filter(k => tpls[k]).map(k => { seen.add(k);
        return `<option value="${k}">${esc(tpls[k].label)}${tpls[k].direction === 'bearish' ? ' ▼' : tpls[k].direction === 'bullish' && k !== 'minervini' ? ' ▲' : ''}</option>`; }).join('');
      return opts ? `<optgroup label="${esc(g)}">${opts}</optgroup>` : '';
    }).join('') + Object.entries(tpls).filter(([k]) => !seen.has(k)).map(([k, v]) => `<option value="${k}">${esc(v.label)}</option>`).join('');
    if (!tpls[P.tpl]) P.tpl = 'minervini';
    sel.value = P.tpl;
  }

  // ---- overlay on the TA chart (z222) ----
  // ctx (from tachart.js): T, P {dates, closes, idx: Map date->bar, n}, i0..i1 the visible bars, X(bar) -> x,
  // Y(bar, nominal price) -> y in the chart's current display (price / log / % / today's dollars), fs.
  function overlay(ctx) {
    const t = ctx.T, tpl = P.tpl, H = ctx.P, idx = H.idx, all = H.closes, n = H.n;
    const cur = P.current && P.current.tickers && P.current.tickers[t];
    const rec = P.rec[t];
    const X = k => ctx.X(k), Y = (k, v) => ctx.Y(k, v);
    const inView = i => i != null && i >= ctx.i0 && i <= ctx.i1;
    const f = ctx.fs || 10.5;
    const parts = [];
    const lvlLine = (a, b, v, col, dash, w, title) => {
      if (a == null || b == null) return;
      const y1 = Y(a, v), y2 = Y(b, v); if (y1 == null || y2 == null) return;
      parts.push(`<line x1="${X(a).toFixed(1)}" x2="${X(b).toFixed(1)}" y1="${y1.toFixed(1)}" y2="${y2.toFixed(1)}" stroke="${col}" stroke-dasharray="${dash}" stroke-width="${w || 1}" opacity="0.85">${title ? `<title>${esc(title)}</title>` : ''}</line>`);
    };
    if (P.showCalls && rec && Array.isArray(rec.detections)) {
      for (const dt of rec.detections) {
        if (dt.tp !== tpl) continue;
        const ii = idx.get(dt.id);
        if (tpl === 'minervini') {
          if (!inView(ii)) continue;
          const s = STATUS[dt.st] || STATUS.open, y = Y(ii, all[ii]);
          if (y == null) continue;
          parts.push(`<path d="M${X(ii).toFixed(1)},${(y + 6).toFixed(1)} l-5,9 h10 z" fill="${s.c}"><title>Minervini 10/10 · ${dt.id} · ${esc(s.t)}${dt.ex != null ? ` · ${dt.ex > 0 ? '+' : ''}${dt.ex}% vs SPY (63d)` : ''}</title></path>`);
          continue;
        }
        const pv = (dt.pv || []).map(p => [idx.get(p[0]), p[1]]);
        if (!pv.length || pv.some(p => p[0] == null) || !pv.some(p => inView(p[0]))) continue;
        const s = STATUS[dt.st] || STATUS.open;
        if (tpl === 'breakout_52w') {
          const [hi, bo] = pv;
          if (!inView(bo[0])) continue;
          const lvl = dt.nk && dt.nk[0] ? dt.nk[0][1] : hi[1];
          lvlLine(Math.max(ctx.i0, hi[0]), bo[0], lvl, s.c, '4,3', 1, `prior 52-week high ${fmt(lvl)}`);
          const yb = Y(bo[0], all[bo[0]]);
          if (yb != null) parts.push(`<path d="M${X(bo[0]).toFixed(1)},${(yb - 16).toFixed(1)} l-5,-9 h10 z" transform="rotate(180 ${X(bo[0]).toFixed(1)} ${(yb - 20.5).toFixed(1)})" fill="${s.c}"><title>52-week breakout ${dt.id} · ${esc(s.t)}${dt.rt != null ? ` · ${dt.rt}%` : ''}</title></path>`);
          const end = dt.xd ? idx.get(dt.xd) : n - 1;
          if (dt.tg != null && end != null) lvlLine(bo[0], end, dt.tg, s.c, '2,3', 1, `2R target ${fmt(dt.tg)}`);
          const xi = dt.xd ? idx.get(dt.xd) : null;
          if (inView(xi)) { const yx = Y(xi, all[xi]); if (yx != null) parts.push(`<text x="${(X(xi) + 4).toFixed(1)}" y="${(yx - 6).toFixed(1)}" font-size="${f + 1}" fill="${s.c}">${s.g}</text>`); }
          continue;
        }
        const labels = labelsFor(tpl, dt.pv);
        const pts = pv.map(p => [X(p[0]), Y(p[0], p[1])]);
        if (pts.some(p => p[1] == null)) continue;
        parts.push(`<path d="${pts.map((p, k) => (k ? 'L' : 'M') + p[0].toFixed(1) + ',' + p[1].toFixed(1)).join('')}" fill="none" stroke="${s.c}" stroke-width="1.4" opacity="0.95"/>`);
        pts.forEach((p, k) => parts.push(`<circle cx="${p[0].toFixed(1)}" cy="${p[1].toFixed(1)}" r="2.8" fill="${s.c}"/>`,
          `<text x="${p[0].toFixed(1)}" y="${(p[1] + (dt.pv[k][2] === 'L' ? 13 : -6)).toFixed(1)}" font-size="${f - 1}" text-anchor="middle" fill="${s.c}" font-family="var(--mono)" stroke="var(--bg-card,#1a1d22)" stroke-width="3" paint-order="stroke">${labels[k]}</text>`));
        neck(parts, dt.nk, idx, X, Y, dt.xd ? idx.get(dt.xd) : (dt.cd ? idx.get(dt.cd) : n - 1), s.c);
        if (dt.cd && inView(idx.get(dt.cd))) {
          const ci = idx.get(dt.cd), yc = Y(ci, all[ci]);
          if (yc != null) parts.push(`<rect x="${(X(ci) - 3).toFixed(1)}" y="${(yc - 3).toFixed(1)}" width="6" height="6" fill="none" stroke="${s.c}" stroke-width="1.3"><title>confirmed ${dt.cd}</title></rect>`);
          const end = dt.xd ? idx.get(dt.xd) : n - 1;
          if (dt.tg != null) lvlLine(ci, end, dt.tg, s.c, '2,3', 1, `target ${fmt(dt.tg)}`);
        }
        const ei = dt.xd ? idx.get(dt.xd) : null;
        const at = inView(ei) ? ei : pv[pv.length - 1][0];
        if (inView(at)) { const ya = Y(at, all[at]); if (ya != null) parts.push(`<text x="${(X(at) + 4).toFixed(1)}" y="${(ya - 6).toFixed(1)}" font-size="${f + 1}" fill="${s.c}"><title>${esc(TPLNAME(tpl))} · identified ${dt.id} · ${esc(s.t)}${dt.rt != null ? ` · ${dt.rt}%` : ''}</title>${s.g}</text>`); }
      }
    }
    // template guide (current candidate)
    if (P.showGuide && tpl === 'breakout_52w' && cur && cur.cand && cur.cand[tpl]) {
      const cd = cur.cand[tpl], hi = idx.get(cd.pv[0][0]), lvl = cd.nk && cd.nk[0] ? cd.nk[0][1] : cd.pv[0][1];
      const col = cd.ok ? 'var(--amber-bright,#ffc960)' : 'var(--ink-dim,#b8b1a4)';
      if (hi != null && lvl != null) {
        lvlLine(Math.max(ctx.i0, hi), n - 1, lvl, col, '6,3', 1.4);
        const ye = Y(n - 1, lvl);
        if (ye != null) parts.push(`<text x="${(X(n - 1) - 4).toFixed(1)}" y="${(ye - 5).toFixed(1)}" font-size="${f}" text-anchor="end" fill="${col}" font-family="var(--mono)" font-weight="600" stroke="var(--bg-card,#1a1d22)" stroke-width="3" paint-order="stroke">52W high ${fmt(lvl)}</text>`);
      }
    }
    if (P.showGuide && tpl !== 'minervini' && tpl !== 'breakout_52w' && cur && cur.cand && cur.cand[tpl]) {
      const cd = cur.cand[tpl], col = cd.ok ? 'var(--amber-bright,#ffc960)' : 'var(--ink-dim,#b8b1a4)';
      const pv = cd.pv.map(p => [idx.get(p[0]), p[1]]);
      const labels = labelsFor(tpl, cd.pv);
      if (pv.every(p => p[0] != null)) {
        const pts = pv.map(p => [X(p[0]), Y(p[0], p[1])]);
        if (pts.every(p => p[1] != null)) {
          parts.push(`<path d="${pts.map((p, k) => (k ? 'L' : 'M') + p[0].toFixed(1) + ',' + p[1].toFixed(1)).join('')}" fill="none" stroke="${col}" stroke-width="1.7" stroke-dasharray="5,3"/>`);
          pts.forEach((p, k) => parts.push(`<circle cx="${p[0].toFixed(1)}" cy="${p[1].toFixed(1)}" r="3.4" fill="none" stroke="${col}" stroke-width="1.5"/>`,
            `<text x="${p[0].toFixed(1)}" y="${(p[1] + (cd.pv[k][2] === 'L' ? 15 : -8)).toFixed(1)}" font-size="${f}" text-anchor="middle" fill="${col}" font-family="var(--mono)" font-weight="600" stroke="var(--bg-card,#1a1d22)" stroke-width="3" paint-order="stroke">${labels[k]}</text>`));
          neck(parts, cd.nk, idx, X, Y, n - 1, col, '6,3');
        }
      }
    }
    return parts.join('');
  }
  function neck(parts, nk, idx, X, Y, endIdx, color, dash) {
    if (!nk || nk.length < 2) return;
    const a = idx.get(nk[0][0]), b = idx.get(nk[1][0]);
    if (a == null || b == null || endIdx == null) return;
    const slope = b === a ? 0 : (nk[1][1] - nk[0][1]) / (b - a);
    const yEnd = nk[0][1] + slope * (endIdx - a);
    const y1 = Y(a, nk[0][1]), y2 = Y(endIdx, yEnd);
    if (y1 == null || y2 == null) return;
    parts.push(`<line x1="${X(a).toFixed(1)}" y1="${y1.toFixed(1)}" x2="${X(endIdx).toFixed(1)}" y2="${y2.toFixed(1)}" stroke="${color}" stroke-width="1" stroke-dasharray="${dash || '4,3'}" opacity="0.9"><title>neckline</title></line>`);
  }
  const fmt = v => (v == null || !isFinite(v)) ? '—' : (Math.abs(v) >= 1000 ? v.toFixed(0) : Math.abs(v) >= 10 ? v.toFixed(2) : v.toPrecision(3));
  const TPLNAME = k => ((P.current && P.current.templates && P.current.templates[k]) || {}).label || k;
  const pct = v => v == null ? '—' : `${v > 0 ? '+' : ''}${v}%`;

  // ---- side panels ----
  function renderChecklist(host, cur) {
    const names = (P.current && P.current.ruleNames) || {};
    if (!cur) { host.innerHTML = '<h4>TEMPLATE</h4><div class="dim">No scan data for this ticker yet.</div>'; return; }
    if (P.tpl === 'minervini') {
      const mv = cur.mv, rn = names.minervini || [];
      if (!mv) { host.innerHTML = '<h4>MINERVINI TREND TEMPLATE</h4><div class="dim">Needs 252+ bars.</div>'; return; }
      const v = mv.v || {};
      host.innerHTML = `<h4>MINERVINI TREND TEMPLATE (D) — ${mv.s}/${mv.of}</h4>` +
        rn.map((r, k) => `<div class="pat-row"><span>${esc(r[0])}</span><span class="${mv.p[k] === '1' ? 'ok' : 'no'}">${mv.p[k] === '1' ? '✓' : '✗'}</span></div>`).join('') +
        `<div class="pat-row dim" style="margin-top:6px"><span>Current values</span><span></span></div>
         <div class="pat-row"><span>RP (RS percentile)</span><span>${v.RP ?? '—'}</span></div>
         <div class="pat-row"><span>Price vs 52W High</span><span class="${(v.vs52wHighPct || 0) < 0 ? 'no' : 'ok'}">${pct(v.vs52wHighPct)}</span></div>
         <div class="pat-row"><span>Price vs 52W Low</span><span class="ok">${pct(v.vs52wLowPct)}</span></div>`;
      return;
    }
    const cd = cur.cand && cur.cand[P.tpl], rn = names[P.tpl] || [];
    if (!cd) { host.innerHTML = `<h4>${esc(TPLNAME(P.tpl).toUpperCase())}</h4><div class="dim">${P.tpl === 'breakout_52w' ? 'Needs 260+ bars with real volume.' : 'No pivot sequence of this shape yet.'}</div>`; return; }
    const passes = cd.p.split('').filter(x => x === '1').length;
    host.innerHTML = `<h4>${esc(TPLNAME(P.tpl).toUpperCase())} — ${P.tpl === 'breakout_52w' ? 'TODAY' : 'LATEST CANDIDATE'} ${passes}/${cd.p.length}</h4>` +
      rn.map((r, k) => `<div class="pat-row" title="${esc(r[1] || '')}"><span>${esc(r[0])}</span><span><span class="dim">${cd.val[k] == null ? '' : esc(Array.isArray(cd.val[k]) ? cd.val[k].join(' → ') : cd.val[k])}</span> <span class="${cd.p[k] === '1' ? 'ok' : 'no'}">${cd.p[k] === '1' ? '✓' : '✗'}</span></span></div>`).join('') +
      `<div class="pat-row" style="margin-top:6px"><span>${cd.ok ? '<span class="ok">VALID — identified ' + esc(cd.id) + '</span>' : '<span class="dim">Not a valid pattern (manual read only)</span>'}</span></div>` +
      `<div class="pat-note">Pivots: ${cd.pv.map((p, k) => `${labelsFor(P.tpl, cd.pv)[k]} ${p[0]} @ ${fmt(p[1])}`).join(' · ')}. Hover a rule for its threshold.</div>`;
  }
  function statLine(s, label) {
    if (!s || !s.n) return `<div class="pat-row dim"><span>${label}</span><span>no data</span></div>`;
    const ci = s.successCI95 && s.successCI95[0] != null ? ` <span class="dim">[${s.successCI95[0]}–${s.successCI95[1]}]</span>` : '';
    let h = `<div class="pat-row"><span>${label} · n ${s.n}</span><span>${s.successRate == null ? '—' : s.successRate + '%'}${ci}</span></div>`;
    if (s.identificationSuccessRate != null) h += `<div class="pat-row dim"><span>&nbsp; identification success</span><span>${s.identificationSuccessRate}%</span></div>`;
    if (s.excludedDataBreaks) h += `<div class="pat-row dim" title="calls whose formation or 20-bar outcome spans a bad print or an unexplained jump in the price file"><span>&nbsp; left out (data breaks)</span><span>${s.excludedDataBreaks}</span></div>`;
    if (s.avgReturnPct != null) h += `<div class="pat-row dim"><span>&nbsp; avg return at exit</span><span>${pct(s.avgReturnPct)}</span></div>`;
    // z184 (patterns-v4): the date-matched edge - the call's 20 bars vs the typical stock's SAME 20 bars - with its
    // month-clustered 95% interval; EARNED / HARMFUL only when the whole interval sits on one side of zero
    if (s.edgeAbnPct != null) {
      const v = s.edgeVerdict || 'unproven', cl = v === 'earned' ? 'ok' : v === 'harmful' ? 'no' : 'dim';
      const ci = s.edgeAbnCI95 ? ` <span class="dim">[${pct(s.edgeAbnCI95[0])} … ${pct(s.edgeAbnCI95[1])}]</span>` : '';
      const capTxt = s.extremeCalls ? `; ${s.extremeCalls} move(s) beyond ±50% capped (uncapped mean ${pct(s.edgeAbnRawPct)})` : '';
      h += `<div class="pat-row" title="20-bar return (capped at ±50%) minus what the typical stock did over the same 20 bars; 95% interval clustered by month (${s.months || 0} months ≈ ${s.nEff || 0} independent calls)${capTxt}"><span>&nbsp; 20-bar edge vs the market, same dates</span><span><span class="${cl}">${pct(s.edgeAbnPct)}</span>${ci} <span class="${cl}" style="font-size:9px;letter-spacing:.06em">${v.toUpperCase()}</span></span></div>`;
    }
    if (s.edgeVsBaselinePct != null) h += `<div class="pat-row dim"><span>&nbsp; 20-bar edge vs 20-yr baseline (old yardstick)</span><span class="${s.edgeVsBaselinePct > 0 ? 'ok' : 'no'}">${pct(s.edgeVsBaselinePct)}</span></div>`;
    return h;
  }
  // z184: one split's edge - the date-matched one with its verdict when the scan has it, else the old one
  function splitEdge(x) {
    if (x.edgeAbnPct != null) {
      const v = x.edgeVerdict || 'unproven', cl = v === 'earned' ? 'ok' : v === 'harmful' ? 'no' : 'dim';
      return `<span class="${cl}" title="${v} · 95% ${x.edgeAbnCI95 ? pct(x.edgeAbnCI95[0]) + ' … ' + pct(x.edgeAbnCI95[1]) : '—'} · ${x.months || 0} months">${pct(x.edgeAbnPct)}${v === 'unproven' ? '?' : ''}</span>`;
    }
    return `<span class="${(x.edgeVsBaselinePct || 0) > 0 ? 'ok' : 'no'}">${pct(x.edgeVsBaselinePct)}</span>`;
  }
  function renderStats(host, rec) {
    const st = P.stats && P.stats.templates && P.stats.templates[P.tpl];
    const mine = rec && rec.stats && rec.stats[P.tpl];
    const now = P.stats && P.stats.regimeNow ? P.stats.regimeNow.trend : null;
    const tr = (st && st.byRegime && st.byRegime.trend) || {};
    const regimeRows = ['up', 'mixed', 'down'].filter(r => tr[r]).map(r => {
      const x = tr[r], cur = r === now;
      return `<div class="pat-row ${x.usable ? '' : 'dim'}" title="${x.usable ? '' : 'fewer than ' + ((P.stats && P.stats.minRegimeN) || 50) + ' judged calls - not used by the bot'}"` +
        `${cur ? ' style="color:var(--amber,#e0b04c)"' : ''}><span>&nbsp; ${cur ? '▸ ' : ''}${r}-trend market · n ${x.judged}</span>` +
        `<span>${x.successRate == null ? '—' : x.successRate + '%'} ${splitEdge(x)}</span></div>`;
    }).join('');
    // z103: breakout volume split (confirmation bar vs its 50-bar average)
    const bv = (st && st.byVolume) || {};
    const volRows = ['confirmed', 'unconfirmed'].filter(k => bv[k]).map(k => { const x = bv[k];
      return `<div class="pat-row ${x.usable ? '' : 'dim'}"><span>&nbsp; ${k === 'confirmed' ? `volume ≥ ${(st.volConfirmAt || 1.4)}× avg` : 'lighter volume'} · n ${x.judged}</span>` +
        `<span>${x.successRate == null ? '—' : x.successRate + '%'} ${splitEdge(x)}</span></div>`; }).join('');
    // z109: macro quad split - labelled with the quad KNOWN at the time (official
    // quad shifted by its publication lag), so it's usable without lookahead
    const qd = (st && st.byRegime && st.byRegime.quad) || {};
    const qNow = P.stats && P.stats.regimeNow && P.stats.regimeNow.quadKnown;
    const QN = { 1: 'Q1 Goldilocks', 2: 'Q2 Reflation', 3: 'Q3 Stagflation', 4: 'Q4 Deflation' };
    const quadRows = ['1', '2', '3', '4'].filter(k => qd[k]).map(k => { const x = qd[k];
      return `<div class="pat-row ${x.usable ? '' : 'dim'}"><span>&nbsp; ${QN[k]}${String(qNow) === k ? ' ← now' : ''} · n ${x.judged}</span>` +
        `<span>${x.successRate == null ? '—' : x.successRate + '%'} ${splitEdge(x)}</span></div>`; }).join('');
    host.innerHTML = `<h4>STATISTICAL RECORD — ${esc(TPLNAME(P.tpl).toUpperCase())}</h4>` +
      statLine(mine, esc(P.ticker)) + statLine(st && st.backtest, 'Universe · backtest') +
      (regimeRows ? `<div class="pat-row dim" style="margin-top:4px"><span>By market regime (SPY trend${now ? ', now ' + esc(now) : ''})</span><span>success · edge</span></div>` + regimeRows : '') +
      (volRows ? `<div class="pat-row dim" style="margin-top:4px"><span>By breakout volume</span><span>success · edge</span></div>` + volRows : '') +
      (quadRows ? `<div class="pat-row dim" style="margin-top:4px"><span>By macro quad (as known then, ${((P.stats && P.stats.regimeNow) || {}).quadLagMonths || 3}-mo lag)</span><span>success · edge</span></div>` + quadRows : '') +
      statLine(st && st.live, 'Universe · live') +
      `<div class="pat-note">Success rate with 95% Wilson interval. ${P.tpl === 'minervini' ? 'Success = beat SPY over 63 trading days.' : 'Success = target reached after confirmation.'} Edge vs the market = each call's 20 bars (moves capped at ±50%) minus the typical stock's over the same 20 bars; calls in one month count together (95% interval clustered by month). EARNED / HARMFUL only when the whole interval is on one side of zero - otherwise UNPROVEN (?) and the bot gives it no weight. Live record since ${esc((P.stats && P.stats.liveStart) || '—')}.</div>`;
  }
  function renderRecord(host, rec) {
    const rows = ((rec && rec.detections) || []).filter(d => d.tp === P.tpl).slice().reverse();
    if (!rows.length) { host.innerHTML = '<div class="dim">No identifications for this template on this ticker.</div>'; return; }
    const isT = P.tpl === 'minervini';
    host.innerHTML = `<table><thead><tr><th>identified</th><th>status</th>${isT ? '<th>63d</th><th>vs SPY</th>' : '<th>confirmed</th><th>exit</th><th>return</th>'}<th>+20d</th></tr></thead><tbody>` +
      rows.map(d => { const s = STATUS[d.st] || STATUS.open;
        // z185: a call spanning a data break (a bad print or an unexplained jump in the price file) is shown, flagged, and left out of the statistics
        return `<tr${d.db ? ' class="dim" title="spans a data break in the price history - not counted in the statistics"' : ''}><td>${esc(d.id)}${d.db ? ' ⚠' : ''}</td><td style="color:${s.c}" title="${esc(s.t)}">${s.g} ${esc(d.st)}</td>` +
          (isT ? `<td>${pct(d.rt)}</td><td>${pct(d.ex)}</td>` : `<td>${esc(d.cd || '—')}</td><td>${esc(d.xd || '—')}</td><td>${pct(d.rt)}</td>`) +
          `<td>${pct(d.f20)}</td></tr>`; }).join('') + '</tbody></table>';
  }
  function renderSignals(host) {
    const sg = ((P.signals && P.signals.signals) || []).filter(s => P.tpl === 'all' || s.template === P.tpl).slice(0, 60);
    if (!sg.length) { host.innerHTML = '<div class="dim">No recent identifications for this template.</div>'; return; }
    host.innerHTML = `<table><thead><tr><th>ticker</th><th>dir</th><th>status</th><th>identified</th><th>track</th></tr></thead><tbody>` +
      sg.map(s => `<tr class="pat-sig" data-t="${esc(s.ticker)}"><td>${esc(s.ticker)}</td><td class="${s.direction === 'bullish' ? 'ok' : 'no'}">${s.direction === 'bullish' ? '▲' : '▼'}</td><td>${esc(s.status)}</td><td>${esc(s.identDate)}</td><td class="dim">${s.track && s.track.successRate != null ? s.track.successRate + '%' : '—'}</td></tr>`).join('') + '</tbody></table>';
    host.querySelectorAll('.pat-sig').forEach(tr => tr.onclick = () => open(tr.dataset.t));
  }

  let renderSeq = 0;
  function legendHtml() {
    return `Line colour = trend-template score from the 9 price criteria (<span style="color:${scoreColor(0)}">0</span> → <span style="color:${scoreColor(4.5)}">4.5</span> → <span style="color:${scoreColor(9)}">9</span>; RS is ranked across the universe and shown for today only). ` +
      `<span style="color:#e0b04c">SMA 50</span> · <span style="color:#5aa9e6">SMA 150</span> · <span style="color:#8a6fd1">SMA 200</span>. ` +
      (P.tpl === 'minervini' ? 'Triangles = fresh 10/10 signals, coloured by outcome.' :
       P.tpl === 'breakout_52w' ? 'Solid = system breakouts (dashed level = prior 52-week high, colour = outcome, dotted = 2R target).' :
       'Solid = system identifications (colour = outcome, □ = confirmation, dotted = target); dashed amber = current candidate.');
  }
  async function render() {
    const card = ensureCard();
    if (!card || !P.ticker) return;
    const seq = ++renderSeq, t = P.ticker;
    try { await loadShared(); } catch (e) {
      $('#pat-check', card).innerHTML = `<div class="dim">Pattern data unavailable (${esc(e.message)}). It's written by TRAPP2-ANALYTICS → Analytics refresh.</div>`;
      return;
    }
    buildMenu($('#pat-tpl', card));
    const cur = P.current.tickers && P.current.tickers[t];
    $('#pat-asof', card).textContent = `${t} · scan ${P.current.asOf} · ${P.current.engine}`;
    const rec = await loadRecord(t);
    if (seq !== renderSeq) return;
    $('#pat-legend', card).innerHTML = legendHtml();
    renderChecklist($('#pat-check', card), cur);
    renderStats($('#pat-stats', card), rec);
    renderRecord($('#pat-record', card), rec);
    renderSignals($('#pat-signals', card));
  }

  // ---- the API tachart.js draws with (z222) ----
  const scoreCache = { key: null, val: null };
  let ensureP = null, ensureFail = 0;
  window.PatternsOverlay = {
    scoreColor,
    scores(H) {                                  // H = tachart's prepared series {T, n, dates, closes}
      const key = `${H.T}|${H.n}|${H.dates[H.n - 1]}|${H.closes[H.n - 1]}`;
      if (scoreCache.key !== key) { scoreCache.key = key; scoreCache.val = priceScores(H.closes); }
      return scoreCache.val;
    },
    // resolves true when it loaded something new (the chart then redraws), false otherwise
    ensure(t) {
      t = String(t || '').toUpperCase();
      if (!t) return Promise.resolve(false);
      const fresh = P.current && Date.now() - P.loadedAt < 30 * 60 * 1000;
      if (fresh && P.rec[t] !== undefined) {
        if (P.ticker !== t) { P.ticker = t; render(); }
        return Promise.resolve(false);
      }
      if (Date.now() - ensureFail < 60000) return Promise.resolve(false);
      if (ensureP) return ensureP.then(() => false);
      ensureP = (async () => {
        try { await loadShared(); await loadRecord(t); P.ticker = t; render(); return true; }
        catch (e) { ensureFail = Date.now(); return false; }
        finally { ensureP = null; }
      })();
      return ensureP;
    },
    overlay,
    readLine(t) {
      const cur = P.current && P.current.tickers && P.current.tickers[String(t).toUpperCase()];
      const mv = cur && cur.mv;
      const cd = cur && cur.cand && P.tpl !== 'minervini' && cur.cand[P.tpl];
      if (cd) return `${TPLNAME(P.tpl)}: ${cd.ok ? 'a valid candidate (identified ' + cd.id + ')' : 'a partial shape (' + cd.p.split('').filter(x => x === '1').length + ' of ' + cd.p.length + ' rules)'} - drawn dashed.`;
      if (mv) return `Full Minervini check incl. relative strength: ${mv.s}/${mv.of}.`;
      return '';
    },
  };

  function open(ticker) {
    const t = String(ticker || '').trim().toUpperCase();
    if (!t) return;
    P.ticker = t;
    // z222: one chart - a ticker picked here (signals list, openPatterns) becomes the TA chart's ticker
    try {
      if (typeof state !== 'undefined' && state.ta && state.ta.primary !== t) {
        state.ta.primary = t; state.ta._userOverride = true; state.ta.fibAnchors = null; state.ta.trendAnchors = null;
        const inp = $('#ta-ticker-input'); if (inp) inp.value = t;
        if (typeof taRender === 'function') taRender();
      }
    } catch (e) {}
    if (patternsOn()) render();
  }
  window.openPatterns = open;
  window.patternsState = P;

  // Follow the TA ticker (the TA sub-panel syncs to the valued ticker).
  function currentTaTicker() {
    try { if (typeof state !== 'undefined' && state.ta && state.ta.primary) return String(state.ta.primary).toUpperCase(); } catch (e) {}
    const inp = $('#ta-ticker-input');
    return inp && inp.value ? inp.value.trim().toUpperCase() : null;
  }
  // ---- "Patterns" button among the TA tools ----------------------------------
  // The card shows only while the Patterns tool is on, like the other TA tools.
  // The app's own #ta-tools handler toggles 'patterns' in state.ta.activeTools
  // (and Cursor / Clear turn it off); this file just follows that state and
  // remembers the choice between sessions.
  const PREF = 'valuatio.ta.patternsOn';
  function toolsSet() { try { return (typeof state !== 'undefined' && state.ta && state.ta.activeTools) || null; } catch (e) { return null; } }
  function ensureButton() {
    const bar = $('#ta-tools');
    if (!bar) return null;
    let btn = $('.ta-tool[data-tool="patterns"]', bar);
    if (btn) return btn;
    btn = document.createElement('button');
    btn.className = 'ta-tool'; btn.dataset.tool = 'patterns';
    btn.title = 'Chart patterns & trend templates - every call statistically tracked (success rate, 95% CI, record per ticker)';
    btn.innerHTML = '<span class="ta-tool-icon">◇</span><span class="ta-tool-name">Patterns</span>';
    const right = [...bar.children].find(el => el.tagName === 'DIV' && /margin-left:\s*auto/.test(el.getAttribute('style') || ''));
    bar.insertBefore(btn, right || null);
    // restore the remembered choice once per page load
    let on = false;
    try { on = localStorage.getItem(PREF) === '1'; } catch (e) {}
    const set = toolsSet();
    if (on && set && !set.has('patterns')) { set.add('patterns'); btn.classList.add('active'); }
    bar.addEventListener('click', () => setTimeout(syncVisibility, 0));      // runs after the app's handler
    const clr = $('#ta-clear-drawings');
    if (clr) clr.addEventListener('click', () => setTimeout(syncVisibility, 0));
    return btn;
  }
  function patternsOn() {
    const set = toolsSet();
    if (set) return set.has('patterns');
    const b = $('.ta-tool[data-tool="patterns"]');
    return !!(b && b.classList.contains('active'));
  }
  function syncVisibility() {
    const on = patternsOn();
    try { localStorage.setItem(PREF, on ? '1' : '0'); } catch (e) {}
    const b = $('.ta-tool[data-tool="patterns"]');
    if (b) b.classList.toggle('active', on);
    let card = $('#pat-card');
    if (on && !card) card = ensureCard();
    if (card) card.style.display = on ? '' : 'none';
    if (on && P.ticker && card && !$('#pat-check', card).innerHTML) render();
  }

  // ---- pattern read under the Valuation overview chart ----------------------
  // A one-line "what pattern does this chart look like" for the valued ticker:
  // the best-fitting candidate across the pattern templates, with a confidence
  // = share of that template's rules met x recency of its last swing point
  // (100% within 15 bars, fading to 40% at 45, nothing after 60), and the
  // template's historical success rate for context.
  function barsBetween(a, b) {
    const d = (Date.parse(b) - Date.parse(a)) / 86400000;
    return isFinite(d) ? Math.max(0, Math.round(d * 5 / 7)) : 999;
  }
  function recencyFactor(bars) {
    if (bars <= 15) return 1;
    if (bars <= 45) return 1 - 0.6 * (bars - 15) / 30;
    if (bars <= 60) return 0.4 * (60 - bars) / 15;
    return 0;
  }
  function predictPattern(t) {
    const cur = P.current && P.current.tickers && P.current.tickers[t];
    if (!cur || !cur.cand) return null;
    const sig = ((P.signals && P.signals.signals) || []).filter(x => x.ticker === t);
    const out = [];
    for (const [k, cd] of Object.entries(cur.cand)) {
      if (!cd || !cd.p) continue;
      // z240 SR-F9 (site review addenda 18, 49, 67, 73): a forming pattern needs its DEFINING rule - every template's
      // first rule is its precondition (the +90% pole of a High Tight Flag, the prior trend into a head-and-shoulders, a
      // new 52-week high ...). "4 of 5 rules met" without the pole read as High Tight Flag 80% on AAPL, JPM, MSFT (18.6%
      // below its high) alike - no pole, no flag.
      if (!cd.ok && cd.p[0] !== '1') continue;
      const passes = cd.p.split('').filter(x => x === '1').length, of = cd.p.length;
      const last = cd.pv && cd.pv.length ? cd.pv[cd.pv.length - 1][0] : cd.id;
      const bars = barsBetween(last, cur.dt);
      let fit = cd.ok ? 1 : passes / of;
      if (k === 'breakout_52w' && !cd.ok && passes < of - 1) continue;      // not "near" a breakout
      const s = sig.find(x => x.template === k);
      const conf = Math.round(fit * recencyFactor(k === 'breakout_52w' ? 0 : bars) * 100);
      if (conf <= 0) continue;
      out.push({ key: k, conf, passes, of, ok: !!cd.ok, bars, status: s ? s.status : (cd.ok ? 'identified' : 'forming') });
    }
    // System calls from the last 10 bars (signals.json) count too - e.g. a 52-week
    // breakout confirmed last week is the chart's pattern even though today's bar
    // isn't a breakout. A call that already failed is not a prediction.
    for (const sg of sig) {
      if (['invalidated', 'failure', 'expired'].includes(sg.status)) continue;
      const bars = barsBetween(sg.confirmDate || sg.identDate, cur.dt);
      const conf = Math.round(recencyFactor(bars) * 100);
      const prev = out.find(o => o.key === sg.template);
      const meta = (P.current.templates || {})[sg.template] || {};
      const rulesOf = cur.cand && cur.cand[sg.template] ? cur.cand[sg.template].p.length : null;
      const row = { key: sg.template, conf, passes: rulesOf, of: rulesOf, ok: true, bars, status: sg.status, fromCall: true,
                    volConfirmed: sg.volConfirmed, volRatio: sg.volRatio };
      if (!prev) { if (conf > 0 && meta.kind !== 'template') out.push(row); }
      else if (conf > prev.conf || (conf === prev.conf && !prev.fromCall)) Object.assign(prev, row);
    }
    const rank = { confirmed: 3, success: 2, identified: 2, open: 2, forming: 1 };
    out.sort((a, b) => b.conf - a.conf || (rank[b.status] || 0) - (rank[a.status] || 0) || b.passes / b.of - a.passes / a.of);
    return out;
  }
  // z240 SR-F9: the ticker ON SCREEN (the summary's ticker line), else the stock object's - never a default; a ticker the
  // scan has no entry for reads "no pattern scan for <T>", never another ticker's result
  function shownTicker() {
    let t = null;
    try { const el = document.getElementById('s-tic'); const v = el && String(el.textContent || '').trim().toUpperCase(); if (v && v !== '—') t = v; } catch (e) {}
    try { if (!t && typeof state !== 'undefined' && state.stock && state.stock.ticker) t = String(state.stock.ticker).toUpperCase(); } catch (e) {}
    return t;
  }
  // z333 (SR-85, Claude Duet; the 12-29 13:47 ET check: ETH-USD read 'PATTERN READ · NESN.SW', NG=F 'PATTERN READ · ETH-USD'):
  // z325 stopped a late read for the last ticker from overwriting the new one, but the last ticker's line stayed on screen
  // until the new read was written - after the shared files (re)load and, for a full read, the regime file (asked again on
  // every call while TRAPP2-1's copy doesn't answer). A new ticker now gets its own 'reading…' line at once, before
  // anything is awaited; a hidden section or no ticker leaves no line; one read per ticker runs at a time.
  function clearHost(host) { if (host && host.dataset.t) { host.innerHTML = ''; host.title = ''; host.dataset.t = ''; host.dataset.at = ''; } }
  // z365 (SR-85 again, the 12-30 site check: SOL-USD read 'no pattern scan for 7203.T', PL=F 'PATTERN READ · SOL-USD', NQ=F
  // EURGBP=X's, each for a few seconds): the summary's ticker line - what z333 follows - changes only when the new
  // ticker's quote has loaded, seconds after Fetch & Value; until then the line kept the ticker before. While a ticker is
  // loading (the Fetch button reads 'Loading…'), the line names THAT ticker at once, and a read of the one before writes
  // nothing. The ticker in the box, as loadValuation reads it.
  function loadingTicker() {
    try {
      const btn = document.getElementById('fetch-btn'), inp = document.getElementById('ticker');
      if (!btn || !btn.disabled || !inp) return null;
      const v = String(inp.value || '').trim().toUpperCase();
      return v || null;
    } catch (e) { return null; }
  }
  async function renderPrediction() {
    const sec = $('#price-chart-section');
    if (!sec || sec.style.display === 'none') { clearHost($('#pat-pred')); return; }
    const t = shownTicker();
    if (!t) { clearHost($('#pat-pred')); return; }
    let host = $('#pat-pred');
    if (!host) {
      injectCSS();
      host = document.createElement('div'); host.id = 'pat-pred';
      const wrap = $('.price-chart-wrap', sec);
      if (wrap && wrap.nextSibling) sec.insertBefore(host, wrap.nextSibling); else sec.appendChild(host);
    }
    const next = loadingTicker();                                // z365: another ticker on its way in
    if (next && next !== t) {
      if (host.dataset.t !== next || host.dataset.at !== 'wait') {
        host.title = ''; host.innerHTML = `<span class="k">PATTERN READ · ${esc(next)}</span><span>reading…</span>`;
        host.dataset.t = next; host.dataset.at = 'wait';
      }
      return;
    }
    const busy = /^busy:(\d+)$/.exec(host.dataset.at || '');      // a read for this ticker under way (a stuck one is retried after 15 s)
    if (host.dataset.t === t && (host.dataset.at === String(P.loadedAt) || (busy && Date.now() - +busy[1] < 15000))) return;
    if (host.dataset.t !== t) { host.title = ''; host.innerHTML = `<span class="k">PATTERN READ · ${esc(t)}</span><span>reading…</span>`; }
    host.dataset.t = t; host.dataset.at = 'busy:' + Date.now();
    try { await loadShared(); } catch (e) {
      if (host.dataset.t === t) { host.innerHTML = `<span class="k">PATTERN READ · ${esc(t)}</span><span>unavailable</span>`; host.dataset.at = ''; }
      return;
    }
    if (host.dataset.t !== t || shownTicker() !== t) return;    // the ticker changed while the shared files loaded
    host.dataset.at = String(P.loadedAt);
    const list = predictPattern(t);
    const K = `<span class="k">PATTERN READ · ${esc(t)}</span>`;
    host.title = '';
    if (!list) { host.innerHTML = K + `<span>no pattern scan for ${esc(t)} (scanned: stocks with 300+ daily bars)</span>`; return; }
    const top = list[0];
    if (!top || top.conf < 45) {
      host.innerHTML = K + '<span>no clear pattern</span>' +
        (top ? `<span class="k">closest: ${esc(TPLNAME(top.key))} ${top.conf}%</span>` : '');
      return;
    }
    const meta = (P.current.templates || {})[top.key] || {};
    const up = meta.direction === 'bullish';
    const tpl = P.stats && P.stats.templates && P.stats.templates[top.key];
    const now = P.stats && P.stats.regimeNow ? P.stats.regimeNow.trend : null;
    const rg = tpl && tpl.byRegime && tpl.byRegime.trend && tpl.byRegime.trend[now];
    // z93: only lean on the market-regime split when the regime call is dialed in
    let _rcOk = false;
    try { const rc = window.RegimeCertainty ? await window.RegimeCertainty.load() : null; _rcOk = !!(rc && rc.dialedIn); } catch (e) {}
    // z325 (SR-85, Claude Duet; 12-26 14:25 ET audit 'PATTERN READ · QQQ' after BTC-USD): the poll runs every 1.2 s and
    // this read waits on the regime file; a poll for the next ticker could write first and this one then overwrote it,
    // after which the next ticker's polls saw their own ticker in dataset.t and stopped. Write only if still current.
    if (host.dataset.t !== t || shownTicker() !== t) return;
    const useRg = !!(_rcOk && rg && rg.usable && rg.successRate != null);
    // z104: a confirmed call with a known breakout volume uses the matching volume record
    const vkey = top.volConfirmed === true ? 'confirmed' : top.volConfirmed === false ? 'unconfirmed' : null;
    const vrec = vkey && tpl && tpl.byVolume && tpl.byVolume[vkey];
    const useVol = !useRg && !!(vrec && vrec.usable && vrec.successRate != null);
    const st = useRg ? rg : useVol ? vrec : (tpl && tpl.backtest);
    const volTxt = top.volRatio != null ? `on ${(+top.volRatio).toFixed(1)}× volume` : '';
    const why = (top.fromCall ? `Confidence = a system call (${top.status}) ~${top.bars} bars ago x recency. `
                              : `Confidence = ${top.ok ? 'all' : top.passes + ' of ' + top.of} rules met x recency (last swing ~${top.bars} bars ago). `) +
                `Historical: ${st && st.successRate != null ? st.successRate + '% reached target (n ' + st.judged + (useRg ? ', ' + now + '-trend markets only' : useVol ? (vkey === 'confirmed' ? ', volume-confirmed breakouts only' : ', light-volume breakouts only') : '') + ')' : 'n/a'}. ` +
                (st && st.edgeAbnPct != null ? `Edge vs the market over the same 20 bars: ${pct(st.edgeAbnPct)}${st.edgeAbnCI95 ? ' (95% ' + pct(st.edgeAbnCI95[0]) + ' … ' + pct(st.edgeAbnCI95[1]) + ')' : ''} - ${(st.edgeVerdict || 'unproven').toUpperCase()}${st.edgeVerdict === 'earned' ? '' : ': the bot gives this template no weight'}. ` : '') +
                (list[1] ? `Runner-up: ${TPLNAME(list[1].key)} ${list[1].conf}%.` : '');
    host.title = why;
    host.innerHTML = K +
      `<span class="v">${esc(TPLNAME(top.key))} <span class="${up ? 'up' : 'dn'}">${up ? '▲' : '▼'}</span></span>` +
      `<span>${esc(top.status)}${volTxt ? ' ' + esc(volTxt) : ''}</span>` +
      `<span>confidence <span class="v">${top.conf}%</span></span>` +
      (st && st.successRate != null ? `<span class="k">hist. ${st.successRate}% hit target${useRg ? ' in ' + esc(now) + '-trend markets' : useVol ? (vkey === 'confirmed' ? ' with volume' : ' on light volume') : ''}</span>` : '') +
      // z184: whether the template has EARNED an edge over the market (date-matched, month-clustered)
      (st && st.edgeVerdict ? `<span class="${st.edgeVerdict === 'earned' ? 'up' : st.edgeVerdict === 'harmful' ? 'dn' : 'k'}">edge ${esc(st.edgeVerdict)}${st.edgeVerdict === 'earned' ? ' ' + pct(st.edgeAbnPct) : ''}</span>` : '') +
      `<a data-k="${esc(top.key)}">details</a>`;
    const a = $('a', host);
    if (a) a.onclick = () => openInTA(top.key);
  }
  function openInTA(key) {
    P.tpl = key;
    const set = toolsSet();
    if (set) set.add('patterns');
    try { localStorage.setItem(PREF, '1'); } catch (e) {}
    const tab = $('.val-subtab[data-subtab="ta"]');
    if (tab) tab.click();
    setTimeout(() => { ensureButton(); syncVisibility(); const sel = $('#pat-tpl'); if (sel) sel.value = key; render(); redrawChart();
      const c = $('.ta-chart-section'); if (c && c.scrollIntoView) c.scrollIntoView({ behavior: 'smooth', block: 'start' }); }, 50);
  }
  window.patternRead = t => (P.current ? predictPattern(String(t).toUpperCase()) : null);
  window.__patternsTest = { P, predictPattern, shownTicker, renderPrediction, loadShared, loadingTicker };       // z240: tests/run.js; z325: + renderPrediction; z365: + loadingTicker

  // z365 (SR-85): the line follows a switch the moment it happens - when Fetch & Value starts or ends and when the summary's
  // ticker changes - not only on the 1.2 s poll below (z333's 'up to ~2 s' window, seen live 12-29)
  try {
    if (typeof MutationObserver === 'function') {
      const mo = new MutationObserver(() => { try { renderPrediction(); } catch (e) {} });
      const fb = document.getElementById('fetch-btn'), tic = document.getElementById('s-tic');
      if (fb) mo.observe(fb, { attributes: true, attributeFilter: ['disabled'] });
      if (tic) mo.observe(tic, { childList: true, characterData: true, subtree: true });
    }
  } catch (e) {}

  // Follows CHANGES of the TA ticker only, so a ticker opened from the signals
  // list (or openPatterns()) stays put until the TA ticker itself changes.
  let lastTa = null;
  // Open immediately when Valuation → Technical Analysis is clicked (the poll
  // below also covers programmatic switches and TA-input changes).
  document.addEventListener('click', e => {
    const b = e.target && e.target.closest && e.target.closest('.val-subtab[data-subtab="ta"]');
    if (!b) return;
    setTimeout(() => {
      ensureButton();
      syncVisibility();
      let t = currentTaTicker();
      try { if (!t && typeof state !== 'undefined' && state.stock && state.stock.ticker) t = state.stock.ticker; } catch (err) {}
      if (t && patternsOn()) { lastTa = String(t).toUpperCase(); open(t); }
    }, 0);
  }, true);
  setInterval(() => {
    renderPrediction();
    const panel = $('.val-subpanel[data-subpanel="ta"]');
    if (!panel || panel.style.display === 'none') return;
    ensureButton();
    syncVisibility();
    if (!patternsOn()) return;
    const t = currentTaTicker();
    if (t && t !== lastTa) { lastTa = t; open(t); }
  }, 1200);
  console.log(`[patterns] ${VER} loaded — window.openPatterns('AAPL')`);
})();
