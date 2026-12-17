//! « Son seulement sur le perso actif » : quand une fenêtre de jeu passe devant, les autres
//! fenêtres de jeu sont coupées dans le mélangeur de volume de Windows, et celle de devant
//! retrouve le son.
//!
//! Règle de sécurité du projet respectée : on ne touche pas au jeu. On fait exactement ce
//! que ferait Kevin dans « Mélangeur de volume » (clic droit sur le haut-parleur) en cochant
//! « muet » sur une application : c'est Windows qui coupe le son, le jeu n'en sait rien.
//!
//! Tout le travail audio (COM / Core Audio) se fait sur un seul fil dédié, qui reçoit des
//! ordres par un canal : l'écoute des fenêtres et l'interface ne sont jamais bloquées.
//!
//! Le son suit la fenêtre RÉELLEMENT au premier plan : en plus des signaux de Windows, le fil
//! regarde quelle fenêtre est devant toutes les 250 ms. Ainsi, même si un changement de
//! fenêtre échappe aux signaux (raccourci d'un autre logiciel, refus de Windows…), le son ne
//! reste jamais bloqué sur un ancien perso.

use std::collections::{HashMap, HashSet};
use std::sync::atomic::{AtomicBool, AtomicIsize, Ordering};
use std::sync::mpsc::{self, Sender};
use std::sync::{Mutex, OnceLock};
use std::time::{Duration, Instant};

/// Fonction activée ou non (réglage « son_perso_actif »).
static ACTIVE: AtomicBool = AtomicBool::new(false);
/// Dernière fenêtre de jeu passée devant (même quand la fonction est coupée).
static DERNIERE: AtomicIsize = AtomicIsize::new(0);
static CANAL: OnceLock<Mutex<Sender<Ordre>>> = OnceLock::new();

/// Toutes les 8 s, on réapplique (un jeu lancé après coup, une session audio recréée…).
const REVERIFICATION: Duration = Duration::from_secs(8);
/// Fréquence à laquelle on regarde quelle fenêtre est devant (très léger : un appel Windows).
const SURVEILLANCE_DEVANT: Duration = Duration::from_millis(250);

enum Ordre {
    /// Ce processus de jeu passe devant : lui seul garde le son.
    Devant(u32),
    /// Tout le monde retrouve le son (fonction coupée).
    RemettreTout,
    /// Fermeture de Kompagnon : on rend le son à tous puis on prévient.
    Fin(Sender<()>),
}

fn envoyer(ordre: Ordre) {
    if let Some(c) = CANAL.get() {
        let _ = c.lock().unwrap().send(ordre);
    }
}

/// Démarre le fil audio. À appeler une fois au lancement.
pub fn demarrer(active: bool) {
    ACTIVE.store(active, Ordering::Relaxed);
    let (tx, rx) = mpsc::channel::<Ordre>();
    if CANAL.set(Mutex::new(tx)).is_err() {
        return;
    }
    let _ = std::thread::Builder::new().name("son-perso-actif".into()).spawn(move || {
        imp::initialiser();
        let mut cible: Option<u32> = None;
        let mut dernier_devant: isize = 0;
        let mut derniere_application = Instant::now();
        loop {
            match rx.recv_timeout(SURVEILLANCE_DEVANT) {
                Ok(Ordre::Devant(pid)) => {
                    if ACTIVE.load(Ordering::Relaxed) {
                        changer_cible(&mut cible, pid);
                        imp::appliquer(cible);
                        derniere_application = Instant::now();
                    }
                }
                Ok(Ordre::RemettreTout) => {
                    cible = None;
                    dernier_devant = 0;
                    imp::appliquer(None);
                }
                Ok(Ordre::Fin(ack)) => {
                    if cible.is_some() || ACTIVE.load(Ordering::Relaxed) {
                        imp::appliquer(None);
                    }
                    let _ = ack.send(());
                    return;
                }
                Err(mpsc::RecvTimeoutError::Timeout) => {
                    if !ACTIVE.load(Ordering::Relaxed) {
                        continue;
                    }
                    // Le son suit la fenêtre vraiment devant, quoi qu'aient dit les signaux.
                    let devant = crate::fenetres::fenetre_devant().unwrap_or(0);
                    if devant != 0 && devant != dernier_devant {
                        dernier_devant = devant;
                        if crate::fenetres::decrire(devant).is_some() {
                            DERNIERE.store(devant, Ordering::Relaxed);
                            if let Some(pid) = imp::processus_de(devant) {
                                if cible != Some(pid) {
                                    changer_cible(&mut cible, pid);
                                    imp::appliquer(cible);
                                    derniere_application = Instant::now();
                                    continue;
                                }
                            }
                        }
                    }
                    if cible.is_some() && derniere_application.elapsed() >= REVERIFICATION {
                        imp::appliquer(cible);
                        derniere_application = Instant::now();
                    }
                }
                Err(mpsc::RecvTimeoutError::Disconnected) => return,
            }
        }
    });
    if !active {
        // Si Kompagnon s'était arrêté brutalement avec des fenêtres coupées, on les rallume.
        envoyer(Ordre::RemettreTout);
    }
}

