//! Mini-map : la carte du monde des Douze dessinée à partir des données publiques de DofusDB.
//!
//! - Le fond : chaque carte extérieure du monde des Douze (worldMap 1) avec sa sous-zone,
//!   téléchargé une fois puis gardé dans « carte-fond.json » (rafraîchi tous les 30 jours).
//!   Aucune image du jeu n'est reprise : l'interface dessine elle-même une case par carte.
//! - Les zones d'un monstre : les cartes de chaque sous-zone (/map-positions?subAreaId=…).
//!
//! Rien n'est lu dans le jeu et rien ne lui est envoyé : un clic sur la carte copie seulement
//! un /travel dans le presse-papier.

use crate::dofusdb::{self, choisir_champs, entier, liste, nom_fr, p, Params, PAGE};
use crate::{config, Etat};
use serde::{Deserialize, Serialize};
use serde_json::Value;
use std::collections::{HashMap, HashSet};
use std::sync::Mutex;
use std::time::{SystemTime, UNIX_EPOCH};
use tauri::{AppHandle, Emitter, State};

/// Version du format de carte-fond.json (à augmenter si on change ce qu'on y range).
const FORMAT: u32 = 1;
const FICHIER: &str = "carte-fond.json";
/// Au-delà, on retélécharge le fond (nouvelles zones après une mise à jour du jeu).
const VALIDITE_S: u64 = 30 * 24 * 3600;
/// Pages DofusDB demandées en même temps.
const EN_PARALLELE: usize = 6;

#[derive(Serialize, Deserialize, Clone, Debug, Default, PartialEq)]
pub struct FondCarte {
    pub format: u32,
    /// Date du téléchargement (secondes depuis 1970).
    pub date: u64,
    /// [x, y, sous-zone] pour chaque case du monde (une seule par coordonnée).
    pub cartes: Vec<(i64, i64, i64)>,
    /// sous-zone → (nom, région)
    pub zones: HashMap<i64, (String, i64)>,
    /// région → nom
    pub regions: HashMap<i64, String>,
}

/// Les cartes d'une sous-zone, pour les marqueurs.
#[derive(Serialize, Clone, Debug, PartialEq)]
pub struct CartesZone {
    pub id: i64,
    pub cartes: Vec<(i64, i64)>,
    /// La carte la plus centrale de la zone (là où viser le /travel).
    pub centre: Option<(i64, i64)>,
    /// false : la zone n'a aucune carte en extérieur du monde des Douze (donjon, intérieur…).
    pub exterieur: bool,
}

fn maintenant() -> u64 {
    SystemTime::now().duration_since(UNIX_EPOCH).map(|d| d.as_secs()).unwrap_or(0)
}

/// Une carte compte pour la mini-map si elle est dehors et dans le monde des Douze.
/// DofusDB ne donne pas toujours ces deux champs : absent = on garde.
pub fn carte_du_monde(c: &Value) -> bool {
    c["outdoor"].as_bool() != Some(false) && entier(&c["worldMap"]).map_or(true, |w| w == 1)
}

/// Fond de carte à partir des listes brutes de DofusDB. Une seule case par coordonnée :
/// la première vue, sauf si une autre carte au même endroit a une sous-zone connue.
pub fn construire_fond(cartes: &[Value], sous_zones: &[Value], regions: &[Value]) -> FondCarte {
    let mut zones = HashMap::new();
    for z in sous_zones {
        if let Some(id) = entier(&z["id"]) {
            zones.insert(id, (nom_fr(z), entier(&z["areaId"]).unwrap_or(-1)));
        }
    }
    let mut noms_regions = HashMap::new();
    for r in regions {
        if let Some(id) = entier(&r["id"]) {
            let n = nom_fr(r);
            if !n.is_empty() {
                noms_regions.insert(id, n);
            }
        }
    }
    let mut par_case: HashMap<(i64, i64), i64> = HashMap::new();
    let mut ordre = Vec::new();
    for c in cartes.iter().filter(|c| carte_du_monde(c)) {
        let (Some(x), Some(y)) = (entier(&c["posX"]), entier(&c["posY"])) else { continue };
        if x.abs() > 200 || y.abs() > 200 {
            continue;
        }
        let sz = entier(&c["subAreaId"]).unwrap_or(-1);
        match par_case.get_mut(&(x, y)) {
            None => {
                par_case.insert((x, y), sz);
                ordre.push((x, y));
            }
            Some(ancien) if !zones.contains_key(ancien) && zones.contains_key(&sz) => *ancien = sz,
            _ => {}
        }
    }
    let cartes = ordre.into_iter().map(|(x, y)| (x, y, par_case[&(x, y)])).collect();
    FondCarte { format: FORMAT, date: maintenant(), cartes, zones, regions: noms_regions }
}

