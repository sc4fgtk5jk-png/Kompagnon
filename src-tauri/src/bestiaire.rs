//! Bestiaire complet (feuille de route 0.56), onglet Donjons.
//!
//! Familles (super-races puis races de monstres), fiche de chaque monstre : niveaux, points de
//! vie, résistances et faiblesse, butins avec leur taux, zones où il vit (/travel). Les 6 familles
//! de La Source sont dans la super-race « Créatures de la Source ». Données du jeu publiées par
//! DofusDB (licence LPNC-IA 1.0).

use crate::donjons::Resistances;
use crate::dofusdb::{self, choisir_champs, entier, liste_entiers, nom_fr, Params};
use crate::Etat;
use serde::Serialize;
use serde_json::Value;
use std::sync::Mutex;
use tauri::State;

#[derive(Clone, Debug, Serialize, PartialEq)]
pub struct Famille {
    pub id: i64,
    pub nom: String,
    /// Super-race (grande famille : « Créatures d'Amakna »…).
    pub groupe: i64,
    pub groupe_nom: String,
    pub monstres: Vec<i64>,
}

#[derive(Clone, Debug, Serialize, PartialEq)]
pub struct ResumeMonstre {
    pub id: i64,
    pub nom: String,
    pub niveau_min: i64,
    pub niveau_max: i64,
    pub boss: bool,
    pub archi: bool,
}

#[derive(Clone, Debug, Serialize, PartialEq)]
pub struct Butin {
    pub id: i64,
    pub nom: String,
    /// Taux du grade 1 et du dernier grade (%).
    pub taux_min: f64,
    pub taux_max: f64,
}

#[derive(Clone, Debug, Serialize)]
pub struct FicheMonstre {
    pub id: i64,
    pub nom: String,
    pub image: String,
    pub famille: String,
    pub boss: bool,
    pub archi: bool,
    pub niveau_min: i64,
    pub niveau_max: i64,
    pub pv_min: i64,
    pub pv_max: i64,
    pub pa: i64,
    pub pm: i64,
    pub resistances: Resistances,
    pub faiblesses: Vec<&'static str>,
    pub butins: Vec<Butin>,
    /// (id de sous-zone, nom) : clic = /travel vers le centre de la zone.
    pub zones: Vec<(i64, String)>,
}

static FAMILLES: Mutex<Option<Vec<Famille>>> = Mutex::new(None);

pub fn familles_depuis(races: &[Value], super_races: &[Value]) -> Vec<Famille> {
    let groupes: std::collections::HashMap<i64, String> =
        super_races.iter().filter_map(|s| Some((entier(&s["id"])?, nom_fr(s)))).collect();
    let mut l: Vec<Famille> = races
        .iter()
        .filter_map(|r| {
            let monstres = liste_entiers(&r["monsters"]);
            if monstres.is_empty() {
                return None;
            }
            let groupe = entier(&r["superRaceId"]).unwrap_or(0);
            Some(Famille {
                id: entier(&r["id"])?,
                nom: nom_fr(r),
                groupe,
                groupe_nom: groupes.get(&groupe).cloned().unwrap_or_default(),
                monstres,
            })
        })
        .filter(|f| !f.nom.is_empty())
        .collect();
    l.sort_by(|a, b| a.groupe_nom.cmp(&b.groupe_nom).then_with(|| a.nom.cmp(&b.nom)));
    l
}

fn niveaux(v: &Value) -> (i64, i64) {
    let g = v["grades"].as_array().cloned().unwrap_or_default();
    let n: Vec<i64> = g.iter().filter_map(|g| entier(&g["level"])).collect();
    (n.iter().copied().min().unwrap_or(0), n.iter().copied().max().unwrap_or(0))
}

/// Super-race « Créatures Archimonstres » de DofusDB.
const GROUPE_ARCHI: i64 = 20;

fn est_archi(v: &Value) -> bool {
    let race = entier(&v["race"]).unwrap_or(0);
    FAMILLES.lock().unwrap().as_ref().is_some_and(|l| l.iter().any(|f| f.id == race && f.groupe == GROUPE_ARCHI))
}

