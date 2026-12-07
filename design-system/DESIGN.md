---
version: alpha
name: Lennouille
description: Système de design commun aux quatre applications Lennouille (Auditeur, Simulateur, Laboratoire, Comptabilité) : bleu profond en dégradé, Syne pour les titres, Montserrat pour le texte, vouvoiement.
colors:
  primary: "#0A4AB5"
  on-primary: "#FFFFFF"
  secondary: "#3A4A7A"
  on-secondary: "#FFFFFF"
  tertiary: "#1860C0"
  neutral: "#F4F8FE"
  success: "#1A7F4B"
  on-success: "#FFFFFF"
  warning: "#B45309"
  on-warning: "#FFFFFF"
  error: "#B42318"
  on-error: "#FFFFFF"
  info: "#0A4AB5"
  on-info: "#FFFFFF"
  light:
    surface: "#FFFFFF"
    on-surface: "#0A1A4D"
    surface-container-low: "#F4F8FE"
    surface-container: "#CFE3FB"
    outline: "#6B86B8"
  dark:
    primary: "#FFFFFF"
    on-primary: "#0A4AB5"
    surface: "#0A3590"
    on-surface: "#FFFFFF"
    surface-container-low: "#0A4AB5"
    surface-container: "#1860C0"
    outline: "#FFFFFF"
typography:
  headline-display: { fontFamily: Syne, fontSize: 48px, fontWeight: 600, lineHeight: 1.1, letterSpacing: -0.012em }
  headline-lg: { fontFamily: Syne, fontSize: 32px, fontWeight: 600, lineHeight: 1.2 }
  headline-md: { fontFamily: Syne, fontSize: 24px, fontWeight: 600, lineHeight: 1.25 }
  headline-sm: { fontFamily: Syne, fontSize: 20px, fontWeight: 600, lineHeight: 1.3 }
  body-lg: { fontFamily: Montserrat, fontSize: 18px, fontWeight: 400, lineHeight: 1.6 }
  body-md: { fontFamily: Montserrat, fontSize: 16px, fontWeight: 400, lineHeight: 1.6 }
  body-sm: { fontFamily: Montserrat, fontSize: 14px, fontWeight: 400, lineHeight: 1.5 }
  label-lg: { fontFamily: Montserrat, fontSize: 16px, fontWeight: 600, lineHeight: 1.2 }
  label-md: { fontFamily: Montserrat, fontSize: 14px, fontWeight: 600, lineHeight: 1.2 }
  label-sm: { fontFamily: Montserrat, fontSize: 12px, fontWeight: 600, lineHeight: 1.2, letterSpacing: 0.08em }
rounded:
  none: 0px
  sm: 4px
  md: 8px
  lg: 12px
  xl: 16px
  full: 9999px
spacing:
  base: 16px
  xs: 4px
  sm: 8px
  md: 16px
  lg: 24px
  xl: 32px
  2xl: 48px
  3xl: 64px
  4xl: 96px
  gutter: 24px
  margin: 32px
motion:
  state-change: { duration: 100ms, delay: 0ms, timingFunction: ease-out }
  surface-enter: { duration: 250ms, delay: 0ms, timingFunction: "cubic-bezier(0.2, 0, 0, 1)" }
  surface-exit: { duration: 150ms, delay: 0ms, timingFunction: "cubic-bezier(0.3, 0, 1, 1)" }
components:
  button-primary:
    backgroundColor: "{colors.primary}"
    textColor: "{colors.on-primary}"
    typography: "{typography.label-md}"
    rounded: "{rounded.full}"
    padding: 16px
    height: 44px
  button-secondary:
    backgroundColor: "{colors.light.surface}"
    textColor: "{colors.primary}"
    typography: "{typography.label-md}"
    rounded: "{rounded.full}"
    padding: 16px
    height: 44px
  button-danger:
    backgroundColor: "{colors.error}"
    textColor: "{colors.on-error}"
    typography: "{typography.label-md}"
    rounded: "{rounded.full}"
    padding: 16px
    height: 44px
  input-default:
    backgroundColor: "{colors.light.surface}"
    textColor: "{colors.light.on-surface}"
    typography: "{typography.body-md}"
    rounded: "{rounded.md}"
    height: 44px
  card-outlined:
    backgroundColor: "{colors.light.surface}"
    textColor: "{colors.light.on-surface}"
    rounded: "{rounded.lg}"
    padding: 24px
---

## Overview

Famille de quatre applications web utilitaires pour un public professionnel (consultants UX, prospects qui demandent un devis, indépendants qui suivent leur comptabilité). Personnalité : précise, calme, sérieuse sans froideur. Principes : (1) une action principale par écran ; (2) le texte est toujours lisible avant d'être beau ; (3) un seul vocabulaire visuel pour les quatre apps ; (4) rien ne bouge sans raison.

Les 4 `style.css` ont la même structure : **partie 1 = base commune, identique octet pour octet** (tokens, polices, fond, composants communs) ; **partie 2 = règles propres à l'app**. Contrôle, depuis le dossier qui contient les quatre apps : `python3 Audits/design-system/check-base.py`.

## Colors

Trois couches de tokens : primitives (`--blue-600`, `--alpha-white-26`…) → sémantiques (`--color-primary`, `--color-on-primary`, `--color-surface`, `--color-text`, `--color-outline`, `--color-error`…) → composants. Un composant ne lit jamais une primitive. Le thème sombre (défaut) et le thème clair réassignent uniquement les tokens sémantiques. Les anciens noms (`--Bg`, `--Card`, `--Tx`, `--Primary`…) sont des alias vers les sémantiques : ne plus en créer.

