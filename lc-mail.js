/* lc-mail.js : textes des emails (factures, relances, alertes, rapports).
   Partagé entre l'application (navigateur) et le worker d'envoi (Node / Cloudflare), pour que
   les messages envoyés automatiquement soient identiques à ceux que vous envoyez à la main. */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.LCMail = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';
  const nf = v => { const n = Math.abs(v) < 0.005 ? 0 : v, s = Math.abs(n).toFixed(2).replace('.', ','); return (n < 0 ? '-' : '') + s.replace(/\B(?=(\d{3})+(?!\d))/g, ' '); };
  const eur = v => nf(v) + ' €';
  const fd = s => { const [y, m, d] = String(s).split('-'); return d + '/' + m + '/' + y; };
  const STAGE = { 1: 'Rappel amiable', 2: 'Relance', 3: 'Mise en demeure' };
  const DEFAULT_DAYS = [3, 15, 35];
  /* niveau de relance atteint pour un retard donné (jours) : 0 = pas encore */
  const stageFor = (late, days) => { const d = days && days.length === 3 ? days : DEFAULT_DAYS; return late >= d[2] ? 3 : late >= d[1] ? 2 : late >= d[0] ? 1 : 0; };
  const sign = o => o.company || o.raison || '';
  const LEGAL = 'Pour rappel, tout retard de paiement entraîne des pénalités de retard (trois fois le taux d\'intérêt légal) et une indemnité forfaitaire de 40 € pour frais de recouvrement.';

  /* o : { stage, num, client, ttc, ht, date, due, late, payUrl, iban, bic, company } */
  function relance(o) {
    const st = STAGE[o.stage] || 'Relance';
    const pen = o.stage === 3 ? ' L\'indemnité forfaitaire de recouvrement de 40 € et les pénalités de retard sont désormais exigibles.' : '';
    const pay = o.payUrl ? 'Vous pouvez régler en ligne : ' + o.payUrl + '\n\n' : '';
    const vir = o.iban ? ' par virement sur l\'IBAN ' + o.iban + (o.bic ? ' (BIC ' + o.bic + ')' : '') : '';
    const text = 'Bonjour,\n\nSauf erreur de ma part, la facture ' + o.num + (o.date ? ' du ' + fd(o.date) : '') + ', d\'un montant de ' + eur(o.ttc) + ' TTC' + (o.ht != null ? ' (' + eur(o.ht) + ' HT)' : '') + ', est arrivée à échéance le ' + fd(o.due) + ' et reste impayée à ce jour (' + o.late + ' jours de retard).' + pen + '\n\nPouvez-vous procéder à son règlement dans les meilleurs délais' + vir + ' ?\n\n' + pay + (o.stage >= 2 ? LEGAL + '\n\n' : '') + 'Si le règlement est déjà parti, merci de ne pas tenir compte de ce message.\n\nCordialement,\n' + sign(o);
    return { subject: st + ' – facture ' + o.num, text };
  }

  /* o : { type:'facture'|'devis'|'avoir', num, client, ttc, due, payUrl, iban, bic, company, note } */
  function invoice(o) {
    const t = { facture: 'Facture', devis: 'Devis', avoir: 'Avoir' }[o.type] || 'Facture';
    let text = 'Bonjour,\n\nVeuillez trouver ci-joint ' + (o.type === 'devis' ? 'le devis' : o.type === 'avoir' ? 'l\'avoir' : 'la facture') + ' ' + o.num + ' d\'un montant de ' + eur(o.ttc) + ' TTC' + (o.type === 'facture' && o.due ? ', à régler avant le ' + fd(o.due) : '') + '.\n\n';
    if (o.type === 'facture') {
      if (o.payUrl) text += 'Vous pouvez la régler en ligne en un clic : ' + o.payUrl + '\n\n';
      if (o.iban) text += 'Ou par virement : IBAN ' + o.iban + (o.bic ? ' (BIC ' + o.bic + ')' : '') + ', en indiquant ' + o.num + ' en référence.\n\n';
    }
    if (o.type === 'devis') text += 'Pour l\'accepter, il suffit de me le retourner daté et signé, avec la mention « Bon pour accord ».\n\n';
    if (o.note) text += o.note + '\n\n';
    text += 'Je reste disponible pour toute question.\n\nCordialement,\n' + sign(o);
    return { subject: t + ' ' + o.num + (sign(o) ? ' – ' + sign(o) : ''), text };
  }

  /* o : { company, items:[{l:'bad'|'warn', m}], events:[{date,label,amt}] } */
  function alert(o) {
    const L = ['Bonjour,', '', 'Voici les points d\'attention de ' + o.company + ' à ce jour :', ''];
    (o.items || []).forEach(a => L.push((a.l === 'bad' ? '[Urgent] ' : '• ') + a.m));
    if ((o.events || []).length) { L.push('', 'Échéances à venir :'); o.events.forEach(e => L.push('• ' + fd(e.date) + ' : ' + e.label + (e.amt ? ' (' + eur(e.amt) + ')' : ''))); }
    L.push('', 'Message automatique de Compta Pilote. Réglez les seuils d\'alerte dans Envois et alertes.');
    const urgent = (o.items || []).some(a => a.l === 'bad');
    return { subject: (urgent ? '[Urgent] ' : '') + 'Alertes de trésorerie et échéances – ' + o.company, text: L.join('\n') };
  }

  function report(o) {
    return { subject: 'Rapport mensuel ' + o.label + ' – ' + o.company, text: 'Bonjour,\n\nVous trouverez en pièce jointe le rapport mensuel de ' + o.company + ' pour ' + o.label + ' : chiffre d\'affaires, charges, trésorerie, créances et échéances.\n\nMessage automatique de Compta Pilote.' };
  }

  /* échappe un texte pour le corps HTML d'un email */
  const html = t => '<div style="font:14px/1.55 -apple-system,Segoe UI,Arial,sans-serif;color:#17201E;white-space:pre-wrap">' + String(t).replace(/[&<>]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' }[c])).replace(/(https:\/\/[^\s<]+)/g, '<a href="$1">$1</a>') + '</div>';

  return { STAGE, DEFAULT_DAYS, stageFor, relance, invoice, alert, report, html, eur, fd };
});
