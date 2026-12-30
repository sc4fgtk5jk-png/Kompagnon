//! Mixeur de son : la fenêtre Dofus au premier plan garde son volume, les autres fenêtres
//! Dofus descendent en douceur à un niveau réglable (15 % par défaut, de 0 à 50 %).
//!
//! Règle de sécurité du projet respectée : on ne touche pas au jeu. On fait exactement ce
//! que ferait Kevin dans « Melangeur de volume » (clic droit sur le haut-parleur) en
//! baissant le curseur d'une application : c'est Windows qui baisse le son, le jeu n'en sait
//! rien. Seules les sessions audio des fenêtres de jeu sont touchées (jamais Discord, la
//! musique…).
//!
//! - Fondus de 150 à 250 ms (réglable), en douceur.
//! - Profils par perso : niveau à lui, ou « ne pas baisser ce perso ».
//! - « Pause du mixeur » : tout le monde retrouve son volume, sans perdre les réglages.
//! - Les volumes d'origine sont notés dans mixeur-volumes.json tant qu'une fenêtre est
//!   baissée : ils sont remis à la fermeture de Kompagnon, et au lancement suivant si
//!   Kompagnon s'est arrêté brutalement (plantage, coupure de courant…).
//!
//! Tout le travail audio (COM / Core Audio) se fait sur un seul fil dédié, qui reçoit des
//! ordres par un canal : l'écoute des fenêtres et l'interface ne sont jamais bloquées.
//! Le fil regarde aussi quelle fenêtre est vraiment devant toutes les 100 ms (le son ne
//! reste jamais bloqué sur un ancien perso) et cherche les nouvelles sessions audio toutes
//! les 500 ms (une session n'existe qu'une fois que le jeu a joué un premier son).

use serde::{Deserialize, Serialize};
use std::collections::{BTreeMap, HashMap, HashSet};
use std::path::PathBuf;
use std::sync::atomic::{AtomicBool, AtomicIsize, Ordering};
use std::sync::mpsc::{self, Sender};
use std::sync::{Mutex, OnceLock};
use std::time::{Duration, Instant};

/// Dernière fenêtre de jeu passée devant.
static DERNIERE: AtomicIsize = AtomicIsize::new(0);
/// « Pause du mixeur » (pas enregistrée : un redémarrage la lève).
static PAUSE: AtomicBool = AtomicBool::new(false);
static CANAL: OnceLock<Mutex<Sender<Ordre>>> = OnceLock::new();
/// Ce que le mixeur fait en ce moment, pour l'affichage (perso → volume en %).
static ETAT: Mutex<Vec<NiveauPerso>> = Mutex::new(Vec::new());

/// Fichier des volumes d'origine (dans le dossier des réglages).
pub const FICHIER_VOLUMES: &str = "mixeur-volumes.json";

/// Fréquence à laquelle on regarde quelle fenêtre est devant (un appel Windows, très léger).
const SURVEILLANCE_DEVANT: Duration = Duration::from_millis(100);
/// Pendant un fondu, le volume est mis à jour à ce rythme (~60 images/s).
const PAS_FONDU: Duration = Duration::from_millis(15);
/// Recherche des nouvelles sessions audio et des volumes changés à la main.
const RECHERCHE_SESSIONS: Duration = Duration::from_millis(500);

pub const NIVEAU_MAX: u8 = 50;
pub const FONDU_MIN: u32 = 150;
pub const FONDU_MAX: u32 = 250;

/// Réglages propres à un perso.
#[derive(Serialize, Deserialize, Clone, Debug, Default, PartialEq)]
pub struct ProfilSon {
    /// Ce perso garde toujours son volume, même en arrière-plan.
    #[serde(default)]
    pub jamais_baisser: bool,
    /// Volume en arrière-plan propre à ce perso (0-50 %). Absent = réglage général.
    #[serde(default)]
    pub niveau: Option<u8>,
}

/// Réglages du mixeur, tirés de config.json.
#[derive(Clone, Debug, PartialEq)]
pub struct Reglages {
    pub actif: bool,
    /// Volume des fenêtres en arrière-plan, en % de leur volume d'origine (0-50).
    pub niveau: u8,
    pub fondu_ms: u32,
    pub persos: BTreeMap<String, ProfilSon>,
}

impl Default for Reglages {
    fn default() -> Self {
        Reglages { actif: true, niveau: 15, fondu_ms: 200, persos: BTreeMap::new() }
    }
}

impl Reglages {
    pub fn depuis(c: &crate::config::Config) -> Self {
        Reglages {
            actif: c.mixeur_actif,
            niveau: c.mixeur_niveau.min(NIVEAU_MAX),
            fondu_ms: c.mixeur_fondu_ms.clamp(FONDU_MIN, FONDU_MAX),
            persos: c.mixeur_persos.clone(),
        }
    }

