const test = require('node:test'), assert = require('node:assert/strict'), crypto = require('node:crypto');

/* faux Firestore + Resend + Google, sur fetch */
function setup() {
  const kp = crypto.generateKeyPairSync('rsa', { modulusLength: 2048 });
  const pem = kp.privateKey.export({ type: 'pkcs8', format: 'pem' });
  const fs = new Map(), mails = [], calls = [];
  const jwk = Object.assign(kp.publicKey.export({ format: 'jwk' }), { kid: 'k1' });
  globalThis.fetch = async (url, o = {}) => {
    url = String(url); calls.push(url);
    const R = (b, status = 200) => ({ ok: status < 300, status, json: async () => b });
    if (url.includes('oauth2.googleapis.com')) return R({ access_token: 'tok', expires_in: 3600 });
    if (url.includes('service_accounts/v1/jwk')) return R({ keys: [jwk] });
    if (url.includes('api.resend.com')) { const b = JSON.parse(o.body); if (o.headers.Authorization !== 'Bearer rk') return R({ message: 'bad key' }, 401); mails.push(b); return R({ id: 'm1' }); }
    const m = /documents\/(.+)$/.exec(url);
    if (m) {
      const path = decodeURIComponent(m[1]);
      if ((o.method || 'GET') === 'GET') { const v = fs.get(path); if (!v) return R({}, 404); const f = {}; Object.entries(v).forEach(([k, x]) => f[k] = typeof x === 'number' ? { integerValue: String(x) } : { stringValue: x }); return R({ fields: f }); }
      const f = JSON.parse(o.body).fields, v = {}; Object.entries(f).forEach(([k, x]) => v[k] = x.stringValue != null ? x.stringValue : +x.integerValue); fs.set(path, v); return R({});
    }
    throw new Error('url inattendue ' + url);
  };
  const sign = (claims, k = kp.privateKey) => { const b = o => Buffer.from(JSON.stringify(o)).toString('base64url'), u = b({ alg: 'RS256', kid: 'k1', typ: 'JWT' }) + '.' + b(claims); return u + '.' + crypto.sign('sha256', Buffer.from(u), k).toString('base64url'); };
  const env = { FIREBASE_PROJECT: 'proj', SA_JSON: JSON.stringify({ client_email: 'sa@proj.iam', private_key: pem }), RESEND_API_KEY: 'rk', MAIL_FROM: 'factures@exemple.fr', OWNER_EMAIL: 'boss@exemple.fr', ALLOWED_ORIGINS: 'https://app.exemple.fr', STRIPE_WEBHOOK_SECRET: 'whsec', PAY_HOOK_KEY: 'k3y' };
  return { fs, mails, calls, env, sign };
}
const digest = (over = {}) => JSON.stringify({
  at: Date.parse('2026-11-30T05:00:00Z'), asOf: '2026-11-30',
  companies: [Object.assign({
    id: 'c1', name: 'Studio', numbers: { 'facture-2026': 9 }, tiers: { ACME: 'compta@acme.fr' }, tinfo: { ACME: { addr: '1 rue X' } },
    cfg: { alertOn: true, relOn: true, reportOn: true, reportDay: 1, alertTo: 'moi@studio.fr', reportTo: 'moi@studio.fr', relCc: true },
    legal: { raison: 'Studio SASU', iban: 'FR7612345', email: 'moi@studio.fr' }, payTpl: 'https://pay.example/p?r={ref}&m={ttc}',
    alerts: [{ l: 'warn', m: 'Trésorerie sous 2 000 €' }], events: [], cash: { cur: 5000, prev: 9000 },
    unpaid: [{ key: 'doc:FAC-2026-001', num: 'FAC-2026-001', client: 'ACME', to: 'compta@acme.fr', ttc: 1200, ht: 1000, date: '2026-10-01', due: '2026-10-31' }],
    abo: [{ id: 'a1', label: 'Maintenance', client: 'ACME', ht: 800, rate: 20, freq: 'mensuel', start: '2026-01-15', auto: 'envoyer', autoFrom: '2026-11-01', done: [], terms: 30 }],
    report: { ym: '2026-10', label: 'octobre 2026', data: { company: 'Studio', label: 'octobre 2026', asOf: '2026-11-30', kpi: { ca: 1, charges: 1, result: 0, ytdResult: 0, cash: 5, ytdCa: 1, receivables: 0, overdueN: 0, overdueTtc: 0, tvaNet: 0 }, months: [] } }
  }, over)]
});

