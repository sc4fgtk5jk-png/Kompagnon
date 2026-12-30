//! Kompagnon : ton compagnon multi-comptes pour Dofus.
//!
//! Règles du projet, à ne jamais enfreindre :
//! - jamais de lecture de la mémoire ou du réseau du jeu ;
//! - jamais de clic ni de frappe envoyés au jeu : Kompagnon choisit seulement quelle fenêtre
//!   passe devant (comme Alt+Tab), et les commandes /travel sont copiées dans le
//!   presse-papier (c'est le joueur qui fait Entrée).

#![cfg_attr(target_os = "windows", windows_subsystem = "windows")]

mod almanax;
mod cadres;
mod carte;
mod chasse;
mod combat;
mod config;
mod dofus;
mod dofusdb;
mod dpln;
mod forgemagie;
mod metiers;
mod bestiaire;
mod conseils;
mod equipe;
mod soiree;
mod donjons;
mod donnees;
mod evenements;
mod fenetres;
mod guide;
mod installation;
mod maj;
mod minuteurs;
mod mondes;
mod notif;
mod objets_quete;
mod par_perso;
mod placement;
mod position;
mod son;
mod sur;
mod surveillance;
mod recherche;
mod vignettes;
mod voix;
mod voix_drm;

use config::{Config, Perso};
use fenetres::FenetreDofus;
use serde_json::{json, Value};
use std::collections::HashMap;
use std::sync::atomic::{AtomicBool, AtomicU64, Ordering};
use std::sync::Mutex;
use std::time::{Duration, Instant};
use tauri::menu::{Menu, MenuItem, PredefinedMenuItem};
use tauri::tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent};
use tauri::{AppHandle, Emitter, LogicalSize, Manager, State, WindowEvent};
use tauri_plugin_global_shortcut::{GlobalShortcutExt, Shortcut, ShortcutEvent, ShortcutState};

pub const VERSION: &str = env!("CARGO_PKG_VERSION");

#[derive(Clone, Debug, PartialEq)]
enum Action {
    Suivant,
    Precedent,
    Perso(String),
    Recherche,
    Objectif,
    Overlay,
    ClicTravers,
}

/// Tout ce que l'appli garde en mémoire pendant qu'elle tourne.
pub struct Etat {
    pub config: Mutex<Config>,
    /// Raccourcis actifs : (touche, action, texte de la touche).
    raccourcis: Mutex<Vec<(Shortcut, Action, String)>>,
    /// Une case « raccourci » attend une touche : les raccourcis lui sont renvoyés.
    capture: AtomicBool,
    combat: Mutex<combat::Combat>,
    annonce: Mutex<combat::AnnonceTour>,
    /// Dernier perso passé devant.
    actif: Mutex<Option<String>>,
    /// Persos vus à la dernière recherche de fenêtres (pour ne pas remplir le journal).
    noms_vus: Mutex<Option<Vec<String>>>,
    pub http: reqwest::Client,
    pub dofusdb: dofusdb::Caches,
    pub almanax: Mutex<HashMap<String, almanax::Almanax>>,
    pub chasse: chasse::EtatChasse,
    pub maj: maj::EtatMaj,
}

impl Etat {
    fn new(config: Config) -> Self {
        let http = reqwest::Client::builder()
            .user_agent(format!("Kompagnon/{VERSION}"))
            .connect_timeout(Duration::from_secs(8))
            .timeout(Duration::from_secs(20))
            .build()
            .unwrap_or_default();
        Etat {
            config: Mutex::new(config),
            raccourcis: Mutex::new(Vec::new()),
            capture: AtomicBool::new(false),
            combat: Mutex::new(combat::Combat::default()),
            annonce: Mutex::new(combat::AnnonceTour::default()),
            actif: Mutex::new(None),
            noms_vus: Mutex::new(None),
            http,
            dofusdb: dofusdb::Caches::default(),
            almanax: Mutex::new(HashMap::new()),
            chasse: chasse::EtatChasse::default(),
            maj: maj::EtatMaj::default(),
        }
    }
}

// ---------- Petits outils ----------

fn meme_nom(a: &str, b: &str) -> bool {
    a.trim().to_lowercase() == b.trim().to_lowercase()
}

/// La fenêtre de jeu d'un perso : son titre commence par « Nom - ».
fn fenetre_du_perso<'a>(fenetres: &'a [FenetreDofus], nom: &str) -> Option<&'a FenetreDofus> {
    let n = nom.trim().to_lowercase();
    if n.is_empty() {
        return None;
    }
    let debut = format!("{n} - ");
    fenetres.iter().find(|f| {
        let t = f.titre.trim().to_lowercase();
        t == n || t.starts_with(&debut)
    })
}

/// Nom du perso (écrit comme dans la team) d'une fenêtre de jeu.
fn perso_de_la_fenetre(config: &Config, f: &FenetreDofus) -> Option<String> {
    let nom = fenetres::nom_depuis_titre(&f.titre)?;
    config.persos.iter().find(|p| meme_nom(&p.nom, &nom)).map(|p| p.nom.clone())
}

/// Perso de la team dont la fenêtre est au premier plan.
fn perso_au_premier_plan(config: &Config, fenetres: &[FenetreDofus]) -> Option<String> {
    let h = fenetres::fenetre_devant()?;
    let f = fenetres.iter().find(|f| f.hwnd == h)?;
    perso_de_la_fenetre(config, f)
}

fn mode_test() -> bool {
    std::env::var("ORGANISEUR_FENETRES_TEST").is_ok()
}

/// Enregistre les réglages et prévient toutes les fenêtres (barre, guide…).
fn sauver_et_diffuser(app: &AppHandle, config: &Config) -> Result<(), String> {
    let r = config::sauver(app, config);
    cadres::configurer(config);
    let _ = app.emit("config-maj", config);
    r
}

/// Modifie les réglages, les enregistre et prévient toutes les fenêtres.
fn modifier_config(app: &AppHandle, modifier: impl FnOnce(&mut Config)) -> Result<Config, String> {
    let etat = app.state::<Etat>();
    let copie = {
        let mut c = etat.config.lock().unwrap();
        modifier(&mut c);
        c.clone()
    };
    sauver_et_diffuser(app, &copie)?;
    Ok(copie)
}

fn marquer_actif(app: &AppHandle, nom: &str) {
    *app.state::<Etat>().actif.lock().unwrap() = Some(nom.to_string());
    let _ = app.emit("perso-actif", nom);
    suivre_perso(app, nom);
}

fn montrer_principale(app: &AppHandle) {
    if let Some(f) = app.get_webview_window("main") {
        let _ = f.unminimize();
        let _ = f.show();
        let _ = f.set_focus();
    }
}

/// Montre la petite fenêtre d'alerte des minuteurs (sans prendre le clavier au jeu).
fn montrer_alerte(app: &AppHandle) {
    if let Some(f) = app.get_webview_window("alerte") {
        if !f.is_visible().unwrap_or(false) {
            let _ = f.show();
        }
        let _ = f.set_always_on_top(true);
    }
}

#[tauri::command]
fn cacher_alerte(app: AppHandle) {
    if let Some(f) = app.get_webview_window("alerte") {
        let _ = f.hide();
    }
}

/// Affiche ou cache une fenêtre flottante. Renvoie vrai si elle vient d'apparaître.
fn montrer(app: &AppHandle, label: &str, visible: bool) -> bool {
    let Some(f) = app.get_webview_window(label) else { return false };
    let deja = f.is_visible().unwrap_or(false);
    if visible && !deja {
        let _ = f.show();
    } else if !visible && deja {
        let _ = f.hide();
    }
    if label == "vignettes" && !visible {
        // Panneau caché : on rend la main à Windows (plus aucun aperçu à composer).
        vignettes::vider();
    }
    visible && !deja
}

/// Liste des persos pour qui le guide (ou la chasse) est ouvert.
fn persos_ouverts<'a>(c: &'a mut Config, label: &str) -> &'a mut Vec<String> {
    if label == "chasse" {
        &mut c.chasse_persos
    } else {
        &mut c.guide_persos
    }
}

/// Perso devant ; sinon le dernier perso passé devant, s'il est toujours connecté.
fn perso_suivi(etat: &Etat) -> Option<String> {
    let fenetres = fenetres::lister();
    let c = etat.config.lock().unwrap();
    if let Some(n) = perso_au_premier_plan(&c, &fenetres) {
        return Some(n);
    }
    let dernier = etat.actif.lock().unwrap().clone()?;
    fenetre_du_perso(&fenetres, &dernier).map(|_| dernier)
}

/// On vient de passer sur un perso : le guide et la chasse prennent l'état de CE perso
/// (ouverts s'il les avait ouverts, sinon cachés, l'overlay est libre).
fn suivre_perso(app: &AppHandle, nom: &str) {
    let etat = app.state::<Etat>();
    let (copie, etats, change) = {
        let mut c = etat.config.lock().unwrap();
        if !c.overlays_par_perso {
            return;
        }
        let mut change = false;
        let mut etats = Vec::new();
        for label in par_perso::FENETRES {
            let ouvert = par_perso::ouverte(persos_ouverts(&mut c, label), nom);
            let drapeau = if label == "chasse" { &mut c.chasse_visible } else { &mut c.guide_visible };
            change |= *drapeau != ouvert;
            *drapeau = ouvert;
            etats.push((label, ouvert));
        }
        (c.clone(), etats, change)
    };
    let devant = fenetres::fenetre_devant();
    let mut apparues = Vec::new();
    for (label, ouvert) in etats {
        if montrer(app, label, ouvert) {
            apparues.push(label);
        }
    }
    if change {
        // Les cases de la fenêtre principale et les boutons de la barre suivent.
        let _ = app.emit("config-maj", &copie);
    }
    if let (false, Some(h)) = (apparues.is_empty(), devant) {
        garder_le_jeu_devant(app, h, &apparues);
    }
}

/// Une fenêtre qui réapparaît peut prendre le premier plan (et donc le clavier) au jeu :
/// si c'est le cas, on remet la fenêtre Dofus devant. Rien n'est envoyé au jeu.
fn garder_le_jeu_devant(app: &AppHandle, jeu: isize, labels: &[&str]) {
    #[cfg(windows)]
    {
        let nos_fenetres: Vec<isize> = labels
            .iter()
            .filter_map(|l| app.get_webview_window(l))
            .filter_map(|f| f.hwnd().ok().map(|h| h.0 as isize))
            .collect();
        let _ = std::thread::Builder::new().name("garder-le-jeu-devant".into()).spawn(move || {
            for _ in 0..8 {
                std::thread::sleep(Duration::from_millis(40));
                let Some(devant) = fenetres::fenetre_devant() else { continue };
                if nos_fenetres.contains(&devant) {
                    let _ = fenetres::activer(jeu);
                    return;
                }
            }
        });
    }
    #[cfg(not(windows))]
    let _ = (app, jeu, labels);
}

