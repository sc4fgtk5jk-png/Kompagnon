//! Objets demandés par les quêtes : nom, niveau, image, recette (métier + ingrédients)
//! et monstres qui les lâchent, pour ne plus avoir à chercher sur internet ce qu'il faut
//! fabriquer ou ramasser.
//!
//! Tout vient de DofusDB (données du jeu, licence LPNC-IA 1.0) : /items, /recipes, /jobs,
//! /monsters. Rien n'est lu dans le jeu.

use crate::dofusdb::{self, entier, liste, liste_entiers, nom_fr, p, Params};
use crate::Etat;
use serde::Serialize;
use serde_json::Value;
use std::collections::HashMap;
use std::sync::{Mutex, OnceLock};
use tauri::State;

#[derive(Serialize, Clone, Debug, PartialEq)]
pub struct Ingredient {
    pub nom_en: Option<String>,
    pub id: i64,
    pub nom: String,
    pub quantite: i64,
    /// Cet ingrédient se fabrique lui aussi (on peut déplier sa recette).
    pub craftable: bool,
    /// Sinon : monstres qui le lâchent, avec leurs zones.
    pub butins: Vec<String>,
}

#[derive(Serialize, Clone, Debug, PartialEq)]
pub struct Recette {
    pub metier: Option<String>,
    pub niveau: Option<i64>,
    pub ingredients: Vec<Ingredient>,
}

#[derive(Serialize, Clone, Debug, PartialEq)]
pub struct DetailObjet {
    pub nom_en: Option<String>,
    pub id: i64,
    pub nom: String,
    pub niveau: Option<i64>,
    pub image: Option<String>,
    pub recette: Option<Recette>,
    /// Quelques monstres qui lâchent l'objet, avec leurs zones (« Phossile (Mine de Sakaï) »).
    pub butins: Vec<String>,
}

/// Recette brute de DofusDB → (objet fabriqué, métier, niveau, [(ingrédient, quantité)]).
pub fn lire_recette(v: &Value) -> Option<(i64, Option<i64>, Option<i64>, Vec<(i64, i64)>)> {
    let resultat = entier(&v["resultId"])?;
    let mut ids = liste_entiers(&v["ingredientIds"]);
    if ids.is_empty() {
        // Certaines réponses donnent les ingrédients complets plutôt que leurs identifiants.
        ids = v["ingredients"].as_array().map(|a| a.iter().filter_map(|i| entier(&i["id"])).collect()).unwrap_or_default();
    }
    if ids.is_empty() {
        return None;
    }
    let qtes = liste_entiers(&v["quantities"]);
    let ingredients = ids.iter().enumerate().map(|(i, id)| (*id, qtes.get(i).copied().unwrap_or(1).max(1))).collect();
    let metier = entier(&v["jobId"]).filter(|j| *j > 0);
    let niveau = entier(&v["resultLevel"]).filter(|n| *n > 0);
    Some((resultat, metier, niveau, ingredients))
}

/// Adresse de l'image d'un objet : champ « img » s'il y en a un, sinon d'après « iconId ».
pub fn image_de(v: &Value) -> Option<String> {
    if let Some(u) = v["img"].as_str().filter(|u| u.starts_with("https://")) {
        return Some(u.to_string());
    }
    entier(&v["iconId"]).filter(|i| *i > 0).map(|i| format!("{}/img/items/{i}.png", dofusdb::base().trim_end_matches('/')))
}

fn cache() -> &'static Mutex<HashMap<i64, DetailObjet>> {
    static C: OnceLock<Mutex<HashMap<i64, DetailObjet>>> = OnceLock::new();
    C.get_or_init(|| Mutex::new(HashMap::new()))
}

/// Recettes (par objet fabriqué) de quelques objets.
async fn recettes(client: &reqwest::Client, ids: &[i64]) -> HashMap<i64, (Option<i64>, Option<i64>, Vec<(i64, i64)>)> {
    let mut m = HashMap::new();
    if ids.is_empty() {
        return m;
    }
    let champs = ["resultId", "jobId", "resultLevel", "ingredientIds", "quantities"];
    if let Ok(data) = dofusdb::par_champ(client, "/recipes", "resultId", ids, &champs).await {
        for v in data {
            if let Some((r, metier, niveau, ing)) = lire_recette(&v) {
                m.entry(r).or_insert((metier, niveau, ing));
            }
        }
    }
    m
}

