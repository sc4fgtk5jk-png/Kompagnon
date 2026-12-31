//! Réglages de Kompagnon et petits fichiers de données, enregistrés en JSON dans
//! le dossier de configuration de l'appli :
//! C:\Users\<toi>\AppData\Roaming\fr.organiseurdofus.app\
//!
//! L'identifiant « fr.organiseurdofus.app » date d'avant le renommage en Kompagnon :
//! on le garde pour que les réglages des joueurs existants soient retrouvés.

use serde::{Deserialize, Serialize};
use serde_json::Value;
use std::fs;
use std::io::Write;
use std::path::{Path, PathBuf};
use std::sync::OnceLock;
use tauri::{AppHandle, Manager};

/// Adresse de vérification des mises à jour : la dernière version publiée sur les
/// GitHub Releases du dépôt public de Kompagnon (API publique, sans jeton).
/// Chacun peut mettre une autre adresse dans config.json (champ maj_url).
pub const MAJ_URL_PAR_DEFAUT: &str = "https://api.github.com/repos/sc4fgtk5jk-png/Tizecaille-Organizer-Dofus-3-Overlays-/releases/latest";

/// Vrai pour une adresse d'avant le passage aux GitHub Releases (vide ou ancien script
/// Google Apps Script) : elle est remplacée par l'adresse GitHub.
fn adresse_perimee(url: &str) -> bool {
    let u = url.trim();
    u == "https://api.github.com/repos/sc4fgtk5jk-png/Kompagnon/releases/latest" || u.is_empty() || u.contains("script.google.com") || u.contains("script.googleusercontent.com")
}

fn suivi_perso_par_defaut() -> String {
    "auto".into()
}

fn detection_donjon_par_defaut() -> String {
    "suggerer".into()
}

fn vrai() -> bool {
    true
}
fn demander() -> String {
    "demander".into()
}
fn cent() -> u32 {
    100
}
fn trois() -> u32 {
    3
}
fn quarante_deux() -> u8 {
    42
}
fn vingt_six() -> u8 {
    26
}
fn quinze() -> u8 {
    15
}
fn deux_cents() -> u32 {
    200
}

fn deux() -> u32 {
    2
}

fn recherche_par_defaut() -> String {
    "Ctrl+Space".to_string()
}

fn clic_travers_par_defaut() -> String {
    "Ctrl+Shift+KeyJ".to_string()
}
fn overlay_par_defaut() -> String {
    "Ctrl+Shift+KeyH".to_string()
}
/// Boutons possibles de la barre flottante.
pub const BOUTONS_BARRE: [&str; 7] = ["carte", "quetes", "chasse", "pl", "vignettes", "son", "kompagnon"];
fn boutons_barre_par_defaut() -> Vec<String> {
    ["carte", "quetes", "chasse", "pl", "son", "kompagnon"].iter().map(|s| s.to_string()).collect()
}
fn objectif_par_defaut() -> String {
    "Ctrl+Shift+KeyO".to_string()
}

fn taille_vignettes() -> u32 {
    220
}
fn maj_url_par_defaut() -> String {
    MAJ_URL_PAR_DEFAUT.to_string()
}

/// Couleurs des cadres, données dans l'ordre aux persos qui n'en ont pas encore
/// (bleu, vert, rouge, jaune, puis violet, orange, cyan, rose).
pub const COULEURS_CADRES: [&str; 8] =
    ["#3b9cff", "#4cd964", "#ff4d4d", "#ffd23f", "#b36bff", "#ff9a3c", "#2ee6e6", "#ff6bc1"];

fn couleurs_par_defaut() -> Vec<String> {
    COULEURS_CADRES.iter().map(|c| c.to_string()).collect()
}
fn haut() -> String {
    "haut".into()
}

/// « #3B9CFF », « 3b9cff » ou « #39f » → « #3b9cff ». None si ce n'est pas une couleur.
pub fn couleur_valide(texte: &str) -> Option<String> {
    let t = texte.trim().trim_start_matches('#').to_lowercase();
    if !t.chars().all(|c| c.is_ascii_hexdigit()) {
        return None;
    }
    match t.len() {
        6 => Some(format!("#{t}")),
        3 => Some(format!("#{}", t.chars().flat_map(|c| [c, c]).collect::<String>())),
        _ => None,
    }
}

/// Positions possibles du nom du perso sur le cadre.
pub const POSITIONS_NOM: [&str; 6] = ["haut", "haut-gauche", "haut-droite", "bas-gauche", "bas-droite", "aucun"];

/// Un personnage de la team.
#[derive(Serialize, Deserialize, Clone, Debug, PartialEq)]
pub struct Perso {
    /// Nom du personnage, tel qu'il apparaît au début du titre de la fenêtre Dofus.
    #[serde(default)]
    pub nom: String,
    /// Raccourci pour aller directement sur ce perso (ex. « Alt+Digit1 »). Vide = aucun.
    #[serde(default)]
    pub raccourci: String,
    /// Initiative (facultative) : sert au bouton « Ranger par initiative ».
    #[serde(default)]
    pub initiative: u32,
    /// false = perso « de côté » : sa fenêtre reste ouverte mais Kompagnon l'ignore.
    #[serde(default = "vrai")]
    pub actif: bool,
    /// Couleur du cadre autour de sa fenêtre Dofus (« #3b9cff »). Donnée automatiquement.
    #[serde(default)]
    pub couleur: String,
}

