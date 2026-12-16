//! Disposition des fenêtres de jeu en un clic : grille 2×2, une principale + les autres
//! en colonne, toutes en ligne, ou la fenêtre active en plein écran.
//!
//! Règle du projet : on ne touche pas au jeu. Kompagnon déplace et redimensionne seulement
//! les fenêtres, exactement comme Win+Flèche ou un glisser à la souris (SetWindowPos).
//! Aucun clic, aucune touche, aucune lecture du jeu.

use crate::config::{self, Config};
use crate::fenetres::{self, FenetreDofus};
use crate::Etat;
use tauri::{AppHandle, Emitter, Manager};

/// Les dispositions, dans l'ordre où le raccourci les fait défiler.
pub const DISPOSITIONS: [&str; 4] = ["grille", "principale", "ligne", "plein-ecran"];

/// Rectangle en pixels réels (la partie visible de la fenêtre, sans ombre).
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct Rect {
    pub x: i32,
    pub y: i32,
    pub l: i32,
    pub h: i32,
}

pub fn disposition_valable(d: &str) -> bool {
    DISPOSITIONS.contains(&d)
}

/// Disposition suivante (pour le raccourci). Une valeur inconnue repart de la grille.
pub fn suivante(d: &str) -> &'static str {
    match DISPOSITIONS.iter().position(|x| *x == d) {
        Some(i) => DISPOSITIONS[(i + 1) % DISPOSITIONS.len()],
        None => DISPOSITIONS[0],
    }
}

/// Nombre de colonnes et de lignes de la grille pour n fenêtres (4 → 2×2, 6 → 3×2, 2 → 2×1).
pub fn grille(n: usize) -> (usize, usize) {
    if n == 0 {
        return (0, 0);
    }
    let mut colonnes = 1;
    while colonnes * colonnes < n {
        colonnes += 1;
    }
    let lignes = n.div_ceil(colonnes);
    (colonnes, lignes)
}

/// Découpe [debut, debut+longueur) en `parts` morceaux qui se touchent, sans pixel perdu.
fn decoupe(debut: i32, longueur: i32, parts: usize, i: usize) -> (i32, i32) {
    let p = parts.max(1) as i64;
    let a = debut as i64 + longueur as i64 * i as i64 / p;
    let b = debut as i64 + longueur as i64 * (i as i64 + 1) / p;
    (a as i32, (b - a) as i32)
}

/// Rectangles des n fenêtres dans la zone de travail de l'écran (sans la barre des tâches).
/// « plein-ecran » ne donne qu'un rectangle : seule la fenêtre active bouge.
pub fn calculer(disposition: &str, n: usize, zone: Rect) -> Vec<Rect> {
    if n == 0 {
        return Vec::new();
    }
    match disposition {
        "plein-ecran" => vec![zone],
        "ligne" => (0..n)
            .map(|i| {
                let (x, l) = decoupe(zone.x, zone.l, n, i);
                Rect { x, y: zone.y, l, h: zone.h }
            })
            .collect(),
        "principale" if n >= 2 => {
            // Les petites gardent la forme de l'écran : n-1 petites empilées → largeur l/(n-1).
            // Avec 4 fenêtres : la grande prend 2/3 de l'écran, les 3 petites 1/3 chacune.
            // Avec 2 ou 3 fenêtres, la grande garde ses 2/3.
            let autres = n - 1;
            let l_petite = zone.l / autres.max(3) as i32;
            let l_grande = zone.l - l_petite;
            let mut v = vec![Rect { x: zone.x, y: zone.y, l: l_grande, h: zone.h }];
            for i in 0..autres {
                let (y, h) = decoupe(zone.y, zone.h, autres, i);
                v.push(Rect { x: zone.x + l_grande, y, l: l_petite, h });
            }
            v
        }
        "principale" => vec![zone],
        _ => {
            let (colonnes, lignes) = grille(n);
            (0..n)
                .map(|i| {
                    let (x, l) = decoupe(zone.x, zone.l, colonnes, i % colonnes);
                    let (y, h) = decoupe(zone.y, zone.h, lignes, i / colonnes);
                    Rect { x, y, l, h }
                })
                .collect()
        }
    }
}

