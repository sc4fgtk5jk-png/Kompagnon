//! Cadres de couleur : un liseré fin autour de chaque fenêtre Dofus, avec le nom du perso
//! dans un petit onglet. En grille 2×2, on voit d'un coup d'œil quel perso est où.
//!
//! Chaque cadre est une petite fenêtre Windows à nous, posée juste au-dessus de la fenêtre
//! du jeu (pas « toujours au premier plan » : une autre appli devant Dofus passe aussi
//! devant le cadre). Elle est transparente aux clics : tout clic traverse et arrive au jeu
//! comme si le cadre n'existait pas. On ne lit que la position des fenêtres, comme le fait
//! Windows pour la barre des tâches : rien n'est lu dans le jeu et rien ne lui est envoyé.

use crate::config::Config;
use std::sync::Mutex;

/// Ce que les cadres doivent afficher (copié des réglages à chaque enregistrement).
#[derive(Clone, Debug, PartialEq, Default)]
pub struct Reglages {
    pub actifs: bool,
    /// (nom du perso, couleur « #rrggbb »)
    pub persos: Vec<(String, String)>,
    /// haut, haut-gauche, haut-droite, bas-gauche, bas-droite ou aucun.
    pub position: String,
    /// Épaisseur en pixels à 100 % d'échelle.
    pub epaisseur: u32,
}

impl Reglages {
    pub fn depuis(c: &Config) -> Self {
        Reglages {
            actifs: c.cadres_visibles,
            persos: c.persos.iter().map(|p| (p.nom.clone(), p.couleur.clone())).collect(),
            position: c.nom_cadres.clone(),
            epaisseur: c.epaisseur_cadres,
        }
    }

    /// Couleur du perso d'une fenêtre, d'après le nom au début du titre.
    pub fn couleur_de(&self, titre: &str) -> Option<(String, String)> {
        let nom = crate::fenetres::nom_depuis_titre(titre)?;
        let bas = nom.to_lowercase();
        self.persos
            .iter()
            .find(|(n, _)| n.trim().to_lowercase() == bas)
            .map(|(n, c)| (n.clone(), c.clone()))
    }
}

static DEMANDE: Mutex<Option<Reglages>> = Mutex::new(None);

/// « #3b9cff » → (r, g, b).
pub fn rgb(couleur: &str) -> Option<(u8, u8, u8)> {
    let t = couleur.trim().trim_start_matches('#');
    if t.len() != 6 {
        return None;
    }
    let v = u32::from_str_radix(t, 16).ok()?;
    Some(((v >> 16) as u8, (v >> 8) as u8, v as u8))
}

/// Texte noir sur fond clair, blanc sur fond foncé.
pub fn texte_clair_sur(r: u8, g: u8, b: u8) -> bool {
    let lum = 0.299 * r as f64 + 0.587 * g as f64 + 0.114 * b as f64;
    lum < 150.0
}

/// Rectangle de l'onglet du nom dans un cadre de taille l×h (coordonnées du cadre).
/// None : pas d'onglet (position « aucun »).
pub fn place_etiquette(position: &str, l: i32, h: i32, lt: i32, ht: i32) -> Option<(i32, i32, i32, i32)> {
    let lt = lt.min(l);
    let ht = ht.min(h);
    let (x, y) = match position {
        "haut" => ((l - lt) / 2, 0),
        "haut-gauche" => (0, 0),
        "haut-droite" => (l - lt, 0),
        "bas-gauche" => (0, h - ht),
        "bas-droite" => (l - lt, h - ht),
        _ => return None,
    };
    Some((x, y, x + lt, y + ht))
}

/// Applique les réglages (au démarrage et à chaque enregistrement de config.json).
pub fn configurer(c: &Config) {
    let r = Reglages::depuis(c);
    {
        let mut d = DEMANDE.lock().unwrap();
        if d.as_ref() == Some(&r) {
            return;
        }
        *d = Some(r);
    }
    imp::reveiller();
}

