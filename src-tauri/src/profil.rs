use crate::{
    config::{self, Config},
    sauvegarde, Etat,
};
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use std::{collections::BTreeMap, fs::OpenOptions, io::Write, path::Path};
use tauri::{AppHandle, Manager, State};

const FICHIERS: [&str; 7] = [
    "progression.json",
    "pl.json",
    "chasse.json",
    "positions.json",
    "notes-persos.json",
    "checklist.json",
    "indices_chasse.json",
];
// Les notifications, adresses, automatismes, calibrages et chemins restent sur le PC.
const PORTABLE: &[&str] = &[
    "persos",
    "raccourci_suivant",
    "raccourci_precedent",
    "raccourci_recherche",
    "raccourci_objectif",
    "raccourci_overlay",
    "raccourci_clic_travers",
    "barre_etat",
    "barre_repli_s",
    "barre_boutons",
    "barre_aimantee",
    "overlay_compact",
    "overlay_opacite",
    "opacite_barre",
    "barre_compacte",
    "barre_verticale",
    "opacite_guide",
    "couleurs_cadres",
    "nom_cadres",
    "epaisseur_cadres",
    "vignettes_verticale",
    "vignettes_taille",
];
const LIMITE: usize = 16 * 1024 * 1024;
type Donnees = BTreeMap<String, Value>;
type Web = BTreeMap<String, String>;

#[derive(Serialize, Deserialize, Debug, PartialEq)]
#[serde(deny_unknown_fields)]
pub struct Profil {
    format: String,
    version: u32,
    reglages: Value,
    fichiers: Donnees,
    outils: Web,
}

fn portable(c: &Config) -> Value {
    let mut v = json!(c);
    v.as_object_mut()
        .unwrap()
        .retain(|k, _| PORTABLE.contains(&k.as_str()));
    v
}

fn capturer(d: &Path, c: &Config, outils: Web) -> Result<Profil, String> {
    let mut fichiers = Donnees::new();
    for nom in FICHIERS {
        let v = match sauvegarde::lire(d, nom).map_err(|e| format!("{nom} illisible • {e}"))? {
            sauvegarde::Lecture::Normale(v) => v.unwrap_or_else(|| json!({})),
            sauvegarde::Lecture::Secours(v) => v,
        };
        fichiers.insert(nom.into(), v);
    }
    Ok(Profil {
        format: "Kompagnon".into(),
        version: 1,
        reglages: portable(c),
        fichiers,
        outils,
    })
}

fn verifier(p: &Profil, c: &Config) -> Result<Config, String> {
    if p.format != "Kompagnon" || p.version != 1 {
        return Err("Version de profil incompatible.".into());
    }
    if p.fichiers.len() != FICHIERS.len()
        || p.reglages.as_object().map(|o| o.len()) != Some(PORTABLE.len())
    {
        return Err("Profil incomplet.".into());
    }
    let mut v = json!(c);
    for &k in PORTABLE {
        v[k] = p.reglages.get(k).ok_or("Réglage manquant")?.clone();
    }
    let mut config: Config = serde_json::from_value(v).map_err(|_| "Réglages invalides")?;
    config.reparer();
    for nom in FICHIERS {
        let val = p.fichiers.get(nom).ok_or("Rubrique manquante")?;
        if !sauvegarde::valide(nom, val) {
            return Err(format!("Rubrique invalide • {nom}"));
        }
    }
    if serde_json::to_vec(p).map_err(|e| e.to_string())?.len() > LIMITE {
        return Err("Profil supérieur à 16 Mio".into());
    }
    Ok(config)
}

fn exporter(d: &Path, p: &Profil, prefixe: &str) -> Result<String, String> {
    let chemin = d.join(format!(
        "Kompagnon-{prefixe}-{}.json",
        crate::maintenant_ms()
    ));
    let mut f = OpenOptions::new()
        .create_new(true)
        .write(true)
        .open(&chemin)
        .map_err(|e| e.to_string())?;
    serde_json::to_writer(&mut f, p).map_err(|e| e.to_string())?;
    f.flush()
        .and_then(|_| f.sync_all())
        .map_err(|e| e.to_string())?;
    Ok(chemin.to_string_lossy().into_owned())
}

fn appliquer(d: &Path, c: &mut Config, avant: &Profil, cible: &Profil) -> Result<(), String> {
    let config = verifier(cible, c)?;
    if capturer(d, c, avant.outils.clone())? != *avant {
        return Err("Le profil a changé. Recommence l’aperçu.".into());
    }
    let mut lot = Vec::new();
    for nom in FICHIERS {
        if avant.fichiers[nom] != cible.fichiers[nom] {
            lot.push((nom, &avant.fichiers[nom], &cible.fichiers[nom]));
        }
    }
    let ancien = json!(c);
    let nouveau = json!(config);
    if ancien != nouveau {
        lot.push(("config.json", &ancien, &nouveau));
    }
    sauvegarde::importer_lot(d, &lot)?;
    *c = config;
    Ok(())
}

