/* Money Plan core: pure, deterministic logic (no DOM). Loaded by the page as a classic script
   (window.MP) and by the tests in Node (require). All money math lives here. */
(function (root) {
'use strict';
const MP = {};

/* ---------- dates and small helpers ---------- */
const pad = n => String(n).padStart(2, '0');
const D = s => Date.UTC(+s.slice(0, 4), +s.slice(5, 7) - 1, +s.slice(8, 10));
const iso = t => { const x = new Date(t); return `${x.getUTCFullYear()}-${pad(x.getUTCMonth() + 1)}-${pad(x.getUTCDate())}`; };
const addDays = (s, k) => iso(D(s) + k * 864e5);
const diffDays = (a, b) => Math.round((D(b) - D(a)) / 864e5);
const dim = (y, m) => new Date(Date.UTC(y, m, 0)).getUTCDate();
function addMonths(s, k, day) {
  let y = +s.slice(0, 4), m = +s.slice(5, 7) + k;
  while (m > 12) { m -= 12; y++; } while (m < 1) { m += 12; y--; }
  return `${y}-${pad(m)}-${pad(Math.min(day || +s.slice(8, 10), dim(y, m)))}`;
}
const addM = (ym, k) => addMonths(ym + '-01', k).slice(0, 7);
const ymOf = s => s.slice(0, 7);
const monthEnd = ym => `${ym}-${pad(dim(+ym.slice(0, 4), +ym.slice(5, 7)))}`;
const round2 = x => Math.round(x * 100) / 100;
const sum = (a, f = x => x) => a.reduce((s, x) => s + f(x), 0);
const median = a => { const b = [...a].sort((x, y) => x - y), n = b.length; return n ? (n % 2 ? b[(n - 1) / 2] : (b[n / 2 - 1] + b[n / 2]) / 2) : 0; };
let idc = 0;
const newId = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 7) + (idc++).toString(36);
function hash(str) { let h = 0x811c9dc5; for (let i = 0; i < str.length; i++) { h ^= str.charCodeAt(i); h = Math.imul(h, 0x01000193); } return (h >>> 0).toString(16).padStart(8, '0'); }
const fileHash = text => hash(text) + hash(text.length + '|' + text.slice(-2000));
/* translation: Hebrew text is the key; English comes from MP_EN (web/js/i18n.js) */
MP.lang = 'he';
const EN = (typeof root !== 'undefined' && root && root.MP_EN) || (typeof require === 'function' ? (() => { try { return require('./i18n.js'); } catch (e) { return {}; } })() : {});
const T = (s, p) => { let r = MP.lang === 'en' && EN[s] !== undefined ? EN[s] : s; if (p) r = r.replace(/\{(\w+)\}/g, (m, k) => p[k] !== undefined ? p[k] : m); return r; };
MP.T = T; MP.EN = EN; MP.addDays = (s, k) => addDays(s, k);
Object.assign(MP, { pad, addDays, diffDays, addMonths, addM, ymOf, monthEnd, round2, newId, hash, fileHash });

/* ---------- text: decoding, CSV, numbers, dates ---------- */
MP.decode = function (bytes) {
  let t;
  try { t = new TextDecoder('utf-8', { fatal: true }).decode(bytes); }
  catch (e) { try { t = new TextDecoder('windows-1255').decode(bytes); } catch (e2) { t = new TextDecoder('utf-8').decode(bytes); } }
  return t.replace(/^﻿/, '');
};
MP.parseCSV = function (txt) {
  txt = String(txt).replace(/^﻿/, '');
  const lines = txt.split(/\r?\n/), first = lines.find(l => l.trim()) || '';
  const del = [',', ';', '\t'].sort((a, b) => first.split(b).length - first.split(a).length)[0];
  const rows = []; let row = [], cell = '', q = false, line = 1, start = 1;
  for (let i = 0; i < txt.length; i++) {
    const ch = txt[i];
    if (q) { if (ch === '"') { if (txt[i + 1] === '"') { cell += '"'; i++; } else q = false; } else { if (ch === '\n') line++; cell += ch; } }
    else if (ch === '"' && cell.trim() === '') { cell = ''; q = true; }
    else if (ch === del) { row.push(cell); cell = ''; }
    else if (ch === '\n' || ch === '\r') { if (ch === '\r' && txt[i + 1] === '\n') i++; row.push(cell); row.line = start; rows.push(row); row = []; cell = ''; line++; start = line; }
    else cell += ch;
  }
  if (cell || row.length) { row.push(cell); row.line = start; rows.push(row); }
  return rows.map(r => { const o = r.map(c => c.trim()); o.line = r.line; return o; }).filter(r => r.some(c => c));
};
MP.num = function (s) {
  s = String(s ?? '').trim(); if (!s) return NaN;
  const neg = /^[-−–]|[-−–]$/.test(s.replace(/[₪$€\s]/g, '')) || /^\(.*\)$/.test(s);
  let t = s.replace(/[^\d.,]/g, ''); if (!/\d/.test(t)) return NaN;
  const lc = t.lastIndexOf(','), ld = t.lastIndexOf('.');
  if (lc > -1 && ld > -1) t = lc > ld ? t.replace(/\./g, '').replace(',', '.') : t.replace(/,/g, '');
  else if (lc > -1) t = (t.match(/,/g).length > 1 || t.length - lc - 1 === 3) ? t.replace(/,/g, '') : t.replace(',', '.');
  else if (ld > -1 && t.match(/\./g).length > 1) t = t.replace(/\./g, '');
  const v = parseFloat(t); return isNaN(v) ? NaN : neg ? -v : v;
};
const ymd = (y, m, d) => m >= 1 && m <= 12 && d >= 1 && d <= dim(y, m) && y > 1990 && y < 2100 ? `${y}-${pad(m)}-${pad(d)}` : null;
MP.pdate = function (s, fmt) {
  s = String(s || '').trim(); let m = s.match(/^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})/); if (m) return ymd(+m[1], +m[2], +m[3]);
  m = s.match(/^(\d{1,2})[-/.](\d{1,2})[-/.](\d{2,4})\b/);
  if (m) { const a = +m[1], b = +m[2]; let y = +m[3]; if (y < 100) y += 2000; return fmt === 'mdy' ? ymd(y, a, b) : ymd(y, b, a); }
  return null;
};
MP.normDesc = s => String(s || '').toLowerCase().replace(/["'״׳`]/g, '').replace(/[^\p{L}\p{N}]+/gu, ' ').replace(/\s+/g, ' ').trim();
MP.seriesKey = s => { const n = MP.normDesc(s), k = n.replace(/\d+/g, ' ').replace(/(^|\s)(תשלום|מתוך|זיכוי|החזר|refund|payment|of)(?=\s|$)/gi, ' ').replace(/\s+/g, ' ').trim(); return k || n; };
MP.normCur = function (s) {
  s = String(s || '').trim(); if (!s) return '';
  if (/₪|ש"?ח|ש״ח|שקל|\bils\b|\bnis\b/i.test(s)) return 'ILS';
  if (/\$|usd|דולר/i.test(s)) return 'USD';
  if (/€|eur|יורו/i.test(s)) return 'EUR';
  if (/£|gbp|ליש"?ט/i.test(s)) return 'GBP';
  return /^[A-Za-z]{3}$/.test(s) ? s.toUpperCase() : '';
};
MP.parseInst = function (s) {
  s = String(s || '');
  const m = s.match(/תשלום\s*(\d{1,2})\s*(?:מתוך|מ-|מ|\/|-|of)\s*(\d{1,2})/i) || s.match(/(\d{1,2})\s*מתוך\s*(\d{1,2})/) || s.match(/payment\s*(\d{1,2})\s*(?:of|\/)\s*(\d{1,2})/i);
  if (!m) return null; const k = +m[1], n = +m[2];
  return k >= 1 && n >= 2 && k <= n && n <= 72 ? { k, n } : null;
};

/* ---------- categories ---------- */
const CAT_OUT = ['דיור', 'משכנתא והלוואות', 'מזון וסופר', 'אוכל בחוץ', 'תחבורה ורכב', 'חשבונות ותקשורת', 'ביטוחים', 'בריאות', 'חינוך וילדים', 'מנויים', 'קניות', 'פנאי ונופש', 'עמלות וריבית', 'מיסים ואגרות', 'תרומות', 'משיכות מזומן', 'אחר'];
const CAT_IN = ['משכורת', 'שכירות נכנסת', 'קצבאות והחזרים', 'הכנסה אחרת'];
const CAT_NODETAIL = 'חיוב אשראי ללא פירוט';
const NEEDS = ['דיור', 'משכנתא והלוואות', 'מזון וסופר', 'תחבורה ורכב', 'חשבונות ותקשורת', 'ביטוחים', 'בריאות', 'חינוך וילדים', 'עמלות וריבית', 'מיסים ואגרות'];
const RE = {
  fee: /עמלה|עמלת|עמ'|דמי ניהול|דמי כרטיס|דמי חבר|\bfees?\b|ריבית חובה|ריבית על|ריבית משיכת|ריבית בגין|overdraft interest|interest charge|debit interest/i,
  cardFee: /דמי כרטיס|דמי חבר|card fee|annual fee/i,
  interest: /ריבית|interest/i,
  fxFee: /עמלת המרה|עמלת מט"?ח|עמלת חו"?ל|foreign (transaction|exchange) fee/i,
  cardPay: /ישראכרט|isracard|כאל|\bcal\b|מקס איט|max it|\bmax\b|מקס|לאומי קארד|אמריקן אקספרס|american express|\bamex\b|card payment|דיינרס|diners|כרטיסי אשראי|כרטיס אשראי|חיוב כרטיס|ויזה|visa|מסטרקארד|mastercard/i,
  transfer: /העברה|העב'|העברת|\btransfer\b|מחשבון|לחשבון/i,
  saving: /פיקדון|פקדון|חיסכון|חסכון|קופת גמל|קרן השתלמות|\bto savings\b|savings deposit|fixed deposit/i,
  standing: /הוראת קבע|standing order|הוראה קבע|הו"ק|הו״ק|הרשאה לחיוב|\bה\.ק\b|standing order|direct debit/i,
  refund: /זיכוי|החזר|\brefund\b|ביטול עסקה/i,
  sub: /netflix|spotify|disney|apple\.com|itunes|google (one|storage|play)|youtube|icloud|chatgpt|openai|anthropic|amazon prime|prime video|dropbox|adobe|microsoft 365|patreon|מנוי|yes ?plus|סלקום tv|partner tv|next tv/i
};
const KW = [
  ['עמלות וריבית', RE.fee],
  ['משכנתא והלוואות', /משכנתא|משכנתה|mortgage|הלוואה|הלוואת|הלואה|\bloan\b|החזר הלוואה/i],
  ['מיסים ואגרות', /national insurance|income tax|ביטוח לאומי|מס הכנסה|רשות המסים|מע"?מ|אגרה|אגרת|קנס|דו"?ח חניה|רשות האכיפה/i],
  ['ביטוחים', /ביטוח|insurance|הראל|מגדל|כלל ביטוח|הפניקס|מנורה|איילון|הכשרה|ביטוח ישיר|aig|שומרה/i],
  ['דיור', /שכירות|שכ"?ד|שכר דירה|ארנונה|ועד בית|עירייה|עיריית|מועצה מקומית|\brent\b|landlord|municipality|arnona|property tax/i],
  ['פנאי ונופש', /yes planet|יס פלאנט/i],
  ['חשבונות ותקשורת', /חברת החשמל|חשמל|תאגיד מים|מי |מים|סופרגז|אמישראגז|פזגז|גז|בזק|סלקום|פרטנר|פלאפון|הוט|\bhot\b|yes\b|גולן טלקום|012|019|רמי לוי תקשורת|אינטרנט|electric|internet|mobile|cellcom|partner|pelephone|bezeq|\bhot\b|golan|water/i],
  ['מנויים', RE.sub],
  ['מזון וסופר', /סופר|שופרסל|רמי לוי|יוחננוף|ויקטורי|מגה|אושר עד|טיב טעם|יינות ביתן|חצי חינם|קרפור|carrefour|am:?pm|מכולת|ירקות|פירות|מאפ|קצביה|supermarket|grocer|shufersal|rami levy|yochananof|victory|osher ad|tiv taam/i],
  ['אוכל בחוץ', /מסעדה|מסעדת|קפה|cafe|café|coffee|wolt|וולט|תן ביס|10bis|ארומה|מקדונלד|mcdonald|פיצה|pizza|בורגר|burger|גרג|לנדוור|שווארמה|פלאפל|סושי/i],
  ['תחבורה ורכב', /דלק|\bפז\b|סונול|דור אלון|delek|ten |yellow|רב.?קו|רכבת|אגד|דן |מוניות|גט |gett|uber|חניה|חניון|פנגו|סלופארק|cello|טסט|מוסך|כביש 6|צמיגים|fuel|parking|\bpaz\b|sonol|dor alon|garage/i],
  ['בריאות', /מכבי|כללית|מאוחדת|לאומית|סופר.?פארם|super.?pharm|בית מרקחת|pharm|רופא|שיניים|אופטיק|הולמס|holmes|ג'ים|gym|fitness|קופת חולים|maccabi|clalit|meuhedet|pharmacy/i],
  ['חינוך וילדים', /גן |גני|צהרון|בית ספר|בי"ס|חוג|אוניברסיט|מכללה|שכר לימוד|קייטנה|מטפלת|בייביסיטר|school|kindergarten|after-school|class\b|club\b|tuition|university/i],
  ['פנאי ונופש', /סינמה|cinema|יס פלאנט|yes planet|הופעה|כרטיסים|eventim|לאן|steam|playstation|xbox|נופש|מלון|hotel|booking|airbnb|אל על|elal|ryanair|wizz|תיאטרון|מוזיאון/i],
  ['קניות', /amazon|אמזון|aliexpress|עלי אקספרס|shein|temu|ikea|איקאה|זארה|zara|h&m|קסטרו|castro|fox|ksp|באג|אייבורי|טרמינל x|next|רהיט|הום סנטר|ace|מחסני חשמל|שקם אלקטריק|ebay|נעליים|furniture/i],
  ['תרומות', /תרומה|תרומות|עמותה|donation/i],
  ['משיכות מזומן', /משיכת מזומן|משיכה מכספומט|כספומט|\batm\b|מזומן/i]
];
const KW_IN = [
  ['משכורת', /משכורת|שכר עבודה|salary|payroll|wage/i],
  ['שכירות נכנסת', /שכ"?ד|שכר דירה|שכירות|\brent\b/i],
  ['קצבאות והחזרים', /national insurance|allowance|tax refund|ביטוח לאומי|קצבה|קצבת|מענק|החזר מס|מס הכנסה|רשות המסים|דמי לידה|אבטלה/i]
];
MP.CAT_OUT = CAT_OUT; MP.CAT_IN = CAT_IN; MP.CAT_NODETAIL = CAT_NODETAIL; MP.NEEDS = NEEDS; MP.RE = RE;
MP.guessCat = function (desc, amount, rules) {
  const key = MP.seriesKey(desc), dir = amount > 0 ? 'in' : 'out';
  if (rules && rules[dir + '|' + key]) return rules[dir + '|' + key];
  const s = String(desc || '');
  for (const [c, re] of (amount > 0 ? KW_IN : KW)) if (re.test(s)) return c;
  return amount > 0 ? 'הכנסה אחרת' : 'אחר';
};

/* ---------- state ---------- */
MP.ACC_TYPES = { bank: 'חשבון עו"ש', card: 'כרטיס אשראי', cash: 'מזומן', savings: 'חיסכון / פיקדון', invest: 'השקעות', property: 'נכס', loan: 'הלוואה', mortgage: 'משכנתא' };
const LIQUID = ['bank', 'cash'];
const ASSET = ['bank', 'cash', 'savings', 'invest', 'property'];
const DEBT = ['loan', 'mortgage'];
MP.newState = () => ({ v: 2, settings: { cur: 'ILS', fx: { USD: 0, EUR: 0 }, buffer: 0, goal: 0, planInc: 0, budgets: {}, subs: {} }, accounts: [], txns: [], imports: [], plans: [], rules: {}, actions: {}, deletedFps: [], conns: [], goals: [], scenarios: [] });
MP.addAccount = function (st, a) {
  const acc = { id: a.id || 'a' + newId(), name: a.name || 'חשבון', type: a.type || 'bank', cur: a.cur || 'ILS', balance: a.balance ?? null, balAsOf: a.balAsOf || null, balSrc: a.balSrc || null, billingDay: a.billingDay || null, payFrom: a.payFrom || null, last4: a.last4 || '' };
  st.accounts.push(acc); return acc;
};
const toMain = (st, amount, cur) => { const c = st.settings.cur; if (!cur || cur === c) return amount; const r = +st.settings.fx[cur]; return r > 0 ? amount * r : amount; };
MP.toMain = toMain;
MP.missingFx = st => [...new Set(st.txns.map(t => t.cur).filter(c => c && c !== st.settings.cur && !(+st.settings.fx[c] > 0)))];

/* ---------- file analysis and row building ---------- */
const HDR = [
  ['chargeDate', /תאריך חיוב|מועד חיוב|charge date|billing date|posting date/i],
  ['valueDate', /תאריך ערך|value date/i],
  ['date', /תאריך|date/i],
  ['balance', /יתרה|balance/i],
  ['origAmount', /סכום (ה)?עסקה|סכום מקורי|סכום העסקה המקורי|original amount|transaction amount/i],
  ['origCur', /מטבע (ה)?עסקה|מטבע מקור|original currency/i],
  ['chargeCur', /מטבע (ה)?חיוב|^מטבע$|^currency$/i],
  ['details', /פירוט נוסף|הערות|הערה|סוג עסקה|notes|additional|more info/i],
  ['debit', /^חובה|בחובה|^debit|withdraw|money out|paid out/i],
  ['credit', /^זכות|בזכות|^credit(?! card)|deposit|money in|paid in/i],
  ['amount', /סכום|amount|\bsum\b|₪|ש"ח|charge/i],
  ['desc', /תיאור|בית (ה)?עסק|פרטים|שם|הפעולה|description|merchant|payee|narrat|memo/i]
];
/* rows of an Excel sheet -> the same shape parseCSV gives: trimmed cells, Excel row number in .line, empty rows dropped */
MP.sheetRows = function (rows) {
  const out = [];
  (rows || []).forEach((r, i) => { const o = (r || []).map(c => String(c ?? '').trim()); let n = o.length; while (n && !o[n - 1]) n--; o.length = n; o.line = i + 1; if (n) out.push(o); });
  return out;
};
MP.analyze = function (text) { return MP.analyzeRows(MP.parseCSV(text)); };
MP.analyzeRows = function (rows) {
  if (rows.length < 2) return { error: T('לא נמצאו שורות בקובץ. ודא שזה קובץ CSV של תנועות.') };
  let h = -1, best = 0;
  for (let i = 0; i < Math.min(rows.length, 25); i++) {
    const c = rows[i].filter(x => x.length < 40 && HDR.some(([, re]) => re.test(x))).length;
    if (c > best && c >= 2) { best = c; h = i; }
  }
  const hasHdr = h >= 0;
  if (!hasHdr) {
    const lens = {}; for (const r of rows) lens[r.length] = (lens[r.length] || 0) + 1;
    const n = +Object.entries(lens).filter(([l]) => +l >= 3).sort((a, b) => b[1] - a[1])[0]?.[0] || rows[0].length;
    h = rows.findIndex(r => r.length === n);
  }
  const head = rows[h], n = Math.max(...rows.slice(h).map(r => r.length));
  const names = [...Array(n)].map((_, i) => hasHdr && head[i] ? head[i] : T('עמודה {n}', { n: i + 1 }));
  const body = (hasHdr ? rows.slice(h + 1) : rows.slice(h)).map(r => ({ cells: r, line: r.line }));
  const map = { date: -1, chargeDate: -1, desc: -1, details: -1, amount: -1, debit: -1, credit: -1, origAmount: -1, origCur: -1, chargeCur: -1, balance: -1 };
  if (hasHdr) {
    const used = new Set();
    for (const [k, re] of HDR) {
      const i = names.findIndex((c, j) => !used.has(j) && re.test(c));
      if (i > -1) { used.add(i); if (k !== 'valueDate') map[k] = i; }
    }
  }
  const sample = body.slice(0, 8).map(b => b.cells);
  if (map.date < 0) map.date = names.findIndex((_, i) => sample.length && sample.every(r => MP.pdate(r[i], 'dmy') || MP.pdate(r[i], 'mdy')));
  if (map.amount < 0 && map.debit < 0) for (let i = n - 1; i >= 0; i--) if (i !== map.date && i !== map.balance && sample.filter(r => !isNaN(MP.num(r[i]))).length >= Math.min(3, sample.length)) { map.amount = i; break; }
  if (map.desc < 0) map.desc = names.findIndex((_, i) => i !== map.date && i !== map.amount && sample.some(r => /[a-zא-ת]{3}/i.test(r[i] || '')));
  map.mode = map.debit > -1 && map.credit > -1 ? 'two' : 'one';
  if (map.mode === 'one' && map.amount < 0) map.amount = map.debit > -1 ? map.debit : map.credit;
  const kind = map.chargeDate > -1 || map.origAmount > -1 || names.some(c => /בית (ה)?עסק|merchant/i.test(c)) ? 'card' : 'bank';
  const negs = map.amount > -1 && body.some(b => MP.num(b.cells[map.amount]) < 0);
  map.sign = kind === 'card' ? 'plusout' : negs ? 'minus' : (map.mode === 'one' && map.amount === map.debit ? 'allout' : 'minus');
  let fmt = 'dmy';
  for (const b of body) { const m = String(b.cells[map.date] || '').match(/^(\d{1,2})[-/.](\d{1,2})[-/.]/); if (m) { if (+m[1] > 12) { fmt = 'dmy'; break; } if (+m[2] > 12) { fmt = 'mdy'; break; } } }
  map.dfmt = fmt; map.cur = 'ILS';
  return { names, body, map, kind, hasHdr };
};
MP.FIELDS = { date: 'תאריך (עסקה)', chargeDate: 'תאריך חיוב', desc: 'תיאור / בית עסק', details: 'פירוט נוסף', amount: 'סכום', debit: 'עמודת חובה (יוצא)', credit: 'עמודת זכות (נכנס)', origAmount: 'סכום עסקה מקורי', origCur: 'מטבע עסקה מקורי', chargeCur: 'מטבע חיוב', balance: 'יתרה' };
MP.buildRows = function (an, map) {
  const rows = [], errors = []; let skipped = 0;
  for (const { cells, line } of an.body) {
    const get = i => i >= 0 ? String(cells[i] ?? '').trim() : '';
    const all = cells.join(' ');
    const rawDate = get(map.date), d = MP.pdate(rawDate, map.dfmt);
    if (!d) {
      if (/סה"?כ|סה״כ|total|סך הכל|יתרה (לסוף|בסוף)|יתרת פתיחה/i.test(all) || cells.filter(Boolean).length <= 1) { skipped++; continue; }
      errors.push({ line, msg: T('תאריך לא תקין בעמודה "{col}": "{v}"', { col: an.names[map.date] || '—', v: rawDate || T('ריק') }) }); continue;
    }
    let a = NaN, rawAmt = '';
    if (map.mode === 'two') {
      const o = MP.num(get(map.debit)), i = MP.num(get(map.credit)); rawAmt = get(map.debit) + get(map.credit);
      if (o && !isNaN(o)) a = -Math.abs(o); else if (i && !isNaN(i)) a = Math.abs(i);
      else if ((o === 0 || isNaN(o)) && (i === 0 || isNaN(i)) && (get(map.debit) || get(map.credit))) a = 0;
    } else {
      rawAmt = get(map.amount); a = MP.num(rawAmt);
      if (map.sign === 'plusout') a = -a; else if (map.sign === 'allout') a = -Math.abs(a); else if (map.sign === 'allin') a = Math.abs(a);
    }
    if (!isFinite(a)) { errors.push({ line, msg: T('סכום חסר או לא תקין: "{v}"', { v: rawAmt || T('ריק') }) }); continue; }
    if (a === 0) { skipped++; continue; }
    const cd = map.chargeDate >= 0 ? MP.pdate(get(map.chargeDate), map.dfmt) : null;
    const oa = map.origAmount >= 0 ? Math.abs(MP.num(get(map.origAmount))) : NaN;
    const oc = map.origCur >= 0 ? MP.normCur(get(map.origCur)) : '';
    const cur = map.chargeCur >= 0 ? (MP.normCur(get(map.chargeCur)) || map.cur) : map.cur;
    const bal = map.balance >= 0 ? MP.num(get(map.balance)) : NaN;
    rows.push({ line, date: d, chargeDate: cd, desc: (get(map.desc) || '(ללא תיאור)').slice(0, 160), details: get(map.details).slice(0, 160), amount: round2(a), cur, origAmount: isFinite(oa) && oa ? round2(oa) : null, origCur: oc || null, balance: isFinite(bal) ? round2(bal) : null });
  }
  return { rows, errors, skipped };
};
/* ---------- a budget someone already made in Excel: a list of categories with monthly amounts ---------- */
const MONTH_RE = [/^(ינו|jan)/i, /^(פבר|feb)/i, /^(מרץ|מרס|mar)/i, /^(אפר|apr)/i, /^(מאי|may)/i, /^(יונ|jun)/i, /^(יול|jul)/i, /^(אוג|aug)/i, /^(ספט|sep)/i, /^(אוק|oct)/i, /^(נוב|nov)/i, /^(דצמ|dec)/i];
const isMonthHdr = s => { s = String(s || '').trim(); return MONTH_RE.some(r => r.test(s)) || /^(0?[1-9]|1[0-2])[-/.](\d{2}|\d{4})$/.test(s) || /^\d{4}[-/.](0?[1-9]|1[0-2])$/.test(s) || /^\d{1,2}[-/.]\d{1,2}[-/.]\d{2,4}$/.test(s) || /^חודש \d{1,2}$|^month \d{1,2}$/i.test(s); };
const B_TOT = /סה"?כ|סה״כ|סך הכל|סך הכול|סיכום|יתרה|נשאר|מאזן|הפרש|(^|\s)(total|totals|sum|balance|net|left|remaining)(\s|$)/i;
const B_AVG = /ממוצע|average|(^|\s)avg/i;
const B_PLAN = /תקציב|מתוכנן|תכנון|צפוי|חודשי|סכום|עלות|budget|planned|plan(\s|$)|monthly|amount|cost/i;
const B_YEAR = /שנתי|לשנה|annual|yearly|per year/i;
const B_ACT = /בפועל|ביצוע|actual|spent/i;
const B_IN = /^(הכנסות|הכנסה|income|incomes|revenue)(\s|$|:)/i;
const B_OUT = /^(הוצאות|הוצאה|expenses?|outgoings|spending)(\s|$|:)/i;
const B_SAVE = /חיסכון|חסכון|חסכונות|פיקדון|פקדון|קרן השתלמות|קופת גמל|(^|\s)savings?(\s|$)|investments?/i;
const W = s => new RegExp('(^|[^\\p{L}])(' + s + ')', 'iu');
const BUD_KW = [
  ['ביטוחים', W('ביטוח|insurance')],
  ['אוכל בחוץ', W('מסעד|אוכל בחוץ|משלוחי אוכל|משלוחים|בתי קפה|take ?away|eating out|restaurants?|dining')],
  ['מזון וסופר', W('מזון|אוכל|מכולת|סופר|קניות לבית|קניות בסופר|ירקות|groceries|grocery|food')],
  ['משכנתא והלוואות', W('משכנת|הלווא|הלוא|mortgage|loans?')],
  ['דיור', W('דיור|דירה|שכר דירה|שכ"?ד|שכירות|ארנונה|ועד בית|rent|housing|home')],
  ['תחבורה ורכב', W('רכב|דלק|תחבורה|נסיעות|אוטובוס|רכבת|ליסינג|חניה|טסט|car|fuel|gas|transport|commute|parking')],
  ['חשבונות ותקשורת', W('חשמל|מים|גז|טלפון|סלולר|פלאפון|אינטרנט|תקשורת|טלוויזיה|כבלים|חשבונות|utilities|phone|mobile|electric|electricity|water|internet|tv')],
  ['בריאות', W('בריאות|תרופות|רופא|שיניים|קופת חולים|קופ"ח|משקפיים|health|medical|doctor|dental|pharmacy')],
  ['חינוך וילדים', W('ילדים|ילד|גן|גנים|צהרון|חוגים|חוג|חינוך|לימודים|בית ספר|שכר לימוד|בייביסיטר|מטפלת|kids|children|school|education|childcare|tuition')],
  ['מנויים', W('מנוי|מנויים|נטפליקס|ספוטיפיי|subscriptions?|netflix|spotify')],
  ['קניות', W('ביגוד|הלבשה|נעליים|קניות|ריהוט|מתנות|clothing|clothes|shopping|gifts')],
  ['פנאי ונופש', W('פנאי|בילוי|בילויים|חופש|חופשה|חופשות|נופש|טיול|טיולים|ספורט|כושר|leisure|vacation|holiday|travel|entertainment|fun|hobb')],
  ['תרומות', W('תרומ|צדקה|מעשר|donation|charity')],
  ['מיסים ואגרות', W('מס|מיסים|מסים|אגרה|אגרות|taxes|tax')],
  ['עמלות וריבית', W('עמלה|עמלות|ריבית|bank fees?|interest')],
  ['משיכות מזומן', W('מזומן|cash')]
];
MP.budgetCat = function (text) {
  const s = String(text || '').trim(), n = MP.normDesc(s);
  for (const c of CAT_OUT) if (MP.normDesc(c) === n || (EN[c] && MP.normDesc(EN[c]) === n)) return c;
  for (const [c, re] of BUD_KW) if (re.test(s)) return c;
  return MP.guessCat(s, -1);
};
/* rows: parseCSV/sheetRows output. o: { col: column index or 'months', scale: 1 or 12 } to override the guess */
MP.analyzeBudget = function (rows, o) {
  o = o || {};
  rows = (rows || []).slice(0, 2000);
  if (rows.length < 2) return { error: T('לא נמצאו שורות בקובץ.') };
  const n = Math.min(60, Math.max(...rows.map(r => r.length)));
  const isNum = x => x !== '' && x !== undefined && isFinite(MP.num(x)) && !MP.pdate(x, 'dmy') && !/[a-zא-ת]{2}/i.test(x);
  const isTxt = x => /\p{L}{2}/u.test(String(x || '')) && !isNum(x);
  const TYPE_IN = /^(הכנסה|הכנסות|income|in)$/i, TYPE_OUT = /^(הוצאה|הוצאות|expenses?|out)$/i;
  let typeCol = -1;
  for (let c = 0; c < n && typeCol < 0; c++) { const v = rows.map(r => r[c]).filter(Boolean); if (v.length >= 2 && v.filter(x => TYPE_IN.test(x) || TYPE_OUT.test(x)).length >= v.length * .6) typeCol = c; }
  const txt = [...Array(n)].map((_, c) => c === typeCol ? -1 : rows.filter(r => isTxt(r[c])).length);
  const labelCol = txt.indexOf(Math.max(...txt));
  if (labelCol < 0 || txt[labelCol] < 2) return { error: T('לא נמצאה עמודה עם שמות של קטגוריות.') };
  const labeled = rows.filter(r => isTxt(r[labelCol]));
  const numCols = [];
  for (let c = 0; c < n; c++) if (c !== labelCol && c !== typeCol && labeled.filter(r => isNum(r[c])).length >= Math.max(2, labeled.length * .25)) numCols.push(c);
  if (!numCols.length) return { error: T('לא נמצאה עמודה עם סכומים.') };
  /* header row: the first row whose amount columns hold words (month names, "budget", ...) */
  let h = rows.findIndex(r => numCols.filter(c => r[c] && !isNum(r[c])).length >= Math.max(1, Math.ceil(numCols.length / 2)));
  const firstData = rows.findIndex(r => isTxt(r[labelCol]) && numCols.some(c => isNum(r[c])));
  if (h > firstData) h = -1;
  const names = [...Array(n)].map((_, c) => (h >= 0 && rows[h][c]) || T('עמודה {n}', { n: c + 1 }));
  const cols = numCols.map(c => { const nm = h >= 0 ? rows[h][c] || '' : ''; return { i: c, name: names[c], kind: isMonthHdr(nm) ? 'month' : B_TOT.test(nm) ? 'total' : B_AVG.test(nm) ? 'avg' : B_ACT.test(nm) ? 'actual' : B_YEAR.test(nm) ? 'year' : B_PLAN.test(nm) ? 'plan' : '' }; });
  const months = cols.filter(c => c.kind === 'month');
  let col = o.col, guess;
  if (col === undefined || (col !== 'months' && !cols.some(c => c.i === col)) || (col === 'months' && months.length < 2)) {
    const pick = k => cols.find(c => c.kind === k);
    guess = pick('avg') || (months.length >= 2 ? null : pick('plan') || pick('year') || cols.find(c => !['total', 'actual'].includes(c.kind)) || cols[0]);
    col = guess ? guess.i : 'months';
  }
  const chosen = cols.find(c => c.i === col);
  const scale = o.scale === 1 || o.scale === 12 ? o.scale : chosen && chosen.kind === 'year' ? 12 : 1;
  const valOf = r => {
    if (col === 'months') { const v = months.map(c => MP.num(r[c.i])).filter(x => isFinite(x) && x); return v.length ? sum(v) / v.length : NaN; }
    return isNum(r[col]) ? MP.num(r[col]) / scale : NaN;
  };
  const start = h >= 0 ? h + 1 : 0, body = rows.slice(start);
  const vals = body.map(valOf).filter(x => isFinite(x) && x);
  const mixed = vals.some(x => x < 0) && vals.some(x => x > 0);
  const items = []; let sec = '';
  for (const r of body) {
    const label = String(r[labelCol] || '').trim();
    const all = r.filter((x, c) => c !== typeCol && isTxt(x)).join(' ');
    const hasNum = numCols.some(c => isNum(r[c]));
    if (!label) continue;
    if ((B_IN.test(label) || B_OUT.test(label) || /^(חיסכון|חסכון|חסכונות|savings?)(\s|$|:)/i.test(label)) && (!hasNum || label.split(/\s+/).length === 1)) { sec = B_IN.test(label) ? 'in' : B_OUT.test(label) ? 'out' : 'save'; continue; }
    if (!hasNum || B_TOT.test(label)) continue;
    const v = valOf(r); if (!isFinite(v) || !v) continue;
    let dir = typeCol >= 0 && r[typeCol] ? (TYPE_IN.test(r[typeCol]) ? 'in' : 'out') : sec || (mixed ? (v > 0 ? 'in' : 'out') : '');
    if (dir !== 'in' && B_SAVE.test(all)) dir = 'save';
    if (!dir) dir = MP.guessCat(all, 1) !== 'הכנסה אחרת' ? 'in' : 'out';
    items.push({ line: r.line, label: label.slice(0, 120), amount: round2(Math.abs(v)), dir, cat: dir === 'in' ? MP.guessCat(all, 1) : MP.budgetCat(all), on: true });
  }
  if (!items.length) return { error: T('לא נמצאו שורות עם קטגוריה וסכום.') };
  return { names, cols, months: months.length, col, scale, labelCol, items };
};
/* puts the chosen rows into the app: expenses -> monthly budget per category, savings -> monthly saving goal, income -> planned income */
MP.applyBudget = function (st, items) {
  const b = {}, r = { cats: 0, out: 0, inc: 0, save: 0 };
  for (const it of items || []) {
    if (!it.on || !(it.amount > 0)) continue;
    if (it.dir === 'in') r.inc += it.amount;
    else if (it.dir === 'save') r.save += it.amount;
    else { const c = CAT_OUT.includes(it.cat) ? it.cat : 'אחר'; b[c] = round2((b[c] || 0) + it.amount); r.out += it.amount; }
  }
  st.settings.budgets = { ...st.settings.budgets, ...b };
  if (r.save > 0) st.settings.goal = round2(r.save);
  if (r.inc > 0) st.settings.planInc = round2(r.inc);
  r.cats = Object.keys(b).length; r.out = round2(r.out); r.inc = round2(r.inc); r.save = round2(r.save);
  return r;
};
function billingDayOf(st, acc) {
  const days = {}; for (const t of st.txns) if (t.acc === acc.id && t.chargeDate && !t.chargeEst) days[+t.chargeDate.slice(8)] = (days[+t.chargeDate.slice(8)] || 0) + 1;
  const best = Object.entries(days).sort((a, b) => b[1] - a[1])[0];
  return best ? +best[0] : (acc.billingDay || 10);
}
/* the card bill that a purchase on date d is charged in: billing day of the following month */
const chargeFor = (d, bd) => addMonths(ymOf(d) + '-01', 1, bd);
MP.billingDayOf = billingDayOf;

MP.importRows = function (st, accId, an, map, fileName, text, now) {
  const res = MP.buildRows(an, map);
  const out = importBuilt(st, accId, res, fileName, fileHash(text), now);
  out.raw = { names: an.names, rows: an.body.map(b => b.cells) };
  return out;
};
/* shared by file import and bank sync: rows already built ({date, desc, amount, cur, ...}) */
function importBuilt(st, accId, res, fileName, fh, now, extra) {
  const acc = st.accounts.find(a => a.id === accId); if (!acc) throw new Error('no account');
  now = now || new Date().toISOString();
  const prev = st.imports.find(i => i.acc === accId && i.hash === fh);
  const have = new Set(st.txns.filter(t => t.acc === accId).map(t => t.fp)), del = new Set(st.deletedFps);
  const occ = {}, added = []; let dup = 0;
  const impId = 'i' + newId(), bd = acc.type === 'card' ? billingDayOf(st, acc) : 0;
  for (const r of res.rows) {
    const inst = r.inst || MP.parseInst(r.details + ' ' + r.desc);
    const base = [accId, r.date, r.amount.toFixed(2), MP.normDesc(r.desc), inst ? inst.k + '/' + inst.n : ''].join('|');
    const k = occ[base] = (occ[base] || 0) + 1, fp = hash(base) + '#' + k;
    if (have.has(fp) || del.has(fp)) { dup++; continue; }
    const t = { id: 't' + newId(), acc: accId, fp, imp: impId, line: r.line, added: now, date: r.date, desc: r.desc, amount: r.amount, cur: r.cur };
    if (r.details) t.details = r.details;
    if (acc.type === 'card') { t.chargeDate = r.chargeDate || chargeFor(r.date, bd); if (!r.chargeDate) t.chargeEst = true; }
    if (r.origAmount && r.origCur && r.origCur !== r.cur) { t.origAmount = r.origAmount; t.origCur = r.origCur; }
    if (inst) { t.inst = inst; if (r.origAmount && (!r.origCur || r.origCur === r.cur)) t.instTotal = r.origAmount; }
    st.txns.push(t); added.push(t); have.add(fp);
  }
  const withBal = res.rows.filter(r => r.balance !== null);
  if (withBal.length) {
    const desc = res.rows.length > 1 && res.rows[0].date > res.rows[res.rows.length - 1].date;
    const maxD = withBal.reduce((m, r) => r.date > m ? r.date : m, '');
    const same = withBal.filter(r => r.date === maxD), pick = desc ? same[0] : same[same.length - 1];
    if (!acc.balAsOf || maxD >= acc.balAsOf || !['file', 'sync'].includes(acc.balSrc)) { acc.balance = pick.balance; acc.balAsOf = maxD; acc.balSrc = 'file'; }
  }
  const imp = { id: impId, acc: accId, file: fileName, hash: fh, at: now, rows: res.rows.length, added: added.length, dup, errors: res.errors.length, skipped: res.skipped, ...(extra || {}) };
  st.imports.push(imp);
  MP.reconcile(st);
  return { imp, added, dup, errors: res.errors, skipped: res.skipped, sameFile: prev || null, review: added.filter(t => t.review).length };
}

/* ---------- automatic bank sync (Windows program only; the scraping runs in the desktop app) ---------- */
/* Banks and card companies supported by the open-source israeli-bank-scrapers library. Login fields are
   the library's own names; labels go through T(). Credentials never enter the page's saved data. */
MP.BANKS = {
  hapoalim: { he: 'בנק הפועלים', en: 'Bank Hapoalim', kind: 'bank', fields: ['userCode', 'password'] },
  leumi: { he: 'בנק לאומי', en: 'Bank Leumi', kind: 'bank', fields: ['username', 'password'] },
  mizrahi: { he: 'בנק מזרחי טפחות', en: 'Mizrahi Tefahot Bank', kind: 'bank', fields: ['username', 'password'] },
  discount: { he: 'בנק דיסקונט', en: 'Discount Bank', kind: 'bank', fields: ['id', 'password', 'num'] },
  mercantile: { he: 'בנק מרכנתיל', en: 'Mercantile Bank', kind: 'bank', fields: ['id', 'password', 'num'] },
  beinleumi: { he: 'הבנק הבינלאומי', en: 'First International Bank', kind: 'bank', fields: ['username', 'password'] },
  otsarHahayal: { he: 'בנק אוצר החייל', en: 'Bank Otsar Hahayal', kind: 'bank', fields: ['username', 'password'] },
  massad: { he: 'בנק מסד', en: 'Bank Massad', kind: 'bank', fields: ['username', 'password'] },
  yahav: { he: 'בנק יהב', en: 'Bank Yahav', kind: 'bank', fields: ['username', 'nationalID', 'password'] },
  union: { he: 'בנק איגוד', en: 'Union Bank', kind: 'bank', fields: ['username', 'password'] },
  pagi: { he: 'בנק פאג"י', en: 'Bank Pagi', kind: 'bank', fields: ['username', 'password'] },
  oneZero: { he: 'וואן זירו', en: 'One Zero', kind: 'bank', fields: ['email', 'password', 'phoneNumber'], otp: true },
  max: { he: 'מקס', en: 'Max', kind: 'card', fields: ['username', 'password'] },
  visaCal: { he: 'כאל (ויזה כאל)', en: 'Visa Cal', kind: 'card', fields: ['username', 'password'] },
  isracard: { he: 'ישראכרט', en: 'Isracard', kind: 'card', fields: ['id', 'card6Digits', 'password'] },
  amex: { he: 'אמריקן אקספרס', en: 'American Express', kind: 'card', fields: ['id', 'card6Digits', 'password'] },
  beyahadBishvilha: { he: 'ביחד בשבילך', en: 'Beyahad Bishvilha', kind: 'card', fields: ['id', 'password'] },
  behatsdaa: { he: 'בהצדעה', en: 'Behatsdaa', kind: 'card', fields: ['id', 'password'] }
};
MP.BANK_FIELDS = { userCode: 'קוד משתמש', username: 'שם משתמש', password: 'סיסמה', id: 'תעודת זהות', num: 'קוד מזהה', card6Digits: '6 הספרות האחרונות של הכרטיס', nationalID: 'תעודת זהות', email: 'אימייל', phoneNumber: 'מספר טלפון נייד' };
MP.bankName = c => { const b = MP.BANKS[c]; return b ? (MP.lang === 'en' ? b.en : b.he) : c; };
/* an ISO time from the bank (UTC) as the calendar day in Israel */
const IL_FMT = (() => { try { return new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Jerusalem', year: 'numeric', month: '2-digit', day: '2-digit' }); } catch (e) { return null; } })();
MP.ilDate = function (s) {
  if (!s) return null; s = String(s);
  if (/^\d{4}-\d\d-\d\d$/.test(s)) return s;
  const t = Date.parse(s); if (isNaN(t)) return null;
  return IL_FMT ? IL_FMT.format(new Date(t)) : iso(t);
};
/* transactions from the library -> the same rows a file import builds. Pending rows are left for a later sync. */
MP.syncRows = function (txns, accType, accCur) {
  const rows = [], errors = []; let skipped = 0, pending = 0;
  (txns || []).forEach((t, i) => {
    const line = i + 1;
    if (t.status === 'pending') { pending++; return; }
    const date = MP.ilDate(t.date);
    if (!date) { errors.push({ line, msg: T('תאריך לא תקין: "{v}"', { v: String(t.date || T('ריק')) }) }); return; }
    let a = Number(t.chargedAmount);
    if (!isFinite(a) || t.chargedAmount === null || t.chargedAmount === undefined) a = Number(t.originalAmount);
    if (!isFinite(a)) { errors.push({ line, msg: T('סכום חסר או לא תקין: "{v}"', { v: String(t.chargedAmount ?? T('ריק')) }) }); return; }
    if (round2(a) === 0) { skipped++; return; }
    const cur = MP.normCur(t.chargedCurrency) || accCur || 'ILS';
    const oc = MP.normCur(t.originalCurrency), oa = Math.abs(Number(t.originalAmount));
    const n = t.installments && +t.installments.total, k = t.installments && +t.installments.number;
    rows.push({
      line, date, chargeDate: accType === 'card' ? MP.ilDate(t.processedDate) : null,
      desc: (String(t.description || '').trim() || '(ללא תיאור)').slice(0, 160), details: String(t.memo || '').trim().slice(0, 160),
      amount: round2(a), cur, origAmount: isFinite(oa) && oa ? round2(oa) : null, origCur: oc || null, balance: null,
      inst: n >= 2 && k >= 1 && k <= n && n <= 72 ? { k, n } : null
    });
  });
  return { rows, errors, skipped, pending };
};
/* the Money Plan account for one account the bank returned: kept from earlier syncs, else the account the person
   chose when connecting, else a new account */
MP.syncAccountFor = function (st, conn, sa) {
  conn.accMap = conn.accMap || {};
  const key = String(sa.accountNumber || '?'), num = key.replace(/\D/g, '');
  let id = conn.accMap[key];
  if (!id || !st.accounts.some(a => a.id === id)) {
    const used = new Set(Object.values(conn.accMap));
    if (conn.target && !used.has(conn.target) && st.accounts.some(a => a.id === conn.target)) id = conn.target;
    else id = MP.addAccount(st, { name: (conn.name || MP.bankName(conn.company)) + (num ? ' ' + num.slice(-4) : ''), type: (MP.BANKS[conn.company] || {}).kind || 'bank', cur: MP.normCur(sa.currency) || st.settings.cur, last4: num.slice(-4) }).id;
    conn.accMap[key] = id;
  }
  const acc = st.accounts.find(a => a.id === id);
  acc.sync = conn.id;
  if (acc.type === 'card' && !acc.payFrom) { const b = st.accounts.filter(a => a.type === 'bank'); if (b.length === 1) acc.payFrom = b[0].id; }
  return acc;
};
/* put one sync result into the data: same fingerprints and duplicate rules as a file import */
MP.applySync = function (st, conn, result, now, today) {
  now = now || new Date().toISOString(); today = today || MP.ilDate(now);
  const out = { accounts: [], added: 0, dup: 0, pending: 0, errors: 0, review: 0 };
  for (const sa of (result && result.accounts) || []) {
    const has = (sa.txns || []).length, bal = typeof sa.balance === 'number' && isFinite(sa.balance);
    if (!has && !bal && !(conn.accMap || {})[String(sa.accountNumber || '?')]) continue;
    const acc = MP.syncAccountFor(st, conn, sa);
    const res = MP.syncRows(sa.txns, acc.type, acc.cur);
    const r = importBuilt(st, acc.id, res, T('סנכרון: {b}', { b: MP.bankName(conn.company) }), 'sync' + hash(now + acc.id), now, { sync: conn.id, pending: res.pending });
    if (bal && acc.type !== 'card') { acc.balance = round2(sa.balance); acc.balAsOf = today; acc.balSrc = 'sync'; }
    out.accounts.push({ acc: acc.id, added: r.added.length, dup: r.dup, pending: res.pending, errors: res.errors.length });
    out.added += r.added.length; out.dup += r.dup; out.pending += res.pending; out.errors += res.errors.length; out.review += r.review;
  }
  conn.lastSync = now; conn.lastOk = now; conn.lastError = null;
  MP.reconcile(st);
  return out;
};
/* how far back to ask the bank: a little overlap with the last good sync, or the months chosen when connecting */
MP.syncStart = function (conn, today) {
  if (conn.lastOk) return addDays(MP.ilDate(conn.lastOk), -14);
  return addMonths(today, -(conn.months || 3));
};

/* ---------- manual entry, edits, reviews ---------- */
MP.addManual = function (st, e, now) {
  const acc = st.accounts.find(a => a.id === e.acc); if (!acc) throw new Error('no account');
  now = now || new Date().toISOString();
  if (e.n > 1) {
    const p = { id: 'p' + newId(), acc: acc.id, desc: e.desc || e.cat, date: e.date, n: e.n, total: round2(Math.abs(e.amount)), cur: e.cur || acc.cur, cat: e.cat, manual: true, added: now };
    st.plans.push(p); MP.reconcile(st); return p;
  }
  const t = { id: 't' + newId(), acc: acc.id, fp: 'm' + newId(), added: now, date: e.date, desc: e.desc || e.cat, amount: round2(e.amount), cur: e.cur || acc.cur, cat: e.cat, catUser: true };
  if (e.rec) t.rec = true;
  if (acc.type === 'card') { t.chargeDate = chargeFor(e.date, billingDayOf(st, acc)); t.chargeEst = true; }
  st.txns.push(t); MP.reconcile(st); return t;
};
MP.setCategory = function (st, id, cat, all) {
  const t = st.txns.find(x => x.id === id), p = !t && st.plans.find(x => x.id === id);
  if (p) { p.cat = cat; MP.reconcile(st); return; }
  const pl = t && t.plan ? st.txns.filter(x => x.plan === t.plan) : [t];
  for (const x of pl) { x.cat = cat; x.catUser = true; }
  if (all && t) st.rules[(t.amount > 0 && t.kind !== 'refund' ? 'in' : 'out') + '|' + MP.seriesKey(t.desc)] = cat;
  if (all && t) for (const x of st.txns) if (x !== t && MP.seriesKey(x.desc) === MP.seriesKey(t.desc) && Math.sign(x.amount) === Math.sign(t.amount)) delete x.catUser;
  MP.reconcile(st);
};
MP.deleteTxn = function (st, id) {
  const i = st.txns.findIndex(t => t.id === id);
  if (i > -1) { const [t] = st.txns.splice(i, 1); if (t.imp) st.deletedFps.push(t.fp); MP.reconcile(st); return t; }
  const j = st.plans.findIndex(p => p.id === id); if (j > -1) { const [p] = st.plans.splice(j, 1); MP.reconcile(st); return p; }
  return null;
};
MP.resolve = function (st, id, type, val) {
  const t = st.txns.find(x => x.id === id); if (!t) return;
  if (type === 'dup' && val === 'delete') { MP.deleteTxn(st, id); return; }
  t.resolved = { ...(t.resolved || {}), [type]: val }; MP.reconcile(st);
};

/* ---------- reconcile: derive kinds, links, plans, series, reviews (idempotent) ---------- */
MP.reconcile = function (st) {
  const A = Object.fromEntries(st.accounts.map(a => [a.id, a])), TX = st.txns;
  const typ = t => (A[t.acc] || {}).type;
  for (const t of TX) {
    t.kind = 'normal'; delete t.link; delete t.review; delete t.series; delete t.plan; delete t.paidBy;
    if (!t.catUser) t.cat = MP.guessCat(t.desc + ' ' + (t.details || ''), t.amount, st.rules);
  }
  const R = t => t.resolved || {};
  /* 1. installments -> plans */
  const plans = {};
  for (const t of TX) if (t.inst && t.amount < 0) {
    const key = t.acc + '|' + MP.seriesKey(t.desc) + '|' + t.date + '|' + t.inst.n;
    const p = plans[key] || (plans[key] = { id: 'p' + hash(key), acc: t.acc, desc: t.desc, date: t.date, n: t.inst.n, monthly: -t.amount, total: null, cur: t.cur, rows: {}, cat: t.cat });
    p.rows[t.inst.k] = t; t.kind = 'installment'; t.plan = p.id; if (t.instTotal) p.total = t.instTotal; if (t.catUser) p.cat = t.cat;
  }
  const out = [];
  for (const mp of st.plans) {
    const m = Object.values(plans).find(p => !p.merged && p.acc === mp.acc && p.n === mp.n && Math.abs(diffDays(p.date, mp.date)) <= 3 && Math.abs((p.total || p.monthly * p.n) - mp.total) <= mp.n);
    const P = { ...mp, rows: {}, monthly: round2(mp.total / mp.n) };
    if (m) { m.merged = true; P.rows = m.rows; P.monthly = m.monthly; for (const r of Object.values(m.rows)) { r.plan = P.id; if (!r.catUser) r.cat = P.cat; } }
    out.push(P);
  }
  for (const p of Object.values(plans)) if (!p.merged) { p.total = p.total || round2(p.monthly * p.n); out.push(p); }
  for (const p of out) {
    const acc = A[p.acc] || {}, bd = acc.type === 'card' ? billingDayOf(st, acc) : +p.date.slice(8);
    const known = Object.values(p.rows).find(r => r.chargeDate && !r.chargeEst);
    p.chargeOf = k => known ? addMonths(known.chargeDate, k - known.inst.k, +known.chargeDate.slice(8)) : addMonths(acc.type === 'card' ? chargeFor(p.date, bd) : p.date, k - 1, bd);
  }
  st._plans = out;
  /* 2. refunds */
  for (const t of TX) if (t.kind === 'normal' && t.amount > 0 && (typ(t) === 'card' || RE.refund.test(t.desc + ' ' + (t.details || '')))) {
    t.kind = 'refund';
    if (!t.catUser) {
      const k = MP.seriesKey(t.desc), orig = TX.find(x => x.amount < 0 && x.acc === t.acc && MP.seriesKey(x.desc) === k) || TX.find(x => x.amount < 0 && MP.seriesKey(x.desc) === k);
      t.cat = orig ? orig.cat : MP.guessCat(t.desc, -1, st.rules);
    }
  }
  /* 3. card bills paid from the bank, matched to the card's detail */
  const cards = st.accounts.filter(a => a.type === 'card');
  const cardRows = {}; for (const c of cards) cardRows[c.id] = TX.filter(t => t.acc === c.id && t.chargeDate);
  for (const t of TX) {
    if (t.kind !== 'normal' || t.amount >= 0 || typ(t) !== 'bank') continue;
    const named = cards.filter(c => (c.last4 && t.desc.includes(c.last4)) || (c.name && MP.normDesc(t.desc).includes(MP.normDesc(c.name).split(' ')[0])));
    if (!RE.cardPay.test(t.desc) && !named.length && R(t).kind !== 'card_payment') continue;
    const cand = (named.length ? named : cards).filter(c => !c.payFrom || c.payFrom === t.acc);
    let best = null;
    for (const c of cand) {
      const rows = cardRows[c.id].filter(r => Math.abs(diffDays(r.chargeDate, t.date)) <= 4 && !r.paidBy);
      if (!rows.length) continue;
      const S = round2(-sum(rows, r => r.amount)), diff = round2(Math.abs(S + t.amount));
      if (!best || diff < best.diff) best = { c, rows, S, diff };
    }
    if (best) {
      t.kind = 'card_payment'; t.link = { card: best.c.id, ids: best.rows.map(r => r.id), sum: best.S, diff: best.diff };
      for (const r of best.rows) r.paidBy = t.id;
      if (best.diff > 1 && R(t).card_mismatch !== 'ok') t.review = { type: 'card_mismatch', diff: best.diff, sum: best.S };
    } else {
      t.kind = 'card_nodetail'; if (!t.catUser) t.cat = CAT_NODETAIL;
      if (R(t).card_missing !== 'ok') t.review = { type: 'card_missing' };
    }
  }
  /* 4. transfers between own accounts, and money moved to savings */
  const pool = TX.filter(t => t.kind === 'normal' && typ(t) !== 'card' && R(t).transfer !== 'no');
  const ins = {}; for (const t of pool) if (t.amount > 0) (ins[t.amount.toFixed(2) + t.cur] = ins[t.amount.toFixed(2) + t.cur] || []).push(t);
  for (const t of pool.filter(x => x.amount < 0).sort((a, b) => a.date.localeCompare(b.date) || a.id.localeCompare(b.id))) {
    const c = (ins[(-t.amount).toFixed(2) + t.cur] || []).filter(x => x.kind === 'normal' && x.acc !== t.acc && Math.abs(diffDays(x.date, t.date)) <= 3)
      .sort((a, b) => Math.abs(diffDays(a.date, t.date)) - Math.abs(diffDays(b.date, t.date)) || a.id.localeCompare(b.id))[0];
    if (!c) continue;
    t.kind = c.kind = 'transfer'; t.link = { to: c.id }; c.link = { from: t.id };
    const sure = RE.transfer.test(t.desc) || RE.transfer.test(c.desc) || t.date === c.date;
    if (!sure && R(t).transfer !== 'yes') t.review = { type: 'transfer_maybe', other: c.id };
  }
  for (const t of TX) if (t.kind === 'normal' && t.amount < 0 && typ(t) !== 'card' && RE.saving.test(t.desc)) t.kind = 'saving';
  /* 5. possible duplicates (uncertain -> manual review) */
  const buckets = {};
  for (const t of TX) if (t.kind === 'normal' || t.kind === 'refund') (buckets[t.acc + '|' + t.amount.toFixed(2) + t.cur] = buckets[t.acc + '|' + t.amount.toFixed(2) + t.cur] || []).push(t);
  for (const b of Object.values(buckets)) {
    if (b.length < 2) continue; b.sort((x, y) => x.date.localeCompare(y.date));
    for (let i = 0; i < b.length; i++) for (let j = i + 1; j < b.length && diffDays(b[i].date, b[j].date) <= 3; j++) {
      const x = b[i], y = b[j];
      if (x.imp && x.imp === y.imp) continue;
      if (x.imp && y.imp && MP.seriesKey(x.desc) !== MP.seriesKey(y.desc)) continue;
      const newer = (x.added || '') > (y.added || '') || ((x.added || '') === (y.added || '') && x.id > y.id) ? x : y, older = newer === x ? y : x;
      if (R(newer).dup === 'keep' || newer.review) continue;
      newer.review = { type: 'dup', other: older.id };
    }
  }
  /* 6. recurring series (standing orders, subscriptions, salary...) */
  const groups = {};
  for (const t of TX) if (['normal', 'saving', 'card_nodetail'].includes(t.kind)) { const k = t.acc + '|' + (t.amount > 0 ? '+' : '-') + '|' + MP.seriesKey(t.desc); (groups[k] = groups[k] || []).push(t); }
  const series = [];
  for (const [key, g] of Object.entries(groups)) {
    g.sort((a, b) => a.date.localeCompare(b.date));
    const months = new Set(g.map(t => ymOf(t.date))), amts = g.map(t => Math.abs(t.amount)), med = median(amts);
    const standing = g.some(t => RE.standing.test(t.desc + ' ' + (t.details || '')) || t.rec);
    const similar = amts.every(a => a >= med * 0.75 && a <= med * 1.3), perMonth = g.length / months.size;
    if (!((months.size >= 2 && similar && perMonth <= 1.5) || standing)) continue;
    const last = g[g.length - 1];
    const s = { key, acc: last.acc, sign: last.amount > 0 ? 1 : -1, desc: last.desc, cat: last.cat, ids: g.map(t => t.id), last: { date: last.date, amount: Math.abs(last.amount), cur: last.cur }, prev: amts.slice(0, -1), standing, months: months.size };
    for (const t of g) t.series = key;
    series.push(s);
  }
  st._series = series;
  return st;
};
MP.reviews = st => st.txns.filter(t => t.review);

/* ---------- views ---------- */
MP.budgetView = function (st, ym) {
  const A = Object.fromEntries(st.accounts.map(a => [a.id, a]));
  const v = { ym, inc: 0, exp: 0, saved: 0, byCat: {}, byIn: {}, lines: [] };
  const add = (o, k, x) => { o[k] = round2((o[k] || 0) + x); };
  for (const t of st.txns) {
    if (ymOf(t.date) !== ym) continue;
    const x = toMain(st, t.amount, t.cur), line = { id: t.id, date: t.date, desc: t.desc, cat: t.cat, amount: t.amount, cur: t.cur, main: x, kind: t.kind, acc: t.acc, t };
    if (t.kind === 'normal') { if (x > 0) { v.inc += x; add(v.byIn, t.cat, x); } else { v.exp -= x; add(v.byCat, t.cat, -x); } }
    else if (t.kind === 'refund') { v.exp -= x; add(v.byCat, t.cat, -x); }
    else if (t.kind === 'card_nodetail') { v.exp -= x; add(v.byCat, t.cat, -x); }
    else if (t.kind === 'saving') v.saved -= x;
    else line.excluded = true;
    v.lines.push(line);
  }
  for (const p of st._plans || []) if (ymOf(p.date) === ym) {
    const x = toMain(st, p.total, p.cur); v.exp += x; add(v.byCat, p.cat, x);
    v.lines.push({ id: p.id, date: p.date, desc: p.desc, cat: p.cat, amount: -p.total, cur: p.cur, main: -x, kind: 'plan', acc: p.acc, plan: p });
  }
  v.inc = round2(v.inc); v.exp = round2(v.exp); v.saved = round2(v.saved); v.net = round2(v.inc - v.exp);
  v.lines.sort((a, b) => b.date.localeCompare(a.date) || a.id.localeCompare(b.id));
  return v;
};

MP.balanceAt = function (st, acc, day) {
  if (acc.balance === null || acc.balance === undefined || !acc.balAsOf) return null;
  return round2(acc.balance + sum(st.txns.filter(t => t.acc === acc.id && t.date > acc.balAsOf && t.date <= day), t => t.amount));
};
const lastDataDate = (st, acc) => st.txns.filter(t => t.acc === acc.id).reduce((m, t) => t.date > m ? t.date : m, '');

/* expected money movements in the liquid accounts between today (exclusive) and today+days */
MP.forecast = function (st, today, days) {
  const end = addDays(today, days), A = Object.fromEntries(st.accounts.map(a => [a.id, a]));
  const reasons = [], events = [];
  let start = 0, known = 0;
  const liquid = st.accounts.filter(a => LIQUID.includes(a.type));
  for (const a of liquid) {
    const b = MP.balanceAt(st, a, today);
    if (b === null) reasons.push(T('אין יתרה ל"{name}"', { name: a.name })); else { start += toMain(st, b, a.cur); known++; }
    const ld = lastDataDate(st, a);
    if (ld && diffDays(ld, today) > 35) reasons.push(T('הנתונים של "{name}" ישנים (עד {d})', { name: a.name, d: ld }));
  }
  if (!liquid.length) reasons.push(T('לא הוגדר חשבון עו"ש'));
  /* a. card charges already made but not yet billed */
  const bills = {};
  for (const t of st.txns) {
    const a = A[t.acc]; if (!a || a.type !== 'card' || !t.chargeDate || t.paidBy) continue;
    if (t.chargeDate <= today || t.chargeDate > end) continue;
    const k = t.acc + '|' + t.chargeDate, b = bills[k] || (bills[k] = { date: t.chargeDate, amount: 0, type: 'card_known', label: T('חיוב "{name}" (עסקאות שנקלטו)', { name: a.name }), acc: a.id, ids: [] });
    b.amount += toMain(st, t.amount, t.cur); b.ids.push(t.id);
  }
  for (const b of Object.values(bills)) { b.amount = round2(b.amount); events.push(b); }
  /* b. installments still to come and not yet in any file */
  for (const p of st._plans || []) for (let k = 1; k <= p.n; k++) {
    if (p.rows[k]) continue; const d = p.chargeOf(k);
    if (d > today && d <= end) events.push({ date: d, amount: -round2(toMain(st, p.monthly, p.cur)), type: 'installment', label: T('{desc}: תשלום {k} מתוך {n}', { desc: p.desc, k, n: p.n }), desc: p.desc, plan: p.id, k });
  }
  /* c. recurring items, next occurrences after the last one seen */
  for (const s of st._series || []) {
    const a = A[s.acc]; if (!a || !['bank', 'cash', 'card'].includes(a.type)) continue;
    if (diffDays(s.last.date, today) > 62) continue;
    const dom = +s.last.date.slice(8), bd = a.type === 'card' ? billingDayOf(st, a) : 0;
    for (let i = 1; i < 6; i++) {
      const p = addMonths(s.last.date, i, dom), d = a.type === 'card' ? chargeFor(p, bd) : p;
      if (d <= today) continue; if (d > end) break;
      events.push({ date: d, amount: round2(s.sign * toMain(st, s.last.amount, s.last.cur)), type: 'recurring', cat: s.cat, label: s.desc + (a.type === 'card' ? T(' (ב"{name}")', { name: a.name }) : ''), series: s.key, ids: s.ids });
    }
  }
  /* d. everyday spending estimate from the last 3 complete months */
  const cm = ymOf(today), seriesIds = new Set((st._series || []).flatMap(s => s.ids)), vm = [];
  for (let k = 1; k <= 3; k++) {
    const m = addM(cm, -k), v = MP.budgetView(st, m); if (!v.lines.length) continue;
    let x = 0;
    for (const l of v.lines) {
      if (l.excluded || seriesIds.has(l.id) || ['plan', 'saving'].includes(l.kind)) continue;
      if (l.kind === 'refund' || l.main < 0) x -= l.main;
    }
    vm.push({ m, x: round2(x) });
  }
  const variable = vm.length ? { avg: round2(sum(vm, o => o.x) / vm.length), months: vm } : null;
  if (!variable) reasons.push(T('אין עדיין חודש מלא של נתונים להערכת הוצאות שוטפות'));
  const daily = variable ? variable.avg / 30.44 : 0;
  events.sort((a, b) => a.date.localeCompare(b.date) || a.label.localeCompare(b.label));
  let bal = start, min = start, minDate = today; const byDate = {};
  for (const e of events) byDate[e.date] = (byDate[e.date] || 0) + e.amount;
  const curve = [];
  for (let i = 1; i <= days; i++) { const d = addDays(today, i); bal += (byDate[d] || 0) - daily; if (bal < min) { min = bal; minDate = d; } curve.push([d, round2(bal)]); }
  const inflow = round2(sum(events.filter(e => e.amount > 0), e => e.amount)), outflow = round2(-sum(events.filter(e => e.amount < 0), e => e.amount)) + round2(daily * days);
  return { today, days, end, start: round2(start), endBalance: round2(bal), min: round2(min), minDate, events, variable: variable && { ...variable, total: round2(daily * days) }, inflow, outflow: round2(outflow), curve, hasBalance: known > 0, missingBalance: known < liquid.length, reasons };
};

MP.netWorth = function (st, today) {
  const items = [], reasons = []; let total = 0;
  const plans = st._plans || [];
  for (const a of st.accounts) {
    if (a.type === 'card') {
      const open = st.txns.filter(t => t.acc === a.id && t.chargeDate && t.chargeDate > today && !t.paidBy);
      let owe = -sum(open, t => toMain(st, t.amount, t.cur));
      for (const p of plans.filter(p => p.acc === a.id)) for (let k = 1; k <= p.n; k++) if (!p.rows[k] && p.chargeOf(k) > today) owe += toMain(st, p.monthly, p.cur);
      owe = round2(owe); total -= owe; items.push({ acc: a, value: -owe, note: T('חיובים שטרם ירדו מהבנק, כולל תשלומים עתידיים') });
      const ld = lastDataDate(st, a); if (!ld || diffDays(ld, today) > 45) reasons.push(T('הפירוט של "{name}" לא עדכני', { name: a.name }));
      continue;
    }
    const b = LIQUID.includes(a.type) ? MP.balanceAt(st, a, today) : (a.balance ?? null);
    if (b === null) { reasons.push(T('אין יתרה ל"{name}"', { name: a.name })); items.push({ acc: a, value: null }); continue; }
    const v = round2(toMain(st, DEBT.includes(a.type) ? -Math.abs(b) : b, a.cur)); total += v; items.push({ acc: a, value: v, asOf: a.balAsOf });
  }
  const has = items.some(i => i.value !== null);
  return { total: round2(total), items, reasons, status: !has ? 'na' : reasons.length ? 'partial' : 'full' };
};

/* ---------- v2.14: subscriptions and fixed charges, 30-day charges calendar, monthly summary ---------- */
/* every money-out series (standing orders, subscriptions, insurance...) in one list.
   active = seen in the last 62 days; rise = the last charge is higher than the usual one. */
const VAR_CATS = ['מזון וסופר', 'אוכל בחוץ', 'קניות', 'תחבורה ורכב', 'פנאי ונופש'];
MP.subscriptions = function (st, today) {
  const A = Object.fromEntries(st.accounts.map(a => [a.id, a])), byId = Object.fromEntries(st.txns.map(t => [t.id, t])), marks = st.settings.subs || {};
  const items = [];
  for (const s of st._series || []) {
    const a = A[s.acc]; if (!a || s.sign > 0) continue;
    const tx = s.ids.map(id => byId[id]).filter(Boolean);
    if (!tx.length || tx.some(t => t.kind === 'card_nodetail') || RE.cardPay.test(s.desc) || /משיכת מזומן|כספומט|\batm\b|cash withdrawal/i.test(s.desc)) continue;
    const sub = s.cat === 'מנויים' || RE.sub.test(s.desc) || /amazon/i.test(s.desc);
    const amts = tx.map(t => Math.abs(t.amount)), med = median(amts), stable = amts.every(x => x >= med * 0.9 && x <= med * 1.1) && tx.length <= s.months * 1.2;
    if (!(s.standing || sub || (stable && !VAR_CATS.includes(s.cat)))) continue;
    const monthly = round2(toMain(st, s.last.amount, s.last.cur));
    const usual = s.prev.length ? median(s.prev) : null;
    const rise = usual && s.last.amount >= usual * 1.03 && s.last.amount - usual >= 1
      ? { from: round2(toMain(st, usual, s.last.cur)), to: monthly, pct: Math.round((s.last.amount / usual - 1) * 100) } : null;
    const age = diffDays(s.last.date, today), active = age <= 62;
    let next = null;
    if (active) {
      const dom = +s.last.date.slice(8), bd = a.type === 'card' ? billingDayOf(st, a) : 0;
      for (let i = 1; i < 4 && !next; i++) { const p = addMonths(s.last.date, i, dom), d = a.type === 'card' ? chargeFor(p, bd) : p; if (d > today) next = d; }
    }
    items.push({ key: s.key, desc: s.desc, cat: s.cat, acc: a.id, accName: a.name, monthly, yearly: round2(monthly * 12), last: s.last.date, months: s.months, next, active, rise, sub, mark: marks[s.key] || null, ids: s.ids });
  }
  items.sort((x, y) => (y.active - x.active) || y.monthly - x.monthly || x.desc.localeCompare(y.desc));
  const act = items.filter(i => i.active);
  const toCancel = act.filter(i => i.mark === 'cancel');
  return {
    items, active: act, stopped: items.filter(i => !i.active && diffDays(i.last, today) <= 180),
    monthly: round2(sum(act, i => i.monthly)), yearly: round2(sum(act, i => i.yearly)),
    subsMonthly: round2(sum(act.filter(i => i.sub), i => i.monthly)),
    cancelMonthly: round2(sum(toCancel, i => i.monthly)), cancelYearly: round2(sum(toCancel, i => i.yearly)),
    rises: act.filter(i => i.rise && i.mark !== 'keep')
  };
};
MP.markSub = function (st, key, mark) {
  st.settings.subs = st.settings.subs || {};
  if (mark) st.settings.subs[key] = mark; else delete st.settings.subs[key];
};

/* the next days as a calendar: what goes out and comes in each day, and the expected balance */
MP.calendar = function (st, today, days = 30) {
  const f = MP.forecast(st, today, days), buffer = +st.settings.buffer || 0, byDate = {};
  for (const e of f.events) (byDate[e.date] = byDate[e.date] || []).push(e);
  const cells = f.curve.map(([date, bal]) => {
    const ev = byDate[date] || [];
    return { date, bal, events: ev, out: round2(-sum(ev.filter(e => e.amount < 0), e => e.amount)), in: round2(sum(ev.filter(e => e.amount > 0), e => e.amount)) };
  });
  const neg = f.hasBalance ? cells.find(c => c.bal < 0) : null;
  const low = f.hasBalance && buffer > 0 ? cells.find(c => c.bal < buffer) : null;
  const busiest = cells.reduce((m, c) => c.out > (m ? m.out : 0) ? c : m, null);
  return { ...f, cells, buffer, firstNeg: neg ? { date: neg.date, bal: neg.bal } : null, firstLow: low ? { date: low.date, bal: low.bal } : null, busiest,
    totalOut: round2(sum(cells, c => c.out)), totalIn: round2(sum(cells, c => c.in)) };
};

/* one month at a glance, compared with the month before */
MP.monthSummary = function (st, ym) {
  const v = MP.budgetView(st, ym), p = MP.budgetView(st, addM(ym, -1));
  const cats = [...new Set([...Object.keys(v.byCat), ...Object.keys(p.byCat)])];
  const ch = cats.map(c => ({ cat: c, now: v.byCat[c] || 0, prev: p.byCat[c] || 0 })).map(x => ({ ...x, diff: round2(x.now - x.prev) }))
    .filter(x => Math.abs(x.diff) >= 50 && p.lines.length);
  const top = Object.entries(v.byCat).filter(([, a]) => a > 0).sort((a, b) => b[1] - a[1]).slice(0, 5).map(([cat, a]) => ({ cat, amount: a, share: v.exp > 0 ? a / v.exp : 0 }));
  /* the biggest one-off spends: fixed monthly charges (mortgage, rent...) are the same every month, so they come last */
  const biggest = v.lines.filter(l => !l.excluded && l.main < 0 && ['normal', 'card_nodetail', 'plan'].includes(l.kind)).sort((a, b) => !!(a.t && a.t.series) - !!(b.t && b.t.series) || a.main - b.main || a.id.localeCompare(b.id)).slice(0, 3)
    .map(l => ({ id: l.id, date: l.date, desc: l.desc, cat: l.cat, amount: round2(-l.main), fixed: !!(l.t && l.t.series) }));
  const budgets = st.settings.budgets || {};
  const over = Object.entries(budgets).map(([cat, b]) => ({ cat, budget: b, spent: v.byCat[cat] || 0 })).filter(x => x.spent > x.budget).map(x => ({ ...x, over: round2(x.spent - x.budget) })).sort((a, b) => b.over - a.over);
  const within = Object.keys(budgets).length - over.length;
  return {
    ym, has: v.lines.some(l => !l.excluded), inc: v.inc, exp: v.exp, net: v.net, saved: v.saved,
    rate: v.inc > 0 ? Math.round(v.net / v.inc * 100) : null,
    prev: { ym: p.ym, has: p.lines.some(l => !l.excluded), inc: p.inc, exp: p.exp, net: p.net },
    ups: ch.filter(x => x.diff > 0).sort((a, b) => b.diff - a.diff).slice(0, 3),
    downs: ch.filter(x => x.diff < 0).sort((a, b) => a.diff - b.diff).slice(0, 3),
    top, biggest, over, within, budgets: Object.keys(budgets).length,
    count: v.lines.filter(l => !l.excluded).length
  };
};

MP.home = function (st, today) {
  const ym = ymOf(today), A = Object.fromEntries(st.accounts.map(a => [a.id, a]));
  const f30 = MP.forecast(st, today, 30), f90 = MP.forecast(st, today, 90);
  const common = [];
  const rv = MP.reviews(st).length; if (rv) common.push(T('{n} תנועות ממתינות לבדיקה ידנית', { n: rv }));
  const fx = MP.missingFx(st); if (fx.length) common.push(T('חסר שער המרה ל-{c}', { c: fx.join(', ') }));
  /* this month's cash flow in the liquid accounts */
  let inn = 0, out = 0; const ids = [];
  for (const t of st.txns) {
    const a = A[t.acc]; if (!a || !LIQUID.includes(a.type) || ymOf(t.date) !== ym || t.date > today) continue;
    if (t.kind === 'transfer') { const o = st.txns.find(x => x.id === (t.link.to || t.link.from)); if (o && LIQUID.includes((A[o.acc] || {}).type)) continue; }
    const x = toMain(st, t.amount, t.cur); if (x > 0) inn += x; else out -= x; ids.push(t.id);
  }
  const rest = MP.forecast(st, today, Math.max(0, diffDays(today, monthEnd(ym))));
  const flow = { actualIn: round2(inn), actualOut: round2(out), expIn: rest.inflow, expOut: rest.outflow, net: round2(inn - out + rest.inflow - rest.outflow), events: rest.events, variable: rest.variable };
  const liquidN = st.accounts.filter(a => LIQUID.includes(a.type)).length;
  const status = (f, extra) => !liquidN ? 'na' : !f.hasBalance ? 'na' : (f.reasons.length || extra.length) ? 'partial' : 'full';
  const buffer = +st.settings.buffer || 0;
  const avail = f30.hasBalance ? round2(Math.max(0, f30.min - buffer)) : null;
  return {
    today,
    flow: { ...flow, status: !liquidN ? 'na' : (f30.reasons.length || common.length) ? 'partial' : 'full', reasons: [...f30.reasons, ...common] },
    f30: { ...f30, status: status(f30, common), reasons: [...f30.reasons, ...common] },
    f90: { ...f90, status: status(f90, common), reasons: [...f90.reasons, ...common] },
    avail: { value: avail, min: f30.min, minDate: f30.minDate, buffer, status: avail === null ? 'na' : status(f30, common), reasons: [...f30.reasons, ...common] },
    worth: (() => { const w = MP.netWorth(st, today); return { ...w, reasons: [...w.reasons, ...common], status: w.status === 'full' && common.length ? 'partial' : w.status }; })(),
    reviews: rv
  };
};

/* ---------- savings opportunities ---------- */
MP.opportunities = function (st, today) {
  const A = Object.fromEntries(st.accounts.map(a => [a.id, a]));
  const from = addDays(today, -365), TX = st.txns.filter(t => t.date >= from && t.date <= today);
  const span = acc => { const d = TX.filter(t => t.acc === acc).map(t => t.date).sort(); return d.length ? Math.max(1, Math.round(diffDays(d[0], d[d.length - 1] > today ? today : d[d.length - 1]) / 30.44) || 1) : 1; };
  const ops = []; const M = t => -toMain(st, t.amount, t.cur);
  /* fees and interest, grouped by account and kind of fee */
  const fees = {};
  for (const t of TX) if (t.amount < 0 && t.kind === 'normal' && RE.fee.test(t.desc + ' ' + (t.details || ''))) {
    const kind = RE.interest.test(t.desc) ? 'interest' : RE.cardFee.test(t.desc) ? 'cardfee' : RE.fxFee.test(t.desc) ? 'fxfee' : 'fee';
    const k = kind + '|' + t.acc + '|' + MP.seriesKey(t.desc); (fees[k] = fees[k] || { kind, acc: t.acc, desc: t.desc, rows: [] }).rows.push(t);
  }
  for (const [k, g] of Object.entries(fees)) {
    const total = round2(sum(g.rows, M)), months = span(g.acc), monthly = round2(total / months), a = A[g.acc] || {};
    const base = { id: k, target: k, src: g.rows.map(t => t.id), basis: T('{n} חיובים של "{desc}" ב"{acc}" בסך {total} ₪ ב-{m} חודשים', { n: g.rows.length, desc: g.desc, acc: a.name, total: total.toFixed(2), m: months }), monthly, annual: round2(monthly * 12), cost: 0 };
    if (g.kind === 'interest') ops.push({ ...base, type: 'interest', title: T('ריבית על מינוס ב"{acc}"', { acc: a.name }), step: T('כסה את המינוס מהסכום הפנוי להקצאה, או בקש מהבנק מסגרת בריבית נמוכה יותר או הלוואה זולה לכיסוי.'), certainty: 'high' });
    else if (g.kind === 'cardfee') ops.push({ ...base, type: 'cardfee', title: T('דמי כרטיס ב"{acc}"', { acc: a.name }), step: T('בקש מחברת האשראי לבטל את דמי הכרטיס. אם מסרבים, שקול כרטיס ללא דמי כרטיס.'), certainty: 'medium' });
    else if (g.kind === 'fxfee') ops.push({ ...base, type: 'fxfee', title: T('עמלות המרה ב"{acc}"', { acc: a.name }), step: T('בעסקאות במט"ח השתמש בכרטיס או בארנק דיגיטלי ללא עמלת המרה.'), certainty: 'medium' });
    else ops.push({ ...base, type: 'fee', title: T('עמלות בנק: {desc}', { desc: g.desc }), step: T('בקש מהבנק פטור מהעמלה או מעבר למסלול עמלות בסיסי, ובדוק אם פעולה בערוץ דיגיטלי זולה יותר.'), certainty: 'medium' });
  }
  /* purchases in foreign currency: estimated conversion fee */
  const fxRows = TX.filter(t => t.origCur && t.origCur !== t.cur && t.amount < 0);
  if (fxRows.length && !Object.values(fees).some(g => g.kind === 'fxfee')) {
    const total = round2(sum(fxRows, M)), months = Math.max(...fxRows.map(t => span(t.acc))), monthly = round2(total * 0.025 / months);
    ops.push({ id: 'fx|est', target: 'fx|est', type: 'fx', title: T('עמלת המרה סמויה בעסקאות במט"ח'), src: fxRows.map(t => t.id), basis: T('{n} עסקאות במט"ח בסך {total} ₪. הערכה: עמלת המרה של כ-2.5% כלולה בשער החיוב', { n: fxRows.length, total: total.toFixed(2) }), monthly, annual: round2(monthly * 12), cost: 0, step: T('השתמש בכרטיס או בארנק דיגיטלי ללא עמלת המרה בקניות בחו"ל ובאתרים זרים.'), certainty: 'low' });
  }
  /* recurring charges */
  for (const s of st._series || []) {
    const acted = Object.keys(st.actions || {}).some(id => id.endsWith('|' + s.key));
    if (s.sign > 0 || (diffDays(s.last.date, today) > 62 && !acted)) continue;
    const a = A[s.acc] || {}, m = round2(toMain(st, s.last.amount, s.last.cur)), basis = T('{n} חיובים חוזרים של "{desc}" ב"{acc}", האחרון {d} בסך {amt} ₪', { n: s.ids.length, desc: s.desc, acc: a.name, d: s.last.date, amt: m.toFixed(2) });
    if (RE.fee.test(s.desc)) continue;
    if (s.cat === 'מנויים' || RE.sub.test(s.desc)) ops.push({ id: 'cancel|' + s.key, target: s.key, type: 'cancel', title: T('ביטול או השהיה של {desc}', { desc: s.desc }), src: s.ids, basis, monthly: m, annual: round2(m * 12), cost: 0, step: T('בדוק כמה אתה משתמש בשירות. אם מעט, בטל או השהה אותו באתר הספק.'), certainty: 'medium' });
    if (s.prev.length >= 2 && (s.standing || ['מנויים', 'חשבונות ותקשורת', 'ביטוחים', 'דיור', 'חינוך וילדים', 'בריאות', 'משכנתא והלוואות'].includes(s.cat))) {
      const pm = median(s.prev);
      if (s.last.amount > pm * 1.03 && s.last.amount - pm >= 2) ops.push({ id: 'price|' + s.key, target: s.key, type: 'price_up', title: T('עליית מחיר: {desc}', { desc: s.desc }), src: s.ids, basis: basis + T('. קודם: {amt} ₪', { amt: pm.toFixed(2) }), monthly: round2(toMain(st, s.last.amount - pm, s.last.cur)), annual: round2(toMain(st, s.last.amount - pm, s.last.cur) * 12), cost: 0, step: T('פנה לספק ובקש לחזור למחיר הקודם או לעבור למסלול זול יותר. הזכר שאתה שוקל לעזוב.'), certainty: 'high' });
    }
    if (s.cat === 'ביטוחים') ops.push({ id: 'ins|' + s.key, target: s.key, type: 'insurance', title: T('השוואת ביטוח: {desc}', { desc: s.desc }), src: s.ids, basis: basis + T('. הערכה: כ-15% חיסכון בהשוואת מחירים'), monthly: round2(m * 0.15), annual: round2(m * 0.15 * 12), cost: 0, step: T('בדוק ב"הר הביטוח" של משרד האוצר אם יש כפל ביטוחים, וקבל הצעות משתי חברות נוספות.'), certainty: 'low' });
    if (s.cat === 'חשבונות ותקשורת' && /סלקום|פרטנר|פלאפון|הוט|\bhot\b|בזק|yes|גולן|012|019|אינטרנט|סלולר|cellcom|partner|pelephone|bezeq|golan|internet|mobile/i.test(s.desc)) ops.push({ id: 'tel|' + s.key, target: s.key, type: 'telecom', title: T('מסלול זול יותר: {desc}', { desc: s.desc }), src: s.ids, basis: basis + T('. הערכה: כ-25% חיסכון במעבר מסלול'), monthly: round2(m * 0.25), annual: round2(m * 0.25 * 12), cost: 0, step: T('השווה מסלולים אצל ספקים אחרים ובקש מהספק הנוכחי להתאים מחיר.'), certainty: 'low' });
  }
  /* tracking: potential / done / observed */
  for (const o of ops) {
    const sr = (st._series || []).find(s => s.key === o.target);
    o.before = sr ? round2(toMain(st, sr.last.amount, sr.last.cur)) : o.monthly;
    const act = (st.actions || {})[o.id]; o.status = act ? act.status : 'open';
    if (!act || act.status !== 'done') continue;
    o.doneAt = act.at; o.claimed = act.claimed ?? o.monthly; o.observed = null;
    const fg = fees[o.target];
    const after = st.txns.filter(t => t.date > act.at && t.date <= today && t.amount < 0 && (fg ? t.acc === fg.acc && t.kind === 'normal' && MP.seriesKey(t.desc) === MP.seriesKey(fg.desc) : sr ? t.series === o.target : false));
    const cycles = Math.floor(diffDays(act.at, today) / 30.44);
    if (cycles >= 1 && (fg || sr)) {
      const perMonth = round2(sum(after, M) / cycles), before = act.before ?? o.before;
      o.observed = round2(Math.min(before, Math.max(0, before - perMonth)));
      o.observedBasis = T('{n} חיובים מאז {d} ({m} חודשים): {avg} ₪ בחודש בממוצע, לעומת {before} ₪ לפני כן', { n: after.length, d: act.at, m: cycles, avg: perMonth.toFixed(2), before: before.toFixed(2) });
    }
  }
  /* alternatives for the same expense never add up: count the best one per target */
  const byT = {}; for (const o of ops) (byT[o.target] = byT[o.target] || []).push(o);
  const tot = { potential: 0, done: 0, observed: 0 };
  for (const g of Object.values(byT)) {
    g.sort((a, b) => b.monthly - a.monthly); if (g.length > 1) for (const o of g) o.alternatives = g.length;
    const done = g.filter(o => o.status === 'done');
    if (done.length) { tot.done += Math.max(...done.map(o => o.claimed)); tot.observed += Math.max(0, ...done.map(o => o.observed || 0)); }
    else { const open = g.filter(o => o.status === 'open'); if (open.length) tot.potential += open[0].monthly; }
  }
  for (const k of Object.keys(tot)) tot[k] = round2(tot[k]);
  ops.sort((a, b) => b.annual - a.annual || a.id.localeCompare(b.id));
  return { ops, totals: tot };
};
MP.markAction = function (st, id, status, today, o) {
  st.actions = st.actions || {};
  if (!status) delete st.actions[id]; else st.actions[id] = { status, at: today, claimed: o ? o.monthly : 0, before: o ? o.before : 0 };
};

/* ---------- migration from version 1 (one list of entries per month) ---------- */
/* ---------- smart import: which account a file belongs to, so it can be imported without questions ---------- */
/* hints from the file name and the first rows: the card's last 4 digits and the bank or card company */
const HINT_ORG = [
  ['hapoalim', /פועלים|hapoalim|poalim/i], ['leumi', /לאומי(?! קארד)|leumi(?! ?card)/i], ['mizrahi', /מזרחי|טפחות|mizrahi|tefahot/i],
  ['discount', /דיסקונט|discount/i], ['mercantile', /מרכנתיל|mercantile/i], ['beinleumi', /הבינלאומי|beinleumi|fibi/i],
  ['otsarHahayal', /אוצר החייל|otsar/i], ['massad', /מסד|massad/i], ['yahav', /יהב|yahav/i], ['oneZero', /וואן זירו|one ?zero/i],
  ['max', /(^|[^\p{L}])(max|מקס)([^\p{L}]|$)|לאומי ?קארד|leumi ?card/iu], ['visaCal', /כאל|(^|[^\p{L}])cal([^\p{L}]|$)|visa ?cal/iu],
  ['isracard', /ישראכרט|isracard/i], ['amex', /אמריקן אקספרס|american express|amex/i]
];
MP.fileHints = function (fileName, rows) {
  const name = String(fileName || '').replace(/\.[a-z0-9]{2,5}$/i, '');
  /* title lines above the table (few filled cells), not the transactions themselves, which name other companies */
  const top = (rows || []).slice(0, 12).filter(r => (r || []).filter(c => String(c).trim()).length <= 2).map(r => r.join(' ')).join(' \n ').slice(0, 2000);
  const cardWord = /כרטיס|card|ויזה|visa|מאסטר|master|מקס|max|כאל|ישראכרט|isracard|amex|דיינרס|diners|אשראי|credit/i;
  let last4 = '';
  const nm = name.match(/(?:^|\D)(\d{4})(?!\d)/);
  if (nm && !/^(19|20)\d\d$/.test(nm[1])) last4 = nm[1];
  if (!last4) { const m = top.match(/(?:כרטיס|card|מסתיים ב|ending( in)?|\*{2,}|x{2,})[^\d\n]{0,20}?(\d{4})(?!\d)/i); if (m && cardWord.test(top)) last4 = m[2]; }
  if (!last4) { const m = top.match(/(?:חשבון|account)(?:\s*(?:מס(?:פר|')?|no\.?|number|#))?\s*[:#]?\s*([\d][\d -]{3,})/i); if (m) { const d = m[1].replace(/\D/g, ''); if (d.length >= 4) last4 = d.slice(-4); } }
  let org = '';
  for (const [k, re] of HINT_ORG) if (re.test(name) || re.test(top)) { org = k; break; }
  return { last4, org, card: !!last4 && cardWord.test(name + ' ' + top) };
};
/* decide where a file of transactions goes. sure = import it without showing the column screen */
MP.autoPlan = function (st, an, fileName, rows) {
  const h = MP.fileHints(fileName, rows), names = an.names.join('|'), map = { ...an.map };
  const res = MP.buildRows(an, map);
  const okCols = map.date > -1 && (map.amount > -1 || (map.debit > -1 && map.credit > -1)) && map.desc > -1;
  const okRows = res.rows.length >= 1 && res.errors.length <= Math.max(2, res.rows.length * 0.1);
  const kind = h.card ? 'card' : an.kind;
  const plan = { hints: h, kind, map, rows: res.rows.length, errors: res.errors.length, acc: null, create: null, sure: false, why: '' };
  const sameHdr = st.accounts.filter(a => a.map && a.map.names === names);
  if (sameHdr.length) { const { names: _n, ...mm } = sameHdr[0].map; plan.map = mm; }
  if (h.last4) {
    const a = st.accounts.find(x => x.last4 === h.last4);
    if (a) { plan.acc = a.id; plan.why = 'last4'; }
    else {
      const bare = sameHdr.filter(x => !x.last4);
      if (bare.length === 1 && sameHdr.length === 1) { plan.acc = bare[0].id; plan.setLast4 = h.last4; plan.why = 'header'; }
      else plan.create = { type: kind, last4: h.last4, org: h.org };
    }
  } else if (sameHdr.length === 1) { plan.acc = sameHdr[0].id; plan.why = 'header'; }
  else if (!sameHdr.length) {
    const same = st.accounts.filter(a => a.type === kind);
    if (!same.length) plan.create = { type: kind, last4: '', org: h.org };
    else if (same.length === 1 && !same[0].map) { plan.acc = same[0].id; plan.why = 'only'; }
    /* every account of this kind already has its own file layout, and this one is different: a new account */
    else if (same.every(a => a.map && a.map.names)) plan.create = { type: kind, last4: '', org: h.org };
  }
  if (plan.create) {
    const org = h.org ? MP.bankName(h.org) : '';
    plan.create.name = kind === 'card' ? (h.last4 ? T('כרטיס {n}', { n: h.last4 }) : T('כרטיס אשראי')) + (org && MP.BANKS[h.org].kind === 'card' ? ' · ' + org : '')
      : (MP.BANKS[h.org] && MP.BANKS[h.org].kind === 'bank' ? T('עו"ש {bank}', { bank: org }) : T('חשבון עו"ש'));
    plan.why = 'new';
  }
  plan.sure = okCols && okRows && !!(plan.acc || plan.create);
  return plan;
};

/* ---------- "what's new": automatic insights for the home screen ---------- */
const FLEX_SKIP = new Set(['דיור', 'משכנתא והלוואות', 'חשבונות ותקשורת', 'ביטוחים', 'חינוך וילדים', 'מיסים ואגרות', 'עמלות וריבית', 'מנויים', 'תרומות', CAT_NODETAIL]);
const FIXED_CATS = ['מנויים', 'חשבונות ותקשורת', 'ביטוחים', 'דיור', 'חינוך וילדים', 'בריאות', 'משכנתא והלוואות'];
const SPEND_KINDS = ['normal', 'refund', 'card_nodetail'];
/* months that have spending data, newest first, not after today */
const spendMonths = (st, today) => [...new Set(st.txns.filter(t => t.amount < 0 && t.date <= today && SPEND_KINDS.includes(t.kind)).map(t => ymOf(t.date)))].sort().reverse();
MP.insights = function (st, today) {
  const out = [], cur = st.settings.cur, ym = ymOf(today), months = spendMonths(st, today);
  const latest = st.txns.reduce((m, t) => t.date <= today && t.date > m ? t.date : m, '');
  const cm = months[0] === ym ? ym : months[0];
  const prev = months.filter(m => m < cm).slice(0, 3);
  /* 1. categories above their usual level */
  if (cm && prev.length >= 2) {
    const now = MP.budgetView(st, cm).byCat, past = prev.map(m => MP.budgetView(st, m).byCat);
    const partial = cm === ym, frac = partial ? Math.min(1, +today.slice(8) / dim(+ym.slice(0, 4), +ym.slice(5))) : 1;
    let less = 0;
    for (const c of CAT_OUT) {
      const avg = sum(past, b => b[c] || 0) / past.length, x = now[c] || 0;
      if (x > avg * 1.25 && x - avg >= 150) out.push({ id: 'cat|' + c, type: 'spike', tone: 'warn', cat: c, amount: round2(x - avg), title: T('{c}: {a} יותר מהרגיל', { c: T(c), a: fmtN(x - avg, cur) }), text: partial ? T('החודש כבר יצאו {x}, והממוצע ב-{n} החודשים הקודמים הוא {avg} לחודש שלם.', { x: fmtN(x, cur), n: past.length, avg: fmtN(avg, cur) }) : T('ב{m} יצאו {x}, לעומת ממוצע של {avg} ב-{n} החודשים שלפני.', { m: monthLabel(cm), x: fmtN(x, cur), avg: fmtN(avg, cur), n: past.length }), go: 'budget' });
      if (!partial) less += avg - x;
    }
    const tot = b => sum(Object.values(b)), avgTot = sum(past, tot) / past.length, nowTot = tot(now);
    if (!partial && avgTot > 0 && nowTot < avgTot * 0.92) out.push({ id: 'less|' + cm, type: 'good', tone: 'good', amount: round2(avgTot - nowTot), title: T('כל הכבוד: ב{m} הוצאתם {a} פחות מהרגיל', { m: monthLabel(cm), a: fmtN(avgTot - nowTot, cur) }), text: T('ההוצאות היו {x}, לעומת ממוצע של {avg}. זה זמן טוב להעביר את ההפרש לחיסכון.', { x: fmtN(nowTot, cur), avg: fmtN(avgTot, cur) }), go: 'goals' });
  }
  /* 2. fixed charges that went up */
  for (const s of st._series || []) {
    if (s.sign > 0 || !s.prev.length || diffDays(s.last.date, today) > 62 || !(s.standing || FIXED_CATS.includes(s.cat) || RE.sub.test(s.desc))) continue;
    const before = median(s.prev.slice(-3)), now = s.last.amount;
    if (now > before * 1.04 && now - before >= 3) {
      const m = toMain(st, now - before, s.last.cur);
      out.push({ id: 'up|' + s.key + '|' + s.last.date, type: 'priceUp', tone: 'bad', cat: s.cat, amount: round2(m * 12), title: T('{d} התייקר ב-{p}%', { d: s.desc, p: Math.round((now / before - 1) * 100) }), text: T('החיוב עלה מ-{a} ל-{b} בחודש, כלומר {y} בשנה. כדאי להתקשר ולבקש את המחיר הקודם.', { a: fmtN(before, s.last.cur), b: fmtN(now, s.last.cur), y: fmtN(m * 12, cur) }), go: 'tx' });
    }
  }
  /* 3. new subscriptions or standing orders */
  for (const s of st._series || []) {
    if (s.sign > 0) continue;
    const first = st.txns.find(t => t.id === s.ids[0]);
    /* items the person just told the chat assistant about are not news to them */
    if (!first || String(first.fp || '').startsWith('chat-') || diffDays(first.date, today) > 70 || !(s.cat === 'מנויים' || RE.sub.test(s.desc) || s.standing)) continue;
    const m = toMain(st, s.last.amount, s.last.cur);
    out.push({ id: 'new|' + s.key, type: 'newSub', tone: 'warn', cat: s.cat, amount: round2(m * 12), title: T('חיוב קבוע חדש: {d}', { d: s.desc }), text: T('{a} בחודש מאז {date}, כלומר {y} בשנה. אם הצטרפתם רק לניסיון, זה הזמן לבטל.', { a: fmtN(m, cur), date: dmy(first.date), y: fmtN(m * 12, cur) }), go: 'tx' });
  }
  /* 4. charges that look doubled */
  const dups = st.txns.filter(t => t.review && t.review.type === 'dup');
  if (dups.length) out.push({ id: 'dup|' + dups.map(t => t.id).sort().join(','), type: 'dup', tone: 'bad', amount: round2(sum(dups, t => Math.abs(toMain(st, t.amount, t.cur)))), title: dups.length === 1 ? T('חיוב אחד נראה כפול') : T('{n} חיובים נראים כפולים', { n: dups.length }), text: T('סכום זהה מאותו מקום בתוך כמה ימים, בסך {a}. בדקו שלא חויבתם פעמיים.', { a: fmtN(sum(dups, t => Math.abs(toMain(st, t.amount, t.cur))), cur) }), go: 'review' });
  /* 5. bank fees and interest in the last 3 months */
  const since = addDays(today, -91), fees = st.txns.filter(t => t.amount < 0 && t.date >= since && t.date <= today && t.cat === 'עמלות וריבית' && SPEND_KINDS.includes(t.kind));
  const feeSum = -sum(fees, t => toMain(st, t.amount, t.cur));
  if (feeSum >= 30) out.push({ id: 'fees|' + ymOf(today), type: 'fees', tone: 'warn', cat: 'עמלות וריבית', amount: round2(feeSum * 4), title: T('{a} עמלות וריבית ב-3 חודשים', { a: fmtN(feeSum, cur) }), text: T('בשנה זה בערך {y}. אפשר לבקש מהבנק מסלול עמלות זול יותר, או לעבור לבנק דיגיטלי.', { y: fmtN(feeSum * 4, cur) }), go: 'ops' });
  /* 6. one unusually large purchase this month */
  if (cm) {
    const byCat = {};
    for (const t of st.txns) if (t.amount < 0 && t.kind === 'normal' && t.date <= today && !t.series) (byCat[t.cat] = byCat[t.cat] || []).push(t);
    let big = null;
    for (const [c, g] of Object.entries(byCat)) {
      if (g.length < 4 || FLEX_SKIP.has(c)) continue;
      const med = median(g.map(t => -toMain(st, t.amount, t.cur)));
      for (const t of g) { const x = -toMain(st, t.amount, t.cur); if (ymOf(t.date) === cm && x >= 500 && x >= med * 4 && (!big || x > big.x)) big = { t, x, med }; }
    }
    if (big) out.push({ id: 'big|' + big.t.id, type: 'big', tone: 'info', cat: big.t.cat, amount: round2(big.x), title: T('הוצאה חריגה: {d}', { d: big.t.desc }), text: T('{a} ב-{date}. קנייה רגילה ב{c} היא בערך {m}.', { a: fmtN(big.x, cur), date: dmy(big.t.date), c: T(big.t.cat), m: fmtN(big.med, cur) }), go: 'tx', ym: ymOf(big.t.date) });
  }
  const seen = st.seen || {};
  const rank = { bad: 0, warn: 1, info: 2, good: 3 };
  const list = out.filter(x => !seen[x.id]).sort((a, b) => rank[a.tone] - rank[b.tone] || b.amount - a.amount);
  return { items: list, latest, month: cm || ym };
};
MP.dismissInsight = function (st, id, today) { st.seen = st.seen || {}; st.seen[id] = today; const ks = Object.keys(st.seen); if (ks.length > 300) for (const k of ks.slice(0, ks.length - 300)) delete st.seen[k]; };
const fmtN = (n, c) => { try { return new Intl.NumberFormat(MP.lang === 'en' ? 'en-IL' : 'he-IL', { style: 'currency', currency: c || 'ILS', maximumFractionDigits: 0 }).format(Math.round(n)); } catch (e) { return String(Math.round(n)); } };
const dmy = s => `${+s.slice(8, 10)}/${+s.slice(5, 7)}`;
const monthLabel = ym => { try { return new Date(Date.UTC(+ym.slice(0, 4), +ym.slice(5) - 1, 1)).toLocaleDateString(MP.lang === 'en' ? 'en-IL' : 'he-IL', { month: 'long', timeZone: 'UTC' }); } catch (e) { return ym; } };

/* ---------- "your week": how much is left to spend this week on day-to-day things ---------- */
/* day-to-day = categories that are not fixed needs, and not recurring charges. The month's amount is the budget
   the person set for those categories, or else the average of the last 3 months with data. */
MP.week = function (st, today) {
  const ym = ymOf(today), cur = st.settings.cur;
  const flex = t => t.amount < 0 && SPEND_KINDS.includes(t.kind) && t.kind !== 'card_nodetail' && !t.series && !FLEX_SKIP.has(t.cat);
  const val = t => -toMain(st, t.amount, t.cur);
  const months = spendMonths(st, today).filter(m => m < ym).slice(0, 3);
  const buds = Object.entries(st.settings.budgets || {}).filter(([c]) => !FLEX_SKIP.has(c) && CAT_OUT.includes(c));
  let budget = 0, basis = '';
  if (buds.length) { budget = sum(buds, ([, b]) => +b); basis = 'budget'; }
  else if (months.length) { budget = sum(months, m => sum(st.txns.filter(t => ymOf(t.date) === m && flex(t)), val)) / months.length; basis = 'avg'; }
  if (!(budget > 0)) return null;
  const dow = new Date(D(today)).getUTCDay(); /* 0 = Sunday, the first day of the Israeli week */
  let ws = addDays(today, -dow); if (ws.slice(0, 7) !== ym) ws = ym + '-01';
  const end = monthEnd(ym), we = addDays(ws, 6) > end ? end : addDays(ws, 6);
  const inMonth = st.txns.filter(t => ymOf(t.date) === ym && t.date <= today && flex(t));
  const spentBefore = sum(inMonth.filter(t => t.date < ws), val), spentWeek = sum(inMonth.filter(t => t.date >= ws), val);
  const daysLeft = diffDays(ws, end) + 1, weekDays = diffDays(ws, we) + 1;
  const allow = Math.max(0, (budget - spentBefore) * weekDays / daysLeft);
  const latest = st.txns.reduce((m, t) => t.date <= today && t.date > m ? t.date : m, '');
  const top = {}; for (const t of inMonth.filter(t => t.date >= ws)) top[t.cat] = (top[t.cat] || 0) + val(t);
  return { cur, budget: round2(budget), basis, months: months.length, spentMonth: round2(spentBefore + spentWeek), weekStart: ws, weekEnd: we, allow: round2(allow), spent: round2(spentWeek), left: round2(allow - spentWeek), daysLeftWeek: diffDays(today, we) + 1, latest, stale: !latest || latest < ws, top: Object.entries(top).sort((a, b) => b[1] - a[1]).slice(0, 3).map(([c, x]) => ({ cat: c, amount: round2(x) })) };
};

/* ---------- quick check of new transactions: confirm the category with one tap ---------- */
MP.quickList = function (st, today) {
  const A = Object.fromEntries(st.accounts.map(a => [a.id, a]));
  const latest = st.txns.reduce((m, t) => t.date <= today && t.date > m ? t.date : m, '');
  const from = latest ? addDays(latest, -45) : today;
  return st.txns.filter(t => !t.ok && !t.catUser && A[t.acc] && ['normal', 'refund'].includes(t.kind) && t.date >= from && t.date <= today)
    .sort((a, b) => b.date.localeCompare(a.date) || a.id.localeCompare(b.id));
};
MP.confirmTxn = function (st, ids) { const s = new Set([].concat(ids)); for (const t of st.txns) if (s.has(t.id)) t.ok = true; };
/* the categories to offer first for a transaction: its guess, then categories used for similar names, then the common ones */
MP.catChoices = function (st, t, n = 8) {
  const list = t.amount > 0 && t.kind !== 'refund' ? CAT_IN : CAT_OUT, cnt = {};
  for (const x of st.txns) if (x.cat && list.includes(x.cat) && Math.sign(x.amount) === Math.sign(t.amount)) cnt[x.cat] = (cnt[x.cat] || 0) + 1;
  const order = [t.cat, ...list.slice().sort((a, b) => (cnt[b] || 0) - (cnt[a] || 0))].filter((c, i, a) => c && list.includes(c) && a.indexOf(c) === i);
  return order.slice(0, n);
};
MP.CAT_ICON = { 'דיור': '🏠', 'משכנתא והלוואות': '🏦', 'מזון וסופר': '🛒', 'אוכל בחוץ': '🍽️', 'תחבורה ורכב': '🚗', 'חשבונות ותקשורת': '💡', 'ביטוחים': '🛡️', 'בריאות': '🩺', 'חינוך וילדים': '🎒', 'מנויים': '📺', 'קניות': '🛍️', 'פנאי ונופש': '🎡', 'עמלות וריבית': '🏧', 'מיסים ואגרות': '🧾', 'תרומות': '💝', 'משיכות מזומן': '💵', 'אחר': '📦', 'משכורת': '💼', 'שכירות נכנסת': '🔑', 'קצבאות והחזרים': '↩️', 'הכנסה אחרת': '➕', [CAT_NODETAIL]: '💳' };

const V1CAT = { 'Housing': 'דיור', 'Groceries': 'מזון וסופר', 'Eating out': 'אוכל בחוץ', 'Transport': 'תחבורה ורכב', 'Bills & utilities': 'חשבונות ותקשורת', 'Health & fitness': 'בריאות', 'Debt payments': 'משכנתא והלוואות', 'Subscriptions': 'מנויים', 'Shopping': 'קניות', 'Entertainment': 'פנאי ונופש', 'Other': 'אחר', 'Salary': 'משכורת', 'Side income': 'הכנסה אחרת', 'Other income': 'הכנסה אחרת' };
/* ---------- live exchange rates (NIS against US dollar and euro) ----------
   Turns the answer of a public rates service into { USD, EUR } = shekels for 1 unit, plus the daily change in % (when given),
   the date of the rate and the source. Returns null when the answer is not usable, so the page can try the next source. */
MP.FX_SOURCES = {
  boi: 'https://boi.org.il/PublicApi/GetExchangeRates?asJson=true',
  ecb: 'https://api.frankfurter.dev/v1/latest?base=EUR&symbols=ILS,USD',
  erapi: 'https://open.er-api.com/v6/latest/ILS'
};
MP.fxParse = function (src, j) {
  const ok = x => typeof x === 'number' && isFinite(x) && x > 0.5 && x < 50, r = { src, chg: {} };
  try {
    if (src === 'boi') {
      for (const e of j.exchangeRates || []) if (e.key === 'USD' || e.key === 'EUR') {
        r[e.key] = +e.currentExchangeRate / (+e.unit || 1);
        if (isFinite(+e.currentChange)) r.chg[e.key] = +e.currentChange;
        if (e.lastUpdate && (!r.date || e.lastUpdate > r.date)) r.date = String(e.lastUpdate);
      }
    } else if (src === 'ecb') {
      r.EUR = +j.rates.ILS; r.USD = j.rates.USD > 0 ? +j.rates.ILS / +j.rates.USD : NaN; r.date = String(j.date || '');
    } else if (src === 'erapi') {
      if (j.result && j.result !== 'success') return null;
      r.USD = 1 / +j.rates.USD; r.EUR = 1 / +j.rates.EUR;
      r.date = j.time_last_update_unix ? new Date(j.time_last_update_unix * 1000).toISOString() : String(j.time_last_update_utc || '');
    } else return null;
  } catch (e) { return null; }
  if (!ok(r.USD) || !ok(r.EUR)) return null;
  r.USD = +r.USD.toPrecision(6); r.EUR = +r.EUR.toPrecision(6);
  return r;
};

/* ---------- savings goals ----------
   A goal is something the household is saving for: { id, name, target, saved, date (optional), created }.
   The plan compares what each goal needs per month with what the household usually keeps at the end of a month
   (average of income minus expenses over the last 3 full months that have data). Goals with a date are planned
   first, earliest date first; goals without a date share what is left over. */
MP.addGoal = function (st, g) {
  const x = { id: 'g' + newId(), name: String(g.name || '').trim().slice(0, 80) || 'יעד', target: Math.abs(round2(+g.target || 0)), saved: Math.max(0, round2(+g.saved || 0)), date: /^\d{4}-\d\d-\d\d$/.test(g.date || '') ? g.date : null, created: g.created || new Date().toISOString() };
  if (!(x.target > 0)) return null;
  st.goals = st.goals || []; st.goals.push(x); return x;
};
/* whole months of saving left until a date: Dec 11 -> Jun 1 is 5, anything later this month is 1 */
const ceilM = x => Math.ceil(x - 1e-3); /* 30.00007 months of rounded money is 30 months */
const monthsLeft = (today, date) => Math.max(1, (+date.slice(0, 4) - +today.slice(0, 4)) * 12 + (+date.slice(5, 7) - +today.slice(5, 7)) - (+date.slice(8, 10) < +today.slice(8, 10) ? 1 : 0));
MP.monthsLeft = monthsLeft;
/* what the household usually keeps per month: average (income - expenses) of the last 3 full months with data */
MP.saveCapacity = function (st, today) {
  const ym = ymOf(today), months = [];
  for (let k = 1; k <= 12 && months.length < 3; k++) { const m = addM(ym, -k), v = MP.budgetView(st, m); if (v.inc || v.exp) months.push({ ym: m, net: v.net, inc: v.inc, exp: v.exp }); }
  if (!months.length) return { value: null, months };
  return { value: round2(Math.max(0, sum(months, m => m.net) / months.length)), avg: round2(sum(months, m => m.net) / months.length), months };
};
MP.goalPlan = function (st, today) {
  const cap = MP.saveCapacity(st, today), C = cap.value;
  const goals = (st.goals || []).map(g => {
    const remaining = round2(Math.max(0, g.target - g.saved)), pct = g.target > 0 ? Math.min(100, Math.round(g.saved / g.target * 100)) : 0;
    return { g, remaining, pct, monthly: null, months: null, status: remaining <= 0 ? 'done' : 'open', eta: null, affordable: null, newDate: null };
  });
  const open = goals.filter(x => x.status === 'open');
  const dated = open.filter(x => x.g.date).sort((a, b) => a.g.date.localeCompare(b.g.date) || a.g.id.localeCompare(b.g.id));
  const undated = open.filter(x => !x.g.date);
  let used = 0;
  for (const x of dated) {
    if (x.g.date <= today) { x.status = 'late'; x.months = 0; x.monthly = x.remaining; }
    else { x.months = monthsLeft(today, x.g.date); x.monthly = round2(x.remaining / x.months); }
    if (C === null) { if (x.status !== 'late') x.status = 'nodata'; used += x.monthly; continue; }
    const free = Math.max(0, C - used); x.affordable = round2(Math.min(free, x.monthly));
    if (x.status !== 'late') x.status = used + x.monthly <= C * .85 ? 'ok' : used + x.monthly <= C ? 'tight' : 'over';
    if ((x.status === 'over' || x.status === 'late') && free > 0) x.newDate = addMonths(today, ceilM(x.remaining / free));
    used += x.monthly;
  }
  const needDated = round2(sum(dated, x => x.monthly));
  const left = C === null ? null : round2(Math.max(0, C - needDated));
  for (const x of undated) {
    x.status = 'nodate';
    if (left) { x.monthly = round2(left / undated.length); x.months = ceilM(x.remaining / x.monthly); x.eta = addMonths(today, x.months); }
  }
  /* how fast each goal comes true if the plan is kept, and the fastest it could be if all of the monthly leftover went to it */
  for (const x of open) {
    if (x.status === 'ok' || x.status === 'tight' || x.status === 'nodata') { x.etaMonths = x.months; x.etaDate = x.g.date; }
    else if (x.newDate) { x.etaMonths = monthsLeft(today, x.newDate); x.etaDate = x.newDate; }
    else if (x.eta) { x.etaMonths = x.months; x.etaDate = x.eta; }
    else { x.etaMonths = null; x.etaDate = null; }
    x.fastMonths = C ? ceilM(x.remaining / C) : null;
  }
  const total = round2(sum(open, x => x.monthly || 0));
  return { capacity: cap, goals, needDated, left, total, gap: C === null ? null : round2(Math.max(0, needDated - C)), saved: round2(sum(goals, x => x.g.saved)), target: round2(sum(goals, x => x.g.target)) };
};

/* ---------- untrusted saved data (backup files, old saves) ----------
   A backup file can come from anywhere, so nothing in it is trusted: every field is rebuilt from a fixed list,
   ids may only hold letters, digits and - _ . #, numbers must be real numbers, dates must look like dates.
   Anything else is dropped. This keeps a crafted file from putting HTML or script into the page. */
MP.sanitize = function (raw) {
  const st = MP.newState();
  const isObj = v => !!v && typeof v === 'object' && !Array.isArray(v);
  const arr = v => Array.isArray(v) ? v.filter(isObj) : [];
  const ID = v => typeof v === 'string' && /^[\w.#-]{1,100}$/.test(v) && !/^(__proto__|constructor|prototype)$/.test(v) ? v : null;
  const STR = (v, n = 300) => typeof v === 'string' ? v.slice(0, n) : typeof v === 'number' && isFinite(v) ? String(v) : '';
  const NUM = v => typeof v === 'number' && isFinite(v) ? v : typeof v === 'string' && v.trim() !== '' && isFinite(+v) ? +v : null;
  const INT = (v, lo, hi) => { const n = NUM(v); return n !== null && Number.isInteger(n) && n >= lo && n <= hi ? n : null; };
  const DATE = v => typeof v === 'string' && /^\d{4}-\d\d-\d\d$/.test(v) ? v : null;
  const TIME = v => typeof v === 'string' && /^\d{4}-\d\d-\d\d(T[\d:.]+(Z|[+-]\d\d:?\d\d)?)?$/.test(v) ? v : null;
  const CUR = v => typeof v === 'string' && /^[A-Z]{3}$/.test(v) ? v : null;
  const WORD = v => typeof v === 'string' && /^[\w-]{1,40}$/.test(v) ? v : null;
  const KEY = v => typeof v === 'string' && v.length <= 200 && v !== '__proto__' && v !== 'constructor' && v !== 'prototype';
  const put = (o, k, v) => { if (v !== null && v !== undefined && v !== '') o[k] = v; };
  if (!isObj(raw)) return st;
  if (raw.demo === true) st.demo = true;

  const s = isObj(raw.settings) ? raw.settings : {};
  st.settings.cur = ['ILS', 'USD', 'EUR'].includes(s.cur) ? s.cur : 'ILS';
  if (isObj(s.fx)) for (const [c, r] of Object.entries(s.fx)) if (CUR(c)) st.settings.fx[c] = Math.max(0, NUM(r) || 0);
  st.settings.buffer = Math.max(0, NUM(s.buffer) || 0);
  st.settings.goal = Math.max(0, NUM(s.goal) || 0);
  st.settings.planInc = Math.max(0, NUM(s.planInc) || 0);
  if (isObj(s.budgets)) for (const [c, b] of Object.entries(s.budgets)) if (KEY(c) && NUM(b) > 0) st.settings.budgets[c] = NUM(b);
  if (isObj(s.subs)) for (const [k, v] of Object.entries(s.subs)) if (KEY(k) && ['cancel', 'keep', 'cancelled'].includes(v)) st.settings.subs[k] = v;

  for (const a of arr(raw.accounts)) {
    const id = ID(a.id); if (!id || st.accounts.some(x => x.id === id)) continue;
    const acc = { id, name: STR(a.name, 120) || 'חשבון', type: MP.ACC_TYPES[a.type] ? a.type : 'bank', cur: CUR(a.cur) || 'ILS',
      balance: NUM(a.balance), balAsOf: DATE(a.balAsOf), balSrc: WORD(a.balSrc), billingDay: INT(a.billingDay, 1, 31), payFrom: ID(a.payFrom), last4: STR(a.last4, 4).replace(/\D/g, '') };
    put(acc, 'sync', ID(a.sync));
    if (isObj(a.map)) { const m = {}; for (const [k, v] of Object.entries(a.map)) if (WORD(k)) { if (k === 'names') m.names = STR(v, 4000); else if (INT(v, -1, 999) !== null) m[k] = INT(v, -1, 999); else if (WORD(v) || CUR(v)) m[k] = v; } acc.map = m; }
    st.accounts.push(acc);
  }
  const accIds = new Set(st.accounts.map(a => a.id));
  for (const a of st.accounts) if (a.payFrom && !accIds.has(a.payFrom)) a.payFrom = null;

  const seen = new Set();
  for (const t of arr(raw.txns)) {
    const id = ID(t.id), acc = ID(t.acc), date = DATE(t.date), amount = NUM(t.amount);
    if (!id || seen.has(id) || !accIds.has(acc) || !date || amount === null) continue;
    seen.add(id);
    const x = { id, acc, fp: ID(t.fp) || 'm' + newId(), added: TIME(t.added) || '2026-01-01T00:00:00Z', date, desc: STR(t.desc, 300), amount: round2(amount), cur: CUR(t.cur) || 'ILS' };
    put(x, 'imp', ID(t.imp)); put(x, 'line', INT(t.line, 0, 1e7)); put(x, 'details', STR(t.details, 300));
    put(x, 'chargeDate', DATE(t.chargeDate)); if (t.chargeEst === true) x.chargeEst = true;
    if (NUM(t.origAmount) !== null && CUR(t.origCur)) { x.origAmount = NUM(t.origAmount); x.origCur = CUR(t.origCur); }
    if (isObj(t.inst)) { const n = INT(t.inst.n, 2, 360), k = INT(t.inst.k, 1, 360); if (n && k && k <= n) x.inst = { k, n }; }
    put(x, 'instTotal', NUM(t.instTotal));
    if (typeof t.cat === 'string') x.cat = STR(t.cat, 80);
    if (t.catUser === true) x.catUser = true; if (t.rec === true) x.rec = true; if (t.ok === true) x.ok = true;
    if (isObj(t.resolved)) { const r = {}; for (const [k, v] of Object.entries(t.resolved)) if (WORD(k) && WORD(v)) r[k] = v; x.resolved = r; }
    st.txns.push(x);
  }

  for (const i of arr(raw.imports)) {
    const id = ID(i.id); if (!id || st.imports.some(x => x.id === id)) continue;
    const x = { id, acc: ID(i.acc), file: STR(i.file, 200), hash: WORD(i.hash), at: TIME(i.at) || '2026-01-01T00:00:00Z' };
    for (const k of ['rows', 'added', 'dup', 'errors', 'skipped', 'pending']) if (i[k] !== undefined) x[k] = INT(i[k], 0, 1e7) || 0;
    put(x, 'sync', ID(i.sync));
    st.imports.push(x);
  }

  for (const p of arr(raw.plans)) {
    const id = ID(p.id), acc = ID(p.acc), date = DATE(p.date), n = INT(p.n, 2, 360), total = NUM(p.total);
    if (!id || !accIds.has(acc) || !date || !n || total === null) continue;
    st.plans.push({ id, acc, desc: STR(p.desc, 300), date, n, total: Math.abs(round2(total)), cur: CUR(p.cur) || 'ILS', cat: STR(p.cat, 80), manual: p.manual === true, added: TIME(p.added) || '2026-01-01T00:00:00Z' });
  }

  if (isObj(raw.rules)) for (const [k, v] of Object.entries(raw.rules)) if (KEY(k) && typeof v === 'string') st.rules[k] = STR(v, 80);
  if (isObj(raw.actions)) for (const [k, v] of Object.entries(raw.actions)) if (KEY(k) && isObj(v) && WORD(v.status)) st.actions[k] = { status: v.status, at: DATE(v.at) || '2026-01-01', claimed: NUM(v.claimed) || 0, before: NUM(v.before) || 0 };
  if (isObj(raw.seen)) { st.seen = {}; for (const [k, v] of Object.entries(raw.seen).slice(-300)) if (KEY(k) && DATE(v)) st.seen[k] = v; }
  st.deletedFps = (Array.isArray(raw.deletedFps) ? raw.deletedFps : []).map(ID).filter(Boolean);

  for (const g of arr(raw.goals)) {
    const id = ID(g.id), target = NUM(g.target); if (!id || st.goals.some(x => x.id === id) || !(target > 0) || st.goals.length >= 100) continue;
    st.goals.push({ id, name: STR(g.name, 80) || 'יעד', target: round2(target), saved: Math.max(0, round2(NUM(g.saved) || 0)), date: DATE(g.date), created: TIME(g.created) || '2026-01-01T00:00:00Z' });
  }

  /* financial planning screen: saved what-if scenarios and tax assumptions (numbers only) */
  const PLAN_KEYS = ['monthlyNet', 'initial', 'deposit', 'salary', 'expense', 'loan', 'buy', 'down', 'rate', 'term', 'newRent', 'sale', 'closeDebt', 'lostRent', 'freedPayment', 'costs', 'years', 'annual', 'payout', 'rent', 'goal'];
  for (const p of arr(raw.scenarios)) {
    const id = ID(p.id), inp = isObj(p.inputs) ? p.inputs : null; if (!id || !inp || st.scenarios.some(x => x.id === id) || st.scenarios.length >= 100) continue;
    const inputs = { name: STR(inp.name, 100) }; let ok = true;
    for (const k of PLAN_KEYS) { const n = NUM(inp[k]); if (n === null) { ok = false; break; } inputs[k] = n; }
    if (ok) st.scenarios.push({ id, date: DATE(p.date) || '2026-01-01', currency: CUR(p.currency) || 'ILS', inputs });
  }
  if (isObj(raw.planningTax)) { const t = {}; for (const k of ['gross', 'rate', 'points', 'value', 'other']) t[k] = Math.max(0, NUM(raw.planningTax[k]) || 0); st.planningTax = t; }

  for (const c of arr(raw.conns)) {
    const id = ID(c.id); if (!id || !MP.BANKS[c.company] || st.conns.some(x => x.id === id)) continue;
    const x = { id, company: c.company, name: STR(c.name, 120) || MP.bankName(c.company), target: ID(c.target), months: INT(c.months, 1, 24) || 3, accMap: {}, showBrowser: c.showBrowser === true };
    if (isObj(c.accMap)) for (const [k, v] of Object.entries(c.accMap)) if (KEY(k) && ID(v)) x.accMap[k] = v;
    for (const k of ['created', 'lastSync', 'lastOk']) put(x, k, TIME(c[k]));
    x.lastError = isObj(c.lastError) ? { type: WORD(c.lastError.type) || 'GENERIC', msg: STR(c.lastError.msg, 300) } : null;
    if (isObj(c.lastResult)) x.lastResult = { added: INT(c.lastResult.added, 0, 1e7) || 0, dup: INT(c.lastResult.dup, 0, 1e7) || 0, pending: INT(c.lastResult.pending, 0, 1e7) || 0 };
    st.conns.push(x);
  }
  return st;
};

/* the original file rows kept for one import: { names: [text], rows: [[text]] } */
MP.sanitizeRaw = function (r) {
  if (!r || typeof r !== 'object' || !Array.isArray(r.names) || !Array.isArray(r.rows)) return null;
  const cell = v => typeof v === 'string' ? v.slice(0, 500) : typeof v === 'number' && isFinite(v) ? String(v) : '';
  return { names: r.names.slice(0, 200).map(cell), rows: r.rows.slice(0, 100000).filter(Array.isArray).map(x => x.slice(0, 200).map(cell)) };
};
MP.migrateV1 = function (data) {
  const st = MP.newState(), s = data.settings || {};
  st.settings.cur = ['ILS', 'USD', 'EUR'].includes(s.cur) ? s.cur : 'ILS';
  for (const [c, r] of Object.entries(s.fx || {})) st.settings.fx[c] = +r || 0;
  st.settings.goal = +s.goal || 0;
  for (const [c, b] of Object.entries(s.budgets || {})) if (V1CAT[c]) st.settings.budgets[V1CAT[c]] = b;
  const acc = MP.addAccount(st, { id: 'legacy', name: 'רשומות מגרסה קודמת', type: 'cash', cur: st.settings.cur });
  for (const [k, v] of Object.entries(data)) {
    if (!/^m-\d{4}-\d\d$/.test(k) || !Array.isArray(v && v.items)) continue;
    for (const e of v.items) {
      if (!e || !/^\d{4}-\d\d-\d\d$/.test(e.d) || !(e.a > 0)) continue;
      st.txns.push({ id: 't' + (e.id || newId()), acc: acc.id, fp: 'm' + (e.id || newId()), added: '2026-01-01T00:00:00Z', date: e.d, desc: e.n || V1CAT[e.c] || e.c, amount: e.t === 'in' ? e.a : -e.a, cur: e.cu || s.cu0 || st.settings.cur, cat: V1CAT[e.c] || e.c, catUser: true, rec: !!e.r });
    }
  }
  MP.reconcile(st); return st;
};

if (typeof module !== 'undefined' && module.exports) module.exports = MP; else root.MP = MP;
})(typeof window !== 'undefined' ? window : this);
