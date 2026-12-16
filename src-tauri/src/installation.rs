//! Installation automatique d'une nouvelle version (après confirmation de l'utilisateur).
//!
//! 1. Le zip de la release GitHub est téléchargé dans `.kompagnon-maj\` à côté de l'exe
//!    (la progression est envoyée à la fenêtre par l'événement « maj-progression »).
//! 2. Il est décompressé dans ce même dossier ; on vérifie qu'il contient bien Kompagnon.exe.
//! 3. Chaque fichier en place est renommé en « nom.ancien-kompagnon » (Windows accepte de
//!    renommer un exe ou une dll en cours d'utilisation, pas de les écraser), puis le nouveau
//!    est copié à sa place. Au moindre problème, tout est remis comme avant.
//! 4. Le nouvel exe est lancé avec `--apres-maj` (il attend que l'ancien soit fermé) et
//!    l'ancien se ferme. Au démarrage suivant, les « .ancien-kompagnon » sont supprimés.
//!
//! Les réglages et données (config.json, team, ordre de combat, carnet PL…) sont dans le
//! dossier de configuration (AppData), pas à côté de l'exe : ils ne sont jamais touchés.
//! Par sécurité, aucun fichier .json du zip n'est installé.

use crate::config;
use crate::Etat;
use serde::Serialize;
use std::fs;
use std::io::{Read, Write};
use std::path::{Component, Path, PathBuf};
use std::sync::atomic::{AtomicBool, Ordering};
use std::time::Duration;
use tauri::{AppHandle, Emitter, State};

/// Dossier de travail, à côté de l'exe.
pub const DOSSIER_TRAVAIL: &str = ".kompagnon-maj";
/// Suffixe des anciens fichiers, supprimés au démarrage suivant.
pub const SUFFIXE_ANCIEN: &str = ".ancien-kompagnon";
/// Argument donné au nouvel exe.
pub const ARG_APRES_MAJ: &str = "--apres-maj";
/// Taille maximale acceptée pour le zip (le vrai fait ~3 Mo).
const TAILLE_MAX: u64 = 200 * 1024 * 1024;

static EN_COURS: AtomicBool = AtomicBool::new(false);
static APRES_MAJ: AtomicBool = AtomicBool::new(false);

#[derive(Serialize, Clone)]
struct Progression {
    etape: &'static str,
    recu: u64,
    total: Option<u64>,
}

/// Vrai si l'adresse est un fichier joint à une release GitHub (le seul cas installable).
pub fn adresse_installable(url: &str) -> bool {
    url.starts_with("https://github.com/")
        && url.contains("/releases/download/")
        && url.to_lowercase().ends_with(".zip")
        && !url.chars().any(|c| c.is_whitespace() || c == '"')
}

/// Chemin relatif sûr (pas de « .. », pas de lecteur, pas de racine).
fn chemin_sur(nom: &str) -> Option<PathBuf> {
    let p = Path::new(nom);
    let mut sortie = PathBuf::new();
    for c in p.components() {
        match c {
            Component::Normal(x) => sortie.push(x),
            Component::CurDir => {}
            _ => return None,
        }
    }
    (!sortie.as_os_str().is_empty()).then_some(sortie)
}

/// Dans la liste des fichiers du zip, trouve le dossier qui contient Kompagnon.exe et la liste
/// des fichiers à installer (chemin dans le zip, chemin relatif dans le dossier de l'appli).
pub fn plan_installation(noms: &[String]) -> Result<Vec<(String, PathBuf)>, String> {
    let normaliser = |n: &str| n.replace('\\', "/");
    let exe = noms
        .iter()
        .map(|n| normaliser(n))
        .filter(|n| {
            let bas = n.to_lowercase();
            bas == "kompagnon.exe" || bas.ends_with("/kompagnon.exe")
        })
        .min_by_key(|n| n.len())
        .ok_or("le zip ne contient pas Kompagnon.exe")?;
    let prefixe = &exe[..exe.len() - "kompagnon.exe".len()];
    let mut plan = Vec::new();
    for nom in noms {
        let n = normaliser(nom);
        if n.ends_with('/') || !n.starts_with(prefixe) {
            continue;
        }
        let rel = &n[prefixe.len()..];
        if rel.to_lowercase().ends_with(".json") || rel.to_lowercase().ends_with(SUFFIXE_ANCIEN) {
            continue;
        }
        if let Some(p) = chemin_sur(rel) {
            plan.push((nom.clone(), p));
        }
    }
    Ok(plan)
}