impl Perso {
    pub fn nouveau(nom: &str) -> Self {
        Perso { nom: nom.to_string(), raccourci: String::new(), initiative: 0, actif: true, couleur: String::new() }
    }
}

#[derive(Serialize, Deserialize, Clone, Debug, PartialEq)]
pub struct Config {
    /// La team, dans l'ordre de jeu (initiative).
    #[serde(default)]
    pub persos: Vec<Perso>,
    #[serde(default)]
    pub raccourci_suivant: String,
    #[serde(default)]
    pub raccourci_precedent: String,
    /// Ouvre la recherche rapide (monstre, donjon, PNJ, zone → /travel). Vide = aucun.
    #[serde(default = "recherche_par_defaut")]
    pub raccourci_recherche: String,
    /// Touche « objectif fait » : coche le 🎯 du guide sans quitter le jeu.
    #[serde(default = "objectif_par_defaut")]
    pub raccourci_objectif: String,
    /// Touche qui cache / remontre d'un coup toutes les fenêtres par-dessus le jeu.
    #[serde(default = "overlay_par_defaut")]
    pub raccourci_overlay: String,
    /// Barre flottante : « reduite » (icônes seules), « normale » ou « etendue » (avec libellés).
    #[serde(default)]
    pub barre_etat: String,
    /// Repli automatique de la barre après N secondes sans survol (0 = jamais).
    #[serde(default)]
    pub barre_repli_s: u32,
    /// Boutons de la barre, dans l'ordre (ceux absents sont masqués).
    #[serde(default = "boutons_barre_par_defaut")]
    pub barre_boutons: Vec<String>,
    /// La barre se colle au bord de l'écran quand on la lâche près d'un bord.
    #[serde(default = "vrai")]
    pub barre_aimantee: bool,
    /// Overlay compact : guide, PL, chasse et carte plus serrés (aides cachées, marges réduites).
    #[serde(default)]
    pub overlay_compact: bool,
    /// Opacité commune des fenêtres en jeu (guide, PL, chasse, carte), 20 à 100 %.
    #[serde(default = "cent")]
    pub overlay_opacite: u32,
    /// Clic à travers : les fenêtres en jeu laissent passer la souris vers Dofus.
    #[serde(default)]
    pub overlay_clic_travers: bool,
    /// Touche qui active / coupe le clic à travers.
    #[serde(default = "clic_travers_par_defaut")]
    pub raccourci_clic_travers: String,
    /// « Ancienne interface » (temporaire) : tout sur une seule page, sans onglets.
    #[serde(default)]
    pub ancienne_interface: bool,
    /// Détection de donjon (0.57) : « suggerer » (défaut, le bouton ⚔ clignote), « auto »
    /// (la fiche s'ouvre seule) ou « desactive ».
    #[serde(default = "detection_donjon_par_defaut")]
    pub donjon_detection: String,
    /// Le guide suit le perso au premier plan : « auto » (défaut), « suggestion » (propose de
    /// passer sur lui) ou « manuel » (seulement par la barre de persos du guide).
    #[serde(default = "suivi_perso_par_defaut")]
    pub suivi_perso: String,
    /// Petite barre flottante au-dessus du jeu.
    #[serde(default)]
    pub barre_visible: bool,
    /// En combat, passer tout seul sur le perso dont c'est le tour (fenêtre qui clignote).
    #[serde(default = "vrai")]
    pub focus_auto: bool,
    /// Ranger la team dans l'ordre réel du combat, appris grâce aux clignotements.
    #[serde(default = "vrai")]
    pub ordre_auto: bool,
    #[serde(default)]
    pub chef_fin: String,
    /// Opacité de la barre, de 20 à 100 %.
    #[serde(default = "cent")]
    pub opacite_barre: u32,
    /// Barre « initiales seulement ».
    #[serde(default)]
    pub barre_compacte: bool,
    /// Barre verticale.
    #[serde(default)]
    pub barre_verticale: bool,
    #[serde(default)]
    pub guide_visible: bool,
    #[serde(default = "cent")]
    pub opacite_guide: u32,
    /// Narration : le guide lit les étapes à voix haute (désactivée par défaut).
    #[serde(default)]
    pub voix_guide: bool,
    /// Voix choisie pour la narration. Vide = Ariane (Natural) si elle existe, sinon la meilleure voix française.
    #[serde(default)]
    pub voix_nom: String,
    /// Mixeur de son : les fenêtres de jeu en arrière-plan sont baissées (activé par défaut).
    /// Reprend l'ancien réglage « son_perso_actif » (0.54 et avant) s'il est là.
    #[serde(default = "vrai", alias = "son_perso_actif")]
    pub mixeur_actif: bool,
    /// Volume des fenêtres en arrière-plan, en % de leur volume d'origine (0 à 50, 15 par défaut).
    #[serde(default = "quinze")]
    pub mixeur_niveau: u8,
    /// Durée des fondus du mixeur, en millisecondes (150 à 250).
    #[serde(default = "deux_cents")]
    pub mixeur_fondu_ms: u32,
    /// Profils de son par perso (niveau à lui, ou « ne pas baisser »).
    #[serde(default)]
    pub mixeur_persos: std::collections::BTreeMap<String, crate::son::ProfilSon>,
    /// Au lancement, si une nouvelle version est publiée, l'installer tout seul (5 s pour annuler).
    /// Activé par défaut (demande de Kevin, 2026-12-17).
    #[serde(default = "vrai")]
    pub maj_auto: bool,
    /// Version que la MAJ auto ne réinstalle pas (on vient d'en revenir avec « version d'avant »).
    #[serde(default)]
    pub maj_auto_sauf: String,
    /// En combat, dire « Tour de [perso] » à voix haute quand un perso qui n'est pas devant
    /// doit jouer (même voix que la narration). Coupé par défaut, pour ne pas surprendre.
    #[serde(default)]
    pub annonce_tour: bool,
    #[serde(default)]
    pub pl_visible: bool,
    #[serde(default)]
    pub chasse_visible: bool,
    /// Mini-map flottante (carte du monde, zones des monstres → /travel).
    #[serde(default)]
    pub carte_visible: bool,
    /// Position du joueur lue toute seule dans le coin de l'écran de Dofus (reconnaissance
    /// de texte de Windows, rien n'est lu dans le jeu). Activée par défaut.
    #[serde(default = "vrai")]
    pub position_auto: bool,
    /// Monde choisi à la main sur la carte (0 = automatique, d'après le nom de zone lu).
    #[serde(default)]
    pub monde_force: u32,
    /// Corrections du joueur : zone → monde (bouton « Corriger » de la mini-map).
    #[serde(default)]
    pub mondes_corriges: std::collections::BTreeMap<String, u32>,
    /// Zone lue dans le coin de l'écran, en % de la fenêtre (réglée par la calibration).
    #[serde(default = "quarante_deux")]
    pub lecture_largeur: u8,
    #[serde(default = "vingt_six")]
    pub lecture_hauteur: u8,
    /// Écran (« 1920x1080@96 ») de la dernière calibration ("" = jamais calibré).
    #[serde(default)]
    pub calibration_ecran: String,
    /// Le guide et la chasse s'ouvrent pour un perso à la fois : en passant sur un autre
    /// perso, ils prennent l'état de celui-ci (ouverts s'il les avait ouverts, sinon cachés).
    #[serde(default = "vrai")]
    pub overlays_par_perso: bool,
    /// Persos pour qui le guide est ouvert ("" = aucun perso devant).
    #[serde(default)]
    pub guide_persos: Vec<String>,
    /// Persos pour qui la chasse au trésor est ouverte ("" = aucun perso devant).
    #[serde(default)]
    pub chasse_persos: Vec<String>,
    /// Cadre de couleur fin autour de chaque fenêtre Dofus, avec le nom du perso.
    #[serde(default = "vrai")]
    pub cadres_visibles: bool,
    /// Couleurs proposées aux nouveaux persos, dans l'ordre (modifiable dans config.json).
    #[serde(default = "couleurs_par_defaut")]
    pub couleurs_cadres: Vec<String>,
    /// Où écrire le nom du perso sur le cadre : haut, haut-gauche, haut-droite,
    /// bas-gauche, bas-droite ou aucun.
    #[serde(default = "haut")]
    pub nom_cadres: String,
    /// Épaisseur du cadre en pixels (1 à 12, à 100 % d'échelle Windows).
    #[serde(default = "trois")]
    pub epaisseur_cadres: u32,
    /// Panneau des vignettes live (aperçu en direct de chaque fenêtre Dofus).
    #[serde(default)]
    pub vignettes_visible: bool,
    /// Vignettes empilées en colonne (sinon en ligne).
    #[serde(default)]
    pub vignettes_verticale: bool,
    /// Largeur d'une vignette, en pixels (de 120 à 480).
    #[serde(default = "taille_vignettes")]
    pub vignettes_taille: u32,
    /// Ne pas montrer la vignette du perso qu'on joue déjà.
    #[serde(default)]
    pub vignettes_cacher_actif: bool,
    /// Bouton ✕ de la fenêtre principale : « demander » (pop-up), « reduire » (près de
    /// l'horloge) ou « quitter ». Réglé par la case « Se souvenir de mon choix ».
    #[serde(default = "demander")]
    pub fermeture: String,
    /// Gardien : prévenir (voix + bip) quand un perso se déconnecte ou que sa fenêtre
    /// Dofus se ferme toute seule, pendant que le reste de la team joue.
    #[serde(default = "vrai")]
    pub garde_deco: bool,
    /// Anti-veille : le PC ne se met pas en veille tant qu'une fenêtre Dofus est ouverte.
    #[serde(default)]
    pub anti_veille: bool,
    /// Anti-veille : garder aussi l'écran allumé.
    #[serde(default)]
    pub anti_veille_ecran: bool,
    /// Rappel de pause après ce nombre de minutes de jeu sans coupure (0 = jamais).
    #[serde(default)]
    pub rappel_pause_min: u32,
    /// Notif téléphone (ntfy) : sujet auquel l'appli ntfy du téléphone est abonnée. Vide = coupé.
    #[serde(default)]
    pub notif_sujet: String,
    /// Notif téléphone quand le Gardien voit une déconnexion.
    #[serde(default = "vrai")]
    pub notif_deco: bool,
    /// Notif téléphone « Tour de … » quand personne ne touche au PC.
    #[serde(default)]
    pub notif_tour: bool,
    /// Minutes sans clavier ni souris avant d'envoyer les tours au téléphone.
    #[serde(default = "deux")]
    pub notif_absent_min: u32,
    /// Adresse où vérifier les mises à jour. Vide = adresse par défaut.
    #[serde(default = "maj_url_par_defaut")]
    pub maj_url: String,
}

