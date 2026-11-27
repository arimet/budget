// Run: node test/sheets.test.mjs — Code.gs against an in-memory spreadsheet laid out like hand-kept month tabs.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { Book, loadCodeFrom } from './fake-sheets.mjs';

const SRC = readFileSync(new URL('../apps-script/Code.gs', import.meta.url), 'utf8');
const loadCode = (b, today = '2026-11-07') => loadCodeFrom(SRC, b, today);

const HEAD = ['Date', 'CB / Chèque', 'Libellé', 'Crédit', 'Débit', 'Solde', '', 'Catégorie', 'Sous-catégorie', 'Pour', 'ID'];
const d = (s) => new Date(s + 'T00:00:00');
const plain = (v) => JSON.parse(JSON.stringify(v));

// A spreadsheet with the settings tabs and November 2026 as kept by hand.
function book() {
  const b = new Book();
  b.add('Personnes', [['Nom'], ['Foyer'], ['Alex'], ['Camille'], ['Sam']]);
  b.add('Catégories', [['Catégorie', 'Sous-catégorie', 'Emoji', 'Mots-clés'], ['Alimentation', 'Courses', '🛒', 'auchan'],
    ['Transport', 'Carburant', '🚗', ''], ['Transport', 'Péage & parking', '🚗', ''], ['Revenus', 'Salaires', '💶', '']]);
  b.add('Budgets', [['Catégorie', 'Sous-catégorie', 'Libellé', 'Montant mensuel', 'Depuis'],
    ['Alimentation', '', 'Alimentation', 300, '2026-11'], ['Transport', 'Carburant', 'Carburant', 100, '2026-11']]);
  b.add('Charges fixes', [['Nom', 'CB / Chèque', 'Montant', 'Jour', 'Catégorie', 'Sous-catégorie', 'Pour', 'Mois', 'Début', 'Fin'],
    ['Prélèvement de Echéance Prêt', '', 800, 5, 'Logement', 'Loyer / crédit', 'Foyer', '', '', ''],
    ['Virement employeur A', '', 2500, 28, 'Revenus', 'Salaires', 'Foyer', '', '', ''],
    ['Taxe foncière', '', 346, 25, 'Impôts & finances', 'Taxe foncière', 'Foyer', '9', '', '']]);
  const nov = b.add('Novembre 2026', [
    [null, null, null, null, 'Report', 1500], [], HEAD, [],
    [d('2026-11-02'), null, 'Remboursement mutuelle', 9, null, null, null, 'Santé', 'Remboursements', 'Foyer', 'a1'],
    [d('2026-11-05'), 'CB du 03/11', 'Auchan', null, 82.12, null, null, 'Alimentation', 'Courses', 'Foyer', 'a2'],
    [], [],
    [null, null, '**Prélèvement de DGFIP', null, '**346', null, null, 'Impôts & finances', 'Taxe foncière'],
    [null, '**CB', '**Alimentation', null, '**300', null, null, 'Alimentation'],
    [null, null, '**Virement employeur A', '**2500', null, null, null, 'Revenus', 'Salaires']
  ]);
  for (let r = 5; r <= 100; r++) nov.getRange(r, 6).setFormula(r === 5 ? '=F1+D5-E5' : `=F${r - 1}+D${r}-E${r}`);
  nov.cell(9, 5).v = 346; nov.cell(10, 5).v = 300; nov.cell(11, 4).v = 2500; // '**' values were strings
  return b;
}

// ---------------------------------------------------------------- Task 1: reading
{
  const b = book(), code = loadCode(b);
  assert.equal(code.tabYm('Décembre 2026'), '2026-12');
  assert.equal(code.tabYm('Feuille 41'), '');
  assert.equal(code.tabName('2027-01'), 'Janvier 2027');

  const m = code.readMonth(b.getSheetByName('Novembre 2026'));
  assert.equal(m.ym, '2026-11');
  assert.equal(m.opening, 1500);
  const real = m.rows.filter((r) => !r.forecast), fc = m.rows.filter((r) => r.forecast);
  assert.deepEqual(real.map((r) => [r.date, r.credit, r.debit, r.cat]), [['2026-11-02', 9, 0, 'Santé'], ['2026-11-05', 0, 82.12, 'Alimentation']]);
  assert.equal(fc.length, 3);
  assert.equal(fc.find((r) => r.label === 'Alimentation').envelope, true, 'bold line named like a Budgets label is an envelope');
  assert.equal(fc.find((r) => r.label === 'Prélèvement de DGFIP').envelope, false);
  assert.ok(fc.every((r) => r.id.startsWith('prev:') || r.id.startsWith('env:')), 'forecasts get an id');
  assert.equal(b.getSheetByName('Novembre 2026').value(10, 11), 'env:Alimentation|', 'the id is written to column K');
  assert.deepEqual(real[0].who, ['Foyer']);
}
{
  // A normal line typed under the bold ones is a real operation; a line with no label but an amount is kept.
  const b = book(), nov = b.getSheetByName('Novembre 2026');
  nov.getRange(12, 1, 1, 5).setValues([[d('2026-11-06'), '', '', '', 12]]);
  const m = loadCode(b).readMonth(nov);
  const typed = m.rows.find((r) => r.debit === 12);
  assert.equal(typed.forecast, false);
  assert.equal(typed.cat, 'Divers');
  assert.equal(typed.sub, 'À classer');
}
{
  const b = book(), data = loadCode(b).getData();
  assert.deepEqual(data.months.map((x) => x.ym), ['2026-11']);
  assert.equal(data.today, '2026-11-07');
  assert.deepEqual(data.budgets[1], { cat: 'Transport', sub: 'Carburant', label: 'Carburant', amount: 100, since: '2026-11', account: '' });
}

