//! Position du joueur, sans rien lire du jeu.
//!
//! Dofus affiche en permanence, en haut à gauche de sa fenêtre, le nom de la zone et les
//! coordonnées de la carte (« -2,-1 »). Kompagnon regarde ce coin de l'ÉCRAN, comme une
//! capture d'écran, et le fait lire par le moteur de reconnaissance de texte intégré à
//! Windows (Windows.Media.Ocr, le même que l'outil Capture d'écran). Trois sources, la plus
//! récente gagne :
//!
//! 1. l'écran (toutes les 0,7 s, seulement quand une fenêtre Dofus est au premier plan) ;
//! 2. le presse-papier : des coordonnées copiées ailleurs que dans Kompagnon (« [4,-18] »,
//!    « /travel 4,-18 »…) ;
//! 3. la saisie à la main (bouton 📍 de la carte).
//!
//! Rien n'est lu dans la mémoire ni sur le réseau du jeu, et rien ne lui est envoyé :
//! on ne fait que copier des pixels déjà affichés à l'écran.

use crate::{config, fenetres};
use serde::Serialize;
use std::collections::HashMap;
use std::sync::Mutex;
use std::time::{Duration, SystemTime, UNIX_EPOCH};
use tauri::{AppHandle, Emitter, Manager, State};

/// Intervalle entre deux lectures de l'écran.
const PAS_MS: u64 = 700;
/// Les coordonnées de Dofus restent dans ces bornes (monde des Douze, îles, Incarnam…).
const BORNE: i64 = 150;

#[derive(Serialize, Clone, Debug, PartialEq)]
pub struct Position {
    pub x: i64,
    pub y: i64,
    /// « ecran », « presse-papier » ou « manuel ».
    pub source: String,
    /// Perso de la fenêtre lue ("" si inconnu).
    pub perso: String,
    /// Secondes depuis 1970.
    pub date: u64,
}

#[derive(Default)]
pub struct EtatPosition {
    pub derniere: Mutex<Option<Position>>,
    pub par_perso: Mutex<HashMap<String, Position>>,
    /// Ce que la dernière lecture de l'écran a donné (pour le diagnostic).
    pub dernier_texte: Mutex<String>,
}

fn maintenant() -> u64 {
    SystemTime::now().duration_since(UNIX_EPOCH).map(|d| d.as_secs()).unwrap_or(0)
}

// ---------- Lecture du texte (testable partout) ----------

/// Remet d'aplomb ce que la reconnaissance de texte confond souvent.
fn normaliser(texte: &str) -> String {
    texte
        .chars()
        .map(|c| match c {
            '−' | '–' | '—' | '‐' | '‑' | '_' | '~' => '-',
            ';' | '.' | '·' | '‚' | '،' => ',',
            _ => c,
        })
        .collect()
}

/// Un entier signé de 1 à 3 chiffres au début de `s` (espaces permis après le signe).
fn entier_signe(s: &[char]) -> Option<(i64, usize)> {
    let mut i = 0;
    let mut negatif = false;
    if i < s.len() && s[i] == '-' {
        negatif = true;
        i += 1;
        while i < s.len() && s[i] == ' ' {
            i += 1;
        }
    }
    let debut = i;
    while i < s.len() && s[i].is_ascii_digit() {
        i += 1;
    }
    let n = i - debut;
    if n == 0 || n > 3 {
        return None;
    }
    let v: i64 = s[debut..i].iter().collect::<String>().parse().ok()?;
    Some((if negatif { -v } else { v }, i))
}

