//! Assistant de chasse au trésor.
//!
//! On tape l'indice affiché en jeu et la direction : Kompagnon cherche, dans la direction
//! donnée (10 cartes au plus), la première carte où se trouve cet indice. Deux sources :
//! - la base de chasse de DofusDB (indices du jeu, cartes connues de la communauté) ;
//! - « Mes indices » : les cartes que tu as notées toi-même (indices_chasse.json).
//!
//! Rien n'est lu dans le jeu : c'est le joueur qui recopie l'indice et clique la direction.

use crate::config;
use crate::dofusdb::{self, choisir_champs, entier, nom_fr, normaliser, p, Params};
use crate::Etat;
use serde::{Deserialize, Serialize};
use serde_json::Value;
use std::collections::{BTreeMap, HashMap};
use std::sync::Mutex;
use tauri::{AppHandle, State};

/// Distance maximale d'un indice dans une chasse.
pub const PORTEE: i64 = 10;

/// Ma base d'indices : nom de l'indice → cartes où je l'ai trouvé.
#[derive(Serialize, Deserialize, Clone, Debug, Default, PartialEq)]
pub struct Base {
    #[serde(default)]
    pub indices: BTreeMap<String, Vec<[i64; 2]>>,
}

#[derive(Serialize, Clone, Debug, PartialEq)]
pub struct Candidat {
    pub x: i64,
    pub y: i64,
    pub distance: i64,
}

#[derive(Serialize, Clone, Debug, Default, PartialEq)]
pub struct Resolution {
    /// Nom de l'indice reconnu (None si inconnu).
    pub nom: Option<String>,
    /// Carte la plus proche dans la direction donnée.
    pub trouve: Option<Candidat>,
    /// Autres cartes possibles plus loin dans la même direction.
    pub autres: Vec<Candidat>,
    /// Nombre d'emplacements connus pour cet indice.
    pub connues: usize,
}

/// Une carte de la direction cherchée, avec ses indices (réponse DofusDB).
#[derive(Clone, Debug, PartialEq)]
pub struct CarteIndices {
    pub x: i64,
    pub y: i64,
    pub distance: i64,
    pub noms: Vec<String>,
}

/// Ce que l'appli garde en mémoire pendant la chasse.
#[derive(Default)]
pub struct EtatChasse {
    /// Noms de tous les indices du jeu (points d'intérêt DofusDB).
    pub noms_jeu: Mutex<Vec<String>>,
    /// (x, y, direction) → cartes de cette direction.
    pub directions: Mutex<HashMap<(i64, i64, u8), Vec<CarteIndices>>>,
    /// Dernière direction consultée (pour les suggestions).
    pub derniere: Mutex<Vec<String>>,
}

/// Code de direction DofusDB : 0 droite, 2 bas, 4 gauche, 6 haut.
pub fn code_direction(direction: &str) -> Option<u8> {
    match normaliser(direction).as_str() {
        "droite" | "est" | "right" => Some(0),
        "bas" | "sud" | "down" => Some(2),
        "gauche" | "ouest" | "left" => Some(4),
        "haut" | "nord" | "up" => Some(6),
        _ => None,
    }
}

/// Distance de (x, y) vers `cible` dans la direction donnée (None si pas dans l'axe ou trop loin).
pub fn distance_dans_direction(x: i64, y: i64, code: u8, cible: [i64; 2]) -> Option<i64> {
    let (dx, dy) = (cible[0] - x, cible[1] - y);
    let d = match code {
        0 if dy == 0 && dx > 0 => dx,
        4 if dy == 0 && dx < 0 => -dx,
        2 if dx == 0 && dy > 0 => dy,
        6 if dx == 0 && dy < 0 => -dy,
        _ => return None,
    };
    if d <= PORTEE {
        Some(d)
    } else {
        None
    }
}

pub fn lire_cartes(data: &[Value]) -> Vec<CarteIndices> {
    let mut cartes: Vec<CarteIndices> = data
        .iter()
        .filter_map(|v| {
            Some(CarteIndices {
                x: entier(&v["posX"])?,
                y: entier(&v["posY"])?,
                distance: entier(&v["distance"])?,
                noms: v["pois"].as_array().map(|a| a.iter().map(nom_fr).filter(|n| !n.is_empty()).collect()).unwrap_or_default(),
            })
        })
        .collect();
    cartes.sort_by_key(|c| c.distance);
    cartes
}

