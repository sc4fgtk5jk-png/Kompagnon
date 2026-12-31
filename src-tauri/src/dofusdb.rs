//! Accès à DofusDB (https://api.dofusdb.fr), la base publique des données du jeu :
//! quêtes, PNJ, monstres, objets, zones, donjons, succès, indices de chasse.
//!
//! Ce sont les données officielles du jeu mises en ligne par DofusDB (aucun texte de guide).
//! L'API suit le format « feathers » : { total, limit, skip, data: [...] }, au plus 50
//! résultats par page, filtres dans l'adresse (id[$in][0]=…, $select[0]=…, $skip=…).

use reqwest::Client;
use serde_json::Value;
use std::collections::{HashMap, HashSet};
use std::sync::Mutex;

pub const ERR_RESEAU: &str = "Impossible de joindre DofusDB : vérifie ta connexion internet.";
pub const ERR_ILLISIBLE: &str = "Réponse de DofusDB illisible.";
/// Taille maximale d'une page DofusDB.
pub const PAGE: usize = 50;

/// Adresse de l'API (modifiable pour les tests avec la variable ORGANISEUR_API).
pub fn base() -> String {
    std::env::var("ORGANISEUR_API").unwrap_or_else(|_| "https://api.dofusdb.fr".to_string())
}

pub type Params = Vec<(String, String)>;

pub fn p(cle: &str, valeur: impl ToString) -> (String, String) {
    (cle.to_string(), valeur.to_string())
}

/// Ajoute « $select[i]=champ » pour ne recevoir que les champs utiles (réponses bien plus légères).
pub fn choisir_champs(params: &mut Params, champs: &[&str]) {
    for (i, c) in champs.iter().enumerate() {
        params.push((format!("$select[{i}]"), c.to_string()));
    }
}

/// Un seul appel, sans relance ni cache. Err((message, vaut la peine de réessayer)).
async fn get_une_fois(client: &Client, chemin: &str, params: &[(String, String)]) -> Result<Value, (String, bool)> {
    let url = format!("{}{}", base().trim_end_matches('/'), chemin);
    let reponse = client.get(&url).query(params).send().await.map_err(|e| {
        crate::config::journal(&format!("DofusDB injoignable ({chemin}) : {e}"));
        (ERR_RESEAU.to_string(), true)
    })?;
    let statut = reponse.status();
    if !statut.is_success() {
        crate::config::journal(&format!("DofusDB a répondu {statut} pour {chemin}"));
        // 5xx et 429 : DofusDB a un raté passager, on réessaie ; 4xx : inutile.
        let reessayer = statut.is_server_error() || statut.as_u16() == 429;
        return Err((format!("DofusDB a répondu une erreur ({}).", statut.as_u16()), reessayer));
    }
    reponse.json::<Value>().await.map_err(|_| (ERR_ILLISIBLE.to_string(), true))
}

/// Délais entre les essais (feuille de route 0.56 : 3 essais espacés de 1, 2 puis 4 s).
pub const DELAIS_ESSAIS_MS: [u64; 3] = [1000, 2000, 4000];

/// Appel à DofusDB avec relances et cache disque :
/// - réponse reçue → gardée sur le disque (donnees-cache\) avec sa date ;
/// - panne réseau ou erreur 5xx → 3 nouveaux essais (1 s, 2 s, 4 s) ;
/// - toujours en panne → la dernière réponse gardée, et l'événement « donnees-secours » prévient
///   l'interface (bandeau avec la date des données et un bouton Réessayer).
pub async fn get(client: &Client, chemin: &str, params: &[(String, String)]) -> Result<Value, String> {
    let cle = cle_cache(chemin, params);
    let mut derniere = String::new();
    for essai in 0..=DELAIS_ESSAIS_MS.len() {
        if essai > 0 {
            if !RELANCES.load(std::sync::atomic::Ordering::Relaxed) {
                break;
            }
            tokio::time::sleep(std::time::Duration::from_millis(DELAIS_ESSAIS_MS[essai - 1])).await;
        }
        match get_une_fois(client, chemin, params).await {
            Ok(v) => {
                cache::ecrire(&cle, &v);
                return Ok(v);
            }
            Err((message, reessayer)) => {
                derniere = message;
                if !reessayer {
                    break;
                }
            }
        }
    }
    if let Some((v, date)) = cache::lire(&cle) {
        crate::config::journal(&format!("DofusDB en panne pour {chemin} : données gardées du {date} utilisées"));
        cache::signaler_secours(&date);
        return Ok(v);
    }
    Err(derniere)
}