impl Default for Config {
    fn default() -> Self {
        Config {
            persos: Vec::new(),
            raccourci_suivant: "F2".into(),
            raccourci_precedent: "F1".into(),
            raccourci_recherche: recherche_par_defaut(),
            raccourci_objectif: objectif_par_defaut(),
            raccourci_overlay: overlay_par_defaut(),
            barre_etat: String::new(),
            barre_repli_s: 0,
            barre_boutons: boutons_barre_par_defaut(),
            barre_aimantee: true,
            overlay_compact: false,
            overlay_opacite: 100,
            overlay_clic_travers: false,
            raccourci_clic_travers: clic_travers_par_defaut(),
            ancienne_interface: false,
            donjon_detection: detection_donjon_par_defaut(),
            suivi_perso: suivi_perso_par_defaut(),
            barre_visible: false,
            focus_auto: true,
            ordre_auto: true,
            chef_fin: String::new(),
            opacite_barre: 100,
            barre_compacte: false,
            barre_verticale: false,
            guide_visible: false,
            opacite_guide: 100,
            voix_guide: false,
            voix_nom: String::new(),
            mixeur_actif: true,
            mixeur_niveau: 15,
            mixeur_fondu_ms: 200,
            mixeur_persos: Default::default(),
            maj_auto: true,
            maj_auto_sauf: String::new(),
            annonce_tour: false,
            pl_visible: false,
            chasse_visible: false,
            carte_visible: false,
            position_auto: true,
            monde_force: 0,
            mondes_corriges: Default::default(),
            lecture_largeur: 42,
            lecture_hauteur: 26,
            calibration_ecran: String::new(),
            overlays_par_perso: true,
            guide_persos: Vec::new(),
            chasse_persos: Vec::new(),
            cadres_visibles: true,
            couleurs_cadres: couleurs_par_defaut(),
            nom_cadres: haut(),
            epaisseur_cadres: 3,
            vignettes_visible: false,
            vignettes_verticale: false,
            vignettes_taille: taille_vignettes(),
            vignettes_cacher_actif: false,
            fermeture: demander(),
            garde_deco: true,
            anti_veille: false,
            anti_veille_ecran: false,
            rappel_pause_min: 0,
            notif_sujet: String::new(),
            notif_deco: true,
            notif_tour: false,
            notif_absent_min: 2,
            maj_url: maj_url_par_defaut(),
        }
    }
}

