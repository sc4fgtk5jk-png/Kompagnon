//! Mode sûr (feuille de route, étape 0) : une fonction de fond qui plante se coupe seule,
//! Kompagnon continue de tourner.
//!
//! Chaque fonction de fond tourne dans un fil nommé (position, mixeur, surveillance…). Si un
//! fil panique, le crochet de panique note l'incident (journal + mode-sur.json + rapport prêt à
//! copier) et prévient la fenêtre principale ; le fil s'arrête, le reste de l'appli continue.
//! Une fonction qui a planté lors de deux lancements de suite n'est plus démarrée jusqu'à ce
//! que le joueur clique « Réactiver » (onglet Outils, Dépannage). Rien n'est envoyé nulle part :
//! le rapport reste dans le dossier de Kompagnon, le joueur le copie s'il le veut.

use serde::{Deserialize, Serialize};
use std::collections::BTreeMap;
use std::path::PathBuf;
use std::sync::{Mutex, OnceLock};
use tauri::{AppHandle, Emitter};

pub const FICHIER: &str = "mode-sur.json";
pub const RAPPORT: &str = "rapport-plantage.txt";

/// Fils surveillés : nom du fil → (clé de la fonction, nom affiché).
pub const FONCTIONS: [(&str, &str, &str); 6] = [
    ("position-joueur", "position", "Position automatique (lecture du coin de l'écran)"),
    ("mixeur-son", "mixeur", "Mixeur de son"),
    ("surveillance", "surveillance", "Gardien, temps de jeu et anti-veille"),
    ("minuteurs", "minuteurs", "Minuteurs"),
    ("cadres-couleur", "cadres", "Cadres de couleur"),
    ("places-fenetres", "placement", "Mémoire de la place des fenêtres"),
];

#[derive(Clone, Debug, Default, Serialize, Deserialize, PartialEq)]
pub struct Incident {
    /// Nombre de lancements de suite où la fonction a planté.
    pub fois: u32,
    pub date: String,
    pub message: String,
    /// Plantée pendant ce lancement (coupée jusqu'au prochain).
    #[serde(default)]
    pub ce_lancement: bool,
}

pub type Incidents = BTreeMap<String, Incident>;

static DOSSIER: OnceLock<PathBuf> = OnceLock::new();
static APP: OnceLock<AppHandle> = OnceLock::new();
static ETAT: Mutex<Option<Incidents>> = Mutex::new(None);

pub fn fonction_du_fil(fil: &str) -> Option<(&'static str, &'static str)> {
    FONCTIONS.iter().find(|(f, _, _)| *f == fil).map(|(_, cle, nom)| (*cle, *nom))
}

/// Au lancement : les incidents du lancement précédent deviennent « fois » ; une fonction qui
/// n'a pas replanté depuis est oubliée au bout d'un lancement propre.
pub fn nouveau_lancement(avant: Incidents) -> Incidents {
    avant
        .into_iter()
        .filter(|(_, i)| i.ce_lancement || i.fois >= 2)
        .map(|(k, mut i)| {
            i.ce_lancement = false;
            (k, i)
        })
        .collect()
}

/// Une fonction est coupée au lancement si elle a planté deux lancements de suite.
pub fn coupee_au_lancement(incidents: &Incidents, cle: &str) -> bool {
    incidents.get(cle).map(|i| i.fois >= 2).unwrap_or(false)
}

pub fn noter(incidents: &mut Incidents, cle: &str, message: &str, date: &str) {
    let i = incidents.entry(cle.to_string()).or_default();
    if !i.ce_lancement {
        i.fois += 1;
        i.ce_lancement = true;
    }
    i.date = date.to_string();
    i.message = message.chars().take(300).collect();
}

fn sauver(incidents: &Incidents) {
    if let (Some(d), Ok(v)) = (DOSSIER.get(), serde_json::to_value(incidents)) {
        let _ = crate::config::ecrire_json_dans(d, FICHIER, &v);
    }
}