/// Toutes les pages d'une liste DofusDB, plusieurs à la fois (le fond fait ~300 pages).
async fn pages_en_parallele(
    etat: &Etat,
    app: &AppHandle,
    chemin: &str,
    params: &Params,
    maximum: usize,
    etape: &str,
) -> Result<Vec<Value>, String> {
    let mut q = params.clone();
    q.push(p("$limit", PAGE));
    q.push(p("$skip", 0));
    let (mut tout, total) = liste(&etat.http, chemin, &q).await?;
    let total = (total as usize).min(maximum);
    let mut skip = tout.len();
    while skip < total && !tout.is_empty() {
        let mut taches = Vec::new();
        for i in 0..EN_PARALLELE {
            let s = skip + i * PAGE;
            if s >= total {
                break;
            }
            let client = etat.http.clone();
            let chemin = chemin.to_string();
            let mut q = params.clone();
            q.push(p("$limit", PAGE));
            q.push(p("$skip", s));
            taches.push(tauri::async_runtime::spawn(async move { liste(&client, &chemin, &q).await }));
        }
        let mut recus = 0;
        for t in taches {
            let (data, _) = t.await.map_err(|_| dofusdb::ERR_RESEAU.to_string())??;
            recus += data.len();
            tout.extend(data);
        }
        if recus == 0 {
            break;
        }
        skip += EN_PARALLELE * PAGE;
        let _ = app.emit("carte-progres", (etape, tout.len().min(total), total));
    }
    Ok(tout)
}

async fn telecharger_fond(etat: &Etat, app: &AppHandle) -> Result<FondCarte, String> {
    let mut params: Params = vec![p("worldMap", 1)];
    choisir_champs(&mut params, &["id", "posX", "posY", "subAreaId", "outdoor", "worldMap"]);
    let mut cartes = pages_en_parallele(etat, app, "/map-positions", &params, 40_000, "cartes").await?;
    if cartes.is_empty() {
        // Le filtre worldMap n'est peut-être pas accepté : on prend tout et on trie ici.
        params.retain(|(k, _)| k != "worldMap");
        cartes = pages_en_parallele(etat, app, "/map-positions", &params, 60_000, "cartes").await?;
    }
    let mut params: Params = Vec::new();
    choisir_champs(&mut params, &["id", "name", "areaId"]);
    let sous_zones = pages_en_parallele(etat, app, "/subareas", &params, 5_000, "zones").await.unwrap_or_default();
    let mut params: Params = Vec::new();
    choisir_champs(&mut params, &["id", "name"]);
    let regions = pages_en_parallele(etat, app, "/areas", &params, 1_000, "régions").await.unwrap_or_default();
    let fond = construire_fond(&cartes, &sous_zones, &regions);
    if fond.cartes.is_empty() {
        return Err("DofusDB n'a renvoyé aucune carte du monde.".into());
    }
    Ok(fond)
}

fn fond_en_memoire() -> &'static tokio::sync::Mutex<Option<FondCarte>> {
    static F: std::sync::OnceLock<tokio::sync::Mutex<Option<FondCarte>>> = std::sync::OnceLock::new();
    F.get_or_init(|| tokio::sync::Mutex::new(None))
}

fn encore_bon(f: &FondCarte) -> bool {
    f.format == FORMAT && !f.cartes.is_empty() && maintenant().saturating_sub(f.date) < VALIDITE_S
}