    fn profil(&self, perso: &str) -> Option<&ProfilSon> {
        let p = perso.trim().to_lowercase();
        self.persos.iter().find(|(nom, _)| nom.trim().to_lowercase() == p).map(|(_, v)| v)
    }
}

/// Pour l'affichage : volume actuel d'un perso (en % de son volume d'origine).
#[derive(Serialize, Clone, Debug, PartialEq)]
pub struct NiveauPerso {
    pub perso: String,
    pub pourcent: u8,
    pub devant: bool,
}

/// Coefficient (0 à 1) à appliquer au volume d'origine d'une session de la fenêtre `proprio`.
fn facteur(r: &Reglages, pause: bool, devant: Option<u32>, proprio: u32, perso: Option<&str>) -> f32 {
    if !r.actif || pause {
        return 1.0;
    }
    match devant {
        None => 1.0,
        Some(d) if d == proprio => 1.0,
        Some(_) => {
            let profil = perso.and_then(|n| r.profil(n));
            if profil.is_some_and(|p| p.jamais_baisser) {
                return 1.0;
            }
            let niveau = profil.and_then(|p| p.niveau).unwrap_or(r.niveau).min(NIVEAU_MAX);
            niveau as f32 / 100.0
        }
    }
}

/// Une session audio vue par le mixeur.
#[derive(Clone, Debug, PartialEq)]
pub struct InfoSession {
    /// Identifiant de cette session précise (change à chaque lancement du jeu).
    pub id: String,
    /// Identifiant de l'application (le même d'un lancement à l'autre).
    pub ident: String,
    /// Processus de la fenêtre de jeu à qui appartient la session.
    pub proprio: u32,
}

/// Accès au mélangeur de volume (Windows en vrai, un faux dans les tests).
trait Audio {
    fn sessions(&mut self) -> Vec<InfoSession>;
    fn volume(&mut self, id: &str) -> Option<f32>;
    fn poser(&mut self, id: &str, volume: f32);
    fn demuter(&mut self, id: &str);
}

#[derive(Clone, Debug)]
struct Fondu {
    depart: f32,
    cible: f32,
    debut: Instant,
    duree: Duration,
}

impl Fondu {
    fn valeur(&self, maintenant: Instant) -> f32 {
        let t = maintenant.saturating_duration_since(self.debut).as_secs_f32() / self.duree.as_secs_f32().max(0.001);
        if t >= 1.0 {
            return self.cible;
        }
        // Courbe douce (lente au début et à la fin).
        let t = t * t * (3.0 - 2.0 * t);
        self.depart + (self.cible - self.depart) * t
    }
    fn fini(&self, maintenant: Instant) -> bool {
        maintenant.saturating_duration_since(self.debut) >= self.duree
    }
}

#[derive(Clone, Debug)]
struct Suivi {
    ident: String,
    proprio: u32,
    /// Volume de la session avant que Kompagnon n'y touche (ou réglé à la main ensuite).
    origine: f32,
    /// Coefficient appliqué en ce moment.
    facteur: f32,
    /// Coefficient visé.
    cible: f32,
    fondu: Option<Fondu>,
    /// Dernier volume posé par Kompagnon (pour repérer un changement fait à la main).
    pose: f32,
}

/// Le cœur du mixeur, indépendant de Windows (testé plus bas avec un faux mélangeur).
#[derive(Default)]
struct Mixeur {
    suivis: HashMap<String, Suivi>,
    devant: Option<u32>,
    /// Processus → nom du perso (lu dans les titres des fenêtres).
    persos: HashMap<u32, String>,
}

/// Une entrée de mixeur-volumes.json.
#[derive(Serialize, Deserialize, Clone, Debug, PartialEq)]
struct VolumeOrigine {
    id: String,
    ident: String,
    volume: f32,
}

impl Mixeur {
    /// Fait le point sur les sessions : nouvelles, disparues, volumes changés à la main.
    fn rafraichir(&mut self, audio: &mut dyn Audio, r: &Reglages, pause: bool, maintenant: Instant) {
        let sessions = audio.sessions();
        let vues: HashSet<&str> = sessions.iter().map(|s| s.id.as_str()).collect();
        self.suivis.retain(|id, _| vues.contains(id.as_str()));
        for s in &sessions {
            let actuel = audio.volume(&s.id);
            match self.suivis.get_mut(&s.id) {
                None => {
                    let Some(v) = actuel else { continue };
                    self.suivis.insert(
                        s.id.clone(),
                        Suivi { ident: s.ident.clone(), proprio: s.proprio, origine: v, facteur: 1.0, cible: 1.0, fondu: None, pose: v },
                    );
                }
                Some(suivi) => {
                    suivi.proprio = s.proprio;
                    // Volume changé à la main dans le mélangeur de Windows : on le prend comme
                    // nouveau volume d'origine, au lieu de lutter contre Kevin.
                    if let Some(v) = actuel {
                        if suivi.fondu.is_none() && (v - suivi.pose).abs() > 0.02 {
                            suivi.origine = if suivi.facteur > 0.001 { (v / suivi.facteur).min(1.0) } else { suivi.origine };
                            suivi.pose = v;
                        }
                    }
                }
            }
        }
        self.recalculer(r, pause, maintenant);
    }