/// Toutes les paires « x,y » d'une ligne (le séparateur peut être entouré d'espaces).
fn paires(ligne: &str) -> Vec<(i64, i64)> {
    let s: Vec<char> = normaliser(ligne).chars().collect();
    let mut r = Vec::new();
    let mut i = 0;
    while i < s.len() {
        let colle_a_un_chiffre = i > 0 && s[i - 1].is_ascii_digit();
        if !colle_a_un_chiffre && (s[i] == '-' || s[i].is_ascii_digit()) {
            if let Some((x, mut j)) = entier_signe(&s[i..]) {
                j += i;
                while j < s.len() && s[j] == ' ' {
                    j += 1;
                }
                if j < s.len() && s[j] == ',' {
                    j += 1;
                    while j < s.len() && s[j] == ' ' {
                        j += 1;
                    }
                    if let Some((y, k)) = entier_signe(&s[j..]) {
                        let fin = j + k;
                        let suivi_d_un_chiffre = fin < s.len() && s[fin].is_ascii_digit();
                        if !suivi_d_un_chiffre && x.abs() <= BORNE && y.abs() <= BORNE {
                            r.push((x, y));
                            i = fin;
                            continue;
                        }
                    }
                }
            }
        }
        i += 1;
    }
    r
}

/// Coordonnées lues dans le coin de l'écran de Dofus. On préfère une ligne qui ne contient
/// que la paire (« -2,-1 ») à une paire perdue au milieu d'un texte.
pub fn lire_coordonnees(texte: &str) -> Option<(i64, i64)> {
    let mut seule: Option<(i64, i64)> = None;
    let mut autre: Option<(i64, i64)> = None;
    for ligne in texte.lines() {
        let p = paires(ligne);
        if p.is_empty() {
            continue;
        }
        let reste: String = normaliser(ligne).chars().filter(|c| c.is_alphabetic()).collect();
        if reste.len() <= 2 && seule.is_none() {
            seule = Some(p[0]);
        } else if autre.is_none() {
            autre = Some(p[0]);
        }
    }
    seule.or(autre)
}

/// Coordonnées copiées dans le presse-papier : « /travel 4,-18 », « [4,-18] », « 4,-18 »,
/// ou un lien de position collé depuis le chat. Un long texte qui contient une paire
/// par hasard (un prix « 1,5 »…) ne compte pas.
pub fn coordonnees_presse_papier(texte: &str) -> Option<(i64, i64)> {
    let t = texte.trim();
    if t.is_empty() || t.chars().count() > 40 || t.contains('\n') {
        return None;
    }
    let bas = t.to_lowercase();
    let net = bas.trim_start_matches("/travel").trim_start_matches("/tp").trim();
    let net = net.trim_start_matches('[').trim_end_matches(']').trim();
    let p = paires(net);
    if p.len() != 1 {
        return None;
    }
    // Pas d'autres chiffres autour (« 1,2,3 », une date…).
    let chiffres = |t: &str| t.chars().filter(|c| c.is_ascii_digit()).count();
    if chiffres(net) != chiffres(&format!("{}{}", p[0].0.abs(), p[0].1.abs())) {
        return None;
    }
    // Ce qui reste autour de la paire doit être court (nom de carte éventuel exclu).
    let chiffres_et_signes = net.chars().filter(|c| c.is_ascii_digit() || *c == '-' || *c == ',' || *c == ' ').count();
    if chiffres_et_signes * 2 < net.chars().count() && !bas.starts_with("/travel") && !t.starts_with('[') {
        return None;
    }
    Some(p[0])
}

/// N'accepte une lecture de l'écran qu'après l'avoir vue deux fois de suite (une lecture
/// ratée pendant un chargement de carte ne fait pas sauter le point).
#[derive(Default)]
pub struct Stabilisateur {
    candidat: Option<(i64, i64)>,
    vu: u32,
}

impl Stabilisateur {
    pub fn voir(&mut self, lu: Option<(i64, i64)>) -> Option<(i64, i64)> {
        let Some(c) = lu else {
            self.vu = 0;
            self.candidat = None;
            return None;
        };
        if self.candidat == Some(c) {
            self.vu += 1;
        } else {
            self.candidat = Some(c);
            self.vu = 1;
        }
        if self.vu >= 2 {
            Some(c)
        } else {
            None
        }
    }
}

// ---------- Préparation de l'image (testable partout) ----------

