//! Vérification des mises à jour.
//!
//! L'adresse de mise à jour est la dernière release GitHub du dépôt (l'ancien format
//! version.json { "version", "url", "notes" } est encore compris).
//! Si la version annoncée est plus récente que celle de l'appli, un bandeau propose de
//! l'installer : rien ne s'installe sans que l'utilisateur confirme (voir installation.rs).

use crate::config;
use crate::Etat;
use serde::Serialize;
use serde_json::Value;
use std::sync::Mutex;
use std::time::{Duration, SystemTime};
use tauri::{AppHandle, Emitter, Manager, State};

/// On revérifie au bout de 15 minutes si l'appli reste ouverte (avant la 0.56.2 : 6 heures,
/// Kevin attendait la nouvelle version des heures). 4 appels par heure, loin de la limite de
/// GitHub (60 par heure sans compte).
pub const INTERVALLE: Duration = Duration::from_secs(15 * 60);
/// La surveillance en fond se réveille toutes les 5 minutes : elle n'interroge GitHub
/// que si la dernière vérification réussie date de plus de 15 minutes (ou a échoué).
/// Comptée à l'heure de l'horloge, pour que la mise en veille du PC ne décale rien.
pub const TIC: Duration = Duration::from_secs(5 * 60);

/// Sonnette des releases : la CI publie un message sur ce sujet ntfy.sh dès qu'une release
/// stable sort ; Kompagnon l'écoute et vérifie GitHub tout de suite (MAJ quasi instantanée).
/// Le message ne sert que de signal : la version et le zip viennent toujours de GitHub.
pub const SONNETTE: &str = "https://ntfy.sh/kompagnon-releases-k7m2q9xp/json";
/// Au plus une vérification forcée par minute, même si quelqu'un spamme le sujet.
const ECART_SONNETTE: Duration = Duration::from_secs(60);

#[derive(Serialize, Clone, Debug, PartialEq)]
pub struct MiseAJour {
    pub version: String,
    pub url: Option<String>,
    pub notes: Option<String>,
    /// Vrai si le zip peut être installé automatiquement (fichier joint à une release GitHub).
    pub installable: bool,
}

impl MiseAJour {
    fn nouvelle(version: String, url: Option<String>, notes: Option<String>) -> Self {
        let installable = url.as_deref().is_some_and(crate::installation::adresse_installable);
        MiseAJour { version, url, notes, installable }
    }
}

#[derive(Default)]
pub struct EtatMaj {
    dernier: Mutex<Option<(SystemTime, Option<MiseAJour>)>>,
    verrou: tokio::sync::Mutex<()>,
}

/// Morceaux numériques d'une version : « v0.33.1 » → [0, 33, 1].
fn morceaux(v: &str) -> Vec<u64> {
    v.trim()
        .trim_start_matches(['v', 'V'])
        .split(|c: char| !c.is_ascii_digit())
        .filter(|s| !s.is_empty())
        .map(|s| s.parse().unwrap_or(0))
        .collect()
}

/// Vrai si `distante` est plus récente que `locale` (0.4 < 0.33, 0.33 = 0.33.0).
pub fn plus_recente(distante: &str, locale: &str) -> bool {
    let (mut a, mut b) = (morceaux(distante), morceaux(locale));
    if a.is_empty() {
        return false;
    }
    let n = a.len().max(b.len());
    a.resize(n, 0);
    b.resize(n, 0);
    a > b
}

fn texte(v: &Value) -> Option<String> {
    match v {
        Value::String(s) if !s.trim().is_empty() => Some(s.trim().to_string()),
        Value::Number(n) => Some(n.to_string()),
        Value::Array(a) => {
            let lignes: Vec<String> = a.iter().filter_map(texte).collect();
            if lignes.is_empty() {
                None
            } else {
                Some(lignes.join(" · "))
            }
        }
        _ => None,
    }
}

fn champ(v: &Value, noms: &[&str]) -> Option<String> {
    noms.iter().find_map(|n| v.get(*n).and_then(texte))
}

