# Récupérer les fichiers embarqués dans Kompagnon.exe

Ces scripts ont servi le 16/12/2026 à retrouver l'interface exacte de la v0.33 à partir de
l'exe livré (les sources avaient été perdues avec un ancien environnement de travail).

Prérequis : `pip install pefile brotli`.

- `extract_assets.py <exe> <dossier>` : retrouve les fichiers de `ui/` (Tauri les embarque
  compressés en brotli dans une table phf ; on repère les clés « /index.html », etc., puis
  les pointeurs vers ces clés, puis la donnée compressée voisine).
- `extract_json.py <exe> <dossier>` : retrouve les JSON embarqués par `include_str!`
  (`positions_connues.json`, `dofus_connus.json`).
- `extract_icon.py <exe> <fichier.ico>` : retrouve l'icône de l'exe.

Ne lancer ces scripts que sur un exe de Kompagnon (fichier de confiance).
