//! Minuteurs : enclos, craft, événements, rappels…
//!
//! Ils tournent ici, côté Rust, et sont enregistrés dans minuteurs.json avec leur heure de
//! fin (horloge du PC) : ils continuent quand les fenêtres sont cachées, après une mise en
//! veille, et un minuteur fini pendant que Kompagnon était fermé sonne dès le démarrage.
//! Quand un minuteur arrive à zéro : événement « minuteur-fini » + petite fenêtre d'alerte
//! au-dessus du jeu (qui ne prend pas le clavier). Rien n'est jamais envoyé au jeu.

use crate::config;
use serde::{Deserialize, Serialize};
use serde_json::Value;
use std::sync::Mutex;
use std::time::{Duration, SystemTime, UNIX_EPOCH};
use tauri::{AppHandle, Emitter, Manager, State};

const FICHIER: &str = "minuteurs.json";
/// 30 jours au plus.
const DUREE_MAX_S: u64 = 30 * 24 * 3600;
const RAPPEL_MS: i64 = 5 * 60 * 1000;
static DEJA_FINIS_AU_DEMARRAGE: std::sync::atomic::AtomicBool = std::sync::atomic::AtomicBool::new(false);

fn vrai() -> bool {
    true
}

#[derive(Serialize, Deserialize, Clone, Debug, PartialEq)]
pub struct Minuteur {
    pub id: u64,
    pub nom: String,
    pub duree_s: u64,
    /// enclos, craft, evenement, perso… (seulement pour l'icône).
    #[serde(default)]
    pub categorie: String,
    /// Perso concerné (facultatif).
    #[serde(default)]
    pub perso: String,
    /// Repart tout seul à chaque fin (ex. enclos toutes les 12 h).
    #[serde(default)]
    pub repete: bool,
    #[serde(default = "vrai")]
    pub son: bool,
    /// Heure de fin (ms depuis 1970) quand il tourne.
    #[serde(default)]
    pub fin_ms: Option<i64>,
    /// Temps restant quand il est en pause.
    #[serde(default)]
    pub reste_ms: Option<i64>,
    /// Arrivé à zéro, en attente d'un « OK ».
    #[serde(default)]
    pub fini: bool,
    #[serde(default)]
    pub fini_a: Option<i64>,
}

#[derive(Default)]
pub struct EtatMinuteurs {
    pub liste: Mutex<Vec<Minuteur>>,
}

pub fn maintenant_ms() -> i64 {
    SystemTime::now().duration_since(UNIX_EPOCH).map(|d| d.as_millis() as i64).unwrap_or(0)
}

/// Passe en « fini » les minuteurs arrivés à zéro et renvoie ceux qui viennent de finir.
/// Un minuteur qui se répète repart aussitôt (en sautant les tours manqués si le PC dormait).
pub fn verifier(liste: &mut [Minuteur], maintenant: i64) -> Vec<Minuteur> {
    let mut finis = Vec::new();
    for m in liste.iter_mut() {
        let Some(fin) = m.fin_ms else { continue };
        if fin > maintenant {
            continue;
        }
        m.fini = true;
        m.fini_a = Some(fin);
        if m.repete && m.duree_s > 0 {
            let pas = m.duree_s as i64 * 1000;
            let tours = (maintenant - fin) / pas + 1;
            m.fin_ms = Some(fin + tours * pas);
        } else {
            m.fin_ms = None;
        }
        finis.push(m.clone());
    }
    finis
}

/// Nom propre, durée possible : sinon un message clair.
pub fn valider(nom: &str, duree_s: u64) -> Result<String, String> {
    let nom: String = nom.trim().chars().take(60).collect();
    if nom.is_empty() {
        return Err("Donne un nom au minuteur (ex. Enclos Cra).".into());
    }
    if duree_s == 0 {
        return Err("Indique une durée (ex. 12h, 45min, 1h30).".into());
    }
    if duree_s > DUREE_MAX_S {
        return Err("30 jours au maximum.".into());
    }
    Ok(nom)
}

#[allow(clippy::too_many_arguments)]
pub fn creer(
    liste: &mut Vec<Minuteur>,
    nom: &str,
    duree_s: u64,
    categorie: &str,
    perso: &str,
    repete: bool,
    son: bool,
    maintenant: i64,
) -> Result<u64, String> {
    let nom = valider(nom, duree_s)?;
    if liste.len() >= 100 {
        return Err("100 minuteurs au maximum : supprimes-en un.".into());
    }
    let id = liste.iter().map(|m| m.id).max().unwrap_or(0) + 1;
    liste.push(Minuteur {
        id,
        nom,
        duree_s,
        categorie: categorie.trim().chars().take(20).collect(),
        perso: perso.trim().chars().take(40).collect(),
        repete,
        son,
        fin_ms: Some(maintenant + duree_s as i64 * 1000),
        reste_ms: None,
        fini: false,
        fini_a: None,
    });
    Ok(id)
}

