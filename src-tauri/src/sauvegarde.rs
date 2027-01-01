//! Persistance locale. Un seul écrivain par destination dans cette instance.
//! Les caches et les fichiers de fonctionnement ne sont jamais restaurés.
use crate::config::Config;
use serde_json::Value;
use std::collections::HashMap;
use std::fs::{self, OpenOptions};
use std::io::{self, Write};
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::{Arc, Mutex, OnceLock};

type Verrou = Arc<Mutex<()>>;
static VERROUS: OnceLock<Mutex<HashMap<PathBuf, Verrou>>> = OnceLock::new();
static NUMERO: AtomicU64 = AtomicU64::new(0);

fn verrou(d: &Path, nom: &str) -> Verrou {
    // Les noms sont des constantes internes, jamais des chemins fournis par la vue.
    VERROUS
        .get_or_init(Default::default)
        .lock()
        .unwrap_or_else(|e| e.into_inner())
        .entry(d.join(nom))
        .or_default()
        .clone()
}

fn protege(nom: &str) -> bool {
    matches!(
        nom,
        "config.json"
            | "progression.json"
            | "pl.json"
            | "chasse.json"
            | "positions.json"
            | "notes-persos.json"
            | "checklist.json"
            | "indices_chasse.json"
    )
}

pub(crate) fn valide(nom: &str, v: &Value) -> bool {
    if !v.is_object() {
        return false;
    }
    match nom {
        "config.json" => serde_json::from_value::<Config>(v.clone()).is_ok(),
        "indices_chasse.json" => serde_json::from_value::<crate::chasse::Base>(v.clone()).is_ok(),
        "pl.json" => ["archives", "suivis"]
            .iter()
            .all(|k| v.get(*k).is_none_or(Value::is_array)),
        _ => true,
    }
}

fn decoder(nom: &str, octets: &[u8]) -> Option<Value> {
    serde_json::from_slice(octets)
        .ok()
        .filter(|v| !protege(nom) || valide(nom, v))
}

fn lire_octets(p: &Path) -> io::Result<Option<Vec<u8>>> {
    match fs::read(p) {
        Ok(v) => Ok(Some(v)),
        Err(e) if e.kind() == io::ErrorKind::NotFound => Ok(None),
        Err(e) => Err(e),
    }
}

// Le temporaire est voisin de sa cible (même volume). Ne jamais supprimer la cible
// pour contourner un refus Windows. Seul notre propre temporaire peut être retiré.
fn remplacer(d: &Path, nom: &str, octets: &[u8], durable: bool) -> io::Result<()> {
    let (tmp, mut f) = loop {
        let n = NUMERO.fetch_add(1, Ordering::Relaxed);
        let tmp = d.join(format!(".{nom}.{}.{n}.tmp", std::process::id()));
        match OpenOptions::new().write(true).create_new(true).open(&tmp) {
            Ok(f) => break (tmp, f),
            Err(e) if e.kind() == io::ErrorKind::AlreadyExists => continue,
            Err(e) => return Err(e),
        }
    };
    let resultat = (|| {
        f.write_all(octets)?;
        if durable {
            f.sync_all()?;
        }
        drop(f);
        fs::rename(&tmp, d.join(nom))
    })();
    if resultat.is_err() {
        let _ = fs::remove_file(tmp);
    }
    resultat
}

// Ne pas écraser une ancienne pièce de récupération.
fn conserver(d: &Path, nom: &str, octets: &[u8]) -> io::Result<()> {
    let p = d.join(format!("{nom}.abime"));
    if lire_octets(&p)?.as_deref() == Some(octets) {
        return Ok(());
    }
    let mut n = 0;
    loop {
        let cible = if n == 0 {
            p.clone()
        } else {
            d.join(format!("{nom}.abime.{n}"))
        };
        match OpenOptions::new().write(true).create_new(true).open(&cible) {
            Ok(mut f) => {
                f.write_all(octets)?;
                return f.sync_all();
            }
            Err(e) if e.kind() == io::ErrorKind::AlreadyExists => {
                if lire_octets(&cible)?.as_deref() == Some(octets) {
                    return Ok(());
                }
                n += 1;
            }
            Err(e) => return Err(e),
        }
    }
}