    /// Recalcule le volume visé de chaque session et lance les fondus nécessaires.
    fn recalculer(&mut self, r: &Reglages, pause: bool, maintenant: Instant) {
        let duree = Duration::from_millis(r.fondu_ms.clamp(FONDU_MIN, FONDU_MAX) as u64);
        for suivi in self.suivis.values_mut() {
            let perso = self.persos.get(&suivi.proprio).map(String::as_str);
            let cible = facteur(r, pause, self.devant, suivi.proprio, perso);
            if (cible - suivi.cible).abs() > 0.0001 {
                let depart = suivi.fondu.as_ref().map(|f| f.valeur(maintenant)).unwrap_or(suivi.facteur);
                suivi.cible = cible;
                suivi.fondu = Some(Fondu { depart, cible, debut: maintenant, duree });
            }
        }
    }

    /// Avance les fondus et pose les volumes. Vrai s'il reste un fondu en cours.
    fn avancer(&mut self, audio: &mut dyn Audio, maintenant: Instant) -> bool {
        let mut en_cours = false;
        for (id, suivi) in self.suivis.iter_mut() {
            let Some(fondu) = &suivi.fondu else { continue };
            suivi.facteur = fondu.valeur(maintenant);
            let v = (suivi.origine * suivi.facteur).clamp(0.0, 1.0);
            if (v - suivi.pose).abs() > 0.0005 {
                audio.poser(id, v);
                suivi.pose = v;
            }
            if fondu.fini(maintenant) {
                suivi.facteur = suivi.cible;
                suivi.fondu = None;
            } else {
                en_cours = true;
            }
        }
        en_cours
    }

    /// Remet tout de suite chaque session baissée à son volume d'origine.
    fn tout_restaurer(&mut self, audio: &mut dyn Audio) {
        for (id, suivi) in self.suivis.iter_mut() {
            if suivi.facteur < 0.999 || suivi.fondu.is_some() {
                audio.poser(id, suivi.origine);
                suivi.pose = suivi.origine;
            }
            suivi.facteur = 1.0;
            suivi.cible = 1.0;
            suivi.fondu = None;
        }
    }

    /// Volumes à remettre si Kompagnon s'arrêtait maintenant (sessions baissées).
    fn a_restaurer(&self) -> Vec<VolumeOrigine> {
        let mut v: Vec<VolumeOrigine> = self
            .suivis
            .iter()
            .filter(|(_, s)| s.facteur < 0.999 || s.cible < 0.999 || s.fondu.is_some())
            .map(|(id, s)| VolumeOrigine { id: id.clone(), ident: s.ident.clone(), volume: s.origine })
            .collect();
        v.sort_by(|a, b| a.id.cmp(&b.id));
        v
    }

    /// Pour l'affichage : un niveau par perso (le plus bas de ses sessions).
    fn etat(&self) -> Vec<NiveauPerso> {
        let mut par_perso: BTreeMap<String, NiveauPerso> = BTreeMap::new();
        for s in self.suivis.values() {
            let Some(nom) = self.persos.get(&s.proprio) else { continue };
            let pct = (s.facteur * 100.0).round().clamp(0.0, 100.0) as u8;
            let e = par_perso.entry(nom.clone()).or_insert(NiveauPerso {
                perso: nom.clone(),
                pourcent: pct,
                devant: self.devant == Some(s.proprio),
            });
            e.pourcent = e.pourcent.min(pct);
        }
        par_perso.into_values().collect()
    }
}

/// Au lancement : remet les volumes notés avant un arrêt brutal, et enlève les « muet »
/// laissés par l'ancienne version (0.54 et avant coupaient le son au lieu de le baisser).
fn reparer_apres_plantage(audio: &mut dyn Audio, notes: &[VolumeOrigine]) -> usize {
    let mut remis = 0;
    for s in audio.sessions() {
        audio.demuter(&s.id);
        // Même session (le jeu tournait encore), sinon même application (Windows retient le
        // volume d'une application d'un lancement à l'autre : il faut le remettre aussi).
        let note = notes.iter().find(|n| n.id == s.id).or_else(|| {
            notes.iter().filter(|n| n.ident == s.ident && !n.ident.is_empty()).max_by(|a, b| a.volume.total_cmp(&b.volume))
        });
        if let Some(n) = note {
            audio.poser(&s.id, n.volume.clamp(0.0, 1.0));
            remis += 1;
        }
    }
    remis
}

