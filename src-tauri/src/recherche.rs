//! Recherche rapide (Ctrl+Espace) : une petite barre flottante façon Spotlight.
//!
//! On tape un monstre, un donjon, un PNJ, une zone ou un Dofus ; Kompagnon cherche
//! d'abord dans ce qu'il connaît déjà (liste des Dofus, coordonnées tapées à la main),
//! puis dans DofusDB (données officielles du jeu). Entrée copie le /travel dans le
//! presse-papier ; c'est le joueur qui le colle dans le chat du jeu.
//!
//! Rien n'est lu dans le jeu et rien ne lui est envoyé : la barre se ferme et la fenêtre
//! Dofus d'avant repasse devant, comme un Alt+Tab.

use crate::dofusdb::{self, choisir_champs, entier, liste, liste_entiers, nom_fr, normaliser, p, Params};
use crate::Etat;
use serde::Serialize;
use serde_json::Value;
use std::collections::HashMap;
use std::sync::Mutex;
use tauri::State;

/// Un résultat de recherche, tel qu'affiché dans la barre.
#[derive(Serialize, Clone, Debug, PartialEq)]
pub struct Resultat {
    /// donjon, monstre, zone, pnj, dofus, carte, quete (ouvre le guide) ou objet (nom copié).
    pub genre: String,
    pub nom: String,
    /// Petite ligne d'aide : niveau, zone…
    pub detail: String,
    pub x: Option<i64>,
    pub y: Option<i64>,
    /// « local » (connu de Kompagnon) ou « dofusdb ».
    pub source: String,
    /// Pour trouver la position plus tard : « zone:123 », « donjon:46 »… Vide si la position est déjà là.
    pub cle: String,
    /// Monstre : les zones où il vit, à choisir quand il y en a plusieurs.
    pub zones: Vec<(i64, String)>,
    /// Quête ou objet : son id DofusDB (0 sinon).
    pub id: i64,
}

impl Resultat {
    fn nouveau(genre: &str, nom: String, detail: String, source: &str) -> Self {
        Resultat {
            genre: genre.into(),
            nom,
            detail,
            x: None,
            y: None,
            source: source.into(),
            cle: String::new(),
            zones: Vec::new(),
            id: 0,
        }
    }
}

// ---------- Ce qui se calcule sans réseau ----------

/// « -2,-3 », « -2 -3 », « [−2, −3] », « /travel -2,-3 » → (-2, -3).
pub fn lire_coordonnees(texte: &str) -> Option<(i64, i64)> {
    let t = texte.trim().trim_start_matches("/travel").trim();
    let t: String = t
        .chars()
        .map(|c| match c {
            '−' | '–' => '-',
            '[' | ']' | '(' | ')' | ';' | ',' => ' ',
            c => c,
        })
        .collect();
    let morceaux: Vec<&str> = t.split_whitespace().collect();
    if morceaux.len() != 2 {
        return None;
    }
    let x: i64 = morceaux[0].parse().ok()?;
    let y: i64 = morceaux[1].parse().ok()?;
    if x.abs() > 200 || y.abs() > 200 {
        return None;
    }
    Some((x, y))
}

/// Rang d'un nom pour un texte cherché (plus petit = mieux) ; None s'il ne correspond pas.
pub fn rang(nom: &str, cherche: &str) -> Option<u8> {
    let n = normaliser(nom);
    let c = normaliser(cherche);
    if c.is_empty() {
        return None;
    }
    if n == c {
        Some(0)
    } else if n.starts_with(&c) {
        Some(1)
    } else if n.split(|ch: char| !ch.is_alphanumeric()).any(|mot| mot.starts_with(&c)) {
        Some(2)
    } else if n.contains(&c) {
        Some(3)
    } else {
        // Plusieurs mots tapés dans le désordre : « kaliptus dofus ».
        let mots: Vec<&str> = c.split_whitespace().collect();
        if mots.len() > 1 && mots.iter().all(|m| n.contains(m)) {
            Some(4)
        } else {
            None
        }
    }
}

