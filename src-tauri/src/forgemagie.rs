//! Forgemagie (0.60) : les vrais équipements du jeu pour l'assistant et le simulateur.
//!
//! Tout vient de DofusDB (données du jeu, licence LPNC-IA 1.0) : /items pour les lignes
//! (jets min/max) et /effects pour le nom de chaque caractéristique et son poids
//! (« effectPowerRate » = poids d'un point, ex. 1 pour la Force, 0.2 pour la Vitalité,
//! 100 pour un PA). Le calcul et les conseils sont faits dans l'interface ; rien n'est
//! envoyé au jeu.

use crate::dofusdb::{self, choisir_champs, entier, liste, nom_fr, p, texte_fr, Params};
use crate::objets_quete::image_de;
use crate::Etat;
use serde::Serialize;
use serde_json::Value;
use std::collections::HashMap;
use std::sync::{Mutex, OnceLock};
use tauri::State;

/// Types d'objets qu'on peut forgemager : équipements et armes (pas les Dofus ni les trophées).
pub const TYPES_FM: [i64; 21] = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 16, 17, 19, 20, 21, 22, 81, 82, 114, 271];

#[derive(Serialize, Clone, Debug, PartialEq)]
pub struct ResumeObjet {
    pub id: i64,
    pub nom: String,
    pub niveau: i64,
    pub image: Option<String>,
}

#[derive(Serialize, Clone, Debug, PartialEq)]
pub struct Ligne {
    pub effet: i64,
    /// « Force », « Vitalité », « PA »… (tiré de la description du jeu).
    pub nom: String,
    pub min: i64,
    pub max: i64,
    /// Poids d'un point (négatif pour un malus).
    pub poids: f64,
    /// Caractéristique du jeu (sert à rapprocher un bonus de son malus).
    pub carac: i64,
}

#[derive(Serialize, Clone, Debug, PartialEq)]
pub struct ObjetFm {
    pub id: i64,
    pub nom: String,
    pub niveau: i64,
    pub image: Option<String>,
    pub lignes: Vec<Ligne>,
}

/// « #1{{~1~2 à }}#2 Force » → « Force » ; « #2% Dommages #1 » → « % Dommages ».
pub fn nom_de_description(d: &str) -> String {
    let mut t = String::new();
    let mut prof = 0;
    let chars: Vec<char> = d.chars().collect();
    let mut i = 0;
    while i < chars.len() {
        if chars[i] == '{' && chars.get(i + 1) == Some(&'{') {
            prof += 1;
            i += 2;
            continue;
        }
        if chars[i] == '}' && chars.get(i + 1) == Some(&'}') && prof > 0 {
            prof -= 1;
            i += 2;
            continue;
        }
        if prof == 0 {
            if chars[i] == '#' && chars.get(i + 1).map_or(false, |c| c.is_ascii_digit()) {
                i += 2;
                continue;
            }
            t.push(chars[i]);
        }
        i += 1;
    }
    let t = t.trim().trim_start_matches(['-', '+']).trim();
    let t = t.split_whitespace().collect::<Vec<_>>().join(" ");
    t.trim().to_string()
}

fn cache_effets() -> &'static Mutex<HashMap<i64, (String, f64, i64)>> {
    static C: OnceLock<Mutex<HashMap<i64, (String, f64, i64)>>> = OnceLock::new();
    C.get_or_init(|| Mutex::new(HashMap::new()))
}

/// Nom, poids et caractéristique de chaque effet demandé.
async fn effets(client: &reqwest::Client, ids: &[i64]) -> Result<HashMap<i64, (String, f64, i64)>, String> {
    let manquants: Vec<i64> = {
        let c = cache_effets().lock().unwrap();
        ids.iter().copied().filter(|i| !c.contains_key(i)).collect()
    };
    if !manquants.is_empty() {
        let data = dofusdb::par_ids(client, "/effects", &manquants, &["id", "description", "effectPowerRate", "characteristic"]).await?;
        let mut c = cache_effets().lock().unwrap();
        for v in data {
            if let Some(id) = entier(&v["id"]) {
                let nom = nom_de_description(&texte_fr(&v["description"]));
                let poids = v["effectPowerRate"].as_f64().unwrap_or(0.0);
                let carac = entier(&v["characteristic"]).unwrap_or(0);
                c.insert(id, (nom, (poids * 1000.0).round() / 1000.0, carac));
            }
        }
    }
    let c = cache_effets().lock().unwrap();
    Ok(ids.iter().filter_map(|i| c.get(i).map(|e| (*i, e.clone()))).collect())
}

