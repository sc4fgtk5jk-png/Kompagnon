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

use std::time::{Duration, Instant};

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
    fn rotation_alignee_sur_la_team() {
        assert_eq!(aligner(&v(&["B", "C", "D", "A"]), &v(&["A", "B", "C", "D"])), v(&["A", "B", "C", "D"]));
        assert_eq!(aligner(&v(&["B", "C", "D", "A"]), &v(&["C", "A", "D", "B"])), v(&["C", "D", "A", "B"]));
        assert!(meme_cycle(&v(&["A", "B", "C"]), &v(&["C", "A", "B"])));
        assert!(!meme_cycle(&v(&["A", "B", "C"]), &v(&["A", "C", "B"])));
    }
}
