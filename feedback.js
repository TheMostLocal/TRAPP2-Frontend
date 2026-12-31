/* ==========================================================================
   feedback.js — THE ADMIN FEEDBACK LOOP (z335, Opus; Collin 12-29 0841 ET, STATUS ⏰ 155 (1), §1r entry 130)
   Load after app.js.

   His words: "an admin feedback loop … specific for categories or where exactly I'm looking on a page … I can put the
   message in for what I want changed and then this gets pushed to communicate into TRAPP2-FIRM and read by Claude and
   thrown into STATUS.md … once in its own FIX folder Claude can read it and prioritize … it would eliminate having to
   use X to relay messages."

   The loop:
     1. the owner, signed in, taps ✎ in the header. The panel already knows where he is: the group, the page, the
        view inside it, the ticker on screen. "Point at it" lets him tap the exact card or chart; it is added.
     2. a category (bug · change · idea · data · question), how soon (now · soon · later), the note → Send.
        The note goes to Supabase's admin_feedback table with HIS session (the app holds no other key; the table
        takes rows only from the signed-in owner - supabase/admin_feedback.sql in TRAPP2-ANALYTICS).
        Nothing is lost: a note that can't be sent waits on this device and goes with the next Send or the next open.
     3. TRAPP2-FIRM's 'Feedback intake' Action files every new note as FIX/<date>-<id>-<slug>.md and marks it filed.
        Claude reads FIX/ at the start of a session, ranks the notes into STATUS, builds the fix, and writes
        'status: done' + the build into the note's file; the next intake reports that back here.
     4. "Your notes" lists them with where each one is: NEW → FILED (FIX/…) → DONE (the build) - the loop on one page.
   Only for the owner: the button shows only while he is signed in (a visitor never sees it), and the table refuses
   everyone else whatever the page does.

   z412 (Opus) - POINT AT ANYTHING (Collin's own note from here, FIX #2, 12-30 1840 ET: "it didn't let me point it at the exact
   article and that box ... there wasn't a way for me to point it at this editor tool ... this gives us an exact point for the
   Claude bot to read in the data and on the website because it can perform this exact workflow ... This need to work well on
   mobile too"):
     · a pop-up covered the ✎ in the header, and the first tap was taken as the point, so he could never open the box he meant.
       Now a small ✎ tab stands on the left edge whenever the header's is covered or scrolled away, and the pointing bar has "Click first": the page
       works as usual until he presses Point.
     · a sheet of glass lies over the page while he points, so a tap never presses what it lands on (menus and greyed-out
       buttons too), and scrolling still works. The thing he tapped is outlined with its name; "Bigger part" takes what is
       around it. "This tool" shows the feedback box itself, so its own parts can be pointed at.
     · the note carries the exact place: the element's address on the page, its words, the Review item or article it belongs to,
       and the last buttons he pressed before it (their labels, never what he typed), so the same steps can be repeated.

   z416 (Opus) - EVERY NOTE STAYS (Collin 12-31 1623 ET: "Never erase the fixes. I'm going to keep them to reflect on ... I can just tell
   you to read the updated fixes and status and build from there"): "Your notes" holds all of them, not the last 25: To build (in the order
   they get built), Built, All, and a search. A note that waits on the device says why, goes once, and is never pushed out by newer ones.
   ========================================================================== */
