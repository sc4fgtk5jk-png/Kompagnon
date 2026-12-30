//! Position du joueur, sans rien lire du jeu.
//!
//! Dofus affiche en permanence, en haut à gauche de sa fenêtre, le nom de la zone et les
//! coordonnées de la carte (« -2,-1 »). Kompagnon regarde ce coin de l'ÉCRAN, comme une
//! capture d'écran, et le fait lire par le moteur de reconnaissance de texte intégré à
//! Windows (Windows.Media.Ocr, le même que l'outil Capture d'écran). Trois sources, la plus
//! récente gagne :
//!
//! 1. l'écran (toutes les 0,7 s, seulement quand une fenêtre Dofus est au premier plan) ;
//! 2. le presse-papier : des coordonnées copiées ailleurs que dans Kompagnon (« [4,-18] »,
//!    « /travel 4,-18 »…) ;
//! 3. la saisie à la main (bouton 📍 de la carte).
//!
//! Rien n'est lu dans la mémoire ni sur le réseau du jeu, et rien ne lui est envoyé :
//! on ne fait que copier des pixels déjà affichés à l'écran.
//!
//! Une position, c'est (monde, x, y) : le monde (Douze, Incarnam, dimensions, La Source…)
//! vient du nom de zone lu dans le même coin (voir mondes.rs), ou du sélecteur de la carte,
//! toujours prioritaire. Chaque lecture reçoit un score de confiance (zone reconnue,
//! coordonnées qui existent dans ce monde, deux lectures identiques). En dessous du seuil,
//! la carte affiche « Position incertaine » en gris au lieu d'un point trompeur ; pendant un
//! combat ou un chargement (rien de lisible), la dernière position fiable reste affichée.

use crate::{config, fenetres};
use serde::Serialize;
use std::collections::HashMap;
use std::sync::Mutex;
use std::time::{Duration, SystemTime, UNIX_EPOCH};
use serde_json::json;
use tauri::{AppHandle, Emitter, Manager, State};

/// Intervalle entre deux lectures de l'écran : rapide quand ça bouge (≈ 2 par seconde),
/// plus lent à l'arrêt (rien n'a changé dans le coin depuis 10 s).
const PAS_MS: u64 = 500;
const PAS_ARRET_MS: u64 = 1500;
const ARRET_APRES_S: u64 = 10;
/// Relecture forcée (même image) : toutes les 3 s si la dernière lecture n'était pas sûre,
/// toutes les 15 s sinon.
const RELIRE_INCERTAIN_S: u64 = 3;
const RELIRE_SUR_S: u64 = 15;
/// Taille de la zone lue (en % de la fenêtre de jeu) : réglée par l'assistant de calibration.
static ZONE_LECTURE: Mutex<(u8, u8)> = Mutex::new((42, 26));
/// Zones essayées par l'assistant de calibration (largeur %, hauteur %), la 1re par défaut.
pub const ZONES_CALIBRATION: [(u8, u8); 4] = [(42, 26), (32, 20), (55, 34), (25, 15)];
/// Nombre de lectures gardées dans le journal de diagnostic.
const JOURNAL_MAX: usize = 50;

/// Une ligne du journal de diagnostic (sans nom de perso : exportable tel quel).
#[derive(Serialize, Clone, Debug, PartialEq)]
pub struct LigneJournal {
    pub date: u64,
    pub coordonnees: Option<(i64, i64)>,
    pub zone: String,
    pub monde: u32,
    pub confiance: u8,
    pub fiable: bool,
    pub source: String,
}

pub fn zone_lecture() -> (u8, u8) {
    *ZONE_LECTURE.lock().unwrap()
}

pub fn regler_zone_lecture(largeur: u8, hauteur: u8) {
    *ZONE_LECTURE.lock().unwrap() = (largeur.clamp(10, 80), hauteur.clamp(8, 60));
}

/// « 1920x1080@144 » : taille de la fenêtre de jeu et échelle de Windows (DPI).
/// Quand elle change, l'assistant de calibration est proposé.
pub fn signature_ecran(largeur: i32, hauteur: i32, dpi: u32) -> String {
    format!("{largeur}x{hauteur}@{dpi}")
}
/// Les coordonnées de Dofus restent dans ces bornes (monde des Douze, îles, Incarnam…).
const BORNE: i64 = 150;

#[derive(Serialize, Clone, Debug, PartialEq)]
pub struct Position {
    pub x: i64,
    pub y: i64,
    /// Carte du monde (1 = Monde des Douze, 2 = Incarnam…, 0 = carte locale sans carte du monde).
    pub monde: u32,
    pub monde_nom: String,
    /// Zone lue à l'écran ("" si aucune).
    pub zone: String,
    /// Score de confiance de 0 à 100.
    pub confiance: u8,
    /// Vrai si le score atteint le seuil : sinon la carte affiche « Position incertaine ».
    pub fiable: bool,
    /// « ecran », « presse-papier » ou « manuel ».
    pub source: String,
    /// Perso de la fenêtre lue ("" si inconnu).
    pub perso: String,
    /// Secondes depuis 1970.
    pub date: u64,
}

#[derive(Default)]
pub struct EtatPosition {
    pub derniere: Mutex<Option<Position>>,
    pub par_perso: Mutex<HashMap<String, Position>>,
    /// Dernière position fiable (reprise pendant les combats et les chargements).
    pub derniere_fiable: Mutex<Option<Position>>,
    /// Monde de la dernière lecture fiable (sert quand la zone n'est pas lisible).
    pub monde_courant: Mutex<u32>,
    /// 50 dernières lectures (score compris), pour le diagnostic.
    pub journal: Mutex<std::collections::VecDeque<LigneJournal>>,
    /// Signature d'écran déjà signalée (pour ne proposer la calibration qu'une fois).
    pub signature_signalee: Mutex<String>,
    /// Ce que la dernière lecture de l'écran a donné (pour le diagnostic).
    pub dernier_texte: Mutex<String>,
}

fn maintenant() -> u64 {
    SystemTime::now().duration_since(UNIX_EPOCH).map(|d| d.as_secs()).unwrap_or(0)
}

// ---------- Lecture du texte (testable partout) ----------

/// Remet d'aplomb ce que la reconnaissance de texte confond souvent.
fn normaliser(texte: &str) -> String {
    texte
        .chars()
        .map(|c| match c {
            '−' | '–' | '—' | '‐' | '‑' | '_' | '~' => '-',
            ';' | '.' | '·' | '‚' | '،' => ',',
            _ => c,
        })
        .collect()
}

/// Un entier signé de 1 à 3 chiffres au début de `s` (espaces permis après le signe).
fn entier_signe(s: &[char]) -> Option<(i64, usize)> {
    let mut i = 0;
    let mut negatif = false;
    if i < s.len() && s[i] == '-' {
        negatif = true;
        i += 1;
        while i < s.len() && s[i] == ' ' {
            i += 1;
        }
    }
    let debut = i;
    while i < s.len() && s[i].is_ascii_digit() {
        i += 1;
    }
    let n = i - debut;
    if n == 0 || n > 3 {
        return None;
    }
    let v: i64 = s[debut..i].iter().collect::<String>().parse().ok()?;
    Some((if negatif { -v } else { v }, i))
}

/// Toutes les paires « x,y » d'une ligne (le séparateur peut être entouré d'espaces).
fn paires(ligne: &str) -> Vec<(i64, i64)> {
    let s: Vec<char> = normaliser(ligne).chars().collect();
    let mut r = Vec::new();
    let mut i = 0;
    while i < s.len() {
        let colle_a_un_chiffre = i > 0 && s[i - 1].is_ascii_digit();
        if !colle_a_un_chiffre && (s[i] == '-' || s[i].is_ascii_digit()) {
            if let Some((x, mut j)) = entier_signe(&s[i..]) {
                j += i;
                while j < s.len() && s[j] == ' ' {
                    j += 1;
                }
                if j < s.len() && s[j] == ',' {
                    j += 1;
                    while j < s.len() && s[j] == ' ' {
                        j += 1;
                    }
                    if let Some((y, k)) = entier_signe(&s[j..]) {
                        let fin = j + k;
                        let suivi_d_un_chiffre = fin < s.len() && s[fin].is_ascii_digit();
                        if !suivi_d_un_chiffre && x.abs() <= BORNE && y.abs() <= BORNE {
                            r.push((x, y));
                            i = fin;
                            continue;
                        }
                    }
                }
            }
        }
        i += 1;
    }
    r
}

/// Coordonnées lues dans le coin de l'écran de Dofus. On préfère une ligne qui ne contient
/// que la paire (« -2,-1 ») à une paire perdue au milieu d'un texte.
pub fn lire_coordonnees(texte: &str) -> Option<(i64, i64)> {
    let mut seule: Option<(i64, i64)> = None;
    let mut autre: Option<(i64, i64)> = None;
    for ligne in texte.lines() {
        let p = paires(ligne);
        if p.is_empty() {
            continue;
        }
        let reste: String = normaliser(ligne).chars().filter(|c| c.is_alphabetic()).collect();
        if reste.len() <= 2 && seule.is_none() {
            seule = Some(p[0]);
        } else if autre.is_none() {
            autre = Some(p[0]);
        }
    }
    seule.or(autre)
}