impl Config {
    /// Remet d'aplomb un fichier venu d'une ancienne version (correctif 0.33 : un config.json
    /// d'avant la 0.32 n'avait pas d'adresse de mise à jour, ou une adresse vide).
    pub fn reparer(&mut self) {
        if adresse_perimee(&self.maj_url) {
            self.maj_url = maj_url_par_defaut();
        }
        self.opacite_barre = self.opacite_barre.clamp(20, 100);
        self.opacite_guide = self.opacite_guide.clamp(20, 100);
        self.vignettes_taille = self.vignettes_taille.clamp(120, 480);
        if !["demander", "reduire", "quitter"].contains(&self.fermeture.as_str()) {
            self.fermeture = demander();
        }
        self.persos.retain(|p| !p.nom.trim().is_empty());
        for p in &mut self.persos {
            p.nom = p.nom.trim().to_string();
        }
        // Un même perso ne doit apparaître qu'une fois (on garde le premier).
        let mut vus: Vec<String> = Vec::new();
        self.persos.retain(|p| {
            let cle = p.nom.to_lowercase();
            if vus.contains(&cle) {
                false
            } else {
                vus.push(cle);
                true
            }
        });
        // Cadres de couleur : palette propre, puis une couleur stable pour chaque perso.
        self.couleurs_cadres = self.couleurs_cadres.iter().filter_map(|c| couleur_valide(c)).collect();
        if self.couleurs_cadres.is_empty() {
            self.couleurs_cadres = couleurs_par_defaut();
        }
        if !POSITIONS_NOM.contains(&self.nom_cadres.as_str()) {
            self.nom_cadres = haut();
        }
        self.epaisseur_cadres = self.epaisseur_cadres.clamp(1, 12);
        // Barre : état connu (repris de l'ancienne case « noms » au besoin), boutons connus.
        if !["reduite", "normale", "etendue"].contains(&self.barre_etat.as_str()) {
            self.barre_etat = if self.barre_compacte { "reduite".into() } else { "normale".into() };
        }
        self.barre_compacte = self.barre_etat == "reduite";
        self.barre_repli_s = self.barre_repli_s.min(120);
        self.overlay_opacite = self.overlay_opacite.clamp(20, 100);
        let mut vus: Vec<String> = Vec::new();
        self.barre_boutons.retain(|b| {
            let ok = BOUTONS_BARRE.contains(&b.as_str()) && !vus.contains(b);
            vus.push(b.clone());
            ok
        });
        // Mixeur : niveaux dans les bornes, profils sans nom ni réglage retirés.
        self.mixeur_niveau = self.mixeur_niveau.min(crate::son::NIVEAU_MAX);
        self.mixeur_fondu_ms = self.mixeur_fondu_ms.clamp(crate::son::FONDU_MIN, crate::son::FONDU_MAX);
        self.mixeur_persos.retain(|nom, p| {
            if let Some(n) = p.niveau.as_mut() {
                *n = (*n).min(crate::son::NIVEAU_MAX);
            }
            !nom.trim().is_empty() && (p.jamais_baisser || p.niveau.is_some())
        });
        self.attribuer_couleurs();
    }

