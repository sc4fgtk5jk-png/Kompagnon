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
    /// Sorts du boss (nom, effet), données du jeu.
    #[serde(default)]
    pub sorts: Vec<(String, String)>,
    /// Ne peut pas être poussé, renvoie des dommages… (données du jeu).
    #[serde(default)]
    pub particularites: Vec<String>,
}

#[derive(Clone, Debug, Serialize, PartialEq)]
pub struct MonstreDonjon {
    pub id: i64,
    pub nom: String,
    pub niveau: i64,
    pub pv: i64,
    pub faiblesses: Vec<&'static str>,
    pub particularites: Vec<String>,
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
    pub monstres: Vec<MonstreDonjon>,
    pub succes: Vec<Succes>,
    /// Défis du donjon avec leur condition et un conseil de placement (rempli tout seul).
    pub defis: Vec<crate::conseils::Defi>,
    /// Stratégie remplie toute seule d'après les données du jeu.
    pub strategie: Vec<String>,
    /// Stratégie rédigée pour Kompagnon (strategies_donjons.json), si ce donjon en a une.
    pub guide: Option<Value>,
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
        sorts: Vec::new(),
        particularites: crate::conseils::particularites(v, g),
    })
}

fn monstre_depuis(v: &Value) -> Option<MonstreDonjon> {
    let id = entier(&v["id"])?;
    let g = v["grades"].as_array()?.last()?;
    Some(MonstreDonjon {
        id,
        nom: nom_fr(v),
        niveau: entier(&g["level"]).unwrap_or(0),
        pv: entier(&g["lifePoints"]).unwrap_or(0),
        faiblesses: Resistances::depuis(g).faiblesses(),
        particularites: crate::conseils::particularites(v, g),
    })
}

fn res_liste(r: &Resistances) -> Vec<i64> {
    vec![r.neutre, r.terre, r.feu, r.eau, r.air]
}

