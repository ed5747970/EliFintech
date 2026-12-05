/* Money Plan page: screens, storage and events. All money logic is in core.js (window.MP). */
(function () {
'use strict';
const MP = window.MP;
const $ = s => document.querySelector(s), $$ = s => [...document.querySelectorAll(s)];
const esc = v => String(v ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const pad = n => String(n).padStart(2, '0');
const localToday = () => { const d = new Date(); return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`; };
const LK = 'moneyplan:';
let TODAY = localToday();
let st;
const ui = { view: 'home', ym: TODAY.slice(0, 7), txMode: 'budget', q: '', accF: '', imp: null, rep: null, newAcc: null };

/* ---------- storage ---------- */
function load() {
  try {
    const raw = localStorage.getItem(LK + 'v2');
    if (raw) { st = Object.assign(MP.newState(), JSON.parse(raw)); MP.reconcile(st); return; }
  } catch (e) { console.error(e); }
  try {
    const s1 = localStorage.getItem(LK + 'settings');
    if (s1) {
      const data = {};
      for (let i = 0; i < localStorage.length; i++) { const k = localStorage.key(i); if (k && k.startsWith(LK) && !k.startsWith(LK + 'v2') && !k.startsWith(LK + 'raw:')) data[k.slice(LK.length)] = JSON.parse(localStorage.getItem(k)); }
      st = MP.migrateV1(data); save(); setTimeout(() => toast('הנתונים מהגרסה הקודמת הועברו לחשבון "רשומות מגרסה קודמת".'), 300); return;
    }
  } catch (e) { console.error(e); }
  st = MP.newState();
}
let saveT;
function save() {
  clearTimeout(saveT);
  saveT = setTimeout(() => {
    try { localStorage.setItem(LK + 'v2', JSON.stringify(st, (k, v) => k.startsWith('_') ? undefined : v)); }
    catch (e) { toast('השמירה נכשלה: אין מספיק מקום. שמור גיבוי ומחק ייבואים ישנים.'); }
  }, 150);
}
const saveRaw = (id, raw) => { try { localStorage.setItem(LK + 'raw:' + id, JSON.stringify(raw)); } catch (e) { /* the original rows are optional; the transactions keep their file line numbers */ } };
const dropRaw = id => { try { localStorage.removeItem(LK + 'raw:' + id); } catch (e) { } };
function wipeAll() {
  for (let i = localStorage.length - 1; i >= 0; i--) { const k = localStorage.key(i); if (k && k.startsWith(LK)) localStorage.removeItem(k); }
  st = MP.newState(); save();
}

/* ---------- formatting ---------- */
let NF0, NF2, NFcur;
function setFmt() {
  const c = st.settings.cur || 'ILS';
  NF0 = new Intl.NumberFormat('he-IL', { style: 'currency', currency: c, maximumFractionDigits: 0 });
  NF2 = new Intl.NumberFormat('he-IL', { style: 'currency', currency: c, minimumFractionDigits: 2, maximumFractionDigits: 2 });
  NFcur = {};
}
const f0 = n => n === null || n === undefined || isNaN(n) ? '—' : NF0.format(Math.round(n));
const f2 = n => NF2.format(n);
const fc = (n, c) => { try { return (NFcur[c] = NFcur[c] || new Intl.NumberFormat('he-IL', { style: 'currency', currency: c, minimumFractionDigits: 2, maximumFractionDigits: 2 })).format(n); } catch (e) { return n.toFixed(2) + ' ' + c; } };
const sgn = n => (n > 0 ? '+' : n < 0 ? '−' : '') + f2(Math.abs(n));
const dHe = s => s ? `${s.slice(8, 10)}/${s.slice(5, 7)}/${s.slice(0, 4)}` : '';
const dSh = s => s ? `${+s.slice(8, 10)}/${+s.slice(5, 7)}` : '';
const mName = ym => new Date(+ym.slice(0, 4), +ym.slice(5) - 1, 1).toLocaleDateString('he-IL', { month: 'long', year: 'numeric' });
const accName = id => (st.accounts.find(a => a.id === id) || {}).name || '—';
const CURS = { ILS: 'שקל (₪)', USD: 'דולר ($)', EUR: 'אירו (€)' };
const curOpts = sel => Object.entries(CURS).map(([c, l]) => `<option value="${c}"${c === sel ? ' selected' : ''}>${l}</option>`).join('');
const pill = s => s === 'full' ? '<span class="f ok">מלא</span>' : s === 'partial' ? '<span class="f warn">חלקי</span>' : '<span class="f gray">לא זמין</span>';
const COL = ['#5b4cc4', '#8a7de0', '#3f8fd6', '#6fb3e8', '#a17be0', '#c79be8', '#d9739e', '#e8a06f', '#d4b14a', '#8fa2b8', '#4fa38a', '#b8b4c8', '#c05a5a', '#7f8c3a', '#5a7fc0', '#999', '#b0a090', '#777'];
const colOf = c => { const i = MP.CAT_OUT.indexOf(c); return i < 0 ? '#999' : COL[i % COL.length]; };

/* ---------- toast and modal ---------- */
let tFn = null, tT;
function toast(msg, label, fn) {
  $('#tt').textContent = msg; tFn = fn || null; $('#tb').hidden = !fn; $('#tb').textContent = label || '';
  $('#toast').hidden = false; clearTimeout(tT); tT = setTimeout(() => { $('#toast').hidden = true; tFn = null; }, fn ? 9000 : 5000);
}
$('#tb').addEventListener('click', () => { const f = tFn; tFn = null; $('#toast').hidden = true; if (f) f(); });
const openModal = html => { $('#md').innerHTML = html; $('#ov').hidden = false; const f = $('#md').querySelector('button,input,select'); if (f) f.focus(); };
const closeModal = () => { $('#ov').hidden = true; $('#md').innerHTML = ''; };
$('#ov').addEventListener('click', e => { if (e.target.id === 'ov') closeModal(); });
document.addEventListener('keydown', e => { if (e.key === 'Escape' && !$('#ov').hidden) closeModal(); });

/* ---------- render ---------- */
function render() {
  TODAY = localToday(); setFmt();
  $$('#tabs [data-go]').forEach(b => { if (b.dataset.go === ui.view) b.setAttribute('aria-current', 'page'); else b.removeAttribute('aria-current'); });
  const rv = MP.reviews(st).length; $('#rvc').hidden = !rv; $('#rvc').textContent = rv;
  $('#demo').hidden = !st.demo;
  $('#stat').textContent = `סכומים ב${CURS[st.settings.cur] || st.settings.cur} · היום ${dHe(TODAY)}`;
  $('#foot').textContent = window.moneyplanDesktop ? 'הנתונים שמורים במחשב הזה בלבד.' : 'הנתונים שמורים בדפדפן הזה, במכשיר הזה בלבד. שמור גיבוי בהגדרות כדי להעביר אותם או לשמור עותק.';
  const V = { home: vHome, tx: vTx, add: vAdd, review: vReview, ops: vOps, budget: vBudget, accounts: vAccounts }[ui.view] || vHome;
  $('#view').innerHTML = V();
  if (ui.focus) { const el = document.getElementById(ui.focus); if (el) { el.focus(); if (el.setSelectionRange && el.type === 'search') el.setSelectionRange(el.value.length, el.value.length); } ui.focus = null; }
}
const go = v => { ui.view = v; render(); window.scrollTo(0, 0); };
const win = (title, body, side) => `<section class="win"><div class="wbar"><span>${title}</span>${side ? `<span>${side}</span>` : ''}</div><div class="wb">${body}</div></section>`;
const bk = rows => `<div class="bk">${rows.map(r => r ? `<span class="${r[2] || ''}">${r[0]}</span><span class="num ${r[2] || ''}">${r[1]}</span>` : '').join('')}</div>`;
const reasonsHtml = r => r && r.length ? `<ul class="reasons">${[...new Set(r)].map(x => `<li>${esc(x)}</li>`).join('')}</ul>` : '';
const EVT = { card_known: 'חיוב אשראי שנקלט', installment: 'תשלום צפוי', recurring: 'חוזר' };

/* ---------- home ---------- */
function vHome() {
  if (!st.accounts.length) return win('ברוכים הבאים', `
    <h2>בואו נראה כמה כסף באמת פנוי לכם</h2>
    <ol style="margin:0 0 14px;padding-inline-start:20px;line-height:1.9">
      <li>הוסיפו את החשבונות שלכם: חשבון עו"ש, כרטיסי אשראי, חסכונות והלוואות.</li>
      <li>ייבאו קובץ תנועות (CSV) מהבנק ופירוט מחברת האשראי, או הקלידו תנועות.</li>
      <li>עדכנו יתרות, ותקבלו תזרים, תחזית, סכום פנוי ושווי נקי.</li>
    </ol>
    <div class="row"><button class="pri" data-go="add">ייבוא קובץ ראשון</button><button data-go="accounts">הוספת חשבון</button><button data-act="demo">הצג משק בית לדוגמה</button></div>
    <p class="small" style="margin-top:12px">הכול נשמר רק במכשיר שלכם. שום נתון לא נשלח לשרת.</p>`);
  const h = MP.home(st, TODAY);
  const kpi = (title, val, status, sub, how, reasons) => `<div class="kpi${status === 'na' ? ' na' : ''}"><div class="lbl"><span>${title}</span>${pill(status)}</div><b class="v">${val}</b>${sub ? `<span class="sub">${sub}</span>` : ''}<details class="how"><summary>איך זה חושב?</summary>${how}${reasonsHtml(reasons)}</details></div>`;
  const fl = h.flow, evOut = -fl.events.filter(e => e.amount < 0).reduce((s, e) => s + e.amount, 0), vr = fl.variable ? fl.variable.total : 0;
  const flowHow = bk([
    ['נכנס לחשבונות עד היום', sgn(fl.actualIn), 'pos'], ['יצא מהחשבונות עד היום', sgn(-fl.actualOut), 'neg'],
    ['צפוי להיכנס עד סוף החודש', sgn(fl.expIn), 'pos'], ['צפוי לצאת: חיובים ידועים, חוזרים ותשלומים', sgn(-evOut), 'neg'],
    vr ? ['הוצאות שוטפות משוערות עד סוף החודש', sgn(-vr), 'neg'] : null, ['תזרים צפוי לחודש', sgn(fl.net), 't']
  ]) + '<p class="small" style="margin-top:6px">רק חשבונות עו"ש ומזומן. העברות בין החשבונות שלכם לא נספרות.</p>';
  const fHow = f => bk([
    ['יתרה היום בעו"ש ובמזומן', f2(f.start)],
    ...groupEvents(f.events).map(e => [esc(e.label), sgn(e.amount), e.amount < 0 ? 'neg' : 'pos']),
    f.variable ? [`הוצאות שוטפות משוערות (ממוצע ${f.variable.months.length} חודשים: ${f0(f.variable.avg)} לחודש)`, sgn(-f.variable.total), 'neg'] : null,
    [`יתרה צפויה ב-${dHe(f.end)}`, f2(f.endBalance), 't'],
    [`הנקודה הנמוכה בדרך (${dHe(f.minDate)})`, f2(f.min), 'q']
  ]);
  const av = h.avail, avHow = bk([[`היתרה הנמוכה הצפויה ב-30 הימים הקרובים (${dHe(av.minDate)})`, f2(av.min)], ['פחות כרית ביטחון (בהגדרות)', sgn(-av.buffer)], ['פנוי להקצאה', f0(av.value), 't']]) + '<p class="small" style="margin-top:6px">זה הסכום שאפשר להעביר לחיסכון, להשקעה או לסגירת חוב בלי לרדת מתחת לכרית בחודש הקרוב.</p>';
  const w = h.worth, wHow = bk([...w.items.map(i => [`${esc(i.acc.name)} <span class="q">(${MP.ACC_TYPES[i.acc.type]})</span>`, i.value === null ? 'חסרה יתרה' : sgn(i.value), i.value === null ? 'q' : i.value < 0 ? 'neg' : '']), ['שווי נקי', f0(w.total), 't']]);
  const k = `<div class="kpis">
    ${kpi(`תזרים ${mName(TODAY.slice(0, 7))}`, sgn(fl.net).replace(/\.\d\d/, ''), fl.status, `נכנס ${f0(fl.actualIn)} · יצא ${f0(fl.actualOut)} עד היום`, flowHow, fl.reasons)}
    ${kpi('יתרה חזויה בעוד 30 יום', h.f30.hasBalance ? f0(h.f30.endBalance) : '—', h.f30.status, h.f30.hasBalance ? `היום ${f0(h.f30.start)} · נמוכה ביותר ${f0(h.f30.min)}` : 'הזינו יתרה לחשבון העו"ש', fHow(h.f30), h.f30.reasons)}
    ${kpi('יתרה חזויה בעוד 90 יום', h.f90.hasBalance ? f0(h.f90.endBalance) : '—', h.f90.status, h.f90.hasBalance ? `נמוכה ביותר ${f0(h.f90.min)} ב-${dSh(h.f90.minDate)}` : '', fHow(h.f90), h.f90.reasons)}
    ${kpi('פנוי להקצאה', av.value === null ? '—' : f0(av.value), av.status, av.value === null ? 'צריך יתרת עו"ש' : av.buffer ? `אחרי כרית של ${f0(av.buffer)}` : 'לא הוגדרה כרית ביטחון', avHow, av.reasons)}
    ${kpi('שווי נקי', w.status === 'na' ? '—' : f0(w.total), w.status, 'נכסים פחות חובות', wHow, w.reasons)}
  </div>`;
  const att = [];
  if (h.reviews) att.push(`<div class="finding"><div class="dot" style="background:var(--warn)"></div><div class="body"><b>${h.reviews} תנועות ממתינות לבדיקה</b><div class="small">התאמות שהמערכת לא בטוחה בהן. עד שתאשרו, המדדים מסומנים כחלקיים.</div><div class="acts"><button class="sm" data-go="review">לבדיקה</button></div></div></div>`);
  const miss = MP.missingFx(st); if (miss.length) att.push(`<div class="finding"><div class="dot" style="background:var(--bad)"></div><div class="body"><b>חסר שער המרה ל-${esc(miss.join(', '))}</b><div class="small">עד שתזינו שער, הסכומים נספרים כאילו הם בשקלים.</div><div class="acts"><button class="sm" data-act="settings">הגדרות</button></div></div></div>`);
  const o = MP.opportunities(st, TODAY), top = o.ops.filter(x => x.status === 'open').slice(0, 3);
  if (top.length) att.push(`<div class="finding"><div class="dot" style="background:var(--good)"></div><div class="body"><b>אפשר לחסוך עד ${f0(o.totals.potential)} בחודש (${f0(o.totals.potential * 12)} בשנה)</b><div class="small">${top.map(x => esc(x.title)).join(' · ')}</div><div class="acts"><button class="sm" data-go="ops">לכל ההזדמנויות</button></div></div></div>`);
  const ev = ui.evAll ? h.f90.events : h.f90.events.filter(e => e.date <= h.f30.end), curve = Object.fromEntries(h.f90.curve);
  const evRows = ev.map(e => `<tr><td class="num">${dSh(e.date)}</td><td>${esc(e.label)} <span class="f gray">${EVT[e.type] || ''}</span></td><td class="num ${e.amount < 0 ? 'neg' : 'pos'}">${sgn(e.amount)}</td><td class="num">${h.f90.hasBalance ? f0(curve[e.date]) : '—'}</td></tr>`).join('') || '<tr><td colspan="4" class="empty">אין עדיין חיובים או הכנסות צפויים. ייבאו כמה חודשים של תנועות.</td></tr>';
  return `<div class="stack16">${k}${att.length ? `<div>${att.join('')}</div>` : ''}
    ${win('צפי תזרים ל-90 יום', `<p class="small" style="margin-bottom:8px">חיובים והכנסות צפויים לפי מה שכבר נקלט, הוראות קבע ותנועות חוזרות, ותשלומים שנותרו. היתרה כוללת גם הוצאות שוטפות משוערות${h.f90.variable ? ` של כ-${f0(h.f90.variable.avg)} בחודש` : ''}.</p><div class="scroll"><table><thead><tr><th>תאריך</th><th>מה</th><th class="num">סכום</th><th class="num">יתרה צפויה</th></tr></thead><tbody>${evRows}</tbody></table></div><div class="row" style="margin-top:8px"><button class="sm" data-act="evall">${ui.evAll ? 'הצג רק 30 יום' : `הצג את כל 90 הימים (${h.f90.events.length})`}</button></div>`, ui.evAll ? '90 יום' : '30 הימים הקרובים')}
  </div>`;
}
function groupEvents(events) {
  const g = {}; for (const e of events) { const k = e.type === 'recurring' ? e.label : e.type === 'installment' ? e.label.replace(/: תשלום.*/, '') + ': תשלומים' : e.label; (g[k] = g[k] || { label: k, amount: 0, n: 0 }); g[k].amount += e.amount; g[k].n++; }
  return Object.values(g).map(x => ({ ...x, label: x.n > 1 ? `${x.label} (${x.n} פעמים)` : x.label }));
}

/* ---------- transactions ---------- */
const KIND_TAG = {
  transfer: '<span class="f gray">העברה בין החשבונות שלך · לא נספר</span>',
  card_payment: '<span class="f gray">חיוב כרטיס · הפירוט נספר בנפרד</span>',
  installment: '',
  saving: '<span class="f ok">הועבר לחיסכון</span>',
  refund: '<span class="f ok">זיכוי</span>',
  card_nodetail: '<span class="f warn">חיוב אשראי ללא פירוט</span>'
};
function catSelect(id, cat, income) {
  const L = income ? MP.CAT_IN : [...MP.CAT_OUT, MP.CAT_NODETAIL], all = L.includes(cat) ? L : [cat, ...L];
  return `<select data-cat="${esc(id)}" aria-label="קטגוריה">${all.map(c => `<option${c === cat ? ' selected' : ''}>${esc(c)}</option>`).join('')}</select>`;
}
function txRow(l, opts = {}) {
  const t = l.t, tags = [];
  if (l.kind === 'plan') tags.push(`<span class="f acc">${l.plan.n} תשלומים × ${esc(fc(l.plan.monthly, l.cur))}</span> <button class="link" data-plan="${esc(l.id)}">לוח תשלומים</button>`);
  if (t) {
    if (KIND_TAG[t.kind]) tags.push(KIND_TAG[t.kind]);
    if (t.kind === 'card_payment') tags.push(`<button class="link" data-bill="${esc(t.id)}">פירוט (${t.link.ids.length})</button>`);
    if (t.inst) tags.push(`<span class="f acc">תשלום ${t.inst.k} מתוך ${t.inst.n}</span>${opts.budget ? ' <span class="f gray">נספר כעסקה אחת בחודש הרכישה</span>' : ''} <button class="link" data-plan="${esc(t.plan)}">לוח תשלומים</button>`);
    if (t.series) tags.push('<span class="f gray">חוזר</span>');
    if (t.origCur) tags.push(`<span class="f gray">מקור: ${esc(fc(t.origAmount, t.origCur))}</span>`);
    if (t.chargeDate && !opts.cash) tags.push(`<span class="f gray">חיוב: ${dSh(t.chargeDate)}${t.chargeEst ? ' (משוער)' : ''}</span>`);
    if (t.review) tags.push('<button class="link" data-go="review">לבדיקה</button>');
  }
  if (l.expected) tags.push('<span class="f warn">צפוי</span>');
  const inc = l.amount > 0 && (!t || t.kind !== 'refund');
  const canCat = !l.expected && !l.excluded || (t && t.kind === 'installment');
  const amt = l.cur && l.cur !== st.settings.cur ? `${esc(fc(Math.abs(l.amount), l.cur))}<div class="small">≈ ${esc(f2(Math.abs(MP.toMain(st, l.amount, l.cur))))}</div>` : esc(f2(Math.abs(l.amount)));
  return `<tr class="${l.excluded || l.expected ? 'ex' : ''}"><td class="num">${dHe(l.date)}</td><td>${esc(l.desc)}<div class="tags">${tags.join(' ')}</div></td><td class="small">${esc(l.acc ? accName(l.acc) : '')}</td><td>${canCat ? catSelect(l.id, l.cat, inc) : `<span class="small">${esc(l.cat || '')}</span>`}</td><td class="num ${l.amount > 0 ? 'pos' : ''}">${l.amount > 0 ? '+' : '−'}${amt}</td><td>${l.expected ? '' : `<button class="sm" data-del="${esc(l.id)}" aria-label="מחיקה">מחק</button>`}</td></tr>`;
}
function vTx() {
  const ym = ui.ym, q = ui.q.trim().toLowerCase();
  let lines, head;
  if (ui.txMode === 'budget') {
    const v = MP.budgetView(st, ym); lines = v.lines;
    head = `<div class="row" style="gap:16px;margin-bottom:10px"><span>הכנסות <b class="num pos">${f0(v.inc)}</b></span><span>הוצאות <b class="num">${f0(v.exp)}</b></span><span>נשאר <b class="num ${v.net < 0 ? 'neg' : ''}">${f0(v.net)}</b></span>${v.saved ? `<span>הועבר לחיסכון <b class="num pos">${f0(v.saved)}</b></span>` : ''}</div><p class="small" style="margin-bottom:8px">לפי מועד העסקה. קנייה בתשלומים מופיעה פעם אחת במלוא הסכום. חיובי כרטיס בבנק והעברות בין החשבונות שלך מוצגים באפור ולא נספרים.</p>`;
  } else {
    const A = Object.fromEntries(st.accounts.map(a => [a.id, a]));
    lines = st.txns.filter(t => ['bank', 'cash'].includes((A[t.acc] || {}).type) && t.date.startsWith(ym)).map(t => ({ id: t.id, date: t.date, desc: t.desc, cat: t.cat, amount: t.amount, cur: t.cur, kind: t.kind, acc: t.acc, t, excluded: t.kind === 'transfer' }));
    if (ym >= TODAY.slice(0, 7)) {
      const end = MP.monthEnd(ym), f = MP.forecast(st, TODAY, Math.max(0, MP.diffDays(TODAY, end)));
      for (const e of f.events) if (e.date.startsWith(ym)) lines.push({ id: 'e' + e.date + e.label, date: e.date, desc: e.label, cat: EVT[e.type] || '', amount: e.amount, cur: st.settings.cur, expected: true });
      if (f.variable && ym === TODAY.slice(0, 7)) lines.push({ id: 'var', date: end, desc: 'הוצאות שוטפות משוערות עד סוף החודש', cat: 'הערכה', amount: -f.variable.total, cur: st.settings.cur, expected: true });
    }
    lines.sort((a, b) => b.date.localeCompare(a.date));
    const real = lines.filter(l => !l.expected && !l.excluded), inn = real.filter(l => l.amount > 0).reduce((s, l) => s + MP.toMain(st, l.amount, l.cur), 0), out = -real.filter(l => l.amount < 0).reduce((s, l) => s + MP.toMain(st, l.amount, l.cur), 0);
    head = `<div class="row" style="gap:16px;margin-bottom:10px"><span>נכנס <b class="num pos">${f0(inn)}</b></span><span>יצא <b class="num">${f0(out)}</b></span><span>נטו <b class="num ${inn - out < 0 ? 'neg' : ''}">${f0(inn - out)}</b></span></div><p class="small" style="margin-bottom:8px">לפי מועד החיוב בחשבונות העו"ש. חיוב כרטיס מופיע כאן כשורה אחת (לחצו "פירוט"), ותשלומים עתידיים מופיעים כ"צפוי".</p>`;
  }
  if (ui.accF) lines = lines.filter(l => l.acc === ui.accF);
  if (q) lines = lines.filter(l => (l.desc + ' ' + (l.cat || '') + ' ' + (l.t && l.t.details || '')).toLowerCase().includes(q));
  const ctrl = `<div class="row" style="justify-content:space-between;margin-bottom:12px">
    <div class="mnav"><button data-act="m-1" aria-label="חודש קודם">›</button><b>${mName(ym)}</b><button data-act="m+1" aria-label="חודש הבא">‹</button></div>
    <div class="seg" role="group" aria-label="תצוגה"><button data-mode="budget" aria-pressed="${ui.txMode === 'budget'}">תצוגת תקציב</button><button data-mode="cash" aria-pressed="${ui.txMode === 'cash'}">תצוגת תזרים</button></div>
    <label style="flex:0 1 13em"><span class="sr">חשבון</span><select id="accF"><option value="">כל החשבונות</option>${st.accounts.map(a => `<option value="${a.id}"${a.id === ui.accF ? ' selected' : ''}>${esc(a.name)}</option>`).join('')}</select></label>
    <label style="flex:0 1 14em"><span class="sr">חיפוש</span><input id="q" type="search" placeholder="חיפוש תנועות" value="${esc(ui.q)}"></label></div>`;
  return win('תנועות', ctrl + head + `<div class="scroll"><table class="stack"><thead><tr><th>תאריך</th><th>תיאור</th><th>חשבון</th><th>קטגוריה</th><th class="num">סכום</th><th></th></tr></thead><tbody>${lines.map(l => txRow(l, { budget: ui.txMode === 'budget', cash: ui.txMode === 'cash' })).join('') || `<tr><td colspan="6" class="empty">${q ? 'אין תוצאות.' : 'אין תנועות בחודש הזה.'}</td></tr>`}</tbody></table></div>`, `${lines.length} שורות`);
}
function planModal(id) {
  const p = (st._plans || []).find(x => x.id === id); if (!p) return;
  const rows = [...Array(p.n)].map((_, i) => { const k = i + 1, r = p.rows[k], d = r ? r.chargeDate || r.date : p.chargeOf(k); return `<tr><td>${k}</td><td class="num">${dHe(d)}</td><td class="num">${esc(fc(r ? -r.amount : p.monthly, p.cur))}</td><td>${r ? '<span class="f ok">נקלט</span>' : d <= TODAY ? '<span class="f gray">לא נקלט</span>' : '<span class="f warn">צפוי</span>'}</td></tr>`; }).join('');
  openModal(`<h2>${esc(p.desc)}</h2><p class="small">קנייה ב-${dHe(p.date)} ב"${esc(accName(p.acc))}": ${esc(fc(p.total, p.cur))} ב-${p.n} תשלומים. בתקציב היא נספרת פעם אחת בחודש הרכישה, ובתזרים כל תשלום נספר בחודש שבו הוא יורד.</p>
    <div class="scroll" style="margin-top:12px"><table><thead><tr><th>תשלום</th><th>מועד חיוב</th><th class="num">סכום</th><th>מצב</th></tr></thead><tbody>${rows}</tbody></table></div><div class="row" style="margin-top:14px"><button data-act="close">סגירה</button></div>`);
}
function billModal(id) {
  const t = st.txns.find(x => x.id === id); if (!t || !t.link) return;
  const rows = t.link.ids.map(i => st.txns.find(x => x.id === i)).filter(Boolean).sort((a, b) => a.date.localeCompare(b.date));
  openModal(`<h2>פירוט החיוב: ${esc(t.desc)}</h2><p class="small">${dHe(t.date)} מ"${esc(accName(t.acc))}": ${esc(f2(-t.amount))}. סכום הפירוט ב"${esc(accName(t.link.card))}": ${esc(f2(t.link.sum))}${t.link.diff > 0 ? ` <span class="f warn">הפרש ${esc(f2(t.link.diff))}</span>` : ' <span class="f ok">תואם</span>'}</p>
    <div class="scroll" style="margin-top:12px"><table><thead><tr><th>תאריך עסקה</th><th>בית עסק</th><th class="num">סכום</th></tr></thead><tbody>${rows.map(r => `<tr><td class="num">${dHe(r.date)}</td><td>${esc(r.desc)}${r.inst ? ` <span class="f acc">${r.inst.k}/${r.inst.n}</span>` : ''}</td><td class="num">${esc(sgn(r.amount))}</td></tr>`).join('')}</tbody></table></div><div class="row" style="margin-top:14px"><button data-act="close">סגירה</button></div>`);
}

/* ---------- import and manual entry ---------- */
function vAdd() {
  const accOpts = sel => st.accounts.map(a => `<option value="${a.id}"${a.id === sel ? ' selected' : ''}>${esc(a.name)} (${MP.ACC_TYPES[a.type]})</option>`).join('');
  let imp;
  if (!ui.imp) imp = `<label class="drop" id="drop"><input id="file" type="file" accept=".csv,.tsv,.txt,text/csv"><b>בחרו קובץ CSV</b><span class="small">או גררו אותו לכאן. רוב הבנקים וחברות האשראי מאפשרים להוריד את התנועות כקובץ. אם הורדתם קובץ Excel, פתחו אותו ושמרו בשם בפורמט CSV.</span></label>`;
  else {
    const I = ui.imp, m = I.map, an = I.an, r = MP.buildRows(an, m), col = (k, none = true) => `<select data-map="${k}">${none ? '<option value="-1">— ללא —</option>' : ''}${an.names.map((c, i) => `<option value="${i}"${m[k] === i ? ' selected' : ''}>${esc(c)}</option>`).join('')}</select>`;
    const ds = r.rows.map(x => x.date).sort();
    imp = `<p><b>${esc(I.file)}</b> · ${an.body.length} שורות נתונים</p>
      <div class="fm" style="margin-top:10px">
        <label>לאיזה חשבון?<select id="impAcc">${accOpts(I.acc)}<option value="__new"${I.acc === '__new' ? ' selected' : ''}>+ חשבון חדש</option></select></label>
        ${I.acc === '__new' ? `<label>שם החשבון<input id="naName" value="${esc(I.naName)}"></label><label>סוג<select id="naType">${Object.entries(MP.ACC_TYPES).filter(([k]) => ['bank', 'card', 'cash', 'savings'].includes(k)).map(([k, l]) => `<option value="${k}"${k === I.naType ? ' selected' : ''}>${l}</option>`).join('')}</select></label>` : ''}
      </div>
      <h3>התאמת עמודות</h3><p class="small">בדקו שכל שדה מצביע על העמודה הנכונה. התצוגה המקדימה למטה מתעדכנת מיד.</p>
      <div class="fm" style="margin-top:8px">
        <label>${MP.FIELDS.date}${col('date', false)}</label>
        <label>${MP.FIELDS.desc}${col('desc')}</label>
        <label>הסכומים מופיעים ב<select data-map="mode"><option value="one"${m.mode === 'one' ? ' selected' : ''}>עמודה אחת</option><option value="two"${m.mode === 'two' ? ' selected' : ''}>עמודות חובה וזכות נפרדות</option></select></label>
        ${m.mode === 'one' ? `<label>${MP.FIELDS.amount}${col('amount', false)}</label><label>איך לקרוא את הסימן<select data-map="sign"><option value="minus"${m.sign === 'minus' ? ' selected' : ''}>מינוס = יוצא (עו"ש)</option><option value="plusout"${m.sign === 'plusout' ? ' selected' : ''}>חיובי = חיוב, מינוס = זיכוי (אשראי)</option><option value="allout"${m.sign === 'allout' ? ' selected' : ''}>כל השורות יוצאות</option><option value="allin"${m.sign === 'allin' ? ' selected' : ''}>כל השורות נכנסות</option></select></label>` : `<label>${MP.FIELDS.debit}${col('debit')}</label><label>${MP.FIELDS.credit}${col('credit')}</label>`}
        <label>${MP.FIELDS.chargeDate}${col('chargeDate')}</label>
        <label>${MP.FIELDS.details}${col('details')}</label>
        <label>${MP.FIELDS.origAmount}${col('origAmount')}</label>
        <label>${MP.FIELDS.origCur}${col('origCur')}</label>
        <label>${MP.FIELDS.balance}${col('balance')}</label>
        <label>פורמט תאריך<select data-map="dfmt"><option value="dmy"${m.dfmt === 'dmy' ? ' selected' : ''}>יום/חודש/שנה</option><option value="mdy"${m.dfmt === 'mdy' ? ' selected' : ''}>חודש/יום/שנה</option></select></label>
        <label>מטבע החיוב בקובץ<select data-map="cur">${curOpts(m.cur)}</select></label>
      </div>
      <h3>תצוגה מקדימה</h3>
      <div class="scroll"><table><thead><tr><th>שורה</th><th>תאריך</th><th>תאריך חיוב</th><th>תיאור</th><th class="num">סכום</th><th>פירוט</th></tr></thead><tbody>${r.rows.slice(0, 10).map(x => { const ins = MP.parseInst(x.details + ' ' + x.desc); return `<tr><td class="small">${x.line}</td><td class="num">${dHe(x.date)}</td><td class="num">${dHe(x.chargeDate)}</td><td>${esc(x.desc)}</td><td class="num ${x.amount > 0 ? 'pos' : ''}">${esc(x.amount > 0 ? '+' : '−')}${esc(fc(Math.abs(x.amount), x.cur))}${x.origCur && x.origCur !== x.cur ? `<div class="small">מקור ${esc(fc(x.origAmount, x.origCur))}</div>` : ''}</td><td class="small">${ins ? `תשלום ${ins.k} מתוך ${ins.n}` : esc(x.details)}${x.balance !== null ? ` יתרה ${esc(fc(x.balance, x.cur))}` : ''}</td></tr>`; }).join('') || '<tr><td colspan="6" class="empty">אף שורה לא נקראה עם ההגדרות האלה.</td></tr>'}</tbody></table></div>
      <p class="small" style="margin-top:8px">${r.rows.length ? `${r.rows.length} שורות תקינות, מ-${dHe(ds[0])} עד ${dHe(ds[ds.length - 1])}: ${r.rows.filter(x => x.amount < 0).length} יוצאות, ${r.rows.filter(x => x.amount > 0).length} נכנסות.` : ''}${r.skipped ? ` ${r.skipped} שורות סיכום או ריקות ידולגו.` : ''}</p>
      ${r.errors.length ? `<p style="margin-top:8px;color:var(--bad)"><b>${r.errors.length} שורות לא ייקראו:</b></p><ul class="errs">${r.errors.map(e => `<li>שורה ${e.line}: ${esc(e.msg)}</li>`).join('')}</ul>` : ''}
      <div class="row" style="margin-top:12px"><button class="pri" data-act="do-import"${r.rows.length ? '' : ' disabled'}>ייבוא ${r.rows.length} שורות</button><button data-act="cancel-import">ביטול</button></div>
      <p class="small" style="margin-top:6px">שורות שכבר קיימות בחשבון ידולגו, כך שאפשר לייבא שוב את אותו קובץ או קובץ חופף בלי ליצור כפילויות.</p>`;
  }
  const R = ui.rep, rep = R ? `<div class="finding"><div class="dot" style="background:var(--${R.errors.length ? 'warn' : 'good'})"></div><div class="body"><b>ייבוא "${esc(R.file)}" ל"${esc(R.acc)}" הסתיים</b>
    ${R.sameFile ? `<div class="small">הקובץ הזה כבר יובא ב-${dHe(R.sameFile.at.slice(0, 10))}. לא נוצרו כפילויות.</div>` : ''}
    <div class="rep"><span class="f ok">נוספו ${R.added}</span><span class="f gray">כפולות שדולגו ${R.dup}</span>${R.review ? `<span class="f warn">לבדיקה ${R.review}</span>` : ''}${R.errors.length ? `<span class="f bad">שגיאות ${R.errors.length}</span>` : ''}${R.skipped ? `<span class="f gray">שורות סיכום/ריקות ${R.skipped}</span>` : ''}</div>
    ${R.errors.length ? `<ul class="errs">${R.errors.map(e => `<li>שורה ${e.line}: ${esc(e.msg)}</li>`).join('')}</ul>` : ''}
    <div class="acts">${R.review ? '<button class="sm" data-go="review">לבדיקה</button>' : ''}<button class="sm" data-go="home">למסך הבית</button><button class="sm" data-act="close-rep">סגירה</button></div></div></div>` : '';
  const cats = MP.CAT_OUT.map(c => `<option>${esc(c)}</option>`).join('');
  const manual = st.accounts.length ? `<form id="man" class="fm" autocomplete="off">
      <label>חשבון<select name="acc">${accOpts(ui.manAcc)}</select></label>
      <label>סוג<select name="dir"><option value="out">הוצאה</option><option value="in">הכנסה</option></select></label>
      <label>סכום<input name="amount" type="number" min="0.01" step="any" inputmode="decimal" required></label>
      <label>מטבע<select name="cur">${curOpts(st.settings.cur)}</select></label>
      <label>קטגוריה<select name="cat">${cats}</select></label>
      <label>תיאור<input name="desc" maxlength="120" placeholder="למשל: מכולת"></label>
      <label>תאריך העסקה<input name="date" type="date" value="${TODAY}" required></label>
      <label>מספר תשלומים<input name="n" type="number" min="1" max="72" value="1"></label>
      <label class="ck"><input name="rec" type="checkbox">חוזר כל חודש</label>
      <button class="pri" type="submit">הוספה</button>
    </form><p class="small" style="margin-top:8px">בקנייה בתשלומים הזינו את הסכום המלא. התקציב יראה אותה פעם אחת, והתזרים יפרוס את התשלומים. כשהפירוט מחברת האשראי ייובא, התשלומים יותאמו לקנייה הזו.</p>` : '<p class="small">הוסיפו קודם חשבון (או ייבאו קובץ ותצרו חשבון תוך כדי).</p>';
  const hist = st.imports.slice().reverse().map(i => `<tr><td class="num">${dHe(i.at.slice(0, 10))}</td><td>${esc(i.file)}</td><td>${esc(accName(i.acc))}</td><td class="num">${i.added}</td><td class="num">${i.dup}</td><td class="num">${i.errors}</td><td><button class="sm" data-undoimp="${esc(i.id)}">ביטול ייבוא</button></td></tr>`).join('');
  return `<div class="stack16">${rep}<div class="grid2">${win('ייבוא קובץ תנועות', imp)}${win('הוספה ידנית', manual)}</div>
    ${hist ? win('ייבואים קודמים', `<div class="scroll"><table><thead><tr><th>תאריך</th><th>קובץ</th><th>חשבון</th><th class="num">נוספו</th><th class="num">כפולות</th><th class="num">שגיאות</th><th></th></tr></thead><tbody>${hist}</tbody></table></div><p class="small" style="margin-top:6px">"ביטול ייבוא" מוחק את השורות שהקובץ הוסיף, כדי שתוכלו לייבא אותו שוב עם התאמה אחרת.</p>`) : ''}</div>`;
}
async function handleFile(file) {
  if (!file) return; if (file.size > 10e6) { toast('הקובץ גדול מדי. נסו לייצא תקופה קצרה יותר.'); return; }
  if (/\.xlsx?$/i.test(file.name)) { toast('זה קובץ Excel. פתחו אותו ושמרו בשם בפורמט CSV, ואז ייבאו.'); return; }
  const text = MP.decode(new Uint8Array(await file.arrayBuffer()));
  const an = MP.analyze(text); if (an.error) { toast(an.error); return; }
  const guessAcc = st.accounts.find(a => a.map && a.map.names === an.names.join('|')) || st.accounts.find(a => a.type === an.kind);
  ui.imp = { file: file.name, text, an, map: { ...an.map }, acc: guessAcc ? guessAcc.id : '__new', naName: an.kind === 'card' ? 'כרטיס אשראי' : 'חשבון עו"ש', naType: an.kind };
  if (guessAcc && guessAcc.map && guessAcc.map.names === an.names.join('|')) { const { names, ...mm } = guessAcc.map; ui.imp.map = mm; }
  ui.rep = null; render();
}
function doImport() {
  const I = ui.imp; if (!I) return;
  let accId = I.acc;
  if (accId === '__new') { const a = MP.addAccount(st, { name: (I.naName || '').trim() || 'חשבון', type: I.naType, cur: I.map.cur }); accId = a.id; }
  const acc = st.accounts.find(a => a.id === accId);
  if (acc.type === 'card' && !acc.payFrom) { const b = st.accounts.filter(a => a.type === 'bank'); if (b.length === 1) acc.payFrom = b[0].id; }
  const res = MP.importRows(st, accId, I.an, I.map, I.file, I.text, new Date().toISOString());
  acc.map = { ...I.map, names: I.an.names.join('|') };
  saveRaw(res.imp.id, res.raw);
  ui.rep = { file: I.file, acc: acc.name, added: res.added.length, dup: res.dup, review: res.review, errors: res.errors, skipped: res.skipped, sameFile: res.sameFile };
  ui.imp = null; const last = res.added.map(t => t.date).sort().pop(); if (last) ui.ym = last.slice(0, 7);
  save(); render();
}

/* ---------- review ---------- */
function vReview() {
  const items = MP.reviews(st);
  const other = id => st.txns.find(t => t.id === id);
  const line = t => `${esc(t.desc)} · ${dHe(t.date)} · ${esc(fc(Math.abs(t.amount), t.cur))} · ${esc(accName(t.acc))}`;
  const card = (t, title, body, acts) => `<div class="finding"><div class="dot" style="background:var(--warn)"></div><div class="body"><b>${title}</b><div class="small">${line(t)}</div><div class="small" style="margin-top:4px">${body}</div><div class="acts">${acts}</div></div></div>`;
  const html = items.map(t => {
    const r = t.review;
    if (r.type === 'dup') { const o = other(r.other); return card(t, 'ייתכן שזו כפילות', `נראית כמו תנועה שכבר קיימת: ${o ? line(o) : ''}. עד שתחליטו, שתיהן נספרות.`, `<button class="sm" data-res="${t.id}|dup|delete">זו כפילות, מחק אותה</button><button class="sm" data-res="${t.id}|dup|keep">אלה שתי תנועות שונות</button>`); }
    if (r.type === 'card_mismatch') return card(t, 'חיוב האשראי לא תואם לפירוט', `סכום הפירוט שנמצא לחיוב הזה הוא ${esc(f2(r.sum))}, הפרש של ${esc(f2(r.diff))}. ייתכן שחסרות שורות בפירוט. העסקאות בפירוט נספרות, והחיוב בבנק לא.`, `<button class="sm" data-bill="${t.id}">הצג פירוט</button><button class="sm" data-go="add">ייבוא פירוט נוסף</button><button class="sm" data-res="${t.id}|card_mismatch|ok">זה בסדר</button>`);
    if (r.type === 'card_missing') return card(t, 'חיוב כרטיס בלי פירוט', `לא נמצא פירוט מחברת האשראי לחיוב הזה, ולכן הוא נספר כהוצאה אחת בקטגוריה "${MP.CAT_NODETAIL}". ייבאו את פירוט הכרטיס כדי לראות לאן הלך הכסף. אם החשבון של הכרטיס עוד לא קיים, צרו אותו בייבוא.`, `<button class="sm" data-go="add">ייבוא פירוט כרטיס</button><button class="sm" data-res="${t.id}|card_missing|ok">השאר כך</button>`);
    if (r.type === 'transfer_maybe') { const o = other(r.other); return card(t, 'נראה כמו העברה בין החשבונות שלך', `נמצא סכום זהה שנכנס ל: ${o ? line(o) : ''}. כרגע זה נחשב העברה ולא נספר כהוצאה או כהכנסה.`, `<button class="sm" data-res="${t.id}|transfer|yes">כן, זו העברה</button><button class="sm" data-res="${t.id}|transfer|no">לא, זו הוצאה רגילה</button>`); }
    return '';
  }).join('');
  return win('לבדיקה ידנית', html || '<p class="small">אין כרגע מה לבדוק. 🎉</p>', `${items.length} פריטים`);
}

/* ---------- savings opportunities ---------- */
function vOps() {
  const { ops, totals } = MP.opportunities(st, TODAY);
  const tot = `<div class="kpis">
    <div class="kpi"><div class="lbl"><span>חיסכון פוטנציאלי</span></div><b class="v">${f0(totals.potential)}</b><span class="sub">בחודש · ${f0(totals.potential * 12)} בשנה. חלופות לאותה הוצאה נספרות פעם אחת.</span></div>
    <div class="kpi"><div class="lbl"><span>פעולות שביצעתם</span></div><b class="v">${f0(totals.done)}</b><span class="sub">בחודש, לפי ההערכה בזמן הביצוע</span></div>
    <div class="kpi"><div class="lbl"><span>חיסכון שנצפה בפועל</span></div><b class="v pos">${f0(totals.observed)}</b><span class="sub">בחודש, לפי התנועות שנקלטו אחרי הביצוע</span></div></div>`;
  const C = { 'גבוהה': 'good', 'בינונית': 'warn', 'נמוכה': 'quiet' };
  const card = o => {
    const src = o.src.map(id => st.txns.find(t => t.id === id)).filter(Boolean).sort((a, b) => b.date.localeCompare(a.date));
    const status = o.status === 'done' ? `<span class="f ok">בוצע ב-${dHe(o.doneAt)}</span>` : o.status === 'dismissed' ? '<span class="f gray">לא רלוונטי</span>' : '';
    const obs = o.status === 'done' ? `<div class="small" style="margin-top:4px">${o.observed === null || o.observed === undefined ? 'החיסכון בפועל יחושב אחרי חודש של תנועות מתאריך הביצוע.' : `<b>נצפה בפועל: ${f0(o.observed)} בחודש.</b> ${esc(o.observedBasis)}`}</div>` : '';
    return `<div class="finding"><div class="dot" style="background:var(--${C[o.certainty] === 'quiet' ? 'grid' : C[o.certainty]})"></div><div class="body">
      <div class="row" style="justify-content:space-between;align-items:center"><b>${esc(o.title)}</b><span>${status} <span class="f ${C[o.certainty] === 'good' ? 'ok' : C[o.certainty] === 'warn' ? 'warn' : 'gray'}">ודאות ${o.certainty}</span></span></div>
      <div class="bk" style="margin-top:6px"><span>חיסכון משוער</span><span class="num pos">${f0(o.monthly)} בחודש · ${f0(o.annual)} בשנה</span><span>עלות ביצוע</span><span class="num">${o.cost ? f0(o.cost) : 'ללא'}</span></div>
      <div style="margin-top:6px"><b>הצעד:</b> ${esc(o.step)}</div>
      <div class="small" style="margin-top:4px"><b>מאיפה המספר:</b> ${esc(o.basis)}</div>${obs}
      <details class="how"><summary>התנועות שמהן זה נגזר (${src.length})</summary><table><tbody>${src.slice(0, 24).map(t => `<tr><td class="num">${dHe(t.date)}</td><td>${esc(t.desc)}</td><td class="small">${esc(accName(t.acc))}</td><td class="num">${esc(sgn(t.amount))}</td></tr>`).join('')}</tbody></table></details>
      <div class="acts">${o.status === 'open' ? `<button class="sm pri" data-op="${esc(o.id)}|done">ביצעתי</button><button class="sm" data-op="${esc(o.id)}|dismissed">לא רלוונטי</button>` : `<button class="sm" data-op="${esc(o.id)}|">בטל סימון</button>`}</div></div></div>`;
  };
  const groups = {}; for (const o of ops) (groups[o.target] = groups[o.target] || []).push(o);
  const list = Object.values(groups).sort((a, b) => b[0].annual - a[0].annual).map(g => g.length > 1 ? `<div class="group"><p class="small">${g.length} חלופות לאותה הוצאה. בסיכום נספרת רק האחת עם החיסכון הגבוה ביותר.</p>${g.map(card).join('')}</div>` : card(g[0])).join('');
  return `<div class="stack16">${tot}${win('פעולות שיכולות לחסוך כסף', list || '<p class="small">עוד לא נמצאו הזדמנויות. ייבאו לפחות חודשיים של תנועות מהבנק ומחברת האשראי.</p>', `${ops.length} פעולות`)}</div>`;
}

/* ---------- budget ---------- */
function vBudget() {
  const ym = ui.ym, v = MP.budgetView(st, ym), b = st.settings.budgets || {}, g = +st.settings.goal || 0;
  const rows = [...MP.CAT_OUT, MP.CAT_NODETAIL].map(c => [c, v.byCat[c] || 0, +b[c] || 0]).filter(r => r[1] || r[2] || MP.CAT_OUT.includes(r[0])).sort((x, y) => y[1] - x[1] || y[2] - x[2]);
  const mx = Math.max(1, ...rows.map(r => Math.max(r[1], r[2])));
  const cats = rows.map(([c, x, bb]) => { const s = bb ? (x > bb ? 'over' : x > bb * .85 ? 'warn' : '') : ''; return `<div class="crow${x || bb ? '' : ' dim'}"><span><i class="sw" style="background:${colOf(c)}"></i>${esc(c)}</span><div class="mt"><i class="${s}" style="width:${Math.max(0, x) / mx * 100}%"></i>${bb ? `<u style="inset-inline-start:${Math.min(bb / mx * 100, 99.5)}%"></u>` : ''}</div><span class="cv num">${f0(x)}${bb ? `<small class="${s === 'over' ? 'neg' : 'small'}">${s === 'over' ? f0(x - bb) + ' מעל' : f0(bb - x) + ' נשאר'}</small>` : ''}</span><label><span class="sr">תקציב ל${esc(c)}</span><input type="number" min="0" step="any" inputmode="decimal" data-bud="${esc(c)}" value="${bb || ''}" placeholder="תקציב"></label></div>`; }).join('');
  const ms = [...Array(6)].map((_, k) => MP.addM(ym, k - 5)), T = ms.map(m => [m, MP.budgetView(st, m)]), tm = Math.max(1, ...T.map(([, t]) => Math.max(t.inc, t.exp)));
  const trend = T.map(([m, t]) => `<div class="trow"><span>${esc(new Date(+m.slice(0, 4), +m.slice(5) - 1, 1).toLocaleDateString('he-IL', { month: 'short', year: '2-digit' }))}</span><div class="tb"><i class="ti" style="width:${t.inc / tm * 100}%"></i><i class="to" style="width:${t.exp / tm * 100}%"></i></div><span class="cv num ${t.net < 0 ? 'neg' : ''}">${t.inc || t.exp ? sgn(t.net).replace(/\.\d\d/, '') : '–'}</span></div>`).join('');
  let n = 0, w = 0; for (const [c, x] of Object.entries(v.byCat)) (MP.NEEDS.includes(c) ? n += x : w += x);
  const keep = v.net, goalTxt = !g ? 'הגדירו יעד חיסכון חודשי כדי לעקוב אחריו.' : !v.inc ? 'עוד אין הכנסות בחודש הזה.' : keep >= g ? `<span class="f ok">היעד הושג</span> נשארו ${f0(keep)}, ${f0(keep - g)} מעל היעד.` : `<span class="f warn">חסרים ${f0(g - Math.max(keep, 0))}</span> כדי לחסוך ${f0(g)}, צריך להוציא עד ${f0(Math.max(v.inc - g, 0))}.`;
  return `<div class="stack16">
    <div class="row" style="justify-content:space-between"><div class="mnav"><button data-act="m-1" aria-label="חודש קודם">›</button><b>${mName(ym)}</b><button data-act="m+1" aria-label="חודש הבא">‹</button></div></div>
    <div class="kpis"><div class="kpi"><div class="lbl">הכנסות</div><b class="v pos">${f0(v.inc)}</b></div><div class="kpi"><div class="lbl">הוצאות</div><b class="v">${f0(v.exp)}</b><span class="sub">לפי מועד העסקה</span></div><div class="kpi"><div class="lbl">נשאר</div><b class="v ${v.net < 0 ? 'neg' : ''}">${f0(v.net)}</b>${v.saved ? `<span class="sub">מתוכם הועברו לחיסכון ${f0(v.saved)}</span>` : ''}</div><div class="kpi"><div class="lbl">צרכים מול רצונות</div><span style="font-size:20px;font-weight:700">צרכים ${v.exp ? Math.round(n / v.exp * 100) : 0}% · רצונות ${v.exp ? Math.round(w / v.exp * 100) : 0}%</span><span class="sub">מתוך ההוצאות. צרכים: דיור, מזון, תחבורה, חשבונות, ביטוח, בריאות, חינוך, חובות</span></div></div>
    <div class="grid2">${win('לאן הולך הכסף', cats, 'הקלידו תקציב לכל קטגוריה')}
    <div class="stack16">${win('יעד חיסכון', `<div class="row"><label>יעד חיסכון חודשי<input id="goal" type="number" min="0" step="any" value="${g || ''}" placeholder="0"></label><button data-act="goal20">20% מההכנסה</button></div><p style="margin-top:10px">${goalTxt}</p>`)}
    ${win('6 חודשים אחרונים', `<div class="leg" style="margin-bottom:6px"><span><i class="sw" style="background:var(--good)"></i>הכנסות</span><span><i class="sw" style="background:var(--accent)"></i>הוצאות</span></div>${trend}`)}</div></div></div>`;
}

/* ---------- accounts ---------- */
function vAccounts() {
  const today = TODAY;
  const rows = st.accounts.map(a => {
    const isCard = a.type === 'card', liq = ['bank', 'cash'].includes(a.type);
    const bal = isCard ? MP.netWorth(st, today).items.find(i => i.acc.id === a.id)?.value : liq ? MP.balanceAt(st, a, today) : a.balance;
    const n = st.txns.filter(t => t.acc === a.id).length;
    return `<div class="acc-row">
      <label>שם<input data-af="${a.id}|name" value="${esc(a.name)}"></label>
      <label>סוג<select data-af="${a.id}|type">${Object.entries(MP.ACC_TYPES).map(([k, l]) => `<option value="${k}"${k === a.type ? ' selected' : ''}>${l}</option>`).join('')}</select></label>
      ${isCard ? `<label>יום חיוב בחודש<input type="number" min="1" max="28" data-af="${a.id}|billingDay" value="${MP.billingDayOf(st, a)}"></label><label>משולם מחשבון<select data-af="${a.id}|payFrom"><option value="">כל חשבון</option>${st.accounts.filter(x => x.type === 'bank').map(x => `<option value="${x.id}"${x.id === a.payFrom ? ' selected' : ''}>${esc(x.name)}</option>`).join('')}</select></label>`
        : `<label>${['loan', 'mortgage'].includes(a.type) ? 'יתרת חוב' : 'יתרה'}<input type="number" step="any" data-af="${a.id}|balance" value="${a.balance ?? ''}" placeholder="לא ידוע"></label><label>נכון לתאריך<input type="date" data-af="${a.id}|balAsOf" value="${a.balAsOf || ''}"></label>`}
      <button class="sm" data-delacc="${a.id}">מחק</button>
      <p class="small" style="grid-column:1/-1">${n} תנועות${isCard ? ` · חוב פתוח בכרטיס: ${f0(-(bal || 0))}` : liq && bal !== null ? ` · יתרה היום: ${f0(bal)}${a.balSrc === 'file' ? ' (מתוך קובץ הבנק)' : ''}` : ''}</p></div>`;
  }).join('');
  return win('החשבונות שלך', `${rows || '<p class="small">עוד אין חשבונות.</p>'}
    <h3>חשבון חדש</h3><div class="row"><label>שם<input id="naN" placeholder='למשל: עו"ש בנק' ></label><label>סוג<select id="naT">${Object.entries(MP.ACC_TYPES).map(([k, l]) => `<option value="${k}">${l}</option>`).join('')}</select></label><button class="pri" data-act="add-acc">הוספה</button></div>
    <p class="small" style="margin-top:10px">ביתרת עו"ש: אם בקובץ הבנק יש עמודת יתרה, היא תתעדכן לבד. תנועות שנקלטו אחרי תאריך היתרה מתווספות אליה. בכרטיס אשראי החוב מחושב מהפירוט, כולל תשלומים עתידיים.</p>`);
}

/* ---------- settings ---------- */
function openSettings() {
  const s = st.settings;
  openModal(`<h2>הגדרות</h2>
    <div class="fm" style="margin-top:12px"><label>מטבע ראשי לסיכומים<select id="sCur">${curOpts(s.cur)}</select></label>
    ${Object.keys(CURS).filter(c => c !== s.cur).map(c => `<label>שער: 1 ${c} = ? ${s.cur}<input type="number" min="0" step="any" data-fx="${c}" value="${s.fx[c] || ''}" placeholder="למשל 3.70"></label>`).join('')}
    <label>כרית ביטחון בעו"ש<input id="sBuf" type="number" min="0" step="any" value="${s.buffer || ''}" placeholder="0"></label></div>
    <p class="small" style="margin-top:6px">שער ההמרה משמש רק לתנועות שנרשמו במטבע אחר. <a href="https://www.boi.org.il/roles/markets/exchangerates/" target="_blank" rel="noopener">שערים יציגים של בנק ישראל</a>. כרית הביטחון היא הסכום שתמיד יישאר בעו"ש, והיא מורדת מהסכום הפנוי להקצאה.</p>
    <div class="row" style="margin-top:12px"><button class="pri" data-act="save-settings">שמירה</button><button data-act="close">סגירה</button></div>
    <div class="sect"><b>גיבוי והעברה</b><p class="small">הנתונים נשמרים רק במכשיר הזה. קובץ גיבוי מאפשר להעביר אותם למחשב אחר, לדפדפן אחר, או בין האתר לתוכנה.</p>
      <div class="row" style="margin-top:8px"><button data-act="backup">שמירת גיבוי</button><label class="btn" style="color:var(--ink)">טעינת גיבוי<input id="bload" type="file" accept=".json,application/json" hidden></label></div></div>
    <div class="sect"><b>משק בית לדוגמה</b><p class="small">טוען נתונים פיקטיביים: שני חשבונות, כרטיס אשראי, משכורות, שכירות, משכנתא, זיכוי וקנייה ב-12 תשלומים. הנתונים שלכם יימחקו.</p><div class="row" style="margin-top:8px"><button data-act="demo">טעינת הדוגמה</button></div></div>
    <div class="sect"><b>מחיקת כל הנתונים</b><p class="small">מוחק את כל החשבונות, התנועות וההגדרות במכשיר הזה. אי אפשר לבטל.</p><div class="row" style="margin-top:8px"><button data-act="wipe" id="wipe">מחק הכול</button></div></div>`);
}
function backup() {
  const raw = {}; for (const i of st.imports) { try { const r = localStorage.getItem(LK + 'raw:' + i.id); if (r) raw[i.id] = JSON.parse(r); } catch (e) { } }
  const o = { app: 'moneyplan', v: 2, saved: new Date().toISOString(), state: JSON.parse(JSON.stringify(st, (k, v) => k.startsWith('_') ? undefined : v)), raw };
  const b = new Blob([JSON.stringify(o)], { type: 'application/json' }), a = document.createElement('a');
  a.href = URL.createObjectURL(b); a.download = 'money-plan-backup-' + TODAY + '.json'; document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 5000);
}
async function restore(file) {
  let o; try { o = JSON.parse(await file.text()); } catch (e) { o = null; }
  if (!o || o.app !== 'moneyplan') { toast('זה לא קובץ גיבוי של Money Plan.'); return; }
  let next;
  if (o.v === 2 && o.state) next = Object.assign(MP.newState(), o.state);
  else if (o.data && o.data.settings) next = MP.migrateV1(o.data);
  else { toast('לא הצלחתי לקרוא את קובץ הגיבוי.'); return; }
  wipeAll(); st = next; MP.reconcile(st);
  for (const [id, r] of Object.entries(o.raw || {})) saveRaw(id, r);
  save(); closeModal(); render(); toast('הגיבוי נטען.');
}
function loadDemo() {
  wipeAll(); st = MP.newState();
  const hh = window.MPSample.makeHousehold(TODAY), ids = {};
  for (const a of hh.accounts) ids[a.key] = MP.addAccount(st, { name: a.name, type: a.type, last4: a.last4, balance: a.balance ?? null, balAsOf: a.balance ? TODAY : null, balSrc: a.balance ? 'manual' : null }).id;
  for (const a of hh.accounts) if (a.payFrom) st.accounts.find(x => x.id === ids[a.key]).payFrom = ids[a.payFrom];
  st.settings.fx = { USD: 3.74, EUR: 4.05 }; st.settings.buffer = 3000; st.settings.goal = 4000;
  st.settings.budgets = { 'מזון וסופר': 1800, 'אוכל בחוץ': 250, 'תחבורה ורכב': 600, 'קניות': 300 };
  for (const f of hh.files) { const an = MP.analyze(f.csv), r = MP.importRows(st, ids[f.acc], an, an.map, f.name, f.csv); st.accounts.find(x => x.id === ids[f.acc]).map = { ...an.map, names: an.names.join('|') }; saveRaw(r.imp.id, r.raw); }
  st.demo = true; save(); closeModal(); ui.view = 'home'; ui.ym = TODAY.slice(0, 7); render();
}

/* ---------- events ---------- */
document.addEventListener('click', e => {
  const b = e.target.closest('button,[data-go]'); if (!b) return;
  const d = b.dataset;
  if (d.go) { closeModal(); go(d.go); return; }
  if (d.mode) { ui.txMode = d.mode; render(); return; }
  if (d.plan) { planModal(d.plan); return; }
  if (d.bill) { billModal(d.bill); return; }
  if (d.del) {
    const t = st.txns.find(x => x.id === d.del), p = !t && st.plans.find(x => x.id === d.del);
    const pl = (st._plans || []).find(x => x.id === d.del);
    if (!t && !p && pl) { toast('זו קנייה בתשלומים מקובץ. כדי להסיר אותה, מחקו את שורות התשלומים בתצוגת התזרים או בטלו את הייבוא.'); return; }
    const gone = MP.deleteTxn(st, d.del); save(); render();
    if (gone) toast(`נמחק: ${gone.desc}`, 'ביטול', () => { if (gone.fp) { st.deletedFps = st.deletedFps.filter(f => f !== gone.fp); st.txns.push(gone); } else st.plans.push(gone); MP.reconcile(st); save(); render(); });
    return;
  }
  if (d.res) { const [id, type, val] = d.res.split('|'); MP.resolve(st, id, type, val); save(); render(); return; }
  if (d.op) {
    const [id, status] = d.op.split('|'), o = MP.opportunities(st, TODAY).ops.find(x => x.id === id);
    MP.markAction(st, id, status || null, TODAY, o); save(); render(); if (status === 'done') toast('מעולה. החיסכון בפועל יימדד מהתנועות של החודשים הבאים.'); return;
  }
  if (d.undoimp) {
    const i = st.imports.find(x => x.id === d.undoimp); if (!i) return;
    if (b.dataset.armed !== '1') { b.dataset.armed = '1'; b.textContent = 'לחצו שוב לאישור'; return; }
    st.txns = st.txns.filter(t => t.imp !== i.id); st.imports = st.imports.filter(x => x.id !== i.id); dropRaw(i.id); MP.reconcile(st); save(); render(); toast(`הייבוא של "${i.file}" בוטל.`); return;
  }
  if (d.delacc) {
    const a = st.accounts.find(x => x.id === d.delacc); if (!a) return;
    if (b.dataset.armed !== '1') { b.dataset.armed = '1'; b.textContent = 'למחוק עם כל התנועות?'; return; }
    for (const i of st.imports.filter(x => x.acc === a.id)) dropRaw(i.id);
    st.txns = st.txns.filter(t => t.acc !== a.id); st.imports = st.imports.filter(x => x.acc !== a.id); st.plans = st.plans.filter(p => p.acc !== a.id); st.accounts = st.accounts.filter(x => x.id !== a.id);
    for (const x of st.accounts) if (x.payFrom === a.id) x.payFrom = null;
    MP.reconcile(st); save(); render(); return;
  }
  switch (d.act) {
    case 'settings': openSettings(); break;
    case 'evall': ui.evAll = !ui.evAll; render(); break;
    case 'close': closeModal(); break;
    case 'demo': loadDemo(); toast('נטען משק בית לדוגמה.'); break;
    case 'clear-demo': wipeAll(); ui.view = 'home'; render(); break;
    case 'm-1': ui.ym = MP.addM(ui.ym, -1); render(); break;
    case 'm+1': ui.ym = MP.addM(ui.ym, 1); render(); break;
    case 'do-import': doImport(); break;
    case 'cancel-import': ui.imp = null; render(); break;
    case 'close-rep': ui.rep = null; render(); break;
    case 'add-acc': { const n = $('#naN').value.trim(); if (!n) { $('#naN').focus(); return; } MP.addAccount(st, { name: n, type: $('#naT').value, cur: st.settings.cur }); st.demo = st.demo && false; save(); render(); break; }
    case 'goal20': { const v = MP.budgetView(st, ui.ym); if (!v.inc) { toast('אין הכנסות בחודש הזה.'); return; } st.settings.goal = Math.round(v.inc * .2 / 10) * 10; save(); render(); break; }
    case 'save-settings': {
      const s = st.settings, nc = $('#sCur').value;
      for (const i of $$('[data-fx]')) { const v = parseFloat(i.value); s.fx[i.dataset.fx] = v > 0 ? v : 0; }
      if (nc !== s.cur) { const r = s.fx[nc]; const nx = {}; for (const c of Object.keys(CURS)) if (c !== nc) nx[c] = c === s.cur ? (r > 0 ? +(1 / r).toPrecision(6) : 0) : (r > 0 && s.fx[c] > 0 ? +(s.fx[c] / r).toPrecision(6) : 0); s.fx = nx; s.cur = nc; }
      s.buffer = Math.max(0, parseFloat($('#sBuf').value) || 0); MP.reconcile(st); save(); closeModal(); render(); toast('ההגדרות נשמרו.'); break;
    }
    case 'backup': backup(); break;
    case 'wipe': if (b.dataset.armed !== '1') { b.dataset.armed = '1'; b.textContent = 'לחצו שוב כדי למחוק הכול'; return; } wipeAll(); closeModal(); ui.view = 'home'; render(); break;
  }
});
document.addEventListener('change', e => {
  const t = e.target, d = t.dataset;
  if (t.id === 'file') { handleFile(t.files[0]); return; }
  if (t.id === 'bload') { if (t.files[0]) restore(t.files[0]); return; }
  if (d.cat) {
    const id = d.cat, cat = t.value, tx = st.txns.find(x => x.id === id);
    MP.setCategory(st, id, cat, false); save(); render();
    if (tx) toast(`הקטגוריה עודכנה ל"${cat}".`, `החל על כל "${tx.desc.slice(0, 24)}"`, () => { MP.setCategory(st, id, cat, true); save(); render(); toast('הכלל נשמר, וגם תנועות עתידיות מבית העסק הזה יסווגו כך.'); });
    return;
  }
  if (d.map) { const I = ui.imp; I.map[d.map] = ['mode', 'sign', 'dfmt', 'cur'].includes(d.map) ? t.value : +t.value; render(); return; }
  if (t.id === 'impAcc') { ui.imp.acc = t.value; const a = st.accounts.find(x => x.id === t.value); if (a && a.map && a.map.names === ui.imp.an.names.join('|')) { const { names, ...mm } = a.map; ui.imp.map = mm; } render(); return; }
  if (t.id === 'naType') { ui.imp.naType = t.value; if (t.value === 'card') ui.imp.map.sign = 'plusout'; render(); return; }
  if (t.id === 'naName') { ui.imp.naName = t.value; return; }
  if (t.id === 'accF') { ui.accF = t.value; render(); return; }
  if (d.bud) { const v = parseFloat(t.value); st.settings.budgets = { ...st.settings.budgets }; if (v > 0) st.settings.budgets[d.bud] = v; else delete st.settings.budgets[d.bud]; save(); render(); return; }
  if (t.id === 'goal') { const v = parseFloat(t.value); st.settings.goal = v > 0 ? v : 0; save(); render(); return; }
  if (d.af) {
    const [id, f] = d.af.split('|'), a = st.accounts.find(x => x.id === id); if (!a) return;
    if (f === 'balance') { const v = parseFloat(t.value); a.balance = isFinite(v) ? v : null; a.balSrc = 'manual'; if (!a.balAsOf) a.balAsOf = TODAY; }
    else if (f === 'billingDay') { const v = parseInt(t.value, 10); a.billingDay = v >= 1 && v <= 28 ? v : null; }
    else a[f] = t.value || (f === 'payFrom' || f === 'balAsOf' ? null : a[f]);
    MP.reconcile(st); save(); render(); return;
  }
});
document.addEventListener('input', e => { if (e.target.id === 'q') { ui.q = e.target.value; ui.focus = 'q'; render(); } });
document.addEventListener('submit', e => {
  if (e.target.id !== 'man') return; e.preventDefault();
  const F = new FormData(e.target), a = parseFloat(F.get('amount')), date = F.get('date');
  if (!(a > 0) || !/^\d{4}-\d\d-\d\d$/.test(date)) return;
  const dir = F.get('dir'), n = Math.max(1, Math.min(72, parseInt(F.get('n'), 10) || 1));
  ui.manAcc = F.get('acc');
  MP.addManual(st, { acc: F.get('acc'), date, amount: dir === 'in' ? a : -a, cur: F.get('cur'), cat: dir === 'in' ? (MP.CAT_IN.includes(F.get('cat')) ? F.get('cat') : 'הכנסה אחרת') : F.get('cat'), desc: (F.get('desc') || '').trim(), n: dir === 'in' ? 1 : n, rec: F.get('rec') === 'on' }, new Date().toISOString());
  save(); ui.ym = date.slice(0, 7); render(); toast(n > 1 ? `נוספה קנייה ב-${n} תשלומים.` : 'התנועה נוספה.');
});
document.addEventListener('dragover', e => { const z = e.target.closest && e.target.closest('#drop'); if (z) { e.preventDefault(); z.classList.add('over'); } });
document.addEventListener('dragleave', e => { const z = e.target.closest && e.target.closest('#drop'); if (z) z.classList.remove('over'); });
document.addEventListener('drop', e => { const z = e.target.closest && e.target.closest('#drop'); if (z) { e.preventDefault(); handleFile(e.dataTransfer.files[0]); } });
/* the manual form: the category list follows income/expense */
document.addEventListener('change', e => { if (e.target.name === 'dir') { const s = e.target.form.cat; s.innerHTML = (e.target.value === 'in' ? MP.CAT_IN : MP.CAT_OUT).map(c => `<option>${esc(c)}</option>`).join(''); } });

load(); render();
window.__mp = { get st() { return st; }, ui };
})();
