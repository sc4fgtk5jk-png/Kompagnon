"""Build the public portable copy from the verified legacy updater payload."""
import hashlib
from pathlib import Path
import sys
import zipfile

src = Path(sys.argv[1])
dest = src.with_name("Tizecaille.zip")
with zipfile.ZipFile(src) as old, zipfile.ZipFile(dest, "w", zipfile.ZIP_DEFLATED) as new:
    for entry in old.infolist():
        if entry.is_dir():
            continue
        name = Path(entry.filename).name
        new.writestr("Tizécaille.exe" if name == "Kompagnon.exe" else name, old.read(entry))
with zipfile.ZipFile(dest) as new:
    if new.testzip() or sorted(new.namelist()) != sorted(["Tizécaille.exe", "WebView2Loader.dll", "A LIRE.txt", "icon-512.png", "logo.svg"]):
        raise ValueError("Invalid portable ZIP")
dest.with_suffix(".zip.sha256").write_text(hashlib.sha256(dest.read_bytes()).hexdigest()+"  "+dest.name+"\n", encoding="ascii")