fn appliquer_overlays(app: &AppHandle, c: &Config) {
    for (label, visible) in
        [
        ("barre", c.barre_visible),
        ("guide", c.guide_visible),
        ("pl", c.pl_visible),
        ("chasse", c.chasse_visible),
        ("carte", c.carte_visible),
        ("vignettes", c.vignettes_visible),
    ]
    {
        montrer(app, label, visible);
    }
}

/// Au démarrage : l'ancien réglage global devient celui du perso devant, et le guide et la
/// chasse prennent l'état de ce perso.
fn preparer_par_perso(c: &mut Config, devant: Option<&str>) {
    if !c.overlays_par_perso {
        return;
    }
    let cle = par_perso::cle(devant);
    if c.guide_visible && c.guide_persos.is_empty() {
        par_perso::noter(&mut c.guide_persos, &cle, true);
    }
    if c.chasse_visible && c.chasse_persos.is_empty() {
        par_perso::noter(&mut c.chasse_persos, &cle, true);
    }
    c.guide_visible = par_perso::ouverte(&c.guide_persos, &cle);
    c.chasse_visible = par_perso::ouverte(&c.chasse_persos, &cle);
}

fn overlay_visible(c: &Config, label: &str) -> bool {
    match label {
        "barre" => c.barre_visible,
        "guide" => c.guide_visible,
        "pl" => c.pl_visible,
        "chasse" => c.chasse_visible,
        "carte" => c.carte_visible,
        "vignettes" => c.vignettes_visible,
        _ => false,
    }
}

/// Affiche ou cache une fenêtre flottante et retient le choix.
fn basculer(app: &AppHandle, label: &str, visible: bool) -> Result<(), String> {
    // Le guide et la chasse sont retenus pour le perso qu'on joue.
    let cle = if par_perso::concerne(label) { par_perso::cle(perso_suivi(&app.state::<Etat>()).as_deref()) } else { String::new() };
    montrer(app, label, visible);
    modifier_config(app, |c| {
        match label {
            "barre" => c.barre_visible = visible,
            "guide" => c.guide_visible = visible,
            "pl" => c.pl_visible = visible,
            "chasse" => c.chasse_visible = visible,
            "carte" => c.carte_visible = visible,
            "vignettes" => c.vignettes_visible = visible,
            _ => {}
        }
        if c.overlays_par_perso && par_perso::concerne(label) {
            par_perso::noter(persos_ouverts(c, label), &cle, visible);
        }
    })
    .map(|_| ())
}

// ---------- Team et fenêtres ----------

/// Ajoute à la team les persos connectés qui n'y sont pas encore.
fn ajouter_nouveaux(app: &AppHandle, fenetres: &[FenetreDofus]) {
    let etat = app.state::<Etat>();
    let mut noms: Vec<String> = Vec::new();
    for f in fenetres {
        if let Some(n) = fenetres::nom_depuis_titre(&f.titre) {
            if !noms.iter().any(|x| meme_nom(x, &n)) {
                noms.push(n);
            }
        }
    }
    {
        let mut vus = etat.noms_vus.lock().unwrap();
        if vus.as_ref() != Some(&noms) {
            config::journal(&if noms.is_empty() {
                "Fenêtres de jeu détectées : aucune".to_string()
            } else {
                format!("Fenêtres de jeu détectées : {}", noms.join(", "))
            });
            *vus = Some(noms.clone());
        }
    }
    let mut ajoutes: Vec<String> = Vec::new();
    let copie = {
        let mut c = etat.config.lock().unwrap();
        for n in &noms {
            if !c.persos.iter().any(|p| meme_nom(&p.nom, n)) {
                c.persos.push(Perso::nouveau(n));
                ajoutes.push(n.clone());
            }
        }
        if ajoutes.is_empty() {
            return;
        }
        c.attribuer_couleurs();
        c.clone()
    };
    config::journal(&format!("Ajouté(s) à la team : {}", ajoutes.join(", ")));
    if let Err(e) = sauver_et_diffuser(app, &copie) {
        config::journal(&e);
    }
    // Un perso qui revient se range tout de suite à sa place dans l'ordre mémorisé.
    let ordre = etat.combat.lock().unwrap().ordre.clone();
    if let Some(ordre) = ordre {
        ranger_si_auto(app, &ordre);
    }
}

/// Passe au perso suivant (sens = 1) ou précédent (sens = -1) parmi les persos connectés
/// et actifs, dans l'ordre de la team.
fn changer(app: &AppHandle, sens: i32) -> Result<(), String> {
    let debut = Instant::now();
    let fenetres = fenetres::pour_raccourci();
    ajouter_nouveaux(app, &fenetres);
    let etat = app.state::<Etat>();
    let (connectes, actuel) = {
        let c = etat.config.lock().unwrap();
        let connectes: Vec<(String, isize)> = c
            .persos
            .iter()
            .filter(|p| p.actif)
            .filter_map(|p| fenetre_du_perso(&fenetres, &p.nom).map(|f| (p.nom.clone(), f.hwnd)))
            .collect();
        let actuel = perso_au_premier_plan(&c, &fenetres).or_else(|| etat.actif.lock().unwrap().clone());
        (connectes, actuel)
    };
    if connectes.is_empty() {
        return Err("Aucune fenêtre Dofus ouverte".into());
    }
    let n = connectes.len() as i32;
    let i = match actuel.and_then(|a| connectes.iter().position(|(nom, _)| meme_nom(nom, &a))) {
        Some(i) => (i as i32 + sens).rem_euclid(n) as usize,
        None if sens > 0 => 0,
        None => (n - 1) as usize,
    };
    let (nom, hwnd) = &connectes[i];
    *MANUEL.lock().unwrap() = Some(Instant::now());
    fenetres::activer(*hwnd)?;
    let duree = debut.elapsed();
    if duree >= Duration::from_millis(50) {
        config::journal(&format!("Passage manuel lent • {} ms", duree.as_millis()));
    }
    son::fenetre_devant(*hwnd);
    marquer_actif(app, nom);
    Ok(())
}

fn aller_vers(app: &AppHandle, nom: &str) -> Result<(), String> {
    let debut = Instant::now();
    let fenetres = fenetres::pour_raccourci();
    let f = fenetre_du_perso(&fenetres, nom)
        .ok_or_else(|| format!("Fenêtre de « {} » introuvable : le perso est-il connecté ?", nom.trim()))?;
    *MANUEL.lock().unwrap() = Some(Instant::now());
    fenetres::activer(f.hwnd)?;
    let duree = debut.elapsed();
    if duree >= Duration::from_millis(50) {
        config::journal(&format!("Passage manuel lent • {} ms", duree.as_millis()));
    }
    son::fenetre_devant(f.hwnd);
    marquer_actif(app, nom);
    Ok(())
}

/// Range la team selon l'ordre appris en combat : les persos du combat reprennent leurs
/// places dans le bon ordre, les autres ne bougent pas. Renvoie true si l'ordre a changé.
fn ranger_selon_combat(persos: &mut [Perso], ordre: &[String]) -> bool {
    let actuel: Vec<String> = persos.iter().map(|p| p.nom.clone()).collect();
    let aligne = combat::aligner(ordre, &actuel);
    let places: Vec<usize> = (0..persos.len()).filter(|&i| aligne.iter().any(|o| meme_nom(o, &persos[i].nom))).collect();
    let dans_l_ordre: Vec<Perso> =
        aligne.iter().filter_map(|o| persos.iter().find(|p| meme_nom(&p.nom, o)).cloned()).collect();
    if places.len() != dans_l_ordre.len() {
        return false;
    }
    let mut change = false;
    for (place, p) in places.into_iter().zip(dans_l_ordre) {
        if persos[place].nom != p.nom {
            change = true;
        }
        persos[place] = p;
    }
    change
}

/// Garde l'ordre appris dans ordre-initiative.json : il resservira au prochain lancement.
fn memoriser_ordre(app: &AppHandle, ordre: &[String]) {
    let m = combat::OrdreMemorise {
        ordre: ordre.to_vec(),
        appris_le: chrono::Local::now().format("%Y-%m-%d %H:%M").to_string(),
    };
    let r = serde_json::to_value(&m)
        .map_err(|e| e.to_string())
        .and_then(|v| config::ecrire_json(app, combat::FICHIER_ORDRE, &v));
    if let Err(e) = r {
        config::journal(&format!("Ordre de combat non enregistré : {e}"));
    }
}

/// Au démarrage : reprend l'ordre appris lors d'une session précédente et, si le rangement
/// automatique est coché, range la team avec (utile si des persos ont été ajoutés entre-temps).
fn recharger_ordre(app: &AppHandle) {
    let Some(ordre) = config::lire_json(app, combat::FICHIER_ORDRE).and_then(combat::OrdreMemorise::depuis_json)
    else {
        return;
    };
    config::journal(&format!("Ordre de combat mémorisé repris : {}", ordre.join(" → ")));
    let etat = app.state::<Etat>();
    *etat.combat.lock().unwrap() = combat::Combat::avec_ordre(Some(ordre.clone()));
    ranger_si_auto(app, &ordre);
}

/// Range la team selon `ordre` si l'option « ranger dans l'ordre du combat » est cochée,
/// puis enregistre et prévient la barre.
fn ranger_si_auto(app: &AppHandle, ordre: &[String]) {
    let etat = app.state::<Etat>();
    let copie = {
        let mut c = etat.config.lock().unwrap();
        if c.ordre_auto && ranger_selon_combat(&mut c.persos, ordre) {
            Some(c.clone())
        } else {
            None
        }
    };
    if let Some(copie) = copie {
        if let Err(e) = sauver_et_diffuser(app, &copie) {
            config::journal(&e);
        }
    }
}

// ---------- Signaux de Windows ----------

// La commande manuelle reste indépendante des deux automatismes.
static MANUEL: Mutex<Option<Instant>> = Mutex::new(None);

fn manuel_recent(dernier: Option<Instant>, maintenant: Instant) -> bool {
    dernier.is_some_and(|t| maintenant.saturating_duration_since(t) < Duration::from_millis(1500))
}

fn priorite_manuelle() -> bool {
    manuel_recent(*MANUEL.lock().unwrap(), Instant::now())
}

#[test]
fn priorite_des_raccourcis() {
    let t = Instant::now();
    assert!(!manuel_recent(None, t));
    assert!(manuel_recent(Some(t), t + Duration::from_millis(1499)));
    assert!(!manuel_recent(Some(t), t + Duration::from_millis(1500)));
}

