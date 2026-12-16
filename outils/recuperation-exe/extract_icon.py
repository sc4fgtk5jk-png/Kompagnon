#!/usr/bin/env python3
"""Reconstitue le fichier .ico (groupe d'icônes) depuis les ressources d'un exe Windows."""
import sys, struct
import pefile

exe, sortie = sys.argv[1], sys.argv[2]
pe = pefile.PE(exe)
icones = {}
groupes = []
for typ in pe.DIRECTORY_ENTRY_RESOURCE.entries:
    if typ.id == pefile.RESOURCE_TYPE['RT_ICON']:
        for e in typ.directory.entries:
            d = e.directory.entries[0].data.struct
            icones[e.id] = pe.get_data(d.OffsetToData, d.Size)
    elif typ.id == pefile.RESOURCE_TYPE['RT_GROUP_ICON']:
        for e in typ.directory.entries:
            d = e.directory.entries[0].data.struct
            groupes.append(pe.get_data(d.OffsetToData, d.Size))
if not groupes:
    sys.exit("aucun groupe d'icônes")
g = groupes[0]
_, _, n = struct.unpack_from('<HHH', g, 0)
entrees, donnees = [], []
for i in range(n):
    w, h, c, r, planes, bits, taille, ident = struct.unpack_from('<BBBBHHIH', g, 6 + i * 14)
    entrees.append((w, h, c, r, planes, bits, icones[ident]))
off = 6 + 16 * n
tete = struct.pack('<HHH', 0, 1, n)
corps = b''
for w, h, c, r, planes, bits, data in entrees:
    tete += struct.pack('<BBBBHHII', w, h, c, r, planes, bits, len(data), off + len(corps))
    corps += data
open(sortie, 'wb').write(tete + corps)
print(n, 'icônes :', [(e[0] or 256, e[1] or 256) for e in entrees])
