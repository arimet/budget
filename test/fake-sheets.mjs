// In-memory stand-in for the parts of SpreadsheetApp that Code.gs uses, so the month-tab logic runs under node.
// Formulas understood: + and -, numbers, "strings", cell and range references (A1, $A$1, 'Tab'!A1, $A$4:A9, $D$4:$D),
// IF(a=b, x, y), COUNTIF, SUMIF and SUMIFS (criterion "<>" = not empty): enough for the running balances and the balance table.
const blank = () => ({ v: '', f: '', bold: false });

export class Sheet {
  constructor(book, name) { this.book = book; this.name = name; this.rows = []; this.hidden = new Set(); }
  getName() { return this.name; }
  setName(n) { this.name = n; return this; }
  getIndex() { return this.book.sheets.indexOf(this) + 1; }
  cell(r, c) {
    while (this.rows.length < r) this.rows.push([]);
    const row = this.rows[r - 1];
    while (row.length < c) row.push(blank());
    return row[c - 1];
  }
  peek(r, c) { return (this.rows[r - 1] || [])[c - 1] || blank(); }
  getLastRow() {
    for (let r = this.rows.length; r > 0; r--) if (this.rows[r - 1].some((x) => x.v !== '' || x.f)) return r;
    return 0;
  }
  getLastColumn() { return this.rows.reduce((m, row) => Math.max(m, row.reduce((k, x, i) => (x.v !== '' || x.f ? i + 1 : k), 0)), 0); }
  getRange(r, c, nr = 1, nc = 1) { return new Range(this, r, c, nr, nc); }
  getDataRange() { return this.getRange(1, 1, Math.max(1, this.getLastRow()), Math.max(1, this.getLastColumn())); }
  // Like Sheets, inserting or deleting a row shifts the row numbers in formulas that point below it.
  insertRowAfter(r) { this.rows.splice(r, 0, []); this.shiftRefs(r, +1); return this; }
  deleteRow(r) { this.rows.splice(r - 1, 1); this.shiftRefs(r, -1); return this; }
  // A range whose last row is deleted shrinks; a single cell on the deleted row becomes #REF!, as in Sheets.
  shiftRefs(from, by) {
    const fix = (f, local) => f.replace(REF, (all, q, tab, d1, c1, d2, r1, d3, c2, d4, r2) => {
      if (!(tab ? tab === this.name : local)) return all;
      const start = +r1 > from ? +r1 + by : +r1;
      if (c2 === undefined) return by < 0 && +r1 === from ? '#REF!' : `${q || ''}${d1}${c1}${d2}${start}`;
      const end = r2 === '' ? '' : +r2 > from || (by < 0 && +r2 === from) ? +r2 + by : +r2;
      return `${q || ''}${d1}${c1}${d2}${start}:${d3}${c2}${d4}${end}`;
    });
    this.book.sheets.forEach((s) => s.rows.forEach((row) => row.forEach((x) => { if (x.f) x.f = fix(x.f, s === this); })));
  }
  hideColumns(c) { this.hidden.add(c); }
  getMaxRows() { return Math.max(1000, this.rows.length); }
  setFrozenRows() {}
  copyTo(book) {
    const s = new Sheet(book, 'Copie de ' + this.name);
    s.rows = this.rows.map((row) => row.map((x) => ({ ...x })));
    book.sheets.push(s);
    return s;
  }
  // Value of a cell with formulas evaluated.
  value(r, c) {
    const x = this.peek(r, c);
    if (!x.f) return x.v;
    if (x.f.includes('#REF!')) return '#REF!';
    // Like a Sheets set to a French locale: a formula written as a value is read with ';' separators, so a ',' breaks it.
    if (x.local && x.f.includes(',')) return '#ERROR!';
    return evaluate(this, x.f.slice(1));
  }
}
const n = (v) => (v === '' ? 0 : Number(v));
const REF = /('([^']+)'!)?(\$?)([A-Z]{1,2})(\$?)(\d+)(?::(\$?)([A-Z]{1,2})(\$?)(\d*))?/g;
const colNum = (s) => [...s].reduce((k, ch) => k * 26 + ch.charCodeAt(0) - 64, 0);

