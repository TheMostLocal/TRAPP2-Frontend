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
   ========================================================================== */
(function () {
  'use strict';
  const QUEUE = 'valuatio.feedback.queue.v1';           // notes waiting to be sent from this device
  const DRAFT = 'valuatio.feedback.draft.v1';
  const CATS = [['bug', 'Bug'], ['change', 'Change'], ['idea', 'Idea'], ['data', 'Data'], ['question', 'Question']];
  const PRI = [['now', 'Now'], ['soon', 'Soon'], ['later', 'Later']];
  const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const S = { cat: 'change', pri: 'soon', spot: null, rows: null, err: null, sending: false, picking: false };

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
    return { tab, crumbs: crumbs.concat(views), ticker };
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
    const r = await fetch(`${u}/rest/v1/admin_feedback?select=id,created_at,page,spot,category,priority,note,status,filed_path,resolution,resolved_at&order=created_at.desc&limit=25`, { headers: await headers(), cache: 'no-store' });
    const t = await r.text().catch(() => '');
    if (!r.ok) throw new Error(why(r.status, t));
    return JSON.parse(t || '[]');
  }
  const queue = () => { try { return JSON.parse(localStorage.getItem(QUEUE) || '[]') || []; } catch (e) { return []; } };
  const setQueue = q => { try { localStorage.setItem(QUEUE, JSON.stringify(q.slice(-50))); } catch (e) {} };
  async function flush() {                               // the notes that waited on this device go first, oldest first
    const q = queue(), left = [];
    let sent = 0;
    for (const row of q) {
      try { await send(row); sent++; } catch (e) { left.push(row); if (e.status === 404) break; }
    }
    setQueue(left.concat(q.slice(left.length + sent)));
    return { sent, left: queue().length };
  }

  // ---------------- the panel ----------------
  const chip = (k, v, label, on) => `<button type="button" class="seg-btn ${on ? 'active' : ''}" data-fb-${k}="${v}" style="font-size:10px">${esc(label)}</button>`;
  const stCol = s => (s === 'done' ? 'var(--pos)' : s === 'dropped' ? 'var(--ink-faint)' : s === 'filed' || s === 'in_progress' ? 'var(--amber)' : 'var(--ink)');
  function listHtml() {
    const q = queue();
    const waiting = q.length ? `<div style="font-family:var(--mono);font-size:10px;color:var(--amber);margin:6px 0">${q.length} note${q.length === 1 ? '' : 's'} waiting on this device - they go with the next Send</div>` : '';
    if (S.err) return waiting + `<div style="font-family:var(--mono);font-size:10px;color:var(--neg)">${esc(S.err)}</div>`;
    if (!S.rows) return waiting + '<div style="font-family:var(--mono);font-size:10px;color:var(--ink-faint)">loading your notes…</div>';
    if (!S.rows.length) return waiting + '<div style="font-family:var(--mono);font-size:10px;color:var(--ink-faint)">No notes yet.</div>';
    return waiting + S.rows.map(r => `<div style="border-top:1px solid var(--rule);padding:6px 0;font-size:12px">
        <div style="display:flex;justify-content:space-between;gap:8px;font-family:var(--mono);font-size:9.5px;color:var(--ink-dim)">
          <span>#${esc(r.id)} · ${esc(String(r.created_at || '').slice(0, 16).replace('T', ' '))} · ${esc(r.category)} · ${esc(r.priority)}</span>
          <span style="color:${stCol(r.status)};font-weight:700">${esc(String(r.status || 'new').toUpperCase())}</span></div>
        <div style="font-family:var(--mono);font-size:9.5px;color:var(--amber);margin:2px 0">${esc(r.page)}${r.spot ? ' › ' + esc(r.spot) : ''}</div>
        <div style="white-space:pre-wrap">${esc(r.note)}</div>
        ${r.filed_path ? `<div style="font-family:var(--mono);font-size:9.5px;color:var(--ink-faint)">TRAPP2-FIRM / ${esc(r.filed_path)}</div>` : ''}
        ${r.resolution ? `<div style="font-family:var(--mono);font-size:10px;color:var(--pos)">✓ ${esc(r.resolution)}</div>` : ''}
      </div>`).join('');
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
      <div style="display:flex;gap:10px;flex-wrap:wrap;align-items:center;margin-bottom:8px">
        <span class="seg-control">${CATS.map(([v, l]) => chip('cat', v, l, S.cat === v)).join('')}</span>
        <span class="seg-control">${PRI.map(([v, l]) => chip('pri', v, l, S.pri === v)).join('')}</span>
      </div>
      <textarea data-fb-note rows="5" placeholder="What should change here? What's wrong, what you expected, what would make it better." style="width:100%;box-sizing:border-box;font-size:13px;padding:8px">${esc(draft)}</textarea>
      <div style="display:flex;gap:8px;align-items:center;margin-top:8px;flex-wrap:wrap">
        <button type="button" class="btn" data-fb-send ${S.sending ? 'disabled' : ''}>${S.sending ? 'Sending…' : 'Send to TRAPP2-FIRM'}</button>
        <span data-fb-msg style="font-family:var(--mono);font-size:10px;color:var(--ink-dim)"></span>
      </div>
      <div style="font-family:var(--mono);font-size:9px;color:var(--ink-faint);line-height:1.6;margin-top:6px">It goes to Supabase with your sign-in, then into TRAPP2-FIRM / FIX by the Feedback intake (four times a day, or at once: GitHub → TRAPP2-FIRM → Actions → Feedback intake → Run). Claude reads FIX, ranks it into STATUS, builds the fix and marks it done here.</div>
      <div style="font-family:var(--mono);font-size:9px;letter-spacing:.1em;color:var(--ink-faint);text-transform:uppercase;margin-top:14px">Your notes</div>
      <div data-fb-list>${listHtml()}</div>`;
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
    if (un) un.onclick = () => { S.spot = null; render(); };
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
                 units: (() => { try { return localStorage.getItem('valuatio.units.v1') || null; } catch (e) { return null; } })() },
    };
    S.sending = true; render();
    try {
      await flush();
      const got = await send(row);
      try { localStorage.removeItem(DRAFT); } catch (e) {}
      S.spot = null;
      S.sending = false;
      await refresh();
      const mm = document.querySelector('#fb-modal [data-fb-msg]');
      if (mm) { mm.style.color = 'var(--pos)'; mm.textContent = `Sent${got && got.id ? ' - #' + got.id : ''}. It is filed into TRAPP2-FIRM / FIX on the next intake.`; }
    } catch (e) {
      setQueue(queue().concat([row]));                  // kept on this device, sent with the next Send or open
      try { localStorage.removeItem(DRAFT); } catch (x) {}
      S.sending = false;
      render();
      const mm = document.querySelector('#fb-modal [data-fb-msg]');
      if (mm) { mm.style.color = 'var(--neg)'; mm.textContent = `Not sent: ${e.message}. Kept on this device - it goes with the next Send.`; }
    }
  }
  // "Point at it": the panel steps aside; the next tap on the page names the card or chart under it
  function point() {
    const m = document.getElementById('fb-modal');
    if (!m) return;
    S.picking = true;
    m.style.display = 'none';
    const tip = document.createElement('div');
    tip.id = 'fb-point-tip';
    tip.textContent = '📍 Tap the card, table or chart you mean · Esc to cancel';
    tip.style.cssText = 'position:fixed;left:50%;top:10px;transform:translateX(-50%);z-index:100001;background:var(--amber,#e0b04c);color:#000;font:700 12px var(--mono,monospace);padding:8px 12px;border-radius:6px;box-shadow:0 2px 10px rgba(0,0,0,.4)';
    document.body.appendChild(tip);
    document.body.style.cursor = 'crosshair';
    const done = (spot) => {
      document.removeEventListener('click', onTap, true);
      document.removeEventListener('keydown', onKey, true);
      tip.remove();
      document.body.style.cursor = '';
      S.picking = false;
      if (spot) S.spot = spot;
      m.style.display = 'flex';                        // z350: '' dropped the flex centring - the panel sat at the top left
      render();
    };
    const onTap = e => { if (e.target === tip) return; e.preventDefault(); e.stopPropagation(); done(spotOf(e.target)); };
    const onKey = e => { if (e.key === 'Escape') { e.preventDefault(); done(null); } };
    setTimeout(() => { document.addEventListener('click', onTap, true); document.addEventListener('keydown', onKey, true); }, 50);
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
      m.style.cssText = 'position:fixed;inset:0;z-index:100000;background:rgba(0,0,0,.55);display:flex;align-items:flex-start;justify-content:center;overflow:auto;padding:40px 10px';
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
      if (pre.spot) S.spot = String(pre.spot).slice(0, 200);
      if (pre.note) { try { localStorage.setItem(DRAFT, String(pre.note).slice(0, 8000)); } catch (e) {} }
    }
    render();
    flush().then(refresh, refresh);
  }
  function close() { const m = document.getElementById('fb-modal'); if (m) { keepDraft(m); m.remove(); } }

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
      b.onclick = open;
      bell.parentNode.insertBefore(b, bell.nextSibling);
    }
    b.style.display = owner() ? '' : 'none';
    const n = queue().length, badge = document.getElementById('fb-badge');
    if (badge) { badge.textContent = String(n); badge.style.display = n ? '' : 'none'; }
  }
  function boot() { button(); setInterval(button, 15000); }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot); else boot();
  window.AdminFeedback = { open, close, where, pageLine, spotOf, send, load, flush, queue, _S: S };
})();
