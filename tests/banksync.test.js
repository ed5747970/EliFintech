/* Automatic bank sync (Windows program): converting the library's results, dedupe, accounts, errors. Run: npm test */
const test = require('node:test');
const assert = require('node:assert/strict');
const MP = require('../web/js/core.js');
const { runSync, findBrowser } = require('../bank/runner.js');

const NOW = '2026-12-05T09:00:00Z', TODAY = '2026-12-05';
const tx = (date, amount, description, more = {}) => ({ type: 'normal', date, processedDate: date, originalAmount: amount, originalCurrency: 'ILS', chargedAmount: amount, description, status: 'completed', ...more });
const bankResult = () => ({ success: true, accounts: [{ accountNumber: '12-345-678901', balance: 8200.5, txns: [
  tx('2026-11-01T22:00:00.000Z', 15000, 'משכורת חברה בע"מ'),
  tx('2026-11-04T22:00:00.000Z', -4500, 'שכר דירה'),
  tx('2026-11-09T22:00:00.000Z', -1230, 'ישראכרט'),
  tx('2026-12-04T22:00:00.000Z', -50, 'כספומט', { status: 'pending' })
] }] });
const cardResult = () => ({ success: true, accounts: [{ accountNumber: '4580', txns: [
  tx('2026-10-12T10:00:00.000Z', -430, 'שופרסל דיל', { processedDate: '2026-11-09T22:00:00.000Z' }),
  tx('2026-10-20T10:00:00.000Z', -100, 'מחסני חשמל', { processedDate: '2026-11-09T22:00:00.000Z', originalAmount: -1200, installments: { number: 1, total: 12 } }),
  tx('2026-10-25T10:00:00.000Z', -700, 'AMAZON', { processedDate: '2026-11-09T22:00:00.000Z', originalAmount: -187.2, originalCurrency: 'USD' })
] }] });

test('the bank and card list matches the israeli-bank-scrapers library', () => {
  let L; try { L = require('israeli-bank-scrapers-core'); } catch (e) { return; }
  for (const [k, v] of Object.entries(L.SCRAPERS)) {
    assert.ok(MP.BANKS[k], 'missing ' + k);
    const want = v.loginFields.filter(f => !/otp/i.test(f)).sort();
    assert.deepEqual(MP.BANKS[k].fields.slice().sort(), want, k);
  }
});

test('bank times become the calendar day in Israel; pending rows wait; installments and foreign currency are kept', () => {
  assert.equal(MP.ilDate('2026-11-30T22:00:00.000Z'), '2026-12-01');
  assert.equal(MP.ilDate('2026-07-15T21:30:00.000Z'), '2026-07-16');
  assert.equal(MP.ilDate('2026-11-30'), '2026-11-30');
  const b = MP.syncRows(bankResult().accounts[0].txns, 'bank', 'ILS');
  assert.equal(b.rows.length, 3); assert.equal(b.pending, 1);
  assert.equal(b.rows[0].date, '2026-11-02'); assert.equal(b.rows[0].amount, 15000);
  const c = MP.syncRows(cardResult().accounts[0].txns, 'card', 'ILS');
  assert.equal(c.rows[0].chargeDate, '2026-11-10');
  assert.deepEqual(c.rows[1].inst, { k: 1, n: 12 }); assert.equal(c.rows[1].origAmount, 1200);
  assert.equal(c.rows[2].origCur, 'USD'); assert.equal(c.rows[2].cur, 'ILS');
  const bad = MP.syncRows([tx('nonsense', -5, 'x'), tx('2026-11-01', 'abc', 'y')], 'bank', 'ILS');
  assert.equal(bad.errors.length, 2);
});

test('a sync creates accounts, sets the balance, and the card bill is matched to the card detail', () => {
  const st = MP.newState();
  const bank = { id: 'c1', company: 'leumi', name: 'לאומי', accMap: {} }, card = { id: 'c2', company: 'isracard', name: 'ישראכרט', accMap: {} };
  st.conns.push(bank, card);
  const s1 = MP.applySync(st, bank, bankResult(), NOW, TODAY);
  const s2 = MP.applySync(st, card, cardResult(), NOW, TODAY);
  assert.equal(s1.added, 3); assert.equal(s1.pending, 1); assert.equal(s2.added, 3);
  assert.equal(st.accounts.length, 2);
  const [ba, ca] = st.accounts;
  assert.equal(ba.type, 'bank'); assert.equal(ca.type, 'card'); assert.equal(ca.payFrom, ba.id);
  assert.equal(ba.balance, 8200.5); assert.equal(ba.balSrc, 'sync'); assert.equal(ba.balAsOf, TODAY);
  assert.equal(ba.sync, 'c1'); assert.equal(bank.lastOk, NOW);
  const pay = st.txns.find(t => t.desc === 'ישראכרט');
  assert.equal(pay.kind, 'card_payment'); assert.ok(!pay.review, 'the bill equals the card detail');
  const inst = st.txns.find(t => t.desc === 'מחסני חשמל');
  assert.equal(inst.kind, 'installment'); assert.equal(st._plans.find(p => p.id === inst.plan).total, 1200);
});