fn nom_ancien(p: &Path) -> PathBuf {
    let mut s = p.as_os_str().to_owned();
    s.push(SUFFIXE_ANCIEN);
    PathBuf::from(s)
}

/// Remplace les fichiers de `dossier` par ceux de `source` (chemins relatifs de `fichiers`).
/// `exe_actuel` : chemin de l'exe en cours ; le Kompagnon.exe du zip prend sa place, même si
/// l'utilisateur l'a renommé. En cas d'erreur, tout est remis comme avant.
pub fn remplacer(dossier: &Path, exe_actuel: &Path, source: &Path, fichiers: &[PathBuf]) -> Result<(), String> {
    // (cible, ancien renommé ?)
    let mut faits: Vec<(PathBuf, bool)> = Vec::new();
    let resultat = (|| -> Result<(), String> {
        for rel in fichiers {
            let est_exe = rel.to_string_lossy().eq_ignore_ascii_case("kompagnon.exe");
            let cible = if est_exe { exe_actuel.to_path_buf() } else { dossier.join(rel) };
            let ancien = nom_ancien(&cible);
            let existait = cible.exists();
            if existait {
                if ancien.exists() {
                    fs::remove_file(&ancien).map_err(|e| format!("{} : {e}", ancien.display()))?;
                }
                fs::rename(&cible, &ancien).map_err(|e| format!("{} : {e}", cible.display()))?;
            } else if let Some(parent) = cible.parent() {
                fs::create_dir_all(parent).map_err(|e| format!("{} : {e}", parent.display()))?;
            }
            faits.push((cible.clone(), existait));
            fs::copy(source.join(rel), &cible).map_err(|e| format!("{} : {e}", cible.display()))?;
        }
        Ok(())
    })();
    if resultat.is_err() {
        for (cible, existait) in faits.iter().rev() {
            let _ = fs::remove_file(cible);
            if *existait {
                let _ = fs::rename(nom_ancien(cible), cible);
            }
        }
    }
    resultat
}

/// Supprime les restes d'une mise à jour (anciens fichiers, dossier de travail).
pub fn nettoyer(dossier: &Path) {
    fn parcourir(d: &Path, profondeur: u8) {
        let Ok(entrees) = fs::read_dir(d) else { return };
        for e in entrees.flatten() {
            let p = e.path();
            if p.is_dir() {
                if profondeur < 3 {
                    parcourir(&p, profondeur + 1);
                }
            } else if p.to_string_lossy().ends_with(SUFFIXE_ANCIEN) {
                let _ = fs::remove_file(&p);
            }
        }
    }
    parcourir(dossier, 0);
    let _ = fs::remove_dir_all(dossier.join(DOSSIER_TRAVAIL));
}

/// Décompresse les fichiers du plan dans `dest`.
fn decompresser(zip: &Path, dest: &Path) -> Result<Vec<PathBuf>, String> {
    let f = fs::File::open(zip).map_err(|e| format!("zip illisible : {e}"))?;
    let mut archive = zip::ZipArchive::new(f).map_err(|e| format!("zip abîmé : {e}"))?;
    let noms: Vec<String> = archive.file_names().map(String::from).collect();
    let plan = plan_installation(&noms)?;
    let mut fichiers = Vec::new();
    for (nom, rel) in plan {
        let mut entree = archive.by_name(&nom).map_err(|e| format!("zip abîmé : {e}"))?;
        let sortie = dest.join(&rel);
        if let Some(parent) = sortie.parent() {
            fs::create_dir_all(parent).map_err(|e| format!("décompression impossible : {e}"))?;
        }
        let mut out = fs::File::create(&sortie).map_err(|e| format!("décompression impossible : {e}"))?;
        std::io::copy(&mut entree.by_ref().take(TAILLE_MAX), &mut out).map_err(|e| format!("zip abîmé : {e}"))?;
        fichiers.push(rel);
    }
    // Le nouvel exe doit être un vrai programme Windows (commence par « MZ »).
    let exe = fichiers
        .iter()
        .find(|r| r.to_string_lossy().eq_ignore_ascii_case("kompagnon.exe"))
        .ok_or("le zip ne contient pas Kompagnon.exe")?;
    let mut debut = [0u8; 2];
    fs::File::open(dest.join(exe))
        .and_then(|mut f| f.read_exact(&mut debut))
        .map_err(|e| format!("Kompagnon.exe illisible : {e}"))?;
    if &debut != b"MZ" {
        return Err("le Kompagnon.exe du zip n'est pas un programme Windows".into());
    }
    Ok(fichiers)
}