// Lecture à la demande uniquement. Les textes bruts restent dans le journal local.
fn historique(d: &Path) -> Value {
    use std::io::Read;
    let mut verification = None;
    let mut installation = None;
    for nom in ["journal.txt", "journal.ancien.txt"] {
        let Ok(file) = std::fs::File::open(d.join(nom)) else {
            continue;
        };
        let mut bytes = Vec::new();
        if file.take(1024 * 1024).read_to_end(&mut bytes).is_err() {
            continue;
        }
        for ligne in String::from_utf8_lossy(&bytes).lines().rev() {
            let Some((date, texte)) = ligne.strip_prefix('[').and_then(|s| s.split_once("] "))
            else {
                continue;
            };
            if ![
                "Mise à jour",
                "Nouvelle version",
                "Vérification impossible",
                "Réponse de mise à jour",
                "Retour à la version",
            ]
            .iter()
            .any(|prefix| texte.starts_with(*prefix))
            {
                continue;
            }
            let Ok(date) = chrono::NaiveDateTime::parse_from_str(date, "%Y-%m-%d %H:%M:%S") else {
                continue;
            };
            let event =
                |code: &str| json!({"code":code,"date":date.format("%d/%m/%Y %H:%M").to_string()});
            if verification.is_none() {
                verification = match texte {
                    "Mise à jour : Kompagnon est à jour." => Some(event("aucune")),
                    t if t.starts_with("Nouvelle version disponible : ") => {
                        Some(event("disponible"))
                    }
                    t if t.starts_with("Vérification impossible : ")
                        || t.starts_with("Réponse de mise à jour illisible") =>
                    {
                        Some(event("erreur"))
                    }
                    _ => None,
                };
            }
            if installation.is_none() {
                installation = match texte {
                    t if t.starts_with("Mise à jour vers ")
                        && t.contains(" installée (")
                        && t.ends_with("redémarrage") =>
                    {
                        Some(event("installee"))
                    }
                    t if t.starts_with("Mise à jour échouée : ") => Some(event("echec")),
                    t if t.starts_with("Retour à la version d'avant impossible : ") => {
                        Some(event("retour_echec"))
                    }
                    t if t.starts_with("Retour à la version ") && t.contains(" (depuis ") => {
                        Some(event("retour"))
                    }
                    t if t.starts_with("Mise à jour vers ")
                        && t.contains(" : téléchargement de ") =>
                    {
                        Some(event("inconnue"))
                    }
                    _ => None,
                };
            }
            if verification.is_some() && installation.is_some() {
                break;
            }
        }
        if verification.is_some() && installation.is_some() {
            break;
        }
    }
    json!({"verification":verification,"installation":installation})
}

#[tauri::command]
pub fn profil_bilan(app: AppHandle) -> Result<Value, String> {
    let d = config::dossier(&app)?;
    let mut normaux = 0;
    let mut secours = 0;
    let mut erreurs = 0;
    for nom in FICHIERS.into_iter().chain(["config.json"]) {
        match sauvegarde::lire(&d, nom) {
            Ok(sauvegarde::Lecture::Normale(Some(_))) => normaux += 1,
            Ok(sauvegarde::Lecture::Normale(None)) => (),
            Ok(sauvegarde::Lecture::Secours(_)) => secours += 1,
            Err(_) => erreurs += 1,
        }
    }
    let copies = match std::fs::read_dir(d.join(crate::installation::DOSSIER_SAUVEGARDES)) {
        Ok(entries) => Some(
            entries
                .flatten()
                .filter(|e| {
                    e.file_name().to_string_lossy().starts_with("avant-")
                        && e.file_type().is_ok_and(|t| t.is_dir())
                })
                .count(),
        ),
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => Some(0),
        Err(_) => None,
    };
    Ok(
        json!({"version":crate::VERSION,"normaux":normaux,"secours":secours,"erreurs":erreurs,"copies":copies,"historique":historique(&d)}),
    )
}

#[tauri::command]
pub fn profil_lire(app: AppHandle, etat: State<'_, Etat>, outils: Web) -> Result<Profil, String> {
    let c = etat.config.lock().unwrap();
    let p = capturer(&config::dossier(&app)?, &c, outils)?;
    verifier(&p, &c)?;
    Ok(p)
}

