#!/usr/bin/env python3
"""Extrait les fichiers JSON embarqués (include_str!) dans l'exe."""
import sys, json, os

exe, out = sys.argv[1], sys.argv[2]
os.makedirs(out, exist_ok=True)
data = open(exe, 'rb').read()
cibles = {
    'dofus_connus.json': b'{\n  "_source": "Liste des Dofus',
    'positions_connues.json': b'{\n  "_source": "Positions v',
}
for nom, debut in cibles.items():
    i = data.find(debut)
    if i < 0:
        # essai avec CRLF
        i = data.find(debut.replace(b'\n', b'\r\n'))
    if i < 0:
        print(nom, 'introuvable'); continue
    # trouver la fin : décodage JSON brut sur le texte UTF-8
    morceau = data[i:i + 2_000_000]
    # couper au premier octet nul
    z = morceau.find(b'\x00')
    texte = morceau[:z if z > 0 else len(morceau)].decode('utf-8', errors='replace')
    dec = json.JSONDecoder()
    try:
        obj, fin = dec.raw_decode(texte)
    except json.JSONDecodeError as e:
        print(nom, 'JSON invalide :', e)
        open(os.path.join(out, nom + '.brut'), 'w').write(texte[:200000])
        continue
    brut = texte[:fin]
    open(os.path.join(out, nom), 'w', encoding='utf-8').write(brut + '\n')
    print(nom, len(brut), 'caractères, clés :', list(obj.keys())[:8])
