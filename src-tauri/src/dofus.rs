//! Guides des Dofus et Archidex.
//!
//! La liste des Dofus (`dofus_connus.json`) donne pour chacun l'objet, le niveau et ce qui
//! le donne dans les données du jeu (succès, quête, donjon). Les résumés sont écrits pour
//! Kompagnon. Le détail (nom du succès, quêtes à faire, donjon) et la liste des
//! archimonstres sont ensuite pris directement dans les données du jeu via DofusDB.

use crate::dofusdb::{self, choisir_champs, entier, liste_entiers, nom_fr, p, Params};
use crate::guide::ResumeQuete;
use crate::Etat;
use serde::{Deserialize, Serialize};
use serde_json::Value;
use std::sync::OnceLock;
use tauri::{AppHandle, State};

#[derive(Serialize, Deserialize, Clone, Debug)]
pub struct FicheDofus {
    pub item: i64,
    pub nom: String,
    pub niveau: i64,
    pub zone: String,
    /// succes, quete, donjon, archimonstres ou evenement.
    pub obtention: String,
    #[serde(default)]
    pub succes: Option<i64>,
    #[serde(default)]
    pub quete: Option<i64>,
    #[serde(default)]
    pub donjon: Option<i64>,
    #[serde(default)]
    pub resume: String,
    #[serde(default)]
    pub archimonstres: bool,
}

#[derive(Serialize, Clone, Debug, Default)]
pub struct DonjonDofus {
    pub nom: String,
    pub niveau: Option<i64>,
    pub x: Option<i64>,
    pub y: Option<i64>,
}

#[derive(Serialize, Clone, Debug, Default)]
pub struct DetailDofus {
    pub succes_nom: Option<String>,
    pub succes_niveau: Option<i64>,
    pub succes_points: Option<i64>,
    pub donjon: Option<DonjonDofus>,
    /// Quêtes à faire, du plus bas niveau au plus haut.
    pub quetes: Vec<ResumeQuete>,
}

#[derive(Serialize, Deserialize, Clone, Debug, PartialEq)]
pub struct Archimonstre {
    pub id: i64,
    pub nom: String,
    pub niveau: i64,
    /// Zones où il peut apparaître, en clair.
    pub zones: String,
}

pub fn fiches() -> &'static Vec<FicheDofus> {
    static FICHES: OnceLock<Vec<FicheDofus>> = OnceLock::new();
    FICHES.get_or_init(|| {
        let v: Value = serde_json::from_str(crate::donnees::texte("dofus_connus.json", include_str!("dofus_connus.json"))).unwrap_or(Value::Null);
        serde_json::from_value(v["dofus"].clone()).unwrap_or_default()
    })
}

#[tauri::command]
pub fn liste_dofus() -> Vec<FicheDofus> {
    fiches().clone()
}

async fn resumes(etat: &Etat, ids: &[i64]) -> Vec<ResumeQuete> {
    if ids.is_empty() {
        return Vec::new();
    }
    let trouves = dofusdb::par_ids(&etat.http, "/quests", ids, &["id", "name", "levelMin"]).await.unwrap_or_default();
    let mut r: Vec<ResumeQuete> = trouves
        .iter()
        .map(|v| ResumeQuete { id: entier(&v["id"]).unwrap_or(0), nom: nom_fr(v), nom_en: dofusdb::anglais(&v["name"]), niveau: entier(&v["levelMin"]).unwrap_or(0) })
        .collect();
    r.sort_by(|a, b| a.niveau.cmp(&b.niveau).then_with(|| a.id.cmp(&b.id)));
    r
}