pub fn demarrer() {
    imp::demarrer();
}

fn reglages() -> Reglages {
    DEMANDE.lock().unwrap().clone().unwrap_or_default()
}

#[cfg(windows)]
mod imp {
    use super::{place_etiquette, reglages, rgb, texte_clair_sur, Reglages};
    use std::cell::RefCell;
    use std::collections::HashMap;
    use std::ptr;
    use std::sync::atomic::{AtomicIsize, Ordering};
    use windows_sys::Win32::Foundation::{HWND, LPARAM, LRESULT, POINT, RECT, SIZE, WPARAM};
    use windows_sys::Win32::Graphics::Dwm::{DwmGetWindowAttribute, DWMWA_CLOAKED};
    use windows_sys::Win32::Graphics::Gdi::{
        BeginPaint, ClientToScreen, CombineRgn, CreateFontW, CreateRectRgn, CreateRoundRectRgn, CreateSolidBrush,
        DeleteObject, DrawTextW, EndPaint, FillRect, GetDC, GetTextExtentPoint32W, InvalidateRect, ReleaseDC,
        SelectObject, SetBkMode, SetTextColor, SetWindowRgn, CLEARTYPE_QUALITY, DEFAULT_CHARSET, DT_CENTER,
        DT_END_ELLIPSIS, DT_NOPREFIX, DT_SINGLELINE, DT_VCENTER, FW_BOLD, HFONT, PAINTSTRUCT, RGN_DIFF, RGN_OR,
        TRANSPARENT,
    };
    use windows_sys::Win32::System::LibraryLoader::GetModuleHandleW;
    use windows_sys::Win32::UI::Accessibility::{SetWinEventHook, HWINEVENTHOOK};
    use windows_sys::Win32::UI::HiDpi::GetDpiForWindow;
    use windows_sys::Win32::UI::WindowsAndMessaging::{
        CreateWindowExW, DefWindowProcW, DestroyWindow, DispatchMessageW, GetClientRect, GetMessageW, GetWindow,
        GetWindowLongW, IsIconic, IsWindow, IsWindowVisible, PostMessageW, RegisterClassW, SetLayeredWindowAttributes,
        SetTimer, SetWindowPos, ShowWindow, TranslateMessage, CS_HREDRAW, CS_VREDRAW, EVENT_OBJECT_LOCATIONCHANGE,
        EVENT_SYSTEM_FOREGROUND, EVENT_SYSTEM_MINIMIZEEND, EVENT_SYSTEM_MINIMIZESTART, GWL_EXSTYLE, GW_HWNDPREV,
        HTTRANSPARENT, HWND_MESSAGE, HWND_TOP, LWA_ALPHA, MSG, SWP_NOACTIVATE, SWP_NOOWNERZORDER, SWP_NOZORDER,
        SWP_SHOWWINDOW, SW_HIDE, WINEVENT_OUTOFCONTEXT, WINEVENT_SKIPOWNPROCESS, WM_APP, WM_ERASEBKGND,
        WM_NCHITTEST, WM_PAINT, WM_TIMER, WNDCLASSW, WS_EX_LAYERED, WS_EX_NOACTIVATE, WS_EX_TOOLWINDOW,
        WS_EX_TOPMOST, WS_EX_TRANSPARENT, WS_POPUP,
    };

    const CLASSE_CADRE: &str = "KompagnonCadreCouleur";
    const CLASSE_PILOTE: &str = "KompagnonCadresPilote";
    const MESSAGE_REGLAGES: u32 = WM_APP + 7;
    /// Suivi de la position des fenêtres : 25 fois par seconde (en plus des signaux de Windows).
    const PERIODE_MS: u32 = 40;
    /// Toutes les 25 périodes (1 s), on regarde quelles fenêtres Dofus sont ouvertes.
    const TOURS_PAR_RECHERCHE: u32 = 25;
    const OBJID_WINDOW: i32 = 0;