/// Le fond de la mini-map. La première fois (ou tous les 30 jours, ou si on le demande),
/// il est téléchargé depuis DofusDB ; sinon il vient du fichier. Si DofusDB ne répond pas,
/// un vieux fond vaut mieux que rien.
#[tauri::command]
pub async fn carte_fond(app: AppHandle, etat: State<'_, Etat>, forcer: Option<bool>) -> Result<FondCarte, String> {
    let forcer = forcer.unwrap_or(false);
    // Un seul téléchargement à la fois : la fenêtre flottante et la principale peuvent demander ensemble.
    let mut garde = fond_en_memoire().lock().await;
    if !forcer {
        if let Some(f) = garde.as_ref().filter(|f| encore_bon(f)) {
            return Ok(f.clone());
        }
    }
    let ancien: Option<FondCarte> =
        garde.clone().or_else(|| config::lire_json(&app, FICHIER).and_then(|v| serde_json::from_value(v).ok()));
    if !forcer {
        if let Some(f) = ancien.as_ref().filter(|f| encore_bon(f)) {
            *garde = Some(f.clone());
            return Ok(f.clone());
        }
    }
    match telecharger_fond(&etat, &app).await {
        Ok(f) => {
            config::journal(&format!("Mini-map : {} cartes téléchargées depuis DofusDB", f.cartes.len()));
            if let Ok(v) = serde_json::to_value(&f) {
                if let Err(e) = config::ecrire_json(&app, FICHIER, &v) {
                    config::journal(&format!("Mini-map : fond non enregistré : {e}"));
                }
            }
            *garde = Some(f.clone());
            Ok(f)
        }
        Err(e) => match ancien.filter(|f| f.format == FORMAT && !f.cartes.is_empty()) {
            Some(f) => {
                *garde = Some(f.clone());
                Ok(f)
            }
            None => Err(e),
        },
    }
}

// ---------- Tuiles : la vraie carte du monde ----------

/// Carte du monde des Douze telle que DofusDB la sert en images (/worlds, id 1) :
/// 10 000 × 9 664 pixels à l'échelle 1, découpée en tuiles de 250 pixels numérotées
/// à partir de 1, ligne par ligne. La carte (x, y) du jeu commence au pixel
/// (6480 + 69,5·x ; 4944 + 49,7·y). Calage vérifié sur le zaap d'Astrub (5,-18).
pub const MONDE_LARGEUR: f64 = 10000.0;
pub const MONDE_HAUTEUR: f64 = 9664.0;
pub const TUILE: f64 = 250.0;
pub const ECHELLES: [&str; 5] = ["0.2", "0.4", "0.6", "0.8", "1"];

/// (colonnes, lignes) de tuiles à une échelle.
pub fn grille_tuiles(echelle: f64) -> (u32, u32) {
    ((MONDE_LARGEUR * echelle / TUILE).ceil() as u32, (MONDE_HAUTEUR * echelle / TUILE).ceil() as u32)
}

fn est_un_jpeg(octets: &[u8]) -> bool {
    octets.len() > 100 && octets[0] == 0xFF && octets[1] == 0xD8
}

/// Une tuile de la carte du monde. Téléchargée une fois depuis DofusDB puis gardée dans
/// le dossier des réglages (tuiles-carte\echelle\numero.jpg) : les fois suivantes, la
/// carte s'affiche sans internet. Ce sont les images de la carte du monde, rien d'autre.
#[tauri::command]
pub async fn carte_tuile(
    app: AppHandle,
    etat: State<'_, Etat>,
    echelle: String,
    numero: u32,
    monde: Option<u32>,
) -> Result<tauri::ipc::Response, String> {
    let monde = monde.unwrap_or(crate::mondes::MONDE_DOUZE);
    let (c, l) = if monde == crate::mondes::MONDE_DOUZE {
        if !ECHELLES.contains(&echelle.as_str()) {
            return Err("Échelle inconnue.".into());
        }
        grille_tuiles(echelle.parse::<f64>().unwrap_or(1.0))
    } else {
        // Autres mondes (Incarnam, dimensions, La Source…) : géométrie de /worlds.
        let m = crate::mondes::monde(monde).ok_or("Monde inconnu.")?;
        if !m.echelles.contains(&echelle) {
            return Err("Échelle inconnue.".into());
        }
        let e = echelle.parse::<f64>().unwrap_or(1.0);
        ((m.l * e / TUILE).ceil() as u32, (m.h * e / TUILE).ceil() as u32)
    };
    if numero == 0 || numero > c * l {
        return Err("Tuile hors de la carte.".into());
    }
    // Le Monde des Douze garde son ancien dossier (tuiles déjà téléchargées).
    let racine = config::dossier(&app)?.join("tuiles-carte");
    let dossier = if monde == crate::mondes::MONDE_DOUZE { racine.join(&echelle) } else { racine.join(format!("monde-{monde}")).join(&echelle) };
    let fichier = dossier.join(format!("{numero}.jpg"));
    if let Ok(o) = std::fs::read(&fichier) {
        if est_un_jpeg(&o) {
            return Ok(tauri::ipc::Response::new(o));
        }
    }
    let url = format!("{}/img/worlds/{monde}/{echelle}/{numero}.jpg", dofusdb::base().trim_end_matches('/'));
    let r = etat.http.get(&url).send().await.map_err(|_| dofusdb::ERR_RESEAU.to_string())?;
    if !r.status().is_success() {
        return Err(format!("DofusDB a répondu {} pour cette tuile.", r.status().as_u16()));
    }
    let o = r.bytes().await.map_err(|_| dofusdb::ERR_RESEAU.to_string())?.to_vec();
    if !est_un_jpeg(&o) {
        return Err("Tuile illisible.".into());
    }
    let _ = std::fs::create_dir_all(&dossier);
    let _ = std::fs::write(&fichier, &o);
    Ok(tauri::ipc::Response::new(o))
}

