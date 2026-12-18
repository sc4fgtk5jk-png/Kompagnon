//! Surveillance de la team, toutes les 5 secondes, à partir de la seule liste des fenêtres
//! de Windows (titres) : rien n'est lu dans le jeu, rien ne lui est envoyé.
//!
//! - Gardien : prévient (voix + bip) quand un perso se déconnecte (le titre de sa fenêtre
//!   redevient « Dofus ») ou quand sa fenêtre se ferme toute seule (plantage), pendant que
//!   le reste de la team joue encore. Inspiré des alertes « client fermé » d'EVE-O Preview.
//! - Temps de jeu par perso, au jour le jour (façon RescueTime / ActivityWatch), et rappel
//!   de pause après N minutes de jeu sans vraie coupure.
//! - Anti-veille (façon PowerToys Awake) : le PC ne se met pas en veille tant qu'un Dofus
//!   est ouvert (craft, enclos ou PL qui tournent pendant qu'on s'éloigne).

use crate::config::{self, Config};
use crate::fenetres::{self, FenetreDofus};
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use std::collections::{BTreeMap, HashMap};
use std::sync::Mutex;
use std::time::{Duration, Instant};
use tauri::{AppHandle, Emitter, Manager};

pub const FICHIER_TEMPS: &str = "temps-jeu.json";
/// Temps de jeu gardé (en jours).
const JOURS_GARDES: usize = 60;
/// Une fenêtre fermée est signalée après ce délai (secondes)…
const DELAI_FERMEE: u64 = 6;
/// … un perso revenu à l'écran de connexion après celui-ci (le temps de changer de perso
/// ou d'une petite reconnexion automatique).
const DELAI_DECO: u64 = 45;
/// Sans clavier ni souris depuis ce temps (secondes), on ne compte plus « devant ».
const INACTIF_APRES: u64 = 180;
/// Une coupure de cette durée (secondes) remet le compteur de pause à zéro.
const VRAIE_PAUSE: u64 = 300;

fn meme_nom(a: &str, b: &str) -> bool {
    a.trim().to_lowercase() == b.trim().to_lowercase()
}

// ---------------------------------------------------------------- Gardien

#[derive(Clone, Copy, Debug, PartialEq, Serialize)]
#[serde(rename_all = "lowercase")]
pub enum Raison {
    Deconnecte,
    Fermee,
}

#[derive(Clone, Debug, PartialEq, Serialize)]
pub struct Alerte {
    pub perso: String,
    pub raison: Raison,
    /// « 14:32 »
    pub heure: String,
    /// Ce que dit la voix.
    pub phrase: String,
    /// true = le perso est revenu (alerte levée).
    pub retour: bool,
}

#[derive(Default)]
pub struct Gardien {
    /// Fenêtre → perso qui y jouait au dernier passage.
    vus: HashMap<isize, String>,
    /// Perso absent → (depuis quand, raison, déjà signalé).
    absents: HashMap<String, (u64, Raison, bool)>,
}

pub fn phrase(perso: &str, raison: Raison) -> String {
    match raison {
        Raison::Deconnecte => format!("Attention, {perso} est déconnecté."),
        Raison::Fermee => format!("Attention, la fenêtre de {perso} s'est fermée."),
    }
}