async fn telecharger(app: &AppHandle, etat: &Etat, url: &str, vers: &Path) -> Result<(), String> {
    let mut reponse = etat
        .http
        .get(url)
        .timeout(Duration::from_secs(600))
        .send()
        .await
        .map_err(|e| format!("téléchargement impossible : {e}"))?;
    if !reponse.status().is_success() {
        return Err(format!("téléchargement impossible : le serveur a répondu {}", reponse.status().as_u16()));
    }
    let total = reponse.content_length();
    if total.unwrap_or(0) > TAILLE_MAX {
        return Err("fichier de mise à jour trop gros".into());
    }
    let mut f = fs::File::create(vers).map_err(|e| format!("écriture impossible à côté de Kompagnon.exe : {e}"))?;
    let mut recu = 0u64;
    let mut dernier_envoi = 0u64;
    let _ = app.emit("maj-progression", Progression { etape: "telechargement", recu, total });
    while let Some(morceau) = reponse.chunk().await.map_err(|e| format!("téléchargement coupé : {e}"))? {
        recu += morceau.len() as u64;
        if recu > TAILLE_MAX {
            return Err("fichier de mise à jour trop gros".into());
        }
        f.write_all(&morceau).map_err(|e| format!("écriture impossible : {e}"))?;
        if recu - dernier_envoi >= 64 * 1024 {
            dernier_envoi = recu;
            let _ = app.emit("maj-progression", Progression { etape: "telechargement", recu, total });
        }
    }
    f.flush().map_err(|e| format!("écriture impossible : {e}"))?;
    if let Some(t) = total {
        if recu != t {
            return Err("téléchargement incomplet, réessaie".into());
        }
    }
    let _ = app.emit("maj-progression", Progression { etape: "telechargement", recu, total: Some(recu) });
    Ok(())
}

async fn installer(app: &AppHandle, etat: &Etat) -> Result<(), String> {
    let maj = crate::maj::derniere(etat).ok_or("aucune nouvelle version connue")?;
    let url = maj.url.filter(|u| adresse_installable(u)).ok_or("cette version doit être téléchargée à la main")?;
    let exe = std::env::current_exe().map_err(|e| format!("exe introuvable : {e}"))?;
    let dossier = exe.parent().ok_or("dossier de Kompagnon introuvable")?.to_path_buf();
    let travail = dossier.join(DOSSIER_TRAVAIL);
    let _ = fs::remove_dir_all(&travail);
    fs::create_dir_all(&travail).map_err(|e| format!("impossible d'écrire dans le dossier de Kompagnon ({}) : {e}", dossier.display()))?;
    config::journal(&format!("Mise à jour vers {} : téléchargement de {url}", maj.version));

    let zip = travail.join("maj.zip");
    telecharger(app, etat, &url, &zip).await?;

    let _ = app.emit("maj-progression", Progression { etape: "installation", recu: 0, total: None });
    let nouveaux = travail.join("fichiers");
    let fichiers = decompresser(&zip, &nouveaux)?;
    remplacer(&dossier, &exe, &nouveaux, &fichiers)?;
    config::journal(&format!("Mise à jour vers {} installée ({} fichiers), redémarrage", maj.version, fichiers.len()));

    let _ = app.emit("maj-progression", Progression { etape: "redemarrage", recu: 0, total: None });
    if let Err(e) = std::process::Command::new(&exe).arg(ARG_APRES_MAJ).current_dir(&dossier).spawn() {
        // Les nouveaux fichiers sont en place : il suffit de relancer à la main.
        return Err(format!("nouvelle version installée, mais relance impossible ({e}) : relance Kompagnon toi-même"));
    }
    let app2 = app.clone();
    tauri::async_runtime::spawn(async move {
        tokio::time::sleep(Duration::from_millis(400)).await;
        crate::placement::sauver_maintenant(&app2);
        app2.exit(0);
    });
    Ok(())
}