/// Coordonnées copiées dans le presse-papier : « /travel 4,-18 », « [4,-18] », « 4,-18 »,
/// ou un lien de position collé depuis le chat. Un long texte qui contient une paire
/// par hasard (un prix « 1,5 »…) ne compte pas.
pub fn coordonnees_presse_papier(texte: &str) -> Option<(i64, i64)> {
    let t = texte.trim();
    if t.is_empty() || t.chars().count() > 40 || t.contains('\n') {
        return None;
    }
    let bas = t.to_lowercase();
    let net = bas.trim_start_matches("/travel").trim_start_matches("/tp").trim();
    let net = net.trim_start_matches('[').trim_end_matches(']').trim();
    let p = paires(net);
    if p.len() != 1 {
        return None;
    }
    // Pas d'autres chiffres autour (« 1,2,3 », une date…).
    let chiffres = |t: &str| t.chars().filter(|c| c.is_ascii_digit()).count();
    if chiffres(net) != chiffres(&format!("{}{}", p[0].0.abs(), p[0].1.abs())) {
        return None;
    }
    // Ce qui reste autour de la paire doit être court (nom de carte éventuel exclu).
    let chiffres_et_signes = net.chars().filter(|c| c.is_ascii_digit() || *c == '-' || *c == ',' || *c == ' ').count();
    if chiffres_et_signes * 2 < net.chars().count() && !bas.starts_with("/travel") && !t.starts_with('[') {
        return None;
    }
    Some(p[0])
}

// ---------- Préparation de l'image (testable partout) ----------

/// Image BGRA, lignes de haut en bas.
#[derive(Clone)]
pub struct Image {
    pub l: u32,
    pub h: u32,
    pub bgra: Vec<u8>,
}

/// Agrandit (×2) et passe en noir sur blanc : le texte clair de Dofus (blanc, beige) devient
/// noir, tout le reste blanc. La reconnaissance de texte lit bien mieux ainsi.
pub fn texte_clair_en_noir(img: &Image, seuil: u8) -> Image {
    let (l, h) = (img.l as usize, img.h as usize);
    let (l2, h2) = (l * 2, h * 2);
    let mut sortie = vec![255u8; l2 * h2 * 4];
    for y in 0..h {
        for x in 0..l {
            let i = (y * l + x) * 4;
            let (b, g, r) = (img.bgra[i] as u32, img.bgra[i + 1] as u32, img.bgra[i + 2] as u32);
            let lum = (r * 299 + g * 587 + b * 114) / 1000;
            let max = r.max(g).max(b);
            let min = r.min(g).min(b);
            // Clair et peu coloré = texte de l'interface.
            let texte = lum >= seuil as u32 && max - min < 90;
            let v = if texte { 0 } else { 255 };
            for dy in 0..2 {
                for dx in 0..2 {
                    let j = ((y * 2 + dy) * l2 + x * 2 + dx) * 4;
                    sortie[j] = v;
                    sortie[j + 1] = v;
                    sortie[j + 2] = v;
                    sortie[j + 3] = 255;
                }
            }
        }
    }
    Image { l: l2 as u32, h: h2 as u32, bgra: sortie }
}

/// Agrandit (×2) sans rien changer d'autre.
pub fn agrandir(img: &Image) -> Image {
    let (l, h) = (img.l as usize, img.h as usize);
    let l2 = l * 2;
    let mut sortie = vec![0u8; l2 * h * 2 * 4];
    for y in 0..h * 2 {
        for x in 0..l2 {
            let i = ((y / 2) * l + x / 2) * 4;
            let j = (y * l2 + x) * 4;
            sortie[j..j + 4].copy_from_slice(&img.bgra[i..i + 4]);
            sortie[j + 3] = 255;
        }
    }
    Image { l: l2 as u32, h: (h * 2) as u32, bgra: sortie }
}

/// Le rectangle couvre-t-il plus de 60 % de l'image ? (on ne blanchit pas tout le coin)
pub fn couvre_presque_tout(l: i32, h: i32, x0: i32, y0: i32, x1: i32, y1: i32) -> bool {
    let (x0, y0, x1, y1) = (x0.clamp(0, l), y0.clamp(0, h), x1.clamp(0, l), y1.clamp(0, h));
    let aire = ((x1 - x0).max(0) as i64) * ((y1 - y0).max(0) as i64);
    aire * 10 > (l as i64) * (h as i64) * 6
}

/// Peint en blanc un rectangle de l'image (coordonnées de l'image, bornées).
pub fn blanchir(img: &mut Image, x0: i32, y0: i32, x1: i32, y1: i32) {
    let (l, h) = (img.l as i32, img.h as i32);
    let (x0, y0, x1, y1) = (x0.clamp(0, l), y0.clamp(0, h), x1.clamp(0, l), y1.clamp(0, h));
    for y in y0..y1 {
        for x in x0..x1 {
            let i = ((y * l + x) * 4) as usize;
            img.bgra[i..i + 4].copy_from_slice(&[255, 255, 255, 255]);
        }
    }
}

/// Empreinte grossière d'une image : si elle n'a pas changé, inutile de relire.
pub fn empreinte(img: &Image) -> u64 {
    let mut h: u64 = 1469598103934665603;
    for (n, octet) in img.bgra.iter().enumerate() {
        // Tous les pixels (avant 0.59.7 : 1 sur 7, et un nom de zone fin pouvait changer sans
        // changer l'empreinte : la carte restait sur le donjon ou la dimension quittée).
        if n % 4 == 3 {
            continue;
        }
        h ^= (*octet as u64) >> 3;
        h = h.wrapping_mul(1099511628211);
    }
    h
}

/// Fichier BMP (pour « Voir ce que Kompagnon lit »).
pub fn en_bmp(img: &Image) -> Vec<u8> {
    let taille_pixels = (img.l * img.h * 4) as usize;
    let mut v = Vec::with_capacity(54 + taille_pixels);
    v.extend_from_slice(b"BM");
    v.extend_from_slice(&((54 + taille_pixels) as u32).to_le_bytes());
    v.extend_from_slice(&[0, 0, 0, 0]);
    v.extend_from_slice(&54u32.to_le_bytes());
    v.extend_from_slice(&40u32.to_le_bytes());
    v.extend_from_slice(&(img.l as i32).to_le_bytes());
    v.extend_from_slice(&(-(img.h as i32)).to_le_bytes());
    v.extend_from_slice(&1u16.to_le_bytes());
    v.extend_from_slice(&32u16.to_le_bytes());
    v.extend_from_slice(&[0u8; 24]);
    v.extend_from_slice(&img.bgra);
    v
}

// ---------- Monde et score de confiance (testables partout) ----------

/// Score minimal pour afficher la position comme sûre.
pub const SEUIL_CONFIANCE: u8 = 70;
const POIDS_ZONE: u8 = 30;
const POIDS_COORDONNEES: u8 = 40;
const POIDS_STABLE: u8 = 30;

/// Monde retenu : le sélecteur de la carte d'abord, puis la zone lue, puis le monde courant.
pub fn choisir_monde(force: u32, zone: Option<&crate::mondes::ZoneLue>, courant: u32) -> u32 {
    if force > 0 {
        force
    } else if let Some(z) = zone {
        z.monde
    } else {
        courant
    }
}

/// Monde de référence d'une lecture de l'écran sans zone reconnue. Hors d'Incarnam, c'est le
/// Monde des Douze : les noms des dimensions, de La Source et des souterrains sont tous dans la
/// base intégrée, donc une zone inconnue n'en fait pas partie. Avant la 0.56.5, la carte restait
/// sur l'Enutrosor après en être sorti (bug vu par Kevin le 2026-12-18). Le presse-papier et le
/// 📍 gardent, eux, le monde courant.
pub fn courant_sans_zone(zone: Option<&crate::mondes::ZoneLue>, courant: u32) -> u32 {
    if zone.is_some() || courant == crate::mondes::MONDE_INCARNAM {
        courant
    } else {
        crate::mondes::MONDE_DOUZE
    }
}

/// Ces coordonnées existent-elles dans ce monde ? (monde 0 ou inconnu : bornes générales)
pub fn coordonnees_valides(monde: Option<&crate::mondes::Monde>, x: i64, y: i64) -> bool {
    match monde {
        Some(m) => m.contient(x, y),
        None => x.abs() <= BORNE && y.abs() <= BORNE,
    }
}

/// Score d'une lecture : zone reconnue (30), coordonnées valides dans le monde (40),
/// même lecture que la précédente (30).
pub fn confiance(zone_connue: bool, coordonnees_ok: bool, stable: bool) -> u8 {
    (if zone_connue { POIDS_ZONE } else { 0 })
        + (if coordonnees_ok { POIDS_COORDONNEES } else { 0 })
        + (if stable { POIDS_STABLE } else { 0 })
}

/// Monde, score et fiabilité d'une lecture de l'écran.
pub fn evaluer(
    x: i64,
    y: i64,
    zone: Option<&crate::mondes::ZoneLue>,
    stable: bool,
    force: u32,
    courant: u32,
) -> (u32, u8, bool) {
    let monde = choisir_monde(force, zone, courant);
    // Zone lue d'un autre monde que celui choisi à la main : elle ne compte pas.
    let zone_connue = zone.is_some_and(|z| force == 0 || z.monde == force);
    let ok = coordonnees_valides(crate::mondes::monde(monde).as_ref(), x, y);
    let score = confiance(zone_connue, ok, stable);
    (monde, score, score >= SEUIL_CONFIANCE && ok)
}

// ---------- Publication ----------

fn nouvelle_position(x: i64, y: i64, monde: u32, zone: &str, confiance: u8, fiable: bool, source: &str, perso: &str) -> Position {
    let monde_nom = crate::mondes::monde(monde).map(|m| m.nom).unwrap_or_else(|| "Carte locale".into());
    Position {
        x,
        y,
        monde,
        monde_nom,
        zone: zone.into(),
        confiance,
        fiable,
        source: source.into(),
        perso: perso.into(),
        date: maintenant(),
    }
}

fn publier(app: &AppHandle, p: Position) {
    let etat = app.state::<EtatPosition>();
    {
        let mut d = etat.derniere.lock().unwrap();
        if let Some(a) = d.as_ref() {
            if a.x == p.x && a.y == p.y && a.monde == p.monde && a.perso == p.perso && a.source == p.source && a.fiable == p.fiable {
                return;
            }
        }
        *d = Some(p.clone());
    }
    if p.fiable {
        *etat.derniere_fiable.lock().unwrap() = Some(p.clone());
        *etat.monde_courant.lock().unwrap() = p.monde;
    }
    if !p.perso.is_empty() {
        etat.par_perso.lock().unwrap().insert(p.perso.clone(), p.clone());
    }
    let _ = app.emit("position-joueur", p);
}