// Les événements HSHELL_FLASH d'une même rafale ne sont pas des tours distincts.
#[derive(Default)]
struct Rafale(Option<(isize, Instant)>);
impl Rafale {
    fn nouveau(&mut self, cible: isize, t: Instant) -> bool {
        let suite = self.0.is_some_and(|(h, avant)| h == cible
            && t.saturating_duration_since(avant) < Duration::from_millis(1300));
        self.0 = Some((cible, t));
        !suite
    }
}

#[test]
fn une_demande_par_rafale() {
    let t = Instant::now();
    let mut r = Rafale::default();
    assert!(r.nouveau(1, t));
    for n in 1..18 { assert!(!r.nouveau(1, t + Duration::from_millis(n*500))); }
    assert!(r.nouveau(2, t + Duration::from_secs(9)));
    assert!(r.nouveau(1, t + Duration::from_secs(10)));
    assert!(r.nouveau(1, t + Duration::from_secs(12)));
}

/// Une fenêtre clignote : en combat, c'est le début du tour de ce perso.
fn sur_clignotement(app: &AppHandle, hwnd: isize) {
    let debut = Instant::now();
    let source = fenetres::fenetre_devant().unwrap_or_default();
    let diagnostic = |motif: &str| {
        let motif = format!("{motif} • {} ms", debut.elapsed().as_millis());
        let _ = app.emit_to("main", "etat-switch", motif.clone());
        config::journal(&format!("Tour • {motif}"));
    };
    let Some(f) = fenetres::decrire(hwnd) else { return };
    let etat = app.state::<Etat>();
    let (nom, actif, focus_auto, annonce_tour) = {
        let c = etat.config.lock().unwrap();
        let Some(nom) = perso_de_la_fenetre(&c, &f) else { return };
        let actif = c.persos.iter().find(|p| p.nom == nom).map(|p| p.actif).unwrap_or(false);
        (nom, actif, c.focus_auto, c.annonce_tour)
    };
    if !actif {
        diagnostic("Personnage inactif");
        return; // perso « de côté » : Kompagnon l'ignore
    }
    static FLASH: Mutex<Rafale> = Mutex::new(Rafale(None));
    if !FLASH.lock().unwrap().nouveau(hwnd, debut) { return; }
    // Émettre les notifications et sauvegarder l’ordre après la demande Windows.
    let passage = || {
        if !focus_auto { return diagnostic("Passage automatique désactivé"); }
        if priorite_manuelle() { return diagnostic("Priorité au raccourci manuel"); }
        if source == hwnd { return diagnostic("Personnage déjà devant"); }
        if position::membre_actif(app, source).is_none() {
            return diagnostic("Premier plan hors équipe");
        }
        if position::membre_actif(app, hwnd).as_ref() != Some(&nom)
            || !etat.config.lock().unwrap().focus_auto {
            return diagnostic("Cible ou réglages modifiés");
        }
        if !etat.config.lock().unwrap().chef_fin.is_empty() { position::signaler_tour(hwnd); }
        match fenetres::activation_auto(source, hwnd) {
            Ok(()) => {
                son::fenetre_devant(hwnd);
                marquer_actif(app, &nom);
                diagnostic("Passage automatique effectué");
            }
            Err(motif) => diagnostic(motif),
        }
    };
    passage();
    // Les vignettes font pulser ce perso ; la notif téléphone peut prévenir si on est loin du PC.
    let _ = app.emit("perso-clignote", &nom);
    notif::tour_peut_etre_loin(app, &nom);
    // L’annonce se base sur le premier plan relevé à la réception du signal.
    let devant = source == hwnd;
    let annoncer = etat.annonce.lock().unwrap().noter(&nom, devant, Instant::now());
    if annonce_tour && annoncer {
        // La fenêtre principale (toujours chargée, même cachée) joue la voix.
        let _ = app.emit_to("main", "annonce-tour", combat::phrase_tour(&nom));
    }
    let nouvel_ordre = etat.combat.lock().unwrap().noter_flash(&nom, Instant::now());
    if let Some(ordre) = nouvel_ordre {
        config::journal(&format!("Ordre de combat appris : {}", ordre.join(" → ")));
        memoriser_ordre(app, &ordre);
        ranger_si_auto(app, &ordre);
    }
}

/// Une fenêtre passe au premier plan (clic, Alt+Tab…) : la barre et le guide suivent.
fn sur_activation(app: &AppHandle, hwnd: isize) {
    let Some(f) = fenetres::decrire(hwnd) else { return };
    son::fenetre_devant(hwnd);
    let etat = app.state::<Etat>();
    let Some(nom) = perso_de_la_fenetre(&etat.config.lock().unwrap(), &f) else { return };
    let change = {
        let mut a = etat.actif.lock().unwrap();
        if a.as_deref() == Some(nom.as_str()) {
            false
        } else {
            *a = Some(nom.clone());
            true
        }
    };
    if change {
        let _ = app.emit("perso-actif", &nom);
        suivre_perso(app, &nom);
    }
}

// ---------- Raccourcis ----------

/// « Ctrl+KeyA » → « Ctrl + A », comme dans la fenêtre principale.
fn joli(raccourci: &str) -> String {
    raccourci
        .split('+')
        .map(|p| {
            let p = p.trim();
            if let Some(r) = p.strip_prefix("Key") {
                r.to_string()
            } else if let Some(r) = p.strip_prefix("Digit") {
                r.to_string()
            } else if let Some(r) = p.strip_prefix("Numpad") {
                format!("Pavé {r}")
            } else if p == "Space" {
                "Espace".to_string()
            } else {
                p.to_string()
            }
        })
        .collect::<Vec<_>>()
        .join(" + ")
}

/// Raccourcis demandés par les réglages : (touche, action, à quoi elle sert).
fn raccourcis_voulus(c: &Config) -> Vec<(String, Action, String)> {
    let mut v = Vec::new();
    if !c.raccourci_suivant.trim().is_empty() {
        v.push((c.raccourci_suivant.trim().to_string(), Action::Suivant, "perso suivant".to_string()));
    }
    if !c.raccourci_precedent.trim().is_empty() {
        v.push((c.raccourci_precedent.trim().to_string(), Action::Precedent, "perso précédent".to_string()));
    }
    for p in c.persos.iter().filter(|p| p.actif && !p.raccourci.trim().is_empty()) {
        v.push((p.raccourci.trim().to_string(), Action::Perso(p.nom.clone()), p.nom.clone()));
    }
    if !c.raccourci_recherche.trim().is_empty() {
        v.push((c.raccourci_recherche.trim().to_string(), Action::Recherche, "recherche rapide".to_string()));
    }
    if !c.raccourci_objectif.trim().is_empty() {
        v.push((c.raccourci_objectif.trim().to_string(), Action::Objectif, "objectif fait".to_string()));
    }
    if !c.raccourci_overlay.trim().is_empty() {
        v.push((c.raccourci_overlay.trim().to_string(), Action::Overlay, "cacher / montrer l'overlay".to_string()));
    }
    if !c.raccourci_clic_travers.trim().is_empty() {
        v.push((c.raccourci_clic_travers.trim().to_string(), Action::ClicTravers, "clic à travers".to_string()));
    }
    v
}

/// Active les raccourcis des réglages. Ceux qui marchent restent actifs même si d'autres
/// échouent ; l'erreur explique lesquels posent problème.
fn appliquer_raccourcis(app: &AppHandle, c: &Config) -> Result<(), String> {
    let gs = app.global_shortcut();
    let _ = gs.unregister_all();
    let mut actifs: Vec<(Shortcut, Action, String)> = Vec::new();
    let mut problemes: Vec<String> = Vec::new();
    let mut refuses: Vec<String> = Vec::new();
    for (texte, action, pour) in raccourcis_voulus(c) {
        let raccourci: Shortcut = match texte.parse() {
            Ok(r) => r,
            Err(_) => {
                problemes.push(format!("Le raccourci « {} » ({pour}) n'est pas reconnu", joli(&texte)));
                continue;
            }
        };
        if actifs.iter().any(|(r, _, _)| *r == raccourci) {
            problemes.push(format!("La même touche est utilisée deux fois ({})", joli(&texte)));
            continue;
        }
        match gs.register(raccourci) {
            Ok(()) => actifs.push((raccourci, action, texte)),
            Err(e) => {
                config::journal(&format!("Raccourci {texte} refusé par Windows : {e}"));
                refuses.push(joli(&texte));
            }
        }
    }
    *app.state::<Etat>().raccourcis.lock().unwrap() = actifs;
    if !refuses.is_empty() {
        problemes.push(format!(
            "Windows refuse ces touches, déjà prises par une autre appli : {}. Les autres marchent.",
            refuses.join(", ")
        ));
    }
    if problemes.is_empty() {
        Ok(())
    } else {
        Err(problemes.join(" · "))
    }
}

fn sur_raccourci(app: &AppHandle, raccourci: &Shortcut, evenement: ShortcutEvent) {
    if !matches!(evenement.state(), ShortcutState::Pressed) {
        return;
    }
    let etat = app.state::<Etat>();
    let trouve = etat
        .raccourcis
        .lock()
        .unwrap()
        .iter()
        .find(|(r, _, _)| r == raccourci)
        .map(|(_, a, t)| (a.clone(), t.clone()));
    let Some((action, texte)) = trouve else { return };
    if etat.capture.load(Ordering::SeqCst) {
        // Une case attend une touche : on lui donne celle-ci au lieu de changer de perso.
        let _ = app.emit("touche-capturee", texte);
        return;
    }
    let resultat = match action {
        Action::Suivant => changer(app, 1),
        Action::Precedent => changer(app, -1),
        Action::Perso(nom) => aller_vers(app, &nom),
        Action::Recherche => basculer_recherche(app),
        // Le guide coche son 🎯 (il connaît la quête et l'objectif) ; rien n'est envoyé au jeu.
        Action::Objectif => app.emit("objectif-fait-touche", ()).map_err(|e| e.to_string()),
        Action::Overlay => {
            basculer_overlay(app);
            Ok(())
        }
        Action::ClicTravers => {
            let actif = !app.state::<Etat>().config.lock().unwrap().overlay_clic_travers;
            changer_clic_travers(app, actif)
        }
    };
    if let Err(e) = resultat {
        let _ = app.emit("erreur", e);
    }
}

// ---------- Overlay : tout cacher / tout remontrer d'une touche ----------

/// Fenêtres par-dessus le jeu cachées par la touche (pour les remontrer à l'identique).
static OVERLAY_CACHE: Mutex<Vec<String>> = Mutex::new(Vec::new());
const FENETRES_OVERLAY: [&str; 6] = ["barre", "guide", "pl", "chasse", "carte", "vignettes"];