enum Ordre {
    /// Ce processus de jeu passe devant.
    Devant(u32),
    /// Nouveaux réglages (case, niveaux, profils, pause).
    Reglages(Reglages),
    /// Fermeture de Kompagnon : on rend les volumes puis on prévient.
    Fin(Sender<()>),
}

fn envoyer(ordre: Ordre) {
    if let Some(c) = CANAL.get() {
        let _ = c.lock().unwrap().send(ordre);
    }
}

fn lire_notes(chemin: &PathBuf) -> Vec<VolumeOrigine> {
    std::fs::read_to_string(chemin).ok().and_then(|t| serde_json::from_str(&t).ok()).unwrap_or_default()
}

fn ecrire_notes(chemin: &PathBuf, notes: &[VolumeOrigine]) {
    if notes.is_empty() {
        let _ = std::fs::remove_file(chemin);
        return;
    }
    if let (Some(d), Ok(v)) = (chemin.parent(), serde_json::to_value(notes)) {
        let _ = crate::config::ecrire_json_dans(d, FICHIER_VOLUMES, &v);
    }
}

/// Démarre le fil du mixeur. À appeler une fois au lancement.
/// `dossier` = dossier des réglages (pour mixeur-volumes.json).
pub fn demarrer(reglages: Reglages, dossier: Option<PathBuf>) {
    let (tx, rx) = mpsc::channel::<Ordre>();
    if CANAL.set(Mutex::new(tx)).is_err() {
        return;
    }
    let _ = std::thread::Builder::new().name("mixeur-son".into()).spawn(move || {
        imp::initialiser();
        let mut audio = imp::Melangeur::default();
        let chemin = dossier.map(|d| d.join(FICHIER_VOLUMES));
        if let Some(c) = &chemin {
            let notes = lire_notes(c);
            let remis = reparer_apres_plantage(&mut audio, &notes);
            if remis > 0 {
                crate::config::journal(&format!("Mixeur : {remis} volume(s) remis après un arrêt brutal de Kompagnon"));
            }
            let _ = std::fs::remove_file(c);
        }
        let mut r = reglages;
        let mut m = Mixeur::default();
        let mut dernier_devant: isize = 0;
        let mut derniere_recherche = Instant::now() - RECHERCHE_SESSIONS;
        let mut ecrit: Vec<VolumeOrigine> = Vec::new();
        let mut fondu = false;
        loop {
            let attente = if fondu { PAS_FONDU } else { SURVEILLANCE_DEVANT };
            let maintenant = Instant::now();
            match rx.recv_timeout(attente) {
                Ok(Ordre::Devant(pid)) => {
                    if m.devant != Some(pid) {
                        noter_devant(&mut m, pid);
                        m.recalculer(&r, PAUSE.load(Ordering::Relaxed), maintenant);
                    }
                }
                Ok(Ordre::Reglages(nouveaux)) => {
                    r = nouveaux;
                    m.recalculer(&r, PAUSE.load(Ordering::Relaxed), maintenant);
                }
                Ok(Ordre::Fin(ack)) => {
                    m.tout_restaurer(&mut audio);
                    if let Some(c) = &chemin {
                        let _ = std::fs::remove_file(c);
                    }
                    let _ = ack.send(());
                    return;
                }
                Err(mpsc::RecvTimeoutError::Timeout) => {
                    // Le son suit la fenêtre vraiment devant, quoi qu'aient dit les signaux.
                    let devant = crate::fenetres::fenetre_devant().unwrap_or(0);
                    if devant != 0 && devant != dernier_devant {
                        dernier_devant = devant;
                        if crate::fenetres::decrire(devant).is_some() {
                            DERNIERE.store(devant, Ordering::Relaxed);
                            if let Some(pid) = imp::processus_de(devant) {
                                if m.devant != Some(pid) {
                                    noter_devant(&mut m, pid);
                                    m.recalculer(&r, PAUSE.load(Ordering::Relaxed), maintenant);
                                }
                            }
                        }
                    }
                    if maintenant.duration_since(derniere_recherche) >= RECHERCHE_SESSIONS {
                        derniere_recherche = maintenant;
                        m.persos = imp::persos_par_processus();
                        m.rafraichir(&mut audio, &r, PAUSE.load(Ordering::Relaxed), maintenant);
                    }
                }
                Err(mpsc::RecvTimeoutError::Disconnected) => return,
            }
            fondu = m.avancer(&mut audio, Instant::now());
            let notes = m.a_restaurer();
            if notes != ecrit {
                if let Some(c) = &chemin {
                    ecrire_notes(c, &notes);
                }
                ecrit = notes;
            }
            *ETAT.lock().unwrap() = m.etat();
        }
    });
}