fn cache_zones() -> &'static Mutex<HashMap<i64, CartesZone>> {
    static C: std::sync::OnceLock<Mutex<HashMap<i64, CartesZone>>> = std::sync::OnceLock::new();
    C.get_or_init(|| Mutex::new(HashMap::new()))
}

/// Cartes d'une sous-zone : de préférence celles en extérieur du monde des Douze,
/// sinon toutes (zone de donjon, intérieur) pour quand même donner une position.
pub fn trier_cartes_zone(id: i64, cartes: &[Value]) -> CartesZone {
    let lire = |c: &Value| Some((entier(&c["posX"])?, entier(&c["posY"])?));
    let mut vues = HashSet::new();
    let mut dehors: Vec<(i64, i64)> = cartes.iter().filter(|c| carte_du_monde(c)).filter_map(lire).filter(|c| vues.insert(*c)).collect();
    let exterieur = !dehors.is_empty();
    if !exterieur {
        let mut vues = HashSet::new();
        dehors = cartes.iter().filter_map(lire).filter(|c| vues.insert(*c)).collect();
    }
    let centre = crate::recherche::carte_centrale(&dehors);
    CartesZone { id, cartes: dehors, centre, exterieur }
}

pub async fn cartes_de_zone(etat: &Etat, id: i64) -> Result<CartesZone, String> {
    if let Some(z) = cache_zones().lock().unwrap().get(&id) {
        return Ok(z.clone());
    }
    let mut params: Params = vec![p("subAreaId", id)];
    choisir_champs(&mut params, &["id", "posX", "posY", "outdoor", "worldMap"]);
    let cartes = dofusdb::toutes_les_pages(&etat.http, "/map-positions", &params, 600).await?;
    let z = trier_cartes_zone(id, &cartes);
    cache_zones().lock().unwrap().insert(id, z.clone());
    Ok(z)
}