/// Cache toutes les fenêtres en jeu ouvertes, ou remontre celles qu'on avait cachées.
/// Action de Kompagnon seulement : rien n'est envoyé au jeu. Les réglages ne changent pas.
fn basculer_overlay(app: &AppHandle) {
    let mut cache = OVERLAY_CACHE.lock().unwrap();
    if cache.is_empty() {
        for label in FENETRES_OVERLAY {
            if let Some(f) = app.get_webview_window(label) {
                if f.is_visible().unwrap_or(false) {
                    let _ = f.hide();
                    cache.push(label.to_string());
                }
            }
        }
        let _ = app.emit("overlay-cache", true);
    } else {
        for label in cache.drain(..) {
            if let Some(f) = app.get_webview_window(&label) {
                let _ = f.show();
            }
        }
        let _ = app.emit("overlay-cache", false);
    }
}

// ---------- Overlay compact, opacité, clic à travers ----------

/// Fenêtres qui laissent passer la souris en mode « clic à travers ». La barre reste cliquable :
/// c'est par elle (bouton 👻), la touche ou l'icône près de l'horloge qu'on le coupe.
const FENETRES_TRAVERSABLES: [&str; 5] = ["guide", "pl", "chasse", "carte", "vignettes"];

fn appliquer_clic_travers(app: &AppHandle, actif: bool) {
    for label in FENETRES_TRAVERSABLES {
        if let Some(f) = app.get_webview_window(label) {
            let _ = f.set_ignore_cursor_events(actif);
        }
    }
}

fn changer_clic_travers(app: &AppHandle, actif: bool) -> Result<(), String> {
    appliquer_clic_travers(app, actif);
    modifier_config(app, |c| c.overlay_clic_travers = actif)?;
    let _ = app.emit("clic-travers", actif);
    Ok(())
}

/// Clic à travers (case de l'onglet Outils, bouton 👻 de la barre).
#[tauri::command]
fn reglage_clic_travers(app: AppHandle, actif: bool) -> Result<(), String> {
    changer_clic_travers(&app, actif)
}

/// Overlay compact et opacité commune des fenêtres en jeu (appliqués tout de suite).
#[tauri::command]
fn reglage_overlay(app: AppHandle, compact: bool, opacite: u32) -> Result<(), String> {
    modifier_config(&app, |c| {
        c.overlay_compact = compact;
        c.overlay_opacite = opacite.clamp(20, 100);
    })
    .map(|_| ())
}

/// Détection de donjon : « suggerer », « auto » ou « desactive ».
#[tauri::command]
fn reglage_donjon_detection(app: AppHandle, mode: String) -> Result<(), String> {
    let mode = match mode.as_str() {
        "auto" | "desactive" => mode,
        _ => "suggerer".to_string(),
    };
    modifier_config(&app, |c| c.donjon_detection = mode).map(|_| ())
}

/// Ouvre Kompagnon sur la fiche d'un donjon (bouton ⚔ de la barre, bannière de la carte).
#[tauri::command]
fn donjon_ouvrir_fiche(app: AppHandle, id: i64) {
    ouvrir_kompagnon(app.clone(), Some("donjons".into()));
    let _ = app.emit_to("main", "donjon-ouvrir", id);
}

/// « Ancienne interface » (temporaire) : tout sur une page, sans onglets.
#[tauri::command]
fn reglage_ancienne_interface(app: AppHandle, active: bool) -> Result<(), String> {
    modifier_config(&app, |c| c.ancienne_interface = active).map(|_| ())
}

// ---------- Barre flottante : aimant des bords ----------

/// Où coller la barre lâchée à (x, y) de taille (l, h) sur un écran (ex, ey, el, eh) :
/// nouvelle position et bord touché, si elle est à moins de `seuil` pixels d'un bord.
pub fn aimanter(x: i32, y: i32, l: i32, h: i32, ecran: (i32, i32, i32, i32), seuil: i32) -> Option<(i32, i32, &'static str)> {
    let (ex, ey, el, eh) = ecran;
    let gauche = x - ex;
    let droite = ex + el - (x + l);
    let haut = y - ey;
    let bas = ey + eh - (y + h);
    let min = gauche.min(droite).min(haut).min(bas);
    if min > seuil {
        return None;
    }
    let cx = x.clamp(ex, (ex + el - l).max(ex));
    let cy = y.clamp(ey, (ey + eh - h).max(ey));
    Some(if min == gauche {
        (ex, cy, "gauche")
    } else if min == droite {
        (ex + el - l, cy, "droite")
    } else if min == haut {
        (cx, ey, "haut")
    } else {
        (cx, ey + eh - h, "bas")
    })
}

static BARRE_DEPLACEMENT: AtomicU64 = AtomicU64::new(0);
/// Moment (ms) du dernier changement de sens de la barre (bouton ⇅ ou aimant). Pendant 2 s
/// ensuite, les déplacements dus au redimensionnement ne relancent pas l'aimant : avant la
/// 0.59.7, la barre basculait vertical / horizontal en boucle (vu par Kevin).
static BARRE_SENS_CHANGE: AtomicU64 = AtomicU64::new(0);
const BARRE_SENS_PAUSE_MS: u64 = 2000;

fn maintenant_ms() -> u64 {
    std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).map(|d| d.as_millis() as u64).unwrap_or(0)
}

/// L'aimant peut-il agir maintenant ? (pas juste après un changement de sens)
pub fn aimant_permis(maintenant: u64, dernier_changement_sens: u64) -> bool {
    maintenant.saturating_sub(dernier_changement_sens) >= BARRE_SENS_PAUSE_MS
}

/// La barre vient de bouger : 400 ms après le dernier mouvement, on la colle au bord le plus
/// proche (s'il est tout près) et elle se met dans le bon sens (verticale sur les côtés).
fn barre_deplacee(app: &AppHandle) {
    if !app.state::<Etat>().config.lock().unwrap().barre_aimantee {
        return;
    }
    let n = BARRE_DEPLACEMENT.fetch_add(1, Ordering::SeqCst) + 1;
    let app = app.clone();
    std::thread::spawn(move || {
        std::thread::sleep(std::time::Duration::from_millis(400));
        if BARRE_DEPLACEMENT.load(Ordering::SeqCst) != n {
            return;
        }
        if !aimant_permis(maintenant_ms(), BARRE_SENS_CHANGE.load(Ordering::SeqCst)) {
            return;
        }
        let Some(f) = app.get_webview_window("barre") else { return };
        let (Ok(pos), Ok(taille)) = (f.outer_position(), f.outer_size()) else { return };
        let Some(ecran) = f.current_monitor().ok().flatten() else { return };
        let zone = ecran.work_area();
        let seuil = (24.0 * ecran.scale_factor()) as i32;
        let r = aimanter(
            pos.x,
            pos.y,
            taille.width as i32,
            taille.height as i32,
            (zone.position.x, zone.position.y, zone.size.width as i32, zone.size.height as i32),
            seuil,
        );
        let Some((x, y, bord)) = r else { return };
        if (x, y) != (pos.x, pos.y) {
            BARRE_DEPLACEMENT.fetch_add(1, Ordering::SeqCst); // notre propre déplacement ne relance pas l'aimant
            let _ = f.set_position(tauri::PhysicalPosition::new(x, y));
        }
        let verticale = bord == "gauche" || bord == "droite";
        let change = app.state::<Etat>().config.lock().unwrap().barre_verticale != verticale;
        if change {
            BARRE_SENS_CHANGE.store(maintenant_ms(), Ordering::SeqCst);
            let _ = modifier_config(&app, |c| c.barre_verticale = verticale);
        }
    });
}

/// État de la barre (réduite / normale / étendue), choisi depuis la barre.
#[tauri::command]
fn reglage_barre_etat(app: AppHandle, etat: String) -> Result<(), String> {
    if !["reduite", "normale", "etendue"].contains(&etat.as_str()) {
        return Err("État de barre inconnu.".into());
    }
    modifier_config(&app, |c| {
        c.barre_compacte = etat == "reduite";
        c.barre_etat = etat;
    })
    .map(|_| ())
}

/// Options de la barre (onglet Outils) : repli automatique, boutons et leur ordre, aimant.
#[tauri::command]
fn reglage_barre_options(app: AppHandle, repli_s: u32, boutons: Vec<String>, aimantee: bool) -> Result<(), String> {
    modifier_config(&app, |c| {
        c.barre_repli_s = repli_s;
        c.barre_boutons = boutons;
        c.barre_aimantee = aimantee;
        c.reparer();
    })
    .map(|_| ())
}

/// Bouton ☰ de la barre : ouvre la fenêtre principale, sur un onglet précis si demandé.
#[tauri::command]
fn ouvrir_kompagnon(app: AppHandle, onglet: Option<String>) {
    montrer_principale(&app);
    if let Some(o) = onglet {
        let _ = app.emit_to("main", "ouvrir-onglet", o);
    }
}

// ---------- Recherche rapide (Ctrl+Espace) ----------

/// Fenêtre au premier plan juste avant l'ouverture de la recherche (souvent un Dofus).
static AVANT_RECHERCHE: Mutex<Option<isize>> = Mutex::new(None);

/// Ouvre la barre de recherche (ou la ferme si elle est déjà ouverte).
fn basculer_recherche(app: &AppHandle) -> Result<(), String> {
    let f = app.get_webview_window("recherche").ok_or("Fenêtre de recherche introuvable")?;
    if f.is_visible().unwrap_or(false) {
        return fermer_recherche_et_revenir(app, false);
    }
    *AVANT_RECHERCHE.lock().unwrap() = fenetres::fenetre_devant();
    // En haut au centre de l'écran où se trouve la souris (là où on joue).
    let ecran = app
        .cursor_position()
        .ok()
        .and_then(|c| app.monitor_from_point(c.x, c.y).ok().flatten())
        .or_else(|| f.primary_monitor().ok().flatten());
    if let Some(e) = ecran {
        let (pos, taille) = (e.position(), e.size());
        let largeur = f.outer_size().map(|t| t.width as i32).unwrap_or((560.0 * e.scale_factor()) as i32);
        let x = pos.x + (taille.width as i32 - largeur) / 2;
        let y = pos.y + (taille.height as f64 * 0.18) as i32;
        let _ = f.set_position(tauri::PhysicalPosition::new(x, y));
    }
    let _ = f.show();
    let _ = f.set_focus();
    #[cfg(windows)]
    if let Ok(h) = f.hwnd() {
        if fenetres::fenetre_devant() != Some(h.0 as isize) {
            let _ = fenetres::activer(h.0 as isize);
        }
    }
    let _ = app.emit_to("recherche", "recherche-ouverte", ());
    Ok(())
}

