/* ==========================================================================
   botmirror.js — ONE BOOK, ONE TRADER (z121). Load after app.js and botsync.js.

   The GitHub runner (TRAPP2-BOT) is the only thing that trades, and only in the
   NYSE regular session: 09:30–16:00 ET (13:00 on half days), never on weekends
   or exchange holidays. TRAPP2-BOT pipeline/market_hours.py decides; the
   calendar below follows the same rules, so the app and the runner agree.
   Every device shows the runner's journal, so trades, ledger and bankroll are
   identical everywhere — local storage is only a cache of that journal.

   * Sync: on load, when the Bets tab opens, every 2 min while it's open, when
     the app comes back to the foreground, and a few minutes after a Run — the
     runner's journal REPLACES this device's trades, transactions and bankroll.
     Nothing is merged, and botsync sees a merge, so nothing is echoed back.
   * Trades only this device has (opened here before one-book trading) are set
     aside — never counted — until you Send them to the runner (adopt) or
     Discard them.
   * Run asks the runner to run now (workflow dispatch). The runner itself only
     trades if the session is open; the button says when it isn't.
   * The app never opens, closes, trims or rebalances, never exits a position
     while you browse, and never writes bot trades to Supabase. Add cash
     becomes a deposit / withdrawal request that the runner books.
   * Escape hatch: localStorage 'valuatio.bot.appTrading' = '1' restores the
     z100–z120 behaviour (pair it with the runner's RUNNER_APP_TRADES=1).

   z186 — the strip also shows the runner's RISK BOOK (drawdown throttle, exposures, sector caps, shorts).

   z295 — BotMirror.decision(id): the trade's decision log record (TRAPP2-BOT data/floor/decisions.json) for its receipt.

   z296 — the strip's Minutes button: the day's session minutes (TRAPP2-BOT data/floor/minutes/<ET date>.jsonl) - who said what.

   z122 — the bot is AUTONOMOUS: the Bets tab offers nothing that runs, trades or
   sends. Removed there: Run Scan, Rebalance Cash, Retrain, Import Repo / File,
   Commit, the editable cash card, Run now, Send to runner / Discard. Nothing is
   dispatched or requested from a device; Run, Add cash and edit-cash calls are
   no-ops. Kept: the journal view, Refresh (re-reads the journal), Export (a
   download) and Repo ↗.
   ========================================================================== */
