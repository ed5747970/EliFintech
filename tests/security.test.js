/* Security checks: crafted backup files, the page's content security policy and the website workflow.
   Run: npm test */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const MP = require('../web/js/core.js');
const { makeHousehold } = require('../web/js/sample.js');

const ROOT = path.join(__dirname, '..');
const read = f => fs.readFileSync(path.join(ROOT, f), 'utf8');
const TODAY = '2026-12-05', NOW = '2026-12-05T09:00:00Z';
const EVIL = '"><img src=x onerror=alert(1)>';
const json = o => JSON.parse(JSON.stringify(o, (k, v) => k.startsWith('_') ? undefined : v));

function household() {
  const hh = makeHousehold(TODAY), st = MP.newState(), ids = {};
  for (const a of hh.accounts) ids[a.key] = MP.addAccount(st, { name: a.name, type: a.type, last4: a.last4, balance: a.balance ?? null, balAsOf: a.balance ? TODAY : null, balSrc: a.balance ? 'manual' : null }).id;
  for (const a of hh.accounts) if (a.payFrom) st.accounts.find(x => x.id === ids[a.key]).payFrom = ids[a.payFrom];
  for (const f of hh.files) { const an = MP.analyze(f.csv); MP.importRows(st, ids[f.acc], an, an.map, f.name, f.csv, NOW); st.accounts.find(x => x.id === ids[f.acc]).map = { ...an.map, names: an.names.join('|') }; }
  return st;
}

test('a normal backup comes back exactly as it was saved', () => {
  const st = household();
  st.settings.budgets['מזון וסופר'] = 2500; st.settings.fx.USD = 3.7; st.settings.buffer = 1000;
  const t = st.txns.find(x => x.amount < 0); MP.setCategory(st, t.id, 'אחר', false);
  MP.addManual(st, { acc: st.accounts[0].id, date: '2026-11-20', desc: 'מקרר', amount: -3600, cat: 'קניות', n: 12 }, NOW);
  st.conns.push({ id: 'c1', company: 'leumi', name: 'לאומי', target: null, months: 3, accMap: { '12-345': st.accounts[0].id }, created: NOW, lastSync: NOW, lastOk: NOW, lastError: null, lastResult: { added: 3, dup: 1, pending: 0 }, showBrowser: false });
  st.accounts[0].sync = 'c1';
  const saved = json(st), back = MP.sanitize(json(st)); MP.reconcile(back);
  assert.deepEqual(json(back), saved);
});