    /// Donne à chaque perso sans couleur la première couleur de la palette que personne
    /// n'a encore. La couleur est ensuite gardée (même si la team change d'ordre).
    pub fn attribuer_couleurs(&mut self) {
        for p in &mut self.persos {
            p.couleur = couleur_valide(&p.couleur).unwrap_or_default();
        }
        for i in 0..self.persos.len() {
            if !self.persos[i].couleur.is_empty() {
                continue;
            }
            let prises: Vec<String> = self.persos.iter().map(|p| p.couleur.clone()).collect();
            let libre = self.couleurs_cadres.iter().find(|c| !prises.contains(c)).cloned();
            self.persos[i].couleur =
                libre.unwrap_or_else(|| self.couleurs_cadres[i % self.couleurs_cadres.len()].clone());
        }
    }
}

// ---------- Dossier et fichiers ----------

static DOSSIER: OnceLock<PathBuf> = OnceLock::new();

/// Dossier de configuration (créé au besoin).
pub fn dossier(app: &AppHandle) -> Result<PathBuf, String> {
    if let Some(d) = DOSSIER.get() {
        return Ok(d.clone());
    }
    let d = app
        .path()
        .app_config_dir()
        .map_err(|_| "Dossier de configuration introuvable".to_string())?;
    fs::create_dir_all(&d).map_err(|e| format!("Création du dossier impossible : {e}"))?;
    let _ = DOSSIER.set(d.clone());
    Ok(d)
}

// Une récupération au démarrage peut précéder la création de la fenêtre.
static ALERTES: std::sync::Mutex<Vec<String>> = std::sync::Mutex::new(Vec::new());

#[tauri::command]
pub fn alertes_sauvegarde() -> Vec<String> {
    std::mem::take(&mut *ALERTES.lock().unwrap_or_else(|e| e.into_inner()))
}

fn signaler(app: &AppHandle, texte: String) {
    use tauri::Emitter;
    journal(&texte);
    let mut alertes = ALERTES.lock().unwrap_or_else(|e| e.into_inner());
    if !alertes.contains(&texte) {
        alertes.push(texte);
        drop(alertes);
        let _ = app.emit_to("main", "alerte-sauvegarde", ());
    }
}

pub fn charger(app: &AppHandle) -> Config {
    let mut config = lire_json(app, "config.json")
        .and_then(|v| serde_json::from_value::<Config>(v).ok())
        .unwrap_or_default();
    config.reparer();
    config
}

pub fn sauver(app: &AppHandle, config: &Config) -> Result<(), String> {
    let valeur = serde_json::to_value(config).map_err(|e| e.to_string())?;
    ecrire_json(app, "config.json", &valeur).map_err(|e| format!("Enregistrement impossible : {e}"))
}

pub fn sauver_courante<'a>(app: &AppHandle, copie: &'a Config) -> Result<std::borrow::Cow<'a, Config>, String> {
    dossier(app).and_then(|d| {
        let etat = app.state::<crate::Etat>();
        crate::sauvegarde::version_courante(&d, &etat.config, copie).map_err(|e| e.to_string())
    }).map_err(|e| {
        let texte = format!("Réglages non enregistrés sur le disque ({e}).");
        signaler(app, texte.clone());
        texte
    })
}

