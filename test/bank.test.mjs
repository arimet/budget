// Run: node test/bank.test.mjs
import assert from 'node:assert/strict';
import { Bank } from '../src/bank.js';
const plain = (v) => JSON.parse(JSON.stringify(v));

// A La Banque Postale export: a few header lines, then "Date;Libellé;Montant(EUROS)".
const csv = [
  'Numéro Compte   ;0000000X000', 'Type         ;CCP', 'Compte tenu en  ;euros', 'Date            ;07/11/2026', 'Solde (EUROS)   ;109,25', '',
  'Date;Libellé;Montant(EUROS)',
  '06/11/2026;"ACHAT CB AUCHAN.FR      03.11.26 CARTE NUMERO                337 OC ";-82,12',
  '05/11/2026;"PRELEVEMENT DE FREE MOBILE REF : fmpmt-1 IDENT : FR07 MANDAT : FM-1";-19,98',
  '04/11/2026;"ACHAT CB PAPA FRIES     03.11.26 CARTE NUMERO                514  ";-10,70',
  '03/11/2026;"VIREMENT DE  C.P.A.M. DE MEURTHE 263060002543 REFERENCE : 0190307600023001";9,00',
  '28/10/2026;"ACHAT CB OLD SHOP       27.10.26 CARTE NUMERO                514  ";-5,00',
  ''
].join('\r\n');

const ops = Bank.parse(csv);
assert.equal(ops.length, 5);
assert.deepEqual(plain(ops[0]), { posted: '2026-11-06', date: '2026-11-03', label: 'ACHAT CB AUCHAN.FR 03.11.26 CARTE NUMERO 337 OC', amount: 82.12, card: true, merchant: 'Auchan.fr', account: '' });
assert.equal(ops[3].amount, -9, 'a credit is a negative spending');
assert.equal(ops[1].merchant, 'Free Mobile');
assert.equal(ops[3].merchant, 'C.P.A.M. De Meurthe');

let n = 0;
const row = (date, label, debit, cat, sub, extra = {}) => ({ id: 'r' + n++, row: 0, date, means: '', label, credit: 0, debit, cat, sub, who: ['Foyer'],
  forecast: false, envelope: false, ...extra });
const data = {
  categories: [{ cat: 'Alimentation', sub: 'Restaurants', emoji: '', keywords: ['fries'] }, { cat: 'Santé', sub: 'Remboursements', emoji: '', keywords: ['cpam'] }],
  months: [{ ym: '2026-11', tab: 'Novembre 2026', opening: 0, rows: [
    row('2026-11-03', 'Auchan', 82.12, 'Alimentation', 'Courses'),
    row('', 'Prélèvement de Free Mobile', 18.99, 'Abonnements & télécoms', 'Mobile', { id: 'prev:fm', forecast: true }),
    row('', 'Alimentation', 300, 'Alimentation', '', { id: 'env:Alimentation|', forecast: true, envelope: true }),
  ] }],
};
const r = Bank.reconcile(data, ops);
assert.deepEqual(plain(r.known.map((k) => k.op.merchant)), ['Auchan.fr'], 'already typed: same amount, close date');
assert.deepEqual(plain(r.toPass.map((p) => [p.op.merchant, p.forecast.id, p.op.amount])), [['Free Mobile', 'prev:fm', 19.98]], 'the forecast is passed at the real amount');
assert.deepEqual(plain(r.missing.map((m) => [m.op.merchant, m.cat, m.sub])), [['Papa Fries', 'Alimentation', 'Restaurants'], ['C.P.A.M. De Meurthe', 'Santé', 'Remboursements']]);
assert.equal(r.skipped, 1, 'October has no tab: left out');

