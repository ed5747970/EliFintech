/* Money Plan chat window: a button in the corner opens a chat where people type or say what they earn and spend,
   and assistant.js fills the app's data. Voice uses the browser's own speech recognition (in Chrome, Google transcribes it).
   Every change can be undone from the message that made it. */
(function (root) {
'use strict';
const MP = root.MP, A = root.MPAssistant, T = (s, p) => MP.T(s, p);
const esc = v => String(v ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const KEY = 'moneyplan:chat';
const SR = root.SpeechRecognition || root.webkitSpeechRecognition;
let ctx = null, eng = null, log = [], snaps = {}, open = false, rec = null, listening = false, mounted = false, busy = false;

const load = () => {
  try { const j = JSON.parse(localStorage.getItem(KEY)); if (j && typeof j === 'object') { eng = new A.Engine(j.eng); log = Array.isArray(j.log) ? j.log.filter(m => m && typeof m === 'object').slice(-60) : []; return; } } catch (e) { }
  eng = new A.Engine(); log = [];
};
const store = () => { try { localStorage.setItem(KEY, JSON.stringify({ eng: eng.toJSON(), log: log.slice(-60).map(m => ({ who: m.who, text: m.text, lines: m.lines, ask: m.ask, ok: m.ok, opts: m.opts })) })); } catch (e) { } };
const fmt = (n, cur) => {
  const c = cur || (ctx && ctx.st().settings.cur) || 'ILS';
  try { return new Intl.NumberFormat(MP.lang === 'en' ? 'en-IL' : 'he-IL', { style: 'currency', currency: c, maximumFractionDigits: n % 1 && Math.abs(n) < 100 ? 2 : 0 }).format(n); } catch (e) { return n + ' ' + c; }
};
const today = () => ctx.today();
const $ = s => document.getElementById(s);

const ICON_CHAT = '<svg class="ic" viewBox="0 0 24 24" aria-hidden="true"><path d="M21 12a8 8 0 0 1-11.6 7.1L4 20l1-4.6A8 8 0 1 1 21 12z"/><path d="M8.5 11h.01M12 11h.01M15.5 11h.01"/></svg>';
const ICON_MIC = '<svg class="ic" viewBox="0 0 24 24" aria-hidden="true"><rect x="9" y="3" width="6" height="11" rx="3"/><path d="M5 11a7 7 0 0 0 14 0M12 18v3"/></svg>';
const ICON_SEND = '<svg class="ic" viewBox="0 0 24 24" aria-hidden="true"><path d="M4 12l16-8-6 16-2.5-6.5z"/></svg>';

function build() {
  const fab = document.createElement('button');
  fab.type = 'button'; fab.id = 'asFab'; fab.className = 'as-fab';
  const pan = document.createElement('section');
  pan.id = 'asPan'; pan.className = 'as-pan'; pan.hidden = true; pan.setAttribute('role', 'dialog');
  document.body.append(fab, pan);
  fab.addEventListener('click', () => toggle(true));
  pan.addEventListener('click', e => {
    const b = e.target.closest('[data-as]'); if (!b) return;
    const a = b.dataset.as;
    if (a === 'close') toggle(false);
    else if (a === 'mic') mic();
    else if (a === 'undo') undo(b.dataset.id);
    else if (a === 'chip') send(b.dataset.text);
    else if (a === 'clear') { log = []; eng = new A.Engine(); snaps = {}; store(); greet(); }
  });
  pan.addEventListener('submit', e => { e.preventDefault(); const i = $('asIn'); const v = i.value.trim(); if (v) { i.value = ''; send(v); } });
  document.addEventListener('keydown', e => { if (e.key === 'Escape' && open && document.getElementById('ov').hidden) toggle(false); });
}

function frame() {
  const pan = $('asPan');
  pan.setAttribute('aria-label', T('עוזר הנתונים'));
  pan.innerHTML = `<div class="as-head"><div><b>${T('עוזר הנתונים')}</b><span class="small">${T('ספרו במילים שלכם, ואני אמלא')}</span></div>
      <button type="button" class="link sm" data-as="clear">${T('שיחה חדשה')}</button><button type="button" class="as-x" data-as="close" aria-label="${esc(T('סגירה'))}">×</button></div>
    <div class="as-log" id="asLog" role="log" aria-live="polite"></div>
    <div class="as-chips" id="asChips"></div>
    <form class="as-in" id="asForm" autocomplete="off">
      <input id="asIn" type="text" maxlength="500" enterkeyhint="send" placeholder="${esc(T('למשל: משכורת 12,000, שכר דירה 4,500'))}" aria-label="${esc(T('הודעה לעוזר'))}">
      ${SR ? `<button type="button" class="as-mic" id="asMic" data-as="mic" aria-label="${esc(T('דיבור'))}" title="${esc(T('דיבור'))}">${ICON_MIC}</button>` : ''}
      <button type="submit" class="pri as-send" aria-label="${esc(T('שליחה'))}">${ICON_SEND}</button>
    </form>
    <p class="as-note small">${SR ? T('הכול נשמר רק במכשיר הזה. בדיבור, הדפדפן מתמלל את הקול (בכרום דרך Google).') : T('הכול נשמר רק במכשיר הזה. רוצים לדבר? השתמשו במיקרופון של המקלדת בטלפון.')}</p>`;
}

function paint() {
  const L = $('asLog'); if (!L) return;
  const last = [...log].reverse().find(m => m.undo && snaps[m.undo]), lastAsk = log[log.length - 1];
  L.innerHTML = log.map(m => {
    if (m.who === 'me') return `<div class="as-m me"><p>${esc(m.text)}</p></div>`;
    const body = (m.lines || []).map((l, i) => `<p${m.ok && m.ok[i] ? ' class="ok"' : ''}>${m.ok && m.ok[i] ? '<span aria-hidden="true">✓ </span>' : ''}${esc(l)}</p>`).join('');
    const u = m.undo && last === m ? `<button type="button" class="link sm" data-as="undo" data-id="${esc(m.undo)}">${T('ביטול השינוי')}</button>` : '';
    /* answer buttons only on the latest question */
    const o = m.opts && m.opts.length && m === lastAsk ? `<div class="as-opts">${m.opts.map(x => `<button type="button" class="sm" data-as="chip" data-text="${esc(T(x.label))}">${esc(T(x.label))}</button>`).join('')}</div>` : '';
    return (body || u ? `<div class="as-m bot">${body}${u}</div>` : '') + (m.ask ? `<div class="as-m bot ask"><p>${esc(m.ask)}</p>${o}</div>` : '');
  }).join('');
  L.scrollTop = L.scrollHeight;
  const imp = ctx.st().txns.some(t => t.imp);
  const chips = (imp ? ['תעבור על מה שהעליתי'] : []).concat(!log.some(m => m.who === 'me') ? ['המשכורת שלי 12,000', 'שכר דירה 4,500 וארנונה 600', 'יש לי 15,000 בעו"ש', 'עזרה']
    : ['מה רשמת?', 'בטל', 'עזרה']);
  $('asChips').innerHTML = chips.map(c => `<button type="button" class="sm" data-as="chip" data-text="${esc(T(c))}">${esc(T(c))}</button>`).join('');
}

function greet() {
  const g = eng.greet(MP, ctx.st());
  log.push({ who: 'bot', lines: g.lines, ask: g.ask, opts: g.opts });
  store(); paint();
}

function toggle(v) {
  open = v; $('asPan').hidden = !v; $('asFab').hidden = v; document.body.classList.toggle('as-open', v);
  if (v) {
    frame();
    if (!log.length) greet(); else paint();
    setTimeout(() => { const i = $('asIn'); if (i && !matchMedia('(pointer:coarse)').matches) i.focus(); }, 30);
  } else { stopMic(); $('asFab').focus(); }
}

function send(text) {
  if (busy) return; busy = true;
  try {
    const st = ctx.st();
    log.push({ who: 'me', text: String(text).slice(0, 500) });
    const snap = JSON.stringify(st, (k, v) => k.startsWith('_') ? undefined : v);
    const r = eng.handle(MP, st, text, today(), fmt);
    if (r.kind === 'undo') { const m = [...log].reverse().find(x => x.undo && snaps[x.undo]); if (m) undo(m.undo, true); else log.push({ who: 'bot', lines: [T('אין שינוי לבטל.')] }); }
    else {
      const m = { who: 'bot', lines: r.lines, ask: r.ask, opts: r.ask ? r.opts : null, ok: r.lines.map(() => r.changed && r.kind === 'ok') };
      if (r.changed) { const id = 'u' + Date.now().toString(36); snaps[id] = snap; m.undo = id; ctx.save(); ctx.render(); }
      log.push(m);
    }
    store(); paint();
  } finally { busy = false; }
}

/* puts the data back as it was before that message */
function undo(id, quiet) {
  const snap = snaps[id]; if (!snap) return;
  const st = ctx.st(), back = MP.sanitize(JSON.parse(snap));
  for (const k of Object.keys(st)) delete st[k];
  Object.assign(st, back); MP.reconcile(st);
  for (const k of Object.keys(snaps)) if (k >= id) delete snaps[k];
  log.push({ who: 'bot', lines: [T('ביטלתי. הנתונים חזרו למה שהיו לפני ההודעה הזאת.')] });
  ctx.save(); ctx.render(); store(); if (!quiet) paint();
}

/* ---------- voice ---------- */
function stopMic() { if (rec && listening) try { rec.stop(); } catch (e) { } listening = false; const b = $('asMic'); if (b) b.classList.remove('on'); }
function mic() {
  if (!SR) return;
  if (listening) { stopMic(); return; }
  rec = new SR(); rec.lang = MP.lang === 'en' ? 'en-US' : 'he-IL'; rec.interimResults = true; rec.continuous = false; rec.maxAlternatives = 1;
  const inp = $('asIn'), b = $('asMic');
  let final = '';
  rec.onresult = e => {
    let interim = ''; final = '';
    for (const r of e.results) (r.isFinal ? (final += r[0].transcript) : (interim += r[0].transcript));
    inp.value = (final + interim).trim();
  };
  rec.onerror = e => {
    listening = false; b.classList.remove('on');
    const msg = e.error === 'not-allowed' || e.error === 'service-not-allowed' ? T('אין גישה למיקרופון. אפשר לאשר אותה בהגדרות הדפדפן, או לכתוב.')
      : e.error === 'no-speech' ? T('לא שמעתי כלום. נסו שוב, קרוב יותר למיקרופון.')
      : e.error === 'network' ? T('הדיבור צריך חיבור לאינטרנט. אפשר לכתוב במקום.') : T('הדיבור לא עבד הפעם. אפשר לכתוב במקום.');
    log.push({ who: 'bot', lines: [msg] }); store(); paint();
  };
  rec.onend = () => { const was = listening; listening = false; b.classList.remove('on'); b.setAttribute('aria-pressed', 'false'); const v = (final || '').trim(); if (was && v) { inp.value = ''; send(v); } };
  try { rec.start(); listening = true; b.classList.add('on'); b.setAttribute('aria-pressed', 'true'); inp.placeholder = T('מקשיב… דברו עכשיו'); }
  catch (e) { listening = false; }
}

/* called after every render of the app: keeps the button's text in the current language */
function mount(c) {
  ctx = c;
  if (!mounted) { mounted = true; load(); build(); }
  const fab = $('asFab'), empty = !ctx.st().accounts.length;
  fab.innerHTML = ICON_CHAT + `<span>${empty ? T('ספרו לי במילים שלכם') : T('עוזר')}</span>`;
  fab.classList.toggle('wide', empty);
  fab.setAttribute('aria-label', T('פתיחת עוזר הנתונים'));
  if (open && !busy) { const v = $('asIn') && $('asIn').value; frame(); paint(); if (v) $('asIn').value = v; }
}
root.MPAssistantUI = { mount, open: () => toggle(true) };
})(window);
