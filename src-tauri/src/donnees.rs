//! Paquet de données séparé de l'exe (feuille de route 0.56, « pipeline JSON versionné »).
//!
//! Les données relevées à la main (positions vérifiées des quêtes, événements, Dofus, mondes,
//! La Source) sont intégrées à l'exe, et la CI publie aussi un paquet `donnees.json` (avec son
//! SHA-256) dans la release GitHub « donnees » à chaque changement sur main. Kompagnon le
//! télécharge en fond (au lancement puis toutes les 6 h), vérifie le SHA-256, le format et
//! chaque fichier, puis le garde dans `donnees\` : actuel.json + precedent.json (retour arrière).
//! Une position corrigée arrive donc sans attendre une nouvelle version de l'appli.
//! Les nouvelles données servent au prochain démarrage ; en cas de souci, les données intégrées
//! reprennent toujours la main.

use crate::config;
use serde::Serialize;
use serde_json::Value;
use sha2::{Digest, Sha256};
use std::collections::HashMap;
use std::path::PathBuf;
use std::sync::OnceLock;
use tauri::{AppHandle, Emitter, Manager};

pub const URL_PAQUET: &str = "https://github.com/sc4fgtk5jk-png/Kompagnon/releases/download/donnees/donnees.json";
pub const URL_SHA: &str = "https://github.com/sc4fgtk5jk-png/Kompagnon/releases/download/donnees/donnees.json.sha256";
/// Format du paquet compris par cette version.
pub const FORMAT: u64 = 1;
/// Fichiers que le paquet peut remplacer.
pub const FICHIERS: [&str; 6] = ["positions_connues.json", "evenements.json", "dofus_connus.json", "mondes_dofusdb.json", "la_source.json", "strategies_donjons.json"];
const INTERVALLE_S: u64 = 6 * 3600;

/// Paquet chargé au démarrage (None = données intégrées).
static PAQUET: OnceLock<Option<Paquet>> = OnceLock::new();

#[derive(Clone, Debug)]
pub struct Paquet {
    pub version: String,
    pub fichiers: HashMap<String, String>,
}

pub fn sha256(octets: &[u8]) -> String {
    Sha256::digest(octets).iter().map(|o| format!("{o:02x}")).collect()
}

/// Lit et vérifie un paquet : format connu, version de l'appli suffisante, chaque fichier
/// présent est du JSON lisible. Les fichiers inconnus sont ignorés.
pub fn analyser(texte: &str, version_appli: &str) -> Result<Paquet, String> {
    let v: Value = serde_json::from_str(texte).map_err(|e| format!("paquet illisible ({e})"))?;
    let format = v["format"].as_u64().unwrap_or(0);
    if format != FORMAT {
        return Err(format!("format {format} pas compris par cette version"));
    }
    if let Some(min) = v["app_min"].as_str() {
        if crate::maj::plus_recente(min, version_appli) {
            return Err(format!("demande Kompagnon {min} ou plus"));
        }
    }
    let version = v["version"].as_str().filter(|s| !s.is_empty()).ok_or("paquet sans version")?.to_string();
    let mut fichiers = HashMap::new();
    for nom in FICHIERS {
        if let Some(t) = v["fichiers"][nom].as_str() {
            serde_json::from_str::<Value>(t).map_err(|e| format!("{nom} illisible ({e})"))?;
            fichiers.insert(nom.to_string(), t.to_string());
        }
    }
    if fichiers.is_empty() {
        return Err("paquet vide".into());
    }
    Ok(Paquet { version, fichiers })
}

/// Texte d'un fichier de données : celui du paquet téléchargé s'il en a un, sinon celui de l'exe.
pub fn texte(nom: &str, integre: &'static str) -> String {
    PAQUET
        .get()
        .and_then(|p| p.as_ref())
        .and_then(|p| p.fichiers.get(nom).cloned())
        .unwrap_or_else(|| integre.to_string())
}

fn dossier(app: &AppHandle) -> Option<PathBuf> {
    let d = config::dossier(app).ok()?.join("donnees");
    std::fs::create_dir_all(&d).ok()?;
    Some(d)
}

