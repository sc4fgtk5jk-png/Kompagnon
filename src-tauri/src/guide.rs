//! Guide de quêtes : recherche, étapes et objectifs, positions, prérequis, parcours
//! complet, quêtes par zone, contrôle des positions manquantes.
//!
//! Les quêtes viennent des données du jeu publiées par DofusDB (textes officiels du jeu).
//! Aucun texte de guide n'est recopié. Quand le jeu ne donne pas de carte pour un objectif,
//! on complète avec `positions_connues.json` : des positions vérifiées à la main, chacune
//! recoupée sur au moins deux sources avant d'être ajoutée.

use crate::dofusdb::{self, choisir_champs, entier, liste, liste_entiers, nom_fr, normaliser, p, texte_fr, Caches, Params};
use crate::Etat;
use reqwest::Client;
use serde::Serialize;
use serde_json::Value;
use std::collections::{HashMap, HashSet};
use std::sync::{Mutex, OnceLock};
use tauri::{AppHandle, Emitter, State};

// ---------- Ce que reçoit l'interface ----------

#[derive(Serialize, Clone, Debug, PartialEq)]
pub struct ResumeQuete {
    pub id: i64,
    pub nom: String,
    pub niveau: i64,
}

#[derive(Serialize, Clone, Debug, Default, PartialEq)]
pub struct Prerequis {
    /// Niveau minimum du perso.
    pub niveau: Option<i64>,
    /// Quêtes à avoir finies.
    pub quetes: Vec<i64>,
    /// Groupes « une seule au choix parmi ».
    pub au_choix: Vec<Vec<i64>>,
}

#[derive(Serialize, Clone, Debug, Default)]
pub struct Objectif {
    pub id: i64,
    pub texte: String,
    pub x: Option<i64>,
    pub y: Option<i64>,
    /// « jeu » (position donnée par le jeu) ou « guide » (position vérifiée ajoutée par Kompagnon).
    pub origine: Option<String>,
    /// Plusieurs cartes pour un même objectif (ex. « Récupérer 4 paquetages »).
    pub positions: Vec<[i64; 2]>,
    /// Donjon où se trouve le monstre demandé.
    pub donjon: Option<String>,
    /// Indication écrite : zones du monstre, ou note vérifiée quand il n'y a pas de carte fixe.
    pub indice: Option<String>,
    /// « Finir la quête … » : la quête à ouvrir.
    pub quete_liee: Option<i64>,
    /// Objets demandés par l'objectif (à apporter, montrer, fabriquer…).
    pub objets: Vec<ObjetRequis>,
    /// Message du PNJ lié à l'objectif (souvent l'explication : quoi ramasser, sur qui…).
    pub dialogue: Option<i64>,
    /// Monde de la carte de l'objectif (1 Douze, 2 Incarnam, 13 Enutrosor…), si connu.
    pub monde: Option<i64>,
}

#[derive(Serialize, Clone, Debug, Default, PartialEq)]
pub struct ObjetRequis {
    pub id: i64,
    /// 0 : quantité inconnue (le jeu ne la donne pas clairement).
    pub quantite: i64,
}

#[derive(Serialize, Clone, Debug)]
pub struct Etape {
    pub id: i64,
    pub nom: String,
    pub description: String,
    pub objectifs: Vec<Objectif>,
}

#[derive(Serialize, Clone, Debug)]
pub struct Quete {
    pub id: i64,
    pub nom: String,
    pub niveau: i64,
    pub etapes: Vec<Etape>,
    pub prerequis: Prerequis,
    /// Objets à avoir sur soi : [identifiant, quantité].
    pub objets: Vec<(i64, i64)>,
    /// Sous-zones où se passe la quête (cartes des objectifs) : sert à reconnaître
    /// les objets de quête qu'on y ramasse.
    pub sous_zones: Vec<i64>,
}

#[derive(Serialize, Clone, Debug)]
pub struct EtapeParcours {
    pub id: i64,
    pub nom: String,
    pub niveau: i64,
    /// > 1 : cette quête est une possibilité parmi N (une seule suffit).
    pub au_choix_parmi: usize,
}

#[derive(Serialize, Clone, Debug)]
pub struct Categorie {
    pub id: i64,
    pub nom: String,
    pub quetes: Vec<i64>,
}

#[derive(Serialize, Clone, Debug, Default)]
pub struct Incomplete {
    pub id: i64,
    pub nom: String,
    pub niveau: i64,
    pub objectifs: usize,
    pub sans_position: Vec<i64>,
}

#[derive(Serialize, Clone, Debug, Default)]
pub struct Bilan {
    pub quetes: usize,
    pub objectifs: usize,
    pub avec_position: usize,
    pub monstres_avec_zone: usize,
    pub incompletes: Vec<Incomplete>,
}

// ---------- Conditions de départ (startCriterion) ----------

/// Arbre d'une condition du jeu : « PL>39&(Qf=272|Qf=273) ».
#[derive(Debug, Clone, PartialEq)]
enum Critere {
    Atome(String),
    Et(Vec<Critere>),
    Ou(Vec<Critere>),
}

struct Lecteur<'a> {
    c: Vec<char>,
    i: usize,
    _t: std::marker::PhantomData<&'a ()>,
}

impl Lecteur<'_> {
    fn ou(&mut self) -> Critere {
        let mut v = vec![self.et()];
        while self.i < self.c.len() && self.c[self.i] == '|' {
            self.i += 1;
            v.push(self.et());
        }
        if v.len() == 1 {
            v.pop().unwrap()
        } else {
            Critere::Ou(v)
        }
    }
    fn et(&mut self) -> Critere {
        let mut v = vec![self.facteur()];
        while self.i < self.c.len() && self.c[self.i] == '&' {
            self.i += 1;
            v.push(self.facteur());
        }
        if v.len() == 1 {
            v.pop().unwrap()
        } else {
            Critere::Et(v)
        }
    }
    fn facteur(&mut self) -> Critere {
        if self.i < self.c.len() && self.c[self.i] == '(' {
            self.i += 1;
            let dedans = self.ou();
            if self.i < self.c.len() && self.c[self.i] == ')' {
                self.i += 1;
            }
            return dedans;
        }
        let debut = self.i;
        while self.i < self.c.len() && !"&|()".contains(self.c[self.i]) {
            self.i += 1;
        }
        let atome: String = self.c[debut..self.i].iter().collect();
        if self.i == debut && self.i < self.c.len() && self.c[self.i] == ')' {
            self.i += 1; // parenthèse en trop : on l'ignore
        }
        Critere::Atome(atome.trim().to_string())
    }
}

fn analyser_critere(texte: &str) -> Critere {
    let mut l = Lecteur { c: texte.chars().collect(), i: 0, _t: std::marker::PhantomData };
    let mut v = vec![l.ou()];
    // Reste éventuel (condition mal formée) : on le lit aussi.
    while l.i < l.c.len() {
        l.i += 1;
        v.push(l.ou());
    }
    if v.len() == 1 {
        v.pop().unwrap()
    } else {
        Critere::Et(v)
    }
}

