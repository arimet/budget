// Bank exports (La Banque Postale, BoursoBank CSV) and connected accounts against the month tabs: what is already there, which forecasts went through,
// and what is missing. Pure functions, tested by test/bank.test.mjs.
import { Calc } from './calc.js';

var STOP = { prelevement: 1, de: 1, du: 1, virement: 1, cb: 1, achat: 1, pour: 1, a: 1, la: 1, le: 1, les: 1 };

function title(word) {
  return (word.match(/\./g) || []).length >= 2 ? word : word.charAt(0).toUpperCase() + word.slice(1).toLowerCase();
}

// The merchant or payee, readable: "ACHAT CB PAPA FRIES 03.11.26 …" (La Banque Postale) or "CARTE 03/11/26 PAPA FRIES CB*1234"
// (BoursoBank) → "Papa Fries".
function merchant(label) {
  var s = label.replace(/^CARTE \d\d\/\d\d\/\d\d\s+/, '').replace(/^(PRLV|VIR) (SEPA|INST)\s+/, '').replace(/\s+CB\*\d+$/, '')
    .replace(/^\d?ACHAT CB\s+/, '').replace(/\s+\d\d\.\d\d\.\d\d.*$/, '')
    .replace(/^PRELEVEMENT DE\s+/, '').replace(/^VIREMENT (INSTANTANE )?(WERO )?(PERMANENT )?(DE|A|POUR)\s+/, '')
    .replace(/\s+(REF\b|REFERENCE\b|IDENT\b|MANDAT\b|EUR\b|CARTE\b).*$/, '').replace(/\s+\d{5,}.*$/, '').trim();
  return s.split(/\s+/).map(title).join(' ');
}