pub fn resume_depuis(v: &Value) -> Option<ResumeMonstre> {
    if v["hideInBestiary"].as_bool() == Some(true) {
        return None;
    }
    let (niveau_min, niveau_max) = niveaux(v);
    Some(ResumeMonstre {
        id: entier(&v["id"])?,
        nom: nom_fr(v),
        niveau_min,
        niveau_max,
        boss: v["isBoss"].as_bool().unwrap_or(false) || v["isMiniBoss"].as_bool().unwrap_or(false),
        archi: est_archi(v),
    })
}

/// Butins triés du plus fréquent au plus rare (taux du dernier grade).
pub fn butins_depuis(v: &Value) -> Vec<(i64, f64, f64)> {
    let mut l: Vec<(i64, f64, f64)> = v["drops"]
        .as_array()
        .map(|a| {
            a.iter()
                .filter_map(|d| {
                    let id = entier(&d["objectId"])?;
                    let t: Vec<f64> = d["percentDropsForGrades"].as_array()?.iter().filter_map(|x| x.as_f64()).collect();
                    Some((id, *t.first()?, *t.last()?))
                })
                .collect()
        })
        .unwrap_or_default();
    l.sort_by(|a, b| b.2.partial_cmp(&a.2).unwrap_or(std::cmp::Ordering::Equal));
    l.dedup_by_key(|b| b.0);
    l
}

/// Familles de monstres (≈ 270), groupées par grande famille.
#[tauri::command]
pub async fn bestiaire_familles(etat: State<'_, Etat>) -> Result<Vec<Famille>, String> {
    if let Some(l) = FAMILLES.lock().unwrap().clone() {
        return Ok(l);
    }
    let mut pr: Params = Vec::new();
    choisir_champs(&mut pr, &["id", "name", "superRaceId", "monsters"]);
    let races = dofusdb::toutes_les_pages(&etat.http, "/monster-races", &pr, 1000).await?;
    let mut ps: Params = Vec::new();
    choisir_champs(&mut ps, &["id", "name"]);
    let supers = dofusdb::toutes_les_pages(&etat.http, "/monster-super-races", &ps, 200).await?;
    let l = familles_depuis(&races, &supers);
    if !l.is_empty() {
        *FAMILLES.lock().unwrap() = Some(l.clone());
    }
    Ok(l)
}

/// Monstres d'une famille (ou d'une recherche par nom), du plus bas au plus haut niveau.
#[tauri::command]
pub async fn bestiaire_monstres(etat: State<'_, Etat>, famille: Option<i64>, texte: Option<String>) -> Result<Vec<ResumeMonstre>, String> {
    let champs = ["id", "name", "grades", "isBoss", "isMiniBoss", "hideInBestiary", "race"];
    let data = if let Some(t) = texte.filter(|t| t.trim().chars().count() >= 2) {
        crate::recherche::par_nom(&etat, "/monsters", &t, &champs, 60).await
    } else if let Some(f) = famille {
        let ids = bestiaire_familles(etat.clone())
            .await?
            .into_iter()
            .find(|x| x.id == f)
            .map(|x| x.monstres)
            .unwrap_or_default();
        dofusdb::par_ids(&etat.http, "/monsters", &ids, &champs).await?
    } else {
        Vec::new()
    };
    let mut l: Vec<ResumeMonstre> = data.iter().filter_map(resume_depuis).filter(|m| !m.nom.is_empty()).collect();
    l.sort_by(|a, b| a.niveau_min.cmp(&b.niveau_min).then_with(|| a.nom.cmp(&b.nom)));
    Ok(l)
}