/// Les tests coupent les relances (sinon 7 s d'attente par appel raté).
pub static RELANCES: std::sync::atomic::AtomicBool = std::sync::atomic::AtomicBool::new(true);

fn cle_cache(chemin: &str, params: &[(String, String)]) -> String {
    use std::hash::{Hash, Hasher};
    let mut h = std::collections::hash_map::DefaultHasher::new();
    chemin.hash(&mut h);
    params.hash(&mut h);
    format!("{:016x}", h.finish())
}

/// Cache disque des réponses DofusDB (dossier des réglages\donnees-cache).
pub mod cache {
    use serde_json::Value;
    use std::path::PathBuf;
    use std::sync::{Mutex, OnceLock};

    static DOSSIER: OnceLock<PathBuf> = OnceLock::new();
    static APP: OnceLock<tauri::AppHandle> = OnceLock::new();
    static SECOURS: Mutex<Option<String>> = Mutex::new(None);
    /// Au-delà, on retire les plus anciennes réponses.
    const MAX_FICHIERS: usize = 4000;
    const MAX_OCTETS: usize = 2 * 1024 * 1024;

    pub fn installer(app: &tauri::AppHandle, dossier: PathBuf) {
        let d = dossier.join("donnees-cache");
        let _ = std::fs::create_dir_all(&d);
        let _ = DOSSIER.set(d);
        let _ = APP.set(app.clone());
        std::thread::spawn(menage);
    }

    #[cfg(test)]
    pub fn dossier_de_test(d: PathBuf) {
        let _ = std::fs::create_dir_all(&d);
        let _ = DOSSIER.set(d);
    }

    pub fn ecrire(cle: &str, v: &Value) {
        let Some(d) = DOSSIER.get() else { return };
        let date = chrono::Local::now().format("%Y-%m-%d %H:%M").to_string();
        #[derive(serde::Serialize)]
        struct Entree<'a> { date: String, valeur: &'a Value }
        let Ok(texte) = serde_json::to_vec(&Entree { date, valeur: v }) else { return };
        if texte.len() <= MAX_OCTETS {
            // Sérialisation hors verrou, publication par renommage après écriture complète.
            static ECRITURE: Mutex<()> = Mutex::new(());
            let _garde = ECRITURE.lock().unwrap_or_else(|e| e.into_inner());
            let temporaire = d.join(format!("{cle}.tmp"));
            if std::fs::write(&temporaire, texte).is_ok() {
                let _ = std::fs::rename(temporaire, d.join(format!("{cle}.json")));
            }
        }
        // Une réponse fraîche : on n'est plus en mode secours.
        *SECOURS.lock().unwrap() = None;
    }

    pub fn lire(cle: &str) -> Option<(Value, String)> {
        let d = DOSSIER.get()?;
        let mut v: Value = serde_json::from_str(&std::fs::read_to_string(d.join(format!("{cle}.json"))).ok()?).ok()?;
        let date = v["date"].as_str().unwrap_or("?").to_string();
        Some((v["valeur"].take(), date))
    }

    pub fn signaler_secours(date: &str) {
        let mut s = SECOURS.lock().unwrap();
        // La date la plus ancienne des données servies, pour être honnête.
        if s.as_deref().map(|d| date < d).unwrap_or(true) {
            *s = Some(date.to_string());
        }
        if let Some(app) = APP.get() {
            use tauri::Emitter;
            let _ = app.emit("donnees-secours", s.clone());
        }
    }

    pub fn secours() -> Option<String> {
        SECOURS.lock().unwrap().clone()
    }

    fn menage() {
        let Some(d) = DOSSIER.get() else { return };
        let Ok(lecture) = std::fs::read_dir(d) else { return };
        let mut fichiers: Vec<(std::time::SystemTime, PathBuf)> = lecture
            .filter_map(|e| e.ok())
            .filter(|e| {
                let n = e.file_name();
                n.to_str().and_then(|s| s.strip_suffix(".json"))
                    .is_some_and(|s| s.len() == 16 && s.bytes().all(|c| c.is_ascii_hexdigit()))
            })
            .filter_map(|e| Some((e.metadata().ok()?.modified().ok()?, e.path())))
            .collect();
        if fichiers.len() <= MAX_FICHIERS {
            return;
        }
        fichiers.sort();
        let trop = fichiers.len() - MAX_FICHIERS;
        for (_, f) in fichiers.into_iter().take(trop) {
            let _ = std::fs::remove_file(f);
        }
    }
}