// The diff of one month: lines that differ from the Sheets, missing ones, forecasts passed or still waiting.
const data2 = { categories: data.categories, months: [{ ym: '2026-11', tab: 'Novembre 2026', opening: 0, rows: [
  row('2026-11-03', 'Auchan', 82.12, 'Alimentation', 'Courses'),
  row('2026-11-04', 'Papa Fries', 10, 'Alimentation', 'Restaurants'),
  row('', 'Prélèvement de Free Mobile', 18.99, 'Abonnements & télécoms', 'Mobile', { id: 'prev:fm2', forecast: true }),
  row('', 'Loyer', 800, 'Logement', 'Loyer', { id: 'prev:loyer', forecast: true }),
  row('', 'Alimentation', 300, 'Alimentation', '', { id: 'env:Alimentation|', forecast: true, envelope: true }),
] }] };
const d2 = Bank.reconcile(data2, ops, '2026-11');
assert.deepEqual(plain(d2.known.map((k) => k.op.merchant)), ['Auchan.fr']);
assert.deepEqual(plain(d2.differs.map((x) => [x.op.merchant, x.row.debit, x.op.amount])), [['Papa Fries', 10, 10.7]], 'same shop, close date, other amount');
assert.deepEqual(plain(d2.toPass.map((p) => p.forecast.id)), ['prev:fm2']);
assert.deepEqual(plain(d2.missing.map((m) => m.op.merchant)), ['C.P.A.M. De Meurthe']);
assert.deepEqual(plain(d2.waiting.map((f) => f.id)), ['prev:loyer'], 'not passed yet; budgets are not forecasts');
assert.equal(d2.skipped, 1, 'October is outside the month');
const late = Bank.reconcile(data2, [{ posted: '2026-11-02', date: '2026-10-31', label: 'ACHAT CB X 31.10.26', amount: 4, card: true, merchant: 'X' }], '2026-11');
assert.deepEqual([late.skipped, late.missing.length, late.missing[0].date], [0, 1, '2026-11-02'], 'paid on 31 October, booked in November: November\'s, at the bank\'s date');


// Probable duplicates: a line typed with a slightly wrong amount and another name is offered as "the same?", never added
// in silence; lines of the Sheets the bank does not show are listed too.
const op = (posted, date, label, amount) => ({ posted, date, label, amount, card: /ACHAT CB/.test(label), merchant: Bank.merchant(label) });
const data3 = { categories: [], months: [{ ym: '2026-11', tab: 'Novembre 2026', opening: 0, rows: [
  row('2026-11-03', 'Essence', 83.4, 'Transport', 'Carburant', { id: 'gas' }),
  row('2026-11-05', 'Auchan', 50, 'Alimentation', 'Courses', { id: 'auchan' }),
  row('2026-11-06', 'Boulangerie', 6.4, 'Alimentation', 'Boulangerie & marché', { id: 'bread' }),
  row('2026-11-07', 'Cadeau mamie', 40, 'Shopping', 'Cadeaux', { id: 'gift' }),
  row('2026-11-20', 'Tapé hier', 12, 'Divers', 'Imprévus', { id: 'late' }),
] }] };
const d3 = Bank.reconcile(data3, [
  op('2026-11-04', '2026-11-02', 'ACHAT CB CERTAS ESSOF13 02.11.26 CARTE NUMERO 337', 83.6),
  op('2026-11-06', '2026-11-05', 'ACHAT CB AUCHAN.FR 05.11.26 CARTE NUMERO 337', 50.5),
  op('2026-11-09', '2026-11-08', 'ACHAT CB MARIE BLACHERE 08.11.26 CARTE NUMERO 337', 9.9),
  op('2026-11-10', '2026-11-10', 'PRELEVEMENT DE ORANGE SA', 44.99),
], '2026-11');
assert.deepEqual(plain(d3.differs.map((x) => [x.row.id, x.op.amount, x.why, x.sure])), [['auchan', 50.5, 'name', true], ['gas', 83.6, 'amount', false]],
  'same name: surely the same; close amount only: asked');
assert.deepEqual(plain(d3.missing.map((m) => m.op.merchant)), ['Marie Blachere', 'Orange Sa'], '9,90 is too far from the 6,40 typed: a new line');
assert.deepEqual(plain(d3.orphans.map((r) => r.id)), ['bread', 'gift'], 'typed, not at the bank; a line dated after the last bank line is not one yet');

