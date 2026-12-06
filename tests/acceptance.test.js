/* Stage 1 acceptance tests on a fictional household. Run: npm test */
const test = require('node:test');
const assert = require('node:assert/strict');
const MP = require('../web/js/core.js');
const { makeHousehold } = require('../web/js/sample.js');

const TODAY = '2026-12-05';
const NOW = '2026-12-05T09:00:00Z';
const near = (a, b, msg) => assert.ok(Math.abs(a - b) < 0.011, `${msg}: ${a} != ${b}`);

function load(hh, opts = {}) {
  const st = MP.newState();
  const ids = {};
  for (const a of hh.accounts) ids[a.key] = MP.addAccount(st, { ...a, payFrom: null }).id;
  for (const a of hh.accounts) if (a.payFrom) st.accounts.find(x => x.id === ids[a.key]).payFrom = ids[a.payFrom];
  for (const a of hh.accounts) if (a.balance) { const x = st.accounts.find(y => y.id === ids[a.key]); x.balAsOf = TODAY; }
  const reports = {};
  for (const f of hh.files) {
    if (opts.skip && opts.skip.includes(f.acc)) continue;
    reports[f.acc] = imp(st, ids[f.acc], f.csv, f.name, opts.now);
  }
  return { st, ids, reports };
}
function imp(st, accId, csv, name, now) {
  const an = MP.analyze(csv);
  return MP.importRows(st, accId, an, an.map, name, csv, now || NOW);
}
const accTx = (st, id) => st.txns.filter(t => t.acc === id);
const months = ['2026-09', '2026-10', '2026-11'];

test('file analysis guesses the columns of bank and card files', () => {
  const hh = makeHousehold(TODAY);
  const card = MP.analyze(hh.files[2].csv);
  assert.equal(card.kind, 'card');
  assert.equal(card.names[card.map.chargeDate], 'תאריך חיוב');
  assert.equal(card.names[card.map.amount], 'סכום חיוב');
  assert.equal(card.names[card.map.origAmount], 'סכום עסקה');
  assert.equal(card.names[card.map.details], 'פירוט נוסף');
  const bank = MP.analyze(hh.files[0].csv);
  assert.equal(bank.kind, 'bank'); assert.equal(bank.map.mode, 'two');
  assert.equal(bank.names[bank.map.balance], 'יתרה');
});

test('imported totals reconcile with the source files, and the bank balance is read from the file', () => {
  const hh = makeHousehold(TODAY), { st, ids, reports } = load(hh);
  const T = hh.truth;
  assert.equal(reports.A.added.length, T.rowsA); assert.equal(reports.B.added.length, T.rowsB); assert.equal(reports.C.added.length, T.rowsCard);
  assert.equal(reports.C.skipped, 1, 'the card file total row is skipped, not an error');
  assert.equal(reports.A.errors.length + reports.B.errors.length + reports.C.errors.length, 0);
  near(MP.round2(accTx(st, ids.A).reduce((s, t) => s + t.amount, 0)), T.sumA, 'bank A sum');
  near(MP.round2(accTx(st, ids.B).reduce((s, t) => s + t.amount, 0)), T.sumB, 'bank B sum');
  near(MP.round2(-accTx(st, ids.C).reduce((s, t) => s + t.amount, 0)), T.sumCard, 'card sum');
  near(st.accounts.find(a => a.id === ids.A).balance, T.balA, 'bank A balance');
  near(st.accounts.find(a => a.id === ids.B).balance, T.balB, 'bank B balance');
  for (const m of months) {
    const v = MP.budgetView(st, m);
    near(v.exp, T.exp[m], 'expenses ' + m); near(v.inc, T.inc[m], 'income ' + m);
  }
});

test('the card bill in the bank is matched to the card detail and never counted twice', () => {
  const hh = makeHousehold(TODAY), { st, ids } = load(hh);
  const pays = accTx(st, ids.A).filter(t => /ישראכרט/.test(t.desc));
  assert.equal(pays.length, 3);
  for (const p of pays) {
    assert.equal(p.kind, 'card_payment'); assert.equal(p.review, undefined, 'matched exactly');
    assert.equal(p.link.diff, 0);
    near(p.link.sum, -p.amount, 'linked rows add up to the bill');
  }
  const v = MP.budgetView(st, '2026-10');
  assert.ok(v.lines.find(l => /ישראכרט/.test(l.desc)).excluded, 'bank card bill is not spending');
  assert.equal(v.byCat[MP.CAT_NODETAIL], undefined);
});