pub fn lire_json(app: &AppHandle, nom: &str) -> Option<Value> {
    use crate::sauvegarde::Lecture;
    match dossier(app).and_then(|d| crate::sauvegarde::lire(&d, nom).map_err(|e| e.to_string())) {
        Ok(Lecture::Normale(v)) => v,
        Ok(Lecture::Secours(v)) => {
            signaler(app, format!("Copie de secours chargée pour {nom}. Vérifie les dernières modifications."));
            Some(v)
        }
        Err(e) => {
            signaler(app, format!("Lecture impossible de {nom} ({e}). Vérifie tes sauvegardes avant de continuer."));
            None
        }
    }
}

pub fn ecrire_json(app: &AppHandle, nom: &str, valeur: &Value) -> Result<(), String> {
    let resultat = dossier(app).and_then(|d| ecrire_json_dans(&d, nom, valeur));
    if let Err(e) = &resultat {
        signaler(app, format!("Échec de sauvegarde de {nom} ({e})."));
    }
    resultat
}

pub fn ecrire_json_dans(d: &Path, nom: &str, valeur: &Value) -> Result<(), String> {
    crate::sauvegarde::ecrire(d, nom, valeur).map_err(|e| e.to_string())
}

// ---------- Journal ----------

// Seuls les succès répétitifs de la lecture secondaire sont regroupés.
// Toute autre ligne, y compris une erreur, contourne le verrou et le filtre.
const SUCCES_POSITION: &str = "Position : coordonnées lues à la préparation n°";
type Suivi = [Option<(std::time::Instant, u64)>; 4];
static SUIVI_POSITION: std::sync::Mutex<Suivi> = std::sync::Mutex::new([None; 4]);

fn consigner(
    suivi: &std::sync::Mutex<Suivi>,
    texte: &str,
    maintenant: impl FnOnce() -> std::time::Instant,
    ecrire: impl FnOnce(&str),
) {
    let index = match texte.strip_prefix(SUCCES_POSITION) {
        Some("2") => 0,
        Some("3") => 1,
        Some("4") => 2,
        Some("5") => 3,
        _ => return ecrire(texte),
    };
    let repetitions = {
        let mut etats = suivi.lock().unwrap_or_else(|e| e.into_inner());
        let instant = maintenant();
        let etat = &mut etats[index];
        if let Some((debut, nombre)) = etat {
            if instant.duration_since(*debut).as_secs() < 60 {
                *nombre = nombre.saturating_add(1);
                return;
            }
        }
        etat.replace((instant, 0)).map_or(0, |(_, n)| n)
    };
    // Aucune E/S sous verrou. Le bilan accompagne le prochain succès de même type.
    if repetitions == 0 {
        ecrire(texte);
    } else {
        ecrire(&format!(
            "{texte} ({repetitions} répétition(s) depuis la dernière ligne de ce type)"
        ));
    }
}

#[cfg(test)]
mod tests_journal {
    use super::*;
    use std::time::{Duration, Instant};

    #[test]
    fn fenetre_par_preparation_et_bilan_exact() {
        let suivi = std::sync::Mutex::new([None; 4]);
        let debut = Instant::now();
        let mut lignes = Vec::new();
        let mut noter = |numero, ms| {
            consigner(
                &suivi,
                &format!("{SUCCES_POSITION}{numero}"),
                || debut + Duration::from_millis(ms),
                |s| lignes.push(s.to_owned()),
            );
        };
        for i in 2..=5 {
            noter(i, 0);
            noter(i, 1);
            noter(i, 59999);
            noter(i, 60000);
            noter(i, 120000);
        }
        assert_eq!(lignes.len(), 12);
        for (i, groupe) in lignes.chunks_exact(3).enumerate() {
            assert_eq!(groupe[0], format!("{SUCCES_POSITION}{}", i + 2));
            assert!(groupe[1].contains("(2 répétition"));
            assert_eq!(groupe[2], groupe[0]);
        }
    }

    #[test]
    fn erreurs_et_autres_messages_sans_filtrage() {
        let suivi = std::sync::Mutex::new([None; 4]);
        for texte in [
            "Position : la reconnaissance de texte a échoué",
            "Tour • test",
            "Position : coordonnées lues à la préparation n°2 erreur",
            "Position : coordonnées lues à la préparation n°6",
        ] {
            let mut n = 0;
            for _ in 0..10 {
                consigner(
                    &suivi,
                    texte,
                    || unreachable!(),
                    |s| {
                        assert_eq!(s, texte);
                        n += 1;
                    },
                );
            }
            assert_eq!(n, 10);
        }
    }

