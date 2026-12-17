/* Savings goals: monthly plan, fit with the budget, projected dates, and safe loading. Run: npm test */
const test = require('node:test');
const assert = require('node:assert/strict');
const MP = require('../web/js/core.js');

const TODAY = '2026-12-11';
/* a household that keeps 3,000 a month: 10,000 salary, 7,000 spending, in each of Sep, Oct, Nov */
function household() {
  const st = MP.newState(), a = MP.addAccount(st, { name: 'Bank', type: 'bank', cur: 'ILS' });
  for (const m of ['2026-09', '2026-10', '2026-11']) {
    st.txns.push({ id: 's' + m, acc: a.id, fp: 'fs' + m, added: '2026-12-01T00:00:00Z', date: m + '-10', desc: 'Salary', amount: 10000, cur: 'ILS', cat: 'משכורת', catUser: true });
    st.txns.push({ id: 'e' + m, acc: a.id, fp: 'fe' + m, added: '2026-12-01T00:00:00Z', date: m + '-15', desc: 'Groceries', amount: -7000, cur: 'ILS', cat: 'מזון וסופר', catUser: true });
  }
  MP.reconcile(st); return st;
}

test('months left counts whole saving months to the date', () => {
  assert.equal(MP.monthsLeft(TODAY, '2027-06-01'), 5);
  assert.equal(MP.monthsLeft(TODAY, '2027-06-11'), 6);
  assert.equal(MP.monthsLeft(TODAY, '2026-12-25'), 1);
});

test('capacity is the average monthly leftover of the last 3 full months', () => {
  const c = MP.saveCapacity(household(), TODAY);
  assert.equal(c.value, 3000); assert.equal(c.months.length, 3);
  assert.equal(MP.saveCapacity(MP.newState(), TODAY).value, null);
});

test('goal plan: monthly amount, fit with the budget, and when each goal comes true', () => {
  const st = household();
  const trip = MP.addGoal(st, { name: 'Trip', target: 12000, saved: 2000, date: '2027-06-11' }); // 10,000 over 6 months
  const car = MP.addGoal(st, { name: 'Car', target: 40000, saved: 0, date: '2027-12-11' });     // 40,000 over 12 months
  const fund = MP.addGoal(st, { name: 'Fund', target: 5000, saved: 5000 });
  const p = MP.goalPlan(st, TODAY), G = id => p.goals.find(x => x.g.id === id);
  assert.equal(G(trip.id).monthly, 1666.67); assert.equal(G(trip.id).status, 'ok'); assert.equal(G(trip.id).etaDate, '2027-06-11'); assert.equal(G(trip.id).etaMonths, 6);
  assert.equal(G(trip.id).fastMonths, 4); // 10,000 / 3,000 a month
  const c = G(car.id);
  assert.equal(c.monthly, 3333.33); assert.equal(c.status, 'over');
  assert.equal(c.affordable, 1333.33);    // 3,000 minus the trip's 1,666.67
  assert.equal(c.newDate, '2029-06-11');  // 40,000 / 1,333.33 = 30 months
  assert.equal(c.etaMonths, 30);
  assert.equal(G(fund.id).status, 'done'); assert.equal(G(fund.id).pct, 100);
  assert.equal(p.gap, 2000);
});

test('goals without a date share what is left after the dated goals', () => {
  const st = household();
  MP.addGoal(st, { name: 'Trip', target: 7000, saved: 1000, date: '2027-06-11' }); // 1,000 a month
  const a = MP.addGoal(st, { name: 'A', target: 10000 }), b = MP.addGoal(st, { name: 'B', target: 4000 });
  const p = MP.goalPlan(st, TODAY), A = p.goals.find(x => x.g.id === a.id), B = p.goals.find(x => x.g.id === b.id);
  assert.equal(p.left, 2000);
  assert.equal(A.monthly, 1000); assert.equal(A.eta, '2027-10-11'); assert.equal(A.status, 'nodate');
  assert.equal(B.monthly, 1000); assert.equal(B.etaMonths, 4);
});

test('without transaction history the plan still gives the monthly amount', () => {
  const st = MP.newState(); const g = MP.addGoal(st, { name: 'X', target: 1200, date: '2027-12-11' });
  const x = MP.goalPlan(st, TODAY).goals[0];
  assert.equal(x.status, 'nodata'); assert.equal(x.monthly, 100); assert.equal(x.etaDate, g.date); assert.equal(x.fastMonths, null);
});

test('goals survive a backup round trip, and crafted goals are cleaned', () => {
  const st = household(); MP.addGoal(st, { name: 'Trip', target: 12000, saved: 2000, date: '2027-06-11' });
  const back = MP.sanitize(JSON.parse(JSON.stringify(st)));
  assert.equal(back.goals.length, 1); assert.equal(back.goals[0].target, 12000); assert.equal(back.goals[0].date, '2027-06-11');
  const bad = MP.sanitize({ goals: [
    { id: '<img src=x onerror=alert(1)>', name: 'x', target: 5 }, { id: '__proto__', name: 'x', target: 5 },
    { id: 'g1', name: 'ok', target: '<b>', saved: 1 }, { id: 'g2', name: 'n'.repeat(500), target: 10, saved: -4, date: '2027-01-01<script>' }
  ] });
  assert.equal(bad.goals.length, 1);
  assert.deepEqual({ ...bad.goals[0], created: 0 }, { id: 'g2', name: 'n'.repeat(80), target: 10, saved: 0, date: null, created: 0 });
});