/// Au démarrage, avant que les données servent : charge actuel.json s'il est valide.
pub fn installer(app: &AppHandle) {
    let paquet = dossier(app).and_then(|d| {
        let texte = std::fs::read_to_string(d.join("actuel.json")).ok()?;
        match analyser(&texte, crate::VERSION) {
            Ok(p) => {
                config::journal(&format!("Données : paquet {} chargé ({} fichiers)", p.version, p.fichiers.len()));
                Some(p)
            }
            Err(e) => {
                config::journal(&format!("Données : paquet téléchargé ignoré ({e}), données intégrées utilisées"));
                None
            }
        }
    });
    let _ = PAQUET.set(paquet);
}

#[derive(Serialize, Clone, Debug, Default)]
pub struct EtatDonnees {
    /// Version utilisée en ce moment (vide = données intégrées).
    pub version: String,
    /// Version téléchargée qui servira au prochain démarrage (si différente).
    pub en_attente: String,
    pub precedente: String,
    pub derniere_verif: String,
    pub erreur: String,
}

fn version_du_fichier(d: &std::path::Path, nom: &str) -> String {
    std::fs::read_to_string(d.join(nom))
        .ok()
        .and_then(|t| analyser(&t, crate::VERSION).ok())
        .map(|p| p.version)
        .unwrap_or_default()
}

fn etat(app: &AppHandle) -> EtatDonnees {
    let utilisee = PAQUET.get().and_then(|p| p.as_ref()).map(|p| p.version.clone()).unwrap_or_default();
    let Some(d) = dossier(app) else { return EtatDonnees { version: utilisee, ..Default::default() } };
    let actuel = version_du_fichier(&d, "actuel.json");
    let suivi = config::lire_json(app, "donnees/etat.json").unwrap_or(Value::Null);
    EtatDonnees {
        en_attente: if actuel != utilisee { actuel } else { String::new() },
        version: utilisee,
        precedente: version_du_fichier(&d, "precedent.json"),
        derniere_verif: suivi["date"].as_str().unwrap_or("").to_string(),
        erreur: suivi["erreur"].as_str().unwrap_or("").to_string(),
    }
}

fn noter(app: &AppHandle, erreur: &str) {
    if let Some(d) = dossier(app) {
        let _ = config::ecrire_json_dans(&d, "etat.json", &serde_json::json!({
            "date": chrono::Local::now().format("%Y-%m-%d %H:%M").to_string(),
            "erreur": erreur,
        }));
    }
}

/// Télécharge le paquet s'il a changé. Ok(Some(version)) = nouvelles données gardées.
pub async fn verifier(app: &AppHandle, client: &reqwest::Client) -> Result<Option<String>, String> {
    let d = dossier(app).ok_or("Dossier des données introuvable")?;
    let sha = client.get(URL_SHA).send().await.map_err(|e| format!("GitHub injoignable ({e})"))?;
    if !sha.status().is_success() {
        return Err(format!("pas de paquet de données publié (HTTP {})", sha.status().as_u16()));
    }
    let attendu = sha.text().await.map_err(|e| e.to_string())?.split_whitespace().next().unwrap_or("").to_lowercase();
    let actuel = std::fs::read(d.join("actuel.json")).ok();
    if actuel.as_deref().map(sha256).as_deref() == Some(attendu.as_str()) {
        return Ok(None);
    }
    let octets = client.get(URL_PAQUET).send().await.map_err(|e| format!("GitHub injoignable ({e})"))?.bytes().await.map_err(|e| e.to_string())?;
    if sha256(&octets) != attendu {
        return Err("SHA-256 du paquet faux : téléchargement abîmé, ignoré".into());
    }
    let texte = String::from_utf8(octets.to_vec()).map_err(|_| "paquet pas en UTF-8".to_string())?;
    let p = analyser(&texte, crate::VERSION)?;
    if d.join("actuel.json").exists() {
        let _ = std::fs::copy(d.join("actuel.json"), d.join("precedent.json"));
    }
    std::fs::write(d.join("actuel.tmp"), &texte).map_err(|e| e.to_string())?;
    std::fs::rename(d.join("actuel.tmp"), d.join("actuel.json")).map_err(|e| e.to_string())?;
    config::journal(&format!("Données : paquet {} téléchargé (servira au prochain démarrage)", p.version));
    Ok(Some(p.version))
}

