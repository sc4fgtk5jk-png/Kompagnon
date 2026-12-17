//! Tout ce qui touche à Windows : liste des fenêtres de jeu, mise au premier plan,
//! presse-papier, ouverture d'un lien, écoute des clignotements de fenêtres.
//!
//! Règle de sécurité du projet : on ne lit jamais le jeu (ni mémoire, ni réseau) et on
//! ne lui envoie ni clic ni touche. On se contente de lister les fenêtres de Windows et de
//! choisir laquelle passe devant, exactement comme Alt+Tab. Les clignotements sont un
//! signal public de Windows (le même qui fait clignoter la barre des tâches).

use serde::Serialize;
use std::sync::atomic::{AtomicIsize, Ordering};

#[derive(Serialize, Clone, Debug, PartialEq)]
pub struct FenetreDofus {
    /// Identifiant Windows de la fenêtre (change à chaque lancement du jeu).
    pub hwnd: isize,
    /// Titre de la fenêtre, par exemple « MonCra - Crâ - 3.x - Release ».
    pub titre: String,
    /// « Dofus », « Dofus Retro » ou « Wakfu ».
    pub jeu: String,
}

/// Le titre d'une fenêtre de jeu commence par le nom du perso : « MonCra - Crâ - 3.x - Release ».
/// Les fenêtres sans perso (écran de connexion, lanceur) sont ignorées.
pub fn nom_depuis_titre(titre: &str) -> Option<String> {
    let (debut, _) = titre.trim().split_once(" - ")?;
    let nom = debut.trim();
    if nom.is_empty() {
        return None;
    }
    let bas = nom.to_lowercase();
    let sans_perso = ["dofus", "dofus retro", "wakfu", "ankama launcher", "ankama"];
    if sans_perso.contains(&bas.as_str()) {
        return None;
    }
    // « Dofus 3.4.1 - … » : écran de connexion d'une version donnée.
    if (bas.starts_with("dofus ") || bas.starts_with("wakfu ")) && bas.chars().any(|c| c.is_ascii_digit()) {
        return None;
    }
    Some(nom.to_string())
}

/// Mode test (pour vérifier l'appli sans le jeu) : ORGANISEUR_FENETRES_TEST="Cra,Eni,Enu"
/// fait apparaître de fausses fenêtres Dofus portant ces noms.
fn fenetres_de_test() -> Option<Vec<FenetreDofus>> {
    let liste = std::env::var("ORGANISEUR_FENETRES_TEST").ok()?;
    Some(
        liste
            .split(',')
            .map(str::trim)
            .filter(|n| !n.is_empty())
            .enumerate()
            .map(|(i, nom)| FenetreDofus {
                hwnd: 1000 + i as isize,
                titre: format!("{nom} - Crâ - 3.4.1 - Release"),
                jeu: "Dofus".into(),
            })
            .collect(),
    )
}

static DEVANT_TEST: AtomicIsize = AtomicIsize::new(0);

pub fn lister() -> Vec<FenetreDofus> {
    if let Some(test) = fenetres_de_test() {
        return test;
    }
    imp::lister()
}

/// Décrit une fenêtre précise si c'est une fenêtre de jeu.
pub fn decrire(hwnd: isize) -> Option<FenetreDofus> {
    if let Some(test) = fenetres_de_test() {
        return test.into_iter().find(|f| f.hwnd == hwnd);
    }
    imp::decrire(hwnd)
}

pub fn fenetre_devant() -> Option<isize> {
    if fenetres_de_test().is_some() {
        let h = DEVANT_TEST.load(Ordering::Relaxed);
        return if h == 0 { None } else { Some(h) };
    }
    imp::fenetre_devant()
}

/// Met la fenêtre au premier plan. Aucune touche ni aucun clic n'est envoyé.
pub fn activer(hwnd: isize) -> Result<(), String> {
    if fenetres_de_test().is_some() {
        DEVANT_TEST.store(hwnd, Ordering::Relaxed);
        return Ok(());
    }
    imp::activer(hwnd)
}

