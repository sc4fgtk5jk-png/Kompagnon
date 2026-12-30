//! Mondes de Dofus : Monde des Douze, Incarnam, dimensions (Enutrosor, Srambad, Xélorium,
//! Ecaflipus, Osavora…), La Source et ses profondeurs, cartes locales.
//!
//! Une position, c'est (monde, x, y) : les mêmes coordonnées existent dans plusieurs mondes.
//! Le monde se déduit du nom de zone affiché dans le coin de l'écran de Dofus (lu par la
//! reconnaissance de texte, voir position.rs), grâce à la table zone → monde de DofusDB :
//! - sous-zone avec sa propre carte (customWorldMapId, ex. « Profondeurs Turquoise ») ;
//! - sinon la carte de la zone (worldmapId, ex. Enutrosor → 13) ;
//! - sinon la carte qui porte le même nom que la zone (La Source → 42) ;
//! - sinon la carte de la super-zone (Monde des Douze → 1, Zone de départ → Incarnam).
//!
//! Table de base intégrée à l'exe (mondes_dofusdb.json, relevée sur DofusDB), complétée au
//! lancement par toutes les sous-zones de DofusDB, gardées dans mondes-zones.json (rechargé
//! sans redémarrer, rafraîchi chaque semaine). Données DofusDB, licence LPNC-IA 1.0.

use serde::Serialize;
use serde_json::Value;
use std::collections::HashMap;
use std::sync::{Mutex, OnceLock};

pub const MONDE_DOUZE: u32 = 1;
pub const MONDE_INCARNAM: u32 = 2;
/// Fichier des sous-zones téléchargées (dossier des réglages).
pub const FICHIER_ZONES: &str = "mondes-zones.json";
/// Les sous-zones sont retéléchargées au plus une fois par semaine.
pub const FRAICHEUR_S: u64 = 7 * 24 * 3600;
pub const ATTRIBUTION: &str = "Données des mondes : DofusDB (licence LPNC-IA 1.0)";

/// Une carte du monde (géométrie des tuiles DofusDB /worlds).
#[derive(Serialize, Clone, Debug, PartialEq)]
pub struct Monde {
    pub id: u32,
    pub nom: String,
    /// Pixel (échelle 1) de la case (0,0).
    pub ox: f64,
    pub oy: f64,
    /// Taille d'une case en pixels (échelle 1).
    pub mw: f64,
    pub mh: f64,
    /// Taille de l'image entière (échelle 1).
    pub l: f64,
    pub h: f64,
    /// Échelles de tuiles disponibles (de la plus petite à 1).
    pub echelles: Vec<String>,
}

impl Monde {
    /// Bornes des coordonnées (xmin, xmax, ymin, ymax) couvertes par l'image du monde.
    pub fn bornes(&self) -> (i64, i64, i64, i64) {
        let (mw, mh) = (self.mw.max(1.0), self.mh.max(1.0));
        (
            (-self.ox / mw).floor() as i64,
            ((self.l - self.ox) / mw).floor() as i64,
            (-self.oy / mh).floor() as i64,
            ((self.h - self.oy) / mh).floor() as i64,
        )
    }

    /// Ces coordonnées existent-elles dans ce monde ? (une case de marge)
    pub fn contient(&self, x: i64, y: i64) -> bool {
        let (x0, x1, y0, y1) = self.bornes();
        x >= x0 - 1 && x <= x1 + 1 && y >= y0 - 1 && y <= y1 + 1
    }
}

/// Une zone reconnue dans le texte de l'écran.
#[derive(Serialize, Clone, Debug, PartialEq)]
pub struct ZoneLue {
    pub nom: String,
    /// 0 = monde inconnu (carte locale, plan sans carte du monde).
    pub monde: u32,
}

#[derive(Clone, Debug)]
struct NomZone {
    nom: String,
    cle: String,
    monde: u32,
    sous_zone: bool,
    /// Nom relevé à la main dans la base intégrée : jamais écrasé par la table téléchargée.
    base: bool,
    /// Même nom dans deux mondes différents (hors base) : on ne peut pas trancher, ignoré.
    ambigu: bool,
}