// A card payment, and the day it was made (the bank books it days later).
function isCard(label) { return /ACHAT CB|^CARTE \d\d\//.test(label); }
function cardDate(label) {
  var m = label.match(/^CARTE (\d\d)\/(\d\d)\/(\d\d)/) || (/ACHAT CB/.test(label) && label.match(/(\d\d)\.(\d\d)\.(\d\d)/));
  return m ? '20' + m[3] + '-' + m[2] + '-' + m[1] : '';
}
function isoDay(s) { var m = s.match(/^(\d\d)\/(\d\d)\/(\d{4})$/); return m ? m[3] + '-' + m[2] + '-' + m[1] : s; }

// An export file of the account `account`: La Banque Postale ("Date;Libellé;Montant(EUROS)" after a few lines) or BoursoBank
// (a "dateOp;dateVal;label;…;amount;…" header).
function parse(text, account) {
  var lines = text.replace(/^\uFEFF/, '').split(/\r?\n/);
  if (/^"?dateOp"?;/.test(lines[0])) return parseBourso(lines, account || '');
  var start = lines.findIndex(function (l) { return /^Date;/.test(l); });
  return lines.slice(start + 1).filter(function (l) { return /^\d\d\/\d\d\/\d{4};/.test(l); }).map(function (l) {
    var m = l.match(/^(\d\d)\/(\d\d)\/(\d{4});"?(.*?)"?;(-?[\d\s]+,\d\d)\s*$/);
    var label = m[4].replace(/\s+/g, ' ').trim(), posted = m[3] + '-' + m[2] + '-' + m[1];
    return { posted: posted, date: cardDate(label) || posted, label: label,
      amount: -Number(m[5].replace(/\s/g, '').replace(',', '.')), card: isCard(label), merchant: merchant(label), account: account || '' };
  });
}
// ponytail: split on ';' — a label holding a ';' would shift the columns; a real CSV reader if BoursoBank writes one.
function parseBourso(lines, account) {
  var cells = function (l) { return l.split(';').map(function (c) { return c.replace(/^"|"$/g, '').trim(); }); };
  var head = cells(lines[0]), at = function (k) { return head.indexOf(k); };
  return lines.slice(1).filter(function (l) { return /^"?(\d{4}-\d\d-\d\d|\d\d\/\d\d\/\d{4})"?;/.test(l); }).map(function (l) {
    var c = cells(l), label = c[at('label')].replace(/\s+/g, ' '), posted = isoDay(c[at('dateOp')]);
    var amount = -Number(c[at('amount')].replace(/\s/g, '').replace(',', '.'));
    return { posted: posted, date: cardDate(label) || posted, label: label, amount: Math.round(amount * 100) / 100, card: isCard(label),
      merchant: merchant(label), account: account };
  });
}

// Transactions from the bank connection (Enable Banking, booked only), as the CSV lines above.
function fromApi(list) {
  return list.filter(function (t) { return t.status === 'BOOK'; }).map(function (t) {
    var label = (t.remittance_information || []).join(' ').replace(/\s+/g, ' ').trim();
    var who = t.credit_debit_indicator === 'CRDT' ? t.debtor : t.creditor;
    if (!label) label = (who && who.name) || '';
    var posted = t.booking_date || t.value_date;
    var amount = Number(t.transaction_amount.amount) * (t.credit_debit_indicator === 'CRDT' ? -1 : 1);
    return { posted: posted, date: cardDate(label) || t.transaction_date || posted, label: label,
      amount: Math.round(amount * 100) / 100, card: isCard(label), merchant: who && who.name ? merchant(who.name) : merchant(label),
      account: t.account || '', ref: t.ref || '' };
  });
}

function days(a, b) { return Math.abs((new Date(a) - new Date(b)) / 864e5); }
function words(s) { return Calc.norm(s).split(' ').filter(function (w) { return w && !STOP[w]; }); }

// Bank lines against the Sheets, in passes so a loose match never takes a row an exact one needs:
// known (same amount, close date), differs (probably the same line typed differently: same name, or only a close
// amount, which the app asks about), toPass (a forecast that went through), missing; then waiting = forecasts not
// passed, and orphans = real lines of the Sheets the bank does not show.
// The bank's date rules: a line belongs to the month the bank booked it. `ym` keeps only the lines booked that month
// (the others count as skipped). A card payment typed the month before is looked for there too, and listed in `shift`
// (a move to the bank's month is offered); every item carries `date`, the date to write.
// With several accounts, a line is only compared with rows of its own account (a row without account is the default
// one's), a bank reference already in the Sheets settles it first, and an internal transfer whose other half is on
// another account is filed by Bank.transfer.
function reconcile(data, ops, ym) {
  var accounts = data.accounts || [], multi = accounts.length >= 2, def = accounts.length ? accounts[0].name : '';
  var acct = function (x) { return x.account || def; }, imported = {};
  ops.forEach(function (op) { imported[acct(op)] = 1; });
  var mine = function (r) { return !multi || imported[acct(r)]; };
  var tabs = {}, used = {}, out = { known: [], differs: [], shift: [], toPass: [], missing: [], waiting: [], orphans: [], skipped: 0 };
  var home = {};
  data.months.forEach(function (m) { tabs[m.ym] = m; m.rows.forEach(function (r) { home[r.id] = m.ym; }); });
  var todo = [], seen = {};
  ops.forEach(function (op) {
    var booked = tabs[op.posted.slice(0, 7)], made = tabs[op.date.slice(0, 7)];
    var m = ym ? (op.posted.slice(0, 7) === ym ? booked : null) : booked || made;
    if (!m) { out.skipped++; return; }
    seen[m.ym] = m;
    // Where the line is written: the bank's date when that month has a tab.
    todo.push({ op: op, m: m, date: booked ? op.posted : op.date, rows: made && made !== m ? m.rows.concat(made.rows) : m.rows });
  });
  var free = function (r) { return !used[r.id]; };
  var near = function (r, op, n) { return days(r.date, op.date) <= n || days(r.date, op.posted) <= n; };
  // `rank`, when given, picks the best candidate (lowest value) instead of the first.
  var pass = function (find, keep, rank) {
    todo = todo.filter(function (t) {
      var found = t.rows.filter(function (x) { return free(x) && (!multi || acct(x) === acct(t.op)) && find(x, t.op, t); });
      if (rank) found.sort(function (a, b) { return rank(a, t.op) - rank(b, t.op); });
      var r = found[0];
      if (!r) return true;
      used[r.id] = 1; keep(t.op, r, t); return false;
    });
  };
  var signed = function (r) { return r.debit - r.credit; };
  // A typo in the amount: within 1 €, or 3 % for bigger sums (5 € at most).
  var close = function (r, op) { return Math.abs(signed(r) - op.amount) <= Math.min(5, Math.max(1, Math.abs(op.amount) * 0.03)) + 0.005; };
  var known = function (op, r, t) {
    out.known.push({ op: op, row: r });
    // Typed in another month than the one the bank booked it in: a move is offered.
    if (home[r.id] !== t.date.slice(0, 7)) out.shift.push({ op: op, row: r, from: home[r.id], date: t.date });
  };
  pass(function (r, op) { return !r.forecast && r.ref && r.ref === op.ref && Math.abs(signed(r) - op.amount) < 0.005; }, known);
  pass(function (r, op) { return !r.forecast && Math.abs(r.debit - r.credit - op.amount) < 0.005 && near(r, op, 3); }, known);
  // A transfer whose two halves are both at the bank is never offered as "maybe the same" as another row.
  var opLegs = multi ? todo.map(function (t) { return { amount: t.op.amount, date: t.op.posted, account: acct(t.op), op: t.op }; }) : [];
  var paired = opLegs.filter(function (l) { return transfer(l, opLegs, accounts); }).map(function (l) { return l.op; });
  var loose = function (find) { return function (r, op, t) { return paired.indexOf(op) < 0 && find(r, op, t); }; };
  pass(loose(function (r, op) {
    var w = words(r.label).filter(function (x) { return x.length >= 3; }), o = words(op.label + ' ' + op.merchant);
    return !r.forecast && near(r, op, 5) && (r.debit - r.credit > 0) === (op.amount > 0) && w.some(function (x) { return o.indexOf(x) >= 0; });
  }), function (op, r, t) { out.differs.push({ op: op, row: r, why: 'name', sure: close(r, op), date: t.date }); });
  // Another name but nearly the same amount a few days apart: maybe the same line, typed by hand. Asked, never assumed.
  pass(loose(function (r, op) { return !r.forecast && near(r, op, 4) && (signed(r) > 0) === (op.amount > 0) && close(r, op); }),
    function (op, r, t) { out.differs.push({ op: op, row: r, why: 'amount', sure: false, date: t.date }); },
    function (r, op) { return Math.abs(signed(r) - op.amount); });
  pass(function (r, op, t) {
    // A forecast only of the month the bank booked the line in.
    if (!r.forecast || r.envelope || home[r.id] !== t.m.ym || (op.amount > 0 ? !r.debit : !r.credit)) return false;
    var w = words(r.label), o = words(op.label);
    return (w.length && w.every(function (x) { return o.indexOf(x) >= 0; })) || Math.abs((r.debit || r.credit) - Math.abs(op.amount)) < 0.01;
  }, function (op, r, t) { out.toPass.push({ op: op, forecast: r, date: t.date }); });
  // The other halves a transfer can have: the bank lines still missing, and the real rows of the Sheets.
  var legs = multi ? todo.map(function (t) { return { amount: t.op.amount, date: t.op.posted, account: acct(t.op), op: t.op }; }) : [];
  if (multi) data.months.forEach(function (m) {
    m.rows.forEach(function (r) { if (!r.forecast && r.date) legs.push({ amount: signed(r), date: r.date, account: acct(r) }); });
  });
  todo.forEach(function (t) {
    var leg = legs.filter(function (l) { return l.op === t.op; })[0];
    var s = (leg && transfer(leg, legs, accounts)) || Calc.suggest(data, t.op.merchant.replace(/\./g, '')) || { cat: 'Divers', sub: 'À classer' };
    out.missing.push({ op: t.op, cat: s.cat, sub: s.sub, who: s.who || null, date: t.date });
  });
  (ym ? [tabs[ym]].filter(Boolean) : Object.keys(seen).map(function (k) { return seen[k]; })).forEach(function (m) {
    m.rows.forEach(function (r) { if (r.forecast && !r.envelope && free(r) && mine(r)) out.waiting.push(r); });
  });
  // Typed in the Sheets, not at the bank: only up to the bank's last line (a card payment takes days to show).
  var lastSeen = ops.reduce(function (d, op) { return op.posted > d ? op.posted : d; }, '');
  Object.keys(seen).forEach(function (k) {
    seen[k].rows.forEach(function (r) { if (!r.forecast && free(r) && mine(r) && r.date && r.date <= lastSeen && (r.cat !== 'Divers' || r.sub !== 'Virements internes')) out.orphans.push(r); });
  });
  return out;
}

// An internal transfer: one line of `others` on another account, same amount the other way, 3 days apart at most, and each
// the other's only candidate. Between two household accounts or two personal ones: "Virements internes"; between the
// household and a personal account, either way: that person's pocket money. Lines are { amount (debit > 0), date, account }.
function transfer(leg, others, accounts) {
  var type = {}, person = {};
  accounts.forEach(function (a) { type[a.name] = a.type; person[a.name] = a.person; });
  var match = function (x, y) {
    return x !== y && x.account && y.account && x.account !== y.account && Math.abs(x.amount + y.amount) < 0.005 && days(x.date, y.date) <= 3;
  };
  var c = others.filter(function (o) { return match(leg, o); });
  if (c.length !== 1 || others.filter(function (o) { return match(c[0], o); }).length !== 1) return null;
  var a = type[leg.account], b = type[c[0].account];
  if ((a !== 'Foyer' && a !== 'Perso') || (b !== 'Foyer' && b !== 'Perso')) return null;
  if (a === b) return { cat: 'Divers', sub: 'Virements internes', who: null };
  var p = person[a === 'Perso' ? leg.account : c[0].account];
  return { cat: 'Argent de poche', sub: 'Argent de poche', who: p ? [p] : null };
}

export var Bank = { parse: parse, fromApi: fromApi, reconcile: reconcile, merchant: merchant, transfer: transfer };
