/* Money Plan chat assistant: understands short Hebrew or English sentences about money
   ("המשכורת שלי 12,000 ושכר הדירה 4,500") and turns them into the app's data. Runs only in the browser:
   nothing is sent anywhere. Pure logic, no DOM: the chat window is in assistant-ui.js.
   parse(text) finds what was said; Engine.handle() saves it with the existing MP functions and asks about what is missing. */
(function (root) {
'use strict';

/* ---------- words ---------- */
const PFX = '[ובהלמשכ]{0,2}';                 /* Hebrew letters glued to the front of a word: ו, ב, ה, ל, מ, ש, כ */
/* longer alternatives first, so "ביטוח רכב" wins over "ביטוח" */
const byLen = s => s.split('|').sort((a, b) => b.replace(/\\./g, '').length - a.replace(/\\./g, '').length).join('|');
const wordRe = (s, he) => new RegExp('(?:^|[^\\p{L}])' + (he ? PFX : '') + '(' + byLen(s) + ')(?=$|[^\\p{L}])', 'giu');

/* [words, direction, category, label for the app, weight (0 = longest match decides)] */
const LEX = [
  ['משכורת|משכורות|המשכורת|שכר נטו|שכר עבודה|salary|salaries|paycheck|wages?', 'in', 'משכורת', 'משכורת'],
  ['שכר(?! דירה| לימוד)', 'in', 'משכורת', 'משכורת'],
  ['מרוויח|מרוויחה|מרוויחים|מרויח|מרויחה|מרויחים|earn|earns|make|makes', 'in', 'משכורת', 'משכורת', 1],
  ['מקבל|מקבלת|מקבלים|נכנס|נכנסת|נכנסים|get|gets', 'in', 'משכורת', 'משכורת', 1],
  ['קצבה|קצבת|קצבאות|קצבת ילדים|ביטוח לאומי|מענק|פנסיה|אבטלה|דמי אבטלה|דמי לידה|child allowance|allowance|pension|benefits?', 'in', 'קצבאות והחזרים', 'קצבה'],
  ['מקבל שכר דירה|מקבלת שכר דירה|מקבלים שכר דירה|משכיר|משכירה|משכירים|שכירות נכנסת|הכנסה משכירות|rental income|rent income', 'in', 'שכירות נכנסת', 'שכירות נכנסת'],
  ['הכנסה|הכנסות|עבודה צדדית|פרילנס|בונוס|income|freelance|bonus|side job', 'in', 'הכנסה אחרת', 'הכנסה נוספת'],
  ['שכר דירה|שכ"ד|שכ״ד|שכירות|rent', 'out', 'דיור', 'שכר דירה'],
  ['ארנונה|arnona|property tax', 'out', 'דיור', 'ארנונה'],
  ['ועד בית|ועד הבית|building fee', 'out', 'דיור', 'ועד בית'],
  ['משכנתא|משכנתה|mortgage', 'out', 'משכנתא והלוואות', 'משכנתא'],
  ['הלוואה|הלוואות|החזר הלוואה|loan|loans', 'out', 'משכנתא והלוואות', 'החזר הלוואה'],
  ['חשמל|electricity|electric bill', 'out', 'חשבונות ותקשורת', 'חשמל'],
  ['מים|water bill|water', 'out', 'חשבונות ותקשורת', 'מים'],
  ['גז|gas bill', 'out', 'חשבונות ותקשורת', 'גז'],
  ['אינטרנט|internet|wifi', 'out', 'חשבונות ותקשורת', 'אינטרנט'],
  ['טלפון|סלולר|פלאפון|נייד|phone|mobile|cell', 'out', 'חשבונות ותקשורת', 'טלפון'],
  ['חשבונות|bills', 'out', 'חשבונות ותקשורת', 'חשבונות'],
  ['סופר|סופרמרקט|מכולת|אוכל לבית|קניות לבית|קניות בסופר|מזון|groceries|grocery|supermarket|food', 'out', 'מזון וסופר', 'סופר'],
  ['אוכל', 'out', 'מזון וסופר', 'אוכל'],
  ['מסעדות|מסעדה|אוכל בחוץ|וולט|תן ביס|משלוחים|בתי קפה|קפה|restaurants?|eating out|takeaway|take-out|delivery|coffee', 'out', 'אוכל בחוץ', 'אוכל בחוץ'],
  ['דלק|בנזין|fuel|gasoline|petrol', 'out', 'תחבורה ורכב', 'דלק'],
  ['רכב|אוטו|מכונית|תחבורה|תחבורה ציבורית|רב קו|רב-קו|אוטובוס|רכבת|חניה|חנייה|טסט|מוסך|car|transport|transportation|bus|train|parking', 'out', 'תחבורה ורכב', 'רכב ותחבורה'],
  ['ביטוח|ביטוחים|ביטוח רכב|ביטוח בריאות|ביטוח חיים|ביטוח דירה|insurance|car insurance|health insurance|life insurance|home insurance|house insurance', 'out', 'ביטוחים', 'ביטוח'],
  ['קופת חולים|קופ"ח|תרופות|רופא|רופאים|שיניים|רופא שיניים|בריאות|חדר כושר|כושר|health|doctor|dentist|pharmacy|medicine|gym', 'out', 'בריאות', 'בריאות'],
  ['גן|גנים|גן ילדים|צהרון|צהרונים|מעון|מעונות|בית ספר|בית הספר|חוג|חוגים|שכר לימוד|לימודים|קייטנה|מטפלת|בייביסיטר|ילדים|daycare|kindergarten|school|tuition|childcare|babysitter|kids', 'out', 'חינוך וילדים', 'ילדים וחינוך'],
  ['מנוי|מנויים|נטפליקס|ספוטיפיי|יוטיוב|netflix|spotify|youtube|subscriptions?', 'out', 'מנויים', 'מנויים'],
  ['בגדים|ביגוד|נעליים|קניות|shopping|clothes|clothing', 'out', 'קניות', 'קניות'],
  ['בילוי|בילויים|פנאי|חופשה|חופשות|נופש|טיול|טיולים|סרט|סרטים|entertainment|vacation|holiday|trips?|fun', 'out', 'פנאי ונופש', 'פנאי'],
  ['עמלה|עמלות|עמלות בנק|ריבית|fees?|bank fees|interest', 'out', 'עמלות וריבית', 'עמלות'],
  ['מס הכנסה|מיסים|מסים|מס|taxes|tax', 'out', 'מיסים ואגרות', 'מיסים'],
  ['תרומה|תרומות|מעשר|donations?|charity', 'out', 'תרומות', 'תרומות']
];
/* the app keeps the person's own word ("ביטוח רכב", "נטפליקס", "גן") so two of a kind stay apart; these few keep one name */
const CANON = ['משכורת', 'שכר דירה', 'משכנתא', 'החזר הלוואה', 'שכירות נכנסת'];
const LEXR = LEX.map(([w, dir, cat, label, weight]) => ({ re: wordRe(w, true), dir, cat, label, weight }));
const FIXED = ['משכורת', 'קצבאות והחזרים', 'שכירות נכנסת', 'דיור', 'משכנתא והלוואות', 'ביטוחים', 'מנויים', 'חינוך וילדים'];

const RX = {
  bimonth: wordRe('כל חודשיים|לחודשיים|פעם בחודשיים|דו-חודשי|דו חודשי|דו-חודשית|דו חודשית|every two months|every other month|bimonthly', true),
  partner: wordRe('אשתי|בעלי|בן הזוג|בת הזוג|בן זוגי|בת זוגי|בן הזוג שלי|בת הזוג שלי|השותף|השותפה|wife|husband|partner|spouse', true),
  month: wordRe('בחודש|לחודש|כל חודש|חודשי|חודשית|per month|a month|monthly|each month|every month|/month|/mo', true),
  year: wordRe('בשנה|לשנה|שנתי|שנתית|per year|a year|yearly|annual|annually|/year', true),
  week: wordRe('בשבוע|לשבוע|שבועי|שבועית|per week|a week|weekly', true),
  past: wordRe('קניתי|קנינו|שילמתי|שילמנו|הוצאתי|הוצאנו|עלה לי|עלה לנו|bought|paid|spent', true),
  today: wordRe('היום|today', true), yesterday: wordRe('אתמול|yesterday', true), before: wordRe('שלשום', true),
  out: wordRe('משלם|משלמת|משלמים|הוצאה|הוצאות|עולה|עולים|עלה|שילמתי|הוצאתי|קניתי|pay|pays|paid|spend|spends|spent|cost|costs|bought', true),
  inc: wordRe('מקבל|מקבלת|מקבלים|נכנס|נכנסת|נכנסים|מרוויח|מרוויחה|מרוויחים|earn|earns|receive|receives|get|gets', true),
  have: wordRe('יש לי|יש לנו|יש|יתרה|היתרה|יתרת|עומד על|עומדת על|נשאר לי|נשאר לנו|נשארו|have|has|balance|there is', true),
  bank: wordRe('עו"ש|עו״ש|עוש|בנק|חשבון|חשבון הבנק|חשבון העו"ש|checking|bank|current account|account', true),
  savings: wordRe('חיסכון|חסכון|חסכונות|חיסכונות|פיקדון|פקדון|פיקדונות|קרן השתלמות|קופת גמל|savings|deposit', true),
  invest: wordRe('השקעות|מניות|תיק השקעות|תיק|investments?|stocks|portfolio', true),
  cash: wordRe('מזומן|cash', true),
  goal: wordRe('לחסוך|לחסכון|לשים בצד|יעד|רוצה לחסוך|חוסך|חוסכת|חוסכים|save|saving|goal', true),
  del: wordRe('מחק|תמחק|תמחקי|למחוק|תוריד|תורידי|להוריד|הסר|תסיר|remove|delete', true),
  undo: /^\s*(בטל|ביטול|תבטל|תבטלי|לבטל|טעות|undo|cancel)[\s!.]*$/iu,
  sum: wordRe('מה רשמת|מה שמרת|מה מילאת|סיכום|תסכם|summary|what did you', true),
  help: /^\s*(עזרה|help|\?|מה אפשר|מה אתה יודע|מה את יודעת|איך זה עובד)[\s?!.]*$/iu,
  skip: /^\s*(לא יודע|לא יודעת|אין|אין לי|אין לנו|דלג|תדלג|לא רלוונטי|לא עכשיו|אחר כך|לא|skip|no|none|later|n\/a|don'?t know)[\s!.]*$/iu,
  done: /^\s*(זהו|זה הכל|זה הכול|סיימתי|סיימנו|תודה|done|that'?s (it|all)|thanks?|thank you)[\s!.]*$/iu,
  review: wordRe('תעבור|לעבור|תעברי|עבור על|תבדוק|תבדקי|לבדוק|לברר|תברר|תבררי|תסתכל|מה שהעליתי|מה שהעלתי|מה שייבאתי|מה שיבאתי|העליתי|העלתי|ייבאתי|יבאתי|הקובץ|הקבצים|הקובץ שלי|תנתח|לנתח|go over|look at|look through|review|check my|check the|uploaded|imported|my file|my files|analy[sz]e', true),
  usd: /\$|דולר|dollars?|usd/iu, eur: /€|יורו|euros?|eur\b/iu
};
const STOP = new Set(('אני אנחנו את אתה הוא היא הם הן שלי שלנו שלו שלה לי לנו לו לה יש על של עם את גם זה זו זאת בערך כמעט בסביבות בסך הכל הכול כל עוד ועוד בעוד הזה הזאת ' +
  'בן הזוג בת זוג זוגי אשתי בעלי שקל שקלים ש"ח ש״ח שח ₪ אלף אלפים ומשהו פלוס מינוס i we my our me us is are am the a an on for of per and also about around roughly nis ils shekels? dollars? euros?').split(/\s+/));

/* ---------- numbers ---------- */
const NUMW = { 'אחד': 1, 'אחת': 1, 'שתיים': 2, 'שניים': 2, 'שני': 2, 'שתי': 2, 'שלוש': 3, 'שלושה': 3, 'שלושת': 3, 'ארבע': 4, 'ארבעה': 4, 'ארבעת': 4, 'חמש': 5, 'חמישה': 5, 'חמשת': 5,
  'שש': 6, 'שישה': 6, 'ששת': 6, 'שבע': 7, 'שבעה': 7, 'שבעת': 7, 'שמונה': 8, 'שמונת': 8, 'תשע': 9, 'תשעה': 9, 'תשעת': 9, 'עשר': 10, 'עשרה': 10, 'עשרת': 10 };
const NUM_RE = /(\d{1,3}(?:,\d{3})+(?:\.\d+)?|\d+(?:\.\d+)?)(\s*(?:k\b|K\b|אלף|אלפים|אלפי|מיליון|מליון|million|thousand|grand))?|(?:^|[^\p{L}])[וב]?(אלפיים|אלף|מאתיים|מאה|חצי מיליון|מיליון)(?=$|[^\p{L}])|(?:^|[^\p{L}])[וב]?(אחד|אחת|שתיים|שניים|שני|שתי|שלוש|שלושה|שלושת|ארבע|ארבעה|ארבעת|חמש|חמישה|חמשת|שש|שישה|ששת|שבע|שבעה|שבעת|שמונה|שמונת|תשע|תשעה|תשעת|עשר|עשרה|עשרת)\s+(אלף|אלפים|מאות)(?=$|[^\p{L}])/gu;
const MULT_AFTER = /^\s*(?:k\b|K\b|אלף|אלפים|אלפי|מיליון|מליון|million|thousand)/u;
const MULT = s => !s ? 1 : /k|אלף|אלפים|אלפי|thousand|grand/i.test(s) ? 1000 : /מיליון|מליון|million/i.test(s) ? 1e6 : 1;

/* every amount in the text, with where it is; dates, days of the month, years and percents are left out */
function amounts(text, opts = {}) {
  const out = [];
  const skip = [];
  for (const m of text.matchAll(/(\d{1,2})[./](\d{1,2})(?:[./](\d{2,4}))?(?!\d)/g)) if (!MULT_AFTER.test(text.slice(m.index + m[0].length)) && +m[1] >= 1 && +m[1] <= 31 && +m[2] >= 1 && +m[2] <= 12 && !/[.,]\d{3}/.test(m[0]) && !(m[0].includes('.') && !m[3] && +m[2] > 12)) skip.push([m.index, m.index + m[0].length, 'date', m]);
  for (const m of text.matchAll(/ב-?\s?(\d{1,2})\s*(?:ה?לחודש|בחודש|בכל חודש|לכל חודש)|(?:on the|on)\s+(\d{1,2})(?:st|nd|rd|th)?(?:\s+of (?:the|each|every) month)?/giu)) skip.push([m.index, m.index + m[0].length, 'day', m]);
  for (const m of text.matchAll(/(?:עד|בשנת|ב-?|by|in|until)\s*(20[2-4]\d)(?!\d)/giu)) skip.push([m.index, m.index + m[0].length, 'year', m]);
  for (const m of text.matchAll(/\d+(?:\.\d+)?\s*%/g)) skip.push([m.index, m.index + m[0].length, 'pct', m]);
  const inSkip = (a, b) => skip.some(s => a < s[1] && b > s[0]);
  for (const m of text.matchAll(NUM_RE)) {
    let v, start = m.index, end = m.index + m[0].length;
    if (m[1]) { v = parseFloat(m[1].replace(/,/g, '')) * MULT(m[2]); }
    else if (m[3]) { v = { 'אלפיים': 2000, 'אלף': 1000, 'מאתיים': 200, 'מאה': 100, 'חצי מיליון': 5e5, 'מיליון': 1e6 }[m[3]]; start = end - m[3].length; }
    else if (m[4]) { v = NUMW[m[4]] * (m[5] === 'מאות' ? 100 : 1000); start = m.index + m[0].indexOf(m[4]); }
    if (!(v > 0) || inSkip(start, end) || (out.length && start < out[out.length - 1].end)) continue;
    /* "2 דירות", "3 ילדים": a bare number under 10 is a count, not money, unless a currency is written next to it */
    if (v < 10 && !opts.small && !/^\s*(?:₪|ש"ח|ש״ח|שח|שקל|שקלים|\$|€|דולר|יורו|nis|ils|usd|eur)/iu.test(text.slice(end)) && !/(?:₪|\$|€)\s*$/u.test(text.slice(0, start))) continue;
    /* "12 אלף ו-500" */
    const tail = text.slice(end).match(/^\s*ו-?\s?(\d{1,3})(?!\d|[.,]\d|\s*(?:אלף|k|%))/u);
    if (tail && v >= 1000 && v % 1000 === 0) { v += +tail[1]; end += tail[0].length; }
    out.push({ v: Math.round(v * 100) / 100, start, end });
  }
  return { list: out, skip };
}

/* ---------- dates ---------- */
const pad = n => String(n).padStart(2, '0');
const dim = (y, m) => new Date(Date.UTC(y, m, 0)).getUTCDate();
const addDays = (s, k) => { const d = new Date(Date.UTC(+s.slice(0, 4), +s.slice(5, 7) - 1, +s.slice(8, 10)) + k * 864e5); return `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}`; };
/* the last date on day d of a month that is not after today (the 25th, asked on the 18th, is last month's 25th) */
function lastDay(today, d) {
  let y = +today.slice(0, 4), m = +today.slice(5, 7);
  if (d > +today.slice(8, 10)) { m -= 1; if (!m) { m = 12; y -= 1; } }
  return `${y}-${pad(m)}-${pad(Math.min(d, dim(y, m)))}`;
}
const MONTHS = [/^(ינואר|january|jan)$/i, /^(פברואר|february|feb)$/i, /^(מרץ|מרס|march|mar)$/i, /^(אפריל|april|apr)$/i, /^(מאי|may)$/i, /^(יוני|june|jun)$/i, /^(יולי|july|jul)$/i, /^(אוגוסט|august|aug)$/i, /^(ספטמבר|september|sep|sept)$/i, /^(אוקטובר|october|oct)$/i, /^(נובמבר|november|nov)$/i, /^(דצמבר|december|dec)$/i];
/* "עד יוני", "עד סוף השנה", "עד 2028", "בעוד שנתיים" -> the last day of that month or year */
function goalDate(text, today) {
  const y0 = +today.slice(0, 4), m0 = +today.slice(5, 7);
  const end = (y, m) => `${y}-${pad(m)}-${pad(dim(y, m))}`;
  let m;
  for (const x of text.matchAll(/(?:^|[^\p{L}])(?:עד|ב|by|in|until)\s*-?\s*(\p{L}+)(?:\s+(20\d\d))?/giu)) {
    const i = MONTHS.findIndex(r => r.test(x[1])); if (i >= 0) { const y = x[2] ? +x[2] : (i + 1 > m0 ? y0 : y0 + 1); return end(y, i + 1); }
  }
  if (/סוף השנה|end of (the )?year/iu.test(text)) return end(y0, 12);
  if ((m = text.match(/(?:עד|בשנת|by|in|until)\s*(20[2-4]\d)/iu))) return end(+m[1], 12);
  if ((m = text.match(/בעוד\s+(שנה|שנתיים|(\d+)\s+שנים|חצי שנה)|in\s+(a|one|two|\d+)\s+years?/iu))) {
    const k = m[1] === 'שנה' || /a|one/i.test(m[3] || '') ? 12 : m[1] === 'שנתיים' || m[3] === 'two' ? 24 : m[1] === 'חצי שנה' ? 6 : 12 * +(m[2] || m[3]);
    const t = (y0 * 12 + m0 - 1) + k; return end(Math.floor(t / 12), t % 12 + 1);
  }
  return null;
}

/* ---------- understanding one message ---------- */
const MPL = () => (root && root.MP && root.MP.lang) || 'he';
function bestCat(text) {
  let best = null;
  for (const L of LEXR) {
    L.re.lastIndex = 0;
    for (const m of text.matchAll(L.re)) {
      const score = L.weight !== undefined ? L.weight : m[1].length + 1;
      if (!best || score > best.score) best = { ...L, score, word: m[1], label: L.weight !== undefined || CANON.includes(L.label) || /^[a-z]/i.test(m[1]) && MPL() === 'he' ? L.label : m[1].charAt(0).toUpperCase() + m[1].slice(1) };
    }
  }
  return best;
}
const has = (re, s) => { re.lastIndex = 0; return re.test(s); };
/* the words that are left once amounts, currencies, verbs and small words are taken out: "מתנות" in "300 על מתנות" */
function leftover(s) {
  const clean = s.replace(/[\d.,]+\s*(k\b|אלף|אלפים)?/giu, ' ').replace(/[₪$€%"'״׳:;!?()\-–—/]/g, ' ');
  const verbs = [RX.out, RX.inc, RX.month, RX.year, RX.week, RX.past, RX.today, RX.yesterday, RX.have];
  let t = ' ' + clean + ' ';
  for (const r of verbs) t = t.replace(r, ' ');
  const words = t.split(/\s+/).map(w => w.replace(/^[ו](?=\p{L}{3,})/u, '')).filter(w => w && !STOP.has(w.toLowerCase()) && !/^[ובהלמשכ]$/.test(w) && /\p{L}{2,}/u.test(w));
  return words.join(' ').trim();
}
function freqOf(s, cat, today) {
  let freq = null, date = null;
  if (has(RX.bimonth, s)) freq = 'bimonth';
  else if (has(RX.year, s)) freq = 'year';
  else if (has(RX.week, s)) freq = 'week';
  else if (has(RX.month, s)) freq = 'month';
 const dm = s.match(/(?:^|[^\d])(\d{1,2})[./](\d{1,2})(?:[./](\d{2,4}))?(?![\d,])/);
  if (dm && !MULT_AFTER.test(s.slice(dm.index + dm[0].length)) && +dm[2] <= 12 && +dm[1] <= 31) {
    let y = dm[3] ? +dm[3] : +today.slice(0, 4); if (y < 100) y += 2000;
    const d = `${y}-${pad(+dm[2])}-${pad(Math.min(+dm[1], dim(y, +dm[2])))}`;
    date = !dm[3] && d > today ? `${y - 1}${d.slice(4)}` : d;
  }
  else if (has(RX.today, s)) date = today;
  else if (has(RX.yesterday, s)) date = addDays(today, -1);
  else if (has(RX.before, s)) date = addDays(today, -2);
  if (!freq && (date || (has(RX.past, s) && !FIXED.includes(cat)))) freq = 'once';
  return { freq: freq || 'month', date, said: !!freq };
}
function dayOf(s) {
  const m = s.match(/ב-?\s?(\d{1,2})\s*(?:ה?לחודש|בחודש|בכל חודש|לכל חודש)|(?:on the|on)\s+(\d{1,2})(?:st|nd|rd|th)?/iu);
  const d = m ? +(m[1] || m[2]) : /תחילת החודש|beginning of the month|start of the month/iu.test(s) ? 1 : /סוף החודש|end of the month/iu.test(s) ? 28 : /אמצע החודש|middle of the month|mid-month/iu.test(s) ? 15 : null;
  return d >= 1 && d <= 31 ? d : null;
}
const curOf = s => RX.usd.test(s) ? 'USD' : RX.eur.test(s) ? 'EUR' : null;
const acctOf = s => has(RX.savings, s) ? 'savings' : has(RX.invest, s) ? 'invest' : has(RX.cash, s) ? 'cash' : has(RX.bank, s) ? 'bank' : null;

/* one piece of a sentence with one amount (or none) -> what it means */
function readPiece(seg, whole, amt, today) {
  const ctx = seg + ' ' + whole;
  const cur = curOf(seg) || curOf(whole);
  /* money saved: "יש לי 20,000 בעו"ש", "בחיסכון יש 50 אלף" */
  const acct = acctOf(seg);
  const cat = bestCat(seg);
  const monthly = has(RX.month, seg) || has(RX.year, seg) || has(RX.week, seg) || has(RX.bimonth, seg);
  if (amt && acct && !monthly && (has(RX.have, ctx) || /(?:^|[^\p{L}])ב(?:עו|בנק|חשבון|חיסכון|חסכון|פיקדון|פקדון|קרן|קופת|השקעות|מניות|תיק|מזומן)/u.test(seg) || !cat || acct !== 'bank'))
    if (!cat || cat.cat === 'הכנסה אחרת' || acct !== 'bank') return { kind: 'balance', acct, amount: amt, cur };
  if (amt && !acct && !cat && /(?:^|[^\p{L}])(?:ה)?יתרה|balance/iu.test(ctx) && !monthly) return { kind: 'balance', acct: 'bank', amount: amt, cur };
  /* saving goals: "רוצה לחסוך 1,000 בחודש", "לחסוך 30,000 לרכב עד יוני" */
  if (amt && has(RX.goal, seg) && !(cat && cat.dir === 'out' && cat.score > 4)) {
    if (has(RX.month, seg) || !/(?:^|\s)(?:ל|for\s)\p{L}/u.test(seg.replace(/לחסוך|לחסכון|לשים/gu, ''))) {
      if (!has(RX.month, seg) && (goalDate(seg, today) || /יעד|goal/iu.test(seg))) return { kind: 'goal', target: amt, name: goalName(seg), date: goalDate(seg, today), cur };
      return { kind: 'save', amount: amt, cur };
    }
    return { kind: 'goal', target: amt, name: goalName(seg), date: goalDate(seg, today), cur };
  }
  let dir = cat ? cat.dir : null, c = cat ? cat.cat : null, label = cat ? cat.label : null;
  /* "ושל בן הזוג 9,000", "ואשתי 7,000": the partner's salary, kept apart from one's own */
  if (has(RX.partner, seg) && (!cat || c === 'משכורת') && !has(RX.out, seg)) { dir = 'in'; c = 'משכורת'; label = 'משכורת בן/בת הזוג'; }
  /* direction words win over a weak guess: "אשתי מקבלת 8,000" is income, "משלם 300 על חוגים" an expense */
  if (cat && cat.weight !== undefined && has(RX.out, seg)) { dir = 'out'; c = null; label = null; }
  /* a big loan with no monthly word is the amount owed, not the payment */
  if (amt && c === 'משכנתא והלוואות' && amt >= 20000 && !monthly) return { kind: 'debt', label, total: amt, cur };
  if (!c) {
    const rest = leftover(seg);
    const looksIn = has(RX.inc, seg) && !has(RX.out, seg);
    if (rest && amt) {
      const g = root.MP && root.MP.guessCat ? root.MP.guessCat(rest, looksIn ? 1 : -1) : null;
      dir = looksIn ? 'in' : 'out';
      c = g && g !== 'אחר' && g !== 'הכנסה אחרת' ? g : looksIn ? 'הכנסה אחרת' : 'אחר';
      label = rest.slice(0, 40);
    } else if (amt) return { kind: 'flow', dir: looksIn ? 'in' : has(RX.out, seg) ? 'out' : null, cat: null, amount: amt, cur, ...freqOf(ctx, null, today), day: dayOf(seg) };
    else return null;
  }
  if (!amt) return { kind: 'flow', dir, cat: c, label, amount: null, cur };
  const f = freqOf(seg, c, today), fw = f.said || f.date ? f : freqOf(ctx, c, today);
  return { kind: 'flow', dir, cat: c, label, amount: amt, cur, freq: fw.freq, date: fw.date, day: dayOf(seg) || dayOf(whole) };
}
function goalName(s) {
  const m = s.replace(/לחסוך|לחסכון|לשים בצד/gu, '').match(/(?:^|\s)(?:ל|עבור\s|בשביל\s|for\s(?:a\s|an\s|the\s|my\s)?)(\p{L}[\p{L} ]{1,30}?)(?=\s+(?:עד|ב-?\d|בעוד|by|in|until)(?:\s|$)|\s*$|[,.]|\s+\d)/u);
  return m ? m[1].trim() : '';
}

const CONJ = /\s+ו(?!עד\s)(?=\p{L})/u;
/* splits a message into short pieces, each with at most one amount */
function parse(text, today) {
  text = String(text || '').replace(/[\u200e\u200f]/g, '').slice(0, 2000);
  const res = { items: [], cmd: null, text };
  if (RX.undo.test(text)) { res.cmd = 'undo'; return res; }
  if (RX.help.test(text)) { res.cmd = 'help'; return res; }
  if (has(RX.sum, text)) { res.cmd = 'summary'; return res; }
  if (RX.done.test(text)) { res.cmd = 'done'; return res; }
  if (RX.skip.test(text)) { res.cmd = 'skip'; return res; }
  if (has(RX.review, text) && !amounts(text).list.length) { res.cmd = 'review'; return res; }
  if (has(RX.del, text)) { const c = bestCat(text); res.cmd = 'delete'; res.cat = c && c.cat; res.label = c && c.label; return res; }
  const clauses = text.split(/[;\n]+|[.,](?!\d)|\s+(?:וגם|and also|plus)\s+/u).map(s => s.trim()).filter(Boolean);
  for (const cl of clauses) {
    const A = amounts(cl).list;
    if (!A.length) { const p = readPiece(cl, cl, null, today); if (p) res.items.push(p); continue; }
    /* text between the amounts; the words before or after each amount name it, whichever names more of them */
    const seg = [cl.slice(0, A[0].start)];
    for (let i = 0; i < A.length; i++) seg.push(cl.slice(A[i].end, i + 1 < A.length ? A[i + 1].start : cl.length));
    const named = s => !!(bestCat(s) || acctOf(s) || leftover(s));
    const before = A.filter((a, i) => named(seg[i])).length, after = A.filter((a, i) => named(seg[i + 1])).length;
    const useAfter = after > before;
    A.forEach((a, i) => {
      /* "3,600 בשנה וביטוח בריאות 150": "בשנה" belongs to the amount before the "ו" */
      const own = useAfter ? seg[i + 1] : i ? seg[i].split(CONJ).pop() : seg[i];
      /* the amount's own words plus what is right around it ("ב-10 לחודש", "בחודש") */
      const near = own + ' ' + cl.slice(a.start, a.end) + ' ' + (useAfter ? '' : seg[i + 1].split(CONJ)[0]);
      const p = readPiece(near, A.length === 1 ? cl : near, a.v, today);
      if (p) res.items.push(p);
    });
  }
  return res;
}

/* ---------- the conversation ---------- */
const CHAT_FP = 'chat-';
const round2 = x => Math.round(x * 100) / 100;
const ACC_NAMES = { bank: 'חשבון עו"ש', savings: 'חיסכון', invest: 'השקעות', cash: 'מזומן' };
const monthlyOf = it => it.freq === 'bimonth' ? round2(it.amount / 2) : it.freq === 'year' ? round2(it.amount / 12) : it.freq === 'week' ? round2(it.amount * 52 / 12) : it.amount;

function Engine(saved) {
  const s = saved && typeof saved === 'object' ? saved : {};
  this.pending = Array.isArray(s.pending) ? s.pending.slice(0, 5) : [];
  this.asked = s.asked && typeof s.asked === 'object' ? { ...s.asked } : {};
  this.skipped = s.skipped && typeof s.skipped === 'object' ? { ...s.skipped } : {};
}
Engine.prototype.toJSON = function () { return { pending: this.pending, asked: this.asked, skipped: this.skipped }; };

/* the main account for money coming and going: the first bank account, or a new one */
function mainAcc(MP, st, cur) {
  let a = st.accounts.find(x => x.type === 'bank') || st.accounts.find(x => x.type === 'cash');
  if (!a) a = MP.addAccount(st, { name: MP.T(ACC_NAMES.bank), type: 'bank', cur: cur || st.settings.cur });
  return a;
}
const chatTx = st => st.txns.filter(t => t.rec && String(t.fp || '').startsWith(CHAT_FP));
/* what the chat has put in as monthly items, by category and name */
function chatItems(st) {
  return chatTx(st).map(t => ({ id: t.id, cat: t.cat, label: t.desc, amount: Math.abs(t.amount), dir: t.amount > 0 ? 'in' : 'out', cur: t.cur, day: +t.date.slice(8, 10) }));
}
/* planned income and category budgets follow what was said in the chat */
function syncPlan(MP, st) {
  const items = chatItems(st), toM = it => MP.toMain ? MP.toMain(st, it.amount, it.cur) : it.amount;
  const inc = items.filter(i => i.dir === 'in');
  if (inc.length) st.settings.planInc = round2(inc.reduce((n, i) => n + toM(i), 0));
  const b = {};
  for (const i of items) if (i.dir === 'out') b[i.cat] = round2((b[i.cat] || 0) + toM(i));
  st.settings.budgets = { ...st.settings.budgets, ...b };
}

/* saves one understood item; returns the line that tells the person what was saved */
function apply(MP, st, it, today, fmt) {
  const T = MP.T;
  if (it.kind === 'balance') {
    let a = it.acct === 'bank' ? mainAcc(MP, st, it.cur) : st.accounts.find(x => x.type === it.acct);
    if (!a) a = MP.addAccount(st, { name: T(ACC_NAMES[it.acct]), type: it.acct, cur: it.cur || st.settings.cur });
    a.balance = round2(it.amount); a.balAsOf = today; a.balSrc = 'manual';
    MP.reconcile(st);
    return T('יתרה ב"{acc}": {a}', { acc: a.name, a: fmt(it.amount, it.cur || a.cur) });
  }
  if (it.kind === 'save') { st.settings.goal = round2(it.amount); return T('יעד חיסכון חודשי: {a}', { a: fmt(it.amount, it.cur) }); }
  if (it.kind === 'goal') {
    const g = MP.addGoal(st, { name: it.name || T('יעד חיסכון'), target: it.amount || it.target, date: it.date });
    return g ? T('יעד חדש "{n}": {a}{d}', { n: g.name, a: fmt(g.target, it.cur), d: g.date ? T(' עד {d}', { d: g.date.split('-').reverse().join('/') }) : '' }) : '';
  }
  if (it.freq === 'once') {
    const acc = mainAcc(MP, st, it.cur), date = it.date || today;
    MP.addManual(st, { acc: acc.id, date, amount: it.dir === 'in' ? it.amount : -it.amount, cur: it.cur || acc.cur, cat: it.cat, desc: T(it.label), n: 1 });
    return T('{label}: {a} ({dir}, {d})', { label: T(it.label), a: fmt(it.amount, it.cur), dir: it.dir === 'in' ? T('הכנסה') : T('הוצאה'), d: date.split('-').reverse().join('/') });
  }
  /* monthly: one repeating entry per name; saying it again changes the amount */
  const acc = mainAcc(MP, st, it.cur), m = monthlyOf(it), desc = T(it.label);
  const old = chatTx(st).find(t => t.desc === desc && t.cat === it.cat && (t.amount > 0) === (it.dir === 'in'));
  const day = it.day || (old ? +old.date.slice(8, 10) : it.cat === 'משכורת' ? 10 : 1);
  if (old) st.txns.splice(st.txns.indexOf(old), 1);
  const t = MP.addManual(st, { acc: acc.id, date: lastDay(today, day), amount: it.dir === 'in' ? m : -m, cur: it.cur || acc.cur, cat: it.cat, desc, n: 1, rec: true });
  t.fp = CHAT_FP + t.id.slice(1);
  syncPlan(MP, st); MP.reconcile(st);
  const per = it.freq === 'bimonth' ? T(' (מתוך {a} לחודשיים)', { a: fmt(it.amount, it.cur) }) : it.freq === 'year' ? T(' (מתוך {a} בשנה)', { a: fmt(it.amount, it.cur) }) : it.freq === 'week' ? T(' (מתוך {a} בשבוע)', { a: fmt(it.amount, it.cur) }) : '';
  return T('{label}: {a} בחודש{per}, {dir}{chg}', { label: desc, a: fmt(m, it.cur), per, dir: it.dir === 'in' ? T('הכנסה') : T('הוצאה'), chg: old ? T(' (עודכן מ-{a})', { a: fmt(Math.abs(old.amount), old.cur) }) : '' });
}

/* what the household picture still lacks, asked one at a time and only once */
function nextQuestion(MP, st, eng) {
  const T = MP.T, items = chatItems(st);
  const hasIn = items.some(i => i.dir === 'in') || st.txns.some(t => t.amount > 0) || +st.settings.planInc > 0;
  const hasHome = st.txns.some(t => t.cat === 'דיור' || t.cat === 'משכנתא והלוואות') || +(st.settings.budgets || {})['דיור'] > 0 || +(st.settings.budgets || {})['משכנתא והלוואות'] > 0;
  const bank = st.accounts.find(a => a.type === 'bank');
  const Q = [
    ['income', !hasIn, T('מה ההכנסה החודשית של משק הבית? למשל: "המשכורת שלי 12,000 ושל בן הזוג 9,000".')],
    ['home', !hasHome, T('כמה אתם משלמים על דיור בחודש? שכר דירה או משכנתא, ואפשר גם ארנונה.')],
    ['balance', !(bank && bank.balance !== null && bank.balance !== undefined), T('כמה כסף יש היום בחשבון העו"ש? (אפשר לכתוב "דלג")')],
    ['bills', true, T('ועוד הוצאות קבועות? למשל: "חשמל 400, סופר 2,500, ביטוחים 600, גן 1,800".')],
    ['goal', !(+st.settings.goal > 0), T('כמה הייתם רוצים לחסוך בחודש? (אפשר לכתוב "דלג")')]
  ];
  for (const [k, need, q] of Q) if (need && !eng.asked[k]) { eng.asked[k] = 1; eng.pending.push({ type: 'topic', topic: k }); return q; }
  return null;
}

const HELP = () => [
  'אפשר לכתוב או להגיד במילים שלכם, למשל:',
  '"תעבור על מה שהעליתי": סיכום של הקבצים ושאלות רק על מה שלא ברור',
  '"המשכורת שלי 12,000 ונכנסת ב-10 לחודש"',
  '"שכר דירה 4,500, ארנונה 600 וחשמל 400"',
  '"ביטוח רכב 3,600 בשנה"',
  '"קניתי היום בסופר ב-350"',
  '"יש לי 15,000 בעו"ש ו-40 אלף בחיסכון"',
  '"רוצה לחסוך 30,000 לרכב עד יוני"',
  '"תמחק את החשמל" · "בטל" · "מה רשמת?"',
  'ואפשר לשאול על הכסף:',
  '"כמה הוצאתי על סופר החודש?" · "השוואה לחודש שעבר"',
  '"איפה אני חורג?" · "כמה נשאר לי השבוע?"',
  '"אפשר לקנות מקרר ב-4,000?" · "מה החיובים הקבועים שלי?"',
  '"איך אפשר לחסוך?" · "יהיה לי מינוס בחודש הקרוב?"',
  '"כל מה ששופרסל זה סופר" · "תקציב לאוכל בחוץ 800"'
];

/* ---------- going over what was imported ---------- */
const dmy = d => d ? d.split('-').reverse().join('/') : '';
const SKIP_OPT = { label: 'דלג', value: 'skip' };
const unclear = t => t.imp && !t.catUser && !t.ok && ['normal', 'refund'].includes(t.kind) && (t.cat === 'אחר' || t.cat === 'הכנסה אחרת');
/* the next thing in the imported data that only the person can answer: a possible double charge, a possible transfer
   between their own accounts, or a business name with no category (asked once per name, biggest amounts first) */
function nextReview(MP, st, eng) {
  const T = MP.T, sk = eng.skipped || {}, fmtA = (n, c) => eng._fmt(Math.abs(n), c);
  for (const t of st.txns) {
    if (!t.imp || !t.review || sk['r|' + t.id]) continue;
    if (t.review.type === 'dup') return { type: 'rev', kind: 'dup', id: t.id, key: 'r|' + t.id,
      q: T('ב-{d} יש שני חיובים זהים של {a} ב"{desc}". זה כפול?', { d: dmy(t.date), a: fmtA(t.amount, t.cur), desc: t.desc }),
      opts: [{ label: 'כן, למחוק אחד', value: 'delete' }, { label: 'לא, שניהם אמיתיים', value: 'keep' }, SKIP_OPT] };
    if (t.review.type === 'transfer_maybe') return { type: 'rev', kind: 'transfer', id: t.id, key: 'r|' + t.id,
      q: T('{a} ב-{d} ("{desc}"): זו העברה בין החשבונות שלך?', { d: dmy(t.date), a: fmtA(t.amount, t.cur), desc: t.desc }),
      opts: [{ label: 'כן, העברה', value: 'yes' }, { label: 'לא, זו הוצאה או הכנסה', value: 'no' }, SKIP_OPT] };
  }
  const groups = {};
  for (const t of st.txns) if (unclear(t)) { const k = (t.amount > 0 ? '+' : '-') + MP.seriesKey(t.desc); (groups[k] = groups[k] || []).push(t); }
  const g = Object.entries(groups).filter(([k]) => !sk['c|' + k])
    .map(([k, l]) => ({ k, l, sum: l.reduce((n, t) => n + Math.abs(MP.toMain(st, t.amount, t.cur)), 0) })).sort((a, b) => b.sum - a.sum)[0];
  if (!g) return null;
  const t = g.l[0], cats = MP.catChoices(st, t, 7).filter(c => c !== 'אחר' && c !== 'הכנסה אחרת').slice(0, 5);
  return { type: 'rev', kind: 'cat', id: t.id, ids: g.l.map(x => x.id), key: 'c|' + g.k, dir: t.amount > 0 ? 'in' : 'out',
    q: g.l.length > 1 ? T('"{desc}": {n} תנועות, בסך {a}. לאיזו קטגוריה זה שייך?', { desc: t.desc, n: g.l.length, a: eng._fmt(g.sum) })
      : T('"{desc}": {a} ב-{d}. לאיזו קטגוריה זה שייך?', { desc: t.desc, a: fmtA(t.amount, t.cur), d: dmy(t.date) }),
    opts: cats.map(c => ({ label: c, value: c })).concat([{ label: t.amount > 0 ? 'הכנסה אחרת' : 'אחר', value: t.amount > 0 ? 'הכנסה אחרת' : 'אחר' }, SKIP_OPT]) };
}
const countUnclear = (MP, st) => {
  const keys = new Set(st.txns.filter(unclear).map(t => (t.amount > 0 ? '+' : '-') + MP.seriesKey(t.desc)));
  return keys.size + st.txns.filter(t => t.imp && t.review && (t.review.type === 'dup' || t.review.type === 'transfer_maybe')).length;
};
/* a few lines about what was imported: how much, from when to when, the usual month, the big categories, fixed charges */
function importSummary(MP, st, today, fmt) {
  const T = MP.T, I = st.txns.filter(t => t.imp), lines = [];
  const bud = st.settings.budgets || {}, bk = Object.keys(bud).filter(k => bud[k] > 0);
  if (!I.length) {
    if (bk.length) lines.push(T('בתקציב שלך יש {n} קטגוריות, בסך {a} בחודש. עוד לא ייבאת תנועות מהבנק או מהאשראי.', { n: bk.length, a: fmt(bk.reduce((n, k) => n + bud[k], 0)) }));
    else lines.push(T('עוד לא ייבאת קבצים. אפשר לייבא קובץ מהבנק, מכרטיס האשראי או Excel במסך "ייבוא והוספה", ואז לכתוב לי "תעבור על מה שהעליתי".'));
    return lines;
  }
  const ds = I.map(t => t.date).sort(), files = new Set(I.map(t => t.imp)).size;
  lines.push(T('ייבאת {n} תנועות מ-{f} קבצים, מ-{a} עד {b}.', { n: I.length, f: files, a: dmy(ds[0]), b: dmy(ds[ds.length - 1]) }));
  /* whole months only, up to the last three */
  const months = [...new Set(ds.map(d => d.slice(0, 7)))].filter(m => m > ds[0].slice(0, 7) || ds[0].slice(8) <= '03').filter(m => m < ds[ds.length - 1].slice(0, 7) || ds[ds.length - 1].slice(8) >= '27').slice(-3);
  if (months.length) {
    const vs = months.map(m => MP.budgetView(st, m)), avg = f => vs.reduce((n, v) => n + f(v), 0) / vs.length;
    lines.push(T('בחודש רגיל: נכנס {i}, יוצא {o}, נשאר {n}.', { i: fmt(avg(v => v.inc)), o: fmt(avg(v => v.exp)), n: fmt(avg(v => v.net)) }));
    const cat = {}; for (const v of vs) for (const [c, x] of Object.entries(v.byCat)) cat[c] = (cat[c] || 0) + x / vs.length;
    const top = Object.entries(cat).filter(([c]) => c !== 'אחר').sort((a, b) => b[1] - a[1]).slice(0, 3);
    if (top.length) lines.push(T('ההוצאות הגדולות: {l}.', { l: top.map(([c, x]) => T(c) + ' ' + fmt(x)).join(', ') }));
  }
  const ser = (st._series || []).filter(x => x.sign < 0 && x.ids.some(id => (st.txns.find(t => t.id === id) || {}).imp));
  if (ser.length) lines.push(T('מצאתי {n} חיובים קבועים, בסך {a} בחודש.', { n: ser.length, a: fmt(ser.reduce((n, x) => n + MP.toMain(st, x.last.amount, x.last.cur), 0)) }));
  const miss = st.txns.filter(t => t.imp && t.review && t.review.type === 'card_missing').length;
  if (miss) lines.push(T('{n} חיובי אשראי בלי פירוט. כדי לראות על מה הם, ייבאו גם את קובץ כרטיס האשראי.', { n: miss }));
  return lines;
}
/* saves the answer to one review question; returns a line, or null when the text was not an answer */
function answerReview(MP, st, top, text) {
  const T = MP.T, norm = x => String(x).replace(/[\s"'״׳.,!?]/g, '').toLowerCase(), n = norm(text);
  let val = (top.opts || []).find(o => n && (norm(T(o.label)) === n || norm(o.label) === n || norm(o.value) === n));
  val = val && val.value;
  if (!val && top.kind === 'cat') {
    const list = top.dir === 'in' ? MP.CAT_IN : MP.CAT_OUT;
    const named = list.find(c => n.includes(norm(c)) || n.includes(norm(T(c))));
    const c = named ? { cat: named } : bestCat(text);
    if (c && list.includes(c.cat)) val = c.cat;
  }
  if (!val && top.kind !== 'cat') { if (/^\s*(כן|נכון|yes|yep|y)(?=$|[^\p{L}])/iu.test(text)) val = top.kind === 'dup' ? 'delete' : 'yes'; else if (/^\s*(לא|no|nope|n)(?=$|[^\p{L}])/iu.test(text)) val = top.kind === 'dup' ? 'keep' : 'no'; }
  if (!val && RX.skip.test(text)) val = 'skip';
  if (!val) return null;
  if (val === 'skip') return { skip: true, line: T('דילגתי.') };
  const t = st.txns.find(x => x.id === top.id);
  if (!t) return { line: '' };
  if (top.kind === 'dup') { MP.resolve(st, t.id, 'dup', val); return { line: val === 'delete' ? T('מחקתי את החיוב הכפול.') : T('השארתי את שניהם.') }; }
  if (top.kind === 'transfer') { MP.resolve(st, t.id, 'transfer', val); return { line: val === 'yes' ? T('סימנתי כהעברה, היא לא נספרת כהוצאה.') : T('השארתי כהוצאה או הכנסה רגילה.') }; }
  MP.setCategory(st, t.id, val, true);
  const same = st.txns.filter(x => (top.ids || []).includes(x.id) || (MP.seriesKey(x.desc) === MP.seriesKey(t.desc) && Math.sign(x.amount) === Math.sign(t.amount)));
  for (const x of same) x.ok = true;
  return { line: same.length > 1 ? T('"{desc}" עכשיו {c}, גם ב-{n} התנועות שלו ובעתיד.', { desc: t.desc, c: T(val), n: same.length }) : T('"{desc}" עכשיו {c}, וכך גם בעתיד.', { desc: t.desc, c: T(val) }) };
}

/* handles one message: returns { lines, changed, ask } */
Engine.prototype.handle = function (MP, st, text, today, fmt) {
  const T = MP.T, out = { lines: [], saved: [], changed: false, ask: null, kind: 'ok' };
  const p = parse(text, today);
  const top = this.pending[0];
  this._fmt = fmt;
  /* questions about the money ("כמה הוצאתי על סופר החודש?"), rules and budgets: assistant-ask.js */
  if (api.Ask && (!p.cmd || (top && top.type === 'confirm') || p.cmd === 'review' && /[?]\s*$|^\s*(?:כמה|מה|איפה|how|what)/iu.test(text))) {
    const r = api.Ask.handle(MP, st, text, today, fmt, this);
    if (r) {
      const t2 = this.pending[0];
      /* a question in the middle of going over the files: answer it, then ask the open question again */
      if (!r.ask && t2 && t2.type === 'rev') { r.ask = t2.q; r.opts = t2.opts; }
      return { saved: [], ...r };
    }
  }
  /* going over the imported data, one question at a time */
  if (p.cmd === 'review') {
    out.kind = 'review'; out.lines = importSummary(MP, st, today, fmt);
    this.pending = this.pending.filter(x => x.type !== 'rev' && x.type !== 'topic');
    const n = countUnclear(MP, st), q = nextReview(MP, st, this);
    if (q) { out.lines.push(n > 1 ? T('יש {n} דברים שלא הצלחתי להבין לבד. נעבור עליהם אחד-אחד:', { n }) : T('יש דבר אחד שלא הצלחתי להבין לבד:')); this.pending.unshift(q); out.ask = q.q; out.opts = q.opts; }
    else if (st.txns.some(t => t.imp)) out.lines.push(T('כל התנועות ברורות לי, אין שאלות פתוחות.'));
    return out;
  }
  if (top && top.type === 'rev' && p.cmd !== 'undo' && p.cmd !== 'help' && p.cmd !== 'summary' && p.cmd !== 'done') {
    const a = answerReview(MP, st, top, text);
    if (a) {
      this.pending.shift();
      if (a.skip) this.skipped[top.key] = 1; else { out.changed = true; MP.reconcile(st); }
      if (a.line) out.lines.push(a.line);
      const q = nextReview(MP, st, this);
      if (q) { this.pending.unshift(q); out.ask = q.q; out.opts = q.opts; }
      else { out.lines.push(T('סיימנו לעבור על הכול. אפשר לראות את התמונה המעודכנת במסך הבית.')); out.ask = null; }
      out.kind = out.changed ? 'ok' : 'info';
      return out;
    }
  }
  if (p.cmd === 'done' && top && top.type === 'rev') { this.pending = this.pending.filter(x => x.type !== 'rev'); out.lines.push(T('בסדר, עצרנו. כתבו "תעבור על מה שהעליתי" כדי להמשיך מאיפה שעצרנו.')); return out; }
  /* an answer to the question asked last */
  if (top && !p.cmd) {
    if (top.type === 'cat' && !p.items.some(i => i.amount)) {
      const c = bestCat(p.text), rest = leftover(p.text);
      if (c || rest) {
        this.pending.shift();
        const it = { ...top.item, dir: top.item.dir || (c ? c.dir : 'out'), cat: c ? c.cat : top.item.dir === 'in' ? 'הכנסה אחרת' : 'אחר', label: c ? c.label : rest.slice(0, 40) };
        if (c && c.weight !== undefined && top.item.dir === 'out') { it.cat = 'אחר'; it.label = rest.slice(0, 40) || T('אחר'); }
        p.items = [it]; p.answered = true;
      }
    } else if (top.type === 'amount' && p.items.length <= 1) {
      const A = amounts(p.text).list;
      if (A.length === 1 && !(p.items[0] && p.items[0].cat && p.items[0].cat !== top.item.cat)) {
        this.pending.shift();
        const f = freqOf(p.text, top.item.cat, today);
        p.items = [{ ...top.item, amount: A[0].v, cur: curOf(p.text), freq: f.freq, date: f.date, day: dayOf(p.text) }]; p.answered = true;
      }
    } else if (top.type === 'day') {
      const A = amounts(p.text, { small: true }).list, d = dayOf(p.text) || (A.length === 1 && A[0].v >= 1 && A[0].v <= 31 && Number.isInteger(A[0].v) ? A[0].v : null);
      if (d) {
        this.pending.shift();
        const t = st.txns.find(x => x.id === top.id);
        if (t) { t.date = lastDay(today, d); MP.reconcile(st); out.changed = true; out.lines.push(T('{label} נכנסת ב-{d} בכל חודש.', { label: t.desc, d })); }
        p.items = []; p.answered = true;
      }
    } else if (top.type === 'debt') {
      const A = amounts(p.text).list;
      if (A.length === 1 && A[0].v < top.total) {
        this.pending.shift();
        p.items = [{ kind: 'flow', dir: 'out', cat: 'משכנתא והלוואות', label: top.label, amount: A[0].v, freq: 'month', cur: curOf(p.text) || top.cur }]; p.answered = true;
      }
    } else if (top.type === 'topic') {
      /* a bare number answers the question: balance, saving goal, income or housing */
      const A = amounts(p.text).list, only = A.length === 1 && !p.items.some(i => i.kind !== 'flow' || i.cat) && !/(?:^|[^\p{L}])(?:ו?עוד|גם|also|another|more)(?=$|[^\p{L}])/iu.test(p.text);
      if (only) {
        const v = A[0].v, cur = curOf(p.text);
        if (top.topic === 'balance') p.items = [{ kind: 'balance', acct: 'bank', amount: v, cur }];
        else if (top.topic === 'goal') p.items = [{ kind: 'save', amount: v, cur }];
        else if (top.topic === 'income') p.items = [{ kind: 'flow', dir: 'in', cat: 'משכורת', label: 'משכורת', amount: v, cur, freq: 'month', day: dayOf(p.text) }];
        else if (top.topic === 'home') p.items = [{ kind: 'flow', dir: 'out', cat: 'דיור', label: 'שכר דירה', amount: v, cur, freq: 'month', day: dayOf(p.text) }];
        if (top.topic !== 'bills') p.answered = true;
      }
      this.pending.shift();
    }
  }
  if (p.cmd === 'skip' || p.cmd === 'done') {
    if (top) this.pending.shift();
    if (p.cmd === 'done') { this.pending = []; out.lines.push(T('מעולה. הכול שמור. אפשר לחזור ולכתוב לי בכל זמן.')); return out; }
    const q = this.pending.length ? null : nextQuestion(MP, st, this);
    out.lines.push(T('בסדר, נמשיך.')); if (q) out.ask = q;
    else if (this.pending.length) out.ask = this.pending[0].q;
    return out;
  }
  if (p.cmd === 'help') { out.lines = HELP().map(s => T(s)); out.kind = 'help'; return out; }
  if (p.cmd === 'undo') { out.kind = 'undo'; return out; }
  if (p.cmd === 'summary') {
    const items = chatItems(st);
    if (!items.length) out.lines.push(T('עוד לא רשמתי הוצאות או הכנסות קבועות.'));
    else {
      out.lines.push(T('מה שרשמתי כקבוע בכל חודש:'));
      for (const i of items) out.lines.push(T('{label}: {a} ({dir})', { label: i.label, a: fmt(i.amount, i.cur), dir: i.dir === 'in' ? T('הכנסה') : T('הוצאה') }));
      const inc = items.filter(i => i.dir === 'in').reduce((n, i) => n + i.amount, 0), exp = items.filter(i => i.dir === 'out').reduce((n, i) => n + i.amount, 0);
      out.lines.push(T('בסך הכול: {i} נכנס, {o} יוצא, נשאר {n}.', { i: fmt(inc), o: fmt(exp), n: fmt(inc - exp) }));
    }
    out.kind = 'summary'; return out;
  }
  if (p.cmd === 'delete') {
    const items = chatTx(st), want = p.label ? T(p.label) : null;
    const hit = items.filter(t => want && t.desc === want).length ? items.filter(t => t.desc === want) : items.filter(t => p.cat && t.cat === p.cat);
    if (!hit.length) { out.lines.push(T('לא מצאתי מה למחוק. כתבו למשל "תמחק את החשמל".')); return out; }
    for (const t of hit) st.txns.splice(st.txns.indexOf(t), 1);
    if (p.cat && !chatTx(st).some(t => t.cat === p.cat) && st.settings.budgets) delete st.settings.budgets[p.cat];
    if (!chatTx(st).some(t => t.amount > 0) && hit.some(t => t.amount > 0)) st.settings.planInc = 0;
    syncPlan(MP, st); MP.reconcile(st);
    out.changed = true; out.lines.push(T('מחקתי: {l}', { l: hit.map(t => t.desc).join(', ') })); return out;
  }

  /* save everything that was understood; ask about what was not */
  const asks = [];
  for (const it of p.items) {
    if (it.kind === 'debt') { asks.push({ type: 'debt', label: it.label, total: it.amount || it.total, cur: it.cur, q: T('ה{label} היא בסך {a}. כמה ההחזר החודשי?', { label: T(it.label), a: fmt(it.total, it.cur) }) }); continue; }
    if (it.kind === 'flow' && !it.cat) { asks.push({ type: 'cat', item: { ...it, kind: 'flow' }, q: it.dir === 'in' ? T('מאיפה מגיעים ה-{a}?', { a: fmt(it.amount, it.cur) }) : T('על מה ה-{a}?', { a: fmt(it.amount, it.cur) }) }); continue; }
    if (it.kind === 'flow' && !it.amount) { asks.push({ type: 'amount', item: it, q: it.dir === 'in' ? T('כמה {label} נכנסת בחודש?', { label: T(it.label) }) : T('כמה עולה {label} בחודש?', { label: T(it.label) }) }); continue; }
    const line = apply(MP, st, it, today, fmt);
    if (line) { out.lines.push(line); out.saved.push(it); out.changed = true; }
    /* salary with no day: ask when it comes in, so the forecast knows the low point */
    if (it.kind === 'flow' && it.cat === 'משכורת' && it.freq !== 'once' && !it.day && !this.asked['day:' + T(it.label)]) {
      const t = chatTx(st).find(x => x.desc === T(it.label) && x.amount > 0);
      if (t) { this.asked['day:' + T(it.label)] = 1; asks.push({ type: 'day', id: t.id, q: T('באיזה יום בחודש נכנסת ה{label}? (אם לא תגידו, אניח ה-10)', { label: T(it.label) }) }); }
    }
  }
  if (out.changed) MP.reconcile(st);
  this.pending = asks.concat(this.pending.filter(x => x.type !== 'topic')).slice(0, 5);
  if (!out.lines.length && !asks.length && !p.answered) {
    out.kind = 'unknown';
    if (top && top.type === 'rev') { out.lines.push(T('לא הבנתי. בחרו אחת מהאפשרויות, כתבו שם של קטגוריה, או "דלג".')); out.ask = top.q; out.opts = top.opts; return out; }
    out.lines.push(T('לא הבנתי את זה. נסו משפט קצר עם סכום, למשל "חשמל 400 בחודש", או כתבו "עזרה".'));
    if (top && top.q) out.ask = top.q;
    if (top && top.type === 'topic') out.ask = null;
    return out;
  }
  out.ask = this.pending.length ? this.pending[0].q : nextQuestion(MP, st, this);
  if (this.pending.length) out.opts = this.pending[0].opts;
  if (this.pending.length && this.pending[0].type === 'topic' && !out.ask) out.ask = null;
  return out;
};
Engine.prototype.greet = function (MP, st, today) {
  const T = MP.T;
  const lines = st.txns.length ? [T('היי! אפשר לשאול אותי על הכסף שלכם, למשל "כמה הוצאתי על סופר החודש?", או לספר לי על הכנסה או הוצאה ואני ארשום.')]
    : [T('היי! ספרו לי במילים שלכם על ההכנסות וההוצאות, ואני אמלא את הנתונים בשבילכם.'), T('אפשר גם ללחוץ על המיקרופון ולדבר.')];
  const tip = today && api.Ask ? api.Ask.briefing(MP, st, today) : null;
  if (tip) lines.push(tip);
  this.pending = this.pending.filter(x => x.type !== 'topic');
  if (st.txns.some(t => t.imp)) {
    const n = countUnclear(MP, st);
    lines.push(n === 1 ? T('ראיתי שייבאת קבצים. יש דבר אחד שאשמח לברר איתך: כתבו "תעבור על מה שהעליתי".') : n ? T('ראיתי שייבאת קבצים. יש {n} דברים שאשמח לברר איתך: כתבו "תעבור על מה שהעליתי".', { n }) : T('ראיתי שייבאת קבצים. כתבו "תעבור על מה שהעליתי" ואסכם לכם מה מצאתי.'));
    return { lines, ask: null, review: true };
  }
  const q = this.pending.length ? this.pending[0].q : nextQuestion(MP, st, this);
  return { lines, ask: q };
};

const api = { parse, amounts, bestCat, nextReview, importSummary, goalDate, lastDay, Engine, chatItems, CHAT_FP, HELP };
if (typeof module !== 'undefined' && module.exports) module.exports = api;
if (root) root.MPAssistant = api;
})(typeof window !== 'undefined' ? window : (typeof globalThis !== 'undefined' ? globalThis : null));
