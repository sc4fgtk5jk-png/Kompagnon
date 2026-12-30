//! Vignettes live des fenêtres de jeu (façon EVE-O Preview).
//!
//! Le panneau « vignettes » est une fenêtre Kompagnon ordinaire : la page HTML dessine une
//! case par perso (cadre, nom, clic = aller sur ce perso) et donne à Rust la place de chaque
//! case. Rust demande alors au gestionnaire de fenêtres de Windows (DWM) de projeter
//! l'image de chaque fenêtre Dofus dans sa case, avec DwmRegisterThumbnail : c'est le même
//! mécanisme que les aperçus de la barre des tâches ou d'Alt+Tab.
//!
//! Règles du projet respectées : aucune capture d'écran, aucune lecture du jeu (ni mémoire
//! ni réseau), aucun clic ni aucune touche envoyés au jeu. Windows compose l'image tout
//! seul ; Kompagnon ne voit même pas les pixels. Les clics sur une vignette tombent sur la
//! page HTML (DWM n'intercepte rien), qui demande simplement de passer la fenêtre devant.

use serde::{Deserialize, Serialize};
use tauri::{AppHandle, Manager};

/// Une case du panneau, en pixels réels de la fenêtre des vignettes (coin haut-gauche de
/// sa zone cliente), envoyée par la page.
#[derive(Deserialize, Clone, Copy, Debug, PartialEq)]
pub struct Case {
    pub hwnd: isize,
    pub x: f64,
    pub y: f64,
    pub largeur: f64,
    pub hauteur: f64,
    /// Opacité de l'image (0-255) : les persos qu'on ne joue pas peuvent être estompés.
    #[serde(default = "opaque")]
    pub opacite: u8,
}

fn opaque() -> u8 {
    255
}

/// Taille de l'image d'une fenêtre de jeu (sa zone cliente, sans la barre de titre).
#[derive(Serialize, Clone, Copy, Debug, PartialEq)]
pub struct Source {
    pub hwnd: isize,
    pub largeur: i32,
    pub hauteur: i32,
}

/// Rectangle (gauche, haut, droite, bas) en pixels.
pub type Rect = (i32, i32, i32, i32);

/// Place l'image d'une fenêtre de jeu dans sa case sans la déformer : elle est agrandie ou
/// réduite autant que possible, puis centrée (bandes vides en haut/bas ou sur les côtés).
pub fn ajuster(case: &Case, source: Option<(i32, i32)>) -> Rect {
    let (cx, cy) = (case.x.round() as i32, case.y.round() as i32);
    let (cl, ch) = (case.largeur.round().max(1.0) as i32, case.hauteur.round().max(1.0) as i32);
    let Some((sl, sh)) = source.filter(|(l, h)| *l > 0 && *h > 0) else {
        return (cx, cy, cx + cl, cy + ch);
    };
    let echelle = (cl as f64 / sl as f64).min(ch as f64 / sh as f64);
    let l = ((sl as f64 * echelle).round() as i32).clamp(1, cl);
    let h = ((sh as f64 * echelle).round() as i32).clamp(1, ch);
    let x = cx + (cl - l) / 2;
    let y = cy + (ch - h) / 2;
    (x, y, x + l, y + h)
}

/// Garde les cases valables (fenêtre connue, taille raisonnable) ; une seule case par fenêtre.
pub fn cases_valables(cases: &[Case]) -> Vec<Case> {
    let mut r: Vec<Case> = Vec::new();
    for c in cases {
        let ok = c.hwnd != 0
            && [c.x, c.y, c.largeur, c.hauteur].iter().all(|v| v.is_finite())
            && c.largeur >= 8.0
            && c.hauteur >= 8.0
            && c.largeur <= 8000.0
            && c.hauteur <= 8000.0;
        if ok && !r.iter().any(|x| x.hwnd == c.hwnd) {
            r.push(*c);
        }
    }
    r
}