/// Monstres montrés par objet : 4 au plus.
const MONSTRES_PAR_OBJET: usize = 4;

/// « Nom (zone 1, zone 2) » : où aller taper le monstre.
pub fn texte_butin(nom: &str, zones: &[String]) -> String {
    if zones.is_empty() {
        return nom.to_string();
    }
    let montrees = zones.len().min(2);
    let mut t = format!("{nom} ({}", zones[..montrees].join(", "));
    if zones.len() > montrees {
        t.push_str(&format!(" +{}", zones.len() - montrees));
    }
    t.push(')');
    t
}

/// Monstres (avec zones) qui lâchent chaque objet, d'après « dropMonsterIds ».
async fn butins_avec_zones(
    client: &reqwest::Client,
    caches: &dofusdb::Caches,
    lachers: &HashMap<i64, Vec<i64>>,
) -> HashMap<i64, Vec<String>> {
    let tous: Vec<i64> = dofusdb::sans_doublons(lachers.values().flat_map(|m| m.iter().take(MONSTRES_PAR_OBJET).copied()));
    if tous.is_empty() {
        return HashMap::new();
    }
    let monstres = dofusdb::monstres(client, caches, &tous).await.unwrap_or_default();
    let zones_ids: Vec<i64> = dofusdb::sans_doublons(monstres.values().flat_map(|(_, z)| z.iter().copied()));
    let zones = dofusdb::noms(client, caches, "subarea", &zones_ids).await.unwrap_or_default();
    let mut r = HashMap::new();
    for (objet, ms) in lachers {
        let mut v: Vec<String> = Vec::new();
        for m in ms.iter().take(MONSTRES_PAR_OBJET) {
            if let Some((nom, z)) = monstres.get(m) {
                if nom.is_empty() {
                    continue;
                }
                let mut noms_z: Vec<String> = Vec::new();
                for id in z {
                    if let Some(n) = zones.get(id) {
                        if !noms_z.contains(n) {
                            noms_z.push(n.clone());
                        }
                    }
                }
                let t = texte_butin(nom, &noms_z);
                if !v.contains(&t) {
                    v.push(t);
                }
            }
        }
        if !v.is_empty() {
            r.insert(*objet, v);
        }
    }
    r
}

