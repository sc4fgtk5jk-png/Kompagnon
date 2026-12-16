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
pub const MAJ_URL_PAR_DEFAUT: &str = "https://api.github.com/repos/sc4fgtk5jk-png/Kompagnon/releases/latest";

/// Vrai pour une adresse d'avant le passage aux GitHub Releases (vide ou ancien script
/// Google Apps Script) : elle est remplacée par l'adresse GitHub.
fn adresse_perimee(url: &str) -> bool {
    let u = url.trim();
    u.is_empty() || u.contains("script.google.com") || u.contains("script.googleusercontent.com")
}

fn vrai() -> bool {
    true
}
fn cent() -> u32 {
    100
}
fn disposition_par_defaut() -> String {
    "grille".into()
}
fn raccourci_disposition_par_defaut() -> String {
    "Ctrl+Shift+KeyD".into()
}
fn maj_url_par_defaut() -> String {
    MAJ_URL_PAR_DEFAUT.to_string()
}

/// Un personnage de la team.
#[derive(Serialize, Deserialize, Clone, Debug)]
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
}

impl Perso {
    pub fn nouveau(nom: &str) -> Self {
        Perso { nom: nom.to_string(), raccourci: String::new(), initiative: 0, actif: true }
    }
}

#[derive(Serialize, Deserialize, Clone, Debug)]
pub struct Config {
    /// La team, dans l'ordre de jeu (initiative).
    #[serde(default)]
    pub persos: Vec<Perso>,
    #[serde(default)]
    pub raccourci_suivant: String,
    #[serde(default)]
    pub raccourci_precedent: String,
    /// Petite barre flottante au-dessus du jeu.
    #[serde(default)]
    pub barre_visible: bool,
    /// En combat, passer tout seul sur le perso dont c'est le tour (fenêtre qui clignote).
    #[serde(default = "vrai")]
    pub focus_auto: bool,
    /// Ranger la team dans l'ordre réel du combat, appris grâce aux clignotements.
    #[serde(default = "vrai")]
    pub ordre_auto: bool,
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
    #[serde(default)]
    pub pl_visible: bool,
    #[serde(default)]
    pub chasse_visible: bool,
    /// Disposition des fenêtres de jeu : grille, principale, ligne ou plein-ecran.
    #[serde(default = "disposition_par_defaut")]
    pub disposition: String,
    /// Raccourci qui fait défiler les dispositions. Vide = aucun.
    #[serde(default = "raccourci_disposition_par_defaut")]
    pub raccourci_disposition: String,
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
            barre_visible: false,
            focus_auto: true,
            ordre_auto: true,
            opacite_barre: 100,
            barre_compacte: false,
            barre_verticale: false,
            guide_visible: false,
            opacite_guide: 100,
            voix_guide: false,
            voix_nom: String::new(),
            pl_visible: false,
            chasse_visible: false,
            disposition: disposition_par_defaut(),
            raccourci_disposition: raccourci_disposition_par_defaut(),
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
        if !crate::disposition::disposition_valable(&self.disposition) {
            self.disposition = disposition_par_defaut();
        }
        self.opacite_barre = self.opacite_barre.clamp(20, 100);
        self.opacite_guide = self.opacite_guide.clamp(20, 100);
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

/// Lit les réglages ; en cas d'absence ou d'erreur, repart des réglages par défaut.
pub fn charger(app: &AppHandle) -> Config {
    let mut config = dossier(app)
        .ok()
        .and_then(|d| fs::read_to_string(d.join("config.json")).ok())
        .and_then(|texte| serde_json::from_str::<Config>(&texte).ok())
        .unwrap_or_default();
    config.reparer();
    config
}

pub fn sauver(app: &AppHandle, config: &Config) -> Result<(), String> {
    let valeur = serde_json::to_value(config).map_err(|e| e.to_string())?;
    ecrire_json(app, "config.json", &valeur).map_err(|e| format!("Enregistrement impossible : {e}"))
}

/// Lit un fichier JSON du dossier de l'appli (None s'il n'existe pas ou est abîmé).
pub fn lire_json(app: &AppHandle, nom: &str) -> Option<Value> {
    let d = dossier(app).ok()?;
    let texte = fs::read_to_string(d.join(nom)).ok()?;
    serde_json::from_str(&texte).ok()
}

/// Écrit un fichier JSON sans risque de le laisser à moitié écrit :
/// on écrit d'abord « nom.tmp », puis on le renomme.
pub fn ecrire_json(app: &AppHandle, nom: &str, valeur: &Value) -> Result<(), String> {
    let d = dossier(app)?;
    ecrire_json_dans(&d, nom, valeur)
}

pub fn ecrire_json_dans(d: &Path, nom: &str, valeur: &Value) -> Result<(), String> {
    let texte = serde_json::to_string_pretty(valeur).map_err(|e| e.to_string())?;
    let final_ = d.join(nom);
    let temporaire = d.join(format!("{nom}.tmp"));
    fs::write(&temporaire, texte).map_err(|e| e.to_string())?;
    fs::rename(&temporaire, &final_).map_err(|e| e.to_string())
}

// ---------- Journal ----------

/// Ajoute une ligne datée au journal (journal.txt), utile pour comprendre un souci à distance.
pub fn journal(texte: &str) {
    let Some(d) = DOSSIER.get() else { return };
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
    fn config_ancienne_sans_adresse_de_maj() {
        // Un config.json d'avant la 0.32 : pas de maj_url, pas de focus_auto…
        let ancien = r#"{"persos":[{"nom":"Cra","raccourci":"F3"}],"raccourci_suivant":"F2","raccourci_precedent":"F1","barre_visible":true}"#;
        let mut c: Config = serde_json::from_str(ancien).unwrap();
        c.reparer();
        assert_eq!(c.maj_url, MAJ_URL_PAR_DEFAUT);
        assert!(c.focus_auto && c.ordre_auto);
        assert_eq!(c.opacite_barre, 100);
        assert!(c.persos[0].actif, "un perso sans « actif » est actif");
        assert_eq!(c.disposition, "grille");
        assert_eq!(c.raccourci_disposition, "Ctrl+Shift+KeyD", "raccourci de disposition proposé d'office");
        let mut c5: Config = serde_json::from_str(r#"{"disposition":"bizarre","raccourci_disposition":""}"#).unwrap();
        c5.reparer();
        assert_eq!(c5.disposition, "grille");
        assert_eq!(c5.raccourci_disposition, "", "un raccourci retiré reste retiré");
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
}