/// Ce que l'écoute de Windows signale à l'appli.
#[cfg_attr(not(windows), allow(dead_code))]
pub struct Rappels {
    /// Une fenêtre clignote (début de tour dans Dofus, si l'option est activée).
    pub flash: Box<dyn Fn(isize) + Send + Sync>,
    /// Une fenêtre passe au premier plan (clic, Alt+Tab, raccourci…).
    pub activation: Box<dyn Fn(isize) + Send + Sync>,
    /// Une 2e copie de Kompagnon vient d'être lancée : la première doit se montrer.
    pub reveil: Box<dyn Fn() + Send + Sync>,
}

pub use imp::{autre_instance_reveillee, ecouter, instance_en_cours, ouvrir};

/// Dernier texte copié par Kompagnon lui-même (la position auto ne le prend pas pour
/// une position du joueur).
static DERNIERE_COPIE: std::sync::Mutex<String> = std::sync::Mutex::new(String::new());

/// Copie un texte dans le presse-papier de Windows.
pub fn copier_texte(texte: &str) -> Result<(), String> {
    *DERNIERE_COPIE.lock().unwrap() = texte.trim().to_string();
    imp::copier_texte(texte)
}

pub fn copie_par_kompagnon(texte: &str) -> bool {
    *DERNIERE_COPIE.lock().unwrap() == texte.trim()
}

#[cfg(windows)]
mod imp {
    use super::FenetreDofus;
    use std::ptr;
    use std::sync::atomic::{AtomicIsize, AtomicU32, Ordering};
    use std::sync::OnceLock;
    use windows_sys::Win32::Foundation::{CloseHandle, GlobalFree, BOOL, HWND, LPARAM, LRESULT, TRUE, WPARAM};
    use windows_sys::Win32::System::DataExchange::{CloseClipboard, EmptyClipboard, OpenClipboard, SetClipboardData};
    use windows_sys::Win32::System::LibraryLoader::GetModuleHandleW;
    use windows_sys::Win32::System::Memory::{GlobalAlloc, GlobalLock, GlobalUnlock, GMEM_MOVEABLE};
    use windows_sys::Win32::System::Threading::{
        AttachThreadInput, GetCurrentThreadId, OpenProcess, QueryFullProcessImageNameW, PROCESS_NAME_WIN32,
        PROCESS_QUERY_LIMITED_INFORMATION,
    };
    use windows_sys::Win32::UI::Shell::ShellExecuteW;
    use windows_sys::Win32::UI::WindowsAndMessaging::{
        BringWindowToTop, CreateWindowExW, DefWindowProcW, DispatchMessageW, EnumWindows, FindWindowW,
        GetForegroundWindow, GetMessageW, GetWindowTextLengthW, GetWindowTextW, GetWindowThreadProcessId, IsIconic,
        IsWindow, IsWindowVisible, PostMessageW, RegisterClassW, RegisterShellHookWindow, RegisterWindowMessageW,
        SetForegroundWindow, ShowWindow, TranslateMessage, MSG, SW_RESTORE, SW_SHOWNORMAL, WM_APP, WNDCLASSW,
    };

    /// Nom de la petite fenêtre invisible qui écoute Windows (et sert à repérer une 2e instance).
    const CLASSE_ECOUTE: &str = "OrganiseurDofusEcouteSHELLHOOK";
    /// Message envoyé par une 2e instance : « montre-toi ».
    const MESSAGE_REVEIL: u32 = WM_APP + 1;
    /// HSHELL_REDRAW avec le bit « clignote » : une fenêtre demande l'attention.
    const HSHELL_FLASH: usize = 0x8006;
    /// Une autre fenêtre passe au premier plan.
    const HSHELL_WINDOWACTIVATED: usize = 4;
    const HSHELL_RUDEAPPACTIVATED: usize = 0x8004;
    const CF_UNICODETEXT: u32 = 13;

    fn large(texte: &str) -> Vec<u16> {
        texte.encode_utf16().chain(std::iter::once(0)).collect()
    }