#[tauri::command]
pub async fn detail_dofus(etat: State<'_, Etat>, item: i64) -> Result<DetailDofus, String> {
    let fiche = fiches().iter().find(|f| f.item == item).cloned().ok_or("Ce Dofus n'est pas dans la liste.")?;
    let mut d = DetailDofus::default();
    let mut quetes: Vec<i64> = Vec::new();

    if let Some(succes) = fiche.succes {
        let v = dofusdb::get(&etat.http, &format!("/achievements/{succes}"), &[]).await?;
        d.succes_nom = Some(nom_fr(&v)).filter(|n| !n.is_empty());
        d.succes_niveau = entier(&v["level"]);
        d.succes_points = entier(&v["points"]);
        quetes.extend(liste_entiers(&v["need"]["quests"]));
        // Les objectifs du succès citent aussi les quêtes (« Qf=1463 »).
        if let Some(objectifs) = v["objectives"].as_array() {
            for o in objectifs {
                let critere = o["criterion"].as_str().unwrap_or("");
                quetes.extend(crate::guide::prerequis_depuis_critere(critere).quetes);
            }
        }
    }
    if let Some(q) = fiche.quete {
        quetes.push(q);
    }
    if let Some(donjon) = fiche.donjon {
        let v = dofusdb::get(&etat.http, &format!("/dungeons/{donjon}"), &[]).await?;
        let mut dj = DonjonDofus { nom: nom_fr(&v), niveau: entier(&v["optimalPlayerLevel"]), x: None, y: None };
        if let Some(entree) = entier(&v["entranceMapId"]).filter(|e| *e > 0) {
            if let Ok(pos) = dofusdb::get(&etat.http, &format!("/map-positions/{entree}"), &[]).await {
                dj.x = entier(&pos["posX"]);
                dj.y = entier(&pos["posY"]);
            }
        }
        d.donjon = Some(dj);
    }
    let quetes = dofusdb::sans_doublons(quetes);
    d.quetes = resumes(&etat, &quetes).await;
    Ok(d)
}

/// Liste des archimonstres (monstres « mini-boss » de DofusDB), gardée dans archimonstres.json.
#[tauri::command]
pub async fn archimonstres(app: AppHandle, etat: State<'_, Etat>, rafraichir: Option<bool>) -> Result<Vec<Archimonstre>, String> {
    if !rafraichir.unwrap_or(false) {
        if let Some(v) = crate::config::lire_json(&app, "archimonstres.json") {
            if let Ok(liste) = serde_json::from_value::<Vec<Archimonstre>>(v["archimonstres"].clone()) {
                if !liste.is_empty() {
                    return Ok(liste);
                }
            }
        }
    }
    let mut params: Params = vec![p("isMiniBoss", "true"), p("$sort[id]", 1)];
    choisir_champs(&mut params, &["id", "name", "grades", "subareas"]);
    let monstres = dofusdb::toutes_les_pages(&etat.http, "/monsters", &params, 2000).await?;
    if monstres.is_empty() {
        return Err("DofusDB n'a renvoyé aucun archimonstre.".into());
    }
    let mut toutes_zones: Vec<i64> = Vec::new();
    for m in &monstres {
        toutes_zones.extend(liste_entiers(&m["subareas"]));
    }
    let zones = dofusdb::noms(&etat.http, &etat.dofusdb, "subarea", &toutes_zones).await.unwrap_or_default();
    let mut liste: Vec<Archimonstre> = monstres
        .iter()
        .map(|m| {
            let mut noms: Vec<String> = Vec::new();
            for z in liste_entiers(&m["subareas"]) {
                if let Some(n) = zones.get(&z) {
                    if !noms.contains(n) {
                        noms.push(n.clone());
                    }
                }
            }
            Archimonstre {
                id: entier(&m["id"]).unwrap_or(0),
                nom: nom_fr(m),
                niveau: entier(&m["grades"][0]["level"]).unwrap_or(0),
                zones: noms.join(", "),
            }
        })
        .filter(|a| !a.nom.is_empty())
        .collect();
    liste.sort_by(|a, b| a.niveau.cmp(&b.niveau).then_with(|| a.nom.cmp(&b.nom)));
    let _ = crate::config::ecrire_json(
        &app,
        "archimonstres.json",
        &serde_json::json!({ "source": "DofusDB, monstres isMiniBoss", "archimonstres": liste }),
    );
    Ok(liste)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn liste_des_dofus_embarquee() {
        let f = fiches();
        assert!(f.len() >= 30, "{} Dofus seulement", f.len());
        let ocre = f.iter().find(|d| d.nom == "Dofus Ocre").unwrap();
        assert!(ocre.archimonstres);
        assert_eq!(ocre.quete, Some(439));
        let kali = f.iter().find(|d| d.nom == "Dofus Kaliptus").unwrap();
        assert_eq!((kali.obtention.as_str(), kali.donjon), ("donjon", Some(46)));
        let emeraude = f.iter().find(|d| d.item == 737).unwrap();
        assert_eq!(emeraude.succes, Some(1048));
        // Les champs absents restent vides (null pour l'interface).
        let jyfus = f.iter().find(|d| d.nom == "Jyfus").unwrap();
        assert_eq!((jyfus.succes, jyfus.quete, jyfus.donjon), (None, None, None));
    }
}