/// Cache la barre ; `revenir` = remettre devant la fenêtre d'avant (pour coller le /travel).
fn fermer_recherche_et_revenir(app: &AppHandle, revenir: bool) -> Result<(), String> {
    if let Some(f) = app.get_webview_window("recherche") {
        let _ = f.hide();
    }
    let avant = AVANT_RECHERCHE.lock().unwrap().take();
    if revenir {
        if let Some(h) = avant {
            let _ = fenetres::activer(h);
        }
    }
    Ok(())
}

#[tauri::command]
fn ouvrir_recherche(app: AppHandle) -> Result<(), String> {
    let deja = app.get_webview_window("recherche").and_then(|f| f.is_visible().ok()).unwrap_or(false);
    if deja {
        Ok(())
    } else {
        basculer_recherche(&app)
    }
}

/// Copie le /travel choisi, ferme la barre et rend la main au jeu.
#[tauri::command]
fn choisir_resultat(app: AppHandle, texte: String) -> Result<(), String> {
    fenetres::copier_texte(&texte)?;
    fermer_recherche_et_revenir(&app, true)
}

/// La barre de recherche prend la hauteur de son contenu (pixels CSS).
#[tauri::command]
fn ajuster_recherche(app: AppHandle, hauteur: f64) -> Result<(), String> {
    let f = app.get_webview_window("recherche").ok_or("Fenêtre de recherche introuvable")?;
    let largeur = f
        .inner_size()
        .ok()
        .zip(f.scale_factor().ok())
        .map(|(t, e)| t.width as f64 / e)
        .unwrap_or(560.0);
    f.set_size(LogicalSize::new(largeur, hauteur.clamp(60.0, 700.0))).map_err(|e| e.to_string())
}

#[tauri::command]
fn fermer_recherche(app: AppHandle) -> Result<(), String> {
    fermer_recherche_et_revenir(&app, true)
}

// ---------- Commandes de l'interface ----------

#[tauri::command]
fn lister_fenetres(app: AppHandle) -> Vec<FenetreDofus> {
    let fenetres = fenetres::lister();
    ajouter_nouveaux(&app, &fenetres);
    fenetres
}

#[tauri::command]
fn lire_config(etat: State<'_, Etat>) -> Config {
    etat.config.lock().unwrap().clone()
}

#[tauri::command]
fn enregistrer_config(app: AppHandle, etat: State<'_, Etat>, config: Config) -> Result<(), String> {
    let mut nouvelle = config;
    let cle = par_perso::cle(perso_suivi(&etat).as_deref());
    {
        // Réglages que la fenêtre principale ne modifie pas : ceux de l'appli font foi.
        let actuelle = etat.config.lock().unwrap();
        nouvelle.barre_compacte = actuelle.barre_compacte;
        nouvelle.barre_verticale = actuelle.barre_verticale;
        nouvelle.opacite_guide = actuelle.opacite_guide;
        nouvelle.voix_guide = actuelle.voix_guide;
        nouvelle.voix_nom = actuelle.voix_nom.clone();
        nouvelle.annonce_tour = actuelle.annonce_tour;
        nouvelle.vignettes_verticale = actuelle.vignettes_verticale;
        nouvelle.vignettes_taille = actuelle.vignettes_taille;
        nouvelle.fermeture = actuelle.fermeture.clone();
        nouvelle.maj_auto = actuelle.maj_auto;
        nouvelle.maj_auto_sauf = actuelle.maj_auto_sauf.clone();
        // Cases appliquées tout de suite (reglage_surveillance).
        nouvelle.garde_deco = actuelle.garde_deco;
        nouvelle.anti_veille = actuelle.anti_veille;
        nouvelle.anti_veille_ecran = actuelle.anti_veille_ecran;
        nouvelle.rappel_pause_min = actuelle.rappel_pause_min;
        nouvelle.notif_sujet = actuelle.notif_sujet.clone();
        nouvelle.notif_deco = actuelle.notif_deco;
        nouvelle.notif_tour = actuelle.notif_tour;
        nouvelle.notif_absent_min = actuelle.notif_absent_min;
        // Guide et chasse : la case vaut pour le perso qu'on joue, les autres gardent leur état.
        nouvelle.guide_persos = actuelle.guide_persos.clone();
        nouvelle.chasse_persos = actuelle.chasse_persos.clone();
        if nouvelle.overlays_par_perso {
            if nouvelle.guide_visible != actuelle.guide_visible || !actuelle.overlays_par_perso {
                par_perso::noter(&mut nouvelle.guide_persos, &cle, nouvelle.guide_visible);
            }
            if nouvelle.chasse_visible != actuelle.chasse_visible || !actuelle.overlays_par_perso {
                par_perso::noter(&mut nouvelle.chasse_persos, &cle, nouvelle.chasse_visible);
            }
        }
        if nouvelle.maj_url.trim().is_empty() {
            nouvelle.maj_url = actuelle.maj_url.clone();
        }
    }
    nouvelle.reparer();
    let raccourcis = appliquer_raccourcis(&app, &nouvelle);
    *etat.config.lock().unwrap() = nouvelle.clone();
    son::regler(son::Reglages::depuis(&nouvelle));
    let enregistre = sauver_et_diffuser(&app, &nouvelle);
    appliquer_overlays(&app, &nouvelle);
    enregistre?;
    raccourcis
}

#[tauri::command]
fn aller_a(app: AppHandle, nom: String) -> Result<(), String> {
    aller_vers(&app, &nom)
}

/// Perso au premier plan ; sinon le dernier perso passé devant, s'il est toujours connecté.
#[tauri::command]
fn perso_devant(etat: State<'_, Etat>) -> Option<String> {
    perso_suivi(&etat)
}

#[tauri::command]
fn classer_selon_combat(app: AppHandle, etat: State<'_, Etat>) -> Result<String, String> {
    let ordre = etat.combat.lock().unwrap().ordre.clone().ok_or_else(|| {
        "Aucun combat observé pour l'instant. Fais un combat (laisse passer 2 tours) et l'ordre s'apprendra tout seul."
            .to_string()
    })?;
    let copie = {
        let mut c = etat.config.lock().unwrap();
        ranger_selon_combat(&mut c.persos, &ordre);
        c.clone()
    };
    sauver_et_diffuser(&app, &copie)?;
    let noms: Vec<String> =
        copie.persos.iter().filter(|p| ordre.iter().any(|o| meme_nom(o, &p.nom))).map(|p| p.nom.clone()).collect();
    Ok(format!("Team classée selon le combat : {}", noms.join(" → ")))
}

#[tauri::command]
fn suspendre_raccourcis(etat: State<'_, Etat>) {
    etat.capture.store(true, Ordering::SeqCst);
}

#[tauri::command]
fn reprendre_raccourcis(etat: State<'_, Etat>) {
    etat.capture.store(false, Ordering::SeqCst);
}

#[tauri::command]
fn journal(texte: String) {
    let texte: String = texte.chars().take(2000).collect();
    config::journal(&format!("[interface] {texte}"));
}

/// La barre prend la taille de son contenu (mesurée par la page, en pixels CSS).
#[tauri::command]
fn ajuster_barre(app: AppHandle, largeur: f64, hauteur: f64) -> Result<(), String> {
    let barre = app.get_webview_window("barre").ok_or("Barre introuvable")?;
    let (l, h) = (largeur.clamp(40.0, 4000.0), hauteur.clamp(20.0, 3000.0));
    barre.set_size(LogicalSize::new(l, h)).map_err(|e| e.to_string())?;
    if mode_test() {
        let obtenue = barre
            .inner_size()
            .ok()
            .zip(barre.scale_factor().ok())
            .map(|(t, e)| format!("{:.0}x{:.0}", t.width as f64 / e, t.height as f64 / e))
            .unwrap_or_default();
        config::journal(&format!("[test] barre demandée {l:.0}x{h:.0}, obtenue {obtenue}"));
    }
    Ok(())
}

/// Le panneau des vignettes prend la taille de son contenu (pixels CSS).
#[tauri::command]
fn ajuster_vignettes(app: AppHandle, largeur: f64, hauteur: f64) -> Result<(), String> {
    let f = app.get_webview_window("vignettes").ok_or("Panneau des vignettes introuvable")?;
    let (l, h) = (largeur.clamp(60.0, 6000.0), hauteur.clamp(40.0, 4000.0));
    f.set_size(LogicalSize::new(l, h)).map_err(|e| e.to_string())
}

#[tauri::command]
fn afficher_vignettes(app: AppHandle, visible: bool) -> Result<(), String> {
    basculer(&app, "vignettes", visible)
}

/// Réglages du panneau des vignettes changés depuis le panneau lui-même.
#[tauri::command]
fn reglage_vignettes(app: AppHandle, verticale: bool, taille: u32, cacher_actif: bool) -> Result<(), String> {
    modifier_config(&app, |c| {
        c.vignettes_verticale = verticale;
        c.vignettes_taille = taille.clamp(120, 480);
        c.vignettes_cacher_actif = cacher_actif;
    })
    .map(|_| ())
}

#[tauri::command]
fn reglage_barre(app: AppHandle, compacte: bool, verticale: bool) -> Result<(), String> {
    BARRE_SENS_CHANGE.store(maintenant_ms(), Ordering::SeqCst);
    modifier_config(&app, |c| {
        c.barre_compacte = compacte;
        c.barre_verticale = verticale;
    })
    .map(|_| ())
}

#[tauri::command]
fn afficher_guide(app: AppHandle, visible: bool) -> Result<(), String> {
    basculer(&app, "guide", visible)
}

#[tauri::command]
fn afficher_pl(app: AppHandle, visible: bool) -> Result<(), String> {
    basculer(&app, "pl", visible)
}

#[tauri::command]
fn afficher_chasse(app: AppHandle, visible: bool) -> Result<(), String> {
    basculer(&app, "chasse", visible)
}

#[tauri::command]
fn afficher_carte(app: AppHandle, visible: bool) -> Result<(), String> {
    basculer(&app, "carte", visible)
}

#[tauri::command]
fn opacite_guide(app: AppHandle, valeur: f64) -> Result<(), String> {
    let v = (valeur.round() as i64).clamp(20, 100) as u32;
    modifier_config(&app, |c| c.opacite_guide = v).map(|_| ())
}

/// Cadres de couleur autour des fenêtres Dofus : activés ou non, et place du nom.
#[tauri::command]
fn reglage_cadres(app: AppHandle, visibles: bool, position: Option<String>) -> Result<(), String> {
    modifier_config(&app, |c| {
        c.cadres_visibles = visibles;
        if let Some(p) = position {
            if config::POSITIONS_NOM.contains(&p.as_str()) {
                c.nom_cadres = p;
            }
        }
    })
    .map(|_| ())
}

