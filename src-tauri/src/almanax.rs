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
    pub item_id: Option<i64>,
    pub quantite: i64,
    /// Description du bonus du jour.
    pub bonus: String,
    /// Type du bonus (ex. « Challenge supplémentaire »).
    pub bonus_detail: String,
    pub kamas: i64,
    /// Image de l'objet (adresse web), vide si inconnue.
    pub image: String,
}

fn localiser(valeur: String, english: Option<bool>) -> String {
    if english == Some(true) {
        valeur.replace("/v1/fr/almanax", "/v1/en/almanax")
    } else {
        valeur
    }
}

fn cle_langue(date: &str, english: Option<bool>) -> String {
    if english == Some(true) { format!("en/{date}") } else { date.to_string() }
}

fn base() -> String {
    std::env::var("ORGANISEUR_ALMANAX")
        .unwrap_or_else(|_| "https://api.dofusdu.de/dofus3/v1/fr/almanax".to_string())
        .trim_end_matches('/')
        .to_string()
}

fn adresse(date: &str) -> String {
    format!("{}/{date}", base())
}

/// Nombre de jours affichés dans « Almanax de la semaine ».
pub const JOURS_SEMAINE: i64 = 7;

/// Dernier jour (inclus) d'une semaine qui commence à `debut`.
pub fn fin_semaine(debut: &str) -> Option<String> {
    let d = chrono::NaiveDate::parse_from_str(debut, "%Y-%m-%d").ok()?;
    Some((d + chrono::Duration::days(JOURS_SEMAINE - 1)).format("%Y-%m-%d").to_string())
}

/// Un seul appel pour toute la semaine : l'API accepte une plage (bornes incluses).
fn adresse_semaine(debut: &str, fin: &str) -> String {
    format!("{}?range[from]={debut}&range[to]={fin}", base())
}

/// Lit la réponse « plage » de l'API (une liste de jours), triée par date.
/// Les jours illisibles sont ignorés plutôt que de tout faire échouer.
pub fn lire_semaine(v: &Value) -> Result<Vec<Almanax>, String> {
    let liste = v.as_array().ok_or("Réponse almanax inattendue.")?;
    let mut jours: Vec<Almanax> = liste
        .iter()
        .filter_map(|j| {
            let date = j["date"].as_str().unwrap_or("").to_string();
            lire_almanax(&date, j).ok().filter(|a| date_valide(&a.date))
        })
        .collect();
    jours.sort_by(|a, b| a.date.cmp(&b.date));
    jours.dedup_by(|a, b| a.date == b.date);
    if jours.is_empty() {
        return Err("Pas d'almanax pour ces dates.".into());
    }
    Ok(jours)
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
        item_id: item["ankama_id"].as_i64().filter(|id| *id > 0),
        quantite: v["tribute"]["quantity"].as_i64().unwrap_or(1),
        bonus: v["bonus"]["description"].as_str().unwrap_or("").trim().to_string(),
        bonus_detail: v["bonus"]["type"]["name"].as_str().unwrap_or("").trim().to_string(),
        kamas: v["reward_kamas"].as_i64().unwrap_or(0),
        image,
    })
}

#[tauri::command]
pub async fn almanax(etat: State<'_, Etat>, date: String, english: Option<bool>) -> Result<Almanax, String> {
    let date = date.trim().to_string();
    if !date_valide(&date) {
        return Err("Date invalide.".into());
    }
    if let Some(a) = etat.almanax.lock().unwrap().get(&cle_langue(&date, english)) {
        return Ok(a.clone());
    }
    // L'interface attend 5 secondes au plus : on répond avant.
    let reponse = etat
        .http
        .get(localiser(adresse(&date), english))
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
    etat.almanax.lock().unwrap().insert(cle_langue(&date, english), a.clone());
    Ok(a)
}

/// Les 7 jours à partir de `debut` (le jour du PC), en un seul appel réseau.
/// Chaque jour reçu remplit aussi le cache du jour par jour (onglets Aujourd'hui/Demain, guide).
#[tauri::command]
pub async fn almanax_semaine(etat: State<'_, Etat>, debut: String, english: Option<bool>) -> Result<Vec<Almanax>, String> {
    let debut = debut.trim().to_string();
    if !date_valide(&debut) {
        return Err("Date invalide.".into());
    }
    let fin = fin_semaine(&debut).ok_or("Date invalide.")?;
    // Déjà tout en cache ? (ex. semaine déjà ouverte)
    {
        let cache = etat.almanax.lock().unwrap();
        let d0 = chrono::NaiveDate::parse_from_str(&debut, "%Y-%m-%d").unwrap();
        let jours: Vec<Almanax> = (0..JOURS_SEMAINE)
            .filter_map(|i| cache.get(&cle_langue(&(d0 + chrono::Duration::days(i)).format("%Y-%m-%d").to_string(), english)).cloned())
            .collect();
        if jours.len() as i64 == JOURS_SEMAINE {
            return Ok(jours);
        }
    }
    let reponse = etat
        .http
        .get(localiser(adresse_semaine(&debut, &fin), english))
        .timeout(Duration::from_millis(6000))
        .send()
        .await
        .map_err(|e| format!("Almanax injoignable : {e}"))?;
    let statut = reponse.status();
    if statut.as_u16() == 404 {
        return Err("Pas d'almanax pour ces dates.".into());
    }
    if !statut.is_success() {
        return Err(format!("Almanax indisponible (code {}).", statut.as_u16()));
    }
    let v: Value = reponse.json().await.map_err(|e| format!("Réponse almanax illisible : {e}"))?;
    let jours: Vec<Almanax> = lire_semaine(&v)?
        .into_iter()
        .filter(|a| a.date >= debut && a.date <= fin)
        .collect();
    let mut cache = etat.almanax.lock().unwrap();
    for a in &jours {
        cache.insert(cle_langue(&a.date, english), a.clone());
    }
    Ok(jours)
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
        assert_eq!(a.item_id,Some(12898));
        assert_eq!(a.offrande, "Emballage de Nowel Écarlate");
        assert_eq!((a.quantite, a.kamas), (2, 1737));
        assert_eq!(a.bonus_detail, "Challenge supplémentaire");
        assert!(a.image.ends_with("154000-128.png"));
        assert!(lire_almanax("2026-12-16", &json!({})).is_err());
    }

    #[test]
    fn semaine() {
        assert_eq!(fin_semaine("2026-12-28").as_deref(), Some("2027-01-03"));
        assert_eq!(fin_semaine("bof"), None);
        assert!(adresse_semaine("2026-12-16", "2026-12-22").ends_with("/almanax?range[from]=2026-12-16&range[to]=2026-12-22"));
        let jour = |d: &str, nom: &str| json!({"date": d, "bonus": {"description": "b", "type": {"name": "t"}},
            "reward_kamas": 10, "tribute": {"item": {"name": nom, "image_urls": {}}, "quantity": 3}});
        let v = json!([jour("2026-12-17", "B"), jour("2026-12-16", "A"), {"date": "2026-12-18"}, jour("2026-12-16", "A")]);
        let s = lire_semaine(&v).unwrap();
        assert_eq!(s.iter().map(|a| a.offrande.as_str()).collect::<Vec<_>>(), vec!["A", "B"]);
        assert!(lire_semaine(&json!([])).is_err());
        assert!(lire_semaine(&json!({"x": 1})).is_err());
    }

    #[test]
    fn dates() {
        assert!(date_valide("2026-12-16"));
        assert!(!date_valide("2026-13-01"));
        assert!(!date_valide("16/12/2026"));
        assert!(!date_valide("2026-1-1"));
    }
}