    /// Reconnaît le jeu d'après le nom du programme (Dofus.exe, Dofus Retro.exe, Wakfu.exe).
    fn jeu_de_la_fenetre(hwnd: HWND) -> Option<String> {
        unsafe {
            let mut pid = 0u32;
            GetWindowThreadProcessId(hwnd, &mut pid);
            if pid == 0 {
                return None;
            }
            let processus = OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION, 0, pid);
            if processus.is_null() {
                return None;
            }
            let mut tampon = [0u16; 1024];
            let mut longueur = tampon.len() as u32;
            let ok = QueryFullProcessImageNameW(processus, PROCESS_NAME_WIN32, tampon.as_mut_ptr(), &mut longueur);
            CloseHandle(processus);
            if ok == 0 {
                return None;
            }
            let chemin = String::from_utf16_lossy(&tampon[..longueur as usize]);
            let exe = chemin.rsplit(['\\', '/']).next()?.to_lowercase();
            let jeu = if exe.contains("dofus") && exe.contains("retro") {
                "Dofus Retro"
            } else if exe.contains("dofus") {
                "Dofus"
            } else if exe.contains("wakfu") {
                "Wakfu"
            } else {
                return None;
            };
            Some(jeu.to_string())
        }
    }

    fn titre(hwnd: HWND) -> Option<String> {
        unsafe {
            let taille = GetWindowTextLengthW(hwnd);
            if taille <= 0 {
                return None;
            }
            let mut tampon = vec![0u16; taille as usize + 1];
            let lu = GetWindowTextW(hwnd, tampon.as_mut_ptr(), tampon.len() as i32);
            Some(String::from_utf16_lossy(&tampon[..lu.max(0) as usize]))
        }
    }

    pub fn decrire(hwnd: isize) -> Option<FenetreDofus> {
        let h = hwnd as HWND;
        unsafe {
            if IsWindow(h) == 0 {
                return None;
            }
        }
        let titre = titre(h)?;
        let jeu = jeu_de_la_fenetre(h)?;
        Some(FenetreDofus { hwnd, titre, jeu })
    }

    unsafe extern "system" fn pour_chaque_fenetre(hwnd: HWND, lparam: LPARAM) -> BOOL {
        let liste = &mut *(lparam as *mut Vec<FenetreDofus>);
        if IsWindowVisible(hwnd) == 0 {
            return TRUE;
        }
        if let Some(t) = titre(hwnd) {
            if let Some(jeu) = jeu_de_la_fenetre(hwnd) {
                liste.push(FenetreDofus { hwnd: hwnd as isize, titre: t, jeu });
            }
        }
        TRUE
    }

    pub fn lister() -> Vec<FenetreDofus> {
        let mut liste: Vec<FenetreDofus> = Vec::new();
        unsafe {
            EnumWindows(Some(pour_chaque_fenetre), &mut liste as *mut _ as LPARAM);
        }
        liste
    }

    pub fn fenetre_devant() -> Option<isize> {
        let h = unsafe { GetForegroundWindow() };
        if h.is_null() {
            None
        } else {
            Some(h as isize)
        }
    }

    pub fn activer(hwnd: isize) -> Result<(), String> {
        let hwnd = hwnd as HWND;
        unsafe {
            if IsWindow(hwnd) == 0 {
                return Err("Cette fenêtre n'existe plus (le jeu a été fermé ?)".into());
            }
            if IsIconic(hwnd) != 0 {
                ShowWindow(hwnd, SW_RESTORE);
            }
            if SetForegroundWindow(hwnd) != 0 {
                return Ok(());
            }
            // Plan B : Windows refuse parfois le changement de premier plan.
            // On rattache brièvement notre fil à celui de la fenêtre active.
            let devant = GetForegroundWindow();
            let fil_devant = GetWindowThreadProcessId(devant, ptr::null_mut());
            let notre_fil = GetCurrentThreadId();
            AttachThreadInput(notre_fil, fil_devant, TRUE);
            BringWindowToTop(hwnd);
            let ok = SetForegroundWindow(hwnd);
            AttachThreadInput(notre_fil, fil_devant, 0);
            if ok != 0 {
                Ok(())
            } else {
                Err("Windows a refusé de passer cette fenêtre devant".into())
            }
        }
    }

    // ---------- Presse-papier ----------

    /// Fenêtre d'écoute, utilisée aussi comme propriétaire du presse-papier.
    static FENETRE_ECOUTE: AtomicIsize = AtomicIsize::new(0);

    pub fn copier_texte(texte: &str) -> Result<(), String> {
        let utf16: Vec<u16> = texte.encode_utf16().chain(std::iter::once(0)).collect();
        unsafe {
            let proprietaire = FENETRE_ECOUTE.load(Ordering::Relaxed) as HWND;
            // Une autre appli peut garder le presse-papier ouvert un court instant.
            let mut ouvert = false;
            for _ in 0..10 {
                if OpenClipboard(proprietaire) != 0 {
                    ouvert = true;
                    break;
                }
                std::thread::sleep(std::time::Duration::from_millis(25));
            }
            if !ouvert {
                return Err("Copie impossible : le presse-papier est occupé, réessaie.".into());
            }
            EmptyClipboard();
            let memoire = GlobalAlloc(GMEM_MOVEABLE, utf16.len() * 2);
            if memoire.is_null() {
                CloseClipboard();
                return Err("Copie impossible : mémoire insuffisante.".into());
            }
            let p = GlobalLock(memoire) as *mut u16;
            if p.is_null() {
                GlobalFree(memoire);
                CloseClipboard();
                return Err("Copie impossible.".into());
            }
            ptr::copy_nonoverlapping(utf16.as_ptr(), p, utf16.len());
            GlobalUnlock(memoire);
            if SetClipboardData(CF_UNICODETEXT, memoire).is_null() {
                GlobalFree(memoire);
                CloseClipboard();
                return Err("Copie impossible : Windows a refusé.".into());
            }
            CloseClipboard();
        }
        Ok(())
    }

    /// Ouvre un lien dans le navigateur, ou un dossier dans l'Explorateur.
    pub fn ouvrir(cible: &str) -> Result<(), String> {
        let operation = large("open");
        let fichier = large(cible);
        let r = unsafe {
            ShellExecuteW(ptr::null_mut(), operation.as_ptr(), fichier.as_ptr(), ptr::null(), ptr::null(), SW_SHOWNORMAL)
        };
        if r as isize > 32 {
            Ok(())
        } else {
            Err(format!("Windows a répondu le code {}", r as isize))
        }
    }

    // ---------- Écoute des clignotements ----------

    use super::Rappels;
    static RAPPELS: OnceLock<Rappels> = OnceLock::new();
    static MESSAGE_SHELLHOOK: AtomicU32 = AtomicU32::new(0);

    unsafe extern "system" fn procedure(hwnd: HWND, msg: u32, wparam: WPARAM, lparam: LPARAM) -> LRESULT {
        let shell = MESSAGE_SHELLHOOK.load(Ordering::Relaxed);
        if shell != 0 && msg == shell {
            if let Some(r) = RAPPELS.get() {
                match wparam {
                    HSHELL_FLASH => (r.flash)(lparam),
                    HSHELL_WINDOWACTIVATED | HSHELL_RUDEAPPACTIVATED => (r.activation)(lparam),
                    _ => {}
                }
            }
            return 0;
        }
        if msg == MESSAGE_REVEIL {
            if let Some(r) = RAPPELS.get() {
                (r.reveil)();
            }
            return 0;
        }
        DefWindowProcW(hwnd, msg, wparam, lparam)
    }

    /// Démarre l'écoute des signaux publics de Windows (clignotements, changement de
    /// fenêtre au premier plan) et des demandes d'une 2e copie de Kompagnon.
    pub fn ecouter(rappels: Rappels) {
        if RAPPELS.set(rappels).is_err() {
            return; // déjà démarrée
        }
        let _ = std::thread::Builder::new().name("ecoute-clignotements".into()).spawn(|| unsafe {
            let instance = GetModuleHandleW(ptr::null());
            let classe = large(CLASSE_ECOUTE);
            let nom = large("Kompagnon - écoute");
            let wc = WNDCLASSW {
                style: 0,
                lpfnWndProc: Some(procedure),
                cbClsExtra: 0,
                cbWndExtra: 0,
                hInstance: instance,
                hIcon: ptr::null_mut(),
                hCursor: ptr::null_mut(),
                hbrBackground: ptr::null_mut(),
                lpszMenuName: ptr::null(),
                lpszClassName: classe.as_ptr(),
            };
            RegisterClassW(&wc);
            // Fenêtre de premier niveau jamais affichée (une fenêtre « message » ne reçoit pas
            // les notifications du shell).
            let hwnd = CreateWindowExW(
                0,
                classe.as_ptr(),
                nom.as_ptr(),
                0,
                0,
                0,
                0,
                0,
                ptr::null_mut(),
                ptr::null_mut(),
                instance,
                ptr::null(),
            );
            if hwnd.is_null() {
                crate::config::journal("Écoute des clignotements impossible (fenêtre non créée).");
                return;
            }
            FENETRE_ECOUTE.store(hwnd as isize, Ordering::Relaxed);
            let nom_message = large("SHELLHOOK");
            MESSAGE_SHELLHOOK.store(RegisterWindowMessageW(nom_message.as_ptr()), Ordering::Relaxed);
            if RegisterShellHookWindow(hwnd) == 0 {
                crate::config::journal("Windows refuse l'écoute des clignotements : l'ordre de combat ne sera pas appris.");
            }
            let mut msg: MSG = std::mem::zeroed();
            while GetMessageW(&mut msg, ptr::null_mut(), 0, 0) > 0 {
                TranslateMessage(&msg);
                DispatchMessageW(&msg);
            }
        });
    }

    /// Si Kompagnon tourne déjà, on lui demande de se montrer et on renvoie true.
    /// Vrai si une autre instance de Kompagnon tourne (sans la réveiller).
    pub fn instance_en_cours() -> bool {
        let classe = large(CLASSE_ECOUTE);
        unsafe { !FindWindowW(classe.as_ptr(), ptr::null()).is_null() }
    }

    pub fn autre_instance_reveillee() -> bool {
        let classe = large(CLASSE_ECOUTE);
        unsafe {
            let h = FindWindowW(classe.as_ptr(), ptr::null());
            if h.is_null() {
                return false;
            }
            PostMessageW(h, MESSAGE_REVEIL, 0, 0);
        }
        true
    }
}