(function () {
  'use strict';
  const ON = () => { try { return localStorage.getItem('valuatio.bot.appTrading') !== '1'; } catch (e) { return true; } };
  const OWNER = () => { try { if (typeof VALUATIO_OWNER !== 'undefined' && VALUATIO_OWNER) return String(VALUATIO_OWNER); } catch (e) {} return 'TheMostLocal'; };
  const RAW = () => (typeof GH_RAW !== 'undefined' ? GH_RAW : 'https://raw.githubusercontent.com/' + OWNER());
  const API = () => (typeof GH_API_REPOS !== 'undefined' ? GH_API_REPOS : 'https://api.github.com/repos/' + OWNER()) + '/TRAPP2-BOT';
  const OUTBOX = 'valuatio.bot.outbox.v1', ASIDE = 'valuatio.bot.deviceOnly.v1', ASIDE_OFF = 'valuatio.bot.deviceOnly.discarded.v1', SYNC = 'valuatio.bot.mirror.v1';
  const j = (k, d) => { try { return JSON.parse(localStorage.getItem(k) || '') || d; } catch (e) { return d; } };
  const put = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) {} };
  const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const flash = (m, k) => { try { if (typeof flashStatus === 'function') flashStatus(m, k || ''); } catch (e) {} };
  const uid = p => `${p}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`;
  const S = { busy: false, err: null };

  // ---- NYSE regular session in ET — the same rules as TRAPP2-BOT market_hours.py ----
  const p2 = n => String(n).padStart(2, '0');
  const ymd = (y, m, d) => `${y}-${p2(m)}-${p2(d)}`;
  const dowOf = s => new Date(s + 'T00:00:00Z').getUTCDay();                 // 0 = Sunday
  const addD = (s, k) => { const t = new Date(s + 'T00:00:00Z'); t.setUTCDate(t.getUTCDate() + k); return t.toISOString().slice(0, 10); };
  function easter(y) {
    const a = y % 19, b = Math.floor(y / 100), c = y % 100, d = Math.floor(b / 4), e = b % 4, f = Math.floor((b + 8) / 25);
    const g = Math.floor((b - f + 1) / 3), h = (19 * a + b - d - g + 15) % 30, i = Math.floor(c / 4), k = c % 4;
    const l = (32 + 2 * e + 2 * i - h - k) % 7, m = Math.floor((a + 11 * h + 22 * l) / 451), n = h + l - 7 * m + 114;
    return ymd(y, Math.floor(n / 31), (n % 31) + 1);
  }
  const observed = (s, allowFri) => { const w = dowOf(s); return w === 6 ? (allowFri ? addD(s, -1) : null) : w === 0 ? addD(s, 1) : s; };
  const nthWd = (y, m, wd, n) => ymd(y, m, 1 + ((wd - dowOf(ymd(y, m, 1)) + 7) % 7) + 7 * (n - 1));
  const lastWd = (y, m, wd) => { const last = new Date(Date.UTC(y, m, 0)).getUTCDate(); return ymd(y, m, last - ((dowOf(ymd(y, m, last)) - wd + 7) % 7)); };
  const HC = {};
  function holidays(y) {
    if (HC[y]) return HC[y];
    const h = {}, ny = observed(ymd(y, 1, 1), false);
    if (ny) h[ny] = "New Year's Day";
    h[nthWd(y, 1, 1, 3)] = 'Martin Luther King Jr. Day';
    h[nthWd(y, 2, 1, 3)] = "Washington's Birthday";
    h[addD(easter(y), -2)] = 'Good Friday';
    h[lastWd(y, 5, 1)] = 'Memorial Day';
    if (y >= 2022) h[observed(ymd(y, 6, 19), true)] = 'Juneteenth';
    h[observed(ymd(y, 7, 4), true)] = 'Independence Day';
    h[nthWd(y, 9, 1, 1)] = 'Labor Day';
    h[nthWd(y, 11, 4, 4)] = 'Thanksgiving Day';
    h[observed(ymd(y, 12, 25), true)] = 'Christmas Day';
    return (HC[y] = h);
  }
  const EXTRA = { '2025-01-09': 'National Day of Mourning (President Carter)' };
  function earlyCloses(y) {
    const out = [addD(nthWd(y, 11, 4, 4), 1)], j4 = dowOf(ymd(y, 7, 4)), xe = ymd(y, 12, 24), h = holidays(y);
    if (j4 >= 2 && j4 <= 5) out.push(ymd(y, 7, 3));
    if (dowOf(xe) >= 1 && dowOf(xe) <= 5) out.push(xe);
    return out.filter(s => dowOf(s) >= 1 && dowOf(s) <= 5 && !h[s]);
  }
  function dayStatus(s) {
    const w = dowOf(s);
    if (w === 0 || w === 6) return [false, null, 'weekend'];
    if (EXTRA[s]) return [false, null, EXTRA[s]];
    const y = +s.slice(0, 4), h = holidays(y);
    if (h[s]) return [false, null, h[s]];
    if (earlyCloses(y).includes(s)) return [true, 780, 'early close (1:00 pm ET)'];
    return [true, 960, 'regular'];
  }
  const ETF = new Intl.DateTimeFormat('en-US', { timeZone: 'America/New_York', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });
  function etParts(d) {
    const o = {}; for (const p of ETF.formatToParts(d)) o[p.type] = p.value;
    return { date: `${o.year}-${o.month}-${o.day}`, min: (+o.hour % 24) * 60 + (+o.minute) };
  }
  function session(now) {
    const { date, min } = etParts(now || new Date());
    const [ok, close, label] = dayStatus(date);
    const open = !!(ok && min >= 570 && min < close);
    const state = open ? 'open' : !ok ? label : (min < 570 ? 'pre-market' : 'after the close');
    let next = null;
    if (!open) for (let k = 0; k < 20; k++) { const s = addD(date, k); if (!dayStatus(s)[0] || (k === 0 && min >= 570)) continue; next = s; break; }
    const hm = m => `${Math.floor(m / 60) % 12 || 12}:${p2(m % 60)} ${m >= 720 ? 'PM' : 'AM'}`;   // z136: AM / PM on screen
    const day = s => new Date(s + 'T12:00:00Z').toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric', timeZone: 'UTC' });
    const text = open ? `NYSE open · closes ${hm(close)} ET${close === 780 ? ' (half day)' : ''}`
      : `NYSE closed (${state})${next ? ` · opens ${next === date ? 'today' : day(next)} 9:30 AM ET` : ''}`;
    return { open, state, label, date, min, closeMin: close, next, text };
  }

  // ---- the runner's journal is the book ----
  async function fetchJournal() {
    // z159: Supabase first - the runner pushes the journal there the moment a pass ends (a 1-row head check,
    // the full journal only when it's newer). GitHub (5-minute raw cache) when Supabase isn't set up, fails,
    // or - while the NYSE is open - holds nothing from the last 45 minutes (the pushes may have stopped).
    try {
      if (window.LiveData && typeof window.LiveData.journal === 'function') {
        const lj = await window.LiveData.journal();
        const age = lj && lj.generatedAt ? Date.now() - Date.parse(lj.generatedAt) : Infinity;
        if (lj && lj.doc && (!session().open || age < 45 * 60000)) { S.src = 'supabase'; return lj.doc; }
      }
    } catch (e) {}
    S.src = 'github';
    const r = await fetch(`${RAW()}/TRAPP2-BOT/main/data/bot_training_data.json?_v=${Math.floor(Date.now() / 60000)}`, { cache: 'no-store' });
    if (!r.ok) throw new Error('journal HTTP ' + r.status);
    const d = await r.json();
    if (!d || !Array.isArray(d.trades)) throw new Error('journal has no trades');
    return d;
  }
  // z291: the Trading Floor (build #10, §1o) - TRAPP2-BOT data/floor/floor.json, written with the journal: the traders with
  // their books (VAL = the runner's journal) and the floor overall (the books added up). z360: a trader with a book of its
  // own (data/floor/books/<ID>.json) brings what it is worth as `money`; each one says its own status.
  async function fetchFloor() {
    try {
      const r = await fetch(`${RAW()}/TRAPP2-BOT/main/data/floor/floor.json?_v=${Math.floor(Date.now() / 300000)}`, { cache: 'no-store' });
      if (!r.ok) return null;
      const d = await r.json();
      if (!d || !Array.isArray(d.members)) return null;
      return { asOf: d.asOf || null, floor: d.floor || null, bankroll: d.bankroll,
               members: d.members.map(m => ({ id: m.id, role: m.role || '', trading: !!m.trading, status: m.status || '', score: m.score || null, money: m.money || null })) };
    } catch (e) { return null; }
  }
  // z295: THE DECISION LOG (build #10, §1o chip 4) - TRAPP2-BOT data/floor/decisions.json: one record per trade as the bot
  // first wrote it (thesis, evidence, context, conviction, sizing, the exit plan, what it knew when) and a closed trade's
  // review against SPY and its sector's ETF. Read when a trade's receipt opens; kept 5 minutes; a miss is never cached.
  const DEC = { at: 0, doc: null, p: null };
  function fetchDecisions() {
    const now = Date.now();
    if (DEC.doc && now - DEC.at < 300000) return Promise.resolve(DEC.doc);
    if (DEC.p) return DEC.p;
    DEC.p = (async () => {
      try {
        const r = await fetch(`${RAW()}/TRAPP2-BOT/main/data/floor/decisions.json?_v=${Math.floor(now / 300000)}`, { cache: 'no-store' });
        if (!r.ok) return null;
        const d = await r.json();
        if (!d || !d.records || typeof d.records !== 'object' || Array.isArray(d.records)) return null;
        DEC.doc = d; DEC.at = Date.now();
        return d;
      } catch (e) { return null; } finally { DEC.p = null; }
    })();
    return DEC.p;
  }
  async function decision(id) {
    const d = await fetchDecisions();
    const r = d && id ? d.records[id] : null;
    return r && typeof r === 'object' ? Object.assign({}, r, { _file: { asOf: d.asOf || null, exitNote: d.exitNote || '', reviewBasis: d.reviewBasis || '' } }) : null;
  }
  // z296: THE SESSION MINUTES (build #10, §1o chip 5 - the debate layer's first form) - TRAPP2-BOT
  // data/floor/minutes/<ET date>.jsonl: each pass's own log lines sorted by who said them - VAL (scan, takes, passes,
  // reviews), VERA (the risk book's limits and vetoes), the floor (the market it read); a line that only repeats the
  // session's earlier words is left out by the bot. Read when the strip's Minutes button opens them; a day kept 2 minutes.
  const MIN = {};
  async function fetchMinutes(day) {
    const c = MIN[day];
    if (c && Date.now() - c.at < 120000) return c.rows;
    try {
      const r = await fetch(`${RAW()}/TRAPP2-BOT/main/data/floor/minutes/${day}.jsonl?_v=${Math.floor(Date.now() / 120000)}`, { cache: 'no-store' });
      if (!r.ok) return null;
      const rows = String(await r.text()).split('\n').map(l => { try { return JSON.parse(l); } catch (e) { return null; } })
        .filter(x => x && typeof x === 'object' && !Array.isArray(x) && x.text);
      MIN[day] = { at: Date.now(), rows };
      return rows;
    } catch (e) { return null; }
  }
  // z360: the floor's other traders speak for themselves once they are switched on (VINCE, VIRGIL) - a chip each that day
  const WHO_COL = { VAL: 'var(--amber)', VERA: '#e06c75', floor: '#7faaca', VINCE: '#98c379', VIRGIL: '#c49ae0',
                    VANCE: '#5fa8e8', VITO: '#e08a50', VAN: '#4fb3a9', VEX: '#a3a84e', VIO: '#d9a5b3', VON: '#d468a8', VIK: '#8b93ee' };   // z382: floordesk.js uses them too
  const WHO_OK = w => /^(?:floor|[A-Z][A-Z0-9]{1,11})$/.test(String(w || ''));
  function minutesHtml(day, rows, who) {
    const t = s => { const d = new Date(s); return isFinite(d) && s ? d.toLocaleTimeString('en-US', { timeZone: 'America/New_York', hour: 'numeric', minute: '2-digit' }) : ''; };
    const n = { VAL: 0, VERA: 0, floor: 0 };
    const others = {};
    for (const r of rows || []) { if (r.who in n) n[r.who]++; else if (WHO_OK(r.who)) others[r.who] = (others[r.who] || 0) + 1; }
    const chip = (w, lab) => `<button class="btn btn-ghost" data-minutes-who="${w}" style="padding:2px 8px;font-size:10px${(who || '') === w ? ';border-color:var(--amber);color:var(--amber)' : ''}">${lab}</button>`;
    const head = '<div style="display:flex;gap:6px;align-items:center;flex-wrap:wrap;margin-bottom:10px">'
      + `<button class="btn btn-ghost" data-minutes-day="${addD(day, -1)}" style="padding:2px 8px;font-size:10px" title="the day before">◀</button>`
      + `<strong style="font-family:var(--mono);font-size:12px">${esc(day)}</strong>`
      + `<button class="btn btn-ghost" data-minutes-day="${addD(day, 1)}" style="padding:2px 8px;font-size:10px" title="the day after">▶</button>`
      + chip('', `all ${rows ? rows.length : 0}`) + chip('VAL', `VAL ${n.VAL}`) + chip('VERA', `VERA ${n.VERA}`) + chip('floor', `the floor ${n.floor}`)
      + Object.keys(others).sort().map(w => chip(w, `${w} ${others[w]}`)).join('') + '</div>';
    if (!rows) return head + `<div style="color:var(--ink-faint);font-family:var(--mono);font-size:11px">No minutes for ${esc(day)} - the bot writes them with its journal, each pass on weekdays 7:30 AM-5:30 PM ET (from z296 on).</div>`;
    const list = rows.filter(r => !who || r.who === who);
    const body = list.map(r => '<div style="display:flex;flex-wrap:wrap;gap:0 8px;padding:3px 0;border-bottom:1px dotted var(--rule);font-family:var(--mono);font-size:10.5px;line-height:1.5">'
      + `<span style="color:var(--ink-faint);min-width:58px">${esc(t(r.t))}</span>`
      + `<span style="color:${WHO_COL[r.who] || 'var(--ink)'};font-weight:700;min-width:40px">${esc(r.who === 'floor' ? 'FLOOR' : r.who)}</span>`
      + `<span style="color:var(--ink-faint);min-width:64px">${esc(r.kind)}</span>`
      + `<span style="color:var(--ink-dim);flex:1 1 320px;min-width:0;word-break:break-word">${esc(r.text)}${r.ref ? ` <span style="color:var(--ink-faint)" title="the trade's id in the journal and the decision log">[${esc(r.ref)}]</span>` : ''}</span></div>`).join('');
    return head + '<div style="color:var(--ink-faint);font-family:var(--mono);font-size:10px;margin-bottom:6px">The bot\'s own log lines, sorted by who said them: VAL (the scan, what she took or passed on and why, each review), VERA (the risk book\'s limits and vetoes), the floor (the market it read), and each other trader for itself while it is switched on. A line is said again only when its words change. Times ET.</div>'
      + (body || `<div style="color:var(--ink-faint);font-family:var(--mono);font-size:11px">Nothing from ${esc(who === 'floor' ? 'the floor' : who)} that day.</div>`);
  }
  async function showMinutes(day, who) {
    day = /^\d{4}-\d\d-\d\d$/.test(String(day || '')) ? day : session().date;
    who = WHO_OK(who) ? who : '';
    let host = document.getElementById('bot-minutes-modal');
    if (!host) {
      host = document.createElement('div');
      host.id = 'bot-minutes-modal';
      host.style.cssText = 'position:fixed;inset:0;background:rgba(0,0,0,0.78);z-index:400;display:flex;align-items:center;justify-content:center;padding:16px';
      document.body.appendChild(host);
      host.addEventListener('click', e => {
        const at = sel => (e.target && e.target.closest ? e.target.closest(sel) : null);
        if (e.target === host || at('[data-minutes-close]')) { host.remove(); return; }
        const d = at('[data-minutes-day]');
        if (d) { showMinutes(d.getAttribute('data-minutes-day'), host.dataset.who || ''); return; }
        const w = at('[data-minutes-who]');
        if (w) showMinutes(host.dataset.day, w.getAttribute('data-minutes-who'));
      });
    }
    host.dataset.day = day;
    host.dataset.who = who;
    const frame = inner => '<div style="background:var(--bg-card);border:1px solid var(--amber);border-radius:10px;max-width:880px;width:100%;max-height:88vh;overflow-y:auto;padding:16px 18px">'
      + '<div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:8px"><div style="font-family:var(--serif);font-size:18px;font-style:italic">Session minutes <span style="font-family:var(--mono);font-size:10px;color:var(--ink-faint);font-style:normal">the Trading Floor · who said what</span></div>'
      + `<button data-minutes-close="1" style="background:none;border:1px solid var(--rule);color:var(--ink-dim);width:28px;height:28px;cursor:pointer;border-radius:4px">×</button></div>${inner}</div>`;
    host.innerHTML = frame(`<div style="font-family:var(--mono);font-size:11px;color:var(--ink-faint)">reading ${esc(day)}…</div>`);
    const rows = await fetchMinutes(day);
    if (host.dataset.day === day && host.dataset.who === who) host.innerHTML = frame(minutesHtml(day, rows, who));
    return rows;
  }
  function mirrorFrom(J) {
    if (typeof window.loadBotState !== 'function' || typeof window.saveBotState !== 'function') return null;
    const bot = window.loadBotState() || {};
    const ids = new Set(J.trades.map(t => t && t.id).filter(Boolean));
    const aside = new Map(j(ASIDE, []).filter(b => b && b.id).map(b => [b.id, b]));
    for (const b of (bot.bets || [])) if (b && b.id && !ids.has(b.id) && b.status !== 'void' && !String(b.id).includes('-runner-')) aside.set(b.id, b);
    for (const id of [...aside.keys()]) if (ids.has(id)) aside.delete(id);           // adopted since
    put(ASIDE, [...aside.values()]);
    bot.bets = J.trades.filter(t => t && t.id && t.status !== 'void').map(t => Object.assign({}, t, { _fromRepo: true, _runnerSynced: true }));
    bot.transactions = (J.transactions || []).map(x => Object.assign({}, x, { origin: x.origin || 'runner' }));
    if (isFinite(+J.bankroll)) bot.bankroll = +J.bankroll;
    if (J.learnedWeights && typeof J.learnedWeights === 'object') bot.learnedWeights = J.learnedWeights;
    // z192: the bot learns from every closed trade - its learning summary (what it replayed, what it trusts now)
    if (J.learning && typeof J.learning === 'object') bot.learning = J.learning;
    bot.runnerJournalAt = J.generatedAt || null;
    bot.mirroredAt = new Date().toISOString();
    window.__botMerging = (window.__botMerging || 0) + 1;                     // a merge to botsync: no actions
    try { window.saveBotState(bot); } finally { window.__botMerging--; }
    const info = { at: bot.mirroredAt, journalAt: J.generatedAt || null, trades: bot.bets.length,
                   open: bot.bets.filter(b => b.status === 'open').length, bankroll: +J.bankroll, aside: aside.size,
                   risk: (J.risk && typeof J.risk === 'object') ? J.risk : null,               // z186: the runner's risk book
                   // z202: the trends record - how trades did by the market they were opened in, and the verdict on
                   // buying sell-offs that sets the runner's trim (a few small rows)
                   trend: (Array.isArray(J.trendScores) || (J.trendEvidence && typeof J.trendEvidence === 'object'))
                     ? { scores: Array.isArray(J.trendScores) ? J.trendScores.slice(0, 12) : [], evidence: J.trendEvidence || null } : null,
                   // z290: the Business Web recorded on each trade (webAtEntry - context only) and graded on closed ones
                   web: (J.webScores && typeof J.webScores === 'object')
                     ? { closed: +J.webScores.closedWithContext || 0, conditions: Array.isArray(J.webScores.conditions) ? J.webScores.conditions.slice(0, 12) : [] } : null };
    put(SYNC, info);
    return info;
  }
  const betsVisible = () => !!document.querySelector('.tab-btn[data-tab="bets"].active') && !document.hidden;
  async function sync(why) {
    if (!ON() || S.busy) return null;
    S.busy = true; badge();
    let info = null;
    try { info = mirrorFrom(await fetchJournal()); S.err = null; } catch (e) { S.err = e.message; }
    if (info) {                                                      // z291: the floor file rides along (never fails the sync)
      const f = await fetchFloor();
      if (f) { info.floor = f; put(SYNC, info); }
    }
    S.busy = false;
    try { if (info && betsVisible() && typeof window.renderBetsTab === 'function') window.renderBetsTab(); } catch (e) {}
    badge();
    return info;
  }

  // ---- what the app does instead of trading ----
  // z122: the bot is autonomous - nothing on a device starts it
  async function noRun() { flash('The bot runs on its own: every 30 min while the NYSE is open (entries once per session after 10:00 ET)'); return { skipped: 'autonomous' }; }
  async function runNow() {
    const s = session(), token = localStorage.getItem('valuatio.github.token');
    if (!token) { flash('No GitHub token on this device — Home 🏠 → Connections'); return { skipped: 'no-token' }; }
    if (!s.open && !confirm(`${s.text}.\n\nThe runner trades only while the NYSE is open, so now it would only check in — no trades. Start it anyway?`)) return { skipped: 'closed' };
    let st = 0;
    try {
      const r = await fetch(`${API()}/actions/workflows/bot-runner.yml/dispatches`, { method: 'POST',
        headers: { Authorization: 'Bearer ' + token, Accept: 'application/vnd.github+json' }, body: JSON.stringify({ ref: 'main' }) });
      st = r.status;
    } catch (e) { st = -1; }
    if (st === 204) {
      flash(s.open ? 'Runner started — its trades show here in about 3–5 min' : 'Runner started — market closed, so it only checks in', 'success');
      setTimeout(() => sync('after-run'), 4 * 60 * 1000);
      setTimeout(() => sync('after-run-2'), 8 * 60 * 1000);
    } else flash(`Couldn't start the runner (${st > 0 ? 'HTTP ' + st : 'network'}) — Bets → Check access`);
    return { dispatched: st === 204 };
  }
  function requestCash(amount) {
    const amt = parseFloat(amount);
    if (!isFinite(amt) || amt === 0) return null;
    const a = { id: uid(amt > 0 ? 'deposit' : 'withdrawal'), ts: new Date().toISOString(), type: amt > 0 ? 'deposit' : 'withdrawal', amount: amt };
    put(OUTBOX, j(OUTBOX, []).concat([a]));
    flash(`${amt > 0 ? 'Deposit' : 'Withdrawal'} of $${Math.abs(amt).toLocaleString()} requested — the runner books it on its next pass`, 'success');
    try { if (window.BotSync && typeof window.BotSync.flush === 'function') window.BotSync.flush(true); } catch (e) {}
    badge();
    return a;
  }
  function sendAside() {
    const aside = j(ASIDE, []);
    if (!aside.length) return 0;
    if (!confirm(`Send ${aside.length} trade(s) that exist only on this device to the runner?\n\nIt adopts them into the one book as app trades — their realized P/L enters its bankroll — and every device shows them after its next pass.`)) return 0;
    const now = new Date().toISOString(), ids = new Set(aside.map(b => b.id));
    const box = j(OUTBOX, []).filter(a => !(a.type === 'adopt' && a.trade && ids.has(a.trade.id)));
    for (const b of aside) box.push({ id: uid('adopt'), ts: now, type: 'adopt', trade: Object.assign(JSON.parse(JSON.stringify(b)), { origin: b.origin || 'app' }) });
    put(OUTBOX, box);
    try { if (window.BotSync) window.BotSync.flush(true); } catch (e) {}
    flash(`Sent ${aside.length} trade(s) to the runner`, 'success');
    return aside.length;
  }
  function discardAside() {
    const aside = j(ASIDE, []);
    if (!aside.length || !confirm(`Discard ${aside.length} trade(s) that exist only on this device? They were never in the runner's book. A copy stays in this browser.`)) return 0;
    put(ASIDE_OFF, j(ASIDE_OFF, []).concat(aside).slice(-500));
    put(ASIDE, []);
    badge();
    return aside.length;
  }

  // ---- status line (above botsync's APP ↔ RUNNER line) ----
  function badge() {
    const body = document.getElementById('bets-body');
    if (!body) return;
    let el = document.getElementById('botmirror-badge');
    if (!ON()) { if (el) el.remove(); return; }
    if (!el) { el = document.createElement('div'); el.id = 'botmirror-badge'; body.insertBefore(el, body.firstChild); }
    const s = session(), info = j(SYNC, null), aside = j(ASIDE, []);
    const col = S.err ? 'var(--red)' : s.open ? 'var(--pos)' : 'var(--ink-faint)';
    const ago = t => { if (!t) return '—'; const m = Math.round((Date.now() - new Date(t).getTime()) / 60000); return m < 1 ? 'just now' : m < 90 ? `${m} min ago` : `${Math.round(m / 60)} h ago`; };
    const when = t => { const d = new Date(t || 0); if (!(isFinite(d) && t)) return '—';   // z136: Eastern, AM / PM
      return d.toLocaleString('en-US', { timeZone: 'America/New_York', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' }) + ' ET'; };
    const btn = (label, fn) => `<button class="btn btn-ghost" style="padding:3px 9px;font-size:10px" onclick="${fn}">${label}</button>`;
    const $ = v => (v < 0 ? '−$' : '$') + Math.abs(+v || 0).toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 });
    // z144: the bridge from the runner's bankroll to the Portfolio Value card, and a check that the two agree.
    // bankroll = capital + realized = cash + open positions at COST; Portfolio Value = bankroll + unrealized.
    let bridge = '';
    try {
      const bk = (typeof botBookValue === 'function') ? botBookValue() : null;
      if (bk && info) {
        const same = Math.abs((+info.bankroll || 0) - (+bk.bankroll || 0)) < 0.01;
        const pv = +(bk.cash + bk.openMarketValue).toFixed(2);
        bridge = `<span style="flex-basis:100%;color:var(--ink-dim)">bankroll ${$(info.bankroll)} = cash ${$(bk.cash)} + open positions at cost ${$(bk.openNotional)}`
          + ` · + unrealized <span style="color:${bk.openPnl >= 0 ? 'var(--pos)' : 'var(--neg)'}">${bk.openPnl >= 0 ? '+' : '−'}${$(Math.abs(bk.openPnl)).replace(/^−/, '')}</span> at live prices`
          + ` = <strong>portfolio value ${$(pv)}</strong> · <span style="color:${same ? 'var(--pos)' : 'var(--neg)'}">${same ? '✓ app = runner journal (to the cent)' : `⚠ app bankroll ${$(bk.bankroll)} ≠ journal ${$(info.bankroll)} — Refresh`}</span></span>`;
      }
    } catch (e) {}
    // z186: the risk book - how far below its high the book is, what that does to new trades, where it's concentrated
    let riskLn = '';
    try {
      const R = info && info.risk, dd = R && R.drawdown, L = (R && R.limits) || {};
      if (dd && isFinite(+dd.dd)) {
        const pc = x => (isFinite(+x) ? (Math.abs(x * 100) >= 10 ? (x * 100).toFixed(0) : (x * 100).toFixed(1)) + '%' : '—');
        const sec = Object.entries(R.bySector || {}).filter(([k]) => k && k !== 'Unknown').slice(0, 3).map(([k, v]) => `${esc(k)} ${v > 0 ? '+' : ''}${pc(v)}`).join(' · ');
        const over = R.overSectorCap || [];
        const capB = (L.netBetaCap || {})[R.dialedIn ? 'dialedIn' : 'notDialedIn'];
        const tone = R.halted ? 'var(--neg)' : dd.scale < 1 ? 'var(--amber)' : 'var(--pos)';
        riskLn = `<span style="flex-basis:100%;color:var(--ink-dim)"><span style="color:${tone};font-weight:700">RISK</span> `
          + `${dd.dd > 0 ? `${pc(dd.dd)} below the ${$(dd.hwm)} high (${esc(dd.hwmDate || '—')})` : 'at its high'} → new trades sized ×${(+dd.scale).toFixed(2)}`
          + (R.halted ? ` · <span style="color:var(--neg);font-weight:700">no new trades today</span> (down ${pc(-(R.dayChange || 0))} on the day)` : '')
          + ` · shares ${pc(R.gross)} of the book · options at risk ${pc(R.optionRisk)}${L.optionBookCap ? ` (cap ${pc(L.optionBookCap)})` : ''}`
          + ` · net beta ${R.netBeta >= 0 ? '+' : ''}${pc(R.netBeta)}${capB ? ` (cap ±${pc(capB)}${R.longBetaScale != null && R.longBetaScale < 1 ? `; long side +${pc(capB * R.longBetaScale)} - ${esc(R.longBetaWhy || 'a sell-off')}` : ''})` : ''} · shorts ${R.shortsOn ? 'on' : 'off'}`
          + (sec ? ` · net by sector ${sec}` : '')
          + (over.length ? ` · <span style="color:var(--amber)">over the ${pc(L.sectorCap)} sector cap: ${over.map(esc).join(', ')} — only trades that shrink them</span>` : '')
          + `<span style="color:var(--ink-faint)"> · each trade risks ${pc((L.riskPerTrade || [])[0])}–${pc((L.riskPerTrade || [])[1])} of the book at its stop</span></span>`;
      }
    } catch (e) {}
    // z202: TRENDS - the market each trade was opened in (the read at that day's open: calm / pressure / selloff) and
    // the runner's verdict on buying sell-offs (it decides the trim on new equity longs in a sell-off)
    let trendLn = '';
    try {
      const T = info && info.trend, ev = T && T.evidence, sc = (T && T.scores) || [];
      if (ev || sc.length) {
        const pl = v => `${v >= 0 ? '+' : '−'}${$(Math.abs(+v || 0)).replace(/^[−-]/, '')}`;
        const by = dir => sc.filter(r => r.direction === dir).map(r => `${esc(r.read)} ${r.trades}${r.winRate == null ? '' : ` · ${Math.round(r.winRate * 100)}% won`} · <span style="color:${(+r.totalPnl || 0) >= 0 ? 'var(--pos)' : 'var(--neg)'}">${pl(r.totalPnl)}</span>`).join(' / ');
        const mult = ev ? (ev.verdict === 'worse' ? '×0.80 (earned)' : ev.verdict === 'better' ? 'untrimmed (the record says it paid)' : '×0.90 (a prior)') : '';
        trendLn = `<span style="flex-basis:100%;color:var(--ink-dim)"><span style="color:var(--amber);font-weight:700">TRENDS</span> by the market each trade was opened in (the read at that day's open): `
          + `longs ${by('long') || '—'} · shorts ${by('short') || '—'}`
          + (ev ? ` · <span style="color:${ev.verdict === 'worse' ? 'var(--neg)' : ev.verdict === 'better' ? 'var(--pos)' : 'var(--ink-faint)'}">buying sell-offs: ${esc(ev.verdict)}${ev.why ? ` - ${esc(ev.why)}` : ''}</span> → new equity longs in a sell-off ${mult}` : '')
          + '</span>';
      }
    } catch (e) {}
    // z290: WEB CONTEXT - each new trade records the Business Web on its name (webAtEntry); closed trades graded by each
    // condition (with it vs without). Context only: nothing in the bot decides on it until the record earns it a weight.
    let webLn = '';
    try {
      const W = info && info.web;
      if (W) {
        const wr = v => v == null ? '—' : Math.round(v * 100) + '%';
        const rows = (W.conditions || []).map(r => `${esc(r.label || r.condition)} ${r.with && r.with.trades || 0} <span style="color:var(--ink-faint)">(won ${wr(r.with && r.with.winRate)} vs ${wr(r.without && r.without.winRate)} without${r.enough ? '' : '*'})</span>`);
        webLn = `<span style="flex-basis:100%;color:var(--ink-dim)" data-web-grades="1"><span style="color:var(--amber);font-weight:700">WEB CONTEXT</span> `
          + (W.closed ? `on ${W.closed} closed trade${W.closed === 1 ? '' : 's'}: ${rows.join(' · ') || 'no condition met yet'}${rows.some(x => x.includes('*)')) ? ' <span style="color:var(--ink-faint)">(* fewer than 20 a side - too few to say)</span>' : ''}`
                      : 'recorded on each new trade (money loops, holders and 13Ds, customers, China / Taiwan revenue, the books\' ETFs) - graded once trades carrying it close')
          + ' <span style="color:var(--ink-faint)">· context only: nothing in the bot decides on it</span></span>';
      }
    } catch (e) {}
    // z291: TRADING FLOOR - the traders with their books, and the floor overall (every book added up)
    // z360: a trader with its own book shows what it is worth; the ones switched off say why, in the file's own words
    let floorLn = '';
    try {
      const F = info && info.floor;
      if (F && Array.isArray(F.members) && F.members.length) {
        const sg = v => `${(+v || 0) >= 0 ? '+' : '−'}${$(Math.abs(+v || 0)).replace(/^[−-]/, '')}`;
        const book = sc => sc ? `${sc.trades} trades · ${sc.open} open${sc.winRate == null ? '' : ` · ${Math.round(sc.winRate * 100)}% won`} · realized <span style="color:${(+sc.realizedPnl || 0) >= 0 ? 'var(--pos)' : 'var(--neg)'}">${sg(sc.realizedPnl)}</span>` : 'no trades yet';
        const on = F.members.filter(m => m.trading), off = {};
        for (const m of F.members) if (!m.trading) { const why = m.status || 'switched off'; (off[why] = off[why] || []).push(m); }
        const own = m => !(m.money && m.money.value != null) ? '' : ` ${$(m.money.value)} <span style="color:${(+m.money.returnPct || 0) >= 0 ? 'var(--pos)' : 'var(--neg)'}">(${(+m.money.returnPct || 0) >= 0 ? '+' : '−'}${Math.abs(+m.money.returnPct || 0).toFixed(1)}%)</span>`
          + (m.money.opensNothing ? ` <span style="color:var(--neg)" title="${esc(m.money.opensNothing)}">adds nothing now</span>` : '');
        floorLn = `<span style="flex-basis:100%;color:var(--ink-dim)" data-floor="1"><span style="color:var(--amber);font-weight:700">TRADING FLOOR</span> `
          + on.map(m => (on.length > 4 && own(m) ? `<strong>${esc(m.id)}</strong>${own(m)}`                  // z382: with most of the floor trading, ◈ The Floor below has the rest
            : `<strong>${esc(m.id)}</strong> <span style="color:var(--ink-faint)">${esc(m.role)}</span>${own(m)} ${own(m) ? '· ' : ''}${book(m.score)}`)).join(' · ')
          + Object.keys(off).map(why => ` · <span style="color:var(--ink-faint)" title="${esc(off[why].map(m => `${m.id} (${m.role})`).join(', '))}">${off[why].map(m => esc(m.id) + own(m)).join(' · ')}: ${esc(why)}</span>`).join('')
          + (F.floor ? ` · <strong>THE FLOOR</strong> <span style="color:var(--ink-faint)">(every book added up)</span> ${book(F.floor)}` : '')
          + '</span>';
      }
    } catch (e) {}
    const line = S.busy ? 'syncing with the runner…' : S.err ? `sync failed: ${esc(S.err)} — showing the last synced copy`
      : info ? `runner journal ${esc(when(info.journalAt))} · ${info.trades} trades (${info.open} open) · bankroll ${$(info.bankroll)} (capital + realized, positions at cost) · synced ${ago(info.at)}${S.src === 'supabase' ? ' · live (Supabase)' : S.src === 'github' ? ' · via GitHub' : ''}`
      : 'not synced yet';
    el.innerHTML = `<div style="display:flex;flex-wrap:wrap;gap:6px 10px;align-items:center;font-family:var(--mono);font-size:10.5px;padding:7px 12px;border:1px solid var(--rule);border-left:3px solid ${col};border-radius:4px;margin:8px 0;background:var(--bg-elev)">
      <span style="color:${col};font-weight:700">ONE BOOK · RUNNER</span><span style="color:var(--ink-dim)">${esc(s.text)}</span>
      <span style="flex-basis:100%;color:var(--ink-dim)">${line}</span>${bridge}${riskLn}${trendLn}${webLn}${floorLn}${(() => { const N = window.Numeraire; return N && N.active && N.active() ? `<span style="flex-basis:100%;color:var(--amber)">UNITS ${esc(N.label())}: this strip is the runner's dollar journal - it reconciles to the cent in USD, and the bot sizes, risks and learns in dollars; everything below it is in ${esc(N.label())}, each trade on its own day</span>` : ''; })()}
      <span style="color:var(--ink-faint)">The bot is autonomous: only the GitHub runner trades, and only while the NYSE is open — new entries once per session after 10:00 ET, exits every pass. Every device shows the same journal.</span>
      <span style="margin-left:auto;display:flex;gap:6px">${btn('Minutes', 'BotMirror.showMinutes()')}${btn('Refresh', "BotMirror.sync('button')")}</span></div>`;
    strip();
  }
  // z122: nothing on the Bets tab runs, trades or sends - the bot is autonomous
  const REMOVE = ['bets-run-btn', 'bets-rebalance-btn', 'bets-retrain-btn', 'bets-import-btn', 'bets-import-file-btn', 'bets-commit-btn'];
  function strip() {
    for (const id of REMOVE) { const el = document.getElementById(id); if (el) el.remove(); }
    const cc = document.getElementById('bets-cash-card');
    if (cc && !cc._z122) {
      const ro = cc.cloneNode(true);                       // a clone carries no click listener (no edit-cash prompt)
      ro._z122 = true;
      ro.style.cursor = 'default';
      ro.title = "The bot's cash — managed by the runner";
      ro.querySelectorAll('span').forEach(sp => { if (/✎\s*edit/.test(sp.textContent)) sp.remove(); });
      cc.replaceWith(ro);
    }
  }

  // ---- take over the app's trading entry points ----
  function wrap(name, fn) {
    const orig = window[name];
    if (typeof orig !== 'function' || orig._z121) return false;
    const w = function () { return ON() ? fn.apply(this, [orig].concat([].slice.call(arguments))) : orig.apply(this, arguments); };
    w._z121 = true;
    window[name] = w;
    return true;
  }
  function install() {
    const ok = wrap('botDailyRun', () => noRun());
    wrap('botRebalanceToPositiveCash', () => { flash('The runner manages cash and positions now (one-book trading)'); return 0; });
    wrap('botPartialSell', () => 0);
    wrap('botAddCash', () => { flash("The bot's cash is managed by the runner"); return null; });
    wrap('botEditCash', async () => { flash("The bot's cash is managed by the runner"); return null; });
    wrap('_betsRetrainHandler', () => { flash('The runner learns from its own closed trades'); return null; });
    wrap('supabaseSyncAllTrades', async () => 0);
    wrap('supabaseUpsertTrade', async () => null);
    wrap('supabaseLoadTrades', async () => null);
    wrap('_botAppManages', () => false);
    wrap('_mergeBotTrainingData', (orig, data, src) => {
      if (data && Array.isArray(data.trades) && /TRAPP2-BOT/.test(String(src || ''))) {
        const info = mirrorFrom(data);
        return { added: 0, updated: info ? info.trades : 0, mirrored: true };
      }
      return orig(data, src);
    });
    wrap('renderBetsTab', (orig, ...a) => { const r = orig.apply(window, a); try { badge(); } catch (e) {} return r; });
    try { localStorage.removeItem('valuatio.bot.appAutoRun'); } catch (e) {}
    return ok;
  }
  if (!install()) document.addEventListener('DOMContentLoaded', install);
  setTimeout(() => { if (ON()) sync('load'); }, 2500);
  setInterval(() => { if (ON() && betsVisible()) sync('timer'); }, 120000);
  document.addEventListener('visibilitychange', () => { if (!document.hidden && ON() && betsVisible()) sync('resume'); });
  document.addEventListener('click', e => { if (e.target.closest && e.target.closest('.tab-btn[data-tab="bets"]')) setTimeout(() => sync('tab'), 300); }, true);
  window.BotMirror = { sync, session, mirrorFrom, holidays, earlyCloses, strip, on: ON, fetchFloor, fetchDecisions, decision, fetchMinutes, minutesHtml, showMinutes, colors: WHO_COL };
})();
