const test = require('node:test'), assert = require('node:assert/strict');
const MP = require('../web/js/core.js');
global.MP = MP;
const A = require('../web/js/assistant.js');
require('../web/js/assistant-ask.js');
const TODAY = '2026-12-18';
const fmt = (n, c) => Math.round(n) + ' ' + (c || 'ILS');
const items = s => A.parse(s, TODAY).items;
const pick = (s, k) => items(s).map(i => k.map(x => i[x]));

test('amounts: thousands, "אלף", "k", dates and days of the month are not amounts', () => {
  const v = s => A.amounts(s).list.map(a => a.v);
  assert.deepEqual(v('משכורת 12,000'), [12000]);
  assert.deepEqual(v('12 אלף'), [12000]);
  assert.deepEqual(v('4.5 אלף'), [4500]);
  assert.deepEqual(v('40k'), [40000]);
  assert.deepEqual(v('אלפיים שקל'), [2000]);
  assert.deepEqual(v('שלושת אלפים'), [3000]);
  assert.deepEqual(v('12 אלף ו-500'), [12500]);
  assert.deepEqual(v('קניתי ב-5.12 ב-350'), [350]);
  assert.deepEqual(v('נכנסת ב-10 לחודש והיא 9,000'), [9000]);
  assert.deepEqual(v('לחסוך 30,000 עד 2028'), [30000]);
  assert.deepEqual(v('ריבית 4%'), []);
});

test('one message with several items, the words before or after each amount', () => {
  assert.deepEqual(pick('המשכורת שלי 12,000, שכר דירה 4,500', ['dir', 'cat', 'amount']), [['in', 'משכורת', 12000], ['out', 'דיור', 4500]]);
  assert.deepEqual(pick('שכר דירה 4,500 וחשמל 400', ['cat', 'label', 'amount']), [['דיור', 'שכר דירה', 4500], ['חשבונות ותקשורת', 'חשמל', 400]]);
  assert.deepEqual(pick('4,500 שכר דירה ו-400 חשמל', ['cat', 'amount']), [['דיור', 4500], ['חשבונות ותקשורת', 400]]);
  assert.deepEqual(pick('ועד בית 250 וארנונה 600', ['label', 'amount']), [['ועד בית', 250], ['ארנונה', 600]]);
  assert.deepEqual(pick('ביטוח רכב 3600 בשנה וביטוח בריאות 150', ['label', 'freq']), [['ביטוח רכב', 'year'], ['ביטוח בריאות', 'month']]);
  assert.deepEqual(pick('salary 12000, rent 4500', ['cat', 'amount']), [['משכורת', 12000], ['דיור', 4500]]);
});

test('who earns it, how often, and when', () => {
  assert.deepEqual(pick('המשכורת שלי 12,000 ושל בן הזוג 9,000', ['label', 'amount']), [['משכורת', 12000], ['משכורת בן/בת הזוג', 9000]]);
  assert.deepEqual(pick('אני מרוויח 10,000 ואשתי 7,000', ['dir', 'label']), [['in', 'משכורת'], ['in', 'משכורת בן/בת הזוג']]);
  assert.equal(items('ארנונה 600 כל חודשיים')[0].freq, 'bimonth');
  assert.equal(items('המשכורת נכנסת ב-10 לחודש והיא 12 אלף')[0].day, 10);
  const once = items('קניתי היום בסופר ב-350')[0];
  assert.deepEqual([once.freq, once.date, once.cat, once.amount], ['once', TODAY, 'מזון וסופר', 350]);
  assert.equal(items('אתמול שילמתי 200 על דלק')[0].date, '2026-12-17');
  /* paying rent is still monthly, even said in the past */
  assert.equal(items('שילמתי שכר דירה 4,500')[0].freq, 'month');
  assert.deepEqual(pick('300 על מתנות', ['cat', 'label']), [['אחר', 'מתנות']]);
  assert.equal(items('משלם 300 על חוגים')[0].cat, 'חינוך וילדים');
});

test('balances, saving goals and loans', () => {
  assert.deepEqual(pick('יש לי 15,000 בעו"ש ו-40 אלף בחיסכון', ['kind', 'acct', 'amount']), [['balance', 'bank', 15000], ['balance', 'savings', 40000]]);
  assert.deepEqual(pick('רוצה לחסוך 1,000 בחודש', ['kind', 'amount']), [['save', 1000]]);
  assert.deepEqual(pick('רוצה לחסוך 30,000 לרכב עד יוני', ['kind', 'name', 'target', 'date']), [['goal', 'רכב', 30000, '2027-06-30']]);
  assert.deepEqual(pick('יעד 50,000 לדירה עד 2028', ['name', 'date']), [['דירה', '2028-12-31']]);
  assert.deepEqual(pick('הלוואה של 60,000', ['kind', 'total']), [['debt', 60000]]);
});

