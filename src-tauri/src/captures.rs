//! Captures rangées par perso : une touche de Kompagnon copie l'écran de la fenêtre Dofus au
//! premier plan (comme la touche Impr. écran de Windows, rien n'est demandé au jeu) et range
//! l'image dans « Images\Kompagnon\<perso>\AAAA-MM-JJ HHhMM-SS.png ».

use crate::config;
use crate::fenetres;
use crate::position::{imp, Image};
use flate2::write::ZlibEncoder;
use flate2::Compression;
use serde::Serialize;
use std::io::Write;
use std::path::PathBuf;
use tauri::{AppHandle, Emitter, Manager};

#[derive(Serialize, Clone)]
pub struct Capture {
    pub chemin: String,
    pub perso: String,
}

/// Image BGRA → PNG (RVB 8 bits, compressé).
pub fn en_png(img: &Image) -> Vec<u8> {
    fn bloc(out: &mut Vec<u8>, genre: &[u8; 4], donnees: &[u8]) {
        out.extend_from_slice(&(donnees.len() as u32).to_be_bytes());
        let mut crc = crc32fast::Hasher::new();
        crc.update(genre);
        crc.update(donnees);
        out.extend_from_slice(genre);
        out.extend_from_slice(donnees);
        out.extend_from_slice(&crc.finalize().to_be_bytes());
    }
    let (l, h) = (img.l as usize, img.h as usize);
    let mut brut = Vec::with_capacity(h * (1 + l * 3));
    for y in 0..h {
        brut.push(0); // pas de filtre
        for x in 0..l {
            let i = (y * l + x) * 4;
            brut.extend_from_slice(&[img.bgra[i + 2], img.bgra[i + 1], img.bgra[i]]);
        }
    }
    let mut z = ZlibEncoder::new(Vec::new(), Compression::fast());
    let _ = z.write_all(&brut);
    let compresse = z.finish().unwrap_or_default();
    let mut out = vec![0x89, b'P', b'N', b'G', 0x0D, 0x0A, 0x1A, 0x0A];
    let mut ihdr = Vec::with_capacity(13);
    ihdr.extend_from_slice(&img.l.to_be_bytes());
    ihdr.extend_from_slice(&img.h.to_be_bytes());
    ihdr.extend_from_slice(&[8, 2, 0, 0, 0]);
    bloc(&mut out, b"IHDR", &ihdr);
    bloc(&mut out, b"IDAT", &compresse);
    bloc(&mut out, b"IEND", &[]);
    out
}

/// Nom de dossier sûr pour Windows.
pub fn nom_sur(nom: &str) -> String {
    let n: String = nom.chars().map(|c| if c.is_alphanumeric() || c == '-' || c == '_' || c == ' ' { c } else { '_' }).collect();
    let n = n.trim().trim_matches('.').to_string();
    if n.is_empty() { "Sans perso".into() } else { n.chars().take(40).collect() }
}

fn dossier_captures(app: &AppHandle) -> Result<PathBuf, String> {
    let base = app.path().picture_dir().or_else(|_| config::dossier(app)).map_err(|e| e.to_string())?;
    Ok(base.join("Kompagnon"))
}

/// Prend la capture de la fenêtre Dofus au premier plan.
pub fn prendre(app: &AppHandle) -> Result<Capture, String> {
    let h = fenetres::fenetre_devant().ok_or("Aucune fenêtre au premier plan")?;
    let f = fenetres::decrire(h).ok_or("Capture : mets une fenêtre Dofus devant, puis appuie sur la touche")?;
    let perso = fenetres::nom_depuis_titre(&f.titre).unwrap_or_default();
    let (img, _, _) = imp::capturer_zone(f.hwnd, 1.0, 1.0).ok_or("Capture impossible (fenêtre réduite ?)")?;
    let dossier = dossier_captures(app)?.join(nom_sur(&perso));
    std::fs::create_dir_all(&dossier).map_err(|e| format!("{} : {e}", dossier.display()))?;
    let base = chrono::Local::now().format("%Y-%m-%d %Hh%M-%S").to_string();
    let mut chemin = dossier.join(format!("{base}.png"));
    let mut n = 2;
    while chemin.exists() {
        chemin = dossier.join(format!("{base} ({n}).png"));
        n += 1;
    }
    std::fs::write(&chemin, en_png(&img)).map_err(|e| format!("{} : {e}", chemin.display()))?;
    bip();
    let c = Capture { chemin: chemin.to_string_lossy().into_owned(), perso };
    config::journal(&format!("Capture : {}", c.chemin));
    let _ = app.emit("capture-faite", c.clone());
    Ok(c)
}

#[cfg(windows)]
fn bip() {
    unsafe {
        windows_sys::Win32::UI::WindowsAndMessaging::MessageBeep(windows_sys::Win32::UI::WindowsAndMessaging::MB_OK);
    }
}
#[cfg(not(windows))]
fn bip() {}

#[tauri::command]
pub fn ouvrir_captures(app: AppHandle) -> Result<(), String> {
    let d = dossier_captures(&app)?;
    let _ = std::fs::create_dir_all(&d);
    fenetres::ouvrir(&d.to_string_lossy()).map_err(|e| format!("Impossible d'ouvrir le dossier : {e}"))
}

#[tauri::command]
pub fn prendre_capture(app: AppHandle) -> Result<Capture, String> {
    prendre(&app)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn png_valide() {
        let img = Image { l: 2, h: 1, bgra: vec![0, 0, 255, 255, 255, 0, 0, 255] };
        let png = en_png(&img);
        assert_eq!(&png[..8], &[0x89, b'P', b'N', b'G', 0x0D, 0x0A, 0x1A, 0x0A]);
        assert_eq!(&png[12..16], b"IHDR");
        assert_eq!(&png[16..20], &2u32.to_be_bytes());
        // Données décompressées : filtre 0 puis RVB (rouge, bleu).
        let debut = png.windows(4).position(|w| w == b"IDAT").unwrap();
        let taille = u32::from_be_bytes(png[debut - 4..debut].try_into().unwrap()) as usize;
        let mut d = flate2::read::ZlibDecoder::new(&png[debut + 4..debut + 4 + taille]);
        let mut brut = Vec::new();
        std::io::Read::read_to_end(&mut d, &mut brut).unwrap();
        assert_eq!(brut, vec![0, 255, 0, 0, 0, 0, 255]);
        assert!(png.ends_with(&[0xAE, 0x42, 0x60, 0x82]), "bloc IEND avec son CRC");
    }

    #[test]
    fn noms_de_dossier() {
        assert_eq!(nom_sur("Kéké-Cra"), "Kéké-Cra");
        assert_eq!(nom_sur("a/b:c"), "a_b_c");
        assert_eq!(nom_sur(""), "Sans perso");
        assert_eq!(nom_sur(".."), "__");
    }
}
