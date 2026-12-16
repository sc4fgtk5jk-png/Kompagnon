//! Apprentissage de l'ordre de jeu pendant un combat.
//!
//! Dans Dofus (option « faire clignoter la fenêtre au début du tour »), Windows signale
//! chaque fenêtre qui demande l'attention. Dofus ne fait clignoter que les fenêtres qui
//! n'ont pas le focus : la fenêtre au premier plan ne clignote jamais. Avec le passage
//! automatique, le focus suit le perso dont c'est le tour ; dès le 2e tour, tous les persos
//! clignotent donc dans le vrai ordre d'initiative. Quand un perso clignote une 2e fois,
//! le tour est bouclé : la suite observée depuis son premier clignotement est l'ordre.
//!
//! Rien n'est lu dans le jeu : on observe seulement un signal public de Windows.

use serde::{Deserialize, Serialize};
use serde_json::Value;
use std::time::{Duration, Instant};

/// Fichier (dans le dossier des réglages) où l'ordre appris est gardé entre deux lancements.
pub const FICHIER_ORDRE: &str = "ordre-initiative.json";

/// Contenu de ordre-initiative.json.
#[derive(Serialize, Deserialize, Debug, Clone, PartialEq)]
pub struct OrdreMemorise {
    /// Les persos, dans l'ordre de jeu observé (un tour complet).
    pub ordre: Vec<String>,
    /// Date à laquelle l'ordre a été appris (pour info, lisible par un humain).
    #[serde(default)]
    pub appris_le: String,
}

impl OrdreMemorise {
    /// Relit le fichier ; un fichier abîmé, vide ou avec un seul perso ne compte pas.
    pub fn depuis_json(v: Value) -> Option<Vec<String>> {
        let m: OrdreMemorise = serde_json::from_value(v).ok()?;
        let mut ordre: Vec<String> = Vec::new();
        for n in m.ordre {
            let n = n.trim().to_string();
            if !n.is_empty() && !ordre.iter().any(|x| x.eq_ignore_ascii_case(&n)) {
                ordre.push(n);
            }
        }
        (ordre.len() >= 2).then_some(ordre)
    }
}

/// Au-delà de ce silence, on considère qu'un nouveau combat commence.
pub const PAUSE_NOUVEAU_COMBAT: Duration = Duration::from_secs(150);

#[derive(Default, Debug)]
pub struct Combat {
    /// Persos ayant clignoté depuis le début du tour en cours d'observation.
    sequence: Vec<String>,
    dernier: Option<Instant>,
    /// Dernier ordre complet observé (un tour entier).
    pub ordre: Option<Vec<String>>,
}

/// Deux ordres identiques à une rotation près (A,B,C = B,C,A) ?
pub fn meme_cycle(a: &[String], b: &[String]) -> bool {
    if a.len() != b.len() {
        return false;
    }
    if a.is_empty() {
        return true;
    }
    match b.iter().position(|n| n == &a[0]) {
        None => false,
        Some(decalage) => (0..a.len()).all(|i| a[i] == b[(i + decalage) % b.len()]),
    }
}

/// `petit` est-il inclus dans `grand`, dans le même ordre circulaire ? (un perso mort
/// ne joue plus : son absence ne doit pas faire oublier l'ordre complet).
fn sous_cycle(petit: &[String], grand: &[String]) -> bool {
    if petit.len() >= grand.len() || petit.is_empty() {
        return false;
    }
    let Some(debut) = grand.iter().position(|n| n == &petit[0]) else { return false };
    let tourne: Vec<&String> = (0..grand.len()).map(|i| &grand[(debut + i) % grand.len()]).collect();
    let mut i = 0;
    for n in tourne {
        if i < petit.len() && n == &petit[i] {
            i += 1;
        }
    }
    i == petit.len()
}

impl Combat {
    /// Reprend un ordre mémorisé lors d'une session précédente.
    pub fn avec_ordre(ordre: Option<Vec<String>>) -> Self {
        Combat { ordre, ..Default::default() }
    }

