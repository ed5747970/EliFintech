/* Money Plan chat assistant, part 2: questions about the person's own money, answered from the data on this device.
   "כמה הוצאתי על סופר החודש?", "השוואה לחודש שעבר", "איפה אני חורג?", "כמה נשאר לי השבוע?", "אפשר לקנות ב-3,000?",
   "מה המנויים שלי?", "איך לחסוך?", plus two commands that change data after the person agrees:
   "כל מה ששופרסל זה סופר" (a rule for a business) and "תקציב לאוכל בחוץ 800".
   Pure logic, no DOM. Loaded after assistant.js; Engine.handle() asks Ask.handle() first. Nothing is sent anywhere. */
(function (root) {
'use strict';
const A = root && root.MPAssistant;
if (!A) return;

const pad = n => String(n).padStart(2, '0');
const dim = (y, m) => new Date(Date.UTC(y, m, 0)).getUTCDate();
const D = s => Date.UTC(+s.slice(0, 4), +s.slice(5, 7) - 1, +s.slice(8, 10));
const iso = t => { const d = new Date(t); return `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}`; };
const addDays = (s, k) => iso(D(s) + k * 864e5);
const addM = (ym, k) => { const t = +ym.slice(0, 4) * 12 + +ym.slice(5, 7) - 1 + k; return `${Math.floor(t / 12)}-${pad(t % 12 + 1)}`; };
const mEnd = ym => `${ym}-${pad(dim(+ym.slice(0, 4), +ym.slice(5, 7)))}`;
const dmy = d => `${+d.slice(8, 10)}/${+d.slice(5, 7)}`;
const W = (s) => new RegExp('(?:^|[^\\p{L}])[ובהלמשכ]{0,2}(?:' + s + ')(?=$|[^\\p{L}])', 'iu');
const GO = ['home', 'budget', 'tx', 'goals', 'ops', 'review', 'accounts', 'add', 'plan'];

/* ---------- what kind of question ---------- */
const Q_START = /^\s*(?:ו?(?:כמה|מה|איפה|במה|על מה|האם|אפשר|אני יכול|אני יכולה|יכול|יכולה|נוכל|אוכל|איך|למה|מתי|תראה|תראי|הראה|תן לי|תני לי|תשווה|תשווי|השווה|השוואה|תסכם|תגיד|תגידי)|how|what|where|which|can|could|should|am i|do i|did i|show|compare|why|when|is my|are my)(?=$|[^\p{L}])/iu;
const R = {
  spent: W('הוצאתי|הוצאנו|הוצאת|הוצאתם|יצא|יצאו|שילמתי|שילמנו|עלה לי|עלה לנו|עלו לי|הלך|הלכו|הוצאות|הוצאה|spend|spent|spending|pay for|paid for'),
  earned: W('נכנס|נכנסו|הרווחתי|הרווחנו|קיבלתי|קיבלנו|הכנסה|הכנסות|earn|earned|income|made'),
  compare: W('השוואה|השווה|תשווה|תשווי|לעומת|מול|בהשוואה|compare|compared|versus|vs'),
  over: W('חורג|חורגת|חורגים|חריגה|חריגות|מבזבז|מבזבזת|מבזבזים|בזבוז|הכי הרבה|יותר מדי|overspend|overspending|over budget|too much|the most'),
  left: W('נשאר לי|נשאר לנו|נשארו לי|נשאר|נותר|left to spend|safe to spend|left|remaining'),
  afford: W('להרשות|מרשה|לקנות|לקנות ב|לשלם|afford|buy'),
  subs: /(?:חיוב|תשלומ|הוצא|הורא)\S*\s+ה?קבוע|מנוי|subscription|recurring|standing order|fixed cost/iu,
  subsOld: W('מנויים|מנוי|חיובים קבועים|הוראות קבע|הוראת קבע|תשלומים קבועים|הוצאות קבועות|subscriptions?|recurring|standing orders?|fixed costs'),
  tips: W('לחסוך|לחסכון|חיסכון|לקצץ|לצמצם|להוריד הוצאות|טיפ|טיפים|הזדמנויות|save|saving|cut back|cut costs|tips?'),
  balance: W('יתרה|היתרה|יתרות|שווי|הון|כמה כסף יש|כמה יש לי|balance|net worth|how much money do i have'),
  goals: W('יעד|יעדים|היעד|היעדים|goal|goals'),
  forecast: W('מינוס|תחזית|צפוי|צפויה|בחודש הבא|בחודש הקרוב|30 יום|forecast|overdraft|next month|coming month|cover'),
  bigs: W('הגדולות|הגדולה|הכי גדולות|הכי גדולה|הכי יקרות|biggest|largest')
};
const has = (re, s) => re.test(s);

/* ---------- which days ---------- */
const MONTHS = [/^(ינואר|january|jan)$/i, /^(פברואר|february|feb)$/i, /^(מרץ|מרס|march|mar)$/i, /^(אפריל|april|apr)$/i, /^(מאי|may)$/i, /^(יוני|june|jun)$/i, /^(יולי|july|jul)$/i, /^(אוגוסט|august|aug)$/i, /^(ספטמבר|september|sep|sept)$/i, /^(אוקטובר|october|oct)$/i, /^(נובמבר|november|nov)$/i, /^(דצמבר|december|dec)$/i];
function period(text, today, T, dflt) {
  const ym = today.slice(0, 7), mName = m => { try { return new Date(Date.UTC(+m.slice(0, 4), +m.slice(5) - 1, 1)).toLocaleDateString((root.MP || {}).lang === 'en' ? 'en-IL' : 'he-IL', { month: 'long', timeZone: 'UTC' }); } catch (e) { return m; } };
  if (has(W('חודש שעבר|בחודש הקודם|החודש הקודם|last month|previous month'), text)) { const p = addM(ym, -1); return { from: p + '-01', to: mEnd(p), label: T('בחודש שעבר'), ym: p, whole: true }; }
  if (has(W('שלושה חודשים|שלושת החודשים|3 חודשים|3 החודשים|רבעון|last 3 months|past 3 months|three months|quarter'), text)) return { from: addM(ym, -3) + '-01', to: mEnd(addM(ym, -1)), label: T('ב-3 החודשים האחרונים'), months: 3 };
  if (has(W('שנה האחרונה|12 חודשים|last year|past year|12 months'), text)) return { from: addDays(today, -365), to: today, label: T('בשנה האחרונה'), months: 12 };
  if (has(W('השנה|מתחילת השנה|this year|year to date'), text)) return { from: today.slice(0, 4) + '-01-01', to: today, label: T('מתחילת השנה') };
  if (has(W('השבוע|this week'), text)) { const dow = new Date(D(today)).getUTCDay(); return { from: addDays(today, -dow), to: today, label: T('השבוע') }; }
  if (has(W('אתמול|yesterday'), text)) { const y = addDays(today, -1); return { from: y, to: y, label: T('אתמול') }; }
  if (has(W('היום|today'), text)) return { from: today, to: today, label: T('היום') };
  for (const x of text.matchAll(/(?:^|[^\p{L}])(?:ב|in\s+)?-?(\p{L}+)/giu)) {
    const i = MONTHS.findIndex(r => r.test(x[1])); if (i < 0) continue;
    const y = i + 1 > +ym.slice(5) ? +ym.slice(0, 4) - 1 : +ym.slice(0, 4), m = `${y}-${pad(i + 1)}`;
    return { from: m + '-01', to: m === ym ? today : mEnd(m), label: T('ב{m}', { m: mName(m) }), ym: m, whole: m !== ym, named: true };
  }
  if (dflt === 'none') return null;
  return { from: ym + '-01', to: today, label: T('החודש'), ym, partial: true };
}

/* every line of spending or income between two dates, as the budget screen counts them */
function linesIn(MP, st, from, to) {
  const out = [];
  for (let m = from.slice(0, 7); m <= to.slice(0, 7); m = addM(m, 1)) for (const l of MP.budgetView(st, m).lines) if (!l.excluded && l.kind !== 'saving' && l.date >= from && l.date <= to) out.push(l);
  return out;
}
const spend = l => l.kind === 'refund' || l.kind === 'card_nodetail' || l.kind === 'plan' || l.main < 0 ? -l.main : 0;
const isIn = l => l.kind === 'normal' && l.main > 0;

/* ---------- what the question is about: a category, or a business name ---------- */
const QWORDS = new Set(('כמה מה איפה במה על האם אפשר איך למה מתי תראה תראי הראה תן תני לי לנו לך שלי שלנו אני אנחנו הוצאתי הוצאנו הוצאת הוצאתם יצא יצאו שילמתי שילמנו עלה עלו עולה הלך הלכו ' +
  'נכנס נכנסו הכנסה הכנסות הוצאות הוצאה החודש השבוע השנה היום אתמול חודש שעבר בחודש הקודם קודם האחרונים האחרונה החודשים חודשים שלושה שלושת סך הכל הכול בסך כסף ' +
  'ב ל מ ה ו ש כ זה זו את גם עד מאז כל השוואה לעומת מול תשווה תשווי סכום סה"כ בערך פעם ' +
  'how much many did do i we my our you spend spent spending on in at for this last month week year today yesterday the a an total so far money pay paid what was is are').split(/\s+/));
function aboutOf(MP, st, text) {
  const T = MP.T, norm = s => String(s).toLowerCase();
  /* a category named the way the app names it */
  const all = [...MP.CAT_OUT, ...MP.CAT_IN];
  const named = all.find(c => norm(text).includes(norm(c)) || norm(text).includes(norm(T(c))));
  /* the words left once question words are taken out: "שופרסל" in "כמה הוצאתי בשופרסל?" */
  const words = text.replace(/[?!.,"'״׳:;()]/g, ' ').split(/\s+/).filter(Boolean).filter(w => !QWORDS.has(w.toLowerCase()) && !/^\d/.test(w) && /\p{L}{2,}/u.test(w));
  const descs = st.txns.map(t => norm(t.desc));
  const strong = A.bestCat ? A.bestCat(text) : null;
  for (const w of words) {
    /* a word that names a kind of spending ("סופר") means the category, not a business that has it in its name ("סופר פארם"); brands are businesses */
    if (strong && strong.weight === undefined && !BRANDS.test(w) && A.bestCat(w)) continue;
    for (const v of [w, w.replace(/^[ובהלמשכ](?=\p{L}{2,})/u, ''), w.replace(/^[ובהלמשכ]{2}(?=\p{L}{2,})/u, '')]) {
      const k = norm(v);
      if (k.length >= 2 && !all.some(c => norm(c) === k) && descs.some(d => descHas(d, k))) return { word: v };
    }
  }
  if (named) return { cat: named };
  if (strong && strong.weight === undefined) return { cat: strong.cat, label: strong.label };
  return words.length ? { miss: words.join(' ') } : {};
}
/* businesses people write in Hebrew that show up in English on the statement */
const ALIAS = { 'וולט': 'wolt', 'נטפליקס': 'netflix', 'ספוטיפיי': 'spotify', 'ספוטיפי': 'spotify', 'אמזון': 'amazon', 'יוטיוב': 'youtube', 'עלי אקספרס': 'aliexpress', 'אובר': 'uber', 'גט': 'gett', 'איקאה': 'ikea', 'אפל': 'apple', 'גוגל': 'google' };
const keysOf = w => { const k = String(w).toLowerCase(); return ALIAS[k] ? [k, ALIAS[k]] : [k]; };
const descHas = (desc, w) => keysOf(w).some(k => String(desc).toLowerCase().includes(k));
const BRANDS = /וולט|wolt|תן ביס|נטפליקס|netflix|ספוטיפיי|spotify|יוטיוב|youtube/iu;
const matchAbout = (a, l) => a.cat ? l.cat === a.cat : a.word ? descHas(l.desc, a.word) : true;
const aboutName = (T, a) => a.word ? `"${a.word}"` : a.cat ? T(a.cat) : '';

/* ---------- the answers ---------- */
function bars(list, fmt) {
  const top = list.filter(x => x.v > 0).slice(0, 6), max = Math.max(1, ...top.map(x => x.v));
  return top.map(x => ({ l: x.l, v: Math.round(x.v / max * 100), t: fmt(x.v), b: x.b ? Math.round(Math.min(x.b, max) / max * 100) : undefined }));
}
const byCat = (ls, f) => { const o = {}; for (const l of ls) { const x = f(l); if (x) o[l.cat] = (o[l.cat] || 0) + x; } return Object.entries(o).sort((a, b) => b[1] - a[1]); };

function noData(T) { return { lines: [T('עוד אין לי תנועות לענות מהן. ייבאו קובץ מהבנק או מהאשראי, או ספרו לי על ההכנסות וההוצאות.')], go: { to: 'add', label: 'ייבוא קובץ' } }; }

const ANSWER = {
  spent(MP, st, q, today, fmt) {
    const T = MP.T, P = q.period, ls = linesIn(MP, st, P.from, P.to).filter(l => matchAbout(q.about, l));
    if (q.about.miss && !q.about.cat) return { lines: [T('לא מצאתי תנועות של "{w}". נסו שם של קטגוריה, למשל "כמה הוצאתי על סופר החודש?".', { w: q.about.miss })] };
    const total = ls.reduce((n, l) => n + spend(l), 0), n = ls.filter(l => spend(l) > 0).length;
    const out = { lines: [] };
    const who = aboutName(T, q.about);
    out.lines.push(who ? T('{p} יצאו {a} על {w} ({n} תנועות).', { p: P.label, a: fmt(total), w: who, n }) : T('{p} יצאו {a} ({n} תנועות).', { p: P.label, a: fmt(total), n }));
    /* the same days a month earlier, so "a lot" or "a little" means something */
    if (P.partial) {
      const pm = addM(P.ym, -1), day = Math.min(+today.slice(8, 10), dim(+pm.slice(0, 4), +pm.slice(5, 7)));
      const before = linesIn(MP, st, pm + '-01', `${pm}-${pad(day)}`).filter(l => matchAbout(q.about, l)).reduce((x, l) => x + spend(l), 0);
      if (before > 0) out.lines.push(T('באותם ימים בחודש שעבר: {a} ({d}).', { a: fmt(before), d: total >= before ? '+' + Math.round((total / before - 1) * 100) + '%' : '−' + Math.round((1 - total / before) * 100) + '%' }));
    }
    if (q.about.cat || q.about.word) {
      const big = ls.filter(l => spend(l) > 0).sort((a, b) => spend(b) - spend(a)).slice(0, 3);
      if (big.length > 1) out.lines.push(T('הגדולות: {l}.', { l: big.map(l => `${l.desc} ${fmt(spend(l))} (${dmy(l.date)})`).join(', ') }));
    } else out.bars = bars(byCat(ls, spend).map(([c, v]) => ({ l: T(c), v })), fmt);
    out.go = { to: 'budget', label: 'לתקציב' };
    return out;
  },
  earned(MP, st, q, today, fmt) {
    const T = MP.T, P = q.period, ls = linesIn(MP, st, P.from, P.to).filter(isIn);
    const total = ls.reduce((n, l) => n + l.main, 0);
    return { lines: [T('{p} נכנסו {a}.', { p: P.label, a: fmt(total) })], bars: bars(byCat(ls, l => l.main).map(([c, v]) => ({ l: T(c), v })), fmt), go: { to: 'budget', label: 'לתקציב' } };
  },
  compare(MP, st, q, today, fmt) {
    const T = MP.T, ym = today.slice(0, 7);
    /* this month so far against the same days last month; or a named month against the month before it */
    let a, b, la, lb;
    if (q.period && q.period.named && q.period.whole) { const m = q.period.ym, p = addM(m, -1); a = [m + '-01', mEnd(m)]; b = [p + '-01', mEnd(p)]; la = q.period.label; lb = T('בחודש שלפני'); }
    else { const p = addM(ym, -1), day = Math.min(+today.slice(8, 10), dim(+p.slice(0, 4), +p.slice(5, 7))); a = [ym + '-01', today]; b = [p + '-01', `${p}-${pad(day)}`]; la = T('החודש עד היום'); lb = T('באותם ימים בחודש שעבר'); }
    const A1 = linesIn(MP, st, ...a).filter(l => matchAbout(q.about, l)), B1 = linesIn(MP, st, ...b).filter(l => matchAbout(q.about, l));
    const sa = A1.reduce((n, l) => n + spend(l), 0), sb = B1.reduce((n, l) => n + spend(l), 0);
    if (!sa && !sb) return { lines: [T('אין מספיק נתונים לשני החודשים כדי להשוות.')] };
    const who = aboutName(T, q.about), out = { lines: [] };
    out.lines.push(T('{la}: {a}{w}. {lb}: {b}.', { la, a: fmt(sa), w: who ? T(' על {w}', { w: who }) : '', lb, b: fmt(sb) }));
    const d = sa - sb;
    if (sb > 0) out.lines.push(Math.abs(d) < sb * 0.03 ? T('כמעט אותו דבר.') : d > 0 ? T('יצא יותר: {a} ({p}%).', { a: fmt(d), p: Math.round(d / sb * 100) }) : T('יצא פחות: {a} ({p}%). כל הכבוד!', { a: fmt(-d), p: Math.round(-d / sb * 100) }));
    if (!q.about.cat && !q.about.word) {
      const ca = Object.fromEntries(byCat(A1, spend)), cb = Object.fromEntries(byCat(B1, spend));
      const diffs = [...new Set([...Object.keys(ca), ...Object.keys(cb)])].map(c => [c, (ca[c] || 0) - (cb[c] || 0)]).sort((x, y) => y[1] - x[1]);
      const up = diffs.filter(x => x[1] >= 50).slice(0, 2), dn = diffs.filter(x => x[1] <= -50).slice(-2).reverse();
      if (up.length) out.lines.push(T('עלו: {l}.', { l: up.map(([c, x]) => `${T(c)} +${fmt(x)}`).join(', ') }));
      if (dn.length) out.lines.push(T('ירדו: {l}.', { l: dn.map(([c, x]) => `${T(c)} −${fmt(-x)}`).join(', ') }));
      out.bars = bars(Object.entries(ca).sort((x, y) => y[1] - x[1]).map(([c, v]) => ({ l: T(c), v, b: cb[c] || 0 })), fmt);
      if (out.bars.length) out.legend = T('הפס: {la}. הקו: {lb}.', { la, lb });
    }
    out.go = { to: 'budget', label: 'לתקציב' };
    return out;
  },
  over(MP, st, q, today, fmt) {
    const T = MP.T, ym = today.slice(0, 7), bud = st.settings.budgets || {};
    const frac = +today.slice(8, 10) / dim(+ym.slice(0, 4), +ym.slice(5, 7));
    const now = Object.fromEntries(byCat(linesIn(MP, st, ym + '-01', today), spend));
    /* the usual month: the last 3 months that have data */
    const past = []; for (let k = 1; k <= 12 && past.length < 3; k++) { const m = addM(ym, -k), v = MP.budgetView(st, m); if (v.exp) past.push(v.byCat); }
    const rows = [];
    for (const [c, x] of Object.entries(now)) {
      const b = +bud[c] > 0 ? +bud[c] : null, avg = past.length ? past.reduce((n, p) => n + (p[c] || 0), 0) / past.length : null, ref = b || avg;
      if (!ref) continue;
      /* fixed bills come once a month, so they are compared with the whole month; the rest with the share of the month gone by */
      const exp = ['דיור', 'משכנתא והלוואות', 'ביטוחים', 'מנויים', 'חינוך וילדים', 'חשבונות ותקשורת'].includes(c) ? ref : ref * frac;
      if (x > exp * 1.1 && x - exp >= 100) rows.push({ c, x, ref, b: !!b, over: x - exp });
    }
    rows.sort((a, b) => b.over - a.over);
    if (!Object.keys(now).length) return noData(T);
    if (!rows.length) return { lines: [past.length || Object.keys(bud).length ? T('אין חריגות החודש. ההוצאות בכל הקטגוריות בקצב הרגיל.') : T('עוד אין לי חודש קודם או תקציב להשוות אליו. אפשר לקבוע תקציב, למשל "תקציב לאוכל בחוץ 800".')], go: { to: 'budget', label: 'לתקציב' } };
    const out = { lines: [rows.length === 1 ? T('קטגוריה אחת בקצב מהיר מהרגיל:') : T('ב-{n} קטגוריות ההוצאה מהירה מהרגיל:', { n: rows.length })] };
    for (const r of rows.slice(0, 4)) out.lines.push(r.b ? T('{c}: כבר {x}, מתוך תקציב של {b} לכל החודש.', { c: T(r.c), x: fmt(r.x), b: fmt(r.ref) }) : T('{c}: כבר {x}, וחודש רגיל שלם הוא {b}.', { c: T(r.c), x: fmt(r.x), b: fmt(r.ref) }));
    out.bars = bars(rows.map(r => ({ l: T(r.c), v: r.x, b: r.ref })), fmt);
    out.legend = T('הפס: החודש. הקו: התקציב או החודש הרגיל.');
    out.go = { to: 'budget', label: 'לתקציב' };
    return out;
  },
  left(MP, st, q, today, fmt) {
    const T = MP.T, w = MP.week(st, today), h = MP.home(st, today), out = { lines: [] };
    if (w) out.lines.push(w.left >= 0 ? T('השבוע נשארו {a} להוצאות היומיומיות (מתוך {b}), עוד {n} ימים.', { a: fmt(w.left), b: fmt(w.allow), n: w.daysLeftWeek }) : T('השבוע כבר יצאו {a} יותר ממה שתוכנן להוצאות היומיומיות.', { a: fmt(-w.left) }));
    if (h.avail.value !== null) out.lines.push(T('פנוי להקצאה ב-30 הימים הקרובים: {a}, אחרי כל החיובים הצפויים.', { a: fmt(h.avail.value) }));
    if (!out.lines.length) return { lines: [T('כדי לדעת כמה נשאר צריך יתרה בעו"ש ותקציב או חודש של נתונים. כתבו למשל "יש לי 8,000 בעו"ש".')] };
    out.go = { to: 'home', label: 'למסך הבית' };
    return out;
  },
  afford(MP, st, q, today, fmt) {
    const T = MP.T, amt = q.amount, h = MP.home(st, today), v = h.avail.value;
    if (!amt) return { lines: [T('כמה זה עולה? כתבו למשל "אפשר לקנות מקרר ב-4,000?".')] };
    if (v === null) return { lines: [T('כדי לענות אני צריך את היתרה בעו"ש. כתבו למשל "יש לי 8,000 בעו"ש".')] };
    const out = { lines: [] }, cap = MP.saveCapacity(st, today).value;
    if (amt <= v * 0.5) out.lines.push(T('כן. אחרי כל החיובים של 30 הימים הקרובים נשארים {v}, ו-{a} הם פחות מחצי מזה.', { v: fmt(v), a: fmt(amt) }));
    else if (amt <= v) out.lines.push(T('אפשר, אבל זה דוחק: נשארים {v} פנויים, ואחרי הקנייה יישארו {r}.', { v: fmt(v), r: fmt(v - amt) }));
    else out.lines.push(T('לא כרגע. פנויים {v}, כלומר חסרים {g}. בנקודה הנמוכה ({d}) היתרה צפויה להיות {m}.', { v: fmt(v), g: fmt(amt - v), d: dmy(h.avail.minDate), m: fmt(h.avail.min) }));
    if (cap > 0 && amt > v * 0.5) out.lines.push(T('אם תשימו בצד את מה שנשאר בדרך כלל בסוף חודש ({c}), זה ייקח בערך {n} חודשים. כתבו "יעד" עם שם וסכום ואעקוב.', { c: fmt(cap), n: Math.max(1, Math.ceil(Math.max(0, amt - v) / cap) || 1) }));
    if ((st.goals || []).some(g => g.target > g.saved)) out.lines.push(T('שימו לב: יש לכם יעדי חיסכון פתוחים, והקנייה יכולה לדחות אותם.'));
    out.go = { to: 'home', label: 'למסך הבית' };
    return out;
  },
  subs(MP, st, q, today, fmt) {
    const FIX = ['מנויים', 'חשבונות ותקשורת', 'ביטוחים', 'דיור', 'חינוך וילדים', 'בריאות', 'משכנתא והלוואות'];
    const T = MP.T, S = (st._series || []).filter(s => s.sign < 0 && (D(today) - D(s.last.date)) / 864e5 <= 62 && (s.standing || FIX.includes(s.cat) || (MP.RE && MP.RE.sub && MP.RE.sub.test(s.desc))));
    if (!S.length) return { lines: [st.txns.length ? T('לא מצאתי חיובים קבועים בחודשיים האחרונים.') : T('עוד אין לי תנועות לענות מהן. ייבאו קובץ מהבנק או מהאשראי, או ספרו לי על ההכנסות וההוצאות.')] };
    const list = S.map(s => ({ l: s.desc, v: MP.toMain(st, s.last.amount, s.last.cur), up: s.prev.length && s.last.amount > s.prev[s.prev.length - 1] * 1.04 })).sort((a, b) => b.v - a.v);
    const tot = list.reduce((n, x) => n + x.v, 0), up = list.filter(x => x.up);
    const out = { lines: [T('{n} חיובים קבועים, בסך {a} בחודש ({y} בשנה).', { n: list.length, a: fmt(tot), y: fmt(tot * 12) })] };
    if (up.length) out.lines.push(T('התייקרו לאחרונה: {l}.', { l: up.slice(0, 3).map(x => x.l).join(', ') }));
    out.bars = bars(list, fmt);
    out.go = { to: 'tx', label: 'לתנועות' };
    return out;
  },
  tips(MP, st, q, today, fmt) {
    const T = MP.T, o = MP.opportunities(st, today), open = o.ops.filter(x => x.status === 'open' || !x.status).slice(0, 3);
    const ins = MP.insights(st, today).items.filter(x => x.tone === 'bad' || x.tone === 'warn').slice(0, 2);
    if (!open.length && !ins.length) return { lines: [st.txns.length ? T('לא מצאתי כרגע משהו ברור לחסוך בו. רעיון: קבעו תקציב לקטגוריה הגדולה ביותר, ואני אגיד כשחורגים.') : T('עוד אין לי תנועות לענות מהן. ייבאו קובץ מהבנק או מהאשראי, או ספרו לי על ההכנסות וההוצאות.')] };
    const out = { lines: [] };
    if (o.totals.potential) out.lines.push(T('מצאתי דרכים לחסוך עד {a} בחודש, לפי אומדן:', { a: fmt(o.totals.potential) }));
    for (const x of open) out.lines.push(T('• {t}: בערך {a} בחודש. {s}', { t: x.title, a: fmt(x.monthly), s: x.step || '' }).trim());
    for (const x of ins) out.lines.push('• ' + x.title + '. ' + x.text);
    out.go = { to: 'ops', label: 'להזדמנויות' };
    return out;
  },
  balance(MP, st, q, today, fmt) {
    const T = MP.T, w = MP.netWorth(st, today), items = w.items.filter(i => i.value !== null);
    if (!items.length) return { lines: [T('עוד לא רשמתם יתרה. כתבו למשל "יש לי 15,000 בעו"ש ו-40 אלף בחיסכון".')] };
    const out = { lines: [T('השווי הנקי: {a}.', { a: fmt(w.total) })] };
    out.lines.push(items.map(i => `${i.acc.name}: ${fmt(i.value)}`).join(' · '));
    if (w.reasons.length) out.lines.push(T('חלקי: {r}.', { r: w.reasons.slice(0, 2).join(', ') }));
    out.go = { to: 'accounts', label: 'לחשבונות' };
    return out;
  },
  goals(MP, st, q, today, fmt) {
    const T = MP.T, p = MP.goalPlan(st, today);
    if (!p.goals.length) return { lines: [T('עוד אין יעדי חיסכון. כתבו למשל "רוצה לחסוך 30,000 לרכב עד יוני".')] };
    const out = { lines: [] };
    for (const x of p.goals.slice(0, 4)) out.lines.push(x.status === 'done' ? T('{n}: הושג!', { n: x.g.name }) : T('{n}: {p}% ({s} מתוך {t}){e}', { n: x.g.name, p: x.pct, s: fmt(x.g.saved), t: fmt(x.g.target), e: x.etaDate ? T(', צפוי ב-{d}', { d: x.etaDate.slice(5, 7) + '/' + x.etaDate.slice(0, 4) }) : '' }));
    if (p.gap) out.lines.push(T('כדי לעמוד בכל התאריכים חסרים {a} בחודש.', { a: fmt(p.gap) }));
    out.bars = p.goals.slice(0, 4).map(x => ({ l: x.g.name, v: x.pct, t: x.pct + '%' }));
    out.go = { to: 'goals', label: 'ליעדים' };
    return out;
  },
  forecast(MP, st, q, today, fmt) {
    const T = MP.T, f = MP.forecast(st, today, 30);
    if (!f.hasBalance) return { lines: [T('כדי לחזות צריך יתרה בעו"ש. כתבו למשל "יש לי 8,000 בעו"ש".')] };
    const out = { lines: [T('היום בעו"ש: {a}. בעוד 30 יום צפויים {b}.', { a: fmt(f.start), b: fmt(f.endBalance) })] };
    out.lines.push(f.min < 0 ? T('זהירות: ב-{d} היתרה צפויה לרדת למינוס של {a}.', { d: dmy(f.minDate), a: fmt(-f.min) }) : T('הנקודה הנמוכה: {a} ב-{d}. לא צפוי מינוס.', { a: fmt(f.min), d: dmy(f.minDate) }));
    const big = f.events.filter(e => e.amount < 0).sort((a, b) => a.amount - b.amount).slice(0, 3);
    if (big.length) out.lines.push(T('החיובים הגדולים בדרך: {l}.', { l: big.map(e => `${e.label} ${fmt(-e.amount)} (${dmy(e.date)})`).join(', ') }));
    if (f.reasons.length) out.lines.push(T('חלקי: {r}.', { r: f.reasons.slice(0, 2).join(', ') }));
    out.go = { to: 'home', label: 'למסך הבית' };
    return out;
  },
  bigs(MP, st, q, today, fmt) {
    const T = MP.T, P = q.period, ls = linesIn(MP, st, P.from, P.to).filter(l => l.main < 0 && matchAbout(q.about, l)).sort((a, b) => a.main - b.main).slice(0, 5);
    if (!ls.length) return noData(T);
    return { lines: [T('ההוצאות הגדולות {p}:', { p: P.label })], bars: bars(ls.map(l => ({ l: `${l.desc} · ${dmy(l.date)}`, v: -l.main })), fmt), go: { to: 'tx', label: 'לתנועות' } };
  }
};

/* ---------- reading the message ---------- */
/* returns { intent, period, about, amount } or null when it is not a question about the data */
function detect(MP, st, text, today) {
  const t = String(text || '').replace(/[\u200e\u200f]/g, '').trim();
  if (!t || t.length > 300) return null;
  const isQ = /[?？]\s*$/.test(t) || Q_START.test(t);
  const amts = A.amounts(t).list;
  const T = MP.T;
  /* "אפשר לקנות מקרר ב-4,000?" is the one question that carries an amount */
  if (has(R.afford, t) && (isQ || /afford/i.test(t)) && !has(R.tips, t)) return { intent: 'afford', amount: amts.length ? amts[amts.length - 1].v : null };
  if (!isQ || amts.length) return null;
  const P = period(t, today, T);
  const about = aboutOf(MP, st, t);
  const pick = intent => ({ intent, period: P, about });
  if (has(R.compare, t)) return pick('compare');
  if (has(R.subs, t)) return pick('subs');
  if (has(R.over, t) && !has(R.bigs, t)) return pick('over');
  if (has(R.bigs, t)) return pick('bigs');
  if (has(R.goals, t) && !has(R.spent, t)) return pick('goals');
  if (has(R.balance, t) && !has(R.spent, t)) return pick('balance');
  if (has(R.tips, t)) return pick('tips');
  if (has(R.forecast, t) && !has(R.spent, t)) return pick('forecast');
  if (has(R.left, t) && !has(R.spent, t)) return pick('left');
  if (has(R.earned, t) && !has(R.spent, t)) return pick('earned');
  if (has(R.spent, t) || /^\s*(?:כמה|how much)/iu.test(t) && (about.cat || about.word)) return pick('spent');
  return null;
}

/* "כל מה ששופרסל זה סופר", "שופרסל תמיד סופר", "תסמן את וולט כאוכל בחוץ", "put Wolt in eating out" */
const RULE_RES = [
  /^\s*(?:כל|את כל)\s+(?:מה\s+ש|התנועות\s+של\s+|החיובים\s+של\s+|הקניות\s+ב|הקניות\s+של\s+)?(?:מ|ב)?-?\s*(.+?)\s+(?:זה|זו|הם|הן|היא|הוא|תמיד|שייך\s+ל|שייכים\s+ל|שייכות\s+ל|תכניס\s+ל|לקטגוריה)\s*-?\s*(.+?)\s*[.!]?\s*$/u,
  /^\s*(.+?)\s+(?:זה|הוא|היא)?\s*תמיד\s+(.+?)\s*[.!]?\s*$/u,
  /^\s*(?:תסמן|תסמני|סמן|תעביר|תעבירי|תשים|תשימי|תכניס|תכניסי)\s+(?:את\s+)?(?:כל\s+)?(?:מה\s+ש)?(.+?)\s+(?:כ|ל|תחת|בקטגוריה)\s*-?\s*(.+?)\s*[.!]?\s*$/u,
  /^\s*(?:always\s+)?(?:put|move|mark|categori[sz]e|file)\s+(?:all\s+)?(?:of\s+)?(.+?)\s+(?:as|to|in|into|under)\s+(.+?)\s*[.!]?\s*$/iu
];
function catNamed(MP, s, dir) {
  const T = MP.T, norm = x => String(x).replace(/["'״׳]/g, '').toLowerCase().trim();
  const list = dir === 'in' ? MP.CAT_IN : dir === 'out' ? MP.CAT_OUT : [...MP.CAT_OUT, ...MP.CAT_IN];
  const n = norm(s).replace(/^(?:ה|ל|כ|ב)(?=\p{L}{2,})/u, '');
  const exact = list.find(c => norm(c) === norm(s) || norm(T(c)) === norm(s) || norm(c) === n || norm(T(c)) === n);
  if (exact) return exact;
  const part = list.find(c => norm(s).includes(norm(c)) || norm(s).includes(norm(T(c))));
  if (part) return part;
  const c = A.bestCat ? A.bestCat(s) : null;
  return c && c.weight === undefined && list.includes(c.cat) ? c.cat : null;
}
function readRule(MP, st, text) {
  if (A.amounts(text).list.length) return null;
  for (const re of RULE_RES) {
    const m = text.match(re); if (!m) continue;
    const x = m[1].replace(/^(?:של|את)\s+/u, '').replace(/["'״׳]/g, '').trim(), cat = catNamed(MP, m[2]);
    if (!cat || x.length < 2 || x.split(/\s+/).length > 4) continue;
    const k = x.toLowerCase(), k2 = k.replace(/^[ובהלמשכ]{1,2}(?=\p{L}{2,})/u, '');
    const hit = st.txns.filter(t => ['normal', 'refund'].includes(t.kind) && descHas(t.desc, k));
    const hits = hit.length ? hit : st.txns.filter(t => ['normal', 'refund'].includes(t.kind) && k2 !== k && descHas(t.desc, k2));
    const wantIn = MP.CAT_IN.includes(cat);
    return { x: hit.length ? x : (hits.length ? x.slice(x.length - k2.length) : x), cat, ids: hits.filter(t => (t.amount > 0 && t.kind !== 'refund') === wantIn).map(t => t.id) };
  }
  return null;
}
/* "תקציב לאוכל בחוץ 800", "budget for groceries 2500", "בלי תקציב למנויים" */
function readBudget(MP, text) {
  if (!/(?:^|[^\p{L}])[ול]?(?:תקציב|budget)(?=$|[^\p{L}])/iu.test(text)) return null;
  const am = A.amounts(text).list, off = /בלי תקציב|לבטל תקציב|תבטל את התקציב|תמחק את התקציב|no budget|remove (?:the )?budget/iu.test(text);
  if (!am.length && !off) return null;
  const rest = text.replace(/[\d,.]+\s*(?:₪|ש"ח|ש״ח|שקל|שקלים|אלף|k)?/giu, ' ').replace(/(?:^|\s)[ול]?(?:תקציב|budget|לחודש|בחודש|per month|a month|monthly|for|על|של|ל-)(?=\s|$)/giu, ' ').replace(/בלי|לבטל|תבטל את|תמחק את|no|remove|the/giu, ' ').trim();
  const cat = catNamed(MP, rest, 'out');
  if (!cat) return { cat: null, amount: am.length ? am[0].v : 0, off };
  return { cat, amount: am.length ? am[0].v : 0, off };
}

const YES = /^\s*(כן|כן\s+תעשה|כן\s+בבקשה|יאללה|בטח|אוקיי|אוקי|ok|okay|yes|yep|sure|do it)[\s!.]*$/iu, NO = /^\s*(לא|ממש לא|עזוב|no|nope|cancel|don'?t)[\s!.]*$/iu;

/* the entry point: returns an answer ({ lines, ask, opts, bars, go, changed, kind }) or null to let the data-entry engine read the text */
function handle(MP, st, text, today, fmt, eng) {
  const T = MP.T, top = eng.pending[0];
  /* the answer to "should I?" before a change */
  if (top && top.type === 'confirm') {
    if (YES.test(text) || (top.opts || []).some(o => o.value === 'yes' && T(o.label) === String(text).trim())) {
      eng.pending.shift();
      return doConfirm(MP, st, top, fmt);
    }
    eng.pending.shift();
    if (NO.test(text) || (top.opts || []).some(o => o.value === 'no' && T(o.label) === String(text).trim())) return { lines: [T('בסדר, לא שיניתי כלום.')], kind: 'info', changed: false };
  }
  const rule = readRule(MP, st, text);
  if (rule) {
    if (!rule.ids.length) return { lines: [T('לא מצאתי תנועות של "{x}". הכלל יעבוד ברגע שיהיו כאלה בקובץ שתייבאו.', { x: rule.x })], kind: 'info', changed: false };
    const tx = st.txns.filter(t => rule.ids.includes(t.id));
    if (tx.every(t => t.cat === rule.cat)) {
      st.rules[(MP.CAT_IN.includes(rule.cat) ? 'in' : 'out') + '|' + MP.seriesKey(rule.x)] = rule.cat;
      for (const t of tx) t.ok = true;
      return { lines: [T('כל {n} התנועות של "{x}" כבר ב{c}. רשמתי שגם חדשות ייכנסו לשם.', { n: tx.length, x: rule.x, c: T(rule.cat) })], kind: 'ok', changed: true };
    }
    const sum = tx.reduce((n, t) => n + Math.abs(MP.toMain(st, t.amount, t.cur)), 0), now = [...new Set(tx.map(t => T(t.cat)))].slice(0, 3).join(', ');
    const q = { type: 'confirm', act: 'rule', x: rule.x, cat: rule.cat, ids: rule.ids, q: T('מצאתי {n} תנועות של "{x}" (בסך {a}, עכשיו ב{c}). להעביר את כולן ל{to} ולזכור לפעם הבאה?', { n: tx.length, x: rule.x, a: fmt(sum), c: now, to: T(rule.cat) }),
      opts: [{ label: 'כן, להעביר', value: 'yes' }, { label: 'לא', value: 'no' }] };
    eng.pending.unshift(q);
    return { lines: [], ask: q.q, opts: q.opts, kind: 'info', changed: false };
  }
  const bud = readBudget(MP, text);
  if (bud) {
    if (!bud.cat) return { lines: [T('לאיזו קטגוריה התקציב? כתבו למשל "תקציב לאוכל בחוץ 800".')], kind: 'info', changed: false };
    st.settings.budgets = { ...(st.settings.budgets || {}) };
    if (bud.off || !bud.amount) { delete st.settings.budgets[bud.cat]; return { lines: [T('הורדתי את התקציב של {c}.', { c: T(bud.cat) })], kind: 'ok', changed: true, go: { to: 'budget', label: 'לתקציב' } }; }
    const old = +st.settings.budgets[bud.cat] || 0;
    st.settings.budgets[bud.cat] = Math.round(bud.amount * 100) / 100;
    const ym = today.slice(0, 7), spent = linesIn(MP, st, ym + '-01', today).filter(l => l.cat === bud.cat).reduce((n, l) => n + spend(l), 0);
    return { lines: [old ? T('תקציב {c}: {a} בחודש (היה {o}).', { c: T(bud.cat), a: fmt(bud.amount), o: fmt(old) }) : T('תקציב {c}: {a} בחודש.', { c: T(bud.cat), a: fmt(bud.amount) }), T('החודש כבר יצאו {s}, נשארו {l}.', { s: fmt(spent), l: fmt(Math.max(0, bud.amount - spent)) })], kind: 'ok', changed: true, go: { to: 'budget', label: 'לתקציב' } };
  }
  const q = detect(MP, st, text, today);
  if (!q) return null;
  if (!st.txns.length && !['afford', 'balance', 'goals', 'left', 'forecast'].includes(q.intent)) return { ...noData(T), kind: 'info', changed: false };
  const r = ANSWER[q.intent](MP, st, q, today, fmt);
  if (r.go && !GO.includes(r.go.to)) delete r.go;
  return { lines: r.lines || [], bars: r.bars, legend: r.legend, go: r.go, ask: r.ask || null, kind: 'info', changed: false, intent: q.intent };
}
function doConfirm(MP, st, top, fmt) {
  const T = MP.T;
  if (top.act === 'rule') {
    const tx = st.txns.filter(t => top.ids.includes(t.id));
    const seen = new Set();
    for (const t of tx) { const k = MP.seriesKey(t.desc) + (t.amount > 0 ? '+' : '-'); if (seen.has(k)) continue; seen.add(k); MP.setCategory(st, t.id, top.cat, true); }
    for (const t of tx) { t.cat = top.cat; t.catUser = true; t.ok = true; }
    st.rules[(MP.CAT_IN.includes(top.cat) ? 'in' : 'out') + '|' + MP.seriesKey(top.x)] = top.cat;
    MP.reconcile(st);
    return { lines: [T('העברתי {n} תנועות של "{x}" ל{c}. מעכשיו גם חדשות ייכנסו לשם.', { n: tx.length, x: top.x, c: T(top.cat) })], kind: 'ok', changed: true, go: { to: 'tx', label: 'לתנועות' } };
  }
  return { lines: [], kind: 'info', changed: false };
}

/* one thing worth knowing, for the greeting: the most important finding, if there is one */
function briefing(MP, st, today) {
  if (!st.txns.length) return null;
  try { const x = MP.insights(st, today).items.find(i => i.tone !== 'good') || null; return x ? MP.T('משהו ששמתי לב אליו: {t}.', { t: x.title }) : null; } catch (e) { return null; }
}

A.Ask = { handle, detect, period, briefing, readRule, readBudget };
})(typeof window !== 'undefined' ? window : (typeof globalThis !== 'undefined' ? globalThis : null));
