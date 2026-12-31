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
/// Argument donné à l'exe remis en place par « Revenir à la version d'avant ».
pub const ARG_APRES_RETOUR: &str = "--apres-retour";
/// Copie de la version d'avant (à côté de l'exe), pour pouvoir y revenir.
pub const DOSSIER_PRECEDENTE: &str = ".kompagnon-precedente";
/// Version en cours au moment d'installer, lue au démarrage suivant pour nommer la copie.
const FICHIER_ANCIENNE_VERSION: &str = ".kompagnon-ancienne-version.txt";
/// Dossier des sauvegardes de réglages (dans le dossier de configuration).
pub const DOSSIER_SAUVEGARDES: &str = "sauvegardes";
/// Nombre de sauvegardes gardées.
const SAUVEGARDES_GARDEES: usize = 5;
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
    let Some(chemin) = url.strip_prefix("https://github.com/sc4fgtk5jk-png/Tizecaille-Organizer-Dofus-3-Overlays-/releases/download/") else {
        return false;
    };
    let Some((tag, fichier)) = chemin.split_once('/') else { return false };
    let valide = |s: &str| !s.is_empty() && s != "." && s != ".."
        && s.bytes().all(|c| c.is_ascii_alphanumeric() || b"._-".contains(&c));
    valide(tag) && fichier == "Tizecaille.zip"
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
            matches!(bas.rsplit('/').next(), Some("kompagnon.exe" | "tizécaille.exe"))
        })
        .min_by_key(|n| n.len())
        .ok_or("le zip ne contient pas Tizécaille.exe")?;
    let prefixe = &exe[..exe.rfind('/').map_or(0, |i| i + 1)];
    let mut plan = Vec::new();
    for nom in noms {
        let n = normaliser(nom);
        if n.ends_with('/') || !n.starts_with(prefixe) {
            continue;
        }
        let rel = &n[prefixe.len()..];
        // Nom interne commun pour remplacer le fichier courant et conserver le retour arrière.
        let rel = if rel.eq_ignore_ascii_case("Tizécaille.exe") { "Kompagnon.exe" } else { rel };
        if rel.to_lowercase().ends_with(".json") || rel.to_lowercase().ends_with(SUFFIXE_ANCIEN) {
            continue;
        }
        if chemin_sur(rel).is_some() {
            // Même périmètre que le contrôle des livraisons dans la CI.
            let autorises = ["Kompagnon.exe", "WebView2Loader.dll", "A LIRE.txt", "icon-512.png", "logo.svg"];
            let Some(canonique) = autorises.iter().find(|f| rel.eq_ignore_ascii_case(f)) else {
                return Err("Fichier inattendu dans la livraison Windows".into());
            };
            if plan.iter().any(|(_, cible)| cible == &PathBuf::from(canonique)) {
                return Err("Fichier en double dans la livraison Windows".into());
            }
            plan.push((nom.clone(), PathBuf::from(canonique)));
        }
    }
    Ok(plan)
}

/// Fichier encore tenu par Windows (antivirus qui analyse l'exe, ancienne instance qui se
/// ferme…) : erreurs 32 (utilisé par un autre processus) et 5 (accès refusé). On réessaie
/// plusieurs fois en attendant un peu, au lieu d'échouer au premier clic (bug vu par Kevin).
fn est_verrou(e: &std::io::Error) -> bool {
    matches!(e.raw_os_error(), Some(32) | Some(33) | Some(5))
}

fn avec_essais<T>(mut f: impl FnMut() -> std::io::Result<T>) -> std::io::Result<T> {
    let mut attente = 200u64;
    for _ in 0..8 {
        match f() {
            Err(e) if est_verrou(&e) => {
                std::thread::sleep(Duration::from_millis(attente));
                attente = (attente * 2).min(2000);
            }
            r => return r,
        }
    }
    f()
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
                    avec_essais(|| fs::remove_file(&ancien)).map_err(|e| format!("{} : {e}", ancien.display()))?;
                }
                avec_essais(|| fs::rename(&cible, &ancien)).map_err(|e| format!("{} : {e}", cible.display()))?;
            } else if let Some(parent) = cible.parent() {
                fs::create_dir_all(parent).map_err(|e| format!("{} : {e}", parent.display()))?;
            }
            faits.push((cible.clone(), existait));
            avec_essais(|| fs::copy(source.join(rel), &cible)).map_err(|e| format!("{} : {e}", cible.display()))?;
        }
        Ok(())
    })();
    if resultat.is_err() {
        for (cible, existait) in faits.iter().rev() {
            let _ = avec_essais(|| fs::remove_file(cible));
            if *existait {
                let _ = avec_essais(|| fs::rename(nom_ancien(cible), cible));
            }
        }
    }
    resultat
}