/// Recherche instantanée dans ce que Kompagnon connaît déjà.
pub fn chercher_local(texte: &str) -> Vec<Resultat> {
    let mut r = Vec::new();
    if let Some((x, y)) = lire_coordonnees(texte) {
        let mut c = Resultat::nouveau("carte", format!("Carte [{x},{y}]"), "Coordonnées tapées".into(), "local");
        c.x = Some(x);
        c.y = Some(y);
        r.push(c);
        return r;
    }
    let mut dofus: Vec<(u8, Resultat)> = Vec::new();
    for f in crate::dofus::fiches() {
        let Some(rg) = rang(&f.nom, texte) else { continue };
        let mut detail = format!("Niv. {} · {}", f.niveau, f.zone);
        let mut res = Resultat::nouveau("dofus", f.nom.clone(), String::new(), "local");
        if let Some(d) = f.donjon {
            detail.push_str(" · donjon");
            res.cle = format!("donjon:{d}");
        }
        res.detail = detail;
        dofus.push((rg, res));
    }
    dofus.sort_by(|a, b| a.0.cmp(&b.0).then_with(|| a.1.nom.cmp(&b.1.nom)));
    r.extend(dofus.into_iter().take(5).map(|(_, x)| x));
    r
}

/// Le « centre » d'une zone : parmi ses cartes, celle qui est la plus proche de toutes
/// les autres (une vraie carte de la zone, jamais un point dans le vide).
pub fn carte_centrale(cartes: &[(i64, i64)]) -> Option<(i64, i64)> {
    cartes
        .iter()
        .min_by_key(|(x, y)| {
            let somme: i64 = cartes.iter().map(|(a, b)| (a - x).abs() + (b - y).abs()).sum();
            (somme, *x, *y)
        })
        .copied()
}

/// Cartes d'un PNJ si DofusDB les donne (champ « positions », « mapIds » ou « mapId »).
pub fn cartes_du_pnj(v: &Value) -> Vec<i64> {
    let mut ids = Vec::new();
    if let Some(a) = v["positions"].as_array() {
        for e in a {
            if let Some(i) = entier(e).or_else(|| entier(&e["mapId"])) {
                ids.push(i);
            }
        }
    }
    ids.extend(liste_entiers(&v["mapIds"]));
    ids.extend(entier(&v["mapId"]));
    ids.retain(|i| *i > 0);
    dofusdb::sans_doublons(ids)
}

// ---------- DofusDB ----------

/// Éléments d'une liste DofusDB dont le nom contient le texte (sans tenir compte des accents
/// grâce au « slug » ; sinon recherche sur le nom).
pub async fn par_nom(etat: &Etat, chemin: &str, texte: &str, champs: &[&str], limite: usize) -> Vec<Value> {
    let cle = normaliser(texte);
    let mut params: Params = vec![p("slug.fr[$regex]", dofusdb::echapper_regex(&cle)), p("$limit", limite)];
    choisir_champs(&mut params, champs);
    if let Ok((data, _)) = liste(&etat.http, chemin, &params).await {
        if !data.is_empty() {
            return data;
        }
    }
    let mut params: Params = vec![
        p("name.fr[$regex]", dofusdb::echapper_regex(texte.trim())),
        p("name.fr[$options]", "i"),
        p("$limit", limite),
    ];
    choisir_champs(&mut params, champs);
    liste(&etat.http, chemin, &params).await.map(|(d, _)| d).unwrap_or_default()
}

fn trier(mut v: Vec<Resultat>, texte: &str, max: usize) -> Vec<Resultat> {
    v.retain(|r| !r.nom.is_empty());
    v.sort_by_key(|r| (rang(&r.nom, texte).unwrap_or(9), r.nom.chars().count()));
    v.truncate(max);
    v
}

async fn donjons(etat: &Etat, texte: &str) -> Vec<Resultat> {
    let data = par_nom(etat, "/dungeons", texte, &["id", "name", "optimalPlayerLevel", "entranceMapId"], 12).await;
    let entrees: Vec<i64> = data.iter().filter_map(|d| entier(&d["entranceMapId"])).collect();
    let cartes = dofusdb::positions_cartes(&etat.http, &etat.dofusdb, &entrees).await.unwrap_or_default();
    let v = data
        .iter()
        .map(|d| {
            let niveau = entier(&d["optimalPlayerLevel"]).map(|n| format!("Niv. {n} · ")).unwrap_or_default();
            let mut r = Resultat::nouveau("donjon", nom_fr(d), format!("{niveau}entrée du donjon"), "dofusdb");
            if let Some((x, y)) = entier(&d["entranceMapId"]).and_then(|e| cartes.get(&e)) {
                r.x = Some(*x);
                r.y = Some(*y);
            }
            r
        })
        .collect();
    trier(v, texte, 5)
}