/// Image BGRA, lignes de haut en bas.
#[derive(Clone)]
pub struct Image {
    pub l: u32,
    pub h: u32,
    pub bgra: Vec<u8>,
}

/// Agrandit (×2) et passe en noir sur blanc : le texte clair de Dofus (blanc, beige) devient
/// noir, tout le reste blanc. La reconnaissance de texte lit bien mieux ainsi.
pub fn texte_clair_en_noir(img: &Image, seuil: u8) -> Image {
    let (l, h) = (img.l as usize, img.h as usize);
    let (l2, h2) = (l * 2, h * 2);
    let mut sortie = vec![255u8; l2 * h2 * 4];
    for y in 0..h {
        for x in 0..l {
            let i = (y * l + x) * 4;
            let (b, g, r) = (img.bgra[i] as u32, img.bgra[i + 1] as u32, img.bgra[i + 2] as u32);
            let lum = (r * 299 + g * 587 + b * 114) / 1000;
            let max = r.max(g).max(b);
            let min = r.min(g).min(b);
            // Clair et peu coloré = texte de l'interface.
            let texte = lum >= seuil as u32 && max - min < 90;
            let v = if texte { 0 } else { 255 };
            for dy in 0..2 {
                for dx in 0..2 {
                    let j = ((y * 2 + dy) * l2 + x * 2 + dx) * 4;
                    sortie[j] = v;
                    sortie[j + 1] = v;
                    sortie[j + 2] = v;
                    sortie[j + 3] = 255;
                }
            }
        }
    }
    Image { l: l2 as u32, h: h2 as u32, bgra: sortie }
}

/// Agrandit (×2) sans rien changer d'autre.
pub fn agrandir(img: &Image) -> Image {
    let (l, h) = (img.l as usize, img.h as usize);
    let l2 = l * 2;
    let mut sortie = vec![0u8; l2 * h * 2 * 4];
    for y in 0..h * 2 {
        for x in 0..l2 {
            let i = ((y / 2) * l + x / 2) * 4;
            let j = (y * l2 + x) * 4;
            sortie[j..j + 4].copy_from_slice(&img.bgra[i..i + 4]);
            sortie[j + 3] = 255;
        }
    }
    Image { l: l2 as u32, h: (h * 2) as u32, bgra: sortie }
}

/// Peint en blanc un rectangle de l'image (coordonnées de l'image, bornées).
pub fn blanchir(img: &mut Image, x0: i32, y0: i32, x1: i32, y1: i32) {
    let (l, h) = (img.l as i32, img.h as i32);
    let (x0, y0, x1, y1) = (x0.clamp(0, l), y0.clamp(0, h), x1.clamp(0, l), y1.clamp(0, h));
    for y in y0..y1 {
        for x in x0..x1 {
            let i = ((y * l + x) * 4) as usize;
            img.bgra[i..i + 4].copy_from_slice(&[255, 255, 255, 255]);
        }
    }
}

/// Empreinte grossière d'une image : si elle n'a pas changé, inutile de relire.
pub fn empreinte(img: &Image) -> u64 {
    let mut h: u64 = 1469598103934665603;
    for (n, octet) in img.bgra.iter().enumerate() {
        if n % 4 == 3 || n % 28 >= 4 {
            continue;
        }
        h ^= (*octet as u64) >> 3;
        h = h.wrapping_mul(1099511628211);
    }
    h
}

/// Fichier BMP (pour « Voir ce que Kompagnon lit »).
pub fn en_bmp(img: &Image) -> Vec<u8> {
    let taille_pixels = (img.l * img.h * 4) as usize;
    let mut v = Vec::with_capacity(54 + taille_pixels);
    v.extend_from_slice(b"BM");
    v.extend_from_slice(&((54 + taille_pixels) as u32).to_le_bytes());
    v.extend_from_slice(&[0, 0, 0, 0]);
    v.extend_from_slice(&54u32.to_le_bytes());
    v.extend_from_slice(&40u32.to_le_bytes());
    v.extend_from_slice(&(img.l as i32).to_le_bytes());
    v.extend_from_slice(&(-(img.h as i32)).to_le_bytes());
    v.extend_from_slice(&1u16.to_le_bytes());
    v.extend_from_slice(&32u16.to_le_bytes());
    v.extend_from_slice(&[0u8; 24]);
    v.extend_from_slice(&img.bgra);
    v
}