fn noter_journal(app: &AppHandle, ligne: LigneJournal) {
    let etat = app.state::<EtatPosition>();
    let mut j = etat.journal.lock().unwrap();
    if j.back().is_some_and(|d| d.coordonnees == ligne.coordonnees && d.zone == ligne.zone && d.fiable == ligne.fiable && d.source == ligne.source) {
        return;
    }
    j.push_back(ligne);
    while j.len() > JOURNAL_MAX {
        j.pop_front();
    }
}

/// Monde choisi à la main (0 = automatique) et monde courant.
fn mondes_actuels(app: &AppHandle) -> (u32, u32) {
    let force = app.state::<crate::Etat>().config.lock().unwrap().monde_force;
    let courant = *app.state::<EtatPosition>().monde_courant.lock().unwrap();
    (force, if courant == 0 && force == 0 { crate::mondes::MONDE_DOUZE } else { courant })
}

/// Position venue d'ailleurs que l'écran (presse-papier, 📍) : pas de zone, mais un geste
/// volontaire du joueur (compte comme une lecture stable).
fn publier_hors_ecran(app: &AppHandle, x: i64, y: i64, source: &str, perso: &str) {
    let (force, courant) = mondes_actuels(app);
    let (monde, mut score, mut fiable) = evaluer(x, y, None, true, force, courant);
    if source == "manuel" {
        score = 100;
        fiable = true;
    }
    noter_journal(app, LigneJournal { date: maintenant(), coordonnees: Some((x, y)), zone: String::new(), monde, confiance: score, fiable, source: source.into() });
    publier(app, nouvelle_position(x, y, monde, "", score, fiable, source, perso));
}

fn perso_devant() -> (Option<fenetres::FenetreDofus>, String) {
    let Some(h) = fenetres::fenetre_devant() else { return (None, String::new()) };
    let Some(f) = fenetres::decrire(h) else { return (None, String::new()) };
    let perso = fenetres::nom_depuis_titre(&f.titre).unwrap_or_default();
    (Some(f), perso)
}

/// Lit le coin de la fenêtre au premier plan. Renvoie le texte lu et l'image capturée.
fn lire_fenetre(f: &fenetres::FenetreDofus, moteur: &mut Option<imp::Moteur>) -> Result<(String, Image), String> {
    lire_fenetre_detail(f, moteur, None)
}

/// Comme lire_fenetre, en notant chaque essai (préparation, texte lu ou erreur) pour le diagnostic.
fn lire_fenetre_detail(
    f: &fenetres::FenetreDofus,
    moteur: &mut Option<imp::Moteur>,
    mut essais: Option<&mut Vec<String>>,
) -> Result<(String, Image), String> {
    let img = imp::capturer_coin(f.hwnd).ok_or("Capture du coin de la fenêtre impossible (fenêtre réduite ?)")?;
    if moteur.is_none() {
        *moteur = Some(imp::Moteur::nouveau()?);
    }
    let m = moteur.as_ref().unwrap();
    // Plusieurs préparations, de la plus sûre à la plus large ; on garde la 1re qui donne des
    // coordonnées. (Avant la 0.56.1 : 2 essais seulement, et sur un grand écran l'image dépassait
    // la taille maximale de la reconnaissance de Windows, 2 600 px : rien n'était lu.)
    let mut premier = String::new();
    const NOMS: [&str; 5] = ["texte clair (seuil 170)", "texte clair (seuil 200)", "texte clair (seuil 135)", "image ×2", "image brute"];
    for (i, variante) in variantes(&img).into_iter().enumerate() {
        let v = dans_la_limite(variante);
        let lu = m.lire(&v);
        if let Some(e) = essais.as_deref_mut() {
            let detail = match &lu {
                Ok(t) if t.trim().is_empty() => "(rien lu)".to_string(),
                Ok(t) => t.replace('\n', " | "),
                Err(err) => format!("ERREUR de la reconnaissance : {err}"),
            };
            e.push(format!("{} — {}×{} px : {}", NOMS.get(i).unwrap_or(&"?"), v.l, v.h, detail));
        }
        if let Err(err) = &lu {
            crate::config::journal(&format!("Position : la reconnaissance de texte a échoué ({err})"));
        }
        let t = lu.unwrap_or_default();
        if lire_coordonnees(&t).is_some() {
            if i > 0 {
                crate::config::journal(&format!("Position : coordonnées lues à la préparation n°{}", i + 1));
            }
            return Ok((t, img));
        }
        if premier.trim().is_empty() {
            premier = t;
        }
    }
    Ok((premier, img))
}

/// Taille maximale d'image acceptée par la reconnaissance de texte de Windows.
pub const OCR_MAX_PX: u32 = 2600;

/// Préparations essayées dans l'ordre : texte clair isolé (3 seuils), image brute ×2, ×1.
pub fn variantes(img: &Image) -> Vec<Image> {
    vec![
        texte_clair_en_noir(img, 170),
        texte_clair_en_noir(img, 200),
        texte_clair_en_noir(img, 135),
        agrandir(img),
        img.clone(),
    ]
}

/// Réduit l'image (moitié par moitié) tant qu'elle dépasse la limite de la reconnaissance.
pub fn dans_la_limite(mut img: Image) -> Image {
    while img.l > OCR_MAX_PX || img.h > OCR_MAX_PX {
        img = reduire_moitie(&img);
    }
    img
}

pub fn reduire_moitie(img: &Image) -> Image {
    let (l, h) = ((img.l / 2).max(1) as usize, (img.h / 2).max(1) as usize);
    let src_l = img.l as usize;
    let mut sortie = vec![0u8; l * h * 4];
    for y in 0..h {
        for x in 0..l {
            let i = ((y * 2) * src_l + x * 2) * 4;
            let j = (y * l + x) * 4;
            sortie[j..j + 4].copy_from_slice(&img.bgra[i..i + 4]);
        }
    }
    Image { l: l as u32, h: h as u32, bgra: sortie }
}

pub fn demarrer(app: AppHandle) {
    let _ = std::thread::Builder::new().name("position-joueur".into()).spawn(move || {
        imp::preparer_fil();
        let mut moteur: Option<imp::Moteur> = None;
        let mut moteur_en_panne = false;
        let mut derniere_empreinte = 0u64;
        let mut derniere_vie = std::time::Instant::now() - std::time::Duration::from_secs(10);
        let mut derniere_lecture: Option<(i64, i64)> = None;
        let mut derniere_zone: Option<crate::mondes::ZoneLue> = None;
        let mut precedente: Option<(i64, i64)> = None;
        let mut detecteur = crate::donjons::Detecteur::default();
        let mut dans_donjon = false;
        let mut dernier_changement = std::time::Instant::now();
        // Relecture de secours même si l'image semble identique : souvent tant que la dernière
        // lecture n'était pas sûre (sortie de donjon, de dimension, fin de chargement).
        let mut derniere_ocr = std::time::Instant::now();
        let mut derniere_sure = false;
        {
            let etat_app = app.state::<crate::Etat>();
            let c = etat_app.config.lock().unwrap();
            regler_zone_lecture(c.lecture_largeur, c.lecture_hauteur);
            crate::mondes::definir_corrections(&c.mondes_corriges);
        }
        let mut seq_presse_papier = imp::sequence_presse_papier();
        loop {
            let pas = if dernier_changement.elapsed().as_secs() >= ARRET_APRES_S { PAS_ARRET_MS } else { PAS_MS };
            std::thread::sleep(Duration::from_millis(pas));
            let auto = app.state::<crate::Etat>().config.lock().unwrap().position_auto;

            // Presse-papier : des coordonnées copiées ailleurs que dans Kompagnon.
            let seq = imp::sequence_presse_papier();
            if seq != seq_presse_papier {
                seq_presse_papier = seq;
                if let Some(t) = imp::lire_presse_papier() {
                    if !fenetres::copie_par_kompagnon(&t) {
                        if let Some((x, y)) = coordonnees_presse_papier(&t) {
                            let (_, perso) = perso_devant();
                            publier_hors_ecran(&app, x, y, "presse-papier", &perso);
                        }
                    }
                }
            }

            if !auto || moteur_en_panne {
                continue;
            }
            let (f, perso) = perso_devant();
            let Some(f) = f.filter(|f| f.jeu == "Dofus") else {
                // Dofus pas au premier plan (Kompagnon ouvert par-dessus…) : rien à lire, mais
                // ce n'est pas une panne. Le bouton de la carte garde son dernier état.
                if derniere_vie.elapsed() >= std::time::Duration::from_secs(3) {
                    derniere_vie = std::time::Instant::now();
                    let _ = app.emit("position-lecture", serde_json::json!({ "pause": true }));
                }
                continue;
            };
            verifier_signature(&app, f.hwnd);
            let Some(img) = imp::capturer_coin(f.hwnd) else { continue };
            let e = empreinte(&img);
            let delai_relecture = if derniere_sure { RELIRE_SUR_S } else { RELIRE_INCERTAIN_S };
            if e != derniere_empreinte || derniere_ocr.elapsed().as_secs() >= delai_relecture {
                if e != derniere_empreinte {
                    dernier_changement = std::time::Instant::now();
                }
                derniere_empreinte = e;
                derniere_ocr = std::time::Instant::now();
                match lire_fenetre(&f, &mut moteur) {
                    Ok((texte, _)) => {
                        derniere_lecture = lire_coordonnees(&texte);
                        derniere_zone = crate::mondes::detecter(&texte);
                        *app.state::<EtatPosition>().dernier_texte.lock().unwrap() = texte;
                        let (force, courant) = mondes_actuels(&app);
                        let courant = courant_sans_zone(derniere_zone.as_ref(), courant);
                        let (monde, score, fiable) = match derniere_lecture {
                            Some((x, y)) => evaluer(x, y, derniere_zone.as_ref(), precedente == Some((x, y)), force, courant),
                            None => (choisir_monde(force, derniere_zone.as_ref(), courant), 0, false),
                        };
                        derniere_sure = fiable && derniere_zone.is_some();
                        noter_journal(
                            &app,
                            LigneJournal {
                                date: maintenant(),
                                coordonnees: derniere_lecture,
                                zone: derniere_zone.as_ref().map(|z| z.nom.clone()).unwrap_or_default(),
                                monde,
                                confiance: score,
                                fiable,
                                source: "ecran".into(),
                            },
                        );
                    }
                    Err(e) => {
                        config::journal(&format!("Position auto coupée : {e}"));
                        moteur_en_panne = true;
                        continue;
                    }
                }
            }
            // Détection de donjon : seulement d'après le nom de zone lu (2 lectures de suite).
            let mode = app.state::<crate::Etat>().config.lock().unwrap().donjon_detection.clone();
            if mode == "desactive" {
                if dans_donjon {
                    dans_donjon = false;
                    detecteur = crate::donjons::Detecteur::default();
                    let _ = app.emit("donjon-detecte", serde_json::Value::Null);
                }
            } else if let Some(z) = derniere_zone.as_ref() {
                if let Some(changement) = detecteur.lire(crate::donjons::donjon_de_zone(&z.nom)) {
                    dans_donjon = changement.is_some();
                    match changement {
                        Some((id, nom)) => {
                            config::journal(&format!("Donjon repéré : {nom}"));
                            let auto = mode == "auto";
                            let _ = app.emit("donjon-detecte", serde_json::json!({ "id": id, "nom": nom, "suggere": !auto }));
                            if auto {
                                crate::donjon_ouvrir_fiche(app.clone(), id);
                            }
                        }
                        None => {
                            let _ = app.emit("donjon-detecte", serde_json::Value::Null);
                            // Sortie de donjon : relire tout de suite pour retrouver la carte.
                            derniere_sure = false;
                            derniere_empreinte = 0;
                        }
                    }
                }
            }
            // Rien de lisible (combat, chargement) : la dernière position fiable reste.
            let Some((x, y)) = derniere_lecture else {
                precedente = None;
                continue;
            };
            let stable = precedente == Some((x, y));
            precedente = Some((x, y));
            let (force, courant) = mondes_actuels(&app);
            let courant = courant_sans_zone(derniere_zone.as_ref(), courant);
            let (monde, score, fiable) = evaluer(x, y, derniere_zone.as_ref(), stable, force, courant);
            // Signe de vie pour le bouton d'état de la carte (toutes les 3 s au plus) : la position
            // n'est republiée que si elle change, et le bouton passait au rouge sur place.
            if derniere_vie.elapsed() >= std::time::Duration::from_secs(3) {
                derniere_vie = std::time::Instant::now();
                let _ = app.emit("position-lecture", serde_json::json!({ "fiable": fiable, "monde": monde, "x": x, "y": y }));
            }
            // Première lecture d'une nouvelle case pas encore sûre : on attend la suivante
            // (pas de point gris qui clignote pendant 0,7 s).
            if !fiable && !stable {
                continue;
            }
            let zone = derniere_zone.as_ref().map(|z| z.nom.as_str()).unwrap_or("");
            publier(&app, nouvelle_position(x, y, monde, zone, score, fiable, "ecran", &perso));
        }
    });
}