    static PILOTE: AtomicIsize = AtomicIsize::new(0);

    fn large(texte: &str) -> Vec<u16> {
        texte.encode_utf16().chain(std::iter::once(0)).collect()
    }

    /// Ce qu'il faut pour dessiner un cadre (lu pendant WM_PAINT).
    struct Peinture {
        nom: Vec<u16>,
        couleur: u32,
        texte: u32,
        etiquette: Option<RECT>,
        police: HFONT,
    }

    struct Cadre {
        hwnd: HWND,
        nom: String,
        couleur: String,
        /// Position et taille de la zone de jeu suivie (écran) : x, y, l, h.
        place: (i32, i32, i32, i32),
        dpi: u32,
        cache: bool,
    }

    #[derive(Default)]
    struct Suivi {
        cadres: HashMap<isize, Cadre>,
        reglages: Reglages,
        tours: u32,
    }

    thread_local! {
        static SUIVI: RefCell<Suivi> = RefCell::new(Suivi::default());
        static PEINTURES: RefCell<HashMap<isize, Peinture>> = RefCell::new(HashMap::new());
    }

    pub fn reveiller() {
        let p = PILOTE.load(Ordering::Relaxed);
        if p != 0 {
            unsafe {
                PostMessageW(p as HWND, MESSAGE_REGLAGES, 0, 0);
            }
        }
    }

    fn colorref((r, g, b): (u8, u8, u8)) -> u32 {
        r as u32 | (g as u32) << 8 | (b as u32) << 16
    }

    unsafe extern "system" fn procedure_cadre(hwnd: HWND, msg: u32, wparam: WPARAM, lparam: LPARAM) -> LRESULT {
        match msg {
            // Les clics traversent le cadre (en plus du style « transparent »).
            WM_NCHITTEST => HTTRANSPARENT as LRESULT,
            WM_ERASEBKGND => 1,
            WM_PAINT => {
                let mut ps: PAINTSTRUCT = std::mem::zeroed();
                let dc = BeginPaint(hwnd, &mut ps);
                let _ = PEINTURES.try_with(|p| {
                    let Ok(p) = p.try_borrow() else { return };
                    let Some(pt) = p.get(&(hwnd as isize)) else { return };
                    let mut tout: RECT = std::mem::zeroed();
                    GetClientRect(hwnd, &mut tout);
                    // La région de la fenêtre ne laisse visibles que le liseré et l'onglet.
                    let pinceau = CreateSolidBrush(pt.couleur);
                    FillRect(dc, &tout, pinceau);
                    DeleteObject(pinceau);
                    if let Some(mut r) = pt.etiquette {
                        let ancienne = SelectObject(dc, pt.police);
                        SetBkMode(dc, TRANSPARENT as i32);
                        SetTextColor(dc, pt.texte);
                        let mut nom = pt.nom.clone();
                        DrawTextW(
                            dc,
                            nom.as_mut_ptr(),
                            -1,
                            &mut r,
                            DT_CENTER | DT_VCENTER | DT_SINGLELINE | DT_NOPREFIX | DT_END_ELLIPSIS,
                        );
                        SelectObject(dc, ancienne);
                    }
                });
                EndPaint(hwnd, &ps);
                0
            }
            _ => DefWindowProcW(hwnd, msg, wparam, lparam),
        }
    }

    unsafe extern "system" fn procedure_pilote(hwnd: HWND, msg: u32, wparam: WPARAM, lparam: LPARAM) -> LRESULT {
        match msg {
            WM_TIMER => {
                tour(false);
                0
            }
            MESSAGE_REGLAGES => {
                tour(true);
                0
            }
            _ => DefWindowProcW(hwnd, msg, wparam, lparam),
        }
    }