/// Stratégie écrite toute seule à partir des données du donjon (rien n'est copié d'un guide).
pub fn strategie_auto(niveau: i64, niveau_min: i64, salles: usize, boss: &[Boss], monstres: &[MonstreDonjon], res_monstres: &[Vec<i64>], cle: &[(i64, String, i64)]) -> Vec<String> {
    let mut l = Vec::new();
    let mut t = format!("Niveau conseillé {niveau}");
    if niveau_min > 0 && niveau_min != niveau {
        t += &format!(" (minimum {niveau_min})");
    }
    if salles > 0 {
        t += &format!(", {salles} salles");
    }
    l.push(t + ".");
    let mut groupe: Vec<(Vec<i64>, bool)> = boss.iter().map(|b| (res_liste(&b.resistances), true)).collect();
    groupe.extend(res_monstres.iter().map(|r| (r.clone(), false)));
    let (bons, mauvais) = crate::conseils::elements_conseilles(&groupe);
    if !bons.is_empty() {
        let mut t = format!("Éléments à jouer : {}", bons.join(", "));
        if !mauvais.is_empty() {
            t += &format!(" ; à éviter : {}", mauvais.join(", "));
        }
        l.push(t + ". Compose ta team avec des persos qui tapent dans ces éléments.");
    }
    for b in boss {
        let mut t = format!("{} : {} PV, {} PA, {} PM, faiblesse {}", b.nom, b.pv, b.pa, b.pm, b.faiblesses.join("/"));
        if !b.particularites.is_empty() {
            t += &format!(" ; {}", b.particularites.join(", "));
        }
        l.push(t + ".");
    }
    let mut dangereux: Vec<&MonstreDonjon> = monstres.iter().collect();
    dangereux.sort_by_key(|m| -(m.pv * m.niveau.max(1)));
    if !dangereux.is_empty() {
        let noms: Vec<String> = dangereux.iter().take(2).map(|m| format!("{} ({} PV, faiblesse {})", m.nom, m.pv, m.faiblesses.join("/"))).collect();
        l.push(format!("Monstres les plus solides à gérer en premier : {}.", noms.join(" et ")));
    }
    for m in monstres.iter().filter(|m| m.particularites.iter().any(|p| p.contains("renvoie") || p.contains("retire") || p.contains("invoque"))) {
        let utiles: Vec<&String> = m.particularites.iter().filter(|p| p.contains("renvoie") || p.contains("retire") || p.contains("invoque")).collect();
        l.push(format!("Attention à {} : {}.", m.nom, utiles.iter().map(|s| s.as_str()).collect::<Vec<_>>().join(", ")));
    }
    if !cle.is_empty() {
        l.push(format!("N'oublie pas la clé : {}.", cle.iter().map(|c| format!("{} × {}", c.2, if c.1.is_empty() { "objet" } else { c.1.as_str() })).collect::<Vec<_>>().join(", ")));
    }
    l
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

    const CHAMPS_MONSTRE: [&str; 11] = ["id", "name", "img", "grades", "spells", "canMove", "canBePushed", "canSwitchPos", "canBeCarried", "canTackle", "isBoss"];
    let boss_v = dofusdb::par_ids(client, "/monsters", &bosses, &CHAMPS_MONSTRE).await?;
    let mut boss: Vec<Boss> = boss_v.iter().filter_map(boss_depuis).collect();
    boss.sort_by_key(|b| bosses.iter().position(|x| *x == b.id));
    // Sorts des boss (nom et effet, données du jeu).
    let ids_sorts: Vec<i64> = boss_v.iter().flat_map(|b| liste_entiers(&b["spells"])).collect();
    let sorts_v = dofusdb::par_ids(client, "/spells", &ids_sorts, &["id", "name", "description"]).await.unwrap_or_default();
    for b in boss.iter_mut() {
        if let Some(v) = boss_v.iter().find(|v| entier(&v["id"]) == Some(b.id)) {
            for sid in liste_entiers(&v["spells"]) {
                if let Some(sv) = sorts_v.iter().find(|x| entier(&x["id"]) == Some(sid)) {
                    let nom = nom_fr(sv);
                    if !nom.is_empty() && !b.sorts.iter().any(|x| x.0 == nom) {
                        b.sorts.push((nom, texte_fr(&sv["description"])));
                    }
                }
            }
        }
    }
    let monstres_v = dofusdb::par_ids(client, "/monsters", &monstres_ids, &CHAMPS_MONSTRE).await.unwrap_or_default();
    let mut monstres: Vec<MonstreDonjon> = monstres_v.iter().filter_map(monstre_depuis).collect();
    monstres.sort_by_key(|m| monstres_ids.iter().position(|x| *x == m.id));
    let res_monstres: Vec<Vec<i64>> =
        monstres_v.iter().filter_map(|v| v["grades"].as_array().and_then(|g| g.last()).map(|g| res_liste(&Resistances::depuis(g)))).collect();
    let noms_cles = dofusdb::noms(client, &etat.dofusdb, "item", &cles.iter().map(|c| c.0).collect::<Vec<_>>()).await.unwrap_or_default();
    let succes_ids = liste_entiers(&d["achievements"]);
    let succes_v = dofusdb::par_ids(client, "/achievements", &succes_ids, &["id", "name", "description"]).await.unwrap_or_default();
    let mut succes: Vec<Succes> = succes_v
        .iter()
        .filter_map(|v| Some(Succes { id: entier(&v["id"])?, nom: nom_fr(v), description: texte_fr(&v["description"]) }))
        .collect();
    succes.sort_by_key(|s| succes_ids.iter().position(|x| *x == s.id));
    // Défis cités par les succès : condition du jeu + conseil de placement.
    let ids_defis: Vec<i64> = succes.iter().filter_map(|s| crate::conseils::defi_cite(&s.description)).collect();
    let defis_v = dofusdb::par_ids(client, "/challenges", &ids_defis, &["id", "name", "description"]).await.unwrap_or_default();
    let defis: Vec<crate::conseils::Defi> = succes
        .iter()
        .filter_map(|s| {
            let did = crate::conseils::defi_cite(&s.description)?;
            let v = defis_v.iter().find(|v| entier(&v["id"]) == Some(did))?;
            let nom = nom_fr(v);
            let condition = crate::conseils::condition_propre(&texte_fr(&v["description"]));
            Some(crate::conseils::Defi { succes: s.id, conseil: crate::conseils::conseil_defi(&nom, &condition), nom, condition })
        })
        .collect();

    let entree_id = entier(&d["entranceMapId"]).unwrap_or(0);
    let entree = dofusdb::positions_cartes(client, &etat.dofusdb, &[entree_id]).await.ok().and_then(|m| m.get(&entree_id).copied());

    let niveau = entier(&d["optimalPlayerLevel"]).unwrap_or(0);
    let niveau_min = entier(&d["minLevel"]).unwrap_or(0);
    let salles = d["mapIds"].as_array().map(|a| a.len()).unwrap_or(0);
    let cle: Vec<(i64, String, i64)> = cles.iter().map(|(i, q)| (*i, noms_cles.get(i).cloned().unwrap_or_default(), *q)).collect();
    let strategie = strategie_auto(niveau, niveau_min, salles, &boss, &monstres, &res_monstres, &cle);
    Ok(Fiche { id, nom: nom_fr(&d), niveau, niveau_min, salles, entree, cle, boss, monstres, succes, defis, strategie, guide: guide_redige(id) })
}