fn quete_finie(atome: &str) -> Option<i64> {
    let reste = atome.trim().strip_prefix("Qf=")?;
    let chiffres: String = reste.chars().take_while(|c| c.is_ascii_digit()).collect();
    chiffres.parse().ok()
}

fn niveau_minimum(atome: &str) -> Option<i64> {
    let a = atome.trim();
    if let Some(n) = a.strip_prefix("PL>=") {
        return n.trim().parse().ok();
    }
    if let Some(n) = a.strip_prefix("PL>") {
        return n.trim().parse::<i64>().ok().map(|n| n + 1);
    }
    if let Some(n) = a.strip_prefix("PL=") {
        return n.trim().parse().ok();
    }
    None
}

/// Ce qu'il faut avant de commencer une quête, d'après sa condition de départ.
pub fn prerequis_depuis_critere(critere: &str) -> Prerequis {
    let mut p = Prerequis::default();
    if critere.trim().is_empty() {
        return p;
    }
    let mut a_lire = vec![analyser_critere(critere)];
    while let Some(c) = a_lire.pop() {
        match c {
            Critere::Et(v) => a_lire.extend(v.into_iter().rev()),
            Critere::Atome(a) => {
                if let Some(id) = quete_finie(&a) {
                    if !p.quetes.contains(&id) {
                        p.quetes.push(id);
                    }
                } else if let Some(n) = niveau_minimum(&a) {
                    p.niveau = Some(p.niveau.map_or(n, |m| m.max(n)));
                }
            }
            Critere::Ou(v) => {
                // Seuls les groupes faits uniquement de « quête finie » nous intéressent.
                let ids: Option<Vec<i64>> = v
                    .iter()
                    .map(|x| match x {
                        Critere::Atome(a) => quete_finie(a),
                        _ => None,
                    })
                    .collect();
                if let Some(mut ids) = ids {
                    ids.dedup();
                    match ids.len() {
                        0 => {}
                        1 => {
                            if !p.quetes.contains(&ids[0]) {
                                p.quetes.push(ids[0])
                            }
                        }
                        _ => p.au_choix.push(ids),
                    }
                }
            }
        }
    }
    p
}

// ---------- Éléments cités dans les textes : {npc,123}, {monster,45}… ----------

/// Repère les éléments cités dans un texte du jeu.
pub fn elements_cites(texte: &str) -> Vec<(String, i64)> {
    let mut v = Vec::new();
    remplacer_elements(texte, |genre, id| {
        v.push((genre.to_string(), id));
        None
    });
    v
}

/// Remplace chaque {genre,id} par ce que renvoie `nom` (ou un nom générique).
pub fn remplacer_elements(texte: &str, mut nom: impl FnMut(&str, i64) -> Option<String>) -> String {
    let mut sortie = String::with_capacity(texte.len());
    let mut reste = texte;
    while let Some(debut) = reste.find('{') {
        sortie.push_str(&reste[..debut]);
        let apres = &reste[debut + 1..];
        let Some(fin) = apres.find('}') else {
            sortie.push_str(&reste[debut..]);
            return sortie;
        };
        let dedans = &apres[..fin];
        let element = dedans.split_once(',').and_then(|(g, i)| {
            let g = g.trim();
            let id: i64 = i.trim().parse().ok()?;
            if g.is_empty() || !g.chars().all(|c| c.is_ascii_alphabetic()) {
                return None;
            }
            Some((g.to_string(), id))
        });
        match element {
            Some((genre, id)) => {
                let n = nom(&genre, id).unwrap_or_else(|| nom_generique(&genre).to_string());
                sortie.push_str(&n);
            }
            None => {
                sortie.push('{');
                sortie.push_str(dedans);
                sortie.push('}');
            }
        }
        reste = &apres[fin + 1..];
    }
    sortie.push_str(reste);
    sortie
}

fn nom_generique(genre: &str) -> &'static str {
    match genre {
        "monster" => "le monstre",
        "item" => "l'objet",
        "npc" => "le PNJ",
        "subarea" | "area" => "la zone",
        "map" => "la carte",
        "dungeon" => "le donjon",
        "quest" => "la quête",
        _ => "…",
    }
}

// ---------- Positions vérifiées à la main ----------

#[derive(Debug, Clone, Default, PartialEq)]
pub struct PositionConnue {
    pub cartes: Vec<[i64; 2]>,
    pub note: Option<String>,
}

fn carte_de(v: &Value) -> Option<[i64; 2]> {
    let a = v.as_array()?;
    if a.len() == 2 {
        Some([entier(&a[0])?, entier(&a[1])?])
    } else {
        None
    }
}

pub fn analyser_positions(texte: &str) -> HashMap<i64, PositionConnue> {
    let v: Value = serde_json::from_str(texte).unwrap_or(Value::Null);
    let mut m = HashMap::new();
    let Some(objectifs) = v["objectifs"].as_object() else { return m };
    for (cle, val) in objectifs {
        let Ok(id) = cle.trim().parse::<i64>() else { continue };
        let mut pc = PositionConnue::default();
        match val {
            Value::Array(a) => {
                if let Some(c) = carte_de(val).filter(|_| a.iter().all(Value::is_number)) {
                    pc.cartes.push(c);
                } else {
                    pc.cartes = a.iter().filter_map(carte_de).collect();
                }
            }
            Value::Object(o) => {
                if let Some(c) = o.get("cartes").and_then(Value::as_array) {
                    pc.cartes = c.iter().filter_map(carte_de).collect();
                }
                pc.note = o.get("note").and_then(Value::as_str).map(str::to_string);
            }
            _ => continue,
        }
        m.insert(id, pc);
    }
    m
}

pub fn positions_connues() -> &'static HashMap<i64, PositionConnue> {
    static POSITIONS: OnceLock<HashMap<i64, PositionConnue>> = OnceLock::new();
    POSITIONS.get_or_init(|| {
        let mut m = analyser_positions(&crate::donnees::texte("positions_connues.json", include_str!("positions_connues.json")));
        // Quêtes d'événements : gardées dans leur propre fichier, ajoutées ici pour le guide.
        m.extend(analyser_positions(&crate::evenements::positions_json().to_string()));
        m
    })
}

// ---------- Construction d'une quête ----------

/// Tout ce qu'il faut pour écrire les objectifs en clair.
#[derive(Default)]
struct Contexte {
    noms: HashMap<(String, i64), String>,
    monstres: HashMap<i64, (String, Vec<i64>)>,
    zones: HashMap<i64, String>,
    donjons: HashMap<i64, String>,
    cartes: HashMap<i64, (i64, i64)>,
    mondes: HashMap<i64, i64>,
    quetes_par_nom: HashMap<String, i64>,
}

const PREFIXE_FINIR: &str = "Finir la quête ";

fn nom_quete_a_finir(texte: &str) -> Option<String> {
    let n = texte.trim().strip_prefix(PREFIXE_FINIR)?;
    let n = n.trim().trim_end_matches('.').trim();
    if n.is_empty() {
        None
    } else {
        Some(n.to_string())
    }
}

