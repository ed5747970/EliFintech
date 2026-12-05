/* A fictional household for the demo and the acceptance tests. Every name and number is made up.
   makeHousehold(today) builds bank and card CSV files ending on `today`, plus the expected totals. */
(function (root) {
'use strict';
const pad = n => String(n).padStart(2, '0');
const dim = (y, m) => new Date(Date.UTC(y, m, 0)).getUTCDate();
function addMonths(ym, k) { let y = +ym.slice(0, 4), m = +ym.slice(5, 7) + k; while (m > 12) { m -= 12; y++; } while (m < 1) { m += 12; y--; } return `${y}-${pad(m)}`; }
const day = (ym, d) => `${ym}-${pad(Math.min(d, dim(+ym.slice(0, 4), +ym.slice(5, 7))))}`;
const dmy = s => `${s.slice(8, 10)}/${s.slice(5, 7)}/${s.slice(0, 4)}`;
const r2 = x => Math.round(x * 100) / 100;
const q = s => /[",]/.test(s) ? '"' + String(s).replace(/"/g, '""') + '"' : String(s);
const money = x => x.toFixed(2);

const EN_NAMES = {
  'שופרסל דיל': 'Shufersal Deal', 'רמי לוי': 'Rami Levy', 'יוחננוף': 'Yochananof', 'סלקום תקשורת': 'Cellcom', 'פז דלק': 'Paz fuel', 'סונול': 'Sonol',
  'קפה גרג': 'Greg Cafe', 'סופר-פארם': 'Super-Pharm', 'דמי כרטיס': 'Card fee', 'זארה': 'Zara', 'זיכוי זארה': 'Refund Zara', 'יס פלאנט': 'Yes Planet cinema',
  'רהיטי הבית בע"מ': 'Home Furniture Ltd', 'העברה מיוסי לוי שכ"ד': 'Rent from Yossi Levi', 'הוראת קבע עיריית חולון ארנונה': 'Holon municipality property tax standing order',
  'הראל ביטוח בריאות הו"ק': 'Harel health insurance standing order', 'משכורת חברת אלפא בע"מ': 'Salary Alpha Ltd', 'הו"ק גן ילדים צהרון': 'Kindergarten after-school standing order',
  'ישראכרט חיוב כרטיס': 'Isracard card payment', 'העברה לחשבון 12-345-678': 'Transfer to account 12-345-678', 'הו"ק משכנתא - בנק למשכנתאות': 'Mortgage standing order - Mortgage Bank',
  'משיכת מזומן כספומט': 'ATM cash withdrawal', 'חברת החשמל': 'Israel Electric Corp', 'ריבית חובה': 'Overdraft interest', 'הפקדה לפיקדון': 'Deposit to savings',
  'דמי ניהול חשבון': 'Account management fee', 'עמלת פעולה בערוץ ישיר': 'Direct channel transaction fee', 'משכורת משרד החינוך': 'Salary Ministry of Education',
  'פלאפון הוראת קבע': 'Pelephone standing order', 'העברה מחשבון 98-765-432': 'Transfer from account 98-765-432', 'דמי ניהול': 'Account fee',
  'הו"ק הלוואת רכב': 'Car loan standing order', 'חוג כדורגל': 'Football club class',
  'עו"ש משפחתי': 'Family current account', 'חשבון משותף שני': 'Second joint account', 'ויזה 1234': 'Visa 1234', 'פיקדון חיסכון': 'Savings deposit', 'דירה בחולון': 'Apartment in Holon', 'משכנתא': 'Mortgage'
};
function makeHousehold(today, lang) {
  const en = lang === 'en', N = s => en ? (EN_NAMES[s] || s) : s;
  const M0 = today.slice(0, 7), M = k => addMonths(M0, k);
  const truth = { exp: {}, inc: {}, plan: null, cardBills: {} };
  const addT = (o, ym, x) => { o[ym] = r2((o[ym] || 0) + x); };
  /* credit card: purchases from 4 months ago, charged on the 10th of the following month */
  const card = [];
  const buy = (d, desc, amt, extra = {}) => { if (d <= today) card.push({ d, desc, amt, charge: day(addMonths(d.slice(0, 7), 1), 10), ...extra }); };
  let seed = 7; const rnd = (lo, hi) => { seed = seed * 16807 % 2147483647; return r2(lo + (hi - lo) * seed / 2147483647); };
  for (let k = -4; k <= 0; k++) {
    const m = M(k);
    [[2, 'שופרסל דיל'], [9, 'רמי לוי'], [16, 'שופרסל דיל'], [23, 'יוחננוף']].forEach(([d, n]) => buy(day(m, d), n, rnd(280, 540)));
    buy(day(m, 5), 'NETFLIX.COM', 54.9);
    buy(day(m, 6), 'SPOTIFY', k <= -2 ? 19.9 : 23.9);
    buy(day(m, 8), 'סלקום תקשורת', 69);
    buy(day(m, 4), 'פז דלק', rnd(220, 300)); buy(day(m, 19), 'סונול', rnd(200, 290));
    buy(day(m, 13), 'WOLT', rnd(70, 140)); if (k % 2) buy(day(m, 26), 'WOLT', rnd(60, 120));
    buy(day(m, 20), 'קפה גרג', rnd(40, 95));
    buy(day(m, 17), 'סופר-פארם', rnd(60, 180));
    buy(day(m, 27), 'דמי כרטיס', 14.9);
    if (k === -3 || k === -1) buy(day(m, 24), 'AMAZON.COM', k === -3 ? 168.3 : 120.15, { orig: k === -3 ? 45 : 32.5, ocur: 'USD' });
    if (k === -2) { buy(day(m, 11), 'זארה', 149); buy(day(m, 19), 'זיכוי זארה', -149); }
    if (k === -1) buy(day(m, 12), 'יס פלאנט', 118);
  }
  /* 1,200 in 12 payments, bought 3 months ago; the card file shows each payment charged so far plus the next bill */
  const pd = day(M(-3), 18), nextBill = today.slice(8) < '10' ? day(M0, 10) : day(M(1), 10);
  truth.plan = { date: pd, total: 1200, n: 12, monthly: 100 };
  for (let k = 1; k <= 12; k++) { const ch = day(addMonths(pd.slice(0, 7), k), 10); if (ch <= nextBill) card.push({ d: pd, desc: 'רהיטי הבית בע"מ', amt: 100, charge: ch, inst: k, orig: 1200, ocur: 'ILS' }); }
  card.sort((a, b) => b.charge.localeCompare(a.charge) || b.d.localeCompare(a.d));
  for (const r of card) addT(truth.cardBills, r.charge, r.amt);
  const cardCsv = [en ? 'Card transactions - Visa 1234 (sample)' : 'פירוט עסקאות - כרטיס ויזה 1234 (לדוגמה)', '',
    en ? 'Transaction date,Merchant,Original amount,Original currency,Charge amount,Charge currency,Charge date,Additional info' : 'תאריך עסקה,שם בית העסק,סכום עסקה,מטבע עסקה,סכום חיוב,מטבע חיוב,תאריך חיוב,פירוט נוסף',
    ...card.map(r => [dmy(r.d), q(N(r.desc)), money(r.inst ? r.orig : (r.orig || Math.abs(r.amt)) * (r.amt < 0 && !r.orig ? -1 : 1)), r.ocur === 'USD' ? '$' : '₪', money(r.amt), '₪', dmy(r.charge), r.inst ? (en ? `Payment ${r.inst} of 12` : `תשלום ${r.inst} מתוך 12`) : (r.amt < 0 ? (en ? 'Refund' : 'זיכוי') : '')].join(',')),
    `${en ? 'Total' : 'סה"כ'},,,,${money(card.reduce((s, r) => s + r.amt, 0))},,,`].join('\r\n');
  /* bank A: main current account, newest first, separate debit/credit columns and a running balance */
  const A = [], B = [];
  for (let k = -3; k <= 0; k++) {
    const m = M(k);
    A.push([day(m, 1), 'העברה מיוסי לוי שכ"ד', 4200]);
    A.push([day(m, 3), 'הוראת קבע עיריית חולון ארנונה', -612]);
    A.push([day(m, 5), 'הראל ביטוח בריאות הו"ק', -289]);
    A.push([day(m, 10), 'משכורת חברת אלפא בע"מ', 13800]);
    A.push([day(m, 2), 'הו"ק גן ילדים צהרון', -2900]);
    const bill = truth.cardBills[day(m, 10)]; if (bill) A.push([day(m, 10), 'ישראכרט חיוב כרטיס', -r2(bill)]);
    A.push([day(m, 12), 'העברה לחשבון 12-345-678', -2000]);
    A.push([day(m, 15), 'הו"ק משכנתא - בנק למשכנתאות', -5300]);
    if (k === -2 || k === -1) A.push([day(m, 18), 'משיכת מזומן כספומט', -400]);
    if (k === -2) { A.push([day(m, 20), 'חברת החשמל', -380]); A.push([day(m, 25), 'ריבית חובה', -23.4]); }
    if (k === -3 || k === -1) A.push([day(m, 20), 'חברת החשמל', k === -3 ? -412 : -356]);
    if (k === -1) A.push([day(m, 22), 'הפקדה לפיקדון', -1000]);
    A.push([day(m, 28), 'דמי ניהול חשבון', -15]);
    A.push([day(m, 28), 'עמלת פעולה בערוץ ישיר', -6.9]);
    B.push([day(m, 1), 'משכורת משרד החינוך', 8900]);
    B.push([day(m, 7), 'פלאפון הוראת קבע', -89]);
    B.push([day(m, 12), 'העברה מחשבון 98-765-432', 2000]);
    B.push([day(m, 26), 'דמי ניהול', -10]);
    B.push([day(m, 3), 'הו"ק הלוואת רכב', -1450]);
    B.push([day(m, 8), 'חוג כדורגל', -220]);
  }
  const keep = L => L.filter(r => r[0] <= today).sort((a, b) => a[0].localeCompare(b[0]));
  const As = keep(A), Bs = keep(B);
  let bal = 3000; const Ab = As.map(r => { bal = r2(bal + r[2]); return [...r, bal]; });
  let balB = 4000; const Bb = Bs.map(r => { balB = r2(balB + r[2]); return [...r, balB]; });
  const bankA = [en ? 'Current account transactions (sample)' : 'תנועות בחשבון עו"ש (לדוגמה)', en ? 'Date,Description,Reference,Debit,Credit,Balance' : 'תאריך,תיאור,אסמכתא,חובה,זכות,יתרה',
    ...Ab.slice().reverse().map((r, i) => [dmy(r[0]), q(N(r[1])), 10000 + i, r[2] < 0 ? money(-r[2]) : '', r[2] > 0 ? money(r[2]) : '', money(r[3])].join(','))].join('\r\n');
  const bankB = [en ? 'Date,Description,Amount,Balance' : 'תאריך,פרטים,סכום,יתרה', ...Bb.map(r => [dmy(r[0]), q(N(r[1])), money(r[2]), money(r[3])].join(','))].join('\r\n');
  /* expected budget totals per month (by transaction date; card bills, transfers and savings are not spending) */
  for (const r of card) if (!r.inst) addT(truth.exp, r.d.slice(0, 7), r.amt);
  addT(truth.exp, pd.slice(0, 7), 1200);
  for (const [d, desc, x] of As) {
    if (/ישראכרט|העברה לחשבון|פיקדון/.test(desc)) continue;
    if (x > 0) addT(truth.inc, d.slice(0, 7), x); else addT(truth.exp, d.slice(0, 7), -x);
  }
  for (const [d, desc, x] of Bs) {
    if (/העברה מחשבון/.test(desc)) continue;
    if (x > 0) addT(truth.inc, d.slice(0, 7), x); else addT(truth.exp, d.slice(0, 7), -x);
  }
  truth.balA = bal; truth.balB = balB; truth.rowsA = As.length; truth.rowsB = Bs.length; truth.rowsCard = card.length;
  truth.sumA = r2(As.reduce((s, r) => s + r[2], 0)); truth.sumB = r2(Bs.reduce((s, r) => s + r[2], 0)); truth.sumCard = r2(card.reduce((s, r) => s + r.amt, 0));
  return {
    accounts: [
      { key: 'A', name: N('עו"ש משפחתי'), type: 'bank' },
      { key: 'B', name: N('חשבון משותף שני'), type: 'bank' },
      { key: 'C', name: N('ויזה 1234'), type: 'card', last4: '1234', payFrom: 'A' },
      { key: 'S', name: N('פיקדון חיסכון'), type: 'savings', balance: 25000 },
      { key: 'H', name: N('דירה בחולון'), type: 'property', balance: 2100000 },
      { key: 'L', name: N('משכנתא'), type: 'mortgage', balance: 780000 }
    ],
    files: [
      { acc: 'A', name: 'bank-main.csv', csv: bankA },
      { acc: 'B', name: 'bank-second.csv', csv: bankB },
      { acc: 'C', name: 'card-1234.csv', csv: cardCsv }
    ],
    truth
  };
}
const api = { makeHousehold };
if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.MPSample = api;
})(typeof window !== 'undefined' ? window : this);