// ---------------------------------------------------------------- Task 2: writing
const end = (b, name) => { const sh = b.getSheetByName(name); return Math.round(sh.value(100, 6) * 100) / 100; };
const realLabels = (b, name) => loadCode(b).readMonth(b.getSheetByName(name)).rows.filter((r) => !r.forecast).map((r) => r.label);
{
  // A new expense goes after the last real row, above the bold ones, and the running balance stays right.
  const b = book(), code = loadCode(b), nov = b.getSheetByName('Novembre 2026');
  code.prepareMonth('2026-11'); // envelopes up to date first
  const before = end(b, 'Novembre 2026');
  const data = code.saveExpense({ date: '2026-11-06', amount: 12.5, cat: 'Loisirs', sub: 'Sport', label: 'Piscine', who: ['Foyer'] }); // no envelope here
  assert.ok(data.saved);
  assert.deepEqual(realLabels(b, 'Novembre 2026'), ['Remboursement mutuelle', 'Auchan', 'Piscine']);
  assert.equal(nov.value(7, 2), 'CB du 06/11');
  assert.equal(nov.peek(9, 3).bold, true, 'forecasts stay below, untouched');
  assert.equal(end(b, 'Novembre 2026'), Math.round((before - 12.5) * 100) / 100);
}
{
  // An earlier date is inserted among the real rows in date order.
  const b = book(), code = loadCode(b);
  code.saveExpense({ date: '2026-11-03', amount: 5, cat: 'Alimentation', sub: 'Courses', label: 'Pain', who: ['Foyer'] });
  assert.deepEqual(realLabels(b, 'Novembre 2026'), ['Remboursement mutuelle', 'Pain', 'Auchan']);
}
{
  // A refund is written as a credit; deleting gives the balance back.
  const b = book(), code = loadCode(b);
  code.prepareMonth('2026-11');
  const before = end(b, 'Novembre 2026');
  const id = code.saveExpense({ date: '2026-11-06', amount: -20, cat: 'Santé', sub: 'Remboursements', label: 'CPAM', who: ['Foyer'] }).saved;
  assert.equal(end(b, 'Novembre 2026'), Math.round((before + 20) * 100) / 100);
  code.deleteExpense(id);
  assert.equal(end(b, 'Novembre 2026'), before);
}
{
  // Editing the date into another month moves the row; the next month's report follows.
  const b = book(), code = loadCode(b);
  code.prepareMonth('2026-12');
  const id = code.saveExpense({ date: '2026-11-06', amount: 40, cat: 'Alimentation', sub: 'Courses', label: 'Lidl', who: ['Foyer'] }).saved;
  code.saveExpense({ id, date: '2026-12-02', amount: 40, cat: 'Alimentation', sub: 'Courses', label: 'Lidl', who: ['Foyer'] });
  assert.ok(!realLabels(b, 'Novembre 2026').includes('Lidl'));
  assert.ok(realLabels(b, 'Décembre 2026').includes('Lidl'));
  const dec = b.getSheetByName('Décembre 2026');
  assert.equal(dec.peek(1, 6).f, "='Novembre 2026'!F100");
  assert.equal(dec.value(1, 6), end(b, 'Novembre 2026'));
}
{
  // With 96 rows already used the new row lands on 101 and the report points at it.
  const b = book(), code = loadCode(b), nov = b.getSheetByName('Novembre 2026');
  code.prepareMonth('2026-12');
  for (let r = 12; r <= 100; r++) nov.getRange(r, 1, 1, 5).setValues([[d('2026-11-06'), '', 'x' + r, '', 1]]);
  code.saveExpense({ date: '2026-11-07', amount: 3, cat: 'Alimentation', sub: 'Courses', label: 'Dernier', who: ['Foyer'] });
  assert.ok(nov.peek(101, 6).f, 'formula extended to the new last row');
  assert.equal(b.getSheetByName('Décembre 2026').peek(1, 6).f, "='Novembre 2026'!F101");
}
{
  // "C'est passé" turns a forecast into a real operation with the amount and date given.
  const b = book(), code = loadCode(b);
  const tax = code.readMonth(b.getSheetByName('Novembre 2026')).rows.find((r) => r.label === 'Prélèvement de DGFIP');
  code.markPassed(tax.id, 349, '2026-11-06');
  const m = code.readMonth(b.getSheetByName('Novembre 2026'));
  const passed = m.rows.find((r) => r.label === 'Prélèvement de DGFIP');
  assert.equal(passed.forecast, false);
  assert.equal(passed.debit, 349);
  assert.equal(passed.date, '2026-11-06');
  assert.equal(passed.cat, 'Impôts & finances');
  assert.equal(m.rows.filter((r) => r.label === 'Prélèvement de DGFIP').length, 1);
}

// ---------------------------------------------------------------- Task 3: months and envelopes
const env = (b, name, key) => loadCode(b).readMonth(b.getSheetByName(name)).rows.find((r) => r.id === 'env:' + key);
{
  const b = book(), code = loadCode(b);
  code.prepareMonth('2026-12');
  const dec = b.getSheetByName('Décembre 2026');
  assert.equal(b.getSheets().indexOf(dec), b.getSheets().indexOf(b.getSheetByName('Novembre 2026')) + 1, 'placed after November');
  assert.equal(dec.peek(1, 6).f, "='Novembre 2026'!F100");
  const m = code.readMonth(dec);
  assert.ok(m.rows.every((r) => r.forecast), 'a new month holds forecasts only');
  assert.deepEqual(m.rows.map((r) => r.label), ['Prélèvement de Echéance Prêt', 'Virement employeur A', 'Alimentation', 'Carburant'],
    'active fixed charges (not the September tax), then envelopes');
  assert.equal(m.rows[1].credit, 2500, 'incomes are credits');
  assert.equal(m.rows[2].debit, 300);
  assert.equal(code.ensureMonth(b, '2026-07'), null, 'no tab created for a past month');
  assert.equal(b.getSheetByName('Juillet 2026'), null);
}
{
  const b = book(), code = loadCode(b);
  code.prepareMonth('2026-11');
  assert.equal(env(b, 'Novembre 2026', 'Alimentation|').debit, 217.88, '300 − Auchan 82,12');
  const id = code.saveExpense({ date: '2026-11-06', amount: 400, cat: 'Alimentation', sub: 'Courses', label: 'Gros plein', who: ['Foyer'] }).saved;
  assert.equal(env(b, 'Novembre 2026', 'Alimentation|').debit, 0, 'never below zero');
  code.deleteExpense(id);
  assert.equal(env(b, 'Novembre 2026', 'Alimentation|').debit, 217.88, 'comes back up');
}
{
  // A sub-category envelope is only lowered by its own sub-category.
  const b = book(), code = loadCode(b);
  code.prepareMonth('2026-12');
  code.saveExpense({ date: '2026-12-03', amount: 30, cat: 'Transport', sub: 'Péage & parking', label: 'Péage', who: ['Foyer'] });
  assert.equal(env(b, 'Décembre 2026', 'Transport|Carburant').debit, 100);
  code.saveExpense({ date: '2026-12-03', amount: 30, cat: 'Transport', sub: 'Carburant', label: 'Esso', who: ['Foyer'] });
  assert.equal(env(b, 'Décembre 2026', 'Transport|Carburant').debit, 70);
}
{
  // Opening the app on a month without a tab creates it and brings envelopes up to date.
  const b = book(), data = loadCode(b, '2026-12-01').getData();
  assert.deepEqual(data.months.map((m) => m.ym), ['2026-11', '2026-12']);
}

