const test = require('node:test'), assert = require('node:assert/strict');
const R = require('../lc-read.js');

test('facture française : fournisseur, numéro, date, HT, TVA, TTC', () => {
  const t = `OVH SAS
2 rue Kellermann 59100 Roubaix
FACTURE N° FR-2026-004512
Date de facture : 12/11/2026
Date d'échéance : 12/12/2026
Hébergement web      1    41,67    41,67
Total HT : 41,67 €
TVA 20 % : 8,33 €
Total TTC : 50,00 €`;
  const r = R.parseInvoiceText(t, { self: ['Mon Studio'] });
  assert.equal(r.supplier, 'OVH SAS'); assert.equal(r.number, 'FR-2026-004512');
  assert.equal(r.date, '2026-11-12'); assert.equal(r.due, '2026-12-12'); assert.equal(r.delay, 30);
  assert.equal(r.ht, 41.67); assert.equal(r.tva, 8.33); assert.equal(r.ttc, 50); assert.equal(r.rate, 20);
  assert.equal(r.cat, '626');
});
test('seul le TTC et le taux sont lisibles : HT et TVA déduits', () => {
  const r = R.parseInvoiceText('Boulangerie Dupont\nTicket du 03/10/2026\nTVA 10 %\nTotal à payer 11,00 €', {});
  assert.equal(r.ttc, 11); assert.equal(r.ht, 10); assert.equal(r.tva, 1); assert.equal(r.rate, 10);
});
test('format anglo-saxon 1,234.56', () => {
  const r = R.parseInvoiceText('Figma Inc.\nInvoice date: 2026-09-01\nSubtotal 1,000.00\nVAT 20% 200.00\nTotal due 1,200.00', {});
  assert.equal(r.ht, 1000); assert.equal(r.tva, 200); assert.equal(r.ttc, 1200);
});
test('le nom de ma propre société n\'est jamais pris pour le fournisseur', () => {
  const r = R.parseInvoiceText('Facturé à Mon Studio SARL\nAdobe Systems France SAS\nTotal TTC 60,00\nTotal HT 50,00\nTVA 10,00', { self: ['Mon Studio'] });
  assert.match(r.supplier, /Adobe/);
});
test('fournisseur déjà connu reconnu en priorité', () => {
  const r = R.parseInvoiceText('Votre abonnement Notion Labs\nTotal TTC 10,00 €\nTotal HT 8,33 €\nTVA 1,67 €', { known: ['Notion Labs'] });
  assert.equal(r.supplier, 'Notion Labs'); assert.equal(r.conf.supplier, 'bonne');
});
test('texte vide : rien d\'inventé', () => {
  const r = R.parseInvoiceText('', {});
  assert.equal(r.ttc, null); assert.equal(r.ht, null);
});
