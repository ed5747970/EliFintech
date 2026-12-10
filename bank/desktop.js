/* Money Plan desktop: bank connections for the Windows program.
   Login details are encrypted with Windows' own protection (Electron safeStorage / DPAPI) and kept in
   bank-logins.json in the app's folder on this computer. They are never sent back to the page and
   never leave the computer except to the bank's own website when syncing. */
'use strict';
const { app, ipcMain, safeStorage } = require('electron');
const fs = require('fs');
const path = require('path');
const { runSync, findBrowser } = require('./runner');

const FILE = () => path.join(app.getPath('userData'), 'bank-logins.json');
/* logins is a map without a prototype, so ids like __proto__ can't reach built-in objects */
function readStore() { try { const o = JSON.parse(fs.readFileSync(FILE(), 'utf8')); if (o && o.logins && typeof o.logins === 'object') return { v: 1, logins: Object.assign(Object.create(null), o.logins) }; } catch (e) { } return { v: 1, logins: Object.create(null) }; }
function writeStore(o) { const f = FILE(), tmp = f + '.tmp'; fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(tmp, JSON.stringify(o), { mode: 0o600 }); fs.renameSync(tmp, f); }
const okId = id => typeof id === 'string' && /^[\w-]{1,64}$/.test(id) && !/^(__proto__|constructor|prototype)$/.test(id);
const own = (o, k) => !!o && Object.prototype.hasOwnProperty.call(o, k);
let lib = null;
const getLib = () => lib || (lib = require('israeli-bank-scrapers-core'));
/* newer Electron has async encryption calls; fall back to the older ones */
const S = safeStorage;
const canEncrypt = async () => { try { return S.isAsyncEncryptionAvailable ? await S.isAsyncEncryptionAvailable() : S.isEncryptionAvailable(); } catch (e) { return false; } };
const encrypt = async txt => (S.encryptStringAsync ? await S.encryptStringAsync(txt) : S.encryptString(txt)).toString('base64');
const decrypt = async b64 => { const b = Buffer.from(b64, 'base64'); return S.decryptStringAsync ? (await S.decryptStringAsync(b)).result : S.decryptString(b); };

/* the browser that logs in to the bank. MONEYPLAN_BROWSER (a developer override) is ignored in the installed
   program, so nothing on the computer can make the app start another program with the person's bank details. */
const browserPath = () => findBrowser(app.isPackaged ? { ...process.env, MONEYPLAN_BROWSER: '' } : process.env);

/* trusted(e): true only for the app's own page (main.js passes the check) */
function setup(trusted) {
  if (typeof trusted !== 'function') throw new Error('bank.setup needs the page check');
  const pending = new Map(); let busy = false, otpN = 0;
  const handle = (ch, fn) => ipcMain.handle(ch, (e, ...a) => trusted(e) ? fn(e, ...a) : { success: false, errorType: 'DENIED' });

  handle('bank:info', async () => {
    const s = readStore();
    return { encryption: await canEncrypt(), browser: !!browserPath(), saved: Object.keys(s.logins) };
  });
  handle('bank:save', async (e, id, company, creds) => {
    if (!okId(id) || typeof company !== 'string' || !creds || typeof creds !== 'object') return { success: false, errorType: 'BAD_INPUT' };
    const L = getLib(); const def = own(L.SCRAPERS, company) && L.SCRAPERS[company]; if (!def || !Array.isArray(def.loginFields)) return { success: false, errorType: 'UNKNOWN_COMPANY' };
    if (!(await canEncrypt())) return { success: false, errorType: 'NO_ENCRYPTION' };
    const clean = {};
    for (const f of def.loginFields) if (typeof creds[f] === 'string' && creds[f].trim() && creds[f].length <= 200) clean[f] = f === 'password' ? creds[f] : creds[f].trim();
    for (const f of def.loginFields) if (!/otp/i.test(f) && !clean[f]) return { success: false, errorType: 'MISSING_FIELD', field: f };
    const s = readStore();
    s.logins[id] = { company, enc: await encrypt(JSON.stringify(clean)), saved: new Date().toISOString() };
    writeStore(s); return { success: true };
  });
  handle('bank:forget', (e, id) => { const s = readStore(); if (okId(id) && own(s.logins, id)) { delete s.logins[id]; writeStore(s); } return { success: true }; });
  handle('bank:otp-answer', (e, n, code) => { const p = pending.get(n); if (p) { pending.delete(n); p(String(code || '').trim().slice(0, 20)); } return { success: true }; });
  handle('bank:sync', async (e, id, opts) => {
    if (busy) return { success: false, errorType: 'BUSY' };
    const st = readStore(), rec = okId(id) && own(st.logins, id) && st.logins[id];
    if (!rec) return { success: false, errorType: 'NO_CREDENTIALS' };
    if (!(await canEncrypt())) return { success: false, errorType: 'NO_ENCRYPTION' };
    let credentials;
    try { credentials = JSON.parse(await decrypt(rec.enc)); } catch (x) { return { success: false, errorType: 'NO_CREDENTIALS' }; }
    const wc = e.sender; busy = true;
    const send = (ch, p) => { try { if (!wc.isDestroyed()) wc.send(ch, p); } catch (x) { } };
    try {
      return await runSync({
        lib: getLib(), companyId: rec.company, credentials, startDate: opts && opts.startDate,
        executablePath: browserPath(), showBrowser: !!(opts && opts.showBrowser),
        onProgress: type => send('bank:progress', { id, type }),
        askOtp: () => new Promise(res => { const n = ++otpN; pending.set(n, res); send('bank:otp', { id, n }); setTimeout(() => { if (pending.has(n)) { pending.delete(n); res(''); } }, 300000); })
      });
    } finally { busy = false; credentials = null; }
  });
}
module.exports = { setup };
