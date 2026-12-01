/* cloud.js : connexion Firebase (Google) pour l'hébergement Firebase.
   Fournit à app.js la même interface que l'environnement Claude (window.claude.use(...)) :
   db (Firestore), user (id, droits), downloads, assets (pièces jointes) et sample (absent).
   Sans configuration Firebase, ou si la personne choisit « Continuer sans compte »,
   l'application reste en mode local (données dans ce navigateur). */
(function () {
  'use strict';
  if (window.claude || !window.FIREBASE_CONFIG) return;
  const V = '10.12.2', BASE = 'https://www.gstatic.com/firebasejs/' + V + '/';
  const owner = String(window.LC_OWNER_EMAIL || '').toLowerCase();
  const load = u => new Promise((ok, ko) => { const s = document.createElement('script'); s.src = u; s.onload = ok; s.onerror = () => ko(new Error('Chargement impossible : ' + u)); document.head.appendChild(s); });
  let ready = null, role = 'viewer', user = null, db = null, auth = null, skipped = false;

  function overlay(html) {
    let o = document.getElementById('lc-login');
    if (!o) { o = document.createElement('div'); o.id = 'lc-login'; o.setAttribute('role', 'dialog'); o.setAttribute('aria-modal', 'true'); document.body.appendChild(o); }
    o.style.cssText = 'position:fixed;inset:0;z-index:100;background:rgba(14,19,18,.6);display:flex;align-items:center;justify-content:center;padding:16px;font:14px/1.5 "IBM Plex Sans",system-ui,sans-serif';
    o.innerHTML = '<div style="background:var(--surface,#fffefb);color:var(--ink,#17201e);border:1px solid var(--line,#e3dfd4);border-radius:14px;padding:24px;max-width:420px;width:100%;box-shadow:0 20px 50px -20px rgba(0,0,0,.5)">' + html + '</div>';
    return o;
  }
  const hide = () => { const o = document.getElementById('lc-login'); if (o) o.remove(); };
  const btn = (id, label, pri) => '<button id="' + id + '" style="cursor:pointer;font:inherit;font-weight:600;border-radius:10px;padding:10px 16px;min-height:40px;border:1px solid ' + (pri ? 'var(--btn,#1b2523)' : 'var(--line2,#d3cec0)') + ';background:' + (pri ? 'var(--btn,#1b2523)' : 'transparent') + ';color:' + (pri ? 'var(--onbtn,#fffefb)' : 'inherit') + ';width:100%;margin-top:8px">' + label + '</button>';

  function askLogin(msg) {
    return new Promise(res => {
      overlay('<h2 style="margin:0 0 8px;font:600 20px Newsreader,Georgia,serif">Compta Pilote</h2><p style="margin:0 0 6px">' + (msg || 'Connectez-vous pour retrouver votre comptabilité sur tous vos appareils.') + '</p>' + btn('lc-go', 'Se connecter avec Google', true) + btn('lc-skip', 'Continuer sans compte (données sur cet appareil)', false));
      document.getElementById('lc-go').onclick = async () => {
        try { const p = new firebase.auth.GoogleAuthProvider(); await auth.signInWithPopup(p); hide(); res(true); }
        catch (e) { askLogin('Connexion impossible : ' + (e && e.code === 'auth/popup-closed-by-user' ? 'fenêtre fermée.' : (e && e.message) || 'erreur')).then(res); }
      };
      document.getElementById('lc-skip').onclick = () => { skipped = true; hide(); res(false); };
    });
  }

  async function init() {
    await load(BASE + 'firebase-app-compat.js');
    await Promise.all([load(BASE + 'firebase-auth-compat.js'), load(BASE + 'firebase-firestore-compat.js')]);
    firebase.initializeApp(window.FIREBASE_CONFIG);
    auth = firebase.auth(); db = firebase.firestore();
    try { await db.enablePersistence({ synchronizeTabs: true }); } catch (e) { /* plusieurs onglets ou navigateur sans IndexedDB : sans conséquence */ }
    user = await new Promise(r => { const u = auth.onAuthStateChanged(x => { u(); r(x); }); });
    if (!user) { if (!(await askLogin())) return null; user = auth.currentUser; }
    if (!user.emailVerified) { overlay('<p style="margin:0">Votre adresse Google n\'est pas vérifiée : accès refusé.</p>' + btn('lc-skip2', 'Continuer sans compte', false)); await new Promise(r => { document.getElementById('lc-skip2').onclick = () => { hide(); r(); }; }); skipped = true; return null; }
    const mail = (user.email || '').toLowerCase();
    if (mail === owner) role = 'admin';
    else {
      try { const m = await db.doc('members/' + mail).get(); role = m.exists ? m.data().role : null; } catch (e) { role = null; }
      if (!role) {
        overlay('<p style="margin:0 0 6px"><b>Accès non autorisé</b></p><p style="margin:0">' + mail + ' n\'a pas été invité. Demandez une invitation au propriétaire, ou continuez sans compte.</p>' + btn('lc-skip3', 'Continuer sans compte', false) + btn('lc-out', 'Changer de compte Google', false));
        await new Promise(r => { document.getElementById('lc-skip3').onclick = () => { hide(); r(); }; document.getElementById('lc-out').onclick = async () => { await auth.signOut(); location.reload(); }; });
        skipped = true; return null;
      }
    }
    try { db.collection('access').add({ uid: user.uid, email: mail, at: Date.now(), page: location.pathname }).catch(() => { }); } catch (e) { }
    return db;
  }
  const getDb = () => skipped ? Promise.resolve(null) : (ready || (ready = init().catch(e => { console.error(e); skipped = true; hide(); return null; })));

  /* pièces jointes : stockées dans Firestore (le plan gratuit n'inclut pas Storage), par année */
  const MAXB = 5 * 1024 * 1024;
  async function shrink(file) {
    if (!/^image\/(jpeg|png|webp)$/.test(file.type)) return file;
    try {
      const bmp = await createImageBitmap(file), k = Math.min(1, 1800 / Math.max(bmp.width, bmp.height));
      const c = document.createElement('canvas'); c.width = Math.round(bmp.width * k); c.height = Math.round(bmp.height * k);
      c.getContext('2d').drawImage(bmp, 0, 0, c.width, c.height);
      const blob = await new Promise(r => c.toBlob(r, 'image/jpeg', 0.72));
      return blob && blob.size < file.size ? new File([blob], file.name.replace(/\.\w+$/, '') + '.jpg', { type: 'image/jpeg' }) : file;
    } catch (e) { return file; }
  }
  const b64of = blob => new Promise((ok, ko) => { const r = new FileReader(); r.onload = () => ok(String(r.result).split(',')[1] || ''); r.onerror = ko; r.readAsDataURL(blob); });
  const assets = {
    async upload(file) {
      const d = await getDb(); if (!d) throw new Error('hors ligne');
      const f = await shrink(file); if (f.size > MAXB) throw new Error('Fichier trop volumineux (5 Mo maximum).');
      const id = new Date().getFullYear() + '_' + Math.random().toString(36).slice(2, 10);
      await LCStore.putBlob(d, 'ledger/p_' + id, await b64of(f), { type: f.type || 'application/octet-stream', name: f.name, size: f.size });
      return { id, url: '#pj/' + id, size: f.size };
    },
    async open(id) {
      const d = await getDb(); const b = d && await LCStore.getBlob(d, 'ledger/p_' + id);
      if (!b) { alert('Pièce introuvable.'); return; }
      const bin = atob(b.b64), u = new Uint8Array(bin.length); for (let i = 0; i < bin.length; i++) u[i] = bin.charCodeAt(i);
      window.open(URL.createObjectURL(new Blob([u], { type: b.type })), '_blank', 'noopener');
    }
  };
  document.addEventListener('click', e => { const a = e.target.closest && e.target.closest('a[href^="#pj/"]'); if (a) { e.preventDefault(); assets.open(a.getAttribute('href').slice(4)); } });

  const downloads = {
    async save(o) {
      const data = o.data, blob = data instanceof Blob ? data : new Blob([data], { type: /\.pdf$/i.test(o.filename) ? 'application/pdf' : 'text/plain;charset=utf-8' });
      const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = o.filename; document.body.appendChild(a); a.click();
      setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 1500);
    }
  };

  window.claude = {
    cloud: true,
    async use(cap) {
      if (cap === 'db') return getDb();
      if (cap === 'user') { const d = await getDb(); return d ? { id: async () => user.uid, canEdit: async () => role === 'admin' || role === 'editor', email: async () => user.email, signOut: () => auth.signOut().then(() => location.reload()) } : null; }
      if (cap === 'downloads') return downloads;
      if (cap === 'assets') { const d = await getDb(); return d ? assets : null; }
      if (cap === 'idtoken') { const d = await getDb(); return d ? () => user.getIdToken() : null; }
      throw new Error('indisponible');
    }
  };
})();
