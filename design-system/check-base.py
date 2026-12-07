#!/usr/bin/env python3
"""Vérifie que la partie 1 (base commune) est identique dans les quatre style.css.
Usage : depuis le dossier qui contient les quatre apps : python3 Audits/design-system/check-base.py"""
import hashlib, sys
A, B = ">>>>>>>>>> PARTIE 1 — BASE COMMUNE (début)", "<<<<<<<<<< PARTIE 1 — BASE COMMUNE (fin)"
paths = sys.argv[1:] or ["Audits/style.css", "Simulateur/style.css", "Outils/style.css", "Compta/style.css"]
h = {}
for p in paths:
    t = open(p, encoding="utf-8").read()
    h[p] = hashlib.md5(t[t.index(A):t.index(B)].encode()).hexdigest()[:10]
    print(h[p], p)
print("OK : base identique" if len(set(h.values())) == 1 else "ÉCART : la base diffère")
sys.exit(0 if len(set(h.values())) == 1 else 1)
