// ============================================================
//  >>> DESTINATION: TheMostLocal/TRAPP2-Frontend
//  >>> FILE PATH:   symbols.js      (index.html loads it after app.js)
//
//  z268 - A SYMBOL'S HISTORY ON ITS PAGES (build order #23, dead symbols). TRAPP2-ANALYTICS data/symbols/registry.json
//  (pipeline/symbols.py, every SEC run) knows when a ticker changed hands, changed or stopped: PARA was Paramount Global
//  until 2025-08-06 and is Banzai International / Parabolic Technologies since 2026-08-07; LAZR was Luminar and is a Tema
//  ETF since 2026-06-30; BK is BNY since 2026-05-21. The description page (TICKER DES) shows that history on top, with
//  its sources, so a chart or a figure is read as the company it really is:
//    - 'sameCompanySince' -> data kept under this symbol before that day is another company's
//    - 'formerly'         -> where a successor came from (BNY: was BK until 2026-05-21)
//    - 'gone'             -> the symbol no longer prices the company it named (renamed, acquired, delisted ...)
//  Symbols.note(ticker) -> HTML ('' when the registry has nothing on it). One read of the file every 30 minutes.
// ============================================================
(function () {
  'use strict';
  if (typeof window === 'undefined' || window.Symbols) return;

  const VER = 'z268';
  const SCHEMA = 'valuatio-symbols/v1';
  const RAW = () => (typeof GH_RAW !== 'undefined' ? GH_RAW : 'https://raw.githubusercontent.com/TheMostLocal');
  const st = { doc: null, at: 0, p: null, err: null };
  const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const key = t => String(t || '').trim().toUpperCase().replace(/^([A-Z]{1,5})\.([A-C]|V)$/, '$1-$2');   // BRK.B -> BRK-B (the books' form)

  async function load(force) {
    if (st.doc && !force && Date.now() - st.at < 30 * 60000) return st.doc;
    if (st.p) return st.p;
    st.p = (async () => {
      try {
        const r = await fetch(`${RAW()}/TRAPP2-ANALYTICS/main/data/symbols/registry.json?_=${Math.floor(Date.now() / 1800000)}`, { cache: 'no-cache' });
        if (!r.ok) { st.err = `registry HTTP ${r.status}`; return st.doc; }
        const d = await r.json();
        if (d && d.schema === SCHEMA) { st.doc = d; st.at = Date.now(); st.err = null; }
      } catch (e) { st.err = String(e && e.message || e); }
      return st.doc;
    })();
    try { return await st.p; } finally { st.p = null; }
  }

  function record(t, doc) {
    const d = doc || st.doc;
    return d && d.symbols ? d.symbols[key(t)] || null : null;
  }

  // plain lines (newest first) - what the page shows and what a test reads
  function lines(t, doc) {
    const r = record(t, doc);
    if (!r) return [];
    const out = [];
    (r.events || []).slice().reverse().forEach(e => out.push({ date: e.date, text: e.text || `${e.type} ${e.date}`, source: e.source || null,
      checked: e.checked || null, detected: e.detected || null }));
    (r.formerly || []).forEach(f => out.push({ date: f.on, text: f.text || `formerly ${f.symbol} until ${f.on}`, source: f.source || null, checked: f.checked || null }));
    out.sort((a, b) => String(b.date).localeCompare(String(a.date)));
    return out;
  }

  function html(t, doc) {
    const r = record(t, doc);
    if (!r) return '';
    const T = esc(key(t));
    const warn = r.sameCompanySince
      ? `<div style="color:var(--amber);margin:2px 0 6px">${T} belongs to another company than before: data kept under ${T} before ${esc(r.sameCompanySince)} is another company's.</div>`
      : r.gone ? `<div style="color:var(--amber);margin:2px 0 6px">${T} no longer prices the company it named - ${esc(r.now || '')}</div>` : '';
    const rows = lines(t, doc).map(x => {
      const src = x.source && /^https:\/\//.test(x.source) ? ` <a href="${esc(x.source)}" target="_blank" rel="noopener" style="color:var(--amber)">source</a>` : '';
      const note = x.detected ? ' <span style="color:var(--ink-faint)">(seen in the SEC\'s ticker map)</span>' : '';
      return `<div style="padding:3px 0;border-top:1px dashed var(--rule)"><span style="color:var(--ink-faint)">${esc(x.date)}</span> · ${esc(x.text)}${note}${src}</div>`;
    }).join('');
    return `<div class="fn-section" data-symbols="${T}" style="border-left:3px solid var(--amber);padding-left:10px">
      <h3 style="margin:0 0 6px">Symbol history · ${T}</h3>
      <div style="font-family:var(--mono);font-size:10.5px;line-height:1.55;color:var(--ink-dim)">${warn}${rows}</div>
    </div>`;
  }

  async function note(t) {
    try { await load(false); } catch (e) {}
    return html(t);
  }

  window.Symbols = { VER, load, record, lines, html, note, key, state: st, _set: d => { st.doc = d; st.at = Date.now(); } };
})();
