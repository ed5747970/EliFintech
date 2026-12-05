/* Money Plan desktop: fetch transactions from an Israeli bank or card company with the open-source
   israeli-bank-scrapers library. It logs in to the bank's own website with the person's own details,
   in a hidden Chrome or Edge window on this computer. Nothing is sent anywhere else.
   No Electron here, so the tests can run it with a fake scraper. */
'use strict';
const fs = require('fs');
const path = require('path');

/* Chrome first, then Edge (Edge comes with every Windows 10/11). MONEYPLAN_BROWSER overrides. */
function browserCandidates(env, platform) {
  const out = [];
  if (env.MONEYPLAN_BROWSER) out.push(env.MONEYPLAN_BROWSER);
  if (platform === 'win32') {
    const roots = [env.PROGRAMFILES, env['PROGRAMFILES(X86)'], env.LOCALAPPDATA].filter(Boolean);
    for (const r of roots) out.push(path.win32.join(r, 'Google', 'Chrome', 'Application', 'chrome.exe'));
    for (const r of roots) out.push(path.win32.join(r, 'Microsoft', 'Edge', 'Application', 'msedge.exe'));
  } else if (platform === 'darwin') {
    out.push('/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', '/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge');
  } else {
    out.push('/usr/bin/google-chrome', '/usr/bin/chromium', '/usr/bin/chromium-browser', '/usr/bin/microsoft-edge', '/opt/pw-browsers/chromium');
  }
  return out;
}
function findBrowser(env = process.env, platform = process.platform, exists = p => { try { return fs.statSync(p).isFile(); } catch (e) { return false; } }) {
  return browserCandidates(env, platform).find(exists) || null;
}

const KEEP = ['date', 'processedDate', 'originalAmount', 'originalCurrency', 'chargedAmount', 'chargedCurrency', 'description', 'memo', 'status', 'installments', 'identifier', 'type'];
/* only what Money Plan uses goes back to the page */
function slim(result) {
  return {
    success: true,
    accounts: (result.accounts || []).map(a => ({
      accountNumber: String(a.accountNumber ?? ''), balance: typeof a.balance === 'number' ? a.balance : null, currency: a.currency || null,
      txns: (a.txns || []).map(t => Object.fromEntries(KEEP.filter(k => t[k] !== undefined).map(k => [k, t[k]])))
    }))
  };
}
const fail = (errorType, errorMessage) => ({ success: false, errorType, errorMessage: String(errorMessage || '').slice(0, 500) });

/**
 * Run one sync.
 * opts: { lib, companyId, credentials, startDate (yyyy-mm-dd), executablePath, showBrowser, onProgress(type), askOtp() => Promise<string> }
 * Never throws; returns { success, accounts } or { success:false, errorType, errorMessage }.
 */
async function runSync(opts) {
  const { lib, companyId, credentials, startDate, executablePath, showBrowser, onProgress, askOtp } = opts;
  if (!lib || !lib.SCRAPERS || !lib.SCRAPERS[companyId]) return fail('UNKNOWN_COMPANY', companyId);
  if (!executablePath) return fail('NO_BROWSER', 'Chrome or Edge was not found');
  const creds = { ...credentials };
  if (companyId === 'oneZero' && !creds.otpLongTermToken) {
    if (!askOtp) return fail('TWO_FACTOR_RETRIEVER_MISSING', 'a code is needed');
    creds.otpCodeRetriever = () => askOtp();
  }
  const d = /^\d{4}-\d\d-\d\d$/.test(startDate || '') ? new Date(startDate + 'T00:00:00') : new Date(Date.now() - 90 * 864e5);
  try {
    const scraper = lib.createScraper({
      companyId, startDate: d, combineInstallments: false, showBrowser: !!showBrowser, executablePath,
      verbose: false, args: ['--lang=he-IL'],
      /* a visible window gives the person time to type a code the bank sends by SMS */
      defaultTimeout: showBrowser ? 180000 : 60000, timeout: showBrowser ? 180000 : 60000,
      navigationRetryCount: 1
    });
    if (onProgress && scraper.onProgress) scraper.onProgress((c, p) => { try { onProgress(p && p.type); } catch (e) { } });
    const res = await scraper.scrape(creds);
    if (!res || !res.success) return fail((res && res.errorType) || 'GENERIC', res && res.errorMessage);
    return slim(res);
  } catch (e) {
    const msg = (e && e.message) || String(e);
    if (/Failed to launch|spawn|ENOENT|executable/i.test(msg)) return fail('NO_BROWSER', msg);
    if (/timeout|timed out/i.test(msg)) return fail('TIMEOUT', msg);
    return fail('GENERIC', msg);
  }
}

module.exports = { runSync, findBrowser, browserCandidates, slim };