/// Nom lisible, pour les messages.
pub fn libelle(disposition: &str, n: usize) -> String {
    match disposition {
        "principale" => format!("1 principale + {}", n.saturating_sub(1)),
        "ligne" => "en ligne".into(),
        "plein-ecran" => "plein écran".into(),
        _ => {
            let (c, l) = grille(n);
            format!("grille {c}×{l}")
        }
    }
}

/// Ordre des fenêtres : celui de la team (persos « de côté » exclus), puis les fenêtres
/// sans perso reconnu (écran de connexion…). Pour « principale » et « plein-ecran », la
/// fenêtre active passe en premier.
pub fn ordonner(config: &Config, fenetres: &[FenetreDofus], active: Option<isize>, disposition: &str) -> Vec<isize> {
    let mut ordre: Vec<isize> = Vec::new();
    for p in config.persos.iter().filter(|p| p.actif) {
        if let Some(f) = crate::fenetre_du_perso(fenetres, &p.nom) {
            if !ordre.contains(&f.hwnd) {
                ordre.push(f.hwnd);
            }
        }
    }
    for f in fenetres {
        if ordre.contains(&f.hwnd) {
            continue;
        }
        let de_cote = fenetres::nom_depuis_titre(&f.titre)
            .and_then(|n| config.persos.iter().find(|p| crate::meme_nom(&p.nom, &n)))
            .map(|p| !p.actif)
            .unwrap_or(false);
        if !de_cote {
            ordre.push(f.hwnd);
        }
    }
    if matches!(disposition, "principale" | "plein-ecran") {
        if let Some(a) = active {
            if let Some(i) = ordre.iter().position(|h| *h == a) {
                let h = ordre.remove(i);
                ordre.insert(0, h);
            }
        }
    }
    ordre
}

/// Fenêtre de jeu « active » : celle au premier plan, sinon celle du dernier perso joué.
fn fenetre_active(app: &AppHandle, fenetres: &[FenetreDofus]) -> Option<isize> {
    if let Some(h) = fenetres::fenetre_devant() {
        if fenetres.iter().any(|f| f.hwnd == h) {
            return Some(h);
        }
    }
    let etat = app.state::<Etat>();
    let nom = etat.actif.lock().unwrap().clone()?;
    crate::fenetre_du_perso(fenetres, &nom).map(|f| f.hwnd)
}

/// Dispose les fenêtres de jeu et retient le choix. Renvoie un petit compte rendu.
pub fn disposer(app: &AppHandle, disposition: &str) -> Result<String, String> {
    if !disposition_valable(disposition) {
        return Err(format!("Disposition inconnue : {disposition}"));
    }
    let fenetres = fenetres::lister();
    let config_actuelle = app.state::<Etat>().config.lock().unwrap().clone();
    let active = fenetre_active(app, &fenetres);
    let ordre = ordonner(&config_actuelle, &fenetres, active, disposition);
    // Le choix est retenu même sans fenêtre ouverte (il servira la prochaine fois).
    if config_actuelle.disposition != disposition {
        crate::modifier_config(app, |c| c.disposition = disposition.to_string())?;
    }
    if ordre.is_empty() {
        return Err("Aucune fenêtre Dofus ouverte à disposer.".into());
    }
    let n = ordre.len();
    if !crate::mode_test() {
        imp::appliquer(&ordre, disposition)?;
    }
    config::journal(&format!("Fenêtres disposées : {} ({n} fenêtre(s))", libelle(disposition, n)));
    Ok(if disposition == "plein-ecran" {
        "Fenêtre active en plein écran. « Annuler » remet tout comme avant.".to_string()
    } else {
        format!("{n} fenêtre{} disposée{} : {}.", if n > 1 { "s" } else { "" }, if n > 1 { "s" } else { "" }, libelle(disposition, n))
    })
}