/// Notes lisibles dans le bandeau à partir du texte (Markdown) d'une release GitHub :
/// les premières lignes, sans titres ni puces, coupées à 220 caractères.
fn notes_release(corps: &str) -> Option<String> {
    let lignes: Vec<String> = corps
        .lines()
        .map(|l| l.trim().trim_start_matches(['#', '-', '*', '>', ' ']).trim().replace("**", ""))
        .filter(|l| !l.is_empty())
        .take(6)
        .collect();
    if lignes.is_empty() {
        return None;
    }
    let tout = lignes.join(" · ");
    if tout.chars().count() > 220 {
        Some(tout.chars().take(219).collect::<String>().trim_end().to_string() + "…")
    } else {
        Some(tout)
    }
}

/// Lien de téléchargement d'une release GitHub : le zip joint (de préférence celui qui
/// parle de Windows), sinon la page de la release. Liens https seulement.
fn lien_release(v: &Value) -> Option<String> {
    let https = |u: &str| u.starts_with("https://");
    let zips: Vec<(String, String)> = v
        .get("assets")
        .and_then(Value::as_array)
        .map(|a| {
            a.iter()
                .filter_map(|x| {
                    let nom = x.get("name")?.as_str()?.to_string();
                    let url = x.get("browser_download_url")?.as_str()?.to_string();
                    (nom.to_lowercase().ends_with(".zip") && https(&url)).then_some((nom, url))
                })
                .collect()
        })
        .unwrap_or_default();
    zips.iter()
        .find(|(nom, _)| nom.to_lowercase().contains("windows"))
        .or(zips.first())
        .map(|(_, u)| u.clone())
        .or_else(|| champ(v, &["html_url"]).filter(|u| https(u)))
}

/// Lit la réponse (release GitHub ou ancien version.json). None = rien de plus récent.
pub fn lire_reponse(v: &Value, version_locale: &str) -> Result<Option<MiseAJour>, String> {
    // Format GitHub Releases.
    if let Some(tag) = champ(v, &["tag_name"]) {
        if v.get("draft").and_then(Value::as_bool) == Some(true)
            || v.get("prerelease").and_then(Value::as_bool) == Some(true)
            || !plus_recente(&tag, version_locale)
        {
            return Ok(None);
        }
        let version = tag.trim_start_matches(['v', 'V']).to_string();
        let notes = v.get("body").and_then(Value::as_str).and_then(notes_release).or_else(|| champ(v, &["name"]));
        return Ok(Some(MiseAJour::nouvelle(version, lien_release(v), notes)));
    }
    // Ancien format version.json.
    let version = champ(v, &["version", "derniere", "latest"]).ok_or("pas de numéro de version")?;
    if !plus_recente(&version, version_locale) {
        return Ok(None);
    }
    // Seuls les liens https sont gardés (le bouton « Télécharger » n'ouvre que ceux-là).
    let url = champ(v, &["url", "lien", "telechargement", "download"]).filter(|u| u.starts_with("https://"));
    let notes = champ(v, &["notes", "nouveautes", "changelog"]);
    Ok(Some(MiseAJour::nouvelle(version, url, notes)))
}

/// Interroge l'adresse de mise à jour.
async fn interroger(etat: &Etat) -> Result<Option<MiseAJour>, String> {
    let adresse = etat.config.lock().unwrap().maj_url.trim().to_string();
    if !adresse.starts_with("https://") {
        return Ok(None);
    }
    let reponse = etat
        .http
        .get(&adresse)
        .header("Accept", "application/vnd.github+json")
        .header("X-GitHub-Api-Version", "2022-11-28")
        .timeout(Duration::from_secs(20))
        .send()
        .await
        .map_err(|e| format!("Vérification impossible : {e}"))?;
    // GitHub répond 404 tant qu'aucune release n'est publiée : rien à proposer.
    if reponse.status().as_u16() == 404 && adresse.starts_with("https://api.github.com/") {
        return Ok(None);
    }
    if !reponse.status().is_success() {
        return Err(format!("Vérification impossible : le serveur a répondu {}", reponse.status().as_u16()));
    }
    let corps = reponse.text().await.map_err(|e| format!("Vérification impossible : {e}"))?;
    let v: Value = serde_json::from_str(corps.trim()).map_err(|e| format!("Réponse de mise à jour illisible : {e}"))?;
    lire_reponse(&v, crate::VERSION).map_err(|e| format!("Réponse de mise à jour illisible : {e}"))
}