// ---------- Commandes ----------

#[tauri::command]
pub fn position_actuelle(etat: State<'_, EtatPosition>, perso: Option<String>) -> Option<Position> {
    if let Some(p) = perso.filter(|p| !p.is_empty()) {
        if let Some(pos) = etat.par_perso.lock().unwrap().get(&p) {
            return Some(pos.clone());
        }
    }
    etat.derniere.lock().unwrap().clone()
}

/// « Je suis ici » : position donnée à la main sur la carte.
#[tauri::command]
pub fn position_definir(app: AppHandle, x: i64, y: i64) -> Result<(), String> {
    if x.abs() > BORNE || y.abs() > BORNE {
        return Err("Coordonnées hors de la carte.".into());
    }
    let (_, perso) = perso_devant();
    let perso = if perso.is_empty() {
        app.state::<EtatPosition>().derniere.lock().unwrap().as_ref().map(|p| p.perso.clone()).unwrap_or_default()
    } else {
        perso
    };
    publier_hors_ecran(&app, x, y, "manuel", &perso);
    Ok(())
}

/// Propose l'assistant de calibration si la taille de la fenêtre de jeu ou l'échelle de
/// Windows a changé depuis la dernière calibration (ou s'il n'y en a jamais eu).
fn verifier_signature(app: &AppHandle, hwnd: isize) {
    let Some((l, h, dpi)) = imp::taille_et_dpi(hwnd) else { return };
    let sig = signature_ecran(l, h, dpi);
    let connue = app.state::<crate::Etat>().config.lock().unwrap().calibration_ecran.clone();
    if connue == sig {
        return;
    }
    let etat = app.state::<EtatPosition>();
    let mut signalee = etat.signature_signalee.lock().unwrap();
    if *signalee == sig {
        return;
    }
    *signalee = sig.clone();
    let _ = app.emit("calibration-conseillee", json!({ "ecran": sig, "premiere": connue.is_empty() }));
}

#[derive(Serialize, Clone, Debug)]
pub struct EssaiCalibration {
    pub largeur: u8,
    pub hauteur: u8,
    pub texte: String,
    pub coordonnees: Option<(i64, i64)>,
    pub zone: Option<crate::mondes::ZoneLue>,
    pub retenu: bool,
}

/// Note d'un essai : coordonnées lues (2) + zone reconnue (1).
pub fn note_essai(coordonnees: bool, zone: bool) -> u8 {
    (if coordonnees { 2 } else { 0 }) + (if zone { 1 } else { 0 })
}

/// Index de l'essai retenu : la meilleure note, le premier en cas d'égalité ; aucun si rien lu.
pub fn meilleur_essai(notes: &[u8]) -> Option<usize> {
    let max = *notes.iter().max()?;
    if max < 2 {
        return None;
    }
    notes.iter().position(|&n| n == max)
}

/// Assistant de calibration : essaie plusieurs tailles de zone sur la fenêtre Dofus au
/// premier plan, garde celle qui lit le mieux coordonnées + nom de zone, et retient
/// l'écran (taille + échelle de Windows) pour ne redemander qu'en cas de changement.
#[tauri::command]
pub async fn position_calibrer(app: AppHandle) -> Result<Vec<EssaiCalibration>, String> {
    let app2 = app.clone();
    let essais = tauri::async_runtime::spawn_blocking(move || -> Result<(Vec<EssaiCalibration>, String), String> {
        imp::preparer_fil();
        let (f, _) = perso_devant();
        let f = f.ok_or("Aucune fenêtre Dofus au premier plan : clique sur ta fenêtre de jeu pendant le compte à rebours.")?;
        let (l, h, dpi) = imp::taille_et_dpi(f.hwnd).ok_or("Fenêtre de jeu réduite ou trop petite.")?;
        let mut moteur = None;
        let avant = zone_lecture();
        let mut essais = Vec::new();
        for (zl, zh) in ZONES_CALIBRATION {
            regler_zone_lecture(zl, zh);
            let (texte, _) = match lire_fenetre(&f, &mut moteur) {
                Ok(r) => r,
                Err(e) => {
                    regler_zone_lecture(avant.0, avant.1);
                    return Err(e);
                }
            };
            essais.push(EssaiCalibration {
                largeur: zl,
                hauteur: zh,
                coordonnees: lire_coordonnees(&texte),
                zone: crate::mondes::detecter(&texte),
                texte,
                retenu: false,
            });
        }
        let notes: Vec<u8> = essais.iter().map(|e| note_essai(e.coordonnees.is_some(), e.zone.is_some())).collect();
        match meilleur_essai(&notes) {
            Some(i) => {
                essais[i].retenu = true;
                regler_zone_lecture(essais[i].largeur, essais[i].hauteur);
            }
            None => regler_zone_lecture(avant.0, avant.1),
        }
        Ok((essais, signature_ecran(l, h, dpi)))
    })
    .await
    .map_err(|_| "Calibration interrompue.".to_string())??;
    let (essais, sig) = essais;
    if let Some(e) = essais.iter().find(|e| e.retenu) {
        let etat = app2.state::<crate::Etat>();
        let mut c = etat.config.lock().unwrap();
        c.lecture_largeur = e.largeur;
        c.lecture_hauteur = e.hauteur;
        c.calibration_ecran = sig.clone();
        config::sauver(&app2, &c)?;
        config::journal(&format!("Calibration de la position : zone {} % × {} %, écran {sig}", e.largeur, e.hauteur));
    }
    Ok(essais)
}

/// Journal de diagnostic : les 50 dernières lectures (sans nom de perso).
#[tauri::command]
pub fn position_journal(etat: State<'_, EtatPosition>) -> Vec<LigneJournal> {
    etat.journal.lock().unwrap().iter().cloned().collect()
}

