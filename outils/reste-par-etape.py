"""Prépare le contrôle manuel par étape sans proposer de position dans le jeu."""
import csv
from collections import defaultdict
from pathlib import Path


def lire(nom):
    with Path(nom).open(encoding="utf-8-sig", newline="") as fichier:
        yield from csv.DictReader(fichier, delimiter=";")


def contexte(obj):
    if not obj:
        return ""
    return obj["objectif"] + " • " + obj["texte"]


def main():
    etapes = defaultdict(list)
    for ligne in lire("audit-positions.csv"):
        etapes[ligne["quete"], ligne["etape"]].append(ligne)
    suivi = {(r["quête"], r["objectif"]): r for r in lire("recherches-web.csv")}
    lignes = []
    for (quete, etape), objectifs in etapes.items():
        for i, o in enumerate(objectifs):
            if o["statut"] != "inconnu":
                continue
            r = suivi[quete, o["objectif"]]
            avant = contexte(objectifs[i - 1] if i else None)
            apres = contexte(objectifs[i + 1] if i + 1 < len(objectifs) else None)
            lignes.append([quete, o["nom"], etape, o["objectif"], avant,
                           r["intitulé"], apres, r["état"],
                           r["liens vérifiés ou à relire"]])
    with Path("reste-par-etape.csv").open("w", encoding="utf-8-sig", newline="") as f:
        out = csv.writer(f, delimiter=";", quoting=csv.QUOTE_ALL)
        out.writerow(["Quête", "Nom", "Étape", "Objectif", "Avant", "À vérifier",
                      "Après", "État de la recherche", "Pistes à relire"])
        out.writerows(lignes)
    print(len(lignes), "objectifs dans", len({r[0] for r in lignes}), "quêtes")


if __name__ == "__main__":
    main()
