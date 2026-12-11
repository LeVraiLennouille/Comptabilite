/* Mesure d'audience sans cookie (Umami ou Plausible).
   Inactive tant qu'aucun identifiant n'est renseigné ci-dessous : aucune requête n'est envoyée. */
(function () {
  'use strict';

  var CONFIG = {
    provider: 'umami',   // 'umami' ou 'plausible'
    umami: {
      src: 'https://cloud.umami.is/script.js',  // auto-hébergé : https://ton-umami.exemple/script.js
      websiteId: ''                             // ← identifiant du site (Umami > Paramètres > Sites)
    },
    plausible: {
      src: 'https://plausible.io/js/script.js', // ou l'adresse du script fournie par ton tableau de bord (…/js/pa-XXXX.js)
      domain: ''                                // ← vide = nom de domaine courant (ancien script uniquement)
    },
    actions: false       // suivi des clics « Télécharger / Copier / Exporter… » : seulement le verbe et l'outil, jamais de contenu
  };

  var HOSTS = ['labo.lennouille.fr', 'simu.lennouille.fr', 'audits.lennouille.fr', 'compta.lennouille.fr'];
  var KEY = 'lennouille-notrack';

  // Désactivation volontaire : ajoute ?notrack à n'importe quelle adresse (ou ?track pour réactiver).
  try {
    if (/[?&]notrack\b/.test(location.search)) localStorage.setItem(KEY, '1');
    if (/[?&]track\b/.test(location.search)) localStorage.removeItem(KEY);
    if (localStorage.getItem(KEY)) return;
  } catch (e) { }
  if (HOSTS.indexOf(location.hostname) < 0) return;          // ni local, ni aperçu
  var P = CONFIG.provider, C = CONFIG[P];
  if (P === 'umami' && !C.websiteId) return;
  if (P !== 'umami' && P !== 'plausible') return;

  // ---- chargement du script ----
  var queue = [], ready = false;
  var s = document.createElement('script');
  s.defer = true; s.src = C.src;
  if (P === 'umami') {
    s.setAttribute('data-website-id', C.websiteId);
    s.setAttribute('data-domains', HOSTS.join(','));
    s.setAttribute('data-do-not-track', 'true');
  } else if (/\/js\/pa-/.test(C.src)) {
    window.plausible = window.plausible || function () { (window.plausible.q = window.plausible.q || []).push(arguments); };
    window.plausible.init = window.plausible.init || function (i) { window.plausible.o = i || {}; };
    window.plausible.init();
  } else {
    s.setAttribute('data-domain', C.domain || location.hostname);
  }
  s.onload = function () { ready = true; queue.splice(0).forEach(function (a) { send(a[0], a[1]); }); };
  document.head.appendChild(s);

  function send(name, data) {
    if (!ready && P === 'umami') { queue.push([name, data]); return; }
    try {
      if (P === 'umami') window.umami.track(name, data);
      else window.plausible(name, { props: data });
    } catch (e) { }
  }
  window.lennTrack = send;   // utilisable partout : lennTrack('nom', { cle: 'valeur' })

  // ---- événements automatiques ----
  function outil() {
    var v = document.querySelector('main[data-view]:not([hidden])');
    var page = (window.__PAGE || '').replace(/\.html$/, '');
    var vue = v ? v.getAttribute('data-view') : (location.hash || '').slice(1).replace(/[^a-z0-9-]/gi, '').slice(0, 40);
    return (page ? page + '/' : '') + (vue || 'accueil');
  }
  var VERBES = [
    [/^(télécharger|telecharger)/, 'telecharger'], [/^exporter/, 'exporter'], [/^copier/, 'copier'],
    [/^(enregistrer|sauvegarder)/, 'enregistrer'], [/^imprimer/, 'imprimer'], [/^partager/, 'partager'],
    [/^(générer|generer)/, 'generer'], [/^rapport/, 'rapport'], [/^(discuter de|prendre rendez-vous)/, 'contact']
  ];
  document.addEventListener('click', function (e) {
    var t = e.target; if (!t || !t.closest) return;
    var f = t.closest('.SiteFoot a');
    if (f) { try { send('lien-app', { vers: new URL(f.href).hostname }); } catch (x) { } return; }
    if (!CONFIG.actions) return;
    var el = t.closest('button, a[download], a[role="button"], a[class*="Btn"], a[class*="btn"]'); if (!el) return;
    var txt = (el.getAttribute('aria-label') || el.textContent || '').replace(/^[^A-Za-zÀ-ÿ]+/, '').trim().toLowerCase();
    for (var i = 0; i < VERBES.length; i++) {
      if (VERBES[i][0].test(txt)) { send('action', { verbe: VERBES[i][1], outil: outil() }); return; }
    }
  }, true);
})();