/// Couleur du cadre d'un perso (« #rrggbb »).
#[tauri::command]
fn couleur_perso(app: AppHandle, nom: String, couleur: String) -> Result<(), String> {
    let couleur = config::couleur_valide(&couleur).ok_or("Couleur invalide")?;
    modifier_config(&app, |c| {
        if let Some(p) = c.persos.iter_mut().find(|p| meme_nom(&p.nom, &nom)) {
            p.couleur = couleur;
        }
    })
    .map(|_| ())
}

/// Narration du guide : activée ou non, et voix choisie (sauvé dans config.json).
#[tauri::command]
fn reglage_voix(app: AppHandle, active: bool, nom: Option<String>) -> Result<(), String> {
    modifier_config(&app, |c| {
        c.voix_guide = active;
        if let Some(n) = nom {
            c.voix_nom = n.trim().chars().take(200).collect();
        }
    })
    .map(|_| ())
}

/// Mixeur de son : case, volume en arrière-plan et durée des fondus (tout de suite, sauvé).
#[tauri::command]
fn reglage_mixeur(app: AppHandle, actif: bool, niveau: u8, fondu_ms: u32) -> Result<(), String> {
    let c = modifier_config(&app, |c| {
        c.mixeur_actif = actif;
        c.mixeur_niveau = niveau.min(son::NIVEAU_MAX);
        c.mixeur_fondu_ms = fondu_ms.clamp(son::FONDU_MIN, son::FONDU_MAX);
    })?;
    son::regler(son::Reglages::depuis(&c));
    Ok(())
}

/// Profil de son d'un perso : « ne pas baisser » et/ou volume à lui (None = réglage général).
#[tauri::command]
fn reglage_mixeur_perso(app: AppHandle, nom: String, jamais_baisser: bool, niveau: Option<u8>) -> Result<(), String> {
    let nom = nom.trim().to_string();
    if nom.is_empty() {
        return Err("Perso sans nom".into());
    }
    let c = modifier_config(&app, |c| {
        c.mixeur_persos.retain(|n, _| !meme_nom(n, &nom));
        if jamais_baisser || niveau.is_some() {
            let niveau = niveau.map(|n| n.min(son::NIVEAU_MAX));
            c.mixeur_persos.insert(nom.clone(), son::ProfilSon { jamais_baisser, niveau });
        }
    })?;
    son::regler(son::Reglages::depuis(&c));
    Ok(())
}

/// « Pause du mixeur » : tout le monde retrouve son volume, sans toucher aux réglages.
fn changer_pause_mixeur(app: &AppHandle, pause: bool) {
    let reglages = son::Reglages::depuis(&app.state::<Etat>().config.lock().unwrap());
    son::mettre_en_pause(pause, reglages);
    let _ = app.emit("mixeur-pause", pause);
}

#[tauri::command]
fn pause_mixeur(app: AppHandle, pause: bool) -> bool {
    changer_pause_mixeur(&app, pause);
    pause
}

/// Ce que fait le mixeur en ce moment : pause, et volume actuel de chaque perso.
#[tauri::command]
fn etat_mixeur() -> Value {
    json!({ "pause": son::en_pause(), "persos": son::etat() })
}

/// Annonce parlée du tour en combat (case de la fenêtre principale, appliquée tout de suite).
#[tauri::command]
fn reglage_annonce_tour(app: AppHandle, active: bool) -> Result<(), String> {
    modifier_config(&app, |c| c.annonce_tour = active).map(|_| ())
}

/// « Mise à jour automatique au lancement » (case des Réglages, appliquée tout de suite).
#[tauri::command]
fn reglage_maj_auto(app: AppHandle, active: bool) -> Result<(), String> {
    modifier_config(&app, |c| c.maj_auto = active).map(|_| ())
}

/// Position auto (lecture du coin de l'écran de Dofus), case de la mini-map.
#[tauri::command]
fn reglage_position_auto(app: AppHandle, active: bool) -> Result<(), String> {
    modifier_config(&app, |c| c.position_auto = active).map(|_| ())
}

/// Que faire du bouton ✕ de la fenêtre principale (réglage « Quand je ferme la fenêtre »).
#[tauri::command]
fn reglage_fermeture(app: AppHandle, choix: String) -> Result<(), String> {
    let choix = choix_de_fermeture(&choix)?;
    modifier_config(&app, |c| c.fermeture = choix.into()).map(|_| ())
}

fn choix_de_fermeture(choix: &str) -> Result<&'static str, String> {
    match choix {
        "demander" => Ok("demander"),
        "reduire" => Ok("reduire"),
        "quitter" => Ok("quitter"),
        _ => Err(format!("Choix de fermeture inconnu : {choix}")),
    }
}

/// Réponse au pop-up « Réduire / Quitter » (bouton ✕ de la fenêtre principale).
#[tauri::command]
fn choix_fermeture(app: AppHandle, choix: String, retenir: bool) -> Result<(), String> {
    let choix = choix_de_fermeture(&choix)?;
    if choix == "demander" {
        return Err("Choix de fermeture inconnu : demander".into());
    }
    if retenir {
        modifier_config(&app, |c| c.fermeture = choix.into())?;
    }
    fermer_principale(&app, choix);
    Ok(())
}

/// « reduire » : la fenêtre se cache, Kompagnon reste près de l'horloge. « quitter » : fin.
fn fermer_principale(app: &AppHandle, choix: &str) {
    if choix == "quitter" {
        quitter_kompagnon(app);
    } else if let Some(f) = app.get_webview_window("main") {
        let _ = f.hide();
    }
}

fn quitter_kompagnon(app: &AppHandle) {
    placement::sauver_maintenant(app);
    surveillance::sauver_maintenant(app);
    config::journal("Fermeture de Kompagnon");
    app.exit(0);
}

#[tauri::command]
fn copier(texte: String) -> Result<(), String> {
    fenetres::copier_texte(&texte)
}

#[tauri::command]
fn ouvrir_lien(url: String) -> Result<(), String> {
    let url = url.trim();
    if !url.starts_with("https://") || url.chars().any(|c| c.is_whitespace() || c == '"') {
        return Err("Lien refusé.".into());
    }
    fenetres::ouvrir(url).map_err(|e| format!("Navigateur non ouvert : {e}"))
}

#[tauri::command]
fn ouvrir_dossier_config(app: AppHandle) -> Result<(), String> {
    let dossier = config::dossier(&app).map_err(|_| "Dossier introuvable".to_string())?;
    fenetres::ouvrir(&dossier.to_string_lossy()).map_err(|e| format!("Impossible d'ouvrir le dossier : {e}"))
}

#[tauri::command]
fn version_actuelle() -> &'static str {
    VERSION
}

// ---------- Fichiers de données (guide, carnet PL, chasse) ----------

/// Lit un fichier de données. S'il est abîmé, une copie est gardée de côté (nom.abime)
/// avant de repartir de zéro : rien n'est perdu.
fn lire_fichier(app: &AppHandle, nom: &str, defaut: Value) -> Value {
    if let Some(v) = config::lire_json(app, nom) {
        return v;
    }
    if let Ok(d) = config::dossier(app) {
        let chemin = d.join(nom);
        let abime = d.join(format!("{nom}.abime"));
        if chemin.exists() && !abime.exists() {
            let _ = std::fs::copy(&chemin, &abime);
            config::journal(&format!("{nom} illisible : copie gardée dans {nom}.abime"));
        }
    }
    defaut
}

fn ecrire_fichier(app: &AppHandle, nom: &str, valeur: &Value) -> Result<(), String> {
    config::ecrire_json(app, nom, valeur).map_err(|e| format!("Non enregistré : {e}"))
}

#[tauri::command]
fn lire_progression(app: AppHandle) -> Value {
    lire_fichier(&app, "progression.json", json!({}))
}

#[tauri::command]
fn ecrire_progression(app: AppHandle, progression: Value) -> Result<(), String> {
    config::ecrire_json(&app, "progression.json", &progression).map_err(|e| format!("Progression non enregistrée : {e}"))
}

#[tauri::command]
fn lire_pl(app: AppHandle) -> Value {
    let mut carnet = lire_fichier(&app, "pl.json", json!({}));
    if !carnet.is_object() {
        carnet = json!({});
    }
    let o = carnet.as_object_mut().expect("objet");
    o.entry("session").or_insert(Value::Null);
    o.entry("archives").or_insert_with(|| json!([]));
    o.entry("suivis").or_insert_with(|| json!([]));
    carnet
}

#[tauri::command]
fn ecrire_pl(app: AppHandle, carnet: Value) -> Result<(), String> {
    config::ecrire_json(&app, "pl.json", &carnet).map_err(|e| format!("Carnet non enregistré : {e}"))
}

#[tauri::command]
fn lire_chasse(app: AppHandle) -> Value {
    lire_fichier(&app, "chasse.json", json!({}))
}

#[tauri::command]
fn ecrire_chasse(app: AppHandle, carnet: Value) -> Result<(), String> {
    config::ecrire_json(&app, "chasse.json", &carnet).map_err(|e| format!("Chasse non enregistrée : {e}"))
}

/// Données partagées du guide (positions notées par la team).
fn fichier_de_donnees(nom: &str) -> Result<&'static str, String> {
    match nom {
        "positions" => Ok("positions.json"),
        "notes" => Ok("notes-persos.json"),
        "checklist" => Ok("checklist.json"),
        _ => Err("Fichier inconnu".into()),
    }
}

#[tauri::command]
fn lire_donnees(app: AppHandle, nom: String) -> Result<Value, String> {
    Ok(lire_fichier(&app, fichier_de_donnees(&nom)?, json!({})))
}

#[tauri::command]
fn ecrire_donnees(app: AppHandle, nom: String, valeur: Value) -> Result<(), String> {
    ecrire_fichier(&app, fichier_de_donnees(&nom)?, &valeur)
}

// ---------- Icône près de l'horloge ----------