test('syncing again adds nothing; an overlapping sync adds only the new rows', () => {
  const st = MP.newState(), c = { id: 'c1', company: 'leumi', name: 'לאומי', accMap: {} }; st.conns.push(c);
  MP.applySync(st, c, bankResult(), NOW, TODAY);
  const again = MP.applySync(st, c, bankResult(), '2026-12-06T09:00:00Z', '2026-12-06');
  assert.equal(again.added, 0); assert.equal(again.dup, 3);
  const next = bankResult(); next.accounts[0].txns[3].status = 'completed'; next.accounts[0].txns.push(tx('2026-12-05T08:00:00.000Z', -80, 'סופר'));
  const r = MP.applySync(st, c, next, '2026-12-07T09:00:00Z', '2026-12-07');
  assert.equal(r.added, 2); assert.equal(r.dup, 3);
  assert.equal(st.accounts.length, 1); assert.equal(st.txns.length, 5);
});

test('a connection can be linked to an existing account; rows already imported from a file are not added twice', () => {
  const st = MP.newState(), acc = MP.addAccount(st, { name: 'עו"ש', type: 'bank' });
  const csv = 'תאריך,תיאור,חובה,זכות,יתרה\n02/11/2026,משכורת חברה בע"מ,,15000,20000\n05/11/2026,שכר דירה,4500,,15500\n';
  const an = MP.analyze(csv); MP.importRows(st, acc.id, an, an.map, 'bank.csv', csv, NOW);
  const c = { id: 'c1', company: 'leumi', name: 'לאומי', target: acc.id, accMap: {} }; st.conns.push(c);
  const r = MP.applySync(st, c, bankResult(), NOW, TODAY);
  assert.equal(st.accounts.length, 1, 'no new account');
  assert.equal(r.dup, 2); assert.equal(r.added, 1);
  assert.equal(st.accounts[0].balance, 8200.5, 'the synced balance is newer than the file');
  assert.equal(MP.syncStart(c, TODAY), '2026-11-21');
  assert.equal(MP.syncStart({ months: 6 }, TODAY), '2026-06-05');
});

/* the desktop runner, with a fake library */
const fakeLib = (impl, seen = {}) => ({
  SCRAPERS: { leumi: { loginFields: ['username', 'password'] }, oneZero: { loginFields: ['email', 'password', 'otpCodeRetriever', 'phoneNumber', 'otpLongTermToken'] } },
  createScraper: o => { seen.opts = o; return { onProgress: f => { seen.progress = f; }, scrape: async c => { seen.creds = c; if (seen.progress) seen.progress(o.companyId, { type: 'LOGGING_IN' }); return impl(c); } }; }
});

test('the desktop runner returns only what Money Plan uses, and clear error types', async () => {
  const seen = {}, steps = [];
  const raw = bankResult(); raw.accounts[0].txns[0].rawTransaction = { secret: 1 }; raw.accounts[0].txns[0].category = 'x';
  const ok = await runSync({ lib: fakeLib(async () => raw, seen), companyId: 'leumi', credentials: { username: 'u', password: 'p' }, startDate: '2026-09-01', executablePath: '/x/chrome', onProgress: t => steps.push(t) });
  assert.equal(ok.success, true); assert.equal(ok.accounts[0].txns.length, 4);
  assert.equal(ok.accounts[0].txns[0].rawTransaction, undefined); assert.equal(ok.accounts[0].balance, 8200.5);
  assert.equal(seen.opts.executablePath, '/x/chrome'); assert.equal(seen.opts.startDate.getFullYear(), 2026); assert.equal(seen.opts.showBrowser, false);
  assert.deepEqual(steps, ['LOGGING_IN']);
  const wrong = await runSync({ lib: fakeLib(async () => ({ success: false, errorType: 'INVALID_PASSWORD', errorMessage: 'bad' })), companyId: 'leumi', credentials: {}, executablePath: '/x' });
  assert.deepEqual(wrong, { success: false, errorType: 'INVALID_PASSWORD', errorMessage: 'bad' });
  const thrown = await runSync({ lib: fakeLib(async () => { throw new Error('Waiting for selector timed out'); }), companyId: 'leumi', credentials: {}, executablePath: '/x' });
  assert.equal(thrown.errorType, 'TIMEOUT');
  assert.equal((await runSync({ lib: fakeLib(async () => raw), companyId: 'leumi', credentials: {}, executablePath: null })).errorType, 'NO_BROWSER');
  assert.equal((await runSync({ lib: fakeLib(async () => raw), companyId: 'nope', credentials: {}, executablePath: '/x' })).errorType, 'UNKNOWN_COMPANY');
});

test('One Zero asks the page for the SMS code', async () => {
  const seen = {};
  const r = await runSync({ lib: fakeLib(async c => ({ success: (await c.otpCodeRetriever()) === '123456', accounts: [] }), seen), companyId: 'oneZero', credentials: { email: 'a@b.c', password: 'p', phoneNumber: '+972500000000' }, executablePath: '/x', askOtp: async () => '123456' });
  assert.equal(r.success, true);
});

test('Chrome is used if installed, otherwise Edge', () => {
  const env = { PROGRAMFILES: 'C:\\Program Files', 'PROGRAMFILES(X86)': 'C:\\Program Files (x86)', LOCALAPPDATA: 'C:\\Users\\me\\AppData\\Local' };
  const edge = 'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe', chrome = 'C:\\Users\\me\\AppData\\Local\\Google\\Chrome\\Application\\chrome.exe';
  assert.equal(findBrowser(env, 'win32', p => p === edge), edge);
  assert.equal(findBrowser(env, 'win32', p => p === edge || p === chrome), chrome);
  assert.equal(findBrowser(env, 'win32', () => false), null);
});