#[tauri::command]
pub async fn details_objets(etat: State<'_, Etat>, ids: Vec<i64>) -> Result<Vec<DetailObjet>, String> {
    let ids = dofusdb::sans_doublons(ids.into_iter().filter(|i| *i > 0));
    let manquants: Vec<i64> = {
        let c = cache().lock().unwrap();
        ids.iter().copied().filter(|i| !c.contains_key(i)).collect()
    };
    if !manquants.is_empty() {
        let client = &etat.http;
        let caches = &etat.dofusdb;
        let (objets, recs) = tokio::join!(
            dofusdb::par_ids(client, "/items", &manquants, &["id", "name", "level", "img", "iconId", "dropMonsterIds"]),
            recettes(client, &manquants),
        );
        let objets = objets?;
        // Ingrédients : leurs noms, qui les lâche, et s'ils se fabriquent eux aussi.
        let ingredients: Vec<i64> =
            dofusdb::sans_doublons(recs.values().flat_map(|(_, _, ing)| ing.iter().map(|(i, _)| *i)));
        let metiers: Vec<i64> = dofusdb::sans_doublons(recs.values().filter_map(|(m, _, _)| *m));
        let (objets_ing, sous_recettes, noms_metiers) = tokio::join!(
            async {
                if ingredients.is_empty() {
                    Ok(Vec::new())
                } else {
                    dofusdb::par_ids(client, "/items", &ingredients, &["id", "name", "dropMonsterIds"]).await
                }
            },
            recettes(client, &ingredients),
            dofusdb::noms(client, caches, "job", &metiers),
        );
        let objets_ing = objets_ing.unwrap_or_default();
        let noms_metiers = noms_metiers.unwrap_or_default();
        let noms_en: HashMap<i64,String> = objets_ing.iter().filter_map(|v| Some((entier(&v["id"])?, dofusdb::anglais(&v["name"])?))).collect();
        let noms_ing: HashMap<i64, String> =
            objets_ing.iter().filter_map(|v| Some((entier(&v["id"])?, nom_fr(v)))).filter(|(_, n)| !n.is_empty()).collect();
        // Qui lâche quoi : objets sans recette + ingrédients sans recette.
        let mut lachers: HashMap<i64, Vec<i64>> = HashMap::new();
        for v in objets.iter().chain(objets_ing.iter()) {
            let Some(id) = entier(&v["id"]) else { continue };
            if recs.contains_key(&id) || sous_recettes.contains_key(&id) {
                continue;
            }
            let ms = liste_entiers(&v["dropMonsterIds"]);
            if !ms.is_empty() {
                lachers.insert(id, ms);
            }
        }
        let butins = butins_avec_zones(client, caches, &lachers).await;

        let mut c = cache().lock().unwrap();
        // Les ingrédients sans recette sont des objets complets eux aussi (on peut les déplier).
        for v in &objets_ing {
            let Some(id) = entier(&v["id"]) else { continue };
            if sous_recettes.contains_key(&id) || c.contains_key(&id) {
                continue;
            }
            c.insert(
                id,
                DetailObjet { id, nom: nom_fr(v), nom_en:dofusdb::anglais(&v["name"]), niveau: None, image: None, recette: None, butins: butins.get(&id).cloned().unwrap_or_default() },
            );
        }
        for v in &objets {
            let Some(id) = entier(&v["id"]) else { continue };
            let recette = recs.get(&id).map(|(metier, niveau, ing)| Recette {
                metier: metier.and_then(|m| noms_metiers.get(&m).cloned()),
                niveau: *niveau,
                ingredients: ing
                    .iter()
                    .map(|(i, q)| Ingredient {
                        nom_en:noms_en.get(i).cloned(),
                        id: *i,
                        nom: noms_ing.get(i).cloned().unwrap_or_else(|| format!("Objet {i}")),
                        quantite: *q,
                        craftable: sous_recettes.contains_key(i),
                        butins: butins.get(i).cloned().unwrap_or_default(),
                    })
                    .collect(),
            });
            let d = DetailObjet {
                nom_en:dofusdb::anglais(&v["name"]),
                id,
                nom: nom_fr(v),
                niveau: entier(&v["level"]).filter(|n| *n > 0),
                image: image_de(v),
                recette,
                butins: butins.get(&id).cloned().unwrap_or_default(),
            };
            c.insert(id, d);
        }
    }
    let c = cache().lock().unwrap();
    Ok(ids.iter().filter_map(|i| c.get(i).cloned()).collect())
}

// ---------- Aide d'un objectif : ce que dit le PNJ, objets qu'il cite ----------

#[derive(Serialize, Clone, Debug, PartialEq, Default)]
pub struct ObjetCite {
    pub id: i64,
    /// 0 : quantité inconnue.
    pub quantite: i64,
}

#[derive(Serialize, Clone, Debug, PartialEq, Default)]
pub struct AideObjectif {
    /// Ce que dit le PNJ à cette étape (l'explication que le jeu donne en dialogue).
    pub pnj: Option<String>,
    pub pnj_en: Option<String>,
    /// Objets cités dans l'objectif ou le dialogue sans être listés par le jeu
    /// (ex. « récupérer 5 de ces pépites » → Pépite aurifère × 5).
    pub objets: Vec<ObjetCite>,
}

/// Mots sans importance pour reconnaître un objet.
const MOTS_VIDES: &[&str] = &[
    "un", "une", "des", "les", "le", "la", "l", "d", "de", "du", "ces", "ce", "cet", "cette", "mes", "tes", "ses", "nos",
    "vos", "leurs", "leur", "mon", "ton", "son", "ma", "ta", "sa", "en", "et", "ou", "a", "au", "aux", "x", "quelques",
    "plusieurs", "autres", "autre", "petit", "petite", "petits", "petites", "grand", "grande", "beau", "belle", "bon",
    "bonne", "bons", "bonnes", "gros", "grosse", "nouveau", "nouvelle", "vrai", "vraie", "joli", "jolie", "precieux",
    "precieuse", "dernier", "derniere", "premier", "premiere",
];

/// Mots qui ne désignent jamais un objet à ramasser.
const PAS_DES_OBJETS: &[&str] = &[
    "kamas", "kama", "fois", "minute", "heure", "jour", "semaine", "an", "annee", "seconde", "tour", "personne", "gens",
    "monstre", "ennemi", "combat", "pas", "metre", "case", "carte", "quete", "etape", "aventurier", "ami", "compagnon",
    "objet", "chose", "truc", "endroit", "zone", "minutes", "heures", "jours", "points", "point", "niveau", "fond",
];