    /// Note le clignotement d'un perso. Renvoie le nouvel ordre quand un tour complet vient
    /// d'être observé et qu'il diffère de l'ordre déjà connu.
    pub fn noter_flash(&mut self, nom: &str, maintenant: Instant) -> Option<Vec<String>> {
        if let Some(d) = self.dernier {
            if maintenant.saturating_duration_since(d) > PAUSE_NOUVEAU_COMBAT {
                self.sequence.clear();
            }
        }
        self.dernier = Some(maintenant);
        if self.sequence.last().map(|n| n == nom).unwrap_or(false) {
            return None; // la même fenêtre clignote plusieurs fois pendant son tour
        }
        if let Some(pos) = self.sequence.iter().position(|n| n == nom) {
            let cycle: Vec<String> = self.sequence[pos..].to_vec();
            self.sequence = vec![nom.to_string()];
            if cycle.len() < 2 {
                return None;
            }
            if let Some(connu) = &self.ordre {
                if meme_cycle(connu, &cycle) || sous_cycle(&cycle, connu) {
                    return None;
                }
            }
            self.ordre = Some(cycle.clone());
            return Some(cycle);
        }
        self.sequence.push(nom.to_string());
        None
    }
}

/// Silence au-delà duquel un nouveau clignotement du même perso est un nouveau tour.
/// Tant que sa fenêtre clignote en continu, chaque clignotement repousse ce délai.
pub const PAUSE_NOUVEAU_TOUR: Duration = Duration::from_secs(10);

/// Décide quand dire « Tour de [perso] » : une seule fois par tour, et jamais pour le perso
/// déjà au premier plan (inutile de prévenir le joueur de ce qu'il a sous les yeux).
#[derive(Default, Debug)]
pub struct AnnonceTour {
    dernier: Option<(String, Instant)>,
}

impl AnnonceTour {
    /// Note un clignotement ; vrai s'il faut l'annoncer.
    pub fn noter(&mut self, nom: &str, devant: bool, maintenant: Instant) -> bool {
        let meme_tour = match &self.dernier {
            Some((n, t)) => n == nom && maintenant.saturating_duration_since(*t) <= PAUSE_NOUVEAU_TOUR,
            None => false,
        };
        self.dernier = Some((nom.to_string(), maintenant));
        !devant && !meme_tour
    }
}

/// Phrase dite au début du tour d'un perso.
pub fn phrase_tour(nom: &str) -> String {
    format!("Tour de {}", nom.trim())
}

/// Fait tourner `ordre` pour qu'il commence par le perso le plus haut dans `actuel`
/// (l'ordre de la team) : l'ordre circulaire est respecté, la tête de liste aussi.
pub fn aligner(ordre: &[String], actuel: &[String]) -> Vec<String> {
    let rang = |n: &String| actuel.iter().position(|a| a.eq_ignore_ascii_case(n)).unwrap_or(usize::MAX);
    let debut = (0..ordre.len()).min_by_key(|&i| rang(&ordre[i])).unwrap_or(0);
    (0..ordre.len()).map(|i| ordre[(debut + i) % ordre.len()].clone()).collect()
}

#[cfg(test)]
mod tests {
    use super::*;

    fn v(noms: &[&str]) -> Vec<String> {
        noms.iter().map(|s| s.to_string()).collect()
    }

    #[test]
    fn ordre_memorise_relu() {
        let v = serde_json::json!({"ordre": ["Cra", " Eni ", "", "cra", "Enu"], "appris_le": "2026-12-16 13:00"});
        assert_eq!(OrdreMemorise::depuis_json(v), Some(vec!["Cra".to_string(), "Eni".into(), "Enu".into()]));
        // Ancien fichier sans date : accepté.
        assert_eq!(OrdreMemorise::depuis_json(serde_json::json!({"ordre": ["A", "B"]})), Some(vec!["A".to_string(), "B".into()]));
        // Abîmé ou trop court : ignoré.
        assert_eq!(OrdreMemorise::depuis_json(serde_json::json!({"ordre": ["A"]})), None);
        assert_eq!(OrdreMemorise::depuis_json(serde_json::json!({"autre": 1})), None);
        assert_eq!(OrdreMemorise::depuis_json(serde_json::json!([1, 2])), None);
    }

    #[test]
    fn ordre_memorise_pas_reappris_au_redemarrage() {
        // Après un redémarrage, le même ordre observé ne compte pas comme « nouveau ».
        let mut c = Combat::avec_ordre(Some(v(&["A", "B", "C"])));
        let t = Instant::now();
        for n in ["B", "C", "A"] {
            assert_eq!(c.noter_flash(n, t), None);
        }
        assert_eq!(c.noter_flash("B", t), None);
        // Un ordre différent (nouveau combat) remplace l'ancien.
        let plus_tard = t + PAUSE_NOUVEAU_COMBAT + Duration::from_secs(1);
        for n in ["C", "B", "A"] {
            assert_eq!(c.noter_flash(n, plus_tard), None);
        }
        assert_eq!(c.noter_flash("C", plus_tard), Some(v(&["C", "B", "A"])));
    }