async fn zones(etat: &Etat, texte: &str) -> Vec<Resultat> {
    let data = par_nom(etat, "/subareas", texte, &["id", "name", "areaId", "level"], 12).await;
    let regions: Vec<i64> = data.iter().filter_map(|z| entier(&z["areaId"])).collect();
    let noms_regions = dofusdb::noms(&etat.http, &etat.dofusdb, "area", &regions).await.unwrap_or_default();
    let v = data
        .iter()
        .filter_map(|z| {
            let id = entier(&z["id"])?;
            let region = entier(&z["areaId"]).and_then(|a| noms_regions.get(&a)).cloned().unwrap_or_default();
            let niveau = entier(&z["level"]).filter(|n| *n > 0).map(|n| format!("Niv. {n}"));
            let detail = [Some(region).filter(|s| !s.is_empty()), niveau].into_iter().flatten().collect::<Vec<_>>().join(" · ");
            let mut r = Resultat::nouveau("zone", nom_fr(z), detail, "dofusdb");
            r.cle = format!("zone:{id}");
            Some(r)
        })
        .collect();
    trier(v, texte, 4)
}

async fn monstres(etat: &Etat, texte: &str) -> Vec<Resultat> {
    let data = par_nom(etat, "/monsters", texte, &["id", "name", "subareas", "isBoss", "isMiniBoss"], 15).await;
    // Un monstre qui ne vit nulle part (invocation, monstre de quête…) ne sert à rien ici.
    let data: Vec<&Value> = data.iter().filter(|m| !liste_entiers(&m["subareas"]).is_empty()).collect();
    let toutes: Vec<i64> = data.iter().flat_map(|m| liste_entiers(&m["subareas"])).collect();
    let noms = dofusdb::noms(&etat.http, &etat.dofusdb, "subarea", &toutes).await.unwrap_or_default();
    let v = data
        .iter()
        .map(|m| {
            let zones: Vec<(i64, String)> = liste_entiers(&m["subareas"])
                .into_iter()
                .filter_map(|z| noms.get(&z).map(|n| (z, n.clone())))
                .collect();
            let mut detail = match zones.len() {
                0 => "Zone inconnue".to_string(),
                1 => zones[0].1.clone(),
                n => format!("{} +{} zone{}", zones[0].1, n - 1, if n > 2 { "s" } else { "" }),
            };
            if m["isMiniBoss"].as_bool() == Some(true) {
                detail = format!("Archimonstre · {detail}");
            } else if m["isBoss"].as_bool() == Some(true) {
                detail = format!("Boss · {detail}");
            }
            let mut r = Resultat::nouveau("monstre", nom_fr(m), detail, "dofusdb");
            if let Some((z, _)) = zones.first() {
                r.cle = format!("zone:{z}");
            }
            r.zones = zones;
            r
        })
        .collect();
    trier(v, texte, 5)
}

async fn pnjs(etat: &Etat, texte: &str) -> Vec<Resultat> {
    // Pas de $select : selon les versions, DofusDB range les cartes d'un PNJ sous des noms différents.
    let data = par_nom(etat, "/npcs", texte, &[], 10).await;
    let mut cartes_par_pnj: Vec<Vec<i64>> = data.iter().map(cartes_du_pnj).collect();
    let toutes: Vec<i64> = cartes_par_pnj.iter().flatten().copied().collect();
    let pos = dofusdb::positions_cartes(&etat.http, &etat.dofusdb, &toutes).await.unwrap_or_default();
    let v = data
        .iter()
        .zip(cartes_par_pnj.iter_mut())
        .map(|(n, cartes)| {
            let mut r = Resultat::nouveau("pnj", nom_fr(n), String::new(), "dofusdb");
            let connues: Vec<(i64, i64)> = cartes.iter().filter_map(|c| pos.get(c).copied()).collect();
            match connues.first() {
                Some((x, y)) => {
                    r.x = Some(*x);
                    r.y = Some(*y);
                    if connues.len() > 1 {
                        r.detail = format!("{} endroits", connues.len());
                    }
                }
                None => r.detail = "position non fournie par DofusDB".into(),
            }
            r
        })
        .collect();
    trier(v, texte, 4)
}