/// Place (ou retire) les vignettes. Renvoie la taille de chaque fenêtre de jeu, pour que la
/// page donne à ses cases les bonnes proportions.
#[tauri::command]
pub fn placer_vignettes(app: AppHandle, cases: Vec<Case>) -> Result<Vec<Source>, String> {
    let cases = cases_valables(&cases);
    let fenetre = app.get_webview_window("vignettes").ok_or("Panneau des vignettes introuvable")?;
    if crate::mode_test() {
        return Ok(Vec::new());
    }
    let jeux: Vec<_> = cases.into_iter().filter(|c| crate::fenetres::decrire(c.hwnd).is_some()).collect();
    imp::placer(&fenetre, &jeux)
}

/// Retire toutes les vignettes (panneau caché).
pub fn vider() {
    imp::vider();
}

#[cfg(windows)]
mod imp {
    use super::{ajuster, Case, Source};
    use std::collections::HashMap;
    use std::sync::Mutex;
    use tauri::WebviewWindow;
    use windows_sys::Win32::Foundation::{HWND, RECT};
    use windows_sys::Win32::Graphics::Dwm::{
        DwmRegisterThumbnail, DwmUnregisterThumbnail, DwmUpdateThumbnailProperties, DWM_THUMBNAIL_PROPERTIES,
        DWM_TNP_OPACITY, DWM_TNP_RECTDESTINATION, DWM_TNP_SOURCECLIENTAREAONLY, DWM_TNP_VISIBLE,
    };
    use windows_sys::Win32::UI::WindowsAndMessaging::{GetClientRect, IsIconic, IsWindow};

    /// Vignette enregistrée : (fenêtre du panneau, fenêtre de jeu) → identifiant DWM.
    static VIGNETTES: Mutex<Vec<((isize, isize), isize)>> = Mutex::new(Vec::new());
    /// Dernière taille connue de chaque fenêtre de jeu (une fenêtre réduite n'en a plus).
    static TAILLES: Mutex<Option<HashMap<isize, (i32, i32)>>> = Mutex::new(None);

    fn taille_cliente(hwnd: isize) -> Option<(i32, i32)> {
        let h = hwnd as HWND;
        unsafe {
            if IsWindow(h) == 0 {
                return None;
            }
            let mut tailles = TAILLES.lock().unwrap();
            let memo = tailles.get_or_insert_with(HashMap::new);
            if IsIconic(h) == 0 {
                let mut r = RECT { left: 0, top: 0, right: 0, bottom: 0 };
                if GetClientRect(h, &mut r) != 0 && r.right > 0 && r.bottom > 0 {
                    memo.insert(hwnd, (r.right, r.bottom));
                }
            }
            memo.get(&hwnd).copied()
        }
    }

    pub fn placer(fenetre: &WebviewWindow, cases: &[Case]) -> Result<Vec<Source>, String> {
        let destination = fenetre.hwnd().map_err(|e| e.to_string())?.0 as isize;
        let mut vignettes = VIGNETTES.lock().unwrap();
        // On retire celles qui n'ont plus de case (perso déconnecté, panneau recréé…).
        vignettes.retain(|((dest, source), id)| {
            let garder = *dest == destination
                && cases.iter().any(|c| c.hwnd == *source)
                && unsafe { IsWindow(*source as HWND) } != 0;
            if !garder {
                unsafe { DwmUnregisterThumbnail(*id) };
            }
            garder
        });
        if let Some(tailles) = TAILLES.lock().unwrap().as_mut() {
            tailles.retain(|h, _| unsafe { IsWindow(*h as HWND) != 0 });
        }
        let mut sources = Vec::new();
        for c in cases {
            // Fenêtre réduite jamais vue en grand : taille inconnue, la vignette prend la case.
            let taille = taille_cliente(c.hwnd);
            if let Some((largeur, hauteur)) = taille {
                sources.push(Source { hwnd: c.hwnd, largeur, hauteur });
            } else if unsafe { IsWindow(c.hwnd as HWND) } == 0 {
                continue;
            }
            let id = match vignettes.iter().find(|(cle, _)| *cle == (destination, c.hwnd)) {
                Some((_, id)) => *id,
                None => {
                    let mut id: isize = 0;
                    let hr = unsafe { DwmRegisterThumbnail(destination as HWND, c.hwnd as HWND, &mut id) };
                    if hr < 0 || id == 0 {
                        crate::config::journal(&format!("Vignette impossible pour la fenêtre {} (code {hr:#x})", c.hwnd));
                        continue;
                    }
                    vignettes.push(((destination, c.hwnd), id));
                    id
                }
            };
            let (l, t, r, b) = ajuster(c, taille);
            let proprietes = DWM_THUMBNAIL_PROPERTIES {
                dwFlags: DWM_TNP_RECTDESTINATION | DWM_TNP_VISIBLE | DWM_TNP_OPACITY | DWM_TNP_SOURCECLIENTAREAONLY,
                rcDestination: RECT { left: l, top: t, right: r, bottom: b },
                rcSource: RECT { left: 0, top: 0, right: 0, bottom: 0 },
                opacity: c.opacite.max(40),
                fVisible: 1,
                fSourceClientAreaOnly: 1,
            };
            if unsafe { DwmUpdateThumbnailProperties(id, &proprietes) } < 0 {
                // Si la composition change, réenregistrer cette vignette au prochain placement.
                unsafe { DwmUnregisterThumbnail(id); }
                vignettes.retain(|(_, existant)| *existant != id);
            }
        }
        Ok(sources)
    }