// ---------- Publication ----------

fn publier(app: &AppHandle, x: i64, y: i64, source: &str, perso: &str) {
    let etat = app.state::<EtatPosition>();
    let p = Position { x, y, source: source.into(), perso: perso.into(), date: maintenant() };
    {
        let mut d = etat.derniere.lock().unwrap();
        if let Some(a) = d.as_ref() {
            if a.x == x && a.y == y && a.perso == perso && a.source == source {
                return;
            }
        }
        *d = Some(p.clone());
    }
    if !perso.is_empty() {
        etat.par_perso.lock().unwrap().insert(perso.to_string(), p.clone());
    }
    let _ = app.emit("position-joueur", p);
}

fn perso_devant() -> (Option<fenetres::FenetreDofus>, String) {
    let Some(h) = fenetres::fenetre_devant() else { return (None, String::new()) };
    let Some(f) = fenetres::decrire(h) else { return (None, String::new()) };
    let perso = fenetres::nom_depuis_titre(&f.titre).unwrap_or_default();
    (Some(f), perso)
}

/// Lit le coin de la fenêtre au premier plan. Renvoie le texte lu et l'image capturée.
fn lire_fenetre(f: &fenetres::FenetreDofus, moteur: &mut Option<imp::Moteur>) -> Result<(String, Image), String> {
    let img = imp::capturer_coin(f.hwnd).ok_or("Capture du coin de la fenêtre impossible (fenêtre réduite ?)")?;
    if moteur.is_none() {
        *moteur = Some(imp::Moteur::nouveau()?);
    }
    let m = moteur.as_ref().unwrap();
    // 1er essai : texte clair isolé ; 2e : image brute agrandie.
    let t1 = m.lire(&texte_clair_en_noir(&img, 170)).unwrap_or_default();
    if lire_coordonnees(&t1).is_some() {
        return Ok((t1, img));
    }
    let t2 = m.lire(&agrandir(&img)).unwrap_or_default();
    Ok((if t2.trim().is_empty() { t1 } else { t2 }, img))
}

pub fn demarrer(app: AppHandle) {
    std::thread::spawn(move || {
        imp::preparer_fil();
        let mut moteur: Option<imp::Moteur> = None;
        let mut moteur_en_panne = false;
        let mut stab = Stabilisateur::default();
        let mut derniere_empreinte = 0u64;
        let mut derniere_lecture: Option<(i64, i64)> = None;
        let mut seq_presse_papier = imp::sequence_presse_papier();
        loop {
            std::thread::sleep(Duration::from_millis(PAS_MS));
            let auto = app.state::<crate::Etat>().config.lock().unwrap().position_auto;

            // Presse-papier : des coordonnées copiées ailleurs que dans Kompagnon.
            let seq = imp::sequence_presse_papier();
            if seq != seq_presse_papier {
                seq_presse_papier = seq;
                if let Some(t) = imp::lire_presse_papier() {
                    if !fenetres::copie_par_kompagnon(&t) {
                        if let Some((x, y)) = coordonnees_presse_papier(&t) {
                            let (_, perso) = perso_devant();
                            publier(&app, x, y, "presse-papier", &perso);
                        }
                    }
                }
            }

            if !auto || moteur_en_panne {
                continue;
            }
            let (Some(f), perso) = perso_devant() else { continue };
            if f.jeu != "Dofus" {
                continue;
            }
            let Some(img) = imp::capturer_coin(f.hwnd) else { continue };
            let e = empreinte(&img);
            if e == derniere_empreinte {
                // Rien n'a bougé dans le coin : la dernière lecture tient toujours.
                if let Some((x, y)) = stab.voir(derniere_lecture) {
                    publier(&app, x, y, "ecran", &perso);
                }
                continue;
            }
            derniere_empreinte = e;
            match lire_fenetre(&f, &mut moteur) {
                Ok((texte, _)) => {
                    derniere_lecture = lire_coordonnees(&texte);
                    *app.state::<EtatPosition>().dernier_texte.lock().unwrap() = texte;
                    if let Some((x, y)) = stab.voir(derniere_lecture) {
                        publier(&app, x, y, "ecran", &perso);
                    }
                }
                Err(e) => {
                    config::journal(&format!("Position auto coupée : {e}"));
                    moteur_en_panne = true;
                }
            }
        }
    });
}