/// Range les restes d'une mise à jour : les anciens fichiers (« .ancien-kompagnon ») vont dans
/// `.kompagnon-precedente\` (sans le suffixe), avec le numéro de l'ancienne version, pour
/// pouvoir y revenir. L'exe y est toujours rangé sous le nom « Kompagnon.exe ».
/// Le dossier de travail est supprimé.
pub fn nettoyer(dossier: &Path, exe_actuel: &Path) {
    fn parcourir(d: &Path, profondeur: u8, trouves: &mut Vec<PathBuf>) {
        let Ok(entrees) = fs::read_dir(d) else { return };
        for e in entrees.flatten() {
            let p = e.path();
            if p.is_dir() {
                let nom = e.file_name();
                if profondeur < 3 && nom != DOSSIER_PRECEDENTE && nom != DOSSIER_TRAVAIL {
                    parcourir(&p, profondeur + 1, trouves);
                }
            } else if p.to_string_lossy().ends_with(SUFFIXE_ANCIEN) {
                trouves.push(p);
            }
        }
    }
    let mut anciens = Vec::new();
    parcourir(dossier, 0, &mut anciens);
    let fichier_version = dossier.join(FICHIER_ANCIENNE_VERSION);
    if !anciens.is_empty() {
        let precedente = dossier.join(DOSSIER_PRECEDENTE);
        let _ = fs::remove_dir_all(&precedente);
        let mut ok = fs::create_dir_all(&precedente).is_ok();
        let exe_ancien = nom_ancien(exe_actuel);
        for p in &anciens {
            let rel = if *p == exe_ancien {
                PathBuf::from("Kompagnon.exe")
            } else {
                let Ok(r) = p.strip_prefix(dossier) else { let _ = fs::remove_file(p); continue };
                let t = r.to_string_lossy();
                PathBuf::from(&t[..t.len() - SUFFIXE_ANCIEN.len()])
            };
            let cible = precedente.join(&rel);
            if let Some(parent) = cible.parent() {
                let _ = fs::create_dir_all(parent);
            }
            // Même disque : un simple renommage ; sinon copie.
            if ok && fs::rename(p, &cible).is_err() {
                ok = fs::copy(p, &cible).is_ok();
            }
            let _ = fs::remove_file(p);
        }
        let version = fs::read_to_string(&fichier_version).unwrap_or_default();
        if ok && !version.trim().is_empty() {
            let _ = fs::write(precedente.join("version.txt"), version.trim());
        } else {
            let _ = fs::remove_dir_all(&precedente);
        }
    }
    let _ = fs::remove_file(&fichier_version);
    let _ = fs::remove_dir_all(dossier.join(DOSSIER_TRAVAIL));
}

/// Version gardée dans `.kompagnon-precedente\` (avec son exe), s'il y en a une.
pub fn version_precedente_dans(dossier: &Path) -> Option<String> {
    let d = dossier.join(DOSSIER_PRECEDENTE);
    if !d.join("Kompagnon.exe").is_file() {
        return None;
    }
    let v = fs::read_to_string(d.join("version.txt")).ok()?;
    let v = v.trim();
    (!v.is_empty() && v.len() < 40).then(|| v.to_string())
}