/// « Corriger » : cette zone est dans ce monde (retenu pour la suite), et la position
/// affichée passe tout de suite dans ce monde.
#[tauri::command]
pub fn position_corriger(app: AppHandle, zone: String, monde: u32) -> Result<(), String> {
    if crate::mondes::monde(monde).is_none() {
        return Err("Monde inconnu.".into());
    }
    {
        let etat = app.state::<crate::Etat>();
        let mut c = etat.config.lock().unwrap();
        if !zone.trim().is_empty() {
            c.mondes_corriges.insert(zone.trim().to_string(), monde);
            crate::mondes::definir_corrections(&c.mondes_corriges);
        }
        config::sauver(&app, &c)?;
    }
    let etat = app.state::<EtatPosition>();
    *etat.monde_courant.lock().unwrap() = monde;
    let derniere = etat.derniere.lock().unwrap().clone();
    if let Some(p) = derniere {
        let force = app.state::<crate::Etat>().config.lock().unwrap().monde_force;
        let z = crate::mondes::ZoneLue { nom: p.zone.clone(), monde };
        let zone_lue = if p.zone.is_empty() { None } else { Some(&z) };
        let (m, score, fiable) = evaluer(p.x, p.y, zone_lue, true, force, monde);
        publier(&app, nouvelle_position(p.x, p.y, m, &p.zone, score, fiable, &p.source, &p.perso));
    }
    Ok(())
}

/// Coordonnées actuellement dans le presse-papier (« /travel 4,-18 », « [4,-18] »…), pour
/// le panneau des portails (bouton « 📋 Coller »).
#[tauri::command]
pub fn presse_papier_coordonnees() -> Option<(i64, i64)> {
    imp::lire_presse_papier().and_then(|t| coordonnees_presse_papier(&t))
}

/// Corrections retenues (zone → monde), pour la liste « Mes corrections » de la carte.
#[tauri::command]
pub fn position_corrections(etat: State<'_, crate::Etat>) -> std::collections::BTreeMap<String, u32> {
    etat.config.lock().unwrap().mondes_corriges.clone()
}

/// Oublie une correction (zone mal lue rattachée par erreur à un monde).
#[tauri::command]
pub fn position_oublier_correction(app: AppHandle, zone: String) -> Result<(), String> {
    let etat = app.state::<crate::Etat>();
    let mut c = etat.config.lock().unwrap();
    c.mondes_corriges.remove(&zone);
    crate::mondes::definir_corrections(&c.mondes_corriges);
    config::sauver(&app, &c)
}

/// Sélecteur de monde de la carte (0 = automatique, d'après le nom de zone lu).
/// Toujours prioritaire sur la lecture de l'écran.
#[tauri::command]
pub fn position_monde(app: AppHandle, monde: u32) -> Result<(), String> {
    if monde != 0 && crate::mondes::monde(monde).is_none() {
        return Err("Monde inconnu.".into());
    }
    let etat_app = app.state::<crate::Etat>();
    {
        let mut c = etat_app.config.lock().unwrap();
        c.monde_force = monde;
        config::sauver(&app, &c)?;
    }
    // La position affichée passe tout de suite dans le monde choisi.
    let etat = app.state::<EtatPosition>();
    if monde != 0 {
        *etat.monde_courant.lock().unwrap() = monde;
    }
    let derniere = etat.derniere.lock().unwrap().clone();
    if let Some(p) = derniere {
        let (force, courant) = mondes_actuels(&app);
        let zone = if p.zone.is_empty() { None } else { crate::mondes::detecter(&p.zone) };
        let (m, score, fiable) = evaluer(p.x, p.y, zone.as_ref(), true, force, courant);
        let score = if p.source == "manuel" { 100 } else { score };
        publier(&app, nouvelle_position(p.x, p.y, m, &p.zone, score, fiable || p.source == "manuel", &p.source, &p.perso));
    }
    Ok(())
}

#[derive(Serialize)]
pub struct Diagnostic {
    pub fenetre: String,
    /// Chaque préparation essayée et ce qu'elle a donné (pour comprendre un échec à distance).
    pub essais: Vec<String>,
    pub texte: String,
    pub coordonnees: Option<(i64, i64)>,
    /// Zone reconnue dans le texte, et son monde.
    pub zone: Option<crate::mondes::ZoneLue>,
    pub image: String,
}

/// Lit tout de suite le coin de la fenêtre au premier plan et garde la capture à côté des
/// réglages (position-capture.bmp), pour vérifier ce que Kompagnon voit.
#[tauri::command]
pub async fn position_diagnostic(app: AppHandle) -> Result<Diagnostic, String> {
    tauri::async_runtime::spawn_blocking(move || {
        imp::preparer_fil();
        let (f, _) = perso_devant();
        let f = f.ok_or("Aucune fenêtre Dofus au premier plan : clique sur ta fenêtre de jeu pendant le compte à rebours.")?;
        let mut moteur = None;
        let mut essais = Vec::new();
        let (texte, img) = lire_fenetre_detail(&f, &mut moteur, Some(&mut essais))?;
        // Ce que la reconnaissance reçoit vraiment (texte clair en noir), à côté de la capture.
        if let Ok(d) = config::dossier(&app) {
            let _ = std::fs::write(d.join("position-capture-texte.bmp"), en_bmp(&dans_la_limite(texte_clair_en_noir(&img, 170))));
        }
        let chemin = config::dossier(&app)?.join("position-capture.bmp");
        let _ = std::fs::write(&chemin, en_bmp(&img));
        Ok(Diagnostic {
            fenetre: f.titre.clone(),
            essais,
            coordonnees: lire_coordonnees(&texte),
            zone: crate::mondes::detecter(&texte),
            texte,
            image: chemin.to_string_lossy().into_owned(),
        })
    })
    .await
    .map_err(|_| "Diagnostic interrompu.".to_string())?
}

// ---------- Windows ----------

#[cfg(windows)]
mod imp {
    use super::Image;
    use windows::core::HSTRING;
    use windows::Globalization::Language;
    use windows::Graphics::Imaging::{BitmapAlphaMode, BitmapPixelFormat, SoftwareBitmap};
    use windows::Media::Ocr::OcrEngine;
    use windows::Storage::Streams::DataWriter;
    use windows_sys::Win32::Foundation::{BOOL, HWND, LPARAM, POINT, RECT};
    use windows_sys::Win32::System::Threading::GetCurrentProcessId;
    use windows_sys::Win32::Graphics::Gdi::{
        BitBlt, ClientToScreen, CreateCompatibleBitmap, CreateCompatibleDC, DeleteDC, DeleteObject, GetDC, GetDIBits,
        ReleaseDC, SelectObject, BITMAPINFO, BITMAPINFOHEADER, BI_RGB, DIB_RGB_COLORS, SRCCOPY,
    };
    use windows_sys::Win32::System::DataExchange::{
        CloseClipboard, GetClipboardData, GetClipboardSequenceNumber, IsClipboardFormatAvailable, OpenClipboard,
    };
    use windows_sys::Win32::System::Memory::{GlobalLock, GlobalUnlock};
    use windows_sys::Win32::UI::WindowsAndMessaging::{
        EnumWindows, GetClassNameW, GetClientRect, GetWindowRect, GetWindowThreadProcessId, IsIconic, IsWindowVisible,
    };

    const CF_UNICODETEXT: u32 = 13;

    pub fn preparer_fil() {
        unsafe {
            let _ = windows::Win32::System::Com::CoInitializeEx(None, windows::Win32::System::Com::COINIT_MULTITHREADED);
        }
    }

    /// Le coin haut-gauche de la zone de jeu (nom de la zone + coordonnées), copié de l'écran.
    /// Taille de la zone client de la fenêtre et échelle de Windows (DPI, 96 = 100 %).
    pub fn taille_et_dpi(hwnd: isize) -> Option<(i32, i32, u32)> {
        let h = hwnd as HWND;
        unsafe {
            if IsIconic(h) != 0 {
                return None;
            }
            let mut r: RECT = std::mem::zeroed();
            if GetClientRect(h, &mut r) == 0 {
                return None;
            }
            let dpi = windows_sys::Win32::UI::HiDpi::GetDpiForWindow(h);
            Some((r.right - r.left, r.bottom - r.top, if dpi == 0 { 96 } else { dpi }))
        }
    }

    pub fn capturer_coin(hwnd: isize) -> Option<Image> { capturer(hwnd,false) }
    pub fn capturer(hwnd: isize, combat: bool) -> Option<Image> {
        let h = hwnd as HWND;
        unsafe {
            if IsIconic(h) != 0 {
                return None;
            }
            let mut r: RECT = std::mem::zeroed();
            if GetClientRect(h, &mut r) == 0 {
                return None;
            }
            let (lc, hc) = (r.right - r.left, r.bottom - r.top);
            if lc < 200 || hc < 150 {
                return None;
            }
            let (zl, zh) = if combat {(100,100)} else {super::zone_lecture()};
            let l = ((lc as f32) * zl as f32 / 100.0) as i32;
            let ha = ((hc as f32) * zh as f32 / 100.0) as i32;
            let mut origine = POINT { x: 0, y: 0 };
            ClientToScreen(h, &mut origine);
            if combat && crate::fenetres::fenetre_devant()!=Some(hwnd) {return None;}
            let ecran = GetDC(std::ptr::null_mut());
            if ecran.is_null() {
                return None;
            }
            let memoire = CreateCompatibleDC(ecran);
            let bitmap = CreateCompatibleBitmap(ecran, l, ha);
            let ancien = SelectObject(memoire, bitmap);
            let ok = BitBlt(memoire, 0, 0, l, ha, ecran, origine.x, origine.y, SRCCOPY) != 0;
            let mut info: BITMAPINFO = std::mem::zeroed();
            info.bmiHeader = BITMAPINFOHEADER {
                biSize: std::mem::size_of::<BITMAPINFOHEADER>() as u32,
                biWidth: l,
                biHeight: -ha,
                biPlanes: 1,
                biBitCount: 32,
                biCompression: BI_RGB,
                ..std::mem::zeroed()
            };
            let mut pixels = vec![0u8; (l * ha * 4) as usize];
            SelectObject(memoire, ancien);
            let lignes = GetDIBits(memoire, bitmap, 0, ha as u32, pixels.as_mut_ptr() as *mut _, &mut info, DIB_RGB_COLORS);
            DeleteObject(bitmap);
            DeleteDC(memoire);
            ReleaseDC(std::ptr::null_mut(), ecran);
            if !ok || lignes != ha {
                return None;
            }
            let mut img = Image { l: l as u32, h: ha as u32, bgra: pixels };
            // Une fenêtre de Kompagnon posée sur ce coin (guide, barre…) : on la blanchit,
            // pour ne jamais prendre ses propres coordonnées pour celles du jeu.
            let zone = RECT { left: origine.x, top: origine.y, right: origine.x + l, bottom: origine.y + ha };
            for r in nos_fenetres() {
                let (x0, y0, x1, y1) = (r.left - zone.left, r.top - zone.top, r.right - zone.left, r.bottom - zone.top);
                if super::couvre_presque_tout(l, ha, x0, y0, x1, y1) {
                    // Une fenêtre qui couvre tout le coin n'est pas une fenêtre posée dessus
                    // (fenêtre principale ouverte en grand, calque transparent…) : on n'efface rien.
                    continue;
                }
                super::blanchir(&mut img, x0, y0, x1, y1);
            }
            // Masquer la zone habituelle du chat avant OCR. Aucune image conservée.
            if combat {
                // BI_RGB ne définit pas le canal alpha lu par SoftwareBitmap.
                for pixel in img.bgra.chunks_exact_mut(4) { pixel[3] = 255; }
                super::blanchir(&mut img,0,ha*2/3,l/3,ha);
            }
            Some(img)
        }
    }