/// Active ou coupe la fonction (coupée = tout le monde retrouve le son).
pub fn regler(active: bool) {
    let avant = ACTIVE.swap(active, Ordering::Relaxed);
    if avant && !active {
        envoyer(Ordre::RemettreTout);
    } else if !avant && active {
        let h = DERNIERE.load(Ordering::Relaxed);
        if h != 0 {
            fenetre_devant(h);
        }
    }
}

/// Une fenêtre passe au premier plan. Si c'est une fenêtre de jeu, elle seule garde le son.
/// Une autre fenêtre (Kompagnon, navigateur…) ne change rien : le dernier perso reste audible.
pub fn fenetre_devant(hwnd: isize) {
    if crate::fenetres::decrire(hwnd).is_none() {
        return;
    }
    DERNIERE.store(hwnd, Ordering::Relaxed);
    if !ACTIVE.load(Ordering::Relaxed) {
        return;
    }
    if let Some(pid) = imp::processus_de(hwnd) {
        envoyer(Ordre::Devant(pid));
    }
}

/// Note le nouveau perso qui garde le son (et l'écrit dans le journal s'il change).
fn changer_cible(cible: &mut Option<u32>, pid: u32) {
    if *cible != Some(pid) {
        let titre = crate::fenetres::lister()
            .into_iter()
            .find(|f| imp::processus_de(f.hwnd) == Some(pid))
            .map(|f| f.titre)
            .unwrap_or_default();
        crate::config::journal(&format!("Son par perso : le son passe sur « {titre} » (processus {pid})"));
    }
    *cible = Some(pid);
}

/// Retrouve la fenêtre de jeu à qui appartient une session audio. La session peut venir du
/// processus de la fenêtre lui-même, ou d'un sous-processus du jeu (certains jeux jouent le
/// son dans un processus à part) : on remonte alors la parenté, mais seulement à travers des
/// programmes du jeu (`est_jeu`), pour ne jamais couper une autre application par erreur.
#[cfg_attr(not(windows), allow(dead_code))]
fn proprietaire(
    pid: u32,
    jeux: &HashSet<u32>,
    parents: &HashMap<u32, u32>,
    est_jeu: &dyn Fn(u32) -> bool,
) -> Option<u32> {
    let mut p = pid;
    for _ in 0..8 {
        if jeux.contains(&p) {
            return Some(p);
        }
        if !est_jeu(p) {
            return None;
        }
        match parents.get(&p) {
            Some(&parent) if parent != 0 && parent != p => p = parent,
            _ => return None,
        }
    }
    None
}

/// Une session audio appartenant à la fenêtre `proprio` doit-elle être coupée ?
#[cfg_attr(not(windows), allow(dead_code))]
fn doit_couper(cible: Option<u32>, proprio: u32) -> bool {
    matches!(cible, Some(c) if c != proprio)
}

/// À la fermeture : rend le son à toutes les fenêtres de jeu (attend au plus 2 s).
pub fn arreter() {
    let (tx, rx) = mpsc::channel();
    envoyer(Ordre::Fin(tx));
    let _ = rx.recv_timeout(Duration::from_secs(2));
}

#[cfg(windows)]
mod imp {
    use std::collections::{HashMap, HashSet};
    use windows::core::Interface;
    use windows::Win32::Foundation::HWND;
    use windows::Win32::Media::Audio::{
        eRender, IAudioSessionControl2, IAudioSessionManager2, IMMDeviceEnumerator, ISimpleAudioVolume,
        MMDeviceEnumerator, DEVICE_STATE_ACTIVE,
    };
    use windows::Win32::Foundation::CloseHandle;
    use windows::Win32::System::Com::{CoCreateInstance, CoInitializeEx, CLSCTX_ALL, COINIT_MULTITHREADED};
    use windows::Win32::System::Diagnostics::ToolHelp::{
        CreateToolhelp32Snapshot, Process32FirstW, Process32NextW, PROCESSENTRY32W, TH32CS_SNAPPROCESS,
    };
    use windows::Win32::UI::WindowsAndMessaging::GetWindowThreadProcessId;

    pub fn initialiser() {
        unsafe {
            let _ = CoInitializeEx(None, COINIT_MULTITHREADED);
        }
    }

    pub fn processus_de(hwnd: isize) -> Option<u32> {
        let mut pid = 0u32;
        unsafe {
            GetWindowThreadProcessId(HWND(hwnd as *mut _), Some(&mut pid));
        }
        (pid != 0).then_some(pid)
    }

    /// Processus qui possèdent une fenêtre de jeu ouverte. On ne touche qu'à eux : jamais aux
    /// autres applications (musique, Discord…), ni aux sessions audio sans fenêtre de jeu.
    fn processus_de_jeu() -> HashSet<u32> {
        crate::fenetres::lister().iter().filter_map(|f| processus_de(f.hwnd)).collect()
    }

