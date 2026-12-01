const test = require('node:test'), assert = require('node:assert/strict');
const P = require('../lc-plan.js'), M = require('../lc-mail.js');

test('stageFor identique à LCMail.stageFor', () => {
  for (const late of [0, 1, 3, 14, 15, 34, 35, 90]) for (const d of [undefined, [7, 21, 45]]) assert.equal(P.stageFor(late, d), M.stageFor(late, d));
});
test('addMonths gère les fins de mois', () => {
  assert.equal(P.addMonths('2026-01-31', 1), '2026-02-28');
  assert.equal(P.addMonths('2026-11-30', 3), '2027-02-28');
});
test('forfait : une ligne à montant fixe', () => {
  const a = { id: 'a1', label: 'Maintenance', client: 'ACME', ht: 800, rate: 20, freq: 'mensuel', start: '2026-01-01', terms: 30 };
  const r = P.aboInvoice(a, '2026-03-01', { id: 'x', num: 'FAC-2026-003' });
  assert.equal(r.doc.lines.length, 1); assert.equal(r.doc.lines[0].pu, 800); assert.equal(r.doc.lines[0].u, 'forfait'); assert.equal(r.est, false);
});
test('régie : jours saisis le mois précédent × TJM', () => {
  const a = { id: 'a2', label: 'Mission UX', client: 'ACME', mode: 'regie', tjm: 600, qty: 10, rate: 20, freq: 'mensuel', start: '2026-01-01', days: { '2026-10': 12.5, '2026-11': 3 } };
  const r = P.aboInvoice(a, '2026-11-01', { id: 'x', num: 'FAC-2026-010' });
  assert.equal(r.doc.lines[0].q, 12.5); assert.equal(r.doc.lines[0].pu, 600); assert.equal(r.est, false);
  assert.match(r.doc.lines[0].d, /octobre 2026/); assert.match(r.doc.lines[0].d, /12,5 jours/);
});
test('régie sans temps saisi : quantité prévue, marquée estimée', () => {
  const a = { id: 'a3', label: 'Mission', client: 'X', mode: 'regie', tjm: 500, qty: 8, rate: 20, freq: 'mensuel', start: '2026-01-01' };
  const r = P.aboInvoice(a, '2026-05-01', { id: 'x', num: 'n' });
  assert.equal(r.est, true); assert.equal(r.doc.lines[0].q, 8); assert.match(r.doc.notes, /estimée/);
});
test('régie à zéro jour : pas de facture', () => {
  const a = { id: 'a4', label: 'M', client: 'X', mode: 'regie', tjm: 500, qty: 0, rate: 20, freq: 'mensuel', start: '2026-01-01', days: { '2026-04': 0 } };
  assert.equal(P.aboInvoice(a, '2026-05-01', { id: 'x', num: 'n' }).skip, true);
});
test('régie trimestrielle : somme des trois mois', () => {
  const a = { id: 'a5', label: 'M', client: 'X', mode: 'regie', tjm: 500, rate: 20, freq: 'trimestriel', start: '2026-01-01', days: { '2026-01': 5, '2026-02': 6, '2026-03': 7 } };
  assert.equal(P.aboInvoice(a, '2026-04-01', { id: 'x', num: 'n' }).doc.lines[0].q, 18);
});

const digest = (over = {}) => ({
  at: Date.parse('2026-11-28T08:00:00Z'), asOf: '2026-11-28',
  companies: [Object.assign({
    id: 'c1', name: 'Studio', numbers: { 'facture-2026': 9 }, tiers: { ACME: 'compta@acme.fr' },
    cfg: { alertOn: true, relOn: true, reportOn: true, reportDay: 3, eventDays: 7 },
    alerts: [{ l: 'warn', m: 'Trésorerie sous 2 000 €' }], events: [{ date: '2026-12-03', label: 'TVA', amt: 500 }, { date: '2027-01-20', label: 'Loin', amt: 1 }],
    cash: { cur: 5000, prev: 9000 },
    unpaid: [{ key: 'doc:FAC-2026-001', num: 'FAC-2026-001', client: 'ACME', to: 'compta@acme.fr', ttc: 1200, ht: 1000, date: '2026-10-01', due: '2026-10-31' }],
    abo: [{ id: 'a1', label: 'Maintenance', client: 'ACME', ht: 800, rate: 20, freq: 'mensuel', start: '2026-01-01', auto: 'envoyer', autoFrom: '2026-10-01', done: ['2026-10-01'], terms: 30 }],
    report: { ym: '2026-10', label: 'octobre 2026', data: { kpi: {} } }
  }, over)]
});

