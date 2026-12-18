//! Fiches de donjon (feuille de route 0.56), onglet Donjons.
//!
//! Tout vient des données du jeu publiées par DofusDB (licence LPNC-IA 1.0) : niveau, salles,
//! entrée, clé, boss (points de vie, résistances, faiblesse), monstres, défis et succès du
//! donjon (affichés pour information, rien n'est coché ni validé à la place du joueur).
//! Aucun texte de guide n'est repris : la partie « stratégie » est écrite par le joueur
//! lui-même (gardée sur son PC), avec un lien vers un guide s'il en veut un.

use crate::dofusdb::{self, choisir_champs, entier, liste_entiers, nom_fr, p, texte_fr, Params};
use crate::Etat;
use serde::Serialize;
use serde_json::Value;
use std::sync::Mutex;
use tauri::State;

static LISTE: Mutex<Option<Vec<ResumeDonjon>>> = Mutex::new(None);

#[derive(Clone, Debug, Serialize, PartialEq)]
pub struct ResumeDonjon {
    pub id: i64,
    pub nom: String,
    pub niveau: i64,
    pub boss: Vec<i64>,
    /// Sous-zone du donjon (nom affiché dans le coin de l'écran quand on y est).
    #[serde(default)]
    pub sous_zone: i64,
    /// Carte d'entrée (identifiant de carte du jeu).
    #[serde(default)]
    pub entree_carte: i64,
}

#[derive(Clone, Debug, Serialize, Default, PartialEq)]
pub struct Resistances {
    pub neutre: i64,
    pub terre: i64,
    pub feu: i64,
    pub eau: i64,
    pub air: i64,
}

impl Resistances {
    pub fn depuis(grade: &Value) -> Self {
        let r = |k: &str| entier(&grade[k]).unwrap_or(0);
        Resistances {
            neutre: r("reductionNeutral"),
            terre: r("reductionEarth"),
            feu: r("reductionFire"),
            eau: r("reductionWater"),
            air: r("reductionAir"),
        }
    }

    /// Élément(s) le(s) moins résisté(s) : la faiblesse du monstre.
    pub fn faiblesses(&self) -> Vec<&'static str> {
        let tous = [("neutre", self.neutre), ("terre", self.terre), ("feu", self.feu), ("eau", self.eau), ("air", self.air)];
        let min = tous.iter().map(|t| t.1).min().unwrap_or(0);
        tous.iter().filter(|t| t.1 == min).map(|t| t.0).collect()
    }
}

#[derive(Clone, Debug, Serialize)]
pub struct Boss {
    pub id: i64,
    pub nom: String,
    pub image: String,
    pub niveau: i64,
    pub pv: i64,
    pub pa: i64,
    pub pm: i64,
    pub resistances: Resistances,
    pub faiblesses: Vec<&'static str>,
}

#[derive(Clone, Debug, Serialize)]
pub struct Succes {
    pub id: i64,
    pub nom: String,
    pub description: String,
}

#[derive(Clone, Debug, Serialize)]
pub struct Fiche {
    pub id: i64,
    pub nom: String,
    pub niveau: i64,
    pub niveau_min: i64,
    pub salles: usize,
    pub entree: Option<(i64, i64)>,
    pub cle: Vec<(i64, String, i64)>,
    pub boss: Vec<Boss>,
    pub monstres: Vec<(i64, String)>,
    pub succes: Vec<Succes>,
}

/// Dernier grade d'un monstre (celui des donjons au niveau conseillé).
fn boss_depuis(v: &Value) -> Option<Boss> {
    let id = entier(&v["id"])?;
    let grades = v["grades"].as_array()?;
    let g = grades.last()?;
    let resistances = Resistances::depuis(g);
    Some(Boss {
        id,
        nom: nom_fr(v),
        image: v["img"].as_str().unwrap_or("").to_string(),
        niveau: entier(&g["level"]).unwrap_or(0),
        pv: entier(&g["lifePoints"]).unwrap_or(0),
        pa: entier(&g["actionPoints"]).unwrap_or(0),
        pm: entier(&g["movementPoints"]).unwrap_or(0),
        faiblesses: resistances.faiblesses(),
        resistances,
    })
}