fn texte_zones(ids: &[i64], zones: &HashMap<i64, String>) -> Option<String> {
    let mut noms: Vec<&str> = Vec::new();
    for i in ids {
        if let Some(n) = zones.get(i) {
            if !noms.contains(&n.as_str()) {
                noms.push(n);
            }
        }
    }
    if noms.is_empty() {
        return None;
    }
    let montres = noms.len().min(3);
    let mut t = format!("Se trouve : {}", noms[..montres].join(", "));
    if noms.len() > montres {
        t.push_str(&format!(" et {} autre(s)", noms.len() - montres));
    }
    Some(t)
}

fn construire_objectif(o: &Value, ctx: &Contexte) -> Objectif {
    let id = entier(&o["id"]).unwrap_or(0);
    let brut = texte_fr(&o["text"]);
    let texte = remplacer_elements(&brut, |genre, eid| {
        if genre == "map" {
            return ctx.cartes.get(&eid).map(|(x, y)| format!("[{x},{y}]"));
        }
        if genre == "monster" {
            if let Some((n, _)) = ctx.monstres.get(&eid) {
                return Some(n.clone());
            }
        }
        if genre == "dungeon" {
            if let Some(n) = ctx.donjons.get(&eid) {
                return Some(n.clone());
            }
        }
        if genre == "subarea" {
            if let Some(n) = ctx.zones.get(&eid) {
                return Some(n.clone());
            }
        }
        ctx.noms.get(&(genre.to_string(), eid)).cloned()
    });

    let mut ob = Objectif { id, texte: texte.trim().to_string(), ..Default::default() };

    // Position donnée par le jeu : coordonnées directes, ou carte de l'objectif.
    if let Some(c) = o.get("coords").filter(|c| c.is_object()) {
        if let (Some(x), Some(y)) = (entier(&c["x"]), entier(&c["y"])) {
            ob.x = Some(x);
            ob.y = Some(y);
        }
    }
    if ob.x.is_none() {
        let carte = entier(&o["mapId"]).unwrap_or(0);
        if carte > 0 {
            let pos = match (entier(&o["map"]["posX"]), entier(&o["map"]["posY"])) {
                (Some(x), Some(y)) => Some((x, y)),
                _ => ctx.cartes.get(&carte).copied(),
            };
            if let Some((x, y)) = pos {
                ob.x = Some(x);
                ob.y = Some(y);
            }
            ob.monde = entier(&o["map"]["worldMap"]).filter(|m| *m > 0).or_else(|| ctx.mondes.get(&carte).copied());
        }
    }
    if ob.x.is_some() {
        ob.origine = Some("jeu".into());
    }

    // Positions vérifiées à la main.
    let mut note = None;
    if let Some(pc) = positions_connues().get(&id) {
        if pc.cartes.len() > 1 {
            ob.positions = pc.cartes.clone();
        }
        if ob.x.is_none() {
            if let Some(c) = pc.cartes.first() {
                ob.x = Some(c[0]);
                ob.y = Some(c[1]);
                ob.origine = Some("guide".into());
            }
        }
        note = pc.note.clone();
    }

    // « Finir la quête X » : lien vers X.
    if let Some(nom) = nom_quete_a_finir(&brut) {
        ob.quete_liee = ctx.quetes_par_nom.get(&normaliser(&nom)).copied();
    }

    // Monstre à trouver : son donjon, sinon ses zones.
    let donjons = liste_entiers(&o["need"]["generated"]["dungeons"]);
    let noms_donjons: Vec<String> = donjons.iter().filter_map(|d| ctx.donjons.get(d).cloned()).collect();
    if !noms_donjons.is_empty() {
        let mut uniques: Vec<String> = Vec::new();
        for n in noms_donjons {
            if !uniques.contains(&n) {
                uniques.push(n);
            }
        }
        ob.donjon = Some(uniques.join(" ou "));
    }
    let monstre = elements_cites(&brut).into_iter().find(|(g, _)| g == "monster").map(|(_, i)| i);
    let zones = monstre.and_then(|m| ctx.monstres.get(&m)).and_then(|(_, z)| texte_zones(z, &ctx.zones));
    ob.indice = note.or(if ob.donjon.is_none() { zones } else { None });
    ob.objets = objets_de_l_objectif(o, &brut);
    ob.dialogue = entier(&o["dialogId"]).filter(|d| *d > 0);
    ob
}

/// Sous-zones des cartes des objectifs, dans l'ordre, sans doublon.
fn sous_zones_de(q: &Value) -> Vec<i64> {
    dofusdb::sans_doublons(
        etapes_triees(q)
            .into_iter()
            .flat_map(objectifs_tries)
            .filter_map(|o| entier(&o["map"]["subAreaId"]).filter(|z| *z > 0)),
    )
}

// ---------- Objets demandés par un objectif ----------

/// Nombres écrits « x5 », « x 5 » ou « 5x » dans un texte, dans l'ordre.
fn quantites_ecrites(texte: &str) -> Vec<i64> {
    let c: Vec<char> = texte.chars().collect();
    let mut v = Vec::new();
    let mut i = 0;
    while i < c.len() {
        // « x5 » / « x 5 » / « ×5 » (le x doit être seul, pas la fin d'un mot)
        if (c[i] == 'x' || c[i] == '×') && (i == 0 || !c[i - 1].is_alphanumeric()) {
            let mut j = i + 1;
            while j < c.len() && c[j] == ' ' {
                j += 1;
            }
            let debut = j;
            while j < c.len() && c[j].is_ascii_digit() {
                j += 1;
            }
            if j > debut && (j == c.len() || !c[j].is_alphabetic()) {
                if let Ok(n) = c[debut..j].iter().collect::<String>().parse() {
                    v.push(n);
                }
                i = j;
                continue;
            }
        }
        // « 5x » / « 5 x »
        if c[i].is_ascii_digit() && (i == 0 || !c[i - 1].is_alphanumeric()) {
            let debut = i;
            let mut j = i;
            while j < c.len() && c[j].is_ascii_digit() {
                j += 1;
            }
            let fin = j;
            while j < c.len() && c[j] == ' ' {
                j += 1;
            }
            if j < c.len() && (c[j] == 'x' || c[j] == '×') && (j + 1 == c.len() || !c[j + 1].is_alphanumeric()) {
                if let Ok(n) = c[debut..fin].iter().collect::<String>().parse() {
                    v.push(n);
                }
                i = j + 1;
                continue;
            }
            i = fin;
            continue;
        }
        i += 1;
    }
    v
}