test('cron : facture récurrente envoyée avec PDF, relance, alerte, rapport ; rien n\'est renvoyé le lendemain', async () => {
  const { fs, mails, env } = setup(); const W = await import('../worker/index.mjs');
  fs.set('digest/main', { json: digest() });
  const r = await W.runDaily(env, '2026-11-30');
  assert.deepEqual(r.failed, []); assert.equal(r.done, 4);
  const inv = mails.find(m => /Facture FAC-2026-010/.test(m.subject));
  assert.ok(inv, 'facture envoyée avec le bon numéro (après 9 existantes)'); assert.deepEqual(inv.to, ['compta@acme.fr']);
  assert.equal(inv.attachments[0].filename, 'FAC-2026-010.pdf'); assert.match(Buffer.from(inv.attachments[0].content, 'base64').toString('latin1'), /^%PDF-1\.4/);
  assert.match(inv.text, /https:\/\/pay\.example\/p\?r=c1_FAC-2026-010&m=960\.00/);
  assert.ok(mails.some(m => /Rappel amiable|Relance/.test(m.subject) && m.to[0] === 'compta@acme.fr' && m.cc[0] === 'moi@studio.fr'));
  assert.ok(mails.some(m => /Alertes de trésorerie/.test(m.subject) && /baissé de 44 %/.test(m.text)));
  const rep = mails.find(m => /Rapport mensuel/.test(m.subject)); assert.match(Buffer.from(rep.attachments[0].content, 'base64').toString('latin1'), /^%PDF/);
  const inbox = [...fs.entries()].filter(([k]) => k.startsWith('inbox/')).map(([, v]) => JSON.parse(v.json));
  const d = inbox.find(i => i.kind === 'doc'); assert.equal(d.sent, true); assert.equal(d.doc.num, 'FAC-2026-010'); assert.equal(d.doc.abo, 'a1');
  const n = mails.length, r2 = await W.runDaily(env, '2026-12-01');
  assert.equal(mails.filter(m => /Facture FAC/.test(m.subject)).length, 1, 'pas de doublon de facture');
  assert.equal(r2.failed.length, 0); assert.ok(!mails.slice(n).some(m => /Facture FAC|Rapport/.test(m.subject)));
});
test('régie sans temps saisi : brouillon, jamais envoyée au client', async () => {
  const { fs, mails, env } = setup(); const W = await import('../worker/index.mjs');
  fs.set('digest/main', { json: digest({ cfg: {}, unpaid: [], report: null, abo: [{ id: 'a2', label: 'Mission', client: 'ACME', mode: 'regie', tjm: 600, qty: 8, rate: 20, freq: 'mensuel', start: '2026-01-15', auto: 'envoyer', autoFrom: '2026-11-01', done: [], terms: 30 }] }) });
  const r = await W.runDaily(env, '2026-11-30'); assert.equal(r.failed.length, 0);
  assert.equal(mails.length, 0);
  const d = [...fs.entries()].find(([k]) => k.startsWith('inbox/'));
  const it = JSON.parse(d[1].json); assert.equal(it.sent, false); assert.equal(it.doc.status, 'brouillon'); assert.match(it.note, /estimée/);
});
test('échec d\'envoi : rien n\'est marqué, nouvel essai au prochain passage', async () => {
  const { fs, mails, env } = setup(); const W = await import('../worker/index.mjs');
  fs.set('digest/main', { json: digest({ cfg: {}, unpaid: [], report: null }) });
  env.RESEND_API_KEY = 'mauvaise';
  const r = await W.runDaily(env, '2026-11-30'); assert.equal(r.done, 0); assert.equal(r.failed.length, 1); assert.ok(!fs.has('worker/state'));
  env.RESEND_API_KEY = 'rk'; const r2 = await W.runDaily(env, '2026-12-01'); assert.equal(r2.done, 1); assert.equal(mails.length, 1);
});
test('/send : jeton valide + membre éditeur requis', async () => {
  const { fs, mails, env, sign } = setup(); const W = await import('../worker/index.mjs');
  const now = Math.floor(Date.now() / 1000), good = { aud: 'proj', iss: 'https://securetoken.google.com/proj', sub: 'u', exp: now + 600, iat: now, email: 'boss@exemple.fr', email_verified: true };
  const call = (tok, origin = 'https://app.exemple.fr', body = { to: ['a@b.fr'], subject: 's', text: 't' }) => W.handle(new Request('https://w/send', { method: 'POST', headers: { Origin: origin, Authorization: 'Bearer ' + tok }, body: JSON.stringify(body) }), env);
  assert.equal((await call(sign(good))).status, 200); assert.equal(mails.length, 1);
  assert.equal((await call(sign(good), 'https://pirate.example')).status, 403);
  assert.equal((await call(sign({ ...good, exp: now - 5 }))).status, 401);
  assert.equal((await call(sign({ ...good, email_verified: false }))).status, 401);
  assert.equal((await call(sign({ ...good, aud: 'autre' }))).status, 401);
  assert.equal((await call(sign(good).slice(0, -4) + 'AAAA')).status, 401);
  const other = { ...good, email: 'lecteur@exemple.fr' };
  assert.equal((await call(sign(other))).status, 403);
  fs.set('members/lecteur@exemple.fr', { role: 'viewer' }); assert.equal((await call(sign(other))).status, 403);
  fs.set('members/lecteur@exemple.fr', { role: 'editor' }); assert.equal((await call(sign(other))).status, 200);
  assert.equal((await call(sign(good), 'https://app.exemple.fr', { to: ['pas-un-email'], subject: 's', text: 't' })).status, 400);
  const rate = mails.length; assert.equal(rate, 2);
});
test('webhook Stripe : signature vérifiée, paiement déposé dans la boîte de réception', async () => {
  const { fs, env } = setup(); const W = await import('../worker/index.mjs');
  const ev = JSON.stringify({ type: 'checkout.session.completed', data: { object: { id: 'cs_1', payment_status: 'paid', currency: 'eur', amount_total: 120000, client_reference_id: 'c1_FAC-2026-001' } } });
  const sig = (raw, t = Math.floor(Date.now() / 1000)) => 't=' + t + ',v1=' + crypto.createHmac('sha256', 'whsec').update(t + '.' + raw).digest('hex');
  const post = (raw, s) => W.handle(new Request('https://w/hook/stripe', { method: 'POST', headers: { 'Stripe-Signature': s }, body: raw }), env);
  assert.equal((await post(ev, 't=1,v1=00')).status, 400);
  assert.equal((await post(ev, sig(ev, 1000))).status, 400, 'horodatage trop ancien');
  assert.equal((await post(ev, sig(ev))).status, 200);
  const it = JSON.parse([...fs.entries()].find(([k]) => k.startsWith('inbox/p'))[1].json);
  assert.deepEqual([it.kind, it.co, it.num, it.amount, it.provider], ['pay', 'c1', 'FAC-2026-001', 1200, 'stripe']);
  await post(ev, sig(ev)); assert.equal([...fs.keys()].filter(k => k.startsWith('inbox/p')).length, 1, 'idempotent');
});
test('webhook générique : clé requise', async () => {
  const { fs, env } = setup(); const W = await import('../worker/index.mjs');
  const post = (k, b) => W.handle(new Request('https://w/hook/pay?key=' + k, { method: 'POST', body: JSON.stringify(b) }), env);
  assert.equal((await post('x', { ref: 'c1_FAC-1', amount: 5 })).status, 401);
  assert.equal((await post('k3y', { ref: 'c1_FAC-1', amount: 5, date: '2026-11-20' })).status, 200);
  assert.equal(JSON.parse([...fs.entries()].find(([k]) => k.startsWith('inbox/'))[1].json).at, '2026-11-20');
});
