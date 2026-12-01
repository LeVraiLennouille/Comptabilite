const test = require('node:test'), assert = require('node:assert/strict');
const B = require('../lc-bench.js'), M = require('../lc-mail.js');

test('repères UX : TJM confirmé 500–680', () => {
  const ref = B.resolve('ux', {}), rows = B.compare(ref, { marge: 92, ebe: 25, net: 30, tjm: 620 }, 'confirme');
  const g = k => rows.find(r => r.k === k);
  assert.equal(g('marge').lv, 'dans'); assert.equal(g('ebe').lv, 'sous'); assert.equal(g('tjm').lv, 'dans');
  assert.equal(B.compare(ref, { tjm: 700 }, 'confirme').find(r => r.k === 'tjm').lv, 'au-dessus');
});
test('fourchette personnalisée prioritaire ; valeur absente = pas assez de données', () => {
  const ref = B.resolve('gen', { ratios: { marge: [10, 20] } });
  assert.deepEqual(ref.ratios.marge, [10, 20]);
  assert.equal(B.compare(ref, { marge: null }, 'confirme')[0].verdict, 'Pas assez de données');
});
test('relance : trois niveaux et mention légale à partir du niveau 2', () => {
  const o = { num: 'FAC-1', client: 'X', ttc: 1200, ht: 1000, date: '2026-10-01', due: '2026-10-31', late: 20, company: 'Studio', iban: 'FR76' };
  assert.match(M.relance({ ...o, stage: 1 }).subject, /Rappel amiable/);
  assert.doesNotMatch(M.relance({ ...o, stage: 1 }).text, /40 €/);
  assert.match(M.relance({ ...o, stage: 2 }).text, /40 €/);
  assert.match(M.relance({ ...o, stage: 3 }).subject, /Mise en demeure/);
  assert.match(M.relance({ ...o, stage: 1, payUrl: 'https://pay.example/x' }).text, /https:\/\/pay\.example\/x/);
});
test('html d\'email : échappement', () => assert.doesNotMatch(M.html('<script>x</script>'), /<script>/));