fn noter_devant(m: &mut Mixeur, pid: u32) {
    if m.devant != Some(pid) {
        let titre = crate::fenetres::lister()
            .into_iter()
            .find(|f| imp::processus_de(f.hwnd) == Some(pid))
            .map(|f| f.titre)
            .unwrap_or_default();
        crate::config::journal(&format!("Mixeur : « {titre} » passe devant (processus {pid})"));
    }
    m.devant = Some(pid);
}

/// Nouveaux réglages (s'appliquent tout de suite, en fondu).
pub fn regler(reglages: Reglages) {
    envoyer(Ordre::Reglages(reglages));
}

/// Met le mixeur en pause (tout le monde retrouve son volume) ou le relance.
pub fn mettre_en_pause(pause: bool, reglages: Reglages) {
    PAUSE.store(pause, Ordering::Relaxed);
    crate::config::journal(if pause { "Mixeur : pause" } else { "Mixeur : reprise" });
    envoyer(Ordre::Reglages(reglages));
}

pub fn en_pause() -> bool {
    PAUSE.load(Ordering::Relaxed)
}

/// Volume actuel de chaque perso (pour la fenêtre principale).
pub fn etat() -> Vec<NiveauPerso> {
    ETAT.lock().unwrap().clone()
}

/// Une fenêtre passe au premier plan. Si c'est une fenêtre de jeu, elle seule garde le son.
/// Une autre fenêtre (Kompagnon, navigateur…) ne change rien : le dernier perso reste audible.
pub fn fenetre_devant(hwnd: isize) {
    if crate::fenetres::decrire(hwnd).is_none() {
        return;
    }
    DERNIERE.store(hwnd, Ordering::Relaxed);
    if let Some(pid) = imp::processus_de(hwnd) {
        envoyer(Ordre::Devant(pid));
    }
}

/// Retrouve la fenêtre de jeu à qui appartient une session audio. La session peut venir du
/// processus de la fenêtre lui-même, ou d'un sous-processus du jeu (certains jeux jouent le
/// son dans un processus à part) : on remonte alors la parenté, mais seulement à travers des
/// programmes du jeu (`est_jeu`), pour ne jamais toucher une autre application par erreur.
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

/// À la fermeture : rend leur volume à toutes les fenêtres de jeu (attend au plus 2 s).
pub fn arreter() {
    let (tx, rx) = mpsc::channel();
    envoyer(Ordre::Fin(tx));
    let _ = rx.recv_timeout(Duration::from_secs(2));
}

#[cfg(windows)]
mod imp {
    use std::collections::{HashMap, HashSet};
    use windows::core::Interface;
    use windows::Win32::Foundation::{CloseHandle, HWND};
    use windows::Win32::Media::Audio::{
        eRender, IAudioSessionControl2, IAudioSessionManager2, IMMDeviceEnumerator, ISimpleAudioVolume,
        MMDeviceEnumerator, DEVICE_STATE_ACTIVE,
    };
    use windows::Win32::System::Com::{CoCreateInstance, CoInitializeEx, CoTaskMemFree, CLSCTX_ALL, COINIT_MULTITHREADED};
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