/// Cartes de plusieurs sous-zones d'un coup (les zones d'un monstre).
#[tauri::command]
pub async fn carte_zones(etat: State<'_, Etat>, ids: Vec<i64>) -> Result<Vec<CartesZone>, String> {
    let mut r = Vec::new();
    let mut erreur = None;
    for id in dofusdb::sans_doublons(ids).into_iter().take(40) {
        match cartes_de_zone(&etat, id).await {
            Ok(z) => r.push(z),
            Err(e) => erreur = Some(e),
        }
    }
    match (r.is_empty(), erreur) {
        (true, Some(e)) => Err(e),
        _ => Ok(r),
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    #[test]
    fn fond_une_case_par_coordonnee() {
        let cartes = vec![
            json!({"id": 1, "posX": 0, "posY": 0, "subAreaId": 99, "outdoor": true, "worldMap": 1}),
            // Même endroit, sous-zone connue : elle remplace la sous-zone inconnue.
            json!({"id": 2, "posX": 0, "posY": 0, "subAreaId": 10, "outdoor": true, "worldMap": 1}),
            json!({"id": 3, "posX": 1, "posY": 0, "subAreaId": 10, "outdoor": true, "worldMap": 1}),
            // Intérieur, autre monde, ou position absurde : écartés.
            json!({"id": 4, "posX": 2, "posY": 0, "subAreaId": 10, "outdoor": false, "worldMap": 1}),
            json!({"id": 5, "posX": 3, "posY": 0, "subAreaId": 10, "outdoor": true, "worldMap": 2}),
            json!({"id": 6, "posX": 999, "posY": 0, "subAreaId": 10}),
            // Champs absents : gardée.
            json!({"id": 7, "posX": "-4", "posY": 5, "subAreaId": 11}),
        ];
        let zones = vec![json!({"id": 10, "name": {"fr": "Champs d'Astrub"}, "areaId": 95}), json!({"id": 11, "name": {"fr": "Plaine"}, "areaId": 0})];
        let regions = vec![json!({"id": 95, "name": {"fr": "Astrub"}}), json!({"id": 0, "name": {"fr": "Amakna"}})];
        let f = construire_fond(&cartes, &zones, &regions);
        assert_eq!(f.cartes, vec![(0, 0, 10), (1, 0, 10), (-4, 5, 11)]);
        assert_eq!(f.zones[&10], ("Champs d'Astrub".to_string(), 95));
        assert_eq!(f.regions[&0], "Amakna");
        assert!(encore_bon(&f));
        assert!(!encore_bon(&FondCarte { date: 0, ..f.clone() }));
        assert!(!encore_bon(&FondCarte { cartes: vec![], ..f }));
    }

    #[test]
    fn grille_des_tuiles_comme_dofusdb() {
        // Vérifié sur api.dofusdb.fr : 64 tuiles à 0.2, 576 à 0.6, 1560 à 1, 992 à 0.8.
        assert_eq!(grille_tuiles(0.2), (8, 8));
        assert_eq!(grille_tuiles(0.6), (24, 24));
        assert_eq!(grille_tuiles(1.0), (40, 39));
        assert_eq!(grille_tuiles(0.8), (32, 31));
    }

    #[test]
    fn cartes_d_une_zone() {
        let cartes = vec![
            json!({"posX": 4, "posY": -20, "outdoor": true, "worldMap": 1}),
            json!({"posX": 5, "posY": -20, "outdoor": true, "worldMap": 1}),
            json!({"posX": 5, "posY": -20, "outdoor": true, "worldMap": 1}),
            json!({"posX": 6, "posY": -20, "outdoor": true, "worldMap": 1}),
            json!({"posX": 40, "posY": 40, "outdoor": false, "worldMap": 1}),
        ];
        let z = trier_cartes_zone(10, &cartes);
        assert_eq!(z.cartes, vec![(4, -20), (5, -20), (6, -20)]);
        assert_eq!(z.centre, Some((5, -20)));
        assert!(z.exterieur);
        // Zone de donjon : seulement des intérieurs, on les donne quand même.
        let z = trier_cartes_zone(12, &[json!({"posX": 1, "posY": 2, "outdoor": false})]);
        assert_eq!((z.cartes.clone(), z.centre, z.exterieur), (vec![(1, 2)], Some((1, 2)), false));
        assert_eq!(trier_cartes_zone(13, &[]).centre, None);
    }
}

// ---------- Couches de la carte (feuille de route 0.56) ----------
// Repères de la carte du monde de DofusDB (/hints, les icônes de la carte du jeu) : zaaps
// (catégorie 9, « Zaap »), zaapis (« Zaapi »), donjons (catégorie 6). Données DofusDB, LPNC-IA 1.0.

#[derive(Serialize, Clone, Debug, PartialEq)]
pub struct Repere {
    /// zaap, zaapi ou donjon.
    pub genre: String,
    pub nom: String,
    pub x: i64,
    pub y: i64,
    pub monde: u32,
}

/// Genre d'un repère d'après sa catégorie et son nom (None = pas affiché).
pub fn genre_repere(categorie: i64, nom: &str) -> Option<&'static str> {
    let n = nom.trim().to_lowercase();
    if n.starts_with("zaapi") {
        Some("zaapi")
    } else if n == "zaap" || (categorie == 9 && n.starts_with("zaap")) {
        Some("zaap")
    } else if categorie == 6 {
        Some("donjon")
    } else if categorie == 1 {
        Some("temple")
    } else if categorie == 2 {
        Some("hdv")
    } else if categorie == 3 {
        Some("atelier")
    } else if categorie == 4 {
        // Divers : on ne garde que les services utiles et les passages (accès cachés compris).
        const SERVICES: [&str; 6] = ["banque", "milice", "bibliotheque", "hotel de ville", "enclos", "taverne"];
        const PASSAGES: [&str; 7] = ["passage", "vers ", "escalier", "ascenseur", "echelle", "entree", "portail"];
        let s = dofusdb::sans_accents(&n);
        if SERVICES.iter().any(|m| s.starts_with(m)) {
            Some("service")
        } else if PASSAGES.iter().any(|m| s.starts_with(m)) {
            Some("passage")
        } else {
            None
        }
    } else {
        None
    }
}