/// Lignes de l'objet : seulement les caractéristiques qui ont un poids (les dommages
/// d'arme, vols de vie… ne se forgemagent pas comme les autres).
pub fn lignes_de(item: &Value, noms: &HashMap<i64, (String, f64, i64)>) -> Vec<Ligne> {
    let mut lignes = Vec::new();
    for e in item["effects"].as_array().into_iter().flatten() {
        let Some(effet) = entier(&e["effectId"]) else { continue };
        let Some((nom, poids, carac)) = noms.get(&effet) else { continue };
        if *poids == 0.0 || nom.is_empty() {
            continue;
        }
        let a = entier(&e["from"]).unwrap_or(0);
        let b = entier(&e["to"]).unwrap_or(0);
        let (min, max) = if b == 0 { (a, a) } else { (a.min(b), a.max(b)) };
        lignes.push(Ligne { effet, nom: nom.clone(), min, max, poids: *poids, carac: *carac });
    }
    lignes
}

#[tauri::command]
pub async fn fm_chercher(etat: State<'_, Etat>, texte: String) -> Result<Vec<ResumeObjet>, String> {
    let t = texte.trim();
    if t.chars().count() < 2 {
        return Ok(Vec::new());
    }
    let cle = dofusdb::normaliser(t);
    let mut params: Params = vec![p("slug.fr[$regex]", dofusdb::echapper_regex(&cle)), p("$limit", 30)];
    for (i, ty) in TYPES_FM.iter().enumerate() {
        params.push((format!("typeId[$in][{i}]"), ty.to_string()));
    }
    choisir_champs(&mut params, &["id", "name", "level", "img", "iconId"]);
    let (data, _) = liste(&etat.http, "/items", &params).await?;
    let mut r: Vec<ResumeObjet> = data
        .iter()
        .filter_map(|v| {
            Some(ResumeObjet { id: entier(&v["id"])?, nom: nom_fr(v), niveau: entier(&v["level"]).unwrap_or(0), image: image_de(v) })
        })
        .filter(|o| !o.nom.is_empty())
        .collect();
    r.sort_by_key(|o| (!dofusdb::normaliser(&o.nom).starts_with(&cle), o.niveau));
    Ok(r)
}

#[tauri::command]
pub async fn fm_objet(etat: State<'_, Etat>, id: i64) -> Result<ObjetFm, String> {
    let client = &etat.http;
    let items = dofusdb::par_ids(client, "/items", &[id], &["id", "name", "level", "img", "iconId", "effects"]).await?;
    let item = items.into_iter().next().ok_or("Objet introuvable sur DofusDB.")?;
    let ids: Vec<i64> = item["effects"].as_array().into_iter().flatten().filter_map(|e| entier(&e["effectId"])).collect();
    let noms = effets(client, &dofusdb::sans_doublons(ids)).await?;
    Ok(ObjetFm {
        id,
        nom: nom_fr(&item),
        niveau: entier(&item["level"]).unwrap_or(0),
        image: image_de(&item),
        lignes: lignes_de(&item, &noms),
    })
}

#[cfg(test)]
mod tests_fm {
    use super::*;
    use serde_json::json;

    #[test]
    fn noms_des_descriptions() {
        assert_eq!(nom_de_description("#1{{~1~2 à }}#2 Force"), "Force");
        assert_eq!(nom_de_description("-#1{{~1~2 à -}}#2 Sagesse"), "Sagesse");
        assert_eq!(nom_de_description("#1{{~1~2 à }}#2% Critique"), "% Critique");
        assert_eq!(nom_de_description("#1{{~1~2 à }}#2 Pod{{~ps}}{{~zs}}"), "Pod");
    }

    #[test]
    fn lignes_coiffe_du_bouftou() {
        // Réponse réelle de DofusDB pour la Coiffe du Bouftou (id 2411).
        let item = json!({"effects":[{"from":16,"to":20,"characteristic":10,"effectId":118},{"from":16,"to":20,"characteristic":15,"effectId":126},{"from":0,"to":0,"effectId":999}]});
        let mut noms = HashMap::new();
        noms.insert(118, ("Force".to_string(), 1.0, 10));
        noms.insert(126, ("Intelligence".to_string(), 1.0, 15));
        let l = lignes_de(&item, &noms);
        assert_eq!(l.len(), 2);
        assert_eq!((l[0].min, l[0].max, l[0].poids), (16, 20, 1.0));
        assert_eq!(l[1].nom, "Intelligence");
    }
}