    /// Processus de chaque fenêtre de jeu → nom du perso.
    pub fn persos_par_processus() -> HashMap<u32, String> {
        crate::fenetres::lister()
            .into_iter()
            .filter_map(|f| Some((processus_de(f.hwnd)?, crate::fenetres::nom_depuis_titre(&f.titre)?)))
            .collect()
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
                if crate::fenetres::processus_jeu(e.th32ProcessID, &exe).is_some() {
                    du_jeu.insert(e.th32ProcessID);
                }
                ok = Process32NextW(cliche, &mut e).is_ok();
            }
            let _ = CloseHandle(cliche);
        }
        (parents, du_jeu)
    }

    unsafe fn texte(p: windows::core::PWSTR) -> String {
        if p.is_null() {
            return String::new();
        }
        let s = p.to_string().unwrap_or_default();
        CoTaskMemFree(Some(p.0 as *const _));
        s
    }

    /// Le mélangeur de volume de Windows, limité aux sessions des fenêtres de jeu.
    #[derive(Default)]
    pub struct Melangeur {
        volumes: HashMap<String, ISimpleAudioVolume>,
        erreur_notee: bool,
    }

    impl Melangeur {
        unsafe fn lister(&mut self) -> windows::core::Result<Vec<super::InfoSession>> {
            let jeux: HashSet<u32> = persos_ou_jeux();
            let mut liste = Vec::new();
            let mut volumes = HashMap::new();
            if jeux.is_empty() {
                self.volumes = volumes;
                return Ok(liste);
            }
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
                    let Some(proprio) = super::proprietaire(pid, &jeux, &parents, &est_jeu) else { continue };
                    let Ok(volume) = session.cast::<ISimpleAudioVolume>() else { continue };
                    let id = session2.GetSessionInstanceIdentifier().map(|p| texte(p)).unwrap_or_default();
                    let ident = session2.GetSessionIdentifier().map(|p| texte(p)).unwrap_or_default();
                    // Une même session peut apparaître sur plusieurs sorties audio.
                    let id = if id.is_empty() { format!("pid{pid}-{i}-{j}") } else { format!("{i}|{id}") };
                    volumes.insert(id.clone(), volume);
                    liste.push(super::InfoSession { id, ident, proprio });
                }
            }
            self.volumes = volumes;
            Ok(liste)
        }
    }

    fn persos_ou_jeux() -> HashSet<u32> {
        crate::fenetres::lister().iter().filter_map(|f| processus_de(f.hwnd)).collect()
    }

    impl super::Audio for Melangeur {
        fn sessions(&mut self) -> Vec<super::InfoSession> {
            match unsafe { self.lister() } {
                Ok(l) => {
                    self.erreur_notee = false;
                    l
                }
                Err(e) => {
                    if !self.erreur_notee {
                        crate::config::journal(&format!("Mixeur : lecture du mélangeur impossible ({e})"));
                        self.erreur_notee = true;
                    }
                    Vec::new()
                }
            }
        }
        fn volume(&mut self, id: &str) -> Option<f32> {
            unsafe { self.volumes.get(id)?.GetMasterVolume().ok() }
        }
        fn poser(&mut self, id: &str, volume: f32) {
            if let Some(v) = self.volumes.get(id) {
                unsafe {
                    let _ = v.SetMasterVolume(volume.clamp(0.0, 1.0), std::ptr::null());
                }
            }
        }
        fn demuter(&mut self, id: &str) {
            if let Some(v) = self.volumes.get(id) {
                unsafe {
                    if v.GetMute().map(|b| b.as_bool()).unwrap_or(false) {
                        let _ = v.SetMute(false, std::ptr::null());
                    }
                }
            }
        }
    }
}

#[cfg(not(windows))]
mod imp {
    use std::collections::HashMap;
    pub fn initialiser() {}
    pub fn processus_de(_hwnd: isize) -> Option<u32> {
        None
    }
    pub fn persos_par_processus() -> HashMap<u32, String> {
        HashMap::new()
    }
    #[derive(Default)]
    pub struct Melangeur;
    impl super::Audio for Melangeur {
        fn sessions(&mut self) -> Vec<super::InfoSession> {
            Vec::new()
        }
        fn volume(&mut self, _id: &str) -> Option<f32> {
            None
        }
        fn poser(&mut self, _id: &str, _volume: f32) {}
        fn demuter(&mut self, _id: &str) {}
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    /// Faux mélangeur : des sessions avec un volume et un « muet ».
    #[derive(Default)]
    struct Faux {
        sessions: Vec<InfoSession>,
        volumes: HashMap<String, f32>,
        muets: HashSet<String>,
        poses: usize,
    }
    impl Faux {
        fn ajouter(&mut self, id: &str, ident: &str, proprio: u32, volume: f32) {
            self.sessions.push(InfoSession { id: id.into(), ident: ident.into(), proprio });
            self.volumes.insert(id.into(), volume);
        }
        fn v(&self, id: &str) -> f32 {
            self.volumes[id]
        }
    }
    impl Audio for Faux {
        fn sessions(&mut self) -> Vec<InfoSession> {
            self.sessions.clone()
        }
        fn volume(&mut self, id: &str) -> Option<f32> {
            self.volumes.get(id).copied()
        }
        fn poser(&mut self, id: &str, volume: f32) {
            self.poses += 1;
            self.volumes.insert(id.into(), volume);
        }
        fn demuter(&mut self, id: &str) {
            self.muets.remove(id);
        }
    }

    fn proche(a: f32, b: f32) -> bool {
        (a - b).abs() < 0.001
    }

    fn mixeur_trois_persos() -> (Mixeur, Faux) {
        let mut f = Faux::default();
        f.ajouter("s-cra", "dofus", 10, 1.0);
        f.ajouter("s-eni", "dofus", 20, 0.8);
        f.ajouter("s-enu", "dofus", 30, 0.5);
        let mut m = Mixeur::default();
        m.persos = [(10, "Cra".to_string()), (20, "Eni".to_string()), (30, "Enu".to_string())].into();
        (m, f)
    }

    #[test]
    fn la_fenetre_devant_garde_tout_le_reste_descend_a_15() {
        let r = Reglages::default();
        assert!(proche(facteur(&r, false, Some(10), 10, None), 1.0));
        assert!(proche(facteur(&r, false, Some(10), 20, None), 0.15));
        assert!(proche(facteur(&r, false, None, 20, None), 1.0), "aucun jeu devant : rien ne bouge");
        assert!(proche(facteur(&r, true, Some(10), 20, None), 1.0), "pause : tout le monde entend");
        let coupe = Reglages { actif: false, ..Reglages::default() };
        assert!(proche(facteur(&coupe, false, Some(10), 20, None), 1.0));
    }