/// Reconnaît l'indice tapé (même partiellement) parmi les noms connus.
/// Priorité : nom exact, puis un seul nom de la direction qui le contient, puis un seul nom connu.
pub fn reconnaitre(tape: &str, direction: &[String], connus: &[String]) -> Option<String> {
    let t = normaliser(tape);
    if t.is_empty() {
        return None;
    }
    for n in direction.iter().chain(connus) {
        if normaliser(n) == t {
            return Some(n.clone());
        }
    }
    if t.chars().count() < 3 {
        return None;
    }
    let unique = |liste: &[String]| -> Option<String> {
        let mut trouves: Vec<&String> = Vec::new();
        for n in liste {
            if normaliser(n).contains(&t) && !trouves.iter().any(|x| normaliser(x) == normaliser(n)) {
                trouves.push(n);
            }
        }
        if trouves.len() == 1 {
            Some(trouves[0].clone())
        } else {
            None
        }
    };
    unique(direction).or_else(|| unique(connus))
}

/// Résout un indice à partir des cartes de la direction et de ma base.
pub fn resoudre(tape: &str, x: i64, y: i64, code: u8, cartes: &[CarteIndices], base: &Base, noms_jeu: &[String]) -> Resolution {
    let mut noms_direction: Vec<String> = Vec::new();
    for c in cartes {
        for n in &c.noms {
            if !noms_direction.contains(n) {
                noms_direction.push(n.clone());
            }
        }
    }
    // Mes indices notés dans cette direction comptent comme noms de la direction.
    for (n, positions) in &base.indices {
        if positions.iter().any(|c| distance_dans_direction(x, y, code, *c).is_some()) && !noms_direction.contains(n) {
            noms_direction.push(n.clone());
        }
    }
    let mut connus: Vec<String> = noms_jeu.to_vec();
    connus.extend(base.indices.keys().cloned());

    let Some(nom) = reconnaitre(tape, &noms_direction, &connus) else {
        return Resolution::default();
    };
    let cle = normaliser(&nom);
    let mut candidats: Vec<Candidat> = cartes
        .iter()
        .filter(|c| c.noms.iter().any(|n| normaliser(n) == cle))
        .map(|c| Candidat { x: c.x, y: c.y, distance: c.distance })
        .collect();
    let mes_positions: Vec<[i64; 2]> =
        base.indices.iter().filter(|(n, _)| normaliser(n) == cle).flat_map(|(_, v)| v.clone()).collect();
    for c in &mes_positions {
        if let Some(d) = distance_dans_direction(x, y, code, *c) {
            if !candidats.iter().any(|k| k.x == c[0] && k.y == c[1]) {
                candidats.push(Candidat { x: c[0], y: c[1], distance: d });
            }
        }
    }
    candidats.sort_by_key(|c| c.distance);
    let mut connues: Vec<[i64; 2]> = candidats.iter().map(|c| [c.x, c.y]).collect();
    for c in mes_positions {
        if !connues.contains(&c) {
            connues.push(c);
        }
    }
    let mut it = candidats.into_iter();
    Resolution { nom: Some(nom), trouve: it.next(), autres: it.collect(), connues: connues.len() }
}

// ---------- Fichiers ----------

fn lire_base(app: &AppHandle) -> Base {
    config::lire_json(app, "indices_chasse.json")
        .and_then(|v| serde_json::from_value(v).ok())
        .unwrap_or_default()
}

fn ecrire_base(app: &AppHandle, base: &Base) -> Result<(), String> {
    let v = serde_json::to_value(base).map_err(|e| e.to_string())?;
    config::ecrire_json(app, "indices_chasse.json", &v).map_err(|e| format!("Non enregistré : {e}"))
}