#[derive(Default, Clone, Debug)]
pub struct Table {
    pub mondes: Vec<Monde>,
    noms: Vec<NomZone>,
    /// zone (area) → monde, pour rattacher les sous-zones téléchargées.
    monde_de_zone: HashMap<i64, u32>,
}

/// Remet un nom à plat : minuscules, sans accents ni ponctuation, espaces simples.
pub fn cle(texte: &str) -> String {
    let mut s = String::new();
    for c in texte.chars().flat_map(|c| c.to_lowercase()) {
        let c = match c {
            'à' | 'á' | 'â' | 'ä' | 'ã' => 'a',
            'é' | 'è' | 'ê' | 'ë' => 'e',
            'î' | 'ï' | 'í' | 'ì' => 'i',
            'ô' | 'ö' | 'ó' | 'ò' | 'õ' => 'o',
            'û' | 'ü' | 'ú' | 'ù' => 'u',
            'ç' => 'c',
            'ÿ' => 'y',
            'œ' => 'o',
            c if c.is_alphanumeric() => c,
            _ => ' ',
        };
        if c == ' ' {
            if !s.ends_with(' ') && !s.is_empty() {
                s.push(' ');
            }
        } else {
            s.push(c);
        }
    }
    s.trim_end().to_string()
}

fn echelles_par_defaut(id: u32) -> Vec<String> {
    if id == MONDE_DOUZE {
        ["0.2", "0.4", "0.6", "0.8", "1"].iter().map(|s| s.to_string()).collect()
    } else {
        ["0.25", "0.5", "0.75", "1"].iter().map(|s| s.to_string()).collect()
    }
}

fn nombre(v: &Value) -> f64 {
    v.as_f64().unwrap_or(0.0)
}

impl Table {
    /// Construit la table depuis les listes compactes de mondes_dofusdb.json.
    pub fn depuis_json(v: &Value) -> Table {
        let mut t = Table::default();
        for m in v["mondes"].as_array().into_iter().flatten() {
            let Some(id) = m[0].as_u64() else { continue };
            let id = id as u32;
            t.mondes.push(Monde {
                id,
                nom: m[1].as_str().unwrap_or("").to_string(),
                ox: nombre(&m[2]),
                oy: nombre(&m[3]),
                mw: nombre(&m[4]),
                mh: nombre(&m[5]),
                l: nombre(&m[6]),
                h: nombre(&m[7]),
                echelles: echelles_par_defaut(id),
            });
        }
        let super_monde: HashMap<i64, u32> = v["super_zones"]
            .as_array()
            .into_iter()
            .flatten()
            .filter_map(|s| Some((s[0].as_i64()?, s[2].as_u64().unwrap_or(0) as u32)))
            .collect();
        let par_nom: HashMap<String, u32> = t.mondes.iter().map(|m| (cle(&m.nom), m.id)).collect();
        for z in v["zones"].as_array().into_iter().flatten() {
            let (Some(id), Some(nom)) = (z[0].as_i64(), z[1].as_str()) else { continue };
            let propre = z[3].as_u64().unwrap_or(0) as u32;
            let sup = z[2].as_i64().unwrap_or(-1);
            let monde = if propre > 0 {
                propre
            } else if let Some(&m) = par_nom.get(&cle(nom)) {
                m
            } else {
                super_monde.get(&sup).copied().unwrap_or(0)
            };
            t.monde_de_zone.insert(id, monde);
            t.ajouter_nom(nom, monde, false);
        }
        for s in v["sous_zones"].as_array().into_iter().flatten() {
            let (Some(nom), Some(zone)) = (s[1].as_str(), s[2].as_i64()) else { continue };
            t.ajouter_sous_zone(nom, zone, s[3].as_i64().unwrap_or(-1));
        }
        for n in &mut t.noms {
            n.base = true;
        }
        t
    }