/// Raccourci « changer de disposition » : passe à la suivante et l'applique.
/// Lancé à part : un jeu figé ne doit pas bloquer Kompagnon.
pub fn disposition_suivante(app: &AppHandle) {
    let actuelle = app.state::<Etat>().config.lock().unwrap().disposition.clone();
    let prochaine = suivante(&actuelle);
    let app = app.clone();
    std::thread::spawn(move || match disposer(&app, prochaine) {
        Ok(texte) => {
            let _ = app.emit("disposition-faite", texte);
        }
        Err(e) => {
            let _ = app.emit("erreur", e);
        }
    });
}

#[tauri::command]
pub async fn disposer_fenetres(app: AppHandle, disposition: Option<String>) -> Result<String, String> {
    let d = match disposition {
        Some(d) => d,
        None => app.state::<Etat>().config.lock().unwrap().disposition.clone(),
    };
    disposer(&app, &d)
}

#[tauri::command]
pub async fn annuler_disposition() -> Result<String, String> {
    if crate::mode_test() {
        return Ok("Fenêtres remises comme avant.".into());
    }
    let n = imp::annuler()?;
    Ok(format!("{n} fenêtre{} remise{} comme avant.", if n > 1 { "s" } else { "" }, if n > 1 { "s" } else { "" }))
}

#[cfg(windows)]
mod imp {
    use super::Rect;
    use std::mem::{size_of, zeroed};
    use std::sync::Mutex;
    use windows_sys::Win32::Foundation::{HWND, RECT};
    use windows_sys::Win32::Graphics::Dwm::{DwmGetWindowAttribute, DWMWA_EXTENDED_FRAME_BOUNDS};
    use windows_sys::Win32::Graphics::Gdi::{GetMonitorInfoW, MonitorFromWindow, MONITORINFO, MONITOR_DEFAULTTOPRIMARY};
    use windows_sys::Win32::UI::WindowsAndMessaging::{
        GetWindowPlacement, GetWindowRect, IsIconic, IsWindow, IsZoomed, SetWindowPlacement, SetWindowPos, ShowWindow,
        SWP_NOACTIVATE, SWP_NOOWNERZORDER, SWP_NOZORDER, SW_MAXIMIZE, SW_RESTORE, WINDOWPLACEMENT,
    };

    /// Places d'avant la dernière disposition (pour « Annuler »).
    static AVANT: Mutex<Vec<(isize, WINDOWPLACEMENT)>> = Mutex::new(Vec::new());

    fn rect_fenetre(h: HWND) -> Option<RECT> {
        let mut r: RECT = unsafe { zeroed() };
        (unsafe { GetWindowRect(h, &mut r) } != 0).then_some(r)
    }

    /// Partie visible (Windows 10/11 ajoute une bordure invisible de quelques pixels).
    fn rect_visible(h: HWND) -> Option<RECT> {
        let mut r: RECT = unsafe { zeroed() };
        let ok = unsafe {
            DwmGetWindowAttribute(h, DWMWA_EXTENDED_FRAME_BOUNDS as u32, &mut r as *mut _ as *mut _, size_of::<RECT>() as u32)
        };
        if ok == 0 {
            Some(r)
        } else {
            rect_fenetre(h)
        }
    }

    /// Zone de travail de l'écran de la fenêtre : l'écran moins la barre des tâches.
    fn zone_de_travail(h: HWND) -> Option<Rect> {
        unsafe {
            let ecran = MonitorFromWindow(h, MONITOR_DEFAULTTOPRIMARY);
            let mut info: MONITORINFO = zeroed();
            info.cbSize = size_of::<MONITORINFO>() as u32;
            if GetMonitorInfoW(ecran, &mut info) == 0 {
                return None;
            }
            let w = info.rcWork;
            Some(Rect { x: w.left, y: w.top, l: w.right - w.left, h: w.bottom - w.top })
        }
    }

