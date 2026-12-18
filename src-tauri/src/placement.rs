//! Kompagnon se souvient de la place (et de la taille) de chaque fenêtre : la barre, le
//! guide, le carnet PL et la chasse reviennent là où tu les avais laissés.
//! Tout est gardé dans fenetres.json, à côté des réglages.

use crate::config;
use serde::{Deserialize, Serialize};
use std::collections::HashMap;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::Mutex;
use std::time::Duration;
use tauri::{AppHandle, Manager, PhysicalPosition, PhysicalSize, WebviewWindow};

const FICHIER: &str = "fenetres.json";

#[derive(Serialize, Deserialize, Clone, Copy, Debug, PartialEq)]
pub struct Place {
    pub x: i32,
    pub y: i32,
    pub largeur: u32,
    pub hauteur: u32,
}

/// Rectangle d'un écran, en pixels réels.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Ecran {
    pub x: i32,
    pub y: i32,
    pub largeur: u32,
    pub hauteur: u32,
}

#[derive(Default)]
pub struct Placements {
    places: Mutex<HashMap<String, Place>>,
    modifie: AtomicBool,
}

/// Windows place une fenêtre réduite en (-32000, -32000) : ce n'est pas une vraie position.
pub fn position_valable(x: i32, y: i32) -> bool {
    x > -20000 && y > -20000
}

/// La fenêtre serait-elle visible (au moins son coin haut-gauche, sur 60 × 30 pixels) ?
pub fn visible_sur(place: &Place, ecrans: &[Ecran]) -> bool {
    let (px, py) = (place.x + 60, place.y + 30);
    ecrans.iter().any(|e| {
        px >= e.x && py >= e.y && px < e.x + e.largeur as i32 && py < e.y + e.hauteur as i32
    })
}

fn ecrans(app: &AppHandle) -> Vec<Ecran> {
    app.available_monitors()
        .unwrap_or_default()
        .iter()
        .map(|m| Ecran { x: m.position().x, y: m.position().y, largeur: m.size().width, hauteur: m.size().height })
        .collect()
}

pub fn charger(app: &AppHandle) {
    let places: HashMap<String, Place> = config::lire_json(app, FICHIER)
        .and_then(|v| serde_json::from_value(v).ok())
        .unwrap_or_default();
    *app.state::<Placements>().places.lock().unwrap() = places;
}

/// Remet la fenêtre à sa place (et à sa taille si `avec_taille`). Renvoie false si aucune
/// place connue n'est visible sur les écrans actuels.
pub fn restaurer(app: &AppHandle, fenetre: &WebviewWindow, avec_taille: bool) -> bool {
    let place = app.state::<Placements>().places.lock().unwrap().get(fenetre.label()).copied();
    let Some(place) = place else { return false };
    if !visible_sur(&place, &ecrans(app)) {
        return false;
    }
    if avec_taille && place.largeur >= 200 && place.hauteur >= 150 {
        let _ = fenetre.set_size(PhysicalSize::new(place.largeur, place.hauteur));
    }
    let _ = fenetre.set_position(PhysicalPosition::new(place.x, place.y));
    true
}

/// Place par défaut d'une fenêtre jamais déplacée : en haut au centre pour la barre et l'alerte des minuteurs, sur
/// le bord droit de l'écran principal pour les autres.
pub fn placer_par_defaut(app: &AppHandle, fenetre: &WebviewWindow, decalage: i32) {
    let Ok(Some(ecran)) = app.primary_monitor() else { return };
    placer_sur(fenetre, &ecran, decalage);
}

/// Même placement que par défaut, mais sur l'écran donné (second écran, 0.59.5).
pub fn placer_sur(fenetre: &WebviewWindow, ecran: &tauri::Monitor, decalage: i32) {
    let (ex, ey) = (ecran.position().x, ecran.position().y);
    let (el, eh) = (ecran.size().width as i32, ecran.size().height as i32);
    let taille = fenetre.outer_size().unwrap_or(PhysicalSize::new(400, 500));
    let (l, h) = (taille.width as i32, taille.height as i32);
    let (x, y) = if fenetre.label() == "barre" {
        (ex + (el - l) / 2, ey + 6)
    } else if fenetre.label() == "alerte" {
        // Sous la barre, en haut au centre.
        (ex + (el - l) / 2, ey + (70.0 * ecran.scale_factor()) as i32)
    } else if fenetre.label() == "vignettes" {
        // En haut à gauche, sous la barre : loin du guide et du carnet (à droite).
        let marge = (24.0 * ecran.scale_factor()) as i32;
        (ex + marge, ey + (70.0 * ecran.scale_factor()) as i32)
    } else {
        let marge = (24.0 * ecran.scale_factor()) as i32;
        (ex + el - l - marge - decalage, (ey + (eh - h) / 3).max(ey) + decalage)
    };
    let _ = fenetre.set_position(PhysicalPosition::new(x, y));
}