/// demarrer (ou relancer depuis le début), pause, reprendre, arreter, vu (OK sur l'alerte),
/// rappel (+5 min), supprimer, son (coupe / remet le son).
pub fn appliquer(liste: &mut Vec<Minuteur>, id: u64, action: &str, maintenant: i64) -> Result<(), String> {
    let Some(pos) = liste.iter().position(|m| m.id == id) else {
        return Err("Ce minuteur n'existe plus.".into());
    };
    if action == "supprimer" {
        liste.remove(pos);
        return Ok(());
    }
    let m = &mut liste[pos];
    match action {
        "demarrer" => {
            m.fin_ms = Some(maintenant + m.duree_s as i64 * 1000);
            m.reste_ms = None;
            m.fini = false;
        }
        "pause" => {
            if let Some(fin) = m.fin_ms.take() {
                m.reste_ms = Some((fin - maintenant).max(0));
            }
        }
        "reprendre" => {
            if let Some(reste) = m.reste_ms.take() {
                m.fin_ms = Some(maintenant + reste);
            }
        }
        "arreter" => {
            m.fin_ms = None;
            m.reste_ms = None;
            m.fini = false;
        }
        "vu" => m.fini = false,
        "rappel" => {
            m.fini = false;
            if m.repete {
                // Le prochain tour est déjà parti : on ajoute juste un rappel à part.
                let nom = format!("Rappel : {}", m.nom);
                let (categorie, perso, son) = (m.categorie.clone(), m.perso.clone(), m.son);
                creer(liste, &nom, (RAPPEL_MS / 1000) as u64, &categorie, &perso, false, son, maintenant)?;
            } else {
                m.reste_ms = None;
                m.fin_ms = Some(maintenant + RAPPEL_MS);
            }
        }
        "son" => m.son = !m.son,
        _ => return Err(format!("Action inconnue : {action}")),
    }
    Ok(())
}

// ---------- Côté appli ----------

fn sauver_et_diffuser(app: &AppHandle, liste: &[Minuteur]) {
    match serde_json::to_value(liste) {
        Ok(v) => {
            if let Err(e) = config::ecrire_json(app, FICHIER, &v) {
                config::journal(&format!("Minuteurs non enregistrés : {e}"));
            }
        }
        Err(e) => config::journal(&format!("Minuteurs non enregistrés : {e}")),
    }
    let _ = app.emit("minuteurs-maj", liste);
}

pub fn charger(app: &AppHandle) {
    let liste: Vec<Minuteur> = config::lire_json(app, FICHIER)
        .and_then(|v: Value| serde_json::from_value(v).ok())
        .unwrap_or_default();
    DEJA_FINIS_AU_DEMARRAGE.store(liste.iter().any(|m| m.fini), std::sync::atomic::Ordering::SeqCst);
    *app.state::<EtatMinuteurs>().liste.lock().unwrap() = liste;
}

/// Vérifie chaque seconde. `alerter` montre la fenêtre d'alerte.
pub fn surveiller(app: AppHandle, alerter: fn(&AppHandle)) {
    std::thread::spawn(move || loop {
        std::thread::sleep(Duration::from_secs(1));
        if DEJA_FINIS_AU_DEMARRAGE.swap(false, std::sync::atomic::Ordering::SeqCst) {
            // Finis avant la fermeture et jamais validés : on les remontre.
            alerter(&app);
        }
        let etat = app.state::<EtatMinuteurs>();
        let (finis, copie) = {
            let mut liste = etat.liste.lock().unwrap();
            let finis = verifier(&mut liste, maintenant_ms());
            (finis, liste.clone())
        };
        if finis.is_empty() {
            continue;
        }
        for m in &finis {
            config::journal(&format!("Minuteur fini : {}", m.nom));
        }
        sauver_et_diffuser(&app, &copie);
        let _ = app.emit("minuteur-fini", &finis);
        alerter(&app);
    });
}

#[tauri::command]
pub fn minuteurs(etat: State<'_, EtatMinuteurs>) -> Vec<Minuteur> {
    etat.liste.lock().unwrap().clone()
}