impl Gardien {
    /// `fenetres` : (fenêtre, perso de la team qui y joue, ou None = écran de connexion).
    /// `t` : secondes écoulées (horloge croissante). Renvoie les alertes à donner maintenant.
    pub fn observer(&mut self, fenetres: &[(isize, Option<String>)], t: u64, heure: &str) -> Vec<Alerte> {
        let presents: Vec<&String> = fenetres.iter().filter_map(|(_, p)| p.as_ref()).collect();
        let est_present = |n: &str| presents.iter().any(|p| meme_nom(p, n));
        let mut sorties: Vec<Alerte> = Vec::new();

        // Ce qui a disparu depuis le dernier passage.
        let mut partis: Vec<(String, Raison)> = Vec::new();
        for (hwnd, perso) in &self.vus {
            match fenetres.iter().find(|(h, _)| h == hwnd) {
                None => partis.push((perso.clone(), Raison::Fermee)),
                Some((_, None)) => partis.push((perso.clone(), Raison::Deconnecte)),
                Some((_, Some(p))) if !meme_nom(p, perso) => partis.push((perso.clone(), Raison::Deconnecte)),
                _ => {}
            }
        }
        for (perso, raison) in partis {
            if !est_present(&perso) && !self.absents.keys().any(|a| meme_nom(a, &perso)) {
                self.absents.insert(perso, (t, raison, false));
            }
        }
        self.vus = fenetres.iter().filter_map(|(h, p)| p.clone().map(|p| (*h, p))).collect();

        // Retours.
        let revenus: Vec<String> = self.absents.keys().filter(|a| est_present(a)).cloned().collect();
        for nom in revenus {
            if let Some((_, raison, signale)) = self.absents.remove(&nom) {
                if signale {
                    sorties.push(Alerte {
                        phrase: format!("{nom} est de retour."),
                        perso: nom,
                        raison,
                        heure: heure.to_string(),
                        retour: true,
                    });
                }
            }
        }

        // Plus aucun perso en jeu : on a simplement quitté le jeu, rien à signaler.
        if presents.is_empty() {
            self.absents.clear();
            return sorties;
        }
        for (nom, (depuis, raison, signale)) in self.absents.iter_mut() {
            let delai = if *raison == Raison::Fermee { DELAI_FERMEE } else { DELAI_DECO };
            if !*signale && t.saturating_sub(*depuis) >= delai {
                *signale = true;
                sorties.push(Alerte {
                    perso: nom.clone(),
                    raison: *raison,
                    heure: heure.to_string(),
                    phrase: phrase(nom, *raison),
                    retour: false,
                });
            }
        }
        sorties
    }
}

// ---------------------------------------------------------------- Temps de jeu

#[derive(Serialize, Deserialize, Clone, Debug, Default, PartialEq)]
pub struct Compteur {
    /// Secondes où la fenêtre du perso était au premier plan (et le joueur pas absent).
    #[serde(default)]
    pub devant: u64,
    /// Secondes où le perso était connecté.
    #[serde(default)]
    pub connecte: u64,
}

/// Jour (« 2026-12-17 ») → perso → compteur.
pub type Journal = BTreeMap<String, BTreeMap<String, Compteur>>;

pub fn ajouter(journal: &mut Journal, jour: &str, connectes: &[String], devant: Option<&str>, dt: u64) {
    let j = journal.entry(jour.to_string()).or_default();
    for p in connectes {
        let c = j.entry(p.clone()).or_default();
        c.connecte += dt;
        if devant.is_some_and(|d| meme_nom(d, p)) {
            c.devant += dt;
        }
    }
    while journal.len() > JOURS_GARDES {
        let plus_vieux = journal.keys().next().cloned().unwrap_or_default();
        journal.remove(&plus_vieux);
    }
}

/// Compteur du rappel de pause : temps de jeu depuis la dernière vraie coupure.
#[derive(Default, Debug)]
pub struct Pause {
    pub joue: u64,
    coupure: u64,
    dernier_rappel: u64,
}

impl Pause {
    /// `joue` : un Dofus était devant et le joueur actif pendant `dt`. Renvoie true quand
    /// il faut rappeler de faire une pause (toutes les `minutes` de jeu continu).
    pub fn noter(&mut self, joue: bool, dt: u64, minutes: u32) -> bool {
        if joue {
            self.coupure = 0;
            self.joue += dt;
        } else {
            self.coupure += dt;
            if self.coupure >= VRAIE_PAUSE {
                self.joue = 0;
                self.dernier_rappel = 0;
            }
        }
        if minutes == 0 {
            return false;
        }
        let palier = u64::from(minutes) * 60;
        if self.joue >= self.dernier_rappel + palier {
            self.dernier_rappel = self.joue - self.joue % palier;
            return true;
        }
        false
    }
}

pub fn phrase_pause(minutes_jouees: u64) -> String {
    let h = minutes_jouees / 60;
    let m = minutes_jouees % 60;
    let duree = match (h, m) {
        (0, m) => format!("{m} minutes"),
        (1, 0) => "une heure".to_string(),
        (h, 0) => format!("{h} heures"),
        (1, m) => format!("une heure {m}"),
        (h, m) => format!("{h} heures {m}"),
    };
    format!("Ça fait {duree} que tu joues sans pause. Lève-toi, bois un verre d'eau, la team t'attend.")
}

// ---------------------------------------------------------------- État partagé

#[derive(Default)]
pub struct EtatSurveillance {
    pub journal: Mutex<Journal>,
    pub alertes: Mutex<Vec<Alerte>>,
    pub anti_veille_actif: Mutex<bool>,
    pub minutes_session: Mutex<u64>,
}

