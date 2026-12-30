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
//
//  z374 - AN OLD TICKER STAYS, MARKED EXPIRED. Collin 12-30: "If a ticker gets swallowed, the old name should actually
//  still be stored in the system but shown expired and updated to let the user know what happened to it" "In big words".
//  The registry (z372) now settles each stopped symbol to one card: symbols.<T>.expired {on, word, headline, terms,
//  successor, then, lastTrade, source}, and a reassigned one's earlier company in symbols.<T>.was. Shown here:
//    - EXPIRED in big letters on top of the Valuation page (above every sub-tab) and of every function page (T DES, T FA ...):
//      what happened, the day, what each share became, a link to the ticker it goes on as, the source
//    - a ticker that is another company's now (GOLD, LAZR, PARA): both companies, side by side
//    - a stock that left its exchange and still trades over the counter, a bankruptcy filing while it still trades, and an
//      announced deal that hasn't closed: in amber, never EXPIRED
//    - a tag in the search list (an old ticker is found by its ticker or its company's name after its line has left the
//      books), in the Stock Book's and the portfolio's ticker cells, and a line under its charts
//  Its old prices and statements load from data/archive/ (z373), where the books keep a dropped ticker's files.
// ============================================================
(function () {
  'use strict';
  if (typeof window === 'undefined' || window.Symbols) return;

  const VER = 'z374';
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

  // ---------------------------------------------------------------- z374: what the page says about a ticker
  const DAY = /^\d{4}-\d{2}-\d{2}/;
  const MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  const nice = d => (DAY.test(String(d || '')) ? `${MON[+String(d).slice(5, 7) - 1]} ${+String(d).slice(8, 10)}, ${String(d).slice(0, 4)}` : String(d || ''));
  const link = u => (u && /^https:\/\//.test(u) ? `<a href="${esc(u)}" target="_blank" rel="noopener" style="color:var(--amber)">source</a>` : '');
  const inBooks = t => { try { return ((state.stockbook && state.stockbook.rows) || []).some(r => r && String(r.ticker || '').toUpperCase() === t); } catch (e) { return false; } };
  const booksIn = () => { try { return ((state.stockbook && state.stockbook.rows) || []).length > 0; } catch (e) { return false; } };

  const expired = (t, doc) => { const r = record(t, doc); return (r && r.expired) || null; };
  const was = (t, doc) => { const r = record(t, doc); return (r && r.was) || []; };
  function pending(t, doc) { const d = doc || st.doc, k = key(t); return ((d && d.pending) || []).find(p => p && key(p.symbol) === k) || null; }

  const goTo = (s, label) => `<a href="#" data-sym-open="${esc(s.symbol)}" style="color:var(--amber);font-weight:700">${esc(label || s.symbol)}</a>`;
  function next(x) {                                                            // the ticker it goes on as
    const s = x && x.successor;
    if (!s || !s.symbol) return '';
    const out = booksIn() && !inBooks(key(s.symbol)) ? ' <span style="color:var(--ink-faint)">(not in the books yet)</span>' : '';
    return `<div style="margin-top:8px;font-size:13px">Now see ${goTo(s, `${s.symbol}${s.name ? ' · ' + s.name : ''} →`)}${out}</div>`;
  }
  // one stopped company, as a block: the word in big letters, what happened, when, where it went, the source
  function block(T, x, o) {
    const sure = x.sure !== false, big = (o && o.big) || (sure ? 'EXPIRED' : 'LOOKS EXPIRED');
    const more = [x.lastTrade ? `Last traded ${nice(x.lastTrade)}.` : '', ...(x.then || []).map(v => `${v}.`)].filter(Boolean);
    return `<div style="flex:1 1 280px;min-width:0">
      <div data-sym-big style="font-family:var(--mono);font-weight:800;font-size:clamp(30px,7vw,52px);line-height:1;letter-spacing:.04em;color:var(--red)">${esc(big)}</div>
      <div style="margin-top:8px;font-size:15px;font-weight:700;color:var(--ink)">${esc(T)}${x.name ? ' · ' + esc(x.name) : ''}</div>
      <div style="margin-top:2px;font-family:var(--mono);font-size:12px;color:var(--red)">${esc(x.word || '')}${x.on ? ` · ${esc(nice(x.on))}` : ''}</div>
      <div style="margin-top:6px;font-size:13px;line-height:1.5;color:var(--ink)">${esc(x.headline || '')}</div>
      ${more.length ? `<div style="margin-top:4px;font-size:12px;line-height:1.5;color:var(--ink-dim)">${esc(more.join(' '))}</div>` : ''}
      ${next(x)}
      <div style="margin-top:6px;font-family:var(--mono);font-size:10px;color:var(--ink-faint)">${sure ? '' : 'Seen in the lists, not confirmed by a filing yet. '}${link(x.source)}${x.checked ? ` · checked ${esc(nice(x.checked))}` : ''}</div>
    </div>`;
  }
  const box = (T, kind, inner) => `<div class="sym-banner" data-sym-banner="${T}" data-sym-kind="${kind}" role="note" style="border:2px solid var(--${kind === 'expired' ? 'red' : 'amber'});border-radius:6px;padding:14px 16px;margin:0 0 14px">${inner}</div>`;

  // the banner on top of a ticker's pages; '' for a ticker with nothing to say
  function banner(t, doc) {
    const r = record(t, doc), T = esc(key(t)), p = pending(t, doc);
    if (r && r.expired && r.expired.type === 'otc') {                          // it left its exchange and still trades: not EXPIRED
      const x = r.expired;
      return box(T, 'otc', `<div style="font-family:var(--mono);font-weight:800;font-size:clamp(24px,5.5vw,40px);line-height:1;color:var(--amber)">OFF ITS EXCHANGE</div>
        <div style="margin-top:8px;font-size:15px;font-weight:700;color:var(--ink)">${T}${x.name ? ' · ' + esc(x.name) : ''} <span style="font-family:var(--mono);font-size:12px;font-weight:400;color:var(--amber)">${esc(nice(x.on))}</span></div>
        <div style="margin-top:6px;font-size:13px;line-height:1.5;color:var(--ink)">${esc(x.headline || '')} It still trades there, with fewer buyers and sellers, so the price can jump.</div>
        <div style="margin-top:6px;font-family:var(--mono);font-size:10px;color:var(--ink-faint)">${link(x.source)}${x.checked ? ` · checked ${esc(nice(x.checked))}` : ''}</div>`);
    }
    if (r && r.expired) {
      return box(T, 'expired', block(key(t), r.expired) + `<div style="margin-top:8px;padding-top:8px;border-top:1px dashed var(--rule);font-size:12px;color:var(--ink-dim)">Its old chart and statements stay here to read. Nothing new comes in under ${T}.</div>`);
    }
    if (r && (r.was || []).length) {
      const ev = (r.events || []).filter(e => e.type === 'reassigned').pop() || {};
      const ren = (r.events || []).filter(e => e.type === 'company-renamed' && String(e.date) >= String(ev.date || '')).pop();
      const name = (ren && ren.name) || ev.name || '';
      const now = `<div style="flex:1 1 280px;min-width:0">
        <div style="font-family:var(--mono);font-weight:800;font-size:clamp(30px,7vw,52px);line-height:1;letter-spacing:.04em;color:var(--green)">NOW</div>
        <div style="margin-top:8px;font-size:15px;font-weight:700;color:var(--ink)">${T}${name ? ' · ' + esc(name) : ''}</div>
        <div style="margin-top:2px;font-family:var(--mono);font-size:12px;color:var(--green)">SINCE ${esc(nice(r.sameCompanySince || ev.date))}</div>
        <div style="margin-top:6px;font-size:13px;line-height:1.5;color:var(--ink)">The price and the figures on this page are this company's.</div>
        <div style="margin-top:6px;font-family:var(--mono);font-size:10px;color:var(--ink-faint)">${link(ev.source)}</div>
      </div>`;
      return box(T, 'two', `<div style="font-size:13px;font-weight:700;color:var(--ink);margin-bottom:10px">${T} has been two companies</div>
        <div style="display:flex;flex-wrap:wrap;gap:18px 28px">${now}${r.was.map(x => block(key(t), x)).join('')}</div>`);
    }
    if (r && r.bankrupt) {
      return box(T, 'bankrupt', `<div style="font-family:var(--mono);font-weight:800;font-size:clamp(24px,5.5vw,40px);line-height:1;color:var(--amber)">BANKRUPTCY FILED</div>
        <div style="margin-top:8px;font-size:13px;line-height:1.5;color:var(--ink)">${esc(r.now || '')}. The stock may still trade, and shareholders are paid last.</div>
        <div style="margin-top:6px;font-family:var(--mono);font-size:10px;color:var(--ink-faint)">${link(r.bankrupt.source)}</div>`);
    }
    if (p) {
      const pays = p.unclear ? '' : [p.cash ? `$${(+p.cash).toFixed(2)} in cash` : '', p.ratio ? `${p.ratio} ${p.byTicker ? p.byTicker + ' ' : ''}shares` : ''].filter(Boolean).join(' and ');
      return box(T, 'deal', `<div style="font-family:var(--mono);font-weight:800;font-size:clamp(22px,5vw,34px);line-height:1;color:var(--amber)">DEAL ANNOUNCED</div>
        <div style="margin-top:8px;font-size:13px;line-height:1.5;color:var(--ink)">${esc(p.name || T)} agreed to be bought${p.by ? ` by ${esc(p.by)}` : ''}${p.announced ? ` on ${esc(nice(p.announced))}` : ''}${pays ? `, for ${esc(pays)} a share` : ''}. It hasn't closed, so ${T} still trades.</div>
        <div style="margin-top:6px;font-family:var(--mono);font-size:10px;color:var(--ink-faint)">${link(p.source)}</div>`);
    }
    return '';
  }

  // short text (plain, not HTML): the search list's right column, a badge's tooltip
  function tag(t, doc) {
    const x = expired(t, doc), w = was(t, doc)[0];
    if (x && x.type === 'otc') return `off its exchange since ${nice(x.on)}`;
    if (x) return `${x.sure === false ? 'LOOKS EXPIRED' : 'EXPIRED'} · ${String(x.word || '').toLowerCase()} ${nice(x.on)}${x.successor && x.successor.symbol ? ` · now ${x.successor.symbol}` : ''}`;
    if (w) return `was ${w.name} until ${nice(w.on)}`;
    return '';
  }
  // the little mark next to a ticker in a table
  function badge(t, doc) {
    const x = expired(t, doc);
    if (x && x.type === 'otc') return ` <span class="sym-badge" title="${esc(`${x.name || key(t)}: ${x.headline || ''}`)}" style="font-family:var(--mono);font-size:8.5px;font-weight:800;letter-spacing:.06em;color:var(--amber);border:1px solid var(--amber);border-radius:3px;padding:0 3px;vertical-align:middle">OTC</span>`;
    return x ? ` <span class="sym-badge" title="${esc(`${x.name || key(t)}: ${x.headline || ''}`)}" style="font-family:var(--mono);font-size:8.5px;font-weight:800;letter-spacing:.06em;color:var(--red);border:1px solid var(--red);border-radius:3px;padding:0 3px;vertical-align:middle">${x.sure === false ? 'EXPIRED?' : 'EXPIRED'}</span>` : '';
  }
  // old tickers for the search box: by ticker, or by the first letters of a word of the company's name (3 letters or more)
  function search(q, doc, max) {
    const d = doc || st.doc, Q = String(q || '').trim().toUpperCase();
    if (!d || !d.symbols || !Q) return [];
    const out = [];
    for (const [s, r] of Object.entries(d.symbols)) {                           // one still in the books is in the ticker matches already, tagged
      const x = r && r.expired;
      if (!x) continue;
      const bySym = s.startsWith(Q);
      const byName = Q.length >= 3 && String(x.name || '').toUpperCase().split(/[^A-Z0-9]+/).some(w => w.startsWith(Q));
      if ((bySym && !inBooks(s)) || (!bySym && byName)) out.push({ type: 'ticker', key: s, name: esc(x.name || s), desc: esc(tag(s, d)), expired: true, _r: s === Q ? 0 : bySym ? 1 : 2 });
    }
    return out.sort((a, b) => a._r - b._r || a.key.localeCompare(b.key)).slice(0, max || 5);
  }
  // the line under a chart (HTML): it ends where the ticker ended, or it begins before today's company had it
  function chartNote(t, first, doc) {
    const T = esc(key(t)), x = expired(t, doc), w = was(t, doc)[0], r = record(t, doc);
    if (x && x.type === 'otc') return `${T} left its exchange on ${esc(nice(x.on))}. Prices after that day are over the counter.`;
    if (x) return `<b style="color:var(--red)">${x.sure === false ? 'LOOKS EXPIRED' : 'EXPIRED'}</b> ${esc(nice(x.on))} · ${esc(x.headline || '')} These are ${T}'s old prices.`;
    if (w && r && r.sameCompanySince && (!first || String(first) < r.sameCompanySince)) return `${T} is another company's ticker since ${esc(nice(r.sameCompanySince))}. Before that it was ${esc(w.name)}, so check the date before you compare prices.`;
    return '';
  }

  function html(t, doc) {
    const r = record(t, doc);
    const top = banner(t, doc);
    if (!r) return top;
    const T = esc(key(t));
    const warn = r.expired || (r.was || []).length ? ''
      : r.sameCompanySince
        ? `<div style="color:var(--amber);margin:2px 0 6px">${T} belongs to another company than before: data kept under ${T} before ${esc(r.sameCompanySince)} is another company's.</div>`
        : r.gone ? `<div style="color:var(--amber);margin:2px 0 6px">${T} no longer prices the company it named - ${esc(r.now || '')}</div>` : '';
    const rows = lines(t, doc).map(x => {
      const src = x.source && /^https:\/\//.test(x.source) ? ` <a href="${esc(x.source)}" target="_blank" rel="noopener" style="color:var(--amber)">source</a>` : '';
      const note = x.detected ? ' <span style="color:var(--ink-faint)">(seen in the SEC\'s ticker map)</span>' : '';
      return `<div style="padding:3px 0;border-top:1px dashed var(--rule)"><span style="color:var(--ink-faint)">${esc(x.date)}</span> · ${esc(x.text)}${note}${src}</div>`;
    }).join('');
    return `${top}<div class="fn-section" data-symbols="${T}" style="border-left:3px solid var(--amber);padding-left:10px">
      <h3 style="margin:0 0 6px">Symbol history · ${T}</h3>
      <div style="font-family:var(--mono);font-size:10.5px;line-height:1.55;color:var(--ink-dim)">${warn}${rows}</div>
    </div>`;
  }

  async function note(t) {
    try { await load(false); } catch (e) {}
    return html(t);
  }

  // ---------------------------------------------------------------- z374: on the page
  const dom = typeof document !== 'undefined' && typeof document.addEventListener === 'function';
  // The Valuation page: above the summary, so it stands over Overview, Financials, TA, Options and Company alike
  function mount(t) {
    const sum = document.getElementById('summary');
    if (!sum || !sum.parentNode) return;
    let el = document.getElementById('sym-banner');
    if (!el) { el = document.createElement('div'); el.id = 'sym-banner'; el.style.cssText = 'padding:14px 32px 0'; sum.parentNode.insertBefore(el, sum); }
    const h = banner(t);
    el.innerHTML = h; el.style.display = h ? '' : 'none';
    if (expired(t)) {                                                          // an old ticker is not a typo: no 'did you mean'
      const g = document.querySelector('#s-meta [data-suggest-ticker]');
      if (g && g.closest('span')) g.closest('span').remove();
    }
  }
  // A function page (T FA, T RV ...): DES carries the banner in its note already
  function dress(t) {
    const body = document.getElementById('fn-overlay-body');
    if (!body || !t || body.querySelector('[data-sym-banner]')) return;
    const h = banner(t);
    if (h) body.insertAdjacentHTML('afterbegin', h);
  }
  function badges() {
    document.querySelectorAll('td.sb-tic').forEach(td => {
      if (td.querySelector('.sym-badge')) return;
      const tr = td.closest('tr'), b = badge((tr && tr.dataset && tr.dataset.tic) || td.textContent);
      if (b) td.insertAdjacentHTML('beforeend', b);
    });
  }
  const shownNow = () => { try { return (state.stock && state.stock.ticker) || ''; } catch (e) { return ''; } };
  function hook(name, after) {
    const orig = window[name];
    if (typeof orig !== 'function' || orig._z374) return;
    const w = function () { const r = orig.apply(this, arguments); try { after.apply(null, arguments); } catch (e) {} return r; };
    Object.keys(orig).forEach(k => { w[k] = orig[k]; });
    w._z374 = true;
    window[name] = w;
  }
  if (dom) {
    hook('renderSummary', s => { const t = s && s.ticker; if (!t) return; mount(t); if (!st.doc) load(false).then(() => { if (shownNow() === t) mount(t); }); });
    hook('setFnOverlayBody', () => {
      const el = document.getElementById('fn-overlay-tic'), t = el && el.textContent;
      if (!t) return;
      dress(t);
      if (!st.doc) load(false).then(() => { if (el.textContent === t) dress(t); });
    });
    document.addEventListener('click', e => {
      const a = e.target && e.target.closest && e.target.closest('[data-sym-open]');
      if (!a) return;
      e.preventDefault();
      try { if (typeof closeFnOverlay === 'function') closeFnOverlay(); } catch (x) {}
      if (typeof window.openTickerInValuation === 'function') window.openTickerInValuation(a.getAttribute('data-sym-open'));
    });
    // the file once, after the page has settled: the search list and the tables read it without waiting
    setTimeout(() => { load(false).then(d => { if (d) { badges(); if (shownNow()) mount(shownNow()); } }); }, 3500);
  }

  window.Symbols = { VER, load, record, lines, html, note, key, expired, was, pending, banner, tag, badge, search, chartNote, state: st, _set: d => { st.doc = d; st.at = Date.now(); } };
})();