// ---------- Commandes ----------

#[tauri::command]
pub fn position_actuelle(etat: State<'_, EtatPosition>, perso: Option<String>) -> Option<Position> {
    if let Some(p) = perso.filter(|p| !p.is_empty()) {
        if let Some(pos) = etat.par_perso.lock().unwrap().get(&p) {
            return Some(pos.clone());
        }
    }
    etat.derniere.lock().unwrap().clone()
}

/// « Je suis ici » : position donnée à la main sur la carte.
#[tauri::command]
pub fn position_definir(app: AppHandle, x: i64, y: i64) -> Result<(), String> {
    if x.abs() > BORNE || y.abs() > BORNE {
        return Err("Coordonnées hors de la carte.".into());
    }
    let (_, perso) = perso_devant();
    let perso = if perso.is_empty() {
        app.state::<EtatPosition>().derniere.lock().unwrap().as_ref().map(|p| p.perso.clone()).unwrap_or_default()
    } else {
        perso
    };
    publier(&app, x, y, "manuel", &perso);
    Ok(())
}

#[derive(Serialize)]
pub struct Diagnostic {
    pub fenetre: String,
    pub texte: String,
    pub coordonnees: Option<(i64, i64)>,
    pub image: String,
}

/// Lit tout de suite le coin de la fenêtre au premier plan et garde la capture à côté des
/// réglages (position-capture.bmp), pour vérifier ce que Kompagnon voit.
#[tauri::command]
pub async fn position_diagnostic(app: AppHandle) -> Result<Diagnostic, String> {
    tauri::async_runtime::spawn_blocking(move || {
        imp::preparer_fil();
        let (f, _) = perso_devant();
        let f = f.ok_or("Aucune fenêtre Dofus au premier plan : clique sur ta fenêtre de jeu pendant le compte à rebours.")?;
        let mut moteur = None;
        let (texte, img) = lire_fenetre(&f, &mut moteur)?;
        let chemin = config::dossier(&app)?.join("position-capture.bmp");
        let _ = std::fs::write(&chemin, en_bmp(&img));
        Ok(Diagnostic {
            fenetre: f.titre.clone(),
            coordonnees: lire_coordonnees(&texte),
            texte,
            image: chemin.to_string_lossy().into_owned(),
        })
    })
    .await
    .map_err(|_| "Diagnostic interrompu.".to_string())?
}

// ---------- Windows ----------

#[cfg(windows)]
pub mod imp {
    use super::Image;
    use windows::core::HSTRING;
    use windows::Globalization::Language;
    use windows::Graphics::Imaging::{BitmapAlphaMode, BitmapPixelFormat, SoftwareBitmap};
    use windows::Media::Ocr::OcrEngine;
    use windows::Storage::Streams::DataWriter;
    use windows_sys::Win32::Foundation::{BOOL, HWND, LPARAM, POINT, RECT};
    use windows_sys::Win32::System::Threading::GetCurrentProcessId;
    use windows_sys::Win32::Graphics::Gdi::{
        BitBlt, ClientToScreen, CreateCompatibleBitmap, CreateCompatibleDC, DeleteDC, DeleteObject, GetDC, GetDIBits,
        ReleaseDC, SelectObject, BITMAPINFO, BITMAPINFOHEADER, BI_RGB, DIB_RGB_COLORS, SRCCOPY,
    };
    use windows_sys::Win32::System::DataExchange::{
        CloseClipboard, GetClipboardData, GetClipboardSequenceNumber, IsClipboardFormatAvailable, OpenClipboard,
    };
    use windows_sys::Win32::System::Memory::{GlobalLock, GlobalUnlock};
    use windows_sys::Win32::UI::WindowsAndMessaging::{
        EnumWindows, GetClientRect, GetWindowRect, GetWindowThreadProcessId, IsIconic, IsWindowVisible,
    };