pub fn charger(app: &AppHandle) {
    let journal: Journal = config::lire_json(app, FICHIER_TEMPS)
        .and_then(|v| serde_json::from_value(v["jours"].clone()).ok())
        .unwrap_or_default();
    *app.state::<EtatSurveillance>().journal.lock().unwrap() = journal;
}

fn sauver(app: &AppHandle) {
    let journal = app.state::<EtatSurveillance>().journal.lock().unwrap().clone();
    if let Err(e) = config::ecrire_json(app, FICHIER_TEMPS, &json!({ "jours": journal })) {
        config::journal(&format!("Temps de jeu non enregistré : {e}"));
    }
}

fn persos_des_fenetres(c: &Config, liste: &[FenetreDofus]) -> Vec<(isize, Option<String>)> {
    liste
        .iter()
        .map(|f| {
            // Nom écrit comme dans la team ; None = écran de connexion (pas de perso dans le titre).
            let perso = fenetres::nom_depuis_titre(&f.titre)
                .map(|n| c.persos.iter().find(|p| meme_nom(&p.nom, &n)).map(|p| p.nom.clone()).unwrap_or(n));
            (f.hwnd, perso)
        })
        .collect()
}

/// Boucle de surveillance (un fil à elle : l'anti-veille de Windows est lié au fil).
pub fn demarrer(app: AppHandle) {
    let _ = std::thread::Builder::new().name("surveillance".into()).spawn(move || {
        let debut = Instant::now();
        let mut precedent = Instant::now();
        let mut gardien = Gardien::default();
        let mut pause = Pause::default();
        let mut derniere_sauvegarde = Instant::now();
        let mut veille_voulue: Option<(bool, bool)> = None;
        loop {
            std::thread::sleep(Duration::from_secs(5));
            let dt = precedent.elapsed().as_secs().min(15); // PC sorti de veille : on ne compte pas le trou
            precedent = Instant::now();
            let c = app.state::<crate::Etat>().config.lock().unwrap().clone();
            let liste = fenetres::lister();
            let persos = persos_des_fenetres(&c, &liste);
            let maintenant = chrono::Local::now();
            let heure = maintenant.format("%H:%M").to_string();

            // Gardien
            let alertes = gardien.observer(&persos, debut.elapsed().as_secs(), &heure);
            if c.garde_deco {
                // Seulement les persos de la team qui jouent (pas ceux mis « de côté »).
                let suivis = alertes
                    .into_iter()
                    .filter(|a| c.persos.iter().any(|p| p.actif && meme_nom(&p.nom, &a.perso)));
                for a in suivis {
                    config::journal(&format!("Gardien : {}", a.phrase));
                    if !a.retour {
                        imp::bip();
                    }
                    let etat = app.state::<EtatSurveillance>();
                    {
                        let mut l = etat.alertes.lock().unwrap();
                        l.insert(0, a.clone());
                        l.truncate(20);
                    }
                    let _ = app.emit("garde-alerte", &a);
                    if c.notif_deco && !a.retour {
                        crate::notif::envoyer(&app, &format!("Gardien · {}", a.perso), &a.phrase, "warning", 4);
                    }
                }
            }

            // Temps de jeu
            let inactif = imp::secondes_sans_saisie();
            let present = inactif < INACTIF_APRES;
            let devant = fenetres::fenetre_devant()
                .and_then(|h| persos.iter().find(|(x, _)| *x == h))
                .and_then(|(_, p)| p.clone())
                .filter(|_| present);
            let connectes: Vec<String> = persos.iter().filter_map(|(_, p)| p.clone()).collect();
            let jour = maintenant.format("%Y-%m-%d").to_string();
            if dt > 0 && !connectes.is_empty() {
                let etat = app.state::<EtatSurveillance>();
                ajouter(&mut etat.journal.lock().unwrap(), &jour, &connectes, devant.as_deref(), dt);
            }
            if pause.noter(devant.is_some(), dt, c.rappel_pause_min) {
                let p = phrase_pause(pause.joue / 60);
                config::journal(&format!("Rappel de pause : {p}"));
                let _ = app.emit_to("main", "rappel-pause", p);
            }
            *app.state::<EtatSurveillance>().minutes_session.lock().unwrap() = pause.joue / 60;
            if derniere_sauvegarde.elapsed() >= Duration::from_secs(60) {
                derniere_sauvegarde = Instant::now();
                sauver(&app);
            }

            // Anti-veille
            let voulu = (c.anti_veille && !liste.is_empty(), c.anti_veille && c.anti_veille_ecran && !liste.is_empty());
            if veille_voulue != Some(voulu) {
                veille_voulue = Some(voulu);
                imp::anti_veille(voulu.0, voulu.1);
                *app.state::<EtatSurveillance>().anti_veille_actif.lock().unwrap() = voulu.0;
                if voulu.0 {
                    config::journal("Anti-veille : le PC reste éveillé tant qu'un Dofus est ouvert");
                }
                let _ = app.emit("anti-veille", voulu.0);
            }
        }
    });
}