    fn ajouter_nom(&mut self, nom: &str, monde: u32, sous_zone: bool) {
        let c = cle(nom);
        if c.chars().count() < 4 {
            return;
        }
        if let Some(n) = self.noms.iter_mut().find(|n| n.cle == c && n.sous_zone == sous_zone) {
            // Avant la 0.56.5, le dernier nom lu écrasait le monde du précédent : une sous-zone
            // homonyme d'un autre monde pouvait déplacer une zone connue.
            if !n.base && n.monde != monde {
                n.ambigu = true;
            }
            return;
        }
        self.noms.push(NomZone { nom: nom.to_string(), cle: c, monde, sous_zone, base: false, ambigu: false });
    }

    /// Ajoute une sous-zone : sa propre carte si elle en a une, sinon celle de sa zone.
    pub fn ajouter_sous_zone(&mut self, nom: &str, zone: i64, carte_propre: i64) {
        let monde = if carte_propre > 0 {
            carte_propre as u32
        } else {
            self.monde_de_zone.get(&zone).copied().unwrap_or(0)
        };
        self.ajouter_nom(nom, monde, true);
    }

    /// Sous-zones au format de DofusDB (/subareas avec id, name, areaId, customWorldMapId).
    pub fn ajouter_sous_zones_dofusdb(&mut self, liste: &[Value]) -> usize {
        let mut n = 0;
        for s in liste {
            let nom = crate::dofusdb::texte_fr(&s["name"]);
            let Some(zone) = s["areaId"].as_i64() else { continue };
            if nom.trim().is_empty() {
                continue;
            }
            self.ajouter_sous_zone(&nom, zone, s["customWorldMapId"].as_i64().unwrap_or(-1));
            n += 1;
        }
        n
    }

    pub fn monde(&self, id: u32) -> Option<&Monde> {
        self.mondes.iter().find(|m| m.id == id)
    }

    /// Cherche un nom de zone dans le texte lu à l'écran (hors ligne des coordonnées).
    /// Le nom le plus long gagne, une sous-zone passe avant une zone ; sinon on tolère
    /// une ou deux lettres mal lues sur un morceau de ligne.
    pub fn detecter(&self, texte: &str) -> Option<ZoneLue> {
        let brutes = lignes_de_zone(texte);
        let lignes: Vec<String> = brutes.iter().map(|l| cle(l)).filter(|l| l.chars().count() >= 4).collect();
        if lignes.is_empty() {
            return None;
        }
        let entoure = |ligne: &str, nom: &str| -> bool {
            let l = format!(" {ligne} ");
            l.contains(&format!(" {nom} "))
        };
        let mut meilleur: Option<&NomZone> = None;
        for n in self.noms.iter().filter(|n| !n.ambigu) {
            if lignes.iter().any(|l| entoure(l, &n.cle)) {
                let mieux = match meilleur {
                    None => true,
                    Some(m) => (n.sous_zone, n.cle.len()) > (m.sous_zone, m.cle.len()),
                };
                if mieux {
                    meilleur = Some(n);
                }
            }
        }
        if meilleur.is_none() {
            // Tolérance : morceaux de ligne (séparés par , ( ) -) comparés lettre à lettre.
            let mut morceaux: Vec<String> = Vec::new();
            for l in &brutes {
                for m in l.split([',', '(', ')', '-', ':', '|']) {
                    let c = cle(m);
                    if c.chars().count() >= 5 {
                        morceaux.push(c);
                    }
                }
            }
            let mut ecart_min = usize::MAX;
            for n in self.noms.iter().filter(|n| !n.ambigu) {
                let tolere = (n.cle.chars().count() / 8).clamp(1, 2);
                for m in &morceaux {
                    let e = ecart(m, &n.cle);
                    if e <= tolere && (e < ecart_min || (e == ecart_min && meilleur.is_some_and(|b| n.sous_zone && !b.sous_zone))) {
                        ecart_min = e;
                        meilleur = Some(n);
                    }
                }
            }
        }
        meilleur.map(|n| ZoneLue { nom: n.nom.clone(), monde: n.monde })
    }
}

