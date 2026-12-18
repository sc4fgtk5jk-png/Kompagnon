//! Conseils de donjon remplis tout seuls (demande de Kevin, 2026-12-18 : « je veux les vraies
//! infos, pas me faire chier à remplir moi-même »).
//!
//! Deux sources, sans copier aucun site :
//! - les données du jeu publiées par DofusDB (LPNC-IA 1.0) : résistances, PV, particularités
//!   des monstres (ne peut pas être poussé, renvoi de dommages…), défis des succès ;
//! - des conseils de placement écrits pour Kompagnon, un par défi du jeu (règles connues de
//!   tous, rédigées ici avec nos mots).

use crate::dofusdb::entier;
use serde::Serialize;
use serde_json::Value;

pub const ELEMENTS: [(&str, &str); 5] = [("neutre", "Neutral"), ("terre", "Earth"), ("feu", "Fire"), ("eau", "Water"), ("air", "Air")];

/// Particularités d'un monstre utiles en combat, d'après ses données (dernier grade).
pub fn particularites(m: &Value, g: &Value) -> Vec<String> {
    let mut l = Vec::new();
    let faux = |k: &str| m[k].as_bool() == Some(false);
    if faux("canMove") {
        l.push("ne se déplace pas".into());
    }
    if faux("canBePushed") {
        l.push("ne peut pas être poussé ni attiré".into());
    }
    if faux("canSwitchPos") {
        l.push("ne peut pas être échangé de place".into());
    }
    if faux("canBeCarried") {
        l.push("ne peut pas être porté".into());
    }
    if faux("canTackle") {
        l.push("ne tacle pas (on peut s'en éloigner librement)".into());
    }
    let n = |k: &str| entier(&g[k]).unwrap_or(0);
    if n("damageReflect") > 0 {
        l.push(format!("renvoie {} dommages par coup reçu", n("damageReflect")));
    }
    if n("maxSummon") > 0 {
        l.push(format!("invoque (jusqu'à {} à la fois)", n("maxSummon")));
    }
    if n("apAttack") > 0 {
        l.push("retire des PA".into());
    }
    if n("mpAttack") > 0 {
        l.push("retire des PM".into());
    }
    if n("tackleBonus") >= 50 {
        l.push("tacle fort : ne reste pas collé à lui si tu dois bouger".into());
    }
    for (fr, en) in ELEMENTS {
        let r = n(&format!("reduction{en}"));
        if r >= 50 {
            l.push(format!("très résistant {fr} ({r} %)"));
        } else if r < 0 {
            l.push(format!("vulnérable {fr} ({r} %)"));
        }
    }
    l
}

/// Moyenne des résistances par élément sur un groupe (le boss compte double).
pub fn elements_conseilles(groupe: &[(Vec<i64>, bool)]) -> (Vec<&'static str>, Vec<&'static str>) {
    if groupe.is_empty() {
        return (vec![], vec![]);
    }
    let mut somme = [0f64; 5];
    let mut poids = 0f64;
    for (res, boss) in groupe {
        let p = if *boss { 2.0 } else { 1.0 };
        for (i, r) in res.iter().enumerate().take(5) {
            somme[i] += *r as f64 * p;
        }
        poids += p;
    }
    let moy: Vec<f64> = somme.iter().map(|s| s / poids).collect();
    let min = moy.iter().cloned().fold(f64::MAX, f64::min);
    let max = moy.iter().cloned().fold(f64::MIN, f64::max);
    let bons = (0..5).filter(|i| moy[*i] <= min + 3.0).map(|i| ELEMENTS[i].0).collect();
    let mauvais = if max - min >= 10.0 { (0..5).filter(|i| moy[*i] >= max - 3.0).map(|i| ELEMENTS[i].0).collect() } else { vec![] };
    (bons, mauvais)
}

#[derive(Clone, Debug, Serialize, PartialEq)]
pub struct Defi {
    /// Succès du jeu (ex. « Bouftou Royal (Prudent) »).
    pub succes: i64,
    pub nom: String,
    /// Condition du défi, telle que le jeu la donne.
    pub condition: String,
    /// Conseil de placement (écrit pour Kompagnon).
    pub conseil: String,
}