// A small recursive-descent reader for the formula shapes listed at the top.
function evaluate(sheet, src) {
  let i = 0;
  const fail = () => { throw new Error('fake: unknown formula =' + src); };
  const val = (x) => (x && x.cell ? x.sh.value(x.r, x.c) : x);
  const ref = () => {
    const m = src.slice(i).match(new RegExp('^' + REF.source));
    if (!m) return null;
    i += m[0].length;
    const sh = m[2] ? sheet.book.getSheetByName(m[2]) : sheet;
    if (m[8] === undefined) return { cell: true, sh, r: +m[6], c: colNum(m[4]) };
    return { sh, r1: +m[6], c1: colNum(m[4]), r2: m[10] ? +m[10] : Math.max(sh.rows.length, +m[6]), c2: colNum(m[8]) };
  };
  const sumIfs = (sum, pairs) => {
    let s = 0;
    for (let r = 0; r <= sum.r2 - sum.r1; r++) for (let c = 0; c <= sum.c2 - sum.c1; c++) {
      const ok = pairs.every(([rg, crit]) => { const v = rg.sh.value(rg.r1 + r, rg.c1 + c); return crit === '<>' ? v !== '' : String(v) === String(crit); });
      if (ok) s += n(sum.sh.value(sum.r1 + r, sum.c1 + c));
    }
    return s;
  };
  const call = (name, a) => {
    if (name === 'IF') return val(a[0]) ? val(a[1]) : val(a[2]);
    if (name === 'SUMIF') return sumIfs(a[2], [[a[0], val(a[1])]]);
    if (name === 'COUNTIF') { let k = 0; for (let r = a[0].r1; r <= a[0].r2; r++) for (let c = a[0].c1; c <= a[0].c2; c++) if (String(a[0].sh.value(r, c)) === String(val(a[1]))) k++; return k; }
    if (name === 'SUMIFS') { const p = []; for (let k = 1; k < a.length; k += 2) p.push([a[k], val(a[k + 1])]); return sumIfs(a[0], p); }
    return fail();
  };
  const primary = () => {
    if (src[i] === '"') { const j = src.indexOf('"', i + 1); const s = src.slice(i + 1, j); i = j + 1; return s; }
    if (src[i] === '-') { i++; return -n(val(primary())); }
    let m = src.slice(i).match(/^\d+(\.\d+)?/);
    if (m) { i += m[0].length; return +m[0]; }
    m = src.slice(i).match(/^([A-Z]+)\(/);
    if (m) {
      i += m[0].length;
      const args = [];
      while (src[i] !== ')') { args.push(cmp()); if (src[i] === ',') i++; else if (src[i] !== ')') fail(); }
      i++;
      return call(m[1], args);
    }
    return ref() || fail();
  };
  const expr = () => {
    let v = primary();
    while (src[i] === '+' || src[i] === '-') { const sign = src[i++] === '+' ? 1 : -1; v = n(val(v)) + sign * n(val(primary())); }
    return v;
  };
  const cmp = () => { const a = expr(); if (src[i] !== '=') return a; i++; return String(val(a)) === String(val(expr())); };
  const out = val(cmp());
  if (i !== src.length) fail();
  return out;
}

class Range {
  constructor(sh, r, c, nr, nc) { Object.assign(this, { sh, r, c, nr, nc }); }
  getSheet() { return this.sh; }
  getRow() { return this.r; }
  getColumn() { return this.c; }
  getNumRows() { return this.nr; }
  getNumColumns() { return this.nc; }
  offset(dr, dc) { return new Range(this.sh, this.r + dr, this.c + dc, this.nr, this.nc); }
  setDataValidation(rule) { this.each((r, c) => { this.sh.cell(r, c).rule = rule; }); return this; }
  getDataValidation() { return this.sh.peek(this.r, this.c).rule || null; }
  each(fn) { const out = []; for (let i = 0; i < this.nr; i++) { const row = []; for (let j = 0; j < this.nc; j++) row.push(fn(this.r + i, this.c + j, i, j)); out.push(row); } return out; }
  getValues() { return this.each((r, c) => { const v = this.sh.value(r, c); return typeof v === 'number' ? Math.round(v * 100) / 100 : v; }); }
  getValue() { return this.getValues()[0][0]; }
  getFormulas() { return this.each((r, c) => this.sh.peek(r, c).f); }
  getFormula() { return this.getFormulas()[0][0]; }
  getFontWeights() { return this.each((r, c) => (this.sh.peek(r, c).bold ? 'bold' : 'normal')); }
  // setValues/setValue read a formula in the spreadsheet's locale; setFormula/setFormulas always in English.
  setValues(vals, english = false) { this.each((r, c, i, j) => { const x = this.sh.cell(r, c); const v = vals[i][j]; if (typeof v === 'string' && v.startsWith('=')) { x.f = v; x.v = ''; x.local = !english; } else { x.v = v; x.f = ''; } }); return this; }
  setValue(v) { return this.setValues([[v]]); }
  setFormula(f) { return this.setValues([[f]], true); }
  setFormulas(fs) { return this.setValues(fs, true); }
  setFontWeight(w) { this.each((r, c) => { this.sh.cell(r, c).bold = w === 'bold'; }); return this; }
  setFontWeights(ws) { this.each((r, c, i, j) => { this.sh.cell(r, c).bold = ws[i][j] === 'bold'; }); return this; }
  clearContent() { this.each((r, c) => { const x = this.sh.cell(r, c); x.v = ''; x.f = ''; }); return this; }
  setNumberFormat() { return this; }
  setNumberFormats() { return this; }
}

export class Book {
  constructor() { this.sheets = []; this.active = null; }
  getSheetByName(name) { return this.sheets.find((s) => s.name === name) || null; }
  getSheets() { return this.sheets.slice(); }
  insertSheet(name) { const s = new Sheet(this, name); this.sheets.push(s); return s; }
  deleteSheet(s) { this.sheets.splice(this.sheets.indexOf(s), 1); }
  getSpreadsheetTimeZone() { return 'Europe/Paris'; }
  getEditors() { return (this.editors || []).map((e) => ({ getEmail: () => e })); }
  getOwner() { return { getEmail: () => this.owner || '' }; }
  setActiveSheet(s) { this.active = s; return s; }
  moveActiveSheet(pos) { this.sheets.splice(this.sheets.indexOf(this.active), 1); this.sheets.splice(pos - 1, 0, this.active); }
  // Test helper: a sheet from rows of values; a value starting with '**' is written bold.
  add(name, rows) {
    const s = this.insertSheet(name);
    rows.forEach((row, i) => row.forEach((v, j) => {
      if (v === undefined || v === null) return;
      const bold = typeof v === 'string' && v.startsWith('**');
      s.getRange(i + 1, j + 1).setValue(bold ? v.slice(2) : v);
      if (bold) s.cell(i + 1, j + 1).bold = true;
    }));
    return s;
  }
}

const pad = (x) => ('0' + x).slice(-2);
// Runs the source of Code.gs against a Book, with "today" pinned. Returns the script's global functions.
export function loadCodeFrom(src, book, today) {
  let uuid = 0;
  const props = {}, cache = {};
  const globals = {
    SpreadsheetApp: {
      getActive: () => book, getUi: () => ({}), flush: () => {},
      newDataValidation: () => { const rule = { list: null, allowInvalid: true };
        const b = { requireValueInList: (l) => { rule.list = l; return b; }, requireValueInRange: (r) => { rule.range = r; return b; }, setAllowInvalid: (x) => { rule.allowInvalid = x; return b; }, build: () => rule };
        return b; }
    },
    Session: { getScriptTimeZone: () => 'Europe/Paris' },
    LockService: { getScriptLock: () => ({ waitLock() {}, releaseLock() {} }) },
    Utilities: {
      getUuid: () => ('0000000' + (++uuid).toString(16)).slice(-8) + '-0000-4000-8000-' + ('00000000000' + (uuid * 7919).toString(16)).slice(-12),
      // Not SHA-256: a stable stand-in so the password checks run under node and in the browser preview.
      computeDigest: (alg, text) => Array.from(String(text)).map((c, i) => (c.charCodeAt(0) * 31 + i) % 256),
      base64Encode: (bytes) => bytes.join('.'),
      base64EncodeWebSafe: (x) => String(x).length.toString(36), computeRsaSha256Signature: () => 'sig',
      sleep: () => {},
      DigestAlgorithm: { SHA_256: 'sha256' }, Charset: { UTF_8: 'utf8' },
      formatDate: (d, tz, f) => f.replace('yyyy', d.getFullYear()).replace('MM', pad(d.getMonth() + 1)).replace('dd', pad(d.getDate()))
    },
    PropertiesService: { getScriptProperties: () => ({
      getProperty: (k) => (k in props ? props[k] : null), setProperty: (k, v) => { props[k] = String(v); }, deleteProperty: (k) => { delete props[k]; } }) },
    HtmlService: { createHtmlOutput: (html) => ({ html, setTitle() { return this; }, addMetaTag() { return this; } }) },
    ContentService: { MimeType: { JSON: 'json' }, createTextOutput: (t) => ({ text: t, setMimeType() { return this; } }) },
    // Google's tokeninfo endpoint: the test registers which ID tokens exist (book.idTokens) and what they say.
    // Enable Banking: a test sets book.eb = (method, path, payload) => ({ code, body }).
    UrlFetchApp: { fetch: (url, opts = {}) => {
      if (url.startsWith('https://api.enablebanking.com')) {
        const r = book.eb(opts.method || 'get', url.slice(29), opts.payload && JSON.parse(opts.payload));
        return { getResponseCode: () => r.code, getContentText: () => JSON.stringify(r.body) };
      }
      const t = decodeURIComponent(url.split('id_token=')[1] || ''), info = (book.idTokens || {})[t];
      return { getResponseCode: () => (info ? 200 : 400), getContentText: () => JSON.stringify(info || { error: 'invalid_token' }) };
    } },
    CacheService: { getScriptCache: () => ({ get: (k) => (k in cache ? cache[k] : null), put: (k, v) => { cache[k] = v; }, remove: (k) => { delete cache[k]; },
      putAll: (o) => { Object.assign(cache, o); }, getAll: (ks) => Object.fromEntries(ks.filter((k) => k in cache).map((k) => [k, cache[k]])) }) }
  };
  const names = [...src.matchAll(/^function (\w+)/gm)].map((m) => m[1]).concat(['TABS', 'MONTHS_FR', 'GOOGLE_CLIENT_ID']);
  const body = src + `\nnow = function () { return new Date(${JSON.stringify(today + 'T12:00:00')}); };\nnowMs = function () { return Date.now() + (globalThis.__clock || 0); };\nreturn { ${names.join(', ')} };`;
  return new Function(...Object.keys(globals), body)(...Object.values(globals));
}