/// Fichiers (chemins relatifs) de la version d'avant, sans version.txt.
fn fichiers_precedente(d: &Path) -> Vec<PathBuf> {
    fn parcourir(racine: &Path, d: &Path, profondeur: u8, out: &mut Vec<PathBuf>) {
        let Ok(entrees) = fs::read_dir(d) else { return };
        for e in entrees.flatten() {
            let p = e.path();
            if p.is_dir() {
                if profondeur < 3 {
                    parcourir(racine, &p, profondeur + 1, out);
                }
            } else if let Ok(r) = p.strip_prefix(racine) {
                if r != Path::new("version.txt") {
                    out.push(r.to_path_buf());
                }
            }
        }
    }
    let mut out = Vec::new();
    parcourir(d, d, 0, &mut out);
    out
}

/// Copie les fichiers de réglages et de données (pas les sous-dossiers : cache de la carte…)
/// dans `sauvegardes\avant-<version>-<horodatage>\`. Garde les 5 dernières.
pub fn sauvegarder_reglages(config_dir: &Path, version: &str, horodatage: &str) -> Result<PathBuf, String> {
    let racine = config_dir.join(DOSSIER_SAUVEGARDES);
    let nom: String = format!("avant-{version}-{horodatage}").chars().map(|c| if c.is_ascii_alphanumeric() || c == '.' || c == '-' { c } else { '-' }).collect();
    let dest = racine.join(&nom);
    fs::create_dir_all(&racine).map_err(|e| e.to_string())?;
    // Les copies partielles ne doivent jamais compter parmi les cinq sauvegardes terminées.
    let chantier = racine.join(format!(".copie-{nom}-{}", std::process::id()));
    fs::create_dir(&chantier).map_err(|e| format!("{} : {e}", chantier.display()))?;
    for entree in fs::read_dir(config_dir).map_err(|e| e.to_string())? {
        let entree = entree.map_err(|e| e.to_string())?;
        if !entree.file_type().map_err(|e| e.to_string())?.is_file() { continue; }
        let p = entree.path();
        let taille = entree.metadata().map_err(|e| e.to_string())?.len();
        let json = p.extension().is_some_and(|x| x.eq_ignore_ascii_case("json"));
        if !json && taille >= 20 * 1024 * 1024 { continue; }
        let copie = fs::copy(&p, chantier.join(entree.file_name()))
            .map_err(|e| format!("Sauvegarde incomplète pour {} ({e})", p.display()))?;
        if copie != taille { return Err("Un fichier a changé pendant la sauvegarde. Réessaie.".into()); }
    }
    fs::rename(&chantier, &dest).map_err(|e| format!("Sauvegarde non finalisée ({e})"))?;
    // La rotation existante ne concerne que les sauvegardes terminées.
    let mut toutes: Vec<(std::time::SystemTime, PathBuf)> = fs::read_dir(&racine)
        .map(|r| r.flatten().filter(|e| e.file_name().to_string_lossy().starts_with("avant-") && e.file_type().is_ok_and(|t| t.is_dir())).map(|e| (e.metadata().and_then(|m| m.modified()).unwrap_or(std::time::UNIX_EPOCH), e.path())).collect())
        .unwrap_or_default();
    toutes.sort();
    while toutes.len() > SAUVEGARDES_GARDEES {
        let (_, p) = toutes.remove(0);
        let _ = fs::remove_dir_all(p);
    }
    Ok(dest)
}

fn horodatage() -> String {
    let s = std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).map(|d| d.as_millis()).unwrap_or(0);
    s.to_string()
}