/// État des données (bandeau de secours) : None = tout est frais.
#[tauri::command]
pub fn etat_donnees() -> Value {
    serde_json::json!({ "secours": cache::secours() })
}

/// Une page de liste : (éléments, total).
pub async fn liste(client: &Client, chemin: &str, params: &[(String, String)]) -> Result<(Vec<Value>, u64), String> {
    let v = get(client, chemin, params).await?;
    Ok(lire_liste(v))
}

pub fn lire_liste(v: Value) -> (Vec<Value>, u64) {
    match v {
        Value::Array(a) => {
            let n = a.len() as u64;
            (a, n)
        }
        mut v => {
            let total = v["total"].as_u64().unwrap_or(0);
            let data = match v.get_mut("data").map(Value::take) {
                Some(Value::Array(a)) => a,
                _ => Vec::new(),
            };
            (data, total)
        }
    }
}

/// Toutes les pages d'une liste (au plus `maximum` éléments).
pub async fn toutes_les_pages(
    client: &Client,
    chemin: &str,
    params: &[(String, String)],
    maximum: usize,
) -> Result<Vec<Value>, String> {
    let mut tout = Vec::new();
    let mut skip = 0usize;
    loop {
        let mut q: Params = params.to_vec();
        q.push(p("$limit", PAGE));
        q.push(p("$skip", skip));
        let (data, total) = liste(client, chemin, &q).await?;
        let n = data.len();
        tout.extend(data);
        skip += n;
        if n == 0 || skip as u64 >= total || tout.len() >= maximum {
            break;
        }
    }
    Ok(tout)
}

/// Objets par identifiants, par lots de 50, avec seulement les champs demandés.
pub async fn par_ids(client: &Client, chemin: &str, ids: &[i64], champs: &[&str]) -> Result<Vec<Value>, String> {
    par_champ(client, chemin, "id", ids, champs).await
}

/// Comme `par_ids`, mais sur un autre champ (ex. les recettes par « resultId »).
pub async fn par_champ(
    client: &Client,
    chemin: &str,
    champ: &str,
    ids: &[i64],
    champs: &[&str],
) -> Result<Vec<Value>, String> {
    let mut uniques: Vec<i64> = ids.to_vec();
    uniques.sort_unstable();
    uniques.dedup();
    let mut tout = Vec::new();
    for lot in uniques.chunks(20) {
        let mut params: Params = vec![p("$limit", PAGE)];
        for (i, id) in lot.iter().enumerate() {
            params.push((format!("{champ}[$in][{i}]"), id.to_string()));
        }
        choisir_champs(&mut params, champs);
        let (data, _) = liste(client, chemin, &params).await?;
        tout.extend(data);
    }
    Ok(tout)
}

// ---------- Lecture des champs ----------

/// Optional English label. Empty translations fall back to the original.
pub fn anglais(v: &Value) -> Option<String> {
    v.get("en")?.as_str().map(str::trim).filter(|s| !s.is_empty() && *s != "null").map(str::to_owned)
}

pub fn texte_fr(v: &Value) -> String {
    match v {
        Value::String(s) => s.clone(),
        Value::Object(o) => o.get("fr").and_then(Value::as_str).unwrap_or("").to_string(),
        _ => String::new(),
    }
}

/// Nom français d'un objet DofusDB (champ « name »).
pub fn nom_fr(v: &Value) -> String {
    texte_fr(&v["name"])
}

pub fn entier(v: &Value) -> Option<i64> {
    match v {
        Value::Number(n) => n.as_i64().or_else(|| n.as_f64().map(|f| f as i64)),
        Value::String(s) => s.trim().parse().ok(),
        _ => None,
    }
}

pub fn liste_entiers(v: &Value) -> Vec<i64> {
    v.as_array().map(|a| a.iter().filter_map(entier).collect()).unwrap_or_default()
}

// ---------- Textes ----------

/// Minuscules sans accents (é → e, œ → oe, ’ → '), pour comparer ce que tape le joueur.
pub fn sans_accents(t: &str) -> String {
    let mut s = String::with_capacity(t.len());
    for c in t.chars().flat_map(char::to_lowercase) {
        match c {
            'à' | 'â' | 'ä' | 'á' | 'ã' | 'å' => s.push('a'),
            'ç' => s.push('c'),
            'é' | 'è' | 'ê' | 'ë' => s.push('e'),
            'î' | 'ï' | 'í' | 'ì' => s.push('i'),
            'ô' | 'ö' | 'ó' | 'ò' | 'õ' => s.push('o'),
            'ù' | 'û' | 'ü' | 'ú' => s.push('u'),
            'ÿ' | 'ý' => s.push('y'),
            'ñ' => s.push('n'),
            'œ' => s.push_str("oe"),
            'æ' => s.push_str("ae"),
            '’' | '‘' | '`' | '´' => s.push('\''),
            '\u{a0}' | '\u{202f}' => s.push(' '),
            _ => s.push(c),
        }
    }
    s
}