/// Objets d'un objectif : listés par DofusDB (need), cités dans le texte ({item,…}),
/// ou donnés en paramètres (objectifs « apporter / montrer un objet »).
pub fn objets_de_l_objectif(o: &Value, brut: &str) -> Vec<ObjetRequis> {
    let mut v: Vec<ObjetRequis> = Vec::new();
    let ajouter = |id: i64, q: i64, v: &mut Vec<ObjetRequis>| {
        if id <= 0 {
            return;
        }
        match v.iter_mut().find(|x| x.id == id) {
            Some(x) => {
                if x.quantite == 0 {
                    x.quantite = q;
                }
            }
            None => v.push(ObjetRequis { id, quantite: q.max(0) }),
        }
    };
    for besoin in [&o["need"]["generated"], &o["need"]] {
        let ids = liste_entiers(&besoin["items"]);
        let qtes = liste_entiers(&besoin["quantities"]);
        for (i, id) in ids.iter().enumerate() {
            ajouter(*id, qtes.get(i).copied().unwrap_or(0), &mut v);
        }
    }
    let cites: Vec<i64> =
        dofusdb::sans_doublons(elements_cites(brut).into_iter().filter(|(g, _)| g == "item").map(|(_, i)| i));
    let ecrites = quantites_ecrites(brut);
    let par = &o["parameters"];
    let p1 = entier(&par["parameter1"]);
    let p2 = entier(&par["parameter2"]).filter(|n| *n > 0);
    for (i, id) in cites.iter().enumerate() {
        let q = if p1 == Some(*id) && p2.is_some() {
            p2.unwrap()
        } else if ecrites.len() == cites.len() {
            ecrites[i]
        } else {
            0
        };
        ajouter(*id, q, &mut v);
    }
    // Objectifs « montrer / apporter un objet » (types 2 et 3 du jeu) sans {item} dans le texte.
    if v.is_empty() && matches!(entier(&o["typeId"]), Some(2) | Some(3)) {
        if let Some(id) = p1 {
            ajouter(id, p2.unwrap_or(0), &mut v);
        }
    }
    v
}

/// Étapes de la quête dans l'ordre du jeu.
fn etapes_triees(q: &Value) -> Vec<&Value> {
    let mut etapes: Vec<&Value> = q["steps"].as_array().map(|a| a.iter().collect()).unwrap_or_default();
    let ordre = liste_entiers(&q["stepIds"]);
    if !ordre.is_empty() {
        etapes.sort_by_key(|e| {
            let id = entier(&e["id"]).unwrap_or(0);
            ordre.iter().position(|x| *x == id).unwrap_or(usize::MAX)
        });
    }
    etapes
}

fn objectifs_tries(e: &Value) -> Vec<&Value> {
    let mut objectifs: Vec<&Value> = e["objectives"].as_array().map(|a| a.iter().collect()).unwrap_or_default();
    let ordre = liste_entiers(&e["objectiveIds"]);
    if !ordre.is_empty() {
        objectifs.sort_by_key(|o| {
            let id = entier(&o["id"]).unwrap_or(0);
            ordre.iter().position(|x| *x == id).unwrap_or(usize::MAX)
        });
    }
    objectifs
}

/// Quêtes cherchées par leur nom exact (pour « Finir la quête … »).
async fn quetes_par_noms(client: &Client, noms: &[String]) -> HashMap<String, i64> {
    let mut m = HashMap::new();
    for lot in noms.chunks(25) {
        let mut params: Params = vec![p("$limit", 50)];
        for (i, n) in lot.iter().enumerate() {
            params.push((format!("name.fr[$in][{i}]"), n.clone()));
        }
        choisir_champs(&mut params, &["id", "name", "levelMin"]);
        if let Ok((data, _)) = liste(client, "/quests", &params).await {
            for v in data {
                if let Some(id) = entier(&v["id"]) {
                    m.entry(normaliser(&nom_fr(&v))).or_insert(id);
                }
            }
        }
    }
    m
}

async fn preparer_contexte(client: &Client, caches: &Caches, q: &Value) -> Contexte {
    let mut genres: HashMap<String, Vec<i64>> = HashMap::new();
    let mut donjons: Vec<i64> = Vec::new();
    let mut cartes: Vec<i64> = Vec::new();
    let mut a_finir: Vec<String> = Vec::new();
    for e in etapes_triees(q) {
        for o in objectifs_tries(e) {
            let brut = texte_fr(&o["text"]);
            for (g, i) in elements_cites(&brut) {
                if g == "map" {
                    cartes.push(i);
                } else if g == "dungeon" {
                    donjons.push(i);
                } else {
                    genres.entry(g).or_default().push(i);
                }
            }
            donjons.extend(liste_entiers(&o["need"]["generated"]["dungeons"]));
            let carte = entier(&o["mapId"]).unwrap_or(0);
            if carte > 0 && (entier(&o["map"]["posX"]).is_none() || entier(&o["map"]["worldMap"]).is_none()) {
                cartes.push(carte);
            }
            if let Some(n) = nom_quete_a_finir(&brut) {
                a_finir.push(n);
            }
        }
    }
    let monstres_ids = genres.remove("monster").unwrap_or_default();
    let zones_citees = genres.remove("subarea").unwrap_or_default();

    let mut ctx = Contexte::default();
    // Les noms ne sont qu'un confort : en cas d'échec, on garde des noms génériques.
    let autres = async {
        let mut n = HashMap::new();
        for (g, ids) in &genres {
            if let Ok(m) = dofusdb::noms(client, caches, g, ids).await {
                for (i, nom) in m {
                    n.insert((g.clone(), i), nom);
                }
            }
        }
        n
    };
    let (noms, monstres, donjons_noms, positions, quetes) = tokio::join!(
        autres,
        dofusdb::monstres(client, caches, &monstres_ids),
        dofusdb::noms(client, caches, "dungeon", &donjons),
        dofusdb::positions_cartes(client, caches, &cartes),
        quetes_par_noms(client, &a_finir),
    );
    ctx.noms = noms;
    ctx.monstres = monstres.unwrap_or_default();
    ctx.donjons = donjons_noms.unwrap_or_default();
    ctx.cartes = positions.unwrap_or_default();
    ctx.mondes = cartes.iter().filter_map(|c| dofusdb::monde_de_carte(caches, *c).map(|m| (*c, m))).collect();
    ctx.quetes_par_nom = quetes;
    // Zones : celles citées dans les textes + celles où vivent les monstres.
    let mut zones: Vec<i64> = zones_citees;
    for (_, z) in ctx.monstres.values() {
        zones.extend(z.iter().copied());
    }
    ctx.zones = dofusdb::noms(client, caches, "subarea", &zones).await.unwrap_or_default();
    ctx
}

fn resume_de(v: &Value) -> ResumeQuete {
    ResumeQuete { id: entier(&v["id"]).unwrap_or(0), nom: nom_fr(v), niveau: entier(&v["levelMin"]).unwrap_or(0) }
}

fn objets_de(q: &Value) -> Vec<(i64, i64)> {
    let ids = liste_entiers(&q["need"]["items"]);
    let qtes = liste_entiers(&q["need"]["quantities"]);
    ids.iter().enumerate().map(|(i, id)| (*id, qtes.get(i).copied().unwrap_or(1).max(1))).collect()
}

