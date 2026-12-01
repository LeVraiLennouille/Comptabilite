/* Service d'envoi de Compta Pilote (Cloudflare Worker, plan gratuit suffisant).
   - POST /send        : envoie un email (avec pièces jointes) à la demande de l'application. Réservé aux membres éditeurs (jeton Firebase vérifié).
   - cron quotidien    : lit le résumé déposé par l'application (digest/main) et envoie ce qui est dû :
                         factures récurrentes, relances, alertes de trésorerie et d'échéances, rapport mensuel PDF.
   - POST /hook/stripe : reçoit « checkout.session.completed » de Stripe (signature vérifiée) et signale le paiement à l'application.
   - POST /hook/pay    : même chose pour un autre prestataire (clé secrète dans l'adresse).
   Les résultats (factures créées, paiements, journal) sont déposés dans la collection Firestore « inbox » ; l'application les lit à son ouverture.
   Aucune donnée n'est conservée ici : l'état (ce qui a déjà été envoyé) est dans Firestore, document worker/state. */
import Plan from '../lc-plan.js';
import Mail from '../lc-mail.js';
import PDF from '../pdfmini.js';

const enc = new TextEncoder();
const b64url = buf => { let s = ''; const u = new Uint8Array(buf); for (let i = 0; i < u.length; i += 8192) s += String.fromCharCode.apply(null, u.subarray(i, i + 8192)); return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, ''); };
const unb64url = s => { s = s.replace(/-/g, '+').replace(/_/g, '/'); s += '='.repeat((4 - s.length % 4) % 4); const b = atob(s), u = new Uint8Array(b.length); for (let i = 0; i < b.length; i++) u[i] = b.charCodeAt(i); return u; };
const json = (o, status = 200, h = {}) => new Response(JSON.stringify(o), { status, headers: { 'Content-Type': 'application/json', ...h } });
const today = () => new Date().toISOString().slice(0, 10);
const safeEq = (a, b) => { a = String(a); b = String(b); if (a.length !== b.length) return false; let d = 0; for (let i = 0; i < a.length; i++) d |= a.charCodeAt(i) ^ b.charCodeAt(i); return d === 0; };