test('a card bill with no card detail is counted once and sent to review', () => {
  const hh = makeHousehold(TODAY), { st, ids } = load(hh, { skip: ['C'] });
  const pays = accTx(st, ids.A).filter(t => /ישראכרט/.test(t.desc));
  for (const p of pays) { assert.equal(p.kind, 'card_nodetail'); assert.equal(p.review.type, 'card_missing'); }
  const v = MP.budgetView(st, '2026-10');
  near(v.byCat[MP.CAT_NODETAIL], -pays.find(p => p.date.startsWith('2026-10')).amount, 'lump counted as spending');
});

test('transfers between own accounts, savings deposits, refunds', () => {
  const hh = makeHousehold(TODAY), { st, ids } = load(hh);
  const out = accTx(st, ids.A).filter(t => /העברה לחשבון/.test(t.desc)), inn = accTx(st, ids.B).filter(t => /העברה מחשבון/.test(t.desc));
  assert.ok(out.length >= 3 && out.every(t => t.kind === 'transfer' && !t.review)); assert.ok(inn.every(t => t.kind === 'transfer'));
  assert.equal(accTx(st, ids.A).find(t => /פיקדון/.test(t.desc)).kind, 'saving');
  const rent = accTx(st, ids.A).filter(t => /שכ"ד/.test(t.desc));
  assert.ok(rent.every(t => t.kind === 'normal' && t.cat === 'שכירות נכנסת'), 'rent received is income, not a transfer');
  const ref = accTx(st, ids.C).find(t => /זיכוי/.test(t.desc));
  assert.equal(ref.kind, 'refund'); assert.equal(ref.cat, 'קניות');
  const v = MP.budgetView(st, '2026-10');
  assert.equal(v.byCat['קניות'] || 0, 0, 'Zara purchase and refund cancel out');
  near(v.saved, 0, 'no saving in October'); near(MP.budgetView(st, '2026-11').saved, 1000, 'savings deposit in November');
});

test('1,200 in 12 payments: one line in the budget, 12 charges in the cash flow, no overlap', () => {
  const hh = makeHousehold(TODAY), { st } = load(hh);
  const plan = st._plans.find(p => /רהיטי/.test(p.desc));
  assert.equal(plan.n, 12); assert.equal(plan.total, 1200); assert.equal(Object.keys(plan.rows).length, 3);
  const v = MP.budgetView(st, '2026-09');
  const lines = v.lines.filter(l => /רהיטי/.test(l.desc) && !l.excluded);
  assert.equal(lines.length, 1); assert.equal(lines[0].amount, -1200);
  for (const m of ['2026-10', '2026-11', '2026-12']) assert.ok(MP.budgetView(st, m).lines.filter(l => /רהיטי/.test(l.desc)).every(l => l.excluded), 'monthly payments are not budget spending');
  const all = [];
  for (let k = 1; k <= 12; k++) all.push(plan.rows[k] ? plan.rows[k].chargeDate : plan.chargeOf(k));
  assert.equal(new Set(all).size, 12, '12 distinct charge dates');
  assert.equal(all[0], '2026-10-10'); assert.equal(all[11], '2027-09-10');
  const f = MP.forecast(st, TODAY, 365);
  const fromPlan = f.events.filter(e => e.plan === plan.id).map(e => e.k);
  assert.deepEqual(fromPlan, [4, 5, 6, 7, 8, 9, 10, 11, 12], 'payments 4-12 are expected');
  const dec = f.events.find(e => e.type === 'card_known' && e.date === '2026-12-10');
  assert.ok(dec.ids.includes(plan.rows[3].id), 'payment 3 comes from the imported row, once');
});

test('importing the same files again changes nothing', () => {
  const hh = makeHousehold(TODAY), { st, ids } = load(hh);
  const snap = JSON.stringify({ b: months.map(m => MP.budgetView(st, m)).map(v => [v.inc, v.exp, v.byCat]), f: MP.forecast(st, TODAY, 90).endBalance, n: st.txns.length, o: MP.opportunities(st, TODAY).totals });
  for (const f of hh.files) {
    const r = imp(st, ids[f.acc], f.csv, f.name, '2026-12-05T10:00:00Z');
    assert.equal(r.added.length, 0); assert.ok(r.sameFile); assert.ok(r.dup > 0);
  }
  const again = JSON.stringify({ b: months.map(m => MP.budgetView(st, m)).map(v => [v.inc, v.exp, v.byCat]), f: MP.forecast(st, TODAY, 90).endBalance, n: st.txns.length, o: MP.opportunities(st, TODAY).totals });
  assert.equal(again, snap);
});

test('an overlapping export adds only the new rows; near-duplicates go to manual review', () => {
  const full = makeHousehold(TODAY), lines = full.files[0].csv.split('\r\n');
  const early = [lines[0], lines[1], ...lines.slice(2).filter(l => /\/(09|10)\/2026,/.test(l.slice(0, 11)))].join('\r\n');
  const st = MP.newState(); const a = MP.addAccount(st, { name: 'עו"ש', type: 'bank' });
  imp(st, a.id, early, 'a.csv', '2026-11-20T09:00:00Z');
  assert.ok(st.txns.length > 10);
  const n1 = st.txns.length;
  const r = imp(st, a.id, full.files[0].csv, 'b.csv', NOW);
  assert.equal(r.added.length, full.truth.rowsA - n1); assert.equal(r.dup, n1);
  assert.equal(MP.reviews(st).filter(t => t.review.type === 'dup').length, 0);
  const shifted = 'תאריך,תיאור,חובה,זכות\r\n29/11/2026,דמי ניהול חשבון,15,\r\n';
  const r2 = imp(st, a.id, shifted, 'c.csv', '2026-12-05T11:00:00Z');
  assert.equal(r2.added.length, 1, 'date moved by one day, so it is not an exact duplicate');
  assert.equal(r2.added[0].review.type, 'dup', 'but it is flagged for review');
  MP.resolve(st, r2.added[0].id, 'dup', 'delete');
  assert.equal(imp(st, a.id, shifted, 'c.csv', NOW).added.length, 0, 'a deleted row does not come back');
});

test('a category correction is kept after re-import and can apply to the whole business', () => {
  const hh = makeHousehold(TODAY), { st, ids } = load(hh);
  const nf = accTx(st, ids.C).find(t => t.desc === 'NETFLIX.COM');
  assert.equal(nf.cat, 'מנויים');
  MP.setCategory(st, nf.id, 'פנאי ונופש', true);
  for (const f of hh.files) imp(st, ids[f.acc], f.csv, f.name, '2026-12-06T09:00:00Z');
  assert.ok(accTx(st, ids.C).filter(t => t.desc === 'NETFLIX.COM').every(t => t.cat === 'פנאי ונופש'));
  const wolt = accTx(st, ids.C).find(t => t.desc === 'WOLT');
  MP.setCategory(st, wolt.id, 'מזון וסופר', false);
  imp(st, ids.C, hh.files[2].csv, 'x.csv');
  assert.equal(st.txns.find(t => t.id === wolt.id).cat, 'מזון וסופר');
  assert.equal(accTx(st, ids.C).filter(t => t.desc === 'WOLT' && t.cat === 'מזון וסופר').length, 1, 'only that one row');
});

test('the forecast replaces an expected charge with the real one once it is imported', () => {
  const hh = makeHousehold(TODAY), { st, ids } = load(hh, { skip: ['C'] });
  const cardRows = hh.files[2].csv.split('\r\n');
  const head = cardRows.slice(0, 3), body = cardRows.slice(3, -1);
  const older = body.filter(l => !/,10\/12\/2026,|,10\/01\/2027,/.test(l));
  imp(st, ids.C, [...head, ...older].join('\r\n'), 'card-old.csv');
  const before = MP.forecast(st, TODAY, 40);
  const plan = st._plans.find(p => /רהיטי/.test(p.desc));
  const pay3 = before.events.filter(e => (e.plan === plan.id && e.k === 3));
  assert.equal(pay3.length, 1, 'payment 3 is expected');
  const nfBefore = before.events.filter(e => /NETFLIX/.test(e.label) && e.date === '2026-12-10');
  assert.equal(nfBefore.length, 1, 'Netflix bought in November is expected on the December bill');
  imp(st, ids.C, hh.files[2].csv, 'card-full.csv');
  const after = MP.forecast(st, TODAY, 40), plan2 = st._plans.find(p => /רהיטי/.test(p.desc));
  assert.equal(plan2.id, plan.id);
  assert.equal(after.events.filter(e => e.plan === plan.id && e.k === 3).length, 0, 'no longer a guess');
  const dec = after.events.find(e => e.type === 'card_known' && e.date === '2026-12-10');
  assert.ok(dec.ids.includes(plan2.rows[3].id));
  assert.equal(after.events.filter(e => /NETFLIX/.test(e.label) && e.date === '2026-12-10').length, 0, 'Netflix is now a real row on the bill, not a forecast');
  assert.ok(dec.ids.some(id => st.txns.find(t => t.id === id).desc === 'NETFLIX.COM'));
});

test('home screen metrics, with partial status when something is missing', () => {
  const hh = makeHousehold(TODAY), { st, ids } = load(hh);
  const h = MP.home(st, TODAY);
  near(h.f30.start, hh.truth.balA + hh.truth.balB, 'starts from both bank balances');
  assert.ok(h.f30.events.some(e => /משכורת/.test(e.label)) && h.f30.events.some(e => /משכנתא/.test(e.label)));
  assert.ok(h.f90.events.filter(e => /משכורת חברת אלפא/.test(e.label)).length === 3);
  assert.ok(h.avail.value >= 0 && h.avail.value <= h.f30.start);
  assert.equal(h.worth.status, 'full', h.worth.reasons.join('; '));
  near(h.worth.total, hh.truth.balA + hh.truth.balB + 25000 + 2100000 - 780000 + h.worth.items.find(i => i.acc.type === 'card').value, 'net worth adds up');
  assert.ok(h.worth.items.find(i => i.acc.type === 'card').value < -900, 'card debt includes future payments');
  st.accounts.find(a => a.id === ids.B).balance = null;
  const h2 = MP.home(st, TODAY);
  assert.equal(h2.f30.status, 'partial'); assert.ok(h2.f30.reasons.some(r => /אין יתרה/.test(r)));
  const empty = MP.home(MP.newState(), TODAY);
  assert.equal(empty.f30.status, 'na'); assert.equal(empty.avail.value, null);
});

test('every savings opportunity shows where its number came from; alternatives are not added up', () => {
  const hh = makeHousehold(TODAY), { st } = load(hh);
  const { ops, totals } = MP.opportunities(st, TODAY);
  const types = new Set(ops.map(o => o.type));
  for (const t of ['fee', 'interest', 'cardfee', 'cancel', 'price_up', 'insurance', 'telecom', 'fx']) assert.ok(types.has(t), 'found ' + t);
  for (const o of ops) {
    assert.ok(o.src.length > 0 && o.src.every(id => st.txns.some(t => t.id === id)), o.title + ' has source rows');
    assert.ok(o.basis && o.step && ['high', 'medium', 'low'].includes(o.certainty) && o.annual > 0 && o.cost >= 0);
  }
  const sp = ops.filter(o => /SPOTIFY/.test(o.title));
  assert.equal(sp.length, 2); assert.ok(sp.every(o => o.alternatives === 2));
  const byTarget = {}; for (const o of ops) byTarget[o.target] = Math.max(byTarget[o.target] || 0, o.monthly);
  near(totals.potential, Object.values(byTarget).reduce((a, b) => a + b, 0), 'potential counts the best option per expense');
  /* mark Spotify cancelled; with no Spotify charges after that, the saving is observed */
  const cancel = sp.find(o => o.type === 'cancel');
  MP.markAction(st, cancel.id, 'done', '2026-12-05', cancel);
  const later = MP.opportunities(st, '2027-01-20');
  const c2 = later.ops.find(o => o.id === cancel.id);
  assert.equal(c2.status, 'done'); near(c2.observed, 23.9, 'observed saving');
  assert.ok(later.totals.done >= 23.9 && later.totals.observed >= 23.9);
  assert.ok(!later.ops.some(o => o.target === cancel.target && o.status === 'open' && later.totals.potential >= totals.potential), 'the other Spotify option leaves the potential total');
});

test('clear errors for bad rows, and Hebrew files saved in windows-1255 are read', () => {
  const csv = 'תאריך,תיאור,סכום\n01/11/2026,סופר,-50\n32/11/2026,מסעדה,-80\n03/11/2026,קפה,abc\n';
  const an = MP.analyze(csv), r = MP.buildRows(an, an.map);
  assert.equal(r.rows.length, 1); assert.equal(r.errors.length, 2);
  assert.match(r.errors[0].msg, /תאריך לא תקין/); assert.equal(r.errors[0].line, 3);
  assert.match(r.errors[1].msg, /סכום/); assert.equal(r.errors[1].line, 4);
  const cp = s => Uint8Array.from([...s].map(ch => { const c = ch.charCodeAt(0); return c >= 0x5d0 && c <= 0x5ea ? c - 0x5d0 + 0xe0 : c; }));
  assert.equal(MP.decode(cp('תאריך,סכום')), 'תאריך,סכום');
});

test('manual entry: payments plan and a later import of the same purchase are merged', () => {
  const st = MP.newState(), c = MP.addAccount(st, { name: 'כרטיס', type: 'card' });
  MP.addManual(st, { acc: c.id, date: '2026-11-03', amount: -600, n: 6, desc: 'מקרר', cat: 'קניות' }, NOW);
  assert.equal(MP.budgetView(st, '2026-11').exp, 600);
  const f = MP.forecast(st, '2026-11-05', 400);
  assert.equal(f.events.filter(e => e.type === 'installment').length, 6);
  const csv = 'תאריך עסקה,שם בית העסק,סכום עסקה,סכום חיוב,תאריך חיוב,פירוט נוסף\n03/11/2026,מקרר,600,100,10/12/2026,תשלום 1 מתוך 6\n';
  imp(st, c.id, csv, 'c.csv');
  assert.equal(st._plans.length, 1); assert.equal(MP.budgetView(st, '2026-11').exp, 600);
  assert.equal(MP.forecast(st, '2026-11-05', 400).events.filter(e => e.type === 'installment').length, 5);
});

test('data from version 1 is carried over', () => {
  const st = MP.migrateV1({ settings: { cur: 'ILS', fx: { USD: 3.7 }, goal: 900, budgets: { Groceries: 600 } }, 'm-2026-11': { items: [{ id: 'x1', d: '2026-11-02', t: 'out', a: 120, c: 'Groceries', n: 'Supermarket' }, { id: 'x2', d: '2026-11-01', t: 'in', a: 5000, c: 'Salary', n: 'Pay', r: true }] } });
  const v = MP.budgetView(st, '2026-11');
  assert.equal(v.exp, 120); assert.equal(v.inc, 5000); assert.equal(v.byCat['מזון וסופר'], 120);
  assert.equal(st.settings.budgets['מזון וסופר'], 600);
});

test('English bank files: same totals, matches and savings tips; English text everywhere', () => {
  const hh = makeHousehold(TODAY, 'en'), { st, ids } = load(hh);
  const T = hh.truth;
  for (const m of months) { const v = MP.budgetView(st, m); near(v.exp, T.exp[m], 'expenses ' + m); near(v.inc, T.inc[m], 'income ' + m); }
  assert.ok(accTx(st, ids.A).filter(t => /Isracard/.test(t.desc)).every(t => t.kind === 'card_payment' && !t.review));
  assert.ok(accTx(st, ids.A).filter(t => /Transfer to/.test(t.desc)).every(t => t.kind === 'transfer'));
  assert.equal(accTx(st, ids.A).find(t => /savings/.test(t.desc)).kind, 'saving');
  assert.equal(accTx(st, ids.A).find(t => /Rent from/.test(t.desc)).cat, 'שכירות נכנסת');
  assert.equal(accTx(st, ids.C).find(t => /Refund Zara/.test(t.desc)).cat, 'קניות');
  assert.equal(st._plans.find(p => /Furniture/.test(p.desc)).total, 1200);
  MP.lang = 'en';
  try {
    const { ops } = MP.opportunities(st, TODAY), types = new Set(ops.map(o => o.type));
    for (const t of ['fee', 'interest', 'cardfee', 'cancel', 'price_up', 'insurance', 'telecom', 'fx']) assert.ok(types.has(t), 'found ' + t);
    const heb = /[\u0590-\u05FF]/;
    for (const o of ops) for (const k of ['title', 'step', 'basis']) assert.ok(!heb.test(o[k]), `${k}: ${o[k]}`);
    const h = MP.home(st, TODAY);
    for (const e of h.f90.events) assert.ok(!heb.test(e.label), e.label);
    st.accounts.find(a => a.id === ids.B).balance = null;
    for (const r of MP.home(st, TODAY).f30.reasons) assert.ok(!heb.test(r), r);
  } finally { MP.lang = 'he'; }
});

test('every translatable text has an English version', () => {
  const fs = require('fs'), path = require('path'), EN = require('../web/js/i18n.js');
  const missing = [];
  for (const f of ['core.js', 'app.js']) {
    const src = fs.readFileSync(path.join(__dirname, '../web/js', f), 'utf8');
    for (const m of src.matchAll(/\bT\('((?:[^'\\]|\\.)*)'/g)) { const k = m[1].replace(/\\'/g, "'"); if (EN[k] === undefined) missing.push(f + ': ' + k); }
  }
  for (const c of [...MP.CAT_OUT, ...MP.CAT_IN, MP.CAT_NODETAIL, ...Object.values(MP.ACC_TYPES), ...Object.values(MP.FIELDS), ...Object.values(MP.BANK_FIELDS)]) if (EN[c] === undefined) missing.push('label: ' + c);
  assert.deepEqual(missing, []);
});

