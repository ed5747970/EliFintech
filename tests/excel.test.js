/* Excel import: reading .xlsx files, and budgets someone already built (categories + amounts). Run: npm test */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs'), path = require('path'), zlib = require('zlib');
const MP = require('../web/js/core.js');
const MPX = require('../web/js/xlsx.js');

const inflate = async u => new Uint8Array(zlib.inflateRawSync(u));
const book = name => MPX.read(new Uint8Array(fs.readFileSync(path.join(__dirname, 'fixtures', name))), inflate);
const brief = items => items.map(i => [i.line, i.label, i.amount, i.dir, i.cat]);

test('xlsx: sheets, shared strings, numbers and date cells are read', async () => {
  const s = await book('transactions.xlsx');
  assert.equal(s.length, 1); assert.equal(s[0].name, 'תנועות');
  assert.deepEqual(s[0].rows[0], ['תאריך', 'תיאור', 'סכום']);
  assert.deepEqual(s[0].rows[1], ['01/11/2026', 'שופרסל דיל', '-412.5']);
  const months = await book('budget-months.xlsx');
  assert.deepEqual(months.map(x => x.name), ['תקציב 2026', 'הערות']);
  assert.deepEqual(months[0].rows[1], [], 'empty Excel row keeps its place');
});

test('xlsx: transactions kept in Excel import like a bank CSV, with Excel row numbers', async () => {
  const [sh] = await book('transactions.xlsx');
  const csv = MPX.toCSV(sh.rows), an = MP.analyze(csv);
  assert.deepEqual(an.names, ['תאריך', 'תיאור', 'סכום']);
  const st = MP.newState(), acc = MP.addAccount(st, { name: 'עו"ש', type: 'bank' });
  const r = MP.importRows(st, acc.id, an, an.map, 'transactions.xlsx', csv, '2026-12-01T00:00:00Z');
  assert.equal(r.added.length, 6); assert.equal(r.errors.length, 0);
  const t = st.txns.find(x => x.desc === 'משכורת');
  assert.equal(t.amount, 14000); assert.equal(t.date, '2026-11-04'); assert.equal(t.line, 3);
  assert.deepEqual(MP.analyzeRows(MP.sheetRows(sh.rows)).map, an.map);
});

test('budget with month columns, sections and totals: monthly average per row', async () => {
  const [sh] = await book('budget-months.xlsx');
  const b = MP.analyzeBudget(MP.sheetRows(sh.rows));
  assert.equal(b.col, 'months'); assert.equal(b.months, 3);
  assert.deepEqual(brief(b.items), [
    [5, 'משכורת דני', 14166.67, 'in', 'משכורת'],
    [6, 'משכורת רונית', 9500, 'in', 'משכורת'],
    [9, 'שכר דירה', 5200, 'out', 'דיור'],
    [10, 'ארנונה', 650, 'out', 'דיור'],
    [11, 'חשמל', 400, 'out', 'חשבונות ותקשורת'],
    [12, 'סופר', 2583.33, 'out', 'מזון וסופר'],
    [13, 'מסעדות ומשלוחים', 516.67, 'out', 'אוכל בחוץ'],
    [14, 'דלק', 700, 'out', 'תחבורה ורכב'],
    [15, 'ביטוח רכב', 310, 'out', 'ביטוחים'],
    [16, 'גן לילדים', 2800, 'out', 'חינוך וילדים'],
    [17, 'חוגים', 350, 'out', 'חינוך וילדים'],
    [18, 'סלולר ואינטרנט', 230, 'out', 'חשבונות ותקשורת'],
    [19, 'נטפליקס', 55, 'out', 'מנויים'],
    [20, 'ביגוד', 450, 'out', 'קניות'],
    [21, 'חיסכון לילדים', 500, 'save', 'אחר']
  ]);
  const one = MP.analyzeBudget(MP.sheetRows(sh.rows), { col: 1 });
  assert.equal(one.items.find(i => i.label === 'סופר').amount, 2600, 'a single month column can be chosen');
});

