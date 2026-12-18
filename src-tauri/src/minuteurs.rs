//! Minuteurs : enclos, craft, événements, rappels…
//!
//! Ils tournent ici, côté Rust, et sont enregistrés dans minuteurs.json avec leur heure de
//! fin (horloge du PC) : ils continuent quand les fenêtres sont cachées, après une mise en
//! veille, et un minuteur fini pendant que Kompagnon était fermé sonne dès le démarrage.
//! Quand un minuteur arrive à zéro : événement « minuteur-fini » + petite fenêtre d'alerte
//! au-dessus du jeu (qui ne prend pas le clavier). Rien n'est jamais envoyé au jeu.
//!
//! Archives (minuteurs-archives.json) : chaque minuteur qui arrive à zéro, qu'on arrête en
//! route ou qu'on range avec « archiver » laisse une ligne d'historique (nom, perso, date,
//! durée prévue et durée réelle). Pratique pour garder la trace des runs de donjon.

use crate::config;
use serde::{Deserialize, Serialize};
use serde_json::Value;
use std::sync::Mutex;
use std::time::{Duration, SystemTime, UNIX_EPOCH};
use tauri::{AppHandle, Emitter, Manager, State};

const FICHIER: &str = "minuteurs.json";
const FICHIER_ARCHIVES: &str = "minuteurs-archives.json";
/// Les plus anciennes archives partent au-delà.
pub const ARCHIVES_MAX: usize = 500;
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

/// Une ligne d'historique.
#[derive(Serialize, Deserialize, Clone, Debug, PartialEq)]
pub struct Archive {
    pub id: u64,
    pub nom: String,
    #[serde(default)]
    pub categorie: String,
    #[serde(default)]
    pub perso: String,
    /// Durée réglée.
    pub duree_s: u64,
    /// Temps réellement passé (≤ durée réglée si arrêté avant la fin).
    pub duree_reelle_s: u64,
    /// Début et fin estimés (ms depuis 1970).
    pub debut_ms: i64,
    pub fin_ms: i64,
    /// « fini » (arrivé à zéro), « arrete » (arrêté avant la fin) ou « archive » (rangé à la main).
    pub issue: String,
}

#[derive(Default)]
pub struct EtatMinuteurs {
    pub liste: Mutex<Vec<Minuteur>>,
    /// Toujours verrouillé APRÈS `liste`.
    pub archives: Mutex<Vec<Archive>>,
}

/// Ajoute une ligne d'historique (les plus anciennes partent au-delà de ARCHIVES_MAX).
pub fn archiver(archives: &mut Vec<Archive>, m: &Minuteur, duree_reelle_ms: i64, fin_ms: i64, issue: &str) {
    let reelle = duree_reelle_ms.clamp(0, m.duree_s as i64 * 1000);
    let id = archives.iter().map(|a| a.id).max().unwrap_or(0) + 1;
    archives.push(Archive {
        id,
        nom: m.nom.clone(),
        categorie: m.categorie.clone(),
        perso: m.perso.clone(),
        duree_s: m.duree_s,
        duree_reelle_s: (reelle / 1000) as u64,
        debut_ms: fin_ms - reelle,
        fin_ms,
        issue: issue.into(),
    });
    if archives.len() > ARCHIVES_MAX {
        let trop = archives.len() - ARCHIVES_MAX;
        archives.drain(..trop);
    }
}

/// Temps déjà passé sur le tour en cours (None si le minuteur ne tourne pas et n'est pas en pause).
fn ecoule_ms(m: &Minuteur, maintenant: i64) -> Option<i64> {
    let total = m.duree_s as i64 * 1000;
    if let Some(fin) = m.fin_ms {
        Some((total - (fin - maintenant)).max(0))
    } else {
        m.reste_ms.map(|r| (total - r).max(0))
    }
}

/// Supprime des archives (toutes si `ids` est vide et `tout` vrai). Renvoie le nombre supprimé.
pub fn supprimer_archives_de(archives: &mut Vec<Archive>, ids: &[u64], tout: bool) -> usize {
    let avant = archives.len();
    if tout {
        archives.clear();
    } else {
        archives.retain(|a| !ids.contains(&a.id));
    }
    avant - archives.len()
}

pub fn maintenant_ms() -> i64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_millis() as i64)
        .unwrap_or(0)
}