/// Note la place actuelle d'une fenêtre (appelé quand elle bouge ou change de taille).
pub fn noter(app: &AppHandle, fenetre: &tauri::Window) {
    let (Ok(pos), Ok(taille)) = (fenetre.outer_position(), fenetre.inner_size()) else { return };
    if !position_valable(pos.x, pos.y) || taille.width == 0 || taille.height == 0 {
        return;
    }
    if fenetre.is_minimized().unwrap_or(false) {
        return;
    }
    let place = Place { x: pos.x, y: pos.y, largeur: taille.width, hauteur: taille.height };
    let etat = app.state::<Placements>();
    let mut places = etat.places.lock().unwrap();
    if places.get(fenetre.label()) != Some(&place) {
        places.insert(fenetre.label().to_string(), place);
        etat.modifie.store(true, Ordering::Relaxed);
    }
}

fn sauver_si_modifie(app: &AppHandle) {
    let Some(etat) = app.try_state::<Placements>() else { return };
    if etat.modifie.swap(false, Ordering::Relaxed) {
        let copie = etat.places.lock().unwrap().clone();
        if let Ok(v) = serde_json::to_value(copie) {
            let _ = config::ecrire_json(app, FICHIER, &v);
        }
    }
}

/// Enregistre les places au plus toutes les 2 secondes (pas à chaque pixel de déplacement).
pub fn sauver_regulierement(app: AppHandle) {
    let _ = std::thread::Builder::new().name("places-fenetres".into()).spawn(move || loop {
        std::thread::sleep(Duration::from_secs(2));
        sauver_si_modifie(&app);
    });
}

/// À la fermeture : on n'attend pas le prochain passage.
pub fn sauver_maintenant(app: &AppHandle) {
    sauver_si_modifie(app);
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn places_hors_ecran_ignorees() {
        let ecrans = [Ecran { x: 0, y: 0, largeur: 1920, hauteur: 1080 }, Ecran { x: 1920, y: 0, largeur: 1280, hauteur: 1024 }];
        let p = |x, y| Place { x, y, largeur: 400, hauteur: 500 };
        assert!(visible_sur(&p(100, 100), &ecrans));
        assert!(visible_sur(&p(2500, 200), &ecrans), "2e écran");
        assert!(!visible_sur(&p(3300, 200), &ecrans), "écran débranché");
        assert!(!visible_sur(&p(-500, 100), &ecrans));
        assert!(!position_valable(-32000, -32000));
        assert!(position_valable(-8, -8));
    }
}

// ---------- Second écran (feuille de route 0.59+) ----------
// Les fenêtres d'aide (guide, carnet PL, chasse, mini-map, vignettes) peuvent être envoyées
// d'un clic sur un autre écran que celui du jeu. Ensuite chacune retient sa place comme avant.

#[derive(Serialize, Clone, Debug)]
pub struct InfoEcran {
    pub index: usize,
    pub nom: String,
    pub largeur: u32,
    pub hauteur: u32,
    pub principal: bool,
}

/// Fenêtres qu'on envoie sur l'autre écran (la barre reste près du jeu).
pub const FENETRES_AIDE: [&str; 5] = ["guide", "pl", "chasse", "carte", "vignettes"];

pub fn decrire_ecrans(liste: &[(String, u32, u32, bool)]) -> Vec<InfoEcran> {
    liste
        .iter()
        .enumerate()
        .map(|(i, (nom, l, h, p))| {
            let nom = if nom.trim().is_empty() { format!("Écran {}", i + 1) } else { format!("Écran {} ({})", i + 1, nom.trim().trim_start_matches("\\\\.\\")) };
            InfoEcran { index: i, nom, largeur: *l, hauteur: *h, principal: *p }
        })
        .collect()
}

#[tauri::command]
pub fn ecrans_liste(app: AppHandle) -> Vec<InfoEcran> {
    let principal = app.primary_monitor().ok().flatten().map(|m| *m.position());
    let liste: Vec<(String, u32, u32, bool)> = app
        .available_monitors()
        .unwrap_or_default()
        .iter()
        .map(|m| (m.name().cloned().unwrap_or_default(), m.size().width, m.size().height, Some(*m.position()) == principal))
        .collect();
    decrire_ecrans(&liste)
}

/// Envoie les fenêtres d'aide ouvertes (et la principale si `avec_principale`) sur l'écran `index`.
#[tauri::command]
pub fn envoyer_sur_ecran(app: AppHandle, index: usize, avec_principale: bool) -> Result<usize, String> {
    let ecrans = app.available_monitors().map_err(|e| e.to_string())?;
    let ecran = ecrans.get(index).ok_or("Cet écran n'est plus branché.")?;
    let mut n = 0;
    let mut labels: Vec<&str> = FENETRES_AIDE.to_vec();
    if avec_principale {
        labels.push("main");
    }
    for (i, label) in labels.iter().enumerate() {
        if let Some(f) = app.get_webview_window(label) {
            placer_sur(&f, ecran, (i as i32) * 30);
            n += 1;
        }
    }
    Ok(n)
}

#[cfg(test)]
mod tests_ecrans {
    use super::*;
    #[test]
    fn noms_des_ecrans() {
        let l = decrire_ecrans(&[(r"\\.\DISPLAY1".into(), 1920, 1080, true), ("".into(), 2560, 1440, false)]);
        assert_eq!(l[0].nom, "Écran 1 (DISPLAY1)");
        assert!(l[0].principal);
        assert_eq!(l[1].nom, "Écran 2");
        assert_eq!((l[1].largeur, l[1].hauteur), (2560, 1440));
    }
}
