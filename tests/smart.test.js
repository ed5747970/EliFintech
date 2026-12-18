/* v2.11: import without questions, "what's new" insights, "your week", quick check. Run: npm test */
const test = require('node:test');
const assert = require('node:assert/strict');
const MP = require('../web/js/core.js');
const S = require('../web/js/sample.js');

const TODAY = '2026-12-18';
const BANK = 'תאריך,תיאור,חובה,זכות,יתרה\n01/12/2026,משכורת,,9000,12000\n03/12/2026,שופרסל,300,,11700\n05/12/2026,פז,200,,11500\n';
const CARD = 'תאריך עסקה,שם בית העסק,סכום חיוב,תאריך חיוב\n02/12/2026,WOLT,80,10/01/2027\n04/12/2026,סופר-פארם,120,10/01/2027\n';
const plan = (st, csv, name) => MP.autoPlan(st, MP.analyze(csv), name, MP.parseCSV(csv));
const importAs = (st, p, csv, name) => {
  const an = MP.analyze(csv); let acc = p.acc && st.accounts.find(a => a.id === p.acc);
  if (!acc) acc = MP.addAccount(st, { name: p.create.name, type: p.create.type, last4: p.create.last4 });
  MP.importRows(st, acc.id, an, p.map, name, csv, '2026-12-18T10:00:00Z'); acc.map = { ...p.map, names: an.names.join('|') }; return acc;
};

test('file hints: card digits from the file name or the title line, never a year', () => {
  assert.equal(MP.fileHints('card-1234.csv', []).last4, '1234');
  assert.equal(MP.fileHints('export-2026.csv', []).last4, '');
  assert.equal(MP.fileHints('tnuot.csv', [['פירוט עסקאות לכרטיס ויזה 5678'], ['תאריך', 'סכום', 'תיאור']]).last4, '5678');
  assert.equal(MP.fileHints('leumi.csv', []).org, 'leumi');
  /* a company named in a transaction row is not the file's company */
  assert.equal(MP.fileHints('x.csv', [['תאריך', 'תיאור', 'סכום'], ['01/12/2026', 'ישראכרט', '100']]).org, '');
});

test('first files open their own accounts; the same files again go to the same accounts', () => {
  const st = MP.newState();
  const p1 = plan(st, BANK, 'bank.csv'); assert.ok(p1.sure); assert.equal(p1.create.type, 'bank');
  const bank = importAs(st, p1, BANK, 'bank.csv');
  const p2 = plan(st, CARD, 'visa-4321.csv'); assert.ok(p2.sure); assert.equal(p2.create.type, 'card'); assert.equal(p2.create.last4, '4321');
  const card = importAs(st, p2, CARD, 'visa-4321.csv');
  assert.equal(plan(st, BANK, 'bank (1).csv').acc, bank.id);
  const again = plan(st, CARD, 'visa-4321 (2).csv'); assert.equal(again.acc, card.id); assert.equal(again.why, 'last4');
  /* another card with the same layout but other digits is a new account, not the old card */
  const other = plan(st, CARD, 'visa-9999.csv'); assert.ok(other.sure); assert.equal(other.acc, null); assert.equal(other.create.last4, '9999');
});

test('it asks when it cannot tell which account', () => {
  const st = MP.newState();
  MP.addAccount(st, { name: 'A', type: 'bank' }); MP.addAccount(st, { name: 'B', type: 'bank' });
  assert.equal(plan(st, BANK, 'bank.csv').sure, false);
  /* a file it cannot read well is never imported without the column screen */
  assert.equal(plan(MP.newState(), 'a,b,c\n1,2,3\n4,5,6\n', 'x.csv').sure, false);
});

function demo() {
  const hh = S.makeHousehold(TODAY), st = MP.newState(), ids = {};
  for (const a of hh.accounts) ids[a.key] = MP.addAccount(st, { name: a.name, type: a.type, last4: a.last4, balance: a.balance ?? null, balAsOf: a.balance ? TODAY : null, balSrc: a.balance ? 'manual' : null }).id;
  for (const a of hh.accounts) if (a.payFrom) st.accounts.find(x => x.id === ids[a.key]).payFrom = ids[a.payFrom];
  for (const f of hh.files) { const an = MP.analyze(f.csv); MP.importRows(st, ids[f.acc], an, an.map, f.name, f.csv, '2026-12-18T10:00:00Z'); }
  return st;
}