    #[test]
    fn profils_par_perso() {
        let mut r = Reglages { niveau: 30, ..Reglages::default() };
        r.persos.insert("Eni".into(), ProfilSon { jamais_baisser: true, niveau: None });
        r.persos.insert("Enu".into(), ProfilSon { jamais_baisser: false, niveau: Some(0) });
        r.persos.insert("Bella".into(), ProfilSon { jamais_baisser: false, niveau: Some(99) });
        assert!(proche(facteur(&r, false, Some(1), 2, Some("eni")), 1.0), "ne pas baisser (nom sans casse)");
        assert!(proche(facteur(&r, false, Some(1), 2, Some("Enu")), 0.0));
        assert!(proche(facteur(&r, false, Some(1), 2, Some("Cra")), 0.30), "réglage général");
        assert!(proche(facteur(&r, false, Some(1), 2, Some("Bella")), 0.50), "plafonné à 50 %");
    }

    #[test]
    fn fondu_progressif_puis_niveau_final() {
        let (mut m, mut f) = mixeur_trois_persos();
        let r = Reglages::default();
        let t0 = Instant::now();
        m.rafraichir(&mut f, &r, false, t0);
        assert!(!m.avancer(&mut f, t0), "personne devant : rien à faire");
        assert_eq!(f.poses, 0);
        m.devant = Some(10);
        m.recalculer(&r, false, t0);
        assert!(m.avancer(&mut f, t0 + Duration::from_millis(100)), "fondu en cours à mi-chemin");
        let mi = f.v("s-eni");
        assert!(mi < 0.8 && mi > 0.8 * 0.15, "à mi-fondu, entre les deux : {mi}");
        assert!(!m.avancer(&mut f, t0 + Duration::from_millis(200)), "fondu de 200 ms fini");
        assert!(proche(f.v("s-cra"), 1.0));
        assert!(proche(f.v("s-eni"), 0.8 * 0.15), "15 % du volume d'origine");
        assert!(proche(f.v("s-enu"), 0.5 * 0.15));
        // Changement de perso : Eni remonte à son volume d'origine, Cra descend.
        let t1 = t0 + Duration::from_secs(1);
        m.devant = Some(20);
        m.recalculer(&r, false, t1);
        m.avancer(&mut f, t1 + Duration::from_millis(250));
        assert!(proche(f.v("s-eni"), 0.8));
        assert!(proche(f.v("s-cra"), 0.15));
    }

    #[test]
    fn changement_en_moins_de_300_ms() {
        let (mut m, mut f) = mixeur_trois_persos();
        let r = Reglages { fondu_ms: 250, ..Reglages::default() };
        let t0 = Instant::now();
        m.rafraichir(&mut f, &r, false, t0);
        m.devant = Some(10);
        m.recalculer(&r, false, t0);
        // 100 ms de surveillance au pire + 250 ms de fondu, mais le fondu part tout de suite.
        assert!(!m.avancer(&mut f, t0 + Duration::from_millis(250)));
        assert!(proche(f.v("s-cra"), 1.0) && proche(f.v("s-eni"), 0.12));
    }

    #[test]
    fn retournement_en_plein_fondu_sans_saut() {
        let (mut m, mut f) = mixeur_trois_persos();
        let r = Reglages::default();
        let t0 = Instant::now();
        m.rafraichir(&mut f, &r, false, t0);
        m.devant = Some(10);
        m.recalculer(&r, false, t0);
        m.avancer(&mut f, t0 + Duration::from_millis(100));
        let milieu = f.v("s-eni");
        // Eni repasse devant avant la fin : on repart du niveau atteint, sans à-coup.
        m.devant = Some(20);
        m.recalculer(&r, false, t0 + Duration::from_millis(100));
        m.avancer(&mut f, t0 + Duration::from_millis(101));
        assert!((f.v("s-eni") - milieu).abs() < 0.02);
        m.avancer(&mut f, t0 + Duration::from_millis(400));
        assert!(proche(f.v("s-eni"), 0.8));
    }