fn cache_recherches() -> &'static Mutex<HashMap<String, Vec<Resultat>>> {
    static C: std::sync::OnceLock<Mutex<HashMap<String, Vec<Resultat>>>> = std::sync::OnceLock::new();
    C.get_or_init(|| Mutex::new(HashMap::new()))
}

/// Quêtes (recherche universelle, 0.56.6) : Entrée ouvre la quête dans le guide.
async fn quetes(etat: &Etat, texte: &str) -> Vec<Resultat> {
    let data = par_nom(etat, "/quests", texte, &["id", "name", "levelMin"], 8).await;
    let v = data
        .iter()
        .filter_map(|q| {
            let id = entier(&q["id"])?;
            let niveau = entier(&q["levelMin"]).unwrap_or(0);
            let mut r = Resultat::nouveau("quete", nom_fr(q), if niveau > 0 { format!("Niv. {niveau} · ouvrir dans le guide") } else { "Ouvrir dans le guide".into() }, "dofusdb");
            r.id = id;
            Some(r)
        })
        .collect();
    trier(v, texte, 5)
}

/// Objets (recherche universelle, 0.56.6) : Entrée copie le nom (pour l'hôtel de vente).
async fn objets(etat: &Etat, texte: &str) -> Vec<Resultat> {
    let data = par_nom(etat, "/items", texte, &["id", "name", "level"], 8).await;
    let v = data
        .iter()
        .filter_map(|o| {
            let id = entier(&o["id"])?;
            let niveau = entier(&o["level"]).unwrap_or(0);
            let mut r = Resultat::nouveau("objet", nom_fr(o), format!("Niv. {niveau} · nom copié"), "dofusdb");
            r.id = id;
            Some(r)
        })
        .collect();
    trier(v, texte, 5)
}

/// Calculateur de craft (0.59.5) : objets dont le nom contient le texte.
#[tauri::command]
pub async fn recherche_objets(etat: State<'_, Etat>, texte: String) -> Result<Vec<Resultat>, String> {
    let t = texte.trim();
    if t.chars().count() < 3 {
        return Ok(Vec::new());
    }
    Ok(objets(&etat, t).await)
}

// ---------- Commandes de la barre ----------

#[tauri::command]
pub fn recherche_locale(texte: String) -> Vec<Resultat> {
    chercher_local(&texte)
}

/// Recherche dans DofusDB : donjons, monstres, zones et PNJ en même temps.
#[tauri::command]
pub async fn recherche_dofusdb(etat: State<'_, Etat>, texte: String) -> Result<Vec<Resultat>, String> {
    let t = texte.trim();
    if t.chars().count() < 3 || lire_coordonnees(t).is_some() {
        return Ok(Vec::new());
    }
    let cle = normaliser(t);
    if let Some(r) = cache_recherches().lock().unwrap().get(&cle) {
        return Ok(r.clone());
    }
    let (d, m, z, n, q, o) = tokio::join!(donjons(&etat, t), monstres(&etat, t), zones(&etat, t), pnjs(&etat, t), quetes(&etat, t), objets(&etat, t));
    let mut tout: Vec<Resultat> = Vec::new();
    tout.extend(d);
    tout.extend(m);
    tout.extend(z);
    tout.extend(n);
    tout.extend(q);
    tout.extend(o);
    // Le meilleur nom d'abord, tous genres confondus (à rang égal : donjon, monstre, zone, PNJ,
    // quête, objet).
    tout.sort_by_key(|r| rang(&r.nom, t).unwrap_or(9));
    if tout.is_empty() {
        // Peut-être une panne réseau : on le dit au lieu de répondre « rien trouvé ».
        dofusdb::get(&etat.http, "/dungeons", &[p("$limit", 1)]).await?;
    } else {
        let mut c = cache_recherches().lock().unwrap();
        if c.len() > 300 {
            c.clear();
        }
        c.insert(cle, tout.clone());
    }
    Ok(tout)
}

