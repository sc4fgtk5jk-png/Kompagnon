//! Quêtes d'événements temporaires (ex. « Histoire de Zabelle » de Welsh & Shedar).
//! Gardées à part des quêtes permanentes : leurs données vivent dans `evenements.json`
//! et un événement disparaît tout seul de Kompagnon après sa date `masquer_apres`.

use serde_json::Value;
use std::sync::OnceLock;

fn donnees() -> &'static Value {
    static D: OnceLock<Value> = OnceLock::new();
    D.get_or_init(|| serde_json::from_str(&crate::donnees::texte("evenements.json", include_str!("evenements.json"))).unwrap_or(Value::Null))
}

/// Tous les événements connus (y compris passés).
pub fn tous() -> Vec<Value> {
    donnees()["evenements"].as_array().cloned().unwrap_or_default()
}

/// Les positions vérifiées des objectifs de quêtes d'événements, au même format que
/// `positions_connues.json` (clé = identifiant de l'objectif).
pub fn positions_json() -> Value {
    let mut objectifs = serde_json::Map::new();
    for e in tous() {
        if let Some(p) = e["positions"].as_object() {
            for (k, v) in p {
                objectifs.insert(k.clone(), v.clone());
            }
        }
    }
    serde_json::json!({ "objectifs": objectifs })
}

/// Date du jour au format AAAA-MM-JJ (UTC, suffisant pour masquer un événement fini).
fn aujourd_hui() -> String {
    chrono::Utc::now().format("%Y-%m-%d").to_string()
}

fn visibles(jour: &str) -> Vec<Value> {
    tous()
        .into_iter()
        .filter(|e| e["masquer_apres"].as_str().map(|m| jour <= m).unwrap_or(true))
        .collect()
}

#[tauri::command]
pub fn liste_evenements() -> Vec<Value> {
    visibles(&aujourd_hui())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn zabelle_present_et_complet() {
        let e = tous();
        let z = e.iter().find(|e| e["id"] == "welsh-shedar-2026").expect("événement Zabelle");
        let q = z["quetes"].as_array().unwrap();
        assert_eq!(q.len(), 12);
        let codes: Vec<&str> = q.iter().filter_map(|x| x["code"].as_str()).filter(|c| !c.is_empty()).collect();
        assert_eq!(codes, ["BARLEY", "WHEAT", "MALT", "HOP", "CLOVER", "MINT", "CORN", "ONION"]);
        assert!(z["positions"].as_object().unwrap().len() >= 20);
    }

    #[test]
    fn masque_apres_la_date() {
        assert!(visibles("2026-12-17").iter().any(|e| e["id"] == "welsh-shedar-2026"));
        assert!(!visibles("2099-01-01").iter().any(|e| e["id"] == "welsh-shedar-2026"));
    }
}