fn strategies() -> &'static Value {
    static GUIDES: std::sync::OnceLock<Value> = std::sync::OnceLock::new();
    GUIDES.get_or_init(|| serde_json::from_str(crate::donnees::texte(
        "strategies_donjons.json", include_str!("strategies_donjons.json")
    )).unwrap_or(Value::Null))
}

/// Stratégie rédigée pour un donjon (fichier de données, mis à jour sans nouvelle version).
pub fn guide_redige(id: i64) -> Option<Value> {
    guide_dans(strategies(), id)
}

/// Ids des donjons qui ont une stratégie rédigée (alias compris) : la liste les marque ✍.
#[tauri::command]
pub fn donjons_rediges() -> Vec<i64> {
    ids_rediges(strategies())
}

fn ids_rediges(v: &Value) -> Vec<i64> {
    let mut ids: Vec<i64> = v["donjons"].as_object().map(|o| o.keys().filter_map(|k| k.parse().ok()).collect()).unwrap_or_default();
    if let Some(a) = v["alias"].as_object() {
        ids.extend(a.keys().filter_map(|k| k.parse::<i64>().ok()).filter(|id| guide_dans(v, *id).is_some()));
    }
    ids.sort_unstable();
    ids.dedup();
    ids
}

/// Fiche rédigée d'un donjon ; une version Aventure reprend celle du mode normal (« alias »),
/// avec une note qui le dit.
fn guide_dans(v: &Value, id: i64) -> Option<Value> {
    if let Some(g) = v["donjons"].get(id.to_string()).filter(|g| g.is_object()) {
        return Some(g.clone());
    }
    let alias = v["alias"].get(id.to_string())?;
    let (cible, note) = match alias {
        Value::String(c) => (c.clone(), "Mode Aventure : version simplifiée (monstres au niveau de l'équipe, moins d'ennemis), même logique que le mode normal.".to_string()),
        _ => (alias["cible"].as_str()?.to_string(), alias["note"].as_str().unwrap_or("").to_string()),
    };
    let mut g = v["donjons"].get(&cible).filter(|g| g.is_object())?.clone();
    let resume = g["resume"].as_str().unwrap_or("").to_string();
    g["resume"] = Value::String(format!("{note} {resume}").trim().to_string());
    Some(g)
}

// ---------- La Source (feuille de route 0.56 : « donjons et boss de La Source inclus ») ----------

/// Donjons de La Source intégrés à l'exe (la_source.json, relevé sur DofusDB) : la liste et les
/// entrées marchent même sans réseau, et chaque donjon sait dans quel monde est son entrée.
#[tauri::command]
pub fn donjons_la_source() -> Value {
    serde_json::from_str(crate::donnees::texte("la_source.json", include_str!("la_source.json"))).unwrap_or(Value::Null)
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

#[cfg(test)]
mod tests_guides {
    use super::*;
    #[test]
    fn guides_la_source_et_alias() {
        let v: Value = serde_json::from_str(include_str!("strategies_donjons.json")).unwrap();
        for id in [212, 216, 214, 210, 218, 220, 208] {
            let g = guide_dans(&v, id).expect("fiche rédigée");
            for c in ["resume", "salles", "roles", "pieges", "compo", "erreurs"] {
                assert!(g[c].as_str().is_some_and(|t| t.len() > 20), "{id} {c}");
            }
        }
        let a = guide_dans(&v, 211).unwrap();
        assert!(a["resume"].as_str().unwrap().starts_with("Mode Aventure"));
        assert!(guide_dans(&v, 999_999).is_none());
        let ids = ids_rediges(&v);
        assert!(ids.contains(&212) && ids.contains(&211) && ids.contains(&201));
        // chaque alias pointe vers une fiche qui existe
        for (id, _) in v["alias"].as_object().unwrap() {
            assert!(guide_dans(&v, id.parse().unwrap()).is_some(), "alias {id}");
        }
        assert!(guide_dans(&v, 201).unwrap()["resume"].as_str().unwrap().starts_with("Expédition de la Bravoure"));
        // toutes les fiches ont les 6 champs remplis
        for (id, g) in v["donjons"].as_object().unwrap() {
            for c in ["resume", "salles", "roles", "pieges", "compo", "erreurs"] {
                assert!(g[c].as_str().is_some_and(|t| t.len() > 10), "{id} {c}");
            }
        }
    }
}