fn sans_accents(t: &str) -> String {
    crate::dofusdb::sans_accents(&t.to_lowercase())
}

/// Conseil de placement pour un défi, d'après son nom (défis standards), sinon d'après sa
/// condition (défis spéciaux propres à un donjon).
pub fn conseil_defi(nom: &str, condition: &str) -> String {
    let n = sans_accents(nom);
    let c = sans_accents(condition);
    let a = |m: &str| n.contains(m);
    let s = if a("zombie") {
        "Un seul PM par tour : entre dans le combat déjà bien placé (case de départ au plus près de ta cible) et privilégie les sorts à portée. Les poussées et téléportations ne comptent pas comme PM."
    } else if a("statue") {
        "Finis chaque tour sur ta case de départ : bouge, frappe, puis reviens, ou choisis une case de départ d'où tu peux tout faire sans bouger (sorts à longue portée)."
    } else if a("hardi") {
        "Finis chaque tour collé à un ennemi : les persos au corps à corps sont à l'aise, les distances doivent garder 1 PM pour revenir au contact en fin de tour."
    } else if a("collant") {
        "Finis chaque tour collé à un allié : avancez groupés et gardez des PM pour vous recoller. Évite les zones qui touchent plusieurs alliés à la fois."
    } else if a("anachorete") {
        "Ne finis jamais ton tour à côté d'un allié : écartez-vous dès le placement et gardez 1 PM pour vous décoller si un allié vient vers toi."
    } else if a("pusillanime") || a("prudent") {
        "Ne finis jamais ton tour au contact d'un ennemi : jouez à distance, gardez des PM pour vous dégager (attention au tacle) et utilisez les poussées."
    } else if a("nomade") {
        "Utilise tous tes PM à chaque tour : prévois des allers-retours et ne te fais pas bloquer dans un coin."
    } else if a("petulant") {
        "Utilise tous tes PA à chaque tour : garde de petits sorts (1 ou 2 PA) pour finir ton total."
    } else if a("versatile") {
        "Chaque action une seule fois par tour : varie tes sorts, ne compte pas sur ton gros sort lancé deux fois."
    } else if a("mystique") {
        "Sorts uniquement, pas d'arme : enlève l'arme de ta barre pour ne pas te tromper."
    } else if a("barbare") {
        "Arme uniquement pour attaquer : équipe une arme qui tape bien sur la faiblesse du boss, et garde tes sorts pour te soigner ou te placer."
    } else if a("econome") {
        "Chaque sort une seule fois sur tout le combat : prévois l'ordre de tes gros sorts et termine avec ce qu'il reste."
    } else if a("incurable") {
        "Aucun soin, ni sur toi ni sur tes alliés : retire les soins et les vols de vie de ta barre et jouez sur les boucliers et les résistances."
    } else if a("abnegation") {
        "Ne te soigne pas toi-même : seuls les autres peuvent te soigner, garde un soigneur à portée."
    } else if a("intouchable") {
        "Ne perds aucun PV : reste hors de portée, utilise boucliers et invulnérabilités, et tue vite."
    } else if a("survivant") {
        "Aucun allié ne doit mourir : protège le plus fragile, garde un soin ou un bouclier d'urgence."
    } else if a("premier") {
        "Tue le boss en premier : concentrez tout sur lui dès le premier tour, en ignorant les autres monstres."
    } else if a("dernier") {
        "Tue le boss en dernier : éloigne-toi de lui, gère d'abord tous les autres monstres sans le tuer par erreur avec une zone."
    } else if a("duo") || a("trio") {
        "Effectif limité et nombre de tours imposé : prenez vos persos les plus forts en dégâts et ne perdez pas de temps à vous placer."
    } else if a("blitzkrieg") {
        "Un ennemi touché doit mourir avant son tour : ne commence pas un monstre que tu ne peux pas finir, et finis toujours ce qui est entamé."
    } else if a("focus") || a("designe") || a("elitiste") {
        "Une cible désignée par le jeu : concentrez vos attaques sur elle, sans toucher les autres avec des zones."
    } else if a("sursis") {
        "La cible désignée doit mourir en dernier : écarte-la et évite de la toucher avec des zones."
    } else if a("ordonne") || a("cruel") {
        "Tue les monstres dans l'ordre de leur niveau : repère les niveaux au début et attaque dans l'ordre, sans zones qui touchent les autres."
    } else if a("circulez") {
        "Ne retire jamais de PM aux ennemis : enlève ces sorts de ta barre."
    } else if a("perdu de vue") {
        "Ne réduis jamais la portée des ennemis : enlève ces sorts de ta barre."
    } else if a("mains propres") {
        "Achève les monstres avec des dommages indirects (pièges, glyphes, invocations, poison) : prépare-les puis laisse-les mourir hors de tes coups directs."
    } else if a("chacun son monstre") {
        "Chaque perso tue seul ses ennemis : un monstre que tu as touché ne doit être tué que par toi. Répartissez les cibles au début."
    } else if a("petits d'abord") {
        "Le perso de plus bas niveau doit tuer en premier : gardez un monstre affaibli pour lui."
    } else if a("araknophile") {
        "Il faut invoquer une Arakne à chaque tour où c'est possible : garde le PA nécessaire."
    } else if a("liberte") {
        "N'utilise pas de sorts qui empêchent les ennemis de bouger : enlève les entraves de ta barre."
    } else if c.contains("soin") {
        "Défi propre à ce donjon autour des soins : retire de ta barre tous les soins et vols de vie qui pourraient toucher la mauvaise cible."
    } else if c.contains("adjacent") || c.contains("cellule") || c.contains("case") {
        "Défi de placement propre à ce donjon : choisissez vos cases de départ en fonction de la condition et gardez des PM pour vous replacer en fin de tour."
    } else if c.contains("tour") {
        "Défi en nombre de tours ou d'actions : jouez vos plus gros dégâts dès le début."
    } else {
        "Défi propre à ce donjon : lis bien la condition avant d'entrer et adapte tes sorts."
    };
    s.to_string()
}

