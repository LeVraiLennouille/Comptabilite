/* lc-read.js : lecture automatique des factures fournisseurs (PDF ou photo).
   - PDF avec texte : le texte est lu directement (pdf.js), sans reconnaissance de caractères.
   - PDF scanné ou photo : reconnaissance de caractères dans le navigateur (Tesseract.js).
   Le fichier ne quitte jamais l'appareil : seules les bibliothèques et les données de langue sont téléchargées.
   parseInvoiceText() est une fonction pure (testée sous Node) : texte brut -> fournisseur, date, HT, TVA, TTC. */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.LCRead = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';
  const RATES = [20, 10, 5.5, 2.1, 0];
  const AMT = /(?<![\d.,])-?\d{1,3}(?:,\d{3})+\.\d{2}(?![\d])|(?<![\d.,])-?\d{1,3}(?:[ .  ]\d{3})*[.,]\d{2}(?![\d])|(?<![\d.,])-?\d+[.,]\d{2}(?![\d])/g;
  const clean = t => String(t || '').replace(/[   ]/g, ' ').replace(/[ \t]+/g, ' ').replace(/\r/g, '');
  const toNum = s => {
    s = String(s).replace(/[\s  ]/g, '');
    const neg = s.startsWith('-'); s = s.replace('-', '');
    /* « 1.234,56 » (point milliers, virgule décimale) ou « 1,234.56 » */
    const lc = s.lastIndexOf(','), lp = s.lastIndexOf('.'), d = Math.max(lc, lp);
    const v = parseFloat(s.slice(0, d).replace(/[.,]/g, '') + '.' + s.slice(d + 1));
    return isNaN(v) ? NaN : (neg ? -v : v);
  };
  const r2 = v => Math.round(v * 100) / 100;
  const near = (a, b, tol) => Math.abs(a - b) <= (tol == null ? 0.02 : tol);
  const amountsIn = line => (line.match(AMT) || []).map(toNum).filter(v => !isNaN(v));

  const MONTHS = { janvier: 1, janv: 1, fevrier: 2, février: 2, fev: 2, févr: 2, mars: 3, avril: 4, avr: 4, mai: 5, juin: 6, juillet: 7, juil: 7, aout: 8, août: 8, septembre: 9, sept: 9, octobre: 10, oct: 10, novembre: 11, nov: 11, decembre: 12, décembre: 12, dec: 12, déc: 12 };
  function isoDate(d, m, y) {
    d = +d; m = +m; y = +y;
    if (y < 100) y += 2000;
    if (y < 1990 || y > 2100 || m < 1 || m > 12 || d < 1 || d > 31) return '';
    return y + '-' + String(m).padStart(2, '0') + '-' + String(d).padStart(2, '0');
  }
  function datesIn(line) {
    const out = []; let m;
    const re = /(\d{1,2})\s?[\/.\-]\s?(\d{1,2})\s?[\/.\-]\s?(\d{4}|\d{2})(?!\d)/g;
    while ((m = re.exec(line))) { const d = isoDate(m[1], m[2], m[3]); if (d) out.push(d); }
    const re2 = /(\d{1,2})(?:er)?\s+([A-Za-zéûèÉ.]+)\s+(\d{4})/g;
    while ((m = re2.exec(line))) { const mo = MONTHS[m[2].toLowerCase().replace(/\.$/, '')]; if (mo) { const d = isoDate(m[1], mo, m[3]); if (d) out.push(d); } }
    const re3 = /(\d{4})-(\d{2})-(\d{2})/g;
    while ((m = re3.exec(line))) { const d = isoDate(m[3], m[2], m[1]); if (d) out.push(d); }
    return out;
  }

  const L_TTC = /total\s*ttc|montant\s*ttc|net\s*[àa]\s*payer|total\s*[àa]\s*payer|total\s*g[ée]n[ée]ral|amount\s*due|total\s*due|grand\s*total|[àa]\s*r[ée]gler|montant\s*d[ûu]|total\s*\(?ttc|ttc\s*:|total\s*eur|total\s*incl|solde\s*d[ûu]|total\s*general/i;
  const L_HT = /total\s*ht|montant\s*ht|sous[-\s]?total|total\s*hors\s*tax|net\s*ht|subtotal|sub-total|total\s*excl|total\s*h\.t|base\s*ht|montant\s*hors/i;
  const L_TVA = /total\s*tva|montant\s*(?:de\s*la\s*)?tva|tva\s*(?:\(?\s*\d+[.,]?\d*\s*%\s*\)?)?\s*:?|\bvat\b|t\.v\.a/i;

  /* première somme d'une ligne dont le libellé correspond, sinon celle de la ligne suivante */
  function labeled(lines, re, skip) {
    const out = [];
    lines.forEach((ln, i) => {
      if (!re.test(ln) || (skip && skip.test(ln))) return;
      let a = amountsIn(ln.replace(/\d+[.,]?\d*\s*%/g, ' '));
      if (!a.length && lines[i + 1] && !L_TTC.test(lines[i + 1]) && !L_HT.test(lines[i + 1])) a = amountsIn(lines[i + 1].replace(/\d+[.,]?\d*\s*%/g, ' '));
      if (a.length) out.push({ v: a[a.length - 1], i });
    });
    return out;
  }

  function findRate(text) {
    const cnt = {};
    (text.match(/(\d{1,2}(?:[.,]\d{1,2})?)\s*%/g) || []).forEach(s => {
      const v = parseFloat(s.replace(',', '.'));
      if (RATES.includes(v)) cnt[v] = (cnt[v] || 0) + 1;
    });
    const k = Object.keys(cnt).sort((a, b) => cnt[b] - cnt[a] || b - a)[0];
    return k == null ? null : +k;
  }

  /* cohérence HT + TVA = TTC : cherche le meilleur triplet dans une liste de sommes */
  function reconcile(vals, rate) {
    const u = [...new Set(vals.map(v => r2(v)))].filter(v => v > 0).sort((a, b) => b - a);
    for (const t of u) {
      for (const h of u) {
        if (h >= t) continue;
        const v = r2(t - h);
        if (u.some(x => near(x, v))) {
          const pct = h > 0 ? v / h * 100 : 0;
          if (rate == null || near(pct, rate, 0.6) || RATES.some(r => near(pct, r, 0.6))) return { ttc: t, ht: h, tva: v };
        }
      }
    }
    return null;
  }

  const FORMS = /\b(SAS|SASU|SARL|EURL|SA|SCI|SNC|SELARL|SCOP|GmbH|Ltd|LLC|Inc\.?|BV|B\.V\.|S\.A\.|S\.A\.S\.|S\.L\.)\b/;
  const SKIPNAME = /^(facture|invoice|avoir|devis|date|page|n[°o]|num|re[çc]u|ticket|bon de|commande|client|factur[ée] [àa]|bill to|d[ée]signation|description|total|montant|iban|bic|tva|siret|siren|tel|t[ée]l|email|e-mail|www|http|adresse|paiement|original|duplicata|copie)/i;
  function guessSupplier(lines, text, opt) {
    const known = (opt.known || []).filter(Boolean).sort((a, b) => b.length - a.length);
    const low = text.toLowerCase();
    const self = (opt.self || []).filter(Boolean).map(s => s.toLowerCase());
    for (const k of known) { if (k.length >= 3 && low.includes(k.toLowerCase()) && !self.includes(k.toLowerCase())) return { name: k, known: true }; }
    const ok = s => s.length >= 3 && s.length <= 70 && /[A-Za-zÀ-ÿ]{3}/.test(s) && !SKIPNAME.test(s) && !self.some(x => x && s.toLowerCase().includes(x)) && (s.match(/\d/g) || []).length <= s.length * 0.3 && !/@|https?:|www\./i.test(s);
    const top = lines.slice(0, 14).map(s => s.trim());
    const withForm = top.find(s => ok(s) && FORMS.test(s));
    if (withForm) return { name: withForm.replace(/\s{2,}.*/, '').trim() };
    const first = top.find(ok);
    if (first) return { name: first.replace(/\s{2,}.*/, '').trim() };
    const m = text.match(/@([a-z0-9-]+)\.[a-z]{2,}/i) || text.match(/www\.([a-z0-9-]+)\./i);
    if (m) return { name: m[1].charAt(0).toUpperCase() + m[1].slice(1) };
    return { name: '' };
  }

  const CATMAP = [
    [/sncf|train|taxi|uber|bolt|h[ôo]tel|airbnb|booking|avion|air france|easyjet|ryanair|ouigo|flixbus|blablacar|parking|p[ée]age|vinci autoroutes|essence|carburant|total ?energies|restaurant|brasserie|caf[ée]\b/i, '625'],
    [/orange|sfr|bouygues|free mobile|free\b|ovh|ovhcloud|internet|mobile|t[ée]l[ée]com|sosh|red by/i, '626'],
    [/assurance|axa|maif|macif|hiscox|allianz|groupama|alan\b|swiss ?life|april\b/i, '616'],
    [/expert[- ]comptable|comptab|avocat|notaire|honoraires|cabinet|juridique|legalstart|legalplace|dougs|keobiz/i, '622'],
    [/google ads|meta ads|facebook|linkedin|publicit[ée]|marketing|mailchimp|canva|sponsoris|insertion|flyer|impression|vistaprint|moo\.com/i, '623'],
    [/loyer|bail|coworking|bureau[x]? partag|wework|bureaux & co|regus|charges locatives/i, '613'],
    [/edf|engie|[ée]lectricit[ée]|gaz|[ée]nergie|totalenergies|eau\b|fournitures|bureau vall[ée]e|staples|amazon|fnac|leroy merlin|castorama|ikea|office depot|cartouche/i, '606'],
    [/adobe|figma|notion|microsoft|office 365|google workspace|github|gitlab|slack|zoom|dropbox|atlassian|jira|sketch|framer|webflow|squarespace|wix|ovh|scaleway|aws|amazon web|digitalocean|heroku|vercel|netlify|jetbrains|licence|licen[cs]e|abonnement|subscription|saas|software|logiciel|steam|unity|epic games/i, '__soft'],
    [/banque|frais bancaires|commission|qonto|shine|boursorama|stripe|paypal|sumup|lydia|revolut|cr[ée]dit agricole|bnp|soci[ée]t[ée] g[ée]n[ée]rale|lcl\b/i, '627'],
    [/sous-?traitan|freelance|prestataire|prestation|illustrat|d[ée]velopp|r[ée]dact|traduct|montage/i, '611']
  ];
  function guessCat(text, profile) {
    for (const [re, c] of CATMAP) {
      if (re.test(text)) return c === '__soft' ? (profile === 'ux' ? '6511' : profile === 'game' ? '6512' : '626') : c;
    }
    return '606';
  }

  function parseInvoiceText(raw, opt) {
    opt = opt || {};
    const text = clean(raw);
    const lines = text.split('\n').map(s => s.trim()).filter(Boolean);
    const res = { supplier: '', date: '', due: '', number: '', ht: null, tva: null, ttc: null, rate: null, siret: '', cat: '', conf: {}, notes: [] };

    /* montants */
    const lt = labeled(lines, L_TTC), lh = labeled(lines, L_HT, /tva|vat/i), lv = labeled(lines, L_TVA, /total\s*ttc|net\s*[àa]\s*payer|total\s*ht|base/i);
    let ttc = lt.length ? lt[lt.length - 1].v : null, ht = lh.length ? lh[lh.length - 1].v : null, tva = lv.length ? lv[lv.length - 1].v : null;
    const rate = findRate(text);
    const all = amountsIn(text.replace(/\d+[.,]?\d*\s*%/g, ' ')).filter(v => v > 0);
    if (ttc == null || (ht != null && ttc < ht - 0.01)) {   /* aucun libellé fiable : on cherche un triplet cohérent */
      const rc = reconcile(all, rate);
      if (rc) { ttc = rc.ttc; ht = rc.ht; tva = rc.tva; res.conf.amounts = 'moyenne'; }
      else if (all.length) { ttc = Math.max(...all); res.conf.amounts = 'faible'; }
    }
    if (ttc != null) {
      if (ht != null && tva == null) tva = r2(ttc - ht);
      else if (ht == null && tva != null) ht = r2(ttc - tva);
      else if (ht == null && tva == null) {
        const r = rate != null ? rate : null;
        if (r != null) { ht = r2(ttc / (1 + r / 100)); tva = r2(ttc - ht); res.conf.amounts = res.conf.amounts || 'moyenne'; res.notes.push('HT et TVA déduits du TTC avec le taux de ' + r + ' %.'); }
      } else if (!near(ht + tva, ttc, 0.05)) {
        const rc = reconcile(all, rate);
        if (rc) { ttc = rc.ttc; ht = rc.ht; tva = rc.tva; } else { tva = r2(ttc - ht); res.notes.push('La TVA a été recalculée (TTC − HT) : les montants lus ne concordaient pas.'); res.conf.amounts = 'faible'; }
      }
    }
    if (ttc != null && ht != null && ht > 0) {
      const pct = (ttc - ht) / ht * 100, near_ = RATES.find(r => near(pct, r, 0.7));
      res.rate = near_ != null ? near_ : (rate != null ? rate : Math.round(pct * 10) / 10);
      if (near_ == null && Math.abs(pct) > 0.1) res.notes.push('Taux de TVA atypique (' + pct.toFixed(1).replace('.', ',') + ' %) : à vérifier.');
    } else if (rate != null) res.rate = rate;
    if (ttc != null && !res.conf.amounts) res.conf.amounts = (lt.length && (lh.length || lv.length)) ? 'bonne' : 'moyenne';
    res.ttc = ttc != null ? r2(ttc) : null; res.ht = ht != null ? r2(ht) : null; res.tva = tva != null ? r2(tva) : null;
    if (res.ttc != null && res.ht != null && res.tva === 0 && res.rate == null) res.rate = 0;

    /* dates : « date de facture » en priorité, jamais l'échéance */
    const dl = lines.findIndex(l => /date\s*(?:de\s*)?(?:la\s*)?(?:facture|[ée]mission|document|d['’]\s*[ée]mission)|invoice\s*date|date\s*:|factur[ée]e?\s*le|[ée]mis(?:e)?\s*le|^le\s/i.test(l) && !/[ée]ch[ée]ance|due|limite|r[èe]glement/i.test(l) && datesIn(l).length);
    if (dl >= 0) { res.date = datesIn(lines[dl])[0]; res.conf.date = 'bonne'; }
    else {
      const cand = lines.filter(l => !/[ée]ch[ée]ance|due|limite|r[èe]glement|paiement avant|n[ée]e? le|naissance/i.test(l)).flatMap(datesIn);
      if (cand.length) { res.date = cand[0]; res.conf.date = 'moyenne'; }
    }
    const el = lines.find(l => /[ée]ch[ée]ance|due\s*date|date\s*limite|payable\s*(?:avant|le)|paiement\s*(?:avant|le)|[àa]\s*r[ée]gler\s*avant/i.test(l) && datesIn(l).length);
    if (el) res.due = datesIn(el)[0];
    else {
      const m = text.match(/(?:paiement|r[èe]glement|payable)[^.\n]{0,25}?[àa]\s*(\d{1,3})\s*jours/i);
      if (m && res.date) { const d = new Date(res.date + 'T00:00:00Z'); d.setUTCDate(d.getUTCDate() + (+m[1])); res.due = d.toISOString().slice(0, 10); res.delay = +m[1]; }
    }
    if (res.due && res.date && res.delay == null) res.delay = Math.max(0, Math.round((Date.parse(res.due) - Date.parse(res.date)) / 864e5));

    /* numéro de facture */
    const nm = text.match(/(?:facture|invoice|avoir|re[çc]u)\s*(?:n[°o]?\.?|num[ée]ro|number|#|no\.?)?\s*[:#]?\s*([A-Z0-9][A-Z0-9\-\/_.]{2,24})/i) || text.match(/n[°o]\s*(?:de\s*)?(?:facture|pi[èe]ce)?\s*[:#]?\s*([A-Z0-9][A-Z0-9\-\/_.]{2,24})/i);
    if (nm && /\d/.test(nm[1]) && !/^\d{1,2}[\/.]\d{1,2}[\/.]\d{2,4}$/.test(nm[1])) res.number = nm[1].replace(/[.\-\/_]+$/, '');

    const sm = text.match(/\b(\d{3}\s?\d{3}\s?\d{3}\s?\d{5})\b/);
    if (sm) res.siret = sm[1].replace(/\s/g, '');
    const su = guessSupplier(lines, text, opt);
    res.supplier = su.name; res.conf.supplier = su.known ? 'bonne' : su.name ? 'moyenne' : 'faible';
    res.cat = guessCat(text, opt.profile);
    res.label = (res.supplier ? res.supplier : 'Facture') + (res.number ? ' – facture ' + res.number : '');
    return res;
  }

  /* ---------- lecture de fichier (navigateur) ---------- */
  const libs = {};
  const loadLib = u => libs[u] || (libs[u] = new Promise((ok, ko) => { const s = document.createElement('script'); s.src = u; s.onload = ok; s.onerror = () => { delete libs[u]; ko(new Error('Chargement impossible : ' + u)); }; document.head.appendChild(s); }));
  const PDFJS = 'https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.min.js', PDFW = 'https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.worker.min.js';
  const TESS = 'https://cdn.jsdelivr.net/npm/tesseract.js@5.1.1/dist/tesseract.min.js';

  async function pdfDoc(file) {
    await loadLib(PDFJS);
    window.pdfjsLib.GlobalWorkerOptions.workerSrc = PDFW;
    return window.pdfjsLib.getDocument({ data: new Uint8Array(await file.arrayBuffer()) }).promise;
  }
  /* reconstruit les lignes d'une page à partir des positions du texte */
  async function pageText(page) {
    const tc = await page.getTextContent(), rows = [];
    tc.items.forEach(it => {
      if (!it.str || !it.str.trim()) return;
      const y = Math.round(it.transform[5] / 3) * 3, x = it.transform[4];
      let r = rows.find(q => Math.abs(q.y - y) <= 2);
      if (!r) rows.push(r = { y, c: [] });
      r.c.push({ x, s: it.str, w: it.width || 0 });
    });
    rows.sort((a, b) => b.y - a.y);
    return rows.map(r => { r.c.sort((a, b) => a.x - b.x); let o = '', ex = null; r.c.forEach(c => { if (ex != null && c.x - ex > 12) o += '  '; else if (ex != null && c.x - ex > 1) o += ' '; o += c.s; ex = c.x + c.w; }); return o; }).join('\n');
  }
  async function toCanvas(src, max) {
    const bmp = src instanceof HTMLCanvasElement ? src : await createImageBitmap(src);
    const w0 = bmp.width, h0 = bmp.height, k = Math.min(2, max / Math.max(w0, h0));
    const c = document.createElement('canvas'); c.width = Math.round(w0 * k); c.height = Math.round(h0 * k);
    const g = c.getContext('2d'); g.drawImage(bmp, 0, 0, c.width, c.height);
    /* niveaux de gris + contraste : améliore nettement la lecture des photos */
    const im = g.getImageData(0, 0, c.width, c.height), d = im.data;
    let lo = 255, hi = 0;
    for (let i = 0; i < d.length; i += 4) { const v = (d[i] * 0.3 + d[i + 1] * 0.59 + d[i + 2] * 0.11) | 0; d[i] = d[i + 1] = d[i + 2] = v; if (v < lo) lo = v; if (v > hi) hi = v; }
    const span = Math.max(40, hi - lo);
    for (let i = 0; i < d.length; i += 4) { const v = Math.max(0, Math.min(255, (d[i] - lo) * 255 / span)); d[i] = d[i + 1] = d[i + 2] = v; }
    g.putImageData(im, 0, 0);
    return c;
  }
  async function ocr(canvas, onProgress) {
    await loadLib(TESS);
    const w = await window.Tesseract.createWorker('fra+eng', 1, { logger: m => { if (onProgress && m.status === 'recognizing text') onProgress(m.progress); } });
    try { const r = await w.recognize(canvas); return r.data.text || ''; } finally { await w.terminate(); }
  }

  /* file : File ; retourne { text, how, pages } */
  async function readFile(file, onStatus) {
    const st = m => { if (onStatus) onStatus(m); };
    if (file.size > 15 * 1024 * 1024) throw new Error('Fichier trop volumineux (15 Mo maximum).');
    if (/pdf$/i.test(file.type) || /\.pdf$/i.test(file.name)) {
      st('Lecture du PDF…');
      const pdf = await pdfDoc(file);
      let text = '';
      const n = Math.min(pdf.numPages, 4);
      for (let i = 1; i <= n; i++) text += (await pageText(await pdf.getPage(i))) + '\n';
      if (text.replace(/\s/g, '').length >= 60) return { text, how: 'texte du PDF', pages: pdf.numPages };
      st('PDF scanné : reconnaissance des caractères…');
      let out = '';
      for (let i = 1; i <= Math.min(n, 2); i++) {
        const page = await pdf.getPage(i), vp = page.getViewport({ scale: 2.2 });
        const c = document.createElement('canvas'); c.width = vp.width; c.height = vp.height;
        await page.render({ canvasContext: c.getContext('2d'), viewport: vp }).promise;
        out += (await ocr(await toCanvas(c, 2600), p => st('Reconnaissance des caractères… ' + Math.round(p * 100) + ' %'))) + '\n';
      }
      return { text: out, how: 'reconnaissance de caractères', pages: pdf.numPages };
    }
    if (/^image\//.test(file.type) || /\.(jpe?g|png|webp|heic)$/i.test(file.name)) {
      st('Préparation de l\'image…');
      const c = await toCanvas(file, 2600);
      st('Reconnaissance des caractères… (la première fois, le téléchargement du module peut prendre quelques secondes)');
      return { text: await ocr(c, p => st('Reconnaissance des caractères… ' + Math.round(p * 100) + ' %')), how: 'reconnaissance de caractères', pages: 1 };
    }
    throw new Error('Format non pris en charge : déposez un PDF ou une image (JPG, PNG, WebP).');
  }

  return { parseInvoiceText, readFile, guessCat, toNum, datesIn, amountsIn };
});