    unsafe extern "system" fn ajouter_si_nous(hwnd: HWND, lparam: LPARAM) -> BOOL {
        let liste = &mut *(lparam as *mut Vec<RECT>);
        let mut pid = 0u32;
        GetWindowThreadProcessId(hwnd, &mut pid);
        // Les cadres de couleur (classe « KompagnonCadre… ») entourent toute la fenêtre de jeu
        // avec un centre transparent : ils ne cachent pas le coin. Avant la 0.56.1, ils étaient
        // blanchis comme les autres fenêtres et la capture devenait un rectangle blanc.
        let mut classe = [0u16; 64];
        let n = GetClassNameW(hwnd, classe.as_mut_ptr(), classe.len() as i32);
        let nom = String::from_utf16_lossy(&classe[..n.max(0) as usize]);
        if nom.starts_with("Kompagnon") {
            return 1;
        }
        if pid == GetCurrentProcessId() && IsWindowVisible(hwnd) != 0 && IsIconic(hwnd) == 0 {
            let mut r: RECT = std::mem::zeroed();
            if GetWindowRect(hwnd, &mut r) != 0 && r.right > r.left && r.bottom > r.top {
                liste.push(r);
            }
        }
        1
    }

    /// Rectangles (à l'écran) des fenêtres visibles de Kompagnon.
    fn nos_fenetres() -> Vec<RECT> {
        let mut liste: Vec<RECT> = Vec::new();
        unsafe {
            EnumWindows(Some(ajouter_si_nous), &mut liste as *mut _ as LPARAM);
        }
        liste
    }

    pub struct Moteur(OcrEngine);

    impl Moteur {
        pub fn nouveau() -> Result<Moteur, String> {
            if let Ok(m) = OcrEngine::TryCreateFromUserProfileLanguages() {
                return Ok(Moteur(m));
            }
            for code in ["fr-FR", "en-US", "fr", "en"] {
                if let Ok(langue) = Language::CreateLanguage(&HSTRING::from(code)) {
                    if let Ok(m) = OcrEngine::TryCreateFromLanguage(&langue) {
                        return Ok(Moteur(m));
                    }
                }
            }
            Err("la reconnaissance de texte de Windows n'est pas installée (Paramètres > Heure et langue > Langue : ajouter le français avec « Reconnaissance optique de caractères »)".into())
        }

        pub fn lire(&self, img: &Image) -> Result<String, String> {
            let e = |e: windows::core::Error| e.message().to_string();
            let ecrivain = DataWriter::new().map_err(e)?;
            ecrivain.WriteBytes(&img.bgra).map_err(e)?;
            let tampon = ecrivain.DetachBuffer().map_err(e)?;
            let bitmap = SoftwareBitmap::CreateCopyWithAlphaFromBuffer(
                &tampon,
                BitmapPixelFormat::Bgra8,
                img.l as i32,
                img.h as i32,
                BitmapAlphaMode::Premultiplied,
            )
            .map_err(e)?;
            let resultat = self.0.RecognizeAsync(&bitmap).map_err(e)?.join().map_err(e)?;
            let mut lignes = Vec::new();
            for ligne in resultat.Lines().map_err(e)? {
                lignes.push(ligne.Text().map_err(e)?.to_string());
            }
            Ok(lignes.join("\n"))
        }
    }

    pub fn sequence_presse_papier() -> u32 {
        unsafe { GetClipboardSequenceNumber() }
    }

    pub fn lire_presse_papier() -> Option<String> {
        unsafe {
            if IsClipboardFormatAvailable(CF_UNICODETEXT) == 0 {
                return None;
            }
            if OpenClipboard(std::ptr::null_mut()) == 0 {
                return None;
            }
            let mut texte = None;
            let donnees = GetClipboardData(CF_UNICODETEXT);
            if !donnees.is_null() {
                let p = GlobalLock(donnees as _) as *const u16;
                if !p.is_null() {
                    let mut n = 0;
                    while n < 256 && *p.add(n) != 0 {
                        n += 1;
                    }
                    texte = Some(String::from_utf16_lossy(std::slice::from_raw_parts(p, n)));
                    GlobalUnlock(donnees as _);
                }
            }
            CloseClipboard();
            texte
        }
    }
}