// The bank's date rules: a card payment typed in the month it was made, but booked the month after, is found in the
// previous tab and offered a move to the month of the bank; nothing is added twice.
{
  const data4 = { categories: [], months: [
    { ym: '2026-10', tab: 'Octobre 2026', opening: 0, rows: [row('2026-10-30', 'Pharmacie', 27.36, 'Santé', 'Pharmacie', { id: 'pharma', means: 'CB du 30/10' }),
      row('2026-10-29', 'Plein', 60, 'Transport', 'Carburant', { id: 'fuel', means: 'CB du 29/10' })] },
    { ym: '2026-11', tab: 'Novembre 2026', opening: 0, rows: [row('2026-11-03', 'Auchan', 50, 'Alimentation', 'Courses', { id: 'nov' })] }] };
  const bank = [op('2026-11-02', '2026-10-30', 'ACHAT CB SAINT GEORGES 30.10.26 CARTE NUMERO 514', 27.36),
    op('2026-11-03', '2026-10-29', 'ACHAT CB RELAIS 29.10.26 CARTE NUMERO 514', 60.4),
    op('2026-11-04', '2026-11-03', 'ACHAT CB AUCHAN.FR 03.11.26 CARTE NUMERO 337', 50),
    op('2026-10-30', '2026-10-29', 'ACHAT CB OCTOBRE 29.10.26 CARTE NUMERO 337', 9)];
  const nov = Bank.reconcile(data4, bank, '2026-11');
  assert.deepEqual(plain(nov.known.map((k) => k.row.id)), ['pharma', 'nov']);
  assert.deepEqual(plain(nov.shift.map((x) => [x.row.id, x.from, x.date])), [['pharma', '2026-10', '2026-11-02']], 'typed in October, booked in November');
  assert.deepEqual(plain(nov.differs.map((x) => [x.row.id, x.date])), [['fuel', '2026-11-03']], 'a probable duplicate is also looked for in the month before');
  assert.deepEqual([nov.missing.length, nov.skipped], [0, 1], 'the line booked in October is not November\'s');
  const all = Bank.reconcile(data4, bank);
  assert.deepEqual(plain(all.shift.map((x) => x.row.id)), ['pharma'], 'same without a month');
  assert.deepEqual(plain(all.missing.map((m) => [m.op.merchant, m.date])), [['Octobre', '2026-10-30']]);
}

// Transactions from the bank connection (Enable Banking): same shape as the CSV lines; pending ones are left out.
const api = Bank.fromApi([
  { status: 'BOOK', credit_debit_indicator: 'DBIT', transaction_amount: { amount: '12.40', currency: 'EUR' }, booking_date: '2026-11-05',
    remittance_information: ['ACHAT CB PAPA FRIES 03.11.26 EUR 12,40 CARTE NO 123'] },
  { status: 'BOOK', credit_debit_indicator: 'CRDT', transaction_amount: { amount: '2500.00', currency: 'EUR' }, booking_date: '2026-11-28',
    debtor: { name: 'EMPLOYEUR A' }, remittance_information: ['VIREMENT DE EMPLOYEUR A SALAIRE'] },
  { status: 'PDNG', credit_debit_indicator: 'DBIT', transaction_amount: { amount: '5.00', currency: 'EUR' }, booking_date: '2026-11-29', remittance_information: ['EN COURS'] },
]);
assert.deepEqual(plain(api.map((o) => [o.posted, o.date, o.amount, o.card, o.merchant])),
  [['2026-11-05', '2026-11-03', 12.4, true, 'Papa Fries'], ['2026-11-28', '2026-11-28', -2500, false, 'Employeur A']]);

