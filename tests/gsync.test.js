/* Sign in with Google: the pieces that don't need a browser */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs'), path = require('path');
const S = require('../web/js/gsync.js');

test('the sign-in address asks only for the app folder in Drive and the email', () => {
  const u = new URL(S.authUrl({ clientId: 'abc.apps.googleusercontent.com', redirect: 'https://ed5747970.github.io/EliFintech/', state: 's1', hint: 'a@b.c', silent: true }));
  assert.equal(u.origin + u.pathname, 'https://accounts.google.com/o/oauth2/v2/auth');
  assert.equal(u.searchParams.get('response_type'), 'token');
  assert.equal(u.searchParams.get('scope'), 'email https://www.googleapis.com/auth/drive.appdata');
  assert.equal(u.searchParams.get('redirect_uri'), 'https://ed5747970.github.io/EliFintech/');
  assert.equal(u.searchParams.get('state'), 's1');
  assert.equal(u.searchParams.get('prompt'), 'none');
  assert.equal(u.searchParams.get('login_hint'), 'a@b.c');
  assert.equal(new URL(S.authUrl({ clientId: 'x', redirect: 'r', state: 's' })).searchParams.get('prompt'), null);
});

test('the return address is the page folder', () => {
  assert.equal(S.redirectUri({ origin: 'https://ed5747970.github.io', pathname: '/EliFintech/index.html' }), 'https://ed5747970.github.io/EliFintech/');
  assert.equal(S.redirectUri({ origin: 'https://ed5747970.github.io', pathname: '/EliFintech/' }), 'https://ed5747970.github.io/EliFintech/');
});

test('a token is accepted only with the state this tab sent and the Drive permission', () => {
  const sc = encodeURIComponent('email https://www.googleapis.com/auth/drive.appdata');
  const ok = S.readReturn(`#state=s1&access_token=ya29.a-b_c&token_type=Bearer&expires_in=3599&scope=${sc}`, 's1');
  assert.equal(ok.token, 'ya29.a-b_c'); assert.ok(ok.exp > Date.now() + 3000e3);
  assert.deepEqual(S.readReturn(`#state=evil&access_token=t&scope=${sc}`, 's1'), { error: 'state' });
  assert.deepEqual(S.readReturn(`#state=s1&access_token=t&scope=${sc}`, null), { error: 'state' });
  assert.deepEqual(S.readReturn('#state=s1&access_token=t&scope=email', 's1'), { error: 'scope' });
  assert.deepEqual(S.readReturn('#state=s1&error=interaction_required', 's1'), { error: 'interaction_required' });
  assert.deepEqual(S.readReturn(`#state=s1&access_token=<script>&scope=${sc}`, 's1'), { error: 'token' });
  assert.equal(S.readReturn('', 's1'), null); assert.equal(S.readReturn('#top', 's1'), null);
});

test('which copy wins', () => {
  const R = { modifiedTime: 't2' };
  const d = o => S.decide({ remote: R, base: 't1', dirty: false, localEmpty: false, same: false, ...o });
  assert.equal(S.decide({ remote: null, localEmpty: true }), 'none');
  assert.equal(S.decide({ remote: null, localEmpty: false }), 'push');
  assert.equal(d({ same: true }), 'same');
  assert.equal(d({ base: null, localEmpty: true }), 'pull');        // new device: load from Drive
  assert.equal(d({ base: null }), 'ask');                            // new device that already has other data
  assert.equal(d({ base: 't2' }), 'none');
  assert.equal(d({ base: 't2', dirty: true }), 'push');
  assert.equal(d({}), 'pull');                                       // changed on another device
  assert.equal(d({ dirty: true }), 'ask');                           // changed on both
  assert.equal(d({ dirty: true, localEmpty: true }), 'pull');
});

test('an empty state is recognised', () => {
  assert.ok(S.isEmpty({ accounts: [], txns: [], plans: [], goals: [] }));
  assert.ok(!S.isEmpty({ accounts: [{}], txns: [] }));
});

test('the page may reach Google only on the hosts the sync needs', () => {
  const html = fs.readFileSync(path.join(__dirname, '../web/index.html'), 'utf8');
  const csp = html.match(/http-equiv="Content-Security-Policy" content="([^"]+)"/)[1];
  const cs = csp.split(';').map(s => s.trim()).find(s => s.startsWith('connect-src')).split(/\s+/);
  for (const h of S.HOSTS) assert.ok(cs.includes(h), 'connect-src misses ' + h);
  assert.match(csp, /script-src 'self';/);
  const sw = fs.readFileSync(path.join(__dirname, '../web/sw.js'), 'utf8');
  assert.ok(sw.includes("'js/gsync.js'"), 'sw.js must cache gsync.js');
});