/// Accepte { "indices": { nom: [[x,y]] } } ou directement { nom: [[x,y]] }.
pub fn lire_base_recue(v: &Value) -> Base {
    let carte = if v.get("indices").map(Value::is_object).unwrap_or(false) { &v["indices"] } else { v };
    let mut base = Base::default();
    if let Some(o) = carte.as_object() {
        for (nom, cartes) in o {
            let nom = nom.trim();
            if nom.is_empty() {
                continue;
            }
            let liste: Vec<[i64; 2]> = cartes
                .as_array()
                .map(|a| {
                    a.iter()
                        .filter_map(|c| {
                            let c = c.as_array()?;
                            Some([entier(c.first()?)?, entier(c.get(1)?)?])
                        })
                        .collect()
                })
                .unwrap_or_default();
            if !liste.is_empty() {
                base.indices.insert(nom.to_string(), liste);
            }
        }
    }
    base
}

/// Ajoute une base reçue à la mienne. Renvoie le nombre de cartes ajoutées.
pub fn fusionner(mienne: &mut Base, recue: &Base) -> usize {
    let mut ajouts = 0;
    for (nom, cartes) in &recue.indices {
        // Même indice écrit autrement (accents, majuscules) : on range sous le nom existant.
        let cle = mienne.indices.keys().find(|k| normaliser(k) == normaliser(nom)).cloned().unwrap_or_else(|| nom.clone());
        let liste = mienne.indices.entry(cle).or_default();
        for c in cartes {
            if !liste.contains(c) {
                liste.push(*c);
                ajouts += 1;
            }
        }
    }
    ajouts
}

// ---------- Commandes ----------

/// Charge la liste des indices du jeu (gardée dans indices_jeu.json). Renvoie leur nombre.
#[tauri::command]
pub async fn charger_indices_jeu(app: AppHandle, etat: State<'_, Etat>, rafraichir: Option<bool>) -> Result<usize, String> {
    let rafraichir = rafraichir.unwrap_or(false);
    if !rafraichir {
        let n = etat.chasse.noms_jeu.lock().unwrap().len();
        if n > 0 {
            return Ok(n);
        }
        if let Some(v) = config::lire_json(&app, "indices_jeu.json") {
            let noms: Vec<String> = serde_json::from_value(v["noms"].clone()).unwrap_or_default();
            if !noms.is_empty() {
                let n = noms.len();
                *etat.chasse.noms_jeu.lock().unwrap() = noms;
                return Ok(n);
            }
        }
    }
    let mut params: Params = vec![p("$sort[id]", 1)];
    choisir_champs(&mut params, &["id", "name"]);
    let data = dofusdb::toutes_les_pages(&etat.http, "/point-of-interest", &params, 5000).await?;
    let mut noms: Vec<String> = data.iter().map(nom_fr).filter(|n| !n.is_empty()).collect();
    noms.sort_by_key(|n| normaliser(n));
    noms.dedup();
    let _ = config::ecrire_json(
        &app,
        "indices_jeu.json",
        &serde_json::json!({ "source": "DofusDB, points d'intérêt des chasses au trésor", "noms": noms }),
    );
    let n = noms.len();
    *etat.chasse.noms_jeu.lock().unwrap() = noms;
    Ok(n)
}

/// [indices du jeu chargés, cartes notées par moi].
#[tauri::command]
pub fn compte_indices(app: AppHandle, etat: State<'_, Etat>) -> (usize, usize) {
    let jeu = etat.chasse.noms_jeu.lock().unwrap().len();
    let cartes = lire_base(&app).indices.values().map(Vec::len).sum();
    (jeu, cartes)
}

async fn cartes_direction(etat: &Etat, x: i64, y: i64, code: u8) -> Vec<CarteIndices> {
    if let Some(c) = etat.chasse.directions.lock().unwrap().get(&(x, y, code)) {
        return c.clone();
    }
    let params = [
        p("x", x),
        p("y", y),
        p("direction", code),
        p("world", 0),
        p("$limit", dofusdb::PAGE),
        p("lang", "fr"),
    ];
    match dofusdb::liste(&etat.http, "/treasure-hunt", &params).await {
        Ok((data, _)) => {
            let cartes = lire_cartes(&data);
            etat.chasse.directions.lock().unwrap().insert((x, y, code), cartes.clone());
            cartes
        }
        Err(e) => {
            config::journal(&format!("Chasse : direction non chargée ({e})"));
            Vec::new()
        }
    }
}