/// À la fermeture : on garde les dernières minutes de temps de jeu.
pub fn sauver_maintenant(app: &AppHandle) {
    if app.try_state::<EtatSurveillance>().is_some() {
        sauver(app);
    }
}

// ---------------------------------------------------------------- Commandes

/// Temps de jeu des 7 derniers jours (le plus récent en premier) + état du moment.
#[tauri::command]
pub fn temps_de_jeu(etat: tauri::State<'_, EtatSurveillance>) -> Value {
    let journal = etat.journal.lock().unwrap();
    let jours: Vec<Value> = journal
        .iter()
        .rev()
        .take(7)
        .map(|(jour, persos)| json!({ "jour": jour, "persos": persos }))
        .collect();
    json!({
        "jours": jours,
        "session_min": *etat.minutes_session.lock().unwrap(),
        "anti_veille_actif": *etat.anti_veille_actif.lock().unwrap(),
        "alertes": *etat.alertes.lock().unwrap(),
    })
}

/// Cases de la fenêtre principale (gardien, anti-veille, rappel de pause), appliquées tout de suite.
#[tauri::command]
pub fn reglage_surveillance(
    app: AppHandle,
    garde: bool,
    anti_veille: bool,
    ecran: bool,
    pause_min: u32,
) -> Result<(), String> {
    crate::modifier_config(&app, |c| {
        c.garde_deco = garde;
        c.anti_veille = anti_veille;
        c.anti_veille_ecran = ecran;
        c.rappel_pause_min = pause_min.min(600);
    })
    .map(|_| ())
}

#[tauri::command]
pub fn effacer_alertes(etat: tauri::State<'_, EtatSurveillance>) {
    etat.alertes.lock().unwrap().clear();
}

// ---------------------------------------------------------------- Windows

#[cfg(windows)]
pub mod imp {
    use windows_sys::Win32::System::Power::{
        SetThreadExecutionState, ES_CONTINUOUS, ES_DISPLAY_REQUIRED, ES_SYSTEM_REQUIRED,
    };
    use windows_sys::Win32::System::SystemInformation::GetTickCount;
    use windows_sys::Win32::UI::Input::KeyboardAndMouse::{GetLastInputInfo, LASTINPUTINFO};
    use windows_sys::Win32::System::Diagnostics::Debug::MessageBeep;
    use windows_sys::Win32::UI::WindowsAndMessaging::MB_ICONEXCLAMATION;

    pub fn anti_veille(systeme: bool, ecran: bool) {
        let mut drapeaux = ES_CONTINUOUS;
        if systeme {
            drapeaux |= ES_SYSTEM_REQUIRED;
        }
        if ecran {
            drapeaux |= ES_DISPLAY_REQUIRED;
        }
        unsafe {
            SetThreadExecutionState(drapeaux);
        }
    }

    /// Depuis combien de secondes ni le clavier ni la souris n'ont servi (tout Windows).
    pub fn secondes_sans_saisie() -> u64 {
        let mut info = LASTINPUTINFO { cbSize: std::mem::size_of::<LASTINPUTINFO>() as u32, dwTime: 0 };
        unsafe {
            if GetLastInputInfo(&mut info) == 0 {
                return 0;
            }
            u64::from(GetTickCount().wrapping_sub(info.dwTime)) / 1000
        }
    }

    pub fn bip() {
        unsafe {
            MessageBeep(MB_ICONEXCLAMATION);
        }
    }
}

#[cfg(not(windows))]
pub mod imp {
    pub fn anti_veille(_systeme: bool, _ecran: bool) {}
    pub fn secondes_sans_saisie() -> u64 {
        0
    }
    pub fn bip() {}
}

#[cfg(test)]
mod tests {
    use super::*;

    fn f(h: isize, p: Option<&str>) -> (isize, Option<String>) {
        (h, p.map(String::from))
    }

