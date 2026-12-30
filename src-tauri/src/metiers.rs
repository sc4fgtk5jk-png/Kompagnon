//! Guide de montée des métiers 1 → 200 (0.60).
//!
//! Données du jeu via DofusDB (licence LPNC-IA 1.0) : /jobs (les métiers), /recipes (niveau
//! de chaque recette et ses ingrédients), /skills (ressources à récolter et leur niveau de
//! déblocage). Le choix du « meilleur » craft par palier est fait dans l'interface.

use crate::dofusdb::{self, choisir_champs, entier, liste, liste_entiers, nom_fr, p, texte_fr, Params};
use crate::Etat;
use serde::Serialize;
use serde_json::Value;
use std::collections::HashMap;
use std::sync::{Mutex, OnceLock};
use tauri::State;

#[derive(Serialize, Clone, Debug, PartialEq)]
pub struct Metier {
    pub id: i64,
    pub nom: String,
}

#[derive(Serialize, Clone, Debug, PartialEq)]
pub struct Ingredient {
    pub id: i64,
    pub nom: String,
    pub quantite: i64,
}

#[derive(Serialize, Clone, Debug, PartialEq)]
pub struct Recette {
    pub id: i64,
    pub nom: String,
    pub niveau: i64,
    pub ingredients: Vec<Ingredient>,
}

#[derive(Serialize, Clone, Debug, PartialEq)]
pub struct Recolte {
    pub niveau: i64,
    pub id: i64,
    pub nom: String,
}

#[derive(Serialize, Clone, Debug, PartialEq)]
pub struct DetailMetier {
    pub id: i64,
    pub recettes: Vec<Recette>,
    pub recoltes: Vec<Recolte>,
}

fn cache() -> &'static Mutex<HashMap<i64, DetailMetier>> {
    static C: OnceLock<Mutex<HashMap<i64, DetailMetier>>> = OnceLock::new();
    C.get_or_init(|| Mutex::new(HashMap::new()))
}

/// Recette brute → (objet, nom, niveau, [(ingrédient, quantité)]).
pub fn lire_recette(v: &Value) -> Option<(i64, String, i64, Vec<(i64, i64)>)> {
    let id = entier(&v["resultId"])?;
    let nom = texte_fr(&v["resultName"]);
    let niveau = entier(&v["resultLevel"]).unwrap_or(1).max(1);
    let ids = liste_entiers(&v["ingredientIds"]);
    let q = liste_entiers(&v["quantities"]);
    let ing = ids.iter().enumerate().map(|(i, x)| (*x, q.get(i).copied().unwrap_or(1).max(1))).collect();
    Some((id, nom, niveau, ing))
}

/// Ressources récoltées : une par niveau de déblocage (la première trouvée).
pub fn lire_recoltes(skills: &[Value]) -> Vec<(i64, i64)> {
    let mut r: Vec<(i64, i64)> = skills
        .iter()
        .filter_map(|s| {
            let res = entier(&s["gatheredRessourceItem"]).filter(|x| *x > 0)?;
            Some((entier(&s["levelMin"]).unwrap_or(1).max(1), res))
        })
        .collect();
    r.sort();
    r.dedup_by_key(|x| x.1);
    r
}

#[tauri::command]
pub async fn metiers_liste(etat: State<'_, Etat>) -> Result<Vec<Metier>, String> {
    let mut params: Params = vec![p("$limit", 50)];
    choisir_champs(&mut params, &["id", "name"]);
    let (data, _) = liste(&etat.http, "/jobs", &params).await?;
    let mut r: Vec<Metier> = data
        .iter()
        .filter_map(|v| Some(Metier { id: entier(&v["id"])?, nom: nom_fr(v) }))
        .filter(|m| m.id > 1 && !m.nom.is_empty() && !matches!(m.id, 75 | 78)) // Temporis
        .collect();
    r.sort_by(|a, b| dofusdb::normaliser(&a.nom).cmp(&dofusdb::normaliser(&b.nom)));
    Ok(r)
}

#[tauri::command]
pub async fn metier_detail(etat: State<'_, Etat>, id: i64) -> Result<DetailMetier, String> {
    if let Some(d) = cache().lock().unwrap().get(&id) {
        return Ok(d.clone());
    }
    let client = &etat.http;
    let mut params: Params = vec![p("jobId", id), p("$sort[resultLevel]", 1), p("$sort[resultId]", 1)];
    choisir_champs(&mut params, &["resultId", "resultName", "resultLevel", "ingredientIds", "quantities"]);
    let brutes = dofusdb::toutes_les_pages(client, "/recipes", &params, 3000).await?;
    let recettes: Vec<_> = brutes.iter().filter_map(lire_recette).collect();

    let mut params: Params = vec![p("parentJobId", id), p("$limit", 50)];
    choisir_champs(&mut params, &["levelMin", "gatheredRessourceItem"]);
    let (skills, _) = liste(client, "/skills", &params).await?;
    let recoltes = lire_recoltes(&skills);

    let mut ids: Vec<i64> = recettes.iter().flat_map(|r| r.3.iter().map(|x| x.0)).collect();
    ids.extend(recoltes.iter().map(|x| x.1));
    let ids = dofusdb::sans_doublons(ids);
    let noms: HashMap<i64, String> = dofusdb::par_ids(client, "/items", &ids, &["id", "name"])
        .await?
        .iter()
        .filter_map(|v| Some((entier(&v["id"])?, nom_fr(v))))
        .collect();
    let nom = |i: i64| noms.get(&i).cloned().unwrap_or_else(|| format!("Objet {i}"));
    let d = DetailMetier {
        id,
        recettes: recettes
            .into_iter()
            .filter(|r| !r.1.is_empty())
            .map(|(rid, n, niveau, ing)| Recette {
                id: rid,
                nom: n,
                niveau,
                ingredients: ing.into_iter().map(|(i, q)| Ingredient { id: i, nom: nom(i), quantite: q }).collect(),
            })
            .collect(),
        recoltes: recoltes.into_iter().map(|(niveau, i)| Recolte { niveau, id: i, nom: nom(i) }).collect(),
    };
    if !d.recettes.is_empty() || !d.recoltes.is_empty() {
        cache().lock().unwrap().insert(id, d.clone());
    }
    Ok(d)
}

#[cfg(test)]
mod tests_metiers {
    use super::*;
    use serde_json::json;

    #[test]
    fn recette_et_recoltes() {
        // Réponses réelles de DofusDB (Paysan, jobId 28).
        let r = json!({"resultId":468,"resultLevel":1,"ingredientIds":[289],"quantities":[4],"resultName":{"fr":"Pain d'Incarnam"}});
        assert_eq!(lire_recette(&r), Some((468, "Pain d'Incarnam".to_string(), 1, vec![(289, 4)])));
        let s = vec![
            json!({"levelMin":1,"gatheredRessourceItem":-1}),
            json!({"levelMin":20,"gatheredRessourceItem":400}),
            json!({"levelMin":1,"gatheredRessourceItem":289}),
            json!({"levelMin":1,"gatheredRessourceItem":289}),
        ];
        assert_eq!(lire_recoltes(&s), vec![(1, 289), (20, 400)]);
    }
}