    fn placer(h: HWND, cible: Rect) {
        unsafe {
            // Deux passages : si la fenêtre change d'écran (autre échelle), Windows la
            // redimensionne une fois arrivée ; le 2e passage corrige.
            for _ in 0..2 {
                let (Some(f), Some(v)) = (rect_fenetre(h), rect_visible(h)) else { return };
                let (g, d) = (v.left - f.left, f.right - v.right);
                let (haut, bas) = (v.top - f.top, f.bottom - v.bottom);
                SetWindowPos(
                    h,
                    std::ptr::null_mut(),
                    cible.x - g,
                    cible.y - haut,
                    cible.l + g + d,
                    cible.h + haut + bas,
                    SWP_NOZORDER | SWP_NOACTIVATE | SWP_NOOWNERZORDER,
                );
                let Some(apres) = rect_visible(h) else { return };
                let ecart = (apres.left - cible.x).abs()
                    + (apres.top - cible.y).abs()
                    + (apres.right - apres.left - cible.l).abs()
                    + (apres.bottom - apres.top - cible.h).abs();
                if ecart <= 2 {
                    return;
                }
            }
        }
    }

    pub fn appliquer(ordre: &[isize], disposition: &str) -> Result<(), String> {
        let hwnds: Vec<HWND> = ordre.iter().map(|h| *h as HWND).filter(|h| unsafe { IsWindow(*h) } != 0).collect();
        let Some(&premiere) = hwnds.first() else {
            return Err("Les fenêtres Dofus viennent de se fermer.".into());
        };
        // On note les places actuelles pour pouvoir tout remettre comme avant.
        let mut avant = Vec::new();
        for &h in &hwnds {
            let mut p: WINDOWPLACEMENT = unsafe { zeroed() };
            p.length = size_of::<WINDOWPLACEMENT>() as u32;
            if unsafe { GetWindowPlacement(h, &mut p) } != 0 {
                avant.push((h as isize, p));
            }
        }
        *AVANT.lock().unwrap() = avant;

        if disposition == "plein-ecran" {
            unsafe {
                if IsIconic(premiere) != 0 {
                    ShowWindow(premiere, SW_RESTORE);
                }
                ShowWindow(premiere, SW_MAXIMIZE);
            }
            return Ok(());
        }
        // Toutes sur l'écran de la fenêtre active (ou de la première de la team).
        let zone = zone_de_travail(premiere).ok_or("Écran introuvable")?;
        let places = super::calculer(disposition, hwnds.len(), zone);
        for (&h, &cible) in hwnds.iter().zip(places.iter()) {
            unsafe {
                // Une fenêtre agrandie ou réduite doit d'abord revenir à la normale.
                if IsIconic(h) != 0 || IsZoomed(h) != 0 {
                    ShowWindow(h, SW_RESTORE);
                }
            }
            placer(h, cible);
        }
        Ok(())
    }

    pub fn annuler() -> Result<usize, String> {
        let avant = std::mem::take(&mut *AVANT.lock().unwrap());
        if avant.is_empty() {
            return Err("Rien à annuler : aucune disposition faite depuis le lancement de Kompagnon.".into());
        }
        let mut n = 0;
        for (h, p) in avant {
            let h = h as HWND;
            unsafe {
                if IsWindow(h) != 0 && SetWindowPlacement(h, &p) != 0 {
                    n += 1;
                }
            }
        }
        Ok(n)
    }
}