/// Après un verbe, une préposition veut dire « pas d'objet » (« fondre dans un moule »).
const PREPOSITIONS: &[&str] = &[
    "dans", "pour", "avec", "sur", "sous", "chez", "vers", "par", "contre", "entre", "sans", "qui", "que", "dont", "quoi",
    "comment", "pourquoi", "quand", "votre", "notre", "tout", "tous", "toutes", "toute", "rien", "moins", "plus", "tres",
    "bien", "encore", "aussi", "deja", "ici", "avant", "apres", "puis", "vous", "nous", "elle", "elles", "ils", "lui",
];

/// Verbes après lesquels vient l'objet demandé (« Fabriquer une gaufren or »).
const VERBES_OBJET: &[&str] = &[
    "fabriquer", "preparer", "confectionner", "forger", "cuisiner", "concocter", "recuperer", "recolter", "ramasser",
    "obtenir", "collecter", "rapporter", "apporter", "ramener", "trouver", "acheter", "chercher", "voler", "rassembler",
    "reunir", "cueillir", "pecher", "miner", "fondre",
];

/// Mots d'un texte, en minuscules sans accents (« l'or » → « l », « or »).
pub fn mots(texte: &str) -> Vec<String> {
    dofusdb::sans_accents(texte)
        .split(|c: char| !c.is_alphanumeric())
        .filter(|m| !m.is_empty())
        .map(str::to_string)
        .collect()
}

/// Singulier approximatif (« pepites » → « pepite », « yeux » reste « yeux »).
pub fn singulier(m: &str) -> String {
    if m.chars().count() > 4 && (m.ends_with('s') || m.ends_with('x')) && !m.ends_with("ss") {
        m[..m.len() - 1].to_string()
    } else {
        m.to_string()
    }
}

fn mot_utile(m: &str) -> bool {
    m.chars().count() >= 3
        && !m.chars().all(|c| c.is_ascii_digit())
        && !MOTS_VIDES.contains(&m)
        && !PREPOSITIONS.contains(&m)
        && !PAS_DES_OBJETS.contains(&singulier(m).as_str())
}

/// Mot principal d'un nom d'objet, au singulier (« Pépite aurifère » → « pepite »).
pub fn mot_principal(nom: &str) -> Option<String> {
    mots(nom).into_iter().find(|m| mot_utile(m)).map(|m| singulier(&m))
}

/// Ce qu'il faut chercher dans un texte : (mot principal au singulier, quantité ou 0).
/// - après un verbe comme « fabriquer », « récupérer » ;
/// - après un nombre : « 5 de ces pépites », « 10 plumes ».
pub fn noms_cherches(texte: &str) -> Vec<(String, i64)> {
    let m = mots(texte);
    let mut v: Vec<(String, i64)> = Vec::new();
    let ajouter = |mot: &str, q: i64, v: &mut Vec<(String, i64)>| {
        let s = singulier(mot);
        match v.iter_mut().find(|(x, _)| *x == s) {
            Some(x) => {
                if x.1 == 0 {
                    x.1 = q;
                }
            }
            None => v.push((s, q)),
        }
    };
    for i in 0..m.len() {
        let nombre = m[i].parse::<i64>().ok().filter(|n| (1..=999).contains(n));
        let verbe = VERBES_OBJET.contains(&m[i].as_str());
        if nombre.is_none() && !verbe {
            continue;
        }
        // Quantité éventuelle juste après le verbe (« récupérer 5 pépites »).
        let mut q = nombre.unwrap_or(0);
        let mut j = i + 1;
        let mut sautes = 0;
        while j < m.len() && sautes < 4 {
            if let Ok(n) = m[j].parse::<i64>() {
                if (1..=999).contains(&n) && q == 0 {
                    q = n;
                }
                j += 1;
                sautes += 1;
                continue;
            }
            // On ne saute que les articles (« 5 de ces pépites ») ; tout autre mot arrête.
            if !MOTS_VIDES.contains(&m[j].as_str()) {
                break;
            }
            j += 1;
            sautes += 1;
        }
        if j < m.len() && mot_utile(&m[j]) && !VERBES_OBJET.contains(&m[j].as_str()) && !PREPOSITIONS.contains(&m[j].as_str()) {
            ajouter(&m[j], q, &mut v);
        }
    }
    v
}