/// Lignes où peut se trouver le nom de zone. Dans Dofus, il est écrit juste au-dessus des
/// coordonnées : on ne regarde que les 2 lignes d'avant (et le texte collé à la paire,
/// « Bonta 14,-58 »). Avant la 0.56.5, tout le coin comptait : un autre texte (fenêtre posée
/// dessus, quête suivie…) pouvait donner une zone d'un autre monde (bug « Labyrinthe du
/// Minotoror » vu dans l'Enutrosor). Sans coordonnées lisibles : les 2 premières lignes.
fn lignes_de_zone(texte: &str) -> Vec<String> {
    let toutes: Vec<&str> = texte.lines().filter(|l| !l.trim().is_empty()).collect();
    let coord = toutes.iter().position(|l| crate::position::lire_coordonnees(l).is_some());
    let mut garde: Vec<String> = Vec::new();
    match coord {
        Some(k) => {
            for l in &toutes[k.saturating_sub(2)..k] {
                if crate::position::lire_coordonnees(l).is_none() {
                    garde.push(l.to_string());
                }
            }
            // Zone et coordonnées sur la même ligne : on retire les chiffres.
            let meme: String = toutes[k].chars().filter(|c| !c.is_ascii_digit() && !matches!(c, '-' | '−' | ',' | ';' | '.')).collect();
            if meme.trim().chars().filter(|c| c.is_alphabetic()).count() >= 4 {
                garde.push(meme);
            }
        }
        None => garde.extend(toutes.iter().take(2).map(|l| l.to_string())),
    }
    garde
}

/// Distance d'édition (lettres ajoutées, retirées ou changées).
fn ecart(a: &str, b: &str) -> usize {
    let a: Vec<char> = a.chars().collect();
    let b: Vec<char> = b.chars().collect();
    if a.len().abs_diff(b.len()) > 3 {
        return usize::MAX;
    }
    let mut prec: Vec<usize> = (0..=b.len()).collect();
    for (i, ca) in a.iter().enumerate() {
        let mut cour = vec![i + 1; b.len() + 1];
        for (j, cb) in b.iter().enumerate() {
            let cout = if ca == cb { 0 } else { 1 };
            cour[j + 1] = (prec[j] + cout).min(prec[j + 1] + 1).min(cour[j] + 1);
        }
        prec = cour;
    }
    prec[b.len()]
}

// ---------- Table partagée ----------

fn table() -> &'static Mutex<Table> {
    static T: OnceLock<Mutex<Table>> = OnceLock::new();
    T.get_or_init(|| Mutex::new(Table::depuis_json(&base_integree())))
}

fn base_integree() -> Value {
    serde_json::from_str(crate::donnees::texte("mondes_dofusdb.json", include_str!("mondes_dofusdb.json"))).unwrap_or(Value::Null)
}

/// Corrections du joueur (bouton « Corriger ») : zone → monde, prioritaires sur la table.
fn corrections() -> &'static Mutex<HashMap<String, u32>> {
    static C: OnceLock<Mutex<HashMap<String, u32>>> = OnceLock::new();
    C.get_or_init(|| Mutex::new(HashMap::new()))
}

pub fn definir_corrections(liste: &std::collections::BTreeMap<String, u32>) {
    *corrections().lock().unwrap() = liste.iter().map(|(z, m)| (cle(z), *m)).collect();
}

pub fn appliquer_corrections(zone: Option<ZoneLue>, corr: &HashMap<String, u32>) -> Option<ZoneLue> {
    zone.map(|mut z| {
        if let Some(&m) = corr.get(&cle(&z.nom)) {
            z.monde = m;
        }
        z
    })
}

pub fn detecter(texte: &str) -> Option<ZoneLue> {
    let z = table().lock().unwrap().detecter(texte);
    appliquer_corrections(z, &corrections().lock().unwrap())
}

pub fn monde(id: u32) -> Option<Monde> {
    table().lock().unwrap().monde(id).cloned()
}