#[cfg(not(windows))]
mod imp {
    pub fn appliquer(_ordre: &[isize], _disposition: &str) -> Result<(), String> {
        Err("Disposition des fenêtres disponible uniquement sous Windows".into())
    }
    pub fn annuler() -> Result<usize, String> {
        Err("Disposition des fenêtres disponible uniquement sous Windows".into())
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::config::Perso;

    const ECRAN: Rect = Rect { x: 0, y: 0, l: 1920, h: 1040 };

    fn f(nom: &str, h: isize) -> FenetreDofus {
        FenetreDofus { hwnd: h, titre: format!("{nom} - Crâ - 3.4.1 - Release"), jeu: "Dofus".into() }
    }

    #[test]
    fn grille_2x2_remplit_l_ecran() {
        let r = calculer("grille", 4, ECRAN);
        assert_eq!(r[0], Rect { x: 0, y: 0, l: 960, h: 520 });
        assert_eq!(r[1], Rect { x: 960, y: 0, l: 960, h: 520 });
        assert_eq!(r[2], Rect { x: 0, y: 520, l: 960, h: 520 });
        assert_eq!(r[3], Rect { x: 960, y: 520, l: 960, h: 520 });
        assert_eq!(grille(2), (2, 1));
        assert_eq!(grille(3), (2, 2));
        assert_eq!(grille(5), (3, 2));
        assert_eq!(grille(1), (1, 1));
    }

    #[test]
    fn principale_et_trois_petites() {
        // Barre des tâches en haut, écran décalé (2e écran à gauche) : on respecte la zone.
        let zone = Rect { x: -1920, y: 40, l: 1920, h: 1040 };
        let r = calculer("principale", 4, zone);
        assert_eq!(r.len(), 4);
        assert_eq!(r[0], Rect { x: -1920, y: 40, l: 1280, h: 1040 });
        assert_eq!(r[1], Rect { x: -640, y: 40, l: 640, h: 346 });
        assert_eq!(r[3].y + r[3].h, 1080, "la dernière petite touche le bas de la zone");
        assert_eq!(calculer("principale", 1, zone), vec![zone]);
        assert_eq!(calculer("principale", 2, zone)[0].l, 1280);
        assert_eq!(calculer("principale", 6, zone)[1].l, 384, "5 petites : 1/5 chacune");
    }

    #[test]
    fn en_ligne_et_plein_ecran() {
        let r = calculer("ligne", 3, ECRAN);
        assert_eq!(r.iter().map(|r| r.l).sum::<i32>(), 1920, "aucun pixel perdu");
        assert!(r.iter().all(|r| r.h == 1040 && r.y == 0));
        assert_eq!(calculer("plein-ecran", 4, ECRAN), vec![ECRAN]);
        assert!(calculer("grille", 0, ECRAN).is_empty());
    }

    #[test]
    fn le_raccourci_fait_defiler_les_dispositions() {
        assert_eq!(suivante("grille"), "principale");
        assert_eq!(suivante("principale"), "ligne");
        assert_eq!(suivante("ligne"), "plein-ecran");
        assert_eq!(suivante("plein-ecran"), "grille");
        assert_eq!(suivante("n'importe quoi"), "grille");
    }

    #[test]
    fn ordre_de_la_team_et_fenetre_active_en_premier() {
        let mut c = Config::default();
        c.persos = vec![Perso::nouveau("Eni"), Perso::nouveau("Cra"), Perso::nouveau("Bella"), Perso::nouveau("Enu")];
        c.persos[2].actif = false; // perso de côté : sa fenêtre ne bouge pas
        let fen = vec![
            f("Cra", 1),
            f("Bella", 2),
            f("Enu", 3),
            f("Eni", 4),
            FenetreDofus { hwnd: 5, titre: "Dofus 3.4.1 - Release".into(), jeu: "Dofus".into() },
        ];
        assert_eq!(ordonner(&c, &fen, Some(3), "grille"), vec![4, 1, 3, 5], "grille : ordre de la team");
        assert_eq!(ordonner(&c, &fen, Some(3), "principale"), vec![3, 4, 1, 5], "principale : l'active d'abord");
        assert_eq!(ordonner(&c, &fen, None, "principale"), vec![4, 1, 3, 5]);
        assert_eq!(ordonner(&c, &fen, Some(2), "plein-ecran")[0], 4, "un perso de côté n'est jamais choisi");
    }
}