    #[test]
    fn apprend_l_ordre_au_deuxieme_tour() {
        let mut c = Combat::default();
        let t0 = Instant::now();
        // Tour 1 : A a le focus au départ, il ne clignote pas.
        assert_eq!(c.noter_flash("B", t0), None);
        assert_eq!(c.noter_flash("C", t0), None);
        assert_eq!(c.noter_flash("D", t0), None);
        // Tour 2 : A clignote (le focus est sur D), puis B : tour bouclé.
        assert_eq!(c.noter_flash("A", t0), None);
        assert_eq!(c.noter_flash("B", t0), Some(v(&["B", "C", "D", "A"])));
        // Les tours suivants confirment sans rien changer.
        for n in ["C", "D", "A", "B", "C"] {
            assert_eq!(c.noter_flash(n, t0), None);
        }
    }

    #[test]
    fn clignotements_repetes_et_perso_mort() {
        let mut c = Combat::default();
        let t = Instant::now();
        for n in ["A", "A", "B", "B", "C", "A"] {
            c.noter_flash(n, t);
        }
        assert_eq!(c.ordre, Some(v(&["A", "B", "C"])));
        // B meurt : A, C, A… ne doit pas faire oublier B.
        assert_eq!(c.noter_flash("C", t), None);
        assert_eq!(c.noter_flash("A", t), None);
        assert_eq!(c.ordre, Some(v(&["A", "B", "C"])));
    }

    #[test]
    fn nouveau_combat_apres_une_longue_pause() {
        let mut c = Combat::default();
        let t = Instant::now();
        c.noter_flash("A", t);
        c.noter_flash("B", t);
        // Longtemps après : la suite repart de zéro (A ne boucle pas le tour).
        let plus_tard = t + PAUSE_NOUVEAU_COMBAT + Duration::from_secs(1);
        assert_eq!(c.noter_flash("A", plus_tard), None);
        assert_eq!(c.noter_flash("C", plus_tard), None);
        assert_eq!(c.noter_flash("A", plus_tard), Some(v(&["A", "C"])));
    }

    #[test]
    fn annonce_une_fois_par_tour() {
        let mut a = AnnonceTour::default();
        let t = Instant::now();
        let s = |n: u64| t + Duration::from_secs(n);
        assert!(a.noter("Cra", false, t), "début du tour du Cra");
        // La fenêtre continue de clignoter pendant son tour : pas de répétition.
        assert!(!a.noter("Cra", false, s(2)));
        assert!(!a.noter("Cra", false, s(9)));
        assert!(!a.noter("Cra", false, s(18)), "clignotement continu = même tour");
        assert!(a.noter("Eni", false, s(20)), "au tour de l'Eni");
        assert!(a.noter("Cra", false, s(25)), "le Cra rejoue après l'Eni");
        // Perso seul en combat : un nouveau tour après un vrai silence.
        assert!(a.noter("Cra", false, s(25 + PAUSE_NOUVEAU_TOUR.as_secs() + 1)));
    }

    #[test]
    fn pas_d_annonce_pour_le_perso_deja_devant() {
        let mut a = AnnonceTour::default();
        let t = Instant::now();
        assert!(!a.noter("Cra", true, t));
        assert!(a.noter("Eni", false, t));
        assert_eq!(phrase_tour(" Keke-Cra "), "Tour de Keke-Cra");
    }

    #[test]
    fn rotation_alignee_sur_la_team() {
        assert_eq!(aligner(&v(&["B", "C", "D", "A"]), &v(&["A", "B", "C", "D"])), v(&["A", "B", "C", "D"]));
        assert_eq!(aligner(&v(&["B", "C", "D", "A"]), &v(&["C", "A", "D", "B"])), v(&["C", "D", "A", "B"]));
        assert!(meme_cycle(&v(&["A", "B", "C"]), &v(&["C", "A", "B"])));
        assert!(!meme_cycle(&v(&["A", "B", "C"]), &v(&["A", "C", "B"])));
    }
}