pub fn liste() -> Vec<Monde> {
    table().lock().unwrap().mondes.clone()
}

fn maintenant() -> u64 {
    std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).map(|d| d.as_secs()).unwrap_or(0)
}

/// Recharge la table : base intégrée + sous-zones gardées dans mondes-zones.json.
pub fn recharger_depuis_fichier(app: &tauri::AppHandle) -> usize {
    let mut t = Table::depuis_json(&base_integree());
    let n = crate::config::lire_json(app, FICHIER_ZONES)
        .map(|v| t.ajouter_sous_zones_dofusdb(v["sous_zones"].as_array().map(Vec::as_slice).unwrap_or(&[])))
        .unwrap_or(0);
    *table().lock().unwrap() = t;
    n
}

/// Au lancement : recharge le fichier, puis retélécharge les sous-zones s'il a plus d'une
/// semaine (ou si `forcer`). En cas de panne de DofusDB, la table d'avant reste en place.
pub async fn mettre_a_jour(app: tauri::AppHandle, client: reqwest::Client, forcer: bool) -> Result<usize, String> {
    let n = recharger_depuis_fichier(&app);
    let date = crate::config::lire_json(&app, FICHIER_ZONES).and_then(|v| v["date"].as_u64()).unwrap_or(0);
    if !forcer && n > 0 && maintenant().saturating_sub(date) < FRAICHEUR_S {
        return Ok(n);
    }
    let mut params: crate::dofusdb::Params = Vec::new();
    crate::dofusdb::choisir_champs(&mut params, &["id", "name", "areaId", "customWorldMapId"]);
    let liste = crate::dofusdb::toutes_les_pages(&client, "/subareas", &params, 5000).await?;
    if liste.len() < 100 {
        return Err("Liste des sous-zones de DofusDB incomplète.".into());
    }
    let valeur = serde_json::json!({ "source": ATTRIBUTION, "date": maintenant(), "sous_zones": liste });
    crate::config::ecrire_json(&app, FICHIER_ZONES, &valeur)?;
    let n = recharger_depuis_fichier(&app);
    crate::config::journal(&format!("Mondes : {n} sous-zones de DofusDB chargées"));
    Ok(n)
}

// ---------- Commandes ----------

/// Liste des mondes (pour le sélecteur de la carte et le dessin des tuiles).
#[tauri::command]
pub fn mondes_liste() -> Value {
    serde_json::json!({ "mondes": liste(), "attribution": ATTRIBUTION })
}

/// Retélécharge la table des sous-zones depuis DofusDB.
#[tauri::command]
pub async fn mondes_recharger(app: tauri::AppHandle, etat: tauri::State<'_, crate::Etat>) -> Result<usize, String> {
    mettre_a_jour(app, etat.http.clone(), true).await
}

#[cfg(test)]
mod tests {
    use super::*;

    fn t() -> Table {
        Table::depuis_json(&base_integree())
    }

    #[test]
    fn base_integree_complete() {
        let t = t();
        assert_eq!(t.mondes.len(), 42);
        assert!(t.noms.len() > 90);
        let douze = t.monde(1).unwrap();
        assert_eq!((douze.ox, douze.mw, douze.l), (6480.0, 69.5, 10000.0));
        assert_eq!(douze.echelles.len(), 5);
        assert_eq!(t.monde(2).unwrap().echelles, vec!["0.25", "0.5", "0.75", "1"]);
    }