/// Note d'un objet candidat pour un mot cherché (plus c'est haut, plus c'est lui).
/// `zones_quete` : sous-zones de la quête ; `niveau` : niveau de la quête.
pub fn note_candidat(objet: &Value, textes_norm: &str, zones_quete: &[i64], niveau: i64) -> i64 {
    let nom = dofusdb::normaliser(&nom_fr(objet));
    let mut n = 0;
    // Nom complet écrit dans le texte (« gaufren or ») : c'est lui.
    if !nom.is_empty() && format!(" {} ", textes_norm).contains(&format!(" {nom} ")) {
        n += 100;
    }
    // Lâché là où se passe la quête.
    if liste_entiers(&objet["dropSubAreaIds"]).iter().any(|z| zones_quete.contains(z)) {
        n += 50;
    }
    // Les objets de quête ne s'échangent pas.
    if objet["exchangeable"].as_bool() == Some(false) {
        n += 10;
    }
    if !liste_entiers(&objet["dropMonsterIds"]).is_empty() || objet["hasRecipe"].as_bool() == Some(true) {
        n += 5;
    }
    if let Some(l) = entier(&objet["level"]) {
        if niveau > 0 && l > 0 {
            n -= (l - niveau).abs() / 20;
        }
    }
    n
}

/// Parmi des objets candidats, ceux dont le mot principal est `mot`, le mieux noté d'abord.
pub fn meilleur_candidat<'a>(candidats: &'a [Value], mot: &str, textes_norm: &str, zones: &[i64], niveau: i64) -> Option<&'a Value> {
    candidats
        .iter()
        .filter(|v| mot_principal(&nom_fr(v)).as_deref() == Some(mot))
        .max_by_key(|v| note_candidat(v, textes_norm, zones, niveau))
}

/// Texte d'un message de PNJ, nettoyé (balises éventuelles retirées).
pub fn texte_pnj(v: &Value) -> Option<String> {
    nettoyer_message(&dofusdb::texte_fr(&v["message"]))
}

fn nettoyer_message(brut: &str) -> Option<String> {
    let mut t = String::with_capacity(brut.len());
    let mut dans_balise = false;
    for c in brut.chars() {
        match c {
            '<' => dans_balise = true,
            '>' if dans_balise => dans_balise = false,
            _ if !dans_balise => t.push(c),
            _ => {}
        }
    }
    let t = t.split_whitespace().collect::<Vec<_>>().join(" ");
    (!t.is_empty()).then_some(t)
}

const CHAMPS_CANDIDATS: [&str; 7] = ["id", "name", "level", "exchangeable", "dropMonsterIds", "dropSubAreaIds", "hasRecipe"];

fn cache_aides() -> &'static Mutex<HashMap<String, AideObjectif>> {
    static C: OnceLock<Mutex<HashMap<String, AideObjectif>>> = OnceLock::new();
    C.get_or_init(|| Mutex::new(HashMap::new()))
}

