use crate::Etat;
use serde_json::{json, Value};
use tauri::State;

async fn lire(req: reqwest::RequestBuilder) -> Result<Value, String> {
    req.timeout(std::time::Duration::from_secs(10))
        .send()
        .await
        .and_then(|r| r.error_for_status())
        .map_err(|_| "Catalogue indisponible")?
        .json()
        .await
        .map_err(|_| "Réponse invalide".into())
}

const BASE: &str = "https://api.dofusdu.de/dofus3/v1/fr";

#[tauri::command]
pub async fn chercher_equipement(etat: State<'_, Etat>, texte: String) -> Result<Value, String> {
    let q = texte.trim();
    if !(2..=100).contains(&q.chars().count()) {
        return Err("Recherche invalide".into());
    }
    lire(
        etat.http
            .get(format!("{BASE}/items/equipment/search"))
            .query(&[("query", q)]),
    )
    .await
}

#[tauri::command]
pub async fn lire_equipement(etat: State<'_, Etat>, id: u32) -> Result<Value, String> {
    let item = lire(etat.http.get(format!("{BASE}/items/equipment/{id}"))).await?;
    let set = match item["parent_set"]["id"].as_u64() {
        Some(n) if n > 0 => Some(lire(etat.http.get(format!("{BASE}/sets/{n}"))).await?),
        _ => None,
    };
    Ok(json!({"item":item,"set":set}))
}