    const CF_UNICODETEXT: u32 = 13;

    pub fn preparer_fil() {
        unsafe {
            let _ = windows::Win32::System::Com::CoInitializeEx(None, windows::Win32::System::Com::COINIT_MULTITHREADED);
        }
    }

    /// Le coin haut-gauche de la zone de jeu (nom de la zone + coordonnées), copié de l'écran.
    pub fn capturer_coin(hwnd: isize) -> Option<Image> {
        let (mut img, ox, oy) = capturer_zone(hwnd, 0.42, 0.26)?;
        // Une fenêtre de Kompagnon posée sur ce coin (guide, barre…) : on la blanchit,
        // pour ne jamais prendre ses propres coordonnées pour celles du jeu.
        for r in nos_fenetres() {
            super::blanchir(&mut img, r.left - ox, r.top - oy, r.right - ox, r.bottom - oy);
        }
        Some(img)
    }

    /// Copie de l'écran d'une part (fl × fh, depuis le coin haut-gauche) de la zone cliente de la
    /// fenêtre : rien n'est demandé au jeu. Renvoie l'image et son origine à l'écran.
    pub fn capturer_zone(hwnd: isize, fl: f32, fh: f32) -> Option<(Image, i32, i32)> {
        let h = hwnd as HWND;
        unsafe {
            if IsIconic(h) != 0 {
                return None;
            }
            let mut r: RECT = std::mem::zeroed();
            if GetClientRect(h, &mut r) == 0 {
                return None;
            }
            let (lc, hc) = (r.right - r.left, r.bottom - r.top);
            if lc < 200 || hc < 150 {
                return None;
            }
            let l = ((lc as f32) * fl) as i32;
            let ha = ((hc as f32) * fh) as i32;
            let mut origine = POINT { x: 0, y: 0 };
            ClientToScreen(h, &mut origine);
            let ecran = GetDC(std::ptr::null_mut());
            if ecran.is_null() {
                return None;
            }
            let memoire = CreateCompatibleDC(ecran);
            let bitmap = CreateCompatibleBitmap(ecran, l, ha);
            let ancien = SelectObject(memoire, bitmap);
            let ok = BitBlt(memoire, 0, 0, l, ha, ecran, origine.x, origine.y, SRCCOPY) != 0;
            let mut info: BITMAPINFO = std::mem::zeroed();
            info.bmiHeader = BITMAPINFOHEADER {
                biSize: std::mem::size_of::<BITMAPINFOHEADER>() as u32,
                biWidth: l,
                biHeight: -ha,
                biPlanes: 1,
                biBitCount: 32,
                biCompression: BI_RGB,
                ..std::mem::zeroed()
            };
            let mut pixels = vec![0u8; (l * ha * 4) as usize];
            let lignes = GetDIBits(memoire, bitmap, 0, ha as u32, pixels.as_mut_ptr() as *mut _, &mut info, DIB_RGB_COLORS);
            SelectObject(memoire, ancien);
            DeleteObject(bitmap);
            DeleteDC(memoire);
            ReleaseDC(std::ptr::null_mut(), ecran);
            if !ok || lignes == 0 {
                return None;
            }
            Some((Image { l: l as u32, h: ha as u32, bgra: pixels }, origine.x, origine.y))
        }
    }

