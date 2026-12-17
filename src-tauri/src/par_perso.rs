//! Fenêtres flottantes propres à chaque perso (guide de quêtes, chasse au trésor).
//!
//! Chaque perso a son propre état : le guide ouvert sur Cra ne s'affiche plus quand on
//! passe sur Eni, et revient tout seul quand on retourne sur Cra.
//! Rien n'est lu dans le jeu : seul le titre de la fenêtre au premier plan sert à savoir
//! quel perso on joue.

/// Fenêtres qui suivent le perso. La barre, le carnet PL et les vignettes servent à toute
/// la team et restent communs.
pub const FENETRES: [&str; 2] = ["guide", "chasse"];

pub fn concerne(label: &str) -> bool {
    FENETRES.contains(&label)
}

/// Clé d'un perso dans les listes : son nom, ou "" quand aucun perso n'est devant.
pub fn cle(perso: Option<&str>) -> String {
    perso.map(|p| p.trim().to_string()).unwrap_or_default()
}

fn pareil(a: &str, b: &str) -> bool {
    a.trim().to_lowercase() == b.trim().to_lowercase()
}

/// La fenêtre est-elle ouverte pour ce perso ?
pub fn ouverte(liste: &[String], cle: &str) -> bool {
    liste.iter().any(|n| pareil(n, cle))
}

/// Retient que la fenêtre est ouverte (ou fermée) pour ce perso.
pub fn noter(liste: &mut Vec<String>, cle: &str, visible: bool) {
    liste.retain(|n| !pareil(n, cle));
    if visible {
        liste.push(cle.trim().to_string());
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn chaque_perso_garde_son_etat() {
        let mut guide = Vec::new();
        noter(&mut guide, "Cra", true);
        assert!(ouverte(&guide, "Cra"));
        assert!(!ouverte(&guide, "Eni"), "Eni n'a rien ouvert : son overlay est libre");
        noter(&mut guide, "Eni", true);
        noter(&mut guide, "cra ", false);
        assert!(!ouverte(&guide, "Cra"), "majuscules et espaces ne comptent pas");
        assert!(ouverte(&guide, "Eni"));
    }

    #[test]
    fn pas_de_doublon() {
        let mut l = Vec::new();
        noter(&mut l, "Cra", true);
        noter(&mut l, "CRA", true);
        assert_eq!(l, vec!["CRA".to_string()]);
    }

    #[test]
    fn sans_perso() {
        let mut l = Vec::new();
        assert_eq!(cle(None), "");
        noter(&mut l, &cle(None), true);
        assert!(ouverte(&l, ""));
        assert!(!ouverte(&l, "Cra"));
    }

    #[test]
    fn seuls_guide_et_chasse_suivent_le_perso() {
        assert!(concerne("guide") && concerne("chasse"));
        assert!(!concerne("barre") && !concerne("pl") && !concerne("vignettes"));
    }
}
