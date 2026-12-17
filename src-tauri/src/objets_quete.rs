//! Objets demandés par les quêtes : nom, niveau, image, recette (métier + ingrédients)
//! et monstres qui les lâchent, pour ne plus avoir à chercher sur internet ce qu'il faut
//! fabriquer ou ramasser.
//!
//! Tout vient de DofusDB (données du jeu, licence LPNC-IA 1.0) : /items, /recipes, /jobs,
//! /monsters. Rien n'est lu dans le jeu.

use crate::dofusdb::{self, entier, liste, liste_entiers, nom_fr, p, Params};
use crate::Etat;
use serde::Serialize;
use serde_json::Value;
use std::collections::HashMap;
use std::sync::{Mutex, OnceLock};
use tauri::State;

#[derive(Serialize, Clone, Debug, PartialEq)]
pub struct Ingredient {
    pub id: i64,
    pub nom: String,
    pub quantite: i64,
    /// Cet ingrédient se fabrique lui aussi (on peut déplier sa recette).
    pub craftable: bool,
}

#[derive(Serialize, Clone, Debug, PartialEq)]
pub struct Recette {
    pub metier: Option<String>,
    pub niveau: Option<i64>,
    pub ingredients: Vec<Ingredient>,
}

#[derive(Serialize, Clone, Debug, PartialEq)]
pub struct DetailObjet {
    pub id: i64,
    pub nom: String,
    pub niveau: Option<i64>,
    pub image: Option<String>,
    pub recette: Option<Recette>,
    /// Quelques monstres qui lâchent l'objet (s'il ne se fabrique pas).
    pub butins: Vec<String>,
}

/// Recette brute de DofusDB → (objet fabriqué, métier, niveau, [(ingrédient, quantité)]).
pub fn lire_recette(v: &Value) -> Option<(i64, Option<i64>, Option<i64>, Vec<(i64, i64)>)> {
    let resultat = entier(&v["resultId"])?;
    let mut ids = liste_entiers(&v["ingredientIds"]);
    if ids.is_empty() {
        // Certaines réponses donnent les ingrédients complets plutôt que leurs identifiants.
        ids = v["ingredients"].as_array().map(|a| a.iter().filter_map(|i| entier(&i["id"])).collect()).unwrap_or_default();
    }
    if ids.is_empty() {
        return None;
    }
    let qtes = liste_entiers(&v["quantities"]);
    let ingredients = ids.iter().enumerate().map(|(i, id)| (*id, qtes.get(i).copied().unwrap_or(1).max(1))).collect();
    let metier = entier(&v["jobId"]).filter(|j| *j > 0);
    let niveau = entier(&v["resultLevel"]).filter(|n| *n > 0);
    Some((resultat, metier, niveau, ingredients))
}

/// Adresse de l'image d'un objet : champ « img » s'il y en a un, sinon d'après « iconId ».
pub fn image_de(v: &Value) -> Option<String> {
    if let Some(u) = v["img"].as_str().filter(|u| u.starts_with("https://")) {
        return Some(u.to_string());
    }
    entier(&v["iconId"]).filter(|i| *i > 0).map(|i| format!("{}/img/items/{i}.png", dofusdb::base().trim_end_matches('/')))
}

fn cache() -> &'static Mutex<HashMap<i64, DetailObjet>> {
    static C: OnceLock<Mutex<HashMap<i64, DetailObjet>>> = OnceLock::new();
    C.get_or_init(|| Mutex::new(HashMap::new()))
}

/// Recettes (par objet fabriqué) de quelques objets.
async fn recettes(client: &reqwest::Client, ids: &[i64]) -> HashMap<i64, (Option<i64>, Option<i64>, Vec<(i64, i64)>)> {
    let mut m = HashMap::new();
    let champs = ["resultId", "jobId", "resultLevel", "ingredientIds", "quantities"];
    if let Ok(data) = dofusdb::par_champ(client, "/recipes", "resultId", ids, &champs).await {
        for v in data {
            if let Some((r, metier, niveau, ing)) = lire_recette(&v) {
                m.entry(r).or_insert((metier, niveau, ing));
            }
        }
    }
    m
}

/// Monstres qui lâchent un objet (au plus 4 noms).
async fn butins(client: &reqwest::Client, id: i64) -> Vec<String> {
    let mut params: Params = vec![p("drops.objectId", id), p("$limit", 4)];
    dofusdb::choisir_champs(&mut params, &["id", "name"]);
    match liste(client, "/monsters", &params).await {
        Ok((data, _)) => {
            let mut noms: Vec<String> = data.iter().map(nom_fr).filter(|n| !n.is_empty()).collect();
            noms.dedup();
            noms
        }
        Err(_) => Vec::new(),
    }
}

