#!/usr/bin/env python3
"""Extrait les assets frontend embarqués (brotli) d'un exe Tauri 2 Windows.

Méthode : on cherche les chaînes de clés ("/index.html", ...) dans le PE,
on calcule leur VA, puis on cherche les pointeurs vers ces VA. Dans la phf_map
générée par tauri-codegen, chaque entrée est (&str clé, &[u8] valeur) :
[ptr clé][len clé][ptr valeur][len valeur] (ordre éventuellement permuté).
"""
import sys, struct, os, re
import pefile, brotli

exe = sys.argv[1]
out = sys.argv[2]
os.makedirs(out, exist_ok=True)
data = open(exe, 'rb').read()
pe = pefile.PE(exe, fast_load=True)
base = pe.OPTIONAL_HEADER.ImageBase

def off_to_va(off):
    for s in pe.sections:
        if s.PointerToRawData <= off < s.PointerToRawData + s.SizeOfRawData:
            return base + s.VirtualAddress + (off - s.PointerToRawData)
    return None

def va_to_off(va):
    rva = va - base
    for s in pe.sections:
        if s.VirtualAddress <= rva < s.VirtualAddress + max(s.Misc_VirtualSize, s.SizeOfRawData):
            return s.PointerToRawData + (rva - s.VirtualAddress)
    return None

# Trouver toutes les clés candidates : chaînes "/xxx.ext"
cands = set()
for m in re.finditer(rb'/[A-Za-z0-9_\-./]+\.(html|js|css|json|png|svg|ico|txt)', data):
    cands.add(m.group(0))

found = {}
for key in sorted(cands):
    # chaque occurrence possible (la clé peut être collée à d'autres chaînes)
    start = 0
    while True:
        i = data.find(key, start)
        if i < 0:
            break
        start = i + 1
        va = off_to_va(i)
        if va is None:
            continue
        ptr = struct.pack('<Q', va)
        j = 0
        while True:
            j = data.find(ptr, j)
            if j < 0:
                break
            # pattern [ptr][len]
            klen = struct.unpack_from('<Q', data, j + 8)[0]
            if klen == len(key):
                # valeur : soit juste après, soit juste avant
                for vo in (j + 16, j - 16):
                    vptr, vlen = struct.unpack_from('<QQ', data, vo)
                    voff = va_to_off(vptr)
                    if voff is None or not (0 < vlen < 5_000_000):
                        continue
                    blob = data[voff:voff + vlen]
                    try:
                        dec = brotli.decompress(blob)
                    except Exception:
                        continue
                    found[key.decode()] = dec
                    break
            j += 1

for k, v in sorted(found.items()):
    p = os.path.join(out, k.lstrip('/'))
    os.makedirs(os.path.dirname(p), exist_ok=True)
    open(p, 'wb').write(v)
    print(f"{k}: {len(v)} octets")
print(f"{len(found)} assets extraits")
