// Interface: one state object, each screen rendered from it as an HTML string, clicks handled by delegation.
import './style.css';
import { Calc } from './calc.js';
import { Insights } from './insights.js';
import { Bank } from './bank.js';

// The Apps Script web app bound to the spreadsheet (apps-script/Code.gs, doPost).
var API_URL = 'https://script.google.com/macros/s/AKfycbxyr6VEJfNQ8ldL1vnc-MEFV6bQ4dYZ1qvTyeCMC5_x1lbwmCcbs2M36ITvcrTUSF0/exec';
var TOKEN_KEY = 'budget-token', OLD_PW_KEY = 'budget-pw', CACHE_KEY = 'budget-cache';
// OAuth client of the app (Google Cloud console); the same value is in apps-script/Code.gs.
var GOOGLE_CLIENT_ID = '756842922233-g99d6lg8buft7dbrfupom5ct0o1rjkrf.apps.googleusercontent.com';

var S = { token: '', data: null, tab: 'month', back: 'month', ym: null, edit: null, form: null, open: {}, undo: null, loadedAt: 0, acct: '',
  dash: { kind: 'month', anchor: null, person: '', cat: '', evo: 'cat' } };
var view = document.getElementById('view');
var eur = new Intl.NumberFormat('fr-FR', { style: 'currency', currency: 'EUR' });
var eur0 = new Intl.NumberFormat('fr-FR', { style: 'currency', currency: 'EUR', minimumFractionDigits: 0, maximumFractionDigits: 0 });