    /// Signaux publics de Windows : une fenêtre passe devant, bouge, se réduit…
    /// Le cadre suit tout de suite au lieu d'attendre le prochain tour.
    unsafe extern "system" fn sur_evenement(
        _hook: HWINEVENTHOOK,
        evenement: u32,
        hwnd: HWND,
        objet: i32,
        _enfant: i32,
        _fil: u32,
        _temps: u32,
    ) {
        if evenement != EVENT_SYSTEM_FOREGROUND && objet != OBJID_WINDOW {
            return;
        }
        let concerne = evenement == EVENT_SYSTEM_FOREGROUND
            || SUIVI.with(|s| s.try_borrow().map(|s| s.cadres.contains_key(&(hwnd as isize))).unwrap_or(false));
        if concerne {
            suivre_seulement();
        }
    }

    pub fn demarrer() {
        if PILOTE.load(Ordering::Relaxed) != 0 {
            return;
        }
        let _ = std::thread::Builder::new().name("cadres-couleur".into()).spawn(|| unsafe {
            let instance = GetModuleHandleW(ptr::null());
            let classe_cadre = large(CLASSE_CADRE);
            let classe_pilote = large(CLASSE_PILOTE);
            let mut wc = WNDCLASSW {
                style: CS_HREDRAW | CS_VREDRAW,
                lpfnWndProc: Some(procedure_cadre),
                cbClsExtra: 0,
                cbWndExtra: 0,
                hInstance: instance,
                hIcon: ptr::null_mut(),
                hCursor: ptr::null_mut(),
                hbrBackground: ptr::null_mut(),
                lpszMenuName: ptr::null(),
                lpszClassName: classe_cadre.as_ptr(),
            };
            RegisterClassW(&wc);
            wc.style = 0;
            wc.lpfnWndProc = Some(procedure_pilote);
            wc.lpszClassName = classe_pilote.as_ptr();
            RegisterClassW(&wc);
            let nom = large("Kompagnon - cadres");
            let pilote = CreateWindowExW(
                0,
                classe_pilote.as_ptr(),
                nom.as_ptr(),
                0,
                0,
                0,
                0,
                0,
                HWND_MESSAGE,
                ptr::null_mut(),
                instance,
                ptr::null(),
            );
            if pilote.is_null() {
                crate::config::journal("Cadres de couleur impossibles (fenêtre pilote non créée).");
                return;
            }
            PILOTE.store(pilote as isize, Ordering::Relaxed);
            SetTimer(pilote, 1, PERIODE_MS, None);
            let drapeaux = WINEVENT_OUTOFCONTEXT | WINEVENT_SKIPOWNPROCESS;
            SetWinEventHook(EVENT_SYSTEM_FOREGROUND, EVENT_SYSTEM_FOREGROUND, ptr::null_mut(), Some(sur_evenement), 0, 0, drapeaux);
            SetWinEventHook(EVENT_SYSTEM_MINIMIZESTART, EVENT_SYSTEM_MINIMIZEEND, ptr::null_mut(), Some(sur_evenement), 0, 0, drapeaux);
            SetWinEventHook(EVENT_OBJECT_LOCATIONCHANGE, EVENT_OBJECT_LOCATIONCHANGE, ptr::null_mut(), Some(sur_evenement), 0, 0, drapeaux);
            tour(true);
            let mut msg: MSG = std::mem::zeroed();
            while GetMessageW(&mut msg, ptr::null_mut(), 0, 0) > 0 {
                TranslateMessage(&msg);
                DispatchMessageW(&msg);
            }
        });
    }

    /// Un tour de suivi ; toutes les secondes (ou après un changement de réglages), on
    /// refait aussi la liste des fenêtres Dofus.
    fn tour(force: bool) {
        let recherche = SUIVI.with(|s| {
            let Ok(mut s) = s.try_borrow_mut() else { return false };
            s.tours += 1;
            if force || s.tours >= TOURS_PAR_RECHERCHE {
                s.tours = 0;
                true
            } else {
                false
            }
        });
        if recherche {
            rechercher();
        }
        suivre_seulement();
    }