/// Forme comparable d'un nom : sans accents, espaces simples.
pub fn normaliser(t: &str) -> String {
    sans_accents(t).split_whitespace().collect::<Vec<_>>().join(" ")
}

/// Échappe un texte pour un filtre $regex de DofusDB (MongoDB).
pub fn echapper_regex(t: &str) -> String {
    let mut s = String::with_capacity(t.len() + 8);
    for c in t.chars() {
        if ".*+?^${}()|[]\\/".contains(c) {
            s.push('\\');
        }
        s.push(c);
    }
    s
}

// ---------- Noms avec cache ----------

/// Ce que l'appli garde en mémoire pour ne pas redemander les mêmes choses à DofusDB.
#[derive(Default)]
pub struct Caches {
    /// « npc:123 » → nom
    pub noms: Mutex<HashMap<String, String>>,
    /// monstre → (nom, zones)
    pub monstres: Mutex<HashMap<i64, (String, Vec<i64>)>>,
    /// carte → (x, y)
    pub cartes: Mutex<HashMap<i64, (i64, i64)>>,
    /// carte → monde (worldMap : 1 Douze, 2 Incarnam, 13 Enutrosor, 42 La Source…)
    pub mondes_cartes: Mutex<HashMap<i64, i64>>,
    /// quêtes complètes (avec étapes et objectifs)
    pub quetes: Mutex<HashMap<i64, Value>>,
    /// résumés de quêtes : id, nom, niveau, conditions
    pub resumes: Mutex<HashMap<i64, Value>>,
}

/// Adresse DofusDB d'un type d'élément cité dans les textes du jeu ({npc,123}…).
pub fn chemin_du_genre(genre: &str) -> Option<&'static str> {
    Some(match genre {
        "npc" => "/npcs",
        "item" => "/items",
        "monster" => "/monsters",
        "subarea" => "/subareas",
        "area" => "/areas",
        "dungeon" => "/dungeons",
        "quest" => "/quests",
        "achievement" => "/achievements",
        "job" => "/jobs",
        _ => return None,
    })
}

/// Noms français d'éléments d'un genre donné (npc, item, monster…), avec cache.
pub async fn noms(client: &Client, caches: &Caches, genre: &str, ids: &[i64]) -> Result<HashMap<i64, String>, String> {
    let mut resultat = HashMap::new();
    let mut manquants = Vec::new();
    {
        let cache = caches.noms.lock().unwrap();
        for id in ids {
            match cache.get(&format!("{genre}:{id}")) {
                Some(n) => {
                    resultat.insert(*id, n.clone());
                }
                None => manquants.push(*id),
            }
        }
    }
    if manquants.is_empty() {
        return Ok(resultat);
    }
    let Some(chemin) = chemin_du_genre(genre) else { return Ok(resultat) };
    if genre == "monster" {
        let infos = monstres(client, caches, &manquants).await?;
        for (id, (nom, _)) in infos {
            resultat.insert(id, nom);
        }
        return Ok(resultat);
    }
    let trouves = par_ids(client, chemin, &manquants, &["id", "name"]).await?;
    let mut cache = caches.noms.lock().unwrap();
    for v in trouves {
        if let Some(id) = entier(&v["id"]) {
            if let Some(en) = anglais(&v["name"]) { cache.insert(format!("en:{genre}:{id}"), en); }
            let nom = nom_fr(&v);
            if !nom.is_empty() {
                cache.insert(format!("{genre}:{id}"), nom.clone());
                resultat.insert(id, nom);
            }
        }
    }
    Ok(resultat)
}