// ---------------------------------------------------------------- final review fixes
{
  // C1: an envelope line un-bolded by hand is a real operation, and its amount stays put from one open to the next.
  const b = book(), code = loadCode(b), nov = b.getSheetByName('Novembre 2026');
  code.getData();
  nov.getRange(10, 1, 1, 11).setFontWeight('normal');
  const first = code.getData(true), second = code.getData(true);
  const line = (d) => d.months[0].rows.find((r) => r.id === 'env:Alimentation|');
  assert.equal(line(first).envelope, false);
  assert.equal(line(first).forecast, false);
  assert.equal(line(second).debit, line(first).debit, 'not rewritten on every open');
}
{
  // I1: editing a cheque keeps its "CB / Chèque" cell.
  const b = book(), code = loadCode(b), nov = b.getSheetByName('Novembre 2026');
  nov.getRange(6, 2).setValue('Chèque n° 0603045');
  code.saveExpense({ id: 'a2', date: '2026-11-05', amount: 82.12, cat: 'Santé', sub: 'Médecin', label: 'Auchan', who: ['Foyer'] });
  assert.equal(nov.value(6, 2), 'Chèque n° 0603045');
}
{
  // The payment mention chosen in the app wins, at creation and when editing.
  const b = book(), code = loadCode(b), nov = b.getSheetByName('Novembre 2026');
  const id = code.saveExpense({ date: '2026-11-06', amount: 30, cat: 'Loisirs', sub: 'Sport', label: 'Club', who: ['Foyer'], means: 'Chèque n° 1234' }).saved;
  const row = () => code.readMonth(nov).rows.find((r) => r.id === id);
  assert.equal(row().means, 'Chèque n° 1234');
  code.saveExpense({ id, date: '2026-11-06', amount: 30, cat: 'Loisirs', sub: 'Sport', label: 'Club', who: ['Foyer'], means: 'CB du 06/11' });
  assert.equal(row().means, 'CB du 06/11');
  code.saveExpense({ id, date: '2026-11-06', amount: 30, cat: 'Loisirs', sub: 'Sport', label: 'Club', who: ['Foyer'], means: '' });
  assert.equal(row().means, '');
}
{
  // I2: rows typed by hand past row 100, or inserted mid-tab, are in the balance and the next report after an open.
  const b = book(), code = loadCode(b), nov = b.getSheetByName('Novembre 2026');
  code.prepareMonth('2026-12');
  nov.getRange(101, 1, 1, 5).setValues([[d('2026-11-06'), '', 'Tapé à la main', '', 500]]);
  nov.insertRowAfter(5);
  nov.getRange(6, 1, 1, 5).setValues([[d('2026-11-03'), '', 'Inséré à la main', '', 10]]);
  const data = code.getData(true);
  const dec = b.getSheetByName('Décembre 2026'), nm = data.months.find((m) => m.ym === '2026-11');
  const expected = Math.round((nm.opening + nm.rows.reduce((s, r) => s + r.credit - r.debit, 0)) * 100) / 100;
  assert.equal(dec.peek(1, 6).f, "='Novembre 2026'!F102");
  assert.equal(Math.round(dec.value(1, 6) * 100) / 100, expected);
}
{
  // I3: months can be prepared up to a year ahead (with the months between); further is refused.
  const b = book(), code = loadCode(b), tabs = b.getSheets().length;
  assert.throws(() => code.saveExpense({ date: '2027-12-02', amount: 5, cat: 'Loisirs', sub: 'Sport', label: 'x', who: ['Foyer'] }), /trop loin/);
  assert.equal(b.getSheets().length, tabs);
  const data = code.prepareMonth('2027-02');
  assert.deepEqual(['Décembre 2026', 'Janvier 2027', 'Février 2027'].map((n) => !!b.getSheetByName(n)), [true, true, true]);
  assert.ok(data.months.some((m) => m.ym === '2027-02'));
}
{
  // Forecasts ("À venir") are added, edited and deleted from the app: bold lines without a date at the bottom of their month.
  const b = book(), code = loadCode(b), nov = b.getSheetByName('Novembre 2026');
  const fc = (id) => code.readMonth(nov).rows.find((r) => r.id === id);
  const data = code.saveForecast({ id: 'prev:new1', ym: '2026-11', amount: 40, label: 'Vétérinaire', cat: 'Loisirs', sub: 'Sport', who: ['Foyer'] });
  assert.ok(data.months.some((m) => m.rows.some((r) => r.id === 'prev:new1')), 'fresh data comes back');
  assert.deepEqual([fc('prev:new1').forecast, fc('prev:new1').debit, fc('prev:new1').date], [true, 40, '']);
  const rows = code.readMonth(nov).rows;
  assert.equal(rows[rows.length - 1].id, 'prev:new1', 'at the bottom of the month');
  code.saveForecast({ id: 'prev:new1', ym: '2026-11', amount: -55, label: 'Mutuelle', cat: 'Loisirs', sub: 'Sport', who: ['Foyer'] });
  assert.deepEqual([fc('prev:new1').forecast, fc('prev:new1').credit, fc('prev:new1').debit, fc('prev:new1').label], [true, 55, 0, 'Mutuelle']);
  assert.equal(code.readMonth(nov).rows.length, rows.length, 'edited in place');
  code.deleteExpense('prev:new1', false);
  assert.equal(fc('prev:new1'), undefined);
  assert.throws(() => code.saveForecast({ id: 'a2', ym: '2026-11', amount: 5, label: 'x', cat: 'Loisirs', sub: 'Sport', who: ['Foyer'] }), /déjà passée/);
}
{
  // The bank's date rules: a line typed at the end of a month and booked the month after moves to that month's tab,
  // keeps its id and its "CB du" mention, and both months' balances follow.
  const b = book(), code = loadCode(b), nov = b.getSheetByName('Novembre 2026');
  code.prepareMonth('2026-12');
  const id = code.saveExpense({ date: '2026-11-30', amount: 27.36, cat: 'Santé', sub: 'Pharmacie', label: 'Pharmacie', who: ['Foyer'], means: 'CB du 30/11' }).saved;
  const novEnd = end(b, 'Novembre 2026');
  const data = code.importBank([{ type: 'fix', expense: { id, date: '2026-12-02', amount: 27.36, cat: 'Santé', sub: 'Pharmacie', label: 'Pharmacie', who: ['Foyer'], means: 'CB du 30/11' } }]);
  const find = (ym) => data.months.find((m) => m.ym === ym).rows.find((r) => r.id === id);
  assert.equal(find('2026-11'), undefined, 'gone from November');
  assert.deepEqual([find('2026-12').date, find('2026-12').means, find('2026-12').debit, find('2026-12').forecast], ['2026-12-02', 'CB du 30/11', 27.36, false]);
  assert.equal(end(b, 'Novembre 2026'), Math.round((novEnd + 27.36) * 100) / 100, 'November no longer counts it');
}
{
  // The budget plan is read from its own tab: spending lines with the categories that feed them, and transfers.
  const b = book();
  assert.deepEqual(plain(loadCode(b).getData(true).plan), [], 'no tab: no plan');
  b.add('Plan', [['Type', 'Poste', 'Ligne', 'Montant', 'Catégories'],
    ['Dépense', 'Courses', 'Supermarché', 500, 'Alimentation > Courses'], ['', 'Le reste', 'Sorties', 40, 'Loisirs > Sorties & culture, Loisirs > Livres & jeux'],
    ['Virement', 'Épargne', 'Livret', 100, ''], ['', '', '', '', '']]);
  assert.deepEqual(plain(loadCode(b).getData(true).plan), [
    { type: 'Dépense', poste: 'Courses', line: 'Supermarché', amount: 500, cats: ['Alimentation > Courses'] },
    { type: 'Dépense', poste: 'Le reste', line: 'Sorties', amount: 40, cats: ['Loisirs > Sorties & culture', 'Loisirs > Livres & jeux'] },
    { type: 'Virement', poste: 'Épargne', line: 'Livret', amount: 100, cats: [] }]);
}
{
  // getData is served from the cache until a write, an edit by hand (onEdit) or a pull to refresh (fresh).
  const b = book(), code = loadCode(b), nov = b.getSheetByName('Novembre 2026');
  const label = (data) => data.months.find((m) => m.ym === '2026-11').rows.find((r) => r.row === 6).label;
  code.getData();
  nov.getRange(6, 3).setValue('Changé à la main');
  assert.notEqual(label(code.getData()), 'Changé à la main', 'served from the cache');
  assert.equal(label(code.getData(true)), 'Changé à la main', 'a pull reads the Sheets');
  nov.getRange(6, 3).setValue('Encore');
  code.onEdit({ range: nov.getRange(6, 3) });
  assert.equal(label(code.getData()), 'Encore', 'an edit by hand clears the cache');
  const id = code.saveExpense({ date: '2026-11-06', amount: 3, cat: 'Loisirs', sub: 'Sport', label: 'Écrit', who: ['Foyer'] }).saved;
  assert.ok(code.getData().months.some((m) => m.rows.some((r) => r.id === id)), 'a write clears the cache');
}
{
  // M5: "C'est passé" with a date in a past month without a tab is refused.
  const b = book(), code = loadCode(b);
  const tax = code.readMonth(b.getSheetByName('Novembre 2026')).rows.find((r) => r.label === 'Prélèvement de DGFIP');
  assert.throws(() => code.markPassed(tax.id, 346, '2026-07-10'), /Pas d'onglet/);
}

// ---------------------------------------------------------------- dropdowns typed by hand
{
  // Picking a category by hand narrows the sub-category dropdown to that category and clears a sub that no longer fits.
  const b = book(), code = loadCode(b), nov = b.getSheetByName('Novembre 2026');
  nov.getRange(5, 8).setValue('Transport');
  code.onEdit({ range: nov.getRange(5, 8) });
  assert.deepEqual(nov.getRange(5, 9).getDataValidation().list, ['Carburant', 'Péage & parking']);
  assert.equal(nov.getRange(5, 9).getDataValidation().allowInvalid, false);
  assert.equal(nov.value(5, 9), '', 'Remboursements is not a Transport sub-category');
  // A sub-category that fits is kept; an edit elsewhere does nothing.
  nov.getRange(6, 9).setValue('Courses');
  code.onEdit({ range: nov.getRange(6, 8) });
  assert.equal(nov.value(6, 9), 'Courses');
  code.onEdit({ range: nov.getRange(6, 3) });
  // Charges fixes: category in E, sub-category in F.
  const fx = b.getSheetByName('Charges fixes');
  fx.getRange(2, 5).setValue('Alimentation');
  code.onEdit({ range: fx.getRange(2, 5) });
  assert.deepEqual(fx.getRange(2, 6).getDataValidation().list, ['Courses']);
}

// ---------------------------------------------------------------- trash
{
  // A deleted line goes to a "Corbeille" tab and can be put back where it was.
  const b = book(), code = loadCode(b);
  code.prepareMonth('2026-11');
  const before = end(b, 'Novembre 2026');
  code.deleteExpense('a2');
  const trash = b.getSheetByName('Corbeille');
  assert.ok(trash, 'trash tab created');
  assert.equal(trash.value(1, 1), 'Supprimée le');
  assert.equal(trash.value(2, 2), 'Novembre 2026');
  assert.equal(trash.value(2, 5), 'Auchan');
  assert.ok(!realLabels(b, 'Novembre 2026').includes('Auchan'));
  const data = code.restoreExpense('a2');
  assert.ok(realLabels(b, 'Novembre 2026').includes('Auchan'));
  assert.equal(end(b, 'Novembre 2026'), before);
  assert.equal(trash.getLastRow(), 1, 'taken out of the trash');
  assert.equal(data.trash.length, 0);
}
{
  // Undoing an expense just added does not fill the trash; getData lists what is in it.
  const b = book(), code = loadCode(b);
  const id = code.saveExpense({ date: '2026-11-06', amount: 4, cat: 'Loisirs', sub: 'Sport', label: 'Piscine', who: ['Foyer'] }).saved;
  code.deleteExpense(id, false);
  assert.equal(b.getSheetByName('Corbeille'), null);
  code.deleteExpense('a1');
  const t = code.getData().trash;
  assert.deepEqual(t.map((x) => [x.id, x.label, x.tab]), [['a1', 'Remboursement mutuelle', 'Novembre 2026']]);
}

// ---------------------------------------------------------------- savings tabs
{
  const b = book();
  b.add('Epargne Alex', [['LA', 1200, 'Appart : 300 €'], ['LDDS', 10, 'Vacances : 0€'], [], ['Total ', 1210], [], [], ['Placement mensuel'], [],
    ['LA', 250], ['LDDS', 500], [], ['Total ', 750]]);
  b.add('Epargne Camille', [['LA', 0.73], [], ['Total', 0.73], [], [], ['Placement mensuel'], [], ['LA', 0], [], ['Total', 0]]);
  const s = loadCode(b).getData().savings;
  assert.deepEqual(s.map((x) => x.who), ['Alex', 'Camille']);
  assert.deepEqual(s[0].accounts, [{ name: 'LA', amount: 1200 }, { name: 'LDDS', amount: 10 }]);
  assert.equal(s[0].total, 1210);
  assert.deepEqual(s[0].monthly, [{ name: 'LA', amount: 250 }, { name: 'LDDS', amount: 500 }]);
  assert.equal(s[0].monthlyTotal, 750);
  assert.deepEqual(s[0].goals, [{ label: 'Appart', amount: 300 }, { label: 'Vacances', amount: 0 }]);
  assert.equal(s[1].total, 0.73);
}

// ---------------------------------------------------------------- bank import, in one go
{
  const b = book(), code = loadCode(b), nov = b.getSheetByName('Novembre 2026');
  const tax = code.readMonth(nov).rows.find((r) => r.label === 'Prélèvement de DGFIP');
  const data = code.importBank([
    { type: 'pass', id: tax.id, amount: 349, date: '2026-11-06' },
    { type: 'add', expense: { date: '2026-11-03', amount: 10.7, cat: 'Alimentation', sub: 'Restaurants', label: 'Papa Fries', who: ['Foyer'], means: 'CB du 03/11' } },
    { type: 'add', expense: { date: '2026-11-04', amount: -9, cat: 'Santé', sub: 'Remboursements', label: 'Virement de CPAM', who: ['Foyer'], means: '' } },
  ]);
  const m = data.months.find((x) => x.ym === '2026-11');
  assert.equal(m.rows.find((r) => r.label === 'Prélèvement de DGFIP').forecast, false);
  const fries = m.rows.find((r) => r.label === 'Papa Fries');
  assert.equal(fries.debit, 10.7);
  assert.equal(fries.means, 'CB du 03/11');
  assert.equal(m.rows.find((r) => r.label === 'Virement de CPAM').means, '', 'a transfer keeps an empty CB / Chèque cell');
  assert.deepEqual(realLabels(b, 'Novembre 2026'), ['Remboursement mutuelle', 'Papa Fries', 'Virement de CPAM', 'Auchan', 'Prélèvement de DGFIP']);
}
{
  // The app shows an import at once with ids of its own: the Sheets keeps them, so a line edited before the import ends is not doubled.
  const b = book(), code = loadCode(b), nov = b.getSheetByName('Novembre 2026');
  const tax = code.readMonth(nov).rows.find((r) => r.label === 'Prélèvement de DGFIP');
  const data = code.importBank([
    { type: 'pass', id: tax.id, amount: 349, date: '2026-11-06', newId: 'app-pass' },
    { type: 'add', expense: { id: 'app-add', date: '2026-11-03', amount: 10.7, cat: 'Alimentation', sub: 'Restaurants', label: 'Papa Fries', who: ['Foyer'], means: '' } },
  ]);
  const m = data.months.find((x) => x.ym === '2026-11');
  assert.equal(m.rows.find((r) => r.label === 'Prélèvement de DGFIP').id, 'app-pass');
  assert.equal(m.rows.find((r) => r.label === 'Papa Fries').id, 'app-add');
  const other = code.readMonth(nov).rows.find((r) => r.forecast && !r.envelope);
  code.markPassed(other.id, 5, '2026-11-07', 'app-mark');
  assert.equal(code.readMonth(nov).rows.find((r) => r.label === other.label && !r.forecast).id, 'app-mark');
}

// ---------------------------------------------------------------- access: Google sign-in, for the people the Sheets is shared with
{
  const b = book(), code = loadCode(b);
  b.owner = 'owner@gmail.com'; b.editors = ['owner@gmail.com', 'alex@gmail.com'];
  const exp = String(Math.floor(Date.now() / 1000) + 3600), aud = code.GOOGLE_CLIENT_ID;
  const idt = (email, extra = {}) => ({ aud, iss: 'https://accounts.google.com', email, email_verified: 'true', exp, ...extra });
  b.idTokens = { good: idt('alex@gmail.com'), stranger: idt('bot@gmail.com'), otherApp: idt('alex@gmail.com', { aud: 'someone-else' }),
    unverified: idt('alex@gmail.com', { email_verified: 'false' }), old: idt('alex@gmail.com', { exp: '1000' }) };
  const post = (body) => JSON.parse(code.doPost({ postData: { contents: JSON.stringify(body) } }).text);
  assert.deepEqual(post({ fn: 'getData', args: [] }), { error: 'auth' }, 'nothing without a key');
  assert.deepEqual(post({ fn: 'login', pw: 'anything' }), { error: 'auth' }, 'no password login any more');
  for (const t of ['stranger', 'otherApp', 'unverified', 'old', 'forged']) {
    assert.equal(post({ fn: 'googleLogin', credential: t }).error, t === 'stranger' ? 'denied' : 'auth', t);
  }
  const token = post({ fn: 'googleLogin', credential: 'good' }).data.token;
  assert.ok(token.length >= 32);
  assert.ok(post({ token, fn: 'getData', args: [] }).data.months, 'the key opens the data');
  assert.deepEqual(post({ token: token + 'x', fn: 'getData', args: [] }), { error: 'auth' });
  b.editors = ['owner@gmail.com'];
  code.forgetAccessCache();
  assert.deepEqual(post({ token, fn: 'getData', args: [] }), { error: 'auth' }, 'un-sharing the Sheets closes the app too');
  b.editors = ['owner@gmail.com', 'alex@gmail.com']; code.forgetAccessCache();
  const again = post({ fn: 'googleLogin', credential: 'good' }).data.token;
  code.logoutAll();
  assert.deepEqual(post({ token: again, fn: 'getData', args: [] }), { error: 'auth' }, 'revoked from the Sheets menu');
}

// ---------------------------------------------------------------- several accounts, Task 1: banks at Enable Banking
{
  const b = book(), code = loadCode(b);
  b.eb = (method, path) => (path.startsWith('/aspsps') ? { code: 200, body: { aspsps: [{ name: 'La Banque Postale' }, { name: 'BoursoBank' }] } } : { code: 404, body: {} });
  assert.equal(code.aspspFor('bourso').name, 'BoursoBank');
  assert.equal(code.aspspFor('poste').name, 'La Banque Postale');
  b.eb = () => ({ code: 200, body: { aspsps: [] } });
  assert.throws(() => code.aspspFor('bourso'), /BoursoBank n'est pas dans la liste d'Enable Banking/);
}

// ---------------------------------------------------------------- several accounts, Task 2: reading accounts
const withAccounts = (b) => { b.add('Comptes', [['Nom', 'Type', 'Personne', 'Banque', 'IBAN'], ['Main', 'Foyer', '', 'Bank A', 1234],
  ['Joint', 'Foyer', '', 'Bank B', '0042'], ['Own A', 'Perso', 'Alex', 'Bank B', '9876']]); return b; };
{
  // accounts read from Comptes
  const b = withAccounts(book()), data = loadCode(b).getData(true);
  assert.deepEqual(plain(data.accounts), [{ name: 'Main', type: 'Foyer', person: '', bank: 'Bank A', iban: '1234' },
    { name: 'Joint', type: 'Foyer', person: '', bank: 'Bank B', iban: '0042' }, { name: 'Own A', type: 'Perso', person: 'Alex', bank: 'Bank B', iban: '9876' }]);
}
{
  // row account defaults: empty L = first account, M = bank reference (read on tabs with several accounts only)
  const b = withAccounts(book()), nov = b.getSheetByName('Novembre 2026'), code = loadCode(b);
  nov.getRange(6, 12, 1, 2).setValues([['Joint', 'eb-1']]);
  assert.deepEqual(code.readMonth(nov).rows.slice(0, 2).map((r) => [r.account, r.ref]), [['Main', ''], ['Main', '']], 'single-account tab');
  code.convertToAccounts();
  assert.deepEqual(code.readMonth(nov).rows.slice(0, 2).map((r) => [r.account, r.ref]), [['Main', ''], ['Joint', 'eb-1']]);
  const plainRows = loadCode(book()).readMonth(book().getSheetByName('Novembre 2026')).rows;
  assert.equal(plainRows[0].account, '', 'without a Comptes tab, no account');
  assert.deepEqual(plain(loadCode(book()).getData(true).accounts), []);
}

// ---------------------------------------------------------------- several accounts, Task 3: per-account balances
// October kept as a single account; November has a Joint row; Comptes lists Main (default), Joint, Own A.
function multiBook() {
  const b = withAccounts(book());
  const oct = b.add('Octobre 2026', [[null, null, null, null, 'Report', 1000], [], HEAD, [], [d('2026-10-10'), null, 'Oct', null, 100, null, null, 'Divers', 'Imprévus', 'Foyer', 'o1']]);
  for (let r = 5; r <= 100; r++) oct.getRange(r, 6).setFormula(r === 5 ? '=F1+D5-E5' : `=F${r - 1}+D${r}-E${r}`);
  b.sheets.splice(b.sheets.indexOf(oct), 1); b.sheets.splice(b.sheets.indexOf(b.getSheetByName('Novembre 2026')), 0, oct);
  b.getSheetByName('Novembre 2026').getRange(6, 12).setValue('Joint');
  return b;
}
const at = (sh, r, c) => Math.round(sh.value(r, c) * 100) / 100;
const snapshot = (sh) => JSON.stringify(sh.rows.map((row) => row.map((x) => [x.v instanceof Date ? +x.v : x.v, x.f])));
{
  // A Sheets that reads formulas with ';' (French locale): balances and reports still compute, and a table broken by
  // formulas written with ',' (#ERROR!) is repaired by converting again.
  const b = multiBook(), nov = b.getSheetByName('Novembre 2026');
  b.semicolons = true;
  let code = loadCode(b);
  code.ensureMonth(b, '2026-12');
  code.convertToAccounts();
  const dec = b.getSheetByName('Décembre 2026');
  assert.equal(typeof dec.value(2, 15), 'number', 'December report computed');
  assert.equal(at(nov, 5, 6), 909, 'balance column computed');
  assert.equal(code.balanceOk(b, nov), true, 'a ;-formula counts as up to date');
  [2, 3, 4].forEach((r) => [15, 16].forEach((c) => dec.getRange(r, c).setFormula(dec.peek(r, c).f.replace(/;/g, ','))));
  assert.equal(dec.value(2, 15), '#ERROR!');
  code = loadCode(b);
  code.convertToAccounts();
  assert.equal(at(dec, 2, 15), at(nov, 4, 15), 'December starts where November ends');
  assert.equal(typeof dec.value(4, 16), 'number');
  // Sheets may keep only the error text, without the formula: it is not a report typed by hand.
  [15, 16].forEach((c) => dec.getRange(2, c).setValue('#ERROR!'));
  code.convertToAccounts();
  assert.equal(at(dec, 2, 15), at(nov, 4, 15), 'an error left in the report is replaced by the link to November');
}
{
  // convert writes per-account balances
  const b = multiBook(), code = loadCode(b), nov = b.getSheetByName('Novembre 2026'), oct = b.getSheetByName('Octobre 2026');
  const octBefore = snapshot(oct);
  code.convertToAccounts();
  assert.equal(code.isMulti(nov), true);
  assert.deepEqual([1, 2, 3, 4].map((r) => nov.value(r, 14)), ['Compte', 'Report', "Aujourd'hui", 'Fin de mois']);
  assert.deepEqual([15, 16, 17].map((c) => nov.value(1, c)), ['Main', 'Joint', 'Own A']);
  assert.equal(nov.peek(2, 15).f, "='Octobre 2026'!F100");
  assert.equal(at(nov, 2, 15), 900);
  assert.deepEqual([at(nov, 2, 16), at(nov, 2, 17)], [0, 0], 'a new account starts at 0');
  assert.equal(at(nov, 5, 6), 909, 'Main: report + 9');
  assert.equal(at(nov, 6, 6), -82.12, 'Joint: its own rows only');
  assert.equal(nov.value(6, 12), 'Joint');
  assert.equal(nov.value(5, 12), 'Main', 'rows without account get the default one');
  assert.deepEqual([at(nov, 3, 15), at(nov, 3, 16)], [909, -82.12], 'today: dated rows');
  assert.equal(at(nov, 4, 15), 909 - 346 - 300 + 2500, 'end of month: forecasts included');
  assert.equal(nov.value(1, 6), '', 'E1/F1 no longer used');
  assert.deepEqual([nov.value(3, 12), nov.value(3, 13)], ['Compte', 'Réf. banque']);
  assert.equal(nov.getRange(50, 12).getDataValidation().range.getSheet().getName(), 'Comptes', 'account dropdown');
  assert.ok(loadCode(b).getData(true).categories.some((c) => c.cat === 'Argent de poche' && c.sub === 'Argent de poche'));
  assert.equal(snapshot(oct), octBefore, 'older tabs untouched');
  const m = code.readMonth(nov);
  assert.deepEqual(plain(m.openings), { Main: 900, Joint: 0, 'Own A': 0 });
  assert.equal(m.opening, 900, 'household opening = Foyer accounts');
  // convert twice changes nothing
  const once = snapshot(nov);
  code.convertToAccounts();
  assert.equal(snapshot(nov), once);
}
{
  // blank account shows no balance; onEdit fills default account
  const b = multiBook(), code = loadCode(b), nov = b.getSheetByName('Novembre 2026');
  code.convertToAccounts();
  nov.getRange(7, 1, 1, 5).setValues([[d('2026-11-06'), '', 'À la main', '', 5]]);
  assert.equal(nov.value(7, 6), '');
  code.onEdit({ range: nov.getRange(7, 3) });
  assert.equal(nov.value(7, 12), 'Main');
  assert.equal(at(nov, 7, 6), 904);
}
{
  // insert at top keeps balance
  const b = multiBook(), code = loadCode(b), nov = b.getSheetByName('Novembre 2026');
  code.convertToAccounts();
  code.prepareMonth('2026-11'); // envelopes up to date first
  const before = [15, 16, 17].map((c) => at(nov, 4, c));
  code.saveExpense({ date: '2026-11-01', amount: 10, cat: 'Loisirs', sub: 'Sport', label: 'Premier', who: ['Foyer'] });
  assert.equal(nov.value(5, 3), 'Premier', 'inserted at row 5');
  assert.deepEqual([15, 16, 17].map((c) => at(nov, 4, c)), [before[0] - 10, before[1], before[2]]);
  assert.equal(at(nov, 5, 6), 890);
  assert.equal(at(nov, 6, 6), 899, 'the old first row still counts the new one above it');
}
{
  // next month reports per account; a new account absent from November starts at 0
  const b = multiBook(), code = loadCode(b), nov = b.getSheetByName('Novembre 2026');
  code.convertToAccounts();
  b.getSheetByName('Comptes').getRange(5, 1, 1, 2).setValues([['Own B', 'Perso']]);
  code.prepareMonth('2026-12');
  const dec = b.getSheetByName('Décembre 2026');
  assert.equal(code.isMulti(dec), true);
  assert.equal(dec.peek(2, 15).f, "=SUMIF('Novembre 2026'!$O$1:$Z$1,O$1,'Novembre 2026'!$O$4:$Z$4)");
  assert.deepEqual([15, 16, 17].map((c) => at(dec, 2, c)), [15, 16, 17].map((c) => at(nov, 4, c)));
  assert.equal(dec.value(1, 18), 'Own B');
  assert.equal(at(dec, 2, 18), 0);
  assert.equal(dec.value(1, 6), '');
}

// ---------------------------------------------------------------- several accounts, Task 4: writes follow the account
{
  // expense on joint; unknown account refused
  const b = multiBook(), code = loadCode(b), nov = b.getSheetByName('Novembre 2026');
  code.convertToAccounts();
  const id = code.saveExpense({ date: '2026-11-06', amount: 20, cat: 'Loisirs', sub: 'Sport', label: 'Club', who: ['Foyer'], account: 'Joint', ref: 'eb-9' }).saved;
  const row = code.readMonth(nov).rows.find((r) => r.id === id);
  assert.deepEqual([row.account, row.ref], ['Joint', 'eb-9']);
  assert.equal(at(nov, row.row, 6), -102.12, 'Joint balance');
  code.saveExpense({ id, date: '2026-11-06', amount: 25, cat: 'Loisirs', sub: 'Sport', label: 'Club', who: ['Foyer'] });
  assert.deepEqual([code.readMonth(nov).rows.find((r) => r.id === id).account, code.readMonth(nov).rows.find((r) => r.id === id).ref], ['Joint', 'eb-9'], 'an edit keeps account and reference');
  assert.throws(() => code.saveExpense({ date: '2026-11-06', amount: 20, cat: 'Loisirs', sub: 'Sport', label: 'x', who: ['Foyer'], account: 'Nope' }), /Compte inconnu/);
  const imported = code.importBank([{ type: 'add', expense: { date: '2026-11-06', amount: 7, cat: 'Loisirs', sub: 'Sport', label: 'Imp', who: ['Foyer'], means: '', account: 'Own A', ref: 'eb-10' } }]);
  const imp = imported.months.find((m) => m.ym === '2026-11').rows.find((r) => r.label === 'Imp');
  assert.deepEqual([imp.account, imp.ref], ['Own A', 'eb-10']);
}
{
  // a single-account tab refuses another account
  const b = withAccounts(book()), code = loadCode(b);
  assert.throws(() => code.saveExpense({ date: '2026-11-06', amount: 20, cat: 'Loisirs', sub: 'Sport', label: 'x', who: ['Foyer'], account: 'Joint' }), /plusieurs comptes/);
}
{
  // fixed transfer writes two forecasts; envelope on its account
  const b = multiBook(), code = loadCode(b);
  const fx = b.getSheetByName('Charges fixes');
  fx.getRange(1, 11, 1, 2).setValues([['Compte', 'Vers']]);
  fx.getRange(5, 1, 1, 12).setValues([['Virement joint', '', 500, 1, 'Divers', 'Virements internes', 'Foyer', '', '', '', 'Main', 'Joint']]);
  const bud = b.getSheetByName('Budgets');
  bud.getRange(1, 6).setValue('Compte'); bud.getRange(2, 6).setValue('Joint');
  code.convertToAccounts();
  code.prepareMonth('2026-12');
  const rows = code.readMonth(b.getSheetByName('Décembre 2026')).rows;
  const tr = rows.filter((r) => r.label === 'Virement joint');
  assert.deepEqual(tr.map((r) => [r.account, r.debit, r.credit, r.forecast]), [['Main', 500, 0, true], ['Joint', 0, 500, true]]);
  assert.equal(rows.find((r) => r.id === 'env:Alimentation|').account, 'Joint');
  assert.equal(rows.find((r) => r.id === 'env:Transport|Carburant').account, 'Main');
}
{
  // envelope ignores personal spending
  const b = multiBook(), code = loadCode(b);
  code.convertToAccounts();
  code.prepareMonth('2026-11');
  const before = env(b, 'Novembre 2026', 'Alimentation|').debit;
  code.saveExpense({ date: '2026-11-06', amount: 30, cat: 'Alimentation', sub: 'Courses', label: 'Perso', who: ['Alex'], account: 'Own A' });
  assert.equal(env(b, 'Novembre 2026', 'Alimentation|').debit, before);
  code.saveExpense({ date: '2026-11-06', amount: 30, cat: 'Alimentation', sub: 'Courses', label: 'Joint', who: ['Foyer'], account: 'Joint' });
  assert.equal(env(b, 'Novembre 2026', 'Alimentation|').debit, Math.round((before - 30) * 100) / 100);
}

// ---------------------------------------------------------------- several accounts, Task 7: several bank sessions
// A fake Enable Banking: sessions handed out in order at sign-in, accounts by uid, transactions by uid (a number = HTTP error).
function bankBook(withComptes = true) {
  const b = withComptes ? withAccounts(book()) : book(), code = loadCode(b);
  code.props().setProperty('EB_APP', 'app'); code.props().setProperty('EB_KEY', 'key');
  const srv = { next: [], live: {}, iban: {}, tx: {}, calls: [] };
  const ok = (body) => ({ code: 200, body });
  b.eb = (method, path, payload) => {
    srv.calls.push(method + ' ' + path);
    let m;
    if (path.startsWith('/aspsps')) return ok({ aspsps: [{ name: 'La Banque Postale' }, { name: 'BoursoBank' }] });
    if (path === '/auth') { srv.state = payload.state; srv.aspsp = payload.aspsp.name; return ok({ url: 'https://bank.example/' }); }
    if (path === '/sessions') {
      const s = srv.next.shift();
      srv.live[s.id] = s.later || s.accounts;
      return ok({ session_id: s.id, access: { valid_until: '2027-02-01T00:00:00.000Z' },
        accounts: s.accounts.map((uid) => ({ uid, account_id: { iban: srv.iban[uid] }, cash_account_type: 'CACC' })) });
    }
    if ((m = path.match(/^\/sessions\/(.+)$/))) return ok({ accounts: srv.live[m[1]] });
    if ((m = path.match(/^\/accounts\/([^/]+)\/details$/))) return ok({ account_id: { iban: srv.iban[m[1]] }, cash_account_type: 'CACC' });
    if ((m = path.match(/^\/accounts\/([^/]+)\/transactions/))) {
      const t = srv.tx[m[1]];
      if (t === undefined) return { code: 404, body: { message: 'Account not found' } };
      return typeof t === 'number' ? { code: t, body: { message: 'Bank down' } } : ok({ transactions: t });
    }
    return { code: 404, body: {} };
  };
  const connect = (bank, session) => { srv.next.push(session); code.bankConnect(bank); return code.doGet({ parameter: { code: 'c', state: srv.state } }).html; };
  const tx = (ref, amount) => ({ entry_reference: ref, status: 'BOOK', credit_debit_indicator: 'DBIT', transaction_amount: { amount: String(amount), currency: 'EUR' },
    booking_date: '2026-11-03', remittance_information: ['CB SHOP ' + ref] });
  return { b, code, srv, connect, tx };
}
const fetchNov = (code) => code.bankTransactions('2026-11-01', '2026-11-07');
{
  // two sessions merge; joint once; unknown account appended as À régler
  const { b, code, srv, connect, tx } = bankBook();
  Object.assign(srv.iban, { m1: 'FR7600000000000000000001234', j1: 'FR760000000000000000000042', a1: 'FR760000000000000000009876', j2: 'FR760000000000000000000042', x2: 'FR760000000000000000005555' });
  Object.assign(srv.tx, { m1: [tx('p-1', 10)], j1: [tx('j-1', 20)], a1: [tx('a-1', 30)], j2: [tx('j-1', 20)], x2: [tx('x-1', 40)] });
  assert.match(connect('poste', { id: 's1', accounts: ['m1'] }), /banque connectée/i);
  assert.equal(srv.aspsp, 'La Banque Postale');
  connect('bourso', { id: 's2', accounts: ['j1', 'a1'] });
  assert.equal(srv.aspsp, 'BoursoBank');
  connect('bourso', { id: 's3', accounts: ['j2', 'x2'] });
  const comptes = code.getData(true).accounts;
  assert.deepEqual(plain(comptes[3]), { name: 'BoursoBank ••5555', type: 'À régler', person: '', bank: 'BoursoBank', iban: '5555' });
  const r = fetchNov(code);
  assert.deepEqual(r.transactions.map((t) => [t.account, t.ref]), [['Main', 'p-1'], ['Joint', 'j-1'], ['Own A', 'a-1']]);
  assert.ok(!srv.calls.some((c) => c.includes('/accounts/j2/transactions')), 'joint fetched once');
  assert.ok(!srv.calls.some((c) => c.includes('/accounts/x2/transactions')), 'À régler skipped');
  assert.deepEqual(plain(r.errors), []);
  assert.deepEqual(code.bankInfo().sessions.map((s) => s.bank), ['poste', 'bourso', 'bourso']);
  // renewing the same person's sign-in replaces their session
  connect('poste', { id: 's4', accounts: ['m1'] });
  assert.deepEqual(code.bankInfo().sessions.map((s) => s.bank), ['bourso', 'bourso', 'poste']);
}
{
  // one account fails, others import
  const { code, srv, connect, tx } = bankBook();
  Object.assign(srv.iban, { j1: 'FR760000000000000000000042', a1: 'FR760000000000000000009876' });
  Object.assign(srv.tx, { j1: [tx('j-1', 20)], a1: 500 });
  connect('bourso', { id: 's2', accounts: ['j1', 'a1'] });
  const r = fetchNov(code);
  assert.deepEqual(r.transactions.map((t) => t.account), ['Joint']);
  assert.deepEqual(r.errors.map((e) => e.account), ['Own A']);
  assert.match(r.errors[0].message, /Bank down/);
}
{
  // late accounts refreshed; uid changed found by IBAN
  const { code, srv, connect, tx } = bankBook();
  Object.assign(srv.iban, { j1: 'FR760000000000000000000042', j9: 'FR760000000000000000000042' });
  Object.assign(srv.tx, { j1: [tx('j-1', 20)], j9: [tx('j-9', 25)] });
  assert.match(connect('bourso', { id: 's2', accounts: [], later: ['j1'] }), /banque connectée/i);
  assert.deepEqual(fetchNov(code).transactions.map((t) => t.ref), ['j-1'], 'accounts that came late are found');
  srv.live.s2 = ['j9']; delete srv.tx.j1; // the bank gave the account a new uid
  assert.deepEqual(fetchNov(code).transactions.map((t) => [t.account, t.ref]), [['Joint', 'j-9']]);
  assert.ok(JSON.parse(code.props().getProperty('EB_SESSIONS'))[0].accounts.some((a) => a.uid === 'j9'), 'new uid kept');
}
{
  // legacy session: EB_ACCOUNTS + EB_UNTIL from before several banks, read as the default account
  for (const withComptes of [true, false]) {
    const { code, srv, tx } = bankBook(withComptes);
    code.props().setProperty('EB_ACCOUNTS', JSON.stringify(['u1'])); code.props().setProperty('EB_UNTIL', '2027-01-01T00:00:00.000Z');
    srv.tx.u1 = [tx('u-1', 5)];
    assert.deepEqual(fetchNov(code).transactions.map((t) => t.account), [withComptes ? 'Main' : '']);
    assert.equal(code.bankInfo().until, '2027-01-01T00:00:00.000Z');
  }
}

// ---------------------------------------------------------------- several accounts: final review fixes
{
  // C1: a forecast of another account passed into a single-account month is refused
  const b = multiBook(), code = loadCode(b);
  code.convertToAccounts();
  const id = code.saveForecast({ ym: '2026-11', amount: 50, label: 'Joint fc', cat: 'Loisirs', sub: 'Sport', who: ['Foyer'], account: 'Joint' })
    .months.find((m) => m.ym === '2026-11').rows.find((r) => r.label === 'Joint fc').id;
  const report = at(b.getSheetByName('Novembre 2026'), 2, 15);
  assert.throws(() => code.markPassed(id, 50, '2026-10-31'), /qu'un compte/);
  assert.equal(at(b.getSheetByName('Novembre 2026'), 2, 15), report, 'October balance untouched');
}
{
  // I2: a row reaching a converted tab without account (a restore) gets the default account
  const b = multiBook(), code = loadCode(b), nov = b.getSheetByName('Novembre 2026');
  code.deleteExpense('a1');
  code.convertToAccounts();
  code.restoreExpense('a1');
  const row = code.readMonth(nov).rows.find((r) => r.id === 'a1');
  assert.equal(nov.value(row.row, 12), 'Main');
  assert.equal(at(nov, row.row, 6), 909);
}
{
  // I3: column L of a single-account tab is not read as an account
  const b = withAccounts(book()), nov = b.getSheetByName('Novembre 2026');
  nov.getRange(5, 12).setValue('vu avec Julie');
  assert.equal(loadCode(b).readMonth(nov).rows[0].account, 'Main');
}
{
  // I4: the account dropdown follows the Comptes tab
  const b = multiBook(), code = loadCode(b), nov = b.getSheetByName('Novembre 2026');
  code.convertToAccounts();
  assert.equal(nov.getRange(50, 12).getDataValidation().range.getSheet().getName(), 'Comptes');
}
{
  // I5: an account without IBAN in a new session is reported, not imported as the default account
  const { code, srv, connect, tx } = bankBook();
  srv.iban.n1 = ''; srv.tx.n1 = [tx('n-1', 5)];
  connect('bourso', { id: 's2', accounts: ['n1'] });
  const r = fetchNov(code);
  assert.equal(r.transactions.length, 0);
  assert.equal(r.errors.length, 1);
}
{
  // I6: an empty Comptes tab gets no account from a sign-in (it would become the default one)
  const b = book(); b.add('Comptes', [['Nom', 'Type', 'Personne', 'Banque', 'IBAN']]);
  const code = loadCode(b);
  code.props().setProperty('EB_APP', 'app'); code.props().setProperty('EB_KEY', 'key');
  let state;
  b.eb = (method, path, payload) => path.startsWith('/aspsps') ? { code: 200, body: { aspsps: [{ name: 'BoursoBank' }] } }
    : path === '/auth' ? (state = payload.state, { code: 200, body: { url: 'u' } })
    : { code: 200, body: { session_id: 's', access: { valid_until: '2027-02-01T00:00:00.000Z' }, accounts: [{ uid: 'x', account_id: { iban: 'FR761234' }, cash_account_type: 'CACC' }] } };
  code.bankConnect('bourso'); code.doGet({ parameter: { code: 'c', state } });
  assert.deepEqual(plain(code.getData(true).accounts), []);
}
{
  // M9 (graded up): a renamed account leaves its rows without a balance rather than a wrong one
  const b = multiBook(), code = loadCode(b), nov = b.getSheetByName('Novembre 2026');
  code.convertToAccounts();
  b.getSheetByName('Comptes').getRange(3, 1).setValue('Commun');
  code.getData(true);
  assert.equal(nov.value(6, 12), 'Joint');
  assert.equal(nov.value(6, 6), '');
}

console.log('sheets: all checks pass');
