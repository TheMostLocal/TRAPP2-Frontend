// ============================================================
//  >>> DESTINATION: TheMostLocal/TRAPP2-Frontend
//  >>> FILE PATH:   analystcalls.js      (index.html loads it before pages/probability.js is used)
//
//  z246 - ANALYST CALLS: the firm list and the PASTE IMPORT (TRAPP2-FIRM STATUS §1r entries 1, 2, 5 and 19; build
//  order #3 then #1). Collin 12-19: "Make this work for analyst calls and try to pull the bank name, note Bank of America
//  sometimes goes by bofa" · "a price target that can be optional" · "there were 15 different calls on that image. There
//  should be 15 new calls after I paste that in. Please review duplicates" · 12-21: "Can we make sure all of these are
//  included" (his tier list).
//    FIRMS          one record per firm: canonical name, his tier (bulge bracket / elite boutique / global bank / middle
//                   market - only for the firms on his 12-21 list), kind, home country, ticker, and the nicknames and
//                   research-arm names as aliases (BofA -> Bank of America, Evercore ISI -> Evercore, RBC Capital
//                   Markets -> RBC). The backend's public.firms is seeded from this list (TRAPP2-ANALYTICS
//                   supabase/analyst_records.sql); a firm the import meets that isn't here can still be added by hand.
//    parse(text, { postedAt })  ->  one call per firm per line - a list post gives one call per bank. Per call: the firm,
//                   the ticker ($MU), the action (raise / cut / maintain / affirm / reiterate / upgrade / downgrade /
//                   initiate), the target (optional) and the prior target, the rating and whether it changed, the
//                   date (weekday words - "cut Monday" - are dated inside the week of the post date, which the paste
//                   box asks for), the earlier moves in the same line as history ("raised Friday from $950 after
//                   cutting Monday from $1,550"), the analyst's name when the text gives one, the write-up around the
//                   calls (kept with them, for later company clues - nothing reaches company data unreviewed).
//                   The call is the latest day's strongest move (a rating change > a start of coverage > a target
//                   move > a rating kept); same-day moves are the same call ("raises to $250 from $220, reiterates
//                   Buy" is the raise; "cuts $INTC to Underweight" is a downgrade).
//                   Duplicates (sameCall): the same firm, ticker and target within a week - the BofA post on the day
//                   and the weekly list's "raised Friday" are one call; the same target reiterated months later is a
//                   new one. Duplicates inside one paste merge; the paste box also checks the calls already logged.
//    pushToBackend  the owner's device only (signed in): unknown firms + the calls -> Supabase firms / analyst_calls,
//                   insert-only (a call already there is ignored - keep-forever).
//  z297 (Claude Duet, main channel, 12-25 - TRAPP2-FIRM STATUS §1r entry 82): a LIST OF TARGETS reads one call per line -
//                   ticker · horizon · firm · target - with no '$', 'PT' or verb ("Deutsche Bank 9,000"). Collin 12-23 2153 ET:
//                   "SPY- 2027(and assume year end, unless specified)- who - what($)"; 2154 ET: SPY is "a loose term for the
//                   index" - a SPY target above 2,000 is read on the S&P 500 index (^GSPC) at the level written. A header line
//                   ("Bank / investment firm YE 2027 S&P 500 target") gives no call; its year, month and index apply to every
//                   line under it. Horizon = the year's (or the month's) last weekday. A range ("8,200-8,400") is kept as
//                   low / high with NO target until Collin picks the range rule (§1r entry 82, item 4); two desks of one bank
//                   (UBS Global Research / UBS Global Wealth Management) keep their desk name, and still fold into one call per
//                   firm as z246 built it until he picks the desk rule (item 3). A target call's lean comes from the target
//                   against the price on the call's day (set at Add, where that price is known). The two rules are switches
//                   already (opts.rangeRule = 'midpoint', opts.desksApart = true) - ON by default since Collin's 12-25
//                   1212 ET 'Both yes' (pass rangeRule: 'none' / desksApart: false for z246's old behaviour).
//  z300 (Claude Duet, main channel, 12-25 - STATUS §1r entry 82's 12-23 2157 ET addition: "please allow to add names and
//                   keep a log of them"): ADD A NAME from the app - a firm (or a bank's desk / arm) or an analyst - into
//                   the backend's own tables (firms; analysts + analyst_firm_tenure), insert-only, owner only, as z246's
//                   rules already allow (no database change); the rows' added_by / added_at ARE the log, and nobody can
//                   delete them. Firms added from the app join this list (loadBackendFirms) so the paste reader knows them.
//                   FOUND 12-25: analyst_calls held 0 rows - the one logged call (Bank of America, SPY, 12-18) came from
//                   'Log a call', which saves no firmId, and the Sync button sends only calls that have one. firmFor()
//                   now gives every call its firm (a known one, or a new firm made from the source's name).
//  z305 (Claude Duet, 12-25 - Collin's 1236 ET pick 'Analyst calls database'): the backend keeps the parser's horizon,
//                   desk, range (target_low / target_high) and the symbol as written, once TRAPP2-ANALYTICS
//                   supabase/analyst_calls_z305.sql is applied (only on Collin's yes). Until then a send that the backend
//                   refuses goes again without them, and index calls (^GSPC, refused by the z246 ticker check) wait here.
//  z307 (Claude Duet, 12-26 - TRAPP2-FIRM STATUS §1r entry 97; Collin 12-26 1024 ET: "Something I'd like to add for an analyst
//                   call this is general range. It should still be considered a call, they're saying price of gold will stay
//                   within these two prices"): a RANGE CALL - "UBS sees gold trading between $3,500 and $6,000 in 2027" -
//                   is one call (kind 'range') with a low, a high and a period, won if the price stays inside the band.
//                   Told apart from z297's point target written as a range ("8,200-8,400", scored on its midpoint) by its
//                   wording: between / range / within / band / corridor, and not "target range" or "PT between".
//                   The asset: a $cashtag, else a commodity named in the line (gold = GC=F, silver = SI=F, oil = CL=F ...).
//                   The period: "in / for / during 2027" = the whole year (from the post date if that is later); "by June
//                   2027" = from the post date; none = a year from the post date (a warning says so). A line with no firm
//                   right after a range call's line ("Its range for silver: $50 to $120") is the same firm's call, with the
//                   same period unless it names its own. Scored in app.js rangeCallOutcome (default: lost on the first daily
//                   close outside the band; opt rangeRule 'end' = only the close at the period's end counts).
//                   No database change: the backend row is target NULL + target_low / target_high + action NULL; the
//                   call's kind and period start travel with the app record (this browser, XTRAPP, analytics_kv).
//  z309 (Claude Duet, 12-26): a call's move goes to the backend only when the table takes it (raise, cut, upgrade ...);
//                   z297's list targets ('target') went as 'target', which analyst_calls_action_check refuses - every
//                   batch with one failed, and the z305 retry sent the same word (analyst_calls held 0 rows on 12-26).
// ============================================================
(function () {
  'use strict';
  if (typeof window === 'undefined' || window.AnalystCalls) return;
  const VER = 'z330';

  // tier: only for the firms on Collin's 12-21 list (his words, not checked facts); null = not on his list
  const T = { BB: 'bulge bracket', EB: 'elite boutique', GB: 'global bank', MM: 'middle market' };
  // home = the home-market listing beside the US one (STATUS §1r entry 19: label by home country)
  const F = (id, name, tier, kind, country, ticker, aliases, home) => ({ id, name, tier: tier || null, kind, country, ticker: ticker || null, aliases: aliases || [], home: home || null });
  const FIRMS = [
    // his list (12-21) - bulge bracket
    F('jpmorgan', 'J.P. Morgan', T.BB, 'bank', 'US', 'JPM', ['JPMorgan', 'JP Morgan', 'J.P.Morgan', 'JPMorgan Chase', 'JPM', 'J.P. Morgan Securities']),
    F('goldman-sachs', 'Goldman Sachs', T.BB, 'bank', 'US', 'GS', ['Goldman', 'GS', 'Goldman Sachs & Co']),
    F('morgan-stanley', 'Morgan Stanley', T.BB, 'bank', 'US', 'MS', ['MS', 'Morgan Stanley & Co']),
    F('bank-of-america', 'Bank of America', T.BB, 'bank', 'US', 'BAC', ['BofA', 'BOFA', 'BoA', 'BAML', 'BofA Securities', 'BofA Global Research', 'Bank of America Securities', 'Merrill Lynch', 'BofA Merrill Lynch', 'Bank of America Merrill Lynch']),
    F('citi', 'Citi', T.BB, 'bank', 'US', 'C', ['Citigroup', 'Citibank', 'Citi Research']),
    // elite boutique
    F('centerview', 'Centerview Partners', T.EB, 'advisory', 'US', null, ['Centerview']),
    F('evercore', 'Evercore', T.EB, 'advisory', 'US', 'EVR', ['Evercore ISI', 'Evercore Partners', 'ISI']),
    F('lazard', 'Lazard', T.EB, 'advisory', 'US', 'LAZ', ['Lazard Freres', 'Lazard Frères']),
    F('moelis', 'Moelis & Company', T.EB, 'advisory', 'US', 'MC', ['Moelis', 'Moelis & Co']),
    F('pjt', 'PJT Partners', T.EB, 'advisory', 'US', 'PJT', ['PJT']),
    F('perella-weinberg', 'Perella Weinberg Partners', T.EB, 'advisory', 'US', 'PWP', ['Perella Weinberg', 'Perella']),
    F('qatalyst', 'Qatalyst Partners', T.EB, 'advisory', 'US', null, ['Qatalyst']),
    // global commercial and investment banks
    F('wells-fargo', 'Wells Fargo', T.GB, 'bank', 'US', 'WFC', ['Wells', 'Wells Fargo Securities', 'WFS']),
    F('rbc', 'RBC', T.GB, 'bank', 'CA', 'RY', ['RBC Capital Markets', 'RBC Capital', 'Royal Bank of Canada'], 'RY.TO'),
    F('bnp-paribas', 'BNP Paribas', T.GB, 'bank', 'FR', 'BNPQY', ['BNP', 'BNP Paribas Exane', 'Exane BNP Paribas', 'Exane'], 'BNP.PA'),
    F('hsbc', 'HSBC', T.GB, 'bank', 'GB', 'HSBC', ['HSBC Global Research', 'HSBC Securities'], 'HSBA.L'),
    F('mizuho', 'Mizuho', T.GB, 'bank', 'JP', 'MFG', ['Mizuho Securities', 'Mizuho Financial'], '8411.T'),
    F('mufg', 'MUFG', T.GB, 'bank', 'JP', 'MUFG', ['Mitsubishi UFJ', 'MUFG Securities', 'Mitsubishi UFJ Financial'], '8306.T'),
    F('nomura', 'Nomura', T.GB, 'bank', 'JP', 'NMR', ['Nomura Securities', 'Nomura Instinet', 'Instinet'], '8604.T'),
    // middle market
    F('jefferies', 'Jefferies', T.MM, 'bank', 'US', 'JEF', ['Jefferies Group', 'Jefferies LLC']),
    F('houlihan-lokey', 'Houlihan Lokey', T.MM, 'advisory', 'US', 'HLI', ['Houlihan']),
    F('william-blair', 'William Blair', T.MM, 'bank', 'US', null, ['Wm Blair', 'Blair']),
    F('piper-sandler', 'Piper Sandler', T.MM, 'bank', 'US', 'PIPR', ['Piper', 'Piper Jaffray']),
    F('raymond-james', 'Raymond James', T.MM, 'bank', 'US', 'RJF', ['RayJay', 'Raymond James Financial']),
    F('baird', 'Baird', T.MM, 'bank', 'US', null, ['Robert W. Baird', 'RW Baird', 'R.W. Baird']),
    // the call tracker's firms and his $MU screenshots (not on the tier list - no tier)
    F('ubs', 'UBS', null, 'bank', 'CH', 'UBS', ['UBS Securities', 'UBS Global Research']),
    F('barclays', 'Barclays', null, 'bank', 'GB', 'BCS', ['Barclays Capital']),
    F('deutsche-bank', 'Deutsche Bank', null, 'bank', 'DE', 'DB', ['Deutsche', 'DB Research', 'DBK']),
    F('wedbush', 'Wedbush', null, 'research', 'US', null, ['Wedbush Securities']),
    F('bernstein', 'Bernstein', null, 'research', 'US', null, ['Sanford C. Bernstein', 'AllianceBernstein', 'Bernstein Research', 'Societe Generale Bernstein']),
    F('rosenblatt', 'Rosenblatt', null, 'research', 'US', null, ['Rosenblatt Securities']),
    F('susquehanna', 'Susquehanna', null, 'research', 'US', null, ['SIG', 'Susquehanna Financial', 'Susquehanna International']),
    F('lynx-equity', 'Lynx Equity', null, 'research', 'CA', null, ['Lynx Equity Strategies', 'Lynx']),
    F('cantor-fitzgerald', 'Cantor Fitzgerald', null, 'bank', 'US', null, ['Cantor']),
    F('bmo', 'BMO Capital Markets', null, 'bank', 'CA', 'BMO', ['BMO Capital', 'BMO', 'Bank of Montreal']),
    F('freedom-capital', 'Freedom Capital', null, 'research', 'US', null, ['Freedom Capital Markets', 'Freedom Broker']),
    F('td-cowen', 'TD Cowen', null, 'bank', 'US', null, ['Cowen', 'TD Securities', 'Cowen and Company']),
    F('melius', 'Melius Research', null, 'research', 'US', null, ['Melius']),
    F('needham', 'Needham', null, 'research', 'US', null, ['Needham & Company', 'Needham & Co']),
    // other frequent research houses
    F('keybanc', 'KeyBanc Capital Markets', null, 'bank', 'US', 'KEY', ['KeyBanc', 'Key Banc', 'KeyBank']),
    F('oppenheimer', 'Oppenheimer', null, 'bank', 'US', 'OPY', ['Oppenheimer & Co']),
    F('stifel', 'Stifel', null, 'bank', 'US', 'SF', ['Stifel Nicolaus', 'Stifel Financial']),
    F('truist', 'Truist Securities', null, 'bank', 'US', 'TFC', ['Truist']),
    F('loop-capital', 'Loop Capital', null, 'research', 'US', null, ['Loop Capital Markets', 'Loop']),
    F('guggenheim', 'Guggenheim', null, 'bank', 'US', null, ['Guggenheim Securities']),
    F('macquarie', 'Macquarie', null, 'bank', 'AU', null, ['Macquarie Capital', 'Macquarie Research']),
    F('morningstar', 'Morningstar', null, 'research', 'US', 'MORN', []),
    F('argus', 'Argus Research', null, 'research', 'US', null, ['Argus']),
    F('daiwa', 'Daiwa', null, 'bank', 'JP', null, ['Daiwa Securities', 'Daiwa Capital Markets']),
    F('smbc-nikko', 'SMBC Nikko', null, 'bank', 'JP', null, ['SMBC', 'Nikko']),
    F('scotiabank', 'Scotiabank', null, 'bank', 'CA', 'BNS', ['Scotia', 'Bank of Nova Scotia', 'Scotia Capital']),
    F('cibc', 'CIBC', null, 'bank', 'CA', 'CM', ['CIBC World Markets', 'CIBC Capital Markets']),
    F('canaccord', 'Canaccord Genuity', null, 'bank', 'CA', null, ['Canaccord']),
    F('btig', 'BTIG', null, 'research', 'US', null, []),
    F('benchmark', 'Benchmark', null, 'research', 'US', null, ['The Benchmark Company', 'Benchmark Co']),
    F('da-davidson', 'D.A. Davidson', null, 'research', 'US', null, ['DA Davidson', 'Davidson']),
    F('northland', 'Northland Capital Markets', null, 'research', 'US', null, ['Northland']),
    F('craig-hallum', 'Craig-Hallum', null, 'research', 'US', null, ['Craig Hallum']),
    F('roth', 'Roth Capital', null, 'research', 'US', null, ['Roth MKM', 'ROTH', 'Roth Capital Partners']),
    F('hc-wainwright', 'H.C. Wainwright', null, 'research', 'US', null, ['HC Wainwright', 'H.C. Wainwright & Co']),
    F('citizens-jmp', 'Citizens JMP', null, 'research', 'US', null, ['JMP Securities', 'JMP', 'Citizens']),
    F('telsey', 'Telsey Advisory', null, 'research', 'US', null, ['Telsey', 'Telsey Advisory Group']),
    F('redburn', 'Rothschild & Co Redburn', null, 'research', 'GB', null, ['Redburn', 'Redburn Atlantic']),
    F('berenberg', 'Berenberg', null, 'bank', 'DE', null, ['Joh. Berenberg', 'Berenberg Bank']),
    F('societe-generale', 'Societe Generale', null, 'bank', 'FR', null, ['SocGen', 'Société Générale']),
    F('credit-suisse', 'Credit Suisse', null, 'bank', 'CH', null, ['CS', 'Credit-Suisse']),
    F('new-street', 'New Street Research', null, 'research', 'GB', null, ['New Street']),
    F('moffettnathanson', 'MoffettNathanson', null, 'research', 'US', null, ['Moffett Nathanson']),
    F('seaport', 'Seaport Research Partners', null, 'research', 'US', null, ['Seaport', 'Seaport Global', 'Seaport Research']),
    F('arete', 'Arete Research', null, 'research', 'GB', null, ['Arete']),
    F('tigress', 'Tigress Financial', null, 'research', 'US', null, ['Tigress Financial Partners']),
  ];

  // ------------------------------------------------------------------------------------------ firm matching ---
  const escRe = s => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const EVERYDAY = new Set(['Wells', 'Benchmark', 'Loop', 'Lynx', 'Citizens', 'Seaport', 'Argus', 'Blair', 'Roth', 'ROTH', 'Piper',
    'Davidson', 'Nikko', 'Melius', 'Needham', 'Cantor', 'Baird', 'Scotia', 'Instinet', 'Exane', 'Freedom Broker', 'Houlihan', 'Perella',
    'Goldman', 'Deutsche', 'Cowen', 'Macquarie', 'Guggenheim', 'Oppenheimer', 'Truist', 'Stifel', 'Telsey', 'Redburn', 'Berenberg', 'Arete', 'New Street', 'Moelis', 'Lazard', 'Centerview', 'Qatalyst']);
  let _index = null;
  function firmIndex() {
    if (_index) return _index;
    const all = [];
    for (const f of FIRMS) for (const a of [f.name].concat(f.aliases)) all.push({ a, f });
    all.sort((x, y) => y.a.length - x.a.length);                    // the longest name wins (Bank of America Securities)
    _index = all.map(({ a, f }) => {
      // a short all-caps code (GS, MS, DB, SIG) or a name that is also an everyday word (Wells, Benchmark, Loop) matches
      // only as written; the rest in any case ("bofa", "BofA", "BOFA")
      const exact = (a.replace(/[^A-Za-z]/g, '').length <= 4 && a === a.toUpperCase()) || EVERYDAY.has(a);
      // not a cashtag ($MS is Morgan Stanley's stock, not its call), not inside a longer word
      return { f, re: new RegExp('(^|[^$A-Za-z0-9&])(' + escRe(a).replace(/\\ /g, '\\s+') + ')(?![A-Za-z0-9])', exact ? '' : 'i') };
    });
    return _index;
  }
  function findFirms(line) {
    const hits = [];
    for (const { f, re } of firmIndex()) {
      const m = re.exec(line);
      if (!m) continue;
      const start = m.index + m[1].length, end = start + m[2].length;
      if (hits.some(h => start < h.end && end > h.start)) continue;   // inside a longer name already found
      if (hits.some(h => h.f.id === f.id)) continue;
      hits.push({ f, start, end });
    }
    return hits.sort((a, b) => a.start - b.start);
  }
  function firmByName(name) {
    const n = String(name || '').trim().toLowerCase();
    return FIRMS.find(f => f.name.toLowerCase() === n || f.aliases.some(a => a.toLowerCase() === n)) || null;
  }

  // ------------------------------------------------------------------------------------------------ pieces ---
  const RATING = [
    ['Strong Buy', 'bullish'], ['Buy', 'bullish'], ['Outperform', 'bullish'], ['Overweight', 'bullish'], ['Positive', 'bullish'],
    ['Accumulate', 'bullish'], ['Add', 'bullish'], ['Top Pick', 'bullish'], ['Market Outperform', 'bullish'], ['Sector Outperform', 'bullish'],
    ['Neutral', 'neutral'], ['Hold', 'neutral'], ['Equal Weight', 'neutral'], ['Equal-Weight', 'neutral'], ['Market Perform', 'neutral'],
    ['Sector Perform', 'neutral'], ['Peer Perform', 'neutral'], ['In-Line', 'neutral'], ['In Line', 'neutral'], ['Sector Weight', 'neutral'],
    ['Underperform', 'bearish'], ['Underweight', 'bearish'], ['Sell', 'bearish'], ['Negative', 'bearish'], ['Reduce', 'bearish'], ['Strong Sell', 'bearish'],
  ];
  const RATING_RE = new RegExp('\\b(' + RATING.map(r => escRe(r[0]).replace(/[- ]/g, '[- ]')).sort((a, b) => b.length - a.length).join('|') + ')\\b', 'gi');
  const ratingOf = s => { const k = String(s).toLowerCase().replace(/-/g, ' '); const r = RATING.find(x => x[0].toLowerCase().replace(/-/g, ' ') === k); return r ? r[0].replace('Equal-Weight', 'Equal Weight') : null; };
  const leanOf = r => { const x = RATING.find(y => y[0].toLowerCase() === String(r || '').toLowerCase()); return x ? x[1] : null; };
  const ACTIONS = [
    ['upgrade', /\bupgrad(?:e|es|ed|ing)\b/i], ['downgrade', /\bdowngrad(?:e|es|ed|ing)\b/i],
    ['initiate', /\b(?:initiat(?:e|es|ed|ing)|start(?:s|ed)? coverage|resum(?:e|es|ed|ing))\b/i],
    ['raise', /\b(?:rais(?:e|es|ed|ing)|hik(?:e|es|ed|ing)|lift(?:s|ed|ing)?|boost(?:s|ed|ing)?|increas(?:e|es|ed|ing)|bump(?:s|ed)?)\b/i],
    ['cut', /\b(?:cut(?:s|ting)?|lower(?:s|ed|ing)?|trim(?:s|med|ming)?|reduc(?:e|es|ed|ing)|slash(?:es|ed|ing)?)\b/i],
    ['reiterate', /\breiterat(?:e|es|ed|ing)\b/i], ['affirm', /\b(?:affirm(?:s|ed|ing)?|reaffirm(?:s|ed|ing)?)\b/i],
    ['maintain', /\b(?:maintain(?:s|ed|ing)?|keep(?:s|ing)?|kept|unchanged)\b/i],
  ];
  const PRI = { upgrade: 3, downgrade: 3, initiate: 2, raise: 1, cut: 1, reiterate: 0, affirm: 0, maintain: 0 };
  const DAYS = ['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday'];
  const DAY_RE = /\b(mon(?:day)?|tue(?:s|sday)?|wed(?:nesday)?|thu(?:rs|rsday)?|fri(?:day)?|today|yesterday)\b/i;
  const MONEY_RE = /(?:US)?\$\s?(\d{1,3}(?:,\d{3})+|\d+)(?:\.(\d+))?(?:\s?([kK])\b)?/g;
  const money = (w, d, k) => { const v = +(w.replace(/,/g, '') + (d ? '.' + d : '')); return k ? v * 1000 : v; };
  const iso = d => d.toISOString().slice(0, 10);
  // A weekday word inside the post's week: the Monday of the week holding the post date (a weekend post: that same
  // week); a day after the post date is last week's.
  function weekdayDate(word, postedAt) {
    const p = new Date(String(postedAt || new Date().toISOString()).slice(0, 10) + 'T12:00:00Z');
    const w = String(word).toLowerCase();
    if (w === 'today') return iso(p);
    if (w === 'yesterday') return iso(new Date(p.getTime() - 864e5));
    const want = DAYS.findIndex(d => d.startsWith(w.slice(0, 3)));
    if (want < 0) return null;
    const dow = p.getUTCDay();
    const monday = new Date(p.getTime() - ((dow + 6) % 7) * 864e5);
    let d = new Date(monday.getTime() + ((want + 6) % 7) * 864e5);
    if (d > p) d = new Date(d.getTime() - 7 * 864e5);
    return iso(d);
  }
  function tickersIn(s) { return Array.from(new Set((String(s).match(/\$([A-Z]{1,5}(?:\.[A-Z])?)\b/g) || []).map(x => x.slice(1)))); }

  // One line with a firm -> its moves (each action with its day and 'from'), the headline target and the rating.
  function parseLine(line, postedAt) {
    const text = line;
    const moves = [];
    for (const [action, re] of ACTIONS) {
      const g = new RegExp(re.source, 'gi');
      let m;
      while ((m = g.exec(text))) {
        if (moves.some(x => m.index >= x.at && m.index < x.end)) continue;
        moves.push({ action, at: m.index, end: m.index + m[0].length });
      }
    }
    moves.sort((a, b) => a.at - b.at);
    const amounts = [];
    let mm;
    MONEY_RE.lastIndex = 0;
    while ((mm = MONEY_RE.exec(text))) {
      const before = text.slice(Math.max(0, mm.index - 7), mm.index).toLowerCase();
      amounts.push({ v: money(mm[1], mm[2], mm[3]), at: mm.index, from: /\bfrom\s*$/.test(before), to: /\bto\s*$/.test(before) });
    }
    for (let i = 0; i < moves.length; i++) {                           // each move owns the text up to the next one
      const seg = text.slice(moves[i].end, i + 1 < moves.length ? moves[i + 1].at : text.length);
      const dm = DAY_RE.exec(seg);
      moves[i].date = dm ? weekdayDate(dm[1], postedAt) : null;
      moves[i].dayWord = dm ? dm[1] : null;
      const fr = amounts.find(a => a.from && a.at >= moves[i].end && a.at < moves[i].end + seg.length);
      moves[i].from = fr ? fr.v : null;
      const to = amounts.find(a => a.to && a.at >= moves[i].end && a.at < moves[i].end + seg.length);
      moves[i].to = to ? to.v : null;
    }
    // a weekday word before the first verb ("Friday: BofA raised …") dates a move that has none
    const lead = DAY_RE.exec(text.slice(0, moves.length ? moves[0].at : text.length));
    for (const mv of moves) if (!mv.date && lead) { mv.date = weekdayDate(lead[1], postedAt); mv.dayWord = lead[1]; }
    const head = amounts.find(a => a.to) || amounts.find(a => !a.from) || null;
    const ratings = [];
    RATING_RE.lastIndex = 0;
    let rm;
    while ((rm = RATING_RE.exec(text))) {
      const before = text.slice(Math.max(0, rm.index - 6), rm.index).toLowerCase();
      ratings.push({ r: ratingOf(rm[1]), at: rm.index, from: /\bfrom\s*$/.test(before), to: /\bto\s*$/.test(before) });
    }
    const rNew = (ratings.find(r => r.to) || ratings.find(r => !r.from) || {}).r || null;
    const rOld = (ratings.find(r => r.from) || {}).r || null;
    const kept = /\b(kept|maintain|maintains|maintained|reiterat|affirm|keeps)/i.test(text);
    return { moves, ratingTo: ratings.some(r => r.to), target: head ? head.v : null, rating: rNew, ratingPrior: rOld || (rNew && kept ? rNew : null), amounts, dayWords: !!DAY_RE.exec(text) };
  }

  function callKey(c) { return [c.firmId, c.ticker, c.date || '', c.target == null ? '' : c.target].join('|'); }
  // two records of one call (STATUS §1r entry 2: same bank, ticker, target and day): the same firm, ticker and target
  // within a week - a post on the day and the weekly list that dates it "Friday" are one call, the same target
  // reiterated months later is a new one; without a target, the same firm, ticker and day
  function dupKey(c) { return [c.firmId, c.ticker, c.target == null ? 'd' + (c.date || '') : 't' + c.target].join('|'); }
  const dayNo = d => Math.round(Date.parse(String(d || '').slice(0, 10) + 'T12:00:00Z') / 86400000);
  function sameCall(a, b) {
    if (!a || !b || a.firmId !== b.firmId || a.ticker !== b.ticker) return false;
    // z307: a range call is only ever the same as a range call with the same band, within a week
    if ((a.kind === 'range') !== (b.kind === 'range')) return false;
    if (a.kind === 'range') {
      if (+a.targetLow !== +b.targetLow || +a.targetHigh !== +b.targetHigh) return false;
      const ra = dayNo(a.date), rb = dayNo(b.date);
      return !(ra === ra && rb === rb) || Math.abs(ra - rb) <= 7;
    }
    if (a.target == null || b.target == null) return a.target == null && b.target == null && String(a.date) === String(b.date);
    if (+a.target !== +b.target) return false;
    const da = dayNo(a.date), db = dayNo(b.date);
    return !(da === da && db === db) || Math.abs(da - db) <= 7;     // an unreadable day: same firm, ticker and target is enough
  }

  // ----------------------------------------------------------------------------- z297: lists of targets ---
  const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];
  // the last trading day of a month. Dec 31 is a trading day whenever it is a weekday (the NYSE doesn't close for a New
  // Year's Day on a Saturday). z326 (Opus): the two holidays that can be a month's last weekday are skipped - Memorial
  // Day (May 31 on a Monday: 2027, 2032) and Good Friday (Mar 29 2024, Mar 30 2029) - so 'May 2027' isn't a closed day.
  function goodFriday(year) {
    const a = year % 19, b = Math.floor(year / 100), c = year % 100, d = Math.floor(b / 4), e = b % 4, f = Math.floor((b + 8) / 25);
    const g = Math.floor((b - f + 1) / 3), h = (19 * a + b - d - g + 15) % 30, i = Math.floor(c / 4), k = c % 4;
    const l = (32 + 2 * e + 2 * i - h - k) % 7, m = Math.floor((a + 11 * h + 22 * l) / 451);
    const month = Math.floor((h + l - 7 * m + 114) / 31), day = ((h + l - 7 * m + 114) % 31) + 1;   // Easter Sunday
    return iso(new Date(Date.UTC(year, month - 1, day - 2, 12)));
  }
  function lastWeekday(year, month1) {
    const d = new Date(Date.UTC(year, month1, 0, 12));
    const closed = x => x.getUTCDay() === 0 || x.getUTCDay() === 6 || iso(x) === goodFriday(year)
      || (month1 === 5 && x.getUTCDay() === 1 && x.getUTCDate() >= 25);          // Memorial Day: May's last Monday
    while (closed(d)) d.setUTCDate(d.getUTCDate() - 1);
    return iso(d);
  }
  // a horizon named in a line: "YE 2027", "2027", "year end 2027", "June 2027", "mid-2027" (= June);
  // z326 (Opus): quarters and halves - "Q2 2027", "2Q27", "Q3'27", "1H27", "H2 2027", "2H 2027" (the quarter's / half's end)
  function horizonIn(s) {
    const t = String(s);
    const mm = /\b(jan|feb|mar|apr|may|jun|jul|aug|sep|sept|oct|nov|dec)[a-z]*\.?\s+(20\d\d)\b/i.exec(t);
    if (mm) return { year: +mm[2], month: MONTHS.indexOf(mm[1].slice(0, 3).toLowerCase()) + 1 };
    const yr = v => (v.length === 2 ? 2000 + +v : +v);
    const q = /\b(?:Q([1-4])\s?['\u2019]?\s?(20\d\d|\d\d)|([1-4])Q\s?['\u2019]?\s?(20\d\d|\d\d))\b/i.exec(t);
    if (q) return { year: yr(q[2] || q[4]), month: 3 * +(q[1] || q[3]) };
    const hf = /\b(?:H([12])\s?['\u2019]?\s?(20\d\d|\d\d)|([12])H\s?['\u2019]?\s?(20\d\d|\d\d))\b/i.exec(t);
    if (hf) return { year: yr(hf[2] || hf[4]), month: 6 * +(hf[1] || hf[3]) };
    const mid = /\bmid[- ]?(20\d\d)\b/i.exec(t);
    if (mid) return { year: +mid[1], month: 6 };
    // z326 (Opus): a span of years ("2026-2027 view", "2026/27") points at its later year - it read as the first one
    const span = /\b(20\d\d)\s?(?:-|\u2013|\/|to)\s?(20\d\d|\d\d)\b/i.exec(t);
    if (span) {
      const a = +span[1], b = span[2].length === 2 ? Math.floor(a / 100) * 100 + +span[2] : +span[2];
      if (b > a && b - a <= 5) return { year: b, month: 12 };
    }
    const y = /\b(20\d\d)\b/.exec(t);
    return y ? { year: +y[1], month: 12 } : null;
  }
  // an index named in a header ("S&P 500")
  function indexIn(s) {
    if (/S\s?&\s?P\s?500|\bSPX\b|\bSPY\b/i.test(s)) return 'SPY';
    return null;
  }
  // SPY as a loose word for the index (Collin 12-23 2154 ET): a SPY 'target' above 2,000 is an S&P 500 level - SPY itself
  // trades near a tenth of the index, so a real SPY call (~$735) stays a SPY call
  function indexTicker(ticker, target) {
    if (ticker === 'SPY' && target != null && target > 2000) return '^GSPC';
    return ticker;
  }
  const NUM = '(\\d{1,3}(?:,\\d{3})+|\\d{3,6})(?:\\.(\\d+))?';
  const RANGE_RE = new RegExp('(\\$)?' + NUM + '\\s*(?:-|to)\\s*(\\$)?' + NUM, 'g');
  const BARE_RE = new RegExp('(?:^|[^\\d.,])\\$?' + NUM + '(?![\\d%])', 'g');
  // the target written after the firm on a list line: one number, or a range kept as low / high
  function listTarget(rest) {
    const t = String(rest);
    // z326 (Opus): "2026-2027" is two years, not a range of targets - skipped, as the bare years below are
    const yearOnly = (dollar, whole, frac) => !dollar && !frac && !whole.includes(',') && +whole >= 1990 && +whole <= 2100;
    RANGE_RE.lastIndex = 0;
    for (let r; (r = RANGE_RE.exec(t));) {
      if (yearOnly(r[1], r[2], r[3]) && yearOnly(r[4], r[5], r[6])) continue;
      const lo = money(r[2], r[3]), hi = money(r[5], r[6]);
      if (lo > 0 && hi > lo) return { target: null, low: lo, high: hi };
    }
    const vals = [];
    let m;
    BARE_RE.lastIndex = 0;
    while ((m = BARE_RE.exec(t))) {
      const v = money(m[1], m[2]);
      if (!m[1].includes(',') && v >= 1990 && v <= 2100) continue;    // a year, not a target
      vals.push(v);
    }
    return vals.length === 1 ? { target: vals[0], low: null, high: null } : null;
  }

  // ------------------------------------------------------------------------- z330: who said it, and level calls ---
  // Collin 12-29 0841 ET: 'paste an analyst call and the name of the analyst and the bank is tracked'. Who at the firm
  // said it: "Morgan Stanley's Mike Wilson", "UBS strategist Jonathan Golub", "chief US equity strategist David Kostin",
  // "analyst Jane Doe", "Jane Doe, chief strategist at Barclays". A name the paste doesn't give stays blank (the preview
  // asks for it).
  const NAME_RE = "([A-Z][a-z]+(?:[-'][A-Z]?[a-z]+)?(?:\\s+[A-Z]\\.)?(?:\\s+(?:de|van|von|der|di|da|du|le|la|del)\\b)?(?:\\s+[A-Z][a-zA-Z'-]+){1,2})";
  const ROLE_RE = "(?:(?:chief|senior|lead|head\\s+of|global|US|U\\.S\\.|equity|investment|market|portfolio|macro|technical|research|quantitative|derivatives|commodities?|fixed[- ]income|credit|rates|FX|currency)\\s+){0,4}(?:analyst|strategist|economist|CIO|officer|manager|strategy)";
  const NOT_NAME = /^(?:S&P|Street|Wall|Year|End|Price|Target|Fed|Buy|Sell|Hold|Overweight|Underweight|Neutral|Outperform|Underperform|Equal|January|February|March|April|May|June|July|August|September|October|November|December|Monday|Tuesday|Wednesday|Thursday|Friday|The|This|That|Its|Their|Global|Research|Investment|Wealth|Management|Securities|Capital|Bank|Group|Nasdaq|Dow|Gold|Silver|Oil|Bitcoin)\b/;
  const TRAIL = /\s+(?:Raises?|Raised|Cuts?|Lifts?|Lifted|Boosts?|Boosted|Hikes?|Hiked|Lowers?|Lowered|Upgrades?|Upgraded|Downgrades?|Downgraded|Sets?|Sees?|Says?|Expects?|Targets?|Predicts?|Warns?|Calls?|Now|On|At|For|To|In|Of)$/;
  function analystNameIn(s) {
    const t = String(s || '').replace(/[\u2018\u2019]/g, "'");
    const pats = [
      new RegExp('\\b' + ROLE_RE + '\\s+' + NAME_RE),
      new RegExp("'s\\s+(?:[a-z]+\\s+){0,4}" + NAME_RE),
      new RegExp(NAME_RE + ',\\s+(?:the\\s+|a\\s+|its\\s+)?(?:[A-Za-z.]+\\s+){0,4}?' + ROLE_RE + '\\b'),
    ];
    for (const re of pats) {
      const m = re.exec(t);
      if (!m) continue;
      let n = m[1].replace(/\s+/g, ' ').trim();
      while (TRAIL.test(n)) n = n.replace(TRAIL, '');
      if (n.split(' ').length >= 2 && !NOT_NAME.test(n) && !/\d/.test(n) && !findFirms(n).length) return n;
    }
    return null;
  }
  // A level the price stays under (a CEILING) or over (a FLOOR) - broken = lost at once (z330, his rules):
  //   'stays below 800' / 'won't rise above 800'   ceiling   ·   'stays above 650' / 'won't sink to 650'   floor
  //   'won't reach / hit 650'                      'avoid' - a ceiling or a floor by the price on the day of the call
  // touch: 'won't sink TO 650' loses on 650 itself; 'stays above 650' loses below it.
  const LVL = "\\$?\\s?(\\d{1,3}(?:,\\d{3})+|\\d+)(?:\\.(\\d+))?(?![\\d%])";
  const NEG = "(?:won't|wont|will\\s+not|not\\s+going\\s+to|doesn't|does\\s+not|unlikely\\s+to|can't|cannot|shouldn't|should\\s+not)";
  const LEVEL_RES = [
    ['ceiling', false, new RegExp("\\b(?:stays?|staying|remains?|remaining|holds?|keeps?|kept|trades?|trading)\\s+(?:below|under|beneath)\\s+" + LVL, 'i')],
    ['ceiling', false, new RegExp('\\b' + NEG + "\\s+(?:rise|climb|get|trade|break|move|rally|go|run|push)\\s+(?:above|over|past|beyond|through)\\s+" + LVL, 'i')],
    ['ceiling', false, new RegExp('\\b' + NEG + "\\s+(?:exceed|top|surpass|break)\\s+" + LVL, 'i')],
    ['floor', false, new RegExp("\\b(?:stays?|staying|remains?|remaining|holds?|keeps?|kept|trades?|trading)\\s+(?:above|over)\\s+" + LVL, 'i')],
    ['floor', true, new RegExp('\\b' + NEG + "\\s+(?:sink|fall|drop|dip|slide|decline|crash|tumble|go\\s+down|trade\\s+down)\\s+(?:to|toward|towards|as\\s+low\\s+as)\\s+" + LVL, 'i')],
    ['floor', false, new RegExp('\\b' + NEG + "\\s+(?:sink|fall|drop|dip|slide|decline|break|go|trade|move)\\s+(?:below|under|beneath|through)\\s+" + LVL, 'i')],
    ['avoid', true, new RegExp('\\b' + NEG + "\\s+(?:reach|hit|see|touch|get\\s+to|go\\s+to)\\s+" + LVL, 'i')],
  ];
  function levelCallIn(s) {
    const t = String(s || '').replace(/[\u2018\u2019]/g, "'");
    let best = null;
    for (const [kind, touch, re] of LEVEL_RES) {
      const m = re.exec(t);
      if (m && (!best || m.index < best.at)) best = { kind, touch, level: money(m[1], m[2]), at: m.index, words: m[0].trim() };
    }
    return best && best.level > 0 ? best : null;
  }
  // "by year end" / "EOY" / "by the end of the year" with no year written: the end of the year the post was made in
  function horizonOr(s, postedAt) {
    const h = horizonIn(s);
    if (h) return h;
    if (/\b(?:EOY|YE|year[- ]end|end\s+of\s+(?:the\s+)?year|by\s+the\s+end\s+of\s+the\s+year|this\s+year)\b/i.test(String(s))) {
      const y = +(String(postedAt || '').slice(0, 4)) || new Date().getUTCFullYear();
      return { year: y, month: 12 };
    }
    return null;
  }

  // ------------------------------------------------------------------------------------- z307: range calls ---
  // what a price is called in a line when the line has no $cashtag (front-month futures, as the app's numeraire uses)
  const ASSETS = [
    [/\bgold\b/i, 'GC=F'], [/\bsilver\b/i, 'SI=F'], [/\bplatinum\b/i, 'PL=F'], [/\bpalladium\b/i, 'PA=F'], [/\bcopper\b/i, 'HG=F'],
    [/\bbrent\b/i, 'BZ=F'], [/\b(?:wti|crude|oil)\b/i, 'CL=F'], [/\bnat(?:ural)?\.?\s*gas\b/i, 'NG=F'],
    [/\bbitcoin\b/i, 'BTC-USD'], [/\bether(?:eum)?\b/i, 'ETH-USD'],
  ];
  function assetIn(s) {
    let best = null;
    for (const [re, sym] of ASSETS) { const m = re.exec(s); if (m && (!best || m.index < best.at)) best = { sym, word: m[0].toLowerCase(), at: m.index }; }
    return best;
  }
  const AMT = '((?:US)?\\$)?\\s?(\\d{1,3}(?:,\\d{3})+|\\d+)(?:\\.(\\d+))?(?:\\s?([kK])\\b)?';
  const BAND_RE = new RegExp(AMT + '\\s*(?:and|to|-)\\s*' + AMT, 'i');
  const RANGE_WORD_RE = /\b(?:between|range[sd]?|ranging|within|band|corridor)\b/i;
  // a point target written as a range stays z297's (midpoint): "target range of $200-$220", "PT between $200 and $220"
  const TARGET_RANGE_RE = /\b(?:price\s+targets?|targets?|PTs?)\b[^.;]{0,20}\b(?:range[sd]?|between|ranging)\b|\b(?:range|between)\b[^.;]{0,12}\b(?:price\s+targets?|targets?|PTs?)\b/i;
  // the band of a range call in a line, or null
  function rangeCallIn(s) {
    const t = String(s);
    if (!RANGE_WORD_RE.test(t) || TARGET_RANGE_RE.test(t)) return null;
    const m = BAND_RE.exec(t);
    if (!m) return null;
    const lo = money(m[2], m[3], m[4]), hi = money(m[6], m[7], m[8]);
    const yearLike = (w, v) => !w.includes(',') && v >= 1990 && v <= 2100;
    if (!m[1] && !m[5] && (yearLike(m[2], lo) || yearLike(m[6], hi))) return null;   // "between 2026 and 2027" is two years
    if (!(lo > 0) || !(hi > lo)) return null;
    return { low: lo, high: hi };
  }
  // the period of a range call: "in 2027" is the whole year; "by June 2027" runs from the post date
  function rangePeriod(s, postedAt, ctxHorizon) {
    const t = String(s);
    const h = horizonIn(t) || ctxHorizon;
    if (!h) return null;
    const whole = new RegExp('\\b(?:in|for|during|throughout|over|across)\\s+(?:calendar\\s+|the\\s+year\\s+)?' + h.year + '\\b', 'i').test(t) && h.month === 12
      && !/\b(?:jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\.?\s+20\d\d\b/i.test(t);
    const yearStart = h.year + '-01-01';
    return { start: whole && yearStart > postedAt ? yearStart : postedAt, end: lastWeekday(h.year, h.month), from: whole ? 'the whole of ' + h.year : 'the post date to ' + lastWeekday(h.year, h.month) };
  }
  // a line that carries on the line before it ("Its range for silver: …")
  const CARRY_RE = /^(?:its|it|their|they|the\s+(?:bank|firm|team|strategists?|analysts?)|and|also|plus|for)\b/i;
  function rangeCall(firm, part, line, ticker, postedAt, ctx, prev) {
    const band = rangeCallIn(part);
    const pt = tickersIn(part);
    const as = assetIn(part);
    const tk0 = (pt.length === 1 ? pt[0] : null) || (as ? as.sym : null) || indexIn(part) || ticker || ctx.index || null;
    const tk = indexTicker(tk0, band.low);
    let per = rangePeriod(part, postedAt, null);
    const warn = [];
    if (!per && prev && prev.kind === 'range' && prev.firmId === firm.id) per = { start: prev.periodStart, end: prev.horizon, from: prev.periodFrom };
    if (!per && ctx.horizon) per = rangePeriod(String(ctx.horizon.year), postedAt, ctx.horizon);
    if (!per) {
      const end = iso(new Date(Date.parse(postedAt + 'T12:00:00Z') + 365 * 864e5));
      per = { start: postedAt, end, from: 'a year from the post date (no period in the text)' };
      warn.push(`${firm.name} ${tk || ''}: no period in the text - a year from the post date (to ${end})`);
    }
    return { c: {
      kind: 'range', firmId: firm.id, firm: firm.name, tier: firm.tier, desk: null, ticker: tk, tickerAsWritten: tk0 !== tk ? tk0 : null,
      assetWord: as && !(pt.length === 1) ? as.word : null, action: null, also: [],
      target: null, targetLow: band.low, targetHigh: band.high, targetPrior: null, rating: null, ratingPrior: null,
      periodStart: per.start, horizon: per.end, periodFrom: per.from, rangeRule: 'close',
      date: postedAt, dateFrom: 'the post date', direction: 'neutral', history: [], analyst: null, line,
    }, warn };
  }

  // -------------------------------------------------------------------------------------------------- parse ---
  function parse(text, opts) {
    // z297: both rules on (Collin 12-25 1212 ET 'Both yes'): a range scores on its midpoint, a bank's desks stay two calls
    opts = Object.assign({ rangeRule: 'midpoint', desksApart: true }, opts || {});
    const postedAt = String(opts.postedAt || new Date().toISOString()).slice(0, 10);
    const lines = String(text || '').replace(/[\u2018\u2019]/g, "'").replace(/[\u201c\u201d]/g, '"').replace(/[\u2013\u2014]/g, '-')
      .replace(/\u00a0/g, ' ').split(/\r?\n|\s·\s|\s\|\s(?=[A-Z])/).map(s => s.trim()).filter(Boolean);
    const allTickers = tickersIn(text);
    const defaultTicker = opts.ticker || (allTickers.length === 1 ? allTickers[0] : null);
    const calls = [], other = [], warnings = [];
    let dayWords = false;
    const ctx = { horizon: null, index: null };                        // z297: a header line's year / month / index
    let prevLine = null;                                               // z307: the call the line before made (or null)
    for (const line of lines) {
      const hits = findFirms(line);
      const lt = tickersIn(line);
      const ticker = (lt.length === 1 ? lt[0] : null) || defaultTicker;
      const lineCall = prevLine;
      prevLine = null;
      // z307: a range call with no firm, right after a range call's line, is the same firm's ("Its range for silver: $50 to $120")
      if (!hits.length && lineCall && lineCall.kind === 'range' && rangeCallIn(line) && (CARRY_RE.test(line) || assetIn(line) || tickersIn(line).length === 1)) {
        const firm = FIRMS.find(f => f.id === lineCall.firmId);
        if (firm) {
          const r = rangeCall(firm, line, line, (lt.length === 1 ? lt[0] : null) || null, postedAt, ctx, lineCall);
          r.c.firmFrom = 'the line before';
          if (!r.c.ticker) warnings.push(`no asset for ${firm.name}'s range - add $TICKER or name it (gold, silver, oil)`);
          warnings.push(...r.warn);
          calls.push(r.c);
          prevLine = r.c;
          continue;
        }
      }
      if (!hits.length) {
        const h = horizonIn(line), ix = indexIn(line);
        if (h) ctx.horizon = h;
        if (ix) ctx.index = ix;
        other.push(line);
        continue;
      }
      // one firm per line in a list post; a line naming two firms is split at the second firm
      let used = false;
      for (let h = 0; h < hits.length; h++) {
        const part = line.slice(hits[h].start, h + 1 < hits.length ? hits[h + 1].start : line.length);
        const pt = tickersIn(part);                                     // "Goldman upgrades $AMD; Barclays cuts $INTC": each its own
        // z307: "UBS sees gold trading between $3,500 and $6,000 in 2027" - a range call, not a target
        if (rangeCallIn(part)) {
          used = true;
          const r = rangeCall(hits[h].f, part, line, ticker, postedAt, ctx, lineCall);
          if (!r.c.ticker) warnings.push(`no asset for ${r.c.firm}'s range - add $TICKER or name it (gold, silver, oil)`);
          warnings.push(...r.warn);
          calls.push(r.c);
          prevLine = r.c;
          continue;
        }
        // z330: "UBS: SPY stays below 800 through 2027" - a ceiling / floor call, broken = lost at once
        const lv = levelCallIn(part);
        if (lv) {
          used = true;
          const hz = horizonOr(part, postedAt) || ctx.horizon;
          const tk0 = (pt.length === 1 ? pt[0] : null) || ticker || ctx.index || null;
          const tk = indexTicker(tk0, lv.level);
          const c = {
            kind: lv.kind, level: lv.level, touch: lv.touch, levelWords: lv.words,
            firmId: hits[h].f.id, firm: hits[h].f.name, tier: hits[h].f.tier, desk: null, ticker: tk, tickerAsWritten: tk0 !== tk ? tk0 : null,
            action: null, also: [], target: null, targetPrior: null, rating: null, ratingPrior: null,
            date: postedAt, dateFrom: 'the post date', horizon: hz ? lastWeekday(hz.year, hz.month) : null,
            direction: lv.kind === 'ceiling' ? 'bearish' : lv.kind === 'floor' ? 'bullish' : 'neutral', history: [], analyst: analystNameIn(line), line,
          };
          if (!c.ticker) warnings.push(`no ticker for ${c.firm}'s level call - add $TICKER to the paste`);
          calls.push(c);
          prevLine = c;
          continue;
        }
        const p = parseLine(part, postedAt);
        if (!p.moves.length && p.target == null && !p.rating) {
          // z297: a list line - "Deutsche Bank 9,000", "Wells Fargo Investment Institute 8,200-8,400"
          const lt2 = listTarget(part.slice(hits[h].end - hits[h].start));
          if (!lt2) continue;                                            // a firm mentioned in passing ("BofA points to …")
          used = true;
          // z326 (Opus): the number is looked for after the firm's name - '3Fourteen Research 7,000' and '22V Research 7,300'
          // start with a digit, and the whole line (number included) became the desk
          const off = hits[h].end - hits[h].start, after = part.slice(off).search(/\s*\$?\d/);
          const cut = after >= 0 ? off + after : -1;
          const desk = (cut > 0 ? part.slice(0, cut) : part).trim();
          const matched = part.slice(0, hits[h].end - hits[h].start).trim();   // the firm's name or alias as written
          const hz = horizonOr(part, postedAt) || ctx.horizon;
          const tk0 = (pt.length === 1 ? pt[0] : null) || ticker || ctx.index || null;
          const tk = indexTicker(tk0, lt2.target != null ? lt2.target : lt2.low);
          const c = {
            firmId: hits[h].f.id, firm: hits[h].f.name, tier: hits[h].f.tier, desk: desk.length > matched.length ? desk : null,
            ticker: tk, tickerAsWritten: tk0 !== tk ? tk0 : null, action: 'target', also: [],
            target: lt2.target, targetLow: lt2.low, targetHigh: lt2.high, targetPrior: null, rating: null, ratingPrior: null,
            horizon: hz ? lastWeekday(hz.year, hz.month) : null, date: postedAt, dateFrom: 'the post date',
            direction: 'neutral', leanFromTarget: true, history: [], analyst: analystNameIn(line), line,
          };
          if (!c.ticker) warnings.push(`no ticker for ${c.firm} - set the ticker box`);
          if (c.target == null && opts.rangeRule === 'midpoint') { c.target = Math.round((c.targetLow + c.targetHigh) / 2 * 100) / 100; c.targetFrom = 'range midpoint'; }
          if (c.target == null) warnings.push(`${c.desk || c.firm}: a range (${lt2.low}-${lt2.high}) kept as low / high, no target until the range rule is set`);
          calls.push(c);
          prevLine = c;
          continue;
        }
        used = true;
        if (p.dayWords) dayWords = true;
        // the call is the latest day's strongest move (a rating change > a start of coverage > a target move > a rating
        // kept); moves on that day (or with no day) are the same call ("raises to $250 from $220, reiterates Buy" is the
        // raise; "downgrades to Underweight, target cut to $300" is the downgrade); earlier days' moves are its history
        const dated = p.moves.filter(m => m.date).sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : a.at - b.at));
        const anchor = dated.length ? dated[dated.length - 1] : null;
        const group = (anchor ? dated.filter(m => m.date === anchor.date) : []).concat(p.moves.filter(m => !m.date));
        const last = group.reduce((best, m) => (!best || PRI[m.action] > PRI[best.action] ? m : best), null);
        const priorMove = group.find(m => m.from != null) || null;
        const earlier = anchor ? dated.filter(m => m.date !== anchor.date) : [];
        const history = [];
        for (let i = 0; i < earlier.length; i++) {
          const mv = earlier[i], nxt = i + 1 < earlier.length ? earlier[i + 1] : priorMove;
          history.push({ action: mv.action, date: mv.date, from: mv.from, to: (nxt && nxt.from != null) ? nxt.from : (mv.to != null ? mv.to : p.target) });
        }
        const also = Array.from(new Set(group.filter(m => m !== last && PRI[m.action] > 0 && m.action !== (last && last.action)).map(m => m.action)));
        let action = last ? last.action : (p.rating ? 'maintain' : null);
        // "cuts $INTC to Underweight" / "raised to Buy": a rating moved, so it is a downgrade / an upgrade
        if (p.ratingTo && (action === 'cut' || action === 'raise')) action = action === 'cut' ? 'downgrade' : 'upgrade';
        const lean = leanOf(p.rating) || (action === 'raise' || action === 'upgrade' || action === 'initiate' ? 'bullish'
          : action === 'cut' || action === 'downgrade' ? 'bearish' : null);
        const c = {
          firmId: hits[h].f.id, firm: hits[h].f.name, tier: hits[h].f.tier, ticker: (pt.length === 1 ? pt[0] : null) || ticker || null, action,
          also, target: p.target, targetPrior: priorMove ? priorMove.from : (/^(maintain|affirm|reiterate)$/.test(action || '') ? p.target : null),
          rating: p.rating, ratingPrior: p.ratingPrior,
          date: (anchor && anchor.date) || (last && last.date) || postedAt,
          dateFrom: (anchor || last) && (anchor || last).dayWord ? `"${(anchor || last).dayWord}" in the week of ${postedAt}` : 'the post date',
          direction: lean || 'neutral', history, analyst: analystNameIn(line), line,   // z330: analystNameIn
        };
        if (!c.ticker) warnings.push(`no ticker for ${c.firm} - add $TICKER to the paste`);
        calls.push(c);
        prevLine = c;
      }
      if (!used) other.push(line);
    }
    // duplicates inside one paste (sameCall) -> one call: the fuller one, the lines merged
    const merged = [];
    for (const c of calls) {
      const prev = merged.find(m => sameCall(m, c) && (!opts.desksApart || (m.desk || '') === (c.desk || '')));
      if (!prev) { merged.push(c); continue; }
      const richer = (x => (x.targetPrior != null) + (x.rating != null) + x.history.length);
      const dated = x => (x.dateFrom !== 'the post date');
      if (richer(c) + dated(c) > richer(prev) + dated(prev)) { const keep = prev.line; Object.assign(prev, c, { line: keep + '\n' + c.line }); } else { prev.line += '\n' + c.line; }
      prev.mergedDuplicate = (prev.mergedDuplicate || 0) + 1;
    }
    // the same firm and ticker twice with different moves in one paste: the latest stays a call, the earlier joins its history
    const byFirm = new Map();
    for (const c of merged) {
      const k = c.firmId + '|' + c.ticker + '|' + (c.kind || 'target') + (opts.desksApart ? '|' + (c.desk || '') : ''), prev = byFirm.get(k);
      if (!prev) { byFirm.set(k, c); continue; }
      const [older, newer] = (prev.date <= c.date) ? [prev, c] : [c, prev];
      newer.history = newer.history.concat([{ action: older.action, date: older.date, from: older.targetPrior, to: older.target }], older.history)
        .sort((a, b) => String(a.date).localeCompare(String(b.date)));
      newer.line = older.line + '\n' + newer.line;
      older.dropped = true;
      byFirm.set(k, newer);
    }
    const out = merged.filter(c => !c.dropped);
    const writeup = other.filter(s => s.length > 20 && !/^(price target changes|highest to lowest)/i.test(s)).join(' ').slice(0, 2000);
    for (const c of out) c.writeup = writeup || null;
    return { calls: out, postedAt, ticker: defaultTicker, dayWords, warnings, writeup: writeup || null, version: VER };
  }

  // the app's call record (loadCalls / saveCalls - kept in this browser, XTRAPP and Supabase, z241)
  const usd = v => '$' + Number(v).toLocaleString('en-US', { maximumFractionDigits: 2 });
  function toAppCall(c, src) {
    if (c.kind === 'range') {                                          // z307: a range call - one band, one period
      return {
        id: `${c.ticker}-${c.date}-${c.firmId}-range-${c.targetLow}-${c.targetHigh}`, kind: 'range', source: c.firm, firmId: c.firmId,
        ticker: c.ticker, direction: 'neutral', date: c.date,
        note: ['range call', `stays ${usd(c.targetLow)}-${usd(c.targetHigh)}`, `${c.periodStart} to ${c.horizon}`, c.assetWord, c.desk].filter(Boolean).join(' · '),
        action: null, target: null, targetPrior: null, rating: null, ratingPrior: null, also: [], history: [], analyst: c.analyst || null,
        writeup: c.writeup || null, raw: c.line, sourceAuthor: (src && src.author) || null, desk: c.desk || null,
        horizon: c.horizon, periodStart: c.periodStart, periodFrom: c.periodFrom || null, rangeRule: c.rangeRule || 'close',
        targetLow: c.targetLow, targetHigh: c.targetHigh, tickerAsWritten: c.tickerAsWritten || null, assetWord: c.assetWord || null,
        leanFromTarget: false, postedAt: (src && src.postedAt) || null, imported: VER, createdAt: new Date().toISOString(),
      };
    }
    if (c.kind === 'ceiling' || c.kind === 'floor' || c.kind === 'avoid') {      // z330: a level call
      const words = c.kind === 'ceiling' ? 'stays under' : c.kind === 'floor' ? (c.touch ? "doesn't sink to" : 'stays over') : 'never reaches';
      return {
        id: `${c.ticker}-${c.date}-${c.firmId}-${c.kind}-${c.level}`, kind: c.kind, level: c.level, touch: !!c.touch, source: c.firm, firmId: c.firmId,
        ticker: c.ticker, direction: c.direction, date: c.date,
        note: [`${words} ${usd(c.level)}`, c.horizon ? 'by ' + c.horizon : 'no date', c.desk].filter(Boolean).join(' · '),
        action: null, target: null, targetPrior: null, rating: null, ratingPrior: null, also: [], history: [], analyst: c.analyst || null,
        writeup: c.writeup || null, raw: c.line, sourceAuthor: (src && src.author) || null, desk: c.desk || null, horizon: c.horizon || null,
        targetLow: c.kind === 'floor' ? c.level : null, targetHigh: c.kind === 'ceiling' ? c.level : null, tickerAsWritten: c.tickerAsWritten || null,
        leanFromTarget: false, postedAt: (src && src.postedAt) || null, imported: VER, createdAt: new Date().toISOString(),
      };
    }
    const id = `${c.ticker}-${c.date}-${c.firmId}-${c.target == null ? 'nt' : c.target}`;
    const bits = [c.action + ((c.also || []).length ? ' + ' + c.also.join(' + ') : ''), c.target != null ? `PT $${c.target}` + (c.targetPrior != null && c.targetPrior !== c.target ? ` (from $${c.targetPrior})` : '') : null, c.rating].filter(Boolean);
    if (c.target == null && c.targetLow != null) bits.push(`PT $${c.targetLow}-$${c.targetHigh}`);
    if (c.horizon) bits.push('by ' + c.horizon);
    if (c.desk) bits.push(c.desk);
    if (c.ratingPrior && c.rating && c.ratingPrior !== c.rating) bits[bits.length - 1] = `${c.rating} (from ${c.ratingPrior})`;
    return {
      id, source: c.firm, firmId: c.firmId, ticker: c.ticker, direction: c.direction, date: c.date,
      note: bits.join(' · '), action: c.action, target: c.target, targetPrior: c.targetPrior, rating: c.rating, ratingPrior: c.ratingPrior,
      also: c.also || [], history: c.history, analyst: c.analyst, writeup: c.writeup, raw: c.line, sourceAuthor: (src && src.author) || null,
      desk: c.desk || null, horizon: c.horizon || null, targetLow: c.targetLow == null ? null : c.targetLow, targetHigh: c.targetHigh == null ? null : c.targetHigh,
      tickerAsWritten: c.tickerAsWritten || null, leanFromTarget: !!c.leanFromTarget,
      postedAt: (src && src.postedAt) || null, imported: VER, createdAt: new Date().toISOString(),
    };
  }

  // --------------------------------------------------------------------------------- z300: names and firms ---
  const slugId = name => String(name || '').normalize('NFKD').replace(/[\u0300-\u036f]/g, '').toLowerCase()
    .replace(/&/g, ' and ').replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 60);
  // the firm a call's source names: a known firm (name or alias), else a new one made from the name
  function firmFor(source) {
    const f = firmByName(source);
    if (f) return f;
    const name = String(source || '').trim();
    return name ? { id: slugId(name), name, tier: null, kind: null, country: null, ticker: null, aliases: [], home: null, isNew: true } : null;
  }
  // firms the backend holds that this list doesn't (added from the app): they join FIRMS, so the reader knows them
  function addFirms(rows) {
    let n = 0;
    for (const r of rows || []) {
      if (!r || !r.id || !r.name || FIRMS.some(f => f.id === r.id)) continue;
      FIRMS.push(F(r.id, r.name, r.tier, r.kind, r.country, r.ticker, Array.isArray(r.aliases) ? r.aliases : [], r.home_listing));
      n++;
    }
    if (n) _index = null;                                       // the matcher is rebuilt with the new names
    return n;
  }
  function _deps(deps) {
    deps = deps || {};
    return {
      url: deps.url || (typeof getPortSupabaseUrl === 'function' ? getPortSupabaseUrl() : ''),
      signed: deps.signedIn != null ? deps.signedIn : (typeof portAuthSignedIn === 'function' && portAuthSignedIn()),
      fetchFn: deps.fetch || (typeof fetch === 'function' ? fetch : null),
      headers: x => deps.headers ? Object.assign({}, deps.headers, x || {}) : (typeof _portSupabaseHeaders === 'function' ? _portSupabaseHeaders(x) : null),
    };
  }
  async function loadBackendFirms(deps) {
    const d = _deps(deps);
    if (!d.url || !d.fetchFn) return 0;
    try {
      const r = await d.fetchFn(`${d.url}/rest/v1/firms?select=id,name,tier,kind,country,ticker,home_listing,aliases,added_by,added_at&order=added_at.desc`, { headers: d.headers() });
      if (!r.ok) return 0;
      return addFirms(await r.json());
    } catch (e) { return 0; }
  }
  // the log of names added from the app (newest first): firms and analysts with who added them and when
  async function namesLog(deps) {
    const d = _deps(deps);
    if (!d.url || !d.fetchFn) return { rows: [], why: 'no backend configured on this device' };
    try {
      const get = async q => { const r = await d.fetchFn(`${d.url}/rest/v1/${q}`, { headers: d.headers() }); if (!r.ok) throw new Error('HTTP ' + r.status); return r.json(); };
      const firms = await get('firms?select=id,name,kind,country,aliases,added_by,added_at&added_by=like.app*&order=added_at.desc&limit=200');
      const ans = await get('analysts?select=id,name,note,added_by,added_at&order=added_at.desc&limit=200');
      const ten = await get('analyst_firm_tenure?select=analyst_id,firm_id,started_on&order=added_at.desc&limit=500');
      const at = new Map(ten.map(t => [t.analyst_id, t.firm_id]));
      const rows = firms.map(f => ({ kind: 'firm', name: f.name, firmId: f.id, detail: [f.kind, f.country, (f.aliases || []).join(', ')].filter(Boolean).join(' · '), addedBy: f.added_by, addedAt: f.added_at }))
        .concat(ans.map(a => ({ kind: 'analyst', name: a.name, firmId: at.get(a.id) || null, detail: a.note || '', addedBy: a.added_by, addedAt: a.added_at })))
        .sort((x, y) => String(y.addedAt).localeCompare(String(x.addedAt)));
      return { rows, why: null };
    } catch (e) { return { rows: [], why: e.message }; }
  }
  // add a firm (or a desk / arm of one) or an analyst - insert-only; an existing firm id is left as it is
  async function addName(n, deps) {
    const d = _deps(deps);
    if (!d.url || !d.signed || !d.fetchFn) return { sent: false, why: 'not signed in as the owner on this device' };
    const by = 'app ' + VER;
    const name = String((n && n.name) || '').trim();
    if (!name) return { sent: false, why: 'a name is needed' };
    try {
      if (n.kind === 'firm') {
        const aliases = (n.aliases || []).map(a => String(a).trim()).filter(Boolean);
        const id = slugId(name);
        if (FIRMS.some(f => f.id === id) || firmByName(name)) return { sent: false, why: `${name} is already on the list`, firmId: (firmByName(name) || {}).id || id };
        const row = { id, name, tier: null, kind: n.firmKind || null, country: n.country || null, ticker: n.ticker || null, home_listing: null, aliases, added_by: by };
        const r = await d.fetchFn(`${d.url}/rest/v1/firms?on_conflict=id`, { method: 'POST', headers: d.headers({ 'Prefer': 'resolution=ignore-duplicates,return=minimal' }), body: JSON.stringify([row]) });
        if (!r.ok) return { sent: false, why: 'firms HTTP ' + r.status };
        addFirms([row]);
        return { sent: true, why: null, firmId: id };
      }
      if (n.kind === 'analyst') {
        const firm = n.firmId ? FIRMS.find(f => f.id === n.firmId) : null;
        const r = await d.fetchFn(`${d.url}/rest/v1/analysts`, { method: 'POST', headers: d.headers({ 'Prefer': 'return=representation' }),
          body: JSON.stringify([{ name, source_key: firm ? `${firm.id}:${slugId(name)}` : slugId(name), note: n.note || null, added_by: by }]) });
        if (!r.ok) return { sent: false, why: 'analysts HTTP ' + r.status };
        const made = await r.json();
        const aid = made && made[0] && made[0].id;
        if (firm && aid != null) {
          const t = await d.fetchFn(`${d.url}/rest/v1/analyst_firm_tenure`, { method: 'POST', headers: d.headers({ 'Prefer': 'return=minimal' }),
            body: JSON.stringify([{ analyst_id: aid, firm_id: firm.id, started_on: n.since || null, source: 'added in the app', added_by: by }]) });
          if (!t.ok) return { sent: true, why: 'analyst added; their firm not recorded (tenure HTTP ' + t.status + ')', analystId: aid };
        }
        return { sent: true, why: null, analystId: aid };
      }
      return { sent: false, why: 'kind must be firm or analyst' };
    } catch (e) { return { sent: false, why: e.message }; }
  }

  // ------------------------------------------------------------------------------- the backend (owner only) ---
  async function pushToBackend(appCalls, deps) {
    deps = deps || {};
    const url = deps.url || (typeof getPortSupabaseUrl === 'function' ? getPortSupabaseUrl() : '');
    const signed = deps.signedIn != null ? deps.signedIn : (typeof portAuthSignedIn === 'function' && portAuthSignedIn());
    const fetchFn = deps.fetch || (typeof fetch === 'function' ? fetch : null);
    if (!url || !signed || !fetchFn) return { sent: 0, why: 'not signed in as the owner on this device' };
    try { if (typeof portAuthEnsureFresh === 'function' && !deps.headers) await portAuthEnsureFresh(); } catch (e) {}
    const headers = deps.headers || (typeof _portSupabaseHeaders === 'function' ? _portSupabaseHeaders({ 'Prefer': 'resolution=ignore-duplicates,return=minimal' }) : null);
    if (!headers) return { sent: 0, why: 'no session headers' };
    appCalls = appCalls.map(c => { if (c.firmId || !c.source) return c; const f = firmFor(c.source); return f ? Object.assign({}, c, { firmId: f.id }) : c; });   // z300
    appCalls = appCalls.filter(c => c.firmId && c.ticker);
    const firms = Array.from(new Map(appCalls.map(c => [c.firmId, FIRMS.find(f => f.id === c.firmId) || { id: c.firmId, name: c.source }])).values())
      .map(f => ({ id: f.id, name: f.name, tier: f.tier || null, kind: f.kind || null, country: f.country || null, ticker: f.ticker || null, home_listing: f.home || null, aliases: f.aliases || [], added_by: 'app ' + VER }));
    const rows = appCalls.map(c => ({
      // z309 (Claude Duet, 12-26 - Collin's pick 'Analyst list calls save'): the live table takes only these moves; a list
      // target (z297's 'target') or any other word goes as NULL - it was refused, and its whole batch with it (0 rows)
      // z307: a range call's row: its band in the id, no target, no action (target_low / target_high hold the band)
      id: c.kind === 'range' ? [c.firmId, c.ticker, c.date || '', `${c.targetLow}-${c.targetHigh}`, 'range'].join('|')
        : /^(ceiling|floor|avoid)$/.test(c.kind || '') ? [c.firmId, c.ticker, c.date || '', c.level, c.kind].join('|')      // z330
        : [c.firmId, c.ticker, c.date || '', c.target == null ? '' : c.target, c.action || ''].join('|'),
      firm_id: c.firmId, analyst_name: c.analyst || null, ticker: c.ticker, call_date: c.date || null, action: BACKEND_ACTIONS.has(c.action) ? c.action : null,
      rating: c.rating || null, rating_prior: c.ratingPrior || null, target: c.target, target_prior: c.targetPrior, direction: c.direction,
      source: c.sourceAuthor || null, source_posted_at: c.postedAt || null, raw: c.raw || null, writeup: c.writeup || null,
      also: c.also || [], history: c.history || [], build: VER,
      // z305 (Claude Duet, 12-25): the parser's horizon / desk / range / symbol-as-written, once the backend has the
      // columns (TRAPP2-ANALYTICS supabase/analyst_calls_z305.sql - applied only on Collin's yes)
      horizon: c.horizon || null, desk: c.desk || null,
      target_low: c.targetLow == null ? null : c.targetLow, target_high: c.targetHigh == null ? null : c.targetHigh,
      ticker_as_written: c.tickerAsWritten || null,
    }));
    let sent = 0, held = 0;
    const post = async (table, body) => {
      const r = await fetchFn(`${url}/rest/v1/${table}?on_conflict=id`, { method: 'POST', headers, body: JSON.stringify(body) });
      if (!r.ok) throw new Error(`${table} HTTP ${r.status}`);
    };
    // z305: before the migration the backend refuses the new columns (HTTP 400) and an index symbol (^GSPC: the z246
    // ticker check) - and with either, the whole batch. Then the calls go again without the new columns, and the index
    // calls wait on this device until the migration is applied (they are kept here and sent by the next Sync).
    const plain = rs => rs.filter(r => !/^\^/.test(r.ticker)).map(r => { const o = Object.assign({}, r); for (const k of Z305_COLS) delete o[k]; return o; });
    try {
      if (firms.length) await post('firms', firms);
      if (rows.length) {
        if (_z305Cols === false) {
          const p = plain(rows); held = rows.length - p.length;
          if (p.length) await post('analyst_calls', p); sent = p.length;
        } else {
          try { await post('analyst_calls', rows); sent = rows.length; _z305Cols = true; }
          catch (e) {
            if (!/HTTP 400/.test(e.message)) throw e;
            _z305Cols = false;
            const p = plain(rows); held = rows.length - p.length;
            if (p.length) await post('analyst_calls', p); sent = p.length;
          }
        }
      }
    } catch (e) { return { sent, held, why: e.message }; }
    return { sent, held, why: held ? `${held} index call${held === 1 ? '' : 's'} (^GSPC) wait for the backend update (z305)` : null };
  }
  // z305: the backend's columns are only known after the first send - null = not tried, true = there, false = not yet
  const Z305_COLS = ['horizon', 'desk', 'target_low', 'target_high', 'ticker_as_written'];
  // z309: analyst_calls_action_check (z246) - the moves the backend takes
  const BACKEND_ACTIONS = new Set(['upgrade', 'downgrade', 'initiate', 'raise', 'cut', 'reiterate', 'affirm', 'maintain']);
  let _z305Cols = null;

  window.AnalystCalls = { version: VER, FIRMS, parse, rangeCallIn, rangePeriod, assetIn, slugId, firmFor, addFirms, loadBackendFirms, namesLog, addName, horizonIn, horizonOr, lastWeekday, listTarget, analystNameIn, levelCallIn, indexTicker, callKey, dupKey, sameCall, toAppCall, firmByName, findFirms, weekdayDate, pushToBackend };
  // z300: firms added from the app (the backend's firms table) join the list once the page has loaded
  if (typeof setTimeout === 'function' && typeof document !== 'undefined') setTimeout(() => { loadBackendFirms().catch(() => {}); }, 1500);
})();
