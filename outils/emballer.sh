#!/usr/bin/env bash
# Emballe Kompagnon pour Windows : Kompagnon-<version>/ (exe, WebView2Loader.dll, A LIRE,
# script de déblocage, logo) dans un zip, plus son empreinte SHA-256.
# Usage : outils/emballer.sh [dossier de sortie]   (par défaut : ./sortie)
# À lancer après : cargo build --release --target x86_64-pc-windows-gnu --features tauri/custom-protocol
set -euo pipefail
racine="$(cd "$(dirname "$0")/.." && pwd)"
sortie="${1:-$racine/sortie}"
mkdir -p "$sortie"
sortie="$(cd "$sortie" && pwd)"
version="$(grep -m1 '^version' "$racine/src-tauri/Cargo.toml" | cut -d'"' -f2)"
build="$racine/src-tauri/target/x86_64-pc-windows-gnu/release"
nom="Kompagnon-$version"
tmp="$(mktemp -d)"
mkdir -p "$tmp/$nom" "$sortie"
cp "$build/organiseur-dofus.exe" "$tmp/$nom/Kompagnon.exe"
cp "$build/WebView2Loader.dll" "$tmp/$nom/"
cp "$racine/livraison/Kompagnon/"* "$tmp/$nom/"
rm -f "$sortie/$nom-Windows.zip"
(cd "$tmp" && zip -qr "$sortie/$nom-Windows.zip" "$nom")
(cd "$sortie" && sha256sum "$nom-Windows.zip" > "$nom-Windows.zip.sha256")
rm -rf "$tmp"
echo "$sortie/$nom-Windows.zip"
cat "$sortie/$nom-Windows.zip.sha256"