test('a conversation fills the app and asks about what is missing', () => {
  const st = MP.newState(), e = new A.Engine();
  const g = e.greet(MP, st);
  assert.match(g.ask, /ההכנסה החודשית/);
  let r = e.handle(MP, st, 'המשכורת שלי 12,000 ושכר דירה 4,500', TODAY, fmt);
  assert.equal(r.lines.length, 2); assert.ok(r.changed); assert.match(r.ask, /באיזה יום/);
  assert.equal(st.accounts.length, 1); assert.equal(st.accounts[0].type, 'bank');
  assert.equal(st.settings.planInc, 12000); assert.equal(st.settings.budgets['דיור'], 4500);
  r = e.handle(MP, st, 'ב-25 לחודש', TODAY, fmt);
  const sal = st.txns.find(t => t.cat === 'משכורת');
  assert.equal(sal.date, '2026-11-25');                 /* the 25th is still ahead this month: last month's */
  assert.match(r.ask, /בחשבון העו"ש/);
  r = e.handle(MP, st, '15 אלף', TODAY, fmt);
  assert.equal(st.accounts[0].balance, 15000);
  r = e.handle(MP, st, 'ועוד 300', TODAY, fmt);
  assert.equal(r.changed, false); assert.match(r.ask, /על מה/);
  r = e.handle(MP, st, 'גן', TODAY, fmt);
  assert.equal(st.txns.find(t => t.desc === 'גן').amount, -300);
  /* saying it again changes the amount instead of adding a second rent */
  r = e.handle(MP, st, 'שכר דירה 4,800', TODAY, fmt);
  assert.equal(st.txns.filter(t => t.cat === 'דיור').length, 1); assert.equal(st.settings.budgets['דיור'], 4800);
  assert.match(r.lines[0], /עודכן/);
  /* monthly items become recurring, so the forecast carries them on */
  MP.reconcile(st);
  assert.ok(st._series.some(s => s.cat === 'משכורת' && s.standing));
  r = e.handle(MP, st, 'תמחק את הגן', TODAY, fmt);
  assert.ok(!st.txns.some(t => t.desc === 'גן')); assert.equal(st.settings.budgets['חינוך וילדים'], undefined);
  r = e.handle(MP, st, 'מה רשמת?', TODAY, fmt);
  assert.equal(r.kind, 'summary'); assert.match(r.lines.at(-1), /7200/);
  assert.equal(e.handle(MP, st, 'בטל', TODAY, fmt).kind, 'undo');
  assert.equal(e.handle(MP, st, 'בלה בלה', TODAY, fmt).kind, 'unknown');
  /* the saved data survives a reload and a backup */
  const back = MP.sanitize(JSON.parse(JSON.stringify(st)));
  assert.equal(A.chatItems(back).length, A.chatItems(st).length);
});

test('what the chat saved is not shown as a new charge in "what\'s new"', () => {
  const st = MP.newState(), e = new A.Engine();
  e.handle(MP, st, 'שכר דירה 4,500 ונטפליקס 50', TODAY, fmt);
  assert.ok(!MP.insights(st, TODAY).items.some(i => i.type === 'newSub'));
});

test('a big loan asks for the monthly payment', () => {
  const st = MP.newState(), e = new A.Engine();
  let r = e.handle(MP, st, 'יש לנו הלוואה של 60,000', TODAY, fmt);
  assert.equal(r.changed, false); assert.match(r.ask, /ההחזר החודשי/);
  r = e.handle(MP, st, '1,200', TODAY, fmt);
  assert.equal(st.txns[0].amount, -1200); assert.equal(st.txns[0].cat, 'משכנתא והלוואות');
});

test('every text of the assistant has an English version', () => {
  const fs = require('fs'), path = require('path'), EN = require('../web/js/i18n.js');
  const missing = [];
  for (const f of ['assistant.js', 'assistant-ui.js', 'assistant-ask.js']) {
    const src = fs.readFileSync(path.join(__dirname, '../web/js', f), 'utf8');
    for (const m of src.matchAll(/\bT\('((?:[^'\\]|\\.)*)'/g)) { const k = m[1].replace(/\\'/g, "'"); if (EN[k] === undefined) missing.push(f + ': ' + k); }
  }
  for (const k of A.HELP()) if (EN[k] === undefined) missing.push('help: ' + k);
  assert.deepEqual(missing, []);
});