test('insights: a fixed charge that went up, fees, and hiding one', () => {
  const st = demo(), I = MP.insights(st, TODAY);
  const up = I.items.find(x => x.type === 'priceUp'); assert.ok(up, 'price rise found'); assert.match(up.title, /SPOTIFY/);
  assert.ok(I.items.some(x => x.type === 'fees'));
  /* food delivery is not a fixed charge, so it is not a "price rise" */
  assert.ok(!I.items.some(x => x.type === 'priceUp' && /WOLT/.test(x.title)));
  MP.dismissInsight(st, up.id, TODAY);
  assert.ok(!MP.insights(st, TODAY).items.some(x => x.id === up.id));
});

test('insights: a category well above its average', () => {
  const st = MP.newState(), a = MP.addAccount(st, { name: 'Bank', type: 'bank' });
  const add = (d, x, desc) => st.txns.push({ id: 't' + d + desc, acc: a.id, fp: 'f' + d + desc, added: '2026-12-01T00:00:00Z', date: d, desc, amount: -x, cur: 'ILS', cat: 'אוכל בחוץ', catUser: true });
  for (const m of ['09', '10', '11']) add(`2026-${m}-10`, 400, 'מסעדה ' + m);
  add('2026-12-05', 900, 'מסעדה גדולה');
  MP.reconcile(st);
  const s = MP.insights(st, TODAY).items.find(x => x.type === 'spike');
  assert.ok(s); assert.equal(s.cat, 'אוכל בחוץ'); assert.equal(s.amount, 500);
});

test('your week: the month budget for day-to-day spending, spread over the weeks left', () => {
  const st = MP.newState(), a = MP.addAccount(st, { name: 'Bank', type: 'bank' });
  st.settings.budgets = { 'מזון וסופר': 2000, 'דיור': 5000 };
  st.txns.push({ id: 'x1', acc: a.id, fp: 'x1', added: '2026-12-01T00:00:00Z', date: '2026-12-08', desc: 'Super', amount: -600, cur: 'ILS', cat: 'מזון וסופר', catUser: true });
  st.txns.push({ id: 'x2', acc: a.id, fp: 'x2', added: '2026-12-01T00:00:00Z', date: '2026-12-14', desc: 'Super 2', amount: -100, cur: 'ILS', cat: 'מזון וסופר', catUser: true });
  st.txns.push({ id: 'x3', acc: a.id, fp: 'x3', added: '2026-12-01T00:00:00Z', date: '2026-12-15', desc: 'Rent', amount: -5000, cur: 'ILS', cat: 'דיור', catUser: true });
  MP.reconcile(st);
  const w = MP.week(st, TODAY);
  /* rent is fixed, so only food counts. Week of Sun 13/12: 1,400 left for 19 days (13-31), 7 of them this week */
  assert.equal(w.basis, 'budget'); assert.equal(w.budget, 2000); assert.equal(w.weekStart, '2026-12-13');
  assert.equal(w.allow, Math.round(1400 * 7 / 19 * 100) / 100); assert.equal(w.spent, 100);
  assert.equal(MP.week(MP.newState(), TODAY), null);
});

test('quick check: new transactions wait until confirmed, and confirmed ones survive a backup', () => {
  const st = demo(), q = MP.quickList(st, TODAY);
  assert.ok(q.length > 0);
  MP.confirmTxn(st, q[0].id);
  assert.equal(MP.quickList(st, TODAY).length, q.length - 1);
  const back = MP.sanitize(JSON.parse(JSON.stringify({ ...st, seen: { 'up|x': TODAY, __proto__x: 1 } })));
  assert.equal(back.txns.find(t => t.id === q[0].id).ok, true);
  assert.equal(back.seen['up|x'], TODAY);
  /* the guessed category is offered first */
  assert.equal(MP.catChoices(st, q[1])[0], q[1].cat);
});