/// Ce que dit le PNJ de l'objectif, et les objets cités dans l'objectif ou le dialogue
/// que le jeu ne liste pas (fabriquer un objet de quête, ramasser 5 pépites…).
#[tauri::command]
pub async fn aide_objectif(
    etat: State<'_, Etat>,
    texte: String,
    dialogue: Option<i64>,
    sous_zones: Vec<i64>,
    niveau: i64,
    deja: Vec<i64>,
) -> Result<AideObjectif, String> {
    let cle = format!("{texte}|{dialogue:?}|{sous_zones:?}|{niveau}|{deja:?}");
    if let Some(a) = cache_aides().lock().unwrap().get(&cle) {
        return Ok(a.clone());
    }
    let client = &etat.http;
    let mut aide = AideObjectif::default();
    if let Some(d) = dialogue.filter(|d| *d > 0) {
        if let Ok((data, _)) = liste(client, "/npc-messages", &[p("id", d), p("$limit", 1)]).await {
            aide.pnj = data.first().and_then(texte_pnj);
            aide.pnj_en = data.first().and_then(|v| dofusdb::anglais(&v["message"])).as_deref().and_then(nettoyer_message);
        }
    }
    let tout = format!("{texte} . {}", aide.pnj.clone().unwrap_or_default());
    let textes_norm = mots(&tout).join(" ");
    let cherches = noms_cherches(&tout);
    let mots_texte: Vec<String> = mots(&tout).iter().filter(|m| mot_utile(m)).map(|m| singulier(m)).collect();

    // 1. Objets lâchés là où se passe la quête et dont le nom est cité.
    let zones: Vec<i64> = sous_zones.iter().copied().filter(|z| *z > 0).take(10).collect();
    let mut locaux: Vec<Value> = Vec::new();
    if !zones.is_empty() {
        let mut params: Params = Vec::new();
        for (i, z) in zones.iter().enumerate() {
            params.push((format!("dropSubAreaIds[$in][{i}]"), z.to_string()));
        }
        dofusdb::choisir_champs(&mut params, &CHAMPS_CANDIDATS);
        locaux = dofusdb::toutes_les_pages(client, "/items", &params, 300).await.unwrap_or_default();
    }
    let mut trouves: Vec<ObjetCite> = Vec::new();
    let mut mots_faits: Vec<String> = Vec::new();
    let garder = |id: i64, q: i64, trouves: &mut Vec<ObjetCite>| {
        if id > 0 && !deja.contains(&id) && !trouves.iter().any(|o| o.id == id) {
            trouves.push(ObjetCite { id, quantite: q });
        }
    };
    let mut mots_locaux: Vec<String> = Vec::new();
    for v in &locaux {
        if let Some(m) = mot_principal(&nom_fr(v)) {
            if mots_texte.contains(&m) && !mots_locaux.contains(&m) {
                mots_locaux.push(m);
            }
        }
    }
    for m in &mots_locaux {
        if let Some(v) = meilleur_candidat(&locaux, m, &textes_norm, &zones, niveau) {
            let q = cherches.iter().find(|(x, _)| x == m).map(|(_, q)| *q).unwrap_or(0);
            garder(entier(&v["id"]).unwrap_or(0), q, &mut trouves);
            mots_faits.push(m.clone());
        }
    }

    // 2. Objets demandés ailleurs (« Fabriquer une gaufren or », « 10 plumes ») : recherche par nom.
    let restants: Vec<(String, i64)> = cherches.into_iter().filter(|(m, _)| !mots_faits.contains(m)).take(4).collect();
    let mut taches = tokio::task::JoinSet::new();
    for (m, q) in restants {
        let client = client.clone();
        taches.spawn(async move {
            let mut params: Params =
                vec![p("slug.fr[$regex]", format!("^{}", dofusdb::echapper_regex(&m))), p("$limit", 30)];
            dofusdb::choisir_champs(&mut params, &CHAMPS_CANDIDATS);
            (m, q, liste(&client, "/items", &params).await.map(|(d, _)| d).unwrap_or_default())
        });
    }
    let mut resultats = Vec::new();
    while let Some(r) = taches.join_next().await {
        if let Ok(x) = r {
            resultats.push(x);
        }
    }
    // Garder l'ordre du texte.
    resultats.sort_by_key(|(m, _, _)| textes_norm.find(m.as_str()).unwrap_or(usize::MAX));
    for (m, q, candidats) in &resultats {
        if let Some(v) = meilleur_candidat(candidats, m, &textes_norm, &zones, niveau) {
            // Sans nom complet cité ni lien avec la zone, on n'affiche que les objets de quête
            // ou qui se ramassent/fabriquent : sinon trop de faux amis.
            let note = note_candidat(v, &textes_norm, &zones, niveau);
            if note >= 10 {
                garder(entier(&v["id"]).unwrap_or(0), *q, &mut trouves);
            }
        }
    }
    aide.objets = trouves;
    cache_aides().lock().unwrap().insert(cle, aide.clone());
    Ok(aide)
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    #[test]
    fn recette_lue() {
        let v = json!({"resultId": 8000, "jobId": 28, "resultLevel": 20,
            "ingredientIds": [289, 311, 1782], "quantities": [5, 2]});
        let (r, m, n, ing) = lire_recette(&v).unwrap();
        assert_eq!((r, m, n), (8000, Some(28), Some(20)));
        assert_eq!(ing, vec![(289, 5), (311, 2), (1782, 1)]);
    }

    #[test]
    fn recette_avec_ingredients_complets() {
        let v = json!({"resultId": 5, "ingredients": [{"id": 1}, {"id": 2}], "quantities": [3, 4]});
        assert_eq!(lire_recette(&v).unwrap().3, vec![(1, 3), (2, 4)]);
        assert!(lire_recette(&json!({"resultId": 5})).is_none());
    }

    #[test]
    fn mots_et_singulier() {
        assert_eq!(mots("L'Œil du Phozami, 5 pépites !"), vec!["l", "oeil", "du", "phozami", "5", "pepites"]);
        assert_eq!(singulier("pepites"), "pepite");
        assert_eq!(singulier("yeux"), "yeux");
        assert_eq!(singulier("or"), "or");
        assert_eq!(mot_principal("Pépite aurifère").as_deref(), Some("pepite"));
        assert_eq!(mot_principal("Œil du Phozami agressif").as_deref(), Some("oeil"));
    }

    #[test]
    fn noms_cherches_dans_le_dialogue() {
        // Exemple réel : « Maudite générosité », objectif 8524 + dialogue 17712.
        let t = "Fabriquer une gaufren or . Vous allez récupérer 5 de ces pépites, les faire fondre dans un moule à gaufre";
        let v = noms_cherches(t);
        assert!(v.contains(&("gaufren".to_string(), 0)), "{v:?}");
        assert!(v.contains(&("pepite".to_string(), 5)), "{v:?}");
        // Les kamas ou les minutes ne sont pas des objets à ramasser.
        assert!(noms_cherches("Payer 500 kamas et attendre 10 minutes").is_empty());
        assert_eq!(noms_cherches("Rapporter 10 plumes de Tofu"), vec![("plume".to_string(), 10)]);
    }

    #[test]
    fn choix_du_bon_objet() {
        // Recherche « pepite » sur DofusDB : la pépite de la quête est celle lâchée dans la zone.
        let candidats = vec![
            json!({"id": 14635, "name": {"fr": "Pépite"}, "level": 1, "exchangeable": true, "dropMonsterIds": []}),
            json!({"id": 15331, "name": {"fr": "Pépite aurifère"}, "level": 150, "exchangeable": false,
                   "dropMonsterIds": [3651], "dropSubAreaIds": [821, 824]}),
            json!({"id": 15376, "name": {"fr": "Pépite dorée"}, "level": 200, "exchangeable": false, "dropMonsterIds": []}),
            json!({"id": 11522, "name": {"fr": "Fragment de pépite de Sakaï"}, "level": 185, "dropMonsterIds": [1]}),
        ];
        let texte = mots("récupérer 5 de ces pépites").join(" ");
        let v = meilleur_candidat(&candidats, "pepite", &texte, &[821], 150).unwrap();
        assert_eq!(entier(&v["id"]), Some(15331));
        // Nom complet écrit dans l'objectif : c'est lui, même sans zone.
        let gaufres = vec![
            json!({"id": 15315, "name": {"fr": "Gaufren Or"}, "level": 150, "exchangeable": false}),
            json!({"id": 99, "name": {"fr": "Gaufren Argent"}, "level": 150, "exchangeable": false}),
        ];
        let texte = mots("Fabriquer une gaufren or").join(" ");
        let v = meilleur_candidat(&gaufres, "gaufren", &texte, &[], 150).unwrap();
        assert_eq!(entier(&v["id"]), Some(15315));
    }

    #[test]
    fn dialogue_nettoye_et_butins() {
        let v = json!({"message": {"fr": "Bonjour <b>aventurier</b>,\n  va voir   les Phorreurs."}});
        assert_eq!(texte_pnj(&v).as_deref(), Some("Bonjour aventurier, va voir les Phorreurs."));
        assert_eq!(nettoyer_message("<b>Hello</b>   there!").as_deref(), Some("Hello there!"));
        assert!(texte_pnj(&json!({"message": {"fr": "  "}})).is_none());
        assert_eq!(texte_butin("Phossile", &["Mine".into()]), "Phossile (Mine)");
        assert_eq!(texte_butin("Tofu", &["A".into(), "B".into(), "C".into()]), "Tofu (A, B +1)");
        assert_eq!(texte_butin("Tofu", &[]), "Tofu");
    }

    #[test]
    fn image() {
        assert_eq!(image_de(&json!({"img": "https://api.dofusdb.fr/img/items/1.png"})).as_deref(), Some("https://api.dofusdb.fr/img/items/1.png"));
        assert!(image_de(&json!({"iconId": 42})).unwrap().ends_with("/img/items/42.png"));
        assert!(image_de(&json!({"img": "javascript:alert(1)"})).is_none());
    }
}
