/* Money Plan: optional "Sign in with Google". Each person's data is kept in their own Google Drive,
   in the hidden app folder (appDataFolder) that only this app can see. There is no Money Plan server:
   the page talks to Google directly with a short-lived token (OAuth 2.0 for client-side web apps).
   Only the plain helpers live here so they can be tested in Node; screens and timing are in app.js. */
(function (root) {
'use strict';
/* The Web client ID from Google Cloud (APIs & Services > Credentials). Empty = the sign-in button is hidden. */
const CLIENT_ID = '';
const SCOPE = 'email https://www.googleapis.com/auth/drive.appdata';
const DRIVE_SCOPE = 'https://www.googleapis.com/auth/drive.appdata';
const FILE = 'moneyplan.json';
const AUTH = 'https://accounts.google.com/o/oauth2/v2/auth';
const API = 'https://www.googleapis.com/drive/v3/files';
const UP = 'https://www.googleapis.com/upload/drive/v3/files';
const USER = 'https://www.googleapis.com/oauth2/v3/userinfo';
const REVOKE = 'https://oauth2.googleapis.com/revoke';

/* the address Google sends the person back to: the folder of the page, so /EliFintech/ and /EliFintech/index.html both work */
function redirectUri(loc) { return loc.origin + loc.pathname.replace(/[^/]*$/, ''); }

function authUrl(o) {
  const p = new URLSearchParams({ client_id: o.clientId, redirect_uri: o.redirect, response_type: 'token', scope: SCOPE, state: o.state, include_granted_scopes: 'true' });
  if (o.hint) p.set('login_hint', o.hint);
  if (o.silent) p.set('prompt', 'none');
  return AUTH + '?' + p.toString();
}

/* what Google put after # when it sent the person back; null when the address is not an answer from Google */
function readReturn(hash, expectState) {
  const h = String(hash || '').replace(/^#/, '');
  if (!/(^|&)(access_token|error)=/.test(h)) return null;
  const p = new URLSearchParams(h), state = p.get('state') || '';
  if (!expectState || state !== expectState) return { error: 'state' };
  if (p.get('error')) return { error: p.get('error') };
  const token = p.get('access_token'), secs = parseInt(p.get('expires_in'), 10);
  if (!token || !/^[\w.~+/-]+=*$/.test(token)) return { error: 'token' };
  const scopes = (p.get('scope') || '').split(/\s+/);
  if (!scopes.includes(DRIVE_SCOPE)) return { error: 'scope' };
  return { token, exp: Date.now() + (secs > 0 ? secs : 3600) * 1000 - 60e3 };
}

const newState = () => { const a = new Uint8Array(16); (root && root.crypto || globalThis.crypto).getRandomValues(a); return [...a].map(b => b.toString(16).padStart(2, '0')).join(''); };

/* a state with nothing the person entered */
const isEmpty = st => !st || (!(st.accounts || []).length && !(st.txns || []).length && !(st.plans || []).length && !(st.goals || []).length);

/* what to do when both copies are known.
   remote: {modifiedTime} of the Drive file or null; base: modifiedTime at the last sync; dirty: changed here since then */
function decide({ remote, base, dirty, localEmpty, same }) {
  if (!remote) return localEmpty ? 'none' : 'push';
  if (same) return 'same';
  if (localEmpty) return 'pull';
  if (!base) return 'ask';                       /* first sign-in on a device that already has other data */
  if (remote.modifiedTime === base) return dirty ? 'push' : 'none';
  return dirty ? 'ask' : 'pull';                 /* changed on another device; ask only if both changed */
}

/* ---------- Google Drive calls ---------- */
class AuthError extends Error { }
async function call(tok, url, opt = {}) {
  const r = await fetch(url, { ...opt, headers: { Authorization: 'Bearer ' + tok, ...(opt.headers || {}) } });
  if (r.status === 401) throw new AuthError('auth');
  if (!r.ok) throw new Error('drive ' + r.status);
  return r;
}
const meta = 'id,modifiedTime,size';
async function find(tok) {
  const q = new URLSearchParams({ spaces: 'appDataFolder', q: `name='${FILE}' and trashed=false`, fields: `files(${meta})`, orderBy: 'modifiedTime desc', pageSize: '10' });
  const j = await (await call(tok, API + '?' + q)).json();
  return (j.files || [])[0] || null;
}
const download = async (tok, id) => (await call(tok, `${API}/${encodeURIComponent(id)}?alt=media`)).json();
async function upload(tok, id, body) {
  const text = JSON.stringify(body);
  if (id) return (await call(tok, `${UP}/${encodeURIComponent(id)}?uploadType=media&fields=${meta}`, { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: text })).json();
  const b = 'mp' + newState();
  const multi = `--${b}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n${JSON.stringify({ name: FILE, parents: ['appDataFolder'], mimeType: 'application/json' })}\r\n--${b}\r\nContent-Type: application/json\r\n\r\n${text}\r\n--${b}--`;
  return (await call(tok, `${UP}?uploadType=multipart&fields=${meta}`, { method: 'POST', headers: { 'Content-Type': 'multipart/related; boundary=' + b }, body: multi })).json();
}
const remove = async (tok, id) => { await call(tok, `${API}/${encodeURIComponent(id)}`, { method: 'DELETE' }); };
async function who(tok) { const j = await (await call(tok, USER)).json(); return { email: String(j.email || '').slice(0, 200) }; }
/* fire and forget: Google's revoke address takes a simple form post */
function revoke(tok) { try { fetch(REVOKE, { method: 'POST', mode: 'no-cors', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body: 'token=' + encodeURIComponent(tok) }).catch(() => { }); } catch (e) { } }

const MPSync = { CLIENT_ID, SCOPE, FILE, HOSTS: ['https://www.googleapis.com', 'https://oauth2.googleapis.com'], redirectUri, authUrl, readReturn, newState, isEmpty, decide, AuthError, find, download, upload, remove, who, revoke };
if (typeof module !== 'undefined' && module.exports) module.exports = MPSync;
if (root) root.MPSync = MPSync;
})(typeof window !== 'undefined' ? window : null);
