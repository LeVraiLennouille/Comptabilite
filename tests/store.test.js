const test = require('node:test'), assert = require('node:assert/strict');
const S = require('../lc-store.js');

function fakeDb() {
  const m = new Map(), writes = [];
  const doc = p => ({ async get() { const v = m.get(p); return { exists: v !== undefined, data: () => v }; }, async set(o) { m.set(p, JSON.parse(JSON.stringify(o))); writes.push(p); }, async delete() { m.delete(p); } });
  return { m, writes, doc };
}
const pack = async o => ({ v: 1, json: JSON.stringify(o) }), unpack = async d => JSON.parse(d.json);
const mk = () => ({ v: 3, active: 'c1', companies: [{ id: 'c1', data: { settings: { name: 'A' }, tiers: [{ n: 1 }], entries: [{ id: 'e1', date: '2025-03-01', ht: 1 }, { id: 'e2', date: '2026-02-01', ht: 2 }], docs: [{ id: 'd1', date: '2026-05-01' }], time: [], frais: [], audit: [{ t: Date.UTC(2025, 5, 1) }] } }] });

test('split puis merge redonne la même comptabilité', () => {
  const W = mk(), sp = S.split(W), back = S.merge(sp.main, sp.shards);
  assert.deepEqual(Object.keys(sp.shards).sort(), ['s_c1_2025', 's_c1_2026']);
  assert.equal(sp.main.companies[0].data.entries, undefined);
  assert.deepEqual(back.companies[0].data.entries.map(e => e.id), ['e1', 'e2']);
  assert.equal(back.companies[0].data.docs[0].id, 'd1'); assert.equal(back.companies[0].data.audit.length, 1);
});
test('enregistrer l\'année en cours ne réécrit pas les années passées', async () => {
  const db = fakeDb(), st = S.create({ db, pack, unpack }), W = mk();
  await st.save('ledger/main', W); assert.ok(db.writes.includes('ledger/s_c1_2025') && db.writes.includes('ledger/s_c1_2026'));
  db.writes.length = 0;
  W.companies[0].data.entries.push({ id: 'e3', date: '2026-07-01', ht: 3 });
  const w = await st.save('ledger/main', W);
  assert.deepEqual(w, ['s_c1_2026']); assert.ok(!db.writes.includes('ledger/s_c1_2025'));
  const r = await S.create({ db, pack, unpack }).load('ledger/main');
  assert.equal(r.W.companies[0].data.entries.length, 3);
});
test('gros document : découpé en morceaux et relu à l\'identique', async () => {
  const db = fakeDb(), st = S.create({ db, pack, unpack }), big = { a: 'x'.repeat(600000) + 'é' };
  const n = await st.put('history/1', big, { ts: 1 });
  assert.ok(n >= 3); assert.equal((await st.get('history/1')).a, big.a);
  assert.equal(db.m.get('history/1').ts, 1);
});
test('ancien format (un seul document) toujours lu, marqué legacy', async () => {
  const db = fakeDb(), W = mk(); db.m.set('ledger/main', await pack(W));
  const r = await S.create({ db, pack, unpack }).load('ledger/main');
  assert.equal(r.legacy, true); assert.equal(r.W.companies[0].data.entries.length, 2);
});
test('année vidée : son document est supprimé', async () => {
  const db = fakeDb(), st = S.create({ db, pack, unpack }), W = mk();
  await st.save('ledger/main', W); W.companies[0].data.entries = W.companies[0].data.entries.filter(e => e.date.startsWith('2026')); W.companies[0].data.audit = [];
  await st.save('ledger/main', W); assert.equal(db.m.has('ledger/s_c1_2025'), false);
});
test('pièce jointe : aller-retour par morceaux', async () => {
  const db = fakeDb(), b64 = 'QUJD'.repeat(400000);
  await S.putBlob(db, 'ledger/p_1', b64, { type: 'application/pdf', name: 'a.pdf' });
  const b = await S.getBlob(db, 'ledger/p_1'); assert.equal(b.b64, b64); assert.equal(b.name, 'a.pdf');
});
