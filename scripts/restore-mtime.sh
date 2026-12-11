#!/usr/bin/env bash
# Remet chaque fichier à la date de son dernier commit Git (checkout complet requis : fetch-depth: 0).
# Jekyll s'en sert ensuite pour renseigner <lastmod> dans sitemap.xml.
set -euo pipefail
git ls-files -z | while IFS= read -r -d '' f; do
  d=$(git log -1 --format=%cI -- "$f")
  [ -n "$d" ] && touch -d "$d" "$f"
done
# Application à page unique : la date de index.html suit aussi celle des scripts et feuilles de style.
latest=$(find . -maxdepth 1 \( -name '*.js' -o -name '*.css' \) -printf '%T@\n' | sort -n | tail -1)
latest=${latest%.*}
if [ -n "$latest" ] && [ "$(stat -c %Y index.html)" -lt "$latest" ]; then touch -d "@$latest" index.html; fi
