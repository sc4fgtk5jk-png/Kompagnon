#!/usr/bin/env python3
"""Audit des données intégrées à Kompagnon (feuille de route 0.56, « script d'audit »).

Complète valider-json.py (qui vérifie la forme) en contrôlant le fond, sans réseau :
- aucune sous-zone ou zone orpheline (zone / super-zone / monde inexistant) ;
- aucun monde référencé qui n'existe pas ;
- aucune coordonnée manquante ou hors de la carte dans les positions connues et les événements ;
- aucun objectif positionné deux fois de façon contradictoire (base permanente / événement) ;
- aucun Dofus en double, chaque fiche complète ;
- dates d'événement cohérentes.

Les homonymes dans deux mondes différents sont signalés en avertissement (Kompagnon les ignore).
Lancé par la CI : python3 outils/audit-donnees.py (code 1 s'il y a une erreur).
"""
import datetime
import json
import pathlib
import sys

RACINE = pathlib.Path(__file__).resolve().parent.parent
SRC = RACINE / "src-tauri" / "src"
BORNE = 150
erreurs, avertissements, bilan = [], [], []


def erreur(t):
    erreurs.append(t)


def lire(nom):
    return json.loads((SRC / nom).read_text(encoding="utf-8"))


def case_ok(p):
    return isinstance(p, list) and len(p) == 2 and all(isinstance(n, int) and abs(n) <= BORNE for n in p)


def cartes_de(v):
    """[x, y], [[x, y], …] ou {"cartes": […], "note": …} → liste de cases."""
    if isinstance(v, dict):
        return v.get("cartes") or []
    if isinstance(v, list) and v and isinstance(v[0], list):
        return v
    return [v] if isinstance(v, list) else []


def cles(nom):
    import unicodedata
    s = unicodedata.normalize("NFD", nom.lower())
    s = "".join(c if c.isalnum() else " " for c in s if unicodedata.category(c) != "Mn")
    return " ".join(s.split())


# ---------- Mondes, zones, sous-zones ----------
m = lire("mondes_dofusdb.json")
mondes = {x[0] for x in m["mondes"]}
super_zones = {x[0] for x in m["super_zones"]}
zones = {}
for z in m["zones"]:
    zid, nom, sup, carte = z[0], z[1], z[2], z[3]
    if not nom.strip():
        erreur(f"zone {zid} sans nom")
    if sup not in super_zones:
        erreur(f"zone {zid} « {nom} » : super-zone {sup} inexistante")
    if carte and carte > 0 and carte not in mondes:
        erreur(f"zone {zid} « {nom} » : monde {carte} inexistant")
    zones[zid] = z
for s in m["sous_zones"]:
    sid, nom, zone, carte = s[0], s[1], s[2], s[3]
    if not nom.strip():
        erreur(f"sous-zone {sid} sans nom")
    if zone not in zones:
        erreur(f"sous-zone {sid} « {nom} » : zone {zone} inexistante (orpheline)")
    if carte and carte > 0 and carte not in mondes:
        erreur(f"sous-zone {sid} « {nom} » : monde {carte} inexistant")
for x in m["super_zones"]:
    if x[2] and x[2] not in mondes:
        erreur(f"super-zone {x[0]} : monde {x[2]} inexistant")


def monde_de_sous_zone(s):
    if s[3] and s[3] > 0:
        return s[3]
    z = zones.get(s[2])
    return z[3] if z and z[3] > 0 else None


par_nom = {}
for s in m["sous_zones"]:
    par_nom.setdefault(cles(s[1]), set()).add(monde_de_sous_zone(s))
for nom, ms in par_nom.items():
    if len(ms) > 1:
        avertissements.append(f"sous-zone « {nom} » dans plusieurs mondes {sorted(map(str, ms))}")
bilan.append(f"{len(mondes)} mondes, {len(zones)} zones, {len(m['sous_zones'])} sous-zones")

