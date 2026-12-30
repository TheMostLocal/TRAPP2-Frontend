// ============================================================
//  >>> DESTINATION: TheMostLocal/TRAPP2-Frontend
//  >>> FILE PATH:   newtickers.js      (index.html loads it after datareview.js)
//
//  z376 (Claude Duet) - TICKERS THE NEWS NAMES THAT NO BOOK HAS (owner 12-30: "Can we also get tickers pulled from news
//  articles? They may have some that were missing"). TRAPP2-ANALYTICS pipeline/news_tickers.py finds them on every news run
//  (data/intake/news_candidates.json) and the Market Wrap puts them in Review's feed (kind 'newticker'). Here:
//    card()     one per ticker: the company, the exchange, its size, how many separate stories, the latest with their links
//    answer()   Accept / Decline -> reviewResolved['newticker:<T>#yes' | '#no'] (XTRAPP) beside the decision, and Review's
//               history (reviewlog.js). news_tickers.py keeps both for good in data/intake/decisions.json; neither is asked again
//    answerAll()  the same for every card the News filter shows, after a confirm
//    toAdd()    what you accepted that no book has yet: the lines to paste and the file they go in. A ticker leaves the list
//               when it is a line in that file. No job edits a tickers.txt, and neither does this page.
//  Only the owner's device gets the buttons and the list (isOwnerDevice, app.js); a visitor sees the cards.
// ============================================================
(function () {
  'use strict';
  if (typeof window === 'undefined' || window.NewTickers) return;

  const VER = 'z376', KIND = 'newticker', KEY = /^newticker:([A-Z0-9][A-Z0-9.-]*)#(yes|no)$/;
  const RAW = () => (typeof GH_RAW !== 'undefined' ? GH_RAW : 'https://raw.githubusercontent.com/TheMostLocal');
  const st = { book: 'TRAPP2-3', lines: null, of: '', at: 0, busy: false };   // lines: what is in that book's tickers.txt (of: which book was read)
  const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const mono = 'font-family:var(--mono)';
  const btn = (label, call, kind) => `<button class="btn ${kind === 'ghost' ? 'btn-ghost' : ''}" style="font-size:10px;${kind === 'pos' ? 'background:var(--pos)' : ''}" onclick="${call}">${label}</button>`;
  const flash = (msg, kind) => { try { if (typeof flashStatus === 'function') flashStatus(msg, kind || 'success'); } catch (e) {} };
  const owner = () => { try { return typeof isOwnerDevice !== 'function' || isOwnerDevice() === true; } catch (e) { return false; } };
  const queue = () => (typeof loadReviewQueue === 'function' ? loadReviewQueue() : []).filter(q => q && q.kind === KIND);
  const symOf = q => String((q && q.ticker) || '').toUpperCase();
  const safe = t => /^[A-Z0-9][A-Z0-9.-]{0,11}$/.test(t);
  const money = v => (typeof v !== 'number' || !(v > 0) ? '' : v >= 1e12 ? `$${(v / 1e12).toFixed(2)}T` : v >= 1e9 ? `$${(v / 1e9).toFixed(1)}B` : v >= 1e6 ? `$${Math.round(v / 1e6)}M` : `$${Math.round(v).toLocaleString('en-US')}`);
  const day = iso => { const d = new Date(/Z|[+-]\d\d:\d\d$/.test(iso || '') ? iso : `${iso}Z`); return isFinite(d) ? d.toLocaleDateString('en-US', { timeZone: 'America/New_York', month: 'short', day: 'numeric' }) : ''; };
  const n = (k, one, more) => `${k.toLocaleString('en-US')} ${k === 1 ? one : more}`;
  function redraw() {
    try { const b = document.getElementById('review-body'); if (b && b.offsetParent !== null && typeof renderReviewHub === 'function') renderReviewHub(); } catch (e) {}
  }

  // ---------------------------------------------------------------- the card ----
  function storyLine(s) {
    const link = /^https:\/\/[^\s"'<>]+$/.test(s.u || ''), h = esc(s.h);
    const tail = [s.s, day(s.at)].filter(Boolean).map(esc).join(', ');
    return `<div style="padding:4px 0;border-top:1px dashed var(--rule);${mono};font-size:10.5px;line-height:1.5;color:var(--ink-dim);overflow-wrap:anywhere">`
      + (link ? `<a href="${esc(s.u)}" target="_blank" rel="noopener noreferrer" style="color:var(--ink-dim)">${h}</a>` : h)
      + `${tail ? ` <span style="color:var(--ink-faint)">· ${tail}</span>` : ''}</div>`;
  }
  function card(q) {
    const t = symOf(q), id = `newticker:${t}`;
    if (!safe(t) || q.id !== id) return '';
    const stories = Array.isArray(q.stories) ? q.stories.slice(0, 3) : [], linked = stories.length > 0 && stories.every(s => s.how === 'linked');
    const facts = [q.exchange, q.secType === 'ETF' ? 'ETF' : 'stock', money(q.mcap)].filter(Boolean).map(esc).join(' · ');
    const count = q.n || stories.length || 1;
    const why = linked ? `Yahoo links it to ${n(count, 'story', 'separate stories')}, not named in the text` : `Named in ${n(count, 'story', 'separate stories')}`;
    if (q.book && /^TRAPP2(-\d+)?$/.test(q.book)) st.book = q.book;
    return `<div class="company-card drv-card" style="border-left:3px solid var(--data-amber);margin:0 0 10px" data-rev="${id}">
      <div style="display:flex;flex-wrap:wrap;gap:4px 10px;align-items:baseline;${mono};font-size:9px;letter-spacing:.05em;text-transform:uppercase;margin-bottom:4px">
        <span style="color:var(--data-amber);font-weight:700">+ New ticker</span><span style="color:var(--ink-faint)">${facts}</span></div>
      <div style="${mono};font-size:12px;color:var(--ink);margin-bottom:3px;overflow-wrap:anywhere"><b>${esc(t)}</b> ${esc(q.name && q.name !== t ? q.name : '')}</div>
      <div style="${mono};font-size:10px;line-height:1.55;color:var(--ink-faint);margin-bottom:5px">${why}. No book has it.${/check that it means this one/.test(q.detail || '') ? ' The story doesn\'t write the company\'s name, so check that it means this one.' : ''}</div>
      ${stories.map(storyLine).join('')}
      ${owner() ? `<div style="display:flex;gap:6px;flex-wrap:wrap;margin-top:8px">${btn('✓ Accept', `NewTickers.answer('${id}','yes')`, 'pos')}${btn('✕ Decline', `NewTickers.answer('${id}','no')`, 'ghost')}</div>` : ''}
    </div>`;
  }

  // ---------------------------------------------------------------- the answers ----
  function write(list, ans) {                    // one press: the answers, then the cards leave together
    const yes = ans === 'yes', at = new Date().toISOString(), ids = new Set(list.map(q => q.id));
    try { const m = loadReviewResolved(); for (const id of ids) m[`${id}#${ans}`] = at; saveReviewResolved(m); } catch (e) {}
    const log = window.ReviewLog;
    if (log && list.length > 1) log.bulk(true);
    if (log) for (const q of list) log.say(q.id, { v: yes ? 'yes' : 'no', a: ans, w: yes ? `Accepted, goes in ${q.book || st.book}` : 'Not for the app' });
    saveReviewQueue(loadReviewQueue().filter(q => !ids.has(q.id)));
    if (log && list.length > 1) log.bulk(false);
    if (typeof renderReviewHub === 'function') renderReviewHub();
  }
  function answer(id, ans) {
    const q = queue().find(x => x.id === id);
    if (!q || !owner() || (ans !== 'yes' && ans !== 'no')) return;
    write([q], ans);
    flash(ans === 'yes' ? `${symOf(q)} accepted. Its line for ${q.book || st.book} is on top of the data checks` : `${symOf(q)} declined. You won't be asked about it again`);
  }
  async function answerAll(ans) {
    const list = queue();
    if (!list.length || !owner() || (ans !== 'yes' && ans !== 'no')) return;
    const what = n(list.length, 'new ticker', 'new tickers');
    const ok = typeof appConfirm === 'function' ? await appConfirm(ans === 'yes'
      ? `Accept all ${what}? You get one list of lines to paste into ${st.book}'s tickers.txt; nothing is added until you do.`
      : `Decline all ${what}? You won't be asked about them again.`) : true;
    if (!ok) return;
    write(list, ans);
    flash(`${what} ${ans === 'yes' ? 'accepted' : 'declined'}`);
  }
  const bulkButtons = () => { const k = queue().length; return k > 1 && owner() ? btn(`✓ Accept all ${k}`, "NewTickers.answerAll('yes')", 'ghost') + btn(`✕ Decline all ${k}`, "NewTickers.answerAll('no')", 'ghost') : ''; };

  // ---------------------------------------------------------------- accepted, still to add ----
  const listOf = txt => new Set(String(txt || '').split(/\r?\n/).map(l => l.split('#')[0].trim().toUpperCase()).filter(Boolean));
  async function readList() {
    if (st.busy || (st.of === st.book && Date.now() - st.at < 5 * 60000)) return;
    st.busy = true;
    const book = st.book;
    try {
      const r = await fetch(`${RAW()}/${book}/main/data/tickers.txt?_=${Math.floor(Date.now() / 300000)}`, { cache: 'no-cache' });
      st.lines = r.ok ? listOf(await r.text()) : null;
    } catch (e) { st.lines = null; }
    st.of = book; st.at = Date.now(); st.busy = false;
    redraw();
  }
  function accepted() {                         // the later of two answers stands
    const last = {};
    for (const [k, at] of Object.entries(typeof loadReviewResolved === 'function' ? loadReviewResolved() : {})) {
      const m = KEY.exec(k);
      if (m && safe(m[1]) && !(last[m[1]] && last[m[1]].at > at)) last[m[1]] = { a: m[2], at };
    }
    const have = new Set(), rows = (typeof state !== 'undefined' && state.stockbook && state.stockbook.rows) || [];
    for (const r of rows) if (r && r.ticker) have.add(String(r.ticker).toUpperCase());
    const inFile = st.of === st.book && st.lines ? st.lines : new Set();
    return Object.keys(last).filter(t => last[t].a === 'yes' && !have.has(t) && !inFile.has(t)).sort();
  }
  function toAdd() {
    if (!owner()) return '';
    const list = accepted();
    if (!list.length) return '';
    readList();
    const file = `https://github.com/TheMostLocal/${st.book}/edit/main/data/tickers.txt`, size = st.of === st.book && st.lines ? st.lines.size : 0;
    return `<div class="company-card" id="nt-add" style="border-left:3px solid var(--pos);margin:0 0 12px">
      <div style="${mono};font-size:9px;letter-spacing:.05em;text-transform:uppercase;color:var(--pos);font-weight:700;margin-bottom:4px">✓ Accepted, still to add · ${list.length}</div>
      <div style="${mono};font-size:10.5px;line-height:1.55;color:var(--ink-dim);margin-bottom:6px">Paste ${list.length === 1 ? 'this line' : 'these lines'} at the end of ${esc(st.book)}'s tickers.txt${size ? `, which lists ${size.toLocaleString('en-US')} tickers now` : ''}. A ticker leaves this card once it is in the file.</div>
      <pre style="${mono};font-size:11px;line-height:1.5;color:var(--ink);background:var(--bg);border:1px solid var(--rule);border-radius:3px;padding:8px 10px;margin:0 0 8px;max-height:180px;overflow:auto;white-space:pre">${list.map(esc).join('\n')}</pre>
      <div style="display:flex;gap:6px;flex-wrap:wrap;align-items:center">${btn(`Copy ${n(list.length, 'line', 'lines')}`, 'NewTickers.copy()', 'pos')}<a class="btn btn-ghost" style="font-size:10px;text-decoration:none" href="${file}" target="_blank" rel="noopener noreferrer">Open the file on GitHub</a></div>
    </div>`;
  }
  function copy() {
    const txt = accepted().join('\n');
    try {
      if (txt && navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(txt).then(() => flash('Copied. Paste at the end of the file, then commit'), () => flash('Copy failed: the browser refused the clipboard', 'error'));
    } catch (e) {}
    return txt;
  }

  window.NewTickers = { VER, KIND, card, answer, answerAll, bulkButtons, accepted, toAdd, copy, state: st };
})();