    /// Crée ou retire les cadres selon les fenêtres Dofus ouvertes et les réglages.
    fn rechercher() {
        let r = reglages();
        let fenetres = if r.actifs { crate::fenetres::lister() } else { Vec::new() };
        let mut voulus: Vec<(isize, String, String)> = Vec::new();
        for f in &fenetres {
            if let Some((nom, couleur)) = r.couleur_de(&f.titre) {
                if rgb(&couleur).is_some() {
                    voulus.push((f.hwnd, nom, couleur));
                }
            }
        }
        SUIVI.with(|s| {
            let Ok(mut s) = s.try_borrow_mut() else { return };
            let changement_forme = s.reglages.position != r.position || s.reglages.epaisseur != r.epaisseur;
            s.reglages = r.clone();
            // Fenêtres fermées, persos retirés, ou cadres désactivés.
            let partis: Vec<isize> =
                s.cadres.keys().copied().filter(|h| !voulus.iter().any(|(v, _, _)| v == h)).collect();
            for h in partis {
                if let Some(c) = s.cadres.remove(&h) {
                    detruire(&c);
                }
            }
            for (h, nom, couleur) in voulus {
                match s.cadres.get_mut(&h) {
                    Some(c) => {
                        if c.nom != nom || c.couleur != couleur || changement_forme {
                            c.nom = nom;
                            c.couleur = couleur;
                            c.place = (0, 0, 0, 0); // redessiné au prochain suivi
                        }
                    }
                    None => {
                        if let Some(c) = creer(nom, couleur) {
                            s.cadres.insert(h, c);
                        }
                    }
                }
            }
        });
    }

    fn creer(nom: String, couleur: String) -> Option<Cadre> {
        unsafe {
            let classe = large(CLASSE_CADRE);
            let titre = large(&format!("Kompagnon - cadre {nom}"));
            let hwnd = CreateWindowExW(
                WS_EX_LAYERED | WS_EX_TRANSPARENT | WS_EX_TOOLWINDOW | WS_EX_NOACTIVATE,
                classe.as_ptr(),
                titre.as_ptr(),
                WS_POPUP,
                0,
                0,
                0,
                0,
                ptr::null_mut(),
                ptr::null_mut(),
                GetModuleHandleW(ptr::null()),
                ptr::null(),
            );
            if hwnd.is_null() {
                crate::config::journal(&format!("Cadre de couleur impossible pour {nom}."));
                return None;
            }
            SetLayeredWindowAttributes(hwnd, 0, 255, LWA_ALPHA);
            Some(Cadre { hwnd, nom, couleur, place: (0, 0, 0, 0), dpi: 0, cache: true })
        }
    }

    fn detruire(c: &Cadre) {
        let peinture = PEINTURES.with(|p| p.borrow_mut().remove(&(c.hwnd as isize)));
        unsafe {
            DestroyWindow(c.hwnd);
            if let Some(pt) = peinture {
                DeleteObject(pt.police);
            }
        }
    }

    /// La zone de jeu (sans la barre de titre) de la fenêtre, en coordonnées d'écran.
    unsafe fn zone_de_jeu(h: HWND) -> Option<(i32, i32, i32, i32)> {
        let mut r: RECT = std::mem::zeroed();
        if GetClientRect(h, &mut r) == 0 {
            return None;
        }
        let mut p = POINT { x: 0, y: 0 };
        ClientToScreen(h, &mut p);
        Some((p.x, p.y, r.right - r.left, r.bottom - r.top))
    }

    unsafe fn visible(h: HWND) -> bool {
        if IsWindowVisible(h) == 0 || IsIconic(h) != 0 {
            return false;
        }
        // Fenêtre sur un autre bureau virtuel : Windows la dit visible, mais elle est « masquée ».
        let mut masque: u32 = 0;
        let ok = DwmGetWindowAttribute(h, DWMWA_CLOAKED as u32, &mut masque as *mut u32 as *mut _, 4);
        !(ok == 0 && masque != 0)
    }