    #[test]
    fn rafale_simultanee_une_seule_ecriture() {
        let suivi = std::sync::Mutex::new([None; 4]);
        let n = std::sync::atomic::AtomicUsize::new(0);
        let debut = Instant::now();
        let texte = format!("{SUCCES_POSITION}2");
        std::thread::scope(|scope| {
            for _ in 0..8 {
                scope.spawn(|| {
                    for _ in 0..1000 {
                        consigner(
                            &suivi,
                            &texte,
                            || debut,
                            |_| {
                                n.fetch_add(1, std::sync::atomic::Ordering::Relaxed);
                            },
                        );
                    }
                });
            }
        });
        assert_eq!(n.into_inner(), 1);
        assert_eq!(suivi.into_inner().unwrap()[0].unwrap().1, 7999);
    }
}

/// Ajoute une ligne datée au journal (journal.txt), utile pour comprendre un souci à distance.
pub fn journal(texte: &str) {
    let Some(d) = DOSSIER.get() else { return };
    consigner(&SUIVI_POSITION, texte, std::time::Instant::now, |ligne| ecrire_ligne(d, ligne));
}

fn ecrire_ligne(d: &Path, texte: &str) {
    let chemin = d.join("journal.txt");
    // On garde un journal de taille raisonnable.
    if fs::metadata(&chemin).map(|m| m.len() > 512 * 1024).unwrap_or(false) {
        let _ = fs::rename(&chemin, d.join("journal.ancien.txt"));
    }
    let heure = chrono::Local::now().format("%Y-%m-%d %H:%M:%S");
    if let Ok(mut f) = fs::OpenOptions::new().create(true).append(true).open(&chemin) {
        let _ = writeln!(f, "[{heure}] {texte}");
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn maj_auto_activee_par_defaut() {
        // Ancien config.json sans la case : la MAJ auto est activée.
        let c: Config = serde_json::from_str(r#"{"persos":[]}"#).unwrap();
        assert!(c.maj_auto);
        assert!(Config::default().maj_auto);
        let c: Config = serde_json::from_str(r#"{"maj_auto":false}"#).unwrap();
        assert!(!c.maj_auto);
    }

    #[test]
    fn fermeture_demande_par_defaut() {
        assert_eq!(Config::default().fermeture, "demander");
        // Ancien config.json (pas de clé fermeture) : on demande.
        let mut c: Config = serde_json::from_str(r#"{"persos":[]}"#).unwrap();
        c.reparer();
        assert_eq!(c.fermeture, "demander");
        // Choix retenu : gardé tel quel.
        let mut c: Config = serde_json::from_str(r#"{"fermeture":"reduire"}"#).unwrap();
        c.reparer();
        assert_eq!(c.fermeture, "reduire");
        // Valeur abîmée : retour à « demander ».
        let mut c: Config = serde_json::from_str(r#"{"fermeture":"n'importe quoi"}"#).unwrap();
        c.reparer();
        assert_eq!(c.fermeture, "demander");
    }

    #[test]
    fn config_ancienne_sans_adresse_de_maj() {
        // Un config.json d'avant la 0.32 : pas de maj_url, pas de focus_auto…
        let ancien = r#"{"persos":[{"nom":"Cra","raccourci":"F3"}],"raccourci_suivant":"F2","raccourci_precedent":"F1","barre_visible":true}"#;
        let mut c: Config = serde_json::from_str(ancien).unwrap();
        c.reparer();
        assert_eq!(c.maj_url, MAJ_URL_PAR_DEFAUT);
        assert!(c.focus_auto && c.ordre_auto);
        assert!(!c.annonce_tour, "annonce du tour coupée par défaut");
        assert!(!Config::default().annonce_tour);
        assert_eq!(c.opacite_barre, 100);
        assert!(c.persos[0].actif, "un perso sans « actif » est actif");
        // Ancien config.json avec les réglages de disposition (retirée) : se lit, et ils disparaissent à l'enregistrement.
        let c5: Config = serde_json::from_str(r#"{"disposition":"grille","raccourci_disposition":"Ctrl+Shift+KeyD"}"#).unwrap();
        let texte = serde_json::to_string(&c5).unwrap();
        assert!(!texte.contains("disposition"), "plus de clé disposition dans config.json");
        // Adresse vide (bug corrigé en 0.33).
        let mut c2: Config = serde_json::from_str(r#"{"maj_url":""}"#).unwrap();
        c2.reparer();
        assert_eq!(c2.maj_url, MAJ_URL_PAR_DEFAUT);
        // Ancienne adresse Google Apps Script (avant les GitHub Releases) : remplacée.
        let mut c3: Config = serde_json::from_str(r#"{"maj_url":"https://script.google.com/macros/s/abc/exec"}"#).unwrap();
        c3.reparer();
        assert_eq!(c3.maj_url, MAJ_URL_PAR_DEFAUT);
        assert!(MAJ_URL_PAR_DEFAUT.starts_with("https://api.github.com/repos/"));
        // Une adresse personnelle est gardée.
        assert!(adresse_perimee("https://api.github.com/repos/sc4fgtk5jk-png/Kompagnon/releases/latest"));
        let mut c4: Config = serde_json::from_str(r#"{"maj_url":"https://exemple.fr/version.json"}"#).unwrap();
        c4.reparer();
        assert_eq!(c4.maj_url, "https://exemple.fr/version.json");
    }

    #[test]
    fn noms_vides_et_doublons_retires() {
        let mut c: Config = serde_json::from_str(
            r#"{"persos":[{"nom":" Cra "},{"nom":""},{"nom":"cra"},{"nom":"Eni","actif":false}]}"#,
        )
        .unwrap();
        c.reparer();
        let noms: Vec<_> = c.persos.iter().map(|p| p.nom.as_str()).collect();
        assert_eq!(noms, ["Cra", "Eni"]);
        assert!(!c.persos[1].actif);
    }

    #[test]
    fn couleurs_des_cadres() {
        assert_eq!(couleur_valide(" #3B9CFF ").as_deref(), Some("#3b9cff"));
        assert_eq!(couleur_valide("f0a").as_deref(), Some("#ff00aa"));
        assert_eq!(couleur_valide("bleu"), None);
        assert_eq!(couleur_valide("#12345"), None);
        // Ancien config.json : cadres activés, couleurs données dans l'ordre de la palette.
        let mut c: Config = serde_json::from_str(r##"{"persos":[{"nom":"Cra"},{"nom":"Eni","couleur":"#3B9CFF"},{"nom":"Enu"}]}"##).unwrap();
        c.reparer();
        assert!(c.cadres_visibles);
        assert_eq!(c.nom_cadres, "haut");
        let couleurs: Vec<_> = c.persos.iter().map(|p| p.couleur.as_str()).collect();
        // Eni garde sa couleur choisie (bleu) : Cra prend la suivante libre (vert), Enu le rouge.
        assert_eq!(couleurs, ["#4cd964", "#3b9cff", "#ff4d4d"]);
        // La couleur reste au perso quand la team change d'ordre.
        c.persos.reverse();
        c.reparer();
        assert_eq!(c.persos[0].nom, "Enu");
        assert_eq!(c.persos[0].couleur, "#ff4d4d");
        // Palette perso dans config.json, valeurs farfelues corrigées.
        let mut c2: Config = serde_json::from_str(r##"{"persos":[{"nom":"A"},{"nom":"B"},{"nom":"C"}],"couleurs_cadres":["#000","pas une couleur"],"nom_cadres":"milieu","epaisseur_cadres":99}"##).unwrap();
        c2.reparer();
        assert_eq!(c2.couleurs_cadres, ["#000000"]);
        assert_eq!(c2.nom_cadres, "haut");
        assert_eq!(c2.epaisseur_cadres, 12);
        assert!(c2.persos.iter().all(|p| p.couleur == "#000000"), "palette d'une couleur : tout le monde l'a");
    }

    #[test]
    fn mixeur_reprend_l_ancien_reglage_et_borne_les_valeurs() {
        let mut ancien: Config = serde_json::from_str(r#"{"son_perso_actif":false}"#).unwrap();
        ancien.reparer();
        assert!(!ancien.mixeur_actif, "l'ancien « son seulement sur le perso actif » décoché est gardé");
        assert_eq!((ancien.mixeur_niveau, ancien.mixeur_fondu_ms), (15, 200));
        let neuf: Config = serde_json::from_str("{}").unwrap();
        assert!(neuf.mixeur_actif);
        let mut c: Config = serde_json::from_str(
            r#"{"mixeur_niveau":90,"mixeur_fondu_ms":5000,"mixeur_persos":{"Cra":{"niveau":80},"Eni":{"jamais_baisser":true},"Vide":{},"":{"niveau":5}}}"#,
        )
        .unwrap();
        c.reparer();
        assert_eq!((c.mixeur_niveau, c.mixeur_fondu_ms), (50, 250));
        assert_eq!(c.mixeur_persos.len(), 2);
        assert_eq!(c.mixeur_persos["Cra"].niveau, Some(50));
        assert!(c.mixeur_persos["Eni"].jamais_baisser);
        let texte = serde_json::to_string(&c).unwrap();
        assert!(!texte.contains("son_perso_actif") && texte.contains("mixeur_actif"));
    }

    #[test]
    fn barre_reprend_l_ancien_reglage() {
        let mut c: Config = serde_json::from_str(r#"{"barre_compacte":true}"#).unwrap();
        c.reparer();
        assert_eq!(c.barre_etat, "reduite");
        assert_eq!(c.barre_boutons, vec!["carte", "quetes", "chasse", "pl", "son", "kompagnon"]);
        assert_eq!(c.raccourci_overlay, "Ctrl+Shift+KeyH");
        let mut c2: Config = serde_json::from_str(r#"{"barre_etat":"etendue","barre_boutons":["son","inconnu","son","carte"],"barre_repli_s":999}"#).unwrap();
        c2.reparer();
        assert_eq!((c2.barre_etat.as_str(), c2.barre_compacte, c2.barre_repli_s), ("etendue", false, 120));
        assert_eq!(c2.barre_boutons, vec!["son", "carte"]);
    }
}