/// Hors Windows : l'appli s'ouvre (utile pour les tests), mais ne trouve aucune fenêtre.
#[cfg(not(windows))]
mod imp {
    use super::FenetreDofus;

    pub fn lister() -> Vec<FenetreDofus> {
        Vec::new()
    }
    pub fn decrire(_hwnd: isize) -> Option<FenetreDofus> {
        None
    }
    pub fn fenetre_devant() -> Option<isize> {
        None
    }
    pub fn activer(_hwnd: isize) -> Result<(), String> {
        Err("Kompagnon fonctionne uniquement sous Windows".into())
    }
    pub fn copier_texte(_texte: &str) -> Result<(), String> {
        Err("Copie impossible : presse-papier disponible uniquement sous Windows".into())
    }
    pub fn instance_en_cours() -> bool {
        false
    }
    pub fn ouvrir(_cible: &str) -> Result<(), String> {
        Err("ouverture disponible uniquement sous Windows".into())
    }
    pub fn ecouter(_rappels: super::Rappels) {}
    pub fn autre_instance_reveillee() -> bool {
        false
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn nom_du_perso_depuis_le_titre() {
        assert_eq!(nom_depuis_titre("Cramoisi - Crâ - 3.4.1 - Release").as_deref(), Some("Cramoisi"));
        assert_eq!(nom_depuis_titre("Bella-Phone - Eniripsa - 3.4.1 - Release").as_deref(), Some("Bella-Phone"));
        assert_eq!(nom_depuis_titre("Monperso - Dofus Retro v1.45.2").as_deref(), Some("Monperso"));
        assert_eq!(nom_depuis_titre("Dofus"), None);
        assert_eq!(nom_depuis_titre("Dofus - 3.4.1 - Release"), None);
        assert_eq!(nom_depuis_titre("Dofus 3.4.1.12 - Release"), None);
        assert_eq!(nom_depuis_titre("Ankama Launcher"), None);
        assert_eq!(nom_depuis_titre("  - Crâ"), None);
    }
}