fn creer_icone(app: &AppHandle) -> tauri::Result<()> {
    let afficher = MenuItem::with_id(app, "afficher", "Afficher Kompagnon", true, None::<&str>)?;
    let barre = MenuItem::with_id(app, "barre", "Afficher / cacher la barre de la team", true, None::<&str>)?;
    let guide = MenuItem::with_id(app, "guide", "Afficher / cacher le guide", true, None::<&str>)?;
    let pl = MenuItem::with_id(app, "pl", "Afficher / cacher le carnet PL", true, None::<&str>)?;
    let chasse = MenuItem::with_id(app, "chasse", "Afficher / cacher la chasse au trésor", true, None::<&str>)?;
    let carte = MenuItem::with_id(app, "carte", "Afficher / cacher la mini-map", true, None::<&str>)?;
    let recherche = MenuItem::with_id(app, "recherche", "Recherche rapide (monstre, donjon, PNJ…)", true, None::<&str>)?;
    let vignettes = MenuItem::with_id(app, "vignettes", "Afficher / cacher les vignettes live", true, None::<&str>)?;
    let mixeur = MenuItem::with_id(app, "mixeur", "Pause / reprise du mixeur de son", true, None::<&str>)?;
    let travers = MenuItem::with_id(app, "clic-travers", "Clic à travers l'overlay (oui / non)", true, None::<&str>)?;
    let dossier = MenuItem::with_id(app, "dossier", "Ouvrir le dossier de Kompagnon", true, None::<&str>)?;
    let quitter = MenuItem::with_id(app, "quitter", "Quitter Kompagnon", true, None::<&str>)?;
    let separateur1 = PredefinedMenuItem::separator(app)?;
    let separateur2 = PredefinedMenuItem::separator(app)?;
    let menu = Menu::with_items(
        app,
        &[&afficher, &separateur1, &recherche, &barre, &vignettes, &guide, &pl, &chasse, &carte, &mixeur, &travers, &dossier, &separateur2, &quitter],
    )?;
    let mut icone = TrayIconBuilder::with_id("kompagnon")
        .tooltip(format!("Kompagnon {VERSION}"))
        .menu(&menu)
        .show_menu_on_left_click(false)
        .on_menu_event(|app, evenement| match evenement.id().as_ref() {
            "afficher" => montrer_principale(app),
            "recherche" => {
                if let Err(e) = ouvrir_recherche(app.clone()) {
                    config::journal(&e);
                }
            }
            "dossier" => {
                if let Err(e) = ouvrir_dossier_config(app.clone()) {
                    config::journal(&e);
                }
            }
            "quitter" => quitter_kompagnon(app),
            "mixeur" => changer_pause_mixeur(app, !son::en_pause()),
            "clic-travers" => {
                let actif = !app.state::<Etat>().config.lock().unwrap().overlay_clic_travers;
                if let Err(e) = changer_clic_travers(app, actif) {
                    config::journal(&e);
                }
            }
            label @ ("barre" | "guide" | "pl" | "chasse" | "carte" | "vignettes") => {
                let visible = !overlay_visible(&app.state::<Etat>().config.lock().unwrap(), label);
                if let Err(e) = basculer(app, label, visible) {
                    config::journal(&e);
                }
            }
            _ => {}
        })
        .on_tray_icon_event(|icone, evenement| {
            if let TrayIconEvent::Click { button: MouseButton::Left, button_state: MouseButtonState::Up, .. } = evenement {
                montrer_principale(icone.app_handle());
            }
        });
    if let Some(image) = app.default_window_icon() {
        icone = icone.icon(image.clone());
    }
    icone.build(app)?;
    Ok(())
}

// ---------- Démarrage ----------

/// Crée les fenêtres décrites dans tauri.conf.json (toutes en « create »: false).
fn creer_fenetres(app: &AppHandle) {
    for f in app.config().app.windows.iter() {
        if app.get_webview_window(&f.label).is_some() {
            continue;
        }
        if let Err(e) = tauri::WebviewWindowBuilder::from_config(app, f).and_then(|b| b.build()) {
            config::journal(&format!("Fenêtre {} impossible à créer : {e}", f.label));
        }
    }
}

fn demarrer(app: &AppHandle) {
    let mut config = config::charger(app);
    {
        let fenetres = fenetres::lister();
        let devant = perso_au_premier_plan(&config, &fenetres);
        preparer_par_perso(&mut config, devant.as_deref());
    }
    config::journal(&format!("Démarrage de Kompagnon {VERSION}"));
    // Mode sûr : crochet de panique + fonctions coupées après deux plantages de suite.
    sur::installer(app);
    if let Ok(d) = config::dossier(app) {
        dofusdb::cache::installer(app, d);
    }
    // Paquet de données téléchargé (positions, événements, mondes…) : avant toute lecture.
    donnees::installer(app);
    installation::nettoyer_au_demarrage();
    app.manage(Etat::new(config.clone()));
    app.manage(placement::Placements::default());
    app.manage(minuteurs::EtatMinuteurs::default());
    minuteurs::charger(app);
    app.manage(surveillance::EtatSurveillance::default());
    app.manage(position::EtatPosition::default());
    app.manage(equipe::EtatEquipe::default());
    surveillance::charger(app);
    // Les fenêtres ne sont créées qu'ICI, une fois l'état de l'appli prêt (« create »: false
    // dans tauri.conf.json). Avant la 0.54, Tauri les créait avant ce code : sous Windows, la
    // fenêtre principale pouvait demander ses réglages pendant que les 8 autres se créaient,
    // l'état n'existait pas encore, et elle affichait « ● Problème » (v0.53, 9 fenêtres).
    creer_fenetres(app);
    if config.overlay_clic_travers {
        appliquer_clic_travers(app, true);
    }
    recharger_ordre(app);

    if let Err(e) = appliquer_raccourcis(app, &config) {
        config::journal(&format!("Raccourcis non activés : {e}"));
        // La fenêtre principale n'écoute pas encore : on le lui dira dans 4 secondes.
        let app2 = app.clone();
        std::thread::spawn(move || {
            std::thread::sleep(Duration::from_secs(4));
            let _ = app2.emit("erreur", e);
        });
    }

    // Chaque fenêtre revient à sa place (ou prend une place par défaut).
    placement::charger(app);
    let mut decalage = 0;
    for label in ["main", "barre", "guide", "pl", "chasse", "carte", "alerte", "vignettes"] {
        if let Some(f) = app.get_webview_window(label) {
            // La barre, l'alerte et les vignettes prennent la taille de leur contenu.
            let avec_taille = label != "barre" && label != "alerte" && label != "vignettes";
            if !placement::restaurer(app, &f, avec_taille) && label != "main" {
                placement::placer_par_defaut(app, &f, decalage);
                decalage += 36;
            }
        }
    }
    if sur::autorisee("placement") {
        placement::sauver_regulierement(app.clone());
    }
    appliquer_overlays(app, &config);
    cadres::configurer(&config);
    if sur::autorisee("cadres") {
        cadres::demarrer();
    }

    if let Err(e) = creer_icone(app) {
        config::journal(&format!("Icône près de l'horloge impossible : {e}"));
    }

    if sur::autorisee("mixeur") {
        son::demarrer(son::Reglages::depuis(&config), config::dossier(app).ok());
    }
    if let Some(h) = fenetres::fenetre_devant() {
        son::fenetre_devant(h);
    }

    let (a1, a2, a3) = (app.clone(), app.clone(), app.clone());
    fenetres::ecouter(fenetres::Rappels {
        flash: Box::new(move |hwnd| sur_clignotement(&a1, hwnd)),
        activation: Box::new(move |hwnd| sur_activation(&a2, hwnd)),
        reveil: Box::new(move || montrer_principale(&a3)),
    });

    maj::surveiller(app.clone());
    donnees::demarrer(app);
    equipe::demarrer(app);
    // Détection de donjon : noms des donjons et de leurs sous-zones (essais espacés si hors ligne).
    {
        let app = app.clone();
        tauri::async_runtime::spawn(async move {
            for attente in [15u64, 120, 600, 3600] {
                tokio::time::sleep(std::time::Duration::from_secs(attente)).await;
                let etat = app.state::<Etat>();
                if donjons::preparer_detection(&etat.http, &etat.dofusdb).await {
                    break;
                }
            }
        });
    }
    if sur::autorisee("minuteurs") {
        minuteurs::surveiller(app.clone(), montrer_alerte);
    }
    if sur::autorisee("surveillance") {
        surveillance::demarrer(app.clone());
    }
    if sur::autorisee("position") {
        position::demarrer(app.clone());
            position::surveiller_fin(app.clone());
    }
    // Table zone → monde : fichier gardé, puis sous-zones de DofusDB une fois par semaine.
    let (a_mondes, client) = (app.clone(), app.state::<Etat>().http.clone());
    tauri::async_runtime::spawn(async move {
        if let Err(e) = mondes::mettre_a_jour(a_mondes, client, false).await {
            config::journal(&format!("Mondes : sous-zones de DofusDB pas mises à jour ({e}), table intégrée utilisée"));
        }
    });
}

