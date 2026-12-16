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

use std::sync::atomic::{AtomicBool, AtomicIsize, Ordering};
use std::sync::mpsc::{self, Sender};
use std::sync::{Mutex, OnceLock};
use std::time::Duration;

/// Fonction activée ou non (réglage « son_perso_actif »).
static ACTIVE: AtomicBool = AtomicBool::new(false);
/// Dernière fenêtre de jeu passée devant (même quand la fonction est coupée).
static DERNIERE: AtomicIsize = AtomicIsize::new(0);
static CANAL: OnceLock<Mutex<Sender<Ordre>>> = OnceLock::new();

/// Toutes les 8 s, on réapplique (un jeu lancé après coup, une session audio recréée…).
const REVERIFICATION: Duration = Duration::from_secs(8);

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
        loop {
            match rx.recv_timeout(REVERIFICATION) {
                Ok(Ordre::Devant(pid)) => {
                    if ACTIVE.load(Ordering::Relaxed) {
                        cible = Some(pid);
                        imp::appliquer(cible);
                    }
                }
                Ok(Ordre::RemettreTout) => {
                    cible = None;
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
                    if ACTIVE.load(Ordering::Relaxed) && cible.is_some() {
                        imp::appliquer(cible);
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

/// À la fermeture : rend le son à toutes les fenêtres de jeu (attend au plus 2 s).
pub fn arreter() {
    let (tx, rx) = mpsc::channel();
    envoyer(Ordre::Fin(tx));
    let _ = rx.recv_timeout(Duration::from_secs(2));
}

#[cfg(windows)]
mod imp {
    use std::collections::HashSet;
    use windows::core::Interface;
    use windows::Win32::Foundation::HWND;
    use windows::Win32::Media::Audio::{
        eRender, IAudioSessionControl2, IAudioSessionManager2, IMMDeviceEnumerator, ISimpleAudioVolume,
        MMDeviceEnumerator, DEVICE_STATE_ACTIVE,
    };
    use windows::Win32::System::Com::{CoCreateInstance, CoInitializeEx, CLSCTX_ALL, COINIT_MULTITHREADED};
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
                if !jeux.contains(&pid) {
                    continue;
                }
                let Ok(volume) = session.cast::<ISimpleAudioVolume>() else { continue };
                let muet = matches!(cible, Some(c) if c != pid);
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
