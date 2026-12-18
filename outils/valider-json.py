#!/usr/bin/env python3
"""Vérifie que les données JSON de Kompagnon se lisent et tiennent debout.

Lancé par la CI avant chaque compilation (et à la main : python3 outils/valider-json.py).
Contrôles : fichiers lisibles, positions [x, y] entières, mondes avec géométrie,
pas d'identifiant en double. Sort avec le code 1 au premier souci (liste complète affichée).
"""
import json
import pathlib
import sys

RACINE = pathlib.Path(__file__).resolve().parent.parent
FICHIERS = sorted(
    list((RACINE / "src-tauri" / "src").glob("*.json"))
    + [RACINE / "src-tauri" / "tauri.conf.json", RACINE / "src-tauri" / "capabilities" / "default.json"]
    + list((RACINE / "ui").glob("**/*.json"))
)
soucis = []


def souci(fichier, texte):
    soucis.append(f"{fichier.relative_to(RACINE)} : {texte}")


def doublons(fichier, elements, cle, quoi):
    vus = set()
    for e in elements:
        v = e.get(cle) if isinstance(e, dict) else None
        if v is None:
            continue
        if v in vus:
            souci(fichier, f"{quoi} {v!r} en double")
        vus.add(v)


for f in FICHIERS:
    try:
        donnees = json.loads(f.read_text(encoding="utf-8"))
    except Exception as e:  # noqa: BLE001
        souci(f, f"illisible ({e})")
        continue
    nom = f.name
    if nom == "mondes_dofusdb.json":
        mondes = donnees.get("mondes") or []
        if not mondes:
            souci(f, "aucun monde")
        ids = set()
        for m in mondes:
            # [id, nom, origine x, origine y, largeur carte, hauteur carte, largeur image, hauteur image]
            if not (isinstance(m, list) and len(m) >= 8 and isinstance(m[0], int) and isinstance(m[1], str)):
                souci(f, f"monde mal formé : {m}")
                continue
            if m[0] in ids:
                souci(f, f"monde {m[0]} en double")
            ids.add(m[0])
            if not all(isinstance(n, (int, float)) and n > 0 for n in m[4:8]):
                souci(f, f"géométrie manquante pour {m[1]}")
    if nom == "tauri.conf.json":
        fenetres = donnees.get("app", {}).get("windows", [])
        doublons(f, fenetres, "label", "fenêtre")
        for w in fenetres:
            if w.get("create", True) is not False:
                souci(f, f"la fenêtre {w.get('label')} doit avoir \"create\": false (créée par creer_fenetres)")
    if nom == "positions_connues.json":
        def carte(p):
            return isinstance(p, list) and len(p) == 2 and all(isinstance(n, int) for n in p)
        def valide(v):
            if carte(v) or (isinstance(v, list) and v and all(carte(p) for p in v)):
                return True
            # { "note": … } (pas de carte fixe) ou { "cartes": [...], "note": … }
            return isinstance(v, dict) and ("note" in v or "cartes" in v) and all(carte(p) for p in v.get("cartes", []))
        for cle, valeur in (donnees.get("objectifs") or {}).items():
            if not valide(valeur):
                souci(f, f"position mal formée pour {cle} : {valeur}")

print(f"{len(FICHIERS)} fichiers JSON vérifiés.")
if soucis:
    print("\n".join("✗ " + s for s in soucis))
    sys.exit(1)
print("✓ aucun souci")