    /// Tous les processus en cours : parent de chacun, et ceux qui sont des programmes du jeu.
    fn processus_en_cours() -> (HashMap<u32, u32>, HashSet<u32>) {
        let mut parents = HashMap::new();
        let mut du_jeu = HashSet::new();
        unsafe {
            let Ok(cliche) = CreateToolhelp32Snapshot(TH32CS_SNAPPROCESS, 0) else { return (parents, du_jeu) };
            let mut e = PROCESSENTRY32W { dwSize: std::mem::size_of::<PROCESSENTRY32W>() as u32, ..Default::default() };
            let mut ok = Process32FirstW(cliche, &mut e).is_ok();
            while ok {
                parents.insert(e.th32ProcessID, e.th32ParentProcessID);
                let fin = e.szExeFile.iter().position(|&c| c == 0).unwrap_or(e.szExeFile.len());
                let exe = String::from_utf16_lossy(&e.szExeFile[..fin]).to_lowercase();
                if exe.contains("dofus") || exe.contains("wakfu") {
                    du_jeu.insert(e.th32ProcessID);
                }
                ok = Process32NextW(cliche, &mut e).is_ok();
            }
            let _ = CloseHandle(cliche);
        }
        (parents, du_jeu)
    }

    /// `cible` = processus qui garde le son ; None = tous les jeux retrouvent le son.
    pub fn appliquer(cible: Option<u32>) {
        let jeux = processus_de_jeu();
        if jeux.is_empty() {
            return;
        }
        if let Err(e) = unsafe { appliquer_com(cible, &jeux) } {
            crate::config::journal(&format!("Son par perso : réglage du volume impossible ({e})"));
        }
    }

    unsafe fn appliquer_com(cible: Option<u32>, jeux: &HashSet<u32>) -> windows::core::Result<()> {
        let (parents, du_jeu) = processus_en_cours();
        let est_jeu = |p: u32| du_jeu.contains(&p);
        let enumerateur: IMMDeviceEnumerator = CoCreateInstance(&MMDeviceEnumerator, None, CLSCTX_ALL)?;
        let appareils = enumerateur.EnumAudioEndpoints(eRender, DEVICE_STATE_ACTIVE)?;
        for i in 0..appareils.GetCount()? {
            let Ok(appareil) = appareils.Item(i) else { continue };
            let Ok(gestionnaire) = appareil.Activate::<IAudioSessionManager2>(CLSCTX_ALL, None) else { continue };
            let Ok(sessions) = gestionnaire.GetSessionEnumerator() else { continue };
            for j in 0..sessions.GetCount().unwrap_or(0) {
                let Ok(session) = sessions.GetSession(j) else { continue };
                let Ok(session2) = session.cast::<IAudioSessionControl2>() else { continue };
                let Ok(pid) = session2.GetProcessId() else { continue };
                let Some(proprio) = super::proprietaire(pid, jeux, &parents, &est_jeu) else { continue };
                let Ok(volume) = session.cast::<ISimpleAudioVolume>() else { continue };
                let muet = super::doit_couper(cible, proprio);
                let deja = volume.GetMute().map(|b| b.as_bool()).unwrap_or(!muet);
                if deja != muet {
                    let _ = volume.SetMute(muet, std::ptr::null());
                }
            }
        }
        Ok(())
    }
}

#[cfg(not(windows))]
mod imp {
    pub fn initialiser() {}
    pub fn processus_de(_hwnd: isize) -> Option<u32> {
        None
    }
    pub fn appliquer(_cible: Option<u32>) {}
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn seule_la_fenetre_devant_garde_le_son() {
        assert!(!doit_couper(Some(10), 10));
        assert!(doit_couper(Some(10), 20));
        assert!(!doit_couper(None, 20), "fonction coupée : tout le monde entend");
    }

    #[test]
    fn session_du_processus_de_la_fenetre() {
        let jeux: HashSet<u32> = [10, 20, 30].into();
        let parents = HashMap::new();
        let jamais = |_: u32| false;
        assert_eq!(proprietaire(20, &jeux, &parents, &jamais), Some(20));
        assert_eq!(proprietaire(99, &jeux, &parents, &jamais), None);
    }

    #[test]
    fn session_d_un_sous_processus_du_jeu() {
        // 21 = sous-processus audio de la fenêtre 20, 22 = petit-enfant.
        let jeux: HashSet<u32> = [10, 20].into();
        let parents: HashMap<u32, u32> = [(21, 20), (22, 21), (20, 4), (50, 20)].into();
        let du_jeu: HashSet<u32> = [10, 20, 21, 22].into();
        let est_jeu = |p: u32| du_jeu.contains(&p);
        assert_eq!(proprietaire(21, &jeux, &parents, &est_jeu), Some(20));
        assert_eq!(proprietaire(22, &jeux, &parents, &est_jeu), Some(20));
        // 50 est lancé par le jeu mais n'est pas un programme du jeu (navigateur…) : on n'y touche pas.
        assert_eq!(proprietaire(50, &jeux, &parents, &est_jeu), None);
    }

    #[test]
    fn parente_en_boucle_sans_blocage() {
        let jeux: HashSet<u32> = [10].into();
        let parents: HashMap<u32, u32> = [(31, 32), (32, 31)].into();
        let tous = |_: u32| true;
        assert_eq!(proprietaire(31, &jeux, &parents, &tous), None);
    }
}