test('a crafted backup cannot put HTML or script into the page', () => {
  const st = household(), raw = json(st);
  raw.accounts.push({ id: EVIL, name: 'x', type: 'bank' });
  raw.accounts[0].type = EVIL; raw.accounts[0].cur = EVIL; raw.accounts[0].payFrom = EVIL; raw.accounts[0].billingDay = EVIL;
  raw.txns[0].id = EVIL; raw.txns[1].acc = EVIL; raw.txns[2].amount = EVIL; raw.txns[3].date = EVIL;
  raw.txns[4].inst = { k: EVIL, n: 3 }; raw.txns[5].cur = EVIL; raw.txns[6].resolved = { kind: EVIL };
  raw.imports[0].added = EVIL; raw.imports[0].id = EVIL;
  raw.settings.budgets.x = EVIL; raw.settings.fx[EVIL] = 3;
  raw.conns = [{ id: EVIL, company: 'leumi' }, { id: 'ok', company: EVIL }, { id: 'c2', company: 'leumi', lastResult: { added: EVIL }, lastError: { type: EVIL, msg: EVIL } }];
  raw.deletedFps = [EVIL, 'abc#1'];
  const clean = MP.sanitize(raw); MP.reconcile(clean);
  /* anything that is not free text (names, descriptions, messages: always escaped when shown) must be harmless */
  const TEXT = new Set(['name', 'desc', 'details', 'file', 'msg', 'cat', 'names']);
  const walk = (v, k) => {
    if (typeof v === 'string' && !TEXT.has(k)) assert.ok(!/[<>"'&]/.test(v), `field ${k} kept ${v}`);
    if (v && typeof v === 'object') for (const [kk, vv] of Object.entries(v)) { assert.ok(!/[<>"']/.test(kk) || k === 'budgets' || k === 'rules' || k === 'accMap', 'key ' + kk); walk(vv, kk); }
  };
  walk(clean, '');
  assert.equal(clean.accounts.length, raw.accounts.length - 1);
  assert.equal(clean.accounts[0].type, 'bank'); assert.equal(clean.accounts[0].cur, 'ILS'); assert.equal(clean.accounts[0].payFrom, null);
  assert.ok(!clean.txns.some(t => t.id === EVIL)); assert.equal(clean.txns.length, raw.txns.length - 4);
  assert.ok(!('x' in clean.settings.budgets)); assert.ok(!(EVIL in clean.settings.fx));
  assert.deepEqual(clean.conns.map(c => c.id), ['c2']); assert.equal(clean.conns[0].lastResult.added, 0); assert.equal(clean.conns[0].lastError.type, 'GENERIC');
  assert.deepEqual(clean.deletedFps, ['abc#1']);
});

test('a crafted backup cannot change built-in objects', () => {
  const raw = JSON.parse('{"__proto__":{"polluted":1},"settings":{"budgets":{"__proto__":{"polluted":1}},"__proto__":{"polluted":1}},"rules":{"__proto__":"x"},"accounts":[{"id":"a1","name":"n","__proto__":{"polluted":1}}]}');
  const clean = MP.sanitize(raw);
  assert.equal(({}).polluted, undefined); assert.equal(clean.polluted, undefined); assert.equal(clean.accounts[0].polluted, undefined);
  assert.equal(Object.getPrototypeOf(clean.settings.budgets), Object.prototype);
  assert.deepEqual(MP.sanitize(null), MP.newState()); assert.deepEqual(MP.sanitize('x'), MP.newState());
});

test('saved file rows from a backup are only text', () => {
  assert.equal(MP.sanitizeRaw({ names: 'x' }), null);
  assert.deepEqual(MP.sanitizeRaw({ names: ['a', 1, {}], rows: [['1', null], 'bad'] }), { names: ['a', '1', ''], rows: [['1', '']] });
});

test('the page has a strict content security policy and no inline script', () => {
  const html = read('web/index.html');
  const m = html.match(/http-equiv="Content-Security-Policy" content="([^"]+)"/); assert.ok(m, 'CSP meta missing');
  const csp = Object.fromEntries(m[1].split(';').map(s => s.trim().split(/\s+/)).map(([k, ...v]) => [k, v]));
  assert.deepEqual(csp['script-src'], ["'self'"]);
  assert.deepEqual(csp['object-src'], ["'none'"]); assert.deepEqual(csp['base-uri'], ["'none'"]);
  for (const u of Object.values(MP.FX_SOURCES)) assert.ok(csp['connect-src'].includes(new URL(u).origin), 'connect-src misses ' + u);
  assert.ok(!/<script(?![^>]*\bsrc=)[^>]*>/i.test(html), 'inline <script>');
  assert.ok(!/\son[a-z]+\s*=/i.test(html), 'inline event handler');
  assert.ok(html.indexOf('Content-Security-Policy') < html.indexOf('<script'), 'CSP must come before scripts');
});

test('ids in the page templates are always escaped', () => {
  const app = read('web/js/app.js');
  const bad = app.match(/="\$\{(?!esc\()[a-z]+\.id\}/g);
  assert.equal(bad, null, 'unescaped id: ' + bad);
});

test('ids that name built-in object parts are refused in the page data', () => {
  const clean = MP.sanitize({ accounts: [{ id: '__proto__', name: 'x' }, { id: 'constructor', name: 'y' }, { id: 'a1', name: 'z' }] });
  assert.deepEqual(clean.accounts.map(a => a.id), ['a1']);
});

test('amounts too big to be real numbers are refused on import', () => {
  const big = '9'.repeat(400), csv = `תאריך,תיאור,סכום\n01/11/2026,ok,-10\n02/11/2026,huge,-${big}\n`;
  const an = MP.analyze(csv), r = MP.buildRows(an, an.map);
  assert.equal(r.rows.length, 1); assert.equal(r.errors.length, 1);
});

test('the page refuses to run inside another site\'s frame', () => {
  assert.ok(/window\.top !== window\.self/.test(read('web/js/app.js')));
});

test('the website workflow pins actions to exact commits and cannot write to the code', () => {
  for (const f of ['website.yml']) {
    const y = read('.github/workflows/' + f);
    for (const m of y.matchAll(/uses:\s*(\S+)/g)) assert.ok(/@[0-9a-f]{40}$/.test(m[1]), `${f}: ${m[1]} is not pinned`);
  }
  const w = read('.github/workflows/website.yml');
  assert.ok(/^permissions:\s*\n\s+contents: read/m.test(w));
  assert.ok(!/contents: write/.test(w));
});