/// Dernière nouvelle version trouvée (celle que le bandeau propose d'installer).
pub fn derniere(etat: &Etat) -> Option<MiseAJour> {
    etat.maj.dernier.lock().unwrap().as_ref().and_then(|(_, m)| m.clone())
}

/// Une seule vérification à la fois ; le résultat est gardé quelques heures.
pub async fn verifier(etat: &Etat) -> Result<Option<MiseAJour>, String> {
    let _un_a_la_fois = etat.maj.verrou.lock().await;
    if let Some((quand, resultat)) = &*etat.maj.dernier.lock().unwrap() {
        if encore_frais(*quand, SystemTime::now()) {
            return Ok(resultat.clone());
        }
    }
    let resultat = interroger(etat).await;
    match &resultat {
        Ok(r) => {
            *etat.maj.dernier.lock().unwrap() = Some((SystemTime::now(), r.clone()));
            match r {
                Some(m) => config::journal(&format!("Nouvelle version disponible : {}", m.version)),
                None => config::journal("Mise à jour : Kompagnon est à jour."),
            }
        }
        Err(e) => config::journal(e),
    }
    resultat
}

/// Vrai si une vérification faite à `quand` compte encore à l'instant `maintenant`.
/// Horloge reculée (changement d'heure manuel) : on revérifie.
fn encore_frais(quand: SystemTime, maintenant: SystemTime) -> bool {
    maintenant.duration_since(quand).is_ok_and(|d| d < INTERVALLE)
}

/// Faut-il prévenir la fenêtre ? Seulement pour une version pas encore annoncée
/// (la même version retrouvée 15 minutes plus tard ne refait pas apparaître le bandeau).
fn a_annoncer(trouvee: Option<&MiseAJour>, deja: &Option<String>) -> bool {
    trouvee.is_some_and(|m| deja.as_deref() != Some(m.version.as_str()))
}

/// Vérifie au démarrage puis toutes les 15 minutes (et dès que la sonnette ntfy sonne) tant que l'appli reste ouverte
/// (nouvel essai 30 minutes après un échec, ex. pas d'internet) ; prévient la fenêtre
/// principale quand une version pas encore annoncée apparaît.
pub fn surveiller(app: AppHandle) {
    let a = app.clone();
    tauri::async_runtime::spawn(async move {
        loop {
            verifier_et_annoncer(&a).await;
            tokio::time::sleep(TIC).await;
        }
    });
    tauri::async_runtime::spawn(ecouter_sonnette(app));
}

static ANNONCEE: Mutex<Option<String>> = Mutex::new(None);

async fn verifier_et_annoncer(app: &AppHandle) {
    let etat = app.state::<Etat>();
    if let Ok(trouvee) = verifier(&etat).await {
        let mut annoncee = ANNONCEE.lock().unwrap();
        if a_annoncer(trouvee.as_ref(), &annoncee) {
            let m = trouvee.unwrap();
            *annoncee = Some(m.version.clone());
            let _ = app.emit("maj-disponible", m);
        }
    }
}