/// Fiche complète d'un monstre.
#[tauri::command]
pub async fn bestiaire_monstre(etat: State<'_, Etat>, id: i64) -> Result<FicheMonstre, String> {
    let client = &etat.http;
    let v = dofusdb::par_ids(client, "/monsters", &[id], &["id", "name", "img", "grades", "drops", "subareas", "race", "isBoss", "isMiniBoss"])
        .await?
        .into_iter()
        .next()
        .ok_or("Monstre introuvable dans DofusDB.")?;
    let grades = v["grades"].as_array().cloned().unwrap_or_default();
    let dernier = grades.last().cloned().unwrap_or(Value::Null);
    let pv: Vec<i64> = grades.iter().filter_map(|g| entier(&g["lifePoints"])).collect();
    let (niveau_min, niveau_max) = niveaux(&v);
    let resistances = Resistances::depuis(&dernier);
    let butins_bruts = butins_depuis(&v);
    let noms_objets = dofusdb::noms(client, &etat.dofusdb, "item", &butins_bruts.iter().map(|b| b.0).collect::<Vec<_>>()).await.unwrap_or_default();
    let sous_zones = liste_entiers(&v["subareas"]);
    let noms_zones = dofusdb::noms(client, &etat.dofusdb, "subarea", &sous_zones).await.unwrap_or_default();
    let race = entier(&v["race"]).unwrap_or(0);
    let famille = FAMILLES.lock().unwrap().as_ref().and_then(|l| l.iter().find(|f| f.id == race).map(|f| f.nom.clone())).unwrap_or_default();
    Ok(FicheMonstre {
        id,
        nom: nom_fr(&v),
        image: v["img"].as_str().unwrap_or("").to_string(),
        famille,
        boss: v["isBoss"].as_bool().unwrap_or(false) || v["isMiniBoss"].as_bool().unwrap_or(false),
        archi: est_archi(&v),
        niveau_min,
        niveau_max,
        pv_min: pv.iter().copied().min().unwrap_or(0),
        pv_max: pv.iter().copied().max().unwrap_or(0),
        pa: entier(&dernier["actionPoints"]).unwrap_or(0),
        pm: entier(&dernier["movementPoints"]).unwrap_or(0),
        faiblesses: resistances.faiblesses(),
        resistances,
        butins: butins_bruts
            .iter()
            .map(|(i, a, b)| Butin { id: *i, nom: noms_objets.get(i).cloned().unwrap_or_default(), taux_min: *a, taux_max: *b })
            .filter(|b| !b.nom.is_empty())
            .collect(),
        zones: sous_zones.iter().filter_map(|z| Some((*z, noms_zones.get(z).cloned()?))).collect(),
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    #[test]
    fn familles_groupees_par_grande_famille() {
        let races = vec![
            json!({"id": 3, "name": {"fr": "Wabbits"}, "superRaceId": 8, "monsters": [64, 65]}),
            json!({"id": 2, "name": {"fr": "Bandits d'Amakna"}, "superRaceId": 3, "monsters": [118]}),
            json!({"id": 9, "name": {"fr": "Vide"}, "superRaceId": 3, "monsters": []}),
        ];
        let supers = vec![json!({"id": 3, "name": {"fr": "Créatures d'Amakna"}}), json!({"id": 8, "name": {"fr": "Créatures de l'île des Wabbits"}})];
        let f = familles_depuis(&races, &supers);
        assert_eq!(f.len(), 2, "famille sans monstre ignorée");
        assert_eq!((f[0].nom.as_str(), f[0].groupe_nom.as_str()), ("Bandits d'Amakna", "Créatures d'Amakna"));
        assert_eq!(f[1].monstres, vec![64, 65]);
    }

    #[test]
    fn monstre_niveaux_et_butins() {
        let v = json!({
            "id": 31, "name": {"fr": "Larve Bleue"}, "race": 11, "isBoss": false,
            "grades": [{"level": 16, "lifePoints": 90}, {"level": 20, "lifePoints": 110}],
            "drops": [
                {"objectId": 362, "percentDropsForGrades": [55, 55, 55, 55, 55]},
                {"objectId": 999, "percentDropsForGrades": [1, 1.2, 1.4, 1.6, 2]},
                {"objectId": 400, "percentDropsForGrades": [60, 60, 60, 60, 70]}
            ]
        });
        let r = resume_depuis(&v).unwrap();
        assert_eq!((r.niveau_min, r.niveau_max, r.boss), (16, 20, false));
        let b = butins_depuis(&v);
        assert_eq!(b[0], (400, 60.0, 70.0), "le plus fréquent d'abord");
        assert_eq!(b[2], (999, 1.0, 2.0));
        assert!(resume_depuis(&json!({"id": 1, "name": {"fr": "x"}, "hideInBestiary": true})).is_none(), "caché du bestiaire du jeu");
    }
}