    #[test]
    fn deconnexion_signalee_apres_le_delai_puis_retour() {
        let mut g = Gardien::default();
        assert!(g.observer(&[f(1, Some("Cra")), f(2, Some("Eni"))], 0, "14:00").is_empty());
        // Eni revient à l'écran de connexion.
        assert!(g.observer(&[f(1, Some("Cra")), f(2, None)], 5, "14:00").is_empty());
        assert!(g.observer(&[f(1, Some("Cra")), f(2, None)], 30, "14:00").is_empty(), "pas avant 45 s");
        let a = g.observer(&[f(1, Some("Cra")), f(2, None)], 51, "14:01");
        assert_eq!(a.len(), 1);
        assert_eq!(a[0].raison, Raison::Deconnecte);
        assert_eq!(a[0].phrase, "Attention, Eni est déconnecté.");
        assert!(g.observer(&[f(1, Some("Cra")), f(2, None)], 60, "14:01").is_empty(), "une seule alerte");
        let r = g.observer(&[f(1, Some("Cra")), f(2, Some("Eni"))], 70, "14:02");
        assert!(r.len() == 1 && r[0].retour, "retour annoncé");
    }

    #[test]
    fn fenetre_fermee_signalee_vite() {
        let mut g = Gardien::default();
        g.observer(&[f(1, Some("Cra")), f(2, Some("Eni"))], 0, "");
        assert!(g.observer(&[f(1, Some("Cra"))], 5, "").is_empty());
        let a = g.observer(&[f(1, Some("Cra"))], 11, "");
        assert_eq!(a.len(), 1);
        assert_eq!(a[0].raison, Raison::Fermee);
    }

    #[test]
    fn reconnexion_rapide_ou_tout_quitter_ne_dit_rien() {
        let mut g = Gardien::default();
        g.observer(&[f(1, Some("Cra")), f(2, Some("Eni"))], 0, "");
        g.observer(&[f(1, Some("Cra")), f(2, None)], 5, "");
        assert!(g.observer(&[f(1, Some("Cra")), f(2, Some("Eni"))], 20, "").is_empty(), "revenu avant le délai");
        // Le joueur ferme tout : pas d'alerte.
        g.observer(&[], 30, "");
        assert!(g.observer(&[], 100, "").is_empty());
        // Relance d'un seul compte : rien non plus.
        assert!(g.observer(&[f(9, Some("Cra"))], 110, "").is_empty());
    }

    #[test]
    fn perso_relance_dans_une_autre_fenetre_n_est_pas_absent() {
        let mut g = Gardien::default();
        g.observer(&[f(1, Some("Cra")), f(2, Some("Eni"))], 0, "");
        // Eni a été relancé : nouvelle fenêtre, l'ancienne a disparu dans le même passage.
        assert!(g.observer(&[f(1, Some("Cra")), f(3, Some("Eni"))], 5, "").is_empty());
        assert!(g.observer(&[f(1, Some("Cra")), f(3, Some("Eni"))], 60, "").is_empty());
    }

    #[test]
    fn temps_compte_par_perso_et_par_jour() {
        let mut j = Journal::new();
        let team = vec!["Cra".to_string(), "Eni".to_string()];
        ajouter(&mut j, "2026-12-17", &team, Some("cra"), 5);
        ajouter(&mut j, "2026-12-17", &team, None, 5);
        assert_eq!(j["2026-12-17"]["Cra"], Compteur { devant: 5, connecte: 10 });
        assert_eq!(j["2026-12-17"]["Eni"], Compteur { devant: 0, connecte: 10 });
        for i in 0..70 {
            ajouter(&mut j, &format!("2027-{:02}-{:02}", i / 28 + 1, i % 28 + 1), &team, None, 1);
        }
        assert_eq!(j.len(), JOURS_GARDES, "les vieux jours partent");
        assert!(!j.contains_key("2026-12-17"));
    }

    #[test]
    fn rappel_de_pause_toutes_les_n_minutes() {
        let mut p = Pause::default();
        let mut rappels = 0;
        for _ in 0..(60 * 12) {
            if p.noter(true, 5, 60) {
                rappels += 1;
            }
        }
        assert_eq!(rappels, 1, "une heure de jeu = un rappel");
        // 4 minutes d'absence : pas une vraie pause.
        for _ in 0..48 {
            p.noter(false, 5, 60);
        }
        assert_eq!(p.joue, 3600);
        // 5 minutes : compteur remis à zéro.
        for _ in 0..12 {
            p.noter(false, 5, 60);
        }
        assert_eq!(p.joue, 0);
        assert!(!p.noter(true, 5, 0), "rappel coupé");
        assert_eq!(phrase_pause(120).split(" que").next(), Some("Ça fait 2 heures"));
        assert_eq!(phrase_pause(90).split(" que").next(), Some("Ça fait une heure 30"));
    }
}