test('live exchange rates: each source gives shekels for 1 dollar and 1 euro', () => {
  const boi = MP.fxParse('boi', { exchangeRates: [
    { key: 'USD', currentExchangeRate: 3.291, currentChange: 0.6422, unit: 1, lastUpdate: '2026-12-04T10:22:05Z' },
    { key: 'JPY', currentExchangeRate: 2.2, currentChange: 0, unit: 100, lastUpdate: '2026-12-04T10:22:05Z' },
    { key: 'EUR', currentExchangeRate: 3.5587, currentChange: -0.51, unit: 1, lastUpdate: '2026-12-04T10:22:05Z' }] });
  assert.equal(boi.USD, 3.291); assert.equal(boi.EUR, 3.5587); assert.equal(boi.chg.USD, 0.6422); assert.equal(boi.chg.EUR, -0.51);
  assert.equal(boi.src, 'boi'); assert.equal(boi.date, '2026-12-04T10:22:05Z');
  const ecb = MP.fxParse('ecb', { amount: 1, base: 'EUR', date: '2026-12-04', rates: { ILS: 3.56, USD: 1.08 } });
  assert.equal(ecb.EUR, 3.56); assert.ok(Math.abs(ecb.USD - 3.56 / 1.08) < 1e-5); assert.equal(ecb.date, '2026-12-04');
  const er = MP.fxParse('erapi', { result: 'success', time_last_update_unix: 1764806400, rates: { ILS: 1, USD: 0.304, EUR: 0.281 } });
  assert.ok(Math.abs(er.USD - 1 / 0.304) < 1e-4); assert.ok(Math.abs(er.EUR - 1 / 0.281) < 1e-4);
  // unusable answers give null, so the next source is tried
  assert.equal(MP.fxParse('boi', { exchangeRates: [{ key: 'USD', currentExchangeRate: 3.3, unit: 1 }] }), null);
  assert.equal(MP.fxParse('ecb', {}), null);
  assert.equal(MP.fxParse('erapi', { result: 'error' }), null);
  assert.equal(MP.fxParse('other', {}), null);
});