fn assembler_quete(q: &Value, ctx: &Contexte) -> Quete {
    let r = resume_de(q);
    let etapes = etapes_triees(q)
        .into_iter()
        .map(|e| Etape {
            id: entier(&e["id"]).unwrap_or(0),
            nom: texte_fr(&e["name"]),
            description: texte_fr(&e["description"]),
            objectifs: objectifs_tries(e).into_iter().map(|o| construire_objectif(o, ctx)).collect(),
        })
        .collect();
    Quete {
        id: r.id,
        nom: r.nom,
        niveau: r.niveau,
        etapes,
        prerequis: prerequis_depuis_critere(q["startCriterion"].as_str().unwrap_or("")),
        objets: objets_de(q),
        sous_zones: sous_zones_de(q),
    }
}

async fn quete_brute(client: &Client, caches: &Caches, id: i64) -> Result<Value, String> {
    if let Some(q) = caches.quetes.lock().unwrap().get(&id) {
        return Ok(q.clone());
    }
    let (data, _) = liste(client, "/quests", &[p("id", id), p("$limit", 1)]).await?;
    let q = data.into_iter().next().ok_or_else(|| "Quête introuvable dans DofusDB.".to_string())?;
    caches.quetes.lock().unwrap().insert(id, q.clone());
    Ok(q)
}

/// Résumés (id, nom, niveau, condition de départ), avec cache.
async fn resumes_complets(client: &Client, caches: &Caches, ids: &[i64]) -> Result<HashMap<i64, Value>, String> {
    let mut m = HashMap::new();
    let mut manquants = Vec::new();
    {
        let cache = caches.resumes.lock().unwrap();
        for id in ids {
            match cache.get(id) {
                Some(v) => {
                    m.insert(*id, v.clone());
                }
                None => manquants.push(*id),
            }
        }
    }
    if !manquants.is_empty() {
        let trouves =
            dofusdb::par_ids(client, "/quests", &manquants, &["id", "name", "levelMin", "startCriterion"]).await?;
        let mut cache = caches.resumes.lock().unwrap();
        for v in trouves {
            if let Some(id) = entier(&v["id"]) {
                cache.insert(id, v.clone());
                m.insert(id, v);
            }
        }
    }
    Ok(m)
}

// ---------- Parcours complet ----------

#[derive(Debug, Clone)]
struct Noeud {
    nom: String,
    niveau: i64,
    prerequis: Prerequis,
}

fn noeud_de(v: &Value) -> Noeud {
    Noeud {
        nom: nom_fr(v),
        niveau: entier(&v["levelMin"]).unwrap_or(0),
        prerequis: prerequis_depuis_critere(v["startCriterion"].as_str().unwrap_or("")),
    }
}

/// Dans un groupe « au choix », on propose la quête de plus bas niveau.
fn choisir(groupe: &[i64], noeuds: &HashMap<i64, Noeud>) -> Option<i64> {
    groupe.iter().copied().min_by_key(|i| (noeuds.get(i).map(|n| n.niveau).unwrap_or(i64::MAX), *i))
}

/// Ordonne toutes les quêtes à faire avant `racine` (prérequis d'abord, plus bas niveau d'abord).
fn ordonner_parcours(racine: i64, noeuds: &HashMap<i64, Noeud>) -> Vec<EtapeParcours> {
    let niveau = |i: &i64| noeuds.get(i).map(|n| n.niveau).unwrap_or(0);
    let mut sortie = Vec::new();
    let mut vus = HashSet::new();
    let mut pile: Vec<(i64, usize, bool)> = vec![(racine, 1, false)];
    while let Some((q, parmi, deplie)) = pile.pop() {
        if deplie {
            let (nom, niv) = noeuds.get(&q).map(|n| (n.nom.clone(), n.niveau)).unwrap_or((format!("Quête {q}"), 0));
            sortie.push(EtapeParcours { id: q, nom, niveau: niv, au_choix_parmi: parmi });
            continue;
        }
        if !vus.insert(q) {
            continue;
        }
        pile.push((q, parmi, true));
        let mut enfants: Vec<(i64, usize)> = Vec::new();
        if let Some(n) = noeuds.get(&q) {
            for e in &n.prerequis.quetes {
                enfants.push((*e, 1));
            }
            for g in &n.prerequis.au_choix {
                if let Some(c) = choisir(g, noeuds) {
                    enfants.push((c, g.len()));
                }
            }
        }
        enfants.sort_by_key(|(i, _)| (niveau(i), *i));
        for e in enfants.into_iter().rev() {
            if !vus.contains(&e.0) {
                pile.push((e.0, e.1, false));
            }
        }
    }
    sortie
}

// ---------- Commandes ----------

#[tauri::command]
pub async fn chercher_quetes(etat: State<'_, Etat>, texte: String) -> Result<Vec<ResumeQuete>, String> {
    let t = texte.trim();
    if t.chars().count() < 2 {
        return Ok(Vec::new());
    }
    let client = &etat.http;
    if let Ok(id) = t.parse::<i64>() {
        let m = resumes_complets(client, &etat.dofusdb, &[id]).await?;
        return Ok(m.values().map(resume_de).collect());
    }
    let cle = normaliser(t);
    // Le « slug » est le nom sans accents ni majuscules : « eternelle » trouve « L'éternelle moisson ».
    let mut params: Params = vec![p("slug.fr[$regex]", dofusdb::echapper_regex(&cle)), p("$limit", 50)];
    choisir_champs(&mut params, &["id", "name", "levelMin"]);
    let (mut data, _) = liste(client, "/quests", &params).await?;
    if data.is_empty() {
        let mut params: Params =
            vec![p("name.fr[$regex]", dofusdb::echapper_regex(t)), p("name.fr[$options]", "i"), p("$limit", 50)];
        choisir_champs(&mut params, &["id", "name", "levelMin"]);
        data = liste(client, "/quests", &params).await?.0;
    }
    let mut r: Vec<ResumeQuete> = data.iter().map(resume_de).filter(|q| !q.nom.is_empty()).collect();
    r.sort_by_key(|q| {
        let n = normaliser(&q.nom);
        let rang = if n == cle {
            0
        } else if n.starts_with(&cle) {
            1
        } else {
            2
        };
        (rang, q.niveau, n)
    });
    r.truncate(40);
    Ok(r)
}

#[tauri::command]
pub async fn charger_quete(etat: State<'_, Etat>, id: i64) -> Result<Quete, String> {
    let q = quete_brute(&etat.http, &etat.dofusdb, id).await?;
    let ctx = preparer_contexte(&etat.http, &etat.dofusdb, &q).await;
    Ok(assembler_quete(&q, &ctx))
}

#[tauri::command]
pub async fn resumes_quetes(etat: State<'_, Etat>, ids: Vec<i64>) -> Result<Vec<ResumeQuete>, String> {
    let m = resumes_complets(&etat.http, &etat.dofusdb, &ids).await?;
    Ok(dofusdb::sans_doublons(ids).iter().filter_map(|i| m.get(i)).map(resume_de).collect())
}