/// Décompresse les fichiers du plan dans `dest`.
fn decompresser(zip: &Path, dest: &Path) -> Result<Vec<PathBuf>, String> {
    let f = fs::File::open(zip).map_err(|e| format!("zip illisible : {e}"))?;
    let mut archive = zip::ZipArchive::new(f).map_err(|e| format!("zip abîmé : {e}"))?;
    if archive.len() > 128 { return Err("Trop de fichiers dans la livraison".into()); }
    let noms = archive.file_names().map(|n| n.map(|s| s.into_owned()))
        .collect::<Result<Vec<_>, _>>().map_err(|e| format!("Nom de fichier illisible ({e})"))?;
    let plan = plan_installation(&noms)?;
    let mut fichiers = Vec::new();
    let mut restant = TAILLE_MAX;
    for (nom, rel) in plan {
        let mut entree = archive.by_name(&nom).map_err(|e| format!("zip abîmé : {e}"))?;
        let taille = entree.size();
        if taille > restant { return Err("Livraison décompressée trop volumineuse".into()); }
        let sortie = dest.join(&rel);
        if let Some(parent) = sortie.parent() {
            fs::create_dir_all(parent).map_err(|e| format!("décompression impossible : {e}"))?;
        }
        let mut out = fs::File::create(&sortie).map_err(|e| format!("décompression impossible : {e}"))?;
        let lus = std::io::copy(&mut entree.by_ref().take(taille + 1), &mut out)
            .map_err(|e| format!("zip abîmé : {e}"))?;
        if lus != taille { return Err("Taille décompressée inattendue".into()); }
        restant -= lus;
        fichiers.push(rel);
    }
    // Le nouvel exe doit être un vrai programme Windows (commence par « MZ »).
    let exe = fichiers
        .iter()
        .find(|r| r.to_string_lossy().eq_ignore_ascii_case("kompagnon.exe"))
        .ok_or("le zip ne contient pas Tizécaille.exe")?;
    let mut debut = [0u8; 2];
    fs::File::open(dest.join(exe))
        .and_then(|mut f| f.read_exact(&mut debut))
        .map_err(|e| format!("Kompagnon.exe illisible : {e}"))?;
    if &debut != b"MZ" {
        return Err("le Kompagnon.exe du zip n'est pas un programme Windows".into());
    }
    Ok(fichiers)
}

fn verifier_empreinte(texte: &str, nom: &str, calcule: &str) -> Result<(), String> {
    let mut champs = texte.split_whitespace();
    let attendu = champs.next().unwrap_or("");
    let fichier = champs.next().unwrap_or("").trim_start_matches('*');
    if fichier != nom || champs.next().is_some() || attendu.len() != 64 || !attendu.eq_ignore_ascii_case(calcule) {
        return Err("Empreinte SHA-256 ou nom du ZIP incorrect. Mise à jour interrompue.".into());
    }
    Ok(())
}

async fn telecharger(app: &AppHandle, etat: &Etat, url: &str, vers: &Path) -> Result<(), String> {
    use sha2::{Digest, Sha256};
    let mut empreinte = Sha256::new();
    let somme = etat.http.get(format!("{url}.sha256")).send().await
        .map_err(|e| format!("Empreinte de la mise à jour indisponible ({e})"))?;
    let somme = crate::donnees::lire_borne(somme, 4096).await?;
    let somme = std::str::from_utf8(&somme).map_err(|_| "Empreinte illisible")?;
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
        empreinte.update(&morceau);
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
    verifier_empreinte(somme, url.rsplit('/').next().unwrap_or(""), &format!("{:x}", empreinte.finalize()))?;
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
    // Filet de sécurité : copie des réglages, et numéro de la version actuelle pour pouvoir y revenir.
    let sauvegarde = sauvegarder_reglages(&config::dossier(app)?, crate::VERSION, &horodatage())
        .map_err(|e| format!("Mise à jour interrompue avant remplacement. Sauvegarde impossible ({e})"))?;
    config::journal(&format!("Réglages sauvegardés dans {}", sauvegarde.display()));
    let _ = fs::write(dossier.join(FICHIER_ANCIENNE_VERSION), crate::VERSION);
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
    let apres_maj = std::env::args().any(|a| a == ARG_APRES_MAJ);
    if !apres_maj && !std::env::args().any(|a| a == ARG_APRES_RETOUR) {
        return false;
    }
    APRES_MAJ.store(apres_maj, Ordering::SeqCst);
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
    if let Ok(exe) = std::env::current_exe() {
        if let Some(d) = exe.parent() {
            nettoyer(d, &exe);
        }
    }
}

/// Version d'avant disponible (pour le bouton « Revenir à la version d'avant »).
#[tauri::command]
pub fn version_precedente() -> Option<String> {
    let exe = std::env::current_exe().ok()?;
    version_precedente_dans(exe.parent()?)
}