test('budget with a type column and budget vs actual: uses the budget column', async () => {
  const [sh] = await book('budget-simple.xlsx');
  const b = MP.analyzeBudget(MP.sheetRows(sh.rows));
  assert.equal(b.col, 2);
  assert.deepEqual(brief(b.items).map(x => x.slice(1, 4)), [['Salary', 12000, 'in'], ['Rent', 4500, 'out'], ['Groceries', 2200, 'out'], ['Car fuel', 600, 'out'], ['Gym', 180, 'out'], ['Emergency savings', 1000, 'save']]);
  const y = MP.analyzeBudget(MP.sheetRows(sh.rows), { col: 2, scale: 12 });
  assert.equal(y.items.find(i => i.label === 'Rent').amount, 375);
});

test('budget from CSV: yearly column, minus = expense, totals skipped', () => {
  const csv = 'סעיף,סכום שנתי\nמשכורת,"180,000"\nשכירות,-60000\nקניות בסופר,-30000\nתרומות,-1200\nסה"כ,88800\n';
  const b = MP.analyzeBudget(MP.parseCSV(csv));
  assert.equal(b.scale, 12);
  assert.deepEqual(brief(b.items).map(x => x.slice(1)), [['משכורת', 15000, 'in', 'משכורת'], ['שכירות', 5000, 'out', 'דיור'], ['קניות בסופר', 2500, 'out', 'מזון וסופר'], ['תרומות', 100, 'out', 'תרומות']]);
  assert.ok(MP.analyzeBudget(MP.parseCSV('a\nb\n')).error);
});

test('saving a budget: category budgets, savings goal, planned income; survives backup restore', async () => {
  const [sh] = await book('budget-months.xlsx');
  const b = MP.analyzeBudget(MP.sheetRows(sh.rows));
  b.items.find(i => i.label === 'נטפליקס').on = false;
  const st = MP.newState(); st.settings.budgets = { 'תרומות': 100, 'דיור': 1 };
  const r = MP.applyBudget(st, b.items);
  assert.deepEqual(st.settings.budgets, { 'תרומות': 100, 'דיור': 5850, 'חשבונות ותקשורת': 630, 'מזון וסופר': 2583.33, 'אוכל בחוץ': 516.67, 'תחבורה ורכב': 700, 'ביטוחים': 310, 'חינוך וילדים': 3150, 'קניות': 450 });
  assert.equal(st.settings.goal, 500); assert.equal(st.settings.planInc, 23666.67);
  assert.equal(r.cats, 8); assert.equal(r.out, 14190);
  const back = MP.sanitize(JSON.parse(JSON.stringify(st)));
  assert.equal(back.settings.planInc, 23666.67); assert.deepEqual(back.settings.budgets, st.settings.budgets);
});

test('xlsx: not a zip, encrypted or oversized files are refused cleanly', async () => {
  await assert.rejects(MPX.read(new TextEncoder().encode('date,amount\n1/1/2026,5'), inflate), e => e.code === 'notzip');
  const b = new Uint8Array(fs.readFileSync(path.join(__dirname, 'fixtures', 'budget-simple.xlsx')));
  const enc = b.slice(); for (let i = 0; i < enc.length - 4; i++) if (enc[i] === 0x50 && enc[i + 1] === 0x4b && enc[i + 2] === 1 && enc[i + 3] === 2) enc[i + 8] |= 1;
  await assert.rejects(MPX.read(enc, inflate), e => e.code === 'encrypted');
  const big = b.slice(); for (let i = 0; i < big.length - 4; i++) if (big[i] === 0x50 && big[i + 1] === 0x4b && big[i + 2] === 1 && big[i + 3] === 2) { big[i + 24] = 0xff; big[i + 25] = 0xff; big[i + 26] = 0xff; big[i + 27] = 0x7f; }
  await assert.rejects(MPX.read(big, inflate), e => e.code === 'toobig');
});

test('xlsx: cell text with markup stays plain text', async () => {
  assert.equal(MPX.serialDate(46327), '01/11/2026');
  assert.equal(MPX.toCSV([['<img src=x onerror=alert(1)>', 'a"b']]), '"<img src=x onerror=alert(1)>","a""b"');
});