(function () {
  'use strict';
  const QUEUE = 'valuatio.feedback.queue.v1';           // notes waiting to be sent from this device
  const DRAFT = 'valuatio.feedback.draft.v1';
  const CATS = [['bug', 'Bug'], ['change', 'Change'], ['idea', 'Idea'], ['data', 'Data'], ['question', 'Question']];
  const PRI = [['now', 'Now'], ['soon', 'Soon'], ['later', 'Later']];
  const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const S = { cat: 'change', pri: 'soon', spot: null, rows: null, err: null, sending: false, picking: false, target: null, show: 'all', all: false, q: '', stuck: null };

  // ---------------- where he is looking ----------------
  const txt = el => (el ? String(el.textContent || '').replace(/\s+/g, ' ').trim() : '');
  // a label as he reads it: no icons or numbering around it ('↗ Bets', '02 Macro Quad', '🔬 Research', 'Bot Bets ↗')
  const clean = s => String(s || '').replace(/\s+/g, ' ').replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N})%]+$/gu, '').replace(/^\d{1,2}\s+(?=\p{L})/u, '').trim();
  const titled = t => (t.length >= 5 && t === t.toUpperCase() && /\p{Lu}/u.test(t) ? t.toLowerCase().replace(/(^|\s)(\p{L})/gu, (m, a, c) => a + c.toUpperCase()) : t);
  // a chart's own range / interval / scale buttons are not a view of the page
  const RANGE = /^(all|max|ytd|mtd|qtd|\d+\s?(d|w|m|mo|q|y|yr|yrs|h|min)|[dwmqy]|log|lin|linear|real|nominal|%|\$)$/i;
  function where() {
    const tabBtn = document.querySelector('.tab-btn.active[data-tab]');
    const tab = tabBtn ? tabBtn.dataset.tab : null;
    const G = window.NavGroups;
    const g = G && tab ? G.groupOf(tab) : null;
    const page = clean(g ? ((g.tabs.find(([t]) => t === tab) || [])[1] || tab) : (txt(tabBtn) || tab || 'Home'));
    const crumbs = [g ? clean(g.label) : null, page].filter(Boolean).filter((x, i, a) => a.indexOf(x) === i);   // a top tab is its own group
    // the view inside the page: Portfolio / Ledger, Grades / Screener, Theses / Calls / Scorecard, a sub-tab
    const panel = document.querySelector('.tab-panel.active') || (tab ? document.querySelector(`[data-panel="${tab}"]`) : null);
    const views = [];
    (panel || document).querySelectorAll('[aria-pressed="true"], [aria-selected="true"], [data-subtab].active, [data-view].active, .seg-btn.active, button.active').forEach(b => {
      if (b.closest && b.closest('.vc-chart, .tab-nav')) return;
      const t = titled(clean(txt(b).replace(/\s*\(\d[\d,]*\)\s*$/, '')));
      if (t && t.length <= 40 && !RANGE.test(t) && !views.includes(t) && t !== page && views.length < 2) views.push(t);
    });
    const ticker = (() => {
      const v = document.getElementById('ticker');
      return (tab === 'valuation' || tab === 'stockbook' || tab === 'options') && v && v.value ? String(v.value).trim().toUpperCase() : null;
    })();
    const box = popup();
    return { tab, crumbs: crumbs.concat(views, box && !crumbs.concat(views).includes(box.title) ? [box.title] : []), ticker };
  }
  function pageLine(w, spot) {
    return w.crumbs.concat(w.ticker ? [w.ticker] : []).concat(spot ? [spot] : []).join(' › ');
  }
  // the card, chart or table he points at: the closest heading above the tap inside the smallest box that has one;
  // in a table, the column too; else the tapped line itself
  const HEAD = 'h1, h2, h3, h4, h5, h6, .section-title, .card-title, .company-card-title, [class*="-title"], caption, legend';
  const headText = h => titled(clean(txt(h).split(' · ')[0])).slice(0, 70);
  function spotOf(el) {
    if (!el || !el.closest) return null;
    if (el.closest('.tab-nav')) return 'the tab bar';
    if (el.closest('.ticker-tape, #ticker-tape, .tape')) return 'the ticker tape';
    const panel = el.closest('.tab-panel');
    if (!panel && el.closest('header, .app-header, .site-header')) return 'the header';
    let col = '';
    const cell = el.closest('td, th');
    const table = cell && cell.closest('table');
    if (cell && table) {
      const ths = table.querySelectorAll('thead th');
      const i = [...(cell.parentElement ? cell.parentElement.children : [])].indexOf(cell);
      if (ths[i]) col = clean(txt(ths[i])).slice(0, 30);
    }
    for (let a = el; a && a !== panel && a !== document.body; a = a.parentElement) {
      const hs = [...(a.querySelectorAll ? a.querySelectorAll(HEAD) : [])].filter(h => h === el || (h.contains && h.contains(el)) || (h.compareDocumentPosition && (h.compareDocumentPosition(el) & 4)));
      const t = hs.length ? headText(hs[hs.length - 1]) : '';
      if (t) return col && col !== t ? `${t} › ${col} column` : t;
    }
    const own = clean(txt(el));
    return own ? (col ? `${col} column › ` : '') + '“' + own.slice(0, 50).trim() + (own.length > 50 ? '…' : '') + '”' : null;
  }

  // ---------------- z412: what he points at, exactly ----------------
  const OURS = '#fb-modal, #fb-point-bar, #fb-point-glass, #fb-point-box, #fb-float';
  const px = v => parseFloat(v) || 0;
  // the pop-up a part of the page belongs to: the fixed box around it that covers the page (not the header, not our own)
  function boxOf(el) {
    for (let a = el; a && a !== document.body && a.nodeType === 1; a = a.parentElement) {
      const cs = typeof getComputedStyle === 'function' ? getComputedStyle(a) : {};
      if (cs.position === 'fixed' && cs.pointerEvents !== 'none') {
        const r = a.getBoundingClientRect();
        if ((a.getAttribute('role') === 'dialog' || (r.width >= innerWidth * 0.9 && r.height >= innerHeight * 0.6) || px(cs.zIndex) >= 1000) && !a.closest('header, .tab-nav, .ticker-tape')) return a;
      }
    }
    return null;
  }
  const boxTitle = b => { if (!b) return ''; if (b.id === 'fb-modal') return 'Admin feedback'; const h = b.querySelector(HEAD + ', strong'); return clean(b.getAttribute('aria-label') || '') || (h ? headText(h) : '') || clean(txt(b)).slice(0, 40); };
  function popup() {                            // the open pop-up on top of the page, or null
    if (typeof document.elementFromPoint !== 'function' || typeof innerWidth === 'undefined') return null;
    const hide = [...document.querySelectorAll(OURS)].map(x => [x, x.style.pointerEvents]);       // look through our own layers
    hide.forEach(([x]) => { x.style.pointerEvents = 'none'; });
    let b = null;
    try { for (const [x, y] of [[0.5, 0.5], [0.5, 0.25], [0.5, 0.8]]) { b = b || boxOf(document.elementFromPoint(innerWidth * x, innerHeight * y)); } } finally { hide.forEach(([x, v]) => { x.style.pointerEvents = v; }); }
    return b ? { el: b, title: boxTitle(b) } : null;
  }
  // a control by the words on it: '“Save fix” button', 'the “Main ticker” field'
  function control(el) {
    const c = el && el.closest && el.closest('button, a, input, select, textarea, summary, [role="button"], [role="tab"], [onclick]');
    if (!c) return null;
    const t = c.tagName.toLowerCase(), lab = (c.id && document.querySelector(`label[for="${String(c.id).replace(/["\\]/g, '')}"]`)) || c.closest('label') || null;
    const field = t === 'input' || t === 'select' || t === 'textarea', w = clean(field ? c.getAttribute('aria-label') || (lab ? txt(lab).split(' · ')[0] : '') || c.getAttribute('placeholder') || '' : txt(c) || c.getAttribute('aria-label') || c.getAttribute('title') || '').slice(0, 60);
    if (!w) return null;
    if (!field && w.length >= 60) return null;                    // a whole card that can be tapped is not a button: its heading names it
    return { el: c, words: w, kind: field ? (c.type === 'checkbox' || c.type === 'radio' ? 'tick box' : t === 'select' ? 'menu' : 'field') : t === 'a' ? 'link' : 'button' };
  }
  function nameOf(el) {                         // what the note says he means: the control, the card it is on, the pop-up around it
    const c = control(el), box = boxOf(el), title = boxTitle(box), out = [];
    if (c) out.push(`“${c.words}” ${c.kind}`);
    const s_ = spotOf(c ? c.el.parentElement || c.el : el);
    if (s_ && !out.includes(s_) && s_ !== title && !(c && s_.includes(c.words)) && !(title && /^“.*…”$/.test(s_))) out.push(s_);
    if (title) out.push(`${title} (pop-up)`);
    return (out.join(' › ') || spotOf(el) || 'this part of the page').slice(0, 200);
  }
  // its address on the page: the shortest path that finds only it, from the nearest ancestor with a name of its own
  const css = v => (typeof CSS !== 'undefined' && CSS.escape ? CSS.escape(v) : String(v).replace(/[^\w-]/g, m => '\\' + m));
  function pathOf(el) {
    const path = [];
    for (let a = el; a && a.nodeType === 1 && a !== document.documentElement; a = a.parentElement) {
      const d = a.id ? `#${css(a.id)}` : (k => (k ? `[${k}="${String(a.getAttribute(k)).replace(/["\\]/g, '\\$&')}"]` : ''))(['data-rev', 'data-article-key', 'data-panel', 'data-tab', 'data-ticker', 'data-fd-id'].find(k => a.hasAttribute(k) && a.getAttribute(k)));
      const same = a.parentElement ? [...a.parentElement.children].filter(x => x.tagName === a.tagName) : [];
      path.unshift(d || a.tagName.toLowerCase() + (same.length > 1 ? `:nth-of-type(${same.indexOf(a) + 1})` : ''));
      if (d) { const sel = path.join(' > '); try { if (document.querySelectorAll(sel).length === 1) return sel; } catch (e) {} }
    }
    return path.join(' > ');
  }
  function targetOf(el) {                       // -> { name, path, tag, words, item, size }: everything needed to find it again, in the page and in the data
    const c = control(el), e = c ? c.el : el, r = e.getBoundingClientRect(), id = e.closest('[data-rev]'), art = e.closest('[data-article], [data-article-key]'), out = {};
    out.name = nameOf(el); out.path = pathOf(e).slice(0, 400);
    out.tag = `<${e.tagName.toLowerCase()}${e.id ? ` id="${e.id}"` : ''}${typeof e.className === 'string' && e.className ? ` class="${e.className.slice(0, 80)}"` : ''}>`;
    out.words = (c ? c.words : txt(e)).slice(0, 160);
    out.at = `${Math.round(r.left)},${Math.round(r.top)} ${Math.round(r.width)}x${Math.round(r.height)}`;
    const key = art ? art.getAttribute('data-article') || art.getAttribute('data-article-key') : '';
    try {                                       // the card's own record: which article, which company, which question
      const q = (id || key) && typeof loadReviewQueue === 'function' ? loadReviewQueue().find(x => x && (id ? x.id === id.getAttribute('data-rev') : x.articleKey === key || x.key === key)) : null;
      if (q) out.item = { id: q.id, kind: q.kind || q.type, ticker: q.ticker || q.matchedTicker || null, words: String(q.headline || q.label || q.text || '').slice(0, 200), link: q.url || (/^https?:/.test(q.articleKey || q.key || '') ? q.articleKey || q.key : null) };
      else if (key) out.item = { kind: 'news article', link: key.slice(0, 300) };
    } catch (x) {}
    return out;
  }
  // the last buttons he pressed, by their labels. Never what he typed; kept in memory only, on the owner's device
  const steps = [];
  function step(e) {
    if (!owner() || !e.target || !e.target.closest || e.target.closest(OURS)) return;
    const c = control(e.target);
    if (!c || c.kind === 'field') return;
    const last = steps[steps.length - 1];
    if (last && last.w === c.words && Date.now() - last.t < 1500) return;
    steps.push({ w: c.words, t: Date.now() }); if (steps.length > 10) steps.shift();
  }
  const recent = () => steps.filter(x => Date.now() - x.t < 15 * 60000).slice(-8).map(x => x.w);

  // ---------------- Supabase ----------------
  const base = () => (typeof getAnalyticsSupabaseUrl === 'function' ? getAnalyticsSupabaseUrl() : '').replace(/\/+$/, '').replace(/\/rest\/v1$/, '');
  const owner = () => { try { return typeof portAuthSignedIn === 'function' && portAuthSignedIn(); } catch (e) { return false; } };
  async function headers(extra) {
    try { if (typeof portAuthEnsureFresh === 'function') await portAuthEnsureFresh(); } catch (e) {}
    return typeof _analyticsWriteHeaders === 'function' ? _analyticsWriteHeaders(extra) : Object.assign({ 'Content-Type': 'application/json' }, extra || {});
  }
  function why(status, body) {
    const b = String(body || '');
    if (status === 404 || /PGRST205|admin_feedback.*(does not exist|not find)/i.test(b)) return 'the feedback table is not set up yet - run supabase/admin_feedback.sql (TRAPP2-ANALYTICS) in Supabase';
    if (status === 401 || status === 403 || /row-level security|permission denied/i.test(b)) return 'Supabase refused it - sign in as the owner (Home → account) and try again';
    return `Supabase answered ${status}${b ? ': ' + b.slice(0, 140) : ''}`;
  }
  async function send(row) {
    const u = base();
    if (!u) throw new Error('no Supabase address on this device - Home → Settings → Data sources');
    const r = await fetch(`${u}/rest/v1/admin_feedback`, { method: 'POST', headers: await headers({ Prefer: 'return=representation' }), body: JSON.stringify(row) });
    const t = await r.text().catch(() => '');
    if (!r.ok) { const e = new Error(why(r.status, t)); e.status = r.status; throw e; }
    try { const j = JSON.parse(t); return Array.isArray(j) ? j[0] : j; } catch (e) { return null; }
  }
  async function load() {
    const u = base();
    if (!u || !owner()) return null;
    const r = await fetch(`${u}/rest/v1/admin_feedback?select=id,created_at,page,spot,category,priority,note,status,filed_path,resolution,resolved_at&order=created_at.desc&limit=1000`, { headers: await headers(), cache: 'no-store' });
    const t = await r.text().catch(() => '');
    if (!r.ok) throw new Error(why(r.status, t));
    return JSON.parse(t || '[]');
  }
  const queue = () => { try { return JSON.parse(localStorage.getItem(QUEUE) || '[]') || []; } catch (e) { return []; } };
  const setQueue = q => { try { localStorage.setItem(QUEUE, JSON.stringify(q)); return true; } catch (e) { return false; } };       // z416: nothing is cut off; false = the device has no room
  let going = null;
  function flush() { return going || (going = flushOnce().finally(() => { going = null; })); }       // z416: opening the panel and Send at the same moment sent a waiting note twice
  async function flushOnce() {                           // the notes that waited on this device go first, oldest first
    const q = queue(), left = [];
    let sent = 0;
    S.stuck = null;
    for (const row of q) {
      try { await send(row); sent++; } catch (e) { left.push(row); S.stuck = e.message; if (e.status === 404) break; }
    }
    if (q.length) setQueue(left.concat(q.slice(left.length + sent), queue().slice(q.length)));       // and what was added meanwhile
    return { sent, left: queue().length };
  }

  // ---------------- the panel ----------------
  const chip = (k, v, label, on) => `<button type="button" class="seg-btn ${on ? 'active' : ''}" data-fb-${k}="${v}" style="font-size:10px">${esc(label)}</button>`;
  const stCol = s => (s === 'done' ? 'var(--pos)' : s === 'dropped' ? 'var(--ink-faint)' : s === 'filed' || s === 'in_progress' ? 'var(--amber)' : 'var(--ink)');
  const WAITS = r => r.status !== 'done' && r.status !== 'dropped';
  const rank = (list, v) => (i => (i < 0 ? 9 : i))(list.indexOf(v)), HOW = ['now', 'soon', 'later'], KIND = ['question', 'bug', 'data', 'change', 'idea'];       // the build order, as FIX/INDEX.md has it
  const et = iso => { const t = Date.parse(iso); return isFinite(t) ? new Date(t).toLocaleString('en-US', { timeZone: 'America/New_York', month: 'short', day: 'numeric', year: 'numeric', hour: 'numeric', minute: '2-digit' }) + ' ET' : ''; };
  function shown() {                                     // the notes the list shows, in its order
    const rows = S.rows || [], q = S.q.trim().toLowerCase();
    const r = S.show === 'open' ? rows.filter(WAITS).sort((a, b) => rank(HOW, a.priority) - rank(HOW, b.priority) || rank(KIND, a.category) - rank(KIND, b.category) || String(a.created_at).localeCompare(String(b.created_at)))
      : S.show === 'built' ? rows.filter(x => !WAITS(x)) : rows;
    return q ? r.filter(x => [`#${x.id}`, x.note, x.page, x.spot, x.category, x.resolution].some(v => String(v || '').toLowerCase().includes(q))) : r;
  }
  function toolsHtml() {
    const rows = S.rows || [];
    if (!rows.length) return '';
    const n = rows.filter(WAITS).length, b = (k, w) => `<button type="button" class="seg-btn ${S.show === k ? 'active' : ''}" data-fb-show="${k}" aria-pressed="${S.show === k}" style="font-size:10px">${w}</button>`;
    return `<div style="display:flex;gap:8px;flex-wrap:wrap;align-items:center;margin:6px 0"><span class="seg-control">${b('all', `All ${rows.length}`)}${b('open', `To build ${n}`)}${b('built', `Built ${rows.length - n}`)}</span>
      ${rows.length > 8 ? `<input type="search" data-fb-find aria-label="Find in your notes" placeholder="Find in your notes" value="${esc(S.q)}" style="flex:1;min-width:130px;font-size:13px;padding:5px 8px;background:var(--bg-elev,#1b1f26);color:var(--ink,#eee);border:1px solid var(--rule,#444);border-radius:4px">` : ''}</div>`;
  }
  function listHtml() {
    const q = queue(), dim = t => `<div style="font-family:var(--mono);font-size:10px;color:var(--ink-faint)">${t}</div>`;
    const waiting = q.length ? `<div style="font-family:var(--mono);font-size:10px;color:var(--amber);margin:6px 0">${q.length} note${q.length === 1 ? '' : 's'} waiting on this device${S.stuck ? `: ${esc(S.stuck)}` : ' - they go with the next Send'}</div>` : '';
    if (S.err) return waiting + `<div style="font-family:var(--mono);font-size:10px;color:var(--neg)">${esc(S.err)}</div>`;
    if (!S.rows) return waiting + dim('loading your notes…');
    if (!S.rows.length) return waiting + dim('No notes yet.');
    const rows = shown(), cut = S.all ? rows : rows.slice(0, 15);
    if (!rows.length) return waiting + dim(S.q.trim() ? 'No note says that.' : S.show === 'open' ? 'Nothing waits: every note is built.' : 'Nothing built yet.');
    return waiting + cut.map((r, i) => `<div style="border-top:1px solid var(--rule);padding:6px 0;font-size:12px;overflow-wrap:anywhere">
        <div style="display:flex;justify-content:space-between;gap:8px;font-family:var(--mono);font-size:9.5px;color:var(--ink-dim)">
          <span>${S.show === 'open' && !S.q.trim() ? `<strong style="color:var(--amber)">${i + 1}.</strong> ` : ''}#${esc(r.id)} · ${esc(et(r.created_at))} · ${esc(r.category)} · ${esc(r.priority)}</span>
          <span style="color:${stCol(r.status)};font-weight:700;white-space:nowrap">${esc(String(r.status || 'new').replace('_', ' ').toUpperCase())}</span></div>
        <div style="font-family:var(--mono);font-size:9.5px;color:var(--amber);margin:2px 0">${esc(r.page)}${r.spot ? ' › ' + esc(r.spot) : ''}</div>
        <div style="white-space:pre-wrap">${esc(r.note)}</div>
        ${r.filed_path ? `<div style="font-family:var(--mono);font-size:9.5px;color:var(--ink-faint)">TRAPP2-FIRM / ${esc(r.filed_path)}</div>` : ''}
        ${r.resolution ? `<div style="font-family:var(--mono);font-size:10px;color:${r.status === 'done' ? 'var(--pos)' : 'var(--ink-dim)'}">${r.status === 'done' ? '✓ ' : ''}${esc(r.resolution)}</div>` : ''}
      </div>`).join('') + (cut.length < rows.length ? `<button type="button" class="btn btn-ghost" data-fb-all style="font-size:10px;margin-top:6px">Show all ${rows.length}</button>` : '');
  }
  function list(m) {                                     // the list alone: the search field keeps its cursor
    const box = m && m.querySelector('[data-fb-list]');
    if (!box) return;
    box.innerHTML = listHtml();
    const all = box.querySelector('[data-fb-all]');
    if (all) all.onclick = () => { S.all = true; list(m); };
  }
  function render() {
    const m = document.getElementById('fb-modal');
    if (!m) return;
    const w = where();
    const draft = (() => { try { return localStorage.getItem(DRAFT) || ''; } catch (e) { return ''; } })();
    m.querySelector('[data-fb-body]').innerHTML = `
      <div style="font-family:var(--mono);font-size:9px;letter-spacing:.1em;color:var(--ink-faint);text-transform:uppercase">Where you are</div>
      <div data-fb-where style="font-size:13px;font-weight:700;margin:2px 0 6px">${esc(pageLine(w, S.spot))}</div>
      <div style="display:flex;gap:6px;flex-wrap:wrap;margin-bottom:10px">
        <button type="button" class="btn btn-ghost" data-fb-point style="font-size:10px">📍 Point at it</button>
        ${S.spot ? '<button type="button" class="btn btn-ghost" data-fb-unpoint style="font-size:10px">✕ the whole page</button>' : ''}
      </div>
      ${S.target || recent().length ? `<details style="font-family:var(--mono);font-size:10px;color:var(--ink-dim);line-height:1.6;margin:-4px 0 10px"><summary style="cursor:pointer">Sent with it, so Claude can find it and repeat it</summary>
        ${S.target ? `<div style="overflow-wrap:anywhere">Place: ${esc(S.target.path)}</div>${S.target.item ? `<div style="overflow-wrap:anywhere">Item: ${esc([S.target.item.ticker, S.target.item.words, S.target.item.link || S.target.item.id].filter(Boolean).join(' · '))}</div>` : ''}` : ''}
        ${recent().length ? `<div>Buttons you pressed before: ${esc(recent().join(' › '))}</div><div style="color:var(--ink-faint)">Their labels only, never what you type.</div>` : ''}</details>` : ''}
      <div style="display:flex;gap:10px;flex-wrap:wrap;align-items:center;margin-bottom:8px">
        <span class="seg-control">${CATS.map(([v, l]) => chip('cat', v, l, S.cat === v)).join('')}</span>
        <span class="seg-control">${PRI.map(([v, l]) => chip('pri', v, l, S.pri === v)).join('')}</span>
      </div>
      <textarea data-fb-note rows="5" placeholder="What should change here? What's wrong, what you expected, what would make it better." style="width:100%;box-sizing:border-box;font-size:13px;padding:8px">${esc(draft)}</textarea>
      <div style="display:flex;gap:8px;align-items:center;margin-top:8px;flex-wrap:wrap">
        <button type="button" class="btn" data-fb-send ${S.sending ? 'disabled' : ''}>${S.sending ? 'Sending…' : 'Send to TRAPP2-FIRM'}</button>
        <span data-fb-msg style="font-family:var(--mono);font-size:10px;color:var(--ink-dim)"></span>
      </div>
      <div style="font-family:var(--mono);font-size:9px;color:var(--ink-faint);line-height:1.6;margin-top:6px">It goes to Supabase with your sign-in. Tell Claude "read the fixes": it files what waits into TRAPP2-FIRM / FIX, ranks it into STATUS and builds from the top. GitHub files it by itself too, four times a day. No note is ever erased.</div>
      <div style="font-family:var(--mono);font-size:9px;letter-spacing:.1em;color:var(--ink-faint);text-transform:uppercase;margin-top:14px">Your notes</div>
      ${toolsHtml()}<div data-fb-list></div>`;
    list(m);
    wire(m);
  }
  function wire(m) {
    m.querySelectorAll('[data-fb-cat]').forEach(b => b.onclick = () => { keepDraft(m); S.cat = b.dataset.fbCat; render(); });
    m.querySelectorAll('[data-fb-pri]').forEach(b => b.onclick = () => { keepDraft(m); S.pri = b.dataset.fbPri; render(); });
    const note = m.querySelector('[data-fb-note]');
    if (note) note.oninput = () => keepDraft(m);
    const pt = m.querySelector('[data-fb-point]');
    if (pt) pt.onclick = () => { keepDraft(m); point(); };
    const un = m.querySelector('[data-fb-unpoint]');
    if (un) un.onclick = () => { keepDraft(m); S.spot = null; S.target = null; render(); };
    m.querySelectorAll('[data-fb-show]').forEach(b => b.onclick = () => { keepDraft(m); S.show = b.dataset.fbShow; S.all = false; render(); });       // z416
    const find = m.querySelector('[data-fb-find]');
    if (find) find.oninput = () => { S.q = find.value || ''; S.all = false; list(m); };
    const go = m.querySelector('[data-fb-send]');
    if (go) go.onclick = () => submit(m);
  }
  function keepDraft(m) { try { const n = m.querySelector('[data-fb-note]'); if (n) localStorage.setItem(DRAFT, n.value || ''); } catch (e) {} }
  async function submit(m) {
    const note = String((m.querySelector('[data-fb-note]') || {}).value || '').trim();
    const msg = m.querySelector('[data-fb-msg]');
    if (note.length < 3) { if (msg) msg.textContent = 'write the note first'; return; }
    const w = where();
    const row = {
      page: pageLine(w, null), spot: S.spot || null, category: S.cat, priority: S.pri, note,
      context: { tab: w.tab, ticker: w.ticker, build: window.APP_JS_BUILD || null, pages: typeof VALUATIO_BUILD !== 'undefined' ? VALUATIO_BUILD : null,
                 viewport: `${window.innerWidth}x${window.innerHeight}`, at: new Date().toISOString(),
                 units: (() => { try { return localStorage.getItem('valuatio.units.v1') || null; } catch (e) { return null; } })(),
                 ...(S.target ? { target: S.target } : {}), ...(recent().length ? { steps: recent() } : {}) },      // z412
    };
    S.sending = true; render();
    try {
      await flush();
      const got = await send(row);
      try { localStorage.removeItem(DRAFT); } catch (e) {}
      S.spot = null; S.target = null;
      S.sending = false;
      await refresh();
      const mm = document.querySelector('#fb-modal [data-fb-msg]');
      if (mm) { mm.style.color = 'var(--pos)'; mm.textContent = `Sent${got && got.id ? ' - #' + got.id : ''}. Tell Claude "read the fixes" when you want it built.`; }
    } catch (e) {
      const kept = setQueue(queue().concat([row]));     // kept on this device, sent with the next Send or open
      if (kept) try { localStorage.removeItem(DRAFT); } catch (x) {}
      S.sending = false; S.stuck = kept ? e.message : S.stuck;
      render();
      const mm = document.querySelector('#fb-modal [data-fb-msg]');
      if (mm) { mm.style.color = 'var(--neg)'; mm.textContent = kept ? `Not sent: ${e.message}. Kept on this device - it goes with the next Send.` : `Not sent: ${e.message}. This device has no room to keep it: copy your note before you close this.`; }
      if (!kept) { const n_ = document.querySelector('#fb-modal [data-fb-note]'); if (n_) n_.value = note; }
    }
  }
  // "Point at it" (z412): the panel steps aside, a sheet of glass takes the taps, a bar says what to do. Three states:
  //   tap     the next tap names what is under the glass          browse  the glass is up: the page works, he opens what he means
  //   picked  outlined and named; he takes it, takes the part around it, or points again
  let P = null;
  function point() {
    const m = document.getElementById('fb-modal');
    if (!m || P) return;
    S.picking = true;
    m.style.display = 'none';
    const mk = (id, css_) => { const d = document.createElement('div'); d.id = id; d.style.cssText = css_; document.body.appendChild(d); return d; };
    P = { mode: 'tap', el: null, self: false, top: false, m,
      glass: mk('fb-point-glass', 'position:fixed;inset:0;z-index:100012;cursor:crosshair;background:rgba(224,176,76,.05);touch-action:pan-x pan-y'),
      box: mk('fb-point-box', 'position:fixed;z-index:100013;pointer-events:none;border:2px solid var(--amber,#e0b04c);background:rgba(224,176,76,.16);border-radius:4px;display:none'),
      bar: mk('fb-point-bar', '') };
    P.bar.setAttribute('role', 'toolbar'); P.bar.setAttribute('aria-label', 'Point at it');
    P.glass.addEventListener('click', e => { e.preventDefault(); e.stopPropagation(); pick(e.clientX, e.clientY); });
    P.bar.addEventListener('click', e => {
      e.stopPropagation();
      const k = e.target && e.target.closest ? (e.target.closest('[data-p]') || { dataset: {} }).dataset.p : null;
      if (k === 'stop') stop(null);
      else if (k === 'use') stop(P.el);
      else if (k === 'browse') { P.mode = 'browse'; P.el = null; if (P.self) { P.self = false; P.m.style.display = 'none'; } bar(); }
      else if (k === 'tap') { P.mode = 'tap'; P.el = null; bar(); }
      else if (k === 'self') { P.self = !P.self; P.m.style.display = P.self ? 'flex' : 'none'; P.mode = 'tap'; P.el = null; bar(); }
      else if (k === 'up') { const a = wider(P.el); if (a) { P.el = a; bar(); } }
      else if (k === 'move') { P.top = !P.top; bar(); }
    });
    document.addEventListener('keydown', onKey, true);
    P.follow = setInterval(outline, 120);       // the page may scroll or redraw under the glass
    bar();
  }
  function onKey(e) { if (P && e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); if (P.mode === 'picked') { P.mode = 'tap'; P.el = null; bar(); } else stop(null); } }
  function under(x, y) {                        // what is under the glass there
    const off = [P.glass, P.box, P.bar].map(d => [d, d.style.pointerEvents]);
    off.forEach(([d]) => { d.style.pointerEvents = 'none'; });
    try { return document.elementFromPoint(x, y); } finally { off.forEach(([d, v]) => { d.style.pointerEvents = v; }); }
  }
  function pick(x, y) {
    const el = under(x, y);
    if (!el || el === document.body || el === document.documentElement) return;
    const c = control(el);
    P.el = c ? c.el : el; P.mode = 'picked'; bar();
  }
  function wider(el) {                          // the next part around it that is clearly bigger, up to the page or the pop-up
    const r = el.getBoundingClientRect();
    for (let a = el.parentElement; a && a !== document.body && a !== document.documentElement; a = a.parentElement) { const q = a.getBoundingClientRect(); if (q.width * q.height > r.width * r.height * 1.15) return a; }
    return null;
  }
  function outline() {
    if (!P) return;
    const on = P.mode === 'picked' && P.el && P.el.isConnected, r = on ? P.el.getBoundingClientRect() : null, d = P.box.style;
    d.display = on ? 'block' : 'none';
    if (on) { d.left = `${r.left - 3}px`; d.top = `${r.top - 3}px`; d.width = `${r.width + 6}px`; d.height = `${r.height + 6}px`; }
  }
  function bar() {
    const b = (k, w, main) => `<button type="button" data-p="${k}" style="font:700 12px var(--mono,monospace);min-height:38px;padding:8px 12px;border-radius:6px;cursor:pointer;border:1px solid ${main ? 'var(--amber,#e0b04c)' : 'var(--rule,#444)'};background:${main ? 'var(--amber,#e0b04c)' : 'var(--bg-elev,#222)'};color:${main ? '#000' : 'var(--ink,#eee)'}">${w}</button>`;
    const say = P.mode === 'browse' ? 'The page works as usual. Open what you mean, then press Point.' : P.mode === 'picked' ? `<strong>${esc(nameOf(P.el))}</strong>` : P.self ? 'Tap the part of this tool you mean.' : 'Tap what you mean. Nothing you tap is pressed.';
    const keys = P.mode === 'browse' ? b('tap', '📍 Point', 1) : P.mode === 'picked' ? b('use', '✓ Use this', 1) + (wider(P.el) ? b('up', '⬆ Bigger part') : '') + b('tap', '📍 Again')
      : b('browse', '👆 Click first') + b('self', P.self ? 'Hide this tool' : 'This tool');
    P.glass.style.display = P.mode === 'browse' ? 'none' : 'block';
    P.bar.style.cssText = `position:fixed;left:8px;right:8px;${P.top ? 'top:calc(8px + env(safe-area-inset-top,0px))' : 'bottom:calc(8px + env(safe-area-inset-bottom,0px))'};margin:0 auto;max-width:560px;z-index:100014;background:var(--bg-card,#14171c);color:var(--ink,#eee);border:1px solid var(--amber,#e0b04c);border-radius:8px;padding:10px 12px;box-shadow:0 6px 30px rgba(0,0,0,.6);box-sizing:border-box`;
    P.bar.innerHTML = `<div role="status" style="font:12px/1.5 var(--mono,monospace);overflow-wrap:anywhere;margin-bottom:8px">📍 ${say}</div><div style="display:flex;gap:6px;flex-wrap:wrap">${keys}${b('move', P.top ? '↓ Bar down' : '↑ Bar up')}${b('stop', '✕ Cancel')}</div>`;
    outline();
  }
  function stop(el) {
    if (!P) return;
    const { m, glass, box, bar: b, follow } = P;
    if (el && el.isConnected) {
      S.target = targetOf(el);
      const b_ = popup(), tail = b_ ? ` › ${b_.title} (pop-up)` : '';        // the line above names the open pop-up already
      S.spot = tail && S.target.name.endsWith(tail) ? S.target.name.slice(0, -tail.length) : S.target.name;
    }
    P = null;
    clearInterval(follow); document.removeEventListener('keydown', onKey, true);
    for (const d of [glass, box, b]) d.remove();
    S.picking = false;
    m.style.display = 'flex';                          // z350: '' dropped the flex centring - the panel sat at the top left
    render();
  }
  async function refresh() {
    S.err = null;
    try { S.rows = await load(); } catch (e) { S.rows = []; S.err = e.message; }
    render();
  }
  // z337: open({note, category, priority, spot}) fills the panel - e.g. the bot insights' proposals for his yes or no
  function open(pre) {
    if (!owner()) {
      if (typeof flashStatus === 'function') flashStatus('Feedback is for the owner: sign in first (Home → account)', 'error');
      return;
    }
    let m = document.getElementById('fb-modal');
    if (!m) {
      m = document.createElement('div');
      m.id = 'fb-modal';
      m.style.cssText = 'position:fixed;inset:0;z-index:100010;background:rgba(0,0,0,.55);display:flex;align-items:flex-start;justify-content:center;overflow:auto;padding:40px 10px';      // z412: above every other pop-up
      m.innerHTML = `<div style="background:var(--bg,#111);border:1px solid var(--rule,#333);border-radius:8px;max-width:640px;width:100%;padding:14px 16px;box-shadow:0 10px 40px rgba(0,0,0,.6)">
        <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:8px"><strong style="font-size:15px">Admin feedback</strong><button type="button" class="btn btn-ghost" data-fb-close style="font-size:11px">✕</button></div>
        <div data-fb-body></div></div>`;
      m.addEventListener('click', e => { if (e.target === m && !S.picking) close(); });
      m.querySelector('[data-fb-close]').onclick = close;
      document.body.appendChild(m);
    }
    m.style.display = 'flex';
    S.rows = null;
    if (pre && typeof pre === 'object') {
      if (pre.category && CATS.some(([k]) => k === pre.category)) S.cat = pre.category;
      if (pre.priority && PRI.some(([k]) => k === pre.priority)) S.pri = pre.priority;
      if (pre.spot) { S.spot = String(pre.spot).slice(0, 200); S.target = null; }
      if (pre.note) { try { localStorage.setItem(DRAFT, String(pre.note).slice(0, 8000)); } catch (e) {} }
    }
    render();
    flush().then(refresh, refresh);
  }
  function close() { if (P) stop(null); const m = document.getElementById('fb-modal'); if (m) { keepDraft(m); m.remove(); } float(); }

  // ---------------- the header button: the owner only ----------------
  function button() {
    const bell = document.getElementById('notif-btn');
    if (!bell || !bell.parentNode) return;
    let b = document.getElementById('fb-btn');
    if (!b) {
      b = document.createElement('button');
      b.id = 'fb-btn';
      b.className = 'masthead-icon-btn';
      b.title = 'Admin feedback · tell Claude what to change, right where you are';
      b.setAttribute('aria-label', 'Open admin feedback');
      b.innerHTML = '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 20h9"/><path d="M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4Z"/></svg><span class="notif-badge" id="fb-badge" style="display:none">0</span>';
      b.onclick = () => open();
      bell.parentNode.insertBefore(b, bell.nextSibling);
    }
    b.style.display = owner() ? '' : 'none';
    const n = queue().length, badge = document.getElementById('fb-badge');
    if (badge) { badge.textContent = String(n); badge.style.display = n ? '' : 'none'; }
    float();
  }
  // z412: a pop-up covers the header, a long page scrolls it away: then the ✎ is a tab on the left edge, in the margin, where it covers no button
  function float() {
    const b = document.getElementById('fb-btn');
    if (!b || typeof document.elementFromPoint !== 'function') return;
    const r = b.getBoundingClientRect(), x = r.left + r.width / 2, y = r.top + r.height / 2, busy = !!P || !!document.getElementById('fb-modal');
    const top = r.width && x > 0 && y > 0 && x < innerWidth && y < innerHeight ? document.elementFromPoint(x, y) : null, seen = !!top && (top === b || b.contains(top));
    let f = document.getElementById('fb-float');
    if (!owner() || busy || seen) { if (f) f.style.display = 'none'; return; }
    if (!f) {
      f = document.createElement('button');
      f.id = 'fb-float'; f.type = 'button'; f.title = 'Admin feedback on what is open right now'; f.setAttribute('aria-label', 'Open admin feedback');
      f.style.cssText = 'position:fixed;left:0;top:46%;z-index:100009;width:27px;height:54px;padding:0;border-radius:0 9px 9px 0;border:1px solid var(--amber,#e0b04c);border-left:none;background:var(--bg-card,#14171c);color:var(--amber,#e0b04c);font-size:16px;line-height:1;cursor:pointer;box-shadow:0 4px 16px rgba(0,0,0,.5);opacity:.9';
      f.textContent = '✎';
      f.addEventListener('click', e => { e.preventDefault(); e.stopPropagation(); open(); });
      document.body.appendChild(f);
    }
    f.style.display = '';
  }
  let soon = null;
  const later = () => { if (!soon) soon = setTimeout(() => { soon = null; float(); }, 180); };
  function boot() {
    button(); setInterval(button, 15000);
    document.addEventListener('click', step, true);
    document.addEventListener('click', later, true);
    if (typeof window.addEventListener === 'function') { window.addEventListener('scroll', later, { passive: true }); window.addEventListener('resize', later); }
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot); else boot();
  window.AdminFeedback = { open, close, where, pageLine, spotOf, nameOf, targetOf, pathOf, point, steps: recent, _P: () => P, send, load, flush, queue, shown, listHtml, toolsHtml, _S: S };
})();