    unsafe fn au_premier_plan_absolu(h: HWND) -> bool {
        GetWindowLongW(h, GWL_EXSTYLE) as u32 & WS_EX_TOPMOST != 0
    }

    /// Recalcule la forme (liseré + onglet) et la police d'un cadre de taille l×h.
    unsafe fn dessiner(c: &Cadre, l: i32, h: i32, dpi: u32, r: &Reglages) {
        let echelle = dpi.max(96) as f64 / 96.0;
        let ep = ((r.epaisseur as f64 * echelle).round() as i32).max(1);
        let police_nom = large("Segoe UI");
        let police = CreateFontW(
            -((12.0 * echelle).round() as i32),
            0,
            0,
            0,
            FW_BOLD as i32,
            0,
            0,
            0,
            DEFAULT_CHARSET as u32,
            0,
            0,
            CLEARTYPE_QUALITY as u32,
            0,
            police_nom.as_ptr(),
        );
        let nom: Vec<u16> = c.nom.encode_utf16().collect();
        let mut taille = SIZE { cx: 0, cy: 0 };
        let dc = GetDC(c.hwnd);
        let ancienne = SelectObject(dc, police);
        GetTextExtentPoint32W(dc, nom.as_ptr(), nom.len() as i32, &mut taille);
        SelectObject(dc, ancienne);
        ReleaseDC(c.hwnd, dc);
        let marge_x = (8.0 * echelle).round() as i32;
        let marge_y = (2.0 * echelle).round() as i32;
        let etiquette = if nom.is_empty() {
            None
        } else {
            place_etiquette(&r.position, l, h, taille.cx + 2 * marge_x, taille.cy + 2 * marge_y)
        }
        .map(|(a, b, cc, d)| RECT { left: a, top: b, right: cc, bottom: d });

        // Forme : le tour de la fenêtre moins l'intérieur, plus l'onglet du nom.
        let forme = CreateRectRgn(0, 0, l, h);
        let interieur = CreateRectRgn(ep, ep, l - ep, h - ep);
        CombineRgn(forme, forme, interieur, RGN_DIFF);
        DeleteObject(interieur);
        if let Some(e) = etiquette {
            let rayon = (8.0 * echelle).round() as i32;
            let onglet = CreateRoundRectRgn(e.left, e.top, e.right + 1, e.bottom + 1, rayon, rayon);
            CombineRgn(forme, forme, onglet, RGN_OR);
            DeleteObject(onglet);
        }
        SetWindowRgn(c.hwnd, forme, 1); // Windows garde la région (ne pas la supprimer)

        let (rr, gg, bb) = rgb(&c.couleur).unwrap_or((59, 156, 255));
        let texte = if texte_clair_sur(rr, gg, bb) { colorref((255, 255, 255)) } else { colorref((20, 16, 12)) };
        let ancienne = PEINTURES.with(|p| {
            p.borrow_mut().insert(
                c.hwnd as isize,
                Peinture { nom: large(&c.nom), couleur: colorref((rr, gg, bb)), texte, etiquette, police },
            )
        });
        if let Some(a) = ancienne {
            DeleteObject(a.police);
        }
        InvalidateRect(c.hwnd, ptr::null(), 1);
    }

