// ============================================================
//  >>> DESTINATION: TheMostLocal/TRAPP2-Frontend
//  >>> FILE PATH:   t21notice.js      (index.html loads it after app.js and mirror.js)
//
//  z270 - A NOTICE WHEN TRAPP2-1 CAN'T BE READ (build order #23, resilience 3). TRAPP2-1 - the macro book: the quad,
//  regime certainty, the Fed monitor, the live S&P tape, FX - runs on the local runner (the owner's computer) and
//  publishes to its mirror (GitHub disabled the repo 11-24). When that computer sleeps, restarts or loses its network
//  the pages kept showing the last files without a word (12-23 06:33 ET: the laptop restarted). Now one strip under
//  the header says so, from three readings:
//    the runner's own status file (data/_runner/status.json on the mirror: updatedAt, every job writes it)
//    the backend tape's per-book status (VTAPE.perRepo['TRAPP2-1'], the header pill's)
//    TRAPP2-1's FX file (rates.json updatedAt - the app takes the ECB's fixing where it is newer, z251)
//  'down'  - the status file can't be read and the tape or the FX file can't either
//  'stale' - the newest of them is older than 60 minutes in a session (pre-market to after hours on a trading day),
//            26 hours otherwise (overnight and weekends the runner has little to publish)
//  Nothing is said when nothing is known. Hide keeps it hidden for this tab until the state changes.
// ============================================================
(function () {
  'use strict';
  if (typeof window === 'undefined' || window.T21Notice) return;

  const VER = 'z270';
  const HIDE_KEY = 'valuatio.t21notice.hidden';
  const LIVE_MAX_MIN = 60, IDLE_MAX_MIN = 26 * 60;
  const st = { last: null, at: 0, busy: false };
  const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const ms = iso => { const t = Date.parse(iso || ''); return isFinite(t) ? t : null; };
  const ago = m => (m < 90 ? `${Math.round(m)} min` : m < 2880 ? `${Math.round(m / 60)} h` : `${Math.round(m / 1440)} days`);
  function et(t) {
    try { return new Date(t).toLocaleString('en-US', { timeZone: 'America/New_York', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' }) + ' ET'; }
    catch (e) { return new Date(t).toISOString(); }
  }

  // facts -> { level: 'ok' | 'stale' | 'down', ageMin, at } (pure - the test reads it)
  function assess(f, now) {
    f = f || {};
    const live = !!(f.session && f.session.trading && ['pre', 'open', 'post'].indexOf(f.session.phase) >= 0);
    const limit = live ? LIVE_MAX_MIN : IDLE_MAX_MIN;
    const tapeOk = f.tape ? f.tape.ok !== false : null;
    const stamps = [ms(f.runnerAt), tapeOk && f.tape.ageMin != null ? now - f.tape.ageMin * 60000 : null, ms(f.ratesAt)].filter(t => t != null);
    if (f.runnerRead === false && (tapeOk === false || (f.ratesRead === false && tapeOk !== true))) return { level: 'down', live };
    if (!stamps.length) return { level: 'ok', live, unknown: true };
    const at = f.runnerAt && ms(f.runnerAt) != null ? ms(f.runnerAt) : Math.max.apply(null, stamps);
    const ageMin = (now - at) / 60000;
    return { level: ageMin > limit ? 'stale' : 'ok', ageMin: Math.round(ageMin), at, live, limit };
  }

  const visitor = () => typeof isOwnerDevice === 'function' && !isOwnerDevice();    // z398: a visitor reads how old the data are, not which machine to look at
  function text(a) {
    if (visitor()) return a.level === 'down' ? 'Some macro and currency figures can\'t be read right now, so older ones may show.' : `Some macro and currency figures were last updated ${ago(a.ageMin)} ago (${et(a.at)}).`;
    const what = 'the macro tab (quad, regime certainty, Fed monitor), the live S&P tape and FX for the currencies only TRAPP2-1 carries'
      + ' may be out of date until it is back; FX takes the ECB\'s fixing wherever that is newer. The other books are current.';
    if (a.level === 'down') return `TRAPP2-1 can't be read right now - the macro book runs on the local runner and publishes to its mirror. Meanwhile ${what}`;
    return `TRAPP2-1 last published ${ago(a.ageMin)} ago (${et(a.at)}) - the local runner may be asleep, restarting or offline. Meanwhile ${what}`;
  }

  function html(a) {
    return `<div id="t21-notice" role="status" data-level="${esc(a.level)}" style="margin:6px 12px 0;padding:7px 10px;border:1px solid var(--rule);border-left:3px solid var(--amber);border-radius:4px;font-family:var(--mono);font-size:10.5px;line-height:1.5;color:var(--ink-dim);display:flex;gap:10px;align-items:flex-start">
      <span style="color:var(--amber);font-weight:700;white-space:nowrap">⚠ ${visitor() ? 'Older data' : 'TRAPP2-1'}</span>
      <span style="flex:1;min-width:0;overflow-wrap:anywhere">${esc(text(a))}</span>
      <button class="btn btn-ghost" style="font-size:9.5px;white-space:nowrap" onclick="T21Notice.hide()">Hide</button>
    </div>`;
  }

  const sig = a => (a && a.level !== 'ok' ? `${a.level}|${a.at || ''}` : '');
  function hidden(a) { try { return window.sessionStorage.getItem(HIDE_KEY) === sig(a); } catch (e) { return false; } }
  function hide() {
    try { window.sessionStorage.setItem(HIDE_KEY, sig(st.last)); } catch (e) {}
    render(null);
  }
  function render(a) {
    if (typeof document === 'undefined' || !document.querySelector) return;
    const old = document.getElementById('t21-notice');
    if (!a || a.level === 'ok' || hidden(a)) { if (old && old.remove) old.remove(); return; }
    const box = document.createElement('div');
    box.innerHTML = html(a);
    const el = box.firstElementChild || box.firstChild;
    if (old && old.replaceWith) { old.replaceWith(el); return; }
    const head = document.querySelector('header');
    if (head && head.insertAdjacentElement) head.insertAdjacentElement('afterend', el);
  }

  async function facts() {
    const f = {};
    const m = window.__t21Mirror;
    if (m && typeof m.status === 'function') {
      let s = null;
      try { s = await m.status(); } catch (e) { s = null; }
      f.runnerRead = !!s;
      if (s) f.runnerAt = s.updatedAt || (s.mirror && s.mirror.lastAt) || null;
    }
    try { if (typeof VTAPE !== 'undefined' && VTAPE && VTAPE.perRepo) f.tape = VTAPE.perRepo['TRAPP2-1'] || null; } catch (e) {}
    try {
      if (typeof loadFxRatesCache === 'function') { const c = loadFxRatesCache(); f.ratesRead = !!(c && c.updatedAt); f.ratesAt = c && c.updatedAt || null; }
    } catch (e) {}
    try {
      if (typeof marketSession === 'function') { const s = marketSession(); f.session = { trading: !!s && s.kind !== 'weekend' && s.kind !== 'holiday', phase: s && s.phase }; }
    } catch (e) {}
    return f;
  }

  async function check() {
    if (st.busy) return st.last;
    st.busy = true;
    try {
      st.last = assess(await facts(), Date.now());
      st.at = Date.now();
      render(st.last);
      return st.last;
    } finally { st.busy = false; }
  }

  function init() {
    setTimeout(check, 20000);                                   // after the app's first loads (tape, FX, macro)
    setInterval(() => { if (typeof document === 'undefined' || !document.hidden) check(); }, 5 * 60000);
  }
  window.T21Notice = { VER, assess, text, html, check, hide, facts, state: st };
  if (typeof document !== 'undefined' && document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init); else init();
})();