/// Position d'un résultat dont on n'a que la clé : « zone:123 » (carte centrale de la zone)
/// ou « donjon:46 » (carte d'entrée).
#[tauri::command]
pub async fn position_resultat(etat: State<'_, Etat>, cle: String) -> Result<(i64, i64), String> {
    let (genre, id) = cle.split_once(':').ok_or("Résultat inconnu.")?;
    let id: i64 = id.parse().map_err(|_| "Résultat inconnu.")?;
    match genre {
        "donjon" => {
            let v = dofusdb::get(&etat.http, &format!("/dungeons/{id}"), &[]).await?;
            let entree = entier(&v["entranceMapId"]).filter(|e| *e > 0).ok_or("DofusDB ne donne pas l'entrée de ce donjon.")?;
            let c = dofusdb::positions_cartes(&etat.http, &etat.dofusdb, &[entree]).await?;
            c.get(&entree).copied().ok_or_else(|| "Position de l'entrée introuvable.".into())
        }
        "zone" => {
            // Même calcul que les marqueurs de la mini-map (même cache).
            let z = crate::carte::cartes_de_zone(&etat, id).await?;
            z.centre.ok_or_else(|| "Pas de carte connue pour cette zone.".into())
        }
        _ => Err("Résultat inconnu.".into()),
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    #[test]
    fn coordonnees_tapees() {
        assert_eq!(lire_coordonnees("-2,-3"), Some((-2, -3)));
        assert_eq!(lire_coordonnees(" [ -2 , -3 ] "), Some((-2, -3)));
        assert_eq!(lire_coordonnees("/travel 4 -18"), Some((4, -18)));
        assert_eq!(lire_coordonnees("−5;12"), Some((-5, 12)));
        assert_eq!(lire_coordonnees("tofu"), None);
        assert_eq!(lire_coordonnees("3"), None);
        assert_eq!(lire_coordonnees("1 2 3"), None);
        assert_eq!(lire_coordonnees("999 0"), None);
    }

    #[test]
    fn rangs_des_noms() {
        assert_eq!(rang("Bouftou", "bouftou"), Some(0));
        assert_eq!(rang("Bouftou Royal", "bouf"), Some(1));
        assert_eq!(rang("Chef de Guerre Bouftou", "bouf"), Some(2));
        assert_eq!(rang("Dofus Kaliptus", "liptus"), Some(3));
        assert_eq!(rang("Dofus Kaliptus", "kaliptus dofus"), Some(4));
        assert_eq!(rang("L'Éternelle Moisson", "eternelle"), Some(2));
        assert_eq!(rang("Tofu", "bouftou"), None);
    }

    #[test]
    fn recherche_locale_des_dofus() {
        let r = chercher_local("kaliptus");
        assert_eq!(r.len(), 1);
        assert_eq!(r[0].genre, "dofus");
        assert_eq!(r[0].cle, "donjon:46");
        assert!(r[0].detail.contains("Forêt des Abraknydes"));
        let r = chercher_local("-2, -3");
        assert_eq!((r[0].genre.as_str(), r[0].x, r[0].y), ("carte", Some(-2), Some(-3)));
        assert!(chercher_local("zzzz").is_empty());
    }

    #[test]
    fn carte_au_milieu_de_la_zone() {
        // Une zone en L : la carte du coin est la plus proche de toutes les autres.
        let zone = [(0, 0), (1, 0), (2, 0), (0, 1), (0, 2)];
        assert_eq!(carte_centrale(&zone), Some((0, 0)));
        assert_eq!(carte_centrale(&[(5, -3)]), Some((5, -3)));
        assert_eq!(carte_centrale(&[]), None);
        // Toujours une vraie carte de la zone, même en anneau.
        let anneau = [(0, 0), (2, 0), (0, 2), (2, 2), (1, 0), (1, 2), (0, 1), (2, 1)];
        assert!(anneau.contains(&carte_centrale(&anneau).unwrap()));
    }

    #[test]
    fn cartes_d_un_pnj() {
        assert_eq!(cartes_du_pnj(&json!({"positions": [{"mapId": 5}, {"mapId": 5}, 7]})), vec![5, 7]);
        assert_eq!(cartes_du_pnj(&json!({"mapIds": [3, 0]})), vec![3]);
        assert_eq!(cartes_du_pnj(&json!({"mapId": "12"})), vec![12]);
        assert!(cartes_du_pnj(&json!({"name": {"fr": "Bob"}})).is_empty());
    }
}