/* ---------- Firestore (API REST, compte de service) ---------- */
let tokCache = null;
async function saToken(env) {
  if (tokCache && tokCache.exp > Date.now() + 60000) return tokCache.t;
  const sa = JSON.parse(env.SA_JSON), iat = Math.floor(Date.now() / 1000);
  const unsigned = b64url(enc.encode(JSON.stringify({ alg: 'RS256', typ: 'JWT' }))) + '.' + b64url(enc.encode(JSON.stringify({ iss: sa.client_email, scope: 'https://www.googleapis.com/auth/datastore', aud: 'https://oauth2.googleapis.com/token', iat, exp: iat + 3600 })));
  const der = unb64url(sa.private_key.replace(/-----[^-]+-----/g, '').replace(/\s+/g, '').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, ''));
  const key = await crypto.subtle.importKey('pkcs8', der, { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' }, false, ['sign']);
  const sig = await crypto.subtle.sign('RSASSA-PKCS1-v1_5', key, enc.encode(unsigned));
  const r = await fetch('https://oauth2.googleapis.com/token', { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body: 'grant_type=' + encodeURIComponent('urn:ietf:params:oauth:grant-type:jwt-bearer') + '&assertion=' + unsigned + '.' + b64url(sig) });
  if (!r.ok) throw new Error('Jeton Google refusé (' + r.status + ')');
  const j = await r.json(); tokCache = { t: j.access_token, exp: Date.now() + (j.expires_in || 3600) * 1000 }; return tokCache.t;
}
const docUrl = (env, path) => 'https://firestore.googleapis.com/v1/projects/' + env.FIREBASE_PROJECT + '/databases/(default)/documents/' + path;
async function fsGet(env, path) {
  const r = await fetch(docUrl(env, path), { headers: { Authorization: 'Bearer ' + await saToken(env) } });
  if (r.status === 404) return null;
  if (!r.ok) throw new Error('Firestore ' + path + ' : ' + r.status);
  const j = await r.json(), o = {};
  Object.entries(j.fields || {}).forEach(([k, v]) => { o[k] = v.stringValue != null ? v.stringValue : v.integerValue != null ? +v.integerValue : v.doubleValue != null ? v.doubleValue : v.booleanValue != null ? v.booleanValue : null; });
  return o;
}
async function fsSet(env, path, o) {
  const fields = {};
  Object.entries(o).forEach(([k, v]) => { fields[k] = typeof v === 'number' ? (Number.isInteger(v) ? { integerValue: String(v) } : { doubleValue: v }) : { stringValue: String(v) }; });
  const r = await fetch(docUrl(env, path), { method: 'PATCH', headers: { Authorization: 'Bearer ' + await saToken(env), 'Content-Type': 'application/json' }, body: JSON.stringify({ fields }) });
  if (!r.ok) throw new Error('Écriture Firestore ' + path + ' : ' + r.status);
}
const toInbox = (env, id, item) => fsSet(env, 'inbox/' + id, { kind: item.kind, json: JSON.stringify(item) });

/* ---------- jeton Firebase de la personne connectée ---------- */
let jwks = null;
const denied = m => Object.assign(new Error(m), { status: 401 });
async function verifyIdToken(env, token) {
  const [h, p, s] = String(token || '').split('.');
  if (!h || !p || !s) throw denied('jeton absent');
  const head = JSON.parse(new TextDecoder().decode(unb64url(h))), claims = JSON.parse(new TextDecoder().decode(unb64url(p)));
  if (head.alg !== 'RS256') throw denied('algorithme refusé');
  if (!jwks || jwks.exp < Date.now()) { const r = await fetch('https://www.googleapis.com/service_accounts/v1/jwk/securetoken@system.gserviceaccount.com'); if (!r.ok) throw denied('clés Google indisponibles'); jwks = { keys: (await r.json()).keys, exp: Date.now() + 3600e3 }; }
  const jwk = jwks.keys.find(k => k.kid === head.kid); if (!jwk) throw denied('clé inconnue');
  const key = await crypto.subtle.importKey('jwk', jwk, { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' }, false, ['verify']);
  if (!await crypto.subtle.verify('RSASSA-PKCS1-v1_5', key, unb64url(s), enc.encode(h + '.' + p))) throw denied('signature invalide');
  const now = Date.now() / 1000;
  if (claims.aud !== env.FIREBASE_PROJECT || claims.iss !== 'https://securetoken.google.com/' + env.FIREBASE_PROJECT || !claims.sub || claims.exp < now || claims.iat > now + 60) throw denied('jeton invalide');
  if (claims.email_verified !== true || !claims.email) throw denied('adresse non vérifiée');
  return String(claims.email).toLowerCase();
}
async function canSend(env, email) {
  if (email === String(env.OWNER_EMAIL || '').toLowerCase()) return true;
  const m = await fsGet(env, 'members/' + encodeURIComponent(email));
  return !!m && (m.role === 'admin' || m.role === 'editor');
}

/* ---------- email (Resend) ---------- */
async function sendMail(env, o) {
  const to = Plan.emails((o.to || []).join(',')), cc = Plan.emails((o.cc || []).join(','));
  if (!to.length) throw new Error('destinataire manquant');
  if (to.length > 5 || cc.length > 3) throw new Error('trop de destinataires');
  const name = String(o.fromName || '').replace(/[<>"\r\n,;]/g, ' ').trim().slice(0, 60);
  const att = (o.attachments || []).slice(0, 3).map(a => ({ filename: String(a.filename || 'piece.pdf').replace(/[^\w.\- ]+/g, '_').slice(0, 80), content: String(a.content || '') }));
  if (att.reduce((n, a) => n + a.content.length, 0) > 6e6) throw new Error('pièces jointes trop lourdes');
  const body = { from: name ? name + ' <' + env.MAIL_FROM + '>' : env.MAIL_FROM, to, subject: String(o.subject || '').slice(0, 200), text: String(o.text || '').slice(0, 20000), html: Mail.html(String(o.text || '').slice(0, 20000)) };
  if (cc.length) body.cc = cc;
  const rt = Plan.emails(o.replyTo || ''); if (rt[0]) body.reply_to = rt[0];
  if (att.length) body.attachments = att;
  const r = await fetch('https://api.resend.com/emails', { method: 'POST', headers: { Authorization: 'Bearer ' + env.RESEND_API_KEY, 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  if (!r.ok) { let m = ''; try { m = (await r.json()).message || ''; } catch (e) { } throw new Error('envoi refusé (' + r.status + ')' + (m ? ' : ' + m : '')); }
}

/* ---------- plan quotidien ---------- */
const totals = lines => { let h = 0, t = 0; lines.forEach(l => { const x = (+l.q || 0) * (+l.pu || 0); h += x; t += x * (1 + (+l.rate || 0) / 100); }); return { h, t }; };
const dueOf = (d, terms) => Plan.addDays(d, +terms || 0);
const payUrl = (co, num, doc, t, email) => {
  const u = String(co.payTpl || '').trim(); if (!/^https:\/\//i.test(u)) return '';
  return u.replace(/\{num\}/g, encodeURIComponent(num)).replace(/\{ttc\}/g, t.t.toFixed(2)).replace(/\{ht\}/g, t.h.toFixed(2)).replace(/\{client\}/g, encodeURIComponent(doc.client || '')).replace(/\{email\}/g, encodeURIComponent(email || '')).replace(/\{ref\}/g, encodeURIComponent(co.id + '_' + num));
};
const log = (env, co, k, m, extra) => toInbox(env, 'l' + Plan.hash(co + k + m + Date.now()), Object.assign({ kind: 'log', co, k, m, t: Date.now(), at: today() }, extra || {}));

async function exec(env, digest, a) {
  const co = digest.companies.find(c => c.id === a.co), cfg = Plan.cfgOf(co), name = co.name, L = co.legal || {};
  const owner = Plan.emails(cfg.alertTo || L.email), cc = cfg.relCc ? Plan.emails(L.email) : [];
  if (a.t === 'skip') { await log(env, co.id, 'facture', a.msg); return; }
  if (a.t === 'abo') {
    const D = a.doc, t = totals(D.lines), due = dueOf(D.date, D.terms), pu = payUrl(co, D.num, D, t, a.to[0]);
    if (a.send) {
      const m = Mail.invoice({ type: 'facture', num: D.num, client: D.client, ttc: t.t, due, payUrl: pu, iban: L.iban, bic: L.bic, company: L.raison || name });
      const pdf = PDF.invoice({ doc: D, legal: L, client: (co.tinfo || {})[D.client] || {}, company: L.raison || name, due, franchise: !!co.franchise, payUrl: pu, totals: t });
      await sendMail(env, { to: a.to, cc, subject: m.subject, text: m.text, fromName: L.raison || name, replyTo: L.email, attachments: [{ filename: D.num + '.pdf', content: btoa(String.fromCharCode.apply(null, Array.from(pdf))) }] });
    }
    D.status = a.send ? 'envoyé' : 'brouillon';
    await toInbox(env, 'd' + Plan.hash(co.id + D.id), { kind: 'doc', co: co.id, doc: D, sent: a.send, to: a.to, note: a.send ? '' : a.draft ? 'quantité estimée, à ajuster avant envoi' : 'pas d\'email destinataire', t: Date.now(), at: today() });
    return;
  }
  if (a.t === 'relance') {
    const u = a.u, m = Mail.relance({ stage: a.stage, num: u.num, client: u.client, ttc: u.ttc, ht: u.ht, date: u.date, due: u.due, late: a.late, payUrl: u.payUrl, iban: L.iban, bic: L.bic, company: L.raison || name });
    if (a.manual || !a.to) {
      if (!owner.length) throw new Error('destinataire manquant');
      const why = a.manual ? 'Niveau « ' + Mail.STAGE[a.stage] + ' » : à envoyer vous-même' : 'Adresse email du client manquante';
      await sendMail(env, { to: owner, subject: '[À faire] ' + m.subject + ' – ' + u.client, text: why + '.\n\nClient : ' + u.client + (a.to ? ' <' + a.to + '>' : '') + '\n\n----- Message prêt à envoyer -----\n\n' + m.text, fromName: name });
      await log(env, co.id, 'relance', why + ' : ' + u.num + ' (' + u.client + ')', { stage: a.stage });
    } else {
      await sendMail(env, { to: [a.to], cc, subject: m.subject, text: m.text, fromName: L.raison || name, replyTo: L.email });
      await log(env, co.id, 'relance', m.subject + ' envoyée à ' + a.to, { num: u.num, stage: a.stage });
    }
    return;
  }
  if (a.t === 'alert') {
    if (!owner.length) throw new Error('destinataire manquant');
    const m = Mail.alert({ company: name, items: a.items, events: a.events });
    await sendMail(env, { to: owner, subject: m.subject, text: m.text, fromName: name });
    await log(env, co.id, 'alerte', m.subject + ' envoyée à ' + owner.join(', '));
    return;
  }
  if (a.t === 'report') {
    const to = Plan.emails(cfg.reportTo || L.email); if (!to.length) throw new Error('destinataire manquant');
    const m = Mail.report({ company: name, label: a.label }), pdf = PDF.report(a.data);
    await sendMail(env, { to, subject: m.subject, text: m.text, fromName: name, attachments: [{ filename: 'rapport-' + a.ym + '.pdf', content: btoa(String.fromCharCode.apply(null, Array.from(pdf))) }] });
    await log(env, co.id, 'rapport', 'Rapport ' + a.label + ' envoyé à ' + to.join(', '));
  }
}

export async function runDaily(env, day = today()) {
  const dg = await fsGet(env, 'digest/main');
  if (!dg || !dg.json) return { skipped: 'aucun résumé déposé par l\'application' };
  const digest = JSON.parse(dg.json), st = await fsGet(env, 'worker/state');
  const state = st && st.json ? JSON.parse(st.json) : {};
  const { actions, notes } = Plan.plan(digest, state, day), res = { done: 0, failed: [], notes };
  for (const a of actions) {
    try { await exec(env, digest, a); Plan.mark(state, a, day); res.done++; }
    catch (e) { res.failed.push({ t: a.t, co: a.co, error: e.message }); console.error('action', a.t, e.message); }
  }
  Plan.prune(state, day);
  if (res.done) await fsSet(env, 'worker/state', { json: JSON.stringify(state), at: Date.now() });
  return res;
}

/* ---------- paiements en ligne ---------- */
async function stripeValid(secret, header, raw, tol = 300) {
  const p = {}; String(header || '').split(',').forEach(x => { const [k, v] = x.split('='); if (k === 'v1') (p.v1 = p.v1 || []).push(v); else p[k] = v; });
  if (!p.t || !p.v1 || Math.abs(Date.now() / 1000 - +p.t) > tol) return false;
  const key = await crypto.subtle.importKey('raw', enc.encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  const mac = Array.from(new Uint8Array(await crypto.subtle.sign('HMAC', key, enc.encode(p.t + '.' + raw)))).map(b => b.toString(16).padStart(2, '0')).join('');
  return p.v1.some(v => safeEq(v, mac));
}
function splitRef(ref) { const i = String(ref || '').indexOf('_'); return i > 0 ? { co: ref.slice(0, i), num: ref.slice(i + 1) } : { co: '', num: String(ref || '') }; }
const payItem = (o) => ({ kind: 'pay', co: o.co, num: o.num, amount: o.amount, provider: o.provider, ref: o.ref, t: Date.now(), at: o.at || today() });

export async function handle(req, env) {
  const url = new URL(req.url), origin = req.headers.get('Origin') || '', allowed = String(env.ALLOWED_ORIGINS || '').split(',').map(s => s.trim()).filter(Boolean);
  const cors = allowed.includes(origin) ? { 'Access-Control-Allow-Origin': origin, 'Access-Control-Allow-Headers': 'Authorization, Content-Type', 'Access-Control-Allow-Methods': 'POST, OPTIONS', 'Vary': 'Origin' } : {};
  if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers: cors });
  if (url.pathname === '/health') return json({ ok: true }, 200, cors);
  if (req.method !== 'POST') return json({ error: 'méthode non autorisée' }, 405, cors);
  try {
    if (url.pathname === '/send') {
      if (!origin || !allowed.includes(origin)) return json({ error: 'origine non autorisée' }, 403, cors);
      const email = await verifyIdToken(env, (req.headers.get('Authorization') || '').replace(/^Bearer /, ''));
      if (!await canSend(env, email)) return json({ error: 'droits d\'édition requis' }, 403, cors);
      const b = await req.json();
      await sendMail(env, { to: b.to, cc: b.cc, subject: b.subject, text: b.text, fromName: b.fromName, replyTo: b.replyTo, attachments: b.attachments });
      return json({ ok: true }, 200, cors);
    }
    if (url.pathname === '/hook/stripe') {
      if (!env.STRIPE_WEBHOOK_SECRET) return json({ error: 'non configuré' }, 501);
      const raw = await req.text();
      if (!await stripeValid(env.STRIPE_WEBHOOK_SECRET, req.headers.get('Stripe-Signature'), raw)) return json({ error: 'signature invalide' }, 400);
      const ev = JSON.parse(raw), s = ev.data && ev.data.object;
      if (ev.type === 'checkout.session.completed' && s && s.payment_status === 'paid' && s.client_reference_id) {
        if (String(s.currency || 'eur').toLowerCase() !== 'eur') return json({ ok: true, ignored: 'devise' });
        const { co, num } = splitRef(s.client_reference_id);
        await toInbox(env, 'p' + Plan.hash(String(s.id)), payItem({ co, num, amount: Math.round(s.amount_total) / 100, provider: 'stripe', ref: s.id }));
      }
      return json({ ok: true });
    }
    if (url.pathname === '/hook/pay') {
      if (!env.PAY_HOOK_KEY || !safeEq(url.searchParams.get('key') || '', env.PAY_HOOK_KEY)) return json({ error: 'clé invalide' }, 401);
      const b = await req.json(), r = splitRef(b.ref || b.num), amount = Math.round(+b.amount * 100) / 100;
      if (!r.num || !(amount > 0)) return json({ error: 'ref et amount requis' }, 400);
      await toInbox(env, 'p' + Plan.hash(String(b.id || r.num + amount + (b.date || ''))), payItem({ co: b.co || r.co, num: r.num, amount, provider: String(b.provider || 'externe').slice(0, 30), ref: String(b.id || ''), at: /^\d{4}-\d{2}-\d{2}$/.test(b.date || '') ? b.date : today() }));
      return json({ ok: true });
    }
    return json({ error: 'introuvable' }, 404, cors);
  } catch (e) { console.error(e); return json({ error: e.message }, e.status || 400, cors); }
}

export default {
  fetch: (req, env) => handle(req, env),
  scheduled: (ev, env, ctx) => { ctx.waitUntil(runDaily(env).then(r => console.log(JSON.stringify(r)))); }
};