fn resume_depuis(v: &Value) -> Option<ResumeDonjon> {
    Some(ResumeDonjon {
        id: entier(&v["id"])?,
        nom: nom_fr(v),
        niveau: entier(&v["optimalPlayerLevel"]).unwrap_or(0),
        boss: liste_entiers(&v["bosses"]),
        sous_zone: entier(&v["subarea"]).unwrap_or(0),
        entree_carte: entier(&v["entranceMapId"]).unwrap_or(0),
    })
}

/// Tous les donjons du jeu (≈ 200), du plus bas au plus haut niveau.
#[tauri::command]
pub async fn donjons_liste(etat: State<'_, Etat>) -> Result<Vec<ResumeDonjon>, String> {
    liste(&etat.http).await
}

pub async fn liste(client: &reqwest::Client) -> Result<Vec<ResumeDonjon>, String> {
    if let Some(l) = LISTE.lock().unwrap().clone() {
        return Ok(l);
    }
    let mut params: Params = Vec::new();
    choisir_champs(&mut params, &["id", "name", "optimalPlayerLevel", "bosses", "subarea", "entranceMapId"]);
    let tout = dofusdb::toutes_les_pages(client, "/dungeons", &params, 600).await?;
    let mut liste: Vec<ResumeDonjon> = tout.iter().filter_map(resume_depuis).filter(|d| !d.nom.is_empty()).collect();
    liste.sort_by(|a, b| a.niveau.cmp(&b.niveau).then_with(|| a.nom.cmp(&b.nom)));
    *LISTE.lock().unwrap() = Some(liste.clone());
    Ok(liste)
}

/// Fiche complète d'un donjon.
#[tauri::command]
pub async fn donjon_fiche(etat: State<'_, Etat>, id: i64) -> Result<Fiche, String> {
    let client = &etat.http;
    let params: Params = vec![p("id", id)];
    let (data, _) = dofusdb::liste(client, "/dungeons", &params).await?;
    let d = data.into_iter().next().ok_or("Donjon introuvable dans DofusDB.")?;
    let bosses = liste_entiers(&d["bosses"]);
    let monstres_ids: Vec<i64> = liste_entiers(&d["monsters"]).into_iter().filter(|m| !bosses.contains(m)).collect();
    let cles: Vec<(i64, i64)> = d["requiredObjects"]
        .as_array()
        .map(|a| a.iter().filter_map(|o| Some((entier(&o["id"])?, entier(&o["quantity"]).unwrap_or(1)))).collect())
        .unwrap_or_default();

    let boss_v = dofusdb::par_ids(client, "/monsters", &bosses, &["id", "name", "img", "grades"]).await?;
    let mut boss: Vec<Boss> = boss_v.iter().filter_map(boss_depuis).collect();
    boss.sort_by_key(|b| bosses.iter().position(|x| *x == b.id));

    let noms_monstres = dofusdb::noms(client, &etat.dofusdb, "monster", &monstres_ids).await.unwrap_or_default();
    let noms_cles = dofusdb::noms(client, &etat.dofusdb, "item", &cles.iter().map(|c| c.0).collect::<Vec<_>>()).await.unwrap_or_default();
    let succes_ids = liste_entiers(&d["achievements"]);
    let succes_v = dofusdb::par_ids(client, "/achievements", &succes_ids, &["id", "name", "description"]).await.unwrap_or_default();
    let mut succes: Vec<Succes> = succes_v
        .iter()
        .filter_map(|v| Some(Succes { id: entier(&v["id"])?, nom: nom_fr(v), description: texte_fr(&v["description"]) }))
        .collect();
    succes.sort_by_key(|s| succes_ids.iter().position(|x| *x == s.id));

    let entree_id = entier(&d["entranceMapId"]).unwrap_or(0);
    let entree = dofusdb::positions_cartes(client, &etat.dofusdb, &[entree_id]).await.ok().and_then(|m| m.get(&entree_id).copied());

    Ok(Fiche {
        id,
        nom: nom_fr(&d),
        niveau: entier(&d["optimalPlayerLevel"]).unwrap_or(0),
        niveau_min: entier(&d["minLevel"]).unwrap_or(0),
        salles: d["mapIds"].as_array().map(|a| a.len()).unwrap_or(0),
        entree,
        cle: cles.iter().map(|(i, q)| (*i, noms_cles.get(i).cloned().unwrap_or_default(), *q)).collect(),
        boss,
        monstres: monstres_ids.iter().map(|m| (*m, noms_monstres.get(m).cloned().unwrap_or_default())).collect(),
        succes,
    })
}