/// À appeler une fois au démarrage, avant de lancer les fils.
pub fn installer(app: &AppHandle) {
    let Ok(d) = crate::config::dossier(app) else { return };
    let _ = DOSSIER.set(d.clone());
    let _ = APP.set(app.clone());
    let avant: Incidents = std::fs::read_to_string(d.join(FICHIER))
        .ok()
        .and_then(|t| serde_json::from_str(&t).ok())
        .unwrap_or_default();
    let incidents = nouveau_lancement(avant);
    sauver(&incidents);
    *ETAT.lock().unwrap_or_else(|e| e.into_inner()) = Some(incidents);

    let precedent = std::panic::take_hook();
    std::panic::set_hook(Box::new(move |info| {
        let fil = std::thread::current().name().unwrap_or("sans nom").to_string();
        let message = if let Some(s) = info.payload().downcast_ref::<&str>() {
            s.to_string()
        } else if let Some(s) = info.payload().downcast_ref::<String>() {
            s.clone()
        } else {
            "panique".to_string()
        };
        let lieu = info.location().map(|l| format!("{}:{}", l.file(), l.line())).unwrap_or_default();
        let date = chrono::Local::now().format("%Y-%m-%d %H:%M:%S").to_string();
        crate::config::journal(&format!("PLANTAGE dans le fil « {fil} » : {message} ({lieu})"));
        // Rapport prêt à copier (jamais envoyé tout seul).
        if let Some(d) = DOSSIER.get() {
            let texte = format!(
                "Kompagnon {} — rapport de plantage\nDate : {date}\nFil : {fil}\nMessage : {message}\nLieu : {lieu}\nWindows : {}\n",
                crate::VERSION,
                std::env::consts::OS
            );
            let _ = std::fs::write(d.join(RAPPORT), texte);
        }
        if let Some((cle, nom)) = fonction_du_fil(&fil) {
            if let Ok(mut g) = ETAT.lock() {
                let incidents = g.get_or_insert_with(Incidents::new);
                noter(incidents, cle, &message, &date);
                sauver(incidents);
            }
            if let Some(app) = APP.get() {
                let _ = app.emit("mode-sur", serde_json::json!({ "cle": cle, "nom": nom, "message": message }));
            }
        } else {
            precedent(info);
        }
    }));
}

/// La fonction peut-elle démarrer à ce lancement ?
pub fn autorisee(cle: &str) -> bool {
    let g = ETAT.lock().unwrap_or_else(|e| e.into_inner());
    let coupee = g.as_ref().map(|i| coupee_au_lancement(i, cle)).unwrap_or(false);
    if coupee {
        crate::config::journal(&format!("Mode sûr : « {cle} » n'est pas démarrée (a planté deux lancements de suite)"));
    }
    !coupee
}

/// Incidents en cours, pour l'onglet Outils.
#[tauri::command]
pub fn mode_sur() -> serde_json::Value {
    let g = ETAT.lock().unwrap_or_else(|e| e.into_inner());
    let incidents = g.clone().unwrap_or_default();
    let liste: Vec<_> = incidents
        .iter()
        .map(|(cle, i)| {
            let nom = FONCTIONS.iter().find(|(_, c, _)| c == cle).map(|f| f.2).unwrap_or(cle.as_str());
            serde_json::json!({
                "cle": cle, "nom": nom, "fois": i.fois, "date": i.date, "message": i.message,
                "coupee": i.ce_lancement || i.fois >= 2,
            })
        })
        .collect();
    let rapport = DOSSIER.get().and_then(|d| std::fs::read_to_string(d.join(RAPPORT)).ok());
    serde_json::json!({ "incidents": liste, "rapport": rapport })
}

/// « Réactiver » : la fonction redémarre au prochain lancement de Kompagnon.
#[tauri::command]
pub fn reactiver_fonction(cle: String) {
    let mut g = ETAT.lock().unwrap_or_else(|e| e.into_inner());
    if let Some(i) = g.as_mut() {
        i.remove(&cle);
        sauver(i);
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn coupee_apres_deux_lancements_de_suite() {
        let mut i = Incidents::new();
        noter(&mut i, "position", "boum", "d1");
        noter(&mut i, "position", "re-boum", "d1");
        assert_eq!(i["position"].fois, 1, "deux paniques dans le même lancement = une fois");
        assert!(!coupee_au_lancement(&i, "position"));
        // Lancement suivant : encore un plantage → coupée au lancement d'après.
        let mut i = nouveau_lancement(i);
        assert!(!coupee_au_lancement(&i, "position"), "une seule fois : on retente");
        noter(&mut i, "position", "boum", "d2");
        let i = nouveau_lancement(i);
        assert!(coupee_au_lancement(&i, "position"));
        // Un lancement propre ne la réactive pas tout seul (il faut cliquer Réactiver)…
        let i = nouveau_lancement(i);
        assert!(coupee_au_lancement(&i, "position"));
    }

    #[test]
    fn un_lancement_propre_oublie_un_plantage_isole() {
        let mut i = Incidents::new();
        noter(&mut i, "mixeur", "boum", "d1");
        let i = nouveau_lancement(i); // le lancement suivant ne replante pas
        assert_eq!(i["mixeur"].fois, 1);
        let i = nouveau_lancement(i);
        assert!(i.get("mixeur").is_none(), "oublié après un lancement propre");
    }

    #[test]
    fn fils_connus() {
        assert_eq!(fonction_du_fil("mixeur-son").map(|f| f.0), Some("mixeur"));
        assert_eq!(fonction_du_fil("tokio-runtime-worker"), None);
    }
}