/// Passe en « fini » les minuteurs arrivés à zéro et renvoie ceux qui viennent de finir.
/// Un minuteur qui se répète repart aussitôt (en sautant les tours manqués si le PC dormait).
pub fn verifier(liste: &mut [Minuteur], archives: &mut Vec<Archive>, maintenant: i64) -> Vec<Minuteur> {
    let mut finis = Vec::new();
    for m in liste.iter_mut() {
        let Some(fin) = m.fin_ms else { continue };
        if fin > maintenant {
            continue;
        }
        archiver(archives, m, m.duree_s as i64 * 1000, fin, "fini");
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
/// rappel (+5 min), supprimer (sans trace), archiver (le range dans l'historique),
/// son (coupe / remet le son).
pub fn appliquer(
    liste: &mut Vec<Minuteur>,
    archives: &mut Vec<Archive>,
    id: u64,
    action: &str,
    maintenant: i64,
) -> Result<(), String> {
    let Some(pos) = liste.iter().position(|m| m.id == id) else {
        return Err("Ce minuteur n'existe plus.".into());
    };
    if action == "supprimer" {
        liste.remove(pos);
        return Ok(());
    }
    if action == "archiver" {
        let m = liste.remove(pos);
        match ecoule_ms(&m, maintenant) {
            // En route : on garde le temps déjà passé.
            Some(e) => archiver(archives, &m, e, maintenant, "archive"),
            // Fini ou arrêté : le tour est déjà dans l'historique, sauf s'il n'a jamais tourné.
            None => {
                if !archives.iter().any(|a| a.nom == m.nom && a.perso == m.perso) {
                    archiver(archives, &m, 0, maintenant, "archive");
                }
            }
        }
        return Ok(());
    }
    let m = &mut liste[pos];
    match action {
        "demarrer" => {
            // Relancé en route : le tour interrompu va dans l'historique.
            if let Some(e) = ecoule_ms(m, maintenant) {
                if e >= 1000 {
                    archiver(archives, m, e, maintenant, "arrete");
                }
            }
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
            if let Some(e) = ecoule_ms(m, maintenant) {
                archiver(archives, m, e, maintenant, "arrete");
            }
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
                creer(
                    liste,
                    &nom,
                    (RAPPEL_MS / 1000) as u64,
                    &categorie,
                    &perso,
                    false,
                    son,
                    maintenant,
                )?;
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

fn sauver_archives(app: &AppHandle, archives: &[Archive]) {
    match serde_json::to_value(archives) {
        Ok(v) => {
            if let Err(e) = config::ecrire_json(app, FICHIER_ARCHIVES, &v) {
                config::journal(&format!("Archives des minuteurs non enregistrées : {e}"));
            }
        }
        Err(e) => config::journal(&format!("Archives des minuteurs non enregistrées : {e}")),
    }
    let _ = app.emit("minuteurs-archives-maj", archives);
}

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
    let archives: Vec<Archive> = config::lire_json(app, FICHIER_ARCHIVES)
        .and_then(|v: Value| serde_json::from_value(v).ok())
        .unwrap_or_default();
    DEJA_FINIS_AU_DEMARRAGE.store(liste.iter().any(|m| m.fini), std::sync::atomic::Ordering::SeqCst);
    let etat = app.state::<EtatMinuteurs>();
    *etat.liste.lock().unwrap() = liste;
    *etat.archives.lock().unwrap() = archives;
}

/// Vérifie chaque seconde. `alerter` montre la fenêtre d'alerte.
pub fn surveiller(app: AppHandle, alerter: fn(&AppHandle)) {
    let _ = std::thread::Builder::new().name("minuteurs".into()).spawn(move || loop {
        std::thread::sleep(Duration::from_secs(1));
        if DEJA_FINIS_AU_DEMARRAGE.swap(false, std::sync::atomic::Ordering::SeqCst) {
            // Finis avant la fermeture et jamais validés : on les remontre.
            alerter(&app);
        }
        let etat = app.state::<EtatMinuteurs>();
        let (finis, copie, copie_archives) = {
            let mut liste = etat.liste.lock().unwrap();
            let mut archives = etat.archives.lock().unwrap();
            let finis = verifier(&mut liste, &mut archives, maintenant_ms());
            (finis, liste.clone(), archives.clone())
        };
        if finis.is_empty() {
            continue;
        }
        for m in &finis {
            config::journal(&format!("Minuteur fini : {}", m.nom));
        }
        sauver_et_diffuser(&app, &copie);
        sauver_archives(&app, &copie_archives);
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
pub fn action_minuteur(
    app: AppHandle,
    etat: State<'_, EtatMinuteurs>,
    id: u64,
    action: String,
) -> Result<Vec<Minuteur>, String> {
    let (copie, copie_archives, archives_changees) = {
        let mut liste = etat.liste.lock().unwrap();
        let mut archives = etat.archives.lock().unwrap();
        let avant = archives.last().map(|a| a.id);
        appliquer(&mut liste, &mut archives, id, &action, maintenant_ms())?;
        let changees = archives.last().map(|a| a.id) != avant;
        (liste.clone(), archives.clone(), changees)
    };
    sauver_et_diffuser(&app, &copie);
    if archives_changees {
        sauver_archives(&app, &copie_archives);
    }
    Ok(copie)
}

#[tauri::command]
pub fn minuteurs_archives(etat: State<'_, EtatMinuteurs>) -> Vec<Archive> {
    etat.archives.lock().unwrap().clone()
}

/// Supprime les archives choisies (ou toutes avec `tout`). Renvoie la liste restante.
#[tauri::command]
pub fn supprimer_archives(
    app: AppHandle,
    etat: State<'_, EtatMinuteurs>,
    ids: Vec<u64>,
    tout: Option<bool>,
) -> Vec<Archive> {
    let copie = {
        let mut archives = etat.archives.lock().unwrap();
        supprimer_archives_de(&mut archives, &ids, tout.unwrap_or(false));
        archives.clone()
    };
    sauver_archives(&app, &copie);
    copie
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
        #[allow(unused_mut)]
        let mut a: Vec<Archive> = Vec::new();
        let mut l = liste_avec(false);
        assert_eq!(l[0].nom, "Enclos Cra");
        assert!(verifier(&mut l, &mut a, 1_000 + 3_599_999).is_empty());
        let finis = verifier(&mut l, &mut a, 1_000 + 3_600_000);
        assert_eq!(finis.len(), 1);
        assert!(l[0].fini && l[0].fin_ms.is_none());
        assert!(verifier(&mut l, &mut a, 9_999_999_999).is_empty(), "ne resonne pas");
    }

    #[test]
    fn un_minuteur_repete_repart_et_saute_les_tours_manques() {
        #[allow(unused_mut)]
        let mut a: Vec<Archive> = Vec::new();
        let mut l = liste_avec(true);
        // Le PC a dormi 2 h 30 : un seul « fini », et le prochain tour tombe dans le futur.
        let finis = verifier(&mut l, &mut a, 1_000 + 9_000_000);
        assert_eq!(finis.len(), 1);
        assert_eq!(l[0].fin_ms, Some(1_000 + 3 * 3_600_000));
        assert!(l[0].fini);
    }

    #[test]
    fn pause_reprendre_garde_le_temps_restant() {
        #[allow(unused_mut)]
        let mut a: Vec<Archive> = Vec::new();
        let mut l = liste_avec(false);
        appliquer(&mut l, &mut a, 1, "pause", 1_000 + 600_000).unwrap();
        assert_eq!(l[0].reste_ms, Some(3_000_000));
        assert!(
            verifier(&mut l, &mut a, 99_999_999).is_empty(),
            "en pause il ne finit pas"
        );
        appliquer(&mut l, &mut a, 1, "reprendre", 50_000_000).unwrap();
        assert_eq!(l[0].fin_ms, Some(53_000_000));
    }

    #[test]
    fn rappel_dans_5_minutes() {
        #[allow(unused_mut)]
        let mut a: Vec<Archive> = Vec::new();
        let mut l = liste_avec(false);
        verifier(&mut l, &mut a, 1_000 + 3_600_000);
        appliquer(&mut l, &mut a, 1, "rappel", 10_000_000).unwrap();
        assert_eq!(l[0].fin_ms, Some(10_300_000));
        assert!(!l[0].fini);
        // Minuteur qui se répète : un rappel à part, le tour suivant n'est pas touché.
        let mut r = liste_avec(true);
        verifier(&mut r, &mut a, 1_000 + 3_600_000);
        let fin = r[0].fin_ms;
        appliquer(&mut r, &mut a, 1, "rappel", 3_700_000).unwrap();
        assert_eq!(r.len(), 2);
        assert_eq!(r[0].fin_ms, fin);
        assert_eq!(r[1].nom, "Rappel : Enclos Cra");
    }

    #[test]
    fn noms_et_durees_controles() {
        #[allow(unused_mut)]
        let mut a: Vec<Archive> = Vec::new();
        let mut l = Vec::new();
        assert!(creer(&mut l, "  ", 60, "", "", false, true, 0).is_err());
        assert!(creer(&mut l, "Craft", 0, "", "", false, true, 0).is_err());
        assert!(creer(&mut l, "Craft", DUREE_MAX_S + 1, "", "", false, true, 0).is_err());
        assert!(appliquer(&mut l, &mut a, 42, "pause", 0).is_err());
        creer(&mut l, "Craft", 60, "", "", false, true, 0).unwrap();
        appliquer(&mut l, &mut a, 1, "supprimer", 0).unwrap();
        assert!(l.is_empty());
    }

    #[test]
    fn ancien_fichier_sans_champs_facultatifs() {
        let m: Minuteur = serde_json::from_str(r#"{"id":3,"nom":"Enclos","duree_s":43200}"#).unwrap();
        assert!(m.son && !m.repete && m.fin_ms.is_none());
    }

    #[test]
    fn un_minuteur_fini_laisse_une_archive() {
        let mut a: Vec<Archive> = Vec::new();
        let mut l = liste_avec(false);
        verifier(&mut l, &mut a, 1_000 + 3_600_000);
        assert_eq!(a.len(), 1);
        assert_eq!(a[0].issue, "fini");
        assert_eq!(a[0].duree_reelle_s, 3600);
        assert_eq!((a[0].debut_ms, a[0].fin_ms), (1_000, 3_601_000));
        assert_eq!(
            (a[0].nom.as_str(), a[0].perso.as_str(), a[0].categorie.as_str()),
            ("Enclos Cra", "Cra", "enclos")
        );
        // « OK » puis archiver : pas de doublon, il quitte la liste.
        appliquer(&mut l, &mut a, 1, "vu", 3_700_000).unwrap();
        appliquer(&mut l, &mut a, 1, "archiver", 3_700_000).unwrap();
        assert!(l.is_empty());
        assert_eq!(a.len(), 1);
    }

    #[test]
    fn arreter_ou_archiver_en_route_garde_le_temps_passe() {
        let mut a: Vec<Archive> = Vec::new();
        let mut l = liste_avec(false);
        // Donjon fini en 20 min sur un minuteur d'1 h : on arrête.
        appliquer(&mut l, &mut a, 1, "arreter", 1_000 + 1_200_000).unwrap();
        assert_eq!(a[0].issue, "arrete");
        assert_eq!(a[0].duree_reelle_s, 1200);
        assert_eq!(a[0].debut_ms, 1_000);
        // Arrêter un minuteur déjà arrêté n'ajoute rien.
        appliquer(&mut l, &mut a, 1, "arreter", 5_000_000).unwrap();
        assert_eq!(a.len(), 1);
        // Relancé puis rangé en pause après 10 min.
        appliquer(&mut l, &mut a, 1, "demarrer", 10_000_000).unwrap();
        appliquer(&mut l, &mut a, 1, "pause", 10_600_000).unwrap();
        appliquer(&mut l, &mut a, 1, "archiver", 20_000_000).unwrap();
        assert!(l.is_empty());
        assert_eq!(a.len(), 2);
        assert_eq!((a[1].issue.as_str(), a[1].duree_reelle_s), ("archive", 600));
        // Supprimer ne laisse aucune trace.
        creer(&mut l, "Craft", 60, "craft", "", false, true, 0).unwrap();
        appliquer(&mut l, &mut a, 1, "supprimer", 30_000).unwrap();
        assert_eq!(a.len(), 2);
    }

    #[test]
    fn archives_limitees_et_suppression_en_lot() {
        let mut a: Vec<Archive> = Vec::new();
        let l = liste_avec(false);
        for i in 0..(ARCHIVES_MAX + 5) {
            archiver(&mut a, &l[0], 1000, i as i64, "fini");
        }
        assert_eq!(a.len(), ARCHIVES_MAX);
        assert_eq!(a[0].fin_ms, 5, "les plus anciennes sont parties");
        let ids: Vec<u64> = a.iter().take(10).map(|x| x.id).collect();
        assert_eq!(supprimer_archives_de(&mut a, &ids, false), 10);
        assert_eq!(a.len(), ARCHIVES_MAX - 10);
        assert_eq!(supprimer_archives_de(&mut a, &[], true), ARCHIVES_MAX - 10);
        assert!(a.is_empty());
    }
}