    unsafe extern "system" fn ajouter_si_nous(hwnd: HWND, lparam: LPARAM) -> BOOL {
        let liste = &mut *(lparam as *mut Vec<RECT>);
        let mut pid = 0u32;
        GetWindowThreadProcessId(hwnd, &mut pid);
        if pid == GetCurrentProcessId() && IsWindowVisible(hwnd) != 0 && IsIconic(hwnd) == 0 {
            let mut r: RECT = std::mem::zeroed();
            if GetWindowRect(hwnd, &mut r) != 0 && r.right > r.left && r.bottom > r.top {
                liste.push(r);
            }
        }
        1
    }

    /// Rectangles (à l'écran) des fenêtres visibles de Kompagnon.
    fn nos_fenetres() -> Vec<RECT> {
        let mut liste: Vec<RECT> = Vec::new();
        unsafe {
            EnumWindows(Some(ajouter_si_nous), &mut liste as *mut _ as LPARAM);
        }
        liste
    }

    pub struct Moteur(OcrEngine);

    impl Moteur {
        pub fn nouveau() -> Result<Moteur, String> {
            if let Ok(m) = OcrEngine::TryCreateFromUserProfileLanguages() {
                return Ok(Moteur(m));
            }
            for code in ["fr-FR", "en-US", "fr", "en"] {
                if let Ok(langue) = Language::CreateLanguage(&HSTRING::from(code)) {
                    if let Ok(m) = OcrEngine::TryCreateFromLanguage(&langue) {
                        return Ok(Moteur(m));
                    }
                }
            }
            Err("la reconnaissance de texte de Windows n'est pas installée (Paramètres > Heure et langue > Langue : ajouter le français avec « Reconnaissance optique de caractères »)".into())
        }

        pub fn lire(&self, img: &Image) -> Result<String, String> {
            let e = |e: windows::core::Error| e.message().to_string();
            let ecrivain = DataWriter::new().map_err(e)?;
            ecrivain.WriteBytes(&img.bgra).map_err(e)?;
            let tampon = ecrivain.DetachBuffer().map_err(e)?;
            let bitmap = SoftwareBitmap::CreateCopyWithAlphaFromBuffer(
                &tampon,
                BitmapPixelFormat::Bgra8,
                img.l as i32,
                img.h as i32,
                BitmapAlphaMode::Premultiplied,
            )
            .map_err(e)?;
            let resultat = self.0.RecognizeAsync(&bitmap).map_err(e)?.join().map_err(e)?;
            let mut lignes = Vec::new();
            for ligne in resultat.Lines().map_err(e)? {
                lignes.push(ligne.Text().map_err(e)?.to_string());
            }
            Ok(lignes.join("\n"))
        }
    }

    pub fn sequence_presse_papier() -> u32 {
        unsafe { GetClipboardSequenceNumber() }
    }

    pub fn lire_presse_papier() -> Option<String> {
        unsafe {
            if IsClipboardFormatAvailable(CF_UNICODETEXT) == 0 {
                return None;
            }
            if OpenClipboard(std::ptr::null_mut()) == 0 {
                return None;
            }
            let mut texte = None;
            let donnees = GetClipboardData(CF_UNICODETEXT);
            if !donnees.is_null() {
                let p = GlobalLock(donnees as _) as *const u16;
                if !p.is_null() {
                    let mut n = 0;
                    while n < 256 && *p.add(n) != 0 {
                        n += 1;
                    }
                    texte = Some(String::from_utf16_lossy(std::slice::from_raw_parts(p, n)));
                    GlobalUnlock(donnees as _);
                }
            }
            CloseClipboard();
            texte
        }
    }
}