pub enum Lecture {
    Normale(Option<Value>),
    Secours(Value),
}

pub fn lire(d: &Path, nom: &str) -> io::Result<Lecture> {
    let verrou = verrou(d, nom);
    let _g = verrou.lock().unwrap_or_else(|e| e.into_inner());
    let actuel = lire_octets(&d.join(nom))?;
    if let Some(v) = actuel.as_deref().and_then(|b| decoder(nom, b)) {
        return Ok(Lecture::Normale(Some(v)));
    }
    if !protege(nom) {
        return Ok(Lecture::Normale(None));
    }
    let bak = lire_octets(&d.join(format!("{nom}.bak")))?;
    if let Some(v) = bak.as_deref().and_then(|b| decoder(nom, b)) {
        // La lecture ne modifie aucun fichier. Réparation à la prochaine sauvegarde.
        return Ok(Lecture::Secours(v));
    }
    if actuel.is_none() && bak.is_none() {
        return Ok(Lecture::Normale(None));
    }
    Err(io::Error::new(
        io::ErrorKind::InvalidData,
        "aucune copie valide",
    ))
}

fn publier(d: &Path, nom: &str, v: &Value) -> io::Result<()> {
    let invalide = || io::Error::new(io::ErrorKind::InvalidData, "format de sauvegarde invalide");
    let nouveau = serde_json::to_vec_pretty(v)?;
    if !protege(nom) {
        return remplacer(d, nom, &nouveau, false);
    }
    if !valide(nom, v) {
        return Err(invalide());
    }
    let bak = format!("{nom}.bak");
    let actuel = lire_octets(&d.join(nom))?;
    match actuel.as_deref() {
        Some(ancien) if decoder(nom, ancien).is_some() => {
            if ancien == nouveau {
                if lire_octets(&d.join(&bak))?
                    .as_deref()
                    .and_then(|b| decoder(nom, b))
                    .is_none()
                {
                    remplacer(d, &bak, ancien, true)?;
                }
                return Ok(());
            }
            remplacer(d, &bak, ancien, true)?;
        }
        ancien => {
            if let Some(b) = ancien {
                conserver(d, nom, b)?;
            }
            let secours = lire_octets(&d.join(&bak))?;
            if let Some(b) = secours.as_deref() {
                if decoder(nom, b).is_none() {
                    conserver(d, &bak, b)?;
                }
            }
            if secours.as_deref().and_then(|b| decoder(nom, b)).is_none() {
                remplacer(d, nom, &nouveau, true)?;
                return remplacer(d, &bak, &nouveau, true);
            }
        }
    }
    remplacer(d, nom, &nouveau, true)
}

// Lot limité aux fichiers personnels. Même ordre de verrouillage que version_courante.
pub fn importer_lot(d: &Path, lot: &[(&str, &Value, &Value)]) -> Result<(), String> {
    appliquer_lot(d,lot,publier)
}