#[tauri::command]
pub async fn resoudre_indice(
    app: AppHandle,
    etat: State<'_, Etat>,
    nom: String,
    x: i64,
    y: i64,
    direction: String,
) -> Result<Resolution, String> {
    let code = code_direction(&direction).ok_or("Direction inconnue (haut, bas, gauche ou droite).")?;
    if nom.trim().is_empty() {
        return Err("Donne le nom de l'indice.".into());
    }
    let cartes = cartes_direction(&etat, x, y, code).await;
    {
        let mut noms: Vec<String> = Vec::new();
        for c in &cartes {
            for n in &c.noms {
                if !noms.contains(n) {
                    noms.push(n.clone());
                }
            }
        }
        *etat.chasse.derniere.lock().unwrap() = noms;
    }
    let base = lire_base(&app);
    let noms_jeu = etat.chasse.noms_jeu.lock().unwrap().clone();
    Ok(resoudre(&nom, x, y, code, &cartes, &base, &noms_jeu))
}

/// Noms d'indices qui ressemblent à ce qui est tapé (direction en cours, ma base, le jeu).
#[tauri::command]
pub fn noms_indices(app: AppHandle, etat: State<'_, Etat>, prefixe: String) -> Vec<String> {
    let t = normaliser(&prefixe);
    if t.is_empty() {
        return Vec::new();
    }
    let mut sources: Vec<String> = etat.chasse.derniere.lock().unwrap().clone();
    sources.extend(lire_base(&app).indices.keys().cloned());
    sources.extend(etat.chasse.noms_jeu.lock().unwrap().iter().cloned());
    let mut debut: Vec<String> = Vec::new();
    let mut dedans: Vec<String> = Vec::new();
    for n in sources {
        let k = normaliser(&n);
        if debut.iter().chain(&dedans).any(|x| normaliser(x) == k) {
            continue;
        }
        if k.starts_with(&t) {
            debut.push(n);
        } else if k.contains(&t) {
            dedans.push(n);
        }
    }
    debut.extend(dedans);
    debut.truncate(20);
    debut
}

#[tauri::command]
pub fn noter_indice(app: AppHandle, nom: String, x: i64, y: i64) -> Result<(), String> {
    let nom = nom.trim().to_string();
    if nom.is_empty() {
        return Err("Donne le nom de l'indice.".into());
    }
    let mut base = lire_base(&app);
    let mut ajout = Base::default();
    ajout.indices.insert(nom, vec![[x, y]]);
    fusionner(&mut base, &ajout);
    ecrire_base(&app, &base)
}

#[tauri::command]
pub fn oublier_indice(app: AppHandle, nom: String, carte: [i64; 2]) -> Result<(), String> {
    let mut base = lire_base(&app);
    let liste = base.indices.get_mut(&nom).ok_or("Indice inconnu.")?;
    liste.retain(|c| *c != carte);
    if liste.is_empty() {
        base.indices.remove(&nom);
    }
    ecrire_base(&app, &base)
}

#[tauri::command]
pub fn exporter_indices(app: AppHandle) -> Base {
    lire_base(&app)
}