// ---------- La Source (feuille de route 0.56 : « donjons et boss de La Source inclus ») ----------

/// Donjons de La Source intégrés à l'exe (la_source.json, relevé sur DofusDB) : la liste et les
/// entrées marchent même sans réseau, et chaque donjon sait dans quel monde est son entrée.
#[tauri::command]
pub fn donjons_la_source() -> Value {
    serde_json::from_str(&crate::donnees::texte("la_source.json", include_str!("la_source.json"))).unwrap_or(Value::Null)
}

// ---------- Détection de donjon (0.57) ----------
// Le nom de zone lu dans le coin de l'écran (rien d'autre) est comparé aux noms des donjons
// et de leurs sous-zones. Un changement n'est retenu qu'après 2 lectures identiques. On ne
// fait que proposer : la fiche s'ouvre sur un clic du joueur (ou seule en mode « auto »).

/// nom normalisé → (id du donjon, nom du donjon)
static NOMS_DETECTION: Mutex<Vec<(String, i64, String)>> = Mutex::new(Vec::new());

fn ajouter_nom(l: &mut Vec<(String, i64, String)>, nom: &str, id: i64, donjon: &str) {
    let cle = dofusdb::normaliser(nom);
    if !cle.is_empty() && !l.iter().any(|(c, _, _)| *c == cle) {
        l.push((cle, id, donjon.to_string()));
    }
}

/// Noms des donjons de La Source intégrés (marche sans Internet).
fn noms_la_source() -> Vec<(String, i64, String)> {
    let mut l = Vec::new();
    if let Some(d) = donjons_la_source()["donjons"].as_array() {
        for v in d {
            if let (Some(id), Some(nom)) = (entier(&v["id"]), v["nom"].as_str()) {
                ajouter_nom(&mut l, nom, id, nom);
            }
        }
    }
    l
}

/// Prépare la table des noms (au lancement, en fond ; recommencé en cas d'échec).
pub async fn preparer_detection(client: &reqwest::Client, caches: &dofusdb::Caches) -> bool {
    let mut l = noms_la_source();
    let Ok(donjons) = liste(client).await else {
        *NOMS_DETECTION.lock().unwrap() = l;
        return false;
    };
    let zones: Vec<i64> = donjons.iter().map(|d| d.sous_zone).filter(|z| *z > 0).collect();
    let noms_zones = dofusdb::noms(client, caches, "subarea", &zones).await.unwrap_or_default();
    for d in &donjons {
        ajouter_nom(&mut l, &d.nom, d.id, &d.nom);
        if let Some(z) = noms_zones.get(&d.sous_zone) {
            ajouter_nom(&mut l, z, d.id, &d.nom);
        }
    }
    *NOMS_DETECTION.lock().unwrap() = l;
    true
}

fn chercher(table: &[(String, i64, String)], zone: &str) -> Option<(i64, String)> {
    let cle = dofusdb::normaliser(zone);
    if cle.is_empty() {
        return None;
    }
    table.iter().find(|(c, _, _)| *c == cle).map(|(_, id, nom)| (*id, nom.clone()))
}

/// Donjon dont le nom (ou celui de sa sous-zone) est la zone lue.
pub fn donjon_de_zone(zone: &str) -> Option<(i64, String)> {
    let t = NOMS_DETECTION.lock().unwrap();
    if t.is_empty() {
        drop(t);
        return chercher(&noms_la_source(), zone);
    }
    chercher(&t, zone)
}

/// Confirme un changement de donjon (ou la sortie) sur 2 lectures de suite.
#[derive(Default)]
pub struct Detecteur {
    candidat: Option<Option<i64>>,
    vu: u8,
    actuel: Option<(i64, String)>,
}