fn appliquer_lot(d: &Path, lot: &[(&str, &Value, &Value)], ecrire: impl Fn(&Path,&str,&Value) -> io::Result<()>) -> Result<(), String> {
    // Un ordre de verrouillage unique, indépendant de l'ordre de publication.
    let mut noms: Vec<_> = lot.iter().map(|&(nom, _, _)| nom).collect();
    noms.sort_unstable();
    if noms.windows(2).any(|pair| pair[0] == pair[1]) {
        return Err("Destination répétée dans le profil".into());
    }
    let verrous: Vec<_> = noms.into_iter().map(|nom| verrou(d, nom)).collect();
    let _gardes: Vec<_> = verrous.iter().map(|v| v.lock().unwrap_or_else(|e|e.into_inner())).collect();
    let mut originaux = Vec::new();
    for &(nom, ancien, nouveau) in lot {
        if !protege(nom) || !valide(nom,nouveau) {return Err(format!("Import refusé • {nom}"))}
        let bak = format!("{nom}.bak");
        let a = lire_octets(&d.join(nom)).map_err(|e|e.to_string())?;
        let b = lire_octets(&d.join(&bak)).map_err(|e|e.to_string())?;
        if nom != "config.json" {
            let actuel = a.as_deref().and_then(|v|decoder(nom,v))
                .or_else(||b.as_deref().and_then(|v|decoder(nom,v)))
                .unwrap_or_else(||serde_json::json!({}));
            if &actuel != ancien {return Err(format!("Données modifiées • {nom}"))}
        }
        originaux.push((nom.to_string(),a));
        originaux.push((bak,b));
    }
    for (i,&(nom,_,nouveau)) in lot.iter().enumerate() {
        if let Err(e)=ecrire(d,nom,nouveau) {
            let mut erreur=false;
            for (f,octets) in originaux[..(i+1)*2].iter().rev() {
                let r=match octets {
                    Some(v)=>remplacer(d,f,v,true),
                    None=>match fs::remove_file(d.join(f)) {
                        Err(e) if e.kind()==io::ErrorKind::NotFound=>Ok(()),
                        r=>r,
                    },
                };
                erreur |= r.is_err();
            }
            return Err(if erreur {format!("Restauration incomplète. Utilise la copie avant import. {e}")}
                else {format!("Import annulé • {e}")});
        }
    }
    Ok(())
}

#[test]
fn panne_apres_premier_fichier() {
    use serde_json::json;
    let d=std::env::temp_dir().join(format!("kp-import-{}-{}",std::process::id(),crate::maintenant_ms()));
    fs::create_dir(&d).unwrap();
    let a=json!({"Cra":{"faits":[1]}});
    let b=json!({"Eni":{"faits":[2]}});
    ecrire(&d,"progression.json",&a).unwrap();
    let lot=[("progression.json",&a,&b),("pl.json",&json!({}),&json!({"archives":[]}))];
    let r=appliquer_lot(&d,&lot,|d,nom,v| {
        if nom=="pl.json" {
            assert_eq!(decoder("progression.json",&fs::read(d.join("progression.json")).unwrap()),Some(b.clone()));
            return Err(io::Error::other("Panne simulée"));
        }
        publier(d,nom,v)
    });
    assert!(r.is_err());
    assert_eq!(decoder("progression.json",&fs::read(d.join("progression.json")).unwrap()),Some(a));
    assert!(!d.join("pl.json").exists());
    assert!(!d.join("pl.json.bak").exists());
}

pub fn ecrire(d: &Path, nom: &str, v: &Value) -> io::Result<()> {
    let verrou = verrou(d, nom);
    let _g = verrou.lock().unwrap_or_else(|e| e.into_inner());
    publier(d, nom, v)
}

