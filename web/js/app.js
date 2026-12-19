/* Money Plan page: screens, storage and events. All money logic is in core.js (window.MP).
   Every visible text goes through T('Hebrew text', {params}); English comes from js/i18n.js. */
(function () {
'use strict';
/* the app must not run inside another site's frame (clickjacking): GitHub Pages can't send frame-ancestors */
if (window.top !== window.self) { document.documentElement.hidden = true; try { window.top.location.href = window.location.href; } catch (e) { } return; }
const MP = window.MP, T = MP.T;
const $ = s => document.querySelector(s), $$ = s => [...document.querySelectorAll(s)];
const esc = v => String(v ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const pad = n => String(n).padStart(2, '0');
const localToday = () => { const d = new Date(); return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`; };
const LK = 'moneyplan:', GK = LK + 'gsync';
let TODAY = localToday();
let st;
const ui = { range: 30, view: 'home', ym: TODAY.slice(0, 7), txMode: 'budget', q: '', accF: '', imp: null, bud: null, src: null, rep: null };

/* ---------- language ---------- */
let LOC = 'he-IL';
function setLang(l) {
  MP.lang = l === 'en' ? 'en' : 'he'; LOC = MP.lang === 'en' ? 'en-IL' : 'he-IL';
  try { localStorage.setItem(LK + 'lang', MP.lang); } catch (e) { }
  const h = document.documentElement; h.lang = MP.lang; h.dir = MP.lang === 'en' ? 'ltr' : 'rtl';
  document.title = T('Money Plan · תוכנית כסף');
  for (const el of $$('[data-t]')) el.textContent = T(el.dataset.t);
  $('#tabs').setAttribute('aria-label', T('מסכים'));
  const b = $('#langBtn'); $('#langTxt').textContent = MP.lang === 'en' ? 'עברית' : 'English'; b.lang = MP.lang === 'en' ? 'he' : 'en';
  b.setAttribute('aria-label', MP.lang === 'en' ? 'החלפת שפה לעברית' : 'Switch language to English');
}
const L = c => T(c);

/* ---------- storage ---------- */
function load() {
  try {
    const raw = localStorage.getItem(LK + 'v2');
    if (raw) { st = MP.sanitize(JSON.parse(raw)); MP.reconcile(st); return; }
  } catch (e) { console.error(e); }
  try {
    const s1 = localStorage.getItem(LK + 'settings');
    if (s1) {
      const data = {};
      for (let i = 0; i < localStorage.length; i++) { const k = localStorage.key(i); if (k && /^moneyplan:(settings|m-\d{4}-\d\d)$/.test(k)) data[k.slice(LK.length)] = JSON.parse(localStorage.getItem(k)); }
      st = MP.sanitize(MP.migrateV1(data)); MP.reconcile(st); save(); setTimeout(() => toast(T('הנתונים מהגרסה הקודמת הועברו לחשבון "רשומות מגרסה קודמת".')), 300); return;
    }
  } catch (e) { console.error(e); }
  st = MP.newState();
}
let saveT;
function writeNow() {
  clearTimeout(saveT); saveT = null;
  try { localStorage.setItem(LK + 'v2', JSON.stringify(st, (k, v) => k.startsWith('_') ? undefined : v)); }
  catch (e) { toast(T('השמירה נכשלה: אין מספיק מקום. שמור גיבוי ומחק ייבואים ישנים.')); }
}
function save() {
  clearTimeout(saveT);
  saveT = setTimeout(writeNow, 150);
  gsChanged();
}
const saveRaw = (id, raw) => { try { localStorage.setItem(LK + 'raw:' + id, JSON.stringify(raw)); } catch (e) { /* the original rows are optional; transactions keep their file line numbers */ } };
const dropRaw = id => { try { localStorage.removeItem(LK + 'raw:' + id); } catch (e) { } };
function wipeAll() {
  for (let i = localStorage.length - 1; i >= 0; i--) { const k = localStorage.key(i); if (k && k.startsWith(LK) && k !== LK + 'lang' && k !== GK) localStorage.removeItem(k); }
  st = MP.newState(); save(); refreshBank();
}

/* ---------- formatting ---------- */
let NF0, NF2, NFcur;
function setFmt() {
  const c = st.settings.cur || 'ILS';
  NF0 = new Intl.NumberFormat(LOC, { style: 'currency', currency: c, maximumFractionDigits: 0 });
  NF2 = new Intl.NumberFormat(LOC, { style: 'currency', currency: c, minimumFractionDigits: 2, maximumFractionDigits: 2 });
  NFcur = {};
}
const f0 = n => n === null || n === undefined || isNaN(n) ? '—' : NF0.format(Math.round(n));
const f2 = n => NF2.format(n);
const fc = (n, c) => { try { return (NFcur[c] = NFcur[c] || new Intl.NumberFormat(LOC, { style: 'currency', currency: c, minimumFractionDigits: 2, maximumFractionDigits: 2 })).format(n); } catch (e) { return n.toFixed(2) + ' ' + c; } };
const sgn = n => (n > 0 ? '+' : n < 0 ? '−' : '') + f2(Math.abs(n));
const sgn0 = n => (n > 0 ? '+' : n < 0 ? '−' : '') + f0(Math.abs(n));
const dHe = s => s ? `${s.slice(8, 10)}/${s.slice(5, 7)}/${s.slice(0, 4)}` : '';
const dSh = s => s ? `${+s.slice(8, 10)}/${+s.slice(5, 7)}` : '';
const mName = ym => new Date(+ym.slice(0, 4), +ym.slice(5) - 1, 1).toLocaleDateString(LOC, { month: 'long', year: 'numeric' });
const accName = id => (st.accounts.find(a => a.id === id) || {}).name || '—';
const CURS = { ILS: 'שקל (₪)', USD: 'דולר ($)', EUR: 'אירו (€)' };
const curOpts = sel => Object.entries(CURS).map(([c, l]) => `<option value="${c}"${c === sel ? ' selected' : ''}>${esc(T(l))}</option>`).join('');
const pill = s => s === 'full' ? `<span class="f ok">${T('מלא')}</span>` : s === 'partial' ? `<span class="f warn">${T('חלקי')}</span>` : `<span class="f gray">${T('לא זמין')}</span>`;
const COL = ['#6c5ce7', '#e17055', '#00b894', '#fd79a8', '#0984e3', '#fdcb6e', '#00cec9', '#e84393', '#a29bfe', '#ff7675', '#55efc4', '#f39c12', '#d63031', '#636e72', '#e056fd', '#2d98da', '#20bf6b', '#95a5a6'];
const COL_IN = ['#20bf6b', '#0fb9b1', '#26de81', '#2bcbba'];
const colOf = c => { const i = MP.CAT_OUT.indexOf(c); if (i >= 0) return COL[i % COL.length]; const j = MP.CAT_IN.indexOf(c); return j >= 0 ? COL_IN[j % COL_IN.length] : '#95a5a6'; };
const CERT = { high: ['ok', 'ודאות גבוהה', 'good'], medium: ['warn', 'ודאות בינונית', 'warn'], low: ['gray', 'ודאות נמוכה', 'grid'] };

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

/* ---------- live exchange rates: always shown in the side bar ----------
   Official Bank of Israel rate first; if it can't be reached, the European Central Bank rate, then open.er-api.com.
   The last rate is kept, so it is still shown (with its date) when there is no connection. */
const FXK = LK + 'fx', FX_EVERY = 30 * 60 * 1000;
const fx = { last: null, busy: false, err: false };
try { fx.last = JSON.parse(localStorage.getItem(FXK)) || null; } catch (e) { }
async function fxGet(src) {
  if (window.moneyplanFx) return window.moneyplanFx.get(src);
  const ac = new AbortController(), tm = setTimeout(() => ac.abort(), 10000);
  try { const r = await fetch(MP.FX_SOURCES[src], { cache: 'no-store', signal: ac.signal }); if (!r.ok) throw new Error('HTTP ' + r.status); return await r.json(); }
  finally { clearTimeout(tm); }
}
async function fxRefresh() {
  if (fx.busy) return; fx.busy = true; fx.err = false; fxRender();
  let got = null;
  for (const src of ['boi', 'ecb', 'erapi']) { try { got = MP.fxParse(src, await fxGet(src)); } catch (e) { got = null; } if (got) break; }
  fx.busy = false;
  if (got) { got.at = Date.now(); fx.last = got; try { localStorage.setItem(FXK, JSON.stringify(got)); } catch (e) { } } else fx.err = true;
  fxRender();
}
const fxDue = () => !fx.last || !(Date.now() - fx.last.at < FX_EVERY);
const FX_SRC = { boi: 'שער יציג של בנק ישראל', ecb: 'שער הבנק המרכזי האירופי', erapi: 'שער מ-open.er-api.com' };
const fxDate = s => { const d = new Date(s); return isNaN(d) ? '' : d.toLocaleDateString(LOC, { day: 'numeric', month: 'numeric', year: 'numeric' }); };
const fxTime = ms => new Date(ms).toLocaleTimeString(LOC, { hour: '2-digit', minute: '2-digit' });
function fxRender() {
  const el = $('#fx'); if (!el) return; el.setAttribute('aria-label', T('שערי מטבע'));
  const L0 = fx.last, n = (v, d) => v.toLocaleString(LOC, { minimumFractionDigits: d, maximumFractionDigits: d });
  const chg = c => { const v = L0 && L0.chg && L0.chg[c]; return typeof v === 'number' && Math.abs(v) >= 0.005 ? `<span class="fx-c" title="${esc(T('שינוי מהשער הקודם'))}" dir="ltr">${v > 0 ? '▲' : '▼'}${n(Math.abs(v), 2)}%</span>` : '<span class="fx-c"></span>'; };
  const row = (k, v, c) => `<span class="fx-row"><span class="fx-k" dir="ltr">${k} =</span><b class="fx-v num" dir="ltr">${v}</b>${c || '<span class="fx-c"></span>'}</span>`;
  const body = L0 ? `<div class="fx-g">${row('1 $', n(L0.USD, 3) + ' ₪', chg('USD'))}${row('1 ₪', n(1 / L0.USD, 4) + ' $')}${row('1 €', n(L0.EUR, 3) + ' ₪', chg('EUR'))}${row('1 ₪', n(1 / L0.EUR, 4) + ' €')}</div>` : '';
  const note = fx.busy && !L0 ? T('טוען שערים…')
    : fx.err && !L0 ? T('לא הצלחנו לטעון שערים. בדקו את החיבור לאינטרנט.')
    : fx.err ? T('אין חיבור. מוצג השער האחרון ({d})', { d: fxDate(L0.date || L0.at) })
    : L0 ? `${T(FX_SRC[L0.src] || '')} · ${fxDate(L0.date || L0.at)}` : '';
  el.innerHTML = `<div class="fx-h"><span>${T('שערי מטבע')}</span><button type="button" class="fx-r${fx.busy ? ' spin' : ''}" data-act="fx-refresh" aria-label="${esc(T('רענון השערים'))}" title="${esc(L0 ? T('נבדק לאחרונה ב-{t}. לחצו לרענון.', { t: fxTime(L0.at) }) : T('רענון השערים'))}"><svg class="ic" viewBox="0 0 24 24" aria-hidden="true"><path d="M20 11a8 8 0 1 0-2.3 5.7M20 4v7h-7"/></svg></button></div>${body}<p class="fx-s${fx.err ? ' fx-off' : ''}">${esc(note)}</p>`;
}
/* settings: the current main-currency rate for each other currency, from the live shekel rates */
const fxForSettings = (cur, c) => { const L0 = fx.last; if (!L0) return 0; const ils = k => k === 'ILS' ? 1 : L0[k]; return ils(c) > 0 && ils(cur) > 0 ? +(ils(c) / ils(cur)).toPrecision(5) : 0; };

/* ---------- render ---------- */
function render() {
  TODAY = localToday(); setFmt();
  $$('#tabs [data-go]').forEach(b => { if (b.dataset.go === ui.view) b.setAttribute('aria-current', 'page'); else b.removeAttribute('aria-current'); });
  const rv0 = MP.reviews(st).length, rv = rv0 + MP.quickList(st, TODAY).length; $('#rvc').hidden = !rv; $('#rvc').textContent = rv > 99 ? '99+' : rv; $('#rvc').classList.toggle('q', !rv0);
  $('#demo').hidden = !st.demo;
  $('#stat').textContent = T('סכומים ב{cur} · היום {d}', { cur: T(CURS[st.settings.cur] || st.settings.cur), d: dHe(TODAY) });
  $('#foot').textContent = gs.on ? T('הנתונים שמורים בדפדפן הזה וב-Google Drive שלכם.') : window.moneyplanDesktop ? T('הנתונים שמורים במחשב הזה בלבד.') : T('הנתונים שמורים בדפדפן הזה, במכשיר הזה בלבד. שמור גיבוי בהגדרות כדי להעביר אותם או לשמור עותק.');
  $('#ver').textContent = T('Money Plan גרסה {v}', { v: '2.15.0' });
  const cur = $(`#tabs [data-go="${ui.view}"] [data-t]`); $('#ptitle').textContent = !st.accounts.length && ui.view === 'home' ? T('ברוכים הבאים') : cur ? cur.textContent : '';
  $('#foot').hidden = !st.accounts.length && ui.view === 'home'; document.body.classList.toggle('empty', !st.accounts.length);
  const V = { home: vHome, tx: vTx, add: vAdd, review: vReview, ops: vOps, goals: vGoals, budget: vBudget, subs: vSubs, cal: vCal, sum: vSum, accounts: vAccounts, planning: () => '' }[ui.view] || vHome;
  WI = 0; $('#view').innerHTML = V(); fxRender();
  if (ui.view === 'home' && ui.animated !== 'home') countUp(); ui.animated = ui.view;
  if (ui.view === 'planning') window.MPPlanningUI.mount({ st, today: TODAY, save, toast });
  if (ui.focus) { const el = document.getElementById(ui.focus); if (el) { el.focus(); if (el.setSelectionRange && el.type === 'search') el.setSelectionRange(el.value.length, el.value.length); } ui.focus = null; }
  if (window.MPAssistantUI) window.MPAssistantUI.mount({ st: () => st, today: () => TODAY, save, render, view: () => ui.view });
}
const go = v => { ui.view = v; render(); window.scrollTo(0, 0); };
let WI = 0; const WC = ['--c1', '--c2', '--c3', '--c5', '--c4'];
const win = (title, body, side) => `<section class="win" style="--w:var(${WC[WI++ % WC.length]})"><div class="wbar"><span>${title}</span>${side ? `<span>${side}</span>` : ''}</div><div class="wb">${body}</div></section>`;
const bk = rows => `<div class="bk">${rows.map(r => r ? `<span class="${r[2] || ''}">${r[0]}</span><span class="num ${r[2] || ''}">${r[1]}</span>` : '').join('')}</div>`;
const reasonsHtml = r => r && r.length ? `<ul class="reasons">${[...new Set(r)].map(x => `<li>${esc(x)}</li>`).join('')}</ul>` : '';
const EVT = { card_known: 'חיוב אשראי שנקלט', installment: 'תשלום צפוי', recurring: 'חוזר' };
const mnav = ym => `<div class="mnav"><button data-act="m-1" aria-label="${T('חודש קודם')}">${MP.lang === 'en' ? '‹' : '›'}</button><b>${mName(ym)}</b><button data-act="m+1" aria-label="${T('חודש הבא')}">${MP.lang === 'en' ? '›' : '‹'}</button></div>`;

/* ---------- home ---------- */
const qTag = s => s === 'full' ? '' : s === 'partial' ? `<span class="f warn">${T('נתונים חלקיים')}</span>` : `<span class="f gray">${T('חסרים נתונים')}</span>`;
const PIN = { salary: ['var(--good)', 'משכורת'], card: ['#3f6fd8', 'כרטיס אשראי'], mortgage: ['var(--warn)', 'משכנתא'] };
const pinOf = e => e.type === 'card_known' || e.type === 'installment' ? 'card' : e.cat === 'משכורת' ? 'salary' : /משכנת|mortgage/i.test(e.label) ? 'mortgage' : null;
/* forecast chart: SVG drawn from the forecast's own daily curve; the x axis is time, left to right */
function chartSvg(f, fake) {
  const W = 640, H = 230, pl = 8, pr = 64, pt = 18, pb = 28, pts = [[f.today, f.start], ...f.curve];
  const vals = pts.map(p => p[1]), lo = Math.min(...vals, 0 < Math.min(...vals) ? Math.min(...vals) * .9 : Math.min(...vals)), hi = Math.max(...vals), pad = (hi - lo) * .12 || 1;
  const y0 = lo - pad, y1 = hi + pad, X = i => pl + i / (pts.length - 1) * (W - pl - pr), Y = v => pt + (1 - (v - y0) / (y1 - y0)) * (H - pt - pb);
  const line = pts.map((p, i) => `${i ? 'L' : 'M'}${X(i).toFixed(1)},${Y(p[1]).toFixed(1)}`).join('');
  const area = `${line}L${X(pts.length - 1).toFixed(1)},${H - pb}L${X(0).toFixed(1)},${H - pb}Z`;
  const ticks = [y0 + (y1 - y0) * .15, (y0 + y1) / 2, y1 - (y1 - y0) * .15];
  const grid = ticks.map(v => `<line x1="${pl}" x2="${W - pr}" y1="${Y(v).toFixed(1)}" y2="${Y(v).toFixed(1)}" class="gl"/><text x="${W - pr + 8}" y="${(Y(v) + 4).toFixed(1)}" class="ax">${esc(fK(v))}</text>`).join('');
  const zero = y0 < 0 && y1 > 0 ? `<line x1="${pl}" x2="${W - pr}" y1="${Y(0).toFixed(1)}" y2="${Y(0).toFixed(1)}" class="zl"/>` : '';
  const idx = Object.fromEntries(pts.map((p, i) => [p[0], i]));
  const xl = [0, Math.round((pts.length - 1) / 2), pts.length - 1].map((i, k) => `<text x="${X(i).toFixed(1)}" y="${H - 8}" class="ax" text-anchor="${['start', 'middle', 'end'][k]}">${esc(dSh(pts[i][0]))}</text>`).join('');
  const seen = {}, pins = (f.events || []).map(e => ({ e, k: pinOf(e) })).filter(x => x.k && idx[x.e.date] !== undefined && !seen[x.k + x.e.date] && (seen[x.k + x.e.date] = 1))
    .map(({ e, k }) => { const i = idx[e.date]; return `<g class="pin"><line x1="${X(i).toFixed(1)}" x2="${X(i).toFixed(1)}" y1="${Y(pts[i][1]).toFixed(1)}" y2="${H - pb}" stroke="${PIN[k][0]}" class="pl"/><circle cx="${X(i).toFixed(1)}" cy="${Y(pts[i][1]).toFixed(1)}" r="4.5" fill="${PIN[k][0]}"/><title>${esc(dSh(e.date) + ' · ' + e.label + ' · ' + sgn(e.amount))}</title></g>`; }).join('');
  const mi = idx[f.minDate] !== undefined ? idx[f.minDate] : 0, mx = X(mi), my = Y(pts[mi][1]), tx = Math.min(Math.max(mx, pl + 70), W - pr - 70);
  const low = `<circle cx="${mx.toFixed(1)}" cy="${my.toFixed(1)}" r="5.5" class="lowp"/><text x="${tx.toFixed(1)}" y="${(my + 22 > H - pb ? my - 12 : my + 22).toFixed(1)}" text-anchor="middle" class="lowt">${esc(T('הנמוכה ביותר {a}', { a: f0(f.min) }))}</text>`;
  return `<svg class="chart" viewBox="0 0 ${W} ${H}" role="img" aria-label="${esc(fake ? T('תצוגה מקדימה של גרף') : T('גרף יתרה חזויה'))}"><defs><linearGradient id="ga${fake ? 'f' : ''}" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="var(--accent)" stop-opacity=".22"/><stop offset="1" stop-color="var(--accent)" stop-opacity="0"/></linearGradient></defs>${grid}${zero}<path d="${area}" fill="url(#ga${fake ? 'f' : ''})"/><path d="${line}" class="ln"/>${pins}${low}${xl}</svg>`;
}
const fK = v => { const a = Math.abs(v), s = v < 0 ? '−' : ''; return a >= 1e6 ? s + (a / 1e6).toFixed(1) + 'M' : a >= 1e4 ? s + Math.round(a / 1e3) + 'K' : a >= 1e3 ? s + (a / 1e3).toFixed(1) + 'K' : s + Math.round(a); };
const legend = f => { const ks = [...new Set((f.events || []).map(pinOf).filter(Boolean))]; return ks.length ? `<div class="leg">${ks.map(k => `<span><i class="sw" style="background:${PIN[k][0]}"></i>${T(PIN[k][1])}</span>`).join('')}<span><i class="sw lowsw"></i>${T('הנקודה הנמוכה')}</span></div>` : ''; };

function vLanding() {
  /* fictional, clearly labelled numbers for the preview only */
  const today = TODAY, curve = []; let b = 18400;
  for (let i = 1; i <= 30; i++) { const d = MP.addDays(today, i); b += i === 3 ? -3100 : i === 10 ? 11800 : i === 15 ? -4600 : -260; curve.push([d, b]); }
  const mn = curve.reduce((m, p) => p[1] < m[1] ? p : m, [today, 18400]);
  const fake = { today, start: 18400, curve, min: mn[1], minDate: mn[0], events: [{ date: curve[2][0], type: 'card_known', label: T('כרטיס אשראי'), amount: -3100 }, { date: curve[9][0], type: 'recurring', cat: 'משכורת', label: T('משכורת'), amount: 11800 }, { date: curve[14][0], type: 'recurring', cat: 'משכנתא והלוואות', label: T('משכנתא'), amount: -4600 }] };
  return `<div class="land">
    <section class="land-a">
      <p class="eyebrow">${T('תוכנית כסף')}</p>
      <h2 class="land-h">${T('כמה כסף באמת פנוי לכם?')}</h2>
      <p class="land-p">${T('ייבאו קובץ תנועות מהבנק או מחברת האשראי, ותראו תזרים, תחזית ל-30 ול-90 יום, שווי נקי ופעולות שחוסכות כסף.')}</p>
      <div class="land-cta"><button class="pri lg" data-go="add">${T('ייבוא קובץ ראשון')}</button><button data-go="accounts">${T('הוספת חשבון')}</button></div>
      <button class="link land-demo" data-act="demo">${T('התנסות עם משק בית לדוגמה')}</button>
      ${gsOn() && !gs.on ? `<div class="land-g"><button class="gbtn" data-act="gs-in">${G_ICON}${T('התחברות עם Google')}</button><span class="small">${T('כדי שהנתונים יישמרו ב-Google Drive שלכם ויהיו זמינים בכל מכשיר')}</span></div>` : ''}
      <p class="land-note">${gs.on ? T('הנתונים נשמרים במכשיר שלכם וב-Google Drive שלכם. אין לנו שרת.') : T('הכול נשמר רק במכשיר שלכם. שום נתון לא נשלח לשרת.')}</p>
    </section>
    <section class="land-b" aria-label="${T('תצוגה מקדימה עם נתונים פיקטיביים')}">
      <div class="pv">
        <span class="f acc pv-tag">${T('נתונים לדוגמה')}</span>
        <div class="hero hero-sm"><span class="hero-l">${T('פנוי להקצאה')}</span><b class="hero-v num">${f0(9650)}</b><span class="hero-s">${T('אחרי כרית של {a}', { a: f0(3000) })}</span></div>
        <div class="mets mets-sm"><div class="met"><span class="met-l">${T('יתרה חזויה בעוד 30 יום')}</span><b class="met-v num">${f0(b)}</b></div><div class="met"><span class="met-l">${T('שווי נקי')}</span><b class="met-v num">${f0(412300)}</b></div></div>
        <div class="pv-chart">${chartSvg(fake, true)}${legend(fake)}</div>
      </div>
    </section>
  </div>`;
}

/* ---------- smart home: "your week" and "what's new" ---------- */
const ICON = c => (MP.CAT_ICON && MP.CAT_ICON[c]) || '•';
const cic = (c, big) => `<span class="cic${big ? ' big' : ''}" style="--c:${colOf(c)}" aria-hidden="true">${ICON(c)}</span>`;
const INS_IC = { spike: '📈', priceUp: '⬆️', newSub: '🆕', dup: '⚠️', fees: '🏧', good: '🎉', big: '🔍', quick: '✅' };
function ring(pct, over) {
  const r = 52, c = 2 * Math.PI * r, p = Math.max(0, Math.min(1, pct));
  return `<svg class="ring" viewBox="0 0 120 120" aria-hidden="true"><circle cx="60" cy="60" r="${r}" class="ring-bg"/><circle cx="60" cy="60" r="${r}" class="ring-fg${over ? ' over' : ''}" stroke-dasharray="${(c * p).toFixed(1)} ${c.toFixed(1)}" transform="rotate(-90 60 60)"/></svg>`;
}
function weekCard() {
  const w = MP.week(st, TODAY);
  if (!w) return `<section class="panel week"><div class="ph"><h2>${T('השבוע שלך')}</h2></div><p class="small">${T('אחרי חודש אחד של תנועות נחשב כמה אפשר להוציא בכל שבוע על הוצאות שוטפות, כמו סופר, דלק, מסעדות וקניות.')}</p></section>`;
  const over = w.left < 0, pct = over ? 1 : w.allow > 0 ? w.left / w.allow : 0;
  const basis = w.basis === 'budget' ? T('לפי התקציב שקבעתם להוצאות השוטפות: {a} לחודש.', { a: f0(w.budget) }) : T('לפי ממוצע ההוצאות השוטפות ב-{n} החודשים האחרונים: {a} לחודש.', { n: w.months, a: f0(w.budget) });
  return `<section class="panel week">
    <div class="ph"><div><h2>${T('השבוע שלך')}</h2><p class="small">${T('{a} עד {b}', { a: dSh(w.weekStart), b: dSh(w.weekEnd) })}</p></div></div>
    <div class="week-b">${ring(pct, over)}<div class="week-n"><span class="small">${over ? T('חרגתם השבוע ב-') : T('נשאר להוציא השבוע')}</span><b class="num cu ${over ? 'neg' : ''}" data-v="${Math.round(Math.abs(w.left))}">${f0(Math.abs(w.left))}</b><span class="small">${T('הוצאתם {s} מתוך {a}', { s: f0(w.spent), a: f0(w.allow) })}</span></div></div>
    ${w.top.length ? `<ul class="week-top">${w.top.map(x => `<li>${cic(x.cat)}<span>${esc(L(x.cat))}</span><span class="num">${f0(x.amount)}</span></li>`).join('')}</ul>` : ''}
    <p class="small">${over ? T('כדי לסגור את החודש בתקציב, נסו להוריד קצב בימים הקרובים.') : w.daysLeftWeek > 1 ? T('בערך {a} ליום עד סוף השבוע.', { a: f0(w.left / w.daysLeftWeek) }) : T('היום היום האחרון של השבוע.')}</p>
    <details class="how"><summary>${T('איך זה חושב?')}</summary><p class="small">${basis} ${T('הוצאות שוטפות הן כל מה שלא קבוע: לא שכירות, משכנתא, חשבונות, ביטוחים, מנויים וחיובים חוזרים. מה שנשאר לחודש מתחלק שווה בין השבועות שנותרו.')}</p>${w.stale ? `<p class="small reasons">${T('התנועות האחרונות שנקלטו הן מ-{d}. ייבאו קבצים חדשים כדי שהמספר יהיה מדויק.', { d: dHe(w.latest) })}</p>` : ''}</details>
  </section>`;
}
function newsPanel() {
  const I = MP.insights(st, TODAY), q = MP.quickList(st, TODAY).length, items = I.items.slice(0, 5);
  const row = (ic, tone, title, text, acts) => `<li class="ins ${tone}"><span class="ins-ic" aria-hidden="true">${ic}</span><div class="ins-b"><b>${title}</b><p class="small">${text}</p></div><div class="ins-a">${acts}</div></li>`;
  const list = [
    q ? row(INS_IC.quick, 'info', esc(T('{n} תנועות חדשות לאישור מהיר', { n: q })), esc(T('בדקו שהקטגוריה נכונה בלחיצה אחת. כל תיקון נזכר לפעם הבאה.')), `<button class="sm pri" data-go="review">${T('לאישור')}</button>`) : '',
    ...items.map(x => row(INS_IC[x.type] || '•', x.tone, esc(x.title), esc(x.text), `${x.go ? `<button class="sm" data-go="${esc(x.go)}">${T('לפרטים')}</button>` : ''}<button class="x" data-ins="${esc(x.id)}" aria-label="${T('הסתרה')}" title="${T('הסתרה')}">✕</button>`))
  ].join('');
  return `<section class="panel news"><div class="ph"><div><h2>${T('מה חדש')}</h2><p class="small">${I.latest ? T('לפי התנועות עד {d}', { d: dHe(I.latest) }) : ''}</p></div>${I.items.length > 5 ? `<span class="f gray">${T('עוד {n}', { n: I.items.length - 5 })}</span>` : ''}</div>
    ${list ? `<ul class="insl">${list}</ul>` : `<p class="small">${T('הכול נראה רגיל. כשתהיה חריגה, התייקרות או חיוב כפול, זה יופיע כאן.')}</p>`}</section>`;
}
/* the main numbers count up once when the home screen opens */
function countUp() {
  if (window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  for (const el of $$('#view .cu[data-v]')) {
    const to = +el.dataset.v, t0 = performance.now(), dur = 700; if (!(to > 0)) continue;
    const step = now => { const k = Math.min(1, (now - t0) / dur), e = 1 - Math.pow(1 - k, 3); el.textContent = f0(to * e); if (k < 1) requestAnimationFrame(step); };
    requestAnimationFrame(step);
  }
}

/* ---------- quick check: one new transaction at a time, confirm or fix the category with a tap ---------- */
function quickPanel() {
  const list = MP.quickList(st, TODAY), skip = ui.qskip || [], rest = list.filter(t => !skip.includes(t.id));
  if (!list.length) return '';
  const t = rest[0];
  const head = `<div class="ph"><div><h2>${T('סקירה מהירה')}</h2><p class="small">${T('{n} תנועות חדשות. אשרו את הקטגוריה או בחרו אחרת, וכל תיקון יחול גם על תנועות דומות מעכשיו.', { n: list.length })}</p></div><button class="sm" data-qall="1">${T('הכול נכון ({n})', { n: list.length })}</button></div>`;
  if (!t) return `<section class="panel qr">${head}<p class="small">${T('דילגתם על כל התנועות.')} <button class="link" data-qreset="1">${T('להתחיל שוב')}</button></p></section>`;
  const inc = t.amount > 0 && t.kind !== 'refund';
  const chips = MP.catChoices(st, t, 9).map(c => `<button class="chip${c === t.cat ? ' on' : ''}" data-qc="${esc(t.id)}|${esc(c)}" style="--c:${colOf(c)}">${cic(c)}${esc(L(c))}</button>`).join('');
  const all = (inc ? MP.CAT_IN : MP.CAT_OUT).map(c => `<option value="${esc(c)}"${c === t.cat ? ' selected' : ''}>${esc(L(c))}</option>`).join('');
  return `<section class="panel qr">${head}
    <div class="qcard">${cic(t.cat, true)}<div class="qd"><b>${esc(t.desc)}</b><span class="small">${dHe(t.date)} · ${esc(accName(t.acc))}${t.details ? ' · ' + esc(t.details) : ''}</span></div><b class="qa num ${inc ? 'pos' : ''}">${inc ? '+' : '−'}${esc(fc(Math.abs(t.amount), t.cur))}</b></div>
    <p class="qq">${T('זיהינו: {c}. נכון?', { c: `<b>${esc(L(t.cat))}</b>` })}</p>
    <div class="qchips">${chips}<label class="qmore"><span class="sr">${T('קטגוריה אחרת')}</span><select data-qsel="${esc(t.id)}"><option value="">${T('אחר…')}</option>${all}</select></label></div>
    <div class="acts"><button class="pri" data-qok="${esc(t.id)}">✓ ${T('נכון, הבא')}</button><button data-qskip="${esc(t.id)}">${T('דילוג')}</button><span class="small qpos">${T('{i} מתוך {n}', { i: list.length - rest.length + 1, n: list.length })}</span></div>
  </section>`;
}
/* change a category and teach the rule for similar names; the toast can take it back to this one transaction only */
function learnCat(id, cat) {
  const t = st.txns.find(x => x.id === id); if (!t) return;
  const key = (t.amount > 0 && t.kind !== 'refund' ? 'in' : 'out') + '|' + MP.seriesKey(t.desc), had = Object.prototype.hasOwnProperty.call(st.rules, key), prevRule = st.rules[key];
  const others = st.txns.filter(x => x !== t && MP.seriesKey(x.desc) === MP.seriesKey(t.desc) && Math.sign(x.amount) === Math.sign(t.amount)).map(x => [x, x.cat, x.catUser]);
  MP.setCategory(st, id, cat, true); t.ok = true; save(); render();
  const n = others.length;
  toast(n ? T('עודכן ל"{c}", גם ל-{n} תנועות דומות ולתנועות עתידיות.', { c: L(cat), n }) : T('עודכן ל"{c}". גם תנועות עתידיות מכאן יסווגו כך.', { c: L(cat) }), T('רק לתנועה הזו'), () => {
    if (had) st.rules[key] = prevRule; else delete st.rules[key];
    for (const [x, c, u] of others) { x.cat = c; if (u) x.catUser = true; else delete x.catUser; }
    MP.setCategory(st, id, cat, false); save(); render();
  });
}

function vHome() {
  if (!st.accounts.length) return vLanding();
  const h = MP.home(st, TODAY), R = ui.range === 90 ? 90 : 30, F = R === 90 ? h.f90 : h.f30;
  const fl = h.flow, evOut = -fl.events.filter(e => e.amount < 0).reduce((s, e) => s + e.amount, 0), vr = fl.variable ? fl.variable.total : 0;
  const how = (inner, reasons) => `<details class="how"><summary>${T('איך זה חושב?')}</summary>${inner}${reasonsHtml(reasons)}</details>`;
  const flowHow = bk([
    [T('נכנס לחשבונות עד היום'), sgn(fl.actualIn), 'pos'], [T('יצא מהחשבונות עד היום'), sgn(-fl.actualOut), 'neg'],
    [T('צפוי להיכנס עד סוף החודש'), sgn(fl.expIn), 'pos'], [T('צפוי לצאת: חיובים ידועים, חוזרים ותשלומים'), sgn(-evOut), 'neg'],
    vr ? [T('הוצאות שוטפות משוערות עד סוף החודש'), sgn(-vr), 'neg'] : null, [T('תזרים צפוי לחודש'), sgn(fl.net), 't']
  ]) + `<p class="small" style="margin-top:6px">${T('רק חשבונות עו"ש ומזומן. העברות בין החשבונות שלכם לא נספרות.')}</p>`;
  const fHow = f => bk([
    [T('יתרה היום בעו"ש ובמזומן'), f2(f.start)],
    ...groupEvents(f.events).map(e => [esc(e.label), sgn(e.amount), e.amount < 0 ? 'neg' : 'pos']),
    f.variable ? [T('הוצאות שוטפות משוערות (ממוצע {n} חודשים: {avg} לחודש)', { n: f.variable.months.length, avg: f0(f.variable.avg) }), sgn(-f.variable.total), 'neg'] : null,
    [T('יתרה צפויה ב-{d}', { d: dHe(f.end) }), f2(f.endBalance), 't'],
    [T('הנקודה הנמוכה בדרך ({d})', { d: dHe(f.minDate) }), f2(f.min), 'q']
  ]);
  const av = h.avail, avHow = bk([[T('היתרה הנמוכה הצפויה ב-30 הימים הקרובים ({d})', { d: dHe(av.minDate) }), f2(av.min)], [T('פחות כרית ביטחון (בהגדרות)'), sgn(-av.buffer)], [T('פנוי להקצאה'), f0(av.value), 't']]) + `<p class="small" style="margin-top:6px">${T('זה הסכום שאפשר להעביר לחיסכון, להשקעה או לסגירת חוב בלי לרדת מתחת לכרית בחודש הקרוב.')}</p>`;
  const w = h.worth, wHow = bk([...w.items.map(i => [`${esc(i.acc.name)} <span class="q">(${L(MP.ACC_TYPES[i.acc.type])})</span>`, i.value === null ? T('חסרה יתרה') : sgn(i.value), i.value === null ? 'q' : i.value < 0 ? 'neg' : '']), [T('שווי נקי'), f0(w.total), 't']]);
  const hero = `<section class="hero">
    <div class="hero-main"><div class="hero-top"><span class="hero-l">${T('פנוי להקצאה')}</span>${qTag(av.status)}</div>
      <b class="hero-v num cu" data-v="${av.value === null ? '' : Math.round(av.value)}">${av.value === null ? '—' : f0(av.value)}</b>
      <p class="hero-s">${av.value === null ? T('צריך יתרת עו"ש') : av.buffer ? T('אחרי כרית ביטחון של {a}. זה הסכום שאפשר להעביר לחיסכון, להשקעה או לסגירת חוב בלי לרדת מתחת לכרית בחודש הקרוב.', { a: f0(av.buffer) }) : T('לא הוגדרה כרית ביטחון. אפשר להגדיר אותה בהגדרות.')}</p>
      ${how(avHow, av.reasons)}</div>
    ${av.value === null ? '' : `<dl class="hero-facts"><div><dt>${T('היתרה הנמוכה ב-30 יום')}</dt><dd class="num">${f0(av.min)}</dd></div><div><dt>${T('כרית ביטחון')}</dt><dd class="num">${f0(av.buffer || 0)}</dd></div></dl>`}
  </section>`;
  const met = (title, val, status, sub, inner, reasons) => `<div class="met${status === 'na' ? ' na' : ''}"><div class="met-top"><span class="met-l">${title}</span>${qTag(status)}</div><b class="met-v num">${val}</b>${sub ? `<span class="met-s">${sub}</span>` : ''}${how(inner, reasons)}</div>`;
  const mets = `<section class="mets">
    ${met(T('תזרים {m}', { m: mName(TODAY.slice(0, 7)) }), sgn0(fl.net), fl.status, T('נכנס {a} · יצא {b} עד היום', { a: f0(fl.actualIn), b: f0(fl.actualOut) }), flowHow, fl.reasons)}
    ${met(T('יתרה חזויה בעוד 30 יום'), h.f30.hasBalance ? f0(h.f30.endBalance) : '—', h.f30.status, h.f30.hasBalance ? T('היום {a} · נמוכה ביותר {b}', { a: f0(h.f30.start), b: f0(h.f30.min) }) : T('הזינו יתרה לחשבון העו"ש'), fHow(h.f30), h.f30.reasons)}
    ${met(T('יתרה חזויה בעוד 90 יום'), h.f90.hasBalance ? f0(h.f90.endBalance) : '—', h.f90.status, h.f90.hasBalance ? T('נמוכה ביותר {a} ב-{d}', { a: f0(h.f90.min), d: dSh(h.f90.minDate) }) : '', fHow(h.f90), h.f90.reasons)}
    ${met(T('שווי נקי'), w.status === 'na' ? '—' : f0(w.total), w.status, T('נכסים פחות חובות'), wHow, w.reasons)}
  </section>`;
  const att = [];
  if (h.reviews) att.push(`<div class="alert"><span class="dot" style="background:var(--warn)"></span><div class="body"><b>${T('{n} תנועות ממתינות לבדיקה', { n: h.reviews })}</b> <span class="small">${T('התאמות שהמערכת לא בטוחה בהן. עד שתאשרו, המדדים מסומנים כחלקיים.')}</span></div><button class="sm" data-go="review">${T('לבדיקה')}</button></div>`);
  const miss = MP.missingFx(st); if (miss.length) att.push(`<div class="alert"><span class="dot" style="background:var(--bad)"></span><div class="body"><b>${T('חסר שער המרה ל-{c}', { c: esc(miss.join(', ')) })}</b> <span class="small">${T('עד שתזינו שער, הסכומים נספרים כאילו הם בשקלים.')}</span></div><button class="sm" data-act="settings">${T('הגדרות')}</button></div>`);
  const pm = MP.addM(TODAY.slice(0, 7), -1);
  if (+TODAY.slice(8) <= 10 && MP.monthSummary(st, pm).has) att.push(`<div class="alert"><span class="dot" style="background:var(--accent)"></span><div class="body"><b>${T('סיכום {m} מוכן', { m: mName(pm) })}</b> <span class="small">${T('כמה נכנס, כמה יצא ומה השתנה, במבט אחד.')}</span></div><button class="sm" data-act="sum-prev">${T('לסיכום')}</button></div>`);
  const rises = MP.subscriptions(st, TODAY).rises;
  if (rises.length) att.push(`<div class="alert"><span class="dot" style="background:var(--warn)"></span><div class="body"><b>${rises.length === 1 ? T('"{n}" התייקר ב-{p}%', { n: esc(rises[0].desc), p: rises[0].rise.pct }) : T('{n} חיובים קבועים התייקרו', { n: rises.length })}</b> <span class="small">${rises.length === 1 ? T('מ-{a} ל-{b} בחודש. אולי כדאי להתקשר ולבקש את המחיר הקודם.', { a: f2(rises[0].rise.from), b: f2(rises[0].rise.to) }) : T('למשל "{d}". כדאי לבדוק.', { d: esc(rises[0].desc) })}</span></div><button class="sm" data-go="subs">${T('לבדיקה')}</button></div>`);
  const o = MP.opportunities(st, TODAY), top = o.ops.filter(x => x.status === 'open').slice(0, 3);
  const opsHtml = top.length ? `<ul class="opl">${top.map(x => `<li><b>${esc(x.title)}</b><span class="opl-v">${x.monthly ? `<span class="num">≈ ${f0(x.monthly)}</span> ${T('בחודש')} <span class="f gray">${T('אומדן')}</span>` : ''}</span><button class="link" data-go="ops">${T('לבדיקה')}</button></li>`).join('')}</ul>
    ${o.totals.potential ? `<p class="small">${T('סך הכול עד {m} בחודש, לפי אומדן.', { m: f0(o.totals.potential) })}</p>` : ''}<button class="sm" data-go="ops">${T('לכל ההזדמנויות')}</button>`
    : `<p class="small">${T('עוד לא נמצאו הזדמנויות. ייבאו לפחות חודשיים של תנועות מהבנק ומחברת האשראי.')}</p>`;
  const seg = `<div class="seg" role="group" aria-label="${T('טווח התחזית')}"><button data-act="rng" data-n="30" aria-pressed="${R === 30}">${T('30 יום')}</button><button data-act="rng" data-n="90" aria-pressed="${R === 90}">${T('90 יום')}</button></div>`;
  const chart = F.hasBalance ? `${chartSvg(F)}${legend(F)}` : `<p class="small empty-chart">${T('הזינו יתרה לחשבון העו"ש כדי לראות את הגרף.')}</p>`;
  const curve = Object.fromEntries(F.curve);
  const evRows = F.events.slice().sort((a, b) => a.date < b.date ? -1 : 1).map(e => `<tr><td class="num">${dSh(e.date)}</td><td>${esc(e.label)} <span class="f gray">${T(EVT[e.type] || '')}</span></td><td class="num ${e.amount < 0 ? 'neg' : 'pos'}">${sgn(e.amount)}</td><td class="num">${F.hasBalance ? f0(curve[e.date]) : '—'}</td></tr>`).join('') || `<tr><td colspan="4" class="empty">${T('אין עדיין חיובים או הכנסות צפויים. ייבאו כמה חודשים של תנועות.')}</td></tr>`;
  const evNote = T('חיובים והכנסות צפויים לפי מה שכבר נקלט, הוראות קבע ותנועות חוזרות, ותשלומים שנותרו. היתרה כוללת גם הוצאות שוטפות משוערות') + (F.variable ? T(' של כ-{a} בחודש', { a: f0(F.variable.avg) }) : '') + '.';
  return `<div class="dash">
    ${hero}<div class="smart">${weekCard()}${newsPanel()}</div>${mets}${att.length ? `<div class="alerts">${att.join('')}</div>` : ''}
    <div class="dgrid">
      <section class="panel"><div class="ph"><div><h2>${T('יתרה חזויה')}</h2><p class="small">${F.hasBalance ? T('הנמוכה ביותר {a} ב-{d} · בסוף התקופה {b}', { a: f0(F.min), d: dSh(F.minDate), b: f0(F.endBalance) }) : ''}</p></div>${seg}</div>${chart}
        <details class="fdet"><summary>${T('פירוט התחזית')} <span class="small">(${T('{n} שורות', { n: F.events.length })})</span></summary><p class="small" style="margin:8px 0">${evNote}</p><div class="scroll"><table><thead><tr><th>${T('תאריך')}</th><th>${T('מה')}</th><th class="num">${T('סכום')}</th><th class="num">${T('יתרה צפויה')}</th></tr></thead><tbody>${evRows}</tbody></table></div></details>
      </section>
      <div class="stack16"><section class="panel"><div class="ph"><h2>${T('הזדמנויות לחיסכון')}</h2></div>${opsHtml}</section>${homeGoals()}</div>
    </div>
  </div>`;
}
function groupEvents(events) {
  const g = {};
  for (const e of events) { const k = e.type === 'installment' ? e.desc + T(': תשלומים') : e.label; (g[k] = g[k] || { label: k, amount: 0, n: 0 }); g[k].amount += e.amount; g[k].n++; }
  return Object.values(g).map(x => ({ ...x, label: x.n > 1 ? T('{label} ({n} פעמים)', { label: x.label, n: x.n }) : x.label }));
}

/* ---------- transactions ---------- */
const KIND_TAG = {
  transfer: ['gray', 'העברה בין החשבונות שלך · לא נספר'],
  card_payment: ['gray', 'חיוב כרטיס · הפירוט נספר בנפרד'],
  saving: ['ok', 'הועבר לחיסכון'],
  refund: ['ok', 'זיכוי'],
  card_nodetail: ['warn', 'חיוב אשראי ללא פירוט']
};
function catSelect(id, cat, income) {
  const list = income ? MP.CAT_IN : [...MP.CAT_OUT, MP.CAT_NODETAIL], all = list.includes(cat) ? list : [cat, ...list];
  return `<select data-cat="${esc(id)}" class="catsel" style="--c:${colOf(cat)}" aria-label="${T('קטגוריה')}">${all.map(c => `<option value="${esc(c)}"${c === cat ? ' selected' : ''}>${esc(L(c))}</option>`).join('')}</select>`;
}
function txRow(l, opts = {}) {
  const t = l.t, tags = [];
  if (l.kind === 'plan') tags.push(`<span class="f acc">${T('{n} תשלומים × {a}', { n: l.plan.n, a: esc(fc(l.plan.monthly, l.cur)) })}</span> <button class="link" data-plan="${esc(l.id)}">${T('לוח תשלומים')}</button>`);
  if (t) {
    if (KIND_TAG[t.kind]) tags.push(`<span class="f ${KIND_TAG[t.kind][0]}">${T(KIND_TAG[t.kind][1])}</span>`);
    if (t.kind === 'card_payment') tags.push(`<button class="link" data-bill="${esc(t.id)}">${T('פירוט ({n})', { n: t.link.ids.length })}</button>`);
    if (t.inst) tags.push(`<span class="f acc">${T('תשלום {k} מתוך {n}', { k: t.inst.k, n: t.inst.n })}</span>${opts.budget ? ` <span class="f gray">${T('נספר כעסקה אחת בחודש הרכישה')}</span>` : ''} <button class="link" data-plan="${esc(t.plan)}">${T('לוח תשלומים')}</button>`);
    if (t.series) tags.push(`<span class="f gray">${T('חוזר')}</span>`);
    if (t.origCur) tags.push(`<span class="f gray">${T('מקור: {a}', { a: esc(fc(t.origAmount, t.origCur)) })}</span>`);
    if (t.chargeDate && !opts.cash) tags.push(`<span class="f gray">${T('חיוב: {d}', { d: dSh(t.chargeDate) })}${t.chargeEst ? T(' (משוער)') : ''}</span>`);
    if (t.review) tags.push(`<button class="link" data-go="review">${T('לבדיקה')}</button>`);
  }
  if (l.expected) tags.push(`<span class="f warn">${T('צפוי')}</span>`);
  const inc = l.amount > 0 && (!t || t.kind !== 'refund');
  const canCat = !l.expected && !l.excluded || (t && t.kind === 'installment');
  const amt = l.cur && l.cur !== st.settings.cur ? `${esc(fc(Math.abs(l.amount), l.cur))}<div class="small">≈ ${esc(f2(Math.abs(MP.toMain(st, l.amount, l.cur))))}</div>` : esc(f2(Math.abs(l.amount)));
  return `<tr class="${l.excluded || l.expected ? 'ex' : ''}"><td class="num">${dHe(l.date)}</td><td><div class="txd">${l.cat && !l.expected ? cic(l.cat) : ''}<div>${esc(l.desc)}<div class="tags">${tags.join(' ')}</div></div></div></td><td class="small">${esc(l.acc ? accName(l.acc) : '')}</td><td>${canCat ? catSelect(l.id, l.cat, inc) : `<span class="small">${esc(l.catLabel || L(l.cat || ''))}</span>`}</td><td class="num ${l.amount > 0 ? 'pos' : ''}">${l.amount > 0 ? '+' : '−'}${amt}</td><td>${l.expected ? '' : `<button class="sm" data-del="${esc(l.id)}">${T('מחק')}</button>`}</td></tr>`;
}
function vTx() {
  const ym = ui.ym, q = ui.q.trim().toLowerCase();
  let lines, head;
  if (ui.txMode === 'budget') {
    const v = MP.budgetView(st, ym); lines = v.lines;
    head = `<div class="row" style="gap:16px;margin-bottom:10px"><span>${T('הכנסות')} <b class="num pos">${f0(v.inc)}</b></span><span>${T('הוצאות')} <b class="num">${f0(v.exp)}</b></span><span>${T('נשאר')} <b class="num ${v.net < 0 ? 'neg' : ''}">${f0(v.net)}</b></span>${v.saved ? `<span>${T('הועבר לחיסכון')} <b class="num pos">${f0(v.saved)}</b></span>` : ''}</div><p class="small" style="margin-bottom:8px">${T('לפי מועד העסקה. קנייה בתשלומים מופיעה פעם אחת במלוא הסכום. חיובי כרטיס בבנק והעברות בין החשבונות שלך מוצגים באפור ולא נספרים.')}</p>`;
  } else {
    const A = Object.fromEntries(st.accounts.map(a => [a.id, a]));
    lines = st.txns.filter(t => ['bank', 'cash'].includes((A[t.acc] || {}).type) && t.date.startsWith(ym)).map(t => ({ id: t.id, date: t.date, desc: t.desc, cat: t.cat, amount: t.amount, cur: t.cur, kind: t.kind, acc: t.acc, t, excluded: t.kind === 'transfer' }));
    if (ym >= TODAY.slice(0, 7)) {
      const end = MP.monthEnd(ym), f = MP.forecast(st, TODAY, Math.max(0, MP.diffDays(TODAY, end)));
      for (const e of f.events) if (e.date.startsWith(ym)) lines.push({ id: 'e' + e.date + e.label, date: e.date, desc: e.label, catLabel: T(EVT[e.type] || ''), amount: e.amount, cur: st.settings.cur, expected: true });
      if (f.variable && ym === TODAY.slice(0, 7)) lines.push({ id: 'var', date: end, desc: T('הוצאות שוטפות משוערות עד סוף החודש'), catLabel: T('הערכה'), amount: -f.variable.total, cur: st.settings.cur, expected: true });
    }
    lines.sort((a, b) => b.date.localeCompare(a.date));
    const real = lines.filter(l => !l.expected && !l.excluded), inn = real.filter(l => l.amount > 0).reduce((s, l) => s + MP.toMain(st, l.amount, l.cur), 0), out = -real.filter(l => l.amount < 0).reduce((s, l) => s + MP.toMain(st, l.amount, l.cur), 0);
    head = `<div class="row" style="gap:16px;margin-bottom:10px"><span>${T('נכנס')} <b class="num pos">${f0(inn)}</b></span><span>${T('יצא')} <b class="num">${f0(out)}</b></span><span>${T('נטו')} <b class="num ${inn - out < 0 ? 'neg' : ''}">${f0(inn - out)}</b></span></div><p class="small" style="margin-bottom:8px">${T('לפי מועד החיוב בחשבונות העו"ש. חיוב כרטיס מופיע כאן כשורה אחת (לחצו "פירוט"), ותשלומים עתידיים מופיעים כ"צפוי".')}</p>`;
  }
  if (ui.accF) lines = lines.filter(l => l.acc === ui.accF);
  if (q) lines = lines.filter(l => (l.desc + ' ' + (l.cat || '') + ' ' + L(l.cat || '') + ' ' + (l.t && l.t.details || '')).toLowerCase().includes(q));
  const ctrl = `<div class="row" style="justify-content:space-between;margin-bottom:12px">${mnav(ym)}
    <div class="seg" role="group" aria-label="${T('תצוגה')}"><button data-mode="budget" aria-pressed="${ui.txMode === 'budget'}">${T('תצוגת תקציב')}</button><button data-mode="cash" aria-pressed="${ui.txMode === 'cash'}">${T('תצוגת תזרים')}</button></div>
    <label style="flex:0 1 13em"><span class="sr">${T('חשבון')}</span><select id="accF"><option value="">${T('כל החשבונות')}</option>${st.accounts.map(a => `<option value="${esc(a.id)}"${a.id === ui.accF ? ' selected' : ''}>${esc(a.name)}</option>`).join('')}</select></label>
    <label style="flex:0 1 14em"><span class="sr">${T('חיפוש')}</span><input id="q" type="search" placeholder="${T('חיפוש תנועות')}" value="${esc(ui.q)}"></label></div>`;
  return win(T('תנועות'), ctrl + head + `<div class="scroll"><table class="stack"><thead><tr><th>${T('תאריך')}</th><th>${T('תיאור')}</th><th>${T('חשבון')}</th><th>${T('קטגוריה')}</th><th class="num">${T('סכום')}</th><th></th></tr></thead><tbody>${lines.map(l => txRow(l, { budget: ui.txMode === 'budget', cash: ui.txMode === 'cash' })).join('') || `<tr><td colspan="6" class="empty">${q ? T('אין תוצאות.') : T('אין תנועות בחודש הזה.')}</td></tr>`}</tbody></table></div>`, T('{n} שורות', { n: lines.length }));
}
function planModal(id) {
  const p = (st._plans || []).find(x => x.id === id); if (!p) return;
  const rows = [...Array(p.n)].map((_, i) => { const k = i + 1, r = p.rows[k], d = r ? r.chargeDate || r.date : p.chargeOf(k); return `<tr><td>${k}</td><td class="num">${dHe(d)}</td><td class="num">${esc(fc(r ? -r.amount : p.monthly, p.cur))}</td><td>${r ? `<span class="f ok">${T('נקלט')}</span>` : d <= TODAY ? `<span class="f gray">${T('לא נקלט')}</span>` : `<span class="f warn">${T('צפוי')}</span>`}</td></tr>`; }).join('');
  openModal(`<h2>${esc(p.desc)}</h2><p class="small">${T('קנייה ב-{d} ב"{acc}": {total} ב-{n} תשלומים. בתקציב היא נספרת פעם אחת בחודש הרכישה, ובתזרים כל תשלום נספר בחודש שבו הוא יורד.', { d: dHe(p.date), acc: esc(accName(p.acc)), total: esc(fc(p.total, p.cur)), n: p.n })}</p>
    <div class="scroll" style="margin-top:12px"><table><thead><tr><th>${T('תשלום')}</th><th>${T('מועד חיוב')}</th><th class="num">${T('סכום')}</th><th>${T('מצב')}</th></tr></thead><tbody>${rows}</tbody></table></div><div class="row" style="margin-top:14px"><button data-act="close">${T('סגירה')}</button></div>`);
}
function billModal(id) {
  const t = st.txns.find(x => x.id === id); if (!t || !t.link) return;
  const rows = t.link.ids.map(i => st.txns.find(x => x.id === i)).filter(Boolean).sort((a, b) => a.date.localeCompare(b.date));
  openModal(`<h2>${T('פירוט החיוב: {desc}', { desc: esc(t.desc) })}</h2><p class="small">${T('{d} מ"{acc}": {a}. סכום הפירוט ב"{card}": {s}', { d: dHe(t.date), acc: esc(accName(t.acc)), a: esc(f2(-t.amount)), card: esc(accName(t.link.card)), s: esc(f2(t.link.sum)) })}${t.link.diff > 0 ? ` <span class="f warn">${T('הפרש {a}', { a: esc(f2(t.link.diff)) })}</span>` : ` <span class="f ok">${T('תואם')}</span>`}</p>
    <div class="scroll" style="margin-top:12px"><table><thead><tr><th>${T('תאריך עסקה')}</th><th>${T('בית עסק')}</th><th class="num">${T('סכום')}</th></tr></thead><tbody>${rows.map(r => `<tr><td class="num">${dHe(r.date)}</td><td>${esc(r.desc)}${r.inst ? ` <span class="f acc">${r.inst.k}/${r.inst.n}</span>` : ''}</td><td class="num">${esc(sgn(r.amount))}</td></tr>`).join('')}</tbody></table></div><div class="row" style="margin-top:14px"><button data-act="close">${T('סגירה')}</button></div>`);
}

/* ---------- import and manual entry ---------- */
const typeName = k => L(MP.ACC_TYPES[k]);
function vAdd() {
  const accOpts = sel => st.accounts.map(a => `<option value="${esc(a.id)}"${a.id === sel ? ' selected' : ''}>${esc(a.name)} (${typeName(a.type)})</option>`).join('');
  let imp;
  if (ui.bud) imp = srcBar() + budImp();
  else if (!ui.imp) imp = `<label class="drop" id="drop"><input id="file" type="file" multiple accept=".csv,.tsv,.txt,.xlsx,.xlsm,text/csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"><span class="drop-ic" aria-hidden="true">⇪</span><b>${T('גררו לכאן את כל הקבצים יחד')}</b><span class="small">${T('קובצי הבנק וכרטיסי האשראי, CSV או Excel, כמה שרוצים בבת אחת. האתר מזהה לבד לאיזה חשבון שייך כל קובץ ומייבא אותו, ושואל רק כשמשהו לא ברור.')}</span><span class="small">${T('אפשר גם קובץ תקציב שכבר בניתם ב-Excel, עם קטגוריות וסכומים.')}</span></label>`;
  if (!ui.imp && !ui.bud) { if (BANK) imp += `<p class="small" style="margin-top:8px">${T('אפשר גם לחבר את הבנק או כרטיס האשראי, והתנועות יורדות לבד.')} <button class="sm" data-go="accounts">${T('חיבור אוטומטי לבנק')}</button></p>`; }
  else if (ui.imp) {
    const I = ui.imp, m = I.map, an = I.an, r = MP.buildRows(an, m), F = k => L(MP.FIELDS[k]);
    const col = (k, none = true) => `<select data-map="${k}">${none ? `<option value="-1">${T('— ללא —')}</option>` : ''}${an.names.map((c, i) => `<option value="${i}"${m[k] === i ? ' selected' : ''}>${esc(c)}</option>`).join('')}</select>`;
    const opt = (k, v, label) => `<option value="${v}"${m[k] === v ? ' selected' : ''}>${T(label)}</option>`;
    const ds = r.rows.map(x => x.date).sort();
    imp = srcBar() + `${ui.queue ? `<p class="f warn" style="white-space:normal;margin-bottom:8px">${T('את הקובץ הזה לא הצלחנו לשייך לבד. בחרו חשבון ובדקו את העמודות, ומעכשיו קבצים כמוהו ייובאו אוטומטית.')}</p>` : ''}<p><b>${esc(I.file)}</b> · ${T('{n} שורות נתונים', { n: an.body.length })}</p>
      <div class="fm" style="margin-top:10px">
        <label>${T('לאיזה חשבון?')}<select id="impAcc">${accOpts(I.acc)}<option value="__new"${I.acc === '__new' ? ' selected' : ''}>${T('+ חשבון חדש')}</option></select></label>
        ${I.acc === '__new' ? `<label>${T('שם החשבון')}<input id="naName" value="${esc(I.naName)}"></label><label>${T('סוג')}<select id="naType">${['bank', 'card', 'cash', 'savings'].map(k => `<option value="${k}"${k === I.naType ? ' selected' : ''}>${typeName(k)}</option>`).join('')}</select></label>` : ''}
      </div>
      <h3>${T('התאמת עמודות')}</h3><p class="small">${T('בדקו שכל שדה מצביע על העמודה הנכונה. התצוגה המקדימה למטה מתעדכנת מיד.')}</p>
      <div class="fm" style="margin-top:8px">
        <label>${F('date')}${col('date', false)}</label>
        <label>${F('desc')}${col('desc')}</label>
        <label>${T('הסכומים מופיעים ב')}<select data-map="mode">${opt('mode', 'one', 'עמודה אחת')}${opt('mode', 'two', 'עמודות חובה וזכות נפרדות')}</select></label>
        ${m.mode === 'one' ? `<label>${F('amount')}${col('amount', false)}</label><label>${T('איך לקרוא את הסימן')}<select data-map="sign">${opt('sign', 'minus', 'מינוס = יוצא (עו"ש)')}${opt('sign', 'plusout', 'חיובי = חיוב, מינוס = זיכוי (אשראי)')}${opt('sign', 'allout', 'כל השורות יוצאות')}${opt('sign', 'allin', 'כל השורות נכנסות')}</select></label>` : `<label>${F('debit')}${col('debit')}</label><label>${F('credit')}${col('credit')}</label>`}
        <label>${F('chargeDate')}${col('chargeDate')}</label>
        <label>${F('details')}${col('details')}</label>
        <label>${F('origAmount')}${col('origAmount')}</label>
        <label>${F('origCur')}${col('origCur')}</label>
        <label>${F('balance')}${col('balance')}</label>
        <label>${T('פורמט תאריך')}<select data-map="dfmt">${opt('dfmt', 'dmy', 'יום/חודש/שנה')}${opt('dfmt', 'mdy', 'חודש/יום/שנה')}</select></label>
        <label>${T('מטבע החיוב בקובץ')}<select data-map="cur">${curOpts(m.cur)}</select></label>
      </div>
      <h3>${T('תצוגה מקדימה')}</h3>
      <div class="scroll"><table><thead><tr><th>${T('שורה')}</th><th>${T('תאריך')}</th><th>${T('תאריך חיוב')}</th><th>${T('תיאור')}</th><th class="num">${T('סכום')}</th><th>${T('פירוט')}</th></tr></thead><tbody>${r.rows.slice(0, 10).map(x => { const ins = MP.parseInst(x.details + ' ' + x.desc); return `<tr><td class="small">${x.line}</td><td class="num">${dHe(x.date)}</td><td class="num">${dHe(x.chargeDate)}</td><td>${esc(x.desc)}</td><td class="num ${x.amount > 0 ? 'pos' : ''}">${x.amount > 0 ? '+' : '−'}${esc(fc(Math.abs(x.amount), x.cur))}${x.origCur && x.origCur !== x.cur ? `<div class="small">${T('מקור: {a}', { a: esc(fc(x.origAmount, x.origCur)) })}</div>` : ''}</td><td class="small">${ins ? T('תשלום {k} מתוך {n}', { k: ins.k, n: ins.n }) : esc(x.details)}${x.balance !== null ? ' ' + T('יתרה {a}', { a: esc(fc(x.balance, x.cur)) }) : ''}</td></tr>`; }).join('') || `<tr><td colspan="6" class="empty">${T('אף שורה לא נקראה עם ההגדרות האלה.')}</td></tr>`}</tbody></table></div>
      <p class="small" style="margin-top:8px">${r.rows.length ? T('{n} שורות תקינות, מ-{a} עד {b}: {o} יוצאות, {i} נכנסות.', { n: r.rows.length, a: dHe(ds[0]), b: dHe(ds[ds.length - 1]), o: r.rows.filter(x => x.amount < 0).length, i: r.rows.filter(x => x.amount > 0).length }) : ''}${r.skipped ? ' ' + T('{n} שורות סיכום או ריקות ידולגו.', { n: r.skipped }) : ''}</p>
      ${r.errors.length ? `<p style="margin-top:8px;color:var(--bad)"><b>${T('{n} שורות לא ייקראו:', { n: r.errors.length })}</b></p><ul class="errs">${r.errors.map(e => `<li>${T('שורה {n}: {msg}', { n: e.line, msg: esc(e.msg) })}</li>`).join('')}</ul>` : ''}
      <div class="row" style="margin-top:12px"><button class="pri" data-act="do-import"${r.rows.length ? '' : ' disabled'}>${T('ייבוא {n} שורות', { n: r.rows.length })}</button><button data-act="cancel-import">${T('ביטול')}</button></div>
      <p class="small" style="margin-top:6px">${T('שורות שכבר קיימות בחשבון ידולגו, כך שאפשר לייבא שוב את אותו קובץ או קובץ חופף בלי ליצור כפילויות.')}</p>`;
  }
  const reps = ui.reps || [], waiting = ui.queue && ui.queue.length && (ui.imp || ui.bud) ? `<p class="small">${T('אחרי הקובץ הזה ממתינים עוד {n} קבצים.', { n: ui.queue.length })}</p>` : '';
  const rep = reps.length || waiting ? `<section class="panel">${reps.map(repHtml).join('')}${waiting}${repActs()}</section>` : '';
  const cats = MP.CAT_OUT.map(c => `<option value="${esc(c)}">${esc(L(c))}</option>`).join('');
  const manual = st.accounts.length ? `<form id="man" class="fm" autocomplete="off">
      <label>${T('חשבון')}<select name="acc">${accOpts(ui.manAcc)}</select></label>
      <label>${T('סוג')}<select name="dir"><option value="out">${T('הוצאה')}</option><option value="in">${T('הכנסה')}</option></select></label>
      <label>${T('סכום')}<input name="amount" type="number" min="0.01" step="any" inputmode="decimal" required></label>
      <label>${T('מטבע')}<select name="cur">${curOpts(st.settings.cur)}</select></label>
      <label>${T('קטגוריה')}<select name="cat">${cats}</select></label>
      <label>${T('תיאור')}<input name="desc" maxlength="120" placeholder="${T('למשל: מכולת')}"></label>
      <label>${T('תאריך העסקה')}<input name="date" type="date" value="${TODAY}" required></label>
      <label>${T('מספר תשלומים')}<input name="n" type="number" min="1" max="72" value="1"></label>
      <label class="ck"><input name="rec" type="checkbox">${T('חוזר כל חודש')}</label>
      <button class="pri" type="submit">${T('הוספה')}</button>
    </form><p class="small" style="margin-top:8px">${T('בקנייה בתשלומים הזינו את הסכום המלא. התקציב יראה אותה פעם אחת, והתזרים יפרוס את התשלומים. כשהפירוט מחברת האשראי ייובא, התשלומים יותאמו לקנייה הזו.')}</p>` : `<p class="small">${T('הוסיפו קודם חשבון (או ייבאו קובץ ותצרו חשבון תוך כדי).')}</p>`;
  const hist = st.imports.slice().reverse().map(i => `<tr><td class="num">${dHe(i.at.slice(0, 10))}</td><td>${esc(i.file)}</td><td>${esc(accName(i.acc))}</td><td class="num">${+i.added || 0}</td><td class="num">${+i.dup || 0}</td><td class="num">${+i.errors || 0}</td><td><button class="sm" data-undoimp="${esc(i.id)}">${T('ביטול ייבוא')}</button></td></tr>`).join('');
  return `<div class="stack16">${rep}${ui.bud ? win(T('ייבוא קובץ תנועות או תקציב'), imp) : `<div class="grid2">${win(T('ייבוא קובץ תנועות או תקציב'), imp)}${win(T('הוספה ידנית'), manual)}</div>`}
    ${hist ? win(T('ייבואים קודמים'), `<div class="scroll"><table><thead><tr><th>${T('תאריך')}</th><th>${T('קובץ')}</th><th>${T('חשבון')}</th><th class="num">${T('נוספו')}</th><th class="num">${T('כפולות')}</th><th class="num">${T('שגיאות')}</th><th></th></tr></thead><tbody>${hist}</tbody></table></div><p class="small" style="margin-top:6px">${T('"ביטול ייבוא" מוחק את השורות שהקובץ הוסיף, כדי שתוכלו לייבא אותו שוב עם התאמה אחרת.')}</p>`) : ''}</div>`;
}
const WHY = { last4: 'זוהה לפי 4 הספרות {n}', header: 'זוהה לפי מבנה הקובץ, כמו בייבוא הקודם', only: 'זה החשבון היחיד מהסוג הזה', new: 'נפתח חשבון חדש בשם "{name}". אפשר לשנות את השם במסך החשבונות.' };
function repHtml(R) {
  return `<div class="finding"><div class="dot" style="background:var(--${R.errors.length ? 'warn' : 'good'})"></div><div class="body"><b>${T('ייבוא "{file}" ל"{acc}" הסתיים', { file: esc(R.file), acc: esc(R.acc) })}</b>
    ${R.why ? `<div class="small">${T('יובא אוטומטית.')} ${T(WHY[R.why], { n: esc(R.last4 || ''), name: esc(R.acc) })}</div>` : ''}
    ${R.sameFile ? `<div class="small">${T('הקובץ הזה כבר יובא ב-{d}. לא נוצרו כפילויות.', { d: dHe(R.sameFile.at.slice(0, 10)) })}</div>` : ''}
    <div class="rep"><span class="f ok">${T('נוספו {n}', { n: R.added })}</span><span class="f gray">${T('כפולות שדולגו {n}', { n: R.dup })}</span>${R.review ? `<span class="f warn">${T('לבדיקה {n}', { n: R.review })}</span>` : ''}${R.errors.length ? `<span class="f bad">${T('שגיאות {n}', { n: R.errors.length })}</span>` : ''}${R.skipped ? `<span class="f gray">${T('שורות סיכום/ריקות {n}', { n: R.skipped })}</span>` : ''}</div>
    ${R.errors.length ? `<ul class="errs">${R.errors.map(e => `<li>${T('שורה {n}: {msg}', { n: e.line, msg: esc(e.msg) })}</li>`).join('')}</ul>` : ''}
  </div></div>`;
}
function repActs() {
  const reps = ui.reps || []; if (!reps.length || ui.imp || ui.bud) return '';
  const added = reps.reduce((a, r) => a + r.added, 0), rv = reps.reduce((a, r) => a + r.review, 0), q = MP.quickList(st, TODAY).length;
  return `<div class="acts" style="margin-top:12px">${q ? `<button class="sm pri" data-go="review">${T('סקירה מהירה של התנועות החדשות ({n})', { n: q })}</button>` : ''}${rv ? `<button class="sm" data-go="review">${T('לבדיקה')}</button>` : ''}<button class="sm" data-go="home">${T('למסך הבית')}</button><button class="sm" data-act="close-rep">${T('סגירה')}</button></div>${reps.length > 1 ? `<p class="small" style="margin-top:6px">${T('{f} קבצים, {n} תנועות חדשות.', { f: reps.length, n: added })}</p>` : ''}`;
}
/* several files at once: each one that can be read with certainty goes in without questions; the rest open the column screen, one at a time */
function handleFiles(list) {
  const files = [...(list || [])].filter(Boolean); if (!files.length) return;
  ui.queue = files; ui.reps = []; ui.batch = []; ui.imp = ui.bud = ui.src = null;
  if (ui.view !== 'add') { ui.view = 'add'; }
  nextFile();
}
async function nextFile() {
  while (ui.queue && ui.queue.length) {
    const file = ui.queue.shift(), sheets = await readSheets(file); if (!sheets) continue;
    ui.src = { file: file.name, sheets, sheet: 0 };
    const k = Math.max(0, sheets.findIndex(x => detect(x).mode)), sh = sheets[k], D = detect(sh);
    if (D.mode === 'tx' && !D.an.error) {
      const p = MP.autoPlan(st, D.an, file.name, sh.rows);
      if (p.sure && !(p.why === 'header' && (ui.batch || []).includes(p.acc))) { autoImport(p, D.an, sheets.length > 1 ? `${file.name} · ${sh.name}` : file.name, sh.csv); continue; }
    }
    if (openSheet(k)) return;
    ui.src = null;
  }
  ui.queue = null; ui.src = null;
  const last = (ui.reps || []).map(r => r.last).filter(Boolean).sort().pop(); if (last) ui.ym = last.slice(0, 7);
  save(); render();
}
const uniqName = n => { let x = n, k = 2; while (st.accounts.some(a => a.name === x)) x = `${n} ${k++}`; return x; };
function autoImport(p, an, fname, text) {
  let acc = p.acc && st.accounts.find(a => a.id === p.acc);
  if (!acc) acc = MP.addAccount(st, { name: uniqName(p.create.name), type: p.create.type, cur: p.map.cur, last4: p.create.last4 });
  if (p.setLast4) acc.last4 = p.setLast4;
  afterImport(acc, MP.importRows(st, acc.id, an, p.map, fname, text, new Date().toISOString()), an, p.map, fname, { why: p.why, last4: acc.last4 });
}
function afterImport(acc, res, an, map, fname, extra) {
  if (acc.type === 'card' && !acc.payFrom) { const b = st.accounts.filter(a => a.type === 'bank'); if (b.length === 1) acc.payFrom = b[0].id; }
  acc.map = { ...map, names: an.names.join('|') };
  saveRaw(res.imp.id, res.raw);
  (ui.batch = ui.batch || []).push(acc.id);
  (ui.reps = ui.reps || []).push({ file: fname, acc: acc.name, added: res.added.length, dup: res.dup, review: res.review, errors: res.errors, skipped: res.skipped, sameFile: res.sameFile, last: res.added.map(t => t.date).sort().pop(), ...(extra || {}) });
}
/* a file can be bank/card transactions (CSV or Excel) or a budget someone already built in Excel */
async function readSheets(file) {
  if (!file) return null; if (file.size > 10e6) { toast(T('הקובץ גדול מדי. נסו לייצא תקופה קצרה יותר.')); return; }
  if (/\.(xls|xlsb|ods|numbers)$/i.test(file.name)) { toast(T('את סוג הקובץ הזה אי אפשר לקרוא ישירות. פתחו אותו ב-Excel ושמרו בשם בפורמט xlsx או CSV, ואז ייבאו.')); return null; }
  const bytes = new Uint8Array(await file.arrayBuffer());
  let sheets;
  if (/\.(xlsx|xlsm)$/i.test(file.name) || (bytes[0] === 0x50 && bytes[1] === 0x4b && bytes[2] === 3)) {
    try { sheets = (await window.MPX.read(bytes, window.MPX.browserInflate)).filter(x => !x.hidden).map(x => ({ name: x.name, rows: MP.sheetRows(x.rows), csv: window.MPX.toCSV(x.rows) })).filter(x => x.rows.length); }
    catch (e) { toast(e && e.code === 'encrypted' ? T('הקובץ מוגן בסיסמה. הסירו את הסיסמה ב-Excel ונסו שוב.') : e && e.code === 'toobig' ? T('הקובץ גדול מדי. נסו לייצא תקופה קצרה יותר.') : T('לא הצלחנו לקרוא את קובץ ה-Excel. שמרו אותו בשם בפורמט CSV ונסו שוב.')); return; }
    if (!sheets.length) { toast(T('לא נמצאו נתונים בקובץ ה-Excel.')); return null; }
  } else { const text = MP.decode(bytes); sheets = [{ name: '', rows: MP.parseCSV(text), csv: text }]; }
  return sheets;
}
/* what a sheet looks like: transactions (rows with dates) or a budget (category + amount) */
function detect(sh) {
  const an = MP.analyzeRows(sh.rows), n = an.error ? 0 : MP.buildRows(an, an.map).rows.length, bud = MP.analyzeBudget(sh.rows);
  return { an, bud, mode: n >= 2 && n >= an.body.length * .5 ? 'tx' : !bud.error ? 'bud' : n ? 'tx' : '' };
}
function openSheet(k, mode) {
  const S = ui.src, sh = S && S.sheets[k]; if (!sh) return false;
  const D = detect(sh), m = mode || D.mode;
  const err = !m ? (D.an.error || T('לא זיהינו בקובץ תנועות או תקציב. בדקו שיש בו שורות עם תאריך וסכום, או שורות עם קטגוריה וסכום.')) : m === 'bud' ? D.bud.error : D.an.error;
  if (err) { toast(err); return false; }
  S.sheet = k;
  const fname = S.sheets.length > 1 ? `${S.file} · ${sh.name}` : S.file;
  ui.imp = ui.bud = null;
  if (m === 'bud') { ui.bud = { ...D.bud, file: fname }; render(); return true; }
  const an = D.an, sameHdr = a => a.map && a.map.names === an.names.join('|');
  const guessAcc = st.accounts.find(sameHdr) || st.accounts.find(a => a.type === an.kind);
  ui.imp = { file: fname, text: sh.csv, an, map: { ...an.map }, acc: guessAcc ? guessAcc.id : '__new', naName: an.kind === 'card' ? T('כרטיס אשראי') : T('חשבון עו"ש'), naType: an.kind };
  if (guessAcc && sameHdr(guessAcc)) { const { names, ...mm } = guessAcc.map; ui.imp.map = mm; }
  render(); return true;
}
function srcBar() {
  const S = ui.src; if (!S) return '';
  const sh = S.sheets.length > 1 ? `<label>${T('גיליון')}<select id="srcSheet">${S.sheets.map((x, i) => `<option value="${i}"${i === S.sheet ? ' selected' : ''}>${esc(x.name || T('גיליון {n}', { n: i + 1 }))}</option>`).join('')}</select></label>` : '';
  return `<div class="fm" style="margin-bottom:12px">${sh}<label>${T('מה יש בקובץ?')}<select id="srcMode"><option value="tx"${ui.imp ? ' selected' : ''}>${T('תנועות מהבנק או מהאשראי')}</option><option value="bud"${ui.bud ? ' selected' : ''}>${T('תקציב שכבר בניתם: קטגוריות וסכומים')}</option></select></label></div>`;
}
function budImp() {
  const B = ui.bud, cur = st.settings.cur, on = B.items.filter(x => x.on);
  const tot = d => on.filter(x => x.dir === d).reduce((a, x) => a + x.amount, 0);
  const colSel = `<label>${T('עמודת הסכום')}<select id="budCol">${B.months >= 2 ? `<option value="months"${B.col === 'months' ? ' selected' : ''}>${T('ממוצע של עמודות החודשים ({n})', { n: B.months })}</option>` : ''}${B.cols.map(c => `<option value="${c.i}"${c.i === B.col ? ' selected' : ''}>${esc(c.name)}</option>`).join('')}</select></label>`;
  const scSel = B.col === 'months' ? '' : `<label>${T('הסכומים בעמודה הם')}<select id="budScale"><option value="1"${B.scale === 1 ? ' selected' : ''}>${T('לחודש')}</option><option value="12"${B.scale === 12 ? ' selected' : ''}>${T('לשנה (יחולקו ב-12)')}</option></select></label>`;
  const dirOpt = (it, v, l) => `<option value="${v}"${it.dir === v ? ' selected' : ''}>${T(l)}</option>`;
  const catSel = (it, k) => it.dir === 'save' ? `<span class="small">${T('יעד החיסכון החודשי')}</span>` : `<select data-bi="${k}|cat" style="min-width:180px" aria-label="${T('קטגוריה')}">${(it.dir === 'in' ? MP.CAT_IN : MP.CAT_OUT).map(c => `<option value="${esc(c)}"${c === it.cat ? ' selected' : ''}>${esc(L(c))}</option>`).join('')}</select>`;
  const rows = B.items.map((it, k) => `<tr${it.on ? '' : ' style="opacity:.5"'}><td><input type="checkbox" data-bi="${k}|on"${it.on ? ' checked' : ''} aria-label="${T('לכלול את השורה')}"></td><td class="small">${it.line}</td><td>${esc(it.label)}</td><td class="num">${esc(fc(it.amount, cur))}</td><td><select data-bi="${k}|dir" style="min-width:110px" aria-label="${T('סוג')}">${dirOpt(it, 'out', 'הוצאה')}${dirOpt(it, 'in', 'הכנסה')}${dirOpt(it, 'save', 'חיסכון')}</select></td><td>${catSel(it, k)}</td></tr>`).join('');
  return `<p><b>${esc(B.file)}</b> · ${T('{n} שורות עם קטגוריה וסכום', { n: B.items.length })}</p>
    <div class="fm" style="margin-top:10px">${colSel}${scSel}</div>
    <h3>${T('תצוגה מקדימה')}</h3><p class="small">${T('בדקו את הסוג והקטגוריה של כל שורה. אפשר להוריד את הסימון משורות שלא צריך.')}</p>
    <div class="scroll"><table><thead><tr><th></th><th>${T('שורה')}</th><th>${T('בקובץ')}</th><th class="num">${T('בחודש')}</th><th>${T('סוג')}</th><th>${T('קטגוריה')}</th></tr></thead><tbody>${rows}</tbody></table></div>
    <p class="small" style="margin-top:8px">${T('בחודש: הוצאות {o}, הכנסות {i}, חיסכון {s}.', { o: esc(fc(tot('out'), cur)), i: esc(fc(tot('in'), cur)), s: esc(fc(tot('save'), cur)) })}</p>
    <div class="row" style="margin-top:12px"><button class="pri" data-act="do-budget"${on.length ? '' : ' disabled'}>${T('שמירת התקציב ({n} שורות)', { n: on.length })}</button><button data-act="cancel-import">${T('ביטול')}</button></div>
    <p class="small" style="margin-top:6px">${T('ההוצאות נכנסות לתקציב החודשי של כל קטגוריה (שורות באותה קטגוריה מתחברות), שורות החיסכון קובעות את יעד החיסכון החודשי, וההכנסות נשמרות כהכנסה המתוכננת. התנועות עצמן לא משתנות, ואפשר לשנות כל סכום אחר כך במסך התקציב.')}</p>`;
}
function budRedo(o) {
  const B = ui.bud, S = ui.src, nb = MP.analyzeBudget(S.sheets[S.sheet].rows, o); if (nb.error) { toast(nb.error); return; }
  for (const it of nb.items) { const old = B.items.find(x => x.line === it.line); if (old) { it.on = old.on; it.dir = old.dir; it.cat = old.cat; } }
  ui.bud = { ...nb, file: B.file }; render();
}
function doBudget() {
  const B = ui.bud; if (!B) return;
  const r = MP.applyBudget(st, B.items);
  ui.bud = ui.src = null; save();
  if (ui.queue && ui.queue.length) { ui.view = 'add'; nextFile(); } else go('budget');
  toast(T('התקציב נשמר: {n} קטגוריות, {a} בחודש.', { n: r.cats, a: f0(r.out) }));
}
function doImport() {
  const I = ui.imp; if (!I) return;
  let accId = I.acc;
  if (accId === '__new') { const a = MP.addAccount(st, { name: (I.naName || '').trim() || T('חשבון'), type: I.naType, cur: I.map.cur }); accId = a.id; }
  const acc = st.accounts.find(a => a.id === accId);
  afterImport(acc, MP.importRows(st, accId, I.an, I.map, I.file, I.text, new Date().toISOString()), I.an, I.map, I.file);
  ui.imp = ui.src = null; save(); nextFile();
}

/* ---------- review ---------- */
function vReview() {
  const items = MP.reviews(st);
  const other = id => st.txns.find(t => t.id === id);
  const line = t => `${esc(t.desc)} · ${dHe(t.date)} · ${esc(fc(Math.abs(t.amount), t.cur))} · ${esc(accName(t.acc))}`;
  const card = (t, title, body, acts) => `<div class="finding"><div class="dot" style="background:var(--warn)"></div><div class="body"><b>${title}</b><div class="small">${line(t)}</div><div class="small" style="margin-top:4px">${body}</div><div class="acts">${acts}</div></div></div>`;
  const btn = (t, type, val, label) => `<button class="sm" data-res="${esc(t.id)}|${type}|${val}">${T(label)}</button>`;
  const html = items.map(t => {
    const r = t.review;
    if (r.type === 'dup') { const o = other(r.other); return card(t, T('ייתכן שזו כפילות'), T('נראית כמו תנועה שכבר קיימת: {o}. עד שתחליטו, שתיהן נספרות.', { o: o ? line(o) : '' }), btn(t, 'dup', 'delete', 'זו כפילות, מחק אותה') + btn(t, 'dup', 'keep', 'אלה שתי תנועות שונות')); }
    if (r.type === 'card_mismatch') return card(t, T('חיוב האשראי לא תואם לפירוט'), T('סכום הפירוט שנמצא לחיוב הזה הוא {s}, הפרש של {d}. ייתכן שחסרות שורות בפירוט. העסקאות בפירוט נספרות, והחיוב בבנק לא.', { s: esc(f2(r.sum)), d: esc(f2(r.diff)) }), `<button class="sm" data-bill="${esc(t.id)}">${T('הצג פירוט')}</button><button class="sm" data-go="add">${T('ייבוא פירוט נוסף')}</button>` + btn(t, 'card_mismatch', 'ok', 'זה בסדר'));
    if (r.type === 'card_missing') return card(t, T('חיוב כרטיס בלי פירוט'), T('לא נמצא פירוט מחברת האשראי לחיוב הזה, ולכן הוא נספר כהוצאה אחת בקטגוריה "{c}". ייבאו את פירוט הכרטיס כדי לראות לאן הלך הכסף. אם החשבון של הכרטיס עוד לא קיים, צרו אותו בייבוא.', { c: L(MP.CAT_NODETAIL) }), `<button class="sm" data-go="add">${T('ייבוא פירוט כרטיס')}</button>` + btn(t, 'card_missing', 'ok', 'השאר כך'));
    if (r.type === 'transfer_maybe') { const o = other(r.other); return card(t, T('נראה כמו העברה בין החשבונות שלך'), T('נמצא סכום זהה שנכנס ל: {o}. כרגע זה נחשב העברה ולא נספר כהוצאה או כהכנסה.', { o: o ? line(o) : '' }), btn(t, 'transfer', 'yes', 'כן, זו העברה') + btn(t, 'transfer', 'no', 'לא, זו הוצאה רגילה')); }
    return '';
  }).join('');
  return `<div class="stack16">${quickPanel()}${win(T('לבדיקה ידנית'), html || `<p class="small">${T('אין כרגע מה לבדוק.')}</p>`, T('{n} פריטים', { n: items.length }))}</div>`;
}

/* ---------- savings opportunities ---------- */
function vOps() {
  const { ops, totals } = MP.opportunities(st, TODAY);
  const tot = `<div class="kpis">
    <div class="kpi"><div class="lbl"><span>${T('חיסכון פוטנציאלי')}</span></div><b class="v">${f0(totals.potential)}</b><span class="sub">${T('בחודש · {y} בשנה. חלופות לאותה הוצאה נספרות פעם אחת.', { y: f0(totals.potential * 12) })}</span></div>
    <div class="kpi"><div class="lbl"><span>${T('פעולות שביצעתם')}</span></div><b class="v">${f0(totals.done)}</b><span class="sub">${T('בחודש, לפי ההערכה בזמן הביצוע')}</span></div>
    <div class="kpi"><div class="lbl"><span>${T('חיסכון שנצפה בפועל')}</span></div><b class="v pos">${f0(totals.observed)}</b><span class="sub">${T('בחודש, לפי התנועות שנקלטו אחרי הביצוע')}</span></div></div>`;
  const card = o => {
    const src = o.src.map(id => st.txns.find(t => t.id === id)).filter(Boolean).sort((a, b) => b.date.localeCompare(a.date));
    const C = CERT[o.certainty] || CERT.low;
    const status = o.status === 'done' ? `<span class="f ok">${T('בוצע ב-{d}', { d: dHe(o.doneAt) })}</span>` : o.status === 'dismissed' ? `<span class="f gray">${T('לא רלוונטי')}</span>` : '';
    const obs = o.status === 'done' ? `<div class="small" style="margin-top:4px">${o.observed === null || o.observed === undefined ? T('החיסכון בפועל יחושב אחרי חודש של תנועות מתאריך הביצוע.') : `<b>${T('נצפה בפועל: {a} בחודש.', { a: f0(o.observed) })}</b> ${esc(o.observedBasis)}`}</div>` : '';
    return `<div class="finding"><div class="dot" style="background:var(--${C[2]})"></div><div class="body">
      <div class="row" style="justify-content:space-between;align-items:center"><b>${esc(o.title)}</b><span>${status} <span class="f ${C[0]}">${T(C[1])}</span></span></div>
      <div class="bk" style="margin-top:6px"><span>${T('חיסכון משוער')}</span><span class="num pos">${T('{m} בחודש · {y} בשנה', { m: f0(o.monthly), y: f0(o.annual) })}</span><span>${T('עלות ביצוע')}</span><span class="num">${o.cost ? f0(o.cost) : T('ללא')}</span></div>
      <div style="margin-top:6px"><b>${T('הצעד:')}</b> ${esc(o.step)}</div>
      <div class="small" style="margin-top:4px"><b>${T('מאיפה המספר:')}</b> ${esc(o.basis)}</div>${obs}
      <details class="how"><summary>${T('התנועות שמהן זה נגזר ({n})', { n: src.length })}</summary><div class="scroll"><table><tbody>${src.slice(0, 24).map(t => `<tr><td class="num">${dHe(t.date)}</td><td>${esc(t.desc)}</td><td class="small">${esc(accName(t.acc))}</td><td class="num">${esc(sgn(t.amount))}</td></tr>`).join('')}</tbody></table></div></details>
      <div class="acts">${o.status === 'open' ? `<button class="sm pri" data-op="${esc(o.id)}|done">${T('ביצעתי')}</button><button class="sm" data-op="${esc(o.id)}|dismissed">${T('לא רלוונטי')}</button>` : `<button class="sm" data-op="${esc(o.id)}|">${T('בטל סימון')}</button>`}</div></div></div>`;
  };
  const groups = {}; for (const o of ops) (groups[o.target] = groups[o.target] || []).push(o);
  const list = Object.values(groups).sort((a, b) => b[0].annual - a[0].annual).map(g => g.length > 1 ? `<div class="group"><p class="small">${T('{n} חלופות לאותה הוצאה. בסיכום נספרת רק האחת עם החיסכון הגבוה ביותר.', { n: g.length })}</p>${g.map(card).join('')}</div>` : card(g[0])).join('');
  return `<div class="stack16">${tot}${win(T('פעולות שיכולות לחסוך כסף'), list || `<p class="small">${T('עוד לא נמצאו הזדמנויות. ייבאו לפחות חודשיים של תנועות מהבנק ומחברת האשראי.')}</p>`, T('{n} פעולות', { n: ops.length }))}</div>`;
}

/* ---------- savings goals ---------- */
const nMonths = n => n === 1 ? T('חודש אחד') : T('{n} חודשים', { n });
const GST = { done: ['ok', 'היעד הושג'], ok: ['ok', 'בהישג יד'], tight: ['warn', 'צפוף'], over: ['bad', 'לא מסתדר בתקציב'], late: ['bad', 'התאריך עבר'], nodata: ['gray', 'חסרים נתונים'], nodate: ['acc', 'בלי תאריך'] };
const goalForm = (id, g = {}) => `<form id="${id}" class="fm" autocomplete="off">
    <label>${T('על מה חוסכים?')}<input name="name" maxlength="80" required value="${esc(g.name || '')}" placeholder="${T('למשל: חופשה משפחתית')}"></label>
    <label>${T('סכום היעד')}<input name="target" type="number" min="1" step="any" inputmode="decimal" required value="${g.target || ''}"></label>
    <label>${T('כבר נחסך')}<input name="saved" type="number" min="0" step="any" inputmode="decimal" value="${g.saved || ''}" placeholder="0"></label>
    <label>${T('תאריך יעד (לא חובה)')}<input name="date" type="date" min="${MP.addDays(TODAY, 1)}" value="${g.date || ''}"></label>
    <button class="pri" type="submit">${g.id ? T('שמירה') : T('הוספת יעד')}</button></form>`;
function goalText(x, plan) {
  const C = plan.capacity.value;
  switch (x.status) {
    case 'done': return T('כל הכבוד! חסכתם {a}.', { a: f0(x.g.saved) });
    case 'ok': case 'tight': return `<b>${T('הפרישו {m} בחודש במשך {n}, עד {d}.', { m: f0(x.monthly), n: nMonths(x.months), d: dHe(x.g.date) })}</b> ${x.status === 'tight' ? T('זה כמעט כל מה שנשאר לכם בסוף חודש, אז כדאי לבדוק את ההזדמנויות לחיסכון.') : T('זה מסתדר עם מה שנשאר לכם בדרך כלל בסוף חודש.')}`;
    case 'over': return `<b>${T('כדי להגיע עד {d} צריך {m} בחודש.', { d: dHe(x.g.date), m: f0(x.monthly) })}</b> ${T('אחרי היעדים שמוקדמים ממנו נשארים לו בערך {a} בחודש.', { a: f0(x.affordable) })} ${x.newDate ? T('בקצב הזה תגיעו ליעד בערך ב{m}.', { m: mName(x.newDate.slice(0, 7)) }) : ''} ${T('אפשר לדחות את התאריך, או למצוא עוד {g} בחודש.', { g: f0(x.monthly - x.affordable) })}`;
    case 'late': return `<b>${T('תאריך היעד עבר, וחסרים עוד {r}.', { r: f0(x.remaining) })}</b> ${x.newDate ? T('בקצב של מה שנשאר לכם בחודש, תגיעו ליעד בערך ב{m}. עדכנו את התאריך.', { m: mName(x.newDate.slice(0, 7)) }) : T('עדכנו את התאריך.')}`;
    case 'nodata': return `<b>${T('הפרישו {m} בחודש במשך {n}, עד {d}.', { m: f0(x.monthly), n: nMonths(x.months), d: dHe(x.g.date) })}</b> ${T('ייבאו תנועות של כמה חודשים כדי לבדוק אם זה מסתדר עם התקציב.')}`;
    case 'nodate': return x.monthly ? `<b>${T('אם תפרישו {m} בחודש, תגיעו ליעד בערך ב{e}.', { m: f0(x.monthly), e: mName(x.eta.slice(0, 7)) })}</b> ${T('זה החלק שלו ממה שנשאר לכם בחודש אחרי היעדים עם תאריך.')}` : C === null ? T('ייבאו תנועות של כמה חודשים, או קבעו תאריך יעד, ונחשב כמה להפריש בכל חודש.') : T('אחרי היעדים עם תאריך לא נשאר כסף בחודש ליעד הזה. קבעו לו תאריך מאוחר יותר או מצאו עוד חיסכון.');
  }
  return '';
}
function goalCard(x, plan) {
  const g = x.g, S = GST[x.status] || GST.nodate;
  return `<div class="goal"><div class="goal-h"><b class="goal-n">${esc(g.name)}</b><span class="f ${S[0]}">${T(S[1])}</span></div>
    <div class="goal-m"><span class="num"><b>${f0(g.saved)}</b> ${T('מתוך {t}', { t: f0(g.target) })}</span><span class="num">${x.pct}%</span></div>
    <div class="mt" role="progressbar" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${x.pct}" aria-label="${esc(T('התקדמות: {n}%', { n: x.pct }))}"><i class="${x.status === 'done' ? 'sv' : ''}" style="width:${x.pct}%"></i></div>
    <p class="goal-p">${goalText(x, plan)}</p>
    ${x.status !== 'done' ? `<p class="goal-eta">${x.etaDate ? T('לפי התוכנית: עוד {n}, בערך ב{m}', { n: nMonths(x.etaMonths), m: mName(x.etaDate.slice(0, 7)) }) : T('לפי התוכנית: עוד אין מספיק נתונים כדי לחשב מתי')}${x.fastMonths && x.fastMonths < (x.etaMonths || Infinity) ? ` <span class="small">· ${T('הכי מהר: {n}, אם כל מה שנשאר בחודש ילך ליעד הזה', { n: nMonths(x.fastMonths) })}</span>` : ''}</p>` : ''}
    ${g.date && x.status !== 'done' ? `<p class="small">${T('תאריך יעד: {d} · חסרים {r}', { d: dHe(g.date), r: f0(x.remaining) })}</p>` : x.status !== 'done' ? `<p class="small">${T('חסרים {r}', { r: f0(x.remaining) })}</p>` : ''}
    <div class="acts">${x.status !== 'done' ? `<label class="dep"><span class="sr">${T('סכום להוספה ל{n}', { n: esc(g.name) })}</span><input type="number" min="0.01" step="any" inputmode="decimal" id="gd-${esc(g.id)}" placeholder="${T('סכום')}"></label><button class="sm pri" data-gadd="${esc(g.id)}">${T('הוספתי לחיסכון')}</button>` : ''}<button class="sm" data-gedit="${esc(g.id)}">${T('עריכה')}</button><button class="sm" data-gdel="${esc(g.id)}">${T('מחיקה')}</button></div></div>`;
}
function vGoals() {
  const plan = MP.goalPlan(st, TODAY), C = plan.capacity.value, n = plan.goals.length;
  const av = st.accounts.length ? MP.home(st, TODAY).avail.value : null;
  const kpis = `<div class="kpis">
    <div class="kpi"><div class="lbl">${T('נחסך עד עכשיו')}</div><b class="v">${f0(plan.saved)}</b><span class="sub">${T('מתוך {t} בכל היעדים', { t: f0(plan.target) })}</span></div>
    <div class="kpi${C === null ? ' na' : ''}"><div class="lbl">${T('נשאר לכם בסוף חודש')}</div><b class="v">${C === null ? '—' : f0(C)}</b><span class="sub">${C === null ? T('צריך לפחות חודש מלא של תנועות') : T('בממוצע, ב-{n} החודשים המלאים האחרונים', { n: plan.capacity.months.length })}</span></div>
    <div class="kpi"><div class="lbl">${T('היעדים צריכים')}</div><b class="v ${plan.gap ? 'neg' : ''}">${f0(plan.needDated)}</b><span class="sub">${T('בחודש, ליעדים עם תאריך')}</span></div></div>`;
  let sum = '';
  if (n && C !== null) sum = plan.gap ? `<div class="alert"><span class="dot" style="background:var(--bad)"></span><div class="body"><b>${T('חסרים {g} בחודש כדי לעמוד בכל התאריכים.', { g: f0(plan.gap) })}</b> <span class="small">${T('אפשר לדחות תאריך, להקטין יעד או לקצץ בהוצאות.')}</span></div><button class="sm" data-go="ops">${T('הזדמנויות לחיסכון')}</button></div>`
    : `<div class="alert"><span class="dot" style="background:var(--good)"></span><div class="body"><b>${T('התוכנית מסתדרת.')}</b> <span class="small">${T('אחרי היעדים עם תאריך נשארים לכם בערך {a} בחודש.', { a: f0(plan.left) })}</span></div></div>`;
  if (n && av > 0) sum += `<div class="alert"><span class="dot" style="background:var(--accent)"></span><div class="body"><b>${T('אפשר להעביר כבר עכשיו עד {a}.', { a: f0(av) })}</b> <span class="small">${T('זה הסכום הפנוי להקצאה, בלי לרדת מתחת לכרית הביטחון ב-30 הימים הקרובים.')}</span></div></div>`;
  const how = `<details class="how"><summary>${T('איך זה חושב?')}</summary><p class="small" style="margin-top:6px">${T('לכל יעד: הסכום שחסר מחולק במספר החודשים שנשארו עד התאריך. מה שנשאר לכם בסוף חודש הוא הממוצע של הכנסות פחות הוצאות ב-3 החודשים המלאים האחרונים, לפי התנועות שנקלטו. היעדים עם התאריך המוקדם ביותר מתוכננים ראשונים, ויעדים בלי תאריך מתחלקים במה שנשאר.')}</p>${plan.capacity.months.length ? bk(plan.capacity.months.map(m => [esc(mName(m.ym)), sgn0(m.net), m.net < 0 ? 'neg' : 'pos'])) : ''}</details>`;
  const list = n ? plan.goals.slice().sort((a, b) => (a.status === 'done') - (b.status === 'done') || (a.g.date || '9999').localeCompare(b.g.date || '9999')).map(x => goalCard(x, plan)).join('')
    : `<p class="small">${T('עוד אין יעדים. הוסיפו את הדבר הראשון שאתם חוסכים בשבילו: חופשה, רכב, קרן חירום או מקדמה לדירה.')}</p>`;
  return `<div class="stack16">${kpis}${sum ? `<div class="alerts">${sum}</div>` : ''}
    ${win(T('היעדים שלכם'), `<div class="goals">${list}</div>${n ? how : ''}`, n ? T('{n} יעדים', { n }) : '')}
    ${win(T('יעד חדש'), goalForm('goalNew'))}</div>`;
}
/* ---------- v2.14: subscriptions and fixed charges ---------- */
const SUBM = { cancel: ['bad', 'לבטל'], keep: ['ok', 'בסדר'] };
function vSubs() {
  if (!st.accounts.length) return vLanding();
  const s = MP.subscriptions(st, TODAY), F = ui.subF || 'all';
  const kpis = `<div class="kpis">
    <div class="kpi"><div class="lbl">${T('חיובים קבועים בחודש')}</div><b class="v">${f0(s.monthly)}</b><span class="sub">${T('{n} חיובים פעילים', { n: s.active.length })}</span></div>
    <div class="kpi"><div class="lbl">${T('בשנה')}</div><b class="v">${f0(s.yearly)}</b><span class="sub">${T('מתוכם מנויים: {a} בחודש', { a: f0(s.subsMonthly) })}</span></div>
    <div class="kpi"><div class="lbl">${T('סימנתם לביטול')}</div><b class="v ${s.cancelMonthly ? 'pos' : ''}">${f0(s.cancelYearly)}</b><span class="sub">${s.cancelMonthly ? T('חיסכון בשנה ({a} בחודש)', { a: f0(s.cancelMonthly) }) : T('סמנו "לבטל" ליד מה שמיותר')}</span></div></div>`;
  const al = [];
  for (const i of s.rises.slice(0, 3)) al.push(`<div class="alert"><span class="dot" style="background:var(--warn)"></span><div class="body"><b>${T('"{n}" התייקר ב-{p}%', { n: esc(i.desc), p: i.rise.pct })}</b> <span class="small">${T('מ-{a} ל-{b} בחודש. אולי כדאי להתקשר ולבקש את המחיר הקודם.', { a: f2(i.rise.from), b: f2(i.rise.to) })}</span></div><button class="sm" data-sub="${esc(i.key)}|keep">${T('בסדר, ראיתי')}</button></div>`);
  const list = s.active.filter(i => F === 'all' || (F === 'sub' ? i.sub : F === 'cancel' ? i.mark === 'cancel' : !i.sub));
  const row = i => `<li class="sub-r${i.mark === 'cancel' ? ' cx' : ''}">
    <div class="txd">${cic(i.cat)}<div><b>${esc(i.desc)}</b>${i.rise && i.mark !== 'keep' ? ` <span class="f warn">${T('התייקר')}</span>` : ''}${i.mark ? ` <span class="f ${SUBM[i.mark][0]}">${T(SUBM[i.mark][1])}</span>` : ''}
      <div class="small">${esc(L(i.cat))} · ${esc(i.accName)}${i.next ? ' · ' + T('הבא בערך ב-{d}', { d: dSh(i.next) }) : ''}</div></div></div>
    <div class="sub-v"><b class="num">${f2(i.monthly)}</b><span class="small num">${T('{a} בשנה', { a: f0(i.yearly) })}</span></div>
    <div class="sub-a">${i.mark === 'cancel' ? `<button class="sm" data-sub="${esc(i.key)}|">${T('בטל סימון')}</button>` : `<button class="sm" data-sub="${esc(i.key)}|cancel">${T('לבטל')}</button>`}${i.mark !== 'keep' && i.mark !== 'cancel' ? `<button class="sm ghost" data-sub="${esc(i.key)}|keep">${T('בסדר')}</button>` : ''}</div></li>`;
  const tab = (k, l, n) => `<button data-act="subf" data-n="${k}" aria-pressed="${F === k}">${T(l)}${n !== undefined ? ` <span class="q">${n}</span>` : ''}</button>`;
  const seg = `<div class="seg" role="group" aria-label="${T('סינון')}">${tab('all', 'הכול', s.active.length)}${tab('sub', 'מנויים', s.active.filter(i => i.sub).length)}${tab('fixed', 'הוראות קבע ושאר', s.active.filter(i => !i.sub).length)}${tab('cancel', 'לביטול', s.active.filter(i => i.mark === 'cancel').length)}</div>`;
  const body = s.active.length ? `<div class="ph">${seg}</div>${list.length ? `<ul class="sub-l">${list.map(row).join('')}</ul>` : `<p class="small">${T('אין חיובים בסינון הזה.')}</p>`}`
    : `<p class="small">${T('עוד לא זוהו חיובים קבועים. ייבאו לפחות חודשיים של תנועות מהבנק ומכרטיס האשראי, ונמצא כאן את כל מה שיורד כל חודש.')}</p>`;
  const stopped = s.stopped.length ? win(T('הפסיקו לרדת'), `<p class="small" style="margin-bottom:8px">${T('חיובים שהיו קבועים ולא הופיעו ביותר מחודשיים. אם ביטלתם אותם, כל הכבוד.')}</p><ul class="sub-l">${s.stopped.map(i => `<li class="sub-r"><div class="txd">${cic(i.cat)}<div><b>${esc(i.desc)}</b><div class="small">${T('אחרון ב-{d}', { d: dHe(i.last) })}</div></div></div><div class="sub-v"><b class="num">${f2(i.monthly)}</b><span class="small num">${T('{a} בשנה', { a: f0(i.yearly) })}</span></div><div></div></li>`).join('')}</ul>`) : '';
  const how = `<details class="how"><summary>${T('איך זה חושב?')}</summary><p class="small" style="margin-top:6px">${T('חיוב נחשב קבוע אם הוא הוראת קבע, מנוי מוכר, או חיוב באותו סכום בערך שחוזר כל חודש לפחות חודשיים. קניות בסופר, דלק ומסעדות לא נכללים גם אם הם חוזרים. "התייקר" מופיע כשהחיוב האחרון גבוה ב-3% או יותר מהרגיל. הסכום לשנה הוא החיוב האחרון כפול 12.')}</p></details>`;
  return `<div class="stack16">${kpis}${al.length ? `<div class="alerts">${al.join('')}</div>` : ''}${win(T('כל מה שיורד כל חודש'), body + how, s.active.length ? T('{n} חיובים', { n: s.active.length }) : '')}${stopped}</div>`;
}

/* ---------- v2.14: charges calendar for the next 30 days ---------- */
const NFk = () => new Intl.NumberFormat(LOC, { notation: 'compact', maximumFractionDigits: 1 });
function vCal() {
  if (!st.accounts.length) return vLanding();
  const c = MP.calendar(st, TODAY, 30), nk = NFk(), sel = ui.calDay && c.cells.find(x => x.date === ui.calDay) ? ui.calDay : null;
  const al = [];
  if (!c.hasBalance) al.push(`<div class="alert"><span class="dot" style="background:var(--warn)"></span><div class="body"><b>${T('חסרה יתרת עו"ש')}</b> <span class="small">${T('בלי יתרה נראה רק את החיובים, בלי היתרה הצפויה בכל יום.')}</span></div><button class="sm" data-go="accounts">${T('חשבונות')}</button></div>`);
  else if (c.firstNeg) al.push(`<div class="alert"><span class="dot" style="background:var(--bad)"></span><div class="body"><b>${T('היתרה צפויה לרדת מתחת לאפס ב-{d}', { d: dHe(c.firstNeg.date) })}</b> <span class="small">${T('צפוי {a} באותו יום. כדאי להעביר כסף לעו"ש לפני כן או לדחות הוצאה.', { a: f0(c.firstNeg.bal) })}</span></div></div>`);
  else if (c.firstLow) al.push(`<div class="alert"><span class="dot" style="background:var(--warn)"></span><div class="body"><b>${T('היתרה תרד מתחת לכרית הביטחון ב-{d}', { d: dHe(c.firstLow.date) })}</b> <span class="small">${T('צפוי {a}, והכרית שהגדרתם היא {b}.', { a: f0(c.firstLow.bal), b: f0(c.buffer) })}</span></div></div>`);
  else al.push(`<div class="alert"><span class="dot" style="background:var(--good)"></span><div class="body"><b>${T('החודש הקרוב נראה בסדר')}</b> <span class="small">${T('היתרה לא צפויה לרדת מתחת ל-{a} ב-30 הימים הקרובים.', { a: f0(c.min) })}</span></div></div>`);
  const kpis = `<div class="kpis">
    <div class="kpi"><div class="lbl">${T('צפוי לצאת ב-30 יום')}</div><b class="v neg">${f0(c.totalOut)}</b><span class="sub">${T('חיובים ידועים וחוזרים, בלי הוצאות שוטפות')}</span></div>
    <div class="kpi"><div class="lbl">${T('צפוי להיכנס')}</div><b class="v pos">${f0(c.totalIn)}</b><span class="sub">${T('משכורות והכנסות חוזרות')}</span></div>
    <div class="kpi${c.hasBalance ? '' : ' na'}"><div class="lbl">${T('היתרה הנמוכה')}</div><b class="v ${c.min < 0 ? 'neg' : ''}">${c.hasBalance ? f0(c.min) : '—'}</b><span class="sub">${c.hasBalance ? T('ב-{d}', { d: dHe(c.minDate) }) : T('צריך יתרת עו"ש')}</span></div></div>`;
  /* weeks start on Sunday; blank cells before the first day */
  const first = c.cells[0].date, lead = new Date(first + 'T12:00:00').getDay();
  const wd = [...Array(7)].map((_, i) => new Date(2026, 10, 1 + i).toLocaleDateString(LOC, { weekday: 'short' }));
  const cell = x => {
    const cls = ['cal-d', x.out ? 'has' : '', c.hasBalance && x.bal < 0 ? 'neg' : c.hasBalance && c.buffer && x.bal < c.buffer ? 'low' : '', x.date === sel ? 'sel' : '', x.date.slice(8) === '01' ? 'm1' : ''].join(' ');
    const lab = `${dHe(x.date)}${x.out ? ', ' + T('יוצא {a}', { a: f0(x.out) }) : ''}${x.in ? ', ' + T('נכנס {a}', { a: f0(x.in) }) : ''}${c.hasBalance ? ', ' + T('יתרה {a}', { a: f0(x.bal) }) : ''}`;
    return `<button class="${cls}" data-act="calday" data-n="${x.date}" aria-label="${esc(lab)}" aria-pressed="${x.date === sel}"><span class="cal-n">${x.date.slice(8) === '01' || x === c.cells[0] ? dSh(x.date) : +x.date.slice(8)}</span>${x.out ? `<span class="cal-o num">−${nk.format(x.out)}</span>` : ''}${x.in ? `<span class="cal-i num">+${nk.format(x.in)}</span>` : ''}${c.hasBalance ? `<span class="cal-b num">${nk.format(x.bal)}</span>` : ''}</button>`;
  };
  const grid = `<div class="cal" role="group" aria-label="${T('לוח חיובים')}">${wd.map(w => `<span class="cal-w">${esc(w)}</span>`).join('')}${'<span></span>'.repeat(lead)}${c.cells.map(cell).join('')}</div>
    <p class="small cal-key"><span class="ck o"></span>${T('יוצא')} <span class="ck i"></span>${T('נכנס')}${c.hasBalance ? ` <span class="ck b"></span>${T('יתרה צפויה בסוף היום')}` : ''}</p>`;
  const days = (sel ? c.cells.filter(x => x.date === sel) : c.cells.filter(x => x.events.length));
  const lst = days.length ? days.map(x => `<div class="cal-day"><div class="cal-dh"><b>${new Date(x.date + 'T12:00:00').toLocaleDateString(LOC, { weekday: 'long', day: 'numeric', month: 'long' })}</b>${c.hasBalance ? `<span class="small num">${T('יתרה {a}', { a: f0(x.bal) })}</span>` : ''}</div>${x.events.length ? `<ul class="cal-ev">${x.events.map(e => `<li><span>${esc(e.label)} <span class="f gray">${T(EVT[e.type] || '')}</span></span><b class="num ${e.amount < 0 ? 'neg' : 'pos'}">${sgn(e.amount)}</b></li>`).join('')}</ul>` : `<p class="small">${T('אין חיובים ידועים ביום הזה.')}</p>`}</div>`).join('')
    : `<p class="small">${T('אין עדיין חיובים או הכנסות צפויים. ייבאו כמה חודשים של תנועות.')}</p>`;
  const side = sel ? `<button class="sm" data-act="calday" data-n="">${T('הצג את כל החודש')}</button>` : '';
  const how = `<details class="how"><summary>${T('איך זה חושב?')}</summary><p class="small" style="margin-top:6px">${T('החיובים בלוח: עסקאות אשראי שכבר נקלטו לפי תאריך החיוב, תשלומים שנותרו, והוראות קבע וחיובים חוזרים לפי היום בחודש שבו ירדו בפעם האחרונה. היתרה בכל יום כוללת גם הוצאות שוטפות משוערות של כ-{a} ליום.', { a: f0(c.variable ? c.variable.avg / 30.44 : 0) })}</p></details>`;
  return `<div class="stack16"><div class="alerts">${al.join('')}</div>${kpis}
    ${win(T('30 הימים הקרובים'), grid + how, `${dSh(c.cells[0].date)} – ${dSh(c.end)}`)}
    ${win(sel ? T('מה יורד ביום הזה') : T('כל החיובים וההכנסות לפי יום'), lst, side)}</div>`;
}

/* ---------- v2.14: monthly summary (printable) ---------- */
function vSum() {
  if (!st.accounts.length) return vLanding();
  const ym = ui.sumYm || MP.addM(TODAY.slice(0, 7), -1), m = MP.monthSummary(st, ym), cur = ym === TODAY.slice(0, 7);
  const nav = `<div class="mnav"><button data-act="s-1" aria-label="${T('חודש קודם')}">${MP.lang === 'en' ? '‹' : '›'}</button><b>${mName(ym)}</b><button data-act="s+1" aria-label="${T('חודש הבא')}"${cur ? ' disabled' : ''}>${MP.lang === 'en' ? '›' : '‹'}</button></div>`;
  const head = `<div class="row sum-top" style="justify-content:space-between">${nav}<button class="sm" data-act="print"><svg class="ic" viewBox="0 0 24 24" aria-hidden="true"><path d="M7 9V3h10v6M7 17H5a1 1 0 0 1-1-1v-6a1 1 0 0 1 1-1h14a1 1 0 0 1 1 1v6a1 1 0 0 1-1 1h-2"/><path d="M7 14h10v7H7z"/></svg>${T('הדפסה או שמירה כ-PDF')}</button></div>`;
  if (!m.has) return `<div class="stack16">${head}${win(T('סיכום {m}', { m: mName(ym) }), `<p class="small">${T('אין תנועות בחודש הזה. ייבאו את הקבצים של החודש מהבנק ומכרטיס האשראי.')}</p>`)}</div>`;
  const vs = (a, b, better) => { if (!m.prev.has) return ''; const d = a - b; if (Math.abs(d) < 1) return T('כמו בחודש הקודם'); const good = better === 'up' ? d > 0 : d < 0; return `<span class="${good ? 'pos' : 'neg'}">${d > 0 ? '▲' : '▼'} ${f0(Math.abs(d))}</span> ${T('לעומת {m}', { m: mName(m.prev.ym) })}`; };
  const kpis = `<div class="kpis">
    <div class="kpi"><div class="lbl">${T('נכנס')}</div><b class="v pos">${f0(m.inc)}</b><span class="sub">${vs(m.inc, m.prev.inc, 'up')}</span></div>
    <div class="kpi"><div class="lbl">${T('יצא')}</div><b class="v neg">${f0(m.exp)}</b><span class="sub">${vs(m.exp, m.prev.exp, 'down')}</span></div>
    <div class="kpi"><div class="lbl">${T('נשאר')}</div><b class="v ${m.net < 0 ? 'neg' : ''}">${sgn0(m.net)}</b><span class="sub">${m.rate !== null ? T('{p}% מההכנסה', { p: m.rate }) : ''}</span></div>
    ${m.saved ? `<div class="kpi"><div class="lbl">${T('הועבר לחיסכון')}</div><b class="v">${f0(m.saved)}</b><span class="sub">${T('פיקדונות, קופות גמל וחיסכון')}</span></div>` : ''}</div>`;
  /* the one-line verdict at the top */
  const verdict = m.net < 0 ? T('החודש יצא יותר ממה שנכנס, ב-{a}.', { a: f0(-m.net) })
    : m.rate >= 20 ? T('חודש טוב: נשארו {p}% מההכנסה.', { p: m.rate }) : T('נשארו {a}, {p}% מההכנסה. היעד המומלץ הוא 20%.', { a: f0(m.net), p: m.rate ?? 0 });
  const top = `<ul class="sum-bars">${m.top.map(x => `<li><span class="txd">${cic(x.cat)}${esc(L(x.cat))}</span><span class="num">${f0(x.amount)}</span><span class="sb"><i style="width:${Math.round(x.share * 100)}%;background:${colOf(x.cat)}"></i></span><span class="small num">${Math.round(x.share * 100)}%</span></li>`).join('')}</ul>`;
  const chg = (l, cls) => l.map(x => `<li><span class="txd">${cic(x.cat)}${esc(L(x.cat))}</span><b class="num ${cls}">${x.diff > 0 ? '+' : '−'}${f0(Math.abs(x.diff))}</b><span class="small">${T('היה {a}', { a: f0(x.prev) })}</span></li>`).join('');
  const changes = m.prev.has ? (m.ups.length || m.downs.length ? `${m.ups.length ? `<h3 class="sum-h">${T('עלה')}</h3><ul class="sum-ch">${chg(m.ups, 'neg')}</ul>` : ''}${m.downs.length ? `<h3 class="sum-h">${T('ירד')}</h3><ul class="sum-ch">${chg(m.downs, 'pos')}</ul>` : ''}` : `<p class="small">${T('אין שינויים גדולים מהחודש הקודם.')}</p>`) : `<p class="small">${T('אין נתונים לחודש הקודם להשוואה.')}</p>`;
  const big = `<ul class="sum-ch">${m.biggest.map(x => `<li><span class="txd">${cic(x.cat)}<span>${esc(x.desc)}<span class="small"> · ${dSh(x.date)}</span></span></span><b class="num">${f0(x.amount)}</b><span></span></li>`).join('')}</ul>`;
  const bud = m.budgets ? (m.over.length ? `<ul class="sum-ch">${m.over.map(x => `<li><span class="txd">${cic(x.cat)}${esc(L(x.cat))}</span><b class="num neg">+${f0(x.over)}</b><span class="small num">${T('{a} מתוך {b}', { a: f0(x.spent), b: f0(x.budget) })}</span></li>`).join('')}</ul>${m.within ? `<p class="small">${T('ועוד {n} קטגוריות בתוך התקציב.', { n: m.within })}</p>` : ''}` : `<p class="small pos">${T('כל {n} הקטגוריות עם תקציב נשארו בתוכו. כל הכבוד!', { n: m.budgets })}</p>`) : `<p class="small">${T('לא הוגדר תקציב. אפשר להגדיר במסך התקציב.')}</p><button class="sm" data-go="budget">${T('לתקציב')}</button>`;
  return `<div class="stack16 sum">${head}
    <div class="print-only sum-ph"><b>Money Plan</b> · ${T('סיכום {m}', { m: mName(ym) })}</div>
    <div class="alert sum-v"><span class="dot" style="background:${m.net < 0 ? 'var(--bad)' : m.rate >= 20 ? 'var(--good)' : 'var(--warn)'}"></span><div class="body"><b>${verdict}</b>${cur ? ` <span class="small">${T('החודש עוד לא נגמר, אז הסיכום חלקי.')}</span>` : ''}</div></div>
    ${kpis}
    <div class="grid2">${win(T('לאן הלך הכסף'), top)}${win(T('מה השתנה מהחודש הקודם'), changes)}</div>
    <div class="grid2">${win(T('ההוצאות הגדולות'), big)}${win(T('תקציב'), bud)}</div>
    <p class="small print-only">${T('הופק ב-{d} · {n} תנועות', { d: dHe(TODAY), n: m.count })}</p></div>`;
}
function goalModal(id) {
  const g = (st.goals || []).find(x => x.id === id); if (!g) return;
  openModal(`<h2>${T('עריכת יעד')}</h2>${goalForm('goalEdit', g).replace('<form ', `<form data-gid="${esc(g.id)}" `)}<div class="row" style="margin-top:14px"><button data-act="close">${T('ביטול')}</button></div>`);
}
const homeGoals = () => {
  if (!(st.goals || []).length) return '';
  const plan = MP.goalPlan(st, TODAY), top = plan.goals.filter(x => x.status !== 'done').slice(0, 3);
  return `<section class="panel"><div class="ph"><h2>${T('יעדי חיסכון')}</h2><button class="sm" data-go="goals">${T('לכל היעדים')}</button></div>${top.length ? `<ul class="gl-l">${top.map(x => `<li><div class="goal-h"><b>${esc(x.g.name)}</b><span class="small num">${f0(x.g.saved)} / ${f0(x.g.target)}</span></div><div class="mt"><i style="width:${x.pct}%"></i></div><span class="small">${x.monthly ? T('{m} בחודש', { m: f0(x.monthly) }) + ' · ' : ''}${x.etaDate ? T('יושג בערך ב{m}', { m: mName(x.etaDate.slice(0, 7)) }) : T(GST[x.status][1])}</span></li>`).join('')}</ul>` : `<p class="small">${T('כל היעדים הושגו.')}</p>`}</section>`;
};

/* ---------- budget ---------- */
function vBudget() {
  const ym = ui.ym, v = MP.budgetView(st, ym), b = st.settings.budgets || {}, g = +st.settings.goal || 0;
  const rows = [...MP.CAT_OUT, MP.CAT_NODETAIL].map(c => [c, v.byCat[c] || 0, +b[c] || 0]).filter(r => r[1] || r[2] || MP.CAT_OUT.includes(r[0])).sort((x, y) => y[1] - x[1] || y[2] - x[2]);
  const mx = Math.max(1, ...rows.map(r => Math.max(r[1], r[2])));
  const cats = rows.map(([c, x, bb]) => { const s = bb ? (x > bb ? 'over' : x > bb * .85 ? 'warn' : '') : ''; return `<div class="crow${x || bb ? '' : ' dim'}" style="--c:${colOf(c)}"><span>${cic(c)}${esc(L(c))}</span><div class="mt"><i class="${s}" style="width:${Math.max(0, x) / mx * 100}%"></i>${bb ? `<u style="inset-inline-start:${Math.min(bb / mx * 100, 99.5)}%"></u>` : ''}</div><span class="cv num">${f0(x)}${bb ? `<small class="${s === 'over' ? 'neg' : 'small'}">${s === 'over' ? T('{a} מעל', { a: f0(x - bb) }) : T('{a} נשאר', { a: f0(bb - x) })}</small>` : ''}</span><label><span class="sr">${T('תקציב ל{c}', { c: esc(L(c)) })}</span><input type="number" min="0" step="any" inputmode="decimal" data-bud="${esc(c)}" value="${bb || ''}" placeholder="${T('תקציב')}"></label></div>`; }).join('');
  const ms = [...Array(6)].map((_, k) => MP.addM(ym, k - 5)), TT = ms.map(m => [m, MP.budgetView(st, m)]), tm = Math.max(1, ...TT.map(([, t]) => Math.max(t.inc, t.exp)));
  const trend = TT.map(([m, t]) => `<div class="trow"><span>${esc(new Date(+m.slice(0, 4), +m.slice(5) - 1, 1).toLocaleDateString(LOC, { month: 'short', year: '2-digit' }))}</span><div class="tb"><i class="ti" style="width:${t.inc / tm * 100}%"></i><i class="to" style="width:${t.exp / tm * 100}%"></i></div><span class="cv num ${t.net < 0 ? 'neg' : ''}">${t.inc || t.exp ? sgn0(t.net) : '–'}</span></div>`).join('');
  let n = 0, w = 0; for (const [c, x] of Object.entries(v.byCat)) (MP.NEEDS.includes(c) ? n += x : w += x);
  const keep = v.net, goalTxt = !g ? T('הגדירו יעד חיסכון חודשי כדי לעקוב אחריו.') : !v.inc ? T('עוד אין הכנסות בחודש הזה.') : keep >= g ? `<span class="f ok">${T('היעד הושג')}</span> ${T('נשארו {a}, {b} מעל היעד.', { a: f0(keep), b: f0(keep - g) })}` : `<span class="f warn">${T('חסרים {a}', { a: f0(g - Math.max(keep, 0)) })}</span> ${T('כדי לחסוך {g}, צריך להוציא עד {m}.', { g: f0(g), m: f0(Math.max(v.inc - g, 0)) })}`;
  return `<div class="stack16">
    <div class="row" style="justify-content:space-between">${mnav(ym)}</div>
    <div class="kpis"><div class="kpi"><div class="lbl">${T('הכנסות')}</div><b class="v pos">${f0(v.inc)}</b>${+st.settings.planInc > 0 ? `<span class="sub">${T('מתוכנן {a} בחודש', { a: f0(+st.settings.planInc) })}</span>` : ''}</div><div class="kpi"><div class="lbl">${T('הוצאות')}</div><b class="v">${f0(v.exp)}</b><span class="sub">${T('לפי מועד העסקה')}</span></div><div class="kpi"><div class="lbl">${T('נשאר')}</div><b class="v ${v.net < 0 ? 'neg' : ''}">${f0(v.net)}</b>${v.saved ? `<span class="sub">${T('מתוכם הועברו לחיסכון {a}', { a: f0(v.saved) })}</span>` : ''}</div><div class="kpi"><div class="lbl">${T('צרכים מול רצונות')}</div><span style="font-size:20px;font-weight:700">${T('צרכים {a}% · רצונות {b}%', { a: v.exp ? Math.round(n / v.exp * 100) : 0, b: v.exp ? Math.round(w / v.exp * 100) : 0 })}</span><span class="sub">${T('מתוך ההוצאות. צרכים: דיור, מזון, תחבורה, חשבונות, ביטוח, בריאות, חינוך, חובות')}</span></div></div>
    <div class="grid2">${win(T('לאן הולך הכסף'), cats, T('הקלידו תקציב לכל קטגוריה'))}
    <div class="stack16">${win(T('יעד חיסכון'), `<div class="row"><label>${T('יעד חיסכון חודשי')}<input id="goal" type="number" min="0" step="any" value="${g || ''}" placeholder="0"></label><button data-act="goal20">${T('20% מההכנסה')}</button></div><p style="margin-top:10px">${goalTxt}</p>`)}
    ${win(T('6 חודשים אחרונים'), `<div class="leg" style="margin-bottom:6px"><span><i class="sw" style="background:var(--good)"></i>${T('הכנסות')}</span><span><i class="sw" style="background:var(--accent)"></i>${T('הוצאות')}</span></div>${trend}`)}</div></div></div>`;
}

/* ---------- accounts ---------- */
function vAccounts() {
  const today = TODAY;
  const rows = st.accounts.map(a => {
    const isCard = a.type === 'card', liq = ['bank', 'cash'].includes(a.type);
    const bal = isCard ? MP.netWorth(st, today).items.find(i => i.acc.id === a.id)?.value : liq ? MP.balanceAt(st, a, today) : a.balance;
    const n = st.txns.filter(t => t.acc === a.id).length;
    return `<div class="acc-row">
      <label>${T('שם')}<input data-af="${esc(a.id)}|name" value="${esc(a.name)}"></label>
      <label>${T('סוג')}<select data-af="${esc(a.id)}|type">${Object.keys(MP.ACC_TYPES).map(k => `<option value="${k}"${k === a.type ? ' selected' : ''}>${typeName(k)}</option>`).join('')}</select></label>
      ${isCard ? `<label>${T('יום חיוב בחודש')}<input type="number" min="1" max="28" data-af="${esc(a.id)}|billingDay" value="${MP.billingDayOf(st, a)}"></label><label>${T('משולם מחשבון')}<select data-af="${esc(a.id)}|payFrom"><option value="">${T('כל חשבון')}</option>${st.accounts.filter(x => x.type === 'bank').map(x => `<option value="${esc(x.id)}"${x.id === a.payFrom ? ' selected' : ''}>${esc(x.name)}</option>`).join('')}</select></label>`
        : `<label>${['loan', 'mortgage'].includes(a.type) ? T('יתרת חוב') : T('יתרה')}<input type="number" step="any" data-af="${esc(a.id)}|balance" value="${a.balance ?? ''}" placeholder="${T('לא ידוע')}"></label><label>${T('נכון לתאריך')}<input type="date" data-af="${esc(a.id)}|balAsOf" value="${a.balAsOf || ''}"></label>`}
      <button class="sm" data-delacc="${esc(a.id)}">${T('מחק')}</button>
      <p class="small" style="grid-column:1/-1">${T('{n} תנועות', { n })}${isCard ? ' · ' + T('חוב פתוח בכרטיס: {a}', { a: f0(-(bal || 0)) }) : liq && bal !== null ? ' · ' + T('יתרה היום: {a}', { a: f0(bal) }) + (a.balSrc === 'file' ? T(' (מתוך קובץ הבנק)') : a.balSrc === 'sync' ? T(' (מהסנכרון האחרון)') : '') : ''}${a.sync && st.conns.some(c => c.id === a.sync) ? ' · ' + T('מסונכרן אוטומטית') : ''}</p></div>`;
  }).join('');
  return bankWin() + win(T('החשבונות שלך'), `${rows || `<p class="small">${T('עוד אין חשבונות.')}</p>`}
    <h3>${T('חשבון חדש')}</h3><div class="row"><label>${T('שם')}<input id="naN" placeholder="${esc(T('למשל: עו"ש בנק'))}"></label><label>${T('סוג')}<select id="naT">${Object.keys(MP.ACC_TYPES).map(k => `<option value="${k}">${typeName(k)}</option>`).join('')}</select></label><button class="pri" data-act="add-acc">${T('הוספה')}</button></div>
    <p class="small" style="margin-top:10px">${T('ביתרת עו"ש: אם בקובץ הבנק יש עמודת יתרה, היא תתעדכן לבד. תנועות שנקלטו אחרי תאריך היתרה מתווספות אליה. בכרטיס אשראי החוב מחושב מהפירוט, כולל תשלומים עתידיים.')}</p>`);
}

/* ---------- automatic bank sync (Windows program only) ---------- */
const BANK = window.moneyplanBank || null;
const STEP = { INITIALIZING: 'מכין את הדפדפן…', START_SCRAPING: 'פותח את אתר הבנק…', LOGGING_IN: 'נכנס לחשבון…', LOGIN_SUCCESS: 'נכנס. מוריד תנועות…', LOGIN_FAILED: 'הכניסה נכשלה', CHANGE_PASSWORD: 'הבנק מבקש להחליף סיסמה', END_SCRAPING: 'מסיים…', TERMINATING: 'סוגר את הדפדפן…' };
const ERR = {
  INVALID_PASSWORD: 'הבנק דחה את פרטי הכניסה. בדקו את שם המשתמש והסיסמה ועדכנו אותם.',
  CHANGE_PASSWORD: 'הבנק מבקש להחליף סיסמה. היכנסו לאתר הבנק בדפדפן, החליפו סיסמה ועדכנו אותה כאן.',
  ACCOUNT_BLOCKED: 'הבנק חסם את הכניסה. פנו לבנק כדי לשחרר את החסימה.',
  TIMEOUT: 'אתר הבנק לא הגיב בזמן. ייתכן שהבנק ביקש קוד חד-פעמי (SMS). סמנו "להציג את חלון הבנק", נסו שוב והקלידו את הקוד בחלון שנפתח.',
  TWO_FACTOR_RETRIEVER_MISSING: 'הבנק מבקש קוד חד-פעמי (SMS). סמנו "להציג את חלון הבנק", נסו שוב והקלידו את הקוד בחלון שנפתח.',
  NO_BROWSER: 'לא נמצא Chrome או Edge במחשב. התקינו אחד מהם ונסו שוב.',
  NO_CREDENTIALS: 'פרטי הכניסה לא שמורים במחשב הזה (למשל אחרי טעינת גיבוי). הזינו אותם שוב.',
  NO_ENCRYPTION: 'Windows לא מאפשר כרגע הצפנה, ולכן פרטי הכניסה לא נשמרו.',
  MISSING_FIELD: 'חסר שדה בפרטי הכניסה.',
  BUSY: 'סנכרון אחר עדיין רץ. חכו שיסתיים.',
  GENERIC: 'הסנכרון נכשל. ייתכן שאתר הבנק השתנה והחיבור הלא-רשמי צריך עדכון. בינתיים אפשר לייבא קובץ CSV מהבנק.'
};
const errText = t => T(ERR[t] || ERR.GENERIC);
const when = s => s ? new Date(s).toLocaleString(LOC, { day: 'numeric', month: 'numeric', year: 'numeric', hour: '2-digit', minute: '2-digit' }) : '';
const UNOFFICIAL = () => `<div class="finding" style="background:var(--warn-soft);border-color:transparent"><div class="dot" style="background:var(--warn)"></div><div class="body small" style="color:var(--ink)"><b>${T('חיבור לא רשמי, על אחריותכם')}</b><br>${T('הבנקים לא מציעים חיבור רשמי לאנשים פרטיים. התוכנה נכנסת לאתר הבנק בשמכם עם שם המשתמש והסיסמה שלכם, בחלון דפדפן נסתר במחשב הזה, בעזרת הספרייה החופשית israeli-bank-scrapers. זה עלול להפסיק לעבוד כשהבנק משנה את האתר, וייתכן שתנאי השימוש של הבנק לא מתירים זאת.')}<br>${T('פרטי הכניסה מוצפנים בהצפנה של Windows ונשמרים רק במחשב הזה. הם נשלחים רק לאתר הבנק עצמו, ולא לשום מקום אחר. הם לא נכללים בקובץ הגיבוי.')}</div></div>`;

function bankWin() {
  if (!BANK) return win(T('חיבור אוטומטי לבנק'), `<p class="small">${T('באתר מייבאים את התנועות מקובץ CSV שמורידים מאתר הבנק או חברת האשראי.')}</p>`);
  const info = ui.bankInfo || {};
  const rows = st.conns.map(c => {
    const accs = Object.values(c.accMap || {}).filter(id => st.accounts.some(a => a.id === id)).map(accName);
    const run = ui.syncing === c.id, saved = !info.saved || info.saved.includes(c.id);
    const status = run ? `<span class="f acc">${esc(T(STEP[ui.syncStep] || 'מסנכרן…'))}</span>`
      : !saved ? `<span class="f warn">${T('צריך להזין פרטי כניסה')}</span>`
      : c.lastError ? `<span class="f bad">${T('הסנכרון האחרון נכשל')}</span>`
      : c.lastOk ? `<span class="f ok">${T('סונכרן {d}', { d: when(c.lastOk) })}</span>` : `<span class="f gray">${T('עוד לא סונכרן')}</span>`;
    const res = c.lastResult && !c.lastError ? `<div class="small">${T('בסנכרון האחרון: {a} תנועות חדשות, {d} כבר היו', { a: c.lastResult.added, d: c.lastResult.dup })}${c.lastResult.pending ? ' · ' + T('{n} בהמתנה (ייקלטו כשיאושרו)', { n: c.lastResult.pending }) : ''}</div>` : '';
    const err = c.lastError && !run ? `<div class="small" style="color:var(--bad);margin-top:4px">${esc(errText(c.lastError.type))}${c.lastError.msg ? `<br><span class="small">${T('פרטים טכניים')}: ${esc(c.lastError.msg)}</span>` : ''}</div>` : '';
    return `<div class="finding"><div class="dot" style="background:${c.lastError ? 'var(--bad)' : 'var(--accent)'}"></div><div class="body">
      <b>${esc(c.name || MP.bankName(c.company))}</b>${c.name && c.name !== MP.bankName(c.company) ? ` · <span class="small">${esc(MP.bankName(c.company))}</span>` : ''} ${status}
      <div class="small">${accs.length ? T('חשבונות: {a}', { a: accs.map(esc).join(', ') }) : T('החשבונות ייווצרו בסנכרון הראשון.')}</div>${res}${err}
      <div class="acts"><button class="sm pri" data-bsync="${esc(c.id)}"${ui.syncing ? ' disabled' : ''}>${T('סנכרון עכשיו')}</button><button class="sm" data-bedit="${esc(c.id)}"${run ? ' disabled' : ''}>${T('עדכון פרטי כניסה')}</button>
      <label class="ck small"><input type="checkbox" data-bshow="${esc(c.id)}"${c.showBrowser ? ' checked' : ''}>${T('להציג את חלון הבנק')}</label>
      <button class="sm" data-bdel="${esc(c.id)}"${run ? ' disabled' : ''}>${T('ניתוק')}</button></div></div></div>`;
  }).join('');
  const warn = info.encryption === false ? `<p class="small" style="color:var(--bad)">${errText('NO_ENCRYPTION')}</p>` : info.browser === false ? `<p class="small" style="color:var(--bad)">${errText('NO_BROWSER')}</p>` : '';
  return win(T('חיבור אוטומטי לבנק ולאשראי'), `${UNOFFICIAL()}${warn}${rows}
    <div class="row" style="margin-top:4px"><button class="pri" data-act="bk-new">${T('+ חיבור בנק או כרטיס')}</button>${st.conns.length > 1 ? `<button data-act="bk-all"${ui.syncing ? ' disabled' : ''}>${T('סנכרון הכול')}</button>` : ''}</div>
    <p class="small" style="margin-top:10px">${T('התנועות עוברות את אותה בדיקה כמו ייבוא קובץ: מה שכבר קיים לא נוסף שוב, וכפילויות חשודות עוברות לבדיקה. תנועות שעדיין בהמתנה בבנק ייקלטו בסנכרון הבא, אחרי שיאושרו.')}</p>`, T('לא רשמי'));
}
const fieldsHtml = co => (MP.BANKS[co] || { fields: [] }).fields.map(f => `<label>${T(MP.BANK_FIELDS[f])}<input data-bf="${f}" type="${f === 'password' ? 'password' : f === 'email' ? 'email' : 'text'}" autocomplete="off" spellcheck="false"${f === 'phoneNumber' ? ' placeholder="+9725…"' : ''}></label>`).join('');
const accChoices = co => { const k = (MP.BANKS[co] || {}).kind; return `<option value="">${T('חשבון חדש (ייווצר לבד)')}</option>` + st.accounts.filter(a => a.type === k).map(a => `<option value="${esc(a.id)}">${esc(a.name)}</option>`).join(''); };
function openConnect(id) {
  const c = id && st.conns.find(x => x.id === id), co = c ? c.company : 'leumi';
  const opts = kind => Object.entries(MP.BANKS).filter(([, b]) => b.kind === kind).map(([k]) => `<option value="${k}"${k === co ? ' selected' : ''}>${esc(MP.bankName(k))}</option>`).join('');
  openModal(`<h2>${c ? T('עדכון פרטי כניסה') : T('חיבור לבנק או לכרטיס אשראי')}</h2>${UNOFFICIAL()}
    <div class="fm"><label>${T('בנק או חברת אשראי')}<select id="bkCo"${c ? ' disabled' : ''}><optgroup label="${esc(T('בנקים'))}">${opts('bank')}</optgroup><optgroup label="${esc(T('כרטיסי אשראי'))}">${opts('card')}</optgroup></select></label>
    ${c ? '' : `<label>${T('שם לחיבור')}<input id="bkName" value="${esc(MP.bankName(co))}"></label><label>${T('לאיזה חשבון?')}<select id="bkAcc">${accChoices(co)}</select></label>
    <label>${T('בסנכרון הראשון, כמה זמן אחורה')}<select id="bkMonths">${[1, 3, 6, 12].map(m => `<option value="${m}"${m === 3 ? ' selected' : ''}>${T('{n} חודשים', { n: m })}</option>`).join('')}</select></label>`}</div>
    <h3>${T('פרטי הכניסה לאתר הבנק')}</h3><div class="fm" id="bkFields">${fieldsHtml(co)}</div>
    <label class="ck" style="margin-top:8px"><input type="checkbox" id="bkShow"${c && c.showBrowser ? ' checked' : ''}>${T('להציג את חלון הבנק בזמן הסנכרון (כדי להקליד קוד SMS אם הבנק מבקש)')}</label>
    <div class="row" style="margin-top:12px"><button class="pri" data-act="bk-save" data-id="${c ? c.id : ''}">${c ? T('שמירה וסנכרון') : T('חיבור וסנכרון')}</button><button data-act="close">${T('ביטול')}</button></div>
    <p class="small" id="bkMsg" style="color:var(--bad);margin-top:8px"></p>`);
}
async function saveConnect(b) {
  const id = b.dataset.id, old = id && st.conns.find(x => x.id === id);
  const co = old ? old.company : $('#bkCo').value, creds = {};
  for (const i of $$('[data-bf]')) creds[i.dataset.bf] = i.value;
  const miss = MP.BANKS[co].fields.find(f => !String(creds[f] || '').trim());
  if (miss) { $('#bkMsg').textContent = T('חסר: {f}', { f: T(MP.BANK_FIELDS[miss]) }); $(`[data-bf="${miss}"]`).focus(); return; }
  const c = old || { id: 'c' + MP.newId(), company: co, name: ($('#bkName').value || '').trim() || MP.bankName(co), target: $('#bkAcc').value || null, months: +$('#bkMonths').value || 3, accMap: {}, created: new Date().toISOString() };
  c.showBrowser = $('#bkShow').checked;
  b.disabled = true;
  const r = await BANK.save(c.id, co, creds).catch(e => ({ success: false, errorType: 'GENERIC', errorMessage: e.message }));
  for (const i of $$('[data-bf]')) i.value = '';
  if (!r || !r.success) { b.disabled = false; $('#bkMsg').textContent = errText(r && r.errorType); return; }
  if (!old) st.conns.push(c);
  c.lastError = null; save(); closeModal(); await refreshBank(); syncConn(c.id);
}
async function refreshBank() {
  if (!BANK) return;
  try { ui.bankInfo = await BANK.info(); } catch (e) { ui.bankInfo = null; return; }
  /* login details whose connection is gone (deleted, or data wiped) are removed from the computer */
  for (const id of ui.bankInfo.saved || []) if (!st.conns.some(c => c.id === id)) BANK.forget(id);
  if (ui.view === 'accounts' && $('#ov').hidden) render();
}
async function syncConn(id) {
  const c = st.conns.find(x => x.id === id); if (!c || ui.syncing) return null;
  ui.syncing = id; ui.syncStep = null; render();
  let r; try { r = await BANK.sync(id, { startDate: MP.syncStart(c, TODAY), showBrowser: !!c.showBrowser }); } catch (e) { r = { success: false, errorType: 'GENERIC', errorMessage: e.message }; }
  ui.syncing = null; ui.syncStep = null;
  const cc = st.conns.find(x => x.id === id); if (!cc) { render(); return null; }
  if (r && r.success) {
    const s = MP.applySync(st, cc, r, new Date().toISOString(), TODAY);
    cc.lastResult = { added: s.added, dup: s.dup, pending: s.pending };
    save(); render();
    toast(T('{b}: {a} תנועות חדשות.', { b: cc.name, a: s.added }) + (s.review ? ' ' + T('{n} מחכות לבדיקה.', { n: s.review }) : ''));
    return s;
  }
  cc.lastSync = new Date().toISOString(); cc.lastError = { type: (r && r.errorType) || 'GENERIC', msg: ((r && r.errorMessage) || '').slice(0, 300) };
  save(); render(); toast(cc.name + ': ' + errText(cc.lastError.type));
  return null;
}
async function syncAll() { for (const c of st.conns.slice()) { if (ui.syncing) break; await syncConn(c.id); } }
function otpModal(p) {
  openModal(`<h2>${T('קוד חד-פעמי')}</h2><p class="small">${T('הבנק שלח קוד ב-SMS. הקלידו אותו כאן כדי להמשיך.')}</p>
    <div class="fm" style="margin-top:10px"><label>${T('קוד')}<input id="otpCode" inputmode="numeric" autocomplete="one-time-code"></label></div>
    <div class="row" style="margin-top:12px"><button class="pri" data-act="otp-ok" data-n="${p.n}">${T('אישור')}</button><button data-act="otp-no" data-n="${p.n}">${T('ביטול')}</button></div>`);
}
if (BANK) {
  BANK.onProgress(p => { if (p && p.id === ui.syncing) { ui.syncStep = p.type; if ($('#ov').hidden) render(); } });
  BANK.onOtp(p => otpModal(p));
}

/* ---------- settings ---------- */
function openSettings() {
  const s = st.settings;
  openModal(`<h2>${T('הגדרות')}</h2>
    <div class="fm" style="margin-top:12px"><label>${T('שפה')}<select id="sLang"><option value="he"${MP.lang === 'he' ? ' selected' : ''}>עברית</option><option value="en"${MP.lang === 'en' ? ' selected' : ''}>English</option></select></label>
    <label>${T('מטבע ראשי לסיכומים')}<select id="sCur">${curOpts(s.cur)}</select></label>
    ${Object.keys(CURS).filter(c => c !== s.cur).map(c => `<label>${T('שער: 1 {c} = ? {m}', { c, m: s.cur })}<input type="number" min="0" step="any" data-fx="${c}" value="${s.fx[c] || ''}" placeholder="${T('למשל 3.70')}"></label>`).join('')}
    <label>${T('כרית ביטחון בעו"ש')}<input id="sBuf" type="number" min="0" step="any" value="${s.buffer || ''}" placeholder="0"></label></div>
    <p class="small" style="margin-top:6px">${T('שער ההמרה משמש רק לתנועות שנרשמו במטבע אחר.')} <a href="https://www.boi.org.il/roles/markets/exchangerates/" target="_blank" rel="noopener">${T('שערים יציגים של בנק ישראל')}</a>. ${fx.last ? `<button type="button" class="link" data-act="fx-fill">${T('מילוי לפי השערים העדכניים')}</button>. ` : ''}${T('כרית הביטחון היא הסכום שתמיד יישאר בעו"ש, והיא מורדת מהסכום הפנוי להקצאה.')}</p>
    <div class="row" style="margin-top:12px"><button class="pri" data-act="save-settings">${T('שמירה')}</button><button data-act="close">${T('סגירה')}</button></div>
    ${gsSection()}
    <div class="sect"><b>${T('גיבוי והעברה')}</b><p class="small">${gs.on ? T('קובץ גיבוי הוא עותק נוסף של הנתונים, שנשמר אצלכם במחשב.') : T('הנתונים נשמרים רק במכשיר הזה. קובץ גיבוי מאפשר להעביר אותם למחשב אחר, לטלפון או לדפדפן אחר.')}</p>
      <div class="row" style="margin-top:8px"><button data-act="backup">${T('שמירת גיבוי')}</button><label class="btn" style="color:var(--ink)">${T('טעינת גיבוי')}<input id="bload" type="file" accept=".json,application/json" hidden></label></div></div>
    ${window.moneyplanDesktop ? '' : `<div class="sect"><b>${T('קיצור דרך לאתר')}</b><p class="small">${T('אפשר להוסיף את האתר למסך הבית או למחשב כמו אפליקציה, בלי להוריד שום תוכנה (בכרום או Edge: כפתור "התקנה" למעלה, או בתפריט › "התקנת אפליקציה"; באייפון: שיתוף › "הוספה למסך הבית").')}</p></div>`}
    <div class="sect"><b>${T('משק בית לדוגמה')}</b><p class="small">${T('טוען נתונים פיקטיביים: שני חשבונות, כרטיס אשראי, משכורות, שכירות, משכנתא, זיכוי וקנייה ב-12 תשלומים. הנתונים שלכם יימחקו.')}</p><div class="row" style="margin-top:8px"><button data-act="demo">${T('טעינת הדוגמה')}</button></div></div>
    <div class="sect"><b>${T('מחיקת כל הנתונים')}</b><p class="small">${T('מוחק את כל החשבונות, התנועות וההגדרות במכשיר הזה. אי אפשר לבטל.')}${gs.on ? ' ' + T('המכשיר גם יתנתק מ-Google, והעותק ב-Google Drive יישאר.') : ''}</p><div class="row" style="margin-top:8px"><button data-act="wipe" id="wipe">${T('מחק הכול')}</button></div></div>`);
}
function backupObj() {
  const raw = {}; for (const i of st.imports) { try { const r = localStorage.getItem(LK + 'raw:' + i.id); if (r) raw[i.id] = JSON.parse(r); } catch (e) { } }
  return { app: 'moneyplan', v: 2, saved: new Date().toISOString(), state: JSON.parse(JSON.stringify(st, (k, v) => k.startsWith('_') ? undefined : v)), raw };
}
function backup() {
  const o = backupObj();
  const b = new Blob([JSON.stringify(o)], { type: 'application/json' }), a = document.createElement('a');
  a.href = URL.createObjectURL(b); a.download = 'money-plan-backup-' + TODAY + '.json'; document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 5000);
}
async function restore(file) {
  if (file.size > 100e6) { toast(T('הקובץ גדול מדי. נסו לייצא תקופה קצרה יותר.')); return; }
  let o; try { o = JSON.parse(await file.text()); } catch (e) { o = null; }
  if (!o || o.app !== 'moneyplan') { toast(T('זה לא קובץ גיבוי של Money Plan.')); return; }
  if (!applyBackup(o)) { toast(T('לא הצלחתי לקרוא את קובץ הגיבוי.')); return; }
  closeModal(); render(); toast(T('הגיבוי נטען.'));
}
/* replaces everything on this device with a backup (a file, or the copy in Google Drive) */
function applyBackup(o) {
  let next;
  /* a backup can come from anyone: MP.sanitize keeps only well-formed data */
  if (!o || typeof o !== 'object' || o.app !== 'moneyplan') return false;
  if (o.v === 2 && o.state && typeof o.state === 'object') next = MP.sanitize(o.state);
  else if (o.data && o.data.settings) next = MP.sanitize(MP.migrateV1(o.data));
  else return false;
  wipeAll(); st = next; MP.reconcile(st);
  const impIds = new Set(st.imports.map(i => i.id));
  for (const [id, r] of Object.entries(o.raw && typeof o.raw === 'object' ? o.raw : {})) { const c = MP.sanitizeRaw(r); if (impIds.has(id) && c) saveRaw(id, c); }
  save(); return true;
}
function loadDemo() {
  wipeAll(); st = MP.newState();
  const hh = window.MPSample.makeHousehold(TODAY, MP.lang), ids = {};
  for (const a of hh.accounts) ids[a.key] = MP.addAccount(st, { name: a.name, type: a.type, last4: a.last4, balance: a.balance ?? null, balAsOf: a.balance ? TODAY : null, balSrc: a.balance ? 'manual' : null }).id;
  for (const a of hh.accounts) if (a.payFrom) st.accounts.find(x => x.id === ids[a.key]).payFrom = ids[a.payFrom];
  st.settings.fx = { USD: 3.74, EUR: 4.05 }; st.settings.buffer = 3000; st.settings.goal = 4000;
  st.settings.budgets = { 'מזון וסופר': 1800, 'אוכל בחוץ': 250, 'תחבורה ורכב': 600, 'קניות': 300 };
  for (const f of hh.files) { const an = MP.analyze(f.csv), r = MP.importRows(st, ids[f.acc], an, an.map, f.name, f.csv); st.accounts.find(x => x.id === ids[f.acc]).map = { ...an.map, names: an.names.join('|') }; saveRaw(r.imp.id, r.raw); }
  st.goals = []; MP.addGoal(st, { name: T('חופשה משפחתית'), target: 12000, saved: 3500, date: MP.addMonths(TODAY, 7) }); MP.addGoal(st, { name: T('קרן חירום'), target: 30000, saved: 9000 });
  st.demo = true; save(); closeModal(); ui.view = 'home'; ui.ym = TODAY.slice(0, 7); render();
}

/* ---------- sign in with Google: a copy in the person's own Google Drive ----------
   Optional. Without it everything works as before (data only on this device). Signed in, every change is
   uploaded to a hidden app folder in the person's Drive, and opening the site on another device loads it.
   The token is short-lived; when it runs out the site quietly asks Google again (no password if still signed in). */
const GS = window.MPSync;
const gsOn = () => !!(GS && GS.CLIENT_ID) && /^https?:$/.test(location.protocol);
let gs = {}; try { const o = JSON.parse(localStorage.getItem(GK)); if (o && typeof o === 'object') gs = o; } catch (e) { }
const gx = { busy: false, again: false, status: '', rev: 0, timer: null, pending: null, note: '' };
const gsKeep = () => { try { localStorage.setItem(GK, JSON.stringify(gs)); } catch (e) { } };
const gsTok = () => gs.on && typeof gs.tok === 'string' && gs.exp > Date.now() ? gs.tok : null;
const ssGet = k => { try { return sessionStorage.getItem(LK + k); } catch (e) { return null; } };
const ssSet = (k, v) => { try { if (v == null) sessionStorage.removeItem(LK + k); else sessionStorage.setItem(LK + k, v); return true; } catch (e) { return false; } };
/* called by save(): the copy in Drive is now behind */
function gsChanged() {
  if (!gs.on || (st && st.demo)) return;
  gx.rev++; if (!gs.dirty) { gs.dirty = true; gsKeep(); }
  clearTimeout(gx.timer); gx.timer = setTimeout(() => gsSync(), 2500);
}
/* Google sent the person back to the site with a token (or an error) after # */
function gsReturn() {
  if (!gsOn()) return;
  const expect = ssGet('gstate'), r = GS.readReturn(location.hash, expect);
  if (!r) return;
  ssSet('gstate', null);
  history.replaceState(null, '', location.pathname + location.search);
  if (r.error) {
    if (r.error === 'scope') gx.note = 'scope';
    else if (gs.on) gx.status = 'reauth';
    else if (r.error !== 'access_denied') gx.note = 'fail';
    return;
  }
  if (!gs.on) gx.first = true;
  gs.on = true; gs.tok = r.token; gs.exp = r.exp; gsKeep();
}
function gsSignIn(silent) {
  if (!gsOn()) return;
  writeNow();
  const state = GS.newState();
  if (!ssSet('gstate', state)) { toast(T('הדפדפן חוסם שמירה זמנית, ולכן אי אפשר להתחבר.')); return; }
  if (silent) ssSet('gtry', '1');
  location.assign(GS.authUrl({ clientId: GS.CLIENT_ID, redirect: GS.redirectUri(location), state, hint: gs.email, silent }));
}
function gsSignOut(msg) {
  if (gs.tok) GS.revoke(gs.tok);
  clearTimeout(gx.timer); gs = {}; gx.status = ''; gx.pending = null; gsKeep(); gsShow();
  if (msg) toast(msg);
}
const strip = (k, v) => k.startsWith('_') ? undefined : v;
const sameAs = o => { try { return !!o && o.v === 2 && JSON.stringify(MP.sanitize(o.state)) === JSON.stringify(MP.sanitize(JSON.parse(JSON.stringify(st, strip)))); } catch (e) { return false; } };
async function gsPush(tok, id) {
  const r0 = gx.rev, r = await GS.upload(tok, id, backupObj());
  gs.fileId = r.id; gs.base = r.modifiedTime; if (gx.rev === r0) gs.dirty = false;
}
function gsPull(o, f) {
  if (!applyBackup(o)) throw new Error('bad file');
  writeNow(); gs.dirty = false; gs.base = f.modifiedTime; gs.fileId = f.id;
  ui.view = ui.view === 'home' || !st.accounts.length ? 'home' : ui.view; render();
}
async function gsSync() {
  if (!gs.on) return;
  const tok = gsTok();
  if (!tok) { gx.status = 'reauth'; gsShow(); return; }
  if (gx.busy) { gx.again = true; return; }
  if (st.demo) {
    if (gs.base) { gx.status = 'demo'; gsShow(); return; }
    wipeAll(); writeNow(); ui.view = 'home'; render();   /* first sign-in while looking at the sample: the person's own data wins */
  }
  gx.busy = true; gx.status = 'sync'; gsShow();
  try {
    if (!gs.email) { gs.email = (await GS.who(tok)).email; gsKeep(); }
    const f = await GS.find(tok);
    const o = f && f.modifiedTime !== gs.base ? await GS.download(tok, f.id) : null;
    const what = GS.decide({ remote: f, base: gs.base, dirty: !!gs.dirty, localEmpty: GS.isEmpty(st), same: sameAs(o) });
    if (what === 'push') await gsPush(tok, f && f.id);
    else if (what === 'pull') { gsPull(o, f); toast(T('הנתונים מ-Google Drive נטענו.')); }
    else if (what === 'same' || what === 'none') { if (f) { gs.base = f.modifiedTime; gs.fileId = f.id; } if (what === 'same') gs.dirty = false; }
    else if (what === 'ask') { gx.pending = { o, f }; gsAsk(); }
    gs.at = Date.now(); gx.status = what === 'ask' ? 'ask' : 'ok'; gsKeep();
  } catch (e) {
    if (e instanceof GS.AuthError) { gs.tok = null; gsKeep(); gx.status = 'reauth'; }
    else { console.error(e); gx.status = 'err'; }
  }
  gx.busy = false; gsShow();
  if (gx.again) { gx.again = false; if (gs.dirty) gsSync(); }
}
const gsSum = s => T('{a} חשבונות, {t} תנועות, {g} יעדים', { a: (s.accounts || []).length, t: (s.txns || []).length, g: (s.goals || []).length });
function gsAsk() {
  const p = gx.pending; if (!p) return;
  const rs = p.o && p.o.state && typeof p.o.state === 'object' ? MP.sanitize(p.o.state) : MP.newState();
  const when = p.o && typeof p.o.saved === 'string' && !isNaN(Date.parse(p.o.saved)) ? new Date(p.o.saved).toLocaleString(LOC, { dateStyle: 'medium', timeStyle: 'short' }) : '';
  openModal(`<h2>${T('איזה נתונים לשמור?')}</h2>
    <p class="small">${T('ב-Google Drive שלכם יש נתונים שונים מאלה שבמכשיר הזה. בחרו אילו נתונים להמשיך איתם. הנתונים האחרים יוחלפו.')}</p>
    <div class="gs-cmp"><div><b>${T('ב-Google Drive')}</b><span class="small">${esc(gsSum(rs))}</span>${when ? `<span class="small">${esc(T('נשמר {d}', { d: when }))}</span>` : ''}</div>
    <div><b>${T('במכשיר הזה')}</b><span class="small">${esc(gsSum(st))}</span></div></div>
    <div class="row" style="margin-top:12px"><button class="pri" data-act="gs-remote">${T('הנתונים מ-Google Drive')}</button><button class="pri" data-act="gs-local">${T('הנתונים מהמכשיר הזה')}</button></div>
    <p class="small" style="margin-top:10px">${T('לא בטוחים?')} <button type="button" class="link" data-act="backup">${T('שמרו קודם קובץ גיבוי של המכשיר הזה')}</button>.</p>`);
}
async function gsChoose(remote) {
  const p = gx.pending, tok = gsTok(); gx.pending = null; closeModal();
  if (!p || !tok) { gsSync(); return; }
  try {
    if (remote) { gsPull(p.o, p.f); toast(T('הנתונים מ-Google Drive נטענו.')); }
    else { await gsPush(tok, p.f.id); toast(T('הנתונים מהמכשיר הזה נשמרו ב-Google Drive.')); }
    gs.at = Date.now(); gx.status = 'ok'; gsKeep();
  } catch (e) { gx.status = e instanceof GS.AuthError ? 'reauth' : 'err'; }
  gsShow();
}
async function gsDeleteDrive() {
  const tok = gsTok(); if (!tok) { gsSignIn(false); return; }
  try {
    const f = gs.fileId ? { id: gs.fileId } : await GS.find(tok);
    if (f) await GS.remove(tok, f.id);
    closeModal(); gsSignOut(T('הנתונים נמחקו מ-Google Drive, והמכשיר התנתק. הנתונים במכשיר הזה נשארו.'));
  } catch (e) { toast(T('המחיקה מ-Google Drive נכשלה. נסו שוב.')); }
}
const G_ICON = '<svg class="gic" viewBox="0 0 48 48" aria-hidden="true"><path fill="#EA4335" d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z"/><path fill="#4285F4" d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z"/><path fill="#FBBC05" d="M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z"/><path fill="#34A853" d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z"/></svg>';
function gsStatusText() {
  if (!gs.on) return '';
  return { sync: T('מסנכרן עם Google Drive…'), reauth: T('צריך להתחבר שוב ל-Google'), err: T('לא מסונכרן: אין חיבור ל-Google. ננסה שוב.'), demo: T('הסנכרון מושהה בזמן הצגת הדוגמה'), ask: T('מחכה לבחירה שלכם') }[gx.status]
    || (gs.at ? T('סונכרן עם Google Drive בשעה {t}', { t: new Date(gs.at).toLocaleTimeString(LOC, { hour: '2-digit', minute: '2-digit' }) }) : T('מחובר ל-Google'));
}
/* the button in the side bar and the line in Settings */
function gsShow() {
  const b = $('#gsBtn'); if (!b) return;
  b.hidden = !gsOn();
  if (!gsOn()) return;
  b.dataset.st = gs.on ? (gx.status || 'ok') : 'out';
  b.innerHTML = gs.on ? `${G_ICON}<span>${esc(gx.status === 'reauth' ? T('התחברות מחדש ל-Google') : gx.status === 'sync' ? T('מסנכרן…') : gx.status === 'err' ? T('לא מסונכרן') : T('מסונכרן ל-Drive'))}</span>` : `${G_ICON}<span>${esc(T('התחברות עם Google'))}</span>`;
  b.title = gs.on ? (gs.email ? gs.email + ' · ' : '') + gsStatusText() : T('שמירת הנתונים ב-Google Drive שלכם, כדי שיהיו זמינים בכל מכשיר');
  const s = $('#gsStat'); if (s) s.textContent = gsStatusText();
}
function gsSection() {
  if (!gsOn()) return '';
  if (!gs.on) return `<div class="sect"><b>${T('התחברות עם Google')}</b><p class="small">${T('התחברו עם חשבון Google, והנתונים יישמרו גם ב-Google Drive שלכם ויהיו זמינים בכל מכשיר שבו תתחברו. הם נשמרים בתיקייה מוסתרת של האפליקציה ב-Drive שלכם: אין לנו שרת, ואף אחד אחר לא מקבל אותם. בלי התחברות הכול ממשיך לעבוד כרגיל.')}</p>
    <div class="row" style="margin-top:8px"><button class="gbtn" data-act="gs-in">${G_ICON}${T('התחברות עם Google')}</button></div></div>`;
  return `<div class="sect"><b>${T('התחברות עם Google')}</b><p class="small">${gs.email ? T('מחובר בתור {e}.', { e: esc(gs.email) }) + ' ' : ''}<span id="gsStat">${esc(gsStatusText())}</span></p>
    <p class="small">${T('כל שינוי נשמר גם ב-Google Drive שלכם. במכשיר אחר, התחברו עם אותו חשבון והנתונים ייטענו.')}</p>
    <div class="row" style="margin-top:8px">${gx.status === 'reauth' ? `<button class="gbtn" data-act="gs-in">${G_ICON}${T('התחברות מחדש')}</button>` : `<button data-act="gs-sync">${T('סנכרון עכשיו')}</button>`}<button data-act="gs-out">${T('התנתקות')}</button><button data-act="gs-del" id="gsDel">${T('מחיקת הנתונים מ-Google Drive')}</button></div>
    <p class="small" style="margin-top:6px">${T('התנתקות משאירה את הנתונים במכשיר הזה וב-Google Drive.')}</p></div>`;
}
/* on start: use the token, or quietly get a new one once per visit */
function gsStart() {
  if (!gsOn()) { gsShow(); return; }
  if (gx.note) setTimeout(() => toast(gx.note === 'scope' ? T('כדי לשמור ב-Google Drive צריך לאשר את הגישה לתיקיית האפליקציה. נסו להתחבר שוב.') : T('ההתחברות ל-Google לא הצליחה. נסו שוב.')), 300);
  if (gs.on && !gsTok() && gx.status !== 'reauth' && navigator.onLine && !ssGet('gtry')) { gsSignIn(true); return; }
  if (gsTok()) ssSet('gtry', null);
  if (gx.first) setTimeout(() => toast(T('התחברתם ל-Google. מעכשיו הנתונים נשמרים גם ב-Google Drive שלכם.')), 300);
  gsShow(); gsSync();
}
window.addEventListener('online', () => { if (gs.on) gsSync(); });
document.addEventListener('visibilitychange', () => { if (!document.hidden && gs.on && !gx.busy && (gs.dirty || !gs.at || Date.now() - gs.at > 60e3)) gsSync(); });

/* ---------- events ---------- */
const armed = (b, label) => { if (b.dataset.armed === '1') return true; b.dataset.armed = '1'; b.textContent = T(label); return false; };
document.addEventListener('click', e => {
  const b = e.target.closest('button,[data-go]'); if (!b) return;
  const d = b.dataset;
  if (d.go) { closeModal(); go(d.go); return; }
  if (d.mode) { ui.txMode = d.mode; render(); return; }
  if (d.plan) { planModal(d.plan); return; }
  if (d.bill) { billModal(d.bill); return; }
  if (d.del) {
    const t = st.txns.find(x => x.id === d.del), p = !t && st.plans.find(x => x.id === d.del);
    if (!t && !p && (st._plans || []).some(x => x.id === d.del)) { toast(T('זו קנייה בתשלומים מקובץ. כדי להסיר אותה, מחקו את שורות התשלומים בתצוגת התזרים או בטלו את הייבוא.')); return; }
    const gone = MP.deleteTxn(st, d.del); save(); render();
    if (gone) toast(T('נמחק: {d}', { d: gone.desc }), T('ביטול'), () => { if (gone.fp) { st.deletedFps = st.deletedFps.filter(f => f !== gone.fp); st.txns.push(gone); } else st.plans.push(gone); MP.reconcile(st); save(); render(); });
    return;
  }
  if (d.sub !== undefined) {
    const i = d.sub.lastIndexOf('|'), key = d.sub.slice(0, i), mark = d.sub.slice(i + 1) || null, it = MP.subscriptions(st, TODAY).items.find(x => x.key === key), before = (st.settings.subs || {})[key] || null;
    MP.markSub(st, key, mark); save(); render();
    if (mark === 'cancel' && it) toast(T('סומן לביטול. זה יחסוך {a} בשנה.', { a: f0(it.yearly) }), T('ביטול'), () => { MP.markSub(st, key, before); save(); render(); });
    return;
  }
  if (d.ins) { MP.dismissInsight(st, d.ins, TODAY); save(); render(); return; }
  if (d.qok) { MP.confirmTxn(st, d.qok); save(); render(); return; }
  if (d.qskip) { (ui.qskip = ui.qskip || []).push(d.qskip); render(); return; }
  if (d.qreset) { ui.qskip = []; render(); return; }
  if (d.qall) { const ids = MP.quickList(st, TODAY).map(t => t.id); MP.confirmTxn(st, ids); save(); render(); toast(T('{n} תנועות אושרו.', { n: ids.length }), T('ביטול'), () => { for (const t of st.txns) if (ids.includes(t.id)) delete t.ok; save(); render(); }); return; }
  if (d.qc) { const [id, c] = d.qc.split('|'), t = st.txns.find(x => x.id === id); if (!t) return; if (c === t.cat) { MP.confirmTxn(st, id); save(); render(); } else learnCat(id, c); return; }
  if (d.res) { const [id, type, val] = d.res.split('|'); MP.resolve(st, id, type, val); save(); render(); return; }
  if (d.op) {
    const [id, status] = d.op.split('|'), o = MP.opportunities(st, TODAY).ops.find(x => x.id === id);
    MP.markAction(st, id, status || null, TODAY, o); save(); render(); if (status === 'done') toast(T('מעולה. החיסכון בפועל יימדד מהתנועות של החודשים הבאים.')); return;
  }
  if (d.undoimp) {
    const i = st.imports.find(x => x.id === d.undoimp); if (!i || !armed(b, 'לחצו שוב לאישור')) return;
    st.txns = st.txns.filter(t => t.imp !== i.id); st.imports = st.imports.filter(x => x.id !== i.id); dropRaw(i.id); MP.reconcile(st); save(); render(); toast(T('הייבוא של "{f}" בוטל.', { f: i.file })); return;
  }
  if (d.gadd) {
    const g = (st.goals || []).find(x => x.id === d.gadd), i = document.getElementById('gd-' + d.gadd), v = i ? parseFloat(i.value) : NaN;
    if (!g) return; if (!(v > 0)) { if (i) i.focus(); return; }
    g.saved = MP.round2(g.saved + v); save(); render();
    toast(g.saved >= g.target ? T('היעד "{n}" הושג!', { n: g.name }) : T('נוספו {a} ל"{n}".', { a: f0(v), n: g.name }), T('ביטול'), () => { g.saved = Math.max(0, MP.round2(g.saved - v)); save(); render(); });
    return;
  }
  if (d.gedit) { goalModal(d.gedit); return; }
  if (d.gdel) {
    const g = (st.goals || []).find(x => x.id === d.gdel); if (!g || !armed(b, 'לחצו שוב למחיקה')) return;
    const at = st.goals.indexOf(g); st.goals.splice(at, 1); save(); render();
    toast(T('היעד "{n}" נמחק.', { n: g.name }), T('ביטול'), () => { st.goals.splice(Math.min(at, st.goals.length), 0, g); save(); render(); });
    return;
  }
  if (d.bsync) { syncConn(d.bsync); return; }
  if (d.bedit) { openConnect(d.bedit); return; }
  if (d.bdel) {
    const c = st.conns.find(x => x.id === d.bdel); if (!c || !armed(b, 'לנתק? התנועות יישארו')) return;
    st.conns = st.conns.filter(x => x !== c); for (const a of st.accounts) if (a.sync === c.id) delete a.sync;
    if (BANK) BANK.forget(c.id); save(); render(); toast(T('החיבור נותק ופרטי הכניסה נמחקו מהמחשב. התנועות נשארו.')); return;
  }
  if (d.delacc) {
    const a = st.accounts.find(x => x.id === d.delacc); if (!a || !armed(b, 'למחוק עם כל התנועות?')) return;
    for (const i of st.imports.filter(x => x.acc === a.id)) dropRaw(i.id);
    st.txns = st.txns.filter(t => t.acc !== a.id); st.imports = st.imports.filter(x => x.acc !== a.id); st.plans = st.plans.filter(p => p.acc !== a.id); st.accounts = st.accounts.filter(x => x.id !== a.id);
    for (const x of st.accounts) if (x.payFrom === a.id) x.payFrom = null;
    for (const c of st.conns) { for (const k of Object.keys(c.accMap || {})) if (c.accMap[k] === a.id) delete c.accMap[k]; if (c.target === a.id) c.target = null; }
    MP.reconcile(st); save(); render(); return;
  }
  switch (d.act) {
    case 'settings': openSettings(); break;
    case 'fx-refresh': fxRefresh(); break;
    case 'fx-fill': for (const i of $$('[data-fx]')) { const v = fxForSettings($('#sCur').value, i.dataset.fx); if (v > 0) i.value = v; } break;
    case 'lang': setLang(MP.lang === 'en' ? 'he' : 'en'); MP.reconcile(st); render(); break;
    case 'evall': ui.evAll = !ui.evAll; render(); break;
    case 'rng': ui.range = +d.n === 90 ? 90 : 30; render(); break;
    case 'close': closeModal(); break;
    case 'demo': loadDemo(); toast(T('נטען משק בית לדוגמה.')); break;
    case 'clear-demo': wipeAll(); ui.view = 'home'; render(); if (gs.on) { gs.base = null; gs.dirty = false; gsKeep(); gsSync(); } break;
    case 'm-1': ui.ym = MP.addM(ui.ym, -1); render(); break;
    case 's-1': ui.sumYm = MP.addM(ui.sumYm || MP.addM(TODAY.slice(0, 7), -1), -1); render(); break;
    case 's+1': { const n = MP.addM(ui.sumYm || MP.addM(TODAY.slice(0, 7), -1), 1); if (n <= TODAY.slice(0, 7)) { ui.sumYm = n; render(); } break; }
    case 'print': window.print(); break;
    case 'sum-prev': ui.sumYm = MP.addM(TODAY.slice(0, 7), -1); go('sum'); break;
    case 'subf': ui.subF = d.n; render(); break;
    case 'calday': ui.calDay = d.n && d.n !== ui.calDay ? d.n : null; render(); break;
    case 'm+1': ui.ym = MP.addM(ui.ym, 1); render(); break;
    case 'do-import': doImport(); break;
    case 'cancel-import': ui.imp = ui.bud = ui.src = null; nextFile(); break;
    case 'do-budget': doBudget(); break;
    case 'close-rep': ui.reps = null; render(); break;
    case 'add-acc': { const n = $('#naN').value.trim(); if (!n) { $('#naN').focus(); return; } MP.addAccount(st, { name: n, type: $('#naT').value, cur: st.settings.cur }); save(); render(); break; }
    case 'goal20': { const v = MP.budgetView(st, ui.ym); if (!v.inc) { toast(T('אין הכנסות בחודש הזה.')); return; } st.settings.goal = Math.round(v.inc * .2 / 10) * 10; save(); render(); break; }
    case 'save-settings': {
      const s = st.settings, nc = $('#sCur').value;
      for (const i of $$('[data-fx]')) { const v = parseFloat(i.value); s.fx[i.dataset.fx] = v > 0 ? v : 0; }
      if (nc !== s.cur) { const r = s.fx[nc]; const nx = {}; for (const c of Object.keys(CURS)) if (c !== nc) nx[c] = c === s.cur ? (r > 0 ? +(1 / r).toPrecision(6) : 0) : (r > 0 && s.fx[c] > 0 ? +(s.fx[c] / r).toPrecision(6) : 0); s.fx = nx; s.cur = nc; }
      s.buffer = Math.max(0, parseFloat($('#sBuf').value) || 0);
      setLang($('#sLang').value); MP.reconcile(st); save(); closeModal(); render(); toast(T('ההגדרות נשמרו.')); break;
    }
    case 'backup': backup(); break;
    case 'gs': if (!gs.on || gx.status === 'reauth') gsSignIn(false); else { openSettings(); const el = $('#gsStat'); if (el) el.closest('.sect').scrollIntoView({ block: 'center' }); } break;
    case 'gs-in': gsSignIn(false); break;
    case 'gs-sync': gsSync(); break;
    case 'gs-out': closeModal(); gsSignOut(T('התנתקתם מ-Google. הנתונים נשארו במכשיר הזה וב-Google Drive.')); break;
    case 'gs-del': if (!armed(b, 'לחצו שוב כדי למחוק מ-Google Drive')) return; gsDeleteDrive(); break;
    case 'gs-remote': case 'gs-local': gsChoose(d.act === 'gs-remote'); break;
    case 'install': if (instEvt) { instEvt.prompt(); instEvt.userChoice.finally(() => { instEvt = null; $('#instBtn').hidden = true; }); } break;
    case 'bk-new': openConnect(); break;
    case 'bk-save': saveConnect(b); break;
    case 'bk-all': syncAll(); break;
    case 'otp-ok': case 'otp-no': { const code = d.act === 'otp-ok' ? ($('#otpCode').value || '') : ''; if (d.act === 'otp-ok' && !code.trim()) { $('#otpCode').focus(); return; } BANK.answerOtp(+d.n, code); closeModal(); break; }
    case 'wipe': if (!armed(b, 'לחצו שוב כדי למחוק הכול')) return; wipeAll(); if (gs.on) gsSignOut(); closeModal(); ui.view = 'home'; render(); break;
  }
});
document.addEventListener('change', e => {
  const t = e.target, d = t.dataset;
  if (t.id === 'file') { handleFiles(t.files); t.value = ''; return; }
  if (t.id === 'bload') { if (t.files[0]) restore(t.files[0]); return; }
  if (t.name === 'dir' && t.form && t.form.id === 'man') { t.form.cat.innerHTML = (t.value === 'in' ? MP.CAT_IN : MP.CAT_OUT).map(c => `<option value="${esc(c)}">${esc(L(c))}</option>`).join(''); return; }
  if (d.qsel) { if (t.value) learnCat(d.qsel, t.value); return; }
  if (d.cat) {
    const id = d.cat, cat = t.value, tx = st.txns.find(x => x.id === id);
    if (tx) { learnCat(id, cat); return; }
    MP.setCategory(st, id, cat, false); save(); render(); toast(T('הקטגוריה עודכנה ל"{c}".', { c: L(cat) }));
    return;
  }
  if (d.map) { const I = ui.imp; I.map[d.map] = ['mode', 'sign', 'dfmt', 'cur'].includes(d.map) ? t.value : +t.value; render(); return; }
  if (t.id === 'srcSheet') { if (!openSheet(+t.value)) render(); return; }
  if (t.id === 'srcMode') { if (!openSheet(ui.src.sheet, t.value)) render(); return; }
  if (t.id === 'budCol') { budRedo({ col: t.value === 'months' ? 'months' : +t.value }); return; }
  if (t.id === 'budScale') { budRedo({ col: ui.bud.col, scale: +t.value }); return; }
  if (d.bi) {
    const [k, f] = d.bi.split('|'), it = ui.bud && ui.bud.items[+k]; if (!it) return;
    if (f === 'on') it.on = t.checked;
    else if (f === 'dir') { it.dir = t.value; it.cat = t.value === 'in' ? MP.guessCat(it.label, 1) : MP.budgetCat(it.label); }
    else if (f === 'cat') it.cat = t.value;
    render(); return;
  }
  if (t.id === 'impAcc') { ui.imp.acc = t.value; const a = st.accounts.find(x => x.id === t.value); if (a && a.map && a.map.names === ui.imp.an.names.join('|')) { const { names, ...mm } = a.map; ui.imp.map = mm; } render(); return; }
  if (t.id === 'naType') { ui.imp.naType = t.value; if (t.value === 'card') ui.imp.map.sign = 'plusout'; render(); return; }
  if (t.id === 'naName') { ui.imp.naName = t.value; return; }
  if (t.id === 'bkCo') { $('#bkFields').innerHTML = fieldsHtml(t.value); $('#bkAcc').innerHTML = accChoices(t.value); $('#bkName').value = MP.bankName(t.value); return; }
  if (d.bshow) { const c = st.conns.find(x => x.id === d.bshow); if (c) { c.showBrowser = t.checked; save(); } return; }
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
  if (e.target.id === 'goalNew' || e.target.id === 'goalEdit') {
    e.preventDefault();
    const F = new FormData(e.target), name = String(F.get('name') || '').trim(), target = parseFloat(F.get('target')), saved = parseFloat(F.get('saved')) || 0, date = String(F.get('date') || '');
    if (!name || !(target > 0)) return;
    if (e.target.id === 'goalNew') { MP.addGoal(st, { name, target, saved, date }); toast(T('היעד נוסף.')); }
    else { const g = (st.goals || []).find(x => x.id === e.target.dataset.gid); if (!g) return; g.name = name.slice(0, 80); g.target = MP.round2(target); g.saved = Math.max(0, MP.round2(saved)); g.date = /^\d{4}-\d\d-\d\d$/.test(date) ? date : null; closeModal(); toast(T('היעד נשמר.')); }
    save(); render(); return;
  }
  if (e.target.id !== 'man') return; e.preventDefault();
  const F = new FormData(e.target), a = parseFloat(F.get('amount')), date = F.get('date');
  if (!(a > 0) || !/^\d{4}-\d\d-\d\d$/.test(date)) return;
  const dir = F.get('dir'), n = Math.max(1, Math.min(72, parseInt(F.get('n'), 10) || 1));
  ui.manAcc = F.get('acc');
  MP.addManual(st, { acc: F.get('acc'), date, amount: dir === 'in' ? a : -a, cur: F.get('cur'), cat: dir === 'in' ? (MP.CAT_IN.includes(F.get('cat')) ? F.get('cat') : 'הכנסה אחרת') : F.get('cat'), desc: (F.get('desc') || '').trim(), n: dir === 'in' ? 1 : n, rec: F.get('rec') === 'on' }, new Date().toISOString());
  save(); ui.ym = date.slice(0, 7); render(); toast(n > 1 && dir !== 'in' ? T('נוספה קנייה ב-{n} תשלומים.', { n }) : T('התנועה נוספה.'));
});
/* files can be dropped anywhere in the app, not only on the box */
const hasFiles = e => e.dataTransfer && [...(e.dataTransfer.types || [])].includes('Files');
document.addEventListener('dragover', e => { if (!hasFiles(e)) return; e.preventDefault(); document.body.classList.add('dragging'); const z = e.target.closest && e.target.closest('#drop'); if (z) z.classList.add('over'); });
document.addEventListener('dragleave', e => { if (!e.relatedTarget) document.body.classList.remove('dragging'); const z = e.target.closest && e.target.closest('#drop'); if (z) z.classList.remove('over'); });
document.addEventListener('drop', e => { if (!hasFiles(e)) return; e.preventDefault(); document.body.classList.remove('dragging'); handleFiles(e.dataTransfer.files); });

let startLang = 'he'; try { startLang = localStorage.getItem(LK + 'lang') || ((navigator.language || '').startsWith('he') ? 'he' : 'he'); } catch (e) { }
gsReturn(); setLang(startLang); load(); render(); refreshBank(); gsStart();
if (fxDue()) fxRefresh();
setInterval(() => { if (!document.hidden) fxRefresh(); }, FX_EVERY);
document.addEventListener('visibilitychange', () => { if (!document.hidden && fxDue()) fxRefresh(); });
window.addEventListener('online', () => fxRefresh());
/* website only: offer to install the site as an app (PWA) */
let instEvt = null;
if (!window.moneyplanDesktop) {
  window.addEventListener('beforeinstallprompt', e => { e.preventDefault(); instEvt = e; $('#instBtn').hidden = false; $('#instBtn').title = T('התקנת האתר כאפליקציה במכשיר הזה'); });
  window.addEventListener('appinstalled', () => { instEvt = null; $('#instBtn').hidden = true; });
  if ('serviceWorker' in navigator && /^https?:$/.test(location.protocol)) navigator.serviceWorker.register('sw.js').catch(() => { });
}
window.__mp = { get st() { return st; }, ui };
})();
