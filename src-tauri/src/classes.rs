//! Fiches de classe (feuille de route 0.59, « fiche Bellaphone ») : les sorts d'une classe
//! avec leur niveau d'obtention, coût en PA, portée, lancers par tour et relance, d'après les
//! données du jeu publiées par DofusDB (licence LPNC-IA 1.0). Aucun texte de guide repris.

use crate::dofusdb::{self, choisir_champs, entier, liste_entiers, texte_fr, Params};
use crate::Etat;
use serde::Serialize;
use serde_json::Value;
use std::collections::HashMap;
use std::sync::Mutex;
use tauri::State;

/// Le Bellaphone (20e classe, sortie avec La Source) : classe montrée par défaut.
pub const BELLAPHONE: i64 = 21;

static LISTE: Mutex<Option<Vec<Classe>>> = Mutex::new(None);
static FICHES: Mutex<Option<HashMap<i64, Fiche>>> = Mutex::new(None);

#[derive(Clone, Debug, Serialize, PartialEq)]
pub struct Classe {
    pub id: i64,
    pub nom: String,
}

#[derive(Clone, Debug, Serialize, PartialEq, Default)]
pub struct Sort {
    pub id: i64,
    pub nom: String,
    pub description: String,
    pub image: String,
    /// Niveau du perso pour obtenir le sort.
    pub niveau: i64,
    pub pa: i64,
    pub portee_min: i64,
    pub portee_max: i64,
    pub portee_modifiable: bool,
    pub en_ligne: bool,
    pub lancers_par_tour: i64,
    pub relance: i64,
    pub critique: i64,
}

#[derive(Clone, Debug, Serialize, PartialEq)]
pub struct Fiche {
    pub id: i64,
    pub nom: String,
    pub description: String,
    pub sorts: Vec<Sort>,
}

/// Sort d'après sa fiche et ses niveaux (le plus haut niveau donne coût et portée).
pub fn sort_depuis(s: &Value, niveaux: &HashMap<i64, Value>) -> Option<Sort> {
    let id = entier(&s["id"])?;
    let ids = liste_entiers(&s["spellLevels"]);
    let grades: Vec<&Value> = ids.iter().filter_map(|i| niveaux.get(i)).collect();
    let dernier = grades.iter().max_by_key(|g| entier(&g["grade"]).unwrap_or(0)).copied();
    let premier = grades.iter().filter_map(|g| entier(&g["minPlayerLevel"])).min().unwrap_or(0);
    let mut r = Sort {
        id,
        nom: texte_fr(&s["name"]),
        description: texte_fr(&s["description"]),
        image: s["img"].as_str().unwrap_or("").to_string(),
        niveau: premier,
        ..Default::default()
    };
    if let Some(g) = dernier {
        r.pa = entier(&g["apCost"]).unwrap_or(0);
        r.portee_min = entier(&g["minRange"]).unwrap_or(0);
        r.portee_max = entier(&g["range"]).unwrap_or(0);
        r.portee_modifiable = g["rangeCanBeBoosted"].as_bool().unwrap_or(false);
        r.en_ligne = g["castInLine"].as_bool().unwrap_or(false);
        r.lancers_par_tour = entier(&g["maxCastPerTurn"]).unwrap_or(0);
        r.relance = entier(&g["minCastInterval"]).unwrap_or(0);
        r.critique = entier(&g["criticalHitProbability"]).unwrap_or(0);
    }
    if r.nom.is_empty() {
        return None;
    }
    Some(r)
}

#[tauri::command]
pub async fn classes_liste(etat: State<'_, Etat>) -> Result<Vec<Classe>, String> {
    if let Some(l) = LISTE.lock().unwrap().clone() {
        return Ok(l);
    }
    let mut params: Params = Vec::new();
    choisir_champs(&mut params, &["id", "shortName"]);
    let tout = dofusdb::toutes_les_pages(&etat.http, "/breeds", &params, 60).await?;
    let mut l: Vec<Classe> = tout.iter().filter_map(|v| Some(Classe { id: entier(&v["id"])?, nom: texte_fr(&v["shortName"]) })).filter(|c| !c.nom.is_empty()).collect();
    l.sort_by(|a, b| a.nom.cmp(&b.nom));
    *LISTE.lock().unwrap() = Some(l.clone());
    Ok(l)
}

#[tauri::command]
pub async fn classe_fiche(etat: State<'_, Etat>, id: Option<i64>) -> Result<Fiche, String> {
    let id = id.unwrap_or(BELLAPHONE);
    if let Some(f) = FICHES.lock().unwrap().as_ref().and_then(|m| m.get(&id).cloned()) {
        return Ok(f);
    }
    let client = &etat.http;
    let classe = dofusdb::par_ids(client, "/breeds", &[id], &["id", "shortName", "description", "breedSpellsId"]).await?;
    let c = classe.into_iter().next().ok_or("Classe introuvable dans DofusDB.")?;
    let ids_sorts = liste_entiers(&c["breedSpellsId"]);
    let sorts = dofusdb::par_ids(client, "/spells", &ids_sorts, &["id", "name", "description", "img", "spellLevels"]).await?;
    let ids_niveaux: Vec<i64> = sorts.iter().flat_map(|s| liste_entiers(&s["spellLevels"])).collect();
    let niveaux = dofusdb::par_ids(
        client,
        "/spell-levels",
        &ids_niveaux,
        &["id", "grade", "apCost", "minRange", "range", "minPlayerLevel", "rangeCanBeBoosted", "castInLine", "maxCastPerTurn", "minCastInterval", "criticalHitProbability"],
    )
    .await?;
    let niveaux: HashMap<i64, Value> = niveaux.into_iter().filter_map(|n| Some((entier(&n["id"])?, n))).collect();
    let mut liste: Vec<Sort> = sorts.iter().filter_map(|s| sort_depuis(s, &niveaux)).collect();
    // Dans l'ordre du jeu (breedSpellsId), puis par niveau d'obtention.
    liste.sort_by_key(|s| (s.niveau, ids_sorts.iter().position(|i| *i == s.id).unwrap_or(usize::MAX)));
    let f = Fiche { id, nom: texte_fr(&c["shortName"]), description: texte_fr(&c["description"]), sorts: liste };
    FICHES.lock().unwrap().get_or_insert_with(HashMap::new).insert(id, f.clone());
    Ok(f)
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    #[test]
    fn sort_du_bellaphone() {
        let s = json!({ "id": 33198, "name": { "fr": "Zéphyr" }, "description": { "fr": "Dommages Air." }, "img": "x.png", "spellLevels": [87024, 87910, 87911] });
        let mut n = HashMap::new();
        n.insert(87024, json!({ "id": 87024, "grade": 1, "apCost": 3, "minRange": 1, "range": 5, "minPlayerLevel": 1, "maxCastPerTurn": 2 }));
        n.insert(87911, json!({ "id": 87911, "grade": 3, "apCost": 2, "minRange": 0, "range": 6, "minPlayerLevel": 100, "maxCastPerTurn": 3, "rangeCanBeBoosted": false, "criticalHitProbability": 5 }));
        let r = sort_depuis(&s, &n).unwrap();
        assert_eq!((r.nom.as_str(), r.niveau, r.pa, r.portee_min, r.portee_max, r.lancers_par_tour, r.critique), ("Zéphyr", 1, 2, 0, 6, 3, 5));
        assert!(sort_depuis(&json!({ "id": 1 }), &n).is_none(), "sort sans nom ignoré");
    }
}