#[cfg(not(windows))]
mod imp {
    use super::Image;
    pub fn preparer_fil() {}
    pub fn capturer(_: isize,_:bool) -> Option<Image> { None }
    pub fn capturer_coin(_hwnd: isize) -> Option<Image> {
        None
    }
    pub fn taille_et_dpi(_hwnd: isize) -> Option<(i32, i32, u32)> {
        None
    }
    pub struct Moteur;
    impl Moteur {
        pub fn nouveau() -> Result<Moteur, String> {
            Err("Lecture de l'écran disponible seulement sous Windows".into())
        }
        pub fn lire(&self, _img: &Image) -> Result<String, String> {
            Ok(String::new())
        }
    }
    pub fn sequence_presse_papier() -> u32 {
        0
    }
    pub fn lire_presse_papier() -> Option<String> {
        None
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn une_fenetre_qui_couvre_tout_le_coin_n_est_pas_effacee() {
        assert!(couvre_presque_tout(800, 300, -10, -10, 2000, 1200), "cadre autour de toute la fenêtre de jeu");
        assert!(!couvre_presque_tout(800, 300, 600, 0, 900, 120), "barre posée dans un coin");
        assert!(!couvre_presque_tout(800, 300, 0, 0, 0, 0));
    }

    #[test]
    fn image_ramenee_sous_la_limite_de_l_ocr() {
        // Coin d'une fenêtre 4K (42 % × 26 %) agrandi ×2 : 3 226 px, trop grand pour Windows.
        let img = Image { l: 3226, h: 1124, bgra: vec![200; 3226 * 1124 * 4] };
        let r = dans_la_limite(img);
        assert!(r.l <= OCR_MAX_PX && r.h <= OCR_MAX_PX, "{}×{}", r.l, r.h);
        assert_eq!((r.l, r.h), (1613, 562));
        let petite = Image { l: 800, h: 300, bgra: vec![0; 800 * 300 * 4] };
        assert_eq!(dans_la_limite(petite).l, 800, "petite image : inchangée");
        assert_eq!(variantes(&Image { l: 10, h: 10, bgra: vec![0; 400] }).len(), 5);
    }

    #[test]
    fn lit_les_coordonnees_du_coin() {
        assert_eq!(lire_coordonnees("Amakna (Village d'Amakna)\n-2,-1\nNiveau 20"), Some((-2, -1)));
        assert_eq!(lire_coordonnees("Astrub\n5, -18"), Some((5, -18)));
        assert_eq!(lire_coordonnees("Plaine des Scarafeuilles\n−1 , 24"), Some((-1, 24)));
        assert_eq!(lire_coordonnees("Incarnam\n4;-3"), Some((4, -3)));
        assert_eq!(lire_coordonnees("Bonta 14.-58"), Some((14, -58)));
        assert_eq!(lire_coordonnees("Niveau 200\nKamas 1 250"), None);
        assert_eq!(lire_coordonnees(""), None);
        // Hors de la carte : 1234,5 n'est pas une coordonnée.
        assert_eq!(lire_coordonnees("1234,5"), None);
    }

    #[test]
    fn prefere_la_ligne_qui_ne_contient_que_la_paire() {
        assert_eq!(lire_coordonnees("Quête 1,2 en cours\n7,-30"), Some((7, -30)));
    }

    #[test]
    fn presse_papier() {
        assert_eq!(coordonnees_presse_papier("/travel 4,-18"), Some((4, -18)));
        assert_eq!(coordonnees_presse_papier("/travel -2 , 5"), Some((-2, 5)));
        assert_eq!(coordonnees_presse_papier("[4,-18]"), Some((4, -18)));
        assert_eq!(coordonnees_presse_papier("  -25,12 "), Some((-25, 12)));
        assert_eq!(coordonnees_presse_papier("le bouftou coûte 1,5 kamas ce matin"), None);
        assert_eq!(coordonnees_presse_papier("1,2,3"), None);
        assert_eq!(coordonnees_presse_papier("bonjour"), None);
        assert_eq!(coordonnees_presse_papier("4,-18\n5,6"), None);
    }

    #[test]
    fn calibration_choisit_la_meilleure_zone() {
        assert_eq!(note_essai(true, true), 3);
        assert_eq!(meilleur_essai(&[2, 3, 3, 0]), Some(1), "la meilleure, la 1re en cas d'égalité");
        assert_eq!(meilleur_essai(&[2, 0, 0, 0]), Some(0), "coordonnées lues avec la zone par défaut");
        assert_eq!(meilleur_essai(&[1, 0, 1, 0]), None, "pas de coordonnées : on ne change rien");
        assert_eq!(signature_ecran(1920, 1080, 144), "1920x1080@144");
        regler_zone_lecture(200, 1);
        assert_eq!(zone_lecture(), (80, 8), "zone bornée");
        regler_zone_lecture(42, 26);
    }

    #[test]
    fn monde_et_confiance() {
        use crate::mondes::ZoneLue;
        let astrub = ZoneLue { nom: "Astrub".into(), monde: 1 };
        let incarnam = ZoneLue { nom: "Incarnam".into(), monde: 2 };
        // Zone reconnue + coordonnées valides : sûre dès la 1re lecture.
        assert_eq!(evaluer(5, -18, Some(&astrub), false, 0, 1), (1, 70, true));
        assert_eq!(evaluer(5, -18, Some(&astrub), true, 0, 1), (1, 100, true));
        // Zone illisible : il faut deux lectures identiques, dans le monde courant.
        assert_eq!(evaluer(5, -18, None, false, 0, 1), (1, 40, false));
        assert_eq!(evaluer(5, -18, None, true, 0, 1), (1, 70, true));
        // Incarnam lu : le monde change tout seul.
        assert_eq!(evaluer(2, -3, Some(&incarnam), false, 0, 1).0, 2);
        // Coordonnées d'Astrub avec « Incarnam » lu : elles n'existent pas là-bas → incertaine.
        let (m, score, fiable) = evaluer(5, -18, Some(&incarnam), true, 0, 1);
        assert_eq!((m, fiable), (2, false));
        assert_eq!(score, 60);
        // Le sélecteur manuel l'emporte sur la zone lue (qui ne compte plus).
        assert_eq!(evaluer(5, -18, Some(&incarnam), true, 1, 2), (1, 70, true));
        // Monde sans carte (plan) : bornes générales.
        let plan = ZoneLue { nom: "Plan Astral".into(), monde: 0 };
        assert_eq!(evaluer(3, 4, Some(&plan), true, 0, 1), (0, 100, true));
        assert!(!evaluer(400, 4, Some(&plan), true, 0, 1).2);
        // Sortie de l'Enutrosor : zone pas reconnue → retour au Monde des Douze (lecture écran).
        assert_eq!(courant_sans_zone(None, 13), 1);
        assert_eq!(courant_sans_zone(None, 2), 2, "Incarnam : on reste");
        assert_eq!(courant_sans_zone(Some(&incarnam), 13), 13);
    }

    #[test]
    fn image_noir_sur_blanc() {
        // 2×1 : un pixel blanc (texte), un pixel vert foncé (décor).
        let img = Image { l: 2, h: 1, bgra: vec![250, 250, 250, 255, 20, 120, 30, 255] };
        let n = texte_clair_en_noir(&img, 170);
        assert_eq!((n.l, n.h), (4, 2));
        assert_eq!(n.bgra[0], 0);
        assert_eq!(n.bgra[2 * 4], 255);
        let a = agrandir(&img);
        assert_eq!((a.l, a.h), (4, 2));
        assert_eq!(&a.bgra[4..7], &[250, 250, 250]);
        assert_eq!(en_bmp(&img).len(), 54 + 8);
        assert_ne!(empreinte(&img), empreinte(&n));
        let mut b = img.clone();
        blanchir(&mut b, 1, -5, 9, 9);
        assert_eq!(&b.bgra[..4], &[250, 250, 250, 255]);
        assert_eq!(&b.bgra[4..8], &[255, 255, 255, 255]);
    }
}


pub fn membre_actif(app:&AppHandle,h:isize)->Option<String>{
    let f=fenetres::decrire(h)?;
    let etat=app.state::<crate::Etat>();
    let c=etat.config.lock().ok()?;
    let nom=crate::perso_de_la_fenetre(&c,&f)?;
    c.persos.iter().any(|p|p.actif && p.nom==nom).then_some(nom)
}

#[derive(Default)]
struct FinCombat {
    // Identification du type de bilan pour la seconde lecture.
    titre_neutre: bool,
    // Preuve de transition sur une même fenêtre, sans conserver le texte.
    avant_bilan: Option<(isize, std::time::Instant)>,
    tour: Option<std::time::Instant>,
    resultat: Option<(isize,bool,std::time::Instant)>,
}
impl FinCombat {
    fn interrompre(&mut self, autre_membre: bool) {
        self.resultat = None;
        self.avant_bilan = None;
        if !autre_membre { self.tour = None; }
    }
    fn lire(&mut self, h:isize, texte:&str, maintenant:std::time::Instant)->bool {
        let t=crate::dpln::normaliser(texte);
        let mot = |fr: &str, en: &str| t.split_whitespace().any(|m| m == fr || m == en);
        let victoire = mot("victoire", "victory");
        let defaite = mot("defaite", "defeat");
        let gagnants = mot("gagnants", "winners");
        let perdants = mot("perdants", "losers");
        // Dofus 3 affiche le même titre pour les deux issues du combat.
        let ligne = format!(" {t} ");
        let termine = ligne.contains(" combat termine ") || ligne.contains(" fight ended ");
        let colonnes = [mot("butin","loot"), mot("kamas","kama"), mot("experience","xp"),
            mot("statistiques","statistics")].into_iter().filter(|v| *v).count();
        let neutre = termine && !victoire && !defaite && colonnes >= 2;
        let bilan = ((victoire != defaite) || neutre) && gagnants && perdants;
        // Un résultat partiellement lu ne doit pas réarmer le retour.
        if !(termine || victoire || defaite || gagnants || perdants) {
            if t.split_whitespace().count() >= 5 {
                self.avant_bilan = Some((h, maintenant));
            }
            if [" fin de tour ", " fin du tour ", " passer son tour ", " passer le tour ", " end turn "].iter().any(|s| ligne.contains(s)) {
                self.tour = Some(maintenant);
            }
        }
        if self.tour.is_some_and(|d|maintenant.duration_since(d)>=Duration::from_secs(180)){self.tour=None;}
        // Combat éclair : un écran précédent sans bilan, puis un résultat
        // structuré avec compteur de tours et récompenses sur cette fenêtre.
        let rapide = self.avant_bilan.is_some_and(|(source, instant)| source == h
            && maintenant.saturating_duration_since(instant) <= Duration::from_secs(5))
            && (neutre || ((mot("tour","turn") || mot("tours","turns"))
                && (mot("kamas","kama") || mot("xp","experience"))));
        if !bilan || (self.tour.is_none() && !rapide){
            self.resultat=None;return false;
        }
        if self.resultat.is_some_and(|(source,gagne,lu)| source==h && gagne==victoire && self.titre_neutre == neutre
            && maintenant.duration_since(lu) <= Duration::from_secs(5)){
            *self=Self::default(); return true;
        }
        self.titre_neutre = neutre;
        self.resultat=Some((h,victoire,maintenant));false
    }
}

fn destinataire(source:Option<isize>,candidats:&[isize])->Option<(isize,isize)> {
    let h=source?;
    match candidats { [cible] if *cible!=h && *cible!=0 && h!=0 => Some((h,*cible)), _=>None }
}

#[test]
fn premier_joueur_termine_avant_le_tour_du_chef() {
    let t = std::time::Instant::now();
    let mut d = FinCombat::default();
    let bilan = "Victoire 1 tour Gagnants XP Kamas Perdants";
    let avant = "Carte du monde inventaire sorts";
    assert!(!d.lire(10, bilan, t));
    assert!(!d.lire(10, bilan, t));
    assert!(!d.lire(10, avant, t));
    assert!(!d.lire(10, bilan, t + Duration::from_secs(1)));
    assert!(d.lire(10, bilan, t + Duration::from_millis(1300)));
    assert_eq!(destinataire(Some(10), &[99]), Some((10, 99)));
    for _ in 0..5 { assert!(!d.lire(10, bilan, t + Duration::from_secs(2))); }
}

#[test]
fn rapide_refuse_ecran_incomplet_perime_ou_autre_fenetre() {
    let t = std::time::Instant::now();
    for (h, sec, texte) in [(1, 1, "Victoire gagnants perdants"),
        (2,1,"Victoire gagnants perdants 1 tour XP"),
        (1,6,"Victoire gagnants perdants 1 tour XP")] {
        let mut d = FinCombat::default();
        d.lire(1, "Carte du monde inventaire sorts", t);
        for _ in 0..2 { assert!(!d.lire(h, texte, t + Duration::from_secs(sec))); }
    }
}

#[test]
fn bilan_dofus3_sans_mot_victoire_ni_tour() {
    let t = std::time::Instant::now();
    let mut d = FinCombat::default();
    let fin = "GAGNANTS PERDANTS Combat terminé Expérience gagnée Kamas Butin";
    for _ in 0..3 { assert!(!d.lire(24, fin, t)); }
    d.lire(24, "Personnage en jeu carte ouverte", t);
    assert!(!d.lire(24, "Combat terminé gagnants perdants", t));
    assert!(!d.lire(24, fin, t));
    assert!(d.lire(24, fin, t));
    assert_eq!(destinataire(Some(24), &[12]), Some((24,12)));
    for _ in 0..3 { assert!(!d.lire(24, fin, t)); }
    d.lire(24, "Fin de tour", t);
    assert!(!d.lire(24, fin, t));
    assert!(!d.lire(24, "Défaite gagnants perdants", t));
    assert!(!d.lire(24, fin, t));
    assert!(d.lire(24, fin, t));
}

#[test]
fn retour_gardes(){
    assert_eq!(destinataire(None,&[7]),None);
    assert_eq!(destinataire(Some(1),&[]),None);
    assert_eq!(destinataire(Some(1),&[7,8]),None);
    assert_eq!(destinataire(Some(1),&[1]),None);
    assert_eq!(destinataire(Some(1),&[7]),Some((1,7)));
}

// Aucun pixel, texte ni nom de personnage dans cette mesure.
#[derive(Default)]
struct TempsLecture {
    ms: std::collections::VecDeque<u128>,
}

impl TempsLecture {
    fn ajouter(&mut self, duree: Duration) -> String {
        if self.ms.len() == 10 { self.ms.pop_front(); }
        self.ms.push_back(duree.as_millis());
        let moyenne = self.ms.iter().sum::<u128>() / self.ms.len() as u128;
        format!("Capture et lecture • {} ms en moyenne sur {} essai(s) • maximum {} ms",
            moyenne, self.ms.len(), self.ms.iter().max().unwrap())
    }
}

#[test]
fn diagnostic_conserve_dix_durees() {
    let mut t = TempsLecture::default();
    t.ajouter(Duration::from_millis(9999));
    for n in 1..10 { t.ajouter(Duration::from_millis(2*n)); }
    let bilan = t.ajouter(Duration::from_millis(20));
    assert!(bilan.contains("11 ms en moyenne sur 10"));
    assert!(bilan.ends_with("20 ms"));
}

static DERNIER_TOUR: std::sync::Mutex<Option<(isize,std::time::Instant)>> = std::sync::Mutex::new(None);

// Un clignotement ne suffit jamais à lui seul pour demander le retour.
// Il évite de manquer un tour très court après le changement de fenêtre.
pub fn signaler_tour(h: isize) {
    *DERNIER_TOUR.lock().unwrap() = Some((h, std::time::Instant::now()));
}

pub fn surveiller_fin(app:AppHandle){
    if crate::mode_test(){return;}
    let _=std::thread::Builder::new().name("fin-combat".into()).spawn(move||{
        imp::preparer_fil();
        let mut moteur=None;
        let mut detection=FinCombat::default();
        let mut precedent=String::new();
        let mut bilan_traite=false;
        let mut dernier_etat=String::new();
        let mut temps=TempsLecture::default();
        let mut dernier_envoi=std::time::Instant::now();
        let mut signaler=|texte:&str|{
            if dernier_etat!=texte || dernier_envoi.elapsed() >= Duration::from_secs(5) {
                if dernier_etat != texte {
                    crate::config::journal(&format!("Détection chef • {texte}"));
                }
                dernier_envoi=std::time::Instant::now();
                let _=app.emit_to("main","etat-chef",texte.to_owned());
                dernier_etat=texte.to_owned();
            }
        };
        loop {
            let pause = if detection.resultat.is_some() { 100 } else if detection.tour.is_some() { 450 } else { 750 };
            std::thread::sleep(Duration::from_millis(pause));
            let chef=app.state::<crate::Etat>().config.lock().unwrap().chef_fin.clone();
            if chef!=precedent {
                DERNIER_TOUR.lock().unwrap().take();
                temps=TempsLecture::default();
                let _=app.emit_to("main","temps-chef","");
                bilan_traite=false; detection=FinCombat::default(); precedent=chef.clone(); }
            if chef.is_empty(){signaler("Désactivé");continue;}
            let h=fenetres::fenetre_devant().unwrap_or_default();
            let Some(personnage)=membre_actif(&app,h) else {DERNIER_TOUR.lock().unwrap().take();detection=FinCombat::default();signaler("En pause • aucune fenêtre de la team au premier plan");continue;};
            if let Some((cible, instant)) = DERNIER_TOUR.lock().unwrap().take() {
                if cible == h && instant.elapsed() < Duration::from_secs(3) && !bilan_traite {
                    detection.tour = Some(instant);
                }
            }
            let Some(ocr)=moteur.get_or_insert_with(imp::Moteur::nouveau).as_ref().ok() else{
                signaler("Reconnaissance de texte Windows indisponible");continue;
            };
            let debut=std::time::Instant::now();
            let lecture=imp::capturer(h,true).and_then(|img|ocr.lire(&dans_la_limite(img)).ok());
            let duree = debut.elapsed();
            let _=app.emit_to("main","temps-chef",temps.ajouter(duree));
            let devant=fenetres::fenetre_devant();
            if devant!=Some(h) || membre_actif(&app,h).as_ref()!=Some(&personnage) {
                detection.interrompre(devant.is_some_and(|autre|autre!=h && membre_actif(&app,autre).is_some()));
                signaler("Premier plan modifié pendant la lecture");
                continue;
            }
            if lecture.is_none() {detection.interrompre(true);signaler("Lecture interrompue");continue;}
            let texte = lecture.unwrap();
            if !detection.lire(h,&texte,std::time::Instant::now()){
                if detection.avant_bilan.is_some() { bilan_traite=false; }
                if detection.resultat.is_some(){signaler("Résultat repéré • vérification en cours");}
                else if !bilan_traite && crate::dpln::normaliser(&texte).contains("combat termine") {
                    signaler("Combat terminé lu • en attente des colonnes et d’une transition depuis le jeu");
                }
                else if !bilan_traite && crate::dpln::normaliser(&texte).split_whitespace()
                    .any(|m| matches!(m, "victoire" | "defaite" | "victory" | "defeat")) {
                    signaler(if detection.tour.is_none() { "Bilan ignoré • tour ou transition rapide non reconnus" }
                        else { "Bilan incomplet • groupes gagnants et perdants attendus" });
                }
                else if detection.tour.is_some(){bilan_traite=false;signaler("Tour repéré • surveillance du bilan");}
                else if !bilan_traite && duree.as_millis()>850 {signaler("Lecture lente • plus de 850 ms");}
                else if !bilan_traite { signaler("Recherche d’un tour visible"); }
                continue;
            }
            bilan_traite=true;
            let candidats:Vec<_>=fenetres::lister().into_iter()
                .filter(|f|membre_actif(&app,f.hwnd).as_ref()==Some(&chef)).map(|f|f.hwnd).collect();
            let source=membre_actif(&app,h).filter(|nom|nom==&personnage).map(|_|h);
            if let Some((source,cible))=destinataire(source,&candidats){
                let toujours_choisi=app.state::<crate::Etat>().config.lock().unwrap().chef_fin==chef;
                if toujours_choisi && membre_actif(&app,cible).as_ref()==Some(&chef) {
                    let motif = fenetres::activation_auto(source,cible)
                        .map(|_| "Chef au premier plan").unwrap_or_else(|e| e);
                    crate::config::journal(&format!("Retour au chef • {motif}"));
                    signaler(motif);
                }else{signaler("Configuration modifiée");}
            }else if candidats.as_slice()==[h]{signaler("Chef déjà au premier plan");}
            else{signaler("Chef absent, inactif ou ambigu");}
        }
    });
}

#[test]
fn retour_defaite_et_lectures_ambigues() {
    let mut d = FinCombat::default();
    let t = std::time::Instant::now();
    for ligne in ["Fin de tournoi", "Fin de tour gagnants", "Défaite gagnants perdants"] {
        assert!(!d.lire(1, ligne, t));
        assert!(d.tour.is_none());
    }
    assert!(!d.lire(1, "Passer son tour", t));
    for _ in 0..2 {
        assert!(!d.lire(1, "Victoire défaite gagnants perdants", t));
    }
    assert!(!d.lire(1, "Victoire gagnants perdants", t));
    assert!(!d.lire(1, "Défaite gagnants perdants", t));
    assert!(d.lire(1, "Défaite gagnants perdants", t));
    assert!(!d.lire(1, "Défaite gagnants perdants", t));
}

#[test]
fn deux_combats_et_bilans_persistants() {
    let t = std::time::Instant::now();
    let mut d = FinCombat::default();
    for (tour, bilan) in [("Fin du tour", "Victoire gagnants perdants"),
                          ("Passer le tour", "Défaite gagnants perdants")] {
        assert!(!d.lire(1, tour, t));
        assert!(!d.lire(2, bilan, t));
        assert!(d.lire(2, bilan, t));
        assert!(!d.lire(2, bilan, t));
        assert!(!d.lire(2, bilan, t));
    }
}

#[test]
fn retour_une_fois(){
    let mut d=FinCombat::default();
    let t=std::time::Instant::now();
    let fin="Victoire Gagnants Perdants";
    assert!(!d.lire(1,fin,t)); assert!(!d.lire(1,fin,t));
    assert!(!d.lire(1,"Fin de tour",t));
    assert!(!d.lire(1,"Victoire",t));
    assert!(!d.lire(1,fin,t)); assert!(!d.lire(2,fin,t));
    assert!(d.lire(2,fin,t)); assert!(!d.lire(2,fin,t)); assert!(!d.lire(2,fin,t));
    d.lire(1,"Fin de tour",t);
    assert!(!d.lire(1,fin,t+Duration::from_secs(181)));
    assert!(!d.lire(1,fin,t+Duration::from_secs(182)));
}
#[test]
fn retour_changement_de_membre_et_sortie_equipe() {
    let t = std::time::Instant::now();
    for bilan in ["Défaite gagnants perdants", "Victory winners losers"] {
        let mut d = FinCombat::default();
        d.lire(1, "Fin de tour", t);
        assert!(!d.lire(1, bilan, t));
        d.interrompre(true);
        assert!(!d.lire(2, bilan, t));
        assert!(d.lire(2, bilan, t));
        for _ in 0..15 { assert!(!d.lire(2, bilan, t)); }
        d.lire(2, "End turn", t);
        assert!(!d.lire(2, bilan, t));
        d.interrompre(false);
        for _ in 0..3 { assert!(!d.lire(2, bilan, t)); }
    }
}

#[test]
fn retour_rejette_confirmation_tardive() {
    let t = std::time::Instant::now();
    let mut d = FinCombat::default();
    let fin = "Victoire gagnants perdants";
    d.lire(1, "Fin de tour", t);
    assert!(!d.lire(1, fin, t));
    assert!(!d.lire(1, fin, t + Duration::from_secs(6)));
    assert!(d.lire(1, fin, t + Duration::from_secs(7)));
}
