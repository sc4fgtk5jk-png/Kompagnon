//! Almanax du jour (ou d'un autre jour) : offrande à préparer, bonus, kamas.
//! Source : l'API publique DoduDa (https://api.dofusdu.de), données officielles du jeu.

use crate::Etat;
use serde::Serialize;
use serde_json::Value;
use std::time::Duration;
use tauri::State;

#[derive(Serialize, Clone, Debug, PartialEq)]
pub struct Almanax {
    pub date: String,
    /// Nom de l'objet à offrir.
    pub offrande: String,
    pub quantite: i64,
    /// Description du bonus du jour.
    pub bonus: String,
    /// Type du bonus (ex. « Challenge supplémentaire »).
    pub bonus_detail: String,
    pub kamas: i64,
    /// Image de l'objet (adresse web), vide si inconnue.
    pub image: String,
}

fn adresse(date: &str) -> String {
    let base = std::env::var("ORGANISEUR_ALMANAX")
        .unwrap_or_else(|_| "https://api.dofusdu.de/dofus3/v1/fr/almanax".to_string());
    format!("{}/{date}", base.trim_end_matches('/'))
}

/// AAAA-MM-JJ valide ?
pub fn date_valide(date: &str) -> bool {
    chrono::NaiveDate::parse_from_str(date, "%Y-%m-%d").is_ok() && date.len() == 10
}

pub fn lire_almanax(date: &str, v: &Value) -> Result<Almanax, String> {
    let item = &v["tribute"]["item"];
    let offrande = item["name"].as_str().unwrap_or("").trim().to_string();
    if offrande.is_empty() {
        return Err("Pas d'almanax pour cette date.".into());
    }
    let image = item["image_urls"]["sd"]
        .as_str()
        .or_else(|| item["image_urls"]["icon"].as_str())
        .unwrap_or("")
        .to_string();
    Ok(Almanax {
        date: v["date"].as_str().unwrap_or(date).to_string(),
        offrande,
        quantite: v["tribute"]["quantity"].as_i64().unwrap_or(1),
        bonus: v["bonus"]["description"].as_str().unwrap_or("").trim().to_string(),
        bonus_detail: v["bonus"]["type"]["name"].as_str().unwrap_or("").trim().to_string(),
        kamas: v["reward_kamas"].as_i64().unwrap_or(0),
        image,
    })
}

#[tauri::command]
pub async fn almanax(etat: State<'_, Etat>, date: String) -> Result<Almanax, String> {
    let date = date.trim().to_string();
    if !date_valide(&date) {
        return Err("Date invalide.".into());
    }
    if let Some(a) = etat.almanax.lock().unwrap().get(&date) {
        return Ok(a.clone());
    }
    // L'interface attend 5 secondes au plus : on répond avant.
    let reponse = etat
        .http
        .get(adresse(&date))
        .timeout(Duration::from_millis(4500))
        .send()
        .await
        .map_err(|e| format!("Almanax injoignable : {e}"))?;
    let statut = reponse.status();
    if statut.as_u16() == 404 {
        return Err("Pas d'almanax pour cette date.".into());
    }
    if !statut.is_success() {
        return Err(format!("Almanax indisponible (code {}).", statut.as_u16()));
    }
    let v: Value = reponse.json().await.map_err(|e| format!("Réponse almanax illisible : {e}"))?;
    let a = lire_almanax(&date, &v)?;
    etat.almanax.lock().unwrap().insert(date, a.clone());
    Ok(a)
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    #[test]
    fn lecture_de_la_reponse() {
        let v = json!({
            "date": "2026-12-16",
            "bonus": {"description": "Un challenge supplémentaire est généré contre les monstres de l'île de Nowel.",
                      "type": {"name": "Challenge supplémentaire", "id": "extra-challenge"}},
            "reward_kamas": 1737,
            "tribute": {"item": {"ankama_id": 12898, "name": "Emballage de Nowel Écarlate", "subtype": "resources",
                                  "image_urls": {"icon": "https://api.dofusdu.de/dofus3/v1/img/item/154000-64.png",
                                                 "sd": "https://api.dofusdu.de/dofus3/v1/img/item/154000-128.png"}},
                        "quantity": 2}
        });
        let a = lire_almanax("2026-12-16", &v).unwrap();
        assert_eq!(a.offrande, "Emballage de Nowel Écarlate");
        assert_eq!((a.quantite, a.kamas), (2, 1737));
        assert_eq!(a.bonus_detail, "Challenge supplémentaire");
        assert!(a.image.ends_with("154000-128.png"));
        assert!(lire_almanax("2026-12-16", &json!({})).is_err());
    }

    #[test]
    fn dates() {
        assert!(date_valide("2026-12-16"));
        assert!(!date_valide("2026-13-01"));
        assert!(!date_valide("16/12/2026"));
        assert!(!date_valide("2026-1-1"));
    }
}