test('plan : facture récurrente, relance, alerte (dont baisse de trésorerie), rapport', () => {
  const { actions } = P.plan(digest(), {}, '2026-11-30');
  const by = t => actions.filter(a => a.t === t);
  const abo = by('abo'); assert.equal(abo.length, 1); assert.equal(abo[0].dt, '2026-11-01'); assert.equal(abo[0].doc.num, 'FAC-2026-010'); assert.equal(abo[0].send, true); assert.deepEqual(abo[0].to, ['compta@acme.fr']);
  const rel = by('relance'); assert.equal(rel.length, 1); assert.equal(rel[0].stage, 2); assert.equal(rel[0].late, 30); assert.equal(rel[0].manual, false);
  const al = by('alert'); assert.equal(al.length, 1); assert.equal(al[0].events.length, 1); assert.ok(al[0].items.some(i => /baissé de 44 %/.test(i.m)));
  assert.equal(by('report').length, 1);
});
test('plan : jamais deux fois la même chose (état du worker)', () => {
  const st = {}; const d = digest();
  P.plan(d, st, '2026-11-30').actions.forEach(a => P.mark(st, a, '2026-11-30'));
  const again = P.plan(d, st, '2026-11-30').actions; assert.deepEqual(again, []);
  /* même alerte revue plus tard : renvoyée seulement après 7 jours */
  assert.equal(P.plan(d, st, '2026-12-03').actions.filter(a => a.t === 'alert').length, 0);
  assert.equal(P.plan(d, st, '2026-12-07').actions.filter(a => a.t === 'alert').length, 1);
});
test('plan : les relances montent de niveau mais pas au-delà de relMax sans validation', () => {
  const d = digest({ unpaid: [{ key: 'k', num: 'F1', client: 'A', to: 'a@a.fr', ttc: 10, ht: 8, date: '2026-09-01', due: '2026-09-30' }] });
  const r = P.plan(d, {}, '2026-11-30').actions.find(a => a.t === 'relance'); assert.equal(r.stage, 3); assert.equal(r.manual, true);
  const st = { rel: { 'c1:k': 2 } }; assert.equal(P.plan(d, st, '2026-11-30').actions.find(a => a.t === 'relance').stage, 3);
  st.rel['c1:k'] = 3; assert.equal(P.plan(d, st, '2026-11-30').actions.filter(a => a.t === 'relance').length, 0);
});
test('plan : contrat réglé en automatique ne remonte pas dans le passé (autoFrom)', () => {
  const d = digest({ abo: [{ id: 'a9', label: 'Vieux', client: 'ACME', ht: 100, rate: 20, freq: 'mensuel', start: '2020-01-01', auto: 'envoyer', autoFrom: '2026-11-01', terms: 30 }] });
  assert.deepEqual(P.plan(d, {}, '2026-11-30').actions.filter(a => a.t === 'abo').map(a => a.dt), ['2026-11-01']);
});
test('plan : régie sans temps -> brouillon non envoyé ; sans email -> non envoyé', () => {
  const d = digest({ abo: [{ id: 'r', label: 'Mission', client: 'ACME', mode: 'regie', tjm: 500, qty: 5, rate: 20, freq: 'mensuel', start: '2026-10-01', auto: 'envoyer' }], tiers: {} });
  const a = P.plan(d, {}, '2026-11-30').actions.find(x => x.t === 'abo'); assert.equal(a.draft, true); assert.equal(a.send, false);
});
test('plan : numéros consécutifs pour plusieurs échéances manquées', () => {
  const d = digest({ abo: [{ id: 'a1', label: 'M', client: 'ACME', ht: 800, rate: 20, freq: 'mensuel', start: '2026-09-01', auto: 'envoyer', autoFrom: '2026-09-01', terms: 30 }] });
  const nums = P.plan(d, {}, '2026-11-30').actions.filter(a => a.t === 'abo').map(a => a.doc.num);
  assert.deepEqual(nums, ['FAC-2026-010', 'FAC-2026-011', 'FAC-2026-012']);
});
test('plan : rien avant le jour de rapport choisi, ni sans option', () => {
  assert.equal(P.plan(digest(), {}, '2026-11-02').actions.filter(a => a.t === 'report').length, 0);
  assert.equal(P.plan(digest({ cfg: { reportOn: false } }), {}, '2026-11-30').actions.filter(a => a.t === 'report').length, 0);
});
test('plan : fonctions désactivées par défaut', () => {
  const d = digest({ cfg: {}, abo: [] }); assert.deepEqual(P.plan(d, {}, '2026-11-30').actions, []);
});
test('emails : liste filtrée', () => assert.deepEqual(P.emails('a@b.fr; c@d.com ,pasunmail,x@y'), ['a@b.fr', 'c@d.com']));
