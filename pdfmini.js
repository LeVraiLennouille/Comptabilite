/* pdfmini.js : générateur de PDF sans dépendance (navigateur et Node).
   Polices standard Helvetica / Helvetica-Bold (WinAnsi), pas de compression.
   Sert aux rapports mensuels (téléchargés depuis l'application ou envoyés par le worker)
   et aux factures envoyées par email par le worker. */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.LCPDF = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';
  const WID = {
    r: [278,278,355,556,556,889,667,191,333,333,389,584,278,333,278,278,556,556,556,556,556,556,556,556,556,556,278,278,584,584,584,556,1015,667,667,722,722,667,611,778,722,278,500,667,556,833,722,778,667,778,722,667,611,722,667,944,667,667,611,278,278,278,469,556,333,556,556,500,556,556,278,556,556,222,222,500,222,833,556,556,556,556,333,500,278,556,500,722,500,500,500,334,260,334,584,761,556,556,222,556,333,1000,556,556,333,1000,667,333,1000,556,611,556,556,222,222,333,333,350,556,1000,333,1000,500,333,944,556,500,667,278,333,556,556,556,556,260,556,333,737,370,556,584,333,737,333,400,584,333,333,333,556,537,278,333,333,365,556,834,834,834,611,667,667,667,667,667,667,1000,722,667,667,667,667,278,278,278,278,722,722,778,778,778,778,778,584,778,722,722,722,722,667,667,611,556,556,556,556,556,556,889,500,556,556,556,556,278,278,278,278,556,556,556,556,556,556,556,584,611,556,556,556,556,500,556,500],
    b: [278,333,474,556,556,889,722,238,333,333,389,584,278,333,278,278,556,556,556,556,556,556,556,556,556,556,333,333,584,584,584,611,975,722,722,722,722,667,611,778,722,278,556,722,611,833,722,778,667,778,722,667,611,722,667,944,667,667,611,333,278,333,584,556,333,556,611,556,611,556,333,611,611,278,278,556,278,889,611,611,611,611,389,556,333,611,556,778,556,556,500,389,280,389,584,761,556,556,278,556,500,1000,556,556,333,1000,667,333,1000,556,611,556,556,278,278,500,500,350,556,1000,333,1000,556,333,944,556,500,667,278,333,556,556,556,556,280,556,333,737,370,556,584,333,737,333,400,584,333,333,333,611,556,278,333,333,365,556,834,834,834,611,722,722,722,722,722,722,1000,722,667,667,667,667,278,278,278,278,722,722,778,778,778,778,778,584,778,722,722,722,722,667,667,611,556,556,556,556,556,556,889,556,556,556,556,556,278,278,278,278,611,611,611,611,611,611,611,584,611,611,611,611,611,556,611,556]
  };
  const WIN = { 0x20AC: 0x80, 0x201A: 0x82, 0x0192: 0x83, 0x201E: 0x84, 0x2026: 0x85, 0x2020: 0x86, 0x2021: 0x87, 0x02C6: 0x88, 0x2030: 0x89, 0x0160: 0x8A, 0x2039: 0x8B, 0x0152: 0x8C, 0x017D: 0x8E, 0x2018: 0x91, 0x2019: 0x92, 0x201C: 0x93, 0x201D: 0x94, 0x2022: 0x95, 0x2013: 0x96, 0x2014: 0x97, 0x02DC: 0x98, 0x2122: 0x99, 0x0161: 0x9A, 0x203A: 0x9B, 0x0153: 0x9C, 0x017E: 0x9E, 0x0178: 0x9F };
  const A4 = { w: 595.28, h: 841.89 };

  /* Unicode -> octets WinAnsi (le reste devient « ? ») */
  function codes(str) {
    const out = [];
    for (const ch of String(str == null ? '' : str)) {
      let c = ch.codePointAt(0);
      if (c === 0xA0 || c === 0x202F || c === 0x2009) c = 32;
      else if (c === 0x2212) c = 0x2D;
      else if (WIN[c]) c = WIN[c];
      else if (c < 32 || (c > 0x7E && c < 0xA0) || c > 0xFF) c = c === 10 ? 32 : 63;
      out.push(c);
    }
    return out;
  }
  function width(str, size, bold) {
    const t = bold ? WID.b : WID.r;
    let s = 0;
    for (const c of codes(str)) s += (t[c - 32] != null ? t[c - 32] : 556);
    return s * size / 1000;
  }
  function esc(cs) {
    let s = '';
    for (const c of cs) s += (c === 40 || c === 41 || c === 92) ? '\\' + String.fromCharCode(c) : String.fromCharCode(c);
    return s;
  }
  const rgb = h => {
    h = String(h || '#000000').replace('#', '');
    if (h.length === 3) h = h.split('').map(x => x + x).join('');
    const n = parseInt(h, 16);
    return [(n >> 16 & 255) / 255, (n >> 8 & 255) / 255, (n & 255) / 255].map(v => +v.toFixed(3));
  };
  const f2 = v => (Math.round(v * 100) / 100).toString();

  class PDF {
    constructor(opt) {
      opt = opt || {};
      this.W = opt.w || A4.w; this.H = opt.h || A4.h;
      this.pages = []; this.title = opt.title || ''; this.author = opt.author || '';
      this.addPage();
    }
    addPage() { this.cur = []; this.pages.push(this.cur); return this; }
    _y(y) { return this.H - y; }
    /* y = ligne de base, origine en haut à gauche */
    text(str, x, y, o) {
      o = o || {};
      const size = o.size || 10, bold = !!o.bold, col = rgb(o.color);
      const w = width(str, size, bold);
      if (o.align === 'right') x -= w; else if (o.align === 'center') x -= w / 2;
      this.cur.push('BT /' + (bold ? 'F2' : 'F1') + ' ' + f2(size) + ' Tf ' + col.join(' ') + ' rg ' + f2(x) + ' ' + f2(this._y(y)) + ' Td (' + esc(codes(str)) + ') Tj ET');
      return w;
    }
    line(x1, y1, x2, y2, o) {
      o = o || {};
      this.cur.push(f2(o.w || 0.6) + ' w ' + rgb(o.color || '#CCCCCC').join(' ') + ' RG ' + f2(x1) + ' ' + f2(this._y(y1)) + ' m ' + f2(x2) + ' ' + f2(this._y(y2)) + ' l S');
    }
    rect(x, y, w, h, o) {
      o = o || {};
      let op = '';
      if (o.fill) op += rgb(o.fill).join(' ') + ' rg ';
      if (o.stroke) op += rgb(o.stroke).join(' ') + ' RG ' + f2(o.lw || 0.6) + ' w ';
      op += f2(x) + ' ' + f2(this._y(y + h)) + ' ' + f2(w) + ' ' + f2(h) + ' re ' + (o.fill && o.stroke ? 'B' : o.fill ? 'f' : 'S');
      this.cur.push(op);
    }
    polyline(pts, o) {
      o = o || {};
      if (pts.length < 2) return;
      let s = f2(o.w || 1.2) + ' w ' + rgb(o.color || '#000000').join(' ') + ' RG 1 J 1 j ';
      pts.forEach((p, i) => { s += f2(p[0]) + ' ' + f2(this._y(p[1])) + (i ? ' l ' : ' m '); });
      this.cur.push(s + 'S');
    }
    /* coupe un texte en lignes qui tiennent dans maxW */
    wrap(str, maxW, size, bold) {
      const out = [];
      String(str == null ? '' : str).split(/\r?\n/).forEach(par => {
        let line = '';
        par.split(/\s+/).filter(Boolean).forEach(word => {
          const t = line ? line + ' ' + word : word;
          if (width(t, size, bold) <= maxW || !line) line = t; else { out.push(line); line = word; }
        });
        out.push(line);
      });
      return out;
    }
    para(str, x, y, maxW, o) {
      o = o || {};
      const size = o.size || 10, lh = o.lh || size * 1.35;
      this.wrap(str, maxW, size, o.bold).forEach(l => { this.text(l, x, y, o); y += lh; });
      return y;
    }
    /* tableau avec saut de page. cols : [{t:'titre', w:largeur, a:'l|r'}] */
    table(o) {
      const fs = o.fs || 8.5, rh = o.rh || fs * 2, x0 = o.x;
      let y = o.y; const tw = o.cols.reduce((a, c) => a + c.w, 0);
      const head = () => {
        this.rect(x0, y - rh + 4, tw, rh, { fill: o.headFill || '#1F5A6E' });
        let x = x0;
        o.cols.forEach(c => {
          this.text(c.t, c.a === 'r' ? x + c.w - 5 : x + 5, y - 2, { size: fs, bold: true, color: '#FFFFFF', align: c.a === 'r' ? 'right' : 'left' });
          x += c.w;
        });
        y += rh;
      };
      head();
      o.rows.forEach((r, i) => {
        if (y + rh > this.H - (o.bottom || 50)) { this.addPage(); y = o.top || 50; head(); }
        if (i % 2) this.rect(x0, y - rh + 4, tw, rh, { fill: '#F3F1EB' });
        let x = x0;
        o.cols.forEach((c, j) => {
          let v = String(r[j] == null ? '' : r[j]);
          while (v.length > 1 && width(v, fs, r.bold) > c.w - 8) v = v.slice(0, -1);
          this.text(v, c.a === 'r' ? x + c.w - 5 : x + 5, y - 2, { size: fs, bold: !!r.bold, align: c.a === 'r' ? 'right' : 'left' });
          x += c.w;
        });
        y += rh;
      });
      return y;
    }
    output() {
      const objs = [];
      const add = s => { objs.push(s); return objs.length; };
      add('<< /Type /Catalog /Pages 2 0 R >>');
      add(null); /* 2 : pages */
      add('<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>');
      add('<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>');
      const kids = [];
      this.pages.forEach(p => {
        const body = p.join('\n');
        const c = add('<< /Length ' + body.length + ' >>\nstream\n' + body + '\nendstream');
        const pg = add('<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ' + f2(this.W) + ' ' + f2(this.H) + '] /Resources << /Font << /F1 3 0 R /F2 4 0 R >> >> /Contents ' + c + ' 0 R >>');
        kids.push(pg + ' 0 R');
      });
      objs[1] = '<< /Type /Pages /Kids [' + kids.join(' ') + '] /Count ' + kids.length + ' >>';
      const info = add('<< /Title (' + esc(codes(this.title)) + ') /Author (' + esc(codes(this.author)) + ') /Producer (Compta Pilote) >>');
      let out = '%PDF-1.4\n%âãÏÓ\n';
      const off = [];
      objs.forEach((o, i) => { off.push(out.length); out += (i + 1) + ' 0 obj\n' + o + '\nendobj\n'; });
      const xr = out.length;
      out += 'xref\n0 ' + (objs.length + 1) + '\n0000000000 65535 f \n';
      off.forEach(o => { out += String(o).padStart(10, '0') + ' 00000 n \n'; });
      out += 'trailer\n<< /Size ' + (objs.length + 1) + ' /Root 1 0 R /Info ' + info + ' 0 R >>\nstartxref\n' + xr + '\n%%EOF';
      const u = new Uint8Array(out.length);
      for (let i = 0; i < out.length; i++) u[i] = out.charCodeAt(i) & 255;
      return u;
    }
  }

  /* ---------- formats ---------- */
  const nf = (v, d) => {
    const n = Math.abs(v) < 0.005 ? 0 : v, neg = n < 0;
    const s = Math.abs(n).toFixed(d == null ? 2 : d).replace('.', ',');
    const [i, f] = s.split(',');
    return (neg ? '-' : '') + i.replace(/\B(?=(\d{3})+(?!\d))/g, ' ') + (f ? ',' + f : '');
  };
  const eur = (v, d) => nf(v, d) + ' €';
  const fd = s => { const [y, m, d] = String(s).split('-'); return d + '/' + m + '/' + y; };
  const INK = '#17201E', MUTED = '#5F6C69', TEAL = '#0A7F6F', INDIGO = '#4B3FD0', ACC = '#1F5A6E', LINE = '#D3CEC0';

  function footer(pdf, left) {
    pdf.pages.forEach((p, i) => {
      pdf.cur = p;
      pdf.line(40, pdf.H - 38, pdf.W - 40, pdf.H - 38, { color: LINE });
      pdf.text(left, 40, pdf.H - 24, { size: 7.5, color: MUTED });
      pdf.text('Page ' + (i + 1) + ' / ' + pdf.pages.length, pdf.W - 40, pdf.H - 24, { size: 7.5, color: MUTED, align: 'right' });
    });
  }

  /* ---------- rapport mensuel ---------- */
  function report(m) {
    const pdf = new PDF({ title: 'Rapport mensuel ' + m.label + ' - ' + m.company, author: m.company });
    const L = 40, R = pdf.W - 40, CW = R - L;
    pdf.text('RAPPORT MENSUEL', L, 50, { size: 9, bold: true, color: ACC });
    pdf.text(m.company, L, 76, { size: 22, bold: true, color: INK });
    pdf.text(m.label.charAt(0).toUpperCase() + m.label.slice(1), L, 96, { size: 12, color: MUTED });
    pdf.text('Données arrêtées au ' + fd(m.asOf), R, 96, { size: 8.5, color: MUTED, align: 'right' });
    let y = 116;
    /* cartes */
    const k = m.kpi, d = (a, b) => (b ? (a >= b ? '+' : '') + nf((a - b) / Math.abs(b) * 100, 0) + ' %' : '');
    const cards = [
      ['Chiffre d\'affaires HT', eur(k.ca, 0), m.prev ? d(k.ca, m.prev.ca) + ' vs mois précédent' : ''],
      ['Charges HT', eur(k.charges, 0), m.prev ? d(k.charges, m.prev.charges) + ' vs mois précédent' : ''],
      ['Résultat avant amortissements', eur(k.result, 0), 'Cumul de l\'année : ' + eur(k.ytdResult, 0)],
      ['Trésorerie fin de mois (TTC)', eur(k.cash, 0), m.cashPrev != null ? 'Variation : ' + (k.cash - m.cashPrev >= 0 ? '+' : '') + eur(k.cash - m.cashPrev, 0) : '']
    ];
    const cw = (CW - 3 * 10) / 4;
    cards.forEach((c, i) => {
      const x = L + i * (cw + 10);
      pdf.rect(x, y, cw, 62, { fill: '#F7F5EF', stroke: LINE });
      pdf.rect(x, y, 3, 62, { fill: i % 2 ? INDIGO : TEAL });
      pdf.text(c[0], x + 11, y + 15, { size: 7.5, bold: true, color: MUTED });
      pdf.text(c[1], x + 11, y + 37, { size: 14, bold: true, color: INK });
      pdf.text(c[2], x + 11, y + 53, { size: 7.5, color: MUTED });
    });
    y += 84;
    /* graphique 12 mois */
    pdf.text('12 derniers mois (HT)', L, y, { size: 11, bold: true });
    y += 8;
    const ch = { x: L, y: y, w: CW, h: 130 };
    const ms = m.months || [];
    if (ms.length) {
      const max = Math.max(1, ...ms.map(a => Math.max(a.ca, a.charges, a.cash || 0)));
      const min = Math.min(0, ...ms.map(a => a.cash || 0));
      const sc = v => ch.y + 12 + (ch.h - 30) * (1 - (v - min) / (max - min));
      pdf.line(ch.x, sc(0), ch.x + ch.w, sc(0), { color: LINE });
      const bw = ch.w / ms.length;
      ms.forEach((a, i) => {
        const x = ch.x + i * bw + bw * 0.12, w = bw * 0.36;
        pdf.rect(x, sc(a.ca), w, Math.max(0.5, sc(0) - sc(a.ca)), { fill: TEAL });
        pdf.rect(x + w + 1, sc(a.charges), w, Math.max(0.5, sc(0) - sc(a.charges)), { fill: '#9AA6A3' });
        pdf.text(a.l, ch.x + i * bw + bw / 2, ch.y + ch.h - 2, { size: 7, color: MUTED, align: 'center' });
      });
      pdf.polyline(ms.map((a, i) => [ch.x + i * bw + bw / 2, sc(a.cash || 0)]), { color: INDIGO, w: 1.6 });
      y = ch.y + ch.h + 12;
      pdf.rect(L, y - 7, 8, 8, { fill: TEAL }); pdf.text('Chiffre d\'affaires', L + 12, y, { size: 8, color: MUTED });
      pdf.rect(L + 100, y - 7, 8, 8, { fill: '#9AA6A3' }); pdf.text('Charges', L + 112, y, { size: 8, color: MUTED });
      pdf.rect(L + 160, y - 3, 14, 2, { fill: INDIGO }); pdf.text('Trésorerie fin de mois (TTC)', L + 178, y, { size: 8, color: MUTED });
      y += 22;
    }
    /* deux colonnes de tableaux */
    const half = (CW - 16) / 2;
    const mini = (title, rows, x, yy, cols) => {
      pdf.text(title, x, yy, { size: 11, bold: true });
      if (!rows.length) { pdf.text('Aucune donnée ce mois-ci.', x, yy + 16, { size: 8.5, color: MUTED }); return yy + 28; }
      return pdf.table({ x, y: yy + 16, cols, rows, fs: 8, rh: 15, top: 50 });
    };
    const y1 = mini('Principaux clients du mois', (m.topClients || []).map(r => [r.n, eur(r.ht, 0)]), L, y, [{ t: 'Client', w: half * 0.64 }, { t: 'HT', w: half * 0.36, a: 'r' }]);
    const y2 = mini('Principales dépenses du mois', (m.topExp || []).map(r => [r.n, eur(r.ht, 0)]), L + half + 16, y, [{ t: 'Poste', w: half * 0.64 }, { t: 'HT', w: half * 0.36, a: 'r' }]);
    y = Math.max(y1, y2) + 14;
    const need = h => { if (y + h > pdf.H - 60) { pdf.addPage(); y = 56; } };
    need(80);
    pdf.text('Indicateurs', L, y, { size: 11, bold: true });
    y += 14;
    const ind = [
      ['Chiffre d\'affaires cumulé de l\'année (HT)', eur(k.ytdCa, 0)],
      ['Créances clients à encaisser (TTC)', eur(k.receivables, 0)],
      ['Factures en retard', k.overdueN + ' (' + eur(k.overdueTtc, 0) + ' TTC)'],
      ['TVA nette du mois', eur(k.tvaNet, 0)]
    ];
    if (m.py && m.py.ca) ind.splice(1, 0, ['CA du même mois l\'an dernier (HT)', eur(m.py.ca, 0) + ' (' + d(k.ca, m.py.ca) + ')']);
    if (k.tjm) ind.push(['TJM réel du mois', eur(k.tjm, 0)]);
    y = pdf.table({ x: L, y: y + 2, cols: [{ t: 'Indicateur', w: CW * 0.66 }, { t: 'Valeur', w: CW * 0.34, a: 'r' }], rows: ind, fs: 8.5, rh: 16 }) + 14;
    if ((m.bench || []).length) {
      need(90);
      pdf.text('Comparaison avec le secteur', L, y, { size: 11, bold: true });
      y = pdf.table({ x: L, y: y + 16, cols: [{ t: 'Indicateur', w: CW * 0.34 }, { t: 'Vous', w: CW * 0.16, a: 'r' }, { t: 'Référence', w: CW * 0.24, a: 'r' }, { t: 'Lecture', w: CW * 0.26 }], rows: m.bench.map(b => [b.label, b.you, b.ref, b.verdict]), fs: 8.5, rh: 16 }) + 6;
      pdf.text('Repères indicatifs : voir la page Comparaison sectorielle pour les sources.', L, y + 4, { size: 7.5, color: MUTED });
      y += 20;
    }
    if ((m.overdue || []).length) {
      need(90);
      pdf.text('Factures en retard', L, y, { size: 11, bold: true });
      y = pdf.table({ x: L, y: y + 16, cols: [{ t: 'Numéro', w: CW * 0.2 }, { t: 'Client', w: CW * 0.4 }, { t: 'TTC', w: CW * 0.2, a: 'r' }, { t: 'Retard', w: CW * 0.2, a: 'r' }], rows: m.overdue.slice(0, 12).map(o => [o.num, o.client, eur(o.ttc, 2), o.late + ' j']), fs: 8.5, rh: 16 }) + 14;
    }
    if ((m.events || []).length) {
      need(90);
      pdf.text('Échéances à venir', L, y, { size: 11, bold: true });
      y = pdf.table({ x: L, y: y + 16, cols: [{ t: 'Date', w: CW * 0.16 }, { t: 'Échéance', w: CW * 0.6 }, { t: 'Montant', w: CW * 0.24, a: 'r' }], rows: m.events.slice(0, 12).map(e => [fd(e.date), e.label, e.amt ? eur(e.amt, 0) : '']), fs: 8.5, rh: 16 }) + 14;
    }
    if ((m.alerts || []).length) {
      need(60);
      pdf.text('Points d\'attention', L, y, { size: 11, bold: true });
      y += 16;
      m.alerts.slice(0, 10).forEach(a => {
        need(24);
        pdf.rect(L, y - 7, 6, 6, { fill: a.l === 'bad' ? '#B42318' : '#98580A' });
        y = pdf.para(a.m, L + 12, y, CW - 12, { size: 8.5 }) + 3;
      });
    }
    footer(pdf, m.company + ' · Rapport mensuel ' + m.label + ' · généré par Compta Pilote');
    return pdf.output();
  }

  /* ---------- facture (envoi par le worker) ---------- */
  function invoice(o) {
    const D = o.doc, Lg = o.legal || {}, cl = o.client || {};
    const dt = { devis: 'DEVIS', facture: 'FACTURE', avoir: 'AVOIR' }[D.type] || 'FACTURE';
    const pdf = new PDF({ title: dt + ' ' + D.num, author: Lg.raison || '' });
    const L = 40, R = pdf.W - 40;
    let y = 56;
    pdf.text(Lg.raison || o.company || '', L, y, { size: 15, bold: true });
    [Lg.forme, Lg.adresse, Lg.siret ? 'SIRET ' + Lg.siret : '', Lg.tva ? 'TVA ' + Lg.tva : '', Lg.email].filter(Boolean).forEach(t => { y += 12; pdf.text(t, L, y, { size: 9, color: MUTED }); });
    pdf.text(dt + ' ' + D.num, R, 56, { size: 18, bold: true, align: 'right', color: ACC });
    pdf.text('Date : ' + fd(D.date), R, 74, { size: 9, align: 'right' });
    if (D.type !== 'devis') pdf.text('Échéance : ' + fd(o.due), R, 86, { size: 9, align: 'right' });
    y = Math.max(y, 100) + 26;
    pdf.text('Client', 340, y, { size: 10, bold: true });
    [D.client, cl.addr, cl.siret ? 'SIRET ' + cl.siret : '', cl.tva ? 'TVA ' + cl.tva : ''].filter(Boolean).forEach(t => { y += 13; pdf.text(t, 340, y, { size: 9 }); });
    y += 28;
    const CW = R - L, rows = D.lines.map(l => {
      const h = (+l.q || 0) * (+l.pu || 0);
      return [l.d || '', nf(+l.q || 0, 2), l.u || '', nf(+l.pu || 0), (l.rate || 0) + ' %', nf(h), nf(h * (1 + (+l.rate || 0) / 100))];
    });
    y = pdf.table({ x: L, y, cols: [{ t: 'Désignation', w: CW * 0.36 }, { t: 'Qté', w: CW * 0.08, a: 'r' }, { t: 'Unité', w: CW * 0.1 }, { t: 'PU HT', w: CW * 0.12, a: 'r' }, { t: 'TVA', w: CW * 0.08, a: 'r' }, { t: 'Total HT', w: CW * 0.13, a: 'r' }, { t: 'Total TTC', w: CW * 0.13, a: 'r' }], rows, fs: 8.5, rh: 18 }) + 18;
    const t = o.totals;
    pdf.text('Total HT : ' + eur(t.h), R, y, { size: 10, align: 'right' });
    pdf.text('TVA : ' + eur(t.t - t.h), R, y + 14, { size: 10, align: 'right' });
    pdf.text('Total TTC : ' + eur(t.t), R, y + 32, { size: 12, bold: true, align: 'right' });
    y += 62;
    const M = [];
    if (o.franchise) M.push('TVA non applicable, article 293 B du CGI.');
    if (D.type === 'devis') M.push('Bon pour accord, date et signature du client :');
    else {
      M.push('Paiement par virement' + (Lg.iban ? ' : IBAN ' + Lg.iban + (Lg.bic ? ' - BIC ' + Lg.bic : '') : '') + '.');
      if (o.payUrl) M.push('Paiement en ligne : ' + o.payUrl);
      M.push('Pas d\'escompte pour paiement anticipé. En cas de retard : pénalités égales à trois fois le taux d\'intérêt légal et indemnité forfaitaire de 40 € pour frais de recouvrement.');
    }
    if (D.notes) M.push(D.notes);
    M.forEach(s => { y = pdf.para(s, L, y, CW, { size: 8, color: MUTED }) + 6; });
    return pdf.output();
  }

  return { PDF, width, codes, report, invoice, nf, eur, fd };
});
