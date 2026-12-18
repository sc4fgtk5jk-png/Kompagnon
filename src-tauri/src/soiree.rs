//! Parcours d'une soirée (feuille de route 0.57) : jusqu'à 3 donjons choisis par le joueur,
//! remis dans l'ordre le plus court. Pour chaque donjon : le zaap le plus proche de l'entrée
//! (même monde) et la marche restante. Rien n'est envoyé au jeu : le /travel de l'entrée se
//! copie sur un clic.

use crate::carte::Repere;
use crate::{carte, dofusdb, donjons, Etat};
use serde::Serialize;
use tauri::State;

#[derive(Clone, Debug, Serialize, PartialEq)]
pub struct Etape {
    pub id: i64,
    pub nom: String,
    pub niveau: i64,
    pub entree: Option<(i64, i64)>,
    pub monde: u32,
    /// Zaap le plus proche de l'entrée (même monde).
    pub zaap: Option<(i64, i64)>,
    /// Cartes à marcher depuis le zaap (ou depuis l'étape d'avant si c'est plus court).
    pub marche: Option<i64>,
    /// true : plus court d'y aller à pied depuis l'étape d'avant que par le zaap.
    pub a_pied: bool,
}

/// Les donjons demandés, avant calcul : id, nom, niveau, entrée, monde.
pub type Donjon = (i64, String, i64, Option<(i64, i64)>, u32);

fn dist(a: (i64, i64), b: (i64, i64)) -> i64 {
    (a.0 - b.0).abs() + (a.1 - b.1).abs()
}

fn zaap_proche(zaaps: &[Repere], entree: (i64, i64), monde: u32) -> Option<(i64, i64)> {
    zaaps
        .iter()
        .filter(|r| r.genre == "zaap" && r.monde == monde)
        .map(|r| (r.x, r.y))
        .min_by_key(|z| dist(*z, entree))
}

/// Ordre glouton : à chaque fois, le donjon le moins loin à pied (depuis son zaap ou depuis
/// l'endroit où on est). Les donjons sans entrée connue passent à la fin.
pub fn ordonner(depart: Option<(i64, i64)>, donjons: Vec<Donjon>, zaaps: &[Repere]) -> Vec<Etape> {
    let mut restants: Vec<Etape> = donjons
        .into_iter()
        .map(|(id, nom, niveau, entree, monde)| {
            let zaap = entree.and_then(|e| zaap_proche(zaaps, e, monde));
            Etape { id, nom, niveau, entree, monde, zaap, marche: entree.zip(zaap).map(|(e, z)| dist(e, z)), a_pied: false }
        })
        .collect();
    let mut ici = depart;
    let mut ordre = Vec::new();
    while !restants.is_empty() {
        let cout = |e: &Etape| -> (i64, bool) {
            let Some(entree) = e.entree else { return (i64::MAX, false) };
            let par_zaap = e.marche.unwrap_or(i64::MAX - 1);
            match ici {
                Some(p) if dist(p, entree) < par_zaap => (dist(p, entree), true),
                _ => (par_zaap, false),
            }
        };
        let (i, (c, pied)) = restants.iter().enumerate().map(|(i, e)| (i, cout(e))).min_by_key(|(_, c)| c.0).unwrap();
        let mut e = restants.remove(i);
        if pied && c != i64::MAX {
            e.a_pied = true;
            e.marche = Some(c);
        }
        if e.entree.is_some() {
            ici = e.entree;
        }
        ordre.push(e);
    }
    ordre
}

/// Calcule le parcours pour les donjons choisis (3 au plus), depuis la position du joueur.
#[tauri::command]
pub async fn parcours_soiree(etat: State<'_, Etat>, ids: Vec<i64>, depart: Option<(i64, i64)>) -> Result<Vec<Etape>, String> {
    let ids: Vec<i64> = dofusdb::sans_doublons(ids).into_iter().take(3).collect();
    let liste = donjons::liste(&etat.http).await?;
    let choisis: Vec<&donjons::ResumeDonjon> = ids.iter().filter_map(|id| liste.iter().find(|d| d.id == *id)).collect();
    let cartes: Vec<i64> = choisis.iter().map(|d| d.entree_carte).filter(|c| *c > 0).collect();
    let pos = dofusdb::positions_cartes(&etat.http, &etat.dofusdb, &cartes).await.unwrap_or_default();
    let zaaps = carte::reperes(&etat.http).await.unwrap_or_default();
    let donjons = choisis
        .iter()
        .map(|d| {
            let monde = dofusdb::monde_de_carte(&etat.dofusdb, d.entree_carte).unwrap_or(1) as u32;
            (d.id, d.nom.clone(), d.niveau, pos.get(&d.entree_carte).copied(), monde)
        })
        .collect();
    Ok(ordonner(depart, donjons, &zaaps))
}

#[cfg(test)]
mod tests {
    use super::*;

    fn zaap(x: i64, y: i64, monde: u32) -> Repere {
        Repere { genre: "zaap".into(), nom: "Zaap".into(), x, y, monde }
    }

    #[test]
    fn ordre_par_marche_depuis_le_zaap() {
        let zaaps = vec![zaap(0, 0, 1), zaap(10, 10, 1), zaap(-5, 20, 1), zaap(0, 0, 2)];
        let donjons = vec![
            (1, "Loin".to_string(), 50, Some((-5, 26)), 1),  // 6 cartes du zaap (-5,20)
            (2, "Proche".to_string(), 60, Some((11, 10)), 1), // 1 carte du zaap (10,10)
            (3, "Sans entrée".to_string(), 70, None, 1),
        ];
        let o = ordonner(None, donjons, &zaaps);
        assert_eq!(o.iter().map(|e| e.id).collect::<Vec<_>>(), vec![2, 1, 3]);
        assert_eq!((o[0].zaap, o[0].marche, o[0].a_pied), (Some((10, 10)), Some(1), false));
        assert_eq!((o[1].zaap, o[1].marche), (Some((-5, 20)), Some(6)));
        assert_eq!((o[2].zaap, o[2].marche), (None, None));
    }

    #[test]
    fn a_pied_si_plus_court() {
        let zaaps = vec![zaap(0, 0, 1)];
        let donjons = vec![(1, "A".to_string(), 1, Some((20, 0)), 1), (2, "B".to_string(), 1, Some((22, 0)), 1)];
        let o = ordonner(Some((19, 0)), donjons, &zaaps);
        assert_eq!(o.iter().map(|e| (e.id, e.marche, e.a_pied)).collect::<Vec<_>>(), vec![(1, Some(1), true), (2, Some(2), true)]);
    }

    #[test]
    fn zaap_du_meme_monde() {
        let zaaps = vec![zaap(0, 0, 1), zaap(1, 1, 42)];
        let o = ordonner(None, vec![(1, "Source".to_string(), 200, Some((2, 2)), 42)], &zaaps);
        assert_eq!(o[0].zaap, Some((1, 1)));
    }
}
