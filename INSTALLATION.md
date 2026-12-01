# Installer le service d'envoi (emails, relances, alertes, rapports, paiements)

L'application fonctionne sans ce service : vous pouvez préparer chaque email et l'ouvrir dans votre messagerie, et télécharger le rapport PDF. Le service ajoute l'envoi direct avec pièce jointe et tout ce qui doit partir **sans que l'application soit ouverte** (factures récurrentes, relances, alertes, rapport mensuel, paiements en ligne).

Il s'agit d'un Cloudflare Worker (gratuit) dans `worker/`. Il lit un résumé de vos chiffres déposé par l'application dans Firestore (`digest/main`), envoie ce qui est dû une fois par jour (6 h UTC), et dépose les résultats dans Firestore (`inbox/`) pour que l'application les intègre à sa prochaine ouverture. Rien n'est conservé dans le worker.

## 1. Prérequis
- Un compte Cloudflare (gratuit) et `npm i -g wrangler` (ou `npx wrangler`).
- Un compte Resend (gratuit jusqu'à 100 emails/jour) avec **votre domaine vérifié** (DNS SPF/DKIM) ; créez une clé API.
- Un compte de service Firebase : console Firebase → Paramètres du projet → Comptes de service → Générer une clé. Le rôle « Cloud Datastore User » suffit.

## 2. Configurer et déployer
```
cd worker
# éditez wrangler.toml : FIREBASE_PROJECT, OWNER_EMAIL, ALLOWED_ORIGINS (adresse de l'application), MAIL_FROM (adresse sur votre domaine vérifié)
npx wrangler secret put SA_JSON          # collez le contenu du fichier JSON du compte de service
npx wrangler secret put RESEND_API_KEY
npx wrangler secret put STRIPE_WEBHOOK_SECRET   # facultatif, voir §4
npx wrangler secret put PAY_HOOK_KEY            # facultatif, voir §4 (une longue chaîne aléatoire)
npx wrangler deploy
```
Puis, dans `firebase-config.js`, renseignez `window.LC_WORKER_URL = "https://compta-pilote-envois.<votre-compte>.workers.dev"` et déployez le site. Déployez aussi les règles Firestore (`firebase deploy --only firestore:rules`) : elles ajoutent `digest/` et `inbox/`.

Dans l'application : page **Envois et alertes** → pastille « Service d'envoi actif » → « Envoyer un email de test ».

Un push sur `worker/**` ou sur `lc-*.js` redéploie le worker via `.github/workflows/deploy-worker.yml` si les secrets GitHub `CLOUDFLARE_API_TOKEN` et `CLOUDFLARE_ACCOUNT_ID` existent.

## 3. Ce que le worker fait, et ne fait pas
- `POST /send` : réservé au propriétaire (`OWNER_EMAIL`) et aux membres `admin`/`editor` ; le jeton Firebase est vérifié (signature, audience, expiration, adresse vérifiée) et l'origine doit figurer dans `ALLOWED_ORIGINS`.
- Cron quotidien : factures récurrentes à envoyer (uniquement pour les échéances **à partir du jour où l'envoi automatique a été activé**, jamais pour le passé ; une régie sans temps saisi reste en brouillon), relances par niveau (rappel, relance, mise en demeure ; au-delà du niveau automatique vous recevez le message prêt), alertes (baisse de trésorerie, échéances, points d'attention ; au plus un rappel tous les 7 jours, 3 si urgent), rapport mensuel PDF.
- Un envoi qui échoue n'est pas marqué comme fait : il est retenté le lendemain.
- Les notifications du navigateur s'affichent à l'ouverture de l'application (une par jour) ; il n'y a pas de notification poussée en arrière-plan.

## 4. Paiement en ligne et rapprochement
1. Dans **Envois et alertes**, collez votre modèle de lien de paiement avec la variable `{ref}` : pour un Payment Link Stripe, `https://buy.stripe.com/xxxx?client_reference_id={ref}&prefilled_email={email}`. Le lien est ajouté aux factures et relances. Le montant doit être celui de la facture (Stripe : option « le client choisit le prix », ou un lien par facture).
2. Stripe → Développeurs → Webhooks → ajoutez `https://<worker>/hook/stripe`, événement `checkout.session.completed`, et copiez la clé de signature dans `STRIPE_WEBHOOK_SECRET`.
3. Autre prestataire : un `POST https://<worker>/hook/pay?key=<PAY_HOOK_KEY>` avec `{"ref":"<ref>","amount":1200.00,"date":"2026-12-01","provider":"mollie"}` fait de même.
4. À l'ouverture suivante, l'application marque la facture payée **si le montant correspond au TTC** ; sinon elle l'indique dans le journal pour un rapprochement manuel.
5. Virements : l'import du relevé bancaire propose de « rapprocher » chaque encaissement ou paiement qui correspond à une facture ou pièce ouverte (même TTC, numéro ou nom dans le libellé) au lieu de créer un doublon.

## 5. Stockage par année
Avec un compte, les données ne tiennent plus dans un seul document Firestore (limite 1 Mio) : un document par entreprise et par année (`ledger/s_<entreprise>_<année>`), plus `ledger/main` pour les réglages. Seuls les documents modifiés sont réécrits. Les sauvegardes (`history/`) sont découpées de la même façon, les pièces jointes en morceaux. La première ouverture après la mise à jour crée un point de sauvegarde puis migre l'ancien format automatiquement ; l'ancien format reste lisible. Paramètres → « Stockage des données » affiche la taille de chaque document.

## 6. Tests
`node --test tests/*.test.js`