impl Detecteur {
    /// Une lecture de zone reconnue : Some(nouvel état) quand un changement est confirmé.
    pub fn lire(&mut self, d: Option<(i64, String)>) -> Option<Option<(i64, String)>> {
        let id = d.as_ref().map(|v| v.0);
        if id == self.actuel.as_ref().map(|v| v.0) {
            self.candidat = None;
            self.vu = 0;
            return None;
        }
        if self.candidat == Some(id) {
            self.vu += 1;
        } else {
            self.candidat = Some(id);
            self.vu = 1;
        }
        if self.vu < 2 {
            return None;
        }
        self.candidat = None;
        self.vu = 0;
        self.actuel = d.clone();
        Some(d)
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    #[test]
    fn boss_et_faiblesse_du_dernier_grade() {
        let v = json!({"id": 147, "name": {"fr": "Bouftou Royal"}, "img": "x.png", "grades": [
            {"level": 30, "lifePoints": 610, "actionPoints": 7, "movementPoints": 5,
             "reductionNeutral": 35, "reductionEarth": 20, "reductionFire": 20, "reductionWater": 25, "reductionAir": 5},
            {"level": 40, "lifePoints": 800, "actionPoints": 8, "movementPoints": 5,
             "reductionNeutral": 35, "reductionEarth": 10, "reductionFire": 20, "reductionWater": 25, "reductionAir": 10}
        ]});
        let b = boss_depuis(&v).unwrap();
        assert_eq!((b.niveau, b.pv, b.pa), (40, 800, 8));
        assert_eq!(b.faiblesses, vec!["terre", "air"], "égalité : les deux éléments");
    }

    #[test]
    fn detection_confirmee_sur_deux_lectures() {
        let mut d = Detecteur::default();
        let bouftou = Some((1, "Cour du Bouftou Royal".to_string()));
        assert_eq!(d.lire(bouftou.clone()), None, "1re lecture : rien");
        assert_eq!(d.lire(bouftou.clone()), Some(bouftou.clone()), "2e lecture : donjon confirmé");
        assert_eq!(d.lire(bouftou.clone()), None, "déjà dedans : pas de nouvel événement");
        assert_eq!(d.lire(None), None, "une lecture hors donjon ne suffit pas");
        assert_eq!(d.lire(bouftou.clone()), None, "lecture isolée oubliée");
        assert_eq!(d.lire(None), None);
        assert_eq!(d.lire(None), Some(None), "sortie confirmée");
    }

    #[test]
    fn zone_reconnue_comme_donjon() {
        let mut t = Vec::new();
        ajouter_nom(&mut t, "Cour du Bouftou Royal", 1, "Cour du Bouftou Royal");
        ajouter_nom(&mut t, "Antre du Bouftou", 1, "Cour du Bouftou Royal");
        assert_eq!(chercher(&t, "antre du  bouftou"), Some((1, "Cour du Bouftou Royal".into())));
        assert_eq!(chercher(&t, "Astrub"), None);
        assert_eq!(chercher(&t, ""), None);
        assert!(chercher(&noms_la_source(), "Pinacle du Temple").is_some(), "La Source sans Internet");
    }

    #[test]
    fn la_source_integree() {
        let v = donjons_la_source();
        let d = v["donjons"].as_array().unwrap();
        assert_eq!(d.len(), 7);
        let echos = d.iter().find(|x| x["nom"] == "Échos Hiératiques").unwrap();
        assert_eq!((echos["monde"].as_i64(), echos["entree"][0].as_i64()), (Some(43), Some(2)), "entrée dans les Profondeurs Turquoise");
        assert!(d.iter().all(|x| x["boss"][1].as_str().is_some_and(|n| !n.is_empty())));
        let q = v["quetes"].as_array().unwrap();
        assert_eq!(q.len(), 9, "les 9 quêtes de La Source");
        assert_eq!((q[0][0].as_i64(), q[8][1].as_str()), (Some(2551), Some("Le nouveau gardien")));
        assert_eq!(v["succes"]["recompense"][1], "Dofus de la Source");
    }

    #[test]
    fn resume_ignore_les_champs_absents() {
        let r = resume_depuis(&json!({"id": 1, "name": {"fr": "Cour du Bouftou Royal"}, "optimalPlayerLevel": 30, "bosses": [147]})).unwrap();
        assert_eq!(r, ResumeDonjon { id: 1, nom: "Cour du Bouftou Royal".into(), niveau: 30, boss: vec![147], sous_zone: 0, entree_carte: 0 });
        assert!(resume_depuis(&json!({"name": {"fr": "?"}})).is_none());
    }
}
