/* Money Plan: reads Excel workbooks (.xlsx / .xlsm) in the page, with no library and no network.
   An .xlsx file is a ZIP of XML files. MPX.read(bytes, inflateRaw) returns the sheets as rows of text
   cells, and MPX.toCSV turns one sheet into CSV text, so the rest of the app imports it like any CSV.
   inflateRaw(Uint8Array) -> Promise<Uint8Array>: the page uses DecompressionStream, tests use node:zlib. */
(function (root) {
'use strict';
const MPX = {};
const MAX_FILES = 2000, MAX_PART = 40e6, MAX_TOTAL = 80e6, MAX_ROWS = 20000, MAX_COLS = 200;

const u16 = (b, o) => b[o] | (b[o + 1] << 8);
const u32 = (b, o) => (b[o] | (b[o + 1] << 8) | (b[o + 2] << 16)) + b[o + 3] * 0x1000000;
const utf8 = b => new TextDecoder('utf-8').decode(b);
function fail(code) { const e = new Error(code); e.code = code; throw e; }

/* list of the ZIP's entries from its central directory */
MPX.zipEntries = function (b) {
  if (!(b instanceof Uint8Array) || b.length < 22 || u32(b, 0) !== 0x04034b50) fail('notzip');
  let e = -1;
  for (let i = b.length - 22; i >= Math.max(0, b.length - 65558); i--) if (u32(b, i) === 0x06054b50) { e = i; break; }
  if (e < 0) fail('notzip');
  const n = u16(b, e + 10); let p = u32(b, e + 16);
  if (n > MAX_FILES) fail('toobig');
  const out = [];
  for (let k = 0; k < n; k++) {
    if (p + 46 > b.length || u32(b, p) !== 0x02014b50) fail('broken');
    const flags = u16(b, p + 8), method = u16(b, p + 10), csize = u32(b, p + 20), size = u32(b, p + 24);
    const nl = u16(b, p + 28), xl = u16(b, p + 30), cl = u16(b, p + 32), off = u32(b, p + 42);
    out.push({ name: utf8(b.subarray(p + 46, p + 46 + nl)), method, csize, size, off, enc: !!(flags & 1) });
    p += 46 + nl + xl + cl;
  }
  return out;
};
async function unzip(b, inflateRaw, want) {
  const files = {}; let total = 0;
  for (const z of MPX.zipEntries(b)) {
    if (!want(z.name)) continue;
    if (z.enc) fail('encrypted');
    if (z.size > MAX_PART || (total += z.size) > MAX_TOTAL) fail('toobig');
    if (z.off + 30 > b.length || u32(b, z.off) !== 0x04034b50) fail('broken');
    const s = z.off + 30 + u16(b, z.off + 26) + u16(b, z.off + 28), raw = b.subarray(s, s + z.csize);
    let data;
    if (z.method === 0) data = raw;
    else if (z.method === 8) data = await inflateRaw(raw);
    else fail('broken');
    if (data.length > MAX_PART) fail('toobig');
    files[z.name] = utf8(data);
  }
  return files;
}

/* ---------- small XML helpers (the files are machine-written and regular) ---------- */
const ENT = { lt: '<', gt: '>', amp: '&', quot: '"', apos: "'" };
const unx = s => String(s).replace(/&(#x[\da-f]+|#\d+|lt|gt|amp|quot|apos);/gi, (m, k) => {
  if (k[0] !== '#') return ENT[k.toLowerCase()];
  const c = k[1] === 'x' || k[1] === 'X' ? parseInt(k.slice(2), 16) : parseInt(k.slice(1), 10);
  return c > 0 && c < 0x110000 ? String.fromCodePoint(c) : '';
});
function attrs(s) {
  const o = Object.create(null);
  for (const m of String(s).matchAll(/([\w:.-]+)\s*=\s*(?:"([^"]*)"|'([^']*)')/g)) o[m[1]] = unx(m[2] ?? m[3]);
  return o;
}
const textOf = x => { let s = ''; for (const m of String(x).replace(/<rPh\b[\s\S]*?<\/rPh>/g, '').matchAll(/<t\b[^>]*?(?:\/>|>([\s\S]*?)<\/t>)/g)) s += unx(m[1] || ''); return s; };
const colIdx = ref => { const m = /^([A-Z]+)/i.exec(ref || ''); if (!m) return -1; let n = 0; for (const ch of m[1].toUpperCase()) n = n * 26 + ch.charCodeAt(0) - 64; return n - 1; };

/* which cell styles show a date */
const DATE_IDS = new Set([14, 15, 16, 17, 22, 27, 28, 29, 30, 31, 32, 33, 34, 35, 36, 50, 51, 52, 53, 54, 55, 56, 57, 58]);
const isDateCode = c => { const s = String(c).replace(/"[^"]*"|\[[^\]]*\]|\\./g, ''); return /[dy]/i.test(s) || /m{3,}/i.test(s) || /(^|[^h:])m+[-/.]/i.test(s); };
function dateStyles(xml) {
  const custom = {}, out = [];
  if (!xml) return out;
  for (const m of xml.matchAll(/<numFmt\b([^>]*?)\/?>/g)) { const a = attrs(m[1]); custom[+a.numFmtId] = a.formatCode || ''; }
  const xfs = /<cellXfs\b[^>]*>([\s\S]*?)<\/cellXfs>/.exec(xml);
  if (xfs) for (const m of xfs[1].matchAll(/<xf\b([^>]*?)\/?>/g)) { const id = +attrs(m[1]).numFmtId || 0; out.push(DATE_IDS.has(id) || (custom[id] !== undefined && isDateCode(custom[id]))); }
  return out;
}
const pad = n => String(n).padStart(2, '0');
MPX.serialDate = function (v, d1904) {
  const n = Math.floor(+v + 1e-9); if (!(n > 0) || n > 2958465) return null;
  const d = new Date(Date.UTC(d1904 ? 1904 : 1899, d1904 ? 0 : 11, d1904 ? 1 : 30) + n * 864e5);
  return `${pad(d.getUTCDate())}/${pad(d.getUTCMonth() + 1)}/${d.getUTCFullYear()}`;
};
const numText = v => { const n = +v; return isFinite(n) ? String(parseFloat(n.toPrecision(15))) : String(v); };

function sheetRows(xml, shared, dates, d1904) {
  const rows = []; let next = 0;
  for (const rm of xml.matchAll(/<row\b([^>]*?)(?:\/>|>([\s\S]*?)<\/row>)/g)) {
    const ra = attrs(rm[1]), r = ra.r ? +ra.r - 1 : next; next = r + 1;
    if (r >= MAX_ROWS) break;
    if (!rm[2]) continue;
    const cells = []; let nc = 0;
    for (const cm of rm[2].matchAll(/<c\b([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g)) {
      const a = attrs(cm[1]), c = a.r ? colIdx(a.r) : nc; nc = c + 1;
      if (c < 0 || c >= MAX_COLS || !cm[2]) continue;
      const vm = /<v\b[^>]*>([\s\S]*?)<\/v>/.exec(cm[2]), v = vm ? unx(vm[1]) : '';
      let out;
      if (a.t === 's') out = shared[+v] ?? '';
      else if (a.t === 'inlineStr') out = textOf(cm[2]);
      else if (a.t === 'str') out = v;
      else if (a.t === 'b') out = v === '1' ? 'TRUE' : 'FALSE';
      else if (a.t === 'e') out = '';
      else if (v === '') out = '';
      else if (a.t === 'd') out = v.slice(0, 10).replace(/^(\d{4})-(\d\d)-(\d\d)$/, '$3/$2/$1');
      else out = dates[+a.s || 0] ? (MPX.serialDate(v, d1904) || numText(v)) : numText(v);
      cells[c] = String(out).replace(/\r\n?/g, '\n');
    }
    for (let i = 0; i < cells.length; i++) if (cells[i] === undefined) cells[i] = '';
    rows[r] = cells;
  }
  for (let i = 0; i < rows.length; i++) if (!rows[i]) rows[i] = [];
  return rows;
}

/* bytes of an .xlsx -> [{ name, hidden, rows: [[cell text]] }] in workbook order */
MPX.read = async function (bytes, inflateRaw) {
  const f = await unzip(bytes, inflateRaw, n => /^xl\/(workbook\.xml|_rels\/workbook\.xml\.rels|sharedStrings\.xml|styles\.xml|worksheets\/[^/]+\.xml)$/i.test(n));
  const wb = f['xl/workbook.xml']; if (!wb) fail('notxlsx');
  const rels = {};
  for (const m of (f['xl/_rels/workbook.xml.rels'] || '').matchAll(/<Relationship\b([^>]*?)\/?>/g)) { const a = attrs(m[1]); if (a.Id) rels[a.Id] = String(a.Target || '').replace(/^\/?xl\//, '').replace(/^\//, ''); }
  const shared = [];
  for (const m of (f['xl/sharedStrings.xml'] || '').matchAll(/<si\b[^>]*>([\s\S]*?)<\/si>|<si\b[^>]*\/>/g)) shared.push(textOf(m[1] || ''));
  const dates = dateStyles(f['xl/styles.xml']);
  const pr = /<workbookPr\b([^>]*?)\/?>/.exec(wb), d1904 = pr ? /^(1|true)$/i.test(attrs(pr[1]).date1904 || '') : false;
  const sheets = [];
  for (const m of wb.matchAll(/<sheet\b([^>]*?)\/?>/g)) {
    const a = attrs(m[1]), rid = a['r:id'] ?? Object.keys(a).filter(k => /:id$/.test(k)).map(k => a[k])[0], target = rels[rid], xml = target && f['xl/' + target];
    if (!xml) continue;
    sheets.push({ name: String(a.name || '').slice(0, 60), hidden: a.state === 'hidden' || a.state === 'veryHidden', rows: sheetRows(xml, shared, dates, d1904) });
  }
  if (!sheets.length) fail('notxlsx');
  return sheets;
};

/* one sheet -> CSV text. Every Excel row keeps its line, so "row 7" in a message is row 7 in Excel. */
MPX.toCSV = rows => rows.map(r => { let n = r.length; while (n && !String(r[n - 1]).trim()) n--; return r.slice(0, n).map(c => '"' + String(c).replace(/"/g, '""').replace(/\n/g, ' ') + '"').join(','); }).join('\r\n');

/* the page's inflate, built on the browser's DecompressionStream */
MPX.browserInflate = async function (u8) {
  const s = new Blob([u8]).stream().pipeThrough(new DecompressionStream('deflate-raw'));
  return new Uint8Array(await new Response(s).arrayBuffer());
};

if (typeof module !== 'undefined' && module.exports) module.exports = MPX; else root.MPX = MPX;
})(typeof window !== 'undefined' ? window : this);