/// Remet la version d'avant (rangée dans `.kompagnon-precedente\`) et redémarre dessus.
/// La version actuelle est refusée par la MAJ auto (sinon elle reviendrait au lancement).
#[tauri::command]
pub async fn revenir_version_precedente(app: AppHandle) -> Result<String, String> {
    if EN_COURS.swap(true, Ordering::SeqCst) {
        return Err("Une mise à jour est déjà en cours.".into());
    }
    let r = (|| -> Result<(String, PathBuf, PathBuf), String> {
        let exe = std::env::current_exe().map_err(|e| format!("exe introuvable : {e}"))?;
        let dossier = exe.parent().ok_or("dossier de Kompagnon introuvable")?.to_path_buf();
        let version = version_precedente_dans(&dossier).ok_or("aucune version d'avant n'est gardée")?;
        let source = dossier.join(DOSSIER_PRECEDENTE);
        let fichiers = fichiers_precedente(&source);
        if !fichiers.iter().any(|f| f == Path::new("Kompagnon.exe")) {
            return Err("la version d'avant est incomplète".into());
        }
        // Copie de travail : `remplacer` lit la source pendant que nettoyer() la réécrira au démarrage.
        let travail = dossier.join(DOSSIER_TRAVAIL).join("retour");
        let _ = fs::remove_dir_all(&travail);
        for f in &fichiers {
            let c = travail.join(f);
            if let Some(p) = c.parent() {
                fs::create_dir_all(p).map_err(|e| e.to_string())?;
            }
            avec_essais(|| fs::copy(source.join(f), &c)).map_err(|e| format!("{} : {e}", f.display()))?;
        }
        sauvegarder_reglages(&config::dossier(&app)?, crate::VERSION, &horodatage())
            .map_err(|e| format!("Retour interrompu avant remplacement. Sauvegarde impossible ({e})"))?;
        let _ = fs::write(dossier.join(FICHIER_ANCIENNE_VERSION), crate::VERSION);
        remplacer(&dossier, &exe, &travail, &fichiers)?;
        Ok((version, exe, dossier))
    })();
    let (version, exe, dossier) = match r {
        Ok(x) => x,
        Err(e) => {
            EN_COURS.store(false, Ordering::SeqCst);
            config::journal(&format!("Retour à la version d'avant impossible : {e}"));
            return Err(format!("Retour impossible : {e}"));
        }
    };
    let actuelle = crate::VERSION.to_string();
    let _ = crate::modifier_config(&app, |c| c.maj_auto_sauf = actuelle.clone());
    config::journal(&format!("Retour à la version {version} (depuis {})", crate::VERSION));
    if let Err(e) = std::process::Command::new(&exe).arg(ARG_APRES_RETOUR).current_dir(&dossier).spawn() {
        return Err(format!("version {version} remise, mais relance impossible ({e}) : relance Kompagnon toi-même"));
    }
    let app2 = app.clone();
    tauri::async_runtime::spawn(async move {
        tokio::time::sleep(Duration::from_millis(400)).await;
        crate::placement::sauver_maintenant(&app2);
        app2.exit(0);
    });
    Ok(version)
}