#[tauri::command]
pub async fn details_objets(etat: State<'_, Etat>, ids: Vec<i64>) -> Result<Vec<DetailObjet>, String> {
    let ids = dofusdb::sans_doublons(ids.into_iter().filter(|i| *i > 0));
    let manquants: Vec<i64> = {
        let c = cache().lock().unwrap();
        ids.iter().copied().filter(|i| !c.contains_key(i)).collect()
    };
    if !manquants.is_empty() {
        let client = &etat.http;
        let caches = &etat.dofusdb;
        let (objets, recs) = tokio::join!(
            dofusdb::par_ids(client, "/items", &manquants, &["id", "name", "level", "img", "iconId"]),
            recettes(client, &manquants),
        );
        let objets = objets?;
        // Ingrédients : leurs noms, et s'ils se fabriquent eux aussi.
        let ingredients: Vec<i64> =
            dofusdb::sans_doublons(recs.values().flat_map(|(_, _, ing)| ing.iter().map(|(i, _)| *i)));
        let metiers: Vec<i64> = dofusdb::sans_doublons(recs.values().filter_map(|(m, _, _)| *m));
        let (noms_ing, sous_recettes, noms_metiers) = tokio::join!(
            dofusdb::noms(client, caches, "item", &ingredients),
            recettes(client, &ingredients),
            dofusdb::noms(client, caches, "job", &metiers),
        );
        let noms_ing = noms_ing.unwrap_or_default();
        let noms_metiers = noms_metiers.unwrap_or_default();
        // Monstres : seulement pour les objets qui ne se fabriquent pas.
        let sans_recette: Vec<i64> = manquants.iter().copied().filter(|i| !recs.contains_key(i)).take(8).collect();
        let listes = futures_butins(client, &sans_recette).await;

        let mut c = cache().lock().unwrap();
        for v in &objets {
            let Some(id) = entier(&v["id"]) else { continue };
            let recette = recs.get(&id).map(|(metier, niveau, ing)| Recette {
                metier: metier.and_then(|m| noms_metiers.get(&m).cloned()),
                niveau: *niveau,
                ingredients: ing
                    .iter()
                    .map(|(i, q)| Ingredient {
                        id: *i,
                        nom: noms_ing.get(i).cloned().unwrap_or_else(|| format!("Objet {i}")),
                        quantite: *q,
                        craftable: sous_recettes.contains_key(i),
                    })
                    .collect(),
            });
            let d = DetailObjet {
                id,
                nom: nom_fr(v),
                niveau: entier(&v["level"]).filter(|n| *n > 0),
                image: image_de(v),
                recette,
                butins: listes.get(&id).cloned().unwrap_or_default(),
            };
            c.insert(id, d);
        }
    }
    let c = cache().lock().unwrap();
    Ok(ids.iter().filter_map(|i| c.get(i).cloned()).collect())
}

async fn futures_butins(client: &reqwest::Client, ids: &[i64]) -> HashMap<i64, Vec<String>> {
    let mut taches = tokio::task::JoinSet::new();
    for id in ids.iter().copied() {
        let client = client.clone();
        taches.spawn(async move { (id, butins(&client, id).await) });
    }
    let mut m = HashMap::new();
    while let Some(r) = taches.join_next().await {
        if let Ok((id, b)) = r {
            if !b.is_empty() {
                m.insert(id, b);
            }
        }
    }
    m
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    #[test]
    fn recette_lue() {
        let v = json!({"resultId": 8000, "jobId": 28, "resultLevel": 20,
            "ingredientIds": [289, 311, 1782], "quantities": [5, 2]});
        let (r, m, n, ing) = lire_recette(&v).unwrap();
        assert_eq!((r, m, n), (8000, Some(28), Some(20)));
        assert_eq!(ing, vec![(289, 5), (311, 2), (1782, 1)]);
    }

    #[test]
    fn recette_avec_ingredients_complets() {
        let v = json!({"resultId": 5, "ingredients": [{"id": 1}, {"id": 2}], "quantities": [3, 4]});
        assert_eq!(lire_recette(&v).unwrap().3, vec![(1, 3), (2, 4)]);
        assert!(lire_recette(&json!({"resultId": 5})).is_none());
    }

    #[test]
    fn image() {
        assert_eq!(image_de(&json!({"img": "https://api.dofusdb.fr/img/items/1.png"})).as_deref(), Some("https://api.dofusdb.fr/img/items/1.png"));
        assert!(image_de(&json!({"iconId": 42})).unwrap().ends_with("/img/items/42.png"));
        assert!(image_de(&json!({"img": "javascript:alert(1)"})).is_none());
    }
}