# ---------- Positions connues (quêtes permanentes) ----------
pc = lire("positions_connues.json")
positions = {}
for cle, v in (pc.get("objectifs") or {}).items():
    if not cle.isdigit():
        erreur(f"positions_connues : identifiant d'objectif « {cle} » pas numérique")
    cartes = cartes_de(v)
    if isinstance(v, dict) and not cartes and not v.get("note"):
        erreur(f"positions_connues {cle} : ni carte ni note")
    for p in cartes:
        if not case_ok(p):
            erreur(f"positions_connues {cle} : coordonnée manquante ou hors carte {p}")
    if len({tuple(p) for p in cartes if isinstance(p, list)}) != len(cartes) and not (isinstance(v, dict) and "note" in v):
        avertissements.append(f"positions_connues {cle} : même case répétée (voulu ? ajouter une note)")
    positions[cle] = cartes
bilan.append(f"{len(positions)} objectifs positionnés (quêtes permanentes)")

# ---------- Événements ----------
ev = lire("evenements.json")
ids_evt = set()
for e in ev.get("evenements", []):
    eid = e.get("id")
    if eid in ids_evt:
        erreur(f"événement {eid} en double")
    ids_evt.add(eid)
    try:
        debut = datetime.date.fromisoformat(e["debut"])
        fin = datetime.date.fromisoformat(e["fin"])
        masquer = datetime.date.fromisoformat(e["masquer_apres"])
        if not debut <= fin <= masquer:
            erreur(f"événement {eid} : dates incohérentes (début {debut}, fin {fin}, masqué après {masquer})")
    except (KeyError, ValueError) as x:
        erreur(f"événement {eid} : date manquante ou illisible ({x})")
    chapitres, quetes = set(), set()
    for q in e.get("quetes", []):
        if q.get("ch") in chapitres:
            erreur(f"événement {eid} : chapitre {q.get('ch')} en double")
        chapitres.add(q.get("ch"))
        # id 0 = chapitre annoncé, pas encore sorti (pas encore dans DofusDB).
        if q.get("id") and q.get("id") in quetes:
            erreur(f"événement {eid} : quête {q.get('id')} en double")
        if q.get("id"):
            quetes.add(q.get("id"))
        if not isinstance(q.get("id"), int) or not q.get("nom"):
            erreur(f"événement {eid} : quête mal remplie {q}")
        if q.get("code") and not q.get("sources"):
            erreur(f"événement {eid} ch{q.get('ch')} : code sans source")
    for cle, v in (e.get("positions") or {}).items():
        if not cle.isdigit():
            erreur(f"événement {eid} : objectif « {cle} » pas numérique")
        cartes = cartes_de(v)
        for p in cartes:
            if not case_ok(p):
                erreur(f"événement {eid} objectif {cle} : coordonnée manquante ou hors carte {p}")
        if cle in positions and positions[cle] and cartes and sorted(map(tuple, positions[cle])) != sorted(map(tuple, cartes)):
            erreur(f"objectif {cle} positionné différemment dans positions_connues et l'événement {eid}")
    bilan.append(f"événement {eid} : {len(quetes)} quêtes, {len(e.get('positions') or {})} objectifs positionnés")

# ---------- Dofus ----------
dc = lire("dofus_connus.json")
items = set()
for d in dc.get("dofus", []):
    if d.get("item") in items:
        erreur(f"Dofus {d.get('item')} en double")
    items.add(d.get("item"))
    for champ in ("item", "nom", "niveau", "zone", "obtention", "resume"):
        if not d.get(champ):
            erreur(f"Dofus {d.get('nom') or d.get('item')} : champ « {champ} » manquant")
bilan.append(f"{len(items)} Dofus")

print("Audit des données de Kompagnon")
for b in bilan:
    print("  · " + b)
for a in avertissements:
    print("  ⚠ " + a)
if erreurs:
    print("\n".join("✗ " + e for e in erreurs))
    sys.exit(1)
print(f"✓ aucune erreur ({len(avertissements)} avertissement(s))")
