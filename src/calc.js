// Pure calculations on the data returned by getData(). No DOM here: tested by test/calc.test.mjs.
export var Calc = (function () {
  function pad(n) { return ('0' + n).slice(-2); }
  function sum(items) { return items.reduce(function (s, i) { return s + i.amount; }, 0); }
  function daysIn(ym) { var p = ym.split('-'); return new Date(+p[0], +p[1], 0).getDate(); }
  function addMonths(ym, n) {
    var p = ym.split('-'), d = new Date(+p[0], +p[1] - 1 + n, 1);
    return d.getFullYear() + '-' + pad(d.getMonth() + 1);
  }
  function range(from, count) { var out = []; for (var i = 0; i < count; i++) out.push(addMonths(from, i)); return out; }

  // Months covered by a period anchored on a month: 'month', 'quarter' or 'year'.
  function periodMonths(kind, anchor) {
    var y = anchor.slice(0, 4), m = +anchor.slice(5);
    if (kind === 'year') return range(y + '-01', 12);
    if (kind === 'quarter') return range(y + '-' + pad(m - (m - 1) % 3), 3);
    return [anchor];
  }

  // ---------------------------------------------------------- rows of the month tabs
  // Categories that move money without spending it.
  function notSpending(r) { return r.cat === 'Revenus' || r.sub === 'Virements internes'; }
  function signed(r) { return r.debit - r.credit; }
  function asExpense(ym) {
    return function (r) { return { id: r.id, ym: ym, date: r.date, amount: signed(r), cat: r.cat, sub: r.sub, label: r.label, who: r.who, means: r.means, account: r.account }; };
  }
  function tab(data, ym) { return data.months.filter(function (m) { return m.ym === ym; })[0] || null; }

  // ---------------------------------------------------------- accounts ("Comptes" tab; none = one account, as before)
  // Household totals count the Foyer accounts only: a personal account's own spending is its owner's pocket money.
  function household(data) {
    return (data.accounts || []).filter(function (a) { return a.type === 'Foyer'; }).map(function (a) { return a.name; });
  }
  // Rows and opening of a month tab for some accounts (default: the household's; all rows when there are no accounts).
  function scoped(data, t, names) {
    if (!names && !(data.accounts || []).length) return { rows: t.rows, opening: t.opening };
    names = names || household(data);
    return { rows: t.rows.filter(function (r) { return names.indexOf(r.account) >= 0; }),
      opening: names.reduce(function (s, n) { return s + ((t.openings || {})[n] || 0); }, 0) };
  }
  function r2(x) { return Math.round(x * 100) / 100; }

  // Real operations that count as spending (credits as negative spending), every month.
  function expenses(data) {
    var out = [];
    data.months.forEach(function (m) {
      scoped(data, m).rows.filter(function (r) { return !r.forecast && !notSpending(r); }).map(asExpense(m.ym)).forEach(function (e) { out.push(e); });
    });
    return out;
  }

  // ---------------------------------------------------------- one month, read like the tab's running balance
  // `names`: only these accounts; by default the household, plus one balance per account in `accounts`.
  function month(data, ym, names) {
    var t = tab(data, ym);
    if (!t) return null;
    var sc = scoped(data, t, names);
    var real = sc.rows.filter(function (r) { return !r.forecast; });
    var forecasts = sc.rows.filter(function (r) { return r.forecast && !r.envelope; });
    var envelopes = sc.rows.filter(function (r) { return r.envelope; });
    var net = function (rows) { return rows.reduce(function (s, r) { return s + r.credit - r.debit; }, 0); };
    var balanceToday = sc.opening + net(real), endOfMonth = balanceToday + net(forecasts) + net(envelopes);
    var incomeToCome = forecasts.reduce(function (s, r) { return s + r.credit; }, 0);
    var accounts = names ? [] : (data.accounts || []).map(function (a) {
      var x = month(data, ym, [a.name]);
      return { name: a.name, type: a.type, opening: r2(x.opening), balanceToday: r2(x.balanceToday), endOfMonth: r2(x.endOfMonth) };
    });
    return {
      ym: ym, opening: sc.opening, balanceToday: balanceToday, endOfMonth: endOfMonth, endWithoutIncome: endOfMonth - incomeToCome,
      spent: real.filter(function (r) { return !notSpending(r); }).reduce(function (s, r) { return s + signed(r); }, 0),
      upcoming: -net(forecasts), forecasts: forecasts, envelopes: envelopes, expenses: real.map(asExpense(ym)), accounts: accounts
    };
  }

  // A personal account's month: pocket money received (net of what went back to the household), spent, left.
  function pocket(data, ym, name) {
    var t = tab(data, ym);
    if (!t) return null;
    var real = scoped(data, t, [name]).rows.filter(function (r) { return !r.forecast; });
    var isPocket = function (r) { return r.cat === 'Argent de poche'; };
    var received = real.filter(isPocket).reduce(function (s, r) { return s - signed(r); }, 0);
    var spentRows = real.filter(function (r) { return !isPocket(r) && !notSpending(r); }).map(function (r) { return { cat: r.cat, amount: signed(r) }; });
    var spent = sum(spentRows);
    return { received: r2(received), spent: r2(spent), byCat: sorted(groupSum(spentRows, 'cat')), left: r2(received - spent),
      balanceToday: r2(month(data, ym, [name]).balanceToday) };
  }

  // Internal transfers of a month with no opposite line (same amount, another account, 3 days apart at most, any month):
  // one side is missing or misfiled. Meaningless with a single account.
  function unpaired(data, ym) {
    if ((data.accounts || []).length < 2) return [];
    var all = [];
    data.months.forEach(function (m) { m.rows.forEach(function (r) { if (!r.forecast && r.date) all.push(r); }); });
    var days = function (a, b) { return Math.abs(Date.parse(a) - Date.parse(b)) / 864e5; };
    var t = tab(data, ym);
    return (t ? t.rows : []).filter(function (r) {
      if (r.forecast || r.sub !== 'Virements internes') return false;
      return !all.some(function (o) {
        return o.account !== r.account && r2(o.credit - o.debit) === r2(r.debit - r.credit) && days(o.date, r.date) <= 3;
      });
    });
  }

  // Balance day by day: the running balance of real lines up to today (all of a past month), then for the current
  // month a straight line to the expected end of month (forecasts have no day, so no finer projection).
  function balanceCurve(data, ym, today, names) {
    var m = month(data, ym, names);
    if (!m) return null;
    var dim = daysIn(ym), cur = today.slice(0, 7), last = ym < cur ? dim : ym > cur ? 1 : +today.slice(8, 10);
    var byDay = {};
    scoped(data, tab(data, ym), names).rows.forEach(function (r) {
      if (r.forecast) return;
      var d = r.date ? +r.date.slice(8, 10) : 1;
      byDay[d] = (byDay[d] || 0) + r.credit - r.debit;
    });
    var points = [], v = m.opening;
    for (var d = 1; d <= last; d++) { v += byDay[d] || 0; points.push({ d: d, v: v }); }
    if (ym === cur) points[points.length - 1].v = m.balanceToday; // lines dated later than today are already in the balance
    var projection = ym >= cur && last < dim ? [{ d: last, v: points[points.length - 1].v }, { d: dim, v: m.endOfMonth }] : [];
    return { dim: dim, today: ym === cur ? last : null, points: points, projection: projection, end: m.endOfMonth, endWithoutIncome: m.endWithoutIncome };
  }

  // ---------------------------------------------------------- budgets (one envelope per category or sub-category)
  function activeBudgets(data, ym) {
    var best = {};
    data.budgets.forEach(function (b) {
      var k = b.cat + '|' + b.sub;
      if (b.since <= ym && (!best[k] || b.since >= best[k].since)) best[k] = b;
    });
    return data.budgets.filter(function (b) { return best[b.cat + '|' + b.sub] === b && b.amount > 0; });
  }

  // Planned vs spent for one month. A sub-category envelope takes its own spending; the category one takes the rest.
  function plan(data, ym) {
    var spending = expenses(data).filter(function (e) { return e.ym === ym; });
    var budgets = activeBudgets(data, ym), own = {};
    budgets.forEach(function (b) { if (b.sub) own[b.cat + '|' + b.sub] = true; });
    var covered = function (e, b) { return e.cat === b.cat && (b.sub ? e.sub === b.sub : !own[e.cat + '|' + e.sub]); };
    var budgeted = budgets.map(function (b) {
      var mine = spending.filter(function (e) { return covered(e, b); });
      return { cat: b.cat, sub: b.sub, label: b.label, budget: b.amount, actual: sum(mine), items: newestFirst(mine) };
    });
    var rest = spending.filter(function (e) { return !budgets.some(function (b) { return covered(e, b); }); });
    var unbudgeted = Object.keys(groupSum(rest, 'cat')).map(function (c) {
      var mine = rest.filter(function (e) { return e.cat === c; });
      return { cat: c, actual: sum(mine), items: newestFirst(mine) };
    }).sort(function (a, b) { return b.actual - a.actual; });
    return { budgeted: budgeted, unbudgeted: unbudgeted, budgetTotal: sum(budgets), actualTotal: sum(spending) };
  }

  function newestFirst(items) {
    return items.slice().reverse().sort(function (a, b) { return a.date < b.date ? 1 : a.date > b.date ? -1 : 0; });
  }

  // ---------------------------------------------------------- dashboard
  // Each expense split equally between the people it is for.
  function shares(item) {
    var n = item.who.length;
    return item.who.map(function (w) { return { who: w, amount: item.amount / n }; });
  }

  // Flat rows {ym, cat, sub, who, amount} for months, filtered by person and category.
  function flatten(data, months, opts) {
    var out = [];
    expenses(data).filter(function (e) { return months.indexOf(e.ym) >= 0; }).forEach(function (i) {
      if (opts.cat && i.cat !== opts.cat) return;
      shares(i).forEach(function (s) {
        if (opts.person && s.who !== opts.person) return;
        out.push({ ym: i.ym, date: i.date, cat: i.cat, sub: i.sub || '—', who: s.who, amount: s.amount });
      });
    });
    return out;
  }

  function dashboard(data, months, opts) {
    var rows = flatten(data, months, opts);
    var byCat = sorted(groupSum(rows, 'cat')).map(function (c) {
      return { key: c.key, amount: c.amount, subs: sorted(groupSum(rows.filter(function (r) { return r.cat === c.key; }), 'sub')) };
    });
    var byWho = sorted(groupSum(rows, 'who')).map(function (w) {
      return { key: w.key, amount: w.amount, cats: sorted(groupSum(rows.filter(function (r) { return r.who === w.key; }), 'cat')) };
    });
    return { total: sum(rows), byCat: byCat, byWho: byWho, rows: rows };
  }

  // Monthly stacks for the evolution chart; `key` is 'cat' or 'who'.
  function evolution(data, months, opts, key) {
    var rows = flatten(data, months, opts);
    return months.map(function (ym) {
      var mine = rows.filter(function (r) { return r.ym === ym; });
      return { ym: ym, total: sum(mine), parts: groupSum(mine, key) };
    });
  }

  // Stable colour slots: the 7 categories with the most spending ever get one, the rest share "Autres".
  function catSlots(data) {
    var slots = {};
    sorted(groupSum(expenses(data), 'cat')).slice(0, 7).forEach(function (c, i) { slots[c.key] = i; });
    return slots;
  }

  // ---------------------------------------------------------- category suggestion
  function norm(s) {
    return String(s || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '')
      .replace(/[^a-z0-9]+/g, ' ').trim();
  }
  function exists(data, cat, sub) {
    return data.categories.some(function (c) { return c.cat === cat && c.sub === sub; });
  }
  // Same label typed before → its category; then a past label starting with it; then a keyword of the Catégories tab.
  function suggest(data, label) {
    var n = norm(label);
    if (n.length < 2) return null;
    var past = expenses(data).filter(function (e) { return exists(data, e.cat, e.sub) && norm(e.label); })
      .sort(function (a, b) { return a.date < b.date ? 1 : -1; });
    var hit = past.filter(function (e) { return norm(e.label) === n; })[0]
      || (n.length >= 3 && past.filter(function (e) { return norm(e.label).indexOf(n) === 0; })[0]);
    if (hit) return { cat: hit.cat, sub: hit.sub };
    var padded = ' ' + n + ' ', best = null, bestLen = 0;
    data.categories.forEach(function (c) {
      c.keywords.forEach(function (k) {
        k = norm(k);
        if (k && k.length > bestLen && padded.indexOf(' ' + k + ' ') >= 0) { best = c; bestLen = k.length; }
      });
    });
    return best ? { cat: best.cat, sub: best.sub } : null;
  }

  // Most used sub-categories over the last 90 days; none until something has been typed.
  function topSubs(data, n, today) {
    var since = addMonths(today.slice(0, 7), -3) + today.slice(7);
    var counts = {};
    expenses(data).forEach(function (e) {
      if (e.date >= since && exists(data, e.cat, e.sub)) counts[e.cat + '|' + e.sub] = (counts[e.cat + '|' + e.sub] || 0) + 1;
    });
    var keys = Object.keys(counts).sort(function (a, b) { return counts[b] - counts[a]; });
    return keys.slice(0, n).map(function (k) { var p = k.split('|'); return { cat: p[0], sub: p[1] }; });
  }

  // ---------------------------------------------------------- helpers
  function groupSum(items, key) {
    var out = {};
    items.forEach(function (i) { out[i[key]] = (out[i[key]] || 0) + i.amount; });
    return out;
  }
  function sorted(groups) {
    return Object.keys(groups).map(function (k) { return { key: k, amount: groups[k] }; })
      .sort(function (a, b) { return b.amount - a.amount; });
  }
  function catOrder(data) {
    var out = [];
    data.categories.forEach(function (c) { if (out.indexOf(c.cat) < 0) out.push(c.cat); });
    return out;
  }

  // ---------------------------------------------------------- where the money goes
  // Five postes per month (fixed charges, groceries, delivery, health, the rest), each with its lines (sub-categories),
  // their biggest payees, and averages over the complete months: the running month shows but does not count.
  var POSTES = [
    ['fixes', 'Charges fixes', 'Prêt ou loyer, énergie, copropriété, impôts, assurances, abonnements, garde, animaux, coiffeur et transport.'],
    ['courses', 'Courses', 'Supermarché, boulangerie et marché.'],
    ['livraison', 'Livraison et à emporter', 'Deliveroo, fast-foods et plats à emporter.'],
    ['sante', 'Santé', 'Médecins et pharmacie, moins les remboursements.'],
    ['reste', 'Le reste', 'Tout ce qui n\'est pas ci-dessus : restaurants, vêtements, sorties, vacances, achats en ligne, cadeaux…']
  ];
  var FIXED_CATS = ['Impôts & finances', 'Assurances', 'Abonnements & télécoms', 'Éducation & garde', 'Animaux', 'Transport'];
  function poste(e) {
    if (e.cat === 'Logement') return e.sub === 'Travaux & entretien' || e.sub === 'Équipement maison' ? 'reste' : 'fixes';
    if (FIXED_CATS.indexOf(e.cat) >= 0 || e.sub === 'Coiffeur') return 'fixes';
    if (e.cat === 'Alimentation' && (e.sub === 'Courses' || e.sub === 'Boulangerie & marché')) return 'courses';
    if (e.sub === 'Livraison & à emporter') return 'livraison';
    if (e.cat === 'Santé') return 'sante';
    return 'reste';
  }
  function where(data, today) {
    var cur = today.slice(0, 7), r2 = function (x) { return Math.round(x * 100) / 100; };
    var months = data.months.filter(function (m) { return m.ym <= cur; }).map(function (m) { return { ym: m.ym, partial: m.ym === cur }; })
      .sort(function (a, b) { return a.ym < b.ym ? -1 : 1; });
    var at = {}, full = [];
    months.forEach(function (m, i) { at[m.ym] = i; if (!m.partial) full.push(i); });
    if (!full.length) full = months.map(function (_, i) { return i; });
    var avg = function (v) { return full.length ? r2(full.reduce(function (s, i) { return s + v[i]; }, 0) / full.length) : 0; };
    var zeros = function () { return months.map(function () { return 0; }); };
    var lines = {};
    expenses(data).forEach(function (e) {
      if (!(e.ym in at)) return;
      var key = poste(e), name = e.sub || e.cat, id = key + '|' + name;
      var l = lines[id] = lines[id] || { key: key, name: name, values: zeros(), payees: {} };
      l.values[at[e.ym]] += e.amount;
      var p = l.payees[e.label || name] = l.payees[e.label || name] || [0, 0];
      p[0] += e.amount; p[1]++;
    });
    var groups = POSTES.map(function (p) {
      var subs = Object.keys(lines).filter(function (id) { return lines[id].key === p[0]; }).map(function (id) {
        var l = lines[id];
        return { name: l.name, values: l.values.map(r2), avg: avg(l.values),
          top: Object.keys(l.payees).map(function (n) { return [n, r2(l.payees[n][0]), l.payees[n][1]]; })
            .sort(function (a, b) { return Math.abs(b[1]) - Math.abs(a[1]); }).slice(0, 6) };
      }).sort(function (a, b) { return b.avg - a.avg; });
      var values = zeros().map(function (_, i) { return r2(subs.reduce(function (s, x) { return s + x.values[i]; }, 0)); });
      return { key: p[0], name: p[1], desc: p[2], subs: subs, values: values, avg: avg(values) };
    });
    var total = zeros().map(function (_, i) { return r2(groups.reduce(function (s, g) { return s + g.values[i]; }, 0)); });
    var income = zeros();
    data.months.forEach(function (m) {
      if (m.ym in at) scoped(data, m).rows.forEach(function (r) { if (!r.forecast && r.cat === 'Revenus') income[at[m.ym]] += r.credit - r.debit; });
    });
    return { months: months, groups: groups, total: total, totalAvg: avg(total), income: income.map(r2), incomeAvg: avg(income), fullCount: full.length };
  }

  // ---------------------------------------------------------- the budget plan against one month
  // Each spending line of the plan with what was spent that month on its categories ("Cat" or "Cat > Sub"; the most
  // precise line takes the expense), what no line covers, and the transfers planned for pay day.
  function budget(data, ym) {
    var r2 = function (x) { return Math.round(x * 100) / 100; };
    var plan = data.plan || [], lines = plan.filter(function (l) { return l.type !== 'Virement'; });
    var own = function (e) {
      var exact = e.cat + ' > ' + e.sub, hit = -1;
      lines.forEach(function (l, i) { if (hit < 0 && l.cats.indexOf(exact) >= 0) hit = i; });
      if (hit < 0) lines.forEach(function (l, i) { if (hit < 0 && l.cats.indexOf(e.cat) >= 0) hit = i; });
      return hit;
    };
    var spent = lines.map(function () { return 0; }), off = {};
    expenses(data).forEach(function (e) {
      if (e.ym !== ym) return;
      var i = own(e), name = e.sub || e.cat;
      if (i >= 0) spent[i] += e.amount; else off[name] = (off[name] || 0) + e.amount;
    });
    var postes = [];
    lines.forEach(function (l, i) {
      var p = postes.filter(function (x) { return x.name === l.poste; })[0];
      if (!p) postes.push(p = { name: l.poste, budget: 0, actual: 0, lines: [] });
      p.lines.push({ name: l.line, budget: l.amount, actual: r2(spent[i]) });
      p.budget = r2(p.budget + l.amount); p.actual = r2(p.actual + spent[i]);
    });
    var offList = Object.keys(off).map(function (n) { return { name: n, actual: r2(off[n]) }; }).filter(function (o) { return o.actual; })
      .sort(function (a, b) { return b.actual - a.actual; });
    var transfers = plan.filter(function (l) { return l.type === 'Virement'; }).map(function (l) { return { name: l.line, amount: l.amount }; });
    var sum = function (list, k) { return r2(list.reduce(function (s, x) { return s + x[k]; }, 0)); };
    var budgetTotal = sum(postes, 'budget'), transferTotal = sum(transfers, 'amount');
    return { postes: postes, off: offList, budget: budgetTotal, actual: r2(sum(postes, 'actual') + sum(offList, 'actual')), transfers: transfers,
      transferTotal: transferTotal, total: r2(budgetTotal + transferTotal) };
  }

  return { household: household, pocket: pocket, unpaired: unpaired, budget: budget, where: where, daysIn: daysIn, addMonths: addMonths, periodMonths: periodMonths, expenses: expenses, month: month, balanceCurve: balanceCurve, plan: plan,
    shares: shares, dashboard: dashboard, evolution: evolution, catSlots: catSlots, suggest: suggest, topSubs: topSubs,
    catOrder: catOrder, norm: norm };
})();