/// Écoute la sonnette ntfy (flux JSON, une ligne par message) ; reconnexion après 30 s à 5 min.
async fn ecouter_sonnette(app: AppHandle) {
    let mut attente = 30u64;
    let mut derniere_forcee: Option<std::time::Instant> = None;
    loop {
        let client = app.state::<Etat>().http.clone();
        match client.get(SONNETTE).timeout(Duration::from_secs(24 * 3600)).send().await {
            Ok(mut reponse) if reponse.status().is_success() => {
                attente = 30;
                let mut reste = String::new();
                while let Ok(Some(morceau)) = reponse.chunk().await {
                    reste.push_str(&String::from_utf8_lossy(&morceau));
                    while let Some(i) = reste.find('\n') {
                        let ligne: String = reste.drain(..=i).collect();
                        if !est_un_message(&ligne) {
                            continue;
                        }
                        if derniere_forcee.is_some_and(|t| t.elapsed() < ECART_SONNETTE) {
                            continue;
                        }
                        derniere_forcee = Some(std::time::Instant::now());
                        config::journal("Sonnette des releases : nouvelle version annoncée, vérification tout de suite");
                        *app.state::<Etat>().maj.dernier.lock().unwrap() = None;
                        verifier_et_annoncer(&app).await;
                    }
                }
            }
            _ => attente = (attente * 2).min(300),
        }
        tokio::time::sleep(Duration::from_secs(attente)).await;
    }
}

/// Une ligne du flux ntfy est-elle un vrai message ? (les autres : « open », « keepalive »)
fn est_un_message(ligne: &str) -> bool {
    serde_json::from_str::<Value>(ligne.trim()).map(|v| v["event"] == "message").unwrap_or(false)
}