pub fn reperes_depuis(liste: &[Value]) -> Vec<Repere> {
    liste
        .iter()
        .filter_map(|h| {
            let nom = nom_fr(h);
            let genre = genre_repere(entier(&h["categoryId"]).unwrap_or(-1), &nom)?;
            Some(Repere {
                genre: genre.into(),
                nom,
                x: entier(&h["x"])?,
                y: entier(&h["y"])?,
                monde: entier(&h["worldMapId"]).unwrap_or(1).max(0) as u32,
            })
        })
        .collect()
}

fn cache_reperes() -> &'static Mutex<Option<Vec<Repere>>> {
    static C: std::sync::OnceLock<Mutex<Option<Vec<Repere>>>> = std::sync::OnceLock::new();
    C.get_or_init(|| Mutex::new(None))
}

/// Zaaps, zaapis et donjons à dessiner sur la carte (une fois par lancement).
#[tauri::command]
pub async fn carte_reperes(etat: State<'_, Etat>) -> Result<Vec<Repere>, String> {
    reperes(&etat.http).await
}

pub async fn reperes(client: &reqwest::Client) -> Result<Vec<Repere>, String> {
    if let Some(r) = cache_reperes().lock().unwrap().clone() {
        return Ok(r);
    }
    let mut params: Params = Vec::new();
    choisir_champs(&mut params, &["id", "categoryId", "x", "y", "worldMapId", "name"]);
    let liste = dofusdb::toutes_les_pages(client, "/hints", &params, 3000).await?;
    let r = reperes_depuis(&liste);
    if !r.is_empty() {
        *cache_reperes().lock().unwrap() = Some(r.clone());
    }
    Ok(r)
}

#[cfg(test)]
mod tests_reperes {
    use super::*;

    #[test]
    fn reperes_de_dofusdb() {
        assert_eq!(genre_repere(9, "Zaap"), Some("zaap"));
        assert_eq!(genre_repere(9, "Zaapi"), Some("zaapi"));
        assert_eq!(genre_repere(6, "Donjon des Tofus"), Some("donjon"));
        assert_eq!(genre_repere(3, "Atelier des alchimistes"), Some("atelier"));
        assert_eq!(genre_repere(1, "Temple Crâ"), Some("temple"));
        assert_eq!(genre_repere(2, "Hôtel de vente des runes"), Some("hdv"));
        assert_eq!(genre_repere(4, "Banque"), Some("service"));
        assert_eq!(genre_repere(4, "Bibliothèque"), Some("service"));
        assert_eq!(genre_repere(4, "Passage secret des Roublards"), Some("passage"));
        assert_eq!(genre_repere(4, "Échelle vers la ruelle des Eaux-Suaires"), Some("passage"));
        assert_eq!(genre_repere(4, "Attitude \"Peur\""), None);
        let l = vec![
            serde_json::json!({"id": 2843, "categoryId": 9, "x": 5, "y": -18, "worldMapId": 1, "name": {"fr": "Zaap"}}),
            serde_json::json!({"id": 3351, "categoryId": 9, "x": 3, "y": 0, "worldMapId": 2, "name": {"fr": "Zaap"}}),
            serde_json::json!({"id": 1, "categoryId": 4, "x": 5, "y": -6, "worldMapId": 1, "name": {"fr": "Attitude \"Rire\""}}),
        ];
        let r = reperes_depuis(&l);
        assert_eq!(r.len(), 2);
        assert_eq!((r[0].x, r[0].y, r[0].monde, r[0].genre.as_str()), (5, -18, 1, "zaap"));
        assert_eq!(r[1].monde, 2, "zaap d'Incarnam");
    }
}