/// Appelé par le bouton « Oui, installer » du bandeau.
#[tauri::command]
pub async fn installer_maj(app: AppHandle, etat: State<'_, Etat>) -> Result<(), String> {
    if EN_COURS.swap(true, Ordering::SeqCst) {
        return Err("Mise à jour déjà en cours.".into());
    }
    let r = installer(&app, &etat).await;
    if let Err(e) = &r {
        EN_COURS.store(false, Ordering::SeqCst);
        config::journal(&format!("Mise à jour échouée : {e}"));
        if let Some(d) = std::env::current_exe().ok().and_then(|e| e.parent().map(Path::to_path_buf)) {
            let _ = fs::remove_dir_all(d.join(DOSSIER_TRAVAIL));
        }
    }
    r.map_err(|e| format!("Mise à jour impossible : {e}"))
}

/// Au lancement : si on vient d'une mise à jour, attend que l'ancien Kompagnon soit fermé.
/// Renvoie vrai dans ce cas (la deuxième instance ne doit alors pas se contenter de réveiller
/// l'ancienne).
pub fn au_lancement() -> bool {
    if !std::env::args().any(|a| a == ARG_APRES_MAJ) {
        return false;
    }
    APRES_MAJ.store(true, Ordering::SeqCst);
    for _ in 0..100 {
        if !crate::fenetres::instance_en_cours() {
            break;
        }
        std::thread::sleep(Duration::from_millis(200));
    }
    true
}

/// Au démarrage : supprime les restes d'une mise à jour précédente.
pub fn nettoyer_au_demarrage() {
    if let Some(d) = std::env::current_exe().ok().and_then(|e| e.parent().map(Path::to_path_buf)) {
        nettoyer(&d);
    }
}