#[tauri::command]
pub fn importer_indices(app: AppHandle, base: Value) -> Result<usize, String> {
    let recue = lire_base_recue(&base);
    if recue.indices.is_empty() {
        return Err("Ce n'est pas une base valide.".into());
    }
    let mut mienne = lire_base(&app);
    let n = fusionner(&mut mienne, &recue);
    ecrire_base(&app, &mienne)?;
    Ok(n)
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    fn v(noms: &[&str]) -> Vec<String> {
        noms.iter().map(|s| s.to_string()).collect()
    }

    fn cartes_exemple() -> Vec<CarteIndices> {
        // Réponse DofusDB pour x=-25, y=-36, direction 0 (droite), dans le désordre.
        lire_cartes(&[
            json!({"posX": -20, "posY": -36, "distance": 5, "pois": [{"name": {"fr": "Théière à rayures"}}, {"name": {"fr": "Poupée koalak"}}]}),
            json!({"posX": -19, "posY": -36, "distance": 6, "pois": [{"name": {"fr": "Poupée koalak"}}]}),
            json!({"posX": -24, "posY": -36, "distance": 1, "pois": [{"name": {"fr": "Serrure dorée"}}, {"name": {"fr": "Anneau d'or"}}]}),
            json!({"posX": -23, "posY": -36, "distance": 2, "pois": [{"name": {"fr": "Théière à rayures"}}, {"name": {"fr": "Rocher crâne"}}]}),
        ])
    }

    #[test]
    fn directions() {
        assert_eq!(code_direction("Haut"), Some(6));
        assert_eq!(code_direction("droite"), Some(0));
        assert_eq!(code_direction("ouest"), Some(4));
        assert_eq!(code_direction("diagonale"), None);
        assert_eq!(distance_dans_direction(-25, -36, 6, [-25, -46]), Some(10));
        assert_eq!(distance_dans_direction(-25, -36, 6, [-25, -47]), None);
        assert_eq!(distance_dans_direction(-25, -36, 2, [-25, -35]), Some(1));
        assert_eq!(distance_dans_direction(-25, -36, 0, [-26, -36]), None);
    }

    #[test]
    fn premiere_carte_dans_la_direction() {
        let cartes = cartes_exemple();
        assert_eq!(cartes[0].distance, 1, "trié par distance");
        let r = resoudre("theiere a rayures", -25, -36, 0, &cartes, &Base::default(), &[]);
        assert_eq!(r.nom.as_deref(), Some("Théière à rayures"));
        assert_eq!(r.trouve, Some(Candidat { x: -23, y: -36, distance: 2 }));
        assert_eq!(r.autres, vec![Candidat { x: -20, y: -36, distance: 5 }]);
        assert_eq!(r.connues, 2);
        // Début du nom, unique dans la direction.
        let r = resoudre("poup", -25, -36, 0, &cartes, &Base::default(), &[]);
        assert_eq!(r.nom.as_deref(), Some("Poupée koalak"));
        assert_eq!(r.trouve.unwrap().distance, 5);
        // Indice connu du jeu mais absent de la direction.
        let r = resoudre("Fer à cheval", -25, -36, 0, &cartes, &Base::default(), &v(&["Fer à cheval"]));
        assert_eq!(r.nom.as_deref(), Some("Fer à cheval"));
        assert_eq!(r.trouve, None);
        // Inconnu.
        assert_eq!(resoudre("zzz", -25, -36, 0, &cartes, &Base::default(), &[]), Resolution::default());
    }

    #[test]
    fn mes_indices_completent_la_base() {
        let mut base = Base::default();
        base.indices.insert("Dessin de pomme".into(), vec![[-25, -40], [3, 3]]);
        let r = resoudre("dessin de pomme", -25, -36, 6, &[], &base, &[]);
        assert_eq!(r.trouve, Some(Candidat { x: -25, y: -40, distance: 4 }));
        assert_eq!(r.connues, 2);
        // Pas dans cette direction.
        let r = resoudre("dessin de pomme", -25, -36, 2, &[], &base, &[]);
        assert_eq!(r.nom.as_deref(), Some("Dessin de pomme"));
        assert_eq!(r.trouve, None);
    }

    #[test]
    fn partage_des_bases() {
        let recue = lire_base_recue(&json!({"indices": {"Ancre dorée": [[1, 2], [3, 4]], "": [[0, 0]]}}));
        assert_eq!(recue.indices.len(), 1);
        let mut mienne = Base::default();
        mienne.indices.insert("ancre doree".into(), vec![[1, 2]]);
        assert_eq!(fusionner(&mut mienne, &recue), 1);
        assert_eq!(mienne.indices["ancre doree"], vec![[1, 2], [3, 4]]);
        // Format sans « indices ».
        assert_eq!(lire_base_recue(&json!({"Rocher": [[5, 6]]})).indices["Rocher"], vec![[5, 6]]);
    }
}
