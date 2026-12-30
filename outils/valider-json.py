#!/usr/bin/env python3
"""Vérifie que les données JSON de Kompagnon se lisent et tiennent debout.

Lancé par la CI avant chaque compilation (et à la main : python3 outils/valider-json.py).
Contrôles : fichiers lisibles, positions [x, y] entières, mondes avec géométrie,
pas d'identifiant en double. Sort avec le code 1 au premier souci (liste complète affichée).
"""
import json
import pathlib
import sys
from urllib.parse import urlsplit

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


def paire(v):
    return isinstance(v, list) and len(v) == 2 and all(type(i) is int for i in v)


def verifier_reperes(f, contenu):
    atlas = json.loads(f.with_name("atlas.json").read_text(encoding="utf-8"))
    acces = f.name == "acces_quetes.json"
    recoupement = f.name == "cartes_recoupees.json"
    vus = set()
    for cle, r in (contenu["objectifs"] if recoupement else contenu).items():
        if not cle.isdigit() or (int(cle) <= 0 and not (acces and cle == "0")) or not isinstance(r, dict):
            souci(f, f"identifiant invalide {cle}")
            continue
        domaines = set()
        for source in r.get("sources", []):
            url = urlsplit(source)
            if url.scheme != "https" or not url.hostname or url.username or url.password:
                souci(f, f"source invalide pour {cle}")
                continue
            domaines.add(url.hostname.lower().removeprefix("www.").rstrip("."))
        if len(domaines) < 2:
            souci(f, f"moins de deux domaines sources pour {cle}")
        if recoupement:
            if not paire(r.get("ancienne")) or not paire(r.get("carte")):
                souci(f, f"recoupement incomplet pour {cle}")
            continue
        if acces:
            if not paire(r.get("salle")) or not r.get("objectifs") or not r.get("note"):
                souci(f, f"salle sans objectifs ou sans explication pour {cle}")
            for oid in r.get("objectifs", []):
                if type(oid) is not int or oid <= 0 or oid in vus:
                    souci(f, f"objectif d'accès en double ou invalide {oid}")
                vus.add(oid)
        elif type(r.get("quete")) is not int or r["quete"] <= 0:
            souci(f, f"quête absente pour {cle}")
        if r.get("variable"):
            if not r.get("note") or r.get("cartes") or r.get("monde") or r.get("camp") or acces:
                souci(f, f"étape sans trajet incohérente pour {cle}")
            continue
        cartes = [r.get("entree")] if acces else r.get("cartes")
        if not isinstance(cartes, list) or not cartes or not all(paire(p) for p in cartes):
            souci(f, f"cartes invalides pour {cle}")
            continue
        if len(set(map(tuple, cartes))) != len(cartes) or (r.get("camp") and len(cartes) != 2):
            souci(f, f"liste de lieux incohérente pour {cle}")
        for x, y in cartes:
            if type(r.get("monde")) is not int or r["monde"] not in atlas.get(f"{x},{y}", []):
                souci(f, f"monde non attesté pour {cle} en [{x},{y}]")


for f in FICHIERS:
    try:
        donnees = json.loads(f.read_text(encoding="utf-8"))
    except Exception as e:  # noqa: BLE001
        souci(f, f"illisible ({e})")
        continue
    nom = f.name
    if nom == "passages_temple.json":
        ids = set()
        for cle, t in donnees.items():
            if not cle.isdigit() or not paire(t.get("salle")) or not t.get("note") or not t.get("objectifs"):
                souci(f, f"passage incomplet {cle}")
            domaines = {urlsplit(u).hostname.removeprefix("www.") for u in t["sources"] if u.startswith("https://") and urlsplit(u).hostname}
            if len(domaines) < 2:
                souci(f, f"sources insuffisantes {cle}")
            for oid in t["objectifs"]:
                if type(oid) is not int or oid <= 0 or oid in ids:
                    souci(f, f"objectif de temple incorrect {oid}")
                ids.add(oid)
    if nom == "mondes_quetes.json":
        reperes = {}
        for r in donnees:
            if not r.get("objectifs") or not r.get("lieu"):
                souci(f, "groupe de mondes incomplet")
            for oid in r.get("objectifs", []):
                if type(oid) is not int or oid <= 0 or str(oid) in reperes:
                    souci(f, f"identifiant invalide ou dupliqué {oid}")
                reperes[str(oid)] = dict(r, cartes=[r.get("position")])
        verifier_reperes(f, reperes)
    if nom in ("acces_quetes.json", "reperes_quetes.json", "cartes_recoupees.json"):
        try:
            verifier_reperes(f, donnees)
        except (ValueError, KeyError, TypeError, AttributeError, OSError) as exc:
            souci(f, f"registre non vérifiable ({exc})")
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
        if type(donnees.get("_revision")) is not int or donnees["_revision"] < 1:
            souci(f, "révision des positions absente ou invalide")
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