/// La fenêtre principale demande si l'appli vient d'être mise à jour (une seule fois vrai).
#[tauri::command]
pub fn vient_d_etre_mis_a_jour() -> bool {
    APRES_MAJ.swap(false, Ordering::SeqCst)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn s(v: &[&str]) -> Vec<String> {
        v.iter().map(|x| x.to_string()).collect()
    }

    #[test]
    fn adresses() {
        assert!(adresse_installable("https://github.com/sc4fgtk5jk-png/Kompagnon/releases/download/v0.35.0/Kompagnon-0.35.0-Windows.zip"));
        assert!(!adresse_installable("https://github.com/sc4fgtk5jk-png/Kompagnon/releases/tag/v0.35.0"));
        assert!(!adresse_installable("http://github.com/a/b/releases/download/v1/x.zip"));
        assert!(!adresse_installable("https://evil.com/github.com/releases/download/x.zip"));
        assert!(!adresse_installable("https://drive.google.com/x.zip"));
    }

    #[test]
    fn plan_avec_dossier() {
        let plan = plan_installation(&s(&[
            "Kompagnon-0.35.0/",
            "Kompagnon-0.35.0/Kompagnon.exe",
            "Kompagnon-0.35.0/WebView2Loader.dll",
            "Kompagnon-0.35.0/A LIRE.txt",
            "Kompagnon-0.35.0/config.json",
            "Kompagnon-0.35.0/../../Windows/x.dll",
            "autre/truc.txt",
        ]))
        .unwrap();
        let rels: Vec<String> = plan.iter().map(|(_, r)| r.to_string_lossy().into_owned()).collect();
        assert_eq!(rels, vec!["Kompagnon.exe", "WebView2Loader.dll", "A LIRE.txt"]);
        assert_eq!(plan[0].0, "Kompagnon-0.35.0/Kompagnon.exe");
    }

    #[test]
    fn plan_a_plat_et_sans_exe() {
        let plan = plan_installation(&s(&["Kompagnon.exe", "WebView2Loader.dll"])).unwrap();
        assert_eq!(plan.len(), 2);
        assert!(plan_installation(&s(&["Kompagnon-0.35/A LIRE.txt"])).is_err());
    }

    fn dossier_test(nom: &str) -> PathBuf {
        let d = std::env::temp_dir().join(format!("kompagnon-test-{nom}-{}", std::process::id()));
        let _ = fs::remove_dir_all(&d);
        fs::create_dir_all(&d).unwrap();
        d
    }

    #[test]
    fn remplacement_et_nettoyage() {
        let d = dossier_test("remplacer");
        let appli = d.join("appli");
        let src = d.join("src");
        fs::create_dir_all(&appli).unwrap();
        fs::create_dir_all(&src).unwrap();
        // L'utilisateur a renommé son exe ; il garde un fichier à lui.
        fs::write(appli.join("Mon Kompagnon.exe"), "ancien exe").unwrap();
        fs::write(appli.join("WebView2Loader.dll"), "ancienne dll").unwrap();
        fs::write(appli.join("mes-notes.txt"), "à moi").unwrap();
        fs::write(src.join("Kompagnon.exe"), "nouvel exe").unwrap();
        fs::write(src.join("WebView2Loader.dll"), "nouvelle dll").unwrap();
        fs::write(src.join("A LIRE.txt"), "lis-moi").unwrap();
        let fichiers: Vec<PathBuf> = ["Kompagnon.exe", "WebView2Loader.dll", "A LIRE.txt"].iter().map(PathBuf::from).collect();
        remplacer(&appli, &appli.join("Mon Kompagnon.exe"), &src, &fichiers).unwrap();
        assert_eq!(fs::read_to_string(appli.join("Mon Kompagnon.exe")).unwrap(), "nouvel exe");
        assert_eq!(fs::read_to_string(appli.join("WebView2Loader.dll")).unwrap(), "nouvelle dll");
        assert_eq!(fs::read_to_string(appli.join("A LIRE.txt")).unwrap(), "lis-moi");
        assert_eq!(fs::read_to_string(appli.join("Mon Kompagnon.exe.ancien-kompagnon")).unwrap(), "ancien exe");
        assert!(!appli.join("Kompagnon.exe").exists());
        fs::create_dir_all(appli.join(DOSSIER_TRAVAIL)).unwrap();
        nettoyer(&appli);
        assert!(!appli.join("Mon Kompagnon.exe.ancien-kompagnon").exists());
        assert!(!appli.join("WebView2Loader.dll.ancien-kompagnon").exists());
        assert!(!appli.join(DOSSIER_TRAVAIL).exists());
        assert_eq!(fs::read_to_string(appli.join("mes-notes.txt")).unwrap(), "à moi");
        let _ = fs::remove_dir_all(&d);
    }

    #[test]
    fn echec_remet_tout_comme_avant() {
        let d = dossier_test("echec");
        let appli = d.join("appli");
        let src = d.join("src");
        fs::create_dir_all(&appli).unwrap();
        fs::create_dir_all(&src).unwrap();
        fs::write(appli.join("Kompagnon.exe"), "ancien exe").unwrap();
        fs::write(appli.join("WebView2Loader.dll"), "ancienne dll").unwrap();
        fs::write(src.join("Kompagnon.exe"), "nouvel exe").unwrap();
        // WebView2Loader.dll manque dans la source : la copie échoue.
        let fichiers: Vec<PathBuf> = ["Kompagnon.exe", "WebView2Loader.dll"].iter().map(PathBuf::from).collect();
        assert!(remplacer(&appli, &appli.join("Kompagnon.exe"), &src, &fichiers).is_err());
        assert_eq!(fs::read_to_string(appli.join("Kompagnon.exe")).unwrap(), "ancien exe");
        assert_eq!(fs::read_to_string(appli.join("WebView2Loader.dll")).unwrap(), "ancienne dll");
        assert!(!appli.join("Kompagnon.exe.ancien-kompagnon").exists());
        let _ = fs::remove_dir_all(&d);
    }

    #[test]
    fn decompression_vraie() {
        let d = dossier_test("zip");
        let zip_chemin = d.join("maj.zip");
        {
            let f = fs::File::create(&zip_chemin).unwrap();
            let mut z = zip::ZipWriter::new(f);
            let o = zip::write::SimpleFileOptions::default();
            z.add_directory("Kompagnon-0.35.0/", o).unwrap();
            z.start_file("Kompagnon-0.35.0/Kompagnon.exe", o).unwrap();
            z.write_all(b"MZ faux exe").unwrap();
            z.start_file("Kompagnon-0.35.0/WebView2Loader.dll", o).unwrap();
            z.write_all(b"dll").unwrap();
            z.start_file("Kompagnon-0.35.0/team.json", o).unwrap();
            z.write_all(b"{}").unwrap();
            z.finish().unwrap();
        }
        let fichiers = decompresser(&zip_chemin, &d.join("sortie")).unwrap();
        assert_eq!(fichiers.len(), 2);
        assert_eq!(fs::read(d.join("sortie/Kompagnon.exe")).unwrap(), b"MZ faux exe");
        assert!(!d.join("sortie/team.json").exists());
        let _ = fs::remove_dir_all(&d);
    }
}