#[tauri::command]
pub async fn quetes_debloquees(etat: State<'_, Etat>, id: i64) -> Result<Vec<ResumeQuete>, String> {
    let mut params: Params = vec![p("need.quests", id)];
    choisir_champs(&mut params, &["id", "name", "levelMin", "startCriterion"]);
    let data = dofusdb::toutes_les_pages(&etat.http, "/quests", &params, 200).await?;
    {
        let mut cache = etat.dofusdb.resumes.lock().unwrap();
        for v in &data {
            if let Some(i) = entier(&v["id"]) {
                cache.insert(i, v.clone());
            }
        }
    }
    let mut r: Vec<ResumeQuete> = data.iter().map(resume_de).filter(|q| q.id != id).collect();
    r.sort_by(|a, b| a.niveau.cmp(&b.niveau).then_with(|| a.nom.cmp(&b.nom)));
    Ok(r)
}

#[tauri::command]
pub async fn parcours_quete(etat: State<'_, Etat>, id: i64) -> Result<Vec<EtapeParcours>, String> {
    const MAXIMUM: usize = 900;
    let client = &etat.http;
    let caches = &etat.dofusdb;
    let mut noeuds: HashMap<i64, Noeud> = HashMap::new();
    let mut explorees: HashSet<i64> = HashSet::new();
    let mut a_explorer: Vec<i64> = vec![id];
    while !a_explorer.is_empty() && noeuds.len() < MAXIMUM {
        // 1. Connaître les quêtes à explorer…
        let manquants: Vec<i64> = a_explorer.iter().copied().filter(|i| !noeuds.contains_key(i)).collect();
        for (i, v) in resumes_complets(client, caches, &manquants).await? {
            noeuds.insert(i, noeud_de(&v));
        }
        // … et toutes les possibilités de leurs groupes « au choix » (pour prendre la plus simple).
        let mut alternatives = Vec::new();
        for q in &a_explorer {
            if let Some(n) = noeuds.get(q) {
                for g in &n.prerequis.au_choix {
                    alternatives.extend(g.iter().copied().filter(|i| !noeuds.contains_key(i)));
                }
            }
        }
        for (i, v) in resumes_complets(client, caches, &alternatives).await? {
            noeuds.insert(i, noeud_de(&v));
        }
        // 2. Prérequis suivants.
        let mut suivants = Vec::new();
        for q in a_explorer.drain(..) {
            if !explorees.insert(q) {
                continue;
            }
            if let Some(n) = noeuds.get(&q) {
                suivants.extend(n.prerequis.quetes.iter().copied());
                for g in &n.prerequis.au_choix {
                    if let Some(c) = choisir(g, &noeuds) {
                        suivants.push(c);
                    }
                }
            }
        }
        suivants.retain(|i| !explorees.contains(i));
        a_explorer = dofusdb::sans_doublons(suivants);
    }
    if !noeuds.contains_key(&id) {
        return Err("Quête introuvable dans DofusDB.".into());
    }
    Ok(ordonner_parcours(id, &noeuds))
}

fn categories_en_cache() -> &'static Mutex<Option<Vec<Categorie>>> {
    static C: OnceLock<Mutex<Option<Vec<Categorie>>>> = OnceLock::new();
    C.get_or_init(|| Mutex::new(None))
}

#[tauri::command]
pub async fn categories_quetes(etat: State<'_, Etat>) -> Result<Vec<Categorie>, String> {
    if let Some(c) = categories_en_cache().lock().unwrap().clone() {
        return Ok(c);
    }
    let data = dofusdb::toutes_les_pages(&etat.http, "/quest-categories", &[], 500).await?;
    let mut avec_ordre: Vec<(i64, Categorie)> = data
        .iter()
        .map(|v| {
            (
                entier(&v["order"]).unwrap_or(0),
                Categorie { id: entier(&v["id"]).unwrap_or(0), nom: nom_fr(v), quetes: liste_entiers(&v["questIds"]) },
            )
        })
        .filter(|(_, c)| !c.quetes.is_empty() && !c.nom.is_empty())
        .collect();
    avec_ordre.sort_by(|a, b| a.0.cmp(&b.0).then_with(|| a.1.nom.cmp(&b.1.nom)));
    let liste: Vec<Categorie> = avec_ordre.into_iter().map(|(_, c)| c).collect();
    *categories_en_cache().lock().unwrap() = Some(liste.clone());
    Ok(liste)
}

#[tauri::command]
pub async fn noms_objets(etat: State<'_, Etat>, ids: Vec<i64>) -> Result<Vec<(i64, String)>, String> {
    let m = dofusdb::noms(&etat.http, &etat.dofusdb, "item", &ids).await?;
    Ok(dofusdb::sans_doublons(ids).into_iter().filter_map(|i| m.get(&i).map(|n| (i, n.clone()))).collect())
}

// ---------- Contrôle de toutes les quêtes ----------

/// Comment un objectif aide le joueur à s'y rendre.
#[derive(Debug, PartialEq)]
enum Aide {
    Position,
    Indication,
    /// Monstre sans carte : sa zone sera indiquée (si DofusDB lui connaît des zones).
    Monstre(i64),
    Rien,
}

fn aide_de_l_objectif(o: &Value) -> Aide {
    let id = entier(&o["id"]).unwrap_or(0);
    let coords = o.get("coords").filter(|c| c.is_object()).map(|c| entier(&c["x"]).is_some()).unwrap_or(false);
    let pc = positions_connues().get(&id);
    if coords || entier(&o["mapId"]).unwrap_or(0) > 0 || pc.map(|p| !p.cartes.is_empty()).unwrap_or(false) {
        return Aide::Position;
    }
    let brut = texte_fr(&o["text"]);
    if pc.and_then(|p| p.note.as_ref()).is_some()
        || nom_quete_a_finir(&brut).is_some()
        || !liste_entiers(&o["need"]["generated"]["dungeons"]).is_empty()
        || entier(&o["typeId"]) == Some(5)
    {
        return Aide::Indication;
    }
    if let Some((_, m)) = elements_cites(&brut).into_iter().find(|(g, _)| g == "monster") {
        return Aide::Monstre(m);
    }
    Aide::Rien
}

/// Passe une page de quêtes en revue. Renvoie, pour les monstres sans carte, (quête, objectif, monstre).
fn controler_quetes(quetes: &[Value], bilan: &mut Bilan) -> Vec<(usize, i64, i64)> {
    let mut monstres = Vec::new();
    for q in quetes {
        let r = resume_de(q);
        let mut inc = Incomplete { id: r.id, nom: r.nom, niveau: r.niveau, ..Default::default() };
        let mut monstres_q = Vec::new();
        for e in etapes_triees(q) {
            for o in objectifs_tries(e) {
                let oid = entier(&o["id"]).unwrap_or(0);
                inc.objectifs += 1;
                bilan.objectifs += 1;
                match aide_de_l_objectif(o) {
                    Aide::Position => bilan.avec_position += 1,
                    Aide::Indication => {}
                    Aide::Monstre(m) => monstres_q.push((oid, m)),
                    Aide::Rien => inc.sans_position.push(oid),
                }
            }
        }
        bilan.quetes += 1;
        if inc.objectifs == 0 {
            continue;
        }
        let rang = bilan.incompletes.len();
        for (oid, m) in monstres_q {
            monstres.push((rang, oid, m));
        }
        bilan.incompletes.push(inc);
    }
    monstres
}