/// Ouvre le dossier des sauvegardes de réglages.
#[tauri::command]
pub fn ouvrir_sauvegardes(app: AppHandle) -> Result<(), String> {
    let d = config::dossier(&app)?.join(DOSSIER_SAUVEGARDES);
    let _ = fs::create_dir_all(&d);
    crate::fenetres::ouvrir(&d.to_string_lossy()).map_err(|e| format!("Impossible d'ouvrir le dossier : {e}"))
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
        assert!(adresse_installable("https://github.com/sc4fgtk5jk-png/Tizecaille-Organizer-Dofus-3-Overlays-/releases/download/v0.35.0/Tizecaille.zip"));
        assert!(!adresse_installable("https://github.com/sc4fgtk5jk-png/Tizecaille-Organizer-Dofus-3-Overlays-/releases/tag/v0.35.0"));
        assert!(!adresse_installable("http://github.com/a/b/releases/download/v1/x.zip"));
        assert!(!adresse_installable("https://evil.com/github.com/releases/download/x.zip"));
        assert!(!adresse_installable("https://drive.google.com/x.zip"));
    }

    #[test]
    fn empreinte_de_livraison() {
        let somme = crate::donnees::sha256(b"archive");
        let texte = format!("{somme}  Kompagnon-1-Windows.zip\n");
        assert!(verifier_empreinte(&texte, "Kompagnon-1-Windows.zip", &somme).is_ok());
        assert!(verifier_empreinte(&texte, "autre.zip", &somme).is_err());
        assert!(verifier_empreinte(&texte, "Kompagnon-1-Windows.zip", &"0".repeat(64)).is_err());
    }

    #[test]
    fn empreinte_zip_local_si_fourni() {
        let Some(fichier) = std::env::var_os("KOMPAGNON_AUDIT_ZIP") else { return };
        let zip = PathBuf::from(fichier);
        let somme = fs::read_to_string(format!("{}.sha256", zip.display())).unwrap();
        let calcule = crate::donnees::sha256(&fs::read(&zip).unwrap());
        verifier_empreinte(&somme, zip.file_name().unwrap().to_str().unwrap(), &calcule).unwrap();
    }

    #[test]
    fn mise_a_jour_portable_tizecaille() {
        use std::io::Write;
        let dir = dossier_test("portable-tizecaille");
        let archive = dir.join("Tizecaille.zip");
        let exe = dir.join("Tizécaille.exe");
        fs::write(&exe, b"MZ ancien").unwrap();
        let mut z = zip::ZipWriter::new(fs::File::create(&archive).unwrap());
        for f in ["Tizécaille.exe", "WebView2Loader.dll"] {
            z.start_file(f, zip::write::SimpleFileOptions::default()).unwrap();
            z.write_all(b"MZ nouveau").unwrap();
        }
        z.finish().unwrap();
        let extrait = dir.join("extrait");
        let fichiers = decompresser(&archive, &extrait).unwrap();
        remplacer(&dir, &exe, &extrait, &fichiers).unwrap();
        assert_eq!(fs::read(&exe).unwrap(), b"MZ nouveau");
        assert!(!dir.join("Kompagnon.exe").exists());
        let _ = fs::remove_dir_all(&dir);
    }

    #[test]
    fn perimetre_de_livraison() {
        assert!(!adresse_installable("https://github.com/tiers/autre/releases/download/v1/Kompagnon-1-Windows.zip"));
        assert!(!adresse_installable("https://github.com/sc4fgtk5jk-png/Tizecaille-Organizer-Dofus-3-Overlays-/releases/download/v1/sources.zip"));
        let plan = plan_installation(&s(&["Tizécaille.exe","WebView2Loader.dll"])).unwrap();
        assert_eq!(plan[0], ("Tizécaille.exe".to_string(), PathBuf::from("Kompagnon.exe")));
        assert!(plan_installation(&s(&["Tizécaille.exe","Kompagnon.exe"])).is_err());
        assert!(plan_installation(&s(&["Kompagnon.exe","KOMPAGNON.EXE"])).is_err());
        assert!(plan_installation(&s(&["Kompagnon.exe","ajout.dll"])).is_err());
    }

    #[test]
    fn sauvegarde_partielle_refusee() {
        let d = dossier_test("echec-sauvegarde");
        fs::write(d.join("progression.json"), "{}").unwrap();
        fs::create_dir_all(d.join(DOSSIER_SAUVEGARDES).join("avant-1-test/progression.json")).unwrap();
        assert!(sauvegarder_reglages(&d,"1","test").is_err());
        assert_eq!(fs::read_to_string(d.join("progression.json")).unwrap(), "{}");
        fs::remove_dir_all(d).unwrap();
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
        fs::write(appli.join(FICHIER_ANCIENNE_VERSION), "0.53.0").unwrap();
        nettoyer(&appli, &appli.join("Mon Kompagnon.exe"));
        assert!(!appli.join("Mon Kompagnon.exe.ancien-kompagnon").exists());
        assert!(!appli.join("WebView2Loader.dll.ancien-kompagnon").exists());
        assert!(!appli.join(DOSSIER_TRAVAIL).exists());
        assert!(!appli.join(FICHIER_ANCIENNE_VERSION).exists());
        assert_eq!(fs::read_to_string(appli.join("mes-notes.txt")).unwrap(), "à moi");
        // La version d'avant est rangée (exe sous son nom d'origine) pour pouvoir y revenir.
        let prec = appli.join(DOSSIER_PRECEDENTE);
        assert_eq!(fs::read_to_string(prec.join("Kompagnon.exe")).unwrap(), "ancien exe");
        assert_eq!(fs::read_to_string(prec.join("WebView2Loader.dll")).unwrap(), "ancienne dll");
        assert_eq!(version_precedente_dans(&appli).as_deref(), Some("0.53.0"));
        // Démarrage normal suivant : rien ne bouge.
        nettoyer(&appli, &appli.join("Mon Kompagnon.exe"));
        assert_eq!(version_precedente_dans(&appli).as_deref(), Some("0.53.0"));
        // Retour : les fichiers d'avant reprennent leur place.
        let mut f = fichiers_precedente(&prec);
        f.sort();
        assert_eq!(f, vec![PathBuf::from("Kompagnon.exe"), PathBuf::from("WebView2Loader.dll")]);
        remplacer(&appli, &appli.join("Mon Kompagnon.exe"), &prec, &f).unwrap();
        assert_eq!(fs::read_to_string(appli.join("Mon Kompagnon.exe")).unwrap(), "ancien exe");
        assert_eq!(fs::read_to_string(appli.join("WebView2Loader.dll")).unwrap(), "ancienne dll");
        let _ = fs::remove_dir_all(&d);
    }

    #[test]
    fn sans_numero_de_version_pas_de_copie() {
        let d = dossier_test("sans-version");
        fs::create_dir_all(&d).unwrap();
        fs::write(d.join("Kompagnon.exe"), "nouveau").unwrap();
        fs::write(d.join("Kompagnon.exe.ancien-kompagnon"), "ancien").unwrap();
        nettoyer(&d, &d.join("Kompagnon.exe"));
        assert!(!d.join("Kompagnon.exe.ancien-kompagnon").exists());
        assert_eq!(version_precedente_dans(&d), None);
        let _ = fs::remove_dir_all(&d);
    }

    // Aucun lancement. Les deux chemins facultatifs permettent de tester le ZIP local.
    #[test]
    fn passage_060_061_et_retour() {
        let d = dossier_test("passage-060-061");
        let profil = d.join("profil");
        let appli = d.join("appli");
        let extrait = d.join("extrait");
        fs::create_dir_all(&profil).unwrap();
        fs::create_dir_all(&appli).unwrap();
        let initial = serde_json::json!({
            "persos":[{"nom":"Orme","initiative":4200,"raccourci":"F4"},
                      {"nom":"Safran","initiative":700,"raccourci":"F5"}],
            "raccourci_suivant":"F6","raccourci_precedent":"F7",
            "raccourci_objectif":"F8","focus_auto":false,"overlay_opacite":79
        });
        let progression = serde_json::json!({
            "Orme":{"quete":{"id":2101,"nom":"La vie en mauve"},"etape":1,
                    "faits":[15299,15301],"terminees":[74],"historique":[{"quete":{"id":74},"etape":0}]},
            "Safran":{"quete":{"id":74},"etape":0,"faits":[],"terminees":[2101]}
        });
        config::ecrire_json_dans(&profil, "config.json", &initial).unwrap();
        config::ecrire_json_dans(&profil, "progression.json", &progression).unwrap();
        let lire = |p: PathBuf| serde_json::from_slice::<serde_json::Value>(&fs::read(p).unwrap()).unwrap();
        let exe = appli.join("Kompagnon.exe");
        let dll = appli.join("WebView2Loader.dll");
        let zip = match (std::env::var_os("KOMPAGNON_TEST_060"), std::env::var_os("KOMPAGNON_TEST_ZIP")) {
            (Some(source), Some(archive)) => {
                for f in ["Kompagnon.exe", "WebView2Loader.dll"] {
                    fs::copy(Path::new(&source).join(f), appli.join(f)).unwrap();
                }
                PathBuf::from(archive)
            }
            (None, None) => {
                fs::write(&exe, b"ancienne version").unwrap();
                fs::write(&dll, b"ancienne dll").unwrap();
                let fichier = d.join("appli.zip");
                let mut z = zip::ZipWriter::new(fs::File::create(&fichier).unwrap());
                for f in ["Kompagnon.exe", "WebView2Loader.dll"] {
                    z.start_file(format!("Kompagnon/{f}"), zip::write::SimpleFileOptions::default()).unwrap();
                    z.write_all(b"MZ simulation").unwrap();
                }
                z.finish().unwrap();
                fichier
            }
            _ => panic!("Fournir ensemble le dossier de référence et le ZIP"),
        };
        let ancien = fs::read(&exe).unwrap();
        let ancien_chargeur = fs::read(&dll).unwrap();
        let fichiers = decompresser(&zip, &extrait).unwrap();
        let nouveau = fs::read(extrait.join("Kompagnon.exe")).unwrap();
        assert_ne!(ancien, nouveau);
        let sauvegarde = sauvegarder_reglages(&profil, "0.60.0", "test").unwrap();
        fs::write(appli.join(FICHIER_ANCIENNE_VERSION), "0.60.0").unwrap();
        remplacer(&appli, &exe, &extrait, &fichiers).unwrap();
        nettoyer(&appli, &exe);
        assert_eq!(fs::read(&exe).unwrap(), nouveau);
        let mut c: config::Config = serde_json::from_value(lire(profil.join("config.json"))).unwrap();
        c.reparer();
        assert!(c.chef_fin.is_empty());
        c.chef_fin = "Safran".into();
        config::ecrire_json_dans(&profil, "config.json", &serde_json::to_value(&c).unwrap()).unwrap();
        let relu = lire(profil.join("config.json"));
        assert_eq!(relu["chef_fin"], "Safran");
        for (cle, valeur) in initial.as_object().unwrap() {
            if cle == "persos" {
                for (i, p) in valeur.as_array().unwrap().iter().enumerate() {
                    for (k,v) in p.as_object().unwrap() { assert_eq!(&relu[cle][i][k],v); }
                }
            } else { assert_eq!(&relu[cle], valeur); }
        }
        let prec = appli.join(DOSSIER_PRECEDENTE);
        remplacer(&appli, &exe, &prec, &fichiers_precedente(&prec)).unwrap();
        assert_eq!(fs::read(&exe).unwrap(), ancien);
        assert_eq!(fs::read(&dll).unwrap(), ancien_chargeur);
        assert_eq!(lire(sauvegarde.join("config.json")), initial);
        assert_eq!(lire(sauvegarde.join("progression.json")), progression);
        assert_eq!(lire(profil.join("progression.json")), progression);
        assert_eq!(lire(profil.join("config.json")), relu);
        let _ = fs::remove_dir_all(&d);
    }

    #[test]
    fn sauvegarde_des_reglages() {
        let d = dossier_test("sauvegardes");
        fs::create_dir_all(d.join("tuiles-carte")).unwrap();
        fs::write(d.join("config.json"), "{}").unwrap();
        fs::write(d.join("progression.json"), "{}").unwrap();
        fs::write(d.join("tuiles-carte").join("1.jpg"), "x").unwrap();
        let s = sauvegarder_reglages(&d, "0.54.0", "1").unwrap();
        assert!(s.join("config.json").is_file() && s.join("progression.json").is_file());
        assert!(!s.join("tuiles-carte").exists(), "le cache de la carte n'est pas copié");
        for i in 2..10 {
            sauvegarder_reglages(&d, "0.54.0", &i.to_string()).unwrap();
        }
        assert_eq!(fs::read_dir(d.join(DOSSIER_SAUVEGARDES)).unwrap().count(), SAUVEGARDES_GARDEES);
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
    fn verrou_reessaye() {
        let mut n = 0;
        let r = avec_essais(|| {
            n += 1;
            if n < 3 { Err(std::io::Error::from_raw_os_error(32)) } else { Ok(n) }
        });
        assert_eq!(r.unwrap(), 3, "réussi au 3e essai au lieu d'échouer");
        let mut m = 0;
        let r: std::io::Result<()> = avec_essais(|| { m += 1; Err(std::io::Error::from_raw_os_error(2)) });
        assert!(r.is_err() && m == 1, "autre erreur : pas de nouvel essai");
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
