// ============================================================
//  >>> DESTINATION: TheMostLocal/TRAPP2-Frontend
//  >>> FILE PATH:   newsevents.js      (index.html loads it after app.js, before newsread.js)
//
//  z399 (Claude Duet, SR-251) - WHAT A STORY SAYS HAPPENED TO ITS COMPANY.
//  On 12-30 every page showed 'BREAKING · CVNA · BANKRUPTCY': a 24/7 Wall St. look back at 2022 ("Wall Street saw a
//  bankruptcy …") held the word, and detectBreaking() took any of its words anywhere in the headline or the summary. The News
//  card added 'legal / scandal' ("far from settled") and 'PRICE TARGET at $1' (a call of 2022).
//
//  A label is a statement about a real company, so it now needs a sentence that makes it:
//    * the company is the one it happened to: its name, then the event's verb ('LiveWire files for bankruptcy'), or the event's
//      verb, then its name ('SEC charges Acme'). A rival, supplier, former chief or another company doesn't count
//    * it happened, or the company said it will ('Getty Images to file for bankruptcy'). A question, a forecast, a condition,
//      talks and rumours don't count
//    * it is now: not 'in 2022', 'years ago', 'in six months'
//    * read in the headline, else in the summary's first sentence. Words alone never make a label
//    * a bankruptcy on file (an 8-K item 1.03 or a listing notice: the symbols registry) counts too, however the story is worded
//  When in doubt there is no label: the story is still in the feed.
//
//    NewsEvents.breaking(article, { name, bankrupt, now }) -> { category, label, matchedKeyword, said, severity } | null
//    NewsEvents.event(article, { name, bankrupt })         -> the same without the size and age limits (tests, replays)
//    NewsEvents.legal(article, { name, rows })             -> true when the 'legal / scandal' chip is right
//    NewsEvents.target(target, article)                    -> 'past' | 'withdrawn' | null
//  Plain functions: nothing is fetched, nothing is stored. The bots don't read any of this.
// ============================================================
(function () {
  'use strict';
  const g = typeof window !== 'undefined' ? window : globalThis;
  const rxEsc = s => String(s).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

  // ---------------- the company's names, as headlines write them ----------------
  const CORP = new Set(('inc incorporated corp corporation co company companies cos ltd limited plc sa sab de cv ag nv n.v se spa asa ab oyj group '
    + 'holding holdings lp llc l.p class a b c ordinary shares share adr ads common stock').split(' '));
  const LINK = new Set(['of', 'and', 'the', 'for', 'in', 'de', '&', 'la', 'del', 'to']);
  // a first word that names no company alone ('United', 'General', 'American'): then two words are needed
  const GENERIC = new Set(('advance advanced air airlines american america applied associated atlantic bank best big black blue boston british brown canadian canada '
    + 'capital charles china choice city consolidated cooper credit data digital dow eagle eastern electric energy enterprise enterprises equity extra federal financial first '
    + 'five four franklin gas general global gold great green group hamilton health high home howard independence industrial integrated international intuitive '
    + 'investors jack jacobs james japan johnson jones key kansas liberty life lincoln live main marathon martin match medical metropolitan microchip morgan motor national '
    + 'new nasdaq north northern old one pacific parker performance philip phillips power price principal public pure quantum raymond realty regions republic '
    + 'rocket rogers ross royal ryan service simon smart smith south southern southwest standard stanley state steel sun super target taiwan tech '
    + 'the texas tractor trade trip twin two ultra union united universal us u.s valero warner waste welltower wells west western white williams world zoom '
    + 'block snap gap ball carrier chart coach crown discover dollar expand fair ford grab hub match monster nice open progressive shell sharp strategy toast unity visa vulcan').split(' '));
  const GENERIC_OK = new Set(['ford', 'shell', 'visa', 'marathon', 'valero', 'welltower', 'discover', 'nasdaq', 'regions', 'vulcan', 'block', 'snap', 'target', 'carrier', 'strategy',
    'gap', 'ball', 'grab', 'toast', 'unity', 'zoom', 'progressive']);   // whole names of one word: fine as a sentence's subject, where only a company fits
  const ALSO = {                                        // names people use that the book's name doesn't open with (config/news_names.json, the $10B+ ones)
    GOOGL: ['Google'], GOOG: ['Google'], META: ['Facebook'], JNJ: ['J&J'], PG: ['P&G'], BAC: ['BofA'], JPM: ['JPMorgan Chase', 'JPMorgan', 'JP Morgan'], C: ['Citigroup', 'Citi'], KO: ['Coca-Cola'],
    PEP: ['Pepsi'], TSM: ['TSMC', 'Taiwan Semiconductor'], AMD: ['AMD'], IBM: ['IBM'], T: ['AT&T'], TMUS: ['T-Mobile'], MMM: ['3M'], UPS: ['UPS'], XOM: ['ExxonMobil', 'Exxon'], 'BRK-B': ['Berkshire'], 'BRK-A': ['Berkshire'],
    MCD: ['McDonald’s', "McDonald's"], TTD: ['The Trade Desk', 'Trade Desk'], MSTR: ['MicroStrategy'], CVS: ['CVS'], SAP: ['SAP'], NVO: ['Novo'], HPQ: ['HP'], DD: ['DuPont'], SPGI: ['S&P Global'], DIS: ['Disney'], LLY: ['Lilly'],
    ERIC: ['Ericsson'], FMX: ['FEMSA'], PBR: ['Petrobras'], GWW: ['Grainger'], PHG: ['Philips'], AJG: ['Gallagher'], GEV: ['Vernova'], SCHW: ['Schwab'], GM: ['GM'], GE: ['GE'], SPCX: ['SpaceX'], UNH: ['UnitedHealth'], LOW: ["Lowe's", 'Lowe’s'],
    HSBC: ['HSBC'], BP: ['BP'], RTX: ['RTX'], EL: ['Estee Lauder', 'Estée Lauder'], ICE: ['NYSE owner'], SO: ['Georgia Power'], NEE: ['NextEra'], ANT: ['Anthropic'], VZ: ['Verizon'],
  };
  // symbols that are other people's initials: only as $ICE or (NYSE: ICE)
  const NOT_SYMBOL = new Set(('AP RBC LNG IRS ICE GLP BDC NET BYD LPG NYC ASX WTI CWT MSC RMD ARR GIC CRM CTO CIA DNA BOE FCF HBM SSD AGI USB RBA SMR CMS ALL IT ON NOW AI SO ARE CAN KEY LOW '
    + 'DOW EV UK US GDP CEO CFO COO PM DOC HAS BE BY GO PH FAST COST REAL OPEN LIFE EAT FUN CAR CASH PLAY TV RE AN AM MA').split(' '));

  function coreWords(name) {
    let ws = String(name || '').replace(/\([^)]*\)/g, ' ').split(/[\s,/]+/).map(w => w.replace(/^[.'’]+|[.'’]+$/g, '')).filter(Boolean);
    if (ws.length > 1 && /^the$/i.test(ws[0])) ws = ws.slice(1);
    while (ws.length > 1 && (CORP.has(ws[ws.length - 1].toLowerCase().replace(/\.$/, '')) || LINK.has(ws[ws.length - 1].toLowerCase()))) ws.pop();
    return ws;
  }
  const join = ws => ws.map(w => rxEsc(w).replace(/['’]/g, "['’]").replace(/-/g, '[\\s-]?')).join('[\\s.\\-]+');
  // every way the text may write the company, the longest first
  function nameForms(ticker, name) {
    const out = new Set((ALSO[ticker] || []).map(a => rxEsc(a).replace(/['’]/g, "['’]")));
    const core = coreWords(name);
    if (core.length && core[0].length >= 2) {
      out.add(join(core));
      const real = []; let n = 0;
      for (const w of core) { real.push(w); if (!LINK.has(w.toLowerCase())) n++; if (n === 2) break; }
      if (n === 2) out.add(join(real));
      const w1 = core[0].toLowerCase(), stem = core[0].replace(/\.(?:com|ai|io)$/i, '');
      if (core[0].length >= 3 && (!GENERIC.has(w1) || (core.length === 1 && GENERIC_OK.has(w1)))) { out.add(join([core[0]])); if (stem !== core[0] && stem.length >= 3) out.add(join([stem])); }
    }
    return [...out].sort((a, b) => b.length - a.length);
  }
  const memo = new Map();
  function company(ticker, name) {
    const t = String(ticker || '').toUpperCase(), k = t + '|' + (name || '');
    if (memo.has(k)) return memo.get(k);
    const forms = nameForms(t, name), base = t.replace(/[.-][A-Z]{1,3}$/, '');
    const syms = t ? [`\\$${rxEsc(t)}`] : [];
    if (/^[A-Z]{2,5}$/.test(base) && !NOT_SYMBOL.has(base)) syms.push(base);
    // 'Carvana Co. (NYSE: CVNA) stock' - the corporate tail, the symbol and 'stock' belong to the name
    // ('Block Energy' is not Block: past the suffixes only words of its own name)
    const own = String(name || '').split(/[\s,()/]+/).filter(w => /^[A-Za-z][\w&-]+$/.test(w)).map(rxEsc);
    const tail = `(?:,?\\s+(?:${own.concat(['Inc', 'Corp', 'Corporation', 'Co', 'Company', 'Companies', 'Ltd', 'Limited', 'PLC', 'plc', 'N\\.V', 'S\\.A', 'AG', 'SE', 'Holdings?', 'Group']).join('|')})\\b\\.?){0,4}(?:\\s*\\([^)]{1,24}\\))?`;
    // a name in any capitals ('NVIDIA' is 'Nvidia' in the news), a symbol only as it is ('CAT', never 'Cat')
    const c = { t, rx: forms.length || syms.length ? new RegExp(`(?<![A-Za-z0-9&$'’-])(?:(${forms.join('|') || '(?!)'})|(${syms.join('|') || '(?!)'}))(?![A-Za-z0-9])${tail}`, 'gi') : null };
    if (memo.size > 500) memo.clear();
    memo.set(k, c);
    return c;
  }
  // The company's name in a sentence, swapped for one mark, so each rule below is one fixed pattern whatever the company
  const S = '\u00a7';
  function mark(text, c) {
    const was = [];                                                          // each name as the text has it, in order
    if (!c.rx) return { s: text, was };
    const s = String(text).split(S).join(' ').replace(c.rx, (m, nm, sym) => { if (sym ? sym !== sym.toUpperCase() : !asName(m)) return m; was.push(m); return S; });
    return { s, was };
  }
  // the match has to be written as a name is: 'Target', 'eBay', '3M' - not 'a target', 'an open question'
  const asName = s => /^[^a-z]/.test(s) || /^[a-z][A-Z]/.test(s);

  // ---------------- sentences and clauses ----------------
  const NOT_END = /\b(?:Inc|Corp|Co|Ltd|No|St|Mr|Ms|Dr|vs|Jr|Sr|U\.S|U\.K|S\.A|N\.V|[A-Z])\.$/;
  function sentences(text) {
    const out = []; let cur = '';
    for (const p of String(text || '').replace(/\bKey ?Takeaways(?=[A-Z])/g, 'Key Takeaways: ').replace(/\s+/g, ' ').trim().split(/(?<=[.!?])\s+(?=["“'‘(A-Z0-9$])/)) {
      cur = cur ? cur + ' ' + p : p;
      if (!NOT_END.test(cur)) { out.push(cur); cur = ''; }
    }
    if (cur) out.push(cur);
    return out;
  }
  // 'NVR Surges 3.4%: Is This an Indication of Further Gains?' is a statement and a question
  const clauses = s => String(s || '').split(/(?<=[.!?])\s+|:\s+|;\s+|\s+[-–—]+\s+|\s*—\s*|\s+\|\s+/).map(x => x.trim()).filter(Boolean);

  const msOf = v => { const t = typeof g._newsMs === 'function' ? g._newsMs(v) : typeof v === 'number' ? v : v ? Date.parse(v) : null; return t != null && isFinite(t) ? t : null; };
  const yearOf = a => { const t = msOf(a && a.datetime); return new Date(t == null ? Date.now() : t).getUTCFullYear(); };
  // the sentence tells of an earlier time
  function past(s, year) {
    if (/\b(?:years?|months?|decades?|weeks?)\s+(?:ago|earlier|later|before)\b|\blast\s+(?:year|month|quarter|decade|summer|fall|winter|spring)\b|\ba\s+(?:year|decade)\s+(?:ago|after|since)\b|\banniversary\b|\blook(?:s|ing)?\s+back\b|\bonce\s+(?:upon\s+a\s+time|filed|faced|went|nearly)\b|\bremember\s+when\b|\bback\s+(?:when\b|in\s+(?:the\s+)?(?:(?:early|mid|late)\b|(?:19|20)\d\d|\d0s|jan|feb|mar|apr|may\b|jun|jul|aug|sep|oct|nov|dec|spring|summer|fall\b|autumn|winter))|\bat\s+the\s+time\b/i.test(s)) return true;
    for (const m of String(s).matchAll(/(\w+)\s+(?:(?:early|mid|late)[- ])?((?:19|20)\d\d)\b/g)) {
      if (+m[2] < year && /^(?:in|of|during|from|by|until|since|through|early|mid|late|january|february|march|april|may|june|july|august|september|october|november|december)$/i.test(m[1])
        && !/\b(?:founded|established|born|launched|started|began|begun|dating|built)\s+(?:back\s+)?(?:in|from|since)\s+(?:(?:early|mid|late)[- ])?$/i.test(s.slice(0, m.index + m[1].length + 1))) return true;
    }
    return false;
  }
  const MAYBE = /\b(?:could|would|should|might|may|can|if|unless|whether|what\s+if|imagine|hypothetical|scenario|prediction\s+markets?|odds|probability|rumou?rs?|speculation|reportedly|talks|mulls?|considers?|considering|weighs?|weighing|explores?|exploring|eyes|nears?|ponders?)\b/i;
  // what may stand right before the company's name when the sentence is about something of its - 'a rival of Carvana files …'
  const NOT_SUBJECT = /\b(?:of|to|under|for|with|at|from|by|in|into|against|on|behind|beyond|vs\.?|versus|than|like|near|around|via|per|if|unless|whether|until|could|would|should|might|may|can|will|how|ex|former|did|does|do|is|are|was|were|has|have|rivals?|suppliers?|customers?|partners?|owners?)[\s-]+(?:the\s+)?$/i;

  // ---------------- the events ----------------
  const ANY = n => `(?:[^.;:?!]|\\.(?=\\d)|(?<=\\bU)\\.|(?<=\\bU\\.S)\\.){0,${n}}?`;     // up to n characters of the same clause ('$1.5 billion' is one)
  const HELP = '(?:(?:has|have|is|are|was|were|will|to|formally|officially|finally|just|now|today|also|voluntarily|says\\s+it\\s+(?:will|has)|said\\s+it\\s+(?:will|has|had)|plans?\\s+to|agrees?\\s+to|agreed\\s+to|being|been|be)\\s+){0,4}';
  const NAMED = "[A-Z][\\w&.'’-]*(?:\\s+[A-Z][\\w&.'’-]*){0,3}";
  const ASIDE = `(?:,\\s+[^,.;:?!]{2,90},|\\s+and\\s+(?:its\\s+)?${NAMED})?`;          // ', the used-car seller,' · 'and Equity Residential'
  const STOCK = "(?:['’]s)?(?:\\s+(?:stock|shares|share\\s+price|ADRs?|ADS))?";
  const NOT_ITS = '(?!\\s+(?:claims?|objections?|motions?|appeals?|suits?|lawsuits?|complaints?|court\\s+to|auctions?|sale|assets|judge|trustee|risk|fears?|warning|rumou?rs))';
  const BK = '(?:bankruptcy|chapter\\s+(?:11|7|15)|insolvency|creditor\\s+protection|protection\\s+from\\s+creditors|CCAA)';
  const FILES = `(?:(?:files?|filed|filing)\\s+(?:for\\s+|a\\s+|voluntary\\s+|prepackaged\\s+|pre-?arranged\\s+|US\\s+|U\\.S\\.\\s+){0,5}(?:petitions?\\s+for\\s+)?${BK}|(?:enters?|entered|entering|declares?|declared|initiates?|begins?|commences?)\\s+(?:for\\s+|into\\s+|voluntary\\s+|prepackaged\\s+|pre-?arranged\\s+|court-supervised\\s+){0,4}(?:${BK}|receivership)|(?:goes|enters?|entered|placed|put|falls?)\\s+into\\s+(?:administration|receivership|bankruptcy|insolvency)|(?:seeks?|sought)\\s+(?:chapter\\s+11|bankruptcy|insolvency|creditor)\\s+protection|(?:goes|is|are|went)\\s+bankrupt\\b|files\\s+for\\s+protection)${NOT_ITS}`;
  const DEAL = '(?:acquisition|merger|buyout|take-?over|take-private(?:\\s+deal)?|all-(?:cash|stock)\\s+deal)';
  const NOT_SPAC = '(?!\\s+(?:Corp|Co|Company|Holdings|Inc|costs?|spree|strategy|targets?|talks|criteria|appetite|firm|vehicle|rumou?rs|speculation|interest|fears|hopes|bets?|arb|candidate))';
  const TO_ACQUIRE = '(?:acquire|buy|merge|be\\s+acquired|be\\s+bought|be\\s+taken\\s+private|combine)';
  const TAKES = `(?:acquires?|acquiring|(?:to|will)\\s+(?:acquire|be\\s+acquired|be\\s+bought|be\\s+taken\\s+private|merge\\s+with)|agree[sd]?\\s+to\\s+${TO_ACQUIRE}|(?:to\\s+)?merges?\\s+with)`;
  const NOT_THINGS = '(?!\\s+(?:back\\b|more\\b|(?:new\\s+|the\\s+)?(?:customers?|users?|subscribers?|talent|shares|stock|bitcoins?|BTC|ether|land|rights|licen[cs]es?)\\b|(?:about\\s+|another\\s+)?[\\d,.]+\\s+(?:million\\s+|billion\\s+)?(?:new\\s+)?(?:bitcoins?|BTC|ether|ETH|customers?|users?|subscribers?)\\b))';
  const CLOSES = '(?:completes?|completed|closes?|closed|finali[sz]e[sd]?|concludes?|concluded|wraps\\s+up|announces?|announced|inks?|inked|signs?|signed|seals?|sealed|strikes?|struck|agrees?|agreed|secures?|wins?|won|gets?|rejects?|rejected|accepts?|accepted|launches|launched|proposes?|proposed|raises|sweetens|withdraws|withdrew|terminates?|terminated|abandons?|abandoned|scraps?|scrapped|calls\\s+off)';
  const PERIOD_OF = '(?:(?:Q[1-4]|first|second|third|fourth|quarterly|fiscal|full-year|annual|FY\\s?\\d*|Q[1-4]\\s+FY\\d+)(?:[- ]quarter)?\\s+)';
  const LINE = '(?:(?:earnings|results|profits?|revenues?|sales|EPS)\\s+(?:and\\s+(?:revenues?|sales|EPS)\\s+)?)';
  const EST = '(?:estimates?|expectations|forecasts?|consensus|Wall\\s+Street)\\b';
  const GUIDE = '(?:(?:its|the|full-year|annual|fiscal|FY\\s?\\d*|20\\d\\d|Q[1-4]|first|second|third|fourth|quarter(?:ly)?|half|sales|revenue|profit|earnings|EPS|margin|growth|financial)[\\s-]+(?:and\\s+)?){0,6}(?:guidance|outlook|forecasts?)\\b';
  const AGENCY = '(?:SEC|DOJ|FTC|FDA|FBI|EPA|FAA|NHTSA|CFPB|CFTC|USDA|EU|European\\s+Commission|Justice\\s+Department|Department\\s+of\\s+Justice|Treasury|Pentagon|U\\.?S\\.?(?:\\s+(?:regulators?|prosecutors?|government|officials|senators?|safety\\s+regulators?))?|UK|China|Japan|India|Italy|France|Germany|regulators?|prosecutors?|watchdogs?|attorneys?\\s+general|states?|senators?|Congress|House|judge|court|jury|authorities)';
  const CHARGES = '(?:(?:criminal|civil|fraud|SEC|DOJ|federal|antitrust|bribery|corruption|price-fixing|insider[- ]trading)\\s+charges)';
  const PROBE = `(?:investigations?|probes?|inquiry|inquiries|criminal\\s+case|(?:\\w+\\s+)?fraud\\s+(?:case|suit|lawsuit|claims|allegations)|${CHARGES})`;
  const OFFICER = '(?:CEO|CFO|chief\\s+executive(?:\\s+officer)?|chief\\s+financial\\s+officer|chair(?:man|woman)?)\\b';
  const PERSON = "(?:\\s+[A-Z][\\w.'’-]+){0,4}";
  const MOVES = '(?:plunge[sd]|soar(?:s|ed)|crash(?:es|ed)|surge[sd]|tumble[sd]|(?:hits?\\s+)?limit[- ](?:up|down))\\b';
  const PERIOD = /\b(?:in|over|across|within|for|during)\s+(?:the\s+)?(?:past\s+|last\s+|just\s+|under\s+|about\s+)?(?:a|an|one|two|three|four|five|six|nine|twelve|\d+)?\s*(?:trading\s+)?(?:years?|months?|weeks?|days|quarters?|decades?|sessions)\b|\b(?:YTD|year[- ]to[- ]date|this\s+(?:year|month|quarter|week)|since|so\s+far|annually|in\s+20\d\d|past\s+(?:year|month|week|quarter)|\d+[- ](?:year|month|week|day)\b(?!\s+(?:highs?|lows?|peak)))\b/i;

  // Each pattern starts at the company's mark; kind 'o' = it ends there: the company is the one it is done to
  const RULES = [
    ['bankruptcy', 'BANKRUPTCY', `${STOCK}${ASIDE}\\s+${HELP}${FILES}`],
    // 'Acme stock plunges 40% after company files for bankruptcy' - its own stock, and nobody else named in between
    ['bankruptcy', 'BANKRUPTCY', `(?:['’]s)?\\s+(?:stock|shares)\\s+(?:is\\s+|are\\s+)?(?:plung|fall|fell|drop|sink|sank|tumbl|crash|crater|slid|halt|collaps)\\w*(?:\\s+(?:by|more|than|nearly|over|about|as|much|to|\\d[\\d.,%]*))*\\s+(?:after|as|on\\s+news|when)\\s+(?:it|the\\s+company|company)\\s+${HELP}${FILES}`],
    ['delisting', 'DELISTING', `${STOCK}\\s+${HELP}(?:gets\\s+)?delisted\\b`],
    ['ma', 'M&A', `${ASIDE}\\s+${HELP}${TAKES}\\b${NOT_THINGS}`],
    ['ma', 'M&A', `${ASIDE}\\s+(?:to|will|agree[sd]?\\s+to)\\s+buy${NOT_THINGS}\\s+${ANY(90)}\\b(?:deal|acquisition|takeover|buyout|for\\s+(?:up\\s+to\\s+)?(?:(?:US|C|A)?[$€£]))`],
    ['ma', 'M&A', `${ASIDE}\\s+${HELP}${CLOSES}\\s+${ANY(70)}\\b${DEAL}\\b${NOT_SPAC}`],
    ['ma', 'M&A', `(?:['’]s)?\\s+(?:[$€£][\\d.,]+\\s?(?:billion|million|bn|B|M)\\s+)?${DEAL}\\s+(?:is\\s+|was\\s+|gets\\s+|wins\\s+)?(?:closes|closed|completed|approved|blocked|cleared|collapses|collapsed|terminated|called\\s+off)\\b`],
    ['ma', 'M&A', `(?:^|\\b)(?=[A-Z])${ANY(70)}\\s(?:acquires?|(?:to|will)\\s+acquire|agree[sd]?\\s+to\\s+(?:acquire|buy|merge\\s+with)|(?:announced|signs?|signed|reaches|reached)\\s+an?\\s+(?:agreement|deal)\\s+to\\s+(?:acquire|buy)|bids\\s+for|(?:completes?|closes?|announces?|launches|approves?|blocks?|clears?|proposes?)\\s+(?:the\\s+|its\\s+)?(?:[$€£][\\d.,]+\\s?(?:billion|million|bn|B|M)\\s+)?${DEAL}\\s+(?:of|with|bid\\s+for))\\s+(?:rival\\s+|the\\s+)?`, 'o'],
    ['ma', 'M&A', `(?:^|\\b)(?=[A-Z])${ANY(60)}\\sto\\s+buy\\s+(?:rival\\s+|the\\s+)?`, 'o', `\\s+(?:in|for)\\s+(?:an?\\s+|up\\s+to\\s+)?(?:(?:US|C|A)?[$€£]|all-(?:cash|stock))`],
    ['ma', 'M&A', `(?:^|\\b)(?=[A-Z])${ANY(60)}\\s(?:completes?|closes?|approves|clears|blocks)\\s+(?:the\\s+|its\\s+)?`, 'o', `\\s+(?:buyout|acquisition|merger|take-?over)\\b`],
    ['earnings', 'EARNINGS', `(?:['’]s)?\\s+${HELP}${PERIOD_OF}*(?:20\\d\\d\\s+)?${LINE}?(?:beats?|tops?|topped|miss(?:es|ed)?|crush(?:es|ed)?|exceeds?|exceeded|trails?|falls?\\s+short\\s+of|blows\\s+past)\\s+(?:[\\w'’&-]+\\s+){0,4}?${EST}`],
    ['earnings', 'EARNINGS', `(?:['’]s)?\\s+${PERIOD_OF}+(?:20\\d\\d\\s+)?${LINE}(?:beats?|miss(?:es|ed)?)\\s+(?:on|as|despite|amid)\\b`],
    ['earnings', 'EARNINGS', `${ASIDE}\\s+${HELP}(?:raises?|raised|lifts?|lifted|boosts?|hikes?|cuts?|lowers?|lowered|slash(?:es|ed)?|trims?|withdraws?|withdrew)\\s+${GUIDE}`],
    ['earnings', 'EARNINGS', `${ASIDE}\\s+${HELP}(?:issues?|issued|gives?|sounds?)\\s+(?:a\\s+)?(?:profit|sales|revenue)\\s+warning\\b`],
    ['leadership', 'LEADERSHIP', `(?:['’]s)?\\s+(?:longtime\\s+|interim\\s+|co-)?${OFFICER}${PERSON}\\s+${HELP}(?:steps?\\s+down|stepping\\s+down|stepped\\s+down|resigns?|resigned|retires?\\b(?!\\s+(?:shares|debt))|retiring|departs?|is\\s+out|out\\s+(?:as|after|at|amid|in)|ousted|fired(?!\\s+back)|terminated|(?:leaves|leaving)(?=\\s*(?:$|,|after|as|for|amid|company|role|post|to\\b))|dies|dead)\\b`],
    ['leadership', 'LEADERSHIP', `${ASIDE}\\s+${HELP}(?:replaces?|replaced|ousts?|ousted|fires?|fired)\\s+(?:its\\s+|longtime\\s+)*${OFFICER}`],
    ['leadership', 'LEADERSHIP', `${ASIDE}\\s+${HELP}(?:names?|named|appoints?|appointed|taps?|tapped|hires?|picks?|promotes?)\\s+(?:${ANY(60)}\\b(?:new|next|interim|permanent|as|as\\s+its)|${NAMED})\\s+(?:its\\s+|the\\s+|new\\s+|next\\s+|interim\\s+|permanent\\s+)*${OFFICER}(?!\\s+of\\b)`],
    ['regulatory', 'REGULATORY', `(?:^|\\b)${AGENCY}\\s+(?:formally\\s+|dramatically\\s+)?(?:charges?|charged|sues?|sued|fines?|fined|probes?|investigates?|(?:is\\s+)?investigating|accuses?|accused|indicts?|(?:opens?|opened|launche[sd]|widens?|expands?|deepens?|starts?)\\s+(?:an?\\s+)?(?:\\w+[- ]){0,3}?${PROBE}\\s+(?:into|of|against))\\s+(?:the\\s+)?`, 'o'],
    ['regulatory', 'REGULATORY', `(?:^|\\b)${AGENCY}\\s+(?:dramatically\\s+)?(?:opens?|launche[sd]|widens?|expands?|deepens?)\\s+`, 'o', `${ANY(40)}\\s${PROBE}\\b`],
    ['regulatory', 'REGULATORY', `(?:${ASIDE}|,\\s+${NAMED})\\s+${HELP}(?:faces?|facing|under|hit\\s+(?:with|by)|draws?|indicted|pleads?\\s+guilty|charged\\s+(?:with|in|over)|accused\\s+of)\\s+${ANY(60)}(?:${PROBE}|(?<=(?:accused\\s+of|charged\\s+with|guilty\\s+to)\\s${ANY(40)})fraud)\\b`],
    ['regulatory', 'REGULATORY', `${ASIDE}\\s+${HELP}(?:pays?|paid|(?:start\\s+)?paying)\\s+${ANY(30)}[$€£][\\d.,]+${ANY(90)}\\b(?:settle(?:ment)?|resolve|fine|penalty|(?:talc|opioid|asbestos|abuse|injury|legal|lawsuit)\\s+claims)\\b`],
    ['regulatory', 'REGULATORY', `${ASIDE}\\s+${HELP}(?:reach(?:es|ed)|strikes?|struck|finali[sz]es?|inks?|signs?|wins?|gets?|secures?|moves?\\s+(?:ahead|forward)\\s+with|agrees?\\s+(?:to|on)|agreed\\s+(?:to|on)|start\\s+paying\\s+out)\\s+${ANY(60)}(?:[$€£][\\d.,]+|\\bcourt|\\bSEC|\\bDOJ|\\bFTC|\\bstates?|\\blawsuit|\\bclass[- ]action)${ANY(60)}\\bsettlement\\b`],
    ['regulatory', 'REGULATORY', `${ASIDE}\\s+${HELP}settle[sd]?\\s+${ANY(60)}\\b(?:charges|claims|lawsuits?|suit|probe|case|allegations|investigation|litigation)\\b`],
    ['regulatory', 'REGULATORY', `${ASIDE}\\s+${HELP}(?:restates?|restated|restating)\\s+${ANY(50)}\\b(?:results|statements|earnings|accounts|financials|revenue)\\b`],
    ['regulatory', 'REGULATORY', `${ASIDE}\\s+${HELP}(?:discloses?|disclosed|flags?|flagged|warns?\\s+(?:of|about)|raises?|announces?|faces?)\\s+${ANY(50)}\\b(?:restatement|going[- ]concern|accounting\\s+(?:errors?|irregularities))\\b`],
    ['regulatory', 'REGULATORY', `(?:['’]s)?\\s+auditor${PERSON}\\s+(?:resigns?|quits?|resigned)\\b`],
    ['marketShock', 'MARKET SHOCK', `${STOCK}\\s+(?:is\\s+|are\\s+|was\\s+|were\\s+)?${MOVES}`],
    ['marketShock', 'MARKET SHOCK', `\\s+shares\\s+(?:plunge|soar|crash|surge|tumble)\\b`],
    ['marketShock', 'MARKET SHOCK', `(?:['’]s)?\\s+(?:stock|shares|trading|ADRs?)\\s+(?:is\\s+|are\\s+|was\\s+|were\\s+)?halted\\b`],
  ].map(([category, label, body, kind, after]) => ({ category, label, kind: kind || 'a',
    rx: new RegExp(kind === 'o' ? `${body}(${S})${after || ''}` : `(${S})${body}`, 'gi') }));
  // nothing below runs on a sentence without one of these words
  const TRIGGER = /bankrupt|chapter\s+(?:7|11|15)|insolven|protection|administration|receivership|CCAA|delisted|acqui|merge|buyout|bought|buy|private|take-?over|deal|combin|beats?|tops?|topped|miss|crush|exceed|trails?|short|past|guidance|outlook|forecast|warning|CEO|CFO|chief|chair|charge|sue|fine|prob|investigat|inquir|accus|indict|guilty|fraud|settle|restat|concern|accounting|auditor|resolve|penalty|claims|case|plung|soar|crash|surg|tumbl|halted|limit/i;
  // someone's view, not an event: 'Short seller says Carvana will file …', '…, analyst predicts'
  const SPEAKER = /\b(?:says?|said|sees?|predicts?|warns?|expects?|thinks?|believes?|bets?|argues?|forecasts?|hopes?|wants?)\b[^,;]*$/i;
  const SAID_BY = /\b(?:analysts?|short[- ]sellers?|investors?|critics|strategists?|economists?|traders?|bears?|bulls?|Cramer|Burry)\b.{0,30}\b(?:says?|said|sees?|predicts?|warns?|expects?|thinks?|believes?|argues?)\b/i;
  // a bank raising a forecast is usually raising it for something else
  const BANKS = new Set('GS MS JPM C BAC WFC UBS BCS DB HSBC RY TD BMO BNS CM JEF EVR SF RJF NMR MFG SMFG MUFG BNPQY SCGLY ING SAN BBVA MCO SPGI MORN'.split(' '));
  const VICTIM = /^(?:['’]s)?\s+(?:\w+\s+){0,3}?(?:hack\w*|theft|breach\w*|cyber\w*|leak\w*|outage\w*|(?:ex-|former\s+)?(?:investors?|executives?|employees?|workers?|customers?|suppliers?|traders?|rivals?|founders?|vendors?|partners?|directors?|managers?|shareholders?|users?|insiders?))\b/i;

  // a law firm looking for clients is not a regulator's case
  const AD = /\b(?:law\s+(?:firm|offices?)|LLP|on\s+behalf\s+of\s+(?:investors|shareholders)|(?:shareholder|investor)s?\s+(?:alert|notice)|class\s+period|lead\s+plaintiff|reminds\s+(?:investors|shareholders)|investors\s+who\s+(?:lost|purchased)|securities\s+(?:law|fraud)\s+investigation|Pomerantz|Rosen\s+Law|Levi\s+&\s+Korsinsky|Hagens\s+Berman|Faruqi|Robbins\s+(?:Geller|LLP)|Bragar|Halper\s+Sadeh|Kahn\s+Swick|Glancy|Schall)\b/i;

  // What one sentence says happened to the company, or null
  function reads(sentence, c, year) {
    if (!TRIGGER.test(sentence) || past(sentence, year)) return null;
    const whole = mark(sentence, c);
    if (!whole.was.length) return null;
    const marks = x => x.split(S).length - 1;
    let k = 0, next = 0;                                                      // which name each mark stands for
    const words = (x, from) => { let i = from; return x.replace(/\u00a7/g, () => whole.was[i++]).replace(/\s+/g, ' ').trim(); };
    for (const cl of clauses(whole.s)) {
      k = next; next += marks(cl);
      if (!cl.includes(S) || /\?["”’']?$/.test(cl)) continue;                // a question states nothing
      for (const r of RULES) for (const m of cl.matchAll(r.rx)) if (stands(r, m, cl, c, sentence)) return { category: r.category, label: r.label, matchedKeyword: words(m[0], k + marks(cl.slice(0, m.index))).slice(0, 160), said: words(cl, k) };
    }
    return null;
  }
  // the words fit - is it really this company, now, as a fact?
  function stands(r, m, cl, c, sentence) {
    const hit = m[0], obj = r.kind === 'o', at = m.index + hit.indexOf(S), before = cl.slice(0, obj ? m.index : at), after = cl.slice(at + 1), rest = cl.slice(m.index + hit.length);
    if (!obj && NOT_SUBJECT.test(before)) return false;
    if (/\b(?:if|when|unless|whether|before|until|could|should|would|might|may|reportedly|rumou?red|the\s+(?:day|moment|year|time))\b/i.test(before.slice(-45))) return false;
    if (SPEAKER.test(before) || SAID_BY.test(rest)) return false;
    if (MAYBE.test(obj ? hit : cl.slice(at + 1, m.index + hit.length))) return false;
    if (/\b(?:not|never|no\s+longer|denies|denied|avoids?|avoided|averts?|averted|dismiss(?:es|ed)|fears?|risks?)\b|n['’]t\b/i.test(hit)) return false;
    if (r.category === 'ma') {
      if (obj && /^['’]s\b/.test(after)) return false;                        // 'acquires Carvana's lot' is not Carvana
      if (obj && !/^\s+(?:buyout|acquisition|merger|take-?over)\b/i.test(after)      // 'acquires Sharp Transportation Systems' is not Sharp
        && /^\s+(?!(?:In|For|As|At|To|With|From|After|Amid|And|On|By|Over|Into|Despite|Unit|Stock|Shares|Stake|Deal)\b)[A-Z][a-z]+/.test(after)) return false;
      if (/\b(?:after|following|since|amid|before|ahead\s+of|despite|that|about|reasons?|questions?|how|why)\b|\b\d+\s+acquisition/i.test(obj ? hit : hit.slice(1)) || /^\s+\w+\s+since\b/i.test(rest)) return false;
      if (/\b(?:bitcoins?|BTC)\b/i.test(rest.slice(0, 50))) return false;
    }
    if (r.category === 'marketShock') {
      if (PERIOD.test(rest) || PERIOD.test(hit)) return false;                // '706% in a year' isn't today
      const pc = /^\s*(?:by\s+|over\s+|more\s+than\s+|as\s+much\s+as\s+|about\s+|nearly\s+|another\s+)*(\d[\d,]*(?:\.\d+)?)/i.exec(rest), pct = pc && +pc[1].replace(/,/g, '');
      if (pc && (pct < 5 || pct >= 100)) return false;                        // 'Surges 3.0%' is a move, not a shock; '706%' is no day's move
      if (/ed$/i.test(hit) && !/halted$/i.test(hit) && !pc && !/\b(?:today|(?:mon|tues|wednes|thurs|fri)day|overnight|after[- ]hours|pre-?market|this\s+(?:morning|afternoon))\b/i.test(rest)) return false;   // 'Bitcoin crashed, but …': when?
    }
    if (r.category === 'regulatory' && (AD.test(sentence) || (obj && VICTIM.test(after)))) return false;
    if (r.category === 'earnings' && BANKS.has(c.t) && /\b(?:outlook|forecasts?)\b/i.test(hit) && !/\b(?:full-year|annual|fiscal|its|revenue|profit|earnings)\b/i.test(hit)) return false;
    if (r.category === 'leadership' && /\b(?:former|ex)\b/i.test(hit)) return false;
    return true;
  }

  // Bankruptcy on file for the company, not older than 120 days before the story
  function onFile(rec, a) {
    if (!rec) return null;
    const d = Date.parse(rec.date || rec), t = msOf(a.datetime);
    return isFinite(d) && t != null && t - d > -3 * 864e5 && t - d < 120 * 864e5 ? new Date(d).toISOString().slice(0, 10) : null;
  }

  function event(a, o) {
    if (!a || !a.ticker) return null;
    const opt = o || {}, year = yearOf(a), c = company(a.ticker, opt.name), head = String(a.headline || '');
    const day = onFile(opt.bankrupt, a);
    if (day && new RegExp(`${BK}|\\bbankrupt\\b`, 'i').test(head + ' ' + (a.summary || ''))) return { category: 'bankruptcy', label: 'BANKRUPTCY', matchedKeyword: `bankruptcy filing on record, ${day}`, said: head };
    const r = reads(head, c, year);
    if (r) return r;
    // a move the headline puts in a period ('up 706% in a year') is that in the summary too
    const s1 = sentences(String(a.summary || '').replace(/^\s*(?:[A-Z][\w.]+\s)?(?:Investing\.com|\([^)]{2,20}\)|Key Takeaways:?)\s*(?:--?|–|—|:)?\s*/i, ''))[0];
    const e = s1 ? reads(s1, c, year) : null;
    return e && e.category === 'marketShock' && PERIOD.test(head) ? null : e;
  }

  const MIN_CAP = 10e9, MAX_HOURS = 6;
  function breaking(a, o) {
    if (!a || !a.marketCap || a.marketCap < MIN_CAP || a.timeCheck === 'old') return null;
    const t = msOf(a.datetime);
    if (t == null) return null;                                              // no time: it can't be called new
    if ((((o && o.now) || Date.now()) - t) / 3600000 > MAX_HOURS) return null;
    const e = event(a, o);
    return e ? Object.assign(e, { severity: a.marketCap >= 200e9 ? 'critical' : 'high' }) : null;
  }

  // ---------------- the 'legal / scandal' chip ----------------
  // The pipeline's topic is a word list too ('the story is far from settled'). The chip stays only when a legal word is used in
  // its legal sense, about now, and the sentence isn't about another company.
  const LEGAL = /\b(?:lawsuits?|sued|sues|class[- ]actions?|probe[ds]?|investigat(?:ion|ions|es|ed|ing)|subpoena\w*|fraud\w*|(?:SEC|DOJ|FTC)\s+(?:charge|sue|probe|settle|fine)\w*|antitrust|fined|penalt(?:y|ies)|settle(?:s|d|ments?)?|recall(?:s|ed)?|scandal\w*|whistleblower\w*|short[- ]sell(?:er|ers|ing)\s+report|data\s+breach(?:es)?|hack(?:ed|ers?)?|indict(?:ed|ment)|accounting\s+(?:irregularit\w+|errors?|restatement))\b/gi;
  const LAW = /\b(?:law|laws?uits?|suits?|sued?|court|judge|jury|claims?|litigation|charges?|SEC|DOJ|FTC|CFPB|patents?|plaintiffs?|class[- ]action|arbitration|talc|opioid|attorneys?|states?|regulators?|antitrust|allegations?|alleged|dispute|privacy|probe|case)\b|[$€£]\s?[\d.,]+/i;
  const MONEY_WORDS = /\b(?:stablecoins?|payments?|trading|clearing|workflows?|on-?chain|tokeni[sz]\w*|blockchain|crypto|futures|cross-border|remittance|T\+\d|USDC|cash-settled|prices?\s+settled|settled\s+(?:mixed|up|down|higher|lower|at|in))\b/i;
  function legalSense(word, before, after) {
    const w = word.toLowerCase(), near = before.slice(-60) + ' ' + after.slice(0, 60);
    if (/^settle[sd]?$/.test(w)) return LAW.test(after.slice(0, 50)) && !MONEY_WORDS.test(word + ' ' + after.slice(0, 20)) && !/^\s*(?:for\s+a|in\b|at\b|mixed|this|that)/i.test(after) && !/\b(?:far\s+from|not|to|one\s+thing\s+to|before)\s+$/i.test(before);
    if (/^settlement/.test(w)) return (LAW.test(near) || /^\s+(?:over|with)\b/i.test(after)) && !MONEY_WORDS.test(near);
    if (/^investigat/.test(w)) return !/\b(?:threat|agentic|autonomous|security|digital|alert|zero[- ]click)\s+$/i.test(before) && !/^\s*(?:capabilit|tool|workflow)/i.test(after);
    if (/^fraud/.test(w)) return !/^\s+(?:prevention|detection|protection|risk|solutions?|tools?|fighting|management|controls?|harder)/i.test(after) && !/\b(?:detect\w*|prevent\w*|fight\w*|stop\w*|reduc\w*|combat\w*|catch\w*|against|making)\s+(?:\w+\s+){0,2}$/i.test(before);
    if (/^recall/.test(w)) return !/\b(?:will|may|might|you|investors|can|i|we|as)\s+$/i.test(before) && !/^\s+(?:that|when|how)\b/i.test(after);
    if (/^penalt/.test(w)) return /\b(?:civil|criminal|fine|fined|regulator\w*|SEC|DOJ|court|million|billion)\b/i.test(near);
    if (/^probe/.test(w)) return !/\b(?:space|lunar|mars|ultrasound|test)\s+$/i.test(before);
    if (/^hack/.test(w)) return !/\b(?:protect\w*|defend\w*|guard\w*|against|from)\s+(?:\w+\s+){0,4}$/i.test(before);
    return true;
  }
  // the companies a sentence names, with where (rows = the book)
  let idx = { n: -1, map: null };
  function bookIndex(rows) {
    if (idx.n === rows.length && idx.map) return idx.map;
    const map = new Map();
    for (const r of rows) {
      if (!r || !r.ticker || !r.name || /ETF|Fund|Trust\b.*Shares/i.test(r.name)) continue;
      for (const f of nameForms(String(r.ticker).toUpperCase(), r.name)) {
        const first = (f.replace(/\\(.)/g, '$1').match(/[A-Za-z0-9À-ÿ]+/) || [''])[0].toLowerCase();
        if (first.length < 2) continue;
        if (!map.has(first)) map.set(first, []);
        map.get(first).push([String(r.ticker).toUpperCase(), f]);
      }
    }
    idx = { n: rows.length, map };
    return map;
  }
  function named(text, rows) {
    const map = bookIndex(rows), out = [], seen = new Set();
    for (const w of new Set((text.match(/[A-Za-z0-9À-ÿ]+/g) || []).map(x => x.toLowerCase()))) for (const [t, f] of map.get(w) || []) {
      if (seen.has(t + f)) continue; seen.add(t + f);
      for (const m of text.matchAll(new RegExp(`(?<![A-Za-z0-9&$])(?:${f})(?![A-Za-z0-9])`, 'g'))) if (asName(m[0])) out.push([t, m.index, m.index + m[0].length]);
    }
    return out;
  }
  const same = (a, b) => a === b || a.replace(/[.-].*$/, '') === b.replace(/[.-].*$/, '') || (/^GOOGL?$/.test(a) && /^GOOGL?$/.test(b));
  // Is the legal word (from .. to) this company's? Not when the sentence names only others, when another company stands between
  // the two ('BlackBerry jumped after Google said a hacker …'), or when it is about another's loss ('probe into the theft of Google's …')
  function itsOwn(s, from, to, t, rows) {
    const who = named(s, rows), own = who.filter(x => same(x[0], t));
    const others = who.filter(x => !same(x[0], t) && !own.some(y => y[1] <= x[1] && x[2] <= y[2]));
    if (!others.length) return true;
    if (!own.length) return false;
    if (others.some(x => x[1] >= to && x[1] - to < 45 && /\b(?:into|of|at|on)\b/i.test(s.slice(to, x[1])) && !own.some(y => y[1] >= to && y[1] < x[1]))) return false;
    const before = own.filter(y => y[2] <= from).pop();
    if (!before) return !others.some(x => x[2] <= from);
    return !others.some(x => x[1] >= before[2] && x[2] <= from && !/^\s*(?:,|and|&|,\s*and)\s*$/i.test(s.slice(before[2], x[1])));
  }
  function legal(a, o) {
    const opt = o || {}, rows = opt.rows || [], year = yearOf(a), t = String(a.ticker || '').toUpperCase();
    const list = [String(a.headline || '')].concat(sentences(a.summary || ''));
    for (const s of list) {
      if (past(s, year)) continue;
      LEGAL.lastIndex = 0;
      for (const m of s.matchAll(LEGAL)) {
        if (!legalSense(m[0], s.slice(0, m.index), s.slice(m.index + m[0].length))) continue;
        if (t && rows.length && !itsOwn(s, m.index, m.index + m[0].length, t, rows)) continue;
        return true;
      }
    }
    return false;
  }

  // ---------------- an analyst target the story only looks back at ----------------
  function target(t, a) {
    const q = String((t && t.quote) || '');
    if (!q) return null;
    if (past(q, yearOf(a))) return 'past';
    return /\b(?:withdrew|withdraws|withdrawn|suspend(?:s|ed)|pull(?:s|ed)|drop(?:s|ped)|remov(?:es|ed))\s+(?:its|their|his|her|the|a)?\s*(?:\S+\s+){0,2}?(?:price\s+target|target\s+price|price\s+objective)\b/i.test(q) ? 'withdrawn' : null;
  }

  g.NewsEvents = { breaking, event, legal, target, _company: company, _past: past, _clauses: clauses, _sentences: sentences };

  // ---------------- on the page: the banner and the News card ask here ----------------
  // app.js calls detectBreaking(article) for both. Its own word list is replaced, not edited, so this file merges in any order with
  // the open pull requests that raise app.js's build; the list can leave app.js with the next change there.
  if (typeof document === 'undefined') return;
  const book = () => { try { return (state.stockbook && state.stockbook.rows) || []; } catch (e) { return []; } };   // eslint-disable-line no-undef
  let waiting = false;
  function whenNamesAreIn() {                                                // the banner is first drawn from the saved news, before the book is in
    if (waiting) return;
    waiting = true;
    let n = 0;
    const id = setInterval(() => {
      if (book().length) { clearInterval(id); waiting = false; try { g.renderBreakingBanner(); } catch (e) {} } else if (++n > 90) clearInterval(id);
    }, 1000);
  }
  function about(a) {
    const t = a && a.ticker, o = {};
    try { const r = t && typeof g.getStockbookRow === 'function' ? g.getStockbookRow(t) : null; o.name = r && r.name; } catch (e) {}
    try { const r = t && g.Symbols && g.Symbols.record(t); o.bankrupt = r && r.bankrupt; } catch (e) {}
    return o;
  }
  g.detectBreaking = a => {
    if (a && a.marketCap >= MIN_CAP && !book().length) whenNamesAreIn();
    return breaking(a, about(a));
  };
  g.NewsEvents.isLegal = a => legal(a, { rows: book() });
})();