#[cfg(not(windows))]
pub mod imp {
    use super::Image;
    pub fn preparer_fil() {}
    pub fn capturer_zone(_hwnd: isize, _fl: f32, _fh: f32) -> Option<(Image, i32, i32)> {
        None
    }
    pub fn capturer_coin(_hwnd: isize) -> Option<Image> {
        None
    }
    pub struct Moteur;
    impl Moteur {
        pub fn nouveau() -> Result<Moteur, String> {
            Err("Lecture de l'écran disponible seulement sous Windows".into())
        }
        pub fn lire(&self, _img: &Image) -> Result<String, String> {
            Ok(String::new())
        }
    }
    pub fn sequence_presse_papier() -> u32 {
        0
    }
    pub fn lire_presse_papier() -> Option<String> {
        None
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn lit_les_coordonnees_du_coin() {
        assert_eq!(lire_coordonnees("Amakna (Village d'Amakna)\n-2,-1\nNiveau 20"), Some((-2, -1)));
        assert_eq!(lire_coordonnees("Astrub\n5, -18"), Some((5, -18)));
        assert_eq!(lire_coordonnees("Plaine des Scarafeuilles\n−1 , 24"), Some((-1, 24)));
        assert_eq!(lire_coordonnees("Incarnam\n4;-3"), Some((4, -3)));
        assert_eq!(lire_coordonnees("Bonta 14.-58"), Some((14, -58)));
        assert_eq!(lire_coordonnees("Niveau 200\nKamas 1 250"), None);
        assert_eq!(lire_coordonnees(""), None);
        // Hors de la carte : 1234,5 n'est pas une coordonnée.
        assert_eq!(lire_coordonnees("1234,5"), None);
    }

    #[test]
    fn prefere_la_ligne_qui_ne_contient_que_la_paire() {
        assert_eq!(lire_coordonnees("Quête 1,2 en cours\n7,-30"), Some((7, -30)));
    }

    #[test]
    fn presse_papier() {
        assert_eq!(coordonnees_presse_papier("/travel 4,-18"), Some((4, -18)));
        assert_eq!(coordonnees_presse_papier("/travel -2 , 5"), Some((-2, 5)));
        assert_eq!(coordonnees_presse_papier("[4,-18]"), Some((4, -18)));
        assert_eq!(coordonnees_presse_papier("  -25,12 "), Some((-25, 12)));
        assert_eq!(coordonnees_presse_papier("le bouftou coûte 1,5 kamas ce matin"), None);
        assert_eq!(coordonnees_presse_papier("1,2,3"), None);
        assert_eq!(coordonnees_presse_papier("bonjour"), None);
        assert_eq!(coordonnees_presse_papier("4,-18\n5,6"), None);
    }

    #[test]
    fn stabilisateur_attend_deux_lectures() {
        let mut s = Stabilisateur::default();
        assert_eq!(s.voir(Some((1, 2))), None);
        assert_eq!(s.voir(Some((1, 2))), Some((1, 2)));
        assert_eq!(s.voir(Some((1, 3))), None);
        assert_eq!(s.voir(None), None);
        assert_eq!(s.voir(Some((1, 3))), None);
        assert_eq!(s.voir(Some((1, 3))), Some((1, 3)));
    }

    #[test]
    fn image_noir_sur_blanc() {
        // 2×1 : un pixel blanc (texte), un pixel vert foncé (décor).
        let img = Image { l: 2, h: 1, bgra: vec![250, 250, 250, 255, 20, 120, 30, 255] };
        let n = texte_clair_en_noir(&img, 170);
        assert_eq!((n.l, n.h), (4, 2));
        assert_eq!(n.bgra[0], 0);
        assert_eq!(n.bgra[2 * 4], 255);
        let a = agrandir(&img);
        assert_eq!((a.l, a.h), (4, 2));
        assert_eq!(&a.bgra[4..7], &[250, 250, 250]);
        assert_eq!(en_bmp(&img).len(), 54 + 8);
        assert_ne!(empreinte(&img), empreinte(&n));
        let mut b = img.clone();
        blanchir(&mut b, 1, -5, 9, 9);
        assert_eq!(&b.bgra[..4], &[250, 250, 250, 255]);
        assert_eq!(&b.bgra[4..8], &[255, 255, 255, 255]);
    }
}