test('a small bare number is a count, not money ("2 דירות")', () => {
  assert.deepEqual(items('יש לי 2 דירות'), []);
  assert.equal(items('עמלה 5 ₪')[0].amount, 5);
  const st = MP.newState(), e = new A.Engine();
  e.handle(MP, st, 'המשכורת שלי 9,000', TODAY, fmt);
  e.handle(MP, st, '5', TODAY, fmt);                 /* the salary day still takes a small number */
  assert.equal(st.txns[0].date, '2026-12-05');
});

test('"go over what I uploaded": a summary, then one question per unclear business, learnt for similar ones', () => {
  const S = require('../web/js/sample.js');
  const st = MP.newState(), hh = S.makeHousehold(TODAY, 'he'), ids = {};
  for (const a of hh.accounts) ids[a.key] = MP.addAccount(st, { name: a.name, type: a.type, last4: a.last4 }).id;
  for (const a of hh.accounts) if (a.payFrom) st.accounts.find(x => x.id === ids[a.key]).payFrom = ids[a.payFrom];
  for (const f of hh.files) { const an = MP.analyze(f.csv); MP.importRows(st, ids[f.acc], an, an.map, f.name, f.csv); }
  const odd = st.txns.filter(t => t.imp && t.amount < 0 && t.kind === 'normal').slice(0, 3);
  for (const t of odd) t.desc = 'ק.ש. שירותים בעמ';
  MP.reconcile(st);
  const e = new A.Engine();
  assert.equal(A.parse('יכול לעבור על מה שהעליתי רק לברר את הנתונים?', TODAY).cmd, 'review');
  let r = e.handle(MP, st, 'יכול לעבור על מה שהעליתי רק לברר את הנתונים?', TODAY, fmt);
  assert.equal(r.kind, 'review'); assert.match(r.lines[0], /140 תנועות/);
  assert.match(r.ask, /ק\.ש\. שירותים/); assert.ok(r.opts.some(o => o.value === 'skip'));
  r = e.handle(MP, st, 'זה הגן של הילדים', TODAY, fmt);
  assert.ok(r.changed);
  assert.ok(odd.every(t => t.cat === 'חינוך וילדים' && t.ok));
  assert.equal(MP.guessCat('ק.ש. שירותים בעמ', -100, st.rules), 'חינוך וילדים');   /* learnt for next time */
  assert.equal(r.ask, null); assert.match(r.lines.at(-1), /סיימנו/);
});

/* ---------- v2.13: questions about the money, rules and budgets from the chat ---------- */
function household(lang) {
  const S = require('../web/js/sample.js');
  const st = MP.newState(), hh = S.makeHousehold(TODAY, lang || 'he'), ids = {};
  for (const a of hh.accounts) ids[a.key] = MP.addAccount(st, { name: a.name, type: a.type, last4: a.last4 }).id;
  for (const a of hh.accounts) if (a.payFrom) st.accounts.find(x => x.id === ids[a.key]).payFrom = ids[a.payFrom];
  for (const f of hh.files) { const an = MP.analyze(f.csv); MP.importRows(st, ids[f.acc], an, an.map, f.name, f.csv); }
  MP.reconcile(st);
  return st;
}
const ask = (e, st, q) => e.handle(MP, st, q, TODAY, fmt);