// ---------------------------------------------------------------- several accounts
{
  const accounts = [{ name: 'Main', type: 'Foyer', person: '' }, { name: 'Joint', type: 'Foyer', person: '' }, { name: 'Own A', type: 'Perso', person: 'Alex' }];
  let k = 0;
  const r = (date, label, debit, account, extra = {}) => ({ id: 'x' + k++, row: 0, date, means: '', label, credit: debit < 0 ? -debit : 0, debit: debit > 0 ? debit : 0,
    cat: 'Divers', sub: 'À classer', who: ['Foyer'], forecast: false, envelope: false, account, ref: '', ...extra });
  const op = (date, label, amount, account, ref = '') => ({ posted: date, date, label, amount, card: false, merchant: label, account, ref });
  const base = (rows) => ({ categories: [], accounts, people: ['Foyer', 'Alex'], months: [{ ym: '2026-11', tab: 'Novembre 2026', opening: 0, rows }] });

  // ref match wins over a row with the same amount closer in date
  let d = base([r('2026-11-02', 'Shop', 10, 'Joint', { ref: 'eb-1' }), r('2026-11-05', 'Typed', 10, 'Joint')]);
  let res = Bank.reconcile(d, [op('2026-11-05', 'SHOP', 10, 'Joint', 'eb-1')], '2026-11');
  assert.deepEqual(res.known.map((x) => x.row.label), ['Shop']);
  // M7 (graded up): a reference match needs the same amount too
  d = base([r('2026-11-02', 'Shop', 10, 'Joint', { ref: 'eb-1' })]);
  assert.equal(Bank.reconcile(d, [op('2026-11-25', 'OTHER', 55, 'Joint', 'eb-1')], '2026-11').known.length, 0);
  // rows of another account never matched
  d = base([r('2026-11-03', 'Bakery', 4.5, 'Main')]);
  res = Bank.reconcile(d, [op('2026-11-03', 'BAKERY', 4.5, 'Joint')], '2026-11');
  assert.equal(res.known.length, 0);
  assert.equal(res.missing.length, 1);
  assert.equal(res.orphans.length, 0, 'rows of an account not imported are not orphans');
  // a row without account belongs to the default account
  d = base([r('2026-11-03', 'Bakery', 4.5, undefined)]);
  assert.equal(Bank.reconcile(d, [op('2026-11-03', 'BAKERY', 4.5, 'Main')], '2026-11').known.length, 1);

  // pair foyer to perso is pocket money; pair main to joint is internal; two candidates, no pairing
  d = base([]);
  res = Bank.reconcile(d, [op('2026-11-04', 'VIR SEPA POCHE', 200, 'Joint'), op('2026-11-05', 'VIR SEPA POCHE', -200, 'Own A'),
    op('2026-11-01', 'VIR INST JOINT', 600, 'Main'), op('2026-11-01', 'VIR INST MAIN', -600, 'Joint')], '2026-11');
  assert.deepEqual(res.missing.map((m) => [m.op.account, m.cat, m.sub, m.who]), [
    ['Joint', 'Argent de poche', 'Argent de poche', ['Alex']], ['Own A', 'Argent de poche', 'Argent de poche', ['Alex']],
    ['Main', 'Divers', 'Virements internes', null], ['Joint', 'Divers', 'Virements internes', null]]);
  // both halves at the bank: not offered as "maybe the same" as a row of the same name
  d = base([r('2026-11-01', 'Poche Camille', 150, 'Joint', { cat: 'Argent de poche', sub: 'Argent de poche' })]);
  res = Bank.reconcile(d, [op('2026-11-02', 'VIR SEPA POCHE', 80, 'Joint'), op('2026-11-02', 'VIR SEPA POCHE', -80, 'Own A')], '2026-11');
  assert.equal(res.differs.length, 0);
  assert.deepEqual(res.missing.map((m) => m.cat), ['Argent de poche', 'Argent de poche']);
  // the other half already in the Sheets counts too
  d = base([r('2026-11-01', 'Vers joint', 600, 'Main', { cat: 'Divers', sub: 'Virements internes' })]);
  res = Bank.reconcile(d, [op('2026-11-02', 'VIR INST MAIN', -600, 'Joint')], '2026-11');
  assert.deepEqual([res.missing[0].cat, res.missing[0].sub], ['Divers', 'Virements internes']);
  d = base([]);
  res = Bank.reconcile(d, [op('2026-11-04', 'VIR A', 50, 'Joint'), op('2026-11-04', 'VIR B', -50, 'Own A'), op('2026-11-05', 'VIR C', -50, 'Main')], '2026-11');
  assert.ok(res.missing.every((m) => m.sub !== 'Virements internes' && m.cat !== 'Argent de poche'), 'two candidates: nothing assumed');

  // bourso csv parsed (assumed export header), card date, merchant cleaned
  const bourso = ['dateOp;dateVal;label;category;categoryParent;supplierFound;amount;comment;accountNum;accountLabel;accountbalance',
    '2026-11-04;2026-11-04;"CARTE 02/11/26 SHOP TOWN CB*1234";"Courses";"Vie quotidienne";"shop";"-12,50";;00000000000;"Compte";100,00',
    '2026-11-05;2026-11-05;"PRLV SEPA PHONE CO";"Téléphone";"Logement";"phone";"-9,99";;00000000000;"Compte";90,01',
    '2026-11-06;2026-11-06;"VIR INST FROM SOMEONE";"Virements";"Virements";"";"25,00";;00000000000;"Compte";115,01', ''].join('\n');
  const bo = Bank.parse(bourso, 'Joint');
  assert.deepEqual(bo.map((o) => [o.posted, o.date, o.amount, o.card, o.merchant, o.account]), [
    ['2026-11-04', '2026-11-02', 12.5, true, 'Shop Town', 'Joint'], ['2026-11-05', '2026-11-05', 9.99, false, 'Phone Co', 'Joint'],
    ['2026-11-06', '2026-11-06', -25, false, 'From Someone', 'Joint']]);
  // fromApi keeps account and ref
  const api = Bank.fromApi([{ status: 'BOOK', credit_debit_indicator: 'DBIT', transaction_amount: { amount: '3' }, booking_date: '2026-11-04',
    remittance_information: ['CARTE 03/11/26 SHOP CB*9999'], account: 'Own A', ref: 'eb-7' }]);
  assert.deepEqual([api[0].account, api[0].ref, api[0].date, api[0].merchant], ['Own A', 'eb-7', '2026-11-03', 'Shop']);
}

console.log('bank: all checks pass');