#[tauri::command]
pub fn profil_verifier(etat: State<'_, Etat>, profil: Profil) -> Result<(), String> {
    verifier(&profil, &etat.config.lock().unwrap()).map(|_| ())
}

#[tauri::command]
pub fn profil_exporter(
    app: AppHandle,
    etat: State<'_, Etat>,
    profil: Profil,
    secours: bool,
) -> Result<String, String> {
    verifier(&profil, &etat.config.lock().unwrap())?;
    let d = app.path().download_dir().map_err(|e| e.to_string())?;
    exporter(&d, &profil, if secours { "avant-import" } else { "profil" })
}

#[tauri::command]
pub fn profil_importer(
    app: AppHandle,
    etat: State<'_, Etat>,
    avant: Profil,
    profil: Profil,
) -> Result<(), String> {
    let d = config::dossier(&app)?;
    {
        let mut c = etat.config.lock().unwrap();
        appliquer(&d, &mut c, &avant, &profil)?;
    }
    // Ne pas laisser les anciennes vues réécrire leurs données après restauration.
    app.request_restart();
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    fn dossier(id: &str) -> std::path::PathBuf {
        let d = std::env::temp_dir().join(format!(
            "kompagnon-profil-{id}-{}-{}",
            std::process::id(),
            crate::maintenant_ms()
        ));
        std::fs::create_dir(&d).unwrap();
        d
    }
    #[test]
    fn historique_local_separe_les_resultats_et_filtre_les_details() {
        let d = dossier("diagnostic");
        assert!(historique(&d)["verification"].is_null());
        std::fs::write(
            d.join("journal.ancien.txt"),
            "[2026-10-12 08:04:00] Mise à jour échouée : adresse-privee\n",
        )
        .unwrap();
        let log = d.join("journal.txt");
        std::fs::write(&log, "[2026-10-13 07:00:00] Vérification impossible : perso-secret\n[2026-10-13 08:00:00] Mise à jour : Kompagnon est à jour.\n[invalide] Mise à jour échouée : erreur").unwrap();
        let h = historique(&d);
        assert_eq!(h["installation"]["code"], "echec");
        assert_eq!(h["verification"]["code"], "aucune");
        assert_eq!(h["verification"]["date"], "13/10/2026 08:00");
        assert!(!h.to_string().contains("privee"));
        std::fs::write(&log, "[2026-10-13 08:30:00] Mise à jour vers 0.64.0 installée (5 fichiers), redémarrage\n[2026-10-13 08:31:00] Vérification impossible : perso-secret").unwrap();
        let h = historique(&d);
        assert_eq!(h["installation"]["code"], "installee");
        assert_eq!(h["verification"]["code"], "erreur");
        assert!(!h.to_string().contains("secret"));
        std::fs::remove_dir_all(d).unwrap();
    }
    #[test]
    fn transfert_et_retour() {
        let d = dossier("aller");
        let mut c = Config {
            notif_sujet: "local-confidentiel".into(),
            ..Config::default()
        };
        c.reparer();
        let a = capturer(&d, &c, Web::new()).unwrap();
        let chemin = exporter(&d, &a, "test").unwrap();
        let data = std::fs::read_to_string(chemin).unwrap();
        assert!(!data.contains("local-confidentiel"));
        let mut b: Profil = serde_json::from_str(&data).unwrap();
        b.fichiers.insert(
            "progression.json".into(),
            json!({"Cra":{"faits":[1]},"Eni":{"faits":[2]}}),
        );
        b.fichiers
            .insert("pl.json".into(), json!({"archives":[{}]}));
        b.reglages["opacite_barre"] = json!(76);
        appliquer(&d, &mut c, &a, &b).unwrap();
        assert_eq!(c.notif_sujet, "local-confidentiel");
        assert_eq!(capturer(&d, &c, Web::new()).unwrap(), b);
        assert!(appliquer(&d, &mut c, &a, &b).is_err());
        appliquer(&d, &mut c, &b, &a).unwrap();
        assert_eq!(capturer(&d, &c, Web::new()).unwrap(), a);
    }
    #[test]
    fn refus_avant_ecriture() {
        let d = dossier("refus");
        let c = Config::default();
        let mut p = capturer(&d, &c, Web::new()).unwrap();
        p.version = 2;
        assert!(verifier(&p, &c).is_err());
        p.version = 1;
        p.fichiers
            .insert("pl.json".into(), json!({"archives":false}));
        assert!(verifier(&p, &c).is_err());
        p.fichiers.insert("../test".into(), json!({}));
        assert!(verifier(&p, &c).is_err());
        assert_eq!(std::fs::read_dir(d).unwrap().count(), 0);
    }
}