#[tauri::command]
pub async fn verifier_positions(app: AppHandle, etat: State<'_, Etat>) -> Result<Bilan, String> {
    let client = &etat.http;
    let mut bilan = Bilan::default();
    let mut monstres: Vec<(usize, i64, i64)> = Vec::new();
    let mut skip = 0u64;
    let mut page = 0u64;
    loop {
        let params = [p("$limit", dofusdb::PAGE), p("$skip", skip), p("$sort[id]", 1)];
        let (data, total) = liste(client, "/quests", &params).await?;
        let pages = total.div_ceil(dofusdb::PAGE as u64).max(1);
        page += 1;
        let _ = app.emit("verification-progres", (page.min(pages), pages));
        monstres.extend(controler_quetes(&data, &mut bilan));
        skip += data.len() as u64;
        if data.is_empty() || skip >= total {
            break;
        }
    }
    // Monstres sans carte : on vérifie que DofusDB connaît bien leurs zones.
    let ids: Vec<i64> = dofusdb::sans_doublons(monstres.iter().map(|m| m.2));
    let infos = dofusdb::monstres(client, &etat.dofusdb, &ids).await.unwrap_or_default();
    for (rang, oid, m) in monstres {
        let a_des_zones = infos.get(&m).map(|(_, z)| !z.is_empty()).unwrap_or(false);
        if a_des_zones {
            bilan.monstres_avec_zone += 1;
        } else if let Some(inc) = bilan.incompletes.get_mut(rang) {
            inc.sans_position.push(oid);
        }
    }
    bilan.incompletes.retain(|q| !q.sans_position.is_empty());
    bilan.incompletes.sort_by(|a, b| a.niveau.cmp(&b.niveau).then_with(|| a.nom.cmp(&b.nom)));
    Ok(bilan)
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    #[test]
    fn quantites_dans_le_texte() {
        assert_eq!(quantites_ecrites("Apporter x5 {item,1} et 3x {item,2}"), vec![5, 3]);
        assert_eq!(quantites_ecrites("Ramener x 12 Plumes"), vec![12]);
        assert_eq!(quantites_ecrites("Aller en [3,-5] voir le max"), Vec::<i64>::new());
    }

    #[test]
    fn objets_d_un_objectif() {
        // Cité dans le texte, quantité écrite.
        let o = json!({"text": {"fr": "Apporter x5 {item,8000} à {npc,12}"}});
        assert_eq!(objets_de_l_objectif(&o, "Apporter x5 {item,8000} à {npc,12}"), vec![ObjetRequis { id: 8000, quantite: 5 }]);
        // Listé par DofusDB (need.generated) : la quantité vient de là, pas de doublon avec le texte.
        let o = json!({"need": {"generated": {"items": [8000, 289], "quantities": [2, 10]}}});
        assert_eq!(
            objets_de_l_objectif(&o, "Montrer {item,8000}"),
            vec![ObjetRequis { id: 8000, quantite: 2 }, ObjetRequis { id: 289, quantite: 10 }]
        );
        // Paramètres du jeu (type 3 = apporter) : objet en parameter1, quantité en parameter2.
        let o = json!({"typeId": 3, "parameters": {"parameter0": 12, "parameter1": 311, "parameter2": 4}});
        assert_eq!(objets_de_l_objectif(&o, "Apporter à {npc,12}"), vec![ObjetRequis { id: 311, quantite: 4 }]);
        assert_eq!(objets_de_l_objectif(&o, "Apporter x9 {item,311}"), vec![ObjetRequis { id: 311, quantite: 4 }]);
        // Deux objets mais une seule quantité écrite : quantité inconnue plutôt que fausse.
        let o = json!({});
        assert_eq!(
            objets_de_l_objectif(&o, "x2 {item,1} et {item,2}"),
            vec![ObjetRequis { id: 1, quantite: 0 }, ObjetRequis { id: 2, quantite: 0 }]
        );
        // Objectif sans objet.
        assert!(objets_de_l_objectif(&json!({"typeId": 6}), "Vaincre x3 {monster,1}").is_empty());
    }

    #[test]
    fn conditions_de_depart() {
        let p = prerequis_depuis_critere("Ps=2&Pa=55&PL>129&(Qf=272|Qf=273|Qf=274)");
        assert_eq!(p, Prerequis { niveau: Some(130), quetes: vec![], au_choix: vec![vec![272, 273, 274]] });
        let p = prerequis_depuis_critere("(Qf=720|Qf=721|Qf=722|Qf=723)&Qf=724&Qf=725");
        assert_eq!(p.quetes, vec![724, 725]);
        assert_eq!(p.au_choix, vec![vec![720, 721, 722, 723]]);
        let p = prerequis_depuis_critere(
            "PL>99&Sc=702&(Qf=710|Qf=711|Qf=1316)&((Pm=217318404&Ps=1&Pa>0)|(Pm=216530944&Ps=2&Pa>0))",
        );
        assert_eq!(p.niveau, Some(100));
        assert_eq!(p.au_choix, vec![vec![710, 711, 1316]]);
        assert!(p.quetes.is_empty());
        // Toute la condition est un « ou ».
        let p = prerequis_depuis_critere("Qf=29|Qf=30|Qf=32");
        assert_eq!(p.au_choix, vec![vec![29, 30, 32]]);
        assert_eq!(prerequis_depuis_critere("PL>39").niveau, Some(40));
        assert_eq!(prerequis_depuis_critere("Qf=1463").quetes, vec![1463]);
        assert_eq!(prerequis_depuis_critere(""), Prerequis::default());
        assert_eq!(prerequis_depuis_critere("BT=1"), Prerequis::default());
    }

    #[test]
    fn elements_dans_les_textes() {
        let t = "Rapporter 1 âme de {monster,928} à {npc,6693}.";
        assert_eq!(elements_cites(t), vec![("monster".to_string(), 928), ("npc".to_string(), 6693)]);
        let r = remplacer_elements(t, |g, _| if g == "npc" { Some("Assistante d'Otomaï".into()) } else { None });
        assert_eq!(r, "Rapporter 1 âme de le monstre à Assistante d'Otomaï.");
        assert_eq!(remplacer_elements("Texte {sans} fin {", |_, _| None), "Texte {sans} fin {");
        assert_eq!(nom_quete_a_finir("Finir la quête Monarchie absolue").as_deref(), Some("Monarchie absolue"));
    }

    #[test]
    fn positions_verifiees_embarquees() {
        let p = positions_connues();
        assert_eq!(p[&8438].cartes, vec![[-5, -2]]);
        assert_eq!(p[&8445].cartes.len(), 4);
        assert_eq!(p[&8593].cartes.len(), 5);
        assert!(p[&8281].cartes.is_empty() && p[&8281].note.is_some());
        assert_eq!(p[&8565].cartes.len(), 6);
        assert!(p[&8565].note.as_deref().unwrap().contains("Orpailleur"));
        // Histoire de Zabelle : une case simple, une case double avec note, la note « source unique ».
        assert_eq!(p[&19547].cartes, vec![[-38, -76]]);
        assert_eq!(p[&19587].cartes, vec![[-15, -62], [-13, -60]]);
        assert!(p[&19591].note.as_deref().unwrap().contains("une seule source"));
    }

    fn quete_exemple() -> Value {
        json!({
            "id": 439, "name": {"fr": "L'éternelle moisson"}, "levelMin": 40, "startCriterion": "PL>39",
            "stepIds": [864, 863],
            "need": {"items": [7754], "quantities": [2], "quests": [], "achievements": []},
            "steps": [
                {"id": 863, "name": {"fr": "Première moisson"}, "description": {"fr": "Va trouver les créatures."},
                 "objectiveIds": [2267, 2266],
                 "objectives": [
                    {"id": 2266, "typeId": 12, "mapId": 28049408, "coords": null,
                     "map": {"posX": -55, "posY": 15},
                     "need": {"generated": {"dungeons": [19]}},
                     "text": {"fr": "Rapporter 1 âme de {monster,928} à {npc,6693}."}},
                    {"id": 2267, "typeId": 14, "mapId": 0, "coords": null,
                     "need": {"generated": {"dungeons": []}},
                     "text": {"fr": "Vaincre x5 {monster,68}"}}
                 ]},
                {"id": 864, "name": {"fr": "Deuxième"}, "description": {"fr": ""},
                 "objectives": [
                    {"id": 8445, "typeId": 0, "mapId": 0, "coords": null, "text": {"fr": "Récupérer les paquetages"}},
                    {"id": 9999, "typeId": 6, "mapId": 0, "coords": {"x": 25, "y": -8}, "text": {"fr": "Vaincre x1 {monster,182} en un seul combat"}},
                    {"id": 9998, "typeId": 0, "mapId": 0, "coords": null, "text": {"fr": "Finir la quête Monarchie absolue"}},
                    {"id": 9997, "typeId": 16, "mapId": 149165056, "coords": null, "text": {"fr": "Vaincre x1 {monster,3996} sur la carte {map,149165056} en un seul combat"}}
                 ]}
            ]
        })
    }

    #[test]
    fn construction_d_une_quete() {
        let mut ctx = Contexte::default();
        ctx.noms.insert(("npc".into(), 6693), "Assistante d'Otomaï".into());
        ctx.monstres.insert(928, ("Bouftou Royal".into(), vec![1]));
        ctx.monstres.insert(68, ("Larve Bleue".into(), vec![1, 2, 3, 4, 5]));
        for (i, n) in [(1, "Champs"), (2, "Prairie"), (3, "Forêt"), (4, "Plage"), (5, "Bois")] {
            ctx.zones.insert(i, n.into());
        }
        ctx.donjons.insert(19, "Donjon des Bouftous".into());
        ctx.cartes.insert(149165056, (-3, 7));
        ctx.mondes.insert(149165056, 13);
        ctx.quetes_par_nom.insert(normaliser("Monarchie absolue"), 1234);

        let q = assembler_quete(&quete_exemple(), &ctx);
        assert_eq!((q.id, q.nom.as_str(), q.niveau), (439, "L'éternelle moisson", 40));
        assert_eq!(q.prerequis.niveau, Some(40));
        assert_eq!(q.objets, vec![(7754, 2)]);
        // Étapes dans l'ordre de stepIds.
        assert_eq!(q.etapes[0].id, 864);
        let e1 = &q.etapes[1];
        // Objectifs dans l'ordre de objectiveIds.
        assert_eq!(e1.objectifs[0].id, 2267);
        let larve = &e1.objectifs[0];
        assert_eq!(larve.texte, "Vaincre x5 Larve Bleue");
        assert_eq!(larve.x, None);
        assert_eq!(larve.indice.as_deref(), Some("Se trouve : Champs, Prairie, Forêt et 2 autre(s)"));
        let ame = &e1.objectifs[1];
        assert_eq!(ame.texte, "Rapporter 1 âme de Bouftou Royal à Assistante d'Otomaï.");
        assert_eq!((ame.x, ame.y, ame.origine.as_deref()), (Some(-55), Some(15), Some("jeu")));
        assert_eq!(ame.donjon.as_deref(), Some("Donjon des Bouftous"));
        assert_eq!(ame.indice, None);

        let e0 = &q.etapes[0];
        let paquetages = &e0.objectifs[0];
        assert_eq!(paquetages.positions.len(), 4);
        assert_eq!((paquetages.x, paquetages.y, paquetages.origine.as_deref()), (Some(3), Some(-4), Some("guide")));
        assert_eq!((e0.objectifs[1].x, e0.objectifs[1].y), (Some(25), Some(-8)));
        assert_eq!(e0.objectifs[2].quete_liee, Some(1234));
        assert_eq!(e0.objectifs[3].texte, "Vaincre x1 le monstre sur la carte [-3,7] en un seul combat");
        assert_eq!((e0.objectifs[3].x, e0.objectifs[3].y), (Some(-3), Some(7)));
        assert_eq!(e0.objectifs[3].monde, Some(13), "monde de la carte (cache map-positions)");

        let json = serde_json::to_value(&q).unwrap();
        assert!(json["etapes"][1]["objectifs"][0]["x"].is_null(), "x absent = null pour l'interface");
    }

    #[test]
    fn parcours_dans_l_ordre() {
        let mut n = HashMap::new();
        let noeud = |nom: &str, niveau, crit: &str| Noeud { nom: nom.into(), niveau, prerequis: prerequis_depuis_critere(crit) };
        n.insert(1, noeud("Finale", 100, "Qf=2&Qf=3&(Qf=4|Qf=5)"));
        n.insert(2, noeud("B", 50, "Qf=6"));
        n.insert(3, noeud("C", 20, ""));
        n.insert(4, noeud("D cher", 90, ""));
        n.insert(5, noeud("D simple", 10, ""));
        n.insert(6, noeud("A", 30, "Qf=3"));
        let p = ordonner_parcours(1, &n);
        let ids: Vec<i64> = p.iter().map(|e| e.id).collect();
        assert_eq!(ids, vec![5, 3, 6, 2, 1]);
        assert_eq!(p[0].au_choix_parmi, 2);
        assert_eq!(p.last().unwrap().nom, "Finale");
    }

    #[test]
    fn controle_des_positions() {
        let mut b = Bilan::default();
        let monstres = controler_quetes(&[quete_exemple()], &mut b);
        assert_eq!(b.quetes, 1);
        assert_eq!(b.objectifs, 6);
        // 2266 (carte), 8445 (positions vérifiées), 9999 (coords), 9997 (carte) ont une position.
        assert_eq!(b.avec_position, 4);
        // 2267 : monstre sans carte → zone à vérifier.
        assert_eq!(monstres, vec![(0, 2267, 68)]);
        assert!(b.incompletes[0].sans_position.is_empty());
    }
}