/// Monstres : nom et zones où ils vivent.
pub async fn monstres(client: &Client, caches: &Caches, ids: &[i64]) -> Result<HashMap<i64, (String, Vec<i64>)>, String> {
    let mut resultat = HashMap::new();
    let mut manquants = Vec::new();
    {
        let cache = caches.monstres.lock().unwrap();
        for id in ids {
            match cache.get(id) {
                Some(m) => {
                    resultat.insert(*id, m.clone());
                }
                None => manquants.push(*id),
            }
        }
    }
    if !manquants.is_empty() {
        let trouves = par_ids(client, "/monsters", &manquants, &["id", "name", "subareas"]).await?;
        let mut cache = caches.monstres.lock().unwrap();
        let mut noms = caches.noms.lock().unwrap();
        for v in trouves {
            if let Some(id) = entier(&v["id"]) {
                let m = (nom_fr(&v), liste_entiers(&v["subareas"]));
                if let Some(en) = anglais(&v["name"]) { noms.insert(format!("en:monster:{id}"), en); }
                noms.insert(format!("monster:{id}"), m.0.clone());
                cache.insert(id, m.clone());
                resultat.insert(id, m);
            }
        }
    }
    Ok(resultat)
}

/// Coordonnées [x, y] de cartes (identifiants de carte du jeu), avec cache.
pub async fn positions_cartes(client: &Client, caches: &Caches, ids: &[i64]) -> Result<HashMap<i64, (i64, i64)>, String> {
    let mut resultat = HashMap::new();
    let mut manquants = Vec::new();
    {
        let cache = caches.cartes.lock().unwrap();
        for id in ids.iter().filter(|i| **i > 0) {
            match cache.get(id) {
                Some(c) => {
                    resultat.insert(*id, *c);
                }
                None => manquants.push(*id),
            }
        }
    }
    if !manquants.is_empty() {
        let trouves = par_ids(client, "/map-positions", &manquants, &["id", "posX", "posY", "worldMap"]).await?;
        let mut cache = caches.cartes.lock().unwrap();
        let mut mondes = caches.mondes_cartes.lock().unwrap();
        for v in trouves {
            if let (Some(id), Some(x), Some(y)) = (entier(&v["id"]), entier(&v["posX"]), entier(&v["posY"])) {
                if let Some(m) = entier(&v["worldMap"]).filter(|m| *m > 0) {
                    mondes.insert(id, m);
                }
                cache.insert(id, (x, y));
                resultat.insert(id, (x, y));
            }
        }
    }
    Ok(resultat)
}

/// Monde d'une carte déjà vue par positions_cartes (None si inconnu).
pub fn monde_de_carte(caches: &Caches, id: i64) -> Option<i64> {
    caches.mondes_cartes.lock().unwrap().get(&id).copied()
}

/// Retire les doublons en gardant l'ordre.
pub fn sans_doublons(ids: impl IntoIterator<Item = i64>) -> Vec<i64> {
    let mut vus = HashSet::new();
    ids.into_iter().filter(|i| vus.insert(*i)).collect()
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    #[test]
    fn textes_comparables() {
        assert_eq!(sans_accents("L'Éternelle Moisson"), "l'eternelle moisson");
        assert_eq!(normaliser("  Cœur   de  Bouftou’s "), "coeur de bouftou's");
        assert_eq!(echapper_regex("Malédiction !?"), "Malédiction !\\?");
        assert_eq!(echapper_regex("a.b(c)"), "a\\.b\\(c\\)");
    }

    #[test]
    fn lecture_des_listes() {
        let (d, t) = lire_liste(json!({"total": 2, "limit": 50, "skip": 0, "data": [{"id": 1}, {"id": 2}]}));
        assert_eq!((d.len(), t), (2, 2));
        let (d, t) = lire_liste(json!([{"id": 3}]));
        assert_eq!((d.len(), t), (1, 1));
        assert_eq!(nom_fr(&json!({"name": {"fr": "Assistante d'Otomaï", "en": "x"}})), "Assistante d'Otomaï");
        assert_eq!(entier(&json!("12")), Some(12));
        assert_eq!(liste_entiers(&json!([1, "2", null])), vec![1, 2]);
    }

    #[test]
    fn cache_disque_aller_retour() {
        let d = std::env::temp_dir().join(format!("kompagnon-cache-{}", std::process::id()));
        cache::dossier_de_test(d);
        let cle = cle_cache("/dungeons", &[p("id", 1)]);
        assert_eq!(cle, cle_cache("/dungeons", &[p("id", 1)]), "même appel = même clé");
        assert_ne!(cle, cle_cache("/dungeons", &[p("id", 2)]));
        cache::ecrire(&cle, &json!({"data": [{"id": 1}]}));
        let (v, date) = cache::lire(&cle).unwrap();
        assert_eq!(v["data"][0]["id"], 1);
        assert!(date.starts_with("20"));
        assert!(cache::lire("inconnu").is_none());
    }
}