/// Appelé par la fenêtre principale. Répond vite (la fenêtre n'attend que 5 secondes) :
/// si la vérification traîne, elle continue en fond et l'événement « maj-disponible » suivra.
#[tauri::command]
pub async fn verifier_maj(etat: State<'_, Etat>) -> Result<Option<MiseAJour>, String> {
    match tokio::time::timeout(Duration::from_millis(4500), verifier(&etat)).await {
        Ok(r) => r,
        Err(_) => Ok(None),
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    #[test]
    fn sonnette_ne_reagit_qu_aux_messages() {
        assert!(est_un_message(r#"{"id":"a","time":1,"event":"message","topic":"t","message":"Kompagnon v0.56.2"}"#));
        assert!(!est_un_message(r#"{"id":"a","time":1,"event":"keepalive","topic":"t"}"#));
        assert!(!est_un_message(r#"{"event":"open"}"#));
        assert!(!est_un_message("pas du json"));
    }

    #[test]
    fn comparaison_des_versions() {
        assert!(plus_recente("0.34", "0.33.0"));
        assert!(plus_recente("0.33.1", "0.33.0"));
        assert!(plus_recente("1.0", "0.33.0"));
        assert!(!plus_recente("0.33", "0.33.0"));
        assert!(!plus_recente("0.4", "0.33.0"), "0.4 est plus vieille que 0.33");
        assert!(!plus_recente("0.32", "0.33.0"));
        assert!(plus_recente("v0.40", "0.33.0"));
        assert!(!plus_recente("", "0.33.0"));
    }

    #[test]
    fn lecture_de_la_reponse() {
        let r = lire_reponse(&json!({"version": "0.34", "url": "https://drive.google.com/x", "notes": ["A", "B"]}), "0.33.0");
        assert_eq!(
            r,
            Ok(Some(MiseAJour { version: "0.34".into(), url: Some("https://drive.google.com/x".into()), notes: Some("A · B".into()), installable: false }))
        );
        // Lien non sécurisé ignoré, version identique ignorée.
        assert_eq!(lire_reponse(&json!({"version": "0.35", "url": "http://x"}), "0.33.0").unwrap().unwrap().url, None);
        assert_eq!(lire_reponse(&json!({"version": "0.33", "url": ""}), "0.33.0"), Ok(None));
        assert!(lire_reponse(&json!({"erreur": "x"}), "0.33.0").is_err());
    }

    #[test]
    fn lecture_release_github() {
        let release = json!({
            "tag_name": "v0.34.0",
            "name": "Kompagnon 0.34",
            "html_url": "https://github.com/sc4fgtk5jk-png/Kompagnon/releases/tag/v0.34.0",
            "draft": false,
            "prerelease": false,
            "body": "## Nouveautés\r\n- Almanax de la semaine\r\n- **Sons** de notification\r\n",
            "assets": [
                {"name": "sources.tar.gz", "browser_download_url": "https://github.com/x/sources.tar.gz"},
                {"name": "Kompagnon-0.34-Windows.zip", "browser_download_url": "https://github.com/sc4fgtk5jk-png/Kompagnon/releases/download/v0.34.0/Kompagnon-0.34-Windows.zip"}
            ]
        });
        let m = lire_reponse(&release, "0.33.0").unwrap().unwrap();
        assert_eq!(m.version, "0.34.0");
        assert_eq!(m.url.as_deref(), Some("https://github.com/sc4fgtk5jk-png/Kompagnon/releases/download/v0.34.0/Kompagnon-0.34-Windows.zip"));
        assert_eq!(m.notes.as_deref(), Some("Nouveautés · Almanax de la semaine · Sons de notification"));
        assert!(m.installable, "zip joint à la release : installable");
        // Même version ou plus vieille : rien.
        assert_eq!(lire_reponse(&json!({"tag_name": "v0.33.0"}), "0.33.0"), Ok(None));
        assert_eq!(lire_reponse(&json!({"tag_name": "v0.32"}), "0.33.0"), Ok(None));
        // Pré-version ou brouillon : rien.
        assert_eq!(lire_reponse(&json!({"tag_name": "v0.40", "prerelease": true}), "0.33.0"), Ok(None));
        assert_eq!(lire_reponse(&json!({"tag_name": "v0.40", "draft": true}), "0.33.0"), Ok(None));
        // Sans zip joint : la page de la release ; sans texte : le titre.
        let m = lire_reponse(&json!({"tag_name": "v0.35", "name": "Grosse MAJ", "body": "", "html_url": "https://github.com/a/b/releases/tag/v0.35", "assets": []}), "0.33.0").unwrap().unwrap();
        assert_eq!(m.url.as_deref(), Some("https://github.com/a/b/releases/tag/v0.35"));
        assert_eq!(m.notes.as_deref(), Some("Grosse MAJ"));
        assert!(!m.installable, "page de la release : à télécharger à la main");
    }

    #[test]
    fn rythme_de_verification() {
        let t0 = SystemTime::UNIX_EPOCH + Duration::from_secs(1_800_000_000);
        assert!(encore_frais(t0, t0 + Duration::from_secs(10 * 60)), "10 min après : pas de nouvel appel");
        assert!(!encore_frais(t0, t0 + INTERVALLE), "15 min après : on revérifie");
        assert!(!encore_frais(t0, t0 + Duration::from_secs(30 * 3600)), "après une nuit en veille : on revérifie");
        assert!(!encore_frais(t0, t0 - Duration::from_secs(60)), "horloge reculée : on revérifie");
        assert!(TIC < INTERVALLE);
    }

    #[test]
    fn pas_de_double_annonce() {
        let m = |v: &str| MiseAJour { version: v.into(), url: None, notes: None, installable: false };
        assert!(a_annoncer(Some(&m("0.37.0")), &None), "1re fois : annoncée");
        assert!(!a_annoncer(Some(&m("0.37.0")), &Some("0.37.0".into())), "même version 6 h plus tard : rien");
        assert!(a_annoncer(Some(&m("0.38.0")), &Some("0.37.0".into())), "version encore plus récente : annoncée");
        assert!(!a_annoncer(None, &Some("0.37.0".into())), "rien de neuf : rien");
    }

    #[test]
    fn notes_longues_coupees() {
        let n = notes_release(&"mot ".repeat(200)).unwrap();
        assert!(n.chars().count() <= 220 && n.ends_with('…'));
        assert_eq!(notes_release("\n\n## \n"), None);
    }
}