#[tauri::command]
#[allow(clippy::too_many_arguments)]
pub fn creer_minuteur(
    app: AppHandle,
    etat: State<'_, EtatMinuteurs>,
    nom: String,
    duree_s: u64,
    categorie: Option<String>,
    perso: Option<String>,
    repete: Option<bool>,
    son: Option<bool>,
) -> Result<Vec<Minuteur>, String> {
    let copie = {
        let mut liste = etat.liste.lock().unwrap();
        creer(
            &mut liste,
            &nom,
            duree_s,
            categorie.as_deref().unwrap_or(""),
            perso.as_deref().unwrap_or(""),
            repete.unwrap_or(false),
            son.unwrap_or(true),
            maintenant_ms(),
        )?;
        liste.clone()
    };
    sauver_et_diffuser(&app, &copie);
    Ok(copie)
}

#[tauri::command]
pub fn action_minuteur(app: AppHandle, etat: State<'_, EtatMinuteurs>, id: u64, action: String) -> Result<Vec<Minuteur>, String> {
    let copie = {
        let mut liste = etat.liste.lock().unwrap();
        appliquer(&mut liste, id, &action, maintenant_ms())?;
        liste.clone()
    };
    sauver_et_diffuser(&app, &copie);
    Ok(copie)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn liste_avec(repete: bool) -> Vec<Minuteur> {
        let mut l = Vec::new();
        creer(&mut l, " Enclos Cra ", 3600, "enclos", "Cra", repete, true, 1_000).unwrap();
        l
    }

    #[test]
    fn un_minuteur_finit_une_seule_fois() {
        let mut l = liste_avec(false);
        assert_eq!(l[0].nom, "Enclos Cra");
        assert!(verifier(&mut l, 1_000 + 3_599_999).is_empty());
        let finis = verifier(&mut l, 1_000 + 3_600_000);
        assert_eq!(finis.len(), 1);
        assert!(l[0].fini && l[0].fin_ms.is_none());
        assert!(verifier(&mut l, 9_999_999_999).is_empty(), "ne resonne pas");
    }

    #[test]
    fn un_minuteur_repete_repart_et_saute_les_tours_manques() {
        let mut l = liste_avec(true);
        // Le PC a dormi 2 h 30 : un seul « fini », et le prochain tour tombe dans le futur.
        let finis = verifier(&mut l, 1_000 + 9_000_000);
        assert_eq!(finis.len(), 1);
        assert_eq!(l[0].fin_ms, Some(1_000 + 3 * 3_600_000));
        assert!(l[0].fini);
    }

    #[test]
    fn pause_reprendre_garde_le_temps_restant() {
        let mut l = liste_avec(false);
        appliquer(&mut l, 1, "pause", 1_000 + 600_000).unwrap();
        assert_eq!(l[0].reste_ms, Some(3_000_000));
        assert!(verifier(&mut l, 99_999_999).is_empty(), "en pause il ne finit pas");
        appliquer(&mut l, 1, "reprendre", 50_000_000).unwrap();
        assert_eq!(l[0].fin_ms, Some(53_000_000));
    }

    #[test]
    fn rappel_dans_5_minutes() {
        let mut l = liste_avec(false);
        verifier(&mut l, 1_000 + 3_600_000);
        appliquer(&mut l, 1, "rappel", 10_000_000).unwrap();
        assert_eq!(l[0].fin_ms, Some(10_300_000));
        assert!(!l[0].fini);
        // Minuteur qui se répète : un rappel à part, le tour suivant n'est pas touché.
        let mut r = liste_avec(true);
        verifier(&mut r, 1_000 + 3_600_000);
        let fin = r[0].fin_ms;
        appliquer(&mut r, 1, "rappel", 3_700_000).unwrap();
        assert_eq!(r.len(), 2);
        assert_eq!(r[0].fin_ms, fin);
        assert_eq!(r[1].nom, "Rappel : Enclos Cra");
    }

    #[test]
    fn noms_et_durees_controles() {
        let mut l = Vec::new();
        assert!(creer(&mut l, "  ", 60, "", "", false, true, 0).is_err());
        assert!(creer(&mut l, "Craft", 0, "", "", false, true, 0).is_err());
        assert!(creer(&mut l, "Craft", DUREE_MAX_S + 1, "", "", false, true, 0).is_err());
        assert!(appliquer(&mut l, 42, "pause", 0).is_err());
        creer(&mut l, "Craft", 60, "", "", false, true, 0).unwrap();
        appliquer(&mut l, 1, "supprimer", 0).unwrap();
        assert!(l.is_empty());
    }

    #[test]
    fn ancien_fichier_sans_champs_facultatifs() {
        let m: Minuteur = serde_json::from_str(r#"{"id":3,"nom":"Enclos","duree_s":43200}"#).unwrap();
        assert!(m.son && !m.repete && m.fin_ms.is_none());
    }
}