    #[test]
    fn monde_de_chaque_zone() {
        let t = t();
        let m = |texte: &str| t.detecter(texte).map(|z| (z.nom, z.monde));
        assert_eq!(m("Astrub\n5,-18"), Some(("Astrub".into(), 1)));
        assert_eq!(m("Incarnam\n2,-3"), Some(("Incarnam".into(), 2)), "super-zone « Zone de départ » → Incarnam");
        assert_eq!(m("Enutrosor\n0,0"), Some(("Enutrosor".into(), 13)));
        assert_eq!(m("Srambad"), Some(("Srambad".into(), 14)));
        assert_eq!(m("Xélorium"), Some(("Xélorium".into(), 15)));
        assert_eq!(m("Ecaflipus"), Some(("Ecaflipus".into(), 16)));
        assert_eq!(m("Osavora"), Some(("Osavora".into(), 34)));
        assert_eq!(m("La Source"), Some(("La Source".into(), 42)), "même nom que la carte");
        assert_eq!(m("La Source (Profondeurs Turquoise)"), Some(("Profondeurs Turquoise".into(), 43)), "sous-zone avec sa carte");
        assert_eq!(m("La Source, Jardin Ocre"), Some(("Jardin Ocre".into(), 42)), "sous-zone sans carte → celle de la zone");
        assert_eq!(m("Égouts d'Astrub"), Some(("Égouts d'Astrub".into(), 3)));
        assert_eq!(m("Plan Astral"), Some(("Plan Astral".into(), 0)), "plan sans carte du monde");
        // Bug de Kevin (2026-12-18) : dans l'Enutrosor, le jeu n'écrit que le nom de la sous-zone.
        // Sans la table complète téléchargée, la carte restait sur Astrub.
        assert_eq!(m("Carrière Aurifère\n-3,2"), Some(("Carrière Aurifère".into(), 13)));
        assert_eq!(m("Fort Thune"), Some(("Fort Thune".into(), 13)));
        assert_eq!(m("Catacombres"), Some(("Catacombres".into(), 14)));
        assert_eq!(m("Temple de Kerubim"), Some(("Temple de Kerubim".into(), 16)));
        assert_eq!(m("Village Rhoarim"), Some(("Village Rhoarim".into(), 34)));
        assert_eq!(m("Route des âmes"), Some(("Route des âmes".into(), 2)));
    }

    #[test]
    fn sous_zone_prioritaire_et_texte_abime() {
        let t = t();
        let z = t.detecter("Astrub (Cité d'Astrub)\n5,-18\nNiveau 12").unwrap();
        assert_eq!(z.nom, "Cité d'Astrub");
        assert_eq!(z.monde, 1);
        // Lettres mal lues par la reconnaissance de texte.
        assert_eq!(t.detecter("Enutros0r").map(|z| z.monde), Some(13));
        assert_eq!(t.detecter("Cite d Astrub").map(|z| z.nom), Some("Cité d'Astrub".into()));
        assert_eq!(t.detecter("12,-4"), None, "rien que des coordonnées");
        assert_eq!(t.detecter("Bonjour tout le monde"), None);
        // « Bonta » ne doit pas être trouvé dans « Bontarien » (mot entier).
        assert_eq!(t.detecter("Bontariens").map(|z| z.nom), None);
    }

    #[test]
    fn zone_lue_juste_au_dessus_des_coordonnees() {
        let mut t = t();
        let liste = vec![
            serde_json::json!({"id": 319, "name": {"fr": "Labyrinthe du Minotoror"}, "areaId": 30, "customWorldMapId": 4}),
        ];
        t.ajouter_sous_zones_dofusdb(&liste);
        assert_eq!(t.detecter("Labyrinthe du Minotoror\n-2,3").map(|z| z.monde), Some(4), "le vrai labyrinthe");
        // Bug de Kevin (2026-12-18) : dans l'Enutrosor, un autre texte du coin donnait le labyrinthe.
        let z = t.detecter("Carrière Aurifère\n-3,2\nNiveau 120\nQuête : Labyrinthe du Minotoror").unwrap();
        assert_eq!((z.nom.as_str(), z.monde), ("Carrière Aurifère", 13));
        assert_eq!(t.detecter("Fort Thune\n2,-4\nLabyrinthe du Minotoror").map(|z| z.monde), Some(13));
        assert_eq!(t.detecter("Bonta 14,-58").map(|z| z.nom), Some("Bonta".into()), "zone sur la ligne des coordonnées");
        assert_eq!(t.detecter("Ligne 1\nLigne 2\nLabyrinthe du Minotoror"), None, "sans coordonnées : 2 premières lignes");
    }

