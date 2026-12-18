#!/usr/bin/env python3
"""Fabrique le paquet de données de Kompagnon (feuille de route 0.56, pipeline JSON versionné).

donnees.json = { format, version, app_min, fichiers: { nom: texte JSON } } + donnees.json.sha256.
Publié par la CI dans la release GitHub « donnees » à chaque changement sur main ; Kompagnon
(0.56.10 et plus) le télécharge, vérifie le SHA-256 et le garde avec la version d'avant.
Usage : python3 outils/paquet-donnees.py <dossier de sortie> [sha du commit]
"""
import datetime
import hashlib
import json
import pathlib
import sys

RACINE = pathlib.Path(__file__).resolve().parent.parent
SRC = RACINE / "src-tauri" / "src"
FICHIERS = ["positions_connues.json", "evenements.json", "dofus_connus.json", "mondes_dofusdb.json", "la_source.json", "strategies_donjons.json"]
APP_MIN = "0.56.10"

sortie = pathlib.Path(sys.argv[1] if len(sys.argv) > 1 else "sortie-donnees")
commit = (sys.argv[2] if len(sys.argv) > 2 else "local")[:7]
sortie.mkdir(parents=True, exist_ok=True)
fichiers = {}
for nom in FICHIERS:
    texte = (SRC / nom).read_text(encoding="utf-8")
    json.loads(texte)  # refuse un fichier abîmé
    fichiers[nom] = texte
# Version = empreinte du contenu (même données → même version, pas de republication inutile).
empreinte = hashlib.sha256(json.dumps(fichiers, sort_keys=True).encode("utf-8")).hexdigest()[:10]
paquet = {
    "format": 1,
    "version": datetime.datetime.now(datetime.timezone.utc).strftime("%Y-%m-%d") + "-" + empreinte,
    "empreinte": empreinte,
    "commit": commit,
    "app_min": APP_MIN,
    "source": "Kompagnon : positions vérifiées, événements, Dofus, mondes et La Source. Données de jeu : DofusDB (licence LPNC-IA 1.0, usage non commercial).",
    "fichiers": fichiers,
}
octets = json.dumps(paquet, ensure_ascii=False).encode("utf-8")
(sortie / "donnees.json").write_bytes(octets)
sha = hashlib.sha256(octets).hexdigest()
(sortie / "donnees.json.sha256").write_text(f"{sha}  donnees.json\n", encoding="utf-8")
(sortie / "empreinte.txt").write_text(empreinte + "\n", encoding="utf-8")
print(f"Paquet {paquet['version']} : {len(fichiers)} fichiers, {len(octets)} octets, SHA-256 {sha}")