/// Vérification en fond : au lancement (après 20 s), puis toutes les 6 h.
pub fn demarrer(app: &AppHandle) {
    let app = app.clone();
    tauri::async_runtime::spawn(async move {
        tokio::time::sleep(std::time::Duration::from_secs(20)).await;
        loop {
            let client = app.state::<crate::Etat>().http.clone();
            match verifier(&app, &client).await {
                Ok(Some(v)) => {
                    noter(&app, "");
                    let _ = app.emit("donnees-maj", v);
                    crate::notif::envoyer(&app, "Kompagnon : nouvelles données", "Positions, événements et données de La Source mis à jour. Elles serviront au prochain démarrage.", "package", 2);
                }
                Ok(None) => noter(&app, ""),
                Err(e) => {
                    config::journal(&format!("Données : {e}"));
                    noter(&app, &e);
                }
            }
            tokio::time::sleep(std::time::Duration::from_secs(INTERVALLE_S)).await;
        }
    });
}

// ---------- Commandes (Outils › Mises à jour) ----------

#[tauri::command]
pub fn donnees_etat(app: AppHandle) -> EtatDonnees {
    etat(&app)
}

#[tauri::command]
pub async fn donnees_verifier(app: AppHandle, etat_appli: tauri::State<'_, crate::Etat>) -> Result<EtatDonnees, String> {
    let r = verifier(&app, &etat_appli.http).await;
    noter(&app, r.as_ref().err().map(String::as_str).unwrap_or(""));
    r?;
    Ok(etat(&app))
}

/// Retour arrière : precedent.json redevient actuel.json (au prochain démarrage).
#[tauri::command]
pub fn donnees_revenir(app: AppHandle) -> Result<EtatDonnees, String> {
    let d = dossier(&app).ok_or("Dossier des données introuvable")?;
    if !d.join("precedent.json").exists() {
        return Err("Pas de données d'avant gardées.".into());
    }
    let _ = std::fs::rename(d.join("actuel.json"), d.join("actuel.ancien"));
    std::fs::rename(d.join("precedent.json"), d.join("actuel.json")).map_err(|e| e.to_string())?;
    let _ = std::fs::rename(d.join("actuel.ancien"), d.join("precedent.json"));
    config::journal("Données : retour aux données d'avant (prochain démarrage)");
    Ok(etat(&app))
}

/// Revenir aux données intégrées à l'exe (le paquet téléchargé est mis de côté).
#[tauri::command]
pub fn donnees_integrees(app: AppHandle) -> Result<EtatDonnees, String> {
    let d = dossier(&app).ok_or("Dossier des données introuvable")?;
    if d.join("actuel.json").exists() {
        std::fs::rename(d.join("actuel.json"), d.join("precedent.json")).map_err(|e| e.to_string())?;
    }
    config::journal("Données : retour aux données intégrées (prochain démarrage)");
    Ok(etat(&app))
}

#[cfg(test)]
mod tests {
    use super::*;

    fn paquet(format: u64, app_min: &str, fichiers: Value) -> String {
        serde_json::json!({ "format": format, "version": "2026-12-18T14:00Z-abc1234", "app_min": app_min, "fichiers": fichiers }).to_string()
    }

    #[test]
    fn paquet_valide_et_fichiers_inconnus_ignores() {
        let t = paquet(1, "0.56.0", serde_json::json!({ "positions_connues.json": "{\"objectifs\":{}}", "autre.json": "{}" }));
        let p = analyser(&t, "0.56.10").unwrap();
        assert_eq!(p.version, "2026-12-18T14:00Z-abc1234");
        assert_eq!(p.fichiers.len(), 1);
    }

    #[test]
    fn paquet_refuse_si_format_version_ou_json_mauvais() {
        assert!(analyser(&paquet(2, "0.56.0", serde_json::json!({ "la_source.json": "{}" })), "0.56.10").is_err(), "format inconnu");
        assert!(analyser(&paquet(1, "0.60.0", serde_json::json!({ "la_source.json": "{}" })), "0.56.10").is_err(), "appli trop vieille");
        assert!(analyser(&paquet(1, "0.56.0", serde_json::json!({ "la_source.json": "{abîmé" })), "0.56.10").is_err(), "JSON abîmé");
        assert!(analyser(&paquet(1, "0.56.0", serde_json::json!({})), "0.56.10").is_err(), "vide");
        assert!(analyser("pas du json", "0.56.10").is_err());
    }

    #[test]
    fn sha256_connu() {
        assert_eq!(sha256(b"abc"), "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad");
    }

    #[test]
    fn sans_paquet_les_donnees_integrees_servent() {
        assert_eq!(texte("la_source.json", "{\"integre\":1}"), "{\"integre\":1}");
    }
}