/// Condition d'un défi : le texte du jeu, sans les « {1} » qu'il remplit en combat.
pub fn condition_propre(t: &str) -> String {
    let mut s = t.to_string();
    for i in 0..5 {
        s = s.replace(&format!("{{{i}}}"), "N");
    }
    s
}

/// Identifiant du défi cité dans un succès (« … en validant le challenge [challenge,121]. »).
pub fn defi_cite(description: &str) -> Option<i64> {
    let i = description.find("[challenge,")?;
    let reste = &description[i + 11..];
    reste[..reste.find(']')?].trim().parse().ok()
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    #[test]
    fn particularites_du_monstre() {
        let m = json!({ "canBePushed": false, "canTackle": true, "canMove": true });
        let g = json!({ "damageReflect": 20, "maxSummon": 2, "reductionFire": 60, "reductionAir": -10 });
        let p = particularites(&m, &g);
        assert!(p.contains(&"ne peut pas être poussé ni attiré".to_string()));
        assert!(p.iter().any(|x| x.contains("renvoie 20")));
        assert!(p.iter().any(|x| x == "très résistant feu (60 %)"));
        assert!(p.iter().any(|x| x == "vulnérable air (-10 %)"));
        assert!(!p.iter().any(|x| x.contains("tacle")));
    }

    #[test]
    fn elements_a_jouer() {
        // Boss : air faible ; monstres : air moyen, feu très résisté.
        let g = vec![(vec![10, 10, 40, 10, -5], true), (vec![10, 10, 50, 10, 5], false)];
        let (bons, mauvais) = elements_conseilles(&g);
        assert_eq!(bons, vec!["air"]);
        assert_eq!(mauvais, vec!["feu"]);
    }

    #[test]
    fn defis() {
        assert_eq!(defi_cite("Vaincre le Bouftou Royal dans son donjon en validant le challenge [challenge,121]."), Some(121));
        assert_eq!(defi_cite("Vaincre le boss."), None);
        assert!(conseil_defi("Prudent", "Les combattants alliés ne doivent jamais finir leur tour sur une cellule adjacente à celle d'un ennemi.").contains("contact"));
        assert!(conseil_defi("Un Mulou dans la Bergerie", "Les ennemis ne doivent pas recevoir de soin.").contains("soins"));
        assert!(conseil_defi("Statue", "").contains("case de départ"));
        assert_eq!(condition_propre("en moins de {1} tours"), "en moins de N tours");
    }
}
