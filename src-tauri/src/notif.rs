//! Notifications sur le téléphone, via le service gratuit ntfy (appli ntfy sur Android / iPhone,
//! abonnée au même « sujet » que Kompagnon). Kompagnon envoie un court message quand le
//! Gardien voit un perso déconnecté, et (si on le veut) quand c'est le tour d'un perso alors
//! que personne ne touche au PC depuis quelques minutes. Rien n'est lu dans le jeu.

use crate::config;
use crate::Etat;
use serde_json::json;
use std::collections::HashMap;
use std::sync::Mutex;
use std::time::{Duration, Instant};
use tauri::{AppHandle, Manager};

const SERVEUR: &str = "https://ntfy.sh/";
/// Un même perso n'envoie pas plus d'un « c'est ton tour » par minute.
const ECART_TOUR: Duration = Duration::from_secs(60);

static DERNIERS_TOURS: Mutex<Option<HashMap<String, Instant>>> = Mutex::new(None);

/// Sujet ntfy acceptable : 6 à 64 lettres, chiffres, - ou _ (pas d'espace ni de /).
pub fn sujet_valide(s: &str) -> bool {
    let s = s.trim();
    (6..=64).contains(&s.len()) && s.chars().all(|c| c.is_ascii_alphanumeric() || c == '-' || c == '_')
}

/// Corps JSON envoyé à ntfy (UTF-8 accepté pour le titre et le message).
pub fn corps(sujet: &str, titre: &str, message: &str, etiquette: &str, priorite: u8) -> serde_json::Value {
    json!({ "topic": sujet.trim(), "title": titre, "message": message, "tags": [etiquette], "priority": priorite })
}

async fn poster(client: &reqwest::Client, corps: serde_json::Value) -> Result<(), String> {
    let r = client.post(SERVEUR).json(&corps).send().await.map_err(|e| format!("ntfy injoignable : {e}"))?;
    if r.status().is_success() {
        Ok(())
    } else {
        Err(format!("ntfy a refusé le message (code {})", r.status().as_u16()))
    }
}

/// Envoie en arrière-plan (sans bloquer), si un sujet est réglé.
pub fn envoyer(app: &AppHandle, titre: &str, message: &str, etiquette: &str, priorite: u8) {
    let etat = app.state::<Etat>();
    let sujet = etat.config.lock().unwrap().notif_sujet.clone();
    if !sujet_valide(&sujet) {
        return;
    }
    let client = etat.http.clone();
    let c = corps(&sujet, titre, message, etiquette, priorite);
    tauri::async_runtime::spawn(async move {
        if let Err(e) = poster(&client, c).await {
            config::journal(&format!("Notif téléphone : {e}"));
        }
    });
}

/// Un perso clignote (début de son tour) : prévenir le téléphone si on est loin du PC.
pub fn tour_peut_etre_loin(app: &AppHandle, nom: &str) {
    let etat = app.state::<Etat>();
    let (actif, minutes) = {
        let c = etat.config.lock().unwrap();
        (c.notif_tour && sujet_valide(&c.notif_sujet), c.notif_absent_min.max(1))
    };
    if !actif || crate::surveillance::imp::secondes_sans_saisie() < u64::from(minutes) * 60 {
        return;
    }
    {
        let mut d = DERNIERS_TOURS.lock().unwrap();
        let carte = d.get_or_insert_with(HashMap::new);
        if carte.get(nom).is_some_and(|t| t.elapsed() < ECART_TOUR) {
            return;
        }
        carte.insert(nom.to_string(), Instant::now());
    }
    envoyer(app, &format!("Tour de {nom}"), &format!("C'est au tour de {nom} de jouer."), "crossed_swords", 4);
}

/// Bouton « Tester » : envoie un message d'essai au sujet donné (pas encore enregistré).
#[tauri::command]
pub async fn tester_notif(app: AppHandle, sujet: String) -> Result<(), String> {
    if !sujet_valide(&sujet) {
        return Err("Nom de sujet invalide : 6 à 64 lettres, chiffres, - ou _.".into());
    }
    let client = app.state::<Etat>().http.clone();
    poster(&client, corps(&sujet, "Kompagnon", "Ça marche ! Les alertes de Kompagnon arriveront ici.", "white_check_mark", 3)).await
}

/// Cases « Notif téléphone » (appliquées tout de suite).
#[tauri::command]
pub fn reglage_notif(app: AppHandle, sujet: String, deco: bool, tour: bool, absent_min: u32) -> Result<(), String> {
    let sujet = sujet.trim().to_string();
    if !sujet.is_empty() && !sujet_valide(&sujet) {
        return Err("Nom de sujet invalide : 6 à 64 lettres, chiffres, - ou _.".into());
    }
    crate::modifier_config(&app, |c| {
        c.notif_sujet = sujet;
        c.notif_deco = deco;
        c.notif_tour = tour;
        c.notif_absent_min = absent_min.clamp(1, 60);
    })
    .map(|_| ())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn sujets() {
        assert!(sujet_valide("kompagnon-a1b2c3d4"));
        assert!(!sujet_valide("abc"));
        assert!(!sujet_valide("avec espace"));
        assert!(!sujet_valide("a/b/c/d/e"));
        assert!(!sujet_valide(""));
    }

    #[test]
    fn corps_json() {
        let c = corps(" kompagnon-x1y2z3 ", "Tour de Kéké", "C'est à toi", "crossed_swords", 4);
        assert_eq!(c["topic"], "kompagnon-x1y2z3");
        assert_eq!(c["title"], "Tour de Kéké");
        assert_eq!(c["tags"][0], "crossed_swords");
        assert_eq!(c["priority"], 4);
    }
}
