# Accessibilité : contrôles et écarts restants

## Contrôlé automatiquement (Chromium, thème sombre et clair, pages d'accueil et pages d'outils)
- Cibles interactives de moins de 44 px : 0 sur les pages testées (Auditeur, Simulateur, Laboratoire, Comptabilité).
- Contraste du texte courant : 4,5 : 1 atteint, mesuré sur les pixels réellement affichés derrière le texte. Les titres en dégradé et les chiffres en contour ne sont pas mesurables par cette méthode.

## Valeurs encore en dur dans les règles (hors blocs de tokens)
| App | Couleurs | Espacements hors échelle | Rayons | Durées |
|---|---|---|---|---|
| Audits | 60 (34 distinctes) | 35 | 2 | 2 |
| Simulateur | 33 (20 distinctes) | 31 | 2 | 2 |
| Outils | 58 (46 distinctes) | 38 | 3 | 2 |
| Compta | 11 (8 distinctes) | 29 | 2 | 2 |

Ce sont des dégradés, des teintes d'état ponctuelles et des valeurs de 5 à 10 px dans des composants précis : à convertir en tokens un composant à la fois.

## Écarts connus, non traités
- Noms accessibles des boutons répétés dans un tableau (« Supprimer l'emprunt » est identique sur chaque ligne) : ajouter le nom de la ligne.
- Parcours clavier complet, lecteur d'écran et zoom 200 % : non testés.
- États de chargement de plus de 10 secondes (estimation affichée) : non audités.
- Thèmes personnalisés d'entreprise dans Comptabilité : conservent leurs propres couleurs, sans contrôle de contraste automatique.
