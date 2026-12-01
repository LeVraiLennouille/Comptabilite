/* lc-plan.js : logique de planification des envois automatiques (pure, sans accès réseau ni stockage).
   Partagée entre l'application (navigateur : génération des factures récurrentes, notifications)
   et le worker d'envoi (cron quotidien), pour que les deux décident exactement de la même façon.
   Entrée : le « digest » (résumé de la comptabilité écrit par l'application dans digest/main),
            l'état du worker (ce qui a déjà été envoyé), la date du jour.
   Sortie : la liste des actions à faire. Le worker les exécute puis les marque avec mark().
   Utilisable dans le navigateur (window.LCPlan) et dans Node / Cloudflare (tests inclus). */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.LCPlan = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';
  const FQ = { mensuel: 1, trimestriel: 3, annuel: 12 };
  const MONTHS = ['janvier', 'février', 'mars', 'avril', 'mai', 'juin', 'juillet', 'août', 'septembre', 'octobre', 'novembre', 'décembre'];
  const DEF = { alertOn: false, alertTo: '', cashDrop: 25, eventDays: 7, relOn: false, relDays: [3, 15, 35], relMax: 2, relCc: true, reportOn: false, reportDay: 3, reportTo: '', notify: false };
  const EMAIL = /^[^\s@,;]+@[^\s@,;]+\.[^\s@,;]{2,}$/;

  const pad = n => String(n).padStart(2, '0');
  function addDays(iso, n) { const d = new Date(iso + 'T00:00:00Z'); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); }
  function addMonths(iso, n) {
    const [y, m, d] = iso.split('-').map(Number), t = y * 12 + (m - 1) + n, yy = Math.floor(t / 12), mm = t % 12;
    const dim = new Date(Date.UTC(yy, mm + 1, 0)).getUTCDate();
    return yy + '-' + pad(mm + 1) + '-' + pad(Math.min(d, dim));
  }
  const daysBetween = (a, b) => Math.round((Date.parse(b + 'T00:00:00Z') - Date.parse(a + 'T00:00:00Z')) / 864e5);
  const fd = s => { const [y, m, d] = String(s).split('-'); return d + '/' + m + '/' + y; };
  const monthLabel = ym => MONTHS[+ym.slice(5, 7) - 1] + ' ' + ym.slice(0, 4);
  const num2 = v => String(Math.round(v * 100) / 100).replace('.', ',');
  const cfgOf = co => Object.assign({}, DEF, (co && co.cfg) || {});
  const validEmail = s => EMAIL.test(String(s || '').trim());
  /* liste d'adresses séparées par virgule, point-virgule ou espace : seules les valides sont gardées */
  const emails = s => String(s || '').split(/[\s,;]+/).map(x => x.trim()).filter(validEmail);

  function hash(s) { let h = 0x811c9dc5; for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 0x01000193) >>> 0; } return h.toString(36); }

  /* ---------- niveaux de relance ---------- */
  const DEFAULT_DAYS = [3, 15, 35];
  const stageFor = (late, days) => { const d = days && days.length === 3 ? days : DEFAULT_DAYS; return late >= d[2] ? 3 : late >= d[1] ? 2 : late >= d[0] ? 1 : 0; };

  /* ---------- factures récurrentes ---------- */
  function aboDates(a, upTo) {
    const out = [], st = FQ[a.freq] || 1;
    for (let k = 0; k < 400; k++) { const d = addMonths(a.start, k * st); if (d > upTo || (a.end && d > a.end)) break; out.push(d); }
    return out;
  }
  /* mois (AAAA-MM) couverts par une facture de régie émise à la date dt : les mois qui précèdent l'échéance */
  function aboPeriod(a, dt) {
    const k = FQ[a.freq] || 1, out = [];
    for (let i = k; i >= 1; i--) out.push(addMonths(dt.slice(0, 8) + '01', -i).slice(0, 7));
    return out;
  }
  const periodLabel = per => per.length === 1 ? monthLabel(per[0]) : monthLabel(per[0]) + ' à ' + monthLabel(per[per.length - 1]);

  /* lignes de facture d'un contrat : forfait (montant fixe) ou régie (jours × TJM) */
  function aboLines(a, dt) {
    const rate = +a.rate || 0;
    if (a.mode === 'regie') {
      const per = aboPeriod(a, dt);
      let n = null, s = 0;
      if (a.useTime !== false && a.days) per.forEach(ym => { if (a.days[ym] != null) { s += +a.days[ym]; n = s; } });
      let est = false;
      if (n == null) { n = (+a.qty || 0) * per.length; est = true; }
      n = Math.round(n * 100) / 100;
      if (!(n > 0)) return { skip: true, reason: 'aucun jour à facturer sur ' + periodLabel(per) };
      const unit = a.unit || 'jour';
      return { est, qty: n, per, lines: [{ d: a.label + ' – régie ' + periodLabel(per) + ' (' + num2(n) + ' ' + unit + (unit === 'jour' && n > 1 ? 's' : '') + ')', q: n, u: unit, pu: +a.tjm || +a.ht || 0, rate }] };
    }
    return { est: false, lines: [{ d: a.label + ' – échéance du ' + fd(dt), q: 1, u: 'forfait', pu: +a.ht || 0, rate }] };
  }
  /* document de facture pour l'échéance dt. ctx : { id, num } */
  function aboInvoice(a, dt, ctx) {
    const L = aboLines(a, dt);
    if (L.skip) return { skip: true, reason: L.reason };
    return {
      est: L.est,
      doc: { id: ctx.id, type: 'facture', num: ctx.num, client: a.client, date: dt, terms: +a.terms || 0, status: 'brouillon', lines: L.lines, notes: L.est ? 'Quantité estimée : aucun temps saisi sur la période, à ajuster avant envoi.' : '', ref: a.act || '', entryIds: [], abo: a.id, aboDate: dt }
    };
  }
  const nextNumber = (co, state, type, year) => {
    const key = type + '-' + year, base = (co.numbers && co.numbers[key]) || 0, seen = ((state.seq || {})[co.id + ':' + key]) || 0;
    return Math.max(base, seen) + 1;
  };
  const PFX = { devis: 'DEV', facture: 'FAC', avoir: 'AVO' };
  const numberText = (type, year, n) => PFX[type] + '-' + year + '-' + String(n).padStart(3, '0');

  /* ---------- alertes ---------- */
  function alertItems(co, today) {
    const c = cfgOf(co), items = (co.alerts || []).map(a => ({ l: a.l === 'bad' ? 'bad' : 'warn', m: a.m }));
    const k = co.cash;
    if (c.cashDrop > 0 && k && k.prev > 0 && k.cur < k.prev * (1 - c.cashDrop / 100)) {
      const pct = Math.round((1 - k.cur / k.prev) * 100);
      items.push({ l: 'warn', m: 'La trésorerie a baissé de ' + pct + ' % depuis le mois dernier (' + Math.round(k.prev).toLocaleString('fr-FR') + ' € → ' + Math.round(k.cur).toLocaleString('fr-FR') + ' € TTC).' });
    }
    const events = (co.events || []).filter(e => e.date >= today && daysBetween(today, e.date) <= c.eventDays).slice(0, 12);
    return { items, events, hash: hash(items.map(i => i.m).join('|') + '#' + events.map(e => e.date + e.label).join('|')) };
  }

  /* ---------- relances ---------- */
  function relances(co, state, today) {
    const c = cfgOf(co), out = [];
    (co.unpaid || []).forEach(u => {
      if (!u.due || u.due >= today) return;
      const late = daysBetween(u.due, today), stage = stageFor(late, c.relDays);
      if (!stage || stage <= Math.max((((state.rel || {})[co.id + ':' + u.key]) || 0), u.stage || 0)) return;
      out.push({ t: 'relance', co: co.id, u, late, stage, manual: stage > c.relMax, to: validEmail(u.to) ? u.to.trim() : '' });
    });
    return out;
  }

  /* ---------- rapport mensuel ---------- */
  function reportDue(co, state, today) {
    const c = cfgOf(co), r = co.report;
    if (!c.reportOn || !r || !r.ym || !r.data) return null;
    if (+today.slice(8, 10) < c.reportDay) return null;
    if (((state.report || {})[co.id + ':' + r.ym])) return null;
    return { t: 'report', co: co.id, ym: r.ym, label: r.label || monthLabel(r.ym), data: r.data };
  }

  /* ---------- plan complet ---------- */
  /* digest : { at, asOf, companies:[{ id, name, cfg, legal, alerts, events, cash, unpaid, abo, numbers, report, tiers }] } */
  function plan(digest, state, today) {
    state = state || {};
    const actions = [], notes = [], seqUsed = {};
    (digest.companies || []).forEach(co => {
      const c = cfgOf(co), age = digest.at ? Math.floor((Date.parse(today + 'T12:00:00Z') - digest.at) / 864e5) : 0;
      /* 1. factures récurrentes à envoyer automatiquement */
      (co.abo || []).forEach(a => {
        if (a.auto !== 'envoyer') return;
        const from = a.autoFrom || a.start, done = new Set(a.done || []);
        aboDates(a, today).forEach(dt => {
          const key = co.id + ':' + a.id + ':' + dt;
          if (dt < from || done.has(dt) || (state.abo || {})[key]) return;
          const year = dt.slice(0, 4), sk = co.id + ':facture-' + year;
          const n = Math.max(nextNumber(co, state, 'facture', year), (seqUsed[sk] || 0) + 1);
          const r = aboInvoice(a, dt, { id: 'w' + hash(key + n) + n, num: numberText('facture', year, n) });
          if (r.skip) { actions.push({ t: 'skip', co: co.id, kind: 'abo', key, msg: 'Facture récurrente « ' + a.label + ' » du ' + fd(dt) + ' non créée : ' + r.reason + '.' }); return; }
          seqUsed[sk] = n;
          const to = emails(a.to || (co.tiers || {})[a.client] || '');
          const draft = r.est && a.mode === 'regie';        /* quantité estimée : jamais envoyée sans relecture */
          actions.push({ t: 'abo', co: co.id, a, dt, key, doc: r.doc, to, send: !draft && to.length > 0, draft, seq: { key: sk, n } });
        });
      });
      /* 2. relances de factures échues */
      if (c.relOn) relances(co, state, today).forEach(r => actions.push(r));
      /* 3. alertes de trésorerie et d'échéances */
      if (c.alertOn) {
        const al = alertItems(co, today);
        if (al.items.length || al.events.length) {
          const last = (state.alert || {})[co.id], urgent = al.items.some(i => i.l === 'bad'), every = urgent ? 3 : 7;
          if (!last || last.h !== al.hash || daysBetween(last.at, today) >= every) actions.push({ t: 'alert', co: co.id, items: al.items, events: al.events, hash: al.hash });
        }
        if (age > 45) notes.push({ co: co.id, msg: 'Les données de ' + co.name + ' n\'ont pas été synchronisées depuis ' + age + ' jours : alertes possiblement périmées.' });
      }
      /* 4. rapport mensuel */
      const rp = reportDue(co, state, today);
      if (rp) actions.push(rp);
    });
    return { actions, notes };
  }

  /* enregistre dans l'état ce qui vient d'être fait (appelé après un envoi réussi) */
  function mark(state, a, today) {
    state.abo = state.abo || {}; state.rel = state.rel || {}; state.alert = state.alert || {}; state.report = state.report || {}; state.seq = state.seq || {};
    if (a.t === 'abo') { state.abo[a.key] = today; if (a.seq) state.seq[a.seq.key] = Math.max(state.seq[a.seq.key] || 0, a.seq.n); }
    else if (a.t === 'skip') state.abo[a.key] = today;
    else if (a.t === 'relance') state.rel[a.co + ':' + a.u.key] = a.stage;
    else if (a.t === 'alert') state.alert[a.co] = { h: a.hash, at: today };
    else if (a.t === 'report') state.report[a.co + ':' + a.ym] = today;
    return state;
  }
  /* purge les entrées anciennes pour que l'état reste petit */
  function prune(state, today) {
    const cut = addDays(today, -400);
    ['abo', 'report'].forEach(k => { Object.keys(state[k] || {}).forEach(x => { if (state[k][x] < cut) delete state[k][x]; }); });
    return state;
  }

  return { FQ, DEF, MONTHS, cfgOf, validEmail, emails, hash, addDays, addMonths, daysBetween, monthLabel, stageFor, aboDates, aboPeriod, aboLines, aboInvoice, nextNumber, numberText, alertItems, relances, reportDue, plan, mark, prune };
});
