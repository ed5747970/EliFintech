/* Money Plan desktop: small security rules shared by main.js and the tests (no Electron here).
   The window may only ever show the app's own page, and only that page may use the bank and rate functions. */
'use strict';
const path = require('path');
const { pathToFileURL } = require('url');

const INDEX = path.join(__dirname, 'web', 'index.html');
const INDEX_URL = pathToFileURL(INDEX).href;
/* the app's own page, with or without #... or ?... (any other file on the computer is not trusted) */
function isAppUrl(u, indexUrl = INDEX_URL) {
  if (typeof u !== 'string') return false;
  const bare = u.split('#')[0].split('?')[0];
  try { return decodeURI(bare).toLowerCase() === decodeURI(indexUrl).toLowerCase() && bare.startsWith('file:'); } catch (e) { return false; }
}
/* links that may open in the normal web browser: https only, no user:password@ tricks */
function isSafeExternal(u) {
  try { const x = new URL(u); return x.protocol === 'https:' && !x.username && !x.password; } catch (e) { return false; }
}
module.exports = { INDEX, INDEX_URL, isAppUrl, isSafeExternal };