    /// Place chaque cadre exactement sur sa fenêtre Dofus, juste au-dessus d'elle.
    fn suivre_seulement() {
        SUIVI.with(|s| {
            let Ok(mut s) = s.try_borrow_mut() else { return };
            let r = s.reglages.clone();
            let mut fermees: Vec<isize> = Vec::new();
            for (&jeu, c) in s.cadres.iter_mut() {
                unsafe {
                    let hjeu = jeu as HWND;
                    if IsWindow(hjeu) == 0 {
                        fermees.push(jeu);
                        continue;
                    }
                    let zone = if visible(hjeu) { zone_de_jeu(hjeu) } else { None };
                    let Some(zone) = zone.filter(|z| z.2 >= 40 && z.3 >= 40) else {
                        if !c.cache {
                            ShowWindow(c.hwnd, SW_HIDE);
                            c.cache = true;
                        }
                        continue;
                    };
                    let dpi = GetDpiForWindow(hjeu);
                    let taille_changee = zone.2 != c.place.2 || zone.3 != c.place.3 || dpi != c.dpi;
                    if taille_changee {
                        dessiner(c, zone.2, zone.3, dpi, &r);
                        c.dpi = dpi;
                    }
                    let bouge = zone != c.place;
                    // Juste au-dessus du jeu : on se glisse sous la fenêtre qui le précède.
                    let avant = GetWindow(hjeu, GW_HWNDPREV);
                    let bien_range = avant == c.hwnd;
                    if bouge || !bien_range || c.cache {
                        let apres = if avant.is_null()
                            || (au_premier_plan_absolu(avant) && !au_premier_plan_absolu(hjeu))
                        {
                            HWND_TOP
                        } else {
                            avant
                        };
                        let mut drapeaux = SWP_NOACTIVATE | SWP_NOOWNERZORDER | SWP_SHOWWINDOW;
                        if bien_range {
                            drapeaux |= SWP_NOZORDER;
                        }
                        SetWindowPos(c.hwnd, apres, zone.0, zone.1, zone.2, zone.3, drapeaux);
                        c.place = zone;
                        c.cache = false;
                    }
                }
            }
            for h in fermees {
                if let Some(c) = s.cadres.remove(&h) {
                    detruire(&c);
                }
            }
        });
    }
}

#[cfg(not(windows))]
mod imp {
    pub fn reveiller() {}
    pub fn demarrer() {}
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn couleur_du_perso_selon_le_titre() {
        let r = Reglages {
            actifs: true,
            persos: vec![("Cra".into(), "#3b9cff".into()), ("Bella-Phone".into(), "#ffd23f".into())],
            position: "haut".into(),
            epaisseur: 3,
        };
        assert_eq!(r.couleur_de("cra - Crâ - 3.4.1 - Release"), Some(("Cra".into(), "#3b9cff".into())));
        assert_eq!(r.couleur_de("Bella-Phone - Eniripsa - 3.4.1 - Release").unwrap().1, "#ffd23f");
        assert_eq!(r.couleur_de("Inconnu - Iop - 3.4.1 - Release"), None);
        assert_eq!(r.couleur_de("Dofus 3.4.1 - Release"), None);
    }

    #[test]
    fn couleurs_et_texte_lisible() {
        assert_eq!(rgb("#3b9cff"), Some((0x3b, 0x9c, 0xff)));
        assert_eq!(rgb("rouge"), None);
        assert!(!texte_clair_sur(0xff, 0xd2, 0x3f), "jaune : texte foncé");
        assert!(texte_clair_sur(0x3b, 0x5c, 0xc0), "bleu foncé : texte blanc");
    }

    #[test]
    fn place_de_l_onglet() {
        assert_eq!(place_etiquette("haut", 1000, 600, 100, 20), Some((450, 0, 550, 20)));
        assert_eq!(place_etiquette("haut-droite", 1000, 600, 100, 20), Some((900, 0, 1000, 20)));
        assert_eq!(place_etiquette("bas-gauche", 1000, 600, 100, 20), Some((0, 580, 100, 600)));
        assert_eq!(place_etiquette("aucun", 1000, 600, 100, 20), None);
        // Onglet plus large que la fenêtre : il ne déborde pas.
        assert_eq!(place_etiquette("haut", 80, 600, 100, 20), Some((0, 0, 80, 20)));
    }
}