    #[test]
    fn homonymes_telecharges_ignores() {
        let mut t = t();
        let liste = vec![
            serde_json::json!({"id": 1, "name": {"fr": "Salle Commune Test"}, "areaId": 53, "customWorldMapId": -1}),
            serde_json::json!({"id": 2, "name": {"fr": "Salle Commune Test"}, "areaId": 0, "customWorldMapId": -1}),
            serde_json::json!({"id": 3, "name": {"fr": "Carrière Aurifère"}, "areaId": 0, "customWorldMapId": -1}),
        ];
        t.ajouter_sous_zones_dofusdb(&liste);
        assert_eq!(t.detecter("Salle Commune Test\n1,1"), None, "deux mondes possibles : on ne devine pas");
        assert_eq!(t.detecter("Carrière Aurifère\n1,1").map(|z| z.monde), Some(13), "la base intégrée n'est pas écrasée");
    }

    #[test]
    fn sous_zones_de_dofusdb() {
        let mut t = t();
        let liste = vec![
            serde_json::json!({"id": 1, "name": {"fr": "Bois de Litneg"}, "areaId": 0, "customWorldMapId": -1}),
            serde_json::json!({"id": 2, "name": {"fr": "Mine Souterraine Test"}, "areaId": 53, "customWorldMapId": -1}),
            serde_json::json!({"id": 3, "name": {"fr": ""}, "areaId": 0}),
        ];
        assert_eq!(t.ajouter_sous_zones_dofusdb(&liste), 2);
        assert_eq!(t.detecter("Bois de Litneg").map(|z| z.monde), Some(1));
        assert_eq!(t.detecter("Mine Souterraine Test").map(|z| z.monde), Some(13));
    }

    #[test]
    fn bornes_des_mondes() {
        let t = t();
        let douze = t.monde(1).unwrap();
        assert!(douze.contient(5, -18), "zaap d'Astrub");
        assert!(douze.contient(-78, -41), "Frigost");
        assert!(!douze.contient(140, 0));
        let incarnam = t.monde(2).unwrap();
        let (x0, x1, y0, y1) = incarnam.bornes();
        assert!(x0 <= -4 && x1 >= 7 && y0 <= -7 && y1 >= 6, "{:?}", incarnam.bornes());
        assert!(!incarnam.contient(5, -18), "les coordonnées d'Astrub n'existent pas dans Incarnam");
    }

    #[test]
    fn correction_du_joueur_prioritaire() {
        let t = t();
        let corr: HashMap<String, u32> = [(cle("Jardin Ocre"), 43)].into();
        let z = appliquer_corrections(t.detecter("La Source, Jardin Ocre"), &corr).unwrap();
        assert_eq!((z.nom.as_str(), z.monde), ("Jardin Ocre", 43));
        let z = appliquer_corrections(t.detecter("Astrub"), &corr).unwrap();
        assert_eq!(z.monde, 1, "les autres zones ne bougent pas");
    }

    #[test]
    fn cle_sans_accents() {
        assert_eq!(cle("  Île d'Otomaï  "), "ile d otomai");
        assert_eq!(cle("Xélorium"), "xelorium");
        assert_eq!(ecart("enutrosor", "enutros0r"), 1);
    }
}

// DofusDB /subareas. Un monde explicite de la carte reste prioritaire.
pub fn monde_sous_zone(id:i64)->Option<i64>{
    static Z:OnceLock<Value>=OnceLock::new();
    let zones=Z.get_or_init(||serde_json::from_str(include_str!("zones_cartes.json")).unwrap());
    let z=zones.get(id.to_string())?;
    let t=table().lock().ok()?;
    let m=z[1].as_u64().filter(|v|*v>0).map(|v|v as u32)
        .or_else(|| t.monde_de_zone.get(&z[0].as_i64()?).copied())?;
    t.monde(m).map(|_|i64::from(m))
}
