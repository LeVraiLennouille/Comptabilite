/* lc-bench.js : repères sectoriels pour situer votre marge et votre TJM.
   IMPORTANT : ce sont des ordres de grandeur modifiables, pas des statistiques officielles.
   - Les fourchettes de TJM UX/UI viennent d'un baromètre public (source ci-dessous, mai 2026).
   - Les fourchettes de ratios (marge, EBE, résultat) sont des repères de bon sens par type d'activité :
     remplacez-les par ceux de votre expert-comptable, de la Banque de France ou de l'INSEE.
   Chaque valeur peut être surchargée dans l'application (S.bench). */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.LCBench = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';
  const SRC_TJM = { t: 'Freelance-Solution, TJM UX designer en France (mis à jour en mai 2026), d\'après Malt 2025, Hays 2026 et Morgan Philips 2025/2026', u: 'https://www.freelance-solution.fr/tarif-freelance/tjm-ux-designer/' };
  const SECTORS = {
    ux: {
      label: 'Design UX/UI freelance',
      tjm: { junior: [370, 490], confirme: [500, 680], senior: [680, 880], avg: 575, src: SRC_TJM, provinceDiscount: [10, 15] },
      ratios: { marge: [85, 100], ebe: [30, 60], net: [20, 45] }
    },
    conseil: {
      label: 'Conseil et services aux entreprises',
      tjm: null,
      ratios: { marge: [70, 95], ebe: [10, 30], net: [8, 22] }
    },
    game: {
      label: 'Studio de jeux vidéo',
      tjm: null,
      ratios: { marge: [60, 90], ebe: [0, 20], net: [-5, 12] }
    },
    commerce: {
      label: 'Commerce de détail',
      tjm: null,
      ratios: { marge: [25, 50], ebe: [3, 10], net: [1, 6] }
    },
    custom: { label: 'Mes propres repères', tjm: null, ratios: { marge: [0, 100], ebe: [0, 100], net: [0, 100] } }
  };
  const RATIO_LABELS = { marge: 'Taux de marge sur coûts variables', ebe: 'Taux d\'EBE (EBE ÷ CA)', net: 'Marge nette (résultat ÷ CA)' };
  const defaultSector = profile => profile === 'ux' ? 'ux' : profile === 'game' ? 'game' : 'conseil';

  function level(v, range) {
    if (v == null || isNaN(v) || !range) return null;
    if (v < range[0]) return 'sous';
    if (v > range[1]) return 'au-dessus';
    return 'dans';
  }
  const VERDICT = { sous: 'Sous le repère', dans: 'Dans la fourchette', 'au-dessus': 'Au-dessus du repère' };
  const gapPct = (v, range) => { if (v == null || !range) return null; const mid = (range[0] + range[1]) / 2; return mid ? (v - mid) / Math.abs(mid) * 100 : null; };

  /* surcharges : o = { sector, ratios:{marge:[a,b],...}, tjm:{junior:[..],...,avg} } */
  function resolve(profile, o) {
    o = o || {};
    const key = SECTORS[o.sector] ? o.sector : defaultSector(profile), base = SECTORS[key];
    const ratios = {};
    Object.keys(base.ratios).forEach(k => { const x = o.ratios && o.ratios[k]; ratios[k] = x && x.length === 2 && x.every(v => v !== '' && !isNaN(v)) ? [+x[0], +x[1]] : base.ratios[k]; });
    const tjm = base.tjm ? Object.assign({}, base.tjm, o.tjm || {}) : (o.tjm && o.tjm.avg ? Object.assign({ src: null }, o.tjm) : null);
    return { key, label: base.label, ratios, tjm, custom: !!(o.ratios && Object.keys(o.ratios).length) };
  }

  /* mine : { marge, ebe, net (en %), tjm (en €) } -> lignes de comparaison */
  function compare(ref, mine, tjmLevel) {
    const rows = [];
    Object.keys(ref.ratios).forEach(k => {
      const v = mine[k], r = ref.ratios[k], lv = level(v, r);
      rows.push({ k, label: RATIO_LABELS[k], v, ref: r, lv, verdict: lv ? VERDICT[lv] : 'Pas assez de données', gap: gapPct(v, r) });
    });
    if (ref.tjm) {
      const r = ref.tjm[tjmLevel || 'confirme'] || [ref.tjm.avg, ref.tjm.avg], lv = level(mine.tjm, r);
      rows.push({ k: 'tjm', label: 'TJM réel (' + ({ junior: 'junior', confirme: 'confirmé', senior: 'senior' }[tjmLevel || 'confirme']) + ')', v: mine.tjm, ref: r, lv, verdict: lv ? VERDICT[lv] : 'Pas assez de données', avg: ref.tjm.avg, gap: mine.tjm != null ? (mine.tjm - ref.tjm.avg) / ref.tjm.avg * 100 : null });
    }
    return rows;
  }
  return { SECTORS, RATIO_LABELS, SRC_TJM, defaultSector, resolve, compare, level, VERDICT };
});