// Les réglages peuvent changer entre la prise de copie et l'appel de sauvegarde.
// Toujours prendre le verrou d'état avant celui du fichier, comme la calibration.
// Libérer l'état avant la sérialisation et les accès disque.
pub fn version_courante<'a>(
    d: &Path,
    etat: &Mutex<Config>,
    copie: &'a Config,
) -> io::Result<std::borrow::Cow<'a, Config>> {
    let courant = etat.lock().unwrap_or_else(|e| e.into_inner());
    let version = if *courant == *copie {
        std::borrow::Cow::Borrowed(copie)
    } else {
        std::borrow::Cow::Owned(courant.clone())
    };
    let verrou = verrou(d, "config.json");
    let _g = verrou.lock().unwrap_or_else(|e| e.into_inner());
    drop(courant);
    publier(d, "config.json", &serde_json::to_value(version.as_ref())?)?;
    Ok(version)
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;
    use std::{sync::Barrier, thread, time::Instant};

    fn profil(test: impl FnOnce(&Path)) {
        let d = std::env::temp_dir().join(format!(
            "kompagnon-profil-{}-{}-{}",
            std::process::id(),
            std::time::SystemTime::now()
                .duration_since(std::time::UNIX_EPOCH)
                .unwrap()
                .as_nanos(),
            NUMERO.fetch_add(1, Ordering::Relaxed)
        ));
        fs::create_dir(&d).unwrap();
        test(&d);
        fs::remove_dir_all(d).unwrap();
    }

    #[test]
    fn import_sans_ecrasement_sur_doublon_ou_conflit() {
        profil(|d| {
            let initial = serde_json::json!({});
            let recent = serde_json::json!({"Cra":{"faits":[1]}});
            let futur = serde_json::json!({"Eni":{"faits":[2]}});
            ecrire(d, "progression.json", &initial).unwrap();
            ecrire(d, "progression.json", &recent).unwrap();
            let entree = ("progression.json", &recent, &futur);
            assert!(importer_lot(d, &[entree, entree]).is_err());
            let lot = [
                ("pl.json", &initial, &serde_json::json!({"archives":[]})),
                ("progression.json", &initial, &futur),
            ];
            assert!(importer_lot(d, &lot).is_err());
            assert!(!d.join("pl.json").exists());
            assert_eq!(json_lu(d,"progression.json"), recent);
            assert_eq!(json_lu(d,"progression.json.bak"), initial);
        });
    }

    fn json_lu(d: &Path, nom: &str) -> Value {
        serde_json::from_slice(&fs::read(d.join(nom)).unwrap()).unwrap()
    }

    #[test]
    fn ecritures_concurrentes() {
        profil(|d| {
            for n in [1, 2, 4] {
                let b = Barrier::new(n);
                let mut temps = thread::scope(|s| {
                    let mut workers = vec![];
                    for id in 0..n {
                        let b = &b;
                        workers.push(s.spawn(move || {
                            let mut durees = vec![];
                            let mut erreurs = vec![];
                            for i in 0..100 {
                                let v = json!({"id":id,"i":i,"test":"A".repeat(8192+id*512)});
                                b.wait();
                                let debut = Instant::now();
                                if let Err(e) = ecrire(d, "notes-persos.json", &v) {
                                    erreurs.push(e);
                                }
                                durees.push(debut.elapsed().as_micros());
                                b.wait();
                            }
                            assert!(erreurs.is_empty(), "{erreurs:?}");
                            durees
                        }));
                    }
                    workers
                        .into_iter()
                        .flat_map(|w| w.join().unwrap())
                        .collect::<Vec<_>>()
                });
                temps.sort_unstable();
                println!(
                    "{n} auteurs, {} appels, médiane {} µs, p95 {} µs",
                    temps.len(),
                    temps[temps.len() / 2],
                    temps[temps.len() * 95 / 100 - 1]
                );
                let v = json_lu(d, "notes-persos.json");
                assert_eq!(v["i"], 99);
                assert_eq!(
                    v["test"].as_str().unwrap().len(),
                    8192 + 512 * v["id"].as_u64().unwrap() as usize
                );
                assert!(json_lu(d, "notes-persos.json.bak").is_object());
                assert_eq!(fs::read_dir(d).unwrap().count(), 2);
            }
        });
    }

    #[test]
    fn copie_perimee_ignoree() {
        profil(|d| {
            let ancienne = Config::default();
            let mut nouvelle = ancienne.clone();
            nouvelle.chef_fin = "Safran".into();
            let etat = Mutex::new(nouvelle.clone());
            assert_eq!(
                version_courante(d, &etat, &ancienne).unwrap().as_ref(),
                &nouvelle
            );
            assert_eq!(json_lu(d, "config.json")["chef_fin"], "Safran");
            version_courante(d, &etat, &nouvelle).unwrap();
            version_courante(d, &etat, &ancienne).unwrap();
            assert_eq!(json_lu(d, "config.json")["chef_fin"], "Safran");
        });
    }

    #[test]
    fn secours_et_quarantaine() {
        profil(|d| {
            for nom in [
                "config.json",
                "progression.json",
                "notes-persos.json",
                "positions.json",
                "chasse.json",
                "pl.json",
                "checklist.json",
                "indices_chasse.json",
            ] {
                let bak = format!("{nom}.bak");
                let avant = json!({"version_test":1});
                let apres = json!({"version_test":2});
                assert!(matches!(lire(d, nom).unwrap(), Lecture::Normale(None)));
                ecrire(d, nom, &avant).unwrap();
                assert_eq!(json_lu(d, &bak), avant);
                ecrire(d, nom, &apres).unwrap();
                ecrire(d, nom, &apres).unwrap();
                assert_eq!(json_lu(d, &bak), avant);
                fs::write(d.join(nom), b"{").unwrap();
                assert!(matches!(lire(d,nom).unwrap(),Lecture::Secours(v) if v==avant));
                ecrire(d, nom, &apres).unwrap();
                assert_eq!(fs::read(d.join(format!("{nom}.abime"))).unwrap(), b"{");
                assert_eq!(json_lu(d, &bak), avant);
                assert_eq!(json_lu(d, nom), apres);
                fs::remove_file(d.join(nom)).unwrap();
                assert!(matches!(lire(d,nom).unwrap(),Lecture::Secours(v) if v==avant));
            }
        });
    }

    #[test]
    fn configuration_incompatible_et_double_corruption() {
        profil(|d| {
            let nom = "config.json";
            let v = json!({"chef_fin":"Orme"});
            ecrire(d, nom, &v).unwrap();
            let invalide = json!({"persos":"invalide"});
            assert!(ecrire(d, nom, &invalide).is_err());
            assert_eq!(json_lu(d, nom), v);
            fs::write(d.join(nom), invalide.to_string()).unwrap();
            assert!(matches!(lire(d,nom).unwrap(),Lecture::Secours(x) if x==v));
            fs::write(d.join("config.json.abime"), "ancien").unwrap();
            fs::write(d.join("config.json.bak"), "tronqué").unwrap();
            assert!(lire(d, nom).is_err());
            ecrire(d, nom, &v).unwrap();
            assert_eq!(
                fs::read_to_string(d.join("config.json.abime")).unwrap(),
                "ancien"
            );
            assert_eq!(json_lu(d, "config.json.abime.1"), invalide);
            assert_eq!(
                fs::read_to_string(d.join("config.json.bak.abime")).unwrap(),
                "tronqué"
            );
        });
    }

    #[test]
    fn panne_et_temporaire_abandonne() {
        profil(|d| {
            let v = json!({"Orme":{"etape":4}});
            fs::write(d.join("progression.json.tmp"), b"interrompu").unwrap();
            fs::write(d.join("progression.json"), v.to_string()).unwrap();
            fs::create_dir(d.join("progression.json.bak")).unwrap();
            assert!(ecrire(d, "progression.json", &json!({})).is_err());
            assert_eq!(json_lu(d, "progression.json"), v);
            assert_eq!(fs::read_dir(d).unwrap().count(), 3);
            ecrire(d, "cache.json", &json!([1])).unwrap();
            assert!(!d.join("cache.json.bak").exists());
        });
    }

    #[cfg(windows)]
    #[test]
    fn fichier_verrouille_windows() {
        use std::os::windows::fs::OpenOptionsExt;
        profil(|d| {
            let nom = "progression.json";
            let v = json!({"Orme":{"etape":3}});
            ecrire(d, nom, &v).unwrap();
            let bloque = OpenOptions::new()
                .read(true)
                .share_mode(1)
                .open(d.join(nom))
                .unwrap();
            assert!(ecrire(d, nom, &json!({})).is_err());
            drop(bloque);
            assert_eq!(json_lu(d, nom), v);
            assert_eq!(fs::read_dir(d).unwrap().count(), 2);
            ecrire(d, nom, &json!({})).unwrap();
            assert_eq!(json_lu(d, "progression.json.bak"), v);
        });
    }
}