    #[test]
    fn pause_et_restauration_des_volumes() {
        let (mut m, mut f) = mixeur_trois_persos();
        let r = Reglages::default();
        let t0 = Instant::now();
        m.rafraichir(&mut f, &r, false, t0);
        m.devant = Some(10);
        m.recalculer(&r, false, t0);
        m.avancer(&mut f, t0 + Duration::from_secs(1));
        let notes = m.a_restaurer();
        assert_eq!(notes.len(), 2, "Eni et Enu sont baissés : leurs volumes d'origine sont notés");
        assert!(notes.iter().any(|n| n.id == "s-enu" && proche(n.volume, 0.5)));
        // Pause : tout le monde remonte en fondu.
        m.recalculer(&r, true, t0 + Duration::from_secs(2));
        m.avancer(&mut f, t0 + Duration::from_secs(3));
        assert!(proche(f.v("s-eni"), 0.8) && proche(f.v("s-enu"), 0.5));
        assert!(m.a_restaurer().is_empty(), "plus rien à remettre");
        // Reprise puis fermeture : restauration immédiate.
        m.recalculer(&r, false, t0 + Duration::from_secs(4));
        m.avancer(&mut f, t0 + Duration::from_secs(5));
        m.tout_restaurer(&mut f);
        assert!(proche(f.v("s-cra"), 1.0) && proche(f.v("s-eni"), 0.8) && proche(f.v("s-enu"), 0.5));
    }

    #[test]
    fn nouvelle_session_baissee_des_qu_elle_apparait() {
        let (mut m, mut f) = mixeur_trois_persos();
        let r = Reglages::default();
        let t0 = Instant::now();
        m.devant = Some(10);
        m.rafraichir(&mut f, &r, false, t0);
        m.avancer(&mut f, t0 + Duration::from_secs(1));
        // Le perso 40 joue son premier son : une session apparaît.
        f.ajouter("s-bella", "dofus", 40, 0.9);
        m.rafraichir(&mut f, &r, false, t0 + Duration::from_secs(2));
        m.avancer(&mut f, t0 + Duration::from_secs(3));
        assert!(proche(f.v("s-bella"), 0.9 * 0.15));
        // Session disparue (jeu fermé) : on l'oublie.
        f.sessions.retain(|s| s.id != "s-bella");
        m.rafraichir(&mut f, &r, false, t0 + Duration::from_secs(4));
        assert!(!m.suivis.contains_key("s-bella"));
    }

    #[test]
    fn volume_change_a_la_main_respecte() {
        let (mut m, mut f) = mixeur_trois_persos();
        let r = Reglages::default();
        let t0 = Instant::now();
        m.devant = Some(10);
        m.rafraichir(&mut f, &r, false, t0);
        m.avancer(&mut f, t0 + Duration::from_secs(1));
        // Kevin baisse Cra (devant) à 60 % dans le mélangeur de Windows.
        f.volumes.insert("s-cra".into(), 0.6);
        m.rafraichir(&mut f, &r, false, t0 + Duration::from_secs(2));
        m.devant = Some(20);
        m.recalculer(&r, false, t0 + Duration::from_secs(2));
        m.avancer(&mut f, t0 + Duration::from_secs(3));
        assert!(proche(f.v("s-cra"), 0.6 * 0.15), "le nouveau volume de Kevin sert de référence");
        m.tout_restaurer(&mut f);
        assert!(proche(f.v("s-cra"), 0.6));
    }

    #[test]
    fn reparation_apres_plantage() {
        let mut f = Faux::default();
        f.ajouter("a", "dofus-app", 10, 0.15); // même session, encore baissée
        f.ajouter("b", "dofus-app", 20, 0.15); // jeu relancé : nouvelle session, même appli
        f.ajouter("c", "discord", 30, 0.4);
        f.muets.insert("a".into());
        let notes = vec![
            VolumeOrigine { id: "a".into(), ident: "dofus-app".into(), volume: 0.7 },
            VolumeOrigine { id: "vieille".into(), ident: "dofus-app".into(), volume: 0.9 },
        ];
        assert_eq!(reparer_apres_plantage(&mut f, &notes), 2);
        assert!(proche(f.v("a"), 0.7));
        assert!(proche(f.v("b"), 0.9));
        assert!(proche(f.v("c"), 0.4), "autre application : intacte");
        assert!(f.muets.is_empty(), "le « muet » de l'ancienne version est enlevé");
    }

    #[test]
    fn etat_pour_l_affichage() {
        let (mut m, mut f) = mixeur_trois_persos();
        let r = Reglages::default();
        let t0 = Instant::now();
        m.devant = Some(10);
        m.rafraichir(&mut f, &r, false, t0);
        m.avancer(&mut f, t0 + Duration::from_secs(1));
        let e = m.etat();
        assert_eq!(e.len(), 3);
        assert_eq!(e[0], NiveauPerso { perso: "Cra".into(), pourcent: 100, devant: true });
        assert_eq!(e[1].pourcent, 15);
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
        let jeux: HashSet<u32> = [10, 20].into();
        let parents: HashMap<u32, u32> = [(21, 20), (22, 21), (20, 4), (50, 20)].into();
        let du_jeu: HashSet<u32> = [10, 20, 21, 22].into();
        let est_jeu = |p: u32| du_jeu.contains(&p);
        assert_eq!(proprietaire(21, &jeux, &parents, &est_jeu), Some(20));
        assert_eq!(proprietaire(22, &jeux, &parents, &est_jeu), Some(20));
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