    pub fn vider() {
        let mut vignettes = VIGNETTES.lock().unwrap();
        for (_, id) in vignettes.drain(..) {
            unsafe { DwmUnregisterThumbnail(id) };
        }
    }
}

/// Hors Windows : pas de DWM, le panneau montre seulement les cases.
#[cfg(not(windows))]
mod imp {
    use super::{Case, Source};
    pub fn placer(_fenetre: &tauri::WebviewWindow, _cases: &[Case]) -> Result<Vec<Source>, String> {
        Ok(Vec::new())
    }
    pub fn vider() {}
}

#[cfg(test)]
mod tests {
    use super::*;

    fn case(hwnd: isize, x: f64, y: f64, l: f64, h: f64) -> Case {
        Case { hwnd, x, y, largeur: l, hauteur: h, opacite: 255 }
    }

    #[test]
    fn image_centree_sans_deformation() {
        // Fenêtre 16/9 dans une case 16/9 : elle remplit tout.
        assert_eq!(ajuster(&case(1, 10.0, 20.0, 320.0, 180.0), Some((1920, 1080))), (10, 20, 330, 200));
        // Fenêtre 4/3 dans une case 16/9 : bandes sur les côtés.
        assert_eq!(ajuster(&case(1, 0.0, 0.0, 320.0, 180.0), Some((1024, 768))), (40, 0, 280, 180));
        // Fenêtre très haute dans une case large : bandes sur les côtés.
        assert_eq!(ajuster(&case(1, 0.0, 0.0, 300.0, 100.0), Some((500, 1000))), (125, 0, 175, 100));
        // Fenêtre très large : bandes en haut et en bas.
        assert_eq!(ajuster(&case(1, 0.0, 0.0, 200.0, 200.0), Some((2000, 1000))), (0, 50, 200, 150));
        // Taille inconnue (fenêtre réduite) : toute la case.
        assert_eq!(ajuster(&case(1, 5.0, 5.0, 100.0, 50.0), None), (5, 5, 105, 55));
        assert_eq!(ajuster(&case(1, 5.0, 5.0, 100.0, 50.0), Some((0, 0))), (5, 5, 105, 55));
    }

    #[test]
    fn cases_douteuses_ignorees() {
        let cases = vec![
            case(1, 0.0, 0.0, 200.0, 120.0),
            case(1, 210.0, 0.0, 200.0, 120.0), // même fenêtre deux fois
            case(0, 0.0, 0.0, 200.0, 120.0),   // fenêtre inconnue
            case(2, 0.0, 0.0, 2.0, 120.0),     // trop petite
            case(3, f64::NAN, 0.0, 200.0, 120.0),
            case(4, 420.0, 0.0, 200.0, 120.0),
        ];
        let v = cases_valables(&cases);
        assert_eq!(v.iter().map(|c| c.hwnd).collect::<Vec<_>>(), vec![1, 4]);
        assert_eq!(v[0].x, 0.0);
    }
}
