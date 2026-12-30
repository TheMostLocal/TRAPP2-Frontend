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
//    toAdd()    what you accepted that isn't in the app yet, and where each one is
//  z407 - AN ACCEPTED TICKER GOES IN BY ITSELF (owner 12-30 1728 ET, on the card with the line to paste: "I want this
//  automatically added into TRAPP2-6 is that possible?"). news_tickers.py gives it the book of its sector, at most 800 a book
//  (z406, data/intake/decisions.json, public); that book's own 15-minute loop puts the line in its list (z405, TRAPP2-CORE
//  take_tickers.py) and takes it out again when the answer is put back. The card follows it: on its way to TRAPP2-6, in its
//  list, gone once the app has it. Only one that hasn't gone in after WAIT_H hours of trading days is shown with the line to
//  paste, as before. This page writes to no list.
//  Only the owner's device gets the buttons and the list (isOwnerDevice, app.js); a visitor sees the cards.
// ============================================================
(function () {
  'use strict';
  if (typeof window === 'undefined' || window.NewTickers) return;

  const VER = 'z407', KIND = 'newticker', KEY = /^newticker:([A-Z0-9][A-Z0-9.-]*)#(yes|no)$/;
  const RAW = () => (typeof GH_RAW !== 'undefined' ? GH_RAW : 'https://raw.githubusercontent.com/TheMostLocal');
  const SCHEMA = 'valuatio-ticker-decisions/v1', BOOK = /^TRAPP2(-\d+)?$/, WAIT_H = 6, SHOW_H = 72;
  const LISTS = ['TRAPP2', 'TRAPP2-2', 'TRAPP2-3', 'TRAPP2-4', 'TRAPP2-5', 'TRAPP2-6'];      // the books whose list is on GitHub
  const st = { book: 'TRAPP2-6', rec: {}, lists: {}, at: 0, busy: false };   // rec: the answers as recorded, with their books; lists: {book: its tickers.txt}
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
    const facts = [q.exchange, q.secType === 'ETF' ? 'ETF' : 'stock', money(q.mcap), q.sector].filter(Boolean).map(esc).join(' · ');
    const count = q.n || stories.length || 1, into = BOOK.test(q.book || '') ? q.book : '';
    const why = linked ? `Yahoo links it to ${n(count, 'story', 'separate stories')}, not named in the text` : `Named in ${n(count, 'story', 'separate stories')}`;
    return `<div class="company-card drv-card" style="border-left:3px solid var(--data-amber);margin:0 0 10px" data-rev="${id}">
      <div style="display:flex;flex-wrap:wrap;gap:4px 10px;align-items:baseline;${mono};font-size:9px;letter-spacing:.05em;text-transform:uppercase;margin-bottom:4px">
        <span style="color:var(--data-amber);font-weight:700">+ New ticker</span><span style="color:var(--ink-faint)">${facts}</span></div>
      <div style="${mono};font-size:12px;color:var(--ink);margin-bottom:3px;overflow-wrap:anywhere"><b>${esc(t)}</b> ${esc(q.name && q.name !== t ? q.name : '')}</div>
      <div style="${mono};font-size:10px;line-height:1.55;color:var(--ink-faint);margin-bottom:5px">${why}. No book has it.${/check that it means this one/.test(q.detail || '') ? ' The story doesn\'t write the company\'s name, so check that it means this one.' : ''}</div>
      ${stories.map(storyLine).join('')}
      ${owner() ? `<div style="${mono};font-size:10px;line-height:1.55;color:var(--ink-faint);margin-top:6px">Accept puts it into ${into || 'the book of its sector'} by itself.</div>` : ''}
      ${owner() ? `<div style="display:flex;gap:6px;flex-wrap:wrap;margin-top:8px">${btn('✓ Accept', `NewTickers.answer('${id}','yes')`, 'pos')}${btn('✕ Decline', `NewTickers.answer('${id}','no')`, 'ghost')}</div>` : ''}
    </div>`;
  }

  // ---------------------------------------------------------------- the answers ----
  const goes = q => (BOOK.test(q.book || '') ? `goes into ${q.book} by itself` : 'goes into the book of its sector by itself');
  function write(list, ans) {                    // one press: the answers, then the cards leave together
    const yes = ans === 'yes', at = new Date().toISOString(), ids = new Set(list.map(q => q.id));
    try { const m = loadReviewResolved(); for (const id of ids) m[`${id}#${ans}`] = at; saveReviewResolved(m); } catch (e) {}
    const log = window.ReviewLog;
    if (log && list.length > 1) log.bulk(true);
    if (log) for (const q of list) log.say(q.id, { v: yes ? 'yes' : 'no', a: ans, w: yes ? `Accepted, ${goes(q)}` : 'Not for the app' });
    saveReviewQueue(loadReviewQueue().filter(q => !ids.has(q.id)));
    if (log && list.length > 1) log.bulk(false);
    if (typeof renderReviewHub === 'function') renderReviewHub();
  }
  function answer(id, ans) {
    const q = queue().find(x => x.id === id);
    if (!q || !owner() || (ans !== 'yes' && ans !== 'no')) return;
    write([q], ans);
    flash(ans === 'yes' ? `${symOf(q)} accepted. It ${goes(q)}` : `${symOf(q)} declined. You won't be asked about it again`);
  }
  async function answerAll(ans) {
    const list = queue();
    if (!list.length || !owner() || (ans !== 'yes' && ans !== 'no')) return;
    const what = n(list.length, 'new ticker', 'new tickers');
    const ok = typeof appConfirm === 'function' ? await appConfirm(ans === 'yes'
      ? `Accept all ${what}? Each goes into the book of its sector by itself, at most 800 tickers a book. One you didn't mean: put it back under Answered, and its line goes out again.`
      : `Decline all ${what}? You won't be asked about them again.`) : true;
    if (!ok) return;
    write(list, ans);
    flash(`${what} ${ans === 'yes' ? 'accepted' : 'declined'}`);
  }
  const bulkButtons = () => { const k = queue().length; return k > 1 && owner() ? btn(`✓ Accept all ${k}`, "NewTickers.answerAll('yes')", 'ghost') + btn(`✕ Decline all ${k}`, "NewTickers.answerAll('no')", 'ghost') : ''; };

  // ---------------------------------------------------------------- accepted, on the way ----
  const listOf = txt => new Set(String(txt || '').split(/\r?\n/).map(l => l.split('#')[0].trim().toUpperCase()).filter(Boolean));
  function answers() {                          // {ticker: when} for every Accept that stands: the later of two answers
    const last = {}, out = {};
    for (const [k, at] of Object.entries(typeof loadReviewResolved === 'function' ? loadReviewResolved() : {})) {
      const m = KEY.exec(k);
      if (m && safe(m[1]) && !(last[m[1]] && last[m[1]].at > at)) last[m[1]] = { a: m[2], at };
    }
    for (const t of Object.keys(last).sort()) if (last[t].a === 'yes') out[t] = last[t].at;
    return out;
  }
  const recOf = t => { const r = st.rec[t]; return r && r.answer === 'accepted' ? r : {}; };
  const listed = t => { const r = recOf(t).addedTo; return BOOK.test(r || '') ? r : Object.keys(st.lists).find(b => st.lists[b].has(t)) || ''; };
  const bookOf = t => (BOOK.test(recOf(t).book || '') ? recOf(t).book : '');
  // Hours of trading days, 7 AM to 7 PM in New York, since the answer: the jobs that carry it run then
  const NY = typeof Intl === 'undefined' ? null : new Intl.DateTimeFormat('en-US', { timeZone: 'America/New_York', weekday: 'short', hour: 'numeric', hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit' });
  const workHour = {};
  function works(h) {                           // h: hours since 1970
    if (!(h in workHour)) {
      const p = {};
      for (const x of NY.formatToParts(new Date(h * 36e5))) p[x.type] = x.value;
      let off = p.weekday === 'Sat' || p.weekday === 'Sun' || +p.hour < 7 || +p.hour >= 19;
      try { if (!off && typeof marketHolidays === 'function') off = marketHolidays(+p.year).has(`${p.year}-${p.month}-${p.day}`); } catch (e) {}
      workHour[h] = off ? 0 : 1;
    }
    return workHour[h];
  }
  function waited(at) {
    const from = Math.ceil(Date.parse(at) / 36e5), to = Math.floor(Date.now() / 36e5);
    let k = 0;
    if (!NY || !isFinite(from)) return 0;
    for (let h = from; h < to && h < from + 24 * 14 && k < WAIT_H; h++) k += works(h);
    return k;
  }
  function follow() {                           // every accepted ticker that isn't in the app yet -> { way: on its way, late: not in after WAIT_H, inList: in a list, no price yet }
    const rows = (typeof state !== 'undefined' && state.stockbook && state.stockbook.rows) || [], have = new Set();
    for (const r of rows) if (r && r.ticker) have.add(String(r.ticker).toUpperCase());
    const out = { way: [], late: [], inList: [] };
    for (const [t, at] of Object.entries(answers())) {
      if (have.has(t)) continue;
      const b = listed(t), x = { t, at, name: recOf(t).name || '', book: b || bookOf(t) };
      if (b) { if (rows.length && Date.now() - Date.parse(at) < SHOW_H * 36e5) out.inList.push(x); }
      else (waited(at) >= WAIT_H ? out.late : out.way).push(x);
    }
    return out;
  }
  const accepted = () => { const f = follow(); return f.way.concat(f.late).map(x => x.t).sort(); };      // accepted, in no list yet
  async function read() {                       // the recorded answers and the lists they go to, every five minutes while something waits
    if (st.busy || Date.now() - st.at < 5 * 60000) return;
    st.busy = true;
    const get = async (path, json) => {
      try { const r = await fetch(`${RAW()}/${path}?_=${Math.floor(Date.now() / 300000)}`, { cache: 'no-cache' }); return r.ok ? await (json ? r.json() : r.text()) : null; } catch (e) { return null; }
    };
    const doc = await get('TRAPP2-ANALYTICS/main/data/intake/decisions.json', true);
    if (doc && doc._schema === SCHEMA && doc.decisions && typeof doc.decisions === 'object') st.rec = doc.decisions;
    if (accepted().length) await Promise.all(LISTS.map(async b => { const txt = await get(`${b}/main/data/tickers.txt`); if (txt) st.lists[b] = listOf(txt); }));      // you may have pasted it into any of them
    st.at = Date.now(); st.busy = false;
    redraw();
  }
  const paste = late => { const by = {}; for (const x of late) (by[x.book || st.book] = by[x.book || st.book] || []).push(x.t); return by; };
  function toAdd() {
    if (!owner()) return '';
    const f = follow();
    if (f.way.length || f.late.length) read();
    if (!st.at) f.late = [];                    // not before the first read: most of these went in long ago
    if (!(f.way.length + f.late.length + f.inList.length)) return '';
    const row = (x, say) => `<div style="padding:3px 0;border-top:1px dashed var(--rule);${mono};font-size:11px;line-height:1.5;color:var(--ink-dim);overflow-wrap:anywhere"><b style="color:var(--ink)">${esc(x.t)}</b>${x.name && x.name !== x.t ? ` ${esc(x.name)}` : ''} <span style="color:var(--ink-faint)">${say}</span></div>`;
    const some = (list, say) => list.slice(0, 12).map(x => row(x, say(x))).join('') + (list.length > 12 ? `<div style="${mono};font-size:10.5px;color:var(--ink-faint);padding:3px 0">and ${n(list.length - 12, 'more', 'more')}</div>` : '');
    const by = paste(f.late), lists = Object.keys(by).sort();
    return `<div class="company-card" id="nt-add" style="border-left:3px solid var(--pos);margin:0 0 12px">
      <div style="${mono};font-size:9px;letter-spacing:.05em;text-transform:uppercase;color:var(--pos);font-weight:700;margin-bottom:4px">✓ Accepted · ${[f.way.length ? `${f.way.length} on the way` : '', f.inList.length ? `${f.inList.length} in a list` : '', f.late.length ? `${f.late.length} not in yet` : ''].filter(Boolean).join(' · ')}</div>
      ${f.way.length ? `<div style="${mono};font-size:10.5px;line-height:1.55;color:var(--ink-dim);margin-bottom:6px">${f.way.length === 1 ? 'It goes' : 'Each goes'} into its book's list by itself: mostly within the hour on a trading day, otherwise the next trading morning. Nothing to paste.</div>${some(f.way, x => (x.book ? `goes into ${esc(x.book)}` : 'goes into the book of its sector'))}` : ''}
      ${f.inList.length ? some(f.inList, x => `is in ${esc(x.book)}'s list. Its price comes with that book's next quarter-hour update, its chart and profile overnight`) : ''}
      ${lists.map(b => `<div style="${mono};font-size:10.5px;line-height:1.55;color:var(--ink-dim);margin:8px 0 6px">${by[b].length === 1 ? 'This one hasn\'t gone in by itself yet' : 'These haven\'t gone in by themselves yet'}. You can paste ${by[b].length === 1 ? 'the line' : 'the lines'} at the end of ${esc(b)}'s tickers.txt; ${by[b].length === 1 ? 'it leaves' : 'each leaves'} this card once it is in there.</div>
      <pre style="${mono};font-size:11px;line-height:1.5;color:var(--ink);background:var(--bg);border:1px solid var(--rule);border-radius:3px;padding:8px 10px;margin:0 0 8px;max-height:180px;overflow:auto;white-space:pre">${by[b].map(esc).join('\n')}</pre>
      <div style="display:flex;gap:6px;flex-wrap:wrap;align-items:center">${btn(`Copy ${n(by[b].length, 'line', 'lines')}`, `NewTickers.copy('${esc(b)}')`, 'pos')}<a class="btn btn-ghost" style="font-size:10px;text-decoration:none" href="https://github.com/TheMostLocal/${esc(b)}/edit/main/data/tickers.txt" target="_blank" rel="noopener noreferrer">Open the file on GitHub</a></div>`).join('')}
    </div>`;
  }
  function copy(book) {
    const txt = (paste(follow().late)[book || st.book] || []).join('\n');
    try {
      if (txt && navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(txt).then(() => flash('Copied. Paste at the end of the file, then commit'), () => flash('Copy failed: the browser refused the clipboard', 'error'));
    } catch (e) {}
    return txt;
  }

  window.NewTickers = { VER, KIND, card, answer, answerAll, bulkButtons, accepted, follow, waited, toAdd, copy, state: st };
})();