Ajustement de contraste (voir CHANGELOG) : le fond sombre est un dégradé de `#002599` à `#1860C0` (l'ancien stop `#207EDE` donnait 4,1 : 1 sous du texte blanc, le halo `#4FA0EE` 2,8 : 1). Les contours de champ valent au moins 3 : 1.

| Paire | Rapport | Seuil atteint |
|---|---|---|
| sombre : texte sur fond clair du dégradé | 6.05 : 1 | oui |
| sombre : texte atténué sur fond clair du dégradé | 5.31 : 1 | oui |
| sombre : texte sur surface | 10.91 : 1 | oui |
| sombre : on-primary sur primary | 7.9 : 1 | oui |
| sombre : erreur sur surface | 5.34 : 1 | oui |
| sombre : succès sur surface | 6.03 : 1 | oui |
| sombre : avertissement sur surface | 6.54 : 1 | oui |
| clair : texte sur fond | 15.54 : 1 | oui |
| clair : texte atténué sur fond | 8.07 : 1 | oui |
| clair : texte très atténué sur fond | 5.34 : 1 | oui |
| clair : on-primary sur primary | 7.9 : 1 | oui |
| clair : lien sur fond | 7.41 : 1 | oui |
| clair : contour de champ (UI 3:1) sur blanc | 3.67 : 1 | oui |
| clair : erreur sur fond | 6.17 : 1 | oui |
| clair : succès sur fond | 4.71 : 1 | oui |
| clair : avertissement sur fond | 4.71 : 1 | oui |

Le sens n'est jamais porté par la couleur seule : statuts = icône ou texte + couleur ; liens dans un texte = soulignés.

## Typography

Deux familles : Syne (titres, chiffres clés, étiquettes en capitales) et Montserrat (texte, interface), avec repli `system-ui, sans-serif`. Dix niveaux fermés (tableau YAML ci-dessus), unités en `rem`, taille minimale 12 px (`label-sm`), corps de texte 16 px (14 px pour les tableaux denses de Comptabilité), interligne sans unité, longueur de ligne limitée à 75 caractères (`--measure-text`). Pas plus de trois poids par écran.

## Layout

Grille de 4 px, pas principal de 8 px. Échelle fermée : 4, 8, 16, 24, 32, 48, 64, 96 px (`--space-xs` à `--space-4xl`). Colonne de navigation fixe à gauche, contenu max `75rem`. Points de rupture (documentation, une media query ne lit pas `var()`) : 40, 48, 64, 80 rem. Cible tactile minimale 44 × 44 px (`--size-target`), 8 px d'espace entre deux cibles voisines. Exception documentée : filets et ajustements optiques de moins de 4 px.

## Elevation & Depth

Pas d'ombres portées : la profondeur vient du verre (`--color-surface-glass`, flou de 8 px sur le thème sombre) et d'un trait clair en haut des cartes. Empilement (`z-index`) : `--z-base` 1, `--z-sticky` 1000, `--z-dropdown` 1100, `--z-overlay` 1200, `--z-modal` 1300, `--z-popover` 1400, `--z-toast` 1500, `--z-top` 1600.

## Shapes

Échelle de rayons : 0, 4, 8, 12, 16 px et `full`. Boutons et pastilles : `full`. Champs : `md`. Cartes : `lg`. Cases à cocher : `sm`.

## Motion & Micro-interaction

Trois tokens : `state-change` (100 ms, survol, focus), `surface-enter` (250 ms), `surface-exit` (150 ms). Avec `prefers-reduced-motion: reduce`, les animations et transitions sont réduites à 0,01 ms. Anneau de focus visible partout (`:focus-visible`, 2 px, décalage 2 px, couleur `--color-focus-ring`).

## Voice & Content Strategy

Voix : vouvoiement dans les quatre apps (contexte professionnel et financier), registre direct, phrases courtes, verbes d'action. Décision de voix prise une fois pour toutes ; à valider par le propriétaire du produit.

- Casse de phrase partout ; pas de capitales de titre.
- Boutons : verbe + objet, 1 à 3 mots (« Ajouter l'emprunt », « Exporter en PDF ») ; jamais « OK », « Valider », « Soumettre », « Suivant » seuls.
- Erreurs : dire ce qui s'est passé et comment le corriger ; sans « Oups », « Désolé », « Veuillez », sans point d'exclamation.
- Confirmation destructive : la conséquence dans le titre, le même verbe dans le bouton, une alternative claire (« Garder »).
- Typographie : apostrophe courbe ’, guillemets « », espace insécable avant `:`, `;`, `?`, `!`, `»` ; dates « 29 novembre 2026 » ; nombres « 12 345,67 € » ; heures « 14 h 30 ».
- Pas d'émoji décoratif. Symboles fonctionnels (✓, ✕) toujours accompagnés d'un texte.

## Components

Références canoniques (chemins relatifs à ce dossier) : @components/button.html#button-primary, @components/input-field.html#input-default, @components/card.html#card-outlined. Chaque composant décrit ses états (défaut, survol, focus, actif, désactivé, chargement, erreur) et ses attributs d'accessibilité.

## Do's and Don'ts

- À faire : une seule action principale par écran ; libellés visibles pour les icônes ; cibles d'au moins 44 px ; tokens sémantiques uniquement.
- À faire : modifier la partie 1 d'un `style.css`, puis la recopier telle quelle dans les trois autres, puis lancer `check-base.py`.
- À éviter : couleur, espacement, rayon ou durée en dur dans une règle de composant ; `!important` hors plancher d'accessibilité ; plus de deux niveaux de gravité visibles en même temps.