fn main() {
    // Diagnostic : « Kompagnon.exe --test-voix » écrit test-voix.mp3 et test-voix.txt à côté de l'exe.
    if std::env::args().any(|a| a == "--test-voix") {
        voix::test_en_ligne_de_commande();
        return;
    }
    // Kompagnon tourne déjà : on le montre au lieu d'en lancer un deuxième.
    // Lancé par une mise à jour : on attend d'abord que l'ancien Kompagnon soit fermé.
    let apres_maj = installation::au_lancement();
    if !apres_maj && fenetres::autre_instance_reveillee() {
        return;
    }
    tauri::Builder::default()
        .plugin(tauri_plugin_global_shortcut::Builder::new().with_handler(sur_raccourci).build())
        .setup(|app| {
            demarrer(app.handle());
            Ok(())
        })
        .on_window_event(|fenetre, evenement| match evenement {
            WindowEvent::CloseRequested { api, .. } => {
                // Les fenêtres en jeu se cachent. Pour la principale, le réglage décide :
                // pop-up « Réduire / Quitter » (par défaut), ou le choix retenu.
                api.prevent_close();
                let app = fenetre.app_handle();
                if fenetre.label() == "main" {
                    let choix = app.state::<Etat>().config.lock().unwrap().fermeture.clone();
                    if choix == "demander" {
                        if fenetre.emit_to("main", "demander-fermeture", ()).is_err() {
                            let _ = fenetre.hide();
                        }
                    } else {
                        fermer_principale(app, &choix);
                    }
                } else if let Err(e) = basculer(app, fenetre.label(), false) {
                    config::journal(&e);
                }
            }
            WindowEvent::Resized(_) if fenetre.label() == "main" && fenetre.is_minimized().unwrap_or(false) => {
                // Réduire range aussi Kompagnon près de l'horloge.
                let _ = fenetre.hide();
            }
            // La recherche se ferme dès qu'on clique ailleurs, comme Spotlight.
            WindowEvent::Focused(false) if fenetre.label() == "recherche" => {
                let _ = fenetre.hide();
            }
            WindowEvent::Moved(_) | WindowEvent::Resized(_) if fenetre.label() == "recherche" => {}
            WindowEvent::Moved(_) if fenetre.label() == "barre" => {
                placement::noter(fenetre.app_handle(), fenetre);
                barre_deplacee(fenetre.app_handle());
            }
            WindowEvent::Moved(_) | WindowEvent::Resized(_) => placement::noter(fenetre.app_handle(), fenetre),
            _ => {}
        })
        .invoke_handler(tauri::generate_handler![
            lister_fenetres,
            lire_config,
            enregistrer_config,
            aller_a,
            perso_devant,
            classer_selon_combat,
            suspendre_raccourcis,
            reprendre_raccourcis,
            journal,
            ajuster_barre,
            reglage_barre,
            ajuster_vignettes,
            afficher_vignettes,
            reglage_vignettes,
            vignettes::placer_vignettes,
            afficher_guide,
            afficher_pl,
            afficher_chasse,
            afficher_carte,
            carte::carte_fond,
            carte::carte_zones,
            opacite_guide,
            reglage_voix,
            reglage_cadres,
            couleur_perso,
            reglage_mixeur,
            reglage_barre_etat,
            sur::mode_sur,
            donjons::donjons_liste,
            donjons::donjon_fiche,
            donjons::donjons_la_source,
            donnees::donnees_etat,
            donnees::donnees_verifier,
            donnees::donnees_revenir,
            donnees::donnees_integrees,
            dofusdb::etat_donnees,
            sur::reactiver_fonction,
            reglage_clic_travers,
            reglage_overlay,
            reglage_ancienne_interface,
            reglage_donjon_detection,
            donjon_ouvrir_fiche,
            soiree::parcours_soiree,
            equipe::equipe_etat,
            equipe::equipe_creer,
            equipe::equipe_rejoindre,
            equipe::equipe_accepter,
            equipe::equipe_expulser,
            equipe::equipe_regenerer,
            equipe::equipe_quitter,
            equipe::equipe_pause,
            equipe::equipe_perso,
            equipe::equipe_etape,
            equipe::equipe_message,
            reglage_barre_options,
            ouvrir_kompagnon,
            reglage_mixeur_perso,
            pause_mixeur,
            etat_mixeur,
            reglage_maj_auto,
            notif::tester_notif,
            notif::reglage_notif,
            installation::version_precedente,
            installation::revenir_version_precedente,
            installation::ouvrir_sauvegardes,
            reglage_annonce_tour,
            reglage_position_auto,
            position::position_monde,
            position::position_calibrer,
            position::position_journal,
            position::position_corriger,
            position::position_corrections,
            position::presse_papier_coordonnees,
            carte::carte_reperes,
            bestiaire::bestiaire_familles,
            bestiaire::bestiaire_monstres,
            bestiaire::bestiaire_monstre,
            position::position_oublier_correction,
            mondes::mondes_liste,
            mondes::mondes_recharger,
            reglage_fermeture,
            choix_fermeture,
            voix::lire_voix_naturelle,
            copier,
            ouvrir_lien,
            dpln::reponses_dialogue,
            forgemagie::fm_chercher,
            forgemagie::fm_objet,
            metiers::metiers_liste,
            metiers::metier_detail,
            ouvrir_dossier_config,
            version_actuelle,
            lire_progression,
            ecrire_progression,
            lire_pl,
            ecrire_pl,
            lire_chasse,
            ecrire_chasse,
            lire_donnees,
            ecrire_donnees,
            maj::verifier_maj,
            installation::installer_maj,
            installation::vient_d_etre_mis_a_jour,
            almanax::almanax,
            almanax::almanax_semaine,
            guide::chercher_quetes,
            guide::charger_quete,
            guide::resumes_quetes,
            guide::quetes_debloquees,
            guide::parcours_quete,
            guide::categories_quetes,
            guide::noms_objets,
            objets_quete::details_objets,
            objets_quete::aide_objectif,
            guide::verifier_positions,
            dofus::liste_dofus,
            evenements::liste_evenements,
            dofus::detail_dofus,
            dofus::archimonstres,
            chasse::compte_indices,
            chasse::charger_indices_jeu,
            chasse::resoudre_indice,
            chasse::noms_indices,
            chasse::noter_indice,
            chasse::oublier_indice,
            chasse::exporter_indices,
            chasse::importer_indices,
            minuteurs::minuteurs,
            minuteurs::creer_minuteur,
            minuteurs::action_minuteur,
            minuteurs::minuteurs_archives,
            minuteurs::supprimer_archives,
            cacher_alerte,
            recherche::recherche_locale,
            recherche::recherche_dofusdb,
            recherche::recherche_objets,
            placement::ecrans_liste,
            donjons::donjons_rediges,
            notif::envoyer_avis,
            placement::envoyer_sur_ecran,
            recherche::position_resultat,
            ouvrir_recherche,
            choisir_resultat,
            fermer_recherche,
            ajuster_recherche,
            surveillance::temps_de_jeu,
            surveillance::reglage_surveillance,
            surveillance::effacer_alertes,
            position::position_actuelle,
            position::position_definir,
            position::position_diagnostic,
            carte::carte_tuile,
        ])
        .build(tauri::generate_context!())
        .expect("Erreur au lancement de Kompagnon")
        .run(|app, evenement| {
            if let tauri::RunEvent::Exit = evenement {
                placement::sauver_maintenant(app);
                surveillance::sauver_maintenant(app);
                son::arreter();
            }
        });
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn barre_aimantee_au_bord_le_plus_proche() {
        let ecran = (0, 0, 1920, 1040);
        assert_eq!(aimanter(10, 400, 300, 40, ecran, 24), Some((0, 400, "gauche")));
        assert_eq!(aimanter(1600, 400, 300, 40, ecran, 24), Some((1620, 400, "droite")));
        assert_eq!(aimanter(800, 5, 300, 40, ecran, 24), Some((800, 0, "haut")));
        assert_eq!(aimanter(800, 990, 300, 40, ecran, 24), Some((800, 1000, "bas")));
        assert_eq!(aimanter(800, 400, 300, 40, ecran, 24), None, "loin des bords : on n'y touche pas");
        assert!(!aimant_permis(10_500, 10_000), "juste après un changement de sens : pas d'aimant");
        assert!(aimant_permis(12_000, 10_000));
        // Deuxième écran à droite.
        assert_eq!(aimanter(1930, 300, 300, 40, (1920, 0, 2560, 1400), 24), Some((1920, 300, "gauche")));
    }

    #[test]
    fn choix_de_fermeture_connus() {
        assert_eq!(choix_de_fermeture("reduire"), Ok("reduire"));
        assert_eq!(choix_de_fermeture("quitter"), Ok("quitter"));
        assert_eq!(choix_de_fermeture("demander"), Ok("demander"));
        assert!(choix_de_fermeture("").is_err());
        assert!(choix_de_fermeture("fermer").is_err());
    }

    fn team(noms: &[&str]) -> Vec<Perso> {
        noms.iter().map(|n| Perso::nouveau(n)).collect()
    }

    fn noms(persos: &[Perso]) -> Vec<&str> {
        persos.iter().map(|p| p.nom.as_str()).collect()
    }

    fn v(noms: &[&str]) -> Vec<String> {
        noms.iter().map(|s| s.to_string()).collect()
    }

    #[test]
    fn guide_ouvert_avant_la_mise_a_jour_reste_au_perso_devant() {
        let mut c = Config { guide_visible: true, ..Config::default() };
        preparer_par_perso(&mut c, Some("Cra"));
        assert_eq!(c.guide_persos, v(&["Cra"]));
        assert!(c.guide_visible && !c.chasse_visible);
        // Redémarrage avec Eni devant : le guide de Cra ne s'affiche pas sur Eni.
        preparer_par_perso(&mut c, Some("Eni"));
        assert!(!c.guide_visible);
        assert_eq!(c.guide_persos, v(&["Cra"]));
    }

    #[test]
    fn guide_commun_si_reglage_coupe() {
        let mut c = Config { guide_visible: true, overlays_par_perso: false, ..Config::default() };
        preparer_par_perso(&mut c, Some("Eni"));
        assert!(c.guide_visible && c.guide_persos.is_empty());
    }

    #[test]
    fn comprend_les_raccourcis_de_l_interface() {
        for texte in ["Ctrl+Space", "Ctrl+Shift+KeyD", "F2", "Alt+Digit1", "Ctrl+Alt+KeyA", "Shift+Numpad3", "Ctrl+Shift+F5", "Backquote", "Quote", "NumpadAdd"] {
            assert!(texte.parse::<Shortcut>().is_ok(), "{texte} refusé");
        }
        assert!("Ctrl+".parse::<Shortcut>().is_err());
        assert_eq!(joli("Ctrl+Alt+KeyA"), "Ctrl + Alt + A");
        assert_eq!(joli("Shift+Numpad3"), "Shift + Pavé 3");
        assert_eq!(joli("Ctrl+Space"), "Ctrl + Espace");
    }

    #[test]
    fn raccourcis_des_persos_de_cote_ignores() {
        let mut c = Config::default();
        c.persos = team(&["Cra", "Eni"]);
        c.persos[0].raccourci = "Alt+Digit1".into();
        c.persos[1].raccourci = "Alt+Digit2".into();
        c.persos[1].actif = false;
        let voulus = raccourcis_voulus(&c);
        assert_eq!(voulus.len(), 7, "F2, F1, Alt+1, Ctrl+Espace, objectif fait, overlay, clic à travers");
        assert_eq!(voulus[3].1, Action::Recherche);
        assert_eq!(voulus[4].1, Action::Objectif);
        assert_eq!(voulus[5].1, Action::Overlay);
        c.raccourci_recherche = String::new();
        c.raccourci_objectif = String::new();
        c.raccourci_overlay = String::new();
        c.raccourci_clic_travers = String::new();
        assert_eq!(raccourcis_voulus(&c).len(), 3, "recherche et objectif sans raccourci");
        assert_eq!(voulus[2].1, Action::Perso("Cra".into()));
    }

    #[test]
    fn team_rangee_selon_le_combat() {
        // X n'a pas combattu : il garde sa place.
        let mut persos = team(&["A", "X", "B", "C"]);
        assert!(!ranger_selon_combat(&mut persos, &v(&["C", "A", "B"])), "même ordre circulaire");
        assert_eq!(noms(&persos), ["A", "X", "B", "C"]);
        assert!(ranger_selon_combat(&mut persos, &v(&["B", "A", "C"])));
        assert_eq!(noms(&persos), ["A", "X", "C", "B"]);
    }

    #[test]
    fn fenetre_trouvee_par_le_debut_du_titre() {
        let f = |t: &str, h| FenetreDofus { hwnd: h, titre: t.into(), jeu: "Dofus".into() };
        let fenetres = vec![f("Cra-Tor - Crâ - 3.4.1 - Release", 1), f("Eni - Eniripsa - 3.4.1 - Release", 2)];
        assert_eq!(fenetre_du_perso(&fenetres, "eni").map(|f| f.hwnd), Some(2));
        assert_eq!(fenetre_du_perso(&fenetres, "Cra-Tor").map(|f| f.hwnd), Some(1));
        assert!(fenetre_du_perso(&fenetres, "Cra").is_none());
        assert!(fenetre_du_perso(&fenetres, " ").is_none());
    }
}