function $(sel) { return document.querySelector(sel); }
function money(n) { return eur.format(n); }
function money0(n) { return eur0.format(n); }
function esc(s) { return String(s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }
function dec(v) { var s = String(v).replace(/[\s €]/g, '').replace(',', '.'); return s === '' ? NaN : Number(s); }
function today() { return S.data.today; }
function cap(s) { return s.charAt(0).toUpperCase() + s.slice(1); }
function asDate(iso) { var p = iso.split('-'); return new Date(+p[0], +p[1] - 1, +(p[2] || 1)); }
function monthName(ym) { return cap(asDate(ym).toLocaleDateString('fr-FR', { month: 'long', year: 'numeric' })); }
function shortMonth(ym) { return asDate(ym).toLocaleDateString('fr-FR', { month: 'short' }); }
function dayName(iso) { return asDate(iso).toLocaleDateString('fr-FR', { weekday: 'long', day: 'numeric', month: 'long' }); }
function shortDate(iso) { return asDate(iso).toLocaleDateString('fr-FR', { day: 'numeric', month: 'short' }); }
function emojiOf(cat, sub) {
  var c = S.data.categories.filter(function (c) { return c.cat === cat && c.sub === sub; })[0]
    || S.data.categories.filter(function (c) { return c.cat === cat; })[0];
  return (c && c.emoji) || '•';
}
function ico(cat, sub) { return '<span class="e">' + emojiOf(cat, sub) + '</span>'; }
var ICONS = {
  prev: '<path d="M15 5l-7 7 7 7"/>', sun: '<circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4"/>',
  moon: '<path d="M20 14.5A8 8 0 0 1 9.5 4a8 8 0 1 0 10.5 10.5z"/>', auto: '<circle cx="12" cy="12" r="8"/><path d="M12 4v16" /><path d="M12 4a8 8 0 0 1 0 16z" fill="currentColor"/>',
  download: '<path d="M12 4v12M7 11l5 5 5-5M5 20h14"/>', upload: '<path d="M12 16V4M7 9l5-5 5 5M5 20h14"/>', filter: '<path d="M4 6h16M7 12h10M10 18h4"/>', next: '<path d="M9 5l7 7-7 7"/>', plus: '<path d="M12 5v14M5 12h14"/>',
  close: '<path d="M6 6l12 12M18 6L6 18"/>', check: '<path d="M5 12l5 5 9-10"/>', lock: '<rect x="5" y="11" width="14" height="9" rx="2.5"/><path d="M8 11V8a4 4 0 0 1 8 0v3"/>'
};
function icon(name, cls) { return '<svg class="ic' + (cls ? ' ' + cls : '') + '" viewBox="0 0 24 24" aria-hidden="true">' + ICONS[name] + '</svg>'; }
// Same bar on every page: title, sync dot, and the month (or period) selector always at the same place.
function topbar(title, right) {
  return '<header class="topbar"><h1>' + esc(title) + '<span class="sync" title="Mise à jour depuis le Sheets"' + (S.syncing ? '' : ' hidden') + '></span>' +
    '<span class="ptr' + (S.pulling ? ' go' : '') + '" aria-hidden="true"></span></h1>' +
    '<div class="topright">' + themeButton() + (right === undefined ? stepper('month', S.tab === 'dash' ? periodLabel(S.dash.kind, S.ym) : monthName(S.ym), shortLabel()) : right) +
    '</div></header>';
}
function shortLabel() {
  if (S.tab === 'dash' && S.dash.kind !== 'month') return periodLabel(S.dash.kind, S.ym);
  var m = shortMonth(S.ym);
  return cap(m) + ' ' + S.ym.slice(2, 4);
}

// ------------------------------------------------------------ theme: auto (follows the phone), light, dark
var THEMES = ['auto', 'light', 'dark'], THEME_NAMES = { auto: 'Thème automatique', light: 'Thème clair', dark: 'Thème sombre' };
function theme() { try { return localStorage.getItem('budget-theme') || 'auto'; } catch (e) { return 'auto'; } }
function themeButton() {
  var t = theme();
  return '<button type="button" class="iconbtn themebtn" data-action="theme" aria-label="' + THEME_NAMES[t] + ' : changer" title="' + THEME_NAMES[t] + '">' +
    icon(t === 'auto' ? 'auto' : t === 'light' ? 'sun' : 'moon') + '</button>';
}
function applyTheme(t) {
  try { localStorage.setItem('budget-theme', t); } catch (e) { /* this visit only */ }
  if (t === 'auto') delete document.documentElement.dataset.theme; else document.documentElement.dataset.theme = t;
  var dark = t === 'dark' || (t === 'auto' && window.matchMedia('(prefers-color-scheme: dark)').matches);
  document.querySelectorAll('meta[name=theme-color]').forEach(function (m) { m.setAttribute('content', dark ? '#1b1e26' : '#eef0fa'); });
}
function stepper(prefix, label, short) {
  return '<div class="stepper"><button data-action="' + prefix + '-prev" aria-label="Précédent">' + icon('prev') + '</button><span><b class="long">' + esc(label) +
    '</b><b class="short">' + esc(short || label) + '</b></span><button data-action="' + prefix + '-next" aria-label="Suivant">' + icon('next') + '</button></div>';
}

// ------------------------------------------------------------ server
// The device keeps a session key, never the password (sent once, at login).
function token() {
  if (!S.token) try { S.token = localStorage.getItem(TOKEN_KEY) || ''; } catch (e) { /* private mode */ }
  return S.token;
}
function keep(t) {
  S.token = t;
  try { localStorage.setItem(TOKEN_KEY, t); } catch (e) { /* kept for this visit only */ }
}
function post(body) {
  if (import.meta.env.MODE === 'mock') return import('./mock.js').then(function (m) { return m.mockCall(body); });
  // text/plain keeps it a "simple" request: Apps Script answers no CORS preflight.
  var sent = Date.now();
  return fetch(API_URL, { method: 'POST', body: JSON.stringify(body) }).then(function (r) {
    if (!r.ok) throw new Error('Le serveur ne répond pas (' + r.status + ').');
    return r.json();
  }, function () {
    var e = new Error('Pas de connexion. Réessaie dans un instant.'); e.offline = true;
    // iOS cuts the requests of an app sent to the background: no network problem to report, the Sheets is re-read on return.
    e.cut = document.hidden || hiddenAt >= sent;
    throw e;
  });
}
function call(fn) {
  var args = [].slice.call(arguments, 1);
  return post({ token: token(), fn: fn, args: args }).then(function (res) {
    if (res.error === 'auth') { lock(); throw new Error('Connexion expirée : reconnecte-toi avec Google.'); }
    if (res.error) throw new Error(res.error);
    return res.data;
  });
}
// The last data shown is kept on the device: the app opens on it at once, then refreshes from the Sheets.
// `quiet`: a refresh in the background stays silent when the network is not back yet (the data shown is kept).
// `fresh`: a pull to refresh reads the Sheets itself, not the server's cached copy.
function load(quiet, fresh) {
  S.syncing = true; paintSync();
  return call('getData', !!fresh).then(function (d) { if (!waiting) store(d); })
    .catch(function (e) { if (!(quiet && e.offline && S.data)) fail(e); }).then(function () { S.syncing = waiting > 0; paintSync(); });
}
function store(d) { setData(d); try { localStorage.setItem(CACHE_KEY, JSON.stringify(d)); } catch (e) { /* full or private */ } }

// Optimistic writes: the screen changes at once, the Sheets follows in the background, one call at a time.
// An answer is applied only when nothing else is waiting, so it never undoes a newer local change; a failure reloads the Sheets.
var queue = Promise.resolve(), waiting = 0;
function send() {
  var args = arguments;
  waiting++; S.syncing = true; paintSync();
  queue = queue.then(function () { return call.apply(null, args); }).then(function (d) {
    if (--waiting) return;
    S.syncing = false; paintSync(); store(d);
  }, function (e) {
    fail(e);
    if (e.cut) S.loadedAt = 0; // the Sheets may have done it all the same: read it again once back
    if (!--waiting) load(true);
  });
}
// Local copies of what the Sheets will do with a real line: take it out (returns where it was), put it back.
function localDrop(id) {
  for (var i = 0; i < S.data.months.length; i++) {
    var rows = S.data.months[i].rows;
    for (var j = 0; j < rows.length; j++) if (rows[j].id === id) return { ym: S.data.months[i].ym, at: j, row: rows.splice(j, 1)[0] };
  }
  return null;
}
function localPut(spot) {
  var m = spot && S.data.months.filter(function (x) { return x.ym === spot.ym; })[0];
  if (!m) return;
  // Real lines sit above the forecasts (bold rows); a new one goes last among them.
  var at = spot.at;
  if (at == null) { at = m.rows.findIndex(function (r) { return r.forecast; }); if (at < 0) at = m.rows.length; }
  m.rows.splice(at, 0, spot.row);
}
// A real line as the Sheets gives it back, from what the app sends.
function realRow(id, e) {
  return { id: id, row: 0, date: e.date, means: e.means || '', label: e.label || e.sub || e.cat, credit: e.amount < 0 ? -e.amount : 0, debit: e.amount > 0 ? e.amount : 0,
    cat: e.cat, sub: e.sub, who: e.who, account: e.account || '', ref: e.ref || '', forecast: false, envelope: false };
}
// "C'est passé" on the screen: the forecast leaves, a real line takes the amount and date. Returns the new line's id, for the Sheets.
function localPass(id, amount, date) {
  var spot = localDrop(id), f = spot && spot.row, rowId = crypto.randomUUID().slice(0, 8);
  if (f) localPut({ ym: date.slice(0, 7), row: realRow(rowId, { date: date, amount: f.credit > 0 ? -amount : amount, label: f.label, cat: f.cat, sub: f.sub,
    who: f.who, account: f.account, means: f.means === 'CB' ? 'CB du ' + date.slice(8) + '/' + date.slice(5, 7) : f.means }) });
  return rowId;
}
// The bank import on the screen before the Sheets has it; ids are given here so a line edited meanwhile is not doubled.
function localImport(acts) {
  acts.forEach(function (a) {
    if (a.type === 'pass') { a.newId = localPass(a.id, a.amount, a.date); return; }
    var e = a.expense, old = a.type === 'fix' ? localDrop(e.id) : null, ym = e.date.slice(0, 7);
    if (!e.id) e.id = crypto.randomUUID().slice(0, 8);
    var row = realRow(e.id, e);
    if (old) { row.account = row.account || old.row.account; row.ref = row.ref || old.row.ref; }
    localPut({ ym: ym, at: old && old.ym === ym ? old.at : null, row: row });
  });
}
function paintSync() { var el = $('.sync'); if (el) el.hidden = !S.syncing; }
function setData(d) {
  S.data = d;
  S.loadedAt = Date.now();
  if (!S.ym) S.ym = d.today.slice(0, 7);
  render(true);
}
// A button waiting on the Sheets: disabled, with a spinner in place of its label.
function busy(b, on) { b.disabled = on; if (on) b.setAttribute('aria-busy', 'true'); else b.removeAttribute('aria-busy'); }
function fail(e) { if (e && e.cut) return; toast((e && e.message) || String(e), { error: true }); }

// ------------------------------------------------------------ Google sign-in gate
function lock(message) {
  try { localStorage.removeItem(TOKEN_KEY); localStorage.removeItem(OLD_PW_KEY); localStorage.removeItem(CACHE_KEY); } catch (e) { /* private mode: nothing stored */ }
  S.token = ''; S.data = null;
  document.body.classList.add('locked');
  view.innerHTML = '<div class="gate"><span class="mark big"><img src="./icon.svg?v=4" alt=""></span><h1>Budget du foyer</h1>' +
    '<p>Connecte-toi avec le compte Google avec lequel le Sheets du budget est partagé.</p>' +
    '<div id="gbtn" class="gbtn"></div><p class="gate-err" id="gate-err" role="alert">' + esc(message || '') + '</p></div>';
  renderGoogleButton();
}

function renderGoogleButton() {
  if (import.meta.env.MODE === 'mock') {
    $('#gbtn').innerHTML = '<button type="button" class="btn primary" id="mock-google">Se connecter avec Google (aperçu)</button>';
    $('#mock-google').onclick = function () { signIn('mock'); };
    return;
  }
  loadGoogle().then(function () {
    google.accounts.id.initialize({ client_id: GOOGLE_CLIENT_ID, callback: function (r) { signIn(r.credential); }, ux_mode: 'popup' });
    var dark = document.documentElement.dataset.theme === 'dark' || (!document.documentElement.dataset.theme && window.matchMedia('(prefers-color-scheme: dark)').matches);
    google.accounts.id.renderButton($('#gbtn'), { theme: dark ? 'filled_black' : 'outline', size: 'large', shape: 'pill', text: 'signin_with', locale: 'fr', width: 280 });
  }).catch(function () { $('#gate-err').textContent = 'Impossible de charger la connexion Google. Vérifie ta connexion internet.'; });
}

function loadGoogle() {
  if (window.google && google.accounts) return Promise.resolve();
  return new Promise(function (ok, ko) {
    var sc = document.createElement('script');
    sc.src = 'https://accounts.google.com/gsi/client'; sc.async = true; sc.onload = ok; sc.onerror = ko;
    document.head.appendChild(sc);
  });
}

function signIn(credential) {
  $('#gate-err').textContent = 'Vérification…';
  post({ fn: 'googleLogin', credential: credential }).then(function (res) {
    if (res.error === 'denied') throw new Error('Ce compte Google n\'a pas accès au Sheets du budget. Demande qu\'on te le partage en modification.');
    if (res.error) throw new Error(res.error === 'auth' ? 'Connexion Google refusée. Réessaie.' : res.error);
    keep(res.data.token);
    document.body.classList.remove('locked');
    return load();
  }).catch(function (e) { var err = $('#gate-err'); if (err) err.textContent = e.message; });
}

// Coming back to the app re-reads the spreadsheet, so edits made by hand show up.
var hiddenAt = 0;
document.addEventListener('visibilitychange', function () {
  if (document.hidden) hiddenAt = Date.now();
  else if (S.data && Date.now() - S.loadedAt > 20000) load(true);
});
window.addEventListener('online', function () { if (S.data) load(true); });

// Pull down from the top to re-read the Sheets: an app opened from the home screen has no browser refresh.
// A ring next to the sync dot in the top bar turns with the pull, then spins while the Sheets is read.
var pull = { y: null, d: 0 };
function ptr() { return $('.topbar .ptr'); }
document.addEventListener('touchstart', function (ev) {
  pull.d = 0;
  pull.y = standalone() && window.scrollY <= 0 && S.data && !sheetEl.open && !S.syncing ? ev.touches[0].clientY : null;
}, { passive: true });
document.addEventListener('touchmove', function (ev) {
  var el = ptr();
  if (pull.y == null || !el) return;
  pull.d = Math.max(0, ev.touches[0].clientY - pull.y);
  var k = Math.min(pull.d, 100) / 100;
  el.style.display = 'block'; el.style.opacity = k;
  el.style.transform = 'rotate(' + pull.d * 3 + 'deg) scale(' + (0.5 + k / 2) + ')';
}, { passive: true });
document.addEventListener('touchend', function () {
  var el = ptr();
  if (pull.y == null) return;
  pull.y = null;
  if (el) el.removeAttribute('style');
  if (pull.d < 100) return;
  S.pulling = true; if (el) el.classList.add('go');
  load(false, true).then(function () { S.pulling = false; var e = ptr(); if (e) e.classList.remove('go'); });
});

function toast(msg, opts) {
  opts = opts || {};
  var t = $('#toast');
  t.className = 'on' + (opts.error ? ' err' : '');
  t.innerHTML = '<span>' + esc(msg) + '</span>' + (opts.undo ? '<button data-action="undo">Annuler</button>' : '');
  S.undo = opts.undo ? { run: opts.undo, msg: opts.undone } : null;
  clearTimeout(S.toastTimer);
  S.toastTimer = setTimeout(function () { t.className = ''; }, opts.error ? 7000 : 4500);
}

// ------------------------------------------------------------ rendering
var VIEWS = { bank: viewBank, add: viewAdd, month: viewMonth, insights: viewInsights, dash: viewDash, savings: viewSavings, pocket: viewPocket };

// Bank accounts of the "Comptes" tab: the app shows them from two accounts on.
function accounts() { return S.data.accounts || []; }
function multi() { return accounts().length >= 2; }
function allAccounts() { return multi() ? accounts().map(function (a) { return a.name; }) : undefined; }
// The account last picked on this device, if it still exists; else the default one.
function lastAccount() {
  var names = accounts().filter(function (a) { return a.type !== 'À régler'; }).map(function (a) { return a.name; }), v = '';
  try { v = localStorage.getItem('budget-account') || ''; } catch (e) { /* private mode */ }
  return names.indexOf(v) >= 0 ? v : names[0] || '';
}

function render(fromData) {
  document.body.classList.toggle('adding', S.tab === 'add');
  document.querySelectorAll('.nav [data-tab]').forEach(function (b) {
    if (b.dataset.tab === S.tab) b.setAttribute('aria-current', 'page'); else b.removeAttribute('aria-current');
  });
  // A reload must not wipe an expense being typed.
  if (fromData && S.tab === 'add' && $('#f')) { paintAdd(); return; }
  view.innerHTML = VIEWS[S.tab]();
  if (S.tab === 'add') {
    paintAdd();
    if (!S.edit && window.matchMedia('(pointer:fine)').matches) $('#amount').focus();
  }
}

function rowHtml(e, withDate) {
  return '<button class="row" data-action="edit" data-id="' + esc(e.id) + '"><span class="emo">' + emojiOf(e.cat, e.sub) + '</span>' +
    '<span class="txt"><b>' + esc(e.label || e.sub || e.cat) + '</b><small>' + esc(e.sub || e.cat) + ' · ' + esc(e.who.join(', ')) +
    (multi() && e.account ? ' · ' + esc(e.account) : '') + (withDate ? ' · ' + shortDate(e.date) : '') + '</small></span><span class="amt' + (e.amount < 0 ? ' refund' : '') + '">' +
    (e.amount < 0 ? '+' + money(-e.amount) : money(e.amount)) + '</span></button>';
}

// ------------------------------------------------------------ add / edit
function newForm() { return { id: null, cat: '', sub: '', suggested: false, manual: false, who: [S.data.people[0]], means: { kind: 'cb', raw: '' }, refund: false, account: lastAccount() }; }

function viewAdd() {
  var e = S.edit;
  if (!S.form) S.form = newForm();
  var fc = S.form.forecast;
  return '<form class="form" id="f" novalidate>' +
    topbar((e ? 'Modifier' : 'Ajouter') + (fc ? ' · à venir' : ''), '<button type="button" class="iconbtn" data-action="cancel-edit" aria-label="' +
      (e ? 'Annuler la modification' : 'Fermer') + '">' + icon('close') + '</button>') +
    '<div class="seg wide kind" id="kind">' + kindButtons() + '</div>' +
    '<label class="amount" id="amountbox"><input id="amount" inputmode="decimal" enterkeyhint="next" placeholder="0,00" autocomplete="off" aria-label="Montant en euros" value="' +
    (e ? String(Math.abs(e.amount)).replace('.', ',') : '') + '"><span>€</span></label>' +
    '<div class="field"><label class="l" for="label">Libellé <span>facultatif</span></label>' +
    '<input id="label" class="input" list="labels" enterkeyhint="done" autocomplete="off" placeholder="Carrefour, pharmacie…" value="' + (e ? esc(e.label) : '') + '">' +
    '<datalist id="labels"></datalist></div>' +
    '<div class="field"><span class="l">Catégorie <em id="sugg"></em></span><button type="button" class="catbtn" id="catbtn" data-action="pick"></button></div>' +
    '<div class="field"><span class="l">Pour <span id="sharehint"></span></span><div class="pills" id="who"></div></div>' +
    (multi() ? '<div class="field"><span class="l">Compte</span><div class="pills" id="acct"></div></div>' : '') +
    (fc ? '<p class="hint">Prévue en ' + esc(monthName(S.form.ym)) + ', sans date : « C\'est passé » en fera une opération du mois.</p>' :
    '<div class="two"><div class="field"><label class="l" for="date">Date</label><input type="date" id="date" class="input" value="' + (e ? e.date : today()) + '"></div>' +
    '<div class="field"><span class="l">Paiement</span><div id="means"></div></div></div>') +
    '<div class="actions"><button class="btn primary" id="submit">' + (e ? 'Enregistrer' : 'Ajouter') + '</button>' +
    (e ? '<button type="button" class="btn danger" data-action="delete">Supprimer</button>' : '') + '</div></form>' +
    (e || fc ? '' : '<section class="field"><h2>Dernières dépenses</h2><div class="well" id="recent"></div></section>');
}

// An expense goes in Débit, a refund in Crédit (sent as a negative amount).
function kindButtons() {
  return [[false, 'Dépense'], [true, S.form.forecast ? 'À recevoir' : 'Remboursement']].map(function (k) {
    return '<button type="button" data-action="kind" data-refund="' + k[0] + '" aria-pressed="' + (S.form.refund === k[0]) + '">' + k[1] + '</button>';
  }).join('');
}

function paintAdd() { paintCat(); paintWho(); paintAccount(); paintMeans(); paintLists(); }

function paintAccount() {
  if (!$('#acct')) return;
  $('#acct').innerHTML = accounts().filter(function (a) { return a.type !== 'À régler'; }).map(function (a) {
    return '<button type="button" class="pill" data-action="account" data-name="' + esc(a.name) + '" aria-pressed="' + (S.form.account === a.name) + '">' + esc(a.name) + '</button>';
  }).join('');
}

// "CB / Chèque" column: CB (dated "CB du jj/mm"), a cheque (number optional), nothing, or the text already there.
function meansOf(text) {
  if (!text) return { kind: 'none', raw: '' };
  if (/^CB\b/.test(text)) return { kind: 'cb', raw: '' };
  var m = text.match(/^Ch[eè]que(?:\s+n°\s*(.*))?$/i);
  if (m) return { kind: 'cheque', number: m[1] || '', raw: '' };
  return { kind: 'keep', raw: text };
}
function meansText(f, date) {
  var d = (date || today()).split('-');
  if (f.means.kind === 'cb') return 'CB du ' + d[2] + '/' + d[1];
  if (f.means.kind === 'cheque') return 'Chèque' + (f.means.number ? ' n° ' + f.means.number : '');
  if (f.means.kind === 'keep') return f.means.raw;
  return '';
}
function paintMeans() {
  if (!$('#means')) return; // forecasts have no payment
  var f = S.form, opts = [['cb', 'CB'], ['cheque', 'Chèque'], ['none', 'Aucun']];
  if (f.means.raw) opts.unshift(['keep', f.means.raw]);
  $('#means').innerHTML = '<div class="seg wide">' + opts.map(function (o) {
    return '<button type="button" data-action="means" data-kind="' + o[0] + '" aria-pressed="' + (f.means.kind === o[0]) + '">' + esc(o[1]) + '</button>';
  }).join('') + '</div>' + (f.means.kind === 'cheque' ? '<input id="chequeno" class="input chequeno" inputmode="numeric" autocomplete="off" placeholder="N° du chèque (facultatif)" value="' +
    esc(f.means.number || '') + '">' : '');
}

function paintCat() {
  var f = S.form, b = $('#catbtn');
  b.classList.toggle('none', !f.cat);
  b.classList.remove('bad');
  b.innerHTML = f.cat
    ? '<span class="emo">' + emojiOf(f.cat, f.sub) + '</span><span>' + esc(f.sub || f.cat) + '<small>' + esc(f.cat) + '</small></span>'
    : '<span class="emo">' + icon('plus') + '</span><span>Choisir une catégorie</span>';
  $('#sugg').textContent = f.suggested ? 'suggérée' : '';
}

function paintWho() {
  var f = S.form;
  $('#who').innerHTML = S.data.people.map(function (p) {
    return '<button type="button" class="pill" data-action="who" data-person="' + esc(p) + '" aria-pressed="' + (f.who.indexOf(p) >= 0) + '">' + esc(p) + '</button>';
  }).join('');
  $('#sharehint').textContent = f.who.length > 1 ? 'parts égales' : '';
}

function paintLists() {
  var labels = [], seen = {};
  sortedExpenses().forEach(function (e) {
    var k = e.label.toLowerCase();
    if (e.label && !seen[k] && labels.length < 300) { seen[k] = 1; labels.push(e.label); }
  });
  $('#labels').innerHTML = labels.map(function (l) { return '<option value="' + esc(l) + '">'; }).join('');
  var recent = $('#recent');
  if (recent) {
    var last = sortedExpenses().slice(0, 5);
    recent.innerHTML = last.length ? last.map(function (e) { return rowHtml(e, true); }).join('') : '<p class="empty">Rien pour l\'instant.</p>';
  }
}

// Every real operation of every month tab and every account (salaries and transfers included).
function realRows() {
  return S.data.months.reduce(function (out, m) { return out.concat(Calc.month(S.data, m.ym, allAccounts()).expenses); }, []);
}

// Spending, newest first: by date, then by position in the sheet.
function sortedExpenses() {
  return Calc.expenses(S.data).map(function (e, i) { return [e, i]; })
    .sort(function (a, b) { return a[0].date < b[0].date ? 1 : a[0].date > b[0].date ? -1 : b[1] - a[1]; })
    .map(function (x) { return x[0]; });
}

function setCat(cat, sub, manual) {
  S.form.cat = cat; S.form.sub = sub; S.form.manual = manual; S.form.suggested = !manual && !!cat;
  paintCat();
}

document.addEventListener('input', function (ev) {
  if (ev.target.id === 'label' && !S.form.manual) {
    var s = Calc.suggest(S.data, ev.target.value);
    if (s) setCat(s.cat, s.sub, false);
    else if (S.form.suggested) setCat('', '', false);
  }
  if (ev.target.id === 'amount') $('#amountbox').removeAttribute('aria-invalid');
});

document.addEventListener('keydown', function (ev) {
  if (ev.key === 'Enter' && ev.target.id === 'amount') { ev.preventDefault(); $('#label').focus(); }
});

document.addEventListener('submit', function (ev) {
  if (ev.target.id !== 'f') return;
  ev.preventDefault();
  var f = S.form, amount = Math.abs(dec($('#amount').value)) * (f.refund ? -1 : 1);
  if (!isFinite(amount) || amount === 0) { $('#amountbox').setAttribute('aria-invalid', 'true'); $('#amount').focus(); return; }
  if (!f.cat) { $('#catbtn').classList.add('bad'); openPicker(); return; }
  if (f.forecast) return saveForecast(f, amount);
  if ($('#chequeno')) f.means.number = $('#chequeno').value.trim();
  var payload = { id: f.id || crypto.randomUUID().slice(0, 8), date: $('#date').value || today(), amount: amount, cat: f.cat, sub: f.sub, means: meansText(f, $('#date').value),
    label: $('#label').value.trim(), who: f.who, account: multi() ? f.account : undefined };
  var wasEdit = !!S.edit, old = localDrop(payload.id);
  localPut({ ym: payload.date.slice(0, 7), at: old && old.ym === payload.date.slice(0, 7) ? old.at : null, row: { id: payload.id, row: 0, date: payload.date,
    means: payload.means, label: payload.label || payload.sub || payload.cat, credit: amount < 0 ? -amount : 0, debit: amount > 0 ? amount : 0,
    cat: payload.cat, sub: payload.sub, who: payload.who, account: f.account || '', ref: '', forecast: false, envelope: false } });
  send('saveExpense', payload);
  S.form = null; S.edit = null; S.tab = S.back;
  render();
  if (wasEdit) toast(amount < 0 ? 'Remboursement modifié' : 'Dépense modifiée');
  else toast((amount < 0 ? '+' : '') + money(Math.abs(amount)) + ' · ' + (payload.sub || payload.cat),
    { undo: function () { localDrop(payload.id); send('deleteExpense', payload.id, false); }, undone: 'Saisie annulée' });
});

// A forecast shows at once at the bottom of its month; the Sheets follows (saveForecast).
function forecastPayload(r, ym) {
  return { id: r.id, ym: ym, amount: r.debit || -r.credit, label: r.label, cat: r.cat, sub: r.sub, who: r.who, means: r.means, account: r.account || undefined };
}
function saveForecast(f, amount) {
  var id = f.id || 'prev:' + crypto.randomUUID().slice(0, 8), old = localDrop(id), wasEdit = !!S.edit;
  var row = { id: id, row: 0, date: '', means: old ? old.row.means : '', label: $('#label').value.trim() || f.sub || f.cat,
    credit: amount < 0 ? -amount : 0, debit: amount > 0 ? amount : 0, cat: f.cat, sub: f.sub, who: f.who, account: multi() ? f.account : '', forecast: true, envelope: false };
  var m = S.data.months.filter(function (x) { return x.ym === f.ym; })[0];
  localPut({ ym: f.ym, at: old && old.ym === f.ym ? old.at : m ? m.rows.length : 0, row: row });
  send('saveForecast', forecastPayload(row, f.ym));
  S.form = null; S.edit = null; S.tab = S.back;
  render();
  toast(wasEdit ? 'Opération à venir modifiée' : row.label + ' ajoutée à venir',
    wasEdit ? {} : { undo: function () { localDrop(id); send('deleteExpense', id, false); }, undone: 'Ajout annulé' });
}

function exitEdit() { S.edit = null; S.form = null; S.tab = S.back; render(); }

// ------------------------------------------------------------ sheets (bottom sheet on a phone, centred on a computer)
var sheetEl = $('#sheet');
function openSheet(title, body, label) {
  sheetEl.setAttribute('aria-label', label || title);
  sheetEl.innerHTML = '<div class="grab" aria-hidden="true"></div><header class="sheet-head"><h2>' + esc(title) + '</h2>' +
    '<button type="button" class="iconbtn" data-action="close-sheet" aria-label="Fermer">' + icon('close') + '</button></header>' +
    '<div class="sheet-body">' + body + '</div>';
  sheetEl.showModal();
}
function closeSheet() {
  if (!sheetEl.open) return;
  sheetEl.classList.add('closing');
  setTimeout(function () { sheetEl.classList.remove('closing'); sheetEl.close(); }, 180);
}
// A click on the backdrop lands on the dialog itself.
sheetEl.addEventListener('click', function (ev) { if (ev.target === sheetEl) closeSheet(); });
sheetEl.addEventListener('cancel', function (ev) { ev.preventDefault(); closeSheet(); });

function openPicker() {
  var f = S.form;
  openSheet('Catégorie', '<div class="cats">' + Calc.catOrder(S.data).map(function (cat) {
    var subs = S.data.categories.filter(function (c) { return c.cat === cat; });
    return '<section class="cat"><h3><span class="emo">' + esc(subs[0].emoji || '•') + '</span>' + esc(cat) + '</h3><div class="pills">' +
      subs.map(function (c) {
        return '<button type="button" class="pill" data-action="choose" data-cat="' + esc(cat) + '" data-sub="' + esc(c.sub) + '" aria-pressed="' +
          (f.cat === cat && f.sub === c.sub) + '">' + esc(c.sub || cat) + '</button>';
      }).join('') + '</div></section>';
  }).join('') + '</div>', 'Choisir une catégorie');
}

function confirmDelete() {
  var e = S.edit;
  var fc = S.form.forecast;
  openSheet(fc ? 'Supprimer l\'opération à venir ?' : 'Supprimer la dépense ?', '<div class="confirm"><div class="well">' + rowHtml(e, !fc).replace('<button class="row"', '<div class="row static"').replace(/<\/button>$/, '</div>') +
    '</div><p>' + (fc ? 'Elle disparaît du Sheets (« Annuler » juste après la remet).' : 'Elle part dans l\'onglet Corbeille du Sheets : tu pourras la récupérer depuis l\'écran du mois.') + '</p><div class="actions">' +
    '<button type="button" class="btn danger-fill" data-action="delete-yes">Supprimer</button>' +
    '<button type="button" class="btn" data-action="close-sheet">Garder</button></div></div>');
}

// ------------------------------------------------------------ month
// A month the Sheets has no tab for: the current or a later one can be prepared, a past one cannot.
function noTab() {
  return S.ym >= today().slice(0, 7)
    ? '<div class="note"><span>Pas encore d\'onglet « ' + esc(monthName(S.ym)) + ' » dans le Sheets.</span><div class="actions end">' +
      '<button type="button" class="btn small primary" data-action="prepare-month">Préparer ce mois</button></div></div>'
    : '<p class="empty">Pas d\'onglet « ' + esc(monthName(S.ym)) + ' » dans le Sheets.</p>';
}

// The household account the month is narrowed to ('' = all of them), as a names list for Calc.
function onlyAcct() { return Calc.household(S.data).length > 1 && Calc.household(S.data).indexOf(S.acct) >= 0 ? [S.acct] : undefined; }
function acctPicker(only) {
  var names = Calc.household(S.data);
  return names.length < 2 ? '' : '<div class="seg wide acctpick">' + [''].concat(names).map(function (n) {
    return '<button type="button" data-action="acct-filter" data-name="' + esc(n) + '" aria-pressed="' + ((only ? only[0] : '') === n) + '">' + esc(n || 'Tous') + '</button>';
  }).join('') + '</div>';
}

function viewMonth() {
  var only = onlyAcct(), m = Calc.month(S.data, S.ym, only), past = S.ym < today().slice(0, 7);
  var out = topbar('Mois');
  if (!m) return out + noTab();
  out += acctPicker(only);
  var incomeToCome = m.endOfMonth - m.endWithoutIncome;
  out += '<div class="tiles">' +
    tile(past ? 'Solde en fin de mois' : 'Solde aujourd\'hui', past ? m.endOfMonth : m.balanceToday, 'report : ' + money0(m.opening), true) +
    (past ? '' : tile('Fin de mois prévue', m.endOfMonth, 'après tout ce qui est à venir')) +
    (past || !incomeToCome ? '' : tile('Sans les salaires', m.endWithoutIncome, 'si les ' + money0(incomeToCome) + ' à recevoir n\'arrivaient pas')) +
    tile('Dépensé', m.spent, '') + '</div>' + (multi() && !only ? accountsHtml(m, past) : '');

  var curve = Calc.balanceCurve(S.data, S.ym, today(), only);
  out += acc('curve', 'Évolution du solde', curve.projection.length ? 'fin prévue ' + money0(curve.end) : 'fin ' + money0(curve.end), balanceChart(curve));

  if (m.forecasts.length || !past) {
    var debit = m.forecasts.reduce(function (s, r) { return s + r.debit; }, 0);
    var credit = m.forecasts.reduce(function (s, r) { return s + r.credit; }, 0);
    out += acc('upcoming', 'À venir', m.forecasts.length ? money0(debit) + ' à sortir' + (credit ? ' · ' + money0(credit) + ' à recevoir' : '') : 'rien de prévu',
      (m.forecasts.length ? '<ul class="well">' + m.forecasts.map(forecastRow).join('') + '</ul>' : '') +
      (past ? '' : '<button type="button" class="btn importbtn" data-action="add-fc">' + icon('plus') + 'Prévoir une opération</button>'));
  }
  var plan = Calc.plan(S.data, S.ym);
  if (m.envelopes.length && !only) {
    var left = m.envelopes.reduce(function (s, r) { return s + r.debit; }, 0);
    out += acc('left', 'Reste à dépenser', money0(left) + ' sur les budgets', '<ul class="bars">' + m.envelopes.map(function (r) {
      var b = plan.budgeted.filter(function (x) { return 'env:' + x.cat + '|' + x.sub === r.id; })[0] || { actual: 0, budget: r.debit, items: [] };
      return barHtml('up:' + r.id, ico(r.cat, r.sub) + esc(r.label), b.actual, b.budget,
        { right: 'reste ' + money0(r.debit), below: money0(b.actual) + ' dépensés sur un budget de ' + money0(b.budget) }, lines(b.items), b.actual > b.budget);
    }).join('') + '</ul>');
  }
  if (!only) out += acc('plan', 'Prévu / réel', money0(plan.actualTotal) + ' dépensés · ' + money0(plan.budgetTotal) + ' de budgets', planBody(plan));

  var days = {};
  m.expenses.forEach(function (e) { (days[e.date] = days[e.date] || []).push(e); });
  var keys = Object.keys(days).sort().reverse();
  out += acc('ops', 'Opérations du mois', m.expenses.length + ' ligne' + (m.expenses.length > 1 ? 's' : ''), '<div class="well">' + (keys.length ? keys.map(function (k) {
    var total = days[k].reduce(function (s, e) { return s + e.amount; }, 0);
    return '<div class="day"><span>' + (k ? dayName(k) : 'Sans date') + '</span><span class="num">' + money(total) + '</span></div>' +
      days[k].map(function (e) { return rowHtml(e, false); }).join('');
  }).join('') : '<p class="empty">Aucune opération ce mois-ci.</p>') + '</div>');

  var trash = S.data.trash.filter(function (t) { return t.tab === tabLabel(S.ym); });
  if (trash.length) {
    out += acc('trash', 'Supprimées', trash.length + ' à récupérer', '<ul class="well">' + trash.map(function (t) {
      return '<li class="row static"><span class="emo">' + emojiOf(t.cat, t.sub) + '</span><span class="txt"><b>' + esc(t.label) + '</b><small>' +
        (t.date ? shortDate(t.date) + ' · ' : '') + money(Math.abs(t.amount)) + '</small></span>' +
        '<button type="button" class="pill passbtn" data-action="restore" data-id="' + esc(t.id) + '">Récupérer</button></li>';
    }).join('') + '</ul>');
  }
  return out + bankHtml() + '<label class="btn importbtn">' + icon('upload') + 'Importer le relevé de la banque<input type="file" id="bankfile" accept=".csv,text/csv" hidden></label>' + installHtml();
}

// One line per account (Perso ones open their pocket-money page), and the internal transfers that miss their other half.
function accountsHtml(m, past) {
  var odd = Calc.unpaired(S.data, S.ym);
  return '<div class="well accts">' + m.accounts.map(function (a) {
    var info = accounts().filter(function (x) { return x.name === a.name; })[0] || {};
    var sub = a.type === 'À régler' ? 'Nouveau compte : donne-lui un nom et un type dans l\'onglet Comptes'
      : [a.type === 'Perso' ? info.person || 'perso' : 'foyer'].concat(past ? [] : ['fin prévue ' + money0(a.endOfMonth)]).join(' · ');
    var inner = '<span class="emo">' + (a.type === 'Perso' ? '👛' : '🏦') + '</span><span class="txt"><b>' + esc(a.name) + '</b><small>' + esc(sub) + '</small></span>' +
      '<span class="amt">' + money0(past ? a.endOfMonth : a.balanceToday) + '</span>';
    return a.type === 'Perso' ? '<button class="row" data-action="pocket" data-name="' + esc(a.name) + '">' + inner + icon('next', 'chev') + '</button>'
      : '<div class="row static">' + inner + '</div>';
  }).join('') + '</div>' + (odd.length ? '<div class="note warn"><span>Virement interne sans contrepartie : l\'autre ligne manque ou est mal classée.</span><ul class="well">' +
    odd.map(function (r) { return rowHtml(asRow(r), true); }).join('') + '</ul></div>' : '');
}
function asRow(r) { return { id: r.id, date: r.date, amount: r.debit - r.credit, cat: r.cat, sub: r.sub, label: r.label, who: r.who, account: r.account }; }

// A personal account's month: pocket money received, spent by category, what is left, its operations.
function viewPocket() {
  var name = S.pocket, p = Calc.pocket(S.data, S.ym, name), out = topbar(name);
  if (!p) return out + noTab();
  out += '<div class="tiles">' + tile('Reste ce mois-ci', p.left, 'reçu ' + money0(p.received) + ' · dépensé ' + money0(p.spent), true) +
    tile('Solde du compte', p.balanceToday, '') + '</div>';
  if (p.byCat.length) out += acc('pocket-cats', 'Dépensé', money0(p.spent), '<ul class="bars">' + p.byCat.map(function (c) {
    return barHtml('pocket:' + c.key, ico(c.key) + esc(c.key), c.amount, p.byCat[0].amount, { right: money0(c.amount) }, []);
  }).join('') + '</ul>');
  var rows = Calc.month(S.data, S.ym, [name]).expenses.slice().reverse();
  out += acc('pocket-ops', 'Opérations', rows.length + ' ligne' + (rows.length > 1 ? 's' : ''), '<div class="well">' +
    (rows.length ? rows.map(function (e) { return rowHtml(e, true); }).join('') : '<p class="empty">Aucune opération ce mois-ci.</p>') + '</div>');
  return out + '<button type="button" class="btn importbtn" data-action="pocket-close">Retour au mois</button>';
}

// ------------------------------------------------------------ balance chart: real line to today, dashed projection to month end
var CH = { w: 640, h: 200, l: 52, r: 14, t: 14, b: 26 };
function balanceChart(c) {
  // Drawn at the size it is shown, so the axis labels stay readable on a phone.
  CH.w = Math.max(320, Math.min(640, view.clientWidth - 40)); CH.h = CH.w < 500 ? 190 : 210;
  var all = c.points.concat(c.projection), vals = all.map(function (p) { return p.v; });
  var lo = Math.min.apply(null, vals), hi = Math.max.apply(null, vals);
  if (lo > 0 && lo < hi * 0.25) lo = 0; // anchor at zero when it is close anyway
  var pad = (hi - lo) * 0.12 || 50; lo -= pad; hi += pad;
  var x = function (d) { return CH.l + (d - 1) / Math.max(1, c.dim - 1) * (CH.w - CH.l - CH.r); };
  var y = function (v) { return CH.t + (hi - v) / (hi - lo) * (CH.h - CH.t - CH.b); };
  var path = function (pts) { return pts.map(function (p, i) { return (i ? 'L' : 'M') + x(p.d).toFixed(1) + ' ' + y(p.v).toFixed(1); }).join(''); };
  var ticks = [hi - pad, (hi + lo) / 2, lo + pad].map(function (v) { return Math.round(v / 10) * 10; });
  var grid = ticks.map(function (v) {
    return '<line class="grid" x1="' + CH.l + '" x2="' + (CH.w - CH.r) + '" y1="' + y(v) + '" y2="' + y(v) + '"/>' +
      '<text class="axis" x="' + (CH.l - 8) + '" y="' + (y(v) + 4) + '" text-anchor="end">' + money0(v) + '</text>';
  }).join('');
  var zero = lo < 0 && hi > 0 ? '<line class="zero" x1="' + CH.l + '" x2="' + (CH.w - CH.r) + '" y1="' + y(0) + '" y2="' + y(0) + '"/>' : '';
  var days = [1, 10, 20, c.dim].map(function (d) { return '<text class="axis" x="' + x(d) + '" y="' + (CH.h - 6) + '" text-anchor="middle">' + d + '</text>'; }).join('');
  var lastReal = c.points[c.points.length - 1], end = c.projection[1];
  var marks = (c.today ? '<circle class="dot" cx="' + x(lastReal.d) + '" cy="' + y(lastReal.v) + '" r="5"/>' : '') +
    (end ? '<circle class="dot hollow" cx="' + x(end.d) + '" cy="' + y(end.v) + '" r="5"/>' : '');
  var data = c.points.map(function (p) { return [p.d, Math.round(p.v), 0]; }).concat(end ? [[end.d, Math.round(end.v), 1]] : []);
  return '<figure class="chart" data-points="' + esc(JSON.stringify(data)) + '" data-ym="' + S.ym + '">' +
    '<svg viewBox="0 0 ' + CH.w + ' ' + CH.h + '" role="img" aria-label="Solde du compte jour par jour' + (end ? ', puis projection jusqu\'à la fin du mois' : '') + '">' +
    grid + zero + days + '<path class="line" d="' + path(c.points) + '"/>' + (end ? '<path class="line proj" d="' + path(c.projection) + '"/>' : '') + marks +
    '<line class="cross" y1="' + CH.t + '" y2="' + (CH.h - CH.b) + '" hidden/><rect class="hit" x="' + CH.l + '" y="0" width="' + (CH.w - CH.l - CH.r) + '" height="' + CH.h + '"/></svg>' +
    '<figcaption>' + (c.today ? '<span class="k"><i class="sw"></i>solde réel</span>' : '') + (end ? '<span class="k"><i class="sw dash"></i>projection avec ce qui est à venir</span>' : '') +
    '</figcaption><div class="tip" hidden></div></figure>';
}
// Crosshair and tooltip: nearest day under the pointer.
document.addEventListener('pointermove', function (ev) {
  var fig = ev.target.closest && ev.target.closest('.chart');
  if (!fig) return;
  var svg = fig.querySelector('svg'), box = svg.getBoundingClientRect(), pts = JSON.parse(fig.dataset.points);
  var dim = Calc.daysIn(fig.dataset.ym), px = (ev.clientX - box.left) / box.width * CH.w;
  var d = Math.round((px - CH.l) / (CH.w - CH.l - CH.r) * (dim - 1) + 1);
  var p = pts.reduce(function (best, q) { return Math.abs(q[0] - d) < Math.abs(best[0] - d) ? q : best; }, pts[0]);
  var xpx = CH.l + (p[0] - 1) / Math.max(1, dim - 1) * (CH.w - CH.l - CH.r);
  var cross = fig.querySelector('.cross'), tip = fig.querySelector('.tip');
  cross.removeAttribute('hidden'); cross.setAttribute('x1', xpx); cross.setAttribute('x2', xpx);
  tip.hidden = false;
  tip.innerHTML = '<b>' + money0(p[1]) + '</b><span>' + (p[2] ? 'fin du mois prévue' : 'le ' + p[0] + ' ' + shortMonth(fig.dataset.ym)) + '</span>';
  tip.style.left = Math.min(box.width - 120, Math.max(0, xpx / CH.w * box.width - 60)) + 'px';
});
document.addEventListener('pointerleave', function (ev) {
  if (!ev.target.classList || !ev.target.classList.contains('chart')) return;
  ev.target.querySelector('.tip').hidden = true; ev.target.querySelector('.cross').setAttribute('hidden', '');
}, true);

// Sections of the month that fold; what is open is remembered on the device.
var ACC_DEFAULT = { curve: true, upcoming: true, left: true, plan: false, ops: true, trash: false, 'pocket-cats': true, 'pocket-ops': true };
function accState() {
  if (!S.acc) try { S.acc = JSON.parse(localStorage.getItem('budget-acc') || '{}'); } catch (e) { S.acc = {}; }
  return S.acc;
}
function acc(key, title, hint, body) {
  var open = key in accState() ? accState()[key] : ACC_DEFAULT[key];
  return '<details class="acc" data-acc="' + key + '"' + (open ? ' open' : '') + '><summary><span class="acc-t">' + esc(title) + '</span>' +
    '<span class="acc-h">' + esc(hint) + '</span>' + icon('next', 'chev') + '</summary><div class="acc-b">' + body + '</div></details>';
}
document.addEventListener('toggle', function (ev) {
  var d = ev.target;
  if (!d.dataset || !d.dataset.acc) return;
  accState()[d.dataset.acc] = d.open;
  try { localStorage.setItem('budget-acc', JSON.stringify(S.acc)); } catch (e) { /* this visit only */ }
}, true);

// Budgets of the month against what was spent, then what no budget covers.
function planBody(p) {
  var out = p.budgeted.length ? '<h3>Budgets</h3><ul class="bars">' + p.budgeted.map(function (r) {
    var over = r.actual > r.budget;
    return barHtml('plan:' + r.cat + '|' + r.sub, ico(r.cat, r.sub) + esc(r.label), r.actual, r.budget,
      { right: money0(r.actual) + ' <small>/ ' + money0(r.budget) + '</small>',
        below: over ? money0(r.actual - r.budget) + ' de dépassement' : 'reste ' + money0(r.budget - r.actual) }, lines(r.items), over);
  }).join('') + '</ul>' : '<p class="empty">Aucun budget pour ce mois : ajoute des lignes dans l\'onglet Budgets du Sheets.</p>';
  if (p.unbudgeted.length) {
    var max = p.unbudgeted[0].actual;
    out += '<h3>Hors budget</h3><ul class="bars">' + p.unbudgeted.map(function (r) {
      return barHtml('plan:' + r.cat, ico(r.cat) + esc(r.cat), r.actual, max, { right: money0(r.actual) }, lines(r.items));
    }).join('') + '</ul>';
  }
  return out;
}

function viewSavings() {
  return topbar('Épargne', '') + (savingsHtml() || '<p class="empty">Aucun onglet « Epargne … » dans le Sheets.</p>');
}

function tabLabel(ym) { return monthName(ym); }

// Real lines shown when a bar is unfolded.
function lines(items) {
  return items.map(function (e) { return { left: (e.date ? shortDate(e.date) + ' · ' : '') + e.label, right: money(e.amount) }; });
}
function totals(groups) {
  return groups.map(function (g) { return { left: g.key, right: money0(g.amount) }; });
}

function tile(label, value, sub, hero) {
  return '<div class="tile' + (hero ? ' hero' : '') + '"><small>' + esc(label) + '</small><b class="' + (value < 0 ? 'neg' : '') + '">' +
    money0(value) + '</b>' + (sub ? '<em>' + esc(sub) + '</em>' : '') + '</div>';
}

// ------------------------------------------------------------ planned vs spent
function barHtml(key, title, value, max, extra, subs, over) {
  var open = !!S.open[key];
  return '<li><button class="bar" data-action="toggle" data-key="' + esc(key) + '" aria-expanded="' + open + '"><span class="top"><b>' + title +
    (subs.length ? icon('next', 'chev') : '') + '</b><span>' + extra.right + '</span></span>' +
    '<span class="track"><span class="fill' + (over ? ' over' : '') + '" style="display:block;width:' + Math.max(0, Math.min(100, max > 0 ? value / max * 100 : 0)) + '%"></span></span>' +
    (extra.below ? '<span class="left' + (over ? ' over' : '') + (extra.cls ? ' ' + extra.cls : '') + '">' + extra.below + '</span>' : '') + '</button>' +
    (open && subs.length ? '<ul class="subs">' + subs.map(function (s) {
      return '<li><span>' + esc(s.left) + '</span><span>' + esc(s.right) + '</span></li>';
    }).join('') + '</ul>' : '') + '</li>';
}

// ------------------------------------------------------------ upcoming (the bold lines of the month)
function forecastRow(r) {
  var credit = r.credit > 0;
  return '<li class="row fc" data-action="edit-fc" data-id="' + esc(r.id) + '" role="button" tabindex="0"><span class="emo">' + emojiOf(r.cat, r.sub) +
    '</span><span class="txt"><b>' + esc(r.label) + '</b><small>' +
    esc(r.sub || r.cat) + ' · ' + money(credit ? r.credit : r.debit) + (credit ? ' à recevoir' : '') + (multi() && r.account ? ' · ' + esc(r.account) : '') + '</small></span>' +
    '<button type="button" class="pill passbtn" data-action="passed" data-id="' + esc(r.id) + '">C\'est passé</button></li>';
}

function openPassed(id) {
  var r = Calc.month(S.data, S.ym, allAccounts()).forecasts.filter(function (x) { return x.id === id; })[0];
  if (!r) return;
  var date = S.ym === today().slice(0, 7) ? today() : S.ym + '-01';
  openSheet('C\'est passé', '<div class="confirm"><p><b>' + esc(r.label) + '</b> devient une opération du mois, au montant réellement passé.</p>' +
    '<div class="mform two-f"><label class="mf"><span>Montant</span><span class="unit"><input id="ps-amount" inputmode="decimal" autocomplete="off" value="' +
    String(r.credit || r.debit).replace('.', ',') + '"><em>€</em></span></label>' +
    '<label class="mf"><span>Date</span><span class="unit"><input id="ps-date" type="date" value="' + date + '"></span></label></div>' +
    '<div class="actions"><button type="button" class="btn primary" data-action="passed-yes" data-id="' + esc(id) + '">Valider</button>' +
    '<button type="button" class="btn" data-action="close-sheet">Annuler</button></div></div>');
}

// ------------------------------------------------------------ bank connection (read only): same check as the CSV export
// Each sign-in at a bank lasts a few months: a week before its end (or once it is over), the app asks to renew it.
function bankHtml() {
  var b = S.data.bank;
  if (!b || !b.configured) return '';
  var now = new Date().toISOString(), soon = new Date(Date.now() + 7 * 864e5).toISOString();
  var renew = (b.sessions || []).filter(function (s) { return s.until < soon; }).map(function (s) {
    return '<div class="note warn"><span>' + esc(s.label) + ' : ' + (s.until < now ? 'l\'accès a expiré' : 'l\'accès se termine le ' + shortDate(s.until.slice(0, 10)).replace(/\.$/, '')) +
      '. Reconnecte-la pour continuer à récupérer ses opérations.</span><div class="actions end"><button type="button" class="btn small primary" data-action="bank-connect-go" data-bank="' +
      esc(s.bank) + '">Reconnecter</button></div></div>';
  }).join('');
  var other = '<button type="button" class="btn importbtn" data-action="bank-connect">' + icon('plus') + 'Connecter une banque</button>';
  if (b.until > now) return renew + '<button type="button" class="btn importbtn" data-action="bank-fetch">' + icon('download') +
    'Récupérer depuis la banque</button><p class="hint">' + (b.sessions || []).filter(function (s) { return s.until > now; }).map(function (s) {
      return esc(s.label) + ' jusqu\'au ' + shortDate(s.until.slice(0, 10)).replace(/\.$/, '');
    }).join(' · ') +
    (b.calls ? ' · ' + b.calls + ' consultation' + (b.calls > 1 ? 's' : '') + ' depuis l\'appli ces dernières 24 h (la banque en accepte environ 4)' : '') + '.</p>' + other;
  return renew + (renew ? '' : other);
}
function openBankChoice() {
  openSheet('Connecter une banque', '<div class="confirm"><p>La banque te demande de te connecter puis te renvoie vers l\'appli. Seuls les comptes courants sont lus.</p>' +
    '<div class="actions">' + [['poste', 'La Banque Postale'], ['bourso', 'BoursoBank']].map(function (b) {
      return '<button type="button" class="btn" data-action="bank-connect-go" data-bank="' + b[0] + '">' + b[1] + '</button>';
    }).join('') + '</div></div>');
}

// ------------------------------------------------------------ bank export: what is there, what went through, what is missing
// La Banque Postale writes Windows-1252, BoursoBank UTF-8. With several accounts, the app asks whose export it is.
function readBankFile(file) {
  file.arrayBuffer().then(function (buf) {
    var text;
    try { text = new TextDecoder('utf-8', { fatal: true }).decode(buf); } catch (e) { text = new TextDecoder('windows-1252').decode(buf); }
    if (!Bank.parse(text).length) throw new Error('Ce fichier ne ressemble pas à un export CSV de La Banque Postale ou de BoursoBank.');
    if (!multi()) return importFile(text, '');
    S.csv = text;
    openSheet('Relevé de quel compte ?', '<div class="pills">' + accounts().filter(function (a) { return a.type !== 'À régler'; }).map(function (a) {
      return '<button type="button" class="pill" data-action="csv-account" data-name="' + esc(a.name) + '">' + esc(a.name) + '</button>';
    }).join('') + '</div>');
  }).catch(fail);
}
function importFile(text, account) {
  showDiff(Bank.reconcile(S.data, Bank.parse(text, account)), 'Relevé' + (account ? ' · ' + account : ' de la banque'));
}

// The bank against the Sheets, as a page: lines that differ, missing lines, forecasts passed or still waiting.
function showDiff(r, title, errors) {
  S.imp = r; S.impTitle = title; r.errors = errors || [];
  S.back = S.tab === 'bank' ? S.back : S.tab; S.tab = 'bank';
  render(); window.scrollTo(0, 0);
}
function viewBank() {
  var r = S.imp, money2 = function (a) { return a < 0 ? '+' + money(-a) : money(a); };
  var catOptions = function (cat, sub) {
    return S.data.categories.map(function (c) {
      var v = c.cat + '|' + c.sub;
      return '<option value="' + esc(v) + '"' + (c.cat === cat && c.sub === sub ? ' selected' : '') + '>' + esc(c.cat + ' · ' + c.sub) + '</option>';
    }).join('');
  };
  var line = function (kind, i, name, detail, extra, on) {
    return '<li class="imp"><label class="impcheck"><input type="checkbox" data-imp="' + kind + ':' + i + '"' + (on ? ' checked' : '') + '>' +
      '<span class="txt"><b>' + esc(name) + '</b><small>' + detail + '</small></span></label>' + (extra || '') + '</li>';
  };
  var section = function (title, hint, items) {
    return items ? '<section class="diff"><h2>' + title + ' <span>' + hint + '</span></h2><ul class="implist">' + items + '</ul></section>' : '';
  };
  var out = topbar(S.impTitle, '<button type="button" class="iconbtn" data-action="bank-close" aria-label="Fermer">' + icon('close') + '</button>');
  if (r.errors.length) out += '<div class="note warn"><span>Pas pu lire ' + (r.errors.length > 1 ? 'ces comptes' : 'ce compte') + ' : les autres sont là.</span><ul>' +
    r.errors.map(function (e) { return '<li><b>' + esc(e.account) + '</b> · ' + esc(e.message) + '</li>'; }).join('') + '</ul></div>';
  var where = function (x) { return multi() && x.account ? ' · ' + esc(x.account) : ''; };
  out += '<p class="hint">' + r.known.length + ' identique' + (r.known.length > 1 ? 's' : '') + ' · ' + r.differs.length + ' à vérifier · ' +
    r.missing.length + ' manquante' + (r.missing.length > 1 ? 's' : '') + (r.shift.length ? ' · ' + r.shift.length + ' à déplacer' : '') +
    (r.skipped ? ' · ' + r.skipped + ' hors du mois laissée' + (r.skipped > 1 ? 's' : '') + ' de côté' : '') + '</p>';
  // Probably one operation typed differently (same name, or only a close amount): the app asks, and does nothing without an answer.
  out += section('Peut-être la même opération', 'à toi de dire', r.differs.map(function (x, i) {
    var w = x.row, amt = w.debit - w.credit;
    if (x.choice === undefined) x.choice = x.sure ? 'same' : '';
    var s = Calc.suggest(S.data, x.op.merchant.replace(/\./g, '')) || { cat: 'Divers', sub: 'À classer' };
    return '<li class="imp dup"><span class="txt"><b>' + esc(w.label) + '</b><small>Sheets : ' + money2(amt) + ' le ' + shortDate(w.date) + where(x.op) +
      '<br>Banque : <b>' + money2(x.op.amount) + '</b> le ' + shortDate(x.date) + ' · ' + esc(x.op.merchant) + '</small>' +
      '<small class="impnote">' + (x.why === 'amount' ? 'Montant presque identique, à quelques jours près.' : 'Même nom, montant ou date différents.') + '</small></span>' +
      '<div class="seg wide">' + [['same', 'Même opération'], ['new', 'Deux opérations']].map(function (c) {
        return '<button type="button" data-action="dup-choice" data-i="' + i + '" data-choice="' + c[0] + '" aria-pressed="' + (x.choice === c[0]) + '">' + c[1] + '</button>';
      }).join('') + '</div><div class="dupnew"' + (x.choice === 'new' ? '' : ' hidden') + '>' +
      '<input class="input implabel" data-duplabel="' + i + '" value="' + esc(x.op.merchant) + '" aria-label="Libellé" autocomplete="off">' +
      '<select class="input impcat" data-dupcat="' + i + '" aria-label="Catégorie">' + catOptions(s.cat, s.sub) + '</select></div></li>';
  }).join('')) + (r.differs.length ? '<p class="hint">Même opération : la ligne du Sheets prend le montant et la date de la banque. Deux opérations : ' +
    'la ligne de la banque est ajoutée. Sans choix, rien ne change.</p>' : '');
  // The bank's date rules: a line typed in the month of the purchase, booked the month after, moves to the bank's month.
  out += section('Passées un autre mois', 'à déplacer', r.shift.map(function (x, i) {
    var w = x.row;
    return line('shift', i, w.label, 'Saisie le ' + shortDate(w.date) + ' · ' + money2(w.debit - w.credit) + '<br>Passée en banque le <b>' + shortDate(x.date) + '</b>', '', true);
  }).join('')) + (r.shift.length ? '<p class="hint">Cochée, la ligne part dans le mois où la banque l\'a comptée, à la date de la banque. Elle garde sa mention « CB du… ».</p>' : '');
  // Grouped by account, in the order of the Comptes tab.
  var order = accounts().map(function (a) { return a.name; });
  var missing = r.missing.map(function (m, i) { return [m, i]; }).sort(function (a, b) { return order.indexOf(a[0].op.account) - order.indexOf(b[0].op.account) || a[1] - b[1]; });
  out += section('Opérations manquantes', 'à ajouter', missing.map(function (x) {
    var m = x[0], i = x[1];
    return line('add', i, m.op.merchant, shortDate(m.date) + ' · ' + money2(m.op.amount) + where(m.op) +
      (m.who && m.who[0] !== S.data.people[0] ? ' · pour ' + esc(m.who.join(', ')) : ''),
      '<input class="input implabel" data-implabel="' + i + '" value="' + esc(m.op.merchant) + '" aria-label="Libellé" autocomplete="off">' +
      '<select class="input impcat" data-impcat="' + i + '" aria-label="Catégorie">' + catOptions(m.cat, m.sub) + '</select>', true);
  }).join(''));
  var waiting = r.waiting.map(function (f) {
    return '<li class="imp waiting"><span class="txt"><b>' + esc(f.label) + '</b><small>Pas encore passée · ' + money2(f.debit - f.credit) + '</small></span></li>';
  }).join('');
  out += section('À venir', r.toPass.length + ' passée' + (r.toPass.length > 1 ? 's' : '') + ' · ' + r.waiting.length + ' pas encore', r.toPass.map(function (p, i) {
    return line('pass', i, p.forecast.label, 'Passée le ' + shortDate(p.date) + ' · ' + money2(p.op.amount) +
      (Math.abs(p.op.amount) !== (p.forecast.debit || p.forecast.credit) ? ' (prévu ' + money(p.forecast.debit || p.forecast.credit) + ')' : ''), '', true);
  }).join('') + waiting);
  if (r.known.length) out += '<details class="acc"><summary><span class="acc-t">Identiques</span><span class="acc-h">' + r.known.length + ' déjà dans le Sheets</span>' +
    icon('next', 'chev') + '</summary><div class="acc-b"><div class="well">' + r.known.map(function (k) { return rowHtml(Object.assign({}, k.row, { amount: k.row.debit - k.row.credit }), true); }).join('') +
    '</div></div></details>';
  if (r.orphans.length) out += '<details class="acc"><summary><span class="acc-t">Dans le Sheets, pas à la banque</span><span class="acc-h">' + r.orphans.length +
    ' ligne' + (r.orphans.length > 1 ? 's' : '') + '</span>' + icon('next', 'chev') + '</summary><div class="acc-b"><p class="hint">Un chèque pas encore encaissé, ' +
    'un paiement pas encore débité… ou une ligne saisie en double, à supprimer depuis l\'écran Mois.</p><ul class="well">' + r.orphans.map(function (o) {
      return '<li class="kv"><span>' + esc(o.label) + ' <small>' + shortDate(o.date) + '</small></span><b class="num">' + money2(o.debit - o.credit) + '</b></li>';
    }).join('') + '</ul></div></details>';
  var n = r.differs.length + r.missing.length + r.toPass.length + r.shift.length;
  return out + '<div class="actions">' + (n ? '<button type="button" class="btn primary" data-action="import-yes">Mettre à jour le Sheets</button>' : '<p class="empty">Tout est à jour.</p>') +
    '<button type="button" class="btn" data-action="bank-close">Fermer</button></div>';
}

function importActions() {
  var r = S.imp, out = [];
  var cbOf = function (op) { return 'CB du ' + op.date.slice(8) + '/' + op.date.slice(5, 7); };
  // "Peut-être la même opération": the same one takes the bank's amount and date (it keeps its id), a second one is added.
  r.differs.forEach(function (x, i) {
    var w = x.row;
    if (x.choice === 'same') out.push({ type: 'fix', expense: { id: w.id, date: x.date, amount: x.op.amount, cat: w.cat, sub: w.sub, label: w.label, who: w.who,
      means: /^CB/.test(w.means) ? cbOf(x.op) : w.means, ref: x.op.ref || undefined } });
    else if (x.choice === 'new') {
      var dc = $('[data-dupcat="' + i + '"]').value.split('|');
      out.push({ type: 'add', expense: { date: x.date, amount: x.op.amount, cat: dc[0], sub: dc[1],
        label: $('[data-duplabel="' + i + '"]').value.trim() || x.op.merchant, who: [S.data.people[0]], means: x.op.card ? cbOf(x.op) : '',
        account: x.op.account || undefined, ref: x.op.ref || undefined } });
    }
  });
  document.querySelectorAll('[data-imp]').forEach(function (box) {
    if (!box.checked) return;
    var k = box.dataset.imp.split(':'), i = +k[1];
    if (k[0] === 'pass') {
      var p = r.toPass[i];
      out.push({ type: 'pass', id: p.forecast.id, amount: Math.abs(p.op.amount), date: p.date, ref: p.op.ref || undefined });
    } else if (k[0] === 'shift') {
      // Same line, same amount: only its date (and so its month) follows the bank.
      var sx = r.shift[i], sw = sx.row;
      out.push({ type: 'fix', expense: { id: sw.id, date: sx.date, amount: sw.debit - sw.credit, cat: sw.cat, sub: sw.sub, label: sw.label, who: sw.who, means: sw.means } });
    } else {
      var m = r.missing[i], cs = $('[data-impcat="' + i + '"]').value.split('|');
      out.push({ type: 'add', expense: { date: m.date, amount: m.op.amount, cat: cs[0], sub: cs[1],
        label: $('[data-implabel="' + i + '"]').value.trim() || m.op.merchant, who: m.who || [S.data.people[0]],
        means: m.op.card ? 'CB du ' + m.op.date.slice(8) + '/' + m.op.date.slice(5, 7) : '', account: m.op.account || undefined, ref: m.op.ref || undefined } });
    }
  });
  return out;
}

document.addEventListener('change', function (ev) {
  if (ev.target.id === 'bankfile' && ev.target.files[0]) { readBankFile(ev.target.files[0]); ev.target.value = ''; }
});

// ------------------------------------------------------------ analyses: where the money goes, where it could go less
function viewInsights() {
  var ym = S.ym, out = topbar('Analyses');
  if (!S.data.months.some(function (m) { return m.ym === ym; })) return out + '<p class="empty">Pas d\'onglet « ' + esc(monthName(ym)) + ' » dans le Sheets.</p>';
  out += '<section class="card"><h2>Bilan du mois</h2><ul class="facts">' + Insights.summary(S.data, ym).map(function (t) {
    return '<li>' + esc(t) + '</li>';
  }).join('') + '</ul></section>';

  var cmp = Insights.compare(S.data, ym).filter(function (c) { return Math.max(c.now, c.avg) >= 10; });
  out += '<section class="card"><div class="head"><h2>Par rapport à d\'habitude</h2><span class="hint">moyenne des 3 mois précédents</span></div>' +
    '<ul class="cmp">' + cmp.map(function (c) {
      var key = 'cmp:' + c.cat, open = !!S.open[key];
      var subs = c.subs.filter(function (x) { return Math.max(x.now, x.avg) >= 1; });
      return '<li><button type="button" class="cmprow" data-action="toggle" data-key="' + esc(key) + '" aria-expanded="' + open + '">' +
        '<span class="c-name">' + ico(c.cat) + esc(c.cat) + (subs.length ? icon('next', 'chev') : '') + '</span><span class="c-now num">' + money0(c.now) + '</span>' +
        deltaHtml(c.delta) + '<small class="c-avg">d\'habitude ' + money0(c.avg) + '</small></button>' +
        (open && subs.length ? '<ul class="cmpsubs">' + subs.map(function (x) {
          return '<li><span>' + esc(x.sub || '—') + '</span><span class="num">' + money0(x.now) + '</span>' + deltaHtml(x.delta) + '</li>';
        }).join('') + '</ul>' : '') + '</li>';
    }).join('') + '</ul></section>';

  var r = Insights.recurring(S.data, ym);
  out += '<section class="card"><div class="head"><h2>Abonnements et prélèvements</h2><span class="hint">' + money0(r.totalYearly) + ' par an, ' +
    money0(r.totalYearly / 12) + ' par mois</span></div>';
  r.groups.forEach(function (g) {
    out += '<p class="lead">' + g.names.length + ' abonnements ' + esc(g.sub.toLowerCase()) + ' (' + esc(g.names.join(', ')) + ') : <b>' + money0(g.yearly) + ' par an</b>.</p>';
  });
  r.priceChanges.forEach(function (p) {
    out += '<p class="lead">' + esc(p.name) + ' est passé de ' + money(p.from) + ' à ' + money(p.to) + '.</p>';
  });
  out += '<ul class="bars">' + r.items.map(function (i) {
    return '<li class="kv"><span>' + ico(i.cat, i.sub) + esc(i.name) + (i.times !== 12 ? ' <small>' + i.times + ' fois par an</small>' : '') + '</span>' +
      '<span class="num">' + money0(i.yearly) + ' <small>/ an</small></span></li>';
  }).join('') + '</ul>';
  if (r.fees.total > 0) {
    out += '<p class="lead">Frais bancaires sur 12 mois : <b>' + money0(r.fees.total) + '</b>' +
      (r.fees.avoidable > 0 ? ', dont ' + money0(r.fees.avoidable) + ' évitables (intérêts de découvert, commissions)' : '') + '.</p>';
  }
  out += '</section>';

  var small = Insights.smallRepeated(S.data, ym);
  out += '<section class="card"><div class="head"><h2>Petites dépenses qui reviennent</h2><span class="hint">achats de moins de 30 €, sur 3 mois</span></div>' +
    (small.length ? '<ul class="bars">' + small.map(function (x) {
      return '<li class="kv"><span>' + ico(x.cat, x.sub) + esc(x.label) + ' <small>' + x.count + ' fois</small></span>' +
        '<span class="num">' + money0(x.perMonth) + ' <small>/ mois</small> · ' + money0(x.yearly) + ' <small>/ an</small></span></li>';
    }).join('') + '</ul>' : '<p class="empty">Rien qui revienne souvent.</p>') + '</section>';
  return out;
}

function deltaHtml(delta) {
  var up = delta > 0.5, down = delta < -0.5;
  return '<span class="c-delta num ' + (up ? 'up' : down ? 'down' : '') + '">' + (up ? '+' : down ? '−' : '') + money0(Math.abs(delta)) + '</span>';
}

// Savings tabs kept by hand: what each person has, puts aside every month, and what it is for.
function savingsHtml() {
  var sv = S.data.savings || [];
  if (!sv.length) return '';
  var total = sv.reduce(function (s, p) { return s + p.total; }, 0), monthly = sv.reduce(function (s, p) { return s + p.monthlyTotal; }, 0);
  return '<section class="card"><div class="head"><h2>Épargne</h2><span class="hint">' + money0(total) + ' en tout' +
    (monthly ? ' · ' + money0(monthly) + ' mis de côté par mois' : '') + '</span></div>' +
    (monthly ? '<p class="lead">Au même rythme, l\'épargne atteindra <b>' + money0(total + monthly * 12) + '</b> dans un an.</p>' : '') +
    '<div class="savings">' + sv.map(function (p) {
      return '<div class="saver"><div class="saver-head"><b>' + esc(p.who) + '</b><span class="num">' + money0(p.total) + '</span></div>' +
        '<ul>' + p.accounts.map(function (a) { return '<li><span>' + esc(a.name) + '</span><span class="num">' + money(a.amount) + '</span></li>'; }).join('') + '</ul>' +
        (p.monthlyTotal ? '<small>+ ' + money0(p.monthlyTotal) + ' par mois (' + p.monthly.filter(function (m) { return m.amount; }).map(function (m) {
          return esc(m.name) + ' ' + money0(m.amount); }).join(', ') + ')</small>' : '<small>Pas de versement mensuel</small>') +
        (p.goals.length ? '<div class="goals">' + p.goals.map(function (g) {
          return '<span class="pill static">' + esc(g.label) + ' · ' + money0(g.amount) + '</span>'; }).join('') + '</div>' : '') + '</div>';
    }).join('') + '</div></section>';
}

// Dashboard filters in a sheet: one tap per choice, applied at once behind it.
function openFilters() {
  var d = S.dash, chips = function (key, all, items) {
    return '<div class="pills">' + [['', all]].concat(items.map(function (x) { return [x, x]; })).map(function (x) {
      return '<button type="button" class="pill" data-action="set-filter" data-key="' + key + '" data-value="' + esc(x[0]) + '" aria-pressed="' + (d[key] === x[0]) + '">' + esc(x[1]) + '</button>';
    }).join('') + '</div>';
  };
  var body = '<div class="confirm"><h3>Pour qui</h3>' + chips('person', 'Tout le monde', S.data.people) +
    '<h3>Catégorie</h3>' + chips('cat', 'Toutes', Calc.catOrder(S.data).filter(function (c) { return c !== 'Revenus'; })) +
    '<div class="actions"><button type="button" class="btn primary" data-action="close-sheet">Voir le résultat</button></div></div>';
  if (sheetEl.open) { sheetEl.querySelector('.sheet-body').innerHTML = body; return; }
  openSheet('Filtres', body);
}

// ------------------------------------------------------------ dashboard
function periodLabel(kind, anchor) {
  if (kind === 'year') return anchor.slice(0, 4);
  if (kind === 'quarter') return 'T' + Math.ceil(+anchor.slice(5) / 3) + ' ' + anchor.slice(0, 4);
  return monthName(anchor);
}

// Synthèse has three views: where the money goes on average (the default), the budget plan against the month shown,
// and one period in detail.
function dashView() {
  if (!S.dashView) { try { S.dashView = localStorage.getItem('budget-dashview') || 'where'; } catch (e) { S.dashView = 'where'; } }
  return S.dashView;
}
function dashTabs() {
  return '<div class="seg wide">' + [['where', 'Moyenne'], ['budget', 'Budget'], ['period', 'Période']].map(function (k) {
    return '<button type="button" data-action="dash-view" data-view="' + k[0] + '" aria-pressed="' + (dashView() === k[0]) + '">' + k[1] + '</button>';
  }).join('') + '</div>';
}

// Five postes on average per month; a poste unfolds right under its row into its lines, a line into its months and
// biggest payees. Below, the same postes month by month.
function viewWhere() {
  var w = Calc.where(S.data, today()), st = S.wh = S.wh || { open: null, line: null };
  if (!w.months.length) return '<p class="empty">Aucun mois à analyser pour l\'instant.</p>';
  var label = function (m) { return cap(shortMonth(m.ym)) + (m.partial ? '*' : ''); };
  var row = function (action, key, name, a, max, on, inner) {
    return '<div class="wh-row' + (on ? ' sel' : '') + '"><button type="button" data-action="' + action + '" data-key="' + esc(key) + '" aria-expanded="' + on + '">' +
      '<span class="wh-name">' + esc(name) + '</span><span class="wh-track"><i style="width:' + Math.max(0, Math.min(100, a / max * 100)).toFixed(1) + '%"></i></span>' +
      '<span class="wh-amt' + (a < 0 ? ' neg' : '') + '">' + money0(a) + ' <small>/ mois</small></span>' + icon('next', 'chev') + '</button>' + (on ? inner() : '') + '</div>';
  };
  var detail = function (g) {
    var max = Math.max.apply(null, g.subs.map(function (x) { return x.avg; }).concat([1]));
    return '<div class="wh-sub"><p>' + esc(g.desc) + '</p>' + g.subs.map(function (x) {
      return row('wh-line', x.name, x.name, x.avg, max, st.line === x.name, function () {
        return '<div class="wh-more"><div class="wh-grid">' + w.months.map(function (m, i) {
          return '<div' + (m.partial ? ' class="part"' : '') + '><span>' + label(m) + '</span>' + money0(x.values[i]) + '</div>';
        }).join('') + '</div><h3>Les plus gros postes</h3><ul>' + x.top.map(function (t) {
          return '<li><span>' + esc(t[0]) + ' <small>' + t[2] + ' fois</small></span><b>' + money0(t[1]) + '</b></li>';
        }).join('') + '</ul></div>';
      });
    }).join('') + '</div>';
  };
  var gap = w.incomeAvg - w.totalAvg, n = w.fullCount;
  var out = '<h2>Où part l\'argent</h2><div class="tiles"><div class="tile hero"><small>Dépenses par mois</small><b>' + money0(w.totalAvg) + '</b><em>en moyenne sur ' + n + ' mois</em></div>' +
    '<div class="tile"><small>Revenus par mois</small><b>' + money0(w.incomeAvg) + '</b></div>' +
    '<div class="tile' + (gap < 0 ? ' short' : '') + '"><small>Écart</small><b class="' + (gap < 0 ? 'neg' : '') + '">' + money0(gap) + '</b></div></div>';
  var max = Math.max.apply(null, w.groups.map(function (g) { return g.avg; }).concat([1]));
  out += '<div class="wh">' + w.groups.map(function (g) {
    return row('wh-poste', g.key, g.name, g.avg, max, st.open === g.key, function () { return detail(g); });
  }).join('') + '<div class="wh-row tot"><b>Total</b><span class="wh-amt">' + money0(w.totalAvg) + ' <small>/ mois</small></span></div></div>' +
    '<p class="hint">Touche un poste pour le déplier, puis une ligne pour voir ses mois et ses plus gros achats.</p>';
  var cellMax = Math.max.apply(null, w.groups.map(function (g) { return Math.max.apply(null, g.values.concat([g.avg])); }).concat([1]));
  var cell = function (g, v) {
    return '<td class="v' + (st.open === g.key ? ' on' : '') + '" style="--w:' + Math.max(0, Math.min(100, v / cellMax * 100)).toFixed(1) + '%">' + money0(v) + '</td>';
  };
  out += '<h2>Mois par mois</h2><div class="wh-scroll"><table><thead><tr><th>Mois</th>' + w.groups.map(function (g) {
    return '<th' + (st.open === g.key ? ' class="on"' : '') + '><button type="button" data-action="wh-poste" data-key="' + g.key + '">' + esc(g.name) + '</button></th>';
  }).join('') + '<th>Total</th></tr></thead><tbody>' + w.months.map(function (m, i) {
    return '<tr' + (m.partial ? ' class="part"' : '') + '><td>' + label(m) + '</td>' + w.groups.map(function (g) { return cell(g, g.values[i]); }).join('') +
      '<td>' + money0(w.total[i]) + '</td></tr>';
  }).join('') + '<tr class="avg"><td>Moyenne</td>' + w.groups.map(function (g) { return cell(g, g.avg); }).join('') + '<td>' + money0(w.totalAvg) + '</td></tr></tbody></table></div>' +
    '<p class="hint">* Mois en cours : il s\'affiche mais ne compte pas dans la moyenne. Le classement suit les catégories du Sheets.</p>';
  return out;
}

// The plan of the "Plan" tab against the month shown: each poste unfolds into its lines; below, what no line covers
// and the transfers planned for pay day.
function viewBudget() {
  var b = Calc.budget(S.data, S.ym), st = S.bg = S.bg || { open: null };
  if (!b.postes.length && !b.transfers.length) return '<p class="empty">Pas encore de plan de budget : il se remplit dans l\'onglet « Plan » du Sheets ' +
    '(Type, Poste, Ligne, Montant, Catégories).</p>';
  var row = function (name, actual, budget, key, inner) {
    var over = actual > budget + 0.005, on = key && st.open === key, w = budget > 0 ? Math.max(0, Math.min(100, actual / budget * 100)) : (actual > 0 ? 100 : 0);
    var head = '<span class="wh-name">' + esc(name) + '</span><span class="wh-track' + (over ? ' over' : '') + '"><i style="width:' + w.toFixed(1) + '%"></i></span>' +
      '<span class="wh-amt' + (over ? ' neg' : '') + '">' + money0(actual) + ' <small>/ ' + money0(budget) + '</small></span>';
    return '<div class="wh-row' + (on ? ' sel' : '') + '">' + (key
      ? '<button type="button" data-action="bg-poste" data-key="' + esc(key) + '" aria-expanded="' + !!on + '">' + head + icon('next', 'chev') + '</button>' + (on ? inner() : '')
      : '<div class="wh-line">' + head + '</div>') + '</div>';
  };
  var left = b.budget - b.actual;
  var out = '<div class="tiles"><div class="tile hero"><small>Budget ' + (/^[aeiouyéèh]/i.test(monthName(S.ym)) ? 'd\'' : 'de ') + esc(monthName(S.ym).toLowerCase()) + '</small><b>' + money0(b.budget) + '</b><em>hors virements</em></div>' +
    '<div class="tile"><small>Dépensé</small><b>' + money0(b.actual) + '</b></div>' +
    '<div class="tile' + (left < 0 ? ' short' : '') + '"><small>' + (left < 0 ? 'Dépassement' : 'Reste') + '</small><b class="' + (left < 0 ? 'neg' : '') + '">' + money0(Math.abs(left)) + '</b></div></div>';
  out += '<div class="wh">' + b.postes.map(function (p) {
    return row(p.name, p.actual, p.budget, p.name, function () {
      return '<div class="wh-sub">' + p.lines.map(function (l) { return row(l.name, l.actual, l.budget); }).join('') + '</div>';
    });
  }).join('') + '<div class="wh-row tot"><b>Total</b><span class="wh-amt' + (left < 0 ? ' neg' : '') + '">' + money0(b.actual) + ' <small>/ ' + money0(b.budget) + '</small></span></div></div>' +
    '<p class="hint">Dépensé / budget. Touche un poste pour voir ses lignes. Les montants se changent dans l\'onglet « Plan » du Sheets.</p>';
  if (b.off.length) out += '<h2>Hors budget</h2><ul class="well">' + b.off.map(function (o) {
    return '<li class="kv"><span>' + esc(o.name) + '</span><b class="num">' + money0(o.actual) + '</b></li>';
  }).join('') + '</ul><p class="hint">Dépenses du mois qu\'aucune ligne du plan ne couvre.</p>';
  if (b.transfers.length) out += '<h2>Virements le jour de la paie</h2><ul class="well">' + b.transfers.map(function (t) {
    return '<li class="kv"><span>' + esc(t.name) + '</span><b class="num">' + money0(t.amount) + '</b></li>';
  }).join('') + '<li class="kv"><b>Total mis de côté</b><b class="num">' + money0(b.transferTotal) + '</b></li></ul>' +
    '<p class="hint">Budget et virements font ' + money0(b.total) + ' par mois : c\'est ce que le plan suppose comme salaires.</p>';
  return out;
}

function viewDash() {
  if (dashView() === 'where') return topbar('Synthèse') + dashTabs() + viewWhere();
  if (dashView() === 'budget') return topbar('Synthèse') + dashTabs() + viewBudget();
  var d = S.dash, months = Calc.periodMonths(d.kind, S.ym);
  var res = Calc.dashboard(S.data, months, d);
  var opt = function (v, label, sel) { return '<option value="' + esc(v) + '"' + (v === sel ? ' selected' : '') + '>' + esc(label) + '</option>'; };
  var active = (d.person ? 1 : 0) + (d.cat ? 1 : 0);
  var out = topbar('Synthèse') + dashTabs() + '<div class="toolbar"><div class="seg">' + [['month', 'Mois'], ['quarter', 'Trimestre'], ['year', 'Année']].map(function (k) {
      return '<button data-action="dash-kind" data-kind="' + k[0] + '" aria-pressed="' + (d.kind === k[0]) + '">' + k[1] + '</button>';
    }).join('') + '</div><button type="button" class="pill filterbtn' + (active ? ' on' : '') + '" data-action="filters">' + icon('filter') +
    (active ? [d.person, d.cat].filter(Boolean).join(' · ') : 'Filtres') + '</button></div>';

  // Same filters, period of the same length just before: what went up, what went down.
  var prevAnchor = Calc.addMonths(S.ym, -months.length), prev = Calc.periodMonths(d.kind, prevAnchor);
  // A period still running is compared with the previous one at the same point (same number of days in).
  var running = months.indexOf(today().slice(0, 7)) >= 0, upTo = null;
  if (running) {
    var into = Math.round((asDate(today()) - asDate(months[0] + '-01')) / 864e5);
    var cut = asDate(prev[0] + '-01'); cut.setDate(cut.getDate() + into);
    upTo = { now: today(), before: cut.getFullYear() + '-' + ('0' + (cut.getMonth() + 1)).slice(-2) + '-' + ('0' + cut.getDate()).slice(-2) };
  }
  var mv = Insights.movers(S.data, months, prev, d, upTo), prevName = periodLabel(d.kind, prevAnchor);
  var vs = 'par rapport à ' + prevName.toLowerCase() + (running ? ' à la même date' : '');
  var change = mv.total.now - mv.total.before;
  var byCatDelta = {};
  mv.byCat.forEach(function (r) { byCatDelta[r.cat] = r.delta; });
  out += '<div class="tiles">' +
    tile('Dépensé', res.total, months.length > 1 ? 'soit ' + money0(res.total / months.length) + ' par mois' : periodLabel(d.kind, S.ym), true) +
    '<div class="tile"><small>Écart</small><b class="num ' + (change > 0.5 ? 'up' : change < -0.5 ? 'down' : '') + '">' + (change > 0.5 ? '+' : change < -0.5 ? '−' : '') +
      money0(Math.abs(change)) + '</b><em>' + esc(vs) + ' (' + money0(mv.total.before) + ')</em></div></div>' +
    '<p class="hint">Dépensé = toutes les sorties, prélèvements compris, moins les remboursements. Les salaires et les virements entre vos comptes n\'y sont pas.</p>';
  if (mv.up.length || mv.down.length) {
    // Diverging bars around zero: more spent to the right (red), less to the left (violet), the value written beside.
    var rows = mv.up.slice(0, 5).concat(mv.down.slice(0, 5));
    var big = Math.max.apply(null, rows.map(function (r) { return Math.abs(r.delta); }));
    out += '<section class="card"><div class="head"><h2>Ce qui a bougé</h2><span class="hint">' + esc(vs) + '</span></div><ul class="diverge">' +
      rows.map(function (r) {
        var up = r.delta > 0, w = Math.max(2, Math.abs(r.delta) / big * 100);
        return '<li title="' + esc(r.cat + ' : ' + money0(r.avg) + ' → ' + money0(r.now)) + '"><span class="dv-name">' + ico(r.cat) + esc(r.cat) + '</span>' +
          '<span class="dv-track"><span class="dv-half left">' + (up ? '' : '<i class="dv-bar down" style="width:' + w + '%"></i>') + '</span>' +
          '<span class="dv-half right">' + (up ? '<i class="dv-bar up" style="width:' + w + '%"></i>' : '') + '</span></span>' +
          '<b class="num ' + (up ? 'up' : 'down') + '">' + (up ? '+' : '−') + money0(Math.abs(r.delta)) + '</b>' +
          '<small>' + money0(r.avg) + ' → ' + money0(r.now) + '</small></li>';
      }).join('') + '</ul><p class="legendline"><span class="k"><i class="sw down"></i>moins dépensé</span><span class="k"><i class="sw up"></i>plus dépensé</span></p></section>';
  }

  var maxCat = res.byCat.length ? res.byCat[0].amount : 0;
  out += '<section class="card"><h2>' + (d.cat ? esc(d.cat) + ' : sous-catégories' : 'Par catégorie') + '</h2>' + (res.byCat.length ? '<ul class="bars">' +
    (d.cat ? (res.byCat[0] ? res.byCat[0].subs : []).map(function (s, i, all) {
      return barHtml('dsub:' + s.key, esc(s.key), s.amount, all[0].amount, { right: money0(s.amount) + pct(s.amount, res.total) }, []);
    }) : res.byCat.map(function (c) {
      var dl = byCatDelta[c.key] || 0;
      return barHtml('dcat:' + c.key, ico(c.key) + esc(c.key), c.amount, maxCat, { right: money0(c.amount) + pct(c.amount, res.total),
        below: Math.abs(dl) >= 1 ? (dl > 0 ? '+' : '−') + money0(Math.abs(dl)) + ' ' + vs : '', cls: dl >= 1 ? 'up' : dl <= -1 ? 'down' : '' }, totals(c.subs));
    })).join('') + '</ul>' : '<p class="empty">Aucune dépense sur cette période.</p>') + '</section>';

  var maxWho = res.byWho.length ? res.byWho[0].amount : 0;
  out += '<section class="card"><h2>Par personne</h2>' + (res.byWho.length ? '<ul class="bars">' + res.byWho.map(function (w) {
    return barHtml('dwho:' + w.key, esc(w.key), w.amount, maxWho, { right: money0(w.amount) + pct(w.amount, res.total) }, totals(w.cats));
  }).join('') + '</ul>' : '<p class="empty">Aucune dépense sur cette période.</p>') + '</section>';

  return out + evolutionCard(months);
}

function pct(v, total) { return total > 0 ? ' <small>' + Math.round(v / total * 100) + ' %</small>' : ''; }

function evolutionCard(months) {
  var d = S.dash;
  if (months.length === 1) months = [-5, -4, -3, -2, -1, 0].map(function (n) { return Calc.addMonths(months[0], n); });
  var evo = Calc.evolution(S.data, months, d, d.evo);
  // Colour follows the series, never its rank: categories by all-time spending, people by their order in the sheet.
  var slotOf = {};
  if (d.evo === 'cat') slotOf = Calc.catSlots(S.data);
  else S.data.people.slice(0, 8).forEach(function (p, i) { slotOf[p] = i; });
  var name = function (k) { return k in slotOf ? k : 'Autres'; };
  var color = function (k) { return k in slotOf ? 'var(--s' + (slotOf[k] + 1) + ')' : 'var(--other)'; };
  var present = {};
  var cols = evo.map(function (m) {
    var parts = {};
    Object.keys(m.parts).forEach(function (k) { if (m.parts[k] > 0) parts[name(k)] = (parts[name(k)] || 0) + m.parts[k]; });
    Object.keys(parts).forEach(function (k) { present[k] = true; });
    return { ym: m.ym, parts: parts, total: Object.keys(parts).reduce(function (s, k) { return s + parts[k]; }, 0) };
  });
  var max = Math.max.apply(null, cols.map(function (c) { return c.total; }).concat([1]));
  var order = function (a, b) { return (a in slotOf ? slotOf[a] : 99) - (b in slotOf ? slotOf[b] : 99); };
  return '<section class="card"><div class="head"><h2>Évolution</h2><div class="seg">' +
    [['cat', 'Catégories'], ['who', 'Personnes']].map(function (k) {
      return '<button data-action="dash-evo" data-evo="' + k[0] + '" aria-pressed="' + (d.evo === k[0]) + '">' + k[1] + '</button>';
    }).join('') + '</div></div><div class="evo' + (cols.length > 6 ? ' dense' : '') + '">' + cols.map(function (c) {
      return '<div class="col" title="' + esc(monthName(c.ym) + ' : ' + money0(c.total)) + '"><span class="tot">' + (c.total ? money0(c.total) : '') +
        '</span><div class="stack" style="height:' + (c.total / max * 100) + '%">' + Object.keys(c.parts).sort(order).map(function (k) {
          return '<i style="flex:' + c.parts[k] + ';background:' + color(k) + '" title="' + esc(k + ' · ' + money0(c.parts[k])) + '"></i>';
        }).join('') + '</div><span class="x">' + shortMonth(c.ym).replace('.', '').slice(0, cols.length > 6 ? 3 : 5) + '</span></div>';
    }).join('') + '</div><div class="baseline"></div><ul class="legend">' + Object.keys(present).sort(order).map(function (k) {
      return '<li><i style="background:' + color(k) + '"></i>' + esc(k) + '</li>';
    }).join('') + '</ul></section>';
}

document.addEventListener('change', function (ev) {
  var key = ev.target.dataset && ev.target.dataset.filter;
  if (key) { S.dash[key] = ev.target.value; render(); }
});

// ------------------------------------------------------------ clicks
document.addEventListener('click', function (ev) {
  var t = ev.target.closest('[data-action],[data-tab]');
  if (!t || !S.data) return;
  var a = t.dataset.action, f = S.form;
  if (t.dataset.tab) {
    if (S.edit) { S.edit = null; S.form = null; }
    S.tab = t.dataset.tab; render(); window.scrollTo(0, 0); return;
  }
  switch (a) {
    case 'pick': openPicker(); break;
    case 'close-sheet': closeSheet(); break;
    case 'choose': setCat(t.dataset.cat, t.dataset.sub, true); closeSheet(); break;
    case 'means':
      if ($('#chequeno')) f.means.number = $('#chequeno').value.trim();
      f.means.kind = t.dataset.kind; paintMeans(); if ($('#chequeno')) $('#chequeno').focus(); break;
    case 'kind': f.refund = t.dataset.refund === 'true'; $('#kind').innerHTML = kindButtons(); break;
    case 'who':
      // The household (first of the Personnes tab) and named people exclude each other; people combine, at least one stays.
      var p = t.dataset.person, home = S.data.people[0], on = f.who.indexOf(p) >= 0;
      if (on && f.who.length === 1) return;
      f.who = p === home ? [home] : S.data.people.filter(function (x) { return x !== home && (x === p ? !on : f.who.indexOf(x) >= 0); });
      paintWho(); break;
    case 'edit':
      var e = realRows().filter(function (x) { return x.id === t.dataset.id; })[0];
      if (!e) return;
      S.back = S.tab; S.edit = e; S.tab = 'add';
      S.form = { id: e.id, cat: e.cat, sub: e.sub, suggested: false, manual: true, who: e.who.slice(), means: meansOf(e.means), refund: e.amount < 0, account: e.account || lastAccount() };
      render(); window.scrollTo(0, 0); break;
    case 'cancel-edit': exitEdit(); break;
    case 'account':
      f.account = t.dataset.name;
      try { localStorage.setItem('budget-account', f.account); } catch (err) { /* this visit only */ }
      paintAccount(); break;
    case 'pocket': S.pocket = t.dataset.name; S.tab = 'pocket'; render(); window.scrollTo(0, 0); break;
    case 'pocket-close': S.tab = 'month'; render(); break;
    case 'acct-filter': S.acct = t.dataset.name; render(); break;
    case 'add-fc':
      S.back = S.tab; S.edit = null; S.tab = 'add';
      S.form = Object.assign(newForm(), { forecast: true, ym: S.ym }, onlyAcct() ? { account: S.acct } : {});
      render(); window.scrollTo(0, 0); break;
    case 'edit-fc':
      var r = Calc.month(S.data, S.ym, allAccounts()).forecasts.filter(function (x) { return x.id === t.dataset.id; })[0];
      if (!r) return;
      S.back = S.tab; S.tab = 'add';
      S.edit = { id: r.id, amount: r.debit || -r.credit, label: r.label, cat: r.cat, sub: r.sub, who: r.who, date: '', forecast: true, account: r.account };
      S.form = { id: r.id, cat: r.cat, sub: r.sub, suggested: false, manual: true, who: r.who.slice(), means: meansOf(r.means), refund: r.credit > 0,
        forecast: true, ym: S.ym, account: r.account || lastAccount() };
      render(); window.scrollTo(0, 0); break;
    case 'delete': confirmDelete(); break;
    case 'delete-yes':
      if (S.form.forecast) {
        var fspot = localDrop(S.edit.id), fym = S.form.ym;
        send('deleteExpense', S.edit.id, false);
        closeSheet(); exitEdit();
        toast('Opération à venir supprimée', { undo: function () { localPut(fspot); send('saveForecast', forecastPayload(fspot.row, fym)); }, undone: 'Opération remise' });
        break;
      }
      var gone = S.edit.id, spot = localDrop(gone);
      send('deleteExpense', gone);
      closeSheet(); exitEdit();
      toast('Dépense supprimée', { undo: function () { localPut(spot); send('restoreExpense', gone); }, undone: 'Ligne récupérée' }); break;
    case 'undo':
      var u = S.undo;
      $('#toast').className = '';
      u.run(); render(true); toast(u.msg); break;
    case 'add':
      if (S.tab === 'add') return;
      S.back = S.tab; S.edit = null; S.form = null; S.tab = 'add'; render(); window.scrollTo(0, 0); break;
    case 'restore':
      busy(t, true);
      call('restoreExpense', t.dataset.id).then(function (d) { setData(d); toast('Ligne récupérée'); }).catch(function (e) { busy(t, false); fail(e); }); break;
    case 'bank-connect': openBankChoice(); break;
    case 'bank-connect-go':
      // The bank's sign-in comes back to the server, which ends on a page pointing back to the app.
      busy(t, true);
      call('bankConnect', t.dataset.bank).then(function (r) { location.href = r.url; }).catch(function (e) { busy(t, false); fail(e); }); break;
    case 'csv-account': closeSheet(); importFile(S.csv, t.dataset.name); S.csv = null; break;
    case 'bank-fetch':
      busy(t, true);
      // The month shown, from the 1st to its last day.
      var ym = S.ym;
      var last = Calc.addMonths(ym, 1) + '-01', end = new Date(new Date(last) - 864e5).toISOString().slice(0, 10);
      call('bankTransactions', ym + '-01', end < today() ? end : today()).then(function (r) {
        busy(t, false);
        S.data.bank.calls = r.calls;
        showDiff(Bank.reconcile(S.data, Bank.fromApi(r.transactions), ym), 'Banque · ' + monthName(ym), r.errors);
      }).catch(function (e) { busy(t, false); fail(e); load(true); }); break;
    case 'bank-close': S.tab = S.back; render(); break;
    case 'dup-choice':
      // In place: a full render would wipe the labels and categories being edited further down.
      var dup = S.imp.differs[+t.dataset.i], li = t.closest('.dup');
      dup.choice = dup.choice === t.dataset.choice ? '' : t.dataset.choice;
      li.querySelectorAll('[data-choice]').forEach(function (b) { b.setAttribute('aria-pressed', String(b.dataset.choice === dup.choice)); });
      li.querySelector('.dupnew').hidden = dup.choice !== 'new';
      break;
    case 'import-yes':
      var acts = importActions();
      S.tab = S.back;
      if (acts.length) { localImport(acts); send('importBank', acts); }
      render();
      if (acts.length) toast(acts.length + ' ligne' + (acts.length > 1 ? 's' : '') + ' mise' + (acts.length > 1 ? 's' : '') + ' à jour');
      break;
    case 'month-prev': case 'month-next':
      var step = S.tab === 'dash' ? { month: 1, quarter: 3, year: 12 }[S.dash.kind] : 1;
      S.ym = Calc.addMonths(S.ym, a === 'month-prev' ? -step : step); render(); break;
    case 'filters': openFilters(); break;
    case 'theme':
      applyTheme(THEMES[(THEMES.indexOf(theme()) + 1) % THEMES.length]); render(); toast(THEME_NAMES[theme()]); break;
    case 'install':
      if (S.install) S.install.prompt().then(function () { S.install = null; render(); }); break;
    case 'set-filter':
      S.dash[t.dataset.key] = t.dataset.value; render(); openFilters(); break;
    case 'dash-kind': S.dash.kind = t.dataset.kind; render(); break;
    case 'dash-view':
      S.dashView = t.dataset.view;
      try { localStorage.setItem('budget-dashview', S.dashView); } catch (e) { /* this visit only */ }
      render(); break;
    case 'wh-poste':
      var fromTable = !!t.closest('table');
      S.wh.open = S.wh.open === t.dataset.key && !fromTable ? null : t.dataset.key; S.wh.line = null;
      render();
      if (fromTable && $('.wh-row.sel')) $('.wh-row.sel').scrollIntoView({ behavior: 'smooth', block: 'start' });
      break;
    case 'wh-line': S.wh.line = S.wh.line === t.dataset.key ? null : t.dataset.key; render(); break;
    case 'bg-poste': S.bg.open = S.bg.open === t.dataset.key ? null : t.dataset.key; render(); break;
    case 'dash-evo': S.dash.evo = t.dataset.evo; render(); break;
    case 'toggle': S.open[t.dataset.key] = !S.open[t.dataset.key]; render(); break;
    case 'prepare-month':
      busy(t, true);
      call('prepareMonth', S.ym).then(function (d) { setData(d); toast(monthName(S.ym) + ' préparé'); }).catch(function (e) { busy(t, false); fail(e); });
      break;
    case 'passed': openPassed(t.dataset.id); break;
    case 'passed-yes':
      var amount = dec($('#ps-amount').value), date = $('#ps-date').value;
      if (!isFinite(amount) || amount <= 0) { $('#ps-amount').closest('.unit').setAttribute('aria-invalid', 'true'); $('#ps-amount').focus(); return; }
      send('markPassed', t.dataset.id, amount, date, localPass(t.dataset.id, amount, date));
      closeSheet(); render(); toast('Passé en opération');
      break;
  }
});

applyTheme(theme());
if (/[?&]add\b/.test(location.search)) { S.tab = 'add'; S.back = 'month'; history.replaceState(null, '', location.pathname); }
if (token()) {
  document.body.classList.remove('locked');
  try { var cached = JSON.parse(localStorage.getItem(CACHE_KEY) || 'null'); if (cached && cached.months) setData(cached); } catch (e) { /* no cache */ }
  load(true);
} else lock();

// Install: Android/desktop Chrome offer a prompt we can trigger; iPhone needs Safari's Share → Sur l'écran d'accueil.
window.addEventListener('beforeinstallprompt', function (e) { e.preventDefault(); S.install = e; if (S.data && S.tab === 'month') render(); });
function standalone() { return window.matchMedia('(display-mode: standalone)').matches || navigator.standalone === true; }
function installHtml() {
  if (standalone()) return '';
  if (S.install) return '<button type="button" class="btn importbtn" data-action="install">' + icon('download') + 'Installer l\'appli sur cet appareil</button>';
  if (/iPhone|iPad/.test(navigator.userAgent)) return '<p class="hint">Pour l\'installer : Safari → Partager → « Sur l\'écran d\'accueil ».</p>';
  return '';
}

if ('serviceWorker' in navigator && import.meta.env.PROD) navigator.serviceWorker.register('./sw.js').catch(function () { /* install offer only */ });