test('questions about spending are answered from the data, without changing it', () => {
  const st = household(), e = new A.Engine(), before = JSON.stringify(st.txns);
  let r = ask(e, st, 'כמה הוצאתי החודש?');
  assert.equal(r.intent, 'spent'); assert.equal(r.changed, false); assert.match(r.lines[0], /^החודש יצאו \d+ ILS/);
  assert.ok(r.bars.length >= 3); assert.equal(r.go.to, 'budget');
  /* the same total the budget screen shows */
  const v = MP.budgetView(st, '2026-12'); assert.match(r.lines[0], new RegExp(String(Math.round(v.exp))));
  r = ask(e, st, 'כמה הוצאתי על סופר החודש?');
  assert.match(r.lines[0], /על מזון וסופר/);
  r = ask(e, st, 'כמה הוצאתי בשופרסל בחודש שעבר?');
  assert.match(r.lines[0], /בחודש שעבר.*"שופרסל"/);
  r = ask(e, st, 'כמה הוצאתי בוולט?');                 /* written in Hebrew, "WOLT" on the statement */
  assert.match(r.lines[0], /"וולט" \([1-9]/);
  assert.equal(ask(e, st, 'השוואה לחודש שעבר').intent, 'compare');
  assert.match(ask(e, st, 'השוואה לחודש שעבר').lines[0], /החודש עד היום/);
  assert.equal(ask(e, st, 'מה החיובים הקבועים שלי?').intent, 'subs');
  assert.equal(ask(e, st, 'איפה אני חורג?').intent, 'over');
  assert.equal(ask(e, st, 'כמה נשאר לי השבוע?').intent, 'left');
  assert.equal(ask(e, st, 'יהיה לי מינוס בחודש הקרוב?').intent, 'forecast');
  assert.equal(ask(e, st, 'איך אפשר לחסוך?').intent, 'tips');
  assert.equal(ask(e, st, 'כמה כסף יש לי?').intent, 'balance');
  assert.equal(ask(e, st, 'כמה נכנס החודש?').intent, 'earned');
  assert.equal(ask(e, st, 'מה ההוצאות הגדולות החודש?').intent, 'bigs');
  assert.equal(JSON.stringify(st.txns), before);
  /* English works too */
  assert.equal(ask(e, st, 'How much did I spend on groceries this month?').intent, 'spent');
  assert.equal(ask(e, st, 'Where am I overspending?').intent, 'over');
});

test('"can I afford it?" uses the money free after the coming charges', () => {
  const st = household(), e = new A.Engine(), free = MP.home(st, TODAY).avail.value;
  let r = ask(e, st, 'אפשר לקנות מקרר ב-4,000?');
  assert.equal(r.intent, 'afford'); assert.match(r.lines[0], /^כן/);
  r = ask(e, st, `האם אני יכול להרשות לעצמי רכב ב-${Math.round(free + 5000)}?`);
  assert.match(r.lines[0], /^לא כרגע/);
});

test('data entry still works the same next to questions', () => {
  const st = MP.newState(), e = new A.Engine();
  assert.equal(A.Ask.detect(MP, st, 'המשכורת שלי 12,000', TODAY), null);
  assert.equal(A.Ask.detect(MP, st, 'מה רשמת?', TODAY), null);
  assert.equal(A.Ask.detect(MP, st, 'קניתי היום בסופר ב-350', TODAY), null);
  ask(e, st, 'המשכורת שלי 12,000');
  assert.equal(st.txns[0].amount, 12000);
  /* with no transactions yet, a question says how to start instead of guessing */
  assert.match(ask(e, st, 'כמה הוצאתי החודש?').lines[0], /עוד לא|עוד אין|יצאו/);
});

test('a rule for a business from the chat: asks first, then moves them all and remembers', () => {
  const st = household(), e = new A.Engine();
  const shuf = st.txns.filter(t => t.desc.includes('שופרסל'));
  for (const t of shuf) { t.cat = 'אחר'; t.catUser = true; }
  let r = ask(e, st, 'כל מה ששופרסל זה סופר');
  assert.equal(r.changed, false); assert.match(r.ask, /שופרסל.*למזון וסופר/); assert.ok(shuf.every(t => t.cat === 'אחר'));
  r = ask(e, st, 'כן');
  assert.ok(r.changed); assert.ok(shuf.every(t => t.cat === 'מזון וסופר'));
  assert.equal(MP.guessCat('שופרסל דיל', -100, st.rules), 'מזון וסופר');
  /* "no" changes nothing */
  r = ask(e, st, 'תסמן את וולט כקניות'); assert.match(r.ask, /וולט/);
  r = ask(e, st, 'לא'); assert.match(r.lines[0], /לא שיניתי/);
  assert.ok(st.txns.filter(t => /wolt/i.test(t.desc)).every(t => t.cat !== 'קניות'));
});

test('a budget from the chat', () => {
  const st = household(), e = new A.Engine();
  let r = ask(e, st, 'תקציב לאוכל בחוץ 800');
  assert.ok(r.changed); assert.equal(st.settings.budgets['אוכל בחוץ'], 800); assert.match(r.lines[1], /נשארו/);
  r = ask(e, st, 'בלי תקציב לאוכל בחוץ');
  assert.equal(st.settings.budgets['אוכל בחוץ'], undefined);
});

test('a question in the middle of going over the files keeps the open question', () => {
  const st = household(), e = new A.Engine();
  const odd = st.txns.filter(t => t.imp && t.amount < 0 && t.kind === 'normal').slice(0, 2);
  for (const t of odd) t.desc = 'ק.ש. שירותים בעמ';
  MP.reconcile(st);
  let r = ask(e, st, 'תעבור על מה שהעליתי');
  const q = r.ask; assert.ok(q);
  r = ask(e, st, 'כמה הוצאתי על סופר החודש?');
  assert.equal(r.intent, 'spent'); assert.equal(r.ask, q);
  assert.ok(odd.every(t => t.cat !== 'מזון וסופר'));
});
