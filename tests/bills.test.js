/* v2.14: subscriptions and fixed charges, charges calendar, monthly summary. Run: npm test */
const test = require('node:test');
const assert = require('node:assert/strict');
const MP = require('../web/js/core.js');
const { makeHousehold } = require('../web/js/sample.js');

const TODAY = '2026-12-19';
function household() {
  const hh = makeHousehold(TODAY), st = MP.newState(), ids = {};
  for (const a of hh.accounts) ids[a.key] = MP.addAccount(st, { ...a, payFrom: null }).id;
  for (const a of hh.accounts) if (a.payFrom) st.accounts.find(x => x.id === ids[a.key]).payFrom = ids[a.payFrom];
  for (const a of hh.accounts) if (a.balance) st.accounts.find(x => x.id === ids[a.key]).balAsOf = TODAY;
  for (const f of hh.files) { const an = MP.analyze(f.csv); MP.importRows(st, ids[f.acc], an, an.map, f.name, f.csv, '2026-12-19T09:00:00Z'); }
  return st;
}
const bank = rows => 'תאריך,תיאור,חובה,זכות,יתרה\n' + rows.map(r => `${r[0]},${r[1]},${r[2] || ''},${r[3] || ''},`).join('\n') + '\n';
function small(rows) {
  const st = MP.newState(), a = MP.addAccount(st, { name: 'עו"ש', type: 'bank' }), csv = bank(rows), an = MP.analyze(csv);
  MP.importRows(st, a.id, an, an.map, 'b.csv', csv, '2026-12-19T09:00:00Z'); return { st, a };
}

test('fixed charges: standing orders and subscriptions, not groceries, fuel, cash or card bills', () => {
  const st = household(), s = MP.subscriptions(st, TODAY), names = s.active.map(i => i.desc).join(' | ');
  assert.match(names, /משכנתא/); assert.match(names, /NETFLIX/); assert.match(names, /ארנונה/);
  assert.doesNotMatch(names, /רמי לוי|פז דלק|סונול|WOLT|כספומט|ישראכרט/);
  assert.ok(s.active.find(i => /NETFLIX/.test(i.desc)).sub);
  assert.ok(!s.active.find(i => /משכנתא/.test(i.desc)).sub);
  for (const i of s.active) { assert.ok(i.next > TODAY, i.desc); assert.equal(i.yearly, MP.round2(i.monthly * 12)); }
  assert.equal(s.monthly, MP.round2(s.active.reduce((x, i) => x + i.monthly, 0)));
});

test('a price rise is flagged once, and "fine" hides it', () => {
  const { st } = small([['05/09/2026', 'הוראת קבע ביטוח רכב', 200], ['05/10/2026', 'הוראת קבע ביטוח רכב', 200], ['05/11/2026', 'הוראת קבע ביטוח רכב', 200], ['05/12/2026', 'הוראת קבע ביטוח רכב', 230]]);
  let s = MP.subscriptions(st, TODAY); assert.equal(s.rises.length, 1);
  assert.deepEqual(s.rises[0].rise, { from: 200, to: 230, pct: 15 });
  MP.markSub(st, s.rises[0].key, 'keep'); s = MP.subscriptions(st, TODAY); assert.equal(s.rises.length, 0);
});

test('marking to cancel adds up the yearly saving and survives a backup', () => {
  const { st } = small([['03/10/2026', 'NETFLIX.COM', 54.9], ['03/11/2026', 'NETFLIX.COM', 54.9], ['03/12/2026', 'NETFLIX.COM', 54.9], ['08/10/2026', 'SPOTIFY', 23.9], ['08/11/2026', 'SPOTIFY', 23.9], ['08/12/2026', 'SPOTIFY', 23.9]]);
  const s0 = MP.subscriptions(st, TODAY), n = s0.active.find(i => /NETFLIX/.test(i.desc));
  MP.markSub(st, n.key, 'cancel');
  const s1 = MP.subscriptions(st, TODAY); assert.equal(s1.cancelMonthly, 54.9); assert.equal(s1.cancelYearly, 658.8);
  const back = MP.sanitize(JSON.parse(JSON.stringify(st))); MP.reconcile(back);
  assert.equal(MP.subscriptions(back, TODAY).cancelYearly, 658.8);
  assert.equal(MP.sanitize({ settings: { subs: { x: 'evil', __proto__: 'cancel' } } }).settings.subs.x, undefined);
});

test('a charge not seen for over two months moves to "no longer charged"', () => {
  const { st } = small([['04/07/2026', 'הוראת קבע חדר כושר', 180], ['04/08/2026', 'הוראת קבע חדר כושר', 180], ['04/09/2026', 'הוראת קבע חדר כושר', 180]]);
  const s = MP.subscriptions(st, TODAY); assert.equal(s.active.length, 0); assert.equal(s.stopped.length, 1); assert.equal(s.monthly, 0);
});

test('calendar: 30 days, each charge on its day, and the first day below zero', () => {
  const { st, a } = small([['10/10/2026', 'הוראת קבע שכר דירה', 4000], ['10/11/2026', 'הוראת קבע שכר דירה', 4000], ['10/12/2026', 'הוראת קבע שכר דירה', 4000]]);
  a.balance = 3000; a.balAsOf = TODAY;
  const c = MP.calendar(st, TODAY, 30);
  assert.equal(c.cells.length, 30); assert.equal(c.cells[0].date, '2026-12-20');
  const rent = c.cells.find(x => x.date === '2027-01-10'); assert.equal(rent.out, 4000); assert.equal(rent.events.length, 1);
  assert.equal(c.firstNeg.date, '2027-01-10'); assert.equal(c.totalOut, 4000);
  st.settings.buffer = 5000; assert.equal(MP.calendar(st, TODAY, 30).firstLow.date, '2026-12-20');
});

test('monthly summary: totals, top categories, changes from last month, budgets', () => {
  const st = household(); st.settings.budgets = { 'מזון וסופר': 100, 'בריאות': 99999 };
  const m = MP.monthSummary(st, '2026-11'), v = MP.budgetView(st, '2026-11');
  assert.ok(m.has); assert.equal(m.inc, v.inc); assert.equal(m.exp, v.exp); assert.equal(m.rate, Math.round(v.net / v.inc * 100));
  assert.ok(m.top.length > 0 && m.top.length <= 5); for (let i = 1; i < m.top.length; i++) assert.ok(m.top[i - 1].amount >= m.top[i].amount);
  assert.equal(m.biggest.length, 3); for (let i = 1; i < 3; i++) assert.ok(!m.biggest[i - 1].fixed || m.biggest[i].fixed, 'one-off spends come before fixed charges');
  assert.ok(!m.biggest[0].fixed);
  assert.equal(m.over.length, 1); assert.equal(m.over[0].cat, 'מזון וסופר'); assert.equal(m.within, 1);
  for (const x of [...m.ups, ...m.downs]) assert.ok(Math.abs(x.diff) >= 50);
  assert.equal(MP.monthSummary(MP.newState(), '2026-11').has, false);
});
