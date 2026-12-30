"""Contrôle du paquet Windows sans exécuter son contenu. Python 3.11+."""
import argparse
import hashlib
import json
import os
from pathlib import Path
import struct
import tempfile
import tomllib
import xml.etree.ElementTree as ET
import zipfile

ROOT = Path(__file__).resolve().parents[1]


def verifier_activation_windows(contenu):
    """Demande au chargeur Windows de valider la ressource manifeste 1 sans démarrer le programme."""
    import ctypes as ct
    from ctypes.wintypes import DWORD, WORD

    class ActCtx(ct.Structure):
        _fields_ = [
            ("size", DWORD), ("flags", DWORD), ("source", ct.c_wchar_p),
            ("arch", WORD), ("lang", WORD), ("directory", ct.c_wchar_p),
            ("resource", ct.c_void_p), ("application", ct.c_wchar_p), ("module", ct.c_void_p),
        ]

    kernel = ct.WinDLL("kernel32", use_last_error=True)
    kernel.CreateActCtxW.argtypes = [ct.POINTER(ActCtx)]
    kernel.CreateActCtxW.restype = ct.c_void_p
    kernel.ReleaseActCtx.argtypes = [ct.c_void_p]
    kernel.ReleaseActCtx.restype = None
    with tempfile.TemporaryDirectory() as dossier:
        fichier = Path(dossier).resolve() / "Kompagnon.exe"
        fichier.write_bytes(contenu)
        contexte = ActCtx()
        contexte.size = ct.sizeof(contexte)
        contexte.flags = 8  # ACTCTX_FLAG_RESOURCE_NAME_VALID
        contexte.source = str(fichier)
        contexte.resource = 1
        handle = kernel.CreateActCtxW(ct.byref(contexte))
        if handle == ct.c_void_p(-1).value:
            raise ct.WinError(ct.get_last_error())
        kernel.ReleaseActCtx(handle)
    print("Manifeste du ZIP accepté par Windows sans lancement")


def verifier(condition, message):
    if not condition:
        raise ValueError(message)


def verifier_exe(b):
    def u32(i):
        return struct.unpack_from("<I", b, i)[0]

    def u16(i):
        return struct.unpack_from("<H", b, i)[0]

    pe = u32(60)
    entete = pe + 24
    verifier(b[:2] == b"MZ" and b[pe:pe+4] == b"PE\0\0", "Exécutable Windows invalide")
    verifier(u16(pe+4) == 0x8664 and u16(entete) == 0x20b, "Version Windows x64 attendue")
    verifier(u16(entete+68) == 2, "Le programme ouvre une console")
    sections = entete + u16(pe+20)

    def position(adresse):
        for k in range(u16(pe+6)):
            i = sections + k*40
            decalage = adresse - u32(i+12)
            if 0 <= decalage < u32(i+16):
                return u32(i+20) + decalage
        raise ValueError("Adresse de ressource invalide")

    base = position(u32(entete+128))

    def ressources(i, chemin):
        verifier(len(chemin) <= 2, "Arborescence des ressources incorrecte")
        for j in range(u16(i+12) + u16(i+14)):
            entree = i + 16 + j*8
            ident, valeur = u32(entree), u32(entree+4)
            if not chemin and ident != 24:
                continue
            p = base + (valeur & 0x7fffffff)
            if valeur & 0x80000000:
                yield from ressources(p, chemin + [ident])
            else:
                depart = position(u32(p))
                yield chemin + [ident], b[depart:depart + u32(p+4)]

    manifestes = list(ressources(base, []))
    verifier(len(manifestes) == 1 and manifestes[0][0][:2] == [24, 1], "Manifeste absent ou en double")
    xml = ET.fromstring(manifestes[0][1].rstrip(b"\0"))
    droits = xml.findall(".//{*}requestedExecutionLevel")
    verifier(len(droits) == 1 and droits[0].get("level") == "asInvoker" and
             droits[0].get("uiAccess") == "false", "Droits Windows inattendus")
    verifier(xml.findtext(".//{*}longPathAware") == "true", "Chemins longs non activés")
    verifier(any(x.get("name") == "Microsoft.Windows.Common-Controls" and x.get("version") == "6.0.0.0"
                 for x in xml.findall(".//{*}assemblyIdentity")), "Common Controls absent")


def verifier_zip(z, apercu=False):
    projet = ROOT / "src-tauri"
    version = tomllib.loads((projet/"Cargo.toml").read_text("utf-8"))["package"]["version"]
    conf = json.loads((projet/"tauri.conf.json").read_text("utf-8"))
    verifier(conf["version"] == version and conf["identifier"] == "fr.organiseurdofus.app",
             "Version ou identifiant inattendu")
    journal = (ROOT / "notes" / f"RELEASE-{version}.md").read_text("utf-8").strip()
    verifier(journal and version in journal, "Note française manquante")
    nom = "Kompagnon-" + version
    verifier(apercu or z.name == nom+"-Windows.zip", "Nom non reconnu par la mise à jour")
    empreinte, fichier = Path(str(z)+".sha256").read_text("utf-8").strip().split(maxsplit=1)
    verifier(fichier == z.name and hashlib.sha256(z.read_bytes()).hexdigest() == empreinte,
             "Empreinte ou nom de fichier incorrect")
    with zipfile.ZipFile(z) as archive:
        verifier(archive.testzip() is None, "Archive endommagée")
        fichiers = [i.filename for i in archive.infolist() if not i.is_dir()]
        prefixe = (z.stem if apercu else nom) + "/"
        attendus = {"Kompagnon.exe", "WebView2Loader.dll", "A LIRE.txt", "icon-512.png", "logo.svg"}
        verifier(sorted(fichiers) == sorted(prefixe+f for f in attendus), "Contenu du ZIP inattendu")
        verifier(archive.read(prefixe+"WebView2Loader.dll").startswith(b"MZ"), "Chargeur WebView absent")
        lire = archive.read(prefixe+"A LIRE.txt").decode("utf-8-sig").replace("\r\n", "\n")
        verifier(journal in lire, "Note de version différente du fichier A LIRE")
        contenu = archive.read(prefixe+"Kompagnon.exe")
        verifier_exe(contenu)
        if os.name == "nt":
            verifier_activation_windows(contenu)
    print(f"{z.name} vérifié • SHA-256, structure, version, note, mode graphique et manifeste unique")


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("archive", type=Path)
    parser.add_argument("--apercu", action="store_true")
    args = parser.parse_args()
    verifier_zip(args.archive, args.apercu)
